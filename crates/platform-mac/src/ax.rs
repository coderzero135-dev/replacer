use crate::permissions::is_secure_event_input_enabled;

/// Screen coordinates of the active macOS caret rectangle.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CaretRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// Active target application bundle identifier and input-protection flags.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct MacForegroundContext {
    pub bundle_id: String,
    pub is_password_field: bool,
    pub secure_input: bool,
}

/// Queries foreground macOS bundle ID, `IsSecureEventInputEnabled()`, and `AXSecureTextField`.
pub fn query_foreground_context() -> MacForegroundContext {
    let secure_input = is_secure_event_input_enabled();

    #[cfg(target_os = "macos")]
    {
        let bundle_id = frontmost_bundle_id();
        let is_password_field = if secure_input {
            true
        } else {
            ax_focused_is_secure_field()
        };
        MacForegroundContext {
            bundle_id,
            is_password_field,
            secure_input,
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        MacForegroundContext {
            bundle_id: String::new(),
            is_password_field: false,
            secure_input,
        }
    }
}

/// Queries the focused text insertion rectangle via Accessibility (`AXBoundsForRange`).
pub fn query_caret_rect() -> Option<CaretRect> {
    #[cfg(target_os = "macos")]
    {
        ax_focused_caret_rect()
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

#[cfg(target_os = "macos")]
fn frontmost_bundle_id() -> String {
    use objc2_app_kit::NSWorkspace;

    let workspace = NSWorkspace::sharedWorkspace();
    workspace
        .frontmostApplication()
        .and_then(|app| app.bundleIdentifier())
        .map(|s| s.to_string().to_lowercase())
        .unwrap_or_default()
}

#[cfg(target_os = "macos")]
mod ax_ffi {
    use core::ffi::c_void;
    use core_foundation::base::{CFRelease, CFTypeRef, TCFType};
    use core_foundation::string::{CFString, CFStringRef};
    use core_graphics::geometry::CGRect;

    use super::CaretRect;

    pub type AXUIElementRef = *const c_void;
    pub type AXValueRef = *const c_void;
    pub type AXError = i32;

    const K_AX_ERROR_SUCCESS: AXError = 0;
    const K_AX_VALUE_CGRECT_TYPE: u32 = 3;
    const K_AX_VALUE_CFRANGE_TYPE: u32 = 4;

    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct CFRange {
        location: isize,
        length: isize,
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXUIElementCreateSystemWide() -> AXUIElementRef;
        fn AXUIElementCopyAttributeValue(
            element: AXUIElementRef,
            attribute: CFStringRef,
            value: *mut CFTypeRef,
        ) -> AXError;
        fn AXUIElementCopyParameterizedAttributeValue(
            element: AXUIElementRef,
            parameterized_attribute: CFStringRef,
            parameter: CFTypeRef,
            result: *mut CFTypeRef,
        ) -> AXError;
        fn AXValueGetValue(value: AXValueRef, value_type: u32, value_ptr: *mut c_void) -> u8;
    }

    struct OwnedCf(CFTypeRef);

    impl Drop for OwnedCf {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CFRelease(self.0) };
            }
        }
    }

    fn copy_attr(elem: AXUIElementRef, attr_name: &'static str) -> Option<OwnedCf> {
        let attr = CFString::from_static_string(attr_name);
        let mut out: CFTypeRef = core::ptr::null();
        let rc =
            unsafe { AXUIElementCopyAttributeValue(elem, attr.as_concrete_TypeRef(), &mut out) };
        if rc == K_AX_ERROR_SUCCESS && !out.is_null() {
            Some(OwnedCf(out))
        } else {
            None
        }
    }

    fn copy_string_attr(elem: AXUIElementRef, attr_name: &'static str) -> Option<String> {
        let owned = copy_attr(elem, attr_name)?;
        let cf_str = unsafe { CFString::wrap_under_get_rule(owned.0 as CFStringRef) };
        Some(cf_str.to_string())
    }

    pub fn focused_is_secure_field() -> bool {
        let sys = unsafe { AXUIElementCreateSystemWide() };
        if sys.is_null() {
            return false;
        }
        let _sys_guard = OwnedCf(sys);
        let Some(focused) = copy_attr(sys, "AXFocusedUIElement") else {
            return false;
        };

        if let Some(subrole) = copy_string_attr(focused.0, "AXSubrole") {
            if subrole == "AXSecureTextField" {
                return true;
            }
        }
        if let Some(role) = copy_string_attr(focused.0, "AXRole") {
            if role.contains("SecureText") {
                return true;
            }
        }
        false
    }

    pub fn focused_caret_rect() -> Option<CaretRect> {
        let sys = unsafe { AXUIElementCreateSystemWide() };
        if sys.is_null() {
            return None;
        }
        let _sys_guard = OwnedCf(sys);
        let focused = copy_attr(sys, "AXFocusedUIElement")?;
        let sel_range_val = copy_attr(focused.0, "AXSelectedTextRange")?;

        let mut range = CFRange::default();
        let got_range = unsafe {
            AXValueGetValue(
                sel_range_val.0,
                K_AX_VALUE_CFRANGE_TYPE,
                (&mut range as *mut CFRange).cast::<c_void>(),
            ) != 0
        };
        if !got_range {
            return None;
        }

        let bounds_attr = CFString::from_static_string("AXBoundsForRange");
        let mut bounds_out: CFTypeRef = core::ptr::null();
        let rc = unsafe {
            AXUIElementCopyParameterizedAttributeValue(
                focused.0,
                bounds_attr.as_concrete_TypeRef(),
                sel_range_val.0,
                &mut bounds_out,
            )
        };
        if rc != K_AX_ERROR_SUCCESS || bounds_out.is_null() {
            return None;
        }
        let bounds_guard = OwnedCf(bounds_out);

        let mut rect = CGRect::new(
            &core_graphics::geometry::CGPoint::new(0.0, 0.0),
            &core_graphics::geometry::CGSize::new(0.0, 0.0),
        );
        let ok = unsafe {
            AXValueGetValue(
                bounds_guard.0,
                K_AX_VALUE_CGRECT_TYPE,
                (&mut rect as *mut CGRect).cast::<c_void>(),
            ) != 0
        };
        if !ok {
            return None;
        }

        Some(CaretRect {
            x: rect.origin.x.round() as i32,
            y: rect.origin.y.round() as i32,
            width: rect.size.width.round().max(2.0) as i32,
            height: rect.size.height.round().max(16.0) as i32,
        })
    }
}

#[cfg(target_os = "macos")]
fn ax_focused_is_secure_field() -> bool {
    ax_ffi::focused_is_secure_field()
}

#[cfg(target_os = "macos")]
fn ax_focused_caret_rect() -> Option<CaretRect> {
    ax_ffi::focused_caret_rect()
}
