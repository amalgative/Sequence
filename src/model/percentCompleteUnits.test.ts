/**
 * §4.7's **% Complete (Units)** — pinned so that whenever what reads it changes,
 * the tooltip is forced to stop lying.
 *
 * ⚠⚠ **THIS SAID "a column nothing reads" AND THAT EXPIRED ON 2026-09-01**,
 * when §18.2.1's Scheduling ▸ Progress made it choosable as the headline
 * percentage. The guard did its job and named the sentence; this header is the
 * second sentence the same commit had to fix, and it is here as the record that
 * a guard's own docblock rots the way the thing it guards does.
 *
 * ⚠⚠ **The tooltip said "Drives cost actuals, not dates" and no consumer
 * existed.** `percentCompleteUnits` appeared only in `column.ts`'s system list
 * and its own `factory.ts` definition. Its sibling one line up is the contrast:
 * `% Physical` claims to be "the basis for earned value" and genuinely is,
 * consumed at `earnedValue.ts:297`. Both tooltips read identically confident and
 * only one was true.
 *
 * ⚠ **This is a guard on a FACT, not on wording.** Asserting the sentence says
 * the right thing would be a test of a string against itself. Asserting that the
 * column still has no consumer is the thing that decays: wire it up, this test
 * goes red, and its message tells you the hover note now understates the product.
 * That is the file's own rule — *when a commit makes a sentence false, fix the
 * sentence in that commit* — enforced mechanically rather than remembered.
 *
 * ⚠ Deliberately NOT a claim that the column should be deleted. spec.md §4.7 has
 * it feeding §8.4's resource and cost actuals, and §9's timesheets are what write
 * it (spec.md §9: "Automatic — writes % Complete (Units) directly"). ROADMAP 6.10
 * is honestly ⬜. The column is where that number will live.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** ⚠ `fileURLToPath`, never `new URL(…).pathname` — see `ipcSeam.test.ts`. */
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      sourceFiles(full, out);
      continue;
    }
    if (!/\.tsx?$/.test(entry) || /\.test\.tsx?$/.test(entry)) continue;
    out.push(full);
  }
  return out;
}

/**
 * ⚠⚠ **IT WENT RED ON 2026-09-01, EXACTLY AS DESIGNED, AND THE TOOLTIP WAS
 * FIXED IN THE SAME COMMIT.** §18.2.1's Scheduling ▸ Progress built §4.7's
 * headline choice, and `model/headlinePercent.ts` reads this column when a
 * project picks it. The description now says so.
 *
 * ⚠ **The assertion did not become `>= 1`.** A floor is a tally beside a list —
 * it would go on passing while a second consumer appeared and the sentence went
 * stale again. It names the ONE consumer, so the next wiring (§8.4's cost
 * actuals, which still read nothing) fails this test and points at the same
 * sentence.
 */
test("§4.7's % Units is read by ONE thing, and the tooltip says so", () => {
  const NAME = "percentCompleteUnits";
  /**
   * The two files that may name it: the system-column vocabulary and the factory
   * that creates the column. Neither is a CONSUMER — they declare that it exists,
   * not that anything does something with the value.
   */
  const DECLARERS = ["column.ts", "factory.ts"];
  /** §18.2.1's headline choice plus §9.4 approved-hours import feed/diff. */
  const CONSUMERS = [
    join("conductor", "actions", "interopActions.ts"),
    join("engine", "interopBridge.ts"),
    join("model", "headlinePercent.ts"),
  ];
  /**
   * Files that name the column only to EMPTY it, and never read its value — so the tooltip's account
   * of what reads it is unchanged by them. ⚠ Each is a claim to check, like `DECLARERS`.
   * - §18.4's Save as template drops every progress cell (`PROGRESS_SYSTEM_COLUMNS`).
   */
  const CLEARERS = ["scheduleTemplate.ts"];

  const consumers = sourceFiles(SRC)
    .filter((f) => readFileSync(f, "utf8").includes(NAME))
    .filter((f) => !DECLARERS.some((d) => f.endsWith(join("model", d))))
    .filter((f) => !CLEARERS.some((d) => f.endsWith(join("model", d))))
    .map((f) => f.slice(SRC.length + 1))
    .sort();

  assert.deepEqual(
    consumers,
    CONSUMERS,
    `The set of things reading ${NAME} has changed. Its column description in ` +
      `model/factory.ts describes what reads it, and that sentence is now ` +
      `wrong in a tooltip a user hovers. Update it in the same commit.`,
  );
});

test("⚠ the control: % Physical IS consumed, so the sweep above is not vacuous", () => {
  // Without this, the test above would pass just as happily if `sourceFiles`
  // silently returned nothing — which is exactly how a guard that cannot fail
  // gets written. §8.5's earned value reads Physical, and that must be findable
  // by the same scan.
  const consumers = sourceFiles(SRC)
    .filter((f) => readFileSync(f, "utf8").includes("percentCompletePhysical"))
    .filter((f) => !f.endsWith(join("model", "column.ts")) && !f.endsWith(join("model", "factory.ts")));

  assert.ok(
    consumers.some((f) => f.endsWith(join("engine", "earnedValue.ts"))),
    "the scan could not find a known consumer, so it proves nothing about % Units",
  );
});
