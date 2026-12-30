/**
 * Sheet factories.
 *
 * `spec.md` §1.2 — a sheet starts as a plain typed table and only becomes a
 * programme when the schedule is enabled, which is what adds the system columns
 * of §2.3. These helpers make that transition explicit rather than implicit.
 */

import { newId, type RowId } from "./ids";
import { ColumnSchema, type Column, type ScheduleSystemColumn } from "./column";
import { RowSchema, type Row } from "./row";
import { FIRST_ORDER } from "./order";
import { orderAtEnd } from "./rowOrder";
import { SheetSchema, type Sheet } from "./sheet";
import type { ScheduleSettings } from "./scheduleSettings";

interface SystemColumnSpec {
  system: ScheduleSystemColumn;
  name: string;
  type: Column["type"];
  width?: number;
  hidden?: boolean;
  description?: string;
}

/** The §2.3 set, in the order a scheduler expects to read them. */
const SCHEDULE_COLUMNS: SystemColumnSpec[] = [
  { system: "duration", name: "Duration", type: "duration", width: 90,
    description: 'Working days. Add "ed" for elapsed days, which ignore every calendar.' },
  { system: "start", name: "Start", type: "date", width: 110 },
  { system: "finish", name: "Finish", type: "date", width: 110 },
  { system: "predecessors", name: "Predecessors", type: "predecessors", width: 130,
    description: 'Row numbers: "12", "12FS+3d", "18SS". FS is implied.' },
  // ⚠ §4.8: "Rollup weighting is stated in the column header tooltip, because an
  // unweighted average of % complete is the most common way a schedule reports
  // 60% on a job that is 20% built." So the tooltip names the BASIS, not just the
  // measure. ⚠ It states the RULE rather than which basis a given sheet is using:
  // `description` is a static column definition and is editable per column, so a
  // per-sheet answer would mean special-casing a system column in the header
  // render and overriding whatever the user had typed there.
  { system: "percentCompleteDuration", name: "% Complete", type: "percent", width: 100,
    description:
      "Duration-based. Physical and Units are separate columns — never conflated. " +
      "Summary rows roll up weighted: by budget cost where costing is enabled and a " +
      "primary baseline is set, otherwise by duration. Uncosted rows are excluded " +
      "from cost weighting rather than counted as zero." },
  // §7.7's Owner — accountable, not assigned. ⚠ **Visible, unlike every other
  // column added since 2026-07-28.** The hidden default is right for a column
  // that is empty until a feature is used (a baseline, a drag, a progress
  // update); it is wrong here, because §5.4's M3 flags this column being empty.
  // A check that complains about a column nobody can see is a trap, and §7.7's
  // whole claim is that unowned work is the most reliable predictor of late work
  // — which is only actionable if filling it in is the obvious thing to do.
  { system: "owner", name: "Owner", type: "contact", width: 140,
    description: "Who is accountable for this row — not who is doing the work. Alerts address the owner." },
  /**
   * §7.4's triangle mode.
   *
   * ⚠⚠ **`hidden: true` sits in tension with §7.4's "the mode is a visible
   * column, not a hidden per-task property", and the tension is resolved by what
   * `hidden` MEANS here.** It is not a per-task property in a dialog — the thing
   * that sentence refuses. It is a real column: in the Views panel, groupable,
   * filterable, one click from the grid. `hidden` only keeps it out of the
   * default view.
   *
   * ⚠ Shipped visible first, and that was wrong for a reason worth recording:
   * an eleventh visible column squeezed the printed grid until §12's plots
   * rendered dates as "2026-01-…". A mode column nobody set was degrading every
   * existing output template.
   *
   * ⚠ It also follows Owner's own rule two entries up — visible because M3 flags
   * an empty Owner, "so a hidden column would be a trap". Nothing complains
   * about an empty duration type: empty reads as Fixed Duration, which is
   * §7.4's default and the correct answer, so there is no trap to avoid.
   */
  { system: "durationType", name: "Duration type", type: "dropdown", width: 120, hidden: true,
    description: "Work = Duration × Units. Fixed Duration (default) holds the duration; Fixed Work shortens it when you add resources." },
  // §7.4's third quantity. ⚠ Written by the triangle on a Fixed Work row and
  // blank everywhere else — blank means "no work has been established", which is
  // a different statement from zero, on §5.2's variance-column rule.
  { system: "work", name: "Work", type: "number", width: 80, hidden: true,
    description: "Person-days on this row — Duration × Units. Held constant on a Fixed Work row." },
  // §8's cost columns. ⚠ HIDDEN, unlike Owner — and the distinction is the rule
  // stated on Owner above. Owner is visible because §5.4's M3 flags it being
  // empty, so a hidden column would be a trap. Nothing complains about an
  // uncosted programme, and §8.1 makes costing opt-in per project, so four more
  // columns across the screen of every schedule would be the noise the hidden
  // default exists to prevent. One click from the Views panel (invariant 9).
  { system: "fixedCost", name: "Fixed cost", type: "currency", width: 110, hidden: true,
    description: "A typed amount on the row, independent of any resource." },
  { system: "fixedCostAccrual", name: "Accrual", type: "dropdown", width: 100, hidden: true,
    description: "When the fixed cost lands: at start, at finish, or prorated across the span." },
  { system: "unitRate", name: "Unit rate", type: "currency", width: 100, hidden: true,
    description: "Multiplied by this row's quantity. A quantity with no unit rate is unpriced, not free." },
  { system: "cost", name: "Total cost", type: "currency", width: 110, hidden: true,
    description: "Three sources summed: resource, fixed and quantity. Derived — read from the engine, never typed." },
  { system: "actualCost", name: "Actual cost", type: "currency", width: 110, hidden: true,
    description: "Incurred to the data date. Typed directly until timesheets feed it." },
  { system: "baselineCost", name: "Baseline cost", type: "currency", width: 110, hidden: true,
    description: "The cost as the baseline captured it. Blank means this row was never baselined — not that it was free." },
  { system: "costVariance", name: "Cost var.", type: "currency", width: 100, hidden: true,
    description: "Total cost − baseline cost. Positive is over." },
  // §4.7's other two progress measures. ⚠ SEPARATE from % Complete (Duration)
  // above, and never conflated with it: Duration drives the forecast, Physical
  // drives §8.5's earned value, Units drives §8.4's cost actuals. §0.1 names that
  // conflation as the ambiguity removed from the established CPM schedulers.
  { system: "percentCompletePhysical", name: "% Physical", type: "percent", width: 100, hidden: true,
    description: "Judgement, or a quantity-based rollup. The basis for earned value — never the duration percentage." },
  /**
   * ⚠⚠ **Its tooltip said "Drives cost actuals, not dates" and NOTHING READS THIS
   * COLUMN.** `percentCompleteUnits` appears only in `column.ts`'s system list and
   * this definition — no consumer anywhere. Its sibling one line up is the
   * contrast that makes the point: `% Physical` claims to be "the basis for
   * earned value" and genuinely is, consumed at `earnedValue.ts:297`. The two
   * tooltips read identically confident and only one was true.
   *
   * ⚠ **A user-facing present-tense claim about behaviour that does not exist**,
   * which is the same defect as `CostPanel` telling people costing is "switched
   * on in the Resources panel" when no such control existed. A hover note is
   * documentation, and it goes stale exactly the way a ROADMAP row does.
   *
   * ⚠ Not a ROADMAP overclaim: 1.8's ✅ covers the ENGINE, and §9's timesheets —
   * what spec.md §4.7 says writes this column — are honestly ⬜ at 6.10. Only
   * this sentence was wrong.
   *
   * ⚠ Reworded on `actualCost`'s pattern eight lines down, which has always been
   * honest about the same gap: "Typed directly until §9's timesheets feed it."
   * The column stays — it is authorable, spec'd, and the place the number will
   * live. Saying so beats implying it already does something.
   *
   * ⚠⚠ **AND "NOTHING READS IT YET" WENT FALSE ON 2026-09-01, WHICH IS THE
   * WHOLE POINT OF `percentCompleteUnits.test.ts`.** §18.2.1's Scheduling ▸
   * Progress gave §4.7's headline choice a control, and `headlinePercentOf`
   * reads this column when a project picks it. **The guard went red in the same
   * commit as the wiring and named this sentence** — a hover note forced to
   * stop lying by a test rather than by somebody remembering. ⚠ §8.4's cost
   * actuals STILL do not read it, so that half of the sentence stands.
   */
  { system: "percentCompleteUnits", name: "% Units", type: "percent", width: 95, hidden: true,
    description: "Actual units against planned units. Fed by approved hours imports and can be chosen as the headline percentage reports show." },
  // §4.7's progress inputs. ⚠ These were MISSING entirely until 2026-07-28 —
  // `engine/bridge.ts` has always read all three (`actualStart`, `actualFinish`,
  // `remainingDurationDays`) and `SCHEDULE_SYSTEM_COLUMNS` has always named
  // them, but nothing ever created the columns. The engine was wired end to end
  // to inputs that had no cell to live in, so a programme could not be
  // progressed from the grid at all: §4.7's "Remaining Duration is the
  // forward-looking number and drives the forecast" had nowhere to be typed.
  //
  // Hidden by default like the constraint block, for the same reason — a
  // programme nobody has updated should not carry three empty columns across
  // the screen — and one click from the Views panel's column list, which is the
  // route that makes a hidden column reachable at all (invariant 9).
  { system: "actualStart", name: "Actual start", type: "date", width: 110, hidden: true,
    description: "When it really started. Setting this moves the row's start." },
  { system: "actualFinish", name: "Actual finish", type: "date", width: 110, hidden: true,
    description: "When it really finished. Setting this closes the row out." },
  { system: "remainingDuration", name: "Remaining", type: "duration", width: 95, hidden: true,
    description: "Working days left as of the data date. The forward-looking number that drives the forecast — not a percentage." },
  { system: "totalFloat", name: "Total float", type: "number", width: 90,
    description: "Working days before the project finish moves. Negative is real and is shown." },
  /**
   * §4.3's other float, and §2.3 lists it here — between Total Float and
   * Critical — which is why it sits here rather than at the end.
   *
   * ⚠⚠ **HIDDEN, unlike its sibling, and the reason is the upgrade rather than
   * the feature.** `reconcileSystemColumns` appends any missing system column to
   * every scheduled sheet on open, so shipping this visible would put a new
   * column across the grid of every programme anybody has ever saved, unasked.
   * §2.3 lists what enabling the schedule ADDS and says outright that system
   * columns may be hidden; it does not say what is shown. ⚠ A scheduler who
   * wants it turns it on once and the view remembers.
   *
   * ⚠ The description names the DIFFERENCE from total float rather than
   * restating §4.3, because the two columns sit side by side and "float" alone
   * is what makes them look interchangeable.
   */
  { system: "freeFloat", name: "Free float", type: "number", width: 90, hidden: true,
    description: "Working days this row can slip before the next row moves. Total float asks about the project finish; this asks about your successor." },
  { system: "critical", name: "Critical", type: "checkbox", width: 80 },
  // Hidden by default. The engine reads them and dragging a bar writes them
  // (§4.5, §6.2), but a programme that has never been dragged should not carry
  // two empty columns across the screen.
  { system: "constraint", name: "Constraint", type: "dropdown", width: 150, hidden: true,
    description: "How this row is anchored. Dragging an auto-scheduled bar sets Start No Earlier Than." },
  { system: "constraintDate", name: "Constraint date", type: "date", width: 120, hidden: true },
  /**
   * §4.5's deadline. ⚠⚠ **Missing until 2026-08-14, and this is the THIRD time
   * this exact defect has been found in this file** — §4.7's three actuals carry
   * the same note a few lines up, and the engine has honoured `TaskInput.deadline`
   * since Phase 1 while `App.tsx` rendered the missed-deadline badge for a value
   * no sheet could produce. ROADMAP 1.6 read "✅ incl. deadlines" throughout.
   *
   * ⚠ Beside the constraint block and hidden like it, but deliberately NOT part
   * of it: §4.5 makes a deadline "separate from constraints" because it never
   * moves a date. Filing it as a ninth constraint would be the mistake the spec
   * spends a sentence heading off.
   */
  { system: "deadline", name: "Deadline", type: "date", width: 110, hidden: true,
    description: "A date the finish must not pass. Never moves the schedule — it raises a flag when the row finishes late." },
  /**
   * §4.1's per-row calendar. ⚠⚠ **THE FOURTH TIME THIS EXACT DEFECT HAS BEEN
   * FOUND IN THIS FILE**, after §4.7's three actuals, §4.5's deadline and §7.3's
   * resource assignment — and the first that was NAMED IN ADVANCE: `KNOWN_UNBUILT`
   * in this file's own test has carried `calendar: "engine reads it; a sheet
   * cannot hold a calendar definition yet"` since 2026-08-24.
   *
   * ⚠ That reason had gone stale by the time it was acted on. A sheet CAN hold a
   * calendar definition — `schedule.setCalendar` and `CalendarDialog` both ship,
   * and `Schedule ▸ Calendars…` is not greyed. What was actually missing was a
   * sheet holding MORE THAN ONE, so a row could name a DIFFERENT one; that is
   * `schedule.calendars`, added beside this.
   *
   * ⚠⚠ **Hidden, and this one is not a judgement call the way `deadline`'s was.**
   * Empty means "the project calendar", which is what every row on every stored
   * programme means. A visible column of blanks would suggest each row is missing
   * something it is not.
   *
   * ⚠ The cell holds a calendar `id`, never a name — `schedule.ts` matches on id,
   * and renaming a calendar must not re-plan every row that named it.
   */
  { system: "calendar", name: "Calendar", type: "calendar", width: 130, hidden: true,
    description: "Which working calendar this row uses. Empty means the project calendar." },
  /**
   * §4.6's Scheduling column — **VISIBLE**, and that is the specification's word.
   *
   * ⚠⚠ **It shipped `hidden: true` until 2026-08-21, which is the thing §4.6
   * exists to refuse.** `spec.md` says it twice: §4.6 opens "A visible
   * **Scheduling** column, per row, with two values", and §1's contrast table
   * sets it against "The desktop scheduler's manual/auto scheduling as a hidden per-task mode
   * that silently stops honouring logic". A hidden column is the competitor's defect
   * wearing this product's name — a row can stop obeying its logic with nothing
   * on screen saying so.
   *
   * ⚠ It became load-bearing the day `defaultSchedulingMode` gained a writer
   * (2026-08-21): a project set to manual now makes EVERY new row manual, and
   * hidden meant that happened invisibly.
   *
   * ⚠ Existing files are untouched — `reconcileSystemColumns` is additive only
   * and leaves "the file's own order, widths and visibility" alone, deliberately.
   * So this reaches NEW sheets; a programme that already chose to hide it keeps
   * that choice, which is the right way round.
   */
  /**
   * §2.1's **Resource assignment** column — "§7.3. Only where resourcing is
   * enabled". §7.3's FIRST named assignment surface: "assignment via the grid
   * cell, the detail panel, or drag from a resource list onto Gantt bars".
   *
   * ⚠ HIDDEN, unlike §4.6's Scheduling column beside it. §4.6 says "a VISIBLE
   * Scheduling column" in as many words; §2.1 gates this one on resourcing
   * being enabled instead, and `resourcingEnabled` ships off — so a column that
   * is always empty on a programme that has never resourced anything is the
   * noise §5.2's variance columns are hidden to avoid.
   *
   * ⚠ Its value lives in `sheet.assignments`, never in `row.cells` — read
   * through `model/sheetBacked.ts` (`plan.md` D21).
   */
  { system: "resourceAssignment", name: "Resources", type: "resourceAssignment", width: 160, hidden: true,
    description: "Who is on this row. Assignments are held on the sheet, not in the cell." },
  { system: "scheduling", name: "Scheduling", type: "dropdown", width: 100,
    description: "Auto: the engine owns the dates. Manual: you do, and contradictions are flagged." },
  // §5.2's variance columns. Hidden until a baseline exists — four empty columns
  // on a programme nobody has baselined is noise, and unhiding them is one click.
  // ⚠ Blank means UNBASELINED, not zero: zero says "on plan", blank says "we
  // never said" (§5.1).
  { system: "baselineStart", name: "Baseline start", type: "date", width: 110, hidden: true },
  { system: "baselineFinish", name: "Baseline finish", type: "date", width: 110, hidden: true },
  { system: "startVariance", name: "Start var.", type: "number", width: 85, hidden: true,
    description: "Calendar days against the primary baseline. Positive is late." },
  { system: "finishVariance", name: "Finish var.", type: "number", width: 85, hidden: true,
    description: "Calendar days against the primary baseline. Positive is late — the number a monthly report leads with." },
  /**
   * §4.2's split task. ⚠ HIDDEN, for `freeFloat`'s reason: `reconcileSystemColumns` appends it to
   * every scheduled sheet on open, and a column of blanks across every programme ever saved would
   * be noise. The bar shows a pause (its pieces and the gap), the bar's menu makes and removes one,
   * and the row's details list them — the column is the authored value underneath.
   */
  { system: "splits", name: "Splits", type: "text", width: 130, hidden: true,
    description: 'Pauses in the work: "2d after 3d" stops for 2 days once 3 days are done. Set from the bar\'s right-click menu.' },
  /**
   * §4.11's hammock / level-of-effort rows. ⚠ HIDDEN, for `splits`'s reason: a blank column across
   * every existing programme is noise; Row detail and the Gantt surface it directly.
   */
  { system: "hammock", name: "Hammock", type: "text", width: 150, hidden: true,
    description: 'Span driven by two other rows, e.g. "2S..6F". Read-only duration, never driving.' },
];

/**
 * Drop keys whose value is `undefined`.
 *
 * `{ description: undefined }` and `{}` are the same object to a reader and
 * different objects to `deepStrictEqual` — and, more usefully, the first does
 * not survive JSON while the second does. Stripping them here means **what you
 * build equals what you load**, which is what makes the `.ammg` round-trip test
 * an equality check rather than a fuzzy comparison.
 */
function defined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/**
 * Add any §2.3 system column the sheet is missing.
 *
 * ⚠ **This runs on OPEN, not just on create.** §2.3 says the system columns are
 * added when a sheet's schedule is enabled, and that has to keep being true for
 * a file written by an older build — otherwise a capability added in one release
 * never reaches a single programme written by the previous one, and the only
 * symptom is a column quietly absent from the Views panel's list.
 *
 * §4.7's Actual start / Actual finish / Remaining are exactly that case: added
 * 2026-07-28, and without this every existing `.ammg` still could not record
 * progress.
 *
 * ⚠ **Additive only.** Order, width, `hidden` and description on columns the
 * file already has are left exactly as they are — a repair that rebuilt the list
 * would discard the user's own layout, which is a worse outcome than the missing
 * column it set out to fix. Missing ones are appended rather than slotted into
 * their canonical position, for the same reason.
 */
export function reconcileSystemColumns(sheet: Sheet): Sheet {
  // §1.2 — schedule off means a plain table. Repairing schedule columns onto one
  // would turn every spreadsheet into a programme on open.
  if (!sheet.scheduleEnabled) return sheet;

  const present = new Set(sheet.columns.map((c) => c.system).filter(Boolean));
  const missing = SCHEDULE_COLUMNS.filter((c) => !present.has(c.system));
  if (missing.length === 0) return sheet;

  return {
    ...sheet,
    columns: [
      ...sheet.columns,
      ...missing.map((c) =>
        createColumn(c.name, c.type, defined({
          system: c.system,
          width: c.width,
          hidden: c.hidden,
          description: c.description,
        })),
      ),
    ],
  };
}

export function createColumn(
  name: string,
  type: Column["type"],
  extra: Partial<Column> = {},
): Column {
  return ColumnSchema.parse(
    defined({ id: newId("column"), name, type, options: {}, ...extra }),
  );
}

/**
 * One row, with no view of where it sits.
 *
 * ⚠ **`order` defaults to the LONE-ROW key, which is only right for a lone row.**
 * Building a list this way gives every row the same key, and two rows under one
 * parent holding one key sort by `compareOrder`'s id tie-break rather than by what
 * their author meant. Use `appendRow` when appending to a list — it is the same call
 * with the key worked out — and see `rowOrder.ts` for the insert and repair cases.
 */
export function createRow(
  cells: Record<string, unknown> = {},
  parentId: string | null = null,
  order: string = FIRST_ORDER,
): Row {
  return RowSchema.parse({ id: newId("row"), parentId, order, cells });
}

/**
 * A row keyed to sort after every existing child of `parentId` — what every builder
 * in this codebase actually wants. Does not push: the caller owns the array, and a
 * helper that mutated one would hide the order the array is being built in.
 */
export function appendRow(
  rows: Row[],
  cells: Record<string, unknown> = {},
  parentId: string | null = null,
): Row {
  return createRow(cells, parentId, orderAtEnd(rows, parentId as RowId | null));
}

/**
 * A plain non-schedule table sheet (`spec.md` §1.2: "a sheet is not a schedule until you say so").
 */
export function createPlainSheet(
  name = "Untitled table",
  columns: Column[] = [createColumn("Name", "text", { width: 220 })],
): Sheet {
  return SheetSchema.parse({
    id: newId("sheet"),
    name,
    scheduleEnabled: false,
    columns: columns.length > 0 ? columns : [createColumn("Name", "text", { width: 220 })],
    rows: [],
  });
}

/**
 * A sheet with the schedule enabled and its system columns in place. The Task
 * Name column is an ordinary text column — nothing about a row's *name* is
 * engine-owned.
 */
/**
 * §18.2.1's Scheduling ▸ Defaults and ▸ Progress, as a NEW sheet starts them.
 *
 * ⚠⚠ **A PARAMETER, NOT A STORE READ, BECAUSE `model/` DOES NOT REACH UP.**
 * The workspace values live in `state/settingsStore` and `architecture.test.ts`
 * keeps `MODEL_REACHES_UP` empty; the caller that has a store — `sheetStore` —
 * hands them down. That is also why `demoSheet()` and both importers get the
 * shipped defaults: a worked example and a file somebody else wrote should not
 * quietly acquire this firm's conventions.
 */
export interface NewSheetScheduleDefaults {
  defaultSchedulingMode?: ScheduleSettings["defaultSchedulingMode"];
  progressBasis?: ScheduleSettings["progressBasis"];
  headlinePercent?: ScheduleSettings["headlinePercent"];
}

/**
 * ⚠ **SEEDED, never resolved at read time** (ruled 2026-09-01). These
 * three are authored per sheet — `defaultSchedulingMode` has had its own
 * conductor action since 2026-08-21 — so a workspace standard that resolved
 * ahead of them would silently overrule a choice somebody made ON this
 * programme. The workspace value decides where a new sheet STARTS; the sheet
 * owns it afterwards. Same reasoning `addRow` gives for recording the mode on
 * the row at creation rather than re-reading it.
 */
export function createScheduleSheet(
  name = "Schedule",
  defaults: NewSheetScheduleDefaults = {},
): Sheet {
  const columns: Column[] = [
    createColumn("Task name", "text", { width: 280 }),
    ...SCHEDULE_COLUMNS.map((c) =>
      createColumn(c.name, c.type, defined({
        system: c.system,
        width: c.width,
        hidden: c.hidden,
        description: c.description,
      })),
    ),
  ];
  return SheetSchema.parse({
    id: newId("sheet"),
    name,
    columns,
    rows: [],
    scheduleEnabled: true,
    // ⚠ `defined()` first: an absent key must reach `ScheduleSettingsSchema`'s
    // own `.default(...)` rather than an explicit `undefined`, which is a
    // different object to `deepStrictEqual` and does not survive JSON — the
    // distinction this file's `defined` helper exists for.
    schedule: { projectStart: "2026-01-05", ...defined(defaults) },
  });
}

/** A small worked example so an empty app still shows the engine doing something. */
export function demoSheet(): Sheet {
  const sheet = createScheduleSheet("Ground floor — worked example");
  const col = (system: ScheduleSystemColumn | "name") =>
    system === "name"
      ? sheet.columns[0].id
      : sheet.columns.find((c) => c.system === system)!.id;

  /**
   * ⚠ **The one AUTHORED numeric column, and it exists to be varied.**
   *
   * Every other numeric column this sheet has is DERIVED and constant: the
   * programme is critical throughout so total float is 0 on every row, nothing
   * is progressed so % Complete is 0 everywhere, and there is no baseline so
   * §5.2's variances are blank. Those were the only numbers here, which made
   * three separate features impossible to demonstrate in the app —
   * §12.7's bar height scaled from a numeric column offers exactly
   * `number | currency | percent` (`OutputSettings.tsx`), every option it
   * listed was flat, and the documented "all values equal → fixed height" rule
   * correctly produced an identical preview with the binding on and off.
   *
   * ⚠ That cost real time: the null result was read as a broken feature twice,
   * once in each direction. A fixture that cannot exercise a feature does not
   * fail — it produces a confident, wrong diagnosis.
   *
   * `currency` rather than `number` because §8's cost work is the eventual
   * consumer and §4.8's cost-weighted rollup is the one part of §4.8 still
   * blocked on having any money in the model at all.
   */
  const budget = createColumn("Budget", "currency");
  const columns = [...sheet.columns, budget];

  const rows: Row[] = [];
  const add = (
    name: string,
    duration: string,
    parentId: string | null = null,
    /** ⚠ Omitted on the summary and the milestone — see below. */
    cost?: number,
  ) => {
    // ⚠ `appendRow`, not `createRow`: eight rows all holding the lone-row key would
    // put the worked example's own order at the mercy of a tie-break.
    const row = appendRow(
      rows,
      {
        [col("name")]: name,
        [col("duration")]: duration,
        ...(cost === undefined ? {} : { [budget.id]: cost }),
      },
      parentId,
    );
    rows.push(row);
    return row;
  };

  // ⚠ The summary carries NO budget of its own and neither does the milestone.
  // A parent with its own cost double-counts the moment §4.8's rollup sums its
  // children, and a zero-duration milestone has nothing to spend. Both are
  // deliberately blank rather than 0 — §3.5's `isEmpty` and a real 0 are
  // different conditions, and a fixture should be able to tell them apart.
  const sub = add("Substructure", "0");
  const excavate = add("Excavate", "5d", sub.id, 12_000);
  const blind = add("Blinding", "2d", sub.id, 3_500);
  const rebar = add("Rebar and formwork", "6d", sub.id, 28_000);
  const pour = add("Pour slab", "1d", sub.id, 18_500);
  const cure = add("Cure", "7ed", sub.id, 1_200);
  const strip = add("Strip formwork", "2d", sub.id, 4_800);
  const done = add("Substructure complete", "0", sub.id);

  const link = (row: Row, from: Row, type = "FS", lag = 0) => {
    row.cells[col("predecessors")] = [`${from.id}:${type}:${lag}`];
  };
  link(blind, excavate);
  link(rebar, blind);
  link(pour, rebar);
  link(cure, pour);
  link(strip, cure);
  link(done, strip);

  return { ...sheet, columns, rows };
}

/**
 * Create an unscheduled non-date Kanban board sheet (`scheduleEnabled: false`)
 * pre-configured with Item, Status (4 coloured lanes), Owner, Priority, and
 * Multi-Select Tags columns plus starter cards so it opens ready to use.
 */
export function createKanbanSheet(name = "Kanban Board"): Sheet {
  const titleCol = createColumn("Item", "text", { width: 240 });
  const statusCol = createColumn("Status", "dropdown", {
    width: 130,
    options: {
      values: ["To Do", "In Progress", "Review", "Done"],
      colors: {
        "To Do": "#475569",
        "In Progress": "#2563eb",
        Review: "#d97706",
        Done: "#16a34a",
      },
    },
  });
  const ownerCol = createColumn("Owner", "contact", { width: 140 });
  const priorityCol = createColumn("Priority", "dropdown", {
    width: 110,
    options: {
      values: ["High", "Medium", "Low"],
      colors: { High: "#dc2626", Medium: "#d97706", Low: "#2563eb" },
    },
  });
  const tagsCol = createColumn("Tags", "dropdown", {
    width: 180,
    options: {
      multiSelect: true,
      values: ["Design", "Field", "Procurement", "Blocked", "RFI"],
      colors: {
        Design: "#2563eb",
        Field: "#16a34a",
        Procurement: "#d97706",
        Blocked: "#dc2626",
        RFI: "#7c3aed",
      },
    },
  });

  const rows: Row[] = [];
  const r1 = appendRow(rows, {
    [titleCol.id]: "Review submittals & shop drawings",
    [statusCol.id]: "In Progress",
    [priorityCol.id]: "High",
    [tagsCol.id]: "Design, RFI",
  });
  rows.push(r1);
  const r2 = appendRow(rows, {
    [titleCol.id]: "Confirm steel delivery dock window",
    [statusCol.id]: "To Do",
    [priorityCol.id]: "Medium",
    [tagsCol.id]: "Procurement, Field",
  });
  rows.push(r2);
  const r3 = appendRow(rows, {
    [titleCol.id]: "Complete site safety walkthrough",
    [statusCol.id]: "Done",
    [priorityCol.id]: "Low",
    [tagsCol.id]: "Field",
  });
  rows.push(r3);

  return SheetSchema.parse({
    id: newId("sheet"),
    name: name.trim() || "Kanban Board",
    scheduleEnabled: false,
    columns: [titleCol, statusCol, ownerCol, priorityCol, tagsCol],
    rows,
  });
}
