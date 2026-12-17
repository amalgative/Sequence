/**
 * Schedule ▸ Baselines ▸ Compare against… / Set the primary baseline… — the picker that replaced a
 * typed name (ruled 2026-10-03). The dialog cannot be rendered under `node --test`, so this tests
 * what it draws (`baselineChoices`), what choosing sends (`confirmPick`, through the REAL conductor),
 * and — by source — that the menu opens the dialog and the dialog dispatches through `confirmPick`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BASELINE_PICK_ACTIONS, baselineChoices, confirmPick, pickParams } from "./baselinePicker";
import { MENUS, MENU_SURFACE, type Item } from "./MenuBar";
import { conductor } from "../conductor/actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { describe } from "./resultSentence";

const sheet = {
  baselines: [
    { id: "bl_old", name: "Contract", takenAt: "2026-01-05T09:00:00.000Z", takenBy: "Ana" },
    { id: "bl_new", name: "Rev C", takenAt: "2026-03-14T09:00:00.000Z", takenBy: "" },
    { id: "bl_mid", name: "Rev B", takenAt: "2026-02-10T09:00:00.000Z", takenBy: "Ben" },
  ],
  schedule: { primaryBaselineId: "bl_old" },
};

test("the picker lists every baseline by name, date and author — newest first — then the 'none' choice", () => {
  const { choices } = baselineChoices("view.compareBaseline", sheet, null);
  assert.deepEqual(
    choices.map((c) => [c.id, c.name, c.detail]),
    [
      ["bl_new", "Rev C", "2026-03-14"],
      ["bl_mid", "Rev B", "2026-02-10 · Ben"],
      ["bl_old", "Contract", "2026-01-05 · Ana"],
      [null, "The primary baseline", "Stop comparing against another one"],
    ],
  );
  assert.deepEqual(choices.find((c) => c.id === "bl_old")?.tags, ["primary"]);
  const primary = baselineChoices("schedule.setPrimaryBaseline", sheet, null).choices;
  assert.deepEqual(primary.at(-1), { id: null, name: "No primary baseline", detail: "Variance columns show nothing until one is chosen", tags: [] });
});

test("it starts on what a person most likely came for", () => {
  // Comparing: the baseline already compared against…
  assert.equal(baselineChoices("view.compareBaseline", sheet, "bl_mid").initial, "bl_mid");
  // …else the newest that is NOT the primary (comparing against the primary is what the sheet already does).
  assert.equal(baselineChoices("view.compareBaseline", sheet, null).initial, "bl_new");
  assert.equal(
    baselineChoices("view.compareBaseline", { ...sheet, schedule: { primaryBaselineId: "bl_new" } }, null).initial,
    "bl_mid",
    "the newest is the primary, so the next one",
  );
  // Setting the primary: the current primary, else the newest.
  assert.equal(baselineChoices("schedule.setPrimaryBaseline", sheet, null).initial, "bl_old");
  assert.equal(baselineChoices("schedule.setPrimaryBaseline", { ...sheet, schedule: { primaryBaselineId: null } }, null).initial, "bl_new");
  // An id the sheet no longer holds (a deleted baseline) is not "the one already chosen".
  assert.equal(baselineChoices("view.compareBaseline", sheet, "bl_gone").initial, "bl_new");
  assert.equal(baselineChoices("schedule.setPrimaryBaseline", { ...sheet, schedule: { primaryBaselineId: "bl_gone" } }, null).initial, "bl_new");
});

/**
 * ⚠⚠ **Same-instant baselines: the one appended LATER is the newer, and it comes first.** Baselines
 * are append-only, so list order IS taking order when the stamps cannot tell. The tie-break is
 * explicit in `baselineChoices` rather than left to the sort's stability: a tie answered 0 was one
 * the engine's call order decided whether anything could see (the open row this replaced).
 * ⚠ Each fixture puts the tied pair in the order the answer must REVERSE, so a tie answered 0, or
 * broken the other way, or `===` flipped, keeps the sheet's order and fails.
 */
test("two baselines taken in the same instant list the later-taken first, and the newest starts selected", () => {
  const t = "2026-04-01T09:00:00.000Z";
  const at = (id: string, takenAt = t) => ({ id, name: id, takenAt, takenBy: "" });
  const ids = (s: Parameters<typeof baselineChoices>[1]) => baselineChoices("view.compareBaseline", s, null).choices.map((c) => c.id);

  assert.deepEqual(ids({ ...sheet, baselines: [at("bl_a"), at("bl_b")] }), ["bl_b", "bl_a", null]);
  assert.deepEqual(ids({ ...sheet, baselines: [at("bl_x"), at("bl_y"), at("bl_z")] }), ["bl_z", "bl_y", "bl_x", null]);
  // Ties among different instants: the instant decides first, the list order only within one.
  assert.deepEqual(
    ids({ ...sheet, baselines: [at("bl_t1"), at("bl_later", "2026-05-01T09:00:00.000Z"), at("bl_t2"), at("bl_early", "2026-03-01T09:00:00.000Z")] }),
    ["bl_later", "bl_t2", "bl_t1", "bl_early", null],
  );
  // What starts selected follows: the newest is the later-appended twin.
  const twins = { baselines: [at("bl_a"), at("bl_b")], schedule: { primaryBaselineId: null } };
  assert.equal(baselineChoices("schedule.setPrimaryBaseline", twins, null).initial, "bl_b");
  assert.equal(baselineChoices("view.compareBaseline", { ...twins, schedule: { primaryBaselineId: "bl_b" } }, null).initial, "bl_a");
});

test("choosing dispatches the CHOSEN baseline's id as the action's own param", async () => {
  const calls: [string, Record<string, unknown>][] = [];
  await confirmPick(async (a, p) => void calls.push([a, p]), "view.compareBaseline", "bl_mid");
  await confirmPick(async (a, p) => void calls.push([a, p]), "schedule.setPrimaryBaseline", null);
  assert.deepEqual(calls, [
    ["view.compareBaseline", { baseline: "bl_mid" }],
    ["schedule.setPrimaryBaseline", { baseline: null }],
  ]);
  assert.deepEqual(pickParams("x"), { baseline: "x" });
});

test("…and through the real conductor, the pick lands: compare leaves the primary alone, set changes it", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const s = () => useSheetStore.getState();
  s().takeBaseline("First", "2026-01-05T00:00:00.000Z");
  s().takeBaseline("Second", "2026-02-05T00:00:00.000Z");
  const [first, second] = s().sheet.baselines;
  assert.equal(s().sheet.schedule.primaryBaselineId, first.id, "control: the first baseline taken is the primary");

  const dispatch = (a: string, p: Record<string, unknown>) => conductor.dispatch(a, p);
  const cmp = await confirmPick(dispatch, "view.compareBaseline", second.id);
  assert.equal(cmp.ok, true);
  assert.equal(s().view.compareBaselineId, second.id, "the comparison did not land on the chosen baseline");
  assert.equal(s().sheet.schedule.primaryBaselineId, first.id, "comparing changed the primary");

  await confirmPick(dispatch, "schedule.setPrimaryBaseline", second.id);
  assert.equal(s().sheet.schedule.primaryBaselineId, second.id, "the primary did not move to the chosen baseline");

  // ⚠ Picked in a dialog, so the result line is what confirms WHICH one — said in words.
  assert.deepEqual(describe("view.compareBaseline", (cmp as { result: unknown }).result), {
    kind: "message",
    text: 'Comparing against "Second". The primary baseline is unchanged.',
  });
  const back = await confirmPick(dispatch, "view.compareBaseline", null);
  assert.equal(s().view.compareBaselineId, null);
  assert.deepEqual(describe("view.compareBaseline", (back as { result: unknown }).result), {
    kind: "message",
    text: "Comparing against the primary baseline again.",
  });

  // Dual-baseline overlay & inline Gantt badges view toggles remain independent of primary baseline.
  s().setSecondaryBaseline(second.id);
  assert.equal(s().view.secondaryBaselineId, second.id);
  s().setShowGanttBadges(true);
  assert.equal(s().view.showGanttBadges, true);
  s().setCompareBaseline(second.id);
  assert.equal(s().view.secondaryBaselineId, null, "comparing same baseline clears redundant 2nd overlay");
});

const leaves = (items: Item[]): Item[] => items.flatMap((i) => (i.items?.length ? leaves(i.items) : i.action ? [i] : []));

test("both menu items open the picker instead of prompting for a typed name", () => {
  const baselines = leaves(MENUS.find((m) => m.label === "Schedule")!.items);
  for (const action of BASELINE_PICK_ACTIONS) {
    assert.deepEqual(MENU_SURFACE[action], { dialog: "baseline" }, `${action} opens the baseline picker`);
    const item = baselines.find((i) => i.action === action);
    assert.ok(item, `${action} is on the Schedule menu`);
    assert.equal(item!.prompt, undefined, `${action} still asks for a typed name`);
  }
});

const src = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), "utf8");

test("the menu bar opens the picker for a baseline surface, and the dialog dispatches through confirmPick", () => {
  const bar = src("./MenuBar.tsx");
  const body = bar.slice(bar.indexOf("const runItem = useCallback("), bar.indexOf("const run = useCallback("));
  // ⚠ Since 2026-10-03 the routing lives in `openMenuSurface` (driven from the native echo in
  // `nativeMenu.test.ts`); runItem hands it the opener that sets the picker.
  assert.match(body, /baseline: \(action, label\) => setBaselinePick\(\{ action, label \}\)/, "runItem does not open the baseline picker");
  const helper = bar.slice(bar.indexOf("export async function openMenuSurface("), bar.indexOf("export const MENUS"));
  assert.match(helper, /surface\.dialog === "baseline"\) open\.baseline\(/, "openMenuSurface does not route a baseline surface to the picker");
  assert.match(bar, /\{baselinePick && \(\s*<BaselinePickerDialog action=\{baselinePick\.action\}/, "the picker is never rendered");
  const dialog = src("./BaselinePickerDialog.tsx");
  assert.match(dialog, /confirmPick\(\(a, p\) => conductor\.dispatch\(a, p\), action, chosen\)/, "the dialog does not dispatch the chosen baseline");
  assert.match(dialog, /baselineChoices\(action, sheet, comparing\)/, "the dialog does not draw baselineChoices");
});
