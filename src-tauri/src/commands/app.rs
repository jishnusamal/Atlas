use serde::Serialize;
use tauri::Manager;

/// Application metadata exposed to the shell UI.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub identifier: String,
    pub platform: String,
    pub engine_version: String,
    pub log_directory: Option<String>,
}

/// Returns static application metadata. Contains no user or machine specific data.
#[tauri::command]
pub fn app_info(app: tauri::AppHandle) -> AppInfo {
    let package = app.package_info();
    let log_directory = app
        .path()
        .app_log_dir()
        .ok()
        .map(|path| path.to_string_lossy().into_owned());

    AppInfo {
        name: package.name.clone(),
        version: package.version.to_string(),
        identifier: app.config().identifier.clone(),
        platform: std::env::consts::OS.to_owned(),
        engine_version: atlas_core::VERSION.to_owned(),
        log_directory,
    }
}
