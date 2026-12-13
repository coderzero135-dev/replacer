use replacer_engine::macros::ExpandOn;
use serde::Deserialize;

use crate::error::StorageError;
use crate::models::{BackupBundle, ImportReport, UpsertMacroInput};
use crate::{now_unix_secs, Storage};

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum EspansoDocument {
    Wrapped { matches: Vec<EspansoEntry> },
    Bare(Vec<EspansoEntry>),
}

#[derive(Debug, Deserialize)]
struct EspansoEntry {
    trigger: Option<String>,
    triggers: Option<Vec<String>>,
    replace: Option<String>,
    word: Option<bool>,
}

/// Serializes settings, macros, Word Guard words, and App Rules to formatted JSON.
pub fn export_backup_json(storage: &Storage) -> Result<String, StorageError> {
    let settings = storage.get_settings()?;
    let macros = storage.list_macros(None, None)?;
    let words = storage
        .list_word_guard()?
        .into_iter()
        .map(|w| w.word)
        .collect();
    let app_rules = storage.list_app_rules()?;

    let bundle = BackupBundle {
        format_version: 1,
        exported_at: now_unix_secs(),
        settings,
        macros,
        words,
        app_rules,
    };

    Ok(serde_json::to_string_pretty(&bundle)?)
}

/// Restores or merges a Replacer JSON backup inside a single SQLite transaction.
pub fn import_backup_json(
    storage: &mut Storage,
    json_str: &str,
    replace_existing: bool,
) -> Result<ImportReport, StorageError> {
    let bundle: BackupBundle = serde_json::from_str(json_str)?;
    let now = now_unix_secs();
    let mut report = ImportReport::default();

    let tx = storage.conn_mut().transaction()?;

    if replace_existing {
        tx.execute("DELETE FROM macros", [])?;
        tx.execute("DELETE FROM words", [])?;
        tx.execute("DELETE FROM app_rules", [])?;
    }

    let settings_json = serde_json::to_string(&bundle.settings)?;
    tx.execute(
        "INSERT INTO settings (key, value) VALUES ('app_settings', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![settings_json],
    )?;

    for m in bundle.macros {
        let trigger = m.trigger.trim().to_string();
        if trigger.is_empty() {
            report.skipped += 1;
            continue;
        }
        let expand_on = expand_on_to_str(m.expand_on);
        let group = if m.group.trim().is_empty() {
            "All".to_string()
        } else {
            m.group
        };
        let existed: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM macros WHERE trigger = ?1)",
            rusqlite::params![trigger],
            |row| row.get(0),
        )?;

        let use_count_sql = i64::try_from(m.use_count).unwrap_or(i64::MAX);
        tx.execute(
            "INSERT INTO macros (trigger, body, \"group\", expand_on, use_count, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(trigger) DO UPDATE SET
               body = excluded.body,
               \"group\" = excluded.\"group\",
               expand_on = excluded.expand_on,
               updated_at = excluded.updated_at",
            rusqlite::params![trigger, m.body, group, expand_on, use_count_sql, now, now],
        )?;
        if existed {
            report.updated += 1;
        } else {
            report.imported += 1;
        }
    }

    for word in bundle.words {
        let norm = word.trim().to_lowercase();
        if norm.is_empty() {
            report.skipped += 1;
            continue;
        }
        let inserted = tx.execute(
            "INSERT OR IGNORE INTO words (word) VALUES (?1)",
            rusqlite::params![norm],
        )?;
        if inserted > 0 {
            report.imported += 1;
        } else {
            report.skipped += 1;
        }
    }

    for rule in bundle.app_rules {
        let app_id = rule.app_id.trim().to_lowercase();
        if app_id.is_empty() {
            report.skipped += 1;
            continue;
        }
        let existed: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM app_rules WHERE app_id = ?1)",
            rusqlite::params![app_id],
            |row| row.get(0),
        )?;
        tx.execute(
            "INSERT INTO app_rules (app_id, mode) VALUES (?1, ?2)
             ON CONFLICT(app_id) DO UPDATE SET mode = excluded.mode",
            rusqlite::params![app_id, app_mode_to_str(rule.mode)],
        )?;
        if existed {
            report.updated += 1;
        } else {
            report.imported += 1;
        }
    }

    tx.commit()?;
    Ok(report)
}

/// One-way importer converting Espanso YAML match files into Replacer macros.
pub fn import_espanso_yaml(
    storage: &mut Storage,
    yaml_str: &str,
) -> Result<ImportReport, StorageError> {
    let doc: EspansoDocument = serde_yaml_ng::from_str(yaml_str)?;
    let entries = match doc {
        EspansoDocument::Wrapped { matches } => matches,
        EspansoDocument::Bare(list) => list,
    };

    let mut report = ImportReport::default();
    let mut parsed_inputs = Vec::new();

    for (idx, entry) in entries.into_iter().enumerate() {
        let Some(replace) = entry.replace else {
            report.skipped += 1;
            report.errors.push(format!(
                "entry #{idx}: skipped non-text match without `replace`"
            ));
            continue;
        };

        let mut triggers = Vec::new();
        if let Some(t) = entry.trigger {
            triggers.push(t);
        }
        if let Some(ts) = entry.triggers {
            triggers.extend(ts);
        }

        if triggers.is_empty() {
            report.skipped += 1;
            continue;
        }

        let expand_on = if entry.word.unwrap_or(false) {
            ExpandOn::Space
        } else {
            ExpandOn::Instantly
        };
        let normalized_body = replace.replace("$|$", "{{cursor}}");

        for trigger in triggers {
            let trimmed = trigger.trim().to_string();
            if trimmed.is_empty() {
                report.skipped += 1;
                continue;
            }
            parsed_inputs.push(UpsertMacroInput {
                id: None,
                trigger: trimmed,
                body: normalized_body.clone(),
                group: "Imported".to_string(),
                expand_on,
            });
        }
    }

    let now = now_unix_secs();
    let tx = storage.conn_mut().transaction()?;
    for item in parsed_inputs {
        let existed: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM macros WHERE trigger = ?1)",
            rusqlite::params![item.trigger],
            |row| row.get(0),
        )?;
        tx.execute(
            "INSERT INTO macros (trigger, body, \"group\", expand_on, use_count, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)
             ON CONFLICT(trigger) DO UPDATE SET
               body = excluded.body,
               \"group\" = excluded.\"group\",
               expand_on = excluded.expand_on,
               updated_at = excluded.updated_at",
            rusqlite::params![
                item.trigger,
                item.body,
                item.group,
                expand_on_to_str(item.expand_on),
                now,
                now
            ],
        )?;
        if existed {
            report.updated += 1;
        } else {
            report.imported += 1;
        }
    }
    tx.commit()?;

    Ok(report)
}

pub(crate) fn expand_on_to_str(expand_on: ExpandOn) -> &'static str {
    match expand_on {
        ExpandOn::Space => "space",
        ExpandOn::Tab => "tab",
        ExpandOn::Instantly => "instantly",
    }
}

pub(crate) fn app_mode_to_str(mode: replacer_engine::sink::AppRuleMode) -> &'static str {
    match mode {
        replacer_engine::sink::AppRuleMode::On => "on",
        replacer_engine::sink::AppRuleMode::SuggestOnly => "suggest_only",
        replacer_engine::sink::AppRuleMode::Off => "off",
    }
}
