#[cfg(windows)]
use std::sync::atomic::Ordering;
use std::sync::atomic::{AtomicBool, AtomicU32};
use std::sync::Arc;
#[cfg(windows)]
use std::thread::{self, JoinHandle};

#[cfg(windows)]
use crossbeam_channel::Sender;
use crossbeam_channel::{bounded, Receiver};

#[cfg(windows)]
use crate::altgr::{
    is_altgr_chord, layout_supports_altgr, should_trigger_pause_shortcut, KeyboardModifiers,
};
use crate::error::WinPlatformError;
use crate::events::{HookMessage, VK_A_U32};
#[cfg(windows)]
use crate::events::{
    SELF_INJECTED_EXTRA_INFO, VK_1_U32, VK_2_U32, VK_3_U32, VK_BACK_U32, VK_CONTROL_U32,
    VK_LCONTROL_U32, VK_LMENU_U32, VK_LSHIFT_U32, VK_LWIN_U32, VK_MENU_U32, VK_RCONTROL_U32,
    VK_RMENU_U32, VK_RSHIFT_U32, VK_RWIN_U32, VK_SHIFT_U32, VK_TAB_U32,
};
#[cfg(windows)]
use crate::uia::{foreground_hkl_raw, translate_vk_to_chars};

pub const HOOK_CHANNEL_CAPACITY: usize = 4096;

/// Lock-free flags shared between the hook thread and the engine thread.
#[derive(Debug)]
pub struct HookSharedState {
    pub paused: Arc<AtomicBool>,
    pub suggestions_visible: Arc<AtomicBool>,
    pub undo_armed: Arc<AtomicBool>,
    pub pause_vk: AtomicU32,
    pub dropped_events: Arc<std::sync::atomic::AtomicU64>,
}

impl Default for HookSharedState {
    fn default() -> Self {
        Self {
            paused: Arc::new(AtomicBool::new(false)),
            suggestions_visible: Arc::new(AtomicBool::new(false)),
            undo_armed: Arc::new(AtomicBool::new(false)),
            pause_vk: AtomicU32::new(VK_A_U32),
            dropped_events: Arc::new(std::sync::atomic::AtomicU64::new(0)),
        }
    }
}

/// Manages the dedicated Windows WH_KEYBOARD_LL / WH_MOUSE_LL thread and message loop.
pub struct WinHookHandle {
    shared: Arc<HookSharedState>,
    #[cfg(windows)]
    hook_tid: Arc<AtomicU32>,
    #[cfg(windows)]
    thread: Option<JoinHandle<()>>,
}

impl WinHookHandle {
    pub fn start(
        shared: Arc<HookSharedState>,
    ) -> Result<(Self, Receiver<HookMessage>), WinPlatformError> {
        let (tx, rx) = bounded::<HookMessage>(HOOK_CHANNEL_CAPACITY);

        #[cfg(windows)]
        {
            use windows::Win32::System::Threading::GetCurrentThreadId;

            let hook_tid = Arc::new(AtomicU32::new(0));
            let tid_out = Arc::clone(&hook_tid);
            let shared_thread = Arc::clone(&shared);
            let (init_tx, init_rx) = bounded::<Result<(), WinPlatformError>>(1);

            let handle = thread::Builder::new()
                .name("replacer-win-hook".to_string())
                .spawn(move || {
                    tid_out.store(unsafe { GetCurrentThreadId() }, Ordering::Release);
                    run_hook_message_loop(tx, shared_thread, init_tx);
                })
                .map_err(|e| WinPlatformError::HookInstall(e.to_string()))?;

            match init_rx.recv() {
                Ok(Ok(())) => Ok((
                    Self {
                        shared,
                        hook_tid,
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
                    Err(WinPlatformError::HookInstall(e.to_string()))
                }
            }
        }

        #[cfg(not(windows))]
        {
            let _ = (&shared, tx, rx);
            Err(WinPlatformError::UnsupportedPlatform)
        }
    }

    pub fn shared(&self) -> &Arc<HookSharedState> {
        &self.shared
    }
}

impl Drop for WinHookHandle {
    fn drop(&mut self) {
        #[cfg(windows)]
        {
            use windows::Win32::Foundation::{LPARAM, WPARAM};
            use windows::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};

            let tid = self.hook_tid.load(Ordering::Acquire);
            if tid != 0 {
                unsafe {
                    let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
                }
            }
            if let Some(handle) = self.thread.take() {
                let _ = handle.join();
            }
        }
    }
}

/// Evaluates whether a modifier state keystroke should update lock-free modifier flags.
#[cfg(windows)]
pub(crate) fn update_modifier_state(mods: &mut KeyboardModifiers, vk: u32, is_down: bool) -> bool {
    match vk {
        VK_LCONTROL_U32 => {
            mods.lctrl = is_down;
            true
        }
        VK_RCONTROL_U32 => {
            mods.rctrl = is_down;
            true
        }
        VK_CONTROL_U32 => {
            mods.lctrl = is_down;
            true
        }
        VK_LMENU_U32 => {
            mods.lalt = is_down;
            true
        }
        VK_RMENU_U32 => {
            mods.ralt = is_down;
            true
        }
        VK_MENU_U32 => {
            mods.lalt = is_down;
            true
        }
        VK_LSHIFT_U32 | VK_RSHIFT_U32 | VK_SHIFT_U32 => {
            mods.shift = is_down;
            true
        }
        VK_LWIN_U32 | VK_RWIN_U32 => {
            mods.win = is_down;
            true
        }
        _ => false,
    }
}

#[cfg(windows)]
struct HookThreadLocal {
    tx: Sender<HookMessage>,
    shared: Arc<HookSharedState>,
    mods: KeyboardModifiers,
    kb_hook: windows::Win32::UI::WindowsAndMessaging::HHOOK,
    mouse_hook: windows::Win32::UI::WindowsAndMessaging::HHOOK,
}

#[cfg(windows)]
thread_local! {
    static WIN_HOOK_TLS: std::cell::RefCell<Option<HookThreadLocal>> = const { std::cell::RefCell::new(None) };
}

#[cfg(windows)]
fn run_hook_message_loop(
    tx: Sender<HookMessage>,
    shared: Arc<HookSharedState>,
    init_tx: Sender<Result<(), WinPlatformError>>,
) {
    use windows::Win32::Foundation::HINSTANCE;
    use windows::Win32::System::SystemInformation::GetTickCount64;
    use windows::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, GetMessageW, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx,
        HHOOK, MSG, WH_KEYBOARD_LL, WH_MOUSE_LL,
    };

    let _ = GetTickCount64;

    let kb = match unsafe {
        SetWindowsHookExW(
            WH_KEYBOARD_LL,
            Some(ll_keyboard_proc),
            Some(HINSTANCE::default()),
            0,
        )
    } {
        Ok(h) => h,
        Err(err) => {
            let _ = init_tx.send(Err(WinPlatformError::HookInstall(format!(
                "SetWindowsHookExW(WH_KEYBOARD_LL): {err}"
            ))));
            return;
        }
    };

    let mouse = match unsafe {
        SetWindowsHookExW(
            WH_MOUSE_LL,
            Some(ll_mouse_proc),
            Some(HINSTANCE::default()),
            0,
        )
    } {
        Ok(h) => h,
        Err(err) => {
            unsafe {
                let _ = UnhookWindowsHookEx(kb);
            }
            let _ = init_tx.send(Err(WinPlatformError::HookInstall(format!(
                "SetWindowsHookExW(WH_MOUSE_LL): {err}"
            ))));
            return;
        }
    };

    WIN_HOOK_TLS.with(|cell| {
        *cell.borrow_mut() = Some(HookThreadLocal {
            tx,
            shared,
            mods: KeyboardModifiers::default(),
            kb_hook: kb,
            mouse_hook: mouse,
        });
    });

    let _ = init_tx.send(Ok(()));

    let mut msg = MSG::default();
    while unsafe { GetMessageW(&mut msg, None, 0, 0).as_bool() } {
        unsafe {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }

    WIN_HOOK_TLS.with(|cell| {
        if let Some(mut tls) = cell.borrow_mut().take() {
            if !tls.kb_hook.0.is_null() {
                unsafe {
                    let _ = UnhookWindowsHookEx(tls.kb_hook);
                }
                tls.kb_hook = HHOOK::default();
            }
            if !tls.mouse_hook.0.is_null() {
                unsafe {
                    let _ = UnhookWindowsHookEx(tls.mouse_hook);
                }
                tls.mouse_hook = HHOOK::default();
            }
            let _ = tls.tx.try_send(HookMessage::Shutdown);
        }
    });
}

#[cfg(windows)]
unsafe extern "system" fn ll_keyboard_proc(
    code: i32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::LRESULT;
    use windows::Win32::System::SystemInformation::GetTickCount64;
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, HHOOK, KBDLLHOOKSTRUCT, WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP,
    };

    if code < 0 {
        return CallNextHookEx(Some(HHOOK::default()), code, wparam, lparam);
    }

    let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
    if kb.dwExtraInfo == SELF_INJECTED_EXTRA_INFO {
        return CallNextHookEx(Some(HHOOK::default()), code, wparam, lparam);
    }

    let msg = wparam.0 as u32;
    let is_down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
    let is_up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
    if !is_down && !is_up {
        return CallNextHookEx(Some(HHOOK::default()), code, wparam, lparam);
    }

    let mut suppress = false;

    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        WIN_HOOK_TLS.with(|cell| {
            if let Ok(mut guard) = cell.try_borrow_mut() {
                let Some(tls) = guard.as_mut() else {
                    return;
                };

                let vk = kb.vkCode;
                if update_modifier_state(&mut tls.mods, vk, is_down) {
                    return;
                }
                if !is_down {
                    return;
                }

                let hkl = foreground_hkl_raw();
                let layout_has_altgr = layout_supports_altgr(hkl);
                let produces_char = if tls.mods.ralt {
                    translate_vk_to_chars(vk, kb.scanCode, hkl, tls.mods).is_some()
                } else {
                    false
                };

                let target_vk = tls.shared.pause_vk.load(Ordering::Relaxed);
                if should_trigger_pause_shortcut(vk, target_vk, hkl, tls.mods, produces_char) {
                    let prev = tls.shared.paused.load(Ordering::Acquire);
                    let next = !prev;
                    tls.shared.paused.store(next, Ordering::Release);
                    let _ = tls.tx.try_send(HookMessage::PauseToggled { paused: next });
                    suppress = true;
                    return;
                }

                if tls.shared.paused.load(Ordering::Relaxed) {
                    return;
                }

                // Never hijack genuine Ctrl/Win shortcuts (Ctrl+C, Ctrl+V, Win+R, etc.)
                let is_altgr = is_altgr_chord(layout_has_altgr, tls.mods, produces_char);
                if !is_altgr && (tls.mods.ctrl_down() || tls.mods.win) {
                    return;
                }

                let is_suggestion_accept = !is_altgr
                    && tls.shared.suggestions_visible.load(Ordering::Relaxed)
                    && (vk == VK_TAB_U32
                        || (tls.mods.lalt
                            && !tls.mods.ralt
                            && !tls.mods.shift
                            && matches!(vk, VK_1_U32 | VK_2_U32 | VK_3_U32)));

                let is_immediate_undo =
                    vk == VK_BACK_U32 && tls.shared.undo_armed.load(Ordering::Relaxed);

                let suppress_now = is_suggestion_accept || is_immediate_undo;
                suppress = suppress_now;

                let event = HookMessage::KeyDown {
                    vk,
                    scan: kb.scanCode,
                    flags: kb.flags.0,
                    mods: tls.mods,
                    already_committed_to_os: !suppress_now,
                    timestamp_ms: GetTickCount64(),
                };
                if tls.tx.try_send(event).is_err() {
                    tls.shared.dropped_events.fetch_add(1, Ordering::Relaxed);
                }
            }
        });
    }));

    if suppress {
        LRESULT(1)
    } else {
        CallNextHookEx(Some(HHOOK::default()), code, wparam, lparam)
    }
}

#[cfg(windows)]
unsafe extern "system" fn ll_mouse_proc(
    code: i32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, HHOOK, WM_LBUTTONDOWN, WM_MBUTTONDOWN, WM_RBUTTONDOWN,
    };

    if code >= 0 {
        let msg = wparam.0 as u32;
        if matches!(msg, WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN) {
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                WIN_HOOK_TLS.with(|cell| {
                    if let Ok(mut guard) = cell.try_borrow_mut() {
                        if let Some(tls) = guard.as_mut() {
                            if tls.tx.try_send(HookMessage::MouseOrFocusReset).is_err() {
                                tls.shared.dropped_events.fetch_add(1, Ordering::Relaxed);
                            }
                        }
                    }
                });
            }));
        }
    }
    CallNextHookEx(Some(HHOOK::default()), code, wparam, lparam)
}
