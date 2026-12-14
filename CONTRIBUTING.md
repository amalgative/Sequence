# Contributing to Amalgative Sequence

Thank you for your interest in contributing to Amalgative Sequence.

## Prerequisites

- **Node.js and npm:** Node 22 (matching [`.nvmrc`](.nvmrc)).
- **Desktop builds only:** Rust toolchain and the Tauri v2 system prerequisites for your platform. Browser development and the TypeScript/Node test suite do not require Rust, though `npm run gate` runs Cargo tests when checking the full repository.

## Common Commands

```sh
npm ci             # install exact locked dependencies
npm run dev        # run the web app locally via Vite
npm run tauri dev  # start the Tauri desktop app in development mode
npm test           # typecheck, surface/register checks, and unit tests
npm run gate       # run every CI check locally (including build, bundle-audit, notices, and cargo test)
npm run surface    # regenerate surface.json when actions or settings change
npm run register   # regenerate COMMAND_REGISTER.html when actions or menus change
npm run notices    # regenerate third-party notices when dependencies change
```

## Architecture & Source Layout

Layer dependencies in `src/` are enforced automatically by [`src/architecture.test.ts`](src/architecture.test.ts):

- **Foundation (`src/model/`, `src/keys/`, `src/theme/`, `src/ipc/`, `src/generated/`):** Core schemas, keymaps, theme tokens, and IPC contracts. `src/model/` must not import higher layers.
- **Domain logic (`src/engine/`, `src/sync/`, `src/io/`, `src/output/`):** Scheduling math, calendar calculations, sync protocol, file interchange, and PDF/SVG/PNG plotting.
- **State (`src/store/` vs `src/state/`):**
  - `src/store/` holds the schedule/sheet Zustand store (`sheetStore.ts`) and sheet-level operations (undo, baselines, row selection, backups).
  - `src/state/` holds application and UI stores (workspace, profiles, settings, notifications, automation, collaboration).
- **Command hub (`src/conductor/`):** Central action definitions and dispatchers (`actions.ts`) connecting menus, keyboard shortcuts, panels, and automation.
- **Panel registry (`src/panels/panels.ts`):** Kept at top level outside `src/ui/panels/` deliberately so React-free layers (`conductor`, `model`, `state`) can import panel metadata without introducing a `conductor` -> `ui` runtime cycle.
- **Renderers & UI (`src/render/`, `src/ui/`, `src/ui/panels/`):** Canvas/DOM grid, Gantt timeline, Milestone Map, menus, dialogs, and dockable side panels.
- **Shared portable modules (`src/common/`, `src/licensing/`, `src/updater/`):** Shared across Amalgative applications; keep them decoupled from host-specific `ui/`, `store/`, or `conductor/` imports.

## Pull Request Checklist

1. Run `npm run gate` (or `npm test` + `npm run build` if working on web-only changes without Rust) and ensure all checks pass.
2. If you add, rename, or remove actions, menus, or settings, run `npm run surface` and `npm run register` and commit the updated [`surface.json`](surface.json) and [`COMMAND_REGISTER.html`](COMMAND_REGISTER.html).
3. Describe capabilities by behaviour and file format rather than referencing third-party commercial product names (the bundle and source trademark guard checks every file in the tree).
4. Add unit tests for new behaviour, especially around scheduling math, file interchange, or state invariants.
