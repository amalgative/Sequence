/**
 * The web version's question before applying a levelling proposal or merging a scenario.
 *
 * ⛔ **Owner's ruling, 2026-09-23** (WEB_PARITY.md #29/#30): both were refused on the web by
 * `spec.md` §15.2 — *"low-frequency, high-consequence … a browser is the wrong place"* — and are
 * now allowed there **behind confirmation**. The desktop is unchanged: its review list, with a
 * checkbox per move, is the confirmation it has always had.
 *
 * ⚠ The person's half only. An agent's half is the conductor's `proposal` guard, which both
 * actions already carry on every surface — an agent cannot answer this prompt, and must not.
 * ⚠ The question says what is true on the web and not on the desktop: nothing is on disk until
 * the schedule is saved, so a person who closes the tab after applying loses the result.
 */
export function webApplyQuestion(what: "levelling" | "merge", count: number): string {
  const n = `${count} ${what === "levelling" ? "move" : "row"}${count === 1 ? "" : "s"}`;
  const act = what === "levelling" ? `Apply ${n} from the levelling proposal` : `Merge ${n} back into the live schedule`;
  return `${act}? It changes the schedule in this browser as one step you can undo. Save afterwards to keep it.`;
}

/**
 * Ask on the web; never on the desktop. Returns whether to go ahead.
 * ⚠ `web` and `confirm` are injected so the rule is testable without a browser.
 */
export function confirmApply(
  what: "levelling" | "merge",
  count: number,
  deps: { web: boolean; confirm: (message: string) => boolean },
): boolean {
  if (!deps.web) return true;
  return deps.confirm(webApplyQuestion(what, count));
}
