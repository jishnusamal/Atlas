//! Logging setup.
//!
//! Uses [`tauri-plugin-log`] to forward engine and shell logs to stdout, the
//! platform log directory, and the webview console so frontend and backend
//! events share a timeline.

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
