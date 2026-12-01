//! Indexing IPC commands.
//!
//! Thin adapters over [`atlas_core::Indexer`] and the shell-owned
//! [`crate::indexing::store::IndexStore`].

use std::path::Path;
use std::sync::atomic::Ordering;

use atlas_core::{IndexOptions, IndexStatus, Indexer, ProgressEvent, RawModuleEdge};
use serde::Serialize;
use tauri::State;

use crate::error::CommandError;
use crate::indexing::IndexingState;

/// Serializable result returned to the frontend after an index run.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexingResultDto {
    pub status: String,
    pub files: usize,
    pub symbols: usize,
    pub errors: usize,
}

impl From<atlas_core::IndexResult> for IndexingResultDto {
    fn from(result: atlas_core::IndexResult) -> Self {
        Self {
            status: status_str(result.status).to_owned(),
            files: result.files,
            symbols: result.symbols,
            errors: result.errors.len(),
        }
    }
}

fn status_str(status: IndexStatus) -> &'static str {
    match status {
        IndexStatus::Complete => "complete",
        IndexStatus::Cancelled => "cancelled",
        IndexStatus::Failed => "failed",
    }
}

/// Core indexing logic shared by `index_repository` and `reindex_repository`.
async fn index_inner(state: &IndexingState, path: &str) -> Result<IndexingResultDto, CommandError> {
    let repo_name = Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(path)
        .to_owned();

    let store = state.store.clone();
    let cancelled = state.cancelled.clone();

    let repo_id = {
        let mut store = store
            .lock()
            .map_err(|e| CommandError::new("db_error", e.to_string()))?;
        store
            .upsert_repository(path, &repo_name)
            .map_err(|e| CommandError::new("db_error", e.to_string()))?
    };

    let path_owned = path.to_owned();

    {
        let mut store = store
            .lock()
            .map_err(|e| CommandError::new("db_error", e.to_string()))?;
        store
            .set_index_status(repo_id, "indexing", 0, 0, 0)
            .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    }

    let result = tauri::async_runtime::spawn_blocking(
        move || -> Result<atlas_core::IndexResult, CommandError> {
            let mut indexer = Indexer::new().map_err(CommandError::from)?;
            let mut files_seen = 0usize;
            let mut symbols_seen = 0usize;
            let store_for_symbols = store.clone();
            let store_for_progress = store.clone();
            let mut all_edges: Vec<RawModuleEdge> = Vec::new();

            let result = indexer.index(
                Path::new(&path_owned),
                IndexOptions::default(),
                &cancelled,
                move |file_path, content, symbols| {
                    let Ok(mut store) = store_for_symbols.lock() else {
                        return;
                    };
                    let language = if file_path.ends_with(".tsx") {
                        "tsx"
                    } else {
                        "typescript"
                    };
                    let Ok(file_id) = store.upsert_file(repo_id, file_path, language) else {
                        return;
                    };
                    let _ = store.replace_symbols_for_file(file_id, content, symbols);
                },
                |_file_path, edges| {
                    all_edges.extend(edges.to_vec());
                },
                move |event| match event {
                    ProgressEvent::FileIndexed { symbol_count, .. } => {
                        files_seen += 1;
                        symbols_seen += symbol_count;
                        let Ok(mut store) = store_for_progress.lock() else {
                            return;
                        };
                        let _ = store.set_index_status(
                            repo_id,
                            "indexing",
                            files_seen as i64,
                            files_seen as i64,
                            symbols_seen as i64,
                        );
                    }
                    ProgressEvent::Complete {
                        files,
                        symbols,
                        errors: _,
                    } => {
                        let Ok(mut store) = store_for_progress.lock() else {
                            return;
                        };
                        let _ = store.set_index_status(
                            repo_id,
                            "complete",
                            files as i64,
                            files as i64,
                            symbols as i64,
                        );
                    }
                },
            );

            // Final status row reflects the actual outcome.
            let Ok(mut store) = store.lock() else {
                return Ok(result);
            };
            let status_str = status_str(result.status);
            let _ = store.set_index_status(
                repo_id,
                status_str,
                result.files as i64,
                result.files as i64,
                result.symbols as i64,
            );
            // Persist the raw module edges extracted during indexing.
            let _ = store.save_module_edges(repo_id, &all_edges);
            drop(store);

            Ok(result)
        },
    )
    .await
    .map_err(|e| CommandError::new("index_failed", e.to_string()))??;

    Ok(IndexingResultDto::from(result))
}

/// Index a repository, persisting symbols to SQLite as each file is processed.
#[tauri::command]
pub async fn index_repository(
    path: String,
    state: State<'_, IndexingState>,
) -> Result<IndexingResultDto, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new(
            "invalid_path",
            "Choose a repository before indexing it.",
        ));
    }

    state.cancelled.store(false, Ordering::SeqCst);

    index_inner(&state, path).await
}

/// Request cancellation of the in-progress index job.
#[tauri::command]
pub fn cancel_indexing(state: State<'_, IndexingState>) -> Result<(), CommandError> {
    state.cancelled.store(true, Ordering::SeqCst);
    Ok(())
}

/// Re-index a repository: clears existing rows then indexes again.
#[tauri::command]
pub async fn reindex_repository(
    path: String,
    state: State<'_, IndexingState>,
) -> Result<IndexingResultDto, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new(
            "invalid_path",
            "Choose a repository before re-indexing it.",
        ));
    }

    let store = state.store.clone();
    {
        let mut store = store
            .lock()
            .map_err(|e| CommandError::new("db_error", e.to_string()))?;
        store
            .delete_repository(path)
            .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    }

    state.cancelled.store(false, Ordering::SeqCst);

    index_inner(&state, path).await
}

/// Query the indexing status for a repository root path.
#[tauri::command]
pub fn get_index_status(
    path: String,
    state: State<'_, IndexingState>,
) -> Result<Option<crate::indexing::store::IndexStatusRecord>, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new("invalid_path", "Choose a repository."));
    }
    let store = state
        .store
        .lock()
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    store
        .get_index_status(path)
        .map_err(|e| CommandError::new("db_error", e.to_string()))
}

/// Query persisted symbols for a repository, optionally filtered to one file.
#[tauri::command]
pub fn get_symbols(
    path: String,
    relative_path: Option<String>,
    state: State<'_, IndexingState>,
) -> Result<Vec<crate::indexing::store::SymbolRow>, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new("invalid_path", "Choose a repository."));
    }
    let store = state
        .store
        .lock()
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id: Option<i64> = store
        .repo_id_for_path(path)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id = match repo_id {
        Some(id) => id,
        None => return Ok(Vec::new()),
    };
    store
        .get_symbols(repo_id, relative_path.as_deref())
        .map_err(|e| CommandError::new("db_error", e.to_string()))
}

/// Search persisted symbols with optional filters on name, kind, directory,
/// file, and export status.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn search_symbols(
    path: String,
    name: Option<String>,
    kind: Option<String>,
    directory: Option<String>,
    file: Option<String>,
    is_export: Option<bool>,
    limit: Option<usize>,
    state: State<'_, IndexingState>,
) -> Result<Vec<crate::indexing::store::SymbolRow>, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new("invalid_path", "Choose a repository."));
    }
    let store = state
        .store
        .lock()
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id: Option<i64> = store
        .repo_id_for_path(path)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id = match repo_id {
        Some(id) => id,
        None => return Ok(Vec::new()),
    };
    store
        .search_symbols(
            repo_id,
            name.as_deref(),
            kind.as_deref(),
            directory.as_deref(),
            file.as_deref(),
            is_export,
            limit,
        )
        .map_err(|e| CommandError::new("db_error", e.to_string()))
}

/// Search indexed filenames matching `query` (substring match).
#[tauri::command]
pub fn search_files(
    path: String,
    query: String,
    limit: Option<usize>,
    state: State<'_, IndexingState>,
) -> Result<Vec<String>, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new("invalid_path", "Choose a repository."));
    }
    let store = state
        .store
        .lock()
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id: Option<i64> = store
        .repo_id_for_path(path)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id = match repo_id {
        Some(id) => id,
        None => return Ok(Vec::new()),
    };
    store
        .search_files(repo_id, &query, limit)
        .map_err(|e| CommandError::new("db_error", e.to_string()))
}

/// Search indexed file contents via FTS5.
#[tauri::command]
pub fn search_content(
    path: String,
    query: String,
    limit: Option<usize>,
    state: State<'_, IndexingState>,
) -> Result<Vec<crate::indexing::store::ContentHit>, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new("invalid_path", "Choose a repository."));
    }
    let store = state
        .store
        .lock()
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id: Option<i64> = store
        .repo_id_for_path(path)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id = match repo_id {
        Some(id) => id,
        None => return Ok(Vec::new()),
    };
    store
        .search_content(repo_id, &query, limit)
        .map_err(|e| CommandError::new("db_error", e.to_string()))
}
