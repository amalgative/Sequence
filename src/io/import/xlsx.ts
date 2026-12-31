/**
 * XLSX import — `spec.md` §17.1, and the third of §0.1's four interchange
 * formats to be complete in both directions.
 *
 * §17.1 names XLSX among the sources Sequence reads. Only delimited text was
 * imported, so a customer could be handed a workbook — the format every
 * quantity surveyor and every client actually sends — and had to save it as CSV
 * first, losing the hierarchy on the way.
 *
 * ⚠⚠ **THIS FILE DOES NOT DECIDE WHAT A COLUMN MEANS.** It turns a workbook
 * into a grid of strings and hands it to `importGrid`, which is the CSV
 * importer's own path: column mapping, type inference, the predecessor
 * hold-back, the refusal to store derived columns, and every §17.3 fidelity
 * entry are shared rather than reimplemented. **A second copy of that logic is
 * how the two importers would come to disagree about a file that differs only
 * in its container**, which is the failure `export/csv.ts` records from the
 * writing side.
 *
 * ⚠ **Hierarchy comes from `outlineLevel`, which is better than anything the
 * grid can infer.** The shared path falls back to a WBS column or leading
 * whitespace; a workbook states the outline on the row itself, so it is passed
 * in as `depths` and wins. Our own XLSX export writes BOTH, so a round trip
 * through this importer is exact either way.
 *
 * ⚠⚠ **ASYNC, and that is the one architectural price of this format.** Every
 * other `io/` function is synchronous. A `.xlsx` is a deflated ZIP and the
 * decompressor is `DecompressionStream`, which is a stream — see `zipRead.ts`
 * for why using the platform's is what made this a file rather than a project.
 */

import { readZip, partText, type ZipRead } from "./zipRead";
import { importGrid, inferMapping, type Mapping } from "./csv";
import { ReportBuilder } from "../fidelity";
import { newId, SheetSummaryFieldSchema, type Sheet, type SheetSummaryField } from "../../model";
import { translateA1FormulaToSequence, type A1SheetMap } from "../../model/xlsxFormulaTranslate";
import type { FidelityReport } from "../fidelity";

export type XmlParser = (source: string) => Document;

const defaultParser: XmlParser = (s) =>
  new (globalThis as { DOMParser: new () => DOMParser }).DOMParser().parseFromString(s, "text/xml");

/** Elements by local name, ignoring whatever prefix the writer chose. */
function tags(node: Element | Document, tag: string): Element[] {
  return Array.from(node.getElementsByTagName("*")).filter(
    (el) => el.nodeName.replace(/^.*:/, "") === tag,
  ) as Element[];
}

/**
 * `B7` → column index 6.
 *
 * ⚠⚠ **Cells are addressed, not counted, and a sparse row is normal.** A desktop
 * spreadsheet omits empty cells entirely, so reading them in order puts every value after a
 * gap into the wrong column — silently, and the result still looks like a
 * table. This is why the reference is parsed rather than a counter incremented.
 */
export function colIndex(ref: string): number {
  const letters = /^([A-Z]+)/.exec(ref.toUpperCase())?.[1] ?? "";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * The shared string table, when there is one.
 *
 * ⚠ A desktop spreadsheet writes `t="s"` with an INDEX into this part; our own exporter writes
 * `t="inlineStr"` and ships no such part. Both are valid and both occur, so
 * both are read — a reader that handled only the one it writes would pass its
 * own round-trip test and fail on every real workbook.
 */
function sharedStrings(zip: ZipRead, parse: XmlParser): string[] {
  const xml = partText(zip, "xl/sharedStrings.xml");
  if (!xml) return [];
  const doc = parse(xml);
  // ⚠ Per `<si>`, joining its `<t>` runs — a string with mixed formatting is
  // split across several runs, and taking only the first truncates it at the
  // first bold word.
  return tags(doc, "si").map((si) =>
    tags(si, "t")
      .map((t) => t.textContent ?? "")
      .join(""),
  );
}

/**
 * List worksheet parts in workbook order with their tab names.
 *
 * Resolved through `xl/workbook.xml` + `xl/_rels/workbook.xml.rels` rather than
 * assuming `sheet1.xml`, falling back to worksheet archive paths when absent.
 */
function listWorkbookSheets(zip: ZipRead, parse: XmlParser): { name?: string; part: string }[] {
  const wb = partText(zip, "xl/workbook.xml");
  const rels = partText(zip, "xl/_rels/workbook.xml.rels");
  const resolved: { name?: string; part: string }[] = [];
  if (wb && rels) {
    const relTargets = new Map<string, string>();
    for (const rel of tags(parse(rels), "Relationship")) {
      const id = rel.getAttribute("Id");
      const target = (rel.getAttribute("Target") ?? "").replace(/^\/?(xl\/)?/, "");
      if (id && target) relTargets.set(id, `xl/${target}`);
    }
    for (const sheet of tags(parse(wb), "sheet")) {
      const id = sheet.getAttribute("r:id") ?? sheet.getAttribute("id");
      const part = id ? relTargets.get(id) : undefined;
      if (part) {
        const name = sheet.getAttribute("name")?.trim() || undefined;
        resolved.push({ name, part });
      }
    }
  }
  if (resolved.length > 0) return resolved;

  const fallbackParts = [...zip.files.keys()]
    .filter((n) => n.startsWith("xl/worksheets/") && n.endsWith(".xml"))
    .sort((a, b) => (a === "xl/worksheets/sheet1.xml" ? -1 : b === "xl/worksheets/sheet1.xml" ? 1 : a.localeCompare(b)));
  return fallbackParts.map((part) => ({ part }));
}

function firstSheetPart(zip: ZipRead, parse: XmlParser): string | undefined {
  return listWorkbookSheets(zip, parse)[0]?.part;
}

export interface XlsxImportOptions {
  parser?: XmlParser;
  sheetName?: string;
  mapping?: Mapping;
  hasHeader?: boolean;
  /** Preserve & translate OOXML `<f>` formulas into live Sequence formulas (default `true`). */
  preserveFormulas?: boolean;
  /** `"auto"` keeps non-schedule spreadsheets as plain tables (`scheduleEnabled: false`); `true`/`false` forces. */
  scheduleEnabled?: "auto" | boolean;
}

interface ParsedWorksheet {
  grid: string[][];
  formulaGrid: (string | null)[][];
  rowNumbers: number[];
  depths: (number | null)[];
  formulas: number;
}

function parseSheetXml(
  xml: string,
  strings: string[],
  parse: XmlParser,
): ParsedWorksheet {
  const doc = parse(xml);
  const grid: string[][] = [];
  const formulaGrid: (string | null)[][] = [];
  const rowNumbers: number[] = [];
  const depths: (number | null)[] = [];
  let formulas = 0;

  let fallbackRowNum = 1;
  for (const rowEl of tags(doc, "row")) {
    const rAttr = rowEl.getAttribute("r");
    const rowNum = rAttr && Number.isFinite(Number(rAttr)) ? Number(rAttr) : fallbackRowNum;
    fallbackRowNum = rowNum + 1;
    const cells: string[] = [];
    const fCells: (string | null)[] = [];
    for (const c of tags(rowEl, "c")) {
      const ref = c.getAttribute("r") ?? "";
      const type = c.getAttribute("t");
      const fNode = tags(c, "f")[0];
      const fText = fNode?.textContent?.trim() || null;
      if (fNode) formulas++;
      let text = "";
      const isEl = tags(c, "is")[0];
      if (type === "inlineStr" || isEl) {
        text = tags(isEl ?? c, "t")
          .map((t) => t.textContent ?? "")
          .join("");
      } else {
        const v = tags(c, "v")[0]?.textContent ?? "";
        if (type === "s") {
          // ⚠ An index, not a value. Out of range means a damaged table; empty
          // is the honest answer rather than the literal number.
          text = strings[Number(v)] ?? "";
        } else if (type === "b") {
          text = v === "1" ? "TRUE" : "FALSE";
        } else {
          // Numbers, dates-as-serials and formula results (`t="str"`) alike.
          // ⚠ Left as written: `importGrid` infers the column type from the
          // samples, and re-deciding here would be a second type system.
          text = v;
        }
      }
      const at = ref ? colIndex(ref) : cells.length;
      while (cells.length < at) {
        cells.push("");
        fCells.push(null);
      }
      cells[at] = text;
      fCells[at] = fText;
    }
    grid.push(cells);
    formulaGrid.push(fCells);
    rowNumbers.push(rowNum);
    const level = rowEl.getAttribute("outlineLevel");
    depths.push(level === null ? null : Math.max(0, Number(level)));
  }

  return { grid, formulaGrid, rowNumbers, depths, formulas };
}

const SCHEDULE_SIGNAL_SYSTEMS = new Set([
  "duration",
  "start",
  "finish",
  "predecessors",
  "actualStart",
  "actualFinish",
  "constraint",
  "constraintDate",
  "splits",
]);

function looksLikeScheduleSheet(
  grid: string[][],
  depths: (number | null)[],
  hasHeader: boolean,
  explicitMapping?: Mapping,
): boolean {
  if (depths.some((d) => d !== null && d > 0)) return true;
  if (!hasHeader || grid.length === 0) return false;
  const mapping = explicitMapping ?? inferMapping(grid[0]!, grid.slice(1, 21));
  return mapping.some(
    (t) =>
      t.kind === "outline" ||
      (t.kind === "system" && SCHEDULE_SIGNAL_SYSTEMS.has(t.system)),
  );
}

/**
 * Detect a 2-cell scalar preamble row sitting above a wider multi-column table header
 * (e.g. Redline's `Bidder Summary` row 1 `["Estimator Baseline", "125000"]` above row 2's
 * 8-column header). Promotes the scalar into `summaryFields` and records its A1 coordinate.
 */
function extractPreambleScalar(parsed: ParsedWorksheet, hasHeader: boolean): {
  grid: string[][];
  formulaGrid: (string | null)[][];
  rowNumbers: number[];
  depths: (number | null)[];
  summaryFields: SheetSummaryField[];
  preambleScalars: Map<string, string>;
  preambleFormulas: { fieldIndex: number; excelRow: number; formula: string }[];
} {
  const empty = {
    grid: parsed.grid,
    formulaGrid: parsed.formulaGrid,
    rowNumbers: parsed.rowNumbers,
    depths: parsed.depths,
    summaryFields: [] as SheetSummaryField[],
    preambleScalars: new Map<string, string>(),
    preambleFormulas: [] as { fieldIndex: number; excelRow: number; formula: string }[],
  };
  if (!hasHeader || parsed.grid.length < 2) return empty;

  // Scan leading 0..K rows that have <= 2 non-empty cells before either:
  //   (a) an explicit blank separator row (`rowNumbers[i] > rowNumbers[i - 1] + 1`) followed by a >= 2-col header, or
  //   (b) a contiguous wider (>= 4-column) table header (e.g. Redline's Bidder Summary).
  let headerIdx = -1;
  const maxScan = Math.min(parsed.grid.length - 1, 24);
  for (let i = 0; i < maxScan; i++) {
    const nonEmpty = (parsed.grid[i] ?? []).filter((v) => v.trim() !== "");
    const hasRowGapBefore =
      i > 0 &&
      (parsed.rowNumbers[i] ?? i + 1) > (parsed.rowNumbers[i - 1] ?? i) + 1;
    if (hasRowGapBefore && nonEmpty.length >= 2) {
      headerIdx = i;
      break;
    }
    if (nonEmpty.length >= 4) {
      headerIdx = i;
      break;
    }
    if (nonEmpty.length > 2) break;
  }
  if (headerIdx <= 0) return empty;

  const summaryFields: SheetSummaryField[] = [];
  const preambleScalars = new Map<string, string>();
  const preambleFormulas: { fieldIndex: number; excelRow: number; formula: string }[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < headerIdx; i++) {
    const row = parsed.grid[i] ?? [];
    const fRow = parsed.formulaGrid[i] ?? [];
    const label = (row[0] ?? "").trim();
    const rawVal = (row[1] ?? "").trim();
    const rawFormula = fRow[1] ?? null;
    if (!label) continue;
    if (rawVal === "" && !rawFormula) {
      if (row.slice(2).every((c) => c.trim() === "")) {
        const titleName = usedNames.has("report title") ? `Report Title ${i + 1}` : "Report Title";
        usedNames.add(titleName.toLowerCase());
        summaryFields.push(
          SheetSummaryFieldSchema.parse({
            id: newId("summaryField"),
            name: titleName,
            type: "text",
            value: label,
          }),
        );
      }
      continue;
    }
    const keyLower = label.toLowerCase();
    if (usedNames.has(keyLower)) continue;
    usedNames.add(keyLower);

    const rNum = parsed.rowNumbers[i] ?? i + 1;
    const fieldIndex = summaryFields.length;
    const numVal = rawVal !== "" ? Number(rawVal) : NaN;
    if (/^(true|false)$/i.test(rawVal)) {
      summaryFields.push(
        SheetSummaryFieldSchema.parse({
          id: newId("summaryField"),
          name: label,
          type: "checkbox",
          value: /^true$/i.test(rawVal),
        }),
      );
      preambleScalars.set(`B${rNum}`, `[${label}]#`);
    } else if (Number.isFinite(numVal)) {
      const fieldType = /%|pct/i.test(label)
        ? "percent"
        : /rate|factor|count|qty|no\b|number/i.test(label)
          ? "number"
          : "currency";
      summaryFields.push(
        SheetSummaryFieldSchema.parse({
          id: newId("summaryField"),
          name: label,
          type: fieldType,
          value: numVal,
        }),
      );
      preambleScalars.set(`B${rNum}`, `[${label}]#`);
    } else {
      summaryFields.push(
        SheetSummaryFieldSchema.parse({
          id: newId("summaryField"),
          name: label,
          type: rawFormula ? "currency" : "text",
          value: rawVal,
        }),
      );
      preambleScalars.set(`B${rNum}`, `[${label}]#`);
    }
    if (rawFormula) {
      preambleFormulas.push({ fieldIndex, excelRow: rNum, formula: rawFormula });
    }
  }

  return {
    grid: parsed.grid.slice(headerIdx),
    formulaGrid: parsed.formulaGrid.slice(headerIdx),
    rowNumbers: parsed.rowNumbers.slice(headerIdx),
    depths: parsed.depths.slice(headerIdx),
    summaryFields,
    preambleScalars,
    preambleFormulas,
  };
}

/**
 * A workbook's first sheet as a grid of strings, plus the outline depth each
 * row stated. Exported for its own tests — the grid is the seam worth pinning,
 * because everything after it is `importGrid`'s and already covered.
 */
export async function xlsxGrid(
  bytes: Uint8Array,
  options: XlsxImportOptions = {},
): Promise<{
  grid: string[][];
  formulaGrid: (string | null)[][];
  rowNumbers: number[];
  depths: (number | null)[];
  /** Every part name in the package, so the caller can report what it left. */
  zipNames: string[];
  /** How many cells carried a formula — reported or translated. */
  formulas: number;
}> {
  const parse = options.parser ?? defaultParser;
  const zip = await readZip(bytes);

  const part = firstSheetPart(zip, parse);
  const xml = part ? partText(zip, part) : undefined;
  if (!xml) throw new Error("That spreadsheet has no worksheet in it.");

  const strings = sharedStrings(zip, parse);
  const parsed = parseSheetXml(xml, strings, parse);
  return { ...parsed, zipNames: [...zip.files.keys()] };
}

/** Count non-empty worksheet parts in an `.xlsx` workbook archive. */
export async function xlsxSheetCount(bytes: Uint8Array, parser?: XmlParser): Promise<number> {
  const parse = parser ?? defaultParser;
  const zip = await readZip(bytes);
  return listWorkbookSheets(zip, parse).length;
}

export async function importXlsx(
  bytes: Uint8Array,
  options: XlsxImportOptions = {},
): Promise<{ sheet: Sheet; report: FidelityReport; mapping: Mapping }> {
  const rawParsed = await xlsxGrid(bytes, options);
  const { zipNames, formulas } = rawParsed;
  if (rawParsed.grid.length === 0) throw new Error("That spreadsheet's first sheet is empty.");

  const hasHeader = options.hasHeader ?? true;
  const extracted = extractPreambleScalar(rawParsed, hasHeader);
  const { grid, formulaGrid, rowNumbers, depths } = extracted;
  const preserveFormulas = options.preserveFormulas ?? true;
  const scheduleMode =
    options.scheduleEnabled === "auto"
      ? looksLikeScheduleSheet(grid, depths, hasHeader, options.mapping)
      : (options.scheduleEnabled ?? true);

  const rb = new ReportBuilder("XLSX");

  const sheets = [...zipNames].filter((n) => n.startsWith("xl/worksheets/") && n.endsWith(".xml"));
  if (sheets.length > 1) {
    rb.dropped(
      "worksheet",
      `Only the first sheet is imported. The workbook has ${sheets.length}; open the others separately if you need them.`,
      sheets.length - 1,
    );
  }

  const imported = importGrid(grid, {
    source: "XLSX",
    sheetName: options.sheetName,
    mapping: options.mapping,
    hasHeader,
    scheduleEnabled: scheduleMode,
    report: rb,
    depths: hasHeader ? depths.slice(1) : depths,
  });
  if (extracted.summaryFields.length > 0) {
    imported.sheet = { ...imported.sheet, summaryFields: extracted.summaryFields };
  }

  let translated = 0;
  let untranslated = 0;
  if (formulas > 0) {
    const colMap = new Map<number, string>();
    const colByIdx = imported.columnByIndex ?? new Map();
    for (const [idx, col] of colByIdx) colMap.set(idx, col.name);

    const bodyStart = hasHeader ? 1 : 0;
    const rowMap = new Map<number, number>();
    const bodyIndices = imported.bodyRowIndices ?? imported.sheet.rows.map((_, i) => i);
    bodyIndices.forEach((bodyIdx, seqIdx) => {
      const exRow = rowNumbers[bodyStart + bodyIdx] ?? bodyStart + bodyIdx + 1;
      rowMap.set(exRow, seqIdx + 1);
    });

    const sheetMap: A1SheetMap = {
      canonicalSheetName: imported.sheet.name,
      colMap,
      rowMap,
      rowCount: imported.sheet.rows.length,
      ...(extracted.preambleScalars.size > 0 ? { preambleScalars: extracted.preambleScalars } : {}),
    };
    const sheetsByLowerName = new Map([[imported.sheet.name.trim().toLowerCase(), sheetMap]]);

    const nextRows = imported.sheet.rows.map((row, seqIdx) => {
      const bodyIdx = bodyIndices[seqIdx]!;
      const fRow = formulaGrid[bodyStart + bodyIdx] ?? [];
      const exRow = rowNumbers[bodyStart + bodyIdx] ?? bodyStart + bodyIdx + 1;
      let cells: Record<string, unknown> | null = null;
      for (let ci = 0; ci < fRow.length; ci++) {
        const rawF = fRow[ci];
        if (!rawF) continue;
        const col = colByIdx.get(ci);
        if (!preserveFormulas || !col || col.system) {
          untranslated++;
          continue;
        }
        const tr = translateA1FormulaToSequence(rawF, {
          excelRow: exRow,
          current: sheetMap,
          sheetsByLowerName,
        });
        if (tr.ok) {
          if (!cells) cells = { ...row.cells };
          cells[col.id] = tr.formula;
          translated++;
        } else {
          untranslated++;
        }
      }
      return cells ? { ...row, cells: cells as typeof row.cells } : row;
    });

    if (preserveFormulas && extracted.preambleFormulas.length > 0 && imported.sheet.summaryFields) {
      const nextSummary = [...imported.sheet.summaryFields];
      for (const pf of extracted.preambleFormulas) {
        const tr = translateA1FormulaToSequence(pf.formula, {
          excelRow: pf.excelRow,
          current: sheetMap,
          sheetsByLowerName,
        });
        if (tr.ok && nextSummary[pf.fieldIndex]) {
          nextSummary[pf.fieldIndex] = { ...nextSummary[pf.fieldIndex]!, value: tr.formula };
          translated++;
        } else {
          untranslated++;
        }
      }
      imported.sheet = { ...imported.sheet, summaryFields: nextSummary };
    }

    if (translated > 0) {
      imported.sheet = { ...imported.sheet, rows: nextRows };
      rb.carried("Formulas", translated);
    }
    if (untranslated > 0) {
      rb.approximated(
        "formula",
        "Formulas arrive as the value they last produced. Nothing recalculates them here, and the schedule computes its own dates from logic.",
        untranslated,
      );
    }
  }

  return {
    sheet: imported.sheet,
    report: rb.build(imported.sheet.rows.length),
    mapping: imported.mapping,
  };
}

/** Import every worksheet tab in an `.xlsx` workbook as project sheets, preserving live formulas. */
export async function importProjectXlsx(
  bytes: Uint8Array,
  options: XlsxImportOptions = {},
): Promise<{ sheets: Sheet[]; sheetNames: string[]; report: FidelityReport; mappings: Mapping[] }> {
  const parse = options.parser ?? defaultParser;
  const zip = await readZip(bytes);
  const entries = listWorkbookSheets(zip, parse);
  if (entries.length === 0) throw new Error("That spreadsheet has no worksheet in it.");

  const strings = sharedStrings(zip, parse);
  const hasHeader = options.hasHeader ?? true;
  const preserveFormulas = options.preserveFormulas ?? true;
  const rb = new ReportBuilder("XLSX");
  const sheets: Sheet[] = [];
  const mappings: Mapping[] = [];
  let totalRows = 0;

  interface StagedTab {
    sheetIndex: number;
    formulaGrid: (string | null)[][];
    rowNumbers: number[];
    bodyRowIndices: number[];
    columnByIndex: Map<number, Sheet["columns"][number]>;
    sheetMap: A1SheetMap;
    preambleFormulas: { fieldIndex: number; excelRow: number; formula: string }[];
  }
  const staged: StagedTab[] = [];
  const sheetsByLowerName = new Map<string, A1SheetMap>();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    const xml = partText(zip, entry.part);
    if (!xml) continue;
    const rawParsed = parseSheetXml(xml, strings, parse);
    if (rawParsed.grid.length === 0) continue;

    const extracted = extractPreambleScalar(rawParsed, hasHeader);
    const scheduleMode =
      options.scheduleEnabled === undefined || options.scheduleEnabled === "auto"
        ? looksLikeScheduleSheet(extracted.grid, extracted.depths, hasHeader, options.mapping)
        : options.scheduleEnabled;

    const sheetLabel = entry.name ?? (i === 0 ? options.sheetName : undefined) ?? `Sheet ${sheets.length + 1}`;
    const sheetRb = new ReportBuilder("XLSX");
    const imported = importGrid(extracted.grid, {
      source: "XLSX",
      sheetName: sheetLabel,
      mapping: options.mapping,
      hasHeader,
      scheduleEnabled: scheduleMode,
      report: sheetRb,
      depths: hasHeader ? extracted.depths.slice(1) : extracted.depths,
    });

    const sheetWithSummary: Sheet =
      extracted.summaryFields.length > 0
        ? { ...imported.sheet, summaryFields: extracted.summaryFields }
        : imported.sheet;

    const colMap = new Map<number, string>();
    const colByIdx = imported.columnByIndex ?? new Map();
    for (const [idx, col] of colByIdx) colMap.set(idx, col.name);

    const bodyStart = hasHeader ? 1 : 0;
    const bodyIndices = imported.bodyRowIndices ?? sheetWithSummary.rows.map((_, idx) => idx);
    const rowMap = new Map<number, number>();
    bodyIndices.forEach((bodyIdx, seqIdx) => {
      const exRow = extracted.rowNumbers[bodyStart + bodyIdx] ?? bodyStart + bodyIdx + 1;
      rowMap.set(exRow, seqIdx + 1);
    });

    const sheetMap: A1SheetMap = {
      canonicalSheetName: sheetWithSummary.name,
      colMap,
      rowMap,
      rowCount: sheetWithSummary.rows.length,
      ...(extracted.preambleScalars.size > 0 ? { preambleScalars: extracted.preambleScalars } : {}),
    };
    sheetsByLowerName.set(sheetWithSummary.name.trim().toLowerCase(), sheetMap);

    const sheetIndex = sheets.length;
    sheets.push(sheetWithSummary);
    mappings.push(imported.mapping);
    staged.push({
      sheetIndex,
      formulaGrid: extracted.formulaGrid,
      rowNumbers: extracted.rowNumbers,
      bodyRowIndices: bodyIndices,
      columnByIndex: colByIdx,
      sheetMap,
      preambleFormulas: extracted.preambleFormulas,
    });

    totalRows += sheetWithSummary.rows.length;
    const rep = sheetRb.build(sheetWithSummary.rows.length);
    for (const item of rep.entries) {
      const label = entries.length > 1 ? `[${sheetWithSummary.name}] ${item.what}` : item.what;
      if (item.level === "carried") rb.carried(label, item.count);
      else if (item.level === "approximated") rb.approximated(label, item.detail ?? item.what, item.count);
      else if (item.level === "preserved") rb.preserved(label, item.detail ?? item.what, item.count);
      else rb.dropped(label, item.detail ?? item.what, item.count);
    }
  }

  if (sheets.length === 0) throw new Error("That spreadsheet's worksheets are empty.");

  // Pass 2: translate `<f>` formulas across all tabs now that every tab's column/row maps exist.
  let translatedFormulas = 0;
  let untranslatedFormulas = 0;
  const bodyStart = hasHeader ? 1 : 0;
  for (const tab of staged) {
    const sh = sheets[tab.sheetIndex]!;
    let changed = false;
    const nextRows = sh.rows.map((row, seqIdx) => {
      const bodyIdx = tab.bodyRowIndices[seqIdx]!;
      const fRow = tab.formulaGrid[bodyStart + bodyIdx] ?? [];
      const exRow = tab.rowNumbers[bodyStart + bodyIdx] ?? bodyStart + bodyIdx + 1;
      let cells: Record<string, unknown> | null = null;
      for (let ci = 0; ci < fRow.length; ci++) {
        const rawF = fRow[ci];
        if (!rawF) continue;
        const col = tab.columnByIndex.get(ci);
        if (!preserveFormulas || !col || col.system) {
          untranslatedFormulas++;
          continue;
        }
        const tr = translateA1FormulaToSequence(rawF, {
          excelRow: exRow,
          current: tab.sheetMap,
          sheetsByLowerName,
        });
        if (tr.ok) {
          if (!cells) cells = { ...row.cells };
          cells[col.id] = tr.formula;
          translatedFormulas++;
          changed = true;
        } else {
          untranslatedFormulas++;
        }
      }
      return cells ? { ...row, cells: cells as typeof row.cells } : row;
    });
    let nextSummary = sh.summaryFields;
    if (preserveFormulas && tab.preambleFormulas.length > 0 && sh.summaryFields) {
      const updatedSummary = [...sh.summaryFields];
      let sumChanged = false;
      for (const pf of tab.preambleFormulas) {
        const tr = translateA1FormulaToSequence(pf.formula, {
          excelRow: pf.excelRow,
          current: tab.sheetMap,
          sheetsByLowerName,
        });
        if (tr.ok && updatedSummary[pf.fieldIndex]) {
          updatedSummary[pf.fieldIndex] = { ...updatedSummary[pf.fieldIndex]!, value: tr.formula };
          translatedFormulas++;
          sumChanged = true;
        } else {
          untranslatedFormulas++;
        }
      }
      if (sumChanged) {
        nextSummary = updatedSummary;
        changed = true;
      }
    }
    if (changed) {
      sheets[tab.sheetIndex] = { ...sh, rows: nextRows, ...(nextSummary ? { summaryFields: nextSummary } : {}) };
    }
  }

  if (translatedFormulas > 0) {
    rb.carried("Formulas", translatedFormulas);
  }
  if (untranslatedFormulas > 0) {
    rb.approximated(
      "formula",
      "Some formulas arrived as the value they last produced because they target schedule-computed fields or unsupported cell ranges.",
      untranslatedFormulas,
    );
  }
  rb.carried("Worksheets", sheets.length);

  return {
    sheets,
    sheetNames: sheets.map((s) => s.name),
    report: rb.build(totalRows),
    mappings,
  };
}
