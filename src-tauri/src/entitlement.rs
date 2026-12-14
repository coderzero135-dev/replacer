use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use replacer_storage::{now_unix_secs, Entitlement, LicenseStatus, TRIAL_SECONDS};
use tauri::{AppHandle, Emitter, Manager};

use crate::commands::AppState;

const HOURLY_INTERVAL_SECS: u64 = 3600;
const DEBOUNCE_WINDOW: Duration = Duration::from_millis(450);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReevalTrigger {
    Startup,
    Timer,
    WakeOrClock,
    Manual,
}

#[derive(Clone)]
pub struct EntitlementScheduler {
    tx: Arc<Mutex<Option<Sender<ReevalTrigger>>>>,
}

impl Default for EntitlementScheduler {
    fn default() -> Self {
        Self::new()
    }
}

impl EntitlementScheduler {
    pub fn new() -> Self {
        Self {
            tx: Arc::new(Mutex::new(None)),
        }
    }

    pub fn trigger_now(&self, reason: ReevalTrigger) {
        if let Ok(guard) = self.tx.lock() {
            if let Some(ref sender) = *guard {
                let _ = sender.send(reason);
            }
        }
    }
}

/// Computes how many monotonic seconds to sleep until the next re-evaluation:
/// - Never exceeds 1 hour (`3600s`).
/// - During active trial, schedules at the exact expiry timestamp (`started_utc + 14d`) when sooner.
pub fn next_reeval_delay_secs(entitlement: &Entitlement, now_utc: i64) -> u64 {
    match entitlement {
        Entitlement::Trial { started_utc, .. } => {
            let expiry_ts = started_utc.saturating_add(TRIAL_SECONDS);
            let remaining = expiry_ts.saturating_sub(now_utc);
            if remaining <= 0 {
                1
            } else {
                u64::try_from(remaining)
                    .unwrap_or(HOURLY_INTERVAL_SECS)
                    .clamp(1, HOURLY_INTERVAL_SECS)
            }
        }
        Entitlement::Licensed { expires_utc, .. } => {
            if let Some(exp) = expires_utc {
                let remaining = exp.saturating_sub(now_utc);
                if remaining > 0 {
                    return u64::try_from(remaining)
                        .unwrap_or(HOURLY_INTERVAL_SECS)
                        .clamp(1, HOURLY_INTERVAL_SECS);
                }
            }
            HOURLY_INTERVAL_SECS
        }
        Entitlement::Expired | Entitlement::Tampered => HOURLY_INTERVAL_SECS,
    }
}

/// Spawns the monotonic hourly/exact-expiry timer + OS sleep/wake and clock-change observers.
pub fn start_entitlement_monitor(app: AppHandle, scheduler: EntitlementScheduler) {
    let (tx, rx) = mpsc::channel::<ReevalTrigger>();
    if let Ok(mut guard) = scheduler.tx.lock() {
        *guard = Some(tx.clone());
    }

    spawn_os_wake_and_clock_listener(tx);

    let app_loop = app;
    let _ = thread::Builder::new()
        .name("replacer-entitlement".to_string())
        .spawn(move || {
            let mut last_status: Option<LicenseStatus> = None;

            // Initial startup evaluation & broadcast.
            let _ = evaluate_and_sync(&app_loop, &mut last_status, true);

            loop {
                let wait_secs = last_status
                    .as_ref()
                    .map(|s| next_reeval_delay_secs(&s.entitlement(), now_unix_secs()))
                    .unwrap_or(HOURLY_INTERVAL_SECS);

                match rx.recv_timeout(Duration::from_secs(wait_secs)) {
                    Ok(trigger) => {
                        // Debounce bursts (e.g. wake + WM_TIMECHANGE firing milliseconds apart).
                        let burst_start = Instant::now();
                        while burst_start.elapsed() < DEBOUNCE_WINDOW {
                            match rx.recv_timeout(Duration::from_millis(100)) {
                                Ok(_) => continue,
                                Err(_) => break,
                            }
                        }
                        let force_emit = trigger == ReevalTrigger::Manual;
                        let _ = evaluate_and_sync(&app_loop, &mut last_status, force_emit);
                    }
                    Err(RecvTimeoutError::Timeout) => {
                        let _ = evaluate_and_sync(&app_loop, &mut last_status, false);
                    }
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
        });
}

pub fn evaluate_and_sync(
    app: &AppHandle,
    last_status: &mut Option<LicenseStatus>,
    force_emit: bool,
) -> Option<LicenseStatus> {
    let state = app.state::<AppState>();
    let status = state
        .storage
        .lock()
        .ok()
        .and_then(|s| s.get_license_status().ok())?;

    let prev_unlocked = last_status.as_ref().map(|s| s.is_unlocked());
    let changed = force_emit
        || last_status.as_ref().map(|s| s.entitlement()) != Some(status.entitlement())
        || last_status.as_ref().map(|s| s.trial_days_remaining)
            != Some(status.trial_days_remaining)
        || last_status.as_ref().map(|s| s.active) != Some(status.active)
        || last_status.as_ref().map(|s| s.tampered) != Some(status.tampered);

    if changed {
        if prev_unlocked != Some(status.is_unlocked()) {
            state.sync_entitlement_runtime(app, &status);
        }
        let _ = app.emit("entitlement_changed", &status);
    }

    *last_status = Some(status.clone());
    Some(status)
}

#[cfg(windows)]
fn spawn_os_wake_and_clock_listener(tx: Sender<ReevalTrigger>) {
    use std::sync::OnceLock;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, CS_HREDRAW, CS_VREDRAW, MSG, PBT_APMRESUMEAUTOMATIC,
        PBT_APMRESUMESUSPEND, WM_POWERBROADCAST, WM_TIMECHANGE, WNDCLASSW, WS_EX_TOOLWINDOW,
        WS_POPUP,
    };

    static WAKE_TX: OnceLock<Sender<ReevalTrigger>> = OnceLock::new();
    let _ = WAKE_TX.set(tx);

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_TIMECHANGE
            || (msg == WM_POWERBROADCAST
                && (wparam.0 as u32 == PBT_APMRESUMEAUTOMATIC
                    || wparam.0 as u32 == PBT_APMRESUMESUSPEND))
        {
            if let Some(sender) = WAKE_TX.get() {
                let _ = sender.send(ReevalTrigger::WakeOrClock);
            }
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    let _ = thread::Builder::new()
        .name("replacer-win-power-clock".to_string())
        .spawn(move || unsafe {
            let class_name: Vec<u16> = "ReplacerEntitlementNotify\0".encode_utf16().collect();
            let hinst = GetModuleHandleW(None).unwrap_or_default();
            let wc = WNDCLASSW {
                style: CS_HREDRAW | CS_VREDRAW,
                lpfnWndProc: Some(wnd_proc),
                hInstance: hinst.into(),
                lpszClassName: PCWSTR(class_name.as_ptr()),
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW,
                PCWSTR(class_name.as_ptr()),
                PCWSTR::null(),
                WS_POPUP,
                0,
                0,
                0,
                0,
                None,
                None,
                Some(hinst.into()),
                None,
            );
            if let Ok(h) = hwnd {
                let _ = h;
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }
        });
}

#[cfg(target_os = "macos")]
fn spawn_os_wake_and_clock_listener(tx: Sender<ReevalTrigger>) {
    use core::ptr::NonNull;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::NSString;

    let _ = thread::Builder::new()
        .name("replacer-mac-power-clock".to_string())
        .spawn(move || unsafe {
            let tx_wake = tx.clone();
            let wake_block = block2::RcBlock::new(move |_notif: NonNull<AnyObject>| {
                let _ = tx_wake.send(ReevalTrigger::WakeOrClock);
            });
            let tx_clock = tx;
            let clock_block = block2::RcBlock::new(move |_notif: NonNull<AnyObject>| {
                let _ = tx_clock.send(ReevalTrigger::WakeOrClock);
            });

            let ws = NSWorkspace::sharedWorkspace();
            let ws_nc: *mut AnyObject = msg_send![&*ws, notificationCenter];
            let wake_name = NSString::from_str("NSWorkspaceDidWakeNotification");
            if !ws_nc.is_null() {
                let null_obj: *mut AnyObject = core::ptr::null_mut();
                let _: *mut AnyObject = msg_send![
                    ws_nc,
                    addObserverForName: &*wake_name,
                    object: null_obj,
                    queue: null_obj,
                    usingBlock: &*wake_block
                ];
            }

            let def_nc: *mut AnyObject = msg_send![class!(NSNotificationCenter), defaultCenter];
            let clock_name = NSString::from_str("NSSystemClockDidChangeNotification");
            if !def_nc.is_null() {
                let null_obj: *mut AnyObject = core::ptr::null_mut();
                let _: *mut AnyObject = msg_send![
                    def_nc,
                    addObserverForName: &*clock_name,
                    object: null_obj,
                    queue: null_obj,
                    usingBlock: &*clock_block
                ];
            }

            // Keep the observer blocks alive for the lifetime of the app.
            core::mem::forget(wake_block);
            core::mem::forget(clock_block);
        });
}

#[cfg(not(any(windows, target_os = "macos")))]
fn spawn_os_wake_and_clock_listener(_tx: Sender<ReevalTrigger>) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schedules_hourly_and_exact_expiry_timestamp() {
        let now = 1_800_000_000_i64;
        let active_early = Entitlement::Trial {
            started_utc: now - 86_400,
            days_left: 13,
        };
        assert_eq!(next_reeval_delay_secs(&active_early, now), 3600);

        let nearly_expired = Entitlement::Trial {
            started_utc: now - (TRIAL_SECONDS - 185),
            days_left: 1,
        };
        assert_eq!(next_reeval_delay_secs(&nearly_expired, now), 185);

        let just_expired = Entitlement::Trial {
            started_utc: now - TRIAL_SECONDS,
            days_left: 0,
        };
        assert_eq!(next_reeval_delay_secs(&just_expired, now), 1);
    }
}
