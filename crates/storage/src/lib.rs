#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

//! Local SQLite persistence, migrations, JSON/Espanso import & export, and diagnostics.

pub mod error;
pub mod import_export;
pub mod license;
pub mod migrations;
pub mod models;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Days, Local};
use replacer_engine::macros::ExpandOn;
use replacer_engine::sink::{AppRuleMode, FixKind};
use replacer_engine::suggestions::SuggestionEngine;
use rusqlite::{params, Connection, OptionalExtension};

pub use error::StorageError;
use import_export::{app_mode_to_str, expand_on_to_str};
pub use import_export::{
    export_backup_json, import_backup_json, import_espanso_yaml, import_textexpander,
};
pub use license::{
    build_os_anchor_stores, current_utc_secs, evaluate, parse_ymd_start_utc, resolve_trial_anchors,
    sign_anchor, verify_anchor_hmac, verify_license_key, Anchor, Clock, Entitlement,
    FileAnchorStore, LicensePayload, LicenseStatus, LicenseTier, SystemClock, TokenErrorKind,
    TrialAnchorStore, BUILD_DATE, TRIAL_DAYS, TRIAL_SECONDS,
};
use migrations::{apply_migrations, CURRENT_SCHEMA_VERSION};
pub use models::*;

pub fn storage_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

pub fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX))
        .unwrap_or(0)
}

/// Thread-safe handle wrapper around a migrated SQLite connection.
pub struct Storage {
    conn: Connection,
    db_path: String,
    schema_version: i64,
    anchor_stores: Vec<Box<dyn TrialAnchorStore>>,
}

impl Storage {
    /// Opens (or creates) the SQLite database at `path` and applies pending migrations.
    pub fn open(path: impl AsRef<Path>) -> Result<Self, StorageError> {
        let path_ref: &Path = path.as_ref();
        let anchor_stores = build_os_anchor_stores(path_ref);
        Self::open_with_custom_stores(path_ref, anchor_stores)
    }

    /// Opens a disk database with caller-provided trial anchor stores (useful for isolated tests).
    pub fn open_with_custom_stores(
        path: impl AsRef<Path>,
        anchor_stores: Vec<Box<dyn TrialAnchorStore>>,
    ) -> Result<Self, StorageError> {
        let path_ref: &Path = path.as_ref();
        if let Some(parent) = path_ref.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ =
                        std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700));
                }
            }
        }
        let mut conn = Connection::open(path_ref)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(path_ref, std::fs::Permissions::from_mode(0o600));
        }
        configure_connection(&conn)?;
        let schema_version = apply_migrations(&mut conn, now_unix_secs())?;
        let display_path: PathBuf = path_ref.to_path_buf();
        Ok(Self {
            conn,
            db_path: display_path.to_string_lossy().into_owned(),
            schema_version,
            anchor_stores,
        })
    }

    /// Opens an isolated in-memory SQLite database (ideal for tests).
    pub fn open_in_memory() -> Result<Self, StorageError> {
        let mut conn = Connection::open_in_memory()?;
        configure_connection(&conn)?;
        let schema_version = apply_migrations(&mut conn, now_unix_secs())?;
        Ok(Self {
            conn,
            db_path: ":memory:".to_string(),
            schema_version,
            anchor_stores: Vec::new(),
        })
    }

    pub fn db_path(&self) -> &str {
        &self.db_path
    }

    pub fn schema_version(&self) -> i64 {
        self.schema_version
    }

    pub(crate) fn conn_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }

    // --- Settings (JSON rows in `settings` table) ---

    pub fn get_settings(&self) -> Result<AppSettings, StorageError> {
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'app_settings'",
                [],
                |row| row.get(0),
            )
            .optional()?;

        match raw {
            Some(json) => Ok(serde_json::from_str(&json)?),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn update_settings(&self, settings: &AppSettings) -> Result<(), StorageError> {
        let serialized = serde_json::to_string(settings)?;
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES ('app_settings', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![serialized],
        )?;
        Ok(())
    }

    pub fn get_setting_json(&self, key: &str) -> Result<Option<serde_json::Value>, StorageError> {
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = ?1",
                params![key],
                |row| row.get(0),
            )
            .optional()?;
        match raw {
            Some(s) => Ok(Some(serde_json::from_str(&s)?)),
            None => Ok(None),
        }
    }

    pub fn set_setting_json(
        &self,
        key: &str,
        value: &serde_json::Value,
    ) -> Result<(), StorageError> {
        let serialized = serde_json::to_string(value)?;
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, serialized],
        )?;
        Ok(())
    }

    // --- Macros ---

    pub fn list_macros(
        &self,
        search: Option<&str>,
        group: Option<&str>,
    ) -> Result<Vec<MacroRow>, StorageError> {
        let search_filter = search
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("%{}%", s.to_lowercase()));
        let group_filter = group
            .map(str::trim)
            .filter(|g| !g.is_empty() && !g.eq_ignore_ascii_case("All"))
            .map(str::to_string);

        let mut stmt = self.conn.prepare(
            "SELECT id, trigger, body, \"group\", expand_on, use_count, created_at, updated_at, paste_mode
             FROM macros
             WHERE (?1 IS NULL OR LOWER(trigger) LIKE ?1 OR LOWER(body) LIKE ?1)
               AND (?2 IS NULL OR \"group\" = ?2)
             ORDER BY use_count DESC, trigger COLLATE NOCASE ASC",
        )?;

        let rows = stmt.query_map(params![search_filter, group_filter], |row| {
            let expand_str: String = row.get(4)?;
            let paste_mode_str: Option<String> = row.get(8)?;
            Ok(MacroRow {
                id: row.get(0)?,
                trigger: row.get(1)?,
                body: row.get(2)?,
                group: row.get(3)?,
                expand_on: str_to_expand_on(&expand_str),
                use_count: row.get::<_, i64>(5)?.max(0) as u64,
                paste_mode: paste_mode_str.as_deref().and_then(str_to_paste_mode),
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_macro(&self, input: &UpsertMacroInput) -> Result<MacroRow, StorageError> {
        let trigger = input.trigger.trim().to_string();
        if trigger.is_empty() {
            return Err(StorageError::InvalidInput(
                "macro trigger cannot be empty".to_string(),
            ));
        }
        let group = if input.group.trim().is_empty() {
            "All".to_string()
        } else {
            input.group.trim().to_string()
        };
        let expand_str = expand_on_to_str(input.expand_on);
        let paste_mode_sql = input.paste_mode.map(paste_mode_to_str);
        let now = now_unix_secs();

        let row_id = if let Some(existing_id) = input.id {
            self.conn.execute(
                "UPDATE macros
                 SET trigger = ?1, body = ?2, \"group\" = ?3, expand_on = ?4, paste_mode = ?5, updated_at = ?6
                 WHERE id = ?7",
                params![trigger, input.body, group, expand_str, paste_mode_sql, now, existing_id],
            )?;
            existing_id
        } else {
            self.conn.execute(
                "INSERT INTO macros (trigger, body, \"group\", expand_on, paste_mode, use_count, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7)
                 ON CONFLICT(trigger) DO UPDATE SET
                   body = excluded.body,
                   \"group\" = excluded.\"group\",
                   expand_on = excluded.expand_on,
                   paste_mode = excluded.paste_mode,
                   updated_at = excluded.updated_at",
                params![trigger, input.body, group, expand_str, paste_mode_sql, now, now],
            )?;
            self.conn.query_row(
                "SELECT id FROM macros WHERE trigger = ?1",
                params![trigger],
                |row| row.get(0),
            )?
        };

        self.get_macro_by_id(row_id)?
            .ok_or_else(|| StorageError::InvalidInput("macro not found after save".to_string()))
    }

    pub fn get_macro_by_id(&self, id: i64) -> Result<Option<MacroRow>, StorageError> {
        self.conn
            .query_row(
                "SELECT id, trigger, body, \"group\", expand_on, use_count, created_at, updated_at, paste_mode
                 FROM macros WHERE id = ?1",
                params![id],
                |row| {
                    let expand_str: String = row.get(4)?;
                    let paste_mode_str: Option<String> = row.get(8)?;
                    Ok(MacroRow {
                        id: row.get(0)?,
                        trigger: row.get(1)?,
                        body: row.get(2)?,
                        group: row.get(3)?,
                        expand_on: str_to_expand_on(&expand_str),
                        use_count: row.get::<_, i64>(5)?.max(0) as u64,
                        paste_mode: paste_mode_str.as_deref().and_then(str_to_paste_mode),
                        created_at: row.get(6)?,
                        updated_at: row.get(7)?,
                    })
                },
            )
            .optional()
            .map_err(StorageError::from)
    }

    pub fn delete_macro(&self, id: i64) -> Result<bool, StorageError> {
        let affected = self
            .conn
            .execute("DELETE FROM macros WHERE id = ?1", params![id])?;
        Ok(affected > 0)
    }

    pub fn increment_macro_use(&self, trigger: &str) -> Result<(), StorageError> {
        self.conn.execute(
            "UPDATE macros SET use_count = use_count + 1, updated_at = ?1 WHERE LOWER(trigger) = LOWER(?2)",
            params![now_unix_secs(), trigger.trim()],
        )?;
        Ok(())
    }

    // --- Word Guard ---

    pub fn list_word_guard(&self) -> Result<Vec<WordGuardRow>, StorageError> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, word FROM words ORDER BY word COLLATE NOCASE ASC")?;
        let rows = stmt.query_map([], |row| {
            Ok(WordGuardRow {
                id: row.get(0)?,
                word: row.get(1)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn add_word_guard(&self, word: &str) -> Result<WordGuardRow, StorageError> {
        let norm = word.trim().to_lowercase();
        if norm.is_empty() {
            return Err(StorageError::InvalidInput(
                "word guard entry cannot be empty".to_string(),
            ));
        }
        self.conn.execute(
            "INSERT OR IGNORE INTO words (word) VALUES (?1)",
            params![norm],
        )?;
        let row = self.conn.query_row(
            "SELECT id, word FROM words WHERE word = ?1",
            params![norm],
            |r| {
                Ok(WordGuardRow {
                    id: r.get(0)?,
                    word: r.get(1)?,
                })
            },
        )?;
        Ok(row)
    }

    pub fn remove_word_guard(&self, id: i64) -> Result<bool, StorageError> {
        let affected = self
            .conn
            .execute("DELETE FROM words WHERE id = ?1", params![id])?;
        Ok(affected > 0)
    }

    pub fn remove_word_guard_by_word(&self, word: &str) -> Result<bool, StorageError> {
        let affected = self.conn.execute(
            "DELETE FROM words WHERE LOWER(word) = LOWER(?1)",
            params![word.trim()],
        )?;
        Ok(affected > 0)
    }

    // --- App Rules ---

    pub fn list_app_rules(&self) -> Result<Vec<AppRuleRow>, StorageError> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, app_id, mode FROM app_rules ORDER BY app_id COLLATE NOCASE ASC")?;
        let rows = stmt.query_map([], |row| {
            let mode_str: String = row.get(2)?;
            Ok(AppRuleRow {
                id: row.get(0)?,
                app_id: row.get(1)?,
                mode: str_to_app_mode(&mode_str),
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_app_rule(
        &self,
        app_id: &str,
        mode: AppRuleMode,
    ) -> Result<AppRuleRow, StorageError> {
        let norm = app_id.trim().to_lowercase();
        if norm.is_empty() {
            return Err(StorageError::InvalidInput(
                "app_id cannot be empty".to_string(),
            ));
        }
        self.conn.execute(
            "INSERT INTO app_rules (app_id, mode) VALUES (?1, ?2)
             ON CONFLICT(app_id) DO UPDATE SET mode = excluded.mode",
            params![norm, app_mode_to_str(mode)],
        )?;
        let row = self.conn.query_row(
            "SELECT id, app_id, mode FROM app_rules WHERE app_id = ?1",
            params![norm],
            |r| {
                let m: String = r.get(2)?;
                Ok(AppRuleRow {
                    id: r.get(0)?,
                    app_id: r.get(1)?,
                    mode: str_to_app_mode(&m),
                })
            },
        )?;
        Ok(row)
    }

    pub fn delete_app_rule(&self, id: i64) -> Result<bool, StorageError> {
        let affected = self
            .conn
            .execute("DELETE FROM app_rules WHERE id = ?1", params![id])?;
        Ok(affected > 0)
    }

    // --- Per-app profile overrides (`app_overrides`, migration 0007) ---

    pub fn list_app_overrides(&self) -> Result<Vec<AppOverrideRow>, StorageError> {
        let mut stmt = self.conn.prepare(
            "SELECT app_id, strength, macro_groups, grammar, pill
             FROM app_overrides ORDER BY app_id COLLATE NOCASE ASC",
        )?;
        let rows = stmt.query_map([], row_to_app_override)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn get_app_override(&self, app_id: &str) -> Result<Option<AppOverrideRow>, StorageError> {
        let key = replacer_engine::profiles::normalize_app_key(app_id);
        let row = self
            .conn
            .query_row(
                "SELECT app_id, strength, macro_groups, grammar, pill
                 FROM app_overrides WHERE app_id = ?1",
                params![key],
                row_to_app_override,
            )
            .optional()?;
        Ok(row)
    }

    pub fn upsert_app_override(
        &self,
        input: &AppOverrideRow,
    ) -> Result<AppOverrideRow, StorageError> {
        let key = replacer_engine::profiles::normalize_app_key(&input.app_id);
        if key.is_empty()
            || key.chars().count() > import_export::MAX_APP_ID_LEN
            || key.chars().any(char::is_control)
        {
            return Err(StorageError::InvalidInput(
                "app_id is empty, oversized, or contains control characters".to_string(),
            ));
        }
        let strength_sql = input.strength.map(|s| s.as_str());
        let macro_groups_sql = match input.macro_groups.as_ref() {
            Some(groups) => Some(serde_json::to_string(groups)?),
            None => None,
        };
        let grammar_sql = input.grammar.map(i64::from);
        let pill_sql = input.pill.map(i64::from);

        self.conn.execute(
            "INSERT INTO app_overrides (app_id, strength, macro_groups, grammar, pill)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(app_id) DO UPDATE SET
               strength = excluded.strength,
               macro_groups = excluded.macro_groups,
               grammar = excluded.grammar,
               pill = excluded.pill",
            params![key, strength_sql, macro_groups_sql, grammar_sql, pill_sql],
        )?;

        Ok(AppOverrideRow {
            app_id: key,
            strength: input.strength,
            macro_groups: input.macro_groups.clone(),
            grammar: input.grammar,
            pill: input.pill,
        })
    }

    pub fn delete_app_override(&self, app_id: &str) -> Result<bool, StorageError> {
        let key = replacer_engine::profiles::normalize_app_key(app_id);
        let affected = self
            .conn
            .execute("DELETE FROM app_overrides WHERE app_id = ?1", params![key])?;
        Ok(affected > 0)
    }

    /// Rebuilds an immutable `replacer_engine::profiles::Snapshot` from the committed SQLite state.
    pub fn build_profiles_snapshot(
        &self,
    ) -> Result<replacer_engine::profiles::Snapshot, StorageError> {
        let settings = self.get_settings()?;
        let overrides = self
            .list_app_overrides()?
            .into_iter()
            .map(replacer_engine::profiles::AppOverride::from);
        let global = replacer_engine::profiles::Global {
            strength: replacer_engine::profiles::Strength::from(
                settings.engine.spell.aggressiveness,
            ),
            macro_groups: Vec::new(),
            grammar: settings.engine.rules.fix_contractions
                || settings.engine.rules.fix_repeated_words
                || settings.engine.rules.fix_a_an,
            pill: settings.caret_pill.enabled,
        };
        Ok(replacer_engine::profiles::Snapshot::build(
            global, overrides,
        ))
    }

    // --- Fixes, Privacy, Overview Stats, Diagnostics ---

    /// Inserts a fix event, persisting `typed` text ONLY when `store_typed_text` is enabled.
    pub fn record_fix(
        &self,
        ts: i64,
        typed: Option<&str>,
        result: &str,
        kind: FixKind,
    ) -> Result<FixRow, StorageError> {
        let settings = self.get_settings()?;
        let stored_typed = if settings.store_typed_text {
            typed.map(str::to_string)
        } else {
            None
        };

        self.conn.execute(
            "INSERT INTO fixes (ts, typed, result, kind) VALUES (?1, ?2, ?3, ?4)",
            params![ts, stored_typed, result, fix_kind_to_str(kind)],
        )?;
        let id = self.conn.last_insert_rowid();
        Ok(FixRow {
            id,
            ts,
            typed: stored_typed,
            result: result.to_string(),
            kind,
        })
    }

    pub fn list_fixes(&self, limit: usize, offset: usize) -> Result<Vec<FixRow>, StorageError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, ts, typed, result, kind
             FROM fixes
             ORDER BY ts DESC, id DESC
             LIMIT ?1 OFFSET ?2",
        )?;
        let rows = stmt.query_map(params![limit as i64, offset as i64], |row| {
            let kind_str: String = row.get(4)?;
            Ok(FixRow {
                id: row.get(0)?,
                ts: row.get(1)?,
                typed: row.get(2)?,
                result: row.get(3)?,
                kind: str_to_fix_kind(&kind_str),
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn delete_fix(&self, id: i64) -> Result<bool, StorageError> {
        let affected = self
            .conn
            .execute("DELETE FROM fixes WHERE id = ?1", params![id])?;
        Ok(affected > 0)
    }

    /// Deletes all fix history rows and reclaims disk space via `VACUUM`.
    pub fn clear_history(&self) -> Result<(), StorageError> {
        self.conn.execute_batch("DELETE FROM fixes; VACUUM;")?;
        Ok(())
    }

    /// Wipes all personal user data (macros, Word Guard, App Rules, fix history, learned n-grams,
    /// and settings) while keeping trial anchors and license state intact so reinstalling or clearing
    /// data never resets the trial clock.
    pub fn forget_everything(&self) -> Result<(), StorageError> {
        self.conn.execute_batch(
            "DELETE FROM macros;
             DELETE FROM words;
             DELETE FROM app_rules;
             DELETE FROM fixes;
             DELETE FROM learned_ngrams;
             DELETE FROM settings WHERE key NOT IN ('trial_state', 'license_key');
             VACUUM;",
        )?;
        Ok(())
    }

    /// Computes live Overview telemetry directly from SQLite tables (zero hardcoded constants).
    pub fn get_overview_stats(&self, now_ts: i64) -> Result<OverviewStats, StorageError> {
        let day_secs = 86_400_i64;
        let now_local_opt = DateTime::from_timestamp(now_ts, 0).map(|dt| dt.with_timezone(&Local));
        let today_start = now_local_opt
            .and_then(|dt| {
                dt.date_naive()
                    .and_hms_opt(0, 0, 0)
                    .and_then(|naive| naive.and_local_timezone(Local).earliest())
                    .map(|midnight| midnight.timestamp())
            })
            .unwrap_or_else(|| now_ts - now_ts.rem_euclid(day_secs));
        let since_date_key = now_local_opt
            .and_then(|dt| dt.date_naive().checked_sub_days(Days::new(13)))
            .map(|d| d.format("%Y-%m-%d").to_string());

        let total_fixes: u64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM fixes", [], |r| r.get::<_, i64>(0))?
            .max(0) as u64;

        let today_fixes: u64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM fixes WHERE ts >= ?1",
                params![today_start],
                |r| r.get::<_, i64>(0),
            )?
            .max(0) as u64;

        let mut macros_expanded = 0_u64;
        let mut autocorrects = 0_u64;
        let mut casing_fixes = 0_u64;
        let mut punctuation_fixes = 0_u64;
        let mut suggestion_accepts = 0_u64;

        let mut kind_stmt = self
            .conn
            .prepare("SELECT kind, COUNT(*) FROM fixes GROUP BY kind")?;
        let kind_rows = kind_stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?.max(0) as u64))
        })?;
        for row in kind_rows {
            let (kind, count) = row?;
            match kind.as_str() {
                "macro" => macros_expanded = count,
                "autocorrect" => autocorrects = count,
                "casing" => casing_fixes = count,
                "punctuation" => punctuation_fixes = count,
                "suggestion_accepted" => suggestion_accepts = count,
                _ => {}
            }
        }

        let estimated_keystrokes_saved: u64 = self
            .conn
            .query_row(
                "SELECT COALESCE(SUM(
                    CASE
                        WHEN kind IN ('macro', 'suggestion_accepted')
                        THEN MAX(LENGTH(result) - COALESCE(LENGTH(typed), 0), 1)
                        ELSE 1
                    END
                 ), 0) FROM fixes",
                [],
                |r| r.get::<_, i64>(0),
            )?
            .max(0) as u64;

        let active_macros_count: u64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM macros", [], |r| r.get::<_, i64>(0))?
            .max(0) as u64;

        let word_guard_count: u64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM words", [], |r| r.get::<_, i64>(0))?
            .max(0) as u64;

        let since_14d = today_start - 14 * day_secs;
        let mut day_stmt = self
            .conn
            .prepare("SELECT ts FROM fixes WHERE ts >= ?1 ORDER BY ts ASC")?;
        let ts_rows = day_stmt.query_map(params![since_14d], |r| r.get::<_, i64>(0))?;
        let mut buckets: BTreeMap<String, u64> = BTreeMap::new();
        for ts_res in ts_rows {
            let ts = ts_res?;
            if let Some(dt) = DateTime::from_timestamp(ts, 0) {
                let day_key = dt.with_timezone(&Local).format("%Y-%m-%d").to_string();
                let include = match &since_date_key {
                    Some(min_key) => day_key >= *min_key,
                    None => true,
                };
                if include {
                    *buckets.entry(day_key).or_insert(0) += 1;
                }
            }
        }
        let daily_counts = buckets
            .into_iter()
            .map(|(day, count)| DailyFixCount { day, count })
            .collect();

        Ok(OverviewStats {
            total_fixes,
            today_fixes,
            macros_expanded,
            autocorrects,
            casing_fixes,
            punctuation_fixes,
            suggestion_accepts,
            active_macros_count,
            word_guard_count,
            estimated_keystrokes_saved,
            daily_counts,
        })
    }

    pub fn get_diagnostics_info(&self) -> Result<DiagnosticsInfo, StorageError> {
        let settings = self.get_settings()?;
        let macros_count = self.count_table("macros")?;
        let words_count = self.count_table("words")?;
        let app_rules_count = self.count_table("app_rules")?;
        let fixes_count = self.count_table("fixes")?;

        Ok(DiagnosticsInfo {
            db_path: self.db_path.clone(),
            schema_version: CURRENT_SCHEMA_VERSION,
            macros_count,
            words_count,
            app_rules_count,
            fixes_count,
            store_typed_text: settings.store_typed_text,
        })
    }

    fn count_table(&self, table: &str) -> Result<u64, StorageError> {
        let sql = match table {
            "macros" => "SELECT COUNT(*) FROM macros",
            "words" => "SELECT COUNT(*) FROM words",
            "app_rules" => "SELECT COUNT(*) FROM app_rules",
            "fixes" => "SELECT COUNT(*) FROM fixes",
            _ => return Err(StorageError::InvalidInput(format!("unknown table {table}"))),
        };
        let n: i64 = self.conn.query_row(sql, [], |r| r.get(0))?;
        Ok(n.max(0) as u64)
    }

    // --- Learned N-grams for local next-word suggestions ---

    pub fn record_accepted_ngram(
        &self,
        prev2: Option<&str>,
        prev1: Option<&str>,
        next_word: &str,
    ) -> Result<(), StorageError> {
        let next_norm = next_word.trim().to_lowercase();
        if next_norm.is_empty() {
            return Ok(());
        }
        let p1 = prev1.map(|s| s.trim().to_lowercase()).unwrap_or_default();
        let p2 = prev2.map(|s| s.trim().to_lowercase()).unwrap_or_default();

        self.conn.execute(
            "INSERT INTO learned_ngrams (prev2, prev1, next_word, count)
             VALUES (?1, ?2, ?3, 1)
             ON CONFLICT(prev2, prev1, next_word) DO UPDATE SET count = count + 1",
            params![p2, p1, next_norm],
        )?;
        Ok(())
    }

    pub fn load_suggestion_engine(&self, enabled: bool) -> Result<SuggestionEngine, StorageError> {
        let mut eng = SuggestionEngine::new(enabled);
        let mut stmt = self
            .conn
            .prepare("SELECT prev2, prev1, next_word, count FROM learned_ngrams")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, i64>(3)?.max(0) as u64,
            ))
        })?;

        for row in rows {
            let (p2, p1, next_word, count) = row?;
            *eng.unigrams.entry(next_word.clone()).or_insert(0) += count;
            if !p1.is_empty() {
                *eng.bigrams
                    .entry(p1.clone())
                    .or_default()
                    .entry(next_word.clone())
                    .or_insert(0) += count;
                if !p2.is_empty() {
                    *eng.trigrams
                        .entry((p2, p1))
                        .or_default()
                        .entry(next_word)
                        .or_insert(0) += count;
                }
            }
        }
        Ok(eng)
    }

    pub fn get_suggestion_stats(&self) -> Result<SuggestionStats, StorageError> {
        let eng = self.load_suggestion_engine(true)?;
        let learned_bigrams = eng
            .bigrams
            .values()
            .map(std::collections::HashMap::len)
            .sum::<usize>() as u64;
        let learned_trigrams = eng
            .trigrams
            .values()
            .map(std::collections::HashMap::len)
            .sum::<usize>() as u64;
        Ok(SuggestionStats {
            learned_unigrams: eng.unigrams.len() as u64,
            learned_bigrams,
            learned_trigrams,
        })
    }

    pub fn clear_learned_suggestions(&self) -> Result<(), StorageError> {
        self.conn.execute("DELETE FROM learned_ngrams", [])?;
        Ok(())
    }

    // --- Offline Ed25519 License Management ---

    pub fn get_license_status(&self) -> Result<LicenseStatus, StorageError> {
        self.get_license_status_at(now_unix_secs())
    }

    pub fn get_license_status_at(&self, now_utc: i64) -> Result<LicenseStatus, StorageError> {
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'license_key'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        let mut license_err = None;
        let mut license_err_kind = None;
        if let Some(token) = raw {
            let status = verify_license_key(&token);
            if status.active {
                return Ok(status);
            }
            license_err = status.error;
            license_err_kind = status.error_kind;
        }

        let raw_trial: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'trial_state'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        let db_anchor = raw_trial.and_then(|s| serde_json::from_str::<Anchor>(&s).ok());
        let store_refs: Vec<&dyn TrialAnchorStore> =
            self.anchor_stores.iter().map(|s| s.as_ref()).collect();
        let floor_utc = parse_ymd_start_utc(BUILD_DATE);
        let (resolved, db_dirty, mut trial_status) = resolve_trial_anchors(
            &store_refs,
            db_anchor.as_ref(),
            now_utc,
            BUILD_DATE,
            floor_utc,
        );
        if db_dirty {
            if let Ok(json) = serde_json::to_string(&resolved) {
                let _ = self.conn.execute(
                    "INSERT INTO settings (key, value) VALUES ('trial_state', ?1)
                     ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    params![json],
                );
            }
        }
        if trial_status.error.is_none() && license_err.is_some() {
            trial_status.error = license_err;
            trial_status.error_kind = license_err_kind;
        }
        Ok(trial_status)
    }

    pub fn activate_license(&self, key: &str) -> Result<LicenseStatus, StorageError> {
        let trimmed = key.trim();
        let status = verify_license_key(trimmed);
        if !status.active {
            return Err(StorageError::InvalidInput(
                status
                    .error
                    .unwrap_or_else(|| "Invalid offline license key.".to_string()),
            ));
        }
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES ('license_key', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![trimmed],
        )?;
        Ok(status)
    }

    pub fn deactivate_license(&self) -> Result<(), StorageError> {
        self.conn
            .execute("DELETE FROM settings WHERE key = 'license_key'", [])?;
        Ok(())
    }
}

fn configure_connection(conn: &Connection) -> Result<(), StorageError> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;",
    )?;
    Ok(())
}

fn str_to_expand_on(s: &str) -> ExpandOn {
    match s {
        "tab" => ExpandOn::Tab,
        "instantly" => ExpandOn::Instantly,
        _ => ExpandOn::Space,
    }
}

pub(crate) fn paste_mode_to_str(mode: replacer_engine::macros::PasteMode) -> &'static str {
    match mode {
        replacer_engine::macros::PasteMode::Auto => "auto",
        replacer_engine::macros::PasteMode::CollectivePaste => "collective_paste",
        replacer_engine::macros::PasteMode::Keystroke => "keystroke",
    }
}

fn str_to_paste_mode(s: &str) -> Option<replacer_engine::macros::PasteMode> {
    match s {
        "auto" => Some(replacer_engine::macros::PasteMode::Auto),
        "collective_paste" => Some(replacer_engine::macros::PasteMode::CollectivePaste),
        "keystroke" => Some(replacer_engine::macros::PasteMode::Keystroke),
        _ => None,
    }
}

fn str_to_app_mode(s: &str) -> AppRuleMode {
    match s {
        "suggest_only" => AppRuleMode::SuggestOnly,
        "off" => AppRuleMode::Off,
        _ => AppRuleMode::On,
    }
}

fn fix_kind_to_str(kind: FixKind) -> &'static str {
    match kind {
        FixKind::Macro => "macro",
        FixKind::Autocorrect => "autocorrect",
        FixKind::Casing => "casing",
        FixKind::Punctuation => "punctuation",
        FixKind::SuggestionAccepted => "suggestion_accepted",
    }
}

fn str_to_fix_kind(s: &str) -> FixKind {
    match s {
        "autocorrect" => FixKind::Autocorrect,
        "casing" => FixKind::Casing,
        "punctuation" => FixKind::Punctuation,
        "suggestion_accepted" => FixKind::SuggestionAccepted,
        _ => FixKind::Macro,
    }
}

fn row_to_app_override(row: &rusqlite::Row<'_>) -> rusqlite::Result<AppOverrideRow> {
    let app_id: String = row.get(0)?;
    let strength_raw: Option<String> = row.get(1)?;
    let macro_groups_raw: Option<String> = row.get(2)?;
    let grammar_raw: Option<i64> = row.get(3)?;
    let pill_raw: Option<i64> = row.get(4)?;

    let strength = strength_raw.and_then(|s| replacer_engine::profiles::Strength::parse_strict(&s));
    let macro_groups = macro_groups_raw
        .as_deref()
        .and_then(|raw| serde_json::from_str::<Vec<String>>(raw).ok());
    let grammar = grammar_raw.map(|v| v != 0);
    let pill = pill_raw.map(|v| v != 0);

    Ok(AppOverrideRow {
        app_id,
        strength,
        macro_groups,
        grammar,
        pill,
    })
}
