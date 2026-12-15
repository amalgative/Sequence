/**
 * Recurring tasks and the quality checks (0.6.5) — an occurrence has no logic BY DESIGN (it is held
 * on its date by Start No Earlier Than), so DCMA 1 must not call it an open end, and DCMA 6 must not
 * call an unlinked one high float. Every other row is graded exactly as before.
 *
 * ⚠ Each case carries its CONTROL: the same sheet with the pattern taken off (Stop repeating — the
 * rows stay, now ordinary tasks) is flagged, so a test that passed because nothing was ever flagged
 * cannot pass here.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { qualityChecksFor } from "./qualityFor";
import { scheduleSheet } from "../bridge";
import { createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { encodeLink } from "../../model/predecessorCell";
import { planCreateRecurring, planStopRecurrence, RecurrencePatternSchema, type RecurrencePatternInput } from "../../model/recurrence";
import type { Row, Sheet } from "../../model";

const SETTINGS = { highDays: 44, tolerancePercent: 5, checksSkipped: [] as string[] };

interface Built {
  sheet: Sheet;
  ids: Record<string, string>;
  occurrences: string[];
  summary: string;
}

/**
 * A linked programme — Start → Build (120d) → Finish, plus whatever `extra` adds — and a weekly
 * site meeting series beside it.
 */
function build(opts: { extra?: (col: (s: string) => string, ids: Record<string, string>) => Row[]; series?: RecurrencePatternInput } = {}): Built {
  const base = createScheduleSheet("Site");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  const name = base.columns[0]!.id;
  const fs = (from: Row) => [encodeLink({ from: String(from.id), type: "FS", lagDays: 0 })];
  let order: string | null = null;
  const next = () => (order = orderBetween(order, null));
  const start = createRow({ [name]: "Start", [col("duration")]: "0d" }, null, next());
  const buildRow = createRow({ [name]: "Build", [col("duration")]: "120d", [col("predecessors")]: fs(start) }, null, next());
  const finish = createRow({ [name]: "Finish", [col("duration")]: "0d", [col("predecessors")]: fs(buildRow) }, null, next());
  const ids: Record<string, string> = { start: String(start.id), build: String(buildRow.id), finish: String(finish.id) };
  const extra = opts.extra?.(col, ids) ?? [];
  const rows = [start, buildRow, finish, ...extra.map((r) => ({ ...r, order: next() }))];
  const sheet: Sheet = { ...base, schedule: { ...base.schedule, projectStart: "2026-11-02" }, rows };
  const made = planCreateRecurring(sheet, {
    name: "Site meeting",
    pattern: RecurrencePatternSchema.parse(opts.series ?? { every: "week", weekdays: [1], start: "2026-11-02", count: 6 }),
  });
  assert.ok(!("error" in made), "the series is created");
  return { sheet: made.sheet, ids, occurrences: made.occurrences.map((o) => String(o.rowId)), summary: String(made.summaryId) };
}

const checks = (sheet: Sheet) => qualityChecksFor(sheet, scheduleSheet(sheet), SETTINGS)!;
const check = (sheet: Sheet, ref: string) => checks(sheet).find((c) => c.ref === ref)!;
const stopped = (b: Built) => planStopRecurrence(b.sheet, b.summary);

test("the fixture: with the pattern taken off, every meeting IS an open end and high float", () => {
  const b = build();
  const one = check(stopped(b), "1");
  for (const id of b.occurrences) assert.ok(one.rows.includes(id), `occurrence ${id} flagged as an open end once it is an ordinary task`);
  assert.equal(one.status, "fail");
  const six = check(stopped(b), "6");
  assert.ok(b.occurrences.some((id) => six.rows.includes(id)), "and its float reaches past 44 days");
});

test("⛔ DCMA 1: the occurrences of a recurring task are not open ends — the linked programme passes", () => {
  const b = build();
  const one = check(b.sheet, "1");
  assert.deepEqual(one.rows, [], "no row reported");
  assert.equal(one.value, 0);
  assert.equal(one.status, "pass");
  assert.match(one.note ?? "", /6 occurrences of recurring tasks are not counted/);
});

test("⛔ DCMA 1 stays exactly as strict for every other row: an unlinked ordinary task is still flagged", () => {
  const b = build({
    extra: (col) => {
      const name = createScheduleSheet().columns[0]!.id;
      return [createRow({ [name]: "Loose", [col("duration")]: "3d" })];
    },
  });
  const loose = b.sheet.rows.find((r) => Object.values(r.cells).includes("Loose"))!;
  const one = check(b.sheet, "1");
  assert.deepEqual(one.rows, [String(loose.id)], "the loose task and only it");
  // ⚠ Graded over the FOUR rows that are graded — 1 of 4 is 25% — not over four plus six meetings,
  // which would dilute the same open end to 10%.
  assert.equal(one.value, 25);
  assert.equal(one.status, "fail");
});

test("⛔ DCMA 1: a series running past the last activity does not take the finish's excuse", () => {
  // Weekly for a year — the last meeting finishes long after Finish.
  const b = build({ series: { every: "week", weekdays: [1], start: "2026-11-02", count: 52 } });
  const one = check(b.sheet, "1");
  assert.ok(!one.rows.includes(b.ids.finish!), "Finish is still the project's finish, and excused");
  assert.ok(!one.rows.includes(b.ids.start!), "Start is still the project's start, and excused");
  assert.deepEqual(one.rows, []);
});

test("⛔ DCMA 6: an unlinked occurrence is not high float; every other row is graded as before", () => {
  const b = build({
    extra: (col) => {
      const name = createScheduleSheet().columns[0]!.id;
      return [createRow({ [name]: "Loose", [col("duration")]: "3d" })];
    },
  });
  const loose = b.sheet.rows.find((r) => Object.values(r.cells).includes("Loose"))!;
  const six = check(b.sheet, "6");
  assert.deepEqual(six.rows, [String(loose.id)], "the loose task's float is still high float");
  // 1 of the 4 graded rows.
  assert.equal(six.value, 25);
  assert.match(six.note ?? "", /6 unlinked occurrences of recurring tasks are not counted/);
  // Pinned by the 0.6.5 mutation sweep: the WHOLE sentence, at several and at one.
  assert.equal(six.note, "6 unlinked occurrences of recurring tasks are not counted: with nothing after them, float only measures the distance to the project's finish.");
  const single = build({ series: { every: "week", weekdays: [1], start: "2026-11-02", count: 1 } });
  assert.equal(
    check(single.sheet, "6").note,
    "1 unlinked occurrence of recurring tasks is not counted: with nothing after it, float only measures the distance to the project's finish.",
  );
});

test("⛔ DCMA 6: an occurrence something follows has a real path, and IS graded", () => {
  const b = build();
  const col = (s: string) => b.sheet.columns.find((c) => c.system === s)!.id;
  const name = b.sheet.columns[0]!.id;
  // A short task after the first meeting, then nothing — the meeting's float is now that task's.
  const after = createRow(
    { [name]: "Minutes issued", [col("duration")]: "1d", [col("predecessors")]: [encodeLink({ from: b.occurrences[0]!, type: "FS", lagDays: 0 })] },
    null,
    orderBetween(b.sheet.rows[b.sheet.rows.length - 1]!.order, null),
  );
  const sheet: Sheet = { ...b.sheet, rows: [...b.sheet.rows, after] };
  const six = check(sheet, "6");
  assert.ok(six.rows.includes(b.occurrences[0]!), "the linked meeting is graded like any task");
  for (const id of b.occurrences.slice(1)) assert.ok(!six.rows.includes(id), "its unlinked siblings are not");
});

test("⛔ hard constraints: an occurrence's Start No Earlier Than is not counted (DCMA 5 is unchanged)", () => {
  const b = build();
  const five = check(b.sheet, "5");
  assert.deepEqual(five.rows, []);
  assert.equal(five.status, "pass");
});

test("nothing repeating: checks 1 and 6 carry no recurring note — the report that shipped before", () => {
  const b = build();
  const plain = stopped(b);
  assert.doesNotMatch(check(plain, "1").note ?? "", /recurring/);
  assert.equal("note" in check(plain, "6"), false);
});
