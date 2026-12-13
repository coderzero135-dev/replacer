use std::collections::VecDeque;

/// Maximum length retained in the trailing character ring for `Instantly` macro matching.
const MAX_RECENT_CHARS: usize = 64;

/// Returns `true` when `ch` terminates a word per the Replacer specification.
pub fn is_word_boundary(ch: char) -> bool {
    matches!(
        ch,
        ' ' | '\t' | '\n' | '\r' | '.' | ',' | ';' | ':' | '!' | '?' | ')' | ']' | '}' | '"'
    )
}

/// Returns `true` when `ch` ends a sentence and arms next-word sentence capitalization.
pub fn is_sentence_terminator(ch: char) -> bool {
    matches!(ch, '.' | '!' | '?' | '\n' | '\r')
}

/// Tracks the active word buffer, whitespace-delimited token, trailing spaces,
/// rolling character tail (for instant macros), sentence state, and recent committed words.
#[derive(Debug, Clone)]
pub struct WordBuffer {
    pub current_word: String,
    pub non_whitespace_token: String,
    pub recent_chars: String,
    pub trailing_spaces: usize,
    pub prev_was_word_or_punct: bool,
    pub sentence_start: bool,
    pub recent_words: VecDeque<String>,
}

impl Default for WordBuffer {
    fn default() -> Self {
        Self {
            current_word: String::new(),
            non_whitespace_token: String::new(),
            recent_chars: String::new(),
            trailing_spaces: 0,
            prev_was_word_or_punct: false,
            sentence_start: true,
            recent_words: VecDeque::with_capacity(2),
        }
    }
}

impl WordBuffer {
    pub fn push_recent_char(&mut self, ch: char) {
        self.recent_chars.push(ch);
        if self.recent_chars.chars().count() > MAX_RECENT_CHARS {
            if let Some((idx, _)) = self.recent_chars.char_indices().nth(1) {
                self.recent_chars.drain(..idx);
            }
        }
        if ch.is_whitespace() {
            self.non_whitespace_token.clear();
        } else {
            self.non_whitespace_token.push(ch);
        }
    }

    pub fn push_word_char(&mut self, ch: char) {
        self.current_word.push(ch);
        self.push_recent_char(ch);
        self.trailing_spaces = 0;
        self.prev_was_word_or_punct = true;
    }

    pub fn pop_backspace(&mut self) {
        self.recent_chars.pop();
        if !self.current_word.is_empty() {
            self.current_word.pop();
            self.non_whitespace_token.pop();
        } else if self.trailing_spaces > 0 {
            self.trailing_spaces -= 1;
        } else {
            self.non_whitespace_token.pop();
        }
    }

    pub fn record_committed_word(&mut self, word: &str) {
        let trimmed = word.trim();
        if trimmed.is_empty() {
            return;
        }
        let lower = trimmed.to_lowercase();
        if self.recent_words.len() == 2 {
            self.recent_words.pop_front();
        }
        self.recent_words.push_back(lower);
    }

    pub fn prev_two_words(&self) -> (Option<&str>, Option<&str>) {
        match (self.recent_words.front(), self.recent_words.get(1)) {
            (Some(a), Some(b)) => (Some(a.as_str()), Some(b.as_str())),
            (Some(b), None) => (None, Some(b.as_str())),
            _ => (None, None),
        }
    }

    pub fn clear_word(&mut self) {
        self.current_word.clear();
    }

    pub fn clear_instant_tail(&mut self) {
        self.recent_chars.clear();
        self.non_whitespace_token.clear();
    }

    pub fn reset_context(&mut self) {
        self.current_word.clear();
        self.non_whitespace_token.clear();
        self.recent_chars.clear();
        self.trailing_spaces = 0;
        self.prev_was_word_or_punct = false;
        self.sentence_start = false;
        self.recent_words.clear();
    }
}
