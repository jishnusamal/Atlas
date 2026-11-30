# Agent instructions for Atlas

This repo is the foundation of Atlas (Codebase Studio): a Tauri 2 + React +
TypeScript desktop app with a Rust analysis engine.

## Commands

- `pnpm desktop` — dev shell + frontend
- `pnpm build` — typecheck + vite build
- `pnpm check` — full verification gate (typecheck, lint, format, tests, Rust
  fmt/clippy/test). Run before finishing a task.
- `cargo test --workspace` — engine unit tests (crates/atlas-core)
- `vitest run` — frontend unit tests

## Layout rules

- Analysis logic belongs in `crates/atlas-core` only — zero Tauri/UI
  dependencies.
- `src-tauri` owns IPC, validation, and logging. Commands map engine errors into
  `CommandError` ({ code, message }).
- Frontend calls Rust through `src/lib/tauri/client.ts` using an
  `{ ok, data } | { ok, error }` envelope.
- New views register in `src/app/navigation.ts` and are rendered by `AppShell`.

## Style

- Prettier (printWidth 100, semicolons, double quotes); `pnpm format:check`
- ESLint flat config; `pnpm lint`
- TypeScript strict; `pnpm typecheck`
- `cargo fmt` + `cargo clippy -D warnings`

## Constraints

- Do not add shell execution or broad filesystem/network Tauri permissions.
- No cloud services or external accounts may be required to run the app.
- Keep `crates/atlas-core` testable without a display server.
