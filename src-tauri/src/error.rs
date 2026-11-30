//! Error type shared by every Tauri command.
//!
//! Commands never return raw engine errors. The engine error is mapped into a
//! stable `{ code, message }` shape so the frontend can branch on `code`
//! instead of parsing human readable messages.

use atlas_core::AtlasError;
use serde::Serialize;

/// Serialized command failure delivered to the frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    /// Stable machine readable identifier.
    pub code: String,
    /// Human readable explanation, safe to display in the UI.
    pub message: String,
}

impl CommandError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
}

impl std::fmt::Display for CommandError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for CommandError {}

impl From<AtlasError> for CommandError {
    fn from(error: AtlasError) -> Self {
        let code = match error {
            AtlasError::NotFound(_) => "path_not_found",
            AtlasError::NotADirectory(_) => "not_a_directory",
            AtlasError::Io { .. } => "io_error",
            AtlasError::FileTooLarge { .. } => "file_too_large",
            AtlasError::NotReadable { .. } => "not_readable",
            AtlasError::BinaryFile { .. } => "binary_file",
        };

        Self::new(code, error.to_string())
    }
}
