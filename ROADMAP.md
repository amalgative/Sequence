# Amalgative Sequence — Roadmap

> **Status only.** What is built, what is not, and how big each piece is.
> The *order* and the *why* live in `plan.md` §7; the *behaviour* lives in
> `spec.md`. A line here is a pointer, never a scope — before building anything
> below, read its `spec.md` section in full.
>
> ⚠ **This file exists under protest.** Draft's `plan.md` states the family rule:
> `spec.md` + `plan.md` + `keymap.md` are the whole doc set, and "if a fourth
> appears, one of them is failing at its job." The editor's convention
> (`ROADMAP.md` = status, spec = scope) is the counter-precedent, and with zero
> code every row below reads *Not started*, so this file earns its place only
> once there is status worth tracking. **If it ever disagrees with `plan.md` §7,
> `plan.md` wins and this file is wrong.**

> ## ⚠ Where the reasoning went — split 2026-08-11
>
> Every row's **why** now lives in [`ROADMAP_NOTES.md`](ROADMAP_NOTES.md), linked
> from the row. The status cell here is a glyph and one sentence.
>
> ⚠⚠ **The split was mechanical and nothing was rewritten** — a check asserted
> every moved cell appears in the notes character for character. Five summaries
> were then rewritten BY HAND, because the first sentence of a row that has grown
> for months is its OLDEST fact: 6.20 opened with a 2026-07-28 note while most of
> it landed 2026-08-11.
>
> ⚠ **This happened because one cell reached 12,048 characters** — unreadable
> rendered and unreviewable in a diff. The cause is the pattern recorded
> throughout these notes: a clause is APPENDED when a feature lands and the old
> one is struck rather than deleted. That is right for the notes and was fatal for
> the table. **Keep new reasoning in the notes file; keep the row to a sentence.**

> **0.9.3 -> 1.0.0 readiness tracks (on `main`)**
> - [x] **Track 1 — In-App AI Assistant (`Settings ▸ Agent ▸ AI`)**: `ai.enabled`, `ai.provider`, `ai.model`, `ai.baseUrl`, `ai.requireConfirm`, local-only `secretsStore`, `AiSecretsSettings`, multi-provider `aiClient` with SSE streaming & cancellation, multi-turn read-only tool loop & prompt templates, context chips, editable proposal args, confirmable Proposal Cards in `AssistantPanel`, and Remote Collaboration MCP client/probe (`POST /mcp`)
> - [x] **Network Diagram / PERT View (`network-diagram`)**: Topological PDM/PERT layout (`src/render/network/networkLayout.ts`), interactive `NetworkView` (`view.network` in View menu, toolbar, and Dockview), critical-path filter, summary toggle, Fit-to-screen, SVG/PNG export, arrow-key link traversal, and synced row selection
> - [x] **Track 2 — Forensic Delay Analysis (`§5.6`)**: As-Planned vs. As-Built, Time Impact Analysis (TIA), Collapsed As-Built (But-for), Markdown/CSV/JSON exports, and `RecoveryPanel` tabs
> - [x] **Track 3 — Update Requests & Approval Workflows (`§11.4`)**: `requestSubmitted` & `approvalDecided` automation triggers, `automation.createRequest`, request composer UI, and pending badges in the grid gutter and Row Detail
> - [x] **Track 4 — Output, PDF & Gantt Polish (`§12.6`–`§12.11`)**: `gantt.neckCollapsedSummaries` screen-side summary necking, `titleBlockPosition` & `legendPosition` re-docking + handle signs, draggable callout arrow tip, and custom `.ttf`/`.otf` font upload (`registerCustomFont`)
> - [x] **Track 5 — Time Capture Integration (`§9.4`)**: CSV/JSON `parseTimeCaptureInput`, `TimeCaptureSection` diff preview in `ResourcesPanel`, and `interop.importRecordTime` application without touching physical % complete
> - [x] **Track 7 — Collaboration Server (`Amalgative Server`)**: `row-deleted` cell write refusal after permission checks (`sync-core/src/room.ts`) and permission-checked `POST /mcp` (`ws-host/src/remoteMcp.ts`, mounted in `apps/self-hosted/src/server.ts`)
> - [x] **Amalgative Server v0.2.4 Client Parity**: Per-product WS handshake (`product: "sequence"`, `productSchemaVersion`), `GET /info` + `/login?app_redirect=` (`#token=` capture) + Email/OIDC sign-in (`expiresInSec` + `expiresAt`, `ams_…`) + multi-device `/auth/sessions` & `/auth/logout-others`, `GET /workspace/sheets` + scoped `amw_…` workspace-owner tokens, paginated `sheetHistoryReq` / `sheetHistory`, graceful `1001 server_shutdown` backoff reset, and vouched `ams_…` forwarding to WS rooms and `POST /mcp`
> - [x] **Pre-1.0 Command Register Audit (`commandRegisterBlockers.test.ts`)**: Reviewed remaining 3 `NOT_BUILDABLE` items — keep `interchange-hosted-spreadsheet-import` (blocked awaiting real fixture in `test/fixtures/`), `interface-layout-panel-visibility` (intentional design refusal — `workspace.railPanel` & `workspace.menu` already own panel visibility), and `sharing-external-comments` (post-1.0 guest/external distinction) deferred.

> - [x] **0.9.19 Release — Kanban Board V3 Filters/Exports, Resource & Cost Analytics Exports, Output Thumbnail Rail, Gantt Fit/Today/Presets, Look-Ahead Standup Filters & Comments/Row Detail V2 (`main`)**:
>   - **Kanban Board V3**: Quick filter chips (`Critical`, `Overdue`, `Assigned`, `Clear`) and direct `board.exportCsv` / `board.exportPdf` (`src/output/boardExport.ts`) with lane WIP counts.
>   - **Resource Load & Cost Analytics Exports**: Added `resourceLoadToCsv`/`Xlsx` and `costSummaryToCsv`/`Xlsx` (`src/io/export/analyticsExport.ts`), registered `resource.exportLoadCsv`/`Xlsx` & `cost.exportSummaryCsv`/`Xlsx`, and wired buttons into `ResourcesPanel` and `CostPanel`.
>   - **Output Designer V6**: Added collapsible page thumbnail sidebar (`[data-output-thumb-rail]`) with miniature SVG page previews, `[data-output-pages-toggle]`, and numeric page-jump input (`[data-output-page-jump]`) in `OutputPreview.tsx`.
>   - **Gantt Viewport & Standup Flow**: Wired **Fit**, **Today**, and `W` / `M` / `Q` scale presets into `Toolbar.tsx`, plus live search and `Critical` / `Overdue` / `Constrained` chips into `LookaheadPanel.tsx`.
>   - **Comments & Row Detail V2**: Registered `comment.exportCsv`, added comment search/author filter/export to `CommentsPanel.tsx`, and added **+ Subtask** & **Copy reference** quick actions to `RowDetailPanel.tsx`.
>
> - [x] **0.9.18 Release — Dashboard V2 Global Filters, Grid Auto-Fit & Multi-Col Fill-Down, Interactive Quality Scorecard, Calendar V2 Exports, Network V3 Collapsible Swimlanes & My Work / Portfolio Exports (`main`)**:
>   - **Dashboard V2 Global Filter Bar & Drill-Down**: Added `DashboardGlobalFilter` & `applyGlobalFilter` (`src/engine/dashboard.ts`), live `[data-dashboard-filter-bar]` with `Apply to Grid`, and widget drill-downs in `DashboardView.tsx`.
>   - **Grid Power Editing**: Added `computeColumnAutoFitWidth` (`src/model/columnAutoFit.ts`), `column.autoFit`, double-click `[data-col-resize-handle]` & header menu auto-fit, and multi-column `grid.fillDown` (`gridCommands.ts`).
>   - **Interactive Quality Scorecard (`QualityPanel`)**: Added `qualityChecksToCsv` & `qualityChecksToPdfPages` (`src/output/qualityReport.ts`), `schedule.exportQualityCsv` / `schedule.exportQualityPdf`, **Failing only**, **Select all (N)**, and task-name tooltips.
>   - **Calendar View V2**: Added `calendarToPdfPages` (`src/output/calendarPage.ts`), `calendar.exportPdf`, live `[data-cal-search]`, agenda transition counts, and direct PDF/ICS exports in `CalendarView.tsx`.
>   - **Network / PERT V3**: Added collapsible `Phase swimlanes` (`collapsedPhases` + `[data-network-phase-toggle]`), synced **Chain spotlight** (`[data-network-trace-toggle]`), and docked `[data-network-quick-edit]` bar in `NetworkView.tsx`.
>   - **Cross-Sheet `MyWorkView` & Portfolio Rollup**: Added `workExport.ts` CSV/XLSX formatters + `work.exportCsv`/`work.exportXlsx`/`portfolio.exportCsv`/`portfolio.exportXlsx`, live search & sort in `MyWorkView.tsx`, and Portfolio Rollup exports in `ReportsPanel.tsx`.

> - [x] **0.9.17 Release — Report Packs V2, Grid Summary Footer, Live Report Exports, Mood Board Palette Exchange, Gantt Driving-Chain Spotlight, Milestone Map Snap & Saved View Update (`main`)**:
>   - **Report Packs V2 (`network` Part & PPTX Export)**: Added `network` part support to `src/model/pack.ts` & `src/conductor/pack.ts` (Standard/Compact/Phase swimlanes via `src/output/networkDiagram.ts`), `pack.exportPptx` multi-slide OOXML deck export, and `Export as PPTX…` in `SnapshotView`.
>   - **Grid Summary Footer Bar & Quick-Filter Chips**: Added `computeColumnSummary` (`src/model/gridSummary.ts`) without summary-row double-counting, synced sticky `[data-grid-summary-footer]` & per-column aggregation picker in `Grid.tsx`, and `In progress` / `Unassigned` chips in `QuickFilterBar`.
>   - **Live Report View Direct Exports, Search & Sorting**: Added `report.exportCsv`, `report.exportXlsx` (`reportExport.ts`), and `report.exportPdf` (`reportTable.ts`), plus header export controls, `[data-report-search]`, and `[data-report-sort-col]` sorting in `ReportView.tsx`.
>   - **Mood Board V9 — Palette Exchange, Copy Specs & Card Lock**: Added `MoodboardPaletteFileSchema` (`moodboardPalette.ts`), `moodboard.importPalette`, **Palette ↗** / **Palette ↙**, **Copy specs** Markdown + CSS custom properties export, and card lock toggle (`🔒`/`🔓`) in `MoodboardView.tsx`.
>   - **Gantt Chain Spotlight, Empty-Space Add Milestone & Keyboard Resize**: Added `"both"` (drivers + successors) trace direction across `emphasis.ts`, `view.trace`, `barMenu.ts`, `Toolbar`, and `MenuBar`, timeline right-click **Add milestone on <date>** in `Gantt.tsx`, and bare `=`/`+`/`-` resize in `ScheduleView.tsx`.
>   - **Milestone Map Magnetic Y-Snap & Zoom + Saved Views Update**: Added `snapMarkerFraction` (`milestoneMap.ts`), `Snap` toggle + `<line data-map-snap-guide>` + zoom controls in `MilestoneMapView.tsx`, and `updateView` / `view.update` + **Update** button in `ViewsPanel.tsx` + zoom in `savedViewWords()`.

> - [x] **0.9.13 Release — Live Mood Board Sync, Studio V4 Polish, Output Designer Direct Editing & Server Parity (`main`)**:
>   - **Live Multi-User Mood Board Sync**: Syncs Mood Board cards, frames, swatches, connectors, and canvas styling over wire `1.4.0` (`MOODBOARD_SYNC_RESOURCE_ID = "__moodboard__"`), with debounced drag emission, teardown flush, and late-joiner snapshot hydration (`src/sync/moodboardSync.test.ts`, `src/sync/liveServerParity.test.ts`).
>   - **Mood Board V2/V3/V4 Studio Polish (`MoodboardView`)**: Added sticky notes (`sticky`), card connectors with inline editor bar (`moodboard.updateConnector`), marquee multi-select, Align/Distribute toolbar, magnetic drag snap alignment guides (`computeMoodboardSnapGuides`), card position/size locking (`pinned`), image fit toggle (`cover`/`contain`), multi-page PDF picker & PNG/SVG/PDF/PPTX exports, and pinch/wheel gallery Lightbox.
>   - **Output Designer Direct Manipulation (`OutputPreview`)**: Added `+ Text` and `+ Callout` annotation creation with auto-duplication of locked templates, inline annotation text/size/color editor bar, double-click editing, keyboard arrow nudge (`2mm`/`10mm`) & `Delete` removal, plus Title/Legend top/bottom dock controls.
>   - **Collaboration Parity & Interchange Hardening**: Verified live two-peer Dynamic Views (`4.7`, `4.12`), Published Read-Only Links (`4.13`), SQLite sheet history pagination (`4.5`) against `Amalgative Server` (`0.2.7`), non-8h XER/Schedule XML interchange tests, Suite Interop (`moodboard` target + Desktop URI), and 9-locale interior UI copy parity.

> - [x] **0.9.5 Release & Roadmap Catch-up (on `main`)**:
>   - **Formatting & Styles Studio + Conditional Formatting Programming (`RulesPanel`, `FormatStyleEditor`)**: 4-tab studio (`Item style`, `Styles`, `Rules`, `Look`), named style presets (`namedStyle.ts`), quick recipes (`formattingRecipes.ts`), 10 time-relative/comparison operators (`greaterOrEqual`, `lessOrEqual`, `isBefore`, `isAfter`, `isToday`, `isInPast`, `isInFuture`, `isInNextDays`, `isInLastDays`, `isThisWeek`), inline rule swatches & drag-to-reorder, Toolbar Quick-Format (`B`, `I`, swatches, presets, Clear, `Frozen: N col(s)`), Gantt right-click `Edit bar style & formatting…`, and top-level `Format` menu.
>   - **Output Feeds, QR Codes & Scheduled Packs**: Subscribable `webcal://`/`.ics` calendar feeds (`calendarFeed.ts`, `schedule.publishCalendarFeed`), vector ISO 18004 QR annotations (`qrEncode.ts`, `output.addQrAnnotation`), recurring Report Pack schedules (`packSchedule.ts`, `pack.setSchedule`, `pack.runDue`), and `DuePackBanner`.
>   - **All 23 Rail Panels Shipped**: `DocumentsPanel.tsx` (`stage: "shipped"` — drag-and-drop file/URL row linking & days-of-cover status), plus `schedule.ts` functions (`TODAY()`, `DAYS()`, `IFERROR()`, `COALESCE()`, `LEFT()`, `RIGHT()`, `MID()`, `TRIM()`) with `FormulaAutocomplete`, column freeze header UI, expanded Global Search (`map`, `document`, `room`), multi-sheet **Capacity heatmap** (`ResourceLoadPane`), and **Portfolio rollup** card (`ReportsPanel`).
> - [x] **0.9.x Roadmap Continuation (on `main`)**:
>   - **Rail Panel UI Alignment Polish (`tokens.css`)**: Shared `.rail-panel-body`, `.rail-card`, `.rail-card-head`, `.rail-field`, `.rail-row`, `.rail-input`, `.rail-btn`, `.rail-btn-primary` classes applied consistently across rail panels (`Views`, `Baselines`, `Quality`, `Comments`, `Backups`, `Dashboards`, `Reports`, `Automation`, `Resources`, `Scenarios`, `History`, `Lookahead`, `Recovery`, `Cost`, `Notifications`, `Permissions`).
>   - **Cross-Sheet CPM Authoring & Project-Level Sync (`§1.1`–`§1.2`, D20)**: Sheet/Task/Type/Lag cross-sheet predecessor picker, removal & sheet jump chips, and Cross-sheet successors in `RowDetailPanel`, plus `project.syncConventions` and `project.takeBaseline`.
>   - **Layered Vector & Editable Slide Deck Export (`§12.11`)**: Contiguous named layer `<g inkscape:groupmode="layer" data-layer="…">` export in `pageToSvg(..., { layered: true })` / `OutputPreview` / `MilestoneMapView`, semantic shape names & multi-script fonts in `pptx.ts`, and `map.exportPptx`.
>   - **Amalgative Server `v0.2.5` Parity, TCP/WS Integration, Webhooks & Digest (`§4.3`, `§12.4`, `§13.5`)**: Optional additive `capabilities.cloud` in `ServerInfo`, clean `@handle` / `@email@domain` token formatting (`formatMentionToken`, `roomMentionTokens`) with composer chips, real TCP HTTP + RFC 6455 WS loopback integration suite (`serverIntegration.test.ts`) + live sibling server smoke check, `pack.setSchedule` / `pack.runDue` `deliveryMode: "webhook"` (`deliverPackWebhook`), and **Digest & Quiet Hours** summary & copy in `NotificationsPanel`.
>   - **Multi-Currency Costing Depth (`§8.7`) & Mutation Cleanup**: `currencyExposureSummary` and **Currency exposure** card in `CostPanel`, `baseCurrency` formatting in `dashboard.ts` & S-curve ticks (`sCurveConfig`), and closed actionable `dashboardPage.ts:286` (`occ: 1`) survivor in `MUTATION_SURVIVORS.json` (`39 -> 38` open).
>   - **Release & Scale Hardening, Cross-Sheet Reporting, Multi-Sheet XLSX & Layered SVG ZIP**: Pushed pending branches and refreshed `rust-std@1.100.1` third-party notices; optimized `buildBoard` (`layout.ts`) and `proposeLevelling` (`levelling.ts`) for 1.5k–5k row schedules (`scalePerf.test.ts`); added sibling sheet `Sheet![Col]` autocomplete (`FormulaAutocomplete.tsx`, `Grid.tsx`) and `allProjectSheets` multi-sheet dashboard evaluation (`dashboard.ts`); added `output.exportSvgZip` & **Layered SVG ZIP** in `OutputPreview.tsx`, updated PDF font-subsetting notes (`pdf.ts`), and added multi-sheet `exportProjectXlsx` / `importProjectXlsx` (`file.exportXlsx` `allSheets`, `file.importProjectXlsx`, `MenuBar.tsx`); added `summarizeCloudCapabilities` (`PermissionsRoomSection.tsx`) and one-click cell **Restore** (`HistoryPanel.tsx`); aligned `tools/coverage-remainder.mjs` to call `generateMutants` directly and `tools/bundle-audit.mjs` to match marks on word boundaries.
> - [x] **0.9.6 Feature Release (on `main`, published `v0.9.6`)**:
>   - **Board View Overhaul (`BoardView.tsx`, `board/layout.ts`, `boardViewStore.ts`)**: One-click **Create Status Board** CTA when no lane column is active, `+ Add lane`, inline lane rename & colour picker, collapsible lanes and swimlanes, live drag-drop zone highlights across lanes/swimlanes without altering row dates, file drag-drop onto cards, cover image previews + shared `ImageLightbox`, `% Complete` progress bar, due/overdue/critical indicators, assignee initial pills, attachment/comment count badges, quick inline title rename, and Search / Sort / Density / Covers toolbar controls.
>   - **Row File Attachments (`§13.2` — `attachment.ts`, `RowDetailPanel.tsx`, `GridRow.tsx`, `Grid.tsx`)**: Up to 10 MiB inline `RowAttachmentSchema` + optional `BlobRefSchema` per row, `attachmentCount` columns resolved in `sheetBackedReader`, undoable attach/remove/rename store & conductor actions (`row.attachFile`, `row.listAttachments`, `row.removeAttachment`), Row Detail `<RowAttachments />` card (drag-drop, Save, Rename, Remove, lightbox), Grid gutter paperclip badge, and Grid/Board/Calendar/Gantt file drop support.
>   - **Gantt & Calendar Task Images (`ganttMediaStore.ts`, `GanttMediaControl.tsx`, `Gantt.tsx`, `CalendarView.tsx`)**: Toolbar `Images` toggle + `S`/`M`/`L` badge scale + `+ Image…` button on Gantt, interactive thumbnail drag-to-move / corner-drag-to-resize / lightbox preview (`media.updatePlacement`), canvas & bar right-click `Attach image…`, and Calendar Month/Week/Agenda thumbnails with `Images` toggle and file drag-drop onto tasks/days.
>   - **Grid Daily Ergonomics (`GridRow.tsx`, `contactBadge.ts`, `ColumnDialog.tsx`)**: Colourful initials pills on `contact` & `resourceAssignment` cells, `↗` quick-open detail trigger on selected primary cells, and 1-click **Status**, **Priority**, **Flag**, and **Owner** column presets in `ColumnDialog`.
>   - **Cloud Blob Offload & Multi-Device Sync Polish (`blobOffload.ts`, `NotificationsPanel.tsx`, `StatusBar.tsx`)**: Additive `capabilities.cloud.blobOffload` parser and `/blobs` uploader for Amalgative Cloud v0.2.5+, `All` / `Unread` / `Mentions` filter pills in `NotificationsPanel`, email-style remote `@mention` test coverage, and clickable `Live` / `Share & Sync` status controls opening the Permissions panel.
> - [x] **0.9.x Post-`0.9.6` Continuation (on `main`)**:
>   - **Live Cloud Blob Offload Wiring (`workspaceCollabActions.ts`, `mapReportPackActions.ts`, `collabStore.ts`, `CalendarView.tsx`)**: Automatic `/blobs` offload inside `row.attachFile` when connected to a `blobOffload`-capable server (with graceful inline fallback) and non-image Calendar file drops routed through `row.attachFile`.
>   - **`6k+` Large-Schedule Board & Incremental Levelling Optimization (`levelling.ts`, `schedule.ts`, `BoardView.tsx`, `scalePerf.test.ts`)**: `useMemo`-indexed Board comment/resource lookups and connected-component incremental rescheduling with `minProjectFinish` for deterministic sub-second `proposeLevelling(6700)` + `buildBoard(6000)`.
>   - **Printed Gantt Task Image Parity (`template.ts`, `mediaBadges.ts`, `plot.ts`, `OutputSettings.tsx`, `plotMedia.test.ts`)**: `showMedia` toggle, `mediaScale` preset (`0.75`/`1`/`1.4`), `offsetScale` proportional print scaling for custom `ganttOffsetX`/`ganttOffsetY`/`ganttHeight`, and verified `attachmentCount` print table output.
>   - **Multi-Client Loopback E2E, Docs Sync & Survivor Closure (`serverIntegration.test.ts`, `png.test.ts`, `MUTATION_SURVIVORS.json`)**: Two-client concurrent disjoint convergence, same-cell LWW conflict + remote `@mention` notification test, closed `src/output/png.ts` `:47` & `:69` survivors (`38 -> 36` open), and synced `amalgative-support-seqdocs-current` + `amalgative.com` docs for `0.9.6`.
> - [x] **0.9.7 Feature & Polish Release (on `main`)**:
>   - **Board, Calendar & Gantt Delete Key (`deleteSelectedItem.ts`, `BoardView.tsx`, `CalendarView.tsx`, `Gantt.tsx`, `ScheduleView.tsx`)**: Pressing `Delete` or `Backspace` on a selected Board card, Calendar bar, or Gantt bar dispatches `row.delete` with a transient Undo notice while keeping Grid cell-clear semantics intact and blocking editable inputs/toolbar buttons.
>   - **Installable Web App (`manifest.webmanifest`, `icon-192.png`, `icon.png`, `pwaInstall.ts`, `StartScreen.tsx`)**: Progressive Web App installability (`display: "standalone"`, `.amsq` `file_handlers`, `<meta name="theme-color">`, `apple-touch-icon`, `beforeinstallprompt` + `launchQueue` web-only handler, and Start Screen **Install app** button), plus `web-deploy.yml` verification and `pwaManifest.test.ts`.
>   - **Row Attachment Wire Sync Layer & Server `1.5.0` Handoff (`attachmentSync.ts`, `reconciliation/server-attachment-op.md`)**: Pure `WireAttachmentSchema` / `AttachmentOpSchema` (`attachment.add`, `attachment.remove`, `attachment.rename`) with a 256 KiB inline ceiling and `blobRef` offload normalization while keeping `wire.ts` at `"1.4.0"`.
>   - **Visual & Accessibility Audit Across Dark & Light Themes (`SheetTabs.tsx`, `BoardView.tsx`, `CalendarView.tsx`)**: Playwright + `axe-core` audit across Dark and Light themes fixing `SheetTabs` `role="tablist"` / `role="tab"` structure, Board card `role="group"` + WIP badge accessible names, and Calendar mousedown focus preservation.
> - [x] **0.9.x Interactive Canvas, Dashboard & Non-Date Board Track (on `main`)**:
>   - **Non-Date Kanban Board, Checklists, Quick Card Composer & Tags (`BoardView.tsx`, `checklist.ts`, `factory.ts`, `ColumnDialog.tsx`)**: Added optional `hideDates` Board mode (`Dates: On/Off` toggle) plus `project.addKanbanSheet` unscheduled board sheets, per-row inline Checklists in **Row Detail** and Board cards (`row.checklist.*`), `+ New card` quick composer modal, and multi-select **Tags** column preset with colourful card pills.
>   - **Dashboard Easy Setup, Live Visual Builder & Cross-Filtering (`DashboardView.tsx`, `DashboardsPanel.tsx`, `dashboard.ts`, `engine/dashboard.ts`)**: Added 1-click **Executive Summary**, **Schedule Health & Resources**, **Board & Tracker Overview**, and **Cost & Change Control** starters, in-view visual **Edit layout** toolbar (`+ Add widget` gallery, drag/keyboard reorder, `1×–4×` resize, inline `⚙ Configure` editor), and clickable chart cross-filtering with **Show matching rows in Grid**.
>   - **Interactive Network View & Milestone Map Parity (`NetworkView.tsx`, `networkLayout.ts`, `networkCanvas.ts`, `networkActions.ts`, `MilestoneMapView.tsx`)**: Added `schedule` / `flow` / `hierarchy` / `hybrid` connection modes, free card drag-and-drop with `Snap 20px`, curved vs. 90° elbow routing, `PDM` / `WBS Tree` / `Status` auto-arrange presets, box multi-select **Align** & **Distribute**, port-to-port link/connector drawing, clickable Connector Popover, `Delete`/`Backspace` connector/card removal, clickable mini-map, and straight/elbow routing + lane alignment in **Milestone Map**.
>   - **Live Row Attachment Sync Bridge (`attachmentBridge.ts`)**: Added `serverSupportsAttachmentSync` (`capabilities.cloud.attachmentSync` or server schema `>= 1.5.0`) and offline coalescing `AttachmentOutbox` bridging local attachment diffs and remote ops cleanly while keeping `WIRE_SCHEMA_VERSION` at `"1.4.0"`.
> - [x] **0.9.x Master Portfolio, Workflow Polish & Suite Interop Track (on `main`)**:
>   - **Extended Live Sync Bridge (`canvasSync.ts`, `extendedSyncBridge.ts`, `collabStore.ts`)**: Unified coalescing sync bridge for attachments, per-row checklists (`checklist.set`), and network layout (`network.patch` + per-node colors) gated on `1.5.0` capability detection while keeping `WIRE_SCHEMA_VERSION` at `"1.4.0"`.
>   - **All-Sheet Dashboards & Master Network (`dashboard.ts`, `DashboardView.tsx`, `networkLayout.ts`, `NetworkView.tsx`)**: Added direct `allProjectSheets` metric/chart evaluation and UI picker option, multi-sheet **All sheets** Network bands with cross-sheet predecessor links, **Status lanes** toggle, and per-card colors (`network.setNodeColor`).
>   - **Daily Workflow Ergonomics (`checklist.ts`, `editScheduleActions.ts`, `BoardView.tsx`, `CalendarView.tsx`)**: Added reusable checklist templates (`row.checklist.applyTemplate`) in **Row Detail**, Board clickable tag filtering + `Shift+Click` bulk action bar (**Move to lane**, **Add tag**, **Delete selected**), and Calendar month `+` quick-add buttons.
>   - **Amalgative Redline & Draft Integrations (`suiteInterop.ts`, `interopActions.ts`, `DocumentsPanel.tsx`, `RowDetailPanel.tsx`)**: Added Redline JSON/CSV markups import (`interop.importRedlineMarkups`), Redline takeoff import (`interop.importRedlineTakeoff`), Draft `.amdpub` publish list round-trip (`interop.importDraftPublishList`, `interop.exportDraftPublishList`), and contextual **Open in Redline** / **Open in Draft** links.
>   - **Design-Phase Presets, Upgraded New Project Chooser & macOS CI Hardening (`projectPresets.ts`, `TemplateDialogs.tsx`, `StartScreen.tsx`, `macos.yml`)**: Added 6 AEC / workflow presets across Schedule, Board, Network, Checklist (`30% SD`, `60% DD`, `90% CD`, `100% IFC`), and Dashboard (`Design Phase Gate`), multi-sheet creation via `project.newFromPreset` + non-toggling view openers (`viewSurfaces.ts`), revamped category-filtered **New project or schedule** chooser with Quick Start cards, and pinned `macos.yml` to `macos-14` (`arm64`) to eliminate runner acquisition timeouts.

> ## ▶ NEXT RELEASE — `0.6.4 B` checklist (Luke, 2026-10-02)
>
> *"update the roadmap to include all of those for the next release then check them off as they
> are done."* Ticked only when the work is on `main` with its test or probe — the commit is named.
>
> **Already on `main`**
> - [x] The update feeds are served `no-cache`, and `publish.mjs` refuses before the first upload — `ed0fdd8`, `d5e06ef`
> - [x] The icon is the "AS" monogram at every size, favicon too; Linux window icon is the 256 px mark — `8c6de66`
> - [x] A blue "Update to X" button on the start screen, "Downloading X… 40%" while it downloads — `8b6fbc7`, `c2933b5`
> - [x] Sequence checks for updates by itself (Redline's schedule, switch in Settings) — `426d78b`
>
> **Done for 0.6.4** (ticked once on `main` with its test or probe)
> - [x] **Licence §8** now says Sequence checks for updates automatically, in Redline's words — `amalgative-support@63c0890` + `273338f`; testers re-accept
> - [x] **No internal references in user-facing text** — action descriptions, hints, messages and the command register; section numbers in dev builds only; a guard keeps them out — `80bb104`, `68c977b`
> - [x] **A finished task's total and free float are blank**, as in Primavera P6 — `c614129`
> - [x] **The AppImage's download name carries no version** (upload key only; the updater was proved to accept the renamed file) — `9b1ce51`
> - [x] **5.11 Presentation mode** for the Milestone Map — spec clause, Present / View menu / palette, Esc leaves, probe — `4014110`. (Re-capture the amalgative.com hero with it after release.)
> - [x] **3.9 Look-ahead** — constraint flags from the schedule's own data and an XLSX export — `06dfa39`
> - [x] **6.12 Windows analysis** — how the finish moved, baseline to baseline — `0ff2787`
> - [x] Housekeeping: `RELEASE_RUNBOOK_0.6.2.md` deleted and the notices census made platform-neutral — `a48e187`; tree walkers skip agent worktrees
> - [x] `publish.mjs`: the loss guard fails closed on any non-404, and two artefacts may not claim one update key — `1156b77`
> - [x] `deploy-web.mjs`: the prune spares every file the build names (it deleted the live stylesheet after the 0.6.3 web deploy), and the disabled workflow uses the same command
> - [x] The 0.6.3 web build re-deployed 2026-10-02 and the stylesheet restored — all 11 assets served, checked from a fresh browser (entry now `index-DgUUpWxX.js`, built 2026-10-02)
>
> **Added scope before the cut** (Luke, 2026-10-02: "more scope first" — all eight chosen)
> - [x] **Keyboard menu navigation** (row 3.5.1) — F10 / bare Alt / Alt+letter, arrows, submenus, Enter, Esc one level at a time, roving tabindex and ARIA; a user binding on F10 wins — `f912ed8`
> - [x] **Contact and symbol pickers** (row 2.2) — one keyboard picker for dropdown, symbol, contact and resource cells; §2.1's six symbol sets; contacts from you, permissions, pool people and names already used — `b66ceca` (plus first day of the week in the Calendar view, `269c934`)
> - [x] **Cost dashboard widgets** (row 6.3) — a Cost tile and a CPI/SPI tile with the EAC formula named, one shared earned-value reader with the S-curve; costing off says how to turn it on — `a922252`
> - [x] **History retention window** (row 4.5) — a workspace setting under Advanced ▸ Data, off by default; the file is never pruned; panel and CSV say what was dropped — `3c554e5`
> - [x] **Unused settings** (row 6.20) — measured: 1 of 46 read by nothing (`grid.firstDayOfWeek`), now wired to the Gantt header; a gate fails any setting without a reader — `601d769`
> - [x] **Large-schedule performance** — at 10,000 rows: first render 35 s → 2.5 s, duration edit 17 s → 0.6 s, XLSX export 36 s → 0.17 s; the Gantt canvas is viewport-sized (it was blank past the browser limit); outputs hashed identical; work budgets pinned — `4eedb91`
> - [x] **Drive-the-app sweep** — 160 menu items, 21 panels, 11 exports (4 re-imported) driven; 9 tester-visible defects fixed, each red before its fix; re-runnable probes in `tools/probes/sweep-*` — `e25e357`
> - [x] **Mutation sweep** over 0.6.4's new code — 108 survivors: 47 killed by new tests, 14 equivalent, 11 unreachable, 36 open with reasons (mostly the notices script and live deploy paths, which no test can run) — `845b81f`

> **From the sweep, ruled 2026-10-03**
> - [x] **Mark complete** (and Mark not started) — Schedule menu, right-click and palette; actuals as of the data date (today if none), never after it; summaries finish through their leaves; one undo step — `df5b06e`
> - [x] **Grey no-op items** — Clear filters/sort/grouping, Expand all and Collapse to level N grey with the reason when they would change nothing; invoked anyway they say so — `cd4e47c`
> - [x] **Baseline picker** — a dialog listing baselines newest first (date, author, primary/comparing tags); greyed "Take a baseline first" with none — `cd4e47c`
> - [x] **Engine fix found by the Mark-complete work** — a successor of a calendar-day task ending on a non-working day started a day late (phantom float upstream); baselines: one entry added, none changed — `97b2feb`
> - [x] **Notices rule testable** — `tools/noticesRules.mjs`, tested; the four open mutants on the rule closed (record: 42 → 38 open)

> **Look-ahead, fleshed out** (Luke, 2026-10-03: "seems a bit rough … more options for number of weeks … view the look ahead in gantt, or cal")
> - [x] Window presets 1, 2, 3, 4, 6, 8, 12 weeks, plus a labelled custom length — `da72a49`
> - [x] **Look-ahead mode in the main Gantt and Calendar** — only the look-ahead rows, timescale fitted to the window, data date marked, a banner with Exit — `da72a49`
> - [x] Click a look-ahead row → selected in the grid and Gantt — `da72a49`
> - [x] **PDF export** (wall print, with bars) beside the spreadsheet — `da72a49`
> - [x] Settings remembered with the schedule (saved in the file) — `da72a49`
> - [x] Move the window — start from the data date, today or next Monday; step a week forward or back — `da72a49`

> **Look-ahead rough edges** (Luke, 2026-10-03: fix all four before the cut)
> - [x] Group headings for a plain text grouping column in the main view — `c2d8d84`
> - [x] The data-date line visible in its own style in the Gantt (not under the progress line) — `c2d8d84`
> - [x] Any path that replaces the schedule exits look-ahead mode and clears the panel's export message — `c2d8d84`
> - [x] The printed "Data date" label no longer overlaps the month label — `c2d8d84`

> **Gantt and grid handling** (Luke, 2026-10-03)
> - [x] Ctrl+scroll zooms the timescale smoothly around the cursor (tiers switch day → week → month → quarter → year); Shift+scroll pans — `7cb127c`
> - [x] Dragging a bar sets "start no earlier than" with no browser popup — an Undo notice instead; dragging earlier than its logic allows stops at the limit and says why — `7cb127c`
> - [x] Live preview while dragging (move or duration): the bar and everything it drives move as ghosts; Esc cancels; one undo step — `7cb127c`
> - [x] Columns: header right-click Insert left/right, Hide, Show hidden; a "+" after the last column; an Insert column toolbar button — `aba09eb`

> **Next batch** (Luke, 2026-10-03 — all eight chosen)
> - [x] Dragging a started task moves its actual start; a finished one moves both actuals (never into the future) — `7c1ceb8`
> - [x] Right-click on a Gantt bar (Mark complete, Link, Unlink, Constraint, Note, Details) + Alt+←/→ nudges — `13c5e8b` — nudge is Alt+Shift+←/→ (Alt+← pans/collapses)
> - [x] Critical path tools — highlight toggle, "Show only critical", trace a task's drivers — `dbe7fa5`
> - [x] Templates for File ▸ New + "Save as template…" — `38d81b5`
> - [x] **File chooser opens a typed name or path** (from Draft; Enter once; relative paths from the folder on screen) — `6abbd10`
> - [x] A skippable first-run welcome tour, reopenable from Help — `c9cdd1d`
> - [x] Engine: the backward pass honours calendar-day lag and uses the same link calendar as the forward pass — `3463e7a` (one saved result moved, justified: calendar-exceptions/A, float −1 → 0)
> - [x] Resource histogram — per-resource load over time, over-allocation in red — `08ad9ee` — pane under the Gantt, aligned to its dates, plus a heatmap widget; fixed levelling counting weekends
> - [x] Perf leftovers — baseline dates parsed once; the grid row memoised — `15e8f5b` — edit-to-repaint at 10k rows ~285 → ~200 ms in production
> - [x] **Calendar-day lags** can be typed (`12FS+3ed`) and imported/exported (MS Project; P6 approximated with a note); their starts land on a working day — `0ae82db`
> - [x] **Windows in the file dialog** — home folder in the sidebar, and save / New Folder / New File / rename build Windows paths correctly (from Draft f4c9f4cf / d19e25b0) — `03af1f2`, `4ec79c1`
> - [x] Final drive-the-app sweep — 28 probes green, menus/panels/exports sweeps extended (263 menu items), 8 defects fixed (Insert column after opening a file, wall-print page caption, clipped day labels, cut month label, light-theme warning contrast, silent Today, toolbar overflow at 1024 px, a lingering link-pick notice) — `ab8fdbc`

> **The rail, reorganised** (Luke, 2026-10-03: "re organize the panels so they flow better, like settings at the bottom … all of the icons could use some work")
> - [x] Grouped by workflow — Plan · Track · Resources & cost · Output · Team, with separators; Backups and Settings pinned at the bottom — `b8bd90f`
> - [x] New icons for every panel, hand-drawn in the family's style (24×24 outlines, one size and weight); a custom order is kept, Reset gives the new one — `b8bd90f`

> **Sweep polish** (Luke, 2026-10-06)
> - [x] Greyed toolbar buttons give the menu's reason; bar-menu styling rows tidied; Today greys when the timeline doesn't reach today; a lone wall-print sheet has no "1 of 1" — `f116580`

> **Batch of 2026-10-06** (Luke — all eight chosen)
> - [x] Find and replace (Ctrl+H) — match case / whole word / column scope; Replace all is one undo step
> - [x] Move several bars at once — multi-select (Ctrl/Shift-click, rubber band) and drag/nudge together
> - [x] Zoom to fit / zoom to selection (and double-click a summary bar)
> - [x] Copy the Gantt as an image; PNG export at a chosen size
> - [x] Order keys compacted (they grew ~1 char per 5 rows); older files still open — 10k rows: 13.3 MB → 3.4 MB, longest key 2,000 → 5 chars
> - [x] Perf: the engine's calendar window, the Gantt label pass, row-format resolution — calendar compile 24.8 → 4.1 ms, label edges 8.3 → 0.9 ms/frame, row model 18.2 → 2.9 ms (10k rows); outputs byte-identical
> - [x] Accessibility pass — keyboard-only and screen-reader walk of every panel and dialog
> - [x] Mutation sweep over everything added since the 0.6.4 sweep — 1,048 mutants over 115 modules; 166 survivors closed by tests, 43 equivalent, 2 left open (recorded)

> **Batch of 2026-10-07** (Luke — all eight chosen)
> - [x] Link selected tasks — chain the selection finish-to-start in row order; Unlink selected; one undo step — Ctrl+L / Ctrl+Shift+U (Cmd on Mac)
> - [x] Duplicate rows — a summary comes with its children; links inside the copy kept, outside dropped
> - [x] Split a task — pause and resume (an interruption); the bar shows the gap; drag the gap
> - [x] Copy formatting — a format painter for rows and cells
> - [x] Last batch's loose ends — right-click Copy as image; selection box scrolls at the edge; summary label after zoom-to-fit; load-proof timing test; sticky toolbar tooltip
> - [x] Perf: the Gantt's first frame after a change (every row's formatting, ~14 ms at 10k rows)
> - [x] Accessibility fixes at the source — licence overlay name, Help dialogs and the file chooser keep Tab inside; synced here
> - [x] Close the 2 open mutants — levelling after a 30-day shutdown (closed by a test); the baseline picker's sort is now total, newest first on a tie (equivalent by construction)

> **0.6.4 is the open-source release** (Luke, 2026-10-10: "Make 0.6.4 the open one" — all three apps go open source; a clean public snapshot, not the history; the cut below is HELD until this is done)
> - [x] The two pins over files naming the owner — the icon SVG/favicon here; the chooser helper's example at source in Draft, then re-sync — icon `913aabc` (pixels identical), chooser re-synced to Draft a26f8af4
> - [x] No start-up screen — the shared licence module gets a mode with no agreement and no expiry; Help ▸ About and Acknowledgements show the licence and notices ("Nothing at all") — built: amalgative-support `licence/open-source-mode` fa87a83, Sequence branch 8e10a3b (held until the hub push) — merged (`df19bc04`)
> - [x] Help ▸ Open an Issue on GitHub… beside the two email items ("Both, email stays first", Luke 2026-10-10) — in the shared module; says plainly the issue is public and needs an account — built with the open mode — merged
> - [x] The batched hub push — the open mode + GitHub item, the family's 30-name list in site/check.mjs with the site's pages passing it, Help's Esc only when on top; then Draft and Redline re-sync and widen their lists, and Sequence merges its side — amalgative-support main `b119fda`; Draft and Redline re-sync and widen their lists on Luke's go in their own sessions
> - [x] Sequence's user docs for the open release — Installing (no agreement, no expiry), Licence, About, reporting on GitHub; the docs branch passes the 30-name list — written on `docs/sequence-0.6.4` (4304870, not pushed)
> - [ ] amalgative.com legal pages (Luke, 2026-10-13: "Replace it with the licence") — legal/amalgative-sequence-beta-2026-08/ shows the Apache-2.0 text (no archive of the old agreement, no separate licence page); download page: open source, nothing to accept; legal index: "Open source"; legal/amalgative-manage-beta-2026-08/ REDIRECTS to it. Built by Redline mac 4 on the website's local branch; generated and deployed WITH 0.6.4 on Luke's word — ⛔ blocks 0.6.4
> - [x] One spelling family-wide: **License** (Luke, 2026-10-13) — Sequence's menu, Settings, user-facing text and user docs change to "License"; the shared dialogs already say it — Sequence `1621a91c`, docs branch `eac3a1b`
> - [x] The apps' bundle audits use word boundaries (`\b...\b`) for English-word marks (`tools/bundle-audit.mjs`), matching `site/check.mjs` and `tools/trademarkSource.mjs`.
> - [x] The owner's name out of code, tests and published documents, at source ("At source"); internal session documents are not published — ~240 files, quotes paraphrased with dates, a guard (`tools/ownerNameSource.mjs`); 25 lines remain in vendored/pinned files and gate.yml, fixed at their sources
> - [x] Other companies' product names replaced everywhere — the 18 watched marks out of published source, menus and docs (`50528fc`), with a source guard
> - [x] More names (P6, MSP, Excel, PowerPoint, Google Sheets/Docs…) replaced and watched ("Yes, and watch them") — the family's watch list widens together (Draft, Redline, support site); identifiers renamed with the old action ids kept as aliases ("Rename with aliases"); OS and browser names stay ("Keep") — `fdd9081`: family list 18 → 30 (sent to Draft and Redline; the site's MARKS in the batched hub push); Schedule XML actions renamed, old ids aliased; ledger unchanged
> - [x] Tests that fail in a bare folder on a Mac (mutation tooling ×9, zoomFit's ⇧⌘0) — found by the Redline Mac session — fixed (newer node's report format; plain folder without .git); npm test pins TAP
> - [x] The licence — **Apache-2.0** (Luke, 2026-10-10; public org github.com/amalgative): LICENSE (exact text), NOTICE, package.json + Cargo.toml, README trademark paragraph; Help ▸ Licence shows LICENSE — with the open mode — in source
> - [x] Beta leftovers tidied — publish.mjs runs the licence guard; expiry/agreement wording in published files describes the open release (`a36a3e83`)
> - [x] chooserDrift: the three Redline-pinned fileDialog*.ts files compare against Redline's LOCAL working tree — switch to `git show origin/main:…` (as fileDialogTyped does for Draft) once Redline's main carries Draft's fifteen (Redline Linux's point: the pin was reporting on its checkout, not on what Redline ships) — done early, with a dated in-flight allowance for land/draft-oss-comments until 2026-10-27
> - [x] Public-snapshot tool — tools/public-snapshot.mjs (one exclusion list with reasons; guards + leak scan on the copy; npm ci/test/build pass in a clone named Sequence; local-only dry-run first commit as Amalgative <support@amalgative.com>)
> - [x] Hosting account and server names OUT of the repo (Luke, 2026-10-13: "Move them out of the repo") — publish/deploy tools read them from environment or an untracked local config; tests use placeholders; the web-deploy workflow reads repository secrets/variables (workflow edit approved for this) — `f6221193`: tools/hostingConfig.mjs; DREAMHOST_* env vars or untracked tools/hosting.local.json (installed on this machine); a tracked-file leak check in the gate
> - [x] Private repo names → public names (Redline, Draft, Sequence, Server, GeoK); unreleased products (Build, Record) and the old editor/servers names generic (Luke, 2026-10-13: "Public names, unreleased ones generic") — 199 mentions in 70 files; the sibling-checkout resolver learns the new folder names — 199 → 5 (the 5 are workflow lines awaiting Luke); resolver finds public-clone folders; untracked sibling-repos.local.json maps this machine's Build checkout; SHARED_UI.md regenerated
> - [x] Leak-scan leftovers: e-mail examples on real domains (→ example.com), a host name in a comment; vendored owner mentions (licence module, updater, releasePlan) in the next hub/Redline pass; tools that read left-out documents (release-doc.mjs, coverage-remainder.mjs) say so cleanly in a public clone — closed 2026-10-20: the full public snapshot of main shows 0 hits in every class (e-mail, internal host, owner's name 0 excused); release-doc.mjs says plainly it needs the registry
> - [x] Tooling (`tools/coverage-remainder.mjs`): controls calibrated and passing against `mutation-sweep.mjs`'s `generateMutants`.
> - [x] The next batched hub pass (Luke: "prepare it", 2026-10-13) — the owner's name and quotes out of the licence module and updater; Draft's open record; the Acknowledgements long-licence layout; floating host calls; the gate.test.ts path. Redline fixes releasePlan.mjs:295, Draft its generate-icons body text — amalgative-support main `c1980ed`; Sequence re-synced (`212a22bd`); the only owner mention left in Sequence's public copy is Draft's generate-icons line
> - [x] The public repo — github.com/amalgative/Sequence (Luke, 2026-10-10); public commits authored "Amalgative <support@amalgative.com>" set per repository; builds and releases come FROM the public repo: repoint the ~24 files naming the private repo (release workflow, publish scripts, update links, package.json, tests) — ⚠ installed 0.6.3 copies look for updates at the old location, so the open release must still reach them there — repointed (`34f34697`): push advice guarded, README and hosting docs; installed 0.6.3 copies poll dl.amalgative.com, so they find 0.6.4 if it's published there with the SAME signing key; release.yml publishes only from amalgative/Sequence
> - [x] The owner's unattributed quotes paraphrased with their dates (Luke, 2026-10-18: "Sweep them") — 22 in 18 files; none in vendored code; the public snapshot reports READY
> - [x] ⛔ BEFORE 0.6.4: the cut and the gate compare against siblings' LAST-FETCHED refs and nothing fetches; inside the build box git fetch fails (no credentials — measured 2026-10-18). Add a fetch-the-siblings step (release refuses on a failed fetch; the gate warns) and run the cut on the host with only the cargo part in the box (Redline 4bbc14fa's shape) — done (`a63336dd`): tools/fetchSiblings.mjs; release refuses a failed fetch and refuses inside the box; the gate warns; host dry run fetched all five and passed
> - [ ] Release day — follow handoff/release-0.6.4-open.md (who/command/check/proof per step); open preconditions listed in its §1
> - Release-day rulings (Luke, 2026-10-18): "Prepare now, release when ready" — sessions do every session-side step now, Luke picks the day; the tag: disable the private release.yml, then tag privately (the Mac script unchanged) and tag the public repo; AppImage licences rehearsal: BOTH a local Ubuntu 22.04 container and one Actions run; installers: Windows + Linux on the public repo's Actions, macOS on the Mac (Luke's passphrase and Apple ID)
> - [x] Session-side prep done 2026-10-18: AppImage licences rehearsed in a local Ubuntu 22.04 container (`63f104e5` — WebKit helpers indexed, components from the archive, source links by each package's origin; all 107 Launchpad + 105 pool links return 200); the docs branch is current with support main; full gate green against freshly fetched siblings (6,093/6,093, 0 skipped); host dry run passes (0.6.3-beta → 0.6.4-beta)
> - [ ] Luke, ahead of the day: confirm Actions billing on the amalgative org; ~~disable the private release.yml~~ (not needed: release.yml is manual-only since 2026-10-20, Luke "Yes, on main"); set the 7 secrets on amalgative/Sequence (the EXISTING signing key — never setup-signing-key.sh); release date "I'll pick a date"
> - [x] release.yml manual-only — the v* tag trigger removed, Run workflow with a tag is the only way to build and publish; a test pins it (red-proved incl. a trigger hidden after a comment block); docs and the release checklist updated (P9 dropped; B1 = push the public tag, then Run workflow) — Luke 2026-10-20 "Yes, on main" (same change as Redline eff333bd) — main `1ed21825`
> - [ ] 0.6.5 is built on branch `next/0.6.5`, so main stays exactly the checked 0.6.4 until the cut

> **0.6.6 batch** (Luke, 2026-10-20 — all four chosen; built on `next/0.6.6` from next/0.6.5, worktree /var/home/lrose/Dev/sequence-next-066; ships after 0.6.5)
> - [x] Work offline, sync later — a persisted outbox (survives restart/crash), sent = confirmed by pong, server-sized batches on reconnect, refusals listed with Copy (incl. edits to rows deleted meanwhile), Keep theirs / Keep mine when an offline edit replaced a colleague's newer value, Offline/Sending/All sent in the status bar, close warns (row 6.16) — on next/0.6.6 (`d2d88a73`…`30df86af`); no wire or Server change. Fixed on the way: a reconnect's full snapshot overwrote offline work on screen
> - [x] Share and discuss scenarios (Sequence side) — share a scenario to the room (sharer edits, others read-only: compare, ghost bars, look, comment, adopt), threads reuse comments (`scenario:<id>[:<row>]` keys), adopting records itself in the thread, offline via the outbox, full-sheet members only; wire 1.4.0, chunked parts ≤256 KiB; never saved in the file — on next/0.6.6 (`4d67ef99`, `d80d56e3`)
> - [x] The Server learns `scenario` — protocol/scenario-share `697e275` (stacked on protocol/resource-calendar), worktree /var/home/lrose/Dev/server-scenario-share; sheet schema 1.4.0, PROTOCOL_VERSION 1; write gate role → full member → not-sharer → too-large (448 KiB); op-log keeps one entry per scenario part; scenario threads need rows+columns ALL; optional verified identity plumbed through ws-host (no app sets it yet — cloud could, once its ticket identity is confirmed to equal Sequence's `sharedBy`). Server tests 845: 844 pass/0 fail/1 skipped beside next/0.6.6. Push with/after 0.6.6 on Sequence main
> - [x] ⚠ Server bug fixed (pre-existing, all sheet ops): a reconnect from before the trimmed op log got a delta silently missing ops — now a full snapshot; both log trims move coverage (`forgetThrough`), scenario dedupe holes proved safe — 0.6.5 Server branch `d8dd133`, merged into protocol/scenario-share (`eb26fdd`, `f9153e0`). Server tests: 0.6.5 branch 805 (804 pass/0 fail/1 skipped beside next/0.6.5); scenario branch 852 (851/0/1 beside next/0.6.6)
> - [x] Scenario-sharing loose ends — the flaky part-resend test (random row ids sometimes cut a scenario into 2 parts; fixed ids + a 200-set property test), gutter comment counts follow the shared scenario's threads, focus rescued and announced when a colleague unshares, a same-id clash refused up front with "Share as a copy" — on next/0.6.6 (`1d0e6411`)
> - [x] 0.6.6 accessibility walk — notices/status/banners are always-mounted live regions said once, focus handed on everywhere a control removes or disables itself, Board card names, hatch contrast, "All changes sent" contrast; probe a11y-066 115 checks, axe clean both themes — on next/0.6.6 (`cf32a052`)
> - [x] 0.6.6 performance pass — a colleague's 1,000 edits / a restored queue of 1,000 offline changes: ~100 s → 0.1 s (remote cells batched into one store update; cycle edge case falls back); offline 1,000-cell paste writes the outbox once (124 MB serialised → 1 write; browser 4.9 s → 0.2 s); levelling Apply 3.5 s → 0.14 s, ticks halved; scenario re-encode 13 → 2 ms; Board build ~10×; 0.6.5 numbers unchanged — on next/0.6.6 (`377f4f0e`…`f7305276`)
> - [x] Large-scale rendering & levelling perf: Board lanes virtualize via `@tanstack/react-virtual`, Mood Board cards use spatial viewport culling (`filterVisibleMoodboardCards`), and `levelling.ts` partitions connected components for incremental rescheduling (`post093Perf.test.ts` pins 5,000-card cull + sparse levelling budgets).
> - [x] Found by the perf pass, fixed: omitted levelling options now take their defaults (`withinFloatOnly` keeps the finish date); a colleague's same-id scenario is listed once in Compare (the duplicate React key) — `e4a10c18`. next/0.6.6 gate after these: 6,956/6,956, 0 skipped; snapshot ready
> - [x] 0.6.6 small fixes — any identity shares (sharedBy is the identity whole), a refused share is said, the Views summary names board/calendar — on next/0.6.6 (`c167131d`)
> - [x] Luke 2026-10-21: @mentions match the longest known identity ("Match known people"; fallback = old rule); the activity log converts room authors once so local identities with `#` show whole ("Fix it") — on next/0.6.6 (`67e2424e`, `56863de4`)
> - [ ] 0.6.6 mutation sweep — everything since the 0.6.5 sweep (096fbc67) — running
> - [x] Levelling you approve — a proposal reviewed task by task (Accept/Reject all, per move), ghost bars, live finish impact, apply is one undo step and refuses a stale proposal; over-capacity periods in words with Level this person / Level selected tasks; occurrences and constrained tasks never move; scenario-safe (row 6.2) — on next/0.6.6 (`efd2d4f2`)
> - [x] Board and calendar views — Calendar drag (move + finish edge) with the Gantt's semantics, keyboard equivalents (Alt+Shift+arrows, =/-), a person's own days off hatched, drop-on-day-off notice names the calendar, occurrences drag individually, person filter; Board swimlanes by person with keyboard card moves (rows 3.6/3.7) — on next/0.6.6 (`f96041ba`). Fixed on the way: a Calendar drop onto a day another span crossed did nothing
> - [x] Saved views keep the Board's lanes/swimlanes and the Calendar's person — Luke 2026-10-21 "Teach 0.6.5 now": 0.6.5 reads and preserves the optional schema-9 view fields (`39941a0f`, no new format number); 0.6.6 writes and restores them with safe fallbacks (`c5544dd6`). Left: the Views panel's summary line doesn't mention them
> - [x] 0.6.5 release prep (Luke 2026-10-20): user docs on support branch `docs/sequence-0.6.5` `0ff00cd` (local; 6 new registry entries as planned-with-evidence, flip to shipped on the day; 6 screenshots); release checklist `handoff/release-0.6.5.md` on next/0.6.5 (`20fe8f50`). Server for 0.6.5: "Merge is the release" (Luke 2026-10-20) — no packaged Server download. Notes: the CHANGELOG needs a hand fix at the merge (0.6.5 notes share 0.6.4's Unreleased section); re-rehearse the AppImage licences step (appimage-licences.mjs changed); a Server push starts its gate Action

> **0.6.5 batch** (Luke, 2026-10-18 — all eight areas chosen; built on `next/0.6.5`, worktree /var/home/lrose/Dev/sequence-next-065)
> - [x] Import/export depth — read task splits from Schedule XML imports; pauses through every export; "Why is this date?" explains pauses — on next/0.6.5
> - [x] Gantt & grid polish — selection box below the last row; Ctrl+Shift+D Duplicate; the selected column survives Undo of a column insert; Help-link failures shown on screen (the last is the hub's) — on next/0.6.5
> - [x] Recurring tasks — one row that expands into schedulable, trackable occurrences — on next/0.6.5 (`0eca582b`; wire 1.2.0, new `recurrence` op — the Server must learn it too). Follow-ups done (`71257e80`…`1f848ff1`): open ends + unlinked high float skip occurrences (Luke 2026-10-19: keep the high-float exclusion; other checks' totals unchanged), printed Gantt draws the marks, Duplicate/task templates keep the pattern (.amtask v2 only when a pattern is carried), CSV/XLSX/ICS report lines. Leftovers done (`e76e4c13` copies open folded, `99772e99` spec.md §4.1/§4.10/§4.12/§18.4 for 0.6.5)
> - [x] Resource calendars — each person's working days and leave; their tasks follow it — on next/0.6.5 (`7223f405`); file format schema 9 (Luke 2026-10-19: "Accept schema 9" — 0.6.5 files need 0.6.5+); collab op `resourceCalendar` (wire 1.1.0) — the Server repo learns it (Luke: "Build it from here", branch protocol/resource-calendar)
> - [x] Compare scenarios — what-if versions side by side (finish, critical path, cost), adopt one — on next/0.6.5 (`ad2abea2`).
> - [x] Edit inside a scenario — open a scenario and change its tasks directly (durations, dates, links, rows), then compare/adopt — on next/0.6.5 (`c79e6add`). Luke 2026-10-19: add it to 0.6.5; scenarios keep repeat patterns via an optional `recurrences` field in schema 9 (Luke: "Accept it"). Scenario edits stay local (never on the wire), automations wait, baselines can't be taken while one is open; returning is one Undo step
> - [x] Adopt brings across columns the scenario created, with their values; live columns untouched; partial Merge unchanged; the confirmation lists them (Luke 2026-10-19: "Bring new columns") — on next/0.6.5 (`6feb3205`)
> - [x] Live column sync — a `column` wire op (1.3.0): add/retype/formula/rules/values/move/delete reach peers; width, hidden and frozen stay each person's own; system columns can't be created/deleted remotely; deletes win over older adds; scenario edits stay local — on next/0.6.5 (`d975eb19`). Luke 2026-10-19: "Add a column op in 0.6.5". Known limit (spec §13.3): two people reordering different nearby columns at the same instant can see different orders until the next move (no stored order key without a file-schema change)
> - [ ] The Server learns `column` — same branch protocol/resource-calendar, `fe3e967` on 3800f62; sheet schema 1.3.0, PROTOCOL_VERSION stays 1. Writes need full membership; deleting a derived column refused; column-narrowed readers get only allowed columns, `formula` stripped, `after` rewritten to the nearest visible column (lead's fail-closed default — Luke can loosen). Server tests 794: 793 pass/0 fail/1 skipped beside next/0.6.5; vendorDrift (2) red beside Sequence main, as expected. Same push rule. `721d7b4`: cell writes to a deleted column are refused (`column-deleted`); a newer add lifts it. Server tests 799: 798 pass/0 fail/1 skipped beside next/0.6.5. Left to clients: re-roling a column
> - [ ] Server, later (pre-existing, not 0.6.5): cell writes to a DELETED ROW are still accepted and relayed (only the welcome holds them back) — refuse like `column-deleted`? Also `sheetHost.test.ts` `Client.expectSilence` leaves a waiter that eats the next frame if called mid-test (reported twice)
> - [x] Task templates — save a group of linked tasks and drop it into any schedule — on next/0.6.5 (`bf607873`)
> - [x] Contributor experience — CONTRIBUTING, issue/PR templates, architecture overview, friendly `npm ci && npm test` on Mac/Windows — on next/0.6.5
> - [x] AppImage multilib — on Fedora-family hosts read the 64-bit copy first (arch and path in INDEX.tsv) — on next/0.6.5
> - [x] Performance pass — re-measure the 10k-row schedule, take the next hot spots — on next/0.6.5 (`bca09a1e`, `af92ec51`): Undo/Redo/leaving a scenario reuse recent schedules (~4–5× faster), ghost bars cached, Compare builds inputs once and windows long lists (4-version open 2.9s → 0.5s in dev), recurring reads in one pass, ICS export 570 → 91 ms at 11.7k rows. Engine baseline unchanged. Fixed on the way: Total cost kept the old rate after a rate change
> - [x] Accessibility re-walk — everything new since the last walk — on next/0.6.5 (`57291f1b`): focus returns after controls remove themselves (`focusRescue.ts`), dialog errors/notes are live regions, the timeline speaks repeats and scenario ghost bars, days off not by colour alone, banner contrast 4.34→~4.6:1, result panel named/reachable, global prefers-reduced-motion. Probe a11y-065: 95 checks, axe clean both themes
> - [x] resource-calendars probe's beforeunload — the PROBE, not the app (`a7a92b1a`): importing actions.ts after a Vite hot update loads a second copy whose dev-only guard reloads the page. why-pauses and gantt-split probes do the same import — fixed (`32196e56`)
> - [x] Quality checks schedule with the sheet's own calendars — DCMA 12 gave a false "path is broken" on a non-standard calendar — on next/0.6.5 (`3794b7ee`); probes why-pauses/gantt-split/a11y-help-over-dialog no longer load a second actions.ts (`32196e56`; a11y-chooser/chooser-typed-name still import the byte-pinned fileDialogRequest.ts)
> - [x] Hard-coded standard calendar fixed (`e9846bc8`): Calendar view shading, timeline weekend shading, the progress line (per row: own/person/project calendar) and date-series fill now use the sheet's calendars
> - [x] Formulas `WORKDAY`/`NETWORKDAYS` count on the row's calendar (own → people → project, decided from the sheet like the engine) — `4a7a1f1d`; printed plans, the Gantt image and the output preview shade the sheet's days off (key now "Non-working days") and place the progress line like the screen — `92669547`
> - [x] Ctrl/Cmd+Z with the timeline focused does nothing — Undo is only in the grid's command table (found 2026-10-19; 0.6.5 only, Luke) — on next/0.6.5 (`803887f0`)
> - [x] COMMAND_REGISTER.html prints most chords as `undefined` — a rendering bug in tools/command-register.mjs (0.6.5 only, Luke) — on next/0.6.5 (`803887f0`)
> - [x] The printed / plotted Gantt draws a split task as one whole bar — output/plot.ts never reads segments — on next/0.6.5 (`803887f0`)
> - [ ] Hub proposal: show Help-link failures on screen — `OpenLicenceText.actionFailed`, a role=status line under the pressed button's row (next batched hub pass; Draft's catalogue guard needs the key the same day)
> - [ ] The Server learns `resourceCalendar` — Server branch protocol/resource-calendar `c8cdbdd` (worktree /var/home/lrose/Dev/server-resource-calendar; not pushed). Sheet schema 1.0.0 → 1.1.0, PROTOCOL_VERSION stays 1. ⚠ Push it only WITH or AFTER Sequence 0.6.5 reaches Sequence main (the Server's vendorDrift coupling (2) reads Sequence main). Calendars are sent to and writable by full-sheet members only (fails closed: `mayKnowCalendars` in room.ts)
> - [ ] The Server learns `recurrence` — same branch, `3800f62` on top of c8cdbdd; sheet schema 1.1.0 → 1.2.0, PROTOCOL_VERSION stays 1. Same push rule (with/after Sequence 0.6.5 on main). Patterns are sent to and writable by full-sheet members only — a narrowed reader still gets the occurrence rows they may see, without the repeat mark (an occurrence list would reveal hidden rows). Server tests 759: 758 pass/0 fail/1 skipped against next/0.6.5; vendorDrift (2) red against Sequence main, as expected
> - [x] Sequence: a newly joined client hydrates calendars from the room's `welcome` — on next/0.6.5 (`0b818087`)
> - [x] Mutation sweep — everything since the last sweep (last) — 1,631 mutants over 228 modules (pinned files excluded): 1,024 killed by the suite, 96 refused by a gate, 511 survivors filed — 256 killed by new tests, 69 equivalent, 8 unreachable, 175 unmounted components, 3 open (a symlink-only filter in siblingRepo.ts; two sheetStore selection-repair cases where the mutant is arguably better). No product defects. On next/0.6.5 (`096fbc67`)
> - [x] Sweep's open rows (Luke 2026-10-20): any store write drops selected rows/columns that no longer exist ("Always clean it up") — on next/0.6.5 (`467f3d79`; also fixes Escape after a timeline drag-select reselecting a row a collaborator deleted); `siblingRepo.ts:266` stays open ("Leave it open" — tooling, needs an outside symlink)

> **Getting 0.6.4 B out** (Luke, 2026-10-07: "Prepare the 0.6.4 cut", "Fix it", "also update documents")
> - [x] Levelling across shutdowns longer than a month (and recurring automations' working-day walk) — `3c68f4c`
> - [x] Sequence's documents — CHANGELOG grouped for testers, RELEASE.md, spec, keymap, WEB_PARITY, handoff
> - [x] Release dry run passes in `sequence-build` — 0.6.3-beta → 0.6.4-beta, 39 actions + 2 settings added, none removed
> - [x] User docs for 0.6.4 written — `amalgative-support` branch `docs/sequence-0.6.4` (not pushed; publish with the release)
> - [x] Open-source list — Help ▸ Acknowledgements has a full text for all 515 components (52 fetched from the projects, standard SPDX texts for objc2, the Rust standard library); the Linux AppImage carries its ~164 bundled libraries' licences and a source offer (distro archive first, Amalgative's 3-year offer as fallback); a generated open-source page on the docs branch
> - [x] Licence follow-ups from Draft — Help dialogs below the host's Save window, top modal by open order, test reference (`licence/help-stacking`)
> - [x] Push `amalgative-support` (licence follow-ups) — pushed as `20b5e5f` (Luke's OK); Sequence synced
> - [ ] Cut 0.6.4 B — Luke runs `node tools/release.mjs patch` ON THE HOST, not in `sequence-build` (since 2026-10-18; signing passphrase); release build on Actions needs his go and the spending limit
> - [ ] Publish the docs the day 0.6.4 is live — date the changelog heading, flip the 11 new registry entries to shipped, regenerate the open-source page from the tagged commit (`node site/tools/notices.mjs --sequence=…`)

> **Queued for the next `amalgative-support` push** (batched — each hub push flags Draft's and Redline's licence copy until they re-sync; Luke's OK each time)
> - [ ] Redline's record goes open FOR 0.7.5 (Luke 2026-10-20 in Redline mac 4's chat: "agreement should be removed 7.5 will go open source") — done by Redline mac 4 on the local hub branch licence/redline-open (6346a93 record open; 8f85c70 the five tests use a SYNTHETIC beta product, licence/test-support/betaControl.ts); pushed with [skip ci] together with Redline's merge. ⚠ When it lands on support main, re-run Sequence's licensing vendor drift and re-sync src/licensing if it moved (`node licence/tools/sync.mjs`)
> - [x] `updater/tools/sync.mjs` has no `--ref` — it syncs from its own working tree, so a checkout on another branch copies stale files (Draft hit this 2026-10-18). Give it `--ref` like the licence sync — amalgative-support main `3d8950f`
> - [x] Help dialogs' Esc closes them even when a host modal is on top — the window listener does not ask whether Help is the top modal (Draft is safe only because its chooser stops the key) — in the hub push `b119fda`
> - [ ] The hub's `licence/tools/notices.mjs` is behind Draft's (supplied texts with provenance, exclusions, first-party exemptions, `--require-bundle`) — adopt it? Luke's call
> - [x] Draft's product record goes open (Draft PM, 2026-10-13; Draft 0.6.6, Apache-2.0, public at github.com/amalgative/Draft): replace the "draft" record in licence/eula/products.json with Draft's exact text, then `node eula/build.mjs`. Knock-ons, Luke's: Redline's agreement §1 still calls Draft separately licensed (changing it re-prompts Redline testers); support site draft/installing "Builds expire" and the Draft beta-EULA notes — in `c1980ed`
> - [x] Acknowledgements dialog: a very long licence expression (e.g. a distro library's ~600-character AND list) squeezes the NAME column to one character — give the name a min-width / let the licence wrap (Draft PM drove it in Draft's open-mode AppImage, 2026-10-13); Sequence's in-app list has no such entry today — in `c1980ed`
> - [x] Floating `void host.…` calls added with the open mode (GitHub issue, issue mail, LicensePanel save and donation link) — a `.catch` or an annotation naming the test, so Draft's ceiling drops back (Draft PM) — in `c1980ed`
> - [x] HelpDialogs.tsx cites `gate.test.ts` without its repo — name `licence/src/core/gate.test.ts` — in `c1980ed`
> - [x] The licence module's and updater's remaining comments naming or quoting the owner (licence core/ui, updater reopen/facts, updater.rs test paths); Redline's releasePlan.mjs (its expiryRefusal also needs an open-source exemption) — in `c1980ed`

> **Waiting on a push** (the owner's go)
> - [x] `sequence.scheduleInterchange` marked SHIPPED, on `amalgative-support`'s `docs/sequence-0.6.2` (merged with main, docs rebuilt, verified) — `c7eb951`, publishes the Sequence 0.6.2 docs with it — on support `main` (pushed with `4ed65af`)

> **Not this release, and why**
> - 6.6 Update requests + approvals — needs email and account-less forms: server and Record.
> - 6.13 Draft renders on the map — no transport from Draft yet (attach an exported render).
> - 6.19 Admin, retention, workspace-wide search — wait for the server.
> - 6.3a Schedule of values — waits on Record's D7 ruling. D20 (what a Project is) — parked.

> ## ✅ FIVE DEFECTS THE amalgative.com HERO FOUND — fixed on `fix/hero-found-defects` (2026-09-28)
>
> Found making the Sequence hero (`amalgative.com/tools/sequence-hero/`). They touch rows 1.5,
> 1.9, 3.1, 6.13 and the start screen, and are recorded here once rather than as clauses
> appended to five cells. **Not merged to `main` when written. Check the branch before trusting
> this block.**
>
> 1. **Start screen** — an import from it left the start screen over the rows (`replaceSheet`
>    raised no `documentOpen`). Now every importer opens the document.
> 2. **Row 1.5/1.8 — total float on work in progress** is the float of its REMAINDER (§4.3 with
>    §4.7). It was `late start − actual start`, right only on plan, so a driving task one day
>    behind read 1d. Also: SS/SF successors no longer bound a started row, a finished successor
>    no longer bounds unfinished work, and a **summary's float is the least of its unfinished
>    children's** (§4.8).
> 3. **Row 3.1 — the timescale runs on far enough for bar labels** (`viewport.drawnWindow`). It
>    ended 7 days past the last finish at any zoom. Fit and the scroll chords are unchanged.
> 4. **Row 1.9 — a summary's Duration is the working days of its span**, on its own calendar
>    (`TaskResult.spanDays`), read-only in the grid. It showed the `1d` an import left in the cell.
> 5. **Row 6.13 — the map's auto layout keeps pictures off other markers' labels**
>    (`thumbBoxes` is now shared by the layout and the drawing).
>
> Probes for 1, 3, 4 and 5 are in `.claude/skills/run-sequence/probes/`. Details are in `HANDOFF.md`.

**Legend** — Status: ⬜ not started · 🟡 in progress · ✅ done · ⏸ parked · ➡️ **moved to another product** (2026-08-28's split with Record — the row is kept, never deleted, so a live cross-reference into it still resolves)

⚠ Row 6.15 used **🟢**, which was never in this legend. **NORMALISED to ✅ on 2026-09-20, and recorded here rather than done silently** — which is the condition the original note set. ⛔ The reason it stopped being worth leaving: a glyph outside the legend is not a style choice to a READER of this table, it is an unknown value. A cross-check of the two files' status glyphs reported 6.15 as a disagreement between them, and the answer *"both are right, the legend is short"* is one no tool can reach. ⚠ The in-prose 🟢 markers inside 6.15's own notes are LEFT ALONE — they are emphasis in a paragraph, not a row's status, and nothing parses them.
**Effort:** S ≈ days · M ≈ 1–2 weeks · L ≈ 3–6 weeks · XL ≈ a phase of its own

> **Phases 0–3.5 and 5 were audited against the code on 2026-07-27.** Three rows
> were wrong and are corrected: 3.4 said ⬜ while `WhyPanel` had been live since
> Phase 3 *and* row 2.8 said so; 3.8 and 3.11 said ⬜ while both carry finished
> model or client code that nothing calls. ⚠ A status file drifts in **both**
> directions — the dangerous one is a ⬜ against something built, because the
> next session rebuilds it. Re-audit before planning from this.

---

## Phase 0 — skeleton

| | Item | `spec.md` | Effort | Status |
|---|---|---|---|---|
| 0.1 | Tauri v2 + React + TS + Vite scaffold | — | S | ✅ |
| 0.2 | **Both shells building** — browser and desktop | §15 | M | ✅ web verified in-browser; desktop **run** 2026-07-27 — launches, webview loads the app, 8 Rust tests over the `.ammg` sqlite path. Native dialogs and close-confirm still unexercised |
| 0.3 | Fork the editor's UI, keep the seam (`../SHARED_UI.md`) | `plan.md` A14 | M | ✅ |
| 0.4 | `model/` types + zod schemas | §1, §2 | M | ✅ |
| 0.5 | Test harness + engine fixture loader | — | S | ✅ loader ready; no fixtures yet |
| 0.6 | CI gate: typecheck + test | — | S | ✅ `.github/workflows/gate.yml` — TS gate (typecheck, test, build) on Linux, `cargo test` + `cargo check` on macOS so Tauri needs no apt list |
| 0.7 | **Conductor** — action registry + JSON Schema manifest | `plan.md` A13 | M | ✅ |
| 0.8 | Action guards: proposal / confirm | `plan.md` §3.1 | S | ✅ mechanism since Phase 0 — and **used by nothing until 2026-07-29**, when `schedule.setDataDate` became the first guarded action and `engine/proposal.ts` gave invariant 4 its "implemented once". ⚠ `confirm` still has no user: transmittals … — [notes](ROADMAP_NOTES.md#row-0-8) |

**Gate: ✅ fully met.** `npm run typecheck`, `npm test` and `npm run build` are
green, the browser shell renders and themes, the Rust shell compiles *and* has
tests — and CI runs all of it on every push. The long-standing "nothing runs
them automatically" gap is closed.

## Phase 1 — the engine, headless

| | Item | `spec.md` | Effort | Status |
|---|---|---|---|---|
| 1.1 | Working-time index, calendars, exceptions | §4.1 | M | 🟡 prefix-sum index, both-direction exceptions. ⚠⚠ **The engine was UNREACHABLE until 2026-08-20** — `scheduleSheet(sheet, calendars?)` had seven callers and none passed the argument, so every programme ran Mon–Fri with no exceptions while the engine implemented all of it. A **project calendar** now stores on the sheet and reaches the engine: working weekdays and dated exceptions in both directions, edited in *Schedule ▸ Calendars…* (greyed since the menu was written) or through `schedule.setCalendar`. ⚠⚠ **PER-ROW CALENDARS ARE BUILT, and this cell denied them until 2026-09-20.** It read *"**No** per-ROW calendars: a row names one through a `calendar` COLUMN and nothing can add a column"* — a description of the old gap that outlived it. `factory.ts` ships the `calendar` SYSTEM column hidden on every sheet (the fix `deadline` got), `bridge.ts` reads it, and `model/perRowCalendar.test.ts` pins *a row naming a second calendar FINISHES ON A DIFFERENT DAY* with a control. ⚠ **Nothing can add a SECOND one and that is deliberate** — `column.ts` excludes `calendar` from `CREATABLE_COLUMN_TYPES` because the engine finds it with `findSystemColumn`, which returns one; a second would render a picker the engine never reads. ⚠⚠ **`hoursPerDay` IS consumed (2026-08-24) and §4.2's hour precision IS BUILT (2026-08-26).** A calendar now also carries §4.1 **shift windows** — `[08:00–12:00, 13:00–17:00]`, where a BREAK is the gap between two of them and a window ending at or before its start runs past midnight, which is how `Night shift` is expressed. `hoursPerDay` is DERIVED when shifts exist and stating both differently throws. Edited in the same dialog or through `schedule.setCalendar` |
| 1.2 | Durations incl. elapsed (`ed`) | §4.2 | S | ✅ |
| 1.3 | Dependency graph, four relationship types, lag | §4.4 | M | ✅ incl. leads |
| 1.4 | Cycle **reporting** — the full cycle, named | §4.4 | S | ✅ ⚠⚠ **THIS READ ✅ *"Tarjan SCC + a walked path"* AND THE WALK NEVER REACHED A READER.** The SCC and the path were real — that is what the tick was measuring — but the only message a user could see was ***"N dependency cycle(s) — nothing was scheduled"***, **a COUNT**, which is the exact shape §4.4 forbids **by name**: *"reported as the full cycle, listed row by row with the relationship types, **not** as `circular reference found`"*. ⚠⚠ **`describeCycle` already existed to do it** — commented *"for an error message or a log line"*, written, tested, and **called by nothing**. ✅ **FIXED 2026-08-28**: the warning now names every loop with its relationship types, gated by a test that asserts the **WARNING** rather than the function — break-tested, and it is the only failure on the pre-fix tree. ⚠⚠ **The pre-existing test passed throughout and could not have caught this: it asserted `describeCycle`'s OUTPUT, and a test on a producer cannot notice that nothing consumes it.** ✅✅ **AND THE OTHER TWO CLAUSES LANDED THE SAME DAY, ON LUKE'S RULING.** *"The affected rows are **highlighted**"* — a `⟲` in the grid gutter on every row in a cycle path — and *"the last-valid dates **retained**"* — a cycle now holds the last SOUND result instead of blanking the programme. ⚠⚠ **The retention is reported through its OWN state, deliberately NOT `scheduleStale`:** that flag means *you chose manual mode* and the status bar answers it with **Recalculate**, which cannot clear a cycle — **a button that cannot work teaches the reader the message is noise.** The status bar says *"circular logic — dates are last valid"* and NAMES the loops. ⚠ **Only a SOUND previous result is retained** (`previous.cycles.length === 0`) — *last valid*, never *last seen*, or the first cycle's dates would pin forever. ⚠⚠ **And `recalculate` had to be routed through `gated`**: it set two fields by hand, so it would have become the one route that clears a cycle warning without clearing the cycle. ✅ **Driven both directions:** closing a loop between two leaf tasks left the dates unmoved (8 tasks, not blanked), put **exactly two** `⟲` glyphs on screen, and showed the status line; breaking the link cleared all three. ⚠ **A control failed first, as usual:** the initial attempt linked a SUMMARY row, whose logic the engine ignores and says so in its own warnings — **no cycle, and it read as a dead feature.** Break-tested: with retention disabled, exactly the two retention tests fail. |
| 1.5 | Forward/backward pass, total + free float | §4.3 | L | 🟡 the passes, total and free float, and negative float never clamped. ⚠ **Two clauses of §4.3 were unrecorded until 2026-08-20 and both are BUILT the same day**: the **critical threshold** "configurable per project" had a reader and no writer — now `schedule.setCriticalThreshold` and *Schedule ▸ Critical threshold…* — and the **manual-calculation mode** with its explicit Recalculate did not exist, `autoCalculate` being declared and read by nothing. Manual mode holds the schedule and the status bar says **"⚠ dates out of date"** with Recalculate and automatic beside it; *Schedule ▸ Recalculate* un-greys. ⚠ `defaultSchedulingMode` (§4.6) **was the same shape and is BUILT (2026-08-21)** — see row 1.7. ⚠⚠ ~~`hourPrecision` (§4.2) is now the LAST field of that shape: declared in `ScheduleSettings`, read by nothing, written by nothing.~~ **SUPERSEDED BY THIS CELL'S OWN NEXT SENTENCE, and left unstruck until 2026-08-28** — it is read in `engine/bridge.ts` and `engine/calendar/calendar.ts` and written from `CalendarDialog.tsx`. ⚠ **A cell that says *"read by nothing"* and *"✅ BUILT"* about one field is the §10.6 shape inside a single table cell**, and it is the smallest instance of it found so far. Its clause — "hour precision is a per-sheet setting, off by default" — says the setting EXISTS but never says what turning it on changes. ✅ **BUILT 2026-08-26 — two `4h` tasks in series occupy ONE day**, driven in the product, reachable from *Schedule ▸ Calendars…* and `schedule.setHourPrecision`. It needs the calendar to define shifts; without them the programme stays day-grained and the engine says so in a warning, and the dialog refuses the combination rather than saving a setting that does nothing. ✅ **Presentation landed the same day**: the Gantt draws four hours as four hours, the export matches it, drag/resize no longer rewrites a sub-day duration as whole days, and the timescale gained an hour band. ✅ **ICS landed too — no day-grained surface left**: timed events in floating local time, whose exclusive end is a MINUTE where an all-day one is a DAY. ⚠ Kept for its reasoning — ✅ **RULED 2026-08-21 (Luke): it means REAL SUB-DAY SCHEDULING**, not a display setting. ⚠⚠ **This rules OUT the cheap version**, which is the one somebody will otherwise build and call done: today `4h` parses to 0.5 fractional days, `formatDuration` only ever emits `Xd`, and dragging a bar rewrites a `4h` cell as `0.5d` — making hours merely *display* and round-trip is a half-day change and is NOT what was asked for. The engine is day-indexed end to end (`toDayIndex`/`fromDayIndex`, `DateStr` as `YYYY-MM-DD`), so Start and Finish must gain a time of day and every date surface, export and output currently assumes whole days. **Weeks, not hours** — scope it before starting |
| 1.6 | Constraints, all eight, negative float preserved | §4.5 | M | ✅ all eight constraints, negative float preserved, **and deadlines — authorable as of 2026-08-14**, which is what this row claimed for two months while nothing could set one. Deadline column + `bridge.ts` line + `schedule.deadline`; driven end to end, and the finish does not move — [notes](ROADMAP_NOTES.md#row-1-6) |
| 1.7 | Auto vs manual rows + contradiction detection | §4.6 | M | ✅ ⚠⚠ **This read ✅ while two of §4.6's clauses were unbuilt, and both landed 2026-08-21.** The engine, the hidden `scheduling` column and §5.4's M1/M2 checks were all real, which is what the tick was measuring. Missing were (a) **"the default is a project setting"** — `defaultSchedulingMode` was declared, read by nothing and written by nothing, and `addRow` built `cells: {}` unconditionally; now `schedule.setDefaultSchedulingMode` and *Schedule ▸ New rows are ▸ Auto / Manual*, consumed by `addRow`. ⚠ It writes a cell only when the default is MANUAL — the engine reads a missing cell as auto, so an explicit `"auto"` would change every stored document for no change in schedule. And (b) **the warning glyph**: `manualConflict` reached `App.tsx`'s detail panel and nothing else, while the clause names the ROW GUTTER too — a panel shows one row, so a programme with four contradicting rows showed nothing until each was selected. The gutter ⚠ is now beside the comment badge |
| 1.8 | Progress, data date, retained logic / override | §4.7 | L | ✅ engine complete — and the data date became **settable** 2026-08-12, having been unreachable from the product since Phase 1: its menu item proposed a diff nothing rendered, so it could never apply. — [notes](ROADMAP_NOTES.md#row-1-8) |
| 1.9 | Hierarchy rollups, weighted | §4.8 | M | ✅ span, remaining and duration-weighted % roll up, and **cost weighting reaches the rollup as of 2026-08-14**. ⚠ **This row said "cost weighting landed 2026-08-12" for two days and was wrong**: `costWeightedPercent` was written, correct and tested, and **nothing ever called it** — no column, no panel, no export. The engine now weights by the primary baseline's cost via `TaskInput.rollupWeight`, gated on §8.1's toggle. ⚠ Weighting the costed SUBSET was rejected — a summary with one priced finished child and one unpriced untouched child would read 100%; **partial costing falls back to duration**. ⚠ `costWeightedPercent` itself is STILL uncalled: it answers a different question (one figure across a set, with the excluded count a cell cannot carry) and is the owner's to keep or cut |
| 1.10 | **Explanation output** — driver, constraint, calendar, float | §4.9 | M | ✅ emitted by the passes, not recomputed |
| 1.11 | DCMA 14-point check as test oracle | §5.4 | M | ✅ all 14 can now run; each reports `notApplicable` **with a reason** when its inputs are absent, and §5.4's three Sequence additions (M1–M3) run beside them |

**Gate: ✅ met.** 71 tests green, 3 hand-computed fixtures, the DCMA oracle
runs, and no UI has been touched.

⚠ Read the gate honestly. **DCMA 11 and 14 now run** once a primary baseline
exists (ROADMAP 3.5); without one they still report `notApplicable` with the
reason. **DCMA 10 now runs too** — §7.3's assignments landed 2026-08-12 — but
only once §7.2's resourcing is switched on: a project that never opted in gets
`notApplicable`, because §7.2 says most first programmes run without resourcing
indefinitely and an opted-out schedule has declined the check rather than failed
it. ⚠ **§7.7's Owner did NOT unblock 10, and M3 is not 10**: 10 counts rows with
no *resource assigned*, M3 counts rows with no *owner*, and a programme can be
fully owned and entirely unresourced. A test asserts both statuses at once.
⚠ 1.9's cost weighting is **no longer blocked** — §8.2 landed the same day and 1.9 is ✅. ⚠⚠ **"Unblocked" was then read as
"done" for two days**, and the two are not the same: the engine function existed from 2026-08-12 and nothing called it until
2026-08-14. **A blocker lifting is the moment to check what got BUILT, not only what became possible.** **No check is now
permanently blocked** — every one of the fourteen can run given its inputs.

## Phase 2 — the grid

| | Item | `spec.md` | Effort | Status |
|---|---|---|---|---|
| 2.1 | Virtualized grid, navigation, editing | §3.1 | L | 🟡 nav, edit, range selection, column resize, and **column freeze** (§2.2 — a count of leading columns, sticky in header and body, set from the Views panel, captured by a saved view). Fixed while building it … — [notes](ROADMAP_NOTES.md#row-2-1) |
| 2.2 | Column types + validation + conversion preview | §2 | L | 🟡 ⚠⚠ **A `dropdown` cell was a TEXT BOX and no system dropdown carried its vocabulary** until 2026-08-20 — setting a constraint meant typing `startNoEarlierThan` with the eight written down nowhere reachable, and `restrictToListValues` was authorable while restricting nothing, because `coerce` only enforces it when the list is non-empty. `model/dropdownValues.ts` resolves each system dropdown's own enum at READ time (so sheets on disk gain it) and the grid offers it on the editor. ⚠ A USER dropdown's list is authored in the same dialog as the flag that refuses against it (`column.setValues`, 2026-08-20) — blanks and case-insensitive duplicates dropped, the author's ORDER kept because it is also the board's lane order, and clearing it falls back to a system vocabulary rather than to nothing. ✅ Contact and symbol PICKERS (2026-10-02, `b66ceca`). ⚠ §4.7's three progress columns — Actual start, Actual finish, Remaining — were MISSING entirely until 2026-07-28. ⚠⚠ **And a column could not be ADDED at all until 2026-08-20** — `createColumn`'s only callers were sheet creation and the two importers, so a sheet's shape was fixed when it was made unless you imported one, and *Insert ▸ Column…* had been greyed since the menu was written. `store.addColumn` + `column.insert` + a dialog now do it, offering only §2.1's AUTHORED types: a derived type is owned by the engine or by Build, and `predecessors`/`resourceAssignment`/`linkToSheet` are singletons or cross-sheet. ⚠ This is also what blocked §4.1's per-ROW calendars — [notes](ROADMAP_NOTES.md#row-2-2) |
| 2.3 | Hierarchy: indent/outdent, emergent row roles | §1.3 | M | ✅ incl. collapse and subtree-aware move |
| 2.4 | Fill handle, paste from Excel with coercion report | §3.2 | M | 🟡 paste, report, indent detection, Ctrl+D/C/V over a range, and a **drag fill handle**: series detection (dates, numeric steps, `Zone 1`→`Zone 2`, cyclic repeat), dates stepping by **working** days with Alt for calendar days … — [notes](ROADMAP_NOTES.md#row-2-4) |
| 2.5 | Filter, sort, group — non-destructive | §3.4 | M | 🟡 search filter, flatten toggle, per-parent sort, a **condition filter**, and — **SHIPPED IN `0.6.1 B`, 2026-09-22** — **multi-level grouping**: levels nest, each collapses on its own, and collapsing an outer level takes everything under it. ⚠ The branch corrected its own row on the way: 2.5 claimed the model supported nested AND/OR, and it does not … — [notes](ROADMAP_NOTES.md#row-2-5) |
| 2.6 | Formula engine + hierarchy functions | §3.6 | L | ✅ parser, dependency graph, cycle **reporting**, CHILDREN/PARENT/ANCESTORS/DESCENDANTS. ~~**No** cross-sheet refs or column formulas~~ **COLUMN FORMULAS SHIPPED IN `0.6.0 B`** — `ColumnSchema.formula`, `column.setFormula`, a dialog on the column header, and a corner wedge on any cell whose own value overrides the column's. ⚠ This clause was still denying them while they were PUBLISHED — the ⬜-against-built-work direction this file's header calls the dangerous one, caught 2026-09-16. **No** cross-sheet refs: they need a second sheet, and `sheetStore` holds exactly one ([the one-sheet ceiling](#one-sheet-ceiling); `plan.md` D20 parks it until §8.6 is wanted) |
| 2.7 | Undo stack | §3.1 | M | ✅ snapshot-based, every mutation routed through one `commit` |
| 2.8 | Row detail panel | §3.7 | S | 🟡 **every column, hidden ones marked** (2026-07-28) — the constraint block, §4.7's progress columns and §5.2's variances all ship hidden, so this is the only surface that reads them; ten of the demo sheet's eighteen columns are hidden. — [notes](ROADMAP_NOTES.md#row-2-8) |
| 2.9 | Keybinding registry (`keymap.md` open item 1) | §3.1 | M | 🟡 the registry, and **the `keybindings.json` USER LAYER landed 2026-08-11** — `plan.md` D4 and `keymap.md` open item 1 are both complete. **The rebinding screen landed 2026-09-23** (ROADMAP 2.9): General ▸ Shortcuts, reached from Help ▸ Customise keyboard shortcuts (`keys.customize`) — search, the chord each binding has now and shipped with, **record by pressing**, the conflict named before Save, **reserved chords refused** (`keys/reserved.ts`: bare printable keys, Delete/Backspace, the grid's and timeline's own keys, and Ctrl/Cmd+W/Q/T/N on the web), turn one off, reset one or all. It writes the existing `keybindings.json` layer through `keys.bind`/`keys.unbind`/`keys.reset`, and **takes effect IMMEDIATELY** — `KeyRegistry.replaceLayer` rebuilds the singleton in place, so menus and toolbar tooltips move live. ⚠ F1–F8/F10–F12 are NOT refused for a person's own layer — a ruling to confirm — [notes](ROADMAP_NOTES.md#row-2-9) |
| 2.10 | **`.amsq` file, save / open / recent** | `plan.md` A15 | M | 🟡 sqlite on desktop (8 Rust round-trip tests), JSON on web, dirty tracking, close-confirm on both shells, **§2.3 system columns reconciled on OPEN** (added 2026-07-28) — a file written before a system column existed gains it, additively, leaving the file's own order, widths and visibility alone. — [notes](ROADMAP_NOTES.md#row-2-10) |

**Gate: met, with named gaps.** A programme can arrive from a spreadsheet, be
edited, filtered, sorted, computed over, undone and saved. That is a usable
single-user offline scheduler.

⚠ Still open inside Phase 2, **re-audited 2026-09-16 and two of the four claims
below were wrong**:
- **Column formulas (§3.6)** — a formula on the COLUMN applying to every row and to
  new rows, with per-cell overrides permitted and flagged. **Genuinely open, and the
  one buildable item left in this phase.**
- **Cross-sheet references (§3.6)** — ⛔ **NOT REACHABLE**, and the reason is
  structural rather than a matter of effort: a document holds ONE sheet
  (`sheetStore.sheet` is a single object, not a collection), so there is no second
  sheet to reference. §3.6 says *"another sheet in the same workspace"*, which needs
  multi-sheet documents first. It is not a Phase 2 gap; it is waiting on a thing
  nobody has scheduled.
- ~~no collapsible groups~~ — ⛔⛔ **WRONG: THEY LANDED 2026-08-11** and row 2.5 has
  said so ever since. This gate text went on claiming them unbuilt for five weeks,
  which is the ⬜-against-built-work direction this file's own header calls the
  dangerous one — *"the next session rebuilds it"*.
- ~~no multi-level grouping~~ — **not owed.** §3.4 asks for one level, and row 2.5
  records that. Listing it as an open gap invented a requirement.

Group-by was the last unbuilt item on this phase's list; everything else previously
named here — the type-conversion preview, the drag fill handle, saved filters, the
keybinding registry, recent files and the close-confirm — has landed. Nothing in
Phase 2 silently loses work.

## Phase 3 — Gantt and views

| | Item | `spec.md` | Effort | Status |
|---|---|---|---|---|
| 3.1 | Canvas Gantt: bars, links, timescale, overlays | §6.2 | XL | 🟡 **Relationship lines are styled by STATE, not by type** (2026-07-29, `spec.md` §6.2's new clause): critical-and-driving heaviest in the palette's critical colour, driving normal, non-driving thinner and lighter … Plus toolbar quick toggles (`Trace`, `Necking`, `Progress line`, `Badges`), inline float/variance badges, Settings / Schedule Look `Progress line` visibility and colour controls, and clickable over-capacity period navigation in Resource Load — [notes](ROADMAP_NOTES.md#row-3-1) |
| 3.2 | Direct manipulation + auto/manual prompt | §6.2 | M | ✅ move, resize both edges, progress handle, drag-to-link with refusals, live preview, Escape to abandon, §4.6 prompt, and a **right-click bar menu**: style rows like this one (creates a §3.5 rule pre-filled from the row's own value) … — [notes](ROADMAP_NOTES.md#row-3-2) |
| 3.12 | **Split view: grid and Gantt as ONE view, rows aligned** | §6.2 | M | ✅ one panel, shared row geometry, synced vertical scroll, draggable divider to either extreme, sticky timescale. — [notes](ROADMAP_NOTES.md#row-3-12) |
| 3.3 | Conditional formatting, resolved per property | §3.5 | M | ✅ ordered rules, and/or conditions over cells, **derived values** (total float), and **live time-relative operators** (`isBefore`, `isAfter`, `isToday`, `isInPast`, `isInFuture`, `isInNextDays`, `isInLastDays`, `isThisWeek`), named styles (`namedStyle.ts`), Quick recipes, drag-to-reorder priority, Toolbar Quick-Format, scope to row or named columns or saved views, **first match wins per PROPERTY**, inline swatch previews — [notes](ROADMAP_NOTES.md#row-3-3) |
| 3.4 | **"Why is this date?" panel** | §4.9 | M | 🟡 all five §4.9 items: driving predecessor (named and **clickable**) with non-driving slack, binding constraint, calendar and non-working days in span, total/free float, and **the chain forward to the project finish, walkable hop by hop**. ✅ **"what would consume the float" SHIPPED IN `0.6.1 B`, 2026-09-22** — free float names the successor it is measured against, total float the far end of the chain it drives, and a row with no successor names the project finish. Both subjects are clickable and they are usually DIFFERENT rows, which is the point. ⚠ Driven before landing, and the driving found the copy defect the tests could not: it said *"spend it"* to a row with zero float; calendar source cannot say *resource* until §7 |
| 3.5 | Baselines, variance columns, float erosion | §5.1–5.2 | L | ✅ named/timestamped/attributed capture, partial baselines, primary selection, optional 2nd baseline overlay comparison in Gantt (`secondaryBaselineId` / `BaselinesPanel`), Baseline & Float Erosion trend chart (`computeBaselineTrend`), variance, Gantt baseline bars, DCMA 11+14 unblocked. — [notes](ROADMAP_NOTES.md#row-3-5) |
| 3.6 | Board view | §6.3 | M | ✅ lanes from any user dropdown/contact/symbol/checkbox column, declared options always shown, undeclared values appended rather than dropped, uncategorized only when occupied; swimlanes as a second axis; collapsible lanes + `Collapse/Expand all`, multi-card selection bulk actions (move lane, set owner, add tag, delete), inline card rename, WIP soft limits, checklists & attachments — [notes](ROADMAP_NOTES.md#row-3-6) |
| 3.7 | Calendar view | §6.4 | M | ✅ month, week **and agenda**; tasks as spans that continue across week boundaries, milestones as points; drag move/resize & quick-add `+`, double-click inline rename, weekend/non-working shading toggle, Overdue filter toggle, and own-calendar off-day hatching — [notes](ROADMAP_NOTES.md#row-3-7) |
| 3.8 | Views as saved objects | §6.8 | M | 🟡 named, described and owned; saved on the SHEET so they travel with the file (§0.1's break from P6); save current / apply / duplicate / delete / set default; six conductor actions; the rail panel is live. — [notes](ROADMAP_NOTES.md#row-3-8) |
| 3.9 | Look-ahead generation + export | §5.5 | M | 🟡 rolling window from the data date (3/6-week presets or any window), rows active or starting, plus their unstarted predecessors and what each blocks. A **Look-ahead panel** landed 2026-08-12 — the engine had shipped in Phase 3 with no screen — and §5.5's **crew and owner** now travel with each row, unblocked by that day's §7. ✅ 2026-10-02: **constraint flags from the schedule's own data** (unfinished FS/SS predecessor, a start constraint after the data date, a resource lead time's order-by date, nobody assigned) on the panel, `schedule.lookAhead` and the pack's look-ahead, and an **XLSX export** (`schedule.exportLookAheadXlsx`, the panel's button and Schedule ▸ Look-ahead as a spreadsheet…) through the schedule export's own writer. ⚠ Still not flagged: open RFIs, submittals, permits, unapproved documents — Record's records, with no row↔record link built — [notes](ROADMAP_NOTES.md#row-3-9) |
| 3.10 | XLSX/CSV/MSP XML import with fidelity report | §17 | L | 🟡 CSV/TSV with column mapper and type inference; MSP XML with logic, lag, constraints, hierarchy and progress; §17.3 report for both IMPORTERS. ✅ **§17.3's "Import and export **both** produce a fidelity report" is now BOTH** (2026-08-21). Export produced none until then — the module was built and correct and lived at `io/import/fidelity.ts`, which was the tell — so it moved to `io/fidelity.ts` and gained a direction and a unit. All three exporters now report: the workbook states that it carries **no formulas** and does not re-plan, the .ics states that it is a FILE that **will never update itself**, and each names its dropped columns, rules, baselines and assignments. Shown in the export panel above the preview, since what was lost is what you read before deciding to send the file. ⚠ Distinct from `sequence.scheduleInterchange` (§17.1/17.2's P6/MSP write-back), which is deferred and unbuilt — this gap is on the CSV/ICS/XLSX exports that already ship. — [notes](ROADMAP_NOTES.md#row-3-10) |
| 3.11 | Local MCP bridge (desktop) | §15.5 | S | ✅ works end to end. — [notes](ROADMAP_NOTES.md#row-3-11) |

## Phase 3.5 — the shell

| | Item | `spec.md` | Effort | Status |
|---|---|---|---|---|
| 3.5.1 | Menu bar rendered from the action registry | `plan.md` A13 | M | ✅ all ten menus; zero permanently greyed unbuilt items remain (`window.newWindow` wired across desktop Tauri + web). Every menu has been audited name-by-name (`menuActions.test.ts`), and keyboard menu navigation is live — [notes](ROADMAP_NOTES.md#row-3-5-1) |
| 3.5.2 | The action registry itself — real capabilities | `plan.md` A13 | M | 🟡 ⚠ The namespace list here was stale on both sides and is not maintained by hand any more — read conductor.list(). — [notes](ROADMAP_NOTES.md#row-3-5-2) |
| 3.5.3 | Toolbar | — | S | ✅ **the app toolbar** (`ui/AppToolbar.tsx`, contents as data in `ui/toolbarItems.ts`): Save · Undo, Redo · Add row, Insert column, Indent, Outdent, **Link (`rows.link`, `Mod+L`)** · Grid, Split, Gantt, Board, Calendar, Network, Row Detail · Zoom out, Zoom in, Fit, Selection, Today · Critical path · Reports, Dashboards, Report packs. Saved views capture and restore Gantt zoom (`zoomPxPerDay`). |
| 3.5.4 | Activity bar + dockable panels | — | M | 🟡 Sequence's own rail (the editor's was deleted, not wired), with live Quality and Baselines panels and disabled stubs for the rest. ~~**No** drag-to-reorder or per-panel visibility~~ **Both landed 2026-09-23**: drag an icon to reorder (pointer events, not HTML5 drag, so the Tauri window's file-drop handling cannot eat it; a drop line shows where it lands); right-click the rail for a tick-list of every panel and *Reset the rail*. All through `rail.reorder` / `rail.show` / `rail.hide` / `rail.reset`, arithmetic in `model/railOrder.ts`. ⚠ The stored order covers hidden panels too, so a panel shown again returns to its place; ids from a newer build are kept (invariant 8). ⚠ Driving found a drag released over another icon left the click-swallow flag set and ate the next real click — fixed |
| 3.5.6 | Nested menus | — | S | ✅ Import, Export, Baselines, Constraints, Scenarios, Panels, Timescale, Collapse-to-level, Column type |
| 3.5.7 | Themed tooltips on chrome | — | S | ✅ rail, toolbar, menu items, column headers, status bar. Per-cell hints stay native by design |
| 3.5.5 | Command palette (`Ctrl+Shift+P`) | `keymap.md` | S | ✅ every registered action, fuzzy match, params gathered from each action's own JSON Schema, guards honoured |
| 3.5.8 | **Workspace profiles capture the layout** (D11) | `plan.md` D11 | M | 🟡 workspace profiles capture rail (its dragged ORDER and per-panel visibility, 2026-09-23), menus, dock and the app toolbar's shown/hidden; the two built-in views ship; General ▸ Profiles authors them. ⚠ The rail and View ▸ Panels now genuinely share one resolver — [notes](ROADMAP_NOTES.md#row-3-5-8) |

**Gate:** every built capability is reachable without knowing a keyboard shortcut.
**Met** for file, edit, insert, schedule and view — import, baselines, save-as and
the quality check were all built and unreachable before this phase.

## Phase 4 — collaboration

| | Item | `spec.md` | Effort | Status |
|---|---|---|---|---|
| 4.1 | `sync-core` generalized to sheets *(servers repo)* | §13.3 | L | 🟡 **the entity key is generalized** (2026-07-28, merged to the servers repo's `main`): the room's storage moved out of `Room` into `LwwCollection<T>` — scope + entity id + LWW + tombstones — and the editor's markup room now runs on it … — [notes](ROADMAP_NOTES.md#row-4-1) |
| 4.2 | Sequence wire schema + `SCHEMA_VERSION` *(servers repo)* | — | M | ✅ both halves, 2026-07-28. — [notes](ROADMAP_NOTES.md#row-4-2) |
| 4.3 | Presence, live cells, conflict banner + restore | §13.3 | L | ✅ **Verified live two-peer sync against `Amalgative Server` (`0.2.7`) via `src/sync/liveServerParity.test.ts` and `src/sync/serverIntegration.test.ts`**: real `startSelfHostedServer` HTTP `/info` + WS join (`project:*`), mutual peer presence, disjoint cell convergence, same-cell LWW conflict + one-click restore, offline outbox reconnect replay, `@mention` comment fanout, SQLite-backed `sheetHistory`, and shared scenario share/unshare relay — complementing room creation/sharing (`collab.createRoom` / `PermissionsPanel` ✅) and offline refusal checks (`collab.connect` ✅). — [notes](ROADMAP_NOTES.md#row-4-3) |
| 4.4 | Comments, attachments, @mentions | §13.1–13.2 | L | ✅ §13.1 comments + mentions landed (`CommentsPanel`, row detail); §13.2 per-row file attachments landed (`attachment.ts`, `attachmentCount` columns, `RowDetailPanel`, grid paperclip badges & drag-drop, conductor `row.attachFile`/`listAttachments`/`removeAttachment`, and optional Cloud `/blobs` offload) — [notes](ROADMAP_NOTES.md#row-4-4) |
| 4.5 | Cell/row/sheet history, restore, audit export | §13.4 | M | ✅ **Complete local + SQLite room history, restore, pagination & CSV/JSON export**: local retention window (`history.retentionDays` under Advanced ▸ Data), `HistoryPanel` paginated `sheetHistoryReq` (`Load older history`, `hasMore`/`before` cursor), CSV & JSON audit exports, row/cell point-in-time restore, and deleted-row recovery — verified against live SQLite `sheetHistory` in `src/sync/liveServerParity.test.ts` — [notes](ROADMAP_NOTES.md#row-4-5) |
| 4.6 | Roles + permissions, **server-side** | §14.1 | L | 🟡 **The rules now REACH the server that enforces them (2026-07-31)** — `docs/hosting.md` §4a's admin API, open since 2026-07-28: `GET`/`PUT /admin/permissions` in the servers repo … — [notes](ROADMAP_NOTES.md#row-4-6) |
| 4.7 | **Dynamic views** | §14.2 | L | ✅ **Verified live two-peer Dynamic Views** (`src/sync/liveServerParity.test.ts` + `PermissionsPanel`): `PUT /admin/permissions` scopes recipient row filters, read columns (`columnIds`), and write columns (`editableColumnIds`) with zero roster leak and server-side refusal on excluded columns — [notes](ROADMAP_NOTES.md#row-4-7) |
| 4.13 | **Published read-only links** | §14.3 | M | ✅ **Verified end-to-end link minting, serving & revocation** (`src/sync/liveServerParity.test.ts`): `POST /admin/links` (`application/pdf` & `image/png`), public `/p/:token` fetch, and `POST /admin/links/revoke` immediate expiry — [notes](ROADMAP_NOTES.md#row-4-13) |
| 4.8 | Free viewers + editors-only metering *(servers repo)* | §16.4 | M | 🟡 **the METER landed 2026-07-30** (`172ceef`, 142 tests): the connect ticket carries the holder's role, `metersASeat` counts Editor rights and above … — [notes](ROADMAP_NOTES.md#row-4-8) |
| 4.9 | Notifications, digests, quiet hours | §13.5 | M | ✅ **In-app notifications centre, digests, quiet hours, unread rail badge (`[data-testid="rail-notifications-badge"]`), Schedule/Workflow filters, pending `workflowRequests` surface, click-to-jump, and quiet-hours toggle shipped in `0.9.x`** (external SMTP email delivery remains server-side) — [notes](ROADMAP_NOTES.md#row-4-9) |
| 4.10 | Self-hosted + cloud hosting for Sequence *(servers repo)* | §16.4 | L | 🟡 ⚠ this said ⬜ until 2026-08-11 while three server apps were already hosting Sequence's sheet rooms. — [notes](ROADMAP_NOTES.md#row-4-10) |
| 4.11 | Remote MCP endpoint, permission-checked *(servers repo)* | §15.5 | M | ✅ `POST /mcp` in `Amalgative Server` (`ws-host/src/remoteMcp.ts`, `self-hosted`) + Remote MCP client/probe in Sequence (`v0.9.4`) |
| 4.12 | **Per-reader row/column filtering** *(servers repo)* | §14.2 | L | ✅ **Verified live per-reader filtering & write gating against `Amalgative Server` (`0.2.7`)** (`src/sync/liveServerParity.test.ts` + server `permissionModel.test.ts`): `welcome` snapshot, live `sheetOp` stream, and cell mutations are narrowed server-side by the recipient's grant (`rows`, `columnIds`, `editableColumnIds`) — [notes](ROADMAP_NOTES.md#row-4-12) |

## Phase 5 — output and presentation

⚠ **§12 draws now.** A template plots to paginated vector output through a
pipeline that is separate from the screen renderer (`plan.md` A9): `output/draw`
is a display list of plain data, `output/scale` is the page's own timescale,
`output/plot` turns template + snapshot into pages, `output/svg` serialises them.
What is **missing** is stated per row below rather than left to a ✅ — in
particular there is **no designer** and no images or logos in the annotation
layer.
PDF landed 2026-07-27, with its font limit stated in 5.7 rather than implied.

| | Item | `spec.md` | Effort | Status |
|---|---|---|---|---|
| 5.1 | Output template model | §12.5 | L | 🟡 template, page sizes incl. — [notes](ROADMAP_NOTES.md#row-5-1) |
| 5.2 | Page/canvas setup incl. slide sizes, tiling | §12.6 | L | 🟡 pagination, fit-to-N-pages, tiling with match-line captions, split ratio, physical mm/day, collapse-to-level. ⚠⚠ **RETRACTED 2026-08-28 — THIS SAID *"No bleed/safe area, no index sheet, no necking"* AND ALL THREE ARE BUILT.** `output/template.ts` carries `bleed` and `safeArea` (`5452fca`), `showIndexSheet` plus a whole `output/indexSheet.ts` (`dfb9434`), and `neck: z.boolean().default(true)` with `model/necking.ts` **wired into `output/plot.ts`** (`02cd5c0`). ⚠ **`model/necking.ts`'s own note that *"the Gantt does not neck today"* is about the SCREEN renderer and does not contradict this** — §12.6 is output, and the plot necks. ⚠⚠ **`HANDOFF.md` named all three commits by number while this cell denied all three**, so two live documents disagreed flatly and neither gate could tell. **The status glyph is left unchanged deliberately** — these were the named gaps, not the whole row, and upgrading it needs evidence nobody has gathered |
| 5.3 | Style system: palettes, bar styles, typography | §12.7 | L | 🟡 palettes with data→colour mapping and print-safe/mono variants, bar shapes, progress and baseline rendering, five milestone shapes, four label slots, full typography, **editable from a settings panel** … — [notes](ROADMAP_NOTES.md#row-5-3) |
| 5.4 | Timescale tiers, period bands, curtain/highlight | §12.8 | M | 🟡 three timescale tiers, period bands, non-working shading, curtain and highlight — and §12.8's PROGRESS LINE now draws on the page as well as the screen — [notes](ROADMAP_NOTES.md#row-5-4) |
| 5.5 | Annotation layer, page- and row-anchored | §12.9 | L | 🟡 text, notes, callouts with leaders, arrows, lines, rects, ellipses, QR codes, and page logos/image stamps (`+ Logo` / `image` annotations with PNG normalisation, opacity, sizing, and PDF Image XObject embedding); anchored to page (as a **fraction**, so it survives a page-size change), to a row, or to a date; off-page anchors draw nothing; plus the generated legend. — [notes](ROADMAP_NOTES.md#row-5-5) |
| 5.6 | WYSIWYG layout designer | §12.11 | XL | ✅ an annotation on the preview can be CLICKED or `Shift+clicked` (multi-selected), DRAGGED to place with live snap guides (`Snap guides`), aligned (`Left`/`Center`/`Right`/`Top`/`Middle`/`Bottom`), and nudged — plus Output Designer V3–V5 controls (page `+ Logo` upload/replace/sizing, annotation bold/stroke-width/fill/custom-colour/duplicate, quick `Landscape`/`Portrait` toggle, and title block / legend band docking). |
| 5.7 | Paginator + PDF/PNG/SVG emitter | §12.11 | L | ✅ paginator, **SVG** (mm with a pixel viewBox), **PDF** (vector, multi-page, no dependency; verified by CoreGraphics parsing and rendering it) and **PNG** (rasterised FROM the SVG, not a fourth renderer). ⚠ PDF fonts are the standard 14, not the template's, and text is WinAnsi; PNG is the one part of `output/` that is not pure |
| 5.8 | Packs, snapshots, scheduled delivery | §12.3–12.4, §12.10 | L | 🟡 ✅ §12.3's SNAPSHOTS built 2026-09-24 (`next/snapshots`) — a report or dashboard frozen as its RESULT (never the query), numbered per source and never reused, named "<name> #N, data date D", opened read-only, compared (report rows by id and values by column name; dashboard widgets by id), exported (CSV / vector PDF from the frozen widgets and Gantt pages), and feeding dashboards' trend arrows and the S-curve's earned/actual history. Saved in the file (schema 7). ✅ §12.10's PACKS built 2026-09-24 (`next/packs`) — every component (cover, contents, narrative, programme, milestone map, look-ahead, report, dashboard, S-curve, quality scorecard, change register, appendices lettered), numbering across the pack, produced in one click and FROZEN as its finished pages (owner's ruling), exported as one PDF or a ZIP of one PDF per part. ⬜ §12.4 scheduled delivery waits for the servers repo (owner's ruling). |
| 5.9 | Two shipped template families | §12.12 | M | ✅ report (A3 tiled, print-safe, every row, baseline, hatched progress) and presentation (16:9, collapsed, one column, large type) — verified to produce genuinely different artifacts |
| 5.10 | Reports and dashboards | §12.1–12.2 | L | ✅ **Reports (`thisSchedule`, `allProjectSheets`, explicit `sheets`, `namePattern`), Dashboards (all 8 widget kinds, `activeSheet` & `allProjectSheets` cross-sheet rollups across sibling sheets via `dashboardData`, trend arrows against §12.3 snapshots), and Output Designer V2 (undo/redo stack, `.amout` export/import, shapes/QR, draggable arrow/line tips) shipped in `0.9.x`** |
| 5.11 | **Presentation mode (screen)** — collapse the Milestone Map's control rows (name/export, instruction line, underlay sliders) and hide empty-field hints ("Filter rows…", "New map name"), so a schedule shown to a room or captured for a slide is the schedule and not its editor | — (not yet in `spec.md`) | S | ✅ 2026-10-02 (`4014110`) — **Present** in the map, View ▸ Present milestone map and `map.present`; the control rows, status line and empty hints go and the map grows; markers are fixed while presenting; Esc or *Done presenting* leaves; per-session, not saved. Probe `tools/probes/milestone-map-presentation.steps.mjs`. ⬜ Re-capture the amalgative.com hero with it |

## Phase 6+ — the platform

| | Item | `spec.md` | Effort | Status |
|---|---|---|---|---|
| 6.1 | Resources, assignments, capacity heatmap | §7 | XL | 🟡 §7.7's **Owner**, §7.1's **pool**, §7.2's toggle, §7.3's **assignments** and a Resources panel all landed 2026-08-12, and **DCMA 10 runs**. **Capacity profiles gained an editor 2026-08-12**, which is what gives the over-allocation list anything to find — with no profile every resource is one full-time unit. ⚠ This cell said "No rate/capacity editor" while [its own notes](ROADMAP_NOTES.md#row-6-1) recorded rates gaining one the same day; a gap clause outlived the gap. ⚠⚠ **§7.4's duration TRIANGLE landed 2026-08-12** — the first thing in §7 to change a date. A row set to Fixed Work re-plans when its units change; Fixed Duration stays the default so nothing existing moved. ⚠ §7.3 gained **conductor actions** the same day (`resource.assign` and three others) — it had shipped with a button and no action, which invariant 9 exists to prevent. ✅ **§7.3's THREE assignment surfaces — "the grid cell, the detail panel, or drag from a resource list onto Gantt bars" — ALL EXIST as of 2026-08-21.** Assignment reached NONE of them that morning, happening through the Resources panel's own button, which §7.3 does not name. ⚠ The **grid cell** needed a column first: the `resourceAssignment` TYPE was declared and no column of it had ever existed, so the type was unreachable — `column.insert` refuses it as a singleton and the factory made none, while `assignmentLabel` had been formatting that cell since assignments shipped. §2.1 lists it ("Resource assignment | §7.3. Only where resourcing is enabled"); it now ships hidden, since §2.1 gates it on resourcing rather than calling it visible as §4.6 does for Scheduling. ⚠⚠ The **detail panel** is a NAMED EXCEPTION to §3.7, ruled by Luke: §3.7 says the panel is "showing" and §7.3 lists it as an assignment surface, and the code had been following §3.7. ⚠ The read-only rule's second justification — "a derived column cannot be written back (invariant 2)" — does not reach this case at all, because an assignment is AUTHORED and lives on the sheet. Exactly one field is editable. ⚠ All three run ONE decision (`assignmentFromCellText`), so a name refused in the grid is refused in the panel in the same words. All three are **add-only** and never parse the cell text back: the cell reads "A. Mason 100%, Crane 50%", a label, and parsing it is MS Project's Resource Names column, where a typo silently re-resources a row. Units, rates, sub-ranges and removal stay in the Resources panel. ⚠ Reading them everywhere took `plan.md` D21 stage 1 — one sheet-backed reader shared by the grid, the panel, the CSV, the XLSX and the plot. ⚠ §7.3's **date sub-ranges** gained an editor 2026-08-12 — and authoring them exposed a live overcharge in `engine/cost.ts`, which had costed every assignment over the whole row. ⚠ Still §7.5's heatmap and §7.7's My Work are **blocked on cross-project**, which is in *Beyond* — [notes](ROADMAP_NOTES.md#row-6-1). ⚠⚠ **§7.1's four per-kind attributes gained WRITERS 2026-08-20** — `leadTimeDays`, `unitOfMeasure`, `supplier` and `tags` were declared, persisted in every workspace and settable by NOTHING, found by sweeping all 367 schema fields for a code reference. A **Details** section on each resource, offered per §7.1's table (material: lead time, unit, supplier; equipment: lead time; person: skills; **crew: none**), plus `resource.setDetails` so an agent has the same reach. ⚠ The product had pointed at them twice while they could not be set — the panel's own note about a material, and `ResourceSchema`'s refusal saying *"Use lead time and unit cost instead"* |
| 6.2 | Levelling as an accept/reject proposal | §7.6 | L | 🟡 the engine and `schedule.level` landed 2026-08-12 — within-float by default, one undo step, unresolved conflicts named. The **Resources panel now surfaces both halves**: §7.6's over-allocated days, and the proposal as tickable moves through a **shared** `ProposalReview` rather than a second copy of the Scenarios one. ⚠ §15.2 keeps levelling desktop-only, so the browser shows the **refusal**, not the moves — [notes](ROADMAP_NOTES.md#row-6-2) |
| 6.3 | Cost, budget, cash flow, earned value | §8 | XL | 🟡 §8.2's **three cost sources**, seven of §8.4's columns and **§8.5's earned value** landed 2026-08-12. ⚠⚠ **§8.1's toggle was listed here as landed and had NO CONTROL until 2026-08-14**: `costingEnabled` was read in ten places and written nowhere but its own zod default of `false`, so no programme authored in Sequence could enable costing and **every figure in this row was unreachable** — EV answered "costing is not enabled", `costOfFor` returned a null reader, the Cost panel totalled nothing. ⚠ `CostPanel` had always said costing is "switched on in the Resources panel", pointing at a control that did not exist. ⚠ **This row already documents the identical failure for §8.5 one clause down** — a named-but-unchangeable formula — and shipped it again for §8.1. §1.9's cost weighting reached the rollup 2026-08-14; see 1.9. A cost displays in the grid, §3.7's panel and §12's page through one shared reader. EV reaches §3.7's panel and `cost.earnedValue`, each naming its EAC formula. ⚠ §8.5's "**selectable** formula" is selectable in the PANEL as of 2026-08-12, not only by an agent — it named a formula nothing could change until then, which is the gap-clause failure mode arriving inside a sentence that read as complete. The choice is deliberately not persisted; where a remembered one belongs is open. §8.3's **cost codes** landed too, with a **Cost panel** that authors them and splits a row across several. ⚠⚠ **AMENDED 2026-08-28:** this read *"No §8.6 change control — it needs a Budget column AND a change sheet, see the one-sheet ceiling"*. **§8.6 moved to Record**, which owns the change order and its change sheet, so neither is Sequence's to build; what Sequence owes is the **fragnet** read (row 6.4). ⚠ **Budget also moved** — §8.4's Budget, Committed and Actual are Record's now and are read here. ✅ Dashboard widgets (2026-10-02, `a922252`): Cost and Cost-and-schedule-performance tiles beside the S-curve, through one shared earned-value reader — [notes](ROADMAP_NOTES.md#row-6-3) |
| 6.3a | **Schedule of values + payment applications**, contractor and subcontractor | §8.8 | XL | ⬜ ⚠⚠ **CONTESTED — the one item deliberately NOT shed on 2026-08-28.** `Record - Product Spec.md` §5 describes a schedule of values too, and Record's own D7 is unresolved: *"until it resolves, Sequence §8.8 and Record §5 both describe a schedule of values and neither is wrong yet."* ⚠⚠ **The shed patch DID move this section and its own README said it must not** — *"Untouched — D7 is unresolved… Do not shed it on a guess"* — and the README is the NEWER file of the two. **§8.8 was held back at HEAD, byte-identical, pending Luke's ruling on D7.** ⚠ Original note stands: spec is a NOTE, not a specification — added 2026-07-28 with seven open questions, the first being whether it is Sequence's scope at all. Do not build from this row |
| 6.4 | ~~Change control~~ **→ Record** | §8.6 | — | ➡️ **MOVED 2026-08-28.** A change order is a commercial artifact that moves the contract sum — `amalgative_record/spec.md` §5.2, and Record is its only writer. ⚠ **Sequence keeps the FRAGNET**: it reads the approved time impact in days and decides what the programme becomes (§5.6), in a scenario first. Record says *"+4 days"* and never says what the programme becomes — *"if it ever did, the seam would be wrong"* |
| 6.5 | Automation: triggers, conditions, actions | §11 | XL | ✅ 2026-09-24 — every LOCAL action and every trigger but a form (owner's rulings); rules as sentences, order, on/off, run history with outcome filters, rule `Test` / `dryRun` preview (`automation.dryRun`), N-row pause, depth-3 chains, loops refused at save, catch-up asked on open; §2.2 row lock built with it; in-app update/approval request forms & dialogs wired (`automate.updateRequest`, `automate.approval`). ⬜ external SMTP email delivery (server obligation) |
| 6.6 | Update requests + approvals | §11.4 | L | ✅ In-app §11.4 update & approval request workflows (`WorkflowRequestDialog`, `AutomationPanel` queue, sequential/parallel routing, `automation.createRequest`/`respondUpdate`/`respondApproval`, `automate.updateRequest`/`approval`) |
| 6.7 | ~~Form builder + shipped record templates~~ **→ Record** | §10.1–10.4 | — | ➡️ **MOVED 2026-08-28.** Builder → Record §4.8, templates → Record §4.2. ⚠ §10.1's PRINCIPLE — *an RFI log, a submittal register, a punch list and a daily report are all the same thing* — is inherited **verbatim** as Record §4.1, deliberately: it is the single most valuable idea the split carries across |
| 6.8 | ~~**Document control**, transmittals, distribution~~ **→ Record** | §10.5–10.7 | — | ➡️ **MOVED 2026-08-28 — the largest single item in the split.** Record §2, §2.4, §2.5. ⚠ Record inherits the governing distinction unchanged: *document **control**, not document **storage***, and no folder tree |
| 6.9 | ~~**Markup consolidation**~~ **→ Record** | §10.8 | — | ➡️ **MOVED 2026-08-28** — Record §2.6. Redline writes markup geometry; Record holds status, assignee and due date, linked by id |
| 6.10 | **Time capture — SPLIT, not moved** | §9.4 | S | 🟡 ⚠⚠ **The first draft of the split said "§9 moves to Record" and that was WRONG — reading §9.4 moved the boundary.** Entry, crew entry, approval and export are a record of what happened on site → Record §4.7. **§9.4 *Feeding the schedule* STAYS**, retargeted to read **approved** hours from Record — unapproved hours are not visible, because approval is what makes an hour a fact. ⚠ Off / Suggest / Automatic is unchanged, and Automatic **never** writes % Complete (Physical): hours burned is not work done. ⚠ **Actual Cost is no longer written here** (Record §5.4, read); Actual *Units* stay, being a schedule quantity. ⚠ Where Record is absent this behaves as before the split (`Load sample` CSV helper seeded from sheet tasks) |
| 6.11 | Scenarios and what-if | §4.10 | L | 🟡 fork, diff and merge landed 2026-08-12, and the three Schedule ▸ Scenarios menu items dispatch at last. ⚠ Its blocker was §8's COST — the diff promises "date **and cost** movement". A **Scenarios panel** renders the diff as checkboxes — the first surface to do that for `engine/proposal.ts`'s shape, and since 2026-08-12 it renders it through the **shared** `ProposalReview` that levelling also uses. §4.10's "shared and commented on" needs §13.1 — [notes](ROADMAP_NOTES.md#row-6-11) |
| 6.12 | Impact, windows analysis, compression assistant | §5.6 | L | 🟡 §5.6's **compression assistant** landed 2026-08-12, unblocked by that day's own assignments and cost. ⚠ Cost to CRASH is deliberately not computed — §5.6 defines no crash model. ⚠⚠ **RETRACTED 2026-08-28: this also said *"and §7.4 is unbuilt"*, which row 6.1 of this same table contradicts** — §7.4's duration triangle landed 2026-08-12 and `engine/triangle.ts` implements Fixed Work / Fixed Duration / Fixed Units. **Two rows of one table, disagreeing, neither watched by anything.** ⚠ Whether that unblocks a crash cost is a separate question and is NOT claimed here. **Fragnet insertion** landed the same day, and an **Impact and recovery panel** surfaces all three. ✅ **Windows analysis landed 2026-10-02** (`0ff2787`, `schedule.windows.finish`): each pair of whole-schedule baselines is a window, the finish (or a chosen milestone) movement in working days is charged to the driving rows and sums to the total; baselines keep dates not links, so driving is traced on today's links — [notes](ROADMAP_NOTES.md#row-6-12) |
| 6.13 | Milestone Map + media anchors | §6.5–6.6 | L | 🟡 ✅ §6.5's MILESTONE MAP built 2026-09-23 (`next/milestone-map`) — a dock panel (View ▸ Milestone map, `Mod+6`) that draws the PRINTED PAGE as SVG, so screen and PDF are one layout. Milestones (engine `role`) and phases (summaries, as SPANS) sit ACROSS by their live dates and DOWN by the map's saved fraction; a drag or ↑/↓ moves a marker vertically only and `map.placeMarker` refuses an x or a date. Connectors a person draws, plus the schedule's own logic between shown markers — DASHED when it runs through rows the map does not show (§6.2's one meaning of dash). §12.9's annotation model reused whole (schema moved to `model/annotation.ts`). Saved on the sheet (`milestoneMaps`, schema 7). Prints to PDF/SVG/PNG, and a `milestoneMap` pack part prints it as laid out. ✅ §6.6's MEDIA anchored to ROWS (`sheet.media`), EMBEDDED in the file (owner's ruling) — capped at 10 MB per item, an over-size picture DOWNSCALED to fit, never refused for size; thumbnails on the map AND the screen Gantt, a full-size modal on click; UNDERLAYS on the map with scale, position and opacity. ✅ 2026-09-24: PDF PAGES through pdf.js (`pdfjs-dist`, Apache-2.0, owner's ruling) — a page picker, the chosen page rendered and stored as a picture under the cap, the PDF's own bytes NOT kept; pdf.js is its own lazy chunk and its worker a URL asset (bundle audit clean, 5.9 MB of 25), and in the notices. ✅ Pictures on the PRINTED Gantt (PDF/SVG/PNG and packs), placed by the SAME function as the screen's (`output/mediaBadges.ts`). ✅ The GANTT UNDERLAY — a view property (live view + saved views), anchored in TIME so it stays under its phase at any zoom and in print. ⬜ Draft renders (no transport — attach an exported render) |
| 6.14 | **Redline interop — SPLIT** | §16.1 | S | 🟡 ✅ **Stays:** opening a drawing from a task (a row links into Record's register, which opens it in Redline with deep `page` and `anchor` URL/desktop params), Draft `.amdpub` live-refresh (`refreshExisting` updates matching deliverable rows in place), and plotting the programme with layers — Gantt output (§12.11) is Sequence's own artifact. ➡️ **Moved 2026-08-28:** punch items pinned to drawings → Record §3/§4.3, markups-become-records → Record §11.2, register reconciliation → Record §2.3. ⚠ **The pin is an ANCHOR** — a durable reference to a place on a sheet that survives the sheet being reissued, *"a problem this section never solved"* |
| 6.15 | **Build** interop: element → task, live quantity link | §16.2 | L | ✅ DONE 2026-07-31 — end to end. — [notes](ROADMAP_NOTES.md#row-6-15) |
| 6.16 | Offline + queued sync | §15.4 | XL | 🟡 ⚠ **partly built, and the built part is already credited to 4.3** — `sync/transport.ts` holds A16's pending queues for ops and comments, replays them **as stamped**, exposes `pendingCount`, and `ConnectionState` carries `offline` … Plus `ConflictBanner` conflict search filtering and bulk `Keep all mine` / `Keep all theirs` resolution — [notes](ROADMAP_NOTES.md#row-6-16) |
| 6.17 | Schedule-interchange import and export | §17 | L | 🟡 **THREE OF §17'S FOUR CORE FORMATS ARE COMPLETE BOTH WAYS, AND THEY ARE IN THE BETA** — re-audited 2026-09-17. CSV, XLSX and MS Project XML each have an import AND an export; **XER has the export** (`file.exportXer`, 2026-09-14) and — ⚠⚠ **THE HOLD WAS LIFTED 2026-09-17 AND THE IMPORT IS BUILT** — an import on `next/xer-import`, DRIVEN through File ▸ Import ▸ Primavera XER…: a 91-row P6 programme on screen, WBS three deep, predecessors reading `44SS+…`, and the ENGINE scheduling it, with a fidelity report naming what was dropped. ✅ **LANDED ON `main` 2026-09-23 for `0.6.2`** — re-driven on the merged tree first, because the merge touched the menu wiring while the parser came through byte-identical. ⚠ Labelled **"XER…"** by format, like its Export twin: `primavera` is a watched mark and the first label would have been refused at the release cut. ⚠ The blocker's PREMISE was false: hours-per-day is `day_hr_cnt`, a column on the `CALENDAR` table, and two real P6 exports nine years apart read clean. ⚠ Still owed and owner-supplied: a `.xer` from a calendar whose day is not 8 hours, so `hoursPerDayOf`'s disagreement path stays argued rather than observed. ⛔⛔ **This row read "⬜ Not in the beta" with two clauses that were BOTH false**: the entries do not "dispatch to nothing" (every one resolves to a registered action with a real handler), and they do not "render only in a dev build" — `withBuiltOnly` drops an item whose action is **not registered**, so registering them is exactly what made them visible to testers. ⚠⚠ **A status row whose evidence clause is stale outlives the gap it describes**: the same ⬜-against-built-work direction as 2.6, found the same week. ⚠ `0.5.2 B`'s notes overstate in the other direction — *"interchange complete in all four directions"* — and that build is published; correct it in the next notes, never in a shipped entry. ▶ Original ruling, still true as scope: the 2026-08-18 decision scoped interchange out of the BETA, not out of the product. ⚠⚠ This row said "❌ NOT PLANNED — ruled out" for part of 2026-08-18 and that was WRONG twice over: a scope ruling does not belong in a status file (this one is status only — `spec.md` is the scope), and §17 specifies interchange in full while §17.2 argues for it on principle — "export is not a retention hostage". The 2026-08-18 ruling scoped it out of the BETA, not out of the product. ⚠ Its menu entries render only in a dev build: they dispatch to nothing, which is a reason to hide them from testers, not a reason to drop the row |
| 6.18 | Templates, column sets, workspace standards | §18.4 | M | ✅ **Settings ▸ Grid ▸ New sheets (`ColumnSetsSettings`), reusable `columnSet.*` actions, and `.amstd` Workspace Standards export/import (`standards.export`, `standards.import`, `model/workspaceStandards.ts` covering Column Sets, custom Named Styles, Workspace Profiles, and Output Templates) shipped in `0.9.x`** — [notes](ROADMAP_NOTES.md#row-6-18) |
| 6.20 | **Settings surface** — scope ladder, provenance, reset, no hidden settings | §18.1–18.2.1 | M | 🟡 built, and §18.1's WORKSPACE scope now resolves and is enforced — a locked value overrides the user. ✅ **Every setting has a reader (2026-10-02, `601d769`)**: measured 46, one unread (`grid.firstDayOfWeek`) now wired, and `settingsReaders.test.ts` fails the gate on any setting nothing reads. (This said "five of seventeen", true before 2026-08-31.) — [notes](ROADMAP_NOTES.md#row-6-20) |
| 6.21 | **Profiles** — a named bundle of settings + layout | §18.3 | S | ✅ mechanism 2026-07-28 (model/workspace.ts) and the two shipped profiles 2026-07-29 — §18.3's [OPEN] is answered and struck from §21. — [notes](ROADMAP_NOTES.md#row-6-21) |
| 3.13 | **Managing rules** — reuse, shadowing, disable, provenance | §3.8 | M | ✅ **Format Rule sets (`ruleSet.*`), `shadowSources` per-property shadowing provenance, conflict badge + one-click `Move above` priority reordering (`RulesPanel`), and custom Named Styles shipped in `0.9.x`** — [notes](ROADMAP_NOTES.md#row-3-13) |
| 6.19 | Global search, admin, retention, backup | §19 | L | ✅ search over the whole multi-sheet project (rows, comments, activity history, reports, dashboards, packs, snapshots, views, rules, milestone maps, linked documents, workspace rooms, settings), recent/saved searches, and automatic per-schedule backups with restore-as-new; scoped `amw_…` owner tokens & server history retention in v0.9.4+ |

## Multi-sheet & cross-project workspace (resolved in `0.9.x`)

<a id="one-sheet-ceiling"></a>

`sheetStore` now holds `sheets: Sheet[]` alongside `sheet: Sheet`, resolving the historic one-sheet ceiling for multi-sheet projects:

| Row | Multi-sheet capability | Status |
|---|---|---|
| 6.1 §7.5 | Resource capacity heatmap | ✅ `ResourceLoadPane` & `ResourceConflicts` support both active-sheet and `allProjectSheets` scopes |
| 6.1 §7.7 | **My Work** view | ✅ `MyWorkView.tsx` & `evaluateMyWork()` span all project sheets (`all`, `owner`, `assigned`) |
| **§4.4** | Cross-sheet predecessors (`Sheetname:12`) | ✅ `model/predecessorCell.ts`, `engine/bridge.ts` (`scheduleProject`), and `RowDetailPanel.tsx` author, resolve, and jump across sheets |

⚠⚠ **THE THIRD ROW WAS THE ONE THAT WOULD HAVE UNBLOCKED SOONEST, AND IT IS NO
LONGER SEQUENCE'S PROBLEM.** ⚠⚠ **BUT "what remains here needs CROSS-PROJECT" WAS
FALSE WHEN WRITTEN, AND SO WAS THE SENTENCE THAT FOLLOWED IT.** §4.4 is a
same-project driver, it is core scheduling rather than reporting, and **neither
this table nor `plan.md` §10.5 listed it** — a clause specified in `spec.md` twice
and enumerated in neither of the two documents that price the ceiling.

⚠ **And §12.1 is the WEAKER driver, not the surviving one.** Its own text sources
from *"every sheet in **this workspace** … so new **projects** are picked up"* and
asks for *"**portfolio** reporting"* — **that is cross-project, which §1.2 defers
to *Beyond*.** It belongs in the "needs cross-project" sentence rather than
opposite it.

✅ **So the near-term case for D20 is STRONGER than this said, not weaker** — it
rests on §4.4's cross-sheet logic. **Do not read the strike-through as the ceiling
lifting, and do not read §8.6's departure as having weakened D20.** Re-priced in
`plan.md` §10.5, where the cost is re-derived too: store read sites have grown
~121 → 157 while the decision sat parked.
⚠ Reading them as three separate gaps invites three separate half-builds over one
sheet; each would ship something calling itself cross-project that is not.

⚠⚠ **This now has an owner: `plan.md` §10.5, D20 — "what a Project is".** It is
PARKED with a recommendation, not decided, so nothing here is unblocked yet.
⚠ The finding worth carrying back: **A16 is already written about PROJECTS** —
"while a **project** is connected the room is authoritative" — and the room id is
minted `project:<id>` and then stored on `sheet.roomId`. So this is less an open
architecture question than code that never caught up with A16. ⚠ And §1.1 gives
Project the **calendar, data date, baselines and permissions**, all four of which
are fields of `Sheet` today; that, not the plumbing, is the decision content.

## Beyond

forensic delay analysis (§5.6) ·
native field app (§15.3) · multi-currency (§8.7) · cross-project logic (§1.2) ·
editable PPTX (§12.11) · payroll integration (§9.5) · SSO (§19)

---

## Forked and never wired — DELETED 2026-08-12

⚠ **Five modules had NO importer outside their own tests**, found by audit on
2026-08-11 and re-verified on 2026-08-12 (static imports, dynamic `import()`,
`package.json`, `index.html` and `vite.config.ts` — all zero). 716 lines.
**All five are now deleted, on the owner's instruction — and a SIXTH fell out
with them.**

⚠⚠ **`ui/shell/layouts.ts` was dead the moment `ShellContext.tsx` went**, being
its only importer. That is the deletion cascade the sweep is for: a module can
be alive solely because one dead module imports it, and removing the obvious
five is what makes the sixth visible. **Re-run the sweep after any deletion.**
It is the same supersession case as `layoutStore` — it called itself "the seed
of the serializable workspace layout (§18.3)", §18.3 was built in
`model/workspace.ts`'s `DockLayoutSchema`, and `LayoutPreset` was consumed by
nothing. ⚠ The sweep is now **dry**: only `main.tsx` (the entry point named in
`index.html`) and `vite-env.d.ts` (ambient types) have no importer, and both
correctly.

| Module | Lines | What it was |
|---|---|---|
| `ui/common/ColorField.tsx` | 161 | Deliberately forked from the editor, and said so |
| `ui/common/SizeSelect.tsx` | 176 | The same, with the same header |
| `ipc/bus.ts` | 175 | **SEVERED** from the editor fork — "the seed of the central conductor", which `conductor/conductor.ts` subsequently became |
| `ui/shell/ShellContext.tsx` | 135 | **SEVERED** likewise — it enumerated the editor's panels (`pages`, `redaction`, `stamp-collection`); Sequence's are in `ui/panels/panels.ts` |
| `ui/shell/layouts.ts` | 55 | Superseded, and orphaned by `ShellContext`'s removal — viewport layout presets, "the seed of the serializable workspace layout (§18.3)", which `model/workspace.ts` built |
| `state/layoutStore.ts` | 69 | Superseded — "the seed of the serializable workspace-profile layout (§18.3)", and §18.3 was built in `model/workspace.ts` + `state/workspaceStore.ts` |

⚠⚠ **This section previously said "Do not bulk-delete these", and that
instruction was OVERTURNED by the owner rather than ignored.** It is kept here
rather than erased, because the reasoning it gave was sound and the check it
demanded was worth running.

⚠ **The one check it required, run before deleting.** It asked whether
`workspaceStore` really covers everything `layoutStore` held. It does not — and
does not need to. Every field was a **Markups List or Pages panel** concept
(`markupsCollapsed`, `markupsHeight`, `pagesThumbSize`, `markupColVis`,
`markupColOrder`, `markupsSortCol`, `markupsSortDir`), and Sequence has neither
feature. `pagesThumbSize` and its siblings had **zero** references anywhere in
`src/`. So the question was the wrong shape: nothing had to cover that state,
because none of it was ever Sequence's.

⚠ The two "deliberately forked" components were forked-for-later and the later
never came — nothing imported them in the ten months since. The two severances
were awaiting a replacement shape that has since arrived under other names.
⚠ **`git` is the record.** Anything here is one `git show` away if a real need
for a colour picker or a size combobox appears; keeping 716 unreachable lines
against that possibility is what the module sweep exists to find.

⚠ Deleting `ColorField.tsx` and `SizeSelect.tsx` also removed two of the
dangling `SHARED_UI.md` citations. **Nine forked modules and thirteen source
files still cite it.**

✅✅ **`SHARED_UI.md` EXISTS AS OF 2026-08-29 — ruling G.** It is at the
WORKSPACE root (`../SHARED_UI.md`, beside `SHARED_ENV.md`), where `plan.md`
A11/A14/D7 and most of this repo's pointers already resolved. It is **GENERATED** by
`tools/shared-ui-index.mjs` and gated by `src/sharedUiIndex.test.ts`; the three
pointers that resolved somewhere else were corrected, and a dangling
`SHARED_UI.md` reference now fails the suite. ⚠⚠ **What was built is an INDEX,
not the divergence LOG the headers promise** — which file, from where, how far
apart, never *why*. The log was priced and refused: `tokens.css` has drifted by
thousands of lines from its origin, so a hand-written account of it is unwritable
and would be stale immediately. ⚠⚠ **AND THIS PARAGRAPH'S OWN "nine forked
modules" WAS RIGHT WHILE RULING G'S NOTE SAID EIGHT** — the note scanned `src/`
and missed `mcp-server/server.mjs`. **The answer was already in the tree.**

⚠ The paragraph below is the 2026-08-12 record that stood until then, kept for
its reasoning about counts. ⚠ Recounted 2026-08-12, because the
figure here was wrong and understated: **12 files under `src/` cite it and 16 in
all**, `plan.md` and `HANDOFF.md` among them, and **6 forked modules** carry the
header instructing the reader to "record divergence in `../../../SHARED_UI.md`
so the seam stays honest" — `Select`, `Tooltip`, `Toggle`, `ContextMenu`,
`themes.ts` and `tokens.css`. The old figures ("ten files",
"four modules") were counted once and never re-derived, which is this file's own
documented failure mode. ⚠ Two of the modules carrying that instruction were
deleted above, which is why the count moved. It is a **fourth** dangling
citation beside `CLAUDE.md`, `FAMILY_LOG.md` and `Luketodo.md`, and unlike those
three it is not on any list of known-missing documents. ⚠ **Do not invent it** —
a reconstructed divergence register would be a claim about which forked files have
drifted, which is exactly the fact nobody currently has.

## Settings — the plan, and what is done of it (2026-08-30)

Luke: *"the settings menu needs some work to be more usable/readable/surface
actual settings."* Measured from the running app, not from source.

**The diagnosis was three numbers.** General — the group Settings OPENED ON —
held four sections and **zero** settings, all four being bespoke surfaces. Of 17
settings only 12 did anything, and 9 of those 12 were in Collaboration, leaving
Interface with exactly one working setting. And the 15-item *Specified, not
built* list rendered under **every** section: on Interface, 378 characters of
settings followed by 1,998 of things that do not exist.

✅ **1 — Settings no longer opens on a group with no settings.** It opens on the
first group that declares one, so it self-corrects if General ever gains one
rather than hardcoding a group. §18.2.1 constrains the two-level SHAPE and never
constrained the entry point.

✅ **2 — The planned list is rationed, not deleted.** This group's planned
sections stay in place and in full; the rest go one disclosure away, including
the ones whose GROUP does not exist in the tree yet and have nowhere else to be
discovered. §18.2's *no hidden settings* is why the list exists and was never the
problem — the repetition was. **Measured after: 0.73×, from 5.29×.**

✅ **3 — `files.recentLimit` is a real setting**, in `General ▸ General`, which
§18.2.1 already specified as holding *"recent-file count"*. `PLANNED_SECTIONS`'
own note had identified the fix and nobody had done it: *"the list IS persisted
… what is needed is a field to make the cap authorable, not the persistence."*
Zero is a real value — a shared machine keeps no list.
⚠⚠ **THE SUITE SENT ME TO THE CLAUSE.** I invented a `General ▸ Files` section
and `settingsTree.test.ts` refused it: §18.2.1's table is parsed from `spec.md`,
and a section the clause does not name is the drift that produced *"Collaboration
▸ Room server"*. A second guard then refused the section being **both planned and
rendered**, so the planned row is struck on the Profiles/Server rule.
⚠ **This ADDS A SETTING PATH, so `surface.json` moved** — the first time in this
run of work. `release.mjs` refuses a PATCH release whose surface changed, so the
next release cannot be a patch. The tagged `0.5.0-beta.2` artefacts are unaffected.

⛔ **4 — The four `ai.*` rows are still a decision, not a default.** Agent shows
six rows of which four are inert, so the group is mostly theatre.
`SettingDef.unapplied`'s own docblock says *"removing it is also a legitimate
answer"*. Leave-marked is defensible; it should be chosen.

⛔ **5 — `theme.scale` IS NOT A QUICK WIN and was nearly recommended as one.**
Priced first: *"the chrome is sized in fixed pixels"* means **125 px literals in
`tokens.css` plus 323 inline `fontSize:` in `.tsx` — 448 sites.** A project, not
a fix.

⚠ **Still Luke's, and unchanged:** are `General ▸ Profiles` and `Shortcuts`
settings, or rail surfaces wearing a settings costume? ⚠ The code already argues
one half — `SettingSurface`'s docblock says *"General ▸ Profiles genuinely is not
a setting: a profile is a record a person creates… there is no dotted path to
point a control at."* So the mismatch is that §18.2.1 sanctions the bespoke
renderer for **Licence** alone while four surfaces now use it. **Amending the
clause is likelier right than moving the surfaces**, but it is a ruling.

## Cross-repo items

Rows marked *(servers repo)* land in `amalgative_servers`, not here, and
get their own commit and their own build gate. Design: [`docs/hosting.md`](docs/hosting.md).

## Open questions

`spec.md` §21 holds the behavioural ones; `plan.md` §10 holds the architectural
ones. Neither list is duplicated here — a third copy would be a third thing to
forget to update.
