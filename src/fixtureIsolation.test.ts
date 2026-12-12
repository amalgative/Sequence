import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, resolve } from "node:path";

/**
 * ⚠⚠ **THE FLAKE THAT REDDENS A CLEAN TREE, AND WHY IT IS WORSE THAN ITS SIZE.**
 *
 * Measured 2026-09-07 on a tree with nothing uncommitted in it:
 *
 * ```
 * not ok 3380 - ⚠⚠ every inline z-index is in the register — a new one is a decision, not a default
 *   error: "ENOENT: … /.mutation-control-fixture-9fWouS/source.ts"
 *   stack: readFileSync … src/theme/popupStacking.test.ts:321
 * ```
 *
 * The two runs either side of it were green. **A gate that goes red for a reason
 * unrelated to the change teaches people to re-run until green, and that habit is
 * how a real failure gets waved through** — which is the one thing this repository's
 * whole discipline rests on not happening.
 *
 * ## The mechanism, in full
 *
 * `node --test` runs test files **in parallel**. Two things in this repository walk
 * from the REPO ROOT and `readFileSync` every path they list:
 *
 *   1. `src/theme/popupStacking.test.ts`'s `walkRepo` — the z-index register gate;
 *   2. `tools/shared-ui-index.mjs`'s `walk(REPO)` (via `forkSet`) — which runs BOTH
 *      as `npm test`'s first gate AND, spawned by `src/sharedUiIndex.test.ts`, from
 *      inside the parallel test run.
 *
 * `mutationControl.test.ts` and `mutationSweepKill.test.ts` used to `mkdtempSync`
 * their scratch fixtures **into the repo root**, and delete them in a `finally`. So
 * within ONE `npm test` a walker could `readdirSync` a fixture directory and then
 * `readFileSync` a path inside it that had been removed in between. Nothing about it
 * needs two sessions or two checkouts: **one writer, one command, is enough.**
 *
 * ⛔ Neither serialising the suite nor gitignoring the directory touches the race.
 * ▶▶ The fix is that no test creates scratch **inside the walked tree** — everything
 * goes under `node_modules/`, which every walker in this repo already skips because
 * a walker that did not would read ten thousand vendored files. That is not a new
 * rule: `commandRegisterBlockers.test.ts` moved its probe there after this same
 * failure took `shared-ui-index --check` down once already.
 *
 * ## What these three tests are for
 *
 * The first drives a REAL repo-root walker against a REAL listed-but-unreadable
 * path and asserts it comes back clean; the second says no test may create scratch
 * in the walked tree in the first place, so the NEXT fixture author is caught rather
 * than the next walker author; the third catches a fixture LEAKED by a SIGKILLed run,
 * which reddens every repo-root walker on every subsequent run until someone deletes
 * it by hand.
 */
// ⚠ `tools/*.mjs` ships no type declarations. Imported, never re-implemented: a
// reference copy of the walker would prove nothing about the walker that runs.
// @ts-expect-error — untyped tool module, imported so the REAL repo-root walk is exercised
import { forkSet } from "../tools/shared-ui-index.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
/** ⚠ The one place a test may create scratch. Skipped by every walker in the tree. */
const QUARANTINE = join(REPO, "node_modules");

test("⚠⚠ a path a walker LISTS and then cannot READ is invisible under node_modules — the exact ENOENT that reddened a clean tree", () => {
  const dir = mkdtempSync(join(QUARANTINE, ".fixture-isolation-probe-"));
  try {
    /**
     * ⚠⚠ **A DANGLING SYMLINK IS THE RACE, MADE DETERMINISTIC.** What a walker
     * actually met was a path that `readdirSync` named and `readFileSync` could not
     * open, because the other test file's `finally` had removed it in between. A
     * symlink to a file that does not exist is that same state, on purpose, every
     * time — `readdirSync` lists it, `.isDirectory()` is false, the `.ts` extension
     * matches, and the read throws ENOENT. A 1-in-N reproduction is not a test.
     */
    const trap = join(dir, "source.ts");
    symlinkSync(join(dir, "vanished.ts"), trap);

    // ── POSITIVE CONTROLS. Without these the case passes with no trap at all, which
    //    is precisely the shape of test this repo has shipped and had to delete.
    assert.deepEqual(
      readdirSync(dir),
      ["source.ts"],
      "the trap must be LISTED by readdirSync — a walker that never sees it cannot be shown to survive it",
    );
    assert.throws(
      () => readFileSync(trap, "utf8"),
      /ENOENT/,
      "the trap must be UNREADABLE — if this path opens, the rest of this test proves nothing",
    );

    /**
     * ⛔ The real walker, not a copy of it. `forkSet()` is `walk(REPO)` plus a
     * `readFileSync` of every file it lists, which is exactly the pair that failed.
     * Take `"node_modules"` out of that tool's `SKIP` set and this throws.
     */
    const rows = forkSet();

    // VACUITY CONTROL — a walk that found nothing survives anything.
    assert.ok(
      Array.isArray(rows) && rows.length > 0,
      `the repo-root walk returned ${JSON.stringify(rows)} — it read nothing, so surviving the trap means nothing`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Every `*.test.ts` under `src/`, found by walking rather than by a list to keep in step. */
function testFiles(dir = join(REPO, "src"), out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) testFiles(p, out);
    else if (e.name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

test("⚠⚠ every scratch directory a test creates is made under node_modules/ — never in the tree the repo-root walkers read", () => {
  const files = testFiles();

  // VACUITY CONTROL on the scan itself.
  assert.ok(files.length > 100, `the scan found only ${files.length} test files — it is not reading the tree`);

  const sites: { file: string; call: string; base: string }[] = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    // ⚠ The CALL form only. The `import { mkdtempSync }` line carries no `(`, so it
    // is not a site, and neither is a mention of the name in prose.
    for (const m of text.matchAll(/mkdtempSync\((.*)$/gm)) {
      const call = m[1];
      /**
       * ⚠ The base may be a named constant rather than a literal — `SCRATCH_BASE`
       * in `mutationControl.test.ts` is one — so an identifier is resolved against
       * its `const` in the SAME FILE before the site is judged. Keying on the
       * literal alone would report a false offender and get this gate deleted.
       */
      const ident = call.match(/\b([A-Z][A-Z0-9_]{2,})\b/)?.[1];
      const decl = ident ? (text.match(new RegExp(`^\\s*(?:export )?const ${ident}\\s*=.*$`, "m"))?.[0] ?? "") : "";
      sites.push({ file: relative(REPO, f), call: call.trim(), base: `${call} ${decl}` });
    }
  }

  // VACUITY CONTROL. Three test files make scratch directories today. If this scan
  // finds none, every assertion below passes while measuring nothing.
  assert.ok(
    sites.length >= 3,
    `found only ${sites.length} mkdtempSync call sites across ${files.length} test files — the scan has stopped matching`,
  );
  assert.ok(
    sites.some((s) => s.file.endsWith("mutationControl.test.ts")),
    "the scan no longer sees mutationControl.test.ts, the file whose root fixture caused the flake this gate exists for",
  );

  const offenders = sites.filter((s) => !s.base.includes("node_modules"));
  assert.deepEqual(
    // ⚠ The offender line does NOT spell the call out, or this file's own error
    // message becomes a call site and the gate reports itself. It did, first run.
    offenders.map((s) => `${s.file} → ${s.call}`),
    [],
    "A test creates a scratch directory OUTSIDE node_modules/.\n" +
      "  ⚠ If that is the repo root, it is the flake: `node --test` runs files in PARALLEL, and\n" +
      "    popupStacking.test.ts's `walkRepo` and shared-ui-index.mjs's `walk(REPO)` both readFileSync\n" +
      "    every path they list — so a walker can list your fixture and read it after your `finally`\n" +
      "    has removed it. ENOENT, on a clean tree, in a test unrelated to your change.\n" +
      "  ▶▶ Put it under node_modules/: every walker in this repo skips it.",
  );
});

test("no scratch fixture has been LEAKED into the repo root — one there reddens every repo-root walker until it is deleted", () => {
  /**
   * ⚠ A SIGKILLed run has no `finally`. Before this gate a leaked fixture surfaced
   * as an unexplained ENOENT inside the z-index register test, which sends the reader
   * to the wrong file entirely. ⚠ It is deliberately NOT gitignored, so `git status`
   * — which this repo reads before every restore — shows it too.
   */
  const leaked = readdirSync(REPO).filter((n) => n.startsWith(".") && /fixture-|probe-/.test(n));
  assert.deepEqual(
    leaked,
    [],
    "scratch directories left at the repo root. Delete them: while they sit there, any repo-root walker " +
      "may read a half-removed path out of one and fail with an ENOENT that names neither the cause nor the culprit.",
  );
});
