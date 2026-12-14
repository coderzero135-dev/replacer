use std::sync::atomic::Ordering;

use replacer_storage::FixRow;
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tracing::warn;

#[cfg(target_os = "macos")]
use replacer_platform_mac::MacEngineControl;
#[cfg(windows)]
use replacer_platform_win::EngineControl;

use crate::commands::AppState;

const TRAY_ID: &str = "replacer-tray";
const TOOLTIP_ACTIVE: &str = "Replacer — Offline Text Expansion & Autocorrect";
const TOOLTIP_EXPIRED: &str = "Replacer: trial ended";

/// Opens and focuses the main Replacer window.
pub fn open_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

/// Initializes the system tray / macOS menu bar item with Pause toggle, last 5 fixes Undo,
/// "Open Replacer", and "Quit" (or compact expired menu when trial ended).
pub fn init_tray(
    app: &AppHandle,
    paused: bool,
    recent_fixes: &[FixRow],
    unlocked: bool,
) -> tauri::Result<()> {
    let menu = build_tray_menu(app, paused, recent_fixes, unlocked)?;

    #[cfg(target_os = "macos")]
    let icon = Image::from_bytes(include_bytes!("../icons/tray-template.png"))?;
    #[cfg(not(target_os = "macos"))]
    let icon = Image::from_bytes(include_bytes!("../icons/32x32.png"))?;

    let app_menu = app.clone();
    let app_click = app.clone();

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip(if unlocked {
            TOOLTIP_ACTIVE
        } else {
            TOOLTIP_EXPIRED
        })
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(move |_tray: &TrayIcon, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                open_main_window(&app_click);
            }
        })
        .on_menu_event(move |_app, event| {
            handle_tray_menu_event(&app_menu, event.id().as_ref());
        });

    builder = if cfg!(target_os = "macos") {
        builder.icon_templated(icon)
    } else {
        builder.icon(icon)
    };

    builder.build(app)?;

    Ok(())
}

/// Rebuilds the tray menu and tooltip whenever pause, entitlement, or fix history updates.
pub fn refresh_tray_menu(app: &AppHandle) {
    let state = app.state::<AppState>();
    let paused = state.paused.load(Ordering::Acquire);
    let (fixes, unlocked) = state
        .storage
        .lock()
        .ok()
        .map(|s| {
            let f = s.list_fixes(5, 0).unwrap_or_default();
            let u = s
                .get_license_status()
                .map(|l| l.is_unlocked())
                .unwrap_or(false);
            (f, u)
        })
        .unwrap_or((Vec::new(), false));

    let Ok(menu) = build_tray_menu(app, paused, &fixes, unlocked) else {
        return;
    };
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(if unlocked {
            TOOLTIP_ACTIVE
        } else {
            TOOLTIP_EXPIRED
        }));
        let _ = tray.set_menu(Some(menu));
    }
}

fn build_tray_menu(
    app: &AppHandle,
    paused: bool,
    recent_fixes: &[FixRow],
    unlocked: bool,
) -> tauri::Result<Menu<tauri::Wry>> {
    if !unlocked {
        let activate_item = MenuItem::with_id(
            app,
            "activate_license",
            "Activate license",
            true,
            None::<&str>,
        )?;
        let open_item = MenuItem::with_id(app, "open", "Open Replacer", true, None::<&str>)?;
        let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
        return Menu::with_items(app, &[&activate_item, &open_item, &quit_item]);
    }

    #[cfg(target_os = "macos")]
    let accel = Some("Ctrl+Option+A");
    #[cfg(not(target_os = "macos"))]
    let accel = Some("Ctrl+Alt+A");

    let pause_item = CheckMenuItem::with_id(
        app,
        "toggle_pause",
        if paused {
            "Paused (click to resume)"
        } else {
            "Pause Replacer"
        },
        true,
        paused,
        accel,
    )?;

    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let open_item = MenuItem::with_id(app, "open", "Open Replacer", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    let mut owned_items: Vec<MenuItem<tauri::Wry>> = Vec::new();
    for fix in recent_fixes.iter().take(5) {
        let snippet = truncate_label(&fix.result, 26);
        let label = format!("Undo: {snippet} ({:?})", fix.kind);
        owned_items.push(MenuItem::with_id(
            app,
            format!("undo:{}", fix.id),
            label,
            true,
            None::<&str>,
        )?);
    }
    if owned_items.is_empty() {
        owned_items.push(MenuItem::with_id(
            app,
            "undo_empty",
            "No recent fixes",
            false,
            None::<&str>,
        )?);
    }

    let mut refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> =
        Vec::with_capacity(4 + owned_items.len());
    refs.push(&pause_item);
    refs.push(&sep1);
    for item in &owned_items {
        refs.push(item);
    }
    refs.push(&sep2);
    refs.push(&open_item);
    refs.push(&quit_item);

    Menu::with_items(app, &refs)
}

fn handle_tray_menu_event(app: &AppHandle, id: &str) {
    if id == "activate_license" {
        open_main_window(app);
        let _ = app.emit("replacer://navigate", "preferences");
        return;
    }
    if id == "open" {
        open_main_window(app);
        return;
    }
    if id == "quit" {
        app.exit(0);
        return;
    }
    if id == "toggle_pause" {
        let state = app.state::<AppState>();
        let next = !state.paused.load(Ordering::Acquire);
        let unlocked = state
            .storage
            .lock()
            .ok()
            .and_then(|s| s.get_license_status().ok())
            .map(|l| l.is_unlocked())
            .unwrap_or(false);
        if !next && !unlocked {
            open_main_window(app);
            refresh_tray_menu(app);
            return;
        }
        state.paused.store(next, Ordering::Release);
        #[cfg(windows)]
        if let Ok(guard) = state.win_runtime.lock() {
            if let Some(ref rt) = *guard {
                let _ = rt.send_control(EngineControl::SetPaused(next));
            }
        }
        #[cfg(target_os = "macos")]
        if let Ok(guard) = state.mac_runtime.lock() {
            if let Some(ref rt) = *guard {
                let _ = rt.send_control(MacEngineControl::SetPaused(next));
            }
        }
        if let Ok(store) = state.storage.lock() {
            if let Ok(mut settings) = store.get_settings() {
                settings.paused = next;
                let _ = store.update_settings(&settings);
            }
        }
        let _ = app.emit("replacer://pause-changed", next);
        refresh_tray_menu(app);
        return;
    }

    if let Some(id_str) = id.strip_prefix("undo:") {
        if let Ok(fix_id) = id_str.parse::<i64>() {
            let state = app.state::<AppState>();
            if let Ok(store) = state.storage.lock() {
                if let Err(err) = store.delete_fix(fix_id) {
                    warn!("tray undo failed for fix {fix_id}: {err}");
                }
            }
            let _ = app.emit("replacer://fix", serde_json::json!({ "undone_id": fix_id }));
            refresh_tray_menu(app);
        }
    }
}

fn truncate_label(text: &str, max_chars: usize) -> String {
    let single_line = text.replace(['\r', '\n'], " ");
    let trimmed = single_line.trim();
    if trimmed.chars().count() <= max_chars {
        return trimmed.to_string();
    }
    let prefix: String = trimmed.chars().take(max_chars).collect();
    format!("{prefix}…")
}
