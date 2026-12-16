import { test } from "node:test";
import assert from "node:assert/strict";
import { MENUS, withBuiltOnly } from "./MenuBar";
import { conductor } from "../conductor/actions";
import { DEFAULT_BINDINGS } from "../keys/defaults";
import { COMMANDS } from "../render/grid/Grid";
import { readFileSync, readdirSync, statSync } from "node:fs";
// ⚠ fileURLToPath, NEVER .pathname — this repo's path contains a SPACE and
// .pathname percent-encodes it, so the ENOENT reads as a finding about the code.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * Which menu items are greyed, and which keys dispatch nothing.
 *
 * ## ⚠⚠ The rule you would write first is one this app deliberately breaks
 *
 * "Every menu item names a registered action" fails on **58 of 131 items**, and
 * almost all of them are RIGHT to fail: spreadsheet import, Schedule XML export, the
 * constraint verbs, calendars, dashboards. A greyed item for an unbuilt feature
 * is this repo's chosen way of being honest — the same call `panels.ts` makes
 * with `built: false`, and `keys/defaults.ts` with `UNWIRED`. ⚠ Asserting the
 * obvious rule would have meant wiring 58 things or deleting the menu bar.
 *
 * ⚠ So this pins the INVENTORY instead. A newly dead item fails here and has to
 * be added deliberately; wiring one fails here until it is removed. That is the
 * only way the two defects below were ever going to be visible, because they sat
 * inside a crowd of 56 items that look exactly like them.
 *
 * ## ⚠⚠ What the crowd was hiding — dead doors to rooms that WORK
 *
 *  1. `File ▸ Print / plot…` named `layout.plot`, registered nowhere, while the
 *     plot itself worked as `Report ▸ Preview output…`. `keymap.md` had also
 *     specified `Ctrl`/`Cmd`+`P` for it since forever with no binding, and it
 *     was not in `UNWIRED` either — it fell through both registers.
 *  2. `View ▸ Reset layout` named `window.resetLayout`; there is no `window.*`
 *     action at all. The capability was `workspace.reset` the whole time, whose
 *     description calls it "the way out of a profile that hid the thing you
 *     need — including, on purpose, a workspace that hid the menu you would
 *     otherwise use to undo it". The escape hatch was the greyed one.
 *
 * ⚠⚠ **2026-08-14 — the View menu had NINE more, over half of its own items.**
 * Found by reading the menu against the registry, exactly as the paragraph above
 * says is the only way. They fell into three kinds, and the kinds are the useful
 * part because each wants a different fix:
 *
 *  3. **Misnamed, capability under another name** — `view.saved` and
 *     `view.columns`, both now `panel.views`. `panels.ts` marks `views`
 *     `built: true`; the panel holds §6.8's saved views AND the column
 *     show/hide list. Two greyed doors to a room one icon away on the rail.
 *  4. **Misnamed AND modelled wrong** — the five `view.timescale.<unit>` items.
 *     `view.timescale` was registered and live in the Toolbar throughout, but
 *     renaming alone would not have worked: the items were single UNITS against
 *     an action that takes a PAIR, and it refuses an upper tier finer than its
 *     lower. ⚠ **The misnaming hid a second, deeper mismatch** — worth expecting,
 *     because the first fix looks complete and leaves the item still broken.
 *  5. **Capability existed but had no ACTION at all** — `view.grid` and
 *     `view.gantt`. §6.2's divider was reachable by DRAGGING and by nothing
 *     else, so this was an invariant 9 gap rather than a misnaming, and the fix
 *     was to register `view.splitRatio` rather than to repoint the item.
 *
 * ⚠ `window.newWindow` and the five `view.collapseToLevel*` stayed greyed and
 * stayed on the list below (`view.dashboard` left it 2026-09-23, when §12.2 was built) — there is no
 * `window.*` action, and collapse-to-level is store primitives (`setCollapsed`,
 * `depthOf`) that nothing assembles. **Honestly greyed, which is the point.**
 *
 * ## ⚠⚠ 2026-08-14, later — the OTHER EIGHT MENUS were then audited too
 *
 * All 48 remaining dead items read name-by-name against the registry. **Two more
 * misnamings, and they are the last two**: `file.exportPng` → `output.exportPng`
 * ("rasterise one plotted page to PNG", §12.11) and
 * `data.conditionalFormatting` → `panel.rules`, in front of a panel `panels.ts`
 * labels **"Conditional formatting"** verbatim and marks `built: true`.
 *
 * ⚠ **`output.exportSvg` was already correctly named** one menu over, under
 * Report. A product that names the same family of capability two ways is where
 * this class of bug lives; that inconsistency is what made the PNG one easy to
 * miss for so long.
 *
 * ⚠⚠ **The near-miss worth recording: `Tools ▸ Automate ▸ Rules…`.** A name
 * match says `automate.rules` should point at the fifteen live `rules.*`
 * actions — and that would be **wrong**. Those are §3.5's CONDITIONAL
 * FORMATTING rules; the menu item is §11's AUTOMATION rules, which are unbuilt
 * and which ROADMAP 6.5 keeps ⬜ deliberately ("do not read the working alerts
 * as an automation engine"). **Two features share a word.** A mechanical
 * name-matcher would have wired a greyed item to the wrong capability, which is
 * worse than leaving it greyed.
 *
 * ## What the audit found that is NOT a menu bug
 *
 * ⚠ **`schedule.deadline` is greyed honestly and the thing behind it is not.**
 * §4.5's deadline is implemented in the engine, flagged as `deadlineMissed` and
 * RENDERED by `App.tsx` — and nothing can set one: no system column, and
 * `bridge.ts` never populates `TaskInput.deadline`. Every reader, no writer.
 * ROADMAP 1.6 said "✅ incl. deadlines" and now records the gap.
 *
 * ⚠ **`column.insert` WAS greyed because nothing anywhere added a column** —
 * `createColumn`'s only callers were sheet creation and the two importers, so it
 * was a genuine product gap rather than a dead door, and it stayed one for as
 * long as this menu has existed. Built 2026-08-20 with `store.addColumn`, and it
 * unblocks §4.1's per-ROW calendars on the way: a row names its calendar through
 * a `calendar` COLUMN, which nothing could add.
 *
 * ⚠ **Invariant 9 gaps, where a person can and an agent cannot** — `data.sort`,
 * the seven `column.type.*` and the eight `schedule.constraint.*` all have
 * working UI (the Toolbar's sort, the Views panel's type converter, the
 * `constraint` dropdown column) and **no registered action**. These are the
 * `view.splitRatio` shape and each wants an action, not a repointing.
 *
 * ⚠⚠ **CORRECTION, same day — "the `constraint` dropdown column" above
 * overstates what was there, and I wrote it.** The eight are done now
 * (`schedule.constraint`), and finding out what the column actually offered is
 * the part worth keeping: it was a `dropdown` whose `options.values` was EMPTY,
 * **no system dropdown in this product carried values**, and the grid had **no
 * dropdown cell picker at all** — a `dropdown` cell was a text box that accepted
 * anything. Setting a constraint meant typing `startNoEarlierThan` into a hidden
 * column with the vocabulary written down nowhere a user could reach.
 *
 * ⚠ **FIXED 2026-08-20**, and the finding above is why it was found at all.
 * `model/dropdownValues.ts` resolves a system dropdown's vocabulary from its own
 * enum at READ time, so every sheet on disk gains it; the grid offers it as a
 * `datalist` on the cell editor. ⚠⚠ It also un-dormanted a shipped validation:
 * `restrictToListValues` was authorable from the column rules dialog and
 * `coerce` only enforces it when `values.length > 0` — so ticking it on any
 * system column restricted NOTHING, silently.
 *
 * ⚠ "A person can" was true only of a person who had read the source. **Check
 * what a control OFFERS, not just that the column exists** — the same distance
 * between "reachable" and "a surface" that §8.5's EAC picker turned on.
 *
 * ⚠ Everything else was confirmed genuinely unbuilt: there is no `io/export/`
 * at all, so the five non-PDF export formats are honest; §11, §12.2, §10.5's
 * documents and `window.*` likewise.
 *
 * ⚠ **A greyed control for an unbuilt feature is honest; a greyed control in
 * front of a working one is a defect.** Nothing mechanical tells those apart —
 * only reading each name and asking whether the capability exists under another
 * one. This test cannot do that. What it can do is make the list stop moving
 * quietly, so the next such misnaming arrives as a failure rather than as one
 * more grey item.
 */

interface MenuItemish {
  action?: string | null;
  label?: string;
  items?: MenuItemish[];
}

/** Every `action` named anywhere in the tree, with the trail that names it. */
function namedActions(items: MenuItemish[], trail: string[] = []): [string, string][] {
  const out: [string, string][] = [];
  for (const item of items) {
    const where = [...trail, item.label ?? "—"].join(" ▸ ");
    if (item.action) out.push([item.action, where]);
    if (item.items) out.push(...namedActions(item.items, [...trail, item.label ?? "—"]));
  }
  return out;
}

const menuActions = (): [string, string][] =>
  MENUS.flatMap((m) => namedActions(m.items as MenuItemish[], [m.label]));

/**
 * Menu items whose action is not registered, so they render permanently
 * disabled. ⚠ **Every one of these is a feature that is not built.** Adding a
 * name here is a statement that the feature does not exist yet; if the
 * capability DOES exist under another action name, the item is misnamed and the
 * fix is to point it at the real one, not to widen this list.
 *
 * ⚠ `panel.documents` and `panel.automation` are here because `panels.ts` marks
 * them `built: false` — `panelActions.test.ts` owns that pairing and it is the
 * reason no action is registered for them.
 */
/**
 * ⚠⚠ **`file.importP6` IS BACK and stays; `file.exportSchedule` came back and
 * has now gone again, for the opposite reason.** On 2026-08-18 both were
 * deleted on the reading that schedule interchange had been ruled out. That
 * reading was wrong — it had been scoped out of the BETA, `spec.md` §17
 * specifies it in full, §17.2 argues for it on principle, and `ROADMAP.md` is a
 * status file rather than the scope — so both were restored.
 *
 * ⚠ **The export row was then removed AGAIN on 2026-08-31, and the difference
 * matters**: not because the capability was ruled out, but because it SHIPPED,
 * as `file.exportXer`. An unbuilt row belongs in the inventory; a row whose
 * capability now exists under a clearer name does not. `file.importP6` is still
 * unbuilt, so it is still here.
 *
 * ⚠ An entry here states a feature does not exist YET, which is exactly what
 * these are. They dispatch to nothing, so `withBuiltOnly` keeps them out of
 * every non-dev build and no tester sees them; a developer still sees the
 * roadmap on the menu, which is what this list is for.
 *
 * ⚠⚠ **This once read *"`file.importXlsx` and `file.exportXlsx` STAY for the
 * same reason"* and BOTH have since been built** — export with §12.11's data
 * exports, import on 2026-08-30. The list below fired both times; **this
 * sentence beside it did not, because prose is not a gate.** What survives of
 * it is the part that is still true and still load-bearing: both are labelled
 * by what they ARE rather than by whose application makes one, which is what
 * `bundle-audit`'s trademark check enforces.
 */
/**
 * ⚠ `view.collapseToLevel1` … `5` were here — five actions the menu named and
 * none of which existed. Replaced 2026-08-21 by ONE `view.collapseToLevel`
 * taking a `level` param, and this list fired the moment it was registered,
 * which is what it is for.
 */
const GREYED = [
  // ⚠ Unavailable, not unbuilt-by-accident: §11.4's update and approval requests are Record's forms
  // (owner's ruling, 2026-09-24), and the Automation panel lists them with that reason.
  "automate.approval",
  // ⚠ `automate.rules` was here and is BUILT (§11, 2026-09-24): the row is now `panel.automation`.
  "automate.updateRequest",
  // ⚠⚠ `column.insert` was here, and the note above it read "greyed because
  // nothing anywhere adds a column — `createColumn`'s only callers are sheet
  // creation and the two importers, so this is a genuine product gap rather
  // than a dead door". It was, for as long as the menu has existed. Built
  // 2026-08-20, which also unblocks §4.1's per-ROW calendars: a row names its
  // calendar through a `calendar` COLUMN.
  // ⚠ `edit.find` was here and is BUILT (2026-10-06): the row is now `edit.findReplace`, the
  // Find and replace dialog, and its replacing is `edit.replace`.
  // ⚠ `file.exportCsv`, `file.exportIcs` and `file.exportXlsx` were here
  // until §12.11's data exports landed.
  // ⚠⚠ `file.exportSchedule` was here too and its ROW IS GONE — removed
  // 2026-08-31 by ruling, because the capability it stood for now ships as
  // `file.exportXer`. It is not in this list because it is no longer a menu
  // item at all; this list pins rows that RENDER GREYED, and a deleted row
  // renders nothing.
  /*
   * ⚠⚠ `file.importP6` IS GONE — the same shape as `file.exportSchedule` above.
   * It was a placeholder for an unbuilt direction; XER import shipped 2026-09-17
   * as `file.importXer`, and the menu row now names the registered action and
   * carries a file picker. This list pins rows that RENDER GREYED, and a row that
   * is no longer a menu item renders nothing.
   * ⚠ The guard fired on the same run as the command register's own probe and its
   * ledger checkoff — three, in sequence, none of which had to be remembered.
   */
  // ⚠ `file.importXlsx` was here and is BUILT. The docblock above says this list
  // "fires the moment it is registered, which is what it is for" — and it did,
  // on the same run that the command register checked `interchange-xlsx-import`
  // off. Two guards, in sequence, neither of which had to be remembered.
  // ⚠ `output.pack` was here and is BUILT (§12.10, 2026-09-24) — the row is now "Report packs…",
  // `panel.packs`, beside Reports… and Dashboards….
  // ⚠ `output.snapshot`, `report.dashboards` and `report.new` were here and are BUILT (§12.1–12.3,
  // 2026-09-23/24): the rows were removed, not rewired. Reports… and Dashboards… above them open
  // the panels that write both, and a snapshot is taken from the open report or dashboard, which
  // is what it freezes. The docs capture found the duplicate "Dashboards…" row.
  // ⚠ `panel.automation` was here and is BUILT (§11, 2026-09-24).
  // ⚠ `panel.documents` shipped in Workstream 3.1 (§10.3 Linked documents panel).
  // ⚠ `schedule.calendars` was here until 2026-08-20 and was greyed HONESTLY —
  // §4.1's engine was built and nothing could supply it a calendar. It points at
  // `schedule.setCalendar` now, which opens the editor rather than dispatching,
  // because an array of weekdays is not something a prompt box can collect.
  // ⚠ `schedule.compareBaseline` was here and was a MISNAMING, not a gap —
  // `Schedule ▸ Baselines ▸ Compare against…` now dispatches
  // `schedule.setPrimaryBaseline`, whose description is literally "which
  // baseline §5.2's variance columns compare against". 2026-08-20.
  /**
   * ⚠⚠ **`schedule.recalculate` is honestly greyed and I nearly removed it.**
   * The reasoning that it "can never do anything" is wrong: the engine
   * recomputing on every edit is the DEFAULT, and `spec.md` §4.3 ends "a
   * per-sheet **manual calculation** mode with an explicit Recalculate command
   * exists for bulk editing". The mode is unbuilt, so the item is exactly what
   * this list means. **Deleting it would have recorded a refusal from silence**
   * — the 2026-08-18 failure that struck schedule interchange from the roadmap
   * and had to be reverted. ⚠ ROADMAP 1.5 said "✅" for §4.3 and mentioned none
   * of this until 2026-08-20.
   */
  // ⚠⚠ `schedule.recalculate` was here and was greyed HONESTLY — §4.3 specifies
  // "a per-sheet manual calculation mode with an explicit Recalculate command"
  // and the mode did not exist: `sheet.schedule.autoCalculate` was declared,
  // read by nothing and written by nothing. I nearly DELETED this item on
  // 2026-08-20 on the reasoning that the engine always recomputes so it could
  // never do anything, which would have recorded a refusal from silence. Built
  // instead, later the same day.
  "window.newWindow",
];

test("⚠ the sweep is actually reading the menus", () => {
  // A reader that finds nothing PASSES and reports every item wired forever.
  const found = menuActions();
  assert.ok(found.length >= 100, `only ${found.length} menu actions found — the reader is broken`);
  assert.ok(found.some(([, w]) => w.startsWith("File")), "no File menu action seen");
  assert.ok(conductor.list().length >= 50, "the conductor registry read as empty");
});

test("⚠⚠ the greyed menu items are exactly the ones we have written down", () => {
  const greyed = [...new Set(menuActions().filter(([a]) => !conductor.has(a)).map(([a]) => a))].sort();
  const newlyDead = greyed.filter((a) => !GREYED.includes(a));
  const nowWired = GREYED.filter((a) => !greyed.includes(a));
  assert.deepEqual(
    newlyDead,
    [],
    "these render permanently greyed and are not in GREYED — if the capability " +
      "exists under another action name the item is MISNAMED (that was " +
      "`layout.plot` and `window.resetLayout`); if the feature is unbuilt, add it:\n  " +
      newlyDead.join("\n  "),
  );
  assert.deepEqual(
    nowWired,
    [],
    `these are registered now — take them out of GREYED:\n  ${nowWired.join("\n  ")}`,
  );
});

/**
 * ⚠⚠ **BEING A REGISTERED ACTION DOES NOT MAKE A KEY WORK**, and getting this
 * wrong is what shipped a dead `Mod+P` for the length of one commit.
 *
 * There is no generic "the registry says X, so dispatch action X" loop. A
 * binding fires only because some component looks for it by name:
 *
 *  - `Grid`'s `COMMANDS` table — sixteen of them, imported below rather than
 *    listed, so one added there is covered without anybody editing this file.
 *  - `CommandPalette.tsx` — its own chord, which must work while it is closed.
 *  - `App.tsx` — `schedule.explain` and `output.preview`, both shell-level
 *    chords that have to work with the Gantt focused.
 *
 * ⚠ Written as `conductor.has(command) || …`, this test PASSED on a `Mod+P`
 * that did nothing whatsoever: `output.preview` is a real action, so the
 * predicate was satisfied and nobody was listening. ✅ Driving found it —
 * `Ctrl+O` and `Ctrl+S` fired on :96 and `Ctrl+P` did not — and the menu made
 * it worse by displaying "Ctrl+P" beside the item, because the label reads the
 * same registry the key does. **Registering the ACTION is not wiring the KEY.**
 *
 * ⚠ The earlier mistake is worth keeping too, in the opposite direction: with
 * only `conductor.has`, this reported `grid.copy`, `grid.paste`, `grid.fillDown`,
 * `row.collapse` and `row.expand` as dead — every one of which works, through
 * the table below. A sweep that reports live code as dead is this repo's oldest
 * recorded mistake, and this one file has now made both errors in a day.
 */
const SHELL_CHORDS = [
  "app.commandPalette",
  "schedule.explain",
  "output.preview",
  // ⚠ Added 2026-08-21 with their listener. Both were in `UNWIRED` with reasons
  // that had gone false while `keymap.md` specified the chords throughout.
  "settings.open",
  "panel.detail",
  // ⚠ Added 2026-08-22 with their listener, `keymap.md` lines 175–178. Their
  // `UNWIRED` reason ("views are dock panels, not a switchable mode") was wrong
  // about the codebase: the View menu switches between them via these actions.
  "view.splitRatio",
  "view.board",
  "view.calendar",
  "view.network",
  // ⚠ Added 2026-09-23 with §12.2's dashboards — the same App listener as the three above.
  "view.dashboard",
  // ⚠ Added 2026-09-23 with §6.5's milestone map — `Mod+6`, the same App listener again.
  "view.milestoneMap",
  // ⚠ Added 2026-08-26 with its listener. `keymapCoverage.test.ts` found the
  // chord specified and in no register; it is UI-local because it opens a panel
  // and focuses a field, neither of which is a conductor verb.
  "comment.compose",
  // ⚠ Added 2026-09-24 with its listener in `ui/SearchPanel.tsx`, which dispatches `search.open` —
  // §19's search box resolves its own chord, as the command palette beside it does.
  "search.open",
  // ⚠ Added 2026-10-06 with its listener in `ui/FindReplacePanel.tsx`, which dispatches
  // `edit.findReplace` — Ctrl+H, or Cmd+Option+F on a Mac, the same shape as the search box.
  "edit.findReplace",
  // ⚠ Added 2026-10-03 with its listener in `render/ScheduleView.tsx` — Alt+Shift+←/→ with the
  // TIMELINE focused, resolved through the registry and dispatched as `row.nudge`.
  "row.nudge",
  // ⚠ Added 2026-10-07 with their listener in `ui/App.tsx` — Mod+L / Mod+Shift+U, Link and Unlink
  // selected tasks, from the grid or the timeline; dispatched as `rows.link` / `rows.unlink`.
  "rows.link",
  "rows.unlink",
  // ⚠ Added 2026-10-18 to the same listener — Mod+Shift+D, Duplicate, from the grid or the timeline.
  "rows.duplicate",
  // ⚠ Added 2026-10-07 with their listener in `ui/App.tsx` — Copy formatting's Mod+Alt+C / Mod+Alt+V,
  // one listener for the grid and the timeline, dispatched with the binding's arguments.
  "format.copy",
  "format.paste",
  // ⚠ Added 0.6.6 with their listeners in `render/calendar/CalendarView.tsx` and
  // `render/board/BoardView.tsx` — the Calendar's Alt+Shift+= / - (`row.resize`; its Alt+Shift+arrows
  // are `row.nudge`, above) and the Board's Alt+Shift+←/→, resolved by `render/calendar/calendarKeys.ts`.
  "row.resize",
  "board.moveCard",
];
const dispatchable = (command: string) =>
  command in COMMANDS || SHELL_CHORDS.includes(command);

test("⚠⚠ every KEY BINDING dispatches something — an action or a UI-local command", () => {
  // ⚠ Unlike the menus, there is no honest reason to ship a binding that fires
  // nothing: a key gives no feedback at all, so a dead one is indistinguishable
  // from a broken app. `UNWIRED` is where a specified-but-unshipped chord goes.
  const dead = DEFAULT_BINDINGS.filter((b) => b.command && !dispatchable(b.command)).map(
    (b) => `${b.command} (${b.key})`,
  );
  assert.deepEqual(dead, [], `bound keys that dispatch nothing:\n  ${dead.join("\n  ")}`);
});

test("⚠⚠ no chord is BOTH bound and listed as UNWIRED", async () => {
  /**
   * The watcher `UNWIRED` never had. `menuActions.test.ts` has guarded the
   * menu's `GREYED` list since it existed — it fails the moment a greyed action
   * gets registered — and nothing guarded the mirror case, so three entries
   * rotted unnoticed: `F9`, `Mod+,` and `Mod+Shift+Space` each named a feature
   * as missing that had since shipped, while `keymap.md` specified all three
   * throughout.
   *
   * ⚠⚠ **This catches the MECHANICAL half only** — a chord wired while its
   * UNWIRED entry stays behind, which is exactly the mistake wiring those three
   * invited. **It cannot catch a `why` that has quietly gone false**, because
   * that is a claim about the codebase in prose. There is no test for that and
   * this passing is not evidence of it: the list has to be re-read. It went four
   * days before anyone did.
   */
  const { UNWIRED } = await import("../keys/defaults");
  const bound = new Set(DEFAULT_BINDINGS.map((b) => b.key));
  const both = UNWIRED.filter((u) => bound.has(u.key)).map((u) => `${u.key} (${u.title})`);
  assert.deepEqual(
    both,
    [],
    `listed as UNWIRED and bound anyway — wire it or delist it, not both:\n  ${both.join("\n  ")}`,
  );
});

test("⚠ the UI-local half is really being read", () => {
  // If `COMMANDS` ever stops resolving, the test above passes by treating every
  // local command as absent-but-allowed. Assert the import carries content.
  assert.ok(Object.keys(COMMANDS).length >= 5, "Grid's local command table read as empty");
  assert.ok("grid.copy" in COMMANDS, "grid.copy is not in Grid's table any more");
});

test("⚠⚠ the shell chords are LISTENED FOR, not just listed here", async () => {
  /**
   * ⚠ `SHELL_CHORDS` is hand-maintained — there is no registry of "components
   * that listen for a chord" to derive it from — so it can go stale in the one
   * direction that matters: a handler deleted while the binding stays, which is
   * precisely the dead `Mod+P` this file exists to have caught.
   *
   * ⚠ Matched on the DISPATCH, not the name: `App.tsx` mentions
   * `output.preview` in prose several times, and a test that accepts a comment
   * as a handler is a test that passes on a deleted feature.
   */
  const { readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const here = dirname(fileURLToPath(import.meta.url));
  const app = readFileSync(join(here, "App.tsx"), "utf8");
  assert.match(
    app,
    /conductor\.dispatch\("output\.preview"/,
    "nothing dispatches output.preview from a key any more — Ctrl+P is dead again",
  );
  // ⚠ `[\s\S]*?` rather than `[^)]*`: the context argument became a CALL
  // (`shellContext()`), and a pattern that cannot cross a `)` reported a live
  // listener as deleted. It still requires a real `commandFor(…) === "…"`
  // comparison, which is the dispatch — only the argument shape is looser.
  assert.match(
    app,
    /commandFor\([\s\S]*?\)\s*===\s*"schedule\.explain"/,
    "App.tsx no longer listens for schedule.explain",
  );
  // ⚠ Matched on the DISPATCH for the same reason as `output.preview` above: a
  // test that accepts a comment as a handler passes on a deleted feature.
  assert.match(
    app,
    /conductor\.dispatch\(command, \{\}\)/,
    "App.tsx no longer dispatches the settings / row-detail chords",
  );
  for (const c of ["settings.open", "panel.detail"]) {
    assert.match(app, new RegExp(`"${c.replace(".", "\\.")}"`), `App.tsx no longer names ${c}`);
  }

  /**
   * ⚠⚠ **The shell must supply `editing`, or every `!editing` clause on a shell
   * chord is INERT.** An unknown context key reads as false (`when.ts`), so
   * `app && !editing` evaluated to `!false` — true — and `Mod+Shift+Space`
   * opened the row detail panel from inside a cell editor while its own binding
   * forbade it. The clause was correct and unreachable.
   *
   * ⚠ Guarded HERE, at the source, because the registry cannot see it: a
   * `when` test passes the flag it is given, so a clause that is never handed
   * one looks identical to a clause that passes. The only observable is whether
   * the caller supplies it.
   *
   * ⚠ Read from the store at EVENT time, not captured: these listeners register
   * once with `[]` deps, so a captured value would freeze at mount.
   */
  assert.match(
    app,
    /editing:\s*useSheetStore\.getState\(\)\.editing/,
    "App.tsx no longer supplies `editing` to the shell when-context — every !editing clause on a shell chord is inert again",
  );
  assert.doesNotMatch(
    app,
    /commandFor\(e,\s*\{\s*app:\s*true,\s*grid:\s*true\s*\}\)/,
    "a shell listener went back to a hand-built context without `editing`",
  );
});

test("⚠ a chord specified by keymap.md is either bound or written down in UNWIRED", async () => {
  /**
   * ⚠⚠ The gap `Mod+P` fell through. `UNWIRED` exists so that "specified but not
   * shipped" is visible rather than silent, and its header says exactly that —
   * but nothing checked that a specified chord reached one list or the other, so
   * `Ctrl`/`Cmd`+`P` was in neither and read as finished.
   *
   * ⚠ Deliberately narrow: the FILE chords, plus the whole VIEWS table since
   * 2026-08-22. ✅ **The full parse now EXISTS — `keys/keymapCoverage.test.ts`,
   * 2026-08-26** — and reads all 83 specification rows against all three
   * registers, so this one is a fast spot-check rather than the only coverage.
   * ⚠⚠ **The design note below was still being quoted as a blocker after the
   * thing it asked for had been built**: it says the job needs a third register,
   * and `HANDLED_ELSEWHERE` landed 2026-08-22. **A deferral's stated reason can
   * expire without the deferral noticing** — the note is kept for its reasoning,
   * not as a live obstacle.
   *
   * ⚠⚠ **The Views table proved the narrow version misses real gaps.** That
   * table has SIX rows and `UNWIRED` knew four: `Mod+5` (Dashboard) and `Mod+6`
   * (Milestone Map) were in NEITHER register, as was `Mod+PgUp` — `keymap.md`
   * specifies "Next / previous saved view" as a PAIR and only one was recorded.
   * All six were then hand-verified against the codebase, which is what earns
   * them a place here.
   *
   * ⚠⚠ **Why the full parse is a DESIGN job, not a bigger regex** — recorded so
   * nobody starts it expecting an afternoon. `keymap.md` names many chords the
   * REGISTRY correctly does not hold: `Enter`, `Tab`, the arrows, `Delete` and
   * `Esc` are handled by `Grid`'s own `switch (e.key)`, and `menu`, `any
   * printable key` and `Click` are not chords at all. A parse that demanded
   * every row be bound-or-UNWIRED would report all of them as gaps — **a sweep
   * that reports live code as dead, which is this repo's oldest recorded
   * mistake.** It needs a THIRD register ("handled outside the registry, on
   * purpose"), and that register is the actual work.
   */
  const { UNWIRED } = await import("../keys/defaults");
  const VIEWS_TABLE = ["Mod+1", "Mod+2", "Mod+3", "Mod+4", "Mod+5", "Mod+6", "Mod+PgDn", "Mod+PgUp"];
  for (const chord of ["Mod+O", "Mod+S", "Mod+P", ...VIEWS_TABLE]) {
    const bound = DEFAULT_BINDINGS.some((b) => b.key === chord);
    const declared = UNWIRED.some((u) => u.key === chord);
    assert.ok(bound || declared, `${chord} is specified by keymap.md and is in neither register`);
  }
});

/**
 * ⚠⚠ **View ▸ Timescale offered five single UNITS to an action that takes a
 * PAIR**, which is why this test exists beside the inventory above.
 *
 * The five items named `view.timescale.<unit>` — no such action — while
 * `view.timescale` had been registered and live in the Toolbar throughout. Even
 * renamed they would not have worked: §6.2's header is two tiers, the action
 * refuses an upper tier finer than its lower one, and "Years" is not the fine
 * tier of anything. **The submenu had been written against a one-tier model that
 * was never built**, so the misnaming hid a second, deeper mismatch.
 *
 * Both surfaces now read `TIMESCALE_PAIRS`. This compares the menu's derivation
 * against that constant rather than against a fixed list, so it keeps holding as
 * pairs are added — the shape `menuPanels.test.ts` uses for the rail.
 */
test("⚠⚠ View ▸ Timescale offers exactly the pairs the action accepts", async () => {
  const { TIMESCALE_PAIRS, TIER_UNITS } = await import("../model/view");

  const view = MENUS.find((m) => m.label === "View")!;
  const submenu = (view.items as MenuItemish[]).find((i) => i.label === "Timescale")!;
  const items = submenu.items as (MenuItemish & { params?: Record<string, unknown> })[];

  // Every item dispatches the real action, or we are back where we started.
  for (const i of items) assert.equal(i.action, "view.timescale", `${i.label} names the wrong action`);
  assert.ok(conductor.has("view.timescale"), "the action the submenu depends on is gone");

  // Auto first, and it is spelled as NO params — which is how the action reads it.
  assert.equal(items[0].label, "Auto");
  assert.deepEqual(items[0].params, {});

  // The rest are exactly the shared pairs, in order.
  assert.deepEqual(
    items.slice(1).map((i) => i.params),
    TIMESCALE_PAIRS.map((p) => ({ upper: p.upper, lower: p.lower })),
  );

  /**
   * ⚠ And every offered pair must SURVIVE the action's own rule. This is the
   * assertion that would have failed on the old submenu for a reason renaming
   * could not fix: `view.timescale` rejects an upper tier that is not coarser,
   * and a menu that offers a combination the action then refuses is worse than
   * one that does not offer it.
   */
  for (const p of TIMESCALE_PAIRS) {
    assert.ok(
      TIER_UNITS.indexOf(p.upper) > TIER_UNITS.indexOf(p.lower),
      `${p.label}: upper must be coarser than lower, or view.timescale refuses it`,
    );
  }
});

/**
 * ⚠ §6.2's divider was reachable by DRAGGING and by nothing else — invariant 9.
 * `View ▸ Grid` and `View ▸ Gantt` named actions that had never existed, so the
 * one layout `ScheduleView`'s header points at had no menu route and no agent
 * route. ⚠ The ratio is the fraction the GRID takes, so Grid is 1 and Gantt is
 * 0; `model/view.ts` carried that direction backwards in a comment until the
 * same day, which is why this pins the numbers rather than just the wiring.
 */
test("⚠ View ▸ Grid and Gantt take the divider to the right extremes", () => {
  const view = MENUS.find((m) => m.label === "View")!;
  const items = view.items as (MenuItemish & { params?: Record<string, unknown> })[];
  const grid = items.find((i) => i.label === "Grid")!;
  const gantt = items.find((i) => i.label === "Gantt")!;

  assert.equal(grid.action, "view.splitRatio");
  assert.equal(gantt.action, "view.splitRatio");
  assert.ok(conductor.has("view.splitRatio"), "the divider has no registered capability again");

  // 1 = the grid takes the full width. 0 = the standalone Gantt.
  assert.deepEqual(grid.params, { ratio: 1 });
  assert.deepEqual(gantt.params, { ratio: 0 });
});

/**
 * §4.5's eight constraints — greyed since the menu was written, because every
 * item named `schedule.constraint.<abbrev>` and none was registered.
 *
 * ⚠⚠ **What this guards is not the wiring but the PARAM SHAPE.** Six of the
 * eight need a fixed type from the item AND a date from the person, and
 * `MenuBar`'s `run` used to treat `params` and `prompt` as an `else if` chain —
 * so those six would have opened a prompt, taken the answer and dispatched
 * without it. Asserting the item is "live" would have passed on that.
 */
test("⚠⚠ all eight §4.5 constraints dispatch one action with the right params", async () => {
  const { CONSTRAINT_TYPES } = await import("../model");

  const sched = MENUS.find((m) => m.label === "Schedule")!;
  const sub = (sched.items as MenuItemish[]).find((i) => i.label === "Constraints")!;
  const items = (sub.items as (MenuItemish & {
    params?: Record<string, unknown>;
    prompt?: { param: string };
  })[]).filter((i) => i.action === "schedule.constraint");

  assert.ok(conductor.has("schedule.constraint"), "the constraints have no capability again");

  // Every member of §4.5's vocabulary is offered, and nothing else is.
  assert.deepEqual(
    items.map((i) => i.params!.type).sort(),
    [...CONSTRAINT_TYPES].sort(),
    "the menu and CONSTRAINT_TYPES disagree about what §4.5 contains",
  );

  for (const i of items) {
    const dateless = i.params!.type === "asap" || i.params!.type === "alap";
    // ⚠ The six dated ones must ALSO carry a prompt — a fixed type with no way
    // to supply a date is the failure this test exists for.
    assert.equal(
      Boolean(i.prompt),
      !dateless,
      `${i.params!.type}: ${dateless ? "takes no date and must not prompt" : "needs a date and must prompt"}`,
    );
    if (!dateless) assert.equal(i.prompt!.param, "date");
  }
});

/**
 * ⚠⚠ **The prune — `withBuiltOnly`, 2026-08-18.**
 *
 * `GREYED` above pins the inventory of unregistered items, and every one of them
 * is a real unbuilt feature honestly declared. What it never asked is **who is
 * looking**. A developer should see all twenty-seven; a beta tester should see
 * none of them, because to a stranger a greyed menu is what an unfinished
 * product looks like and there is nothing they can do about any of it.
 *
 * That is the reversal `panels.ts` made for the activity rail on 2026-08-18.
 * These tests are the menu bar catching up, and they assert BOTH halves —
 * asserting only the pruned one would let a change that pruned dev builds too
 * pass while quietly deleting the inventory this file exists to protect.
 */
test("⚠⚠ a dev build keeps every greyed item — the inventory is not weakened", () => {
  const kept = withBuiltOnly(MENUS, "dev");
  assert.deepEqual(kept, MENUS, "a dev build must see the menu tree exactly as authored");

  const dead = namedActions(kept as unknown as MenuItemish[], []).length;
  const all = menuActions().length;
  assert.equal(dead, all, "a dev build lost menu actions it should have kept");
});

for (const channel of ["beta", "rc", "release"] as const) {
  test(`⚠⚠ a ${channel} build shows no item that dispatches nothing`, () => {
    const pruned = withBuiltOnly(MENUS, channel);
    const surviving = pruned.flatMap((m) =>
      namedActions(m.items as MenuItemish[], [m.label]),
    );
    const dead = surviving.filter(([a]) => !conductor.has(a));
    assert.deepEqual(
      dead.map(([a, where]) => `${where} → ${a}`),
      [],
      "these reach a stranger and throw when clicked",
    );
    // ⚠ The reader must actually be reading. A prune that returned nothing would
    // pass the assertion above for the wrong reason — the failure mode this
    // whole file was written about.
    assert.ok(surviving.length >= 60, `only ${surviving.length} items survived — the prune is too greedy`);
    assert.ok(pruned.some((m) => m.label === "File"), "the File menu was pruned away entirely");
  });
}

test("⚠ the prune leaves no empty container and no stray separator", () => {
  const walk = (items: MenuItemish[], where: string) => {
    const sep = (i: MenuItemish) => i.action === null && !i.items;
    assert.ok(!items.length || !sep(items[0]!), `${where} opens on a separator`);
    assert.ok(!items.length || !sep(items[items.length - 1]!), `${where} ends on a separator`);
    items.forEach((it, i) => {
      if (i && sep(it)) assert.ok(!sep(items[i - 1]!), `${where} has two separators in a row`);
      if (it.items) {
        assert.ok(it.items.length > 0, `${where} → ${it.label} is an empty submenu`);
        walk(it.items as MenuItemish[], `${where} → ${it.label}`);
      }
    });
  };
  for (const m of withBuiltOnly(MENUS, "beta")) {
    assert.ok(m.items.length > 0, `${m.label} survived with no items`);
    walk(m.items as MenuItemish[], m.label);
  }
});

test("⚠⚠ collapse-all collapses only PARENTS, and expand-all clears the set", async () => {
  /**
   * §3.3's two chords, wired 2026-08-21. Their `UNWIRED` reason claimed collapse
   * lived in "the grid's LOCAL state" — it is `view.collapsed` on the store, and
   * `row.collapse` had been writing it through the same setter all along. The
   * reason was wrong about WHERE THE STATE LIVES, which is what kept two chords
   * `keymap.md` specifies out of the product.
   *
   * ⚠ Testable because `COMMANDS` is a plain table of functions, which is the
   * half of a key binding that CAN be checked here — the harness cannot deliver
   * a keystroke to the grid at all.
   */
  const { demoSheet } = await import("../model/factory");
  const { hasChildren } = await import("../store/sheetStore");
  const sheet = demoSheet();
  let collapsed = new Set<string>();
  // ⚠ Built as a plain object and cast at each CALL, not `as never` up front:
  // spreading a `never` is a type error, and `npm test` typechecks the tests
  // (`tsc -p tsconfig.test.json`) where `tsx --test` alone does not.
  const args = () => ({
    sheet,
    collapsed,
    setCollapsed: (s: Set<string>) => void (collapsed = s),
  });

  COMMANDS["row.collapseAll"](args() as never);
  const parents = sheet.rows.filter((r) => hasChildren(sheet, r.id)).map((r) => String(r.id));
  assert.ok(parents.length > 0, "the fixture has no parent rows, so this proves nothing");
  assert.deepEqual([...collapsed].sort(), parents.sort());
  // ⚠ A leaf in the collapsed set is a row that shows nothing collapsed and that
  // `expand all` cannot visibly undo — so the filter is the point, not tidiness.
  const leaves = sheet.rows.filter((r) => !hasChildren(sheet, r.id)).map((r) => String(r.id));
  for (const id of leaves) assert.ok(!collapsed.has(id), `${id} is a leaf and was collapsed`);

  COMMANDS["row.expandAll"](args() as never);
  assert.equal(collapsed.size, 0, "expand all left something collapsed");
});

test("⚠⚠ row.insert inserts ABOVE only when the binding says so — both directions", async () => {
  /**
   * The failure the argument channel exists to prevent, and it is a SILENT one:
   * `row.insert` defaults to below, so a `Mod+Shift+=` that could not carry
   * `position` would have had `Mod+Enter`'s exact behaviour. `UNWIRED` recorded
   * the blocker as "the store inserts below only", which was false — `addRow`
   * had taken a position for weeks. The registry was the missing half.
   *
   * ⚠ Both calls asserted. Testing only the argued one passes on a handler
   * hardcoded to "above", which is the same bug pointing the other way.
   */
  const { useSheetStore } = await import("../store/sheetStore");
  const run = (args?: Record<string, unknown>) => {
    useSheetStore.getState().newSheet();
    for (let i = 0; i < 3; i++) useSheetStore.getState().addRow();
    const store = useSheetStore.getState();
    const rows = store.sheet.rows;
    const columns = store.sheet.columns;
    store.setCell(rows[0].id, columns[0].id, "first");
    store.setCell(rows[1].id, columns[0].id, "second");
    COMMANDS["row.insert"]({ store, row: rows[1], columns, args } as never);
    return useSheetStore
      .getState()
      .sheet.rows.map((r) => (r.cells[columns[0].id] ?? "") as string);
  };

  // ⚠ Read by CONTENT, not by index: the new row is the blank one, and asking
  // "where did the blank land relative to 'second'" is the observable. An index
  // assertion would pass on a row inserted at the wrong end of the sheet.
  const above = run({ position: "above" });
  const below = run();
  assert.equal(above.indexOf(""), above.indexOf("second") - 1, `inserted below on the above chord: ${JSON.stringify(above)}`);
  assert.equal(below.indexOf(""), below.indexOf("second") + 1, `inserted above on the default: ${JSON.stringify(below)}`);
});

test("⚠⚠ Ctrl+R means BOTH of the desktop spreadsheets' senses, and the discriminator is COLUMNS not cells", async () => {
  /**
   * Ruled by the user 2026-08-22. A multi-column selection fills rightward from
   * its leftmost column; a single column copies the column to its LEFT into it.
   *
   * ⚠ **A one-column range spanning many rows is the SINGLE-column sense**, not
   * the multi one — which is why the discriminator cannot be the cell count. A
   * person who dragged down a column and pressed `Ctrl+R` means "copy from the
   * left", forty times.
   */
  const { useSheetStore } = await import("../store/sheetStore");
  useSheetStore.getState().newSheet();
  for (let i = 0; i < 2; i++) useSheetStore.getState().addRow();
  for (const n of ["A", "B", "C"]) useSheetStore.getState().addColumn(n, "text");
  const columns = useSheetStore.getState().sheet.columns;
  const at = (n: string) => columns.findIndex((c) => c.name === n);
  const id = (n: string) => columns[at(n)].id;
  const rows = useSheetStore.getState().sheet.rows;
  const cell = (r: number, n: string) => useSheetStore.getState().sheet.rows[r].cells[id(n)] ?? null;

  // --- multi-column: the leftmost of the selection is the source ---
  useSheetStore.getState().setCell(rows[0].id, id("A"), "src");
  useSheetStore.getState().setCell(rows[0].id, id("B"), "stale");
  COMMANDS["grid.fillRight"]({
    store: useSheetStore.getState(),
    columns,
    colIndex: at("C"),
    rangeIds: () => ({ rowIds: [rows[0].id], columnIds: [id("A"), id("B"), id("C")] }),
  } as never);
  assert.equal(cell(0, "B"), "src", "the leftmost column of the selection was not the source");
  assert.equal(cell(0, "C"), "src");

  // --- single column, MANY ROWS: still the single-column sense ---
  //
  // ⚠ Two rows, deliberately. With one row this case cannot tell a
  // column-count discriminator from a cell-count one — `1 × 1` is not greater
  // than one either way — so a handler switching on the number of CELLS would
  // pass a one-row version of this test while misreading every real selection a
  // person makes by dragging down a column.
  useSheetStore.getState().setCell(rows[0].id, id("A"), "leftTop");
  useSheetStore.getState().setCell(rows[1].id, id("A"), "leftBottom");
  COMMANDS["grid.fillRight"]({
    store: useSheetStore.getState(),
    columns,
    colIndex: at("B"),
    rangeIds: () => ({ rowIds: [rows[0].id, rows[1].id], columnIds: [id("B")] }),
  } as never);
  assert.equal(cell(0, "B"), "leftTop", "a single-column Ctrl+R did not copy from the left");
  assert.equal(cell(1, "B"), "leftBottom", "the second row of a single-column Ctrl+R was missed");
});

test("⚠ Ctrl+R at the first column does nothing rather than reaching for some other column", async () => {
  // There is nothing to the left. Wrapping, or falling back to the selection
  // itself, would be a fill nobody asked for — and the silent no-op is the same
  // answer Mod+D gives on the last row.
  const { useSheetStore } = await import("../store/sheetStore");
  useSheetStore.getState().newSheet();
  useSheetStore.getState().addRow();
  const columns = useSheetStore.getState().sheet.columns;
  const rows = useSheetStore.getState().sheet.rows;
  const first = columns[0].id;
  useSheetStore.getState().setCell(rows[0].id, first, "keep");

  COMMANDS["grid.fillRight"]({
    store: useSheetStore.getState(),
    columns,
    colIndex: 0,
    rangeIds: () => ({ rowIds: [rows[0].id], columnIds: [first] }),
  } as never);

  assert.equal(useSheetStore.getState().sheet.rows[0].cells[first], "keep");
});

test("⚠⚠ the menu labels each Collapse-to-level item with ITS OWN chord", async () => {
  /**
   * `MenuBar.tsx`'s own rule is that the menu never lies about a key. One action
   * now carries nine bindings, so a label looked up by NAME alone would print
   * `Ctrl+Alt+1` beside *Level 5* and beside *Expand all*.
   */
  const { shortcutLabel } = await import("../keys");
  assert.ok(shortcutLabel("view.collapseToLevel", { level: 3 })?.includes("3"));
  assert.ok(shortcutLabel("view.collapseToLevel", { level: 5 })?.includes("5"));
  // ⚠ *Expand all* dispatches level 0, which nothing is bound to. Silence is the
  // honest answer and the file says so.
  assert.equal(shortcutLabel("view.collapseToLevel", { level: 0 }), null);
  // ⚠ And *Insert ▸ Row* passes no params: it must keep Ctrl+Enter rather than
  // picking up Ctrl+Shift+=, which inserts at the other end.
  assert.ok(shortcutLabel("row.insert")?.toLowerCase().includes("enter"));
});

test("⚠⚠ grid.cut is COPY plus CLEAR, over the same range copy would take", async () => {
  /**
   * `keymap.md` line 128 gives the three together — "Copy / Cut / Paste" — and
   * `spec.md` never mentions cut, so the behaviour follows from what copy and
   * paste already mean here. Two choices, both recorded in `Grid.tsx`:
   * it clears IMMEDIATELY (the online spreadsheets, not the desktop ones' deferred marching ants,
   * which needs a pending-clipboard state this grid has not got), and it takes
   * the RANGE, because copy does.
   *
   * ⚠ The clipboard cannot be reached from this suite, so what is asserted is
   * the half that is observable and the half that matters: **the cells are
   * emptied, and the text handed to the clipboard is what COPY would have
   * produced.** A cut that cleared without copying is the destructive failure.
   */
  const { useSheetStore } = await import("../store/sheetStore");
  useSheetStore.getState().newSheet();
  for (let i = 0; i < 2; i++) useSheetStore.getState().addRow();
  const store = () => useSheetStore.getState();
  const rows = store().sheet.rows;
  const name = store().sheet.columns[0].id;
  const owner = store().sheet.columns.find((c) => c.system === "owner")!.id;
  store().setCell(rows[0].id, name, "A");
  store().setCell(rows[0].id, owner, "Ann");
  store().setCell(rows[1].id, name, "B");

  const range = { rowIds: [rows[0].id, rows[1].id], columnIds: [name, owner] };
  // What COPY would have put on the clipboard, taken before the cut clears it.
  const expected = store().copyBlock(range.rowIds, range.columnIds);
  assert.match(expected, /A/, "the fixture produced no copy text — the assertion below is vacuous");

  let written: string | null = null;
  const clipboard = { writeText: (t: string) => { written = t; return Promise.resolve(); } };
  const original = globalThis.navigator;
  Object.defineProperty(globalThis, "navigator", { value: { clipboard }, configurable: true });
  try {
    COMMANDS["grid.cut"]({
      store: store(),
      row: rows[0],
      col: store().sheet.columns[0],
      rangeIds: () => range,
    } as never);
  } finally {
    Object.defineProperty(globalThis, "navigator", { value: original, configurable: true });
  }

  assert.equal(written, expected, "cut handed the clipboard something copy would not have");
  const after = [name, owner].flatMap((c) =>
    [0, 1].map((r) => useSheetStore.getState().sheet.rows[r].cells[c] ?? ""),
  );
  assert.deepEqual(after, ["", "", "", ""], "cut copied but did not clear");
});

test("⚠⚠ a menu label does not promise more than its action delivers", async () => {
  /**
   * The label-versus-handler sweep, 2026-08-22, over all 143 menu items. The
   * shape is `view.clearFilter`'s: an item labelled "Clear filter" whose action
   * cleared the SEARCH. **What a user meets is the label**, so a label that
   * overpromises is the defect they actually experience.
   *
   * ⚠ Two were found and both are pinned here, because each was corrected by
   * changing the LABEL — and a label is the easiest thing in this file for a
   * later edit to make aspirational again.
   */
  const { MENUS } = await import("./MenuBar");
  const flat: { label: string; action: string | null }[] = [];
  const walk = (items: readonly unknown[]) => {
    for (const raw of items) {
      const it = raw as { label?: string; action?: string | null; items?: readonly unknown[] };
      if (it.items) walk(it.items);
      if (it.label) flat.push({ label: it.label, action: it.action ?? null });
    }
  };
  for (const m of MENUS as unknown as { items: readonly unknown[] }[]) walk(m.items);
  assert.ok(flat.length > 100, `only ${flat.length} items walked — the walk is not reading the menus`);

  /**
   * ⚠⚠ §12.11 asks for ICS "as a subscribable calendar FEED"; what ships is a
   * FILE, and `sequence.exportSchedule` is registered `partial` for that reason.
   * The action's own title says "file". The menu said "feed".
   */
  const ics = flat.find((i) => i.action === "file.exportIcs");
  assert.ok(ics, "the ICS export item is gone");
  assert.doesNotMatch(
    ics!.label,
    /feed/i,
    'the ICS menu item promises a "feed" again — §12.11 asks for a subscribable feed and this exports a FILE',
  );

  /**
   * ⚠⚠ §5.1: "Any other baseline can be compared against on demand WITHOUT
   * changing the primary." This item changes the primary, which re-points every
   * variance column and the Gantt's baseline bars. ⚠ The on-demand comparison
   * is UNBUILT — `takeBaseline`, `listBaselines` and `setPrimaryBaseline` are
   * the only baseline actions — so the label cannot be made true by pointing it
   * somewhere else.
   */
  const baseline = flat.find((i) => i.action === "schedule.setPrimaryBaseline");
  assert.ok(baseline, "the primary-baseline item is gone");
  assert.doesNotMatch(
    baseline!.label,
    /compare/i,
    'an item dispatching schedule.setPrimaryBaseline calls itself a comparison again — §5.1 says a comparison must NOT change the primary, and view.compareBaseline is the verb that does not',
  );
  /**
   * ⚠ The other half, added when §5.1's comparison was built: an item OFFERING a
   * comparison must dispatch the verb that compares. Asserting only the negative
   * above would pass on a menu with no comparison at all.
   */
  const compare = flat.find((i) => /compare against/i.test(i.label));
  assert.ok(compare, "the Compare against… item is gone");
  assert.equal(
    compare!.action,
    "view.compareBaseline",
    "Compare against… dispatches something other than the comparison verb",
  );
});

test("⚠⚠ every collapse level the KEYBOARD binds is also on the MENU, and vice versa", () => {
  /**
   * ⚠⚠ **The two doors disagreed for two days and neither test noticed**, because
   * each door was internally consistent: `keys.test.ts` checked that all nine
   * chords resolve, and the test above checked that each menu item prints its own
   * chord. Nothing compared the two SETS. The menu offered levels 1–5 while
   * `keymap.md` line 148 bound 1–9, so `Ctrl+Alt+7` worked and no menu item said
   * so — a person could not reach what the keyboard and an agent could, which is
   * this repo's usual invariant 9 gap running backwards.
   *
   * ⚠ Five was never chosen. It was the length of `view.collapseToLevel1`…`5` —
   * five actions that were never registered — and it outlived them.
   *
   * ⚠ Asserted BOTH directions on purpose. A menu item with no binding is a
   * different defect from a binding with no menu item, and a one-directional
   * subset check passes while either is true.
   */
  const levelsIn = (xs: readonly { action?: string | null; params?: Record<string, unknown> }[]) =>
    xs
      .filter((x) => x.action === "view.collapseToLevel")
      .map((x) => Number(x.params?.level))
      // ⚠ Level 0 is *Expand all*, which nothing is bound to and must not be.
      .filter((n) => n > 0)
      .sort((a, b) => a - b);

  const menuLevels = levelsIn(
    MENUS.flatMap((m) => m.items).flatMap((i) => (i as { items?: unknown[] }).items ?? [i]) as never,
  );
  const boundLevels = levelsIn(
    DEFAULT_BINDINGS.map((b) => ({ action: b.command, params: b.args })) as never,
  );

  // ⚠ The instrument first: a comparison of two empty sets passes trivially.
  assert.ok(menuLevels.length > 1, `found ${menuLevels.length} collapse items in the menu`);
  assert.deepEqual(menuLevels, boundLevels);
});

test("⚠⚠ every PARAMETERISED binding has a door offering the SAME variant", () => {
  /**
   * ⚠⚠ **The generalisation of the collapse-level defect.** That one was caught
   * by a test naming `view.collapseToLevel`; this one covers the whole class —
   * any chord bound with `args`, checked against every door a person can click.
   * It fails on exactly the shipped defect: truncating the collapse menu back to
   * five flags levels 6–9. Checked.
   *
   * ⚠⚠ **A door is not only a menu item.** This product has at least three:
   * the menu BAR (`MENUS`), the grid's and the Gantt's CONTEXT MENUS, and the
   * panels — the last three being hand-written `conductor.dispatch("x", {...})`
   * calls rather than data, which is why the source is scanned. A sweep that
   * read `MENUS` alone reported `row.insert`'s "above" variant as unreachable
   * when *Insert row above* has been on the grid's row menu all along.
   *
   * ⚠⚠ **Deliberately ONLY the parameterised bindings.** The tempting version —
   * "every bound command has a clickable door" — reports LIVE CODE AS DEAD,
   * which the comment above calls this repo's oldest recorded mistake, and it
   * did exactly that when tried: `grid.copy`, `grid.fillDown`, `row.collapse`
   * and `row.expand` have no menu item and no dispatch anywhere, and are all
   * reachable — by the caret in the gutter, by §3.2's fill handle, by a row
   * drag. **DIRECT MANIPULATION IS A DOOR, and no grep over dispatches sees
   * one.** Variants are safe to check because a variant is a distinct set of
   * ARGS, and an affordance that carries args must name them somewhere.
   */
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const files: string[] = [];
  const walk = (d: string) =>
    readdirSync(d).forEach((f) => {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f) && !f.includes(".test.")) files.push(p);
    });
  walk(root);

  const doors = new Map<string, string[]>();
  const add = (cmd: string, text: string) =>
    doors.set(cmd, [...(doors.get(cmd) ?? []), text]);

  const flat: { action?: string | null; params?: Record<string, unknown>; items?: unknown[] }[] = [];
  const walkM = (xs: typeof flat) =>
    xs.forEach((i) => { flat.push(i); if (i?.items) walkM(i.items as typeof flat); });
  (MENUS as unknown as { items: typeof flat }[]).forEach((m) => walkM(m.items));
  flat.forEach((i) => i?.action && add(i.action, JSON.stringify(i.params ?? {})));

  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/dispatch\(\s*"([\w.]+)"\s*(?:,\s*\{([^{}]*)\})?/g)) {
      add(m[1], (m[2] ?? "").replace(/\s+/g, ""));
    }
  }

  // ⚠ The instrument first: with no doors collected, every check below passes
  // vacuously and the test would be green and blind.
  assert.ok(doors.size > 50, `only ${doors.size} doors found — the scan is broken`);

  const unreachable: string[] = [];
  for (const b of DEFAULT_BINDINGS as unknown as { key: string; command: string; args?: Record<string, unknown> }[]) {
    if (!b.args) continue;
    const want = Object.entries(b.args);
    const hit = (doors.get(b.command) ?? []).some((d) =>
      want.every(([k, v]) => new RegExp(`"?${k}"?\\s*:\\s*"?${String(v)}"?`).test(d)),
    );
    if (!hit) unreachable.push(`${b.key} → ${b.command} ${JSON.stringify(b.args)}`);
  }
  assert.deepEqual(unreachable, [], `bound variants no door offers:\n  ${unreachable.join("\n  ")}`);
});
