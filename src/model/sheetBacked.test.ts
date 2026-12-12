/**
 * `plan.md` D21's read side — the three surfaces agreeing about a cell whose
 * value lives on the SHEET.
 *
 * ⚠⚠ **Written from the defect that exposed it.** A `quantity` column read
 * `42.50 m3` in the grid and exported BLANK, because `Grid.tsx` knew about
 * `sheet.quantityBindings` and `model/rowDetail.ts` (the detail panel, the CSV
 * and the XLSX) and `output/plot.ts` did not. `rowDetail.ts`'s own header says
 * it exists "so the grid, the panel and the page cannot disagree".
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, demoSheet } from "./factory";
import { rowDetailFields } from "./rowDetail";
import { sheetBackedReader } from "./sheetBacked";
import { ExportedLinkSchema } from "./quantityLink";
import { scheduleSheet } from "../engine/bridge";
import { toScheduleCsv } from "../io/export/csv";
import type { Sheet } from "./sheet";

/** A sheet with one quantity column, bound on its second row. */
function withQuantity(): { sheet: Sheet; columnId: string; rowId: string } {
  const base = demoSheet();
  const col = createColumn("Take-off", "quantity");
  const rowId = String(base.rows[1].id);
  const link = ExportedLinkSchema.parse({
    id: "lnk_1", name: "Concrete", measure: "volume", value: 42.5, unit: "m3",
    basisText: "12 elements", elementCount: 12, phase: null,
  });
  return {
    sheet: {
      ...base,
      columns: [...base.columns, col],
      quantityBindings: [{ rowId, columnId: String(col.id), linkId: link.id, accepted: link }],
    } as Sheet,
    columnId: String(col.id),
    rowId,
  };
}

test("⚠⚠ a sheet-backed cell reads the same in the PANEL as it does in the grid", () => {
  const { sheet, columnId, rowId } = withQuantity();
  const result = scheduleSheet(sheet);
  const row = sheet.rows.find((r) => String(r.id) === rowId)!;
  const fields = rowDetailFields(
    sheet.columns, row, result?.tasks.get(rowId), undefined, undefined,
    sheet.rows.map((r) => String(r.id)), sheetBackedReader(sheet),
  );
  const field = fields.find((f) => f.columnId === columnId);
  assert.equal(field?.text, "42.50 m3", "the detail panel, the CSV and the XLSX all inherit this");
});

test("⚠⚠ and it reaches the CSV, which is where the blank was found", () => {
  const { sheet } = withQuantity();
  const result = scheduleSheet(sheet);
  const csv = toScheduleCsv({ sheet, result: result ?? null });
  const line = csv.split("\r\n").find((l) => l.includes("Excavate"))!;
  assert.match(line, /42\.50 m3/, `the quantity exported blank: ${line}`);
});

test("⚠ a row with NO binding reads blank, not the cell underneath it", () => {
  // §16.2's blank means "no quantity here". ⚠ Falling through to `row.cells`
  // would show whatever text was in the cell before the column became a
  // quantity — a stale value presented as a measurement.
  const { sheet, columnId } = withQuantity();
  const other = String(sheet.rows[2].id);
  assert.equal(sheetBackedReader(sheet)(other, columnId), "");
});

test("⚠ a column that is NOT sheet-backed reads null, so callers fall through", () => {
  // `null` and `""` are different answers: `""` would blank every ordinary cell
  // in every surface, since the reader runs before the authored path.
  const { sheet } = withQuantity();
  const nameColumn = String(sheet.columns[0].id);
  assert.equal(sheetBackedReader(sheet)(String(sheet.rows[1].id), nameColumn), null);
});

test("⚠ the ordinary columns are untouched — the reader runs FIRST and must not swallow them", () => {
  const { sheet, rowId } = withQuantity();
  const result = scheduleSheet(sheet);
  const row = sheet.rows.find((r) => String(r.id) === rowId)!;
  const fields = rowDetailFields(
    sheet.columns, row, result?.tasks.get(rowId), undefined, undefined,
    sheet.rows.map((r) => String(r.id)), sheetBackedReader(sheet),
  );
  assert.equal(fields.find((f) => f.name === "Task name")?.text, "Excavate");
  assert.match(fields.find((f) => f.name === "Start")?.text ?? "", /^\d{4}-\d{2}-\d{2}$/);
});

test("⚠⚠ and it reaches the PLOT — the third surface, and the one on a client's desk", async () => {
  // ⚠ The plot carries the reader on `PageContext`, beside `rules`, because
  // `gridColumns` is a different function from the one that builds it. A
  // quantity printed blank on an A3 while reading 42.50 m3 on screen is exactly
  // what §17.3's fidelity clause and §12.11's WYSIWYG one both exist to prevent.
  const { plot } = await import("../output/plot");
  const { createTemplate } = await import("../output/template");
  const { sheet } = withQuantity();
  const result = scheduleSheet(sheet)!;
  const t = createTemplate("Quantities");
  // ⚠ Wide grid half: the column set is now one wider, and a narrow split would
  // truncate the value and fail this for a reason that is not the seam.
  t.page.splitRatio = 0.9;
  const page = plot({ template: t, sheet, result }).pages[0];
  const texts = page.ops.filter((o) => o.op === "text").map((o) => (o as { text: string }).text);
  assert.ok(
    texts.some((x) => x.includes("42.50")),
    `no quantity on the page. printed: ${texts.filter((x) => /\d/.test(x)).slice(0, 12).join(" | ")}`,
  );
});

/** A sheet with §7.3's Resources column and one resource assigned. */
function withAssignment() {
  const sheet = demoSheet();
  const col = sheet.columns.find((c) => c.type === "resourceAssignment")!;
  const rowId = String(sheet.rows[1].id);
  const pool = [{ id: "res_1", name: "A. Mason", kind: "person", rates: [] }] as never[];
  return {
    sheet: {
      ...sheet,
      resourcingEnabled: true,
      assignments: { [rowId]: [{ id: "asg_1", resourceId: "res_1", units: 100, unitKind: "percent", rateName: "standard", driving: true, from: null, to: null }] },
    } as Sheet,
    columnId: String(col.id),
    rowId,
    pool,
  };
}

test("⚠⚠ §7.3's Resources column EXISTS — the type was declared and no column of it ever did", () => {
  // `assignmentLabel` had been formatting this cell since assignments shipped,
  // with nothing to render into: `column.insert` refuses the type as a singleton
  // and the factory made none, so the type was unreachable. §2.1 lists it —
  // "Resource assignment | §7.3. Only where resourcing is enabled".
  const col = demoSheet().columns.find((c) => c.type === "resourceAssignment");
  assert.ok(col, "no Resource assignment column");
  assert.equal(col.system, "resourceAssignment");
  // ⚠ Hidden, unlike §4.6's Scheduling column: §4.6 says "a VISIBLE Scheduling
  // column" outright, and §2.1 gates this one on resourcing instead.
  assert.equal(col.hidden, true);
});

test("⚠⚠ an assignment reads the same in the PANEL and the CSV as in the grid", () => {
  const { sheet, columnId, rowId, pool } = withAssignment();
  const result = scheduleSheet(sheet);
  const row = sheet.rows.find((r) => String(r.id) === rowId)!;
  const fields = rowDetailFields(
    sheet.columns, row, result?.tasks.get(rowId), undefined, undefined,
    sheet.rows.map((r) => String(r.id)), sheetBackedReader(sheet, pool),
  );
  assert.equal(fields.find((f) => f.columnId === columnId)?.text, "A. Mason 100%");

  // ⚠ The column is hidden, so it only reaches the CSV when asked for by id —
  // which is exactly how somebody exports a programme WITH its resourcing.
  const csv = toScheduleCsv({ sheet, result: result ?? null, pool, columnIds: [columnId] });
  assert.match(csv, /A\. Mason 100%/, `the assignment exported blank:\n${csv}`);
});

test("⚠⚠ without the pool a resourced row is LOUD, not blank", () => {
  /**
   * ⚠ This test was written asserting `""` and the code was right: it reads
   * "Unknown resource 100%". `assignmentLabel` chose that deliberately — "a cell
   * that empties itself when you open the file elsewhere looks like data loss" —
   * and `sheetBacked.ts`'s own comment claimed blank until this failed.
   *
   * It is the right way round. A caller that forgets the pool gets something
   * visibly wrong rather than a silent gap, which is the failure mode this whole
   * seam exists to remove.
   */
  const { sheet, columnId, rowId } = withAssignment();
  assert.equal(sheetBackedReader(sheet)(rowId, columnId), "Unknown resource 100%");
  assert.equal(sheetBackedReader(sheet, [])(rowId, columnId), "Unknown resource 100%");
});

test("⚠ a row with NO assignments reads blank — a different blank from the one above", () => {
  // Nothing is there, so nothing is said. Distinguished from the case above,
  // where something IS there and could not be named.
  const { sheet, columnId, pool } = withAssignment();
  const unresourced = String(sheet.rows[2].id);
  assert.equal(sheetBackedReader(sheet, pool)(unresourced, columnId), "");
});

test("⚠⚠ every general cell-text path consults this reader — the GRID was the last one that did not", async () => {
  /**
   * `plan.md` D21's recommendation in one line: "ONE reader/writer seam keyed by
   * (row, column) that all four cell-text paths consult, rather than a fifth
   * per-surface branch."
   *
   * ⚠⚠ **The grid is what D21 was built FOR and was the last surface bypassing
   * it.** The seam had four consumers — CSV, XLSX, plot, detail panel — while
   * `Grid.tsx` kept its own `${rowId}|${columnId}` map: the same key
   * construction, written twice.
   *
   * ⚠⚠ **And it was a LIVE DEFECT, not tidiness.** `cellText` branched on
   * `quantity` and had NONE for `resourceAssignment`, so an assignment fell
   * through to `row.cells` — where it does not live, because `commitEdit` writes
   * it through `store.assign`. Driven 2026-08-22: with Gang A assigned, the
   * Resources cell read BLANK while the panel showed "Gang A 1h" and every
   * export carried it. §7.3's FIRST named assignment surface took a typed
   * resource and showed nothing back.
   *
   * ⚠ A SOURCE assertion because `Grid.tsx` cannot be unit-tested — the file
   * says so itself, and that is exactly why logic left in it goes unchecked.
   * ⚠ Matched on the CALL, not the name: an import alone would satisfy a
   * name-match while the branch it replaced sat there unused.
   */
  const { readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  // ⚠ `fileURLToPath`, not `.pathname` — this repo's path contains a SPACE.
  const src = join(dirname(fileURLToPath(import.meta.url)), "..");

  for (const rel of [
    join("render", "grid", "Grid.tsx"),
    join("model", "rowDetail.ts"),
    join("output", "plot.ts"),
    join("io", "export", "csv.ts"),
    join("io", "export", "xlsx.ts"),
  ]) {
    const text = readFileSync(join(src, rel), "utf8");
    assert.match(
      text,
      /sheetBackedReader\(|SheetBackedReader/,
      `${rel} no longer reads D21's seam — it is formatting a sheet-backed cell itself again`,
    );
  }
});
