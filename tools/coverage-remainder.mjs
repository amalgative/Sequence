#!/usr/bin/env node
/**
 * HOW MUCH GROUND THE MUTATION RECORD HAS NEVER TOUCHED — and the bias this replaces.
 *
 * ## ⛔⛔ THE FIGURE THIS RECORD HAS BEEN QUOTING WAS WRONG
 *
 * Every session computed the remainder with a throwaway script as *"files carrying no rows"*.
 * **A killed mutant leaves no row**, so a file swept to ZERO survivors carries nothing and falls
 * straight back into the count — indistinguishable from a file nobody has ever opened.
 * ▶▶ Measured 2026-09-09: `src/sync/diff.ts` was CHOSEN for a sweep because it looked like
 * untouched ground, and came back **12 mutants, 12 killed, 0 survivors**. `102/819 → 94/766 →
 * 92/736 → 90/718` are all biased upwards by however many files were in that position.
 *
 * ✅ So the record now carries `sweptClean: { rel: date }`, and this reads it. A file is remaining
 * ground only if it carries no rows AND has not been swept clean.
 *
 * ## ⚠⚠ WHY THE OPERATORS ARE IMPORTED AND NOT COPIED
 *
 * The count is only meaningful if it enumerates **the mutants the sweep would actually generate**.
 * A second copy of `OPS` here would drift the day either changes, and the number would go on
 * looking authoritative — this repository has been bitten by a copied list twice, which is why
 * `npmTestGates` parses `package.json` rather than hardcoding it. `OPS` and `isCode` come from
 * `mutation-sweep.mjs` itself.
 * ⚠ The type-declaration skip below IS restated, because it lives inside `sweep()`'s loop and
 * extracting it would mean refactoring the generator. **That is the one place this file can drift
 * from the sweep, so the controls below pin it** against three files whose real mutant counts were
 * measured on 2026-09-09. If the enumeration moves, they fail rather than quietly disagreeing.
 *
 * ⚠ `src/licensing/` is excluded throughout: it is vendored and byte-pinned, and must not be swept.
 *
 * Usage:
 *   node tools/coverage-remainder.mjs            # the figure, plus the largest files
 *   node tools/coverage-remainder.mjs --all      # every remaining file
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { OPS, isCode } from "./mutation-sweep.mjs";

const SHOW_ALL = process.argv.includes("--all");
const VENDORED = "src/licensing/";

/** Mutants `sweep()` would generate for one file. ⚠ Same operators, same one-at-a-time rule. */
function siteCount(rel) {
  const lines = readFileSync(rel, "utf8").split("\n");
  let typeDepth = null;
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (typeDepth === null && /^(export\s+)?(type|interface)\b/.test(trimmed)) typeDepth = 0;
    if (typeDepth !== null) {
      for (const ch of lines[i]) {
        if (ch === "{") typeDepth++;
        else if (ch === "}") typeDepth--;
      }
      if (typeDepth <= 0 && (/;\s*$/.test(trimmed) || /^\}/.test(trimmed))) typeDepth = null;
      continue;
    }
    if (!isCode(lines[i])) continue;
    for (const [re, to] of OPS) {
      for (const m of [...lines[i].matchAll(re)]) {
        const mutated = lines[i].slice(0, m.index) + to + lines[i].slice(m.index + m[0].length);
        if (mutated !== lines[i]) n++;
      }
    }
  }
  return n;
}

/**
 * ⛔⛔ **MEASURED COUNTS, NOT GUESSES.** Each was produced by a real sweep on 2026-09-09 — the
 * `generated N mutants` line. If this file's enumeration ever stops matching the sweep's, these
 * fail and the tool refuses to print a number nobody should trust.
 */
const CONTROLS = [
  ["src/sync/diff.ts", 12],
  ["src/io/export/zip.ts", 4],
  ["src/io/import/zipRead.ts", 14],
  // ⚠⚠ The three `.mjs` controls are measured 2026-09-10, and they are not decoration: this file
  // gained a SECOND tree that day, and the enumeration had never been run over `.mjs` at all. A
  // count that is right for `.ts` and wrong for `.mjs` would be invisible without them.
  /*
   * ⚠⚠ 19 → 28, re-measured 2026-09-16. `version-sync.mjs` gained the `Cargo.lock` write and the
   * expiry-day refusals this week, so the old control was refusing to report a remainder for the
   * whole product because ONE file had grown. ✅ The re-sweep: **28 mutants, 28 killed, 0 survivors,
   * 0 refused** — the file is swept clean, and `sweptClean` carries the new date.
   */
  /*
   * ⚠⚠ 28 → 27, re-measured 2026-09-17 AFTER the future/predate guards were merged — removing that
   * line removed a site. ⛔ The morning's "28 mutants, 28 killed, swept clean" is VOID: that sweep
   * ran with a red baseline (see `mutation-sweep.mjs`'s `requireGreenBaseline`). The honest re-run:
   * **27 generated, 25 killed, 2 survivors**, both recorded.
   */
  ["tools/version-sync.mjs", 27],
  // ⚠ 18 → 19, MEASURED 2026-09-23 by a full sweep (CAP=250, green baseline, every mutant ran):
  //   the file changed 2026-09-19 (`3bb481b`) and this control had refused a remainder since.
  //   **19 generated, 18 killed, 1 survivor** (`:308`, filed open), 0 refused.
  ["tools/shared-ui-index.mjs", 19],
  ["tools/surface.mjs", 5],
  /*
   * ⛔⛔ **THE SWEEP'S OWN FILE — THE ONE CONTROL WHOSE ABSENCE MATTERED MOST, AND IT WAS MISSING
   * UNTIL 2026-09-18.**
   *
   * Every other number this tool prints depends on the enumeration agreeing with `sweep()`'s
   * generator. That generator lives in `mutation-sweep.mjs`, and `mutation-sweep.mjs` was the one
   * file no control pinned — so a change to `OPS` or `isCode` could move the count for the whole
   * repository while the six controls, all measured on OTHER files, kept passing.
   * ⚠ It is also by far the largest: **103 sites**, more than a fifth of the `tools/` remainder,
   * so the file most able to move the headline figure was the one least watched.
   *
   * ▶ MEASURED 2026-09-18, green baseline: **`generated 107 mutants`** on the file as it stands.
   * ⚠ Taken with `CAP=0`, which generates and runs NOTHING — the count is what the generator
   * produces, which is exactly what this control compares against, and it costs one baseline run
   * instead of two hours of trials.
   * ⚠⚠ The default `CAP` is **45**, and the run before this one reported *"24 SURVIVORS of 45"* —
   * a 44% sample. Recording that as the file's result was one step away, and is why the sweep's
   * closing banner now names its own coverage. **A control taken from a capped run would pin the
   * cap rather than the file**, and would then agree with a generator that had drifted.
   * ⚠ 103 → 107 within the hour, because adding `sweepBanner` to the sweep added four sites. The
   * control caught it on the first run after the edit, which is the whole point of it.
   * ⚠ 107 → **103**, MEASURED 2026-09-23 by a full sweep (`CAP=250`, green baseline, "every mutant
   * ran"): the log text was moved into exported helpers that day (owner's ruling: pinned), and the
   * control refused to report until this line was re-measured — as it should. The sweep: **103
   * generated, 96 killed, 7 survivors, 0 refused** (it was 62 of 103 on 2026-09-18).
   */
  ["tools/mutation-sweep.mjs", 103],
];
const failures = CONTROLS.filter(([rel, want]) => siteCount(rel) !== want).map(
  ([rel, want]) => `${rel}: this file counts ${siteCount(rel)}, the sweep generated ${want}`,
);
if (failures.length > 0) {
  console.error("⛔ CONTROLS FAILED — the site enumeration no longer matches `mutation-sweep.mjs`:\n");
  for (const f of failures) console.error("   · " + f);
  console.error("\nThe remainder would be a number that looks authoritative and is not. Nothing reported.");
  process.exit(2);
}

const record = JSON.parse(readFileSync("MUTATION_SURVIVORS.json", "utf8"));
const hasRows = new Set(record.survivors.map((r) => r.rel));
const sweptClean = record.sweptClean ?? {};

/**
 * ⛔⛔ **TWO TREES, REPORTED APART — RULED 2026-09-10.**
 *
 * The record admitted rows outside `src/` for the first time on 2026-09-10: the gate tools decide
 * whether everything else is correct and **had never been examined by the instrument that exists to
 * find guards that cannot fail.** One combined figure would hide the thing worth knowing — how much
 * of the PRODUCT is unswept — behind however much tooling happens to exist.
 *
 * ⚠ `tools/` is `.mjs`, `src/` is `.ts`. The same enumerator runs over both; only the file list
 * differs. ⚠ Tool files have no `.test.mjs` convention to exclude — their tests live in `src/`.
 */
const TREES = [
  { tree: "src", find: "find src -name '*.ts' -not -name '*.test.ts' -not -name '*.d.ts'" },
  { tree: "tools", find: "find tools -name '*.mjs'" },
];

console.log(`✅ controls — the enumeration matches the sweep on ${CONTROLS.length} measured files\n`);

let anyClean = false;
for (const { tree, find } of TREES) {
  const files = execSync(find, { encoding: "utf8" }).trim().split("\n").filter(Boolean);

  const remaining = [];
  let cleanFiles = 0;
  let cleanSites = 0;
  for (const rel of files) {
    if (rel.startsWith(VENDORED)) continue;
    const n = siteCount(rel);
    if (n === 0) continue;
    if (hasRows.has(rel)) continue;
    if (sweptClean[rel]) {
      cleanFiles++;
      cleanSites += n;
      continue;
    }
    remaining.push({ rel, n });
  }
  remaining.sort((a, b) => b.n - a.n);
  anyClean ||= cleanFiles > 0;

  const sites = remaining.reduce((s, r) => s + r.n, 0);
  const rowsHere = [...hasRows].filter((rel) => rel.startsWith(`${tree}/`)).length;
  console.log(`REMAINDER ${tree}/: ${remaining.length} files / ${sites} mutant SITES`);
  console.log(`  ⚠ SITES ARE NOT SURVIVORS. Measured yields run ~13–45%, so this is not a row count.`);
  console.log(
    `  excluded: ${rowsHere} file(s) carrying rows · ${cleanFiles} swept clean (${cleanSites} sites)` +
      (tree === "src" ? ` · vendored ${VENDORED}` : ""),
  );
  console.log("");
  for (const r of (SHOW_ALL ? remaining : remaining.slice(0, 15))) {
    console.log(`${String(r.n).padStart(4)}  ${r.rel}`);
  }
  if (!SHOW_ALL && remaining.length > 15) console.log(`      … ${remaining.length - 15} more, --all to list them`);
  console.log("");
}

if (!anyClean) {
  console.log(`⚠ NOTHING is recorded as swept clean. Either nothing has been, or a sweep that came`);
  console.log(`  back empty was never written to \`sweptClean\` — which is the bias this tool exists to remove.`);
}
