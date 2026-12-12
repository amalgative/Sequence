/**
 * THE ROW NUMBERS AN AGENT READS BACK — `schedule.read`, `schedule.explain` and
 * what `schedule.takeBaseline` returns.
 *
 * ⚠⚠ **Three actions here number or index rows, and NOTHING asserted the number.**
 * The sweep of `conductor/actions.ts` left `i + 1` → `i + 2`, `findIndex(…) + 1`
 * → `+ 2`, `rows[n - 1]` → `rows[n - 0]` and `list[list.length - 1]` →
 * `list[list.length - 0]` all alive. Every one of them is an agent being told
 * about a row that is not the row it asked about — the schedule reads fine, the
 * numbering is off by one, and the caller has no way to know.
 *
 * ⚠ `schedule.explain`'s `label` is asserted as a WHOLE STRING because its two
 * halves are computed from the same index: one mutant moves the number, another
 * moves the name, and a third moves both apart. Asserting only the number would
 * leave the name free to come from the next row down.
 *
 * ⚠ `demoSheet()` is the fixture because it is eight rows with DISTINCT names and
 * a chain of FS links — off-by-one is invisible on a one-row sheet, and on a
 * sheet with repeated names it is invisible in the name.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

const reset = () => useSheetStore.getState().setSheet(demoSheet());

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  return r.result as T;
};

test("⚠ the fixture is eight distinctly-named rows — without this every guard below is blind", () => {
  reset();
  const s = useSheetStore.getState().sheet;
  const names = s.rows.map((r) => String(r.cells[s.columns[0].id] ?? ""));
  assert.equal(names.length, 8);
  assert.equal(new Set(names).size, 8, "a repeated name would hide an off-by-one");
  assert.ok(useSheetStore.getState().derived, "the fixture must schedule, or the reads return nothing");
});

test("⚠⚠ `schedule.read` numbers rows from ONE, and the number matches the name beside it", async () => {
  reset();
  const s = useSheetStore.getState().sheet;
  const nameCol = s.columns[0].id;
  const read = ok<{ rows: { number: number; name: string }[] }>(
    await conductor.dispatch("schedule.read", {}),
  );

  assert.equal(read.rows.length, 8);
  assert.equal(read.rows[0].number, 1, "the first row is not row 1");
  assert.equal(read.rows[7].number, 8, "the last of eight rows is not row 8");

  // ⚠ The pairing, not just the sequence. A numbering that is uniformly wrong by
  // one is still a clean 2..9, which the two assertions above catch — but a
  // numbering that has DRIFTED from the names is what an agent acts on.
  read.rows.forEach((row, i) => {
    assert.equal(row.number, i + 1, `row at index ${i} is numbered ${row.number}`);
    assert.equal(row.name, String(s.rows[i].cells[nameCol] ?? ""), `row ${row.number} carries the wrong name`);
  });
});

test("⚠⚠ `schedule.explain` names the DRIVING predecessor by its own number and name", async () => {
  reset();
  const s = useSheetStore.getState().sheet;
  // Row 3 "Blinding" is driven by row 2 "Excavate" through an FS link.
  const blinding = String(s.rows[2].id);

  const e = ok<{ drivenBy: string }>(await conductor.dispatch("schedule.explain", { rowId: blinding }));

  // ⚠⚠ The whole label, literally. `2. Excavate` is the only string that is right:
  // `3. Blinding` is the number and the name both moved, `2. Blinding` is the name
  // taken from the wrong row, and `1. Substructure` is the index search inverted.
  assert.equal(e.drivenBy, "2. Excavate (FS)");
});

test("⚠ and it numbers the OTHER predecessors the same way", async () => {
  // ⚠ `otherPredecessors` runs through the same `label`, so this is the second
  // caller of the rule rather than a second rule. Two links onto one row.
  reset();
  const s = useSheetStore.getState().sheet;
  const predCol = s.columns.find((c) => c.system === "predecessors")!.id;
  const rows = s.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
  // Rebar (index 3) gains a second predecessor: Substructure's child "Excavate"
  // already drives it, so add row 1 "Substructure" alongside.
  rows[3].cells[predCol] = [`${String(s.rows[2].id)}:FS:0`, `${String(s.rows[1].id)}:FS:0`];
  useSheetStore.getState().setSheet({ ...s, rows });

  const e = ok<{ drivenBy: string; otherPredecessors: string[] }>(
    await conductor.dispatch("schedule.explain", { rowId: String(s.rows[3].id) }),
  );

  const labelled = [e.drivenBy, ...e.otherPredecessors];
  assert.equal(labelled.length, 2, "the fixture did not produce two predecessors");
  // Both links are named, each by its own row's number and name.
  assert.ok(
    labelled.some((l) => l.startsWith("3. Blinding")),
    `no label for row 3 Blinding — got ${JSON.stringify(labelled)}`,
  );
  assert.ok(
    labelled.some((l) => l.startsWith("2. Excavate")),
    `no label for row 2 Excavate — got ${JSON.stringify(labelled)}`,
  );
});

test("⚠⚠ `schedule.takeBaseline` returns the baseline it just took, not an empty shell", async () => {
  reset();
  const taken = ok<{ id: string; name: string; rows: number }>(
    await conductor.dispatch("schedule.takeBaseline", { name: "Rev A", takenAt: "2026-03-01T09:00:00.000Z" }),
  );

  assert.equal(taken.name, "Rev A", "the return names no baseline at all");
  assert.ok(taken.id, "the return carries no baseline id, so the caller cannot compare against it");
  assert.ok(taken.rows > 0, "the baseline it reports froze no rows");
});

test("⚠⚠ a second baseline returns the SECOND one — append-only, and the return is the new one", async () => {
  // ⚠ §5.1 makes baselines append-only, so the list only grows. Reading the wrong
  // end of it hands back Rev A forever and every later comparison is against a
  // baseline the caller did not take.
  reset();
  const a = ok<{ id: string; name: string }>(
    await conductor.dispatch("schedule.takeBaseline", { name: "Rev A", takenAt: "2026-03-01T09:00:00.000Z" }),
  );
  const b = ok<{ id: string; name: string }>(
    await conductor.dispatch("schedule.takeBaseline", { name: "Rev B", takenAt: "2026-04-01T09:00:00.000Z" }),
  );

  assert.equal(b.name, "Rev B");
  assert.notEqual(b.id, a.id, "the second take returned the first baseline");
  assert.equal(useSheetStore.getState().sheet.baselines.length, 2, "the first baseline was overwritten");
});
