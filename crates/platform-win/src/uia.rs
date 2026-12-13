#[cfg(windows)]
use std::time::Duration;

#[cfg(windows)]
use std::path::Path;
#[cfg(windows)]
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(windows)]
use std::sync::Arc;
#[cfg(windows)]
use std::thread;

use crate::altgr::KeyboardModifiers;

/// Screen coordinates of the active text caret in pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CaretRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// Snapshot of the active target window and input control.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ForegroundContext {
    pub app_id: String,
    pub hkl_raw: isize,
    pub is_password_field: bool,
}

#[cfg(windows)]
type CaretRectTuple = (i32, i32, i32, i32);

#[cfg(windows)]
enum UiaJob {
    CheckPassword {
        reply: crossbeam_channel::Sender<bool>,
    },
    QueryCaret {
        reply: crossbeam_channel::Sender<Option<CaretRectTuple>>,
    },
    Shutdown,
}

/// Inspects foreground window executable, HKL keyboard layout, UIA IsPassword, and caret rect.
pub struct ContextInspector {
    #[cfg(windows)]
    uia_tx: Option<crossbeam_channel::Sender<UiaJob>>,
    #[cfg(windows)]
    uia_busy: Arc<AtomicBool>,
    #[cfg(windows)]
    last_pw_hwnd: isize,
    #[cfg(windows)]
    last_pw_checked_at: Option<std::time::Instant>,
    #[cfg(windows)]
    last_pw_result: bool,
}

impl Default for ContextInspector {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(windows)]
impl Drop for ContextInspector {
    fn drop(&mut self) {
        if let Some(ref tx) = self.uia_tx {
            let _ = tx.try_send(UiaJob::Shutdown);
        }
    }
}

impl ContextInspector {
    pub fn new() -> Self {
        #[cfg(windows)]
        {
            let uia_busy = Arc::new(AtomicBool::new(false));
            let busy_clone = Arc::clone(&uia_busy);
            let (tx, rx) = crossbeam_channel::bounded::<UiaJob>(8);
            let spawned = thread::Builder::new()
                .name("replacer-uia-sta".to_string())
                .spawn(move || uia_worker_loop(rx, busy_clone));
            let uia_tx = spawned.ok().map(|_| tx);
            Self {
                uia_tx,
                uia_busy,
                last_pw_hwnd: 0,
                last_pw_checked_at: None,
                last_pw_result: false,
            }
        }
        #[cfg(not(windows))]
        {
            Self {}
        }
    }

    pub fn query_foreground_context(&mut self) -> ForegroundContext {
        #[cfg(windows)]
        {
            use windows::Win32::UI::Input::KeyboardAndMouse::GetKeyboardLayout;
            use windows::Win32::UI::WindowsAndMessaging::{
                GetForegroundWindow, GetWindowThreadProcessId,
            };

            let hwnd = unsafe { GetForegroundWindow() };
            if hwnd.0.is_null() {
                return ForegroundContext::default();
            }
            let hwnd_val = hwnd.0 as isize;
            let mut pid = 0u32;
            let tid = unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
            let hkl_raw = unsafe { GetKeyboardLayout(tid).0 as isize };
            let app_id = query_process_basename(pid);
            let is_password_field = self.check_password_cached(hwnd, hwnd_val);

            ForegroundContext {
                app_id,
                hkl_raw,
                is_password_field,
            }
        }
        #[cfg(not(windows))]
        {
            ForegroundContext::default()
        }
    }

    pub fn query_caret_rect(&self) -> Option<CaretRect> {
        #[cfg(windows)]
        {
            if let Some(ref tx) = self.uia_tx {
                if !self.uia_busy.load(Ordering::Acquire) {
                    let (reply_tx, reply_rx) = crossbeam_channel::bounded(1);
                    if tx.try_send(UiaJob::QueryCaret { reply: reply_tx }).is_ok() {
                        if let Ok(Some((x, y, width, height))) =
                            reply_rx.recv_timeout(Duration::from_millis(20))
                        {
                            return Some(CaretRect {
                                x,
                                y,
                                width,
                                height,
                            });
                        }
                    }
                }
            }
            query_gui_caret_fallback()
        }
        #[cfg(not(windows))]
        {
            None
        }
    }

    #[cfg(windows)]
    fn check_password_cached(
        &mut self,
        hwnd: windows::Win32::Foundation::HWND,
        hwnd_val: isize,
    ) -> bool {
        let now = std::time::Instant::now();
        if hwnd_val == self.last_pw_hwnd {
            if let Some(prev) = self.last_pw_checked_at {
                if now.duration_since(prev) < Duration::from_millis(200) {
                    return self.last_pw_result;
                }
            }
        }

        let mut is_pw = false;
        if let Some(ref tx) = self.uia_tx {
            if !self.uia_busy.load(Ordering::Acquire) {
                let (reply_tx, reply_rx) = crossbeam_channel::bounded(1);
                if tx
                    .try_send(UiaJob::CheckPassword { reply: reply_tx })
                    .is_ok()
                {
                    if let Ok(ans) = reply_rx.recv_timeout(Duration::from_millis(20)) {
                        is_pw = ans;
                    }
                }
            }
        }
        let _ = hwnd;
        self.last_pw_hwnd = hwnd_val;
        self.last_pw_checked_at = Some(now);
        self.last_pw_result = is_pw;
        is_pw
    }
}

/// Non-destructive virtual-key translation using `ToUnicodeEx` (`DO_NOT_CHANGE_STATE`).
pub fn translate_vk_to_chars(
    vk: u32,
    scan: u32,
    hkl_raw: isize,
    mods: KeyboardModifiers,
) -> Option<String> {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            GetKeyState, ToUnicodeEx, HKL, VK_CAPITAL, VK_CONTROL, VK_LCONTROL, VK_LMENU, VK_MENU,
            VK_RCONTROL, VK_RMENU, VK_SHIFT,
        };

        const DO_NOT_CHANGE_STATE: u32 = 0x04;
        let mut state = [0u8; 256];
        if mods.shift {
            state[VK_SHIFT.0 as usize] |= 0x80;
        }
        if mods.lctrl {
            state[VK_LCONTROL.0 as usize] |= 0x80;
            state[VK_CONTROL.0 as usize] |= 0x80;
        }
        if mods.rctrl {
            state[VK_RCONTROL.0 as usize] |= 0x80;
            state[VK_CONTROL.0 as usize] |= 0x80;
        }
        if mods.lalt {
            state[VK_LMENU.0 as usize] |= 0x80;
            state[VK_MENU.0 as usize] |= 0x80;
        }
        if mods.ralt {
            state[VK_RMENU.0 as usize] |= 0x80;
            state[VK_MENU.0 as usize] |= 0x80;
        }

        let caps = unsafe { GetKeyState(i32::from(VK_CAPITAL.0)) as u16 };
        if (caps & 0x0001) != 0 {
            state[VK_CAPITAL.0 as usize] |= 0x01;
        }

        let mut utf16 = [0u16; 16];
        let hkl = HKL(hkl_raw as *mut core::ffi::c_void);
        let rc =
            unsafe { ToUnicodeEx(vk, scan, &state, &mut utf16, DO_NOT_CHANGE_STATE, Some(hkl)) };
        if rc <= 0 {
            return None;
        }
        let len = usize::try_from(rc).ok()?.min(utf16.len());
        let text = String::from_utf16_lossy(&utf16[..len]);
        if text.is_empty() {
            None
        } else {
            Some(text)
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (vk, scan, hkl_raw, mods);
        None
    }
}

/// Returns the active foreground keyboard layout handle (`HKL`) without allocating.
pub fn foreground_hkl_raw() -> isize {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Input::KeyboardAndMouse::GetKeyboardLayout;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetForegroundWindow, GetWindowThreadProcessId,
        };
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd.0.is_null() {
            return 0;
        }
        let tid = unsafe { GetWindowThreadProcessId(hwnd, None) };
        unsafe { GetKeyboardLayout(tid).0 as isize }
    }
    #[cfg(not(windows))]
    {
        0
    }
}

#[cfg(windows)]
fn query_process_basename(pid: u32) -> String {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    if pid == 0 {
        return String::new();
    }
    let Ok(handle) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }) else {
        return String::new();
    };
    let mut buf = vec![0u16; 512];
    let mut len = buf.len() as u32;
    let ok = unsafe {
        QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok()
    };
    unsafe {
        let _ = CloseHandle(handle);
    }
    if !ok || len == 0 {
        return String::new();
    }
    let full = String::from_utf16_lossy(&buf[..len as usize]);
    Path::new(&full)
        .file_name()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

#[cfg(windows)]
fn looks_like_password_label(label: &str) -> bool {
    let lower = label.to_ascii_lowercase();
    lower.contains("password")
        || lower.contains("passcode")
        || lower.contains("passphrase")
        || lower.contains("pin code")
        || lower.contains("secret key")
}

#[cfg(windows)]
fn uia_worker_loop(rx: crossbeam_channel::Receiver<UiaJob>, busy: Arc<AtomicBool>) {
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let uia: Option<IUIAutomation> =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok();

        while let Ok(job) = rx.recv() {
            match job {
                UiaJob::Shutdown => break,
                UiaJob::CheckPassword { reply } => {
                    busy.store(true, Ordering::Release);
                    let res = query_uia_is_password(uia.as_ref());
                    busy.store(false, Ordering::Release);
                    let _ = reply.try_send(res);
                }
                UiaJob::QueryCaret { reply } => {
                    busy.store(true, Ordering::Release);
                    let res = query_uia_caret_rect(uia.as_ref());
                    busy.store(false, Ordering::Release);
                    let _ = reply.try_send(res);
                }
            }
        }

        drop(uia);
        CoUninitialize();
    }
}

#[cfg(windows)]
unsafe fn query_uia_is_password(
    uia: Option<&windows::Win32::UI::Accessibility::IUIAutomation>,
) -> bool {
    let Some(uia) = uia else {
        return false;
    };
    let Ok(elem) = uia.GetFocusedElement() else {
        return false;
    };
    if elem
        .CurrentIsPassword()
        .map(|b| b.as_bool())
        .unwrap_or(false)
    {
        return true;
    }
    if let Ok(name) = elem.CurrentName() {
        if looks_like_password_label(&name.to_string()) {
            return true;
        }
    }
    if let Ok(auto_id) = elem.CurrentAutomationId() {
        if looks_like_password_label(&auto_id.to_string()) {
            return true;
        }
    }
    false
}

#[cfg(windows)]
unsafe fn query_uia_caret_rect(
    uia: Option<&windows::Win32::UI::Accessibility::IUIAutomation>,
) -> Option<CaretRectTuple> {
    use windows::core::Interface;
    use windows::Win32::System::Ole::SafeArrayDestroy;
    use windows::Win32::UI::Accessibility::{
        IUIAutomationTextPattern, TextUnit_Character, UIA_TextPatternId,
    };

    let uia = uia?;
    let elem = uia.GetFocusedElement().ok()?;
    let fallback_elem_rect = elem.CurrentBoundingRectangle().ok();

    if let Ok(pat_unk) = elem.GetCurrentPattern(UIA_TextPatternId) {
        if let Ok(text_pat) = pat_unk.cast::<IUIAutomationTextPattern>() {
            if let Ok(sel) = text_pat.GetSelection() {
                if sel.Length().unwrap_or(0) > 0 {
                    if let Ok(range) = sel.GetElement(0) {
                        let mut rect = None;
                        if let Ok(sa_ptr) = range.GetBoundingRectangles() {
                            rect = extract_last_rect_from_safearray(sa_ptr);
                            let _ = SafeArrayDestroy(sa_ptr);
                        }
                        if rect.is_none() && range.ExpandToEnclosingUnit(TextUnit_Character).is_ok()
                        {
                            if let Ok(sa_ptr) = range.GetBoundingRectangles() {
                                rect = extract_last_rect_from_safearray(sa_ptr);
                                let _ = SafeArrayDestroy(sa_ptr);
                            }
                        }
                        if let Some((x, y, w, raw_h)) = rect {
                            if raw_h > 44 {
                                let line_y = (y + raw_h - 24).max(y);
                                return Some((x, line_y, w.max(4), 20));
                            }
                            return Some((x, y, w.max(4), raw_h.max(16)));
                        }
                    }
                }
            }
        }
    }

    if let Some(r) = fallback_elem_rect {
        if r.bottom > r.top && r.right > r.left {
            return Some((r.left + 12, (r.bottom - 24).max(r.top), 8, 20));
        }
    }
    None
}

#[cfg(windows)]
unsafe fn extract_last_rect_from_safearray(
    sa_ptr: *mut windows::Win32::System::Com::SAFEARRAY,
) -> Option<CaretRectTuple> {
    use windows::Win32::System::Ole::{
        SafeArrayAccessData, SafeArrayGetLBound, SafeArrayGetUBound, SafeArrayUnaccessData,
    };

    if sa_ptr.is_null() {
        return None;
    }
    let mut out = None;
    if let (Ok(lb), Ok(ub)) = (SafeArrayGetLBound(sa_ptr, 1), SafeArrayGetUBound(sa_ptr, 1)) {
        let len = usize::try_from(ub - lb + 1).ok()?;
        if len >= 4 {
            let mut data_ptr: *mut core::ffi::c_void = std::ptr::null_mut();
            if SafeArrayAccessData(sa_ptr, &mut data_ptr).is_ok() && !data_ptr.is_null() {
                let coords = std::slice::from_raw_parts(data_ptr as *const f64, len);
                let chunks = len / 4;
                for idx in (0..chunks).rev() {
                    let base = idx * 4;
                    let x = coords[base].round() as i32;
                    let y = coords[base + 1].round() as i32;
                    let w = coords[base + 2].round() as i32;
                    let h = coords[base + 3].round() as i32;
                    if h > 0 {
                        out = Some((x, y, w, h));
                        break;
                    }
                }
                let _ = SafeArrayUnaccessData(sa_ptr);
            }
        }
    }
    out
}

#[cfg(windows)]
fn query_gui_caret_fallback() -> Option<CaretRect> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId, GUITHREADINFO,
    };

    let fg = unsafe { GetForegroundWindow() };
    if fg.0.is_null() {
        return None;
    }
    let tid = unsafe { GetWindowThreadProcessId(fg, None) };
    let mut info = GUITHREADINFO {
        cbSize: u32::try_from(std::mem::size_of::<GUITHREADINFO>()).unwrap_or(0),
        ..Default::default()
    };
    if unsafe { GetGUIThreadInfo(tid, &mut info).is_err() } {
        return None;
    }
    if info.hwndCaret.0.is_null() {
        return None;
    }
    let mut pt = POINT {
        x: info.rcCaret.left,
        y: info.rcCaret.top,
    };
    if !unsafe { ClientToScreen(info.hwndCaret, &mut pt).as_bool() } {
        return None;
    }
    let height = (info.rcCaret.bottom - info.rcCaret.top).max(16);
    let width = (info.rcCaret.right - info.rcCaret.left).max(2);
    Some(CaretRect {
        x: pt.x,
        y: pt.y,
        width,
        height,
    })
}
