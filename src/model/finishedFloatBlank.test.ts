/**
 * A FINISHED task's float is BLANK on every surface — owner's ruling 2026-10-02:
 * blank, as the established schedulers show it. It read `0`.
 *
 * The engine gives `null` (`engine/schedule/finishedFloat.test.ts` pins that).
 * These are the READERS, from a sheet's cells to the text a person sees, because
 * `null` has three wrong renderings in this codebase and each is one careless
 * reader away: `String(null)` prints the word "null", `Number(null)` is 0 (so a
 * "less than 5" rule or filter matches every finished row), and a fall-through to
 * the authored cell prints whatever an import left there.
 *
 * ⚠ Every blank is asserted beside a CONTROL row whose float is a real number on
 * the same surface — a blank on a surface that never shows float proves nothing.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRow, createScheduleSheet } from "./factory";
import { findSystemColumn, type Sheet } from "./index";
import { scheduleSheet } from "../engine/bridge";
import { derivedCellText } from "./derived";
import { rowDetailFields } from "./rowDetail";
import { makeValueReader, filterMatches } from "./formatting";
import { arrange } from "./arrange";
import type { Filter } from "./view";
import { toScheduleCsv } from "../io/export/csv";
import { toScheduleXlsx, cellRef } from "../io/export/xlsx";
import { toIcs } from "../io/export/ics";
import { plot } from "../output/plot";
import { createTemplate } from "../output/template";
import type { TextOp } from "../output/draw";
import { changeRegister } from "../conductor/pack";

/**
 * Data date Mon 12 Jan 2026.
 * Excavate: 5d, done Mon 5 – Fri 9.          → float BLANK
 * Blinding: 2d FS Excavate → Mon 12 – Tue 13 → 1d total, 1d free (the control)
 * Pour:     3d, no logic   → Mon 12 – Wed 14 → 0d, the finish.
 * Both float columns are shown, so the exports carry them.
 */
function programme() {
  const base = createScheduleSheet();
  const col = (s: string) => findSystemColumn(base.columns, s as never)!;
  const name = base.columns[0].id;
  const dur = col("duration").id;
  const pred = col("predecessors").id;
  const tf = col("totalFloat");
  const ff = col("freeFloat");
  const ex = createRow({ [name]: "Excavate", [dur]: "5d", [col("actualStart").id]: "2026-01-05", [col("actualFinish").id]: "2026-01-09" });
  const bl = createRow({ [name]: "Blinding", [dur]: "2d", [pred]: [`${ex.id}:FS:0`] });
  const po = createRow({ [name]: "Pour", [dur]: "3d" });
  const sheet: Sheet = {
    ...base,
    columns: base.columns.map((c) => (c.id === tf.id || c.id === ff.id ? { ...c, hidden: false } : c)),
    rows: [ex, bl, po],
    schedule: { ...base.schedule, dataDate: "2026-01-12" },
  };
  const result = scheduleSheet(sheet)!;
  return { sheet, result, ex: ex.id, bl: bl.id, po: po.id, tf: tf.id, ff: ff.id };
}

test("the fixture: Excavate is finished, Blinding has 1d of float", () => {
  const { result, ex, bl } = programme();
  assert.equal(result.tasks.get(ex)!.status, "complete");
  assert.equal(result.tasks.get(ex)!.totalFloat, null);
  assert.equal(result.tasks.get(bl)!.totalFloat, 1);
  assert.equal(result.tasks.get(bl)!.freeFloat, 1);
});

test("grid / row detail: a finished row's Total and Free float cells are blank — not 0, not 'null'", () => {
  // `derivedCellText` is the grid's cell text (`Grid.tsx`'s `derivedValue`, `?? ""`),
  // and `rowDetailFields` is §3.7's panel and both spreadsheet exports.
  const { sheet, result, ex, bl, tf, ff } = programme();
  const tfCol = sheet.columns.find((c) => c.id === tf)!;
  const ffCol = sheet.columns.find((c) => c.id === ff)!;
  assert.equal(derivedCellText(tfCol, result.tasks.get(ex), ex, undefined), null);
  assert.equal(derivedCellText(ffCol, result.tasks.get(ex), ex, undefined), null);
  assert.equal(derivedCellText(tfCol, result.tasks.get(bl), bl, undefined), "1", "CONTROL");
  assert.equal(derivedCellText(ffCol, result.tasks.get(bl), bl, undefined), "1", "CONTROL");

  const field = (rowId: string, colId: string) => {
    const row = sheet.rows.find((r) => r.id === rowId)!;
    return rowDetailFields(sheet.columns, row, result.tasks.get(rowId), undefined).find((f) => f.columnId === colId)!;
  };
  assert.equal(field(ex, tf).text, "");
  assert.equal(field(ex, ff).text, "");
  assert.equal(field(bl, tf).text, "1", "CONTROL");
});

test("CSV: a finished row's float cells export empty", () => {
  const { sheet, result } = programme();
  const lines = toScheduleCsv({ sheet, result }).split("\r\n").filter(Boolean);
  const cells = (line: string) => line.split(",");
  const head = cells(lines[0]);
  const tfAt = head.indexOf('"Total float"');
  const ffAt = head.indexOf('"Free float"');
  assert.ok(tfAt > 0 && ffAt > 0, `the float columns are not in the CSV: ${lines[0]}`);
  const rowOf = (name: string) => cells(lines.find((l) => l.includes(`"${name}"`))!);
  assert.equal(rowOf("Excavate")[tfAt], '""', "a finished row's total float must be blank");
  assert.equal(rowOf("Excavate")[ffAt], '""', "a finished row's free float must be blank");
  assert.equal(rowOf("Blinding")[tfAt], '"1"', "CONTROL");
  assert.equal(rowOf("Blinding")[ffAt], '"1"', "CONTROL");
});

test("XLSX: a finished row has no float cell at all; the control row has its number", () => {
  const { sheet, result } = programme();
  const book = new TextDecoder().decode(toScheduleXlsx({ sheet, result, now: 1 }));
  const header = book.match(/<row r="1">.*?<\/row>/)![0];
  const headCells = [...header.matchAll(/<c r="([A-Z]+)1"[^>]*><is><t>([^<]*)<\/t>/g)];
  const letter = (title: string) => headCells.find((m) => m[2] === title)?.[1];
  const tfL = letter("Total float");
  const ffL = letter("Free float");
  assert.ok(tfL && ffL, "the float columns are not in the workbook");
  const rowXml = (name: string) => book.match(new RegExp(`<row r="(\\d+)"[^>]*>(?:(?!</row>).)*>${name}<(?:(?!</row>).)*</row>`))!;
  const cell = (name: string, l: string) => {
    const m = rowXml(name);
    const at = cellRef(l.charCodeAt(0) - 65, Number(m[1]));
    return m[0].match(new RegExp(`<c r="${at}"[^>]*>(?:(?!</c>).)*</c>`))?.[0] ?? null;
  };
  assert.equal(cell("Excavate", tfL), null, "a finished row's total float must be blank");
  assert.equal(cell("Excavate", ffL), null, "a finished row's free float must be blank");
  assert.match(cell("Blinding", tfL) ?? "", /<t>1<\/t>/, "CONTROL");
});

test("print / PDF: a finished row's float prints blank, even over a value an import left in the cell", () => {
  const { sheet, result, ex, bl, tf } = programme();
  // ⚠ "987" authored into both rows' Total float cells: an imported programme can
  // carry one. The engine wins on the live row; on the finished row the page must
  // show nothing, as the grid does — not fall through to the stale number.
  const seeded: Sheet = {
    ...sheet,
    rows: sheet.rows.map((r) => (r.id === ex || r.id === bl ? { ...r, cells: { ...r.cells, [tf]: 987 } } : r)),
  };
  const t = createTemplate("Float");
  t.columnIds = ["__name", tf];
  const out = plot({ template: t, sheet: seeded, result, dataDate: "2026-01-12" });
  const text = out.pages.flatMap((p) => p.ops.filter((o): o is TextOp => o.op === "text").map((o) => o.text));
  assert.ok(text.includes("Total float"), "CONTROL — the column is printed at all");
  assert.ok(text.includes("Blinding") && text.includes("Excavate"), "CONTROL — both rows are printed");
  assert.ok(!text.includes("987"), "the finished row printed the stale authored float");
  assert.ok(!text.some((s) => /null/.test(s)), "the word 'null' reached the page");
});

test("conditional formatting: 'Total float less than 5' does not match a finished row; 'is empty' does", () => {
  const { sheet, result, ex, bl, tf, ff } = programme();
  const read = makeValueReader(sheet.columns, sheet.rows, result);
  const when = (columnId: string, op: string, value?: unknown): Filter =>
    ({ combinator: "and", conditions: [{ columnId, op, value }] }) as Filter;
  assert.equal(filterMatches(when(tf, "lessThan", 5), bl, read), true, "CONTROL — 1d is less than 5");
  assert.equal(filterMatches(when(tf, "lessThan", 5), ex, read), false, "a finished row has no float to be less than 5");
  assert.equal(filterMatches(when(ff, "lessThan", 5), ex, read), false);
  assert.equal(filterMatches(when(tf, "between", [-10, 10]), ex, read), false);
  assert.equal(filterMatches(when(tf, "isEmpty"), ex, read), true, "a finished row's float IS blank");
  assert.equal(filterMatches(when(tf, "isEmpty"), bl, read), false, "CONTROL");
});

test("grid filter: 'Total float less than 5' leaves a finished row out; sorting puts it last", () => {
  const { sheet, result, ex, bl, po, tf } = programme();
  const read = makeValueReader(sheet.columns, sheet.rows, result);
  const filter = { combinator: "and", conditions: [{ columnId: tf, op: "lessThan", value: 5 }] } as Filter;
  const shown = arrange(sheet, { read, filter }).map((a) => a.row.id);
  assert.deepEqual(shown.sort(), [bl, po].sort(), "the finished row was matched as if its float were 0");
  const sorted = arrange(sheet, { read, sort: [{ columnId: tf, dir: "asc" }] as never }).map((a) => a.row.id);
  assert.deepEqual(sorted, [po, bl, ex], "a blank float sorts after every number, as any blank does");
});

test("calendar (.ics): a finished task's event carries no float clause", () => {
  const { sheet, result } = programme();
  const ics = toIcs({ sheet, result, now: 1755600000000, scope: "all" }).replace(/\r\n /g, "");
  const event = (name: string) => ics.split("BEGIN:VEVENT").find((e) => e.includes(`SUMMARY:${name}`))!;
  assert.match(event("Blinding"), /total float 1d/, "CONTROL");
  assert.doesNotMatch(event("Excavate"), /float/, "a finished task has no float to state");
});

test("pack change register: a row that finished reads blank float, not '0d float'", () => {
  const before = [{ id: "r", name: "Excavate", start: "2026-01-05", finish: "2026-01-09", critical: true, totalFloat: 0 }];
  const after = [{ ...before[0], critical: false, totalFloat: null }];
  const entry = changeRegister(before, after).find((e) => e.change === "No longer critical")!;
  assert.equal(entry.was, "0d float", "CONTROL");
  assert.equal(entry.now, "");
});
