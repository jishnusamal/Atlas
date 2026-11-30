//! Logging setup.
//!
//! Logs go to stdout (development), the platform log directory (support), and
//! the webview console so frontend and backend events share a timeline.

use tauri_plugin_log::{Target, TargetKind};

/// Build the log plugin used by the application.
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_log::Builder::new()
        .level(log::LevelFilter::Info)
        .targets([
            Target::new(TargetKind::Stdout),
            Target::new(TargetKind::LogDir {
                file_name: Some("atlas".into()),
            }),
            Target::new(TargetKind::Webview),
        ])
        .build()
}

/// Record a startup banner once the application is ready.
pub fn record_startup(app: &tauri::AppHandle) {
    let package = app.package_info();
    log::info!(
        target: "atlas",
        "starting {} v{} ({}) on {}",
        package.name,
        package.version,
        app.config().identifier,
        std::env::consts::OS,
    );
}
