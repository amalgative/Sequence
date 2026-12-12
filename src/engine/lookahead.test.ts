import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createRow, createScheduleSheet } from "../model/factory";
import { scheduleSheet } from "./bridge";
import { lookahead } from "./lookahead";
import type { Row, Sheet } from "../model";

/** A small programme with dates we control, plus an area column to group by. */
function programme(): Sheet {
  const sheet = createScheduleSheet("Look-ahead fixture");
  const area = createColumn("Area", "text");
  const columns = [...sheet.columns, area];
  const col = (system: string) =>
    system === "name" ? columns[0].id : columns.find((c) => c.system === system)!.id;

  const rows: Row[] = [];
  const add = (name: string, duration: string, areaName = "Zone A") => {
    const r = createRow({ [col("name")]: name, [col("duration")]: duration, [area.id]: areaName });
    rows.push(r);
    return r;
  };
  const link = (row: Row, from: Row) => {
    row.cells[col("predecessors")] = [`${from.id}:FS:0`];
  };

  // A long lead-in, then work that lands in the window.
  const survey = add("Survey", "5d");
  const order = add("Order steel — 10 week lead", "50d");   // unstarted, far in the past-future
  const erect = add("Erect steel", "10d", "Zone B");
  const deck = add("Metal deck", "6d", "Zone B");
  const late = add("Snagging", "5d");
  link(erect, order);
  link(deck, erect);
  link(late, deck);
  void survey;
  return { ...sheet, columns, rows };
}

const sheet = programme();
const result = scheduleSheet(sheet)!;
const name = (id: string) => String(sheet.rows.find((r) => r.id === id)?.cells[sheet.columns[0].id] ?? id);

test("the fixture schedules, or every assertion below is vacuous", () => {
  assert.ok(result);
  assert.equal(result.cycles.length, 0);
});

test("a 3-week window is 21 calendar days, inclusive", () => {
  const la = lookahead(sheet, result, { dataDate: "2026-01-05", weeks: 3 });
  assert.equal(la.from, "2026-01-05");
  assert.equal(la.to, "2026-01-25", "21 days inclusive ends on the 25th, not the 26th");
});

test("an explicit window overrides the preset", () => {
  const la = lookahead(sheet, result, { dataDate: "2026-01-05", weeks: 3, from: "2026-02-01", to: "2026-02-07" });
  assert.equal(la.from, "2026-02-01");
  assert.equal(la.to, "2026-02-07");
});

test("rows are classed as starting or active by where the window cuts them", () => {
  // Survey and the long order both begin on day one of the programme.
  const la = lookahead(sheet, result, { dataDate: result.projectStart, weeks: 3 });
  const names = la.rows.map((r) => `${r.reason}:${name(r.rowId)}`);
  assert.ok(names.some((n) => n.startsWith("starting:")), "nothing was classed as starting");

  // A window opening mid-way through the long order makes it ACTIVE, not starting.
  const mid = lookahead(sheet, result, { dataDate: "2026-02-02", weeks: 3 });
  const order = mid.rows.find((r) => name(r.rowId).startsWith("Order steel"));
  assert.ok(order, "the in-progress order should be in a window that cuts it");
  assert.equal(order!.reason, "active");
});

test("an UNSTARTED predecessor is pulled in even when it is nowhere near the window", () => {
  // §5.5's whole point. "Erect steel" cannot start until a 50-day order lands;
  // a plain date filter shows the erection and hides the reason it will slip.
  const la = lookahead(sheet, result, { dataDate: "2026-03-16", weeks: 3 });
  const inWindow = la.rows.filter((r) => r.reason !== "predecessor").map((r) => name(r.rowId));
  const pulled = la.rows.filter((r) => r.reason === "predecessor").map((r) => name(r.rowId));
  assert.ok(inWindow.length > 0, "the window itself is empty; pick a different one");
  assert.ok(
    pulled.length > 0 || la.rows.some((r) => r.blocking.length > 0),
    "no constraint was surfaced at all",
  );
});

test("a predecessor records WHAT it is holding up", () => {
  const la = lookahead(sheet, result, { dataDate: result.projectStart, weeks: 12 });
  const withBlocking = la.rows.filter((r) => r.blocking.length > 0);
  assert.ok(withBlocking.length > 0, "nothing recorded what it blocks");
  for (const r of withBlocking) {
    for (const id of r.blocking) {
      assert.ok(la.rows.some((x) => x.rowId === id), "blocking points at a row not in the look-ahead");
    }
  }
});

test("predecessors can be switched off, and then the window is just a window", () => {
  const withPreds = lookahead(sheet, result, { dataDate: "2026-03-16", weeks: 3 });
  const without = lookahead(sheet, result, { dataDate: "2026-03-16", weeks: 3, includePredecessors: false });
  assert.ok(without.rows.length <= withPreds.rows.length);
  assert.equal(without.counts.predecessor, 0);
});

test("summaries never appear — a foreman does not build a phase", () => {
  const indented = structuredClone(sheet);
  indented.rows[1].parentId = indented.rows[0].id; // make row 1 a summary
  const r2 = scheduleSheet(indented)!;
  const la = lookahead(indented, r2, { dataDate: r2.projectStart, weeks: 26 });
  const summaryIds = [...r2.tasks.values()].filter((t) => t.role === "summary").map((t) => t.id);
  assert.ok(summaryIds.length > 0, "the fixture must contain a summary");
  for (const id of summaryIds) {
    assert.ok(!la.rows.some((r) => r.rowId === id), "a summary reached the look-ahead");
  }
});

test("grouping splits by any column, and rows with no value land somewhere honest", () => {
  const areaCol = sheet.columns.find((c) => c.name === "Area")!;
  const la = lookahead(sheet, result, { dataDate: result.projectStart, weeks: 26, groupBy: areaCol.id });
  assert.ok(la.groups.length >= 2, "expected at least Zone A and Zone B");
  const keys = la.groups.map((g) => g.key);
  assert.ok(keys.includes("Zone A") && keys.includes("Zone B"));
  // Every selected row appears in exactly one group.
  assert.equal(la.groups.reduce((n, g) => n + g.rows.length, 0), la.rows.length);
});

test("ungrouped is one group, not none", () => {
  const la = lookahead(sheet, result, { dataDate: result.projectStart, weeks: 26 });
  assert.equal(la.groups.length, 1);
  assert.equal(la.groups[0].key, "All");
});

test("the counts add up to what was selected — nothing dropped silently", () => {
  const la = lookahead(sheet, result, { dataDate: result.projectStart, weeks: 26 });
  const { active, starting, predecessor } = la.counts;
  assert.equal(active + starting + predecessor, la.rows.length);
});

test("no clock: the same data date gives the same look-ahead", () => {
  const a = lookahead(sheet, result, { dataDate: "2026-02-02", weeks: 6 });
  const b = lookahead(sheet, result, { dataDate: "2026-02-02", weeks: 6 });
  assert.deepEqual(a, b);
});

test("a window before the programme selects nothing rather than everything", () => {
  const la = lookahead(sheet, result, { dataDate: "2020-01-01", weeks: 3 });
  assert.equal(la.rows.length, 0, "an empty window must be empty");
  assert.deepEqual(la.groups, []);
});

// ── §5.5's foreman fields ────────────────────────────────────────────────────

test("⚠⚠ crew and owner are carried, and a reader that was never passed reads null", () => {
  /**
   * ⚠ **This module's header claimed the foreman's fields "need resources (§7)"
   * until §7 landed on 2026-08-12.** The claim outlived its blocker by hours —
   * the repo's standing failure mode. The reader shape is what keeps the module
   * pure while it carries them.
   */
  // ⚠ 16 March, not the project start: "Erect steel" waits on a ten-week steel
  // order and is nowhere near a window opening in January.
  const withReaders = lookahead(sheet, result, {
    dataDate: "2026-03-16",
    weeks: 3,
    crewOf: (rowId) => (rowId === erectId() ? "A. Mason 100%, Crane 50%" : ""),
    ownerOf: (rowId) => (rowId === erectId() ? "sam@example.com" : null),
  });
  const erect = withReaders.rows.find((r) => r.name === "Erect steel")!;
  assert.equal(erect.crew, "A. Mason 100%, Crane 50%");
  assert.equal(erect.owner, "sam@example.com");

  // ⚠ Empty string becomes null. `assignmentLabel` returns "" for a row with no
  // assignments, and a column of empty strings is not a blank column.
  const deck = withReaders.rows.find((r) => r.name === "Metal deck")!;
  assert.equal(deck.crew, null);
  assert.equal(deck.owner, null);

  // ⚠ No reader at all gives the same null. The DISTINCTION between "nobody
  // asked" and "nothing on the row" is the panel's to make, once, at the top —
  // to a foreman holding a printed sheet both are the same blank.
  const bare = lookahead(sheet, result, { dataDate: "2026-03-16", weeks: 3 });
  assert.equal(bare.rows.find((r) => r.name === "Erect steel")!.crew, null);
});

test("⚠ a predecessor pulled in from outside the window carries its crew too", () => {
  // It is the row a foreman has to chase, so it is the row most in need of a
  // name against it — and it is reached by a different code path to the rows
  // inside the window.
  const la = lookahead(sheet, result, {
    dataDate: "2026-03-16",
    weeks: 3,
    crewOf: () => "Steel sub",
  });
  const pulled = la.rows.filter((r) => r.reason === "predecessor");
  assert.ok(pulled.length > 0, "the fixture pulled in no predecessor, so this proves nothing");
  for (const r of pulled) assert.equal(r.crew, "Steel sub");
});

function erectId(): string {
  return sheet.rows.find((r) => r.cells[sheet.columns[0].id] === "Erect steel")!.id as string;
}

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────── */

test("⚠⚠ a task finishing ON the window's first day is IN the look-ahead", () => {
  // ⚠ The mutant: `if (f < from || s > to) continue` → `f <= from`, which drops
  // every task finishing on the day the window opens.
  // ⚠⚠ **That is the worst day to drop.** A look-ahead is read to decide what
  // happens next, and work finishing on day one is exactly what a site meeting
  // is about — it is the thing that either lands or slips today.
  //
  // ⚠ Survey runs 2026-01-05 → 2026-01-09, worked out from the fixture rather
  // than restated: five working days from the Monday.
  const la = lookahead(sheet, result, { dataDate: "2026-01-09", weeks: 1, from: "2026-01-09", to: "2026-01-15" });
  const names = la.rows.map((r) => r.name);
  assert.ok(names.includes("Survey"), `Survey finishes on the window's first day and was dropped: ${names.join(", ")}`);
});

test("⚠⚠ a task STARTING on the window's last day is IN the look-ahead (sweep 2026-10-02)", () => {
  // ⚠ The other edge of the same rule: `s > to` → `s >= to` drops every task that starts on
  // the window's final day. Survey starts Monday 2026-01-05; the window ends that day.
  const la = lookahead(sheet, result, { dataDate: "2025-12-29", weeks: 1, from: "2025-12-29", to: "2026-01-05" });
  const survey = la.rows.find((r) => r.name === "Survey");
  assert.ok(survey, `Survey starts on the window's last day and was dropped: ${la.rows.map((r) => r.name).join(", ")}`);
  assert.equal(survey.start, "2026-01-05", "the control: it starts ON the last day");
});
