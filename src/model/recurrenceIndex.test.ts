/**
 * Recurring tasks read in ONE pass over the rows (0.6.5 performance pass).
 *
 * Before: the Gantt's occurrence marks walked every row once per recurring task, on every scroll
 * frame (~3.5 ms a frame on a 6,700-row programme with eight series); the calendar export and
 * Duplicate asked `recurringTaskOf` once per row, each a scan of the rows — quadratic, ~130 ms of a
 * 180 ms calendar export, ~480 ms of 570 ms at 11,700 rows.
 *
 * The claims: the one-pass readers answer EXACTLY what the per-series / per-row ones do, on a
 * sheet with every awkward case (an occurrence moved out from under its task, one deleted, a
 * child nobody generated, a task with every occurrence gone); and they read each row a bounded
 * number of times however many series there are — counted through a Proxy, never timed.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { schedule065 } from "../../test/perf/schedule065";
import { occurrenceRowIds, occurrenceRowsBySeries, occurrencesOf, recurringTaskOf, recurringTaskReader } from "./recurrence";
import { occurrenceMarks, occurrenceMarksOf } from "./recurringMarks";
import { scheduleSheet } from "../engine/bridge";
import { toIcs } from "../io/export/ics";
import { planDuplicate } from "./duplicateRows";
import type { Row, Sheet } from "./index";

const F = schedule065({ rows: 800, series: 8, scenarios: 0 });

/** The fixture with every awkward case a recurring task can be in. */
function awkward(): Sheet {
  const s = F.sheet;
  const [a, b, c, d] = F.seriesIds as [string, string, string, string];
  const occ = (id: string) => s.recurrences[id]!.occurrences;
  const movedOut = occ(a)[2]!; // still listed, no longer under its task
  const deleted = occ(a)[3]!; // listed, row gone
  const strayParent = b; // a row indented under a task that nobody generated
  const allGone = new Set(occ(c)); // a task with every occurrence deleted
  const rows: Row[] = s.rows
    .filter((r) => r.id !== deleted && !allGone.has(r.id))
    .map((r) => (r.id === movedOut ? { ...r, parentId: null } : r));
  rows.push({ id: "row_stray0001" as Row["id"], parentId: strayParent as Row["parentId"], order: "zz", cells: {} });
  // And an occurrence listed by TWO tasks, under one of them.
  const shared = occ(d)[0]!;
  return { ...s, rows, recurrences: { ...s.recurrences, [a]: { ...s.recurrences[a]!, occurrences: [...occ(a), shared] } } };
}

test("occurrenceRowsBySeries answers what occurrencesOf answers, series by series, on every awkward case", () => {
  for (const sheet of [F.sheet, awkward()]) {
    const index = occurrenceRowsBySeries(sheet);
    assert.deepEqual([...index.keys()], Object.keys(sheet.recurrences), "one entry per task, in the patterns' order");
    for (const id of Object.keys(sheet.recurrences)) {
      assert.deepEqual(index.get(id)!.map((r) => r.id), occurrencesOf(sheet, id).map((o) => o.rowId), `series ${id}`);
    }
    // occurrenceRowIds is built on it: the union, in the same order as before.
    const before = new Set<string>();
    for (const id of Object.keys(sheet.recurrences)) for (const o of occurrencesOf(sheet, id)) before.add(o.rowId);
    assert.deepEqual([...occurrenceRowIds(sheet)], [...before]);
  }
  assert.equal(occurrenceRowsBySeries(awkward()).get(F.seriesIds[2]!)!.length, 0, "a task with every occurrence gone has an empty list");
});

test("occurrenceMarks draws what occurrenceMarksOf draws for each task", () => {
  for (const sheet of [F.sheet, awkward()]) {
    const result = scheduleSheet(sheet)!;
    const span = (t: { startDay: number; finishDay: number }) => ({ x: t.startDay * 3, width: (t.finishDay - t.startDay + 1) * 3 });
    const all = occurrenceMarks(sheet, result.tasks, span);
    const each = new Map(Object.keys(sheet.recurrences).map((id) => [id, occurrenceMarksOf(sheet, id, result.tasks, span)] as const).filter(([, m]) => m.length > 0));
    assert.deepEqual([...all], [...each]);
    assert.ok(all.size >= 3, "the fixture draws several series");
  }
});

test("recurringTaskReader answers what recurringTaskOf answers, for every row and the odd asks", () => {
  for (const sheet of [F.sheet, awkward()]) {
    const read = recurringTaskReader(sheet);
    const asks: (string | null | undefined)[] = [...sheet.rows.map((r) => r.id as string), null, undefined, "", "row_nobody", ...F.seriesIds];
    for (const id of asks) assert.equal(read(id), recurringTaskOf(sheet, id), `row ${id}`);
  }
  const sheet = awkward();
  const read = recurringTaskReader(sheet);
  const a = F.seriesIds[0]!;
  assert.equal(read(sheet.recurrences[a]!.occurrences[0]!), a, "an occurrence answers its task");
  assert.equal(read(sheet.recurrences[a]!.occurrences[2]!), null, "an occurrence moved out from under its task is nobody's");
  assert.equal(read("row_stray0001"), null, "a child nobody generated is not an occurrence");
});

/** The sheet's rows behind a Proxy that counts element reads. */
function counted(sheet: Sheet): { sheet: Sheet; reads: () => number } {
  let n = 0;
  const rows = new Proxy(sheet.rows, {
    get(t, k, r) {
      if (typeof k === "string" && k.length > 0 && k.charCodeAt(0) >= 48 && k.charCodeAt(0) <= 57) n++;
      return Reflect.get(t, k, r);
    },
  }) as Row[];
  return { sheet: { ...sheet, rows }, reads: () => n };
}

test("⚠⚠ WORK — the occurrence marks read each row a bounded number of times, however many series there are", () => {
  const result = scheduleSheet(F.sheet)!;
  const c = counted(F.sheet);
  occurrenceMarks(c.sheet, result.tasks, (t) => ({ x: t.startDay, width: 1 }));
  const perRow = c.reads() / F.sheet.rows.length;
  // Measured 2026-10-19: 1 read a row in one pass; 8 with a walk per series (eight series here).
  assert.ok(perRow <= 2, `${perRow.toFixed(1)} reads a row for ${F.seriesIds.length} recurring tasks — a walk per series`);
});

test("⚠⚠ WORK — the calendar export asks which series a row is in without scanning the rows per row", () => {
  const result = scheduleSheet(F.sheet)!;
  const c = counted(F.sheet);
  const ics = toIcs({ sheet: c.sheet, result, now: 0, scope: "all" });
  assert.ok(ics.includes("BEGIN:VEVENT"));
  const perRow = c.reads() / F.sheet.rows.length;
  // Measured 2026-10-19: 2 reads a row indexed once; 1,212 a row with `recurringTaskOf` per row.
  assert.ok(perRow <= 10, `${perRow.toFixed(1)} reads a row writing the calendar — a scan of the rows per row`);
});

test("⚠⚠ WORK — Duplicate asks which series each copied row is in without scanning the rows per row", () => {
  // A whole phase (its subtree comes with it) and two recurring tasks with every occurrence.
  const phase = F.sheet.rows.find((r) => r.parentId === null)!.id as string;
  const c = counted(F.sheet);
  let k = 0;
  const plan = planDuplicate(c.sheet, [phase, F.seriesIds[0]!, F.seriesIds[1]!], { row: () => `row_d${++k}`, assignment: () => `asg_d${++k}` })!;
  assert.ok(plan.rows.length > 200, `the copy is large enough to show a scan per row (${plan.rows.length} rows)`);
  const perRow = c.reads() / F.sheet.rows.length;
  // Measured 2026-10-19: 8 reads a row indexed once; 364 a row with `recurringTaskOf` per copied row.
  assert.ok(perRow <= 20, `${perRow.toFixed(1)} reads a row to plan the copy — a scan of the rows per copied row`);
});

test("⚠ the Gantt builds the occurrence marks in a memo, not in the draw that every scroll frame runs", () => {
  const src = readFileSync(fileURLToPath(new URL("../render/gantt/Gantt.tsx", import.meta.url)), "utf8");
  const start = src.indexOf("const draw = useCallback(() => {");
  assert.ok(start > 0, "the Gantt's draw callback");
  const draw = src.slice(start, src.indexOf("useEffect(() => {\n    draw();", start));
  assert.ok(!draw.includes("recurringMarks("), "the draw builds the recurring marks — every scroll frame walks the rows again");
  assert.ok(draw.includes("recurringByTask"), "the draw reads the memo");
  const memo = src.slice(src.indexOf("const recurringByTask = useMemo("), start);
  assert.ok(memo.includes("recurringMarks(ts, sheet, derived.tasks)"), "the memo builds the marks");
  const deps = memo.slice(memo.indexOf("[") + 1, memo.indexOf("]")).split(",").map((d) => d.trim());
  for (const d of ["ts", "derived", "sheet.rows", "sheet.columns", "sheet.recurrences"]) assert.ok(deps.includes(d), `the memo's dependencies [${deps.join(", ")}] are missing ${d}`);
  const drawDeps = draw.slice(draw.lastIndexOf("}, [") + 4, draw.lastIndexOf("]);")).split(",").map((d) => d.trim());
  assert.ok(drawDeps.includes("recurringByTask"), "the draw does not redraw when the marks change");
});
