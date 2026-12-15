# Architecture, for newcomers

A short map of the code. The detail lives in [`plan.md`](../plan.md) (section 5 is
the system architecture) and [`spec.md`](../spec.md) (what each feature does);
both are long, so search them for the section a comment cites (`spec.md §4.3`).

## The shape

Sequence is one React + TypeScript application that runs in two shells: a
**Tauri 2 desktop app** (`src-tauri/`, Rust) and a **plain browser** (`npm run dev`).
Everything under `src/` is shared by both; only `platform/` and `ipc/` know which
shell they are in.

```
src/
  model/      the vocabulary: types and zod schemas for sheets, rows, columns, views
  engine/     pure calculation — schedule/ (critical path), calendar/, formula/,
              rollups, resources and levelling, cost and earned value, look-ahead
  sync/       the collaboration client: protocol, transport, presence, last-writer-wins
  store/      the open document: authored state, undo, selection, display order
  state/      app-wide stores: settings, workspace, history, comments, notifications…
  output/     print and export: templates, layout, pagination, PDF/PNG/SVG, fonts
  io/         file formats: the .amsq document (sqlite), imports and exports
  conductor/  the action registry: every capability as a named, validated action
  render/     the views: grid, Gantt (canvas), board, calendar, milestone map
  ui/         the app shell: panels, dialogs, menus, settings — depends on everything
  platform/   the shell adapter: file I/O, backups, offline, one interface per shell
  ipc/        typed wrappers over the Rust commands, with browser stand-ins
  panels/ keys/ theme/ generated/   the panel registry, keymap, theme, generated notices
  common/     a vendored component library (file chooser, dialog, tooltip…)
  licensing/ updater/               vendored modules — see below
```

- **Authored state vs derived state.** `store/sheetStore.ts` holds only what a
  person entered. Dates, float and criticality are recomputed by `engine/` on
  every change and never stored in a cell, so two collaborators cannot disagree
  about a computed value.
- **The conductor is the one door.** `conductor/conductor.ts` is a registry of
  named actions with zod parameters, each a `read` or a `mutate` (mutations go
  through the store, so they are undoable), and each with a guard: `proposal`
  for changes that move many dates, `confirm` for anything that leaves the
  machine. Menus, the keyboard, the toolbar and the MCP server
  (`mcp-server/`, a separate Node process the app connects to) all dispatch
  the same actions; `conductor/actions.ts` defines them, and
  `COMMAND_REGISTER.html` lists them (generated: `npm run register`).
- **Files.** `io/amsq.ts` is the document shape. The desktop writes it as sqlite
  through Rust (`src-tauri/src/commands/`); the browser writes the same sqlite
  through sql.js (`io/amsqSqlite.ts`), and fixtures prove the two agree.

### The layer rule, enforced

`src/architecture.test.ts` holds an `ALLOWED` table: which folders each folder
may import at run time (`import type` does not count). `model` imports nothing,
`engine` only `model`, and nothing imports `ui`. A new crossing fails the test;
if you think one is needed, raise it rather than widening the table.

## The Tauri shell

`src-tauri/src/` is small: `lib.rs` registers the commands in `commands/`
(document read and write, settings, backups, fonts), `appmenu.rs` builds the
native menu, `closeguard.rs` asks the frontend whether the window may close,
`webview_gpu.rs` is a Linux graphics workaround, and
`licensing.rs` / `updater.rs` (vendored). `npm run tauri` wraps the Tauri CLI
(`tools/tauri.mjs`); after a Linux build it adds the bundled system libraries'
licenses to the AppImage (`tools/appimage-licences.mjs`).

## Vendored and shared code

Some code is shared across the Amalgative apps and must stay identical:

- **`src/licensing/` and `src/updater/`** (with `src-tauri/src/licensing.rs` and
  `updater.rs`) come from the family's support repository, `amalgative-support`.
  Line 1 of each file is a `VENDORED` banner naming its source. Changes are made
  there and copied in by its sync tool (`node licence/tools/sync.mjs` /
  `node updater/tools/sync.mjs`, run in that repository).
- **`src/common/fileDialog*.ts`** are byte-for-byte copies of the same files in
  Redline and Draft. Other files carry a `FORKED from …` comment: those are ours
  now, and may change.

Never edit a vendored file here; fix the code that calls it, or describe the
change for upstream.

## Sibling drift checks

A drift test compares our copy of shared code with the other repository's
**`origin/main`**, read with `git show`, so it compares with what that repository
has published. The siblings and what reads them are listed in
`src/model/siblingRepo.ts` (`SIBLING_REPOS`): Redline, Draft,
`amalgative-support`, the servers repository and the quantities app.

A sibling is found as a **folder beside this checkout**, matched on its name
with any `amalgative` prefix, spaces and dashes folded away, so `Redline`,
`Amalgative Redline` and `amalgative-redline` all match; a checkout elsewhere is
mapped in `sibling-repos.local.json` (see `sibling-repos.example.json`).

**In a fresh clone there are no siblings, so these tests skip**, each naming
the path it looked for; that is the "around 20 skipped" in `npm test`. The
vendored-licensing check is the exception: with its source absent it passes
without comparing, *unless* the folder around your clone holds other folders
named `amalgative…`, which it reads as a renamed source and fails. Keep your
clone in a folder without them. `npm run gate` fetches each sibling first
(`tools/fetchSiblings.mjs`); `npm test` never uses the network.

## Tools

`tools/` holds the build, release and check scripts. The ones a contributor
meets: `local-gate.mjs` (`npm run gate`), the generators `npm test` checks
(`version-sync`, `surface`, `command-register`, `shared-ui-index`),
`mutation-control.mjs` (prove a test fails when its line is broken), `notices.mjs`
(Help ▸ Acknowledgements), and the name guards `trademarkSource.mjs` and
`ownerNameSource.mjs`. Release and publishing tools are for maintainers.
