/**
 * §18.4's schedule templates — the shipped starters, date shifting, stripping and the round trip.
 *
 * ⚠ Every check here has a CONTROL beside it: a starter with one link cut must show an open end,
 * and a stripped template must still carry its structure. A test that only asserts "nothing is
 * there" passes on an empty sheet.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { STARTER_ANCHOR, STARTER_TEMPLATES } from "./starterTemplates";
import {
  KEPT,
  LEFT_OUT,
  PROGRESS_SYSTEM_COLUMNS,
  instantiateTemplate,
  nextMonday,
  parseTemplates,
  stripToStructure,
  templateFromSheet,
} from "./scheduleTemplate";
import { scheduleSheet } from "../engine/bridge";
import { fromDayIndex, toDayIndex } from "./dates";
import { findSystemColumn, type ScheduleSystemColumn } from "./column";
import { BaselineSchema } from "./baseline";
import { FormatRuleSchema } from "./formatting";
import { AssignmentSchema } from "./assignment";
import { newId } from "./ids";
import type { Sheet } from "./sheet";
import type { Row } from "./row";

const col = (s: Sheet, system: ScheduleSystemColumn) => findSystemColumn(s.columns, system)!.id;
const nameOf = (s: Sheet, r: Row) => String(r.cells[s.columns[0].id]);
const leafIds = (s: Sheet) => {
  const parents = new Set(s.rows.map((r) => r.parentId).filter(Boolean));
  return new Set(s.rows.filter((r) => !parents.has(r.id)).map((r) => r.id as string));
};

/** The leaf rows with no predecessor and with no successor, by name. */
function openEnds(s: Sheet) {
  const result = scheduleSheet(s)!;
  const leaves = leafIds(s);
  const named = (ids: string[]) => ids.filter((id) => leaves.has(id)).map((id) => nameOf(s, s.rows.find((r) => r.id === id)!));
  return { result, noPredecessor: named(result.openEnds.noPredecessor), noSuccessor: named(result.openEnds.noSuccessor) };
}

const make = (i: number, start = "2026-10-05") =>
  instantiateTemplate({ sheet: STARTER_TEMPLATES[i].build(), anchor: STARTER_ANCHOR }, { start });

test("three starters ship, each with a distinct name, a description and a real WBS", () => {
  assert.equal(STARTER_TEMPLATES.length, 3);
  assert.deepEqual(
    STARTER_TEMPLATES.map((t) => t.name),
    ["Building fit-out", "Earthworks and drainage package", "Programme with 5-day and 7-day calendars"],
  );
  for (const t of STARTER_TEMPLATES) {
    const s = t.build();
    assert.ok(t.description.length > 40, `${t.name} says what it is`);
    assert.ok(s.rows.length >= 10, `${t.name} has a programme's worth of rows (${s.rows.length})`);
    assert.ok(s.rows.some((r) => r.parentId !== null), `${t.name} has an outline`);
    // The columns a site team groups by first.
    for (const name of ["Trade", "Area"]) {
      const c = s.columns.find((x) => x.name === name);
      assert.ok(c && c.type === "dropdown" && Array.isArray(c.options.values), `${t.name} has a ${name} dropdown`);
    }
    // Every leaf has an owner, named by ROLE.
    const owner = col(s, "owner");
    for (const id of leafIds(s)) {
      const row = s.rows.find((r) => r.id === id)!;
      assert.ok(String(row.cells[owner] ?? "").length > 0, `${t.name}: "${nameOf(s, row)}" has an owner`);
    }
  }
});

test("⛔ every starter schedules with no cycle and no warning, and its only open ends are its start and finish milestones", () => {
  const ends: Record<string, [string, string]> = {
    "Building fit-out": ["Site possession", "Practical completion"],
    "Earthworks and drainage package": ["Package start", "Package complete"],
    "Programme with 5-day and 7-day calendars": ["Project start", "Project completion"],
  };
  for (let i = 0; i < STARTER_TEMPLATES.length; i++) {
    const s = make(i);
    const { result, noPredecessor, noSuccessor } = openEnds(s);
    assert.deepEqual(result.cycles, [], `${s.name}: no cycles`);
    assert.deepEqual(result.warnings, [], `${s.name}: no warnings`);
    assert.equal(result.tasks.size, s.rows.length, `${s.name}: every row was scheduled`);
    const [start, finish] = ends[s.name];
    assert.deepEqual(noPredecessor, [start], `${s.name}: only the start milestone has no predecessor`);
    assert.deepEqual(noSuccessor, [finish], `${s.name}: only the finish milestone has no successor`);
    assert.equal(result.projectStart, "2026-10-05");
    assert.ok(result.projectFinish > "2026-11-01", `${s.name} runs for weeks, not days (${result.projectFinish})`);
  }
});

test("CONTROL — cutting one link in a starter DOES show up as an open end", () => {
  const s = make(0);
  const preds = col(s, "predecessors");
  const victim = s.rows.find((r) => nameOf(s, r) === "Ceiling tiles")!;
  delete victim.cells[preds];
  assert.ok(openEnds(s).noPredecessor.includes("Ceiling tiles"), "the open-ends check can fail");
});

test("the calendar starters use their second calendar on the rows that need it", () => {
  const earth = make(1);
  const two = make(2);
  const cal = (s: Sheet, name: string) => s.rows.find((r) => nameOf(s, r) === name)!.cells[col(s, "calendar")];
  assert.equal(cal(earth, "Cut and fill to Zone A"), "cal_six_day");
  assert.equal(cal(two, "Concrete curing (runs through weekends)"), "cal_seven_day");
  assert.deepEqual(earth.schedule.calendars.map((c) => c.id), ["cal_six_day"]);
  assert.equal(two.schedule.projectCalendar?.id, "cal_five_day");
  // Curing on the 7-day calendar runs Tuesday to Monday straight through the weekend.
  const r = scheduleSheet(two)!;
  const cure = r.tasks.get(two.rows.find((x) => nameOf(two, x) === "Concrete curing (runs through weekends)")!.id)!;
  assert.equal(toDayIndex(cure.finish) - toDayIndex(cure.start), 6, "seven consecutive days");
  // Earthmoving on the 6-day calendar works a Saturday.
  const er = scheduleSheet(earth)!;
  const trim = er.tasks.get(earth.rows.find((x) => nameOf(earth, x) === "Trim to formation")!.id)!;
  assert.equal(new Date(`${trim.finish}T00:00:00Z`).getUTCDay(), 6, `Trim to formation finishes on a Saturday (${trim.finish})`);
});

test("⛔ dates move with the chosen start — every bar, by exactly the shift", () => {
  for (let i = 0; i < STARTER_TEMPLATES.length; i++) {
    const a = make(i, "2026-10-05");
    const b = make(i, "2027-03-01"); // 21 weeks later, also a Monday
    const shift = toDayIndex("2027-03-01") - toDayIndex("2026-10-05");
    const ra = scheduleSheet(a)!;
    const rb = scheduleSheet(b)!;
    assert.equal(b.schedule.projectStart, "2027-03-01");
    for (let k = 0; k < a.rows.length; k++) {
      const ta = ra.tasks.get(a.rows[k].id)!;
      const tb = rb.tasks.get(b.rows[k].id)!;
      assert.equal(tb.start, fromDayIndex(toDayIndex(ta.start) + shift), `${nameOf(a, a.rows[k])} start moved`);
      assert.equal(tb.finish, fromDayIndex(toDayIndex(ta.finish) + shift), `${nameOf(a, a.rows[k])} finish moved`);
    }
  }
});

test("authored dates move with the start; calendar holidays do not", () => {
  const src = make(0, STARTER_ANCHOR);
  const deadline = col(src, "deadline");
  const cDate = col(src, "constraintDate");
  const row = src.rows.find((r) => nameOf(src, r) === "Practical completion")!;
  row.cells[deadline] = "2026-04-30";
  row.cells[cDate] = "2026-03-02";
  src.periodBands = [{ from: "2026-01-05", to: "2026-02-06", label: "Pre-construction", color: "#e8eef6", opacity: 1 }];
  src.schedule.projectCalendar = { ...src.schedule.projectCalendar!, exceptions: [{ date: "2026-04-03", working: false, note: "Bank holiday" }] };

  const moved = instantiateTemplate({ sheet: src, anchor: STARTER_ANCHOR }, { start: "2026-01-12" });
  const r = moved.rows.find((x) => nameOf(moved, x) === "Practical completion")!;
  assert.equal(r.cells[deadline], "2026-05-07", "the deadline moved a week");
  assert.equal(r.cells[cDate], "2026-03-09", "the constraint date moved a week");
  assert.deepEqual([moved.periodBands[0].from, moved.periodBands[0].to], ["2026-01-12", "2026-02-13"], "the period band moved");
  assert.equal(moved.schedule.projectCalendar?.exceptions?.[0].date, "2026-04-03", "a bank holiday stays where it is");
});

test("a new schedule from a template has its own ids, and its logic still joins the same rows", () => {
  const tmpl = STARTER_TEMPLATES[0].build();
  const a = instantiateTemplate({ sheet: tmpl, anchor: STARTER_ANCHOR }, { start: "2026-10-05", name: "Level 3 fit-out" });
  const b = instantiateTemplate({ sheet: tmpl, anchor: STARTER_ANCHOR }, { start: "2026-10-05" });
  assert.equal(a.name, "Level 3 fit-out");
  assert.equal(b.name, "Building fit-out");
  assert.notEqual(a.id, tmpl.id);
  const ids = new Set(tmpl.rows.map((r) => r.id as string));
  assert.ok(a.rows.every((r) => !ids.has(r.id)), "no row id is shared with the template");
  assert.ok(a.rows.every((r) => !b.rows.some((x) => x.id === r.id)), "nor with another schedule from it");
  assert.ok(a.views.every((v) => v.sheetId === a.id), "the views belong to the new sheet");

  // Logic by NAME: the same predecessors, now pointing at the re-minted rows.
  const logic = (s: Sheet) => {
    const preds = col(s, "predecessors");
    const byId = new Map(s.rows.map((r) => [r.id as string, nameOf(s, r)]));
    return s.rows.map((r) => [nameOf(s, r), ((r.cells[preds] as string[] | undefined) ?? []).map((l) => `${byId.get(l.split(":")[0])}:${l.split(":").slice(1).join(":")}`)]);
  };
  assert.deepEqual(logic(a), logic(tmpl));
  assert.ok(logic(a).some(([, l]) => (l as string[]).some((x) => x.includes(":SS:3"))), "the control: lags and types are in the comparison");
  // Parents re-pointed too.
  const parentNames = (s: Sheet) => s.rows.map((r) => (r.parentId ? nameOf(s, s.rows.find((x) => x.id === r.parentId)!) : null));
  assert.deepEqual(parentNames(a), parentNames(tmpl));
});

/** A starter that has been LIVED IN — progress, a baseline, a data date, a lock, an assignment. */
function livedIn(): Sheet {
  const s = make(0, STARTER_ANCHOR);
  const first = s.rows.find((r) => nameOf(s, r) === "Soft strip")!;
  const second = s.rows.find((r) => nameOf(s, r) === "Metal stud partitions")!;
  first.cells[col(s, "actualStart")] = "2026-01-12";
  first.cells[col(s, "actualFinish")] = "2026-01-16";
  first.cells[col(s, "percentCompleteDuration")] = 1;
  first.cells[col(s, "actualCost")] = 4200;
  second.cells[col(s, "actualStart")] = "2026-01-19";
  second.cells[col(s, "remainingDuration")] = "4d";
  second.cells[col(s, "percentCompletePhysical")] = 0.5;
  second.cells[col(s, "percentCompleteUnits")] = 0.4;
  s.schedule.dataDate = "2026-01-26";
  s.baselines = [BaselineSchema.parse({ id: "bl_contract", name: "Contract", takenAt: "2026-01-05T09:00:00Z" })];
  s.schedule.primaryBaselineId = "bl_contract";
  s.lockedRows = [first.id];
  s.roomId = "room-site-42";
  s.assignments = { [first.id]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: "res_x" })] };
  s.formatRules = [FormatRuleSchema.parse({ id: newId("rule"), name: "Late rows amber" })];
  return s;
}

test("⛔ Save as template strips progress, actuals, the data date, baselines, locks, the room and assignments", () => {
  const stripped = stripToStructure(livedIn());
  const progressCols = new Set(stripped.columns.filter((c) => c.system && PROGRESS_SYSTEM_COLUMNS.includes(c.system)).map((c) => c.id as string));
  assert.equal(progressCols.size, PROGRESS_SYSTEM_COLUMNS.length, "the control: every progress column exists to be checked");
  for (const r of stripped.rows) {
    for (const k of Object.keys(r.cells)) assert.ok(!progressCols.has(k), `${nameOf(stripped, r)} still carries ${k}`);
  }
  assert.equal(stripped.schedule.dataDate, null);
  assert.equal(stripped.schedule.primaryBaselineId, null);
  assert.deepEqual(stripped.baselines, []);
  assert.deepEqual(stripped.lockedRows, []);
  assert.equal(stripped.roomId, "");
  assert.deepEqual(stripped.assignments, {});
});

test("CONTROL — Save as template KEEPS the structure: rows, outline, names, durations, logic, columns, calendars, views and rules", () => {
  const live = livedIn();
  const stripped = stripToStructure(live);
  assert.equal(stripped.rows.length, live.rows.length);
  for (const system of ["duration", "predecessors", "owner", "calendar"] as const) {
    const c = col(live, system);
    assert.deepEqual(stripped.rows.map((r) => r.cells[c]), live.rows.map((r) => r.cells[c]), `${system} kept`);
  }
  assert.deepEqual(stripped.rows.map((r) => [r.id, r.parentId, r.order]), live.rows.map((r) => [r.id, r.parentId, r.order]));
  assert.deepEqual(stripped.rows.map((r) => r.cells[live.columns[0].id]), live.rows.map((r) => r.cells[live.columns[0].id]));
  assert.deepEqual(stripped.columns, live.columns);
  assert.deepEqual(stripped.schedule.projectCalendar, live.schedule.projectCalendar);
  assert.deepEqual(stripped.schedule.calendars, live.schedule.calendars);
  assert.deepEqual(stripped.views, live.views);
  assert.equal(stripped.views.length, 1, "the control: the By trade view is there to be kept");
  assert.deepEqual(stripped.formatRules, live.formatRules);
  // And the live schedule is untouched.
  assert.equal(live.schedule.dataDate, "2026-01-26");
  assert.equal(live.baselines.length, 1);
});

test("⛔ ROUND TRIP — save, store, read back and make a new schedule: the structure arrives, the progress does not", () => {
  const live = livedIn();
  const saved = templateFromSheet(live, "  Our fit-out  ", "Cat B, one floor", new Date("2026-02-01T10:00:00Z"));
  assert.equal(saved.name, "Our fit-out");
  assert.equal(saved.anchor, STARTER_ANCHOR, "anchored on the schedule's own start");
  const [back] = parseTemplates(JSON.stringify([saved]));
  assert.deepEqual(back, saved, "the stored form reads back identically");

  const made = instantiateTemplate(back, { start: "2026-06-01" });
  assert.equal(made.schedule.projectStart, "2026-06-01");
  assert.equal(made.schedule.dataDate, null);
  assert.deepEqual(made.baselines, []);
  assert.deepEqual(made.rows.map((r) => nameOf(made, r)), live.rows.map((r) => nameOf(live, r)));
  const dur = col(made, "duration");
  assert.deepEqual(made.rows.map((r) => r.cells[dur]), live.rows.map((r) => r.cells[col(live, "duration")]));
  const actual = col(made, "actualStart");
  assert.ok(made.rows.every((r) => r.cells[actual] === undefined), "no actual start survived");
  const r = scheduleSheet(made)!;
  assert.deepEqual(r.cycles, []);
  const ra = scheduleSheet(make(0, "2026-06-01"))!;
  assert.equal(r.projectFinish, ra.projectFinish, "it plans exactly as the untouched starter does from the same start");
});

test("nextMonday is the first Monday strictly after today", () => {
  assert.equal(nextMonday("2026-10-03"), "2026-10-05", "Saturday → Monday");
  assert.equal(nextMonday("2026-10-04"), "2026-10-05", "Sunday → the next day");
  assert.equal(nextMonday("2026-10-05"), "2026-10-12", "Monday → the following Monday, never today");
  assert.equal(nextMonday("2026-12-30"), "2027-01-04", "across a year end");
});

test("one bad stored template costs that template, not the others", () => {
  const good = templateFromSheet(STARTER_TEMPLATES[2].build(), "Mine");
  const parsed = parseTemplates(JSON.stringify([{ id: "nonsense" }, good]));
  assert.deepEqual(parsed.map((t) => t.name), ["Mine"]);
  assert.deepEqual(parseTemplates("not json"), []);
  assert.deepEqual(parseTemplates(null), []);
});

test("what is kept and what is left out are said in plain words, with no internal references", () => {
  for (const line of [...KEPT, ...LEFT_OUT]) {
    assert.doesNotMatch(line, /§|`|plan\.md|spec\.md/, line);
  }
  assert.ok(LEFT_OUT.some((l) => /comment/.test(l)) && LEFT_OUT.some((l) => /history/.test(l)), "comments and history are named");
  assert.ok(LEFT_OUT.some((l) => /progress/.test(l)) && LEFT_OUT.some((l) => /baseline/.test(l)));
});

test("⚠ every starter puts Trade and Area right after Owner, and shows the Calendar column only where it is about calendars", async () => {
  // Mutation sweep 2026-10-06.
  const { createScheduleSheet } = await import("./factory");
  const plain = new Map(createScheduleSheet().columns.filter((c) => c.system).map((c) => [c.system, !!c.hidden]));
  for (const t of STARTER_TEMPLATES) {
    const s = t.build();
    const names = s.columns.map((c) => c.name);
    const owner = s.columns.findIndex((c) => c.system === "owner");
    assert.deepEqual(names.slice(owner + 1, owner + 3), ["Trade", "Area"], `${t.name}: ${names.join(", ")}`);
    assert.deepEqual(s.columns.filter((c) => c.system).map((c) => c.system), [...plain.keys()], `${t.name}: every system column kept, in order`);
    const calendar = s.columns.find((c) => c.system === "calendar")!;
    assert.equal(!calendar.hidden, t.id !== "starter-fit-out", `${t.name}: the Calendar column is ${calendar.hidden ? "hidden" : "shown"}`);
    for (const c of s.columns.filter((x) => x.system && x.system !== "calendar")) assert.equal(!!c.hidden, plain.get(c.system), `${t.name}: ${c.name}'s visibility changed`);
  }
});
