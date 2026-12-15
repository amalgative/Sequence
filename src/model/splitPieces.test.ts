/**
 * A split task's bar as pieces and gaps — `model/splitPieces.ts`, the geometry the screen Gantt and
 * the plotter share. Pinned by the 0.6.5 mutation sweep: ONE pause (two pieces) is a split, each
 * piece keeps the pause before it, and each gap runs from the end of one piece to the start of the next.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitGaps, splitPieces } from "./splitPieces";

type Seg = { from: number; to: number; splitIndex?: number };
const span = (s: Seg) => ({ x: s.from * 10, width: (s.to - s.from + 1) * 10 });
const segs = (...s: Seg[]): Seg[] => s;

test("one pause is two pieces; the first carries no pause index, the second the index of the pause before it", () => {
  const pieces = splitPieces(segs({ from: 0, to: 2 }, { from: 5, to: 6, splitIndex: 0 }), span);
  assert.deepEqual(pieces, [
    { x: 0, width: 30 },
    { x: 50, width: 20, splitIndex: 0 },
  ]);
  assert.equal(splitPieces(segs({ from: 0, to: 2 }), span), null, "one segment: the bar is drawn whole");
  assert.equal(splitPieces(undefined, span), null);
});

test("the gaps run from the end of each piece to the start of the next, and carry that pause's index", () => {
  const pieces = splitPieces(segs({ from: 0, to: 2 }, { from: 5, to: 6, splitIndex: 0 }, { from: 9, to: 9, splitIndex: 1 }), span)!;
  assert.deepEqual(splitGaps(pieces), [
    { x: 30, width: 20, splitIndex: 0 },
    { x: 70, width: 20, splitIndex: 1 },
  ]);
  // Touching pieces (a pause too short to see at this zoom) leave a gap of nothing, never a negative one.
  assert.deepEqual(splitGaps([{ x: 0, width: 30 }, { x: 25, width: 10, splitIndex: 0 }]), [{ x: 30, width: 0, splitIndex: 0 }]);
});
