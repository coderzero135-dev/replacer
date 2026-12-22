use std::collections::HashSet;

use replacer_engine::macros::ExpandOn;
use serde::Deserialize;

use crate::error::StorageError;
use crate::models::{AppSettings, BackupBundle, ImportReport, UpsertMacroInput};
use crate::{now_unix_secs, Storage};

/// Hard maximum size for imported JSON backup or Espanso YAML files (5 MiB).
pub const MAX_IMPORT_BYTES: usize = 5 * 1024 * 1024;
/// Highest supported Replacer backup JSON schema version.
pub const MAX_BACKUP_FORMAT_VERSION: u32 = 1;
/// Hard cap on macro entries accepted in a single import.
pub const MAX_MACROS_PER_IMPORT: usize = 10_000;
/// Hard cap on Word Guard entries accepted in a single import.
pub const MAX_WORDS_PER_IMPORT: usize = 50_000;
/// Hard cap on App Rule entries accepted in a single import.
pub const MAX_APP_RULES_PER_IMPORT: usize = 5_000;
/// Maximum character length of a macro trigger.
pub const MAX_TRIGGER_LEN: usize = 128;
/// Maximum character length of a macro expansion body.
pub const MAX_BODY_LEN: usize = 16_384;
/// Maximum character length of a macro group name.
pub const MAX_GROUP_LEN: usize = 64;
/// Maximum character length of a Word Guard entry.
pub const MAX_WORD_LEN: usize = 128;
/// Maximum character length of an App Rule identifier.
pub const MAX_APP_ID_LEN: usize = 256;
/// Maximum number of per-entry error/warning notes retained in a report.
const MAX_REPORT_NOTES: usize = 50;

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
    let app_overrides = storage
        .list_app_overrides()?
        .into_iter()
        .map(|o| crate::models::BackupAppOverride {
            app_id: o.app_id,
            strength: o.strength.map(|s| s.as_str().to_string()),
            macro_groups: o.macro_groups,
            grammar: o.grammar.map(i64::from),
            pill: o.pill.map(i64::from),
        })
        .collect();

    let bundle = BackupBundle {
        format_version: 1,
        exported_at: now_unix_secs(),
        settings,
        macros,
        words,
        app_rules,
        app_overrides,
    };

    Ok(serde_json::to_string_pretty(&bundle)?)
}

/// Restores or merges a Replacer JSON backup inside a single SQLite transaction.
/// Validates file size, schema version, entry counts, field lengths, control characters,
/// duplicate triggers within the file, and numeric settings bounds.
pub fn import_backup_json(
    storage: &mut Storage,
    json_str: &str,
    replace_existing: bool,
) -> Result<ImportReport, StorageError> {
    if json_str.len() > MAX_IMPORT_BYTES {
        return Err(StorageError::InvalidInput(format!(
            "backup file exceeds maximum allowed size of {} bytes",
            MAX_IMPORT_BYTES
        )));
    }
    if json_str.contains('\0') {
        return Err(StorageError::InvalidInput(
            "backup file contains invalid NUL bytes".to_string(),
        ));
    }

    let mut bundle: BackupBundle = serde_json::from_str(json_str)?;

    if bundle.format_version == 0 || bundle.format_version > MAX_BACKUP_FORMAT_VERSION {
        return Err(StorageError::InvalidInput(format!(
            "unsupported backup format_version {} (supported: 1..={})",
            bundle.format_version, MAX_BACKUP_FORMAT_VERSION
        )));
    }
    if bundle.macros.len() > MAX_MACROS_PER_IMPORT {
        return Err(StorageError::InvalidInput(format!(
            "backup contains {} macros (max {})",
            bundle.macros.len(),
            MAX_MACROS_PER_IMPORT
        )));
    }
    if bundle.words.len() > MAX_WORDS_PER_IMPORT {
        return Err(StorageError::InvalidInput(format!(
            "backup contains {} words (max {})",
            bundle.words.len(),
            MAX_WORDS_PER_IMPORT
        )));
    }
    if bundle.app_rules.len() > MAX_APP_RULES_PER_IMPORT {
        return Err(StorageError::InvalidInput(format!(
            "backup contains {} app rules (max {})",
            bundle.app_rules.len(),
            MAX_APP_RULES_PER_IMPORT
        )));
    }

    sanitize_imported_settings(&mut bundle.settings);

    let now = now_unix_secs();
    let mut report = ImportReport::default();
    let mut seen_triggers: HashSet<String> = HashSet::new();

    let tx = storage.conn_mut().transaction()?;

    if replace_existing {
        tx.execute("DELETE FROM macros", [])?;
        tx.execute("DELETE FROM words", [])?;
        tx.execute("DELETE FROM app_rules", [])?;
        tx.execute("DELETE FROM app_overrides", [])?;
    }

    let settings_json = serde_json::to_string(&bundle.settings)?;
    tx.execute(
        "INSERT INTO settings (key, value) VALUES ('app_settings', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![settings_json],
    )?;

    for (idx, m) in bundle.macros.into_iter().enumerate() {
        let trigger = m.trigger.trim().to_string();
        if let Err(reason) = validate_macro_fields(&trigger, &m.body, &m.group) {
            report.skipped += 1;
            push_note(&mut report.errors, format!("macro #{idx}: {reason}"));
            continue;
        }
        if !seen_triggers.insert(trigger.clone()) {
            report.skipped += 1;
            push_note(
                &mut report.errors,
                format!("macro #{idx}: duplicate trigger '{trigger}' skipped"),
            );
            continue;
        }

        let expand_on = expand_on_to_str(m.expand_on);
        let group = if m.group.trim().is_empty() {
            "All".to_string()
        } else {
            m.group.trim().to_string()
        };
        let existed: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM macros WHERE trigger = ?1)",
            rusqlite::params![trigger],
            |row| row.get(0),
        )?;

        let paste_mode_sql = m.paste_mode.map(crate::paste_mode_to_str);
        let use_count_sql = i64::try_from(m.use_count).unwrap_or(i64::MAX);
        tx.execute(
            "INSERT INTO macros (trigger, body, \"group\", expand_on, paste_mode, use_count, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(trigger) DO UPDATE SET
               body = excluded.body,
               \"group\" = excluded.\"group\",
               expand_on = excluded.expand_on,
               paste_mode = excluded.paste_mode,
               updated_at = excluded.updated_at",
            rusqlite::params![trigger, m.body, group, expand_on, paste_mode_sql, use_count_sql, now, now],
        )?;
        if existed {
            report.updated += 1;
        } else {
            report.imported += 1;
        }
    }

    for (idx, word) in bundle.words.into_iter().enumerate() {
        let norm = word.trim().to_lowercase();
        if norm.is_empty()
            || norm.chars().count() > MAX_WORD_LEN
            || norm.chars().any(char::is_control)
        {
            report.skipped += 1;
            push_note(
                &mut report.errors,
                format!("word #{idx}: invalid or oversized word skipped"),
            );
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

    for (idx, rule) in bundle.app_rules.into_iter().enumerate() {
        let app_id = rule.app_id.trim().to_lowercase();
        if app_id.is_empty()
            || app_id.chars().count() > MAX_APP_ID_LEN
            || app_id.chars().any(char::is_control)
        {
            report.skipped += 1;
            push_note(
                &mut report.errors,
                format!("app rule #{idx}: invalid or oversized app_id skipped"),
            );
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

    let mut seen_override_apps: HashSet<String> = HashSet::new();
    for (idx, ov) in bundle.app_overrides.into_iter().enumerate() {
        let app_id = replacer_engine::profiles::normalize_app_key(&ov.app_id);
        if app_id.is_empty()
            || app_id.chars().count() > MAX_APP_ID_LEN
            || app_id.chars().any(char::is_control)
        {
            return Err(StorageError::InvalidInput(format!(
                "app_override #{idx}: invalid or oversized app_id"
            )));
        }
        if !seen_override_apps.insert(app_id.clone()) {
            report.skipped += 1;
            push_note(
                &mut report.errors,
                format!("app_override #{idx}: duplicate app_id '{app_id}' skipped"),
            );
            continue;
        }

        let strength_sql = match ov.strength.as_deref() {
            None => None,
            Some(raw) => {
                let parsed = replacer_engine::profiles::Strength::parse_strict(raw).ok_or_else(
                    || {
                        StorageError::InvalidInput(format!(
                            "app_override #{idx}: invalid strength '{raw}' (expected conservative, balanced, bold, or null)"
                        ))
                    },
                )?;
                Some(parsed.as_str())
            }
        };

        if let Some(g) = ov.grammar {
            if g != 0 && g != 1 {
                return Err(StorageError::InvalidInput(format!(
                    "app_override #{idx}: invalid grammar flag {g} (expected 0, 1, or null)"
                )));
            }
        }
        if let Some(p) = ov.pill {
            if p != 0 && p != 1 {
                return Err(StorageError::InvalidInput(format!(
                    "app_override #{idx}: invalid pill flag {p} (expected 0, 1, or null)"
                )));
            }
        }

        let macro_groups_sql = match ov.macro_groups.as_ref() {
            Some(groups) => Some(serde_json::to_string(groups)?),
            None => None,
        };

        let existed: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM app_overrides WHERE app_id = ?1)",
            rusqlite::params![app_id],
            |row| row.get(0),
        )?;
        tx.execute(
            "INSERT INTO app_overrides (app_id, strength, macro_groups, grammar, pill)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(app_id) DO UPDATE SET
               strength = excluded.strength,
               macro_groups = excluded.macro_groups,
               grammar = excluded.grammar,
               pill = excluded.pill",
            rusqlite::params![app_id, strength_sql, macro_groups_sql, ov.grammar, ov.pill],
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
/// Validates file size, entry count, field lengths, control characters, and duplicate triggers.
pub fn import_espanso_yaml(
    storage: &mut Storage,
    yaml_str: &str,
) -> Result<ImportReport, StorageError> {
    if yaml_str.len() > MAX_IMPORT_BYTES {
        return Err(StorageError::InvalidInput(format!(
            "YAML file exceeds maximum allowed size of {} bytes",
            MAX_IMPORT_BYTES
        )));
    }
    if yaml_str.contains('\0') {
        return Err(StorageError::InvalidInput(
            "YAML file contains invalid NUL bytes".to_string(),
        ));
    }

    let doc: EspansoDocument = serde_yaml_ng::from_str(yaml_str)?;
    let entries = match doc {
        EspansoDocument::Wrapped { matches } => matches,
        EspansoDocument::Bare(list) => list,
    };

    if entries.len() > MAX_MACROS_PER_IMPORT {
        return Err(StorageError::InvalidInput(format!(
            "YAML contains {} entries (max {})",
            entries.len(),
            MAX_MACROS_PER_IMPORT
        )));
    }

    let mut report = ImportReport::default();
    let mut parsed_inputs = Vec::new();
    let mut seen_triggers: HashSet<String> = HashSet::new();

    for (idx, entry) in entries.into_iter().enumerate() {
        let Some(replace) = entry.replace else {
            report.skipped += 1;
            push_note(
                &mut report.errors,
                format!("entry #{idx}: skipped non-text match without `replace`"),
            );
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
            if let Err(reason) = validate_macro_fields(&trimmed, &normalized_body, "Imported") {
                report.skipped += 1;
                push_note(&mut report.errors, format!("entry #{idx}: {reason}"));
                continue;
            }
            if !seen_triggers.insert(trimmed.clone()) {
                report.skipped += 1;
                push_note(
                    &mut report.errors,
                    format!("entry #{idx}: duplicate trigger '{trimmed}' skipped"),
                );
                continue;
            }
            if parsed_inputs.len() >= MAX_MACROS_PER_IMPORT {
                return Err(StorageError::InvalidInput(format!(
                    "YAML expands to more than {} macros",
                    MAX_MACROS_PER_IMPORT
                )));
            }
            parsed_inputs.push(UpsertMacroInput {
                id: None,
                trigger: trimmed,
                body: normalized_body.clone(),
                group: "Imported".to_string(),
                expand_on,
                paste_mode: None,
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

fn validate_macro_fields(trigger: &str, body: &str, group: &str) -> Result<(), String> {
    if trigger.is_empty() {
        return Err("empty trigger skipped".to_string());
    }
    if trigger.chars().count() > MAX_TRIGGER_LEN {
        return Err(format!("trigger exceeds {MAX_TRIGGER_LEN} characters"));
    }
    if trigger.chars().any(char::is_control) {
        return Err("trigger contains control characters".to_string());
    }
    if body.chars().count() > MAX_BODY_LEN {
        return Err(format!("body exceeds {MAX_BODY_LEN} characters"));
    }
    if body.contains('\0') {
        return Err("body contains NUL byte".to_string());
    }
    if group.chars().count() > MAX_GROUP_LEN {
        return Err(format!("group exceeds {MAX_GROUP_LEN} characters"));
    }
    Ok(())
}

fn sanitize_imported_settings(settings: &mut AppSettings) {
    if !settings.caret_pill.opacity.is_finite() {
        settings.caret_pill.opacity = 0.94;
    } else {
        settings.caret_pill.opacity = settings.caret_pill.opacity.clamp(0.1, 1.0);
    }
    settings.suggestions.max_items = settings.suggestions.max_items.clamp(1, 9);
    settings.caret_pill.auto_hide_seconds = settings.caret_pill.auto_hide_seconds.min(60);
    settings.caret_pill.fade_ms = settings.caret_pill.fade_ms.min(2000);
    settings.caret_pill.vertical_offset = settings.caret_pill.vertical_offset.clamp(-200, 200);
    if settings.pause_shortcut.chars().count() > 64
        || settings.pause_shortcut.chars().any(char::is_control)
    {
        settings.pause_shortcut = AppSettings::default().pause_shortcut;
    }
}

fn push_note(notes: &mut Vec<String>, note: String) {
    if notes.len() < MAX_REPORT_NOTES {
        notes.push(note);
    }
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

/// Imports TextExpander snippets from either CSV (`abbreviation,expansion[,label]`)
/// or XML plist (`.textexpander` containing `<key>abbreviation</key>` / `<key>plainText</key>`).
pub fn import_textexpander(storage: &mut Storage, raw: &str) -> Result<ImportReport, StorageError> {
    if raw.len() > MAX_IMPORT_BYTES {
        return Err(StorageError::InvalidInput(format!(
            "TextExpander import exceeds maximum allowed size of {} bytes",
            MAX_IMPORT_BYTES
        )));
    }
    if raw.contains('\0') {
        return Err(StorageError::InvalidInput(
            "TextExpander import contains invalid NUL bytes".to_string(),
        ));
    }

    let trimmed = raw.trim_start();
    let pairs = if trimmed.starts_with("<?xml")
        || trimmed.starts_with("<plist")
        || trimmed.contains("<key>abbreviation</key>")
    {
        parse_textexpander_plist(trimmed)
    } else {
        parse_textexpander_csv(trimmed)
    };

    let mut report = ImportReport::default();
    let mut seen_triggers: HashSet<String> = HashSet::new();
    let mut parsed_inputs: Vec<UpsertMacroInput> = Vec::new();

    for (idx, (trigger_raw, body_raw)) in pairs.into_iter().enumerate() {
        let trigger = trigger_raw.trim().to_string();
        if let Err(reason) = validate_macro_fields(&trigger, &body_raw, "TextExpander") {
            report.skipped += 1;
            push_note(&mut report.errors, format!("entry #{idx}: {reason}"));
            continue;
        }
        if !seen_triggers.insert(trigger.to_lowercase()) {
            report.skipped += 1;
            push_note(
                &mut report.errors,
                format!("entry #{idx}: duplicate trigger '{trigger}' skipped"),
            );
            continue;
        }
        if parsed_inputs.len() >= MAX_MACROS_PER_IMPORT {
            return Err(StorageError::InvalidInput(format!(
                "TextExpander import exceeds {} macros",
                MAX_MACROS_PER_IMPORT
            )));
        }
        parsed_inputs.push(UpsertMacroInput {
            id: None,
            trigger,
            body: body_raw,
            group: "TextExpander".to_string(),
            expand_on: ExpandOn::Space,
            paste_mode: None,
        });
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
            "INSERT INTO macros (trigger, body, \"group\", expand_on, paste_mode, use_count, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'space', NULL, 0, ?4, ?5)
             ON CONFLICT(trigger) DO UPDATE SET
               body = excluded.body,
               \"group\" = excluded.\"group\",
               updated_at = excluded.updated_at",
            rusqlite::params![item.trigger, item.body, item.group, now, now],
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

fn parse_textexpander_csv(raw: &str) -> Vec<(String, String)> {
    let mut rows = Vec::new();
    for (line_idx, line) in raw.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let cols = split_csv_row(line);
        if cols.len() < 2 {
            continue;
        }
        let first_low = cols[0].trim().to_ascii_lowercase();
        let second_low = cols[1].trim().to_ascii_lowercase();
        if line_idx == 0
            && matches!(first_low.as_str(), "abbreviation" | "shortcut" | "trigger")
            && matches!(
                second_low.as_str(),
                "expansion" | "plain text" | "plaintext" | "replace" | "snippet"
            )
        {
            continue;
        }
        rows.push((cols[0].clone(), cols[1].clone()));
    }
    rows
}

fn split_csv_row(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '"' {
            if in_quotes && chars.peek() == Some(&'"') {
                current.push('"');
                let _ = chars.next();
            } else {
                in_quotes = !in_quotes;
            }
        } else if ch == ',' && !in_quotes {
            fields.push(std::mem::take(&mut current));
        } else {
            current.push(ch);
        }
    }
    fields.push(current);
    fields
}

fn parse_textexpander_plist(raw: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut cursor = raw;
    while let Some(abbr_pos) = cursor.find("<key>abbreviation</key>") {
        let after_abbr = &cursor[abbr_pos + "<key>abbreviation</key>".len()..];
        let Some(abbr_val) = extract_next_xml_string(after_abbr) else {
            cursor = after_abbr;
            continue;
        };
        let next_abbr_pos = after_abbr
            .find("<key>abbreviation</key>")
            .unwrap_or(after_abbr.len());
        let block = &after_abbr[..next_abbr_pos];
        if let Some(plain_pos) = block.find("<key>plainText</key>") {
            let after_plain = &block[plain_pos + "<key>plainText</key>".len()..];
            if let Some(body_val) = extract_next_xml_string(after_plain) {
                out.push((unescape_xml(&abbr_val), unescape_xml(&body_val)));
            }
        }
        cursor = &after_abbr[next_abbr_pos..];
    }
    out
}

fn extract_next_xml_string(slice: &str) -> Option<String> {
    let start_tag = "<string>";
    let end_tag = "</string>";
    let start = slice.find(start_tag)? + start_tag.len();
    let rest = &slice[start..];
    let end = rest.find(end_tag)?;
    Some(rest[..end].to_string())
}

fn unescape_xml(raw: &str) -> String {
    raw.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AppRuleRow, MacroRow};

    fn sample_bundle() -> BackupBundle {
        BackupBundle {
            format_version: 1,
            exported_at: 1_700_000_000,
            settings: AppSettings::default(),
            macros: vec![MacroRow {
                id: 1,
                trigger: ";sig".to_string(),
                body: "Best regards".to_string(),
                group: "Work".to_string(),
                expand_on: ExpandOn::Space,
                use_count: 3,
                paste_mode: None,
                created_at: 1_700_000_000,
                updated_at: 1_700_000_000,
            }],
            words: vec!["Replacer".to_string()],
            app_rules: vec![AppRuleRow {
                id: 1,
                app_id: "code.exe".to_string(),
                mode: replacer_engine::sink::AppRuleMode::SuggestOnly,
            }],
            app_overrides: Vec::new(),
        }
    }

    #[test]
    fn rejects_oversized_json_and_yaml() {
        let mut storage = Storage::open_in_memory().expect("in-memory db");
        let huge = "a".repeat(MAX_IMPORT_BYTES + 1);
        assert!(import_backup_json(&mut storage, &huge, false).is_err());
        assert!(import_espanso_yaml(&mut storage, &huge).is_err());
    }

    #[test]
    fn rejects_unsupported_backup_version() {
        let mut storage = Storage::open_in_memory().expect("in-memory db");
        let mut bundle = sample_bundle();
        bundle.format_version = 99;
        let json = serde_json::to_string(&bundle).expect("serialize");
        assert!(import_backup_json(&mut storage, &json, false).is_err());
    }

    #[test]
    fn malformed_json_does_not_wipe_existing_data() {
        let mut storage = Storage::open_in_memory().expect("in-memory db");
        let valid = serde_json::to_string(&sample_bundle()).expect("serialize");
        import_backup_json(&mut storage, &valid, false).expect("initial import");

        assert!(import_backup_json(&mut storage, "{not valid json", true).is_err());
        assert_eq!(storage.list_macros(None, None).expect("macros").len(), 1);
    }

    #[test]
    fn skips_duplicate_triggers_and_control_chars() {
        let mut storage = Storage::open_in_memory().expect("in-memory db");
        let mut bundle = sample_bundle();
        bundle.macros.push(MacroRow {
            id: 2,
            trigger: ";sig".to_string(),
            body: "Duplicate".to_string(),
            group: "Work".to_string(),
            expand_on: ExpandOn::Space,
            use_count: 0,
            paste_mode: None,
            created_at: 0,
            updated_at: 0,
        });
        bundle.macros.push(MacroRow {
            id: 3,
            trigger: ";bad\ntrig".to_string(),
            body: "Nope".to_string(),
            group: "Work".to_string(),
            expand_on: ExpandOn::Space,
            use_count: 0,
            paste_mode: None,
            created_at: 0,
            updated_at: 0,
        });
        let json = serde_json::to_string(&bundle).expect("serialize");
        let report = import_backup_json(&mut storage, &json, false).expect("import");
        assert_eq!(report.skipped, 2);
        assert!(report
            .errors
            .iter()
            .any(|e| e.contains("duplicate trigger")));
        assert!(report
            .errors
            .iter()
            .any(|e| e.contains("control characters")));
        let macros = storage.list_macros(None, None).expect("macros");
        assert_eq!(macros.len(), 1);
        assert_eq!(macros[0].body, "Best regards");
    }

    #[test]
    fn sanitizes_out_of_range_settings() {
        let mut storage = Storage::open_in_memory().expect("in-memory db");
        let mut bundle = sample_bundle();
        bundle.settings.caret_pill.opacity = 99.0;
        bundle.settings.suggestions.max_items = 250;
        bundle.settings.caret_pill.auto_hide_seconds = 9999;
        let json = serde_json::to_string(&bundle).expect("serialize");
        import_backup_json(&mut storage, &json, false).expect("import");
        let settings = storage.get_settings().expect("settings");
        assert!((settings.caret_pill.opacity - 1.0).abs() < f32::EPSILON);
        assert_eq!(settings.suggestions.max_items, 9);
        assert_eq!(settings.caret_pill.auto_hide_seconds, 60);
    }

    #[test]
    fn export_excludes_license_and_trial_anchor_secrets() {
        let storage = Storage::open_in_memory().expect("in-memory db");
        let exported = export_backup_json(&storage).expect("export");
        assert!(!exported.contains("license_key"));
        assert!(!exported.contains("trial_state"));
        assert!(!exported.contains("hmac"));
    }

    #[test]
    fn espanso_yaml_skips_duplicate_and_oversized_triggers() {
        let mut storage = Storage::open_in_memory().expect("in-memory db");
        let long_trigger = "x".repeat(MAX_TRIGGER_LEN + 5);
        let yaml = format!(
            "matches:\n  - trigger: \":hi\"\n    replace: \"hello\"\n  - trigger: \":hi\"\n    replace: \"dup\"\n  - trigger: \"{long_trigger}\"\n    replace: \"too long\"\n"
        );
        let report = import_espanso_yaml(&mut storage, &yaml).expect("yaml import");
        assert_eq!(report.imported, 1);
        assert_eq!(report.skipped, 2);
    }

    #[test]
    fn bad_app_override_strength_rolls_back_entire_transaction() {
        let mut storage = Storage::open_in_memory().expect("in-memory db");
        let initial = serde_json::to_string(&sample_bundle()).expect("serialize");
        import_backup_json(&mut storage, &initial, false).expect("initial import");

        let mut bad = sample_bundle();
        bad.macros[0].body = "Should be rolled back".to_string();
        bad.app_overrides.push(crate::models::BackupAppOverride {
            app_id: "code.exe".to_string(),
            strength: Some("turbo_invalid".to_string()),
            macro_groups: None,
            grammar: Some(1),
            pill: Some(0),
        });
        let bad_json = serde_json::to_string(&bad).expect("serialize bad");
        assert!(import_backup_json(&mut storage, &bad_json, true).is_err());

        // Entire transaction rolled back: original macro & empty overrides preserved.
        let macros = storage.list_macros(None, None).expect("macros");
        assert_eq!(macros.len(), 1);
        assert_eq!(macros[0].body, "Best regards");
        assert!(storage.list_app_overrides().expect("overrides").is_empty());
    }

    #[test]
    fn textexpander_csv_and_plist_import_with_dedup() {
        let mut storage = Storage::open_in_memory().expect("in-memory db");
        let csv = "abbreviation,expansion,label\n;addr,\"123 Main St, Suite 4\",Office\n;addr,dup,Dup\n;ty,Thank you!,Thanks\n";
        let report_csv = import_textexpander(&mut storage, csv).expect("csv import");
        assert_eq!(report_csv.imported, 2);
        assert_eq!(report_csv.skipped, 1);

        let plist = r#"<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>snippetsPlists</key><array>
  <dict><key>abbreviation</key><string>;xmlhi</string><key>plainText</key><string>Hello &amp; welcome</string></dict>
  <dict><key>abbreviation</key><string>;xmlhi</string><key>plainText</key><string>duplicate</string></dict>
</array></dict></plist>"#;
        let report_plist = import_textexpander(&mut storage, plist).expect("plist import");
        assert_eq!(report_plist.imported, 1);
        assert_eq!(report_plist.skipped, 1);
        let macros = storage.list_macros(None, None).expect("macros");
        assert!(macros
            .iter()
            .any(|m| m.trigger == ";xmlhi" && m.body == "Hello & welcome"));
    }
}
