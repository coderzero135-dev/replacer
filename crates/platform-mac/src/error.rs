use thiserror::Error;

/// Errors raised by the macOS CGEventTap, CGEventPost, AXUIElement, or permission layer.
#[derive(Debug, Error)]
pub enum MacPlatformError {
    #[error("failed to install macOS CGEventTap (verify Input Monitoring & Accessibility permissions): {0}")]
    EventTapInstall(String),

    #[error("CGEventPost failed: {0}")]
    EventPost(String),

    #[error("NSPasteboard operation failed: {0}")]
    Clipboard(String),

    #[error("permission helper failed: {0}")]
    Permissions(String),

    #[error("channel communication failed: {0}")]
    Channel(String),

    #[error("unsupported on non-macOS target")]
    UnsupportedPlatform,
}
