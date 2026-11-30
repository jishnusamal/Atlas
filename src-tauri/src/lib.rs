//! Atlas desktop shell.
//!
//! Layering rules:
//! - [`atlas_core`] performs all analysis and has no Tauri dependency.
//! - `commands` only validates input and adapts engine types for IPC.
//! - This module wires plugins, logging, and the command registry together.

mod commands;
mod error;
mod logging;

/// Version of the engine crate, surfaced through `app_info`.
pub use atlas_core::VERSION as ENGINE_VERSION;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(logging::plugin())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::repository::open_repository,
            commands::repository::read_directory,
            commands::repository::read_file,
            commands::workspace::analyze_workspace,
        ])
        .setup(|app| {
            logging::record_startup(app.handle());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Atlas");
}
