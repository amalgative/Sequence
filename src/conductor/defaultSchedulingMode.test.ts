/**
 * §4.6's project default for new rows — "New rows are Auto by default; the
 * default is a project setting."
 *
 * ⚠⚠ **This exists because the field had NEITHER a reader nor a writer.**
 * `defaultSchedulingMode` sat in `ScheduleSettings` with `.default("auto")`,
 * and the rest of §4.6 was built around it: a `scheduling` system column, the
 * engine honouring `manual`, §5.4's M1 counting manual rows, `manualConflict`
 * flagging the contradictions. Every part existed except the sentence that says
 * a project chooses the default — so `addRow` built `cells: {}` and the setting
 * was decorative.
 *
 * ⚠⚠ **The field also SURVIVED the sweep meant to catch it.** 2026-08-20 swept
 * 367 schema fields for a reference outside their own declaration; this one
 * matched `SchedulingModeSchema.default(…)` rather than `z.`, so the instrument
 * never saw it as a field at all. The assertions below therefore run the WHOLE
 * CHAIN — setting → new row → the engine's own input → §5.4's count — because a
 * test that stopped at the store would pass throughout the period the field did
 * nothing, which is precisely the state it was found in.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { findSystemColumn } from "../model/column";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
}

const mode = () => useSheetStore.getState().sheet.schedule.defaultSchedulingMode;

/** What the ENGINE thinks is manual, via §5.4's M1 — not what the store stored. */
async function manualRowsPerTheEngine(): Promise<string[]> {
  const r = await conductor.dispatch("schedule.checkQuality", {});
  assert.equal(r.ok, true, "the quality check refused");
  const checks = (r.ok === true ? r.result : null) as { checks: { ref: string; rows?: string[] }[] };
  return checks.checks.find((c) => c.ref === "M1")?.rows ?? [];
}

const schedulingCellOf = (rowId: string) => {
  const s = useSheetStore.getState().sheet;
  const col = findSystemColumn(s.columns, "scheduling");
  assert.ok(col, "the fixture has no Scheduling column, so this file tests nothing");
  return s.rows.find((r) => r.id === rowId)?.cells[col.id];
};

test("§4.6's shipped default is auto", () => {
  reset();
  assert.equal(mode(), "auto");
});

test("⚠ the fixture starts with NO manual rows, or every guard below proves nothing", async () => {
  // The trap that made the threshold test assert downward: a fixture already
  // satisfying the property turns a real guard into a green light. Pinned as its
  // own test so that if `demoSheet()` ever ships a manual row, THIS fails and
  // names the reason rather than the four tests below going quietly useless.
  reset();
  assert.deepEqual(await manualRowsPerTheEngine(), []);
});

test("⚠⚠ a new row made under the default REACHES THE ENGINE as manual", async () => {
  // The whole point, and the part that did not exist. `addRow` built `cells: {}`
  // unconditionally, so the setting could be changed and every new row was still
  // auto. Asserted through `checkQuality` rather than through the cell, because
  // the cell is only the halfway house — the chain is store → cell → `bridge.ts`
  // → `TaskInput.scheduling` → M1, and it was broken at the first link.
  reset();
  const r = await conductor.dispatch("schedule.setDefaultSchedulingMode", { mode: "manual" });
  assert.equal(r.ok, true);
  assert.equal(mode(), "manual");

  const rowId = useSheetStore.getState().addRow();
  assert.equal(schedulingCellOf(rowId), "manual", "the new row carries no scheduling cell");
  assert.deepEqual(
    await manualRowsPerTheEngine(),
    [rowId],
    "the cell was written but the engine still schedules the row automatically",
  );
});

test("⚠⚠ under auto the new row gets NO cell at all, which keeps stored documents byte-identical", async () => {
  // ⚠ The asymmetry is deliberate and load-bearing. `bridge.ts` reads a missing
  // cell as auto (`scheduling === "manual" ? "manual" : "auto"`), so writing an
  // explicit `"auto"` would schedule identically while changing the DOCUMENT —
  // every new row in every existing programme gaining a cell it did not have.
  // That is the class of change the worktree-at-old-HEAD output sweep exists to
  // catch, and the same reasoning `projectCalendar`'s `null` default is held to.
  reset();
  const rowId = useSheetStore.getState().addRow();
  assert.equal(schedulingCellOf(rowId), undefined, "an auto row gained a scheduling cell it did not need");
  assert.deepEqual(await manualRowsPerTheEngine(), [], "an auto row reached the engine as manual");
});

test("⚠⚠ the default applies AT CREATION and never rewrites rows that already exist", async () => {
  // A project setting that retroactively re-moded existing rows would be a
  // different and much worse feature: switching the default back to auto would
  // silently hand the engine ownership of dates a person had typed, which is
  // §4.6's "never silently corrected" read backwards.
  reset();
  await conductor.dispatch("schedule.setDefaultSchedulingMode", { mode: "manual" });
  const madeManual = useSheetStore.getState().addRow();

  await conductor.dispatch("schedule.setDefaultSchedulingMode", { mode: "auto" });
  const madeAuto = useSheetStore.getState().addRow();

  assert.equal(schedulingCellOf(madeManual), "manual", "an existing row was re-moded by a later setting change");
  assert.equal(schedulingCellOf(madeAuto), undefined);
  assert.deepEqual(await manualRowsPerTheEngine(), [madeManual]);
});

test("⚠⚠ the mode ENTERS THE UNDO STACK, asserted by depth rather than by undoing", async () => {
  // It changes the sheet, so it belongs in the undo stack: a setter written with
  // `set` instead of `commit` skips `past`, `dirty` and the §4.3 recompute gate
  // while looking identical from every assertion above.
  //
  // ⚠⚠ **This first read "set it, undo, expect auto" and was DORMANT — it passed
  // with `commit` swapped for a bare `set`.** `setSheet` leaves one entry on the
  // stack, so `undo()` popped THAT and restored a pre-fixture sheet whose mode is
  // `auto` for reasons having nothing to do with this setter. The observable
  // property is that the stack GREW; undoing conflates it with whatever was
  // already on there, which on a freshly-reset store is never nothing.
  reset();
  const before = useSheetStore.getState().past.length;
  await conductor.dispatch("schedule.setDefaultSchedulingMode", { mode: "manual" });
  assert.equal(mode(), "manual");
  assert.equal(
    useSheetStore.getState().past.length,
    before + 1,
    "the change never entered the undo stack — the setter is bypassing `commit`",
  );
  useSheetStore.getState().undo();
  assert.equal(mode(), "auto", "undoing the change did not restore the previous mode");
});

test("⚠ a mode outside the enum is refused rather than stored", async () => {
  reset();
  const r = await conductor.dispatch("schedule.setDefaultSchedulingMode", { mode: "sometimes" });
  assert.equal(r.ok, false, "an unknown scheduling mode was accepted");
  assert.equal(mode(), "auto", "a refused call still changed the default");
});

test("⚠ the result reports whether §4.6's column is HIDDEN, which is what makes manual visible", async () => {
  // Invariant 8. Setting the default to manual while the Scheduling column is
  // hidden — which is how it ships — changes how new rows behave with nothing on
  // screen saying so. The action says which state it left the user in.
  reset();
  const r = await conductor.dispatch("schedule.setDefaultSchedulingMode", { mode: "manual" });
  const value = r.ok === true ? (r.result as { was: string; schedulingColumnHidden: boolean | null }) : null;
  assert.equal(value?.was, "auto", "the previous mode was not reported");
  // ⚠ This asserted `true` when it was written earlier the same day, and flipped
  // on 2026-08-21 when §4.6's "A visible **Scheduling** column" was finally taken
  // literally and `factory.ts` stopped shipping it hidden. The action still
  // reports the state; the state is now the one the spec asked for.
  assert.equal(value?.schedulingColumnHidden, false, "the column's visibility was not reported");
});

test("⚠ it is on the MENU as well as in the registry — invariant 9 runs both ways", async () => {
  // The field's whole defect was being unreachable. Registering an action fixes
  // that for an agent; a person needs the menu item.
  const { MENUS } = await import("../ui/MenuBar");
  const menus = JSON.stringify(MENUS);
  assert.ok(menus.includes("schedule.setDefaultSchedulingMode"), "registered but no menu item reaches it");
  // ⚠ Both values, because the item is a submenu of fixed `params` rather than a
  // prompt: a submenu offering only one of a two-member enum is half a control,
  // and nothing else in the file would notice.
  assert.ok(menus.includes('"mode":"auto"'), "the menu cannot set the default back to auto");
  assert.ok(menus.includes('"mode":"manual"'), "the menu cannot set the default to manual");
});

test("⚠⚠ §4.6's Scheduling column is VISIBLE — the spec's own word, said twice", () => {
  // `spec.md` §4.6 opens "A visible **Scheduling** column, per row, with two
  // values", and §1's contrast table sets this product against "The desktop scheduler's
  // manual/auto scheduling as a hidden per-task mode that silently stops honouring logic".
  //
  // ⚠⚠ **It shipped `hidden: true` until 2026-08-21** — the competitor's defect
  // wearing this product's name. It became load-bearing the same day
  // `defaultSchedulingMode` gained a writer: a project set to manual makes every
  // new row manual, and hidden meant that happened with nothing on screen.
  //
  // ⚠ Guarded here rather than left to the eye because unhiding it costs real
  // estate on every plot (61 of 67 output-sweep artifacts changed), which is
  // exactly the kind of pressure that gets a column quietly hidden again.
  const col = findSystemColumn(demoSheet().columns, "scheduling");
  assert.ok(col, "no Scheduling column at all");
  assert.notEqual(col.hidden, true, "§4.6's Scheduling column is hidden again");
});
