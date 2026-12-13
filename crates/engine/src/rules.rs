use serde::{Deserialize, Serialize};

use crate::spelling::{is_email_like, is_url_like};

/// Individual toggles for capitalization and punctuation normalization.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RulesConfig {
    pub capitalize_sentence_start: bool,
    pub fix_standalone_i: bool,
    pub fix_two_initial_capitals: bool,
    pub fix_caps_lock_inversion: bool,
    pub remove_space_before_punctuation: bool,
    pub double_space_to_period: bool,
}

impl Default for RulesConfig {
    fn default() -> Self {
        Self {
            capitalize_sentence_start: true,
            fix_standalone_i: true,
            fix_two_initial_capitals: true,
            fix_caps_lock_inversion: true,
            remove_space_before_punctuation: true,
            double_space_to_period: true,
        }
    }
}

/// Returns `true` when `ch` triggers preceding-space removal (`. , ; : ! ?`).
pub fn is_space_trim_punctuation(ch: char) -> bool {
    matches!(ch, '.' | ',' | ';' | ':' | '!' | '?')
}

/// Applies independent casing transformations to a finished word.
pub fn apply_casing_rules(word: &str, sentence_start: bool, rules: &RulesConfig) -> Option<String> {
    if word.is_empty() || word.contains('_') || is_email_like(word) || is_url_like(word) {
        return None;
    }

    if rules.fix_standalone_i && word == "i" {
        return Some("I".to_string());
    }

    if rules.fix_caps_lock_inversion {
        if let Some(fixed) = try_fix_caps_lock_inversion(word) {
            return Some(fixed);
        }
    }

    if rules.fix_two_initial_capitals {
        if let Some(fixed) = try_fix_two_initial_capitals(word) {
            return Some(fixed);
        }
    }

    if rules.capitalize_sentence_start && sentence_start {
        let mut chars = word.chars();
        if let Some(first) = chars.next() {
            if first.is_alphabetic() && first.is_lowercase() {
                let mut out = String::with_capacity(word.len());
                for up in first.to_uppercase() {
                    out.push(up);
                }
                out.push_str(chars.as_str());
                return Some(out);
            }
        }
    }

    None
}

/// Fixes accidental shift-hold like `"THis"` -> `"This"` while sparing short acronyms like `"US"`.
fn try_fix_two_initial_capitals(word: &str) -> Option<String> {
    let mut chars = word.chars();
    let c0 = chars.next()?;
    let c1 = chars.next()?;
    let c2 = chars.next()?;

    if !(c0.is_alphabetic()
        && c0.is_uppercase()
        && c1.is_alphabetic()
        && c1.is_uppercase()
        && c2.is_alphabetic()
        && c2.is_lowercase())
    {
        return None;
    }

    if !chars
        .clone()
        .all(|c| !c.is_alphabetic() || c.is_lowercase())
    {
        return None;
    }

    let mut out = String::with_capacity(word.len());
    out.push(c0);
    for low in c1.to_lowercase() {
        out.push(low);
    }
    out.push(c2);
    out.push_str(chars.as_str());
    Some(out)
}

/// Fixes Caps Lock + Shift inversion like `"hELLO"` -> `"Hello"`.
fn try_fix_caps_lock_inversion(word: &str) -> Option<String> {
    let mut chars = word.chars();
    let first = chars.next()?;
    if !(first.is_alphabetic() && first.is_lowercase()) {
        return None;
    }

    let mut has_upper_after = false;
    for ch in chars.clone() {
        if ch.is_alphabetic() {
            if ch.is_uppercase() {
                has_upper_after = true;
            } else {
                return None;
            }
        }
    }

    if !has_upper_after {
        return None;
    }

    let mut out = String::with_capacity(word.len());
    for up in first.to_uppercase() {
        out.push(up);
    }
    for ch in chars {
        for low in ch.to_lowercase() {
            out.push(low);
        }
    }
    Some(out)
}
