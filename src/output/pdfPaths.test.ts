/**
 * The PDF's path emission — the ops that draw a line on a client's drawing.
 *
 * ⚠⚠ **FOUND BY MUTATION, 2026-08-31.** A sweep of 50 changes across the output
 * pipeline left **20 alive**, and this one is the sharpest: inverting
 * `polygonPath`'s empty check —
 *
 *     if (points.length === 0) return "";     →     if (points.length !== 0)
 *
 * — makes **every polyline and polygon emit nothing at all** while an empty one
 * walks into `points[0]` instead. The whole suite stayed green. Nothing asserts
 * that a line with points produces a path.
 *
 * ⚠ This is the output a client receives. §17.2's promise and `publish.link`
 * both serve the PDF, and a drawing missing its logic lines still opens.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { pagesToPdf } from "./pdf";
import type { DrawOp, PlottedPage } from "./draw";

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

/** A bare A4 page carrying just the ops under test. */
const page = (ops: DrawOp[]): PlottedPage => ({
  widthMm: 210,
  heightMm: 297,
  widthPx: 595,
  heightPx: 842,
  bleedPx: 0,
  ops,
  index: 0,
  total: 1,
});

test("⛔⛔ A POLYLINE EMITS A PATH — a moveto and one lineto per further point", () => {
  const pdf = text(
    pagesToPdf([
      page([
        {
          // ⚠ `op`, not `kind`. The first version wrote `kind` and cast the
          // literal `as DrawOp`, which silenced the very error that would have
          // said so — a cast is a claim rather than a check.
          op: "polyline",
          points: [
            [10, 10],
            [50, 10],
            [50, 80],
          ],
          stroke: "#000000",
          strokeWidth: 1,
        },
      ]),
    ]),
  );
  // ⚠ `m` is moveto and `l` is lineto in PDF's content-stream operators. Three
  // points is one moveto and two linetos, and the stroke that finishes them.
  const moves = [...pdf.matchAll(/^\s*[\d.-]+ [\d.-]+ m$/gm)].length;
  const lines = [...pdf.matchAll(/^\s*[\d.-]+ [\d.-]+ l$/gm)].length;
  assert.equal(moves, 1, `expected one moveto, found ${moves} — the path was not emitted`);
  assert.equal(lines, 2, `expected two linetos, found ${lines}`);
  assert.match(pdf, /\bS\b/, "the path was never stroked");
});

test("⚠⚠ AN EMPTY POLYLINE DRAWS NOTHING, and does not reach for a first point", () => {
  // ⚠ The other half of the same guard: with the condition inverted this is the
  // case that walks into `points[0]` on an empty array.
  const pdf = text(pagesToPdf([page([{ op: "polyline", points: [], stroke: "#000000" }])]));
  assert.equal([...pdf.matchAll(/^\s*[\d.-]+ [\d.-]+ m$/gm)].length, 0, "an empty polyline emitted a path");
  assert.ok(pdf.startsWith("%PDF-1.4\n"), "the document did not survive an empty polyline");
});
