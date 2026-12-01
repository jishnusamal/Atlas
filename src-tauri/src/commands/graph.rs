//! Graph query IPC commands.
//!
//! Builds the resolved dependency graph for an indexed repository by combining
//! the persisted raw module edges, symbols, and file list with tsconfig-based
//! path-alias resolution, all performed in the analysis engine.

use log::{debug, info, warn};
use std::path::Path;

use atlas_core::graph::{DependencyGraph, EdgeKind, RawModuleEdge};
use atlas_core::model::{Symbol, SymbolKind};
use tauri::State;

use crate::error::CommandError;
use crate::indexing::IndexingState;

/// Builds the resolved dependency graph for an indexed repository.
///
/// Returns [`CommandError::not_indexed`] when the repository has no index.
#[tauri::command]
#[allow(clippy::needless_borrow)]
pub fn get_dependency_graph(
    path: String,
    state: State<'_, IndexingState>,
) -> Result<DependencyGraph, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        warn!(target: "atlas::commands::graph", "get_dependency_graph called with empty path");
        return Err(CommandError::new(
            "invalid_path",
            "Choose a repository before viewing its graph.",
        ));
    }

    info!(target: "atlas::commands::graph", "get_dependency_graph path={}", path);

    let store = state
        .store
        .lock()
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id: Option<i64> = store
        .repo_id_for_path(&path)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id = match repo_id {
        Some(id) => id,
        None => {
            warn!(target: "atlas::commands::graph", "repository not indexed: {}", path);
            return Err(CommandError::new(
                "not_indexed",
                "Repository has not been indexed yet. Index it first.",
            ));
        }
    };

    debug!(target: "atlas::commands::graph", "repository id={} path={}", repo_id, path);

    let files = store
        .get_files(repo_id)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    debug!(target: "atlas::commands::graph", "loaded {} files", files.len());
    let symbols = store
        .get_symbols(repo_id, None)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?
        .into_iter()
        .filter_map(symbol_row_to_symbol)
        .collect::<Vec<Symbol>>();
    debug!(target: "atlas::commands::graph", "loaded {} symbols", symbols.len());
    let raw_edges = store
        .get_module_edges(repo_id)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?
        .into_iter()
        .map(|row| RawModuleEdge {
            source_file: row.source_file,
            specifier: row.specifier,
            line: row.line as usize,
            kind: edge_kind_from_str(&row.kind),
            symbol: row.symbol,
        })
        .collect::<Vec<RawModuleEdge>>();
    debug!(target: "atlas::commands::graph", "loaded {} raw module edges", raw_edges.len());

    let tsconfig_json = std::fs::read_to_string(Path::new(&path).join("tsconfig.json")).ok();
    debug!(target: "atlas::commands::graph", "tsconfig found={}", tsconfig_json.is_some());

    let graph = atlas_core::graph::build_dependency_graph(
        &path,
        &files,
        &raw_edges,
        &symbols,
        tsconfig_json.as_deref(),
    );
    info!(
        target: "atlas::commands::graph",
        "graph built nodes={} edges={} cycles={}",
        graph.nodes.len(),
        graph.edges.len(),
        graph.cycles.len()
    );
    Ok(graph)
}

fn symbol_row_to_symbol(row: crate::indexing::store::SymbolRow) -> Option<Symbol> {
    let kind = symbol_kind_from_str(&row.kind)?;
    Some(Symbol {
        name: row.name,
        kind,
        file_path: row.file_path,
        start_line: row.start_line as usize,
        end_line: row.end_line as usize,
        start_column: row.start_column as usize,
        end_column: row.end_column as usize,
        parent_name: row.parent_name,
        parent_kind: row.parent_kind.as_deref().and_then(symbol_kind_from_str),
        is_export: row.is_export,
    })
}

fn symbol_kind_from_str(s: &str) -> Option<SymbolKind> {
    match s {
        "function" => Some(SymbolKind::Function),
        "class" => Some(SymbolKind::Class),
        "method" => Some(SymbolKind::Method),
        "interface" => Some(SymbolKind::Interface),
        "type_alias" => Some(SymbolKind::TypeAlias),
        "enum" => Some(SymbolKind::Enum),
        "variable" => Some(SymbolKind::Variable),
        "import" => Some(SymbolKind::Import),
        "export" => Some(SymbolKind::Export),
        _ => None,
    }
}

fn edge_kind_from_str(s: &str) -> EdgeKind {
    match s {
        "re_export" => EdgeKind::ReExport,
        "symbol_ref" => EdgeKind::SymbolRef,
        _ => EdgeKind::Import,
    }
}
