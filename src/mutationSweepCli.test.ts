import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * `tools/mutation-sweep.mjs` RUN AS A PROGRAM — the dispatch and `verify()`'s GONE branch.
 *
 * ## ⛔⛔ THE 2026-09-23 SELF-SWEEP LEFT THREE SURVIVORS THAT ONLY THE PROGRAM CAN REACH
 *
 * `plan.command === "recount"` and `plan.command === "verify"` both survived inversion, and so did
 * `if (at0.kind === "gone")` inside `verify()`. None of them is in an exported function: the first
 * two are the main dispatch, the third is inside `verify()`, which runs the whole suite once per
 * row. ⚠ `mutationRecordShape.test.ts` DOES run `--recount`, but from the repo root — so under the
 * inverted dispatch it falls through to `sweep()`, whose first act is a full-suite baseline, which
 * runs that test again, which recurses. The sweep's 300 s trial limit reads that hang as
 * INDETERMINATE, i.e. as SURVIVED.
 *
 * ▶▶ So these run the tool with its **working directory set to a tiny synthetic repository** under
 * `node_modules/`. `ROOT` is `process.cwd()`, so the baseline the tool insists on is ONE trivial
 * test file there, not this suite — a wrong branch now costs a second and fails by name instead of
 * recursing into a timeout.
 *
 * ⚠ The scratch lives under `node_modules/` — `fixtureIsolation.test.ts` enforces it. Nothing is
 * written anywhere else: `--verify` is run WITHOUT `--stamp`, so it writes no record, and the one
 * trial it runs mutates the scratch `lib.mjs` and puts it back.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const TOOL = join(REPO, "tools", "mutation-sweep.mjs");

/** The line a row points at, present in the scratch file — the trial mutates it to `41 + 2`. */
const PRESENT = "return 41 + 1;";
/** A row whose line is NOT in the scratch file — `verify` must retire it as GONE. */
const ABSENT = "return 99 - 1;";

const RECORD = {
  verified: "2026-01-01",
  open: 0,
  equivalent: 0,
  unmounted: 0,
  unreachable: 0,
  closed: 2,
  gone: 0,
  refused: 0,
  survivors: [
    { rel: "lib.mjs", line: 2, occ: 0, from: PRESENT, to: "return 41 + 2;", status: "closed", note: "present" },
    { rel: "lib.mjs", line: 9, occ: 0, from: ABSENT, to: "return 99 - 0;", status: "closed", note: "absent" },
  ],
};

/**
 * A repository the tool can treat as `ROOT`: a `package.json` (it reads `--test-timeout` from the
 * test script), one source file, one test that pins it, and a record.
 */
function withScratchRepo<T>(record: unknown, fn: (dir: string, recordPath: string) => T): T {
  const dir = mkdtempSync(join(REPO, "node_modules", ".mutation-sweep-cli-"));
  try {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ type: "module", scripts: { test: "node --test --test-timeout=60000" } }, null, 2),
    );
    writeFileSync(join(dir, "lib.mjs"), `export function answer() {\n  ${PRESENT}\n}\n`);
    mkdirSync(join(dir, "src"));
    writeFileSync(
      join(dir, "src", "lib.test.ts"),
      [
        `import { test } from "node:test";`,
        `import assert from "node:assert/strict";`,
        `import { answer } from "../lib.mjs";`,
        `test("answer is 42", () => { assert.equal(answer(), 42); });`,
        ``,
      ].join("\n"),
    );
    const recordPath = join(dir, "record.json");
    writeFileSync(recordPath, JSON.stringify(record, null, 2) + "\n");
    return fn(dir, recordPath);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Run the tool as a program from `cwd`. ⛔ `NODE_TEST_CONTEXT` is stripped for the same reason
 * `runRunner` strips it — inherited, a nested `node --test` runs nothing and exits 0 — and
 * `EXCLUDE`/`CAP`/`SLICE` so a variable left in a shell cannot retarget it.
 */
function runTool(cwd: string, args: string[]) {
  const env = { ...process.env };
  for (const k of ["NODE_TEST_CONTEXT", "EXCLUDE", "CAP", "SLICE"]) delete env[k];
  const r = spawnSync("node", [TOOL, ...args], { cwd, encoding: "utf8", env, timeout: 120_000 });
  return { status: r.status, out: `${r.stdout ?? ""}\n${r.stderr ?? ""}` };
}

test("⛔⛔ --verify RE-CHECKS THE RECORD — it does not recount it, and it does not sweep", () => {
  /*
   * ⚠ The dispatch inverted either way sends `--verify` somewhere else: `!== "recount"` recounts the
   * record (running nothing and printing nothing about survivors), `!== "verify"` falls through to
   * `sweep(undefined)`. Both are caught by requiring what ONLY `verify()` prints.
   */
  withScratchRepo(RECORD, (dir, recordPath) => {
    const before = readFileSync(recordPath, "utf8");
    const r = runTool(dir, ["--verify", "record.json"]);
    assert.equal(r.status, 0, `--verify must succeed on a green scratch repo. output:\n${r.out}`);
    assert.match(r.out, /re-checking 2 recorded survivors against the current suite/, `⛔ --verify did not run verify(). output:\n${r.out}`);
    assert.match(r.out, /baseline: green/, "and it ran its baseline first");
    assert.match(r.out, /not written back — pass --stamp/, "and with no --stamp it says it wrote nothing");
    assert.equal(readFileSync(recordPath, "utf8"), before, "⛔ a --verify with no --stamp rewrote the record");
  });
});

test("⛔⛔ --verify RETIRES THE ROW WHOSE LINE IS GONE, AND ONLY THAT ONE", () => {
  /*
   * ⛔ `at0.kind === "gone"` inverted files every row whose line is STILL THERE as gone, and sends
   * the row that really is gone on into a trial with no index. Pinned both ways: the absent row is
   * named GONE, the present row is re-tested and stays closed (its mutant `41 + 2` breaks the
   * scratch test, so it is a real kill, not a default).
   */
  withScratchRepo(RECORD, (dir) => {
    const r = runTool(dir, ["--verify", "record.json"]);
    assert.equal(r.status, 0, `--verify must succeed. output:\n${r.out}`);
    const goneLines = r.out.split("\n").filter((l) => /^\d+\/\d+ GONE /.test(l));
    assert.equal(goneLines.length, 1, `exactly one row is gone. output:\n${r.out}`);
    assert.match(goneLines[0], /return 99 - 1;/, "⛔ and it is the row whose line is absent");
    assert.ok(!goneLines[0].includes(PRESENT), "⛔ the row whose line is present was retired");
    assert.match(
      r.out,
      /=== 0 STILL OPEN, 0 equivalent, 1 closed, 1 no longer locatable, 0 refused by a gate ===/,
      `⛔ the present row must be re-tested and closed, the absent one retired. output:\n${r.out}`,
    );
  });
});

test("⛔⛔ --recount RECOUNTS AND RUNS NOTHING — no baseline, no sweep", () => {
  /*
   * ⚠ `plan.command === "recount"` inverted sends `--recount` to `sweep(undefined)`, which starts
   * the baseline suite and then dies on the missing target list. From the repo root that recursed;
   * from here it fails at once. The header is deliberately WRONG going in, so a recount that
   * happened is visible in the file.
   */
  const wrong = { ...RECORD, closed: 7, survivors: [RECORD.survivors[0]] };
  withScratchRepo(wrong, (dir, recordPath) => {
    const r = runTool(dir, ["--recount", "record.json"]);
    assert.equal(r.status, 0, `--recount must succeed. output:\n${r.out}`);
    assert.doesNotMatch(r.out, /baseline/i, "⛔ --recount ran a suite — it promises to run nothing");
    const after = JSON.parse(readFileSync(recordPath, "utf8")) as { closed: number; verified: string };
    assert.equal(after.closed, 1, "⛔ the header was not recomputed from the rows");
    assert.equal(after.verified, "2026-01-01", "and `verified` is left alone — a recount measures nothing");
  });
});
