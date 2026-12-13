/// Snapshot of physical & synthetic Windows modifier keys tracked in the hook.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct KeyboardModifiers {
    pub lctrl: bool,
    pub rctrl: bool,
    pub lalt: bool,
    pub ralt: bool,
    pub shift: bool,
    pub win: bool,
}

impl KeyboardModifiers {
    pub fn ctrl_down(self) -> bool {
        self.lctrl || self.rctrl
    }

    pub fn alt_down(self) -> bool {
        self.lalt || self.ralt
    }
}

/// Checks whether the given Windows keyboard layout (`HKL`) supports AltGr (`Ctrl+Alt` level).
///
/// Never relies solely on modifier booleans: queries the OS layout mapping (`ToUnicodeEx`) on
/// Windows and falls back to primary language layout checks for cross-platform unit tests.
pub fn layout_supports_altgr(hkl_raw: isize) -> bool {
    #[cfg(windows)]
    {
        if hkl_raw != 0 && probe_hkl_altgr(hkl_raw) {
            return true;
        }
    }
    known_altgr_layout_fallback(hkl_raw)
}

/// Fallback KLID / HKL detection for unit testing and cross-platform layout verification.
pub fn known_altgr_layout_fallback(hkl_raw: isize) -> bool {
    let raw_u32 = hkl_raw as u32;
    let klid_hi = (raw_u32 >> 16) as u16;
    let lang = raw_u32 as u16;
    let primary = lang & 0x03FF;

    // 0x0409 with device handle 0x00020409 (US-International) uses AltGr; standard en-US (0x0409) does not.
    if lang == 0x0409 {
        return klid_hi == 0x0409_u16 && raw_u32 == 0x0002_0409 || (klid_hi == 0x0002);
    }

    // German (0x07), French (0x0C), Spanish (0x0A), Italian (0x10), Polish (0x15),
    // Portuguese (0x16), Swedish/Finnish/Norwegian/Danish (0x1D/0x0B/0x14/0x06),
    // Dutch (0x13), UK (0x0809), Swiss, Belgian, etc.
    matches!(lang, 0x0809 | 0x080C | 0x0813 | 0x0807 | 0x100C)
        || matches!(
            primary,
            0x03 | 0x05
                | 0x06
                | 0x07
                | 0x0A
                | 0x0B
                | 0x0C
                | 0x0E
                | 0x10
                | 0x13
                | 0x14
                | 0x15
                | 0x16
                | 0x18
                | 0x1B
                | 0x1C
                | 0x1D
                | 0x1F
                | 0x24
        )
}

#[cfg(windows)]
fn probe_hkl_altgr(hkl_raw: isize) -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        ToUnicodeEx, HKL, VK_2, VK_A, VK_CONTROL, VK_E, VK_LCONTROL, VK_MENU, VK_Q, VK_RMENU,
    };

    const DO_NOT_CHANGE_STATE: u32 = 0x04;
    let mut state = [0u8; 256];
    state[VK_CONTROL.0 as usize] = 0x80;
    state[VK_LCONTROL.0 as usize] = 0x80;
    state[VK_MENU.0 as usize] = 0x80;
    state[VK_RMENU.0 as usize] = 0x80;

    let hkl = HKL(hkl_raw as *mut core::ffi::c_void);
    let mut utf16 = [0u16; 8];
    for vk in [VK_Q.0 as u32, VK_E.0 as u32, VK_2.0 as u32, VK_A.0 as u32] {
        let rc = unsafe { ToUnicodeEx(vk, 0, &state, &mut utf16, DO_NOT_CHANGE_STATE, Some(hkl)) };
        if rc > 0 {
            return true;
        }
    }
    false
}

/// Determines whether an incoming chord is an AltGr character combination rather than Ctrl+Alt.
pub fn is_altgr_chord(
    layout_has_altgr: bool,
    mods: KeyboardModifiers,
    ctrl_alt_produces_char: bool,
) -> bool {
    if !mods.ralt {
        return false;
    }
    // On an AltGr layout, Windows pairs Right Alt (VK_RMENU) with synthetic Left Ctrl.
    // Even if Left Ctrl isn't flagged yet or produced a glyph via the layout table,
    // any chord involving Right Alt on an AltGr layout (or producing a glyph under Ctrl+Alt)
    // must be treated as AltGr, never as the Ctrl+Alt pause shortcut.
    if ctrl_alt_produces_char {
        return true;
    }
    layout_has_altgr && !mods.lalt && !mods.rctrl
}

/// Evaluates whether the Windows global pause shortcut (`Ctrl+Alt+<target_vk>`) should fire.
///
/// Guarantees AltGr combinations NEVER trigger the pause shortcut.
pub fn should_trigger_pause_shortcut(
    vk: u32,
    target_vk: u32,
    hkl_raw: isize,
    mods: KeyboardModifiers,
    ctrl_alt_produces_char: bool,
) -> bool {
    if vk != target_vk || mods.shift || mods.win {
        return false;
    }
    let layout_has_altgr = layout_supports_altgr(hkl_raw);
    if is_altgr_chord(layout_has_altgr, mods, ctrl_alt_produces_char) {
        return false;
    }
    mods.ctrl_down() && mods.lalt && !mods.ralt
}
