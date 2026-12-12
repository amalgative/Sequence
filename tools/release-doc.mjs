#!/usr/bin/env node
/**
 * `RELEASE.md`'s roster, checked against the REGISTRY.
 *
 * ⚠⚠ **This exists because the release-gating document was wrong about what
 * ships, and nothing could have noticed.** `RELEASE.md` listed
 * `sequence.exportSchedule` under *Planned* with the note *"today a programme
 * leaves only as a drawn plot"*. The registry had it `partial`, its gap read
 * *"CSV, iCalendar and .xlsx all ship"*, and `file.exportCsv`,
 * `file.exportXlsx` and `file.exportIcs` were all registered actions in this
 * repo. A session reading that row would have built an exporter that existed.
 *
 * The docs build already evidence-checks the registry against this repo's
 * source. **That check ran in one direction only** — nothing checked the
 * repo's own release document against the registry, so `RELEASE.md` could say
 * anything at all and every gate stayed green.
 *
 * ⚠ **Both directions.** A roster row whose state disagrees with the registry is
 * one failure; a registry entry this repo never mentions is the other, and it is
 * the quieter one — `sequence.outputPacks` and `sequence.scheduleInterchange` were
 * simply absent, so no row was wrong and two features were unaccounted for. A
 * guard that only reads what is written down cannot see what is missing.
 *
 * ⚠ Plain JS as `.mjs`, the same shape as `surface.mjs` and `output-sweep.mjs`.
 *
 * Usage:  npm run release:doc            (report)
 *         npm run release:doc -- --check (exit 1 on drift)
 * Exit:   0 in sync | 1 drifted | 2 could not RUN
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const check = process.argv.includes("--check");

/**
 * ⚠⚠ **"Could not run" and "drifted" are DIFFERENT failures and exit
 * differently**, on `release.mjs` step 2's reasoning: the notices census once
 * reported perfectly current files as stale because `cargo` was missing, and a
 * wrong diagnosis of that kind costs an hour. The registry lives in a SIBLING
 * repository, so a checkout of this repo alone genuinely cannot run this — and
 * saying "in sync" there would be a lie, not a convenience.
 */
const cannotRun = (why, how) => {
  console.error(`release-doc: CANNOT RUN — ${why}`);
  console.error(`  ${how}`);
  process.exit(2);
};

const registryPath =
  process.env.AMALGATIVE_REGISTRY ??
  resolve(process.cwd(), "..", "amalgative-support", "site", "status.json");

if (!existsSync(registryPath)) {
  cannotRun(
    `no registry at ${registryPath}`,
    "Check out `amalgative-support` beside this repo, or set AMALGATIVE_REGISTRY to its status.json.",
  );
}
if (!existsSync("RELEASE.md")) cannotRun("no RELEASE.md in the working directory", "Run this from the repo root.");

let features;
try {
  features = JSON.parse(readFileSync(registryPath, "utf8")).features;
} catch (e) {
  cannotRun(`the registry did not parse: ${e.message}`, "Fix `status.json` in amalgative-support first.");
}
if (!features || typeof features !== "object") {
  cannotRun("the registry has no `features` object", "Its shape changed — update this checker deliberately.");
}

/**
 * The roster, read from EXPLICIT markers rather than from heading text.
 *
 * ⚠ `<!-- release-doc: state=partial -->` and not "the table under the heading
 * that says Partial". This repo has already lost time to filters that matched a
 * title instead of a header, and `RELEASE.md`'s prose sections legitimately
 * mention these same keys while discussing them — a checker guessing from
 * proximity would read the reasoning as a claim.
 */
const doc = readFileSync("RELEASE.md", "utf8");
const claimed = new Map();
let state = null;
let sawEnd = false;
for (const line of doc.split("\n")) {
  const marker = line.match(/<!--\s*release-doc:\s*(?:state=(\S+)|end)\s*-->/);
  if (marker) {
    if (/end/.test(line)) {
      sawEnd = true;
      state = null;
    } else state = marker[1];
    continue;
  }
  if (!state) continue;
  // ⚠ The FIRST backticked key on a row. A description may name another entry —
  // the exportSchedule row deliberately points at scheduleInterchange — and
  // taking every key on the line would file that mention as a claim.
  const key = line.match(/^\|\s*`(sequence\.[A-Za-z0-9.]+)`/);
  if (key) claimed.set(key[1], state);
}

if (!sawEnd || claimed.size === 0) {
  cannotRun(
    `the roster markers are missing or empty (found ${claimed.size} entries)`,
    "RELEASE.md must carry `<!-- release-doc: state=... -->` blocks and a closing `end` marker.\n" +
      "  Without them this reports success while checking nothing.",
  );
}

const problems = [];

// Direction 1 — every row this file asserts must match the registry.
for (const [key, said] of claimed) {
  const entry = features[key];
  if (!entry) {
    problems.push(`${key}: RELEASE.md lists it as \`${said}\`, but the registry has no such entry`);
    continue;
  }
  if (entry.state !== said) {
    problems.push(`${key}: RELEASE.md says \`${said}\`, the registry says \`${entry.state}\``);
  }
}

// Direction 2 — every non-shipped registry entry must be accounted for here.
for (const [key, entry] of Object.entries(features)) {
  if (!key.startsWith("sequence.")) continue;
  if (entry.state === "shipped") continue;
  if (!claimed.has(key)) {
    problems.push(`${key}: the registry has it \`${entry.state}\` and RELEASE.md's roster never mentions it`);
  }
}

if (problems.length === 0) {
  console.log(`release-doc: in sync — ${claimed.size} roster entries against the registry`);
  process.exit(0);
}

console.error(`release-doc: ${problems.length} disagreement(s) between RELEASE.md and the registry`);
for (const p of problems) console.error(`  ${p}`);
console.error(`  registry: ${registryPath}`);
process.exit(check ? 1 : 0);
