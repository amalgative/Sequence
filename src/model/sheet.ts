/**
 * Sheets — `spec.md` §1.1, §1.2.
 *
 * **A sheet is not a schedule until you say so.** It starts as a plain typed
 * table: punch lists, RFI registers, submittal logs and risk registers are all
 * sheets and never need a date engine. Enabling the schedule adds the system
 * columns (§2.3) and puts the rows under the engine — that toggle is the only
 * thing separating a task list from a programme.
 */

import { z } from "zod";
import { QuantityBindingSchema } from "./quantityBinding";
import { AssignmentSchema } from "./assignment";
import { ResourceCalendarSchema } from "./resourceCalendar";
import { RecurrenceSchema } from "./recurrence";
import { CostAllocationSchema } from "./costCode";
import { ScenarioSchema } from "./scenario";
import { FragnetSchema, ImpactRecordSchema } from "./fragnet";
import { ColumnSchema } from "./column";
import { RowSchema } from "./row";
import { BaselineSchema } from "./baseline";
import { ViewSchema } from "./view";
import { ReportSchema } from "./report";
import { DashboardSchema } from "./dashboard";
import { SnapshotSchema } from "./snapshot";
import { PackSchema } from "./pack";
import { AutomationRuleSchema, AutomationRunSchema } from "./automation";
import { WorkflowRequestSchema } from "./workflowRequest";
import { DocumentLinkSchema, RECORD_TIME_FEED_MODES, RecordDelayReviewItemSchema } from "./interop";
import { SavedSearchSchema } from "./savedSearch";
import { FormatRuleSchema, RowFormatSchema } from "./formatting";
import { NamedStyleSchema } from "./namedStyle";
import { PeriodBandSchema } from "./periodBand";
import { MediaSchema, MilestoneMapSchema } from "./milestoneMap";
import { RowAttachmentSchema } from "./attachment";
import { ChecklistItemSchema } from "./checklist";
import { NetworkCanvasSchema } from "./networkCanvas";
import { MoodboardLayoutSchema } from "./moodboard";
import { SheetSummaryFieldSchema, SheetSummaryScenarioSchema } from "./sheetSummary";
import { idSchema } from "./ids";
import { LookaheadSettingsSchema } from "./lookAheadSettings";

/** `spec.md` §4.6 — a visible per-row mode, never a hidden property. */


/** `spec.md` §4.5. Order matches the spec's table. */
export const CONSTRAINT_TYPES = [
  "asap",
  "alap",
  "startNoEarlierThan",
  "startNoLaterThan",
  "finishNoEarlierThan",
  "finishNoLaterThan",
  "mustStartOn",
  "mustFinishOn",
] as const;
export type ConstraintType = (typeof CONSTRAINT_TYPES)[number];

/**
 * Each constraint as a person says it — the words the Schedule ▸ Constraints menu uses.
 *
 * ⚠ Keyed by the CANONICAL value, typed so a ninth constraint cannot ship without words. The table this
 * replaced (in `ui/resultSentence.ts`) was keyed by short codes nothing returns, so six of the eight
 * reached a person as `startNoEarlierThan` — found driving the app before 0.6.4.
 */
export const CONSTRAINT_LABELS: Readonly<Record<ConstraintType, string>> = {
  asap: "As soon as possible",
  alap: "As late as possible",
  startNoEarlierThan: "Start no earlier than",
  startNoLaterThan: "Start no later than",
  finishNoEarlierThan: "Finish no earlier than",
  finishNoLaterThan: "Finish no later than",
  mustStartOn: "Must start on",
  mustFinishOn: "Must finish on",
};

/** Constraints that can drive float negative — counted by the quality check (§5.4). */
export const HARD_CONSTRAINTS: ReadonlySet<ConstraintType> = new Set<ConstraintType>([
  "startNoLaterThan",
  "finishNoLaterThan",
  "mustStartOn",
  "mustFinishOn",
]);

/** `spec.md` §4.4. */
export const RELATIONSHIP_TYPES = ["FS", "SS", "FF", "SF"] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export {
  ScheduleSettingsSchema,
  SchedulingModeSchema,
  type ScheduleSettings,
  type SchedulingMode,
} from "./scheduleSettings";
import { ScheduleSettingsSchema, type ScheduleSettings } from "./scheduleSettings";
import { CostSettingsSchema } from "./costSettings";
import { SovSheetConfigSchema } from "./sov";

export const SheetSchema = z
  .object({
    id: idSchema("sheet"),
    name: z.string().min(1),
    columns: z.array(ColumnSchema).default([]),
    rows: z.array(RowSchema).default([]),
    /** §1.2. Off means a plain table — no Gantt, no Calendar, no engine. */
    scheduleEnabled: z.boolean().default(false),
    schedule: ScheduleSettingsSchema.default({}),
    /**
     * §8.5's cost settings — today, which EAC formula this programme forecasts
     * with. On the SHEET rather than a view by the owner's decision; the
     * reasoning is in `costSettings.ts` and is worth reading before moving it.
     */
    cost: CostSettingsSchema.default({}),
    /** Append-only. §5.1 — a baseline is never overwritten, only superseded. */
    baselines: z.array(BaselineSchema).default([]),
    /**
     * §6.8 — views are objects, saved with the sheet rather than per user. The
     * deliberate break from the established schedulers' unshareable per-user layouts (§0.1).
     */
    views: z.array(ViewSchema).default([]),
    /** §12.1 — reports, saved with the schedule like views, so they travel with the file. */
    reports: z.array(ReportSchema).default([]),
    /** §12.2 — dashboards, saved with the schedule like reports. */
    dashboards: z.array(DashboardSchema).default([]),
    /** §12.3 — frozen reports and dashboards: dated, named, immutable. */
    snapshots: z.array(SnapshotSchema).default([]),
    /** §12.10 — packs: ordered sets of outputs produced as one document. */
    packs: z.array(PackSchema).default([]),
    /** §11 — automation rules, in their stated order (§11.5: "run in a stated order, reorderable"). */
    automations: z.array(AutomationRuleSchema).default([]),
    /**
     * §11.1's run history. ⚠ Carried FORWARD across undo by `sheetStore` — undoing a run reverses its
     * edits, not the record that it ran. See `AutomationRunSchema`.
     */
    automationRuns: z.array(AutomationRunSchema).default([]),
    /**
     * §2.2's locked rows, by id — "a visible state, not a silent failure". ⚠ On the SHEET rather than
     * the row for `barOverrides`' reason: `Row` is split into real sqlite columns and a lock is none.
     */
    lockedRows: z.array(z.string()).default([]),
    /** §19 — named searches, saved with the schedule like views so they travel with the file. */
    savedSearches: z.array(SavedSearchSchema).default([]),
    /**
     * §6.5 — milestone maps: each saves only what a person PLACED (vertical positions, connectors,
     * annotations, underlays). Never a date — see `model/milestoneMap.ts`. Schema 7.
     */
    milestoneMaps: z.array(MilestoneMapSchema).default([]),
    /**
     * §6.6 — media anchored to ROWS, embedded in the file (owner's ruling), read by the Milestone
     * Map and the Gantt alike. On the sheet, not a view: "the anchor is bound to the row". Schema 7.
     */
    media: z.array(MediaSchema).default([]),
    /**
     * §5.5 — the look-ahead's remembered settings: length, start, grouping, predecessors, print
     * size (decided 2026-10-03: remembered with the schedule). On the SHEET for the reason
     * `model/lookAheadSettings.ts` gives. Schema 8 — see `io/amsq.ts` for why that is not a bump.
     * ⚠ Written WITHOUT an undo step and carried across undo (`sheetStore.setLookAheadSettings`):
     * choosing a window is not an edit to the programme.
     */
    lookAhead: LookaheadSettingsSchema.default({}),
    /** §6.8 — "settable as a sheet's default". Applied on open when set. */
    defaultViewId: z.string().nullable().default(null),
    /**
     * §3.5 — conditional formatting, an ORDERED list evaluated top to bottom.
     * Order is the semantics, so this is an array and never a map.
     */
    formatRules: z.array(FormatRuleSchema).default([]),
    /**
     * §6.2 / §12.8 — named period bands drawn behind the bars, on the Gantt AND
     * in output. ⚠ On the SHEET rather than on an output template, so the screen
     * and the report cannot disagree about where a phase runs. See
     * `model/periodBand.ts` for why that move was made.
     */
    periodBands: z.array(PeriodBandSchema).default([]),
    /**
     * The sync room this programme belongs to, or empty for a local-only one —
     * `plan.md` **A16**.
     *
     * ⚠ **It lives in the FILE and not in settings, and that is A16's shape rather
     * than a convenience.** The `.ammg` is a CACHE of the room: it carries the room
     * id, the last-seen Lamport clock and the queue of pending local ops, so that
     * opening the file knows what it is a cache OF. In settings it would be a
     * property of the person instead of the programme, and opening a second project
     * would silently join it to the first one's room.
     *
     * ⚠ **Empty is a real state, not a missing value.** "A project with no room has
     * no authority to defer to, so there the file is simply all there is" — the solo
     * desktop case is not a third mode, it is this one with an empty room id.
     *
     * ⚠ The clock and the pending queue are NOT here yet. They are the rest of
     * A16's cache and want building with the reconnect path (`spec.md` §15.4).
     */
    roomId: z.string().default(""),
    /**
     * §16.2's Build quantity links, by row id.
     *
     * ⚠ **Sheet-level for `barOverrides`' reason**: the Rust writer splits `Row` into real sqlite
     * columns (id, ord, parent_id, cells) and a binding is none of those, so everything outside
     * rows and columns travels as sheet metadata verbatim.
     *
     * ⚠⚠ **And for a second reason that is this feature's own**: a quantity is a value Sequence
     * neither authored nor can derive, so it must not sit in `row.cells`, which A5 reserves for
     * authored values. See `model/quantityBinding.ts`.
     *
     * ⚠ `.default([])` — a programme written before the Build link existed still opens.
     */
    quantityBindings: z.array(QuantityBindingSchema).default([]),
    /**
     * §6.2's per-bar manual overrides, by row id.
     *
     * ⚠ Sheet-level rather than a field on `Row`, because `Row` is split into
     * real sqlite columns by the Rust writer (A15: id, ord, parent_id, cells)
     * and an override is none of those. Everything outside rows and columns is
     * stored as sheet metadata verbatim, so this travels in the `.ammg` without
     * the Rust side learning anything about it.
     *
     * ⚠ An override is styling that no rule explains, which is why §6.2 requires
     * it to be FLAGGED wherever it applies.
     */
    barOverrides: z.record(RowFormatSchema).default({}),
    /**
     * §7.2 — "Enabling resourcing. Per project."
     *
     * ⚠ Separate from `scheduleEnabled`, exactly as §7.2 asks: "A project can run
     * scheduling without resourcing indefinitely; most first programmes do."
     * Making resourcing follow the schedule would put an assignment column on
     * every programme ever written, which is the noise §2.3's hidden columns
     * exist to avoid — and would make DCMA 10 start failing every one of them.
     */
    resourcingEnabled: z.boolean().default(false),
    /**
     * §8.1 — "Enabling costing. Per project, **independently of resourcing**."
     *
     * ⚠⚠ **Independent of `resourcingEnabled`, and §8.1 says so in its second
     * clause**: "a project may cost-load rows with fixed amounts and no resources
     * at all." Deriving this from resourcing — the tempting shortcut, since
     * §8.2's first source needs assignments — would make fixed-cost-only
     * budgeting impossible, which is how a great many programmes are actually
     * costed.
     */
    costingEnabled: z.boolean().default(false),
    /**
     * §7.3's assignments, by row id.
     *
     * ⚠ Sheet-level for `barOverrides`' and `quantityBindings`' reason — the Rust
     * writer splits `Row` into real sqlite columns and this is none of them — and
     * for a third that is §7.3's own: multiple resources per row, each with its
     * own units, rate and date sub-range, is a list of objects and not a cell
     * value. See `model/assignment.ts`.
     *
     * ⚠ `.default({})` — a programme written before resourcing existed still opens.
     */
    assignments: z.record(z.array(AssignmentSchema)).default({}),
    /**
     * §4.1's resource calendars — each person's own working week, hours and dated leave, by the
     * same resource id the assignments carry. See `model/resourceCalendar.ts` for why this is on
     * the sheet and not in the workspace pool: it moves dates, so it travels with the file.
     *
     * ⚠ `.default({})`, and `{}` MUST keep meaning "nobody has a calendar of their own" — every
     * row then schedules exactly as it did before this field existed (`resourceCalendarBaseline.test.ts`).
     * ⚠ Schema 9: `SheetSchema` is `.strict()`, so a build that predates the key would refuse the
     * file over it; the version turns that into "written by a newer version".
     */
    resourceCalendars: z.record(ResourceCalendarSchema).default({}),
    /**
     * Recurring tasks (0.6.5) — how each one repeats, keyed by its SUMMARY row's id, with the ids of
     * the occurrence rows it generated. See `model/recurrence.ts`: the occurrences are ordinary rows,
     * so the engine never reads this — it is the pattern a person can edit later, and the list of
     * which children it may re-date.
     *
     * ⚠ `.default({})`, and `{}` means "nothing repeats" — every older file opens and schedules exactly
     * as it did. ⚠ Joins schema 9's list (unreleased): `SheetSchema` is `.strict()`, so 0.6.4 refuses
     * a 0.6.5 file over it, and 9 already makes it say "written by a newer version".
     */
    recurrences: z.record(RecurrenceSchema).default({}),
    /**
     * §8.3's cost-code split, by row id.
     *
     * ⚠ On the SHEET while the CODES are workspace-level, and that split is the
     * point: the chart of accounts is a firm's standard, and which of its codes
     * this row's money lands under is this programme's business. Same shape as
     * `assignments` and for the same reasons — `Row` is split into real sqlite
     * columns and a list of shares is none of them.
     *
     * ⚠ `.default({})` — a programme written before §8.3 still opens, uncoded.
     */
    costAllocations: z.record(z.array(CostAllocationSchema)).default({}),
    /**
     * §4.10's scenarios — named, sandboxed forks of this programme.
     *
     * ⚠ On the SHEET so they travel with the file: §4.10 says a scenario "may be
     * kept indefinitely and re-diffed as the live sheet moves — which is what a
     * recovery programme actually is", and a recovery plan that vanished when you
     * sent somebody the programme would not be that.
     *
     * ⚠ A `Scenario` is NOT a `Sheet` — it carries rows, columns and schedule
     * settings and nothing else, which is what keeps this from being a recursive
     * type. `model/scenario.ts` says what it deliberately omits and why.
     */
    scenarios: z.array(ScenarioSchema).default([]),
    /**
     * §5.6's fragnets — named delay events, insertable into a scenario.
     *
     * ⚠ On the sheet rather than the workspace, unlike the resource pool and
     * cost codes. A fragnet is drawn against a particular programme's logic
     * ("late steel delivery" means something different on a different job), and
     * §8.6 has a change record CARRY one — a change record is project work.
     */
    fragnets: z.array(FragnetSchema).default([]),
    /** §5.6's impact records — the before/after and the inserted rows, together. */
    impacts: z.array(ImpactRecordSchema).default([]),
    /**
     * §8.8's Schedule of Values & Payment Application configuration, present only
     * on SOV sibling sheets so non-SOV `.amsq` documents omit the key cleanly.
     */
    sov: SovSheetConfigSchema.optional(),
    /**
     * §11.4's in-app update and approval requests created by automation rules.
     * Optional so existing `.amsq` fixtures omit the key cleanly.
     */
    workflowRequests: z.array(WorkflowRequestSchema).optional(),
    /** Optional per-project preference for how approved Record hours feed schedule progress. */
    recordTimeFeedMode: z.enum(RECORD_TIME_FEED_MODES).optional(),
    /** Optional document links per row for days-of-cover checks (degrades to plain URLs standalone). */
    documentLinks: z.record(z.array(DocumentLinkSchema)).optional(),
    /** Optional Record daily-log delay review queue (imported for review only; never auto-applied). */
    recordDelays: z.array(RecordDelayReviewItemSchema).optional(),
    /** Optional sheet-level saved formatting styles. */
    namedStyles: z.array(NamedStyleSchema).optional(),
    /** Optional published subscribable calendar feed links for this schedule. */
    calendarFeeds: z
      .array(
        z
          .object({
            id: z.string().min(1),
            name: z.string().min(1),
            url: z.string().min(1),
            webcalUrl: z.string().min(1),
            publishedAt: z.number(),
            eventCount: z.number().int().nonnegative(),
          })
          .strict(),
      )
      .optional(),
    /** §13.2 general file attachments anchored to rows. */
    attachments: z.array(RowAttachmentSchema).optional(),
    /** Per-row inline checklists (`checklists[rowId]`). */
    checklists: z.record(z.array(ChecklistItemSchema)).optional(),
    /** Interactive Network Diagram positions, connection mode, routing, and custom flow edges. */
    networkLayout: NetworkCanvasSchema.optional(),
    /** Freeform Mood Board / Design Board cards, section frames, and color swatches. */
    moodboard: MoodboardLayoutSchema.optional(),
    /** Sheet-level named scalar/formula variables (`[Field Name]#`). Omitted when empty. */
    summaryFields: z.array(SheetSummaryFieldSchema).optional(),
    /** Saved VE / What-If snapshots of editable `summaryFields` scalars. Omitted when empty. */
    summaryScenarios: z.array(SheetSummaryScenarioSchema).optional(),
  })
  .strict();

export type Sheet = z.infer<typeof SheetSchema>;

export function emptySchedule(): ScheduleSettings {
  return ScheduleSettingsSchema.parse({});
}
