/**
 * `lookaheadFor` — the ONE entry point from a schedule's remembered look-ahead settings to the rows
 * (2026-10-03). The panel, the main view's look-ahead mode, the actions and the wall print
 * all call it, so these tests are what hold them to the same window.
 *
 * The fixture's dates, as the engine schedules them (checked by the first test):
 *   Survey  2026-01-05 → 01-09   Order 01-05 → 03-13   Erect 03-16 → 03-27   Deck 03-30 → 04-06
 * with Order → Erect → Deck finish-to-start, nothing started.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createRow, createScheduleSheet } from "../model/factory";
import { scheduleSheet } from "./bridge";
import { lookaheadFor } from "./lookahead";
import { defaultLookaheadSettings, type LookaheadSettings } from "../model/lookAheadSettings";
import type { Row, Sheet } from "../model";

function programme(dataDate: string | null): Sheet {
  const sheet = createScheduleSheet("Window fixture");
  const area = createColumn("Area", "text");
  const columns = [...sheet.columns, area];
  const col = (system: string) => (system === "name" ? columns[0].id : columns.find((c) => c.system === system)!.id);
  const rows: Row[] = [];
  const add = (name: string, duration: string, a: string) => {
    const r = createRow({ [col("name")]: name, [col("duration")]: duration, [area.id]: a });
    rows.push(r);
    return r;
  };
  const link = (row: Row, from: Row) => {
    row.cells[col("predecessors")] = [`${from.id}:FS:0`];
  };
  add("Survey", "5d", "Zone A");
  const order = add("Order", "50d", "Zone A");
  const erect = add("Erect", "10d", "Zone B");
  const deck = add("Deck", "6d", "Zone B");
  link(erect, order);
  link(deck, erect);
  // A start constraint dated AFTER the data date but BEFORE Deck's own start — a permit in hand
  // by the time the work arrives, but not yet as of the data date.
  deck.cells[col("constraint")] = "startNoEarlierThan";
  deck.cells[col("constraintDate")] = "2026-03-20";
  return { ...sheet, columns, rows, schedule: { ...sheet.schedule, dataDate } };
}

const at = (dataDate: string | null) => {
  const sheet = programme(dataDate);
  const result = scheduleSheet(sheet)!;
  const name = (id: string) => String(sheet.rows.find((r) => r.id === id)?.cells[sheet.columns[0].id]);
  const run = (settings: Partial<LookaheadSettings>, ctx: { today?: string; offsetWeeks?: number } = {}) => {
    const out = lookaheadFor(sheet, result, { ...defaultLookaheadSettings(), ...settings }, { today: ctx.today ?? "2026-01-01", offsetWeeks: ctx.offsetWeeks });
    return { ...out, list: out.la.rows.map((r) => `${r.reason}:${name(r.rowId)}`) };
  };
  return { sheet, result, run, areaId: sheet.columns[sheet.columns.length - 1].id };
};

/**
 * ⚠ The data date is the PROJECT START throughout: a later data date pushes unstarted work to it
 * (that is what a data date means), which would move the very dates these tests reason about.
 */
const DATA_DATE = "2026-01-05";

test("the fixture schedules as the header says, or nothing below means anything", () => {
  const { sheet, result } = at(DATA_DATE);
  const d = (n: string) => result.tasks.get(sheet.rows.find((r) => r.cells[sheet.columns[0].id] === n)!.id)!;
  assert.equal(d("Order").start, "2026-01-05");
  assert.equal(d("Erect").start, "2026-03-16");
  assert.equal(d("Deck").start, "2026-03-30");
});

test("the remembered length decides the window, from the data date", () => {
  const { run } = at(DATA_DATE);
  const one = run({ length: 1 });
  assert.equal(one.window.from, "2026-01-05");
  assert.equal(one.window.to, "2026-01-11");
  assert.deepEqual(one.list, ["starting:Order", "starting:Survey"]);
  // The control for the length: 11 weeks reaches Erect (03-16), 1 week does not.
  assert.ok(run({ length: 11 }).list.includes("starting:Erect"));
  assert.ok(!run({ length: 10 }).list.includes("starting:Erect"), "10 weeks ends on 03-15, the day before");
  const days = run({ length: 71, unit: "days" });
  assert.equal(days.window.to, "2026-03-16");
  assert.ok(days.list.includes("starting:Erect"), "71 days from 01-05 includes 03-16");
  assert.ok(!run({ length: 70, unit: "days" }).list.includes("starting:Erect"));
});

test("a step moves the window by whole weeks and the rows follow it", () => {
  const { run } = at(DATA_DATE);
  const later = run({ length: 1 }, { offsetWeeks: 10 });
  assert.equal(later.window.from, "2026-03-16");
  assert.equal(later.window.to, "2026-03-22");
  // The order is far outside the window and unstarted, so it comes in as what holds Erect up.
  assert.deepEqual(later.list, ["predecessor:Order", "starting:Erect"]);
  const back = run({ length: 1 }, { offsetWeeks: 12 });
  assert.deepEqual(back.list, ["predecessor:Erect", "starting:Deck"]);
});

test("today and next Monday anchor on the injected today, not on the data date", () => {
  const { run } = at(DATA_DATE);
  const today = run({ length: 1, start: "today" }, { today: "2026-03-30" });
  assert.equal(today.window.from, "2026-03-30");
  assert.ok(today.list.includes("starting:Deck"));
  // Friday the 27th → Monday the 30th.
  const monday = run({ length: 1, start: "nextMonday" }, { today: "2026-03-27" });
  assert.equal(monday.window.from, "2026-03-30");
  assert.equal(monday.dataDate, DATA_DATE, "re-anchoring the window does not move the data date");
});

test("predecessors off is a plain window — the unstarted order is not pulled in", () => {
  const { run } = at(DATA_DATE);
  assert.deepEqual(run({ length: 1, includePredecessors: false }, { offsetWeeks: 10 }).list, ["starting:Erect"]);
});

test("with no data date the window rolls from the project start, and says so", () => {
  const out = at(null).run({ length: 1 });
  assert.equal(out.dataDateIsFallback, true);
  assert.equal(out.window.from, "2026-01-05");
  assert.equal(at(DATA_DATE).run({}).dataDateIsFallback, false);
  // The control: a data date that is NOT the project start is where the window opens.
  assert.equal(at("2026-03-16").run({ length: 1 }).window.from, "2026-03-16");
});

test("constraint flags are judged against the DATA DATE, however the window is anchored", () => {
  const { run } = at(DATA_DATE);
  // The window opens on 03-30 — AFTER the permit date of 03-20. Judged against the window's
  // start the permit would have cleared; judged against the data date (01-05) it has not.
  const later = run({ length: 1, start: "today" }, { today: "2026-03-30" });
  const deck = later.la.rows.find((r) => r.reason === "starting")!;
  assert.ok(
    deck.flags.some((f) => f.kind === "startConstraint" && f.text.includes("2026-03-20")),
    "the permit is still after the data date, so it is still a constraint",
  );
});

test("grouping: a remembered column groups; one since deleted reads as ungrouped", () => {
  const { run, areaId } = at(DATA_DATE);
  assert.deepEqual(run({ length: 1, groupBy: areaId }, { offsetWeeks: 10 }).la.groups.map((g) => g.key), ["Zone A", "Zone B"]);
  assert.deepEqual(run({ length: 1, groupBy: "col_gone" }, { offsetWeeks: 10 }).la.groups.map((g) => g.key), ["All"]);
});

