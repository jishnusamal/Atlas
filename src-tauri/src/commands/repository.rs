//! Repository browsing commands.
//!
//! Thin IPC adapters over [`atlas_core`]: validate input, delegate to the
//! engine, and map engine errors into [`crate::error::CommandError`].

use atlas_core::{DirectoryEntry, ExclusionConfig, FileContent, ReadFileOptions, RepoInfo};

use crate::error::CommandError;

/// Open a local repository and return its metadata plus basic Git state.
#[tauri::command]
pub fn open_repository(path: String) -> Result<RepoInfo, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new(
            "invalid_path",
            "Choose a repository before opening it.",
        ));
    }

    log::info!(target: "atlas::commands", "opening repository {path}");
    atlas_core::open_repository(path).map_err(CommandError::from)
}

/// List the immediate children of `relative_dir` inside the repository at
/// `path`, respecting `.gitignore` and configured exclusions.
#[tauri::command]
pub fn read_directory(
    path: String,
    relative_dir: String,
) -> Result<Vec<DirectoryEntry>, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new(
            "invalid_path",
            "Choose a repository before browsing it.",
        ));
    }

    log::info!(
        target: "atlas::commands",
        "reading directory {path} ({relative_dir})"
    );
    atlas_core::read_directory(path, relative_dir, ExclusionConfig::default())
        .map_err(CommandError::from)
}

/// Read a single source file from the repository, capped at a safe byte limit.
#[tauri::command]
pub fn read_file(path: String, relative_path: String) -> Result<FileContent, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new(
            "invalid_path",
            "Choose a repository before opening a file.",
        ));
    }
    let relative_path = relative_path.trim();
    if relative_path.is_empty() {
        return Err(CommandError::new("invalid_path", "Choose a file to open."));
    }

    log::info!(
        target: "atlas::commands",
        "reading file {path} ({relative_path})"
    );
    atlas_core::read_file(path, relative_path, ReadFileOptions::default())
        .map_err(CommandError::from)
}
