#[cfg(windows)]
use std::time::{Duration, Instant};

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
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct CaretQueryResult {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    exact: bool,
}

#[cfg(windows)]
enum UiaJob {
    CheckPassword {
        reply: crossbeam_channel::Sender<bool>,
    },
    QueryCaret {
        fg_hwnd: isize,
        focus_hwnd: isize,
        fg_bounds: Option<(i32, i32, i32, i32)>,
        reply: crossbeam_channel::Sender<Option<CaretQueryResult>>,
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
    last_pw_checked_at: Option<Instant>,
    #[cfg(windows)]
    last_pw_result: bool,
    #[cfg(windows)]
    last_caret_hwnd: isize,
    #[cfg(windows)]
    last_caret_rect: Option<CaretRect>,
    #[cfg(windows)]
    last_caret_at: Option<Instant>,
    #[cfg(windows)]
    last_caret_exact: bool,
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
                last_caret_hwnd: 0,
                last_caret_rect: None,
                last_caret_at: None,
                last_caret_exact: false,
            }
        }
        #[cfg(not(windows))]
        {
            Self {}
        }
    }

    pub fn reset_caret_cache(&mut self) {
        #[cfg(windows)]
        {
            self.last_caret_hwnd = 0;
            self.last_caret_rect = None;
            self.last_caret_at = None;
            self.last_caret_exact = false;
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

    pub fn query_caret_rect(&mut self) -> Option<CaretRect> {
        #[cfg(windows)]
        {
            use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

            let fg = unsafe { GetForegroundWindow() };
            if fg.0.is_null() {
                self.reset_caret_cache();
                return None;
            }
            let fg_val = fg.0 as isize;
            if fg_val != self.last_caret_hwnd {
                self.reset_caret_cache();
                self.last_caret_hwnd = fg_val;
            }

            let fg_bounds = get_window_rect(fg);
            let (gui_caret, gui_focus_hwnd) = query_gui_caret_and_focus(fg, fg_bounds);

            if let Some(exact_gui) = gui_caret {
                self.cache_caret(fg_val, exact_gui, true);
                return Some(exact_gui);
            }

            let mut resolved: Option<CaretQueryResult> = None;
            if let Some(ref tx) = self.uia_tx {
                if !self.uia_busy.load(Ordering::Acquire) {
                    let (reply_tx, reply_rx) = crossbeam_channel::bounded(1);
                    if tx
                        .try_send(UiaJob::QueryCaret {
                            fg_hwnd: fg_val,
                            focus_hwnd: gui_focus_hwnd,
                            fg_bounds,
                            reply: reply_tx,
                        })
                        .is_ok()
                    {
                        if let Ok(ans) = reply_rx.recv_timeout(Duration::from_millis(45)) {
                            resolved = ans;
                        }
                    }
                }
            }

            let now = Instant::now();
            match resolved {
                Some(res) if res.exact => {
                    let rect = CaretRect {
                        x: res.x,
                        y: res.y,
                        width: res.width,
                        height: res.height,
                    };
                    self.cache_caret(fg_val, rect, true);
                    Some(rect)
                }
                Some(res) => {
                    // Preserve a recent exact caret in the same window instead of snapping back
                    // to the compact control's left edge during brief DOM/UIA re-renders.
                    if self.last_caret_exact && self.last_caret_hwnd == fg_val {
                        if let (Some(cached), Some(at)) = (self.last_caret_rect, self.last_caret_at)
                        {
                            if now.duration_since(at) <= Duration::from_millis(2000) {
                                return Some(cached);
                            }
                        }
                    }
                    let rect = CaretRect {
                        x: res.x,
                        y: res.y,
                        width: res.width,
                        height: res.height,
                    };
                    self.cache_caret(fg_val, rect, false);
                    Some(rect)
                }
                None => {
                    if self.last_caret_hwnd == fg_val {
                        if let (Some(cached), Some(at)) = (self.last_caret_rect, self.last_caret_at)
                        {
                            let ttl = if self.last_caret_exact {
                                Duration::from_millis(2500)
                            } else {
                                Duration::from_millis(900)
                            };
                            if now.duration_since(at) <= ttl {
                                return Some(cached);
                            }
                        }
                    }
                    None
                }
            }
        }
        #[cfg(not(windows))]
        {
            None
        }
    }

    #[cfg(windows)]
    fn cache_caret(&mut self, fg_hwnd: isize, rect: CaretRect, exact: bool) {
        self.last_caret_hwnd = fg_hwnd;
        self.last_caret_rect = Some(rect);
        self.last_caret_at = Some(Instant::now());
        self.last_caret_exact = exact;
    }

    #[cfg(windows)]
    fn check_password_cached(
        &mut self,
        hwnd: windows::Win32::Foundation::HWND,
        hwnd_val: isize,
    ) -> bool {
        let now = Instant::now();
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
                    if let Ok(ans) = reply_rx.recv_timeout(Duration::from_millis(25)) {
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

/// Validates whether a candidate `(x, y, w, h)` looks like an actual text caret or character box
/// inside `fg_bounds` (rejecting empty rects, full-pane heights, and origin sentinel rects).
#[cfg(any(windows, test))]
pub(crate) fn is_plausible_caret_rect(
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    fg_bounds: Option<(i32, i32, i32, i32)>,
) -> bool {
    if !(4..=96).contains(&h) || !(0..=320).contains(&w) {
        return false;
    }
    if x == 0 && y == 0 {
        if let Some((left, top, _, _)) = fg_bounds {
            if left.abs() > 24 || top.abs() > 24 {
                return false;
            }
        }
    }
    if let Some((left, top, right, bottom)) = fg_bounds {
        if right > left
            && bottom > top
            && (x < left - 24 || x > right + 24 || y < top - 24 || y > bottom + 24)
        {
            return false;
        }
    }
    true
}

/// Picks the best character/caret rectangle from UIA `GetBoundingRectangles` flat `[x, y, w, h, ...]`
/// tuples, rejecting giant multi-line containers and trailing non-text widgets (such as emoji/send
/// buttons included by Chromium/WebView2 `ExpandToEnclosingUnit`).
#[cfg(any(windows, test))]
pub(crate) fn select_best_rect_from_slice(
    coords: &[f64],
    fg_bounds: Option<(i32, i32, i32, i32)>,
    prefer_trailing_edge: bool,
) -> Option<(i32, i32, i32, i32)> {
    let chunks = coords.len() / 4;
    if chunks == 0 {
        return None;
    }

    let mut chosen: Option<(i32, i32, i32, i32)> = None;
    for idx in 0..chunks {
        let base = idx * 4;
        let x = coords[base].round() as i32;
        let y = coords[base + 1].round() as i32;
        let w = coords[base + 2].round() as i32;
        let h = coords[base + 3].round() as i32;

        if !is_plausible_caret_rect(x, y, w, h, fg_bounds) {
            continue;
        }
        // Thin vertical caret returned directly by provider: return immediately.
        if w <= 8 && !prefer_trailing_edge {
            return Some((x, y, w.max(2), h.max(14)));
        }
        // Reject oversized sibling controls (e.g. 40x40 action icons) when narrowing by character.
        if prefer_trailing_edge && w > 32 && h >= 34 {
            continue;
        }
        chosen = Some((x, y, w, h));
        if !prefer_trailing_edge {
            break;
        }
    }

    chosen.map(|(x, y, w, h)| {
        if prefer_trailing_edge {
            (x + w.max(0), y, 2, h.max(14))
        } else {
            (x, y, w.max(2), h.max(14))
        }
    })
}

/// Accepts fallback bounding rectangle ONLY for compact input boxes (`Edit` / `ComboBox`),
/// never full panes, documents, or windows (which would anchor the pill to window bottom-left).
#[cfg(any(windows, test))]
pub(crate) fn compact_edit_fallback_rect(
    control_type: i32,
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    fg_bounds: Option<(i32, i32, i32, i32)>,
) -> Option<(i32, i32, i32, i32)> {
    const EDIT_CONTROL_TYPE: i32 = 50004;
    const COMBOBOX_CONTROL_TYPE: i32 = 50003;

    if control_type != EDIT_CONTROL_TYPE && control_type != COMBOBOX_CONTROL_TYPE {
        return None;
    }
    let width = right - left;
    let height = bottom - top;
    if !(40..=1400).contains(&width) || !(14..=120).contains(&height) {
        return None;
    }
    if let Some((fg_l, fg_t, fg_r, fg_b)) = fg_bounds {
        if fg_r > fg_l
            && fg_b > fg_t
            && (left < fg_l - 16 || right > fg_r + 16 || top < fg_t - 16 || bottom > fg_b + 16)
        {
            return None;
        }
    }
    let caret_y = top + ((height - 20) / 2).max(0);
    Some((left + 12, caret_y, 4, 20))
}

#[cfg(windows)]
fn get_window_rect(hwnd: windows::Win32::Foundation::HWND) -> Option<(i32, i32, i32, i32)> {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;

    let mut r = RECT::default();
    if unsafe { GetWindowRect(hwnd, &mut r).is_ok() } && r.right > r.left && r.bottom > r.top {
        Some((r.left, r.top, r.right, r.bottom))
    } else {
        None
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
                UiaJob::QueryCaret {
                    fg_hwnd,
                    focus_hwnd,
                    fg_bounds,
                    reply,
                } => {
                    busy.store(true, Ordering::Release);
                    let res = query_uia_or_msaa_caret(uia.as_ref(), fg_hwnd, focus_hwnd, fg_bounds);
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
unsafe fn query_uia_or_msaa_caret(
    uia: Option<&windows::Win32::UI::Accessibility::IUIAutomation>,
    fg_hwnd: isize,
    focus_hwnd: isize,
    fg_bounds: Option<(i32, i32, i32, i32)>,
) -> Option<CaretQueryResult> {
    use windows::Win32::Foundation::HWND;

    let mut fallback_edit: Option<CaretQueryResult> = None;

    if let Some(uia) = uia {
        if let Ok(elem) = uia.GetFocusedElement() {
            if let Some((x, y, width, height)) = extract_exact_caret_from_element(&elem, fg_bounds)
            {
                return Some(CaretQueryResult {
                    x,
                    y,
                    width,
                    height,
                    exact: true,
                });
            }
            if fallback_edit.is_none() {
                fallback_edit = check_compact_edit_fallback(&elem, fg_bounds);
            }

            if let Some(child_edit) = find_focused_edit_in_subtree(uia, &elem) {
                if let Some((x, y, width, height)) =
                    extract_exact_caret_from_element(&child_edit, fg_bounds)
                {
                    return Some(CaretQueryResult {
                        x,
                        y,
                        width,
                        height,
                        exact: true,
                    });
                }
                if fallback_edit.is_none() {
                    fallback_edit = check_compact_edit_fallback(&child_edit, fg_bounds);
                }
            }
        }

        // Cross-process embedded WebView2 / WinUI host fallback: query the active focus HWND
        // directly when `GetFocusedElement()` landed on an outer bridge/container element.
        if focus_hwnd != 0 && focus_hwnd != fg_hwnd {
            let focus_h = HWND(focus_hwnd as *mut core::ffi::c_void);
            if let Ok(el) = uia.ElementFromHandle(focus_h) {
                if let Some((x, y, width, height)) =
                    extract_exact_caret_from_element(&el, fg_bounds)
                {
                    return Some(CaretQueryResult {
                        x,
                        y,
                        width,
                        height,
                        exact: true,
                    });
                }
                if let Some(child_edit) = find_focused_edit_in_subtree(uia, &el) {
                    if let Some((x, y, width, height)) =
                        extract_exact_caret_from_element(&child_edit, fg_bounds)
                    {
                        return Some(CaretQueryResult {
                            x,
                            y,
                            width,
                            height,
                            exact: true,
                        });
                    }
                    if fallback_edit.is_none() {
                        fallback_edit = check_compact_edit_fallback(&child_edit, fg_bounds);
                    }
                }
            }
        }

        // Handle WinUI 3 / Electron / WebView2 top-level host windows (like WhatsApp) whose
        // renderer owns a `Chrome_WidgetWin_1` window positioned inside `fg_bounds`.
        if let Some(bounds) = fg_bounds {
            if let Some(webview_el) = find_overlapping_webview_focused_edit(uia, bounds) {
                if let Some((x, y, width, height)) =
                    extract_exact_caret_from_element(&webview_el, fg_bounds)
                {
                    return Some(CaretQueryResult {
                        x,
                        y,
                        width,
                        height,
                        exact: true,
                    });
                }
                if fallback_edit.is_none() {
                    fallback_edit = check_compact_edit_fallback(&webview_el, fg_bounds);
                }
            }
        }
    }

    // Try MSAA OBJID_CARET on focused HWND, then foreground HWND.
    for candidate_hwnd in [focus_hwnd, fg_hwnd] {
        if candidate_hwnd == 0 {
            continue;
        }
        if let Some((x, y, width, height)) = query_msaa_caret(candidate_hwnd, fg_bounds) {
            return Some(CaretQueryResult {
                x,
                y,
                width,
                height,
                exact: true,
            });
        }
    }

    fallback_edit
}

#[cfg(windows)]
unsafe fn check_compact_edit_fallback(
    elem: &windows::Win32::UI::Accessibility::IUIAutomationElement,
    fg_bounds: Option<(i32, i32, i32, i32)>,
) -> Option<CaretQueryResult> {
    let ct = elem.CurrentControlType().ok()?.0;
    let r = elem.CurrentBoundingRectangle().ok()?;
    let (x, y, width, height) =
        compact_edit_fallback_rect(ct, r.left, r.top, r.right, r.bottom, fg_bounds)?;
    Some(CaretQueryResult {
        x,
        y,
        width,
        height,
        exact: false,
    })
}

#[cfg(windows)]
unsafe fn find_focused_edit_in_subtree(
    uia: &windows::Win32::UI::Accessibility::IUIAutomation,
    root: &windows::Win32::UI::Accessibility::IUIAutomationElement,
) -> Option<windows::Win32::UI::Accessibility::IUIAutomationElement> {
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Accessibility::{
        TreeScope_Descendants, UIA_ControlTypePropertyId, UIA_DocumentControlTypeId,
        UIA_EditControlTypeId, UIA_HasKeyboardFocusPropertyId,
    };

    let focus_var = VARIANT::from(true);
    let focus_cond = uia
        .CreatePropertyCondition(UIA_HasKeyboardFocusPropertyId, &focus_var)
        .ok()?;
    let edit_var = VARIANT::from(UIA_EditControlTypeId.0);
    let doc_var = VARIANT::from(UIA_DocumentControlTypeId.0);
    let edit_cond = uia
        .CreatePropertyCondition(UIA_ControlTypePropertyId, &edit_var)
        .ok()?;
    let doc_cond = uia
        .CreatePropertyCondition(UIA_ControlTypePropertyId, &doc_var)
        .ok()?;
    let type_cond = uia.CreateOrCondition(&edit_cond, &doc_cond).ok()?;
    let and_cond = uia.CreateAndCondition(&focus_cond, &type_cond).ok()?;

    // Prefer focused `Edit` over outer `Document` when searching WebView subtrees.
    let edit_and_focus = uia.CreateAndCondition(&focus_cond, &edit_cond).ok();
    if let Some(ref c) = edit_and_focus {
        if let Ok(found) = root.FindFirst(TreeScope_Descendants, c) {
            return Some(found);
        }
    }
    root.FindFirst(TreeScope_Descendants, &and_cond).ok()
}

#[cfg(windows)]
unsafe fn find_overlapping_webview_focused_edit(
    uia: &windows::Win32::UI::Accessibility::IUIAutomation,
    fg_bounds: (i32, i32, i32, i32),
) -> Option<windows::Win32::UI::Accessibility::IUIAutomationElement> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowRect, IsWindowVisible,
    };

    struct SearchState {
        fg_bounds: (i32, i32, i32, i32),
        matches: Vec<isize>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let state = &mut *(lparam.0 as *mut SearchState);
        if state.matches.len() >= 4 {
            return BOOL(0);
        }
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        let mut cls = [0u16; 64];
        let len = GetClassNameW(hwnd, &mut cls) as usize;
        if len == 0 {
            return BOOL(1);
        }
        let class_name = String::from_utf16_lossy(&cls[..len]);
        if class_name != "Chrome_WidgetWin_1" && class_name != "Chrome_RenderWidgetHostHWND" {
            return BOOL(1);
        }
        let mut r = RECT::default();
        if GetWindowRect(hwnd, &mut r).is_ok() && r.right > r.left && r.bottom > r.top {
            let (fl, ft, fr, fb) = state.fg_bounds;
            if r.left >= fl - 16 && r.top >= ft - 16 && r.right <= fr + 16 && r.bottom <= fb + 16 {
                state.matches.push(hwnd.0 as isize);
            }
        }
        BOOL(1)
    }

    let mut state = SearchState {
        fg_bounds,
        matches: Vec::new(),
    };
    let _ = EnumWindows(
        Some(enum_proc),
        LPARAM(&mut state as *mut SearchState as isize),
    );

    for hwnd_val in state.matches {
        let hwnd = HWND(hwnd_val as *mut core::ffi::c_void);
        if let Ok(win_el) = uia.ElementFromHandle(hwnd) {
            if let Some(found) = find_focused_edit_in_subtree(uia, &win_el) {
                return Some(found);
            }
        }
    }
    None
}

#[cfg(windows)]
unsafe fn extract_exact_caret_from_element(
    elem: &windows::Win32::UI::Accessibility::IUIAutomationElement,
    fg_bounds: Option<(i32, i32, i32, i32)>,
) -> Option<(i32, i32, i32, i32)> {
    use windows::core::Interface;
    use windows::Win32::UI::Accessibility::{
        IUIAutomationTextPattern, IUIAutomationTextPattern2, UIA_TextPattern2Id, UIA_TextPatternId,
    };

    // 1) UIA TextPattern2::GetCaretRange — exact caret range on WinUI 3, Edge/Chrome, Win11 Notepad.
    if let Ok(pat2_unk) = elem.GetCurrentPattern(UIA_TextPattern2Id) {
        if let Ok(tp2) = pat2_unk.cast::<IUIAutomationTextPattern2>() {
            let mut is_active = windows::core::BOOL(0);
            if let Ok(range) = tp2.GetCaretRange(&mut is_active) {
                if let Some(rect) = rect_from_caret_range(&range, fg_bounds) {
                    return Some(rect);
                }
            }
        }
    }

    // 2) UIA TextPattern::GetSelection — universal fallback with collapsed-endpoint stepping.
    if let Ok(pat_unk) = elem.GetCurrentPattern(UIA_TextPatternId) {
        if let Ok(tp) = pat_unk.cast::<IUIAutomationTextPattern>() {
            if let Ok(sel) = tp.GetSelection() {
                if sel.Length().unwrap_or(0) > 0 {
                    if let Ok(range) = sel.GetElement(0) {
                        if let Some(rect) = rect_from_caret_range(&range, fg_bounds) {
                            return Some(rect);
                        }
                    }
                }
            }
        }
    }

    None
}

#[cfg(windows)]
unsafe fn rect_from_caret_range(
    range: &windows::Win32::UI::Accessibility::IUIAutomationTextRange,
    fg_bounds: Option<(i32, i32, i32, i32)>,
) -> Option<(i32, i32, i32, i32)> {
    use windows::Win32::UI::Accessibility::{
        TextPatternRangeEndpoint_End, TextPatternRangeEndpoint_Start, TextUnit_Character,
    };

    // First try direct bounding rect (exact 1px caret in Chromium/WinUI/RichEdit when non-empty).
    if let Some(rect) = extract_safearray_caret_rect(range, fg_bounds, false) {
        // If `w <= 48`, it's already a tight caret or single character box.
        // If `w > 48` (e.g. highlighted Omnibox URL), step back 1 char from end to anchor at the end.
        if rect.2 <= 48 {
            return Some(rect);
        }
    }

    // If range is degenerate at end of line/document, move Start back 1 char so caret is its right edge.
    if let Ok(prev_char) = range.Clone() {
        if prev_char
            .MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -1)
            .is_ok()
        {
            if let Some(rect) = extract_safearray_caret_rect(&prev_char, fg_bounds, true) {
                return Some(rect);
            }
        }
    }

    // At start of buffer/empty line: move End forward 1 char so caret is its left edge.
    if let Ok(next_char) = range.Clone() {
        if next_char
            .MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, 1)
            .is_ok()
        {
            if let Some(rect) = extract_safearray_caret_rect(&next_char, fg_bounds, false) {
                return Some(rect);
            }
        }
    }

    None
}

#[cfg(windows)]
unsafe fn extract_safearray_caret_rect(
    range: &windows::Win32::UI::Accessibility::IUIAutomationTextRange,
    fg_bounds: Option<(i32, i32, i32, i32)>,
    prefer_trailing_edge: bool,
) -> Option<(i32, i32, i32, i32)> {
    use windows::Win32::System::Ole::{
        SafeArrayAccessData, SafeArrayDestroy, SafeArrayGetLBound, SafeArrayGetUBound,
        SafeArrayUnaccessData,
    };

    let sa_ptr = range.GetBoundingRectangles().ok()?;
    if sa_ptr.is_null() {
        return None;
    }

    let mut out = None;
    if let (Ok(lb), Ok(ub)) = (SafeArrayGetLBound(sa_ptr, 1), SafeArrayGetUBound(sa_ptr, 1)) {
        if let Ok(len) = usize::try_from(ub - lb + 1) {
            if len >= 4 {
                let mut data_ptr: *mut core::ffi::c_void = std::ptr::null_mut();
                if SafeArrayAccessData(sa_ptr, &mut data_ptr).is_ok() && !data_ptr.is_null() {
                    let coords = std::slice::from_raw_parts(data_ptr as *const f64, len);
                    out = select_best_rect_from_slice(coords, fg_bounds, prefer_trailing_edge);
                    let _ = SafeArrayUnaccessData(sa_ptr);
                }
            }
        }
    }
    let _ = SafeArrayDestroy(sa_ptr);
    out
}

#[cfg(windows)]
unsafe fn query_msaa_caret(
    hwnd_val: isize,
    fg_bounds: Option<(i32, i32, i32, i32)>,
) -> Option<(i32, i32, i32, i32)> {
    use windows::core::Interface;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Accessibility::{AccessibleObjectFromWindow, IAccessible};
    use windows::Win32::UI::WindowsAndMessaging::{CHILDID_SELF, OBJID_CARET};

    let hwnd = HWND(hwnd_val as *mut core::ffi::c_void);
    let mut ptr: *mut core::ffi::c_void = std::ptr::null_mut();
    let iid = IAccessible::IID;
    let hr = AccessibleObjectFromWindow(hwnd, OBJID_CARET.0 as u32, &iid, &mut ptr);
    if hr.is_err() || ptr.is_null() {
        return None;
    }
    let acc = IAccessible::from_raw(ptr);
    let mut x = 0i32;
    let mut y = 0i32;
    let mut w = 0i32;
    let mut h = 0i32;
    let child = VARIANT::from(CHILDID_SELF as i32);
    if acc
        .accLocation(&mut x, &mut y, &mut w, &mut h, &child)
        .is_ok()
        && is_plausible_caret_rect(x, y, w.max(0), h, fg_bounds)
    {
        return Some((x, y, w.max(2), h.max(14)));
    }
    None
}

#[cfg(windows)]
fn query_gui_caret_and_focus(
    fg: windows::Win32::Foundation::HWND,
    fg_bounds: Option<(i32, i32, i32, i32)>,
) -> (Option<CaretRect>, isize) {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetGUIThreadInfo, GetWindowThreadProcessId, IsWindowVisible, GUITHREADINFO,
    };

    let mut info = GUITHREADINFO {
        cbSize: u32::try_from(std::mem::size_of::<GUITHREADINFO>()).unwrap_or(0),
        ..Default::default()
    };

    // Passing thread ID `0` queries the active foreground input thread even across hosted
    // cross-process surfaces (e.g., WebView2 in WinUI 3 apps like WhatsApp).
    let mut has_gui = unsafe { GetGUIThreadInfo(0, &mut info).is_ok() };
    if !has_gui {
        let tid = unsafe { GetWindowThreadProcessId(fg, None) };
        info = GUITHREADINFO {
            cbSize: u32::try_from(std::mem::size_of::<GUITHREADINFO>()).unwrap_or(0),
            ..Default::default()
        };
        has_gui = unsafe { GetGUIThreadInfo(tid, &mut info).is_ok() };
    }

    if !has_gui {
        return (None, 0);
    }

    let focus_hwnd = info.hwndFocus.0 as isize;
    if info.hwndCaret.0.is_null() || !unsafe { IsWindowVisible(info.hwndCaret).as_bool() } {
        return (None, focus_hwnd);
    }

    let height = info.rcCaret.bottom - info.rcCaret.top;
    let width = info.rcCaret.right - info.rcCaret.left;
    if !(8..=96).contains(&height) {
        return (None, focus_hwnd);
    }
    if info.rcCaret.left <= 0 && info.rcCaret.top <= 0 && width <= 2 && height <= 2 {
        return (None, focus_hwnd);
    }

    let mut pt = POINT {
        x: info.rcCaret.left,
        y: info.rcCaret.top,
    };
    if !unsafe { ClientToScreen(info.hwndCaret, &mut pt).as_bool() } {
        return (None, focus_hwnd);
    }
    if !is_plausible_caret_rect(pt.x, pt.y, width.max(0), height, fg_bounds) {
        return (None, focus_hwnd);
    }

    (
        Some(CaretRect {
            x: pt.x,
            y: pt.y,
            width: width.max(2),
            height: height.max(16),
        }),
        focus_hwnd,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_whatsapp_trailing_button_and_keeps_exact_caret() {
        // Real observed UIA output from WhatsApp composer: exact caret followed by 40x40 emoji button.
        let fg = Some((1615, 11, 2523, 1320));
        let coords = [2112.0, 1264.0, 1.0, 19.0, 2412.0, 1254.0, 40.0, 40.0];
        let picked = select_best_rect_from_slice(&coords, fg, false);
        assert_eq!(picked, Some((2112, 1264, 2, 19)));
    }

    #[test]
    fn anchors_at_trailing_edge_when_moved_backward_by_one_char() {
        let fg = Some((1615, 11, 2523, 1320));
        let coords = [2104.0, 1264.0, 8.0, 19.0, 2412.0, 1254.0, 40.0, 40.0];
        let picked = select_best_rect_from_slice(&coords, fg, true);
        assert_eq!(picked, Some((2112, 1264, 2, 19)));
    }

    #[test]
    fn rejects_full_pane_containers_and_allows_compact_edit_fallback() {
        let fg = Some((1615, 11, 2523, 1320));
        // WhatsApp WebView2/Document container (892x1300) MUST NOT anchor bottom-left over chat list!
        assert_eq!(
            compact_edit_fallback_rect(50030, 1623, 12, 2515, 1312, fg),
            None
        );
        assert_eq!(
            compact_edit_fallback_rect(50004, 1623, 12, 2515, 1312, fg),
            None
        );

        // Compact Discord message input Edit box (`200x56`) IS allowed cleanly.
        assert_eq!(
            compact_edit_fallback_rect(50004, 1900, 1250, 2400, 1306, fg),
            Some((1912, 1268, 4, 20))
        );
    }
}
