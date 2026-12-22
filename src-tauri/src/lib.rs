#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

pub mod ai_rewrite;
pub mod autostart;
pub mod commands;
pub mod deeplink;
pub mod entitlement;
pub mod overlay;
pub mod tray;
pub mod voice;

use anyhow::Context;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
#[cfg(any(windows, target_os = "macos"))]
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
#[cfg(any(windows, target_os = "macos"))]
use tauri::Emitter;
use tauri::{Manager, WindowEvent};
use tracing::{info, warn};
use tracing_subscriber::EnvFilter;

use commands::AppState;
#[cfg(any(windows, target_os = "macos"))]
use replacer_engine::macros::MacroDef;
#[cfg(any(windows, target_os = "macos"))]
use replacer_engine::sink::{AppRuleMode, FixKind, FixRecord, PendingPrompt, SuggestionItem};
#[cfg(any(windows, target_os = "macos"))]
use replacer_engine::Engine;
#[cfg(any(windows, target_os = "macos"))]
use replacer_storage::now_unix_secs;
use replacer_storage::Storage;

#[cfg(target_os = "macos")]
use replacer_platform_mac::{
    ax::CaretRect as MacCaretRect, events::TapDisabledReason, MacEngineRuntime, MacRuntimeObserver,
};
#[cfg(windows)]
use replacer_platform_win::{uia::CaretRect, RuntimeObserver, WinEngineRuntime};

#[tauri::command]
fn phase0_runtime_info() -> serde_json::Value {
    #[cfg(windows)]
    let platform = replacer_platform_win::platform_name();
    #[cfg(target_os = "macos")]
    let platform = replacer_platform_mac::platform_name();
    #[cfg(not(any(windows, target_os = "macos")))]
    let platform = std::env::consts::OS;

    serde_json::json!({
        "app": "Replacer",
        "version": env!("CARGO_PKG_VERSION"),
        "engine_version": replacer_engine::engine_version(),
        "storage_version": replacer_storage::storage_version(),
        "platform": platform,
        "os": std::env::consts::OS,
        "on_device_processing": true,
        "optional_speech_model_download": true,
    })
}

fn init_logging(
    app: &tauri::App,
) -> anyhow::Result<(tracing_appender::non_blocking::WorkerGuard, PathBuf)> {
    let log_dir = app
        .path()
        .app_log_dir()
        .context("failed to resolve OS log directory")?;
    std::fs::create_dir_all(&log_dir)
        .with_context(|| format!("failed to create log directory {}", log_dir.display()))?;
    let file_appender = tracing_appender::rolling::daily(&log_dir, "replacer.log");
    let (non_blocking, guard) = tracing_appender::non_blocking(file_appender);

    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let _ = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(non_blocking)
        .with_ansi(false)
        .try_init();

    Ok((guard, log_dir))
}

fn apply_window_effects(window: &tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        if let Err(err) = window_vibrancy::apply_mica(window, Some(true)) {
            warn!("Mica backdrop unavailable, falling back to CSS translucency: {err}");
        }
    }
    #[cfg(target_os = "macos")]
    {
        use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};
        if let Err(err) = apply_vibrancy(window, NSVisualEffectMaterial::HudWindow, None, None) {
            warn!("macOS vibrancy unavailable, falling back to CSS translucency: {err}");
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = window;
    }
}

#[cfg(any(windows, target_os = "macos"))]
struct TauriPlatformObserver {
    app_handle: tauri::AppHandle,
    storage: Arc<Mutex<Storage>>,
    paused: Arc<AtomicBool>,
    last_keystroke_ms: Arc<std::sync::atomic::AtomicU64>,
}

#[cfg(any(windows, target_os = "macos"))]
impl TauriPlatformObserver {
    fn emit_fix(&self, fix: FixRecord) {
        if let Ok(store) = self.storage.lock() {
            if let Err(err) =
                store.record_fix(now_unix_secs(), Some(&fix.typed), &fix.result, fix.kind)
            {
                warn!("failed to persist fix record: {err}");
            }
            if fix.kind == FixKind::Macro {
                let _ = store.increment_macro_use(&fix.typed);
            }
        }
        let _ = self.app_handle.emit("replacer://fix", &fix);
        tray::refresh_tray_menu(&self.app_handle);
    }

    fn emit_pause_changed(&self, paused: bool) {
        let mut effective_paused = paused;
        if let Ok(store) = self.storage.lock() {
            let unlocked = store
                .get_license_status()
                .map(|l| l.is_unlocked())
                .unwrap_or(false);
            if !paused && !unlocked {
                effective_paused = true;
            } else if let Ok(mut settings) = store.get_settings() {
                settings.paused = paused;
                let _ = store.update_settings(&settings);
            }
        }
        self.paused.store(effective_paused, Ordering::Release);
        let _ = self
            .app_handle
            .emit("replacer://pause-changed", effective_paused);
        overlay::show_pause_hud_window(&self.app_handle);
        tray::refresh_tray_menu(&self.app_handle);
    }

    fn emit_suggestions_coords(
        &self,
        items: &[SuggestionItem],
        caret: Option<(i32, i32, i32, i32)>,
    ) {
        if let Ok(store) = self.storage.lock() {
            if let Ok(settings) = store.get_settings() {
                overlay::update_pill_window(&self.app_handle, caret, !items.is_empty(), &settings);
            }
        }
        let payload = serde_json::json!({
            "items": items,
            "caret": caret.map(|(x, y, width, height)| serde_json::json!({
                "x": x, "y": y, "width": width, "height": height
            })),
        });
        let _ = self.app_handle.emit("replacer://suggestions", payload);
    }

    fn emit_word_guard_learned(&self, word: String) {
        if let Ok(store) = self.storage.lock() {
            if let Err(err) = store.add_word_guard(&word) {
                warn!("failed to save auto-learned Word Guard word `{word}`: {err}");
            }
        }
        let _ = self.app_handle.emit("replacer://word-guard-learned", word);
    }

    fn emit_prompt_requested(&self, prompt: PendingPrompt) {
        let _ = self.app_handle.emit("replacer://prompt-requested", &prompt);
    }
}

#[cfg(windows)]
impl RuntimeObserver for TauriPlatformObserver {
    fn on_fix(&self, fix: FixRecord) {
        self.emit_fix(fix);
    }
    fn on_pause_changed(&self, paused: bool) {
        self.emit_pause_changed(paused);
    }
    fn on_suggestions(&self, items: &[SuggestionItem], caret: Option<CaretRect>) {
        self.emit_suggestions_coords(items, caret.map(|c| (c.x, c.y, c.width, c.height)));
    }
    fn on_word_guard_learned(&self, word: String) {
        self.emit_word_guard_learned(word);
    }
    fn on_prompt_requested(&self, prompt: PendingPrompt) {
        self.emit_prompt_requested(prompt);
    }
    fn on_key_activity(&self, _timestamp_ms: u64) {
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
            .unwrap_or(0);
        self.last_keystroke_ms.store(now_ms, Ordering::Release);
    }
}

#[cfg(target_os = "macos")]
impl MacRuntimeObserver for TauriPlatformObserver {
    fn on_fix(&self, fix: FixRecord) {
        self.emit_fix(fix);
    }
    fn on_pause_changed(&self, paused: bool) {
        self.emit_pause_changed(paused);
    }
    fn on_suggestions(&self, items: &[SuggestionItem], caret: Option<MacCaretRect>) {
        self.emit_suggestions_coords(items, caret.map(|c| (c.x, c.y, c.width, c.height)));
    }
    fn on_word_guard_learned(&self, word: String) {
        self.emit_word_guard_learned(word);
    }
    fn on_prompt_requested(&self, prompt: PendingPrompt) {
        self.emit_prompt_requested(prompt);
    }
    fn on_tap_reenabled(&self, reason: TapDisabledReason) {
        let _ = self
            .app_handle
            .emit("replacer://mac-tap-reenabled", format!("{reason:?}"));
    }
    fn on_key_activity(&self, _timestamp_ms: u64) {
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
            .unwrap_or(0);
        self.last_keystroke_ms.store(now_ms, Ordering::Release);
    }
}

#[cfg(any(windows, target_os = "macos"))]
fn build_engine_from_storage(
    storage: &Storage,
) -> Option<(Engine, bool, HashMap<String, AppRuleMode>)> {
    let settings = storage.get_settings().unwrap_or_default();
    let macro_defs: Vec<MacroDef> = storage
        .list_macros(None, None)
        .unwrap_or_default()
        .iter()
        .map(MacroDef::from)
        .collect();
    let guard_words: Vec<String> = storage
        .list_word_guard()
        .unwrap_or_default()
        .into_iter()
        .map(|w| w.word)
        .collect();
    let app_rules: HashMap<String, AppRuleMode> = storage
        .list_app_rules()
        .unwrap_or_default()
        .into_iter()
        .map(|r| (r.app_id, r.mode))
        .collect();

    let mut engine = match Engine::new(settings.engine.clone(), macro_defs, guard_words) {
        Ok(e) => e,
        Err(err) => {
            warn!("failed to construct Engine: {err}");
            return None;
        }
    };
    if let Ok(sug) = storage.load_suggestion_engine(settings.engine.suggestions_enabled) {
        *engine.suggestions_mut() = sug;
    }
    let unlocked = storage
        .get_license_status()
        .map(|l| l.is_unlocked())
        .unwrap_or(false);
    Some((engine, settings.paused || !unlocked, app_rules))
}

#[cfg(windows)]
pub fn start_windows_engine(
    app_handle: &tauri::AppHandle,
    storage: &Arc<Mutex<Storage>>,
    paused: &Arc<AtomicBool>,
    last_keystroke_ms: &Arc<std::sync::atomic::AtomicU64>,
) -> Option<WinEngineRuntime> {
    let built = storage
        .lock()
        .ok()
        .and_then(|s| build_engine_from_storage(&s));
    let (engine, init_paused, app_rules) = built?;
    let observer = Arc::new(TauriPlatformObserver {
        app_handle: app_handle.clone(),
        storage: Arc::clone(storage),
        paused: Arc::clone(paused),
        last_keystroke_ms: Arc::clone(last_keystroke_ms),
    });
    match WinEngineRuntime::start(engine, init_paused, app_rules, observer) {
        Ok(rt) => Some(rt),
        Err(err) => {
            warn!("Windows keyboard hook failed to start cleanly: {err}");
            None
        }
    }
}

#[cfg(target_os = "macos")]
pub fn start_macos_engine(
    app_handle: &tauri::AppHandle,
    storage: &Arc<Mutex<Storage>>,
    paused: &Arc<AtomicBool>,
    last_keystroke_ms: &Arc<std::sync::atomic::AtomicU64>,
) -> Option<MacEngineRuntime> {
    let built = storage
        .lock()
        .ok()
        .and_then(|s| build_engine_from_storage(&s));
    let (engine, initial_paused, app_rules) = built?;
    let observer = Arc::new(TauriPlatformObserver {
        app_handle: app_handle.clone(),
        storage: Arc::clone(storage),
        paused: Arc::clone(paused),
        last_keystroke_ms: Arc::clone(last_keystroke_ms),
    });
    match MacEngineRuntime::start(engine, initial_paused, app_rules, observer) {
        Ok(rt) => Some(rt),
        Err(err) => {
            warn!("macOS CGEventTap failed to start cleanly: {err}");
            None
        }
    }
}

pub fn unload_runtime_hooks(state: &AppState) {
    #[cfg(windows)]
    if let Ok(mut guard) = state.win_runtime.lock() {
        let dropped = guard.take();
        drop(dropped);
    }
    #[cfg(target_os = "macos")]
    if let Ok(mut guard) = state.mac_runtime.lock() {
        let dropped = guard.take();
        drop(dropped);
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = state;
}

pub fn ensure_runtime_hooks_started(app_handle: &tauri::AppHandle, state: &AppState) {
    #[cfg(windows)]
    if let Ok(mut guard) = state.win_runtime.lock() {
        if guard.is_none() {
            *guard = start_windows_engine(
                app_handle,
                &state.storage,
                &state.paused,
                &state.last_keystroke_ms,
            );
        }
    }
    #[cfg(target_os = "macos")]
    if let Ok(mut guard) = state.mac_runtime.lock() {
        if guard.is_none()
            && replacer_platform_mac::permissions::check_permissions(false).all_granted
        {
            *guard = start_macos_engine(
                app_handle,
                &state.storage,
                &state.paused,
                &state.last_keystroke_ms,
            );
        }
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = (app_handle, state);
}

pub fn run() -> anyhow::Result<()> {
    let start_minimized = std::env::args().any(|a| a == "--minimized");
    let startup_deeplink = deeplink::extract_deeplink_from_args();
    if deeplink::try_forward_to_running_instance(startup_deeplink.as_deref(), start_minimized) {
        return Ok(());
    }

    let guard_slot: Mutex<Option<tracing_appender::non_blocking::WorkerGuard>> = Mutex::new(None);

    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            phase0_runtime_info,
            commands::get_overview_stats,
            commands::get_settings,
            commands::update_settings,
            commands::get_paused,
            commands::toggle_paused,
            commands::complete_macro_prompt,
            commands::get_suggestion_stats,
            commands::clear_learned_suggestions,
            commands::list_macros,
            commands::upsert_macro,
            commands::delete_macro,
            commands::increment_macro_use,
            commands::preview_macro,
            commands::list_word_guard,
            commands::add_word_guard,
            commands::remove_word_guard,
            commands::list_app_rules,
            commands::upsert_app_rule,
            commands::delete_app_rule,
            commands::list_app_overrides,
            commands::upsert_app_override,
            commands::delete_app_override,
            commands::get_active_app,
            commands::list_running_apps,
            commands::explain_app_override,
            commands::list_fixes,
            commands::record_fix_entry,
            commands::delete_fix,
            commands::clear_history,
            commands::get_diagnostics_info,
            commands::export_backup_json_cmd,
            commands::import_backup_json_cmd,
            commands::import_espanso_yaml_cmd,
            commands::import_textexpander_cmd,
            commands::get_mac_permissions,
            commands::open_mac_privacy_pane,
            commands::start_mac_runtime_after_onboarding,
            commands::get_license_status,
            commands::activate_license,
            commands::deactivate_license,
            commands::forget_everything,
            commands::open_updates_page,
            commands::open_portal_page,
            voice::voice_model_installed,
            voice::download_voice_model,
            voice::cancel_voice_model_download,
            voice::remove_voice_model,
            voice::voice_session_token,
            voice::voice_listener_status,
            ai_rewrite::ai_model_catalog,
            ai_rewrite::ai_rewrite_status,
            ai_rewrite::download_ai_model,
            ai_rewrite::cancel_ai_model_download,
            ai_rewrite::remove_ai_model,
            ai_rewrite::stop_ai_worker,
            ai_rewrite::ai_rewrite_preview,
        ])
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(move |app| {
            let (guard, log_dir) = init_logging(app)?;
            if let Ok(mut slot) = guard_slot.lock() {
                *slot = Some(guard);
            }

            let app_data_dir = app
                .path()
                .app_data_dir()
                .context("failed to resolve OS app data directory")?;
            let db_path = app_data_dir.join("replacer.db");
            let raw_storage = Storage::open(&db_path)
                .with_context(|| format!("failed to open SQLite store at {}", db_path.display()))?;

            let initial_settings = raw_storage.get_settings().unwrap_or_default();
            let initial_unlocked = raw_storage
                .get_license_status()
                .map(|l| l.is_unlocked())
                .unwrap_or(false);
            let initial_effective_paused = initial_settings.paused || !initial_unlocked;
            if let Err(err) = autostart::sync_launch_at_login(initial_settings.launch_at_login) {
                warn!("failed to synchronize OS auto-startup: {err}");
            }
            if let Err(err) = autostart::sync_url_protocol() {
                warn!("failed to synchronize replacer:// URL protocol: {err}");
            }
            let initial_fixes = raw_storage.list_fixes(5, 0).unwrap_or_default();
            let initial_snapshot = raw_storage.build_profiles_snapshot().unwrap_or_default();
            let profiles = Arc::new(replacer_engine::profiles::Profiles::new(initial_snapshot));
            let foreground_cache = Arc::new(replacer_engine::profiles::ForegroundAppCache::new());

            #[cfg(windows)]
            replacer_platform_win::foreground::start_foreground_watcher(Arc::clone(
                &foreground_cache,
            ));
            #[cfg(target_os = "macos")]
            replacer_platform_mac::foreground::start_foreground_watcher(Arc::clone(
                &foreground_cache,
            ));

            let storage = Arc::new(Mutex::new(raw_storage));
            let paused = Arc::new(AtomicBool::new(initial_effective_paused));
            let last_keystroke_ms = Arc::new(std::sync::atomic::AtomicU64::new(0));

            #[cfg(windows)]
            let win_runtime = {
                if initial_unlocked {
                    Mutex::new(start_windows_engine(
                        app.handle(),
                        &storage,
                        &paused,
                        &last_keystroke_ms,
                    ))
                } else {
                    Mutex::new(None)
                }
            };

            #[cfg(target_os = "macos")]
            let mac_runtime = {
                if !initial_unlocked {
                    Mutex::new(None)
                } else {
                    let perms = replacer_platform_mac::permissions::check_permissions(false);
                    if !perms.all_granted {
                        warn!("macOS Accessibility/Input Monitoring missing; awaiting onboarding");
                        Mutex::new(None)
                    } else {
                        Mutex::new(start_macos_engine(
                            app.handle(),
                            &storage,
                            &paused,
                            &last_keystroke_ms,
                        ))
                    }
                }
            };

            let entitlement_scheduler = entitlement::EntitlementScheduler::new();

            app.manage(AppState {
                storage,
                profiles,
                foreground_cache,
                paused,
                db_path,
                log_dir,
                last_keystroke_ms,
                expiry_notified: Arc::new(AtomicBool::new(!initial_unlocked)),
                entitlement_scheduler: entitlement_scheduler.clone(),
                #[cfg(windows)]
                win_runtime,
                #[cfg(target_os = "macos")]
                mac_runtime,
            });

            voice::start_server(app.handle().clone());

            entitlement::start_entitlement_monitor(app.handle().clone(), entitlement_scheduler);

            let start_minimized = std::env::args().any(|a| a == "--minimized");
            if let Some(win) = app.get_webview_window("main") {
                apply_window_effects(&win);
                if start_minimized {
                    let _ = win.hide();
                }
            }
            if initial_unlocked {
                if let Some(pill) = app.get_webview_window("pill") {
                    overlay::apply_pill_native_flags(&pill);
                }
            } else {
                overlay::destroy_pill_window(app.handle());
            }
            if let Err(err) = tray::init_tray(
                app.handle(),
                initial_effective_paused,
                &initial_fixes,
                initial_unlocked,
            ) {
                warn!("system tray unavailable: {err}");
            }
            deeplink::spawn_ipc_listener(app.handle().clone());
            if let Some(ref uri) = startup_deeplink {
                deeplink::handle_deeplink(app.handle(), uri);
            }

            info!("Replacer Phase 7 overlay, tray, and platform runtime initialized cleanly");
            Ok(())
        })
        .build(tauri::generate_context!())
        .context("failed while building Replacer Tauri application")?;

    app.run(|app_handle, event| {
        if matches!(
            event,
            tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
        ) {
            ai_rewrite::stop_ai_worker();
        }
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            for url in urls {
                deeplink::handle_deeplink(app_handle, url.as_str());
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });

    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn capability_config_and_csp_grant_zero_network_access() {
        let cap_raw = include_str!("../capabilities/default.json");
        let cap_json: serde_json::Value =
            serde_json::from_str(cap_raw).expect("valid default capability JSON");
        let perms = cap_json["permissions"]
            .as_array()
            .expect("permissions array present");
        for perm in perms {
            let p = perm.as_str().unwrap_or("");
            assert!(
                !p.contains("http") && !p.contains("net") && !p.contains("shell"),
                "unexpected network/shell permission: {p}"
            );
        }

        let conf_raw = include_str!("../tauri.conf.json");
        let conf_json: serde_json::Value =
            serde_json::from_str(conf_raw).expect("valid tauri.conf.json");
        let csp = conf_json["app"]["security"]["csp"]
            .as_str()
            .unwrap_or_default();
        assert!(csp.contains("default-src 'self'"));
        assert!(!csp.contains("http://") && !csp.contains("https://"));
    }
}
