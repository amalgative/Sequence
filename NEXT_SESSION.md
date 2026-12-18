# ▶ Start here — Amalgative Sequence

Paste this to open a session in `/var/home/lrose/Dev/Amalgative Sequence`.

⚠⚠ **THIS FILE HAS ONE BOUNDARY, ADDED 2026-08-28.** Everything above
*"EVERYTHING BELOW THIS LINE IS A DATED RECORD"* claims to be true NOW —
state, queue, non-negotiables, the durable lessons and the reference material.
Everything below it is a dated record, newest first, and claims only what was
true on its day. **The boundary exists because its absence cost five false claims
in one sweep, four of them in this file.** See the boundary itself for the
measurement and for the rule about writing below it.

---

You are working on **Amalgative Sequence**. **Latest published release is `0.9.5` (`v0.9.5`)** across `amalgative/Sequence`, `dl.amalgative.com`, and `https://sequence.amalgative.com`.

## ▶ Current work on `main` (post-`v0.9.4` → `v0.9.5` release)

- **v0.9.5 release highlights:** Formatting & Styles Studio (`Item style`, `Styles`, `Rules`, `Look`), 10 new comparison & time-relative rule operators (`>=`, `<=`, `isBefore`, `isAfter`, `isToday`, `isInPast`, `isInFuture`, `isInNextDays`, `isInLastDays`, `isThisWeek`), Gantt bar right-click **Edit bar style & formatting…**, **Format** menu bar entry, Toolbar Quick-Format controls, rule swatch previews & drag-to-reorder, **Due in 7d** & **This week** quick filters, unified rail drawer header & compact scrollbar/dropdown UI polish, formula functions (`TODAY()`, `DAYS()`, `IFERROR()`, `COALESCE()`, `LEFT()`, `RIGHT()`, `MID()`, `TRIM()`) + cell autocomplete & signature hints, column header freeze menu, external drag-and-drop row attachment, subscribable `.ics` / `webcal://` calendar feeds, vector QR code annotations, scheduled Report Packs & overdue banner, shipped **Linked documents** panel, expanded Global Search (`map`, `document`, `room`), multi-sheet **Resource Capacity Heatmap**, and **Portfolio rollup** summary card.

- **Track 1 — In-App AI Assistant**: `ai.*` settings in `Settings ▸ Agent ▸ AI`, local-only `secretsStore`, `aiTools`/`aiClient` with SSE streaming & cancellation, multi-turn read-only tool loop (`aiAssistantLoop`), prompt templates, context chips, editable proposal arguments, confirmable Proposal Cards in `AssistantPanel`, and Remote Collaboration MCP client/probe (`POST /mcp` via `remoteMcpClient`).
- **Network Diagram (`view.network`)**: Cycle-safe topological PDM/PERT layout (`src/render/network/networkLayout.ts`) + interactive `NetworkView` wired into Dockview, View menu, and toolbar (`network-diagram` checked off on the command register; `3` deferred not-buildable items remain), with Fit-to-screen, SVG/PNG export, and arrow-key link traversal.
- **Track 2 — Forensic Delay Analysis (`§5.6`)**: As-Planned vs. As-Built, TIA, and Collapsed As-Built in `src/engine/forensicDelay.ts`, Conductor actions, and `RecoveryPanel`.
- **Track 3 — Update Requests & Approval Workflows (`§11.4`)**: `requestSubmitted` & `approvalDecided` triggers, `automation.createRequest`, request composer in `AutomationPanel`, and pending request badges in Grid gutter and Row Detail.
- **Track 4 — Output, PDF & Gantt Polish (`§12.6`–`§12.11`)**: `gantt.neckCollapsedSummaries` screen-side necking, re-dockable `titleBlockPosition` / `legendPosition`, draggable callout tip handle, and custom `.ttf` upload (`registerCustomFont`).
- **Track 5 — Time Capture Integration (`§9.4`)**: `src/model/timeCaptureImport.ts` and `TimeCaptureSection` in `ResourcesPanel` previewing & applying approved hours without touching physical % complete.
- **Track 7 — `Amalgative Server` (v0.2.4 parity)**: `row-deleted` cell write refusal in `packages/sync-core/src/room.ts` + permission-checked `POST /mcp`; Sequence client sends `product: "sequence"` & `productSchemaVersion: WIRE_SCHEMA_VERSION` (`1.4.0`) in WS `hello`, supports scoped `amw_…` workspace-owner tokens across `/admin/permissions`, `/admin/links*`, and `GET /workspace/sheets`, paginates `sheetHistoryReq`/`sheetHistory`, discovers `/info` + `/login?app_redirect=` browser handoff (`#token=`), supports `/auth/sessions` + `/auth/logout-others`, resets reconnect backoff on `1001 server_shutdown`, and passes vouched `ams_…` session tokens to both WS rooms and Remote MCP.
- **Note (`tools/vendored.json`)**: `rustc` is not installed on this host; `tools/vendored.json` keeps `rust-std@1.97.1` unchanged (checked as warning-only during native build notices).

Prior baseline note preserved below:
You are working on **Amalgative Sequence**. **The download site is at `0.6.3 B`** — cut
2026-10-01 (`v0.6.3-beta` → `8e01905`), published 2026-10-01 on **all five platform keys** in ONE
`publish.mjs --finish-uploaded` run from the owner's Mac on his go: CI (budget restored) had built,
signed and uploaded Linux + Windows and then refused on the macOS loss guard; the Mac half was built
and notarised with Redline's `tools/macos-release.sh` and uploaded in the same run. All three update
feeds read `0.6.3` (measured from the Linux host 2026-10-01). `sequence.amalgative.com` serves 0.6.3 too —
hand-deployed by the owner 2026-10-01 (`tools/deploy-web.mjs --build --ref v0.6.3-beta`; index
last-modified 18:55:59 GMT, entry `index-BH2DZYp7.js` carrying `0.6.3 B`, measured from Linux).
`web-deploy.yml` is DISABLED — owner, 2026-10-01; do not re-enable it.

```
latest.json          0.6.3-beta · linux-appimage, linux-deb, linux-rpm, windows, macos
beta/linux-x86_64    0.6.3      beta/windows-x86_64  0.6.3    beta/darwin-aarch64  0.6.3
```

✅ **0.6.3 carries the NVIDIA blank-window fix** (`src-tauri/src/webview_gpu.rs`, a fork of Draft's
`disable_dmabuf_renderer_on_nvidia`; WebKitGTK's DMA-BUF renderer cannot allocate GBM buffers
against NVIDIA's driver). PROVED on the owner's NVIDIA host on the RELEASED `.rpm`'s binary
(extracted, system WebKitGTK 2.54): unset → paints, 3,612 colours, stderr empty; `=0` → blank, two
`Failed to create GBM buffer` lines. ⚠ The CI AppImage bundles Ubuntu 22.04's older WebKitGTK and
paints either way — prove the fix on the `.rpm`, never on that AppImage. Details: `HANDOFF.md`'s
2026-10-01 entry, with the publish defect it exposed (`publish.mjs` uploaded before refusing) and
its fix, `--finish-uploaded`.
✅ **Answered 2026-10-02 (Luke): a FINISHED task's total and free float are BLANK, as in Primavera
P6** — `c614129` (it read `0` after `d3a6266`). The engine returns `null`; every reader shows blank.
⚠ **The gate on this Mac is 9 red by default** — `mutationControl` / `mutationSweepKill` /
`mutationSweepCli`; clean `origin/main` gives the identical 9 (re-checked 2026-09-30).

⚠ `0.6.0-beta` and `0.6.1-beta` are still on the server, untouched; only pointers move.
⚠ macOS is `_aarch64` only — x86_64 has never been built. ⛔ **Do not ask the owner to buy an
Apple account — he has one.**
⛔ **DO NOT COPY ANY OF THAT — CHECK IT**: `curl -s https://dl.amalgative.com/sequence/latest.json`.

⚠⚠ **THIS PARAGRAPH HAS NOW BEEN STALE TWICE.** It said *"0.5.0 B2 … nothing is
published"* until 2026-09-16, three releases after it stopped being true; it was
rewritten that day and was **wrong again within eight days**, claiming 0.5.4 was
the cut and that only Windows and Linux shipped. **It is above the boundary, so it
claims to be true NOW** — and it is the first thing a new session reads. ▶ If you
change what is published, change this paragraph in the same commit.

## ▶ 2026-10-07 — THE BATCHES OF 2026-10-06 AND 2026-10-07 ARE ON `main`; `0.6.4 B` IS NEXT

Both of Luke's eight-item batches landed on `main` (`9375db6`), and the release dry run passes.
`version.json` still says `0.6.3` — `tools/release.mjs` writes `0.6.4` and the CHANGELOG heading.

**Batch of 2026-10-06** — find and replace (`Ctrl+H`; `Cmd+Option+F` on a Mac); several bars at
once on the Gantt (`Ctrl`/`Shift`-click, a rubber band, group drag and `Alt+Shift+←/→`); Zoom to
fit / Zoom to selection and double-click a summary; Copy Gantt as image and Gantt as PNG; row
order keys compacted (10,000 rows: 13.3 MB → 3.4 MB); perf hot spots; the accessibility pass
(every modal keeps focus and gives it back, the toolbar and rail are one Tab stop, Tab leaves the
grid); a mutation sweep (166 survivors closed).
**Batch of 2026-10-07** — Link selected / Unlink selected (`Ctrl+L` / `Ctrl+Shift+U`); duplicate
rows; split a task; copy formatting (a row's own override — there is no per-cell style); the
loose ends (right-click empty timeline for the image menu, the band auto-scrolls, the fit leaves
room for labels, one tooltip at a time, the selection repairs itself when rows disappear); the
Gantt's first frame after an edit; the licence screen, Help dialogs and file chooser as real
modals (synced from `amalgative-support` — on its `origin/main`); the sweep's two open mutants.
**Documents brought up to date the same day:** CHANGELOG's `## Unreleased` regrouped for testers
(duplicates and superseded entries merged), RELEASE.md's header and ladder, spec clauses for every
feature above, keymap rows, and WEB_PARITY #35–#46 (the web/desktop differences of the new
features).


**Since (same day):**
- **Levelling and recurring automations work across shutdowns of any length** (`3c68f4c`): the walk
  is bounded by the schedule's own non-working days, not 31; a calendar with no working days is
  refused with a reason. ⚠ Automation's "working days only" walk changed with it (a monthly rule
  check ~7.6 ms, was <1 ms) — Luke may still split that out.
- A CHANGELOG line misfiled under 0.6.3-beta ("saved by this version need this version or later")
  moved to Unreleased — the `v0.6.3-beta` tag never had it.
- **Release prep:** `node tools/release.mjs patch --dry-run` passes inside `sequence-build`
  (0.6.3-beta → 0.6.4-beta; 39 actions and 2 settings added, none removed). The real cut is Luke's
  (signing passphrase). `.claude/worktrees/` is in `.git/info/exclude` on this machine so the cut's
  `git add -A` cannot sweep agent worktrees into the release commit.
- **User docs for 0.6.4** are on `amalgative-support` branch `docs/sequence-0.6.4` (worktree
  `/var/home/lrose/Dev/amalgative-support-seqdocs`): four new pages, look-ahead rewritten, 0.6.4 and
  0.6.3 changelog sections, 11 new registry entries (partial until 0.6.4 is live), screenshots
  re-captured. **Not pushed** — publish with the release; on that day date the changelog heading and
  flip the 11 entries to shipped. An open-source page for Sequence is being added on the same branch.
- **Licence follow-ups from Draft** (Help dialogs stack above the host's chooser; `isTopModal` by
  document order; a test reference without its repo) are being fixed on `amalgative-support` branch
  `licence/help-stacking`. Sequence's side merges only after that branch is on support `main`
  (the licence drift test compares to `origin/main`). Pushing support needs Luke's OK each time.

**Carried-forward status:**
- The 5 items carried forward from 2026-10-07 (Schedule XML split import, *Why is this date?* split pauses, Gantt bare-surface rubber band, column-insert Undo selection repair, and `Ctrl`/`Cmd`+`Shift`+`D` Duplicate shortcut) all shipped on 2026-10-18 and are pinned by `scheduleXml.test.ts`, `explainPauses.test.ts`, `multiSelect.test.ts`, `columnSurvives.test.ts`, and `selectionChords.test.ts`.
- 38 open mutants in earlier release/deploy/notices scripts (`MUTATION_SURVIVORS.md`).
- **Draft and Redline** must re-sync the licence module to get the licence-screen and Help-dialog
  fix, and fix their own file chooser's focus handling (ours is in `common/FileChooser.tsx`; the
  pinned `fileDialog*.ts` were not touched).

⛔ **The gate is local.** `npm run gate` runs everything `gate.yml` runs; run it before a merge to
`main` and before a cut. GitHub Actions only on Luke's explicit go — they are for publishing.

## ⛔⛔ EVERY ITERATION SHIPS — owner, 2026-09-22, and it CHANGES the rule below

*"Release all new work and fixes with each new iteration rather than holding
features for major releases"*, numbered **`0.6.1, 0.6.2, 0.6.3 … 0.6.9, 0.7.0`**.

▶ **The MECHANISM below is unchanged — branch, push from the first commit, fixes
flow `main` → `next/*` and never back. What changed is the CADENCE**: a `next/*`
branch lands as soon as it is ready, as the next `0.6.x`, instead of waiting for a
milestone. ⚠ `0.6.1 B` is the first release cut that way — grouping and §4.9's
float clause had both been finished and parked for six days.

⚠⚠ **A FEATURE DOES NOT FORCE A MINOR, AND HAS NOT SINCE 2026-09-21.**
`tools/surfaceReport.mjs` carries the owner's ruling verbatim and `release.mjs`'s
surface check now REPORTS on every channel instead of refusing. ⛔ **One refusal
survives**: a surface **REMOVAL** refuses until `## Unreleased ▸ ### Removed` names
it — an addition is news, a removal is a saved setting silently reset. A RENAME is
a removal plus an addition.

⚠ Rolling at `0.6.9` is the owner's preference, not a constraint: semver allows
`0.6.10` and the Tauri updater compares semver properly.

---

## ⛔ `main` STAYS RELEASABLE — family rule, Luke, 2026-09-16

**Only FIXES land on `main`.** Next-version work goes on `next/<topic>`, in a
worktree, **pushed from its first commit**.

▶ It is a hard stop rather than a preference, and the mechanism is in this repo:
`tools/release.mjs` cuts only from `main`, and a **patch refuses any public-surface
change**. So the first next-version command merged to `main` blocks **every further
0.5.x patch** until that minor ships — with testers on a published build.

⛔⛔⛔ **SUPERSEDED 2026-09-21 — the tool no longer refuses a patch for this.** Luke: *"no
matter the work we do (fixes or new scope) we just release it with the next version IE
0.7.2, 0.7.3, 0.7.4 etc."* Every release is `npm run release -- patch`
(`amalgative_redline/PUBLISHING.md`, "SUPERSEDED 2026-09-21"). Since
`fix/surface-report`, step 6 of `tools/release.mjs`, on every channel:
- diffs `surface.json` against the NEWEST release tag's copy — chosen by NUMBER now
  (`newestReleaseTag`); a string sort put `0.6.10` before `0.6.9` — and **prints a
  report and continues**: `Public surface changed since v0.6.0-beta:` then every id,
  `− REMOVED <key> (n): …` first, `+ <key> (n): …`, `~ formats.wire: 3 → 4`;
- **still REFUSES a REMOVAL** (an action, a panel, a settings path) while
  `CHANGELOG.md`'s `## Unreleased` ▸ `### Removed` is empty. Writing the note is the
  fix; the bump stays `patch`. Logic: `tools/surfaceReport.mjs`.
- The 2026-09-14 scoping (refuse on a `release`-channel patch, report on beta) is gone
  with it.
The bullets below are the 2026-09-16 record; read them as history.

- Fixes flow `main` → `next/*`, **never back**. After each patch, bring `main` into
  every open `next/*`.
- To cut a minor: release any pending patch, merge the `next/*` branches, then
  `npm run release -- minor`.
- ⚠ The surface check sees **new commands, aliases and settings keys — not behaviour**.
  If a tester would call it new, it is next-version work even with no new command.
- ⚠ **An unpushed commit in a worktree has no second copy**, and a worktree looks
  exactly like a repository that has one. Five commits were lost that way on
  2026-09-15 elsewhere in the family. Push from the first commit.
- ✅ Checked **2026-09-17**: `main`'s surface is **byte-identical to `v0.6.0-beta`** —
  201 actions, 16 panels, 40 settings, formats equal — so `main` is a releasable
  **`0.6.1 B` patch** and nothing has to move. Re-check with
  `npm run release -- patch --dry-run`.
  ⛔ **The owner said NOT YET (2026-09-17).** ⚠ A fix no published build has is waiting
  in it: `5c262ef`, typed-but-uncommitted cell text lost when a tester presses ✕.
  ⚠⚠ Cutting it forces the macOS question the same hour — the live pointer offers a
  Mac download at `0.5.4`, and a `0.6.1` built without a Mac artifact would delete it.
  `publish.mjs` **refuses that by design** now; it takes a Mac build or an explicit
  `--drop-platform macos`. See `HANDOFF.md` §0d.
- ⛔⛔ **STAY ON `0.6.x`, and do not release to the website without asking** — two
  standing rulings, 2026-09-17. `HANDOFF.md` §0a and §0b.
- ▶ **The one publishing reference for all three apps is
  `amalgative_redline/PUBLISHING.md`** — this rule, the Windows/Linux pass and the
  macOS pass. **Point at it; do not copy it.** ⚠ As of 2026-09-16 it is committed on
  that repo's `main-build` branch and **not pushed**, so the path does not resolve
  yet. The rule above stands without it.

✅ The **three-way Save / Don't save / Cancel** close prompt is **BUILT** —
`e00f2ec`, on `main`. ⛔ **It is in NEITHER published build**, and neither is
`5c262ef`, which makes typed-but-uncommitted cell text visible to the close guard.
So a tester on `0.5.4 B` today can still type into a cell, press ✕, and lose those
keystrokes. ▶ Both are part of what a `0.6.1 B` patch would carry. ⚠ The line here
said the prompt was *"still owed"* until 2026-09-17 — it was owed as a RELEASE, not
as work, and those are different debts.

⚠⚠ **RE-MEASURED 2026-09-23, ON THE HOST: suite 4122 / 4122 / 0 fail**, `# skipped 0`,
`npm test` exit 0; `register` **202 actions / 47 chords / 16 panels / 40 settings**,
`doc-audit` **no drift**. The mutation record **9 open · 125 equivalent · 888 closed
· 35 gone · 75 refused · 13 unmounted · 6 unreachable · 1143 rows**, and ✅
**`sweptClean` holds 17 files** — emptied 2026-09-17 because every entry had been
measured while the sweep could not fail, then re-earned under a green baseline.
✅ **`tools/mutation-sweep.mjs` HAS NOW BEEN SWEPT WHOLE: 103 mutants, 62 survivors
(60%)**, the worst rate in the repository, and **37 of them are closed** — see
`HANDOFF.md` §5. ⚠ The 25 still open are mostly log text, which the owner ruled
should be pinned rather than argued away. ⛔ The warning that stood here — *"do not
quote a coverage figure for `tools/mutation-sweep.mjs`"* — is **DISCHARGED**: the
`CAP=250` sweep it was waiting on finished, and the 62-of-103 above is that run.

⚠⚠ **The reason it needed a warning at all still applies to every other file.** The
default `CAP` is **45**, and a capped run of that 107-site file reported *"24
SURVIVORS of 45"* — which reads exactly like a complete sweep of a 45-mutant file.
The banner now carries its own coverage and the remedy on the same line, so a fresh
run cannot be misread that way; **a run from before 2026-09-18 has the old bare
banner and still can.** ⚠ The figures below this line were MEASURED 2026-09-04 and are kept as a dated record
— ⛔ the ISO date and the verb must stay on ONE LINE or `doc-audit.mjs` reads them as a
live claim and reports drift that cannot honestly be fixed:
**old: suite 3496 / 0 / 0 · register 196 / 47 / 16 / 39 · checkoff 12 open, 7 shipped ·
record 207 open · 55 equivalent · 11 unmounted
· 1 unreachable · 542 closed · 15 gone · 61 refused · 892 rows** — **read from the
JSON header, whose sum was checked against the row count.** ⛔ **DO NOT COPY THESE
— RUN THEM.** The suite moved 3364 → 3466 → 3473 across 2026-09-04 and 3237 → 3364
in the arc before it; every figure above was wrong at some point during one of
them.
✅ **PUSHED at the close of the 2026-09-04 → 2026-09-05 span** — `a16a60a..ca7d3b1`
then `ca7d3b1..e04f084`, each verified with `git ls-remote origin main`, which is
the only answer to "is it pushed". ⚠⚠ **The session CROSSED MIDNIGHT**, so date
anything here by the SPAN rather than by "today": every measurement above was
taken on **2026-09-04**. ⚠ **That push sentence is already ageing — run it.**

✅✅ **`verified` READS 2026-09-04 AND IS EARNED** — the fourth full `--verify`
re-ran **all 623 rows**, the closed ones included. **Exactly two changed status,
both `refused` → `closed`, both improvements; zero regressions, zero dead
`equivalent`s, zero rows newly gone, and — for the first pass in three — zero
flaky re-runs.** ⚠ Measured by diffing every row against a pre-pass snapshot, not
read off the summary: **a regressed kill and an ordinary survival print the same
word.** ⛔ Do not advance the stamp without another full pass.
⛔⛔ **BUT THE PASS LEFT BOTH RECLASSIFIED ROWS DESCRIBING THEMSELVES WRONGLY** —
one sat `closed` under a note reading *"REFUSED — NOT a survivor"*, the other
`closed` with no note at all. **A row that explains the opposite of its own status
reads as settled and is worse than an unclassified one.** Both were rewritten by
hand, ✅ **and the tool is now fixed**: `restampChanged()` banners a status that
moves, first, keeping the superseded argument below it as labelled history.
⚠ Controlled differentially in `merge-key-control.mjs` — the pre-fix behaviour is
kept as a reference the known positive must FAIL under — with four known
negatives, and proven end to end on a two-row scratch record through the real
`--verify --stamp`.
⚠ The two passes before this one each carried ONE FALSE KILL. **A kill is the
optimistic direction** — see the flaky-test section below.
⛔⛔ **BUT THAT PASS ALSO CARRIED ONE FALSE KILL, AND SO DID THE ONE BEFORE IT** —
see the flaky-test section below. **A kill is the optimistic direction.**

✅ **THE HEAD OF SLICES 3–4 IS CLOSED** — 26 rows in four actions
(`schedule.setCalendar`, `history.export`, `view.barLabel`,
`column.setHeaderStyle`), all controls proven.
✅✅ **THE WHOLE MIDDLE IS CLOSED — 17 rows in five actions, 17 controls proven.**
`view.addPeriodBand` 4, `keys.bind` 4, `output.exportSvg` 3, `schedule.rowDetail`
3, `schedule.exportStatus` 3.
✅✅ **`conductor/actions.ts`'s QUEUE IS DONE — ONE ROW LEFT, AND IT IS A DECISION,
NOT A TEST.** `output.exportPng` `:3686` needs a working `Image` AND a 2D canvas
context, or an injection seam on `pageToPng`: `png.ts` reads `opts.scale` at its
line 47 but does not USE it until `canvas.width` at line 64, after the
`new Image()` that throws here. **That is ONE decision — whether this suite gets a
DOM — the same decision the 10 `unmounted` rows wait on.** ⛔ Do not fabricate a
canvas: the assertion would be about the mock's arithmetic, not the product's.

⛔⛔ **AND "1 OPEN" DOES NOT MEAN THE CODE IS TESTED — IT MEANS THE RECORD IS
CLASSIFIED.** It counts mutants GENERATED AND RUN. Whole directories have never
been swept at all, and a swept directory is not an exhaustively swept one — a
`CAP` short of the file's mutant count samples with a STRIDE and reports a rate
for the sample. **Read this number as "nothing is unclassified", never as "nothing
is left."**
⚠ The sentence here used to name `src/common/`'s three drift-pinned files as never
measured; sweep twenty-four measured them, both ways, and sweep twenty-five did
`src/store/`. **Neither is a gap any more — check the sweep log in `HANDOFF.md`
before believing any "never swept" claim in this file, including this one.**

⛔⛔ **THE OPEN COUNT WENT 1 → 258 ON 2026-09-04, AND THAT IS THE INSTRUMENT
WORKING.** Sweep twenty-six measured `src/output/` — **260 survivors of 585, 44%**
— and the directory had read as *20 rows, 17 closed, 3 equivalent, ZERO open*
beforehand. ▶▶ **The cleanest illustration this record has of its own rule: "zero
open" means CLASSIFIED, not TESTED.** ⚠ 258 open rows is roughly four sessions of
classification, not one. Start with `plot.ts` (67 rows, where a defect reaches a
delivered page), then `font.ts` (53 rows of pure arithmetic — the cheap win).
⛔ `png.ts`'s 2 rows are not a testable gap: they belong with `output.exportPng`
and the 11 `unmounted` rows, which are ONE decision about whether this suite gets
a DOM.

✅✅ **THE FULL `--verify --stamp` IS DONE** — see the stamp paragraph above. It
took **about two hours** for 623 rows, and the identity-keyed write-back held: the
record's **28 distinct multi-site lines**, the deepest four sites wide, came back
with their rows still separate. ⚠ That 28 was counted from the record against the
current sources; count it again before quoting it.
⛔ **`node tools/merge-key-control.mjs` first, every time** — it is what proves the
write-back cannot collapse them.

▶▶ **THE QUEUE IS THEREFORE THE NEXT UNSWEPT DIRECTORY, AND `src/output/` IS THE
LARGEST — 585 mutants against 20 record rows.** ✅ `src/store/` is DONE, and so are
`src/common/`, `render/`, `keys/`, `sync/`, `state/`, `ui/`, `model/`'s data layer
and `conductor/actions.ts`. ⛔ **Do not aim anywhere without running
`node tools/pin-probe.mjs <file>` AND reading the drift tests**; the probe cannot
see a pin scoped to one function, and `output/`'s `plot.ts` and `svg.ts` both
appear in the drift-test grep.
▶▶ **Or a checkoff row.** ✅ `grid-banding` and `grid-indent-guides` SHIPPED on
2026-09-04, so §18.2.1's Grid row is complete. Of the **13 open**, nine are
explicitly not a session's work — the register itself says refused, blocked, or
"would configure nothing". ✅ `general-startup-settings` shipped in full — `files.onLaunch` AND
`files.autosaveMinutes`. §18.2.1's General ▸ General now holds three of its four.
⛔⛔ **ITS PREDICATE HAD CLOSED TOO EARLY AND IS NOW FIXED.** It was
`/startup|autosave|onLaunch/`, so shipping the launch half alone checked off a row
covering three clauses and left autosave tracked by nothing. It now requires BOTH
`onLaunch` and `autosave`. ⚠ Tightening it was only safe once autosave existed —
the ledger refuses to un-stamp a shipped row.
⚠⚠ **"Startup behaviour" is the fourth clause and is UNBUILT, UNTRACKED and
UNDEFINED.** It may restate "what opens on launch", or mean window and layout
restore, which §18.3's profiles and Interface ▸ Layout already cover. **It needs a
ruling before it needs a predicate** — that is an open question for Luke.
The buildable ones left are `scheduling-quality-check-selection` (⚠ needs a
decision first: there is no multi-select `SettingKind`, so it is a new control
kind or 14 boolean rows), `hammock-tasks` (engine work, §4.11) and
`interchange-smartsheet-import` (⛔ blocked on a real sample export, not on
code).

⛔⛔ **BEFORE DRIVING THE APP, CHECK WHOSE SERVER YOU ARE ON.** `npm run dev` on
1420 failed with `EADDRINUSE` and `curl -sf localhost:1420` passed anyway —
**Redline's vite holds 1420** and the tab title was the only tell. A liveness
check on a port proves something answers, not that it is yours; check the title
and `/proc/PID/cmdline`. Use **1450** (`npm run dev:web`). ⛔ Do not kill 1420.

⚠⚠ **THE TAIL'S DOMINANT SHAPE, WORTH CARRYING FORWARD**: `some(x => x.id ===
wanted)` and `find(...)` inverted are **invisible on the happy path**. Once the
collection holds two, `some(x => x.id !== wanted)` is TRUE for **any** id —
including one that does not exist — so **asking for something real still works
under the mutant** and every ordinary test passes. ▶▶ **The discriminating call
names an id that does NOT exist.** ⚠ And the two readings SWAP which input they
get wrong, so a second fixture holding exactly ONE item is needed too: there the
mutant refuses a VALID call. **Two fixtures per guard.**

## ⛔⛔ THREE SHAPES SWEEP TWENTY-FIVE ADDED — every one cost a control to find

⛔⛔ **A LIST OF ONE CANNOT TEST A LIST OPERATION.** `deleteRule`, `deleteView` and
`deleteBaseline` all had their filter INVERTED — keeping only the thing you
deleted — and none went red, because every fixture held exactly one rule, one
view, one baseline, **and on a list of one the wrong answer IS the right answer**.
The same fault hid both `duplicate*` lookups and `mergeScenario`'s `find`.
▶▶ **Three items, and assert the SURVIVORS rather than the count.**

⛔⛔ **A BOUNDARY AT ZERO IS ONLY TESTED BY A FIXTURE THAT IS ZERO, AND THE
ASSERTION THAT MATTERS IS THE FALSE ONE.** `canUndo`, `canRedo` and `hasChildren`
all end in `.length > 0`; as `>= 0` each is true for ever. §1.3 makes row role
EMERGENT from `hasChildren`, so that one makes **every row a summary** — and every
existing caller asked about a row that has children.

⚠⚠ **A CONJUNCTION OVER N IDENTITIES NEEDS A FIXTURE PER TERM — AND THE TERM THAT
IS ALREADY COVERED IS THE WARNING, NOT THE REASSURANCE.** Invert one term and
every patch changing some OTHER field reads the same, because an earlier term
short-circuits it false; it diverges only for a patch changing THAT term alone.
`updateAssignment`'s `units` term was covered because it dies to any changing
patch — **which is exactly what told us the fixture was too coarse.**

⚠⚠ **AND A GREEN CONTROL IS USUALLY THE TEST'S FAULT, NOT AN EQUIVALENT MUTANT.**
Two came back green here and neither was equivalent: `copyBlock`'s column lookup
needed a `percent` or `checkbox` value, because `editText` branches on column type
for **those two types only** and every other value renders identically whichever
column formats it; and the paste fixtures used TAB indentation, which `parseTsv`
consumes as a FIELD SEPARATOR before `detectIndent` can see it. ⛔ **Chase a green
control to a reason before filing it as equivalent** — five of this sweep's six
equivalents have a proof, and the sixth needed a measurement across four fixtures.

⛔ **`output.exportPng` `:3686` STAYS OPEN WITH ITS OBSTACLE NAMED.** It needs a
working `Image` AND a 2D canvas context, or an injection seam on `pageToPng` —
`png.ts` reads `opts.scale` at its line 47 but does not USE it until `canvas.width`
at line 64, after the `new Image()` that throws here. **That is ONE decision —
whether this suite gets a DOM — the same decision the 10 `unmounted` rows wait on**,
not a missing test. ⛔ Do not fabricate a canvas: the assertion would be about the
mock's arithmetic.

⛔⛔ **"24 ACTIONS" STOOD HERE AND IN THE BRIEFING, AND IT COUNTED HELPER LINES AS
BELONGING TO WHATEVER ACTION HAPPENED TO PRECEDE THEM.** Attributing a row by
scanning BACKWARDS for the nearest `name:` is wrong: `actions.ts` is 180 top-level
`register({` blocks with ordinary functions between them, so a mutant inside
`plotTemplate` was filed under `schedule.lookAhead`, which does not call it.
▶▶ **Attribute by the register block's real RANGE** — `^register({` to its
matching `^});` — and check for rows that fall in NO block. ⚠ There is also one
INDENTED `register({`, inside a `for (const panel of PANELS)` loop at `:5731`;
that loop is where the register's `panel.*` actions come from, and a range scan
anchored at column 0 will not see it. **No open row falls inside it — checked.**
⚠ A helper row is not priced like an action row: it is reachable from every caller,
so the fixture may be cheaper, but the test has to say which caller it went
through.

⛔ **A LINE NUMBER APPEARING TWICE IN THE RECORD MEANS NOTHING ON ITS OWN — THE
DISCRIMINATOR IS WHETHER `to` DIFFERS.** Rows sharing a `from` AND a `to` are
copies of one line at different sites (the four `permission.*` rows below). Rows
sharing a `from` and differing in `to` are ONE site carrying two mutable
operators, and both hold `occ=0`. ⚠ This file claimed the opposite for one commit,
written by pattern-matching onto the site-collapse finding, which was the opposite
situation. **`doc-audit` could not catch it: the claim was internally consistent
and it checks paths and counts, not semantics.**

With those 30 rows the file is fully measured — **and so is every other file this
instrument can see.** ⛔ Its second half is markedly less covered than its first: 53% and 52% for
slices 1–2, **62% and 60% for slices 3–4**. Do not read the halves as one rate. ✅ `render/`, `keys/` and
`common/promptParam.ts` are fully classified.
⛔⛔ **THE GATE FILTER TURNED SWEEP TWENTY-TWO's RATE FROM 32% INTO 4%** — 26 of
`keys/defaults.ts`'s 32 mutants are refused by `command-register --check`, because
the keymap's content IS the generated register. **Without the filter, 27 rows
would have been chased for nothing.**

⛔⛔ **"ZERO OPEN" MEANS THE RECORD IS CLASSIFIED, NOT THAT THE CODE IS TESTED.**
It counts mutants GENERATED AND RUN. **`conductor/actions.ts` slices 3 and 4
(mutants 120..239, half the file) have never been run, and 173 of `render/`'s 218
have never been run either** — sweep twenty took the DEFAULT `CAP` of 45 and
sampled with a stride. Other directories have never been swept at all. **Read this
number as "nothing is unclassified", never as "nothing is left."**

## ✅✅ THE IDIOM'S FOUR SITES ARE CLOSED, AND THE CONTROLS PROVE THEY ARE SEPARATE

`permissionExposureResolvers.test.ts` covers the three
`shareViewAction.test.ts` does not reach. **The result that matters is not that
all three went red — it is WHICH tests went red:**

| mutant at | tests that failed |
|---|---|
| `:3818` | `permission.list`'s, and the cross-check |
| `:3948` | `permission.listViews`'s, and the cross-check |
| `:4029` | `permission.updateView`'s |

▶▶ **Each site fails only its own action's assertions.** That is the demonstration
that the three rows are independently covered — the property both collapses
destroyed, and the one a shared assertion would have silently given up while
looking identical. ⚠ A shared FIXTURE is fine and is used here; a shared assertion
is not.
⚠ The record edit that closed them **asserted the row count before writing** and
refused to write otherwise. That check is now the thing that has caught every one
of the day's three collapses.

## ⛔⛔ I COLLAPSED FOUR SITES BY TEXT FOR THE THIRD TIME TODAY — AFTER FIXING IT

**The morning's whole finding was that `rel|from|to` carries no SITE.** The record
was repaired, the merge was made identity-keyed, `occ` was added to all 517 rows,
and a differential control was written and proven red by sabotage.

⛔ **Then the note-writing script for these nine kills keyed on `to` ALONE**, and
`const r = sheet.rows.find((x) => x.id !== rowId);` is the **four-site** idiom. It
closed all four — `permission.list` `:3818`, `permission.listViews` `:3948`,
`permission.updateView` `:4029` and `permission.shareView` `:4817` — while
`shareViewAction.test.ts` covers **only the shareView copy**. Three actions were
marked tested by a test that never touches them. ✅ Caught because 12 rows moved
where 9 were expected, and restored from `git show HEAD:MUTATION_SURVIVORS.json`.

▶▶ **AND THE CONTROL HAD ALREADY WARNED ME.** `control.mjs` prints
`[⚠ N copies of this text]` when its anchor is not unique, and it printed
`[⚠ 4 copies of this text]` on that very row minutes earlier. **I applied the
warning to the TEST and not to the RECORD.** The instrument was fixed, the lesson
was written down, the warning fired — and the ad-hoc maintenance script beside it
did the old wrong thing anyway.

⚠⚠ **THE RULE, AND IT IS ABOUT SCRIPTS THAT EDIT THE RECORD, NOT ONLY THE TOOL:**
**key every record edit on `to` AND `occ`** (or the line), never on text alone, and
**assert the number of rows you expected to move.** The count check is what caught
all three of today's occurrences — twice by 9-versus-8 and once by 12-versus-9 —
and nothing else did. ⛔ The first two of the three were `|` inside the key; this
one was no key at all. **Different mistakes, one shape.**

## ✅✅ THE MIDDLE'S LAST THREE ACTIONS ARE CLOSED — and all three hid the same way

`output.exportSvg`, `schedule.rowDetail`, `schedule.exportStatus`; 9 rows, 9
controls proven. **Suite 3255 → 3270; the record 39 → 30 open, 371 → 380 closed.**

⛔⛔ **THE CALL EVERY EXISTING TEST MAKES IS THE ONE THAT EXERCISES NONE OF THESE
BRANCHES.** `conductor.test.ts` dispatches `output.exportSvg` bare and asserts it
returns SVG — true under all three mutants, because with `page` omitted the filter
is never reached and the guard short-circuits on `page` being undefined. **The
whole line is dead on the common path.** ▶▶ The discriminating call names a page
THAT EXISTS; each mutant then turns it into a refusal by a different route.
⚠ **This is the shape all three actions shared.** The existing suite exercised
each one, and exercised it through the input that cannot see the branch.

⛔⛔ **`schedule.rowDetail`'s FIXTURE MUST NOT SELECT THE FIRST ROW.** The three
mutants are the lookup inverted, `+ 1` → `+ 2`, and the `findIndex` predicate
inverted. On `rows[0]` the last two BOTH report 2 — indistinguishable from each
other and a legal-looking row number in an 8-row sheet. **The fixture selects
`rows[2]`, so the readings are 3, 4 and 1 and every one is distinct.**
⚠ And the row NUMBER cannot catch the lookup at all: `findIndex` is computed from
the row the lookup returned, so a wrong row stays self-consistent. **Only
asserting a FIELD VALUE against the selected row catches it** — number and name
fail to different mutants, so they are separate tests.

⛔⛔ **`schedule.exportStatus` NEEDED TWO SEPARATE THINGS OF ITS FIXTURE.**
`demoSheet()` has no quantity bindings, so `entries` is EMPTY and
`filter(e => e.kind === "phase").length` and its inversion **both return 0** — the
default store, which every other conductor test uses, cannot see two of the three
rows. **And the counts must be UNEQUAL**: inverted, `phases` counts the LINKS and
`links` counts the PHASES, so a one-phase-one-link fixture returns exactly what
the original returns. ✅ Three rows in ONE phase on THREE links: readings 1, 3, 3,
1, all distinct.
⚠ The counts are asserted against the entry list parsed back out of the document's
own `text`, not against a number written in the test — so the report is checked
against the thing it describes.

## ✅✅ THE MIDDLE'S TWO 4-ROW ACTIONS ARE CLOSED — 8 rows, 8 controls proven

`view.addPeriodBand` and `keys.bind`, in
`conductor/periodBandAction.test.ts` and `conductor/keysBindAction.test.ts`.
**Suite 3237 → 3255; the record 47 → 39 open, 363 → 371 closed.** Each control was
proven by re-applying the mutant and watching the NAMED test fail.

⛔⛔ **THE OMITTED-FIELD DIRECTION OF AN OPTIONAL SPREAD PROVES NOTHING WHEN THE
SCHEMA DEFAULTS THE FIELD — AND IT IS THE OBVIOUS TEST TO WRITE.**
`...(label !== undefined ? { label } : {})` inverted yields `{ label: undefined }`
where the original yields `{}`. **Zod treats an explicit `undefined` as absent**,
and `PeriodBandSchema` gives `label`, `color` and `opacity` a `.default()` — so
*"add a band naming no options, get the defaults"* passes under all three mutants
and reads as coverage. ▶▶ **Only a call NAMING each field, with a value the
defaults could never produce, can see the inversion.** The passing-but-useless
test is kept in the file, LABELLED as a known negative, so nobody counts it.
⚠ This sharpens the existing spread lesson: it is not merely that the field must
be named, it is that **a defaulted field makes the two readings identical**.

⛔ **AND `label` HAS A SECOND DEFAULT, IN THE STORE.** `sheetStore.addPeriodBand`
fills a missing label with `` `Phase ${n + 1}` `` before the schema is reached, so
under the mutant a band added as `"Sea trials"` comes back named **`Phase 1`** —
not blank, not obviously broken, but a plausible auto-name. **A wrong answer that
reads like a designed one is what a fixture has to be built to catch.**

⚠⚠ **A GUARD OVER TWO IDENTITIES NEEDS A FIXTURE PER TERM — ALL FOUR
COMBINATIONS.** `keys.bind` filters `!(b.key === key && b.command === command)`
and carries three mutants: each term inverted, plus `&&` → `||`. **On a fixture
holding only the pair being rebound, every reading removes it and re-adds it and
all four agree.** The fixture therefore carries two chords × two commands, so each
term has a row only it can move.
⛔ **And the COUNT would not have killed two of the three**: one binding is dropped
while the rebound pair is added twice, so `total` still reads 4 and **only the SET
is wrong**. Every assertion is on the set, and a duplicate check makes the re-add
visible.

⚠ **The record's own note-writing pass then made this session's mistake in
miniature**: it keyed notes on `"<line>|<fragment>"` and split on `|`, and the
`||` mutant's text contains one — so that row took the conjunction's argument
instead of its own. Caught because 8 rows moved while the counter said 9. **Fixed
by keying on the exact `to`.** ⛔ A separator that occurs in the data is not a key.

## ▶▶ THE PIN AUDIT — WHICH FILES A SWEEP CANNOT HONESTLY MEASURE

**Measured, not inferred**, with `tools/pin-probe.mjs`: append a COMMENT to a file
and see what goes red. A comment cannot change behaviour, so any failing test is
pinned to the file's TEXT — and under a sweep it kills every mutant in that file
regardless of coverage.

| pinned | by | scope |
|---|---|---|
| `common/fileDialogRequest.ts`, `fileDialogAccept.ts`, `fileDialogModel.ts` | `common/chooserDrift.test.ts` | whole file, **skips if Redline is absent** |
| the vendored licensing tree — confirmed on `licensing/eula.ts`, `updater/defaultText.ts` | `licensingVendorDrift.test.ts` | whole file, banner-marked |
| **`statusAt`'s FUNCTION BODY** in `model/scheduleStatus.ts` | `model/scheduleStatus.drift.test.ts` | **part of a file** |
| `tools/publish.mjs` | `publishDrift.test.ts` | code-only compare (not swept anyway) |

✅ **CLEAN — no whole-file pin**: `store/sheetStore.ts`, `store/tsv.ts`,
`panels/panels.ts`, `licensing/sequenceHost.ts` (explicitly `LOCALLY_OWNED`),
`platform/exportFile.ts`, `platform/file.ts`, `ipc/commands.ts`,
`ipc/chooserFs.ts`, `theme/themes.ts`. ▶▶ **`store/` is therefore safe to sweep
honestly, and it is the queue.**

⛔⛔ **THE PROBE HAS A BLIND SPOT AND IT IS NOT THEORETICAL.** `statusAt` is pinned
at FUNCTION level; a comment appended at the end of `scheduleStatus.ts` lands
outside that body, and **the probe reports NO PIN.** It was found by READING the
test, not by running the probe. ▶▶ **The probe and the reading are complementary —
neither alone is sufficient.** After probing, grep the suite for `byte-identical`,
`functionBody`, `codeOnly` and `VENDORED` and check what each one scopes to.

```bash
node tools/pin-probe.mjs src/store/sheetStore.ts     # before sweeping it
```

⚠ **The grep heuristic that started this audit was WORSE than useless**: counting
`assert.equal(... read...)` per test file scored `chooserDrift.test.ts` — **the**
pin — at ZERO, and ranked nine innocent files above it. **A heuristic that ranks
the known positive last is not a weak signal, it is a wrong one.**

## ⛔⛔ SWEEP TWENTY-FOUR: A DRIFT PIN MANUFACTURED A 100% SCORE OVER NINE GAPS

`src/common/`'s three drift-pinned files — `fileDialogRequest.ts`,
`fileDialogAccept.ts`, `fileDialogModel.ts`. **Measured BOTH ways, and the pair of
numbers is the finding:**

| run | result | kill rate |
|---|---|---|
| pin **in** | **0 survivors of 35** | **100%** |
| pin **excluded** | **9 survivors of 34** (1 gate-refused) | **74%** |

▶▶ **`chooserDrift.test.ts` BYTE-COMPARES these three files against Redline's
copies, so ANY mutation whatever fails it and every mutant "dies".** The 100% says
nothing about behaviour. ⚠⚠ **A PIN IS NOT A TEST OF WHAT THE CODE DOES** — it is a
test of what the code IS, and the two look identical in a kill rate.

⛔⛔ **AND IT ONLY BITES WHEN REDLINE IS A SIBLING CHECKOUT.** The drift tests skip
otherwise, so **the same sweep is honest on one machine and meaningless on
another, and nothing in the output says which.** Redline IS beside us here.

⛔ **`activateAction` HAD NO TEST AT ALL** — an entire export, the chooser's
double-click path, unmeasured behind a perfect score. The file's tests cover
`acceptAction`, `acceptEnabled`, `markClick` and `rowIsLit`; nothing ever
dispatched the fourth. **The pin hid a missing export, not merely a weak
assertion.**
⚠ **Five of the nine were in `formatSize` alone**, every one an off-by-one at a
threshold — 1024 B, exactly 1 MiB, a size past the last unit (which renders
`1.0 undefined`), and exactly 10 kB. **The existing size test used round numbers,
which is why it caught none: `<` and `<=` agree everywhere except at the boundary.**

✅ **All nine are closed, every control proven** — and the controls ran against each
module's OWN test file, so the pin was never in them. ⛔ The three SOURCE files are
byte-unchanged and the drift pin still passes: **a fix to them must be ported to
Redline by hand**, so tests were added and no source touched.

✅ **`EXCLUDE=<regex>` now drops matching test files from the sweep's runner**,
proven in all four directions before use. ⛔⛔ It has the shape that has burned this
tool twice — a pattern matching NOTHING leaves the pin in and inflates the rate, a
pattern matching EVERYTHING leaves no tests and reports every mutant a survivor,
**and both look like ordinary results**. It refuses in either case and prints what
it dropped.

```bash
CAP=200 EXCLUDE=chooserDrift nice -n 19 node tools/mutation-sweep.mjs <files>
```

✅ **`tools/mutation-control.mjs` — the kill control, promoted out of a scratchpad.**
It re-applies a recorded mutant and watches the named test fail; **it aims BY LINE
and warns when the anchor is not unique**, which is what repeatedly caught the
four-site idiom. ⚠ It runs ONE test file, which is what lets a control mean
anything against a pinned file.

```bash
node tools/mutation-control.mjs <source.ts> <target.test.ts> <cases.json>
```

## ✅✅ THE FLAKY TEST IS NAMED AND FIXED — `ui/composerFocus.test.ts`

**Found by reproducing the CONDITION rather than repeating the run.** Five idle
repeats were green; **1 pass in 40 failed under CPU load.** The verify runs the
suite back-to-back for hours at `nice -n 19`, so load — not repetition — is what
reproduces it.

▶▶ **THE MECHANISM IS A RACE BETWEEN TWO WAITS OF DIFFERENT SHAPE.**
`focusComposer` chains **twelve sequential `setTimeout`s** — each scheduled only
once the previous has fired — while the test waited with **ONE** `setTimeout` of
eighteen intervals. **Every unit of scheduling delay is paid twelve times by the
chain and once by the sleep**, so a margin of six intervals is really half an
interval per step. ⚠⚠ **A fixed-duration sleep is not a margin; it is a race
whenever the thing you are waiting for is a CHAIN.**

✅ **Fixed by waiting on the CONDITION**, and the give-up test got stronger doing
it: reaching the last try proves bounded-from-below, but **only a QUIET PERIOD
afterwards proves bounded-from-above.** The old sleep conflated the two and
asserted neither reliably.
✅ **Control: 0 failures in 60 passes under the same load**, against 1 in 40
before. ⚠ Be honest about what that proves — at the observed rate, 60 clean passes
still leaves roughly a 1-in-5 chance of seeing zero by luck. **The load-bearing
argument is MECHANISTIC**: the race is gone by construction, and the margin went
from ~1.06× to ~10–25×.

⚠ **Only ONE test in the suite had this shape** — checked, not assumed.
`mcpBridge.test.ts` REPLACES `setTimeout` with a fake that records callbacks, which
is the stronger pattern and has no wall-clock dependence at all;
`outputDefaultPersist.test.ts` yields one macrotask with `setTimeout(r, 0)`, which
is a tick yield rather than a duration race. ▶▶ **Prefer the injected clock when
the code under test has a seam for it.**

## ✅ `ui/uiScale.ts:107` IS `refused`, RE-DERIVED RATHER THAN INHERITED

The last hygiene item. It was filed `gone` **while its text was present**, which is
why the record held 16 `gone` rows and only 15 unlocatable ones. **Measured by
re-applying it**: the bare runner does not kill it, and the first gate, `tsc`,
refuses it. ⚠ That matches what the sweep tool's own header predicts — `value` is
`unknown`, so flipping `===` swaps which ternary branch yields a `number` and
`n <= 0` below stops compiling — **but the prediction was checked, not trusted.**
✅ **The record is now internally consistent**: 15 `gone` = 15 unlocatable, none
present, and exactly those 15 lack `occ`.

## ⛔⛔ A FLAKY TEST READS AS A KILL — ONE FALSE KILL PER FULL PASS, BOTH PASSES

**The full `--verify` of 2026-09-03 re-ran all 517 rows. No kill regressed, no
`equivalent` died, and the header came back identical.** ✅✅ **And the four-site
idiom survived the write-back with four distinct lines, four `occ` values and four
distinct notes** — the exact thing the PREVIOUS full pass destroyed. **The
identity-keyed merge is confirmed on the real record, not just on a synthetic
one.**

⛔⛔ **BUT TWO ROWS SWAPPED STATUS, AND ONE OF THEM WAS A LIE.**
`keys/defaults.ts:148` went `refused` → `closed`; `:125` went `closed` →
`refused`. Re-applying BOTH mutants twice afterwards showed **the bare runner kills
NEITHER**, stably. So `:125`'s new `refused` is right — and **`:148`'s `closed` was
a FALSE KILL**, now corrected by hand.

▶▶ **`trial` reports "killed" whenever the runner exits non-zero, and cannot tell a
mutant that was CAUGHT from an unrelated test that happened to flake on that
pass.** ⚠⚠ **And the kill is the OPTIMISTIC direction**: a flake silently turns a
gap into recorded coverage. ⚠ Symmetric evidence that this is real and not a
one-off: `:125` was itself a false kill left by the PREVIOUS full pass, which this
one corrected. **One false kill in 517 rows, twice running.**

✅ **The tool now re-runs a kill ONCE before believing it — but only when the kill
is an IMPROVEMENT on the recorded status.** Confirming all 400+ legitimately-closed
rows would double the pass and buy nothing; confirming only the handful that CHANGE
catches exactly this class for about two extra runs a pass. ⚠ A row that fails to
confirm is treated as SURVIVING, which is the conservative reading.
⛔ **The flaky test itself was NOT identified.** Five clean runs of the bare runner
were all green, which is consistent with a ~1-in-500 rate. **Do not assume it is
gone.**

⚠ **Five other refused → closed rows were checked the same way and are GENUINE
kills** — `render/grid/group.ts`'s date-summary guards, each with a named failing
test. **Suspicion is not evidence; re-applying the mutant is.**

⚠ Also fixed: seven rows carried a **`refusedBy` they had outgrown**, because the
merge's spread carries every field forward — the same spread that exists to
preserve `note`, costing in the opposite direction. `refusedBy` is now dropped
whenever the row is not `refused`, and the six stale ones are cleared.

## ⛔⛔ `--verify` DAMAGED THE RECORD IT VERIFIED — FIXED, AND THE RECORD REPAIRED

**The merge at the end of `--verify` was keyed `rel|from|to`. It carries no
SITE.** The generator emits one mutant per occurrence, so a line the file holds
four times produces four rows — but four rows with identical text hash to ONE
entry, `new Map` keeps the LAST, and `rows.map` then writes that one's `line`
onto all four.

⛔ **`sheet.rows.find((x) => x.id === rowId)` is in `actions.ts` at FOUR sites, in
four different actions**, and after the 2026-09-03 pass all four rows read
`:4817`:

| true site | action | read as |
|---|---|---|
| 3818 | `permission.list` | `:4817` |
| 3948 | `permission.listViews` | `:4817` |
| 4029 | `permission.updateView` | `:4817` |
| 4817 | `permission.shareView` | `:4817` |

▶▶ **THE PASS ITSELF WAS SOUND — THE WRITE-BACK IS WHAT LOST THEM.** Every row
still held its own line when it ran, so all four sites really were re-tested and
*"no kill regressed"* was true. ⚠⚠ **The damage is LATENT and bites the NEXT
pass**: with every row now reading `:4817`, the nearest-wins tie-break sends all
four there, that one site is re-tested four times, and the other three are never
touched again. **A verify narrowed to a quarter of its sites prints exactly what
a clean one prints** — this file's own *"a filter that refuses everything looks
exactly like a clean tree"*, one layer in.

⛔⛔ **AND IT DESTROYED AN ARGUMENT, WHICH IS THE THING THE RECORD IS FOR.** The
two `closed` rows for `columns.find((c) => c.name.toLowerCase() === needle)` had
DISTINCT notes — `:2289` closed by `viewOutlineActions.test.ts`, `:3169` by
`barLabelAndHeaderStyle.test.ts`. After the collapse **both carried the second
note**; the first attribution was gone. The tool's own docblock says *"nobody can
re-derive why a mutant cannot be killed"* — the row-by-row fix that promised held,
and the collapse walked straight round it.

✅ **FIXED.** The merge is keyed by IDENTITY — every resolved row carries `of`, a
back-pointer to the record row it came from, so there is nothing to look up and
nothing that can collide. Every row now also carries **`occ`**, its ordinal among
the identical code lines in the file, and `pickSite` prefers it over the
nearest-line guess. ⚠ `occ` is an ORDINAL, not a line number, so it survives the
file moving — which is the property the header's *"never by its number"* rule
exists to protect.

✅ **THE RECORD IS REPAIRED** — the six rows restored from
`git show 8537c8c:MUTATION_SURVIVORS.json`, which still held the true lines and
the lost note, and **502 of 517 rows stamped with `occ`** (the other 15 are `gone`
and unlocatable). ⚠ The repair asserted NEUTRALITY: every unrepaired row must
still resolve to the same site it did before, and none moved. **All 502 now
resolve by `occ`; none by the fallback; none mis-aimed.**

```bash
node tools/merge-key-control.mjs   # seconds, runs no trials
```

⚠⚠ **The control is DIFFERENTIAL and that is the only reason it means anything.**
It keeps the OLD text-only merge as a named reference and asserts, in one run,
that the old key COLLAPSES three sites onto one and the shipped key keeps three —
plus known negatives that both must pass (rows the pass never resolved come back
untouched, notes intact). **Proven red by sabotage**: reverting the merge to the
text key turns exactly two assertions red and leaves every negative green.
⛔ Run it if you touch the merge, and **before any `--verify --stamp`.**

✅✅ **THE FIXED `--verify` HAS ALSO BEEN RUN END-TO-END** on a 7-row synthetic
record, and **the tree came back clean**. `occ` resolved where present, legacy
rows fell back to nearest and were STAMPED, and **a row whose line was
deliberately rotted to `:4820` with `occ=0` landed on `:3818` rather than the
`:4817` nearest-wins would have picked.** ⛔ It also showed that a CONTENT key
would still have been wrong — two rows resolved to the same site with identical
`rel|from|to|occ`, and stayed two rows only because the merge matches by identity.
**A dead `rowKey` helper encoding that wrong key has been deleted.**

▶▶ **THE TRANSFERABLE SHAPE: THE PROSE WAS RIGHT AND THE DATA ROTTED UNDER IT.**
The queue below — *17 rows in five actions* — was priced off the good record and
stayed correct; the record underneath it silently stopped agreeing. This
repository's usual failure is the reverse, which is why nothing caught it. ⚠ The
repaired record agrees with that pricing again, exactly: **47 rows in 29 actions,
17 in the five, 30 in the other 24.**

⚠ **Two smaller things found in passing:** `writeRecord`'s summary line named six
of the seven statuses by hand and omitted `unreachable`, so it printed `516`
beside `517 rows` — three lines below the `throw` that exists to stop a tally
disagreeing with its list; it now prints from the tally itself. And
**`src/ui/uiScale.ts:107` is filed `gone` but its text is present again** — it is
the `typeof value === "number"` line the sweep's own header cites as the
counter-example the gate filter was built for, so it is very likely `refused`,
not `gone`. **Not reclassified without running it** — a classification is a
judgement, and this session did not measure it.

## ✅✅ THE DOCUMENTS HAVE A CHECKER NOW — `tools/doc-audit.mjs`

```bash
node tools/doc-audit.mjs      # seconds, read-only
```

It reads only the regions that CLAIM TO BE TRUE NOW — above this file's boundary,
`HANDOFF.md`'s newest entry, `MUTATION_SURVIVORS.md`'s intro, and the whole of
`NEXT_SESSION_PROMPT.md`, which has no boundary by design — and checks every path
they name and every record count they quote against the JSON header.

⚠⚠ **ITS FIRST VERSION REPORTED 33 FINDINGS AND MOST WERE NONSENSE.** It flagged
every dated entry in a newest-first archive as drift, because it did not know the
documents HAVE boundaries. **Its control passed throughout** — the control tested
path existence while the SEMANTICS were wrong. ▶▶ **A control that does not test
the thing that can be wrong is decoration.**
⚠ It is a LEAD GENERATOR, not an oracle. Read its hits: a line quoting a past
figure in order to correct it is the record doing its job, and "17 rows in five
actions" is a survivor subset, not the record's total.

⛔ **It found drift that predated the session**: `NEXT_SESSION.md` claimed, above
its boundary and in the present tense, *"IT IS AGAIN AT ONE OPEN — 1 open · 29
equivalent · 163 closed · 193 recorded"*. **The record passed 500 rows without
that sentence changing.** Both it and `NEXT_SESSION_PROMPT.md` now say **read the
JSON header** instead of repeating a count. **A number copied into prose is a
number that will be wrong.**

## ▶▶ THE QUEUE'S TWO UNRUN BLOCKS — set `CAP`, and read the banner

```bash
CAP=200 SLICE=1/4 nice -n 19 node tools/mutation-sweep.mjs $(find src/render -name '*.ts' -not -name '*.test.ts' | sort | tr '\n' ' ')
CAP=200 SLICE=3/4 nice -n 19 node tools/mutation-sweep.mjs src/conductor/actions.ts
```

⛔⛔ **`CAP` DEFAULTS TO 45 AND SAMPLES WITH A STRIDE.** Sweep twenty ran 45 of
`render/`'s 218 because I did not set it, and reported a rate for the sample as
though it were the directory. **Every queue command sets `CAP=200`. Copy it.**

⚠⚠ **AND ON 2026-09-18 IT HAPPENED AGAIN, WITH THIS PARAGRAPH ALREADY WRITTEN,
ABOVE THE BOUNDARY, IN THE FILE THE SESSION OPENS WITH.** A sweep of
`tools/mutation-sweep.mjs` (107 sites) printed *"24 SURVIVORS of 45"* and was one
step from being filed as that file's result. ▶ **A warning that has to be
remembered at the moment of reading a number is not a control.** So the banner
now carries its own coverage — *"A SAMPLE, NOT THIS FILE'S SCORE: 45 of 103
mutants (44%), 58 NOT RUN, raise CAP to 103"* — and a complete sweep says *"every
mutant ran"* as a positive claim. ⛔ **Output from before 2026-09-18 has the old
bare banner, so a `=== N SURVIVORS of M ===` in an old log or an old note proves
nothing about M.**
✅✅ **`verified` READS 2026-09-02 AND IT IS EARNED** — the first full `--verify`
since 2026-09-01 re-ran EVERY row, closed ones included, so a kill that regressed
would have shown. **None did.** ⛔ Do not advance that stamp again without another
full pass; it names when the mutants were last RUN, not when the file was edited.
⚠ `git ls-remote origin main` is the only answer to "is it pushed" — **run it**.
⚠ The paragraphs that stood here said **2857**, **2871**, **3012**, **3095** and
**3123**, each true on its day and none true now. **Run it.**

## ▶▶ THE SETTINGS QUEUE IS EMPTY — and the last row taught the transferable thing

⚠⚠ **ALL THREE OF LUKE'S §18.2.1 RULINGS ARE BUILT.** `Grid ▸ Dates and units`,
then `Scheduling ▸ Defaults` and `▸ Progress` at WORKSPACE scope (with `spec.md`
§4.6, §4.7 and §18.2.1's scope column amended), then **all four REFUSALS** with
the **Output and Advanced groups created**. Settings **20 → 35**, planned
sections **12 → 5**.

⛔⛔ **A SETTING PERSISTED CORRECTLY, SURVIVED A RELAUNCH, AND DID NOTHING.**
`layout.detailPane` chooses where the Detail pane docks. The control worked, the
value reached `settings.json`, **and the pane came back below every time** —
`App.onReady` builds the dock the moment dockview mounts and
`settingsStore.hydrate()` is an async IPC read that lands after it, so the
startup layout was decided against `DEFAULT_SETTINGS` on every launch.
⚠⚠ **THE SUITE WAS GREEN AND COULD NOT HAVE BEEN OTHERWISE: every test here sets
the store and reads it back, so none of them has an ORDER.** This file's own
*"a green suite says nothing about a menu, a legend or a cell"*, met one layer
in — **it says nothing about WHEN**. ✅ Fixed with `settingsStore.hydrated`.
▶▶ **THE RULE THAT COMES OUT OF IT:** a consumer that RE-READS a setting on every
use needs nothing; one that reads it **ONCE and builds something** must wait.
**Found by driving on `:96`.**

⚠⚠ **AND EVERY ONE OF THE SIX SECTIONS WAS BLOCKED BY A SENTENCE TRUE ABOUT
SOMETHING ELSE.** *"Layout is saved as a workspace profile"* — true, and §18.2.1
asks for the default the shell STARTS from. *"The status bar always shows the
same things"* — a description of the gap, not a reason for it. *"Page size and
resolution belong to a template"* — page size does, and the raster scale was a
literal `2` in `OutputPreview.tsx`. **A refusal built from a true sentence about
the NEIGHBOURING feature is indistinguishable from one that answers the clause,
and this list carried four of them for months.**

⛔ **Three subjects §18.2.1 names are TRACKED, not built** —
`progress-data-date-cadence`, `interface-layout-panel-visibility`,
`output-default-page-size` — each with a live `closes()` predicate. ⛔ **And one
is UNBUILDABLE: §18.2.1's Output ▸ Export cites "what a quick export produces
(§12.11)" and §12.11 defines no quick export.** Raised in `spec.md`; a ruling.

⛔⛔ **THE `Advanced` GROUP IS EMPTY AND KNOWINGLY CONTRADICTS §18.2.1's
"it does not license an empty tab".** Luke ruled it with that conflict stated.
**The clause is NOT amended** — the disagreement is temporary, and amending it
would license the defect generally to settle one case.

▶▶ **THE QUEUE IS A NEW SWEEP — `conductor/` OR the rest of `model/`.** Sweeps
twelve to FIFTEEN are done (`model/`'s data layer, `ui/`, `state/`, `sync/`), so
what is left unmutated is `conductor/` and the rest of `model/`. ⚠⚠ **Rates have
run 9% to 92% — do not predict one.**

## ⛔⛔ A REAL DEFECT SHIPPED IN §12, FOUND BY CHASING A SURVIVOR — NOW FIXED

**§12's paginator and its renderer disagreed about how tall the body is, and rows
fell down the gap onto NO PAGE AT ALL.** `layoutPages` packed rows into
`contentHeight - headerHeightPx`; `plotPage` clipped at
`contentHeight - header - legend - footer`. The paginator assigned each page more
rows than the renderer would draw, the renderer rightly refused to draw into the
legend band, and the next band began after them.

⚠⚠ **`footerHeight` is never zero**, so this reached every template long enough to
paginate. Measured: 33 rows lost one, 35 lost three, **37 rows across three pages
still lost three.** No gap, no error, nothing on the page to say so.
✅ Fixed — `legendHeightPx`/`footerHeightPx` are REQUIRED on `LayoutInput` and
subtracted from the body. **No existing golden-output test changed.** Guarded by
`output/plotBodyBoundary.test.ts`, both controls proven red.

▶▶ **THE SURVIVOR WAS A SIGNPOST, NOT THE DESTINATION.** Chasing one open row into
its geometry found a live defect two layers away that no mutant described.
⚠ **The mutation record measures whether the SUITE notices a change; it cannot
tell you the code was wrong before anybody changed it.**

## ⛔⛔ THREE ROWS SAID THEY WERE UNREACHABLE AND ALL THREE WERE WRONG

Each carried a written note explaining why no test could reach it. **Every one
named the wrong obstacle**, and in each case the real one was smaller:

- **`plot.ts`** — *"neither is settable from a template"*. Not DIRECTLY, but
  `page.margin`, `page.dpi` and `type.cell` move the body height and the row pitch
  **independently**; a sweep of 324 configurations found five that land the
  division exactly.
- **`outputStore.ts`** — *"needs a spy on `configSave`"*. It needs none: with no
  Tauri, `configSave` writes to `localStorage`. The real obstacle was that **Node
  has no `localStorage`**, so the write threw and the `catch` swallowed it.
- **`profilesStore.ts`** — *"only reachable with the dock bridge running"*. **The
  opposite**: headless, `captureDock()` returns null, so the argument is the ONLY
  thing consulted. What hid the mutant was the FIXTURE — two profiles both
  carrying the shipped default dock, so the right lookup and the wrong one
  returned different objects with identical contents.

▶▶ **"UNREACHABLE" WAS THREE TIMES A STATEMENT ABOUT THE FIXTURE, DRESSED AS ONE
ABOUT THE CODE.** *Suspect the fixture* applies to the notes explaining why
something cannot be tested, not only to tests that pass too easily. **A written
argument for unreachability is still a claim — re-derive it, do not inherit it.**

## ▶▶ THE QUEUE: `actions.ts` SLICES 3 AND 4, THEN THE 7 SHADOW ROWS

⚠⚠ **SLICES 1 AND 2 ARE DONE AND CLASSIFIED; MUTANTS 120..239 ARE NOT.** Slice 1
returned 53%, slice 2 returned 52% — two independent halves agreeing, which makes
~52% the most reliable rate estimate in this record. **Expect ~30 survivors per
slice.**

```bash
CAP=200 SLICE=3/4 nice -n 19 node tools/mutation-sweep.mjs src/conductor/actions.ts
```

⛔⛔ **DO NOT WRITE A SLICE BOUNDARY DOWN.** This section once said 249 mutants
partitioned `1..62 / 63..124 / …`; the tool printed `SLICE 2/4 — mutants 60..119
of 239`, because the file shrank under it. **`SLICE=i/n` recomputes the partition
every run and prints its absolute bounds — read them off the banner.**
⛔ Run it `nice -n 19`. ~15 min for a 60-mutant slice at 3149 tests, plus the gate
pass on each survivor.
⚠⚠ **A sweep OWNS THE TREE.** Read source with `git show HEAD:<path>` while one
runs, and **never add or edit a test file mid-sweep** — later mutants would be
measured against a different suite than earlier ones.

## ✅✅ SLICE 2 IS 31 OF 31, AND §3.8's SHADOW REPORTING NOW HAS A FIXTURE

The last 7 were **§3.8 shadow reporting** — "which property is dead, and which
rule won it", the answer to *"why is this row amber"*, and **the whole feature was
unmeasured**. `conductor/rulesShadowReporting.test.ts` holds the fixture; reuse it
rather than building another.

⛔⛔ **THE COUNT ALONE WOULD NOT HAVE KILLED IT.** `fullyShadowed` filters on
`props > 0 && shadowedCount === props`; inverting the second half counts the rules
that are **NOT** shadowed, and on the obvious fixture — one shadowed, one not —
**both readings return 1.** ▶▶ The fixture therefore carries **two shadowed, one
unshadowed, and one painting NOTHING**, making the readings 2, 1, 4 and 3.
⚠ **A count that agrees under the mutant is the commonest way one of these guards
proves nothing.** Vary the fixture until every reading is distinct.

## ⛔⛔ THE DUPLICATED IDIOM IS THIS FILE'S MOST EXPENSIVE SHAPE — FOUR MORE FOUND

| idiom | sites | covered before |
|---|---|---|
| `...(f === undefined ? {} : { f })` | 2 | one |
| `find(x => x.id === ref) ?? find(x => x.name === ref)` | **6** | some halves |
| `durationChanged: before === after ? null : …` | 2 | **only `assign`** |
| the `deleted:` tombstone flag | 2 | neither |

⚠⚠ **EVERY ONE WAS FOUND BY A CONTROL REFUSING A NON-UNIQUE ANCHOR — none by
reading the file.** And `durationChanged` is the one to remember: the sweep
recorded the `unassign` copy, **and the test written for it asserted on `assign`**.
**A test aimed at the wrong copy of a duplicated idiom passes, proves nothing, and
reads as coverage.** Assert your anchor is UNIQUE, and scope it when it is not.

⚠ **A lookup twin is NOT symmetric.** Looking up BY ID short-circuits on the first
`find` and can never reach the name lookup, so it can never see that half
inverted. **Only a lookup BY NAME exercises both** — dispatch both anyway, because
by-id is the only thing pinning the id half to the id.
⚠ **Give the fixture TWO of whatever is looked up.** With one rule,
`find(r => r.id !== ref)` returns undefined, falls through to the name lookup and
gets the right answer anyway — a one-object fixture passes under the mutant.

## ✅ SLICE 1'S FOUR CLUSTERS ARE CLOSED — 19 killed, 1 equivalent, 5 open

**All four named clusters are done, each with its control proven** — the mutant
re-applied and the new test watched failing. 22 controls, 22 red. Suite 3095 → 3123.
New files: `rowMoveAction.test.ts`, `scheduleReadAction.test.ts`,
`actionWindowPair.test.ts`; `resourceActions.test.ts` extended.

▶▶ **THREE OF THE FOUR WERE THE SAME SHAPE — A TWIN WITH ONE HALF COVERED:**
- **`row.move`** — the STORE's `moveRowTo` has had ordering tests since §3.3, and
  every one calls it with a `RowMoveTarget` **already built**. Nothing exercised
  the ACTION that builds that target from three optional params. Both handler
  mutants collapse it to `{ endOf: null }` — **the row silently lands at the end
  of the sheet.**
- **The five optional-field spreads** — `...(f === undefined ? {} : { f })`
  inverted SWAPS the cases, so it is visible **only** on a call that NAMES the
  field with a value **the schema would never supply**. The old tests passed
  `units: 50` (killing that one) and otherwise named no field at all, which
  exercises only the branch where mutant and original agree.
- **`windowFrom && windowTo`** — with both dates given, or neither, `&&` and `||`
  agree. **Only a HALF-GIVEN window can see it**, and under `||` the window
  becomes `{ from, to: undefined }`, so every row falls outside a window nobody
  asked for. Wrong in the quiet direction.

⛔ **THE 5 STILL OPEN, and `:1286`/`:1287` is the likeliest next kill** — the
deadline write, `date === "" ? null : date` inverted twice, where **setting a
deadline clears it and clearing sets `""`**. Then `:1400` (`role !== "summary"`)
and `:1443` (`p.problem !== null`), both of which need a fixture carrying BOTH
kinds of row — on a fixture of one kind they are invisible.
⚠ `:153`'s `import.meta.hot` guard **needs HMR re-execution to observe at all**;
it is closer to the `unmounted` rows than to a missing test. Classify it.

⚠ **A survivor is a fact needing classification, never a defect list** — the two
honest outcomes are a kill with the control proven, or a written argument for
equivalence. Do not "fix" a row.

## ✅✅ THE SWEEP'S THIRD FALSE-POSITIVE CLASS IS CLOSED — and the fix needed a control

⛔⛔ **THE SWEEP RUNS THE TEST RUNNER ALONE, NOT `npm test`.** The four `--check`
gates and `tsc` do not run per mutant — deliberately, because paying for them
178× is the difference between a sweep you run and one you do not. It re-checked
each *survivor* through `tsc` to catch the mutants `npm test` would refuse.
⛔ **That was still too narrow.** `actions.ts:2730`'s mutation is inside a
**`description:` string**; it compiles, the runner is green, and **`npm test` is
RED**, because descriptions render into `COMMAND_REGISTER.html` which
`command-register --check` **byte-compares**. It was reported as a survivor and
was not one.

✅ **The re-check now runs EVERY gate `npm test` puts in front of the runner,
parsed out of `package.json`** rather than hardcoded — so a fifth gate is picked
up without anyone remembering the file exists. **That is how the class escaped
twice before: the check named a fixed thing while the script grew.**
✅ It also closed a quieter drift: the re-check ran `tsc -p tsconfig.json` while
`npm test` runs `tsconfig.test.json`, and the tool's own docblock had said
`tsconfig.test.json` all along. **The corrected re-run of slice 2 caught two**
false survivors, one by each gate.

⛔⛔ **AND THE FIX WAS WRONG FOR AN HOUR, IN THE WORST DIRECTION.** `npm` puts
`node_modules/.bin` on `PATH` before running a script, so `tsc` resolves there and
**nowhere else**; run from a bare shell it is `command not found`, exits non-zero,
and **reads as every survivor refused.** ⚠⚠ **A filter that refuses everything
reports zero survivors and looks exactly like a clean tree.**
▶▶ **It was caught by the KNOWN NEGATIVE and by nothing else** — the known
positive passed happily throughout. **A filter is only trustworthy when something
is asserted to get THROUGH it.**

```bash
node tools/gate-filter-control.mjs   # both directions, ~1 min. Run it if you touch the filter.
```

⚠⚠ **THE GATE CHECK IS SHARED BY `sweep()` AND `--verify`, AND IT HAD TO BE.**
The first version lived inline in `sweep()` only — so `--verify`, which re-runs
every row in the record, would have **quietly re-admitted the very false survivors
the check exists to remove**, one full pass after they were removed. `--verify`
now gates every row that survives the runner and DROPS the refused ones, because a
row `npm test` already catches is not a survivor. ⚠ Only survivors are gated; a
killed mutant is killed, and paying for the gates on it would buy nothing.
⚠ **Budget for it**: a full `--verify` is one runner pass per row (354 × ~14s ≈ 85
min) plus the gates on whatever survives (~77 × ~20s ≈ 25 min).

⛔ **Never run that control while a sweep is live** — it mutates `actions.ts`, the
same file a `conductor/` sweep is mutating, and the two would overwrite each
other's restores.

⚠ **One mutant changed sides between two runs of the same slice.** `:2969` was
killed in the first and survived the corrected one, with **only test FILES added
between them** — so its first kill was incidental to leftover global-store state,
not to an assertion. **An incidental kill is not a kill**, and it was only visible
because the slice was run twice.

## ⛔⛔ EVERY RECORDED LINE NUMBER FOR `actions.ts` HAD ROTTED — ALL 18 AT ONCE

The control harness written this session matched mutants **by the line numbers in
the record** and reported **18 of 18 as "LINE TEXT MISMATCH"**. Not one was right.
**The guard that compares the line's TEXT before mutating is the only reason that
was a clean refusal** rather than eighteen mutations applied to eighteen wrong
lines, with a confident report written from whatever came out.
▶▶ **Match by TEXT. Assert the anchor is UNIQUE before using it** — that second
rule is what found the spread idiom is **duplicated** in `resource.update`, by
refusing an ambiguous anchor rather than by anyone reading the file.
⚠⚠ **This is the fourth instrument in three sessions caught by its own control and
none by review.** `pin FILES and COUNTS, never lines` is in the non-negotiables
for this reason, and it now has a measurement behind it.

⚠ **60 mutants ran, 32 survived the suite, 31 were reported.** The tool's `tsc`
re-check discarded one type-non-preserving mutant, exactly as its header says.
Both numbers are right and they measure different things — quote **31**.

## ✅✅ THE CHEAP INSTRUMENT IS NOW A COMMITTED TOOL — run it before any sweep

```bash
node tools/symbol-reach.mjs            # or: node tools/symbol-reach.mjs src/conductor
```

⚠⚠ **It REFUSES to report if any of its ELEVEN controls fails**, because a scan that
has quietly stopped resolving looks exactly like a clean tree. Control 1 is its own
original false positive: `httpOriginFrom` is reached only through a re-export, and
the first version therefore called `sync/serverAdmin.ts` untested.
⛔ **It is a FILE because the first version lived in `/tmp` and was lost to a crash**
— the failure this repo already records, where a survivor list "existed only in a
dead session's `/tmp` scratchpad".

▶▶ **IT SORTS ITS HITS INTO THREE PILES, AND ONLY ONE IS WORK:**
- ✅ **ACTIONABLE — 28 files, and ZERO whole modules.** All three whole-module hits
  are closed: `model/viewSurfaces.ts` (§18.3's `captureDock`/`applyDock`),
  `render/gantt/progressCalendar.ts` and `state/surface.ts`. **What is left is
  partial hits, most of them sub-schemas composed into tested parents — read one
  before acting on it.**
- **BLOCKED — 76 React files.** Nothing mounts a component, so these are unreachable
  by every instrument here. **That is ONE open decision of Luke's, not 76 missing
  tests.**
- **NOT OURS — 17 vendored files** carrying `VENDORED from … DO NOT EDIT HERE`
  banners. Their tests belong in `amalgative-support`; drift is caught by
  `sync.mjs --check` and `src/licensingVendorDrift.test.ts`.

⚠ **VENDORED is not FORKED.** A forked file (`conductor/mcpBridge.ts`) is ours to
test and was tested on 2026-09-02; a vendored one is not. Both are pinned by control.

## ✅ `conductor/mcpBridge.ts` — THE SOCKET AN AI CLIENT DRIVES THIS PRODUCT THROUGH

Found by that scan: **3 of 3 value exports named by no test**, the only module in
`conductor/` in that state, and its only callers are in unmounted React. It is also
the module that already shipped this exact bug — `App.tsx` records `startMcpBridge`
as *"a switch wired to nothing"*.
⚠⚠ **What arrives on that socket is a request to run a conductor action** — the same
196 the GUI dispatches, from a separate process. ✅ Now guarded: a **guarded action is
REFUSED** because the bridge dispatches with no consent context (passing
`consent: "confirm"` there would hand an external process the irreversible actions a
person is meant to approve); a malformed frame runs nothing, asserted per clause; off
means off.
⛔⛔ **Two break-tests corrected MY OWN work, not the product's.** The first draft
omitted `import { conductor } from "./actions"`, so the registry was empty and the
security test passed because `publish.link` was **unknown** rather than guarded — *a
test that passes because its subject does not exist is the emptiest green there is*.
And my comment claimed `socket.onclose = null` was "the whole of" the off-means-off
guarantee; measured, `currentUrl = null` stops the retry on its own, **either line
alone suffices and only removing BOTH reconnects**. Deliberate redundancy — do not
delete one as dead code because a test still passes without it.

## ✅ THE AUDIT'S THIRD FILE IS DONE — the secrets invariant is guarded

`state/secretsStore.ts` holds the two credentials this product actually has:
**`collab.joinCode`** (a room seat ticket) and **`collab.adminToken`**, which per
`sync/serverAdmin.ts` is **the only authentication there is** on self-hosted.
⚠⚠ **THREE DOCBLOCKS CLAIMED SECRETS NEVER REACH AN EXPORTED TEMPLATE OR A §18.3
PROFILE — `secretsStore.ts`, `engine/settings/schema.ts` and
`model/shareDefaults.ts` — AND NOTHING CHECKED IT.** Settings TRAVEL (§18.2
exports a template, §18.3's profiles are shareable), so a credential reaching
either is a credential in a file people pass around. Zero-mutant file, no test
file: a security property resting entirely on prose.
✅ Now guarded on both travel paths and on the store: no credential-shaped field
in the shipped settings (deep path scan), the real credentials STRIPPED when a
settings file carries them, a profile REFUSING one outright, and `setKey`
merging while `setAll` replaces. **4 break-tests, 4 caught**, and the scanner
carries its own control.
▶▶ **The profile guarantee is STRONGER than the docblocks claimed and is now
pinned.** Settings strip an unknown credential; `WorkspaceSchema` is `.strict()`,
so a profile carrying one **fails to load entirely** rather than loading quietly
without it. Dropping `.strict()` would silently downgrade that.

## ⛔⛔ THE TREE-WIDE BLIND-SPOT AUDIT — 30 OF 273 FILES GENERATE NO MUTANTS

Run 2026-09-02 after `sync/`, by replicating the generator's exact logic and
controlling it against the nine per-file counts the real sweep printed (the
replica reproduces all of them, totalling 56).

**30 of 273 source files generate ZERO mutants.** Most are correctly unmutatable
and need nothing — `generated/notices.ts` (3,266 lines, generated, with its own
`notices:check` gate), pure type files like `engine/schedule/types.ts` (8 type
declarations, no value exports), `ui/icons.tsx` (377 lines of SVG paths).

⛔⛔ **ONE MATTERED, AND IT SITS IN THE DIRECTORY THREE DOCUMENTS CALL FULLY
SWEPT.** `engine/settings/schema.ts` is **49 `.catch()` fallbacks, 15
`.default()`s and 24 numeric bounds** — and its test file was 5 tests against a
28 KB schema, with a grep for any bound value (`1439`, `3650`, `ROW_HEIGHT_M`,
`.min(`, `clamp`) returning **ZERO**.
⚠⚠ **`.catch()` IS SILENT BY DESIGN, WHICH IS WHAT MAKES A WRONG BOUND
DANGEROUS** — an out-of-range value does not raise, it degrades to the default.
**Settings now persist**, so a bound wrong by one rewrites somebody's stored
preference on load and reports nothing. ✅ All 12 bounded settings are now
asserted AT each threshold and one step outside it, plus `.int()`; **13
break-tests, 13 caught**.
⚠ The bounds are IMPORTED from `model/view.ts`, never restated — the first draft
of the table hardcoded `rowHeight`'s max as 80 against a real 64 and failed.
`schema.ts`'s own header warns against restating them; a test that does it is the
same mistake one layer out.

⚠ **`model/sheet.ts` was the same shape and had NO test file at all** — 23
`.default()`s whose whole purpose is that an older `.ammg` still opens. ✅ Now
`src/model/sheet.test.ts`: every field defined from a two-key sheet, §1.2's plain
table, and §7.2/§8.1's three INDEPENDENT toggles with three fixtures rather than
one. **7 break-tests, 7 caught.**

▶▶ **THE AUDIT IS CHEAP AND REPEATABLE — RUN IT BEFORE DECLARING A DIRECTORY
SWEPT.** "Swept" has meant "the sweep ran over it", which is not "it was
measured".

## ✅ SWEEP SIXTEEN — `sync/` RE-RUN AT 77, AND ONE GAP THE OLD GENERATOR HID

All 21 positions the buggy generator could not produce are now measured.
`presence.ts` 18, `serverAdmin.ts` 6 and `diff.ts` 12 came back **0 survivors**;
five files were provably unchanged (identical counts before and after the fix, so
no repeated operator on any line) and sweep fifteen's results stand for them.

⛔⛔ **ONE REAL GAP, AND IT WAS IN A TEST WRITTEN THAT SAME MORNING.**
`client.ts:318` matches on `sheet && row && column`. The compound mutant flipped
both `&&` at once and died against a fixture whose conflicts differ in BOTH row
and column — so the line read as covered when only one of the two positions was.
Split, the second survived: *(sheet AND row) OR column* never reaches its trailing
clause there. ✅ Closed with two conflicts sharing a COLUMN, dismissing the
SECOND. Both positions now die.
▶▶ **A conjunction over N identities needs a fixture per TERM — one that matches
that term and misses the others.** ⚠ Its twin at `:254` had all five mutants
killed, so **a twin is not covered just because its sibling is.**

⚠⚠ **MUTATION SWEEPING IS THE HEAVIEST THING IN THIS REPO AND THE COST IS
`mutants × suite size`.** Each mutant is a full suite run (~15s at 3050 tests), so
`sync/`'s 77 is ~20–30 min of sustained CPU. **The fixed generator makes future
sweeps BIGGER, not smaller.** `conductor/` would be hours. ⛔ Run it `nice -n 19`,
split into file-sized batches, and not alongside a browser-automation session —
three app crashes on 2026-09-02 happened under exactly that combination.

## ⛔⛔ SWEEP FIFTEEN FOUND A FILE THE INSTRUMENT CANNOT SEE — read this first

`sync/` returned **9 survivors of 56 — 16%**, the best rate in this record, and
the transport is genuinely well tested. ✅ **All nine are classified: six killed
with the control proven, three proved equivalent.**

⚠⚠ **BUT `protocol.ts` GENERATED ZERO MUTANTS AND THE COVERAGE LINE DOES NOT LIST
IT AT ALL.** The sweep's operators are comparisons, arithmetic and `&&`; 231 lines
of Zod declarations contain **none of them**. `permissionsApi.ts` and
`commentBridge.ts` are in the same position — both had test files, `protocol.ts`
had none, and it is the WIRE ENVELOPE.
▶▶ **THE RULE: THE SWEEP MEASURES BRANCHING CODE. A FILE WITH NO BRANCHES COMES
BACK "SWEPT" HAVING NEVER BEEN MEASURED.** Third member of the family, after
`ui/`'s unloaded modules and `state/`'s ratio. ⚠ **A rate is per-mutant, so a file
contributing none cannot move it in either direction** — 16% describes the code
the instrument reaches and says nothing about the rest.
⚠⚠ **CHECK THE COVERAGE LINE FOR FILES THAT ARE ABSENT, not just for low
numbers.** ✅ Proved with a control: an independent operator count reads
`transport.ts` as 14, exactly the sweep's own "14 of 14", and `protocol.ts` as 0.

⛔⛔ **AND THE TWO CONSTANTS THAT GATE EVERY CONNECTION WERE ASSERTED ONLY AGAINST
THEMSELVES.** `assert.equal(hello.protocol, PROTOCOL_VERSION)` compares the
constant with itself routed through the transport — it proves the transport
FORWARDS it and says nothing about its VALUE. Both are hand-mirrored from the
servers repo, and `protocol.ts`'s header documents the trap in bold: the server
compares `HANDSHAKE_SCHEMA_VERSION` against the **editor's** markup schema, so
bumping that major **locks every Sequence client out of every server** having
changed nothing Sequence uses. ✅ `src/sync/protocol.drift.test.ts` reads both
from the sibling checkout now. Both were correct; nothing would have said when
they stopped being.

⛔⛔ **AND THE SIBLING LOOKUP COULD NOT REACH THAT REPO UNDER ITS OWN NAME.**
Measured, with `amalgative_build` as the positive control: `amalgative_servers`
(the GitHub name) MISSING, `amalgative_editor_servers` (the name every docblock
here uses) MISSING, **`amalgative_server` FOUND** — `~/Dev/Amalgative Server`,
SINGULAR. `normalise()` folds case, spaces and dashes; it cannot fold *server*
into *servers*. **A gate written against the GitHub name would have skipped
SILENTLY on this machine, and a skipping drift test is GREEN.** ⚠ Read the
suite's `# skipped` count, not only its pass count.

⛔⛔ **THE QUEUE'S "77 OPERATORS" FOR `sync/` WAS RIGHT, THE TOOL WAS WRONG, AND
I FIRST RECORDED THAT BACKWARDS.** The sweep generated **56** and I wrote down
that the 77 was a bad estimate. It was not. `tools/mutation-sweep.mjs` called
`String.replace` with a **`/g`** regex, which replaces EVERY occurrence on the
line — so a line carrying an operator twice produced ONE mutant with BOTH changed,
while the comment beside it said *"the FIRST occurrence only"*. ✅ **Fixed on
2026-09-02 to mutate one occurrence at a time; `sync/` now generates exactly 77.**
⚠⚠ **So 21 positions in `sync/` were never run**, and sweep fifteen's *9 of 56*
describes what the buggy generator produced, not the directory.
⛔ **And 27 of the 290 recorded rows are compound mutants.** A compound SURVIVOR
is still sound — a larger change went unnoticed — but a compound **KILL is weaker
evidence than it reads as**: the test may have caught only one of the two changed
positions and left the other unguarded.
▶▶ **THE LESSON IS NOT "DON'T ESTIMATE" — IT IS THAT A DISAGREEMENT BETWEEN AN
ESTIMATE AND AN INSTRUMENT IS A FINDING, AND THE INSTRUMENT IS NOT AUTOMATICALLY
THE HONEST ONE.** I assumed the tool over the note and was wrong for a whole
session.

⚠ `serverAdmin.ts` was NOT unreached as my first scan claimed — it is reached
through a re-export in `publish.ts:68`. **A scan that does not follow re-exports
will call a tested module untested.**

⚠ **The two `client.ts` survivors were the TWIN and the WRONG-ROW shapes at
once** — one three-identity conjunction written twice, `find` and `findIndex`,
both surviving because every existing conflict fixture used a single cell.
⛔⛔ **AND THE FIRST FIXTURE FOR `resolveAt` DID NOT KILL IT**: it dismissed the
FIRST conflict, which is also the one the `||` mutant wrongly matches, so the
right row was removed by accident. **A fixture that is right by accident proves
nothing — target the SECOND.**

⛔⛔ **TWO NEW THINGS ARE LUKE'S, BOTH FOUND ON 2026-09-01 AND NEITHER STARTABLE
BY A SESSION.** They join rulings A–E further down.
1. **§18.2.1's `Output ▸ Export` cites *"what a quick export produces
   (§12.11)"* and §12.11 defines no quick export**; none exists in the product.
   Found while building that very row — **raised, not invented.** Either §12.11
   grows the clause or the cell loses the phrase.
2. **Whether this suite MOUNTS REACT.** Nothing renders a component today, so
   **16,241 lines of `ui/` and the whole of `render/` are unmeasurable by any
   instrument** — the mutation record's 11 `unmounted` rows are that ONE
   decision, not eleven tests somebody should write. It is a dependency, a
   CI-time and a house-style choice at once.

⛔⛔ **A STATED PREDICTION WAS REFUTED BY SWEEP FOURTEEN, AND IT IS THE MOST
USEFUL THING IN IT.** `state/` has the **highest test-to-source ratio of any
unswept directory (0.93)** and returned **39%, the second-worst rate recorded**.
I predicted the survivors would sit in the three modules no test imports; **37 of
46 are in modules a test DOES import.** ⚠ **A ratio measures how much test code
exists, never what it asserts** — do not aim the next sweep with one.

▶▶ **WHAT IS LEFT, PRICED FROM THE TREE (2026-09-01, ~40s per mutant):**
`sync/` **77 operators, ~50 min, 0 modules unreached** — the transport, where a
defect corrupts what crosses the wire between people and nothing downstream
re-checks it. `conductor/` **268 operators, ~3 h** across the 196 actions an
agent drives; it needs splitting so no coverage line reads ⚠ NOT RUN. The rest
of `model/` **829 operators, ~9 h** — too big for one pass.

▶▶ **AND ONE SENTENCE COVERED HALF OF THEM:** these stores test the pure parsing
helpers and the interesting event paths, and almost never **that a CRUD writer
touched the row it was given**. `update` patching every OTHER row, `remove`
deleting everything EXCEPT its target, `find` returning the wrong one — all
invisible. ⚠ Look for that shape first in `conductor/`.

⛔⛔ **§3.1's CONSENT PROMPT HAD NO TEST, AND BOTH ITS MUTANTS REMOVED THE
GUARD.** `ui/consent.ts` is 43 lines with three callers and nothing importing it
from a test. Inverting `guard === "none"` makes `askConsent` return `undefined`
for every GUARDED action — *"nothing to ask, dispatch as-is"* — so **a guarded
action dispatches with no prompt and no consent**; the other mutant swaps the two
prompt texts, which is **consent obtained for a materially different act**.
⚠ **Found by counting imports before the sweep ran**, not by mutating: a module
nothing tests, on the path between a person and an irreversible action.

⚠⚠ **`ui/` WAS SPLIT BEFORE THE SWEEP, AND THE SPLIT IS THE FINDING.** Only
1,670 of its 17,911 lines can be measured here: **35 of its 38 React files are
imported by NO test**, so a mutant in them is never parsed. **An unloaded module
is not untested logic** — one sweep across the whole directory returns a single
high number that hides both. React-free came out **12 of 109 (11%)**; the React
control **11 of 12 (92%)**.

⚠⚠ **AND THE SWEEP TOOL'S ONE FALSE-POSITIVE CLASS WAS WIDER THAN IT SAID.** It
documented *type declarations* and claimed every operator was type-preserving;
`uiScale.ts`'s `typeof value === "number" ? value : Number(value)` over an
`unknown` is the counter-example in ordinary code. ✅ **Every survivor is now
type-checked before being reported.**

⛔⛔ **AND THE MILESTONE RULE HAD SIX COPIES WHILE THE FUNCTION NAMED AFTER IT HAD
NONE.** `model/duration.isMilestone` was called by nothing, so inverting it left
the whole suite green. ⚠⚠ **Its docblock said so and gave exactly the wrong
advice** — it called itself *"a second copy that only LOOKS authoritative"* and
sent the reader to `schedule.ts` as *"the rule to change"*, while five other
sites wrote the same rule out. ✅ All five call it now, and a source guard fails
if a seventh appears — **it found two more sites on its first run and both were
CORRECT**, testing whether a DRAG moved zero days. **Split by what the expression
MEANS, never by what it looks like.**

⛔⛔ **WIRING UP SOMETHING UNCALLED SURFACED A LATENT DEFECT WITHIN THE HOUR**,
which is what this file already predicted it would. The first draft read
`isMilestone(days ?? 0)` in both interchange exporters; `days` is `null` when the
duration cell cannot be READ, and `null ?? 0` is `0` — **an unreadable duration
would have exported as a milestone diamond on a row with work in it.** The suite
was green on the broken version. **Caught by reading the diff.**

⚠⚠ **NEARLY EVERY OTHER SURVIVOR WAS A BOUNDARY THE TESTS APPROACHED AND NEVER
LANDED ON.** `coerce.test.ts` asserted 0 fails against `min: 1` and 5 passes, and
**never asserted 1** — so `<` and `<=` were the same test suite. And
`parseDate`'s ambiguity test is `day <= 12 && month <= 12` with **nothing ever
testing a 12**: a build reading `3/12/2026` as 12 March rather than 3 December
moves a date nine months and reports it as read correctly. **A range test that
stops either side of the threshold measures the middle of the range, not the
rule.**

⛔⛔ **`schedule()` CRASHED ON ORDINARY DATA IN THREE SEPARATE WAYS, ALL NOW
FIXED, AND IT WAS A CLASS RATHER THAN A BUG.** `windowFor`'s estimate could be
escaped by: a long row with an **SS** successor (349d fine, **350d threw** —
the backward pass slides a predecessor's late start out to its SS successor's and
then adds the predecessor's whole duration on top); an **`actualStart`** more
than the pad before `projectStart` (**425 days threw, 424 fine, and the pad IS
424** — the actuals were the only caller-supplied dates missing from the list the
window is sized from); and a **working week shorter than five days** (the `1.6`
scale hard-coded *"working days are at most 7/5 of calendar days"*, so a one-day
week threw at **108d**).

⛔⛔ **THE GENERATOR SAID HOW BIG IT WAS: 205 WINDOW FAILURES IN 400 RANDOM
PROGRAMMES — 51% — against the engine as it stood that morning**, in three
distinct shapes including one (*"ran before the start"*, 23) that nobody found by
reading. **Zero against the fixed engine on the identical seed.** ✅ Now a
property test in `schedule.test.ts` — fixed-seed LCG, 200 programmes, 0.9s — so
the CLASS is guarded, not the three instances.
⚠⚠ **The first of the three was found by the FIXTURE built to kill a mutation,
not by the mutation**; the other two by reading `windowFor` for the shape rather
than stopping at the instance.

⚠ The paragraph below is the FIRST session's measurement, kept for its own
figures. The new tests close **seventeen mutation survivors** — four in
`pdf.ts` and thirteen across the two interchange exporters — see
`MUTATION_SURVIVORS.md` and `HANDOFF.md`'s `2026-09-01` entry.
⚠ **One source fix went with them**: `io/export/mspXml.ts` counted the "Task
name" column as a dropped custom column on **every** export, because that column
carries no `system` marker. Found by a test's exact count, not by the mutation.

▶▶ **`MUTATION_SURVIVORS.md` IS THE RECORD**, each row carrying file, line and
the exact one-operator change, re-verifiable with
`node tools/mutation-sweep.mjs --verify MUTATION_SURVIVORS.json --stamp <date>`.
⛔⛔ **THIS PARAGRAPH SAID "IT IS AGAIN AT ONE OPEN — 1 open · 29 equivalent · 163
closed · 193 recorded" FOR MONTHS, ABOVE THE BOUNDARY, WHERE IT CLAIMED TO BE TRUE
NOW.** The record passed 400 rows without it changing. **The count is deliberately
not repeated here any more** — it is in the JSON header, counted from the rows, and
that is the only place it cannot drift. ⛔ **DO NOT QUOTE A COUNT WITHOUT RUNNING
IT.**

⚠⚠ **SWEEPS EIGHT AND NINE — `engine/schedule/quality.ts` and
`engine/levelling.ts` — GAVE 33 OF 60, 55%, THE WORST RATE IN THIS RECORD**,
against 44 / 43 / 40 / 51 / 33 / 40 before. All 33 closed, no equivalents, every
control proven to fail. ⛔⛔ **Four of the fourteen DCMA points — 3, 4, 6 and 8 —
are never asserted by ref anywhere in `quality.test.ts`**, and **all six lines of
check 4 survived** because `healthy()` is all-FS so `fsPct` was 100 in every
fixture with links, and 100 satisfies both readings of every comparison.
⛔ **Three published `≥` criteria had never been measured AT the threshold** —
check 4's `≥ 90%`, BEI's `≥ 0.95`, CPLI's `≥ 0.95` — **the same substitution
`pdf.ts:103` made when RENDERING `≥` as `>`, one layer out.**

⛔⛔ **AND THE SWEEP TOOL WAS SILENTLY TRUNCATING.** `CAP` computed
`step = Math.floor(total / CAP)` — **1** whenever the pool is smaller than twice
the cap — so the filter was the identity and `slice(0, CAP)` took a **PREFIX**.
`CAP=60` over two files ran all 51 of the first and **9 of the second's 26**,
printing only *"generated 77 mutants, running 60"*. ✅ Fixed to sample
proportionally across files and evenly within each **and to print what it did not
run**; sweep nine then found **eight** further facts in the seventeen it had
skipped. ⚠⚠ **Read the per-file coverage line it now prints — it exists because
the previous version lied about it.**
⛔⛔ **The "29 unclaimed" that stood in three documents was never measured** — it
was the day's survivors minus the day's kills, and re-running them said 41, of
which **30 of the 71 recorded were already dead**, killed by tests written for
their neighbours. ⛔ **And the list itself existed only in a dead session's `/tmp`
scratchpad** while the prompt said it was in `HANDOFF.md` with file and line;
five of it were.
⛔⛔ **AND THE ONE FILE WITH NO ROUND TRIP BEHIND IT HAD NEVER BEEN SWEPT.** The
interchange EXPORTERS — `io/export/mspXml.ts` and `io/export/xer.ts` — gave **18
survivors of 41, 44%**, the worst rate in the tree, because there is no XER
importer and so every assertion is one somebody thought to write. ✅ **It is now fully classified — 0 OPEN**, thirteen killed and five proven
equivalent, the first sweep in this record carried all the way down.

The paragraph below is the 2026-08-31 measurement, kept because its
`surface`/`register`/`settings` figures have not been re-run since and nothing has
touched a registry. **Re-run them rather than trusting it.**

Re-measured on
**2026-08-31**, on the host: suite **2755 / 0 failed / 0 skipped**; `npm run
build` and `npm run audit` exit 0; and `surface` (**196 actions**), `register`,
`version-sync` and `shared-ui` all report in sync inside `npm test`; `release:doc` **in sync at 13 roster entries**. ⚠ **2643
stood here for most of 08-30 and was overtaken twice** — by the Settings fixes
and then by the schedule-XML export — then **2663 stood here and was overtaken
again** by the export-panel byte-count fix (four) and then by `theme.scale`
(nine).
⚠⚠ **THE SETTINGS PANEL NEVER SAVED ANYTHING UNTIL 2026-08-31.** `settingsLoad`
and `settingsSave` had **zero callers** while the Rust commands sat registered —
so theme, interface scale and every other preference reset on relaunch, and a
firm's WORKSPACE standard persisted while a person's own did not. Fixed and
**driven on `:96` through the real desktop build**: two launches, the file
appearing on the first and the app booting from it on the second.
⚠ Measured rather than inferred: Redline's and Draft's `settings.json` both
exist in `~/.config/`; Sequence's directory held only `license.json`.
⚠⚠ **THREE OF §18.2.1's PLANNED SECTIONS ARE BUILT** — Scheduling ▸ Quality
(the first settings above `user` scope), Grid ▸ Rows and columns, Collaboration
▸ Sharing. **Of the fifteen planned rows, four are REFUSALS that should never be
settings and eight are blocked on features that do not exist**; every one of the
three that were buildable had a `waitingOn` blaming the wrong thing. Settings
14 → 20, checkoff 8 open → 13. `HANDOFF.md` `PART THIRTEEN` and `PART FOURTEEN`.
⚠⚠ **2690 STOOD HERE AND WAS OVERTAKEN THE SAME DAY BY FOUR GUARDS**, each
added because a mutation of the code it protects left the FULL suite green:
the XER link-type map collapsed to `PR_FS` with lag in days (green at 2690), the
whole WBS flattened onto the project root (2691), every predecessor after the
first dropped (2692), and `--chrome-zoom` leaked onto `.app`, which contains the
schedule (2693). **`HANDOFF.md` `PART TWELVE`.**
✅✅ **THE CONTAINER GATES WERE RE-RUN ON 2026-08-31 AND CARRY TODAY'S DATE.**
Through `distrobox enter sequence-build`: `cargo test` **34 passed / 0 failed /
1 ignored**, `npm run notices:check` **in sync at 465 dependencies**, and
`npm run publish:dry` **exit 0 on all three artefacts** — so **ruling A is still
actionable and the tagged build is still publishable.**
⚠ `cargo test` and `notices:check` were **out of scope for today's diff BY
MEASUREMENT** — `git diff 12f5fac..HEAD -- src-tauri` and the same for
`package*.json` are both empty — so this run confirms rather than discovers.
⚠⚠ **The first attempt piped each command through `tail`, so the reported exit
code was TAIL'S and the cargo count was discarded.** That is the trap
`NEXT_SESSION_LOCAL.md` names in those words. Re-run with redirection and real
`$?` values, which is the only reason the 34 above is trustworthy.
⚠⚠ **`cargo test` READS 34, AND EVERY DOCUMENT HERE SAID 29.** Five Rust tests
were added between 2026-08-26 and now and nobody recorded it — **a figure nobody
re-ran drifted for four days**, which is this file's own most repeated failure
appearing in the one place it had not yet been caught.
⛔⛔ **THE CROSS-REPO REGISTRY CHECK EXITS 1, AND WE ARE WHY.** A staleness probe
in `amalgative-support` claimed `src/io/export/mspXml.ts` did not exist; it does
now. **A patch is written, PROVEN against the real repositories, and NOT
applied** — that repo has a live session on a branch. See
`reconciliation/support-scheduleInterchange-partial.md`.
⛔⛔ **`git ls-remote origin main` IS THE ONLY ANSWER TO "IS IT PUSHED", AND
THERE IS DELIBERATELY NO SHA AND NO COUNT HERE.** Work was pushed twice during
2026-08-30 and more was committed after the second push, so any sentence naming
a number was already wrong when it was written.
⚠⚠ **THIS PARAGRAPH ONCE SAID "FOUR COMMITS AHEAD" AND WAS WRONG BEFORE THE
PUSH EVER HAPPENED** — the commit carrying the sentence made it five. **A count
of unpushed commits is a tally beside a list, which this repo has now got wrong
in three separate documents.** The fix is the command, which cannot go stale.

▶▶ **READ `COMMAND_REGISTER.html` BEFORE ASKING WHAT THE PRODUCT CAN DO.** It is
generated from the live registries by `tools/command-register.mjs`, `--check`
runs inside `npm test`, and its open items carry predicates that check
themselves off when a feature ships. It is the fastest accurate answer to
"what exists here", and unlike every prose document in this repo it cannot rot
without the suite saying so.

⚠⚠ **THE SUITE WAS RED AT THE START OF 2026-08-28's LAST SESSION** —
`licensingVendorDrift`, on a **clean tree with no local
change**: the licence hub had moved and only two of the three apps were
re-synced. **A cross-repo gate can go red with nothing of yours changing, so a
green number here is not a reason to skip running it.** ⚠ `publish:dry` still
passing after a full day of commits is the retraction at the top of this file
confirmed by the one measurement that could have refuted it — **the guard
compares artefact mtime against `version.json`'s, never against commits.**
⛔⛔ **THE REGISTRY CHECK EXITS 1 AS OF 2026-08-30, AND WE TURNED IT RED.** It
read `95 verified, exit 0` on 2026-08-29 and 96 after that; it now fails on a
clean tree because a **staleness probe came true** — the entry for
`sequence.scheduleInterchange` claimed `src/io/export/mspXml.ts` did not exist,
and `ee7f765` created it. ✅ **A patch is written, PROVEN against the real
repositories from a copy, and NOT applied**: `amalgative-support` is clean but
on `claude/amalgative-docs-website-amxuvu`, so a session is live in it. See
`reconciliation/support-scheduleInterchange-partial.md`. ⚠ **Running it is still
the right move** — just expect the red, and check the patch has not already
landed before re-deriving it. ⚠ `npm run tauri build` was NOT
re-run — the 2026-08-27 bundles are still on disk and still valid.
⚠⚠ **Do not copy those numbers** — run them. The suite moved 2540 → 2560 during
2026-08-27 alone, **2560 → 2593 → 2598 → 2603 → 2610 across 2026-08-28**,
**2610 → 2619 → 2622 across 2026-08-29, then 2624 → 2630 → 2634 → 2636 → 2639 across 2026-08-30**, and every number here moved on
2026-08-26 before that. ⚠ The last additions are `src/sharedUiIndex.test.ts` —
ruling G's fork-index gate, three tests. ⚠ Before it, `theme/popupStacking.test.ts` — the z-index
ordering guard, which pins the context menu's second door in both directions.
⚠⚠ **RETRACTED 2026-08-28 — THE ARTEFACTS ARE NOT REFUSED AND NO REBUILD IS
OWED.** This said they PREDATE the day's later commits so `publish.mjs` would
refuse them as stale. **`npm run publish:dry` exits 0 on all three, today.** The
guard does not compare against commits at all: **`tools/publish.mjs`'s `cutAt`
guard** compares each artefact's mtime against **`version.json`'s**, the file
`release.mjs`
rewrites at the moment of the cut. Measured — `version.json` 09:26:39.992, all
three artefacts 09:26:52.943, **thirteen seconds NEWER**. They are the tagged
build (`v0.5.0-beta.2` → `03918e0`, and `version.json`'s CONTENT has not changed
since that commit). ⚠⚠ **A guard that does not fire and a guard that is dead read
identically, so this was mutation-proved:** `version.json`'s mtime pushed forward
20 seconds → **exit 1** naming all three; restored to `1787847999.992218064` →
**exit 0**. Content never touched, tree clean throughout. ⚠ **And the advice was
worse than the claim:** rebuilding at HEAD would stamp the binaries with a commit
that is NOT the tag. What is owed is Luke's ruling on `publish:release`, not a
rebuild.

⚠⚠ **THE PRODUCT WAS RENAMED ON 2026-08-26.** `Amalgative Manage` →
**`Amalgative Sequence`**. ⚠⚠ **THIS SENTENCE SAID *"and `Manage` IS NOW A
DIFFERENT, FUTURE PRODUCT"* UNTIL LATE ON 2026-08-28, AND THE SECTION BELOW
RETRACTED IT WHILE THIS COPY STOOD** — the product that was to take the freed
name **is `Amalgative Record`, and it exists.** ⚠ **The retraction was written
into one copy and not its sibling, in the same file, by the session that wrote
the retraction** — this document's own most-repeated failure, committed against
itself within the hour. **Search the CLAIM, not the string.** Repo
`amalgative_sequence`, container `sequence-build`, skill `run-sequence`,
extension **`.amsq`** (`.ammg` still opens), IPC `amsq_read`/`amsq_write`,
bundle id `com.amalgative.sequence`, dev globals `__sq*`.

⚠⚠ **THE FOLDER WAS RENAMED TOO, LATE ON 2026-08-26 — IT IS NOW
`~/Dev/Amalgative Sequence`.** For most of that day it was deliberately left as
`~/Dev/Amalgative Manage`, on the sound reasoning that renaming it breaks every
running session's working directory. ⚠⚠ **WHAT OVERTURNED THAT WAS A NUMBER, NOT
AN ARGUMENT.** The registry's `dir` read `Amalgative Sequence` while the folder
read **`Amalgative Sequance`** — one character — and `site/verify.mjs` answered
**`64 verified, 0 failed, 31 unverifiable`, exit 0**, with every `sequence.*`
claim silently unchecked against a handoff that recorded 94. After the rename it
reads **95 verified, 0 unverifiable**. **A PRODUCT NAME AND A PATH ARE DIFFERENT
THINGS AND THEY RENAME ON DIFFERENT SCHEDULES** — still true, and it bit **four
separate times in one day**: the registry's `repo` vs `dir`,
`build-pages.mjs`'s `APP_DIR` **twice**, and a path inside this very file.
**Every one failed silently, because nothing compiles a path in prose** — and
the typo above is a fifth, which survived precisely because no document ever
named the real folder. ⚠ The move was safe for ONE CHECKED reason:
`sequence-build` mounts `/var/home/lrose`, not the project path, so the
container never saw it. **Check that before ever doing this again.**
⚠ `Amalgative Editor` is now `Amalgative Redline` — folder and product both. ⚠⚠ **DO NOT TRUST ANY SENTENCE
HERE ABOUT WHAT IS PUSHED.** The document before this one claimed everything was
PUSHED while itself sitting unpushed, and **a COUNT of unpushed commits rots the
moment one more is made — this one rotted while being written.**
`git ls-remote origin main` is the only answer, `git status` is not, and it
cannot go stale.

⚠ **Verify all of that before trusting it.** The three commands at the bottom take
seconds and cannot be stale. ⚠⚠ **This file and `HANDOFF.md` both said "2412" for a
whole day while the tree said 2437** — a count in a document is stale the moment the
code it counts changes, and that has now happened **five** times here.

✅ **ALL FOUR RE-RUN AFTER THE RENAME AND ALL FOUR PASS**, through the renamed
container. ⚠⚠ **The `cargo test` figure in this paragraph read 29 from
2026-08-26 until 2026-08-30 and the real number is 34** — corrected in place,
and the drift is written up in `HANDOFF.md`'s `PART FOUR`: **the gate that costs
most to run is the one whose figure survives longest.** As re-measured:
`cargo test` **34 passed / 0 failed / 1 ignored**, `npm run notices:check` **in
sync at 465 dependencies**, `npm run release:doc` **in sync, 13 roster
entries**, and `node tools/release.mjs beta --dry-run` **every check passed** —
it would cut 0.5.0-beta.1 → 0.5.0-beta.2. ⚠ Exit codes were read via
`${PIPESTATUS[0]}`, never `tail`'s.

⚠ **THREE OF THE FOUR NEED THE CONTAINER** — `cargo test`, `notices:check` and
the release dry-run all fail on the host, and `notices:check` fails LOUDLY and
correctly (*"cargo metadata failed … the result is INCOMPLETE and must not be
shipped"*). Only `release:doc` runs on the host. The container is
**`sequence-build`**, which is up; `amdr-build` is a DIFFERENT app's.

⚠ `release.mjs` step [6] reporting the public surface "unchanged" is CORRECT and
not a missed action: it re-runs `npm run surface` and diffs against the committed
`surface.json`, so it means that file is current — the 193rd action is in it. ⚠ The dry-run
SKIPS the suite by design — a suite number never comes from it.

⚠⚠ **The surface census is a gate and it fires.** `npm test` runs
`tools/surface.mjs --check`; registering an action without `npm run surface` fails
the suite before a single test executes. That is the gate working.

## ⚠⚠ THERE IS A FIFTH PRODUCT AND IT TOOK HALF OF PHASE 6 — `Amalgative Record`

⚠⚠ **`~/Dev/Amalgative Record` WAS CREATED ON 2026-08-28 AND NO DOCUMENT HERE
MENTIONED IT UNTIL THIS ONE.** Twenty commits, empty repo → running app, Phase 0
complete and Phase 1 built. It is *"the job record for a small construction
firm — documents, records, processes, commercial state and compliance."*
**The suite is FIVE: Draft, Redline, Sequence, Record, Build.**

⚠⚠ **`Manage` IS NOT A FUTURE PRODUCT, AND THIS FILE'S OWN START PROMPT SAID IT
WAS.** `Record - Product Spec.md` v0.3 settles it: *"Renamed from Manage to
Record. The scheduling product took the name Manage previously; it is now
Sequence."* The product that was going to take the freed name **exists, and
named itself `Record`**. `Manage` is now attached to nothing. ⚠ `plan.md`
§10.6's *"the name freed for a future product is `Manage`"* is TRUE as written —
the name was freed — and **false as it is read**. Both statements were right when
written; the product named itself in between.

⚠⚠ **THE SEAM, IN RECORD'S OWN WORDS — it is the sentence to remember:**

> **Sequence is the only writer of schedule data.** Tasks, durations,
> dependencies, crew assignment, lookahead views. **Record reads the schedule.**

✅ **THE SCOPE SHED IS APPLIED (`75c605d`).** Record wrote and verified
`reconciliation/sequence-spec-shed.patch` and never applied it; it still applied
cleanly. **§10 records and document control, §8.6 change control, §9.1–9.3/§9.5
time capture, §16.1's pin and markups, and §8.4's Budget/Committed/Actual are
Record's now** — `spec.md` keeps every section NUMBER and replaces the body with
a pointer, because Build holds live cross-references into those numbers.

⚠⚠ **§9 IS A SPLIT, NOT A MOVE, and the boundary was found by reading §9.4's
BODY rather than its title.** *Feeding the schedule* is scheduling and stays.
The same shape decided §16.1 and §10.3. **Split by what a section DOES, never by
what it is called.**

⛔ **`spec.md` §8.8 WAS HELD BACK AND IS THE ONE OPEN ITEM IN THE SPLIT.** The
patch moves it; **the patch's own `README.md` says it must not** — *"Untouched —
D7 is unresolved… Do not shed it on a guess"* — and the README is the NEWER file
of the two, so the document describing the patch disagrees with the patch. §8.8
is byte-identical to its pre-split state, `md5`-verified after every later edit.
**Luke's ruling on Record's D7.** See `ROADMAP.md` 6.3a.

⚠⚠ **A CONSEQUENCE NOBODY HAD FILED: §8.6 WAS THE ONE-SHEET CEILING'S ONLY
SAME-PROJECT DRIVER, AND IT HAS LEFT.** D20's near-term case — *"a much smaller
ask, and the one that unblocks soonest"* — now rests on **§12.1 alone**, which is
weaker than the case D20 was parked against. **Re-price D20 before building
against it.** Recorded in `plan.md` §10.5 and `ROADMAP.md`; decided nowhere.

⚠ **FOUR RECONCILIATION PATCHES ARE STILL UNAPPLIED IN RECORD** — two for Build,
one for Draft, plus `sweep.mjs`'s prose remainder. ⚠⚠ **And Record's README
names the expensive one: `amalgative_servers` carries the family's stale names
IN CODE — wire-schema fields, permission-model identifiers, licence feature keys
— which it calls larger than every documentation repo combined and the one that
can break running deployments.** `sweep.mjs` protects those and is right to.
**Each needs a decision, none is a documentation fix.**

⚠ **Hand a patch; never write into another session's checkout.** Record's own
README records that `HANDOFF.md` here changed under it while the patches were
being written.

## ⚠⚠ Read this first — it is most of the value

**One shape was under nearly everything found across 2026-08-20 → 23:**

> **Something is specified in one place and enforced in another, and nobody ever
> compared the two.**

⚠⚠ **The method that worked three separate times: SPLIT BY WHAT IS ACTUALLY THERE,
NEVER COUNT.** *"Seven `model → engine` violations"* became four misfiled modules,
two misfiled constants, and one piece of behaviour that was misfiled too — **no real
inversion at all.** *"Two doors disagree"* became one door that was DATA and one that
was hand-written. **A count tells you how much; only the split tells you what.**

⚠⚠ **EVERY EXCEPTION LIST NEEDS A SHRINKING-DIRECTION HALF, and it is the half that
finds things.** Three guards written on 2026-08-23 each caught something within the
hour, twice catching their own author: `MODEL_REACHES_UP` emptied itself 7 → 0 in
four steps and **named every departure itself**; `LAYER_CYCLES_ALLOWED` named a cycle
I had just closed; the stale-permission guard found a permission I had orphaned
twenty minutes earlier. **A stale exemption is a hole nobody is watching.**

⚠⚠ **THE ANSWER IS USUALLY ALREADY IN THE TREE.** `column.insert` had the right enum
one screen above `column.convertType`'s wrong one. `keys/defaults.ts` had already
ruled *"NINE, not five"* while the menu offered five. **When a rule looks wrong, look
for the surface that already says it right** — it settles the question without a
ruling.

## ⚠⚠ Your own tooling will lie to you — six ways it did

| | |
|---|---|
| ⚠⚠ **A `.replace()` with NO assertion silently does nothing** | Three times in one day: a stale tally for two commits, a break-test that no-opped so an emptied guard **read as dead**, and half-written documents. **Assert that your edit applied** — the run reports success either way |
| ⚠⚠ **Assert EVERY anchor across EVERY file, THEN write** | Asserting inside the write loop writes the first file and dies on the second. That half-wrote these two documents twice |
| ⚠⚠ **A sweep must re-find a KNOWN POSITIVE first** | One missed its own and reported 19 plausible candidates — a non-greedy regex cannot span nested parens. ⚠ **The control is often the PREVIOUS COMMIT**: a sweep written after a fix has its positive in the history |
| ⚠⚠ **Read the real table; never retype it** | A probe transcribed `ALLOWED` and invented a finding already fixed the day before |
| ⚠⚠ **Exclude comments FIRST in any source-scanning guard** | Two guards matched their own explanatory comment within one hour. ⚠ Pin FILES and COUNTS, **never line numbers** |
| ⚠ **A worktree verification silently loses 14 tests** | Cross-repo checks resolve SIBLING checkouts relative to the repo root and skip under `/tmp`. **Read the skip count, not just the fail count** |

⚠⚠ **`npm run build` AND `npx tsc -p tsconfig.json` BOTH PASS ON A BROKEN TREE.**
Neither typechecks the tests. **`npm test` is the gate.**

⚠⚠ **And moving code while leaving the RULE loose records NOTHING.** After two
modules moved, the cycle guard was still green — it reads the ALLOWED TABLE, not the
imports.

⚠⚠ **A green suite says nothing about a menu, a legend or a cell.** §6.8's *Expand
all* had never rendered and was found by OPENING THE MENU. The same drawer was still
wrong one item over a day later.

⚠⚠ **AND THE OUTPUT WAS RASTERISED 2026-08-24 — one SHIPPED defect, the biggest of
the session: EVERY TEXT RUN IN EVERY EXPORTED PDF was placed by a DOUBLE
coordinate transform.** Shapes were correct and only text moved, so no grep saw
it. `place()`'s parameters said PIXELS and its caller passed POINTS. ⚠⚠ **The
existing y-flip test was green throughout and was TRUE IN BOTH STATES** — it
asserted that *something* reached the top of the page, never that a NAMED op went
where it asked. ⚠ **Found by rendering the same `PlottedPage` through BOTH sinks
and looking**; confirmed by measuring a legend swatch 754pt from its own label
inside one document. ⚠⚠ **AND THE "FOUR SINKS" I WROTE HERE AN HOUR EARLIER WAS A
COUNT, corrected within the session: there are TWO placement backends.** Only
`svg.ts` and `pdf.ts` read `page.ops`. `png.ts` rasterises `pageToSvg`'s output
through an `<img>`, `OutputPreview.tsx` embeds it, and the conductor's document
export calls `pagesToSvg` — **all three are DOWNSTREAM of `svg.ts` and cannot
disagree with it about position**; `draw.ts` is the display-list vocabulary, not
a sink. ✅ **The pair is now GATED** by `output/sinkAgreement.test.ts`, verified
against the pre-fix commit: the text check fails there and the RECT check still
passes, so the gate isolates rather than blanket-failing. **Split by what reads
the data, never count the modules.**

⚠⚠ **THE DATA EXPORTS WERE OPENED TOO (2026-08-24), and what they turned up was
TWO PERCENT DEFECTS — BOTH NOW FIXED.** ICS is clean (all-day `DTEND` exclusive,
folding at 75 octets); CSV is clean and carries display strings deliberately;
**XLSX's §12.11 clause named THREE things and only TWO were accounted for** —
"formatting" was neither delivered nor declared, so `=SUM()` over a cost column
answered 0. ✅ Both halves closed. ⚠⚠ **And percent carried TWO SCALES behind one
column type — authored 0–1, engine 0–100, identical on screen.** That produced
TWO defects, **opposite ways round**: a rule *"> 50"* on a cell showing 60% never
fired (authored), and **grouping by *% Complete* rendered "4000%"** while the
cell beside it read 40% (derived). ✅ **Both fixed, in ONE commit, because either
alone made the other worse** — the reader fix was written, proved and REVERTED
once rather than trade a loud defect for a silent one. `model/percentScale.test.ts`
pinned them as failing-when-fixed and now asserts the fixes.

⚠ **DRIVEN AGAIN 2026-08-24 after three module moves — NEAR-NULL, zero defects.**
75/75 menu items render against `withBuiltOnly(MENUS)`, the rail and `View ▸ Panels`
agree at 16, *Collapse to level* offers its nine, and the moved `ContextMenu`,
`Dialog` and `Select` all work. ⚠⚠ **Three of this file's DRIVING NOTES were wrong
and cost most of the session** — an `await`ed `setTimeout` DOES let React flush
inside one call, the `Select` TRIGGER opens on `click` (the `mousedown` note is
about option ROWS), and re-`mousedown` on an open menu TOGGLES IT SHUT. **See
`HANDOFF.md`'s `▶` entry before driving anything.**

## ⚠⚠ WHAT 2026-08-28's LAST SESSION ADDED — three sweeps, three control failures

**Every sweep it ran failed its own control first, and each failure was worth
more than the sweep.** ⚠⚠ **That is now the expected outcome, not the unlucky
one: assume your instrument is wrong until a KNOWN POSITIVE proves otherwise.**

| the sweep | how its control failed |
|---|---|
| uncalled exports | missed `costWeightedPercent`, which the docs ADMIT is uncalled — its only "callers" are **three comments discussing it**. *Exclude comments FIRST* — this file's own rule, broken on the first run |
| guards-at-one-door | required `isCreatable` to show two callers and it showed one. **Both doors are in ONE FILE and the guard is a CONSTANT, not the predicate** — the instrument could not have found the defect it was built for |
| break-testing a fix | `node --test <file>` died on `ERR_MODULE_NOT_FOUND` — this project's extensionless imports need the harness — so it "failed" identically **with and without the fix**. ⚠⚠ **Run break-tests through `npm test`** |

⚠⚠ **HUNT THE DANGLING POINTER, NOT THE UNUSED SYMBOL.** The uncalled-export
sweep yielded **one real defect in seven** — the rest were convenience variants
beside the general function actually used (`pagesToPng`/`pageToPng`,
`rowAudit`/`filterHistory`). **What the one real finding had that the six did
not was a SURFACE POINTING AT IT**: two refusals promising *"the cycle report
names them"* when no cycle report existed. **That is the sharp instrument**, and
it is what `CostPanel`'s missing costing control and §8.1's toggle share.

⚠⚠ **DEAD CODE IS NOT MERELY UNUSED — IT IS UNTESTED IN THE WAYS ITS CALLERS
WOULD HAVE DEMANDED.** `describeCycle` was written, correct and tested, and threw
on an empty path; its test never exercised one **because no caller existed to
suggest it mattered**. **Wiring up something that has sat uncalled should be
expected to surface a latent defect.**

⚠⚠ **A CROSS-REPO GATE CAN GO RED WITH A CLEAN TREE AND NO ACTION OF YOURS.**
The suite was RED at the start of that session — the licence hub had moved and
two of three apps were re-synced. ⚠ **And the first run READ GREEN because it was
piped through `tail`**, so the exit code was `tail`'s. **`${PIPESTATUS[0]}` or no
pipe.**

⚠⚠ **A CAPITALISED WORD CAN BE A DOMAIN TERM, NOT A PRODUCT NAME.** `Editor` is
a **licensing ROLE** here — *"holding Editor rights or above consumes a seat"* —
and `sweep.mjs` matches `Editor` capitalised-only precisely to dodge the
lowercase trap. **That defence does not reach a capitalised role**, and `--write`
would have renamed a permission level. **Sweep prose by hand, or measure first.**

⚠ **And a retraction reached one copy and not its sibling IN ONE FILE, written by
the session that wrote the retraction** — this file's rename announcement still
called `Manage` *"a different, future product"* while the `Amalgative Record`
section below it withdrew exactly that, the same day. ⚠ **No line numbers are
given, deliberately: a positional pointer is the one kind a reorder silently
breaks, and this very paragraph carried two until its own diff was read.** **Search the CLAIM, not the string**, and read your own
diff as a separate step: it caught three things that day, including a count
written into the sentence saying no count belongs there.

## ⚠⚠ WHAT 2026-08-29 ADDED — four, and two are about your own instruments

⚠⚠ **A COMMIT CANNOT TRUTHFULLY ASSERT ITS OWN PUSH STATE.** `25b9ffa` said
*"clean and fully pushed"* and sat unpushed for a day. **This file predicted it by
name, two documents running, and it happened anyway in the file carrying the
warning** — because the sentence is false the instant it is written and reads as
diligence. ⚠ It is not a discipline problem and no review catches it. **Write what
`git ls-remote origin main` says, or write nothing.**

⚠⚠ **A NEGATIVE FROM ONE GREP IS NOT A MEASUREMENT — TENTH CONTROL FAILURE HERE.**
Checking §4.4, `grep cycles` returned only `engine/` hits and the cycle branch
really does `return { tasks: new Map() }`. That reads exactly like *nothing
highlights and nothing is retained*. **Both features exist, above that branch,
under different names** — the marker is `blockedByCycles`, the retention is in the
STORE. **A feature you cannot find is not a feature that is absent.** ⚠ The tree
settled in one minute what two contradicting documents could not.

⚠⚠ **A GUARD CAN PUNISH THE CONVERGENCE IT EXISTS TO CAUSE — CHECK ITS HALVES
FOR SYMMETRY.** `publishDrift.test.ts`'s `lacks` half strips comments; its
`surplus` half compares **RAW** lines. So porting a guard to a sibling *with the
docblock reworded for that repo* registers every reworded line as fresh
divergence. **The gate written to end the fork goes red for closing it.** ⚠ The
port had to be verbatim, incidents and all. **Two halves of one guard can disagree
about what a line IS.**

⚠⚠ **THE PARTIAL-VERB PASS IS RUN AND MUST NOT BE GATED — 22 candidates, 0 real,
control passing.** Definition: a description naming a backticked identifier its
handler never mentions — far tighter than the two heuristics this file already
rejects at 75 and 98. **All 22 are legitimate**: cross-references to other
actions, document names, examples in a generic handler, and return values
produced one layer down. ⛔ **A gate would need 22 exemptions on day one**, and an
exemption list that large is a hole nobody watches. ⚠⚠ **My FIRST control was
INCONCLUSIVE and looked like a pass** — I removed a field from a handler's
destructuring and the sweep stayed quiet, because the handler still referenced it
further down. **A mutation that does not actually remove the thing proves nothing
in either direction.** *A partial verb cannot be a grep* is now confirmed by
measurement rather than repeated on authority.

⚠⚠ **A VALUE CAN HAVE FEWER *PRODUCERS* THAN ITS CLAUSE NAMES, AND THAT IS THE
QUIET HALF OF THE RICHEST SHAPE.** §13.5's FILTER subscriptions were storable,
matchable, wired into the running app and covered by three tests — **and
creatable by nothing**, because one `z.enum` listed three of the model's four
kinds. ⚠⚠ **It looked alive from every angle a sweep uses**: the value had
readers, the tests were green, and `ROADMAP_NOTES` 4.9 — exhaustive enough to
declare two OTHER half-built clauses — never mentioned it. ⚠ **The action's own
DESCRIPTION already promised it**, so the sentence and the schema contradicted
each other inside one registration. **When hunting this shape, read the door's
prose against its schema; they are written at different moments.**

⚠⚠ **`elementFromPoint` CANNOT ANSWER "WHAT IS PAINTED ON TOP".** It answers what
receives the POINTER, and `.tooltip` is `pointer-events: none` — so it reports the
COVERED element as topmost and **makes a real defect look absent**. Walk the
ancestor chain for stacking contexts instead. ⚠ It also makes that class worse
than it reads: a covered menu stays **clickable while invisible** — it looks dead
and is not.

⚠⚠ **A NEGATIVE FROM ONE PROBE REACHED A COMMIT, A PUSH AND ANOTHER SESSION.**
I wrote that `ContextMenu.tsx` existed in no other app in the family. **It is in
all five** — the siblings keep it at `src/ui/common/`, and my probe checked
`src/common/` only, which is where *this* repo moved it in 2026-08-24's refactor.
**`ls` on one path answered "absent" four times and I believed it.** ⚠ A `find`
by name settled it in one command. ⚠⚠ **And the corrected measurement was WORSE
than the claim: all four siblings still have that door open**, and two of them
think a stylesheet change closed it. **Give a negative a second differently-shaped
probe, exactly as you would give a sweep a known positive.**

⚠⚠ **A CROSS-REPO GATE MUST READ A COMMIT, NEVER A WORKING TREE.** `publishDrift`
went red here on another session's HALF-WRITTEN edit — it was asking *what is in
your editor right now?*, which no session controls. ⚠⚠ **And the fix it invited
was to pin 97 lines of somebody's work-in-progress as the expected state.** Both
halves are redesigned: it reads `git show HEAD:` now, and the raw-line surplus
comparison is replaced by **named markers**, because a set comparison failed
exactly the way this file's own docblock predicted a positional diff would —
*"fail on every ported commit and teach people to re-pin it"*. ⚠ **The cost is
real and is written down: it no longer catches an UNKNOWN gain.**

⚠⚠ **A PEER'S HANDOFF CAN CARRY A TRUE FIX AND A FALSE REASON — CHECK THE REASON.**
The z-index fix arrived with *"your licence gate's language chooser cannot be
opened"*. **False here**: `main.tsx` passes no `languageChooser`. The fix was
right anyway, for the OTHER half of the same line. ⚠ **Redline's own fix comment
makes the same false claim about Redline**, so porting it verbatim would have
imported the falsehood into a third repo. **A reason travels further than a fix
and rots quieter.** ⚠ And the fix did not reach the SECOND DOOR — `ContextMenu`
sets its z-index INLINE, which no stylesheet change can touch, and **neither
sibling has a ContextMenu at all, so neither could have noticed.**

## ⚠ The non-negotiables

**NEVER START A GUI WITHOUT `DISPLAY=:96`.** The default is `:0` — Luke's ACTUAL
DESKTOP. A window opened in his face on 2026-08-19. Prefer routes needing no display:
`cargo test` in `distrobox enter sequence-build`, the librsvg/pdftoppm rasterisers, and
the Browser pane against `npm run dev:web` (port **1450**).
⛔⛔ **BUT THE BROWSER PANE CANNOT OPERATE THE APP — measured 2026-09-01.** It
delivers **no input**: `read_page` is *"(empty page)"* at viewport **0x0**, and
`computer{action:"key"}` **reports success while a capture-phase `keydown`
listener sees nothing**. ✅ It still OBSERVES well — `javascript_tool` reads the
real DOM, and `await import('/src/….ts')` runs the app's own modules in the
browser runtime. ▶▶ **For anything about INTERACTION use the desktop rig**
(`distrobox enter sequence-build`, `npx tauri dev --no-watch` on `:96`, real
`xdotool`); the launch line and the stale-instance and coordinate traps are in
`NEXT_SESSION_LOCAL.md`.

**ASK BEFORE EVERY PUSH.** Luke is out of GitHub allocation; approval never carries
over. ⚠⚠ **A SECOND CLAUDE SESSION SHARES THIS WORKING TREE** — never `git add -A`,
stage explicit paths, and re-check
`git log --format='%h %an %s' origin/main..main` **immediately before pushing**. One
of theirs rode out on my push on 2026-08-22.

**`git add` ABORTS THE WHOLE OPERATION** on a path `git mv` already removed — exit
128, nothing staged. **Check the exit code, not the output.** ⚠ Verify a COMMIT in a
`git worktree` at that commit, never in your tree. ⚠ Move a module's TEST with it, or
the orphan only shows up in `npm test`.

**READ `spec.md` BEFORE RECORDING A REFUSAL OR AN OPEN QUESTION.** Refusals have been
reverted twice, and a false *"needs a ruling"* is harder to spot than a false refusal
because **it looks like diligence**.

**PRICE BOTH READINGS BEFORE BUILDING EITHER.** `Esc`'s "clear selection" had two
meanings a day apart in cost. Asking cost one question.

⚠ **The prose dates are SESSION labels; git disagrees** — everything carries the git
date **2026-08-20**. Grepping `git log` for a date read in a comment finds nothing.

## ▶▶ THE COMMAND REGISTER — read it before asking what the product can do

**`COMMAND_REGISTER.html`**, generated by **`tools/command-register.mjs`** from
the live registries — every action, chord, panel and setting, plus a checkoff of
what is still open. **No figure in it was typed and nothing is scraped.**

```bash
npm run register              # rewrite it
npm run register -- --check   # runs inside `npm test`
```

⚠⚠ **DO NOT HAND-EDIT THE HTML.** Edit the generator and regenerate; `--check`
byte-compares, so a hand edit fails the suite.

⚠⚠ **THE OPEN GAPS CHECK THEMSELVES OFF, AND THAT IS THE PART TO KEEP.**
`TRACKED` in the generator holds each open capability with a **predicate
evaluated against the live product**. Ship the thing and the predicate flips,
`npm test` goes red **naming the capability** rather than saying "drifted", and
regenerating stamps it as shipped in the version that shipped it. **A feature
cannot land without checking itself off.** To add an item, add a `closes()`
predicate and a `control()` that must read true today.

⛔ **A regression fails in BOTH modes and is never quietly un-stamped** — an item
recorded as shipped whose predicate reads false means the capability LEFT.

⚠⚠ **PREDICATES TEST ACTION NAMES, NEVER DESCRIPTIONS.** The first one searched
descriptions for `/pert/`, matched **"pro-PERT-y"** in eight of them and checked
itself off within ten minutes of being written — the same short-token fault that
mapped "P6 XER" to `view.save` the same day, **repeated inside the mechanism
built to stop unchecked claims.** A name is the API; prose merely mentions
things, so *"XER is not supported"* would read as shipped.

## What is next

### ⚠⚠ THE STANDING QUEUE IS EMPTY — what follows is what 2026-08-27 CREATED

Every inherited item closed that day: the AppImage blocker, three `publish.mjs`
holes, `verify.mjs`, all four keymap rulings, `keymap.md` open item 4 — ⚠ only
LARGELY; `keymap.md` itself dates the full closure **2026-08-28**, as does item 4
below — and its `Esc` ladder, and the exclusivity sweep. **The table below is a
RECORD.** What is genuinely next:

1. **`0.5.0-beta.2` is tagged and unpublished, and it is READY TO PUBLISH — the
   only thing owed is Luke's ruling.** ⚠⚠ **This entry said the artefacts were
   already STALE and `publish.mjs` refused them. It was WRONG, retracted
   2026-08-28: `npm run publish:dry` exits 0 on all three.** The guard compares
   artefact mtime against **`version.json`'s** mtime, not against commits, and the
   artefacts are thirteen seconds NEWER than it — they are the tagged build.
   Mutation-proved live in both directions; see the retraction at the top of this
   file. **Do not rebuild before publishing**: a rebuild at HEAD stamps a commit
   that is not the tag. ⚠ **A SESSION CANNOT RUN IT ANYWAY:** `publish.mjs` needs
   `AMED_S3_KEY` / `AMED_S3_SECRET`; there is **no `.env` in this repo** and
   neither variable is set, so `publish:release` exits 1 before touching the
   network. **Version paths are immutable.**
2. ✅✅ **RULED AND CLOSED 2026-08-31 — AND THEY WERE NEVER ONE CASE.**
   **PERT / network diagram → REFUSED** in `spec.md` §0.1. **Hammock /
   level-of-effort → ROADMAPPED**, as `spec.md` **§4.11** and an entry in
   `ROADMAP.md` `## Beyond`.
   ⚠ **The asymmetry is the point.** PERT could be refused honestly because an
   *instead* already exists and is built — §4.9 names the driving predecessor
   with its relationship and lag, gives the slack on every non-driving one, and
   walks the driving chain to the project finish. Hammock could NOT be refused:
   nothing in the product derives a duration from the span of two arbitrary rows,
   so §0.1's *instead* column would have been empty, and §4.8's rollup is
   containment — it cannot express *"from the first excavation to the last
   handover"*.
   ⚠⚠ **The §0.1 row refuses THE DIAGRAM, NOT THE READING IT EXISTS FOR.** That
   distinction is load-bearing for the table itself, which closes by claiming
   nothing in it is load-bearing for a scheduler's workflow — and reading logic
   plainly is.
   ⚠ **§4.11 deliberately does NOT say it is unbuilt.** Build state lives in the
   roadmap and in the register's `hammock-tasks` predicate; a *"not built yet"*
   line in `spec.md` is a claim with nothing keeping it honest.
   ⚠ **Both remain OPEN in the checkoff, unchanged at 9 open / 2 shipped**, and
   that is correct: a ruling records what is intended, only a predicate says what
   is built. The two facts are kept in separate places on purpose.
   ⚠ Two design decisions in §4.11 are the session's, not Luke's, and were
   flagged as such before commit: a hammock is **driven, never driving**, and a
   **deleted endpoint leaves it BROKEN holding its last span** rather than
   collapsing to zero and silently removing a cost.
3. ✅ **EXPORT BUILT 2026-08-31 — the interchange promise is now THREE AND A
   HALF of four.** `file.exportXer` ships (**File ▸ Export ▸ XER…**), the
   register's `interchange-xer-export` gap **checked itself off** (9 open/2
   shipped → **8 open/3 shipped**, surface 195 → **196**). **Only XER IMPORT
   remains.**
   ⛔⛔ **NOT VALIDATED — nothing has been opened in P6.** Tables and fields come
   from the format's published description, not from a real `.xer`. **The
   fidelity report says so on screen**, so the person handing a file to a client
   learns it there. **A green suite is not validation.**
   ⛔ **IMPORT is still blocked and for one arithmetic reason**: XER stores
   durations and lags in HOURS, and unlike MSP XML — which hands `HoursPerDay`
   over as a plain element — **XER's is inside the undocumented packed
   `clndr_data`**. Guess it and every duration rescales invisibly.
   ⚠ **What EXPORT still needs is not a fixture but a PERSON WITH P6** to
   confirm the file opens. ✅ **Both asks are now WRITTEN TO BE FORWARDED** at the
   foot of `reconciliation/xer-scoping.md` — plain enough to paste to someone who
   has never seen this repo. ⛔ **Neither has been SENT.**
   ⚠⚠ **`npm run audit` failed the first version on a TRADEMARK** and was
   enforcing the **2026-08-18 naming ruling** — label by the FORMAT, not the
   application. Renamed *"Primavera XER…"* → *"XER…"* rather than exempted.
   ✅ **`export/mspXml.ts`'s ELAPSED-DURATION GAP IS DECLARED — fixed in
   `4304dcc`, and this paragraph went on saying *"not fixed"* through the
   THIRTEEN commits since.** ⚠⚠ **It was written BEFORE the fix and the fix did
   not come back for it** (`git blame` puts it at `904d7c5`, an ancestor of
   `4304dcc`), and **PART EIGHT's re-verification of this very region did not
   catch it** — a claim can be true when written, false an hour later, and
   survive the sweep that exists to find exactly that.
   ⛔ **DECLARED IS NOT CONVERTED.** `7ed` still goes out as `PT56H0M0S`, seven
   WORKING days, because there is no honest conversion — MSP XML expresses
   elapsed through `DurationFormat` codes this exporter does not write and
   cannot verify. The docblock in `src/io/export/mspXml.ts` argues it and
   `report.approximated("elapsed duration", …)` puts it in the fidelity report.
   ⚠ **The DATES are correct either way** — the engine computed them under the
   elapsed rule — so a reader that trusts dates is fine and a reader that
   reschedules is not. ⚠ The XER exporter declares the same thing, plus an
   elapsed **LAG**, which XER cannot carry at all.
   ⚠⚠ **THE GAP WAS THE FIXTURE, NOT THE ASSERTION**: the round trip would have
   caught it and `sampleSheet()` had no elapsed duration to offer it.
   `src/io/export/mspRoundTrip.test.ts` now authors one and asserts the
   declaration.
   ⛔ **The pointer that stood here was dangling in the way that counts** — it
   said *see `reconciliation/xer-scoping.md`*, and that file has **ZERO**
   mentions of `elapsed`. It resolved to a file and not to its subject, which is
   the failure mode a path-existence sweep cannot see. The record is
   `HANDOFF.md` PART SEVEN.
   ✅✅ **RULED AND APPLIED 2026-08-31 — the redundant EXPORT row is removed and
   the IMPORT row stays.** There were **two** rows labelled *"Schedule
   interchange…"*; `file.exportSchedule` stood for a capability that now ships as
   `file.exportXer`, while `file.importP6` is genuinely unbuilt.
   ⚠⚠ **That APPLIES the 2026-08-18 ruling rather than overturning it** —
   *"scoped out of the beta, not out of the product … an unbuilt row belongs in
   the inventory"*. An unbuilt row stays; a row whose capability now ships under
   a clearer name goes. ⛔ **Deleting BOTH was tried on 2026-08-18 and reversed**,
   and the comment left where the row stood says so.
   ⚠ Neither was ever visible to a tester — `withBuiltOnly` drops planned rows on
   the `beta` channel — so nothing a user sees changed. ⚠ Two docblocks made
   FALSE PRESENT-TENSE claims afterwards and were corrected; a third cites the
   collision in the past tense and was left.
4. ✅✅ **DONE 2026-08-28.** The links, the progress line and the baseline
   comparison are announced, and `Home`/`End` are **RULED** — they move the VIEW
   to the programme's start and finish, not the selection. ⚠⚠ **The rationing is
   the ruling:** links always, progress and baseline only when they DEVIATE, so
   an on-plan programme reads exactly as it did before. ⚠ **The accepted cost is
   pinned:** *on plan* and *not baselined* say the same nothing, and the fix is a
   **detail chord** — ✅ **RULED AND BUILT the same day as `Alt`+`Shift`+`D`,
   so `keymap.md` OPEN ITEM 4 IS CLOSED.** One successor remains and is a
   SPECIFICATION question, deliberately unfiled: a survey utterance for the whole
   programme, where what is worth summarising is nobody's decision yet.
   ⚠⚠ The progress calendar is now ONE module with two callers: measured, the
   same row is **−8** days with it and **−11** without, so an announcement
   computed separately would have contradicted the chart with nothing able to
   notice. See `HANDOFF.md` item 4.
5. ✅✅ **BUILT 2026-08-31 — `theme.scale` IS APPLIED.** The chrome scales and
   the schedule does not. Five surfaces opt IN by class (`ui-scaled`), so the
   schedule is never inside a scaled subtree and needs no exclusion. `unapplied`
   is gone from the setting and from the register.
   ⚠⚠ **The guard is ARCHITECTURAL** — `ui/` is chrome, `render/` is the
   schedule, and `ui/uiScale.test.ts` gates the class across that boundary, so a
   new surface is safe by default. Proven by deliberately violating it. ⚠ It
   keys on the CLASS TOKEN, never on the word *"zoom"*: `render/` has **67**
   legitimate uses of "zoom" (the timescale), all of which a naive sweep reports.
   ⛔⛔ **DRIVING FOUND A REAL DEFECT AT 1.75.** `zoom` placed directly on the
   bars pushed **30px of the schedule off-screen** — `zoom` on a flex item does
   not feed back into how its container sizes the item's siblings. Each bar now
   scales its **dimension** in a real `calc()` and zooms only its contents.
   Re-measured: rail 70 + holder 1330 = 1400 exactly.
   ✅ Measured 0.75 / 1 / 1.75: menubar 33 / 44 / 77, rail 30 / 40 / 70, and the
   **grid width unchanged at 602.3 at every scale**. Revert exact.
   ✅✅ **BOTH OPEN QUESTIONS ARE NOW ANSWERED, on `:96`, in a REAL MAPPED
   WebKitGTK window** (not `Gtk.OffscreenWindow` — that is the condition that
   made them unanswerable). **dockview WILL refit**: changing `--ui-scale` fires
   a ResizeObserver inside the holder with the corrected width **1330** and the
   dock's right edge lands exactly on the viewport.
   ⛔⛔ **The popup answer was a DEFECT I had shipped.** `zoom` scales an
   element's own lengths **including the `left`/`top` it was positioned with**,
   so at 1.75 a popup placed at `left: 900` rendered at **1575** — 675px adrift,
   490px off a 1400px viewport. ✅ **FIXED PROPERLY the same day**: the
   positioned box keeps its coordinates and an **inner `.uisel-scale` wrapper**
   takes the zoom — **0px drift at 1.75**, measured. ⚠⚠ **`src/common/` was NOT
   the obstacle I assumed**: `chooserDrift.test.ts` pins exactly three files
   (`fileDialogRequest/Accept/Model.ts`), and `Select`, `ContextMenu` and
   `Tooltip` are pinned by nothing and each say *"Sequence owns this copy and may
   diverge freely"*. **The drift-gated files are the untouchable ones — check,
   do not assume.** ✅ **`.modal` still scales** and that was measured too — 420 → 735,
   centre offset 0px on both axes.
   ⚠⚠ **The scoping note's *"positioning needs no change"* was HALF right, and
   the half it got right is the misleading half**: `getBoundingClientRect` does
   return post-zoom coordinates, so reading the TRIGGER is correct — and then the
   popup's own zoom rescales the offsets you computed from it.
   ⛔⛔ **A DEFECT REACHED `main` AND WAS FOUND BY DRIVING THE LAST CORNER.**
   **`--ui-scale` ALREADY EXISTED** in `tokens.css` — declared `1`, commented
   *"chrome only"*, read by ~11 `calc()` rules that nothing ever activated: the
   `calc()` approach this was scoped AGAINST, started and abandoned. Writing it
   turned them all on, and `body { font-size: calc(13px * var(--ui-scale)) }`
   **took the GRID CELL font from 13px to 22.75px**. The setting whose hint says
   *"Not the schedule"* was scaling the schedule, in a pushed build.
   ✅ Fixed: the zoom reads **`--chrome-zoom`**, and the **seventeen dead rules
   and the old declaration are DELETED** — collapsed to the literals they always
   computed to, which is identity while nothing writes the variable. The name is
   gone rather than left inert, because a dead-but-live-looking variable is what
   invited the mistake in the first place. Re-driven at 0.75/1/1.75 — body and grid font stay 13px,
   grid width 602.3 at every scale, popups scale by exactly **1.750** with 0px
   drift (they had compounded to 2.596×).
   ⚠⚠ **The architectural guard could NOT have caught it**: it scans for the
   opt-in CLASS under `render/`, and this leaked through the **CSS
   custom-property cascade**, which carries no class. **A boundary is only
   guarded for the routes you thought of.** A new test pins the variable apart.
   ⛔ **Do not rewrite those tests to read `getComputedStyle().fontSize`** — it
   does not report zoom in WebKit.
   ⚠ That argument-from-`RailResizer` stood here yesterday as an argument. It is
   now a **measurement**, and it agreed — but the second question it sat beside
   turned out to be a real defect, which is why an argument was never enough.
6. ⚠⚠ **NEW — A DECISION, NOT A TASK: SHOULD SESSIONS WORK ON A BRANCH?** On
   2026-08-28 another session's pushes carried this session's commits to
   `origin/main` **three separate times**, against a user who had declined four
   times. ⚠ **No amount of scoped staging prevents it — the hazard is at the
   BRANCH level, not the index**, and the obvious procedural fix (*"check
   `origin/main..main` before pushing"*) would not have stopped it either: the
   pusher had blanket authorisation and would have seen the commits and pushed
   anyway. What would have stopped it is reading the target repo's `HANDOFF.md`.
   ⚠ **The evidence is already in this workspace** — run the enumeration command
   in this file rather than trusting a figure — ⚠⚠ **and the figure that stood
   here, *"four of twelve"*, was stale within a day: a count written into the
   sentence that says not to trust one.** All three push-throughs happened in a
   checkout that is NOT on a branch.
   ⛔ **Do not act on it.** It is Luke's, per repo, and it lands on every other
   session in the family.

7. ⚠⚠ **NEW — `NEXT_SESSION_LOCAL.md` IS A THIRD PASTE-ME PROMPT AND NO SWEEP HAS
   EVER READ IT.** 2,173 lines, maintained to **2026-08-27**, opening *"Copy
   everything below the line into a fresh Claude Code session"*, and asserting
   authority over `NEXT_SESSION_PROMPT.md` where the two disagree. ⚠⚠ **It is in
   no live-document scope list** — not the mechanism-claim sweep's, not either of
   2026-08-28's two consistency passes — so a maintained starting document has
   never been checked, while the two beside it have been checked twice.
   ✅ **TRIAGED 2026-08-28, and the answer inverted the assumption.** It is not a
   stale orphan: it is maintained editorially, **one** of its ~94 in-repo path
   citations was stale (fixed), and ⚠⚠ **it has been RIGHT since 2026-08-11 about
   the keybinding user layer being COMPLETE while `keymap.md`, `plan.md` and
   `conductor/actions.ts` all said the opposite** — the three that get swept.
   **A document being unswept is not evidence about whether it is right.**
   ⚠ It also carries unique instruments (the viewport rig, the container notes,
   five sweep scripts) that exist nowhere else, **so deleting it loses tools.**
   ⛔ **The ruling is Luke's and is now bring-into-scope or fold-and-retire**, not
   demote-or-delete. See `HANDOFF.md`.

### ▶▶ WHAT IS ACTUALLY IN FRONT OF YOU — end of 2026-08-30

⚠ **Nothing below is started, and none of it is blocked on anything but Luke.**

1. ⛔ **PUBLISH `0.5.0-beta.2` — ruling A, and it is the oldest open item.**
   Tagged, unpublished, `publish:dry` green on all three artefacts. ⚠ **A
   session CANNOT run it**: `publish.mjs` needs `AMED_S3_KEY`/`AMED_S3_SECRET`
   and there is no `.env`. **Do NOT rebuild first** — a rebuild at HEAD stamps a
   commit that is not the tag. ⚠⚠ **A PATCH RELEASE IS NOW RULED OUT ANYWAY**:
   ⚠⚠ **THE SURFACE HAS MOVED SINCE THE TAG, and no count of how often belongs
   here.** `release.mjs` refuses a patch whose surface changed, and it has:
   **the surface has moved again since — XER export shipped on 08-31.** ⛔⛔ **NO COUNT IS WRITTEN HERE ANY MORE, ON PURPOSE.** ⚠ **This sentence said "moved twice"
   and was stale within the day** — it is four commits now, and it will be more.
   **Run it instead:** `git log v0.5.0-beta.2..HEAD -- surface.json`. The TAGGED
   artefacts predate all of it and are unaffected.
   ✅✅ **THE THREE ARTEFACTS ARE NOW COPIED OUT OF `target/`**, to
   `/var/home/lrose/Dev/sequence-artefacts-0.5.0-beta.2/`, with a `README.md`
   recording the tag, the commit (`03918e0`) and their sha256 sums — taken from
   the ORIGINALS before copying and verified against the copies afterwards.
   ⚠⚠ **The reason is sharper than "a rebuild stamps the wrong commit": Tauri
   EMPTIES `bundle/appimage/` before bundling, so a rebuild deletes the tagged
   artefact BEFORE writing its replacement.** ⛔⛔ **AND THE BUILD THAT DOES IT
   NEED NOT SUCCEED.** Redline 68 renamed its artefact to `*.AppImage.bak` IN
   PLACE, confirmed it by `ls`, ran a build that **FAILED at linuxdeploy and
   produced no AppImage** — and the `.bak` was gone afterwards. **Observed, not
   inferred from an empty directory.** So there is no comfort in "it will only
   wipe if it gets far enough to replace it".
   ⚠ Two limits they state and I repeat: they did not isolate WHICH step removes
   it, and their file ended in `.bak`, so pattern-based cleaning is not excluded
   — though something that removes a `.bak` is not being narrow.
   ⛔ **Still not verified here, deliberately — the test is the build that
   destroys them.** ⚠ The copy changes nothing about the ruling: `publish.mjs`
   still needs credentials that are not on this machine.
2. ⛔ **THE NETWORK DIAGRAM AND HAMMOCK TASKS ARE A RULING, NOT A BUG.** Both
   are standard in every competing product and are absent from the code **and**
   from `spec.md`, `plan.md` and `ROADMAP.md` — so neither a refusal nor a
   roadmap item. Found by the command register's capability audit.
   ⚠⚠ **BUT THEY ARE NOT "UNWRITTEN", AND THIS ITEM USED TO END BY SAYING THEY
   WERE.** They sit in `UNRECORDED` in `tools/command-register.mjs` and render as
   **two of the 9 open gaps** in `COMMAND_REGISTER.html`, each carrying a live
   `closes()` predicate and a `control()` — **in the one document that cannot go
   stale silently.** So the absence is recorded and gated; **what is missing is a
   DECISION**, exactly as the register itself says: *"whether either is wanted is
   a ruling, not a bug."*
   ⚠ **Neither candidate destination fits as it stands, measured 2026-08-31:**
   §0.1 is a `Legacy | What Sequence does instead` table closing *"nothing in
   this table is load-bearing for a scheduler's workflow"* — **hammock has no
   `instead` at all**, and PERT's own register note (*"every product in the
   comparison set has one"*) contradicts *not load-bearing*. `ROADMAP.md`
   `## Beyond` is a list in which **every entry carries a `§` clause**, and
   neither of these has one. **Either destination needs something written first,
   and which one is Luke's.**
3. ⚠ **THE INTERCHANGE PROMISE IS THREE OF FOUR.** MSP XML export landed
   (`ee7f765`) and XLSX import landed (`a22700f`), so **CSV, MSP XML and XLSX
   are complete both ways. Only `.xer` has neither direction.**
   ⚠⚠ **XER IS NOW THE WHOLE OF THE REMAINING GAP, and it is the one §17.2
   really points at** — *"export is not a retention hostage"* is about the
   competitor whose data people are locked into, and that is Primavera.
   ⛔ **Nothing exists to build on**: no mapping, no parser, and — the part that
   actually blocks — **no fixture.**
   ✅✅ **PRICED 2026-08-31 — `reconciliation/xer-scoping.md`, and it changes the
   ask.** ⛔⛔ **THE TWO DIRECTIONS ARE BLOCKED ON DIFFERENT THINGS AND THIS ITEM
   USED TO TREAT THEM AS ONE.**
   **IMPORT** genuinely needs a real `.xer`, for one arithmetic reason: XER
   stores durations and lags in **HOURS**, and where MSP XML hands
   `HoursPerDay` over as a plain element — `import/mspXml.ts` reads it and falls
   back to 8 — **XER's equivalent is inside the undocumented, version-dependent
   packed `clndr_data` blob.** Guess it and **every duration and every lag in
   the file rescales at once, invisibly, and the result is still a valid
   schedule.** ⚠ This repo has already shipped that exact defect once and
   written it down: a summary exported `PT240H0M0S`, a CALENDAR span in a field
   meaning WORKING time. **Nothing downstream reports it as wrong**, which is
   what separates a fixture that is convenient from one that is load-bearing.
   **EXPORT** needs **no fixture at all** — it needs **someone with a real P6 to
   confirm our file opens**. That is a different ask and a smaller one.
   ⚠ **XER is `mspXml`-shaped, NOT `xlsx`-shaped.** It is related tables
   (`PROJECT`, `PROJWBS`, `TASK`, `TASKPRED`, `CALENDAR`, `UDFTYPE`…), not a
   grid, so it reuses **none** of `importGrid` — the seam that makes
   `import/xlsx.ts` only 243 lines. **Import ≈ 360 lines, export ≈ 400.** Pricing
   it as *"another XLSX"* is wrong by roughly the whole mapper. ⚠ It IS cheaper
   in one place: plain tab-delimited text, so **no container and no runtime
   dependency** where XLSX needed `zipRead.ts` and a platform decompressor.
   ⚠ The note carries a **checklist of what one real file must contain** to be
   usable — and says plainly that its own table and field names come from the
   domain, not from a file in this tree, so they are **what to check against the
   first real `.xer`, not something already verified.**
4. ✅✅ **DONE — SETTINGS IS NOW DRIVEN END TO END.** Agent, Collaboration,
   Licence, Updates, the search box, Profiles and Shortcuts. **Two defects, both
   found by looking**: a `waitingOn` sentence pointing *"below"* at a control
   253 px ABOVE it, and the foot's scope line standing over *"0 settings
   matching"*. Both fixed. ⚠⚠ **Four other claims died on measurement** — the
   subtabs DO mark active (`aria-pressed`, not a class), the breadcrumb's
   "missing space" is a 6 px margin that `innerText` cannot see, the expiry
   count is right, and four "squeezed" labels are just short words.
   ⚠⚠ **A `§` probe on a running dev build CANNOT audit the clause-reference
   sweep** — `specRef()` renders on `dev`/`beta` and returns `""` on release, so
   sanctioned and hard-coded look identical. `productCopy.test.ts` is the only
   instrument for that. See `HANDOFF.md`'s evening section.
5. ⚠⚠ **`theme.scale` IS RE-SCOPED BY MEASUREMENT AND IT IS NOT 448 SITES.**
   The count re-derives exactly (125 + 324) and **the conclusion drawn from it
   was wrong**, because a count says how much and never what. ⚠ **Split by
   area, the architecture already draws the line the setting needs**: 291 of the
   inline sites are in `ui/` (the chrome, which must scale) and **30 are in
   `render/` (the schedule, which must NOT)**.
   ✅ **Driven, not argued**: `zoom` on the menubar, rail and status bar scales
   each by exactly ×1.25 and leaves **the grid untouched at 620×623**; on a
   dockview panel it scales the CONTENT while leaving dockview's own geometry
   box alone; and `getBoundingClientRect` returns **post-zoom** coordinates, so
   the four portalled surfaces need **no positioning change at all**.
   ✅✅ **THE RUNTIME BLOCKER IS CLEARED — `zoom` WORKS IN WebKitGTK 2.52.5,
   MEASURED 2026-08-31.** `CSS.supports("zoom","1.25")` is **true** (positive
   control `opacity` true, invented-property control false), and every
   load-bearing number from the Chromium run reproduces **exactly**: menubar
   44→55, rail 40→50, status 24→30, the grid **unchanged at 620×623**, revert
   exact. With zoom bound **ON a pinned panel** — the proposed mechanism — the
   group box stays 1400×232 while the content scales and `clientHeight` reads
   **232→186**, which is the note's own figure. `getBoundingClientRect` returns
   post-zoom coordinates here too (`x 10→12.5`, `h 24.8→31`), so the portalled
   surfaces still need no positioning change.
   ⚠⚠ **ONE ENGINE DIVERGENCE, AND IT DECIDES HOW THE TESTS ARE WRITTEN:**
   `getComputedStyle().fontSize` **does NOT report the zoom in WebKit** — it
   stays 19.6 where Chromium reports 24.5. **The text renders scaled anyway**
   (glyph box 117.61→148.51 wide against an unzoomed control that stayed
   117.61), so this is a REPORTING difference, not a rendering fault. ⛔ **A test
   that asserts scaling by reading computed `fontSize` will pass in the Browser
   pane and mean nothing on the desktop.** Measure the glyph box.
   ⚠ Measured with a PyGObject harness against `libwebkit2gtk-4.1.so.0` itself
   (`tools`-free, in the scratchpad), not through a rebuild — the app binary was
   never touched. Full measurements: `reconciliation/theme-scale-scoping.md`.
6. ⚠ **DRAFT 51 IS WAITING ON LUKE** for whether they may take our
   `command-register --check` gate. They declined to take it unasked, which was
   right. Their register is guarded by nothing.
7. ✅✅ **THE APPIMAGE PASS IS DONE — THE GATE WAS ALREADY OPEN ON 2026-08-31.**
   `npm run tauri -- build` exits 0, the desktop app runs on `:96` under
   **WebKitGTK 2.52.5** and renders real content. The licence had been accepted
   on this machine at **11:14** (`eulaId amalgative-sequence-beta-2026-08`), and
   acceptance keys on the EULA text's `sha256` — HEAD's `licensing/eula.ts`
   carries the same `66299f26…` — **so it survives rebuilds until the TEXT
   changes.** Nothing was owed.
   ✅ **Verified behind the gate**: the Schedule XML export row (present, with
   its fidelity report), the native FileChooser (both dialogs; wrote 4,185 bytes
   of valid MSP XML and reported the path), and **XLSX import on a genuinely
   DEFLATED workbook** — so `DecompressionStream("deflate-raw")` is real in this
   runtime. `RowDetailPanel` rendered correctly throughout, and ✅ **`ViewsPanel` was
   DRIVEN** — it renders (saved views, filter, group-by, bar labels, row height,
   the 22-hidden-column count) and it is LIVE, not merely painted: *Add a
   condition* creates a real `Task name / contains / value` row and a `Clear`
   control appears. **Nothing behind the licence gate is unseen now.**
   ⚠⚠ **WHAT WAS RUNNING ON `:96` WAS NOT HEAD, AND THAT IS THE LESSON.**
   `/proc/<pid>/exe` pointed at a **deleted** inode dated **2026-08-27 09:21** —
   the tagged build, predating BOTH interchange commits (`19:47` and `20:03` on
   08-30). *"The desktop app runs on `:96`"* was true and could not have verified
   either feature. **Check the inode, not the path**; a replaced binary leaves
   the old one running and `ls` on the path answers about the new one.
   ✅✅ **Ruling A was PROTECTED and that was the real risk** — a rebuild
   overwrites the tagged artefacts. Backed up with `cp -p` first, restored after:
   **md5 match on all three, mtimes back to `1787848012`, `publish:dry` exit 0.**
   ⚠ **`cp -p` is the whole trick**: it preserves the mtimes the guard reads.
   ⚠⚠ **The XLSX check needed a DEFLATED workbook and our own export cannot make
   one** — `zip.ts` is store-only, so our own output would pass on a runtime that
   cannot inflate at all. ✅ Built on 2026-08-31 by exporting `demoSheet()` and
   re-zipping with `ZIP_DEFLATED` (verified `compress_type 8` on all six
   entries), and **proved good under Node FIRST**, so a desktop failure would
   have meant the runtime rather than the file. See `HANDOFF.md` **2026-08-30** `PART FIVE`.
8. ⛔ **NEW — `Licence` AND `License` ARE ON ONE SCREEN, ZERO CLICKS APART, AND
   IT IS A RULING.** The Settings subtab reads **Licence**, which is what
   `spec.md` §18.2.1 spells; the VENDORED licence panel's headings read
   **License agreement** and **License**. Measured simultaneously visible in one
   960 px viewport. ⚠⚠ **The vendored module's own docblock describes fixing
   exactly this in Draft** and rules US spelling right on its merits, saying
   British readers get `Licence` *"from Draft's en-GB overlay"* — **and Sequence
   supplies no overlay.** ⛔ Not fixable here: the file says DO NOT EDIT HERE,
   and `LicenseHost.text` takes a **full** `LicenseText` rather than the
   `Partial` its own comment claims, **so an overlay forks the whole string
   table**. The ruling is whether it is fixed here or upstream in
   `amalgative-support`.

⚠⚠ **DO NOT RE-AUDIT SETTINGS' STRUCTURE.** It has been measured four times.
~~**4 groups, 9 sections, 14 settings, 1 inert, 15 planned**~~ — **that was
2026-08-30 and every number in it has moved twice since.** At the close of
2026-09-01's third session: **8 groups, 19 sections, 35 settings, 5 planned**.
⚠⚠ **That line said EIGHTEEN sections for two commits** — written from memory
rather than counted, and caught by the consolidation pass that exists for it.
⚠⚠ **The advice survives its own figures and the figures are the point:** the
shape is known, so **re-run `npm run register` rather than trusting any sentence
here** — including this one. ⚠ *"the remaining work is rulings, not analysis"*
was also right, and all three rulings have now been made and built.

### ✅ SETTINGS IS DONE — BOTH HALVES, 2026-08-30 (was "the one piece of work that is yours")

⚠ **Luke ruled both open questions and both are built and driven.** Two commits:
`e766adc` (the prose) and `84ddfbe` (the container and the type scale).

1. ✅ **`PLANNED_SECTIONS[].waitingOn` NO LONGER SHIPS AS PRODUCT COPY.** It was
   one field with two readers — the panel showed it to customers,
   `settings.open` reported it to developers. **Split rather than rewritten**:
   `waitingOn` is the customer's sentence, `note` is the engineering detail, and
   the clause references, symbols and both retractions all survive in `note`.
   ⚠ **The re-measurement held exactly** (16 / 10 `§` / 8 backticks / 4 ⚠ / 417
   longest), and added two things: the median was only **91** — four rows carried
   the whole weight — and the SHORTEST row was `"§2.4 column sets"`, which
   **passed the existing `length > 10` floor** and told a customer nothing.
   ✅ **Now guarded**: a `§`, a backtick, a warning glyph, bold marks, over 200
   characters, or not ending as a sentence all fail the build.
   ⚠⚠ **The old docblock said "there is no mechanical guard for prose" and that
   is TWO facts.** Whether prose is TRUE still needs a person. Whether it is
   CUSTOMER-SAFE always could have been mechanised, and nobody had.
2. ✅ **SETTINGS IS A MODAL**, using `tokens.css`'s own `.modal-*` shell —
   whose rules were already commented *"Settings modal"*. `.tabbar-v` and
   `.subtabbar` added; `.tab` was already there.
   ⛔⛔ **AND `settings` STAYED IN `panels/panels.ts`.** `surface.mjs` builds the
   panel census from `PANELS` and `release.mjs` step [6] refuses a PATCH release whose
   surface changed. **Only the render target moved.** `npm run surface` after the
   change leaves `surface.json` **byte-identical** — measured, not argued — so
   **no version bump is owed for a layout decision. The id is the contract; the
   container is not.**
3. ✅ **The flat type scale followed, because it was a SYMPTOM of the container.**
   48 of 54 at 11px is what fits in a ~260px drawer. At 820px: heading 12 caps,
   label 13, hint 12, meta 11 — `meta` deliberately smallest, because a scale
   needs a bottom as much as a top.
   ⚠⚠ **The scale existed THREE TIMES and agreed by luck** — `SettingsPanel`,
   `ProfilesSettings` and `ShortcutsSettings` each declared `label`/`hint`
   privately, and Shortcuts had already drifted to 10px twice. One
   `ui/settingsType.ts` now.
   ⛔ **`licensing/ui/LicensePanel` is EXCLUDED and must stay excluded** —
   VENDORED from `amalgative-support`, header says DO NOT EDIT HERE.
4. ✅ **Contrast was re-checked and NOT touched** — 6.76:1 worst. The finding
   died on measurement, as ruling H's did.

#### ⚠⚠ THREE THINGS DRIVING FOUND THAT READING THE SOURCE DID NOT

1. ⚠⚠ **CLOSING THE MODAL LEFT `workspace.rail.open` READING `"settings"`.**
   D11 **snapshots that field into a saved profile**, so a profile saved after
   closing Settings recorded it as the open drawer and would have reopened the
   modal on apply. The rail's own toggle always wrote both; the modal's close was
   a **second exit that wrote one**. ⚠ **The ⚙'s `aria-pressed` reads `panel`,
   not the store, so it looked right everywhere the eye could reach.** *Two
   sources of truth that agree wherever they are visible is how a defect survives
   a drive-through.* Now `closePanel()`, guarded, and re-driven.
2. ⚠ **The type fix reached `SettingsPanel` only**, so `General` — the group that
   opens FIRST — was still entirely 11px after the "fix" compiled and the suite
   went green. **A change to a shared look is not done when one file compiles.**
3. ⚠⚠ **`UNWIRED[].why` IS THE SAME DEFECT, two files away, and nothing pointed
   at it.** `ShortcutsSettings` renders it verbatim: **6 reasons carried `§`
   refs, 2 carried backticks that rendered as LITERAL BACKTICK CHARACTERS, and 5
   TITLES ended in a bracketed spec number.** Split and guarded identically.
   **A defect family is worth a sweep the day you name it.** ⚠ Two static strings
   in `SettingsPanel`'s own copy carried `§` refs too, and are rewritten.

#### ✅ AND THE DEFECT FAMILY IS SWEPT PRODUCT-WIDE (2026-08-30, `2f3658d`)

**95 clause references rendered to every user across 22 components** — and
⚠⚠ **the finding CHANGED under measurement.** It is a CONVENTION, not leakage:
`PermissionsPanel` uses the `· §N` title suffix seven times in one file and
`ActivityBar` carries one under a comment explaining the choice. **A pattern
repeated that many times is a decision**, and deleting it would have been
ruling H again.

✅ **GATED instead** — dev and beta see them, rc and release do not, on the split
`stage.ts` had already stated for panels and never applied to these. ⚠ 55 were
removable parentheticals; **40 were load-bearing** and were rewritten as plain
English with the pointer appended.

⚠⚠ **FOUR WERE INVISIBLE TO THE STATIC SCAN and were found by DRIVING with the
channel flipped to `release`** — `ActivityBar`'s reference arrives as `p.spec`,
a VARIABLE; and `blockedBy` shipped *"needs DocStore (A8), which D13 made its own
product"* — two `plan.md` DECISION IDS. **NAMING A DEFECT FAMILY DOES NOT TELL
YOU EVERY NOTATION IT WEARS.**

⚠⚠ **The guard could not fail at first.** `showSpecRefs()` read `VERSION.channel`
internally, this build IS beta, and `return true` was indistinguishable from the
real predicate. **The channel is a parameter now** — the `configLoad` lesson,
met from a new direction.

### ✅ AND THE AFTERNOON — the rest of Settings, and the vendoring that was SHELVED

⚠ **Luke asked for two more things directly and both are done** (`944f61d`):
`File ▸ Settings…`, because the ⚙ in the rail was the only way in; and the
Agent/Collaboration text, which read strangely because **seven strings carried
`§` refs, backticks or ROADMAP numbers — including ONE 203-CHARACTER PARAGRAPH
RENDERED FOUR TIMES**, once per `ai.*` row, since `unapplied` is displayed
verbatim.

⚠⚠ **Quiet hours: THE STORAGE FORMAT WAS THE INTERFACE.** `number` 0–1439 with
the hint *"Minutes after midnight, local"* — 10pm meant typing `1320`, and a
plausible `22` silently meant 00:20. New `kind: "time"`: storage stays minutes,
only the control speaks clock. ⛔ And the control switch had **no `never`
guard**, twenty lines below `surfaceFor` whose docblock describes exactly that
hazard — `kind: "time"` compiled clean and rendered NOTHING.

⚠⚠ **THE TOGGLE WAS 589 OF 599 PIXELS** (`a5c00a7`) — `.ui-toggle` is
`width: 100%`, so the name-and-hint block was squeezed to **ZERO** and rendered
its text one word per line. **It looked like a section problem and was a control
problem**: only the groups with a BOOLEAN showed it, which is why every
string-level sweep came back clean. `Toggle` had supported `inline` all along.

⛔⛔ **THE `common/` VENDORING IS SHELVED**, built and verified first. Patches
and the full ordering are in `reconciliation/`. **The strongest argument against
it was mine, made after proposing it**: `chooserDrift` had been asserting
byte-identity all along, so silent forking was already prevented and what
vendoring bought was one source of truth against a four-repo coordination cost.
⚠ **If anyone revives it: FIX CONTENT FIRST.** Had the buttons been fixed before
the move, the move stays byte-identical and there is no second wave at all.

✅ **The button fix went app-side instead and has LANDED in both** — Sequence
`6bbea87`, Redline `beb1a69`. All 18 hardcoded `className="btn"` sites become
three REQUIRED props; Sequence maps `tool` / `btn` / `btn btn-danger`.
⛔⛔ **NOT VERIFIED ON SCREEN IN EITHER PRODUCT.** Every in-app chooser call site
is inside `if (hasTauri())` and the browser builds a native `<input type=file>`,
so **no browser probe can reach that component. It wants an AppImage.**

⚠ **`chooserDrift` no longer byte-compares `FileChooser.tsx`** (`cfa3acf`), and
the reason is structural: **a file that makes claims about its own repository
cannot be byte-identical across repositories.** It says `portable.test.ts` keeps
it honest — true here, false in Redline. The three `fileDialog*` files stay
pinned; the wiring assertion stays.

#### ⚠ WHAT REMAINS, AND IT IS LUKE'S

**Are `General ▸ Profiles` and `General ▸ Shortcuts` settings, or rail surfaces
wearing a settings costume?** Zero declarative settings between them. §18.2.1
sanctions the bespoke renderer for **Licence** and says nothing of the kind for
those two. **Still unruled**, and it is the mirror image of the question asked.
⚠ **Do not re-audit the panels** — done, clean: only `SettingsPanel` authors a
setting. ⛔ **Restructuring the navigation is still ruled out by §18.2.1**, which
mandates the two-level shape deliberately shared with Redline — the move to a
modal kept that shape.

#### ⚠ DRIVING IT, updated 2026-08-30

⚠⚠ **The dev build opens on the beta LICENCE GATE and nothing else documented
it.** Scroll `.eula-scroll` to the end (the checkbox is `disabled` until you do),
tick it, then *Agree and continue*. **Acceptance persists per browser profile.**
⚠ **The Browser pane's viewport was 0×0 on 2026-08-29 and rects read FINE on
2026-08-30** — `getBoundingClientRect` returned 820×619. **Check rather than
assuming either way.** Screenshots still fail while the pane is hidden, so
measure with `getComputedStyle`.
⚠ **A `heading` style uppercases via CSS**, so an exact-case `innerText` search
for its label misses it. That cost a probe.

### ⚠⚠ WHAT IS ACTUALLY IN FRONT OF YOU, AT THE END OF 2026-08-28

⛔ **ALL FIVE ARE LUKE'S RULINGS. None is a session's to start**, and every one
is priced against the code rather than estimated.

| # | the ruling | where the analysis is |
|---|---|---|
| **A** | **Publish `0.5.0-beta.2`** — ready, `publish:dry` green, and a session **cannot** run it (no `AMED_S3_*`, no `.env`). Version paths are IMMUTABLE | item 1 below |
| **B** | **`spec.md` §8.8 — the schedule of values.** Held back from the split because **the shed patch moves it and the patch's own README forbids that**, and the README is the newer file. Record's **D7** decides it | `ROADMAP.md` 6.3a |
| **C** | **RE-PRICE D20.** §8.6 was the one-sheet ceiling's only SAME-PROJECT driver and it left for Record. The near-term case now rests on **§12.1 alone** — one driver where there were two | `plan.md` §10.5 |
| ~~**D**~~ | ✅✅ **CLOSED 2026-08-30 — THE GUARDS TRAVELLED.** Redline merged `fix/plot-drift-gate` into `main` (`9f983aa`) and our `publishDrift` went red on a CLEAN TREE, in the direction its own failure message calls *GOOD NEWS*. Redline's `lacks` list is **empty for the first time**; the pin's own note — *"frozen at the 2026-08-18 ancestor, it has not moved"* — was stale on the same event as its data, and **a pin's prose rots with its data and nobody re-reads it**. ⚠⚠ Verified by MARKER with a control: grepping Redline's `main` for the guard NAMES returned 0 for all four **and 0 for an invented control**, because those names are our labels, not source. **A negative whose control is also negative measures nothing.** ⛔⛔ **`name-mismatch` stays in Draft's `lacks` PERMANENTLY — a decision, not a backlog**: ours refused a legitimate macOS release (`<Product>_x64.app.tar.gz` carries no version token) and Draft's token rule never had the defect. Draft re-checked in the same pass and is unchanged | `src/publishDrift.test.ts`, `reconciliation/README.md` |
| **E** | **Should sessions work on a BRANCH?** Unchanged, and the hazard is at the branch level | item 6 below |
| ~~**F**~~ | ✅ **CLOSED 2026-08-29 — the context menu's second door.** Backdrop `320 → 10001`, menu `321 → 10002`, above `.uisel-popup`'s 10000 rather than level with it. ⚠⚠ **But the defect is FAMILY-WIDE and only ours is fixed: all four siblings sit at `320`/`321` against a `.tooltip` of 9000**, and Redline and Draft both believe moving `.uisel-popup` closed it. **An inline style is not in the stylesheet their guard reads.** ⛔ Telling them is done; fixing their copies is not ours | `theme/popupStacking.test.ts` |
| ~~**G**~~ | ✅✅ **CLOSED 2026-08-29 — THE FILE EXISTS AND IS GENERATED.** `../SHARED_UI.md`, at the WORKSPACE root beside `SHARED_ENV.md`, which is where `plan.md` A11/A14/D7 and most of this repo's pointers already resolved. ⚠⚠ **My first reading of that was BACKWARDS** — a pointer resolving outside the repository looks like a mistake and was the convention; the three pointing at the repo root were the wrong ones, and they are corrected. Built as an **INDEX** (which file, from where, how far apart) and **never the divergence LOG** the headers promise, because `tokens.css` has drifted by thousands of lines and a prose account of that is stale the day after writing. ⚠⚠ **The set is NINE, not eight: `mcp-server/server.mjs` sits outside `src/`, which is all the note scanned — and `ROADMAP.md` had said "nine forked modules" the whole time.** `panels.ts`'s quotation of the document and `Toggle.tsx`'s two *"recorded in"* claims are corrected in place. ⚠ **The numbers are rendered but NOT gated** — a divergence count moves when a sibling commits, and pinning one is how `publishDrift` went red on somebody else's work | `tools/shared-ui-index.mjs`, `src/sharedUiIndex.test.ts` |
| ~~**H**~~ | ⛔⛔ **WITHDRAWN 2026-08-29 — IT WAS NOT A DEFECT, AND BUILDING THE FIX WOULD HAVE SHIPPED ONE.** Filed as *"`OutputPreview` is `z-index: 60` under a comment saying the artifact goes 'over everything'"*. **The claim was read too literally** — *over everything* means over the application chrome, and 60 does cover `.menubar` (50). ⚠⚠ **`saveArtifact` opens the IN-APP chooser, and `<FileDialog />` renders at App level as a SIBLING of `<OutputPreview />` on `.modal-backdrop` (100) — so the save chooser sits above the preview BECAUSE the preview is 60.** Raising it over `.tooltip` would render that chooser underneath it, invisible, breaking artifact export. **The fix is where the finding died; price it before believing it** | `theme/popupStacking.test.ts` |

⚠ **AND TWO THINGS ARE SITTING FINISHED, WAITING ONLY ON A PUSH:**

- **`Amalgative Build` has ONE LOCAL COMMIT** (`docs:` — `Manage`→`Sequence`,
  `Editor`→`Redline`), applied from Record's verified patches after checking the
  repo was quiet. ⚠⚠ **Its suite could NOT be run — `vitest: command not found`,
  no `node_modules`, only a lockfile** — so its handoff's *"3,867 tests green"*
  is not reproducible there today. **Not pushed; the push is Luke's.**
- **Draft's one-line patch still applies and was NOT applied** — Draft has a live
  session. ⚠⚠ **Its state MOVED on 2026-08-29: the `i18n` work is now COMMITTED
  (`38aa123`), and what is uncommitted there now is `NEXT_SESSION.md` and
  `STATUS.md`.** Still live, still **hand it; do not write there.**

✅ **AND THE WARNING OWED TO RECORD IS WRITTEN — `reconciliation/record-sweep-warning.md`.**
`sweep.mjs --write` renames the licensing role: `Editor` is a **ROLE** here —
*"holding **Editor rights** or above consumes a seat"* — and it is capitalised,
so the tool's capitalised-only rule does not protect it.

⚠⚠ **AND MEASURING IT INVERTED THIS PARAGRAPH'S OWN CLAIM.** It said `support`,
`Draft` and `Redline` *"are unswept and **may carry** the same vocabulary"*.
**Measured across every `.md` the tool walks in all seven checkouts: all three
carry ZERO.** The three genuine role usages are **all in Sequence** — the one repo
already swept by hand. ⚠⚠ **And the sharper half: the tool's safety model cannot
express the fix.** *Skip the line whole and report it* is LINE-level, and
`spec.md` §16.4's superseded row holds **both meanings in one line** — a product
reference that SHOULD rename and a role that must not. **No per-line decision is
right.** ⚠ `--check` named only the ONE protected line; every role corruption sat
silently inside its *"11 lines would change"* count. **Demonstrated on copies.**

8. ✅ **DONE 2026-08-28 — THE SPLIT WITH `Amalgative Record` IS APPLIED**, and it
   is the largest change to what this product IS since the rename. See the
   section above for the seam, what moved, and the two things it leaves open.
   ⚠⚠ **What is genuinely OPEN out of it, and both are Luke's:** `spec.md`
   §8.8's schedule of values, **held back** because the shed patch and its own
   README disagree about whether it may move (Record's **D7**); and **re-pricing
   D20**, whose nearest driver left with §8.6.
   ⚠⚠ **`ROADMAP.md` Phase 6+ IS A DIFFERENT SHAPE NOW — READ THE TABLE. No
   figure for it is written here.** ⚠ **This sentence carried two counts when it
   was first written**, in the clause whose whole point is that no count belongs
   in it — **the third recorded instance of that exact failure in this repo, and
   the second by an author who had just written the rule down.** It was caught on
   the diff, not while writing. **The rows that remain are not the ones that were
   biggest yesterday, and that is the part worth carrying.**
   ⚠⚠ **The roadmap half was NOT in the patch and had to be written.** The patch
   touches `spec.md` only, and *"a section that prices work already done reads as
   a debt still owed"* is this repo's most expensive documented failure — a
   roadmap still costing shed work is that failure exactly. **If a spec section
   moves, its status row moves in the same commit.**

---

## ✅ THE LIVE DOCUMENTS WERE READ END TO END ON 2026-08-28 — read this before writing one

**60 claims checked, 26 false**, across two passes by a session that had written
none of these documents. **Thirteen were in `plan.md` alone** — more than every
other live document combined. ⚠⚠ **Three of the twenty-six were found only
because a claim I had reported as CHECKED AND CLEARED turned out to be false** —
see `HANDOFF.md`; it is the sharpest thing the day produced. The full record and
the denominators are there too. What changes how you WRITE from here:

- ⚠⚠ **THE APP WAS DRIVEN 2026-08-28 — NEAR-NULL, zero defects**, and **THREE
  INSTRUMENTS FAILED WITH ME.** `__sqGantt.boxes.current` is a **`Map`** and
  `Object.keys` on it returns `[]`; `scrollLeft` is an INTEGER and bar geometry
  is sub-pixel; and `sheet.baselines` is an **ARRAY**, so `Object.keys(...)[0]`
  gives you the INDEX and not `bsl_…`. ⚠⚠ **That third one made a working
  announcement read *"not baselined"* on a row fourteen days late — it looked
  exactly like a FIELD WITH NO WRITER.** Ninth control to fail with me in this
  repo's record. **Prove the instrument before believing a negative.**
- ⚠ **`.claude/launch.json` is NOT in any scope list** — it still said `manage`
  on 2026-08-28, four days after the rename, and `preview_start` took that name.
  ✅ Fixed. **When something renames, sweep the config a session TYPES, not only
  the code it reads.**
- ⚠⚠ **THE LIVE-DOCUMENT SET IS SEVEN, and it gained one on 2026-08-28:**
  `NEXT_SESSION.md` (above its boundary), `NEXT_SESSION_PROMPT.md` (**all of it —
  it has no boundary**), `HANDOFF.md`'s `▶` entry, `keymap.md`, `plan.md`,
  `RELEASE.md`, and **`NEXT_SESSION_LOCAL.md`**, which had never been in any
  sweep's scope and was more accurate than three that had.
- ⚠⚠ **`plan.md` now CLASSIFIES every `##` section** — `PERMANENT` / `LIVE` /
  `RECORD` — in a table in its header, gated by `src/docSections.test.ts` both
  ways. **Add a section, add its row.** ⚠ It is not a boundary, deliberately:
  `plan.md` is TOPICAL, so its records are interleaved, and §2's decisions are
  permanent rather than either current or historical. **Do not try to convert it
  to `NEXT_SESSION.md`'s single line** — that was measured and rejected at ~970
  lines of movement.
- ⚠⚠ **THE SIBLING GREP MUST SEARCH THE CLAIM, NOT THE STRING.** *"A retraction
  is a search-and-replace"* is necessary and **not sufficient**: a phrase-grep
  cleared one copy correctly and MISSED another saying the same thing in
  different words, then reported the class closed. **The false sense of coverage
  is worse than not grepping.**
- ⚠⚠ **READ YOUR OWN DIFF AS A SEPARATE STEP — it caught seven more, and TWICE
  the same way**: a figure written into the sentence whose point is that no
  figure belongs there, in consecutive passes, by the author who had just written
  that rule down. ⚠ Also watch for a DURATION (*"for four days"*) where a date is
  wanted, and for a POSITIONAL pointer — the one kind a reorder silently breaks.
- ⚠ **A section that PRICES work already done reads as a debt still owed.**
  `plan.md` §10.6 carried four jobs and three deadlines for a rename that had
  shipped in eight commits, and said *"nothing was renamed"*. **Nothing in a plan
  compiles**, so no gate can disagree with one.

---

## ⛔ THREE SECTIONS OF amalgative.com ARE 404 LIVE — and it is NOT a build fault

**`/docs/`, `/software/` and `/legal/acknowledgements/` return 404 on the live
site.** Measured 2026-08-26 by the Redline session. **The root serves fine.**

⚠⚠ **DIAGNOSED: A DEPLOY GAP, NOT A BUILD GAP** — and those are
indistinguishable from outside, which is why it is worth having written down.
`node tools/deploy.mjs --manifest` in `amalgative.com` is READ-ONLY and lists
all three, 112 files, with both pre-deploy checks passing. ⚠ **The repository
root IS the docroot** — there is no build step producing a `dist/` — so the
files are correct and have simply never been uploaded. The commits are on
GitHub; nothing has rsynced them to the server.

⚠⚠ **`/legal/acknowledgements/` is DISPLAYED AS LITERAL TEXT** in Redline's
help dialog and cited in **EULA §10** as where the open-source notices live, so
a tester following either lands on a 404. **That is materially worse than a
broken link.**

⚠ **Luke deploys this, not a session** — publishing to a live site is his call.
`node tools/deploy.mjs --rsync --dry-run`, in `amalgative.com`, shows what would
change first. ⚠ The
tool NEVER deletes on the server, deliberately, so the old `/software/manage/`
and `/support/editor/` redirect stubs will coexist with the new paths rather
than replacing them — which is what links already in the field need.

## ⚠⚠ You are probably not the only session in these repositories

On 2026-08-19 **three** sessions worked across this family at once, and it cost
real time until each of us started verifying instead of reacting. In one hour:
a branch was pushed under another session's name, a commit landed on someone
else's branch and was read as misplaced when it was in flight, two sessions
disagreed three times about whether a line was still in a file, and every state
report exchanged was stale by the time it arrived.

**Assume any report you are handed — including from a peer session — describes a
commit that has moved.** The habits that worked:

| | |
|---|---|
| `git log -S "<exact phrase>" -- <file>` | settles "is that line still there" in one command. Reading the file tells you the state, never which commit changed it |
| `git merge-base --is-ancestor` | tells in-flight from misplaced. A commit on someone else's branch is as likely to be heading where it belongs as to be lost |
| Check the file's mtime and `git status` in the sibling repo | before writing into it. Do not edit another session's tree; hand them a patch and let them apply it |

## Registry

`amalgative-support/site/status.json` is the single source of truth for what
exists, and the site cannot describe a feature that is not in it.

⚠⚠ **THE KEYS ARE `sequence.*` NOW, NOT `manage.*`** (and Redline's are
`redline.*`), as of 2026-08-26. The docs content directory moved with them:
`site/content/sequence/`. ⚠ **Do not copy that number either** — measured
2026-08-26 after the folder rename it is **95 verified, 0 failed, 0
unverifiable**, and `check.mjs` clean at 47 pages.

⚠⚠ **`repo` AND `dir` ARE DIFFERENT FIELDS AND MUST NOT BE MOVED TOGETHER.**
`repo` is the GitHub name; `dir` is the LOCAL folder `verify.mjs` joins against
the workspace root. ⚠⚠ **`dir` IS NO LONGER UNIFORMLY STALE — Sequence's and
Redline's folders BOTH moved on 2026-08-26, Draft's and Server's did not**, so
the field has to be read per product now rather than assumed. **A wrong `dir`
sends that product's features to `unverifiable`, which is NOT a failure** — so one product's claims go silently
unchecked while the rest keep the run green and exit 0. ⚠ `amalgative.com`'s
`build-pages.mjs` has the same split in `APP_DIR`, and it is worse there: it
fails by SKIPPING a page with a message blaming the *other* repo for not having
run a build.

⚠ `amalgative-support` works on the long-lived branch
`claude/amalgative-docs-website-amxuvu`, **not `main`**. ⚠⚠ **`amalgative.com/docs/`
is BUILD OUTPUT** — authored in `amalgative-support/site/content/` and copied by
`sync-docs.mjs`, which does `rmSync` first. Editing it there is discarded.

⚠⚠ **Do not copy a count out of this file.** It has carried stale ones twice.
`node site/verify.mjs` in `amalgative-support` prints the tally AND checks every
claim in one command, and it cannot be out of date. At the end of 2026-08-20 it
read 84 shipped / 8 partial family-wide, with the **W3 gate at 3 still to close
and none of them Sequence's**.

⚠⚠ **An entry describing an output defect is the one most likely to be fixed
without anybody rereading it.** `sequence.plot`'s gap still said "Latin-1 only,
Polish loses eight of its nine accented letters" for two commits after that was
false, on the published page, and `verify.mjs` reported everything substantiated
because the entry carried no `absent` probe.

⚠ `not-planned` went from ZERO to three that day. See `HANDOFF.md` for why the
obvious way of finding refusals — sweeping `ROADMAP.md`'s *Beyond* list — yields
none, and would have invented them.

⚠⚠ **`absent` and `evidence` are not interchangeable, and it is easy to get
backwards.** `evidence` requires a symbol to be PRESENT and fails when it goes
missing; `absent` requires it to be ABSENT and fails when a gap claims something
the tree now contains. `absent` therefore means nothing on a `shipped` entry. And
an evidence grep must name the symbol that CLOSED the gap — one that existed
throughout the partial period passes in both states and watches nothing.

⚠ **The partial count went from 1 to 8 on 2026-08-19 and that is the registry
getting more honest, not the product getting worse.** Six §12 entries were
registered `shipped` off a real exported symbol, and the state was never weighed
against `ROADMAP.md` rows 5.1–5.5, which were already 🟡 with their gaps written
down. The answer existed in this repo and nothing asked.

⚠ Some entries now carry `absent` probes — the mirror of `evidence`, checked at
publish time, which fail when a gap claims something the tree now contains. They
caught a live staleness the same day. **They cover roughly half the gaps and
never will cover the rest**: an absence that arrives as a new FILE or a new
SYMBOL can be guarded; one that arrives as a BRANCH inside an existing function
cannot, because nothing acquires a name.

## ⚠⚠ The defect families, and the instruments that find them

⚠ **Reference, not a queue** — the queue is *What is next* at the top. Rewritten as
one pass at the end of 2026-08-23; `HANDOFF.md`'s `▶` entry carries the detail.

⚠⚠ **The blind spots are the useful half of the table below — they are where the next
finding is.** Every instrument here found something, and every one has a blind spot
another instrument had to cover.

### ⚠⚠ ONE defect family: something is specified, something is built, they do not meet

Every change on 2026-08-20, -21 and -22 came from it. **Five shapes, and the
newest two are the ones with no sweep yet:**

| | |
|---|---|
| **1. A field with no writer** | The known one. Sweep: every zod field, for a reference outside its own declaration |
| **2. A value with FEWER CONSUMERS than its clause names** | **Still the richest.** The value HAS readers, so it looks alive; it is the CLAUSE that has none |
| **3. A rule enforced at ONE DOOR and not the other** | ⚠ Two variants found since: **two HALF-VERBS wearing one name** (`clearFilter` cleared the search, `ViewsPanel`'s button cleared the filter, neither cleared both), and a rule with **one hand-written consumer** where the clause states it generally (§18.3) |
| **4. A PARTIAL VERB** | The description promises a resulting STATE and the handler touches one of the fields that produce it. ⚠⚠ **Cannot be a grep** — measured: the two obvious heuristics flag 75 and 98 of the actions |
| ⚠⚠ **6. A MODIFIER SILENTLY IGNORED** | The key falls through to the UNMODIFIED case and does THAT — **reporting success while doing the wrong thing**, which is worse than a dead key. ⚠⚠ **Fixing the class is when you introduce another instance**: an hour after removing four I added `case "PageUp"` with no `mod` guard. `if (mod) break;` is how "this chord is not implemented" is said |
| **5. A DUPLICATED definition** | The same question answered in two places, one of them wrong. ⚠⚠ **A predicate sweep sees EXPRESSIONS, never a data structure assembled the same way twice** — which is how the grid's key map survived one by an hour |

### ⚠⚠ The instruments, and what each CANNOT see

**The blind spots are the useful half — they are where the next finding is.**
Full table in `HANDOFF.md`.

| Instrument | ⚠⚠ Blind to |
|---|---|
| `UNWIRED` re-read, checking each named MECHANISM | **A MISSING entry.** `keymap.md`'s Views table had six rows; the list knew four |
| Partial-verb pass over the actions | Being a grep at all |
| Duplicate-predicate pass (`is*`/`has*`, read the body, grep the expression) | A duplicated `Map` BUILD |
| Spec-clause pass 3 — adjacent SENTENCES | A clause split across a PARAGRAPH break |
| Spec-clause pass 4 — adjacent PARAGRAPHS in a section | A clause spanning a SECTION boundary; surfaces named in words off the list |
| **Spec-clause pass 5** — the same SUBJECT enumerated in two DIFFERENT sections, sets differing. **RUN: 0 findings from 5, and only 5 subjects qualify at all** | ⚠⚠ A subject the spec enumerates ONCE and the CODE contradicts — this compares spec to spec. ⚠ Two failures worth carrying: `spec.md` is HARD-WRAPPED, so a pattern excluding newlines matches almost nothing and reports a clean document; and the subject must have its VERB stripped, or *"Legend blocks show"* and *"Legend blocks are generated"* become two keys that never compare. **A PLANTED contradiction went straight past until both were fixed** — re-finding the known positive proved only that extraction worked, not that the cross-section comparison did |
| **Silently-ignored-MODIFIER sweep** — for each key the grid handles, does `keymap.md` specify a MODIFIED variant the handler never reads? | ⚠⚠ Only keys the grid ALREADY handles. **A modifier on a key with no `case` at all is invisible to it** |
| **Exclusivity-claim sweep** — comments asserting "the only" / "nothing else" about a NAMED symbol | ⚠⚠ Claims naming no symbol. ⚠⚠ **RE-COUNTED 2026-08-23 and the old figure was wrong: 168 blocks → 43 LIVE and checkable, of which 22 resolved and 19 LEFT** (not 17). The filter that matters is *the symbol must be in the CLAIM SENTENCE, not the block* — anywhere-in-block gives 123 — **and past-tense narrative must be dropped**. ⚠⚠ **THE POOL IS EXHAUSTED OF THE COUNTABLE KIND: the last EIGHT consecutive checks HELD, and roughly zero is the honest expectation from the remaining 19.** The early finds were COUNTS and CALLER claims (*"both consumers"*, *"the one caller"*), which rot because code is added beside them; what is left is claims about a DESIGN, which do not. ⚠ **Filter for a NUMBER or a named CALLER to get the yield without the tail.** ⚠⚠ **5 of 22 checked are FALSE.** Four were true when written and went stale over WEEKS; ⚠⚠ **the fifth was stale within HOURS, invalidated by its own author** — the correction was APPENDED as a new comment block instead of EDITING the old one, so the file stated the falsehood FIRST. **When a comment goes stale, EDIT it.** ⚠ A general grep-guard for that class was prototyped and REJECTED (loose finds noise, tight misses the known positive) — do not build it twice. ⚠⚠ **The four `chooserDrift` chooser files are OUT OF SCOPE: they are byte-identical to Editor's and their claims describe EDITOR** (`pickDrawing`, `CommandSession` exist in neither this tree nor this product) — checking one here is a category error and correcting it BREAKS the drift test — a COUNT in prose (*"both"*, *"the one caller"*) is the most perishable kind, and ⚠⚠ **both new guards matched their OWN explanatory comment first: exclude comments FIRST, and pin FILES not line numbers**; `git log -S` dates both sides and changes the wording of the correction |
| ⚠⚠ **Two-door SET comparison** (2026-08-23) — for a rule with two entry points, is there an assertion naming BOTH? **RUN: 2 findings** | ⚠⚠ **THIS PRODUCT HAS THREE DOORS.** `MENUS` is the menu BAR only; the grid's and the Gantt's context menus are separate, which produced a false positive on `row.insert`. ⚠⚠ Only where both doors are DATA — a hand-written door has no set to extract (§18.3's shape). ⚠ Assert BOTH directions; a subset check passes while either defect is true |
| ⚠⚠ **Three-door variant check** (2026-08-23) — every chord bound with `args`, against the menu bar, both context menus and the panels. **NOW A GATE** | ⚠⚠ **DIRECT MANIPULATION is a door and no grep sees one** — a gutter caret, §3.2's fill handle, a row drag (which dispatches `row.move`, a DIFFERENT NAME from `row.moveUp`). ⚠⚠ Asked the broader question — *"every bound command has a clickable door"* — it reported **live code as dead**, five of the names already recorded as a prior sweep's false positives. **Variants only** |
| ⚠⚠ **Schema vs handler** (2026-08-23) — every `register({})` whose handler errors on a condition testing a PARAM the zod also constrains | ⚠⚠ A CROSS-FIELD rule or a test against RUNTIME STATE, neither of which a schema can express — that is 15 of its 17 hits. ⚠⚠ **Its first version missed the KNOWN POSITIVE and reported 19 plausible candidates**: a non-greedy regex cannot span the nested parens in `!isCreatable(to as ColumnType)`, so it skipped every guard containing a function call |

⚠⚠ **The strongest single signal: a helper with ZERO callers.** The rule exists,
is documented, and is bypassed. Two of 35 predicates had none; both were findings.

⚠ **Every sweep must re-find a known positive first**, or it is broken and you
cannot tell.

⚠ **Coverage from the PRODUCT, never a regex**: a regex over `register({`
undercounts, because a block of the actions is generated by one `panel.${id}`
loop that no regex sees. ⚠⚠ **A figure stood here — *"190 actions"* — and was
stale by 2026-08-28, while the release-gate paragraph at the top of this file
carried the right one.** The count lives in `surface.json` and `npm test` checks
it. **No figure belongs here.**

### ⚠⚠ The one thing to internalise: THE ANSWER WAS ALREADY IN THE TREE

Three times on 2026-08-22 a surface had the right answer while another got it
wrong — `Toolbar.tsx` on what "filtering" means, THREE surfaces on whether
applying a view is undoable, and `legend()`'s **own doc comment** demanding a
note the code beneath it did not emit. **A doc comment is not a consumer.**

**When a description or a rule looks wrong, look for the surface that already
says it right.** It is usually there, and it settles the question without a ruling.

### ⚠⚠ How to reach any state — no display, no Tauri, no cargo

- **The app**: `window.__sqStore`, `__sqResourcePool`, `__sqWorkspace`,
  `__sqComments`, `__sqPerms`, `__sqHistory`, `__sqOutput`, `__sqKeys` are
  exposed in the dev build. **No cell editing, which the harness cannot drive.**
- ⚠⚠ **`__sqGantt` (2026-08-26) — `{ boxes, canvas }`, and it is the ONLY way to
  drive a bar.** The Gantt is a CANVAS with no DOM to hit-test, and FOUR attempts
  to find a bar from the raster all failed and all looked like a broken product: a
  `y` between row bands picked up a LINK LINE, a colour filter found only the red
  summary bar, a min-to-max extent measured labels and arrows, and the widths it
  did report were wrong by 5×. `boxes.current` is the map the component itself
  hit-tests with — `x`/`width`/`y`/`height` per row id, in CANVAS coordinates —
  and `canvas.current.getBoundingClientRect()` turns them into client ones.
  ⚠ `probe()` measures against the BODY canvas, which IS `bodyRef`; there are two
  canvases and the header is the other.
  ⚠⚠ **Stub `window.confirm` before dragging.** A drag on a bar's MIDDLE is the
  `move` zone, which asks through it, and that HANGS the renderer under automation.
- **One component**: an untracked `probe-*.html` + `.tsx` at the repo root
  mounting it with stubbed props, measured with `getBoundingClientRect` /
  `elementFromPoint`, deleted within the minute. ⚠ Import `src/theme/tokens.css`.
- ⚠⚠ **Check what the gate GATES.** `FileChooser` sat for days as "desktop only,
  `DISPLAY=:96`". `hasTauri()` governs how the dialog is INVOKED, not how it lays
  out, and `fs` is a PROP.
- ⚠ **Read the CELL, never `document.body.innerText`** — a resource name was on
  screen in the PANEL while the grid cell beside it was empty. Row =
  `elementFromPoint` on a known cell, then `.parentElement.parentElement`;
  **child 0 is the gutter**.
- ⚠ **A DOM dispatch SKIPS hit-testing**, so `elementFromPoint` is the step that
  matters. The converse holds: a dispatched event BUBBLES, so a NEGATIVE is sound.

### ⚠⚠ A ruling can change the COST by an order of magnitude — ask

`Esc`'s "clear selection" had two readings. **Select nothing**: typed for
(`select(null, null)`) and called by nothing, so `edge()` and the other 60 users
of `rowIndex` would index `rows[-1]` — a hardening job across `Grid.tsx`.
**Collapse the rectangle**: one line, because `select` already resets the anchor.
§3.1 supports the second ("Shift extends the rectangle; without it the anchor
resets"). ⚠ **Price both readings before building either** — the difference was
not taste, it was the whole job.

### ✅ `plan.md` §5 is ENFORCED **and RECONCILED** — `model` depends on NOTHING

*"Enforced by lint, not by good intentions"* was **false**: no script, no config,
no test. `src/architecture.test.ts` enforces it now, over a table that documents
what the code actually does.

⚠⚠ **`MODEL_REACHES_UP` is EMPTY as of 2026-08-23** — it held **7** files that
morning. §5's sharpest clause is true for the first time since it was written.

⚠⚠ **The method is the transferable part: split crossings by WHAT IS IMPORTED,
never count files.** The count said *"7 violations"*. The split said **4 took a
module with no dependencies of its own, 2 took a vocabulary CONSTANT, 1 took
behaviour that turned out to be string work over a cell.** ⚠⚠ **There was no real
inversion at all — seven "violations" were seven MISFILINGS.**

⚠⚠ **Not one departure was noticed by a human**: the STALE-ENTRY half of the guard
named every one, in four steps. **An exemption list is never checked in the
shrinking direction unless something checks it.**

⚠⚠ **THE LAYER GRAPH HAD SIX CYCLES and §5 calls itself a LADDER. ALL SIX ARE
CLOSED — `LAYER_CYCLES_ALLOWED` IS EMPTY, and the guard checks it BOTH WAYS.**
⚠ This line read *"FIVE ARE NOW CLOSED; `state↔store` IS THE ONLY ONE LEFT"* for
several hours after `state↔store` closed: **the queue table was updated and this
sentence was not.** One fact, two places, one of them stale. A guard written for ONE
(`render↔output`, found by hand) named five more nobody had looked for. ⚠⚠ **The
claim that three of them were `ui/common/` and one move closed all three was
WRONG: that move closed TWO.** The third, `conductor↔ui`, was
`ui/panels/panels.ts` and needed **a second, different move** — to `src/panels/`.
⚠⚠ **Two errors, one after the other: first counting CYCLE NAMES instead of
splitting by what is imported, then reading *"cannot sit in `model`"* as *"cannot
move"*. A ruled-out home is not no home.** ⚠ `conductor↔render`
✅ `output↔render` and `conductor↔render` are **CLOSED**. ⚠⚠ The second was a
**PHANTOM created by closing the first** — `arrange` was the conductor's only render
import — and **only a STALE-PERMISSION guard found it**, a half `ALLOWED` did not have
until now. ⚠⚠ **`state↔store` CLOSED 2026-08-24, and this line went on calling it
GENUINE — *"no move closes it"* — until 2026-08-28.** The first half was
true and the conclusion was wrong: it took TWO ARGUMENTS rather than a design
change, because `createSheetBridge` already took a structural `StoreLike` and was
never coupled at all. ⚠ **The retraction reached the dated record below and not
this sentence** — which is this file's own rule, that a retraction is a
search-and-replace, failing on this file.

⚠⚠ **Moving code and leaving the rule LOOSE records nothing** — the cycle guard
reads the ALLOWED TABLE, not the imports, so the suite was green until `render`
was removed from `output`'s row. Then the guard's STALE half named the dead
exception within the hour. **Build the shrinking-direction half of every
exemption list.**

⚠ **The other 23 crossings STAND, deliberately**: 14 are the rule being SILENT (it
names 6 of 17 directories, so `render → store` was never forbidden by anybody's
decision) and 7 are `ui/common/`, a vendored library. ⚠⚠ **Re-measured: 30
crossings across 14 pairs, not 27 across 12 (⚠ **22 across 12 by the end of the day**, after the moves)** — and count FILES per pair, not
import statements (39 by statements).

⚠⚠ **THIS ENTRY WAS STALE AND IS CORRECTED 2026-08-23.** It read *"the unclaimed
follow-on: four modules under `ui/` are React-FREE data — `panels.ts`, `menus.ts`,
`viewSurfaces.ts`, `fileDialogRequest.ts` … moving them below `ui/` closes most of
that crossing"*. **All four are settled and two were settled before it was written:**

| Module | Settled |
|---|---|
| `menus.ts`, `viewSurfaces.ts` | ✅ **MOVED to `model/` on 2026-08-22** — `state → ui` is gone |
| `fileDialogRequest.ts` | ⚠ **STAYS** — vendored, byte-identical to Redline's, and two guards refused the move |
| `panels.ts` | ⚠ **STAYS** — it gates by LICENCE STAGE, so it cannot sit in `model` |

⚠⚠ **A "follow-on" that names work already done is worse than no note at all** —
it reads as a debt still owed, and the next session spends its first hour
rediscovering that three quarters of it is settled. ✅ **The move it pointed to —
`ui/common/` as a whole out from under `ui/` — LANDED 2026-08-24**, and closed
TWO layer cycles rather than the THREE this file claimed in three places. ⚠⚠ **A
note that names the right work with the wrong PRICE is the next-worst thing**: it
survived because nobody split the count against the imports, while the split sat
in `architecture.test.ts` and `plan.md` the whole time.

⚠ **Count type-only imports separately or the number is wrong**: `import type`
is erased at compile. Counting them turned 27 into 46 on the first pass.

### ✅ CLOSED, and DEAD ENDS — recorded so nobody re-chases them

⚠ **The open queue is *What is next* at the top of this file.** What follows is the
opposite: things that LOOK open and are not. ⚠⚠ **A note naming work already done is
worse than no note — it reads as a debt still owed**, and one in this very file sent
a reader after three modules that were already settled.

| | |
|---|---|
| ✅ **`barOverrides` does NOT belong on the seam — checked 2026-08-22** | D21's note said it "could use the same seam". It cannot and should not: `sheetBacked` is keyed by **(row, column)** and returns cell TEXT, while `barOverrides` is keyed by **row** and carries bar FORMAT. ⚠ And it is already correctly factored — ⚠⚠ **FIVE call sites across FOUR files — plot, ScheduleView, Gantt ×2 **and the GRID** — go through one shared `resolveFormat`. The enumeration here said "four... Gantt ×2" and OMITTED `Grid.tsx`, which is the main surface of the product. ⚠ **WRONG WHEN WRITTEN, not stale**: the grid gained `resolveFormat` on 2026-07-27 (`dd98a2b`) and this note was written 2026-08-20, three and a half weeks later. The CONCLUSION holds and is strengthened — everything really does go through one resolver — it is the COUNT that was never true**. **D21's remaining generality is closed as a non-item** |
| ✅ **The THIRD register exists** (2026-08-22) | `HANDLED_ELSEWHERE` in `keys/defaults.ts` — chord → WHERE, never chord → why, because a LOCATION is checkable and prose is not. A test greps each named file for the key it claims to handle. ⚠⚠ **Classifying every chord found §3.1's NAVIGATION missing entirely** — and it is BUILT now: `Home`, `End`, `Mod+Home`, `Mod+End`, `PgUp`, `PgDn`, `Space`, `Shift+Space`, `Mod+Space` did nothing when pressed. ⚠⚠ **And `Mod`+arrow was worse than dead**: nothing bound it, so it fell through to the plain arrow case and moved ONE cell — **a modifier silently ignored REPORTS SUCCESS while doing the wrong thing.** Excel's edge rule now, in `render/grid/navigate.ts` |
| ⚠ **The full `keymap.md` coverage parse is STILL a design job** | Now with evidence: the document has three table shapes whose second column is not a chord, writes "arrow" as a WORD meaning four keys, and carries aliases, ranges and annotated cells. **It needs per-table judgement, not a bigger regex.** ⚠⚠ **I got the arrow families WRONG twice before getting them right** — first "unhandled" (`Shift`+arrow always worked), then "does nothing" (`Mod`+arrow did the UNMODIFIED thing). ⚠⚠ **CHECKING a mechanism means READING it**: the switch's case labels delegate to a helper, and the helper is where modifier handling lives or does not |
| ✅ **`Mod+Shift+L` bound** (2026-08-22) | §3.4's Toggle filter suspends and restores. ⚠⚠ **`keymap.md` settled the meaning**: it sits on the row above *Clear all filters*, so it cannot clear. ⚠⚠ **A separate field, not a flag** — a suspended filter is simply ABSENT, so no consumer changes; a flag would need every reader of `view.filter` to learn it and one forgetting means the sheet narrows while the toolbar says it does not |
| ✅ **BOTH "recorded, NOT acted on" items are CLOSED** (2026-08-23) | `column.convertType`'s zod now matches `column.insert`'s, and the collapse menu offers all nine levels off a shared `COLLAPSE_LEVELS`. ⚠⚠ **Both survived because each door had a green test of its OWN consistency and nothing compared the two.** ⚠ `COLLAPSE_LEVELS` lives in `keys/`, NOT beside `collapsedForLevel` in `model/row.ts`, because §5 gives `keys` no dependencies — **the architecture test refused the obvious home, and was right** |
| §4.1's per-ROW calendars; pickers for `contact` and `symbol` | unchanged. ⚠ `symbol` has no vocabulary anywhere, so offering one means inventing scope |

⚠⚠ **THE WHOLE SECTION ABOVE WAS RE-VERIFIED AGAINST THE TREE, 2026-08-24 —
EIGHT claims checked, SEVEN held, ONE was false.** The false one is the
`resolveFormat` COUNT above, and it was **wrong when written rather than gone
stale**. ⚠ Held: no MSP/P6 exporter (`mspXml.ts` is IMPORT-only), `symbol` has no
vocabulary, `HANDLED_ELSEWHERE` exists with its test, `Mod+Shift+L` is bound to
`view.toggleFilter`, `COLLAPSE_LEVELS` is only in `keys/`, `barOverrides` is
`z.record(RowFormatSchema)` keyed by ROW, and §4.1's per-row calendars are still
unreachable. ⚠ **A near-null with one finding, and the finding was the COUNT** —
exactly what this file predicts about counts in prose.

⚠ **Dead ends, recorded so nobody re-chases them**: §17.4's fidelity clause and
§17.3's opaque columns both concern MSP/P6 EXPORT, and **there is no MSP or P6
exporter** — only csv, ics and xlsx. §6.2 rules that relationship TYPE "does not
get the visual budget", so §12.9's missing legend entry is deliberate.

⚠⚠ **Sequence has NO unsorted W3 partial left.**

## ⚠⚠ Read this before touching what it describes

### ⚠ A refusal was recorded and reverted the same day (2026-08-18)

Schedule interchange was struck from `ROADMAP.md` and registered `not-planned`.
The ruling had scoped it out of the **beta**, not the product: `spec.md` §17
specifies it in full and §17.2 argues for it on principle — *"export is not a
retention hostage."* It reached the published roadmap page before it was caught.

- **`ROADMAP.md` is STATUS ONLY.** The scope is `spec.md` and `Feature_list.md`.
- **Read the spec before recording a refusal.**

### ⚠⚠ `sequence.exportSchedule` and `file.exportSchedule` are DIFFERENT FEATURES

The registry key `sequence.exportSchedule` is the **data** export — CSV, ICS and
XLSX are all built, and the entry is `partial` only because §12.11 asks for a
subscribable calendar FEED and what ships is a file. The menu action
`file.exportSchedule` is §17's **interchange**, which the registry calls
`sequence.scheduleInterchange` and which is deferred and unbuilt. **Grepping `exportSchedule` lands you in whichever you did not
want**, and they sit at opposite ends of shipped-to-deferred.

### ⚠ The menu hides what it cannot do

`MenuBar.tsx`'s `withBuiltOnly` drops items whose action is not registered,
outside a dev build. `menuActions.test.ts`'s `GREYED` list names them all and
**fails the moment you register one**, telling you exactly which to remove — it
did that twice on 2026-08-19.

### ⚠ Every CI run is RED and the code is fine

Re-confirmed 2026-08-19: runs `32300117004`, `32298525049`, `32297269274` all
"failure" at **5 seconds**. GitHub Actions refuses to start any job —
*"recent account payments have failed or your spending limit needs to be
increased."* **A job that never started shows the same red ✗ as one that ran and
failed.** The tells are the duration (3–6s) and `gh run view <id>`. Do not debug
a green codebase. `workflow_dispatch` is on every workflow, so the gates re-run
without an empty commit once billing is sorted.

## House rules this codebase actually follows

### The one that found everything on 2026-08-19

> **Break the thing the guard guards, and confirm the guard says so.**

⚠⚠ **And when a guard does NOT fire, suspect the BREAK before the guard.** Twice
on 2026-08-19 a guard looked dead and was fine: once the breakage patch injected
its quote through `escapeXml` and never reproduced the defect at all. A revert
that does not reproduce the bug proves nothing in either direction.

⚠⚠ **THREE times on 2026-08-22, and every one was MY INSTRUMENT pointing at the
subject** — a sentinel that could not move, a case that could not discriminate,
and an element that could not change. **Get a baseline that CAN change, and prove
it can, before believing a negative.** The third: `Ctrl+1` read as doing nothing
because the CANVAS was measured and the PANE carries the ratio; the control
(`Ctrl+,`, same window listener) proved the instrument live. The first two, both
GREEN tests: One asserted something true that distinguished nothing — a `"Zone 1"`
sentinel cannot tell a copy from a series, because `detectSeries` needs TWO
samples to find a step, so a lone text or numeric value copies through both
paths; **a DATE is the only value where one sample implies a step**. The other's
comment claimed "a one-column range spanning many rows" while the case it ran
used ONE row, where `1 × 1` is not greater than one either way. **A test's prose
is not evidence about the test**, and neither fault was visible by reading —
breaking the subject is what separated them.

**Five instrument failures in one day**, across three sessions, every one
producing output that looked like a finding about the subject: a drive's regex
that omitted three menu names; a matcher rebuilt from the list it was checking;
a `Math.max` over rects that were not all spines; a `verify.mjs` assertion
conditioned on presence; and a gap verified by printing its first 150 characters
while the duplicated clause sat at 160. **A prefix is to a string what a green
suite is to a change nothing exercises.**

### Look at the OUTPUT, not the log

⚠⚠ **Re-proved on 2026-08-19 (late), and it found two SHIPPED defects at once**:
every SVG containing a gradient was invalid XML (two `fill` attributes on one
element — so PNG export failed outright and the preview drew the bar as an empty
outline), and a `dots` pattern painted nothing in any plotted artifact while
drawing correctly on the canvas. Both had shipped for weeks. **The markup was
impeccable and every grep for the ramp, its stops and its reference passed** —
the defect was in the document's SHAPE, not its content.

⚠ Rasterising on this machine: **no headless Chromium, no LibreOffice, and
ImageMagick has no SVG delegate.** The Browser pane cannot do it either — local
files become a script-less snapshot and screenshots fail with *"the pane is not
displayed"*. What works is `librsvg` via GObject introspection (`import gi;
gi.require_version('Rsvg','2.0')`) for SVG and `pdftoppm` for PDF. Both are
installed; a ~20-line cairo script is all it takes.

A clean run says nothing about the artefact. On one day this found: a ticked
checkbox printing `ü` down every PDF (the content stream read `(ü) Tj`, which
looks like a substitution working — the *raster* showed a column of them);
predecessors exporting as `row_57464...:FS:0` where the grid shows `2`; and
`widthMm` describing a different rectangle from `widthPx`, caught by printing the
trim size and reading `287x200` where A4 landscape is `297x210`.

⚠⚠ **THE CALENDAR AND BOARD VIEWS COULD NOT BE OPENED BY SYNTHETIC EVENTS
(2026-08-24).** `view.calendar` is registered and the menu item renders, but a
`mousedown/mouseup/click` on it does nothing, `Ctrl+4` does nothing with the grid
focused, and setting `workspace.dock.active = "calendar"` moves the STATE without
mounting the panel. ⚠ The action goes through `viewSurfaces`' `openCalendarImpl`
callback, which the UI registers on mount — so the failure is in the dispatch, not
the wiring. **Do not read a blank result as "the calendar is broken"** — it is the
harness. ⚠ What DID work: calling `calendarGrid` directly and asserting spans
against the engine's own days, which is now pinned in `layout.test.ts`.

⚠⚠ **Driving the app: the ONE trap that makes everything look broken.** **React
does NOT flush inside a single `javascript_tool` call.** Dispatch in one call and
read the DOM in the NEXT. A menu opened by `mousedown` reads as still closed in
the same call — indistinguishable from a click that failed — so the natural
"retry" toggles it shut, and two attempts look like a broken app. ⚠ `dragover`
cannot read a payload's VALUE in any browser, only its types. ⚠ `defaultPrevented`
is NOT a reliable answer to "was this refused" — check the state that would have
changed. The rest is in `HANDOFF.md`'s `▶` entry.

⚠⚠ **The same rule applies to the SCREEN, and the instrument is different.** The
Browser pane cannot screenshot Sequence, so for geometry use `javascript_tool` with
`getBoundingClientRect()` — and `getImageData` on a canvas IS a raster read, which
is how the Gantt's timescale was proved to sit at the band's foot from pixels
rather than from the code that drew them. ⚠ HMR serves STALE modules through a
break-and-restore cycle: the page showed broken geometry against correct source.
Reload before believing any measurement taken after an edit-revert.

⚠ **`grep` over a bundle knows what ships AS TEXT.** A PNG is shipped state no
grep reaches — "programme" survived in the product's most-viewed screenshot for
the whole time the vocabulary ruling was reported complete. **Greppability is a
property of the artefact, not of the change.**

### When the dangerous failure is SILENCE, choose the option that makes noise

Three established preferences turned out inverted on the same day, and the
giveaway was always the same question — *which direction does the silence fall?*

- A field added to one type and not its sibling made a test read `undefined`,
  compare against `NaN`, and report "found 0" instead of failing. **Required, not
  optional** — optional preserves exactly the silence that hid it.
- `evidence` greps should err TIGHT (a false positive is dangerous); `absent`
  greps should err **LOOSE** (a false negative is silence).
- A guard that cannot fire is worse than no guard. If a branch is currently
  unreachable, **say so in the code** — a documented dead branch is a different
  object from a silently dead one.

### Other rules that cost real time

- **Guards check both directions.** A stale exemption covering nothing is a hole
  nobody is watching. Adding that half found nine dead exemptions across two repos.
- **Evidence greps name an exported symbol**, never a word from the file's own
  name — and never a word from the prose explaining the gap. `grep: "necking"`
  matches the comment saying necking is not built. This is live in
  `OutputSettings.tsx`, where the natural probe for one gap already matches
  inside the comment describing it.
- ⚠ **A name offered as an EXAMPLE is not a name that exists.** `barNecking` was
  used in a message as a hypothetical, taken as a field name, and declared as a
  probe — while the field shipped as `neck`. The machinery built to stop dormant
  guards produced one, within the hour, from a message rather than from code.
- **`npm test` typechecks the TESTS** (`tsc -p tsconfig.test.json`);
  `npx tsc -p tsconfig.json` does not. A required field on a shared type fails
  the first and passes the second, and the output carries no line that looks like
  a test result.
- **Write down what you did not fix.**

## Verify before you trust any of this

This file is a snapshot and snapshots rot — the one it replaced was wrong in
four claims within a day.

```sh
git status -sb && git log --oneline -5      # where HEAD actually is
git ls-remote origin                        # what LANDED. `git status` is not that
npm test && npm run build && npm run audit  # what actually passes
```

---

# ▶ EVERYTHING BELOW THIS LINE IS A DATED RECORD

## 2026-08-29 — the registry gate closed, ruling D prepared, two documents corrected

**All seven gates measured, none copied.** Suite **2610 → 2619**; build, audit and
`release:doc` (13 entries) exit 0; `cargo test` 29/0/1, `notices:check` 465 and
`publish:dry` exit 0 in `sequence-build`. ✅ **And the registry check — the one
gate 2026-08-28 could not run — is re-run: 95 verified / 0 failed / 0
unverifiable.** `amalgative-support` is clean on its branch again.

**Two false claims in the live documents, both corrected in place:**
`HANDOFF.md`'s *"clean and fully pushed"*, which was false in the very commit
that wrote it; and the same entry's ⛔ *"two clauses of §4.4 remain unmet"*, which
sat **above** that entry's own table saying §4.4 was fully met. **Appended, not
edited — so the reader met the falsehood first.**

**Ruling D prepared, nothing applied.** `reconciliation/` holds patches for
Redline and Draft plus the companion edit for this repo's drift gate. ⚠⚠ **Both
guards fire on the bundles sitting there today** — Redline exit 0 → exit 1 on a
partial platform set, Draft's `.deb`/`.rpm` at `0.1.0` under a `0.5.0` conf.

**The Record warning is written and was measured**, which inverted it: the role
vocabulary is **Sequence-only**, and the tool's line-level safety model cannot
express the fix because one line in §16.4 holds both meanings.

**One defect fixed** — `.uisel-popup` 300 → 10000, handed by a peer session with a
correction attached — **and a second door filed**: `ContextMenu` sets its z-index
inline, in a vendored tree, so the stylesheet fix does not reach it.

**Two defect hunts.** The surface-pointer sweep returned a near-null — 8 claims
checked, 0 false, after its control re-found the known positive. **The
fewer-producers-than-the-clause-names sweep found a real one**: §13.5's filter
subscriptions, built at every layer and creatable by nothing. ✅ Built and gated. ⚠⚠ **And an hour later the
same shape turned up at family scale, invisible to that sweep: `SHARED_UI.md`
does not exist and 26 files point at it.** The sweep scanned string LITERALS;
every one of these is in a COMMENT.

**LATER STILL — §13.5's filter subscriptions, found by the fewer-producers sweep.**
Storable, matchable, wired into the running app, covered by three tests, and
**creatable by nothing**: one `z.enum` listed three of the model's four kinds
while the action's own description promised the fourth. Built and gated against
the real schemas. ⚠ And an inline z-index REGISTER now covers all 12 sites in
`src`. ⚠⚠ **It flagged two overlays as below the tooltip and BOTH ARE CORRECT** —
ruling **H** is withdrawn. Pricing the fix showed it would have put the save
chooser underneath the artifact preview. **A comment claiming primacy is not a
z-index bug.**

**LAST — two instruments and an inventory.** The fewer-values sweep is a GATE and
runs clean (29 doors × 44 runtime-read model sets, 0 findings, control firing);
⚠⚠ **its first version was wrong three ways and six of its seven findings were
extraction faults** — scraped labels out of object lists, and blind to
`CREATABLE_COLUMN_TYPES` because a COMPUTED set has no literal to scrape.
A class-vs-inline rule now closes what the register cannot. And **ruling G is
measured**: 8 forked files, all 8 diverged, `tokens.css` by **4,251 lines**,
which makes the divergence log the headers promise unwritable for its largest
member. Three options priced in `reconciliation/shared-ui-ruling-g.md`.

**LATER THE SAME DAY — ruling F closed, and a false claim of mine corrected.**
The context menu's inline `320`/`321` went to `10001`/`10002`. ⚠⚠ **I had
published that `ContextMenu.tsx` was Sequence-only; it is in all five apps, and
all four siblings still have the door open.** My probe checked one path. ⚠ The
drift gate also went red on another session's uncommitted edit and was redesigned
twice — it reads committed `HEAD` now, and pins divergence by NAME rather than by
raw lines. ⚠ Draft landed its own stale-artefact guard independently, which
changes what should be applied there.

⚠⚠ **NOTHING BELOW HERE CLAIMS TO BE TRUE NOW. Everything ABOVE it does.**
Records are newest first, each headed by its date.

⚠⚠ **THIS SPLIT WAS MADE ON 2026-08-28 BECAUSE ITS ABSENCE HAD A MEASURED COST.**
A sweep of the live documents that day found five false claims, and **four of the
five were in this file** — every one of them an undated, present-tense sentence
sitting in what was really a record: *"`verify.mjs` **still** exits 0 on a missing
target"* (fixed the day before), *"**FOUR RULINGS ARE OPEN**"* (all four ruled the
day before), *"the **83** rows"* (87), *"**11 chords** remain"* (one). **That is
not four mistakes. It is one missing structure, four times.**

⚠⚠ **A DATED ENTRY AGES HONESTLY BECAUSE THE DATE DOES THE WORK. AN UNDATED
PRESENT-TENSE SENTENCE CLAIMS THE CURRENT MOMENT FOREVER**, and goes on claiming
it long after the work that falsified it has landed somewhere else.

⚠ **The rule for writing here.** Below this line, prefer the past tense and keep
the date in view. A LESSON may be timeless — *"a missing artefact fails loudly, a
stale one passes quietly"* is as true now as it was — but a STATUS claim
(*"still"*, *"remain"*, *"is open"*, *"nothing passes it"*) is a measurement, and
a measurement needs the day it was taken. ⚠ If a lesson below turns out to be
load-bearing for today's work, **move it above the line**; do not restate it in
two places, because the copy that is not the original is the one that rots.

⚠ **Nothing was reworded to make this split** — the sections were moved whole and
their line content asserted identical before and after. What changed is where the
reader is told they are.

## 2026-08-27 — ✅ WHAT WAS IN FRONT OF YOU THAT DAY, all closed

| | |
|---|---|
| ✅✅ **DONE — REDLINE'S RENAME LANDED AND THE GATE IS LIVE AGAIN** | `chooserDrift.test.ts:34` points at `Amalgative Redline`; suite **2524 pass / 0 fail / 0 SKIPPED** (it was 6 skipped), so the byte-identity check over the portable library runs again and Redline's copy has **not** drifted. ⚠⚠ **THE PREDICTION WAS RIGHT AND THE FIRST MEASUREMENT WAS NOT.** This row promised **1 failed + 6 skipped**; the first `npm test` gave **0 failed + 6 skipped** — the *unguarded* shape — and four minutes later the same commit gave 1 failed, with no edit in between. A vite server still running with the old cwd (PID 3268889, started 13:24) had recreated `~/Dev/Amalgative Editor/.vite/deps/` seconds after the 17:02:56 rename, and that **empty husk satisfied an `existsSync` on the directory**. ✅ `siblingRepoNames.test.ts` now requires a **`.git` marker**, not mere existence, and excludes **self** — without self-exclusion a bare clone in a product-named directory reports ITSELF as evidence of a rename. Mutation-proved over six workspace fixtures. ⚠⚠ **A GATE THAT RAN RED OR GREEN DEPENDING ON A BUILD CACHE WAS NOT A GATE**, and the tell was the NUMBER disagreeing with the mutation proof — never the diff |
| ✅ **`0.5.0-beta.2` IS CUTTABLE — and "cuttable" was TRUE OF THE GATE AND FALSE OF THE OUTPUT until 2026-08-26** | ⚠⚠ **The dry run passed every check while pointing at binaries named `Amalgative-Manage_0.1.0`, built thirteen days earlier.** Right version number, dead product name, tree nobody had rebuilt. A MISSING artefact failed loudly; a full directory of STALE ones passed quietly. ✅ `publish.mjs` now refuses any artefact whose filename disagrees with `tauri.conf.json`'s `productName` or `version` — proved in both directions against the real pair, and the version term proved load-bearing on its own. ✅ Rebuilt: **the first bundle carrying the Sequence identity end to end** — the `.desktop` inside reads `Name=Amalgative Sequence`, `Exec=amalgative-sequence`, no trace of Manage. Stale pair deleted, not renamed. ✅ **THE SNAG IS CLOSED 2026-08-27 — `npm run tauri build` EXITS 0 and the FIRST AppImage this project has ever produced exists**, 105 MB, launched on `:96` and stayed up, `.desktop` reading `Name=Amalgative Sequence`. ⚠⚠ **IT WAS NOT AN ENVIRONMENT LIMIT, AND THE ERROR NAMED THE WRONG PROGRAM.** Tauri prints `failed to run linuxdeploy` for ANY non-zero exit from it; linuxdeploy downloaded fine and ran fine. **~900 lines into `--verbose`** the real fault appears: its bundled **GNU strip 2.35 (2020)** meets Fedora 44's `.relr.dyn` sections (binutils **2.46.1**) and reports `unknown type [0x13]` once per bundled library. **A six-year-old tool reading a format that postdates it.** ✅ `NO_STRIP=1` from `tools/tauri.mjs`, so the fix travels in the repo rather than in a container. ⚠⚠ **It costs ZERO bytes and that is measured, not assumed** — 289,602,336 → 289,675,648, marginally *larger*, because Fedora ships those libraries already stripped; the control is the app's own binary, which sheds 26,856. **The step was failing while doing no useful work.** ⚠⚠ **FUSE was a red herring worth an hour:** bare linuxdeploy genuinely dies on `libfuse.so.2` (FUSE 3 present, type-2 wants FUSE 2) and Tauri never invokes it bare — `--appimage-extract-and-run` never mounts. `fuse`/`fuse-libs` are now installed in `sequence-build` and are **NOT** the fix. ⚠ Mutation-proved both directions with them installed. ✅ **AND THE HOLE IT EXPOSED IS CLOSED THE SAME DAY: `publish.mjs` now refuses a PARTIAL set.** It failed only on ZERO artefacts. ⚠⚠ **The AppImage fix is what made that urgent** — until this morning no AppImage had ever been built here, so *two artefacts* was simply TRUE; now three is normal and **two is a regression that looks exactly like success**. The directory is the evidence, and **a directory cannot tell you what is ABSENT** — read the build's EXIT CODE, not its output. ⚠ Scoped by platform because a macOS build has no AppImage: *if this build produced ANY member of a family, it produced ALL of them*. ⚠ Proved FOUR ways against the real bundle — complete → 0, `.AppImage` hidden → 1, `.rpm` hidden → 1 (general, not AppImage-shaped), **dmg-only → 0** (the clause that keeps it from blocking a mac release). ⚠ **Only the Linux family is listed and a macOS build losing its `.dmg` still passes — a KNOWN gap**, written down rather than guessed at. ⚠⚠ **It also found a hole in TWO OTHER PRODUCTS: the "vendored into three repositories" copies have ALREADY FORKED** — Redline (327 lines) and Draft (367) have **NEITHER** the name-mismatch guard nor this one; ours is 421. Not propagated from here — **needs a ruling** |
| ⛔ **THE LIVE SITE IS 404 IN THREE SECTIONS — LUKE DEPLOYS, NOT A SESSION** | `/docs/`, `/software/`, `/legal/acknowledgements/` all 404, re-checked by HTTP. **A deploy gap, not a build gap** — the read-only evidence is in *THREE SECTIONS OF amalgative.com ARE 404 LIVE*, which is now ABOVE the record boundary because it is still true. ⚠ This read *"see the section below"* until 2026-08-28; the split inverted it, and a positional pointer is the one kind that a reorder silently breaks. ⚠ `/legal/acknowledgements/` is DISPLAYED AS LITERAL TEXT in Redline's help dialog and cited in **EULA §10** |
| ⛔ **The screenshot still shows `.ammg.json`** | `sequence-workspace.png` in `amalgative-support`. **A rendered asset no grep reaches.** Re-shooting needs Playwright, absent from this machine by standing decision — so it needs another machine, not another sweep |

✅ **The `keymap.md` coverage parse is DONE** — `keys/keymapCoverage.test.ts`,
2026-08-26. ⚠⚠ **It was deferred seven times and the stated reason had EXPIRED:**
`menuActions.test.ts` recorded the blocker as *"it needs a THIRD register… and
that register is the actual work"*, and `HANDLED_ELSEWHERE` had been built four
days earlier. **Re-read a deferral's reason before paying its price.**

✅ **The standing queue is CLEAR: the exclusivity sweep and all four keymap
rulings were done on 2026-08-27.** ⚠⚠ **The sweep's own forecast was wrong — it
said "expect roughly zero" and three of fifteen were false**, while the filter it
recommended (*a NUMBER or a named CALLER*) found every one. **The filter was
right and the forecast was not.** ⚠⚠ What predicts a hit is not decay but
IMPROVEMENT: all three were invalidated by the code getting better — a
decoupling, a second deliberate writer, a registry gaining consumers. ⚠⚠ And two
had been found ONCE ALREADY: a retraction is a search-and-replace, not a
paragraph, so **grep for a claim's siblings before fixing the copy in front of
you.** See `HANDOFF.md`'s item 6.

| | |
|---|---|
| ✅✅ **D22 — DONE. The rename is COMPLETE across FOUR repositories. Do not reopen it** | `plan.md` §10.6 carries the record and a NOT-DONE list. Landed: prose, package names, `__sq*`, MCP handshake, `sequenceHost.ts`, IPC `amsq_*`, `.amsq` (with `.ammg` still opening, break-tested), `com.amalgative.sequence`, the GitHub repo, **all 17 icons**, the EULA, the docs site and registry, the container and this repo's skill. ⚠⚠ **ONLY TWO THINGS REMAIN AND NEITHER IS DOABLE HERE:** the `sequence-workspace.png` screenshot still shows `.ammg.json` in its status bar (**a rendered asset no grep reaches** — re-shooting needs Playwright, absent by standing decision), and the FOLDER, which must not move. ⚠ **`/docs/manage/` 404s for a pre-rename build** — `sync-docs.mjs` does `rmSync(docs)` first, so a stub placed there by hand dies on the next publish; the other old paths ARE redirect stubs. ⚠⚠ **A rename is not a sweep, and the tell is whether the old string is a NAME or a RECORD.** Two `writtenBy "amalgative-manage 0.0.9"` fixtures record a build that EXISTED; renaming them left the migration tests green while asserting a fiction |
| ✅ **`ui/common/` MOVED to `src/common/`** | **DONE 2026-08-24, and it closed TWO cycles, not the THREE this table promised.** `platform↔ui` and `render↔ui` closed; **`conductor↔ui` is `ui/panels/panels.ts` and REMAINS.** ⚠ The whole folder moved at once, which is why the four byte-identical chooser files were untouched where moving ONE caught a session on 2026-08-22 |
| ✅ **`ui/panels/panels.ts` MOVED to `src/panels/`** | **DONE 2026-08-24 — `conductor↔ui` CLOSED, and `state↔store` went the same day — the graph is ACYCLIC.** ⚠⚠ It looked immovable because three documents recorded *"cannot sit in `model`"* — true, and read as meaning nowhere. **A ruled-out home is not no home.** ⚠ `licensing/` was cheaper and was REFUSED: filing the panel catalogue under the licence subsystem over one `Stage` field is a misfiling by incidental dependency |
| ✅ **`state↔store` CLOSED — `LAYER_CYCLES_ALLOWED` is EMPTY** | **DONE 2026-08-24. The entry said *"no move closes it… an event seam… priced above a move"* — TRUE first half, WRONG conclusion.** It needed TWO ARGUMENTS, not a design change: `commentsStore` wanted one scalar (`sheet.id`) and `collabStore` wanted the store object to pass to `createSheetBridge` — **which already took a structural `StoreLike`, so it was never coupled at all.** The conductor already held both ends. ⚠⚠ **The price was wrong because nobody SPLIT THE BACK-ARM** |
| ✅ **§4.2 item 4 — COMPLETE 2026-08-26, every surface** | **`plan.md` §7.9 has the whole record.** Two `4h` tasks in series now occupy ONE day — driven in the product, `2026-01-05..01-05` for both against `01-05`/`01-06` day-grained — reachable from *Schedule ▸ Calendars…*. ✅ **Presentation landed the same day**: the Gantt draws four hours as four hours, `output/plot.ts` matches so the PDF and the screen agree, drag/resize stopped rewriting a sub-day duration as whole days, and the timescale gained an hour band. ✅ **ICS landed too**: timed events in FLOATING local time (no `Z`, no `TZID`), and its exclusive end is a MINUTE where an all-day one is a DAY. ⚠⚠ **This row said "only PRESENTATION is left", then "only ICS is left", and BOTH were stale within the hour** — the same fact in four files, three times in one day. **The document is never the slow-moving part.** ⚠⚠ **A ruling came first: a working day needed a SHAPE and the spec gives none** — §4.1 says "working hours per day", a SCALAR, while naming `Night shift`, which a scalar cannot express. Ruled: real shift windows, wrapping. **A BREAK IS THE GAP BETWEEN SHIFTS**, not a field. ⚠⚠ **"38 sites" was a COUNT: the split was 14 and the pass body changed NOTHING** — comparisons and `Math.min`/`Math.max` hold on any axis that increases with time. ⚠ Kept for its reasoning — the engine ALREADY carried fractional durations: `parseDuration("4h")` is `0.5` and `remainingDays` really is `0.5`. But **the dates ignore it** — `4h` and `1d` both run `2026-01-05..2026-01-05`, two `4h` tasks in series still take two days, and the project finish is identical for `1d`/`4h`/`2h`. ⚠⚠ **So the fraction is carried, SHOWN TO THE USER, and ignored.** The work is the SUCCESSOR/logic pass snapping to whole days plus a representation for the time of day — **the duration side is done**. ✅ §4.9's panel now says *"planned as a whole day (hour precision is off)"*, so the two surfaces no longer disagree silently |
| ✅ **§4.2 — ALL FOUR DONE** | **See `plan.md` §7.9.** Splitting *"unbuilt, weeks"* found a working feature, a LIVE DEFECT fixed in an hour (`40h` ignored the calendar's hours) and a DEAD DECLARATION. ⚠ Item 4's **FIRST STEP IS DONE**: `Instant` and its conversion boundary are in `model/dates.ts`, **used by nothing**, so the suite proved it inert. ⚠⚠ **It is a STRUCT deliberately** — a branded number is assignable to `number`, so an `Instant` passed as a `DayIndex` would compile SILENTLY. **Do not simplify it later.** ✅ **ONE WHOLE FAMILY IS CLOSED (2026-08-24): the engine was RE-PARSING ITS OWN
OUTPUT.** `schedule.ts` computed day indices, stringified them, and sites across engine,
output, store and render converted them straight back. ⚠⚠ **This said "15 sites"
and the very next sentence said eleven MORE were found — a count contradicted by
its own paragraph.** The figure that is actually measured, by script and with
comments stripped, is **`toDayIndex` calls tree-wide: 119 → 90**.
`TaskResult` carries `startDay`/`finishDay` now and `ScheduleResult` carries
`projectStartDay`/`projectFinishDay`; **the strings STAY** as display and
interchange. ⚠⚠ **The first "closed" claim was WRONG — eleven more were live in four files
the passes never opened, and only ENUMERATING every call site found them.** It is
closed now and **pinned by `engine/dateReparse.test.ts`**, which lists every
remaining conversion with why it is stored-or-input, checked in BOTH directions
and break-tested three ways. ⚠ **DO NOT RE-CHASE IT** — and `plan.md` §7.9 has the detail, including **three no-op round
trips** found on the way, one of which was **the identity function written out**.
⚠ What is LEFT looks like legitimate parsing of STORED data (baselines, view
state, calendar exceptions) — **a reading, not yet a split**.

⚠⚠ **The next step is NOT what the plan said.** It read *"convert at the boundary"* — **measured 2026-08-24: there IS no boundary.** ⚠⚠ **and the "50" first recorded here was a LINE count including COMMENTS** — measured properly, **119 `toDayIndex` calls tree-wide** (engine 59, render 26, output 21, model 8, store 4, io 1), converted at the point of use. **Creating the boundary is the real first step**, is itself provably inert, and must come before any arithmetic. Then the engine — **its own session** — and **not the Gantt first** ⚠ *(that warning is SPENT: it was about building a sub-day Gantt over a day-grained ENGINE, and the engine landed 2026-08-26. The Gantt followed it the same day.)* |
| ✅ **The exclusivity claims — SWEPT 2026-08-27** | ⚠⚠ **"Expect roughly ZERO" was WRONG: three of fifteen were false**, after eight consecutive empty checks. The recommended filter — a NUMBER or a named CALLER — found all three, so **the filter held and the forecast did not.** `keys/index.ts` said *three consumers* and there are eight, **with all three it named still present** — a count stops counting and every word but the first still checks out. `collabStore.ts` was never the only place to see both **and is no longer one of them**, decoupled onto a structural `StoreLike`. `quantityBinding.ts` + `sheetStore.ts` both still said *the ONLY thing that changes a quantity* — retracted 56 lines above one of them, on 2026-08-23. ⚠⚠ **Invalidated by IMPROVEMENT, not decay**, all three. ⚠⚠ **Two had been found once already** — a retraction is a search-and-replace, not a paragraph. ⚠ Now pinned as LISTS in tests. **The file/caller/writer shapes are exhausted; ~43 design-shaped claims remain and those do not rot** |
| ✅ **Spec-clause pass 5 — RUN 2026-08-26, ZERO findings, and the class is nearly EMPTY** | Section-crossing clauses. **198 subjects are enumerated in `spec.md` and only FIVE are enumerated in two or more sections** — all five differ and all five are false: two senses of one word (§6.1's view *settings* vs §18.2's settings *surface*), prose fragments, and §15.5/§16.4's open question, whose two cross-references point opposite ways and are each right. ⚠⚠ **The finding is the DENOMINATOR: the spec states a subject's list in ONE place.** So pass 4's recorded blind spot — "a clause spanning a SECTION boundary" — was largely theoretical, and a pass 6 should look somewhere else. ⚠ Thinning: 1 from 29, 1 from 40, **0 from 5** |
| ⚠ **The full `keymap.md` coverage parse** | A DESIGN job, not a bigger regex — three table shapes, "arrow" as a WORD meaning four keys, aliases and ranges. ⚠ **A coverage parse checks a chord is BOUND, never that every door offers it** |
| `sequence.documents`, `sequence.automation`, `sequence.outputPacks`, `sequence.scheduleInterchange` | planned, none started, none 1.0 work |

⚠⚠ **NO VERSION BUMP IS AVAILABLE FROM HERE.** `betaWave: 1`; W2's gate is signing +
updater, blocked on Luke's infrastructure (C1, C2), **not code**. W3 family-wide is 3,
none of them Sequence's. **Sequence has NO unsorted W3 partial left.**

⚠ This is one of **six** repositories; the hub is
`/var/home/lrose/Dev/Amalgative Licence Startup Eula`, and `PLAN.md`/`TODO.md` live
THERE. **You do not need the hub to work here.**

**Read next:** `HANDOFF.md`'s single `▶` entry (everything below it is dated history,
and the 2026-08-22 entry's **instruments table** is still the best map in the file),
then `RELEASE.md`, `ROADMAP.md` and `plan.md` §5 and §10.

## 2026-08-26 — ⚠⚠ what the rename taught, and it was not about renaming

**53 commits here plus work in three sibling repos, and the findings generalise
past the task.**

### ⚠⚠ WATCH THE NUMBER, NOT THE DIFF

**Every instrument failure that day was caught by a COUNT that did not match the
mutation — never by reading code.** Three sessions each shipped a guard that
could not fail, on the same day, while warning the others about it:

- a control marker that also appeared in an import line, so it held either way;
- a "fail when X is missing" guard whose wrong `../` found no X and passed;
- a second mutation applied while the first was still live, so the failure could
  have come from either. **`0 skipped` is what turned that one into a proof.**

⚠ **`36 product fields vs 35 keys`** exposed a regex that could not match a
DIGIT — `editor.no.3dRender` — which had been live since the first pass and was
invisible in a product whose keys happened to have no digits.

### ✅ TWO GUARDS NOW, AND NEITHER REPLACES THE OTHER

| | |
|---|---|
| `siblingRepoNames.test.ts` | Looks **outward**. Fails when a gate names a sibling that is not a checkout. ⚠ Requires a **`.git` marker**, not mere directory existence — a stray `.vite/deps` husk satisfied the weaker check and made the whole byte-identity gate a coin flip on 2026-08-26. Excludes **self**, or a bare clone in a product-named directory reports ITSELF as evidence of a rename |
| `selfRepoName.test.ts` | Looks **inward**, ported from Redline 2026-08-27. Fails if any gate resolves a path through **this repo's own folder name**, derived from `basename()` and never spelled out. ⚠⚠ Exists because **a sibling guard cannot see its own repo, by construction** — Draft proved it: a gate's `ownRepo` pointed at a folder that does not exist, `printDrift` went RED, `siblingRepoNames` stayed **GREEN** |

⚠⚠ **Shape, not string.** `version.ts`'s `product:`, the EULA heading,
*Help ▸ About* and the file-chooser filter MUST carry the product name; the same
bytes inside `join()` must not. **A string-keyed check would demand the product
rename itself, which is how a guard gets deleted rather than fixed.** 18 lines in
this tree carry the name and every one is a label.

⚠ **It catches the LITERAL only** — a name from a variable, config or template
slips through. **It raises the floor; it does not close the class.** Teeth-checked
by planting real violations in `src/`, `tools/` and `mcp-server/`, because a
synthetic unit test of it passes over a broken directory walk.

### ✅ CLOSED OVERNIGHT 2026-08-26 → 27 by other sessions — verified, not assumed

- **`amalgative.com` is PUSHED**, so the `APP_DIR` fix is on the remote and
  `/legal/acknowledgements/` — **EULA §10** — builds for all three products.
- **The five `DevEnv` rows are FIXED.** No `Amalgative Editor` left in
  `displays.tsv` or `ports.tsv`.
- All four sibling commits **survived** other sessions committing on top, checked
  with `merge-base --is-ancestor`.

⚠ **The table below is therefore PARTLY SPENT** — kept because the reasoning in it
is still the best record of why each path broke, and because two of its repos have
moved on since.

### ⚠ FOUR SIBLING REPOS CARRY LOCAL COMMITS FROM 2026-08-26 — check before assuming

Renaming this folder broke literal paths in repos this one does not own. Each was
fixed and committed **locally, unpushed**, in the repo it belongs to:

| repo | what |
|---|---|
| `amalgative.com` | `tools/build-pages.mjs` — `APP_DIR` named **two folders that no longer exist** (`redline` → `Amalgative Editor`, `sequence` → `Amalgative Manage`). ⚠⚠ Its own comment says getting this wrong is SILENT: the page is skipped with a warning that reads *"you forgot to run npm run notices"*. Proved by resolving what `readNotices` opens: Draft/Redline/Sequence all RESOLVE now; both old values were MISSING. That page is `/legal/acknowledgements/`, cited in **EULA §10** |
| `Amalgative Licence Startup Eula` | `.claude/launch.json` cd'd to the old folder; `spec.md`'s `siblings` named both old PRODUCT names |
| `DevEnv` | `registry/displays.tsv` :96 and `ports.tsv` 1450 — **Sequence's own rows only** |
| `Amalgative Draft` | its handoff named `~/Dev/Amalgative Sequance` and vouched for the spelling with "(yes, spelled that way)" |

⛔ **FIVE DevEnv ROWS ARE STILL STALE AND NOBODY CAN CURRENTLY FIX THEM.**
`displays.tsv:29` (:97 Editor) and `ports.tsv` 1420/1421/1430/1440 all still say
`Amalgative Editor`. They are **Redline's rows** — `displays.tsv`'s own header
says *"Add your own row only; never edit another project's"* — and the Redline
session is **denied writes outside its own project directory**. Raised with Luke.
⚠ Whoever does fix them: `ports.tsv:19`'s NOTE is a RECORD of a reservation that
really was made for Manage, and should keep the old names even when the PROJECT
column changes.

⚠⚠ **RETRACTED 2026-08-28: `verify.mjs` HAS NOT "still exited 0 on a missing
target" SINCE 2026-08-27.** It was fixed the day after this was written — the
registry's `dir` is resolved against every checkout under the parent by reading
`.git/config`, so an absent PATH is told apart from an absent MACHINE. **This
sentence outlived its subject by a day and read as current the whole time**,
because it carries no date and the present tense does not expire on its own. ⚠⚠ **`unverifiable` and `skipped` are the same failure
wearing two names**: both mean *"I did not run"*, and both report as *"nothing is
wrong."* Owed to the Redline session, which put it better than I did.

⚠ **Redline offers a lint worth taking**: `src/selfRepoName.test.ts` in
`~/Dev/Amalgative Redline` (origin/main `abc65c8`) fails if any gate resolves a
path through **its own repo's folder name**, derived from `basename()` rather
than spelled out. It PREVENTS the class that `siblingRepoNames.test.ts` only
catches after a rename lands. ⚠ Its own caveats, which must be carried and not
dropped: it catches the LITERAL only, a name from a variable or template slips
through, and it must be teeth-checked end to end by planting a real violation —
a synthetic unit test of it passes over a broken directory walk.

### ⚠⚠ WHAT THE KEYMAP PARSE FOUND — ⚠ the four rulings are RULED (2026-08-27)

`keys/keymapCoverage.test.ts` reads the `Action | Chord | Phase` rows — the
specification — against all three registers: `DEFAULT_BINDINGS`, `UNWIRED` and
`HANDLED_ELSEWHERE`. ⚠⚠ **This said "the 83 rows" and the pin is 87 as of
2026-08-28** — 83 → 84 → 85 → 86 → 87 in two days. **The number is deleted rather
than corrected**: it lives in the test, which fails when it moves, and a copy in
prose can only ever be right until the next row lands.

⚠ **Scope was the first design decision, and the numbers in the old note were all
wrong.** `keymap.md` has 17 tables in **FIVE** shapes, not three. The Gesture
tables are mouse, the Modifier table is philosophy, and the last two —
*Suite-consistent bindings*, *Known divergences* — are CROSS-REFERENCES that list
`Alt`, `Wheel` and "bare letters". Reading all five would demand a binding for
those and double-count everything else. ⚠⚠ **"166 rows" was 132 data rows plus
17 headers plus 17 separators, and none of those three numbers is the count of
specified chords, which is 112.**

⚠ **The comma cost a parser bug worth keeping:** it is a list separator AND a
key, because Settings is `Mod`+`,`. The same character doing two jobs, and the
splitter ate that chord until it learned the difference.

The chords specified and in no register are pinned as a LIST in `KNOWN_GAPS` —
never a count — so the set cannot grow or shrink silently. ⚠⚠ **This sentence
opened *"11 chords remain"* and `KNOWN_GAPS` now holds ONE (`ctrl+y`).** The list
did its job and the prose beside it did not — **the same shape as `keys/index.ts`
saying "three consumers" while eight files import it**, and in the very paragraph
that says *never a count*. **A count in prose next to a pinned list is the
count that rots.**

✅ **Two were closed the same day, both by being CONNECTED rather than built:**

| | |
|---|---|
| `Mod+N` → `file.new` | Specified since the File table was written, in no register, and **`file.new` had been dispatchable the whole time** — it takes `NO_ARGS`. ⚠ Bound on the **desktop surface only**: §Reserved says `Ctrl`/`Cmd`+`W`/`Q`/`T`/`N` "belong to the browser… A web app that fights `Cmd+W` loses." **The `when` clause IS the feature** — without it this captures Cmd+N in a browser tab. ⚠⚠ The failure would be invisible from inside the app, because on desktop a missing `desktop` term behaves identically. ⚠ `state/surface.ts` exists because **`render` may not import `ipc`** — §5's layering guard refused the first attempt inside the minute, correctly |
| `Mod+Alt+M` → `comment.compose` | ⚠⚠ **NOT `comment.add`**, and the difference is the design. That action needs `body: z.string().min(1)`; a keystroke has nothing to give it, so binding it would dispatch something guaranteed to FAIL VALIDATION — a key that looks live and does nothing. The chord opens the **composer** and the person supplies the body. A row's comments live in its Detail panel deliberately (`panels.ts`), which already had a working composer |

⚠⚠ **RETRACTED 2026-08-28 — ALL FOUR WERE RULED ON 2026-08-27 and this said
they were OPEN for a day afterwards.** Kept because the four QUESTIONS are the
useful part and the reasoning behind each is where the answers came from; the
rulings themselves are in `keymap.md`, which is the authority. **What follows is
the statement of the problems, not a queue:**

1. **`Mod+-` IS SPECIFIED TWICE** — *Delete row(s)* on the grid (line 141) and
   *Timescale zoom out* on the timeline (line 212). Two surfaces; a `when` clause
   could carry both, and **nothing in `keymap.md` says so** — while the document
   *does* record its other collision, as open item 2. ⚠ The four other
   double-specified chords (`Tab`, `Shift+Tab`, `Esc`, `Enter`) are MODE-dependent
   and the registry already holds each as one combined entry, so they are fine.
2. **`Ctrl+Y` is a DIVERGENCE, not a gap.** `keymap.md` specifies literal `Ctrl`
   as the Win/Linux redo alias; the registry binds `mod`, which is **Cmd+Y on
   macOS**, where that is not the alias.
3. **`Mod+I` is half a pair.** `Mod+B` is already `UNWIRED` for rule-driven
   styling (§3.5) and `Mod+I` was recorded nowhere — the same defect the Views
   table produced.
4. **The remaining nine gaps have no action at all behind them** and belong in
   `UNWIRED` with a reason once somebody writes one.

⚠ **The arrow rule is a RULING, written into the file.** A modified arrow counts
as covered by its bare arrow, because `Grid.tsx` reaches the same four
`case "Arrow…"` labels — the collapse `HANDLED_ELSEWHERE` already chose. **That
is the same collapse that once hid `Ctrl`/`Cmd`+arrow silently ignoring its
modifier**, so it is only safe while `render/grid/navigate.test.ts` proves the
modifier is read. If that test goes, enumerate the twelve.

### ⚠⚠ THREE WAYS AN INSTRUMENT LIED ON 2026-08-26, all in one afternoon

**Every one reported success, and none of them was about the code under test.**

⚠⚠ **`| tail` SWALLOWED CARGO'S EXIT CODE.** `cargo test 2>&1 | tail -25`
reported *"exited with code 0"* — that is **`tail`'s** exit code. Run properly,
`cargo test` was failing with **101**: the Tauri build scripts had the dead
folder path baked into 36 cached build-script dirs (416M) and died on
`failed to read plugin permissions: …/Amalgative Manage/…/app_hide.toml`.
Clearing just those dirs fixed it — 29/0/1 again. **A pipeline's exit code is the
LAST command's. Ask the runner, never the pipe.**

⚠⚠ **`requestAnimationFrame` DOES NOT FIRE IN A PAGE THAT IS NOT COMPOSITING.**
The `Mod+Alt+M` focus fix retried across animation frames and still failed.
Measured rather than reasoned: `document.hidden` **true**, `rafFired` **0**,
`timeoutFired` **1**. So an rAF-based focus is dead in a background tab, **and an
rAF-based TEST of it could never have gone green either** — the instrument and
the feature fail together, which is the one arrangement where failure looks like
agreement. It retries on a **timer** now, bounded.

⚠⚠ **A CONTROL THAT FAILS WITH YOU IS WORTH MORE THAN A FEATURE THAT PASSES.**
The first driven run showed `Mod+Alt+M` doing nothing — and so did the SHIPPED
`Mod+Shift+Space`. That disagreement was the whole tell: the app was sitting on
the **beta EULA** and the shell had never mounted. Without the control I would
have reported a working feature as broken. ⚠ Driving the web shell needs the
licence gate cleared first; acceptance lives in `localStorage` under
`amalgative-sequence-license` (`licensing/sequenceHost.ts`).

⚠ **And the panel state was being read in the wrong place**: `showDockPanel`/
`setPanel` are React dock state, **not** the `rail.open` store. Both readings
would have been wrong in the same direction — *"the feature is broken"* — and
neither was true.

### ⚠⚠ A ONE-CHARACTER PATH TYPO SWITCHED OFF A WHOLE PRODUCT'S VERIFICATION

The registry's `dir` read `Amalgative Sequence`; the folder read
`Amalgative Sequance`. `site/verify.mjs` answered **`64 verified, 0 failed, 31
unverifiable`** and **exit 0** — every `sequence.*` claim unchecked, the run
green, nothing raised. ⚠⚠ **It survived because NO DOCUMENT EVER NAMED THE REAL
FOLDER**: sixteen statements across four files named `~/Dev/Amalgative Manage`,
which had not existed for hours, and a grep for the true name returned nothing
in the entire tree. **Prose cannot be compiled, so a path in prose is a claim
nobody checks.**

⚠ The instrument class is the same one that hid the husk: **`unverifiable` and
`skipped` are both "I did not run", reported as "nothing is wrong."** Redline's
session made the point that `verify.mjs` still exits 0 on a missing target —
that is unfixed and worth a look.

### ⚠⚠ A MISSING ARTEFACT FAILS LOUDLY; A STALE ONE PASSES QUIETLY

`npm run audit` only ever READ `dist/`. **A missing bundle errored; a stale one
reported "clean" — a true statement about bytes nobody was shipping.** The tree
was already stale when this was checked, so the guard fired on the live state
rather than on a simulation.

⚠ **It REFUSES rather than building.** A tool that silently ran a build would
make `npm run audit` mean two different things depending on the tree, and **a
gate that does work is a gate whose result you cannot reason about.** ⚠ Tests
are excluded from the staleness comparison because the bundler excludes them
too — a gate that fires on an edit which cannot reach its subject is noise, and
a noisy gate gets ignored. Owed to the Redline session, who found it in their
copy first.

### ⚠⚠ A DEFERRAL'S STATED REASON CAN EXPIRE WITHOUT THE DEFERRAL NOTICING

The sharpest thing anyone said on 2026-08-26, and it generalises well past what
prompted it. Redline had deliberately left three files unpinned, **with an exit
condition written into the file** — and it still outlived its reason, because
the argument ("pinning these while Draft is being driven turns one honest alarm
into four noisy ones") became false the moment two other repos pinned them
anyway. The deferral was documented, dated, conditional, and wrong.

⚠ **Re-read WHY something was deferred, not just whether the deadline arrived.**

### ⚠ "Byte-identical" was a slogan two of three repos did not keep

The portable library's PINNED SET differs per repo — 6 / 5 / 4 — so a file
byte-checked HERE may be unchecked THERE, and an edit lands green for one
session and red for another. ⚠ One gap is a deliberate, named exception
(`FileChooser.tsx` diverges ~429 lines on Redline's side). **A named asymmetry
beats an assumed uniformity.**

### ⚠⚠ A STRING AND THE CODE IT NAMES LOOK IDENTICAL TO A GREP

**The same distinction bit three times on 2026-08-26, in three disguises, and
nobody recognised the second or third from the first:**

| looks like | actually is | consequence |
|---|---|---|
| `editor.boxHeight` | a text-editor STATE FIELD, not a registry key | a blind `editor.` sweep renames it |
| `` /`(manage\.[A-Za-z0-9.]+)`/ `` | a POINTER expressed as a PATTERN | a rename keyed on real key names cannot see it — the roster parsed **zero** entries |
| `replaceBlocked.test.ts` found in `dist/` | a user-facing STRING naming a file | reads as a test file reaching the bundle |

**Only the SHAPE of the reference says whether it moves.** ⚠⚠ The third is the
one to remember, because it was a **FALSE COUNTER-EXAMPLE** that nearly stopped
a correct fix being adopted — and **a false counter-example is worse than a
plain bug, because the outcome is INACTION and inaction leaves no trace to find
later.** A bug gets a failing test; a fix not made gets nothing.

### ⚠⚠ A NAME OR A RECORD? A sweep cannot ask, so you must

`writtenBy "amalgative-manage 0.0.9"` RECORDS a build that existed. Renaming it
left the migration tests **green while asserting a fiction**, because writer and
fixture moved together. The same question settles dated handoff entries, commit
citations and historical comments. ⚠ **And an exception list keyed LINE BY LINE
is blind to a record that wraps across a line break** — one did, and became a
sentence asserting the opposite of the truth.

### ⚠⚠ TWO VENDORED TREES, AND THE QUIET ONE IS THE DANGEROUS ONE

`src/common/` and `src/licensing/` are both vendored and **neither may be edited
here**. `src/common/` is caught within the minute by `chooserDrift`'s
byte-identity check. **`src/licensing/` was caught by NOTHING local** — the only
detector lived in the hub — and a prose sweep drifted four of its files through
**two green gate runs**. ✅ Now gated by `licensingVendorDrift.test.ts`, whose
file list is **derived from the banners, never written**: a hand-written list is
a claim, and mine covered 12 of 14 because two vendored files live outside the
directory it walked.

### ⚠ Five guards were added, all mutation-proved

`siblingRepoNames` (a gate naming a missing sibling now FAILS instead of
skipping — the mutation gave **1 failed + 6 skipped** where it previously gave
6 skipped and a green suite), `licensingVendorDrift`, and `eulaVendor`'s three
checks. ⚠ **Nothing had ever looked at the vendored licence agreement**, and
`acceptance.ts` writes its `sha256` straight through — a consent record's
load-bearing field was trusted unread.

### ⚠⚠ IN SOMEONE ELSE'S REPOSITORY, BE MORE CAREFUL, NOT LESS

`git add -A` in the hub swept in another session's uncommitted work. **The rule
is already written down here and I kept it all day in this tree, then broke it
in the one repo I was only visiting.** Stage explicit paths *especially* there.

## 2026-08-24 — ⚠⚠ the NUMERIC claims were swept too

**14 counts survive in this file and `HANDOFF.md`'s `▶` entry. Two were WRONG,
and BOTH WERE MINE, written the same day.** *"FIVE cycles closed"* when the list
was empty, and *"15 sites"* in a paragraph whose next sentence said eleven more
were found. ⚠ **A count is stale the moment the thing it counts changes — and
"the same day" is not soon enough to be safe.**

⚠ Held **as measured on 2026-08-24, and deliberately not restated since** — a
dated audit record that would be falsified by editing its numbers forward; the
current figures are at the top of this file and ONLY there. ⚠⚠ **This very sentence used to restate them — "suite 2470, census 192 actions" — and both went stale, which is the defect it exists to warn about, committed inside the warning. A pointer cannot rot; a copy beside it always does.** Also from that audit: `MODEL_REACHES_UP` empty,
`=SUM()` answering 0 before the XLSX fix, and *"39 specifiers across 24 files"*
(the rewriter's own report — the commit touches 44 because it also carries 17
renames and the prose).

⚠⚠ **One claim was NOT re-checkable and is left alone**: *"23 crossings stand, 14
are the rule being SILENT"* counts crossings §5 never NAMED, which is a judgement
made on 2026-08-23 and not something a script can recount. **Measuring all 62
crossing pairs and calling it a contradiction would have been the mismatched
instrument this file warns about** — the same error as reading `windows.ts` as a
re-parser.

