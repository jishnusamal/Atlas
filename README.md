# Atlas (working title: Codebase Studio)

A local-first, cross-platform desktop app for exploring codebases, built with
[Tauri 2](https://tauri.app), [React](https://react.dev), [TypeScript](https://www.typescriptlang.org), and [Vite](https://vite.dev).

Nothing in Atlas requires a cloud service or an external account. All analysis
runs on your machine, and logs stay on your machine.

## Prerequisites

- [Node.js](https://nodejs.org/) (uses `pnpm`; the repo pins the lockfile)
- [Rust](https://rustup.rs/) (1.85+, edition 2024)
- No cloud account, API key, or external service is required

## Quick start

```bash
# Install dependencies
pnpm install

# Start the dev server and the Tauri shell together
pnpm desktop
```

That's it. The app opens a local window. The frontend talks to Rust through
typed Tauri commands; no browser is involved at runtime.

## Scripts

| Script               | Purpose                                                           |
| -------------------- | ----------------------------------------------------------------- |
| `pnpm desktop`       | `tauri dev` — Rust shell + Vite dev server                        |
| `pnpm dev`           | Vite dev server only (browser preview)                            |
| `pnpm build`         | Typecheck + Vite production build                                 |
| `pnpm desktop:build` | `tauri build` — production bundle                                 |
| `pnpm preview`       | Preview the production frontend build                             |
| `pnpm typecheck`     | `tsc --noEmit`                                                    |
| `pnpm lint`          | ESLint                                                            |
| `pnpm lint:fix`      | ESLint with autofix                                               |
| `pnpm format`        | Prettier write                                                    |
| `pnpm format:check`  | Prettier check                                                    |
| `pnpm test`          | Vitest run                                                        |
| `pnpm test:watch`    | Vitest watch mode                                                 |
| `pnpm rust:check`    | `cargo check --workspace`                                         |
| `pnpm rust:fmt`      | `cargo fmt --all -- --check`                                      |
| `pnpm rust:fmt:fix`  | `cargo fmt --all`                                                 |
| `pnpm rust:clippy`   | `cargo clippy -D warnings`                                        |
| `pnpm rust:test`     | `cargo test --workspace`                                          |
| `pnpm check`         | Everything: typecheck, lint, format, tests, Rust fmt/clippy/tests |

Run `pnpm check` before pushing; it is the gate for this repo.

## Directory structure

```
.
├── Cargo.toml               # Rust workspace: atlas-core + src-tauri
├── Cargo.lock
├── package.json             # Frontend scripts & dependencies
├── pnpm-lock.yaml
├── vite.config.ts           # Vite + dev server for Tauri
├── vitest.config.ts         # Unit tests (jsdom)
├── tsconfig.json            # Strict TypeScript, "@" path alias
├── eslint.config.js         # Flat ESLint config
├── .prettierrc.json         # Prettier style
├── rustfmt.toml             # Rust formatting
├── .editorconfig
├── .gitignore
├── .npmrc
├── README.md
├── AGENTS.md
├── crates/atlas-core/       # Analysis engine — NO Tauri/UI dependency
│   ├── Cargo.toml
│   └── src/
│       ├── lib.rs           # engine entry + VERSION
│       ├── error.rs         # AtlasError
│       ├── model.rs         # ProjectSummary, LanguageStat, AnalyzeOptions
│       └── scanner.rs       # directory walk + tests
├── src-tauri/               # Desktop shell (Tauri)
│   ├── Cargo.toml
│   ├── tauri.conf.json      # app identity, window, CSP, capabilities ref
│   ├── capabilities/
│   │   └── default.json     # scoped permissions: core, dialog open, log
│   ├── src/
│   │   ├── lib.rs           # plugins, logging, command registry
│   │   ├── main.rs
│   │   ├── error.rs         # serializable CommandError ({code, message})
│   │   ├── logging.rs       # stdout + log dir + webview log plugin
│   │   └── commands/
│   │       ├── mod.rs
│   │       ├── app.rs       # app_info command
│   │       └── workspace.rs # analyze_workspace command
│   └── icons/
├── src/
│   ├── main.tsx             # React entry
│   ├── App.tsx
│   ├── app/
│   │   ├── AppShell.tsx     # sidebar + topbar + statusbar + view router
│   │   ├── navigation.ts    # view registry
│   │   └── views/           # Overview, Workspace, Settings
│   ├── components/          # Sidebar, TopBar, StatusBar, Panel, icons
│   ├── lib/
│   │   ├── env.ts           # isDesktop() detection
│   │   ├── logger.ts        # console + Tauri log bridge
│   │   └── tauri/           # typed IPC boundary: client.ts, types.ts
│   ├── styles/              # tokens.css, global.css, shell.css
│   └── test/                # vitest setup
└── dist/                    # Vite output (gitignored)
```

## Architecture

### Analysis engine (`crates/atlas-core`)

Plain Rust. It knows nothing about Tauri, the webview, or React. It walks a
directory tree you point it at, skips hidden directories and common build output
(`node_modules`, `target`, `dist`, `.git`, …), counts files by language, and
returns a `ProjectSummary`. It is unit-tested with `cargo test`.

### Shell (`src-tauri`)

The Tauri layer owns validation, IPC, and presentation. Commands are thin:

- `app_info` — static app metadata (name, version, platform, log directory).
- `analyze_workspace(path)` — delegates to `atlas-core`, maps errors into a
  stable `{ code, message }` shape.

It never reads file contents, never executes anything, and exposes no shell
access.

### Frontend (`src`)

React + Vite. A typed client (`src/lib/tauri/client.ts`) wraps every command in
an `{ ok, data } | { ok, error }` envelope and degrades gracefully when run
outside Tauri (browser preview). Views are routed in `AppShell` via the view
registry in `app/navigation.ts`.

## Capabilities and permissions

Tauri permissions are intentionally scoped. `src-tauri/capabilities/default.json`
grants only:

- `core:default` — window and app basics
- `dialog:allow-open` — user-selected folder to analyse (read metadata only)
- `log:default` — frontend log forwarding

There is **no** shell execution permission, **no** filesystem write access, and
**no** network permission. The Content Security Policy in `tauri.conf.json` is
locked down for production and only loosened for Vite HMR in dev.

## Logging

Backend logs go to stdout and the platform log directory via `tauri-plugin-log`.
Frontend log events are forwarded over Tauri IPC. All logs remain local.

## Developer workflow

1. `pnpm install` — dependencies
2. `pnpm desktop` — develop (hot reload on both sides)
3. `pnpm check` — the full gate before sharing changes

No cloud service or external account is required at any step.
