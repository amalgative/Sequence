/**
 * §2.2's column-type conversion proposal, prepared for the screen — the pure half.
 *
 * ⚠⚠ **This exists because `schedule.setDataDate` shipped WITHOUT it and was a
 * dead control.** `dataDateProposalModel.ts`'s header records what that cost: consent
 * given, proposal returned, nothing rendered it, so the diff arrived as raw JSON
 * and there was no way to accept it — "the product could not set its own data
 * date". A guarded action needs its renderer in the same breath, or the guard
 * turns a working capability into a preview of one.
 *
 * ⚠ The mapping lives here rather than in the component because the test runner
 * globs `src/**\/*.test.ts` — `.tsx` is not collected, so anything only a
 * component knows is untestable by construction. `planFillSeries`'s precedent.
 *
 * ## ⚠ ALL-OR-NOTHING, like the data date and unlike levelling
 *
 * `ProposalReview` renders checkboxes when items are independently applicable.
 * A conversion is one column changing type: you cannot convert half a column,
 * and the emptied cells are a CONSEQUENCE of the new type rather than choices.
 * So this renders as a preview with one accept, and the samples are evidence
 * rather than a menu.
 */

import type { ProposalItem } from "./ProposalReview";

/** One of `previewConversion`'s samples, as it arrives through `dispatch`. */
export interface ConversionSampleResult {
  rowId: string;
  from: string;
  to: unknown;
  note: string;
}

/**
 * What `column.convertType` hands back. Structural rather than imported
 * wholesale because it arrives through `dispatch` as `unknown` and has to be
 * narrowed at the boundary — `isDateProposal`'s reason.
 */
export interface ConvertTypeResult {
  applied?: boolean;
  column: string;
  from: string;
  to: string;
  clean: number;
  coerced: number;
  emptied: number;
  blank: number;
  samples: ConversionSampleResult[];
  needsConfirmation: boolean;
}

/**
 * ⚠ Narrows a dispatch result, on `isDateProposal`'s precedent.
 *
 * It checks `from`/`to`/`emptied` together rather than any one of them: `to` is
 * a common enough key that a looser guard would render some other action's
 * result with a button that converts a column.
 */
export function isConversionProposal(v: unknown): v is ConvertTypeResult {
  if (typeof v !== "object" || v === null) return false;
  const c = v as ConvertTypeResult;
  return (
    typeof c.column === "string" &&
    typeof c.from === "string" &&
    typeof c.to === "string" &&
    typeof c.emptied === "number" &&
    typeof c.clean === "number" &&
    Array.isArray(c.samples)
  );
}

/**
 * One line per sample.
 *
 * ⚠ **Emptied first**, which `convert.ts` already guarantees in the array and
 * this must not undo: "a preview that leads with successes buries the only line
 * that matters". `emphasis` marks them so the renderer can read them as loss
 * rather than as change.
 */
export function conversionItems(p: ConvertTypeResult): ProposalItem[] {
  return p.samples.map((s, i) => {
    const lost = s.to === null || s.to === undefined;
    return {
      id: `${s.rowId}-${i}`,
      label: s.from,
      detail: [lost ? `emptied — ${s.note}` : `stored as ${String(s.to)}${s.note ? ` — ${s.note}` : ""}`],
      trailing: lost ? "emptied" : "coerced",
      emphasis: lost,
    };
  });
}

/**
 * The line above the list.
 *
 * ⚠ **The emptied count leads when there is one**, for `convert.ts`'s stated
 * reason: the preview exists to stop a destructive conversion, not to reassure.
 * ⚠ `blank` is reported separately and never as a loss — a cell that was already
 * empty has nothing to lose, and folding it into `emptied` would inflate the
 * scary number and make the honest one untrustworthy.
 */
export function conversionSummary(p: ConvertTypeResult): string {
  const head = `${p.column}: ${p.from} → ${p.to}.`;
  const loss =
    p.emptied > 0
      ? `⚠ ${p.emptied} cell${p.emptied === 1 ? "" : "s"} would be EMPTIED.`
      : "No cell would be emptied.";
  const rest = `${p.clean} convert cleanly, ${p.coerced} stored differently from what was typed, ${p.blank} already empty.`;
  return `${head} ${loss} ${rest}`;
}

/**
 * ⚠ The caveat, and it changes with the stakes rather than being one sentence.
 * §2.2 asks for "a second confirmation" specifically when cells would be
 * emptied; accepting IS that confirmation, so the copy has to say what is being
 * confirmed rather than warning generically about everything.
 */
export function conversionCaveat(p: ConvertTypeResult): string {
  const base = `Accepting converts the whole column. Undo restores it.`;
  return p.emptied > 0
    ? `⚠ ${p.emptied} cell${p.emptied === 1 ? "" : "s"} cannot be read as ${p.to} and will be CLEARED. ${base}`
    : `Nothing is lost — every value can be read as ${p.to}. ${base}`;
}

/** What the panel says once the conversion has landed. */
export function conversionAppliedNote(p: ConvertTypeResult): string {
  const cleared = p.emptied > 0 ? ` ${p.emptied} cell${p.emptied === 1 ? "" : "s"} cleared.` : "";
  return `${p.column} is now ${p.to}.${cleared} Undo restores the previous type and its values.`;
}
