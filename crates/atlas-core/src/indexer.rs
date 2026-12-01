//! Repository indexing over TypeScript source files.
//!
//! The indexer walks a repository root, parses every `.ts`/`.tsx` file with
//! [`SymbolExtractor`](crate::parser::SymbolExtractor), and reports results
//! through callbacks. Parse/read failures in individual files are recorded and
//! never abort the whole repository index.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use log::{debug, info, warn};

use crate::error::Result;
use crate::graph::RawModuleEdge;
use crate::model::{FileIndexError, IndexOptions, IndexResult, IndexStatus, ProgressEvent, Symbol};
use crate::parser::SymbolExtractor;
use crate::scanner::{ReadFileOptions, read_file};

/// Directory names that are never indexed.
const SKIPPED_DIRECTORIES: &[&str] = &[
    "build",
    "coverage",
    "dist",
    "node_modules",
    "target",
    "vendor",
    ".git",
];

/// Indexes a repository root, invoking callbacks as files are processed.
pub struct Indexer {
    extractor: SymbolExtractor,
}

impl Indexer {
    pub fn new() -> Result<Self> {
        Ok(Self {
            extractor: SymbolExtractor::new()?,
        })
    }

    /// Index `root` and report progress/symbols through the callbacks.
    ///
    /// `cancelled` is consulted before each file; when set, indexing stops and
    /// [`IndexStatus::Cancelled`] is returned with partial results persisted by
    /// the `on_symbols` callback up to that point.
    pub fn index(
        &mut self,
        root: &Path,
        options: IndexOptions,
        cancelled: &AtomicBool,
        mut on_symbols: impl FnMut(&str, &str, &[Symbol]),
        mut on_module_edges: impl FnMut(&str, &[RawModuleEdge]),
        mut on_progress: impl FnMut(ProgressEvent),
    ) -> IndexResult {
        info!(
            target: "atlas::indexer",
            "indexing root={} include_hidden={} max_files={}",
            root.display(),
            options.include_hidden,
            options.max_files
        );
        let mut files = 0usize;
        let mut total_symbols = 0usize;
        let mut errors: Vec<FileIndexError> = Vec::new();
        let mut visited_files = 0u64;

        self.walk(
            root,
            root,
            options,
            cancelled,
            &mut files,
            &mut total_symbols,
            &mut errors,
            &mut visited_files,
            &mut on_symbols,
            &mut on_module_edges,
            &mut on_progress,
        );

        let status = if cancelled.load(Ordering::SeqCst) {
            warn!(target: "atlas::indexer", "indexing cancelled");
            IndexStatus::Cancelled
        } else {
            info!(
                target: "atlas::indexer",
                "indexing complete files={} symbols={} errors={}",
                files,
                total_symbols,
                errors.len()
            );
            IndexStatus::Complete
        };

        on_progress(ProgressEvent::Complete {
            files,
            symbols: total_symbols,
            errors: errors.len(),
        });

        IndexResult {
            files,
            symbols: total_symbols,
            errors,
            status,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn walk(
        &mut self,
        root: &Path,
        dir: &Path,
        options: IndexOptions,
        cancelled: &AtomicBool,
        files: &mut usize,
        total_symbols: &mut usize,
        errors: &mut Vec<FileIndexError>,
        visited_files: &mut u64,
        on_symbols: &mut impl FnMut(&str, &str, &[Symbol]),
        on_module_edges: &mut impl FnMut(&str, &[RawModuleEdge]),
        on_progress: &mut impl FnMut(ProgressEvent),
    ) {
        if cancelled.load(Ordering::SeqCst) {
            return;
        }

        debug!(target: "atlas::indexer", "walking directory {}", dir.display());

        let entries: Vec<_> = std::fs::read_dir(dir)
            .map(|entries| entries.flatten().collect())
            .unwrap_or_default();

        for entry in entries {
            let name = entry.file_name();
            if cancelled.load(Ordering::SeqCst) {
                return;
            }

            let metadata = match entry.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            };
            let file_type = metadata.file_type();
            if file_type.is_symlink() {
                continue;
            }

            let name_str = name.to_string_lossy();

            // Hidden entries are not indexed unless explicitly allowed.
            if !options.include_hidden && name_str.starts_with('.') {
                debug!(target: "atlas::indexer", "skipping hidden {}", name_str);
                continue;
            }

            let path = entry.path();

            if file_type.is_dir() {
                if SKIPPED_DIRECTORIES.contains(&name_str.as_ref()) {
                    debug!(target: "atlas::indexer", "skipping directory {}", name_str);
                    continue;
                }
                self.walk(
                    root,
                    &path,
                    options,
                    cancelled,
                    files,
                    total_symbols,
                    errors,
                    visited_files,
                    on_symbols,
                    on_module_edges,
                    on_progress,
                );
            } else if file_type.is_file() {
                if *visited_files >= options.max_files {
                    return;
                }
                let extension = path.extension().and_then(|ext| ext.to_str()).unwrap_or("");
                if extension != "ts" && extension != "tsx" {
                    continue;
                }
                *visited_files += 1;
                info!(
                    target: "atlas::indexer",
                    "indexing file {}",
                    path.display()
                );
                self.index_file(
                    root,
                    &path,
                    files,
                    total_symbols,
                    errors,
                    on_symbols,
                    on_module_edges,
                    on_progress,
                );
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn index_file(
        &mut self,
        root: &Path,
        path: &Path,
        files: &mut usize,
        total_symbols: &mut usize,
        errors: &mut Vec<FileIndexError>,
        on_symbols: &mut impl FnMut(&str, &str, &[Symbol]),
        on_module_edges: &mut impl FnMut(&str, &[RawModuleEdge]),
        on_progress: &mut impl FnMut(ProgressEvent),
    ) {
        let relative = path
            .strip_prefix(root)
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|_| path.to_string_lossy().to_string());

        let content = match read_file(root, &relative, ReadFileOptions::default()) {
            Ok(content) => content.contents,
            Err(error) => {
                let reason = error.to_string();
                warn!(
                    target: "atlas::indexer",
                    "failed to read file {}: {}",
                    relative,
                    reason
                );
                errors.push(FileIndexError {
                    file_path: relative.clone(),
                    reason,
                });
                on_progress(ProgressEvent::FileIndexed {
                    file_path: relative,
                    symbol_count: 0,
                    ok: false,
                });
                return;
            }
        };

        let (extracted, ok) = self.extractor.extract(&content, &relative);
        let module_edges = self.extractor.extract_module_edges(&content, &relative);
        if !ok {
            warn!(
                target: "atlas::indexer",
                "failed to parse source file {}",
                relative
            );
            errors.push(FileIndexError {
                file_path: relative.clone(),
                reason: "failed to parse source".to_owned(),
            });
        }

        debug!(
            target: "atlas::indexer",
            "file {} symbols={} module_edges={} parse_ok={}",
            relative,
            extracted.len(),
            module_edges.len(),
            ok
        );

        *files += 1;
        *total_symbols += extracted.len();

        on_symbols(&relative, &content, &extracted);
        on_module_edges(&relative, &module_edges);

        on_progress(ProgressEvent::FileIndexed {
            file_path: relative,
            symbol_count: extracted.len(),
            ok,
        });
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::sync::atomic::AtomicBool;

    use super::*;
    use crate::SymbolKind;
    use crate::graph::EdgeKind;

    fn write(root: &std::path::Path, relative: &str, contents: &str) {
        let path = root.join(relative);
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(path, contents);
    }

    fn index_dir(root: &std::path::Path) -> (IndexResult, Vec<(String, String, Vec<Symbol>)>) {
        let mut indexer = Indexer::new().unwrap();
        let options = IndexOptions::default();
        let cancelled = AtomicBool::new(false);
        let mut captured: Vec<(String, String, Vec<Symbol>)> = Vec::new();
        let result = indexer.index(
            root,
            options,
            &cancelled,
            |file_path, content, symbols| {
                captured.push((file_path.to_owned(), content.to_owned(), symbols.to_vec()));
            },
            |_, _| {},
            |_| {},
        );
        (result, captured)
    }

    #[test]
    fn content_is_forwarded_to_callback() {
        let root = std::env::temp_dir().join(format!("atlas-content-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::create_dir_all(&root);
        write(&root, "app.ts", "export const answer = 42;\n");

        let (_result, captured) = index_dir(&root);
        assert_eq!(captured.len(), 1);
        let (file_path, content, _symbols) = &captured[0];
        assert_eq!(file_path, "app.ts");
        assert_eq!(content, "export const answer = 42;\n");
    }

    #[test]
    fn indexes_sample_repository() {
        let root = std::env::temp_dir().join(format!("atlas-index-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::create_dir_all(&root);
        write(
            &root,
            "app.ts",
            "export function add(a: number): number { return a; }\nconst pi = 3.14;\n",
        );
        write(
            &root,
            "components/Button.tsx",
            "export const Button = () => <div />;\n",
        );
        write(&root, "data.json", "{}\n");
        write(&root, "node_modules/dep/index.ts", "export const x = 1;\n");

        let (result, captured) = index_dir(&root);

        assert_eq!(result.status, IndexStatus::Complete);
        assert_eq!(result.files, 2);
        assert!(result.errors.is_empty());
        let paths: Vec<&str> = captured.iter().map(|(p, _, _)| p.as_str()).collect();
        assert!(paths.contains(&"app.ts"));
        assert!(paths.contains(&"components/Button.tsx"));
        assert!(!paths.contains(&"data.json"));
        assert!(!paths.contains(&"node_modules/dep/index.ts"));

        let app: Vec<&Symbol> = captured
            .iter()
            .find(|(p, _, _)| p == "app.ts")
            .map(|(_, _, s)| s.iter().collect())
            .unwrap_or_default();
        assert!(
            app.iter()
                .any(|s| s.name == "add" && s.kind == SymbolKind::Function && s.is_export)
        );
        assert!(
            app.iter()
                .any(|s| s.name == "pi" && s.kind == SymbolKind::Variable)
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn malformed_file_does_not_abort_index() {
        let root = std::env::temp_dir().join(format!("atlas-malformed-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::create_dir_all(&root);
        write(&root, "good.ts", "export const ok = 1;\n");
        write(&root, "bad.ts", "function f( { return ;\n");

        let (result, captured) = index_dir(&root);

        assert_eq!(result.status, IndexStatus::Complete);
        assert_eq!(result.files, 2);
        // Malformed input is recovered by tree-sitter; indexing continues.
        assert!(result.errors.is_empty());
        let paths: Vec<&str> = captured.iter().map(|(p, _, _)| p.as_str()).collect();
        assert!(paths.contains(&"good.ts"));
        assert!(paths.contains(&"bad.ts"));

        let good: Vec<&Symbol> = captured
            .iter()
            .find(|(p, _, _)| p == "good.ts")
            .map(|(_, _, s)| s.iter().collect())
            .unwrap_or_default();
        assert!(
            good.iter()
                .any(|s| s.name == "ok" && s.kind == SymbolKind::Variable)
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn cancellation_stops_indexing() {
        let root = std::env::temp_dir().join(format!("atlas-cancel-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::create_dir_all(&root);
        for i in 0..10 {
            write(
                &root,
                &format!("f{i}.ts"),
                &format!("export const v{i} = {i};\n"),
            );
        }

        let mut indexer = Indexer::new().unwrap();
        let options = IndexOptions::default();
        let cancelled = AtomicBool::new(false);
        let mut captured_files = 0usize;
        let mut should_cancel = false;
        let result = indexer.index(
            &root,
            options,
            &cancelled,
            |_file_path, _content, _symbols| {
                captured_files += 1;
                if captured_files == 3 && !should_cancel {
                    should_cancel = true;
                    cancelled.store(true, Ordering::SeqCst);
                }
            },
            |_, _| {},
            |_| {},
        );

        assert_eq!(result.status, IndexStatus::Cancelled);
        assert!(result.files <= 4);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn module_edges_are_forwarded_to_callback() {
        let root = std::env::temp_dir().join(format!("atlas-edges-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::create_dir_all(&root);
        write(
            &root,
            "app.ts",
            "import { foo } from './bar';\nexport * from './baz';\n",
        );

        let mut indexer = Indexer::new().unwrap();
        let options = IndexOptions::default();
        let cancelled = AtomicBool::new(false);
        let mut captured_edges: Vec<(String, Vec<RawModuleEdge>)> = Vec::new();
        let _result = indexer.index(
            &root,
            options,
            &cancelled,
            |_, _, _| {},
            |file_path, edges| {
                captured_edges.push((file_path.to_owned(), edges.to_vec()));
            },
            |_| {},
        );

        assert_eq!(captured_edges.len(), 1);
        let (file_path, edges) = &captured_edges[0];
        assert_eq!(file_path, "app.ts");
        let specifiers: Vec<&str> = edges.iter().map(|e| e.specifier.as_str()).collect();
        assert!(specifiers.contains(&"./bar"));
        assert!(specifiers.contains(&"./baz"));
        assert!(edges.iter().any(|e| e.kind == EdgeKind::Import));
        assert!(edges.iter().any(|e| e.kind == EdgeKind::ReExport));

        let _ = std::fs::remove_dir_all(&root);
    }
}
