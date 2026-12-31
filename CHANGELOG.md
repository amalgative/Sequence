# Changelog — Amalgative Sequence

Written for **testers**, not for developers: what changed for you, not which
module moved. `Removed` is never skipped — it is what justifies a major bump.

Versions are `X.Y.Z` with a channel suffix: **B**eta, **RC**, **R**elease —
`0.5.1 B`, `1.0.0 RC`, `1.0.0 R`. Every beta that reaches you is its own version
number, so the updater can always tell one build from the next. Versions
published before 2026-09-14 carry a trailing count (`0.5.0 B2`) and keep the
names they were published under. See `versioning.md`.

## Unreleased

### Added

### Changed

### Fixed

### Removed

---

## 0.9.52 — 2026-12-31
### Added
- **Closed-Loop Bid-Leveling Award Stamp**: Added **Stamp Awards** (`bid.stampAwardsToSheet`) in the Bid-Leveling studio to write `Awarded Bidder`, `Awarded Amount`, `Selected Split Award`, and `Apparent Low Bidder` onto the sheet in one undo step so companion takeoff apps can pull winning subcontractor awards back live.
- **6D Embodied Carbon (`UNIFORMAT II`) Preset, Title-Banner `.xlsx` Import & Dashboard KPIs**: Upgraded the `UNIFORMAT II Cost & Carbon Workbook` starter with low-GWP factors, `[Low-Carbon Alternate]#` toggle, `tCO2e` / `Low-Carbon Alt tCO2e` / `Carbon Intensity kg/$1k` KPIs, 2 VE scenarios, and a pre-seeded 6D executive dashboard; added `6D Embodied Carbon` summary strips to the `workbookSummary` widget (screen + PDF/SVG/CSV) and taught `.xlsx` import to preserve 1-cell Row-1 title banners as `Report Title` summary fields while keeping multi-column Row-2 headers and live `SUM` formulas intact.
- **CSI Bid-Day Division Board & 2D/3D Quantity Drift (`.amqty`) Importers**: Added **Import Bid-Day Board…** (`interop.importRedlineBidDayBoard`) and **Import 2D/3D Drift…** (`interop.importQuantityDriftReport`) in **Documents**, bringing multi-estimator CSI division ownership, collision alerts, and `synced`/`drifted`/`orphaned`/`unlinked` 2D-vs-3D reconciliation rows (with `2D↗` deep-link pills) directly into live workbook tabs.
- **5D/6D Matrix CSV & PDF Exports & Formatting Recipes**: Added **Export CSV** on Bid Leveling, **Export CSV** + **Export PDF…** (`spreadsheet.exportPdf` `reconciliation`) on 2D vs 3D Reconciliation, 3 one-click 5D conditional formatting recipes (**Scope gap / zero**, **2D/3D drifted**, **100% billed**), and 20-locale native translations.

### Changed

### Fixed

### Removed

---

## 0.9.51 — 2026-12-30
### Added
- **5D Executive Dashboards & Formula-Aware Widgets**: Dashboard KPI metrics, charts, and the new **5D Workbook & VE Summary** widget (`workbookSummary`) now evaluate live 5D formula columns, 5D Labor/Material/Equipment/Subcontractor cost splits, and VE Scenario deltas on screen and in vector PDF/SVG exports; the `5D Takeoff & CSI Unit-Rate Book` and `5D AIA G702/G703 Pay Application` templates now ship pre-seeded with a 1-click **Dashboard** button on the Formula Bar.
- **Live Suite Sync (`/mcp`) UI & Actions**: Added a **Suite Sync** tab in the 5D Workbook Analysis modal (and `interop.pushRemoteWorkbook` / `interop.pullRemoteSheet` actions) to probe Amalgative Server `/mcp`, push the active tab or all workbook tabs (`workbook.upsertTabs`), and pull typed snapshots (`sheet.readSnapshot`).
- **Real-Time Collab Sync for Sheet Summary & VE Scenarios**: Sheet Summary variables (`[OH&P %]#`, `[Retainage %]#`, `[Include Alt 1]#`) and saved VE Scenarios now replicate live across collaborators over wire `1.4.0` rooms.
- **Inline `2D↗` / `3D↗` Provenance Jump Pills & 5D Estimating AI Workflows**: Locked `markupId` and `elementId` cells now display inline clickable `2D↗` (Redline) and `3D↗` (Draft) deep-link pills; added **Audit 5D Workbook**, **VE Savings Plan**, and **Draft Pay-App Summary** one-click workflows in the AI Assistant panel.

### Changed
- **Formula-Aware Grid Totals Footer**: The sticky bottom column summary footer now evaluates live 5D formula columns (`Bid Price`, `Included Bid`, `Work Completed`, `Retainage`) accurately instead of reading raw formula strings.

### Fixed

### Removed

---

## 0.9.50 — 2026-12-30
### Added
- **5D Workbook & Spreadsheet Engine**: Expanded the formula library with `XLOOKUP`, `INDEX`, `MATCH`, `SUMIFS`, `COUNTIFS`, `AVERAGEIFS`, `ROUNDUP`, `ROUNDDOWN`, `CEILING`, `FLOOR`, `MOD`, `CLAMP`, and `RANK` for live cross-sheet CSI/UNIFORMAT rate-book lookups and estimating rollups.
- **Sheet Summary Variables, VE Scenarios & Goal Seek**: Added sheet-level named scalar/formula variables (`[OH&P %]#`, `[Retainage %]#`, `[Contingency %]#`, boolean `[Include Alt 1]#` toggles), persistent Formula Bar with `Ctrl+\`` Show Formulas and inline data-bars, Goal Seek solver, and named **VE Scenarios** side-by-side comparison with vector PDF export.
- **Pivot Matrix, Bid Leveling & 2D vs 3D BIM Reconciliation**: Added a multi-tab **5D Workbook Analysis** studio supporting 2D Cross-Tab Pivot tables, Subcontractor Bid Leveling (baseline comparison, scope-gap auto-plugs, >15% outlier flags, division award promotion to SOV/Schedule), and 2D Redline vs 3D Draft BIM quantity reconciliation with deep links (`amalgative-redline://`, `amalgative-draft://`).
- **6 AEC Non-Schedule Workbook Presets & Pay-App Roll-Forward**: Added starter workbooks for BIM Element Parameter Schedule (`DATALINK`/`SEQBIM`), BIM Model QA Punchlist (`MODELQA`), UNIFORMAT II Cost & Carbon (`ENERGYAUDIT`), Subcontractor Bid Leveling, 5D AIA G702/G703 Pay Application (with 1-click **Close & Advance Pay Period** archiving, vector PDF export, and **Record SOV…** certification handoff), and 5D Takeoff & CSI Unit-Rate Book.
- **Lossless Multi-Tab `.xlsx` Round-Trip & Grid Power Controls**: Full multi-tab `.xlsx` import and export preserving live cross-sheet `<f>` formulas, Sheet Summary preamble variables, and `<definedNames>`; added an accessible **Column Quick-Filter Popover** (distinct value picks & numeric/text operators), `Shift+Click` multi-column sort priority badges, and 1-click **Freeze** / **Clear Filter** controls in the Formula Bar.
- **Live Companion & Remote MCP Parity**: Added canonical `sheet.upsertGrid`, `workbook.upsertTabs`, and typed `sheet.readSnapshot` parity verified with cross-repo drift tests against Amalgative Draft, Redline, Record, and Server.

### Changed
- **Zero-Backcompat Canonical Remote MCP Client**: Simplified Sequence's Remote MCP client to target the canonical 5-tool `POST /mcp` contract directly without legacy cell-by-cell fallback loops.
- **Bundle Headroom**: Split `automation`, `findReplace`, and `dashboardInputs` out of `conductor-core` so all main chunks stay comfortably below the 500 kB ceiling.

### Fixed
- **CSI Code Import Preservation**: Prevented leading-zero and space-separated AEC codes (such as `"03 30 00"`) from being coerced into plain numbers during CSV/XLSX import.

### Removed

---

## 0.9.49 — 2026-12-30
### Added

### Changed

### Fixed
- **Unified Linux x86_64 & ARM64 Flatpak Build Pipeline**: Moved Linux `x86_64` CI onto `ubuntu-24.04` with a native `ubuntu:22.04` build container (matching `aarch64`) so `flatpak-builder` 1.4+ composes GNOME 50 AppStream metadata cleanly on both architectures while preserving `glibc <= 2.35`.

### Removed

---

## 0.9.48 — 2026-12-30
### Added

### Changed

### Fixed
- **Flatpak Build Stripping & GNOME 50 Runtime**: Disabled redundant post-build ELF stripping (`strip: false`, `no-debuginfo: true`) in `packaging/com.amalgative.sequence.yml`, updated to the supported GNOME 50 Flatpak runtime, and installed `elfutils` in Linux CI.

### Removed

---

## 0.9.47 — 2026-12-30
### Added

### Changed

### Fixed
- **Linux Arch & Flatpak Packaging and ARM64 Container Build**: Canonicalized relative output directories in `packaging/build-arch.sh` and `packaging/build-flatpak.sh` (with FUSE-free `APPIMAGE_EXTRACT_AND_RUN=1` extraction), and fixed the Linux ARM64 Ubuntu 22.04 build container in `.github/workflows/linux.yml` to pass the exact 3-part Node version via Docker `ARG NODE_VER` while preserving APT metadata for `appimage-licences.mjs`.

### Removed

---

## 0.9.46 — 2026-12-30
### Added
- **Linux x64 & ARM64 Flatpak, Arch, and ARM64 Native Bundles**: Expanded `.github/workflows/linux.yml` to a dual-arch matrix (`x86_64` on `ubuntu-22.04` and `aarch64` on `ubuntu-24.04-arm` inside a native arm64 `ubuntu:22.04` build container for `glibc <= 2.35` compatibility), producing signed `.AppImage`, `.deb`, `.rpm`, FUSE-free `.flatpak`, and Arch `.pkg.tar.zst` bundles for both architectures plus the `linux-aarch64.json` self-update feed.
- **Windows ARM64 Installer & Updater Feed**: Expanded `.github/workflows/windows.yml` to build and sign native Windows ARM64 (`aarch64-pc-windows-msvc` on `windows-11-arm`) NSIS `_arm64-setup.exe` installers alongside x64 `.exe`/`.msi`, publishing `windows-aarch64.json`.
- **Redline 5D AIA G702/G703 SOV & Addendum MCP Interop**: Added `interop.importRedline5dSov` (JSON, RFC-4180 CSV, and 3-tab `.xlsx` Bid Workbook import into Schedule of Values with CSI cost splits and automatic cost-code registration), **Import Redline 5D SOV…** buttons in **Cost ▸ SOV** and **Documents**, and desktop/HTTP MCP actions `sheet.readSnapshot`, `sheet.writeCell`, and `sheet.addRow` (supporting Redline Addendum Autopilot semantic delta columns).
- **Record 1-Click Job Packet (`.zip`) Import**: Added `interop.importRecordJobPacketZip` and **Import Record Job Packet (.zip)…** in **Documents** to import Amalgative Record job packets (`MANIFEST.txt` + rendered `.docx`/`.pdf` forms) idempotently with `recordDocumentId` provenance, `amalgative-record://open` deep links, days-of-cover tracking, and row attachments.
- **Large-Schedule Scale Benchmark (`tools/scale-bench.mjs`)**: Added a deterministic 1k / 5k / 10k-row benchmark and regression test covering CPM scheduling, Earned Value, 250-line SOV evaluation, Search Everything incremental indexing, and Record time-feed planning.

### Changed
- **Packaging & Install-Source Hardening**: Added `/lib/aarch64-linux-gnu` and FUSE-free `APPIMAGE_EXTRACT_AND_RUN=1` extraction to `tools/appimage-licences.mjs`, added a headless `hdiutil create` `.dmg` fallback in `.github/workflows/macos.yml`, and normalized Flatpak `/app/` / `FLATPAK_ID` installs to report `"package"` via `sequence_install_source` without modifying the vendored `updater.rs`.
- **Linear-Time Engine Performance**: Eliminated $O(N^2)$ row scans in `projectEarnedValue`, `evaluateSovSheet` / `resolveLinePhysicalPercent`, `planRecordTimeFeed` / `computeDaysOfCover`, and Record bundle cost-summary matching (10,000-row EV in ~8 ms, 250×10,000 SOV in ~18 ms).

### Fixed

### Removed

---

## 0.9.45 — 2026-12-29
### Added
- **Dual-Arch macOS CI (Apple Silicon + Intel)**: Switched `.github/workflows/macos.yml` from saturated `macos-latest` arm64 runners to a two-leg `macos-15-intel` cross-compile matrix producing both `aarch64-apple-darwin` and `x86_64-apple-darwin` unsigned bundles, `.dmg` installers, and signed updater feeds (`darwin-aarch64` and `darwin-x86_64`).
- **BCF 3.0 JSON Coordination Interop**: Added `parseBcf3JsonInput`, `interop.importBcf3Json`, and **Import BCF 3.0…** / **Pin BCF to Board…** controls in **Documents** — importing Amalgative Draft and Redline BCF 3.0 clash and issue topics idempotently by `BCF GUID` with companion `DocumentLink` references (`recordDocumentId: "bcf:<guid>"`) and optional **Design Board** card pinning with status/priority approval mapping (`revise` / `hold` / `approved`), plus a live cross-repo round-trip test against Redline's `exportPinsToBcf3Json`.
- **Search Everything — Design Board Indexing**: Added the `board` search facet indexing **Design Board** card captions/spec keys, callout/shape notes, section frame titles, and connector labels; clicking a hit switches straight into **Design Board** mode and selects the linked row when present.
- **QR Review Link Stamp on Plotted Gantt Title Blocks**: Added an opt-in **QR review link** toggle (`showQrReviewLink`) in **Output Settings** that stamps a safe `http(s)` vector QR review badge inside plotted Gantt PDF title blocks (shrinking title/provenance width so text never overlaps and rejecting unsafe URL schemes).
- **Amalgative Server v0.2.20 Parity**: Added the `record_workspace` deep-link kind (`amalgative-record://open`) to `authCallback.ts` and verified live `/open/resource?kind=record_workspace` and `/admin/record-portal-links` endpoints in `liveServerParity.test.ts`.

### Changed
- **Fast Targeted Mutation Sweeps**: Added `--test <spec>` and `--skip-gates` flags to `tools/mutation-sweep.mjs` (preventing partial sweeps from writing `sweptClean`) and closed boundary survivors across `interopBridge.ts`, `timeCaptureImport.ts`, `authCallback.ts`, and `suiteInterop.ts`.
- **20-Locale Parity & E2E Coverage**: Added native translations for `"Import BCF 3.0…"`, `"Pin BCF to Board…"`, and `"QR review link"` across all 20 locales, audited floating popover z-index stacking (all portalled pickers inherit `.uisel-popup` at `10000`), and extended `tools/e2e-smoke.mjs` to exercise BCF 3.0 import, **Design Board** pinning, and Search Everything board jump.

### Fixed

### Removed

---

## 0.9.44 — 2026-12-29
### Added
- **Amalgative Server v0.2.19 Parity**: Recognized the `record` service toggle (`GET /info.services.record` and `503` disabled-service messaging), `record_job` (`amalgative-record://open`) deep links, and outbound webhook events (`record.synced`, `record.portal.opened`, `record.portal.revoked`), plus **Open in Record** links on Record-linked documents and queued daily-log delays.
- **Record Delay TIA & Sandboxed Fragnet Modeling**: Added one-click **Model in TIA**, **Create Fragnet** (`interop.modelRecordDelay`), and **Open in Record** actions on queued Record daily-log delays in **Impact & Recovery** — modeling delays inside a sandboxed scenario fork without modifying live schedule rows and marking reviewed entries.
- **Record Import Summary & Milestone Preview**: Added a structured post-import summary card (Hours, Documents, Delays, Cost codes, unmatched items, and a direct **Review delays in Recovery** button) in **Documents** and **Time capture feed**, plus an in-panel **Preview Milestones** table with optional `jobDateKey` badges and one-click JSON export.
- **Native Select Regression Guard**: Added automated test coverage preventing raw native `<select>` elements across `src/ui/` and `src/render/`.

### Changed
- **Themed Dropdown Sweep**: Replaced all 59 raw native `<select>` controls across 23 panels, dialogs, and views with Sequence's themed, portalled `<Select>` control (adding optional group-heading support) for consistent dark/light appearance, z-index stacking, and Escape-key behavior.
- **Cold-Boot & Chunk Optimization**: Lazily split 16 conductor action handler modules into `src/conductor/impl/` along with heavy preset/export helpers (`conductor-core` reduced from `852 KiB` to `472.9 KiB`, `-44.5%`; every non-notices app chunk is now under `500 kB` with zero circular-chunk warnings).
- **20-Locale Parity**: Added native translations for all new Record delay modeling, summary, and milestone preview controls across all 20 locales.
- **Expanded E2E & Accessibility Audits**: Extended `tools/e2e-smoke.mjs` (`34` steps) to exercise the full Record export bundle -> import summary -> milestone preview -> Recovery delay queue -> TIA/fragnet workflow, and expanded `tools/a11y-audit.mjs` (`27` dark/light surfaces) to audit Documents, Recovery, Cost, Look-Ahead, and History rail panels plus `.uisel` right-edge overflow checks (`0` violations).

### Fixed
- **Baseline Test Guards**: Updated `automationRunner`, `qualityCheckSelection`, `qualityThresholds`, `resultSentence`, `identityWhole`, and `scenarioSameIdRoom` tests to match async lazy handlers and portalled `<Select>` rendering, and added boundary tests for `actualCost` aggregation, `work <= 0` fallback, `previousRemainingDuration`, and `record_job` deep-link validation.

### Removed

---

## 0.9.43 — 2026-12-26
### Added
- **Amalgative Record Live Interop Bridge**: Added full `SequenceExportBundle` JSON import (`Import Record bundle` in **Resources ▸ Time capture feed** and **Documents**): approved hours feed **Units % Complete** & remaining duration only (never **Physical % Complete**, with cost-code matching and proportional splitting), companion `DocumentLink` entries attach or update by `recordDocumentId`, daily-log delays queue in **Impact & Recovery ▸ Record delay review queue** (**Mark reviewed** / **Dismiss**, never auto-editing durations), and cost summaries populate locked read-only **Record Budget**, **Record Committed**, and **Record Actual** columns.
- **Record SOV & Milestone Proposals**: Added **Export Record Milestones** (`{ milestones: [{ id, name, date, jobDateKey? }] }`) in **Documents** and **Export Record SOV (JSON)** (`interop.exportSovHandoff`) in **Cost ▸ SOV** for side-by-side preview in Amalgative Record without overwriting accepted values.
- **Cross-Repo Record Drift Guard**: Added automated schema-parity and live round-trip tests against Amalgative Record's `src/ipc/sequence-bridge.ts`.

### Changed
- **20-Locale Parity**: Added native translations for all new Record interop controls across all 20 locales.

### Fixed
- **Welcome Tour E2E Stability**: Hardened the first-run welcome tour dismissal wait (`[data-tour-skip]`) and AI Studio Workflows panel retry in `tools/e2e-smoke.mjs`.

### Removed

---

## 0.9.42 — 2026-12-24
### Added
- **Draft Submittal ZIP Import & Sequence Review Package ZIP Export (`amalgative-submittal-package` v1)**: Import Draft submittal/permit `.zip` packages into the Documents Register or pin straight to the Design Board, and export round-trip Review Package `.zip` archives (`manifest.json`, `sheets-index.csv`, `submittal-log.csv`, `finish-schedule.csv`, Transmittal Cover PDF, and composed Design Board sheets PDF).
- **`.amspec` & `SpecManifest` Interop**: Import Draft/Record `.amspec` and `SpecManifest` JSON files into the Documents Register and workspace Material & Finish Library (including directly via the Materials drawer).
- **Design Board Pin-Up Grid Arrange & Aspect-Ratio Presets**: Added `Grid 2×`, `Grid 3×`, `Strip`, and conditional `Ungroup` to the multi-select bar, plus `16:9`, `3:2`, `4:3`, `1:1`, and `Free` card aspect presets in the Reframe & Rotate bar and card context menu.
- **Presentation Deck Slide Overview (`G`)**: Press `G` or click **Overview** during a client presentation to open a responsive grid of enabled slides and jump directly to any slide.
- **Opt-In QR Review Links on Title Blocks & Handouts**: Optional safe QR review link stamp on Sheet Composer title blocks (`Include QR review link`) and Client Handout covers when connected to a live room.

### Changed
- **Hardening & Test Coverage**: Burned down all remaining open mutation survivors (`15 -> 0`), expanded the Playwright E2E gate to 33 steps, and kept 20-locale parity across all new UI copy.

### Fixed
- **Design Board Ribbon Select Clipping**: Fixed 1px bottom descender clipping on `"Arrange: Masonry"` in the Design Board ribbon (`line-height: 1.25`) and removed duplicate nested selection buttons from the PDF page picker dialog.

### Removed

---

## 0.9.41 — 2026-12-24
### Added
- **Amalgative Server `v0.2.17` Live Service Toggle Awareness**: Parsed `services` and `mailIntegration` from `GET /info`, added disabled-service warnings in **Permissions ▸ Room** (`Check server`), and disabled Calendar's **`CalDAV`** and Resources' **`Copy CardDAV`** buttons with an explanatory tooltip when `mailDav` is toggled off on the server.
- **Server Webhook Event Parity**: Added `mailshare.revoked` (`v0.2.15`) and `service.toggled` (`v0.2.17`) to `SERVER_WEBHOOK_EVENTS` and human-readable notification labels.

### Changed

### Fixed
- **Friendly `503 service disabled` Errors**: Updated Remote MCP (`callRemoteMcp`), `serverAdmin.ts` (`refusalText`), and `serverInfo.ts` (`jsonRequest`) to parse plain-string `503 { error: "service disabled", service }` payloads cleanly, naming the disabled service and pointing to `/admin ▸ Services`.

### Removed

---

## 0.9.40 — 2026-12-22
### Added

### Changed

### Fixed
- **Public Snapshot Hygiene**: Replaced RFC 1918 and subdomain test literals in LAN discovery and QR invite unit tests with RFC 5737 (`203.0.113.42`) and `example.com` documentation fixtures.

### Removed

---

## 0.9.39 — 2026-12-22
### Added
- **LAN Server Discovery (`Scan LAN`)**: Pure-Rust RFC 6762 mDNS scanner (`_amalgative._tcp.local`) for desktop plus fast loopback `:8788` `GET /info` probing, exposed via a one-click **`Scan LAN`** button on the Start Screen.
- **Amalgative Server `v0.2.14` Suite Parity**: Added read-only **`CalDAV`** (Calendar `Export` ribbon) and **`Copy CardDAV`** (Resources panel) subscription URL helpers, `GET /me/spaces` support, and `sign_request` / `mail_thread` cross-app deep links (`amalgative-mail://`).
- **SVG QR Invite Cards**: Pure-TypeScript vector QR Invite Card generator with credential/token refusal guard and **`QR Invite…`** dialog in Permissions ▸ Room (saving via native/web `saveArtifact`).
- **Portable `.ambrand.json` Studio Brand Kits**: Export and import workspace Studio Brand Kits in Settings ▸ Output ▸ Templates via `.ambrand.json` bundles.
- **Design Board Mixed-Selection Align & Distribute**: Unified **Align** and **Distribute** across mixed selections of cards, shapes, swatches, and callout pins.
- **Expanded CI Coverage & Scale Benchmarks**: Added 1,000-row Calendar & Network scale benchmarks (`scalePerf.test.ts`), expanded Playwright E2E to **30 steps** (including Kanban `1280×800` & `1100×800` ribbon stability and narrow-viewport popover checks), and expanded WCAG 2.1 AA `axe-core` audit to **17 surfaces** (adding Kanban dark & light).

### Changed
- **20-Locale Parity**: Synced 11 new UI phrases natively across English and all 19 locale bundles.
- **Release Roster Cleanup**: Moved `sequence.plot` from `partial` to `shipped` now that CJK OpenType CFF (`/FontFile3` / `CIDFontType0`) vector PDF output ships.

### Fixed
- **Kanban Ribbon `Fields` Popover**: Portalled the `Fields (N)` picker to `document.body` using `.uisel-popup` so it never clips inside narrow (`<= 1180px`) scrollable ribbon trays and closes cleanly on `Escape` without dismissing the Board panel underneath.
- **Desktop Artifact Downloads**: Routed QR Invite SVG and `.ambrand.json` exports through `platform/exportFile.ts` (`saveArtifact`) so Tauri desktop builds open the in-app save chooser rather than dropping `<a download>`.

### Removed

---

## 0.9.38 — 2026-12-22
### Added
- **Design Board Multi-Select Bar (`Match Both`, `Front`, `Back`)**: Added one-click **Match Both** (width and height), **Front**, and **Back** buttons directly in the multi-selection bar.
- **Calendar ISO Week Numbers & Clickable Overflow**: Added a persisted **`Wk #`** ribbon toggle showing a `28px` ISO week-number gutter aligned cleanly with task bars, and made rows inside the `+N more` overflow dialog clickable to jump straight to that task on the calendar.
- **Kanban Persisted Collapsed Lanes**: Collapsed lanes and swimlanes now persist per sheet across reloads and sheet switches (resetting cleanly on sheets with no saved state).
- **28-Step CI E2E Smoke Suite**: Permanently locked narrow-viewport (`1100×800`) ribbon stability, Design Board & Network mini-map `Fit`/`100%`, Design Board layer shortcuts, Calendar Month/Week drag-create, week numbers & anchor persistence, Kanban `Shift + wheel` zoom & collapsed-lane persistence, Start Screen Cloud offline helper, and `File → Close` into CI.

### Changed
- **Arrow-Key Nudge Undo Coalescing**: Rapid arrow-key nudges on Design Board now commit as a single undo step after a brief pause, and `Ctrl/Cmd+Z` discards an uncommitted nudge burst immediately.
- **20-Locale Sync**: Added 9 new UI phrases natively across English and all 19 additional locale bundles.
- **CI Hygiene**: Upgraded `web-deploy.yml` to `actions/upload-pages-artifact@v5` and `actions/deploy-pages@v5` to clear the Node 20 deprecation warning.

### Fixed
- **Pin-Up Compare Image Framing**: Switched card previews in Side-by-Side Pin-Up Compare from `cover` to `contain` so architectural drawings and bottom captions are never cropped.
- **Schedule & Milestone Map Ribbon Wrapping**: Removed redundant inline `flexWrap: "wrap"` overrides on Schedule's ribbon tabs/tray and compacted Milestone Map's inline unsaved hint so ribbons stay strictly single-row (`0px` height jump) even at `1100×800` with rail panels open.
- **Calendar Circular Chunk Fix**: Inlined persisted week-number helpers in `calendarViewStore` to remove a `state → render` circular chunk warning.

### Removed

---

## 0.9.37 — 2026-12-22
### Added
- **Mini-Map Quick Zoom Controls (`Fit` / `100%`)**: Added one-click **Fit** and **100%** buttons directly in the Design Board and Network floating mini-map headers.
- **Design Board Multi-Select Z-Order & Layer Shortcuts**: Added unified multi-select reordering (`moodboard.reorderZ`) across cards, swatches, shapes, and callout pins preserving relative stack order, plus keyboard layer shortcuts: `]` (bring forward), `Shift + ]` / `Ctrl/Cmd + ]` (bring to front), `[` (send backward), and `Shift + [` / `Ctrl/Cmd + [` (send to back).
- **Calendar Month & Week Power Polish**: Added **`+N more`** overflow pills opening a full task-list dialog on dense Month days, **drag-across-days** creation for multi-day tasks (measuring working days inclusively with inline rename on release), and **per-sheet remembered anchor dates** across sessions.
- **Start Screen Cloud Projects Offline Helper**: Added an explanatory tooltip and inline helper text on the **Cloud Projects** button clarifying that connecting an Amalgative Cloud server is optional and local `.amsq` files always work offline.

### Changed
- **20-Locale Translation Sync**: Synced 16 new UI strings natively across English and all 19 additional locale bundles.

### Fixed
- **Narrow-Viewport Ribbon Height Stability**: Tightened default ribbon padding and switched narrow panes (`<= 1180px`) to single-row horizontally scrollable ribbon tabs and trays (`0px` height delta across Design Board, Schedule, Network, and Calendar at both `1280×800` and `1100×800`, keeping desktop dropdowns unclipped).
- **Calendar Task Creation Pinning on Auto-Scheduled Sheets**: Fixed drag-create and quick-add on auto-scheduled sheets so newly created tasks are pinned to the chosen start date (using the default drag constraint, or switching to manual mode if placed before `projectStart`) instead of snapping back to `projectStart` and hiding the inline rename input.

### Removed

---

## 0.9.36 — 2026-12-22
### Added
- **File → Close (`file.close`)**: Added **Close** to the File menu (and macOS system menu) to close the current schedule cleanly—disconnecting any active collaboration room, prompting before discarding unsaved changes, returning to the Start Screen, and disabling automatically when no document is open.
- **Design Board Mini-Map & Panning Controls**: Added a toggleable floating **Mini-map** on Design Board with accurate union-bounds framing (zero clipping), click-to-jump, and smooth pointer-drag on the viewport frame, plus a **Pan** ribbon toggle, **Space + drag**, middle-mouse / **Alt + drag**, and arrow-key panning (and drag-panning in Kanban mode).
- **Shift + Scroll Wheel Zoom**: Hold `Shift` (or `Ctrl` / `Cmd`) while scrolling to zoom cursor-centered in Design Board and Network, scale lanes in Kanban, and grow/shrink day cards in Calendar (handling platform `deltaX` remapping).
- **Adjustable Calendar Month Day Cards**: Raised default Month day-card height to `112px` with persisted `- / px / +` ribbon controls, draggable bottom-edge week-row resize handles, and `Shift + wheel` sizing.

### Changed

### Fixed
- **Network & Design Board Mini-Map Clipping and Toggle**: Fixed Network mini-map aspect-ratio letterboxing and union-bounds calculation so off-edge nodes and the viewport box are never cut off, added a close `×` button and persisted **Mini-map** ribbon toggle, and enabled dragging the viewport frame smoothly alongside click-to-jump.
- **Design Board Z-Order & New Items on Top**: Unified z-order across cards, swatches, shapes, callout pins, and frames (`Bring to front`, `Bring forward`, `Send backward`, `Send to back`) with dense `1..N` compaction so bringing an item to the front reliably out-stacks swatches/shapes/pins, sending to back places it behind all foreground items, and every newly created item spawns on top.

### Removed

---

## 0.9.35 — 2026-12-19
### Added

### Changed

### Fixed
- **Calendar & Kanban Ribbon Height Stability on Narrow Panes**: Truncated shortcut hint labels inside the Calendar `Export` tab and Kanban `Cards` tab to a single line with full hover tooltips so wider system fonts or open rail drawers never wrap the ribbon tray onto a second row.

### Removed

---

## 0.9.34 — 2026-12-19
### Added
- **Output Preview Folder-Tab Ribbon**: Converted the Output Preview toolbar into a persisted 4-tab opening folder-tab ribbon (`Page` · `Annotate` · `Layout` · `Export`) with rounded page dimensions (`419.9×297 mm` for A3).
- **Sheet Composer V4**: Added pure-vector **North Arrow**, **Graphic Scale** (`0 / 4' / 8' / 16'`, `SCALE: NTS`), **Submittal Stamp** (`FOR CLIENT REVIEW`, `PRELIMINARY`, `ISSUED FOR PERMIT`, `ISSUED FOR CONSTRUCTION`), and drag-and-drop sheet reordering with live SVG preview and PDF export.
- **Amalgative Cloud Hub, Pairing & Self-Serve Org/Billing (`Server v0.2.13` / `Cloud v0.1.0`)**: Added the Start Screen **Amalgative Cloud** bar (`Cloud Projects`, `Links` with validated `Open in App` / `Open Web` hub links, `Join Room`, and `Pair Server…`), cross-app deep-link discovery and **Copy deep link** on rooms, desktop launch URI handling (`amalgative://` / `amalgative-sequence://` on Tauri + web query-string handoff), a live **Cloud live feed** in Notifications with category filters (`Draft`, `Sign Requests`, `Uploads`, `Other`) and 7 Server v0.2.13 webhook event titles, org-owner self-serve controls (`Load Org`, inline rename, project create/delete, `Billing Portal`, `Upgrade / Checkout`), and one-click **Open Permissions** on live presentation role-refusal hints.
- **Interchange Stress Tests & Quality Gates**: Added 3-tier WBS AEC stress round-trip tests for XER and Schedule XML, zero-width Gantt curtain/highlight boundary tests, zero remaining open mutation survivors in `src/`, dual-theme accessibility checks across 15 surfaces (`Calendar` and `Network` added, `0/0/0/0`), ribbon height-stability E2E checks (19 steps), and 44 new phrases across all 19 non-English locale bundles.

### Changed
- **Zero-Height-Jump Ribbons**: Locked tab, tray, group, button, select, and date-input heights across all ribbons so flipping tabs keeps exact `0px` height variance at `1280×800`.
- **Start Screen Scrolling Polish**: Centered Start Screen layout now scrolls cleanly on shorter viewports (`1280×800`) so the header never clips when `Pair Server…` or `Cloud Projects` is expanded.

### Fixed
- **Rust Build Warning**: Marked test-only `read_heads` in `src-tauri/src/commands/fonts.rs` with `#[cfg(test)]` so `cargo check` compiles with 0 warnings.
- **Live Docs Audit**: Fixed `doc-audit.mjs` `.tsx` path matching and stale live-region export path references (`0` drift findings).

### Removed

---

## 0.9.33 — 2026-12-19
### Added
- **Unified Opening Folder-Tab / Flag Ribbon Across All 11 Views (`RibbonIcon`, `tokens.css`)**: Grouped toolbar controls into calm, single-row tabbed trays with architectural SVG icons, active count badges, roving keyboard tab navigation (`ArrowLeft` / `ArrowRight` / `Home` / `End`), seamless open-folder tab-to-tray merging with a top accent flag bar and downward caret, remembered collapsed-tab highlights, and persistent per-view tab/collapse state across **Schedule** (`Timeline` · `Analysis` · `Format` · `Tools`), **Kanban** (`Organize` · `Filter` · `Cards` · `Export`), **Design Board** (`Canvas` · `Create` · `Review` · `Export`), **Network** (`Layout` · `Filter` · `Style` · `Export`), **Calendar** (`View` · `Filter` · `Export`), **Milestone Map** (`Map` · `Markers` · `View` · `Export`), **Dashboard** (`Filter` · `Layout` · `Export`), **My Work** (`Filter` · `Export`), **Report** (`Filter` · `Export`), **Snapshot** (`Actions` · `Export`), and **Scenario Compare** (`Versions` · `Export`).
- **20-Language Localization**: Added native translations across all 19 non-English locale bundles for 77 new ribbon labels and group captions.

### Changed
- **Compact Single-Row Design Board `Export` & Instant Theme Switching (`MoodboardView`, `tokens.css`)**: Tightened Design Board **`Export`** tab labels so all three groups (`Sheets & PDF` · `Client & Finishes` · `Files`) stay on a single row at `1280×800`, and removed CSS background/color transitions on ribbon tabs and buttons so switching between Light and Dark themes snaps cleanly with zero lag.
- **Always-Reachable Primary Controls**: Pinned search, view/mode switchers, `Client View`, `Present`, `Undo`/`Redo` icon buttons, and collapse chevrons directly in Tier 1 while keeping `Resource load` (`Schedule`), `Fields` popover (`Kanban`), `New map name` (`Milestone Map`), person filter (`Calendar`), and status live regions (`Scenario Compare`) immediately mounted.

### Fixed
- **Dead CSS Cleanup (`tokens.css`)**: Removed the unused `.toolbar-divider` rule and dead inline button/cluster helpers in `Toolbar.tsx` and `CalendarView.tsx`.

### Removed

---

## 0.9.32 — 2026-12-19
### Added
- **Amalgative Server v0.2.12 Cloud & Pairing Client Parity (`cloudClient`, `serverInfo`, `authCallback`, `collabStore`, `workspaceCollabActions`, `NotificationsPanel`, `resultSentence`)**: Added `ServerInfo.connectUri` discovery, validated `parseConnectUri` / `extractConnectUriFromSearch` helpers (`amalgative://connect?url=…`), `src/sync/cloudClient.ts` (`fetchCloudMe`, `fetchCloudProjects`, `parseSseBuffer`, `subscribeCloudNotifications` over streaming `fetch` + `AbortController`), registered `collab.cloudMe`, `collab.cloudProjects`, and `collab.applyConnectUri` (with friendly `resultSentence.ts` entries), live Cloud SSE notification forwarding (`Cloud live` status pill in `NotificationsPanel`), and dismissible role-refusal hints when `__presentation__` ops are refused with `reason: "role"` (`PresentationDeckBar` and Pin-Up Compare).
- **Sheet Composer Title-Block Revisions Toggle (`SheetComposerModal`, `moodboardActions`)**: Added the **`Title-Block Revisions`** checkbox (`includeRevisions`, forwarded to `sheetComposer.exportPdf`) so the architectural `REVISIONS` mini-table toggles live in the SVG preview and exported PDFs.
- **19-Language Localization**: Added native translations across all 19 non-English locale bundles for 11 new Wave F and Wave G UI phrases.

### Fixed
- **Wide Studio Modals & Contrast (`SheetComposerModal`, `StudioPortfolioModal`)**: Opted both modals into `.modal-wide` (`820px` / `92vw`) so live SVG previews, controls, and the Executive Milestones table no longer clamp at `420px`, and converted Studio Portfolio approval counters (`A:`/`R:`/`H:`/`P:`) to high-contrast pastel pills (WCAG 2.1 AA `0/0/0/0` across all 11 dual-theme surfaces).
- **Design Board Swatch Editor, Material Library Drop & Layers Drawer (`MoodboardView`, `tokens.css`)**: Elevated active inline swatch editors (`data-moodboard-swatch-editing="true"` → `z-index: 30`) so sibling swatches never occlude `$/wk` inputs/Save/Cancel, widened `Lead (wks)` (`82px`), prevented Material Library **Drop** from overlapping existing cards, added a confirmation toast on **Flag Long-Lead**, improved hover pill contrast, and fixed right-edge clipping of Lock/Visibility buttons in the `240px` **Layers** drawer.
- **Presentation Deck Compact Single-Row HUD (`PresentationDeckBar`, `tokens.css`)**: Replaced the wide inline slide list with a compact current-slide **`Slides ▾`** button and moved secondary actions (`Follow`, `Auto`, `Touch`, `Edit Cover`, `Customize`, exports) into **`More ▾`** (`[data-deck-more-popover="true"]`), fitting the entire HUD cleanly in one `40px` row at both `1440×900` and `1280×800` with popovers anchored `14px` above it.
- **Light-Theme Kanban Lanes & Lazy Rail Panel Loading (`themes.ts`, `BoardView`, `App.tsx`)**: Synced `root.dataset.theme` in `applyTheme`, removed lagged background transitions on Kanban lanes so Light theme renders crisp white panels immediately, and added a `Loading…` Suspense fallback on lazy rail panels (fixing blank initial render on **Impact and recovery**).
- **General UI & Resize Safety (`Select`, `ContextMenu`, `StatusBar`, `projectPresets`, `PacksPanel`, `DocumentsPanel`, `AssistantPanel`)**: Guarded `contains(e.target)` calls with `instanceof Node` so window `resize` events never throw `TypeError`; clamped tall context menus inside the viewport; displayed the active sheet name instead of `Untitled •` in the status bar; centered the `CANAL FRONTAGE` preset SVG title; removed empty `( )` punctuation artifacts in **Report Packs** and **Linked documents**; replaced the native white Pack logo file input with a themed **`Choose logo…`** button; and updated **AI Assistant** to auto-collapse `Prompt templates` and render clean formatted headings/bullets.

---

## 0.9.31 — 2026-12-19
### Added
- **Sheet Composer V3 Layouts, Overflow & Revision History (`sheetComposer`, `titleBlock`, `waveDStudio.test`, `waveEStudio.test`)**: Added `stacked`, `twoColumn`, and `pinupGrid` sheet layouts with Finish Table multi-page overflow continuation (`(Cont.)` / `(Continued)`), card framing metadata pills (`cropZoom`/`rotation`), and a compact architectural title-block `REVISIONS` mini-table showing the last 3 Design Board revisions.
- **Interactive Client Handout V5 & In-Canvas Feedback Summary (`clientHandoutHtml`, `MoodboardView`, `moodboardActions`)**: Added the `finish-cost` table, embedded `composedSheetSvgs` with click-to-zoom lightbox, finish approval checkboxes (`Finish OK` summary counter), feedback JSON import hydrating Pin-Up Compare `compareVotes`, and a dismissible in-canvas client feedback summary banner after drag-drop or file-picker import.
- **Presentation Deck Live Indicator, Speaker Timer & Slide Jump Strip (`PresentationDeckBar`, `tokens.css`, `MoodboardView`)**: Added a `● Live` broadcasting indicator, Pin-Up Compare voter breakdown tooltips + **Reset**, a clickable elapsed Speaker Timer (`MM:SS`, click pause/resume, Shift-click reset), and a collapsible **Slides** jump strip popover.
- **Desktop Multi-Face `.ttc` CJK Font Enumeration (`src-tauri/src/commands/fonts.rs`, `font`, `faceStore`)**: Enumerates up to 32 faces inside `.ttc` OpenType font collections (`#<index>` fragment stripped safely in `font_read`), exposing `ttcFaceCount` and `splitFontFacePath`.
- **Large-Board Culling & 5,000-Row / 200-Card Stress Benchmarks (`moodboard`, `MoodboardView`, `scalePerf.test`)**: Added viewport culling (`MOODBOARD_CULL_THRESHOLD`, `isRectInViewport`, `filterVisibleMoodboardCards` preserving `selectedIds`) and end-to-end scale benchmarks covering 5,000-row CPM, 200-card/60-swatch Design Board culling, Finish Schedule CSV/XLSX export, and Sheet Composer multi-page PDF pagination.
- **Dual-Theme Full-Surface WCAG 2.1 AA Audit (`tools/a11y-audit.mjs`)**: Expanded automated `axe-core` auditing to 11 dark/light surfaces (Start Screen dark/light, Design Board dark/light, Pin-Up Compare modal, Sheet Composer modal, Studio Portfolio modal, Report Packs panel, Settings panel, Schedule/Gantt dark/light) — `0` critical, `0` serious, `0` moderate, and `0` minor violations.
- **19-Language Localization**: Added native translations across all 19 non-English locale bundles for all new Wave D and Wave E UI strings (`18` new phrases).

### Fixed
- **Pin-Up Compare Stamp Pill Contrast (`MoodboardView`)**: Updated approval stamp pill colors to high-contrast accessible pastel badges so WCAG 2.1 AA color-contrast checks pass across all audited states.

---

## 0.9.30 — 2026-12-19
### Added
- **Material Spec Cost / Lead Time / Supplier Rollup & Long-Lead Flagging (`materialLibrary`, `moodboard`, `finishSchedule`, `moodboardActions`, `MoodboardView`)**: Added optional `supplier`, `unitCost`, `unit`, and `leadTimeWeeks` fields across the Material Library, Design Board swatches, and Finish/FF&E CSV/XLSX exports (with subtotal & long-lead summary headers), inline swatch metadata editing (`$/wk`), a live budget/max-lead/suppliers summary strip inside the Materials drawer, and idempotent **Flag Long-Lead** (`moodboard.flagLongLeadOnSchedule`) creating/updating procurement tasks on the Schedule sheet in one undo step.
- **Interactive Presentation Live Markup & Quick Review Pins (`PresentationDeckBar`, `tokens.css`)**: Added **Markup** (full-viewport SVG highlighter overlay persisting via `moodboard.addStroke`) and **Pin** (quick-review popover persisting via `moodboard.addPin` to feed Meeting Recap) during client presentations.
- **Multi-Page Architectural Sheet Composer V2 (`sheetComposer`, `SheetComposerModal`, `sheetComposerModalStore`, `pack`, `PacksPanel`)**: Interactive modal to add/remove/reorder numbered sheets (`ID-01`, `ID-02`…, `11×17` / `ARCH D`), live SVG preview, project persistence (`moodboard.setComposedSheets` / **Save Set**), embedded PNG card thumbnails from attached imagery, **Sheet Composer** as a selectable **Report Pack** part (`sheetComposer`), and PDF export stamped with the Studio Brand Kit title block.
- **System CJK Font Discovery on Desktop (`src-tauri/src/commands/fonts.rs`, `faceStore`)**: Updated desktop font scanning to support valid standalone `OTTO` (with `CFF `) and large `ttcf` collections via `Seek`-based table reads (`head` and `name`) without loading full glyph tables.
- **Live Multi-User Presentation Presence, Pin-Up Voting & Suite Deep-Links (`presentationSync`, `bridge`, `collabStore`, `presentationDeckStore`, `PresentationDeckBar`, `suiteInterop`, `MoodboardView`, `DocumentsPanel`)**: Wired `PRESENTATION_SYNC_RESOURCE_ID` (`"__presentation__"`) end-to-end across `createSheetBridge`, `collabStore`, `PresentationDeckBar`, and Pin-Up Compare **Vote A / Vote B** tallies; added one-click **Open in Draft** / **Open in Redline** deep links on Design Board section frame headers and inside the Documents Transmittal form.
- **CI Accessibility Gate (`tools/a11y-audit.mjs`, `npm run test:a11y`, `gate.yml`, `local-gate.mjs`) & Expanded Playwright E2E (`tools/e2e-smoke.mjs`)**: Added automated WCAG 2.1 AA `axe-core` auditing across Start Screen, Design Board, Sheet Composer modal, Studio Portfolio modal, and Schedule/Gantt (`0` critical/serious/moderate/minor violations), wired `npm run test:a11y` into CI and local gates, and expanded E2E smoke coverage to 14 steps.
- **19-Language Localization**: Added native translations across all 19 non-English locale bundles for all new Wave A and Wave C UI strings (`37` new phrases).

### Changed
- **Startup Bundle Optimization (`vite.config.ts`, `App.tsx`, `updatePanelReachable.test.ts`)**: Grouped `src/conductor/` into a single cycle-free `conductor-core` chunk and lazy-loaded `UpdatePanel`, reducing the cold-start entry chunk `dist/assets/index-*.js` from `842.73 kB` (`254.96 kB` gzip) down to `165.96 kB` (`53.23 kB` gzip) with zero circular chunk warnings.

---

## 0.9.29 — 2026-12-18
### Added
- **Expanded Browser E2E Smoke & CI Gate Integration (`tools/e2e-smoke.mjs`, `.github/workflows/gate.yml`, `tools/local-gate.mjs`)**: Expanded Playwright smoke coverage to save Design Board revision snapshots and verify Portfolio / AI Studio Workflows / Transmittal controls, wired `npm run test:e2e` into both `gate.yml` and `tools/local-gate.mjs`, and fixed `releaseWorkflows.test.ts` script matching for digits (`test:e2e`).
- **Studio Brand Kit Logos in Architectural PDFs (`OutputTemplatesSettings`, `titleBlock`, `transmittalPage`, `meetingRecap`, `submittalIndex`, `moodboardActions`, `interopActions`)**: Automatically normalizes uploaded Brand Kit logos to PDF-embeddable RGB PNGs and stamps aspect-fit logos onto architectural title blocks, Letters of Transmittal, Meeting Recaps, and Submittal Package Indexes.
- **Design Board Interactive Drag-to-Reframe & Rotation Sliders (`MoodboardView`)**: Added **Reframe & Rotate…** mode on image cards with direct drag panning (`cropX`/`cropY`), live zoom (`1×–2.5×`) & rotation (`−15°..+15°`) sliders, **Reset**, and single-commit **Done**.
- **Studio Portfolio Executive PDF Export (`portfolioPage`, `portfolio.exportPdf`, `StudioPortfolioModal`)**: One-click **Export PDF…** inside Studio Portfolio generating an architectural 11×17 landscape summary with KPI cards, stacked Design Approval bars, executive milestones, cross-project resource load, and Brand Kit title block.
- **CJK OpenType CFF / TTC Vector PDF Emitter (`font`, `pdf`, `faceStore`, `cffPdf.test`)**: Added standalone `OTTO` (CFF) and `ttcf` collection parsing (`isCidKeyedCff`, `extractCffTable`) plus the `/Subtype /CIDFontType0` + `/FontFile3` (`/Subtype /CIDFontType0C`) vector PDF emitter path alongside TrueType, and updated custom font registration messaging for `.ttf`, `.otf`, and `.ttc`.
- **Live Revision Watch Thumbnail Refresh (`fileExplorerStore`, `FileExplorerPanel`, `milestoneMap`, `DocumentsPanel`, `interopActions`)**: When refreshing an outdated drawing/PDF revision from the watched folder, automatically re-renders page 1 of `.pdf` files (or uses updated image bytes) to refresh the linked Design Board card preview thumbnail in one undo step.
- **Round-Trip Transmittal Log Sheet (`interopActions`, `DocumentsPanel`)**: Added a `logToSheet` option (default enabled) on **Export Transmittal PDF** that appends each issued transmittal (`Transmittal #`, `Issue Date`, `To / Recipient`, `Purpose`, `Count`, `Included Sheets`, `Remarks`, `Status`) to a dedicated `"Transmittal Log"` sheet while keeping the user's active sheet unchanged.
- **19-Language Localization**: Added native translations across all 19 non-English locale bundles for all 6 new UI strings.

---

## 0.9.28 — 2026-12-18
### Added
- **Wave 1 — Studio Brand Kit, Auto-Palette, Material Library, Board Revisions & Card Framing**:
  - Added workspace **Studio Brand Kit** (`OutputTemplatesSettings`, `studioBrand`, `studioBrandStore`) storing firm name, default subtitle, primary accent, default sheet size, title-block footer, and logo — automatically inherited across Design Board PDF/SVG/PNG/PPTX plots, Report Packs, and HTML Handouts.
  - Added **Auto-Extract Palette from Image** (`paletteExtract`) in the Design Board card context menu to pull dominant hex swatches directly from dropped renderings or photos.
  - Added **Workspace Material & Finish Library** (`materialLibrary`, `materialLibraryStore`, Design Board **Materials** drawer & `+Lib` swatch button) with search, create, drop-to-board, delete, and JSON import/export.
  - Added **Design Board Revisions / Snapshots** (`MoodboardRevision`, **Revisions** drawer) with named checkpoint captures, restore (with undo), delete, and **Compare vs Live** inside Pin-Up Compare.
  - Added **Card Framing & Rich Markdown Notes** (`cropZoom`, `cropX`/`cropY`, `rotation` tilt/straighten, and interactive markdown checklist notes rendered inline inside note cards).
- **Wave 2 — Client Presentation & Suite Integration**:
  - **Interactive Client Review Handout V4** (`clientHandoutHtml`, `moodboard`): Added click-to-drop numbered feedback pins in the lightbox, **Option A vs. Option B** design direction voting, per-card preference pills, `version: 2` feedback JSON export, and drag-back import creating callout pins, preference comments, and approval stamps in one undo step.
  - **Live Meeting Recap Generator** (`meetingRecap`, `PresentationDeckBar`, `MoodboardView`): Export structured meeting recaps (Approved/Revise/Hold counts, open action items, comments, callout pins, and presenter slide talking points) as **Markdown** or **11×17 PDF**.
  - **Live Project Folder Sync / Revision Watch** (`suiteInterop`, `fileExplorerStore`, `FileExplorerPanel`, `DocumentsPanel`): Automatically detects newer file revisions in the watched project folder (`Rev A → Rev C`, `Rev 2 → Rev 10`), flags outdated drawings/links, and offers one-click **Refresh Rev** / **Refresh All** with timestamped history comments.
  - **Formal Transmittal Cover Sheet PDF** (`transmittalPage`, `interopActions`, `DocumentsPanel`): Generates an architectural Letter of Transmittal cover sheet with recipient metadata, **Transmitted For** purpose checkboxes, crisp vector QR code, itemized revision table, remarks, and receiver sign-off block.
- **Wave 3 — Tablet, Portfolio & AI Studio Workflows**:
  - **iPad / Touch Studio Mode** (`studioModeStore`, `App`, `tokens.css`, `PresentationDeckBar`, `MoodboardView`): Adds enlarged touch targets (`data-studio-touch="true"`), horizontal swipe navigation on presentation slides, two-finger pinch-to-zoom on the Design Board canvas, and one-tap site **Photo** capture.
  - **Multi-File Studio Portfolio View** (`portfolio`, `portfolioLoader`, `StudioPortfolioModal`, `DashboardsPanel`, `FileExplorerPanel`): Loads multiple `.amsq`/`.amseq`/`.json` projects side by side into executive KPIs, Design Approval status, upcoming milestones, and cross-project resource load (with Markdown copy & CSV export).
  - **AI Studio Workflows** (`aiStudioWorkflows`, `aiAssistantLoop`, `AssistantPanel`): One-click **Audit Design Board** (0–100 readiness score & missing stamp/key/caption findings), **Draft Cover Narrative** (grounded Report Pack summary inheriting Brand Kit), and **Propose SD → DD → CD → CA Schedule** from a project brief (works offline without external API keys).
- **Wave 4 — E2E Smoke, UI Scale Verification, Docs & 19-Language Localization**:
  - Added automated Playwright browser E2E smoke suite (`tools/e2e-smoke.mjs`, `npm run test:e2e`).
  - Verified `theme.scale` chrome-only scaling (`src/ui/uiScale.test.ts`).
  - Added native translations across all 19 non-English locale bundles for every new Wave 1–3 control.
  - Refreshed `ROADMAP.md`, `NEXT_SESSION.md`, and `RELEASE.md` to reflect `0.9.28`.

---

## 0.9.27 — 2026-12-18
### Added
- **Design Board Studio Suite (`moodboard`, `moodboardActions`, `MoodboardView`, `clientHandoutHtml`, `finishSchedule`)**:
  - Added **Smart Alignment Guides V2** with peer bounding-box snapping across visible cards, frames, shapes, and swatches, live equal-spacing gap hints with distance pills, a zero-delta click guard, and `Alt`-drag snap bypass.
  - Added **Side-by-Side Pin-Up Compare** (`Option A` vs. `Option B`) comparing Section Frames or individual cards with swap controls, cover galleries, swatches, callout pins, and one-click batch approval stamps.
  - Added **Quick Search & Approval Filter Bar** (`All · Approved · Revise · Hold · Unstamped · Spec Keyed`) with dimming, match count, and one-click **Focus**.
  - Added **Finish / FF&E Specification Schedule** export (`CSV` and styled `XLSX` via `moodboard.exportFinishSchedule`), **Design Board V6** actions (`Fit frame to contents`, `Mod+D` quick duplicate, and multi-select batch stamp/frame/tint controls), **grouping/nudging** (`moodboard.groupItems`, `moodboard.ungroupItems`), and **callout pin export parity** across PDF/SVG section pages, PPTX, and HTML Handouts.
- **Client Review Handout V3 & Client Design Review Pack (`clientHandoutHtml`, `pack`, `packPresets`, `PacksPanel`)**:
  - Enhanced the standalone HTML review handout with a gallery lightbox (`Prev`/`Next`, counter, `100%` zoom toggle), printable studio cover metadata, and **Copy Review Summary** Markdown export.
  - Added the `finishSchedule` pack part (with automatic sibling Design Board lookup on multi-sheet projects) and the **Client Design Review Package** pack preset combining Narrative, Design Board, Finish / FF&E Schedule, Executive Milestones, and Project Schedule appendix.
- **Executive Presentation Modes & Cross-View Studio Links (`Gantt`, `CalendarView`, `NetworkView`, `Grid`, `BoardView`, `QuickFilterBar`, `studioLinks`, `milestoneGates`)**:
  - Added **Client View** presentation modes with clean executive headers, phase/period legend chips, and clickable milestone gate strips across **Gantt** (`KEY GATES` in PDF/SVG title chrome too), **Calendar** (plus high-DPI `calendar.exportPng`), and **Network** (auto-pan/focus on selected milestone gates).
  - Added cross-view **Studio Link Badges** on Grid rows and Kanban cards for direct jumps to Design Board cards and Draft/Redline/PDF submittals, plus **Board-linked · Approved · Revise · Submittals** quick filter chips in both Grid/Gantt and Kanban.
- **Full 19-Language Localization**: Added native translations across all 19 non-English locale bundles for every new Design Board, Calendar, Network, Pack, and Cross-View Studio control.

### Changed
- **Faster Cold Startup (`vite.config.ts`, `resourceAutomationActions`)**: Split acyclic `store-core`, `state-core`, `updater-core`, `platform-core`, and `common-ui` chunks and dynamically imported `analyticsExport`, reducing the main startup bundle from `991.05 kB` to **`811.12 kB`** (`245.79 kB` gzip) with zero circular chunk warnings.

---

## 0.9.26 — 2026-12-18
### Added
- **Canal Branch Library Showcase Preset (`projectPresets`, `StartScreen`)**: Replaced the studio interior starter with the architectural **Canal Branch Library** showcase (`preset-studio-interior`), featuring a 3-sheet workspace (Paper Design Board with 3 section frames and 5 tall desert-modern material swatches, 60% DD Delivery Schedule, and Phase Kanban Board).
- **Presentation Deck Cover Editor & Architectural Title-Block Sheets (`PresentationDeckBar`, `pack`, `packPages`, `output/moodboard`, `moodboardActions`, `MoodboardView`)**: Added an inline **Edit Cover** popover (`[data-deck-cover-editor]`) directly inside the live Presentation Deck HUD, single-click lightbox image zoom during live presentation mode, `11x17 landscape` and `ARCH D landscape` sheet sizes, and an optional architectural sheet border + title-block stamp (`titleBlock: true`, quick export buttons for **PDF 11×17 (Title Block)** and **PDF ARCH D (Title Block)**).
- **Design Board Interaction & Framing Upgrades (`moodboard`, `moodboardActions`, `MoodboardView`, `clientHandoutHtml`)**: Added cursor-centered `Ctrl`/`Cmd` + mouse-wheel zoom on the Design Board canvas, per-card image focal-point controls (`imagePosition`: `center`, `top`, `bottom`, `left`, `right`) in canvas and HTML handout export, and automatic moving of contained unlocked cards, swatches, and shapes when dragging a section frame (hold `Alt` to move only the frame).
- **Suite Round-Trip Polish (`interopActions`, `tailActions`)**: Auto-tagged AEC sheet numbers and revisions when importing Redline markups, Redline takeoffs, and Draft `.amdpub` publish lists; added `target: "moodboard"` support on `interop.importRedlineTakeoff` to pin takeoff cards directly onto Design Boards; and added `preset` (`full`, `draft-bim`, `redline-4d`) metadata on `schedule.exportStatus` `.amsts` exports.

### Changed
- **Design Board Rename (`BoardView`, `MoodboardView`, `StartScreen`, `i18n`, `projectPresets`)**: Renamed user-facing **"Mood Board"** labels to **"Design Board"** across menus, toolbars, presets, command docs, and all 20 locales while keeping `.ammb` files and internal schema keys backward-compatible.
- **Unified Built-In Theme Palette (`themes`, `schema`, `settingsTree`, `ThemeSelect`, `StartScreen`, `NetworkView`)**: Standardized built-in themes to **Dark**, **Light**, **OLED**, and **Custom** across the Amalgative suite; legacy `"studio"` theme settings migrate automatically to `"light"`.
- **Network Diagram Foreground Pills & Loop Separation (`networkDiagram`, `NetworkView`, `tokens.css`)**: Moved connector edge labels onto a foreground pill overlay above task cards and computed non-overlapping curved offsets (`curveOffset`, `labelX`, `labelY`) for parallel and bidirectional loop edges in live views, SVG, PDF, and PPTX exports.

### Fixed
- **Drawing Revision Badge Parser (`suiteInterop`)**: Tightened short `r`/`v` prefix matching in `parseDrawingRevisionBadge` to require a leading digit (and stripped leading directory paths), preventing words like `"Reading Room"` from false-matching as `"Rev OOM"` while cleanly detecting sheet numbers like `"plans/A-201.amdr"`.

### Removed
- Removed the built-in `"studio"` (**Warm Studio**) theme preset (legacy saved configs automatically fall back to **Light**).

---

## 0.9.25 — 2026-12-18
### Added
- **Multi-Sheet Presentation Deck & Branded Cover Slide (`presentationDeckStore`, `PresentationDeckBar`, `reportPackSnapshotActions`)**: Auto-switches across multi-sheet projects between Mood Board, Design Schedule, Kanban Board, Milestone Map, and Executive Dashboard slides during live Client Presentation Deck playback and PDF/PPTX export, and adds an optional branded **Cover** slide (`data-deck-cover-toggle`) with project dates and studio logo.
- **Mood Board Client Review Stamps & Tall Material Chips (`moodboard`, `moodboardActions`, `MoodboardView`, `output/moodboard`)**: Added clickable/context-menu client approval stamps (**Approved**, **Revise**, **Hold**) synced cleanly to any `Status` column, plus a **Tall** gallery sample chip swatch layout (`layout: "tall"`) on canvas and PDF/SVG/PPTX export.
- **Client View Gantt Toggle (`studioModeStore`, `Toolbar`, `Gantt`)**: Added a **Client view** pill (`[data-toolbar-client-view]`) hiding dependency arrows and adding alternating soft phase background bands for clean client reviews.
- **Interactive Client Handout Export (`.html`) (`clientHandoutHtml`, `reportPackSnapshotActions`)**: Added `view.exportClientHandout` and **Handout (.html)** triggers in Presentation Deck and Mood Board export menus to save a zero-dependency interactive HTML package (cover header, swatch gallery, stamped lightbox cards, KPIs, and vector timeline SVG).
- **Start Screen Workspace Feel Switcher (`StartScreen`)**: Added a 2-way **Workspace feel** switcher (`Studio Creative` vs. `Full Scheduling`) directly on the Start Screen.
- **Luxury Studio Craft Pass (`MoodboardView`, `PresentationDeckBar`, `DashboardView`, `ActivityBar`, `studioThemes`)**: Added per-phase muted architectural color harmonization (`phasePalette`) across `applyStudioThemeToSheet`, realistic mid-project showcase preset progress, a floating bottom creation dock (`.moodboard-studio-dock`) in Studio mode, true zero-chrome Client Presentation Deck playback with non-overlapping top-flow Presenter Notes and auto-closed unused detail panels, curated 7-icon Studio left rail with instant **More panels** toggle, and compact 4-column embedded Dashboard Gantt previews (`output.exportSvg` `compactGrid`).

### Changed
- **Editorial Artboard & Dashboard Visuals (`MoodboardView`, `DashboardView`, `ChartCanvas`, `tokens.css`)**: Upgraded light drafting backdrops (`paper`, `linen`, `cork`) to tactile matte-white paper cards and larger gallery material swatches with hover-revealed utility controls; refined Dashboard bar charts with rounded caps, integer value-axis ticks, clean horizontal gridlines, and hover-only utility micro-actions (`CSV`, drilldown links).

### Fixed
- **Summary Row Height Multiplier (`studioThemes`, `namedStyle`)**: Fixed `summary.barHeight` (`14` → `0.56`) and `style_phase_ribbon.barHeight` (`16` → `0.62`) so summary rows stay proportional instead of expanding to 14× row height.

### Removed

---

## 0.9.24 — 2026-12-17
### Added
- **Mood Board & Kanban Polish V2 (`moodboard`, `MoodboardView`, `savedViewSettings`)**: Added aspect-ratio locked resizing (`Shift` key / `preserveAspect`) for Mood Board cards and shapes, toolbar **Undo** and **Redo** buttons (`[data-moodboard-undo]`, `[data-moodboard-redo]`), and persistence of Kanban `cardWidth` and per-card `cardHeights` across saved views.
- **Calendar View V2 (`CalendarView`)**: Added a **Milestones** filter toggle (`[data-cal-milestones-toggle]`), a date jump picker (`[data-cal-jump-date]`), and immediate inline title editing after double-clicking a day to quick-add a task.
- **Milestone Map & Output Preview V2 (`MilestoneMapView`, `OutputPreview`)**: Added **Distribute** (`[data-map-distribute]`) to evenly space visible milestone pins vertically in one undoable step, a **Jump to…** selector (`[data-map-milestone-jump]`) to focus a milestone pin, and a quick **Page size** switcher (`[data-output-quick-size]`) in Output Preview.
- **Resource Load Histogram V2 (`resourceLoad`, `ResourceLoadPane`)**: Added resource name filter (`[data-load-resource-search]`), **Over-allocated only** toggle (`[data-load-over-only]`), formula-safe bucket **Export CSV…** (`resourceLoadToCsv`, `[data-load-export-csv]`), and **Select tasks** (`[data-load-select-bucket-tasks]`) in the bucket popup.
- **File Explorer & Documents V2 (`FileExplorerPanel`, `DocumentsPanel`, `panelSummaries`)**: Added visible file count and **Pin visible** (`[data-explorer-pin-all]`, up to 20 files per batch) in File Explorer, plus `formatDocumentsSummaryMarkdown` and **Copy summary (MD)** (`[data-docs-copy-md]`) in Documents.
- **Collaboration, Comments & Notifications V2 (`CommentsPanel`, `NotificationsPanel`, `PermissionsPanel`, `panelSummaries`)**: Added **Mentions only (`@`)** filter (`[data-comments-mentions-only]`) in Comments, **Mark filtered read** (`[data-notif-mark-filtered-read]`) in Notifications, and `formatPermissionsAuditMarkdown` + **Copy audit (MD)** (`[data-permissions-copy-audit]`) in Permissions.
- **Gantt & Timeline Interaction V2 (`Toolbar`, `QuickFilterBar`, `ScheduleView`, `quickFilter`)**: Added a `Slipped` baseline-slip quick filter chip (`slippedOnly`), Gantt toolbar **Baseline** toggle (`[data-toolbar-baseline-toggle]`), and inline **Data date** picker (`[data-toolbar-data-date]`).
- **Cost & Variance Studio V2 (`CostPanel`, `panelSummaries`)**: Added `classifyCostVariance`, **Budget vs. Actual** top-variance rows with `All` / `Over budget` / `Under budget` / `Unbudgeted` filters and clickable grid row jump (`[data-cost-variance-row]`), plus `formatCostSummaryMarkdown` and **Copy summary (MD)** (`[data-cost-copy-md]`).
- **Grid Power Editing V2 (`Grid`)**: Added multi-row selection duplication (`Duplicate N rows`), **Quick highlight** row tint swatches in the row context menu, and column header context menu **Sort ascending**, **Sort descending**, **Clear sort**, and **Filter this column…** controls.
- **Dashboard & Report Designer V2 (`DashboardView`, `ReportView`, `panelSummaries`)**: Added **Executive 2×** / **Balanced 3×** / **Dense 4×** layout preset buttons (`[data-dashboard-layout-preset]`), per-widget **Duplicate** (`[data-widget-duplicate]`), and formula-safe per-widget **CSV** export (`[data-widget-export-csv]`) in Dashboards, plus `formatReportMarkdown`, **Copy MD** (`[data-report-copy-md]`), and live row count badge (`[data-report-live-badge]`) in Reports.
- **Schedule Interchange & Import Wizard V2 (`importPreview`, `ImportWizardDialog`, `importWizardStore`, `StartScreen`, `MenuBar`, `fileIoActions`)**: Added `inspectImportFile` (`detectImportFormat`) previewing CSV/TSV, XLSX, Schedule XML, and XER sheets, row/dependency/resource counts, sample table rows, and pre-flight warnings before importing (`file.openImportWizard`), with optional pre-import backup checkpoints.
- **History, Backups & Recovery V2 (`HistoryPanel`, `BackupsPanel`, `RecoveryPanel`, `panelSummaries`)**: Added inline **Diff** inspection before restoring cells in History (`[data-history-diff-toggle]`), on-demand **Save checkpoint** (`[data-backup-checkpoint-btn]`) and **Copy list (MD)** (`[data-backups-copy-md]`) in Backups, and **Export MD…** (`[data-forensic-export-md]`) plus TIA and Collapsed As-Built Markdown copy buttons in Recovery.
- **Studio Declutter, Focus Mode & Client Presentation Deck (`studioModeStore`, `presentationDeckStore`, `PresentationDeckBar`, `Toolbar`, `MenuBar`, `App`)**: Added persistent **Studio** compact toolbar mode (`[data-toolbar-compact-toggle]`) collapsing secondary controls into a **Tools ▾** popover (`[data-toolbar-more-toggle]`) and Mood Board **Export & I/O ▾** menu (`[data-moodboard-export-menu-toggle]`), one-click **Focus** mode (`[data-toolbar-focus-toggle]`) hiding side rail and status chrome, and full-screen **Client Presentation Deck** (`view.presentDeck`, **Present**, `Prev`/`Next`/keyboard slide navigation across Mood Board, Design Schedule, Workstreams, Milestone Map, and Executive Dashboard).
- **Curated Studio Themes & Architectural Presets (`studioThemes`, `namedStyle`, `RulesPanel`)**: Added five 1-click **Studio visual themes** (`Architectural Slate`, `Warm Editorial`, `Sage & Terracotta`, `Blueprint Navy`, `Minimal Monochrome`) plus four `Studio` named styles to restyle summary bars, milestones, critical path, and tasks in a single undoable step.
- **Mood Board Studio V3 (`moodboard`, `MoodboardView`, `output/moodboard`)**: Added warm drafting **Paper** and **Linen** backdrops (`MOODBOARD_BACKGROUNDS`), an editorial **+ Heading** button (`[data-moodboard-add-heading]`), wider multi-line swatch cards without truncation, and optional material texture thumbnail previews (`textureUrl`, `width`).
- **Smart Dashboard & Diagram Polish (`dashboard`, `engine/dashboard`, `reportRun`, `projectPresets`, `NetworkView`)**: Excluded hidden/system dropdowns (`Duration type`) from auto-picked starter chart categories, parsed `duration` strings (`15d`, `40h`) into day totals for dashboard KPI metrics and reports, widened the Design Phase `Discipline` and `Status` columns, and added initial fit-to-screen framing in `NetworkView`.
- **Mood Board Studio V4 (`moodboard`, `moodboardActions`, `output/moodboard`, `MoodboardView`)**: Added drag-and-drop and uploadable material texture photos (`textureUrl`) and horizontal width resizing (`swatchResize`) on palette swatches, font family (`Sans` / `Serif` / `Mono`) and letter-spacing (`AV`) controls on canvas headings and shapes, and customizable export cover headers (`moodboard.setExportHeader` for client name, issue subtitle, and studio logo) on PDF/SVG/PPTX output.
- **Client Presentation Deck V2 (`presentationDeckStore`, `PresentationDeckBar`, `reportPackSnapshotActions`)**: Added persisted slide enable/disable, reorder, and rename controls (`Customize`), an inline presenter talking-points banner (`Notes`), and 1-click multi-page **PDF** and **PPTX** presentation handout export (`view.exportPresentationDeck`).
- **Warm Studio Theme & Studio Bar Finish (`themes`, `ThemeSelect`, `Gantt`, `RulesPanel`)**: Added the WCAG-AA **Warm Studio** (`studio`) drafting-paper theme preset alongside Dark, Light, and OLED, plus an optional **Studio bar finish** toggle (`gantt.studioBarFinish`) adding soft elevation and smooth corner radius to Gantt bars.
- **Designer Showcase Templates (`projectPresets`, `StartScreen`)**: Added pre-styled Studio Showcases (**Boutique Interior Design Studio**, **Residential Renovation & Permit Track**, and **Creative Campaign & Brand Launch**) with swatch previews directly on the Start Screen.
- **Redline & Draft Studio Handoff V2 (`suiteInterop`, `MoodboardView`, `DocumentsPanel`)**: Added automatic AEC sheet number and revision pill parsing (`parseDrawingRevisionBadge`), 1-click `Draft ↗` / `Redline ↗` companion pills, and in-place PDF snapshot refresh / revised drawing upload (`↻`) directly on Mood Board and Documents cards.

### Changed

### Fixed

### Removed

---

## 0.9.23 — 2026-12-17
### Added
- **Start Screen & Project Launcher V2 (`StartScreen`, `recentFilesStore`)**: Added recent-file pinning (`togglePin`, pinned-first sorting, **Pinned only** filter, and search box `[data-start-recent-search]`), recent count summary, and a **Blank Schedule** quickstart card alongside Construction, Aerospace, Design Phase, and Manufacturing presets.
- **Snapshots & Diff Viewer V2 (`SnapshotView`, `snapshot`)**: Added `formatSnapshotSummaryMarkdown`, 1-click **Copy summary (MD)** with `role="status"` feedback, **Compare with previous** quick action when a prior snapshot exists, and live search (`[data-snapshot-report-search]`) across frozen report rows.
- **Scenario Compare & Levelling Review V2 (`ScenarioCompareView`, `LevellingReview`, `levellingReviewModel`)**: Added task search (`[data-compare-task-search]`), schedule delta filters (`All`, `Slipped`, `Improved`, `Critical changed`), clickable task jump links to select and close, levelling move search (`[data-levelling-move-search]`), and formula-safe **Export CSV…** (`levellingProposalToCsv`).
- **Calendars, Column Sets & Shortcuts Portability (`CalendarLibrarySettings`, `ColumnSetsSettings`, `ShortcutsSettings`, `historyCalendarActions`)**: Added `calendar.exportLibraryJson` / `calendar.importLibraryJson`, 1-click **Duplicate** and JSON export/import for workspace calendars and column sets, plus **Modified only** filter and JSON export/import in Shortcuts settings.
- **Sheet Tabs & Multi-Sheet Organizer (`SheetTabs`, `projectActions`)**: Registered `project.cloneSheetStructure` (preserving WBS/custom structure while clearing dates, progress, constraints, and baselines), added **Clone structure only (blank dates)** to sheet tab context menus, and added a searchable `[data-sheet-switcher-toggle]` popover listing sheet names and row counts.
- **Gantt Fit Selection & Network Diagram Polish (`Toolbar`, `ScheduleView`, `NetworkView`, `networkDiagram`)**: Added **Fit sel** (`[data-toolbar-fit-selection]`) beside **Fit** to frame selected tasks on the timeline, plus `NETWORK_SPACING_PRESETS` (`Compact`, `Balanced`, `Wide`) in Network View and titled SVG summary headers.
- **Kanban Card Resizing (`BoardView`, `boardViewStore`)**: Added a bottom-right corner resize handle (`[data-board-card-resize]`) on Kanban cards to adjust card height per card and column width across lanes (double-click handle or context menu to reset), plus a **Card width** preset selector (`Width: Auto` / `210px` / `280px` / `360px` / `440px`) and **Reset sizes** control in the Board toolbar.
- **20-Locale & Manifest Parity**: Synced new UI phrases across `en` and all 19 non-English locale bundles (`i18n.test.ts` 7/7 pass) and regenerated `surface.json` and `COMMAND_REGISTER.html`.

### Changed

### Fixed
- **Mood Board Single-Step Undo (`MoodboardView`, `moodboard`, `moodboardActions`)**: Card, frame, shape, and swatch drag/resize gestures now preview locally on `mousemove` (`applyMoodboardDragStep`) and commit once on `mouseup` (skipping zero-delta clicks), swatch color pickers commit on blur rather than flooding undo history mid-drag, inline editors skip no-op/duplicate commits, and stale selection/editing targets prune cleanly after Undo/Redo.

### Removed

---

## 0.9.22 — 2026-12-17
### Added
- **Schedule Explanation ("Why") Panel V2 (`WhyPanel`, `explainExport`)**: Added `formatWhyExplanationMarkdown` and `formatWhyExplanationJson` (`src/engine/schedule/explainExport.ts`), summary status strip (`Critical path` / `Total float`, `Driver`, `Forward chain` hops), clickable `Other predecessors` jump chips, and **Copy MD** / **Export JSON…** buttons.
- **Resources & Conflicts Studio V2 (`ResourcesPanel`, `ResourcePoolRow`, `ResourceConflicts`, `resourcePoolStore`, `resourceAutomationActions`)**: Registered `resource.duplicate`, `resource.exportPoolJson`, and `resource.importPoolJson`, added live search (`[data-resources-search]`), `All` / `Over-allocated` / `Unassigned` filters, 1-click **Duplicate**, pool JSON portability, and clickable over-allocated row jump chips in `ResourceConflicts`.
- **Settings & Workspace Profiles Portability (`SettingsPanel`, `ProfilesSettings`, `profilesStore`, `permissionSettingsActions`)**: Registered `settings.exportJson` (excluding device API secrets), `settings.importJson`, and `settings.resetSection`, added **Modified only** filter, **Reset section**, footer JSON export/import controls, and `exportProfilesJson` / `importProfilesJson` buttons in `ProfilesSettings`.
- **Command Palette & Global Search V2 (`CommandPalette`, `commandPaletteStore`, `commandRank`, `SearchPanel`)**: Added category filter pills (`All`, `Schedule`, `Views`, `Exports`, `Panels`), persistent pinned (`★`/`☆`) & recent command prioritization, live result summary strip (`[data-search-summary]`), and accessible **Clear recent** button.
- **Time Capture & Actuals V2 (`TimeCaptureSection`, `timeCaptureImport`, `interopActions`)**: Added `timeCaptureTemplateCsv`, `exportRecordedTimesheetCsv` / `interop.exportRecordTimeCsv`, **Template CSV…** / **Export CSV…** buttons, and `Matched` / `Unmatched` validation badges before applying hours.
- **Multi-Row Bulk Edit & Grid Clipboard Polish (`BulkEditDialog`, `taskEditActions`, `Toolbar`, `ScheduleView`)**: Registered `row.bulkEdit` (multi-row physical % complete, working-day shift, column fill, and resource assignment), built `BulkEditDialog`, and added **Bulk edit** and **Copy TSV** buttons to the view `Toolbar`.
- **20-Locale, Manifest & Roadmap Parity**: Synced 66 new UI phrases across `en` + 19 non-English locales (`i18n.test.ts` 7/7 pass), regenerated `surface.json` and `COMMAND_REGISTER.html`, and updated `ROADMAP.md` for `0.9.21` and `0.9.22`.

### Changed

### Fixed

### Removed

---

## 0.9.21 — 2026-12-17
### Added
- **AI Assistant Studio V2 (`AssistantPanel`, `aiAssistantLoop`)**: Added 3 construction/AEC quick-prompt templates (`"Check float erosion & baseline slip"`, `"Prepare 3-week look-ahead standup"`, `"Audit cost & earned value variances"`), live schedule context badge (`[data-ai-context-summary]`), **Copy MD**, **Export MD…**, **Export JSON…**, **Clear** transcript actions, and `role="status"` feedback.
- **Report Packs & Snapshots V3 (`PacksPanel`, `reportPackSnapshotActions`)**: Registered `pack.exportJson` and `pack.importJson` with fresh inner part IDs, and added live pack search (`[data-packs-search]`), **Export JSON…**, **Import JSON…**, 1-click **Duplicate**, and part/snapshot metadata badges (`[data-pack-meta]`).
- **Dashboards & Reports Manager V2 (`DashboardsPanel`, `ReportsPanel`, `reportPackSnapshotActions`)**: Registered `report.exportJson`, `report.importJson`, `dashboard.exportJson`, and `dashboard.importJson`, and added live search, inline **Rename**, 1-click **Duplicate**, and JSON portability across both saved dashboards and saved reports.
- **File Explorer V2 (`FileExplorerPanel`, `fileExplorerStore`)**: Added List / Thumbnails (`[data-explorer-view]`) mode toggle, sorting by Name / Modified / Size (`[data-explorer-sort]`, `[data-explorer-sort-dir]`), accessible `aria-pressed` category filter chips, and a 2-column thumbnail grid (`[data-explorer-grid]`) with Pin and Attach controls.
- **Permissions & Room Collaboration Polish (`PermissionsPanel`, `PermissionsRoomSection`, `PermissionsSharingSection`, `permissions`, `permissionSettingsActions`)**: Added `permissionsMatrixToCsv` / `permission.exportMatrixCsv`, grant & dynamic view search (`[data-permissions-search]`), **Export matrix CSV…**, 1-click **Copy invite** (`[data-room-copy-invite]`), and share-link expiry/revocation badges (`[data-link-expiry-badge]`).
- **Schedule of Values (SOV) & Pay App V2 (`sovReport`, `sovActions`, `SovSection`)**: Added paginated vector PDF pay-application output (`sovApplicationTable`, `sovToPdfPages`) via `sov.export` (`format: "pdf"`), Retainage & Net Payable summary strip (`[data-sov-summary-strip]`), line-item search (`[data-sov-line-search]`), `All` / `Over-billed` / `Variance` filters (`[data-sov-line-filter]`), and 1-click row focus from SOV lines.
- **20-Locale & Surface Parity**: Synced 44 new UI phrases across `en` + 19 non-English locales (`i18n.test.ts` 7/7 pass) and regenerated `surface.json` and `COMMAND_REGISTER.html`.

### Changed

### Fixed

### Removed

---

## 0.9.20 — 2026-12-17
### Added
- **Baselines Variance Scorecard & Exports (`BaselinesPanel`, `baselineReport`)**: Created `src/output/baselineReport.ts` (`extractBaselineVariance`, `baselineVarianceToCsv`, `baselineVarianceToPdfPages`), registered `baseline.exportVarianceCsv` and `baseline.exportVariancePdf`, and added an interactive **Variance scorecard** (`Slipped`, `On time`, `Early`, `Max slip`, `Critical slipped`, clickable top-slipping rows, and **CSV…** / **PDF…** export buttons) to `BaselinesPanel`.
- **Documents & Attachments Register V2 (`DocumentsPanel`, `interopActions`)**: Registered `documents.exportIndexCsv`, added live document/file search (`[data-documents-search]`), **Export CSV…** (`[data-documents-export-csv]`), and a browsable **Attachments register** (`[data-documents-attachments-section]`) with `All` / `Images` / `PDFs` / `Drawings` / `Docs` filters and 1-click row selection.
- **Automation & Conditional Rules Studio V2 (`AutomationPanel`, `RulesPanel`)**: Added live rule search, `All` / `Enabled` / `Paused`/`Disabled` status filters, 1-click **Duplicate** actions, and JSON rule set export/import controls across both workflow automation rules and conditional formatting rules.
- **Milestone Map V2 (`MilestoneMapView`)**: Added live milestone/phase search (`[data-map-search]`), **Critical only** filter (`[data-map-critical-only]`) with on-canvas vector halo highlights, **Fit** button (`[data-map-zoom-fit]`), and `[data-map-export-pptx]` hook.
- **Grid Find & Replace Dock & Match Counter (`FindReplacePanel`, `Toolbar`)**: Added a quick **Find & replace** toolbar trigger (`[data-toolbar-find-replace]`), **Inline** / **Floating** mode toggle (`[data-find-replace-dock]`), live `X / Y` match counter badge (`[data-find-replace-counter]`), and previous/next step buttons.
- **Gantt Live Summary & Legend Strip (`ScheduleView`, `Toolbar`)**: Added toggleable `[data-gantt-legend-toggle]` / `[data-gantt-summary-strip]` footer displaying project span, task & critical counts, active baseline variance, and color key chips.
- **Scenarios Studio V2 (`ScenariosPanel`, `costScenarioActions`)**: Added `duplicateScenario` / `schedule.scenario.duplicate` 1-click scenario duplication, live scenario search (`[data-scenario-search]`), memoized inline finish-date & critical-count delta pills (`[data-scenario-delta]`), and direct **CSV…** / **XLSX…** comparison exports right inside `ScenariosPanel`.
- **Notifications & Activity Inbox V2 (`NotificationsPanel`, `HistoryPanel`, `tailActions`)**: Added `notificationsToCsv` / `notifications.exportCsv`, live search (`[data-notif-search]`), and **Export CSV…** in `NotificationsPanel`, plus quick date-window presets (`All` / `Today` / `7d` / `30d`) and live search (`[data-history-search]`) in `HistoryPanel`.
- **Saved Views & Filters Manager V2 (`ViewsPanel`, `mapReportPackActions`)**: Added `renameView` / `importViews`, registered `view.rename`, `view.exportJson`, and `view.importJson`, and wired live view search (`[data-views-search]`), inline **Rename**, and **Export JSON…** / **Import JSON…** view portability in `ViewsPanel`.
- **Backups & Recovery Polish (`BackupsPanel`, `RecoveryPanel`, `compression`)**: Added backup storage summary, search (`[data-backups-search]`), and 1-click **Export copy…** (`.amsq`) in `BackupsPanel`, plus `compressionReportToCsv` / `schedule.exportCompressionCsv`, inline critical-duration summary, clickable candidate row navigation, and direct CSV export in `RecoveryPanel`.
- **Pre-1.0 Accessibility, RTL & 20-Locale Sync (`tokens.css`, `i18n`, `surface.json`)**: Extended `[dir="rtl"]` logical layout & spatial LTR canvas overrides (`[data-moodboard-canvas]`, `[data-map-page]`, `[data-testid="output-page"]`), swept button types and `aria-pressed` / `role="status"` attributes across panels, synced 76 total new phrases across all 20 locale bundles, and updated `surface.json` (`559` actions) and `COMMAND_REGISTER.html` (`557` actions).

### Changed

### Fixed

### Removed

---

## 0.9.19 — 2026-12-17
### Added
- **Kanban Board V3 — Quick Filter Chips & CSV/PDF Exports (`BoardView`, `boardExport`)**: Created `src/output/boardExport.ts` (`extractBoardExportData`, `boardToCsv`, `boardToPdfPages`), registered `board.exportCsv` and `board.exportPdf`, added one-click **Critical**, **Overdue**, **Assigned**, and **Clear** chips beside Board search, and added direct **CSV…** and **PDF…** export buttons saving with active filters and lane WIP counts.
- **Resource Load & Cost Analytics Exports (`ResourcesPanel`, `CostPanel`, `analyticsExport`)**: Created `src/io/export/analyticsExport.ts` (`resourceLoadToCsv`, `resourceLoadToXlsx`, `costSummaryToCsv`, `costSummaryToXlsx`), registered `resource.exportLoadCsv`, `resource.exportLoadXlsx`, `cost.exportSummaryCsv`, and `cost.exportSummaryXlsx`, and added direct **CSV…** / **XLSX…** export controls in both panels.
- **Output Designer V6 — Collapsible Page Thumbnail Rail & Direct Page Jump (`OutputPreview`)**: Added `[data-output-pages-toggle]` toolbar button, collapsible left `[data-output-thumb-rail]` rendering scaled vector page previews with active-page highlight and one-click jump, and `[data-output-page-jump]` numeric page navigation input.
- **Gantt Fit-to-Schedule, Jump-to-Today & Quick Scale Presets (`ScheduleView`, `Toolbar`)**: Added **Fit** (`[data-gantt-fit]`), **Today** (`[data-gantt-today]`), and quick timescale presets (`[data-gantt-scale-preset]` `W` / `M` / `Q`) right beside Gantt zoom controls.
- **Look-Ahead Field Standup Polish (`LookaheadPanel`)**: Exposed `[data-lookahead-preset]` window preset pills, live task/group search (`[data-lookahead-search]`), and **Critical**, **Overdue**, and **Constrained** standup filter chips (`[data-lookahead-filter]`).
- **Comments & Row Detail V2 (`CommentsPanel`, `RowDetailPanel`, `taskEditActions`)**: Registered `comment.exportCsv`, added live comment search (`[data-comments-search]`), author filter (`[data-comments-author]`), and **Export CSV…** in `CommentsPanel`, plus quick **+ Subtask** (`[data-detail-add-subtask]`) and **Copy reference** (`[data-detail-copy-ref]`) controls in `RowDetailPanel`.
- **Localization & Release Verification**: Synced 25 new UI phrases across all 20 locale bundles (`en` + 19 non-English locales), updated `surface.json` (`550` actions) and `COMMAND_REGISTER.html` (`548` actions), and verified `v0.9.18` CI green across all 5 desktop and web workflows.

### Changed

### Fixed

### Removed

---

## 0.9.18 — 2026-12-17
### Added
- **Dashboard V2 — Global Filter Bar & Widget Drill-Down (`DashboardView`, `engine/dashboard.ts`)**: Added `DashboardGlobalFilter` and `applyGlobalFilter` (`text`, `owner`, date window, `criticalOnly`), rendered a live dashboard-wide filter bar (`[data-dashboard-filter-bar]`) with **Apply to Grid**, and added widget drill-down actions (`Inspect checks →`, `Open report →`, `View in Grid →`).
- **Grid Power Editing (`Grid`, `columnAutoFit`, `gridCommands`)**: Added `computeColumnAutoFitWidth` / `computeAllColumnAutoFitWidths` (`src/model/columnAutoFit.ts`), registered `column.autoFit`, wired double-click on column resize handles (`[data-col-resize-handle]`) and column header menu **Auto-fit column** / **Auto-fit all columns**, and extended `grid.fillDown` (`Mod+D`) across multi-column selections.
- **Interactive Schedule Health / DCMA 14-Point Drill-Down & Exports (`QualityPanel`, `qualityReport`)**: Added `qualityChecksToCsv` and `qualityChecksToPdfPages` (`src/output/qualityReport.ts`), registered `schedule.exportQualityCsv` and `schedule.exportQualityPdf`, and added **Failing only** filter (`[data-quality-failing-only]`), **Select all (N)** multi-row selection (`[data-quality-select-all]`), task-name tooltips, and CSV/PDF export buttons in `QualityPanel`.
- **Calendar View V2 — Live Search, Agenda Summary & PDF/ICS Exports (`CalendarView`, `calendarPage`)**: Added `calendarToPdfPages` (`src/output/calendarPage.ts`), registered `calendar.exportPdf`, added live `[data-cal-search]` filtering across Month/Week/Agenda modes, agenda transition counts (`[data-cal-agenda-count]`), and direct **PDF…** (`[data-cal-export-pdf]`) and **ICS…** (`[data-cal-export-ics]`) export buttons.
- **Network / PERT Diagram V3 — Collapsible Phase Swimlanes, Chain Spotlight & Node Quick-Edit (`NetworkView`, `networkDiagram`)**: Added `collapsedPhases` compaction to `buildNetworkLayout`, interactive `[data-network-phase-toggle]` swimlane headers, synced **Chain spotlight** toggle (`[data-network-trace-toggle]`) using Gantt `"both"` trace emphasis, and docked inline `[data-network-quick-edit]` bar for editing duration, % complete, and 100% completion directly on selected nodes.
- **Cross-Sheet `MyWorkView` & Portfolio Rollup Search, Sort & Exports (`MyWorkView`, `ReportsPanel`, `workExport`)**: Created `myWorkToCsv`, `myWorkToXlsx`, `portfolioRollupToCsv`, and `portfolioRollupToXlsx` (`src/io/export/workExport.ts`), registered `work.exportCsv`, `work.exportXlsx`, `portfolio.exportCsv`, and `portfolio.exportXlsx`, and added `[data-my-work-search]`, `[data-my-work-sort]` (`bucket`, `dueAsc`, `sheet`, `pctAsc`, `criticalFirst`), and CSV/XLSX export buttons to both `MyWorkView` and `ReportsPanel`'s Portfolio Rollup card.
- **Localization & Release Verification**: Synced 18 new UI phrases across all 20 locale bundles (`ar`, `da`, `de`, `es`, `fr`, `he`, `hi`, `it`, `ja`, `ko`, `nl`, `no`, `pl`, `pt-BR`, `sv`, `tr`, `vi`, `zh-CN`, `zh-TW`, `en`), updated `surface.json` and `COMMAND_REGISTER.html`, and verified `v0.9.17` CI green across all 5 desktop and web workflows.

### Changed

### Fixed

### Removed

---

## 0.9.17 — 2026-12-17
### Added
- **Report Packs V2 (`network` Part & Multi-Slide PPTX Export)**: Added `network` part support to Report Packs (`src/model/pack.ts`, `src/conductor/pack.ts`, `PacksPanel`) with `Standard`, `Compact`, and `Phase swimlanes` layout options rendered via `src/output/networkDiagram.ts` + `plottedPageToPdf` / `pageToSvg`, `pack.exportPptx` OOXML multi-slide export across report/network/map/dashboard/moodboard parts, and **Export as PPTX…** directly inside `SnapshotView` (`[data-pack-export-pptx]`).
- **Grid Summary Footer Bar & Quick-Filter Chips (`Grid`, `QuickFilterBar`)**: Added pure aggregation helper `computeColumnSummary` (`src/model/gridSummary.ts`) avoiding summary-row double-counting for sum/avg/min/max, sticky horizontally synced `[data-grid-summary-footer]` with per-column aggregation picker and `[data-grid-summary-toggle]`, plus one-click `In progress` (`inProgressOnly`) and `Unassigned` (`unassignedOnly`) Quick Filter chips across `ScheduleView` and `QuickFilterBar`.
- **Live Report View Direct Exports, Search & Column Sorting (`ReportView`)**: Added `report.exportCsv`, `report.exportXlsx` (`toReportXlsx` in `src/io/export/reportExport.ts`), and `report.exportPdf` (`reportTable` + `reportToPdfPages` in `src/output/reportTable.ts`), alongside header CSV/XLSX/PDF export buttons, live `[data-report-search]` filtering, and clickable `[data-report-sort-col]` ascending/descending sorting in `ReportView`.
- **Mood Board V9 — Palette JSON Exchange, Copy Specs & Card Lock (`MoodboardView`)**: Added `MoodboardPaletteFileSchema` (`src/model/moodboardPalette.ts`), `moodboard.importPalette` (`moodboardActions.ts`), **Palette ↗** / **Palette ↙** export & import buttons, **Copy specs** clipboard export (Markdown finish table + CSS custom properties), and per-card lock/unlock toggle (`🔒`/`🔓`) in Layers.
- **Gantt Driving-Chain Spotlight, Empty-Space Add Milestone & Keyboard Duration Resize**: Extended trace chain highlighting (`TraceState["direction"]`, `emphasis.ts`, `view.trace`, `barMenu.ts`, `Toolbar`, `MenuBar`) with `"both"` (predecessor drivers + successor chain) and `[data-trace-chip="both"]`; added timeline empty-space context menu **Add milestone on <date>** in `Gantt.tsx`; and added bare `=` / `+` / `-` keyboard duration adjustment via `row.resize` in `ScheduleView`.
- **Milestone Map Magnetic Y-Snap & Zoom + Saved Views Update (`MilestoneMapView`, `ViewsPanel`)**: Added `snapMarkerFraction` in `src/output/milestoneMap.ts` with `Snap` toggle (`[data-map-snap-toggle]`) and `<line data-map-snap-guide>` alignment feedback, toolbar zoom `-` / `%` / `+` controls (`[data-map-zoom-out]`, `[data-map-zoom-reset]`, `[data-map-zoom-in]`), `updateView` / `view.update` and `Update` button (`[data-view-update]`) in `ViewsPanel`, plus zoom formatting in `savedViewWords()`.
- **Localization, Documentation & Release Manifests**: Synced 6 new Mood Board palette phrases across all 20 locale bundles (`ar`, `da`, `de`, `es`, `fr`, `he`, `hi`, `it`, `ja`, `ko`, `nl`, `no`, `pl`, `pt-BR`, `sv`, `tr`, `vi`, `zh-CN`, `zh-TW`, `en`), regenerated `surface.json` and `COMMAND_REGISTER.html`, and audited the 36 open non-actionable `MUTATION_SURVIVORS.json` entries.

### Changed

### Fixed

### Removed

---

## 0.9.16 — 2026-12-17
### Added

- **New Window, Toolbar `Link` Button & Saved View Zoom (`window.newWindow`, `rows.link`):** Wired `window.newWindow` on both desktop (multi-window Tauri `WebviewWindowBuilder`) and web (opening a workspace tab) to clear the last greyed menu item; added the `Link` (`Mod+L`) button to the main toolbar; and saved/restored Gantt timescale zoom (`zoomPxPerDay`) inside saved views.
- **Board & Calendar Interactive Power-Ups:** Added `Ctrl`/`Cmd`+click card multi-selection, bulk owner assignment (`Set owner`), and `Collapse/Expand lanes` to the Board toolbar; added `Weekends` shading toggle, `Overdue` filter counter, and double-click inline task renaming directly on Calendar bars.
- **Network Diagram V2 (Layout Modes & PDF/PPTX Export):** Added `Layout: Standard / Compact / Phase swimlanes` modes (grouping cards into horizontal WBS phase bands) plus direct vector `PDF` and editable native-shape `PPTX` exports beside `SVG` and `PNG`.
- **Mood Board V8 (Material/Finish Swatches & Studio Snapping):** Added inline material/finish specification editing (`Add spec…` / `spec`) on color swatches across canvas drag and PDF/SVG/PNG/PPTX exports, live magnetic alignment guides while dragging shapes, and `data-moodboard-snap-toggle` / align bar accessibility markers.
- **Output Designer V5 (`Print / plot…`):** Added `Shift+click` multi-selection across page annotations, multi-annotation arrow-key nudging and deletion, a `Left`/`Center`/`Right`/`Top`/`Middle`/`Bottom` alignment bar, and live margin/center/sibling `Snap guides` while dragging.
- **Schedule Analytics Depth (Baseline & Float Erosion + Resource Calendars):** Added a chronological **Baseline & float erosion** finish-drift chart and summary metrics (`Slipped`, `Critical`, `Avg float`) in the **Baselines** panel, plus resource-calendar attribution with one-click **Open Resources** jump inside **Row Detail / Why is this date?**.

### Changed

- Audited `ai.*` settings, `RUST` standard library third-party notice metadata, and 20-locale i18n translations across all new UI controls.

### Fixed

### Removed

---

## 0.9.15 — 2026-12-17
### Added

- **Output Designer V3 & V4 (`Print / plot…`):** Added page logo / image stamp uploads (`+ Logo` with PNG normalisation, W/H sizing, opacity, image replacement, and PDF Image XObject embedding), quick `Landscape`/`Portrait` orientation toggle, bold text toggle, fill swatches (`None` + presets), stroke width selector, custom hex colour input, one-click `Duplicate` annotation, and automatic editable-copy cloning when modifying locked built-in templates.
- **Mood Board V6 & V7 (Shapes, Templates, Presentation Mode & Layers):** Added freeform vector shapes (`Rect`, `Circle`, `Callout`), standalone canvas text labels (`+ Label`), `.ammb` template export/import (`moodboard.exportTemplate`, `moodboard.importTemplate`), canvas tool shortcuts (`V`/`P`/`H`/`I`), keyboard arrow nudging and deletion for unlocked shapes, a docked **Layers** drawer (`Show/Hide`, `Lock/Unlock`, focus navigation), and full-screen **Presentation Mode** stepping cleanly across frames and cards.
- **Global Search across Activity History (`Ctrl`/`Cmd` + `Shift` + `F`):** Indexed cell edits, row additions/deletions, and structural log changes under the `Activity history` (`history`) facet with one-click jump to the target row and History panel.
- **Gantt Toolbar Polish, Dual-Baseline Overlay, Inline Badges & Resource Overload Navigation:** Added toolbar quick toggles (`Trace`, `Necking`, `Progress line`, `Badges`), Settings/Schedule Look `Progress line` colour and visibility controls, secondary baseline dashed comparison overlays (`2nd overlay` in **Baselines**), inline total-float & variance badges on Gantt bars, and clickable over-capacity period buttons plus `Next overload` navigation in the **Resource Load** pane.
- **Live `@mention` Autocomplete, Conflict Filtering & Automation Dry-Run Preview:** Added live `@` mention autocomplete popovers (pulling from room members and sheet contacts) across Row Detail comments, Comment dialogs, and Sheet Comments; search filtering plus bulk `Keep all mine` / `Keep all theirs` actions on `ConflictBanner`; and non-mutating rule `Test` / `Test rule` dry-run previews (`automation.dryRun`) with **History** outcome filters (`All`, `Ran`, `Paused`, `Failed`).
- **Cross-App Suite Workflows & Time Capture Helper:** Extended Redline companion links with deep `page` / `anchor` parameters and `#page=N` extraction, added in-place Draft `.amdpub` live-refresh (`refreshExisting`) without duplicating deliverable rows or document links, and added a `Load sample` CSV helper seeded from schedule rows in **Time capture feed**.

### Changed

- Reconciled [RELEASE.md](RELEASE.md) roster markers with the live registry (`partial` and `not-planned` entries) and expanded all 20 UI locale bundles with full translations for every new control.

### Fixed

### Removed

---

## 0.9.14 — 2026-12-17
### Added

- **Full 20-Language Display & RTL Support:** Expanded display languages to all 20 locales (`English`, `Español`, `Français`, `Deutsch`, `Português (Brasil)`, `日本語`, `简体中文`, `繁體中文`, `한국어`, `Italiano`, `Nederlands`, `Polski`, `العربية`, `Svenska`, `Norsk`, `Dansk`, `Türkçe`, `Tiếng Việt`, `हिन्दी`, and `עברית`, plus `System default`), adding 11 new lazy-loaded locale bundles and full RTL document support for Hebrew (`he`) alongside Arabic (`ar`).
- **Multi-Sheet Cross-Project Dashboard Rollups & My Work Filter:** Added per-widget `Active sheet` vs `All project sheets` scope across Cost Summary, Earned Value, Resource Load, and Quality Scorecards, plus a sheet filter dropdown in **My Work**.
- **Output Designer V2 (`Print / plot…`):** Added a 40-step template undo/redo stack (`Ctrl/Cmd+Z` / `Shift+Z` / `Y`), `+ Rect`, `+ Arrow`, `+ QR` live stamps, `Pin row` callouts, draggable arrow/line endpoints, kind-aware inline annotation editing, and `.amout` template export/import (`output.exportTemplate`, `output.importTemplate`).
- **Mood Board V5 (Freehand Ink, Eyedropper, Match Sizes & Live Collaborator Presence):** Added `Pen` and `Highlighter` freehand ink drawing (`Clear ink` + vector PDF/SVG/PNG/PPTX export), image-pixel `Eyedropper` swatch sampling, multi-select `Match W` / `Match H` sizing, and live collaborator presence badges on the Mood Board toolbar and cards.
- **Notifications, Digests & Activity UX:** Added an unread badge on the Notifications Activity Bar button, `Schedule` and `Workflow` filters, a pending workflow requests summary card with direct Automation panel link, one-click row/comment `Jump`, and an inline `Quiet hours` toggle.
- **Governance & Workspace Standards (`Settings ▸ Grid ▸ New sheets` & Rule Provenance):** Added reusable Column Sets management in Settings, portable `.amstd` Workspace Standards export/import (`standards.export`, `standards.import` for Column Sets, custom Named Styles, Workspace Profiles, and Output Templates), and shadowed-property badges with one-click `Move above` priority reordering in Formatting Studio.

### Changed

### Fixed

### Removed

---

## 0.9.13 — 2026-12-17
### Added

- **Live Multi-User Mood Board Sync:** Collaborators in the same room now see live Mood Board card moves, resizes, locks, image fit changes, section frames, color swatches, and connectors in real time, and late joiners hydrate the current board layout automatically upon connecting.
- **Mood Board Studio V2/V3/V4 (Sticky Notes, Connectors, Alignment, Snap Guides, Lock & Exports):** Added sticky-note cards, clickable card-to-card connectors with an inline label/style/arrow/color editor bar, magnetic drag alignment snap guides, card lock (`Lock card` / `Unlock card` with badge), image fit mode (`Fill (cover)` vs `Fit (contain)`), multi-select marquee with Align/Distribute toolbar controls, multi-page PDF picker, zoom/pan gallery Lightbox (`Previous`/`Next`), and one-click `PNG`, `SVG`, `PDF`, and `PPTX` slide exports.
- **Output Preview Direct Manipulation & Dashboard PPTX Export:** Place `+ Text` and `+ Callout` annotations directly in **Print / plot…** preview (auto-duplicating shipped templates), edit annotation text/size/color inline, nudge with Arrow keys (`2mm`, or `10mm` with `Shift`), remove with `Delete`, re-dock Title & Legend bands (`Top`/`Bottom`), and export live Dashboard packs to `.pptx` slides.
- **File Explorer Folders & Suite Interop Improvements:** Upload/pick whole folders into **File Explorer**, switch Redline/Draft interop imports to pin directly onto **Mood Board**, and open Redline or Draft files via desktop deep-links when running on desktop.

### Changed

- **Full 9-Locale Interior Translations & Verified Live Server Parity:** Localized secondary panels, Mood Board studio controls, Output Preview actions, and Room History pagination across all 9 supported languages (including Arabic RTL), and expanded live multi-user sync verification for Dynamic Views row/column scoping and Published Read-Only Links.

### Fixed

- Hardened macOS release packaging (`.github/workflows/macos.yml`), improved Light/Dark theme contrast and popup stacking hygiene, and expanded non-8-hour calendar round-trip coverage for XER and Schedule XML schedules.

### Removed

---

## 0.9.12 — 2026-12-16
### Added

- **Mood Board / Design Board Mode & Starter Presets:** Added a visual **Mood Board** mode toggle alongside **Kanban** in Board view (`board.setMode`, `moodboard.*`), supporting freeform drag-and-resize cards, frame styles (`Card`, `Frameless`, `Polaroid`, `Blueprint`), card tints, section frames, draggable color palette swatches (`+ Swatch`), canvas textures (`Dots`, `Grid`, `Plain`, `Cork`), masonry/grid/compact auto-arrange, zoom/pan, and drag-and-drop pinning of images, CAD/BIM drawings (`DWG`/`DXF`/`RVT`/`SKP`/`3DM`), PDFs (rendered to cover previews while keeping the full PDF attached), and documents. Added two new presets in **New project or schedule…** and the Start Screen: **Mood Board & Design Studio** and **Blank Mood Board / Pinboard**.
- **File Explorer Rail Panel (`File Explorer`):** Added a local directory browser panel on the Activity Bar (`panel.files`) with folder picker & quick places on Desktop Tauri (`read_file_bytes` / `list_dir`) plus File System Access / folder-tree selection in the browser, breadcrumb navigation, search and type filters (`All`, `Images`, `PDFs`, `Drawings`, `Schedules`), and direct drag-and-drop or one-click **Pin** to Mood Board / **Attach** to the selected row.
- **Additional Built-In Workspace Profiles (7 Total):** Added 5 role-tuned workspace profiles alongside **Scheduling** and **Project management** — **Design Studio**, **Executive & Reporting**, **Field & Look-ahead**, **Network & Systems**, and **Full Studio** — selectable from the top-right **Profile** switcher, **Tools ▸ Profiles**, and **Settings ▸ General ▸ Profiles**.
- **Full Multi-Language Support & Live Language Switcher (`Settings ▸ General ▸ Language` & Start Screen):** Added instant live switching across `System default` (`auto`) plus 9 full display languages — **English** (`en`), **Español** (`es`), **Français** (`fr`), **Deutsch** (`de`), **Português (Brasil)** (`pt-BR`), **日本語** (`ja`), **简体中文** (`zh-CN`), **한국어** (`ko`), and **العربية** (`ar`, with full RTL document layout while keeping Gantt timelines and formula editors LTR). Non-English translations load lazily as code-split chunks, localize chrome, menus, toolbar/rail controls, views (Grid, Gantt, Calendar, Board, Network), dialogs, and panels, adapt date/number/currency/timescale/calendar formatting via `Intl`, and support bilingual search across Settings and Command Palette while keeping `.ammg` schedule data and conductor action IDs canonical on disk.

### Changed

### Fixed

### Removed

---

## 0.9.11 — 2026-12-16
### Added

- **Network Card Shapes, Connector Styles, Right-Click & Double-Click Editing:** Choose from 7 card shapes (`Rectangle`, `Rounded`, `Pill / Terminal`, `Diamond / Decision`, `Hexagon / Prep`, `Data / Input`, `Document`) per card or canvas, configure connector arrowheads (`Filled`, `Open`, `Diamond`, `Circle`, `Bidirectional`, `Line only`), dash styles (`Solid`, `Dashed`, `Dotted`), thickness, and routing (`Curved`, `Elbow`, `Straight`) across both CPM schedule links and flow edges (`SVG` export parity included), right-click cards or canvas whitespace to add/duplicate/style/connect cards, and double-click any card to edit its title, status, duration, shape, color, and comments (`network.setNodeShape`, `network.setEdgeDefaults`, `network.styleScheduleEdge`).
- **Row & Card Comments Across Every View:** Added a dedicated **Comments** modal (`RowCommentsDialog`) with inline author quick-set (no need to visit Settings first), threaded replies, reactions, edits, resolve/unresolve, and `@mentions`, wired to Grid rows, Board card footers & right-click menus, Calendar task bar menus, and Network card menus/badges.
- **Additional Premade Dashboards, Reports & Report Packs:** Added 5 new premade Dashboard starters (**Multi-Sheet Portfolio Overview**, **Milestones & Deadlines Watch**, **Weekly Field & Team Lookahead**, **Risk, Critical Path & Float Watch**, and **Kanban Flow & WIP** — 10 total), 8 one-click premade **Reports**, and 5 premade **Report Packs**.
- **Plain Network & Plain Project System Presets:** Added 4 domain-neutral Network starters (**Blank Flowchart / Network**, **Process Flow Diagram**, **Hierarchy / WBS Tree Network**, **Dependency Network / PERT**) and 3 domain-neutral Project Systems (**Multi-View Project Workspace**, **Product & Release Launch System**, **Operations & Event Plan System**) in the **New project or schedule** chooser.
- **Universal Row Detail Toggle:** Added the `view.detail` action, a **Row Detail** toggle button in the toolbar, Activity Bar state syncing, and an inline **Hide ✕** button inside Row Detail so it can be toggled off and back on cleanly in every view (Schedule, Board, Calendar, and Network).

### Changed

### Fixed

- **Wider Responsive New Project / Schedule Dialog:** Widened the **New project or schedule** modal (`.modal-new-project`) with a responsive multi-column card grid so desktop viewports show presets cleanly without horizontal scrolling.

### Removed

---

## 0.9.10 — 2026-12-16
### Added

### Changed

### Fixed

- **macOS Release CI Runner:** Restored `macos-latest` (`arm64`) in the macOS release bundle workflow after GitHub Actions retired `macos-14` (`macos-14-arm64-us-default` unsupported).

### Removed

---

## 0.9.9 — 2026-12-16
### Added

- **Design-Phase Systems & Multi-View Project Presets (`StartScreen`, `TemplateDialogs`, `BoardView`, `checklist`, `Dashboards`):** Added 6 shipped presets (`project.listPresets`, `project.newFromPreset`) spanning the full Architect / Pre-Design -> 30% SD -> 60% DD -> 90% CD -> AHJ Permit -> 100% IFC -> Bidding -> CA -> Closeout lifecycle: **Design-to-Construction System** (4 linked sheets: Master Schedule, Design Phase Board, Drawing Set & Submittals, and Phase-Gate Flow Network + All-Sheet Portfolio Dashboard), standalone **Design Phase Schedule**, **Design Phase Board**, **Phase-Gate Flow Network**, **Design Phase Portfolio & Dashboard**, and **Blank Kanban Board**; added 4 AEC gate checklist templates (`30% SD Gate`, `60% DD Gate`, `90% CD QC`, `100% IFC Release`), **Design Phase Gate** dashboard starter, and **Create Design Phase Board** empty-board starter.
- **Revamped New Project / Schedule Dialog & Quick Start (`StartScreen`, `NewScheduleDialog`):** Rebuilt **New project or schedule** with category filter tabs (`All`, `Project Systems`, `Design Phase`, `Schedules`, `Boards`, `Network & Flow`, `Your Templates`), workflow badges, optional start-date handling for non-date boards/flows, an **Open in view** selector, and 1-click Start Screen Quick Start preset cards.
- **Direct All-Sheet Dashboards & Master Network View (`DashboardView`, `NetworkView`):** Bind any Dashboard metric or chart directly to **All project sheets** without saving a cross-sheet report first, toggle **All sheets** in the **Network** canvas to see multi-sheet horizontal bands with dashed cross-sheet predecessor links, arrange by **Status lanes**, and customize individual Network card colors (`network.setNodeColor`).
- **Live Collaboration Sync Bridge (`canvasSync`, `extendedSyncBridge`):** Added a unified coalescing bridge ready for Server `1.5.0` real-time attachments, per-row checklists, and network canvas patches while maintaining full `1.4.0` wire compatibility.
- **Daily Workflow Ergonomics (`BoardView`, `RowDetailPanel`, `CalendarView`):** Click any Board card tag pill to filter lanes immediately, `Shift+Click` cards to open a multi-card bulk bar (**Move to lane**, **Add tag**, **Delete selected**), apply reusable checklist templates (**Site Inspection**, **Submittal Review**, **Design Handoff**, **Closeout & Punch**) inside **Row Detail** (`row.checklist.applyTemplate`), and click `+` on any Calendar month day header to quick-add a task scheduled on that date.
- **Native Amalgative Redline & Draft Integrations (`DocumentsPanel`, `RowDetailPanel`, `interopActions`):** Import Amalgative Redline markups (JSON/CSV) into a non-date Kanban punch-list sheet (`interop.importRedlineMarkups`), import Redline takeoff quantities grouped by space (`interop.importRedlineTakeoff`), import and export Amalgative Draft `.amdpub` publish lists (`interop.importDraftPublishList`, `interop.exportDraftPublishList`), and launch **Open in Redline** / **Open in Draft** from matching linked documents and row attachments.

### Changed

### Fixed

- **Menu & Hover Tooltip Wrapping:** Long hover descriptions now wrap cleanly inside tooltip containers and flip automatically when positioned near viewport edges (`tokens.css`, `Tooltip.tsx`).
- **Accessibility & Contrast Polish:** Improved contrast on inactive unscheduled project sheet tabs (`SheetTabs.tsx`) and aligned accessible names with visible labels on Network zoom and card controls (`NetworkView.tsx`).
- **macOS Release CI Stability:** Pinned the macOS release bundle workflow to `macos-14` (`arm64`) to prevent hosted runner acquisition timeouts.

### Removed

---

## 0.9.8 — 2026-12-16
### Added

- **Non-Date Kanban Board Mode, Checklists & Multi-Select Tags:** Toggle **Dates: On / Off** right in the **Board** toolbar or create an unscheduled Kanban board sheet (`File` / sheet tab menu **New Kanban board (no dates)**). Add inline **Checklists** to any item inside **Row Detail** (with `✓ done/total` progress badges on Board and Network cards), compose new cards rapidly with tags and initial checklist items via **+ New card**, and add a multi-select **Tags** column in one click from the Column dialog.
- **Dashboard Starters, Visual Layout Editor & Chart Cross-Filtering:** Create dashboards in one click from **Executive Summary**, **Schedule Health & Resources**, **Board & Tracker Overview**, and **Cost & Change Control** starters. Toggle **Edit layout** directly inside any open Dashboard to add widgets from the gallery, reorder cards by drag or keyboard, resize `1×–4×` spans, configure settings inline (`⚙ Configure`), and click any chart bar or slice to cross-filter the dashboard and jump to matching Grid rows.
- **Interactive Network View & Milestone Map Routing Parity:** Freely drag cards on the **Network** canvas with optional `Snap 20px`, switch between **Schedule (CPM)**, **Flowchart**, **Hierarchy (WBS)**, and **Hybrid (CPM + Flow)** connection modes, toggle **Curved** or 90-degree **Elbow** connectors, apply **PDM**, **WBS Tree**, or **Status/Lane** auto-arrange presets, box-select cards to **Align** and **Distribute**, drag from card output ports to draw schedule links or custom flow connectors, click any connector to edit labels/styles/types/lags or delete with `Delete`/`Backspace`, and navigate large graphs with the corner mini-map. **Milestone Map** also adds **Straight / Elbow** connector routing and one-click vertical lane alignment buttons.
- **Client Attachment Sync Outbox Bridge:** Added a coalescing offline outbox and capability detector (`capabilities.cloud.attachmentSync` / `productSchemaVersion >= 1.5.0`) ready to stream live attachment ops automatically once supported servers connect.

### Changed

### Fixed

### Removed

---

## 0.9.7 — 2026-12-16
### Added

- **Installable Web App (PWA):** Added `/manifest.webmanifest`, 192 px and 512 px application icons, `<meta name="theme-color">`, `.amsq` `file_handlers` (`launchQueue` open support), and a web-only **Install app** button on the Start Screen when supported by Chromium/Edge browsers.
- **Delete Key on Board, Calendar & Gantt Views:** Pressing `Delete` or `Backspace` while a card, calendar task bar, or Gantt bar is selected deletes the selected item(s) cleanly with a one-click Undo notice (while keeping `Delete`/`Backspace` on the grid clearing cell contents and ignoring active text inputs or toolbar controls).
- **Row Attachment Sync Foundation:** Added pure wire schemas and diff/apply helpers (`attachmentSync`, 256 KiB inline limit with automatic `blobRef` offload support) ready for Amalgative Server `1.5.0` real-time attachment sync.
- **Automatic Cloud Blob Offload & Calendar File Drops:** `row.attachFile` now discovers `capabilities.cloud.blobOffload` from `useCollabStore.serverInfo` (populated via `collab.serverInfo` / `collab.connect`), uploads larger files to `/blobs` storing `blobRef`, and falls back inline automatically when offline or self-hosted; non-image files dropped onto Calendar task bars also attach via `row.attachFile`.
- **Printed Gantt Task Image Controls & Scaling:** Added **Task images** (`showMedia`) and **Task image size** (`mediaScale`: Small / Medium / Large) options to **Output Settings**, scaling custom Gantt image offsets and heights proportionally on printed PDF/SVG/PNG pages (`mediaBadges` `offsetScale`), with `attachmentCount` columns printing cleanly in output tables.
- **Large-Schedule Board & Levelling Optimization (`6k+` rows):** Indexed Board comment/resource lookups in `useMemo` and added connected-component incremental rescheduling (`minProjectFinish` in `schedule.ts` + component-isolated passes & single-move impact checks in `levelling.ts`), keeping 6,000-row Board builds + 6,700-row levelling proposals deterministic in under a second.
- **Multi-Client Collaboration Loopback & Survivor Closure:** Added two-client concurrent edit, Lamport conflict, and remote `@mention` notification E2E loopback tests (`serverIntegration.test.ts`), and added `src/output/png.test.ts` closing the remaining two open `src/output/png.ts` mutation survivors (`38 -> 36` open in `MUTATION_SURVIVORS.json`).

### Changed

### Fixed

- **Accessibility & Theme Polish (Light & Dark):** Fixed project sheet tab roles (`SheetTabs`), Board WIP badge accessible names and card semantics (`BoardView`), and Calendar mouse-down focus preservation (`CalendarView`) across Light and Dark themes.

### Removed

---

## 0.9.6 — 2026-12-16
### Added

- **Board View Overhaul:** Fixed the dead-end empty state with a one-click **Create Status Board** button, added **+ Add lane** and inline lane renaming/recolouring, collapsible lanes and collapsible swimlanes, live drag-and-drop highlight feedback across lanes and swimlanes without altering schedule dates, cover image previews with full-size lightbox view, `% Complete` progress bars, due/overdue/critical badges, assignee initial pills, attachment and comment count badges, file drag-and-drop onto cards, and **Search**, **Sort**, **Density**, and **Covers** toolbar controls.
- **Row File Attachments (`§13.2`):** Attach arbitrary files (PDFs, drawings, photos, specs, up to 10 MiB inline plus optional Cloud blob offload) directly to rows from **Row Detail ▸ Attachments**, by dropping files onto grid rows, board cards, calendar tasks, or Gantt rows, or via `row.attachFile` / `row.listAttachments` / `row.removeAttachment`. View attachment counts in Grid paperclip gutter badges and `attachmentCount` columns, and Save, Rename, preview in a lightbox, or Remove attachments anytime.
- **Images on Gantt & Calendar Views:** Toggle task thumbnails cleanly on **Calendar** (**Month**, **Week**, and **Agenda**) and **Gantt** (`Images` button + `S`/`M`/`L` size selector + `+ Image…`), click any thumbnail for a full-size lightbox, drag files onto tasks or days to attach pictures, right-click any Gantt bar for **Attach image…**, and drag or corner-resize Gantt task images directly on the chart.
- **Grid Ergonomics & Column Presets:** See colour-coded initials pills on `contact` and `resourceAssignment` cells, open **Row Detail** in one click from the `↗` trigger on selected primary task cells, and create ready-to-use **Status**, **Priority**, **Flag**, or **Owner** columns from one-click **Quick presets** inside the Insert/Edit Column dialog.
- **Cloud Blob Offload & Multi-Device Sync Polish:** Optional `capabilities.cloud.blobOffload` client helper for offloaded binary attachments on Amalgative Cloud v0.2.5+ servers, **All** / **Unread** / **Mentions** filter pills in **Notifications**, and clickable `Live` / `Share & Sync` status controls in the status bar to jump directly to the Permissions & Room panel.

### Changed

### Fixed

### Removed

---

## 0.9.5 — 2026-12-16
### Added

- **Formatting & Styles Studio + Conditional Formatting Programming:** Open the 4-tab studio (**Item style**, **Styles**, **Rules**, **Look**) from the top-level **Format** menu or by right-clicking any Gantt bar (**Edit bar style & formatting…**). Create and apply reusable named styles, add dynamic rules from one-click **Quick recipes** (*Overdue*, *Due in 7d*, *Starting this week*, *Critical*, *Near-critical*, *Completed*, *Behind baseline*) with 10 new comparison and time-relative operators (`>=`, `<=`, `isBefore`, `isAfter`, `isToday`, `isInPast`, `isInFuture`, `isInNextDays`, `isInLastDays`, `isThisWeek`) that re-evaluate live as dates advance, preview rule bar/text swatches inline, and drag-to-reorder rule priority.
- **Toolbar Quick-Format Controls & Time Quick Filters:** Toggle bold/italic, pick quick bar and row colours, apply saved style presets, and clear custom overrides directly from the view toolbar, plus filter tasks with new **Due in 7d** and **This week** quick-filter chips.
- **Formula Functions, Cell Autocomplete & Grid Shortcuts:** Evaluate `TODAY()`, `DAYS()`, `IFERROR()`, `COALESCE()`, `LEFT()`, `RIGHT()`, `MID()`, and `TRIM()`, see live function signature hints and `[Column]` completions when typing `=` formulas in the grid, freeze/unfreeze leading columns from the column header context menu, and drag-and-drop URLs or files onto grid rows to attach linked documents.
- **Subscribable Calendar Feeds & Vector QR Code Annotations:** Publish subscribable `webcal://` / enhanced `.ics` feeds with refresh directives (`File ▸ Export ▸ Calendar feed (webcal / ICS)…` and **Permissions ▸ Published links**), and embed crisp vector QR code annotations in printed schedules and PDFs via **Output Settings ▸ Add QR code**.
- **Scheduled Report Packs & Due Pack Banner:** Configure recurring delivery schedules (`daily`, `weekly`, `fortnightly`, `monthly`, UTC time, and recipients) on saved Report Packs and produce overdue packs in one click from the **Packs** panel or the **Due report pack** banner.
- **Linked Documents Panel & Expanded Global Search:** Track per-row drawings, submittals, URLs, and days-of-cover status badges (`Late`, `At risk`, `Covered`, `URL link`, `Unscheduled`) in the **Linked documents** panel, and search across **Milestone maps**, **Linked documents**, and **Workspace rooms** in Global Search (`Ctrl`/`Cmd`+`Shift`+`F`).
- **Multi-Sheet Resource Capacity Heatmap & Portfolio Master Rollup:** Switch the **Resource load** pane (and the **Resources** panel entry) to **Capacity heatmap** to view per-resource utilization percentages across active periods and jump to contributing tasks on click, and inspect cross-sheet task, critical, overdue, milestone, and date-span metrics in the **Portfolio rollup** card inside **Reports**.

### Changed

- **Unified Rail Drawer Header & Compact UI Polish:** Added a consistent header bar with close action across all rail panels, scrollable long dropdown menus clamped cleanly to the viewport, custom thin scrollbars across panels/menus/pickers, and refined card spacing and input alignment.

### Fixed

### Removed

---

## 0.9.4 — 2026-12-16
### Added

- **In-app AI Assistant & Agent settings:** Configure your preferred AI provider, model, custom endpoint URL, and action confirmation policy under **Settings ▸ Agent ▸ AI** with local-only API key storage, chat with live token streaming and cancellation in the **AI Assistant** panel, use built-in quick prompt templates, run multi-turn read-only schedule queries automatically, probe Remote Collaboration MCP (`POST /mcp`) endpoints, toggle context chips (**Selected row** / **Critical path**), and review or edit proposed action arguments before confirming.
- **PDM / PERT Network Diagram view:** Open the interactive Network Diagram (**View ▸ Network diagram** or the toolbar **Network** button) to inspect tasks arranged left-to-right by topological logic depth, filter by search text or **Critical only**, include or hide summaries, zoom or fit to screen (`f`), export crisp **SVG** or 2× **PNG** diagrams, and click any card or use arrow keys (`↑`/`↓`/`←`/`→`) to highlight its dependency chain and select it in the schedule.
- **Forensic Delay Analysis:** Run As-Planned vs. As-Built baseline comparisons, Time Impact Analysis (TIA), and Collapsed As-Built (But-for) models directly inside **Impact and recovery** and export reports as Markdown, CSV, or JSON.
- **Update Requests & Approval Workflows:** React to submitted update requests and approval decisions in Automation rules, compose new workflow requests directly from the **Workflow Requests** view, and spot pending requests via Grid gutter and Row Detail badges.
- **Gantt necking & Print/Output layout polish:** Show thinned working-day necks on collapsed Gantt summaries (toggleable in **Schedule look**), re-dock the Title Block and Legend bands to Top or Bottom in Output Settings, drag callout arrow tips in the Print Preview, and upload custom `.ttf` / `.otf` fonts for preview measurement and PDF embedding.
- **Time Capture approved-hours feed:** Switch approved-hours feed modes (`Off`, `Suggest`, `Automatic`) in the **Resources** panel, import CSV or JSON approved hours by row ID or task name, preview proposed `Units % complete` and `Remaining Duration` changes while leaving physical `% Complete` untouched, and apply approved updates in one click.
- **Amalgative Server v0.2.1 & v0.2.4 collaboration & identity integration:** Send Sequence's product-specific handshake (`product: "sequence"`, `productSchemaVersion: "1.4.0"`), inspect server capabilities (`GET /info`), discover workspace rooms (`GET /workspace/sheets`) and manage permissions/published links using scoped `amw_…` workspace-owner tokens, paginate durable server Activity Log history with **Load older history**, sign in via Email OTP (`expiresInSec` + `expiresAt`), OIDC SSO, or the browser `/login?app_redirect=` handoff (`#token=`), list or sign out active devices (`GET /auth/sessions`, `POST /auth/logout-others`), handle graceful `1001 server_shutdown` closes by resetting reconnect backoff, and authenticate both room WebSockets and Remote MCP probes (`POST /mcp`) with vouched `ams_…` tokens.

### Changed

### Fixed

- Fixed a React re-render loop in the Row Detail comments section when selecting tasks with workflow requests enabled.

### Removed

---

## 0.9.3 — 2026-12-15
### Added

- **Schedule look customization & Grid density presets:** Configure Gantt weekend shading (`Subtle`, `Bold`, `Hatched`, `Off`), timeline grid lines (`Both`, `Vertical`, `Horizontal`, `None`), link line weight, default bar corner radius, bar label font size, and toggles for progress shading, Today marker, and critical-path highlight from the Style panel (**Schedule look**) and **Settings ▸ Interface ▸ Theme**, alongside one-click Grid row density presets (**Compact** / **Normal** / **Comfortable**), row banding, and indentation guide toggles.
- **Colored & multi-select dropdown columns:** Assign pill colours to dropdown options, enable **Allow multiple** on dropdown columns when creating or editing lists, select multiple values with checkmarks in the cell picker, render colored pills in Grid cells, and show colored pill headers on Board lanes.
- **Quick Filter bar, live Selection Summary, and Grid gutter controls:** Toggle the Quick Filter bar from the toolbar to filter Grid and Gantt together by search text or quick chips (**Critical**, **Milestones**, **Incomplete**, **Overdue**); see live `Cells`, `Sum`, `Avg`, `Min`, and `Max` stats whenever 2 or more cells are selected; collapse or expand all summary rows in one click from the Grid top-left gutter; and click row gutter comment badges to jump straight to row comments.

### Changed

- **Board lane virtualization & faster resource levelling:** Virtualize Board lanes with 40 or more cards for smooth scrolling on large schedules, reuse compiled calendars and graph structure across resource levelling passes for faster proposals, and lazy-load the keyboard shortcuts table.

### Fixed

### Removed

---

## 0.9.2 — 2026-12-15
### Added

- **Rich item & bar appearance customization across views.** Open **Style** from the toolbar, **View ▸ Item & bar style…**, Grid's **Style this row…**, Board's **Style…**, Calendar's **Style…**, or a Gantt bar's right-click menu to customize selected items (`format.setRowStyle`) or conditional formatting rules (`rules.setFormat`) with one-click presets, fill patterns (`Solid`, `Gradient` with angle, `Hatch`, `Cross-hatch`, `Dots`), bar shapes, corner radius, borders/dashes, shadows, progress fill colour, start/end caps, milestone shapes, bar labels and label colours, label slots, and row/card typography (`bold`, `italic`, background, text colour) reflected across Gantt, Grid, Board, Calendar, and Output Plot.
- **Bidirectional duration dragging on Gantt and Calendar.** Drag either the **start (left)** or **finish (right)** edge of a task bar in Gantt view or Calendar view to resize duration while keeping the opposite edge anchored and respecting schedule constraints; tasks with `1d` or unset durations also show resize handles and resize smoothly.
- **Dropdown list authoring and inline cell picker controls.** Define, reorder, bulk-edit, and restrict dropdown options directly when creating a column (**Insert ▸ Column…**), via **Edit dropdown list…** from the column header menu or cell picker, or inline with `+ Add "…" to list` when typing a new choice into an unrestricted dropdown cell; open any dropdown cell picker in one click via its `▾` button, and retain distinct values when converting existing columns to Dropdown.
- **Grid date input, calendar picker, and global/column date format menus.** Edit dates directly by typing or picking from an inline calendar popover, toggle global date formats (**View ▸ Date format**) or per-column formats (**Data ▸ Column date format** and column header menus), and append new tasks directly from the `+` control at the bottom of the Grid.

### Changed

### Fixed

- **Dropdown and context menu scrolling.** Keep long context menus scrollable within the viewport without dismiss-on-internal-scroll glitches.

### Removed

---

## 0.9.1 — 2026-12-15
### Added

- **Schedule of Values & Payment Applications.** Create outgoing main-contract or incoming subcontract SOV sheets in the Cost panel, track previous/this-period/stored materials and retention (including stepped release milestones), record certifications and disallowances, propose billing from physical progress, and export US continuation, UK interim valuation/notice, and neutral CSV/JSON/XLSX schedules.
- **Multi-sheet & Sheet Summary portfolio reports.** Scope any report to `All project sheets`, explicit sheet sets, or a sheet name pattern (`*Phase*`), or switch to Sheet Summary mode to build live portfolio rollups across schedules, SOV sheets, and Change Control sheets with in-place editing back into sibling sheets.
- **My Work & cross-sheet workload view.** View every task and upcoming milestone grouped by bucket (`Overdue`, `Today`, `This week`, `Later`, `Unscheduled`, `Completed`) for any project person across all sheets via the Resources panel (**Open My Work…**), update progress directly, and jump straight to the underlying task.
- **Cross-sheet automation & in-app update/approval requests.** Rules can now move or copy rows to sibling sheets, create cross-sheet linked tasks (`FS`/`SS`/`FF`/`SF` with lag), request structured column updates, and run sequential or parallel approval workflows with outcome column writes and lock-on-approval—all actionable from the Automation panel's **Requests** view.
- **Cross-app interoperability workflows.** Import approved timesheet hours in `off`, `suggest`, or `automatic` mode (updating `% Complete (Units)` and remaining duration without touching physical progress), evaluate external change-order fragnets inside sandboxed scenarios, track document links with days-of-cover checks (degrading to plain URLs standalone), export payment certification handoffs, and audit bound model quantities.
- **Cross-sheet Resource Load chart scope.** Toggle between **This schedule** and **All project sheets** in the Resource Load chart header to spot combined resource over-allocations across sibling schedules and click straight into any contributing row.
- **Reusable Column Sets.** Save custom non-system columns from any sheet under a workspace-wide name in the Views panel and apply them across sibling schedules without overwriting conflicting column types.
- **Project-wide search & JSON audit export.** Search (`Ctrl`/`Cmd`+`Shift`+`F`) now scans all sheets in multi-sheet projects and switches tabs on jump, and the Activity Log panel can export a structured JSON audit bundle alongside provenance, automation runs, and workflow approval decisions.
- **Streamable HTTP MCP server transport.** Expose Sequence's conductor tools over HTTP with Bearer token authentication alongside stdio MCP.

### Changed

- **Automation availability.** Cross-sheet row actions and in-app update/approval requests are now active; only server-backed outbound email and external form triggers remain listed as unavailable in local builds.

### Fixed

### Removed

---

## 0.9.0 — 2026-12-15
### Added

- **Recurring tasks.** Insert repeating tasks (daily, weekly, or monthly by day or nth weekday) via **Insert ▸ Recurring task…** / **Change how it repeats…**, with individual trackable occurrences, calendar-aware non-working-day adjustment, recurring Gantt timeline markers, quality check awareness, and Schedule XML/task-template round-tripping.
- **Per-person working calendars.** Configure each resource's own working days, daily hours, and leave date ranges in the Resources panel (saved in `.amsq`, synced live in rooms, shown in the Resource Load chart and Gantt progress line, and exchanged via Schedule XML and XER).
- **Levelling you approve.** **Schedule ▸ Level resources…** and **Level selected tasks…** now present an interactive proposal review with Gantt ghost bars, per-move accept/reject toggles, unfixable conflict reasons, single-step undo, and over-capacity period descriptions on the Resource Load chart.
- **Editable, comparable, and shared scenarios.** Compare up to four scenarios side by side (**Schedule ▸ Scenarios ▸ Compare scenarios…**), edit tasks directly inside any scenario, adopt new columns added inside scenarios, export comparisons to CSV/XLSX, and share scenarios with room collaborators (including per-scenario comment threads).
- **Live column sync & offline outbox.** Collaborator column operations (add, retype, formula, formatting rules, move, delete) now sync live in rooms, and offline edits persist in an outbox that replays on reconnect with conflict resolution (`Keep theirs` / `Keep mine`).
- **Task templates (`.amtask`).** Save and insert reusable linked task groups (including recurring patterns and resources) across schedules via **Insert ▸ Save as task template…** / **From task template…** and File ▸ Import.
- **Board swimlanes & interactive Calendar editing.** Group Board view by person swimlanes with keyboard card moves, drag-move/resize Calendar spans with per-person days-off hatching and keyboard nudges, and save Board/Calendar axes inside Saved Views (`Ctrl+Shift+D` duplicates selected rows).

### Changed

- **`.amsq` file format schema 10.** Carries per-person calendars, recurring patterns, scenario recurrences, and saved-view board/calendar settings alongside multi-sheet and hammock data (older files upgrade automatically; files saved by this version require this build or newer).

### Fixed

### Removed

---

## 0.8.2 — 2026-12-15
### Added

### Changed

### Fixed

- **Web & production bundle startup crash.** Removed a circular Rollup chunk split between action modules that caused a \`ReferenceError\` before the app mounted in \`0.8.0\` and \`0.8.1\`, and added a circular-chunk guard to the release bundle audit.

### Removed

---

## 0.8.1 — 2026-12-15
### Added

### Changed

- **Sequence Green default accent.** The Dark, OLED, and Light themes now use Sequence Green (`#22c55e` on Dark/OLED, `#157a3a` on Light for WCAG AA contrast) as the default accent and selection colour.

### Fixed

### Removed

---

## 0.8.0 — 2026-12-15
### Added

- **Board card-field picker.** Choose which columns display on Board view cards (persisted with saved views) via the toolbar **Fields** menu or `view.setBoardFields`.
- **View-rule & currency fidelity on plotted output.** Plotted reports and previews filter view-scoped conditional formatting rules against the active view and print the programme base currency and EAC formula in the title block when costing is enabled.
- **Change Control ledger sheets & revised BAC.** Create unscheduled Change Control sheets (`project.addChangeSheet` or the **Cost** panel button) to track Approved/Pending budget deltas, Committed, and Actual amounts across currencies, roll Approved deltas into Original vs. Revised BAC (`cost.changeSummary`), and export cost-code breakdowns as CSV (`cost.exportChangeSummaryCsv` or **Export CSV**).
- **Board inline quick-add cards.** Add new rows directly inside any Board lane (including active swimlane values) via **+ Add card** as a single undo step without changing task dates.
- **Calendar & Gantt project-calendar alignment.** Calendar view (including a project-calendar badge and holiday exception labels) and the Gantt chart (non-working day shading and progress line) now follow the active project calendar, with **Today** and **Critical only** toolbar controls in Calendar view, and plotted outputs/previews honor the active project calendar shading and legend.
- **Dashboard & output Change Control integration.** Dashboard **Cost** summary widgets roll in sibling Change Control sheets to display Approved budget changes, Revised budget (BAC), Pending changes, and Committed totals alongside earned-value metrics, plotted title blocks include the Change Control Revised BAC note when populated, and the Dashboards panel includes a one-click **Cost & changes starter** preset.
- **Cross-sheet formula references.** Formulas can now reference columns on sibling sheets using `SheetName![Column]` or `'Quoted Sheet Name'![Column]` inside aggregate and lookup functions (`SUM`, `SUMIF`, `COUNTIF`, `AVG`, `MIN`, `MAX`, etc.) with unified multi-sheet topological evaluation, cycle reporting, and a sibling-sheet picker inside the column formula dialog.

### Changed

### Fixed

- **Gantt progress handle drag, cycle-link notice & sub-day summary spans.** Dragging a Gantt bar's `col-resize` progress handle now updates `% Complete`, `Remaining Duration`, and completion dates cleanly with live preview and single-step undo; rejected circular Gantt link drags show an explanatory refusal notice; and sub-day Hour Precision mode no longer appends `+1/480d` float tails to summaries ending in point milestones.
- **Resource drop targeting, Resource Load bounds, cross-sheet picker labels & Workspace Profiles.** Dropping a resource from the Resources rail onto a Gantt bar reliably targets the task row under the pointer (skipping summaries/hammocks and preventing duplicate unbounded assignments); the bottom **Resource load** chart caps cleanly inside the Schedule pane above a docked Detail pane; unnamed sibling rows in Row Detail's predecessor picker omit raw row IDs; and saved Workspace Profiles preserve and restore the Grid/Split/Gantt `splitRatio`.
- **Global timeline undo/redo, manual row date editing & inline comment editing.** `Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y` now undo and redo cleanly when the Gantt timeline, Board, Calendar, or non-input panels have focus; `Start` and `Finish` grid cells are directly editable inline when a task's scheduling mode is set to `Manual`; and comments in Row Detail support inline **Edit** alongside Reply, Resolve, and Delete.
- **Search-to-Settings sync, Find previous, Command Palette ranking & layout resizing.** Jumping to a setting from Global Search no longer triggers a React render-phase state update; Find & Replace now includes a **Find previous** control; the Command Palette prioritizes exact and word-boundary matches above weak substrings; Scenarios clarifies snapshot vs. live-grid semantics; and the side rail and Dockview container clamp overflow cleanly at narrow viewports (`900×700`) and resync layout immediately when restored.
- **Grid dropdown cell editor click commit & selection stability.** Clicking an option inside an open dropdown, contact, symbol, or resource cell picker reliably commits the chosen value without a blur race reverting the cell to blank, and double-clicking cells clears browser text ranges cleanly without uncaught `IndexSizeError` exceptions.
- **Board card field values & `Escape` handling.** Toggling derived schedule columns (`Start`, `% Complete`, etc.), formula columns, or resource assignments in Board **Fields** now renders their computed values on cards matching the grid, and pressing `Escape` inside an open Board selector dropdown closes only the dropdown instead of dismissing the Board dock tab.
- **Gantt tab repaint & sheet-switch activity history.** Switching back to the Schedule tab from Board or Calendar (or switching between workbook sheets) immediately repaints the Gantt canvas, and switching sheets no longer logs false `Row deleted` / `Row created` entries in the Activity Log.
- **Row Detail, Views summary, Quality Check 12, Calendar notes & rail layout polish.** Row Detail now renders computed formula column values and rounds `Total cost` and cost variances cleanly without IEEE-754 float tails; Views summarizes active and saved structured filter rules; DCMA Check 12 (`Critical path test`) displays human-readable row numbers and task names instead of internal IDs; the Working Calendar dialog supports `YYYY-MM-DD: Label` holiday/extra-day notes; and narrow Permission rail inputs and Milestone Map toolbars wrap/fit without clipping or spurious scrollbars.
- **Board view refresh on new lane columns.** An already-open Board view automatically selects a newly added dropdown, contact, symbol, or checkbox column (and falls back cleanly if a grouping column is removed) without needing to close and reopen the Board tab.
- **Dashboard modal header button sizing.** Primary `.btn` and `.tool` controls no longer wrap or vertically clip inside flex headers (such as **Take snapshot** and **Export as PDF…** in Dashboard view).

### Removed

---

## 0.7.1 — 2026-12-13
### Added

- **Multi-currency UI.** Added base currency selection, missing exchange-rate alerts, and effective-dated exchange rate controls in the **Cost** panel, plus per-rate currency selection and currency badges in the **Resources** panel.
- **Cross-sheet predecessor autocomplete & sheet tab context actions.** Added `Sheetname:row` autocomplete suggestions in the Grid Predecessors cell editor, a quick predecessor link picker in **Row detail**, and right-click sheet tab actions (Rename, Duplicate, Move left/right, Enable/Disable scheduling, Delete) via `project.duplicateSheet`, `project.reorderSheet`, and `project.setScheduleEnabled`.
- **Data-date reporting cadence.** Added **Data-date cadence** (`none`, `weekly`, `fortnightly`, `monthly`) under **Settings ▸ Scheduling ▸ Progress**, a status-bar indicator when a reporting period is due or overdue, and the `schedule.dataDateCadence` read action to calculate the next reporting date and affected rows.
- **Board per-lane soft WIP limits.** Click any lane counter on the Board view (or dispatch `view.setBoardWipLimit`) to set a soft work-in-progress card threshold stored with the view; over-limit lanes show an amber warning indicator without blocking card moves or changing task dates.
- **View-scoped conditional formatting rules.** Conditional formatting rules can now target specific saved views (`Views` selector in the Rules panel and `rules.setViews`) or apply across all views by default, resolved live across the grid, Gantt, and row provenance inspector.

### Changed

- **Web bundle code splitting & UI cleanup.** Split vendor/panel chunks cleanly so the initial web entry bundle drops under 375 kB (120 kB gzip) and decomposed core shell/grid/menu components.
- **CI runtime hygiene.** Upgraded GitHub Actions cache and artifact steps across all workflows to Node 24 major versions.

### Fixed

### Removed

---

## 0.7.0 — 2026-12-13
### Added

- **Editable PPTX slide export.** Added a pure OOXML presentation exporter generating native editable slide shapes, connectors, curves, text boxes, and images across `output.exportPptx`, the File/Export menu, and the Output preview.
- **Multi-currency costing.** Schedules now support configurable `baseCurrency` and effective-dated `exchangeRates`, resource rates in foreign currencies, column currency conversion across cost totals, cash flow S-curves, and earned value, plus `cost.currencies`, `cost.setBaseCurrency`, `cost.setExchangeRate`, and `cost.removeExchangeRate` actions.
- **Multi-sheet projects, cross-sheet links, & project settings.** Projects now support multiple schedule sheets via a bottom tab strip and `project.*` actions, cross-sheet predecessor links (`Sheetname:row` and `'Quoted Name':row`) evaluated across all sibling sheets by the scheduling engine, and project-scope overrides for scheduling quality thresholds (`quality.highDays`, `quality.tolerancePercent`, `quality.checksSkipped`) beneath workspace policy locks.
- **Hammock / level-of-effort rows.** Bind a row's start and finish to any two endpoints on the sheet in **Row detail** or the hidden **Hammock** column (`2S..6F`): its span stretches and shrinks automatically with its endpoints, calculates calendar-aware read-only working duration on its own calendar, carries resources and cost normally, stays driven rather than driving (cycles rejected cleanly), and keeps its last span with a visible broken-hammock warning if an endpoint is deleted.
- **Blank output templates & default page size.** Added **Report ▸ New template…** (and Settings ▸ Output ▸ Templates creation) seeded from **Default page size** in **Settings ▸ Output ▸ Export**.
- **Workspace calendar library.** Added **Settings ▸ Scheduling ▸ Calendars** to save working calendars to the shared workspace library and apply them to any programme as its project calendar or as named per-row calendars.
- **Developer diagnostics logging.** Added **Verbose logging** in **Settings ▸ Advanced ▸ Developer** to capture opt-in action dispatch timings and read/clear them via `developer.diagnostics`.

### Changed

### Fixed

### Removed

---

## 0.6.5 — 2026-12-13
### Added

### Changed

- Desktop update feeds on GitHub Releases now use the `updates-<channel>` release tags (`updates-release`, `updates-rc`, `updates-beta`).

### Fixed

- Linux AppImage packaging now normalizes directory and runner permissions before repacking so builds succeed with current `appimagetool`.

### Removed

---

## 0.6.4 — 2026-12-12
### Added

#### Working on several tasks at once

- **Select several bars on the Gantt.** **Ctrl-click** (Cmd-click on a Mac) a bar to add it to
  the selection or take it out, **Shift-click** to select every row from the last one you clicked
  to this one, or **drag on empty timeline space** to draw a box — every bar it touches is
  selected. Hold Ctrl/Cmd or Shift while drawing to add to what is already selected; Esc while
  drawing puts the old selection back. Take the pointer past the timeline's edge while drawing
  and the timeline scrolls that way — faster the further past you go — so the box can reach bars
  that were off screen. Selected bars are outlined, and the grid shows the same rows selected:
  Ctrl/Cmd-click works in the grid too, and a range selected in the grid selects those bars.
- **Move several bars at once.** Drag any one of the selected bars and they all move by the same
  number of days, with a preview of every row that would move while you hold it; or press
  **Alt+Shift+←/→** to move them all a day. Each row moves the way it would on its own: a task not
  yet started gains a Start No Earlier Than and what follows it moves too; a started task moves its
  actual start and a finished one both actual dates; a manual task's start moves. Each one stops at
  its own limit — the earliest date its links allow, or the data date (today without one) for an
  actual date — and summaries and locked rows are left alone. It is one Undo step, and one message
  says what happened: "Moved 3 tasks 2 days later; 1 stopped at its logic limit (Blinding)." Esc
  while dragging cancels with nothing changed. Dragging a bar's end still resizes just that bar,
  and a plain click on one of the selected bars selects only it.
- **Link selected tasks / Unlink selected tasks.** Select several tasks and choose **Schedule ▸
  Link selected tasks** or press **Ctrl+L** (Cmd+L). The tasks are chained finish-to-start in the
  order the schedule shows them, top to bottom, whatever order you clicked them in, and the dates
  move at once. Summary rows are left out of the chain (their dates come from their tasks), a pair
  that is already linked is left as it is, and a locked task is skipped; one message says what
  happened — "Linked 4 tasks in a chain (2 links); 1 pair was already linked." If any new link
  would make a loop, nothing is linked and the message names the two tasks. **Unlink selected
  tasks** (**Ctrl+Shift+U**, Cmd+Shift+U) removes every link *between* the selected tasks and keeps
  their links to tasks outside the selection. Either is one Undo step. Both are also on the
  right-click menu of a bar or a row when several tasks are selected, and greyed, with the reason
  on hover, when fewer than two are.
- **Mark complete, and Mark not started.** Select one or more rows and choose Schedule ▸ Mark
  complete, or right-click a row or a bar. Each unfinished task gets an actual start and an actual
  finish, and its physical % complete becomes 100%. The actuals are stated as of the data date;
  with no data date they are stated as of today, and a task whose planned finish has already
  passed is recorded as finishing on that planned date. An actual is never put after the data date
  or today, and a task that has already started keeps its actual start. A milestone is recorded on
  its own date, and a summary row marks the tasks under it. Rows already finished are left exactly
  as they are, and locked rows are skipped and named. One Undo puts the whole selection back.
  **Mark not started** does the reverse: it clears the actual dates, remaining duration and %
  complete so the task is planned again from its links. Before this, finishing a task meant
  finding the hidden Actual finish column.
- **Duplicate rows.** Edit ▸ **Duplicate**, or **Duplicate** on a row's right-click menu in the
  grid or on a bar's right-click menu on the Gantt, copies the selected rows into one block directly
  below them. A summary brings every row under it. The copies keep their names (no "(copy)" is
  added), values, formatting, resources and cost codes, and are selected afterwards so you can see
  them. Links between the copied rows are copied too, so a duplicated phase is chained the same
  way; links to rows you did not copy are left off, so nothing outside is driven twice. Progress
  starts again: actual dates, remaining duration, percent complete and actual cost are cleared.
  Baselines, comments, attachments and Build quantity links stay with the originals, and the copy
  of a locked row is not locked. A note says what happened — "Duplicated 8 rows (a summary and its
  7 tasks)." — with **Undo**, which removes the whole copy in one step. Rows picked from different
  levels land together, at the level of the last one. It has no keyboard shortcut yet.
- **Find and replace.** Edit ▸ Find and replace…, or **Ctrl+H** (**Cmd+Option+F** on a Mac, where
  Cmd+H hides the app). Type what to find and it counts as you type — "12 matches in 9 rows" — and
  tints every matching cell in the grid. **Find next** (or Enter) steps through them in the grid's
  order, **Replace** replaces the one you are on and moves on, and **Replace all** does the lot as
  **one undo step**, then says what it did: "Replaced 12 in 9 rows; 2 locked rows skipped; 1 value
  refused by the Duration column."
  - Options: **Match case**, **Whole word** and **Regular expression** (with `$1`-style groups in
    the replacement; a pattern that is not valid is said in words and nothing runs).
  - Look in **all columns**, **chosen columns**, or **the selected cells only**.
  - A replaced value must still fit its column: a duration must read as a duration, a number as a
    number, a date as a date, a restricted dropdown as one of its values, and the column's
    validation rules apply. Anything that does not fit is left alone and counted.
  - Locked rows are skipped and counted. Calculated columns — Start, Finish, the floats, formula
    columns, a summary's duration — are never changed, and a cell holding a formula is left alone.
- **Copy formatting — a format painter.** Click the paintbrush on the toolbar (or Edit ▸ **Copy
  formatting**, or **Ctrl+Alt+C** — **Cmd+Option+C** on a Mac), then click a cell or a bar: that row
  takes the formatting. A cell gives what a cell shows — fill, text colour, bold and italic — and
  leaves the target's bar alone; with whole rows selected (or from a bar's right-click menu, or the
  grid's **Copy row formatting**) you copy the row's whole formatting, the bar's colour and style
  included. One click on the brush paints once; **double-click** it to keep painting until you press
  **Esc**. While it is on, the pointer is a paintbrush over the grid and the Gantt and a note at the
  foot of the window says "Click cells or rows to apply the formatting · Esc to stop".
  **Ctrl+Alt+V** (Cmd+Option+V) pastes onto the selected rows, and Shift-click paints a range.
  - What it copies is a row's **own** formatting — the hand-set kind, such as a bar you overrode —
    and pasting **replaces** the target's own formatting rather than adding to it, so copying from
    a plain row clears. There is no formatting of a single cell on its own: the formatting belongs
    to the row.
  - Conditional formatting rules are never changed: a rule still colours whatever the pasted
    formatting leaves unset. Each paste is one undo step, and locked rows are left alone (and
    counted).
  - The grid now also shows a row's own fill, text colour, bold and italic, as printed output
    already did.

#### On the Gantt

- **Zoom with Ctrl+scroll or a pinch, right where the pointer is.** Hold Ctrl (Cmd on a Mac) and
  scroll over the timeline, or pinch on a trackpad, and the timescale zooms smoothly with the date
  under the pointer staying under it. The header switches from days to weeks, months, quarters and
  years by itself as you go, and the "Auto — …" timescale label follows. It is the same zoom as the
  − and + buttons and Ctrl+= / Ctrl+-. Ctrl+scroll over the grid does not zoom the Gantt, and the
  page itself no longer zooms when you meant the timeline. **Shift+scroll pans sideways**; a
  sideways trackpad swipe pans as before, and a plain scroll still scrolls the rows.
- **Zoom to fit and Zoom to selection.** Two new toolbar buttons beside Zoom in, also on the View
  menu. **Zoom to fit** zooms and scrolls the Gantt so the whole programme, first bar to last, fits
  the timeline's width. **Zoom to selection** does the same for the selected tasks — one row, a
  range of rows, or bars picked with Ctrl-click — with a little room either side and the earliest
  start near the left edge. Both leave room for the names drawn to the right of the bars. With
  nothing selected the button is greyed, and hovering it says why. A single milestone zooms in as
  far as the timeline goes. The keys are unchanged: Ctrl+0 and Ctrl+Shift+0 (Cmd on a Mac) with the
  timeline focused.
- **Double-click a summary bar to zoom to it.** The summary's whole span fills the timeline, and a
  notice says what it zoomed to. Double-clicking an ordinary task bar does what it did before.
- **See what a drag will do before you let go.** While you drag a bar, or either end of one, every
  task whose dates would change is drawn where it would land, with its present position faded
  behind it — the dragged task and everything that follows it. Let go to apply it, or press Esc to
  cancel and nothing changes.
- **Right-click a bar for the things you do to a task.** Above the styling items the bar menu
  now offers **Mark complete** and **Mark not started**, **Link to…**, **Unlink…**, **Set
  constraint…**, **Trace drivers** and **Trace successors**, **Add a note…**, **Open details**,
  **Duplicate**, **Copy row formatting** and **Split task here**. Right-clicking selects the bar's
  row, unless the bar is already part of a selection of several, which is kept.
  - **Link to…** draws a line from the bar to your pointer — click the task that should follow it
    (Esc cancels); a link that would be refused (a loop, a summary, one that already exists) is
    drawn red and says why.
  - **Unlink…** lists the task's links both ways, written "Excavate → Blinding", and removes the
    one you pick.
  - **Set constraint…** lists the eight constraints with the current one ticked, and asks for a
    date where one is needed, starting from the bar's own date.
  - **Add a note…** posts a comment on the task.
  - The trace items trace the task you right-clicked; the trace that is on is ticked (choose it
    again to turn it off), and **Clear trace** appears while any trace is showing.
  - Items that cannot apply are greyed and say why when you hover them. Each change is one step of
    Undo, and the notice at the foot of the window says what happened, with **Undo** beside it.
- **Right-click empty space on the Gantt to copy or save the picture.** A right-click anywhere on
  the timeline that is not a bar — beside a bar, between rows, below the last row — opens a menu
  with **Copy Gantt as image** and **Export Gantt as PNG…**. (Before, a right-click beside a bar
  opened that row's bar menu, and one below the last row opened the last row's.)
- **Move a bar a day at a time from the keyboard: Alt+Shift+→ and Alt+Shift+←** with the Gantt
  focused. A press moves the selected task — or every selected task — exactly as dragging it one
  day would, and a move earlier than its logic allows (or an actual date past the data date) is
  stopped and the notice says why. Each press is one step of Undo, with **Undo** in the notice.
  (Alt+← and Alt+→ already pan the Gantt, and collapse and expand rows in the grid, so they are
  unchanged.) From the grid, or with the mouse, it is **Schedule ▸ Move a day earlier** and **Move a
  day later** — the menu shows their keys as "Alt+Shift+→ (Gantt)", because in the grid that key
  indents. It is also in the command palette as **Move a bar by days…**, and linking and unlinking
  as **Link two rows…** and **Remove a link…**.
- **Split a task — pause it and resume it later.** Right-click a bar and choose **Split task
  here**: the work stops on the day you clicked and picks up a day later. The bar is drawn as its
  pieces joined by a thin line across the gap, the finish moves out by the pause, and everything
  that follows the task moves with it. **Drag a later piece** to make the pause longer or shorter
  (at least a day — you see where everything would land while you hold it, and Esc cancels); drag
  the first piece to move the whole task, pauses and all. Right-click the gap and choose **Remove
  split** to close that pause, or **Remove all splits** on the bar. The task's details list its
  pauses with − / + and Remove.
  - The duration stays the work: a 5-day task with a 2-day pause is still 5 days of work, finishing
    2 working days later (calendar days on a task whose duration is in elapsed days, like a cure).
  - A pause is kept as "after so many days of work", so it moves with the task when the task moves.
    A task already started can only pause the work it has left. Each change is one undo step.
  - Saving, opening and working together with others keep the pauses. Exports to Schedule XML
    and XER write the dates as scheduled and say in their report that the pause itself is not
    written; a pause in a Schedule XML file you import is not read yet.
- **Highlight critical path.** View ▸ Highlight critical path (or its toolbar button) keeps the
  critical bars and the links that drive them at full strength and fades everything else on the
  Gantt, so the path stands out. Nothing is hidden or moved. Press it again to turn it off; a saved
  view remembers it.
- **Show only critical.** Data ▸ Show only critical (or its toolbar button) filters the grid and the
  Gantt down to the critical tasks — total float at or below your critical threshold. The summary
  rows they belong to stay on screen, greyed, so you can see which phase each task is in, and the
  toolbar counts only the critical tasks ("7 of 10 rows"). A "Critical only" tag with a ✕ shows while
  it is on, Clear all filters turns it off with the rest, and a saved view remembers it. It combines
  with the filter box: type "rebar" with it on and you get only the critical rebar work.
- **Trace drivers.** Select a task and choose Schedule ▸ Trace drivers (or the toolbar button): the
  chain of tasks that drives it, back to the start of the job, is drawn at full strength on the Gantt
  and everything else fades — the same driving tasks "Why is this date?" names. Schedule ▸ Trace
  successors does the opposite: every task this one pushes if it slips. A tag names the traced task;
  press Esc, its ✕, the button again or Schedule ▸ Clear trace to end it. A trace is not saved with a
  view.
- **See who is over-committed, and when — a resource load chart under the Gantt.** Switch on
  **Resource load** in the view toolbar (or press **Show the load chart under the Gantt** in the
  Resources panel). A chart opens beneath the Gantt, lined up with its dates: it zooms and scrolls
  with the Gantt, so a bar sits under the tasks causing it. Each bar is the busiest day in the period
  — by day, week or month (Auto follows the zoom) — stacked by task or as one bar, against a line
  for the resource's capacity, which steps where a capacity profile changes. **Anything over capacity
  is red**, and these are exactly the days Propose levelling would try to resolve. Point at a bar to
  see its peak against capacity, the person-days and every task loading it; click to keep the list
  open, and click a task to select it in the schedule. Choose whose load to see at the top of the
  chart. With resourcing off, no resources, or nothing assigned, the chart says what to do instead
  of showing an empty graph. It covers this schedule only — load from other projects sharing the
  same people is not included yet.

#### Pictures of the Gantt

- **Copy the Gantt as an image.** Edit ▸ **Copy Gantt as image** puts a picture of what you see on
  the clipboard, ready to paste into a slide or an email: the rows the view shows (your filter and
  folded groups included) across the dates scrolled into view, with task names, bars and the
  timescale, in light colours at twice screen resolution. A note at the foot of the window says
  what was copied — "Copied 9 rows, 5 Jan – 6 Feb, 1800×620". It is drawn the same way as a
  printed Gantt, not a screenshot, so there are no selection marks or scroll bars on it. If the
  clipboard refuses the picture, you are told why and offered it as a file to save instead.
- **File ▸ Export ▸ Gantt as PNG…** saves the same picture at a size you choose: 1280, 1920 or
  3840 pixels wide, any width you type, or a scale of the size on screen. Choose the dates (on
  screen, the whole programme, or from–to), the rows (as the view shows them, or every row), whether
  to include the grid's columns and the title block, and **Light** colours or **Match the app**. The
  dialog has a **Copy to clipboard** button too. With the grid's columns included, each column is
  drawn at its own width, so the picture gets wider rather than cutting headers short.

#### The look-ahead

- **See the look-ahead full size, in the Gantt or the Calendar.** In the Look-ahead panel, **Show in
  Gantt** puts the main schedule into look-ahead mode: the grid and the Gantt show only the
  look-ahead's rows, the timescale is fitted to the window, and the window is tinted on the
  timeline. When "Show what is holding it up" is on, an unstarted task pulled in from outside the
  window is named in red in the grid with a red mark down its edge, and its bar is ringed in red.
  **Show in Calendar** opens the calendar on the window's weeks with only those tasks, and the days
  outside the window dimmed. A blue banner across the view says what you are looking at — "Look-ahead
  · 3 weeks from 2026-10-05", what it is anchored to, and the counts — with Week earlier, Week
  later and **Exit**. Exit, or **Esc** with the schedule or calendar in front, puts the view back
  exactly as it was: your filter, sort, grouping, zoom, divider and open panels are untouched by
  the look-ahead. Opening another schedule leaves look-ahead mode the same way.
- **More look-ahead lengths.** The presets are now 1, 2, 3, 4, 6, 8 and 12 weeks (they were 3 and
  6). Any other length goes in the labelled **Custom length** field, in weeks or in days; a length
  that is not a whole number from 1 to 52 weeks (366 days) is refused with a note rather than taken
  as zero. Every control in the panel now has a label above it.
- **Move the look-ahead window.** "Starts from" offers the data date (as before), today, or next
  Monday, and **Week earlier** / **Week later** step the window a week at a time. The panel and the
  banner always say what the window is anchored to and how far it has been stepped — "anchored to
  next Monday (2026-10-05), stepped 1 week later".
- **The look-ahead remembers its settings with the schedule.** Its length, where it starts, its
  grouping, whether it shows what is holding work up, and the wall-print size are saved in the
  file and come back when you reopen it. Changing them marks the schedule as unsaved, but they are
  not an Undo step, and undoing an edit does not change them back. The week-by-week step is not
  saved: a reopened schedule opens on its usual window.
- **The look-ahead shows what would stop each task starting.** Under each task in the Look-ahead
  panel (View ▸ Panels ▸ Look-ahead, or Schedule ▸ Look-ahead…): a predecessor that has not
  finished ("Waiting on Excavate to finish"), a Start No Earlier Than or Must Start On date still
  to come, and — when resourcing is on — work with nobody assigned and the date a material or
  equipment item with a lead time has to be ordered by. Tasks already under way show none. The
  printed pack's look-ahead carries the same list. Open RFIs, submittals and permits are not
  flagged: those are kept in Record.
- **Click a task in the Look-ahead panel to go to it.** It is selected in the grid and the Gantt
  and scrolled into view. If a filter hides it, the panel says so rather than clearing your filter.
- **Export the look-ahead as a spreadsheet** — the "Export as a spreadsheet…" button in the
  Look-ahead panel saves the window, grouping and options on screen, one row per task with a
  Constraints column; Schedule ▸ Look-ahead as a spreadsheet… exports the three-week view. The
  first row says which dates it covers and the data date it was taken from.
- **Export the look-ahead as a wall print (PDF).** **Export wall print (PDF)…** plots the
  look-ahead one page wide on a large sheet — A1 unless you choose A0, A2, A3, ARCH D, ARCH E or
  ANSI D under "Wall print size" — with the bars over the window, the data date marked, and the
  foreman's columns beside them: why each task is there, start, finish, crew, owner and
  constraints. The type is scaled up with the sheet so it can be read from across a site office.
  The pages after it list every task's constraints in full, one per line. When the look-ahead runs
  to two or more wall sheets each is captioned "Sheet 1 of 3" and so on, so you can lay them out in
  order; a single sheet has no caption. Also on the command palette.

#### Schedules, columns and templates

- **Start a new schedule from a template.** File ▸ New… and the start screen's **New schedule…**
  now open a chooser: **Blank**, three ready-made programmes — **Building fit-out**, **Earthworks
  and drainage package**, and a skeleton **Programme with 5-day and 7-day calendars** — and any
  templates you have saved. Each ready-made one is a small, fully linked programme with an outline,
  owners named by role, and Trade and Area columns (fit-out and earthworks also have a "By trade"
  view). Pick a **start date** (it suggests next Monday) and every date in the template moves with
  it — except calendar holidays, which are real dates and stay put. If the open schedule has unsaved
  changes, the chooser says so before discarding them. On desktop, Ctrl+N (Cmd+N on a Mac) still
  makes a blank schedule at once.
- **File ▸ Save as template…** saves the open schedule's structure as a template for File ▸ New….
  Kept: rows, outline, names and durations, logic, constraints and deadlines, columns (with their
  dropdown lists and formulas), calendars, views, conditional formatting, period bands, reports,
  dashboards, automation rules, and the scheduling, progress and costing settings. Left out: all
  progress (actual dates, remaining durations, every % complete, actual cost), the data date,
  baselines and snapshots, comments and history, scenarios, resource assignments, pictures and
  milestone maps, and locked rows. The dialog lists both before you save. Templates are kept with
  your workspace (the app's settings folder on desktop, the browser's storage on the web), and can
  be renamed or deleted from the chooser. Saving under a name you already used offers to replace it.
- **Lags in calendar days.** Type `ed` after a lag in the Predecessors column to count it in
  calendar days rather than working days, the same way an `ed` duration does: `5FS+3ed` waits
  three calendar days after row 5 finishes, weekends included, and `5SS-1ed` is a one-day lead.
  `+3d` still means three working days. The column shows the lag back as you typed it, and so do
  the lag label on the Gantt, the bar menu's **Unlink…** list and **Why is this date?**. When the
  lag ends on a day the task does not work, the task starts on its next working day.
  - **Schedule XML** brings these lags in and writes them out as elapsed days.
  - **CSV** carries them as typed (`5+3ed`) both ways.
  - **XER** has no calendar-day lag on a single link. On export each one is written as
    the same number of working days, and the export report lists them. On import, an XER project
    set to count every lag on the 24-hour calendar comes in with calendar-day lags.
- **Add, hide and show columns from the grid itself.** Right-click any column heading for
  **Insert column left…**, **Insert column right…**, **Hide column** and **Show hidden columns…**.
  The insert items open the same Add a column dialog as Insert ▸ Column…, and it now says where the
  column will go ("Goes to the right of “Start”"). Show hidden columns… lists what is hidden, your own
  columns first and the schedule's fields (floats, costs, actuals, variances…) in a group of their own,
  each with a **Show** button and a note of where it comes back. The first column holds each row's
  name, so it cannot be hidden and nothing can go to its left — those two items are greyed and say
  why when you hover them. Each insert, hide and show is one step of Undo. Inserting a column inside
  the frozen columns keeps every frozen column frozen (the new one joins them), and Undo puts the
  freeze back too. A **"+"** after the last column heading adds a column at the end of the sheet,
  and an **Insert column** button on the toolbar, beside Add row, opens the Add a column dialog.
- **Symbol columns have a palette, and contact columns a list of people**, where both used to be
  plain text boxes. Add a symbol column from Insert ▸ Column… and choose its set: traffic light,
  traffic light and blue, stars, effort bars, flags or priority arrows. Editing one of its cells
  opens the set as a list of marks: **↑/↓** to choose, **Enter** or **Tab** to write it, or type
  the first letters ("g" then Enter is Green). The cell shows the mark beside the name. Anything
  outside the set is refused with the set named. A contact cell, the Owner included, lists the
  people Sequence knows: you, the people given access to the workspace, the people in the
  resource pool, and every name already typed into a contact column on the schedule. Type to
  narrow the list by any part of a name. A new name is still accepted as typed, and a known name
  typed in different capitals is saved the way the list spells it. A contact column other than
  Owner can hold several people, separated by commas; the list chooses the person after the last
  comma. Dropdown and resource cells use the same list, and so does editing a cell inside a report.
  Also for agents: "List what a column offers" (`column.choices`) returns the same list.
- **You can choose how long the activity log keeps changes.** Settings ▸ Advanced ▸ Data ▸
  "Keep activity for (days)". Changes older than that leave the History panel, row restore,
  deleted-row recovery and the activity-log export. A change exactly that many days old is still
  kept. Zero, the default, has no time limit and keeps the newest 5,000 changes, as before. A firm
  can set it for everyone as a workspace standard and lock it. The History panel says what the
  window is and how many entries it dropped, and counts separately any change dropped while still
  inside the window because the log reached its 5,000-entry limit. The CSV export states the
  window it was cut with. Older changes are never deleted from the saved file, so opening the file
  with a longer window brings them back.

#### Reports, dashboards and analysis

- **Cost widgets for dashboards.** In the Dashboards panel, "Add a widget…" now offers **Cost**
  (budget at completion from the baseline, the plan's total cost, planned value, earned value and
  actual cost at the data date) and **Cost and schedule performance** (CPI and SPI, green at 1 or
  above and red below, with the forecast at completion and the EAC formula it uses named). The
  numbers are the same ones the row details' Earned value section and the S-curve show, and the
  EAC follows the formula chosen there. A figure that cannot be worked out yet shows a dash with
  the reason underneath — no data date, no baseline, nothing marked % Physical — never a 0. With
  costing off, each cost widget (and the S-curve) says so and tells you where to turn it on: the
  Resources panel, "Costing on this project". Approved budget and committed cost belong to
  Amalgative Record, which is not connected yet, so the Cost widget says they are not shown. Both
  widgets print in Export as PDF, are frozen by Take snapshot, and appear in snapshot comparisons
  (CPI 0.90 → 0.75, for example). A snapshot of a dashboard with a Cost widget also adds that
  date's earned and actual cost to the S-curve's history.
- **A Resource load dashboard widget.** Add it to a dashboard for a table of every resource (or one)
  against the weeks, days or months of the programme: each cell shows the busiest day's load, red —
  deeper the further over — where it exceeds capacity. It prints and exports to PDF with the rest of
  the dashboard, and comparing two dashboard snapshots names the change in over-allocated days.
- **Windows analysis: how the finish moved from one baseline to the next.** The Impact and
  recovery panel has a new Windows section. Each pair of baselines, in the order you took them, is
  a window. For each one it shows the dates, how far the project finish moved in working days, and
  the rows driving the finish at the end of the window. It also shows how much of the movement
  each of those rows caused, and the amounts add up to the total. A row that slipped but still had
  float is charged nothing. Rows added during the window are shown together as added scope. You can
  measure to a milestone instead of the project finish. Baselines of only part of the schedule are
  left out, and the panel says which. ⚠ Baselines save dates, not links, so the driving rows are
  worked out from the links as they are today. Also in the command palette as "Windows analysis:
  the finish, baseline to baseline".
- **The milestone map has a presentation mode**, for showing a schedule to a room or capturing it
  for a slide. Press **Present** in the map's top row (or View ▸ Present milestone map, or find it
  in the command palette): the map's control rows and the line under them go, the map grows into
  the space, and the empty "Filter rows…" and "New map name" hints disappear. Markers cannot be
  dragged while presenting; clicking a picture still opens it. **Esc** in the map goes back to
  editing, as does the "Done presenting" button that appears in the corner when the pointer is
  over the map. It is not saved with the file, and closing the map panel ends it.

#### Getting started, getting around, staying up to date

- **A short welcome tour on first launch.** The first time you open Sequence, six quick
  stops point at the panels rail (Settings is at the bottom), the grid and Gantt (drag bars,
  Ctrl+scroll to zoom, Shift+scroll to pan), Mark complete and the data date, the Look-ahead panel,
  reports and export, and Help ▸ Check for Updates…. Back, Next and **Skip tour** move through it,
  Esc skips it, and Tab stays inside the tour box. If no schedule is open it opens the Worked example
  when it needs one to point at. It shows once — take it again any time from **Help ▸ Take the
  tour**. If you already had schedules in Open Recent before this version, it is not shown by itself.
- **The menu bar works from the keyboard.** Press **F10**, or press and release **Alt** on its own,
  to put focus on File; **Alt** + the underlined letter (Alt+F for File, Alt+E for Edit, Alt+P for
  Report…) opens that menu directly. **←** and **→** move between menus, **↓** opens one and moves
  down it, **→** opens a submenu such as Export ▸ and **←** closes it, and **Enter** runs the item
  just as a click would. Greyed items are skipped. **Esc** closes one level at a time and, from the
  menu bar itself, puts you back where you were; **Tab** moves on. On a Mac the desktop app's menus
  are in the system menu bar as before, and Alt (Option) is left alone there so it can still type
  accented letters. If you have given F10 or an Alt+letter a shortcut of your own, yours still wins.
- **Sequence checks for updates by itself** — a few seconds after it opens, then every four hours —
  so a new version is offered without anybody going to Help ▸ Check for Updates…. Until now it never
  checked on its own, on any platform, so an installed copy could sit on an old version saying
  nothing. A check asks GitHub (github.com/amalgative/Sequence) for the latest build, naming your platform (and, like any
  request, your IP address) — nothing else. You can turn this off in Settings ▸ General ▸ Updates,
  About; Help ▸ Check for Updates… still works either way. ⚠ Copies installed before this version do not check by themselves: use
  Help ▸ Check for Updates… once to get it.
- **When a new version is out, the start screen says so with a blue button** beside New
  schedule / Open… / Worked example — "Update to 0.6.5", for example, and "Downloading 0.6.5… 40%"
  while it downloads. It opens the same update panel as the small "↑ Update available" in the
  status bar, which stays for when a schedule is open. Nothing installs until you say so.

### Changed

#### Open source

- Sequence is now open-source software, released under the Apache License 2.0.
- Sequence opens straight into the app. There is no license agreement to read and accept on first launch.
- Builds no longer expire. The start screen no longer counts down the days left, and Help ▸ About no longer shows an expiry date.
- Help ▸ End User Licence Agreement… (as 0.6.3 and earlier label it) is now Help ▸ License…, which shows the Apache License 2.0 and can save a copy of it.
- Help ▸ About names the license and has buttons for the license and the Acknowledgements; Settings ▸ License shows the license instead of when an agreement was accepted.
- Help has a new Open an Issue on GitHub… after Report an Issue… and Request a Feature…. It opens a new issue on Sequence's public GitHub page with your version already filled in. GitHub issues are public and need a GitHub account, so use the email items for anything private.

#### Dragging bars

- **Dragging a bar no longer stops to ask.** Moving an automatically scheduled task still sets
  "Start no earlier than" on it, and what follows still moves with it — but it now happens straight
  away, as one step, and a notice at the foot of the window says exactly what was set, with an
  **Undo** button beside it. Dragging in the Calendar works the same way. Tasks you schedule by hand
  still have their Start written directly.
- **A task cannot be dragged earlier than its predecessors allow.** It stops at the earliest date
  the logic permits, and says why — "Can't start before 2026-01-12 — waiting on Excavate." Summary
  bars still cannot be dragged, and now say so when you point at one or try.
- **Dragging a task that has started or finished moves its actual dates.** Before, it set a
  "Start no earlier than" that changed nothing, because actual dates always win. Now dragging a
  started task moves its **Actual start** (the remaining work follows), and dragging a finished task
  moves its **Actual start and Actual finish** together by the same number of days. On a finished
  task, dragging the left end moves only the actual start and the right end only the actual finish.
  On a started task, dragging the right end still changes its duration and never records a finish.
  An actual date can't be in the future, so the drag stops at the data date — or at today, when the
  schedule has no data date — and says why. It is one Undo step, the notice says what moved ("Actual
  start moved to …"), and Esc cancels. Dragging in the Calendar works the same way.

#### Float

- **A finished task's total float and free float are now blank, as in the established CPM schedulers** — they
  showed 0 (or, upstream of work in progress, a few days of float looking back). Blank
  everywhere float appears: the grid, the row panel, CSV and spreadsheet exports, printouts and PDFs,
  and calendar (.ics) exports. A finished task no longer matches a rule or filter such as
  "Total float less than 5" (use "is empty" to find blanks), no longer raises the low-float
  alert, and is not counted by the quality check's float figures. A summary row whose tasks
  are all finished is blank too; a summary with work left shows the float of the unfinished
  tasks only — its free float now as well. The critical path is worked out from the work that is
  left.

#### Keyboard and screen readers

- **Every dialog and panel can be used with the keyboard alone.** Tab and Shift+Tab reach every
  control in a dialog and stay inside it until you close it; Esc closes it; and focus goes back to
  where you were — usually the grid — so your next key works straight away. This holds for
  Settings, Search, the command palette, Print / plot, reports, dashboards, snapshots, the update
  window, a milestone picture, Unsaved changes, Help ▸ About, Help ▸ License…, Acknowledgements and
  the desktop app's own Open and Save window, as well as the smaller dialogs.
- **Tab moves on out of the grid.** Tab moves one cell to the right, as before, but on the last
  column it now moves on out of the grid (to the timeline), and Shift+Tab on the first column moves
  back out — before, the keyboard could get into the grid and never leave it. End then Tab leaves
  from anywhere in a row. Shift+Tab also now moves one cell left instead of stretching the
  selection.
- **The toolbar and the panel rail are one Tab stop each.** Tab onto the toolbar, then use ← and →
  to move along it (↑ and ↓ on the rail; Home and End jump to the ends); Tab again moves on. Getting
  from the menu bar to the grid took about forty presses and now takes a handful, and Tab from a
  rail icon goes straight into the panel it opened.
- **Every control shows where the keyboard is.** A ring in the theme's accent colour marks the
  focused button, field or tab in both the light and the dark theme, including the filter box, the
  command palette, Search and the Permissions fields, which showed nothing before. Clicking with the
  mouse does not leave a ring behind.
- **Opening a schedule from the start screen puts the keyboard in its grid**, so the arrow keys and
  shortcuts work at once instead of after a click, and whatever you open starts with its first cell
  selected.
- **For screen readers:** the command palette is announced as a dialog with a list you move through
  with the arrows; Help ▸ About and Help ▸ License… are announced by their titles; the timeline says it is a drawing
  of the grid's rows and that the grid is the way to read and edit them by keyboard; and the "+"
  after the last column heading is left to the mouse (Insert ▸ Column… does the same by keyboard),
  so the grid's headings read as the columns they are.

#### Menus and toolbar

- **Menu items that would do nothing are greyed, and say why.** Data ▸ Clear all filters, Clear
  sort and Clear grouping grey out when there is no filter, sort or grouping to clear. In View ▸
  Collapse to level, Expand all greys out when nothing is collapsed, and a level greys out when the
  outline is already collapsed to it or has no rows nested deep enough for it to fold anything.
  Hover a greyed item to see the reason, as with Undo. Run from the command palette anyway, they
  change nothing and tell you so ("No sort is applied", "Nothing is collapsed") instead of
  appearing to work.
- **Greyed toolbar buttons say why.** Hover a greyed button on the toolbar and its tooltip gives
  the same reason the menu gives for that item: "Nothing to redo." on Redo, "Nothing to undo." on
  Undo (the Edit menu now says these too). A greyed button in the toolbar's **More** list says why
  when you hover it.
- **Today says why when it cannot go there.** On a schedule that finished months ago, or has not
  started yet — the Worked example included — the toolbar's **Today** button is greyed, and
  hovering it says why: for example "Today (2026-10-06) is after the end of this schedule's
  timeline (2026-02-10), so there is nothing to scroll to." Ctrl+T (Cmd+T on a Mac) in the timeline
  says the same sentence. Before, both did nothing.
- **Schedule ▸ Baselines ▸ Compare against… and Set the primary baseline… let you pick from your
  baselines instead of typing a name.** Each opens a short list of the schedule's baselines, newest
  first, with the date each was taken (and who took it, when that was recorded), and marks which is
  the primary. Compare against… also offers going back to the primary; Set the primary baseline…
  also offers having no primary. With no baselines yet, both items are greyed with "Take a baseline
  first."
- **A tidier bar menu.** Right-click a bar: "No rule styles this bar" (and "Styled by: a manual
  override") is now a plain line of text rather than a greyed-out item. **Revert to rule** only
  appears when the bar has its own override to revert.
- **The panel rail on the left is reorganised, with new icons.** Panels are now grouped by what
  you are doing, with a thin line between groups: planning (Schedule, Row detail, Views and
  filters, Conditional formatting, Automation), tracking (Baselines, Look-ahead, Quality check,
  Impact and recovery, Scenarios), Resources and Cost, output (Reports, Dashboards, Report packs)
  and team (Comments, Notifications, History, Permissions). **Backups and Settings now sit on
  their own at the bottom of the rail.** Every panel has a new icon, all drawn the same size, so
  Settings no longer looks smaller than the rest and Cost no longer shows a pound sign. If you had
  dragged your icons into your own order, that order is kept, and only Backups and Settings move
  to the bottom. Drag still reorders icons, but Backups and Settings stay at the bottom (you can
  swap the two). Right-click the rail ▸ Reset the rail to get the new grouped order. View ▸ Panels
  lists the panels in the order the rail shows them.
- **Import and export name the file formats rather than other companies' products** — XER, Schedule
  XML and XLSX in the command palette, the save window and the import and export reports. For
  agents and scripts the Schedule XML actions are now `file.importScheduleXml` and
  `file.exportScheduleXml`; the old names still run them.

#### Speed and file size

- **Schedules saved by this version need this version or later to open.** An older Sequence now
  says the file was made by a newer version and asks you to update, instead of failing with an
  unreadable error when a schedule carries one of the new cost widgets.
- **Large schedules are much faster.** On a 10,000-row schedule the grid scrolls smoothly, editing a
  cell shows its result in about a fifth of a second, and the Gantt redraws promptly after an edit.
  Exports that took minutes take moments: XER export went from several minutes to a fraction of a
  second, and spreadsheet and schedule XML exports from half a minute to about a second. Nothing about
  the results changes.
- **Large schedules save to much smaller files.** Every row stores a short code that keeps it in
  its place among the rows around it, and on a big imported or pasted programme those codes grew
  very long — at 10,000 rows they were most of the file. They now stay a few characters long, so a
  10,000-row schedule saves to about 3.4 MB instead of 13.3 MB, and saves faster. A schedule saved
  by an earlier version opens exactly as it was, rows in the same order; if it is not shared, it
  is shrunk when you open it and the next save writes the smaller file. A shared schedule keeps its
  existing codes, so opening it never sends a burst of changes to everyone else in it.

#### Installing and the app icon

- **Linux: the AppImage download no longer has a version in its name** — it is
  `Amalgative-Sequence_amd64.AppImage`. Sequence updates an AppImage in place and keeps the name you
  downloaded, so an older name such as `…_0.6.2_amd64.AppImage` can hold a newer version. A file you
  already have keeps its name; rename it or download again if that bothers you.
- **The app icon is the "AS" monogram at every size**, including the small sizes and the
  browser-tab icon on sequence.amalgative.com. Until now the smallest sizes showed a green "A"
  on its own. On Linux the dock, task switcher and title bar show it too, rather than a blurred
  green "A".

### Fixed

#### Importing

- **A comma inside a quoted CSV field stays a comma.** Importing a CSV split every comma, quoted
  or not, so a task named "Excavate, north" arrived with its comma turned into a tab. Only the
  commas between fields separate them now.

#### Dates and float

- **Levelling now works across shutdowns longer than a month**, moving a clashing task once to the
  first working day after the shutdown instead of twice with a clash left over; a calendar with no
  working days is refused with the reason, and a "working days only" automation no longer runs on a
  shutdown day.
- **A task after a weekend-ending cure started a day late.** A task measured in calendar days,
  such as a 7-day cure (`7ed`), can end on a Saturday or Sunday. The task linked after it started
  on the Tuesday instead of the Monday, and every task before it showed a day of float it did not
  have. It now starts on the next working day. The same applied after an actual finish typed on a
  weekend. A cure's latest allowed finish is now read the same way, so the critical path through
  a cure stays correct, with no extra float and no false negative float.
- **A task linked into a cure that could end on a weekend showed a day too much float.** When
  a start-to-start or finish-to-finish link (with no lag, or with a lead) led into a task
  measured in calendar days whose latest allowed start or finish fell on a weekend, the earlier
  task was given until Monday when it really had until Friday. It now has until Friday.
- **Float is right when linked tasks use different calendars.** A lag between two tasks counts
  the working days of the task it holds back (the successor). Dates were already worked out that
  way, but float counted the lag on the earlier task's calendar instead. So a 7-day task linked
  with `+2d` to a Monday-to-Friday task showed two days of float it did not have, because the
  weekend was counted as lag. The other way round, a Monday-to-Friday task feeding a 7-day one
  showed negative float while on time. The same applied to a task on a six-day or shutdown
  calendar feeding one on the standard calendar. Total float, free float, late dates and the
  critical path now count the lag on the same calendar as the dates do. Rows on one shared
  calendar are unchanged.
- **A lag in calendar days could start a task on a weekend.** With a lag counted in calendar days
  (`+1ed`), a task linked after a Thursday finish showed a Saturday start on a Monday-to-Friday
  calendar (its finish was right), and by the hour it showed a start at 17:00, when work stops. It
  now starts at its calendar's next working moment: Monday, at 08:00 by the hour. A
  finish-to-finish link (`FF+1ed`) after a Friday finish could also let the task finish on the
  Friday, a day before the link allowed. It now finishes Monday. Float and the critical path read
  these links the same way, in calendar days.
- **Levelling counted weekends as over-allocated days.** Two tasks sharing a person across a weekend
  were "over" on the Saturday and Sunday for Propose levelling, though nobody works then and the
  Resources panel's list never showed those days — so "N over-allocated days this proposal cannot
  resolve" could count days you could not find. Levelling now reads load exactly as the panel and
  the new load chart do — working days only — and a clash that runs over a weekend is still treated
  as one clash and resolved by one move.

#### The Gantt and printed output

- **The timeline was blank on very large schedules.** With several thousand rows the Gantt
  chart drew nothing at all, and scrolling or clicking it could pause for seconds. It now draws
  only the part you can see, so bars and links show at any size.
- **The data-date line can be seen in the Gantt.** It was drawn underneath the blue progress line.
  When the programme was on plan, the progress line ran straight down the data date and hid it.
  The data-date line is now a heavier red dashed line drawn on top, with a small red marker at the
  foot of the timescale, in both the light and the dark theme. The progress line is unchanged and
  still shows between the dashes.
- **Day labels on the Gantt header no longer cut off.** At some zoom levels — including the
  look-ahead's "Show in Gantt" on a normal-sized window — two-digit days were clipped, so "M 12"
  read "M 1". When there is not room for the weekday letter the header now shows just the date.
- **Month labels at the left edge of the Gantt header are whole.** The first month read "n 2026"
  because its label started before the left edge of the chart. A label now starts at the edge you
  can see and stays there while its month is on screen; when too little of a period is showing
  to hold its whole label, the label is left out rather than cut off.
- **A zoomed summary keeps its name on screen.** After Zoom to selection or double-clicking a
  summary bar, the summary's name — drawn to the right of its bar — ran off the edge of the
  timeline. The zoom now leaves room for the right-hand labels of the rows it zooms to (Zoom to fit
  does the same for the whole schedule), and the start still sits at the left edge. A label too
  long to fit at any zoom is left to run on rather than shrinking the bars to nothing.
- **The printed "Data date" label no longer covers the month.** When the printed timeline started
  on the data date, as a look-ahead wall print usually does, the label was printed on top of the
  month name. It is now placed clear of the timescale's own labels, and clear of the "Today"
  label. If there is no room for it, it is left off rather than printed over another label. The
  legend and the title block, when shown, still give the data date.
- **The look-ahead wall print counts its sheets correctly.** A two-page PDF said "Page 1 of 1"
  because the caption counted only the wall sheets, not the constraints pages after them. The
  caption now counts wall sheets, and is left off when there is only one.
- **A printed pack's look-ahead named the wrong thing in its last column.** It was headed
  "Waiting on" but listed the tasks each row was holding up, and by internal code rather than by
  name. It is now headed "Holding up" and gives the task names.
- **Look-ahead grouped by a text column now shows its headings in the Gantt.** Grouping the
  look-ahead by a column such as Area put the rows in order in the Gantt view but drew no
  headings, while the panel showed them. The grid and the Gantt now draw a heading for each
  group, in the same order as the panel. Grouping the normal view is unchanged.
- **Opening another schedule leaves look-ahead mode.** Opening a file, New, an import, restoring a
  backup, or opening the Worked example while the look-ahead was showing left its banner up over
  the new schedule. The look-ahead now closes, the panels and divider go back to how they were
  before it opened, and the panel no longer shows the previous schedule's export message.
- **Link to… stops asking once you cancel it.** After choosing **Link to…** on a bar and pressing
  Esc (or clicking elsewhere), "Click the bar that should follow …" stayed on screen for several
  seconds. It now goes away as soon as the link is cancelled or made.
- **The view toolbar fits a narrow window.** With a side panel open in a small window (about 1024
  pixels wide), the toolbar above the grid and Gantt ran off the right edge and the **Resource
  load** switch could not be reached. The toolbar now wraps onto a second line.
- **Only one tooltip at a time.** A toolbar button that still had keyboard focus kept its tooltip
  showing while you hovered the next button, so two tooltips sat side by side. Now the tooltip you
  are asking for replaces the other; the focused button keeps its focus.

#### The grid and the selection

- **The selection follows a row that disappears.** After Undo of an inserted or duplicated row the
  selection still pointed at the row that had gone, and the details pane said "Not scheduled — this
  row has no computed dates to explain." Whenever selected rows disappear — Undo, Delete, or a
  collaborator deleting them — the selection moves to the nearest row above in the order you see
  them (so Undo of an insert or a duplicate puts you back on the row you started from), or the row
  below if there is none above, or to nothing if no rows are left. If several rows were selected,
  the ones still there stay selected.
- **After typing in a grid cell and pressing Enter, Tab or Esc, the arrow keys work again.** The
  grid lost the keyboard every time a cell edit ended this way, so the next key did nothing until
  you clicked back into it.
- **Insert ▸ Column… works on a schedule you have just opened.** Opening the Worked example or
  importing a file, then choosing Insert ▸ Column… (or the toolbar's Insert column) before clicking
  a cell, refused to add the column with "No column … on this sheet". It now goes in.
- **Applying a saved view no longer hides the Task name column.** A view that did not include the
  first column (which holds each row's name) hid it, and the grid then named rows from the next
  column along. The first column now always stays visible; the rest of the view applies as before.
- **Screen readers no longer get pointed at a cell that is not on screen.** With a filter, a folded
  summary or a long scroll hiding the selected row, the grid told a screen reader the active cell
  was one that was not there; it now says nothing until that cell is shown again.
- **Settings ▸ Grid ▸ Dates and units ▸ First day of the week now does something.** Choosing
  Sunday starts the week band in the Gantt header on Sundays, and each week row in the Calendar
  view's month and week views runs Sunday to Saturday with matching column headings; before, the
  setting was saved and shown but both always started on Monday. Every other setting was checked
  the same way and already does what it says.

#### Files, undo and the Open/Save window

- **File ▸ New no longer carries the previous schedule's comments and history.** Starting a new
  schedule after opening one with comments left them behind, and saving the new schedule wrote the
  old comments and change history into it.
- **Undo after opening the Worked example no longer mixes the two schedules.** Undoing back
  from the Worked example to the schedule you had open gave that schedule the Worked example's
  look-ahead settings and automation run history, and saving would have kept them. It now comes
  back with its own. Undo within one schedule is unchanged.
- **Save As goes where you typed a full path.** Typing a whole path such as `/home/me/Plans/site`
  (or `D:\Plans\site` on Windows) in Save As saved it inside the folder on screen instead — under
  a path like `/home/me/Documents/home/me/Plans/site.amsq`. A full path now stands as typed, and a
  name typed with a folder in front (`v1.2/site`) gets `.amsq` added to the file name.
- **Typing a file name in the desktop app's Open dialog opens it.** Typing `plan.amsq` in the name
  field and pressing **Open** or Enter used to do nothing and show no message; only double-clicking
  a row opened a file. Now what you type is what opens, even if a different row is selected:
  - a name in the folder you are looking at opens that file;
  - a full path, or a path from the current folder (`sub/plan.amsq`, `../jobs/plan.amsq`), opens
    that file;
  - a folder name or path takes you to that folder;
  - a name that is not there says **No file called plan.amsq here**, and a path that is not there
    says so too.

  A typed file opens even when the **Files of type** list hides it. Choosing several files with
  Ctrl-click works as before. Pressing Enter in the name field no longer acts twice, and a folder
  typed in the location bar without a leading `/` (`sub`, `../jobs`) is now found from the folder
  on screen, not from wherever the app was started.
- **Windows: the in-app Open and Save dialog finds your home folder.** Its sidebar was empty and
  it opened at the root of the drive, because it only looked for a setting Windows doesn't use.
- **Windows: saving, new folder and rename in the in-app file dialog.** Saving `plan` in
  `C:\Users\me` was written as `C:\Users\me/plan.amsq`, and New folder, New file and Rename mixed
  the two slashes the same way. The file still opened, but Recent and the title showed a path
  Windows itself never writes, and the same file could be listed twice. They now use backslashes,
  like the folder you are in — network shares (`\\server\share`) included. Also on Windows: **Rename**
  was offered for a file's own name (the dialog read the whole path as the name), and the dialog's
  headings and Recent list showed whole paths where they meant a name. A path typed in the
  location bar or name field now comes out in the folder's style too (`sub/plan.amsq` in
  `C:\Users\me` opens `C:\Users\me\sub\plan.amsq`). Everywhere: renaming from the name bar now shows
  the new name straight away instead of the old one until you moved to another folder.
- **The Open/Save window keeps the keyboard inside it.** It opens with the keyboard on the file list
  (Open) or the name box (Save) and puts it back where it was when it closes. Opened over Print /
  plot, Tab used to jump out of it into the preview underneath.

#### Menus, panels and messages

- **macOS: choosing an item from the menu bar at the top of the screen did nothing.** Once the app's
  menus moved into the system menu bar, the part of the app that listens for those choices was
  switched off with the old in-window menu row, so every item — Insert ▸ Column…, the Scenarios
  items, Compare with baseline…, Duplicate template… and the rest — was ignored. They now work as
  they do on Windows and Linux, opening the same dialogs and panels.
- **Help ▸ About, Help ▸ License… and Acknowledgements stay on top.** On Windows and Linux an
  undo notice, Copy formatting's notice or an automation question was drawn over them; on macOS,
  opened over Settings, Tab moved to Settings hidden behind them and Esc closed Settings instead.
- **Schedule ▸ Scenarios ▸ New scenario…, Compare with live and Merge back… open the Scenarios
  panel.** Each of them showed a block of technical error text instead, because none of them could
  ask which scenario, or what to call a new one. The panel is where you name, compare and merge
  scenarios.
- **Report ▸ Duplicate template… works.** It showed technical error text; it now asks for a name and
  copies the output template you are using.
- **Esc closes the Print / plot preview.** It did nothing there. If an annotation on the page is
  selected, the first Esc lets go of it and the second closes the preview. Esc in the preview also no
  longer reaches the panels behind it.
- **Turning off automatic calculation points you to the right command.** The message said to use
  Schedule ▸ Calculate, which only switches between Automatically and Manually. It now says to press
  F9 or use Schedule ▸ Recalculate.
- **Setting a constraint answers in plain words.** Schedule ▸ Constraints ▸ Start no earlier than…
  (and the other five dated constraints) answered "Constraint set: startNoEarlierThan 2026-01-12";
  it now says "Constraint set: Start no earlier than 2026-01-12". Leaving the date empty is refused
  the same way: "Start no earlier than needs a date".
- **Help ▸ Keyboard shortcuts says where each key works in words** — "Anywhere, except while typing
  in a cell", "In the grid" — instead of codes such as "app && !editing".
- **The Cost panel's Add code button is greyed until you type a code.** Pressing it with the code box
  empty did nothing.
- **The Notifications panel names the menu item exactly**: Tools ▸ Connect to the room (it said
  "Tools ▸ Connect").
- **Two panel notes no longer run words together.** The Scenarios panel read "commenting on
  oneneeds comments", and the Views panel, on a schedule with nothing to group by, read "symbol or
  datecolumn".
- Two buttons whose spoken name did not include the words on them — **Make default** in Settings ▸
  Output ▸ Templates and **Save current setup** in Settings ▸ Profiles — now say what they show.

#### Readable in the light theme

- **Help ▸ About Amalgative Sequence, Help ▸ License… and Acknowledgements.** Their headings
  were near-white on a near-white card, and links in them were dark blue on the dark theme. They now
  use the theme's own colours, as do the headings in Settings ▸ License.
- **Warnings.** The look-ahead's constraint notes ("Waiting on Excavate to finish"), the
  Notifications and Permissions notes and the grid's warning marks were pale yellow on white. They
  are now a darker amber in the light theme; the dark themes are unchanged.
- **The note in Print / plot about the font, and the frozen-snapshot and report warnings** — they
  were pale orange on white.

#### Licenses

- Help ▸ Acknowledgements now shows the full license text for every component, including all of a component's license files and the Rust standard library; the Linux AppImage includes the licenses of the system libraries it bundles, and says where to download each one's exact source from the Linux distribution it came from, with a written offer of the source code as a fallback.

### Removed

---

## 0.6.3-beta — 2026-10-01
### Added

### Changed

- **The licence agreement's subtitle now says which date is which**: "0.6.2 B (released
  2026-09-25) · Beta license agreement, text revised 2026-09-14". The old "revised …" date
  read as the app's own release date.

### Fixed

- **Linux with an NVIDIA graphics card: the app no longer opens to a blank window.** The
  title bar appeared and nothing else drew. Until this release reaches you, start the app
  from a terminal with `WEBKIT_DISABLE_DMABUF_RENDERER=1` in front of its command.
- **Total float on a task that has started is the float of the work left.** A driving
  task one day behind plan showed 1 day of float and dropped off the critical path.
  Finished tasks now show 0 float.
- **A summary row's Duration is the working days it spans.** Imported programmes showed
  `1d` on every phase.
- **Importing a schedule from the start screen closes the start screen.** Before, the
  imported rows loaded behind it.
- **The Gantt's timeline runs on far enough to show the last bars' labels**, at every zoom.
- **Milestone Map: pictures no longer cover other markers' names** when the map lays
  itself out.
- **The font list on a Mac no longer shows fonts whose names start with "."** — macOS's
  own system fonts, which no other app lists and which did not preview correctly.

### Removed

---

## 0.6.2-beta — 2026-09-25
### Added

- **Search everything, and automatic backups.** *Edit ▸ Search everything…* (Ctrl/Cmd+Shift+F) finds
  text anywhere in the open schedule — every column as the grid shows it (dates included), comments,
  reports, dashboards, packs, snapshots, views, formatting rules and settings — with a count per type,
  recent and saved searches, and Enter takes you to what it found. Each save now keeps a backup (the
  last 5, plus one a day for 7 days and one a week for 4 weeks; change or turn off in Settings ▸
  General). *File ▸ Backups…* lists them and restores one as a new, unsaved schedule; *File ▸ Back up
  now* saves a copy wherever you like. Attachment contents and other schedules are not searched yet.
- **A Milestone Map.** *View ▸ Milestone map* (or `Ctrl`+`6`) opens a presentation view of the
  schedule's milestones and phases under the Gantt. Each marker sits across the page at its
  real date, so the map is never out of date. Drag a marker up or down (or use the arrow keys)
  to lay the page out; it never moves in time. Draw connectors between markers, add notes,
  hide what a board does not need, and put a site plan behind it all with its own size,
  position and see-through setting. The layout is saved in the file. Export it as PDF, SVG or
  PNG exactly as it looks, or add it to a report pack as its own part.
- **PDF pages as pictures.** Attach a page of a PDF (a drawing, a site plan) to a row, or put
  one behind the map or the Gantt. Choose which page from the file; that page is turned into a
  picture and kept in the schedule. The PDF itself isn't stored.
- **Pictures on the printed Gantt.** A row's picture now prints beside its bar in PDF, SVG and
  PNG exports and in report packs, just as it shows on screen.
- **A site plan behind the Gantt.** *Underlay…* in the view toolbar puts a picture or PDF page
  behind the bars, with its own width, position and see-through setting. It is placed along the
  programme's dates, so it stays under the same phase when you zoom and when you print. Like the
  other Gantt view settings, it is kept in the file when you save a view.
- **Pictures on milestones and rows.** Attach a photo or drawing to any row, from *Attach
  picture…* in the row's detail panel (or on a selected Milestone Map marker); the panel lists
  the row's pictures and removes them too. A picture shows as a thumbnail beside its row's bar on
  the Gantt, and beside its marker on the Milestone Map when the row is on the map, and moves with
  the row when its date changes. Click it to see it full size. Pictures are saved inside the
  schedule file, up to about 10 MB each. A larger picture is scaled down to fit rather than
  refused, and you're told by how much.

- **Open a Primavera P6 schedule.** *File ▸ Import ▸ XER…* reads a `.xer` export:
  the WBS becomes the row outline, activities keep their links — all four link
  types, with their lags — and each activity's durations are read against the
  calendar it actually uses, rather than assuming an 8-hour day. The dates are
  **recalculated** rather than copied, so what you see is what this schedule
  actually does; actual dates and progress come across as they were.
- With this, all four schedule formats — CSV, spreadsheet, Schedule XML and XER —
  go both **in and out**.

- **The web version now saves the same `.amsq` file as the desktop app.** A
  schedule saved in the browser opens in the desktop app, and one saved on the
  desktop opens in the browser — in both directions, with its history and
  comments. Files the web version saved before this (`.amsq.json`) still open.
- **In Chrome and Edge, the web version saves back into the file you chose**,
  like the desktop app: the first Save asks where, then Save and autosave write
  to that file. *File ▸ Open Recent* lists your files, and "The file I had open
  last" can reopen one when the page loads. The browser may ask your permission
  first. Firefox and Safari still save by downloading a copy.

- **Plots in the web version can use your installed fonts** in Chrome and Edge,
  once you allow it. Wherever a template's typeface is not available — in any
  browser, or on the desktop without the font — the plot now says which font it
  used instead, rather than substituting silently.

- **The web version works offline.** Once you have opened it, it loads without a
  connection — and in Chrome or Edge you can open, edit and save your schedule
  and export plots while offline. New versions still arrive the next time you
  load it online.

- **Reports.** *Report ▸ Reports…* writes a saved report over your schedule:
  the columns you want, rows that match your conditions (including calculated
  dates and float — "everything with less than a day of float"), grouping with
  subtotals, sorting, and summary rows such as the latest finish, the total
  budget or the worst float. Open it to see the answer as it stands now, and
  edit a cell right there when you spot something to fix — it is the same edit
  as in the grid, and Undo takes it back. Reports are saved in the schedule
  file. A report covers this schedule; reports across several schedules come
  later.

- **Dashboards.** *Report ▸ Dashboards…* (or Ctrl+5) builds a page of widgets
  over your schedule: a headline number that turns red or green at thresholds
  you set; charts (bar, column, stacked, line, area, pie, donut, scatter); the
  S-curve of planned and baseline cost over time, with earned value and actual
  cost at the data date; a saved report as a live table; a live Gantt through
  one of your output templates; the schedule-quality score; a list of shortcuts
  to reports, views or web pages; and text or a logo. *Export as PDF* prints it
  in vectors, on as many pages as it needs, including a text widget's picture
  given as a web address (or a note saying why it couldn't be fetched). Each
  widget says plainly when it has nothing to show and why.
- **Snapshots.** *Take snapshot*, on an open report or dashboard, freezes what
  it shows as a dated, numbered record: "Progress #14, data date 2026-07-24",
  or a name of your own, typed as you take it.
  A snapshot never changes when the schedule does. Open it from under its
  report or dashboard in the panel, compare it with the one before (what rows
  came and went, which values and totals changed), and export it: a report
  snapshot as CSV, a dashboard snapshot as PDF. Dashboards use them too. A
  headline number shows its change since the last snapshot (▲ +1,000 since
  Site #1). The S-curve draws earned value and actual cost back through every
  snapshot, not just at the data date. Numbers are never reused, so a deleted
  #14 still leaves a visible gap.
- **Report packs.** *Report ▸ Report packs…* puts several outputs into one
  document with a cover, a contents page, and section and page numbers that run
  all the way through. A pack can hold any of: your own narrative, the
  programme through any output template, a milestone map, a look-ahead, a saved
  report, a dashboard, the S-curve, the quality scorecard, and a change register
  of what moved since the pack was last produced. Mark any part as an appendix
  and it goes at the end, lettered A, B and so on. The pack sets the cover,
  colour, logo and page size; a programme prints at its own template's size.
  *Produce* makes the document in one click and freezes it. Reprinting last
  month's pack gives exactly the same pages, even after the schedule, the
  templates or the app have changed. Export it as one PDF, or as a ZIP with one
  PDF per part.

- **Automation.** *Tools ▸ Automate ▸ Rules…* opens the Automation panel, where a
  rule is *when → if → then* and reads back as a sentence: "When Status changes to
  Delayed, if Total float is less than 5, alert you and set Priority to High."
  Triggers: a row added or changed, a value changing to or from something, a date
  reached (or N days before or after), a daily, weekly or monthly schedule (working
  days on the programme's calendar), the quality check, and a row's dates moving by
  more than N days. Conditions can use Start, Finish, float, Critical and variance.
  Actions: alert in the app, set a cell (or a formula's result), assign an owner or
  resource, lock or unlock the row, comment, record a baseline, take a snapshot,
  produce a report pack. Email, update and approval requests and moving rows to other
  sheets are listed as not available yet, with why. Each run is one undo step and
  keeps a history of what it changed, before and after. A rule that would set off
  itself is refused when you save it; chains stop after three; a run that would touch
  more rows than your limit (25 by default, in Settings) asks first; and rules that
  came due while the app was closed are listed when you open it, to run or skip.
- **Row lock.** *Edit ▸ Lock row* marks a row with a padlock; its cells refuse edits,
  pastes, fills, Cut and Delete, and automation until it is unlocked, and Sequence
  tells you when a fill or cut left a locked row alone.
- **A toolbar under the menus.** One click for Save, Undo and Redo, Add row,
  Indent and Outdent, the Grid, Split, Gantt, Board and Calendar views, zooming
  the timeline in and out, fitting the whole programme, scrolling to today, and
  opening Reports, Dashboards and Report packs. Hover a button for its name and
  its shortcut. A button is greyed exactly when the same menu item is. On a
  narrow window the less-used groups fold into a *More* button rather than
  disappearing. *View ▸ Toolbar* shows or hides it, and a saved workspace profile
  remembers which.
- **Change your keyboard shortcuts.** *Help ▸ Customise keyboard shortcuts…*
  lists every shortcut with a search box. Press *Record* and then the keys you
  want; before you save it tells you if those keys already do something else. It
  will not let you take a key the grid needs — a plain letter, Delete, Enter, the
  arrows — or, in a browser, keys that belong to the browser. You can also turn a
  shortcut off, or put one or all of them back as they came. Changes work
  straight away, no restart, and the menus and toolbar show your new keys.
- **Arrange the panel rail on the left.** Drag an icon up or down to move it.
  Right-click the rail to tick the panels you want and untick the ones you
  don't; a panel you hide still opens from *View ▸ Panels*, and comes back in
  the same place when you show it again. *Reset the rail* puts them all back.
  A saved workspace profile remembers the order and which are shown.

### Changed

- **The app icon is regenerated from Sequence's brand marks, following one rule
  at every size**: the full *AS* monogram wherever there is room for it, and the
  simpler green *A* at 32 pixels and below — the taskbar, the title bar and the
  browser tab — where the two-letter mark would blur into a smudge. One size, the
  44-pixel Windows tile, had the small mark where the full one fits.

- **The web version can now apply a levelling proposal and merge a scenario back**,
  which used to need the desktop app. Because both change many dates at once, the
  web asks before it applies, and says the change is kept only once you save.

### Fixed

- **Your layout and saved profiles now survive a restart.** The panel rail's
  order and which panels are shown, hidden menus, whether the toolbar is shown,
  and every saved workspace profile were lost when Sequence closed. They are
  now saved and come back the next time you open it.

- **Escape in the grid no longer closes the grid.** Pressing Escape to clear a
  selection could close the schedule itself and leave the row detail filling the
  window. Escape still closes other panels, like the calendar or a report list.

- **Earned value counted a typed % Physical at a hundredth of its size.** A task
  marked 100% physically complete earned 1% of its budget, so earned value, CPI,
  SPI, the estimate at completion and the S-curve's earned point were all far too
  low wherever % Physical was typed in. They now read the percentage as entered.
  Found while capturing the support site's dashboard screenshot.

- **An import now tells you what happened in words, not code.** Importing a file
  showed its report as a block of raw data. It now reads as a sentence — how many
  rows came across, anything that was approximated or had nowhere to go — and
  when a value in the file could not be read, it names the line and the reason.
  The row is still imported either way. A clean import says so.
- **Menu commands tell you what happened in words.** Most menu items — Save,
  Recalculate, Delete row, Take a baseline, the quality check, even opening a
  panel from the View menu — finished by showing a block of raw data, and Undo,
  Redo and New showed the word *null*. Each now shows a short sentence, opens the
  panel that already shows that information properly, or — when the change is
  already visible on screen — shows nothing at all.
- **Report ▸ Export as PDF… saves a PDF.** It used to show the file's contents as
  a long run of text and write nothing; it now offers a Save button, as the other
  exports do. *Export as SVG…* and *Export as image…* do the same.

- **The web version no longer downloads a new copy of your schedule every few
  minutes.** With autosave on, once a schedule had been saved in the browser,
  every autosave handed the browser another download. Autosave now runs only
  where it can write back to the same file: the desktop app, and — see below —
  Chrome and Edge. In Firefox and Safari it stays off rather than downloading.
- **A schedule saved by the web version now opens in the desktop app.** The
  desktop's Open dialog lists *Schedule saved by the web version* (`.amsq.json`);
  the first Save writes it as a desktop `.amsq`. The other direction is not there
  yet: the web version still cannot open a desktop file, and now says so plainly
  instead of pointing at an export that never existed.
- **Web version, smaller fixes:** a file you open is no longer marked unsaved
  before you touch it, and the status bar shows its name; leaving the page now
  warns you about a cell you are still typing in; saving uses a more reliable
  download; *Help ▸ Check for Updates* explains that the web version updates on
  the server; and on the licence screen, *Save a copy of the agreement* downloads
  it, and *Close* after declining shows that the app has closed — both used to do
  nothing.

- **A save that fails now says so.** When saving failed, File ▸ Save still
  reported "Saved", and a failed open or autosave said nothing at all. Now the
  command reports the problem, and a problem nobody asked about (an autosave, or
  a file that could not be reopened at start-up) appears in a bar at the top of
  the window until you dismiss it.
- **Paste works in the browser without clipboard permission.** Ctrl+V in the
  grid did nothing when the browser declined to let the page read the clipboard.
- **Web version wording:** an export says it was *downloaded*, and the
  collaboration server setting explains that the browser version needs a
  `wss://` address.

- **Sorting and filtering by the schedule's own dates now works.** Sorting by
  Start, Finish or Total float left the rows in their original order, and a
  filter such as "Finish before a date" matched nothing — both read only what
  you had typed into a cell, and those dates are calculated. They now use the
  calculated values, as the grid shows them; search finds them too.

- **An imported schedule starts where the file says it starts.** XER and
  Schedule XML imports ignored the project's start date, so every imported
  programme began on 5 January 2026. They now read it, and the import report
  says so — or says plainly when the file gives none.
- **Dropdowns in long panels stay open.** Clicking a dropdown that was partly
  off the bottom of a panel opened it and closed it again at once.
### Removed

---

## 0.6.1-beta — 2026-09-22
### Added

- **Group rows by more than one thing at a time.** Group by Owner, then by Phase
  inside each owner, as deep as you need. Each level can be collapsed on its own,
  and collapsing an outer level takes everything under it with it.
- **The float figures now say what would spend them.** *Why is this date?* already
  showed total and free float as two numbers; each now names what sits at the
  other end, and the row it names is clickable. They are usually **different**:
  free float is spent on the row that starts next, total float on whatever sits at
  the end of the chain — often a row this one has no link to at all. A row with
  nothing waiting on it says so, rather than naming a row that does not exist.

### Changed

- **Closing with unsaved work now offers Save, Don't save, or Cancel** — three
  buttons rather than two. The same prompt appears before an update installs,
  because installing one exits the application.

### Fixed

- ⛔ **Text you were still typing into a cell is no longer lost when you close.**
  Until now the close prompt only knew about edits you had finished: if you were
  mid-word in a cell and pressed ✕, the prompt did not count those keystrokes and
  they went. **This affects every published build, including the one you are
  running.**
- A grouping level whose column you have since deleted now says so, instead of
  showing an empty level with no explanation.
- The Gantt no longer prints the internal key it uses to join grouping levels
  together where a group's name should be.
- *Check for updates* now tells you why when it cannot update — a copy installed
  by your package manager is sent to your package manager, rather than being told
  the build cannot update itself.
- On macOS, the in-window menu bar no longer draws alongside the system one.

### Removed

---

## 0.6.0-beta — 2026-09-16
### Added

- **A formula can be set on a whole column.** Right-click a column header and
  choose **Column formula…**, then type something like `=[Cost]@row * 2`. Every
  row in that column computes it — **including rows you add afterwards**, so a
  column you set up once keeps working as the programme grows.
- **A cell you have already filled in keeps its own value**, and is marked. If a
  row needs to disagree with its column — a fixed price where the rest are
  calculated — type over it and it stays. The cell gets a small corner mark, and
  hovering it says what it is overriding. That mark is there for the case nobody
  would otherwise spot: one row quietly disagreeing with its whole column because
  somebody typed over it months ago.
- A formula with a mistake in it is **refused when you set it**, with the reason,
  rather than filling the column with identical errors.

### Changed

### Fixed

### Removed

---

## 0.5.4-beta — 2026-09-15
### Added

- **macOS: Sequence is downloadable.** This is the first build offered for the
  Mac. It is signed and notarised by Apple, so it opens without the warnings an
  unsigned download gets.

### Changed

- **macOS: the menus are in the system menu bar**, at the top of the screen,
  where every other Mac application keeps them — File, Edit, Insert, Data,
  Schedule, Rules, View, Report, Tools and Help. The duplicate row inside the
  window is gone.
- **macOS: Theme and Profile moved to the status bar**, at the bottom right.
  They were the only things left in the row at the top once the menus moved, and
  a whole bar of chrome for two dropdowns is space the schedule should have.
- **Windows and Linux are unchanged.** The menus stay in the window, with Theme
  and Profile beside them, which is the convention on both.
- ⚠ **You are not asked to accept the licence agreement again.** The two prompts
  in `0.5.2 B` and `0.5.3 B` were the versioning change and then the correction
  to it. That is done; from here you will only be asked when the wording really
  changes.

### Fixed

### Removed

---

## 0.5.3-beta — 2026-09-15
### Added

### Changed

- **You will be asked to accept the licence agreement once more.** This is the
  second time in two builds, and both were deliberate. `0.5.2 B` changed how the
  agreement is versioned so that routine updates stop re-asking you; this build
  corrects what §8 says about update checks, which was wrong in your favour and
  worth fixing immediately rather than leaving in the document you agreed to.
  After this, you will only be asked again when the wording really changes.
- **The agreement now describes an update check accurately.** It said the request
  discloses the version you are running and how the Software was installed.
  **Neither is sent.** It also offered a setting to turn update checks off, which
  does not exist in Sequence — because Sequence never checks on its own. It asks
  only when you choose Help ▸ Check for Updates.

### Fixed

- **The window can be closed.** In `0.5.2 B` it could not — not by the close
  button, and not by answering the unsaved-changes prompt. Both simply did
  nothing, on every platform. If you have `0.5.2 B` installed, this is why.
- **Closing a schedule with unsaved changes asks before discarding it**, and
  keeps the window open if you say no.

### Removed

### Corrections to earlier notes

- `0.5.2 B` said file interchange was *"complete in all four directions"*. **It is
  three of four**: CSV, XLSX and Microsoft Project XML each import and export;
  Primavera **XER exports but does not import**. The earlier note overstated it and
  is left as published rather than edited after the fact.

---

## 0.5.2-beta — 2026-09-14
### Added

- **Windows and macOS builds exist at all.** The application could not be compiled
  on either: two pairs of source files had names differing only in upper and lower
  case, which Linux treats as two files and Windows and macOS treat as one. It had
  been that way for weeks and no test could see it, because every test ran on Linux
  where the code was correct.

### Changed

- **The licence agreement is no longer tied to an application version.** It read
  "Version: Beta 0.5.0", so every update would have presented it as a materially
  changed agreement and asked you to accept it again — for text that had not
  changed by a word. It now carries a revision date instead. **You will be asked to
  accept it once on this build**, and after that only when the wording really
  changes.
- **Escape closes the Help dialogs.** It had no effect: the key was reaching an
  earlier handler whose update re-rendered the dialog before it could close.

### Fixed

### Removed

---

## 0.5.1-beta — 2026-09-14

> ⚠ **Tagged but never published.** 0.5.1 B could not be built for Windows or macOS
> (see Unreleased above) and was superseded before any installer was uploaded.
> Everything listed below reached testers in **0.5.2 B**, not in this version.

### Added

- **Sequence opens on a start screen** — New, Open, and your recent files — instead
  of somebody else's demo programme. The demo is still one click away if you want
  something to look at. Recent files can be removed one at a time or cleared.
- **A new schedule starts with ten empty rows.** An entirely blank sheet had no
  easy way to add the first row.
- **Per-row calendars.** A calendar column on the grid sets which working pattern
  each row follows, and calendars can be defined and edited rather than chosen
  from a fixed list.
- **File interchange is complete in all four directions** — XER and Schedule XML
  (MS Project) each import *and* export, and XLSX now imports as well as exports.
- **Check for Updates**, under Help. A build that finds one shows it in the status
  bar and offers to install it; nothing installs without you saying so, and you are
  asked about unsaved work first. A copy installed by your package manager says so
  rather than offering to replace a file the package manager owns.
- **The web version tells an open tab when a new version has been deployed**, with
  a Reload button. It never reloads on its own.
- **The timeline answers the keyboard.** Arrow keys move and say what is selected,
  Home and End jump to the ends, Alt+arrow pans, and there are commands to fit the
  selection and to scroll to today.
- **The grid is a real grid to a screen reader**, and the selected cell is
  announced with the column it is in.
- **Settings sections that were listed but empty are now built**: Grid ▸ Dates and
  units, Grid ▸ Rows and columns, Scheduling ▸ Quality, Collaboration ▸ Sharing,
  and Updates, About. Interface scaling now scales the application chrome without
  resizing the schedule itself.
- **Circular logic highlights the rows involved** and keeps showing the last dates
  that were valid, rather than clearing them.
- **Every open-source component Sequence uses is credited** in the licence panel —
  508 dependencies, with their licence text.

### Changed

- **Beta builds are numbered `0.5.1 B`, not `0.5.0 B3`.** Every beta that reaches
  you is now its own version number, so the updater can always tell one from the
  next. Builds published before this keep the names they were published under.
- **The About box shows when the build was made**, and says "Built" rather than
  "Released" for a build that is not a cut release.
- **Settings is a modal window**, opens on a group that actually has settings, and
  no longer shows engineering notes in the command palette.

### Fixed

- **A schedule spanning about sixteen months with a start-to-start link crashed
  the scheduler.**
- **Rows could fall between pages when printing** — the paginator and the renderer
  disagreed about how tall the body was, and rows in the gap were drawn on no page
  at all.
- **Settings were never actually saved or loaded** between sessions.
- **Autosave could open a file dialog** on a schedule that had never been saved.
- **An import took its dates from the project you already had open** instead of the
  file being imported.
- **The export panel reported sizes that were wrong** for any file containing
  non-ASCII text.
- **A cycle report the product offered did not exist.**

### Removed

- **Four settings that configured nothing** — the AI provider, model, base URL
  and on/off switch (`ai.provider`, `ai.model`, `ai.baseUrl`, `ai.enabled`). They
  appeared to work and changed nothing; none of them was ever read. If you had set
  them, nothing you saw was a result of that.
- **The redundant "Schedule interchange…" export row**, which duplicated an export
  already offered.

---

## 0.5.0-beta.2 — 2026-08-27
### Added

- **Column headers can be set at an angle.** Right-click a column header:
  0°, 45° and 90° are one click, and **Header angle…** takes any value in
  between. A narrow column with a long name is the ordinary case — *Predecessors*
  in a 55px column reads in full at 90°, where level it was cut to *Prede…*. The
  header strip grows to make room, and the angle applies on screen and on the
  printed page alike.
- **Header alignment**, in the same dialog — start, middle or end of the column,
  or left to suit the angle.
- **Validation rules dialog.** *Required* and *must be unique* were already a
  right-click away; **minimum**, **maximum** and **pattern** now are too. They
  existed and were enforced before this, but only automation could set them.
- **The page's regions can be resized by dragging their edges.** On the output
  preview, drag the line between the grid and the timeline to change the split,
  or the bottom edge of the title block and the top edge of the legend to change
  how much of the sheet each takes. They stay docked bands, so the programme
  makes room for them rather than being covered by them, and neither can be
  grown until the plot has nowhere left to go. Both heights can also be typed in
  millimetres under **Region heights**, where *Auto* means what every template
  did before: size the band from its own type.
- **Annotations can be dragged on the output preview.** Press one and move it;
  the outline follows and the position is saved when you let go. What a drag
  changes is the TEMPLATE, so the annotation stays put on every sheet the
  template plots, and it keeps what it was pinned to — drag a callout that
  follows a task and it still follows that task, just from a new offset. It
  cannot be dragged off the page. **Escape** abandons a drag in progress and
  now also clears a selection, which it was documented to do and did not.
- **An annotation can be confined to ONE sheet of a tiled plot.** Anchor one to
  *The page* and a new **Shown on** setting offers *Every page* or *One page*.
  It has always appeared on every sheet — right for a title block or a revision
  stamp, wrong for a note about what is happening on sheet 3, and until now
  there was no way to say which you meant. Existing templates are untouched:
  everything stays on every page unless you change it. If you name a sheet
  number the plot does not reach, the setting says so rather than leaving the
  annotation quietly missing.
- **Output templates can use a font installed on your machine.** Name the family
  in the template and the PDF is produced in it, embedded, rather than in the
  program's own typeface. Your machine's fonts are read where they are; nothing
  is copied into the schedule file.

- **Calculation can be put on hold.** Big edits used to re-plan the whole
  programme on every keystroke. Turn calculation to manual and the dates stay
  put until you press **Recalculate** — the status bar says **⚠ dates out of
  date** while they are behind, so a held schedule never passes for a current
  one, and both *Recalculate* and *automatic* sit right there. Automatic is
  still the default and re-plans at once when you switch back.
- **Dropdown cells now offer their values.** Start typing in a dropdown cell and
  the choices appear. The built-in ones — Constraint, Scheduling, Duration type,
  Accrual — carry their own vocabulary for the first time: setting a constraint
  used to mean typing `startNoEarlierThan` exactly, with the list of eight
  written down nowhere you could see it. Existing schedules get this too, with
  nothing to update.
- **A dropdown's own list can be typed in** — *Validation rules…* on a column
  header now has a **List values** box, one per line, right beside the
  “Restrict to list values” tick that depends on it. The order you type is the
  order the cells offer, the board lanes and the grouping use. Blank lines and
  repeats are dropped. Clearing the box puts a built-in column back to its own
  vocabulary.
- **“Restrict to list values” actually restricts now.** On the built-in dropdowns
  it had nothing to check against, so ticking it changed nothing at all.
- **Columns can be added** — *Insert ▸ Column…*, with a heading and a type. It
  goes in after the column you have selected, and it can be undone like any other
  edit. ⚠ Until now **a sheet's columns were whatever it was created with**,
  unless you imported one — the menu item had been greyed since it was written.
  Calculated types are not offered: formulas, counts, created/modified and Build
  quantities are filled in by the program, so a column of one would stay empty.
- **A working calendar, at last** — *Schedule ▸ Calendars…*. Choose which
  weekdays the programme works, and list the dates that differ: shutdowns and
  holidays that remove a working day, and extra working days like a Saturday
  pour. Durations are counted in working days, so changing this re-plans every
  date. ⚠ **Until now every programme in the product ran Monday to Friday with
  no exceptions and there was no way to say otherwise**, although the scheduling
  engine had supported all of it from the beginning. Existing programmes are
  untouched until you set one.
- **A resource's own details can be set** — lead time, unit of measure, supplier
  and skills, under **Details** on each resource in the Resources panel. Which
  ones appear follows the kind: a material has all but skills, equipment has a
  mobilisation lead time, a person has skills, a crew has none of them. These
  fields were in the file all along and nothing could put a value in them, while
  the panel itself told you that a material's lead time carried its availability.
- **The critical-float threshold can be set** — *Schedule ▸ Critical threshold…*.
  A row is critical when its total float is at or below it; the default is 0
  days, and a **negative** threshold is allowed and means "critical is already
  this many days late", which is how a recovery programme is run. The setting
  existed and was read by the scheduling engine all along; nothing could change
  it.
- ***Schedule ▸ Baselines ▸ Compare against…* works.** It chooses which baseline
  the variance columns compare against, and it was greyed out in front of a
  capability the Baselines panel has always had. Leave the answer blank to clear
  it.

### Changed

- **Acknowledgements now lists every dependency the program ships** — 465 of
  them, where it listed 16. The Rust libraries inside the application were
  missing entirely.
- A minimum above the maximum is now refused when you set it, with the reason.
  Before, the column silently rejected every value anyone typed.
- A column header too long for its column now ends in *…* rather than being cut
  mid-letter.

### Fixed

- **A menu item that asks for a NUMBER now works.** Menu items that ask a
  question passed your answer along as text, so any item needing a number was
  refused by the action behind it. No shipped item was affected — every existing
  one asks for words or a date — but the first numeric one was broken the moment
  it existed. The command palette had been converting answers correctly all
  along; both now use the same code.
- **Angled column headers ran into the next column on printed output** — up to a
  third of its width — and short ones sat off-centre in a column they were
  supposed to be centred in. On screen and on the page they now sit inside their
  own column, wherever the alignment puts them.
- Text is measured in the typeface it will actually be drawn in, so a heading no
  longer truncates early or overflows when a template uses a font other than the
  program's own.

### Removed

- Nothing.

---

## 0.5.0 B1 — unreleased

The first beta build. Nothing before this was distributed, so there is no
earlier history to record here; the repository's git log is the record of how
it was built.
