# Limitations

The following are known scope boundaries and unsupported cases in the current release.

## Dependency analysis

- **Dynamic imports** — `import()` expressions are not resolved.
- **Runtime-generated dependencies** — dependencies constructed at runtime (e.g. computed require paths, plugin registries) are invisible to static analysis.
- **Complex re-exports** — chained or barrel re-exports may not be fully traced to their ultimate origin.
- **Full TypeScript type resolution** — symbol-level edges use best-effort name matching only; no type-checking, no generic resolution, no overload resolution.
- **Module/package nodes** — modules and packages are treated as files; there are no separate package-level nodes.

## Graph model

- **Unresolved edges remain in the graph** — they are explicitly flagged (`unresolved` / `ambiguous`) and styled distinctly (dotted/dashed) rather than hidden, so they are never mistaken for guaranteed dependencies.
- **Resolution is computed at query time** — resolved edges and cycle detection are not persisted or cached; changing `tsconfig.json` takes effect on the next graph query without re-indexing.
- **No layout persistence** — graph positions, zoom level, filters, and search state are not saved between sessions.

## Platform and permissions

- **No shell execution** — the Tauri capabilities do not include shell access.
- **No filesystem write access** — Atlas reads the selected repository only; it never writes into it.
- **No network permission** — no cloud services, telemetry, or external accounts are used or required.
- **Desktop-only** — Tauri commands degrade gracefully outside the desktop runtime (browser preview returns `not_desktop` errors).

## Performance

- **Single index job at a time** — indexing is serialized per repository; cancellation is cooperative.
- **File content cap** — individual source files are read up to a safe byte limit; very large files are truncated.
