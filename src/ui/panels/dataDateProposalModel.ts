/**
 * §4.7's data-date proposal, prepared for the screen — the pure half.
 *
 * ⚠⚠ **`schedule.setDataDate` was a DEAD CONTROL until this existed.** The menu
 * item prompted for a date, `askConsent` promised — verbatim — that the move
 * "will come back as a proposal to accept or reject", and the action then
 * returned `{applied:false, ...proposal}` because it applies nothing without
 * `apply:true`. Nothing rendered it, so the diff arrived as raw JSON in
 * `ActionResult` and there was no way to accept it. Driving the app on
 * 2026-08-12 confirmed it end to end: consent given, proposal returned,
 * `dataDate` still `null`. **The product could not set its own data date**, while
 * `earnedValue`, `quality`, `lookahead`, `scheduleStatus` and `statusAt` all read
 * it and the Gantt draws a line at it.
 *
 * ⚠ The mapping lives here rather than in the component because the test runner
 * globs `src/**\/*.test.ts` — `.tsx` is not collected, so anything only a
 * component knows is untestable by construction. `planFillSeries`'s precedent.
 *
 * ## ⚠⚠ Why this proposal is ALL-OR-NOTHING, unlike the other two
 *
 * `ProposalReview` renders checkboxes because levelling and scenario merge offer
 * independently-applicable moves — accepting one delay and refusing another is a
 * coherent instruction. **A data-date proposal is not a menu.** Its handler sets
 * one field; the row movements are a CONSEQUENCE the engine computes from it, so
 * "accept these four rows" has no meaning — you cannot re-forecast part of a
 * programme. The list is a preview of what accepting the date does, which is why
 * it renders without checkboxes.
 */

import type { DateChange } from "../../engine/proposal";
import type { ProposalItem } from "./ProposalReview";

/**
 * What `schedule.setDataDate` hands back: the proposal, plus the `applied` flag
 * the action merges in. Structural rather than imported wholesale because this
 * arrives through `dispatch` as `unknown` and has to be narrowed at the boundary.
 */
export interface DataDateResult {
  applied?: boolean;
  change: { dataDate: string };
  changes: DateChange[];
  unchangedCount: number;
  projectFinish: { before: string; after: string; deltaDays: number };
  blocked?: string;
}

/**
 * ⚠ Narrows a dispatch result, on `isShortcuts`'s precedent in `App.tsx`.
 *
 * It checks `change.dataDate` specifically and not merely "has a `changes`
 * array": `schedule.level` returns a proposal of the same family, and a guard
 * loose enough to catch both would render a levelling result with an accept
 * button that sets a data date.
 */
export function isDateProposal(v: unknown): v is DataDateResult {
  if (typeof v !== "object" || v === null) return false;
  const c = v as DataDateResult;
  return (
    typeof c.change === "object" &&
    c.change !== null &&
    typeof c.change.dataDate === "string" &&
    Array.isArray(c.changes) &&
    typeof c.projectFinish === "object" &&
    c.projectFinish !== null
  );
}

/** `+7d` / `-3d` / `0d`. The sign is the point — later versus earlier. */
export function signedDays(n: number): string {
  return n > 0 ? `+${n}d` : `${n}d`;
}

/** One line per row that moves, largest movement first (the engine sorted it). */
export function dataDateItems(p: DataDateResult): ProposalItem[] {
  return p.changes.map((c) => ({
    id: c.rowId,
    label: c.name,
    detail: [
      `start ${c.before.start} → ${c.after.start}`,
      `finish ${c.before.finish} → ${c.after.finish}`,
    ],
    trailing: signedDays(c.finishDeltaDays),
  }));
}

/**
 * The line above the list. The project finish is "the number a programme is
 * judged on" (`proposal.ts`), so it leads even when no row moves.
 */
export function dataDateSummary(p: DataDateResult): string {
  const n = p.changes.length;
  const rows = `${n} row${n === 1 ? "" : "s"} move, ${p.unchangedCount} unchanged.`;
  const f = p.projectFinish;
  const finish =
    f.deltaDays === 0
      ? `Project finish unchanged at ${f.after}.`
      : `Project finish ${f.before} → ${f.after} (${signedDays(f.deltaDays)}).`;
  return `${rows} ${finish}`;
}

/**
 * ⚠⚠ **Accepting is offered even when NO row moves**, and this note is why the
 * button does not read as pointless. Setting the data date is itself the change:
 * §4.7 makes it the date all progress and variance is stated as of, so earned
 * value, the DCMA checks, the look-ahead window and the Gantt's data-date line
 * all move even on a programme whose dates do not.
 */
export function dataDateCaveat(p: DataDateResult): string {
  const base =
    "Accepting moves the data date for the whole schedule and re-forecasts every in-progress row's remainder. " +
    "It is all-or-nothing: the row movements are a consequence of the date, not choices to accept individually.";
  return p.changes.length === 0
    ? `${base} No row moves, but the data date itself still changes — progress, variance and earned value are all stated as of it.`
    : base;
}

/** What the panel says once the date has landed. */
export function dataDateAppliedNote(p: DataDateResult): string {
  const n = p.changes.length;
  return `Data date set to ${p.change.dataDate}. ${n} row${n === 1 ? "" : "s"} moved; project finish ${p.projectFinish.after}.`;
}
