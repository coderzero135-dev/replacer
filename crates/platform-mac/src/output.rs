use crate::error::MacPlatformError;

#[cfg(target_os = "macos")]
use crate::events::SELF_INJECTED_USER_DATA;

/// Posts `count` Backspace (`KeyCode::DELETE`) events tagged with `SELF_INJECTED_USER_DATA`.
pub fn send_backspaces(count: usize) -> Result<(), MacPlatformError> {
    if count == 0 {
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        use core_graphics::event::KeyCode;
        for _ in 0..count {
            post_keycode(KeyCode::DELETE, None)?;
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err(MacPlatformError::UnsupportedPlatform)
    }
}

/// Posts Unicode text via `CGEventPost` marked with `SELF_INJECTED_USER_DATA`.
pub fn send_unicode_text(text: &str) -> Result<(), MacPlatformError> {
    if text.is_empty() {
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        use core_graphics::event::{CGEvent, CGEventTapLocation, EventField, KeyCode};
        use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};

        let normalized = text.replace("\r\n", "\n");
        let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState)
            .map_err(|()| MacPlatformError::EventPost("CGEventSource::new failed".to_string()))?;

        for segment in normalized.split_inclusive('\n') {
            let (line, has_newline) = if let Some(stripped) = segment.strip_suffix('\n') {
                (stripped, true)
            } else {
                (segment, false)
            };

            // macOS CGEventKeyboardSetUnicodeString caps strings cleanly around 20 UTF-16 units.
            let mut chunk = String::new();
            let mut units = 0usize;
            for ch in line.chars() {
                let ch_units = ch.len_utf16();
                if units + ch_units > 20 && !chunk.is_empty() {
                    post_unicode_chunk(&source, &chunk)?;
                    chunk.clear();
                    units = 0;
                }
                chunk.push(ch);
                units += ch_units;
            }
            if !chunk.is_empty() {
                post_unicode_chunk(&source, &chunk)?;
            }

            if has_newline {
                let down = CGEvent::new_keyboard_event(source.clone(), KeyCode::RETURN, true)
                    .map_err(|()| {
                        MacPlatformError::EventPost(
                            "CGEvent::new_keyboard_event failed".to_string(),
                        )
                    })?;
                down.set_integer_value_field(
                    EventField::EVENT_SOURCE_USER_DATA,
                    SELF_INJECTED_USER_DATA,
                );
                down.post(CGEventTapLocation::HID);

                let up = CGEvent::new_keyboard_event(source.clone(), KeyCode::RETURN, false)
                    .map_err(|()| {
                        MacPlatformError::EventPost(
                            "CGEvent::new_keyboard_event failed".to_string(),
                        )
                    })?;
                up.set_integer_value_field(
                    EventField::EVENT_SOURCE_USER_DATA,
                    SELF_INJECTED_USER_DATA,
                );
                up.post(CGEventTapLocation::HID);
            }
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = text;
        Err(MacPlatformError::UnsupportedPlatform)
    }
}

/// Posts `count` Left-Arrow key presses tagged with `SELF_INJECTED_USER_DATA`.
pub fn send_left_arrows(count: usize) -> Result<(), MacPlatformError> {
    if count == 0 {
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        use core_graphics::event::KeyCode;
        for _ in 0..count {
            post_keycode(KeyCode::LEFT_ARROW, None)?;
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err(MacPlatformError::UnsupportedPlatform)
    }
}

/// Reads plain text from `NSPasteboard.generalPasteboard`.
pub fn read_clipboard_text() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};

        let pb = NSPasteboard::generalPasteboard();
        let paste_type = unsafe { NSPasteboardTypeString };
        pb.stringForType(paste_type).map(|s| s.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// Pastes text via `Cmd+V` (> 200 char path) and restores the previous clipboard string.
pub fn paste_text_and_restore(text: &str) -> Result<(), MacPlatformError> {
    #[cfg(target_os = "macos")]
    {
        use std::thread;
        use std::time::Duration;

        use core_graphics::event::{CGEventFlags, KeyCode};
        use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
        use objc2_foundation::NSString;

        let pb = NSPasteboard::generalPasteboard();
        let paste_type = unsafe { NSPasteboardTypeString };
        let previous = pb.stringForType(paste_type).map(|s| s.to_string());

        let ns_text = NSString::from_str(text);
        pb.clearContents();
        if !pb.setString_forType(&ns_text, paste_type) {
            return Err(MacPlatformError::Clipboard(
                "failed to set replacement text on NSPasteboard".to_string(),
            ));
        }

        post_keycode(KeyCode::ANSI_V, Some(CGEventFlags::CGEventFlagCommand))?;
        thread::sleep(Duration::from_millis(90));

        pb.clearContents();
        if let Some(prev) = previous {
            let ns_prev = NSString::from_str(&prev);
            let _ = pb.setString_forType(&ns_prev, paste_type);
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = text;
        Err(MacPlatformError::UnsupportedPlatform)
    }
}

#[cfg(target_os = "macos")]
fn post_unicode_chunk(
    source: &core_graphics::event_source::CGEventSource,
    chunk: &str,
) -> Result<(), MacPlatformError> {
    use core_graphics::event::{CGEvent, CGEventTapLocation, EventField};

    let down = CGEvent::new_keyboard_event(source.clone(), 0, true).map_err(|()| {
        MacPlatformError::EventPost("CGEvent::new_keyboard_event failed".to_string())
    })?;
    down.set_string(chunk);
    down.set_integer_value_field(EventField::EVENT_SOURCE_USER_DATA, SELF_INJECTED_USER_DATA);
    down.post(CGEventTapLocation::HID);

    let up = CGEvent::new_keyboard_event(source.clone(), 0, false).map_err(|()| {
        MacPlatformError::EventPost("CGEvent::new_keyboard_event failed".to_string())
    })?;
    up.set_string(chunk);
    up.set_integer_value_field(EventField::EVENT_SOURCE_USER_DATA, SELF_INJECTED_USER_DATA);
    up.post(CGEventTapLocation::HID);
    Ok(())
}

#[cfg(target_os = "macos")]
fn post_keycode(
    keycode: core_graphics::event::CGKeyCode,
    flags: Option<core_graphics::event::CGEventFlags>,
) -> Result<(), MacPlatformError> {
    use core_graphics::event::{CGEvent, CGEventTapLocation, EventField};
    use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};

    let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState)
        .map_err(|()| MacPlatformError::EventPost("CGEventSource::new failed".to_string()))?;

    let down = CGEvent::new_keyboard_event(source.clone(), keycode, true).map_err(|()| {
        MacPlatformError::EventPost("CGEvent::new_keyboard_event failed".to_string())
    })?;
    if let Some(f) = flags {
        down.set_flags(f);
    }
    down.set_integer_value_field(EventField::EVENT_SOURCE_USER_DATA, SELF_INJECTED_USER_DATA);
    down.post(CGEventTapLocation::HID);

    let up = CGEvent::new_keyboard_event(source, keycode, false).map_err(|()| {
        MacPlatformError::EventPost("CGEvent::new_keyboard_event failed".to_string())
    })?;
    if let Some(f) = flags {
        up.set_flags(f);
    }
    up.set_integer_value_field(EventField::EVENT_SOURCE_USER_DATA, SELF_INJECTED_USER_DATA);
    up.post(CGEventTapLocation::HID);
    Ok(())
}
