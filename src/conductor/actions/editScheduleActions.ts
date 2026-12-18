import { NO_ARGS, register, selectedRowRange, store } from "./context";
import { qualityCompleted } from "../automation";
import { z } from "zod";
import { CONSTRAINT_LABELS, CONSTRAINT_TYPES, type RowId } from "../../model";
import {
  CHECKLIST_TEMPLATES,
  addChecklistItem,
  applyChecklistTemplate,
  removeChecklistItem,
  toggleChecklistItem,
} from "../../model/checklist";
import { findSystemColumn } from "../../model/column";
import { applyLevelling, evaluateLevellingSelection, proposeLevelling, type LevellingOptions } from "../../engine/levelling";
import { useLevellingReviewStore } from "../../state/levellingReviewStore";
import { explainPausesFor } from "../../engine/schedule/explainPauses";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useNoticeStore } from "../../state/noticeStore";
import { duplicateSentence } from "../../model/duplicateRows";
import { qualityScore } from "../../engine/schedule/quality";
import { qualityChecksFor } from "../../engine/schedule/qualityFor";
import { proposeDataDate } from "../../engine/proposal";
import { useSettingsStore } from "../../state/settingsStore";
import { bytesToBase64 } from "../../sync/publish";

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
    "Copy rows as one block placed directly below the last of them, at its level; a summary brings every row beneath it. The copies keep their names, values, formatting, resources and cost codes, and are selected afterwards. Links between copied rows are recreated between the copies; links to rows that were not copied are left off, so nothing outside is driven twice, and the notice says how many. Progress starts again on the copies: actual dates, remaining duration, percent complete and actual cost are cleared. Baselines, comments, attachments and Build quantity links stay with the originals. A locked row can be duplicated, and its copy is not locked. A recurring task copied with all of its occurrences (select the task) repeats on the same pattern; occurrences copied without it are ordinary tasks, and the notice says so. Give rows, or the selected rows are copied. One undo step.",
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
      recurringTasks: Object.keys(plan.recurrences).length,
      occurrencesAsOrdinaryTasks: plan.occurrencesAsTasks,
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
    "For one row: the driving predecessor, the binding constraint, the calendar in force, float, the non-working days inside its span, and — where its work is paused — each pause that moved its finish, as a sentence with the dates either side. It is the answer to 'why did this move?', which is what a schedule review consists of.",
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
      pauses: explainPausesFor(sheet, id!, r),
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
  name: "schedule.exportQualityCsv",
  title: "Export schedule quality scorecard (CSV)…",
  summary: "Export the DCMA 14-point and schedule health checks as RFC 4180 CSV",
  description: "Evaluates schedule health checks with active quality thresholds and formats the full scorecard and flagged row numbers as CSV.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const checks = qualityChecksFor(sheet, derived, useSettingsStore.getState().settings.quality)!;
    const rowNumberOf = (id: string) => sheet.rows.findIndex((r) => r.id === id) + 1;
    const { qualityChecksToCsv } = await import("../../output/qualityReport");
    const csv = qualityChecksToCsv(sheet.name, checks, rowNumberOf);
    return { name: sheet.name, csv };
  },
});

register({
  name: "schedule.exportQualityPdf",
  title: "Export schedule quality scorecard (PDF)…",
  summary: "Export the DCMA 14-point and schedule health checks as a paginated vector PDF",
  description: "Evaluates schedule health checks with active quality thresholds and plots a printable vector PDF scorecard (base64-encoded).",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const checks = qualityChecksFor(sheet, derived, useSettingsStore.getState().settings.quality)!;
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { qualityChecksToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/qualityReport"),
        import("../../output/pdf"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const rowNumberOf = (id: string) => sheet.rows.findIndex((r) => r.id === id) + 1;
    const pages = qualityChecksToPdfPages(sheet.name, checks, {
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
      rowNumberOf,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return { name: sheet.name, pages: pages.length, bytes: bytes.length, base64: bytesToBase64(bytes) };
  },
});

register({
  name: "baseline.exportVarianceCsv",
  title: "Export baseline variance scorecard (CSV)…",
  summary: "Export task-by-task variances against the active or selected baseline as CSV",
  description:
    "Computes baseline start/finish variance across non-summary tasks against the active primary baseline (or `baselineId`) and formats the scorecard as RFC-4180 CSV.",
  kind: "read",
  params: z.object({ baselineId: z.string().optional() }),
  handler: async ({ baselineId }) => {
    const { sheet, derived } = store();
    if (!sheet.baselines.length) return { error: "Take a baseline first to export variances." };
    const { baselineVarianceToCsv } = await import("../../output/baselineReport");
    const { csv, summary } = baselineVarianceToCsv(sheet, derived, baselineId);
    if (!summary.baselineId) return { error: "No active baseline selected to compare against." };
    return {
      name: sheet.name,
      baselineName: summary.baselineName,
      slipped: summary.slipped,
      rowCount: summary.baselined,
      csv,
    };
  },
});

register({
  name: "baseline.exportVariancePdf",
  title: "Export baseline variance scorecard (PDF)…",
  summary: "Export the baseline variance scorecard and slipping tasks as a paginated vector PDF",
  description:
    "Computes baseline start/finish variance against the active primary baseline (or `baselineId`) and renders a paginated vector PDF report (base64-encoded).",
  kind: "read",
  params: z.object({ baselineId: z.string().optional() }),
  handler: async ({ baselineId }) => {
    const { sheet, derived } = store();
    if (!sheet.baselines.length) return { error: "Take a baseline first to export variances." };
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { baselineVarianceToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/baselineReport"),
        import("../../output/pdf"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const { pages, summary } = baselineVarianceToPdfPages(sheet, derived, {
      baselineId,
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    if (!summary.baselineId) return { error: "No active baseline selected to compare against." };
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return {
      name: sheet.name,
      baselineName: summary.baselineName,
      slipped: summary.slipped,
      pageCount: pages.length,
      pdfBase64: bytesToBase64(bytes),
    };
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
    if (store().scenarioEdit) {
      return {
        error: "A scenario is open for editing, and a baseline records the live schedule's dates. Return to the live schedule first (Schedule ▸ Scenarios ▸ Return to the live schedule).",
      };
    }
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

const LEVEL_OPTION_PARAMS = {
  withinFloatOnly: z
    .boolean()
    .optional()
    .describe(
      "The default (true): keep the finish date, moving tasks only within their float. False lets the project finish move — a choice, never an assumption.",
    ),
  resourceIds: z.array(z.string()).optional().describe("Which resources to consider. Omit for all of them."),
  rowIds: z
    .array(z.string())
    .optional()
    .describe("The only rows that may move. Omit for any row. Days with none of these rows booked are left alone."),
  priorityColumnId: z
    .string()
    .optional()
    .describe("The priority column. Lower sorts first and is protected; blank moves first."),
  windowFrom: z.string().optional().describe("First day to level, YYYY-MM-DD. Needs windowTo too."),
  windowTo: z.string().optional().describe("Last day to level, YYYY-MM-DD. Needs windowFrom too."),
};

type LevelOptionParams = {
  withinFloatOnly?: boolean;
  resourceIds?: string[];
  rowIds?: string[];
  priorityColumnId?: string;
  windowFrom?: string;
  windowTo?: string;
};

function levellingOptionsOf(p: LevelOptionParams): LevellingOptions {
  return {
    withinFloatOnly: p.withinFloatOnly,
    resourceIds: p.resourceIds,
    rowIds: p.rowIds,
    priorityColumnId: p.priorityColumnId,
    window: p.windowFrom && p.windowTo ? { from: p.windowFrom, to: p.windowTo } : undefined,
  };
}

function levellingScope(): { scenarioId: string | null; scope: string } {
  const s = store();
  const id = s.scenarioEdit?.scenarioId ?? null;
  const scenario = id ? s.sheet.scenarios.find((x) => x.id === id) : undefined;
  return id
    ? { scenarioId: id, scope: `scenario “${scenario?.name ?? id}” — the live schedule is not touched` }
    : { scenarioId: null, scope: "the live schedule" };
}

function levellingProposalFor(p: LevelOptionParams) {
  const s = store();
  const pool = useResourcePoolStore.getState().pool;
  return proposeLevelling(s.sheet, s.sheet.assignments, pool, levellingOptionsOf(p));
}

function applyLevellingNow(p: LevelOptionParams, accept: string[], basis?: string) {
  const s = store();
  const pool = useResourcePoolStore.getState().pool;
  const options = levellingOptionsOf(p);
  const proposal = proposeLevelling(s.sheet, s.sheet.assignments, pool, options);
  if (proposal.blocked) return { applied: false, ...proposal };
  if (basis !== undefined && basis !== proposal.basis) {
    return {
      applied: false,
      error: "The schedule has changed since that proposal was made, so its moves are not the ones on offer now. Propose again and review the new moves.",
      basis: proposal.basis,
    };
  }
  const proposed = new Set(proposal.moves.map((m) => m.rowId));
  const strangers = accept.filter((id) => !proposed.has(id));
  if (basis !== undefined && strangers.length) {
    return { applied: false, error: `Not moves of this proposal: ${strangers.join(", ")}. Accept only row ids from its moves.` };
  }
  if (!accept.some((id) => proposed.has(id))) {
    return { applied: false, ...proposal, error: "None of those rows is a move of this proposal, so nothing was applied." };
  }
  const selection = evaluateLevellingSelection(s.sheet, s.sheet.assignments, pool, proposal, accept, options);
  s.setSheet(applyLevelling(s.sheet, proposal.moves, accept));
  const applied = proposal.moves.filter((m) => accept.includes(m.rowId));
  return {
    applied: true,
    ...proposal,
    moves: applied,
    projectFinish: selection.projectFinish,
    unresolved: selection.remaining,
    ...levellingScope(),
  };
}

register({
  name: "schedule.levelPropose",
  title: "Propose levelling",
  summary: "Suggest which tasks to delay so nobody is booked beyond their capacity. Changes nothing",
  description:
    "Resolve resource over-allocation by delaying tasks — as a PROPOSAL that changes nothing. Returns each suggested move: the task, its current and proposed dates, how many working days later it starts (`delayWorkingDays`, on the task's own calendar), the over-allocation it resolves (person, day, load against capacity), its float before (`floatBefore`) and whether the move fits inside it, and how far the project finish moves if that move alone were applied (`finishImpactDays`, working days). Also the project finish before and after the whole proposal, and every over-allocated day it could NOT resolve, each with its reason in words. Levelling only ever delays; it never splits, stretches or re-rates anything. It never moves a task that has started, an occurrence of a recurring task (each keeps the date its pattern gave it — the other tasks move around it), or a task with a constraint somebody set other than start-no-earlier-than; a resource's own working calendar and leave are its capacity. Pass `accept` (row ids from the moves) to also get `selection`: the finish, the rows that would move and the conflicts left if exactly those were applied. Pass the returned `basis` to schedule.levelApply so it applies exactly what was reviewed. While a scenario is open the proposal is about the scenario.",
  kind: "read",
  params: z.object({
    ...LEVEL_OPTION_PARAMS,
    accept: z
      .array(z.string())
      .optional()
      .describe("Row ids from the moves: also report what applying exactly these would do. Nothing is applied."),
  }),
  handler: ({ accept, ...p }) => {
    const s = store();
    const pool = useResourcePoolStore.getState().pool;
    const proposal = levellingProposalFor(p);
    const selection =
      accept && !proposal.blocked
        ? evaluateLevellingSelection(s.sheet, s.sheet.assignments, pool, proposal, accept, levellingOptionsOf(p))
        : undefined;
    return { applied: false, ...proposal, ...(selection ? { selection } : {}), ...levellingScope() };
  },
});

register({
  name: "schedule.levelApply",
  title: "Apply levelling",
  summary: "Carry out the levelling moves you accepted, as one step you can undo",
  description:
    "Carry out the accepted moves of a levelling proposal (see schedule.levelPropose), as ONE undo step. Give the same options the proposal was made with, `accept` (row ids from its moves) and the proposal's `basis`: the proposal is made again and, if the schedule has changed so that its moves differ from the ones reviewed, nothing is applied and you are asked to propose again. Each accepted task gets a start-no-earlier-than constraint on its proposed start. Returns the moves applied, the project finish before and after them, and the over-allocated days they leave, each with its reason. On the live schedule this is an ordinary edit, shared with everyone working on it; while a scenario is open it changes only the scenario.",
  kind: "mutate",
  guard: "proposal",
  params: z.object({
    ...LEVEL_OPTION_PARAMS,
    accept: z.array(z.string()).min(1).describe("Row ids from the proposal's moves. The whole set lands as ONE undo step."),
    basis: z
      .string()
      .optional()
      .describe("The proposal's `basis`. When given, nothing is applied unless a fresh proposal still has exactly those moves."),
  }),
  handler: ({ accept, basis, ...p }) => applyLevellingNow(p, accept, basis),
});

register({
  name: "schedule.level",
  title: "Level resources…",
  summary: "Resolve resource over-allocation by delaying rows. It proposes the moves rather than making them",
  description:
    "Resolve resource over-allocation by delaying rows. Called normally it applies NOTHING and returns the suggested moves — each with the row, its current and proposed dates, the over-allocation being resolved, and whether the move fits inside the row's float — plus the knock-on to the project finish and any conflict it could NOT fix, with the reason. Pass `accept` with the row ids you want to carry out. Levelling only ever delays; it never splits, stretches or re-rates anything. ⚠ The combined form of schedule.levelPropose and schedule.levelApply, kept for callers that already use it; those two add the working-day figures, a preview of a subset, and a check that the moves applied are the ones reviewed.",
  kind: "mutate",
  guard: "proposal",
  params: z.object({
    ...LEVEL_OPTION_PARAMS,
    accept: z
      .array(z.string())
      .optional()
      .describe(
        "Row ids from a previous call's moves. The whole accepted set lands as ONE undo step.",
      ),
  }),
  handler: ({ accept, ...p }) => {
    if (!accept?.length) {
      const proposal = levellingProposalFor(p);
      return { applied: false, ...proposal };
    }
    return applyLevellingNow(p, accept);
  },
});

register({
  name: "schedule.levelReview",
  title: "Level resources…",
  summary: "Open the levelling review: see the suggested moves, accept or reject each, then apply",
  description:
    "Open the levelling review for the schedule on screen (the scenario, while one is open). It proposes moves that clear over-allocation and shows them as ghost bars on the Gantt; the person accepts or rejects each, sees the project finish change as they do, and applies the accepted set as one undo step. Nothing changes until they apply. `resource` (id or name) levels just that person — Level this person; `selected: true` lets only the selected tasks move — Level selected tasks. `withinFloatOnly: false` starts with the finish allowed to move. Opening it changes nothing.",
  kind: "read",
  params: z.object({
    resource: z.string().optional().describe("Level only this resource — id or name."),
    selected: z.boolean().optional().describe("Only the selected tasks may move."),
    withinFloatOnly: z.boolean().optional().describe("false to start with the finish date allowed to move."),
  }),
  handler: ({ resource, selected, withinFloatOnly }) => {
    const s = store();
    if (!s.sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled, so there is nothing to level." };
    if (!s.sheet.resourcingEnabled) {
      return { error: "Resourcing is not enabled on this project, so there is nothing to level. Turn it on in the Resources panel." };
    }
    let resourceIds: string[] = [];
    if (resource) {
      const pool = useResourcePoolStore.getState().pool;
      const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
      if (!found) return { error: `No resource ${resource} in the pool. Call resource.pool to list them.` };
      resourceIds = [found.id];
    }
    let rowIds: string[] = [];
    if (selected) {
      rowIds = selectedRowRange();
      if (rowIds.length === 0) return { error: "Select the tasks to level first." };
    }
    useLevellingReviewStore.getState().show({
      resourceIds,
      rowIds,
      ...(withinFloatOnly === false ? { withinFloatOnly: false } : {}),
    });
    return { opened: "levelling review", resourceIds, rowIds, ...levellingScope() };
  },
});

register({
  name: "row.checklist.list",
  title: "List row checklist",
  summary: "List checklist items for a row",
  description: "List inline checklist items and completion counts for a row (defaults to the selected row).",
  kind: "read",
  params: z.object({ rowId: z.string().optional().describe("Row id; defaults to the selected row") }),
  handler: ({ rowId }) => {
    const s = store();
    const id = rowId ?? s.selection.rowId;
    if (!id) return { error: "Select a row first." };
    const items = s.sheet.checklists?.[id] ?? [];
    return { rowId: id, items };
  },
});

register({
  name: "row.checklist.add",
  title: "Add checklist item",
  summary: "Append a checklist item to a row",
  description: "Append an inline checklist item to a row (defaults to the selected row). One undo step.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional().describe("Row id; defaults to the selected row"),
    text: z.string().min(1).describe("Checklist item text"),
  }),
  handler: ({ rowId, text }) => {
    const s = store();
    const id = (rowId ?? s.selection.rowId) as RowId | null;
    if (!id || !s.sheet.rows.some((r) => r.id === id)) return { error: "Row not found." };
    const next = addChecklistItem(s.sheet.checklists?.[id], text);
    s.setRowChecklist(id, next);
    return { rowId: id, count: next.length, items: next };
  },
});

register({
  name: "row.checklist.toggle",
  title: "Toggle checklist item",
  summary: "Check or uncheck a checklist item on a row",
  description: "Set or toggle a checklist item's completion state on a row. One undo step.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional().describe("Row id; defaults to the selected row"),
    itemId: z.string().min(1).describe("Checklist item id"),
    done: z.boolean().optional().describe("Explicit checked state; omit to toggle"),
  }),
  handler: ({ rowId, itemId, done }) => {
    const s = store();
    const id = (rowId ?? s.selection.rowId) as RowId | null;
    if (!id || !s.sheet.rows.some((r) => r.id === id)) return { error: "Row not found." };
    const next = toggleChecklistItem(s.sheet.checklists?.[id], itemId, done);
    s.setRowChecklist(id, next);
    return { rowId: id, items: next };
  },
});

register({
  name: "row.checklist.remove",
  title: "Remove checklist item",
  summary: "Remove a checklist item from a row",
  description: "Delete an inline checklist item from a row. One undo step.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional().describe("Row id; defaults to the selected row"),
    itemId: z.string().min(1).describe("Checklist item id"),
  }),
  handler: ({ rowId, itemId }) => {
    const s = store();
    const id = (rowId ?? s.selection.rowId) as RowId | null;
    if (!id || !s.sheet.rows.some((r) => r.id === id)) return { error: "Row not found." };
    const next = removeChecklistItem(s.sheet.checklists?.[id], itemId);
    s.setRowChecklist(id, next);
    return { rowId: id, count: next.length, items: next };
  },
});

register({
  name: "row.checklist.applyTemplate",
  title: "Apply checklist template",
  summary: "Append reusable inspection, review, handoff, or closeout checklist steps to a row",
  description:
    "Appends a named reusable checklist template to a row (deduplicating items already present, case-insensitively). One undo step.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional().describe("Row id; defaults to the selected row"),
    templateId: z.string().min(1).describe("Checklist template id (site-inspection, submittal-review, design-handoff, closeout-punch)"),
  }),
  handler: ({ rowId, templateId }) => {
    const s = store();
    const id = (rowId ?? s.selection.rowId) as RowId | null;
    if (!id || !s.sheet.rows.some((r) => r.id === id)) return { error: "Row not found." };
    const tpl = CHECKLIST_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return { error: `Unknown checklist template "${templateId}".` };
    const before = s.sheet.checklists?.[id] ?? [];
    const next = applyChecklistTemplate(before, templateId);
    s.setRowChecklist(id, next);
    return {
      rowId: id,
      templateId,
      templateName: tpl.name,
      added: next.length - before.length,
      count: next.length,
      items: next,
    };
  },
});

