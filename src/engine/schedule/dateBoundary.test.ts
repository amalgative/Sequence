/**
 * **The pass converts dates in ONE place, and this is what keeps it there.**
 *
 * `schedule.ts` runs on a `TimePoint` — a `DayIndex` today, an absolute minute
 * once §4.2's hour precision drives the arithmetic (`plan.md` §7.9 item 4). The
 * body never needs to know which: comparisons, `Math.min`/`Math.max` and
 * assignment hold on any axis that increases with time. **Only the DATE
 * boundary differs per axis**, so `TimeAxis` owns it.
 *
 * ## ⚠⚠ Why a guard rather than a type
 *
 * A `TimePoint` is a bare `number`, so a stray `fromDayIndex(w.es)` on a minute
 * axis would compile and emit a date roughly 1,440× too far from the epoch —
 * **silently**. `model/dates.ts` solves the same problem with a STRUCT, and
 * deliberately: an `Instant` cannot be passed where a `DayIndex` is expected
 * across the 27 files that take one. That reasoning does not transfer here —
 * within a single `schedule()` call the axis is uniform, and a struct would cost
 * every comparison and both `Math.min`/`Math.max` rollups for a hazard confined
 * to one file. **A funnel plus a guard is the trade, and the guard is the half
 * that makes it honest.**
 *
 * ⚠ Checked in BOTH directions: a new raw conversion fails, and an entry here
 * that no longer exists fails too. A stale exemption is a hole nobody watches —
 * this repo has emptied two exception lists by adding exactly that half.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The raw conversions `schedule.ts` may still perform, and why each is not a
 * point on the pass's axis.
 */
const ALLOWED = [
  // The empty-programme early return, before any axis exists. Both fields are
  // DAYS by definition and the input is a date, so the conversion is direct.
  "toDayIndex(input.projectStart)",
  "toDayIndex(input.projectStart)",
  // `windowFor` sizes the CALENDAR, which is indexed in whole days whatever the
  // pass is counting in. These are not moments in the schedule.
  "toDayIndex(d)",
  "toDayIndex(e.date)",
];

/** Remove `const <name> ... = { ... }` entirely, matching braces. */
function cutObjectLiteral(src: string, name: string): string {
  const at = src.indexOf(`const ${name}`);
  if (at === -1) return src;
  const open = src.indexOf("{", at);
  if (open === -1) return src;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(0, at) + src.slice(i + 1);
  }
  return src;
}

test("⚠⚠ only `TimeAxis` turns a date into a point of the pass, or back", () => {
  const src = readFileSync(
    // ⚠ `fileURLToPath`, never `.pathname`: this repo's own path contains a SPACE.
    fileURLToPath(new URL("./schedule.ts", import.meta.url)),
    "utf8",
  )
    // ⚠⚠ Comments stripped FIRST. The doc comments in that file NAME both
    // functions while explaining the rule, and this repo has twice shipped a
    // guard that matched its own explanatory prose.
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");

  /**
   * ⚠⚠ **The axis DEFINITIONS are cut out first, and this is the guard being
   * pointed at its own subject.** `TimeAxis` implementations are *where* a date
   * becomes a point; finding conversions inside them is finding the thing that
   * is supposed to be there. Scanning them caught `MINUTE_AXIS`'s own `toDate`
   * the moment it was written.
   *
   * ⚠ And listing them in ALLOWED instead would have been WORSE than useless:
   * two of the axis's conversions read `toDayIndex(d)`, which `windowFor`
   * already contributes, so they were absorbed by an existing entry and matched
   * SILENTLY. Only the count check saw them. **Keying a guard on argument text
   * means two different sites with the same argument are one site to it.**
   */
  const body = ["DAY_AXIS", "MINUTE_AXIS"].reduce(cutObjectLiteral, src);

  const found = [...body.matchAll(/\b(?:to|from)DayIndex\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)].map(
    (m) => `${m[0].slice(0, m[0].indexOf("("))}(${m[1]!.trim()})`,
  );

  /**
   * ⚠⚠ **The instrument first.** A matcher that found nothing would report a
   * perfectly funnelled file forever, which is the shape this repo keeps
   * catching: a sweep that cannot see its own known positive.
   */
  assert.ok(
    src.includes("fromDate: toDayIndex"),
    "the axis definition is gone — this test is reading the wrong file",
  );
  assert.ok(
    // ⚠ A marker that lives ONLY inside the axis bodies. `MINUTES_PER_DAY` was
    // the obvious choice and is wrong: it is also in the import line, so the
    // assertion held whether the cut worked or not — a control that could not fail.
    src.includes("snapForwardInstant") && !body.includes("snapForwardInstant"),
    "the axis bodies were not cut out — the scan is reading the wrong region",
  );
  assert.ok(found.length > 0, "the matcher found no conversions at all — it is broken");

  const unexpected = found.filter((f) => !ALLOWED.includes(f));
  assert.deepEqual(
    unexpected,
    [],
    "a raw date conversion in the pass. Points of the schedule go through " +
      "`axis.fromDate`/`axis.toDate`, and a DAY field through `axis.dayOf`. " +
      "If this really is not a moment on the axis, add it to ALLOWED with the reason:\n  " +
      unexpected.join("\n  "),
  );

  // ⚠ The shrinking half: an entry covering a site that no longer exists.
  const gone = ALLOWED.filter((a) => !found.includes(a));
  assert.deepEqual(gone, [], `these conversions are gone — delete them from ALLOWED:\n  ${gone.join("\n  ")}`);
  assert.equal(found.length, ALLOWED.length, "the counts disagree — a conversion is duplicated or missing");
});
