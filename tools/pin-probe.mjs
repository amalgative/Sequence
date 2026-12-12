#!/usr/bin/env node
/**
 * WHICH TESTS FAIL ON A BEHAVIOUR-PRESERVING EDIT? — run this BEFORE aiming a
 * mutation sweep at a file.
 *
 * ⚠⚠ **A TEST THAT COMPARES A FILE'S TEXT KILLS EVERY MUTANT IN IT, AND THE KILL
 * RATE CANNOT TELL YOU SO.** `common/chooserDrift.test.ts` byte-compares three
 * `fileDialog*.ts` files against Redline's copies. Sweep twenty-four measured the
 * same 35 mutants both ways: **100% with the pin in, 74% with it out** — a
 * perfect score hiding nine real gaps and one entirely untested export.
 * ▶▶ **A pin is a test of what the code IS, not of what it DOES**, and in a rate
 * the two are indistinguishable.
 *
 * ⚠ Worse, a pin can be conditional. The drift tests SKIP when the sibling repo
 * is not checked out, so **the same sweep is honest on one machine and
 * meaningless on another**, with nothing in the output to say which.
 *
 * ▶▶ **SO THIS MEASURES RATHER THAN INFERS.** Appending a COMMENT cannot change
 * what a file does; any test that goes red is pinned to the file's TEXT. ⚠ The
 * comment goes at the END so no existing line number moves — a test asserting a
 * line number is a different fault and should not be confused with a pin.
 *
 * ⛔⛔ **ITS BLIND SPOT, AND IT IS REAL: A PIN SCOPED TO PART OF A FILE.**
 * `model/scheduleStatus.drift.test.ts` byte-compares the BODY of `statusAt`
 * alone. A comment appended at the end of that file lands outside the function
 * and this probe reports NO PIN — **measured 2026-09-04, and found only by
 * reading the test.** ▶▶ **The probe and the reading are complementary; neither
 * alone is sufficient.** After running this, grep the suite for `byte-identical`,
 * `functionBody`, `codeOnly` and `VENDORED` and check what they scope to.
 *
 * ⚠ Costs one full runner pass per file. Probe the file you are about to sweep,
 * not the tree.
 * ⛔ Never run it while a sweep is live — both mutate the tree.
 * ⚠ It restores in a `finally`; **check `git status` after any killed run.**
 *
 * Usage:  node tools/pin-probe.mjs <file.ts> [more.ts...]
 * Exit:   0 no file is pinned | 1 at least one is
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const ROOT = process.cwd();
const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error("usage: pin-probe.mjs <file.ts> [more.ts...]");
  process.exit(2);
}

let pinned = 0;
for (const rel of targets) {
  const path = `${ROOT}/${rel}`;
  let original;
  try {
    original = readFileSync(path, "utf8");
  } catch {
    console.log(`?? ${rel} — unreadable`);
    pinned++;
    continue;
  }
  try {
    writeFileSync(path, original + "\n// pin probe — behaviour-preserving\n");
    let out = "", failed = false;
    try {
      // ⚠ `--test-reporter=tap` named: the `not ok` parse below is TAP, and a node newer than 22
      // prints `spec` to a pipe (measured 2026-10-10, node 24 and 26).
      out = execSync(`node --import tsx --test --test-reporter=tap 'src/**/*.test.ts' 2>&1`, { cwd: ROOT, encoding: "utf8", maxBuffer: 1e9 });
    } catch (e) {
      out = e.stdout ?? "";
      failed = true;
    }
    const red = [...new Set([...out.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1]))];
    if (!failed) {
      console.log(`✅ ${rel} — no whole-file pin (a comment breaks nothing)`);
    } else {
      pinned++;
      console.log(`⛔ ${rel} — PINNED: ${red.length} test(s) fail on a comment`);
      for (const t of red.slice(0, 4)) console.log(`      ↳ ${t}`);
      console.log(`   ⛔ A sweep of this file measures its TEXT, not its behaviour. Use EXCLUDE=<the pinning test>.`);
    }
  } finally {
    writeFileSync(path, original);
  }
}

console.log(
  pinned === 0
    ? "\n✅ no whole-file pin on any target — ⚠ a PART-of-file pin would not show here; read the drift tests too\n"
    : `\n⛔ ${pinned} target(s) pinned — measure them with EXCLUDE, and report both numbers\n`,
);
process.exit(pinned === 0 ? 0 : 1);
