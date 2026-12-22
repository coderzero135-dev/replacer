use chrono::{NaiveDate, NaiveDateTime};
use serde::{Deserialize, Serialize};

use crate::error::EngineError;

/// Events delivered from the platform hook layer to the engine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum KeyEvent {
    Char(char),
    Backspace,
    Enter,
    Tab,
    /// Accepts suggestion at 1-based index (1..=3), typically Alt/Option+1..3.
    AcceptSuggestion(u8),
    Escape,
    Navigation,
    PointerOrFocusReset,
}

/// Per-application rule overriding engine behavior.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AppRuleMode {
    #[default]
    On,
    SuggestOnly,
    Off,
}

/// Dynamic environment snapshot supplied for each keystroke without OS calls in the engine.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RuntimeState {
    pub paused: bool,
    pub is_password_field: bool,
    pub secure_input: bool,
    pub app_rule: AppRuleMode,
    pub now_ms: u64,
    pub local_datetime: NaiveDateTime,
    pub clipboard: Option<String>,
}

impl Default for RuntimeState {
    fn default() -> Self {
        let default_date = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap_or(NaiveDate::MIN);
        let default_dt = default_date.and_hms_opt(9, 0, 0).unwrap_or_default();
        Self {
            paused: false,
            is_password_field: false,
            secure_input: false,
            app_rule: AppRuleMode::On,
            now_ms: 0,
            local_datetime: default_dt,
            clipboard: None,
        }
    }
}

/// Origin of a suggestion shown in the caret pill.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SuggestionSource {
    NextWord,
    Prefix,
    GrammarHint,
}

/// Single word completion or next-word recommendation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SuggestionItem {
    pub text: String,
    pub source: SuggestionSource,
    pub score: u64,
}

/// Category of an applied text transformation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FixKind {
    Macro,
    Autocorrect,
    Casing,
    Punctuation,
    SuggestionAccepted,
}

/// History and undo entry for a single replacement made by the engine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FixRecord {
    pub id: u64,
    pub ts_ms: u64,
    pub typed: String,
    pub result: String,
    pub kind: FixKind,
    pub boundary_after: Option<char>,
    pub replaced_char_count: usize,
    pub restored_word: String,
    pub auto_learned_to_guard: bool,
}

/// Interactive prompt request emitted when a macro contains `{{field}}` placeholders.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PendingPrompt {
    pub id: u64,
    pub trigger: String,
    pub template_body: String,
    pub fields: Vec<String>,
    pub trailing_boundary: Option<char>,
    pub now_ms: u64,
    pub local_datetime: NaiveDateTime,
    pub clipboard: Option<String>,
}

/// Outcome returned to the platform hook after processing one key event.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct InputDecision {
    pub suppress_key: bool,
    pub suggestions: Vec<SuggestionItem>,
    pub recorded_fix: Option<FixRecord>,
    pub learned_word_guard: Option<String>,
    pub pending_prompt: Option<PendingPrompt>,
    pub undone_fix_id: Option<u64>,
    pub active_grammar_hint: Option<crate::grammar_hints::GrammarHintDisplay>,
    pub dismissed_grammar_rule: Option<String>,
    pub muted_grammar_rule: Option<String>,
}

/// Abstraction over synthetic keyboard/clipboard output and caret pill updates.
pub trait InputSink {
    fn send_backspaces(&mut self, count: usize) -> Result<(), EngineError>;
    fn send_text(&mut self, text: &str) -> Result<(), EngineError>;
    fn paste_text_and_restore(&mut self, text: &str) -> Result<(), EngineError>;
    fn move_caret_left(&mut self, count: usize) -> Result<(), EngineError>;
    fn show_suggestions(&mut self, items: &[SuggestionItem]) -> Result<(), EngineError>;
    fn hide_suggestions(&mut self) -> Result<(), EngineError>;
    fn request_prompt(&mut self, prompt: &PendingPrompt) -> Result<(), EngineError>;
}

/// Pure in-memory text sink useful for unit tests, simulations, and benchmarks.
#[derive(Debug, Default, Clone)]
pub struct MemoryTextSink {
    pub chars: Vec<char>,
    pub caret: usize,
    pub suggestions: Vec<SuggestionItem>,
    pub paste_calls: usize,
    pub typed_calls: usize,
    pub last_prompt: Option<PendingPrompt>,
}

impl MemoryTextSink {
    pub fn text(&self) -> String {
        self.chars.iter().collect()
    }

    pub fn push_unhandled_key(&mut self, event: &KeyEvent) {
        match event {
            KeyEvent::Char(ch) => self.insert_at_caret(&ch.to_string()),
            KeyEvent::Backspace => {
                if self.caret > 0 {
                    self.caret -= 1;
                    self.chars.remove(self.caret);
                }
            }
            KeyEvent::Enter => self.insert_at_caret("\n"),
            KeyEvent::Tab => self.insert_at_caret("\t"),
            KeyEvent::AcceptSuggestion(_)
            | KeyEvent::Escape
            | KeyEvent::Navigation
            | KeyEvent::PointerOrFocusReset => {}
        }
    }

    fn insert_at_caret(&mut self, s: &str) {
        for ch in s.chars() {
            self.chars.insert(self.caret, ch);
            self.caret += 1;
        }
    }
}

impl InputSink for MemoryTextSink {
    fn send_backspaces(&mut self, count: usize) -> Result<(), EngineError> {
        for _ in 0..count {
            if self.caret > 0 {
                self.caret -= 1;
                self.chars.remove(self.caret);
            }
        }
        Ok(())
    }

    fn send_text(&mut self, text: &str) -> Result<(), EngineError> {
        self.typed_calls += 1;
        self.insert_at_caret(text);
        Ok(())
    }

    fn paste_text_and_restore(&mut self, text: &str) -> Result<(), EngineError> {
        self.paste_calls += 1;
        self.insert_at_caret(text);
        Ok(())
    }

    fn move_caret_left(&mut self, count: usize) -> Result<(), EngineError> {
        self.caret = self.caret.saturating_sub(count);
        Ok(())
    }

    fn show_suggestions(&mut self, items: &[SuggestionItem]) -> Result<(), EngineError> {
        self.suggestions = items.to_vec();
        Ok(())
    }

    fn hide_suggestions(&mut self) -> Result<(), EngineError> {
        self.suggestions.clear();
        Ok(())
    }

    fn request_prompt(&mut self, prompt: &PendingPrompt) -> Result<(), EngineError> {
        self.last_prompt = Some(prompt.clone());
        Ok(())
    }
}
