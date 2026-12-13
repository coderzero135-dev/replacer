use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::sink::{SuggestionItem, SuggestionSource};
use crate::spelling::{preserve_case, SpellChecker};

/// Maximum suggestions shown in the caret pill.
pub const MAX_SUGGESTIONS: usize = 3;

/// Local n-gram and dictionary-prefix suggestion engine.
/// Learns exclusively from words explicitly accepted or finalized cleanly by the user.
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct SuggestionEngine {
    pub enabled: bool,
    pub unigrams: HashMap<String, u64>,
    pub bigrams: HashMap<String, HashMap<String, u64>>,
    pub trigrams: HashMap<(String, String), HashMap<String, u64>>,
}

impl SuggestionEngine {
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled,
            ..Self::default()
        }
    }

    /// Records a single accepted word alongside up to two preceding context words.
    pub fn learn_accepted_word(
        &mut self,
        prev2: Option<&str>,
        prev1: Option<&str>,
        accepted_word: &str,
    ) {
        let word = accepted_word.trim().to_lowercase();
        if word.is_empty() || word.len() > 64 {
            return;
        }
        *self.unigrams.entry(word.clone()).or_insert(0) += 1;

        if let Some(p1_raw) = prev1 {
            let p1 = p1_raw.trim().to_lowercase();
            if !p1.is_empty() {
                *self
                    .bigrams
                    .entry(p1.clone())
                    .or_default()
                    .entry(word.clone())
                    .or_insert(0) += 1;

                if let Some(p2_raw) = prev2 {
                    let p2 = p2_raw.trim().to_lowercase();
                    if !p2.is_empty() {
                        *self
                            .trigrams
                            .entry((p2, p1))
                            .or_default()
                            .entry(word)
                            .or_insert(0) += 1;
                    }
                }
            }
        }
    }

    /// Generates up to 3 suggestions for either next-word prediction or prefix completion.
    pub fn suggest(
        &self,
        current_word: &str,
        prev2: Option<&str>,
        prev1: Option<&str>,
        spell: &SpellChecker,
    ) -> Vec<SuggestionItem> {
        if !self.enabled {
            return Vec::new();
        }

        if current_word.is_empty() {
            return self.next_word_suggestions(prev2, prev1);
        }

        self.prefix_suggestions(current_word, prev2, prev1, spell)
    }

    fn next_word_suggestions(
        &self,
        prev2: Option<&str>,
        prev1: Option<&str>,
    ) -> Vec<SuggestionItem> {
        let mut merged: HashMap<String, u64> = HashMap::new();

        if let (Some(p2), Some(p1)) = (prev2, prev1) {
            if let Some(map) = self.trigrams.get(&(p2.to_lowercase(), p1.to_lowercase())) {
                for (next_word, count) in map {
                    // Trigram matches weigh substantially above bare bigrams.
                    *merged.entry(next_word.clone()).or_insert(0) += count.saturating_mul(100);
                }
            }
        }

        if let Some(p1) = prev1 {
            if let Some(map) = self.bigrams.get(&p1.to_lowercase()) {
                for (next_word, count) in map {
                    *merged.entry(next_word.clone()).or_insert(0) += count.saturating_mul(10);
                }
            }
        }

        let mut ranked: Vec<(String, u64)> = merged.into_iter().collect();
        ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        ranked
            .into_iter()
            .take(MAX_SUGGESTIONS)
            .map(|(text, score)| SuggestionItem {
                text,
                source: SuggestionSource::NextWord,
                score,
            })
            .collect()
    }

    fn prefix_suggestions(
        &self,
        prefix: &str,
        prev2: Option<&str>,
        prev1: Option<&str>,
        spell: &SpellChecker,
    ) -> Vec<SuggestionItem> {
        let lower_prefix = prefix.to_lowercase();
        let mut scores: HashMap<String, u64> = HashMap::new();

        // Learned unigrams matching prefix
        for (word, count) in &self.unigrams {
            if word.len() > lower_prefix.len() && word.starts_with(&lower_prefix) {
                *scores.entry(word.clone()).or_insert(0) += count.saturating_mul(500);
            }
        }

        // Learned bigram / trigram context matching prefix
        if let Some(p1) = prev1 {
            if let Some(map) = self.bigrams.get(&p1.to_lowercase()) {
                for (word, count) in map {
                    if word.len() > lower_prefix.len() && word.starts_with(&lower_prefix) {
                        *scores.entry(word.clone()).or_insert(0) += count.saturating_mul(2_000);
                    }
                }
            }
        }
        if let (Some(p2), Some(p1)) = (prev2, prev1) {
            if let Some(map) = self.trigrams.get(&(p2.to_lowercase(), p1.to_lowercase())) {
                for (word, count) in map {
                    if word.len() > lower_prefix.len() && word.starts_with(&lower_prefix) {
                        *scores.entry(word.clone()).or_insert(0) += count.saturating_mul(10_000);
                    }
                }
            }
        }

        // Dictionary frequency completions
        for (word, freq) in spell.prefix_matches(&lower_prefix, 12) {
            let base_score = u64::try_from(freq.max(0)).unwrap_or(0) / 100;
            scores.entry(word).or_insert(base_score.max(1));
        }

        let mut ranked: Vec<(String, u64)> = scores.into_iter().collect();
        ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        ranked
            .into_iter()
            .take(MAX_SUGGESTIONS)
            .map(|(word, score)| SuggestionItem {
                text: preserve_case(prefix, &word),
                source: SuggestionSource::Prefix,
                score,
            })
            .collect()
    }
}
