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
import { importGrid, type Mapping } from "./csv";
import { ReportBuilder } from "../fidelity";
import type { Sheet } from "../../model";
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
}

function parseSheetXml(
  xml: string,
  strings: string[],
  parse: XmlParser,
): { grid: string[][]; depths: (number | null)[]; formulas: number } {
  const doc = parse(xml);
  const grid: string[][] = [];
  const depths: (number | null)[] = [];
  let formulas = 0;

  for (const rowEl of tags(doc, "row")) {
    const cells: string[] = [];
    for (const c of tags(rowEl, "c")) {
      const ref = c.getAttribute("r") ?? "";
      const type = c.getAttribute("t");
      if (tags(c, "f").length) formulas++;
      let text = "";
      if (type === "inlineStr") {
        text = tags(c, "t")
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
      while (cells.length < at) cells.push("");
      cells[at] = text;
    }
    grid.push(cells);
    const level = rowEl.getAttribute("outlineLevel");
    depths.push(level === null ? null : Math.max(0, Number(level)));
  }

  return { grid, depths, formulas };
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
  depths: (number | null)[];
  /** Every part name in the package, so the caller can report what it left. */
  zipNames: string[];
  /** How many cells carried a formula — reported, never evaluated. */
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

export async function importXlsx(
  bytes: Uint8Array,
  options: XlsxImportOptions = {},
): Promise<{ sheet: Sheet; report: FidelityReport; mapping: Mapping }> {
  const { grid, depths, zipNames, formulas } = await xlsxGrid(bytes, options);
  if (grid.length === 0) throw new Error("That spreadsheet's first sheet is empty.");

  const hasHeader = options.hasHeader ?? true;

  /**
   * §17.3 — facts about the CONTAINER, recorded where the container is
   * understood.
   *
   * ⚠⚠ **`importGrid` reports what the COLUMNS did; only this file knows what
   * the WORKBOOK dropped.** A grid of strings cannot see a formula, a second
   * sheet or a chart, so an import that said nothing about them would produce a
   * sheet that looks complete — which is precisely what §17.3 exists to prevent.
   */
  const rb = new ReportBuilder("XLSX");

  const sheets = [...zipNames].filter((n) => n.startsWith("xl/worksheets/") && n.endsWith(".xml"));
  if (sheets.length > 1) {
    rb.dropped(
      "worksheet",
      `Only the first sheet is imported. The workbook has ${sheets.length}; open the others separately if you need them.`,
      sheets.length - 1,
    );
  }
  if (formulas > 0) {
    /**
     * ⚠ APPROXIMATED, not dropped, and the distinction is real: the VALUE the
     * formula last produced is what lands, so nothing is missing from the sheet
     * — it simply stops recalculating. `export/xlsx.ts` refuses to WRITE
     * formulas for the mirror-image reason, and says so in its own header.
     */
    rb.approximated(
      "formula",
      "Formulas arrive as the value they last produced. Nothing recalculates them here, and the schedule computes its own dates from logic.",
      formulas,
    );
  }

  return importGrid(grid, {
    source: "XLSX",
    sheetName: options.sheetName,
    mapping: options.mapping,
    hasHeader,
    report: rb,
    /**
     * ⚠ Aligned to the BODY rows, so the header's own depth is dropped — see
     * `GridImportOptions.depths`. Off by one here would parent every row under
     * the one above it, which reads as a plausible programme.
     */
    depths: hasHeader ? depths.slice(1) : depths,
  });
}

/** Import every worksheet tab in an `.xlsx` workbook as project sheets. */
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
  const rb = new ReportBuilder("XLSX");
  const sheets: Sheet[] = [];
  const mappings: Mapping[] = [];
  let totalRows = 0;
  let totalFormulas = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    const xml = partText(zip, entry.part);
    if (!xml) continue;
    const { grid, depths, formulas } = parseSheetXml(xml, strings, parse);
    if (grid.length === 0) continue;
    totalFormulas += formulas;
    const sheetLabel = entry.name ?? (i === 0 ? options.sheetName : undefined) ?? `Sheet ${sheets.length + 1}`;
    const sheetRb = new ReportBuilder("XLSX");
    const imported = importGrid(grid, {
      source: "XLSX",
      sheetName: sheetLabel,
      mapping: options.mapping,
      hasHeader,
      report: sheetRb,
      depths: hasHeader ? depths.slice(1) : depths,
    });
    sheets.push(imported.sheet);
    mappings.push(imported.mapping);
    totalRows += imported.sheet.rows.length;
    const rep = sheetRb.build(imported.sheet.rows.length);
    for (const item of rep.entries) {
      const label = entries.length > 1 ? `[${imported.sheet.name}] ${item.what}` : item.what;
      if (item.level === "carried") rb.carried(label, item.count);
      else if (item.level === "approximated") rb.approximated(label, item.detail ?? item.what, item.count);
      else if (item.level === "preserved") rb.preserved(label, item.detail ?? item.what, item.count);
      else rb.dropped(label, item.detail ?? item.what, item.count);
    }
  }

  if (sheets.length === 0) throw new Error("That spreadsheet's worksheets are empty.");

  if (totalFormulas > 0) {
    rb.approximated(
      "formula",
      "Formulas arrive as the value they last produced. Nothing recalculates them here, and the schedule computes its own dates from logic.",
      totalFormulas,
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
