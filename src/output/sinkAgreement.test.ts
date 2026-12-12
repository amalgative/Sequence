/**
 * **The two backends must place the same op in the same place.**
 *
 * ⚠⚠ **Written 2026-08-24, the day a DOUBLE COORDINATE TRANSFORM in `pdf.ts`
 * was found by RASTERISING a page and looking at it.** Every text run in every
 * exported PDF had been misplaced since §12.7's angled headers landed: shapes
 * were correct and only text moved, so no grep saw it, and `pdf.test.ts`'s
 * y-flip test was green throughout because it asserted only that SOMETHING
 * reached the top of the page — an assertion **true in both states**.
 *
 * ⚠⚠ **THE SPLIT THAT MADE THIS TEST SMALL: there are TWO placement backends,
 * not four.** `plan.md` D2 and this repo's handoff both describe `plot.ts` as
 * feeding four sinks — `pdf`, `svg`, `png` and `draw`. That is a COUNT of
 * modules, and the split by *what actually reads `page.ops`* says two:
 *
 *   · `svg.ts`  — `opToSvg`
 *   · `pdf.ts`  — `opToPdf`
 *
 * `png.ts` calls `pageToSvg` and rasterises the result through an `<img>`;
 * `ui/OutputPreview.tsx` embeds `pageToSvg` output directly; the conductor's
 * document export calls `pagesToSvg`. **All three are DOWNSTREAM of `svg.ts`
 * and cannot disagree with it about position.** `draw.ts` is the display-list
 * vocabulary, not a sink at all. So one comparison covers the whole surface.
 *
 * ⚠ Keep that in mind before adding a third backend: this file is the place
 * that would have to grow, and a sink that renders VIA another one does not
 * belong here — it has nothing of its own to disagree with.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { pageToSvg } from "./svg";
import { pagesToPdf } from "./pdf";
import type { DrawOp, PlottedPage } from "./draw";

const MM_PER_INCH = 25.4;
const PT_PER_INCH = 72;

/**
 * ⚠⚠ **A pixel is deliberately HALF a point here.**
 *
 * `pdf.test.ts`'s bare fixture is A4 at 595×842px for 595.28×841.89pt, where
 * `k` is **1.0004** — so a transform applied TWICE is invisible in x, and the
 * defect this file exists for could hide in the fixture most likely to be
 * reached for when looking for it. A `k` far from 1 makes a squared `k` obvious.
 */
const page = (ops: DrawOp[]): PlottedPage => ({
  widthMm: 210,
  heightMm: 297,
  widthPx: 1190,
  heightPx: 1684,
  bleedPx: 0,
  ops,
  index: 0,
  total: 1,
});

const K = ((210 / MM_PER_INCH) * PT_PER_INCH) / 1190;
const HEIGHT_PT = (297 / MM_PER_INCH) * PT_PER_INCH;

/** Both backends reduced to one space: points, measured from the TOP-LEFT. */
const fromSvg = (xPx: number, yPx: number) => ({ x: xPx * K, y: yPx * K });
const fromPdf = (xPt: number, yPt: number) => ({ x: xPt, y: HEIGHT_PT - yPt });

const pdfText = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

test("⚠⚠ TEXT lands in the same physical place in both backends", () => {
  /**
   * ⚠ No `anchor` and no `baseline`, so neither backend applies an adjustment
   * and the two are directly comparable. The adjustments are each backend's own
   * business; WHERE THE OP ASKED TO GO is not.
   */
  const ops: DrawOp[] = [
    { op: "text", x: 400, y: 200, text: "north west", size: 10, family: "Helvetica", fill: "#000000" },
    { op: "text", x: 900, y: 1500, text: "south east", size: 10, family: "Helvetica", fill: "#000000" },
  ];
  const svg = pageToSvg(page(ops));
  const pdf = pdfText(pagesToPdf([page(ops)]));

  const svgHits = [...svg.matchAll(/<text[^>]*\sx="([\d.-]+)"\s+y="([\d.-]+)"/g)];
  const pdfHits = [...pdf.matchAll(/([\d.-]+) ([\d.-]+) Td/g)];
  assert.equal(svgHits.length, 2, "the SVG did not emit both text ops");
  assert.equal(pdfHits.length, 2, "the PDF did not emit both text ops");

  for (let i = 0; i < 2; i++) {
    const s = fromSvg(Number(svgHits[i]![1]), Number(svgHits[i]![2]));
    const p = fromPdf(Number(pdfHits[i]![1]), Number(pdfHits[i]![2]));
    assert.ok(
      Math.abs(s.x - p.x) < 0.5,
      `text ${i}: svg puts x at ${s.x}pt, pdf at ${p.x}pt — the backends disagree`,
    );
    assert.ok(
      Math.abs(s.y - p.y) < 0.5,
      `text ${i}: svg puts y at ${s.y}pt from the top, pdf at ${p.y}pt — the backends disagree`,
    );
  }
});

test("⚠ a RECT lands in the same physical place in both backends", () => {
  /**
   * The control for the text case above: rects were always correct, so if this
   * one ever fails the fault is in the comparison, not in a backend.
   *
   * ⚠⚠ **VERIFIED against the pre-fix commit** (`git show a8144d7^:src/output/pdf.ts`
   * swapped in): the text test FAILS there — *"svg puts x at 200.09pt, pdf at
   * 100.09pt"* — and **this rect test still PASSES.** That is what makes the
   * result mean something: the comparison isolates the text path rather than
   * failing everything the moment a backend changes.
   */
  const ops: DrawOp[] = [{ op: "rect", x: 400, y: 200, w: 100, h: 50, fill: "#ff0000" }];
  const svg = pageToSvg(page(ops));
  const pdf = pdfText(pagesToPdf([page(ops)]));

  const s0 = /<rect[^>]*\sx="([\d.-]+)"\s+y="([\d.-]+)"/.exec(svg);
  assert.ok(s0, "no rect in the SVG");
  // ⚠ PDF's `re` takes the BOTTOM-left corner, so the op's top edge is y + h.
  const p0 = [...pdf.matchAll(/([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re/g)].find(
    (m) => Number(m[3]) > 40 && Number(m[3]) < 60,
  );
  assert.ok(p0, "no rect of the expected width in the PDF");

  const s = fromSvg(Number(s0![1]), Number(s0![2]));
  const p = fromPdf(Number(p0![1]), Number(p0![2]) + Number(p0![4]));
  assert.ok(Math.abs(s.x - p.x) < 0.5, `rect x: svg ${s.x}pt vs pdf ${p.x}pt`);
  assert.ok(Math.abs(s.y - p.y) < 0.5, `rect y: svg ${s.y}pt vs pdf ${p.y}pt`);
});

test("⚠ the comparison can FAIL — it is calibrated against a known displacement", () => {
  /**
   * ⚠⚠ **A comparison that has never failed is not evidence.** Every sweep in
   * this repo must re-find a known positive first; here the positive is
   * synthetic and exact — one op moved by a known amount must be caught.
   *
   * ⚠ It also fails against the pre-fix commit, for the honest reason: the two
   * backends genuinely disagreed there, so a displacement measured BETWEEN them
   * is not `60 × K`. This calibrates the comparison; it does not diagnose.
   */
  const at = (y: number): DrawOp[] => [
    { op: "text", x: 400, y, text: "probe", size: 10, family: "Helvetica", fill: "#000000" },
  ];
  const svgY = Number(/<text[^>]*\sy="([\d.-]+)"/.exec(pageToSvg(page(at(200))))![1]);
  const pdfMoved = pdfText(pagesToPdf([page(at(260))]));
  const p = fromPdf(0, Number(/([\d.-]+) ([\d.-]+) Td/.exec(pdfMoved)![2]));
  const s = fromSvg(0, svgY);
  const gap = Math.abs(s.y - p.y);
  assert.ok(gap > 0.5, `a 60px displacement produced a ${gap}pt gap — the comparison is blind`);
  assert.ok(
    Math.abs(gap - 60 * K) < 0.5,
    `a 60px displacement should read as ${60 * K}pt, read as ${gap}pt`,
  );
});
