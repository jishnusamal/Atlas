//! File + stdout logger for engine analysis output.
//!
//! Captures [`log`] records emitted by `atlas-core` (and the shell) and writes
//! them to `logs/atlas.log` so a user can inspect exactly what the analysis
//! engine did during indexing and graph construction. Echoes to stdout as well
//! so the dev console / terminal sees the same timeline.

use log::{Level, Metadata, Record};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

/// Appends log records to `logs/atlas.log` and echoes them to stdout.
pub struct FileLogger {
    file: Mutex<Option<fs::File>>,
}

impl FileLogger {
    /// Create a logger writing into `log_dir` (created if missing).
    pub fn new(log_dir: &PathBuf) -> Self {
        let _ = fs::create_dir_all(log_dir);
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(log_dir.join("atlas.log"))
            .ok();
        Self {
            file: Mutex::new(file),
        }
    }
}

impl log::Log for FileLogger {
    fn enabled(&self, metadata: &Metadata) -> bool {
        metadata.level() <= Level::Info
    }

    fn log(&self, record: &Record) {
        if self.enabled(record.metadata()) {
            let line = format!(
                "[{}][{}] {}\n",
                record.level(),
                record.target(),
                record.args()
            );
            if let Ok(mut guard) = self.file.lock() {
                if let Some(f) = guard.as_mut() {
                    let _ = f.write_all(line.as_bytes());
                }
            }
            let _ = std::io::stdout().write_all(line.as_bytes());
        }
    }

    fn flush(&self) {}
}

/// Install the file logger as the global [`log`] logger.
///
/// Returns the log directory used so callers can surface it to the user.
pub fn init(log_dir: &PathBuf) -> Result<(), log::SetLoggerError> {
    let logger = Box::new(FileLogger::new(log_dir));
    // Leak intentionally: the logger lives for the whole process.
    let logger_ref: &'static dyn log::Log = Box::leak(logger);
    log::set_logger(logger_ref)?;
    log::set_max_level(log::LevelFilter::Info);
    Ok(())
}
