# Plan: Symbol Browser + Unified Search

## Goal
Make the indexed codebase searchable and let users inspect symbols without manually hunting through files: symbol search with kind/directory/export filters, unified search across files/file-contents/symbols/modules, symbol details + source locations, and navigation from a result to file:line.

## Constraints (from AGENTS.md)
- Analysis logic in `crates/atlas-core` only (zero Tauri/UI deps).
- `src-tauri` owns IPC, validation, logging; commands map engine errors into `CommandError` ({ code, message }).
- Frontend calls Rust through `src/lib/tauri/client.ts` using `{ ok, data } | { ok, error }` envelope.
- New views register in `src/app/navigation.ts` and are rendered by `AppShell`.
- Prettier printWidth 100, semicolons, double quotes; ESLint flat config; TS strict; `cargo fmt` + `cargo clippy -D warnings`.
- No shell execution / broad filesystem or network Tauri permissions; no cloud or external accounts; engine testable without a display server.

## Decisions resolved
1. **Content search**: SQLite FTS5 virtual table (`code_fts`) populated during indexing; schema bumped v1→v2 with migration in `IndexStore::open`. Verify rusqlite's bundled SQLite has FTS5 at build time; if unavailable, fall back to on-demand per-file `read_file` (documented risk).
2. **Symbol search/filtering**: server-side SQL filtering (`name LIKE`, `kind`, directory prefix `file_path LIKE 'dir/%'`, exact file, `is_export`) + `LIMIT` (default 200) via new `search_symbols` command. Existing `get_symbols` kept for compatibility.
3. **Filename search**: new `search_files` command querying the `files` table.
4. **Content search**: new `search_content` command querying FTS5, returning `file_path` + `snippet` + rank.
5. **Navigation**: extend `AppContext` with `selectedLocation: { repositoryPath, relativePath, line } | null` + `setSelectedLocation`. Result clicks set location and switch `activeView` to `"repository"`; `SourceViewer` scrolls to/highlights the line.
6. **UI**: enhance existing `Symbols` view (already registered in `navigation.ts`) into the unified search + symbol browser with result groups: Symbols / Files / Content. Symbol detail panel shows metadata only (name, kind, file, line range, columns, parent name/kind, is_export) + "Open source" button; UI notes extraction is syntactic (no semantic certainty) — no implied call-graph/types.
7. **Responsiveness**: server-side `LIMIT`s + pagination-friendly queries; client-side filtering only for post-result narrowing.

## Ordered implementation tasks

### 1. Engine: pass file content to indexer callback
`crates/atlas-core/src/indexer.rs`: change `on_symbols` callback signature from `(&str, &[Symbol])` to `(&str /*file_path*/, &str /*content*/, &[Symbol])` so the shell can index full text into FTS in the same per-file transaction. Add engine unit test asserting content is forwarded.

### 2. Shell store: FTS5 + search queries
`src-tauri/src/indexing/store.rs`:
- Bump `INDEX_SCHEMA_VERSION` to `"2"`; add migration creating `CREATE VIRTUAL TABLE IF NOT EXISTS code_fts USING fts5(file_path, content, content='files', content_rowid='id')` (external-content FTS5) plus a `DELETE FROM code_fts` in `replace_symbols_for_file`/`delete_repository`.
- `search_symbols(repo_id, name?, kind?, directory?, is_export?, limit?)` -> `Vec<SymbolRow>` with SQL-side filters + LIMIT.
- `search_files(repo_id, query, limit?)` -> file paths matching `relative_path LIKE`.
- `search_content(repo_id, query, limit?)` -> FTS5 query returning `file_path`, `snippet(code_fts)`, rank (bm25), ordered by rank.
- Keep `get_symbols`, `get_index_status` unchanged.

### 3. Shell commands: search surface + indexing wiring
`src-tauri/src/commands/indexing.rs` (or new `search.rs`, register in `commands/mod.rs` and `lib.rs` invoke_handler):
- `search_symbols(repo_path, name?, kind?, directory?, is_export?, limit?)`
- `search_files(repo_path, query, limit?)`
- `search_content(repo_path, query, limit?)`
- Update `index_repository` to pass file content into the indexer callback and persist each file's text into `code_fts` during `replace_symbols_for_file` transaction.
- Error codes: reuse `invalid_path`, `db_error`; add `search_error` if needed.
- `error.rs`: no new codes required unless adding `search_error`.

### 4. Frontend client + types
`src/lib/tauri/types.ts`:
- Export `SearchScope = "symbols" | "files" | "content"`; `FileHit { path }`, `ContentHit { path, snippet, score }`, `SymbolSearchResult` (reuse `SymbolRow`).
`src/lib/tauri/client.ts`:
- `searchSymbols(path, { name?, kind?, directory?, isExport?, limit? })`
- `searchFiles(path, query, limit?)`
- `searchContent(path, query, limit?)`
- Optional unified `search(path, query, scopes)` calling the three and combining.
`src/lib/tauri/client.test.ts`: add vitest cases for each new bridge function (ok envelope, error envelope, args forwarded).

### 5. Frontend UI: unified symbol browser
`src/app/views/Symbols.tsx` (rewrite):
- Unified search input; active repo path input + index controls retained.
- Filter chips: symbol kind (multi: function/class/method/interface/type_alias/enum/variable/import/export), directory, file, export-status toggle.
- Result tabs: Symbols / Files / Content with counts; each result row shows name/kind/path/line-range (symbols) or path/snippet (files/content).
- Clicking a result: `setSelectedLocation({ repositoryPath, relativePath, line })` and `setActiveView("repository")`. Symbols use exact `startLine`; files/content open file at line 1.
- Symbol detail panel: metadata table + "Open source" button; caption noting syntactic-only extraction (no semantic certainty).
- Empty state ("No indexed symbols — index a repository"), no-result state ("No results matching..."), ambiguous state (many matches shown with limit notice).
- Follow existing `Panel`/`Icon` conventions; no new component libraries.

### 6. Navigation + source location
`src/app/AppContext.tsx`: add `selectedLocation` + `setSelectedLocation`.
`src/app/AppShell.tsx`: provide location context to views.
`src/app/views/Repository.tsx`: accept/forward `selectedLocation.line` to `SourceViewer`.
`src/components/SourceViewer.tsx`: add optional `line` prop; `useEffect` scrolls to and highlights the given line when file loads or line changes.

### 7. Tests
- Rust: `cargo test --workspace` (engine indexer content-forwarding test; store search/FTS tests).
- Frontend: `vitest run` (client tests; view rendering/filter/navigation behavior tests).
- Verification gate: `cargo fmt`, `cargo clippy -D warnings`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `vitest run`, `pnpm build`.

## Failure modes
- Per-file parse failure: error recorded, indexing continues (already handled).
- FTS5 unavailable at build: fall back to on-demand content reading; document in UI as "content search limited".
- No repository indexed: empty state, clear guidance to index first.
- No matches / ambiguous many matches: no-result and limit-notice states.
- Missing/invalid path: `invalid_path` before engine/store work.

## Out of scope
- Semantic resolution (types, references, call graph); UI avoids implying it.
- `.mts`/`.cts`/`.d.ts`; `.gitignore`-aware exclusion; indexing concurrency (one job at a time).
- Content line-level hit highlighting (content results open file at line 1); persistent search history.

## Validation
- Acceptance: search symbol by name + narrow by kind/location; search filenames and file contents; selecting a result opens file:line; responsive on medium TS repo (LIMITs + server-side filters); empty/ambiguous/no-result states clear.
- Run `pnpm check` (full verification gate) and `cargo test --workspace` before finishing.
