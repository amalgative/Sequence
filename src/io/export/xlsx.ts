/**
 * §12.11's XLSX export — "Grid data with hierarchy, formatting and formulas
 * where they translate".
 *
 * An `.xlsx` is an OPC package: a ZIP of XML parts. This writes the minimum a
 * reader will open, plus a styles part.
 *
 * ⚠⚠ **Hierarchy goes in as `outlineLevel`, not only as a WBS column.** A WBS
 * column is what CSV has to do because CSV is flat; a spreadsheet has real
 * outlining, so the rows group and collapse the way they do on screen. Both are
 * written — the outline for the reader, the column for whoever pastes the data
 * somewhere that loses grouping.
 *
 * ⚠⚠ **"Formulas where they translate" translates NONE of them, and that is a
 * finding rather than an omission.** A `5d` duration, a `7ed` elapsed duration
 * and a `% Complete` rollup are computed by the scheduling engine from logic and
 * calendars. There is no spreadsheet expression for "the early finish under this
 * calendar with these predecessors", so exporting a formula would mean exporting
 * one that computes something *different* from what the cell says — a
 * spreadsheet that recalculates itself into disagreeing with the schedule it
 * came from. Values are exported; the gap belongs in the registry.
 */

import { activeBaseline } from "../../model/baseline";
import type { Sheet } from "../../model/sheet";
import type { ScheduleResult } from "../../engine/schedule/types";
import { rowDetailFields } from "../../model/rowDetail";
import { sheetBackedReader } from "../../model/sheetBacked";
import type { Resource } from "../../model/resource";
import { depthIndex, wbsCodes } from "../../model/row";
import { recurringTaskIds } from "../../model/recurrence";
import { zip } from "./zip";

export interface ScheduleXlsxInput {
  /**
   * §5.1's on-demand comparison, from `view.compareBaselineId`.
   *
   * ⚠⚠ **Ruled 2026-08-22 that the comparison REACHES THE EXPORTS**, not only
   * the screen. That makes naming it non-optional: an export whose variance
   * columns are read against a non-primary baseline, and does not say so, is a
   * document that misrepresents itself. The fidelity report carries the name.
   */
  compareBaselineId?: string | null;
  sheet: Sheet;
  result: ScheduleResult | null;
  columnIds?: string[];
  costOf?: (rowId: string) => number | null | undefined;
  /** Injected, so the same schedule exports the same bytes. */
  now: number;
  /**
   * §7.1's pool, for §7.3's Resources column — `plan.md` D21.
   *
   * ⚠ Without it that column exports BLANK while the grid shows who is on the
   * row. The same shape, and the same reason, as `costOf` above: the pool is
   * workspace-level and these modules are pure.
   */
  pool?: Resource[];
  /** §17.3's fidelity report — see `csv.ts` for why it is filled here. */
  report?: ReportBuilder;
}

import type { ReportBuilder } from "../fidelity";
import { isDerivedColumn, type Column } from "../../model/column";
import { defaultExportColumns, reportPauses } from "./exportColumns";

/**
 * The column types a reader would expect to COMPUTE with, and therefore the
 * ones whose export as text is worth declaring. ⚠ `text`, `dropdown`,
 * `contact`, `symbol` and `predecessors` lose nothing by being text — they are
 * text on screen too.
 */
const COMPUTABLE_TYPES = new Set(["number", "currency", "percent", "duration", "date"]);

/**
 * Which columns now go out as real numbers — the same test the cell writer
 * applies, so the fidelity entry and the bytes cannot drift apart.
 *
 * ⚠ `percent` is NOT here. This product stores two scales behind that one type:
 * an authored percent is 0–1 (`formatCell` multiplies by 100) and the engine's
 * `percentCompleteDuration` is 0–100. **Both render identically and differ by
 * 100×**, so typing the column would be right half the time. Reconciling them
 * is a ruling. ⚠ `duration` is not here either — `7ed` is not a number.
 *
 * ⚠⚠ **`!isDerivedColumn` is load-bearing and was MISSING for one commit.**
 * `Total float` is `type: "number"` and engine-derived, so it exports as TEXT
 * — `rowDetailFields` carries a value only for authored cells. Without this
 * clause the entry counted it as typed and **UNDERSTATED the gap**, which is
 * the same fault as overstating it: the report stops matching the bytes.
 */
const isTypedNumeric = (c: Column) =>
  (c.type === "number" || c.type === "currency") && !isDerivedColumn(c);

/** XML text escaping. ⚠ `&` FIRST, or the entities written after it get doubled. */
function xml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * ⚠⚠ Control characters are ILLEGAL in XML 1.0 even when escaped, and a cell can
 * carry one — a pasted value, or a name someone typed a tab into. Left in, the
 * whole workbook fails to parse and the reader reports it as corrupt, naming
 * nothing. Stripped, one cell loses one invisible character. Tab, newline and
 * carriage return are the three that are legal and are kept.
 */
function xmlSafe(s: string): string {
  return xml(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""));
}

/** A1, B1 … Z1, AA1 — the column letters a sheet reference needs. */
export function cellRef(col: number, row: number): string {
  let s = "";
  for (let n = col + 1; n > 0; ) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return `${s}${row}`;
}

const utf8 = (s: string) => new TextEncoder().encode(s);

export function buildScheduleWorkbookSheet(input: ScheduleXlsxInput): WorkbookSheet {
  const { sheet, result, columnIds, costOf, report } = input;

  const columns = columnIds
    ? columnIds.map((id) => sheet.columns.find((c) => c.id === id)).filter((c) => c !== undefined)
    : defaultExportColumns(sheet);

  if (report) {
    report.carried("Columns", columns.length);
    reportPauses(report, sheet, columns);
    // ⚠ CARRIED, unlike CSV's: `outlineLevel` is a real spreadsheet outline, so the
    // rows group and collapse as they do on screen. This is the one structural
    // thing the workbook does not have to approximate.
    report.carried("Row hierarchy", 1);
    /**
     * Recurring tasks (0.6.5) — the occurrences are real rows, grouped under their task by the outline
     * above; the PATTERN has no place in a worksheet. Said in the Schedule XML and XER lines' words.
     */
    const recurring = recurringTaskIds(sheet).length;
    if (recurring) {
      report.approximated(
        "recurring task",
        "Each recurring task is written as an outline row with every occurrence grouped under it as an ordinary row on its scheduled dates. A worksheet has no place for the pattern itself, so the workbook shows the occurrences but not how they repeat, and editing it adds or moves none of them.",
        recurring,
      );
    }
    /**
     * ⚠⚠ **The entry this whole change exists for.** The workbook carries NO
     * formulas — a deliberate refusal, because durations, dates and rollups come
     * from the scheduling engine and no spreadsheet expression reproduces them, so a
     * formula would recalculate into disagreeing with the schedule. That is a
     * defensible decision and it was invisible: somebody opening the workbook
     * finds numbers that never update and no statement that they never will.
     */
    report.approximated(
      "Computed values",
      "Values only, no formulas. Durations, dates and rollups are computed by the scheduling engine from logic and calendars, and no spreadsheet formula reproduces them — a formula here would recalculate into disagreeing with the schedule. Editing the workbook does not re-plan anything.",
      columns.filter((c) => isDerivedColumn(c)).length || 1,
    );
    /**
     * ⚠⚠ **§12.11 names THREE things for XLSX — "hierarchy, formatting and
     * formulas where they translate" — and only two of them were ever
     * accounted for.** Hierarchy is CARRIED (a real `outlineLevel`, above);
     * formulas are refused and APPROXIMATED (above). **Formatting was neither
     * delivered nor declared**, and this entry closes that.
     *
     * Every cell is written `t="inlineStr"`, so a workbook that LOOKS like a
     * spreadsheet is entirely text: `=SUM()` over a cost column returns 0 and a
     * date column sorts lexicographically rather than chronologically.
     *
     * ⚠ That is the SAME failure the formulas entry describes in its own
     * comment — *"a defensible decision, and it was invisible: somebody opening
     * the workbook finds numbers that never update and no statement that they
     * never will"*. It reads identically for types, so it is declared the same
     * way rather than left for a reader to discover in a formula bar.
     *
     * ⚠ Found 2026-08-24 by OPENING THE ARTEFACT — unzipping the package and
     * reading `sheet1.xml` — not by reading this file.
     */
    /**
     * ⚠ Counts only what is STILL text. Authored `number` and `currency`
     * columns export as real numbers now, so naming them here would overstate
     * the gap — and an entry that overstates is as unreliable as one that is
     * missing. ⚠⚠ The shrinking direction matters: this count going DOWN is
     * what closing the rest of §12.11's "formatting" looks like.
     */
    const stillText = columns.filter(
      (c) => COMPUTABLE_TYPES.has(c.type) && !isTypedNumeric(c),
    ).length;
    if (stillText > 0) {
      report.approximated(
        "Cell types and number formats",
        "Authored number and currency columns export as real numbers and can be summed. Date, percent and duration columns, and any column the scheduling engine computes, are still written as text — so those do not sort chronologically and cannot be totalled. The values are the ones on screen, written as they read on screen.",
        stillText,
      );
    }
    const hidden = sheet.columns.length - columns.length;
    if (hidden > 0) {
      report.dropped("Hidden columns", "Hidden columns are left out of the file. Show them in the sheet first if you need them.", hidden);
    }
    if (sheet.formatRules.length) {
      report.dropped("Conditional formatting rules", "Conditional formatting re-evaluates as the schedule changes; the workbook carries static values with no rules behind them.", sheet.formatRules.length);
    }
    const assigned = Object.values(sheet.assignments).filter((a) => a.length > 0).length;
    if (assigned > 0) {
      report.dropped("Resource assignments", "Resource assignments are not columns and have no equivalent in a flat worksheet.", assigned);
    }
    /**
     * ⚠⚠ **Which baseline the variance columns were read against.** §5.1's
     * on-demand comparison reaches the exports (ruled 2026-08-22), so a workbook
     * can carry variances against a NON-primary baseline — and one that does not
     * say so misrepresents itself. ⚠ Reported as CARRIED rather than dropped:
     * the values are here and correct; what the reader needs is what they mean.
     */
    const used = activeBaseline(sheet, input.compareBaselineId);
    if (used) report.carried(`Variance against "${used.name}"`, 1);
  }

  // ⚠ The guard was `sheet.schedule.primaryBaselineId ? … : undefined`, which was
  // equivalent until §5.1's comparison existed and then wrong: a comparison on a
  // sheet with NO primary would have resolved to nothing. `activeBaseline`
  // already answers "none".
  const baseline = activeBaseline(sheet, input.compareBaselineId);
  // ⚠ Over EVERY row, not the exported subset: WBS codes are positional, so
  // numbering a filtered set yields codes that match nothing on the sheet.
  const codes = wbsCodes(sheet.rows);
  // §1.4's row numbers — what a predecessor is written as.
  const rowIds = sheet.rows.map((r) => String(r.id));

  const head = ["WBS", ...columns.map((c) => c.name)];
  const rowsXml: string[] = [];

  // Header row in style 1 (bold) — §12.11's "formatting where it translates".
  rowsXml.push(
    `<row r="1">${head
      .map((h, i) => `<c r="${cellRef(i, 1)}" t="inlineStr" s="1"><is><t>${xmlSafe(h)}</t></is></c>`)
      .join("")}</row>`,
  );

  const backed = sheetBackedReader(sheet, input.pool);
  // ⚠ Every row's depth in ONE pass — `depthOf` per row maps the whole sheet each time (6 s of a
  // 7 s export at 5,000 rows, 2026-10-02). Same numbers.
  const depths = depthIndex(sheet.rows);
  sheet.rows.forEach((row, i) => {
    const fields = rowDetailFields(
      columns,
      row,
      result?.tasks.get(String(row.id)),
      baseline,
      costOf?.(String(row.id)),
      rowIds,
      backed,
    );
    const values = [codes.get(row.id) ?? "", ...fields.map((f) => f.text)];
    /**
     * ⚠⚠ **§12.11's "formatting where it translates", finally translating.**
     * A cell with a machine value goes out as a NUMBER, so `=SUM()` over a cost
     * column answers. The WBS code leads with `undefined` because it is a
     * label — `1.10` is not the number 1.1.
     *
     * ⚠ The value comes from `rowDetailFields`, the same call that produced the
     * text beside it, so the workbook cannot disagree with the screen.
     */
    const nums: (number | undefined)[] = [undefined, ...fields.map((f) => f.value)];
    const currency = [false, ...fields.map((f) => columns.find((c) => c.id === f.columnId)?.type === "currency")];
    const n = i + 2;
    /**
     * ⚠ XLSX's `outlineLevel` is 0 at the top and caps at 7. A deeper schedule
     * is CLAMPED rather than rejected: losing the grouping of level 8 is a
     * cosmetic loss, and a file that will not open is not.
     */
    const level = Math.min(7, depths.get(row.id) ?? 0);
    const cells = values
      .map((v, c) => {
        if (v === "") return "";
        const num = nums[c];
        if (num !== undefined) {
          // ⚠ No `t` attribute: `n` is the default cell type, and writing it is
          // legal but noisier. A style only where there is a format to apply.
          const st = currency[c] ? ` s="2"` : "";
          return `<c r="${cellRef(c, n)}"${st}><v>${num}</v></c>`;
        }
        return `<c r="${cellRef(c, n)}" t="inlineStr"><is><t>${xmlSafe(v)}</t></is></c>`;
      })
      .join("");
    rowsXml.push(`<row r="${n}"${level > 0 ? ` outlineLevel="${level}"` : ""}>${cells}</row>`);
  });

  return {
    tabName: sheet.name,
    fallbackName: "Schedule",
    rowsXml,
    lastRef: cellRef(head.length - 1, sheet.rows.length + 1),
    frozenRows: 1,
    outlined: true,
  };
}

export function toScheduleXlsx(input: ScheduleXlsxInput): Uint8Array {
  return writeWorkbook(buildScheduleWorkbookSheet(input), input.now);
}

/** Export multiple schedules into one multi-tab `.xlsx` workbook archive. */
export function exportProjectXlsx(inputs: readonly ScheduleXlsxInput[], now?: Date | number): Uint8Array {
  const nowMs = typeof now === "number" ? now : (now?.getTime() ?? inputs[0]?.now ?? Date.now());
  return writeMultiWorkbook(inputs.map(buildScheduleWorkbookSheet), nowMs);
}

/** One worksheet's worth of rows, for `writeWorkbook`. */
export interface WorkbookSheet {
  /** The tab's name, as the user wrote it. Made legal inside. */
  tabName: string;
  fallbackName: string;
  /** `<row>` elements, already built with `textCell` / `numberCell`. */
  rowsXml: string[];
  /** The bottom-right cell, for the `<dimension>`. */
  lastRef: string;
  /** Rows frozen at the top — the header, and anything above it. */
  frozenRows: number;
  /** Whether rows carry outline levels, so the sheet declares the depth. */
  outlined?: boolean;
  /** Column widths in characters, left to right. Omitted means the reading spreadsheet's default. */
  widths?: number[];
}

/** A text cell. ⚠ Empty text is no cell at all — an empty `<t>` is a cell a desktop spreadsheet counts. */
export function textCell(col: number, row: number, v: string, style?: number): string {
  if (v === "") return "";
  const st = style === undefined ? "" : ` s="${style}"`;
  return `<c r="${cellRef(col, row)}" t="inlineStr"${st}><is><t>${xmlSafe(v)}</t></is></c>`;
}

/** A number cell — summable, sortable. ⚠ No `t`: `n` is the default type. */
export function numberCell(col: number, row: number, v: number, style?: number): string {
  const st = style === undefined ? "" : ` s="${style}"`;
  return `<c r="${cellRef(col, row)}"${st}><v>${v}</v></c>`;
}

/**
 * The OPC package around one worksheet — content types, relationships, the
 * workbook, the styles and the sheet — zipped.
 *
 * ⚠⚠ **Extracted 2026-10-02 so the look-ahead workbook is written by THE SAME
 * writer as the schedule's**, rather than by a second copy that would drift: the
 * sheet-name rules, the control-character stripping and the style ids below are
 * each a fix that was found once, and a second writer would have to find them
 * again. The schedule's bytes were unchanged by the move — checked byte for byte
 * against the previous writer on the worked example, unnamed and over-long tab
 * names included.
 *
 * Styles: 0 plain, 1 bold (headers), 2 the money format.
 */
function uniqueTabName(raw: string, fallback: string, used: Set<string>): string {
  const base = (raw || fallback).replace(/[:\\/?*[\]]/g, " ").slice(0, 31) || fallback;
  if (!used.has(base.toLowerCase())) {
    used.add(base.toLowerCase());
    return base;
  }
  for (let i = 2; ; i++) {
    const suffix = ` (${i})`;
    const candidate = `${base.slice(0, Math.max(0, 31 - suffix.length))}${suffix}`;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
  }
}

export function writeWorkbook(ws: WorkbookSheet, now: number): Uint8Array {
  return writeMultiWorkbook([ws], now);
}

/** Write one or more worksheets into a single OPC `.xlsx` workbook archive. */
export function writeMultiWorkbook(sheets: readonly WorkbookSheet[], now: number): Uint8Array {
  const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const DECL = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;

  const usedNames = new Set<string>();
  const resolved = sheets.map((ws) => ({
    ws,
    tabName: uniqueTabName(ws.tabName, ws.fallbackName, usedNames),
  }));

  const sheetOverrides = resolved
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");
  const workbookSheets = resolved
    .map((entry, i) => `<sheet name="${xmlSafe(entry.tabName)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join("");
  const sheetRels = resolved
    .map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
    .join("");
  const stylesRelId = `rId${resolved.length + 1}`;

  const parts = [
    {
      name: "[Content_Types].xml",
      data: utf8(
        `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
          `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          `<Default Extension="xml" ContentType="application/xml"/>` +
          `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
          sheetOverrides +
          `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
          `</Types>`,
      ),
    },
    {
      name: "_rels/.rels",
      data: utf8(
        `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>` +
          `</Relationships>`,
      ),
    },
    {
      name: "xl/workbook.xml",
      data: utf8(
        `${DECL}<workbook xmlns="${NS}" xmlns:r="${REL}">` +
          `<sheets>${workbookSheets}</sheets>` +
          `</workbook>`,
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: utf8(
        `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          sheetRels +
          `<Relationship Id="${stylesRelId}" Type="${REL}/styles" Target="styles.xml"/>` +
          `</Relationships>`,
      ),
    },
    {
      name: "xl/styles.xml",
      data: utf8(
        `${DECL}<styleSheet xmlns="${NS}">` +
          // ⚠ 164 is the first id available to a document; 0–163 are reserved
          // by the format for its built-ins.
          `<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>` +
          `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>` +
          `<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
          `<fills count="1"><fill><patternFill patternType="none"/></fill></fills>` +
          `<borders count="1"><border/></borders>` +
          `<cellStyleXfs count="1"><xf/></cellStyleXfs>` +
          // xf 0 = plain, xf 1 = bold (the header row carries s="1"),
          // ⚠ xf 2 = the currency format, so a typed money cell READS the way
          // it reads on screen while still being a number underneath.
          `<cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/>` +
          `<xf xfId="0" numFmtId="164" applyNumberFormat="1"/></cellXfs>` +
          `</styleSheet>`,
      ),
    },
    ...resolved.map(({ ws }, i) => {
      const top = cellRef(0, ws.frozenRows + 1);
      const cols = ws.widths?.length
        ? `<cols>${ws.widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
        : "";
      return {
        name: `xl/worksheets/sheet${i + 1}.xml`,
        data: utf8(
          `${DECL}<worksheet xmlns="${NS}">` +
            `<dimension ref="A1:${ws.lastRef}"/>` +
            // §12.6 repeats column headers per page; the spreadsheet analogue is a
            // frozen header, so a 400-row schedule stays readable when scrolled.
            `<sheetViews><sheetView workbookViewId="0">` +
            `<pane ySplit="${ws.frozenRows}" topLeftCell="${top}" activePane="bottomLeft" state="frozen"/>` +
            `</sheetView></sheetViews>` +
            `<sheetFormatPr defaultRowHeight="15"${ws.outlined ? ` outlineLevelRow="7"` : ""}/>` +
            cols +
            `<sheetData>${ws.rowsXml.join("")}</sheetData>` +
            `</worksheet>`,
        ),
      };
    }),
  ];

  return zip(parts, now);
}
