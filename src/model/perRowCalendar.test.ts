import { test } from "node:test";
import assert from "node:assert/strict";
import { createScheduleSheet, createRow, reconcileSystemColumns } from "./factory";
import { findSystemColumn } from "./column";
import { CREATABLE_COLUMN_TYPES } from "./column";
import { scheduleSheet, calendarsFor } from "../engine/bridge";
import { DEFAULT_CALENDAR } from "../engine/calendar/calendar";
import type { Sheet } from "./sheet";

/**
 * §4.1'S PER-ROW CALENDARS, END TO END THROUGH A SHEET.
 *
 * ## ⛔⛔ THE DEFECT THIS CLOSES, AND IT IS THE FOURTH OF ITS SHAPE
 *
 * `bridge.ts` has read `calendarId: str(cellOf(row, cols.calendar))` on every row since it was
 * written. `schedule.ts` resolves it against the compiled calendars, applies row → project
 * precedence, and warns when a row names one that is not defined. **Every reader, and no column to
 * hold the value.** `factory.ts` records the same shape three times already — §4.7's three actuals,
 * §4.5's deadline, §7.3's resource assignment — and this one had been NAMED IN ADVANCE, sitting in
 * `factory.test.ts`'s `KNOWN_UNBUILT` since 2026-08-24.
 *
 * ⚠⚠ **THE RECORDED REASON WAS STALE BY THE TIME IT WAS ACTED ON.** It read *"a sheet cannot hold a
 * calendar DEFINITION yet … and `Schedule ▸ Calendars…` is greyed for the same reason"*. Measured
 * 2026-09-10: `schedule.setCalendar` is registered, `CalendarDialog.tsx` ships, and that menu item
 * is live. A sheet could hold ONE. **What was actually missing was a sheet holding MORE THAN ONE**,
 * so a row could name a DIFFERENT one — otherwise the column would be a picker with one choice.
 * ▶▶ **An exception's REASON rots faster than the exception**, and a reader who checks only the
 * reason concludes the whole note is obsolete. Both halves have to be re-measured.
 *
 * ## ⚠ What this file refuses to accept as proof
 *
 * The register row `per-row-calendar-column` closes on `sheetColumns.includes("calendar")` — a
 * column existing. **Adding one to the factory would have flipped it while the capability stayed
 * hollow**, which is this repository's own worst-named defect: a control that looks like it works
 * and changes no date. So every assertion below is about a DATE MOVING.
 */

/** Mon–Sat, so a row on it finishes sooner than the same row on Mon–Fri. */
const SIX_DAY = {
  id: "cal_six",
  name: "Six-day site",
  workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const,
  hoursPerDay: 8,
};

function programme(extra: unknown[] = [SIX_DAY]): { sheet: Sheet; nameId: string; durId: string; calId: string } {
  const base = createScheduleSheet("Programme");
  const nameId = base.columns[0].id;
  const durId = findSystemColumn(base.columns, "duration")!.id;
  const cal = findSystemColumn(base.columns, "calendar");
  assert.ok(cal, "a scheduled sheet has no calendar column");
  return {
    nameId,
    durId,
    calId: cal!.id,
    sheet: { ...base, schedule: { ...base.schedule, calendars: extra as never } },
  };
}

test("⛔⛔ a row naming a second calendar FINISHES ON A DIFFERENT DAY", () => {
  const { sheet, nameId, durId, calId } = programme();
  const onProject = createRow({ [nameId]: "Five-day", [durId]: "10d" });
  const onSix = createRow({ [nameId]: "Six-day", [durId]: "10d", [calId]: SIX_DAY.id });

  const result = scheduleSheet({ ...sheet, rows: [onProject, onSix] })!;
  const a = result.tasks.get(onProject.id)!;
  const b = result.tasks.get(onSix.id)!;

  assert.equal(a.start, b.start, "both start on the same day — only the working pattern differs");
  assert.notEqual(
    a.finish,
    b.finish,
    "⛔ ten days on a six-day week cannot finish when ten days on a five-day week does — " +
      "the calendar column reached the engine and changed nothing",
  );
  assert.ok(b.finish < a.finish, `the six-day row must finish EARLIER: ${b.finish} vs ${a.finish}`);
});

test("⚠ CONTROL — with the cell EMPTY both rows are identical, so the difference is the cell", () => {
  // ⛔⛔ Load-bearing. Without it the test above passes just as well against two rows that differ
  // for some other reason entirely — a fixture accident rather than the feature.
  const { sheet, nameId, durId } = programme();
  const one = createRow({ [nameId]: "A", [durId]: "10d" });
  const two = createRow({ [nameId]: "B", [durId]: "10d" });

  const result = scheduleSheet({ ...sheet, rows: [one, two] })!;
  assert.equal(
    result.tasks.get(one.id)!.finish,
    result.tasks.get(two.id)!.finish,
    "two identical rows with no calendar named must land on the same day",
  );
});

test("⛔⛔ a stored programme does NOT re-plan — an empty calendar list is the old input exactly", () => {
  /**
   * The rule `projectCalendar`'s `null` default is held to, and the reason the output sweep exists:
   * adding a field must not move a date on a programme somebody stored last week.
   */
  const { sheet, nameId, durId } = programme([]);
  const row = createRow({ [nameId]: "Fit out", [durId]: "10d" });
  const withField = scheduleSheet({ ...sheet, rows: [row] })!;

  // The same sheet with the field absent altogether, as a stored document has it.
  const legacy = { ...sheet, schedule: { ...sheet.schedule } } as Sheet;
  delete (legacy.schedule as { calendars?: unknown }).calendars;
  const without = scheduleSheet({ ...legacy, rows: [row] })!;

  assert.equal(withField.tasks.get(row.id)!.start, without.tasks.get(row.id)!.start);
  assert.equal(withField.tasks.get(row.id)!.finish, without.tasks.get(row.id)!.finish);
});

test("⚠ the PROJECT calendar stays first — the engine's `projectCalendarId` is the head of the list", () => {
  // ⛔ `sheetToScheduleInput` sends `projectCalendarId: calendars[0]?.id`. Sorting this list, or
  // appending the project's after the others, silently re-plans every row that names no calendar.
  const { sheet } = programme();
  const list = calendarsFor(sheet);
  assert.equal(list[0].id, DEFAULT_CALENDAR.id, "the project calendar must be the head");
  assert.equal(list.length, 2, "and the named one must be there too, or a row cannot reach it");
});

test("⚠ a duplicate id cannot give one calendar two definitions", () => {
  // `compileCalendars` builds a Map keyed by id: a duplicate would silently win or lose by order.
  const { sheet } = programme([{ ...SIX_DAY, id: DEFAULT_CALENDAR.id, name: "Impostor" }]);
  const list = calendarsFor(sheet);
  assert.equal(list.length, 1, "the project's definition wins and the duplicate is dropped");
  assert.equal(list[0].name, DEFAULT_CALENDAR.name, "and it is the PROJECT's that survives");
});

test("⛔ a row naming a calendar that does not exist is WARNED about, not silently ignored", () => {
  const { sheet, nameId, durId, calId } = programme();
  const row = createRow({ [nameId]: "Fit out", [durId]: "10d", [calId]: "cal_never_defined" });
  const result = scheduleSheet({ ...sheet, rows: [row] })!;
  assert.ok(
    result.warnings.some((w) => w.includes("cal_never_defined")),
    `the engine must name the missing calendar. warnings: ${JSON.stringify(result.warnings)}`,
  );
});

test("⚠⚠ the calendar column is a SYSTEM SINGLETON — the picker must not offer a second one", () => {
  /**
   * `bridge.ts` finds it with `findSystemColumn(sheet.columns, "calendar")`, which returns ONE. A
   * second column of the same type would render a full picker whose value the engine never reads —
   * `predecessors` and `resourceAssignment` are excluded from the creatable set for this reason and
   * `column.ts` states it. ⚠ `scheduleSettings.ts` and `command-register.mjs` both described the old
   * state as "`calendar` is not in CREATABLE_COLUMN_TYPES"; that was a DESCRIPTION, not the fix.
   */
  assert.ok(
    !CREATABLE_COLUMN_TYPES.includes("calendar"),
    "a second calendar column would be a control that changes no date",
  );
  assert.ok(CREATABLE_COLUMN_TYPES.length > 0, "control: the creatable set is not empty");
  assert.ok(CREATABLE_COLUMN_TYPES.includes("date"), "control: an ordinary authored type IS offered");
});

test("⛔⛔ A STORED PROGRAMME GAINS THE COLUMN ON OPEN — the half that is easy to forget", () => {
  /**
   * `factory.ts` records the case in as many words for §4.7's three actuals: added 2026-07-28, and
   * "without this every existing `.ammg` still could not record progress". A column that only new
   * sheets get is a feature nobody with a saved file has.
   *
   * ⚠ Additive only, by `reconcileSystemColumns`'s own rule: the user's order, widths and hidden
   * flags on columns the file already has are left exactly as they were.
   */
  const stored = createScheduleSheet("Stored last week");
  const withoutCalendar: Sheet = {
    ...stored,
    columns: stored.columns.filter((c) => c.system !== "calendar"),
  };
  assert.equal(
    withoutCalendar.columns.some((c) => c.system === "calendar"),
    false,
    "control: the fixture really is a sheet with no calendar column",
  );

  const repaired = reconcileSystemColumns(withoutCalendar);
  const gained = repaired.columns.find((c) => c.system === "calendar");
  assert.ok(gained, "an existing scheduled sheet must gain the calendar column on open");
  assert.equal(gained!.hidden, true, "and it must arrive hidden — an empty cell means the project calendar");
  assert.equal(gained!.type, "calendar");

  // ⚠ A plain table must NOT gain it: §1.2, repairing schedule columns onto one would turn every
  // spreadsheet into a programme on open.
  const table = reconcileSystemColumns({ ...withoutCalendar, scheduleEnabled: false });
  assert.equal(
    table.columns.some((c) => c.system === "calendar"),
    false,
    "a sheet with the schedule off must stay a plain table",
  );
});
