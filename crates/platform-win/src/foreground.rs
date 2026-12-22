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

/// Lightweight metadata for a visible running desktop application.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunningAppInfo {
    pub app_id: String,
    pub display_name: String,
    pub is_active: bool,
}

/// Enumerates visible top-level GUI windows, resolving `ApplicationFrameHost.exe`
/// to the real child UWP executable name and deduplicating by normalized `app_id`.
#[cfg(windows)]
pub fn list_running_apps() -> Vec<RunningAppInfo> {
    use std::collections::HashMap;
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetWindowTextLengthW, GetWindowTextW, IsWindowVisible,
    };

    struct ScanState {
        fg_hwnd: HWND,
        by_id: HashMap<String, RunningAppInfo>,
    }

    unsafe extern "system" fn enum_top_level(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        let title_len = GetWindowTextLengthW(hwnd);
        if title_len <= 0 {
            return BOOL(1);
        }
        let state = &mut *(lparam.0 as *mut ScanState);
        let Some(app_id) = resolve_hwnd_app_key(hwnd) else {
            return BOOL(1);
        };
        // Skip empty or host-only shell noise.
        if app_id.is_empty()
            || matches!(
                app_id.as_str(),
                "textinputhost.exe"
                    | "searchhost.exe"
                    | "shellexperiencehost.exe"
                    | "startmenuexperiencehost.exe"
            )
        {
            return BOOL(1);
        }

        let mut buf = vec![0u16; usize::try_from(title_len).unwrap_or(0).saturating_add(1)];
        let copied = GetWindowTextW(hwnd, &mut buf);
        let raw_title = if copied > 0 {
            String::from_utf16_lossy(&buf[..usize::try_from(copied).unwrap_or(0)])
        } else {
            String::new()
        };
        let display_name = derive_display_name(&app_id, &raw_title);
        let is_active = hwnd == state.fg_hwnd;

        state
            .by_id
            .entry(app_id.clone())
            .and_modify(|existing| {
                if is_active {
                    existing.is_active = true;
                }
            })
            .or_insert(RunningAppInfo {
                app_id,
                display_name,
                is_active,
            });
        BOOL(1)
    }

    let fg_hwnd = unsafe { GetForegroundWindow() };
    let mut scan = ScanState {
        fg_hwnd,
        by_id: HashMap::new(),
    };
    unsafe {
        let _ = EnumWindows(
            Some(enum_top_level),
            LPARAM(&mut scan as *mut ScanState as isize),
        );
    }

    let mut apps: Vec<RunningAppInfo> = scan.by_id.into_values().collect();
    apps.sort_by(|a, b| {
        b.is_active.cmp(&a.is_active).then_with(|| {
            a.display_name
                .to_lowercase()
                .cmp(&b.display_name.to_lowercase())
        })
    });
    apps
}

#[cfg(not(windows))]
pub fn list_running_apps() -> Vec<RunningAppInfo> {
    Vec::new()
}

fn derive_display_name(app_id: &str, window_title: &str) -> String {
    let stem = app_id.strip_suffix(".exe").unwrap_or(app_id);
    if !stem.is_empty()
        && stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        let mut chars = stem.chars();
        if let Some(first) = chars.next() {
            let mut label = String::with_capacity(stem.len());
            label.push(first.to_ascii_uppercase());
            label.push_str(chars.as_str());
            return label;
        }
    }
    let trimmed = window_title.trim();
    if !trimmed.is_empty() {
        return trimmed.chars().take(48).collect();
    }
    app_id.to_string()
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
