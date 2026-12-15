# Web parity — what it would take for the web build to work like the desktop

> **Scoped 2026-09-23** at the owner's request, by a read-only research agent, from the
> code at `main` `397aa8e`. Every item cites a file and line. ⚠ Five of the most serious
> were **re-checked by hand the same day** before this was committed — marked ✅ below.
> Everything else is the agent's reading with its evidence; treat an unmarked item as
> *cited, not re-verified*. Items marked INFERRED were not measured at all.

## New since `0.6.3 B` — where the new features differ on the web (2026-10-07)

Written for `0.6.4 B` from the code on `main` and the probes that drive it. ⚠ **The probes run in
Playwright's Chromium against the web build, and a Playwright key press goes to the PAGE** — it
never reaches the browser's own shortcuts. So "driven" below says the app does what it should
when the key arrives; whether a real browser hands the key over first is marked INFERRED unless
someone pressed it in a real browser. Numbers continue the inventory below.

| # | Feature | Desktop | Web | Status |
|---|---|---|---|---|
| 35 | **Copy Gantt as image** (Edit menu, the timeline's right-click menu) | The webview's own Clipboard API: `ClipboardItem` takes `image/png` on WebKitGTK, checked 2026-10-06 — no clipboard plugin | The same call. A browser that refuses (permission, no focus, too long after the click) or cannot hold an image says why, and the picture is offered as a file — a download on the web | Driven in Chromium with clipboard permission granted, and with `write` refusing (`gantt-image` probe). Firefox and Safari not driven. ⚠ Not driven on the Windows or macOS desktop webviews |
| 36 | **Export ▸ Gantt as PNG…** | Saved through the chooser | A download, "Downloaded <name>." — as #10 | Parity by other means |
| 37 | **`Ctrl`/`Cmd`+`L` — Link selected tasks** | Bound | Taken from the browser's address bar while the schedule has focus; in a text field the browser keeps it | Driven in Chromium (`link-selected` probe, page-level). Real-browser handover INFERRED |
| 38 | **`Ctrl`/`Cmd`+`Shift`+`U` — Unlink selected tasks** | Bound | Bound | ⚠ INFERRED, both shells: on Linux, IBus uses `Ctrl`+`Shift`+`U` for Unicode entry in text fields. The chord is not used while typing, so it should not meet it — not checked |
| 39 | **`Ctrl`/`Cmd`+`0` / `Ctrl`/`Cmd`+`Shift`+`0` — Zoom to fit / Zoom to selection** | With the timeline focused | Only with the timeline focused; everywhere else `Ctrl`/`Cmd`+`0` stays the browser's zoom reset. The toolbar buttons and View menu items work the same on both | By design (keymap, §Timeline navigation) |
| 40 | **`Ctrl`+scroll and pinch zoom the timeline** | Over the timeline | Over the timeline the app takes it, so the page does not zoom. Over the grid or anything else the browser's own page zoom still happens | The listener is on the timeline only. Page zoom elsewhere INFERRED from that, not driven |
| 41 | **`Ctrl`+`H` — Find and replace** (`Cmd`+`Option`+`F` on a Mac) | Bound | Bound. ⚠ `Ctrl`+`H` is History in Chrome and Firefox on Windows and Linux | Driven in Chromium (`find-replace` probe, page-level). Whether each browser lets the page have it first: INFERRED |
| 42 | **`Ctrl`/`Cmd`+`Alt`+`C` / `V` — Copy / paste formatting** | Bound | Bound | ⚠ INFERRED, not checked: on Windows, `Ctrl`+`Alt` is AltGr on many layouts (`AltGr`+`C` types `ć` on Polish); on a Mac, `Cmd`+`Option`+`C` is Chrome's inspect-element when developer tools are on. The toolbar paintbrush and Edit menu are the fallback |
| 43 | **Menu bar from the keyboard** (`F10`, bare `Alt`, `Alt`+letter) | In-window bar on Windows and Linux; the system bar on macOS | In-window bar on every platform; `F10` works on a Mac too | ⚠ INFERRED: some browsers claim `F10` or a bare `Alt` for their own menu. The `Esc`/arrow model was driven 2026-10-02 |
| 44 | **Templates for File ▸ New** | Kept in the app's settings folder | Kept in the browser's storage, per browser profile — as #21 | `Ctrl`/`Cmd`+`N` stays the browser's (#16); New schedule… on the start screen and File ▸ New… open the chooser on both |
| 45 | **Automatic update check; the start screen's blue Update button** | Checks a few seconds after launch and every four hours | No check (the web build cannot update itself), so the button never shows; a new deploy is still announced by the reload banner (#17) | By design |
| 46 | **The Open/Save window: keyboard focus kept inside; typed names and full paths; Windows paths** | The in-app chooser | Not applicable — the web uses the browser's own picker (#14) | Desktop only |

Everything else new in `0.6.4 B` — multi-select and group moves, duplicate rows, split tasks, the
look-ahead modes and exports, the critical-path tools, the load chart, the accessibility rules
(modal focus, `Tab` leaving the grid, the roving toolbar and rail) — is the same code on both.

## New since `0.6.4` — where the new features differ on the web (2026-10-18)

The same caveat as above: a Playwright key press goes to the page, so "driven" says the app acts on
the key; whether a real browser hands it over first is INFERRED. Numbers continue.

| # | Feature | Desktop | Web | Status |
|---|---|---|---|---|
| 47 | **`Ctrl`/`Cmd`+`Shift`+`D` — Duplicate** (the selected rows, from the grid or the timeline) | Bound | Bound, and taken from the browser while the schedule has focus: in Chrome, Edge and Firefox the chord is *Bookmark all tabs*, in Safari *Add to Reading List*. The app calls `preventDefault`; in a text field the browser keeps it. Edit ▸ Duplicate and the right-click menus are the fallback | Driven in Chromium (`gantt-grid-polish` probe, page-level: a listener after the app's found the key's default already prevented). Real-browser handover INFERRED — not pressed in a real browser. Unlike `Ctrl`/`Cmd`+`W`/`T`/`N` (#16), the app does not leave it to the browser |

The rubber band starting below the last row, and the selection's column surviving an Undo of a
column insert, are the same code on both.

## Owner rulings — 2026-09-23

- **File format: the web learns SQLite (WASM)** — option B. One file everywhere, and no history
  cap on the web. The desktop reading the old JSON container stays, for files already out there.
- **Chromium-only features are acceptable, with the download as the fallback** — option A.
  File System Access in Chrome/Edge; Firefox/Safari keep downloading.
- **Deploy: a local deploy script** — option B. The owner runs it; nothing deploys without his go.
- **Levelling apply and scenario merge: allowed on the web, behind confirmation** — option C.
  Done the same day (below); `spec.md` §15.2 amended.
- **Plot setup: allowed, and reported** (4A) — `app.info` says `plotSetup: true`; §15.2 amended.
- **"Structural sheet administration": struck** (5B). §15.2's web exclusion list is now EMPTY.
- **Fonts: Local Font Access in Chromium, and say so elsewhere** (6A) — ✅ built the same day. The
  web's font scan uses `queryLocalFonts()` (asked once, from a click; an empty answer is not
  cached); every plot that falls back says "Plotted in Liberation Sans: <font> is not available…"
  on its Save result and in the preview — on the desktop too, where a missing font had been just
  as silent. Driven in Chrome 154 with a Droid Sans template: allowed → no note, and a PDF
  different from the fallback's (61.6 KB vs 91.0 KB; the subset carries no readable face name, so
  that is the evidence, not a name read out of the file); refused → the note, word for word.
- **Offline: the web app loads offline** (7B) — ✅ built the same day. `public/sw.js` (web builds
  only, production only — `platform/offline.ts`): navigations network-first, so a deploy reaches
  the next load as before; hashed assets cache-first; after load the page asks the worker to cache
  every file of ITS build (`sw-manifest.json`, emitted by the build) and prune older ones — only if
  the server's manifest is the same build, so a newer deploy never replaces the running one's
  offline copy. Driven in Chrome 154 against a production build: cached 14 entries; offline, the
  app loaded, Save as wrote a real `.amsq` (the lazy wasm came from the cache) and a PDF exported
  (the fonts did too). ⚠ Found by driving: assets needed `ignoreVary` — `Vary: Origin` made the
  `crossorigin` script and stylesheet miss the cache. Not driven: a new deploy arriving while a
  tab is offline-capable (reasoned, not measured).

## Fixed 2026-09-23 (for 0.6.2)

Driven in headless Chromium against the dev server, every item passing, no console errors; unit
tests on the autosave rule and the desktop's recognition of a web file. ⚠ The desktop half of #2
was NOT driven — it is code and a unit test, not a run of the installed app.

| # | Now |
|---|---|
| 2 | The desktop's Open lists and reads `.amsq.json` (first Save writes a real `.amsq`). The web's refusal of sqlite no longer names a nonexistent export. The web reading sqlite waits on WASM. |
| 4 | A web-opened file arrives clean, and keeps its name as its path (the status bar said "Unsaved schedule"). |
| 7 | Autosave asks `canSaveInPlace()` — false on the web until File System Access handles land. |
| 8 | The leave-page prompt asks `hasUnsavedWork` at the moment of leaving, so a draft counts. |
| 9 | One `downloadBlob` in `ipc/commands.ts` (anchor in the document, delayed revoke); all five downloads use it. |
| 18 | Check for Updates on the web says it updates on the server with a Reload notice. |
| 19 | Quit/Close on the web tries `window.close()` then replaces the page with "has closed — you can close this tab". |
| 20 | Save a copy of the agreement downloads the `.md` on the web. |
| 29/30 | Levelling apply and scenario merge work on the web. A person is asked first (`ui/webApply.ts`); an agent needs the `proposal` consent on every surface, as before. `app.info` reports both `true`. Merge driven on the web: declining changed nothing, accepting merged. ⚠ Levelling's Apply was NOT driven — the demo schedule has no resources — so it is covered by the shared helper's tests and the handler test. |
| 34 | **`tools/deploy-web.mjs`** — the owner runs it. `--from <dir>` uploads a build `host-release.sh` staged; `--build [--ref R]` builds a commit in a scratch worktree. Same checks and upload order as `web-deploy.yml`, then waits for `deploy` to be typed, then confirms the live site serves the new entry. Dry-run measured 2026-09-23 against the real host: SSH with the web key works, and 4 scripts + `index.html` would change. |

▶ **To deploy** (owner only — it asks before uploading):
`node tools/deploy-web.mjs --build --dry-run` to see what would change, then the same without `--dry-run`.

## On `next/web-files` — the web file model (owner's rulings 1 and 2)

| # | Now, on the branch |
|---|---|
| 1 | The web reads and writes the desktop's sqlite `.amsq` (`io/amsqSqlite.ts`, sql.js, loaded lazily). Proven both ways by fixtures: `written-by-desktop.amsq` read by TypeScript, `written-by-web.amsq` read by Rust (`cargo test amsq_parity_fixtures`). |
| 2 | Closed both ways: the desktop opens what the web saves (it IS a `.amsq`), and the web opens a desktop `.amsq`, WAL mode included. Old `.amsq.json` files still open on both. |
| 3 | Chrome/Edge: Save as asks where once, then Save and autosave write back INTO that file (`createWritable`, swap-and-replace). Firefox/Safari: the download, as before. |
| 7 | Autosave runs on the web when the file can be written in place — never as downloads. |
| 12 | A save is written over the file it came from (read from disk with File System Access, from memory otherwise), so history beyond 5000 and comments the app cannot see are kept. |

Driven: save/open/reopen on dev and production builds; in-place Save with real File System Access
handles (origin-private file system standing in for the native pickers, which headless Chromium
cannot operate); autosave with the page clock fast-forwarded — no download without the pickers,
the edit on disk with them. ⚠ Not driven: the real permission prompt a person sees when saving
into a file they OPENED (the stand-in handles are always granted). Not built yet: recent files and
reopen-last on the web (#5, #6 — handles kept in IndexedDB). ✅ Built the same day:

| # | Now, on the branch |
|---|---|
| 5 | Open Recent on the web lists files opened or saved through File System Access; each entry is a handle kept in IndexedDB (`platform/webHandles.ts`), one entry per file (`isSameEntry`). A file that has gone is forgotten, and the message names it. |
| 6 | "The file I had open last" reopens it at launch. ⚠ At launch the browser cannot be asked (no click), so without a remembered permission it says to use Open Recent instead. |

⚠⚠ **Probing this needs REAL Chrome, not Playwright's bundled Chromium.** Reading a file handle back
out of IndexedDB closes the page in Playwright's Chromium builds 1228 and 1243 in a fresh (private)
context — measured, and isolated to a four-line snippet with no app code. Google Chrome 154
(flatpak, `executablePath` …/com.google.Chrome/…/extra/chrome, `--headless=new`) does the same round
trip in a private context without trouble, and every probe above passes there. The bundled
build also cannot operate the native pickers, so a probe must stand them in with origin-private
handles either way. Not driven: the real permission prompts, and launch-time reopen without a
remembered permission (the stand-in handles are always granted).

✅ Fixed 2026-09-23, driven in Google Chrome 154:
- **#25** — Ctrl+V on the web lets the browser deliver its own `paste` event, which carries the text
  with no permission; the grid pastes from it. Driven with clipboard-read NOT granted: the cell
  took the pasted text. The desktop keeps `readText`.
- **#26** — the room-server hint names `wss://` and says an https page can only reach one (apart
  from a server on the same computer). The hosted `wss://` server itself is still server work.
- **#10** — an export on the web says "Downloaded <name>." rather than "Written to".
- ⛔ **Found on the way, and not web-only: file errors were shown NOWHERE.** `ioError` had one reader,
  the unsaved-changes dialog. A failed File ▸ Save answered "Saved <file>."; a failed Open,
  autosave or launch reopen said nothing. The file commands now return their error (and a
  cancelled save is not announced as saved); anything no command reported shows in a banner
  until dismissed. `src/conductor/fileErrors.test.ts` drives a real failed save and fails
  against the old handler.

## The short answer

The web build already runs the same code as the desktop app. Every action is registered on
both, and the engine, grid, Gantt, output, PDF/SVG/PNG export and XER/Schedule XML/XLSX/CSV
interchange all run in the browser. Only two actions refuse on the web, both by ruling
(applying a levelling proposal, merging a scenario). **What separates the two versions is
how each handles FILES, not features.**

- **Parity for one person working with files: roughly one L.** One M for the file model
  (File System Access in Chromium, download elsewhere), about ten S fixes, and two or three
  owner rulings.
- **With full browser support**: swap File System Access for an in-browser SQLite (WASM) plus
  a browser-held document library — L on its own.
- **What `spec.md` §15.2 describes for the web goes past parity** (free viewers, external
  collaborators, timesheets, forms, approvals). That needs a server and accounts — Phase 4,
  XL, new product rather than parity.
- **Deployment has to come first.** Nothing reaches sequence.amalgative.com until there is a
  way to deploy again — `web-deploy.yml` is the only route, and CI is blocked on billing.

## Inventory

**D** = deliberate ruling or spec choice · **G** = gap.

| # | Capability | Desktop | Web today | D/G | Closing it needs | Size | Evidence |
|---|---|---|---|---|---|---|---|
| 1 | Schedule file format | SQLite `.amsq` via Rust | JSON container `.amsq.json`, as a download | D | WASM SQLite, or keep JSON and fix #2 | M–L | `platform/file.ts:4-12,107-152`; `commands/mod.rs:171,318` |
| 2 | ✅ **Moving a file between web and desktop** | Opening `.amsq.json` fails — `amsq_read` queries `schema_version`, SQLite says "not a database" | Refuses SQLite and says "export it as .amsq.json" — **no such export exists** | **G — `file.ts`'s header claims the reverse** | Desktop detects JSON on open; add "Save a copy for the web" | S | `file.ts:10-12` vs `218-223`; `mod.rs:318-325` |
| 3 | Save / Save As | Written in place | Every save downloads a new file (browsers may add "(1)") | G | File System Access `showSaveFilePicker` + kept handle (Chromium), download elsewhere | M | `file.ts:142-164` |
| 4 | Open | Chooser → path | Works, but the file is **marked unsaved on arrival** | G | Only mark unsaved on arrival on desktop | S | `file.ts:200-231`; `sheetStore.ts:3004` |
| 5 | Recent files | Config folder, by path | Always empty; opening by path refused with a message | D | FSA handles in IndexedDB (Chromium) or a browser-held library | M | `sheetStore.ts:1104`; `file.ts:240` |
| 6 | Reopen last file | Yes | Keeps the demo, and says why | D | Same as #5 | S after #5 | `startup.ts:83` |
| 7 | ✅ **Autosave** | Saves in place | After one save the FILENAME counts as a path, so **every tick with changes is another download** | **G (defect)** | Autosave only where it can write in place; else say it is unavailable | S | `autosave.ts:63`; `sheetStore.ts:2883-2913`; `file.ts:142-162` |
| 8 | Unsaved-changes guard | Three-way prompt; counts an uncommitted cell edit | Browser's leave-page prompt, from the dirty flag only — **ignores an uncommitted edit** | three-way: impossible; the edit: G | Use `hasUnsavedWork` in the web handler | S | `App.tsx:1660-1708` |
| 9 | ✅ Download reliability | — | Anchor never attached, revoked immediately — the pattern `exportFile.ts` calls a defect | G | Reuse `exportFile.ts:125-144` | S | `file.ts:145-150` vs `exportFile.ts:11-30` |
| 10 | Artifact exports | Chooser, written through Rust | Download that works; the note says "Written to …" | wording | Say "Downloaded" | S | `exportFile.ts:91-146` |
| 11 | Imports | `<input type=file>` | Same | parity (ruling 2026-09-17) | — | — | `MenuBar.tsx:1566-1590` |
| 12 | History in the file | SQLite table, nothing lost | Capped at 5000 — **older entries dropped on every web save** | G | Free with WASM SQLite; else carry the overflow | S–M | `io/amsq.ts:73-77`; `historyStore.ts:57` |
| 13 | Installed fonts for plots | Rust scans font folders | Empty scan; falls back to the shipped face **without saying so** | D-ish (`plan.md` §7.11 item 5) | Local Font Access (Chromium) or say so in the product | M / S | `faceStore.ts:108-160` |
| 14 | In-app file chooser | 9 Rust commands | OS picker instead | impossible | — | — | `lib.rs:47-55` |
| 15 | macOS system menu | `set_app_menu` | In-window menu | impossible, not needed | — | — | `nativeMenu.ts:98-114` |
| 16 | `Mod+N`, `Mod+T` | Bound | Left to the browser | D (`keymap.md` Reserved) | An installed web app *might* capture them (INFERRED) | — | `keys/defaults.ts:70,319` |
| 17 | Self-update | Signed feed | Reload banner on a new deploy | parity by other means | — | — | `ipc/webUpdate.ts` |
| 18 | Help ▸ Check for Updates | Checks the feed | "This build cannot update itself." | G | Run the deployed-build check instead | S | `checkForUpdate.ts:21-23` |
| 19 | ✅ **Licence "Close"/"Quit"** | `license_quit` | **Does nothing** — declining leaves a dead button | **G (defect)** | Web: a "you can close this tab" state | S | `sequenceHost.ts:134-137` |
| 20 | ✅ **"Save a copy of the agreement"** (3 places) | Save dialog | `pickSaveAnyFile` returns null — **nothing happens** | **G (defect)** | Download the `.md` from the HOST (the three UI sites are vendored) | S | `sequenceHost.ts:128-132`; `commands.ts:427-431` |
| 21 | Settings, profiles, keybindings, licence acceptance… | Config-folder JSON | localStorage, per browser profile | parity (D) | Optional `navigator.storage.persist()`; roaming needs a server | S / XL | `commands.ts:260-349` |
| 22 | Secrets | Plain `secrets.json` | Plain localStorage | parity (both plaintext) | Keychain on desktop | — | `commands.ts:276-288` |
| 23 | Name prefilled on licence form | OS user name | Empty | impossible | — | — | `sequenceHost.ts:162-168` |
| 24 | Open links / email | `xdg-open`/`open`/`start` | `window.open`; a blocked popup still reports "opened" | small G | — | S | `sequenceHost.ts:115-126` |
| 25 | Grid paste | Async Clipboard API | Same; a refused permission **fails silently** | G (worse on web) | Also listen for the `paste` event (no permission needed) | S | `Grid.tsx:203-243` |
| 26 | Collaboration room | WebSocket | From `https` a non-local `ws://` is mixed content (INFERRED); the hint says `ws://` | G | `wss://` server + corrected hint | S + M–L | `settingsTree.ts:942` |
| 27 | Local MCP bridge | `ws://127.0.0.1:8787` | Browser-dependent — **not verified** | G (unknown) | Test per browser; document | S | `mcpBridge.ts` |
| 28 | Offline | spec §15.4, desktop only | Page cannot load offline; no service worker | D (§15.4) | Service worker (PWA) | M | `spec.md:2016-2020` |
| 29 | Apply levelling | Yes | Refused (preview allowed) | **D (§15.2)** | Owner reverses; code is S | S | `actions.ts:1477-1482` |
| 30 | Merge scenario | Yes | Refused (fork/compare allowed) | **D (§15.2)** | Owner reverses | S | `actions.ts:1744-1751` |
| 31 | Plot setup | Yes | **Works**, but `app.info` reports `plotSetup: false` | **spec and code disagree** | Enforce it, or report true and amend §15.2 | S | `actions.ts:313-321` vs `3708-3761` |
| 32 | "Structural sheet administration" | Yes | Nothing defines or enforces it | **spec and code disagree** | Define it or strike it | S | `spec.md:1966-1967` |
| 33 | Open a file from the OS | No | No | parity (neither) | Web: `file_handlers` in an installed app (Chromium) | — | — |
| 34 | **Deployment** | Redline host + Mac 4 | `web-deploy.yml` only; gate dies in seconds (billing) | operational G | Pay for CI, or a local deploy script (rsync to DreamHost) | S | `.github/workflows/web-deploy.yml` |

## Grouped

- **(a) Standard browser APIs, every browser** — mostly S: #2, #4, #7, #8, #9, #10, #12, #18,
  #19, #20, #25, #26 wording. Larger: WASM SQLite (#1, M–L); a browser-held document library
  in OPFS/IndexedDB for recents, reopen-last and in-place autosave everywhere (#5–7, M); a
  service worker (#28, M).
- **(b) Chromium only, with a fallback** — File System Access (#3, #5, #7, M); Local Font
  Access (#13, M); `file_handlers` in an installed app (#33, S–M).
- **(c) Needs a server** — hosted `wss://` rooms (#26); settings that follow a person (#21);
  §15.2's audience (Phase 4 accounts, XL — also unbuilt on desktop, so new product).
- **(d) Impossible in a browser** — the three-way close prompt; browsing arbitrary paths; the
  macOS system menu; the OS user name; quitting the app (a message only); reliably capturing
  `Mod+N`/`Mod+T`/`Mod+W` (INFERRED); installed-font bytes outside Chromium.
- **(e) Deliberate exclusions only the owner can reverse** — applying levelling (#29); scenario
  merge (#30); offline being desktop-only (#28); the web's container choice (#1); reserved
  shortcuts (#16). Two more are **excluded on paper and enforced by nothing**: plot setup
  (#31) and structural sheet administration (#32).

## Suggested order

1. **A deploy path (#34).** When this was written the live site served **0.6.1 B**, a beta
   build that expires **2027-01-20** — after which every visitor meets its expiry gate. Builds
   from **0.6.4 B** do not expire (open source, Apache-2.0, decided 2026-10-10), so deploying
   0.6.4 B or later removes that deadline for good; until the site is redeployed, it stands.
2. **The small defects** — about a day, no dependencies: #2, #4, #7, #8, #9, #18, #19, #20,
   #25, #26 wording. #2 alone makes the two versions able to exchange files.
3. **Owner rulings** (below) — they decide what "parity" includes before any larger build.
4. **The web file model** — FSA with a download fallback, or a browser-held library. Choose
   WASM SQLite vs JSON FIRST: in-place writes should target the final format.
5. **Fonts (#13)** — after the file model, or a sentence in the product now.
6. **Service worker / installable app (#28, #33).**
7. **Server work (group c)** — Phase 4, outside parity.

## Questions only the owner can decide

1. Should the web write the same file as the desktop? (A) keep JSON on the web, desktop learns
   it (S) · (B) WASM SQLite on the web (M–L, ~1 MB more download) · (C) keep both formats and
   drop the claim they interchange.
2. Is a Chromium-only feature acceptable? (A) yes, with the download fallback · (B) no, build a
   browser-held library that works everywhere · (C) both, library underneath and FSA on top.
3. Levelling apply and scenario merge on the web (§15.2): (A) keep refusing · (B) allow — both
   are one undo step · (C) allow behind the existing consent prompt.
4. Plot setup (#31): (A) enforce the refusal · (B) report true and amend §15.2.
5. "Structural sheet administration" (#32): (A) define and enforce it · (B) strike it.
6. Installed fonts on the web: (A) Local Font Access · (B) say the web plots in the shipped
   face · (C) let people upload a font to a template.
7. Offline on the web: (A) stay online-only · (B) a service worker so the app loads offline.
8. Deploying the web build: (A) fix CI billing · (B) a local deploy script from a machine
   holding the DreamHost key.

## Surprising findings — reported, not yet fixed

- ✅ Web and desktop cannot exchange a schedule file in either direction (#2).
- ✅ Web autosave turns into repeated downloads once a file has been saved (#7).
- Web-opened files show as unsaved immediately (#4) — the comment says desktop-only.
- The web leave-page prompt ignores an uncommitted cell edit the desktop guard counts (#8).
- ✅ The web's main save uses the download pattern `exportFile.ts` calls a defect (#9).
- ✅ Three licence buttons do nothing on the web, including "Close" after declining (#19, #20).
- `app.info` says `plotSetup: false` on the web while plot setup works there (#31).
- Stale prose that contradicts the code: `RecoveryPanel.tsx:11` (lists XER import/export as
  withheld); `plan.md:536-539` §5.1 (File System Access, server-rendered PDF, import refused —
  none true); `commands.ts:8-11` ("Production always runs inside Tauri");
  `sequenceHost.ts:16-18` (calls the browser path "dev-only"); `configPath` shows "(browser dev
  build — localStorage)" on the production site; `actions.ts:1740` (levelling "refuses at the
  TOP of its handler" — only on apply since 2026-08-12).
- Web saves permanently drop history beyond 5000 entries (#12).
- Dead code from the editor this app was forked from: `pickDocument` (returns `/sample.pdf` on
  the web), `pickDocuments`, `pickDocumentSource`, `readClipboardImage`, `writeClipboardImage`,
  `pickSaveJson`, `pickOpenJson`, `saveTextViaPicker` — no callers; their header says removal is
  the owner's call.
