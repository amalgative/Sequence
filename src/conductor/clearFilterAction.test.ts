/**
 * §3.4's `view.clearFilter` — "show every row again".
 *
 * ⚠⚠ **It was a PARTIAL VERB and shipped as one.** The handler was
 * `setSearch("")` and nothing else, while the title read "Clear filter" and the
 * description promised every row back. §3.4 specifies TWO things that hide a row
 * and says they compose — "a saved filter narrows the sheet, then search narrows
 * that" — so a filtered sheet stayed filtered and the action reported success.
 *
 * ⚠⚠ **Two doors, exact mirrors.** `ViewsPanel.tsx`'s button (aria-label "Clear
 * the filter") calls `setFilter(undefined)` and leaves the search; this cleared
 * the search and left the filter. NEITHER cleared both, and the two carried
 * near-identical labels. Ruled 2026-08-22: this one clears everything that hides
 * a row; the panel's button keeps its narrow scope and its narrow name.
 *
 * ⚠ Found by re-reading `UNWIRED`, whose entry for `Mod+Shift+X` blamed a
 * missing "grid context" — one `when` clause — rather than the verb.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet, createRow } from "../model/factory";

function filtered() {
  const base = createScheduleSheet("Programme");
  const nameId = base.columns[0].id;
  useSheetStore.getState().setSheet({
    ...base,
    rows: [createRow({ [nameId]: "Alpha" }), createRow({ [nameId]: "Beta" })],
  });
  useSheetStore.getState().setSearch("Alpha");
  useSheetStore.getState().setFilter({
    combinator: "and",
    conditions: [{ columnId: nameId, op: "equals", value: "Alpha" }],
  } as never);
  return nameId;
}

const view = () => useSheetStore.getState().view;

test("⚠⚠ view.clearFilter clears BOTH things that hide a row", async () => {
  filtered();
  // ⚠ The control first. Asserting "both are empty afterwards" proves nothing
  // unless both were non-empty before — an action that clears one, on a sheet
  // where the other was never set, passes a naive version of this test.
  assert.equal(view().search, "Alpha", "the fixture did not set a search");
  assert.equal(view().filter?.conditions.length, 1, "the fixture did not set a filter");

  await conductor.dispatch("view.clearFilter", {});

  assert.equal(view().search, "", "the search survived clearFilter");
  assert.equal(view().filter, undefined, "⚠ the SAVED FILTER survived clearFilter — the partial verb is back");
});

test("⚠ it reports what it cleared, so 'nothing was filtering' is distinguishable from 'the call did nothing'", async () => {
  filtered();
  const hit = (await conductor.dispatch("view.clearFilter", {})) as {
    result?: { clearedSearch?: boolean; clearedConditions?: number };
  };
  assert.equal(hit.result?.clearedSearch, true);
  assert.equal(hit.result?.clearedConditions, 1);

  // Already clear: the same call, and the report says so rather than repeating.
  const miss = (await conductor.dispatch("view.clearFilter", {})) as {
    result?: { clearedSearch?: boolean; clearedConditions?: number };
  };
  assert.equal(miss.result?.clearedSearch, false);
  assert.equal(miss.result?.clearedConditions, 0);
});

test("⚠ the OTHER door keeps its narrow scope — setFilter(undefined) leaves the search alone", () => {
  /**
   * The deliberate asymmetry, pinned so nobody "fixes" it into a second
   * everything-clearer. `ViewsPanel`'s button sits inside the filter editor
   * beside the conditions it removes; clearing a search box from in there would
   * be a side effect nobody asked for. **Different verbs, different names** —
   * the confusion was the labels, not the scopes.
   */
  filtered();
  useSheetStore.getState().setFilter(undefined);
  assert.equal(view().filter, undefined);
  assert.equal(view().search, "Alpha", "the panel's Clear button now also clears the search");
});

test("⚠ Mod+Shift+X is bound to it, and only became bindable when the verb was whole", async () => {
  const { DEFAULT_BINDINGS, UNWIRED } = await import("../keys/defaults");
  const bound = DEFAULT_BINDINGS.find((b) => b.key === "Mod+Shift+X");
  assert.equal(bound?.command, "view.clearFilter");
  assert.ok(!UNWIRED.some((u) => u.key === "Mod+Shift+X"), "still listed as unwired as well as bound");
});

// ---------------------------------------------------------------------------
// §3.4's Toggle filter — keymap.md's Mod+Shift+L
// ---------------------------------------------------------------------------

test("⚠⚠ view.toggleFilter SUSPENDS and RESTORES — it never discards", async () => {
  /**
   * ⚠ **`keymap.md` is what settles the meaning**, not a preference: *Toggle
   * filter* and *Clear all filters* sit on ADJACENT ROWS of one table. One of
   * them clears, so this one cannot. §3.4 names no toggle verb.
   *
   * ⚠ Round trip asserted, not just the suspend. A toggle that loses the
   * conditions is `clearFilter` with a second name.
   */
  const nameId = filtered();
  const before = JSON.stringify(view().filter);
  assert.ok(view().filter, "the fixture set no filter");

  await conductor.dispatch("view.toggleFilter", {});
  assert.equal(view().filter, undefined, "the filter was not set aside");
  assert.ok(view().suspendedFilter, "it was discarded rather than suspended");

  await conductor.dispatch("view.toggleFilter", {});
  assert.equal(JSON.stringify(view().filter), before, "the restored filter is not the one suspended");
  assert.equal(view().suspendedFilter, undefined, "the stash survived the restore");
  assert.ok(nameId);
});

test("⚠ it leaves the SEARCH alone — that box is visible and the person owns it", async () => {
  filtered();
  assert.equal(view().search, "Alpha");
  await conductor.dispatch("view.toggleFilter", {});
  assert.equal(view().search, "Alpha", "toggling the filter blanked the search box");
});

test("⚠ with nothing to toggle it REPORTS rather than looking like a dead key", async () => {
  /**
   * ⚠ **The VIEW is cleared explicitly, and the first draft of this test did
   * not.** `setSheet` replaces the sheet and leaves `view` untouched, so a
   * filter suspended by the test above leaked in and this read "restored". A
   * store that outlives the fixture is this file's own trap.
   */
  const { createScheduleSheet, createRow } = await import("../model/factory");
  const base = createScheduleSheet("Programme");
  useSheetStore.getState().setSheet({ ...base, rows: [createRow({})] });
  useSheetStore.getState().setFilter(undefined);
  useSheetStore.getState().setSearch("");
  assert.equal(view().suspendedFilter, undefined, "the fixture starts suspended — the assertion below is vacuous");

  const r = (await conductor.dispatch("view.toggleFilter", {})) as { result?: { outcome?: string } };
  assert.equal(r.result?.outcome, "nothing");
});

test("⚠⚠ clearing the filter drops the SUSPENDED one — no ghost comes back", async () => {
  /**
   * The trap this pairing invites: suspend a filter, then "show every row
   * again", then toggle — and a filter the person had CLEARED returns from
   * nowhere. ⚠ Enforced in `setFilter` rather than in `view.clearFilter`, so
   * **both doors** get it: the action and `ViewsPanel`'s own Clear button go
   * through that one setter.
   */
  filtered();
  await conductor.dispatch("view.toggleFilter", {});
  assert.ok(view().suspendedFilter, "nothing was suspended, so this proves nothing");

  await conductor.dispatch("view.clearFilter", {});
  assert.equal(view().suspendedFilter, undefined, "a cleared filter is still restorable");

  const r = (await conductor.dispatch("view.toggleFilter", {})) as { result?: { outcome?: string } };
  assert.equal(r.result?.outcome, "nothing", "the ghost came back");
});

test("⚠ Mod+Shift+L is bound to it, and left UNWIRED behind", async () => {
  const { DEFAULT_BINDINGS, UNWIRED } = await import("../keys/defaults");
  assert.equal(DEFAULT_BINDINGS.find((b) => b.key === "Mod+Shift+L")?.command, "view.toggleFilter");
  assert.ok(!UNWIRED.some((u) => u.key === "Mod+Shift+L"), "still listed as unwired as well as bound");
});

// ---------------------------------------------------------------------------
// §5.1's on-demand baseline comparison
// ---------------------------------------------------------------------------

test("⚠⚠ view.compareBaseline changes what you SEE without changing the primary", async () => {
  /**
   * §5.1: "Any other baseline can be compared against on demand **without
   * changing the primary**." Until 2026-08-22 the menu OFFERED this and
   * dispatched `schedule.setPrimaryBaseline` — a permanent change in answer to a
   * request to look.
   *
   * ⚠ Both halves asserted. That the comparison takes effect is half the clause;
   * that the primary is untouched is the half the old behaviour broke.
   */
  const { createScheduleSheet, createRow } = await import("../model/factory");
  const { activeBaseline } = await import("../model/baseline");
  const base = createScheduleSheet("Programme");
  const nameId = base.columns[0].id;
  useSheetStore.getState().setSheet({ ...base, rows: [createRow({ [nameId]: "A" })] });
  useSheetStore.getState().setCompareBaseline(null);

  useSheetStore.getState().takeBaseline("Rev C", "me");
  useSheetStore.getState().takeBaseline("Rev D", "me");
  const sheet = () => useSheetStore.getState().sheet;
  const revC = sheet().baselines.find((b) => b.name === "Rev C")!;
  const revD = sheet().baselines.find((b) => b.name === "Rev D")!;
  useSheetStore.getState().setPrimaryBaseline(revC.id);
  assert.equal(activeBaseline(sheet())?.id, revC.id, "the fixture did not set the primary");

  const r = (await conductor.dispatch("view.compareBaseline", { baseline: "Rev D" })) as {
    result?: { comparing?: { name?: string } };
  };
  assert.equal(r.result?.comparing?.name, "Rev D");

  const compareId = useSheetStore.getState().view.compareBaselineId;
  assert.equal(activeBaseline(sheet(), compareId)?.id, revD.id, "the comparison did not take effect");
  assert.equal(
    sheet().schedule.primaryBaselineId,
    revC.id,
    "⚠ THE PRIMARY MOVED — this is exactly what §5.1 forbids and what the old menu item did",
  );

  await conductor.dispatch("view.compareBaseline", { baseline: null });
  assert.equal(useSheetStore.getState().view.compareBaselineId, null, "it could be set and not cleared");
});

test("⚠ a DANGLING comparison falls back to the primary, never to nothing", async () => {
  /**
   * A comparison baseline deleted while selected must not blank every variance
   * column: "we never said" (§5.1's unbaselined rule) and "you were looking at
   * Rev D" are different answers, and only the first is a fact about the
   * programme.
   */
  const { activeBaseline } = await import("../model/baseline");
  const sheet = {
    schedule: { primaryBaselineId: "baseline_primary" },
    baselines: [{ id: "baseline_primary", name: "Rev C" }],
  };
  assert.equal(activeBaseline(sheet, "baseline_deleted")?.id, "baseline_primary");
});

test("⚠ an unknown baseline name is REFUSED rather than silently ignored", async () => {
  const r = (await conductor.dispatch("view.compareBaseline", { baseline: "Rev Z" })) as {
    result?: { error?: string };
  };
  assert.match(String(r.result?.error), /No baseline/);
});
