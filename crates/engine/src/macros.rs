use std::collections::{HashMap, HashSet};

use chrono::{Days, Months, NaiveDate, NaiveDateTime};
use serde::{Deserialize, Serialize};

use crate::error::EngineError;

/// Maximum character length sent via direct key events before using clipboard paste + restore.
pub const DIRECT_KEY_TYPE_CHAR_LIMIT: usize = 200;

/// When a macro trigger expands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExpandOn {
    #[default]
    Space,
    Tab,
    Instantly,
}

/// How macro replacement text is delivered to the target application.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PasteMode {
    /// Pastes via clipboard whenever text is multi-line (`\n`) or over 200 chars;
    /// uses direct Unicode keystrokes for short single-line triggers.
    #[default]
    Auto,
    /// Always pastes the entire replacement collectively via clipboard + restore.
    CollectivePaste,
    /// Always types character-by-character via synthetic key events.
    Keystroke,
}

/// Decides whether `text` should be delivered via collective clipboard paste or keystrokes.
pub fn should_use_clipboard_paste(text: &str, mode: PasteMode) -> bool {
    match mode {
        PasteMode::Auto => text.contains('\n') || text.chars().count() > DIRECT_KEY_TYPE_CHAR_LIMIT,
        PasteMode::CollectivePaste => true,
        PasteMode::Keystroke => false,
    }
}

/// User-defined text expansion macro.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MacroDef {
    pub id: i64,
    pub trigger: String,
    pub body: String,
    pub group: String,
    pub expand_on: ExpandOn,
    pub use_count: u64,
    #[serde(default)]
    pub paste_mode: Option<PasteMode>,
}

/// Unit for `{{date+N<unit>}}` arithmetic.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DateUnit {
    Days,
    Weeks,
    Months,
    Years,
}

/// Parsed template token for a macro body.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Token {
    Literal(String),
    Date,
    Time,
    Clipboard,
    Cursor,
    DateOffset {
        sign: i32,
        amount: u32,
        unit: DateUnit,
    },
    Custom(String),
}

/// Rendered expansion ready to be delivered to `InputSink`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderedMacro {
    pub text: String,
    pub caret_left_chars: usize,
    pub use_clipboard_paste: bool,
}

/// Result of attempting to expand a macro template.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MacroRenderOutcome {
    Ready(RenderedMacro),
    NeedsPrompt { fields: Vec<String> },
}

/// Registry providing O(1) trigger lookup by normalized lowercase key.
#[derive(Debug, Default, Clone)]
pub struct MacroRegistry {
    by_trigger_lower: HashMap<String, MacroDef>,
}

impl MacroRegistry {
    pub fn from_macros(macros: impl IntoIterator<Item = MacroDef>) -> Result<Self, EngineError> {
        let mut reg = Self::default();
        for m in macros {
            reg.upsert(m)?;
        }
        Ok(reg)
    }

    pub fn upsert(&mut self, macro_def: MacroDef) -> Result<(), EngineError> {
        let normalized = macro_def.trigger.trim().to_lowercase();
        if normalized.is_empty() {
            return Err(EngineError::InvalidRule(
                "macro trigger cannot be empty".to_string(),
            ));
        }
        self.by_trigger_lower.insert(normalized, macro_def);
        Ok(())
    }

    pub fn remove_by_trigger(&mut self, trigger: &str) -> Option<MacroDef> {
        self.by_trigger_lower.remove(&trigger.trim().to_lowercase())
    }

    pub fn match_for(&self, typed_trigger: &str, mode: ExpandOn) -> Option<&MacroDef> {
        let normalized = typed_trigger.to_lowercase();
        self.by_trigger_lower
            .get(&normalized)
            .filter(|m| m.expand_on == mode)
    }

    /// Matches the longest `Instantly` macro whose trigger matches a suffix of `recent_chars`.
    pub fn match_instant_suffix(&self, recent_chars: &str) -> Option<&MacroDef> {
        if recent_chars.is_empty() {
            return None;
        }
        let lower_tail = recent_chars.to_lowercase();
        self.by_trigger_lower
            .iter()
            .filter(|(trigger_lower, def)| {
                def.expand_on == ExpandOn::Instantly && lower_tail.ends_with(trigger_lower.as_str())
            })
            .max_by_key(|(trigger_lower, _)| trigger_lower.len())
            .map(|(_, def)| def)
    }

    pub fn get_mut_by_trigger(&mut self, trigger: &str) -> Option<&mut MacroDef> {
        self.by_trigger_lower
            .get_mut(&trigger.trim().to_lowercase())
    }

    pub fn len(&self) -> usize {
        self.by_trigger_lower.len()
    }

    pub fn is_empty(&self) -> bool {
        self.by_trigger_lower.is_empty()
    }
}

/// Adapts plain literal text casing to match how the user typed the trigger.
pub fn adapt_case(typed_trigger: &str, body: &str) -> String {
    let mut has_alpha = false;
    let mut all_upper = true;
    for ch in typed_trigger.chars() {
        if ch.is_alphabetic() {
            has_alpha = true;
            if !ch.is_uppercase() {
                all_upper = false;
            }
        }
    }

    if has_alpha && all_upper {
        return body.to_uppercase();
    }

    if typed_trigger.chars().next().is_some_and(char::is_uppercase) {
        return capitalize_first_char(body);
    }

    body.to_string()
}

pub fn capitalize_first_char(input: &str) -> String {
    let mut chars = input.chars();
    match chars.next() {
        Some(first) => {
            let mut out = String::with_capacity(input.len());
            for up in first.to_uppercase() {
                out.push(up);
            }
            out.push_str(chars.as_str());
            out
        }
        None => String::new(),
    }
}

/// Extracts ordered unique custom prompt field names (`{{any_name}}`) from a template.
pub fn extract_custom_fields(template: &str) -> Vec<String> {
    let tokens = parse_tokens(template);
    let mut seen = HashSet::new();
    let mut fields = Vec::new();
    for tok in tokens {
        if let Token::Custom(name) = tok {
            if seen.insert(name.clone()) {
                fields.push(name);
            }
        }
    }
    fields
}

/// Renders a macro template with case adaptation, variables, date math, and `{{cursor}}`.
pub fn render_macro_template(
    typed_trigger: &str,
    template: &str,
    local_datetime: NaiveDateTime,
    clipboard: Option<&str>,
    prompt_values: Option<&HashMap<String, String>>,
    trailing_boundary: Option<char>,
) -> MacroRenderOutcome {
    let tokens = parse_tokens(template);
    let custom_fields = collect_custom_fields(&tokens);
    if !custom_fields.is_empty() && prompt_values.is_none() {
        return MacroRenderOutcome::NeedsPrompt {
            fields: custom_fields,
        };
    }

    let is_all_upper = is_all_uppercase(typed_trigger);
    let is_capitalized =
        !is_all_upper && typed_trigger.chars().next().is_some_and(char::is_uppercase);
    let mut capitalized_literal_done = false;

    let mut before_cursor = String::new();
    let mut after_cursor = String::new();
    let mut seen_cursor = false;

    for token in tokens {
        let piece = match token {
            Token::Cursor => {
                seen_cursor = true;
                String::new()
            }
            Token::Literal(lit) => {
                if is_all_upper {
                    lit.to_uppercase()
                } else if is_capitalized && !capitalized_literal_done && !lit.is_empty() {
                    capitalized_literal_done = true;
                    capitalize_first_char(&lit)
                } else {
                    lit
                }
            }
            Token::Date => local_datetime.date().format("%Y-%m-%d").to_string(),
            Token::Time => local_datetime.time().format("%H:%M").to_string(),
            Token::Clipboard => clipboard.unwrap_or("").to_string(),
            Token::DateOffset { sign, amount, unit } => {
                let shifted = apply_date_offset(local_datetime.date(), sign, amount, unit);
                shifted.format("%Y-%m-%d").to_string()
            }
            Token::Custom(name) => prompt_values
                .and_then(|map| map.get(&name))
                .cloned()
                .unwrap_or_default(),
        };

        if seen_cursor {
            after_cursor.push_str(&piece);
        } else {
            before_cursor.push_str(&piece);
        }
    }

    if let Some(ch) = trailing_boundary {
        if seen_cursor {
            after_cursor.push(ch);
        } else {
            before_cursor.push(ch);
        }
    }

    let caret_left_chars = if seen_cursor {
        after_cursor.chars().count()
    } else {
        0
    };

    let mut full_text = before_cursor;
    full_text.push_str(&after_cursor);

    let use_clipboard_paste = full_text.chars().count() > DIRECT_KEY_TYPE_CHAR_LIMIT;
    MacroRenderOutcome::Ready(RenderedMacro {
        text: full_text,
        caret_left_chars,
        use_clipboard_paste,
    })
}

fn collect_custom_fields(tokens: &[Token]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for token in tokens {
        if let Token::Custom(name) = token {
            if seen.insert(name.clone()) {
                out.push(name.clone());
            }
        }
    }
    out
}

fn is_all_uppercase(text: &str) -> bool {
    let mut has_alpha = false;
    for ch in text.chars() {
        if ch.is_alphabetic() {
            has_alpha = true;
            if !ch.is_uppercase() {
                return false;
            }
        }
    }
    has_alpha
}

fn apply_date_offset(date: NaiveDate, sign: i32, amount: u32, unit: DateUnit) -> NaiveDate {
    let result = match (unit, sign >= 0) {
        (DateUnit::Days, true) => date.checked_add_days(Days::new(u64::from(amount))),
        (DateUnit::Days, false) => date.checked_sub_days(Days::new(u64::from(amount))),
        (DateUnit::Weeks, true) => date.checked_add_days(Days::new(u64::from(amount) * 7)),
        (DateUnit::Weeks, false) => date.checked_sub_days(Days::new(u64::from(amount) * 7)),
        (DateUnit::Months, true) => date.checked_add_months(Months::new(amount)),
        (DateUnit::Months, false) => date.checked_sub_months(Months::new(amount)),
        (DateUnit::Years, true) => date.checked_add_months(Months::new(amount.saturating_mul(12))),
        (DateUnit::Years, false) => date.checked_sub_months(Months::new(amount.saturating_mul(12))),
    };
    result.unwrap_or(date)
}

fn parse_tokens(template: &str) -> Vec<Token> {
    let mut tokens = Vec::new();
    let mut literal = String::new();
    let mut rest = template;

    while !rest.is_empty() {
        if let Some(after_open) = rest.strip_prefix("{{") {
            if let Some(end_idx) = after_open.find("}}") {
                let expr = after_open[..end_idx].trim();
                if let Some(parsed) = parse_double_brace(expr) {
                    if !literal.is_empty() {
                        tokens.push(Token::Literal(std::mem::take(&mut literal)));
                    }
                    tokens.push(parsed);
                    rest = &after_open[end_idx + 2..];
                    continue;
                }
            }
        } else if let Some(after_open) = rest.strip_prefix('{') {
            if let Some(end_idx) = after_open.find('}') {
                let expr = after_open[..end_idx].trim();
                if let Some(parsed) = parse_single_brace(expr) {
                    if !literal.is_empty() {
                        tokens.push(Token::Literal(std::mem::take(&mut literal)));
                    }
                    tokens.push(parsed);
                    rest = &after_open[end_idx + 1..];
                    continue;
                }
            }
        }

        if let Some(ch) = rest.chars().next() {
            literal.push(ch);
            rest = &rest[ch.len_utf8()..];
        }
    }

    if !literal.is_empty() {
        tokens.push(Token::Literal(literal));
    }

    tokens
}

fn parse_single_brace(expr: &str) -> Option<Token> {
    match expr {
        "date" => Some(Token::Date),
        "time" => Some(Token::Time),
        "clipboard" => Some(Token::Clipboard),
        _ => None,
    }
}

fn parse_double_brace(expr: &str) -> Option<Token> {
    if expr.is_empty() {
        return None;
    }
    if expr == "cursor" {
        return Some(Token::Cursor);
    }
    if expr == "date" {
        return Some(Token::Date);
    }
    if expr == "time" {
        return Some(Token::Time);
    }
    if expr == "clipboard" {
        return Some(Token::Clipboard);
    }
    if let Some(after_date) = expr.strip_prefix("date") {
        let trimmed = after_date.trim();
        let (sign, digits_and_unit) = if let Some(s) = trimmed.strip_prefix('+') {
            (1, s.trim())
        } else if let Some(s) = trimmed.strip_prefix('-') {
            (-1, s.trim())
        } else {
            return Some(Token::Custom(expr.to_string()));
        };

        if let Some(unit_char) = digits_and_unit.chars().last() {
            let num_part = &digits_and_unit[..digits_and_unit.len() - unit_char.len_utf8()];
            if let Ok(amount) = num_part.trim().parse::<u32>() {
                let unit = match unit_char.to_ascii_lowercase() {
                    'd' => Some(DateUnit::Days),
                    'w' => Some(DateUnit::Weeks),
                    'm' => Some(DateUnit::Months),
                    'y' => Some(DateUnit::Years),
                    _ => None,
                };
                if let Some(u) = unit {
                    return Some(Token::DateOffset {
                        sign,
                        amount,
                        unit: u,
                    });
                }
            }
        }
    }

    if expr
        .chars()
        .all(|c| c.is_alphanumeric() || c == '_' || c == '-' || c == ' ')
    {
        return Some(Token::Custom(expr.to_string()));
    }
    None
}
