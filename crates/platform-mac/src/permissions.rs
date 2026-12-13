use serde::{Deserialize, Serialize};

use crate::error::MacPlatformError;

/// Live macOS privacy permission state inspected during onboarding and runtime recovery.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MacPermissionsStatus {
    pub accessibility: bool,
    pub input_monitoring: bool,
    pub all_granted: bool,
    pub explanation: String,
}

/// Builds a human-readable permissions summary for the macOS onboarding checklist.
pub fn build_permissions_status(
    accessibility: bool,
    input_monitoring: bool,
) -> MacPermissionsStatus {
    let all_granted = accessibility && input_monitoring;
    let explanation = if all_granted {
        "Accessibility and Input Monitoring are enabled. Replacer can watch typing offline and expand macros across apps."
            .to_string()
    } else {
        "Replacer needs both Accessibility and Input Monitoring permissions to expand macros, autocorrect typos, and position the caret pill across apps. It cannot intercept or expand keystrokes without them."
            .to_string()
    };

    MacPermissionsStatus {
        accessibility,
        input_monitoring,
        all_granted,
        explanation,
    }
}

/// Checks macOS Accessibility + Input Monitoring permissions, optionally requesting system prompts.
pub fn check_permissions(prompt_user: bool) -> MacPermissionsStatus {
    #[cfg(target_os = "macos")]
    {
        let accessibility = check_accessibility(prompt_user);
        let input_monitoring = check_input_monitoring(prompt_user);
        build_permissions_status(accessibility, input_monitoring)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = prompt_user;
        build_permissions_status(true, true)
    }
}

/// Returns `true` when macOS Secure Event Input (`EnableSecureEventInput`) is active.
pub fn is_secure_event_input_enabled() -> bool {
    #[cfg(target_os = "macos")]
    {
        #[link(name = "Carbon", kind = "framework")]
        extern "C" {
            fn IsSecureEventInputEnabled() -> u8;
        }
        unsafe { IsSecureEventInputEnabled() != 0 }
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

/// Opens the requested macOS System Settings privacy pane (`accessibility` or `input_monitoring`).
pub fn open_privacy_pane(pane: &str) -> Result<(), MacPlatformError> {
    #[cfg(target_os = "macos")]
    {
        let url = match pane {
            "accessibility" => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
            }
            "input_monitoring" => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent"
            }
            other => {
                return Err(MacPlatformError::Permissions(format!(
                    "unknown privacy pane '{other}'"
                )));
            }
        };
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| MacPlatformError::Permissions(e.to_string()))?;
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = pane;
        Err(MacPlatformError::UnsupportedPlatform)
    }
}

#[cfg(target_os = "macos")]
fn check_accessibility(prompt_user: bool) -> bool {
    use core_foundation::base::{CFType, TCFType};
    use core_foundation::boolean::CFBoolean;
    use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
    use core_foundation::string::CFString;

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrusted() -> u8;
        fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> u8;
    }

    if !prompt_user {
        return unsafe { AXIsProcessTrusted() != 0 };
    }

    let key = CFString::from_static_string("AXTrustedCheckOptionPrompt");
    let val = CFBoolean::true_value();
    let opts = CFDictionary::<CFString, CFType>::from_CFType_pairs(&[(key, val.as_CFType())]);
    unsafe { AXIsProcessTrustedWithOptions(opts.as_concrete_TypeRef()) != 0 }
}

#[cfg(target_os = "macos")]
fn check_input_monitoring(prompt_user: bool) -> bool {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGPreflightListenEventAccess() -> u8;
        fn CGRequestListenEventAccess() -> u8;
    }

    let granted = unsafe { CGPreflightListenEventAccess() != 0 };
    if !granted && prompt_user {
        return unsafe { CGRequestListenEventAccess() != 0 };
    }
    granted
}
