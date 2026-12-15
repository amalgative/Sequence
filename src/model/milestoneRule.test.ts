/**
 * **A duration of zero is a milestone** — the rule, and the six places that each
 * wrote it out.
 *
 * ⚠⚠ **`model/duration.isMilestone` WAS CALLED BY NOTHING, AND ITS DOCBLOCK SAID
 * SO WHILE GIVING EXACTLY THE WRONG ADVICE.** It called itself *"a second copy
 * that only LOOKS authoritative"* and pointed the next session at
 * `schedule.ts`'s line as *"the rule to change"*. There were **six** encodings,
 * not two: `schedule.ts` twice (the `role` and the milestone finish-snap),
 * `calendar/calendar.ts`, `export/scheduleXml.ts`, `export/xer.ts`, and the function
 * itself. **A session changing what a milestone is would have had to find five
 * of them by reading**, and the docblock would have told them not to bother.
 *
 * ⚠ Surfaced by mutation: flipping `d.days === 0` to `!==` left the whole suite
 * green, because nothing called it. **Wiring up something that has sat uncalled
 * should be expected to surface a latent defect** — this repo's own words, and
 * it did, twice: once in the docblock's advice and once in the wiring itself.
 *
 * ⛔⛔ **THE WIRING'S OWN BUG IS THE SECOND TEST BELOW.** The first draft read
 * `isMilestone(days ?? 0)` in both exporters. `days` is `null` when the duration
 * cell could not be READ, and `null ?? 0` is `0` — **an unreadable duration
 * would have exported as a milestone diamond on a row with work in it.** The
 * original `days === 0` was false for `null`. Caught by reading the diff.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isMilestone, MILESTONE, parseDuration } from "./duration";
import { createRow, createScheduleSheet } from "./factory";
import { findSystemColumn } from "./column";
import type { Sheet } from "./sheet";
import { scheduleSheet } from "../engine/bridge";
import { toScheduleXml } from "../io/export/scheduleXml";
import { toScheduleXer } from "../io/export/xer";

/** ⚠ `fileURLToPath`, never `new URL(…).pathname` — see `ipcSeam.test.ts`. */
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const NOW = Date.parse("2026-08-31T12:00:00Z");
const col = (s: Sheet, k: string) => findSystemColumn(s.columns, k as never)!.id;

test("the rule, both shapes — a parsed Duration and a bare number of days", () => {
  assert.equal(isMilestone(MILESTONE), true);
  assert.equal(isMilestone(0), true);
  assert.equal(isMilestone(parseDuration("0d")), true);
  assert.equal(isMilestone(parseDuration("5d")), false);
  assert.equal(isMilestone(1), false);
  // ⚠ An elapsed zero is still a milestone: `elapsed` says how the span is
  // COUNTED, and a span of nothing is counted the same way either way.
  assert.equal(isMilestone(parseDuration("0ed")), true);
});

test("⛔⛔ an UNREADABLE duration is not a milestone, in either exporter", () => {
  /**
   * ⚠⚠ **The bug the wiring nearly shipped.** A cell the exporter cannot read
   * yields `days === null` and a `report.failed` line; the row still exports,
   * because losing a row over one bad cell is the real data loss. It must not
   * export as a DIAMOND — that is a row with work in it rendered as a point in
   * time, in a file somebody opens in another product.
   */
  const base = createScheduleSheet();
  const row = createRow({ [base.columns[0].id]: "Excavate", [col(base, "duration")]: "not a duration" });
  const sheet: Sheet = { ...base, rows: [row] };
  // ⚠ `result: null` — the unscheduled path, which is the only one that reaches
  // the fallback at all. With a result the engine's `role` answers instead.
  const xml = toScheduleXml({ sheet, result: null, now: NOW });
  assert.match(xml, /<Milestone>0<\/Milestone>/);
  assert.ok(!xml.includes("<Milestone>1</Milestone>"), "an unreadable duration exported as a milestone");

  const xer = toScheduleXer({ sheet, result: null, now: NOW });
  assert.ok(!xer.includes("TT_Mile"), "an unreadable duration exported as an XER milestone");
});

test("⚠ a REAL zero-day row still exports as a milestone — the control", () => {
  // Without this the test above would pass just as happily against an exporter
  // that had stopped detecting milestones altogether.
  const base = createScheduleSheet();
  const row = createRow({ [base.columns[0].id]: "Practical completion", [col(base, "duration")]: "0d" });
  const sheet: Sheet = { ...base, rows: [row] };
  assert.match(toScheduleXml({ sheet, result: null, now: NOW }), /<Milestone>1<\/Milestone>/);
  assert.ok(toScheduleXer({ sheet, result: null, now: NOW }).includes("TT_Mile"));
});

test("⚠ the ENGINE's role runs through the same rule", () => {
  const base = createScheduleSheet();
  const milestone = createRow({ [base.columns[0].id]: "Handover", [col(base, "duration")]: "0d" });
  const task = createRow({ [base.columns[0].id]: "Excavate", [col(base, "duration")]: "5d" });
  const sheet: Sheet = { ...base, rows: [milestone, task] };
  const result = scheduleSheet(sheet);
  assert.ok(result, "the fixture did not schedule");
  assert.equal(result.tasks.get(milestone.id)?.role, "milestone");
  assert.equal(result.tasks.get(task.id)?.role, "task");
  // And a milestone finishes where it starts — `calendar.finishOf`'s half.
  const m = result.tasks.get(milestone.id)!;
  assert.equal(m.start, m.finish, "a milestone spans time");
});

test("⚠⚠ the rule has ONE encoding — no site writes it out again", () => {
  /**
   * ⚠⚠ **The guard that matters, because the defect was DUPLICATION rather than
   * wrongness.** Every one of the six copies was correct; what was missing was
   * anywhere for the rule to live. A seventh would be free to drift, and nothing
   * would notice — which is exactly what a mutation of the function proved.
   *
   * ⚠ **`days === 0` is NOT always this rule**, and the exclusions are the whole
   * reason this is a list rather than a pattern: `render/gantt/resize.ts` and
   * `render/calendar/CalendarView.tsx` both test whether a DRAG moved zero days,
   * which is a different question wearing the same shape. **Split by what the
   * expression MEANS, never by what it looks like.**
   */
  /**
   * ⚠⚠ RENAMED 2026-09-18, from `DRAG_DISTANCE_NOT_A_MILESTONE`. Drag distance was
   * the only other question wearing this shape when the list was written, and the
   * name quietly promised it always would be. **§4.9 item 4 asked a third kind** —
   * "has this row any FLOAT to spend" — and the only places to put it were a list
   * whose name would then be a lie, or a rename. ▶ The list is about MEANING, so
   * it is named for the test it applies rather than for the first answer it had.
   */
  const ZERO_DAYS_ASKING_A_DIFFERENT_QUESTION = [
    // `if (days === 0) return null` — the drag changed no duration.
    join("render", "gantt", "resize.ts"),
    // `if (days === 0) return null` — the calendar drag moved the pointer nowhere. (It was in
    // `CalendarView.tsx` until 0.6.6 moved the calendar's drag planning to `calendarDrag.ts`.)
    join("render", "calendar", "calendarDrag.ts"),
    // ⚠ These two were found BY THIS TEST on its first run, which is the guard
    // working rather than the list being incomplete. `if (days === 0) return
    // { kind: "noop", reason: "It did not move." }` says outright which question
    // it is asking, and the Gantt's was `days === 0 && d.zone === "move"`.
    join("render", "scheduleMove.ts"),
    // ⚠ The Gantt's moved here on 2026-10-03 with the drag preview: `if (days === 0) return null`
    // in `planBarDrag`'s MOVE branch — a drag under half a day column, not a zero-day row.
    join("render", "gantt", "dragPreview.ts"),
    /*
     * ⛔ `consumer.days === 0` is FLOAT, not duration — §4.9 item 4's clause picks
     * its verb from whether the row has any room left. "Spend it and X starts
     * late" is the wrong sentence at zero, where there is nothing to spend and a
     * slip of any size costs, so the panel says "any slip at all and…" instead.
     * ⚠ A milestone is a row of zero DURATION; this is a row of zero SLACK, and
     * the two coincide on plenty of rows without being the same question.
     */
    join("ui", "panels", "WhyPanel.tsx"),
  ];

  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      const full = join(dir, e);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) files.push(full);
    }
  };
  walk(SRC);
  assert.ok(files.length > 100, `only ${files.length} files walked — the scan is not reading the tree`);

  const offenders: string[] = [];
  for (const file of files) {
    const rel = file.slice(SRC.length + 1);
    if (rel === join("model", "duration.ts")) continue;
    if (ZERO_DAYS_ASKING_A_DIFFERENT_QUESTION.includes(rel)) continue;
    // ⚠ Comments excluded FIRST — this repo's own rule, broken by two guards in
    // one hour. Every one of the six sites carries a comment naming the rule.
    const text = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    if (/\b(?:durationDays|days)\s*===\s*0\b/.test(text)) offenders.push(rel.split(sep).join("/"));
  }
  assert.deepEqual(
    offenders,
    [],
    "the milestone rule is written out again here. It lives in model/duration.isMilestone, " +
      "which every site calls. If the expression MEANS something else here — a drag that moved "
      + "nothing, a row with no float — add the file to " +
      "ZERO_DAYS_ASKING_A_DIFFERENT_QUESTION with the reason.",
  );
});
