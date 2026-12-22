use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use chrono::Local;
#[cfg(any(windows, target_os = "macos"))]
use replacer_engine::macros::MacroDef;
use replacer_engine::macros::{
    extract_custom_fields, render_macro_template, should_use_clipboard_paste, ExpandOn,
    MacroRenderOutcome, PasteMode,
};
use replacer_engine::profiles::{Effective, ForegroundAppCache, Profiles};
use replacer_engine::sink::{AppRuleMode, FixKind};
use replacer_storage::{
    export_backup_json, import_backup_json, import_espanso_yaml, import_textexpander,
    now_unix_secs, AppOverrideRow, AppRuleRow, AppSettings, DiagnosticsInfo, FixRow, ImportReport,
    LicenseStatus, MacroRow, OverviewStats, Storage, SuggestionStats, ThemePalette,
    UpsertMacroInput, WordGuardRow,
};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};

#[cfg(target_os = "macos")]
use replacer_platform_mac::permissions::{
    check_permissions as check_mac_permissions, open_privacy_pane as open_mac_pane,
    MacPermissionsStatus,
};
#[cfg(target_os = "macos")]
use replacer_platform_mac::{MacEngineControl, MacEngineRuntime};
#[cfg(windows)]
use replacer_platform_win::{EngineControl, WinEngineRuntime};

#[cfg(not(target_os = "macos"))]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MacPermissionsStatus {
    pub accessibility: bool,
    pub input_monitoring: bool,
    pub all_granted: bool,
    pub explanation: String,
}

pub struct AppState {
    pub storage: Arc<Mutex<Storage>>,
    pub profiles: Arc<Profiles>,
    pub foreground_cache: Arc<ForegroundAppCache>,
    pub paused: Arc<AtomicBool>,
    pub db_path: PathBuf,
    pub log_dir: PathBuf,
    pub last_keystroke_ms: Arc<std::sync::atomic::AtomicU64>,
    pub expiry_notified: Arc<AtomicBool>,
    pub entitlement_scheduler: crate::entitlement::EntitlementScheduler,
    #[cfg(windows)]
    pub win_runtime: Mutex<Option<WinEngineRuntime>>,
    #[cfg(target_os = "macos")]
    pub mac_runtime: Mutex<Option<MacEngineRuntime>>,
}

impl AppState {
    #[cfg(windows)]
    pub(crate) fn push_control(&self, cmd: EngineControl) {
        if let Ok(guard) = self.win_runtime.lock() {
            if let Some(ref rt) = *guard {
                if let Err(err) = rt.send_control(cmd) {
                    tracing::warn!("failed to push live engine control update: {err}");
                }
            }
        }
    }

    pub(crate) fn sync_entitlement_runtime(&self, app: &tauri::AppHandle, status: &LicenseStatus) {
        if !status.is_unlocked() {
            self.paused.store(true, Ordering::Release);
            let _ = app.emit("replacer://pause-changed", true);
            crate::unload_runtime_hooks(self);
            crate::overlay::destroy_pill_window(app);
            crate::tray::refresh_tray_menu(app);

            if !status.tampered && !self.expiry_notified.swap(true, Ordering::AcqRel) {
                schedule_trial_ended_notification(app.clone(), Arc::clone(&self.last_keystroke_ms));
            }
            return;
        }

        self.expiry_notified.store(false, Ordering::Release);
        crate::overlay::recreate_pill_window(app);
        crate::ensure_runtime_hooks_started(app, self);

        let user_paused = self
            .storage
            .lock()
            .ok()
            .and_then(|s| s.get_settings().ok())
            .map(|s| s.paused)
            .unwrap_or(false);
        sync_effective_pause(app, self, user_paused, true);
    }

    #[cfg(target_os = "macos")]
    pub(crate) fn push_mac_control(&self, cmd: MacEngineControl) {
        if let Ok(guard) = self.mac_runtime.lock() {
            if let Some(ref rt) = *guard {
                if let Err(err) = rt.send_control(cmd) {
                    tracing::warn!("failed to push macOS live engine control update: {err}");
                }
            }
        }
    }

    fn sync_macros_from_db(&self, storage: &Storage) {
        #[cfg(any(windows, target_os = "macos"))]
        {
            if let Ok(rows) = storage.list_macros(None, None) {
                let defs: Vec<MacroDef> = rows.iter().map(MacroDef::from).collect();
                #[cfg(windows)]
                self.push_control(EngineControl::ReplaceMacros(defs.clone()));
                #[cfg(target_os = "macos")]
                self.push_mac_control(MacEngineControl::ReplaceMacros(defs));
            }
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        {
            let _ = storage;
        }
    }

    fn sync_word_guard_from_db(&self, storage: &Storage) {
        #[cfg(any(windows, target_os = "macos"))]
        {
            if let Ok(rows) = storage.list_word_guard() {
                let words: Vec<String> = rows.into_iter().map(|r| r.word).collect();
                #[cfg(windows)]
                self.push_control(EngineControl::ReplaceWordGuard(words.clone()));
                #[cfg(target_os = "macos")]
                self.push_mac_control(MacEngineControl::ReplaceWordGuard(words));
            }
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        {
            let _ = storage;
        }
    }

    fn sync_app_rules_from_db(&self, storage: &Storage) {
        #[cfg(any(windows, target_os = "macos"))]
        {
            if let Ok(rows) = storage.list_app_rules() {
                let map: HashMap<String, AppRuleMode> =
                    rows.into_iter().map(|r| (r.app_id, r.mode)).collect();
                #[cfg(windows)]
                self.push_control(EngineControl::ReplaceAppRules(map.clone()));
                #[cfg(target_os = "macos")]
                self.push_mac_control(MacEngineControl::ReplaceAppRules(map));
            }
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        {
            let _ = storage;
        }
    }

    /// Rebuilds the immutable profile snapshot from committed SQLite state and publishes it
    /// lock-free via `ArcSwap::store`.
    pub(crate) fn publish_profiles_snapshot(&self, storage: &Storage) {
        match storage.build_profiles_snapshot() {
            Ok(snapshot) => self.profiles.publish(snapshot),
            Err(err) => tracing::warn!("failed to rebuild profiles snapshot: {err}"),
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct MacroPreviewResult {
    pub rendered: String,
    pub needs_prompt: bool,
    pub fields: Vec<String>,
    pub caret_left_chars: usize,
    pub uses_clipboard_paste: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DiagnosticsSnapshot {
    pub storage: DiagnosticsInfo,
    pub log_dir: String,
    pub paused: bool,
    pub os: &'static str,
}

fn lock_storage<'a>(
    state: &'a State<'_, AppState>,
) -> Result<std::sync::MutexGuard<'a, Storage>, String> {
    state
        .storage
        .lock()
        .map_err(|_| "storage lock poisoned".to_string())
}

#[tauri::command]
pub fn get_overview_stats(state: State<'_, AppState>) -> Result<OverviewStats, String> {
    let storage = lock_storage(&state)?;
    storage
        .get_overview_stats(now_unix_secs())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let storage = lock_storage(&state)?;
    storage.get_settings().map_err(|e| e.to_string())
}

const TRIAL_ENDED_MSG: &str = "Your 14-day free trial has ended. Activate Pro ($10/yr or $25 lifetime) in Preferences -> Offline license to continue.";

fn sync_effective_pause(
    app: &tauri::AppHandle,
    state: &AppState,
    user_paused: bool,
    unlocked: bool,
) {
    let effective = user_paused || !unlocked;
    state.paused.store(effective, Ordering::Release);
    #[cfg(windows)]
    state.push_control(EngineControl::SetPaused(effective));
    #[cfg(target_os = "macos")]
    state.push_mac_control(MacEngineControl::SetPaused(effective));
    let _ = app.emit("replacer://pause-changed", effective);
    crate::tray::refresh_tray_menu(app);
}

fn now_unix_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn schedule_trial_ended_notification(
    app: tauri::AppHandle,
    last_keystroke_ms: Arc<std::sync::atomic::AtomicU64>,
) {
    let _ = std::thread::Builder::new()
        .name("replacer-expiry-toast".to_string())
        .spawn(move || {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(60);
            loop {
                let last_ms = last_keystroke_ms.load(Ordering::Acquire);
                let idle_ms = now_unix_ms().saturating_sub(last_ms);
                if last_ms == 0 || idle_ms >= 2000 || std::time::Instant::now() >= deadline {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(250));
            }
            let still_locked = {
                use tauri::Manager;
                let state = app.state::<AppState>();
                state
                    .storage
                    .lock()
                    .ok()
                    .and_then(|s| s.get_license_status().ok())
                    .map(|l| !l.is_unlocked() && !l.tampered)
                    .unwrap_or(false)
            };
            if still_locked {
                let msg = "Your trial has ended. Your data is safe.";
                let _ = app.emit("replacer://trial-ended-toast", msg);
                #[cfg(target_os = "macos")]
                {
                    let _ = std::process::Command::new("osascript")
                        .args([
                            "-e",
                            "display notification \"Your data is safe.\" with title \"Your trial has ended.\"",
                        ])
                        .spawn();
                }
            }
        });
}

#[tauri::command]
pub fn update_settings(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let unlocked = {
        let storage = lock_storage(&state)?;
        let license = storage.get_license_status().map_err(|e| e.to_string())?;
        let unlocked = license.is_unlocked();
        if settings.palette != ThemePalette::Emerald && !unlocked {
            return Err(TRIAL_ENDED_MSG.to_string());
        }
        storage
            .update_settings(&settings)
            .map_err(|e| e.to_string())?;
        state.publish_profiles_snapshot(&storage);
        unlocked
    };
    crate::autostart::sync_launch_at_login(settings.launch_at_login)?;
    let effective_paused = settings.paused || !unlocked;
    state.paused.store(effective_paused, Ordering::Release);
    #[cfg(windows)]
    {
        state.push_control(EngineControl::SetPaused(effective_paused));
        state.push_control(EngineControl::UpdateConfig(settings.engine.clone()));
    }
    #[cfg(target_os = "macos")]
    {
        state.push_mac_control(MacEngineControl::SetPaused(effective_paused));
        state.push_mac_control(MacEngineControl::UpdateConfig(settings.engine.clone()));
    }
    let _ = app.emit("replacer://settings-changed", &settings);
    let _ = app.emit("replacer://pause-changed", effective_paused);
    crate::tray::refresh_tray_menu(&app);
    Ok(settings)
}

#[tauri::command]
pub fn get_paused(state: State<'_, AppState>) -> bool {
    state.paused.load(Ordering::Acquire)
}

#[tauri::command]
pub fn toggle_paused(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<bool, String> {
    let next = !state.paused.load(Ordering::Acquire);
    {
        let storage = lock_storage(&state)?;
        let unlocked = storage
            .get_license_status()
            .map(|l| l.is_unlocked())
            .unwrap_or(false);
        if !next && !unlocked {
            sync_effective_pause(&app, &state, true, false);
            return Err(TRIAL_ENDED_MSG.to_string());
        }
        let mut settings = storage.get_settings().map_err(|e| e.to_string())?;
        settings.paused = next;
        storage
            .update_settings(&settings)
            .map_err(|e| e.to_string())?;
    }
    state.paused.store(next, Ordering::Release);
    #[cfg(windows)]
    state.push_control(EngineControl::SetPaused(next));
    #[cfg(target_os = "macos")]
    state.push_mac_control(MacEngineControl::SetPaused(next));
    let _ = app.emit("replacer://pause-changed", next);
    crate::overlay::show_pause_hud_window(&app);
    crate::tray::refresh_tray_menu(&app);
    Ok(next)
}

#[tauri::command]
pub fn complete_macro_prompt(
    state: State<'_, AppState>,
    prompt_id: u64,
    values: HashMap<String, String>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        state.push_control(EngineControl::CompletePrompt { prompt_id, values });
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        state.push_mac_control(MacEngineControl::CompletePrompt { prompt_id, values });
        Ok(())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (&state, prompt_id, values);
        Ok(())
    }
}

#[tauri::command]
pub fn get_suggestion_stats(state: State<'_, AppState>) -> Result<SuggestionStats, String> {
    let storage = lock_storage(&state)?;
    storage.get_suggestion_stats().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_learned_suggestions(state: State<'_, AppState>) -> Result<(), String> {
    let storage = lock_storage(&state)?;
    storage
        .clear_learned_suggestions()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_macros(
    state: State<'_, AppState>,
    search: Option<String>,
    group: Option<String>,
) -> Result<Vec<MacroRow>, String> {
    let storage = lock_storage(&state)?;
    storage
        .list_macros(search.as_deref(), group.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_macro(
    state: State<'_, AppState>,
    input: UpsertMacroInput,
) -> Result<MacroRow, String> {
    let storage = lock_storage(&state)?;
    let license = storage.get_license_status().map_err(|e| e.to_string())?;
    if !license.is_unlocked() {
        return Err(TRIAL_ENDED_MSG.to_string());
    }
    let row = storage.upsert_macro(&input).map_err(|e| e.to_string())?;
    state.sync_macros_from_db(&storage);
    Ok(row)
}

#[tauri::command]
pub fn delete_macro(state: State<'_, AppState>, id: i64) -> Result<bool, String> {
    let storage = lock_storage(&state)?;
    let deleted = storage.delete_macro(id).map_err(|e| e.to_string())?;
    state.sync_macros_from_db(&storage);
    Ok(deleted)
}

#[tauri::command]
pub fn increment_macro_use(state: State<'_, AppState>, trigger: String) -> Result<(), String> {
    let storage = lock_storage(&state)?;
    storage
        .increment_macro_use(&trigger)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn preview_macro(
    state: State<'_, AppState>,
    typed_trigger: String,
    body: String,
    expand_on: ExpandOn,
    paste_mode: Option<PasteMode>,
    clipboard: Option<String>,
    prompt_values: Option<HashMap<String, String>>,
) -> MacroPreviewResult {
    let global_paste_mode = state
        .storage
        .lock()
        .ok()
        .and_then(|s| s.get_settings().ok())
        .map(|s| s.engine.paste_mode)
        .unwrap_or(PasteMode::Auto);
    let effective_paste_mode = paste_mode.unwrap_or(global_paste_mode);
    let now_local = Local::now().naive_local();
    let trailing = match expand_on {
        ExpandOn::Space => Some(' '),
        ExpandOn::Tab | ExpandOn::Instantly => None,
    };
    let fields = extract_custom_fields(&body);
    match render_macro_template(
        &typed_trigger,
        &body,
        now_local,
        clipboard.as_deref(),
        prompt_values.as_ref(),
        trailing,
    ) {
        MacroRenderOutcome::NeedsPrompt { fields: pending } => MacroPreviewResult {
            rendered: String::new(),
            needs_prompt: true,
            fields: pending,
            caret_left_chars: 0,
            uses_clipboard_paste: false,
        },
        MacroRenderOutcome::Ready(r) => {
            let uses_clipboard_paste = should_use_clipboard_paste(&r.text, effective_paste_mode);
            MacroPreviewResult {
                rendered: r.text,
                needs_prompt: false,
                fields,
                caret_left_chars: r.caret_left_chars,
                uses_clipboard_paste,
            }
        }
    }
}

#[tauri::command]
pub fn list_word_guard(state: State<'_, AppState>) -> Result<Vec<WordGuardRow>, String> {
    let storage = lock_storage(&state)?;
    storage.list_word_guard().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_word_guard(state: State<'_, AppState>, word: String) -> Result<WordGuardRow, String> {
    let storage = lock_storage(&state)?;
    let row = storage.add_word_guard(&word).map_err(|e| e.to_string())?;
    state.sync_word_guard_from_db(&storage);
    Ok(row)
}

#[tauri::command]
pub fn remove_word_guard(state: State<'_, AppState>, id: i64) -> Result<bool, String> {
    let storage = lock_storage(&state)?;
    let removed = storage.remove_word_guard(id).map_err(|e| e.to_string())?;
    state.sync_word_guard_from_db(&storage);
    Ok(removed)
}

#[tauri::command]
pub fn list_app_rules(state: State<'_, AppState>) -> Result<Vec<AppRuleRow>, String> {
    let storage = lock_storage(&state)?;
    storage.list_app_rules().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_app_rule(
    state: State<'_, AppState>,
    app_id: String,
    mode: AppRuleMode,
) -> Result<AppRuleRow, String> {
    let storage = lock_storage(&state)?;
    let license = storage.get_license_status().map_err(|e| e.to_string())?;
    if !license.is_unlocked() {
        return Err(TRIAL_ENDED_MSG.to_string());
    }
    let row = storage
        .upsert_app_rule(&app_id, mode)
        .map_err(|e| e.to_string())?;
    state.sync_app_rules_from_db(&storage);
    Ok(row)
}

#[tauri::command]
pub fn delete_app_rule(state: State<'_, AppState>, id: i64) -> Result<bool, String> {
    let storage = lock_storage(&state)?;
    let deleted = storage.delete_app_rule(id).map_err(|e| e.to_string())?;
    state.sync_app_rules_from_db(&storage);
    Ok(deleted)
}

#[tauri::command]
pub fn list_app_overrides(state: State<'_, AppState>) -> Result<Vec<AppOverrideRow>, String> {
    let storage = lock_storage(&state)?;
    storage.list_app_overrides().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_app_override(
    state: State<'_, AppState>,
    input: AppOverrideRow,
) -> Result<AppOverrideRow, String> {
    let storage = lock_storage(&state)?;
    let license = storage.get_license_status().map_err(|e| e.to_string())?;
    if !license.is_unlocked() {
        return Err(TRIAL_ENDED_MSG.to_string());
    }
    let row = storage
        .upsert_app_override(&input)
        .map_err(|e| e.to_string())?;
    state.publish_profiles_snapshot(&storage);
    Ok(row)
}

#[tauri::command]
pub fn delete_app_override(state: State<'_, AppState>, app_id: String) -> Result<bool, String> {
    let storage = lock_storage(&state)?;
    let deleted = storage
        .delete_app_override(&app_id)
        .map_err(|e| e.to_string())?;
    state.publish_profiles_snapshot(&storage);
    Ok(deleted)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunningAppDto {
    pub app_id: String,
    pub display_name: String,
    pub is_active: bool,
}

#[tauri::command]
pub fn get_active_app(state: State<'_, AppState>) -> Option<String> {
    if let Some(cached) = state.foreground_cache.load().as_deref() {
        return Some(cached.key.clone());
    }
    #[cfg(windows)]
    {
        use replacer_platform_win::foreground::{ForegroundDetector, WinForegroundDetector};
        WinForegroundDetector
            .current_foreground_app()
            .map(|(k, _)| k)
    }
    #[cfg(target_os = "macos")]
    {
        use replacer_platform_mac::foreground::{ForegroundDetector, MacForegroundDetector};
        MacForegroundDetector
            .current_foreground_app()
            .map(|(k, _)| k)
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        None
    }
}

#[tauri::command]
pub fn list_running_apps() -> Vec<RunningAppDto> {
    #[cfg(windows)]
    {
        replacer_platform_win::foreground::list_running_apps()
            .into_iter()
            .map(|a| RunningAppDto {
                app_id: a.app_id,
                display_name: a.display_name,
                is_active: a.is_active,
            })
            .collect()
    }
    #[cfg(target_os = "macos")]
    {
        replacer_platform_mac::foreground::list_running_apps()
            .into_iter()
            .map(|a| RunningAppDto {
                app_id: a.app_id,
                display_name: a.display_name,
                is_active: a.is_active,
            })
            .collect()
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        Vec::new()
    }
}

#[tauri::command]
pub fn explain_app_override(state: State<'_, AppState>, app_id: Option<String>) -> Effective {
    let snapshot = state.profiles.load();
    match app_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(explicit) => snapshot.resolve(Some(explicit), false),
        None => {
            let cached = state.foreground_cache.load();
            match cached.as_deref() {
                Some(id) => snapshot.resolve(Some(&id.key), id.used_process_name_fallback),
                None => snapshot.resolve(None, false),
            }
        }
    }
}

#[tauri::command]
pub fn list_fixes(
    state: State<'_, AppState>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<Vec<FixRow>, String> {
    let storage = lock_storage(&state)?;
    storage
        .list_fixes(limit.unwrap_or(50), offset.unwrap_or(0))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn record_fix_entry(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    typed: Option<String>,
    result: String,
    kind: FixKind,
) -> Result<FixRow, String> {
    let row = {
        let storage = lock_storage(&state)?;
        storage
            .record_fix(now_unix_secs(), typed.as_deref(), &result, kind)
            .map_err(|e| e.to_string())?
    };
    crate::tray::refresh_tray_menu(&app);
    Ok(row)
}

#[tauri::command]
pub fn delete_fix(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: i64,
) -> Result<bool, String> {
    let removed = {
        let storage = lock_storage(&state)?;
        storage.delete_fix(id).map_err(|e| e.to_string())?
    };
    crate::tray::refresh_tray_menu(&app);
    Ok(removed)
}

#[tauri::command]
pub fn clear_history(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    {
        let storage = lock_storage(&state)?;
        storage.clear_history().map_err(|e| e.to_string())?;
    }
    crate::tray::refresh_tray_menu(&app);
    Ok(())
}

#[tauri::command]
pub fn get_diagnostics_info(state: State<'_, AppState>) -> Result<DiagnosticsSnapshot, String> {
    let storage = lock_storage(&state)?;
    let info = storage.get_diagnostics_info().map_err(|e| e.to_string())?;
    Ok(DiagnosticsSnapshot {
        storage: info,
        log_dir: state.log_dir.to_string_lossy().into_owned(),
        paused: state.paused.load(Ordering::Acquire),
        os: std::env::consts::OS,
    })
}

#[tauri::command]
pub fn export_backup_json_cmd(state: State<'_, AppState>) -> Result<String, String> {
    let storage = lock_storage(&state)?;
    export_backup_json(&storage).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_backup_json_cmd(
    state: State<'_, AppState>,
    json_str: String,
    replace_existing: bool,
) -> Result<ImportReport, String> {
    let mut storage = lock_storage(&state)?;
    let report =
        import_backup_json(&mut storage, &json_str, replace_existing).map_err(|e| e.to_string())?;
    state.sync_macros_from_db(&storage);
    state.sync_word_guard_from_db(&storage);
    state.sync_app_rules_from_db(&storage);
    state.publish_profiles_snapshot(&storage);
    Ok(report)
}

#[tauri::command]
pub fn import_espanso_yaml_cmd(
    state: State<'_, AppState>,
    yaml_str: String,
) -> Result<ImportReport, String> {
    let mut storage = lock_storage(&state)?;
    let license = storage.get_license_status().map_err(|e| e.to_string())?;
    if !license.active {
        return Err(
            "Espanso YAML import is included with Replacer Pro ($10/yr or $25 lifetime). Activate your key in Preferences."
                .to_string(),
        );
    }
    let report = import_espanso_yaml(&mut storage, &yaml_str).map_err(|e| e.to_string())?;
    state.sync_macros_from_db(&storage);
    Ok(report)
}

#[tauri::command]
pub fn import_textexpander_cmd(
    state: State<'_, AppState>,
    raw: String,
) -> Result<ImportReport, String> {
    let mut storage = lock_storage(&state)?;
    let report = import_textexpander(&mut storage, &raw).map_err(|e| e.to_string())?;
    state.sync_macros_from_db(&storage);
    Ok(report)
}

#[tauri::command]
pub fn get_mac_permissions(prompt: Option<bool>) -> MacPermissionsStatus {
    #[cfg(target_os = "macos")]
    {
        check_mac_permissions(prompt.unwrap_or(false))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = prompt;
        MacPermissionsStatus {
            accessibility: true,
            input_monitoring: true,
            all_granted: true,
            explanation: "macOS privacy permissions are only required on macOS.".to_string(),
        }
    }
}

#[tauri::command]
pub fn open_mac_privacy_pane(pane: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        open_mac_pane(&pane).map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = pane;
        Ok(())
    }
}

#[tauri::command]
pub fn start_mac_runtime_after_onboarding(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        let mut guard = state
            .mac_runtime
            .lock()
            .map_err(|_| "mac runtime lock poisoned".to_string())?;
        if guard.is_some() {
            return Ok(true);
        }
        if !check_mac_permissions(false).all_granted {
            return Ok(false);
        }
        let unlocked = state
            .storage
            .lock()
            .ok()
            .and_then(|s| s.get_license_status().ok())
            .map(|l| l.is_unlocked())
            .unwrap_or(false);
        if !unlocked {
            return Ok(false);
        }
        let runtime = crate::start_macos_engine(
            &app,
            &state.storage,
            &state.paused,
            &state.last_keystroke_ms,
        );
        let started = runtime.is_some();
        *guard = runtime;
        Ok(started)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (&app, &state);
        Ok(true)
    }
}

#[tauri::command]
pub fn get_license_status(state: State<'_, AppState>) -> Result<LicenseStatus, String> {
    let storage = lock_storage(&state)?;
    storage.get_license_status().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn activate_license(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    key: String,
) -> Result<LicenseStatus, String> {
    let status = {
        let storage = lock_storage(&state)?;
        storage.activate_license(&key).map_err(|e| e.to_string())?
    };
    state.sync_entitlement_runtime(&app, &status);
    let _ = app.emit("entitlement_changed", &status);
    state
        .entitlement_scheduler
        .trigger_now(crate::entitlement::ReevalTrigger::Manual);
    Ok(status)
}

#[tauri::command]
pub fn deactivate_license(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<LicenseStatus, String> {
    let status = {
        let storage = lock_storage(&state)?;
        storage.deactivate_license().map_err(|e| e.to_string())?;
        storage.get_license_status().map_err(|e| e.to_string())?
    };
    state.sync_entitlement_runtime(&app, &status);
    let _ = app.emit("entitlement_changed", &status);
    state
        .entitlement_scheduler
        .trigger_now(crate::entitlement::ReevalTrigger::Manual);
    Ok(status)
}

#[tauri::command]
pub fn forget_everything(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let storage = lock_storage(&state)?;
    storage.forget_everything().map_err(|e| e.to_string())?;
    state.sync_macros_from_db(&storage);
    state.sync_word_guard_from_db(&storage);
    state.sync_app_rules_from_db(&storage);
    let _ = app.emit("replacer://fix", serde_json::json!({ "cleared": true }));
    crate::tray::refresh_tray_menu(&app);
    Ok(())
}

const RELEASES_URL: &str = "https://replacer.space/#pricing";
const PORTAL_URL: &str = "https://replacer.space/#portal";

fn open_browser_url(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_updates_page() -> Result<String, String> {
    let url = format!(
        "{RELEASES_URL}?current={}&build={}",
        env!("CARGO_PKG_VERSION"),
        replacer_storage::BUILD_DATE
    );
    open_browser_url(&url)?;
    Ok(url)
}

#[tauri::command]
pub fn open_portal_page() -> Result<String, String> {
    open_browser_url(PORTAL_URL)?;
    Ok(PORTAL_URL.to_string())
}
