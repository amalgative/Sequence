/**
 * CSV / TSV import — `spec.md` §17.1, ROADMAP 3.10.
 *
 * "A column mapper with type inference and a preview. Hierarchy detected from
 * leading indentation, from a WBS-code column, or from a nominated outline-level
 * column."
 *
 * The inference is a *proposal*, never a decision: `inferMapping` returns what it
 * thinks and the caller may overrule every entry before `importRows` runs. An
 * importer that guesses silently is one that puts a Cost column into Duration on
 * a Tuesday and nobody notices until the dates move.
 */

import { parseTsv } from "../../store/tsv";
import { isDerivedColumn } from "../../model/column";
import { encodeLink, parsePredecessorCell } from "../../model/predecessorCell";
import { readSplits } from "../../model/splitCell";
import { coerce } from "../../model/coerce";
import { createColumn, createPlainSheet, createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import type { Column, ColumnType, Row, ScheduleSystemColumn, Sheet } from "../../model";
import { ReportBuilder, type FidelityReport } from "../fidelity";

export type Target =
  | { kind: "name" }
  | { kind: "system"; system: ScheduleSystemColumn }
  | { kind: "new"; name: string; type: ColumnType }
  | { kind: "wbs" }
  | { kind: "outline" }
  | { kind: "skip"; reason?: string };

export type Mapping = Target[];

/** Header text → what it almost certainly is. Order matters: first match wins. */
const HEADERS: { test: RegExp; target: () => Target }[] = [
  { test: /^(task|activity)?\s*(name|description|title)$/i, target: () => ({ kind: "name" }) },
  { test: /^(wbs|wbs\s*code|outline\s*number)$/i, target: () => ({ kind: "wbs" }) },
  { test: /^(outline\s*level|level|indent)$/i, target: () => ({ kind: "outline" }) },
  { test: /^dur(ation)?$/i, target: () => ({ kind: "system", system: "duration" }) },
  { test: /^(start|start\s*date|early\s*start)$/i, target: () => ({ kind: "system", system: "start" }) },
  { test: /^(finish|end|finish\s*date|early\s*finish)$/i, target: () => ({ kind: "system", system: "finish" }) },
  { test: /^(pred(ecessors?)?|depends\s*on)$/i, target: () => ({ kind: "system", system: "predecessors" }) },
  { test: /^%?\s*complete$/i, target: () => ({ kind: "system", system: "percentCompleteDuration" }) },
  { test: /^(actual\s*start)$/i, target: () => ({ kind: "system", system: "actualStart" }) },
  { test: /^(actual\s*finish|actual\s*end)$/i, target: () => ({ kind: "system", system: "actualFinish" }) },
  { test: /^(total\s*float|total\s*slack|float|slack)$/i, target: () => ({ kind: "system", system: "totalFloat" }) },
  { test: /^(constraint\s*type|constraint)$/i, target: () => ({ kind: "system", system: "constraint" }) },
  { test: /^(constraint\s*date)$/i, target: () => ({ kind: "system", system: "constraintDate" }) },
  // §4.2's pauses — the column the CSV and XLSX exports write whenever a task is paused.
  { test: /^(splits|pauses)$/i, target: () => ({ kind: "system", system: "splits" }) },
];

/** Guess a column type from what the values actually look like. */
export function inferType(samples: string[]): ColumnType {
  const values = samples.map((s) => s.trim()).filter(Boolean);
  if (values.length === 0) return "text";
  const all = (type: ColumnType) => values.every((v) => coerce(v, { type } as Column).ok);
  // Order matters: "5" is a valid number AND a valid duration, and a bare number
  // is far more often a number. Duration only wins when a unit is present.
  if (values.every((v) => /^\d+(\.\d+)?\s*(d|ed|w|mo|h|days?|weeks?|hours?)$/i.test(v))) return "duration";
  if (all("checkbox") && values.some((v) => /^(y|n|yes|no|true|false)$/i.test(v))) return "checkbox";
  // Percent before number: "60%" fails a plain number parse, so without its own
  // test it falls through and gets caught by the dropdown heuristic below.
  if (values.some((v) => v.includes("%")) && all("percent")) return "percent";
  // Preserve leading-zero or space-separated identifier codes (e.g. CSI "03 30 00", item "01") as text.
  const looksLikeCode = (v: string) => /^0\d/.test(v) || /\d\s+\d/.test(v);
  if (all("number") && !values.some(looksLikeCode)) return "number";
  if (all("date")) return "date";
  // A small set of REPEATED strings is a dropdown, not free text, and getting
  // that right is what makes filtering and conditional formatting work later.
  // It needs real evidence though: at two samples every column looks repetitive,
  // which is how a Cost column of "100, TBC" briefly became a dropdown.
  const distinct = new Set(values.map((v) => v.toLowerCase()));
  if (values.length >= 4 && distinct.size <= values.length / 2 && distinct.size <= 12) {
    return "dropdown";
  }
  return "text";
}

export function inferMapping(header: string[], sample: string[][]): Mapping {
  return header.map((h, i) => {
    const known = HEADERS.find((m) => m.test.test(h.trim()));
    if (known) return known.target();
    if (!h.trim()) return { kind: "skip", reason: "no header" };
    const samples = sample.map((r) => r[i] ?? "");
    return { kind: "new", name: h.trim(), type: inferType(samples) };
  });
}

export interface CsvImportOptions {
  /** Defaults to the inferred mapping. */
  mapping?: Mapping;
  /** Treat the first line as headers. */
  hasHeader?: boolean;
  sheetName?: string;
}

/** A `1.2.3` WBS code → depth. `1` is depth 0. */
function depthOfWbs(code: string): number {
  return code.trim().split(".").filter(Boolean).length - 1;
}

export interface GridImportOptions extends CsvImportOptions {
  /** What the fidelity report calls the format it came from. */
  source: string;
  /**
   * Per-row depth the SOURCE states natively, aligned to the BODY rows — i.e.
   * after the header is removed, and including any blank rows, so index `n`
   * here is index `n` there.
   *
   * ⚠⚠ **For a format that carries real hierarchy, which delimited text does
   * not.** XLSX has `outlineLevel` on the row element, and it is strictly
   * better than anything inferred: the WBS-code and leading-whitespace rules
   * below are what you fall back to when the file has nothing else. A `null`
   * entry means "this row said nothing", and the inferred depth stands.
   */
  depths?: (number | null)[];
  /**
   * A builder to fill instead of making one.
   *
   * ⚠ So a caller that understands the CONTAINER can add what only it knows —
   * XLSX drops formulas, styling and every sheet after the first, and none of
   * that is visible from a grid of strings. The EXPORTERS already take a
   * builder for the same reason (`export/csv.ts`), and a report assembled
   * outside the code that made the decisions is free to drift from it.
   */
  report?: ReportBuilder;
  /**
   * When `false`, creates a plain non-schedule table (`scheduleEnabled: false`) using
   * only the imported columns rather than adding schedule system columns. Defaults to `true`.
   */
  scheduleEnabled?: boolean;
}

/**
 * ⚠⚠ **The grid path, extracted so a SECOND format does not grow a second copy
 * of it.** Column mapping, type inference, the WBS and indent hierarchy rules,
 * the predecessor hold-back, the derived-column refusal and every fidelity
 * entry live here and are shared. `io/export/csv.ts`'s header records the same
 * reasoning from the writing side: a fourth copy of "what does this column
 * mean" is how a client's spreadsheet comes to disagree with the screen.
 *
 * ⚠ `importDelimited` is now a wrapper that turns text into a grid. Everything
 * it used to do is below, unchanged.
 */
export function importDelimited(
  text: string,
  options: CsvImportOptions = {},
): { sheet: Sheet; report: FidelityReport; mapping: Mapping } {
  const source = text.includes("\t") ? "TSV" : "CSV";
  const raw = parseTsv(text.includes("\t") ? text : commasToTabs(text));
  return importGrid(raw, { ...options, source });
}

/**
 * A CSV's delimiters as tabs, for `parseTsv` — **only the commas OUTSIDE quotes**.
 *
 * ⛔ It was `text.replace(/,/g, "\t")`, which turned the comma inside a quoted field into a tab
 * too: "Excavate, north" imported as `Excavate<TAB> north`, a predecessor cell such as `"1FS, 2FS"`
 * came back mangled, and a Splits cell holding two pauses (`1d after 1d, 1d after 3d` — the export
 * quotes it) came back unreadable. Found 2026-10-18 on the round trip of a split task through CSV;
 * the fix also went to 0.6.4.
 * ⚠ A quote toggles the state and a doubled quote toggles it twice, which is exactly RFC 4180's
 * escaped quote — so no lookahead is needed; `parseTsv` undoubles it afterwards.
 */
export function commasToTabs(text: string): string {
  let out = "";
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    out += c === "," && !quoted ? "\t" : c;
  }
  return out;
}

export function importGrid(
  raw: string[][],
  options: GridImportOptions,
): {
  sheet: Sheet;
  report: FidelityReport;
  mapping: Mapping;
  /** Map from 0-based `raw` column index to created/matched Sequence `Column`. */
  columnByIndex?: Map<number, Column>;
  /** 0-based index in `body` for each surviving imported row in `sheet.rows`. */
  bodyRowIndices?: number[];
} {
  const rb = options.report ?? new ReportBuilder(options.source);
  const hasHeader = options.hasHeader ?? true;
  const header = hasHeader ? raw[0] : raw[0].map((_, i) => `Column ${i + 1}`);
  const body = hasHeader ? raw.slice(1) : raw;
  const scheduleMode = options.scheduleEnabled ?? true;
  const mapping = options.mapping ?? inferMapping(header, body.slice(0, 20));

  const columnByIndex = new Map<number, Column>();
  let sheet: Sheet;
  let nameColId: Column["id"];
  const extra = new Map<number, Column>();

  if (scheduleMode) {
    sheet = createScheduleSheet(options.sheetName ?? "Imported schedule");
    nameColId = sheet.columns[0].id;
    mapping.forEach((target, i) => {
      if (target.kind === "name") {
        columnByIndex.set(i, sheet.columns[0]!);
      } else if (target.kind === "system") {
        const sys = sheet.columns.find((c) => c.system === target.system);
        if (sys) columnByIndex.set(i, sys);
      } else if (target.kind === "new") {
        const col = createColumn(target.name, target.type);
        extra.set(i, col);
        columnByIndex.set(i, col);
        rb.carried(`column "${target.name}"`);
      } else if (target.kind === "skip") {
        rb.dropped(`column ${i + 1}`, target.reason ?? "not mapped to anything");
      }
    });
  } else {
    // Plain non-schedule table: keep every header as its own typed column, in sheet order.
    const plainCols: Column[] = [];
    const usedNames = new Map<string, number>();
    const uniqueColName = (rawName: string, idx: number): string => {
      const base = rawName.trim() || `Column ${idx + 1}`;
      const lower = base.toLowerCase();
      const seen = usedNames.get(lower) ?? 0;
      usedNames.set(lower, seen + 1);
      return seen === 0 ? base : `${base} (${seen + 1})`;
    };
    const samples = body.slice(0, 20);
    header.forEach((h, i) => {
      const colName = uniqueColName(h, i);
      const colType = i === 0 && !samples.every((r) => (r[i] ?? "").trim() !== "" && Number.isFinite(Number(r[i])))
        ? "text"
        : inferType(samples.map((r) => r[i] ?? ""));
      const col = createColumn(colName, colType);
      plainCols.push(col);
      extra.set(i, col);
      columnByIndex.set(i, col);
      rb.carried(`column "${colName}"`);
    });
    sheet = createPlainSheet(options.sheetName ?? "Imported table", plainCols);
    nameColId = sheet.columns[0].id;
  }
  const systemId = (s: ScheduleSystemColumn) => sheet.columns.find((c) => c.system === s)?.id;

  const rows: Row[] = [];
  const bodyRowIndices: number[] = [];
  const depths: number[] = [];
  /**
   * The running sibling key (`plan.md` D14).
   *
   * ⚠ **Assigned by POSITION while the list is built, and that stays correct through
   * the re-parent pass below**: rows keep their relative array order, so keys still
   * increase within every group they end up in. ⚠ Linear on purpose — `appendRow`
   * re-scans the rows built so far to find the end of a sibling group, which an
   * import of ten thousand rows cannot afford.
   */
  let prevOrder: string | null = null;
  /** Predecessor text held back until every row has an id — see below. */
  const pending: { index: number; text: string; line: number }[] = [];
  /** Computed columns the file carried, reported once rather than per row. */
  const derivedSeen = new Set<string>();
  /** Rows whose Splits column held pauses that read. */
  let splitRows = 0;

  body.forEach((line, n) => {
    if (line.every((c) => !c.trim())) return;
    const cells: Record<string, unknown> = {};
    let depth = 0;
    let sawDepth = false;

    if (!scheduleMode) {
      header.forEach((_, i) => {
        const col = extra.get(i);
        const value = line[i] ?? "";
        if (!col || !value.trim()) return;
        const r = coerce(value, col);
        if (r.ok) cells[col.id] = r.value;
        else {
          cells[col.id] = value;
          rb.preserved(col.name, `"${value}" kept as text: ${r.reason}`);
        }
      });
    } else {
      mapping.forEach((target, i) => {
      const value = line[i] ?? "";
      switch (target.kind) {
        case "name": {
          // Leading whitespace is hierarchy when nothing else states it (§17.1).
          const indent = /^(\s*)/.exec(value)?.[1] ?? "";
          if (!sawDepth && indent) {
            depth = indent.includes("\t") ? indent.length : Math.floor(indent.length / 2);
          }
          cells[nameColId] = value.trim();
          return;
        }
        case "wbs":
          if (value.trim()) {
            depth = depthOfWbs(value);
            sawDepth = true;
          }
          return;
        case "outline":
          if (value.trim()) {
            depth = Math.max(0, Number(value) - 1);
            sawDepth = true;
          }
          return;
        case "system": {
          const id = systemId(target.system);
          if (!id) return;
          const col = sheet.columns.find((c) => c.id === id)!;
          if (!value.trim()) return;
          /**
           * ⚠ **Logic is stashed, not stored** — invariant 7: "predecessor
           * cells display row NUMBERS and store IDS". `coerce` accepts any
           * string for this column, so the raw "3" used to land in the cell,
           * `readLinks` returned NOTHING for it, and the import produced a
           * programme with no dependencies at all while the report said the
           * logic had been read. Row numbers only mean something against THIS
           * file's order, which is why they are resolved to ids below, once
           * every row exists.
           */
          if (target.system === "predecessors") {
            pending.push({ index: rows.length, text: value, line: n + (hasHeader ? 2 : 1) });
            return;
          }
          /**
           * ⚠ **A computed column is never written to the authored record** —
           * invariant 2 and A5. A delimited export from an established CPM scheduler carries Start,
           * Finish and Total Float as columns, and writing them here would store
           * values the engine recomputes and ignores: inert on arrival, and
           * stale the moment anything moves.
           *
           * ⚠ `scheduleXml` gets this right and says why — it imports a Schedule XML file's dates
           * only for a task flagged `Manual`, where the date genuinely IS
           * authored (§4.6), and sets `scheduling: manual` alongside. A
           * delimited file carries no such flag, so there is nothing to import
           * them AS. Dropped and reported (§17.3) rather than stored silently.
           */
          if (isDerivedColumn(col)) {
            derivedSeen.add(col.name);
            return;
          }
          /**
           * §4.2's pauses, READ rather than taken as any text: an unreadable cell is an error on
           * the sheet (the task's pauses do nothing until it is fixed), so it is refused here by
           * line, where the person can still see which one it was.
           */
          if (target.system === "splits") {
            const read = readSplits(value.trim());
            if ("error" in read) rb.failed(n + (hasHeader ? 2 : 1), `${col.name}: ${read.error}`);
            else if (read.splits.length) {
              cells[id] = value.trim();
              splitRows++;
            }
            return;
          }
          const r = coerce(value, col);
          if (r.ok) {
            cells[id] = r.value;
            if (r.note) rb.approximated(col.name, r.note);
          } else {
            rb.failed(n + (hasHeader ? 2 : 1), `${col.name}: ${r.reason}`);
          }
          return;
        }
        case "new": {
          const col = extra.get(i);
          if (!col || !value.trim()) return;
          const r = coerce(value, col);
          if (r.ok) cells[col.id] = r.value;
          else {
            // Keep it as text rather than losing it — §17.3's "preserved".
            cells[col.id] = value;
            rb.preserved(col.name, `"${value}" kept as text: ${r.reason}`);
          }
          return;
        }
      }
    });
    }

    prevOrder = orderBetween(prevOrder, null);
    rows.push(createRow(cells, null, prevOrder));
    bodyRowIndices.push(n);
    // ⚠ A depth the FILE stated beats one this function inferred — see
    // `GridImportOptions.depths`. `null` and `undefined` both mean "it said
    // nothing", so `??` is the right operator and `||` would swallow depth 0.
    depths.push(options.depths?.[n] ?? depth);
  });

  // Re-parent from the depths, once all rows exist.
  const stack: string[] = [];
  rows.forEach((row, i) => {
    const d = depths[i];
    stack.length = Math.min(stack.length, d);
    row.parentId = (d > 0 ? (stack[d - 1] ?? null) : null) as Row["parentId"];
    stack[d] = row.id;
  });
  if (depths.some((d) => d > 0)) rb.carried("hierarchy", depths.filter((d) => d > 0).length);

  /**
   * §17.1's logic, resolved to IDS now that every row has one.
   *
   * ⚠ **This used to store the raw text and call it "approximated".** `coerce`
   * accepts any string for a predecessors column, so "3" landed in the cell,
   * `readLinks` returned nothing for it, and the sheet scheduled with NO
   * dependencies — while the report told the reader the logic had been read as
   * row numbers and to check it. A note that says "approximately imported"
   * about something not imported at all is worse than silence: it is the
   * misreport this product keeps finding, in the place where it costs a
   * critical path.
   *
   * ⚠ Row numbers are only meaningful against THIS file's order — which is
   * exactly why they are converted to ids here rather than kept. `1` means the
   * first row of the file, and it goes on meaning that row after any later
   * reorder (invariant 7).
   */
  const predId = systemId("predecessors");
  if (predId && pending.length) {
    const rowIds = rows.map((r) => r.id);
    let carried = 0;
    for (const { index, text, line } of pending) {
      const row = rows[index];
      if (!row) continue;
      const { links, errors } = parsePredecessorCell(text, rowIds, row.id);
      // Invariant 8 — a link that could not be resolved is reported per line,
      // not dropped into the same "approximated" sentence as the ones that worked.
      for (const e of errors) rb.failed(line, `Predecessors: ${e}`);
      if (links.length) {
        row.cells[predId] = links.map(encodeLink);
        carried += links.length;
      }
    }
    if (carried) rb.carried("relationship", carried);
  }

  // Reported ONCE for the column, not once per row: a 400-row file would
  // otherwise bury its real failures under 400 identical notes (invariant 8's
  // spirit — say what was dropped, readably).
  for (const name of derivedSeen) {
    // ⚠ `plan.md` A5 is why: a derived column is recomputed on open, so a stored
    // value would be read by nothing. The DECISION ID belonged in this comment
    // and was in the sentence below, shown to whoever ran the import — caught by
    // `productCopy.test.ts` the first time it walked these fragments, and missed
    // by the sweep that found the other ten because that sweep looked for `§`
    // and backticks and a decision id is neither.
    rb.dropped(
      name,
      "computed from duration and logic — recalculated on open, so importing it would store a value nothing reads",
    );
  }

  if (splitRows) rb.carried("split task", splitRows);
  rb.carried("rows", rows.length);
  return {
    sheet: { ...sheet, columns: scheduleMode ? [...sheet.columns, ...extra.values()] : sheet.columns, rows },
    report: rb.build(rows.length),
    mapping,
    columnByIndex,
    bodyRowIndices,
  };
}
