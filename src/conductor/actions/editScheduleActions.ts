import { localToday, NO_ARGS, register, selectedRowRange, store } from "./context";
import { qualityCompleted } from "../automation";
import { rowLabel } from "../../model/rowLabel";
import { z } from "zod";
import { CONSTRAINT_LABELS, CONSTRAINT_TYPES, type RowId } from "../../model";
import { findSystemColumn } from "../../model/column";
import { applyLevelling, proposeLevelling } from "../../engine/levelling";
import { costMapFor, costReadersFor, rowCosts } from "../../engine/cost";
import { compressionCandidates } from "../../engine/compression";
import { compareBaselines } from "../../engine/windows";
import { delayWindowsForSheet } from "../../engine/delayWindows";
import { diffScenario } from "../../engine/scenarioDiff";
import { allocationProblem, rollUpByCostCode } from "../../model/costCode";
import { useCostCodeStore } from "../../state/costCodeStore";
import { projectEarnedValue } from "../../engine/earnedValue";
import { currencySymbol, CURRENCY_CODE_RE, EAC_FORMULAS, exchangeRateAt, type EacFormula } from "../../model/costSettings";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useNoticeStore } from "../../state/noticeStore";
import { duplicateSentence } from "../../model/duplicateRows";
import { qualityScore } from "../../engine/schedule/quality";
import { qualityChecksFor } from "../../engine/schedule/qualityFor";
import { proposeDataDate } from "../../engine/proposal";
import { evaluateDataDateCadence } from "../../engine/dataDateCadence";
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

register({
  name: "cost.earnedValue",
  title: "Earned value",
  summary: "The eleven earned-value metrics at the data date, per row and rolled up for the project",
  description:
    "The eleven metrics at the data date — PV, EV, AC, CV, SV, CPI, SPI, EAC, ETC, VAC and TCPI — per row and rolled up for the project. EV is measured on % Complete (PHYSICAL), never the duration percentage: they are separate columns, and a CPI computed from duration progress looks exactly like a CPI and is not one. Every EAC names the formula that produced it, and anything that could not be computed says why.",
  kind: "read",
  params: z.object({
    formula: z
      .enum(EAC_FORMULAS)
      .optional()
      .describe("The selectable EAC formula. Defaults to the one chosen for this schedule (CPI-based if none was chosen)."),
  }),
  handler: ({ formula }) => {
    const { sheet } = store();
    // ⚠ The schedule's OWN formula when none is passed (2026-10-02), as the row panel and the
    // dashboard widgets use — so every surface quotes the same forecast. It was a bare "cpi".
    const chosen: EacFormula = formula ?? sheet.cost?.eacFormula ?? "cpi";
    /**
     * ⚠ Summaries are excluded, as they are from `rowCosts` and from the CPM
     * passes: a parent's budget is its children's, and rolling both up counts
     * every pound twice.
     * ⛔ Through `projectEarnedValue` — the ONE reader the S-curve and the
     * dashboard's cost widgets call too, so the three cannot disagree.
     */
    const { formulaLabel, project, rows } = projectEarnedValue(sheet, chosen);

    return {
      formula: chosen,
      // ⚠⚠ §8.5's requirement, carried in the payload rather than left to the
      // caller: "the formula in use is named on every report that carries an EAC".
      formulaLabel,
      project,
      rows,
    };
  },
});

register({
  name: "cost.currencies",
  title: "Show programme currencies & exchange rates",
  summary: "List the programme's base currency, exchange rates, and any unrated foreign currencies",
  description:
    "Show the active schedule's base currency, its configured exchange rates (including effective dates), foreign currencies referenced in the workspace resource pool, and any missing conversions that leave task costs indeterminate.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet } = store();
    const baseCurrency = sheet.cost?.baseCurrency ?? "USD";
    const exchangeRates = sheet.cost?.exchangeRates ?? [];
    const pool = useResourcePoolStore.getState().pool;
    const poolCurrencies = new Set<string>();
    for (const res of pool) {
      for (const r of res.rates) {
        if (r.currency && CURRENCY_CODE_RE.test(r.currency)) {
          poolCurrencies.add(r.currency);
        }
      }
    }
    const asOf = sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "1970-01-01";
    const missingRates = [...poolCurrencies].filter(
      (c) => c !== baseCurrency && exchangeRateAt(exchangeRates, c, baseCurrency, asOf) === null,
    );
    return {
      baseCurrency,
      symbol: currencySymbol(baseCurrency),
      exchangeRates,
      poolCurrencies: [...poolCurrencies].sort(),
      missingRates: missingRates.sort(),
    };
  },
});

register({
  name: "cost.setBaseCurrency",
  title: "Set programme base currency",
  summary: "Set the reporting currency that multi-currency costs convert into",
  description:
    "Set the three-letter currency code used as the programme's reporting base currency for cost totals, cash flow, and earned value.",
  kind: "mutate",
  params: z.object({
    currency: z.string().regex(/^[A-Za-z]{3}$/).describe("Three-letter ISO currency code such as USD, EUR, or GBP"),
  }),
  handler: ({ currency }) => {
    const code = currency.trim().toUpperCase();
    store().setBaseCurrency(code);
    return {
      baseCurrency: code,
      symbol: currencySymbol(code),
    };
  },
});

register({
  name: "cost.setExchangeRate",
  title: "Set currency exchange rate",
  summary: "Set an exchange rate from a foreign currency to the base currency",
  description:
    "Store or update a positive exchange rate converting one foreign currency into the programme base currency, optionally effective from a given date.",
  kind: "mutate",
  params: z.object({
    currency: z.string().regex(/^[A-Za-z]{3}$/).describe("Three-letter foreign currency code"),
    rateToBase: z.number().positive().describe("Units of the programme base currency per 1 unit of this currency"),
    effectiveFrom: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional()
      .describe("Optional YYYY-MM-DD effective date; omit or null for an undated baseline rate"),
  }),
  handler: ({ currency, rateToBase, effectiveFrom }) => {
    const code = currency.trim().toUpperCase();
    const base = store().sheet.cost?.baseCurrency ?? "USD";
    if (code === base) {
      return { error: `${code} is already the programme base currency and converts at 1.` };
    }
    const from = effectiveFrom ?? null;
    store().setExchangeRate(code, rateToBase, from);
    return {
      currency: code,
      rateToBase,
      effectiveFrom: from,
      baseCurrency: base,
    };
  },
});

register({
  name: "cost.removeExchangeRate",
  title: "Remove currency exchange rate",
  summary: "Remove an exchange rate entry from the programme",
  description:
    "Remove a specific dated/undated exchange rate entry, or all exchange rates for a currency when no date is specified.",
  kind: "mutate",
  params: z.object({
    currency: z.string().regex(/^[A-Za-z]{3}$/).describe("Three-letter foreign currency code"),
    effectiveFrom: z.string().nullable().optional().describe("Specific effective date to remove, or omit to remove all entries for the currency"),
  }),
  handler: ({ currency, effectiveFrom }) => {
    const code = currency.trim().toUpperCase();
    const before = store().sheet.cost?.exchangeRates ?? [];
    const matching = before.filter((r) => {
      if (r.currency.toUpperCase() !== code) return false;
      if (effectiveFrom === undefined) return true;
      return (r.effectiveFrom ?? null) === (effectiveFrom ?? null);
    });
    if (matching.length === 0) {
      return { currency: code, removed: 0, remaining: before.length };
    }
    store().removeExchangeRate(code, effectiveFrom);
    const after = store().sheet.cost?.exchangeRates ?? [];
    return {
      currency: code,
      removed: matching.length,
      remaining: after.length,
    };
  },
});

register({
  name: "cost.byCode",
  title: "Cost by code",
  summary: "The same money as the WBS rollup, read up the cost-code tree instead",
  description:
    "The cost breakdown structure — the same money as the WBS rollup, read up the cost-code tree instead. Returns each code's own and rolled-up total, plus the cost that is UNCODED and the cost coded to a code this workspace does not hold. Neither is folded into a code: inventing a home for unclassified money is how a cost report comes to balance while being wrong.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    if (!sheet.costingEnabled) {
      return { error: "Costing is not enabled on this project." };
    }
    const costs = rowCosts(
      derived,
      sheet.assignments,
      useResourcePoolStore.getState().pool,
      costReadersFor(sheet),
    );
    const codes = useCostCodeStore.getState().codes;
    const rolled = rollUpByCostCode(costs, sheet.costAllocations, codes);
    /**
     * ⚠ §8.3's split problems are surfaced with the totals rather than left for
     * a caller to recompute: a chart of accounts that balances because 10% of a
     * row was never coded is the failure this reports.
     */
    const problems = Object.entries(sheet.costAllocations)
      .map(([rowId, split]) => ({ rowId, problem: allocationProblem(split) }))
      .filter((p): p is { rowId: string; problem: string } => p.problem !== null);
    return { ...rolled, problems };
  },
});

/**
 * §4.10's three, drawn in the menu bar since Phase 3.5 and registered nowhere
 * until 2026-08-12 — so they rendered greyed and dispatching one threw.
 */
register({
  name: "schedule.scenario.new",
  title: "New scenario…",
  summary: "Fork this schedule into a named sandbox that reschedules on its own and notifies nobody",
  description:
    "Fork this schedule into a named, sandboxed copy that reschedules independently and notifies nobody. It carries rows, columns and schedule settings — not baselines, comments or history, each for a stated reason. The live sheet is untouched.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe("`Recovery — 6 week pull`, not `Scenario 2`."),
    at: z.string().describe("ISO instant. ⚠ Supplied, never Date.now() — the model is clock-free."),
    by: z.string().optional(),
  }),
  handler: ({ name, at, by }) => {
    const s = store();
    if (!s.sheet.scheduleEnabled) {
      return { error: "This sheet has no schedule enabled, so there is nothing to fork." };
    }
    const created = s.forkScenario(name, at, by);
    return { id: created.id, name: created.name, rows: created.rows.length };
  },
});

register({
  name: "schedule.scenario.diff",
  title: "Compare with live",
  summary: "What a scenario changed: rows added and removed, every date and cost movement, and the effect on the finish",
  description:
    "The scenario diff: rows added, rows removed, and every date AND COST movement between a scenario and the live schedule, plus the knock-on to the project finish. Reports what it could not compute rather than returning an empty diff.",
  kind: "read",
  params: z.object({ scenarioId: z.string().min(1) }),
  handler: ({ scenarioId }) => {
    const { sheet } = store();
    const scenario = sheet.scenarios.find((s2) => s2.id === scenarioId);
    if (!scenario) return { error: `No scenario with id ${scenarioId}.` };
    return diffScenario(sheet, scenario, useResourcePoolStore.getState().pool);
  },
});

register({
  name: "schedule.scenario.remove",
  title: "Discard a scenario",
  summary: "Delete a scenario and everything in it. The live schedule is untouched",
  description:
    "Delete a scenario and everything in it. ⚠ The LIVE schedule is untouched; a scenario is a fork, so discarding one throws away only the what-if. ⚠ Irreversible except by undo, and it is not merged first: anything you wanted keeping should be merged before this.",
  kind: "mutate",
  /**
   * ⚠ NOT guarded. §3.1's `proposal` guard is for bulk DATE MOVEMENT, and this
   * moves no dates in the live programme — `schedule.scenario.merge` carries the
   * guard because it writes back, and this deliberately does not.
   */
  params: z.object({ scenarioId: z.string().min(1) }),
  handler: ({ scenarioId }) => {
    const s = store();
    const scenario = s.sheet.scenarios.find((x) => x.id === scenarioId);
    // ⚠ Named rather than silently a no-op: an agent that mistyped an id and got
    // `{removed:true}` would believe a scenario was gone that still exists.
    if (!scenario) return { removed: false, error: `No scenario with id ${scenarioId}.` };
    s.removeScenario(scenarioId);
    return { removed: true, scenarioId, name: scenario.name };
  },
});

register({
  name: "cost.allocate",
  title: "Split a row across cost codes",
  summary: "How one row's cost is divided between cost codes. Replaces the whole split rather than adding to it",
  description:
    "A second tree over the same money — how one row's cost is divided between cost codes. ⚠ Replaces the WHOLE split rather than adding to it: shares are read together, and an add-one-code call invites a caller to leave the total at 130% one call at a time. Pass an empty list to uncode the row. ⚠ Shares are percentages. A split that does NOT total 100 is accepted and REPORTED — an unbalanced split is reported rather than scaled, because a chart of accounts that always balances and is sometimes wrong is the worst combination available. The reply carries `total` and `balanced`.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    allocations: z.array(z.object({ codeId: z.string().min(1), share: z.number().min(0).max(100) })),
  }),
  handler: ({ rowId, allocations }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { allocated: false, reason: "No row given and none selected." };
    const sheet = store().sheet;
    if (!sheet.rows.some((r) => r.id === id)) {
      return { allocated: false, reason: `No row ${id} on this sheet.` };
    }

    /**
     * ⚠⚠ **REPORTED, never refused and never normalised.** The first draft of
     * this action rejected any split not totalling 100, which would have
     * contradicted a decision `CostPanel` states outright: "§8.3's splits are
     * reported when they do not total 100, never scaled — a chart of accounts
     * that always balances and is sometimes wrong is the worst combination
     * available." It would also have made the action strictly less capable than
     * the panel, which writes intermediate totals routinely — `setShare` edits
     * one share at a time and passes through 60/60 on the way to 60/40.
     *
     * ⚠ So the figure travels back instead. An agent gets told what it built.
     */
    const total = allocations.reduce((sum: number, a: { share: number }) => sum + a.share, 0);

    const codes = useCostCodeStore.getState().codes;
    const unknown = allocations
      .map((a: { codeId: string }) => a.codeId)
      .filter((c: string) => !codes.some((x) => x.id === c));
    if (unknown.length) {
      return { allocated: false, reason: `No cost code ${unknown.join(", ")}. Call cost.byCode to list them.` };
    }

    store().setCostAllocation(id as never, allocations);
    return {
      allocated: true,
      rowId: id,
      codes: allocations.length,
      total,
      // ⚠ Named so a caller cannot miss it, without the call failing.
      balanced: allocations.length === 0 || Math.abs(total - 100) < 0.001,
    };
  },
});

register({
  name: "schedule.scenario.merge",
  title: "Merge back…",
  summary: "Merge a scenario back into the live schedule, whole or row by row, as a single undo step",
  description:
    "Merge a scenario back into the live schedule, whole or row by row. Pass `accept` with the row ids to take; the whole accepted set lands as ONE undo step. ⚠ Accepting a row the scenario ADDED inserts it, and one it REMOVED deletes it. Columns are never merged. The scenario is kept afterwards, so it can be re-diffed.",
  kind: "mutate",
  /**
   * ⚠ Guarded, because this is bulk date movement by any reading — `plan.md`
   * invariant 4 names scenario merge in the same breath as levelling, and
   * `engine/proposal.ts` was written for both.
   */
  guard: "proposal",
  params: z.object({
    scenarioId: z.string().min(1),
    accept: z
      .array(z.string())
      .optional()
      .describe("Row ids from a `diff` call. Omit to receive the diff without merging."),
  }),
  handler: ({ scenarioId, accept }) => {
    const s = store();
    const scenario = s.sheet.scenarios.find((s2) => s2.id === scenarioId);
    if (!scenario) return { error: `No scenario with id ${scenarioId}.` };

    const diff = diffScenario(s.sheet, scenario, useResourcePoolStore.getState().pool);
    // ⚠ A blocked diff is never merged, even with `accept` — accepting a
    // comparison that could not be computed would move dates nobody was shown.
    // The rule `schedule.setDataDate` and `schedule.level` both record.
    if (diff.blocked) return { applied: false, ...diff };
    if (!accept?.length) return { applied: false, ...diff };

    /**
     * ⚠⚠ **§15.2 keeps scenario MERGE off the web surface — but not the diff.**
     * The refusal is here rather than at the top of the handler for that reason:
     * a browser may fork and compare all it likes, and only the operation that
     * changes the live programme is withheld. `plan.md` §7's table calls these
     * "refused by capability, not hidden", which is what this is.
     *
     * ⚠ `schedule.level` refuses at the TOP of its handler instead, because
     * §15.2 lists "levelling" wholesale rather than naming a step. The asymmetry
     * follows the spec's own wording and is not an oversight.
     */
    /*
     * ⛔ Lifted with levelling's, 2026-09-23 — allowed on the web behind confirmation. The guard is
     * the agent's confirmation; `ui/webApply.ts` is the person's.
     */

    s.mergeScenario(scenarioId, accept);
    return { applied: true, merged: accept.length, ...diff };
  },
});

register({
  name: "schedule.compression",
  title: "Compression assistant",
  summary: "Candidates for shortening the schedule: the rows on the critical path, longest first",
  description:
    "The candidates for shortening the schedule: the rows ON THE CRITICAL PATH, ranked longest first, with their duration, float, assigned resources and cost. It ranks and proposes; it does not act. ⚠ Rows with float are excluded — shortening one moves nothing, and offering it sends somebody to spend money on a row that is not the constraint. ⚠ Cost to CRASH is not computed: there is no crash model to compute it from.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const costs = sheet.costingEnabled
      ? costMapFor(derived, sheet.assignments, useResourcePoolStore.getState().pool, costReadersFor(sheet))
      : new Map();
    return compressionCandidates(
      derived,
      (rowId) => rowLabel(sheet.rows, sheet.columns, rowId),
      sheet.assignments,
      useResourcePoolStore.getState().pool,
      costs,
    );
  },
});

register({
  name: "schedule.fragnet.insert",
  title: "Insert a fragnet…",
  summary: "Model a delay as a small set of linked rows inside a scenario, and report what it costs the finish",
  description:
    "The fragnet insertion: model a delay event as a small set of rows with logic, insert it INTO A SCENARIO (never the live schedule), recalculate, and record the effect on the project finish as a named impact record. ⚠ The before/after is measured against the scenario as it stood, not against live — otherwise every other change the scenario carries is attributed to this delay.",
  kind: "mutate",
  /**
   * ⚠ Guarded. Inserting a delay event moves the project finish, which is bulk
   * date movement by any reading — `plan.md` invariant 4, and the same guard
   * levelling and scenario merge carry.
   */
  guard: "proposal",
  params: z.object({
    fragnetId: z.string().min(1),
    scenarioId: z.string().min(1).describe("Always a scenario, never the live schedule."),
    attachToRowId: z.string().min(1).describe("The row the fragnet hangs off."),
    name: z.string().optional().describe("The impact record's name. Defaults to the fragnet's."),
    at: z.string().describe("ISO instant. ⚠ Supplied, never Date.now()."),
  }),
  handler: ({ fragnetId, scenarioId, attachToRowId, name, at }) => {
    const record = store().insertFragnet(fragnetId, scenarioId, attachToRowId, name ?? "", at);
    if (!record) return { error: "No such fragnet or scenario on this sheet." };
    return record;
  },
});

register({
  name: "schedule.windows",
  title: "Windows analysis",
  summary: "Compare two baselines over a chosen window and report what moved, worst slip first",
  description:
    "The windows analysis: compare two baselines over a chosen window and report what moved, worst slip first, with rows added and removed named as scope change. ⚠ It reports MOVEMENT, NOT CAUSATION — a row that slipped inside its float caused nothing, and saying which row moved the project finish is forensic delay analysis, which is out of scope for this version. `critical` is carried so slippage that mattered can be told from slippage that did not. ⚠ Two points in HISTORY are not offered: the log is cell-level deltas, so reconstructing a past schedule from a possibly-trimmed log would compare against a schedule that never existed.",
  kind: "read",
  params: z.object({
    before: z.string().min(1).describe("Baseline id. ⚠ Direction is YOUR ordering, not the capture dates."),
    after: z.string().min(1),
    windowFrom: z.string().optional(),
    windowTo: z.string().optional(),
  }),
  handler: ({ before, after, windowFrom, windowTo }) => {
    const { sheet, derived } = store();
    const a = sheet.baselines.find((b) => b.id === before);
    const b = sheet.baselines.find((x) => x.id === after);
    if (!a) return { error: `No baseline with id ${before}.` };
    if (!b) return { error: `No baseline with id ${after}.` };
    return compareBaselines(
      a,
      b,
      (rowId) => rowLabel(sheet.rows, sheet.columns, rowId),
      windowFrom && windowTo ? { from: windowFrom, to: windowTo } : null,
      // ⚠ Only when the sheet actually schedules — otherwise `critical` stays
      // null, which says "nobody asked" rather than "off the critical path".
      derived ? (rowId) => derived.tasks.get(rowId)?.critical ?? false : undefined,
    );
  },
});

/**
 * §5.6's windows analysis, window by window — `engine/delayWindows.ts`, and the
 * clause under §5.6 that defines it.
 *
 * ⚠ The description is for the person reading the command palette as much as for
 * an agent, so it says what the windows are, what is charged and what is not
 * known in plain words, with no document references.
 */
register({
  name: "schedule.windows.finish",
  title: "Windows analysis: the finish, baseline to baseline",
  summary: "How far the finish moved between each baseline and the next, and which driving rows it is charged to",
  description:
    "Splits the schedule into windows, one between each whole-schedule baseline and the next in the order they were taken. For each window it reports how far the project finish moved in working days (or a milestone's, if you name one), the rows driving the finish when the window closed, and how the movement is charged to them: each driving row carries the time it added beyond what reached it from the row before, so the charges add up to the movement. A row that slipped inside its float is not on the driving rows and is charged nothing. Rows new in a window are charged together as added scope. Baselines that cover only a selection are left out and named. ⚠ A baseline keeps dates, not links, so the driving rows are traced through the links as they are now. This measures the movement; it does not settle cause, concurrency or entitlement.",
  kind: "read",
  params: z.object({
    milestoneRowId: z
      .string()
      .optional()
      .describe("Measure to this row's finish instead of the project finish."),
    baselineIds: z
      .array(z.string())
      .optional()
      .describe("Baseline ids in the order to compare them. Omit to use every whole-schedule baseline, oldest first."),
  }),
  handler: ({ milestoneRowId, baselineIds }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled." };
    if (milestoneRowId && !sheet.rows.some((r) => String(r.id) === milestoneRowId)) {
      return { error: `No row with id ${milestoneRowId}.` };
    }
    return delayWindowsForSheet(sheet, (rowId) => rowLabel(sheet.rows, sheet.columns, rowId), {
      milestoneRowId,
      baselineIds,
    });
  },
});

register({
  name: "schedule.dataDateCadence",
  title: "Check data-date reporting cadence",
  summary: "Check whether the schedule's data date is on track, due, or overdue for the reporting cadence",
  description:
    "Evaluate the active schedule's data date against the configured reporting cadence (manual, weekly, fortnightly, or monthly), returning the next expected reporting date, days overdue, and how many rows a rollover to that date would move.",
  kind: "read",
  params: z.object({
    asOf: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Reference YYYY-MM-DD date; defaults to today"),
  }),
  handler: ({ asOf }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled." };
    const cadence = useSettingsStore.getState().settings.progress.dataDateCadence;
    const today = asOf ?? localToday();
    const res = evaluateDataDateCadence(sheet.schedule.dataDate, cadence, today);
    let affectedRows: number | null = null;
    if (res.nextDate) {
      const prop = proposeDataDate(sheet, res.nextDate);
      if (!prop.blocked) affectedRows = prop.changes.length;
    }
    return {
      ...res,
      asOf: today,
      affectedRows,
    };
  },
});
