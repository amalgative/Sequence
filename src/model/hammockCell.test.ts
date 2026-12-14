import { test } from "node:test";
import assert from "node:assert/strict";
import {
  encodeHammock,
  formatHammockCell,
  formatHammockRaw,
  isHammockRow,
  parseHammockCell,
  readHammock,
  snapshotBrokenHammocks,
  type HammockSpec,
} from "./hammockCell";
import { createRow, createScheduleSheet } from "./factory";
import { findSystemColumn, type Sheet } from "./index";
import { applyDuplicate, planDuplicate } from "./duplicateRows";
import { scheduleSheet } from "../engine/bridge";
import { rowDetailFields } from "./rowDetail";

const col = (s: Sheet, k: string) => findSystemColumn(s.columns, k as never)!.id;

test("encodeHammock / readHammock round-trip with and without fallback", () => {
  const live: HammockSpec = {
    start: { rowId: "row_a", end: "start" },
    finish: { rowId: "row_b", end: "finish" },
  };
  assert.deepEqual(readHammock(encodeHammock(live)), { hammock: live });

  const broken: HammockSpec = {
    start: { rowId: "row_a", end: "finish" },
    finish: { rowId: "row_b", end: "start" },
    fallback: { from: "2026-01-05", to: "2026-01-16" },
  };
  assert.deepEqual(readHammock(encodeHammock(broken)), { hammock: broken });
  assert.deepEqual(readHammock(""), { hammock: null });
  assert.deepEqual(readHammock(null), { hammock: null });
  assert.ok("error" in readHammock("not valid hammock"));
  assert.ok("error" in readHammock("row_a:start..row_b:finish|last:bad-date..2026-01-10"));
});

test("parseHammockCell and formatHammockCell preserve identity across reorders", () => {
  const rowIds = ["row_1", "row_2", "row_3", "row_4"];
  const parsed = parseHammockCell("2S..4F", rowIds, "row_1");
  assert.ok("hammock" in parsed && parsed.hammock);
  assert.deepEqual(parsed.hammock, {
    start: { rowId: "row_2", end: "start" },
    finish: { rowId: "row_4", end: "finish" },
  });
  assert.equal(formatHammockCell(parsed.hammock, rowIds), "2S..4F");

  // Reordering rows updates displayed numbers without changing stored identity
  const reordered = ["row_4", "row_1", "row_2", "row_3"];
  assert.equal(formatHammockCell(parsed.hammock, reordered), "3S..1F");

  // Deleting an endpoint displays ? and "(broken)"
  assert.equal(formatHammockCell(parsed.hammock, ["row_1", "row_2"]), "2S..?F (broken)");

  // Bare numbers default to start..finish, and text variants parse cleanly
  const bare = parseHammockCell("2 to 4", rowIds, "row_1");
  assert.ok("hammock" in bare && bare.hammock);
  assert.equal(bare.hammock!.start.end, "start");
  assert.equal(bare.hammock!.finish.end, "finish");

  // Empty clears, self-reference and missing rows refuse with errors
  assert.deepEqual(parseHammockCell("  ", rowIds, "row_1"), { hammock: null });
  assert.ok("error" in parseHammockCell("1S..4F", rowIds, "row_1"));
  assert.ok("error" in parseHammockCell("99S..4F", rowIds, "row_1"));
  assert.ok("error" in parseHammockCell("nonsense", rowIds, "row_1"));
});

test("isHammockRow respects emergent summary precedence (§1.3)", () => {
  const base = createScheduleSheet("Test");
  const hamCol = col(base, "hammock");
  const r1 = createRow({ [base.columns[0].id]: "A" });
  const r2 = createRow({ [base.columns[0].id]: "B" });
  const h = createRow({
    [base.columns[0].id]: "Hammock",
    [hamCol]: encodeHammock({ start: { rowId: r1.id, end: "start" }, finish: { rowId: r2.id, end: "finish" } }),
  });
  const sheet: Sheet = { ...base, rows: [r1, r2, h] };
  assert.equal(isHammockRow(sheet, h.id), true);

  // Indenting a child under h turns h into a summary, overriding hammock role
  const child = createRow({ [base.columns[0].id]: "Child" }, h.id);
  const withChild: Sheet = { ...sheet, rows: [r1, r2, h, child] };
  assert.equal(isHammockRow(withChild, h.id), false);
});

test("snapshotBrokenHammocks writes fallback span on surviving hammocks and preserves raw text in rowDetailFields", () => {
  const base = createScheduleSheet("Test");
  const nameCol = base.columns[0].id;
  const durCol = col(base, "duration");
  const hamCol = col(base, "hammock");
  const a = createRow({ [nameCol]: "Excavate", [durCol]: "5d" });
  const b = createRow({ [nameCol]: "Pour", [durCol]: "5d" });
  const h = createRow({
    [nameCol]: "Supervision",
    [durCol]: "1d",
    [hamCol]: encodeHammock({ start: { rowId: a.id, end: "start" }, finish: { rowId: b.id, end: "finish" } }),
  });
  const sheet: Sheet = { ...base, rows: [a, b, h] };
  const result = scheduleSheet(sheet)!;

  const snapshotted = snapshotBrokenHammocks(sheet, result, new Set([b.id]));
  const updatedH = snapshotted.find((r) => r.id === h.id)!;
  const read = readHammock(updatedH.cells[hamCol]);
  assert.ok("hammock" in read && read.hammock?.fallback);
  assert.deepEqual(read.hammock!.fallback, {
    from: result.tasks.get(h.id)!.start,
    to: result.tasks.get(h.id)!.finish,
  });

  // Row detail renders human display string for hammock column
  const rowIds = [a.id, b.id, h.id];
  const fields = rowDetailFields(sheet.columns, h, result.tasks.get(h.id), undefined, null, rowIds);
  assert.equal(fields.find((f) => f.columnId === hamCol)?.text, "1S..2F");
  assert.equal(formatHammockRaw(updatedH.cells[hamCol], [a.id, h.id]), "1S..?F (broken)");
});

test("planDuplicate remaps internal hammock endpoints and keeps outside ones", () => {
  const base = createScheduleSheet("Dup");
  const nameCol = base.columns[0].id;
  const durCol = col(base, "duration");
  const hamCol = col(base, "hammock");
  const ext = createRow({ [nameCol]: "External", [durCol]: "3d" });
  const inner = createRow({ [nameCol]: "Internal", [durCol]: "4d" });
  const h = createRow({
    [nameCol]: "LOE",
    [hamCol]: encodeHammock({ start: { rowId: ext.id, end: "start" }, finish: { rowId: inner.id, end: "finish" } }),
  });
  const sheet: Sheet = { ...base, rows: [ext, inner, h] };
  let n = 0;
  let a = 0;
  const plan = planDuplicate(sheet, [inner.id, h.id], {
    row: () => `row_copy${++n}`,
    assignment: () => `asn_copy${++a}`,
  })!;
  const after = applyDuplicate(sheet, plan);
  const copiedH = after.rows.find((r) => r.id === plan.copyOf.get(h.id))!;
  const read = readHammock(copiedH.cells[hamCol]);
  assert.ok("hammock" in read && read.hammock);
  assert.equal(read.hammock!.start.rowId, ext.id, "outside endpoint remains bound to original");
  assert.equal(read.hammock!.finish.rowId, plan.copyOf.get(inner.id), "copied endpoint remaps to copy");
});
