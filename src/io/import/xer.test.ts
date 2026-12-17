/**
 * XER import — `spec.md` §17.1.
 *
 * ⚠⚠ **The samples are written out; the SHAPES they use were read from a real XER
 * export from version 5.0 first.** Table names, field names, the `TT_Mile` / `PR_SS` / `CS_MSOB`
 * vocabularies and the `clndr_data` grammar all came from that file. What a
 * hand-written sample cannot invent is the shape, and that is the part this repo
 * did not have until 2026-09-17.
 *
 * ▶ End to end against the real file, for the record: **91 rows, hierarchy three
 * deep, all 84 relationships carried, 65 rows holding links**, durations landing
 * at 15d / 30d / 40d from 120h / 240h / 320h. That run is not a test — the file
 * is not in this repository — but it is why these assertions are the right ones.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { importXer } from "./xer";
import { readLinks } from "../../model/predecessorCell";
import type { Row, Sheet } from "../../model";

const rec = (...cells: string[]) => cells.join("\t");
const file = (...lines: string[]) => lines.join("\n");

/** An 8-hour calendar and a 6-hour one, so a per-task conversion is observable. */
const CALENDARS = [
  rec("%T", "CALENDAR"),
  rec("%F", "clndr_id", "clndr_name", "day_hr_cnt", "clndr_data"),
  rec("%R", "C8", "Standard", "8", ""),
  rec("%R", "C6", "Short day", "6", ""),
];

const name = (sheet: Sheet, r: Row) => String(r.cells[sheet.columns[0].id] ?? "");
const dur = (sheet: Sheet, r: Row) => r.cells[sheet.columns.find((c) => c.system === "duration")!.id];
const find = (sheet: Sheet, n: string) => sheet.rows.find((r) => name(sheet, r) === n)!;

test("⛔⛔ EVERY TASK CONVERTS AGAINST ITS OWN CALENDAR", () => {
  /*
   * The whole reason the scoping note refused this import: durations are HOURS,
   * and a wrong hours-per-day rescales the programme invisibly while producing a
   * schedule that is still valid. `TASK` names its calendar through `clndr_id`,
   * so two activities of identical duration on different calendars must land on
   * DIFFERENT day counts.
   *
   * ⛔ THE FIXTURE IS THE TEST: with one calendar, every per-task mutation reads
   * back the same and this passes against a mapper using a single global number.
   */
  const { sheet } = importXer(
    file(
      ...CALENDARS,
      rec("%T", "TASK"),
      rec("%F", "task_id", "task_name", "clndr_id", "task_type", "target_drtn_hr_cnt"),
      rec("%R", "T1", "Long day", "C8", "TT_Task", "24"),
      rec("%R", "T2", "Short day", "C6", "TT_Task", "24"),
      rec("%E"),
    ),
  );
  assert.equal(dur(sheet, find(sheet, "Long day")), "3d", "24h at 8h/day");
  assert.equal(dur(sheet, find(sheet, "Short day")), "4d", "⛔ the SAME 24h at 6h/day is four days");
});

test("⛔⛔ A MILESTONE IS ZERO, NOT ITS RECORDED HOURS", () => {
  // §4.3: a moment, not a duration. The XER scheduler writes both TT_Mile and TT_FinMile, and a
  // start milestone carrying an hour count would become a one-day activity.
  const { sheet } = importXer(
    file(
      ...CALENDARS,
      rec("%T", "TASK"),
      rec("%F", "task_id", "task_name", "clndr_id", "task_type", "target_drtn_hr_cnt"),
      rec("%R", "T1", "Start", "C8", "TT_Mile", "8"),
      rec("%R", "T2", "Finish", "C8", "TT_FinMile", "0"),
      rec("%R", "T3", "Work", "C8", "TT_Task", "8"),
      rec("%E"),
    ),
  );
  assert.equal(dur(sheet, find(sheet, "Start")), "0d", "a milestone with hours on it is still a moment");
  assert.equal(dur(sheet, find(sheet, "Finish")), "0d");
  assert.equal(dur(sheet, find(sheet, "Work")), "1d", "⚠ the control: an ordinary task keeps its duration");
});

test("⛔⛔ THE WBS BECOMES THE HIERARCHY, AND THE PROJECT NODE IS NOT A ROW", () => {
  /*
   * XER models containment with WBS nodes and puts activities underneath, so
   * importing WBS rows as activities gives a flat list with every heading
   * duplicated as work.
   *
   * ⚠ `proj_node_flag === "Y"` is the file's own root — the sheet itself here.
   * Importing it puts every row one level deeper than the XER scheduler shows them, under a
   * heading named after the programme.
   */
  const { sheet } = importXer(
    file(
      ...CALENDARS,
      rec("%T", "PROJWBS"),
      rec("%F", "wbs_id", "wbs_name", "parent_wbs_id", "proj_node_flag"),
      rec("%R", "W0", "TERMINAL-2", "", "Y"),
      rec("%R", "W1", "Building A", "W0", "N"),
      rec("%R", "W2", "Foundations", "W1", "N"),
      rec("%T", "TASK"),
      rec("%F", "task_id", "task_name", "wbs_id", "clndr_id", "task_type", "target_drtn_hr_cnt"),
      rec("%R", "T1", "Piles", "W2", "C8", "TT_Task", "80"),
      rec("%E"),
    ),
  );
  assert.deepEqual(
    sheet.rows.map((r) => name(sheet, r)).sort(),
    ["Building A", "Foundations", "Piles"],
    "⛔ the project node is not among them",
  );

  const byId = new Map(sheet.rows.map((r) => [String(r.id), r]));
  const parentName = (n: string) => {
    const p = find(sheet, n).parentId;
    return p ? name(sheet, byId.get(String(p))!) : null;
  };
  assert.equal(parentName("Building A"), null, "the project node's child sits at the top");
  assert.equal(parentName("Foundations"), "Building A");
  assert.equal(parentName("Piles"), "Foundations", "the activity hangs off its WBS node");
});

test("⛔⛔ RELATIONSHIPS CARRY THEIR TYPE AND THEIR LAG IN DAYS", () => {
  /*
   * All four types, because a schedule that keeps only FS is not the schedule.
   * ⚠ Lag is HOURS in the file — 16h on an 8-hour calendar is two days, and
   * reading it as 16 days is the same class of error as the duration one.
   */
  const { sheet, report } = importXer(
    file(
      ...CALENDARS,
      rec("%T", "TASK"),
      rec("%F", "task_id", "task_name", "clndr_id", "task_type", "target_drtn_hr_cnt"),
      ...["A", "B", "C"].map((t) => rec("%R", t, t, "C8", "TT_Task", "8")),
      rec("%T", "TASKPRED"),
      rec("%F", "task_pred_id", "task_id", "pred_task_id", "pred_type", "lag_hr_cnt"),
      rec("%R", "1", "B", "A", "PR_SS", "16"),
      rec("%R", "2", "C", "B", "PR_FF", "-8"),
      rec("%R", "3", "C", "A", "PR_SF", "0"),
      rec("%E"),
    ),
  );
  const predId = sheet.columns.find((c) => c.system === "predecessors")!.id;
  const linksOf = (n: string) => readLinks(find(sheet, n).cells[predId]);
  const idOf = (n: string) => String(find(sheet, n).id);

  assert.deepEqual(
    linksOf("B").map((l) => ({ from: l.from, type: l.type, lagDays: l.lagDays })),
    [{ from: idOf("A"), type: "SS", lagDays: 2 }],
    "16 hours of lag on an 8-hour day is two days",
  );
  const c = linksOf("C");
  assert.equal(c.length, 2, "a row can hold more than one predecessor");
  assert.deepEqual(
    c.map((l) => l.type).sort(),
    ["FF", "SF"],
    "⛔ every relationship type survives, not just FS",
  );
  assert.equal(c.find((l) => l.type === "FF")!.lagDays, -1, "a negative lag is a lead and is kept");
  assert.ok(
    report.entries.some((e) => e.level === "approximated" && /lead/.test(e.what)),
    "⚠ and a lead is flagged — DCMA check 2 counts these",
  );
});

test("⛔⛔ A RELATIONSHIP NAMING AN ACTIVITY OUTSIDE THE FILE IS REPORTED, not dropped in silence", () => {
  /*
   * XER files reference activities in other projects. Dropping one quietly removes
   * logic the programme depends on and the schedule still computes — §17.3
   * requires it be named.
   */
  const { sheet, report } = importXer(
    file(
      ...CALENDARS,
      rec("%T", "TASK"),
      rec("%F", "task_id", "task_name", "clndr_id", "task_type", "target_drtn_hr_cnt"),
      rec("%R", "A", "A", "C8", "TT_Task", "8"),
      rec("%T", "TASKPRED"),
      rec("%F", "task_pred_id", "task_id", "pred_task_id", "pred_type", "lag_hr_cnt"),
      rec("%R", "1", "A", "ELSEWHERE", "PR_FS", "0"),
      rec("%E"),
    ),
  );
  const predId = sheet.columns.find((c) => c.system === "predecessors")!.id;
  assert.equal(find(sheet, "A").cells[predId], undefined, "no half-link is invented");
  const dropped = report.entries.find((e) => e.level === "dropped" && e.what === "relationship");
  assert.ok(dropped, "it is named in the report");
  assert.match(String(dropped!.detail), /ELSEWHERE/, "with the id it could not resolve");
});

test("⛔⛔ ACTUAL DATES ARE CARRIED AND THE XER SCHEDULER'S COMPUTED DATES ARE NOT", () => {
  /*
   * The engine recalculates (A5). Importing the XER scheduler's target dates as authored values
   * freezes the programme as the XER scheduler left it and hides every consequence of a change —
   * the same choice `import/scheduleXml.ts` makes, for the same reason.
   */
  const { sheet } = importXer(
    file(
      ...CALENDARS,
      rec("%T", "TASK"),
      rec(
        "%F",
        "task_id", "task_name", "clndr_id", "task_type", "target_drtn_hr_cnt",
        "target_start_date", "target_end_date", "act_start_date", "phys_complete_pct",
      ),
      rec("%R", "T1", "Started", "C8", "TT_Task", "40", "2026-01-05 08:00", "2026-01-09 17:00", "2026-01-06 08:00", "40"),
      rec("%E"),
    ),
  );
  const row = find(sheet, "Started");
  const id = (s: string) => sheet.columns.find((c) => c.system === s)?.id ?? "";
  assert.equal(row.cells[id("actualStart")], "2026-01-06", "the actual start is kept, date only");
  assert.equal(row.cells[id("start")], undefined, "⛔ the XER scheduler's computed start is NOT authored into the sheet");
  assert.equal(row.cells[id("finish")], undefined);
  assert.equal(row.cells[id("percentCompleteDuration")], 0.4, "progress is a fraction, not a percent");
});

test("⛔⛔ A FILE WITH NO TASK TABLE IS REFUSED BY NAME", () => {
  // ⚠ The two cases read differently to the person: a file that is not an XER at
  // all, and an XER holding no activities. Both refuse; only one is a mistake.
  assert.throws(() => importXer("ERMHDR\t5.0\n"), /not an XER file/);
  assert.throws(
    () => importXer(file(rec("%T", "TASK"), rec("%F", "task_id"), rec("%E"))),
    /no activities/,
  );
});

test("⚠ WHAT THE FORMAT CARRIES AND WE DO NOT IS COUNTED, not silently discarded", () => {
  const { report } = importXer(
    file(
      ...CALENDARS,
      rec("%T", "RSRC"),
      rec("%F", "rsrc_id", "rsrc_name"),
      rec("%R", "R1", "Crane"),
      rec("%T", "TASK"),
      rec("%F", "task_id", "task_name", "clndr_id", "task_type", "target_drtn_hr_cnt"),
      rec("%R", "A", "A", "C8", "TT_Task", "8"),
      rec("%T", "TASKRSRC"),
      rec("%F", "taskrsrc_id", "task_id", "rsrc_id"),
      rec("%R", "1", "A", "R1"),
      rec("%E"),
    ),
  );
  // ⚠ Since 0.6.5 resources and assignments are READ (with people's own calendars) — carried, counted.
  const carried = Object.fromEntries(
    report.entries.filter((e) => e.level === "carried").map((e) => [e.what, e.count]),
  );
  assert.equal(carried.resource, 1, "the resource is carried and counted");
  assert.equal(carried.assignment, 1);
});

test("⚠ a lag converts on the SUCCESSOR's calendar, not the first other task's", () => {
  // Mutation sweep 2026-10-06: 12 hours is 2 days on B's 6-hour calendar, 1.5 on A's 8-hour one.
  const { sheet } = importXer(
    file(
      ...CALENDARS,
      rec("%T", "TASK"),
      rec("%F", "task_id", "task_name", "clndr_id", "task_type", "target_drtn_hr_cnt"),
      rec("%R", "A", "A", "C8", "TT_Task", "8"),
      rec("%R", "B", "B", "C6", "TT_Task", "6"),
      rec("%T", "TASKPRED"),
      rec("%F", "task_pred_id", "task_id", "pred_task_id", "pred_type", "lag_hr_cnt"),
      rec("%R", "1", "B", "A", "PR_FS", "12"),
      rec("%E"),
    ),
  );
  const predId = sheet.columns.find((c) => c.system === "predecessors")!.id;
  assert.equal(readLinks(find(sheet, "B").cells[predId])[0]!.lagDays, 2);
});

test("non-8h XER calendars (10h/day and 6h/day) convert durations/lags per task and report day_hr_cnt disagreements", () => {
  const shiftData10 =
    "(0||CalendarData()((0||DaysOfWeek()((0||2((0||0(s|07:00|f|12:00)())(0||1(s|13:00|f|16:00)()))()))) (0||Exceptions()())))";
  const { sheet, report } = importXer(
    file(
      rec("%T", "CALENDAR"),
      rec("%F", "clndr_id", "clndr_name", "day_hr_cnt", "clndr_data"),
      rec("%R", "C10", "Ten Hour Arguing", "10", shiftData10),
      rec("%R", "C6", "Six Hour Shift", "6", ""),
      rec("%T", "TASK"),
      rec("%F", "task_id", "task_name", "clndr_id", "task_type", "target_drtn_hr_cnt"),
      rec("%R", "T10", "Crew 10h", "C10", "TT_Task", "40"),
      rec("%R", "T6", "Crew 6h", "C6", "TT_Task", "30"),
      rec("%T", "TASKPRED"),
      rec("%F", "task_pred_id", "task_id", "pred_task_id", "pred_type", "lag_hr_cnt"),
      rec("%R", "1", "T10", "T6", "PR_FF", "20"),
      rec("%E"),
    ),
  );
  assert.equal(dur(sheet, find(sheet, "Crew 10h")), "4d", "40h / 10h = 4d");
  assert.equal(dur(sheet, find(sheet, "Crew 6h")), "5d", "30h / 6h = 5d");
  const predId = sheet.columns.find((c) => c.system === "predecessors")!.id;
  const link = readLinks(find(sheet, "Crew 10h").cells[predId])[0]!;
  assert.equal(link.type, "FF");
  assert.equal(link.lagDays, 2, "20h lag on successor T10 (10h/day) = 2d");
  assert.ok(
    report.entries.some((e) => e.detail && /states 10h per day/.test(e.detail) && /shift pattern totals 8h/.test(e.detail)),
    "disagreement between day_hr_cnt=10 and 8h shift pattern is surfaced in fidelity report",
  );
});
