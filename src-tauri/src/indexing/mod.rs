//! Indexing state shared between Tauri commands.
//!
//! The shell owns the SQLite index database. One indexing job runs at a time;
//! cancellation is signalled through the shared [`AtomicBool`].

pub mod store;

use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use crate::error::CommandError;
use crate::indexing::store::IndexStore;

/// Shared mutable state for index jobs.
pub struct IndexingState {
    /// The SQLite index store.
    pub store: Arc<Mutex<IndexStore>>,
    /// Set to `true` to request cancellation of the in-progress index job.
    pub cancelled: Arc<AtomicBool>,
}

impl IndexingState {
    pub fn new(db_path: PathBuf) -> Result<Self, CommandError> {
        let store =
            IndexStore::open(&db_path).map_err(|e| CommandError::new("db_error", e.to_string()))?;
        Ok(Self {
            store: Arc::new(Mutex::new(store)),
            cancelled: Arc::new(AtomicBool::new(false)),
        })
    }
}
