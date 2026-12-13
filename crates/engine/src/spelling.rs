use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use symspell::{SymSpell, SymSpellBuilder, UnicodeStringStrategy, Verbosity};

use crate::error::EngineError;

const EN_US_FREQUENCY_DICT: &str = include_str!("../data/en_us_frequency.txt");

/// Autocorrect sensitivity mapping directly to SymSpell edit distance & min word length.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Aggressiveness {
    Conservative,
    #[default]
    Balanced,
    Bold,
}

impl Aggressiveness {
    pub fn params(self) -> (i64, usize) {
        match self {
            Self::Conservative => (1, 5),
            Self::Balanced => (2, 4),
            Self::Bold => (2, 3),
        }
    }
}

/// Configuration flags governing SymSpell autocorrection.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpellConfig {
    pub enabled: bool,
    pub aggressiveness: Aggressiveness,
    pub ignore_uppercase: bool,
    pub ignore_capitalized: bool,
}

impl Default for SpellConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            aggressiveness: Aggressiveness::Balanced,
            ignore_uppercase: true,
            ignore_capitalized: false,
        }
    }
}

/// SymSpell-backed English dictionary with O(1) known-word check and prefix queries.
pub struct SpellChecker {
    symspell: SymSpell<UnicodeStringStrategy>,
    frequencies: HashMap<String, i64>,
    sorted_by_freq: Vec<(String, i64)>,
}

impl SpellChecker {
    pub fn load_default() -> Result<Self, EngineError> {
        Self::from_dictionary_str(EN_US_FREQUENCY_DICT)
    }

    pub fn from_dictionary_str(content: &str) -> Result<Self, EngineError> {
        let mut symspell: SymSpell<UnicodeStringStrategy> = SymSpellBuilder::default()
            .max_dictionary_edit_distance(2)
            .prefix_length(7)
            .count_threshold(1)
            .build()
            .map_err(|err| EngineError::DictionaryInit(err.to_string()))?;

        let mut frequencies = HashMap::with_capacity(1024);

        for raw_line in content.lines() {
            let line = raw_line.trim();
            if line.is_empty() {
                continue;
            }
            let mut parts = line.split_whitespace();
            let Some(word) = parts.next() else {
                continue;
            };
            let Some(count_str) = parts.next() else {
                continue;
            };
            let Ok(count) = count_str.parse::<i64>() else {
                continue;
            };
            let lower = word.to_lowercase();
            symspell.load_dictionary_line(line, 0, 1, " ");
            let entry = frequencies.entry(lower).or_insert(0);
            if count > *entry {
                *entry = count;
            }
        }

        let mut sorted_by_freq: Vec<(String, i64)> =
            frequencies.iter().map(|(w, f)| (w.clone(), *f)).collect();
        sorted_by_freq.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        Ok(Self {
            symspell,
            frequencies,
            sorted_by_freq,
        })
    }

    pub fn contains_exact(&self, word: &str) -> bool {
        self.frequencies.contains_key(&word.to_lowercase())
    }

    pub fn word_frequency(&self, word: &str) -> i64 {
        self.frequencies
            .get(&word.to_lowercase())
            .copied()
            .unwrap_or(0)
    }

    /// Returns a replacement if `word` should be autocorrected under `config` and `word_guard`.
    pub fn suggest_correction(
        &self,
        word: &str,
        config: &SpellConfig,
        word_guard: &HashSet<String>,
    ) -> Option<String> {
        if !config.enabled || word.is_empty() {
            return None;
        }

        if should_skip_spellcheck(word, config, word_guard) {
            return None;
        }

        let lower = word.to_lowercase();
        if self.frequencies.contains_key(&lower) {
            return None;
        }

        let (max_dist, min_len) = config.aggressiveness.params();
        if word.chars().count() < min_len {
            return None;
        }

        let suggestions = self.symspell.lookup(&lower, Verbosity::Top, max_dist);
        let best = suggestions.first()?;
        if best.term == lower || best.distance > max_dist {
            return None;
        }

        Some(preserve_case(word, &best.term))
    }

    /// Returns prefix completions sorted by corpus frequency.
    pub fn prefix_matches(&self, prefix: &str, limit: usize) -> Vec<(String, i64)> {
        if prefix.is_empty() || limit == 0 {
            return Vec::new();
        }
        let lower = prefix.to_lowercase();
        let mut results = Vec::with_capacity(limit);
        for (word, freq) in &self.sorted_by_freq {
            if word.len() > lower.len() && word.starts_with(&lower) {
                results.push((word.clone(), *freq));
                if results.len() >= limit {
                    break;
                }
            }
        }
        results
    }
}

/// Checks all non-negotiable exclusion rules before SymSpell lookup runs.
pub fn should_skip_spellcheck(
    word: &str,
    config: &SpellConfig,
    word_guard: &HashSet<String>,
) -> bool {
    let lower = word.to_lowercase();
    if word_guard.contains(&lower) {
        return true;
    }

    if word.contains('_') || word.chars().any(|c| c.is_ascii_digit()) {
        return true;
    }

    if is_email_like(word) || is_url_like(word) {
        return true;
    }

    let is_all_upper = is_all_caps(word);
    if config.ignore_uppercase && is_all_upper {
        return true;
    }

    if config.ignore_capitalized
        && !is_all_upper
        && word.chars().next().is_some_and(char::is_uppercase)
    {
        return true;
    }

    false
}

pub fn is_all_caps(word: &str) -> bool {
    let mut has_alpha = false;
    for ch in word.chars() {
        if ch.is_alphabetic() {
            has_alpha = true;
            if !ch.is_uppercase() {
                return false;
            }
        }
    }
    has_alpha
}

pub fn is_email_like(word: &str) -> bool {
    if let Some((local, domain)) = word.split_once('@') {
        return !local.is_empty() && !domain.is_empty();
    }
    false
}

pub fn is_url_like(word: &str) -> bool {
    let lower = word.to_ascii_lowercase();
    if matches!(lower.as_str(), "http" | "https" | "ftp" | "mailto" | "www")
        || lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("http:")
        || lower.starts_with("https:")
        || lower.starts_with("www.")
        || lower.contains("://")
    {
        return true;
    }

    if let Some((_, tld)) = lower.rsplit_once('.') {
        return matches!(
            tld,
            "com" | "org" | "net" | "io" | "dev" | "app" | "edu" | "gov" | "co" | "ai"
        ) && lower.len() > tld.len() + 2;
    }
    false
}

/// Preserves original case pattern (`ALLCAPS`, `Capitalized`, or `lowercase`).
pub fn preserve_case(source: &str, target_lower: &str) -> String {
    if is_all_caps(source) {
        return target_lower.to_uppercase();
    }
    if source.chars().next().is_some_and(char::is_uppercase) {
        let mut chars = target_lower.chars();
        if let Some(first) = chars.next() {
            let mut out = String::with_capacity(target_lower.len());
            for up in first.to_uppercase() {
                out.push(up);
            }
            out.push_str(chars.as_str());
            return out;
        }
    }
    target_lower.to_string()
}
