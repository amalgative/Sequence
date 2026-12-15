/**
 * The Splits cell — `./splitCell.ts`. Reading, writing and normalising a row's pauses (§4.2).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeSplit, formatSplits, normalizeSplits, readSplits } from "./splitCell";

test("an empty cell is no pauses; a typed list reads, in order, with or without units", () => {
  assert.deepEqual(readSplits(""), { splits: [] });
  assert.deepEqual(readSplits(null), { splits: [] });
  assert.deepEqual(readSplits("1d after 7d, 2d after 3d"), { splits: [{ after: 3, days: 2 }, { after: 7, days: 1 }] });
  assert.deepEqual(readSplits("2 after 3; 1ed AFTER 5ed"), { splits: [{ after: 3, days: 2 }, { after: 5, days: 1 }] });
  // Pinned by the 0.6.5 mutation sweep: an empty part between separators — a trailing comma, a
  // doubled semicolon — is nothing, not an unreadable pause.
  assert.deepEqual(readSplits("2d after 3d, "), { splits: [{ after: 3, days: 2 }] });
  assert.deepEqual(readSplits("2d after 3d;; 1d after 5d"), { splits: [{ after: 3, days: 2 }, { after: 5, days: 1 }] });
});

test("⚠ text that does not read is an ERROR, not 'no pauses' — a typo must not close a planned gap", () => {
  const bad = readSplits("2d after soon");
  assert.ok("error" in bad && /"2d after soon" is not a pause/.test(bad.error), JSON.stringify(bad));
  const zero = readSplits("0d after 3d");
  assert.ok("error" in zero && /at least one day/.test(zero.error), JSON.stringify(zero));
  const atStart = readSplits("2d after 0d");
  assert.ok("error" in atStart, "a pause before any work is a later start, not a pause");
  assert.ok("error" in readSplits(5), "a number is not a list of pauses");
  // Control: the well-formed neighbour of each reads.
  assert.deepEqual(readSplits("1d after 1d"), { splits: [{ after: 1, days: 1 }] });
});

test("two pauses at the same point MERGE into one longer pause; non-whole or sub-one-day entries are dropped", () => {
  assert.deepEqual(normalizeSplits([{ after: 3, days: 1 }, { after: 3, days: 2 }, { after: 1, days: 1 }]), [
    { after: 1, days: 1 },
    { after: 3, days: 3 },
  ]);
  assert.deepEqual(normalizeSplits([{ after: 2, days: 0 }, { after: 0, days: 2 }, { after: 1.5, days: 1 }, { after: 2, days: 1.5 }]), []);
});

test("the canonical text round-trips, with `ed` on an elapsed row", () => {
  const splits = [{ after: 7, days: 1 }, { after: 3, days: 2 }];
  assert.equal(formatSplits(splits), "2d after 3d, 1d after 7d");
  assert.equal(formatSplits(splits, true), "2ed after 3ed, 1ed after 7ed");
  assert.deepEqual(readSplits(formatSplits(splits, true)), { splits: normalizeSplits(splits) });
  assert.equal(formatSplits([]), "");
});

test("a pause in words, for a notice — the unit said plainly", () => {
  assert.equal(describeSplit({ after: 3, days: 2 }), "a 2-day pause after 3 days of work");
  assert.equal(describeSplit({ after: 1, days: 1 }, true), "a 1-calendar-day pause after 1 day of work");
});
