//! Atlas desktop shell.
//!
//! Layering rules:
//! - [`atlas_core`] performs all analysis and has no Tauri dependency.
//! - `commands` only validates input and adapts engine types for IPC.
//! - This module wires plugins, logging, and the command registry together.

use tauri::Manager;

mod commands;
mod error;
mod indexing;
mod logging;

/// Version of the engine crate, surfaced through `app_info`.
pub use atlas_core::VERSION as ENGINE_VERSION;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Debug)
                .targets([
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir {
                        file_name: Some("atlas".into()),
                    }),
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Webview),
                ])
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::repository::open_repository,
            commands::repository::read_directory,
            commands::repository::read_file,
            commands::workspace::analyze_workspace,
            commands::indexing::index_repository,
            commands::indexing::cancel_indexing,
            commands::indexing::reindex_repository,
            commands::indexing::get_index_status,
            commands::indexing::get_symbols,
            commands::indexing::search_symbols,
            commands::indexing::search_files,
            commands::indexing::search_content,
            commands::graph::get_dependency_graph,
            commands::overview::get_repository_overview,
        ])
        .setup(|app| {
            logging::record_startup(app.handle());
            let db_path = app
                .path()
                .app_data_dir()
                .unwrap_or_default()
                .join("index.sqlite");
            let state =
                indexing::IndexingState::new(db_path).expect("failed to open index database");
            app.manage(state);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Atlas");
}
