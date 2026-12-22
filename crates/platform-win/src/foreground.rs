//! Windows foreground application detection and `EVENT_SYSTEM_FOREGROUND` cache watcher.
//!
//! Resolves UWP apps hosted inside `ApplicationFrameHost.exe` by walking child windows
//! via `EnumChildWindows` to find the real child process executable name.

use std::sync::Arc;

use replacer_engine::profiles::{normalize_app_key, ForegroundAppCache};

/// Pure helper indicating whether an executable name is the UWP host frame.
pub fn is_uwp_frame_host(exe_name: &str) -> bool {
    normalize_app_key(exe_name) == "applicationframehost.exe"
}

/// Platform-neutral trait for querying the current foreground app identity.
pub trait ForegroundDetector: Send + Sync {
    /// Returns `(normalized_app_key, used_process_name_fallback)`.
    fn current_foreground_app(&self) -> Option<(String, bool)>;
}

/// Default Windows foreground detector.
#[derive(Debug, Default)]
pub struct WinForegroundDetector;

impl ForegroundDetector for WinForegroundDetector {
    fn current_foreground_app(&self) -> Option<(String, bool)> {
        #[cfg(windows)]
        {
            let hwnd = unsafe { windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow() };
            if hwnd.is_invalid() {
                return None;
            }
            resolve_hwnd_app_key(hwnd).map(|key| (key, false))
        }
        #[cfg(not(windows))]
        {
            None
        }
    }
}

#[cfg(windows)]
pub fn resolve_hwnd_app_key(hwnd: windows::Win32::Foundation::HWND) -> Option<String> {
    use windows::core::BOOL;
    use windows::Win32::UI::WindowsAndMessaging::{EnumChildWindows, GetWindowThreadProcessId};

    let mut host_pid = 0u32;
    unsafe {
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut host_pid));
    }
    let host_exe = process_exe_name(host_pid)?;
    if !is_uwp_frame_host(&host_exe) {
        return Some(normalize_app_key(&host_exe));
    }

    struct ChildSearch {
        host_pid: u32,
        found_exe: Option<String>,
    }

    unsafe extern "system" fn enum_child_proc(
        child: windows::Win32::Foundation::HWND,
        lparam: windows::Win32::Foundation::LPARAM,
    ) -> BOOL {
        let state = &mut *(lparam.0 as *mut ChildSearch);
        let mut child_pid = 0u32;
        let _ = GetWindowThreadProcessId(child, Some(&mut child_pid));
        if child_pid != 0 && child_pid != state.host_pid {
            if let Some(exe) = process_exe_name(child_pid) {
                if !is_uwp_frame_host(&exe) {
                    state.found_exe = Some(normalize_app_key(&exe));
                    return BOOL(0); // stop enumeration
                }
            }
        }
        BOOL(1)
    }

    let mut search = ChildSearch {
        host_pid,
        found_exe: None,
    };
    unsafe {
        let _ = EnumChildWindows(
            Some(hwnd),
            Some(enum_child_proc),
            windows::Win32::Foundation::LPARAM(&mut search as *mut ChildSearch as isize),
        );
    }

    search
        .found_exe
        .or_else(|| Some(normalize_app_key(&host_exe)))
}

#[cfg(windows)]
fn process_exe_name(pid: u32) -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    if pid == 0 {
        return None;
    }
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
    let mut buf = vec![0u16; 512];
    let mut len = u32::try_from(buf.len()).unwrap_or(512);
    let ok = unsafe {
        QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_FORMAT(0),
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
    };
    unsafe {
        let _ = CloseHandle(handle);
    }
    if ok.is_err() || len == 0 {
        return None;
    }
    let full = String::from_utf16_lossy(&buf[..usize::try_from(len).unwrap_or(0)]);
    std::path::Path::new(&full)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
}

/// Subscribes to `EVENT_SYSTEM_FOREGROUND` via `SetWinEventHook` and updates `cache`
/// asynchronously whenever the foreground window changes.
#[cfg(windows)]
pub fn start_foreground_watcher(cache: Arc<ForegroundAppCache>) {
    use std::sync::OnceLock;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
    use windows::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, GetMessageW, TranslateMessage, EVENT_SYSTEM_FOREGROUND, MSG,
        WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS,
    };

    static GLOBAL_CACHE: OnceLock<Arc<ForegroundAppCache>> = OnceLock::new();
    let _ = GLOBAL_CACHE.set(Arc::clone(&cache));

    // Seed immediately so the very first keystroke already has the active app cached.
    if let Some((key, fallback)) = WinForegroundDetector.current_foreground_app() {
        cache.update(key, fallback);
    }

    unsafe extern "system" fn on_foreground_event(
        _hook: HWINEVENTHOOK,
        _event: u32,
        hwnd: HWND,
        _id_object: i32,
        _id_child: i32,
        _event_thread: u32,
        _event_time: u32,
    ) {
        if let Some(cache) = GLOBAL_CACHE.get() {
            if hwnd.is_invalid() {
                cache.clear();
            } else if let Some(key) = resolve_hwnd_app_key(hwnd) {
                cache.update(key, false);
            } else {
                cache.clear();
            }
        }
    }

    let _ = std::thread::Builder::new()
        .name("replacer-win-fg-watcher".to_string())
        .spawn(move || unsafe {
            let hook = SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                None,
                Some(on_foreground_event),
                0,
                0,
                WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
            );
            if hook.is_invalid() {
                return;
            }
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            let _ = UnhookWinEvent(hook);
        });
}

#[cfg(not(windows))]
pub fn start_foreground_watcher(_cache: Arc<ForegroundAppCache>) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifies_uwp_application_frame_host() {
        assert!(is_uwp_frame_host("ApplicationFrameHost.exe"));
        assert!(is_uwp_frame_host("applicationframehost.exe"));
        assert!(!is_uwp_frame_host("code.exe"));
    }
}
