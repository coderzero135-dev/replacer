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

/// Computes a screen-clamped `(x, y)` coordinate for the Caret Pill from a caret rect,
/// accounting for the actual pill size, monitor DPI scale factor, and automatic edge flipping.
pub fn compute_clamped_pill_position_with_size(
    caret: (i32, i32, i32, i32),
    vertical_offset: i32,
    placement: CaretPlacement,
    work_area: (i32, i32, i32, i32),
    pill_size: (i32, i32),
    scale_factor: f64,
) -> (i32, i32) {
    let (cx, cy, _cw, ch) = caret;
    let (mon_x, mon_y, mon_w, mon_h) = work_area;
    let (pill_w, pill_h) = (pill_size.0.max(120), pill_size.1.max(32));
    let scale = if scale_factor.is_finite() && scale_factor > 0.25 {
        scale_factor
    } else {
        1.0
    };

    let pad = (6.0 * scale).round() as i32;
    let anchor_shift = (8.0 * scale).round() as i32;
    let scaled_offset = (f64::from(vertical_offset) * scale).round() as i32;
    let min_line_h = (16.0 * scale).round() as i32;

    let min_x = mon_x + pad;
    let max_x = (mon_x + mon_w - pill_w - pad).max(min_x);
    let min_y = mon_y + pad;
    let max_y = (mon_y + mon_h - pill_h - pad).max(min_y);

    let raw_x = cx - anchor_shift;
    let above_y = cy - pill_h - scaled_offset;
    let below_y = cy + ch.max(min_line_h) + scaled_offset;

    let raw_y = match placement {
        CaretPlacement::Above => {
            if above_y < min_y && below_y <= max_y {
                below_y
            } else {
                above_y
            }
        }
        CaretPlacement::Below => {
            if below_y > max_y && above_y >= min_y {
                above_y
            } else {
                below_y
            }
        }
    };

    (raw_x.clamp(min_x, max_x), raw_y.clamp(min_y, max_y))
}

/// Computes a screen-clamped `(x, y)` coordinate for the Caret Pill from a caret rect.
pub fn compute_clamped_pill_position(
    caret: (i32, i32, i32, i32),
    vertical_offset: i32,
    placement: CaretPlacement,
    work_area: (i32, i32, i32, i32),
) -> (i32, i32) {
    compute_clamped_pill_position_with_size(
        caret,
        vertical_offset,
        placement,
        work_area,
        (PILL_WIDTH, PILL_HEIGHT),
        1.0,
    )
}

/// Destroys the Caret Pill overlay window when the app transitions to Expired / Tampered.
pub fn destroy_pill_window(app: &AppHandle) {
    OVERLAY_HUD_SEQ.fetch_add(1, Ordering::AcqRel);
    let app_clone = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_clone.get_webview_window("pill") {
            let _ = win.hide();
            let _ = win.destroy();
        }
    });
}

/// Recreates the Caret Pill overlay window when hooks and features are restored on activation.
pub fn recreate_pill_window(app: &AppHandle) {
    if app.get_webview_window("pill").is_some() {
        return;
    }
    let Some(cfg) = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "pill")
        .cloned()
    else {
        return;
    };
    let app_clone = app.clone();
    let _ = app.run_on_main_thread(move || {
        if app_clone.get_webview_window("pill").is_some() {
            return;
        }
        if let Ok(win) =
            tauri::WebviewWindowBuilder::from_config(&app_clone, &cfg).and_then(|b| b.build())
        {
            apply_pill_native_flags(&win);
        }
    });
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

    let (work_area, scale_factor) =
        find_monitor_geometry(app, caret_rect.0, caret_rect.1).unwrap_or(((0, 0, 1920, 1080), 1.0));
    let pill_size = pill
        .outer_size()
        .map(|s| {
            (
                i32::try_from(s.width).unwrap_or(PILL_WIDTH),
                i32::try_from(s.height).unwrap_or(PILL_HEIGHT),
            )
        })
        .unwrap_or_else(|_| {
            (
                (f64::from(PILL_WIDTH) * scale_factor).round() as i32,
                (f64::from(PILL_HEIGHT) * scale_factor).round() as i32,
            )
        });
    let (px, py) = compute_clamped_pill_position_with_size(
        caret_rect,
        settings.caret_pill.vertical_offset,
        settings.caret_pill.placement,
        work_area,
        pill_size,
        scale_factor,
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
    let Some(pill) = app.get_webview_window("pill") else {
        return;
    };
    let (work_area, scale_factor) = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| {
            let wa = m.work_area();
            (
                (
                    wa.position.x,
                    wa.position.y,
                    i32::try_from(wa.size.width).unwrap_or(1920),
                    i32::try_from(wa.size.height).unwrap_or(1080),
                ),
                m.scale_factor(),
            )
        })
        .unwrap_or(((0, 0, 1920, 1080), 1.0));
    let (pill_w, pill_h) = pill
        .outer_size()
        .map(|s| {
            (
                i32::try_from(s.width).unwrap_or(PILL_WIDTH),
                i32::try_from(s.height).unwrap_or(PILL_HEIGHT),
            )
        })
        .unwrap_or_else(|_| {
            (
                (f64::from(PILL_WIDTH) * scale_factor).round() as i32,
                (f64::from(PILL_HEIGHT) * scale_factor).round() as i32,
            )
        });

    let bottom_margin = (64.0 * scale_factor).round() as i32;
    let px = work_area.0 + (work_area.2 - pill_w) / 2;
    let py = work_area.1 + (work_area.3 - pill_h - bottom_margin).max(16);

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

type WorkArea = (i32, i32, i32, i32);

fn find_monitor_geometry(app: &AppHandle, x: i32, y: i32) -> Option<(WorkArea, f64)> {
    let monitors = app.available_monitors().ok()?;
    let mut best: Option<(i64, WorkArea, f64)> = None;

    for mon in monitors {
        let pos = mon.position();
        let size = mon.size();
        let bx = pos.x;
        let by = pos.y;
        let bw = i32::try_from(size.width).unwrap_or(1920);
        let bh = i32::try_from(size.height).unwrap_or(1080);

        let wa = mon.work_area();
        let work = (
            wa.position.x,
            wa.position.y,
            i32::try_from(wa.size.width).unwrap_or(bw),
            i32::try_from(wa.size.height).unwrap_or(bh),
        );
        let scale = mon.scale_factor();

        // Match full physical monitor bounds first so carets near the taskbar don't fall back
        // to the wrong monitor.
        if x >= bx && x <= bx + bw && y >= by && y <= by + bh {
            return Some((work, scale));
        }

        let dx = i64::from(if x < bx {
            bx - x
        } else if x > bx + bw {
            x - (bx + bw)
        } else {
            0
        });
        let dy = i64::from(if y < by {
            by - y
        } else if y > by + bh {
            y - (by + bh)
        } else {
            0
        });
        let dist_sq = dx * dx + dy * dy;
        if best.is_none_or(|(b_dist, _, _)| dist_sq < b_dist) {
            best = Some((dist_sq, work, scale));
        }
    }

    best.map(|(_, work, scale)| (work, scale))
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

        // Near bottom-right corner flips above vertically instead of overlapping bottom edge,
        // and clamps horizontally within right work-area edge.
        let clamped =
            compute_clamped_pill_position((1900, 1060, 4, 20), 8, CaretPlacement::Below, work);
        assert!(clamped.0 <= 1920 - PILL_WIDTH - 6);
        assert!(clamped.1 <= 1080 - PILL_HEIGHT - 6);
        assert_eq!(clamped.1, 1060 - PILL_HEIGHT - 8);
    }

    #[test]
    fn pill_supports_negative_monitor_and_hidpi_scaling_and_top_edge_flip() {
        // Left secondary monitor (-1920..0) Chrome Omnibox near top of screen:
        let left_work = (-1920, 0, 1920, 1032);
        let top_flip = compute_clamped_pill_position_with_size(
            (-1500, 20, 2, 20),
            8,
            CaretPlacement::Above,
            left_work,
            (340, 54),
            1.0,
        );
        assert_eq!(top_flip, (-1508, 48));

        // 150% DPI monitor where pill physical outer size is 510x81:
        let hidpi = compute_clamped_pill_position_with_size(
            (1000, 800, 2, 28),
            8,
            CaretPlacement::Above,
            (0, 0, 2560, 1392),
            (510, 81),
            1.5,
        );
        // Must clear the caret without overlapping: 800 - 81 - 12 = 707
        assert_eq!(hidpi, (988, 707));
    }
}
