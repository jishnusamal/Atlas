//! Repository overview IPC command.
//!
//! Aggregates all overview data in a single call so the frontend can render the
//! Repository Overview without multiple round-trips. Reuses existing store
//! queries and the dependency-graph builder from [`crate::commands::graph`].

use log::{debug, info};
use std::path::Path;

use atlas_core::graph::{EdgeKind, RawModuleEdge, build_dependency_graph};
use atlas_core::model::{Symbol, SymbolKind};
use tauri::State;

use crate::error::CommandError;
use crate::indexing::IndexingState;

/// Aggregated overview data for a repository.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryOverviewDto {
    /// Repository identity and git state.
    pub repo: crate::indexing::store::RepoInfoDto,
    /// Indexing status.
    pub index_status: Option<crate::indexing::store::IndexStatusRecord>,
    /// Symbol counts grouped by syntactic kind.
    pub symbol_kind_counts: Vec<SymbolKindCount>,
    /// Total number of symbols across all kinds.
    pub total_symbols: usize,
    /// Dependency resolution statistics.
    pub dependency_stats: DependencyStats,
    /// Language distribution from workspace analysis.
    pub languages: Vec<atlas_core::model::LanguageStat>,
}

/// Count of symbols for a single syntactic kind.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolKindCount {
    pub kind: String,
    pub count: usize,
}

/// Dependency resolution statistics derived from the graph.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DependencyStats {
    /// Total dependency edges.
    pub total: usize,
    /// Edges that resolved to a single indexed file.
    pub resolved: usize,
    /// Edges with multiple candidate targets.
    pub ambiguous: usize,
    /// Edges that could not be resolved.
    pub unresolved: usize,
    /// Number of detected circular dependency cycles.
    pub cycle_count: usize,
}

/// Builds the repository overview for a repository.
///
/// Works whether or not the repository has been indexed. When not indexed,
/// returns repository identity with zeroed statistics.
#[tauri::command]
pub fn get_repository_overview(
    path: String,
    state: State<'_, IndexingState>,
) -> Result<RepositoryOverviewDto, CommandError> {
    let path = path.trim();
    if path.is_empty() {
        return Err(CommandError::new(
            "invalid_path",
            "Choose a repository before viewing its overview.",
        ));
    }

    debug!(target: "atlas::commands::overview", "get_repository_overview path={}", path);

    let store = state
        .store
        .lock()
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;
    let repo_id: Option<i64> = store
        .repo_id_for_path(path)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;

    // Repository identity + git state (lightweight filesystem check).
    let repo = atlas_core::open_repository(path)
        .map(|r| crate::indexing::store::RepoInfoDto {
            root: r.root,
            name: r.name,
            is_git_repo: r.is_git_repo,
            branch: r.branch,
            file_count: r.file_count,
            directory_count: r.directory_count,
            total_bytes: r.total_bytes,
        })
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;

    // Indexing status (None when not indexed).
    let index_status = store
        .get_index_status(path)
        .map_err(|e| CommandError::new("db_error", e.to_string()))?;

    // When not indexed, all symbol/edge/language data is empty.
    let (symbols, files, raw_edges) = match repo_id {
        Some(id) => {
            let syms = store
                .get_symbols(id, None)
                .map_err(|e| CommandError::new("db_error", e.to_string()))?;
            let fls = store
                .get_files(id)
                .map_err(|e| CommandError::new("db_error", e.to_string()))?;
            let eds = store
                .get_module_edges(id)
                .map_err(|e| CommandError::new("db_error", e.to_string()))?;
            (syms, fls, eds)
        }
        None => (Vec::new(), Vec::new(), Vec::new()),
    };

    // Symbols grouped by kind.
    let mut kind_counts: std::collections::BTreeMap<String, usize> =
        std::collections::BTreeMap::new();
    for symbol in &symbols {
        *kind_counts.entry(symbol.kind.clone()).or_insert(0) += 1;
    }
    let symbol_kind_counts: Vec<SymbolKindCount> = kind_counts
        .into_iter()
        .map(|(kind, count)| SymbolKindCount { kind, count })
        .collect();
    let total_symbols = symbols.len();

    // Dependency statistics from the graph builder.
    let raw_module_edges: Vec<RawModuleEdge> = raw_edges
        .into_iter()
        .map(|row| RawModuleEdge {
            source_file: row.source_file,
            specifier: row.specifier,
            line: row.line as usize,
            kind: match row.kind.as_str() {
                "re_export" => EdgeKind::ReExport,
                "symbol_ref" => EdgeKind::SymbolRef,
                _ => EdgeKind::Import,
            },
            symbol: row.symbol,
        })
        .collect();

    let symbol_models: Vec<Symbol> = symbols
        .into_iter()
        .filter_map(|row| {
            let kind = match row.kind.as_str() {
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
            }?;
            Some(Symbol {
                name: row.name,
                kind,
                file_path: row.file_path,
                start_line: row.start_line as usize,
                end_line: row.end_line as usize,
                start_column: row.start_column as usize,
                end_column: row.end_column as usize,
                parent_name: row.parent_name,
                parent_kind: row.parent_kind.as_deref().and_then(|k| match k {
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
                }),
                is_export: row.is_export,
            })
        })
        .collect();

    let tsconfig_json = std::fs::read_to_string(Path::new(&path).join("tsconfig.json")).ok();
    let graph = build_dependency_graph(
        path,
        &files,
        &raw_module_edges,
        &symbol_models,
        tsconfig_json.as_deref(),
    );

    let resolved = graph
        .edges
        .iter()
        .filter(|e| matches!(e.resolution, atlas_core::graph::ResolutionStatus::Resolved))
        .count();
    let ambiguous = graph
        .edges
        .iter()
        .filter(|e| matches!(e.resolution, atlas_core::graph::ResolutionStatus::Ambiguous))
        .count();
    let unresolved = graph
        .edges
        .iter()
        .filter(|e| {
            matches!(
                e.resolution,
                atlas_core::graph::ResolutionStatus::Unresolved
            )
        })
        .count();

    let dependency_stats = DependencyStats {
        total: graph.edges.len(),
        resolved,
        ambiguous,
        unresolved,
        cycle_count: graph.cycles.len(),
    };

    // Language distribution from indexed files.
    let language_rows = match repo_id {
        Some(id) => store
            .get_language_stats(id)
            .map_err(|e| CommandError::new("db_error", e.to_string()))?,
        None => Vec::new(),
    };
    let total_files: u64 = language_rows.iter().map(|r| r.file_count).sum();
    let languages: Vec<atlas_core::model::LanguageStat> = language_rows
        .into_iter()
        .map(|row| {
            let share = if total_files > 0 {
                row.file_count as f32 / total_files as f32
            } else {
                0.0
            };
            atlas_core::model::LanguageStat {
                language: row.language,
                files: row.file_count,
                bytes: 0,
                share,
            }
        })
        .collect();

    info!(
        target: "atlas::commands::overview",
        "overview built symbols={} deps={} cycles={}",
        total_symbols,
        graph.edges.len(),
        graph.cycles.len()
    );

    Ok(RepositoryOverviewDto {
        repo,
        index_status,
        symbol_kind_counts,
        total_symbols,
        dependency_stats,
        languages,
    })
}
