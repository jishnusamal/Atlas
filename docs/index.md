# Atlas

Atlas (Codebase Studio) is a local-first, cross-platform desktop app for exploring TypeScript/JavaScript codebases, built with [Tauri 2](https://tauri.app), [React](https://react.dev), [TypeScript](https://www.typescriptlang.org), and [Vite](https://vite.dev). The analysis engine is pure Rust (`crates/atlas-core`) with zero Tauri/UI dependencies.

Nothing in Atlas requires a cloud service or an external account. All analysis runs on your machine, and all logs stay on your machine.

## Tech stack

| Layer | Technology | Role |
|-------|-----------|------|
| Shell | Tauri 2 (Rust) | Desktop window, IPC, scoped permissions, logging |
| Engine | Rust (`atlas-core`) | Directory walking, Tree-sitter parsing, dependency graph, cycle detection |
| Frontend | React + TypeScript + Vite | Views, typed IPC client, ReactFlow graph visualization |
| Storage | SQLite | Per-repository index of symbols and raw module edges |
| Styling | Prettier / ESLint / CSS variables | Design tokens, dark developer-tool aesthetic |

## Getting started

```bash
# Install dependencies
pnpm install

# Start the dev server and the Tauri shell together
pnpm desktop
```

Run the full verification gate before sharing changes:

```bash
pnpm check   # typecheck, lint, format, tests, Rust fmt/clippy/tests
```

## Documentation

- [`features.md`](./features.md) — what Atlas can do
- [`limitations.md](./limitations.md) — known scope boundaries and unsupported cases
