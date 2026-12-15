/**
 * A split bar on the Gantt — `./splitBar.ts` (§4.2, 2026-10-07): its pieces and gaps in
 * pixels, what the pointer is on, what dragging a later piece writes, and the bar menu's split
 * items (`./barMenu.ts`). Plus the source pins that `Gantt.tsx` really draws and drags through it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { demoSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { scheduleSheet } from "../../engine/bridge";
import { rowNameOf } from "../scheduleMove";
import { buildTimescale } from "./timescale";
import { gapRects, pieceRects, planSplitDrag, splitHitAt } from "./splitBar";
import { barMenuEntries, MILESTONE_SPLIT_REFUSAL, SUMMARY_SPLIT_REFUSAL } from "./barMenu";

function demo(splits: Record<string, string> = {}) {
  const base = demoSheet() as Sheet;
  const name = base.columns[0].id;
  const col = findSystemColumn(base.columns, "splits")!.id;
  const sheet: Sheet = {
    ...base,
    rows: base.rows.map((r) => (splits[String(r.cells[name])] ? { ...r, cells: { ...r.cells, [col]: splits[String(r.cells[name])] } } : r)) as Sheet["rows"],
  };
  const id = (n: string) => sheet.rows.find((r) => r.cells[name] === n)!.id as string;
  return { sheet, id, result: scheduleSheet(sheet)!, nameOf: rowNameOf(sheet) };
}
// 10 px a day from Mon 2026-01-05, so x = 10 × (days since then).
const ts = buildTimescale("2026-01-05", "2026-03-01", 10);

test("a split task's pieces and the gap between them, in pixels; an unsplit task has none", () => {
  const { id, result } = demo({ Excavate: "2d after 2d" });
  // Excavate: Mon–Tue worked, Wed–Thu paused, Fri + Mon–Tue worked.
  const pieces = pieceRects(ts, result.tasks.get(id("Excavate"))!)!;
  assert.deepEqual(pieces, [{ x: 0, width: 20 }, { x: 40, width: 50, splitIndex: 0 }]);
  assert.deepEqual(gapRects(pieces), [{ x: 20, width: 20, splitIndex: 0 }]);
  assert.equal(pieceRects(ts, result.tasks.get(id("Blinding"))!), null, "control: an unsplit bar is drawn whole");
  const one = result.tasks.get(id("Excavate"))!.segments!.slice(0, 1);
  assert.equal(pieceRects(ts, { segments: one }), null, "a single piece is a whole bar, not a split one");
});

test("what the pointer is on: the first piece, a later piece (with its pause), or the gap", () => {
  const { id, result } = demo({ Excavate: "2d after 2d" });
  const pieces = pieceRects(ts, result.tasks.get(id("Excavate"))!);
  assert.deepEqual(splitHitAt(pieces, 5), { kind: "piece", index: 0 });
  assert.deepEqual(splitHitAt(pieces, 30), { kind: "gap", splitIndex: 0 });
  assert.deepEqual(splitHitAt(pieces, 60), { kind: "piece", index: 1, splitIndex: 0 });
  assert.equal(splitHitAt(pieces, 200), null);
  assert.equal(splitHitAt(null, 5), null, "an unsplit bar is never a split hit");
  // Pinned by the 0.6.5 mutation sweep: a piece's own EDGES are the piece, both ends.
  assert.deepEqual(splitHitAt(pieces, 20), { kind: "piece", index: 0 }, "the first piece's right edge");
  assert.deepEqual(splitHitAt(pieces, 40), { kind: "piece", index: 1, splitIndex: 0 }, "the later piece's left edge");
});

test("a drag that crosses NO working day changes nothing — not a refusal (0.6.5 mutation sweep)", () => {
  // "3d after 2d": the later piece starts Mon 01-12; one column left is Sunday — no working day crossed.
  const { sheet, id, result, nameOf } = demo({ Excavate: "3d after 2d" });
  assert.equal(planSplitDrag({ sheet, result, rowId: id("Excavate"), splitIndex: 0, dxDays: -1, nameOf }), null);
});

test("dragging the later piece 2 days LATER lengthens the pause by 2 working days — one write, Strip follows", () => {
  const { sheet, id, result, nameOf } = demo({ Excavate: "1d after 2d" });
  // Pieces: Mon–Tue, (Wed), Thu–Fri–Mon. Its start is Thu 01-08; two columns later is Sat — Thu, Fri crossed.
  const plan = planSplitDrag({ sheet, result, rowId: id("Excavate"), splitIndex: 0, dxDays: 2.2, nameOf })!;
  assert.deepEqual(plan.writes, [{ rowId: id("Excavate"), columnId: findSystemColumn(sheet.columns, "splits")!.id, value: "3d after 2d" }]);
  assert.equal(plan.tone, "info");
  assert.equal(plan.text, "Excavate: the pause after 2 days of work is now 3 days.");
  assert.equal(planSplitDrag({ sheet, result, rowId: id("Excavate"), splitIndex: 0, dxDays: 0.4, nameOf }), null, "under half a day: nothing");
});

test("dragging it EARLIER shortens the pause, and never below a day — said, not silently clamped", () => {
  const { sheet, id, result, nameOf } = demo({ Excavate: "3d after 2d" });
  const shorter = planSplitDrag({ sheet, result, rowId: id("Excavate"), splitIndex: 0, dxDays: -3, nameOf })!; // Mon → Fri: one working day (Fri)
  assert.equal(shorter.writes[0]!.value, "2d after 2d");
  const floor = planSplitDrag({ sheet, result, rowId: id("Excavate"), splitIndex: 0, dxDays: -9, nameOf })!;
  assert.equal(floor.writes[0]!.value, "1d after 2d", "as short as a pause can be");
  const { sheet: s1, id: id1, result: r1, nameOf: n1 } = demo({ Excavate: "1d after 2d" });
  const refused = planSplitDrag({ sheet: s1, result: r1, rowId: id1("Excavate"), splitIndex: 0, dxDays: -2, nameOf: n1 })!;
  assert.deepEqual(refused.writes, []);
  assert.equal(refused.tone, "refusal");
  assert.match(refused.text, /at least one day — use Remove split/);
});

test("the bar menu: Split task here on a piece (the day clicked), Remove split on a gap, refusals with reasons", () => {
  const { sheet, id, result, nameOf } = demo({ Excavate: "2d after 2d" });
  const entries = (rowId: string, splitAt?: { date: string; gap?: number }) => barMenuEntries({ sheet, result, rowId, identity: "Dana", nameOf, splitAt });
  const on = entries(id("Blinding"), { date: "2026-01-13" });
  const here = on.find((e) => e.id === "splitHere")!;
  assert.deepEqual([here.label, here.action, here.params, here.disabled], ["Split task here", "row.split", { row: id("Blinding"), at: "2026-01-13" }, undefined]);
  assert.ok(!on.some((e) => e.id === "unsplitAll"), "an unsplit bar has nothing to remove");
  const gap = entries(id("Excavate"), { date: "2026-01-07", gap: 0 });
  assert.deepEqual(gap.filter((e) => /split/i.test(e.label)).map((e) => [e.label, e.params]), [["Remove split", { row: id("Excavate"), index: 0 }]]);
  const piece = entries(id("Excavate"), { date: "2026-01-12" });
  assert.deepEqual(piece.filter((e) => /split/i.test(e.label)).map((e) => e.label), ["Split task here", "Remove all splits"]);
  assert.equal(entries(id("Substructure"), { date: "2026-01-07" }).find((e) => e.id === "splitHere")!.title, SUMMARY_SPLIT_REFUSAL);
  assert.equal(entries(id("Substructure complete"), { date: "2026-02-03" }).find((e) => e.id === "splitHere")!.title, MILESTONE_SPLIT_REFUSAL);
  assert.ok(!entries(id("Blinding")).some((e) => /split/i.test(e.label)), "no point on the timeline, no split items");
  // Pinned by the 0.6.5 mutation sweep: a sheet with the Splits column but scheduling OFF cannot split.
  const off = barMenuEntries({ sheet: { ...sheet, scheduleEnabled: false }, result, rowId: id("Blinding"), identity: "Dana", nameOf, splitAt: { date: "2026-01-13" } });
  assert.equal(off.find((e) => e.id === "splitHere")!.disabled, true);
});

test("Gantt.tsx draws split bars and drags their later pieces through splitBar.ts, and the menu learns where it was opened", () => {
  const src = readFileSync(fileURLToPath(new URL("./Gantt.tsx", import.meta.url)), "utf8");
  assert.match(src, /const pieces = r\.role === "task" \? pieceRects\(ts, ghost \?\? r\) : null;/, "pieces from the ghost mid-drag");
  assert.match(src, /for \(const g of gapRects\(pieces\)\)/, "the joining line through each gap");
  assert.match(src, /plan = planSplitDrag\(\{/, "a later piece's drag plans through splitBar.ts");
  assert.match(src, /setMenu\(\{ x: e\.clientX, y: e\.clientY, rowId: hit\.rowId, splitAt \}\)/);
  assert.match(src, /case "splitHere":\s*case "unsplit":\s*case "unsplitAll":\s*\/\/[^\n]*\n\s*void announce\(entry\.action, entry\.params,/);
  // ⚠ Dash is reserved on this canvas (§6.2): the split block sets a SOLID line before the joints.
  const block = src.slice(src.indexOf("if (pieces) {\n          c.restore();"), src.indexOf("for (const g of gapRects(pieces))"));
  assert.match(block, /c\.setLineDash\(\[\]\)/);
});
