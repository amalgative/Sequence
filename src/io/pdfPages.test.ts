/**
 * §6.6's PDF pages, through the REAL pdf.js — the same legacy build the app ships, loaded straight
 * from `node_modules` rather than through `pdfjsLoader.ts` (whose `?url` worker import is Vite's).
 *
 * The PDF is one this repository WRITES (`output/pdf.ts`): two pages, a black square on page 1 and
 * a black square in a different place on page 2 — so "the chosen page was rendered" is a pixel
 * reading, not a page count.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { pagesToPdf } from "../output/pdf";
import type { PlottedPage } from "../output/draw";
import { PdfPageError, pdfPageCount, renderPdfPage, type PdfjsLike } from "./pdfPages";

const here = dirname(fileURLToPath(import.meta.url));

async function realPdfjs(): Promise<PdfjsLike> {
  const m = await import("pdfjs-dist/legacy/build/pdf.mjs");
  (m as unknown as { GlobalWorkerOptions: { workerSrc: string } }).GlobalWorkerOptions.workerSrc = new URL(
    "../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    import.meta.url,
  ).href;
  return m as unknown as PdfjsLike;
}

/** A 200 × 100 px page with a black square at `x`, and nothing else. */
const page = (index: number, x: number): PlottedPage => ({
  index,
  total: 2,
  widthPx: 200,
  heightPx: 100,
  widthMm: 52.9,
  heightMm: 26.5,
  bleedPx: 0,
  // ⚠ NO background rectangle: the page is empty except for its square, so "rendered onto white"
  //   is the renderer's doing — a fixture that painted its own white could not tell.
  ops: [{ op: "rect", x, y: 25, w: 50, h: 50, fill: "#000000" }],
});
const PDF = pagesToPdf([page(1, 10), page(2, 140)]);

test("⛔ pdf.js counts the pages of a real PDF", async () => {
  assert.equal(await pdfPageCount(await realPdfjs(), PDF), 2);
});

test("⛔⛔ the CHOSEN page is the one rendered — onto white, at the long edge asked for", async (t) => {
  let canvasLib: { createCanvas: (w: number, h: number) => { getContext: (k: "2d") => { getImageData: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray } } } };
  try {
    canvasLib = (await import("@napi-rs/canvas")) as never;
  } catch {
    // ⚠ Said, not silent: a skip here is counted in `# skipped` and must be reported.
    t.skip("@napi-rs/canvas is not installed here — pdf.js's optional Node canvas");
    return;
  }
  const pdfjs = await realPdfjs();
  const make = (w: number, h: number) => {
    const canvas = canvasLib.createCanvas(w, h);
    return { canvas, context: canvas.getContext("2d") };
  };
  const ink = (c: unknown, x: number, y: number) => {
    const d = (c as ReturnType<typeof canvasLib.createCanvas>).getContext("2d").getImageData(x, y, 1, 1).data;
    return d[0] + d[1] + d[2];
  };
  const one = await renderPdfPage(pdfjs, PDF, 1, 400, make);
  const two = await renderPdfPage(pdfjs, PDF, 2, 400, make);
  assert.equal(one.pages, 2);
  assert.equal(Math.max(one.width, one.height), 400, "not rendered at the long edge asked for");
  assert.equal(one.width, 400);
  assert.equal(one.height, 200);
  // Page 1's square is on the left (x 10–60 of 200 → 20–120 at 400); page 2's on the right (280–380).
  assert.ok(ink(one.canvas, 70, 100) < 60, "page 1: its square is not where page 1 draws it");
  assert.ok(ink(one.canvas, 330, 100) > 700, "page 1: ink where only page 2 has any");
  assert.ok(ink(two.canvas, 330, 100) < 60, "page 2 was not the page rendered");
  assert.ok(ink(two.canvas, 70, 100) > 700);
  // Onto WHITE: an empty corner is white, not transparent black.
  assert.ok(ink(one.canvas, 2, 2) > 700, "the page background is not white");
});

test("⚠ a page that does not exist is refused by number, and the bytes the caller holds survive", async () => {
  const pdfjs = await realPdfjs();
  const bytes = PDF.slice();
  await assert.rejects(renderPdfPage(pdfjs, bytes, 3, 100, () => ({ canvas: null, context: null })), (e: unknown) => e instanceof PdfPageError && /has 2 pages; there is no page 3/.test((e as Error).message));
  // ⚠ pdf.js transfers the buffer to its worker; `pdfPages.ts` hands it a COPY.
  assert.equal(bytes.length, PDF.length, "the caller's PDF bytes were detached");
  assert.equal(await pdfPageCount(pdfjs, bytes), 2, "the same bytes cannot be read a second time");
});

test("⛔⛔ nothing imports the pdf.js loader STATICALLY — it would fold pdf.js into every launch", () => {
  const src = join(here, "..");
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(d, e.name)] : []));
  const files = walk(src);
  const statics = files.filter((f) => /^\s*import\s[^;]*from\s+["'][^"']*pdfjsLoader["']/m.test(readFileSync(f, "utf8"))).map((f) => relative(src, f));
  assert.deepEqual(statics, [], "a static import of pdfjsLoader — use `await import(...)`");
  const direct = files.filter((f) => !f.endsWith("pdfjsLoader.ts") && !f.endsWith(".test.ts") && /from\s+["']pdfjs-dist/.test(readFileSync(f, "utf8"))).map((f) => relative(src, f));
  assert.deepEqual(direct, [], "pdfjs-dist imported outside the loader");
  // The control: the dynamic import this guards IS there, so the scan is looking at real code.
  assert.ok(files.some((f) => /await import\(["']\.\.\/io\/pdfjsLoader["']\)/.test(readFileSync(f, "utf8"))), "control: no dynamic import of the loader found");
});
