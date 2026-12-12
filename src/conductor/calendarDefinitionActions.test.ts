import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet, createRow } from "../model/factory";
import { findSystemColumn } from "../model/column";
import { scheduleSheet } from "../engine/bridge";

/**
 * `schedule.defineCalendar` and `schedule.calendars` — THE AUTHORING PATH FOR §4.1'S PER-ROW
 * CALENDARS.
 *
 * ## ⛔⛔ WHY THESE EXIST AT ALL, AND WHY THE COLUMN ALONE WAS NOT THE FEATURE
 *
 * The `calendar` column shipped the same day (2026-09-10), and the register row it closes checks
 * only `sheetColumns.includes("calendar")` — **a column existing.** Adding one to the factory would
 * have satisfied that while leaving the capability hollow: a sheet could hold exactly ONE calendar,
 * so the only id a row could legally name was the project's, and naming it changes nothing.
 * ▶▶ **A picker with one choice is this repository's own worst-named defect — a control that looks
 * like it works and changes no date.** These two actions are what make the column mean something.
 *
 * ⚠ `schedule.setCalendar` is a different door and stays one: it sets the PROJECT's calendar, the
 * last term in §4.1's row → resource → project precedence. Defining that one here is refused by id.
 *
 * ⚠ Honest limit, stated rather than discovered: `CalendarDialog.tsx` still edits only the project
 * calendar, so these named calendars are authored through the register and not yet through the UI.
 */

const SIX_DAY = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function reset() {
  useSheetStore.getState().setSheet(createScheduleSheet("Programme"));
}
const named = () => useSheetStore.getState().sheet.schedule.calendars ?? [];

async function call(name: string, params: Record<string, unknown> = {}) {
  const r = await conductor.dispatch(name, params);
  return r;
}

test("⚠ a fresh sheet lists ONE calendar and says what to do about it", async () => {
  reset();
  const r = await call("schedule.calendars");
  assert.equal(r.ok, true);
  const out = r.ok === true ? (r.result as { calendars: { id: string; isProjectCalendar: boolean }[]; note: string }) : null;
  assert.equal(out!.calendars.length, 1);
  assert.equal(out!.calendars[0].isProjectCalendar, true, "the project's must be flagged, not left to be inferred");
  // ⚠ The note is the difference between "one calendar" and "you have not defined any others yet".
  assert.match(out!.note, /schedule\.defineCalendar/, "a caller with one calendar needs the next step named");
});

test("⛔ defining one twice does NOT create two", async () => {
  reset();
  await call("schedule.defineCalendar", { id: "cal_six", name: "Six-day site", workdays: SIX_DAY });
  await call("schedule.defineCalendar", { id: "cal_six", name: "Six-day site (renamed)", workdays: SIX_DAY });
  assert.equal(named().length, 1, "a second call with the same id must REPLACE, or a retry doubles the list");
  assert.equal(named()[0].name, "Six-day site (renamed)", "and the later definition wins");
});

test("⛔⛔ the PROJECT calendar's id is refused, and the message names the right door", async () => {
  reset();
  // `calendarsFor` de-duplicates by id keeping the project's, so this would be silently dropped
  // while the caller was told it had been stored.
  const projectId = useSheetStore.getState().sheet.schedule.projectCalendar?.id ?? "cal_default";
  const r = await call("schedule.defineCalendar", { id: projectId, workdays: SIX_DAY });
  const err = r.ok === true ? (r.result as { error?: string }).error : String(r.ok === false && r.error);
  assert.ok(err, "defining over the project calendar must be refused");
  assert.match(err!, /schedule\.setCalendar/, "and say which action DOES change that one");
  assert.equal(named().length, 0, "nothing may be stored by a refused call");
});

test("⚠ workdays: null removes it, and removing one that is not there is refused", async () => {
  reset();
  await call("schedule.defineCalendar", { id: "cal_six", workdays: SIX_DAY });
  assert.equal(named().length, 1);

  const gone = await call("schedule.defineCalendar", { id: "cal_six", workdays: null });
  assert.equal(gone.ok, true);
  assert.equal(named().length, 0, "the calendar was not removed");

  const again = await call("schedule.defineCalendar", { id: "cal_never", workdays: null });
  const err = again.ok === true ? (again.result as { error?: string }).error : null;
  assert.match(String(err), /No calendar/, "removing something absent must say so rather than succeed quietly");
});

test("⛔⛔ END TO END: define a calendar, name it on a row, and the FINISH MOVES", async () => {
  reset();
  await call("schedule.defineCalendar", { id: "cal_six", name: "Six-day site", workdays: SIX_DAY });

  const base = useSheetStore.getState().sheet;
  const nameId = base.columns[0].id;
  const durId = findSystemColumn(base.columns, "duration")!.id;
  const calId = findSystemColumn(base.columns, "calendar")!.id;

  const onProject = createRow({ [nameId]: "Five-day", [durId]: "10d" });
  const onSix = createRow({ [nameId]: "Six-day", [durId]: "10d", [calId]: "cal_six" });
  const result = scheduleSheet({ ...base, rows: [onProject, onSix] })!;

  const a = result.tasks.get(onProject.id)!;
  const b = result.tasks.get(onSix.id)!;
  assert.equal(a.start, b.start, "only the working pattern differs");
  assert.ok(
    b.finish < a.finish,
    `⛔ the row naming the six-day calendar must finish EARLIER: ${b.finish} vs ${a.finish}. ` +
      "The action stored a calendar the engine never saw.",
  );

  // ⛔ THE CONTROL, and it is what tells this apart from a fixture accident: the SAME sheet with
  // the calendar removed puts both rows back on the same day.
  await call("schedule.defineCalendar", { id: "cal_six", workdays: null });
  const after = scheduleSheet({ ...useSheetStore.getState().sheet, rows: [onProject, onSix] })!;
  assert.equal(
    after.tasks.get(onProject.id)!.finish,
    after.tasks.get(onSix.id)!.finish,
    "with the calendar gone the row falls back to the project's, so the two must agree again",
  );
});

test("⚠ the ids a caller needs are DISCOVERABLE — `schedule.calendars` lists what a cell may hold", async () => {
  reset();
  await call("schedule.defineCalendar", { id: "cal_six", name: "Six-day site", workdays: SIX_DAY });
  const r = await call("schedule.calendars");
  const out = r.ok === true ? (r.result as { calendars: { id: string }[]; note: string }) : null;
  assert.deepEqual(out!.calendars.map((c) => c.id).slice(1), ["cal_six"]);
  assert.match(out!.note, /Calendar cell/, "the note must say where the id goes, or the list is trivia");
});
