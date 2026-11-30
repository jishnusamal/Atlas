use std::path::PathBuf;

use thiserror::Error;

/// Errors produced by the analysis engine.
///
/// The shell layer is expected to translate these into its own serializable
/// command error type instead of leaking engine internals to the frontend.
#[derive(Debug, Error)]
pub enum AtlasError {
    /// The requested root path does not exist.
    #[error("path does not exist: {0}")]
    NotFound(PathBuf),

    /// The requested root path exists but is not a directory.
    #[error("path is not a directory: {0}")]
    NotADirectory(PathBuf),

    /// The filesystem rejected an operation.
    #[error("filesystem error at {path}: {source}")]
    Io {
        /// Path that triggered the failure.
        path: PathBuf,
        /// Underlying operating-system error.
        #[source]
        source: std::io::Error,
    },

    /// A file exceeds the read cap and cannot be opened in the viewer.
    #[error("file is too large to read: {path} ({bytes} bytes)")]
    FileTooLarge { path: PathBuf, bytes: u64 },

    /// A file exists but cannot be read (permissions / encoding).
    #[error("file is not readable: {path}")]
    NotReadable { path: PathBuf },

    /// A file is binary (not valid UTF-8) and cannot be rendered as source.
    #[error("file is binary and cannot be displayed: {path}")]
    BinaryFile { path: PathBuf },
}

impl AtlasError {
    pub(crate) fn io(path: impl Into<PathBuf>, source: std::io::Error) -> Self {
        Self::Io {
            path: path.into(),
            source,
        }
    }
}

/// Convenience result alias used across the engine.
pub type Result<T> = std::result::Result<T, AtlasError>;
