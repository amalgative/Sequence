/**
 * "Why is this date?" names each pause that moved a split task's finish (§4.2, §4.9) — in plain
 * words, with the dates either side, in the row's own days. The panel and `schedule.explain` both
 * read `explainPausesFor`, so these sentences are what a person and an agent are told.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { scheduleSheet } from "../bridge";
import { explainPauses, explainPausesFor } from "./explainPauses";

function sheetWith(name: string, cells: Record<string, string>): { sheet: Sheet; rowId: string } {
  const s = demoSheet() as Sheet;
  const nameCol = s.columns[0].id;
  const set: Record<string, string> = {};
  for (const [system, v] of Object.entries(cells)) set[findSystemColumn(s.columns, system as never)!.id] = v;
  const rows = s.rows.map((r) => (r.cells[nameCol] === name ? { ...r, cells: { ...r.cells, ...set } } : r)) as Sheet["rows"];
  return { sheet: { ...s, rows }, rowId: String(rows.find((r) => r.cells[nameCol] === name)!.id) };
}
const why = (name: string, cells: Record<string, string>) => {
  const { sheet, rowId } = sheetWith(name, cells);
  const task = scheduleSheet(sheet)!.tasks.get(rowId)!;
  return { lines: explainPausesFor(sheet, rowId, task), task };
};

test("one pause: where the work stops, how long, where it resumes, and that the finish moved by it — working days", () => {
  const { lines, task } = why("Excavate", { splits: "2d after 2d" });
  assert.equal(task.finish, "2026-01-13", "control: five days of work and a two-day pause");
  assert.deepEqual(lines, ["After 2 days of work (to 2026-01-06) it stops for 2 working days and resumes on 2026-01-09 — that moves the finish 2 working days later."]);
});

test("two pauses: one sentence each, in order, then what they add up to", () => {
  const { lines } = why("Excavate", { splits: "1d after 1d, 2d after 3d" });
  assert.deepEqual(lines, [
    "After 1 day of work (to 2026-01-05) it stops for 1 working day and resumes on 2026-01-07 — that moves the finish 1 working day later.",
    "After 3 days of work (to 2026-01-08) it stops for 2 working days and resumes on 2026-01-13 — that moves the finish 2 working days later.",
    "Together the pauses put the finish 3 working days later than the work alone would.",
  ]);
});

test("an elapsed row's pause is in CALENDAR days, as its Duration is", () => {
  const { lines } = why("Cure", { splits: "1ed after 3ed" });
  assert.deepEqual(lines, ["After 3 days of work (to 2026-01-25) it stops for 1 calendar day and resumes on 2026-01-27 — that moves the finish 1 calendar day later."]);
});

test("a manual row with a TYPED finish: the pause is named, and the finish is said to stay where it was typed", () => {
  const { lines } = why("Excavate", { splits: "1d after 2d", scheduling: "manual", start: "2026-01-05", finish: "2026-01-16" });
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /^After 2 days of work \(to 2026-01-06\) it stops for 1 working day and resumes on 2026-01-08 — the finish is typed, so it stays where it is\.$/);
});

test("a manual row with NO typed finish: its finish is laid from the work, so the pause DOES move it", () => {
  const { lines } = why("Excavate", { splits: "1d after 2d", scheduling: "manual", start: "2026-01-05" });
  assert.deepEqual(lines, ["After 2 days of work (to 2026-01-06) it stops for 1 working day and resumes on 2026-01-08 — that moves the finish 1 working day later."]);
});

test("control: no pause, or a pause past the end of the work (it moved nothing) — nothing is said", () => {
  assert.deepEqual(why("Excavate", {}).lines, []);
  assert.deepEqual(why("Excavate", { splits: "2d after 5d" }).lines, []);
});

/**
 * ⚠ Pinned by the 0.6.5 mutation sweep. The sentence names dates only when BOTH pieces either side of
 * the pause are there; with `&&` → `||` a pause with no piece after it reads `after.start` off nothing
 * and the whole explanation throws instead of saying what it can.
 */
test("a pause with no piece AFTER it is still named, without the dates it cannot give", () => {
  const lines = explainPauses(
    {
      status: "notStarted",
      explanation: { pauses: [{ after: 1, days: 1 }, { after: 3, days: 2 }] } as never,
      segments: [
        { start: "2026-01-05", finish: "2026-01-05" },
        { start: "2026-01-07", finish: "2026-01-08" },
      ] as never,
    },
    { elapsed: false, finishTyped: false },
  );
  assert.equal(lines[0], "After 1 day of work (to 2026-01-05) it stops for 1 working day and resumes on 2026-01-07 — that moves the finish 1 working day later.");
  assert.equal(lines[1], "After 3 days of work it stops for 2 working days — that moves the finish 2 working days later.");
});

test("plain words: no section sign, no document name", () => {
  for (const l of [...why("Excavate", { splits: "1d after 1d, 2d after 3d" }).lines, ...why("Cure", { splits: "1ed after 3ed" }).lines]) {
    assert.ok(!/§|spec\.md|ROADMAP|plan\.md/.test(l), l);
  }
});
