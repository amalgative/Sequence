/**
 * Copies of a recurring task (0.6.5) — Duplicate rows, Save as task template and inserting one.
 *
 * - A copy that holds the recurring task AND every occurrence it still has is a recurring task:
 *   new ids, the same pattern, the occurrence list naming the copies.
 * - Occurrences copied without their task are ordinary tasks, and the notice says so.
 * - A task template carries the pattern; inserted at another date, the occurrences are re-dated from
 *   the moved pattern (a Tuesday meeting stays on Tuesdays) on the receiving schedule's working days.
 * - A template file is version 2 only when it carries a pattern; every other template is written
 *   exactly as version 1 was.
 *
 * ⚠ Each claim sits beside its CONTROL — the original left untouched beside the copy, the partial
 * copy beside the whole one, the moved date beside the date a plain shift would have given.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRow, createScheduleSheet } from "./factory";
import { findSystemColumn } from "./column";
import { orderBetween } from "./order";
import { encodeLink, readLinks } from "./predecessorCell";
import {
  occurrencesOf,
  planCreateRecurring,
  recurringTaskOf,
  RecurrencePatternSchema,
  samePattern,
  type RecurrencePatternInput,
} from "./recurrence";
import { applyDuplicate, duplicateSentence, planDuplicate } from "./duplicateRows";
import {
  captureSentence,
  captureTaskTemplate,
  insertSentence,
  planTaskTemplateInsert,
  readTaskTemplateFile,
  taskTemplateFileText,
  TASK_TEMPLATE_FILE_KIND,
} from "./taskTemplate";
import { scheduleSheet } from "../engine/bridge";
import { dayOfWeek, toDayIndex } from "./dates";
import { ResourceSchema } from "./resource";
import { newId } from "./ids";
import type { Sheet } from "./index";

let n = 0;
const mint = { row: () => `row_c${++n}`, assignment: () => `asg_${++n}` };

const WEEKLY: RecurrencePatternInput = { every: "week", weekdays: [2], start: "2026-11-02", count: 4 };

/** A schedule with one other task ("Pour") and a recurring "Site meeting". */
function withSeries(pattern: RecurrencePatternInput = WEEKLY): { sheet: Sheet; summary: string; occurrences: string[] } {
  const base = createScheduleSheet("Site");
  const name = base.columns[0]!.id;
  const dur = findSystemColumn(base.columns, "duration")!.id;
  const pour = createRow({ [name]: "Pour", [dur]: "3d" }, null, orderBetween(null, null));
  const sheet: Sheet = { ...base, schedule: { ...base.schedule, projectStart: "2026-11-02" }, rows: [pour] };
  const made = planCreateRecurring(sheet, { name: "Site meeting", pattern: RecurrencePatternSchema.parse(pattern) });
  assert.ok(!("error" in made));
  return { sheet: made.sheet, summary: String(made.summaryId), occurrences: made.occurrences.map((o) => String(o.rowId)) };
}

const col = (sheet: Sheet, k: Parameters<typeof findSystemColumn>[1]) => findSystemColumn(sheet.columns, k)!.id as string;
const cell = (sheet: Sheet, id: string, k: Parameters<typeof findSystemColumn>[1]) => sheet.rows.find((r) => r.id === id)!.cells[col(sheet, k)];

// ── Duplicate ──────────────────────────────────────────────────────────────────────────────────

test("⛔ duplicating a recurring task gives a recurring task: new ids, the same pattern, the copies as its occurrences", () => {
  const { sheet, summary, occurrences } = withSeries();
  const plan = planDuplicate(sheet, [summary], mint)!;
  const copy = plan.copyOf.get(summary)!;
  assert.deepEqual(Object.keys(plan.recurrences), [copy], "one recurring task, keyed by the copy");
  const rec = plan.recurrences[copy]!;
  assert.ok(samePattern(rec, sheet.recurrences[summary]!), "the same pattern");
  assert.deepEqual(rec.occurrences, occurrences.map((id) => plan.copyOf.get(id)), "the copies, in the original's order");
  assert.ok(rec.occurrences.every((id) => !occurrences.includes(id)), "no original among them");

  const after = applyDuplicate(sheet, plan);
  assert.deepEqual(occurrencesOf(after, copy).map((o) => o.rowId), rec.occurrences);
  assert.equal(recurringTaskOf(after, rec.occurrences[2]!), copy, "a copied occurrence belongs to the copy");
  // ⚠ The original is untouched.
  assert.deepEqual(after.recurrences[summary], sheet.recurrences[summary]);
  assert.match(duplicateSentence(plan), /The copy of the recurring task repeats as the original does\./);
  assert.equal(plan.occurrencesAsTasks, 0);
});

test("⛔ duplicating some occurrences without their task copies them as ordinary tasks — and says so", () => {
  const { sheet, summary, occurrences } = withSeries();
  const plan = planDuplicate(sheet, occurrences.slice(1, 3), mint)!;
  assert.deepEqual(plan.recurrences, {}, "no pattern travels");
  assert.equal(plan.occurrencesAsTasks, 2);
  assert.match(duplicateSentence(plan), /The 2 copied occurrences are ordinary tasks: their recurring task was not copied with them, so they do not repeat\./);
  const after = applyDuplicate(sheet, plan);
  for (const r of plan.rows) assert.equal(recurringTaskOf(after, r.id as string), null, "a copy is not an occurrence");
  assert.deepEqual(after.recurrences, sheet.recurrences, "the original series is unchanged");
  // Control: one occurrence reads in the singular, and an ordinary row is not counted at all.
  const pour = sheet.rows.find((r) => r.parentId === null && r.id !== summary)!.id as string;
  const one = planDuplicate(sheet, [occurrences[0]!, pour], mint)!;
  assert.equal(one.occurrencesAsTasks, 1);
  assert.match(duplicateSentence(one), /The copied occurrence is an ordinary task: its recurring task was not copied with it, so it does not repeat\./);
  assert.doesNotMatch(duplicateSentence(planDuplicate(sheet, [pour], mint)!), /recurring|occurrence/);
});

test("⛔ a deleted occurrence and a row indented under the task are not in the copy's pattern", () => {
  const { sheet, summary, occurrences } = withSeries();
  const name = sheet.columns[0]!.id;
  const extra = createRow({ [name]: "Agenda" }, summary, orderBetween(sheet.rows[sheet.rows.length - 1]!.order, null));
  const edited: Sheet = { ...sheet, rows: [...sheet.rows.filter((r) => r.id !== occurrences[1]), extra] };
  const plan = planDuplicate(edited, [summary], mint)!;
  const rec = plan.recurrences[plan.copyOf.get(summary)!]!;
  assert.deepEqual(rec.occurrences, [occurrences[0], occurrences[2], occurrences[3]].map((id) => plan.copyOf.get(id!)));
  assert.ok(plan.copyOf.has(extra.id as string), "the indented row is copied");
  assert.ok(!rec.occurrences.includes(plan.copyOf.get(extra.id as string)!), "but as a child, not an occurrence");
  // A task whose every occurrence was deleted repeats nothing — its copy is an ordinary row.
  const emptied: Sheet = { ...sheet, rows: sheet.rows.filter((r) => !occurrences.includes(r.id as string)) };
  const plain = planDuplicate(emptied, [summary], mint)!;
  assert.deepEqual(plain.recurrences, {});
  assert.equal(plain.occurrencesAsTasks, 0, "and it is not itself an occurrence copied as a task");
  assert.doesNotMatch(duplicateSentence(plain), /recurring|occurrence/);
});

// ── Task template: save ────────────────────────────────────────────────────────────────────────

test("⛔ a task template saved from a recurring task carries its pattern, by row key, and reads back from the file", () => {
  const { sheet, summary } = withSeries();
  const starts = scheduleSheet(sheet)!;
  const cap = captureTaskTemplate(sheet, [summary], { name: "Meetings", pool: [], starts: (id) => starts.tasks.get(id)?.start })!;
  const t = cap.template;
  assert.equal(t.recurrences?.length, 1);
  const rec = t.recurrences![0]!;
  const keys = new Set(t.rows.map((r) => r.key));
  assert.ok(keys.has(rec.task));
  assert.equal(rec.occurrences.length, 4);
  for (const k of rec.occurrences) assert.equal(t.rows.find((r) => r.key === k)!.parent, rec.task);
  assert.ok(samePattern(rec, sheet.recurrences[summary]!));
  assert.match(captureSentence(cap), /It keeps how its recurring task repeats\./);

  const text = taskTemplateFileText(t);
  assert.equal(JSON.parse(text).version, 2, "a template with a pattern is a version-2 file");
  const back = readTaskTemplateFile(text);
  assert.ok("template" in back, JSON.stringify(back));
  assert.deepEqual(back.template, t);
});

test("⛔ a template with nothing repeating is written exactly as version 1 was — no new key", () => {
  const { sheet } = withSeries();
  const pour = sheet.rows.find((r) => r.parentId === null && !(String(r.id) in sheet.recurrences))!.id as string;
  const t = captureTaskTemplate(sheet, [pour], { name: "Pour", pool: [] })!.template;
  assert.equal("recurrences" in t, false);
  assert.equal(taskTemplateFileText(t), JSON.stringify({ kind: TASK_TEMPLATE_FILE_KIND, version: 1, template: t }, null, 2) + "\n");
});

test("occurrences saved without their task are saved as ordinary tasks, and the notice says so", () => {
  const { sheet, occurrences } = withSeries();
  const cap = captureTaskTemplate(sheet, occurrences.slice(0, 2), { name: "Two meetings", pool: [] })!;
  assert.equal(cap.template.recurrences, undefined);
  assert.match(captureSentence(cap), /The 2 saved occurrences are ordinary tasks: their recurring task was not saved with them/);
});

test("⛔ a hand-edited file whose pattern names a row it does not have is refused as damaged", () => {
  const { sheet, summary } = withSeries();
  const t = captureTaskTemplate(sheet, [summary], { name: "Meetings", pool: [] })!.template;
  const bad = { ...t, recurrences: [{ ...t.recurrences![0]!, occurrences: [...t.recurrences![0]!.occurrences, "t99"] }] };
  const read = readTaskTemplateFile(JSON.stringify({ kind: TASK_TEMPLATE_FILE_KIND, version: 2, template: bad }));
  assert.ok("error" in read && /damaged/.test(read.error), JSON.stringify(read));
  // A task that is not there — with no occurrences, so only the task's own check can refuse it.
  const wrongTask = { ...t, recurrences: [{ ...t.recurrences![0]!, task: "t99", occurrences: [] }] };
  const read2 = readTaskTemplateFile(JSON.stringify({ kind: TASK_TEMPLATE_FILE_KIND, version: 2, template: wrongTask }));
  assert.ok("error" in read2 && /damaged/.test(read2.error), JSON.stringify(read2));
});

// ── Task template: insert ──────────────────────────────────────────────────────────────────────

const crew = ResourceSchema.parse({ id: newId("resource"), kind: "crew", name: "Chair" });

function saved(pattern: RecurrencePatternInput = WEEKLY, extra?: (sheet: Sheet, occurrences: string[]) => Sheet) {
  const made = withSeries(pattern);
  const sheet: Sheet = extra ? extra(made.sheet, made.occurrences) : made.sheet;
  const starts = scheduleSheet(sheet)!;
  const ids = [made.summary, ...sheet.rows.filter((r) => r.parentId === null && !made.sheet.rows.some((m) => m.id === r.id)).map((r) => r.id as string)];
  const t = captureTaskTemplate(sheet, ids, { name: "Meetings", pool: [crew], starts: (id) => starts.tasks.get(id)?.start })!.template;
  return { t, made };
}

function receiving(): Sheet {
  const base = createScheduleSheet("Next job");
  return { ...base, schedule: { ...base.schedule, projectStart: "2027-01-04" } };
}

test("⛔ inserted at another date, the series repeats on its pattern — a Tuesday meeting lands on Tuesdays", () => {
  const { t } = saved();
  const sheet = receiving();
  // Saved from Tuesday 2026-11-03; inserted from Thursday 2027-03-04 — a plain shift would put every
  // meeting on a Thursday.
  const plan = planTaskTemplateInsert(sheet, t, { start: "2027-03-04", pool: [], mint });
  const summaryId = Object.keys(plan.recurrences)[0]!;
  assert.ok(summaryId, "the insert is a recurring task");
  const rec = plan.recurrences[summaryId]!;
  assert.equal(rec.start, "2027-03-04", "the pattern starts from the first occurrence's moved date");
  assert.equal(rec.count, 4);
  const after = applyDuplicate(sheet, plan);
  const occ = occurrencesOf(after, summaryId);
  assert.deepEqual(occ.map((o) => o.date), ["2027-03-09", "2027-03-16", "2027-03-23", "2027-03-30"]);
  assert.deepEqual(rec.occurrences, occ.map((o) => o.rowId), "the pattern lists the inserted rows");
  assert.ok(occ.every((o) => plan.rows.some((r) => r.id === o.rowId)), "every occurrence is one of the inserted rows");
  // And the engine agrees: every meeting starts on a Tuesday.
  const result = scheduleSheet(after)!;
  for (const o of occ) assert.equal(dayOfWeek(toDayIndex(result.tasks.get(o.rowId)!.start)), 2);
  assert.deepEqual(occ.map((o) => o.name), ["Site meeting 1", "Site meeting 2", "Site meeting 3", "Site meeting 4"]);
  assert.match(insertSentence("Meetings", plan), /“Site meeting” repeats as it did when saved, from 2027-03-04\./);
});

test("⛔ an end-by-date series moved onto fewer working days loses the occurrences that no longer fit — and a link into one goes with it", () => {
  // Every working day, Monday 2026-11-02 to Friday 2026-11-06: five.
  // The fifth meeting carries a red bar and the Chair; "Minutes" follows it.
  const { t } = saved({ every: "day", start: "2026-11-02", endBy: "date", until: "2026-11-06" }, (sheet, occurrences) => {
    const name = sheet.columns[0]!.id;
    const pred = col(sheet, "predecessors");
    const minutes = createRow({ [name]: "Minutes", [col(sheet, "duration")]: "1d", [pred]: [encodeLink({ from: occurrences[4]!, type: "FS", lagDays: 0 })] }, null, "zz");
    const chair = { id: newId("assignment"), resourceId: crew.id, units: 100, unitKind: "percent", rateName: "standard", driving: true, from: null, to: null };
    return {
      ...sheet,
      rows: [...sheet.rows, minutes],
      barOverrides: { [occurrences[4]!]: { background: "#ff0000" }, [occurrences[0]!]: { background: "#00ff00" } },
      assignments: { [occurrences[4]!]: [chair], [occurrences[0]!]: [{ ...chair, id: newId("assignment") }] } as Sheet["assignments"],
    };
  });
  const sheet = receiving();
  // Moved to start on Wednesday 2027-03-03: the window is Wednesday to Sunday — three working days.
  const plan = planTaskTemplateInsert(sheet, t, { start: "2027-03-03", pool: [crew], mint });
  const summaryId = Object.keys(plan.recurrences)[0]!;
  const after = applyDuplicate(sheet, plan);
  assert.deepEqual(occurrencesOf(after, summaryId).map((o) => o.date), ["2027-03-03", "2027-03-04", "2027-03-05"]);
  assert.equal(plan.rows.length, 1 + 3 + 1, "the task, three occurrences, Minutes");
  const minutes = plan.rows.find((r) => r.cells[sheet.columns[0]!.id as string] === "Minutes")!;
  assert.deepEqual(readLinks(minutes.cells[col(sheet, "predecessors")]), [], "its link into the fifth meeting went with it");
  assert.equal(plan.occurrenceLinksDropped, 1);
  assert.equal(plan.linksMade, 0);
  assert.match(insertSentence("Meetings", plan), /1 link into an occurrence the new dates had no room for was left off with it\./);
  // The removed meeting's bar and resource went with it; the first meeting kept its own.
  const inserted = new Set(plan.rows.map((r) => r.id as string));
  assert.deepEqual(Object.keys(plan.barOverrides).filter((id) => !inserted.has(id)), [], "no bar format for a row that is not there");
  assert.deepEqual(Object.keys(plan.assignments).filter((id) => !inserted.has(id)), [], "no assignment for a row that is not there");
  assert.equal(Object.keys(plan.barOverrides).length, 1, "the first meeting's bar is kept");
  assert.equal(Object.keys(plan.assignments).length, 1, "and its resource");
  // Nothing left pointing at a row that is not there.
  const ids = new Set(after.rows.map((r) => r.id as string));
  for (const r of after.rows) for (const l of readLinks(r.cells[col(sheet, "predecessors")])) assert.ok(ids.has(l.from));
});

test("⛔ a pattern that cannot repeat from its new start leaves its occurrences as ordinary tasks, and says why", () => {
  // Every working day for one day — Monday 2026-11-02 only.
  const { t } = saved({ every: "day", start: "2026-11-02", endBy: "date", until: "2026-11-02" });
  const sheet = receiving();
  // Moved to a Saturday: a daily pattern skips it, so the moved pattern falls on no working day.
  const plan = planTaskTemplateInsert(sheet, t, { start: "2027-03-06", pool: [], mint });
  assert.deepEqual(plan.recurrences, {});
  assert.equal(plan.recurringNotKept.length, 1);
  assert.equal(plan.rows.length, 2, "the task and its one occurrence, as ordinary rows");
  assert.match(insertSentence("Meetings", plan), /“Site meeting” cannot repeat from its new start \(That pattern falls on no working day before it ends — move the end or the start\), so its occurrences were inserted as ordinary tasks\./);
  const occ = plan.rows.find((r) => r.parentId !== null)!;
  assert.equal(cell(applyDuplicate(sheet, plan), occ.id as string, "constraintDate"), "2027-03-06", "left on its moved date");
});

test("a template with nothing repeating inserts exactly as before — no recurring fields filled", () => {
  const { made } = saved();
  const pour = made.sheet.rows.find((r) => r.parentId === null && !(String(r.id) in made.sheet.recurrences))!.id as string;
  const t = captureTaskTemplate(made.sheet, [pour], { name: "Pour", pool: [] })!.template;
  const plan = planTaskTemplateInsert(receiving(), t, { start: "2027-03-04", pool: [], mint });
  assert.deepEqual(plan.recurrences, {});
  assert.deepEqual(plan.recurring, []);
  assert.doesNotMatch(insertSentence("Pour", plan), /repeat/);
});
