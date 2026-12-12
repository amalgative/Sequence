/**
 * §16.2's schedule-status document — `plan.md` D19.
 *
 * ⚠ **Every test here drives the REAL engine through a real sheet.** `bridge.test.ts` records
 * why: the engine's own tests build a `ScheduleInput` directly and never go through a sheet, so
 * for three releases nothing asked whether the sheet could express the input. A hand-built
 * `TaskResult` here would repeat that exactly — it would model a schedule the engine may never
 * produce, and the document would be tested against a fiction.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleSheet } from "../engine/bridge";
import { createRow, createScheduleSheet } from "./factory";
import { findSystemColumn } from "./column";
import type { Sheet } from "./sheet";
import type { CellValue } from "./index";
import type { ScheduleResult } from "../engine/schedule/types";
import type { ExportedLink } from "./quantityLink";
import {
  SCHEDULE_STATUS_SCHEMA_VERSION,
  readScheduleStatusDocument,
  serializeScheduleStatus,
  statusAt,
  type ScheduleStatusDocument,
} from "./scheduleStatus";
import { buildScheduleStatusDocument } from "./scheduleStatusExport";

const PROJECT = { name: "Riverside", number: "24-118" };

function link(over: Partial<ExportedLink> = {}): ExportedLink {
  return {
    id: "lnk_1",
    name: "Ground floor slab",
    measure: "volume",
    value: 12.4,
    unit: "m³",
    basisText: "net volume",
    elementCount: 3,
    phase: "Substructure",
    ...over,
  };
}

/**
 * A real scheduled sheet with quantity bindings on it.
 *
 * ⚠ Every row carries a duration and a link, because that is what production has by the time
 * anything is exportable: a binding only exists once a Build document has been imported.
 */
function programme(
  rows: { name: string; duration: string; percent?: number; actualStart?: string; actualFinish?: string; link: ExportedLink }[],
  dataDate: string | null = "2026-01-12",
): { sheet: Sheet; document: ScheduleStatusDocument } {
  const base = createScheduleSheet();
  const nameCol = base.columns[0]!.id;
  const col = (system: string) => findSystemColumn(base.columns, system as never)!.id;

  const made = rows.map((r) => {
    const cells: Record<string, CellValue> = {
      [nameCol]: r.name,
      [col("duration")]: r.duration,
    };
    if (r.percent !== undefined) cells[col("percentCompleteDuration")] = r.percent;
    if (r.actualStart) cells[col("actualStart")] = r.actualStart;
    if (r.actualFinish) cells[col("actualFinish")] = r.actualFinish;
    return createRow(cells);
  });

  const sheet: Sheet = {
    ...base,
    rows: made,
    schedule: { ...base.schedule, dataDate },
    quantityBindings: made.map((row, i) => ({
      rowId: row.id,
      columnId: nameCol,
      linkId: rows[i]!.link.id,
      accepted: rows[i]!.link,
    })),
  };

  return { sheet, document: buildScheduleStatusDocument(sheet, scheduled(sheet), PROJECT) };
}

/**
 * ⚠ `scheduleSheet` returns null when the sheet cannot be scheduled at all. A test that
 * silently exported an unscheduled sheet would be asserting over invented dates, so this
 * refuses rather than coercing.
 */
function scheduled(sheet: Sheet): ScheduleResult {
  const result = scheduleSheet(sheet);
  assert.ok(result, "the harness built a sheet the engine will not schedule");
  return result;
}

const phaseEntry = (doc: ScheduleStatusDocument, key: string) =>
  doc.entries.find((e) => e.kind === "phase" && e.key === key);
const linkEntry = (doc: ScheduleStatusDocument, key: string) =>
  doc.entries.find((e) => e.kind === "link" && e.key === key);

// ── statusAt — the whole of the scrub and the colouring ──────────────────────────

test("statusAt reads the ACTUALS before the plan", () => {
  const dates = { start: "2026-01-05", finish: "2026-01-09", actualStart: "2026-01-06", actualFinish: null };
  assert.equal(statusAt(dates, "2026-01-06", "2026-01-20"), "inProgress", "an actual start on the day did not count");
  assert.equal(statusAt(dates, "2026-01-20", "2026-01-20"), "inProgress", "an unfinished row completed itself by plan");
});

test("⚠⚠ an actual start in the FUTURE of the date means notStarted at that date", () => {
  // The lie in the direction nobody notices: the plan said the 5th, the work actually began on
  // the 8th, and a scrub sitting on the 6th must not colour it under way.
  const dates = { start: "2026-01-05", finish: "2026-01-09", actualStart: "2026-01-08", actualFinish: null };
  assert.equal(statusAt(dates, "2026-01-06", "2026-01-20"), "notStarted");
  assert.equal(statusAt(dates, "2026-01-08", "2026-01-20"), "inProgress");
});

test("⚠⚠ the PLAN may not manufacture progress at or before the data date", () => {
  // Found by driving the shipping export: a phase planned to begin ON the data date, with 0% and
  // no actual start, reported itself as under way — the plan treated as evidence that work had
  // begun. Sequence's own engine calls that row notStarted, so the document contradicted the thing
  // that produced its dates.
  const dates = { start: "2026-01-14", finish: "2026-01-27", actualStart: null, actualFinish: null };
  assert.equal(statusAt(dates, "2026-01-14", "2026-01-14"), "notStarted", "the plan invented progress");
  assert.equal(statusAt(dates, "2026-01-20", "2026-01-27"), "notStarted", "nothing is reported, so nothing began");
});

test("⚠⚠ past the data date the plan PROJECTS — which is what a scrub slides into", () => {
  // The other half of the same rule. Behind the data date the schedule reports what happened;
  // ahead of it there is nothing but the plan, and projecting from it is the whole point.
  const dates = { start: "2026-01-05", finish: "2026-01-09", actualStart: null, actualFinish: null };
  assert.equal(statusAt(dates, "2026-01-04", "2026-01-01"), "notStarted");
  assert.equal(statusAt(dates, "2026-01-05", "2026-01-01"), "inProgress", "the projection did not start");
  assert.equal(statusAt(dates, "2026-01-09", "2026-01-01"), "complete", "a one-day band coloured a finished task as running");
});

test("an actual finish completes it from that date on", () => {
  const dates = { start: "2026-01-05", finish: "2026-01-09", actualStart: "2026-01-05", actualFinish: "2026-01-07" };
  assert.equal(statusAt(dates, "2026-01-06", "2026-01-20"), "inProgress");
  assert.equal(statusAt(dates, "2026-01-07", "2026-01-20"), "complete", "it finished early and the document did not say so");
});

// ── the carried status is not a second opinion ───────────────────────────────────

test("⚠⚠ the carried `status` IS statusAt at the data date — true by construction", () => {
  // The condition on carrying it at all (plan.md §10.4). A status that could disagree with the
  // dates beside it is the drift a redundant field exists to cause.
  const { document } = programme([
    { name: "Excavate", duration: "5d", actualStart: "2026-01-05", link: link() },
    { name: "Blind", duration: "2d", link: link({ id: "lnk_2", phase: "Substructure" }) },
    { name: "Frame", duration: "8d", link: link({ id: "lnk_3", phase: "Superstructure" }) },
  ]);
  assert.ok(document.entries.length > 0, "the control — there is something to check");
  assert.ok(document.dataDate, "the control — this sheet HAS a data date, which is the case being pinned");
  for (const entry of document.entries) {
    assert.equal(
      entry.status,
      statusAt(entry, document.dataDate, document.dataDate),
      `${entry.kind} ${entry.key} carries a status its own dates do not produce`,
    );
  }
});

test("⚠⚠ with NO data date, unprogressed work is notStarted — NOT under way", () => {
  // ⚠ This test previously asserted `statusAt(entry, entry.start)` and was PINNING A BUG: at the
  // planned start `statusAt` answers `inProgress` (neither before the start nor past the finish),
  // so every entry on a sheet with no data date reported itself as under way — including work
  // planned years out. The by-construction check passed throughout, because the document agreed
  // with itself about a claim that was false.
  const { document } = programme([{ name: "Excavate", duration: "5d", link: link() }], null);
  assert.equal(document.dataDate, null);
  const entry = phaseEntry(document, "Substructure")!;
  assert.equal(entry.status, "notStarted", "a sheet with no recorded progress claimed work had begun");
  assert.notEqual(entry.status, "inProgress", "the old, wrong rule is back");
});

test("⚠ with no data date, an entry carrying ACTUALS still reports them", () => {
  // §4.7 lets a sheet record actuals without a data date, so a flat `notStarted` would contradict
  // the actual finish sitting in the same entry.
  const { document } = programme(
    [
      { name: "Excavate", duration: "5d", actualStart: "2026-01-05", actualFinish: "2026-01-09", link: link({ id: "lnk_1" }) },
      { name: "Blind", duration: "2d", actualStart: "2026-01-06", link: link({ id: "lnk_2", phase: "Fitout" }) },
    ],
    null,
  );
  assert.equal(linkEntry(document, "lnk_1")!.status, "complete");
  assert.equal(linkEntry(document, "lnk_2")!.status, "inProgress");
});

// ── phase aggregation ────────────────────────────────────────────────────────────

test("a phase spans its EARLIEST start and its LATEST finish", () => {
  const { document } = programme([
    { name: "Excavate", duration: "5d", link: link({ id: "lnk_1" }) },
    { name: "Blind", duration: "20d", link: link({ id: "lnk_2" }) },
  ]);
  const phase = phaseEntry(document, "Substructure")!;
  const links = [linkEntry(document, "lnk_1")!, linkEntry(document, "lnk_2")!];
  assert.equal(phase.start, links.map((l) => l.start).sort()[0], "the phase did not start with its first work");
  assert.equal(phase.finish, links.map((l) => l.finish).sort().at(-1), "the phase did not end with its last work");
});

test("⚠⚠ a phase finishes only when EVERY row in it has — one finished task is not a phase", () => {
  const { document } = programme([
    { name: "Excavate", duration: "5d", actualStart: "2026-01-05", actualFinish: "2026-01-09", link: link({ id: "lnk_1" }) },
    { name: "Blind", duration: "2d", actualStart: "2026-01-12", link: link({ id: "lnk_2" }) },
  ]);
  const phase = phaseEntry(document, "Substructure")!;
  assert.equal(phase.actualFinish, null, "a live phase reported itself finished");
  assert.equal(phase.actualStart, "2026-01-05", "a phase did not start when its first work did");
  assert.notEqual(phase.status, "complete");
});

test("a phase whose every row finished carries the LATEST actual finish", () => {
  const { document } = programme([
    { name: "Excavate", duration: "5d", actualStart: "2026-01-05", actualFinish: "2026-01-09", link: link({ id: "lnk_1" }) },
    { name: "Blind", duration: "2d", actualStart: "2026-01-06", actualFinish: "2026-01-13", link: link({ id: "lnk_2" }) },
  ]);
  const phase = phaseEntry(document, "Substructure")!;
  assert.equal(phase.actualFinish, "2026-01-13");
  assert.equal(statusAt(phase, "2026-01-13", "2026-01-13"), "complete");
});

test("⚠⚠ a phase's percent is DURATION-WEIGHTED — §4.8's 60%-on-a-20%-built-job", () => {
  // Ten days done and one day not started. An unweighted average says 50%; the honest answer is
  // 10/11 of the work. §4.8 names the unweighted version as the most common way a schedule lies.
  const { document } = programme([
    { name: "Long", duration: "10d", percent: 100, actualStart: "2026-01-05", actualFinish: "2026-01-09", link: link({ id: "lnk_1" }) },
    { name: "Short", duration: "1d", percent: 0, link: link({ id: "lnk_2" }) },
  ]);
  const phase = phaseEntry(document, "Substructure")!;
  assert.ok(
    Math.abs(phase.percentComplete - (100 * 10) / 11) < 0.01,
    `expected a duration weighting (~90.9), got ${phase.percentComplete}`,
  );
  assert.notEqual(Math.round(phase.percentComplete), 50, "the phase reported an unweighted average");
});

test("⚠⚠ a MILESTONE weighs a day — a phase of finished milestones is 100%, not 0%", () => {
  // A zero-duration row is a milestone (`duration.ts`'s `isMilestone`), and `weightOf`'s
  // `parsed.days > 0 ? parsed.days : 1` floors its weight at one rather than taking the zero.
  //
  // ⚠⚠ **Take the zero and a phase of nothing but milestones divides by a total weight of 0**,
  // so `weight > 0` fails and the phase reports 0 — two signed-off milestones reporting NOT
  // STARTED. Measured 2026-09-09: with the floor the phase reads 100, without it 0, and the
  // whole suite is green either way. That is §4.8's "60% on a job that is 20% built" with the
  // sign reversed, in the document Build colours from.
  //
  // ⚠ The floor is also why `entryFrom`'s `weight > 0` guard can never take its false arm —
  // every weight is >= the floor. That row is filed `equivalent` ON THIS PREMISE, so this test
  // is what polices it: take the floor away and this test fails first.
  const { document } = programme([
    { name: "Slab signed off", duration: "0d", percent: 100, actualStart: "2026-01-05", actualFinish: "2026-01-05", link: link({ id: "lnk_1" }) },
    { name: "Deck signed off", duration: "0d", percent: 100, actualStart: "2026-01-06", actualFinish: "2026-01-06", link: link({ id: "lnk_2" }) },
  ]);
  const phase = phaseEntry(document, "Substructure")!;
  assert.equal(phase.percentComplete, 100, "a phase of finished milestones did not report complete");

  // ⚠ And the milestone must carry its weight ALONGSIDE a real task, not merely on its own —
  // a zero weight is invisible in the total but still drops the row out of the average.
  // One finished milestone and one untouched 1-day task is 50%, not the 0% a zero weight gives.
  const { document: mixed } = programme([
    { name: "Slab signed off", duration: "0d", percent: 100, actualStart: "2026-01-05", actualFinish: "2026-01-05", link: link({ id: "lnk_1" }) },
    { name: "Blockwork", duration: "1d", percent: 0, link: link({ id: "lnk_2" }) },
  ]);
  const phase2 = phaseEntry(mixed, "Substructure")!;
  assert.equal(phase2.percentComplete, 50, "a milestone was dropped out of its phase's weighting");
});

// ── the null phase, and the two keys ─────────────────────────────────────────────

test("⚠⚠ a link Build could not agree a phase for gets a LINK entry and no phase entry", () => {
  // `ExportedLink.phase` is null when the elements disagreed. Sequence must not pick one — but the
  // work must not vanish from the document either.
  const { document } = programme([
    { name: "Sundry", duration: "3d", link: link({ id: "lnk_odd", phase: null }) },
    { name: "Excavate", duration: "5d", link: link({ id: "lnk_1", phase: "Substructure" }) },
  ]);
  assert.ok(linkEntry(document, "lnk_odd"), "a null-phase row was dropped from the document entirely");
  assert.equal(
    document.entries.filter((e) => e.kind === "phase").length,
    1,
    "a phase was invented for elements Build refused to place",
  );
});

test("⚠ the ACCEPTED link is what colours, never `incoming`", () => {
  // `incoming` is what Build now says and nobody has taken on. Colouring from it would let a
  // model change move the schedule's story about itself.
  const base = programme([{ name: "Excavate", duration: "5d", link: link({ phase: "Substructure" }) }]);
  const moved: Sheet = {
    ...base.sheet,
    quantityBindings: base.sheet.quantityBindings.map((b) => ({
      ...b,
      incoming: link({ phase: "Superstructure" }),
    })),
  };
  const document = buildScheduleStatusDocument(moved, scheduled(moved), PROJECT);
  assert.ok(phaseEntry(document, "Substructure"), "the accepted phase was lost");
  assert.equal(phaseEntry(document, "Superstructure"), undefined, "an unaccepted phase change coloured the model");
});

// ── the document itself ──────────────────────────────────────────────────────────

test("⚠ the document is DETERMINISTIC — two exports of one schedule are byte-identical", () => {
  const rows = [
    { name: "Frame", duration: "8d", link: link({ id: "lnk_z", phase: "Superstructure" }) },
    { name: "Excavate", duration: "5d", link: link({ id: "lnk_a", phase: "Substructure" }) },
  ];
  const first = serializeScheduleStatus(programme(rows).document);
  const second = serializeScheduleStatus(programme(rows).document);
  assert.equal(first, second, "two exports differed — a diff over them means nothing");
  assert.equal(first.includes("Substructure"), true);
});

test("a document round-trips, and a mismatched version is READ with a warning", () => {
  const { document } = programme([{ name: "Excavate", duration: "5d", link: link() }]);
  const read = readScheduleStatusDocument(serializeScheduleStatus(document));
  assert.ok("document" in read, "a document this build wrote would not read back");
  assert.equal(read.warning, null);

  const newer = readScheduleStatusDocument(
    serializeScheduleStatus({ ...document, schemaVersion: SCHEDULE_STATUS_SCHEMA_VERSION + 1 }),
  );
  assert.ok("document" in newer, "a newer document was refused rather than read");
  assert.ok(newer.warning?.includes("schema"), "a version mismatch was read silently");
});

test("⚠ a document that does not parse is REFUSED, never half-read", () => {
  assert.ok("refused" in readScheduleStatusDocument("{not json"));
  // ⚠ `.strict()`: an unknown key refuses the whole document rather than degrading.
  assert.ok("refused" in readScheduleStatusDocument(JSON.stringify({ schemaVersion: 1, entries: [] })));
});
