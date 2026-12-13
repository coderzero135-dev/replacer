use std::collections::{HashMap, HashSet, VecDeque};

use crate::sink::{FixKind, FixRecord};

/// Maximum number of fixes retained in the in-memory undo ring buffer.
pub const MAX_UNDO_HISTORY: usize = 20;

/// Maximum elapsed time (ms) during which a trailing Backspace reverts the last fix.
pub const UNDO_WINDOW_MS: u64 = 2_000;

/// Number of undos on the same word before auto-promoting it to Word Guard.
pub const WORD_GUARD_PROMOTE_UNDOS: u32 = 2;

/// Maintains the last 20 fixes and Word Guard promotion counters.
#[derive(Debug, Default, Clone)]
pub struct UndoStack {
    records: VecDeque<FixRecord>,
    next_id: u64,
    armed_immediate_undo: bool,
    undo_counts: HashMap<String, u32>,
}

/// Input payload for recording a new fix into `UndoStack`.
#[derive(Debug, Clone)]
pub struct NewFix {
    pub ts_ms: u64,
    pub typed: String,
    pub result: String,
    pub kind: FixKind,
    pub boundary_after: Option<char>,
    pub replaced_char_count: usize,
    pub restored_word: String,
}

impl UndoStack {
    pub fn record(&mut self, fix: NewFix) -> FixRecord {
        self.next_id = self.next_id.saturating_add(1);
        let record = FixRecord {
            id: self.next_id,
            ts_ms: fix.ts_ms,
            typed: fix.typed,
            result: fix.result,
            kind: fix.kind,
            boundary_after: fix.boundary_after,
            replaced_char_count: fix.replaced_char_count,
            restored_word: fix.restored_word,
            auto_learned_to_guard: false,
        };
        if self.records.len() == MAX_UNDO_HISTORY {
            self.records.pop_front();
        }
        self.records.push_back(record.clone());
        self.armed_immediate_undo = true;
        record
    }

    /// Disarms the one-shot Backspace undo trigger when another key is typed.
    pub fn disarm_immediate(&mut self) {
        self.armed_immediate_undo = false;
    }

    pub fn history(&self) -> Vec<FixRecord> {
        self.records.iter().cloned().collect()
    }

    pub fn undo_count_for(&self, word: &str) -> u32 {
        self.undo_counts
            .get(&word.to_lowercase())
            .copied()
            .unwrap_or(0)
    }

    /// Attempts to revert the latest fix if Backspace occurs immediately within 2 seconds.
    pub fn try_backspace_undo(
        &mut self,
        now_ms: u64,
        word_guard: &mut HashSet<String>,
    ) -> Option<(FixRecord, Option<String>)> {
        if !self.armed_immediate_undo {
            return None;
        }
        let latest = self.records.back()?;
        if now_ms.saturating_sub(latest.ts_ms) > UNDO_WINDOW_MS {
            self.armed_immediate_undo = false;
            return None;
        }

        let mut popped = self.records.pop_back()?;
        self.armed_immediate_undo = false;

        let mut promoted_word = None;
        let key = popped.restored_word.trim().to_lowercase();
        if !key.is_empty() && popped.kind == FixKind::Autocorrect {
            let count = self.undo_counts.entry(key.clone()).or_insert(0);
            *count = count.saturating_add(1);
            if *count >= WORD_GUARD_PROMOTE_UNDOS && word_guard.insert(key.clone()) {
                popped.auto_learned_to_guard = true;
                promoted_word = Some(key);
            }
        }

        Some((popped, promoted_word))
    }

    /// Removes a specific fix by id for explicit UI/tray undo actions.
    pub fn pop_by_id(&mut self, id: u64) -> Option<FixRecord> {
        let pos = self.records.iter().position(|r| r.id == id)?;
        if pos + 1 == self.records.len() {
            self.armed_immediate_undo = false;
        }
        self.records.remove(pos)
    }
}
