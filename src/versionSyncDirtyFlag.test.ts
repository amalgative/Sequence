import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// ⛔⛔ The `@ts-expect-error` is required, not decorative — the convention
// `mutationSweepKill.test.ts` set and `sharedUiIndex.test.ts` follows. Without it the bare runner
// is GREEN and `npm test` is RED at `tsc`, which is this repo's "two routes and both lie" defect.
// @ts-expect-error — untyped tool module, imported so the REAL helper is tested
import { isDirty } from "../tools/version-sync.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = join(REPO, "tools", "version-sync.mjs");

/**
 * THE DIRTY FLAG IN `version.ts` — BUILD PROVENANCE THAT NOTHING VERIFIED.
 *
 * ## ⛔⛔ WHY THIS FILE EXISTS (2026-09-10)
 *
 * `tools/version-sync.mjs` computes `dirty` from `git status --porcelain` and writes it into
 * `src/version.ts`, where a trailing `+` on the commit is **the only signal a bug report carries
 * that a build was not clean**. The first sweep of `tools/` (2026-09-09) found the comparison
 * survives every mutation, and the reason is structural rather than accidental: `--check`'s
 * `stable()` **deliberately strips `dirty`, `commit` and `full`** before comparing, because a gate
 * that went red on every dirty working tree would get switched off.
 *
 * ▶▶ So the value was computed on every single run and **verified nowhere**. Invert the comparison
 * and every build reports the opposite of the truth about its own provenance, with the whole suite
 * green and all five gates passing.
 *
 * ⚠ Ruled 2026-09-10: extract a pure `isDirty(porcelain)` and test it. `version-sync.mjs` grew the
 * entry guard `mutation-sweep.mjs` and `shared-ui-index.mjs` already use, so the helper can be
 * imported without the module writing its four targets on import.
 * ✅ **Every artefact the tool generates was proven byte-identical across that restructure** — the
 * pristine tool and the restructured one run in two scratch copies, all four outputs diffed.
 * ⚠⚠ **And that check EARNED ITS PLACE:** the first attempt indented the body into the new function
 * and swept up lines 81-110, which are the body of the `versionTs` TEMPLATE LITERAL and carry no
 * code indentation. It added two spaces to every line of the file the tool GENERATES. Caught by
 * `--check` reporting drift against the committed `src/version.ts`, not by reading the diff.
 *
 * ## ⚠ The two halves, and why both are here
 *
 * The unit half kills the mutant. The end-to-end half proves the helper is actually WIRED to the
 * `+` a bug report shows — a correct `isDirty` called by nobody would pass the unit test forever.
 */

test("⛔ isDirty: a clean tree prints NOTHING, and emptiness is the whole test", () => {
  assert.equal(isDirty(""), false, "`git status --porcelain` is silent on a clean tree");
  // ⚠ The fallback `execSync` hands it when git itself fails is also `""`, and that reads CLEAN by
  // design: a build made outside a checkout is not a dirty build, and claiming it was would put a
  // false `+` into a bug report.
});

test("⛔ isDirty: every porcelain shape a real dirty tree produces reads TRUE", () => {
  // Each is chosen to be non-empty, so an inverted comparison flips ALL of them rather than
  // agreeing by luck with one — the pairing with the clean case above is the two-directional proof.
  for (const porcelain of [
    " M tools/version-sync.mjs",
    "?? untracked.txt",
    "A  src/added.ts",
    " D deleted.ts",
    "UU conflicted.ts",
    "\n",
  ]) {
    assert.equal(isDirty(porcelain), true, `porcelain ${JSON.stringify(porcelain)} is a dirty tree`);
  }
});

/** The six inputs the tool reads, all relative to `cwd` — as `versionSyncAlarm.test.ts` lists them. */
// ⚠⚠ CHANGELOG.md joined this list on 2026-09-14, when `releaseFacts` began reading the
// release heading out of it to decide `isReleased`. A missing input makes every case in
// this file fail for a reason that has nothing to do with what it asserts.
const INPUTS = ["version.json", "package.json", "src-tauri/tauri.conf.json", "src-tauri/Cargo.toml", "src/version.ts", "CHANGELOG.md"];

/**
 * Build a scratch checkout that is **its own git repository**, and generate `version.ts` in it.
 *
 * ⚠⚠ **`git init` IS LOAD-BEARING AND NOT CEREMONY.** `git status --porcelain` reports the whole
 * WORKTREE, not the cwd — so a scratch directory under `node_modules/` without its own repo would
 * report THIS repository's status, and the test would pass or fail on whatever else happened to be
 * uncommitted. It would also read dirty while it was itself being developed.
 *
 * ⚠ Scratch lives under `node_modules/` because `fixtureIsolation.test.ts` enforces it: the
 * repo-root walkers `readFileSync` every path they list.
 */
function generatedIn(soil: (dir: string) => void): string {
  const dir = mkdtempSync(join(REPO, "node_modules", ".version-sync-dirty-"));
  try {
    for (const rel of INPUTS) {
      mkdirSync(join(dir, dirname(rel)), { recursive: true });
      cpSync(join(REPO, rel), join(dir, rel));
    }
    const git = (...args: string[]) => {
      const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
      assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
    };
    git("init", "--quiet");
    git("config", "user.email", "scratch@example.invalid");
    git("config", "user.name", "Scratch");
    // ⚠ Named paths, never `git add -A`.
    git("add", ...INPUTS);
    git("-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "scratch");
    soil(dir);
    // ⚠ `--write` since 2026-09-10 — writing is opt-in, see the no-arg test below.
    const r = spawnSync("node", [TOOL, "--write"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, `version-sync failed: ${r.stdout}${r.stderr}`);
    return readFileSync(join(dir, "src/version.ts"), "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("⛔⛔ END TO END: the flag and the `+` follow the tree the build came from", () => {
  // ⚠ The tool computes `dirty` BEFORE it writes anything, so generating version.ts into the clean
  // scratch repo does not soil the reading it is taking.
  const clean = generatedIn(() => {});
  assert.match(clean, /dirty: false/, "a committed, unmodified checkout is a clean build");
  assert.doesNotMatch(clean, /\(\w+\+,/, "and its `full` string must carry NO trailing + on the commit");

  const dirty = generatedIn((dir) => writeFileSync(join(dir, "stray.txt"), "uncommitted\n"));
  assert.match(dirty, /dirty: true/, "one uncommitted file makes the build a dirty one");
  assert.match(dirty, /\(\w+\+,/, "and the `+` is the only thing a bug report shows for it");

  // ⛔ THE CONTROL IS THE DISAGREEMENT ITSELF. Two runs that both said `false` would satisfy every
  // `match` above that mattered and prove nothing about the wiring.
  assert.notEqual(
    clean.match(/dirty: (true|false)/)?.[1],
    dirty.match(/dirty: (true|false)/)?.[1],
    "the two runs must DISAGREE, or the flag is not reading the tree at all",
  );
});

test("⛔⛔ WRITING IS OPT-IN — a run with no flag writes NOTHING and says so", () => {
  /**
   * ## The measurement behind this, and it is not a hypothetical
   *
   * On 2026-09-10 a mutation sweep of `version-sync.mjs` mutated its own CLI ENTRY GUARD. This very
   * file imports the module for `isDirty`; with the guard inverted, `main()` ran at IMPORT TIME —
   * inside the test process, with `cwd` at the repository root — and **rewrote `src/version.ts`**.
   * ▶▶ Measured: the file carried the sweep's own timestamp afterwards. `git status --porcelain`
   * caught it, per the rule about checking after any sweep.
   *
   * ⛔⛔ **The sibling case is the serious one and it is worse:** the same shape in
   * `shared-ui-index.mjs` writes `SHARED_UI.md` at the WORKSPACE ROOT — outside this checkout,
   * invisible to `git status` — which is precisely what the same day's ruling forbids.
   *
   * ⚠⚠ **A GUARD CANNOT DEFEND AGAINST ITS OWN MUTATION.** So the defence is not another guard: the
   * destructive path needs a flag. A stray `main()` finds neither `--check` nor `--write` and stops.
   */
  const dir = mkdtempSync(join(REPO, "node_modules", ".version-sync-optin-"));
  try {
    for (const rel of INPUTS) {
      mkdirSync(join(dir, dirname(rel)), { recursive: true });
      cpSync(join(REPO, rel), join(dir, rel));
    }
    // ⚠ Drift one input FIRST, so the run has something it would write. Against an already-in-sync
    // copy "nothing changed" is true whether the guard works or not — the test would be vacuous.
    const pkgPath = join(dir, "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    pkg.version = "9.9.9-drifted";
    const drifted = JSON.stringify(pkg, null, 2) + "\n";
    writeFileSync(pkgPath, drifted);

    const before = INPUTS.map((rel) => readFileSync(join(dir, rel), "utf8"));
    const r = spawnSync("node", [TOOL], { cwd: dir, encoding: "utf8" });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;

    assert.equal(r.status, 2, `a run with no flag must refuse. output:\n${out}`);
    assert.match(out, /nothing written/, "and say why, or it reads like a crash");
    assert.deepEqual(
      INPUTS.map((rel) => readFileSync(join(dir, rel), "utf8")),
      before,
      "⛔ not one of the six inputs may move",
    );

    // ⛔ THE KNOWN NEGATIVE. Without it the assertions above pass just as well against a tool that
    // has stopped working altogether.
    const w = spawnSync("node", [TOOL, "--write"], { cwd: dir, encoding: "utf8" });
    assert.equal(w.status, 0, `--write must still work: ${w.stdout}${w.stderr}`);
    assert.notEqual(readFileSync(pkgPath, "utf8"), drifted, "and it must actually repair the drift");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
