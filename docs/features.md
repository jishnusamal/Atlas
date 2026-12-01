# Features

Atlas indexes a local TypeScript/JavaScript repository and presents it through navigable desktop views.

## Repository browsing

- **Folder selection** — pick any local directory through a native dialog (read metadata only).
- **Workspace analysis** — `analyze_workspace` walks the tree and returns a `ProjectSummary`: file count, directory count, total size, language breakdown, walk duration, and truncation flag.
- **Exclusions** — hidden directories (`.`), `node_modules`, `target`, `dist`, `.git`, and other build output are skipped; `.gitignore` is respected.
- **File tree** — browse immediate children of any directory.
- **Source viewer** — read a single file, capped at a safe byte limit, with line-level selection and syntax-highlighting classes.

## Symbol indexing and search

- **Tree-sitter parsing** — every `.ts`/`.tsx` file is parsed for symbols: functions, classes, methods, interfaces, type aliases, enums, variables, imports, and exports.
- **Symbol metadata** — each symbol records name, kind, file path, start/end lines and columns, parent symbol, and export flag.
- **Persisted index** — symbols are stored in a per-repository SQLite database so views load without re-parsing.
- **Search** — filter symbols by name, kind, directory, file, and export status; search filenames by substring; full-text search over file contents via FTS5.
- **Cancellation** — long-running index jobs can be cancelled mid-flight via a shared flag.

## Dependency graph (interactive)

- **Module edge extraction** — captures raw module specifiers from `import` and `export from` statements (relative imports and tsconfig path aliases where configured).
- **Best-effort resolution** — resolves specifiers against the indexed file set (relative `./`/`../` with extension and `index.ts` fallback; tsconfig `compilerOptions.paths`/`baseUrl` aliases).
- **Resolution certainty** — every edge is tagged `resolved`, `ambiguous` (multiple candidates), or `unresolved` (none). Unresolved/ambiguous edges are shown but never presented as guaranteed facts.
- **Graph model** — repository root node, file nodes, and symbol nodes, connected by directed dependency edges (`import`, `re_export`, `symbol_ref`).
- **Circular dependency detection** — Tarjan's SCC algorithm finds self-loops and multi-node import cycles; cycles are listed in a panel and highlighted on the graph.
- **Visualization** — ReactFlow canvas with zoom, pan, and node selection.
- **Navigation** — node tap opens a metadata panel (id, kind, label, file, line, connected-edge count) and an "Open source" button that jumps to the file/line in the Repository view.
- **Filtering without reload** — filter chips for node kind and edge resolution; search box filters nodes by name; expand/collapse toggles a selected file's immediate neighborhood visibility.
- **Uncertainty encoding** — edge style (solid / dashed / dotted) and color encode resolution status; a legend explains the mapping; cycle edges are highlighted in red.

## Shell and security

- **Typed IPC boundary** — frontend calls Rust through `src/lib/tauri/client.ts` using an `{ ok, data } | { ok, error }` envelope; errors carry stable `code`/`message`.
- **Scoped permissions** — Tauri capabilities grant only `core:default`, `dialog:allow-open`, and `log:default`. No shell execution, no filesystem write access, no network permission.
- **Local-only logging** — backend logs to stdout and the platform log directory; frontend logs forward over Tauri IPC; nothing leaves the machine.
- **View registry** — new views register in `src/app/navigation.ts` and are rendered by `AppShell`.

## Developer workflow

| Script | Purpose |
|--------|---------|
| `pnpm desktop` | Tauri dev + Vite dev server |
| `pnpm build` | Typecheck + Vite production build |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint |
| `pnpm format` | Prettier write |
| `pnpm test` | Vitest run |
| `pnpm rust:test` | `cargo test --workspace` |
| `pnpm check` | Everything: typecheck, lint, format, tests, Rust fmt/clippy/tests |

Run `pnpm check` before pushing; it is the gate for this repo.
