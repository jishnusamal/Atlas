//! Logging setup.
//!
//! Logs go to `logs/atlas.log` (created next to the working directory) and to
//! stdout so frontend and backend events share a timeline. The analysis engine
//! (`atlas-core`) emits [`log`] records; this module installs the concrete
//! logger that receives them.

use std::path::PathBuf;

pub use crate::file_logger::init;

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
    log::info!(target: "atlas", "log directory: {}", PathBuf::from("logs").join("atlas.log").display());
}
