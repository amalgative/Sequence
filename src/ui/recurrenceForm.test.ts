/**
 * The Recurring task dialog's choices — what they send (`recurrenceForm.ts`), and that the preview a
 * person sees is the dates the action then inserts.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { formOf, formParams, formPreview, newForm, type RecurrenceForm } from "./recurrenceForm";
import { conductor } from "../conductor/actions";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet } from "../model/factory";
import { RecurrencePatternSchema, recurrenceWorkingDay } from "../model/recurrence";

const form = (patch: Partial<RecurrenceForm>): RecurrenceForm => ({ ...newForm("2026-11-02"), name: "Site meeting", ...patch });
const params = (f: RecurrenceForm) => {
  const r = formParams(f);
  assert.ok("params" in r, "error" in r ? r.error : "");
  return r.params;
};

test("a new form is weekly on the start's own weekday, ten times, a day each", () => {
  const f = newForm("2026-11-04");
  assert.equal(f.every, "week");
  assert.deepEqual(f.weekdays, [3]);
  assert.equal(f.dayOfMonth, "4");
  assert.equal(f.count, "10");
});

test("⛔ only the fields the chosen rhythm uses are sent", () => {
  assert.deepEqual(params(form({ every: "week", weekdays: [3, 1] })), {
    every: "week", interval: 1, start: "2026-11-02", duration: "1d", weekdays: ["monday", "wednesday"], count: 10,
  });
  assert.deepEqual(params(form({ every: "month", monthBy: "weekday", nth: "last", weekday: 5, endBy: "date", until: "2027-06-30" })), {
    every: "month", interval: 1, start: "2026-11-02", duration: "1d", monthBy: "weekday", nth: "last", weekday: "friday", until: "2027-06-30",
  });
  assert.deepEqual(params(form({ every: "day" })), { every: "day", interval: 1, start: "2026-11-02", duration: "1d", count: 10 });
});

test("⛔ what is wrong is said, not sent", () => {
  for (const [patch, words] of [
    [{ every: "week", weekdays: [] }, /at least one day/],
    [{ interval: "0" }, /1 to 52/],
    [{ endBy: "date", until: "" }, /date it ends by/],
    [{ every: "month", monthBy: "day", dayOfMonth: "32" }, /1 to 31/],
    [{ count: "0" }, /End after/],
  ] as [Partial<RecurrenceForm>, RegExp][]) {
    const r = formParams(form(patch));
    assert.ok("error" in r && words.test(r.error), JSON.stringify(patch));
  }
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: the ends of each range are IN it. */
test("the ranges' own ends are accepted — every 52, the 1st and the 31st, once and 500 times", () => {
  assert.equal(params(form({ interval: "52" })).interval, 52);
  assert.equal(params(form({ every: "month", monthBy: "day", dayOfMonth: "1" })).dayOfMonth, 1);
  assert.equal(params(form({ every: "month", monthBy: "day", dayOfMonth: "31" })).dayOfMonth, 31);
  assert.equal(params(form({ count: "1" })).count, 1);
  assert.equal(params(form({ count: "500" })).count, 500);
});

test("the preview: one occurrence in the singular; the last date shown only when there are more than fit", () => {
  const isWorking = () => true;
  const one = formPreview(form({ every: "day", count: "1" }), isWorking);
  assert.match(one.text, / — 1 occurrence: 2026-11-02$/);
  const exactly = formPreview(form({ every: "day", count: "3" }), isWorking, 3);
  assert.match(exactly.text, / — 3 occurrences: 2026-11-02, 2026-11-03, 2026-11-04$/, "all three fit — no ellipsis");
  const more = formPreview(form({ every: "day", count: "4" }), isWorking, 3);
  assert.match(more.text, /: 2026-11-02, 2026-11-03, 2026-11-04, … 2026-11-05$/);
});

test("⛔ the preview is exactly what the action inserts", async () => {
  const base = createScheduleSheet();
  useSheetStore.getState().setSheet({ ...base, schedule: { ...base.schedule, projectStart: "2026-11-02" } });
  const isWorking = recurrenceWorkingDay(useSheetStore.getState().sheet);
  for (const f of [
    form({ every: "week", weekdays: [1, 4], count: "5" }),
    form({ every: "month", monthBy: "weekday", nth: "second", weekday: 2, count: "3" }),
    form({ every: "day", interval: "2", count: "4" }),
  ]) {
    const preview = formPreview(f, isWorking);
    assert.equal(preview.error, null);
    const r = await conductor.dispatch("recurrence.create", { name: f.name, ...params(f) });
    assert.ok(r.ok);
    const made = r.result as { occurrences: { date: string }[] };
    assert.deepEqual(made.occurrences.map((o) => o.date), preview.dates);
  }
});

test("an existing pattern opens with its own choices, and sends them back unchanged", () => {
  const p = RecurrencePatternSchema.parse({ every: "month", interval: 2, monthBy: "weekday", nth: -1, weekday: 5, start: "2026-11-01", endBy: "date", until: "2027-06-30", duration: "0d" });
  const f = formOf("Monthly report", p);
  assert.equal(f.nth, "last");
  assert.deepEqual(params(f), {
    every: "month", interval: 2, start: "2026-11-01", duration: "0d", monthBy: "weekday", nth: "last", weekday: "friday", until: "2027-06-30",
  });
});
