/**
 * XER export.
 *
 * ⚠⚠ **THERE IS NO ROUND TRIP HERE AND THAT IS THE POINT.** Every other
 * interchange format in this tree is tested by writing and reading it back, and
 * `import/xlsx.test.ts` records why that is not enough on its own. For XER it is
 * not even available: **there is no importer**, and `reconciliation/xer-scoping.md`
 * explains that writing one without a real `.xer` would mean testing this
 * exporter against a reader built from the same guesses — the very shape this
 * repo calls *"when the thing under test is a reader, the writer beside it is
 * the wrong fixture generator"*, run in reverse.
 *
 * So these assert the ENCODINGS and the STRUCTURE, which are the things that
 * can be wrong while the file still looks fine:
 *
 * - durations and lag in **hours**, not days — the error that produces a valid
 *   schedule one eighth as long;
 * - a **summary is a WBS node**, not an activity;
 * - every `%R` has exactly as many fields as its `%F`, which is what a tab
 *   inside a task name silently destroys;
 * - the fidelity report tells the user the file has never been opened in the XER scheduler.
 *
 * ⛔ **What no test here can tell you: whether the XER scheduler accepts the file.** That needs
 * the XER scheduler, and there is not one. Do not read a green suite as validation.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { toScheduleXer } from "./xer";
import { ReportBuilder } from "../fidelity";
import { createRow, createScheduleSheet, demoSheet } from "../../model/factory";
import { scheduleSheet } from "../../engine/bridge";
import { childrenOf } from "../../model/row";
import { orderBetween } from "../../model/order";
import { encodeLink } from "../../model/predecessorCell";
import type { RelationshipType, Row, ScheduleSystemColumn, Sheet } from "../../model";

const NOW = Date.parse("2026-08-31T12:00:00Z");

function xerOf(sheet = demoSheet(), report?: ReportBuilder) {
  return toScheduleXer({ sheet, result: scheduleSheet(sheet), now: NOW, report });
}

/** Split the file into `{ table: { fields, rows } }`. */
function tables(text: string) {
  const out: Record<string, { fields: string[]; rows: string[][] }> = {};
  let current = "";
  for (const line of text.split("\n")) {
    const parts = line.split("\t");
    if (parts[0] === "%T") {
      current = parts[1];
      out[current] = { fields: [], rows: [] };
    } else if (parts[0] === "%F") {
      out[current].fields = parts.slice(1);
    } else if (parts[0] === "%R") {
      out[current].rows.push(parts.slice(1));
    }
  }
  return out;
}

const col = (t: { fields: string[]; rows: string[][] }, row: string[], name: string) =>
  row[t.fields.indexOf(name)];

/* ── the container ────────────────────────────────────────────────────────── */

test("⚠ the file is a well-formed XER envelope", () => {
  const text = xerOf();
  assert.ok(text.startsWith("ERMHDR\t"), "no ERMHDR header — the XER scheduler will not recognise the file at all");
  assert.ok(text.trimEnd().endsWith("%E"), "the file does not end with %E");
  const t = tables(text);
  for (const name of ["PROJECT", "CALENDAR", "PROJWBS", "TASK", "TASKPRED"]) {
    assert.ok(t[name], `the ${name} table is missing`);
  }
});

test("⛔⛔ EVERY ROW HAS EXACTLY AS MANY FIELDS AS ITS HEADER", () => {
  // ⚠⚠ XER has NO quoting. One stray tab shifts every later field on that row
  // into the wrong column, and the file still parses — it just means something
  // else. This is the assertion that catches it.
  const t = tables(xerOf());
  for (const [name, table] of Object.entries(t)) {
    for (const [i, row] of table.rows.entries()) {
      assert.equal(
        row.length,
        table.fields.length,
        `${name} row ${i} has ${row.length} fields against ${table.fields.length} in %F`,
      );
    }
  }
});

test("⚠⚠ a TAB or NEWLINE in a task name cannot shift the columns", () => {
  const sheet = demoSheet();
  const nameId = sheet.columns[0].id;
  const leaf = sheet.rows.find((r) => childrenOf(sheet.rows, r.id).length === 0)!;
  leaf.cells[nameId] = "Excavate\tphase\ntwo";

  const t = tables(xerOf(sheet));
  for (const row of t.TASK.rows) {
    assert.equal(row.length, t.TASK.fields.length, "a tab in a name shifted the record");
  }
  const names = t.TASK.rows.map((r) => col(t.TASK, r, "task_name"));
  assert.ok(
    names.some((n) => n === "Excavate phase two"),
    `the name was not made safe — got ${JSON.stringify(names)}`,
  );
});

/* ── the encodings, which are the whole job ───────────────────────────────── */

test("⛔⛔ DURATIONS ARE HOURS, NOT DAYS", () => {
  const t = tables(xerOf());
  const excavate = t.TASK.rows.find((r) => col(t.TASK, r, "task_name") === "Excavate");
  assert.ok(excavate, "Excavate is not in the file");
  // ⚠⚠ The demo sheet's Excavate is 5d. At the default 8-hour day that is 40
  // HOURS. A 5 here is the defect this assertion exists for: the schedule would
  // still be valid, and one eighth as long.
  assert.equal(col(t.TASK, excavate, "target_drtn_hr_cnt"), "40");
});

test("⚠ hours-per-day is honoured, and it is the number everything divides by", () => {
  const sheet = demoSheet();
  const text = toScheduleXer({ sheet, result: scheduleSheet(sheet), hoursPerDay: 10, now: NOW });
  const t = tables(text);
  const excavate = t.TASK.rows.find((r) => col(t.TASK, r, "task_name") === "Excavate")!;
  assert.equal(col(t.TASK, excavate, "target_drtn_hr_cnt"), "50", "5d at a 10-hour day is 50 hours");
  assert.equal(col(t.CALENDAR, t.CALENDAR.rows[0], "day_hr_cnt"), "10", "the calendar disagrees with the durations");
});

test("⚠⚠ a SUMMARY becomes a WBS node and is NOT written as an activity", () => {
  const sheet = demoSheet();
  const summaries = sheet.rows.filter((r) => childrenOf(sheet.rows, r.id).length > 0);
  assert.ok(summaries.length > 0, "the demo sheet has no summary row — this guard is measuring nothing");

  const t = tables(xerOf(sheet));
  const taskNames = t.TASK.rows.map((r) => col(t.TASK, r, "task_name"));
  const wbsNames = t.PROJWBS.rows.map((r) => col(t.PROJWBS, r, "wbs_name"));

  for (const s of summaries) {
    const name = String(s.cells[sheet.columns[0].id]);
    assert.ok(wbsNames.includes(name), `summary ${JSON.stringify(name)} is not a WBS node`);
    assert.ok(!taskNames.includes(name), `summary ${JSON.stringify(name)} was also written as an activity`);
  }
  // ⚠ Leaves are activities, and there are as many as the sheet has.
  assert.equal(t.TASK.rows.length, sheet.rows.length - summaries.length);
});

/**
 * ⛔⛔ **THE TEST ABOVE CHECKS THE TABLE EACH NAME LANDS IN AND NOTHING ELSE.**
 * It never reads `wbs_id` or `parent_wbs_id`, so it cannot see whether anything
 * is ATTACHED to anything. **Proven by control**: with `parentWbs()` returning
 * `ROOT_WBS` for every row — the whole hierarchy flattened, every node and every
 * activity hanging off the project — the full suite stayed green at
 * **2691 / 0 / 0**.
 *
 * ⚠⚠ **The outcome that control describes is the one this file's header calls
 * unacceptable** — *"a file that opens and shows a flat list"* — reached by the
 * other route. Summaries-as-activities was guarded; summaries as ORPHANS was
 * not. **A boundary is only guarded for the routes you thought of.**
 *
 * ⚠ `demoSheet()` cannot express it either way: it has ONE summary and one
 * level, so "attached to its parent" and "attached to the root" are the same
 * shape one step apart, and no leaf has a wrong node available to land on.
 */
function nestedSheet(): Sheet {
  const sheet = createScheduleSheet("Nesting probe");
  const nameId = sheet.columns[0].id;
  const dur = sheet.columns.find((c) => c.system === "duration")!.id;

  const rows: Row[] = [];
  let order: string | null = null;
  const add = (name: string, parentId: string | null, duration?: string) => {
    order = orderBetween(order, null);
    const row = createRow(
      duration === undefined ? { [nameId]: name } : { [nameId]: name, [dur]: duration },
      parentId,
      order,
    );
    rows.push(row);
    return row;
  };

  // ⚠ THREE levels, because ASK 1's fixture checklist asks a real `.xer` for
  // "a WBS three or four levels deep" — the depth at which a parent chain can
  // be wrong without being empty.
  const top = add("Enabling works", null);
  const mid = add("Site clearance", top.id);
  add("Fell trees", mid.id, "4d");
  // ⚠⚠ A SECOND top-level summary, so a leaf has a WRONG node available to
  // land on. With one summary, misattachment and correct attachment are
  // indistinguishable.
  const other = add("Piling", null);
  add("Set out", other.id, "2d");

  return { ...sheet, rows };
}

test("⛔⛔ THE WBS IS A TREE, and each activity hangs off ITS OWN node", () => {
  const t = tables(xerOf(nestedSheet()));
  const wbs = (name: string) => {
    const row = t.PROJWBS.rows.find((r) => col(t.PROJWBS, r, "wbs_name") === name);
    assert.ok(row, `${JSON.stringify(name)} is not a WBS node at all`);
    return { id: col(t.PROJWBS, row, "wbs_id"), parent: col(t.PROJWBS, row, "parent_wbs_id") };
  };

  // The project's own node is the one with no parent. Found, not assumed to be 1.
  const roots = t.PROJWBS.rows.filter((r) => col(t.PROJWBS, r, "parent_wbs_id") === "");
  assert.equal(roots.length, 1, "a project must have exactly one root WBS node");
  const rootId = col(t.PROJWBS, roots[0], "wbs_id");

  const enabling = wbs("Enabling works");
  const clearance = wbs("Site clearance");
  const piling = wbs("Piling");

  assert.equal(enabling.parent, rootId, "a top-level summary must hang off the project");
  assert.equal(piling.parent, rootId, "a top-level summary must hang off the project");
  // ⚠⚠ The one a flattened hierarchy gets wrong: depth THREE.
  assert.notEqual(clearance.parent, rootId, "the whole hierarchy is flat — a nested summary hangs off the project");
  assert.equal(clearance.parent, enabling.id, "a nested summary does not hang off its own parent");

  const task = (name: string) => {
    const row = t.TASK.rows.find((r) => col(t.TASK, r, "task_name") === name);
    assert.ok(row, `${JSON.stringify(name)} is not an activity`);
    return col(t.TASK, row, "wbs_id");
  };
  assert.equal(task("Fell trees"), clearance.id, "an activity is not under the node it belongs to");
  // ⚠ The second branch: this is what makes the assertion above a measurement
  // rather than a coincidence — there is another node it could have landed on.
  assert.equal(task("Set out"), piling.id, "an activity landed under the wrong summary");
});

/**
 * ⚠ **What this proves is the SHAPE of every relationship the worked example
 * writes** — a well-formed code and a numeric lag — and that is all it can
 * prove, because `demoSheet()`'s six links are all `FS` with lag `0`. The test
 * below is the one that pins the mapping and the unit. **Do not re-title this
 * one to claim the other's subject; that is the defect it was rescued from.**
 */
test("⚠ every relationship the worked example writes is a well-formed code and a numeric lag", () => {
  const t = tables(xerOf());
  assert.ok(t.TASKPRED.rows.length > 0, "no relationships were written at all");
  for (const row of t.TASKPRED.rows) {
    const type = col(t.TASKPRED, row, "pred_type");
    assert.match(type, /^PR_(FS|SS|FF|SF)$/, `${type} is not an XER relationship code`);
    // Lag is a number — never blank, and never a unit suffix.
    assert.match(col(t.TASKPRED, row, "lag_hr_cnt"), /^-?\d+(\.\d+)?$/);
  }
});

/**
 * ⛔⛔ **THE FIXTURE COULD NOT EXPRESS WHAT THE TEST ABOVE WAS NAMED FOR.**
 * It was titled *"all FOUR relationship types map, and lag is in HOURS"* and
 * proved neither half: `demoSheet()` writes `PR_FS` six times and `0` six
 * times — **measured, not assumed** — so the loop sees one code and one lag,
 * and a regex admitting four codes is satisfied by the one that is there.
 *
 * ⛔⛔ **PROVEN BY CONTROL RATHER THAN ARGUED.** With `PRED_TYPES`' `SS`, `FF`
 * and `SF` all mapped to `PR_FS`, **and** `lagHours` written as `link.lagDays`
 * — a lag one eighth of its true size, the exact failure this file's header
 * names — **the FULL suite stayed green at 2690 / 0 / 0.**
 *
 * ⚠ The same shape the record already carries for Schedule XML: *"the round trip
 * would have caught it; its fixture had no elapsed duration."* **The gap was
 * the fixture, not the assertion**, in both places.
 */
const LINK_CASES: { type: RelationshipType; code: string; lagDays: number }[] = [
  { type: "FS", code: "PR_FS", lagDays: 2 },
  { type: "SS", code: "PR_SS", lagDays: 0.5 },
  // ⚠⚠ A NEGATIVE lag is a LEAD, and it had **zero** occurrences in any export
  // or import test in this tree. A sign lost in conversion moves a programme
  // the wrong way and leaves it valid.
  { type: "FF", code: "PR_FF", lagDays: -1 },
  { type: "SF", code: "PR_SF", lagDays: 3 },
];

/**
 * One predecessor and one successor per relationship type, each with a
 * DIFFERENT lag.
 *
 * ⚠⚠ **The lags differ on purpose.** Every link in `demoSheet()` has lag `0`,
 * and zero is the one value a unit error cannot change — `0` days and `0` hours
 * are the same string. Four distinct non-zero lags make the rows
 * non-interchangeable as well, so a mapping that returns the right SET by
 * accident still fails.
 *
 * ⚠ Every row is a leaf. A link touching a summary is dropped by name — a
 * summary is a WBS node here — and that is a different test's subject.
 */
function fourLinkSheet(): Sheet {
  const sheet = createScheduleSheet("Logic probe");
  const nameId = sheet.columns[0].id;
  const sys = (s: ScheduleSystemColumn) => sheet.columns.find((c) => c.system === s)!.id;

  const rows: Row[] = [];
  let order: string | null = null;
  const add = (cells: Record<string, unknown>) => {
    order = orderBetween(order, null);
    const row = createRow(cells, null, order);
    rows.push(row);
    return row;
  };

  const base = add({ [nameId]: "Base", [sys("duration")]: "5d" });
  for (const { type, lagDays } of LINK_CASES) {
    add({
      [nameId]: `${type} ${lagDays}d`,
      [sys("duration")]: "2d",
      [sys("predecessors")]: [encodeLink({ from: String(base.id), type, lagDays })],
    });
  }
  return { ...sheet, rows };
}

test("⛔⛔ ALL FOUR types map to DISTINCT codes, and a lag REALLY is in hours", () => {
  const t = tables(xerOf(fourLinkSheet()));
  assert.equal(
    t.TASKPRED.rows.length,
    LINK_CASES.length,
    "not every link reached the file — the fixture, not the mapping, is what this asserts first",
  );

  const lagOf = new Map<string, string>();
  for (const row of t.TASKPRED.rows) {
    lagOf.set(col(t.TASKPRED, row, "pred_type"), col(t.TASKPRED, row, "lag_hr_cnt"));
  }

  // ⚠⚠ The SET, not a regex: four DISTINCT codes, so collapsing any of them
  // onto `PR_FS` fails here instead of passing four times over.
  assert.deepEqual(
    [...lagOf.keys()].sort(),
    LINK_CASES.map((c) => c.code).sort(),
    "the four relationship types did not map to four distinct XER codes",
  );

  // ⚠⚠ HOURS. The multiplier is the format's 8-hour day, and the literals
  // below are days × 8 written out rather than computed by the code under test.
  for (const { type, code, lagDays } of LINK_CASES) {
    assert.equal(
      lagOf.get(code),
      String(lagDays * 8),
      `a ${type} lag of ${lagDays} days was not written as ${lagDays * 8} hours`,
    );
  }
});

test("⚠ a milestone is TT_Mile, and status is derived rather than invented", () => {
  const t = tables(xerOf());
  const complete = t.TASK.rows.find((r) => col(t.TASK, r, "task_name") === "Substructure complete");
  assert.ok(complete, "the demo sheet's finish milestone is missing");
  assert.equal(col(t.TASK, complete, "task_type"), "TT_Mile");
  for (const row of t.TASK.rows) {
    assert.match(col(t.TASK, row, "status_code"), /^TK_(NotStart|Active|Complete)$/);
  }
});

/* ── §17.3, and the thing the user most needs told ────────────────────────── */

test("⛔⛔ THE REPORT SAYS THE FILE HAS NEVER BEEN OPENED IN A SCHEDULER", () => {
  const report = new ReportBuilder("XER", "export");
  const sheet = demoSheet();
  xerOf(sheet, report);
  const built = report.build(sheet.rows.length);
  const text = JSON.stringify(built).toLowerCase();

  // ⚠⚠ Not a style preference. This export is written from a published
  // description and validated against nothing, and the person about to hand the
  // file to a client is the one who has to know that.
  // ⚠ It names the FORMAT, never the application that reads it (decided 2026-10-10: other
  // companies' product names replaced everywhere) — it said "not yet opened in" + the product.
  assert.ok(text.includes("xer"), "the report does not name the format at all");
  assert.ok(!/\bp6\b/.test(text), "the report names the application rather than the format");
  assert.ok(
    text.includes("not yet opened") || text.includes("unverified"),
    "the report no longer warns that the file is unvalidated",
  );
  // The calendar approximation, which is the one that rescales durations.
  assert.ok(text.includes("calendar"), "the missing calendar is not reported");
  assert.ok(built.entries.some((e) => e.level === "carried"), "nothing is reported as carried");
});

test("⛔⛔ AN ELAPSED DURATION IS REPORTED, because this field means WORKING time", () => {
  /**
   * ⚠⚠ **Found by READING THE ARTEFACT, not by any test above.** The demo
   * sheet's `Cure` is `7ed` — seven CALENDAR days, weekend included — and it
   * went out as 56 hours, which tells a reader seven WORKING days: nine
   * calendar days, and the programme quietly gets longer. The same shape the
   * record already names for Schedule XML.
   *
   * ⚠ There is no honest conversion — XER has no per-activity elapsed flag — so
   * the contract is that it is DECLARED. The dates remain correct because the
   * engine computed them under the elapsed rule.
   */
  const sheet = demoSheet();
  const durId = sheet.columns.find((c) => c.system === "duration")!.id;
  assert.ok(
    sheet.rows.some((r) => String(r.cells[durId] ?? "").endsWith("ed")),
    "the demo sheet has no elapsed duration left — this guard is measuring nothing",
  );

  const report = new ReportBuilder("XER", "export");
  xerOf(sheet, report);
  const text = JSON.stringify(report.build(sheet.rows.length)).toLowerCase();
  assert.ok(text.includes("elapsed"), "an elapsed duration was written as working time and never declared");
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────────
 *
 * ⚠⚠ **THIS FILE HAD NEVER BEEN MUTATED, AND 18 OF 41 MUTANTS SURVIVED** — the
 * highest rate any sweep in this tree has produced. The cause is the one the
 * header above already names: **there is no round trip here**, so every
 * assertion is one somebody thought to write, and a field nobody thought of is
 * a field nothing checks.
 *
 * ⚠ The three below are the ones that were real. The equivalents are written up
 * at the foot of the file rather than retried.
 */

test("⛔⛔ EXACTLY 100% IS COMPLETE — the boundary, not the far side of it", () => {
  // ⚠ The mutant: `pct >= 100` → `pct > 100`. An activity at exactly 100 with no
  // recorded actual finish falls through to `pct > 0` and exports **TK_Active**:
  // finished work handed over as in progress. The docblock beside it says the XER scheduler
  // "refuses a file whose progress and status disagree", so this is a file that
  // may not open at all.
  //
  // ⚠⚠ **THE FIXTURE IS THE GAP.** The only status assertion above matches
  // `/^TK_(NotStart|Active|Complete)$/` — the SHAPE and never the value — and
  // `demoSheet()` has no row at exactly 100 without an actual finish. A row with
  // an actual finish is Complete under both readings, so it cannot discriminate:
  // the percent must be the ONLY thing saying so.
  const sheet = createScheduleSheet("Complete probe");
  const nameId = sheet.columns[0].id;
  const dur = sheet.columns.find((c) => c.system === "duration")!.id;
  const pct = sheet.columns.find((c) => c.system === "percentCompleteDuration")!.id;
  // ⚠⚠ A NUMBER, not the string "1". `percentToEngine` returns `undefined` for
  // anything that is not a finite number, so a quoted percent never reaches the
  // engine at all and the fixture silently exports 0 — which is how the first
  // draft of this test failed for a reason that had nothing to do with XER.
  const rows = [
    createRow({ [nameId]: "Done", [dur]: "5d", [pct]: 1 }, null, orderBetween(null, null)),
  ];
  const t = tables(xerOf({ ...sheet, rows })).TASK;
  const done = t.rows[0];

  assert.equal(col(t, done, "phys_complete_pct"), "100", "the fixture is not at 100% — this guard measures nothing");
  assert.equal(col(t, done, "act_end_date"), "", "the fixture records an actual finish, which would say Complete on its own");
  assert.equal(col(t, done, "status_code"), "TK_Complete", "a fully complete activity exported as unfinished");
});

test("⛔⛔ REMAINING duration is written, and it is hours like its twin", () => {
  // ⚠ The mutant: `days === null ? "" : …` → `!== null`, which empties
  // `remain_drtn_hr_cnt` on **every activity** and writes 0 where a duration is
  // absent. It survived while the identical shape one line above — the TARGET
  // duration — was killed by "DURATIONS ARE HOURS, NOT DAYS".
  //
  // ⚠⚠ **One of a pair tested is a pair not tested**, which is the third time
  // this record has earned that sentence today.
  const sheet = demoSheet();
  const t = tables(xerOf(sheet)).TASK;
  const excavate = t.rows.find((r) => col(t, r, "task_name") === "Excavate");
  assert.ok(excavate, "Excavate is not in the file");

  // ⚠ 5d at the default 8-hour day, none of it done: remaining IS the target.
  assert.equal(col(t, excavate, "target_drtn_hr_cnt"), "40");
  assert.equal(col(t, excavate, "remain_drtn_hr_cnt"), "40", "an unstarted activity has no remaining work");
  // ⚠ And it is never blank across the file — an empty remaining duration is
  // what the mutant produces everywhere, and one row could hide it.
  for (const row of t.rows) {
    assert.notEqual(col(t, row, "remain_drtn_hr_cnt"), "", `${col(t, row, "task_name")} has no remaining duration`);
  }
});

test("⛔⛔ THE PROJECT CARRIES A START DATE, and it is the earliest activity's", () => {
  // ⚠ The mutant: `if (min === null || t.start < min)` → `min !== null || …`.
  // On the first activity `min` is null, so the guard is false and `t.start <
  // null` is false too — **`min` is never assigned and the project header goes
  // out with an empty start date.** Nothing read that field.
  const sheet = demoSheet();
  const result = scheduleSheet(sheet);
  const t = tables(xerOf(sheet));
  const project = t.PROJECT.rows[0];
  const start = col(t.PROJECT, project, "plan_start_date");

  assert.notEqual(start, "", "the project has no start date at all");
  // ⚠ Computed from the schedule rather than restated from the exporter, so a
  // header that drifts off the earliest activity fails too.
  const earliestTask = [...result!.tasks.values()].map((x) => x.start).sort()[0];
  assert.ok(earliestTask, "the demo sheet scheduled nothing — this guard measures nothing");
  assert.ok(start.startsWith(earliestTask.slice(0, 10)), `the project starts ${start}, the earliest activity ${earliestTask}`);
});

/**
 * ⚠⚠ **EQUIVALENT MUTANTS, PROVEN AND RECORDED RATHER THAN RETRIED.** Each of
 * these survives the suite and cannot be killed, because it does not change what
 * the exporter writes. They are here so nobody spends a session rediscovering
 * them — the habit `MUTATION_SURVIVORS.md` exists to keep.
 *
 * - **`xer.ts:382`** — `sheet.rows.find((r) => r.id === rowId)` → `!==`. The
 *   result is used ONLY as an existence check, and the two readings agree in
 *   every case: with a valid id both are truthy; with an absent id the original
 *   returns `ROOT_WBS` from the guard and the mutant reaches the same
 *   `ROOT_WBS` at the bottom, because `findIndex` gives `-1` and the loop does
 *   not run. ⚠ **What it does reveal is that `row` is a DEAD VARIABLE** — the
 *   guard cannot change any answer. Left in place deliberately; deleting it is a
 *   separate change to a file nothing has validated against the XER scheduler.
 * - **`xer.ts:386`** — `for (let i = index - 1; …)` → `index - 0`. The loop
 *   starts at the row itself, whose depth is EQUAL to `myDepth` and therefore
 *   fails `< myDepth`, so it is skipped and every later iteration is identical.
 * - **`xer.ts:400`** — `t.start < min` → `<=`. Reassigning `min` to a value
 *   equal to itself is not a change.
 * - **`xer.ts:137`** — `ROOT_WBS + 1` → `+ 2`. WBS ids are opaque handles: the
 *   file references them only through `wbsOf`, so shifting the whole sequence
 *   leaves every parent and every activity pointing where it did.
 *
 * ⛔ **`xer.ts:255`'s `authored !== undefined` → `===` is NOT equivalent and is
 * NOT killed here.** It drops an AUTHORED percent on an unscheduled sheet, which
 * needs a fixture that is unscheduled AND carries a percent. Recorded open in
 * `MUTATION_SURVIVORS.md`.
 */

test("⛔⛔ AN UNSTARTED ACTIVITY IS TK_NotStart — the other end of the same line", () => {
  // ⚠ The mutant: `pct > 0 || aStart` → `pct >= 0`. Since `pct` is never
  // negative, `pct >= 0` is ALWAYS true, so **every activity that is not
  // complete exports as TK_Active** — a programme in which nothing has yet
  // started arrives showing every activity in progress.
  //
  // ⚠⚠ **ONE LINE, TWO BOUNDARIES, AND THE FIRST KILL DID NOT COVER THE
  // SECOND.** The test above pins `pct >= 100`; this pins `pct > 0`. A line with
  // two comparisons needs a fixture on each side of each of them, and the status
  // assertion that stood here matched the SHAPE of all three codes and the value
  // of none.
  // ⚠⚠ **`demoSheet()` CANNOT TEST THIS AND THE FIRST DRAFT USED IT.** Every one
  // of its seven activities is at 0%, so "an unstarted row is TK_NotStart" and
  // "every row is TK_NotStart" are the same sentence there. **A fixture with one
  // value on a three-valued axis is not a fixture** — this needs a row on each
  // side of BOTH comparisons.
  const sheet = createScheduleSheet("Status probe");
  const nameId = sheet.columns[0].id;
  const dur = sheet.columns.find((c) => c.system === "duration")!.id;
  const pctId = sheet.columns.find((c) => c.system === "percentCompleteDuration")!.id;
  let order: string | null = null;
  const add = (name: string, pct: number) => {
    order = orderBetween(order, null);
    return createRow({ [nameId]: name, [dur]: "4d", [pctId]: pct }, null, order);
  };
  const rows = [add("Not begun", 0), add("Underway", 0.5), add("Finished", 1)];

  const t = tables(xerOf({ ...sheet, rows })).TASK;
  const statusOf = (name: string) => {
    const row = t.rows.find((r) => col(t, r, "task_name") === name);
    assert.ok(row, `${name} is not in the file`);
    return col(t, row, "status_code");
  };

  assert.equal(statusOf("Not begun"), "TK_NotStart", "an unstarted activity exported as in progress");
  assert.equal(statusOf("Underway"), "TK_Active");
  assert.equal(statusOf("Finished"), "TK_Complete");
});

test("⚠⚠ an AUTHORED percent survives when there is no schedule to override it", () => {
  // ⚠ The mutant: `authored !== undefined` → `=== undefined` at `xer.ts:255`.
  // It survives everything above because they all export a SCHEDULED sheet,
  // where `task.percentCompleteDuration` wins and the authored branch is never
  // entered. The discriminating fixture is unscheduled AND carries a percent.
  //
  // ⚠ Authored is 0–1 and the XER scheduler wants 0–100 — §4.7's two-scale trap, pinned here
  // from the branch nothing else reaches.
  const sheet = createScheduleSheet("Authored percent probe");
  const nameId = sheet.columns[0].id;
  const dur = sheet.columns.find((c) => c.system === "duration")!.id;
  const pct = sheet.columns.find((c) => c.system === "percentCompleteDuration")!.id;
  const rows = [
    createRow({ [nameId]: "Half done", [dur]: "4d", [pct]: 0.5 }, null, orderBetween(null, null)),
  ];
  const t = tables(toScheduleXer({ sheet: { ...sheet, rows }, result: null, now: NOW })).TASK;

  assert.equal(col(t, t.rows[0], "phys_complete_pct"), "50", "an authored percent was dropped");
});

/**
 * ⛔⛔ **THIS ROW WAS FILED `equivalent` — A SETTLED STATUS — WITH NO ARGUMENT AT
 * ALL, AND IT IS NOT EQUIVALENT.** `let nextWbs = ROOT_WBS + 1` → `+ 2` shifts
 * every WBS id by one: measured 2026-09-08 against the demo sheet, `PROJWBS`
 * emits `wbs_id` 3 instead of 2 and all seven `TASK` rows point at 3. The file
 * stays internally CONSISTENT, which is presumably why it read as harmless —
 * but the exported bytes differ, and `toScheduleXer` returns that string.
 *
 * ▶▶ **A CONSISTENT RENUMBERING IS STILL A DIFFERENT FILE.** The ids are dense
 * and start immediately after the root; a gap is not something this exporter
 * ever writes, and "The XER scheduler would probably still read it" is an argument about a
 * consumer we do not have — this file's own header says so: *"What no test here
 * can tell you: whether the XER scheduler accepts the file."*
 *
 * ⚠ The assertion has to NAME THE ID. Checking only that `TASK.wbs_id` matches
 * the `PROJWBS` row passes under the mutant too, because the shift is applied on
 * both sides — that is exactly what makes it survive a structural check.
 */
test("⚠⚠ WBS ids start immediately after the root, with no gap", () => {
  const t = tables(xerOf());
  const wbs = t.PROJWBS.rows.filter((r) => col(t.PROJWBS, r, "parent_wbs_id") !== "");
  assert.ok(wbs.length > 0, "the control — the demo sheet has a summary, so it must emit a child WBS node");
  assert.equal(
    col(t.PROJWBS, wbs[0], "wbs_id"),
    "2",
    "the first WBS node does not follow the root — the numbering has a gap",
  );
  // And the tasks point AT it, which is the structural half. Both halves are
  // needed: this one alone shifts with the mutant and cannot see it.
  for (const r of t.TASK.rows) {
    assert.equal(col(t.TASK, r, "wbs_id"), "2", `a task was filed under the wrong WBS node`);
  }
});

/* ── the whole file, byte for byte ─────────────────────────────────────────── */

/**
 * ⛔⛔ **NOTHING PINNED THE EMITTED FILE UNTIL 2026-09-09, AND `tools/formatter-audit.mjs` IS WHAT
 * FOUND THAT.** `toScheduleXer` was one of 18 exported string-returning functions asserted only
 * LOOSELY — every existing test here parses the output into tables and asks about a field, so the
 * FIELDS are policed and **the FILE is not**. A loose assertion passes while the bytes around it
 * drift.
 *
 * ▶▶ That is the same shape as `io/fidelity.ts:160`, closed earlier the same day: the structure
 * was asserted and the artefact rendered from it was not. ⚠⚠ **And it matters more here than
 * almost anywhere**, because an XER file is read by a consumer OUTSIDE this repository. `xer.ts:138`
 * — a WBS id shifted by one — was filed `equivalent` for exactly this reason and was WRONG: the
 * file differs and every structural check passes on both sides, because a CONSISTENT renumbering
 * stays internally coherent. **A whole-file assertion is the only thing that sees that class.**
 *
 * ## ⚠ Why a golden is affordable here, and what makes it honest
 *
 * The export is DETERMINISTIC given a fixed `now`, which is injected precisely so it can be
 * tested. Measured 2026-09-09 by the control this repository already learned the hard way — **two
 * pristine runs diffed against each other**, and from two INDEPENDENTLY BUILT sheets rather than
 * one sheet exported twice, so an id minted per construction could not hide. Identical, 1585 bytes.
 * The determinism is asserted below in its own right, because the golden is worthless without it.
 *
 * ⚠ **Tabs are written `\t` rather than as literal tab characters.** XER is tab-delimited and has
 * NO escape mechanism — the file's own header says a stray tab silently shifts every later field
 * into the wrong column. A literal tab in this source is one editor or formatter away from becoming
 * spaces, which would break the golden in a way that looks like a product change.
 *
 * ▶ **When this fails and the change was deliberate, regenerate rather than patch by hand** — read
 * the diff first and satisfy yourself the change is one you meant.
 *
 * ⛔ **What this still does NOT prove: that the XER scheduler accepts the file.** That needs the XER scheduler and there is not
 * one here — see `reconciliation/xer-scoping.md`'s ASK 2. A green golden means *"unchanged"*, never
 * *"correct"*.
 */
const DEMO_XER = [
  "ERMHDR\t19.12\t2026-08-31\tProject\tAmalgative Sequence\t\t\tUSD",
  "%T\tPROJECT",
  "%F\tproj_id\tproj_short_name\tplan_start_date\tlast_recalc_date\tclndr_id",
  "%R\t1\tGround floor — worked example\t2026-01-05 08:00\t2026-01-05 08:00\t1",
  "%T\tCALENDAR",
  "%F\tclndr_id\tclndr_name\tday_hr_cnt\tweek_hr_cnt\tdefault_flag",
  "%R\t1\tSequence default\t8\t40\tY",
  "%T\tPROJWBS",
  "%F\twbs_id\tproj_id\twbs_short_name\twbs_name\tparent_wbs_id\tproj_node_flag\tseq_num",
  "%R\t1\t1\tGround floor — worked example\tGround floor — worked example\t\tY\t0",
  "%R\t2\t1\tSubstructure\tSubstructure\t1\tN\t0",
  "%T\tTASK",
  "%F\ttask_id\tproj_id\twbs_id\tclndr_id\ttask_code\ttask_name\ttask_type\tstatus_code\ttarget_drtn_hr_cnt\tremain_drtn_hr_cnt\tphys_complete_pct\ttarget_start_date\ttarget_end_date\tact_start_date\tact_end_date",
  "%R\t1\t1\t2\t1\tA0001\tExcavate\tTT_Task\tTK_NotStart\t40\t40\t0\t2026-01-05 08:00\t2026-01-09 17:00\t\t",
  "%R\t2\t1\t2\t1\tA0002\tBlinding\tTT_Task\tTK_NotStart\t16\t16\t0\t2026-01-12 08:00\t2026-01-13 17:00\t\t",
  "%R\t3\t1\t2\t1\tA0003\tRebar and formwork\tTT_Task\tTK_NotStart\t48\t48\t0\t2026-01-14 08:00\t2026-01-21 17:00\t\t",
  "%R\t4\t1\t2\t1\tA0004\tPour slab\tTT_Task\tTK_NotStart\t8\t8\t0\t2026-01-22 08:00\t2026-01-22 17:00\t\t",
  "%R\t5\t1\t2\t1\tA0005\tCure\tTT_Task\tTK_NotStart\t56\t56\t0\t2026-01-23 08:00\t2026-01-29 17:00\t\t",
  "%R\t6\t1\t2\t1\tA0006\tStrip formwork\tTT_Task\tTK_NotStart\t16\t16\t0\t2026-01-30 08:00\t2026-02-02 17:00\t\t",
  "%R\t7\t1\t2\t1\tA0007\tSubstructure complete\tTT_Mile\tTK_NotStart\t0\t0\t0\t2026-02-03 08:00\t2026-02-03 17:00\t\t",
  "%T\tTASKPRED",
  "%F\ttask_pred_id\ttask_id\tpred_task_id\tproj_id\tpred_proj_id\tpred_type\tlag_hr_cnt",
  "%R\t1\t2\t1\t1\t1\tPR_FS\t0",
  "%R\t2\t3\t2\t1\t1\tPR_FS\t0",
  "%R\t3\t4\t3\t1\t1\tPR_FS\t0",
  "%R\t4\t5\t4\t1\t1\tPR_FS\t0",
  "%R\t5\t6\t5\t1\t1\tPR_FS\t0",
  "%R\t6\t7\t6\t1\t1\tPR_FS\t0",
  "%E",
  "",
].join("\n");

test("⛔⛔ the exported XER is byte-for-byte what it was — the WHOLE file, not a field of it", () => {
  const sheet = demoSheet();
  assert.equal(
    toScheduleXer({ sheet, result: scheduleSheet(sheet), now: NOW }),
    DEMO_XER,
    "the exported XER changed. Read the diff: if it was deliberate, regenerate this golden; if not, " +
      "this is a silent drift in a file read by a consumer outside this repository.",
  );
});

test("⚠ the export is DETERMINISTIC — the golden above is worthless if it is not", () => {
  // ⚠⚠ Two independently BUILT sheets, not one sheet exported twice: a shared sheet would hide an
  // id minted per construction, which is the only thing that could make this fail.
  const a = (() => { const s = demoSheet(); return toScheduleXer({ sheet: s, result: scheduleSheet(s), now: NOW }); })();
  const b = (() => { const s = demoSheet(); return toScheduleXer({ sheet: s, result: scheduleSheet(s), now: NOW }); })();
  assert.equal(a, b, "two exports of the same programme differ — something time- or identity-varying leaks into the file");

  // ⛔ KNOWN NEGATIVE: a comparison that cannot fail proves nothing. Move `now` and the bytes must move.
  const s = demoSheet();
  const later = toScheduleXer({ sheet: s, result: scheduleSheet(s), now: NOW + 86_400_000 });
  assert.notEqual(a, later, "the export ignored `now` entirely — then the equality above is vacuous");
});
