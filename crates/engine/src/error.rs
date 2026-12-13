use thiserror::Error;

/// Errors raised by the pure Replacer typing engine.
#[derive(Debug, Error)]
pub enum EngineError {
    #[error("invalid rule configuration: {0}")]
    InvalidRule(String),

    #[error("dictionary initialization failed: {0}")]
    DictionaryInit(String),

    #[error("input sink failed: {0}")]
    SinkFailure(String),

    #[error("prompt completion not found for id {0}")]
    UnknownPrompt(u64),
}
