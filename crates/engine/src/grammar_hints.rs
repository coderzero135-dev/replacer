//! Non-intrusive grammar hints shown in the quiet caret pill at phrase boundaries.
//!
//! Homophone / confusable phrases such as `"your welcome"` or `"their is"` are NEVER
//! auto-rewritten. Instead, the engine surfaces a quiet hint; `Tab` accepts the rewrite,
//! `Escape` dismisses it and increments the per-rule dismissal counter, and a rule mutes
//! itself automatically after [`HINT_MUTE_DISMISSAL_THRESHOLD`] dismissals.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

/// Number of explicit dismissals after which a grammar hint rule mutes itself.
pub const HINT_MUTE_DISMISSAL_THRESHOLD: u8 = 3;

/// Whether a rule requires clause/sentence-ending punctuation (`. ! ? , ; : \n \r`)
/// rather than a bare space, preventing false positives on noun phrases like
/// `"your welcome mat"` or `"your right hand"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BoundaryRequirement {
    /// Any word boundary (space, punctuation, newline).
    AnyWordBoundary,
    /// Only clause- or sentence-ending boundaries (not a plain space).
    ClauseOrSentenceBoundary,
}

/// Static definition of a high-precision grammar hint rule.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GrammarHintRule {
    pub id: &'static str,
    pub first_word: &'static str,
    pub second_word: &'static str,
    pub replacement_first: &'static str,
    pub explanation: &'static str,
    boundary: BoundaryRequirement,
}

/// High-precision catalog of confusable-pair grammar hints.
pub const GRAMMAR_HINT_RULES: &[GrammarHintRule] = &[
    GrammarHintRule {
        id: "your_welcome",
        first_word: "your",
        second_word: "welcome",
        replacement_first: "you're",
        explanation: "Did you mean \"you're welcome\" (you are)?",
        boundary: BoundaryRequirement::ClauseOrSentenceBoundary,
    },
    GrammarHintRule {
        id: "your_right",
        first_word: "your",
        second_word: "right",
        replacement_first: "you're",
        explanation: "Did you mean \"you're right\" (you are)?",
        boundary: BoundaryRequirement::ClauseOrSentenceBoundary,
    },
    GrammarHintRule {
        id: "your_a",
        first_word: "your",
        second_word: "a",
        replacement_first: "you're",
        explanation: "Did you mean \"you're a\" (you are)?",
        boundary: BoundaryRequirement::AnyWordBoundary,
    },
    GrammarHintRule {
        id: "your_not",
        first_word: "your",
        second_word: "not",
        replacement_first: "you're",
        explanation: "Did you mean \"you're not\" (you are)?",
        boundary: BoundaryRequirement::AnyWordBoundary,
    },
    GrammarHintRule {
        id: "their_is",
        first_word: "their",
        second_word: "is",
        replacement_first: "there",
        explanation: "Did you mean \"there is\"?",
        boundary: BoundaryRequirement::AnyWordBoundary,
    },
    GrammarHintRule {
        id: "their_are",
        first_word: "their",
        second_word: "are",
        replacement_first: "there",
        explanation: "Did you mean \"there are\"?",
        boundary: BoundaryRequirement::AnyWordBoundary,
    },
    GrammarHintRule {
        id: "their_was",
        first_word: "their",
        second_word: "was",
        replacement_first: "there",
        explanation: "Did you mean \"there was\"?",
        boundary: BoundaryRequirement::AnyWordBoundary,
    },
    GrammarHintRule {
        id: "their_were",
        first_word: "their",
        second_word: "were",
        replacement_first: "there",
        explanation: "Did you mean \"there were\"?",
        boundary: BoundaryRequirement::AnyWordBoundary,
    },
];

/// Serializable summary of an active grammar hint emitted in `InputDecision`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GrammarHintDisplay {
    pub rule_id: String,
    pub original_phrase: String,
    pub suggested_phrase: String,
    pub explanation: String,
}

/// Active pending grammar hint waiting for `Tab` (accept) or `Escape` (dismiss).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveGrammarHint {
    pub rule_id: &'static str,
    pub original_phrase: String,
    pub suggested_phrase: String,
    pub explanation: &'static str,
    pub trailing_boundary: char,
    /// Number of characters currently on screen to erase on accept (includes trailing boundary).
    pub erase_char_count: usize,
}

impl ActiveGrammarHint {
    pub fn to_display(&self) -> GrammarHintDisplay {
        GrammarHintDisplay {
            rule_id: self.rule_id.to_string(),
            original_phrase: self.original_phrase.clone(),
            suggested_phrase: self.suggested_phrase.clone(),
            explanation: self.explanation.to_string(),
        }
    }
}

/// Outcome when a user explicitly dismisses the currently active hint.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DismissalOutcome {
    pub rule_id: &'static str,
    pub dismissal_count: u8,
    pub newly_muted: bool,
}

/// Tracks active grammar hint state, per-rule dismissal counts, and auto-muted rules.
#[derive(Debug, Clone, Default)]
pub struct GrammarHintTracker {
    dismissals: HashMap<&'static str, u8>,
    muted_rules: HashSet<&'static str>,
    active_hint: Option<ActiveGrammarHint>,
}

impl GrammarHintTracker {
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns whether `rule_id` has been muted (either manually or after 3 dismissals).
    pub fn is_muted(&self, rule_id: &str) -> bool {
        self.muted_rules.contains(rule_id)
    }

    /// Returns the recorded dismissal count for `rule_id`.
    pub fn dismissal_count(&self, rule_id: &str) -> u8 {
        self.dismissals.get(rule_id).copied().unwrap_or(0)
    }

    /// Returns the currently displayed grammar hint, if any.
    pub fn active_hint(&self) -> Option<&ActiveGrammarHint> {
        self.active_hint.as_ref()
    }

    /// Restores muted rules and dismissal counts (e.g. from persisted storage on startup).
    pub fn restore_state(&mut self, dismissals: HashMap<&'static str, u8>) {
        self.dismissals = dismissals;
        self.muted_rules.clear();
        for (&rule_id, &count) in &self.dismissals {
            if count >= HINT_MUTE_DISMISSAL_THRESHOLD {
                self.muted_rules.insert(rule_id);
            }
        }
    }

    /// Evaluates `(prev_word, current_word)` at `boundary` and arms a quiet hint if matched.
    ///
    /// Never modifies text; callers must wait for `Tab` before emitting any backspaces.
    pub fn evaluate_phrase(
        &mut self,
        prev_word: Option<&str>,
        current_word: &str,
        boundary: char,
    ) -> Option<&ActiveGrammarHint> {
        self.active_hint = None;

        let prev = prev_word?.trim();
        let curr = current_word.trim();
        if prev.is_empty() || curr.is_empty() {
            return None;
        }
        if !prev.chars().all(char::is_alphabetic) || !curr.chars().all(char::is_alphabetic) {
            return None;
        }

        let prev_lower = prev.to_ascii_lowercase();
        let curr_lower = curr.to_ascii_lowercase();
        let is_clause_boundary = is_clause_or_sentence_boundary(boundary);

        for rule in GRAMMAR_HINT_RULES {
            if self.muted_rules.contains(rule.id) {
                continue;
            }
            if rule.boundary == BoundaryRequirement::ClauseOrSentenceBoundary && !is_clause_boundary
            {
                continue;
            }
            if prev_lower == rule.first_word && curr_lower == rule.second_word {
                let replacement_first = match_leading_case(prev, rule.replacement_first);
                let original_phrase = format!("{prev} {curr}");
                let suggested_phrase = format!("{replacement_first} {curr}");
                let erase_char_count = prev.chars().count() + 1 + curr.chars().count() + 1;
                self.active_hint = Some(ActiveGrammarHint {
                    rule_id: rule.id,
                    original_phrase,
                    suggested_phrase,
                    explanation: rule.explanation,
                    trailing_boundary: boundary,
                    erase_char_count,
                });
                return self.active_hint.as_ref();
            }
        }

        None
    }

    /// Consumes and returns the active hint when the user presses `Tab`.
    pub fn accept_active(&mut self) -> Option<ActiveGrammarHint> {
        self.active_hint.take()
    }

    /// Dismisses the active hint, increments its dismissal count, and auto-mutes the rule
    /// once it reaches [`HINT_MUTE_DISMISSAL_THRESHOLD`].
    pub fn dismiss_active(&mut self) -> Option<DismissalOutcome> {
        let hint = self.active_hint.take()?;
        let entry = self.dismissals.entry(hint.rule_id).or_insert(0);
        *entry = entry.saturating_add(1);
        let count = *entry;
        let newly_muted = if count >= HINT_MUTE_DISMISSAL_THRESHOLD {
            self.muted_rules.insert(hint.rule_id)
        } else {
            false
        };
        Some(DismissalOutcome {
            rule_id: hint.rule_id,
            dismissal_count: count,
            newly_muted,
        })
    }

    /// Clears any active hint without recording a dismissal (navigation / focus change).
    pub fn clear_active(&mut self) {
        self.active_hint = None;
    }

    /// Unmutes a rule and resets its dismissal count.
    pub fn reset_rule(&mut self, rule_id: &str) {
        self.dismissals.remove(rule_id);
        self.muted_rules.remove(rule_id);
    }
}

fn is_clause_or_sentence_boundary(ch: char) -> bool {
    matches!(ch, '.' | '!' | '?' | ',' | ';' | ':' | '\n' | '\r')
}

fn match_leading_case(original: &str, replacement: &str) -> String {
    if original.len() >= 2 && original.chars().all(|c| c.is_ascii_uppercase()) {
        return replacement.to_ascii_uppercase();
    }
    if original.chars().next().is_some_and(char::is_uppercase) {
        let mut chars = replacement.chars();
        if let Some(first) = chars.next() {
            let mut out = String::with_capacity(replacement.len());
            out.push(first.to_ascii_uppercase());
            out.push_str(chars.as_str());
            return out;
        }
    }
    replacement.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn eval_phrase(
        tracker: &mut GrammarHintTracker,
        phrase: &str,
        boundary: char,
    ) -> Option<ActiveGrammarHint> {
        let mut parts = phrase.split_whitespace();
        let prev = parts.next();
        let curr = parts.next().unwrap_or("");
        tracker.evaluate_phrase(prev, curr, boundary).cloned()
    }

    #[test]
    fn precision_suite_positive_and_negative_examples() {
        let positives: &[(&str, char, &str, &str)] = &[
            ("your welcome", '!', "your_welcome", "you're welcome"),
            ("Your welcome", '.', "your_welcome", "You're welcome"),
            ("your welcome", ',', "your_welcome", "you're welcome"),
            ("your right", '.', "your_right", "you're right"),
            ("Your right", '!', "your_right", "You're right"),
            ("your a", ' ', "your_a", "you're a"),
            ("your not", ' ', "your_not", "you're not"),
            ("their is", ' ', "their_is", "there is"),
            ("Their is", ' ', "their_is", "There is"),
            ("their are", ' ', "their_are", "there are"),
            ("their was", ' ', "their_was", "there was"),
            ("their were", ' ', "their_were", "there were"),
        ];

        for &(phrase, boundary, expected_rule, expected_suggestion) in positives {
            let mut tracker = GrammarHintTracker::new();
            let hint = eval_phrase(&mut tracker, phrase, boundary).unwrap_or_else(|| {
                panic!("expected hint for positive case {phrase:?} + {boundary:?}")
            });
            assert_eq!(hint.rule_id, expected_rule);
            assert_eq!(hint.suggested_phrase, expected_suggestion);
            assert_eq!(hint.trailing_boundary, boundary);
        }

        let negatives: &[(&str, char)] = &[
            // Phrase-boundary rules must NOT fire on space (avoids "your welcome mat", "your right hand").
            ("your welcome", ' '),
            ("your right", ' '),
            // Valid possessive phrases.
            ("your apple", ' '),
            ("your account", ' '),
            ("your note", ' '),
            ("your notebook", ' '),
            ("their island", ' '),
            ("their issue", ' '),
            ("their area", ' '),
            ("their arena", ' '),
            ("their waste", ' '),
            ("their wash", ' '),
            ("their werewolf", ' '),
            // Already-correct phrases.
            ("you're welcome", '!'),
            ("you're right", '.'),
            ("there is", ' '),
            ("there are", ' '),
            ("there was", ' '),
            ("there were", ' '),
        ];

        for &(phrase, boundary) in negatives {
            let mut tracker = GrammarHintTracker::new();
            let hint = eval_phrase(&mut tracker, phrase, boundary);
            assert!(
                hint.is_none(),
                "expected no hint for negative case {phrase:?} + {boundary:?}, got {hint:?}"
            );
        }
    }

    #[test]
    fn rule_mutes_itself_after_three_dismissals() {
        let mut tracker = GrammarHintTracker::new();

        for expected_count in 1..=3 {
            assert!(tracker.evaluate_phrase(Some("their"), "is", ' ').is_some());
            let outcome = tracker
                .dismiss_active()
                .expect("active hint should be dismissible");
            assert_eq!(outcome.rule_id, "their_is");
            assert_eq!(outcome.dismissal_count, expected_count);
            assert_eq!(outcome.newly_muted, expected_count == 3);
        }

        assert!(tracker.is_muted("their_is"));
        assert_eq!(tracker.dismissal_count("their_is"), 3);
        assert!(tracker.evaluate_phrase(Some("their"), "is", ' ').is_none());

        // Other rules remain active.
        assert!(tracker.evaluate_phrase(Some("their"), "are", ' ').is_some());
    }
}
