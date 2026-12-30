/**
 * Columns — `spec.md` §2.
 *
 * A column is a typed field. Type-specific configuration lives in `options`,
 * which is deliberately loose: the shared invariants are validated here and the
 * specifics are passed through, the same discipline the servers' vendored markup
 * schema uses. That is what lets a column type gain an option without a schema
 * version bump.
 */

import { z } from "zod";
import { idSchema } from "./ids";

/** `spec.md` §2.1. */
export const COLUMN_TYPES = [
  "text",
  "number",
  "currency",
  "percent",
  "date",
  "duration",
  "checkbox",
  "dropdown",
  "contact",
  "symbol",
  "attachmentCount",
  "commentCount",
  "formula",
  "autoNumber",
  "createdBy",
  "createdAt",
  "modifiedBy",
  "modifiedAt",
  "linkToSheet",
  /**
   * §16.2's Build quantity — volume, area, length or count, taken off the model.
   *
   * ⚠⚠ **Read-only here, and owned by the OTHER PRODUCT.** Build owns the quantity because it is
   * derived from geometry; Sequence owns the duration and the cost. Its value does not live in
   * `row.cells` — see `model/quantityBinding.ts` for why a value Sequence neither authored nor can
   * derive needs a third home.
   */
  "quantity",
  "predecessors",
  "resourceAssignment",
  /**
   * §4.1's per-row working calendar — the column a row names its calendar in.
   *
   * ⚠⚠ **EVERY READER, NO COLUMN — the third instance of the shape `deadline` and
   * `resourceAssignment` record above it, and `factory.test.ts` had named it as
   * such since 2026-08-24.** `bridge.ts` has read `calendarId: str(cellOf(row,
   * cols.calendar))` on every row, `schedule.ts` resolves it against the compiled
   * calendars with row → project precedence and warns when a row names one that is
   * not defined — and no column has ever existed to hold the value.
   *
   * ⚠ Authored, not derived. `system` marks a stable identity rather than engine
   * ownership, exactly as `constraint`, `deadline` and §4.7's three actuals do:
   * which calendar a row works to is something a person decided.
   *
   * ⚠⚠ **The value is the calendar's `id`, not its name.** `schedule.ts` matches
   * `TaskInput.calendarId` against `CalendarDef.id`, and a name is a label somebody
   * may rename — renaming a calendar must not silently re-plan every row that named
   * it. Empty means the project calendar, which is what every stored row holds.
   */
  "calendar",
] as const;

export type ColumnType = (typeof COLUMN_TYPES)[number];

/**
 * Columns `spec.md` §3.4 allows grouping by — "any dropdown, contact, symbol or
 * date column".
 *
 * ⚠ Lives here, in `model`, rather than beside the grouping code in `render`.
 * It is a statement about column TYPES, and the store has to consult it to
 * refuse an invalid group — `plan.md` §5's dependency rule runs one way, so the
 * store reaching into `render` for this would have inverted it.
 *
 * The list is the spec's, not an oversight to be helpfully widened: grouping by
 * a free-text column produces one group per row, which is a slower way of
 * drawing an ungrouped sheet.
 */
export const GROUPABLE_COLUMN_TYPES = ["dropdown", "contact", "symbol", "date"] as const;

export function isGroupable(column: { type: ColumnType }): boolean {
  return (GROUPABLE_COLUMN_TYPES as readonly string[]).includes(column.type);
}

/**
 * Types the user never authors — the engine or the system owns every value.
 * `spec.md` §2.1 marks them read-only; `plan.md` A5 is why it matters on the
 * wire: a derived value must never travel as an edit.
 */
export const DERIVED_COLUMN_TYPES: ReadonlySet<ColumnType> = new Set([
  /**
   * ⚠⚠ **§16.2's quantity is here, and it stretches what this set MEANS.** Every other member is
   * derived by *Sequence's own engine or system*; a quantity is derived by **Build**. The rule is
   * the same one either way — *the user never authors it, so a derived value must never travel as
   * an edit* (A5 on the wire) — and putting it here reuses the one refusal path rather than
   * adding a second. ⚠ The difference that matters: the others can be RECOMPUTED here and a
   * quantity cannot, so it is stored (in a binding) while they are not.
   */
  "quantity",
  "attachmentCount",
  "commentCount",
  "formula",
  "autoNumber",
  "createdBy",
  "createdAt",
  "modifiedBy",
  "modifiedAt",
]);

export function isDerived(type: ColumnType): boolean {
  return DERIVED_COLUMN_TYPES.has(type);
}

/**
 * Column types a person may CREATE — §2.1's authored set.
 *
 * ⚠⚠ **Not simply "everything that is not derived".** Three more are excluded
 * and each for its own reason:
 *
 * - `predecessors` and `resourceAssignment` are SYSTEM singletons. The engine
 *   finds its predecessors column by `column.system`, not by type, so a second
 *   one of the same TYPE would render a full predecessors editor that nothing
 *   reads — a control that looks like it works and changes no date. §4.4's logic
 *   lives in one column per sheet.
 * - `linkToSheet` is cross-sheet, and §1.2's cross-project work is in *Beyond*.
 *   Offering it would create a column whose values can never resolve.
 * - `calendar` is a SYSTEM singleton for the same reason as `predecessors`, and
 *   the reason is mechanical rather than stylistic: `bridge.ts` finds it with
 *   `findSystemColumn(sheet.columns, "calendar")`, which returns ONE. A second
 *   calendar column would render a full picker whose value the engine never
 *   reads — a control that looks like it works and changes no date.
 *   ⚠⚠ **`scheduleSettings.ts` and `command-register.mjs` both diagnosed the old
 *   state as *"`calendar` is not in `CREATABLE_COLUMN_TYPES`"*, and that was a
 *   description of what was missing, NOT a specification of the fix.** The fix is
 *   the one `deadline` got: a system column the factory creates, shipping hidden.
 *
 * ⚠ Derived by `DERIVED_COLUMN_TYPES` rather than listed out, so a type added
 * to that set drops out of here without anybody remembering to.
 */
export const CREATABLE_COLUMN_TYPES: readonly ColumnType[] = COLUMN_TYPES.filter(
  (t) => !DERIVED_COLUMN_TYPES.has(t) && !["predecessors", "resourceAssignment", "linkToSheet", "calendar"].includes(t),
);

export function isCreatable(type: ColumnType): boolean {
  return CREATABLE_COLUMN_TYPES.includes(type);
}


/**
 * System columns added when a sheet's schedule is enabled — `spec.md` §2.3.
 * They may be hidden and reordered but not deleted or retyped while the schedule
 * is on. Keyed by a stable system name so a sheet's engine columns are findable
 * without depending on the user's labels.
 */
export const SCHEDULE_SYSTEM_COLUMNS = [
  "start",
  "finish",
  "duration",
  "predecessors",
  "successors",
  "percentCompleteDuration",
  "constraint",
  "constraintDate",
  /**
   * §4.5's deadline — **separate from the constraints above, and the spec says so
   * outright**: "a date that never moves the schedule but raises a variance flag
   * when the finish passes it."
   *
   * ⚠⚠ **The engine has honoured it since Phase 1 and nothing could SET one until
   * 2026-08-14.** `TaskInput.deadline` was declared, `schedule.ts` implemented the
   * rule, `deadlineMissed` was produced and `App.tsx` RENDERED the badge — with no
   * column to type a date into and no line in `bridge.ts` to carry it. Every
   * reader, no writer. ⚠ **This is the SAME defect `factory.ts` records for §4.7's
   * three actuals** ("the engine was wired end to end to inputs that had no cell to
   * live in"), found on 2026-07-28 and not looked for beside it.
   *
   * ⚠ Authored, like `constraint` and the actuals: `system` marks a stable
   * identity, not engine ownership. A deadline is a promise somebody made, so
   * nothing derives it.
   */
  "deadline",
  "calendar",
  "scheduling",
  /**
   * §7.3's assignments, surfaced as §2.1's **Resource assignment** column —
   * "§7.3. Only where resourcing is enabled" (`spec.md`:224).
   *
   * ⚠⚠ **The TYPE was declared and no column of it ever existed**, so the type
   * was unreachable: `column.insert` refuses it as a singleton and the factory
   * made none. `assignmentLabel` had been formatting such a cell since
   * assignments shipped, with nothing to render into. Every reader, no column —
   * the same shape `deadline` above records for itself.
   *
   * ⚠ Authored, not derived. `system` marks a stable identity rather than
   * engine ownership, exactly as `constraint` and the actuals do — an
   * assignment is something a person decided.
   */
  "resourceAssignment",
  "totalFloat",
  "freeFloat",
  "critical",
  "actualStart",
  "actualFinish",
  "remainingDuration",
  "baselineStart",
  "baselineFinish",
  "startVariance",
  "finishVariance",
  /**
   * §7.7's Owner — the contact who is **accountable**, distinct from whoever is
   * assigned to do the work.
   *
   * ⚠⚠ **A system column the user AUTHORS, and it is not the first.** `constraint`,
   * `calendar`, `scheduling` and §4.7's three actuals are all authored too — what
   * `system` marks is a stable identity, not engine ownership, and `isDerived` is
   * the separate question. It is here so alerts and the quality check can find the
   * owner without depending on the user's column label (§2.3's own reason).
   *
   * ⚠ **Not the resource pool.** §7.7 opens "Separately from the resource pool".
   * An Owner is one contact on a row; it resources nothing, and DCMA 10 does not
   * read it — 10 counts rows with no *assignment* (`model/assignment.ts`), M3
   * counts rows with no *owner*, and a programme can be fully owned and entirely
   * unresourced. ⚠ This said the pool was "unbuilt (ROADMAP 6.1)" and that 10
   * "stays `notApplicable` because of it"; both stopped being true hours later on
   * 2026-08-12. The separation itself is the durable part.
   */
  "owner",
  /**
   * §7.4's duration triangle mode — `Work = Duration × Units`, and which of the
   * three is held.
   *
   * ⚠⚠ **A column because §7.4 says so**: "the mode is a visible column, not a
   * hidden per-task property." What that sentence refuses is a task-info dialog,
   * and this is not one — it is groupable, filterable and in the Views panel like
   * any other. It is nonetheless `hidden` from the DEFAULT view; `factory.ts`
   * carries what shipping it visible did to §12's plots.
   *
   * ⚠ Empty reads as **Fixed Duration**, so every row written before this landed
   * keeps its dates. `engine/triangle.ts` carries why that default is §7.4's own
   * and not caution.
   */
  "durationType",
  /**
   * §7.4's third quantity — `Work = Duration × Units`, in person-days.
   *
   * ⚠⚠ **Stored rather than re-derived, and driving is what proved it had to
   * be.** Recomputing work from the rounded duration compounds: a 5d row at one
   * unit, resourced to two, rounds to 3d — and re-deriving then reads the work
   * as 6, so removing that resource gives 6d. The programme came back LONGER
   * than it started. `engine/triangle.ts` carries the live numbers.
   */
  "work",
  /**
   * §8's cost columns. ⚠ **A SUBSET of §8.4's seven, deliberately**, because the
   * others cannot be honestly filled yet: Baseline Cost is captured with §5.1's
   * baseline, Committed needs §8.6's change control, Actual comes from §9's
   * timesheets or quantity actuals, and Remaining/EAC/Variance are derived from
   * those. Shipping empty columns for all seven would put a confident zero on
   * every one — the mistake §5.2's variance columns avoid by rendering blank for
   * "we never said".
   *
   * What is here is what §8.2 lets a person author today, plus the computed total.
   */
  "fixedCost",
  "fixedCostAccrual",
  /** §8.2's third source: this × a §16.2 quantity column. */
  "unitRate",
  /**
   * §8.2's three sources, summed. ⚠ DERIVED — see `isDerivedColumn`. It is read
   * from `engine/cost.ts`, never from `row.cells`, exactly as Total float is read
   * from the schedule result.
   */
  "cost",
  /**
   * §4.7's OTHER two progress measures, and §8.5's actual basis.
   *
   * ⚠⚠ **Three separate columns, never conflated** — §4.7 says so outright and
   * gives each its own consumer: Duration drives the forecast, **Physical drives
   * earned value (§8.5)**, Units drives cost actuals (§8.4). §0.1 names this
   * conflation as the ambiguity removed from the established CPM schedulers, so computing EV from
   * the duration percentage — the tempting shortcut, since it is the one that
   * exists — would reintroduce exactly the defect this product was built to fix.
   *
   * ⚠ Authored, both of them. Physical is "judgement, or a quantity-based
   * rollup"; Units is "actual units vs planned units". Neither is derivable from
   * the dates, which is precisely why they are separate from the third.
   */
  "percentCompletePhysical",
  "percentCompleteUnits",
  /**
   * §8.4's **Actual** — "incurred to the data date, from timesheets (§9),
   * quantity actuals, or direct entry".
   *
   * ⚠ This is the DIRECT ENTRY path, and it is the only one of the three that
   * can exist today: §9's timesheets are unbuilt and quantity actuals need §8.4's
   * remaining columns. Named rather than deferred, because AC is the input
   * without which §8.5 has no CPI, no CV and no CPI-based EAC.
   */
  "actualCost",
  /**
   * §5.1's **Baseline Cost** — "captured with the baseline".
   *
   * ⚠ Derived from the baseline, not authored, exactly as `baselineStart` is.
   * §8.5's PV (BCWS) is the time-phased baseline cost, so without this there is
   * no PV — and therefore no SV, no SPI, no VAC and no TCPI.
   */
  "baselineCost",
  "costVariance",
  /**
   * §4.2's split task — the row's PAUSES, `2d after 3d` (`model/splitCell.ts`).
   *
   * ⚠ Authored, like `constraint` and `deadline`: a pause is something a person decided (the
   * crew leaves for another job, a permit lapses). The engine reads it and never writes it.
   * ⚠⚠ **A cell, not a new row field**, so it rides every path a cell already rides — saved by the
   * desktop's file layer and the web's JSON as opaque cell content, replicated as an ordinary cell
   * op, undone as one — with no change to the Rust schema or the sync wire.
   */
  "splits",
  /**
   * §4.11's hammock / level-of-effort rows — start and finish anchored to two other rows
   * (`model/hammockCell.ts`). Hidden system column stored as a cell, like `splits`.
   */
  "hammock",
] as const;

export type ScheduleSystemColumn = (typeof SCHEDULE_SYSTEM_COLUMNS)[number];

/**
 * Columns the ENGINE owns — read from the schedule result, never from
 * `row.cells` (A5, invariant 2).
 *
 * ⚠ Shared rather than duplicated. The grid needs it to render them read-only,
 * the fill handle needs it to refuse to write them, and the plotter needs it to
 * print them. A private copy in each was how the grid and the fill handle came
 * to disagree about whether Total float was writable — a fill that appears to
 * work and is silently discarded by the next recalculation.
 */
export function isDerivedColumn(column: { system?: string | null }): boolean {
  const s = column.system;
  if (!s) return false;
  return (
    s === "start" ||
    s === "finish" ||
    s === "totalFloat" ||
    s === "freeFloat" ||
    s === "critical" ||
    s === "percentCompleteDuration" ||
    s === "baselineStart" ||
    s === "baselineFinish" ||
    s === "startVariance" ||
    s === "finishVariance" ||
    /**
     * §8.2's computed total. ⚠ Here rather than authored, so the grid renders it
     * read-only and the fill handle refuses to write it — the disagreement this
     * function's header records between the grid and the fill handle over Total
     * float, avoided by adding the column to the shared list on the same day it
     * ships. ⚠ `fixedCost`, `fixedCostAccrual` and `unitRate` are deliberately
     * NOT here: they are §8.2's authored inputs.
     */
    s === "cost" ||
    /**
     * §5.1's captured baseline cost and §8.4's "Variance — Forecast − Budget".
     * ⚠ Derived like every other baseline column; `percentCompletePhysical`,
     * `percentCompleteUnits` and `actualCost` are deliberately NOT here, because
     * §4.7 and §8.4 make all three things a person types.
     */
    s === "baselineCost" ||
    s === "costVariance"
  );
}

/** True when interactive user edits (grid, formula bar, fill, paste, delete) must be refused. */
export function isUserReadOnlyColumn(column: { system?: string | null; locked?: boolean }): boolean {
  return isDerivedColumn(column) || column.locked === true;
}

/** Per-column validation — `spec.md` §2.2. */
export const ColumnValidationSchema = z
  .object({
    required: z.boolean().optional(),
    unique: z.boolean().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    pattern: z.string().optional(),
    restrictToListValues: z.boolean().optional(),
  })
  .strict();

export type ColumnValidation = z.infer<typeof ColumnValidationSchema>;

export const ColumnSchema = z
  .object({
    id: idSchema("column"),
    name: z.string().min(1),
    type: z.enum(COLUMN_TYPES),
    /** Surfaced on hover. Sheets shared with subcontractors live on this (§2.2). */
    description: z.string().optional(),
    hidden: z.boolean().optional(),
    /** Admin-only editing. A visible state, never a silent failure (§2.2). */
    locked: z.boolean().optional(),
    width: z.number().positive().optional(),
    /**
     * §12.7's column header angle, 0–90 degrees from horizontal.
     *
     * ⚠⚠ **On the COLUMN and not on the output template, because §12.7 says this
     * applies on screen as well as on the page.** The Gantt has no template to
     * read a per-column setting from — the same reason §6.2's period bands live
     * on the sheet — so a per-column angle has to live where both surfaces can
     * see it. The TEMPLATE still carries a default for the page, and this
     * overrides it: `column.headerAngle ?? template.type.columnHeaderAngle`.
     *
     * ⚠ Absent is not 0. Absent means "no opinion, take the default", and a
     * column that deliberately wants a level header on an otherwise diagonal
     * sheet stores 0 to say so.
     */
    headerAngle: z.number().min(0).max(90).optional(),
    /**
     * §12.7 — where this header sits across its column, overriding the
     * template's. On the COLUMN for `headerAngle`'s reason: §12.7 applies on
     * screen too, and the Gantt has no template to read a per-column value from.
     */
    headerAlign: z.enum(["start", "middle", "end"]).optional(),
    /**
     * §3.6's COLUMN FORMULA — *"a formula set on the column applies to every row and to new rows
     * automatically. Per-cell overrides are permitted and flagged."*
     *
     * ⚠⚠ **A CELL'S OWN FORMULA WINS.** That is what makes an override an override, and it falls
     * out of the evaluator reading the cell first — there is no precedence rule written down
     * anywhere, because a second place that decided this is a second answer to it.
     *
     * ⚠ Stored with its `=`, exactly as a cell formula is, so `isFormula` is the same question on
     * both and a column formula can be pasted into a cell and back without translation.
     * ⚠ Optional, and an EMPTY column formula is not a thing: clearing it removes the field rather
     * than storing `""`, so "has a column formula" is one check and not two.
     */
    formula: z.string().min(1).optional(),
    validation: ColumnValidationSchema.optional(),
    /** Set when this column is engine-owned (§2.3). */
    system: z.enum(SCHEDULE_SYSTEM_COLUMNS).optional(),
    /** Type-specific config — dropdown values, currency code, symbol set, … */
    options: z.record(z.unknown()).default({}),
  })
  .strict();

export type Column = z.infer<typeof ColumnSchema>;

/*
 * ## ⛔⛔ `isSystemColumn` AND `findColumn` WERE DELETED HERE — 2026-09-17
 *
 * Both were exported, neither had a single caller: not in `src/`, not in
 * `tools/`, not in a test. **Mutation is what surfaced them.** Inverting
 * `c.system !== undefined` and `c.id === id` changed nothing anywhere, because
 * nothing ran either line — a survivor in dead code, which reads in a report
 * exactly like a survivor in a gap.
 *
 * ⚠ Writing tests for them was the obvious move and the wrong one: a test for
 * code nobody calls proves the test works. ▶ The product asks its questions
 * through `findSystemColumn` below and through `formatting.ts`'s `columnById`
 * map, both of which are used and swept.
 *
 * ⚠ This is the same class as `ContextMenu.tsx`, "forked complete and until now
 * used by NOTHING" — except that one was waiting for a caller that arrived. These
 * two had been sitting for months with nothing reaching for them.
 */

export function findSystemColumn(
  columns: Column[],
  system: ScheduleSystemColumn,
): Column | undefined {
  return columns.find((c) => c.system === system);
}

/**
 * Whether a grid cell's Start or Finish date is directly editable because the row is manually
 * scheduled (`Scheduling = manual`) and is neither a summary nor a hammock.
 */
export function isManualEditableDateCell(
  columns: readonly Column[],
  row: { cells: Record<string, unknown> },
  col: { system?: string | null },
  role?: string,
): boolean {
  if (col.system !== "start" && col.system !== "finish") return false;
  if (role === "summary" || role === "hammock") return false;
  const schedulingCol = columns.find((c) => c.system === "scheduling");
  if (!schedulingCol) return false;
  return String(row.cells[schedulingCol.id] ?? "").toLowerCase() === "manual";
}
