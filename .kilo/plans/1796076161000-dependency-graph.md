# Plan: Interactive Dependency Graph

## Goal
Turn an indexed TypeScript repository into an interactive, navigable dependency graph: file/module/symbol nodes, resolved dependency edges (direction), circular-dependency detection, and graph navigation (zoom/pan/select/expand-collapse/filter/search) with node → source-file navigation.

## Constraints (from AGENTS.md)
- Analysis logic lives only in `crates/atlas-core` (no Tauri/UI deps there).
- `src-tauri` owns IPC, validation, logging; commands map engine errors into `CommandError` ({ code, message }).
- Frontend calls Rust through `src/lib/tauri/client.ts` using the `{ ok, data } | { ok, error }` envelope.
- New views register in `src/app/navigation.ts` and are rendered by `AppShell`.
- Prettier (printWidth 100, semicolons, double quotes); ESLint flat config; TS strict; `cargo fmt` + `cargo clippy -D warnings`.
- No shell execution / broad filesystem or network Tauri permissions; no cloud or external accounts; engine testable without a display server.

## Decisions resolved
1. **Graph library:** `cytoscape.js` (added to `package.json`). Native zoom/pan/select, layout algorithms, and element filtering; wrapped via a React ref + container div, destroyed on unmount. (`react-flow` noted as a heavier alternative; not selected.)
2. **Where analysis happens:** engine owns extraction, resolution, and cycle detection; shell persists raw edges and exposes graph-query commands; frontend only visualizes.
3. **Node types:** `repository` (root), `file`, `symbol`. Package/module folded into `file` (no separate package nodes — out of scope as distinct entities).
4. **Relationship extraction:** extend the Tree-sitter parser to capture the module specifier string from `import_statement` and `export_from_clause` nodes, producing a new `RawModuleEdge { source_file, specifier, line, kind, symbol }` per file. The existing `Symbol` import/export binding names are reused for symbol-level edges.
5. **Resolution (best-effort):** relative specifiers resolved against the importer file's directory using the indexed file map; path aliases resolved via `tsconfig.json` `compilerOptions.paths`/`baseUrl` (`serde_json` added to `atlas-core`). Resulting status per edge: `resolved` | `ambiguous` (multiple candidates) | `unresolved` (none). Unresolved/ambiguous edges are never presented as guaranteed facts.
6. **Symbol-level edges:** best-effort name matching (import binding → target file's exported symbol), marked `symbol_ref` with `ambiguous` resolution where the target export isn't certain. Kept minimal; no call-graph/type resolution.
7. **Persistence:** new `module_edges` table storing raw (unresolved) edges per repo. Schema bumped v2 → v3 with migration. Resolved graph + cycles computed at query time by calling the engine's pure `build_dependency_graph` (so tsconfig changes take effect without re-indexing).
8. **Cycle detection:** Tarjan's SCC / DFS in engine `graph.rs`; cycles returned as lists of file paths (size>1 SCCs and self-loops).
9. **Frontend commands:** `get_dependency_graph(path) -> { nodes, edges, cycles }`. Cycles are included in the graph response.
10. **Frontend view:** new `graph` view registered in `navigation.ts`. Cytoscape visualization with: zoom/pan/select (native), node tap → metadata panel + "Open source" → `setSelectedLocation` + switch to `repository` view, filter chips (node kind, edge resolution), search by node name, expand/collapse = toggle neighborhood visibility without reload, cycle edges styled distinctly + a cycles panel.
11. **Uncertainty visual encoding:** edge style (solid vs dashed vs dotted) and color keyed to `resolution`; legend in the UI; metadata panel shows resolution status per edge.

## Ordered implementation tasks

### 1. Engine dependency
`crates/atlas-core/Cargo.toml`: add `serde_json = "1"` (workspace-managed version).

### 2. Engine: capture module specifiers
`crates/atlas-core/src/parser.rs`:
- Add `extract_module_edges(source, file_path) -> Vec<RawModuleEdge>` walking `import_statement` (capture `module_specifier`/string argument) and `export_from_clause` (`export * from 'mod'`), returning specifier + 1-based line + kind + optional symbol name.
- Unit tests: relative import specifier capture, re-export specifier capture, line accuracy, non-TS returns empty.

### 3. Engine: graph model + resolution + cycles
`crates/atlas-core/src/graph.rs` (new):
- `ResolutionStatus { Resolved, Ambiguous, Unresolved }`, `EdgeKind { Import, ReExport, SymbolRef }`, `NodeKind { Repository, File, Symbol }`.
- `RawModuleEdge`, `GraphNode`, `GraphEdge`, `DependencyGraph { repo_root, nodes, edges, cycles }`.
- `build_dependency_graph(repo_root, files, raw_edges, tsconfig) -> DependencyGraph`: resolve specifiers, build nodes/edges, detect cycles.
- `resolve_specifier(specifier, importer_file, files, base_url, paths) -> { resolved, candidates }`: relative resolution (`./`, `../`) against importer dir; alias resolution against tsconfig paths/baseUrl; directory index (`index.ts`) fallback.
- Cycle detection (Tarjan SCC) returning cyclic file-path lists.
- Unit tests: relative resolution, alias resolution, unresolved/ambiguous, cycle detection (2-node cycle, self-loop, acyclic).

### 4. Engine: collect raw edges during indexing
`crates/atlas-core/src/indexer.rs`:
- Add `on_module_edges: impl FnMut(&str, &[RawModuleEdge])` parameter to `Indexer::index`, invoked per file alongside `on_symbols` (after parse).
- Update existing tests / call sites; add test asserting edges are forwarded per file.

### 5. Shell: persist raw edges
`src-tauri/src/indexing/store.rs`:
- Bump `INDEX_SCHEMA_VERSION` to `"3"`; migration creates `module_edges(repo_id, source_file, specifier, line, kind, symbol)` with `UNIQUE(repo_id, source_file, specifier, line)`.
- `save_module_edges(repo_id, edges)` replacing per-repo edges in a transaction; `delete_repository` also clears `module_edges`.
- `get_module_edges(repo_id) -> Vec<ModuleEdgeRow>`.
- `ModuleEdgeRow` serialize struct (camelCase).

### 6. Shell: graph query commands
`src-tauri/src/commands/indexing.rs` (or new `graph.rs`, registered in `commands/mod.rs` and `lib.rs`):
- `get_dependency_graph(path) -> DependencyGraphDto`: load repo files + raw edges, read `tsconfig.json` from repo root, call `atlas_core::graph::build_dependency_graph`, return `{ nodes, edges, cycles }`.
- Error codes: `invalid_path`, `db_error`, `not_indexed` (when repo has no index).
- Register command in `invoke_handler`; add `not_indexed` to `error.rs` mapping if needed.

### 7. Frontend types + client
`src/lib/tauri/types.ts`:
- `GraphNodeKind`, `GraphEdgeKind`, `GraphEdgeResolution`, `GraphNode`, `GraphEdge`, `DependencyGraph`, `DependencyGraphDto`.
`src/lib/tauri/client.ts`:
- `bridge.getDependencyGraph(path) => call<DependencyGraph>("get_dependency_graph", { path })`.
`src/lib/tauri/client.test.ts`: vitest cases for `getDependencyGraph` (ok envelope, error envelope, args forwarded, not_desktop).

### 8. Frontend UI: graph view
`src/app/views/Graph.tsx` (new):
- Cytoscape instance in a `useRef` container; init on mount/repo change; load graph via `bridge.getDependencyGraph(repoPath)`.
- Node styles by kind (repository/file/symbol); edge styles by resolution (resolved solid, ambiguous dashed, unresolved dotted) and direction (arrow to target).
- Interactions: zoom/pan/select native; node tap opens a metadata panel (id, kind, file, lines, resolution stats) + "Open source" button → `setSelectedLocation({repositoryPath, relativePath, line})` + `setActiveView("repository")`.
- Filter chips: node kind, edge resolution; search input filtering nodes by name (hides non-matching + their edges) without reload.
- Expand/collapse: toggle a selected file node's immediate neighborhood visibility.
- Cycles panel: list cycles (file-path chains) with a highlight toggle that styles cycle edges.
- Legend explaining resolution styles; empty state when repo not indexed.
Register `"graph"` in `src/app/navigation.ts` (`ViewId`, `NAV_GROUPS`, `VIEWS`, `VIEW_COMPONENTS`) with an icon.

### 9. Tests
- Rust: `cargo test --workspace` (parser edges, graph resolution/cycles, indexer edge forwarding).
- Frontend: `vitest run` (client tests; Graph view render/filter/navigation behavior tests).
- Verification gate: `cargo fmt`, `cargo clippy -D warnings`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `vitest run`, `pnpm build`.

## Failure modes
- Repo not indexed: `get_dependency_graph` returns `not_indexed`; UI shows empty state guiding the user to index first.
- Invalid/empty path: `invalid_path` before any engine/store work.
- DB failure: `db_error` mapped to `CommandError`; graph view shows error message.
- Unresolvable specifier: edge kept with `Unresolved` status and dotted styling, clearly not a guaranteed dependency.
- Missing tsconfig / unparseable tsconfig: alias resolution skipped, relative resolution only; no error surfaced.

## Out of scope (v1)
- Dynamic imports, runtime-generated dependencies, complex multi-hop re-exports, full TypeScript type resolution (per stated limitations).
- Package/module nodes as separate entities; module = file.
- Persisted resolved edges / resolution caching (computed at query time).
- Persistent search history / graph layout persistence.

## Open questions
- None blocking. Graph library is set to cytoscape.js; if the implementer prefers react-flow, tasks 8 and the dependency swap accordingly (interactions are equivalent).