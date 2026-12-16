/**
 * Shared types, formatting helpers, and text sanitization for `resultSentence`.
 */

import { CONSTRAINT_LABELS } from "../../model/sheet";

/** What to do with a finished action's result. */
export type Described =
  /** The visible change IS the feedback — a panel opened, a view changed. No result panel. */
  | { kind: "quiet" }
  /** Open this rail panel — the place that already shows this data properly. */
  | { kind: "panel"; panel: string }
  | { kind: "message"; text: string; lines?: string[] }
  /** One line in the transient notice at the foot of the window — the effect is elsewhere (the clipboard). */
  | { kind: "notice"; text: string }
  | { kind: "error"; text: string }
  /** A file to save — handed to the same Save renderer the exports use. */
  | { kind: "files"; files: FileToSave[]; note?: string }
  /** Not described here: a specific renderer (proposals, imports, exports) or the JSON fallback. */
  | null;

export type FileToSave = {
  filename: string;
  mime: string;
  artifact: "pdf" | "pptx" | "svg" | "png" | "json" | "csv" | "xlsx" | "zip" | "amsq" | "amtask";
  text?: string;
  base64?: string;
};

export type Rule = (r: Record<string, unknown>) => Described;

/** The file-name rule `OutputPreview` uses for a plotted template — ONE definition. */
export const fileStem = (name: string) => name.replace(/[^\w-]+/g, "_");

export const rec = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
export const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
export const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
/** A plot's font substitution, carried onto its Save result — said, never silent (WEB_PARITY.md #13). */
export const noteOf = (r: Record<string, unknown>): { note?: string } => (str(r.fontNote) ? { note: str(r.fontNote) } : {});
export const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** A Gantt image result's picture, as a file to save. */
export const pngFile = (r: Record<string, unknown>): FileToSave | null => {
  const b64 = str(r.dataUrl)?.split("base64,")[1];
  return b64 ? { filename: str(r.filename) ?? "gantt.png", mime: "image/png", artifact: "png", base64: b64 } : null;
};
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const leaf = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Every rail panel id — an `{ opened: <one of these> }` result means the panel is on screen. */
export const PANEL_IDS = new Set([
  "schedule", "detail", "quality", "baselines", "views", "reports", "dashboards", "packs", "backups", "rules", "resources", "cost", "scenarios",
  "lookahead", "recovery", "documents", "comments", "notifications", "history", "permissions",
  "settings", "automation",
]);

/** §19's facets, as a count reads: "3 rows, 1 comment". Plural, since a count is shown beside it. */
export const KIND_WORD: Record<string, string> = {
  row: "in rows", comment: "in comments", report: "in reports", dashboard: "in dashboards", pack: "in packs",
  snapshot: "in snapshots", view: "in views", rule: "in formatting rules", map: "in milestone maps",
  document: "in linked documents", room: "in workspace rooms", setting: "in settings",
};

/**
 * §4.4's constraints, as a person says them — keyed by what `schedule.constraint` RETURNS.
 * ⚠ This was a local table keyed `snet`, `mfo`…, codes the action never returns, so six of the eight
 * fell through as `startNoEarlierThan` (`constraintWords.test.ts`). One table now, in the model.
 */
export const CONSTRAINT: Readonly<Record<string, string>> = CONSTRAINT_LABELS;

/** "A. Mason's" — or "Their" for someone this workspace cannot name. */
export function calendarWho(r: Record<string, unknown>): string {
  const name = str(r.name);
  return name ? `${name}'s` : "Their";
}

/** Where the programme now finishes, when a calendar change moved it. */
export function finishNote(r: Record<string, unknown>): string {
  const f = rec(r.projectFinish);
  const before = f ? str(f.before) : undefined;
  const after = f ? str(f.after) : undefined;
  if (!before || !after) return "";
  return before === after ? " The project finish did not move." : ` The project now finishes ${after} (was ${before}).`;
}

/** "5 working days later (to 2026-01-23)" / "unchanged at 2026-01-16" — a levelling finish, in words. */
export function finishClause(f: Record<string, unknown> | null): string {
  if (!f) return "";
  const d = num(f.deltaWorkingDays) ?? num(f.deltaDays) ?? 0;
  if (d === 0) return `The project finish stays at ${str(f.before) ?? "its date"}.`;
  return `The project finish moves ${plural(Math.abs(d), "working day")} ${d > 0 ? "later" : "earlier"} (to ${str(f.after) ?? "—"}).`;
}

/**
 * `schedule.levelPropose` and `schedule.levelApply` — what was proposed or applied, the finish, and
 * what is left. ⚠ A proposal says nothing has changed and where to accept it; an applied one says
 * Undo puts it back, because one step is what it is.
 */
export const levellingSentence: Rule = (r) => {
  if (str(r.blocked)) return { kind: "message", text: str(r.blocked)! };
  const moves = Array.isArray(r.moves) ? r.moves.length : 0;
  const left = Array.isArray(r.unresolved) ? r.unresolved.length : 0;
  const leftText = left ? ` ${plural(left, "over-allocated day")} ${left === 1 ? "is" : "are"} left, each with its reason.` : "";
  const finish = finishClause(rec(r.projectFinish));
  if (r.applied === true) {
    return { kind: "message", text: `Levelling applied — ${plural(moves, "task")} moved. ${finish}${leftText} Undo puts them all back in one step.` };
  }
  if (moves === 0) {
    return { kind: "message", text: left ? `Levelling has no move to suggest.${leftText}` : "Nobody is booked beyond their capacity — there is nothing to level." };
  }
  return {
    kind: "message",
    text: `Levelling would move ${plural(moves, "task")}. ${finish}${leftText} Nothing has changed — review and apply the moves in Schedule ▸ Level resources….`,
  };
};

/**
 * §7.4's duration triangle: an assignment change can re-plan the row. When it did,
 * that is the thing to say — a person changed a resource and a date moved.
 */
export function durationNote(r: Record<string, unknown>): string {
  const d = rec(r.durationChanged);
  return d && (str(d.from) || num(d.from) !== undefined)
    ? ` The duration changed from ${String(d.from)} to ${String(d.to)}.`
    : "";
}

/**
 * Mark complete / Mark not started. States the counts and the date progress is stated AS OF —
 * the cut-off no actual passes. ⚠ Not "recorded as of": a task whose planned finish has passed
 * keeps that finish, and the probe showed "recorded as of today" beside a January finish.
 */
export function progressSentence(r: Record<string, unknown>, verb: string, state: string, skipWord: string): Described {
  const changed = num(r.changed);
  if (changed === undefined) return null;
  const unchanged = num(r.unchanged) ?? 0;
  const locked = num(r.locked) ?? 0;
  const head = changed
    ? `${verb} ${plural(changed, "task")}${state ? ` ${state}` : ""}.`
    : `Nothing to change.`;
  const asOf =
    changed && state && str(r.asOf)
      ? r.asOfSource === "dataDate"
        ? ` Progress is stated as of the data date, ${str(r.asOf)}.`
        : ` Progress is stated as of today, ${str(r.asOf)}, because the sheet has no data date.`
      : "";
  const skipped = [
    unchanged ? `${plural(unchanged, "task")} ${unchanged === 1 ? "was" : "were"} ${skipWord}` : "",
    locked ? `${plural(locked, "locked row")} ${locked === 1 ? "was" : "were"} skipped` : "",
  ].filter(Boolean);
  return { kind: "message", text: `${head}${asOf}${skipped.length ? ` ${skipped.join("; ")}.` : ""}` };
}

/**
 * A view action that had nothing to act on — `{ changed: false, note }`, the shape
 * `model/nothingToDo.ts`'s callers return. ⚠ Said, not quiet: "the view changed" is the
 * feedback for a real clear, and a run that changed nothing has no such feedback to give.
 * ⚠ A MESSAGE, not an error: nothing failed.
 */
export const nothingDone: Rule = (r) => (r.changed === false && str(r.note) ? { kind: "message", text: str(r.note)! } : { kind: "quiet" });

/**
 * Strip the repository's own references from text a PERSON reads.
 *
 * ⚠⚠ Action strings cite the spec on purpose — "Costing is not enabled on this
 * project (spec.md §8.1)" — because an AGENT reads them and the clause is how it
 * finds the rule. A person has no spec.md. `productCopy.test.ts` already bans these
 * from copy the UI renders; the difference here is that the text is the ACTION's,
 * so it is cleaned at the last step before display, and agents still get it whole.
 *
 * ⚠ Found by LOOKING at a rendered refusal on 2026-09-23. It had always been on
 * screen — inside the JSON dump — and became prominent only once it was readable.
 */
export function forPeople(text: string): string {
  return text
    .replace(/\s*\((?:spec\.md\s+|plan\.md\s+)?§[\d.]+(?:\s*[^)]*)?\)/g, "") // " (spec.md §15.2)", " (§1.2)"
    .replace(/(?:spec\.md|plan\.md)\s+§[\d.]+'s\s+/g, "the ") //                "see spec.md §7.1's rules" → "see the rules"
    .replace(/\s*(?:spec\.md|plan\.md)\s+§[\d.]+/g, "") //                       any bare "spec.md §8.1"
    .replace(/\s*§[\d.]+(?:'s)?/g, "") //                                        any remaining "§3.4"
    .replace(/\s+([.,;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export const cleaned = (d: Described): Described =>
  d === null
    ? null
    : d.kind === "message"
      ? { ...d, text: forPeople(d.text), ...(d.lines ? { lines: d.lines.map(forPeople) } : {}) }
      : d.kind === "error" || d.kind === "notice"
        ? { ...d, text: forPeople(d.text) }
        : d;
