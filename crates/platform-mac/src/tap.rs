#[cfg(target_os = "macos")]
use std::sync::atomic::Ordering;
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Arc;
#[cfg(target_os = "macos")]
use std::sync::Mutex;
#[cfg(target_os = "macos")]
use std::thread::{self, JoinHandle};

#[cfg(target_os = "macos")]
use crossbeam_channel::Sender;
use crossbeam_channel::{bounded, Receiver};

use crate::error::MacPlatformError;
use crate::events::MacTapMessage;

pub const MAC_TAP_CHANNEL_CAPACITY: usize = 4096;

/// Lock-free state shared between the macOS `CGEventTap` callback and engine thread.
#[derive(Debug)]
pub struct MacTapSharedState {
    pub paused: Arc<AtomicBool>,
    pub suggestions_visible: Arc<AtomicBool>,
    pub undo_armed: Arc<AtomicBool>,
    pub dropped_events: Arc<AtomicU64>,
    pub tap_reenable_count: Arc<AtomicU64>,
}

impl Default for MacTapSharedState {
    fn default() -> Self {
        Self {
            paused: Arc::new(AtomicBool::new(false)),
            suggestions_visible: Arc::new(AtomicBool::new(false)),
            undo_armed: Arc::new(AtomicBool::new(false)),
            dropped_events: Arc::new(AtomicU64::new(0)),
            tap_reenable_count: Arc::new(AtomicU64::new(0)),
        }
    }
}

/// Manages the dedicated macOS `CGEventTap` thread and `CFRunLoop`.
pub struct MacEventTapHandle {
    shared: Arc<MacTapSharedState>,
    #[cfg(target_os = "macos")]
    run_loop: Arc<Mutex<Option<core_foundation::runloop::CFRunLoop>>>,
    #[cfg(target_os = "macos")]
    thread: Option<JoinHandle<()>>,
}

impl MacEventTapHandle {
    pub fn start(
        shared: Arc<MacTapSharedState>,
    ) -> Result<(Self, Receiver<MacTapMessage>), MacPlatformError> {
        let (tx, rx) = bounded::<MacTapMessage>(MAC_TAP_CHANNEL_CAPACITY);

        #[cfg(target_os = "macos")]
        {
            let run_loop_slot: Arc<Mutex<Option<core_foundation::runloop::CFRunLoop>>> =
                Arc::new(Mutex::new(None));
            let rl_thread = Arc::clone(&run_loop_slot);
            let shared_thread = Arc::clone(&shared);
            let (init_tx, init_rx) = bounded::<Result<(), MacPlatformError>>(1);

            let handle = thread::Builder::new()
                .name("replacer-mac-tap".to_string())
                .spawn(move || {
                    run_cg_event_tap_loop(tx, shared_thread, rl_thread, init_tx);
                })
                .map_err(|e| MacPlatformError::EventTapInstall(e.to_string()))?;

            match init_rx.recv() {
                Ok(Ok(())) => Ok((
                    Self {
                        shared,
                        run_loop: run_loop_slot,
                        thread: Some(handle),
                    },
                    rx,
                )),
                Ok(Err(e)) => {
                    let _ = handle.join();
                    Err(e)
                }
                Err(e) => {
                    let _ = handle.join();
                    Err(MacPlatformError::EventTapInstall(e.to_string()))
                }
            }
        }

        #[cfg(not(target_os = "macos"))]
        {
            let _ = (&shared, tx, rx);
            Err(MacPlatformError::UnsupportedPlatform)
        }
    }

    pub fn shared(&self) -> &Arc<MacTapSharedState> {
        &self.shared
    }
}

impl Drop for MacEventTapHandle {
    fn drop(&mut self) {
        #[cfg(target_os = "macos")]
        {
            if let Ok(slot) = self.run_loop.lock() {
                if let Some(ref rl) = *slot {
                    rl.stop();
                }
            }
            if let Some(handle) = self.thread.take() {
                let _ = handle.join();
            }
        }
    }
}

#[cfg(target_os = "macos")]
fn run_cg_event_tap_loop(
    tx: Sender<MacTapMessage>,
    shared: Arc<MacTapSharedState>,
    run_loop_slot: Arc<Mutex<Option<core_foundation::runloop::CFRunLoop>>>,
    init_tx: Sender<Result<(), MacPlatformError>>,
) {
    use core::ffi::c_void;
    use std::sync::atomic::AtomicPtr;
    use std::time::{SystemTime, UNIX_EPOCH};

    use core_foundation::base::TCFType;
    use core_foundation::mach_port::CFMachPortRef;
    use core_foundation::runloop::{kCFRunLoopCommonModes, CFRunLoop};
    use core_graphics::event::{
        CGEventTap, CGEventTapLocation, CGEventTapOptions, CGEventTapPlacement, CGEventType,
        CallbackResult, EventField,
    };

    use crate::events::{
        is_mac_pause_shortcut, MacModifiers, TapDisabledReason, KVK_ANSI_1, KVK_ANSI_2, KVK_ANSI_3,
        KVK_DELETE, KVK_TAB, SELF_INJECTED_USER_DATA,
    };

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
        fn CGEventKeyboardGetUnicodeString(
            event: *const c_void,
            max_len: core::ffi::c_ulong,
            actual_len: *mut core::ffi::c_ulong,
            unicode_str: *mut u16,
        );
    }

    let tap_port_ptr = Arc::new(AtomicPtr::<c_void>::new(core::ptr::null_mut()));
    let tap_port_cb = Arc::clone(&tap_port_ptr);
    let tx_cb = tx.clone();
    let shared_cb = Arc::clone(&shared);

    let tap = match CGEventTap::new(
        CGEventTapLocation::HID,
        CGEventTapPlacement::HeadInsertEventTap,
        CGEventTapOptions::Default,
        vec![
            CGEventType::KeyDown,
            CGEventType::FlagsChanged,
            CGEventType::LeftMouseDown,
            CGEventType::RightMouseDown,
        ],
        move |_proxy, etype, ev| {
            match etype {
                CGEventType::TapDisabledByTimeout => {
                    let port = tap_port_cb.load(Ordering::Acquire);
                    if !port.is_null() {
                        unsafe { CGEventTapEnable(port as CFMachPortRef, true) };
                    }
                    shared_cb.tap_reenable_count.fetch_add(1, Ordering::Relaxed);
                    tracing::warn!("macOS CGEventTap disabled by timeout; re-enabled immediately");
                    let _ = tx_cb.try_send(MacTapMessage::TapReEnabled {
                        reason: TapDisabledReason::Timeout,
                    });
                    return CallbackResult::Keep;
                }
                CGEventType::TapDisabledByUserInput => {
                    let port = tap_port_cb.load(Ordering::Acquire);
                    if !port.is_null() {
                        unsafe { CGEventTapEnable(port as CFMachPortRef, true) };
                    }
                    shared_cb.tap_reenable_count.fetch_add(1, Ordering::Relaxed);
                    tracing::warn!(
                        "macOS CGEventTap disabled by user input; re-enabled immediately"
                    );
                    let _ = tx_cb.try_send(MacTapMessage::TapReEnabled {
                        reason: TapDisabledReason::UserInput,
                    });
                    return CallbackResult::Keep;
                }
                CGEventType::LeftMouseDown | CGEventType::RightMouseDown => {
                    let _ = tx_cb.try_send(MacTapMessage::MouseOrFocusReset);
                    return CallbackResult::Keep;
                }
                CGEventType::KeyDown => {}
                _ => return CallbackResult::Keep,
            }

            // Never react to Replacer's own synthetic CGEventPost events.
            if ev.get_integer_value_field(EventField::EVENT_SOURCE_USER_DATA)
                == SELF_INJECTED_USER_DATA
            {
                return CallbackResult::Keep;
            }

            let keycode_i64 = ev.get_integer_value_field(EventField::KEYBOARD_EVENT_KEYCODE);
            let Ok(keycode) = u16::try_from(keycode_i64) else {
                return CallbackResult::Keep;
            };
            let mods = MacModifiers::from_cg_flags(ev.get_flags().bits());

            if is_mac_pause_shortcut(keycode, mods) {
                let prev = shared_cb.paused.load(Ordering::Acquire);
                let next = !prev;
                shared_cb.paused.store(next, Ordering::Release);
                let _ = tx_cb.try_send(MacTapMessage::PauseToggled { paused: next });
                return CallbackResult::Drop;
            }

            if shared_cb.paused.load(Ordering::Relaxed) {
                return CallbackResult::Keep;
            }

            // Pass through Command shortcuts (Cmd+C, Cmd+V, Cmd+Space, etc.) untouched.
            if mods.command || mods.control {
                return CallbackResult::Keep;
            }

            let is_suggestion_accept = shared_cb.suggestions_visible.load(Ordering::Relaxed)
                && (keycode == KVK_TAB
                    || (mods.option
                        && !mods.control
                        && !mods.command
                        && !mods.shift
                        && matches!(keycode, KVK_ANSI_1 | KVK_ANSI_2 | KVK_ANSI_3)));

            let is_immediate_undo =
                keycode == KVK_DELETE && shared_cb.undo_armed.load(Ordering::Relaxed);

            let suppress_now = is_suggestion_accept || is_immediate_undo;

            let mut utf16 = [0u16; 8];
            let mut actual_len: core::ffi::c_ulong = 0;
            unsafe {
                use foreign_types::ForeignType;
                CGEventKeyboardGetUnicodeString(
                    ev.as_ptr() as *const c_void,
                    utf16.len() as core::ffi::c_ulong,
                    &mut actual_len,
                    utf16.as_mut_ptr(),
                );
            }
            let len = usize::try_from(actual_len).unwrap_or(0).min(utf16.len());
            let unicode_char = String::from_utf16_lossy(&utf16[..len]).chars().next();

            let timestamp_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
                .unwrap_or(0);

            let msg = MacTapMessage::KeyDown {
                keycode,
                mods,
                unicode_char,
                already_committed_to_os: !suppress_now,
                timestamp_ms,
            };
            if tx_cb.try_send(msg).is_err() {
                shared_cb.dropped_events.fetch_add(1, Ordering::Relaxed);
            }

            if suppress_now {
                CallbackResult::Drop
            } else {
                CallbackResult::Keep
            }
        },
    ) {
        Ok(tap) => tap,
        Err(()) => {
            let _ = init_tx.send(Err(MacPlatformError::EventTapInstall(
                "CGEventTap::new returned null (missing Input Monitoring or Accessibility trust)"
                    .to_string(),
            )));
            return;
        }
    };

    tap_port_ptr.store(
        tap.mach_port().as_concrete_TypeRef() as *mut c_void,
        Ordering::Release,
    );

    let loop_source = match tap.mach_port().create_runloop_source(0) {
        Ok(src) => src,
        Err(()) => {
            let _ = init_tx.send(Err(MacPlatformError::EventTapInstall(
                "create_runloop_source failed".to_string(),
            )));
            return;
        }
    };

    let current_loop = CFRunLoop::get_current();
    current_loop.add_source(&loop_source, unsafe { kCFRunLoopCommonModes });
    tap.enable();

    if let Ok(mut slot) = run_loop_slot.lock() {
        *slot = Some(current_loop);
    }

    let _ = init_tx.send(Ok(()));
    CFRunLoop::run_current();
    extern "C" {
        fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
    }
    unsafe {
        CGEventTapEnable(tap.mach_port().as_concrete_TypeRef(), false);
        current_loop.remove_source(&loop_source, kCFRunLoopCommonModes);
    }
    let _ = tx.try_send(MacTapMessage::Shutdown);
}
