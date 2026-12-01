# Atlas

CODEBASE INTELLIGENCE & EXPLORATION

**Understand your codebase. See how everything connects.**

A local-first desktop application for exploring TypeScript codebases through interactive architecture visualizations, symbol discovery and dependency analysis.

Open Source

Apache License 2.0

Local-first

macOS · Windows

<!-- Badges -->

[![License](https://img.shields.io/github/license/jishnusamal/Atlas)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/jishnusamal/Atlas)](https://github.com/jishnusamal/Atlas/stargazers)
[![GitHub contributors](https://img.shields.io/github/contributors/jishnusamal/Atlas)](https://github.com/jishnusamal/Atlas/graphs/contributors)
[![Latest release](https://img.shields.io/github/v/release/jishnusamal/Atlas)](https://github.com/jishnusamal/Atlas/releases)

---

## 1. Introduction

Atlas is a local-first desktop application for exploring TypeScript codebases. It indexes a repository you select on your machine and presents it through navigable views: a repository browser, a symbol explorer, and an interactive dependency graph. Everything is built to help you understand how a codebase is structured and how its pieces connect, without leaving your desktop.

Atlas is designed for developers who need to orient themselves in an unfamiliar or growing TypeScript codebase — onboarding onto a new project, reviewing architectural boundaries, or tracking down where a symbol is defined and what depends on it. It surfaces file dependencies, symbol relationships, and circular dependencies in a visual graph, then lets you jump straight to the source.

It is not an IDE. Atlas does not edit code, run builds, or execute tests. It is a read-only exploration companion: it reads your repository, builds a local model of files, symbols, and relationships, and lets you browse and search that model. Where an IDE optimizes for writing code, Atlas optimizes for understanding it.

## 2. Screenshots

**Repository Explorer**

Browse repository structure and source files.

![Repository Explorer](https://images.openai.com/static-rsc-4/kXUvBdYIXOE8uhIUFu7AmLYSwjUFsgJ8-F8lE8qZ_m0KC7nQj8BOCEsvscmroDu0exBcIpq2YVFyTUaDh5hjGyNXXWzNNi5DR11CPaLyUy28iHEwD9XJN5FKFV2SHOebbR6KOF41LoDQsQHxZRxij5Cy0OVM-ZpIDVo2uTuP_gs?purpose=inline)

**Architecture**

Explore file dependencies and circular relationships.

![Architecture](https://images.openai.com/static-rsc-4/uFvSt4Pf23-FZJ6B7SxZGzhlRdm-1B6g_jOhDVfmcyl_FDai8IlOTF9Sv3oU71gscdA2LUS-UrsUgdCD33g3JJxE4t8_MgxuzyuGPKkK_LDYRnUV-weaxYLqLJTDQMvBglrpCb6Cw1qa-ETKRCOBys7B-667dRrScqIf2PsV3K4?purpose=inline)

**Symbol Explorer**

Discover functions, classes and interfaces.

![Symbol Explorer](https://images.openai.com/static-rsc-4/PlW4B6coTa5n3dwzkceda7g6whyPbB2-X5yaUNAkD9n-2hEG3otUeKMvuoFYGgDPw5rGp2z4bp1AMEvfQKN9XmK_xBT8-3JFps_px6qE0outui_WArr_f93Lb2gCvSUJx_Rvug7q_9VWEyHF0iBs1_rNlg1Rafr3RrXi1TfWeDQ?purpose=inline)

**Relationship Exploration**

Investigate connections between components.

> These are visual references for the README layout. Replace them with actual application captures before publishing.

## 3. Features

Organized by what you can do, not how it is built.

### Repository exploration

- Open any local folder through a native dialog (read metadata only).
- See a project summary: file and directory counts, total size, language breakdown, and analysis duration.
- Browse the file tree and read source files with syntax highlighting; very large files are capped at a safe byte limit.
- `.gitignore` is respected; `node_modules`, `target`, `dist`, `.git`, hidden directories, and other build output are skipped.

### Symbol discovery and search

- Tree-sitter parsing of `.ts` and `.tsx` files for functions, classes, methods, interfaces, type aliases, enums, variables, imports, and exports.
- Symbol metadata: name, kind, file path, line range, parent symbol, and export status.
- Symbols are persisted in a per-repository SQLite database, so views load without re-parsing.
- Filter symbols by name, kind, directory, file, and export status; search filenames by substring; full-text search over file contents.
- Long-running index jobs can be cancelled mid-flight.

### Interactive dependency graphs

- Extracts module edges from `import` and `export from` statements.
- Best-effort resolution against the indexed file set, including relative imports (`./`/`../` with extension and `index.ts` fallback) and tsconfig `paths`/`baseUrl` aliases.
- Every edge is tagged `resolved`, `ambiguous`, or `unresolved`; unresolved edges are shown but never presented as guaranteed facts.
- Graph model of repository, file, and symbol nodes connected by `import`, `re_export`, and `symbol_ref` edges.
- Circular dependency detection (Tarjan's SCC), listed in a panel and highlighted on the graph.
- React Flow canvas with zoom, pan, node selection, and an "Open source" button that jumps to a symbol's file and line.
- Filter chips, node search, and expand/collapse without reloading the graph.

### Local indexing and persistence

- All analysis runs on your machine. The index lives in a local SQLite database; nothing is transmitted externally.

### Source navigation

- Jump from a graph node or symbol search result directly to its definition in the repository view.

## 4. How It Works

**Local Repository**

Your existing codebase on disk. You choose the folder; Atlas never modifies it.

**Code Analysis**

Parsing · Indexing · Dependency resolution. Tree-sitter parses TypeScript syntax; symbols and module edges are extracted and stored locally; dependencies are resolved against the indexed file set.

**Structured Codebase Model**

Files · Symbols · Relationships. A repository root, file nodes, symbol nodes, and directed dependency edges form a queryable model of your codebase.

**Interactive Exploration**

Architecture · Dependencies · Source navigation. Browse the graph, search symbols, detect cycles, and open source — all from the desktop app.

## 5. Installation

Atlas is distributed as a desktop application through GitHub Releases. You do not need to build from source to try it.

**Supported operating systems**

- macOS
- Windows

**Download**

Get the latest installer from [GitHub Releases](https://github.com/jishnusamal/Atlas/releases).

**Installation**

1. Download the installer for your platform from GitHub Releases.
2. Open the installer and follow the platform-specific setup steps.
3. Launch Atlas and select a local repository to analyse.

**System requirements**

- macOS or Windows desktop
- No Node.js, Rust, or development toolchain is required to run the released app

**Platform notes**

- The app runs entirely locally. No cloud account, API key, or external service is required.
- The released binary requests only folder-open permission; it cannot execute shell commands or write into your repository.

## 6. Getting Started

1. Launch Atlas.
2. Select a local repository through the folder picker.
3. Wait for indexing to complete.
4. Explore the repository structure and read source files.
5. Open the Architecture (dependency graph) view.
6. Search for a symbol.
7. Navigate to its source.

> A walkthrough GIF or short video demonstrating this workflow belongs here in the published README.

## 7. Supported Languages

| Language                | Support                                                |
| ----------------------- | ------------------------------------------------------ |
| TypeScript (`.ts`)      | Supported                                              |
| TypeScript JSX (`.tsx`) | Supported                                              |
| JavaScript (`.js/.jsx`) | Not supported (file counting only; no symbol indexing) |
| Python                  | Not supported                                          |

Symbol indexing is TypeScript-only (`.ts`/`.tsx`). Other languages may appear in the language breakdown but are not parsed for symbols or dependencies.

## 8. Analysis Limitations

Static analysis has boundaries. Understanding them helps you trust the results.

- **Dynamic imports** — `import()` expressions are not resolved.
- **Runtime-generated dependencies** — dependencies constructed at runtime (computed require paths, plugin registries) are invisible to static analysis.
- **Complex re-exports** — chained or barrel re-exports may not be fully traced to their ultimate origin.
- **TypeScript semantic resolution boundaries** — symbol-level edges use best-effort syntactic name matching only; no type-checking, generic resolution, or overload resolution.
- **Runtime-generated dependencies** — invisible to static analysis.
- **Static analysis limitations** — the model reflects source structure, not runtime behavior.

See [`docs/limitations.md`](docs/limitations.md) for the full list, including graph model, platform, and performance constraints.

## 9. Privacy and Security

Local-first is a product benefit, not an implementation detail.

- Your repository source remains on your machine. Atlas never transmits source code externally.
- No cloud account is required.
- No telemetry or external source-code transmission.
- No arbitrary shell execution; the Tauri capabilities grant no shell access.
- No repository modifications; Atlas reads the selected repository only and never writes into it.

Only claims the implementation and release configuration guarantee are made here. See [`docs/limitations.md`](docs/limitations.md) for platform and permission boundaries.

## 10. Technology Stack

| Layer       | Technology        |
| ----------- | ----------------- |
| Desktop     | Tauri 2           |
| Core engine | Rust              |
| Frontend    | React, TypeScript |
| Parsing     | Tree-sitter       |
| Database    | SQLite            |
| Graphs      | React Flow        |
| Build       | Vite, pnpm        |

## 11. Roadmap

See the [GitHub Projects roadmap](https://github.com/jishnusamal/Atlas/projects) for the current development stage and planned capabilities. No dates are promised for speculative features.

## 12. Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for:

- How to report bugs and propose features
- Development setup
- Coding conventions
- Testing requirements
- Pull request guidelines

## 13. Development Setup

```bash
# Clone
git clone https://github.com/jishnusamal/Atlas.git
cd Atlas

# Install dependencies
pnpm install

# Run the desktop application (Tauri dev + Vite dev server)
pnpm desktop

# Run the full verification gate
pnpm check
```

**Prerequisites**

- [Node.js](https://nodejs.org/) (the repo uses `pnpm` and pins the lockfile)
- [Rust](https://rustup.rs/) (1.85+, edition 2024)
- The Tauri system prerequisites for your platform (see the [Tauri prerequisites](https://tauri.app/v2/guides/getting-started/prerequisites))

No cloud account, API key, or external service is required at any step. Run `pnpm check` before sharing changes; it is the verification gate for this repo.

## 14. Project Documentation

| Document               | Purpose                  |
| ---------------------- | ------------------------ |
| `docs/features.md`     | Implemented capabilities |
| `docs/limitations.md`  | Known limitations        |
| `docs/architecture.md` | Technical architecture   |
| `CONTRIBUTING.md`      | Contribution guidelines  |
| `SECURITY.md`          | Security reporting       |
| `LICENSE`              | License terms            |

## 15. Community and Support

- [GitHub Issues](https://github.com/jishnusamal/Atlas/issues) — bug reports
- [GitHub Discussions](https://github.com/jishnusamal/Atlas/discussions) — questions and feature requests

## 16. Sponsorship

Atlas is developed as a sustainable open-source project. Sponsorship helps keep development independent and local-first. If you find Atlas useful, consider sponsoring the work on [GitHub Sponsors](https://github.com/sponsors/jishnusamal).

Product value comes first; sponsorship keeps it going.

## 17. License

Apache License 2.0. See [LICENSE](LICENSE) for full terms.
