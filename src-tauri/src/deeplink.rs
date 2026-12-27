use std::sync::Arc;
use tauri::{Emitter, Manager};
use tracing::warn;

const MAX_LICENSE_KEY_LEN: usize = 2048;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeepLinkAction {
    Activate { key: String },
    Open { page: Option<String> },
    Noop,
}

fn decode_percent(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut idx = 0;
    while idx < bytes.len() {
        if bytes[idx] == b'%' && idx + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[idx + 1..idx + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    idx += 3;
                    continue;
                }
            }
        }
        out.push(bytes[idx]);
        idx += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn parse_deeplink(raw: &str) -> Option<DeepLinkAction> {
    let trimmed = raw.trim();
    let rest = trimmed.strip_prefix("replacer://")?;
    let (route_part, query_part) = match rest.split_once('?') {
        Some((route, q)) => (route.trim_matches('/'), Some(q)),
        None => (rest.trim_matches('/'), None),
    };

    let mut params = std::collections::HashMap::new();
    if let Some(q) = query_part {
        for pair in q.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                params.insert(k.to_ascii_lowercase(), decode_percent(v));
            }
        }
    }

    match route_part.to_ascii_lowercase().as_str() {
        "activate" => {
            let key = params.get("key")?.trim().to_string();
            if key.is_empty() || key.len() > MAX_LICENSE_KEY_LEN {
                return None;
            }
            Some(DeepLinkAction::Activate { key })
        }
        "open" | "" => Some(DeepLinkAction::Open {
            page: params.get("page").cloned(),
        }),
        "noop" => Some(DeepLinkAction::Noop),
        _ => None,
    }
}

pub fn extract_deeplink_from_args() -> Option<String> {
    std::env::args()
        .skip(1)
        .find(|arg| arg.trim_start().starts_with("replacer://"))
}

pub fn handle_deeplink(app: &tauri::AppHandle, raw_uri: &str) {
    let Some(action) = parse_deeplink(raw_uri) else {
        return;
    };

    match action {
        DeepLinkAction::Noop => {}
        DeepLinkAction::Open { page } => {
            focus_main_window(app);
            if let Some(p) = page {
                let _ = app.emit("replacer://navigate", p);
            }
        }
        DeepLinkAction::Activate { key } => {
            focus_main_window(app);
            let state = app.state::<crate::commands::AppState>();
            let outcome = match state.storage.lock() {
                Ok(storage) => storage.activate_license(&key).map_err(|e| e.to_string()),
                Err(_) => Err("Local license storage lock unavailable.".to_string()),
            };
            match outcome {
                Ok(status) => {
                    let user_paused = state
                        .storage
                        .lock()
                        .ok()
                        .and_then(|s| s.get_settings().ok())
                        .map(|s| s.paused)
                        .unwrap_or(false);
                    let effective_paused = user_paused || !status.is_unlocked();
                    state
                        .paused
                        .store(effective_paused, std::sync::atomic::Ordering::Release);
                    #[cfg(windows)]
                    state.push_control(replacer_platform_win::EngineControl::SetPaused(
                        effective_paused,
                    ));
                    #[cfg(target_os = "macos")]
                    state.push_mac_control(replacer_platform_mac::MacEngineControl::SetPaused(
                        effective_paused,
                    ));
                    let _ = app.emit("replacer://pause-changed", effective_paused);
                    crate::tray::refresh_tray_menu(app);
                    let _ = app.emit("entitlement_changed", &status);
                    state
                        .entitlement_scheduler
                        .trigger_now(crate::entitlement::ReevalTrigger::Manual);
                    let _ = app.emit("replacer://deep-link-license", &status);
                    let _ = app.emit("replacer://navigate", "preferences");
                }
                Err(err) => {
                    let _ = app.emit("replacer://deep-link-error", err);
                    let _ = app.emit("replacer://navigate", "preferences");
                }
            }
        }
    }
}

fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg(windows)]
const PIPE_NAME: windows::core::PCWSTR = windows::core::w!(r"\\.\pipe\dev.nips.replacer.ipc");

/// If another instance is already running, sends `uri_or_default` over local OS IPC and returns `true`.
pub fn try_forward_to_running_instance(arg: Option<&str>, minimized: bool) -> bool {
    let payload = arg.map(str::to_string).unwrap_or_else(|| {
        if minimized {
            "replacer://noop"
        } else {
            "replacer://open"
        }
        .to_string()
    });

    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{CloseHandle, GENERIC_WRITE, INVALID_HANDLE_VALUE};
        use windows::Win32::Storage::FileSystem::{
            CreateFileW, WriteFile, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_NONE, OPEN_EXISTING,
        };

        let handle = match unsafe {
            CreateFileW(
                PIPE_NAME,
                GENERIC_WRITE.0,
                FILE_SHARE_NONE,
                None,
                OPEN_EXISTING,
                FILE_ATTRIBUTE_NORMAL,
                None,
            )
        } {
            Ok(h) if h != INVALID_HANDLE_VALUE => h,
            _ => return false,
        };

        let mut written = 0u32;
        let _ = unsafe { WriteFile(handle, Some(payload.as_bytes()), Some(&mut written), None) };
        unsafe {
            let _ = CloseHandle(handle);
        }
        true
    }

    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::net::UnixStream;

        let path = unix_socket_path();
        if let Ok(mut stream) = UnixStream::connect(&path) {
            let _ = stream.write_all(payload.as_bytes());
            return true;
        }
        false
    }

    #[cfg(not(any(windows, unix)))]
    {
        let _ = payload;
        false
    }
}

/// Starts background local IPC listener so future `replacer://` launches reach this running app.
pub fn spawn_ipc_listener(app: tauri::AppHandle) {
    let app = Arc::new(app);

    #[cfg(windows)]
    {
        std::thread::Builder::new()
            .name("replacer-ipc".to_string())
            .spawn(move || {
                use windows::Win32::Foundation::{
                    CloseHandle, ERROR_PIPE_CONNECTED, INVALID_HANDLE_VALUE,
                };
                use windows::Win32::Storage::FileSystem::{
                    ReadFile, FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_INBOUND,
                };
                use windows::Win32::System::Pipes::{
                    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PIPE_READMODE_BYTE,
                    PIPE_TYPE_BYTE, PIPE_WAIT,
                };

                loop {
                    let pipe = unsafe {
                        CreateNamedPipeW(
                            PIPE_NAME,
                            PIPE_ACCESS_INBOUND | FILE_FLAG_FIRST_PIPE_INSTANCE,
                            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                            1,
                            0,
                            8192,
                            0,
                            None,
                        )
                    };
                    if pipe == INVALID_HANDLE_VALUE {
                        warn!("failed to create single-instance pipe");
                        break;
                    }

                    let connected = unsafe { ConnectNamedPipe(pipe, None) };
                    let ok = connected.is_ok()
                        || windows::core::Error::from_thread().code()
                            == ERROR_PIPE_CONNECTED.to_hresult();

                    if ok {
                        let mut buf = [0u8; 8192];
                        let mut read = 0u32;
                        if unsafe { ReadFile(pipe, Some(&mut buf), Some(&mut read), None) }.is_ok()
                            && read > 0
                        {
                            let raw = String::from_utf8_lossy(&buf[..read as usize]).into_owned();
                            handle_deeplink(&app, &raw);
                        }
                        unsafe {
                            let _ = DisconnectNamedPipe(pipe);
                        }
                    }

                    unsafe {
                        let _ = CloseHandle(pipe);
                    }
                }
            })
            .ok();
    }

    #[cfg(unix)]
    {
        std::thread::Builder::new()
            .name("replacer-ipc".to_string())
            .spawn(move || {
                use std::io::Read;
                use std::os::unix::fs::PermissionsExt;
                use std::os::unix::net::UnixListener;

                let path = unix_socket_path();
                if let Some(parent) = path.parent() {
                    let _ = std::fs::create_dir_all(parent);
                    let _ =
                        std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700));
                }
                let _ = std::fs::remove_file(&path);
                let Ok(listener) = UnixListener::bind(&path) else {
                    warn!(
                        "failed to bind single-instance socket at {}",
                        path.display()
                    );
                    return;
                };
                let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
                for stream in listener.incoming().flatten() {
                    let mut stream = stream;
                    let mut buf = String::new();
                    if stream.read_to_string(&mut buf).is_ok() && !buf.is_empty() {
                        handle_deeplink(&app, &buf);
                    }
                }
            })
            .ok();
    }
}

#[cfg(unix)]
fn unix_socket_path() -> std::path::PathBuf {
    if let Some(runtime_dir) = std::env::var_os("XDG_RUNTIME_DIR") {
        let dir = std::path::PathBuf::from(runtime_dir).join("dev.nips.replacer");
        return dir.join("ipc.sock");
    }
    if let Some(home) = std::env::var_os("HOME") {
        let dir = std::path::PathBuf::from(home)
            .join(".local")
            .join("share")
            .join("dev.nips.replacer");
        return dir.join("ipc.sock");
    }
    std::env::temp_dir()
        .join("dev.nips.replacer")
        .join("ipc.sock")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_activate_and_open_deeplinks() {
        assert_eq!(
            parse_deeplink("replacer://activate?key=RPL1.abc_def.sig123"),
            Some(DeepLinkAction::Activate {
                key: "RPL1.abc_def.sig123".to_string()
            })
        );
        assert_eq!(
            parse_deeplink("replacer://open?page=preferences"),
            Some(DeepLinkAction::Open {
                page: Some("preferences".to_string())
            })
        );
        assert_eq!(
            parse_deeplink("replacer://activate?key=RPL1.test%2Ekey.sig"),
            Some(DeepLinkAction::Activate {
                key: "RPL1.test.key.sig".to_string()
            })
        );
        assert_eq!(parse_deeplink("https://replacer.space"), None);
        let oversized = format!(
            "replacer://activate?key={}",
            "A".repeat(MAX_LICENSE_KEY_LEN + 1)
        );
        assert_eq!(parse_deeplink(&oversized), None);
    }
}
