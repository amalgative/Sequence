/**
 * The Predecessors CELL — how a dependency reads and how it is typed.
 *
 * `spec.md` §1.4: displayed as row NUMBERS, stored as row IDENTITY. Row numbers
 * are what a person reads and types; ids are what is stored, which is why
 * reordering a sheet never rewires its logic.
 *
 * ## ⚠⚠ Why this is `model/` and not `engine/`
 *
 * It lived in `engine/bridge.ts` until 2026-08-23, behind its own banner
 * comment, and `model/rowDetail.ts` imported `readLinks` and
 * `formatPredecessorCell` from it — **the one genuine `model → engine`
 * inversion of the seven** `plan.md` §5 recorded. The other six were misfiled
 * modules or misfiled constants; this one was `model` reaching for real code.
 *
 * ⚠ Except that it is not engine code. Every function here is string and array
 * work over a cell's contents — parse `12FS+3d`, render it back, encode a link
 * as `<rowId>:<type>:<lag>`. **Nothing schedules.** `bridge.ts` is the seam
 * where `plan.md` A5 is enforced and it imports `schedule()` itself, so
 * `rowDetail.ts` was pulling the entire engine in to format one cell.
 *
 * ⚠ The pattern held for all seven: **splitting `model → engine` by WHAT WAS
 * IMPORTED, rather than counting files, is what showed six of them were
 * misfilings.** A count says "seven violations"; the split says "one".
 *
 * ⚠ `Link` is imported as a TYPE from `engine/schedule/types`. `plan.md` §5
 * counts value imports only — a type is erased at compile and creates no
 * runtime dependency, and is "exactly how two layers agree on a shape".
 */

import type { Link } from "../engine/schedule/types";
import type { RelationshipType } from "./sheet";

export interface SheetRef {
  id: string;
  name: string;
  rowIds: readonly string[];
}

/**
 * One link, encoded `<rowId>:<type>:<lag>`, or `<sheetId>/<rowId>:<type>:<lag>`
 * when linking across sheets within a project (§4.4). Row *numbers* (and
 * `Sheetname:12`) are what the user reads and types; ids are what is stored,
 * which is why reordering or renaming never rewires logic.
 *
 * ⚠ An ELAPSED lag (calendar days, §4.4) is stored with the cell's own suffix:
 * `r12:FS:3ed`. A working-day lag stays a bare number, so every link written
 * before elapsed lags could be typed reads exactly as it did. ⚠ A zero lag is
 * never marked elapsed: no lag is no lag on any calendar (the engine gives the
 * same dates either way), and `+0ed` would only be noise to round-trip.
 */
export function encodeLink(l: Link): string {
  const target = l.fromSheetId ? `${l.fromSheetId}/${l.from}` : l.from;
  return `${target}:${l.type}:${l.lagDays}${isElapsedLag(l) ? "ed" : ""}`;
}

/** An elapsed lag that changes anything — a non-zero one. */
function isElapsedLag(l: Pick<Link, "lagDays" | "lagElapsed">): boolean {
  return l.lagElapsed === true && l.lagDays !== 0;
}

export function decodeLink(s: string): Link | null {
  const parts = s.split(":");
  if (parts.length !== 3) return null;
  const [fromPart, type, lag] = parts;
  if (!["FS", "SS", "FF", "SF"].includes(type)) return null;
  const elapsed = lag.endsWith("ed");
  const lagDays = Number(elapsed ? lag.slice(0, -2) : lag);
  if (!Number.isFinite(lagDays)) return null;
  let from = fromPart;
  let fromSheetId: string | undefined;
  const slash = fromPart.indexOf("/");
  if (slash !== -1) {
    fromSheetId = fromPart.slice(0, slash);
    from = fromPart.slice(slash + 1);
    if (!fromSheetId || !from) return null;
  } else if (!from) {
    return null;
  }
  const link: Link = { from, ...(fromSheetId ? { fromSheetId } : {}), type: type as RelationshipType, lagDays };
  return isElapsedLag({ lagDays, lagElapsed: elapsed }) ? { ...link, lagElapsed: true } : link;
}

export function readLinks(value: unknown): Link[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => decodeLink(String(v))).filter((l): l is Link => l !== null);
}

/**
 * `12FS+3d, 18SS, 24, 12FS+3ed, Sheetname:12FS+2d` — `FS` implied, lag optional.
 * Row numbers are 1-based.
 * ⚠ `ed` makes the lag ELAPSED — calendar days, the same suffix as an elapsed duration (§4.2).
 */
const CELL_RE = /^\s*(\d+)\s*(FS|SS|FF|SF)?\s*([+-]\s*\d+)?\s*(e?d)?\s*$/i;
const CROSS_SHEET_RE = /^\s*(?:'([^']+)'|"([^"]+)"|([^:,]+?))\s*:\s*(\d+)\s*(FS|SS|FF|SF)?\s*([+-]\s*\d+)?\s*(e?d)?\s*$/i;

export interface ParseResult {
  links: Link[];
  /** Fragments that could not be read. Reported, never silently dropped. */
  errors: string[];
}

/** Parse what the user typed into a Predecessors cell. `rowIds` is in sheet order. */
export function parsePredecessorCell(
  text: string,
  rowIds: string[],
  selfId: string,
  otherSheets: readonly SheetRef[] = [],
  selfSheetName?: string,
): ParseResult {
  const links: Link[] = [];
  const errors: string[] = [];
  for (const part of text.split(",")) {
    const frag = part.trim();
    if (!frag) continue;
    if (frag.includes(":")) {
      const xm = CROSS_SHEET_RE.exec(frag);
      if (!xm) {
        errors.push(`"${frag}" is not a valid cross-sheet predecessor — try "Sheetname:12" or "Sheetname:12FS+3d"`);
        continue;
      }
      const rawSheet = (xm[1] ?? xm[2] ?? xm[3] ?? "").trim();
      const rowNumber = Number(xm[4]);
      const type = (xm[5]?.toUpperCase() as RelationshipType) ?? "FS";
      const lagDays = xm[6] ? Number(xm[6].replace(/\s+/g, "")) : 0;
      const elapsed = xm[7]?.toLowerCase() === "ed";
      const needle = rawSheet.toLowerCase();

      if (selfSheetName && selfSheetName.trim().toLowerCase() === needle) {
        const from = rowIds[rowNumber - 1];
        if (!from) {
          errors.push(`Row ${rowNumber} does not exist`);
          continue;
        }
        if (from === selfId) {
          errors.push(`Row ${rowNumber} cannot depend on itself`);
          continue;
        }
        links.push(isElapsedLag({ lagDays, lagElapsed: elapsed }) ? { from, type, lagDays, lagElapsed: true } : { from, type, lagDays });
        continue;
      }

      const target = otherSheets.find((s) => s.name.trim().toLowerCase() === needle);
      if (!target) {
        errors.push(`No sheet named "${rawSheet}" in this project`);
        continue;
      }
      const from = target.rowIds[rowNumber - 1];
      if (!from) {
        errors.push(`Row ${rowNumber} does not exist on "${target.name}"`);
        continue;
      }
      if (from === selfId) {
        errors.push(`Row ${rowNumber} cannot depend on itself`);
        continue;
      }
      links.push(
        isElapsedLag({ lagDays, lagElapsed: elapsed })
          ? { from, fromSheetId: target.id, type, lagDays, lagElapsed: true }
          : { from, fromSheetId: target.id, type, lagDays },
      );
      continue;
    }

    const m = CELL_RE.exec(frag);
    if (!m) {
      errors.push(`"${frag}" is not a predecessor — try "12", "12FS+3d", "12FS+3ed", "18SS" or "Sheetname:12"`);
      continue;
    }
    const rowNumber = Number(m[1]);
    const from = rowIds[rowNumber - 1];
    if (!from) {
      errors.push(`Row ${rowNumber} does not exist`);
      continue;
    }
    if (from === selfId) {
      errors.push(`Row ${rowNumber} cannot depend on itself`);
      continue;
    }
    const link: Link = {
      from,
      type: (m[2]?.toUpperCase() as RelationshipType) ?? "FS",
      lagDays: m[3] ? Number(m[3].replace(/\s+/g, "")) : 0,
    };
    links.push(isElapsedLag({ lagDays: link.lagDays, lagElapsed: m[4]?.toLowerCase() === "ed" }) ? { ...link, lagElapsed: true } : link);
  }
  return { links, errors };
}

export function formatSheetPrefix(name: string): string {
  return /[,:'"]/.test(name) ? `'${name.replace(/'/g, "")}'` : name;
}

/** Render links back as row numbers (or `Sheetname:row` for cross-sheet links), for display in the cell. */
export function formatPredecessorCell(
  links: Link[],
  rowIds: string[],
  otherSheets: readonly SheetRef[] = [],
): string {
  return links
    .map((l) => {
      const suffix = `${l.type === "FS" ? "" : l.type}${formatLag(l.lagDays, l.lagElapsed)}`;
      if (l.fromSheetId) {
        const target = otherSheets.find((s) => s.id === l.fromSheetId);
        if (!target) return `?:?${suffix}`;
        const n = rowNumberOf(target.rowIds, l.from);
        if (n === 0) return `${formatSheetPrefix(target.name)}:?${suffix}`;
        return `${formatSheetPrefix(target.name)}:${n}${suffix}`;
      }
      const n = rowNumberOf(rowIds, l.from);
      if (n === 0) return "?";
      return `${n}${suffix}`;
    })
    .join(", ");
}

/**
 * A lag as a person reads it — `+3d`, `-1d`, `+3ed` — and nothing at all for no lag. One wording
 * for the cell, the Gantt's lag label, the bar menu and the *Why is this date?* panel, so an
 * elapsed lag cannot read as working days in one of them.
 *
 * ⚠ **`> 0` and `>= 0` are the same function here, and that is worth saying rather than leaving
 * somebody to re-derive.** The outer ternary has already returned for `lagDays === 0`, so the inner
 * one is only ever evaluated on a non-zero lag — where the two comparisons agree on every input. A
 * mutation to `>= 0` survives the whole suite and is **equivalent, not untested**; recorded as such
 * in `MUTATION_SURVIVORS.md` with the proof in `model/dataLayerBoundaries.test.ts`.
 */
export function formatLag(lagDays: number, elapsed?: boolean): string {
  return lagDays === 0 ? "" : `${lagDays > 0 ? "+" : ""}${lagDays}${elapsed ? "ed" : "d"}`;
}

/**
 * `rowIds.indexOf(id) + 1` — the 1-based row number, 0 when absent — answered from an index of the
 * array built once per array rather than a scan per link.
 *
 * ⚠⚠ **Why: every caller formats every row against ONE `rowIds`**, so the scan made an export
 * quadratic — two thirds of a 10,000-row XLSX export (2026-10-02). The index keeps `indexOf`'s
 * FIRST occurrence. ⚠ Keyed on the array's identity and checked on every hit (same length, and the
 * slot still holds the id), so an array changed in place falls back to the scan rather than
 * answering from a stale index.
 */
const ROW_NUMBERS = new WeakMap<readonly string[], { length: number; at: Map<string, number> }>();
function rowNumberOf(rowIds: readonly string[], id: string): number {
  let index = ROW_NUMBERS.get(rowIds);
  if (!index || index.length !== rowIds.length) {
    const at = new Map<string, number>();
    rowIds.forEach((r, i) => {
      if (!at.has(r)) at.set(r, i);
    });
    index = { length: rowIds.length, at };
    ROW_NUMBERS.set(rowIds, index);
  }
  const i = index.at.get(id);
  if (i !== undefined && rowIds[i] === id) return i + 1;
  return rowIds.indexOf(id) + 1;
}
