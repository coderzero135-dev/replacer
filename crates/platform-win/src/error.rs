use thiserror::Error;

/// Errors raised by the Windows keyboard hook, output injection, or UIA integration.
#[derive(Debug, Error)]
pub enum WinPlatformError {
    #[error("failed to install Windows hook: {0}")]
    HookInstall(String),

    #[error("SendInput failed: {0}")]
    SendInput(String),

    #[error("clipboard operation failed: {0}")]
    Clipboard(String),

    #[error("UI Automation error: {0}")]
    Uia(String),

    #[error("channel communication failed: {0}")]
    Channel(String),

    #[error("unsupported on non-Windows target")]
    UnsupportedPlatform,
}
