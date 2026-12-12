/**
 * §5.5's look-ahead, at the ACTION and PACK boundaries: the constraint flags
 * reach every export, and the XLSX export is a workbook a spreadsheet reader
 * opens with the flags in their own column.
 *
 * ⚠⚠ **Read back through the app's own XLSX IMPORTER** (`xlsxGrid`), not by
 * matching strings in the zipped XML. A string search would pass on a package
 * no reader can open; the importer has to find the worksheet through the
 * workbook's relationships, exactly as a desktop spreadsheet does.
 *
 * ⚠ The demo programme is a chain — Excavate → Blinding → Rebar and formwork →
 * Pour slab → Cure → … — with nothing progressed, so every row after Excavate is
 * waiting on the one before it, and Excavate on nothing. That makes the flags
 * exact rather than statistical.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { conductor } from "./actions";
import { producePack, type PackDeps } from "./pack";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { demoSheet } from "../model/factory";
import { newId } from "../model/ids";
import { ResourceSchema, type Resource } from "../model/resource";
import { AssignmentSchema } from "../model/assignment";
import { PackSchema } from "../model/pack";
import { scheduleSheet } from "../engine/bridge";
import { xlsxGrid } from "../io/import/xlsx";
import { readZip, partText } from "../io/import/zipRead";
import { cellRef } from "../io/export/xlsx";
import { lookaheadXlsxHeader } from "../io/export/lookaheadXlsx";
import type { FidelityReport } from "../io/fidelity";
import type { Sheet } from "../model";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;

type Exported = {
  error?: string;
  filename: string;
  artifact: string;
  mime: string;
  base64: string;
  rows: number;
  summary: string;
  fidelity: FidelityReport;
};

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.ok ? "" : r.error)}`);
  return r.result as T;
};

const nameCol = (s: Sheet) => s.columns[0].id;
const rowId = (s: Sheet, name: string) => String(s.rows.find((r) => r.cells[nameCol(s)] === name)!.id);

/**
 * ⚠ `patch` is a function of THE demo sheet it patches: two `demoSheet()` calls
 * mint different column ids, so rows from one are blank under the other.
 */
function reset(patch: (s: Sheet) => Partial<Sheet> = () => ({}), pool: Resource[] = []) {
  useResourcePoolStore.setState({ pool });
  const demo = demoSheet();
  useSheetStore.getState().setSheet({ ...demo, ...patch(demo) });
}

const rebarSteel = () =>
  ResourceSchema.parse({ id: newId("resource"), kind: "material", name: "Rebar", leadTimeDays: 30 });
const assignedTo = (s: Sheet, task: string, r: Resource) => ({
  [rowId(s, task)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: r.id })],
});

async function workbook(params: Record<string, unknown> = {}) {
  const out = ok<Exported>(await conductor.dispatch("schedule.exportLookAheadXlsx", params));
  assert.equal(out.error, undefined, `the export refused: ${out.error}`);
  const bytes = Uint8Array.from(atob(out.base64), (c) => c.charCodeAt(0));
  const { grid } = await xlsxGrid(bytes, { parser });
  return { out, grid };
}

/** The data rows as `{ header: cell }`, keyed by task name. */
function byTask(grid: string[][]) {
  const head = grid[1];
  const out = new Map<string, Record<string, string>>();
  for (const cells of grid.slice(2)) {
    const rec: Record<string, string> = {};
    head.forEach((h, i) => (rec[h] = cells[i] ?? ""));
    out.set(rec.Task, rec);
  }
  return out;
}

// ── the workbook ─────────────────────────────────────────────────────────────

test("⚠⚠ the export is a workbook that READS BACK, with the Constraints column", async () => {
  reset();
  const { out, grid } = await workbook();
  assert.equal(out.artifact, "xlsx", "the Save renderer only saves what it recognises");
  assert.equal(out.mime, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.match(out.filename, /look-ahead 2026-01-05\.xlsx$/);
  assert.deepEqual(grid[1], lookaheadXlsxHeader(null), "the header row is not the one the writer declares");
  assert.equal(grid[1].at(-1), "Constraints");
  assert.equal(grid.length - 2, out.rows, "the rows in the file are not the rows the action reported");
});

test("⚠⚠ each row's constraints are ITS OWN — the next task waits on the one before", async () => {
  reset();
  const rows = byTask((await workbook()).grid);
  assert.equal(rows.get("Excavate")?.Constraints, "", "Excavate has no predecessor and was flagged anyway");
  assert.equal(rows.get("Blinding")?.Constraints, "Waiting on Excavate to finish");
  assert.equal(rows.get("Rebar and formwork")?.Constraints, "Waiting on Blinding to finish");
  // ⚠ Distinct sentences on distinct rows: a writer that put one row's flags on
  // every line would pass a test that only looked for the sentence somewhere.
  const all = [...rows.values()].map((r) => r.Constraints).filter(Boolean);
  assert.equal(new Set(all).size, all.length, `the same constraint is on more than one row: ${all.join(" | ")}`);
});

test("⚠ 'Holding up' is by NAME, and float and % complete are real NUMBER cells", async () => {
  reset();
  const { out, grid } = await workbook();
  const rows = byTask(grid);
  assert.equal(rows.get("Excavate")?.["Holding up"], "Blinding", "a row id reached the workbook instead of a name");
  // ⚠ The grid reads a number and a text "0" alike, so the TYPE is read from the
  // worksheet part itself: a number cell has a bare <v>, a text cell is inlineStr.
  const zip = await readZip(Uint8Array.from(atob(out.base64), (c) => c.charCodeAt(0)));
  const xml = partText(zip, "xl/worksheets/sheet1.xml")!;
  const head = lookaheadXlsxHeader(null);
  for (const col of ["Float (days)", "% complete"]) {
    const ref = cellRef(head.indexOf(col), 3);
    assert.match(xml, new RegExp(`<c r="${ref}"><v>-?\\d+</v></c>`), `${col} is not a number cell`);
  }
  assert.match(xml, new RegExp(`<c r="${cellRef(head.indexOf("Task"), 3)}" t="inlineStr">`), "the control: Task is text");
});

test("⚠⚠ the first row states the window AND the data date it rolled from", async () => {
  reset();
  const fallback = (await workbook()).grid[0][0];
  assert.match(fallback, /2026-01-05 to 2026-01-25, from the data date 2026-01-05 \(the project start, as no data date is set\)/);
  reset((s) => ({ schedule: { ...s.schedule, dataDate: "2026-01-12" } }));
  const set = (await workbook()).grid[0][0];
  assert.match(set, /from the data date 2026-01-12 ·/, "a SET data date must not be called the project start");
  assert.ok(!set.includes("no data date is set"));
});

test("⚠ grouped, the group column leads, under the grouped column's own name", async () => {
  reset();
  const sheet = useSheetStore.getState().sheet;
  const budget = sheet.columns.find((c) => c.name === "Budget")!;
  const { grid } = await workbook({ groupBy: budget.id });
  assert.deepEqual(grid[1], lookaheadXlsxHeader("Budget"));
  assert.equal(grid[1][0], "Budget");
});

test("⚠⚠ resourcing ON: lead time and nobody-assigned reach the workbook through the pool", async () => {
  const steel = rebarSteel();
  reset((s) => ({ resourcingEnabled: true, assignments: assignedTo(s, "Rebar and formwork", steel) }), [steel]);
  const rows = byTask((await workbook()).grid);
  const start = rows.get("Rebar and formwork")!.Start;
  assert.equal(start, "2026-01-14", "the demo chain moved; recompute the order date below");
  assert.equal(
    rows.get("Rebar and formwork")!.Constraints,
    "Waiting on Blinding to finish; Rebar: 30-day lead time, should have been ordered by 2025-12-15",
  );
  assert.equal(rows.get("Blinding")!.Constraints, "Waiting on Excavate to finish; Nobody assigned");
  assert.equal(rows.get("Rebar and formwork")!.Crew, "Rebar 100%");
});

test("⚠ resourcing OFF: the same assignment raises no resource flag at all", async () => {
  const steel = rebarSteel();
  reset((s) => ({ resourcingEnabled: false, assignments: assignedTo(s, "Rebar and formwork", steel) }), [steel]);
  const rows = byTask((await workbook()).grid);
  assert.equal(rows.get("Rebar and formwork")!.Constraints, "Waiting on Blinding to finish");
  assert.equal(rows.get("Blinding")!.Constraints, "Waiting on Excavate to finish");
});

test("§17.3 — the workbook's report says what the flags do NOT cover", async () => {
  reset();
  const { out } = await workbook();
  assert.equal(out.fidelity.direction, "export");
  const flags = out.fidelity.entries.find((e) => e.what === "Constraint flags");
  assert.ok(flags && flags.level === "approximated", "the report does not say the flags are partial");
  assert.match(flags.detail ?? "", /RFIs, submittals, permits/);
  assert.match(out.summary, /rows to XLSX/);
});

// ── the agent's read ─────────────────────────────────────────────────────────

test("⚠ schedule.lookAhead carries each row's constraints — always present, empty when clear", async () => {
  reset();
  type R = { groups: { rows: { name: string; constraints: { kind: string; text: string }[] }[] }[] };
  const rows = ok<R>(await conductor.dispatch("schedule.lookAhead", {})).groups.flatMap((g) => g.rows);
  const of = (n: string) => rows.find((r) => r.name === n)!.constraints;
  assert.deepEqual(of("Excavate"), []);
  assert.deepEqual(of("Blinding"), [{ kind: "predecessor", text: "Waiting on Excavate to finish" }]);
});

// ── the printed pack ─────────────────────────────────────────────────────────

test("⚠⚠ a pack's look-ahead part prints the flags, the pool's included", async () => {
  const steel = ResourceSchema.parse({ id: newId("resource"), kind: "material", name: "Rebar", leadTimeDays: 30 });
  const sheet = demoSheet();
  sheet.schedule = { ...sheet.schedule, dataDate: "2026-01-05" };
  sheet.resourcingEnabled = true;
  sheet.assignments = { [rowId(sheet, "Rebar and formwork")]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: steel.id })] };
  const derived = scheduleSheet(sheet)!;
  const pack = PackSchema.parse({ id: "pck_la", name: "LA", size: "A3 landscape", parts: [{ id: "ppt_la", kind: "lookahead", weeks: 3 }] });
  const plotPages: PackDeps["plotPages"] = async () => [];
  const text = async (pool: Resource[] | undefined) => {
    const produced = await producePack(pack, "LA #1", { sheet, derived, plotPages, family: "Liberation Sans", pool });
    const section = produced.assembled.sections.find((s) => s.title === "3-week look-ahead");
    assert.ok(section, "the pack has no look-ahead section");
    return produced.assembled.pages
      .slice(section.firstPage - 1, section.firstPage - 1 + section.pageCount)
      .flatMap((p) => p.ops)
      .map((o) => (o.op === "text" ? o.text : ""))
      .join(" ")
      .replace(/\s+/g, " ");
  };
  const printed = await text([steel]);
  assert.match(printed, /Constraints/, "the table has no Constraints column");
  assert.match(printed, /Waiting on Excavate to finish/);
  assert.match(printed, /Nobody assigned/, "the pool did not reach the pack's look-ahead");
  // ⚠ The control: with no pool the Rebar row is still ASSIGNED (an unknown
  // resource counts), so the lead-time flag goes and nothing else changes.
  const without = await text(undefined);
  assert.ok(!/30-day lead time/.test(without), "a lead time was printed with no pool to read it from");
  assert.ok(printed.includes("Rebar: 30-day lead time, should have been ordered by 2025-12-15"), `the lead-time flag was cut or lost: ${printed}`);
});

// ── the counts and the extent (sweep 2026-10-02) ─────────────────────────────

/**
 * ⚠⚠ The title's "N with constraints" and the report's "Rows with constraint flags" are
 * COUNTS OF FLAGGED ROWS, not of rows. The demo chain flags every row but Excavate, so a
 * `flags.length >= 0` that counted every row is one too many — and a test that only read the
 * Constraints column never looked at the count at all.
 */
test("⚠ the title counts the FLAGGED rows, and so does the report — not every row", async () => {
  reset();
  const { out, grid } = await workbook();
  const flagged = [...byTask(grid).values()].filter((r) => r.Constraints !== "").length;
  assert.ok(flagged > 0 && flagged < out.rows, `the control: some rows flagged and some not (${flagged} of ${out.rows})`);
  assert.match(grid[0][0], new RegExp(` ${flagged} with constraints$`), grid[0][0]);
  const entry = out.fidelity.entries.find((e) => e.what === "Rows with constraint flags");
  assert.equal(entry?.count, flagged);
});

/**
 * ⚠ With NO flagged row the report says nothing about flagged rows — the line is for when there
 * is something to count. A sheet with every link cleared puts rows in the window and flags none.
 */
test("⚠ no flagged row: no 'Rows with constraint flags' line, and the title says 0", async () => {
  reset((s) => {
    const pred = s.columns.find((c) => c.system === "predecessors")!.id;
    return { rows: s.rows.map((r) => ({ ...r, cells: { ...r.cells, [pred]: [] } })) };
  });
  const { out, grid } = await workbook();
  assert.ok(out.rows > 0, "the control: the window still holds rows");
  assert.ok([...byTask(grid).values()].every((r) => r.Constraints === ""), "the control: nothing is flagged");
  assert.match(grid[0][0], / 0 with constraints$/);
  assert.equal(out.fidelity.entries.find((e) => e.what === "Rows with constraint flags"), undefined);
});

/**
 * ⚠ The worksheet's `<dimension>` is the used range a reader may trust without scanning — the
 * LAST column and the LAST row written. Measured against the grid the importer read back.
 */
test("⚠ the worksheet's dimension is the last column by the last row actually written", async () => {
  reset();
  const { out, grid } = await workbook();
  assert.ok(grid.length > 3, "the control: more than one data row, so the last row is not row 2 or 3");
  const zip = await readZip(Uint8Array.from(atob(out.base64), (c) => c.charCodeAt(0)));
  const xml = partText(zip, "xl/worksheets/sheet1.xml")!;
  const last = cellRef(lookaheadXlsxHeader(null).length - 1, grid.length);
  assert.match(xml, new RegExp(`<dimension ref="A1:${last}"/>`), `want A1:${last}`);
});

/**
 * ⚠ The title and the header row stay put while the rows scroll: the pane splits under row 2
 * and the scrolling part starts at A3 — the first DATA row, not one below it. And each width
 * belongs to ONE column: `<col min="n" max="n">`, numbered from 1, so the Task column (32) is
 * column A and no width spills onto its neighbour.
 */
test("⚠ the frozen pane holds the title and header, and each column carries its own width", async () => {
  reset();
  const { out } = await workbook();
  const zip = await readZip(Uint8Array.from(atob(out.base64), (c) => c.charCodeAt(0)));
  const xml = partText(zip, "xl/worksheets/sheet1.xml")!;
  assert.match(xml, /<pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"\/>/);
  assert.match(xml, /<cols><col min="1" max="1" width="32" customWidth="1"\/><col min="2" max="2" width="16" customWidth="1"\/>/);
  const cols = [...xml.matchAll(/<col min="(\d+)" max="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.equal(cols.length, lookaheadXlsxHeader(null).length, "one width per column");
  cols.forEach(([min, max], i) => assert.deepEqual([min, max], [i + 1, i + 1], `column ${i + 1}`));
});
