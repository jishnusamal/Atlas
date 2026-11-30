# Plan: TypeScript Code-Analysis Engine (v1)

## Goal
Build the first version of the TypeScript code-analysis engine: parse `.ts`/`.tsx` with Tree-sitter, extract symbols, persist to SQLite (shell-owned), support indexing with progress/cancellation/re-index, and surface results via a Symbols UI view.

## Scope (explicit)
- Tree-sitter + TypeScript/TSX grammars in `crates/atlas-core` only (zero Tauri/UI deps).
- `.ts` and `.tsx` files only (`.mts`/`.cts`/`d.ts` deferred).
- Symbol kinds: `Function`, `Class`, `Method`, `Interface`, `TypeAlias`, `Enum`, `Variable`, `Import`, `Export`.
- Symbol metadata: name, kind, relative file path, 1-based line range, 0-based columns, parent/container name+kind, export status.
- SQLite persistence owned by `src-tauri` (engine returns in-memory symbols).
- Schema versioning (`parser_version`, `index_schema_version`) and indexing status tracked in SQLite.
- Per-file parse errors are recorded and never abort the repository index.
- Cancellation via `Arc<AtomicBool>`; progress via `FnMut` callback (shell emits Tauri events).
- Re-index = clear repo rows then re-insert.
- New `symbols` view registered in `src/app/navigation.ts`, rendered by `AppShell`.

## Engine data model (`crates/atlas-core/src/model.rs`)
```rust
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Symbol {
    pub name: String,
    pub kind: SymbolKind,
    pub file_path: String,        // relative to repo root
    pub start_line: usize,        // 1-based
    pub end_line: usize,          // 1-based
    pub start_column: usize,      // 0-based (tree-sitter native)
    pub end_column: usize,        // 0-based
    pub parent_name: Option<String>,
    pub parent_kind: Option<SymbolKind>,
    pub is_export: bool,
}
pub enum SymbolKind { Function, Class, Method, Interface, TypeAlias, Enum, Variable, Import, Export }
pub struct IndexOptions { /* include hidden? max_files? */ }
pub struct ProgressEvent { kind: ProgressKind, file: Option<String>, symbols: usize, ... }
pub struct IndexResult { files: usize, symbols: usize, errors: Vec<FileIndexError>, status: IndexStatus }
```

## Shell SQLite schema (`src-tauri` owned)
```sql
CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT);
-- parser_version, index_schema_version (v1)
CREATE TABLE IF NOT EXISTS repositories (id INTEGER PRIMARY KEY, root_path TEXT UNIQUE, name TEXT, ...);
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, repo_id INTEGER REFERENCES repositories(id), relative_path TEXT UNIQUE, language TEXT, ...);
CREATE TABLE IF NOT EXISTS symbols (id INTEGER PRIMARY KEY, file_id INTEGER REFERENCES files(id), name TEXT, kind TEXT, start_line, end_line, start_column, end_column, parent_name TEXT, parent_kind TEXT, is_export INTEGER);
CREATE TABLE IF NOT EXISTS index_status (repo_id INTEGER PRIMARY KEY REFERENCES repositories(id), status TEXT, files_indexed INTEGER, total_files INTEGER, symbols_count INTEGER, updated_at TEXT);
-- status: pending | indexing | complete | failed | cancelled
```

## Decisions resolved (with user input)
- SQLite index: `src-tauri` (shell-owned). Engine produces symbols; shell persists.
- UI: `symbols` view IS in v1 scope.

## Ordered implementation tasks

### 1. Engine dependencies
`crates/atlas-core/Cargo.toml`: add `tree-sitter = "0.23"`, `tree-sitter-typescript = "0.23"` (confirm exact minor via `cargo add`).

### 2. Engine symbol model
`crates/atlas-core/src/model.rs`: add `Symbol`, `SymbolKind`, `IndexOptions`, `ProgressEvent`, `IndexResult`, `FileIndexError`. Export from `lib.rs`.

### 3. Engine parser (`crates/atlas-core/src/parser.rs`, new)
- Language registry: `language_typescript()` for `.ts`, `language_tsx()` for `.tsx`.
- `parse_source(source, language) -> Result<Tree>` — never panics; Tree-sitter error recovery yields a usable tree.
- `extract_symbols(tree, file_path) -> Vec<Symbol>` — walk cursor; map node types:
  - `function_declaration` -> Function
  - `class_declaration` -> Class
  - `method_definition` -> Method
  - `interface_declaration` -> Interface
  - `type_alias_declaration` -> TypeAlias
  - `enum_declaration` -> Enum
  - `lexical_declaration` (const/let) -> Variable
  - `import_statement` -> Import
  - `export_statement`/`export_clause` -> Export
- Line/column from `node.range()` points (row+1 for line).
- Parent/container via ancestor stack; `is_export` from `export` ancestor/modifier.
- Document: syntax-only extraction, no semantic resolution.

### 4. Engine indexer (`crates/atlas-core/src/indexer.rs`, new)
- `Indexer::index(root, options, progress: &mut dyn FnMut(ProgressEvent), cancelled: &AtomicBool) -> IndexResult`.
- Walk `.ts`/`.tsx` files (skip `node_modules`, `.git`, hidden dirs).
- Per file: parse + extract; on error record `FileIndexError` and continue.
- Report `ProgressEvent` after each file; check `cancelled` before each file -> return `Cancelled`.
- Return per-file results so shell can persist.

### 5. Engine tests (`crates/atlas-core`)
- Extraction tests: one test per symbol kind with representative TS/TSX source; assert name, kind, line range, parent, is_export.
- Malformed-file tests: source with syntax errors -> tree recovered, symbols extracted where possible, no panic/abort.
- Cancellation test: set flag mid-index -> `Cancelled`, partial results.
- Progress test: callback invoked per file.

### 6. Shell dependencies
`src-tauri/Cargo.toml`: add `rusqlite = { version = "0.33", features = ["bundled"] }` (confirm via `cargo add`). tokio already transitively available via tauri.

### 7. Shell index store (`src-tauri/src/indexing/store.rs`, new)
- `IndexStore` managing a `rusqlite::Connection` at a shell-chosen db path.
- `open/create` with `schema_meta`; enforce `index_schema_version` (v1), no-op migration for v1.
- `upsert_repository`, `upsert_file`, `replace_symbols_for_file`, `set_index_status`, `get_index_status`, `get_symbols(repo/file)`.
- Transactional per-file symbol replacement.

### 8. Shell commands (`src-tauri/src/commands/indexing.rs`, new + register)
- `index_repository(path)` — async; `spawn_blocking` runs engine `Indexer`; progress callback emits Tauri event `indexing_progress`; cancellation flag held in managed `tauri::State<Mutex<IndexingState>>`; persists results to `IndexStore`; returns final status.
- `cancel_indexing()` — sets `AtomicBool` in shared state.
- `reindex_repository(path)` — clears repo rows then `index_repository`.
- `get_index_status(path)` — query `index_status`.
- `get_symbols(path, relative_path?)` — query symbols.
- Register in `commands/mod.rs` and `lib.rs` invoke_handler; manage state in `run()`.
- `error.rs`: add indexing codes (`index_failed`, `indexing_cancelled`, `db_error`, `not_indexed`).

### 9. Frontend client/types
`src/lib/tauri/types.ts`: add `Symbol`, `SymbolKind`, `IndexStatus`, `IndexProgressEvent`.
`src/lib/tauri/client.ts`: add `indexRepository`, `cancelIndexing`, `reindexRepository`, `getIndexStatus`, `getSymbols`.

### 10. Frontend UI
`src/app/navigation.ts`: add `"symbols"` to `ViewId`, `NAV_GROUPS`, `VIEWS`, `VIEW_COMPONENTS`.
`src/app/views/Symbols.tsx` (new): list indexed repos/files/symbols; call bridge commands; show progress events.

### 11. Verification
- `cargo test --workspace`, `cargo fmt`, `cargo clippy -D warnings`
- `pnpm check`, `pnpm lint`, `pnpm format:check`, `vitest run`

## Failure modes
- Per-file parse failure: error recorded, indexing continues (never aborts repo).
- Cancellation mid-run: returns `Cancelled`, partial symbols persisted.
- DB open/migration failure: mapped to `CommandError`, repository not marked indexed.
- Missing/invalid path: `invalid_path` CommandError before engine work.

## Out of scope (v1)
- Semantic resolution (types, references, call graph).
- `.mts`/`.cts`/`.d.ts`; `.gitignore`-aware exclusion.
- Indexing concurrency (one job at a time).

## Open questions
None blocking for implementation.
