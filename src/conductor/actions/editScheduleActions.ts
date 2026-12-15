import { NO_ARGS, register, selectedRowRange, store } from "./context";
import { qualityCompleted } from "../automation";
import { z } from "zod";
import { CONSTRAINT_LABELS, CONSTRAINT_TYPES, type RowId } from "../../model";
import { findSystemColumn } from "../../model/column";
import { applyLevelling, proposeLevelling } from "../../engine/levelling";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useNoticeStore } from "../../state/noticeStore";
import { duplicateSentence } from "../../model/duplicateRows";
import { qualityScore } from "../../engine/schedule/quality";
import { qualityChecksFor } from "../../engine/schedule/qualityFor";
import { proposeDataDate } from "../../engine/proposal";
import { useSettingsStore } from "../../state/settingsStore";

// ---------------------------------------------------------------------------
// Edit and Insert
// ---------------------------------------------------------------------------

register({
  name: "edit.undo",
  title: "Undo",
  summary: "Step back one change",
  description: "Step back one change.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    store().undo();
    return null;
  },
});

register({
  name: "edit.redo",
  title: "Redo",
  summary: "Step forward one change",
  description: "Step forward one change.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    store().redo();
    return null;
  },
});

register({
  name: "row.insert",
  title: "Row",
  summary: "Add a row beside the selection, as a sibling of it",
  description:
    "Add a row beside the selection, as a sibling of it. ⚠ `position` is 'below' by default, which is what Ctrl/Cmd+Enter does. 'above' inserts before the row AND before its children — the sibling position a person means when they point at a summary row and say 'above this'.",
  kind: "mutate",
  params: z.object({
    afterRowId: z.string().optional(),
    position: z.enum(["above", "below"]).optional(),
  }),
  handler: ({ afterRowId, position }) => ({
    rowId: store().addRow((afterRowId ?? store().selection.rowId ?? undefined) as never, position),
  }),
});

register({
  name: "row.delete",
  title: "Delete row",
  summary: "Delete rows and their whole subtrees",
  description: "Delete rows and their whole subtrees. A child never survives its parent.",
  kind: "mutate",
  params: z.object({ rowIds: z.array(z.string()).optional() }),
  handler: ({ rowIds }) => {
    const ids = rowIds ?? (store().selection.rowId ? [store().selection.rowId as string] : []);
    if (ids.length) store().deleteRows(ids as never);
    return { deleted: ids.length };
  },
});

register({
  name: "row.indent",
  title: "Indent",
  summary: "Make the row a child of the one above it",
  description: "Make the row a child of the one above it. Its parent becomes a summary.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().indent(id as never);
    return null;
  },
});

register({
  name: "row.outdent",
  title: "Outdent",
  summary: "Move the row up one level in the hierarchy",
  description: "Move the row up one level in the hierarchy.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().outdent(id as never);
    return null;
  },
});

/**
 * §3.3's "drag to reorder", as an ACTION rather than a gesture.
 *
 * ⚠ **Moving a row used to be reachable by keyboard and by nothing else.**
 * `row.moveUp` / `row.moveDown` lived in `Grid.tsx`'s local command table, bound to
 * `Alt+Shift+↑/↓` — so the command palette, the agent surface, the MCP bridge and
 * automation all silently lacked a capability the product has had since Phase 1.
 * Invariant 9 exists for exactly that shape of gap, and the row grip is what made it
 * worth closing: a gesture and a chord that both mean "move this row" should dispatch
 * one action, not two implementations.
 */
register({
  name: "row.move",
  title: "Move row",
  summary: "Move a row — and its whole subtree — to a named destination, in ONE edit",
  description:
    "Move a row — and its whole subtree — to a named destination, in ONE edit. Exactly one of `beforeRowId`, `afterRowId` or `endOfRowId` says where: `beforeRowId` lands immediately above that row as a sibling of it; `afterRowId` lands after that row AND everything beneath it; `endOfRowId` appends as its last child, or as the last top-level row when it is null. ⚠ Prefer this over repeating `row.moveUp` — each one-step move is its own commit, undo step, history entry and wire diff, through intermediate orders nobody chose. ⚠ A row cannot be moved inside its own subtree; that is declined, not clamped.",
  kind: "mutate",
  params: z
    .object({
      rowId: z.string().optional(),
      beforeRowId: z.string().optional(),
      afterRowId: z.string().optional(),
      /** ⚠ Nullable AND optional, and the two differ: `null` is the end of the sheet. */
      endOfRowId: z.string().nullable().optional(),
    })
    .refine(
      (p) =>
        [p.beforeRowId !== undefined, p.afterRowId !== undefined, p.endOfRowId !== undefined].filter(
          Boolean,
        ).length === 1,
      { message: "Give exactly one of beforeRowId, afterRowId or endOfRowId." },
    ),
  handler: ({ rowId, beforeRowId, afterRowId, endOfRowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return null;
    const target =
      beforeRowId !== undefined
        ? { before: beforeRowId }
        : afterRowId !== undefined
          ? { after: afterRowId }
          : { endOf: endOfRowId ?? null };
    store().moveRowTo(id as never, target as never);
    return null;
  },
});

register({
  name: "row.moveUp",
  title: "Move row up",
  summary: "Move the row one position up, taking everything under it",
  description:
    "Move the row one position up, taking its subtree with it. ⚠ One STEP, expressed against the flat array — for a move to a known destination use `row.move`, which is one edit rather than a run of them.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().moveRow(id as never, -1);
    return null;
  },
});

register({
  name: "row.moveDown",
  title: "Move row down",
  summary: "Move the row one position down, taking everything under it",
  description:
    "Move the row one position down, taking its subtree with it. ⚠ One STEP — see `row.move` for a destination.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().moveRow(id as never, 1);
    return null;
  },
});

/**
 * Duplicate (2026-10-07) — Edit ▸ Duplicate, the grid's row menu and the bar menu all
 * dispatch this. The rules are `model/duplicateRows.ts`'s; the store commits them as one step.
 * ⚠ The notice is shown HERE, with Undo, so every door says the same sentence — the menu's
 * result sentence for this action is quiet for that reason.
 */
register({
  name: "rows.duplicate",
  title: "Duplicate",
  summary: "Copy the selected rows, and everything under a selected summary, directly below them",
  description:
    "Copy rows as one block placed directly below the last of them, at its level; a summary brings every row beneath it. The copies keep their names, values, formatting, resources and cost codes, and are selected afterwards. Links between copied rows are recreated between the copies; links to rows that were not copied are left off, so nothing outside is driven twice, and the notice says how many. Progress starts again on the copies: actual dates, remaining duration, percent complete and actual cost are cleared. Baselines, comments, attachments and Build quantity links stay with the originals. A locked row can be duplicated, and its copy is not locked. Give rows, or the selected rows are copied. One undo step.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids to copy; defaults to the selected rows"),
  }),
  handler: ({ rows }) => {
    const ids = rows ?? selectedRowRange();
    const unknown = ids.find((id: string) => !store().sheet.rows.some((r) => r.id === id));
    if (unknown) return { error: `No row ${unknown} on this sheet.` };
    const plan = store().duplicateRows(ids as RowId[]);
    if (!plan) return { error: "Select the rows to duplicate first." };
    const said = duplicateSentence(plan);
    useNoticeStore.getState().show(said, { undoAfter: store().sheet });
    return {
      duplicated: plan.rows.length,
      rows: plan.rows.map((r) => r.id as string),
      linksCopied: plan.linksKept,
      linksLeftOff: plan.linksDropped,
      said,
    };
  },
});

// ---------------------------------------------------------------------------
// Schedule — the menu no sibling product has (plan.md §7, Phase 3.5)
// ---------------------------------------------------------------------------

register({
  name: "schedule.read",
  title: "Read the schedule",
  summary: "Every row with its computed start, finish, float, criticality and status",
  description:
    "Every row with its computed start, finish, float, criticality and status — the whole schedule as the engine sees it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, derived } = store();
    if (!derived) return { rows: [], warnings: ["This sheet has no schedule enabled."] };
    const nameCol = sheet.columns[0].id;
    return {
      projectStart: derived.projectStart,
      projectFinish: derived.projectFinish,
      warnings: derived.warnings,
      rows: sheet.rows.map((r, i) => {
        const d = derived.tasks.get(r.id);
        return {
          number: i + 1,
          name: String(r.cells[nameCol] ?? ""),
          start: d?.start,
          finish: d?.finish,
          totalFloat: d?.totalFloat,
          critical: d?.critical,
          status: d?.status,
        };
      }),
    };
  },
});

register({
  name: "schedule.explain",
  title: "Why is this date?",
  summary: "For one row, what is driving its dates: the predecessor, the constraint, the calendar and its float",
  description:
    "For one row: the driving predecessor, the binding constraint, the calendar in force, float, and the non-working days inside its span. It is the answer to 'why did this move?', which is what a schedule review consists of.",
  kind: "read",
  params: z.object({ rowId: z.string().optional().describe("Defaults to the selected row") }),
  handler: ({ rowId }) => {
    const { sheet, derived, selection } = store();
    const id = rowId ?? selection.rowId;
    const r = id ? derived?.tasks.get(id) : undefined;
    if (!r) return { error: "No such row, or it has no computed dates." };
    const nameCol = sheet.columns[0].id;
    const label = (rid: string) => {
      const n = sheet.rows.findIndex((x) => x.id === rid) + 1;
      return `${n}. ${String(sheet.rows[n - 1]?.cells[nameCol] ?? "")}`;
    };
    const e = r.explanation;
    return {
      start: r.start,
      finish: r.finish,
      totalFloat: r.totalFloat,
      freeFloat: r.freeFloat,
      critical: r.critical,
      drivenBy: e.drivingPredecessor
        ? `${label(e.drivingPredecessor.id)} (${e.drivingPredecessor.type})`
        : "Nothing — it starts as early as the project allows.",
      otherPredecessors: e.otherPredecessors.map((x) => `${label(x.id)} — ${x.slackDays}d slack`),
      constraint: e.bindingConstraint ?? null,
      calendar: e.calendar,
      nonWorkingDaysInSpan: e.nonWorkingDaysInSpan.length,
      manualConflict: e.manualConflict ?? null,
      progress: e.progress ?? null,
    };
  },
});

register({
  name: "schedule.checkQuality",
  title: "Run the quality check",
  // ⚠ One palette line, 130 characters — `productCopy.test.ts` measures it.
  summary: "The DCMA 14-point assessment plus Sequence's own checks — pass, fail, why a check could not run, or that you switched it off",
  description:
    "The DCMA 14-point assessment plus Sequence's own additions. Each check reports pass, fail, or notApplicable WITH the reason it could not run — a 14-point report where four points quietly scored themselves is worse than one that admits to ten. A check the person has switched off in Scheduling ▸ Quality is still returned, with the status `deselected`: that is a DIFFERENT finding from notApplicable, which means the check asked for data nobody has.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    // ⚠ The ONE call — the Quality panel and §12.2's quality widget make the same one.
    const checks = qualityChecksFor(sheet, derived, useSettingsStore.getState().settings.quality)!;
    // §11.2 — "a schedule quality check completes" is a trigger. ⚠ Queued, not awaited: the check's
    // answer is the check's, and a rule it sets off lands in that rule's history.
    void qualityCompleted(checks);
    return { score: qualityScore(checks), checks };
  },
});

register({
  name: "schedule.takeBaseline",
  title: "Take a baseline…",
  summary: "Freeze today's computed dates under a name",
  description:
    "Freeze today's computed dates under a name. Append-only: an existing baseline is never overwritten, because a baseline is what a delay claim is argued against.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe('Something that means something in six months, e.g. "Rev C — approved 2026-03-14"'),
    takenBy: z.string().optional(),
    takenAt: z.string().optional().describe("ISO instant; defaults to now"),
  }),
  handler: ({ name, takenBy, takenAt }) => {
    store().takeBaseline(name, takenAt ?? new Date().toISOString(), takenBy);
    const list = store().sheet.baselines;
    const b = list[list.length - 1];
    return { id: b?.id, name: b?.name, rows: Object.keys(b?.rows ?? {}).length };
  },
});

register({
  name: "schedule.listBaselines",
  title: "Baselines…",
  summary: "Every baseline on this sheet, and which one variance compares against",
  description: "Every baseline on this sheet, and which one variance compares against.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet } = store();
    return {
      primaryId: sheet.schedule.primaryBaselineId,
      baselines: sheet.baselines.map((b) => ({
        id: b.id,
        name: b.name,
        takenAt: b.takenAt,
        rows: Object.keys(b.rows).length,
        partial: b.partial,
      })),
    };
  },
});

register({
  name: "schedule.setDataDate",
  title: "Set the data date…",
  summary: "The date all progress and variance is stated as of. Moving it re-forecasts every row still in progress",
  description:
    "The date all progress and variance is stated as of. Moving it re-forecasts every in-progress row's remainder — so it is BULK DATE MOVEMENT, which is always proposed as a diff rather than applied silently. Called normally it applies NOTHING and returns the rows that would move, largest movement first, with the project finish before and after. Pass `apply: true` to accept that diff and carry it out.",
  kind: "mutate",
  /**
   * ⚠ **The first guarded action in the product.** §3.1's `proposal` guard has
   * been implemented and tested since Phase 0 and was used by NOTHING — 71
   * actions, no guards — because levelling and scenario merge are Phase 6+.
   * This one moves dates in bulk today, and shipped as a plain mutate: an agent
   * could re-forecast an entire programme in one call with nothing shown to
   * anyone. `docs/hosting.md` §2.11 requires the server to enforce the same
   * refusal rather than trust a client that ignores it.
   */
  guard: "proposal",
  params: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    apply: z
      .boolean()
      .optional()
      .describe("Accept the proposed diff and move the dates. Omit to receive the diff only."),
  }),
  handler: ({ date, apply }) => {
    const s = store();
    const proposal = proposeDataDate(s.sheet, date);
    // ⚠ A blocked proposal is never applied, even with `apply: true`. Accepting
    // a diff that could not be computed would move dates nobody was shown.
    if (proposal.blocked) return { applied: false, ...proposal };
    if (!apply) return { applied: false, ...proposal };

    s.setSheet({ ...s.sheet, schedule: { ...s.sheet.schedule, dataDate: date } });
    return { applied: true, ...proposal };
  },
});

/**
 * §4.5's eight constraints — `Schedule ▸ Constraints ▸ …`, greyed since the menu
 * was written because no `schedule.constraint.*` action ever existed.
 *
 * ⚠⚠ **"Authorable through the constraint column" is true and badly overstates
 * it.** The column is a `dropdown` whose `options.values` is EMPTY — no system
 * dropdown in this product carries values — and the grid has **no dropdown cell
 * picker at all**, so a `dropdown` cell is a text box that accepts anything. The
 * only way to set a constraint before this action was to type the internal
 * identifier `startNoEarlierThan` into a hidden column, with the vocabulary
 * written down nowhere a user can reach. That is reachable in the sense that a
 * keyboard reaches it, and it is not a surface.
 *
 * ⚠ So this is an invariant 9 fix that also happens to be the first DISCOVERABLE
 * route: the menu spells the eight in English, which is what §4.5's own table
 * does.
 *
 * ⚠ **One commit, two cells** (§2.2's one-undo-step rule): the type and its date
 * land together, because a constraint whose date arrives in a second commit is a
 * row pinned to nothing for one press of undo.
 */
register({
  name: "schedule.constraint",
  title: "Set a constraint…",
  summary: "Put a constraint on the selected row, such as start no earlier than a given date",
  description:
    "The eight constraints on the selected row. ⚠ `asap` and `alap` take no date and CLEAR any existing one — a constraint date with no constraint to use it is a value nothing reads. The other six require a date. ⚠ Hard constraints (start-no-later-than, finish-no-later-than, must-start-on, must-finish-on) can drive float negative, which is intended and which the quality check counts — the engine preserves it rather than clamping.",
  kind: "mutate",
  params: z.object({
    type: z.enum(CONSTRAINT_TYPES),
    date: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Give a YYYY-MM-DD date, or omit it for asap/alap.")
      .optional()
      .describe("Required for the six dated constraints; ignored by asap and alap"),
  }),
  handler: ({ type, date }) => {
    const s = store();
    if (!s.selection.rowId) return { error: "Select a row first." };
    const typeCol = findSystemColumn(s.sheet.columns, "constraint");
    const dateCol = findSystemColumn(s.sheet.columns, "constraintDate");
    if (!typeCol || !dateCol) {
      return { error: "This sheet has no schedule, so a constraint would mean nothing." };
    }
    const dateless = type === "asap" || type === "alap";
    // ⚠ Refused rather than defaulted to today. A constraint is a commitment to a
    // DATE somebody chose; inventing one would pin a row to an arbitrary day and
    // look like it worked.
    // ⚠ In words: this reaches a person through the menu, and it said "startNoEarlierThan needs a date".
    if (!dateless && !date) return { error: `${(CONSTRAINT_LABELS as Record<string, string>)[type] ?? type} needs a date (YYYY-MM-DD).` };
    s.setCells([
      { rowId: s.selection.rowId, columnId: typeCol.id, value: type },
      { rowId: s.selection.rowId, columnId: dateCol.id, value: dateless ? null : date },
    ] as never);
    return { row: s.selection.rowId, constraint: type, date: dateless ? null : date };
  },
});

/**
 * §4.5's deadline — the writer the engine has been waiting for since Phase 1.
 *
 * ⚠⚠ **`Schedule ▸ Constraints ▸ Set a deadline…` named this action and it had
 * never existed**, which is how `TaskInput.deadline` stayed unreachable while
 * `schedule.ts` honoured it, `deadlineMissed` was produced and `App.tsx` drew
 * the badge. ROADMAP 1.6 said "✅ incl. deadlines" throughout.
 *
 * ⚠ **A plain `mutate`, unlike `schedule.setDataDate` above.** That one is
 * guarded because it moves dates in BULK; a deadline moves nothing at all —
 * §4.5's whole point is that it "never moves the schedule but raises a variance
 * flag". Guarding it would ask for consent to change no date.
 *
 * ⚠ Acts on the SELECTED row, the convention `schedule.rowDetail` uses, and an
 * empty date CLEARS rather than erroring: taking a promise back off a row is as
 * ordinary as making it, and there is no other way to do it once set.
 */
register({
  name: "schedule.deadline",
  title: "Set a deadline…",
  summary: "A date the selected row's finish must not pass. It warns rather than moving anything",
  description:
    "The deadline on the selected row — a date the finish must not pass. ⚠ It NEVER moves the schedule: unlike the eight constraints it sits beside in the menu, a deadline only raises a flag when the row finishes after it, which is why it is kept separate from constraints. Pass an empty date to clear it.",
  kind: "mutate",
  params: z.object({
    date: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Give a YYYY-MM-DD date, or an empty string to clear it.")
      .describe("YYYY-MM-DD, or empty to clear the deadline"),
  }),
  handler: ({ date }) => {
    const s = store();
    if (!s.selection.rowId) return { error: "Select a row first." };
    const col = findSystemColumn(s.sheet.columns, "deadline");
    // ⚠ Not an assertion — a sheet with the schedule off has no engine columns
    // at all (§1.2), and `reconcileSystemColumns` only repairs one that does.
    if (!col) return { error: "This sheet has no schedule, so a deadline would mean nothing." };
    s.setCell(s.selection.rowId, col.id, date === "" ? null : date);
    return { row: s.selection.rowId, deadline: date === "" ? null : date };
  },
});

register({
  name: "schedule.level",
  title: "Level resources…",
  summary: "Resolve resource over-allocation by delaying rows. It proposes the moves rather than making them",
  description:
    "Resolve resource over-allocation by delaying rows. Called normally it applies NOTHING and returns the suggested moves — each with the row, its current and proposed dates, the over-allocation being resolved, and whether the move fits inside the row's float — plus the knock-on to the project finish and any conflict it could NOT fix. Pass `accept` with the row ids you want to carry out. Levelling only ever delays; it never splits, stretches or re-rates anything.",
  kind: "mutate",
  /**
   * ⚠⚠ **The action `engine/proposal.ts` was written for.** Its header has said
   * since 2026-07-29 that "levelling and scenario merge are meant to reuse it
   * rather than grow their own"; `schedule.setDataDate` became the first guarded
   * action only because it moved dates before levelling existed. This is the
   * second, and the one `plan.md` invariant 4 names first.
   */
  guard: "proposal",
  params: z.object({
    withinFloatOnly: z
      .boolean()
      .optional()
      .describe(
        "The default (true). When false the project finish may move — a choice, never an assumption.",
      ),
    resourceIds: z.array(z.string()).optional().describe("Which resources to consider."),
    priorityColumnId: z
      .string()
      .optional()
      .describe("The priority column. Lower sorts first and is protected; blank moves first."),
    windowFrom: z.string().optional(),
    windowTo: z.string().optional(),
    accept: z
      .array(z.string())
      .optional()
      .describe(
        "Row ids from a previous call's moves. The whole accepted set lands as ONE undo step.",
      ),
  }),
  handler: ({ withinFloatOnly, resourceIds, priorityColumnId, windowFrom, windowTo, accept }) => {
    /**
     * ⚠⚠ **§15.2 keeps APPLYING a levelling proposal off the web surface — not
     * computing one.** Amended 2026-08-12 with the owner's decision; the spec
     * clause moved with it, because what a surface may do is behaviour.
     *
     * ⚠ The test is `accept`, not `hasTauri()` alone. Without `accept` this
     * action writes nothing — it returns a proposal — and `plan.md` §7's rule
     * that such operations are "refused by capability, not hidden" is about
     * consequence, which a read has none of.
     *
     * ⚠⚠ **The refusal stays on the APPLY path rather than moving to the panel.**
     * Guarding it in the UI would leave the action itself appliable on web by any
     * agent calling it directly — the capability rule enforced by whoever
     * happened to render a button. One chokepoint, as before.
     */
    /*
     * ⛔ **THE WEB REFUSAL THAT STOOD HERE WAS LIFTED BY THE OWNER, 2026-09-23** (WEB_PARITY.md #29):
     * applying is allowed on the web BEHIND CONFIRMATION. For an agent the confirmation is the
     * `proposal` guard, the same on both surfaces; for a person the panel asks before it dispatches
     * (`ui/webApply.ts`). The comment above records why it was refused — kept, because the reason
     * (high consequence) is what the confirmation now answers.
     */
    const s = store();
    const pool = useResourcePoolStore.getState().pool;
    const proposal = proposeLevelling(s.sheet, s.sheet.assignments, pool, {
      withinFloatOnly,
      resourceIds,
      priorityColumnId,
      window: windowFrom && windowTo ? { from: windowFrom, to: windowTo } : undefined,
    });

    // ⚠ A blocked proposal is never applied, even with `accept`. Accepting a diff
    // that could not be computed would move dates nobody was shown — the rule
    // `schedule.setDataDate` records.
    if (proposal.blocked) return { applied: false, ...proposal };
    if (!accept?.length) return { applied: false, ...proposal };

    /**
     * ⚠⚠ **ONE `setSheet`, so the whole accepted set is ONE undo step**, which
     * §7.6 requires outright. `setSheet` routes through the store's `commit`, so
     * applying move by move would put N entries on the undo stack and N diffs on
     * the wire for a single decision.
     */
    s.setSheet(applyLevelling(s.sheet, proposal.moves, accept));
    // ⚠ Reports what was ACCEPTED, not what was proposed: a caller that accepted
    // two of five moves should not read back a result claiming five.
    const applied = proposal.moves.filter((m) => accept.includes(m.rowId));
    return { applied: true, ...proposal, moves: applied };
  },
});

