use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use replacer_storage::{AppSettings, CaretPlacement};
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewWindow};
use tracing::warn;

static OVERLAY_HUD_SEQ: AtomicU64 = AtomicU64::new(0);

pub const PILL_WIDTH: i32 = 340;
pub const PILL_HEIGHT: i32 = 54;

/// Applies click-through and non-focusable OS window flags to the Caret Pill overlay window.
pub fn apply_pill_native_flags(window: &WebviewWindow) {
    if let Err(err) = window.set_ignore_cursor_events(true) {
        warn!("failed to set click-through on pill window: {err}");
    }

    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, SWP_FRAMECHANGED,
            SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_EX_NOACTIVATE,
            WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
        };

        if let Ok(raw_hwnd) = window.hwnd() {
            let hwnd = HWND(raw_hwnd.0);
            unsafe {
                let prev = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                let flags =
                    (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0 | WS_EX_TRANSPARENT.0) as isize;
                let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, prev | flags);
                let _ = SetWindowPos(
                    hwnd,
                    None,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSWindow, NSWindowStyleMask};

        if let Ok(ns_ptr) = window.ns_window() {
            if !ns_ptr.is_null() {
                unsafe {
                    let ns_win = &*(ns_ptr as *const NSWindow);
                    let current = ns_win.styleMask();
                    ns_win.setStyleMask(current | NSWindowStyleMask::NonactivatingPanel);
                    ns_win.setHidesOnDeactivate(false);
                    ns_win.setLevel(25);
                }
            }
        }
    }
}

/// Computes a screen-clamped `(x, y)` coordinate for the Caret Pill from a caret rect.
pub fn compute_clamped_pill_position(
    caret: (i32, i32, i32, i32),
    vertical_offset: i32,
    placement: CaretPlacement,
    work_area: (i32, i32, i32, i32),
) -> (i32, i32) {
    let (cx, cy, _cw, ch) = caret;
    let (mon_x, mon_y, mon_w, mon_h) = work_area;

    let raw_x = cx - 8;
    let raw_y = match placement {
        CaretPlacement::Above => cy - PILL_HEIGHT - vertical_offset,
        CaretPlacement::Below => cy + ch.max(16) + vertical_offset,
    };

    let min_x = mon_x + 6;
    let max_x = (mon_x + mon_w - PILL_WIDTH - 6).max(min_x);
    let min_y = mon_y + 6;
    let max_y = (mon_y + mon_h - PILL_HEIGHT - 6).max(min_y);

    (raw_x.clamp(min_x, max_x), raw_y.clamp(min_y, max_y))
}

/// Positions or hides the Caret Pill overlay window on main-thread UI dispatch.
pub fn update_pill_window(
    app: &AppHandle,
    caret: Option<(i32, i32, i32, i32)>,
    has_items: bool,
    settings: &AppSettings,
) {
    let Some(pill) = app.get_webview_window("pill") else {
        return;
    };

    if !settings.caret_pill.enabled || !has_items {
        OVERLAY_HUD_SEQ.fetch_add(1, Ordering::AcqRel);
        let _ = pill.hide();
        return;
    }

    let Some(caret_rect) = caret else {
        OVERLAY_HUD_SEQ.fetch_add(1, Ordering::AcqRel);
        let _ = pill.hide();
        return;
    };

    let work_area =
        find_monitor_work_area(app, caret_rect.0, caret_rect.1).unwrap_or((0, 0, 1920, 1080));
    let (px, py) = compute_clamped_pill_position(
        caret_rect,
        settings.caret_pill.vertical_offset,
        settings.caret_pill.placement,
        work_area,
    );

    OVERLAY_HUD_SEQ.fetch_add(1, Ordering::AcqRel);
    let app_clone = app.clone();
    let t0 = Instant::now();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_clone.get_webview_window("pill") {
            let _ = win.set_position(PhysicalPosition::new(px, py));
            let _ = win.show();
            let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
            if elapsed_ms > 16.0 {
                warn!("caret pill show exceeded 16ms target: {elapsed_ms:.2}ms");
            }
        }
    });
}

/// Briefly flashes the non-activating overlay near bottom-center when toggling Pause/Resume.
pub fn show_pause_hud_window(app: &AppHandle) {
    if app.get_webview_window("pill").is_none() {
        return;
    }
    let work_area = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| {
            let wa = m.work_area();
            (
                wa.position.x,
                wa.position.y,
                i32::try_from(wa.size.width).unwrap_or(1920),
                i32::try_from(wa.size.height).unwrap_or(1080),
            )
        })
        .unwrap_or((0, 0, 1920, 1080));

    let px = work_area.0 + (work_area.2 - PILL_WIDTH) / 2;
    let py = work_area.1 + (work_area.3 - PILL_HEIGHT - 64).max(16);

    let seq = OVERLAY_HUD_SEQ.fetch_add(1, Ordering::AcqRel) + 1;
    let app_show = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_show.get_webview_window("pill") {
            let _ = win.set_position(PhysicalPosition::new(px, py));
            let _ = win.show();
        }
    });

    let app_hide = app.clone();
    std::thread::Builder::new()
        .name("replacer-hud-hide".to_string())
        .spawn(move || {
            std::thread::sleep(Duration::from_millis(950));
            if OVERLAY_HUD_SEQ.load(Ordering::Acquire) == seq {
                let app_inner = app_hide.clone();
                let _ = app_hide.run_on_main_thread(move || {
                    if let Some(win) = app_inner.get_webview_window("pill") {
                        let _ = win.hide();
                    }
                });
            }
        })
        .ok();
}

fn find_monitor_work_area(app: &AppHandle, x: i32, y: i32) -> Option<(i32, i32, i32, i32)> {
    let monitors = app.available_monitors().ok()?;
    for mon in monitors {
        let wa = mon.work_area();
        let mx = wa.position.x;
        let my = wa.position.y;
        let mw = i32::try_from(wa.size.width).unwrap_or(1920);
        let mh = i32::try_from(wa.size.height).unwrap_or(1080);
        if x >= mx && x <= mx + mw && y >= my && y <= my + mh {
            return Some((mx, my, mw, mh));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pill_clamps_within_monitor_work_area_for_above_and_below() {
        let work = (0, 0, 1920, 1080);

        let below =
            compute_clamped_pill_position((200, 100, 4, 20), 8, CaretPlacement::Below, work);
        assert_eq!(below, (192, 128));

        let above =
            compute_clamped_pill_position((200, 100, 4, 20), 8, CaretPlacement::Above, work);
        assert_eq!(above, (192, 38));

        // Near bottom-right corner clamps cleanly inside work area.
        let clamped =
            compute_clamped_pill_position((1900, 1060, 4, 20), 8, CaretPlacement::Below, work);
        assert!(clamped.0 <= 1920 - PILL_WIDTH - 6);
        assert!(clamped.1 <= 1080 - PILL_HEIGHT - 6);
    }
}
