#!/usr/bin/env node
/**
 * WHICH RENDERED STRINGS DOES NOTHING ACTUALLY PIN — the gap mutation cannot reach.
 *
 * ## ⛔⛔ THE FINDING THAT PRODUCED THIS FILE (2026-09-09)
 *
 * `io/fidelity.ts:160` — `summarize`'s per-level counter — was inverted by one character and a
 * CLEAN import reported `5 rows from CSV · 8 approximated · 8 dropped · 8 preserved as-is`:
 * fabricated data loss, in §17.3's report, **with the full suite green**. 78 test files reached
 * that line. Every one of them asserted `report.entries` — the STRUCTURED levels — or matched the
 * summary loosely for a UNIT WORD (`/\d+ events? to iCalendar/`).
 * ▶▶ **NOTHING ANYWHERE ASSERTED THE NUMBERS THE SUMMARY PRINTS.** The entries were policed; the
 * artefact rendered FROM them was not.
 *
 * ## ⚠⚠ WHY A MUTATION SWEEP IS THE WRONG INSTRUMENT FOR THIS CLASS
 *
 * The sweep can only ask about lines carrying one of its eleven operators. A formatter that
 * assembles a sentence out of template literals has **no mutable operator at all**, so it
 * generates NO MUTANT and reads as covered ground that was never examined. `fidelity.ts:160`
 * was findable only because it happened to contain an `===`. **Its neighbours are not.**
 *
 * ## ⛔⛔ AND THE FIRST VERSION OF THIS TOOL DID NOT REPRODUCE ITS OWN FINDING
 *
 * It asked *"does any test NAME this function"* and *"does any test compare its result"*.
 * `summarize` answered YES to both — it is named by four test files and compared in two — so the
 * instrument cleared the very gap that motivated it. **A search that cannot find the thing it was
 * built for is worse than none: it reports a clean tree.**
 * ▶▶ The distinction that matters is not *compared or not*, it is **HOW STRONGLY**:
 *
 *   strict — the whole returned string is compared to a literal   `assert.equal(fn(…), "…")`
 *   loose  — only a substring or a pattern is checked             `assert.match(fn(…), /…/)`
 *   none   — nothing looks at the returned value at all
 *
 * **A `loose` assertion passes while every number in the sentence is wrong.** That is exactly what
 * happened, and `strict === 0 && loose > 0` is the shape to hunt.
 *
 * ## ⚠⚠ THE CONTROLS ARE NOT DECORATION — THIS TOOL REFUSES TO REPORT WITHOUT THEM
 *
 * `NEXT_SESSION_PROMPT.md`: *"your own script will be wrong — give every scan a known positive and
 * assert it finds it."* Five ad-hoc instruments failed in one session on 2026-09-01, two more on
 * 09-02, and this one failed on its first draft.
 *
 * ⛔⛔ **AND ITS FIRST CONTROLS DECAYED WITHIN THE HOUR.** They named two LIVE rows —
 * `io/fidelity.ts :: summarize` had to read `strict === 0`, `keys/chord.ts :: formatChord`
 * `strict > 0`. `summarize`'s gap was CLOSED the same day, so the control's premise became false
 * while it went on passing. **A control whose subject somebody can fix underneath it has a shelf
 * life.** The controls are now SYNTHETIC — three fixture strings, one per band — so they test the
 * CLASSIFIER and cannot be closed by anyone's work. The tool exits 2 having reported nothing if the
 * bands stop being distinguished. See `classifyIn`'s docblock for what they assert.
 *
 * ## ⚠ WHAT A HIT DOES AND DOES NOT MEAN — read it before acting
 *
 * - ⚠ **A hit is a QUESTION, not a defect.** Some strings should not be pinned whole: an artefact
 *   with an embedded timestamp or a generated id cannot be compared to a literal, and a `loose`
 *   assertion is the correct one there. `output/svg.ts :: pagesToSvg` is that shape.
 * - ⚠ **A miss is not a clearance.** This counts assertions by their TEXT, so a helper reached only
 *   through a parent is invisible: `render/scheduleMove.ts :: movePromptText` read as unnamed and
 *   was in fact exercised through `applyMove`, and partially asserted (the function went with the
 *   drag prompt on 2026-10-03; the shape of the trap did not). **Read the hit.** Same caveat
 *   `symbol-reach.mjs` carries, for the same reason.
 * - ▶▶ **The hits worth acting on are sentences on the path between a person and a consequence**,
 *   and artefacts a consumer outside this repo will read.
 *
 * ⚠ `src/licensing/` is excluded: it is vendored and byte-pinned.
 *
 * Usage:
 *   node tools/formatter-audit.mjs              # the loose-only hits, ranked
 *   node tools/formatter-audit.mjs --all        # every string-returning export with its class
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const SHOW_ALL = process.argv.includes("--all");

const srcFiles = execSync("find src -name '*.ts' -not -name '*.test.ts' -not -name '*.d.ts'", { encoding: "utf8" })
  .trim().split("\n").filter(Boolean);
const testFiles = execSync("find src -name '*.test.ts'", { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const txt = new Map(testFiles.map((f) => [f, readFileSync(f, "utf8")]));

/**
 * How strongly the tests pin `name`'s RETURN VALUE.
 *
 * ⚠ `strict` is checked before `loose` and they are exclusive per FILE: a file that compares the
 * whole string somewhere is counted as pinning it, even if it also matches loosely elsewhere.
 * Counting both would let one strict assertion hide behind a pile of loose ones.
 */
const classifyIn = (name, corpus) => {
  const word = new RegExp(`\\b${name}\\b`);
  const strictRe = new RegExp(`assert\\.(?:equal|strictEqual|deepEqual|deepStrictEqual)\\(\\s*${name}\\s*\\(`);
  const looseRe = new RegExp(`(?:match|includes|ok)\\([^)]*${name}\\s*\\(`);
  let named = 0, strict = 0, loose = 0;
  for (const t of corpus) {
    if (!word.test(t)) continue;
    named++;
    if (strictRe.test(t)) strict++;
    else if (looseRe.test(t)) loose++;
  }
  return { named, strict, loose };
};
const classify = (name) => classifyIn(name, testFiles.map((f) => txt.get(f)));

/**
 * ⛔⛔ **THE CONTROL TESTS THE CLASSIFIER, NOT THE CORPUS — and the first version did the opposite.**
 *
 * It pinned two LIVE rows: `summarize` had to read `strict === 0` and `formatChord` `strict > 0`.
 * **That decayed within the hour.** `summarize`'s gap was closed the same day, so its premise —
 * *"this row has a real gap"* — became false while the control went on passing, now for a reason
 * nobody had checked. **A control whose subject can be fixed underneath it is a control with a
 * shelf life**, and this repository has measured that shape enough times to know better.
 *
 * ▶▶ These fixtures are synthetic and cannot be closed by anybody's work. They assert the three
 * bands are actually DISTINGUISHED, in both directions, and the tool refuses to report otherwise.
 *
 * ⚠⚠ **A KNOWN FALSE POSITIVE, LEFT IN DELIBERATELY AND NAMED HERE.** The detection is SYNTACTIC:
 * it wants the call inside the assert. A test that assigns first —
 * `const line = summarize(r); assert.equal(line, "…")` — compares the whole string and still reads
 * LOOSE. **`io/fidelity.ts :: summarize` is exactly that today and stays on the report.** So a hit
 * is a question, not a defect: some hits are pinned in a shape this cannot see. ▶ The band that is
 * trustworthy in the other direction is `strict` — that one cannot be faked by accident.
 */
const CTRL_STRICT = 'assert.equal(fmt(x), "a literal");';
const CTRL_LOOSE = 'assert.match(fmt(x), /a pattern/);';
const CTRL_NAMED_ONLY = "const unused = fmt(x);";
const controlFailures = [];
{
  const strict = classifyIn("fmt", [CTRL_STRICT]);
  const loose = classifyIn("fmt", [CTRL_LOOSE]);
  const namedOnly = classifyIn("fmt", [CTRL_NAMED_ONLY]);
  const absent = classifyIn("fmt", ["nothing here at all"]);
  if (strict.strict !== 1) controlFailures.push("a whole-string comparison did not read STRICT");
  if (loose.loose !== 1 || loose.strict !== 0) controlFailures.push("a pattern match did not read LOOSE");
  if (namedOnly.named !== 1 || namedOnly.strict !== 0 || namedOnly.loose !== 0) {
    controlFailures.push("a call whose result is never asserted did not read NAMED-ONLY");
  }
  if (absent.named !== 0) controlFailures.push("a file that never mentions the function was counted as naming it");
}
if (controlFailures.length) {
  console.error("⛔ CONTROLS FAILED — the classifier does not distinguish its own bands:\n");
  for (const f of controlFailures) console.error("   · " + f);
  console.error("\nEvery hit below would be noise. Nothing reported.");
  process.exit(2);
}
console.log("✅ controls — strict / loose / named-only are distinguished, both directions\n");

const rows = [];
for (const rel of srcFiles) {
  if (rel.startsWith("src/licensing/")) continue;
  const text = readFileSync(rel, "utf8");
  for (const m of text.matchAll(/export function (\w+)\s*\([\s\S]{0,400}?\)\s*:\s*string\b/g)) {
    if (rows.some((r) => r.rel === rel && r.name === m[1])) continue;
    rows.push({ rel, name: m[1], ...classify(m[1]) });
  }
}

const band = (r) => (r.named === 0 ? "unnamed" : r.strict > 0 ? "strict" : r.loose > 0 ? "loose" : "named-only");
const show = (r) => `${String(r.named).padStart(2)} namers  strict=${r.strict} loose=${r.loose}   ${r.rel} :: ${r.name}`;

if (SHOW_ALL) {
  for (const b of ["loose", "named-only", "unnamed", "strict"]) {
    const set = rows.filter((r) => band(r) === b);
    console.log(`── ${b} (${set.length}) ──`);
    for (const r of set.sort((a, b2) => b2.named - a.named)) console.log("   " + show(r));
    console.log("");
  }
} else {
  const hits = rows.filter((r) => band(r) === "loose").sort((a, b2) => b2.named - a.named);
  console.log(`⚠ ASSERTED ONLY LOOSELY — the \`summarize\` shape, ${hits.length} of ${rows.length} formatters:\n`);
  for (const r of hits) console.log("   " + show(r));
  console.log("\n⚠ A hit is a question, not a defect — see this file's header before acting on one.");
}
