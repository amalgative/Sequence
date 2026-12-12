/**
 * §7.7's Owner — the contact accountable for a row.
 *
 * "Separately from the resource pool, every row has an **Owner** — a contact who
 * is accountable, distinct from whoever is assigned to do the work. Alerts,
 * update requests and approvals address the owner. A row with no owner is flagged
 * by the quality check (§5.4), because unowned work is the most reliable
 * predictor of late work."
 *
 * ⚠⚠ **This is the part of §7 that does NOT need §7.1's resource pool**, and the
 * spec says so in its first three words. An owner is one contact on one row.
 * ⚠ It therefore does **not** unblock DCMA 10, which counts *unresourced* rows —
 * a different question, answered by `assignment.ts`. Reading this module as
 * "resources landed" is the mistake it is written to prevent.
 *
 * ⚠ **Amended 2026-08-12, hours later:** this said the pool and assignments were
 * "ROADMAP 6.1 and unbuilt" and that 10 "still reports `notApplicable`". Both
 * shipped the same day. 10 now runs whenever §7.2's resourcing is on. The
 * distinction the paragraph exists to make is unchanged and is the reason the
 * sentence was corrected rather than deleted.
 *
 * ## ⚠ Why a reader rather than a field
 *
 * ⚠⚠ **Corrected 2026-08-23 — this said "BOTH consumers" and there are THREE.**
 * `engine/lookahead.ts` declares the same `ownerOf?: (rowId) => string | null` for
 * §5.5's look-ahead. **True when written**: the claim landed in `99832a3` at
 * 21:40 on 2026-08-11 and lookahead's reader in `829bf42` at 11:56 the next
 * morning — fourteen hours. ⚠ The REASONING is untouched by the count; if
 * anything a third pure consumer strengthens it. What a stale number costs is a
 * reader who goes looking for two call sites and stops after finding them.
 *
 * The consumers — §5.3's alerts, §5.4's M3 and §5.5's look-ahead — are **pure**
 * modules that never see a `Sheet`: `evaluateAlerts` takes a `ScheduleResult`,
 * `checkQuality` takes a `ScheduleInput` whose `TaskInput` is scheduling inputs
 * and nothing else, and `lookahead` takes a sheet-shaped input with the pool
 * absent.
 * Adding `owner` to `TaskInput` would put the first non-scheduling field into the
 * purest type in the codebase, where every other member changes the answer the
 * passes give.
 *
 * So the owner arrives the way `AlertInput.nameOf` and `lastChangedAt` already do
 * — as an injected reader built here, from the sheet, by the caller that has one.
 */

import { findSystemColumn, type Column } from "./column";
import type { Row } from "./row";

/** The minimum a reader needs. Not `Sheet`, so a test can build one by hand. */
export interface OwnerSource {
  columns: Column[];
  rows: Row[];
}

/**
 * Does this sheet carry §7.7's Owner column at all?
 *
 * ⚠⚠ **The signal that keeps M3 honest.** A reader returning `null` for every row
 * is indistinguishable from a sheet where nobody has filled the column in, and
 * those two are opposite results: the first cannot be checked, the second is a
 * programme with no accountability anywhere. Callers supply `ownerOf` only when
 * this is true, and the check reports `notApplicable` when they do not.
 *
 * A sheet written before this column existed says `false` until
 * `reconcileSystemColumns` repairs it on open — which is exactly the state
 * `notApplicable` describes.
 */
export function hasOwnerColumn(source: OwnerSource): boolean {
  return findSystemColumn(source.columns, "owner") !== undefined;
}

/**
 * The owner of one row, or `null`.
 *
 * ⚠ Blank and whitespace are `null`, not `""`. A cell someone typed a space into
 * is unowned, and the alternative is an alert addressed to a recipient that
 * matches nobody and is therefore silently never read.
 */
export function ownerOf(source: OwnerSource, rowId: string): string | null {
  const column = findSystemColumn(source.columns, "owner");
  if (!column) return null;
  const row = source.rows.find((r) => String(r.id) === rowId);
  if (!row) return null;
  const value = row.cells[column.id];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * A reader bound to one sheet, for the pure modules that take one.
 *
 * ⚠ Returns `undefined` when the sheet has no Owner column, so a caller can pass
 * it straight through and get the `notApplicable` path rather than a reader that
 * lies by omission:
 *
 * ```ts
 * checkQuality(input, result, { ownerOf: ownerReaderFor(sheet) })
 * ```
 */
export function ownerReaderFor(
  source: OwnerSource,
): ((rowId: string) => string | null) | undefined {
  if (!hasOwnerColumn(source)) return undefined;
  /**
   * ⚠⚠ **The rows are indexed ONCE, then each question goes through `ownerOf` on the one row it
   * names.** `ownerOf` finds its row by scanning the sheet, and this reader is called once per row
   * by §5.3's alerts and §5.4's quality checks — quadratic, and about half a second of every edit
   * on a 10,000-row programme (measured 2026-10-02). The index keeps `find`'s FIRST-match answer,
   * and the rule itself still has exactly one copy.
   */
  let byId: Map<string, Row> | null = null;
  return (rowId: string) => {
    if (!byId) {
      byId = new Map();
      for (const r of source.rows) if (!byId.has(String(r.id))) byId.set(String(r.id), r);
    }
    const row = byId.get(rowId);
    return ownerOf({ columns: source.columns, rows: row ? [row] : [] }, rowId);
  };
}
