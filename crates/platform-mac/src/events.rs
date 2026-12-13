use replacer_engine::sink::KeyEvent;

/// Unique marker written into `kCGEventSourceUserData` (`EventField::EVENT_SOURCE_USER_DATA`)
/// on every synthetic macOS event posted by Replacer so the tap never loops on its own output.
pub const SELF_INJECTED_USER_DATA: i64 = 0x5250_4C52_0000_0001;

/// CoreGraphics virtual key codes (`<HIToolbox/Events.h>`), kept OS-neutral for cross-platform tests.
pub const KVK_ANSI_A: u16 = 0x00;
pub const KVK_ANSI_V: u16 = 0x09;
pub const KVK_ANSI_1: u16 = 0x12;
pub const KVK_ANSI_2: u16 = 0x13;
pub const KVK_ANSI_3: u16 = 0x14;
pub const KVK_RETURN: u16 = 0x24;
pub const KVK_TAB: u16 = 0x30;
pub const KVK_DELETE: u16 = 0x33;
pub const KVK_ESCAPE: u16 = 0x35;
pub const KVK_HELP: u16 = 0x72;
pub const KVK_HOME: u16 = 0x73;
pub const KVK_PAGE_UP: u16 = 0x74;
pub const KVK_FORWARD_DELETE: u16 = 0x75;
pub const KVK_END: u16 = 0x77;
pub const KVK_PAGE_DOWN: u16 = 0x79;
pub const KVK_LEFT_ARROW: u16 = 0x7B;
pub const KVK_RIGHT_ARROW: u16 = 0x7C;
pub const KVK_DOWN_ARROW: u16 = 0x7D;
pub const KVK_UP_ARROW: u16 = 0x7E;

/// Platform-neutral mirror of macOS `CGEventFlags` bits needed in key routing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct MacModifiers {
    pub shift: bool,
    pub control: bool,
    pub option: bool,
    pub command: bool,
}

impl MacModifiers {
    pub fn from_cg_flags(bits: u64) -> Self {
        const FLAG_SHIFT: u64 = 0x0002_0000;
        const FLAG_CONTROL: u64 = 0x0004_0000;
        const FLAG_ALTERNATE: u64 = 0x0008_0000;
        const FLAG_COMMAND: u64 = 0x0010_0000;
        Self {
            shift: (bits & FLAG_SHIFT) != 0,
            control: (bits & FLAG_CONTROL) != 0,
            option: (bits & FLAG_ALTERNATE) != 0,
            command: (bits & FLAG_COMMAND) != 0,
        }
    }
}

/// Bounded message pushed from the macOS `CGEventTap` callback to the engine thread.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MacTapMessage {
    KeyDown {
        keycode: u16,
        mods: MacModifiers,
        unicode_char: Option<char>,
        already_committed_to_os: bool,
        timestamp_ms: u64,
    },
    PauseToggled {
        paused: bool,
    },
    TapReEnabled {
        reason: TapDisabledReason,
    },
    MouseOrFocusReset,
    Shutdown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TapDisabledReason {
    Timeout,
    UserInput,
}

/// Evaluates whether the macOS global pause shortcut (`Ctrl+Option+A`) should fire.
pub fn is_mac_pause_shortcut(keycode: u16, mods: MacModifiers) -> bool {
    keycode == KVK_ANSI_A && mods.control && mods.option && !mods.command && !mods.shift
}

/// Maps non-character macOS virtual keycodes and `Option+1..3` acceptance shortcuts.
pub fn map_mac_keycode(keycode: u16, mods: MacModifiers) -> Option<KeyEvent> {
    if keycode == KVK_DELETE {
        return Some(KeyEvent::Backspace);
    }
    if keycode == KVK_RETURN {
        return Some(KeyEvent::Enter);
    }
    if keycode == KVK_TAB && !mods.control && !mods.option && !mods.command {
        return Some(KeyEvent::Tab);
    }
    if keycode == KVK_ESCAPE {
        return Some(KeyEvent::Escape);
    }
    if matches!(
        keycode,
        KVK_HOME
            | KVK_END
            | KVK_PAGE_UP
            | KVK_PAGE_DOWN
            | KVK_FORWARD_DELETE
            | KVK_LEFT_ARROW
            | KVK_RIGHT_ARROW
            | KVK_DOWN_ARROW
            | KVK_UP_ARROW
            | KVK_HELP
    ) {
        return Some(KeyEvent::Navigation);
    }

    // Option+1..3 accepts suggestions when neither Control nor Command is held.
    if mods.option && !mods.control && !mods.command && !mods.shift {
        match keycode {
            KVK_ANSI_1 => return Some(KeyEvent::AcceptSuggestion(1)),
            KVK_ANSI_2 => return Some(KeyEvent::AcceptSuggestion(2)),
            KVK_ANSI_3 => return Some(KeyEvent::AcceptSuggestion(3)),
            _ => {}
        }
    }

    None
}
