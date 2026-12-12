import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * ⛔⛔ **THE RECORD MUST NOT SILENTLY DROP WHAT IT DOES NOT RECOGNISE.**
 *
 * `writeRecord` rebuilt `MUTATION_SURVIVORS.json` from scratch as
 * `{ verified, ...tally, survivors }`, so **any key added to the record by hand was DESTROYED by
 * the next `--recount` or `--verify`** — with no error, and not at the moment it was written but on
 * some later run. That is the worst possible shape for a data loss: the thing that removes it is
 * not the thing that looks wrong.
 *
 * ## ⚠⚠ Why anything needed to be added at all
 *
 * A killed mutant leaves NO ROW, so a file swept to zero survivors carries nothing — and the
 * coverage remainder is computed as *"files carrying no rows"*. **A fully covered file is therefore
 * indistinguishable from one nobody has touched.** Measured 2026-09-09: `src/sync/diff.ts` was
 * picked for a sweep BECAUSE it looked like untouched ground, and came back 12 mutants / 12 killed
 * / 0 survivors. `sweptClean` is where that fact now lives, and this file is what stops the next
 * refactor of `writeRecord` quietly eating it again.
 *
 * ⚠ Driven through the REAL CLI on a scratch record, not by importing an internal: the defect was
 * in what the tool WRITES, and only running it can show that.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const TOOL = join(REPO, "tools", "mutation-sweep.mjs");

/** ⚠ Under `node_modules/`, never the repo root — `fixtureIsolation.test.ts` enforces it. */
function withScratchRecord(record: unknown, run: (path: string) => void): unknown {
  const dir = mkdtempSync(join(REPO, "node_modules", ".mutation-record-"));
  try {
    const path = join(dir, "record.json");
    writeFileSync(path, JSON.stringify(record, null, 2) + "\n");
    run(path);
    return JSON.parse(readFileSync(path, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const recount = (path: string) => {
  const r = spawnSync("node", [TOOL, "--recount", path], { cwd: REPO, encoding: "utf8" });
  assert.equal(r.status, 0, `--recount must succeed. output:\n${r.stdout}\n${r.stderr}`);
};

/** ⚠ One real-shaped row, so the tally has something to count and the write path is the live one. */
const ROW = {
  status: "closed",
  rel: "src/model/duration.ts",
  line: 1,
  occ: 0,
  from: "x",
  to: "y",
  note: "a row, so the header is not counting zero of everything",
};

test("⛔⛔ --recount PRESERVES sweptClean — the key the old writeRecord destroyed", () => {
  const after = withScratchRecord(
    { verified: "2026-09-09", closed: 1, survivors: [ROW], sweptClean: { "src/sync/diff.ts": "2026-09-09" } },
    recount,
  ) as { sweptClean?: Record<string, string>; survivors: unknown[] };

  assert.deepEqual(
    after.sweptClean,
    { "src/sync/diff.ts": "2026-09-09" },
    "a recount dropped sweptClean — a file swept to zero survivors is now invisible again",
  );
  assert.equal(after.survivors.length, 1, "the rows must survive the round trip too");
});

test("⚠ a record with NO sweptClean does not grow an empty one", () => {
  // ⚠ Byte-for-byte stability matters: the record is committed, and a key appearing from nowhere
  // would put a spurious diff in front of whoever reviews the next sweep.
  const after = withScratchRecord({ verified: "2026-09-09", closed: 1, survivors: [ROW] }, recount) as Record<
    string,
    unknown
  >;
  assert.ok(!("sweptClean" in after), "an empty sweptClean was invented where the record had none");
});

test("⚠⚠ the header still refuses to disagree with the rows — sweptClean changes nothing about that", () => {
  // ⚠ The guard this record leans on hardest must not have been weakened by threading a new key
  // through the same function. An unknown status must still throw rather than be written.
  const dir = mkdtempSync(join(REPO, "node_modules", ".mutation-record-"));
  try {
    const path = join(dir, "record.json");
    writeFileSync(
      path,
      JSON.stringify({ verified: "2026-09-09", survivors: [{ ...ROW, status: "notAStatus" }] }, null, 2),
    );
    const r = spawnSync("node", [TOOL, "--recount", path], { cwd: REPO, encoding: "utf8" });
    assert.notEqual(r.status, 0, "an unknown status must still be refused");
    assert.match(`${r.stdout}${r.stderr}`, /unknown status/i, "and it must say so by name");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* -- 2026-09-17 ------------------------------------------------------------- */

/**
 * ⛔⛔ THE SAME DEFECT AS `sweptClean`, ONE KEY OVER — and the fix above did not
 * generalise, because it named the key it was rescuing.
 *
 * `writeRecord` built the header from a FIXED key set and wrote it over whatever
 * was there, so ANY top-level field the record had grown that the writer had not
 * heard of was deleted without a word. Measured today: `--recount` dropped
 * `sweptCleanNote`, the paragraph recording why `sweptClean` had been emptied —
 * the four entries came from a window in which the sweep's baseline was red and
 * every mutant therefore came back killed.
 *
 * ▶ The asymmetry is why this is tested rather than remembered. A wrong COUNT is
 * loud: the next tool to read the record disagrees with it. A deleted
 * EXPLANATION is silent — the file stays valid, every consumer keeps working, and
 * the only casualty is the reason somebody wrote down for whoever came next.
 */
test("⛔⛔ --recount CARRIES FORWARD a field the writer has never heard of", () => {
  const note = "EMPTIED 2026-09-17 — every entry came from a red baseline, so re-sweep before re-adding.";
  const after = withScratchRecord(
    // ⚠ `closed: 7` is DELIBERATELY WRONG for one closed row — otherwise the control
    // below passes against a writer that copied the header across instead of counting it.
    { verified: "2026-09-09", closed: 7, survivors: [ROW], sweptCleanNote: note, someLaterField: { a: 1 } },
    recount,
  ) as Record<string, unknown>;

  assert.equal(after.sweptCleanNote, note, "⛔ the explanation was deleted by a command that runs nothing");
  assert.deepEqual(
    after.someLaterField,
    { a: 1 },
    "⚠ and it must hold for a key invented AFTER this test — otherwise the fix is one rescue, not a rule",
  );
  // ⚠ The control: carrying unowned keys must not stop the header being RECOMPUTED,
  // which is the one thing --recount exists to do.
  assert.equal(after.closed, 1, "the header still comes from the rows, not from the file it read");
  assert.equal(after.open, 0, "and every other status is counted at zero rather than left out");
});

test("⛔ AN EMPTY sweptClean IS NOT WRITTEN — the boundary `undefined` cannot reach", () => {
  /*
   * ⚠⚠ The guard is `sweptClean && Object.keys(sweptClean).length > 0`, and the
   * test above passes NO sweptClean at all — so the `&&` short-circuits and the
   * length comparison is never evaluated. As `>= 0` an EMPTY map is written into
   * the header, which breaks the byte-for-byte rule the guard exists for and puts
   * a spurious `"sweptClean": {}` in front of whoever reviews the next sweep.
   * ⛔ Found by the 2026-09-18 self-sweep, in the writer this file is about.
   */
  const after = withScratchRecord(
    { verified: "2026-09-09", closed: 1, survivors: [ROW], sweptClean: {} },
    recount,
  ) as Record<string, unknown>;
  assert.ok(!("sweptClean" in after), "⛔ an EMPTY sweptClean was written into the header");

  // ⚠ The control: a non-empty one still survives, or this would pass against a
  // writer that dropped sweptClean altogether.
  const kept = withScratchRecord(
    { verified: "2026-09-09", closed: 1, survivors: [ROW], sweptClean: { "a.ts": "2026-09-18" } },
    recount,
  ) as Record<string, unknown>;
  assert.deepEqual(kept.sweptClean, { "a.ts": "2026-09-18" });
});

test("⚠ a carried field never shadows one the writer owns", () => {
  /**
   * ⚠⚠ The rescue reads the file it is about to OVERWRITE, so a stale `closed: 99`
   * sitting in that file must lose to the freshly counted header.
   *
   * ⛔ **And the thing that decides it is NOT the spread order** — which is what
   * this test was first written to pin, and could not. Reversing the spread to
   * `{ ...carried, ...head }` leaves every assertion here passing, because
   * `owned` has already filtered `closed` out of `carried` and there is nothing
   * left to shadow with. **The filter is the guard; the spread order is a
   * consequence.** ▶ Said here rather than left implied, because a test whose
   * comment names the wrong mechanism is how a real guard gets deleted later by
   * somebody who checked the test still passed.
   */
  const after = withScratchRecord(
    { verified: "2026-09-09", closed: 99, open: 99, survivors: [ROW] },
    recount,
  ) as Record<string, unknown>;
  assert.equal(after.closed, 1, "⛔ a stale count in the file beat the count from the rows");
  assert.equal(after.open, 0);
});
