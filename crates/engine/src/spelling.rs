use std::collections::{HashMap, HashSet};
use std::fmt::Write as _;
use std::sync::{Arc, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use symspell::{SymSpell, SymSpellBuilder, UnicodeStringStrategy, Verbosity};

use crate::error::EngineError;

const EN_US_FREQUENCY_DICT: &str = include_str!("../data/en_us_frequency.txt");
const ES_FREQUENCY_DICT: &str = include_str!("../data/es_frequency.txt");
const FR_FREQUENCY_DICT: &str = include_str!("../data/fr_frequency.txt");
const DE_FREQUENCY_DICT: &str = include_str!("../data/de_frequency.txt");
const PT_FREQUENCY_DICT: &str = include_str!("../data/pt_frequency.txt");
const IT_FREQUENCY_DICT: &str = include_str!("../data/it_frequency.txt");
const NL_FREQUENCY_DICT: &str = include_str!("../data/nl_frequency.txt");
const PL_FREQUENCY_DICT: &str = include_str!("../data/pl_frequency.txt");
const TR_FREQUENCY_DICT: &str = include_str!("../data/tr_frequency.txt");

const TARGET_TOP_FREQUENCY: f64 = 10_000_000.0;

/// Supported bundled offline spellcheck & prefix-completion languages.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DictionaryLanguage {
    En,
    Es,
    Fr,
    De,
    Pt,
    It,
    Nl,
    Pl,
    Tr,
}

impl DictionaryLanguage {
    pub const ALL: [Self; 9] = [
        Self::En,
        Self::Es,
        Self::Fr,
        Self::De,
        Self::Pt,
        Self::It,
        Self::Nl,
        Self::Pl,
        Self::Tr,
    ];

    pub fn code(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Es => "es",
            Self::Fr => "fr",
            Self::De => "de",
            Self::Pt => "pt",
            Self::It => "it",
            Self::Nl => "nl",
            Self::Pl => "pl",
            Self::Tr => "tr",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::En => "English",
            Self::Es => "Spanish",
            Self::Fr => "French",
            Self::De => "German",
            Self::Pt => "Portuguese",
            Self::It => "Italian",
            Self::Nl => "Dutch",
            Self::Pl => "Polish",
            Self::Tr => "Turkish",
        }
    }

    pub fn dictionary_str(self) -> &'static str {
        match self {
            Self::En => EN_US_FREQUENCY_DICT,
            Self::Es => ES_FREQUENCY_DICT,
            Self::Fr => FR_FREQUENCY_DICT,
            Self::De => DE_FREQUENCY_DICT,
            Self::Pt => PT_FREQUENCY_DICT,
            Self::It => IT_FREQUENCY_DICT,
            Self::Nl => NL_FREQUENCY_DICT,
            Self::Pl => PL_FREQUENCY_DICT,
            Self::Tr => TR_FREQUENCY_DICT,
        }
    }
}

pub fn default_languages() -> Vec<DictionaryLanguage> {
    vec![DictionaryLanguage::En]
}

/// Deduplicates and canonicalizes selected languages, defaulting to `[En]` if empty.
pub fn normalize_languages(langs: &[DictionaryLanguage]) -> Vec<DictionaryLanguage> {
    let mut out = Vec::new();
    for &lang in langs {
        if !out.contains(&lang) {
            out.push(lang);
        }
    }
    if out.is_empty() {
        out.push(DictionaryLanguage::En);
    }
    out.sort();
    out
}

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
    #[serde(default = "default_languages")]
    pub languages: Vec<DictionaryLanguage>,
}

impl Default for SpellConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            aggressiveness: Aggressiveness::Balanced,
            ignore_uppercase: true,
            ignore_capitalized: false,
            languages: default_languages(),
        }
    }
}

/// SymSpell-backed multi-language dictionary with O(1) lookup and indexed prefix queries.
pub struct SpellChecker {
    symspell: SymSpell<UnicodeStringStrategy>,
    frequencies: HashMap<String, i64>,
    first_char_index: HashMap<char, Vec<(String, i64)>>,
    two_char_index: HashMap<(char, char), Vec<(String, i64)>>,
}

static CHECKER_CACHE: OnceLock<Mutex<HashMap<Vec<DictionaryLanguage>, Arc<SpellChecker>>>> =
    OnceLock::new();

impl SpellChecker {
    pub fn load_default() -> Result<Arc<Self>, EngineError> {
        Self::for_languages(&[DictionaryLanguage::En])
    }

    pub fn for_languages(langs: &[DictionaryLanguage]) -> Result<Arc<Self>, EngineError> {
        let normalized = normalize_languages(langs);
        let cache = CHECKER_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        if let Ok(guard) = cache.lock() {
            if let Some(existing) = guard.get(&normalized) {
                return Ok(Arc::clone(existing));
            }
        }

        let sources: Vec<&'static str> = normalized.iter().map(|l| l.dictionary_str()).collect();
        let built = Arc::new(Self::from_dictionaries(&sources)?);

        if let Ok(mut guard) = cache.lock() {
            guard.insert(normalized, Arc::clone(&built));
        }
        Ok(built)
    }

    pub fn from_dictionary_str(content: &str) -> Result<Self, EngineError> {
        Self::from_dictionaries(&[content])
    }

    pub fn from_dictionaries(sources: &[&str]) -> Result<Self, EngineError> {
        let mut symspell: SymSpell<UnicodeStringStrategy> = SymSpellBuilder::default()
            .max_dictionary_edit_distance(2)
            .prefix_length(7)
            .count_threshold(1)
            .build()
            .map_err(|err| EngineError::DictionaryInit(err.to_string()))?;

        let normalize_counts = sources.len() > 1;
        let mut frequencies = HashMap::with_capacity(sources.len() * 32_768);
        let mut line_buf = String::with_capacity(64);

        for content in sources {
            let max_in_source = if normalize_counts {
                content
                    .lines()
                    .filter_map(|raw| {
                        let mut parts = raw.split_whitespace();
                        let _word = parts.next()?;
                        parts.next()?.parse::<i64>().ok()
                    })
                    .max()
                    .unwrap_or(1)
                    .max(1) as f64
            } else {
                1.0
            };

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
                let Ok(raw_count) = count_str.parse::<i64>() else {
                    continue;
                };
                let scaled_count = if normalize_counts {
                    ((raw_count as f64 / max_in_source) * TARGET_TOP_FREQUENCY)
                        .round()
                        .max(1.0) as i64
                } else {
                    raw_count
                };
                let lower = word.to_lowercase();
                let entry = frequencies.entry(lower.clone()).or_insert(0);
                if scaled_count > *entry {
                    *entry = scaled_count;
                }
            }
        }

        let mut sorted_by_freq: Vec<(String, i64)> =
            frequencies.iter().map(|(w, f)| (w.clone(), *f)).collect();
        sorted_by_freq.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        let mut first_char_index: HashMap<char, Vec<(String, i64)>> = HashMap::with_capacity(64);
        let mut two_char_index: HashMap<(char, char), Vec<(String, i64)>> =
            HashMap::with_capacity(1024);

        for (word, freq) in &sorted_by_freq {
            line_buf.clear();
            let _ = write!(&mut line_buf, "{word} {freq}");
            symspell.load_dictionary_line(&line_buf, 0, 1, " ");

            let mut chars = word.chars();
            if let Some(c0) = chars.next() {
                let bucket1 = first_char_index.entry(c0).or_default();
                if bucket1.len() < 32 {
                    bucket1.push((word.clone(), *freq));
                }
                if let Some(c1) = chars.next() {
                    two_char_index
                        .entry((c0, c1))
                        .or_default()
                        .push((word.clone(), *freq));
                }
            }
        }

        Ok(Self {
            symspell,
            frequencies,
            first_char_index,
            two_char_index,
        })
    }

    pub fn word_count(&self) -> usize {
        self.frequencies.len()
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

        if self.is_known_contraction(&lower) {
            return None;
        }

        let (max_dist, min_len) = config.aggressiveness.params();
        let chars: Vec<char> = lower.chars().collect();
        if chars.len() < min_len {
            return None;
        }

        // Pass 1 (ultra-fast): check Levenshtein-1 edits via SymSpell AND adjacent
        // single-character transpositions (OSA distance 1) via O(1) frequency lookups.
        let mut best_dist1: Option<(i64, String)> = None;
        for c in self.symspell.lookup(&lower, Verbosity::Closest, 1) {
            if c.term != lower
                && best_dist1
                    .as_ref()
                    .is_none_or(|(freq, term)| (c.count, &c.term) > (*freq, term))
            {
                best_dist1 = Some((c.count, c.term));
            }
        }

        let mut swapped = String::with_capacity(lower.len() + 4);
        for idx in 0..chars.len().saturating_sub(1) {
            if chars[idx] == chars[idx + 1] {
                continue;
            }
            swapped.clear();
            for &ch in &chars[..idx] {
                swapped.push(ch);
            }
            swapped.push(chars[idx + 1]);
            swapped.push(chars[idx]);
            for &ch in &chars[idx + 2..] {
                swapped.push(ch);
            }
            if let Some(&freq) = self.frequencies.get(&swapped) {
                let replace = best_dist1.as_ref().is_none_or(|(best_freq, best_term)| {
                    (freq, &swapped) > (*best_freq, best_term)
                });
                if replace {
                    best_dist1 = Some((freq, swapped.clone()));
                }
            }
        }

        if let Some((_, term)) = best_dist1 {
            return Some(preserve_case(word, &term));
        }

        // Pass 2 (edit distance 2 when aggressiveness permits): fetch single closest highest-frequency hit.
        if max_dist >= 2 {
            if let Some(best) = self
                .symspell
                .lookup(&lower, Verbosity::Top, max_dist)
                .into_iter()
                .find(|c| c.term != lower)
            {
                return Some(preserve_case(word, &best.term));
            }
        }

        None
    }

    fn is_known_contraction(&self, lower: &str) -> bool {
        let Some((lhs, rhs)) = lower.split_once('\'').or_else(|| lower.split_once('’')) else {
            return false;
        };
        if lhs.is_empty() || rhs.is_empty() {
            return false;
        }
        // English contractions ("don't", "can't", "i'm", "it's", "you're", "we'll")
        if matches!(rhs, "t" | "s" | "m" | "re" | "ve" | "ll" | "d") {
            let root = lhs.strip_suffix('n').unwrap_or(lhs);
            return self.frequencies.contains_key(lhs) || self.frequencies.contains_key(root);
        }
        // Romance language elisions ("c'est", "j'ai", "l'homme", "d'accord", "qu'il")
        if matches!(lhs, "c" | "d" | "j" | "l" | "m" | "n" | "s" | "t" | "qu") {
            return self.frequencies.contains_key(rhs);
        }
        false
    }

    /// Returns prefix completions sorted by corpus frequency in O(bucket) time.
    pub fn prefix_matches(&self, prefix: &str, limit: usize) -> Vec<(String, i64)> {
        if prefix.is_empty() || limit == 0 {
            return Vec::new();
        }
        let lower = prefix.to_lowercase();
        let mut chars = lower.chars();
        let Some(c0) = chars.next() else {
            return Vec::new();
        };

        let candidates = if let Some(c1) = chars.next() {
            self.two_char_index.get(&(c0, c1))
        } else {
            self.first_char_index.get(&c0)
        };

        let Some(bucket) = candidates else {
            return Vec::new();
        };

        let mut results = Vec::with_capacity(limit);
        for (word, freq) in bucket {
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
