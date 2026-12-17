/**
 * The Gantt bar's right-click menu — WHAT it offers, as data (2026-10-03).
 *
 * Mark complete / Mark not started, Link to…, Unlink, Set constraint…, Add a note… and Open details,
 * above the styling items the menu already had. `Gantt.tsx` only turns these entries into
 * `ContextMenu` items and gathers what an entry says it gathers; nothing here touches a store.
 *
 * ⚠⚠ **Every entry names the registered action it dispatches**, never a store setter — the bar
 * menu must not be a capability the palette, the keymap and an agent silently lack. And every
 * entry SUPPLIES OR GATHERS every argument that action requires: `barMenu.test.ts` holds it to the
 * menu bar's rule (`ui/menuRequiredParams.test.ts`), because an item that dispatches without a
 * required argument puts a raw validation dump in front of the person.
 *
 * ⚠ **A greyed item says why** (`title`, which `ContextMenu` shows on hover). A greyed row with no
 * reason leaves the person guessing which rule the product applied.
 */

import type { Sheet } from "../../model";
import { CONSTRAINT_LABELS, CONSTRAINT_TYPES, type ConstraintType } from "../../model";
import { findSystemColumn } from "../../model/column";
import { HAMMOCK_DRIVING_REFUSAL, linksOf, SUMMARY_LINK_REFUSAL } from "../../model/linkEdit";
import { isHammockRow } from "../../model/hammockCell";
import { linkSelectionWhy, unlinkSelectionWhy } from "../../model/linkChain";
import { formatLag } from "../../model/predecessorCell";
import type { ScheduleResult } from "../../engine/schedule/types";

export type BarMenuId =
  | "markComplete"
  | "markNotStarted"
  | "linkTo"
  | "unlink"
  | "linkSelected"
  | "unlinkSelected"
  | "constraint"
  | "splitHere"
  | "unsplit"
  | "unsplitAll"
  | "traceDrivers"
  | "traceSuccessors"
  | "traceBoth"
  | "clearTrace"
  | "note"
  | "details"
  | "copyFormat"
  | "duplicate";

/** One entry. `params` is what the item supplies itself; `gathers` is what it asks for first. */
export interface BarMenuEntry {
  id: BarMenuId;
  label: string;
  action: string;
  params: Record<string, unknown>;
  /** Arguments gathered before dispatch — a picked bar, a chosen link or constraint, a typed note. */
  gathers: string[];
  disabled?: boolean;
  /** For a greyed entry, the reason. */
  title?: string;
  separatorBefore?: boolean;
}

export interface BarMenuContext {
  sheet: Sheet;
  result: ScheduleResult | null;
  rowId: string;
  /** The configured identity — a note needs an author (`comment.add` refuses an anonymous one). */
  identity: string;
  nameOf: (rowId: string) => string;
  /** The Gantt's current trace (`view.trace`), or null — for the tick and for *Clear trace*. */
  trace?: { rowId: string; direction: "drivers" | "successors" | "both" } | null;
  /**
   * The selected rows in the order the Gantt shows them. With several selected and this bar among
   * them, the menu offers *Link selected tasks* and *Unlink selected tasks* for the whole selection.
   */
  selected?: readonly string[];
  /**
   * Where on the bar the right-click landed, for §4.2's split task: the DAY under the pointer, and
   * — when it fell in the gap of a split bar — which pause that gap is. Absent when the menu was not
   * opened at a point on the timeline, and then the split items are not offered.
   */
  splitAt?: { date: string; gap?: number };
}

/** Why a summary has no chain to trace — the engine ignores logic on a summary. */
export const SUMMARY_TRACE_REFUSAL = "A summary has no logic of its own — trace one of its tasks.";
/** Why an unscheduled row has no chain — `view.trace` refuses it in the same words. */
export const NO_DATES_TRACE_REFUSAL = "That row has no computed dates, so it has no driving chain.";

/** Why a summary cannot be split — its dates are its children's. */
export const SUMMARY_SPLIT_REFUSAL = "A summary's dates come from its tasks — split one of them instead.";
/** Why a milestone cannot be split. */
export const MILESTONE_SPLIT_REFUSAL = "A milestone is a moment — it has no work to pause.";
/** Why a hammock cannot be split, constrained, or traced as driving/predecessor-driven. */
export const HAMMOCK_SPLIT_REFUSAL = "A hammock's span comes from its endpoints — it cannot be split.";
export const HAMMOCK_CONSTRAINT_REFUSAL = "A hammock's dates come from its endpoints — constrain its endpoint rows instead.";
export const HAMMOCK_TRACE_REFUSAL = "A hammock is driven by its endpoints — open Details to jump to them.";

/** Why a summary takes no constraint — its dates are its children's. */
export const SUMMARY_CONSTRAINT_REFUSAL = "A summary's dates come from its children — constrain one of them instead.";
/** Why there is no note without an identity — the detail panel says the same. */
export const NO_IDENTITY_NOTE = "Set an identity in Settings ▸ Collaboration to post a note.";

const isSummary = (sheet: Sheet, rowId: string, result: ScheduleResult | null): boolean =>
  result?.tasks.get(rowId)?.role === "summary" || sheet.rows.some((r) => r.parentId === rowId);

/** The bar menu's own entries, in the order they are shown, for the bar of `rowId`. */
export function barMenuEntries(ctx: BarMenuContext): BarMenuEntry[] {
  const { sheet, result, rowId, identity, nameOf } = ctx;
  const name = nameOf(rowId) || "This row";
  const summary = isSummary(sheet, rowId, result);
  const hammock = !summary && (result?.tasks.get(rowId)?.role === "hammock" || isHammockRow(sheet, rowId));
  const status = result?.tasks.get(rowId)?.status;
  const out: BarMenuEntry[] = [];

  // §4.7 — finishing a task from its bar. Only on a scheduled sheet, as in the grid's row menu:
  // elsewhere there are no actuals and the item could only ever refuse.
  if (sheet.scheduleEnabled) {
    out.push(
      {
        id: "markComplete",
        label: "Mark complete",
        action: "row.markComplete",
        params: { rowIds: [rowId] },
        gathers: [],
        ...(status === "complete" ? { disabled: true, title: `${name} is already finished.` } : {}),
      },
      {
        id: "markNotStarted",
        label: "Mark not started",
        action: "row.markNotStarted",
        params: { rowIds: [rowId] },
        gathers: [],
        ...(status === "notStarted" ? { disabled: true, title: `${name} has not been started.` } : {}),
      },
    );
  }

  const hasLinks = !!findSystemColumn(sheet.columns, "predecessors");
  const { predecessors, successors } = linksOf(sheet, rowId);
  out.push(
    {
      id: "linkTo",
      label: "Link to…",
      action: "row.link",
      params: { from: rowId },
      gathers: ["to"],
      separatorBefore: out.length > 0,
      ...(!hasLinks
        ? { disabled: true, title: "This sheet has no schedule, so it has no links." }
        : summary
          ? { disabled: true, title: `${SUMMARY_LINK_REFUSAL}.` }
          : hammock
            ? { disabled: true, title: `${HAMMOCK_DRIVING_REFUSAL}.` }
            : {}),
    },
    {
      id: "unlink",
      label: "Unlink…",
      action: "row.unlink",
      params: {},
      gathers: ["from", "to"],
      ...(predecessors.length + successors.length === 0 ? { disabled: true, title: `${name} has no links to remove.` } : {}),
    },
  );

  /**
   * Several bars selected and this one among them: the selection's link verbs (2026-10-07),
   * for every selected row, in the order shown. Greyed by the rule the action refuses by, with its
   * sentence — `model/linkChain.ts`.
   */
  const selected = ctx.selected ?? [];
  if (selected.length > 1 && selected.includes(rowId)) {
    const linkWhy = linkSelectionWhy(sheet, selected);
    const unlinkWhy = unlinkSelectionWhy(sheet, selected);
    out.push(
      {
        id: "linkSelected",
        label: `Link ${selected.length} selected tasks`,
        action: "rows.link",
        params: { rows: [...selected] },
        gathers: [],
        ...(linkWhy ? { disabled: true, title: linkWhy } : {}),
      },
      {
        id: "unlinkSelected",
        label: "Unlink selected tasks",
        action: "rows.unlink",
        params: { rows: [...selected] },
        gathers: [],
        ...(unlinkWhy ? { disabled: true, title: unlinkWhy } : {}),
      },
    );
  }

  const hasConstraint = !!findSystemColumn(sheet.columns, "constraint") && !!findSystemColumn(sheet.columns, "constraintDate");
  out.push({
    id: "constraint",
    label: "Set constraint…",
    action: "schedule.constraint",
    params: {},
    gathers: ["type", "date"],
    ...(!hasConstraint
      ? { disabled: true, title: "This sheet has no schedule, so a constraint would mean nothing." }
      : summary
        ? { disabled: true, title: SUMMARY_CONSTRAINT_REFUSAL }
        : hammock
          ? { disabled: true, title: HAMMOCK_CONSTRAINT_REFUSAL }
          : {}),
  });

  /**
   * §4.2's split task (2026-10-07). On a piece of the bar: *Split task here* pauses the work
   * for a day from the day under the pointer, and on a bar that is already split, *Remove all
   * splits*. On the GAP of a split bar: *Remove split*, for that pause alone. The rules (and every
   * refusal not decidable here — a day already done, the last day of work) are `row.split`'s.
   */
  if (ctx.splitAt) {
    const hasSplits = !!findSystemColumn(sheet.columns, "splits") && sheet.scheduleEnabled;
    const task = result?.tasks.get(rowId);
    const split = (task?.segments?.length ?? 0) > 1;
    if (ctx.splitAt.gap !== undefined) {
      out.push({
        id: "unsplit",
        label: "Remove split",
        action: "row.unsplit",
        params: { row: rowId, index: ctx.splitAt.gap },
        gathers: [],
        separatorBefore: true,
      });
    } else {
      out.push({
        id: "splitHere",
        label: "Split task here",
        action: "row.split",
        params: { row: rowId, at: ctx.splitAt.date },
        gathers: [],
        separatorBefore: true,
        ...(!hasSplits
          ? { disabled: true, title: "This sheet has no schedule, so a task cannot be split." }
          : summary
            ? { disabled: true, title: SUMMARY_SPLIT_REFUSAL }
            : hammock
              ? { disabled: true, title: HAMMOCK_SPLIT_REFUSAL }
              : task?.role === "milestone"
              ? { disabled: true, title: MILESTONE_SPLIT_REFUSAL }
              : status === "complete"
                ? { disabled: true, title: `${name} is finished — there is no work left to pause.` }
                : {}),
      });
      if (split) {
        out.push({ id: "unsplitAll", label: "Remove all splits", action: "row.unsplit", params: { row: rowId }, gathers: [] });
      }
    }
  }

  /**
   * The critical-path tools' trace, from the bar (2026-10-03). `view.trace` toggles — asking
   * for the trace already shown clears it — so the item for the trace that is ON is ticked and its
   * hover says a second choice turns it off. *Clear trace* appears only while some trace is on.
   */
  const traceRefusal = !result?.tasks.has(rowId)
    ? NO_DATES_TRACE_REFUSAL
    : summary
      ? SUMMARY_TRACE_REFUSAL
      : hammock
        ? HAMMOCK_TRACE_REFUSAL
        : null;
  const trace = ctx.trace ?? null;
  for (const [id, direction, label] of [
    ["traceDrivers", "drivers", "Trace drivers"],
    ["traceSuccessors", "successors", "Trace successors"],
    ["traceBoth", "both", "Spotlight driving chain"],
  ] as const) {
    const on = trace?.rowId === rowId && trace.direction === direction;
    out.push({
      id,
      label: on ? `✓ ${label}` : label,
      action: "view.trace",
      params: { direction, row: rowId },
      gathers: [],
      ...(id === "traceDrivers" ? { separatorBefore: true } : {}),
      ...(traceRefusal ? { disabled: true, title: traceRefusal } : on ? { title: "Shown now — choose it again to stop tracing." } : {}),
    });
  }
  if (trace) out.push({ id: "clearTrace", label: "Clear trace", action: "view.trace", params: { direction: "off" }, gathers: [] });

  out.push(
    {
      id: "note",
      label: "Add a note…",
      action: "comment.add",
      params: { rowId },
      gathers: ["body", "at"],
      separatorBefore: true,
      ...(!identity ? { disabled: true, title: NO_IDENTITY_NOTE } : {}),
    },
    // Acts on the SELECTED row, which the right-click has just made this one.
    { id: "details", label: "Open details", action: "schedule.rowDetail", params: {}, gathers: [] },
    /**
     * Copy formatting (2026-10-07). From a BAR it is always the whole row's own formatting, the
     * bar's style included — a bar has no cell to narrow to. The next click on a bar or a cell applies it.
     */
    { id: "copyFormat", label: "Copy formatting", action: "format.copy", params: { row: rowId }, gathers: [], separatorBefore: true },
    // A copy of this row — a summary with everything under it — placed below it (2026-10-07).
    { id: "duplicate", label: "Duplicate", action: "rows.duplicate", params: { rows: [rowId] }, gathers: [], separatorBefore: true },
  );
  return out;
}

/** The styling rows under the task verbs. */
export type BarStyleId = "styleLike" | "styledBy" | "override" | "revert";

/**
 * One styling row. A `caption` is plain text — not a menu item, never greyed, never clicked — for a
 * row that only STATES something (what styles this bar) and has nothing to do.
 */
export interface BarStyleRow {
  id: BarStyleId;
  label: string;
  caption?: boolean;
  separatorBefore?: boolean;
}

/**
 * The styling rows, from what styles the bar now: the name of the rule that does (`""` for an
 * unnamed one), or null when none does, and whether the bar carries its own override.
 *
 * ⚠ Tidied 2026-10-06 (from the final sweep): "No rule styles this bar" was a GREYED ITEM with
 * no reason — a row that looked like an action somebody had switched off, when it is a statement
 * with nothing to do. It is a caption now, and so is "Styled by: a manual override", for the same
 * reason. *Revert to rule* greyed when there was nothing to revert; it is left out instead, and
 * shown (and live) whenever there is an override to drop.
 */
export function barStyleRows(ctx: { ruleName: string | null; overridden: boolean }): BarStyleRow[] {
  const { ruleName, overridden } = ctx;
  const out: BarStyleRow[] = [{ id: "styleLike", label: "Style rows like this…" }];
  if (ruleName !== null) out.push({ id: "styledBy", label: `Styled by: ${ruleName || "an unnamed rule"}` });
  else out.push({ id: "styledBy", label: overridden ? "Styled by: a manual override" : "No rule styles this bar", caption: true });
  out.push({ id: "override", label: overridden ? "Edit bar style & formatting (override)…" : "Edit bar style & formatting…", separatorBefore: true });
  if (overridden) out.push({ id: "revert", label: "Revert to rule" });
  return out;
}

/** One choice in a second-level list — Unlink's links, Set constraint's types. */
export interface BarMenuChoice {
  label: string;
  action: string;
  params: Record<string, unknown>;
  /** A date to ask for before dispatching, with the prompt and its starting value. */
  date?: { message: string; initial: string };
  /** Marks the row's current constraint. */
  current?: boolean;
  separatorBefore?: boolean;
}

const lagText = (type: string, lagDays: number, elapsed?: boolean): string => {
  const lag = lagDays ? ` ${formatLag(lagDays, elapsed)}` : "";
  return type === "FS" && !lag ? "" : ` (${type}${lag})`;
};

/**
 * Unlink's list: every link into this row (its predecessors), then every link out of it (its
 * successors), each written `Predecessor → Successor` so the direction is never a guess.
 */
export function unlinkChoices(sheet: Sheet, rowId: string, nameOf: (rowId: string) => string): BarMenuChoice[] {
  const { predecessors, successors } = linksOf(sheet, rowId);
  const n = (id: string) => nameOf(id) || "an unnamed row";
  return [
    ...predecessors.map((p) => ({
      label: `${n(p.rowId)} → ${n(rowId)}${lagText(p.type, p.lagDays, p.lagElapsed)}`,
      action: "row.unlink",
      params: { from: p.rowId, to: rowId },
    })),
    ...successors.map((s, i) => ({
      label: `${n(rowId)} → ${n(s.rowId)}${lagText(s.type, s.lagDays, s.lagElapsed)}`,
      action: "row.unlink",
      params: { from: rowId, to: s.rowId },
      ...(i === 0 && predecessors.length ? { separatorBefore: true } : {}),
    })),
  ];
}

/** The two dateless constraints — they take no date and clear any existing one. */
const DATELESS = new Set<ConstraintType>(["asap", "alap"]);

/**
 * Set constraint's list: §4.5's eight, in the menu bar's order and words. A dated one asks for its
 * date, starting from the row's current constraint date when it is that type, else from the bar's
 * own start (a start constraint) or finish (a finish constraint) — so accepting the prompt as it
 * stands pins the row where it already is.
 */
export function constraintChoices(sheet: Sheet, rowId: string, result: ScheduleResult | null): BarMenuChoice[] {
  const typeCol = findSystemColumn(sheet.columns, "constraint");
  const dateCol = findSystemColumn(sheet.columns, "constraintDate");
  const row = sheet.rows.find((r) => r.id === rowId);
  const currentType = typeCol ? String(row?.cells[typeCol.id] ?? "") : "";
  const currentDate = dateCol ? String(row?.cells[dateCol.id] ?? "") : "";
  const task = result?.tasks.get(rowId);
  return CONSTRAINT_TYPES.map((type, i) => {
    const label = CONSTRAINT_LABELS[type];
    const current = currentType === type || (!currentType && type === "asap");
    const initial = currentType === type && currentDate ? currentDate : /^(finish|mustFinish)/i.test(type) ? (task?.finish ?? "") : (task?.start ?? "");
    return {
      label: DATELESS.has(type) ? label : `${label}…`,
      action: "schedule.constraint",
      params: { type },
      ...(DATELESS.has(type) ? {} : { date: { message: `${label} (YYYY-MM-DD):`, initial } }),
      ...(current ? { current: true } : {}),
      ...(i === 2 ? { separatorBefore: true } : {}),
    };
  });
}

/**
 * The menu on EMPTY timeline space — a right-click anywhere that is not a bar (2026-10-07):
 * beside a bar on its row, between rows, below the last row. What it offers is about the whole
 * picture, so it is the picture's two outputs, under the names the menu bar gives them.
 *
 * ⚠ Run as the MENU BAR runs them (`state/shellActions.ts`): *Export Gantt as PNG…* opens the same
 * dialog File ▸ Export ▸ Gantt as PNG… opens, and *Copy Gantt as image* reports as Edit ▸ Copy Gantt
 * as image does — the clipboard's refusal included, with the picture offered for saving instead.
 * ⚠ Before this a right-click beside a bar opened THAT ROW's bar menu, and one below the last row
 * opened the LAST row's (the line lookup clamps) — a menu for a bar nobody pointed at.
 */
export const TIMELINE_MENU: readonly { action: string; label: string }[] = [
  { action: "output.copyImage", label: "Copy Gantt as image" },
  { action: "output.exportImage", label: "Export Gantt as PNG…" },
];

/**
 * Whether a press is on EMPTY timeline space — no bar under it. `hit` is the Gantt's probe (the row
 * under the pointer and the zone of its bar, or null between rows and on a row with no bar);
 * `onSummaryBody` whether it is on a summary bar, which `zoneAt` calls `none` (nothing to drag) but
 * which is a bar all the same. ONE answer for the rubber band (a left drag) and the timeline's menu
 * (a right-click).
 */
export function onEmptySpace(hit: { zone: string } | null, onSummaryBody: boolean): boolean {
  return !hit || (hit.zone === "none" && !onSummaryBody);
}
