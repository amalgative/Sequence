import { localToday, register, selectedRowRange, store } from "./context";
import { z } from "zod";
import { findSystemColumn, newId, RELATIONSHIP_TYPES, type ColumnId, type RowId } from "../../model";
import { AssignmentSchema } from "../../model/assignment";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { addLinkWrite, removeLinkWrite } from "../../model/linkEdit";
import { moveBars, nudgeBar, resizeBar } from "../../model/barNudgeSurface";
import { scenariosSheet } from "../../store/sheetStore";
import { roomScenarioOf } from "../../store/sheetStore";
import { scenarioThreadId } from "../../model/scenarioShare";
import { useCommentsStore } from "../../state/commentsStore";
import { isResolved, repliesTo, threadRoots } from "../../model/comment";
import { useNoticeStore } from "../../state/noticeStore";
import { planMarkComplete, planMarkNotStarted } from "../../engine/progressMark";
import { useSettingsStore } from "../../state/settingsStore";
import { planSplitAt, planSplitDays, planUnsplit, type SplitPlan } from "../../engine/splitEdit";
import { planClearHammock, planSetHammock, type HammockPlan } from "../../engine/hammockEdit";
import { HAMMOCK_ENDS } from "../../model/hammockCell";
import { planLinkChain, planUnlinkAmong } from "../../model/linkChain";
import { selectedInDisplayOrder } from "../../store/displayOrder";

// ---------------------------------------------------------------------------
// Mark complete / Mark not started — spec.md §4.7's progress as one gesture.
//
// ⚠⚠ Found by the 0.6.4 drive sweep: % Complete (Duration) is engine-owned so the grid
// will not take a typed value, and the Gantt's progress handle cannot be grabbed on a bar
// at 0% — the only way to finish a task was the HIDDEN Actual finish column. The rules
// (which date, summaries, milestones) are `engine/progressMark.ts`'s, written down there.
// ⚠ ONE `setCells` for the whole selection, so one undo step however many rows it covers.
// ---------------------------------------------------------------------------


const progressParams = z.object({
  rowIds: z.array(z.string()).optional().describe("Defaults to the selected rows"),
  today: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe("The date to record against when the sheet has no data date. Defaults to today"),
});

function applyProgressPlan(plan: ReturnType<typeof planMarkComplete>) {
  if ("error" in plan) return plan;
  if (plan.writes.length) store().setCells(plan.writes as never);
  return {
    changed: plan.changed.length,
    unchanged: plan.unchanged.length,
    locked: plan.locked.length,
    summaries: plan.summaries.length,
    rows: plan.changed,
    asOf: plan.asOf,
    asOfSource: plan.asOfSource,
  };
}

register({
  name: "row.markComplete",
  title: "Mark complete",
  summary: "Record the selected rows as finished, with actual dates as of the data date or today",
  description:
    "Record rows as finished. Each unfinished task gets an actual start (its existing one, else its current start — or the data date if that is earlier) and an actual finish of the data date (today when the sheet has no data date) — or its current finish if that is earlier, so a task planned to end last month is recorded as ending then — never before its start. A milestone's actual start and finish are its own date, no later than the data date. Physical percent complete becomes 100% where that column exists. A summary row marks its unfinished tasks. Rows already finished are left exactly as they are, and locked rows are skipped. Give `rowIds`, or the selected rows. One undo step for all of them.",
  kind: "mutate",
  params: progressParams,
  handler: ({ rowIds, today }) => {
    const s = store();
    const ids = rowIds ?? selectedRowRange();
    return applyProgressPlan(planMarkComplete(s.sheet, s.derived, ids, today ?? localToday()));
  },
});

register({
  name: "row.markNotStarted",
  title: "Mark not started",
  summary: "Reopen the selected rows: clear their actual dates and progress",
  description:
    "Reopen rows. Clears actual start, actual finish, remaining duration, and the duration and physical percent complete on every task that has an actual date, so the schedule plans it again from its logic. A summary row reopens its tasks. Rows with no actual dates are left alone, and locked rows are skipped. Give `rowIds`, or the selected rows. One undo step for all of them.",
  kind: "mutate",
  params: progressParams,
  handler: ({ rowIds, today }) => {
    const s = store();
    const ids = rowIds ?? selectedRowRange();
    return applyProgressPlan(planMarkNotStarted(s.sheet, s.derived, ids, today ?? localToday()));
  },
});

// ---------------------------------------------------------------------------
// Split a task — spec.md §4.2's pause and resume (2026-10-07).
//
// ⚠ Invariant 9: the bar menu's *Split task here* and *Remove split*, a dragged piece of a split
// bar and the row details' pause list each end in one of these, so the palette and an agent reach
// exactly what the right-click does. The RULES are `engine/splitEdit.ts`'s; each is ONE cell write
// (the row's Splits cell), so one undo step.
// ---------------------------------------------------------------------------


/** The row's name as the grid shows it (its first column), for the sentence. */
function splitRowName(rowId: string): string {
  const { sheet } = store();
  const v = sheet.rows.find((r) => r.id === rowId)?.cells[sheet.columns[0]?.id ?? ""];
  return v === undefined || v === null ? "" : String(v);
}

/** Apply a split plan as ONE commit — or say why not, in words. */
function applySplitPlan(plan: SplitPlan, rowId: string) {
  if ("error" in plan) return plan;
  const before = store().sheet;
  store().setCell(plan.rowId as RowId, plan.columnId as ColumnId, plan.value as never);
  // ⚠ Measured, as `applyLinkWrite` does: a LOCKED row is left alone and the sheet is unchanged.
  if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to split it." };
  const task = store().derived?.tasks.get(rowId);
  return { row: rowId, splits: plan.value, said: plan.text, ...(task ? { start: task.start, finish: task.finish } : {}) };
}

register({
  name: "row.split",
  title: "Split a task…",
  summary: "Pause a task's work on a date and resume it later, pushing its finish out",
  description:
    "Split a task: its work stops on `at` (YYYY-MM-DD, a day inside its bar) and resumes `days` days later (default 1) — working days, or calendar days on a task whose duration is elapsed (ed). The duration stays the work; the finish moves out by the pause, and what follows the task moves with it. The pause is kept relative to the task's work, so it travels with the task when the task moves. A started task pauses only its remaining work. Refused, with the reason, on a summary, a milestone, a finished task, a day before the first day's work or after the last, and a day already inside a pause. Splitting at the first day of a later piece makes the pause before it longer. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("The first day of the pause, YYYY-MM-DD"),
    days: z.number().int().min(1).default(1).describe("How long the pause lasts, in the task's days"),
  }),
  handler: ({ row, at, days }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planSplitAt(s.sheet, s.derived, String(id), at, days, splitRowName(String(id))), String(id));
  },
});

register({
  name: "row.unsplit",
  title: "Remove a split…",
  summary: "Close a pause in a task, or every pause, so the work runs straight through",
  description:
    "Remove a pause from a split task. `index` is which pause, counting from 0 in the order they fall; leave it out to remove every pause. The finish comes back in by the pause, and what follows the task moves with it. Refused when the task has no pause or no pause with that number. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    index: z.number().int().min(0).optional().describe("Which pause, from 0; every pause when left out"),
  }),
  handler: ({ row, index }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planUnsplit(s.sheet, s.derived, String(id), index, splitRowName(String(id))), String(id));
  },
});

register({
  name: "row.setSplit",
  title: "Change a pause's length…",
  summary: "Make one pause in a split task longer or shorter",
  description:
    "Set how long one pause in a split task lasts: `days` days (at least 1 — remove the split to close it), in the task's days. `index` is which pause, counting from 0 in the order they fall. The finish and what follows the task move by the difference. Dragging a later piece of a split bar does the same. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    index: z.number().int().min(0).describe("Which pause, from 0"),
    days: z.number().int().min(1).describe("The pause's new length, in the task's days"),
  }),
  handler: ({ row, index, days }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planSplitDays(s.sheet, s.derived, String(id), index, days, splitRowName(String(id))), String(id));
  },
});

// ---------------------------------------------------------------------------
// Hammock / level-of-effort rows — spec.md §4.11.
// ---------------------------------------------------------------------------

function applyHammockPlan(plan: HammockPlan, rowId: string) {
  if ("error" in plan) return plan;
  const before = store().sheet;
  store().setCell(plan.rowId as RowId, plan.columnId as ColumnId, plan.value as never);
  if (store().sheet === before) {
    return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to update its hammock." };
  }
  const task = store().derived?.tasks.get(rowId);
  if (plan.hammock === null) {
    return { row: rowId, cleared: true, said: plan.text };
  }
  return {
    row: rowId,
    hammock: plan.hammock,
    said: plan.text,
    ...(task ? { start: task.start, finish: task.finish, ...(task.spanDays !== undefined ? { spanDays: task.spanDays } : {}) } : {}),
  };
}

register({
  name: "row.setHammock",
  title: "Set hammock endpoints…",
  summary: "Bind a hammock / level-of-effort row so its span tracks two other rows",
  description:
    "Bind a hammock row (`row`, defaulting to the selected row) so its start tracks `startRow` (`startEnd`: start or finish, default start) and its finish tracks `finishRow` (`finishEnd`: start or finish, default finish). Its duration becomes derived and calendar-aware, and it cannot drive other rows or form a cycle. One undo step.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id to make a hammock; defaults to the selected row"),
    startRow: z.string().min(1).describe("The row id anchoring the hammock's start"),
    startEnd: z.enum(HAMMOCK_ENDS).default("start").describe("Whether to anchor to startRow's start or finish"),
    finishRow: z.string().min(1).describe("The row id anchoring the hammock's finish"),
    finishEnd: z.enum(HAMMOCK_ENDS).default("finish").describe("Whether to anchor to finishRow's start or finish"),
  }),
  handler: ({ row, startRow, startEnd, finishRow, finishEnd }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a row first." };
    const s = store();
    return applyHammockPlan(
      planSetHammock(s.sheet, String(id), startRow, startEnd, finishRow, finishEnd, splitRowName(String(id))),
      String(id),
    );
  },
});

register({
  name: "row.clearHammock",
  title: "Clear hammock",
  summary: "Unbind a hammock row and convert it back into an ordinary task",
  description:
    "Remove a row's hammock endpoint binding so it returns to being an ordinary task with an authored duration. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The hammock row id; defaults to the selected row"),
  }),
  handler: ({ row }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a hammock row first." };
    const s = store();
    return applyHammockPlan(planClearHammock(s.sheet, String(id), splitRowName(String(id))), String(id));
  },
});

// ---------------------------------------------------------------------------
// The Gantt bar menu's verbs — link, unlink, nudge (2026-10-03).
//
// ⚠ Invariant 9: the bar menu's *Link to…* and *Unlink*, and the timeline's
// Alt+Shift+←/→, are each a registered action first, so the palette and an agent
// reach exactly what the right-click does. The RULES are not here:
// `model/linkEdit.ts` owns what a link may be (the drag asks it too), and a nudge
// is the drag's own move — `model/barNudgeSurface.ts` says why it is a seam.
// ---------------------------------------------------------------------------

/** A link write, applied as ONE commit — or the reason it was refused, in words. */
function applyLinkWrite(w: ReturnType<typeof addLinkWrite>): { error: string } | null {
  if ("error" in w) return w;
  const before = store().sheet;
  store().setCell(w.rowId as RowId, w.columnId as ColumnId, w.value as never);
  // ⚠ Measured: `setCell` leaves a LOCKED row alone and returns the same sheet. Reporting a link
  // that was never written would be a lie the person only finds when the schedule disagrees.
  if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to change its links." };
  return null;
}

register({
  name: "row.link",
  title: "Link two rows…",
  summary: "Make one row depend on another, finish-to-start unless you say otherwise",
  description:
    "Add a dependency: `to` depends on `from` (from is the predecessor). Type defaults to FS and lag to 0 days. Refused, with the reason, when it would link a row to itself, touch a summary (a summary's dates come from its children, so logic on it is ignored), duplicate an existing link between the two, or make a loop. One undo step. The Gantt's link drag and its bar menu's Link to… apply the same rule.",
  kind: "mutate",
  params: z.object({
    from: z.string().min(1).describe("The predecessor's row id"),
    to: z.string().min(1).describe("The successor's row id — the row that gains the predecessor"),
    type: z.enum(RELATIONSHIP_TYPES).default("FS"),
    lagDays: z.number().int().default(0).describe("Lag in working days; negative is a lead"),
  }),
  handler: ({ from, to, type, lagDays }) => {
    const refused = applyLinkWrite(addLinkWrite(store().sheet, from, to, type, lagDays));
    if (refused) return refused;
    return { linked: true, from, to, type, lagDays };
  },
});

register({
  name: "row.unlink",
  title: "Remove a link…",
  summary: "Remove the dependency between two rows",
  description:
    "Remove the dependency `from` → `to` (from is the predecessor), whatever its type and lag. Refused when the two are not linked. One undo step. The Gantt bar menu's Unlink lists a row's links both ways and calls this.",
  kind: "mutate",
  params: z.object({
    from: z.string().min(1).describe("The predecessor's row id"),
    to: z.string().min(1).describe("The successor's row id"),
  }),
  handler: ({ from, to }) => {
    const refused = applyLinkWrite(removeLinkWrite(store().sheet, from, to));
    if (refused) return refused;
    return { unlinked: true, from, to };
  },
});

register({
  name: "row.nudge",
  title: "Move a bar by days…",
  summary: "Move the selected bar earlier or later by whole days, exactly as dragging it would",
  description:
    "Move a row's bar by `days` (negative is earlier) through the SAME rules as dragging it on the Gantt: an unstarted auto-scheduled row gains a start-no-earlier-than constraint (or the drag constraint the settings choose) and what follows it moves by logic; a manual row's start moves; a started row moves its actual start and a finished row both actuals; a move earlier stops at the earliest date its logic allows, and an actual date stops at the data date (today without one) — the result says which. A summary is refused. One undo step, and the app shows a notice with Undo. `rowId` defaults to the selected row; with no `rowId` and several rows selected, every selected row moves together, as `rows.move` does.",
  kind: "mutate",
  params: z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole days; negative moves earlier"),
    rowId: z.string().optional().describe("Defaults to the selected row"),
  }),
  handler: ({ days, rowId }) => {
    // ⚠ Several rows selected and none named: the whole selection moves — the menu's *Move a day
    // later* means the bars you have selected, as the timeline's key does.
    if (!rowId) {
      const selected = selectedRowRange();
      if (selected.length > 1) return movedResult(moveBars(selected, days), selected);
    }
    const id = rowId ?? store().selection.rowId;
    if (!id) return { error: "Select a row first." };
    const out = nudgeBar(String(id), days);
    // ⚠ A stopped move that still wrote something is NOT an error — it moved, as far as it could.
    // ⚠⚠ A refusal the app's notice has ALREADY said is returned as `said`, not `error`: the menu
    // bar and the palette print an `error` as well, and the reason appeared twice (2026-10-03). An
    // agent reads `moved: false` and `said` all the same.
    if (out.moved) return { moved: true, row: id, said: out.text };
    return out.shown ? { moved: false, row: id, said: out.text } : { moved: false, error: out.text };
  },
});

/** A several-row move's outcome as an action result — the same `said`/`error` split `row.nudge` makes. */
function movedResult(out: ReturnType<typeof moveBars>, rows: readonly string[]) {
  if (out.moved) return { moved: true, rows: [...rows], said: out.text };
  return out.shown ? { moved: false, rows: [...rows], said: out.text } : { moved: false, error: out.text };
}

register({
  name: "row.resize",
  title: "Lengthen or shorten a task by days…",
  summary: "Make the selected task longer or shorter by whole working days, exactly as dragging its end would",
  description:
    "Change a task's length by `days` working days (negative is shorter) through the SAME rules as dragging the end of its bar on the Gantt or its span on the Calendar: an unstarted or started task's duration changes (an elapsed duration stays elapsed, a duration in hours keeps its hours, and nothing goes below one day), and what follows it moves by logic; a finished task's actual finish moves instead, never before its actual start or past the data date (today without one). A summary is refused (its dates come from its children), and so is a milestone (it has no length). One undo step, and the app shows a notice with Undo. `rowId` defaults to the selected row. The Calendar's Alt+Shift+= / - (Option on a Mac) run this.",
  kind: "mutate",
  params: z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole working days; negative makes it shorter"),
    rowId: z.string().optional().describe("Defaults to the selected row"),
  }),
  handler: ({ days, rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { error: "Select a task first." };
    const out = resizeBar(String(id), days);
    if (out.moved) return { changed: true, row: id, said: out.text };
    return out.shown ? { changed: false, row: id, said: out.text } : { changed: false, error: out.text };
  },
});

register({
  name: "rows.move",
  title: "Move several bars by days…",
  summary: "Move every selected bar earlier or later by the same whole days, as dragging them together would",
  description:
    "Move several rows' bars by the same `days` (negative is earlier) in one step, each by the rule that fits it — the same rules as dragging one bar: an unstarted auto-scheduled row gains a start-no-earlier-than constraint (or the drag constraint the settings choose) and what follows it moves by logic; a manual row's start moves; a started row moves its actual start and a finished row both actuals. Each row stops at its own limit — a move earlier at the earliest date its logic allows, an actual date at the data date (today without one). Summaries and locked rows are skipped. One undo step for all of them, and one notice that says how many moved and which stopped or were skipped, and why. `rows` defaults to the selected rows; one row behaves exactly as `row.nudge`.",
  kind: "mutate",
  params: z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole days; negative moves earlier"),
    rows: z.array(z.string().min(1)).optional().describe("Row ids to move; defaults to the selected rows"),
  }),
  handler: ({ days, rows }) => {
    const ids = rows ?? selectedRowRange();
    if (ids.length === 0) return { error: "Select the rows to move first." };
    return movedResult(moveBars(ids, days), ids);
  },
});

// ---------------------------------------------------------------------------
// Link selected / Unlink selected — the several-row link verbs (2026-10-07).
//
// ⚠ The RULES are `model/linkChain.ts`'s (summaries left out, pairs already linked skipped, a loop
// refuses the whole chain, a locked successor skipped). Here: which rows (the selection in the order
// it is SHOWN — `store/displayOrder.ts`), ONE `setCells` so one undo step, and ONE notice with Undo.
// ⚠ The notice is the action's, so the Schedule menu, the bar and row menus, the chords, the palette
// and an agent all produce the same single sentence; `ui/resultSentence.ts` stays quiet on `said`.
// A refusal is returned as `error` and shown by whichever door asked.
// ---------------------------------------------------------------------------


/** The selected rows in the order the schedule shows them — the sheet's order with nothing on screen. */
function selectedShown(): string[] {
  const { selection, sheet } = store();
  return selectedInDisplayOrder(selection, sheet);
}

/** One `setCells` (one undo step), then the one notice — with Undo while it would undo this. */
function commitLinkPlan(writes: { rowId: string; columnId: string; value: string[] }[], text: string): void {
  store().setCells(writes as never);
  useNoticeStore.getState().show(text, { tone: "info", undoAfter: store().sheet });
}

register({
  name: "rows.link",
  title: "Link selected tasks",
  summary: "Chain the selected tasks one after another, finish-to-start, in the order shown",
  description:
    "Link the selected tasks into a chain in the order the schedule shows them, top to bottom — not the order they were clicked: each task becomes the predecessor of the next (A then B then C). Type defaults to FS (finish-to-start) and lag to 0 working days. Summary rows are left out of the chain, because a summary's dates come from its tasks and the schedule ignores links on one. A neighbouring pair that is already linked, by any type, is left as it is and counted. A locked task is skipped and named. If any new link would make a loop, nothing is linked and the reason names the two tasks. Refused when fewer than two tasks are selected. One undo step for every link, and one notice saying how many were linked. `rows` (row ids, in the order to chain them) defaults to the selected rows as shown. `Mod+L`.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids to chain, in order; defaults to the selected rows as shown"),
    type: z.enum(RELATIONSHIP_TYPES).default("FS").describe("The relationship type of every link; FS unless you say otherwise"),
    lagDays: z.number().int().default(0).describe("Lag on every link in working days; negative is a lead"),
  }),
  handler: ({ rows, type, lagDays }) => {
    const plan = planLinkChain(store().sheet, rows ?? selectedShown(), type, lagDays);
    if ("error" in plan) return plan;
    commitLinkPlan(plan.writes, plan.text);
    return {
      linked: plan.linked.length,
      tasks: plan.tasks,
      links: plan.linked,
      alreadyLinked: plan.alreadyLinked,
      summariesLeftOut: plan.summaries,
      lockedSkipped: plan.locked.map((p) => p.to),
      type,
      lagDays,
      said: plan.text,
    };
  },
});

register({
  name: "rows.unlink",
  title: "Unlink selected tasks",
  summary: "Remove every link between the selected tasks, keeping their links to other tasks",
  description:
    "Remove every link BETWEEN the selected tasks, in either direction and of any type or lag — whether or not the two are next to each other. Links from a selected task to a task outside the selection, or from outside into it, are kept. A link into a locked task is kept and named. Refused when fewer than two tasks are selected, or when none of them are linked to each other. One undo step, and one notice saying how many links were removed. `rows` (row ids) defaults to the selected rows as shown. `Mod+Shift+U`.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids whose links to each other are removed; defaults to the selected rows as shown"),
  }),
  handler: ({ rows }) => {
    const plan = planUnlinkAmong(store().sheet, rows ?? selectedShown());
    if ("error" in plan) return plan;
    commitLinkPlan(plan.writes, plan.text);
    return { unlinked: plan.unlinked.length, links: plan.unlinked, lockedKept: plan.locked, said: plan.text };
  },
});

// ---------------------------------------------------------------------------
// Comments — spec.md §13.1
//
// ⚠⚠ **§13.1's SHEET-LEVEL conversation was reachable by nothing.** The clause
// is "threaded, per row, **and** a sheet-level conversation", `CommentSchema`
// says outright that `rowId: null` "is a real value here, not 'unset'" and
// "must not be reachable only by omitting a field" — and `threadRoots(comments,
// null)` was never called. `RowComments` returns early without a selected row
// and always passes a real id. The model supported it, the store supported it,
// and no surface reached it.
//
// ⚠ Zero comment actions existed either, so it was not an agent's to reach.
// Invariant 9 again, on a capability the model documents in its own schema.
// ---------------------------------------------------------------------------

const findAnyScenarioInComments = (idOrName: string) => {
  const all = scenariosSheet(store()).scenarios;
  return all.find((x) => x.id === idOrName) ?? all.find((x) => x.name === idOrName) ?? null;
};

register({
  name: "comment.list",
  title: "Read comments",
  summary: "Read a row's conversation, or the sheet-level one",
  description:
    "The comment threads. Give `rowId` for one row's conversation; omit it for the SHEET-level conversation, which is a distinct thread rather than 'all comments'. Give `scenarioId` for a shared scenario's conversation — with `rowId`, one of its tasks' (a scenario task's thread is its own, apart from the live task's). ⚠ Pass `all: true` for every thread on the schedule. ⚠ Resolved threads are returned and marked, never hidden — they are kept, collapsed.",
  kind: "read",
  params: z.object({
    rowId: z.string().optional(),
    scenarioId: z.string().optional().describe("A scenario id or name: that scenario's conversation."),
    all: z.boolean().optional().describe("Every thread, row-level and sheet-level."),
  }),
  handler: ({ rowId, scenarioId, all }) => {
    const comments = useCommentsStore.getState().comments;
    const scenario = scenarioId ? findAnyScenarioInComments(scenarioId) : null;
    if (scenarioId && !scenario) return { error: `No scenario called "${scenarioId}".` };
    const key = scenario ? scenarioThreadId(scenario.id, rowId ?? null) : (rowId ?? null);
    const roots = all
      ? comments.filter((c) => c.parentId === null).sort((a, b) => a.at - b.at)
      : threadRoots(comments, key);
    return {
      // ⚠ Says WHICH thread was read, so an omitted `rowId` cannot be mistaken
      // for "everything" by a caller that expected it to mean that.
      scope: all
        ? "all"
        : scenario
          ? `scenario “${scenario.name}”${rowId ? `, task ${rowId}` : ""}`
          : rowId
            ? `row ${rowId}`
            : "the sheet-level conversation",
      threads: roots.map((root) => ({
        id: root.id,
        rowId: root.rowId,
        author: root.author,
        at: root.at,
        body: root.deletedAt ? null : root.body,
        deleted: root.deletedAt !== null,
        // ⚠ `isResolved`, not the expression: §13.1's rule is "a thread is
        // resolved when its ROOT is, not when every reply is", and the inline
        // version was right only because this variable happens to be named
        // `root`. The rule and its reason live in `model/comment.ts`.
        resolved: isResolved(root),
        resolvedBy: root.resolvedBy,
        replies: repliesTo(comments, root.id).map((r) => ({
          id: r.id,
          author: r.author,
          at: r.at,
          body: r.deletedAt ? null : r.body,
          deleted: r.deletedAt !== null,
        })),
      })),
    };
  },
});

register({
  name: "comment.add",
  title: "Post a comment",
  summary: "Post a comment on a row or on the sheet, optionally as a reply",
  description:
    "Add a comment. Give `rowId` to comment on a row, or omit it for the sheet-level conversation. Give `scenarioId` to comment on a SHARED scenario — on the scenario as a whole, or with `rowId` on one of its tasks; everyone the scenario is shared with sees it, and an @mention there notifies without granting anything. `parentId` makes it a reply. ⚠⚠ On a row of the schedule, an @mention GRANTS the mentioned person sight of that row — recorded, attributed and revocable, and it appears wherever permissions are listed. ⚠ A commenter cannot mention somebody into a row they cannot see themselves. ⚠ `at` is supplied, never read from a clock, so the model stays reproducible.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().nullable().optional(),
    scenarioId: z.string().optional().describe("A shared scenario's id or name: comment on its conversation."),
    parentId: z.string().nullable().optional(),
    body: z.string().min(1),
    at: z.number().int().nonnegative().describe("Epoch ms. ⚠ Supplied, never Date.now()."),
    author: z.string().optional().describe("Defaults to the configured identity."),
  }),
  handler: ({ rowId, scenarioId, parentId, body, at, author }) => {
    if (scenarioId !== undefined) {
      const who = author ?? useSettingsStore.getState().settings.collab.identity;
      if (!who) return { posted: false, reason: "No identity is set, and a comment must be attributable." };
      const scenario = findAnyScenarioInComments(scenarioId);
      if (!scenario) return { posted: false, reason: `No scenario called "${scenarioId}".` };
      const s = store();
      if (!(scenario.id in s.scenarioShares) && !roomScenarioOf(s, scenario.id)) {
        return { posted: false, reason: `“${scenario.name}” is not shared with the room, so there is nobody to discuss it with. Share it first (schedule.scenario.share).` };
      }
      if (rowId && !scenario.rows.some((r) => r.id === rowId)) return { posted: false, reason: `No task ${rowId} in “${scenario.name}”.` };
      const created = useCommentsStore.getState().add({
        rowId: scenarioThreadId(scenario.id, rowId ?? null),
        parentId: parentId ?? null,
        author: who,
        body,
        at,
        sheetId: null,
      });
      return { posted: true, id: created.id, scope: `scenario “${scenario.name}”${rowId ? `, task ${rowId}` : ""}` };
    }
    const actor = author ?? useSettingsStore.getState().settings.collab.identity;
    /**
     * ⚠ Refused rather than posted anonymously. `RowComments` makes the same
     * choice and says why: acting as an empty string would make every
     * unidentified person the same author and able to edit each other's
     * comments — and §13.1's mention grants are attributed to the commenter.
     */
    if (!actor) {
      return { posted: false, reason: "No identity is set, and a comment must be attributable." };
    }

    const target = rowId ?? null;
    if (target !== null && !store().sheet.rows.some((r) => r.id === target)) {
      return { posted: false, reason: `No row ${target} on this sheet.` };
    }

    const created = useCommentsStore.getState().add({
      rowId: target,
      parentId: parentId ?? null,
      author: actor,
      body,
      at,
      // ⚠ Handed over rather than reached for: `commentsStore` reading
      // `store/sheetStore` for this one id was half of §5's last layer cycle,
      // and this is the surface that legitimately holds both.
      sheetId: String(store().sheet.id),
    });
    return {
      posted: true,
      id: created.id,
      // ⚠ Echoed so a caller that omitted `rowId` can see it landed on the
      // sheet-level thread rather than silently on a row.
      scope: target === null ? "the sheet-level conversation" : `row ${target}`,
    };
  },
});

register({
  name: "comment.resolve",
  title: "Resolve or reopen a thread",
  summary: "Resolve a thread or reopen it",
  description:
    "Resolve or unresolve a comment thread. ⚠ A thread is resolved when its ROOT is, not when every reply is — resolving a reply is meaningless and is refused. ⚠ Resolved threads are RETAINED and collapsed, never deleted.",
  kind: "mutate",
  params: z.object({
    id: z.string().min(1),
    resolved: z.boolean().default(true),
    at: z.number().int().nonnegative(),
    actor: z.string().optional(),
  }),
  handler: ({ id, resolved, at, actor }) => {
    const who = actor ?? useSettingsStore.getState().settings.collab.identity;
    if (!who) return { resolved: false, reason: "No identity is set." };

    const comment = useCommentsStore.getState().comments.find((c) => c.id === id);
    if (!comment) return { resolved: false, reason: `No comment with id ${id}.` };
    // ⚠ `model/comment.ts` states the rule; enforcing it here keeps an agent
    // from creating a state the UI has no way to render.
    if (comment.parentId !== null) {
      return { resolved: false, reason: "Resolve the thread's root, not a reply." };
    }

    useCommentsStore.getState().resolve(id, who, resolved, at);
    return { resolved: true, id, nowResolved: resolved };
  },
});

function commentCsvCell(v: string): string {
  const s = String(v ?? "");
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[,"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

register({
  name: "comment.exportCsv",
  title: "Export comments as CSV…",
  summary: "Export schedule and row comment threads as RFC-4180 CSV",
  description:
    "Formats active (or resolved, when `includeResolved: true`) schedule/row comments as CSV with columns ID, Scope, Row, Author, Created At, Status, Parent ID, and Body. Supports optional `search`, `author`, and `rowId` filters.",
  kind: "read",
  params: z.object({
    rowId: z.string().nullable().optional(),
    search: z.string().optional(),
    author: z.string().optional(),
    includeResolved: z.boolean().default(true),
  }),
  handler: ({ rowId, search, author, includeResolved }) => {
    const s = store();
    const comments = useCommentsStore.getState().comments;
    const byId = new Map<string, (typeof comments)[number]>(comments.map((c) => [String(c.id), c]));
    const nameCol = s.sheet.columns[0]?.id;
    const rowLabelById = new Map<string, string>(
      s.sheet.rows.map((r, idx) => [
        String(r.id),
        `Row ${idx + 1}: ${String((nameCol ? r.cells[nameCol] : "") ?? "").trim() || "(unnamed)"}`,
      ]),
    );
    const q = (search ?? "").trim().toLowerCase();
    const wantAuthor = (author ?? "").trim();

    const filtered = comments
      .filter((c) => c.deletedAt === null)
      .filter((c) => {
        if (rowId !== undefined && c.rowId !== rowId) return false;
        const root = c.parentId ? byId.get(c.parentId) ?? c : c;
        if (!includeResolved && isResolved(root)) return false;
        if (wantAuthor && c.author !== wantAuthor) return false;
        if (q) {
          const rowText = c.rowId ? (rowLabelById.get(c.rowId) ?? c.rowId) : "Sheet conversation";
          const hay = `${c.body} ${c.author} ${rowText}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.at - b.at);

    const lines: string[] = [
      ["ID", "Scope", "Row", "Author", "Created At", "Status", "Parent ID", "Body"].map(commentCsvCell).join(","),
    ];
    for (const c of filtered) {
      const root = c.parentId ? byId.get(c.parentId) ?? c : c;
      const scope = c.rowId ? "Row" : "Sheet";
      const rowText = c.rowId ? (rowLabelById.get(c.rowId) ?? c.rowId) : "";
      const created = new Date(c.at).toISOString();
      const status = isResolved(root) ? "Resolved" : "Open";
      lines.push(
        [c.id, scope, rowText, c.author, created, status, c.parentId ?? "", c.body]
          .map(commentCsvCell)
          .join(","),
      );
    }
    return {
      name: s.sheet.name || "comments",
      count: filtered.length,
      csv: lines.join("\r\n"),
    };
  },
});

register({
  name: "row.bulkEdit",
  title: "Bulk edit rows…",
  summary: "Apply physical % complete, date shift, a cell value, or a resource assignment across multiple rows",
  description:
    "Update multiple rows at once: set physical % complete (0-100), shift bars by whole days (positive later, negative earlier), write a value to a chosen non-derived column, or assign a resource from the workspace pool.",
  kind: "mutate",
  params: z.object({
    rowIds: z.array(z.string()).min(1).describe("Rows to update"),
    percentComplete: z.number().min(0).max(100).optional().describe("Physical % complete (0-100)"),
    shiftDays: z.number().int().optional().describe("Whole working days to shift rows"),
    columnId: z.string().optional().describe("Target column id for cell fill"),
    value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional().describe("Cell value to write when columnId is set"),
    resourceId: z.string().optional().describe("Workspace resource id to assign to each row"),
  }),
  handler: ({
    rowIds,
    percentComplete,
    shiftDays,
    columnId,
    value,
    resourceId,
  }: {
    rowIds: string[];
    percentComplete?: number;
    shiftDays?: number;
    columnId?: string;
    value?: string | number | boolean | null;
    resourceId?: string;
  }) => {
    const s = store();
    const rowSet = new Set(s.sheet.rows.map((r) => String(r.id)));
    const validRowIds = rowIds.filter((id) => rowSet.has(id));
    if (validRowIds.length === 0) return { error: "None of the requested rows exist on this sheet." };

    const fields: string[] = [];
    const writes: { rowId: RowId; columnId: ColumnId; value: string | number | boolean | null }[] = [];

    if (typeof percentComplete === "number") {
      const pctCol = findSystemColumn(s.sheet.columns, "percentCompletePhysical");
      if (!pctCol) return { error: "This sheet has no writable % Physical column." };
      const fraction = Math.round((percentComplete / 100) * 1000) / 1000;
      for (const rId of validRowIds) {
        writes.push({ rowId: rId as RowId, columnId: pctCol.id, value: fraction });
      }
      fields.push("% Complete");
    }

    if (columnId !== undefined) {
      const targetCol = s.sheet.columns.find((c) => c.id === columnId);
      if (!targetCol) return { error: `No column ${columnId} on this sheet.` };
      for (const rId of validRowIds) {
        writes.push({ rowId: rId as RowId, columnId: targetCol.id, value: value ?? null });
      }
      fields.push(targetCol.name);
    }

    if (writes.length > 0) {
      s.setCells(writes as never);
    }

    if (typeof shiftDays === "number" && shiftDays !== 0) {
      moveBars(validRowIds, shiftDays);
      fields.push(`shifted ${shiftDays > 0 ? `+${shiftDays}` : shiftDays}d`);
    }

    if (resourceId) {
      const res = useResourcePoolStore.getState().pool.find((p) => p.id === resourceId);
      if (!res) return { error: `No resource ${resourceId} in workspace pool.` };
      if (!store().sheet.resourcingEnabled) {
        return { error: "Resourcing is turned off on this project. Enable it in Resources first." };
      }
      for (const rId of validRowIds) {
        const existing = store().sheet.assignments[rId as RowId] ?? [];
        if (existing.some((a) => a.resourceId === resourceId)) continue;
        store().assign(
          rId as RowId,
          AssignmentSchema.parse({ id: newId("assignment"), resourceId }),
        );
      }
      fields.push(`assigned ${res.name}`);
    }

    if (fields.length === 0) {
      return { error: "Choose at least one bulk edit change (progress, shift days, column value, or resource)." };
    }
    return { updatedRows: validRowIds.length, fields };
  },
});
