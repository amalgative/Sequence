#!/usr/bin/env node
/**
 * THE CONTROL FOR `mutation-sweep.mjs`'s GATE FILTER.
 *
 * ⚠⚠ **The filter's failure mode is SILENT AND TOTAL.** `mutation-sweep.mjs`
 * re-runs every gate `npm test` puts in front of the test runner against each
 * survivor, and drops the ones a gate refuses — because a mutant `npm test`
 * already catches is not a gap in the fixtures, and reporting it as one sends the
 * next session to write a test that cannot exist.
 * ⛔⛔ **But a filter that refuses EVERYTHING reports zero survivors and looks
 * exactly like a clean tree.** That is not hypothetical: the first version of the
 * filter ran the gates without `node_modules/.bin` on `PATH`, so
 * `tsc -p tsconfig.test.json` was `command not found`, exited non-zero, and
 * refused every survivor it was given. **It was caught by the KNOWN NEGATIVE
 * below and by nothing else** — the known positive passed happily.
 *
 * ▶▶ **So this asserts BOTH directions**, which is the only thing that makes a
 * filter trustworthy:
 *   - a KNOWN POSITIVE that MUST be refused — a mutation inside a `description:`
 *     string, which compiles and leaves the runner green but changes
 *     `COMMAND_REGISTER.html`, which `command-register --check` byte-compares;
 *   - a KNOWN NEGATIVE that MUST get through — an ordinary-code mutation that no
 *     gate can see, and which the sweep should therefore still report.
 *
 * ⚠⚠ **It REFUSES to report if either anchor is missing rather than skipping it.**
 * Both are matched by TEXT and asserted UNIQUE — on 2026-09-02 every one of the
 * eighteen line numbers recorded for `conductor/actions.ts` had rotted at once,
 * and a control that quietly matched nothing would be worse than no control.
 *
 * ⛔⛔ **NEVER RUN THIS WHILE A SWEEP IS LIVE.** It mutates `conductor/actions.ts`
 * — the same file a `conductor/` sweep is mutating — and the two would overwrite
 * each other's restores. The sweep OWNS the tree while it runs.
 *
 * Usage:  node tools/gate-filter-control.mjs
 * Exit:   0 both directions proven | 1 the filter is not trustworthy
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const ROOT = process.cwd();
const TARGET = "src/conductor/actions.ts";

/** The same parse `mutation-sweep.mjs` uses — if it drifts, this control drifts with it. */
const gates = (() => {
  const script = JSON.parse(readFileSync(`${ROOT}/package.json`, "utf8")).scripts?.test ?? "";
  const parts = script.split("&&").map((p) => p.trim()).filter(Boolean);
  const runnerAt = parts.findIndex((p) => p.includes("--test"));
  if (runnerAt < 1) throw new Error(`cannot find the test runner in the "test" script: ${script}`);
  return parts.slice(0, runnerAt);
})();

/** ⛔ npm puts the local `.bin` on PATH before running a script. Without this, every gate is "command not found". */
const env = { ...process.env, PATH: `${ROOT}/node_modules/.bin:${process.env.PATH ?? ""}` };

const CASES = [
  {
    name: "KNOWN POSITIVE — prose inside a `description:` string",
    why: "renders into COMMAND_REGISTER.html, which --check byte-compares",
    from: "conditions combined with `and`: Total Float < 5d",
    to: "conditions combined with `and`: Total Float <= 5d",
    expect: "REFUSED",
  },
  {
    name: "KNOWN NEGATIVE — an ordinary boolean no gate can see",
    why: "a real survivor; the sweep must still report it",
    from: "deleted: root.deletedAt !== null,",
    to: "deleted: root.deletedAt === null,",
    expect: "ALLOWED",
  },
];

const original = readFileSync(TARGET, "utf8");
const failures = [];

try {
  for (const c of CASES) {
    const n = original.split(c.from).length - 1;
    if (n !== 1) {
      failures.push(`${c.name}: anchor occurs ${n}× in ${TARGET} (must be exactly 1) — the control has rotted, FIX IT rather than deleting it`);
      console.log(`⛔ ANCHOR   ${c.name} (${n}×)`);
      continue;
    }
    writeFileSync(TARGET, original.replace(c.from, c.to));
    let refusedBy = null;
    try {
      for (const g of gates) {
        try { execSync(g, { cwd: ROOT, stdio: "pipe", timeout: 300_000, env }); }
        catch { refusedBy = g; break; }
      }
    } finally {
      writeFileSync(TARGET, original);
    }
    const got = refusedBy ? "REFUSED" : "ALLOWED";
    if (got !== c.expect) failures.push(`${c.name}: ${got}, expected ${c.expect}${refusedBy ? ` (by \`${refusedBy}\`)` : ""}`);
    console.log(`${got === c.expect ? "✅" : "❌"} ${got.padEnd(8)} ${c.name}${refusedBy ? `\n              by \`${refusedBy}\`` : ""}`);
  }
} finally {
  writeFileSync(TARGET, original);
}

console.log(`\n${gates.length} gates parsed from the \`test\` script:`);
for (const g of gates) console.log(`   ${g}`);

if (failures.length) {
  console.log(`\n⛔ THE GATE FILTER IS NOT TRUSTWORTHY:`);
  for (const f of failures) console.log(`   ${f}`);
  process.exit(1);
}
console.log(`\n✅ both directions proven — the filter refuses what npm test catches and passes what it does not`);
