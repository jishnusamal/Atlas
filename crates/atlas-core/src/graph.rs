//! Dependency graph construction for indexed TypeScript repositories.
//!
//! This module takes the raw module specifiers extracted by the parser, resolves
//! them against the indexed file set (respecting relative imports and tsconfig path
//! aliases), builds a directed graph of repository/file/symbol nodes, and detects
//! circular dependencies. All logic is pure and testable without a display server.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::Path;

use log::{debug, info, warn};
use serde::{Deserialize, Serialize};

use crate::model::Symbol;

/// Resolution status of a dependency edge.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ResolutionStatus {
    /// The specifier resolved to a single indexed file.
    #[default]
    Unresolved,
    /// Multiple candidate files matched; the edge is not certain.
    Ambiguous,
    /// The specifier resolved to a single indexed file.
    Resolved,
}

/// Kind of module-level dependency edge.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EdgeKind {
    Import,
    ReExport,
    SymbolRef,
}

/// Kind of graph node.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum NodeKind {
    Repository,
    File,
    Symbol,
}

/// A raw, unresolved module dependency extracted from source by the parser.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawModuleEdge {
    /// File containing the import/export statement (relative to repo root).
    pub source_file: String,
    /// The module specifier string as written in source.
    pub specifier: String,
    /// 1-based line of the statement.
    pub line: usize,
    /// Import or re-export.
    pub kind: EdgeKind,
    /// Optional imported/exported symbol name.
    pub symbol: Option<String>,
}

/// A node in the dependency graph.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    /// Stable node identifier.
    pub id: String,
    pub kind: NodeKind,
    /// Human readable label.
    pub label: String,
    /// Relative file path for file/symbol nodes.
    pub file_path: Option<String>,
    /// Symbol name for symbol nodes.
    pub symbol_name: Option<String>,
    /// 1-based start line for symbol nodes.
    pub start_line: Option<usize>,
}

/// An edge in the dependency graph, direction source -> target.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    /// Stable edge identifier.
    pub id: String,
    pub source: String,
    pub target: String,
    pub kind: EdgeKind,
    pub resolution: ResolutionStatus,
    /// Candidate resolved targets when resolution is ambiguous.
    pub candidates: Vec<String>,
    /// Source file where the edge originates (relative to repo root).
    pub source_file: String,
    /// 1-based line in the source file.
    pub line: usize,
}

/// The resolved dependency graph for a repository.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DependencyGraph {
    /// Absolute repository root path.
    pub repo_root: String,
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
    /// Cycles detected as lists of file paths; each inner list forms a cycle
    /// (the last element imports the first). Self-loops are single-element lists.
    pub cycles: Vec<Vec<String>>,
}

/// Parsed subset of tsconfig.json needed for path alias resolution.
#[derive(Debug, Clone, Default, Deserialize)]
struct TsConfig {
    #[serde(rename = "compilerOptions")]
    compiler_options: Option<CompilerOptions>,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct CompilerOptions {
    #[serde(rename = "baseUrl")]
    base_url: Option<String>,
    paths: Option<BTreeMap<String, Vec<String>>>,
}

/// Result of resolving a single specifier.
#[derive(Debug, Clone, PartialEq)]
struct ResolutionResult {
    status: ResolutionStatus,
    /// Resolved relative file path(s). One entry when Resolved, multiple when Ambiguous.
    candidates: Vec<String>,
}

fn node_id_file(file_path: &str) -> String {
    format!("file:{}", file_path)
}

fn node_id_symbol(file_path: &str, symbol: &str) -> String {
    format!("symbol:{}:{}", file_path, symbol)
}

/// Build the resolved dependency graph for a repository.
///
/// `files` are the indexed relative file paths. `raw_edges` are the raw module
/// specifiers extracted during indexing. `symbols` are the indexed symbols used
/// for symbol-level edges. `tsconfig_json` is the optional raw tsconfig.json text
/// (read from the repo root by the caller).
pub fn build_dependency_graph(
    repo_root: &str,
    files: &[String],
    raw_edges: &[RawModuleEdge],
    symbols: &[Symbol],
    tsconfig_json: Option<&str>,
) -> DependencyGraph {
    info!(
        target: "atlas::graph",
        "building dependency graph root={} files={} raw_edges={} symbols={} tsconfig={}",
        repo_root,
        files.len(),
        raw_edges.len(),
        symbols.len(),
        tsconfig_json.is_some()
    );
    let file_set: BTreeSet<String> = files.iter().cloned().collect();
    let tsconfig = tsconfig_json
        .and_then(|text| serde_json::from_str::<TsConfig>(text).ok())
        .unwrap_or_default();

    let compiler_options = tsconfig.compiler_options.as_ref();

    let base_url = compiler_options
        .and_then(|c| c.base_url.as_deref())
        .filter(|b| !b.is_empty())
        .map(normalize_dir);
    let path_mappings: Vec<(String, Vec<String>)> = compiler_options
        .and_then(|c| c.paths.as_ref())
        .unwrap_or(&BTreeMap::new())
        .iter()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();

    // Index symbols by (file, name) for symbol-level matching.
    let mut exports_by_file: HashMap<String, Vec<&Symbol>> = HashMap::new();
    let mut imports_by_file: HashMap<String, Vec<&Symbol>> = HashMap::new();
    for symbol in symbols {
        match symbol.kind {
            crate::model::SymbolKind::Export
            | crate::model::SymbolKind::Function
            | crate::model::SymbolKind::Class
            | crate::model::SymbolKind::Method
            | crate::model::SymbolKind::Interface
            | crate::model::SymbolKind::TypeAlias
            | crate::model::SymbolKind::Enum
            | crate::model::SymbolKind::Variable => {
                if symbol.is_export {
                    exports_by_file
                        .entry(symbol.file_path.clone())
                        .or_default()
                        .push(symbol);
                }
            }
            crate::model::SymbolKind::Import => {
                imports_by_file
                    .entry(symbol.file_path.clone())
                    .or_default()
                    .push(symbol);
            }
        }
    }

    // Build file nodes (all indexed files) plus a repository node.
    let mut nodes: Vec<GraphNode> = vec![GraphNode {
        id: "repo".to_owned(),
        kind: NodeKind::Repository,
        label: Path::new(repo_root)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(repo_root)
            .to_owned(),
        file_path: None,
        symbol_name: None,
        start_line: None,
    }];
    let mut file_node_ids: HashMap<String, String> = HashMap::new();
    for file in files {
        let id = node_id_file(file);
        file_node_ids.insert(file.clone(), id.clone());
        nodes.push(GraphNode {
            id,
            kind: NodeKind::File,
            label: file.clone(),
            file_path: Some(file.clone()),
            symbol_name: None,
            start_line: None,
        });
    }

    // Resolve raw module edges into graph edges.
    let mut edges: Vec<GraphEdge> = Vec::new();
    let mut edge_counter = 0usize;
    let mut file_adjacency: HashMap<String, Vec<String>> = HashMap::new();
    let mut symbol_edges: Vec<(&str, &str, ResolutionStatus, String, usize)> = Vec::new();

    for raw in raw_edges {
        if !file_set.contains(&raw.source_file) {
            continue;
        }
        let resolution = resolve_specifier(
            &raw.specifier,
            &raw.source_file,
            &file_set,
            base_url.as_deref(),
            &path_mappings,
        );
        let candidates = resolution.candidates.clone();
        let target_id = match resolution.status {
            ResolutionStatus::Resolved => {
                let target = &candidates[0];
                file_adjacency
                    .entry(raw.source_file.clone())
                    .or_default()
                    .push(target.clone());
                Some(node_id_file(target))
            }
            ResolutionStatus::Ambiguous => {
                for cand in &candidates {
                    file_adjacency
                        .entry(raw.source_file.clone())
                        .or_default()
                        .push(cand.clone());
                }
                None
            }
            ResolutionStatus::Unresolved => None,
        };

        // Module-level edge source file -> target file (when resolved).
        if let Some(target_id) = target_id {
            edge_counter += 1;
            edges.push(GraphEdge {
                id: format!("edge-{}", edge_counter),
                source: node_id_file(&raw.source_file),
                target: target_id,
                kind: raw.kind,
                resolution: resolution.status,
                candidates,
                source_file: raw.source_file.clone(),
                line: raw.line,
            });
        } else {
            // Unresolved or ambiguous module-level edge still represented as an
            // edge to a virtual target so it is visible in the graph, flagged by
            // resolution status rather than hidden.
            let target_label = if resolution.status == ResolutionStatus::Ambiguous {
                candidates.join(", ")
            } else {
                raw.specifier.clone()
            };
            let target_id = format!("unresolved:{}", edge_counter);
            edge_counter += 1;
            nodes.push(GraphNode {
                id: target_id.clone(),
                kind: NodeKind::File,
                label: target_label,
                file_path: None,
                symbol_name: None,
                start_line: None,
            });
            edges.push(GraphEdge {
                id: format!("edge-{}", edge_counter),
                source: node_id_file(&raw.source_file),
                target: target_id.clone(),
                kind: raw.kind,
                resolution: resolution.status,
                candidates,
                source_file: raw.source_file.clone(),
                line: raw.line,
            });
        }

        // Symbol-level edges: import binding -> matching export in target file.
        if let Some(target) = resolution.candidates.first() {
            let importers = imports_by_file
                .get(&raw.source_file)
                .cloned()
                .unwrap_or_default();
            let exports = exports_by_file.get(target).cloned().unwrap_or_default();
            for imp in &importers {
                let imp_name = &imp.name;
                for exp in &exports {
                    if exp.name == *imp_name {
                        symbol_edges.push((
                            imp_name,
                            &exp.name,
                            resolution.status,
                            raw.source_file.clone(),
                            raw.line,
                        ));
                    }
                }
            }
        }
    }

    // Add symbol nodes for import/export symbols and symbol-ref edges.
    let mut symbol_node_ids: HashMap<(String, String), String> = HashMap::new();
    for symbol in symbols {
        match symbol.kind {
            crate::model::SymbolKind::Import
            | crate::model::SymbolKind::Export
            | crate::model::SymbolKind::Function
            | crate::model::SymbolKind::Class
            | crate::model::SymbolKind::Interface
            | crate::model::SymbolKind::TypeAlias
            | crate::model::SymbolKind::Enum
            | crate::model::SymbolKind::Variable
                if symbol.is_export || matches!(symbol.kind, crate::model::SymbolKind::Import) =>
            {
                let key = (symbol.file_path.clone(), symbol.name.clone());
                if symbol_node_ids.contains_key(&key) {
                    continue;
                }
                let id = node_id_symbol(&symbol.file_path, &symbol.name);
                symbol_node_ids.insert(key, id.clone());
                nodes.push(GraphNode {
                    id,
                    kind: NodeKind::Symbol,
                    label: symbol.name.clone(),
                    file_path: Some(symbol.file_path.clone()),
                    symbol_name: Some(symbol.name.clone()),
                    start_line: Some(symbol.start_line),
                });
            }
            _ => {}
        }
    }

    let mut symbol_edge_counter = edges.len();
    for (imp_name, exp_name, status, source_file, line) in symbol_edges {
        let source_id = symbol_node_ids.get(&(source_file.clone(), imp_name.to_owned()));
        // Find target export symbol node across all files (name match).
        let target_id = symbol_node_ids.iter().find_map(|((fp, name), id)| {
            if name == exp_name {
                Some((fp.as_str(), id.as_str()))
            } else {
                None
            }
        });
        if let Some((_, target_id)) = target_id {
            if let Some(source_id) = source_id {
                symbol_edge_counter += 1;
                edges.push(GraphEdge {
                    id: format!("edge-{}", symbol_edge_counter),
                    source: source_id.clone(),
                    target: target_id.to_owned(),
                    kind: EdgeKind::SymbolRef,
                    resolution: status,
                    candidates: Vec::new(),
                    source_file,
                    line,
                });
            }
        }
    }

    // Cycle detection over file->file resolved edges.
    let cycles = detect_cycles(&file_adjacency);

    let resolved_count = edges
        .iter()
        .filter(|e| e.resolution == ResolutionStatus::Resolved)
        .count();
    let ambiguous_count = edges
        .iter()
        .filter(|e| e.resolution == ResolutionStatus::Ambiguous)
        .count();
    let unresolved_count = edges
        .iter()
        .filter(|e| e.resolution == ResolutionStatus::Unresolved)
        .count();
    info!(
        target: "atlas::graph",
        "graph built nodes={} edges={} resolved={} ambiguous={} unresolved={} cycles={}",
        nodes.len(),
        edges.len(),
        resolved_count,
        ambiguous_count,
        unresolved_count,
        cycles.len()
    );

    DependencyGraph {
        repo_root: repo_root.to_owned(),
        nodes,
        edges,
        cycles,
    }
}

/// Resolve a module specifier against the indexed file set.
fn resolve_specifier(
    specifier: &str,
    importer_file: &str,
    files: &BTreeSet<String>,
    base_url: Option<&str>,
    path_mappings: &[(String, Vec<String>)],
) -> ResolutionResult {
    // Relative imports: ./ or ../
    if specifier.starts_with("./") || specifier.starts_with("../") {
        return resolve_relative(specifier, importer_file, files);
    }

    // Path alias mappings from tsconfig.
    for (pattern, substitutions) in path_mappings {
        if let Some(matched) = match_alias_pattern(pattern, specifier) {
            let mut candidates: Vec<String> = Vec::new();
            for sub in substitutions {
                let resolved = sub.replace("*", &matched);
                let full = match base_url {
                    Some(base) if !base.is_empty() => format!("{}/{}", base, resolved),
                    _ => resolved,
                };
                if let Some(found) = try_resolve_file(&full, files) {
                    candidates.push(found);
                }
            }
            if candidates.len() == 1 {
                debug!(
                    target: "atlas::graph",
                    "resolved specifier '{}' in {} -> {}",
                    specifier,
                    importer_file,
                    candidates[0]
                );
                return ResolutionResult {
                    status: ResolutionStatus::Resolved,
                    candidates,
                };
            }
            if !candidates.is_empty() {
                warn!(
                    target: "atlas::graph",
                    "ambiguous specifier '{}' in {} -> {} candidates",
                    specifier,
                    importer_file,
                    candidates.len()
                );
                return ResolutionResult {
                    status: ResolutionStatus::Ambiguous,
                    candidates,
                };
            }
        }
    }

    warn!(
        target: "atlas::graph",
        "unresolved specifier '{}' in {}",
        specifier,
        importer_file
    );
    ResolutionResult {
        status: ResolutionStatus::Unresolved,
        candidates: Vec::new(),
    }
}

/// Resolve a relative specifier against the importer's directory.
fn resolve_relative(
    specifier: &str,
    importer_file: &str,
    files: &BTreeSet<String>,
) -> ResolutionResult {
    let importer_dir = Path::new(importer_file)
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let joined = if importer_dir.is_empty() {
        specifier.trim_start_matches("./").to_owned()
    } else {
        format!("{}/{}", importer_dir, specifier.trim_start_matches("./"))
    };
    let normalized = normalize_path(&joined);

    let mut candidates: Vec<String> = Vec::new();
    for ext in &["", ".ts", ".tsx"] {
        let trial = format!("{}{}", normalized, ext);
        if files.contains(&trial) {
            candidates.push(trial);
        }
    }
    // Directory index fallback.
    for ext in &["/index.ts", "/index.tsx"] {
        let trial = format!("{}{}", normalized, ext);
        if files.contains(&trial) {
            candidates.push(trial);
        }
    }

    if candidates.len() == 1 {
        debug!(
            target: "atlas::graph",
            "resolved relative '{}' in {} -> {}",
            specifier,
            importer_file,
            candidates[0]
        );
        ResolutionResult {
            status: ResolutionStatus::Resolved,
            candidates,
        }
    } else if !candidates.is_empty() {
        warn!(
            target: "atlas::graph",
            "ambiguous relative '{}' in {} -> {} candidates",
            specifier,
            importer_file,
            candidates.len()
        );
        ResolutionResult {
            status: ResolutionStatus::Ambiguous,
            candidates,
        }
    } else {
        warn!(
            target: "atlas::graph",
            "unresolved relative '{}' in {}",
            specifier,
            importer_file
        );
        ResolutionResult {
            status: ResolutionStatus::Unresolved,
            candidates: Vec::new(),
        }
    }
}

/// Try to resolve a candidate path to an indexed file, trying extensions and index.
fn try_resolve_file(candidate: &str, files: &BTreeSet<String>) -> Option<String> {
    if files.contains(candidate) {
        return Some(candidate.to_owned());
    }
    for ext in &[".ts", ".tsx"] {
        let trial = format!("{}{}", candidate, ext);
        if files.contains(&trial) {
            return Some(trial);
        }
    }
    for ext in &["/index.ts", "/index.tsx"] {
        let trial = format!("{}{}", candidate, ext);
        if files.contains(&trial) {
            return Some(trial);
        }
    }
    None
}

/// Match a specifier against a tsconfig paths pattern supporting a single `*`.
fn match_alias_pattern(pattern: &str, specifier: &str) -> Option<String> {
    let has_star = pattern.contains('*');
    if !has_star {
        if pattern == specifier {
            return Some("".to_owned());
        }
        return None;
    }
    let mut parts = pattern.splitn(2, '*');
    let prefix = parts.next().unwrap_or("");
    let suffix = parts.next().unwrap_or("");
    if !specifier.starts_with(prefix) || !specifier.ends_with(suffix) {
        return None;
    }
    if specifier.len() < prefix.len() + suffix.len() {
        return None;
    }
    let matched = &specifier[prefix.len()..(specifier.len() - suffix.len())];
    Some(matched.to_owned())
}

/// Normalize a path: collapse `.` and `..`, drop trailing slash.
fn normalize_path(path: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            _ => parts.push(part),
        }
    }
    parts.join("/")
}

/// Normalize a directory path (ensure it is treated as a directory).
fn normalize_dir(path: &str) -> String {
    normalize_path(path)
}

/// Detect cycles in a directed file adjacency map using Tarjan's SCC algorithm.
/// Returns cycles as lists of file paths; each list forms a cycle (last imports
/// first). Self-loops are single-element lists.
fn detect_cycles(adjacency: &HashMap<String, Vec<String>>) -> Vec<Vec<String>> {
    let mut index_counter = 0;
    let mut stack: Vec<String> = Vec::new();
    let mut on_stack: HashSet<String> = HashSet::new();
    let mut indices: HashMap<String, i32> = HashMap::new();
    let mut lowlink: HashMap<String, i32> = HashMap::new();
    let mut result: Vec<Vec<String>> = Vec::new();

    let nodes: Vec<String> = adjacency.keys().cloned().collect();

    #[allow(clippy::too_many_arguments)]
    fn strongconnect(
        node: &str,
        adjacency: &HashMap<String, Vec<String>>,
        index_counter: &mut i32,
        stack: &mut Vec<String>,
        on_stack: &mut HashSet<String>,
        indices: &mut HashMap<String, i32>,
        lowlink: &mut HashMap<String, i32>,
        result: &mut Vec<Vec<String>>,
    ) {
        indices.insert(node.to_owned(), *index_counter);
        lowlink.insert(node.to_owned(), *index_counter);
        *index_counter += 1;
        stack.push(node.to_owned());
        on_stack.insert(node.to_owned());

        for neighbor in adjacency.get(node).cloned().unwrap_or_default() {
            if !indices.contains_key(&neighbor) {
                strongconnect(
                    &neighbor,
                    adjacency,
                    index_counter,
                    stack,
                    on_stack,
                    indices,
                    lowlink,
                    result,
                );
                let low = *lowlink.get(node).unwrap_or(&i32::MAX);
                let neigh_low = *lowlink.get(&neighbor).unwrap_or(&i32::MAX);
                lowlink.insert(node.to_owned(), low.min(neigh_low));
            } else if on_stack.contains(&neighbor) {
                let low = *lowlink.get(node).unwrap_or(&i32::MAX);
                let neigh_index = *indices.get(&neighbor).unwrap_or(&i32::MAX);
                lowlink.insert(node.to_owned(), low.min(neigh_index));
            }
        }

        if *lowlink.get(node).unwrap_or(&i32::MAX) == *indices.get(node).unwrap_or(&i32::MAX) {
            let mut scc: Vec<String> = Vec::new();
            while let Some(w) = stack.pop() {
                on_stack.remove(&w);
                scc.push(w.clone());
                if w == node {
                    break;
                }
            }
            if scc.len() > 1 {
                result.push(scc);
            } else if scc.len() == 1 {
                // Self-loop check.
                let only = &scc[0];
                if adjacency
                    .get(only)
                    .map(|n| n.contains(only))
                    .unwrap_or(false)
                {
                    result.push(vec![only.clone()]);
                }
            }
        }
    }

    for node in &nodes {
        if !indices.contains_key(node) {
            strongconnect(
                node,
                adjacency,
                &mut index_counter,
                &mut stack,
                &mut on_stack,
                &mut indices,
                &mut lowlink,
                &mut result,
            );
        }
    }

    if !result.is_empty() {
        warn!(
            target: "atlas::graph",
            "detected {} circular dependency cycle(s)",
            result.len()
        );
        for (i, cycle) in result.iter().enumerate() {
            debug!(target: "atlas::graph", "cycle {}: {}", i, cycle.join(" -> "));
        }
    } else {
        debug!(target: "atlas::graph", "no circular dependencies detected");
    }

    result
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    fn files_vec(paths: &[&str]) -> Vec<String> {
        paths.iter().map(|p| (*p).to_owned()).collect()
    }

    #[test]
    fn resolves_relative_import() {
        let files = files_vec(&["src/a.ts", "src/b.ts", "src/components/c.ts"]);
        let result = resolve_specifier(
            "./b",
            "src/a.ts",
            &files.iter().cloned().collect(),
            None,
            &[],
        );
        assert_eq!(result.status, ResolutionStatus::Resolved);
        assert_eq!(result.candidates, vec!["src/b.ts".to_owned()]);
    }

    #[test]
    fn resolves_relative_import_with_extension() {
        let files = files_vec(&["src/a.ts", "src/b.ts"]);
        let result = resolve_specifier(
            "./b.ts",
            "src/a.ts",
            &files.iter().cloned().collect(),
            None,
            &[],
        );
        assert_eq!(result.status, ResolutionStatus::Resolved);
        assert_eq!(result.candidates, vec!["src/b.ts".to_owned()]);
    }

    #[test]
    fn resolves_directory_index() {
        let files = files_vec(&["src/components/index.ts"]);
        let result = resolve_specifier(
            "./components",
            "src/a.ts",
            &files.iter().cloned().collect(),
            None,
            &[],
        );
        assert_eq!(result.status, ResolutionStatus::Resolved);
        assert_eq!(
            result.candidates,
            vec!["src/components/index.ts".to_owned()]
        );
    }

    #[test]
    fn unresolved_when_no_match() {
        let files = files_vec(&["src/a.ts"]);
        let result = resolve_specifier(
            "./missing",
            "src/a.ts",
            &files.iter().cloned().collect(),
            None,
            &[],
        );
        assert_eq!(result.status, ResolutionStatus::Unresolved);
        assert!(result.candidates.is_empty());
    }

    #[test]
    fn resolves_path_alias() {
        let files = files_vec(&["src/utils/helpers.ts"]);
        let mappings = vec![("@/*".to_owned(), vec!["src/*".to_owned()])];
        let result = resolve_specifier(
            "@/utils/helpers",
            "src/a.ts",
            &files.iter().cloned().collect(),
            Some(""),
            &mappings,
        );
        assert_eq!(result.status, ResolutionStatus::Resolved);
        assert_eq!(result.candidates, vec!["src/utils/helpers.ts".to_owned()]);
    }

    #[test]
    fn ambiguous_when_multiple_candidates() {
        let files = files_vec(&["src/b.ts", "src/b.tsx"]);
        let result = resolve_specifier(
            "./b",
            "src/a.ts",
            &files.iter().cloned().collect(),
            None,
            &[],
        );
        assert_eq!(result.status, ResolutionStatus::Ambiguous);
        assert_eq!(result.candidates.len(), 2);
    }

    #[test]
    fn detects_two_node_cycle() {
        let mut adjacency = HashMap::new();
        adjacency.insert("a.ts".to_owned(), vec!["b.ts".to_owned()]);
        adjacency.insert("b.ts".to_owned(), vec!["a.ts".to_owned()]);
        let cycles = detect_cycles(&adjacency);
        assert_eq!(cycles.len(), 1);
        assert_eq!(cycles[0].len(), 2);
    }

    #[test]
    fn detects_self_loop() {
        let mut adjacency = HashMap::new();
        adjacency.insert("a.ts".to_owned(), vec!["a.ts".to_owned()]);
        let cycles = detect_cycles(&adjacency);
        assert_eq!(cycles.len(), 1);
        assert_eq!(cycles[0], vec!["a.ts".to_owned()]);
    }

    #[test]
    fn no_cycle_in_acyclic_graph() {
        let mut adjacency = HashMap::new();
        adjacency.insert("a.ts".to_owned(), vec!["b.ts".to_owned()]);
        adjacency.insert("b.ts".to_owned(), vec!["c.ts".to_owned()]);
        let cycles = detect_cycles(&adjacency);
        assert!(cycles.is_empty());
    }

    #[test]
    fn build_graph_includes_repository_node() {
        let files = files_vec(&["src/a.ts", "src/b.ts"]);
        let edges = vec![RawModuleEdge {
            source_file: "src/a.ts".to_owned(),
            specifier: "./b".to_owned(),
            line: 1,
            kind: EdgeKind::Import,
            symbol: None,
        }];
        let graph = build_dependency_graph("/repo", &files, &edges, &[], None);
        assert!(graph.nodes.iter().any(|n| n.kind == NodeKind::Repository));
        assert_eq!(graph.edges.len(), 1);
        assert_eq!(graph.edges[0].resolution, ResolutionStatus::Resolved);
        assert!(graph.cycles.is_empty());
    }

    #[test]
    fn build_graph_flags_cycle() {
        let files = files_vec(&["src/a.ts", "src/b.ts"]);
        let edges = vec![
            RawModuleEdge {
                source_file: "src/a.ts".to_owned(),
                specifier: "./b".to_owned(),
                line: 1,
                kind: EdgeKind::Import,
                symbol: None,
            },
            RawModuleEdge {
                source_file: "src/b.ts".to_owned(),
                specifier: "./a".to_owned(),
                line: 1,
                kind: EdgeKind::Import,
                symbol: None,
            },
        ];
        let graph = build_dependency_graph("/repo", &files, &edges, &[], None);
        assert!(!graph.cycles.is_empty());
        let flat: Vec<String> = graph.cycles.iter().flatten().cloned().collect();
        assert!(flat.contains(&"src/a.ts".to_owned()));
        assert!(flat.contains(&"src/b.ts".to_owned()));
    }

    #[test]
    fn unresolved_edge_not_presented_as_fact() {
        let files = files_vec(&["src/a.ts"]);
        let edges = vec![RawModuleEdge {
            source_file: "src/a.ts".to_owned(),
            specifier: "./missing".to_owned(),
            line: 1,
            kind: EdgeKind::Import,
            symbol: None,
        }];
        let graph = build_dependency_graph("/repo", &files, &edges, &[], None);
        assert_eq!(graph.edges.len(), 1);
        assert_eq!(graph.edges[0].resolution, ResolutionStatus::Unresolved);
    }
}
