use crate::error::WinPlatformError;

#[cfg(windows)]
use crate::events::SELF_INJECTED_EXTRA_INFO;

/// Emits `count` synthetic `VK_BACK` key presses marked with `SELF_INJECTED_EXTRA_INFO`.
pub fn send_backspaces(count: usize) -> Result<(), WinPlatformError> {
    if count == 0 {
        return Ok(());
    }
    #[cfg(windows)]
    {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_BACK,
        };

        let mut inputs = Vec::with_capacity(count * 2);
        for _ in 0..count {
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_BACK,
                        wScan: 0,
                        dwFlags: Default::default(),
                        time: 0,
                        dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                    },
                },
            });
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_BACK,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                    },
                },
            });
        }
        send_inputs_slice(&inputs)
    }
    #[cfg(not(windows))]
    {
        Err(WinPlatformError::UnsupportedPlatform)
    }
}

/// Emits Unicode keystroke events marked with `SELF_INJECTED_EXTRA_INFO`.
pub fn send_unicode_text(text: &str) -> Result<(), WinPlatformError> {
    if text.is_empty() {
        return Ok(());
    }
    #[cfg(windows)]
    {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE,
            VIRTUAL_KEY, VK_RETURN,
        };

        let normalized = text.replace("\r\n", "\n");
        let mut inputs = Vec::with_capacity(normalized.len() * 2);

        for ch in normalized.chars() {
            if ch == '\n' {
                inputs.push(INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: VK_RETURN,
                            wScan: 0,
                            dwFlags: Default::default(),
                            time: 0,
                            dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                        },
                    },
                });
                inputs.push(INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: VK_RETURN,
                            wScan: 0,
                            dwFlags: KEYEVENTF_KEYUP,
                            time: 0,
                            dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                        },
                    },
                });
            } else {
                let mut buf = [0u16; 2];
                for unit in ch.encode_utf16(&mut buf) {
                    inputs.push(INPUT {
                        r#type: INPUT_KEYBOARD,
                        Anonymous: INPUT_0 {
                            ki: KEYBDINPUT {
                                wVk: VIRTUAL_KEY(0),
                                wScan: *unit,
                                dwFlags: KEYEVENTF_UNICODE,
                                time: 0,
                                dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                            },
                        },
                    });
                    inputs.push(INPUT {
                        r#type: INPUT_KEYBOARD,
                        Anonymous: INPUT_0 {
                            ki: KEYBDINPUT {
                                wVk: VIRTUAL_KEY(0),
                                wScan: *unit,
                                dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                                time: 0,
                                dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                            },
                        },
                    });
                }
            }
        }
        send_inputs_slice(&inputs)
    }
    #[cfg(not(windows))]
    {
        let _ = text;
        Err(WinPlatformError::UnsupportedPlatform)
    }
}

/// Emits `count` left-arrow presses marked with `SELF_INJECTED_EXTRA_INFO`.
pub fn send_left_arrows(count: usize) -> Result<(), WinPlatformError> {
    if count == 0 {
        return Ok(());
    }
    #[cfg(windows)]
    {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_LEFT,
        };

        let mut inputs = Vec::with_capacity(count * 2);
        for _ in 0..count {
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_LEFT,
                        wScan: 0,
                        dwFlags: Default::default(),
                        time: 0,
                        dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                    },
                },
            });
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_LEFT,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                    },
                },
            });
        }
        send_inputs_slice(&inputs)
    }
    #[cfg(not(windows))]
    {
        Err(WinPlatformError::UnsupportedPlatform)
    }
}

/// Reads plain UTF-16 text from the Windows clipboard (`{clipboard}` variable support).
pub fn read_clipboard_text() -> Option<String> {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HGLOBAL, HWND};
        use windows::Win32::System::DataExchange::{
            CloseClipboard, GetClipboardData, OpenClipboard,
        };
        use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

        const CF_UNICODETEXT_U32: u32 = 13;

        unsafe {
            if OpenClipboard(Some(HWND::default())).is_err() {
                return None;
            }
            let result = (|| {
                let handle = GetClipboardData(CF_UNICODETEXT_U32).ok()?;
                let hg = HGLOBAL(handle.0);
                let sz = GlobalSize(hg);
                if !(2..=4 * 1024 * 1024).contains(&sz) {
                    return None;
                }
                let ptr = GlobalLock(hg);
                if ptr.is_null() {
                    return None;
                }
                let u16_len = sz / 2;
                let slice = std::slice::from_raw_parts(ptr as *const u16, u16_len);
                let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
                let text = String::from_utf16_lossy(&slice[..end]);
                let _ = GlobalUnlock(hg);
                Some(text)
            })();
            let _ = CloseClipboard();
            result
        }
    }
    #[cfg(not(windows))]
    {
        None
    }
}

/// Pastes text over `Ctrl+V` (> 200 char path) and restores prior clipboard formats afterward.
pub fn paste_text_and_restore(text: &str) -> Result<(), WinPlatformError> {
    #[cfg(windows)]
    {
        use std::ptr::copy_nonoverlapping;
        use std::thread;
        use std::time::Duration;
        use windows::core::PCWSTR;
        use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND};
        use windows::Win32::System::DataExchange::{
            CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData, OpenClipboard,
            RegisterClipboardFormatW, SetClipboardData,
        };
        use windows::Win32::System::Memory::{
            GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE,
        };
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL, VK_V,
        };

        const CF_UNICODETEXT_U32: u32 = 13;

        let mut saved: Vec<(u32, Vec<u8>)> = Vec::new();
        unsafe {
            if OpenClipboard(Some(HWND::default())).is_ok() {
                let mut fmt = EnumClipboardFormats(0);
                while fmt != 0 {
                    if matches!(fmt, 1 | 7 | 13 | 16) || fmt >= 0xC000 {
                        if let Ok(h) = GetClipboardData(fmt) {
                            let hg = HGLOBAL(h.0);
                            let sz = GlobalSize(hg);
                            if sz > 0 && sz < 8 * 1024 * 1024 {
                                let ptr = GlobalLock(hg);
                                if !ptr.is_null() {
                                    let mut buf = vec![0u8; sz];
                                    copy_nonoverlapping(ptr as *const u8, buf.as_mut_ptr(), sz);
                                    saved.push((fmt, buf));
                                    let _ = GlobalUnlock(hg);
                                }
                            }
                        }
                    }
                    fmt = EnumClipboardFormats(fmt);
                }

                let _ = EmptyClipboard();

                let crlf_text = text.replace("\r\n", "\n").replace('\n', "\r\n");
                let wide: Vec<u16> = crlf_text.encode_utf16().chain(std::iter::once(0)).collect();
                let byte_len = wide.len() * 2;
                if let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, byte_len) {
                    let dst = GlobalLock(hmem);
                    if !dst.is_null() {
                        copy_nonoverlapping(wide.as_ptr() as *const u8, dst as *mut u8, byte_len);
                        let _ = GlobalUnlock(hmem);
                        let _ = SetClipboardData(CF_UNICODETEXT_U32, Some(HANDLE(hmem.0)));
                    }
                }

                let excl_name: Vec<u16> = "ExcludeClipboardContentFromMonitorProcessing\0"
                    .encode_utf16()
                    .collect();
                let excl_fmt = RegisterClipboardFormatW(PCWSTR(excl_name.as_ptr()));
                if excl_fmt != 0 {
                    if let Ok(h_excl) = GlobalAlloc(GMEM_MOVEABLE, 4) {
                        let dst = GlobalLock(h_excl);
                        if !dst.is_null() {
                            std::ptr::write_bytes(dst as *mut u8, 0, 4);
                            let _ = GlobalUnlock(h_excl);
                            let _ = SetClipboardData(excl_fmt, Some(HANDLE(h_excl.0)));
                        }
                    }
                }

                let _ = CloseClipboard();
            }
        }

        let paste_inputs = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_CONTROL,
                        wScan: 0,
                        dwFlags: Default::default(),
                        time: 0,
                        dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_V,
                        wScan: 0,
                        dwFlags: Default::default(),
                        time: 0,
                        dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_V,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_CONTROL,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: SELF_INJECTED_EXTRA_INFO,
                    },
                },
            },
        ];
        send_inputs_slice(&paste_inputs)?;

        thread::sleep(Duration::from_millis(90));

        unsafe {
            if OpenClipboard(Some(HWND::default())).is_ok() {
                let _ = EmptyClipboard();
                for (fmt, buf) in saved {
                    if let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, buf.len()) {
                        let dst = GlobalLock(hmem);
                        if !dst.is_null() {
                            copy_nonoverlapping(buf.as_ptr(), dst as *mut u8, buf.len());
                            let _ = GlobalUnlock(hmem);
                            let _ = SetClipboardData(fmt, Some(HANDLE(hmem.0)));
                        }
                    }
                }
                let _ = CloseClipboard();
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = text;
        Err(WinPlatformError::UnsupportedPlatform)
    }
}

#[cfg(windows)]
fn send_inputs_slice(
    inputs: &[windows::Win32::UI::Input::KeyboardAndMouse::INPUT],
) -> Result<(), WinPlatformError> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT};

    if inputs.is_empty() {
        return Ok(());
    }
    let cb_size = i32::try_from(std::mem::size_of::<INPUT>())
        .map_err(|_| WinPlatformError::SendInput("INPUT size overflow".to_string()))?;
    let sent = unsafe { SendInput(inputs, cb_size) };
    if usize::try_from(sent).unwrap_or(0) != inputs.len() {
        return Err(WinPlatformError::SendInput(format!(
            "sent {sent} of {} events",
            inputs.len()
        )));
    }
    Ok(())
}
