/**
 * The XER export, tested against the IMPORTER rather than against a fixture of
 * its own output.
 *
 * ## ⛔⛔ THE TRAP `scheduleXmlRoundTrip` NAMES, AND XER HAS IT WORSE
 *
 * That file states the reason in one sentence: *"a duration written in days and
 * read back as days is self-consistent and catastrophic the moment a desktop
 * scheduler opens it."* XER carries the same hazard in two places at once — durations in
 * `target_drtn_hr_cnt` and lags in `lag_hr_cnt`, both HOURS, both divided by a
 * number that comes from a third place entirely (`day_hr_cnt` on the calendar).
 *
 * ⚠⚠ **Both halves exist and nothing has ever checked them against each other.**
 * The exporter WRITES `day_hr_cnt`; the importer READS it. Each was written
 * separately, months apart, and the scoping note spent a page asserting that the
 * field the exporter was already writing did not exist.
 *
 * ## ⚠ WHAT A ROUND TRIP DOES AND DOES NOT PROVE
 *
 * It pins the two halves **against each other**. It cannot pin either against
 * The XER scheduler — for that, `import/xer.ts` records what two real exports settled and what
 * they did not. Both are needed and neither is enough: a round trip passes
 * perfectly with both halves wrong in the same direction, which is exactly how a
 * self-consistent, unopenable file gets shipped.
 *
 * ▶ So the conversions are ALSO checked directly below, against the format's own
 * arithmetic rather than against our own output.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { toScheduleXer } from "./xer";
import { importXer } from "../import/xer";
import { parseXer, rowsOf } from "../import/xerTokens";
import { ReportBuilder } from "../fidelity";
import { createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { encodeLink, readLinks } from "../../model/predecessorCell";
import { scheduleSheet } from "../../engine/bridge";
import type { Row, ScheduleSystemColumn, Sheet } from "../../model";

/**
 * A small programme with the things that encode awkwardly: a summary with
 * children, a milestone, all four relationship types, and a non-zero lag.
 */
function fixture(): Sheet {
  const base = createScheduleSheet("Round trip");
  const sysId = (s: ScheduleSystemColumn) => base.columns.find((c) => c.system === s)?.id ?? "";
  const nameId = base.columns[0].id;
  const dur = sysId("duration");
  const pred = sysId("predecessors");

  let order: string | null = null;
  const add = (cells: Record<string, unknown>, parentId: string | null = null): Row => {
    order = orderBetween(order, null);
    const r = createRow(cells, null, order);
    r.parentId = parentId as Row["parentId"];
    return r;
  };

  const phase = add({ [nameId]: "Substructure" });
  const a = add({ [nameId]: "Excavate", [dur]: "5d" }, String(phase.id));
  const b = add({ [nameId]: "Blinding", [dur]: "2d" }, String(phase.id));
  const c = add({ [nameId]: "Pour slab", [dur]: "3d" }, String(phase.id));
  const done = add({ [nameId]: "Substructure complete", [dur]: "0d" }, String(phase.id));

  b.cells[pred] = [encodeLink({ from: String(a.id), type: "FS", lagDays: 2 })];
  c.cells[pred] = [
    encodeLink({ from: String(b.id), type: "SS", lagDays: 0 }),
    encodeLink({ from: String(a.id), type: "FF", lagDays: -1 }),
  ];
  done.cells[pred] = [encodeLink({ from: String(c.id), type: "SF", lagDays: 0 })];

  return { ...base, rows: [phase, a, b, c, done] };
}

/** Export the fixture, then read it back. */
function roundTrip(hoursPerDay = 8) {
  const sheet = fixture();
  const result = scheduleSheet(sheet);
  const xer = toScheduleXer({ sheet, result, now: 1_800_000_000_000, hoursPerDay, report: new ReportBuilder("x") });
  return { before: sheet, xer, after: importXer(xer) };
}

const nameOf = (s: Sheet, r: Row) => String(r.cells[s.columns[0].id] ?? "");
const durOf = (s: Sheet, r: Row) => r.cells[s.columns.find((c) => c.system === "duration")!.id];
const find = (s: Sheet, n: string) => s.rows.find((r) => nameOf(s, r) === n)!;

test("⛔⛔ A DURATION SURVIVES THE ROUND TRIP — days out, hours in the file, days back", () => {
  const { xer, after } = roundTrip();

  // ⚠ The FILE is inspected, not only the result: this is where a both-halves-wrong
  // round trip is caught. 5 days at 8h/day must be 40 HOURS on the wire.
  const doc = parseXer(xer);
  const excavate = rowsOf(doc, "TASK").find((t) => t.task_name === "Excavate")!;
  assert.equal(excavate.target_drtn_hr_cnt, "40", "⛔ five days is forty hours in the file, not five");

  assert.equal(durOf(after.sheet, find(after.sheet, "Excavate")), "5d", "and five days again on the way back");
  assert.equal(durOf(after.sheet, find(after.sheet, "Blinding")), "2d");
  assert.equal(durOf(after.sheet, find(after.sheet, "Pour slab")), "3d");
});

test("⛔⛔ AND AT A DAY THAT IS NOT EIGHT HOURS — the number both halves must agree on", () => {
  /*
   * ⚠⚠ THE DISCRIMINATOR FOR THE WHOLE FILE. At 8 hours a great many wrong
   * arithmetics coincide, and every calendar in both real XER files says 8, so
   * nothing measured so far can tell a correct conversion from a lucky one.
   * A six-hour day separates them: 5 days is 30 hours, not 40.
   */
  const { xer, after } = roundTrip(6);
  const doc = parseXer(xer);
  assert.equal(
    rowsOf(doc, "CALENDAR")[0].day_hr_cnt,
    "6",
    "the exporter states the day length it used",
  );
  assert.equal(
    rowsOf(doc, "TASK").find((t) => t.task_name === "Excavate")!.target_drtn_hr_cnt,
    "30",
    "⛔ five days at six hours is thirty",
  );
  assert.equal(
    durOf(after.sheet, find(after.sheet, "Excavate")),
    "5d",
    "⛔ and the importer reads the calendar rather than assuming eight",
  );
});

test("⛔⛔ EVERY RELATIONSHIP TYPE AND ITS LAG COMES BACK", () => {
  /*
   * All four, because a schedule that keeps only FS is not the schedule — and
   * the two maps are deliberately NOT shared between the halves, so nothing but
   * this test makes them agree.
   */
  const { before, after } = roundTrip();
  const predId = after.sheet.columns.find((c) => c.system === "predecessors")!.id;
  const idOf = (s: Sheet, n: string) => String(find(s, n).id);

  const linksOf = (n: string) =>
    readLinks(find(after.sheet, n).cells[predId])
      .map((l) => ({
        from: after.sheet.rows.find((r) => String(r.id) === l.from)
          ? nameOf(after.sheet, after.sheet.rows.find((r) => String(r.id) === l.from)!)
          : l.from,
        type: l.type,
        lagDays: l.lagDays,
      }))
      .sort((x, y) => x.type.localeCompare(y.type));

  assert.deepEqual(linksOf("Blinding"), [{ from: "Excavate", type: "FS", lagDays: 2 }], "FS with a two-day lag");
  assert.deepEqual(linksOf("Pour slab"), [
    { from: "Excavate", type: "FF", lagDays: -1 },
    { from: "Blinding", type: "SS", lagDays: 0 },
  ], "FF with a LEAD, and SS");
  assert.deepEqual(linksOf("Substructure complete"), [{ from: "Pour slab", type: "SF", lagDays: 0 }], "SF");

  // ⚠ The ids differ across the trip — rows are re-created on import — so the
  // comparison is by NAME. Asserting ids would fail for a reason that is correct.
  assert.notEqual(idOf(before, "Excavate"), idOf(after.sheet, "Excavate"));
});

test("⛔⛔ A LAG IS HOURS ON THE WIRE, and a lead stays negative", () => {
  // ⚠ Checked in the FILE, because a lag written in days and read in days round
  // trips perfectly and is eight times wrong the moment the XER scheduler opens it.
  const { xer } = roundTrip();
  const doc = parseXer(xer);
  const lags = rowsOf(doc, "TASKPRED").map((p) => p.lag_hr_cnt).sort();
  assert.ok(lags.includes("16"), "⛔ a two-day lag is 16 hours at an 8-hour day");
  assert.ok(lags.includes("-8"), "⛔ and a one-day LEAD is minus eight, not minus one");
});

test("⛔⛔ THE HIERARCHY SURVIVES — a summary is a WBS node, not an activity", () => {
  /*
   * XER models containment with WBS. The exporter turns a summary into a PROJWBS
   * row and the importer turns it back into a parent row; if either half changed
   * its mind, the programme would come back flat with a heading duplicated as
   * work, or with its activities orphaned.
   */
  const { xer, after } = roundTrip();
  const doc = parseXer(xer);
  assert.ok(
    rowsOf(doc, "PROJWBS").some((w) => w.wbs_name === "Substructure"),
    "the summary went out as a WBS node",
  );
  assert.ok(
    !rowsOf(doc, "TASK").some((t) => t.task_name === "Substructure"),
    "⛔ and NOT also as an activity",
  );

  const byId = new Map(after.sheet.rows.map((r) => [String(r.id), r]));
  const parentName = (n: string) => {
    const p = find(after.sheet, n).parentId;
    return p ? nameOf(after.sheet, byId.get(String(p))!) : null;
  };
  for (const child of ["Excavate", "Blinding", "Pour slab", "Substructure complete"]) {
    assert.equal(parentName(child), "Substructure", `${child} came back under its phase`);
  }
});

test("⛔ A MILESTONE IS STILL A MILESTONE", () => {
  // Zero duration out, `TT_Mile` on the wire, zero back. A milestone that returns
  // as a one-day activity moves every date after it.
  const { xer, after } = roundTrip();
  const doc = parseXer(xer);
  const done = rowsOf(doc, "TASK").find((t) => t.task_name === "Substructure complete")!;
  assert.match(done.task_type, /TT_(Fin)?Mile/, "it goes out as a milestone type");
  assert.equal(durOf(after.sheet, find(after.sheet, "Substructure complete")), "0d");
});
