#[cfg(windows)]
use windows::core::{w, PCWSTR};
#[cfg(windows)]
use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
#[cfg(windows)]
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY,
    HKEY_CURRENT_USER, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE, REG_SZ,
};

#[cfg(windows)]
struct RegKeyGuard(HKEY);

#[cfg(windows)]
impl Drop for RegKeyGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = RegCloseKey(self.0);
        }
    }
}

/// Registers or removes OS sign-in auto-startup so Replacer launches silently into the tray (`--minimized`).
pub fn sync_launch_at_login(enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        sync_windows_run_entry(enabled)
    }
    #[cfg(target_os = "macos")]
    {
        sync_macos_launch_agent(enabled)
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = enabled;
        Ok(())
    }
}

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn sync_windows_run_entry(enabled: bool) -> Result<(), String> {
    let subkey = w!(r"Software\Microsoft\Windows\CurrentVersion\Run");
    let value_name = w!("Replacer");

    if enabled {
        let exe = std::env::current_exe().map_err(|e| format!("current_exe failed: {e}"))?;
        let command = format!("\"{}\" --minimized", exe.display());
        let wide = to_wide_null(&command);
        let bytes = unsafe {
            std::slice::from_raw_parts(
                wide.as_ptr().cast::<u8>(),
                wide.len() * std::mem::size_of::<u16>(),
            )
        };

        let mut hkey = HKEY::default();
        let rc = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                subkey,
                None,
                PCWSTR::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_SET_VALUE,
                None,
                &mut hkey,
                None,
            )
        };
        if rc != ERROR_SUCCESS {
            return Err(format!("RegCreateKeyExW failed: {:?}", rc));
        }
        let _guard = RegKeyGuard(hkey);
        let set_rc = unsafe { RegSetValueExW(hkey, value_name, None, REG_SZ, Some(bytes)) };
        if set_rc != ERROR_SUCCESS {
            return Err(format!("RegSetValueExW failed: {:?}", set_rc));
        }
        Ok(())
    } else {
        let mut hkey = HKEY::default();
        let rc =
            unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey, None, KEY_SET_VALUE, &mut hkey) };
        if rc == ERROR_FILE_NOT_FOUND {
            return Ok(());
        }
        if rc != ERROR_SUCCESS {
            return Err(format!("RegOpenKeyExW failed: {:?}", rc));
        }
        let _guard = RegKeyGuard(hkey);
        let del_rc = unsafe { RegDeleteValueW(hkey, value_name) };
        if del_rc != ERROR_SUCCESS && del_rc != ERROR_FILE_NOT_FOUND {
            return Err(format!("RegDeleteValueW failed: {:?}", del_rc));
        }
        Ok(())
    }
}

#[cfg(target_os = "macos")]
fn escape_xml(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

#[cfg(target_os = "macos")]
fn sync_macos_launch_agent(enabled: bool) -> Result<(), String> {
    let home = std::env::var_os("HOME")
        .ok_or_else(|| "HOME directory unavailable for LaunchAgents".to_string())?;
    let agents_dir = std::path::PathBuf::from(home)
        .join("Library")
        .join("LaunchAgents");
    let plist_path = agents_dir.join("dev.nips.replacer.plist");

    if !enabled {
        match std::fs::remove_file(&plist_path) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(format!("failed to remove LaunchAgent plist: {e}")),
        }
    }

    let exe = std::env::current_exe().map_err(|e| format!("current_exe failed: {e}"))?;
    let exe_xml = escape_xml(&exe.to_string_lossy());
    std::fs::create_dir_all(&agents_dir)
        .map_err(|e| format!("failed to create LaunchAgents directory: {e}"))?;

    let plist = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>dev.nips.replacer</string>
    <key>ProgramArguments</key>
    <array>
        <string>{exe_xml}</string>
        <string>--minimized</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <false/>
</dict>
</plist>
"#
    );

    std::fs::write(&plist_path, plist)
        .map_err(|e| format!("failed to write LaunchAgent plist: {e}"))?;
    Ok(())
}
