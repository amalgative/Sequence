/**
 * Column type conversion, previewed — `spec.md` §2.2, ROADMAP 2.2.
 *
 * "**Type conversion** is permitted and always previewed: the dialog reports how
 * many cells convert cleanly, how many coerce, and how many will be emptied,
 * before anything is written. A conversion that would empty cells requires a
 * second confirmation and is a single undo step."
 *
 * Pure: cells and two column definitions in, a report out. Nothing here writes.
 *
 * ⚠ **Three outcomes, not two.** The obvious model is works/fails, and it is
 * wrong: a value that *coerces* — `1,200` becoming `1200`, `3/4/26` becoming a
 * date — succeeded, but it changed, and the user is entitled to know how many
 * before they commit. Collapsing coerced into clean is how a conversion that
 * silently rewrote four hundred cells gets described as "converted cleanly".
 */

import { coerce, editText } from "./coerce";
import type { CellValue, Column, Row } from "./index";

export interface ConversionSample {
  rowId: string;
  from: string;
  to: CellValue;
  /** Why it coerced or why it will be emptied. */
  note: string;
}

export interface ConversionPreview {
  /** Converts with no change of meaning. */
  clean: number;
  /** Converts, but the stored value is not what was typed. */
  coerced: number;
  /** Cannot convert — the cell WILL be emptied if this goes ahead. */
  emptied: number;
  /** Cells that were already empty. Never counted as a loss. */
  blank: number;
  /**
   * A few of each of the interesting cases, for the dialog.
   *
   * ⚠ Emptied first. A preview that leads with successes buries the only line
   * that matters — the dialog exists to stop a destructive conversion, not to
   * reassure.
   */
  samples: ConversionSample[];
  /** §2.2 — "a conversion that would empty cells requires a second confirmation". */
  needsConfirmation: boolean;
}

const SAMPLE_LIMIT = 5;

/**
 * What converting `column` to `to` would do to `rows`.
 *
 * ⚠ The comparison is done on the **edit text**, not the raw stored value.
 * `editText` is what the user sees and what they would have typed, so a percent
 * stored as `0.5` is compared as `50` — converting it to text should preserve
 * what was on screen, not the internal representation.
 */
export function previewConversion(
  rows: Row[],
  column: Column,
  to: Column,
): ConversionPreview {
  let clean = 0;
  let coerced = 0;
  let emptied = 0;
  let blank = 0;
  const emptiedSamples: ConversionSample[] = [];
  const coercedSamples: ConversionSample[] = [];

  for (const row of rows) {
    const raw = row.cells[column.id];
    if (raw === null || raw === undefined || raw === "") {
      blank++;
      continue;
    }
    const text = editText(raw, column);
    const result = coerce(text, to);
    if (!result.ok) {
      emptied++;
      if (emptiedSamples.length < SAMPLE_LIMIT) {
        emptiedSamples.push({ rowId: row.id, from: text, to: null, note: result.reason });
      }
    } else {
      // ⚠ **A note is not the test for "coerced".** `coerce` only annotates
      // AMBIGUITY — `3/4/26` says "read day-first" — and stays silent about
      // reformatting, so `1,200` → `1200` arrives with no note at all and was
      // being counted as clean. §2.2 asks how many *coerce*, and a value the
      // sheet will store differently from what was typed has coerced whether or
      // not anything felt ambiguous. The round trip is the honest test.
      const roundTrip = editText(result.value, to);
      if (result.note || roundTrip !== text) {
        coerced++;
        if (coercedSamples.length < SAMPLE_LIMIT) {
          coercedSamples.push({
            rowId: row.id,
            from: text,
            to: result.value,
            note: result.note ?? `stored as ${roundTrip}`,
          });
        }
      } else {
        clean++;
      }
    }
  }

  return {
    clean,
    coerced,
    emptied,
    blank,
    samples: [...emptiedSamples, ...coercedSamples],
    needsConfirmation: emptied > 0,
  };
}

/**
 * The converted cells, as a map of row id to new value.
 *
 * ⚠ Separate from the preview and computed the same way, so what the dialog
 * counted and what the commit writes cannot diverge. A preview that runs
 * different code from the operation it previews is a preview of nothing.
 */
export function convertCells(
  rows: Row[],
  column: Column,
  to: Column,
): Map<string, CellValue> {
  const out = new Map<string, CellValue>();
  for (const row of rows) {
    const raw = row.cells[column.id];
    if (raw === null || raw === undefined || raw === "") continue;
    const result = coerce(editText(raw, column), to);
    // A cell that cannot convert is EMPTIED, which is what the preview promised
    // — not left holding a value of the old type that nothing can now read.
    out.set(row.id, result.ok ? result.value : null);
  }
  return out;
}

/** A one-line summary for the dialog and for the conductor's reply. */
export function describeConversion(p: ConversionPreview): string {
  const parts: string[] = [];
  if (p.clean) parts.push(`${p.clean} convert cleanly`);
  if (p.coerced) parts.push(`${p.coerced} will be changed`);
  if (p.emptied) parts.push(`${p.emptied} will be EMPTIED`);
  if (p.blank) parts.push(`${p.blank} already empty`);
  return parts.length ? parts.join(", ") : "nothing to convert";
}
