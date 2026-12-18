/**
 * Views — `spec.md` §6.8.
 *
 * A view is a saved way of looking at one or more sheets: a type, a column
 * selection, a filter, a sort or grouping, and type-specific settings. Views are
 * first-class objects — named, owned, shareable — which is the deliberate break
 * from the established schedulers' per-user unshareable layouts (§0.1).
 *
 * ⚠ Sharing a view is NOT sharing the sheet behind it (§14.4). The rows and
 * columns a view exposes are the whole of what its recipient may see, and that
 * is evaluated server-side per reader (`plan.md` invariant 6) — never here.
 */

import { z } from "zod";
import { idSchema } from "./ids";
import { UnderlaySchema } from "./underlay";

export const VIEW_TYPES = ["grid", "gantt", "board", "calendar", "map", "dashboard"] as const;

/**
 * §6.2's relationship-line modes.
 *
 * ⚠ Lives in `model`, not beside the rendering code that consumes it: it is a
 * saved view property and the store must know it, and `plan.md` §5's dependency
 * rule runs model → engine → render, never back.
 */
/**
 * §6.2 — "Bar labels are configurable — left, right, inside, above — each slot
 * bound to any column or a formula."
 *
 * ⚠ **Deliberately a SEPARATE model from the output template's slots**
 * (`output/template.ts`'s `LabelSlotSchema`), and that is the opposite call to
 * the one period bands got. A band says where a phase runs — a fact about the
 * programme, so screen and report must agree. A label slot is presentation, and
 * §12.5's whole claim is that the working view and the published artifact are
 * different objects: a report may well caption bars with the client's reference
 * while the working view shows the task name.
 *
 * The vocabulary is shared on purpose, `__name` sentinel included, so the two
 * read the same way even though they are not the same object.
 *
 * "Or a formula" needs nothing extra: a formula lives in a COLUMN (§3.6), so
 * binding a slot to that column binds it to the formula.
 */
/**
 * §6.2 — "Row height and bar height adjustable."
 *
 * ⚠ These live in `model` rather than in `render/layout.ts`, which is otherwise
 * the one module allowed an opinion about row geometry. `ViewSchema` needs the
 * default and the store needs the clamp, and §5's dependency rule runs
 * model → engine → render, never back. `layout.ts` re-exports them so a renderer
 * still reads geometry from one place, and keeps `barGeometry` itself.
 */
export const DEFAULT_ROW_HEIGHT = 26;
export const ROW_HEIGHT_MIN = 16;
export const ROW_HEIGHT_MAX = 64;

export function clampRowHeight(h: number): number {
  if (!Number.isFinite(h)) return DEFAULT_ROW_HEIGHT;
  return Math.round(Math.max(ROW_HEIGHT_MIN, Math.min(ROW_HEIGHT_MAX, h)));
}

/**
 * §6.2's divider, as the fraction of the width the GRID takes.
 *
 * ⚠ Here rather than in `render/ScheduleView.tsx` for `clampRowHeight`'s reason,
 * one paragraph up: `ViewSchema` needs the default and the store needs the
 * clamp, and §5's dependency rule runs model → engine → render, never back.
 *
 * ⚠ **Not clamped away from the extremes.** §6.2 asks for a divider "that can be
 * taken to either extreme", and **0** is how you get the standalone Gantt
 * `ScheduleView`'s header describes — a clamp to, say, 0.05..0.95 would quietly
 * delete the feature the gesture exists for.
 *
 * ⚠ This said **1** until 2026-08-14 and had the direction backwards. The ratio
 * is the fraction the GRID takes, so 1 is grid-only and 0 is the standalone
 * Gantt — which the field's own doc below states correctly, and which
 * `ScheduleView`'s render settles: the first pane is `width: split * 100%` and
 * holds the `Grid`. ⚠ Worth more than the typo: `ScheduleView` records that the
 * broken direction "went unnoticed" because **0 worked by accident** (a
 * zero-width pane cannot be shrunk further), so the one direction this comment
 * named was the one nobody could have caught it with.
 */
export const DEFAULT_SPLIT_RATIO = 0.45;

export function clampSplitRatio(r: number): number {
  if (!Number.isFinite(r)) return DEFAULT_SPLIT_RATIO;
  return Math.max(0, Math.min(1, r));
}

export const BAR_LABEL_SLOTS = ["left", "right", "inside", "above"] as const;
export type BarLabelSlot = (typeof BAR_LABEL_SLOTS)[number];

/** The sheet's first column, whatever it has been renamed to. */
export const NAME_COLUMN = "__name";

export const BarLabelsSchema = z
  .object({
    left: z.string().nullable().default(null),
    // Matches what the Gantt drew before slots existed, so nothing moves.
    right: z.string().nullable().default(NAME_COLUMN),
    inside: z.string().nullable().default(null),
    above: z.string().nullable().default(null),
  })
  .strict();

export type BarLabels = z.infer<typeof BarLabelsSchema>;

export const LINK_MODES = ["all", "critical", "chain", "none"] as const;
export type LinkMode = (typeof LINK_MODES)[number];
export type ViewType = (typeof VIEW_TYPES)[number];

export const FILTER_OPERATORS = [
  "equals",
  "notEquals",
  "contains",
  "notContains",
  "isEmpty",
  "isNotEmpty",
  "greaterThan",
  "lessThan",
  "greaterOrEqual",
  "lessOrEqual",
  "between",
  "isBefore",
  "isAfter",
  "isToday",
  "isInPast",
  "isInFuture",
  "isInNextDays",
  "isInLastDays",
  "isThisWeek",
] as const;

export type FilterOperator = (typeof FILTER_OPERATORS)[number];

export const FilterConditionSchema = z
  .object({
    columnId: idSchema("column"),
    op: z.enum(FILTER_OPERATORS),
    value: z.unknown().optional(),
  })
  .strict();

export const FilterSchema = z
  .object({
    combinator: z.enum(["and", "or"]).default("and"),
    conditions: z.array(FilterConditionSchema).default([]),
  })
  .strict();

/**
 * Is anything narrowing the sheet? — `spec.md` §3.4.
 *
 * ⚠⚠ **§3.4 names TWO things that hide a row and says they compose**: "a saved
 * filter narrows the sheet, then search narrows that." Which means "is this
 * sheet filtered" is a SPEC RULE, not an expression — and a spec rule that
 * grows a third clause has to grow in one place.
 *
 * ⚠ **It was hand-written in three, and the copies had already caused a bug.**
 * `view.clearFilter` cleared the SEARCH and left the filter while promising
 * every row back (fixed 2026-08-22), and `Toolbar.tsx` carried the correct
 * version throughout — its own comment records the same defect from the other
 * side: "This read `view.search` alone, so a §3.4 filter narrowed the sheet
 * while the toolbar showed no count at all."
 *
 * ⚠ Here for `TIER_UNITS`' reason directly above: §5's dependency rule runs
 * model → engine → render, so a shared answer lives in `model/`. The callers
 * are the toolbar, the grid's `arrange`, and `view.flatten` — three layers,
 * which is exactly why none of them could own it.
 *
 * ⚠ `search` is optional because `arrange`'s options make it so; a missing
 * search is not a search.
 *
 * ⚠⚠ **And a THIRD hider since 2026-10-03: "Show only critical"** (`criticalOnly`).
 * It grew here, in the one place, exactly as the note above says a third clause
 * must — so the toolbar's count, the grid's greyed context rows, Clear all
 * filters and its greying all learned it at once.
 */
export function isFiltering(view: { search?: string; filter?: Filter; criticalOnly?: boolean }): boolean {
  return Boolean(view.search?.trim()) || (view.filter?.conditions.length ?? 0) > 0 || view.criticalOnly === true;
}

/**
 * The screen's timescale units — `spec.md` §6.2.
 *
 * ⚠ In `model/` because three places need the same list: the view schema, the
 * Gantt that draws it, and the toolbar that offers it. That is the fifth time
 * this session a shared answer has had to live here; §5's dependency rule runs
 * model → engine → render, never back.
 */
/**
 * ⚠⚠ **FINEST FIRST, and the ORDER IS LOAD-BEARING.** `view.timescale` refuses a
 * pair whose upper tier is finer than its lower with
 * `TIER_UNITS.indexOf(upper) <= TIER_UNITS.indexOf(lower)`, and
 * `menuActions.test.ts` asserts the same of every offered pair. Appending
 * `"hour"` would have declared it COARSER THAN A YEAR and inverted both.
 */
export const TIER_UNITS = ["hour", "day", "week", "month", "quarter", "year"] as const;
export type TierUnit = (typeof TIER_UNITS)[number];

/**
 * A chosen tier pair: the coarse band above, the fine one below.
 *
 * ⚠ Nothing here forbids `upper` being finer than `lower`. A header reading
 * "day / month" is nonsense, and the PICKER is where that is prevented — it
 * offers pairs, not two free dropdowns. Validating it in the schema would mean
 * a saved view could fail to load because of a combination the UI cannot
 * produce, and a view is data (invariant 5).
 */
export const TimescalePairSchema = z
  .object({ upper: z.enum(TIER_UNITS), lower: z.enum(TIER_UNITS) })
  .strict();
export type TimescalePair = z.infer<typeof TimescalePairSchema>;

/**
 * The pairs a person may actually choose — §6.2's escape hatch from auto.
 *
 * ⚠ Here rather than in the Toolbar that first offered them, because the View
 * menu offers the same list and **a hand-kept second copy is the thing that goes
 * stale** — the argument `panel.*`'s registration loop and `withVisiblePanels`
 * both make. `menuActions.test.ts` compares the menu's derivation against this
 * constant rather than against a fixed list, so it holds as pairs are added.
 *
 * ⚠ **PAIRS, not two free dropdowns**, and only the four that read sensibly:
 * `view.timescale` refuses an upper tier finer than its lower one, and offering
 * a combination that is then refused is worse than not offering it.
 */
export const TIMESCALE_PAIRS: readonly { upper: TierUnit; lower: TierUnit; label: string }[] = [
  // ⚠ §4.2 — only legible on a sub-day programme, and only when zoomed right in.
  { upper: "day", lower: "hour", label: "Day / hour" },
  { upper: "week", lower: "day", label: "Week / day" },
  { upper: "month", lower: "week", label: "Month / week" },
  { upper: "quarter", lower: "month", label: "Quarter / month" },
  { upper: "year", lower: "quarter", label: "Year / quarter" },
];

/**
 * A saved view's BOARD and CALENDAR settings — §6.3's lanes and swimlanes, §6.4's person filter.
 *
 * ## Read by 0.6.5, written from 0.6.6, under schema 9 — no file-format number of their own
 *
 * 0.6.6 remembers these with a view. A saved view is a `.strict()` object in the file, so a key a
 * build does not know refuses the WHOLE FILE — and 9 is the number 0.6.5 ships at. The ruling
 * (2026-10-21) was to teach 0.6.5 to ACCEPT them before it is released rather than bump: 0.6.5 never
 * uses them, but it opens a 0.6.6 file and **keeps them through a save untouched**, so a 0.6.5 user
 * saving a 0.6.6 programme does not quietly strip its views. Both fields are optional and have NO
 * default, so a view that does not carry them is written back without them, byte for byte.
 *
 * ## ⚠⚠ A bad value is DROPPED, never a refusal
 *
 * Each setting is `.catch(undefined)`: a value that does not parse — a wrong type, a swimlane kind a
 * later build invented, an id of the wrong kind — reads as "this view says nothing about it", and the
 * next save writes it without. Refusing a programme because one view's board axis is malformed trades
 * the schedule for a way of looking at it (`commentsOf`' discipline in `io/amsq.ts`). The catch is
 * PER SETTING, so a bad swimlane does not take a good lane column with it; an unknown key inside
 * `board` or `calendar` is ignored rather than refused (zod's default strip, not `.strict()`).
 * ⚠ But each CHOICE (a swimlane, a person filter) is `.strict()`: an extra key there could change
 * what the choice means, so a choice this build does not fully understand is dropped, not guessed at.
 *
 * ⚠ **Shape only — nothing here checks the sheet.** A lane column that has since been deleted, a
 * swimlane column that is now the lane column, a person no longer in the pool: all of them parse and
 * all of them are kept. Whoever APPLIES a view must fall back (the first column that can be lanes; no
 * swimlanes; everyone), because a view is data (invariant 5) and the sheet moves under it.
 *
 * ⚠ **Discriminated, not the screen's sentinel strings.** 0.6.6's stores hold `"@people"` and
 * `"@nobody"` in the same string as an id; in the file each choice is its own shape, so no id can be
 * mistaken for a mode and no mode for an id.
 */
const SwimlanesSchema = z.discriminatedUnion("by", [
  /** No second axis. */
  z.object({ by: z.literal("none") }).strict(),
  /** One swimlane per person assigned to the tasks (§7.3), plus "Nobody assigned". */
  z.object({ by: z.literal("people") }).strict(),
  /** Another column's values. */
  z.object({ by: z.literal("column"), columnId: idSchema("column") }).strict(),
]);

export const BOARD_MODES = ["kanban", "moodboard"] as const;
export type BoardMode = (typeof BOARD_MODES)[number];

export const BoardViewSettingsSchema = z.object({
  /** §6.3's lane column. `null` (or absent) means the first column that can be lanes. */
  lanes: idSchema("column").nullable().optional().catch(undefined),
  /** §6.3's second axis. Absent means the view does not say. */
  swimlanes: SwimlanesSchema.optional().catch(undefined),
  /** Simple Kanban mode: hide due dates, overdue/critical badges, and date sorts on this board view. */
  hideDates: z.boolean().optional().catch(undefined),
  /** Board mode: structured Kanban lanes or freeform visual Mood Board / Design Board. */
  mode: z.enum(BOARD_MODES).optional().catch(undefined),
  /** Optional Kanban card/lane width in px saved per view. */
  cardWidth: z.number().int().min(180).max(520).nullable().optional().catch(undefined),
  /** Optional per-card minimum heights in px keyed by row id, saved per view. */
  cardHeights: z.record(z.number().int().min(64).max(600)).optional().catch(undefined),
  /** Whether Kanban card image cover thumbnails are shown. */
  showCovers: z.boolean().optional().catch(undefined),
});
export type BoardViewSettings = z.infer<typeof BoardViewSettingsSchema>;

const CalendarPersonSchema = z.discriminatedUnion("show", [
  /** Every task. */
  z.object({ show: z.literal("everyone") }).strict(),
  /** Only the tasks nobody is assigned to. */
  z.object({ show: z.literal("nobody") }).strict(),
  /**
   * Only the tasks this person is on. ⚠ `resourceId` is `z.string().min(1)`, not `idSchema`, because
   * that is what `AssignmentSchema.resourceId` is — the filter must be able to name anybody an
   * assignment can.
   */
  z.object({ show: z.literal("person"), resourceId: z.string().min(1) }).strict(),
]);

export const CalendarViewSettingsSchema = z.object({
  /** §6.4's person filter. Absent means the view does not say. */
  person: CalendarPersonSchema.optional().catch(undefined),
});
export type CalendarViewSettings = z.infer<typeof CalendarViewSettingsSchema>;

/**
 * Lift a pre-multi-level view's single `groupByColumnId` into `groupBy`.
 *
 * ⚠ An explicit `groupBy` WINS and the legacy key is dropped: a file carrying
 * both was written by something newer, and honouring the singular there would
 * silently discard levels two and beyond.
 */
function liftLegacyGroupBy(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const v = raw as Record<string, unknown>;
  const { groupByColumnId, ...rest } = v;
  if (Array.isArray(v.groupBy)) return rest;
  return typeof groupByColumnId === "string" ? { ...rest, groupBy: [groupByColumnId] } : rest;
}

export const ViewSchema = z
  .preprocess(
    liftLegacyGroupBy,
    z
  .object({
    id: idSchema("view"),
    name: z.string().min(1),
    type: z.enum(VIEW_TYPES),
    sheetId: idSchema("sheet"),
    /** Empty means every column. */
    columnIds: z.array(idSchema("column")).default([]),
    frozenColumnCount: z.number().int().min(0).default(0),
    filter: FilterSchema.optional(),
    /** §3.4 — a view property, never a destructive reorder of the sheet. */
    sort: z
      .array(z.object({ columnId: idSchema("column"), dir: z.enum(["asc", "desc"]) }))
      .default([]),
    /**
     * §3.4's grouping levels, outermost first. Empty means no grouping.
     *
     * ## ⛔⛔ THE LEGACY SINGULAR IS LIFTED HERE AND NOWHERE ELSE
     *
     * Views saved before multi-level grouping carry `groupByColumnId`, one id.
     * `ViewSchema` accepts it and folds it into `groupBy[0]` in the preprocess
     * below, so **every reader downstream sees exactly one shape**. The
     * alternative — both fields live, each site deciding which wins — is the
     * two-copies defect this repo has paid for four times in one release: a rule
     * written twice drifts, and the copy that drifts is never the one under test.
     *
     * ⚠ The old key is not re-emitted on save. A file written today opens in a
     * build from last week as UNGROUPED rather than wrongly grouped, which is
     * the failure direction that is visible instead of silent.
     */
    groupBy: z.array(idSchema("column")).default([]),
    /** §6.2's relationship-line mode — a Gantt type-specific setting (§6.8). */
    linkMode: z.enum(LINK_MODES).default("all"),
    /**
     * §6.2's timescale tiers, when the user has chosen them.
     *
     * ⚠ `null` means AUTO, which is what the Gantt has always done: it picks a
     * tier pair from pixel density so the header degrades gracefully as you
     * zoom instead of stepping. Auto stays the default — a programme that
     * re-labelled itself the moment someone zoomed would be worse than one that
     * does not — and this is the escape hatch for the reader who wants weeks on
     * a year-long job whatever the zoom says.
     *
     * ⚠ Distinct from §12.8's OUTPUT tiers (`output/scale.ts`), which allow
     * three tiers with fiscal years and project weeks. The screen has two and
     * no notion of a contract week; merging them was refused once already and
     * the reasons are in that file.
     */
    timescale: TimescalePairSchema.nullable().default(null),
    /** §6.2's four bar-label slots — a Gantt type-specific setting (§6.8). */
    barLabels: BarLabelsSchema.default({}),
    /**
     * §6.2 — "Row height [...] adjustable". ⚠ ONE value for the grid and the
     * Gantt: they are one view (§6.2) aligned by row index × row height, so two
     * heights is two panels drifting apart.
     */
    rowHeight: z.number().default(DEFAULT_ROW_HEIGHT),
    /** §6.8 — "named, described, and owned". */
    description: z.string().default(""),
    /**
     * ⚠ A NAME, not an identity. There are no accounts until Phase 4 (§13), so
     * this records who said they made it and nothing checks it.
     */
    owner: z.string().default(""),
    /**
     * §6.8's personal/shared split.
     *
     * ⚠ **This flag is not a permission.** Invariant 6: permission is evaluated
     * server-side, per reader, per row, per column. Until Phase 4 there is no
     * server and no reader, so `shared` records intent and enforces nothing —
     * and a client-side flag must never be mistaken for the real thing.
     */
    shared: z.boolean().default(false),

    // ---- the view state the app actually holds (§3.4) ----
    /** Free-text filter. Cheap, and what people reach for before conditions. */
    search: z.string().default(""),
    /** §3.4's toggle — drop ancestor context and list matches flat. */
    flatten: z.boolean().default(false),
    /**
     * §4.3 + §3.4 — "Show only critical": a FILTER that keeps the critical rows (plus their
     * summaries, greyed, as context). ⚠ Saved with the view because the filter is (§6.8: a view
     * is a filter, a sort, a grouping…), and counted by `isFiltering` like the other two hiders.
     */
    criticalOnly: z.boolean().default(false),
    /**
     * §6.2 — "Highlight critical path": the Gantt draws the critical bars and the critical driving
     * links strongly and mutes everything else (never hides it). A Gantt type-specific setting
     * like `linkMode`, so a saved view carries it (§6.8).
     */
    highlightCritical: z.boolean().default(false),
    /**
     * 0 = timeline only, 1 = grid only. The split the user left it at.
     *
     * ⚠ `null` means "the default", not "no split" — and it is what every view
     * saved before this was read carries, which is why `applyView` restores it
     * as `?? null` rather than coercing to a number. §6.2's own gesture depends
     * on 0 and 1 being ordinary values, so neither may stand in for "unset".
     */
    splitRatio: z.number().min(0).max(1).nullable().default(null),
    /** Optional saved Gantt zoom (`pxPerDay`); absent means leave current zoom unchanged. */
    zoomPxPerDay: z.number().finite().positive().optional(),
    /**
     * §6.6's underlays behind the Gantt's bars — "the underlay is a VIEW property, not sheet data".
     * Carried like `linkMode` and `barLabels`: in the live view state, and in every saved view.
     * ⚠ So an underlay nobody saved into a view is gone on reopen — the same rule as every other
     * Gantt view setting here, and the reason `view.setUnderlay`'s description says so.
     */
    underlays: z.array(UnderlaySchema).default([]),
    /**
     * §6.3 — soft WIP limits per lane, keyed by grouping column id and lane key.
     * Saved as part of the view state so a view captures board lane thresholds;
     * missing or cleared entries mean no limit for that lane.
     */
    boardWipLimits: z.record(z.record(z.number().int().positive())).default({}),
    /**
     * §6.3 — columns displayed on each Board card (in order). Empty uses the
     * default first two non-grouping visible columns.
     */
    boardFieldColumnIds: z.array(z.string()).default([]),
    /**
     * §6.3's board axes and §6.4's calendar person — WRITTEN and ACCEPTED (`BoardViewSettingsSchema`).
     * ⚠ No default: a view without them must be written back without them.
     */
    board: BoardViewSettingsSchema.optional().catch(undefined),
    calendar: CalendarViewSettingsSchema.optional().catch(undefined),
  })
  .strict(),
  );

export type View = z.infer<typeof ViewSchema>;
export type Filter = z.infer<typeof FilterSchema>;

/** Summarize active or saved view filters, sorts, flatten, and grouping for the Views panel. */
export function describeViewSummary(opts: {
  search?: string;
  filter?: { conditions?: readonly unknown[] } | null;
  sort?: readonly unknown[];
  flatten?: boolean;
  groupBy?: readonly string[];
  columns: readonly { id: string; name: string }[];
  emptyText?: string;
}): string {
  const bits: string[] = [];
  const search = opts.search?.trim() ?? "";
  if (search) bits.push(`filter "${search}"`);
  const rules = opts.filter?.conditions?.length ?? 0;
  if (rules > 0) bits.push(`${rules} filter ${rules === 1 ? "rule" : "rules"}`);
  const sorts = opts.sort?.length ?? 0;
  if (sorts > 0) bits.push(`${sorts} sort`);
  if (opts.flatten) bits.push("flattened");
  const groupNames = (opts.groupBy ?? [])
    .map((id) => opts.columns.find((c) => c.id === id)?.name ?? "a removed column")
    .filter((n) => n.length > 0);
  if (groupNames.length > 0) bits.push(`grouped by ${groupNames.join(" › ")}`);
  return bits.length ? bits.join(" · ") : (opts.emptyText ?? "no filter or sort");
}
