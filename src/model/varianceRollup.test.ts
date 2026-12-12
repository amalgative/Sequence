/**
 * §5.2 end-to-end: baseline a real programme, slip it, and read the variance the
 * grid would show — including on the summary.
 *
 * ⚠ This exists because the browser could only prove the columns RENDER. A
 * column of zeroes on an unmoved programme is exactly what a column that never
 * updates also looks like, and the two are indistinguishable by eye.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createScheduleSheet } from "./factory";
import { captureBaseline, baselineCellValue } from "./baseline";
import { scheduleSheet } from "../engine/bridge";
import { newId } from "./ids";
import type { Sheet } from "./index";

/**
 * A summary with two sequential children, built the way the sheet stores it.
 *
 * ⚠ Hierarchy is `parentId`, NOT a `depth` number — `depth` is the grid's
 * arranged view, and a fixture using it schedules three flat tasks whose
 * "summary" never rolls up and reads 0 variance forever.
 */
function programme(): { sheet: Sheet; ids: Record<string, string> } {
  const base = createScheduleSheet("Programme");
  const col = (system: string) => base.columns.find((c) => c.system === system)!.id;
  const name = base.columns[0].id;
  const ids = { summary: newId("row"), a: newId("row"), b: newId("row") };

  const sheet: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-01-05" },
    rows: [
      { id: ids.summary, parentId: null, cells: { [name]: "Substructure" } },
      { id: ids.a, parentId: ids.summary, cells: { [name]: "Excavate", [col("duration")]: "5d" } },
      {
        id: ids.b,
        parentId: ids.summary,
        cells: {
          [name]: "Blinding",
          [col("duration")]: "2d",
          // ⚠ An ARRAY of encoded links, not a string. `readLinks` returns []
          // for anything that is not an array, so a string fixture here schedules
          // a programme with no links at all and every variance silently reads 0.
          [col("predecessors")]: [`${ids.a}:FS:0`],
        },
      },
    ] as Sheet["rows"],
  };
  return { sheet, ids };
}

function withDuration(sheet: Sheet, rowId: string, value: string): Sheet {
  const durationCol = sheet.columns.find((c) => c.system === "duration")!.id;
  return {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === rowId ? { ...r, cells: { ...r.cells, [durationCol]: value } } : r,
    ),
  };
}

test("a baselined programme that has not moved reads zero everywhere", () => {
  const { sheet, ids } = programme();
  const before = scheduleSheet(sheet)!;
  const baseline = captureBaseline({
    id: "baseline_1",
    name: "Rev A",
    takenAt: "2026-01-05",
    partial: false,
    rows: Object.fromEntries(
      [...before.tasks].map(([id, t]) => [id, { start: t.start, finish: t.finish, durationDays: 0 }]),
    ),
  });
  for (const id of Object.values(ids)) {
    assert.equal(baselineCellValue("finishVariance", id, before.tasks.get(id), baseline), 0);
  }
});

test("slipping a child moves the child AND rolls up to the summary (§5.2)", () => {
  const { sheet, ids } = programme();
  const before = scheduleSheet(sheet)!;
  const baseline = captureBaseline({
    id: "baseline_1",
    name: "Rev A",
    takenAt: "2026-01-05",
    partial: false,
    rows: Object.fromEntries(
      [...before.tasks].map(([id, t]) => [id, { start: t.start, finish: t.finish, durationDays: 0 }]),
    ),
  });

  // Excavate 5d → 10d. Blinding is FS on it, so the whole chain moves.
  const after = scheduleSheet(withDuration(sheet, ids.a, "10d"))!;

  const finishVar = (id: string) =>
    baselineCellValue("finishVariance", id, after.tasks.get(id), baseline);

  assert.ok(
    typeof finishVar(ids.a) === "number" && (finishVar(ids.a) as number) > 0,
    "the row that was extended is not late",
  );
  assert.ok(
    typeof finishVar(ids.b) === "number" && (finishVar(ids.b) as number) > 0,
    "the successor did not inherit the slip",
  );
  // ⚠ The rollup §5.2 asks for. It is not computed by this module — the ENGINE
  // rolls summary dates up from its children, and the variance follows for free.
  // A summary reading 0 while its children read +7 would mean the summary dates
  // were being read from somewhere stale.
  assert.equal(
    finishVar(ids.summary),
    finishVar(ids.b),
    "the summary does not reflect its latest child",
  );

  // The start of the chain did not move, so start variance stays zero even
  // though finish variance does not. The two columns are not redundant.
  assert.equal(baselineCellValue("startVariance", ids.a, after.tasks.get(ids.a), baseline), 0);
});

test("pulling work in reads negative, not a clamped zero", () => {
  const { sheet, ids } = programme();
  const before = scheduleSheet(sheet)!;
  const baseline = captureBaseline({
    id: "baseline_1",
    name: "Rev A",
    takenAt: "2026-01-05",
    partial: false,
    rows: Object.fromEntries(
      [...before.tasks].map(([id, t]) => [id, { start: t.start, finish: t.finish, durationDays: 0 }]),
    ),
  });
  const after = scheduleSheet(withDuration(sheet, ids.a, "2d"))!;
  const v = baselineCellValue("finishVariance", ids.b, after.tasks.get(ids.b), baseline);
  assert.ok(typeof v === "number" && v < 0, `ahead of plan should be negative, got ${v}`);
});
