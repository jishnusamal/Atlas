# Plan: Screen-to-backend capability mapping & V1 gap implementation

## Goal
Answer "what can we put on each screen? what features we have from backend?" by mapping every V1 spec section to an existing Tauri command/field, marking gaps, and scheduling the highest-value implementation work so the frontend uses real analysis data (no fabricated metrics).

## Context
- All 9 V1 screens exist under `src/app/views/` and are wired in `src/app/navigation.ts`.
- Backend commands live in `src-tauri/src/commands/` (`overview`, `repository`, `graph`, `indexing`, `workspace`, `app`), backed by `crates/atlas-core`.
- Frontend calls via `src/lib/tauri/client.ts` (`bridge`), types in `src/lib/tauri/types.ts`.
- Verified by reading every command, the store schema (`src-tauri/src/indexing/store.rs`), the graph builder (`crates/atlas-core/src/graph.rs`), and all 9 view components.

## Backend capability inventory (what exists)

Commands and the data they return:

| Command | Returns | Key fields |
|---|---|---|
| `app_info` | `AppInfo` | name, version, identifier, platform, engine_version, log_directory |
| `analyze_workspace` | `ProjectSummary` | root, name, file_count, directory_count, total_bytes, languages[], truncated, duration_ms (metadata only, no file contents) |
| `open_repository` | `RepoInfo` | root, name, is_git_repo, branch, file_count, directory_count, total_bytes |
| `read_directory` | `DirectoryEntry[]` | name, path, kind (dir/file), size (files only); respects `.gitignore` |
| `read_file` | `FileContent` | path, language, contents (capped 5 MiB), truncated |
| `index_repository` / `reindex_repository` / `cancel_indexing` | `IndexingResultDto` | status, files, symbols, errors |
| `get_index_status` | `IndexStatusal \| null` | status, files_indexed, total_files, symbols_count, updated_at |
| `get_symbols` | `SymbolRow[]` | filtered by optional `relative_path` |
| `search_symbols` | `SymbolRow[]` | filters: name, kind, directory, file, is_export, limit (default 200) |
| `search_files` | `string[]` | substring match on indexed filenames |
| `search_content` | `ContentHit[]` | FTS5: file_path, snippet (`<mark>`), score; empty when FTS5 unavailable |
| `get_dependency_graph` | `DependencyGraph` | nodes (repository/file/symbol), edges (import/re_export/symbol_ref with resolution resolved/ambiguous/unresolved), cycles[][] |
| `get_repository_overview` | `RepositoryOverviewDto` | repo, index_status, symbol_kind_counts[], total_symbols, dependency_stats (total/resolved/ambiguous/unresolved/cycle_count), languages[] |

Symbol kinds: function, class, method, interface, type_alias, enum, variable, import, export.
Symbol fields: name, kind, file_path, start/end line+column, parent_name/kind, is_export.
Graph node kinds: repository, file, symbol — **no "module" kind**. Graph edges are module-level (file→file) plus symbol_ref edges.

## Per-screen mapping (spec section → backend → status)

### 1. Overview
| Spec section | Backend source | Status |
|---|---|---|
| Repo header: name, path, branch, detected languages, indexing status, last indexed, re-index | `open_repository` (name/path/branch/is_git/file_count/dir_count/bytes), `get_index_status` (status/updated_at), `get_repository_overview` (languages) | ✅ Available |
| Metrics: files, directories, total symbols, deps, cycles | `RepoInfo` + `total_symbols` + `dependency_stats` | ✅ Available |
| Metrics NOT available: lines of code, total functions/classes/interfaces/modules as separate counts | — | ⚠️ `symbol_kind_counts` gives function/class/interface counts; no LOC metric exists anywhere |
| Language distribution: languages, % share, file count | `languages[]` (files + share; bytes=0) | ✅ File count/% ✅; per-language LOC ❌ |
| Architecture summary: total deps, internal/external deps, circular deps, most connected modules | `dependency_stats` (total/resolved/ambiguous/unresolved/cycle_count) | ✅ total/cycles; ❌ internal vs external split; ❌ most connected modules |
| Repo structure: top-level dirs, file distribution by dir, largest dirs, symbol-dense files | `read_directory` (top-level only), `RepoTree` | ✅ top-level dirs; ❌ file distribution/largest dirs/symbol-dense files |
| Recent changes: modified, untracked, re-index-required files | — | ❌ No git-history tracking in backend |
| Quick actions | navigation buttons | ✅ Available |

### 2. Explorer
| Spec section | Backend source | Status |
|---|---|---|
| Left panel: root, hierarchy, expand/collapse, icons, search, type filters, file count | `read_directory` + `search_files` + `RepoTree` | ✅ Available |
| Center: file name, path breadcrumbs, source, line numbers, TS highlighting, tabs, search-within-file, symbol highlighting | `read_file` (contents/language/truncated) + `SourceViewer` | ✅ name/source/lines/highlighting/tabs; ❌ breadcrumbs, search-within-file, symbol highlighting |
| Right panel: name, path, type, size, lines, last modified, exported symbols, imported modules, incoming/outgoing deps | `read_file` + `get_symbols` (per file) + `get_dependency_graph` (derive in/out by filtering edges) | ✅ name/path/type/exports/imports; ⚠️ size/lines derivable from `contents`; ❌ last modified; ⚠️ in/out deps derivable from full graph (no per-file endpoint) |
| Symbol navigation, source location indicators | — | ❌ Not available |

### 3. Architecture
| Spec section | Backend source | Status |
|---|---|---|
| Graph header: level, breadcrumbs, search, layout, filters, zoom, fit-to-screen, reset | `get_dependency_graph` + ReactFlow | ✅ search/zoom/fit/reset; ❌ breadcrumbs, layout selection; ⚠️ level buttons exist but `graphLevel` state does not change rendering |
| Graph levels: repo/module/file/symbol | Nodes are repository/file/symbol | ✅ repo/file/symbol; ❌ no "module" nodes/grouping |
| Graph canvas: nodes, edges, direction, groupings, cycles, selected, highlighted relationships | `DependencyGraph` (nodes/edges/cycles) | ✅ nodes/edges/direction/cycles/selected; ❌ module groupings, highlighted relationships (focus mode partial) |
| Left panel: module hierarchy, directory structure, expandable, search, level nav | — | ✅ search + level buttons; ❌ hierarchy/directory structure/expandable (level doesn't filter) |
| Right panel: name, type, path, dep count, in/out deps, connected components, source nav | `selectedNode` + `nodeEdges` | ✅ name/type/path/dep count/in/out/source; ❌ connected components as distinct list |
| Graph filters: node types, relationship types, internal/external, circular, module, connected | `nodeKindFilter`/`resolutionFilter` | ✅ node types/resolution; ❌ relationship (edge) kind, internal/external, module, connected |

### 4. Symbols
| Spec section | Backend source | Status |
|---|---|---|
| Header: title, total count, search, sorting | `get_index_status` (symbolsCount) + `search_symbols` | ✅ title/count/search; ❌ sorting |
| Left categories: all/functions/classes/methods/interfaces/type-aliases/enums/vars/imports/exports | `search_symbols` kind filter | ✅ All nine kinds filterable |
| Center list: name, type, file, line, export, parent | `SymbolRow` | ✅ All available |
| Right details: name, type, definition, source preview, file, parent, export, in/out refs, callers, inheritance, implementations | `SymbolRow` + graph edges | ✅ name/type/definition/file/parent/export; ❌ source preview, in/out refs, callers, inheritance, implementations |
| Relationship navigation: references, definitions, usages, callers, deps, implementations | — | ❌ No per-symbol relationship query; graph `symbol_ref` edges can be derived frontend-only from full graph |

### 5. Impact Analysis
| Spec section | Backend source | Status |
|---|---|---|
| Target selection: search symbol/file/class/module, selected info | `search_symbols` (symbol only) | ✅ symbol search + selected info; ❌ file/class/module scoped search |
| Impact summary: direct callers, references, referencing files, related modules, relevant tests | graph edges | ✅ callers/references derivable; ❌ referencing files/modules/tests |
| Impact visualization: relationship graph | `get_dependency_graph` | ❌ Currently lists only; no graph visualization |
| Impact details: name, type, path, location, relationship type, resolution status | graph edges | ⚠️ source/target strings only; no type/path/location |
| Analysis limitations disclaimer | — | ✅ Present |

### 6. Search
| Spec section | Backend source | Status |
|---|---|---|
| Header: large input, scope, recent searches | `bridge.search` (symbols/files/content) | ✅ input/scope; ❌ recent searches |
| Categories: all/files/symbols/contents/modules | scopes symbols/files/content | ✅ three scopes; ❌ modules |
| Filters: extension, language, symbol type, directory | `search_symbols` (kind/directory/file/is_export) | ✅ kind/directory/file; ❌ extension/language |
| Results: name, type, path, snippet, line, metadata | `SymbolRow`/`ContentHit` | ✅ name/type/path/snippet/line; ⚠️ metadata limited |
| Result details → Explorer/Architecture/Symbols | `setSelectedLocation` + `setActiveView` | ✅ Explorer navigation |

### 7. Welcome / Repository Selection
| Spec section | Backend source | Status |
|---|---|---|
| Branding, primary actions (open/add) | `pickDirectory` + `open_repository` / `analyze_workspace` | ✅ |
| Recent repos: name, path, last opened, last indexed, index status | localStorage (`recent-repos.ts`) + `get_index_status` | ✅ name/path/last opened; ❌ last indexed/index status per recent entry |
| Additional info: supported languages, docs link, GitHub link, version | `app_info` (version) | ✅ version; ❌ languages/docs/GitHub |

### 8. Repository Settings
| Spec section | Backend source | Status |
|---|---|---|
| General: name, path, branch, metadata | `open_repository` | ✅ |
| Indexing: last indexed, status, re-index, progress, index version | `get_index_status` + `reindex_repository` | ✅ status/last indexed/re-index; ❌ progress stream, index version |
| Exclusions: excluded dirs/files, `.gitignore`, custom patterns | — | ❌ UI-only (not persisted to backend); no backend exclusion config |
| Analysis: detected languages, extensions, config, limitations | `analyze_workspace` (languages) | ⚠️ languages only; ❌ extensions/config/limitations |

### 9. Application Settings
| Spec section | Backend source | Status |
|---|---|---|
| Appearance: dark/theme | — | ✅ UI-only (theme state) |
| General: default behavior, startup prefs | — | ✅ UI-only |
| Keyboard shortcuts | — | ✅ UI-only table |
| Application: version, updates, about | `app_info` | ✅ version/about; ❌ no update service |

## Global components
Sidebar, TopBar, SourceViewer, RepoTree, StatusBar, Panel all exist (`src/components/`). Graph canvas uses ReactFlow. No command palette or search overlay exists yet.

## Decisions
1. **No fabricated metrics.** Per the spec rule "Use real analysis data. Avoid fabricated metrics," do not invent LOC, last-modified, per-language LOC, module counts, or internal/external splits. Either source them from backend or mark the section empty/unavailable with an honest empty state.
2. **Derive what's derivable frontend-only.** File line count and byte size can be approximated from `FileContent.contents`; per-file incoming/outgoing deps and symbol in/out references can be derived by filtering `DependencyGraph` edges. These need no backend change.
3. **Backend changes only for highest-value gaps.** The most impactful missing capabilities for V1: (a) per-file size/line count is derivable, (b) symbol relationship navigation (incoming/outgoing refs, callers) is derivable from the graph, (c) Architecture `graphLevel` should actually filter rendering. No new backend commands are strictly required for V1; all gaps can be addressed frontend-first using existing commands, with honest empty states where data truly doesn't exist.

## Risks
- `search_content` returns empty when FTS5 is unavailable in the bundled SQLite; content search may silently show no results. Handle gracefully.
- `get_dependency_graph` returns `not_indexed` error when repo isn't indexed; Architecture/Impact must show an index-first state.
- Graph `graphLevel` (module) has no backing data; changing it to filter would hide nodes arbitrarily until a module abstraction exists. Recommend leaving level as a label/UI affordance without filtering, or removing "module" until backend supports it.
- Symbol Ref edges match by name only (no type resolution), so caller/callee relationships are approximate; document as syntactic.

## Validation plan
- `pnpm typecheck` (tsc --noEmit)
- `pnpm lint` (ESLint flat config)
- `pnpm format:check` (Prettier, printWidth 100)
- `vitest run` (frontend unit tests)
- `cargo test --workspace` (engine unit tests)
- `cargo clippy -D warnings` + `cargo fmt` (Rust)

## Open question (scope)
The plan above is frontend-only (derive from existing commands, honest empty states for true gaps). Should I also scope backend commands to fill the highest-value gaps (e.g., per-file size/mtime, per-symbol in/out references, module-level graph nodes, internal/external edge classification)? Recommended: no for V1 — keep it frontend-only and honest; add backend commands only in V2 once the frontend proves the data is needed.