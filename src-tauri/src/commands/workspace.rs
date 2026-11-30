use atlas_core::ProjectSummary;

use crate::error::CommandError;

/// Analyse a local directory and return a summary of its contents.
///
/// The path is provided by the frontend after an explicit folder selection.
/// This command reads file *metadata* only; it does not read file contents and
/// cannot execute anything.
#[tauri::command]
pub fn analyze_workspace(path: String) -> Result<ProjectSummary, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new(
            "invalid_path",
            "Choose a folder before running an analysis.",
        ));
    }

    log::info!(target: "atlas::commands", "analysing workspace {path}");
    atlas_core::analyze_directory(path).map_err(CommandError::from)
}
