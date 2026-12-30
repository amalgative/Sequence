/**
 * Bidirectional OOXML A1 spreadsheet formula <-> Sequence formula translation.
 *
 * Pure `model/` module (imports nothing outside `model/`) so both `io/` and
 * `engine/` can share one translation rule without violating `architecture.test.ts`.
 */

import type { Sheet } from "./sheet";

export interface A1SheetMap {
  /** Canonical tab name as stored in Sequence (`sheet.name`). */
  readonly canonicalSheetName: string;
  /** 0-based OOXML column index -> Sequence column name. */
  readonly colMap: ReadonlyMap<number, string>;
  /** 1-based OOXML row number -> 1-based Sequence body row index. */
  readonly rowMap: ReadonlyMap<number, number>;
  /** Total Sequence body rows on this sheet. */
  readonly rowCount: number;
  /** Optional preamble scalar map: e.g. `"B1"` -> `"[Estimator Baseline]#"` or numeric literal. */
  readonly preambleScalars?: ReadonlyMap<string, string>;
}

export interface A1ToSequenceContext {
  /** 1-based OOXML row number of the formula cell being translated. */
  readonly excelRow: number;
  /** Current sheet's mapping. */
  readonly current: A1SheetMap;
  /** Lowercased tab name -> sheet mapping for cross-sheet references. */
  readonly sheetsByLowerName: ReadonlyMap<string, A1SheetMap>;
}

export type FormulaTranslationResult =
  | { readonly ok: true; readonly formula: string }
  | { readonly ok: false; readonly reason: string };

/** `A` -> 0, `B` -> 1, `Z` -> 25, `AA` -> 26. */
export function a1ColToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

/** 0 -> `A`, 1 -> `B`, 26 -> `AA`. */
export function indexToA1Col(col: number): string {
  let s = "";
  for (let n = col + 1; n > 0; ) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function formatSheetPrefix(name: string): string {
  const s = name.trim();
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(s) ? s : `'${s}'`;
}

function formatA1SheetPrefix(name: string): string {
  const s = name.trim();
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`;
}

/**
 * Translate an OOXML `<f>` A1 spreadsheet formula (without leading `=`) into a
 * Sequence formula string (with leading `=`).
 */
export function translateA1FormulaToSequence(
  rawFormula: string,
  ctx: A1ToSequenceContext,
): FormulaTranslationResult {
  const src = rawFormula.trim().replace(/^=/, "");
  if (!src) return { ok: false, reason: "empty formula" };

  let out = "";
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;

    // Preserve double-quoted string literals verbatim.
    if (ch === '"') {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === '"' && src[j + 1] === '"') {
          j += 2;
        } else if (src[j] === '"') {
          j += 1;
          break;
        } else {
          j += 1;
        }
      }
      out += src.slice(i, j);
      i = j;
      continue;
    }

    // 1. Cross-sheet reference: `'Sheet Name'!$A$1:$A$5` or `Sheet!B2`
    const crossMatch =
      /^(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?/.exec(
        src.slice(i),
      );
    if (crossMatch) {
      const sheetNameRaw = (crossMatch[1]?.replace(/''/g, "'") ?? crossMatch[2] ?? "").trim();
      const target = ctx.sheetsByLowerName.get(sheetNameRaw.toLowerCase());
      if (!target) {
        return { ok: false, reason: `unknown sheet "${sheetNameRaw}"` };
      }
      const c1 = a1ColToIndex(crossMatch[3]!);
      const r1 = Number(crossMatch[4]!);
      const sheetPrefix = formatSheetPrefix(target.canonicalSheetName);

      if (!crossMatch[5] && !crossMatch[6]) {
        const scalarKey = `${crossMatch[3]!.toUpperCase()}${r1}`;
        const preambleRef = target.preambleScalars?.get(scalarKey);
        if (preambleRef) {
          out += preambleRef.startsWith("[") ? `${sheetPrefix}!${preambleRef}` : preambleRef;
          i += crossMatch[0].length;
          continue;
        }
      }

      const colName1 = target.colMap.get(c1);
      if (!colName1) return { ok: false, reason: `unmapped column ${crossMatch[3]!} on "${sheetNameRaw}"` };

      if (crossMatch[5] && crossMatch[6]) {
        const c2 = a1ColToIndex(crossMatch[5]);
        const r2 = Number(crossMatch[6]);
        if (c1 !== c2) {
          return { ok: false, reason: `multi-column range ${crossMatch[3]!}${r1}:${crossMatch[5]}${r2}` };
        }
        const seq1 = target.rowMap.get(r1);
        const seq2 = target.rowMap.get(r2);
        if (seq1 === undefined || seq2 === undefined) {
          return { ok: false, reason: `unmapped row range ${r1}:${r2} on "${sheetNameRaw}"` };
        }
        const lo = Math.min(seq1, seq2);
        const hi = Math.max(seq1, seq2);
        out +=
          lo === 1 && hi === target.rowCount
            ? `${sheetPrefix}![${colName1}]`
            : `SLICE(${sheetPrefix}![${colName1}], ${lo}, ${hi})`;
      } else {
        const seq1 = target.rowMap.get(r1);
        if (seq1 === undefined) {
          return { ok: false, reason: `unmapped row ${r1} on "${sheetNameRaw}"` };
        }
        out += `INDEX(${sheetPrefix}![${colName1}], ${seq1})`;
      }
      i += crossMatch[0].length;
      continue;
    }

    // 2. Same-sheet cell or single-column range: `$D$2:$D$5` or `D2`
    // Ensure we are not in the middle of an identifier (like `LOG10(` or `A1B`).
    const prev = i > 0 ? src[i - 1]! : "";
    const boundaryBefore = !/[A-Za-z0-9_.]/.test(prev);
    if (boundaryBefore) {
      const localMatch =
        /^\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?(?![A-Za-z0-9_(])/.exec(
          src.slice(i),
        );
      if (localMatch) {
        const c1 = a1ColToIndex(localMatch[1]!);
        const r1 = Number(localMatch[2]!);
        if (localMatch[3] && localMatch[4]) {
          const c2 = a1ColToIndex(localMatch[3]);
          const r2 = Number(localMatch[4]);
          if (c1 !== c2) {
            return { ok: false, reason: `multi-column range ${localMatch[0]}` };
          }
          const colName = ctx.current.colMap.get(c1);
          if (!colName) return { ok: false, reason: `unmapped column ${localMatch[1]!}` };
          const seq1 = ctx.current.rowMap.get(r1);
          const seq2 = ctx.current.rowMap.get(r2);
          if (seq1 === undefined || seq2 === undefined) {
            return { ok: false, reason: `unmapped row range ${r1}:${r2}` };
          }
          const lo = Math.min(seq1, seq2);
          const hi = Math.max(seq1, seq2);
          out += `SLICE(ALL([${colName}]), ${lo}, ${hi})`;
        } else {
          const scalarKey = `${localMatch[1]!.toUpperCase()}${r1}`;
          const preambleRef = ctx.current.preambleScalars?.get(scalarKey);
          if (preambleRef) {
            out += preambleRef;
          } else {
            const colName = ctx.current.colMap.get(c1);
            if (!colName) return { ok: false, reason: `unmapped column ${localMatch[1]!}` };
            if (r1 === ctx.excelRow) {
              out += `[${colName}]@row`;
            } else {
              const seq1 = ctx.current.rowMap.get(r1);
              if (seq1 === undefined) {
                return { ok: false, reason: `unmapped row ${r1}` };
              }
              out += `INDEX(ALL([${colName}]), ${seq1})`;
            }
          }
        }
        i += localMatch[0].length;
        continue;
      }
    }

    // Preserve single-quoted strings if not a sheet reference.
    if (ch === "'") {
      const end = src.indexOf("'", i + 1);
      if (end > i) {
        out += src.slice(i, end + 1);
        i = end + 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return { ok: true, formula: `=${out}` };
}

export interface SequenceToA1SheetInfo {
  readonly tabName: string;
  readonly rowCount: number;
  /** 1-based OOXML row number of the table header row (1 when no summary preamble, `S + 2` with `S` summary rows). */
  readonly headerExcelRow: number;
  /** Lowercased column name -> A1 column letter (e.g. `"cost"` -> `"C"`). */
  readonly colLetterByLowerName: ReadonlyMap<string, string>;
  /** Lowercased summary field name -> resolved scalar value literal (fallback when no preamble is emitted). */
  readonly summaryLiteralByLowerName: ReadonlyMap<string, string>;
  /** Lowercased summary field name -> absolute A1 coordinate (`"$B$1"`) when summary preamble rows are emitted. */
  readonly summaryRefByLowerName: ReadonlyMap<string, string>;
}

export interface SequenceToA1Context {
  /** 1-based OOXML row number of the cell being exported (`rowIndex + 2`). */
  readonly excelRow: number;
  readonly current: SequenceToA1SheetInfo;
  readonly sheetsByLowerName: ReadonlyMap<string, SequenceToA1SheetInfo>;
  /** Optional contiguous 1-based OOXML row span `[startRow, endRow]` for direct children of this row. */
  readonly childrenSpan?: readonly [number, number] | null;
  /** Optional contiguous 1-based OOXML row span `[startRow, endRow]` for descendants of this row. */
  readonly descendantsSpan?: readonly [number, number] | null;
}

function formatSummaryLiteral(val: string | number | boolean | null | undefined): string {
  if (typeof val === "number" && Number.isFinite(val)) return String(val);
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  if (val === null || val === undefined || val === "") return "0";
  const n = Number(val);
  if (Number.isFinite(n)) return String(n);
  return `"${String(val).replace(/"/g, '""')}"`;
}

/** Build a `SequenceToA1SheetInfo` lookup from a Sequence `Sheet`. */
export function buildSequenceToA1SheetInfo(
  sheet: Sheet,
  tabName: string,
  exportedColumns: readonly { id: string; name: string }[],
  colOffset: number,
  summaryValues?: ReadonlyMap<string, string | number | boolean | null>,
  emitSummaryPreamble = false,
): SequenceToA1SheetInfo {
  const colLetterByLowerName = new Map<string, string>();
  exportedColumns.forEach((c, idx) => {
    colLetterByLowerName.set(c.name.trim().toLowerCase(), indexToA1Col(idx + colOffset));
  });
  const summaryFields = sheet.summaryFields ?? [];
  const hasPreamble = emitSummaryPreamble && summaryFields.length > 0;
  const headerExcelRow = hasPreamble ? summaryFields.length + 2 : 1;
  const summaryLiteralByLowerName = new Map<string, string>();
  const summaryRefByLowerName = new Map<string, string>();
  summaryFields.forEach((f, idx) => {
    const lower = f.name.trim().toLowerCase();
    const resolved = summaryValues?.has(f.id) ? summaryValues.get(f.id) : f.value;
    if (typeof resolved === "string" && resolved.trimStart().startsWith("=")) {
      summaryLiteralByLowerName.set(lower, "0");
    } else {
      summaryLiteralByLowerName.set(lower, formatSummaryLiteral(resolved));
    }
    if (hasPreamble) {
      summaryRefByLowerName.set(lower, `$B$${idx + 1}`);
    }
  });
  return {
    tabName,
    rowCount: sheet.rows.length,
    headerExcelRow,
    colLetterByLowerName,
    summaryLiteralByLowerName,
    summaryRefByLowerName,
  };
}

/**
 * Translate a Sequence formula (`=...`) into an OOXML `<f>` A1 expression (without leading `=`).
 * Returns `{ ok: false }` for Sequence-only constructs (e.g. `WORKDAY`, `NETWORKDAYS`, `PARENT`,
 * `ANCESTORS`, `CLAMP`, or non-contiguous hierarchy spans) so the exporter falls back cleanly to
 * the cached value.
 */
export function translateSequenceFormulaToA1(
  seqFormula: string,
  ctx: SequenceToA1Context,
): { readonly ok: true; readonly a1: string } | { readonly ok: false; readonly reason: string } {
  const src = seqFormula.trim().replace(/^=/, "");
  if (!src) return { ok: false, reason: "empty" };

  // Refuse Sequence-specific calendar/hierarchy functions that have no exact A1 equivalent.
  if (/\b(WORKDAY|NETWORKDAYS|PARENT|ANCESTORS|CLAMP|COALESCE)\s*\(/i.test(src)) {
    return { ok: false, reason: "Sequence-specific function" };
  }

  let work = src;
  // Normalize `AVG(` -> `AVERAGE(` for OOXML compatibility.
  work = work.replace(/\bAVG\s*\(/gi, "AVERAGE(");

  // 1. `SLICE(ALL([Col]), a, b)` -> `ColLetter(headerRow+a):ColLetter(headerRow+b)`
  let failed: string | null = null;
  work = work.replace(
    /\bSLICE\s*\(\s*ALL\s*\(\s*\[([^\]]+)\]\s*\)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gi,
    (_m, colName: string, a: string, b: string) => {
      const letter = ctx.current.colLetterByLowerName.get(colName.trim().toLowerCase());
      if (!letter) {
        failed = `unknown column ${colName}`;
        return _m;
      }
      return `${letter}${ctx.current.headerExcelRow + Number(a)}:${letter}${ctx.current.headerExcelRow + Number(b)}`;
    },
  );
  if (failed) return { ok: false, reason: failed };

  // 2. `SLICE('Sheet'![Col], a, b)` or `SLICE(Sheet![Col], a, b)`
  work = work.replace(
    /\bSLICE\s*\(\s*(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_.]*))!\[([^\]]+)\]\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gi,
    (_m, qSheet: string | undefined, uSheet: string | undefined, colName: string, a: string, b: string) => {
      const sName = (qSheet ?? uSheet ?? "").trim();
      const target = ctx.sheetsByLowerName.get(sName.toLowerCase());
      const letter = target?.colLetterByLowerName.get(colName.trim().toLowerCase());
      if (!target || !letter) {
        failed = `unknown cross-sheet slice ${sName}![${colName}]`;
        return _m;
      }
      return `${formatA1SheetPrefix(target.tabName)}!${letter}${target.headerExcelRow + Number(a)}:${letter}${target.headerExcelRow + Number(b)}`;
    },
  );
  if (failed) return { ok: false, reason: failed };

  // 3. `INDEX(ALL([Col]), k)` -> `ColLetter(headerRow+k)`
  work = work.replace(
    /\bINDEX\s*\(\s*ALL\s*\(\s*\[([^\]]+)\]\s*\)\s*,\s*(\d+)\s*\)/gi,
    (_m, colName: string, k: string) => {
      const letter = ctx.current.colLetterByLowerName.get(colName.trim().toLowerCase());
      if (!letter) {
        failed = `unknown column ${colName}`;
        return _m;
      }
      return `${letter}${ctx.current.headerExcelRow + Number(k)}`;
    },
  );
  if (failed) return { ok: false, reason: failed };

  // 4. `INDEX('Sheet'![Col], k)` or `INDEX(Sheet![Col], k)` -> `'Tab'!ColLetter(headerRow+k)`
  work = work.replace(
    /\bINDEX\s*\(\s*(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_.]*))!\[([^\]]+)\]\s*,\s*(\d+)\s*\)/gi,
    (_m, qSheet: string | undefined, uSheet: string | undefined, colName: string, k: string) => {
      const sName = (qSheet ?? uSheet ?? "").trim();
      const target = ctx.sheetsByLowerName.get(sName.toLowerCase());
      const letter = target?.colLetterByLowerName.get(colName.trim().toLowerCase());
      if (!target || !letter) {
        failed = `unknown cross-sheet index ${sName}![${colName}]`;
        return _m;
      }
      return `${formatA1SheetPrefix(target.tabName)}!${letter}${target.headerExcelRow + Number(k)}`;
    },
  );
  if (failed) return { ok: false, reason: failed };

  // 5. `CHILDREN([Col])` and `DESCENDANTS([Col])` when contiguous
  work = work.replace(/\b(CHILDREN|DESCENDANTS)\s*\(\s*\[([^\]]+)\]\s*\)/gi, (_m, fn: string, colName: string) => {
    const span = fn.toUpperCase() === "CHILDREN" ? ctx.childrenSpan : ctx.descendantsSpan;
    const letter = ctx.current.colLetterByLowerName.get(colName.trim().toLowerCase());
    if (!span || !letter) {
      failed = `non-contiguous ${fn}([${colName}])`;
      return _m;
    }
    return `${letter}${span[0]}:${letter}${span[1]}`;
  });
  if (failed) return { ok: false, reason: failed };

  // 6. `ALL([Col])` or `[Col]:[Col]` -> `ColLetter(headerRow+1):ColLetter(headerRow+N)`
  work = work.replace(/\bALL\s*\(\s*\[([^\]]+)\]\s*\)/gi, (_m, colName: string) => {
    const letter = ctx.current.colLetterByLowerName.get(colName.trim().toLowerCase());
    if (!letter || ctx.current.rowCount === 0) {
      failed = `unknown column ${colName}`;
      return _m;
    }
    return `${letter}${ctx.current.headerExcelRow + 1}:${letter}${ctx.current.headerExcelRow + ctx.current.rowCount}`;
  });
  if (failed) return { ok: false, reason: failed };

  work = work.replace(/\[([^\]]+)\]:\[([^\]]+)\]/g, (_m, c1: string, c2: string) => {
    if (c1.trim().toLowerCase() !== c2.trim().toLowerCase()) {
      failed = `mismatched range [${c1}]:[${c2}]`;
      return _m;
    }
    const letter = ctx.current.colLetterByLowerName.get(c1.trim().toLowerCase());
    if (!letter || ctx.current.rowCount === 0) {
      failed = `unknown column ${c1}`;
      return _m;
    }
    return `${letter}${ctx.current.headerExcelRow + 1}:${letter}${ctx.current.headerExcelRow + ctx.current.rowCount}`;
  });
  if (failed) return { ok: false, reason: failed };

  // 7. Cross-sheet summary field `'Sheet'![Field]#` or `Sheet![Field]#`
  work = work.replace(
    /(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_.]*))!\[([^\]]+)\]#/g,
    (_m, qSheet: string | undefined, uSheet: string | undefined, fieldName: string) => {
      const sName = (qSheet ?? uSheet ?? "").trim();
      const target = ctx.sheetsByLowerName.get(sName.toLowerCase());
      const key = fieldName.trim().toLowerCase();
      const cellRef = target?.summaryRefByLowerName.get(key);
      if (target && cellRef) {
        return `${formatA1SheetPrefix(target.tabName)}!${cellRef}`;
      }
      const lit = target?.summaryLiteralByLowerName.get(key);
      if (lit === undefined) {
        failed = `unknown summary field ${sName}![${fieldName}]#`;
        return _m;
      }
      return lit;
    },
  );
  if (failed) return { ok: false, reason: failed };

  // 8. Cross-sheet whole column `'Sheet'![Col]` or `Sheet![Col]`
  work = work.replace(
    /(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_.]*))!\[([^\]]+)\]/g,
    (_m, qSheet: string | undefined, uSheet: string | undefined, colName: string) => {
      const sName = (qSheet ?? uSheet ?? "").trim();
      const target = ctx.sheetsByLowerName.get(sName.toLowerCase());
      const letter = target?.colLetterByLowerName.get(colName.trim().toLowerCase());
      if (!target || !letter || target.rowCount === 0) {
        failed = `unknown cross-sheet column ${sName}![${colName}]`;
        return _m;
      }
      return `${formatA1SheetPrefix(target.tabName)}!${letter}${target.headerExcelRow + 1}:${letter}${target.headerExcelRow + target.rowCount}`;
    },
  );
  if (failed) return { ok: false, reason: failed };

  // 9. Local summary field `[Field]#`
  work = work.replace(/\[([^\]]+)\]#/g, (_m, fieldName: string) => {
    const key = fieldName.trim().toLowerCase();
    const cellRef = ctx.current.summaryRefByLowerName.get(key);
    if (cellRef) return cellRef;
    const lit = ctx.current.summaryLiteralByLowerName.get(key);
    if (lit === undefined) {
      failed = `unknown summary field [${fieldName}]#`;
      return _m;
    }
    return lit;
  });
  if (failed) return { ok: false, reason: failed };

  // 10. Row-local `[Col]@row`
  work = work.replace(/\[([^\]]+)\]\s*@row\b/gi, (_m, colName: string) => {
    const letter = ctx.current.colLetterByLowerName.get(colName.trim().toLowerCase());
    if (!letter) {
      failed = `unknown column ${colName}`;
      return _m;
    }
    return `${letter}${ctx.excelRow}`;
  });
  if (failed) return { ok: false, reason: failed };

  // Any remaining bracketed reference or SLICE() could not be cleanly translated.
  if (/\bSLICE\s*\(/i.test(work) || /\[[^\]]+\]/.test(work)) {
    return { ok: false, reason: "untranslated reference" };
  }

  return { ok: true, a1: work };
}
