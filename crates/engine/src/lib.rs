#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

//! Platform-neutral Replacer text-expansion, SymSpell autocorrect, and suggestion engine.
//!
//! This crate contains zero OS-specific dependencies so it can be unit-tested and
//! benchmarked identically on any host.

pub mod buffer;
pub mod error;
pub mod grammar_hints;
pub mod macros;
pub mod profiles;
pub mod rules;
pub mod sink;
pub mod spelling;
pub mod suggestions;
pub mod undo;

use std::collections::{HashMap, HashSet};

use buffer::{is_sentence_terminator, is_word_boundary, WordBuffer};
use error::EngineError;
use macros::{
    render_macro_template, should_use_clipboard_paste, ExpandOn, MacroDef, MacroRegistry,
    MacroRenderOutcome, PasteMode, DIRECT_KEY_TYPE_CHAR_LIMIT,
};
use rules::{apply_casing_rules, apply_contraction_rule, is_space_trim_punctuation, RulesConfig};
pub use rules::{fix_article_before_word, is_unintentional_repeated_word};
use serde::{Deserialize, Serialize};
use sink::{
    AppRuleMode, FixKind, FixRecord, InputDecision, InputSink, KeyEvent, PendingPrompt,
    RuntimeState, SuggestionItem, SuggestionSource,
};
use spelling::{
    is_email_like, is_url_like, normalize_languages, DictionaryLanguage, SpellChecker, SpellConfig,
};
use suggestions::SuggestionEngine;
use undo::{NewFix, UndoStack};

pub use crate::macros::capitalize_first_char;

/// Returns the semantic version of `replacer-engine`.
pub fn engine_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

/// Complete serializable configuration profile for the typing engine.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct EngineConfig {
    pub spell: SpellConfig,
    pub rules: RulesConfig,
    pub suggestions_enabled: bool,
    #[serde(default)]
    pub paste_mode: PasteMode,
}

/// Core Replacer engine state machine operating purely through `InputSink`.
pub struct Engine {
    config: EngineConfig,
    buffer: WordBuffer,
    macros: MacroRegistry,
    spell: std::sync::Arc<SpellChecker>,
    loaded_languages: Vec<DictionaryLanguage>,
    word_guard: HashSet<String>,
    suggestions: SuggestionEngine,
    active_suggestions: Vec<SuggestionItem>,
    grammar_hints: grammar_hints::GrammarHintTracker,
    undo: UndoStack,
    pending_prompts: HashMap<u64, (PendingPrompt, usize)>,
    next_prompt_id: u64,
}

impl Engine {
    pub fn new(
        config: EngineConfig,
        macros: Vec<MacroDef>,
        word_guard: impl IntoIterator<Item = String>,
    ) -> Result<Self, EngineError> {
        let languages = normalize_languages(&config.spell.languages);
        let spell = SpellChecker::for_languages(&languages)?;
        Self::with_shared_spell_checker(config, macros, word_guard, spell, languages)
    }

    pub fn with_spell_checker(
        config: EngineConfig,
        macros: Vec<MacroDef>,
        word_guard: impl IntoIterator<Item = String>,
        spell: SpellChecker,
    ) -> Result<Self, EngineError> {
        let languages = normalize_languages(&config.spell.languages);
        Self::with_shared_spell_checker(
            config,
            macros,
            word_guard,
            std::sync::Arc::new(spell),
            languages,
        )
    }

    pub fn with_shared_spell_checker(
        config: EngineConfig,
        macros: Vec<MacroDef>,
        word_guard: impl IntoIterator<Item = String>,
        spell: std::sync::Arc<SpellChecker>,
        loaded_languages: Vec<DictionaryLanguage>,
    ) -> Result<Self, EngineError> {
        let registry = MacroRegistry::from_macros(macros)?;
        let guard = word_guard
            .into_iter()
            .map(|w| w.trim().to_lowercase())
            .filter(|w| !w.is_empty())
            .collect();
        let suggestions_enabled = config.suggestions_enabled;
        Ok(Self {
            config,
            buffer: WordBuffer::default(),
            macros: registry,
            spell,
            loaded_languages,
            word_guard: guard,
            suggestions: SuggestionEngine::new(suggestions_enabled),
            active_suggestions: Vec::new(),
            grammar_hints: grammar_hints::GrammarHintTracker::new(),
            undo: UndoStack::default(),
            pending_prompts: HashMap::new(),
            next_prompt_id: 0,
        })
    }

    pub fn config(&self) -> &EngineConfig {
        &self.config
    }

    pub fn update_config(&mut self, config: EngineConfig) {
        self.suggestions.enabled = config.suggestions_enabled;
        let next_langs = normalize_languages(&config.spell.languages);
        if next_langs != self.loaded_languages {
            if let Ok(reloaded) = SpellChecker::for_languages(&next_langs) {
                self.spell = reloaded;
                self.loaded_languages = next_langs;
            }
        }
        self.config = config;
    }

    pub fn macros(&self) -> &MacroRegistry {
        &self.macros
    }

    pub fn macros_mut(&mut self) -> &mut MacroRegistry {
        &mut self.macros
    }

    pub fn word_guard(&self) -> &HashSet<String> {
        &self.word_guard
    }

    pub fn add_word_guard(&mut self, word: &str) {
        let norm = word.trim().to_lowercase();
        if !norm.is_empty() {
            self.word_guard.insert(norm);
        }
    }

    pub fn remove_word_guard(&mut self, word: &str) -> bool {
        self.word_guard.remove(&word.trim().to_lowercase())
    }

    pub fn suggestions(&self) -> &SuggestionEngine {
        &self.suggestions
    }

    pub fn suggestions_mut(&mut self) -> &mut SuggestionEngine {
        &mut self.suggestions
    }

    pub fn undo_history(&self) -> Vec<FixRecord> {
        self.undo.history()
    }

    pub fn active_suggestions(&self) -> &[SuggestionItem] {
        &self.active_suggestions
    }

    pub fn grammar_hints(&self) -> &grammar_hints::GrammarHintTracker {
        &self.grammar_hints
    }

    pub fn grammar_hints_mut(&mut self) -> &mut grammar_hints::GrammarHintTracker {
        &mut self.grammar_hints
    }

    /// Processes a single key event against `state` and emits actions via `sink`.
    pub fn handle_key(
        &mut self,
        event: KeyEvent,
        state: &RuntimeState,
        sink: &mut dyn InputSink,
    ) -> Result<InputDecision, EngineError> {
        if state.paused
            || state.is_password_field
            || state.secure_input
            || state.app_rule == AppRuleMode::Off
        {
            self.buffer.reset_context();
            self.undo.disarm_immediate();
            self.clear_suggestions(sink)?;
            return Ok(InputDecision::default());
        }

        match event {
            KeyEvent::Escape => {
                let mut decision = InputDecision::default();
                if let Some(outcome) = self.grammar_hints.dismiss_active() {
                    decision.dismissed_grammar_rule = Some(outcome.rule_id.to_string());
                    if outcome.newly_muted {
                        decision.muted_grammar_rule = Some(outcome.rule_id.to_string());
                    }
                }
                self.buffer.reset_context();
                self.undo.disarm_immediate();
                self.clear_suggestions(sink)?;
                Ok(decision)
            }
            KeyEvent::Navigation | KeyEvent::PointerOrFocusReset => {
                self.grammar_hints.clear_active();
                self.buffer.reset_context();
                self.undo.disarm_immediate();
                self.clear_suggestions(sink)?;
                Ok(InputDecision::default())
            }
            KeyEvent::Backspace => self.handle_backspace(state, sink),
            KeyEvent::AcceptSuggestion(slot) => self.handle_accept_suggestion(slot, state, sink),
            KeyEvent::Tab => self.handle_tab(state, sink),
            KeyEvent::Enter => self.handle_boundary('\n', state, sink),
            KeyEvent::Char(ch) => {
                if is_word_boundary(ch) {
                    self.handle_boundary(ch, state, sink)
                } else {
                    self.handle_word_char(ch, state, sink)
                }
            }
        }
    }

    /// Completes a deferred `{{field}}` macro prompt once user values are supplied.
    pub fn complete_prompt(
        &mut self,
        prompt_id: u64,
        values: &HashMap<String, String>,
        sink: &mut dyn InputSink,
    ) -> Result<InputDecision, EngineError> {
        let (prompt, erase_count) = self
            .pending_prompts
            .remove(&prompt_id)
            .ok_or(EngineError::UnknownPrompt(prompt_id))?;

        let outcome = render_macro_template(
            &prompt.trigger,
            &prompt.template_body,
            prompt.local_datetime,
            prompt.clipboard.as_deref(),
            Some(values),
            prompt.trailing_boundary,
        );

        let MacroRenderOutcome::Ready(rendered) = outcome else {
            return Err(EngineError::InvalidRule(
                "missing custom prompt values".to_string(),
            ));
        };

        if erase_count > 0 {
            sink.send_backspaces(erase_count)?;
        }
        let effective_paste_mode = self
            .macros
            .get_mut_by_trigger(&prompt.trigger)
            .and_then(|m| m.paste_mode)
            .unwrap_or(self.config.paste_mode);
        let use_paste = should_use_clipboard_paste(&rendered.text, effective_paste_mode);
        emit_rendered(sink, &rendered.text, use_paste, rendered.caret_left_chars)?;

        if let Some(m) = self.macros.get_mut_by_trigger(&prompt.trigger) {
            m.use_count = m.use_count.saturating_add(1);
        }

        let char_count = rendered.text.chars().count();
        let record = self.undo.record(NewFix {
            ts_ms: prompt.now_ms,
            typed: prompt.trigger.clone(),
            result: rendered.text,
            kind: FixKind::Macro,
            boundary_after: prompt.trailing_boundary,
            replaced_char_count: char_count,
            restored_word: prompt.trigger.clone(),
        });

        self.buffer.clear_word();
        self.buffer.trailing_spaces = usize::from(prompt.trailing_boundary == Some(' '));
        self.buffer.prev_was_word_or_punct = true;
        self.clear_suggestions(sink)?;

        Ok(InputDecision {
            suppress_key: true,
            recorded_fix: Some(record),
            ..Default::default()
        })
    }

    fn handle_backspace(
        &mut self,
        state: &RuntimeState,
        sink: &mut dyn InputSink,
    ) -> Result<InputDecision, EngineError> {
        if state.app_rule == AppRuleMode::On {
            if let Some((record, promoted)) = self
                .undo
                .try_backspace_undo(state.now_ms, &mut self.word_guard)
            {
                if record.replaced_char_count > 0 {
                    sink.send_backspaces(record.replaced_char_count)?;
                }
                let mut restored = record.typed.clone();
                if let Some(ch) = record.boundary_after {
                    restored.push(ch);
                }
                let paste = restored.chars().count() > DIRECT_KEY_TYPE_CHAR_LIMIT;
                emit_rendered(sink, &restored, paste, 0)?;

                self.buffer.clear_word();
                self.buffer.trailing_spaces = usize::from(record.boundary_after == Some(' '));
                self.clear_suggestions(sink)?;

                return Ok(InputDecision {
                    suppress_key: true,
                    learned_word_guard: promoted,
                    undone_fix_id: Some(record.id),
                    ..Default::default()
                });
            }
        }

        self.undo.disarm_immediate();
        self.buffer.pop_backspace();
        let suggestions = self.refresh_suggestions(sink)?;
        Ok(InputDecision {
            suggestions,
            ..Default::default()
        })
    }

    fn handle_accept_suggestion(
        &mut self,
        slot: u8,
        state: &RuntimeState,
        sink: &mut dyn InputSink,
    ) -> Result<InputDecision, EngineError> {
        if state.app_rule != AppRuleMode::On || slot == 0 {
            return Ok(InputDecision {
                suggestions: self.active_suggestions.clone(),
                ..Default::default()
            });
        }
        let idx = usize::from(slot - 1);
        let Some(chosen) = self.active_suggestions.get(idx).cloned() else {
            return Ok(InputDecision {
                suggestions: self.active_suggestions.clone(),
                ..Default::default()
            });
        };

        let typed_prefix = self.buffer.current_word.clone();
        let erase_count = typed_prefix.chars().count();
        if erase_count > 0 {
            sink.send_backspaces(erase_count)?;
        }

        let insertion = format!("{} ", chosen.text);
        let paste = insertion.chars().count() > DIRECT_KEY_TYPE_CHAR_LIMIT;
        emit_rendered(sink, &insertion, paste, 0)?;

        let (prev2, prev1) = {
            let (a, b) = self.buffer.prev_two_words();
            (a.map(str::to_string), b.map(str::to_string))
        };
        self.suggestions
            .learn_accepted_word(prev2.as_deref(), prev1.as_deref(), &chosen.text);

        let record = self.undo.record(NewFix {
            ts_ms: state.now_ms,
            typed: typed_prefix,
            result: chosen.text.clone(),
            kind: FixKind::SuggestionAccepted,
            boundary_after: Some(' '),
            replaced_char_count: insertion.chars().count(),
            restored_word: chosen.text.clone(),
        });

        self.buffer.record_committed_word(&chosen.text);
        self.buffer.clear_word();
        self.buffer.trailing_spaces = 1;
        self.buffer.prev_was_word_or_punct = true;
        self.buffer.sentence_start = false;

        let next_suggestions = self.refresh_suggestions(sink)?;
        Ok(InputDecision {
            suppress_key: true,
            suggestions: next_suggestions,
            recorded_fix: Some(record),
            ..Default::default()
        })
    }

    fn handle_tab(
        &mut self,
        state: &RuntimeState,
        sink: &mut dyn InputSink,
    ) -> Result<InputDecision, EngineError> {
        if state.app_rule == AppRuleMode::On && !self.buffer.current_word.is_empty() {
            if let Some(macro_def) = self
                .macros
                .match_for(&self.buffer.current_word, ExpandOn::Tab)
                .cloned()
            {
                let typed_trigger = std::mem::take(&mut self.buffer.current_word);
                let erase = typed_trigger.chars().count();
                return self.execute_macro_with_trigger(
                    macro_def,
                    typed_trigger,
                    erase,
                    None,
                    state,
                    sink,
                );
            }
        }

        if state.app_rule == AppRuleMode::On
            && self.config.suggestions_enabled
            && !self.active_suggestions.is_empty()
            && self.grammar_hints.active_hint().is_none()
        {
            return self.handle_accept_suggestion(1, state, sink);
        }

        if state.app_rule == AppRuleMode::On {
            if let Some(hint) = self.grammar_hints.accept_active() {
                if hint.erase_char_count > 0 {
                    sink.send_backspaces(hint.erase_char_count)?;
                }
                let mut full = hint.suggested_phrase.clone();
                full.push(hint.trailing_boundary);
                let paste = full.chars().count() > DIRECT_KEY_TYPE_CHAR_LIMIT;
                emit_rendered(sink, &full, paste, 0)?;

                let record = self.undo.record(NewFix {
                    ts_ms: state.now_ms,
                    typed: hint.original_phrase,
                    result: hint.suggested_phrase,
                    kind: FixKind::SuggestionAccepted,
                    boundary_after: Some(hint.trailing_boundary),
                    replaced_char_count: full.chars().count(),
                    restored_word: String::new(),
                });

                self.buffer.clear_word();
                self.buffer.trailing_spaces = usize::from(hint.trailing_boundary == ' ');
                self.buffer.prev_was_word_or_punct = true;
                self.buffer.sentence_start = is_sentence_terminator(hint.trailing_boundary);
                self.clear_suggestions(sink)?;

                return Ok(InputDecision {
                    suppress_key: true,
                    recorded_fix: Some(record),
                    ..Default::default()
                });
            }
        }

        self.handle_boundary('\t', state, sink)
    }

    fn handle_word_char(
        &mut self,
        ch: char,
        state: &RuntimeState,
        sink: &mut dyn InputSink,
    ) -> Result<InputDecision, EngineError> {
        self.undo.disarm_immediate();
        self.buffer.push_word_char(ch);

        if state.app_rule == AppRuleMode::On {
            if let Some(macro_def) = self
                .macros
                .match_instant_suffix(&self.buffer.recent_chars)
                .cloned()
            {
                let trigger_chars = macro_def.trigger.chars().count();
                let typed_trigger = tail_chars(&self.buffer.recent_chars, trigger_chars);
                // The triggering character is suppressed by the hook, so only chars already on
                // screen before `ch` need backspaces.
                let erase_on_screen = trigger_chars.saturating_sub(1);
                return self.execute_macro_with_trigger(
                    macro_def,
                    typed_trigger,
                    erase_on_screen,
                    None,
                    state,
                    sink,
                );
            }
        }

        let suggestions = self.refresh_suggestions(sink)?;
        Ok(InputDecision {
            suggestions,
            ..Default::default()
        })
    }

    fn handle_boundary(
        &mut self,
        ch: char,
        state: &RuntimeState,
        sink: &mut dyn InputSink,
    ) -> Result<InputDecision, EngineError> {
        let can_edit = state.app_rule == AppRuleMode::On;
        let skip_token = is_email_like(&self.buffer.non_whitespace_token)
            || is_url_like(&self.buffer.non_whitespace_token);
        self.buffer.push_recent_char(ch);

        if can_edit && ch != '\n' {
            if let Some(macro_def) = self
                .macros
                .match_instant_suffix(&self.buffer.recent_chars)
                .cloned()
            {
                let trigger_chars = macro_def.trigger.chars().count();
                let typed_trigger = tail_chars(&self.buffer.recent_chars, trigger_chars);
                let erase_on_screen = trigger_chars.saturating_sub(1);
                return self.execute_macro_with_trigger(
                    macro_def,
                    typed_trigger,
                    erase_on_screen,
                    None,
                    state,
                    sink,
                );
            }
        }

        if self.buffer.current_word.is_empty() {
            return self.handle_empty_word_boundary(ch, state, sink);
        }

        let word = std::mem::take(&mut self.buffer.current_word);

        // 1. Macro match on Space / Tab.
        if can_edit && (ch == ' ' || ch == '\t') {
            let mode = if ch == '\t' {
                ExpandOn::Tab
            } else {
                ExpandOn::Space
            };
            if let Some(macro_def) = self.macros.match_for(&word, mode).cloned() {
                let erase = word.chars().count();
                let trailing = if mode == ExpandOn::Space {
                    Some(' ')
                } else {
                    None
                };
                return self
                    .execute_macro_with_trigger(macro_def, word, erase, trailing, state, sink);
            }
        }

        let mut replacement: Option<(String, FixKind)> = None;

        // Enter already passes directly to apps (e.g. submitting chat messages),
        // so never rewrite retroactively across `\n` or it causes duplicate sends.
        if can_edit && ch != '\n' && !skip_token {
            // 1b. High-confidence English contractions ("dont" -> "don't", "im" -> "I'm").
            let contraction = if !self.word_guard.contains(&word.to_lowercase()) {
                apply_contraction_rule(&word, &self.config.rules)
            } else {
                None
            };
            // 2. Standalone "i", Caps Lock inversion ("hELLO"), Two-initial capitals ("THis").
            if let Some(fixed) = contraction {
                let final_word =
                    if self.config.rules.capitalize_sentence_start && self.buffer.sentence_start {
                        capitalize_first_char(&fixed)
                    } else {
                        fixed
                    };
                replacement = Some((final_word, FixKind::Autocorrect));
            } else if let Some(cased) = apply_casing_rules(&word, false, &self.config.rules) {
                // If inverted/de-duped casing is still misspelled, refine with SymSpell.
                if let Some(spelled) =
                    self.spell
                        .suggest_correction(&cased, &self.config.spell, &self.word_guard)
                {
                    let final_word = if self.config.rules.capitalize_sentence_start
                        && self.buffer.sentence_start
                    {
                        capitalize_first_char(&spelled)
                    } else {
                        spelled
                    };
                    replacement = Some((final_word, FixKind::Autocorrect));
                } else {
                    let final_word = if self.config.rules.capitalize_sentence_start
                        && self.buffer.sentence_start
                    {
                        capitalize_first_char(&cased)
                    } else {
                        cased
                    };
                    replacement = Some((final_word, FixKind::Casing));
                }
            } else if let Some(corrected) =
                self.spell
                    .suggest_correction(&word, &self.config.spell, &self.word_guard)
            {
                // 3. SymSpell autocorrect (+ sentence-start capitalization if needed).
                let final_word =
                    if self.config.rules.capitalize_sentence_start && self.buffer.sentence_start {
                        capitalize_first_char(&corrected)
                    } else {
                        corrected
                    };
                replacement = Some((final_word, FixKind::Autocorrect));
            } else if let Some(sentence_capped) =
                apply_casing_rules(&word, self.buffer.sentence_start, &self.config.rules)
            {
                // 4. Sentence-start capitalization on an otherwise valid word.
                replacement = Some((sentence_capped, FixKind::Casing));
            }
        }

        let mut rewrite_prev_article: Option<(&'static str, String)> = None;
        let mut drop_repeated_word = false;

        if can_edit && ch == ' ' && !skip_token && replacement.is_none() {
            if let Some(prev_word) = self.buffer.prev_two_words().1 {
                if !self.word_guard.contains(&word.to_lowercase())
                    && is_unintentional_repeated_word(prev_word, &word, &self.config.rules)
                {
                    drop_repeated_word = true;
                } else if let Some(article) =
                    fix_article_before_word(prev_word, &word, &self.config.rules)
                {
                    rewrite_prev_article = Some((article, prev_word.to_string()));
                }
            }
        }

        let committed_word = if drop_repeated_word {
            self.buffer.prev_two_words().1.unwrap_or(&word).to_string()
        } else if let Some((ref final_word, _)) = replacement {
            final_word.clone()
        } else {
            word.clone()
        };

        let prev_word_for_hint = self.buffer.prev_two_words().1.map(str::to_string);

        if !drop_repeated_word {
            self.buffer.record_committed_word(&committed_word);
        }
        self.buffer.trailing_spaces = usize::from(ch == ' ');
        self.buffer.prev_was_word_or_punct = true;
        self.buffer.sentence_start = is_sentence_terminator(ch);

        if drop_repeated_word {
            // Erase duplicate word and keep the single space that followed the first occurrence.
            let erase_count = word.chars().count();
            sink.send_backspaces(erase_count)?;
            let record = self.undo.record(NewFix {
                ts_ms: state.now_ms,
                typed: format!("{committed_word} {word}"),
                result: committed_word.clone(),
                kind: FixKind::Autocorrect,
                boundary_after: Some(' '),
                replaced_char_count: 0,
                restored_word: format!("{word} "),
            });
            let suggestions = self.refresh_suggestions(sink)?;
            return Ok(InputDecision {
                suppress_key: true,
                suggestions,
                recorded_fix: Some(record),
                ..Default::default()
            });
        }

        if let Some((fixed_article, prev_word)) = rewrite_prev_article {
            let erase_count = prev_word.chars().count() + 1 + word.chars().count();
            sink.send_backspaces(erase_count)?;
            let full = format!("{fixed_article} {word}{ch}");
            let paste = full.chars().count() > DIRECT_KEY_TYPE_CHAR_LIMIT;
            emit_rendered(sink, &full, paste, 0)?;
            let record = self.undo.record(NewFix {
                ts_ms: state.now_ms,
                typed: format!("{prev_word} {word}"),
                result: format!("{fixed_article} {word}"),
                kind: FixKind::Autocorrect,
                boundary_after: Some(ch),
                replaced_char_count: full.chars().count(),
                restored_word: format!("{prev_word} {word}"),
            });
            let suggestions = self.refresh_suggestions(sink)?;
            return Ok(InputDecision {
                suppress_key: true,
                suggestions,
                recorded_fix: Some(record),
                ..Default::default()
            });
        }

        if let Some((final_word, kind)) = replacement {
            let erase_count = word.chars().count();
            sink.send_backspaces(erase_count)?;
            let mut full = final_word.clone();
            full.push(ch);
            let paste = full.chars().count() > DIRECT_KEY_TYPE_CHAR_LIMIT;
            emit_rendered(sink, &full, paste, 0)?;

            let restored_word = word.clone();
            let record = self.undo.record(NewFix {
                ts_ms: state.now_ms,
                typed: word,
                result: final_word,
                kind,
                boundary_after: Some(ch),
                replaced_char_count: full.chars().count(),
                restored_word,
            });
            let suggestions = self.refresh_suggestions(sink)?;
            return Ok(InputDecision {
                suppress_key: true,
                suggestions,
                recorded_fix: Some(record),
                ..Default::default()
            });
        }

        self.undo.disarm_immediate();
        let active_hint = if !skip_token {
            self.grammar_hints
                .evaluate_phrase(prev_word_for_hint.as_deref(), &word, ch)
                .cloned()
        } else {
            self.grammar_hints.clear_active();
            None
        };
        if let Some(hint) = active_hint {
            let item = SuggestionItem {
                text: hint.suggested_phrase.clone(),
                source: SuggestionSource::GrammarHint,
                score: 1_000_000,
            };
            self.active_suggestions = vec![item.clone()];
            sink.show_suggestions(&self.active_suggestions)?;
            return Ok(InputDecision {
                suggestions: self.active_suggestions.clone(),
                active_grammar_hint: Some(hint.to_display()),
                ..Default::default()
            });
        }
        let suggestions = self.refresh_suggestions(sink)?;
        Ok(InputDecision {
            suggestions,
            ..Default::default()
        })
    }

    fn handle_empty_word_boundary(
        &mut self,
        ch: char,
        state: &RuntimeState,
        sink: &mut dyn InputSink,
    ) -> Result<InputDecision, EngineError> {
        let can_edit = state.app_rule == AppRuleMode::On;

        // Double space -> ". "
        if can_edit
            && ch == ' '
            && self.config.rules.double_space_to_period
            && self.buffer.trailing_spaces == 1
            && self.buffer.prev_was_word_or_punct
        {
            sink.send_backspaces(1)?;
            emit_rendered(sink, ". ", false, 0)?;
            self.buffer.trailing_spaces = 1;
            self.buffer.prev_was_word_or_punct = false;
            self.buffer.sentence_start = true;
            let record = self.undo.record(NewFix {
                ts_ms: state.now_ms,
                typed: "  ".to_string(),
                result: ". ".to_string(),
                kind: FixKind::Punctuation,
                boundary_after: None,
                replaced_char_count: 2,
                restored_word: String::new(),
            });
            self.clear_suggestions(sink)?;
            return Ok(InputDecision {
                suppress_key: true,
                recorded_fix: Some(record),
                ..Default::default()
            });
        }

        // Remove space before . , ; : ! ?
        if can_edit
            && self.config.rules.remove_space_before_punctuation
            && is_space_trim_punctuation(ch)
            && self.buffer.trailing_spaces > 0
        {
            let spaces = self.buffer.trailing_spaces;
            sink.send_backspaces(spaces)?;
            let punct_str = ch.to_string();
            emit_rendered(sink, &punct_str, false, 0)?;
            self.buffer.trailing_spaces = 0;
            self.buffer.prev_was_word_or_punct = true;
            self.buffer.sentence_start = is_sentence_terminator(ch);

            let mut typed_seq = " ".repeat(spaces);
            typed_seq.push(ch);
            let record = self.undo.record(NewFix {
                ts_ms: state.now_ms,
                typed: typed_seq,
                result: punct_str,
                kind: FixKind::Punctuation,
                boundary_after: None,
                replaced_char_count: 1,
                restored_word: String::new(),
            });
            self.clear_suggestions(sink)?;
            return Ok(InputDecision {
                suppress_key: true,
                recorded_fix: Some(record),
                ..Default::default()
            });
        }

        self.undo.disarm_immediate();
        if ch == ' ' {
            self.buffer.trailing_spaces += 1;
        } else {
            self.buffer.trailing_spaces = 0;
            if is_sentence_terminator(ch) {
                self.buffer.sentence_start = true;
            }
            if ch != '\t' {
                self.buffer.prev_was_word_or_punct = true;
            }
        }

        let suggestions = self.refresh_suggestions(sink)?;
        Ok(InputDecision {
            suggestions,
            ..Default::default()
        })
    }

    fn execute_macro_with_trigger(
        &mut self,
        macro_def: MacroDef,
        typed_trigger: String,
        erase_on_screen: usize,
        trailing_boundary: Option<char>,
        state: &RuntimeState,
        sink: &mut dyn InputSink,
    ) -> Result<InputDecision, EngineError> {
        self.buffer.clear_word();
        self.buffer.clear_instant_tail();
        match render_macro_template(
            &typed_trigger,
            &macro_def.body,
            state.local_datetime,
            state.clipboard.as_deref(),
            None,
            trailing_boundary,
        ) {
            MacroRenderOutcome::NeedsPrompt { fields } => {
                self.next_prompt_id = self.next_prompt_id.saturating_add(1);
                let prompt = PendingPrompt {
                    id: self.next_prompt_id,
                    trigger: typed_trigger,
                    template_body: macro_def.body,
                    fields,
                    trailing_boundary,
                    now_ms: state.now_ms,
                    local_datetime: state.local_datetime,
                    clipboard: state.clipboard.clone(),
                };
                self.pending_prompts
                    .insert(prompt.id, (prompt.clone(), erase_on_screen));
                sink.request_prompt(&prompt)?;
                self.clear_suggestions(sink)?;
                Ok(InputDecision {
                    suppress_key: true,
                    pending_prompt: Some(prompt),
                    ..Default::default()
                })
            }
            MacroRenderOutcome::Ready(rendered) => {
                if erase_on_screen > 0 {
                    sink.send_backspaces(erase_on_screen)?;
                }
                let effective_paste_mode = macro_def.paste_mode.unwrap_or(self.config.paste_mode);
                let use_paste = should_use_clipboard_paste(&rendered.text, effective_paste_mode);
                emit_rendered(sink, &rendered.text, use_paste, rendered.caret_left_chars)?;

                if let Some(m) = self.macros.get_mut_by_trigger(&macro_def.trigger) {
                    m.use_count = m.use_count.saturating_add(1);
                }

                let char_count = rendered.text.chars().count();
                let record = self.undo.record(NewFix {
                    ts_ms: state.now_ms,
                    typed: typed_trigger.clone(),
                    result: rendered.text,
                    kind: FixKind::Macro,
                    boundary_after: None,
                    replaced_char_count: char_count,
                    restored_word: typed_trigger.clone(),
                });

                self.buffer.trailing_spaces = usize::from(trailing_boundary == Some(' '));
                self.buffer.prev_was_word_or_punct = true;
                self.buffer.sentence_start = trailing_boundary.is_some_and(is_sentence_terminator);
                self.clear_suggestions(sink)?;

                Ok(InputDecision {
                    suppress_key: true,
                    recorded_fix: Some(record),
                    ..Default::default()
                })
            }
        }
    }

    fn refresh_suggestions(
        &mut self,
        sink: &mut dyn InputSink,
    ) -> Result<Vec<SuggestionItem>, EngineError> {
        if !self.config.suggestions_enabled {
            self.clear_suggestions(sink)?;
            return Ok(Vec::new());
        }

        let (prev2, prev1) = self.buffer.prev_two_words();
        let items = self
            .suggestions
            .suggest(&self.buffer.current_word, prev2, prev1, &self.spell);
        self.active_suggestions = items.clone();
        if items.is_empty() {
            sink.hide_suggestions()?;
        } else {
            sink.show_suggestions(&items)?;
        }
        Ok(items)
    }

    fn clear_suggestions(&mut self, sink: &mut dyn InputSink) -> Result<(), EngineError> {
        if !self.active_suggestions.is_empty() {
            self.active_suggestions.clear();
        }
        sink.hide_suggestions()
    }
}

fn emit_rendered(
    sink: &mut dyn InputSink,
    text: &str,
    use_clipboard_paste: bool,
    caret_left_chars: usize,
) -> Result<(), EngineError> {
    if use_clipboard_paste {
        sink.paste_text_and_restore(text)?;
    } else if !text.is_empty() {
        sink.send_text(text)?;
    }
    if caret_left_chars > 0 {
        sink.move_caret_left(caret_left_chars)?;
    }
    Ok(())
}

fn tail_chars(text: &str, count: usize) -> String {
    let total = text.chars().count();
    let skip = total.saturating_sub(count);
    text.chars().skip(skip).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::spelling::Aggressiveness;
    use chrono::NaiveDate;
    use sink::MemoryTextSink;
    use std::time::Instant;

    fn dt(y: i32, m: u32, d: u32, hh: u32, mm: u32) -> chrono::NaiveDateTime {
        NaiveDate::from_ymd_opt(y, m, d)
            .expect("valid date")
            .and_hms_opt(hh, mm, 0)
            .expect("valid time")
    }

    fn test_state() -> RuntimeState {
        RuntimeState {
            paused: false,
            is_password_field: false,
            secure_input: false,
            app_rule: AppRuleMode::On,
            now_ms: 1_000,
            local_datetime: dt(2026, 12, 10, 17, 5),
            clipboard: Some("CLIP_VAL".to_string()),
        }
    }

    fn sample_macros() -> Vec<MacroDef> {
        vec![
            MacroDef {
                id: 1,
                trigger: "omw".to_string(),
                body: "on my way".to_string(),
                group: "Chat".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 0,
                paste_mode: None,
            },
            MacroDef {
                id: 2,
                trigger: "sig".to_string(),
                body: "Best,\nNips ({date} {time})".to_string(),
                group: "Email".to_string(),
                expand_on: ExpandOn::Tab,
                use_count: 0,
                paste_mode: None,
            },
            MacroDef {
                id: 3,
                trigger: ";brb".to_string(),
                body: "be right back".to_string(),
                group: "Chat".to_string(),
                expand_on: ExpandOn::Instantly,
                use_count: 0,
                paste_mode: None,
            },
            MacroDef {
                id: 4,
                trigger: "tag".to_string(),
                body: "[{{cursor}}]".to_string(),
                group: "Support".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 0,
                paste_mode: None,
            },
            MacroDef {
                id: 5,
                trigger: "due".to_string(),
                body: "Due {{date+3d}} from {clipboard}".to_string(),
                group: "Email".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 0,
                paste_mode: None,
            },
            MacroDef {
                id: 6,
                trigger: "greet".to_string(),
                body: "Hi {{customer}}, ticket {{ticket_id}} ready.".to_string(),
                group: "Support".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 0,
                paste_mode: None,
            },
            MacroDef {
                id: 7,
                trigger: "longmac".to_string(),
                body: "x".repeat(240),
                group: "Support".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 0,
                paste_mode: None,
            },
        ]
    }

    fn build_engine(sentence_cap: bool) -> Engine {
        let mut cfg = EngineConfig::default();
        cfg.rules.capitalize_sentence_start = sentence_cap;
        cfg.suggestions_enabled = true;
        Engine::new(cfg, sample_macros(), ["tehguard".to_string()]).expect("engine builds")
    }

    fn type_seq(
        engine: &mut Engine,
        sink: &mut MemoryTextSink,
        state: &RuntimeState,
        text: &str,
    ) -> InputDecision {
        let mut last = InputDecision::default();
        for ch in text.chars() {
            let ev = match ch {
                '\n' => KeyEvent::Enter,
                '\t' => KeyEvent::Tab,
                other => KeyEvent::Char(other),
            };
            last = engine.handle_key(ev.clone(), state, sink).expect("key ok");
            if !last.suppress_key {
                sink.push_unhandled_key(&ev);
            }
        }
        last
    }

    #[test]
    fn macro_space_and_case_adaptation() {
        let mut engine = build_engine(false);
        let mut sink = MemoryTextSink::default();
        let st = test_state();
        type_seq(&mut engine, &mut sink, &st, "omw ");
        assert_eq!(sink.text(), "on my way ");

        let mut sink2 = MemoryTextSink::default();
        let mut engine2 = build_engine(false);
        type_seq(&mut engine2, &mut sink2, &st, "Omw ");
        assert_eq!(sink2.text(), "On my way ");

        let mut sink3 = MemoryTextSink::default();
        let mut engine3 = build_engine(false);
        type_seq(&mut engine3, &mut sink3, &st, "OMW ");
        assert_eq!(sink3.text(), "ON MY WAY ");
    }

    #[test]
    fn macro_tab_instant_cursor_date_math_clipboard_and_long_paste() {
        let st = test_state();

        let mut engine = build_engine(false);
        let mut sink = MemoryTextSink::default();
        type_seq(&mut engine, &mut sink, &st, "sig\t");
        assert_eq!(sink.text(), "Best,\nNips (2026-12-10 17:05)");

        let mut engine2 = build_engine(false);
        let mut sink2 = MemoryTextSink::default();
        type_seq(&mut engine2, &mut sink2, &st, ";brb");
        assert_eq!(sink2.text(), "be right back");

        let mut engine3 = build_engine(false);
        let mut sink3 = MemoryTextSink::default();
        type_seq(&mut engine3, &mut sink3, &st, "tag ");
        assert_eq!(sink3.text(), "[] ");
        assert_eq!(sink3.caret, 1);

        let mut engine4 = build_engine(false);
        let mut sink4 = MemoryTextSink::default();
        type_seq(&mut engine4, &mut sink4, &st, "due ");
        assert_eq!(sink4.text(), "Due 2026-12-13 from CLIP_VAL ");

        let mut engine5 = build_engine(false);
        let mut sink5 = MemoryTextSink::default();
        type_seq(&mut engine5, &mut sink5, &st, "longmac ");
        assert_eq!(sink5.paste_calls, 1);
        assert_eq!(sink5.text().len(), 241);

        // Auto uses collective paste for multi-line macros (like sig), keystrokes for short single-line (omw)
        assert_eq!(sink.paste_calls, 1);

        let cfg_collective = EngineConfig {
            paste_mode: PasteMode::CollectivePaste,
            ..Default::default()
        };
        let mut eng_col = Engine::new(cfg_collective, sample_macros(), []).expect("init");
        let mut sink_col = MemoryTextSink::default();
        type_seq(&mut eng_col, &mut sink_col, &st, "omw ");
        assert_eq!(sink_col.paste_calls, 1);
        assert_eq!(sink_col.text(), "on my way ");

        let cfg_keys = EngineConfig {
            paste_mode: PasteMode::Keystroke,
            ..Default::default()
        };
        let mut eng_keys = Engine::new(cfg_keys, sample_macros(), []).expect("init");
        let mut sink_keys = MemoryTextSink::default();
        type_seq(&mut eng_keys, &mut sink_keys, &st, "sig\t");
        assert_eq!(sink_keys.paste_calls, 0);
        assert_eq!(sink_keys.text(), "Best,\nNips (2026-12-10 17:05)");
    }

    #[test]
    fn macro_custom_prompt_completion() {
        let mut engine = build_engine(false);
        let mut sink = MemoryTextSink::default();
        let st = test_state();

        let decision = type_seq(&mut engine, &mut sink, &st, "greet ");
        let prompt = decision.pending_prompt.expect("prompt requested");
        assert_eq!(prompt.fields, vec!["customer", "ticket_id"]);
        assert_eq!(sink.text(), "greet");

        let mut answers = HashMap::new();
        answers.insert("customer".to_string(), "Alex".to_string());
        answers.insert("ticket_id".to_string(), "42".to_string());
        engine
            .complete_prompt(prompt.id, &answers, &mut sink)
            .expect("prompt completes");
        assert_eq!(sink.text(), "Hi Alex, ticket 42 ready. ");
    }

    #[test]
    fn autocorrect_aggressiveness_and_exclusions() {
        let st = test_state();

        // Conservative: distance 1 and len >= 5 -> "tehh" (len 4) ignored, "recieve" (len 7, dist 1/2) check
        let mut cfg = EngineConfig::default();
        cfg.spell.aggressiveness = Aggressiveness::Conservative;
        cfg.rules.capitalize_sentence_start = false;
        let mut engine = Engine::new(cfg, vec![], ["tehguard".to_string()]).expect("init");
        let mut sink = MemoryTextSink::default();
        type_seq(&mut engine, &mut sink, &st, "teh ");
        assert_eq!(sink.text(), "teh "); // len 3 skipped in Conservative

        // Balanced: len >= 4, dist <= 2 -> "recieve" -> "receive", "wrok" -> "work"
        let mut engine_bal = build_engine(false);
        let mut sink_bal = MemoryTextSink::default();
        type_seq(
            &mut engine_bal,
            &mut sink_bal,
            &st,
            "recieve h2o my_var_name dev@example.com https://example.com TEH tehguard ",
        );
        let out = sink_bal.text();
        assert!(out.contains("receive "), "got: {out}");
        assert!(out.contains("h2o "));
        assert!(out.contains("my_var_name "));
        assert!(out.contains("dev@example.com "));
        assert!(out.contains("https://example.com "));
        assert!(out.contains("TEH "));
        assert!(out.contains("tehguard "));

        // Bold: len >= 3 -> "teh" -> "the"
        let mut cfg_bold = EngineConfig::default();
        cfg_bold.spell.aggressiveness = Aggressiveness::Bold;
        cfg_bold.rules.capitalize_sentence_start = false;
        let mut engine_bold = Engine::new(cfg_bold, vec![], []).expect("init");
        let mut sink_bold = MemoryTextSink::default();
        type_seq(&mut engine_bold, &mut sink_bold, &st, "teh ");
        assert_eq!(sink_bold.text(), "the ");
    }

    #[test]
    fn capitalization_and_punctuation_rules() {
        let mut engine = build_engine(true);
        let mut sink = MemoryTextSink::default();
        let st = test_state();

        type_seq(
            &mut engine,
            &mut sink,
            &st,
            "hello world  i need THis hELLO , okay .",
        );
        assert_eq!(sink.text(), "Hello world. I need This Hello, okay.");
    }

    #[test]
    fn enter_never_rewrites_or_duplicates_submitted_word() {
        let mut cfg = EngineConfig::default();
        cfg.spell.aggressiveness = Aggressiveness::Bold;
        cfg.rules.capitalize_sentence_start = true;
        let mut engine = Engine::new(cfg, sample_macros(), []).expect("init");
        let mut sink = MemoryTextSink::default();
        let st = test_state();

        type_seq(&mut engine, &mut sink, &st, "yes\ntesting\nrecieve\n");
        assert_eq!(sink.typed_calls, 0);
        assert_eq!(sink.paste_calls, 0);
        assert_eq!(sink.text(), "yes\ntesting\nrecieve\n");

        // Next word followed by Space still capitalizes cleanly after newline
        type_seq(&mut engine, &mut sink, &st, "hello ");
        assert_eq!(sink.text(), "yes\ntesting\nrecieve\nHello ");
    }

    #[test]
    fn undo_within_two_seconds_and_word_guard_learning() {
        let mut cfg = EngineConfig::default();
        cfg.spell.aggressiveness = Aggressiveness::Bold;
        cfg.rules.capitalize_sentence_start = false;
        let mut engine = Engine::new(cfg, vec![], []).expect("init");
        let mut sink = MemoryTextSink::default();

        // 1st correction + undo within 2s
        let st1 = RuntimeState {
            now_ms: 1_000,
            ..test_state()
        };
        type_seq(&mut engine, &mut sink, &st1, "teh ");
        assert_eq!(sink.text(), "the ");

        let st_undo1 = RuntimeState {
            now_ms: 2_500,
            ..test_state()
        };
        let d1 = engine
            .handle_key(KeyEvent::Backspace, &st_undo1, &mut sink)
            .expect("undo 1");
        assert!(d1.suppress_key);
        assert!(d1.learned_word_guard.is_none());
        assert_eq!(sink.text(), "teh ");

        // 2nd correction + undo -> auto-learns into Word Guard
        let st2 = RuntimeState {
            now_ms: 4_000,
            ..test_state()
        };
        type_seq(&mut engine, &mut sink, &st2, "teh ");
        let st_undo2 = RuntimeState {
            now_ms: 5_000,
            ..test_state()
        };
        let d2 = engine
            .handle_key(KeyEvent::Backspace, &st_undo2, &mut sink)
            .expect("undo 2");
        assert_eq!(d2.learned_word_guard.as_deref(), Some("teh"));

        // 3rd time stays untouched because "teh" is now in Word Guard
        let mut sink3 = MemoryTextSink::default();
        type_seq(&mut engine, &mut sink3, &st2, "teh ");
        assert_eq!(sink3.text(), "teh ");
    }

    #[test]
    fn undo_expires_after_two_seconds_and_keeps_max_20() {
        let mut engine = build_engine(false);
        let mut sink = MemoryTextSink::default();
        for idx in 0..25_u64 {
            let st = RuntimeState {
                now_ms: 1_000 + idx * 100,
                ..test_state()
            };
            type_seq(&mut engine, &mut sink, &st, "i ");
        }
        assert_eq!(engine.undo_history().len(), 20);

        let expired_st = RuntimeState {
            now_ms: 20_000,
            ..test_state()
        };
        let d = engine
            .handle_key(KeyEvent::Backspace, &expired_st, &mut sink)
            .expect("expired backspace");
        assert!(!d.suppress_key);
    }

    #[test]
    fn suggestions_learn_only_from_accepted_words_and_support_tab_alt() {
        let mut engine = build_engine(false);
        let mut sink = MemoryTextSink::default();
        let st = test_state();

        // Raw typing does not create n-gram predictions for "thank" -> "you"
        type_seq(&mut engine, &mut sink, &st, "thank you ");
        assert!(engine.suggestions().bigrams.is_empty());

        // Type prefix "definitel" -> prefix suggestion top pick is "definitely"
        let mut sink2 = MemoryTextSink::default();
        let d = type_seq(&mut engine, &mut sink2, &st, "definitel");
        assert!(d.suggestions.iter().any(|s| s.text == "definitely"));

        // Accept top pick via Tab -> replaces "definitel" with "definitely " and learns unigram
        let accept = engine
            .handle_key(KeyEvent::Tab, &st, &mut sink2)
            .expect("tab accept");
        assert!(accept.suppress_key);
        assert_eq!(sink2.text(), "definitely ");
        assert!(engine.suggestions().unigrams.contains_key("definitely"));

        // Accept another word in context -> populates bigram table
        let d2 = type_seq(&mut engine, &mut sink2, &st, "we");
        assert!(!d2.suggestions.is_empty());
        engine
            .handle_key(KeyEvent::AcceptSuggestion(1), &st, &mut sink2)
            .expect("alt+1 accept");
        assert!(engine.suggestions().bigrams.contains_key("definitely"));

        // Next-word suggestion appears immediately after space
        type_seq(&mut engine, &mut sink2, &st, "definitely ");
        assert!(!engine.active_suggestions().is_empty());
    }

    #[test]
    fn rich_dictionary_contractions_and_multilang_corrections() {
        let mut cfg = EngineConfig::default();
        cfg.rules.capitalize_sentence_start = false;
        cfg.spell.languages = vec![
            DictionaryLanguage::En,
            DictionaryLanguage::Es,
            DictionaryLanguage::Fr,
            DictionaryLanguage::De,
        ];
        let mut engine = Engine::new(cfg, vec![], []).expect("multi-lang init");
        let mut sink = MemoryTextSink::default();
        let st = test_state();

        // Rich 82k English words stay intact, contractions aren't mangled, typos fix accurately
        type_seq(
            &mut engine,
            &mut sink,
            &st,
            "don't restaurant accommodation definately ",
        );
        assert_eq!(sink.text(), "don't restaurant accommodation definitely ");

        // Multi-language: Spanish / French / German words are recognized cleanly without corrupting
        let mut sink_multi = MemoryTextSink::default();
        type_seq(
            &mut engine,
            &mut sink_multi,
            &st,
            "buenos gracias bonjour merci danke ",
        );
        assert_eq!(sink_multi.text(), "buenos gracias bonjour merci danke ");

        // Spanish typo autocorrect works cleanly
        let mut sink_es = MemoryTextSink::default();
        type_seq(&mut engine, &mut sink_es, &st, "gracis ");
        assert_eq!(sink_es.text(), "gracias ");
    }

    #[test]
    fn privacy_gates_pause_password_secure_and_app_rules() {
        let st = test_state();

        for blocked_state in [
            RuntimeState {
                paused: true,
                ..st.clone()
            },
            RuntimeState {
                is_password_field: true,
                ..st.clone()
            },
            RuntimeState {
                secure_input: true,
                ..st.clone()
            },
            RuntimeState {
                app_rule: AppRuleMode::Off,
                ..st.clone()
            },
        ] {
            let mut engine = build_engine(true);
            let mut sink = MemoryTextSink::default();
            type_seq(&mut engine, &mut sink, &blocked_state, "omw teh ");
            assert_eq!(sink.text(), "omw teh ");
            assert!(sink.suggestions.is_empty());
        }

        // SuggestOnly shows suggestions without modifying text
        let suggest_only = RuntimeState {
            app_rule: AppRuleMode::SuggestOnly,
            ..st
        };
        let mut engine = build_engine(true);
        let mut sink = MemoryTextSink::default();
        let d = type_seq(&mut engine, &mut sink, &suggest_only, "omw def");
        assert!(!d.suggestions.is_empty());
        assert_eq!(sink.text(), "omw def");
    }

    #[test]
    fn key_handling_p99_under_one_millisecond() {
        let mut cfg = EngineConfig::default();
        cfg.spell.aggressiveness = Aggressiveness::Balanced;
        let mut engine = Engine::new(cfg, sample_macros(), []).expect("init");
        let mut sink = MemoryTextSink::default();
        let st = test_state();

        let corpus = "the quick brown fox jumps over the lazy dog recieve seperately definately ";
        let mut latencies_ns = Vec::with_capacity(2_000);

        for _ in 0..25 {
            for ch in corpus.chars() {
                let ev = KeyEvent::Char(ch);
                let t0 = Instant::now();
                let d = engine.handle_key(ev.clone(), &st, &mut sink).expect("ok");
                let elapsed = t0.elapsed().as_nanos();
                latencies_ns.push(elapsed);
                if !d.suppress_key {
                    sink.push_unhandled_key(&ev);
                }
            }
        }

        latencies_ns.sort_unstable();
        let p99_idx = (latencies_ns.len() * 99) / 100;
        let p99_ns = latencies_ns[p99_idx];
        assert!(
            p99_ns < 1_000_000,
            "key handling p99 exceeded 1 ms budget: {} ns",
            p99_ns
        );
    }

    #[test]
    fn date_math_units_and_macro_validation() {
        let mut engine = build_engine(false);
        assert!(engine
            .macros_mut()
            .upsert(MacroDef {
                id: 99,
                trigger: "   ".to_string(),
                body: "nope".to_string(),
                group: "All".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 0,
                paste_mode: None,
            })
            .is_err());

        engine
            .macros_mut()
            .upsert(MacroDef {
                id: 100,
                trigger: "dmath".to_string(),
                body: "{{date-2w}}|{{date+1m}}|{{date-1y}}".to_string(),
                group: "All".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 0,
                paste_mode: None,
            })
            .expect("valid macro");
        let mut sink = MemoryTextSink::default();
        type_seq(&mut engine, &mut sink, &test_state(), "dmath ");
        assert_eq!(sink.text(), "2026-11-26|2027-01-10|2025-12-10 ");
    }

    #[test]
    fn ignore_capitalized_punctuation_undo_and_unknown_prompt() {
        let mut cfg = EngineConfig::default();
        cfg.spell.ignore_capitalized = true;
        cfg.spell.aggressiveness = Aggressiveness::Balanced;
        cfg.rules.capitalize_sentence_start = false;
        let mut engine = Engine::new(cfg, vec![], []).expect("init");
        let mut sink = MemoryTextSink::default();
        let st = test_state();

        type_seq(&mut engine, &mut sink, &st, "Recieve ");
        assert_eq!(sink.text(), "Recieve ");

        // Punctuation double-space undo
        type_seq(&mut engine, &mut sink, &st, "hello  ");
        assert_eq!(sink.text(), "Recieve hello. ");
        let undo_dot = engine
            .handle_key(KeyEvent::Backspace, &st, &mut sink)
            .expect("undo dot");
        assert!(undo_dot.suppress_key);
        assert_eq!(sink.text(), "Recieve hello  ");

        // Navigation clears buffer cleanly
        engine
            .handle_key(KeyEvent::Navigation, &st, &mut sink)
            .expect("nav reset");
        assert!(engine.active_suggestions().is_empty());

        // Unknown prompt error check
        let err = engine.complete_prompt(999, &HashMap::new(), &mut sink);
        assert!(matches!(err, Err(EngineError::UnknownPrompt(999))));

        // Word guard add/remove helpers
        engine.add_word_guard("Recieve");
        assert!(engine.word_guard().contains("recieve"));
        assert!(engine.remove_word_guard("recieve"));
    }

    #[test]
    fn grammar_hints_never_auto_rewrite_tab_accepts_and_escape_mutes_after_three() {
        let mut cfg = EngineConfig::default();
        cfg.rules.capitalize_sentence_start = false;
        let mut engine = Engine::new(cfg, vec![], []).expect("engine init");
        let mut sink = MemoryTextSink::default();
        let st = test_state();

        // 1. Typing "your welcome!" must NOT auto-rewrite.
        type_seq(&mut engine, &mut sink, &st, "your welcome!");
        assert_eq!(sink.text(), "your welcome!");
        assert!(engine.grammar_hints().active_hint().is_some());
        assert_eq!(
            engine.active_suggestions().first().map(|s| s.source),
            Some(SuggestionSource::GrammarHint)
        );

        // 2. Pressing Tab accepts the quiet hint cleanly.
        let accepted = engine
            .handle_key(KeyEvent::Tab, &st, &mut sink)
            .expect("tab accept");
        assert!(accepted.suppress_key);
        assert_eq!(sink.text(), "you're welcome!");
        assert!(engine.grammar_hints().active_hint().is_none());

        // 3. Typing "their is " shows a hint without modifying text; 3 Escapes mute the rule.
        for attempt in 1..=3_u8 {
            sink = MemoryTextSink::default();
            engine
                .handle_key(KeyEvent::Navigation, &st, &mut sink)
                .expect("reset");
            type_seq(&mut engine, &mut sink, &st, "their is ");
            assert_eq!(sink.text(), "their is ");
            let dismissed = engine
                .handle_key(KeyEvent::Escape, &st, &mut sink)
                .expect("escape dismiss");
            assert_eq!(
                dismissed.dismissed_grammar_rule.as_deref(),
                Some("their_is")
            );
            assert_eq!(dismissed.muted_grammar_rule.is_some(), attempt == 3);
        }

        assert!(engine.grammar_hints().is_muted("their_is"));
        sink = MemoryTextSink::default();
        type_seq(&mut engine, &mut sink, &st, "their is ");
        assert_eq!(sink.text(), "their is ");
        assert!(engine.grammar_hints().active_hint().is_none());
    }

    #[test]
    fn per_macro_paste_mode_overrides_global_setting() {
        let cfg = EngineConfig {
            paste_mode: PasteMode::Auto,
            ..EngineConfig::default()
        };
        let macros = vec![
            MacroDef {
                id: 1,
                trigger: "mline_type".to_string(),
                body: "line1\nline2".to_string(),
                group: "All".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 0,
                paste_mode: Some(PasteMode::Keystroke),
            },
            MacroDef {
                id: 2,
                trigger: "short_paste".to_string(),
                body: "hi".to_string(),
                group: "All".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 0,
                paste_mode: Some(PasteMode::CollectivePaste),
            },
        ];
        let mut engine = Engine::new(cfg, macros, []).expect("engine init");
        let mut sink = MemoryTextSink::default();
        let st = test_state();

        // Multi-line macro with Keystroke override uses direct typing, NOT clipboard paste.
        type_seq(&mut engine, &mut sink, &st, "mline_type ");
        assert_eq!(sink.paste_calls, 0);
        assert_eq!(sink.text(), "line1\nline2 ");

        // Short single-line macro with CollectivePaste override uses clipboard paste.
        sink = MemoryTextSink::default();
        type_seq(&mut engine, &mut sink, &st, "short_paste ");
        assert_eq!(sink.paste_calls, 1);
        assert_eq!(sink.text(), "hi ");
    }
}
