import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = join(REPO, "tools", "version-sync.mjs");

/**
 * `version-sync --check` **RAISING ITS ALARM** — the half of a gate nobody exercises.
 *
 * ## ⛔⛔ WHY THIS FILE EXISTS (2026-09-09)
 *
 * The first sweep of `tools/` put 18 survivors in 40 mutants, and they cluster in one place: **the
 * FAILURE paths.** A green tree runs every gate's success branch on every commit and its
 * drift-reporting branch never — so *"gates that pass are exercised; gates that fail are not"*.
 * ⚠⚠ **`version-sync.mjs` had NO TEST AT ALL** — `grep` across every `.test.ts` did not name it
 * once. Its only exercise was `--check` on a tree that was already in sync, which is precisely the
 * arm that cannot fail.
 *
 * ▶▶ A gate that cannot raise an alarm is worth exactly as much as one that is switched off, and
 * `gateLiveness.test.ts` only proves the other half — that each gate SPEAKS when it passes.
 *
 * ## ⚠ How this drives it without touching the real tree
 *
 * `version-sync.mjs` reads all six of its inputs RELATIVE TO `cwd` — `version.json`,
 * `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src/version.ts`. So a
 * scratch directory holding copies, with ONE of them drifted, drives the alarm exactly as a real
 * drift would. **The repository's own files are never written to**, and the tool is run from its
 * real path so there is no copy of it to drift.
 *
 * ⚠ Scratch lives under `node_modules/` — `fixtureIsolation.test.ts` enforces that, and its reason
 * is measured: the repo-root walkers `readFileSync` every path they list.
 */

/** The six inputs the tool reads, all relative to `cwd`. */
// ⚠⚠ CHANGELOG.md joined this list on 2026-09-14, when `releaseFacts` began reading the
// release heading out of it to decide `isReleased`. A missing input makes every case in
// this file fail for a reason that has nothing to do with what it asserts.
const INPUTS = ["version.json", "package.json", "src-tauri/tauri.conf.json", "src-tauri/Cargo.toml", "src/version.ts", "CHANGELOG.md"];

function inScratch(mutate: (dir: string) => void): { status: number | null; out: string } {
  const dir = mkdtempSync(join(REPO, "node_modules", ".version-sync-alarm-"));
  try {
    for (const rel of INPUTS) {
      mkdirSync(join(dir, dirname(rel)), { recursive: true });
      cpSync(join(REPO, rel), join(dir, rel));
    }
    mutate(dir);
    const r = spawnSync("node", [TOOL, "--check"], { cwd: dir, encoding: "utf8" });
    return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("⚠ CONTROL — an undrifted copy still passes, or every alarm below proves nothing", () => {
  // ⛔⛔ THE KNOWN NEGATIVE, AND IT IS LOAD-BEARING. Without it, a harness that produced a broken
  // scratch directory would make every case below "fail correctly" for entirely the wrong reason —
  // a gate reporting drift because a file is missing is not a gate detecting drift.
  const { status, out } = inScratch(() => {});
  assert.equal(status, 0, `a faithful copy must still be in sync. output:\n${out}`);
  assert.match(out, /version-sync: in sync/, "and it must say so");
});

test("⛔ the alarm FIRES on a drifted package.json, and NAMES the file", () => {
  const { status, out } = inScratch((dir) => {
    const p = join(dir, "package.json");
    const pkg = JSON.parse(readFileSync(p, "utf8"));
    pkg.version = "9.9.9-not-the-canonical-version";
    writeFileSync(p, JSON.stringify(pkg, null, 2) + "\n");
  });
  assert.equal(status, 1, `a drifted package.json must fail the gate. output:\n${out}`);
  assert.match(out, /DRIFTED/, "the alarm must say what happened");
  assert.match(out, /package\.json/, "and name the file that drifted, or nobody can act on it");
});

test("⛔⛔ the alarm FIRES on a drifted src/version.ts — the one comparison that is deliberately partial", () => {
  // ⚠⚠ `--check` strips `commit`, `dirty` and `full` from this comparison ON PURPOSE, because they
  // move on every commit and would otherwise fail on every clean checkout. **That makes it the
  // easiest place for a real drift to hide**, and it is where the sweep's `:142` survivor sits:
  // flipping `readFileSync(tsPath) !== versionTs` to `===` is invisible on a tree already in sync
  // and only bites once the file has actually drifted — which nothing exercised.
  const { status, out } = inScratch((dir) => {
    const p = join(dir, "src/version.ts");
    const body = readFileSync(p, "utf8");
    // ⚠ A field the stripping does NOT cover, so this is a genuine drift and not a stripped one.
    // (It was `expiryDays` until 2026-10-10, when Sequence stopped expiring and the field went.)
    assert.match(body, /releasedOnMs: \d+/, "the fixture assumes version.ts carries releasedOnMs");
    writeFileSync(p, body.replace(/releasedOnMs: \d+/, "releasedOnMs: 99999"));
  });
  assert.equal(status, 1, `a drifted src/version.ts must fail the gate. output:\n${out}`);
  assert.match(out, /src\/version\.ts/, "and name it");
});

test("⚠ a change ONLY to the stripped fields does NOT fire — the exemption is deliberate, not a hole", () => {
  // ⚠⚠ The other direction of the same rule. If this failed, `--check` would go red on every clean
  // checkout and, in this file's own words, "get switched off" — which is how a gate dies.
  const { status, out } = inScratch((dir) => {
    const p = join(dir, "src/version.ts");
    const body = readFileSync(p, "utf8");
    assert.match(body, /commit: "/, "the fixture assumes version.ts carries a commit");
    writeFileSync(p, body.replace(/commit: "[^"]*"/, 'commit: "deadbee"').replace(/dirty: (true|false)/, "dirty: true"));
  });
  assert.equal(status, 0, `only the volatile fields moved, so the gate must stay quiet. output:\n${out}`);
});
