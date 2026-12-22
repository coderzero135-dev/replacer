use serde::{Deserialize, Serialize};

use crate::spelling::{is_email_like, is_url_like};

fn default_true() -> bool {
    true
}

/// Individual toggles for capitalization, grammar, and punctuation normalization.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RulesConfig {
    pub capitalize_sentence_start: bool,
    pub fix_standalone_i: bool,
    pub fix_two_initial_capitals: bool,
    pub fix_caps_lock_inversion: bool,
    pub remove_space_before_punctuation: bool,
    pub double_space_to_period: bool,
    #[serde(default = "default_true")]
    pub fix_contractions: bool,
    #[serde(default = "default_true")]
    pub fix_repeated_words: bool,
    #[serde(default = "default_true")]
    pub fix_a_an: bool,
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
            fix_contractions: true,
            fix_repeated_words: true,
            fix_a_an: true,
        }
    }
}

/// Fixes unambiguous missing-apostrophe English contractions while preserving word casing.
pub fn apply_contraction_rule(word: &str, rules: &RulesConfig) -> Option<String> {
    if !rules.fix_contractions
        || word.is_empty()
        || word.contains('_')
        || word.contains('\'')
        || is_email_like(word)
        || is_url_like(word)
    {
        return None;
    }

    let lower = word.to_ascii_lowercase();
    let canonical = match lower.as_str() {
        "dont" => "don't",
        "doesnt" => "doesn't",
        "didnt" => "didn't",
        "cant" => "can't",
        "wont" => "won't",
        "shouldnt" => "shouldn't",
        "couldnt" => "couldn't",
        "wouldnt" => "wouldn't",
        "isnt" => "isn't",
        "arent" => "aren't",
        "wasnt" => "wasn't",
        "werent" => "weren't",
        "havent" => "haven't",
        "hasnt" => "hasn't",
        "hadnt" => "hadn't",
        "im" => "I'm",
        "ive" => "I've",
        "youre" => "you're",
        "youve" => "you've",
        "theyre" => "they're",
        "theyve" => "they've",
        "thats" => "that's",
        "whats" => "what's",
        "heres" => "here's",
        "theres" => "there's",
        _ => return None,
    };

    if word.len() >= 2 && word.chars().all(|c| c.is_ascii_uppercase()) {
        return Some(canonical.to_ascii_uppercase());
    }
    if canonical.starts_with("I'") {
        return Some(canonical.to_string());
    }
    let starts_upper = word.chars().next().is_some_and(char::is_uppercase);
    if starts_upper {
        let mut chars = canonical.chars();
        if let Some(first) = chars.next() {
            let mut out = String::with_capacity(canonical.len());
            out.push(first.to_ascii_uppercase());
            out.push_str(chars.as_str());
            return Some(out);
        }
    }
    Some(canonical.to_string())
}

/// Returns `true` when `curr` is an unintentional immediate duplicate of `prev` (e.g. `"the the"`).
pub fn is_unintentional_repeated_word(prev: &str, curr: &str, rules: &RulesConfig) -> bool {
    if !rules.fix_repeated_words || prev.is_empty() || curr.len() < 2 {
        return false;
    }
    if !prev.chars().all(char::is_alphabetic) || !curr.chars().all(char::is_alphabetic) {
        return false;
    }
    let prev_low = prev.to_ascii_lowercase();
    let curr_low = curr.to_ascii_lowercase();
    if prev_low != curr_low {
        return false;
    }
    // Allow intentional English doubled words.
    !matches!(
        curr_low.as_str(),
        "had" | "that" | "very" | "ha" | "no" | "bye"
    )
}

/// Suggests `"an"` or `"a"` when the preceding article mismatches the starting sound of `curr`.
pub fn fix_article_before_word(
    prev: &str,
    curr: &str,
    rules: &RulesConfig,
) -> Option<&'static str> {
    if !rules.fix_a_an || prev.is_empty() || curr.len() < 2 {
        return None;
    }
    if !curr.chars().all(char::is_alphabetic) {
        return None;
    }
    let prev_low = prev.to_ascii_lowercase();
    if prev_low != "a" && prev_low != "an" {
        return None;
    }
    let curr_low = curr.to_ascii_lowercase();
    let starts_vowel_sound = if curr_low.starts_with("hour")
        || curr_low.starts_with("honest")
        || curr_low.starts_with("honor")
        || curr_low.starts_with("heir")
    {
        true
    } else if curr_low.starts_with("uni")
        || curr_low.starts_with("use")
        || curr_low.starts_with("eur")
        || curr_low.starts_with("one")
        || curr_low.starts_with("onc")
    {
        false
    } else {
        matches!(
            curr_low.as_bytes().first(),
            Some(b'a' | b'e' | b'i' | b'o' | b'u')
        )
    };

    let capitalized = prev.chars().next().is_some_and(char::is_uppercase);
    if prev_low == "a" && starts_vowel_sound {
        return Some(if capitalized { "An" } else { "an" });
    }
    if prev_low == "an" && !starts_vowel_sound {
        return Some(if capitalized { "A" } else { "a" });
    }
    None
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixes_common_contractions_preserving_case() {
        let rules = RulesConfig::default();
        assert_eq!(
            apply_contraction_rule("dont", &rules).as_deref(),
            Some("don't")
        );
        assert_eq!(
            apply_contraction_rule("Dont", &rules).as_deref(),
            Some("Don't")
        );
        assert_eq!(
            apply_contraction_rule("DONT", &rules).as_deref(),
            Some("DON'T")
        );
        assert_eq!(apply_contraction_rule("im", &rules).as_deref(), Some("I'm"));
        assert_eq!(
            apply_contraction_rule("ive", &rules).as_deref(),
            Some("I've")
        );
        assert_eq!(
            apply_contraction_rule("youre", &rules).as_deref(),
            Some("you're")
        );
        assert_eq!(apply_contraction_rule("don't", &rules), None);
    }

    #[test]
    fn detects_unintentional_repeated_words() {
        let rules = RulesConfig::default();
        assert!(is_unintentional_repeated_word("the", "the", &rules));
        assert!(is_unintentional_repeated_word("The", "the", &rules));
        assert!(!is_unintentional_repeated_word("had", "had", &rules));
        assert!(!is_unintentional_repeated_word("that", "that", &rules));
        assert!(!is_unintentional_repeated_word("the", "cat", &rules));
    }

    #[test]
    fn fixes_a_and_an_articles_with_sound_exceptions() {
        let rules = RulesConfig::default();
        assert_eq!(fix_article_before_word("a", "apple", &rules), Some("an"));
        assert_eq!(fix_article_before_word("A", "apple", &rules), Some("An"));
        assert_eq!(fix_article_before_word("an", "book", &rules), Some("a"));
        assert_eq!(fix_article_before_word("a", "hour", &rules), Some("an"));
        assert_eq!(
            fix_article_before_word("an", "university", &rules),
            Some("a")
        );
        assert_eq!(fix_article_before_word("an", "apple", &rules), None);
        assert_eq!(fix_article_before_word("a", "book", &rules), None);
    }
}
