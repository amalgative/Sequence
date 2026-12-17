/**
 * **Nothing may re-parse the engine's own output.**
 *
 * `schedule.ts` computes day indices, stringifies them into `TaskResult.start`
 * and `ScheduleResult.projectStart`, and for a long time fifteen-plus sites
 * across the engine, the plotter, the store and the render layer called
 * `toDayIndex` straight back on them — a round trip through a string, per task,
 * for a number the scheduler was holding. `TaskResult.startDay`/`finishDay` and
 * `ScheduleResult.projectStartDay`/`projectFinishDay` exist so they need not.
 *
 * ## ⚠⚠ Why this file exists rather than a sentence in a document
 *
 * **The closure was claimed once and was WRONG.** `plan.md` §7.9 said *"THE
 * FAMILY IS CLOSED — do not re-chase it"* while eleven re-parses were still
 * live in `output/plot.ts`, `model/alert.ts`, `render/calendar/layout.ts`,
 * `io/export/ics.ts` and `engine/levelling.ts` — four files the earlier passes
 * had simply never opened.
 *
 * ⚠ **The fault was the instrument.** Converting the sites a grep happened to
 * surface proves nothing about the sites it did not. So this enumerates EVERY
 * conversion of a `.start`/`.finish`/`project*` value and pins it, and the list
 * is checked in BOTH directions — a new one fails, and an entry that goes stale
 * fails too. That is the treatment that emptied `MODEL_REACHES_UP` and
 * `LAYER_CYCLES_ALLOWED`, applied to a claim that had already proved
 * unreliable once.
 *
 * ⚠ **Every entry below is a value that is genuinely STORED or INPUT** — a
 * baseline snapshot, the engine's own input, a sheet setting, or an
 * intermediate type that is not an engine result. **None is a `TaskResult` or a
 * `ScheduleResult`.** If a new entry is a result, it does not belong here; give
 * it the index the engine already has.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// ⚠ `fileURLToPath`, never `.pathname`: this repo's own path contains a SPACE.
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * ⚠⚠ **Comments stripped FIRST**, and this is not theoretical — a doc comment
 * quoting `toDayIndex(` was counted as a call earlier the same day, inflating
 * the figure this repo's own rule warns about. Replaced with blanks rather than
 * removed so line numbers survive.
 */
const strip = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/\/\/[^\n]*/g, "");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const full = join(dir, e);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) out.push(full);
  }
  return out;
}

/** Every `toDayIndex(<something>.start|.finish|project*)`, as `file:argument`. */
function dateConversions(): string[] {
  const found: string[] = [];
  for (const file of sourceFiles(SRC)) {
    const rel = file.slice(SRC.length + 1).split(/[\\/]/).join("/");
    for (const line of strip(readFileSync(file, "utf8")).split("\n")) {
      let i = 0;
      while ((i = line.indexOf("toDayIndex(", i)) !== -1) {
        let depth = 0;
        let arg = "";
        for (let j = i + "toDayIndex".length; j < line.length; j++) {
          const c = line[j];
          if (c === "(") { depth++; if (depth === 1) continue; }
          if (c === ")") { depth--; if (depth === 0) break; }
          if (depth >= 1) arg += c;
        }
        const a = arg.trim();
        if (/\.(start|finish)\b|project(Start|Finish)/.test(a)) found.push(`${rel}: ${a}`);
        i += 11;
      }
    }
  }
  return found.sort();
}

/**
 * ⚠ Pinned as FILE + ARGUMENT, never line numbers: a pinned line breaks on any
 * edit above it and trains the next reader to update the number rather than ask
 * why it moved. Each is annotated with WHY it is not an engine result.
 */
const STORED_OR_INPUT: readonly string[] = [
  // A BASELINE snapshot — stored dates, genuinely strings on disk.
  "engine/earnedValue.ts: baselineRow.finish",
  "engine/earnedValue.ts: baselineRow.start",
  // Chronological baseline trend reads stored baseline finish dates (`BaselineRow.finish`).
  "engine/baselineTrend.ts: blRow.finish",
  "output/plotGantt.ts: bl.finish",
  "output/plotGantt.ts: bl.start",
  "output/plotGantt.ts: bl.start",
  // `before`/`after` row SNAPSHOTS, not results — `windows.ts` compares two
  // stored spans and never sees a TaskResult.
  "engine/windows.ts: a.finish",
  "engine/windows.ts: a.start",
  "engine/windows.ts: b.finish",
  "engine/windows.ts: b.start",
  "engine/windows.ts: s.finish",
  "engine/windows.ts: s.start",
  // A `LookaheadRow` the module built itself — an intermediate type.
  "engine/lookahead.ts: a.start",
  "engine/lookahead.ts: b.start",
  // A recurring task's PATTERN start — authored and stored on the sheet (`Sheet.recurrences`), never a result.
  "model/recurrence.ts: p.start",
  // `datesOf()`'s return, an intermediate — not a result.
  "engine/scenarioDiff.ts: a.finish",
  "engine/scenarioDiff.ts: b.finish",
  /**
   * A BASELINE snapshot, stored on the sheet — not a `TaskResult`.
   *
   * ⚠⚠ **These are NEW to this list and nothing new re-parses.** They were
   * always happening; they used to sit INSIDE `barRect`, which took `DateStr`s
   * and converted a parameter named `start` — invisible to this enumeration,
   * which looks for `toDayIndex(x.start)`. Giving `barRect` indices moved the
   * engine's own values off the conversion path entirely and left the baseline
   * one at the call site, **where this guard can finally see it.**
   */
  "render/gantt/Gantt.tsx: bl.finish",
  "render/gantt/Gantt.tsx: bl.start",
  /** Secondary baseline snapshot overlay (Item 5 dual-baseline comparison), stored dates like `bl`. */
  "render/gantt/Gantt.tsx: bl2.finish",
  "render/gantt/Gantt.tsx: bl2.start",
  /**
   * A BASELINE row — §8.7's baseline curve spreads it over its own stored
   * dates, which are strings on disk and never a `TaskResult`. The current
   * rows in the same file use `startDay`/`finishDay`.
   */
  "engine/cashflow.ts: b.start",
  // The engine's own INPUT (`input.projectStart` / `emptyCycleResult` before scheduling runs).
  "engine/schedule/schedule.ts: projectStart",
  // A sheet SETTING, authored and stored.
  'store/sheetHelpers.ts: sheet.schedule.projectStart ?? "2026-01-01"',
  // §18.4 — the start date a person TYPED into the New schedule chooser; nothing has been scheduled.
  "model/scheduleTemplate.ts: opts.start",
];

test("⚠⚠ nothing re-parses the engine's own dates — and the list may not GROW", () => {
  const found = dateConversions();
  // ⚠ The instrument first: if the walk read nothing this passes saying nothing,
  // which is how a sweep reports a clean tree forever.
  assert.ok(found.length > 10, `only ${found.length} conversions seen — the walk is not reading the tree`);

  const unexpected = found.filter((f) => !STORED_OR_INPUT.includes(f));
  assert.deepEqual(
    unexpected,
    [],
    "a NEW date conversion. If it reads a TaskResult or ScheduleResult, use the index " +
      "the engine already has — `startDay`/`finishDay`, `projectStartDay`/`projectFinishDay`. " +
      "If it is genuinely stored or input, add it to STORED_OR_INPUT with the reason:\n  " +
      unexpected.join("\n  "),
  );
});

test("⚠ …and the list may not go STALE either", () => {
  /**
   * The half that catches the opposite mistake, and the half this repo keeps
   * finding missing: an exemption covering a site that no longer exists is a
   * hole nobody is watching, and it reads as a debt still owed when it has
   * already been paid.
   */
  const found = dateConversions();
  const gone = STORED_OR_INPUT.filter((e) => !found.includes(e));
  assert.deepEqual(gone, [], `these conversions are gone — delete them from STORED_OR_INPUT:\n  ${gone.join("\n  ")}`);
});
