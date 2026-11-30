//! Atlas analysis engine.
//!
//! This crate is intentionally independent of Tauri, the desktop shell, and the
//! webview. Everything here is plain Rust operating on local files so it can be
//! unit tested without spawning an application window.
//!
//! The shell crate (`src-tauri`) is responsible for validation, IPC, and
//! presentation concerns. It must not contain analysis logic.

pub mod error;
pub mod model;
pub mod scanner;

/// Version of the analysis engine, independent of the desktop shell version.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub use error::{AtlasError, Result};
pub use model::{AnalyzeOptions, LanguageStat, ProjectSummary};
pub use scanner::analyze_directory;
