use std::fs;
use std::path::PathBuf;

use replacer_engine::macros::ExpandOn;
use replacer_engine::sink::{AppRuleMode, FixKind};
use replacer_storage::{
    export_backup_json, import_backup_json, import_espanso_yaml, now_unix_secs, AppSettings,
    Storage, ThemePalette, UpsertMacroInput,
};

fn temp_db_path(name: &str) -> PathBuf {
    let mut dir = std::env::temp_dir();
    let pid = std::process::id();
    let ts = now_unix_secs();
    dir.push(format!("replacer_storage_test_{name}_{pid}_{ts}.db"));
    dir
}

#[test]
fn disk_migration_and_reopen_idempotency() {
    let db_path = temp_db_path("migrations");
    {
        let store = Storage::open(&db_path).expect("open first time");
        assert_eq!(store.schema_version(), 8);
    }
    {
        let store = Storage::open(&db_path).expect("reopen idempotent");
        assert_eq!(store.schema_version(), 8);
        assert!(store.list_macros(None, None).expect("macros").is_empty());
    }
    let _ = fs::remove_file(&db_path);
}

#[test]
fn macros_word_guard_and_app_rules_crud() {
    let store = Storage::open_in_memory().expect("open mem");

    let omw = store
        .upsert_macro(&UpsertMacroInput {
            id: None,
            trigger: "omw".to_string(),
            body: "on my way".to_string(),
            group: "Chat".to_string(),
            expand_on: ExpandOn::Space,
            paste_mode: None,
        })
        .expect("insert omw");
    let sig = store
        .upsert_macro(&UpsertMacroInput {
            id: None,
            trigger: "sig".to_string(),
            body: "Best,\nNips".to_string(),
            group: "Email".to_string(),
            expand_on: ExpandOn::Tab,
            paste_mode: None,
        })
        .expect("insert sig");

    store.increment_macro_use("omw").expect("inc");
    let chat = store
        .list_macros(Some("way"), Some("Chat"))
        .expect("filtered macros");
    assert_eq!(chat.len(), 1);
    assert_eq!(chat[0].id, omw.id);
    assert_eq!(chat[0].use_count, 1);

    let updated = store
        .upsert_macro(&UpsertMacroInput {
            id: Some(sig.id),
            trigger: "sig".to_string(),
            body: "Warm regards,\nNips".to_string(),
            group: "Email".to_string(),
            expand_on: ExpandOn::Tab,
            paste_mode: None,
        })
        .expect("update sig");
    assert_eq!(updated.body, "Warm regards,\nNips");

    assert!(store.delete_macro(sig.id).expect("delete sig"));
    assert_eq!(store.list_macros(None, None).expect("remaining").len(), 1);

    let guard = store.add_word_guard("Tokio").expect("add word guard");
    assert_eq!(guard.word, "tokio");
    assert_eq!(store.list_word_guard().expect("list").len(), 1);
    assert!(store.remove_word_guard(guard.id).expect("remove"));

    let rule = store
        .upsert_app_rule("Code.exe", AppRuleMode::SuggestOnly)
        .expect("upsert rule");
    assert_eq!(rule.app_id, "code.exe");
    assert_eq!(rule.mode, AppRuleMode::SuggestOnly);
    assert!(store.delete_app_rule(rule.id).expect("delete rule"));
}

#[test]
fn settings_privacy_fixes_overview_and_vacuum_clear() {
    let store = Storage::open_in_memory().expect("open mem");
    let mut settings = AppSettings {
        palette: ThemePalette::Midnight,
        store_typed_text: false,
        ..Default::default()
    };
    store.update_settings(&settings).expect("save settings");

    let loaded = store.get_settings().expect("load settings");
    assert_eq!(loaded.palette, ThemePalette::Midnight);
    assert!(!loaded.store_typed_text);

    // Privacy default off: `typed` is NOT stored in fixes table.
    let ts = now_unix_secs();
    let f1 = store
        .record_fix(ts, Some("teh"), "the", FixKind::Autocorrect)
        .expect("record fix 1");
    assert_eq!(f1.typed, None);

    // Enable `store_typed_text` -> `typed` IS persisted.
    settings.store_typed_text = true;
    store.update_settings(&settings).expect("update");
    let f2 = store
        .record_fix(ts, Some("omw"), "on my way", FixKind::Macro)
        .expect("record fix 2");
    assert_eq!(f2.typed.as_deref(), Some("omw"));

    let stats = store.get_overview_stats(ts).expect("overview stats");
    assert_eq!(stats.total_fixes, 2);
    assert_eq!(stats.today_fixes, 2);
    assert_eq!(stats.autocorrects, 1);
    assert_eq!(stats.macros_expanded, 1);
    assert!(stats.estimated_keystrokes_saved >= 7);

    store.clear_history().expect("clear history + VACUUM");
    let after = store.get_overview_stats(ts).expect("stats after clear");
    assert_eq!(after.total_fixes, 0);
    assert!(store.list_fixes(20, 0).expect("empty fixes").is_empty());
}

#[test]
fn learned_ngrams_and_json_espanso_import_export() {
    let mut store = Storage::open_in_memory().expect("open mem");
    store
        .record_accepted_ngram(Some("thank"), Some("you"), "very")
        .expect("ngram");
    let sug = store
        .load_suggestion_engine(true)
        .expect("load suggestions");
    assert!(sug
        .trigrams
        .contains_key(&("thank".to_string(), "you".to_string())));
    assert_eq!(
        store
            .get_suggestion_stats()
            .expect("stats")
            .learned_trigrams,
        1
    );

    let espanso = r#"
matches:
  - trigger: ":omw"
    replace: "on my way"
    word: true
  - triggers: [":greet", ":hi"]
    replace: "Hello $|$!"
  - trigger: ":img"
    image_path: "/tmp/ignored.png"
"#;
    let rep = import_espanso_yaml(&mut store, espanso).expect("espanso import");
    assert_eq!(rep.imported, 3);
    assert_eq!(rep.skipped, 1);

    let macros = store.list_macros(None, None).expect("macros");
    assert!(macros
        .iter()
        .any(|m| m.trigger == ":omw" && m.expand_on == ExpandOn::Space));
    assert!(macros.iter().any(|m| m.trigger == ":greet"
        && m.body == "Hello {{cursor}}!"
        && m.expand_on == ExpandOn::Instantly));

    let json = export_backup_json(&store).expect("export json");

    let mut target = Storage::open_in_memory().expect("target db");
    let imported = import_backup_json(&mut target, &json, true).expect("import json");
    assert_eq!(imported.imported, 3);
    assert_eq!(
        target.list_macros(None, None).expect("target macros").len(),
        3
    );
}

#[test]
fn trial_anchors_survive_db_deletion_and_forget_everything_and_stay_out_of_exports() {
    use replacer_storage::{FileAnchorStore, TrialAnchorStore};

    let pid = std::process::id();
    let nonce = now_unix_secs();
    let base_dir = std::env::temp_dir().join(format!("replacer_anchor_test_{pid}_{nonce}"));
    std::fs::create_dir_all(&base_dir).expect("create temp test dir");
    let db_path = base_dir.join("replacer.db");
    let anchor_a = base_dir.join("anchor_a.bin");
    let anchor_b = base_dir.join("anchor_b.bin");

    let t0 = 1_800_000_000_i64;
    let t10 = t0 + 10 * 86_400;
    {
        let stores: Vec<Box<dyn TrialAnchorStore>> = vec![
            Box::new(FileAnchorStore::new(anchor_a.clone())),
            Box::new(FileAnchorStore::new(anchor_b.clone())),
        ];
        let store = Storage::open_with_custom_stores(&db_path, stores).expect("open store");
        let st0 = store.get_license_status_at(t0).expect("day 0 trial");
        assert!(st0.trial_active);
        assert_eq!(st0.trial_days_remaining, 14);

        store
            .upsert_macro(&UpsertMacroInput {
                id: None,
                trigger: "sig".to_string(),
                body: "Best regards".to_string(),
                group: "Work".to_string(),
                expand_on: ExpandOn::Space,
                paste_mode: None,
            })
            .expect("insert macro");

        let st10 = store.get_license_status_at(t10).expect("day 10 trial");
        assert!(st10.trial_active);
        assert_eq!(st10.trial_days_remaining, 4);

        let exported = export_backup_json(&store).expect("export json works in trial");
        assert!(exported.contains("Best regards"));
        assert!(!exported.contains("hmac"));
        assert!(!exported.contains("trial_state"));

        // Forget everything wipes user data but preserves trial anchors & DB trial state.
        store.forget_everything().expect("forget everything");
        assert!(store
            .list_macros(None, None)
            .expect("macros wiped")
            .is_empty());
        let after_forget = store.get_license_status_at(t10).expect("trial preserved");
        assert_eq!(after_forget.trial_days_remaining, 4);
    }

    // Delete SQLite DB entirely and open fresh DB at t10 - 1h: anchors preserve started_utc and last_seen_utc!
    let _ = std::fs::remove_file(&db_path);
    let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
    let _ = std::fs::remove_file(db_path.with_extension("db-shm"));
    {
        let stores: Vec<Box<dyn TrialAnchorStore>> = vec![
            Box::new(FileAnchorStore::new(anchor_a)),
            Box::new(FileAnchorStore::new(anchor_b)),
        ];
        let reopened =
            Storage::open_with_custom_stores(&db_path, stores).expect("reopen after db delete");
        let status = reopened
            .get_license_status_at(t10 - 3_600)
            .expect("recovered trial from anchors");
        assert!(status.trial_active);
        assert_eq!(status.trial_days_remaining, 4);

        // Even expired (Day 15), JSON export & forget_everything still succeed cleanly.
        let expired = reopened
            .get_license_status_at(t0 + 15 * 86_400)
            .expect("expired state");
        assert!(!expired.is_unlocked());
        assert!(expired.trial_expired);
        assert!(export_backup_json(&reopened).is_ok());
        assert!(reopened.forget_everything().is_ok());
    }

    let _ = std::fs::remove_dir_all(&base_dir);
}
