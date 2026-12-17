import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { createTemplate, shippedTemplates } from "./template";
import { plot } from "./plot";
import { pagesToPdf, pdfString, rgb, textRuns } from "./pdf";
import { pageToSvg } from "./svg";
import { circleFillOps, fillOps, polygonFillOps, type DrawOp, type PlottedPage, type TextOp } from "./draw";
import { deflateSync, crc32 } from "node:zlib";
import { bytesToImageSrc, encodePng } from "./image";
import { parseFont, glyphRun, subsetFont, type ParsedFont } from "./font";
import { fontLibrary } from "./fontLibrary";

const sheet = demoSheet();
const result = scheduleSheet(sheet)!;

function samplePages(mutate: (t: ReturnType<typeof createTemplate>) => void = () => {}): PlottedPage[] {
  const t = createTemplate("PDF");
  t.showTitleBlock = true;
  t.title = "M&E first fix — 50% (phase 2)";
  mutate(t);
  return plot({ template: t, sheet, result, dataDate: "2026-01-12" }).pages;
}

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

/** A bare A4 page carrying just the ops under test. */
const page = (ops: DrawOp[]): PlottedPage => ({
  widthMm: 210,
  heightMm: 297,
  widthPx: 595,
  heightPx: 842,
  // ⚠ An untrimmed fixture. `bleedPx` is REQUIRED rather than optional so every
  // construction site says which it is — an absent one reads as 0 and silently
  // put the trim box at NaN in the first version of the trim-mark test.
  bleedPx: 0,
  ops,
  // ⚠ A single page: `index`/`total` are what a footer reads.
  index: 0,
  total: 1,
});

/**
 * Every `N 0 obj … endobj` body in the file, keyed by object number.
 *
 * ⚠⚠ **This exists so a reference can be DEREFERENCED, and nothing weaker can
 * see the bug it was built for.** `pdf.ts` writes every object through
 * `put(num, body)` → `objects[num - 1] = body`; the mutant `objects[num]` shifts
 * the WHOLE document up by one, and `${objects[i] ?? "<< >>"}` in the serialiser
 * fills the hole it leaves with a valid empty dictionary. **The file stays
 * structurally perfect** — objects are still numbered 1..n consecutively, the
 * xref header still counts them, the trailer `/Size` still agrees, and every
 * offset still lands on its own `N 0 obj` because the offsets are written by the
 * same loop that writes the bodies. `CATALOG` is the constant 1 under both
 * readings, so `/Root 1 0 R` is unchanged TEXT pointing at an empty dictionary,
 * and no reader opens the file. **Only following a reference and reading what is
 * actually THERE can tell the two apart.**
 *
 * ⚠ The scan anchor is the same `\n`-prefixed `N 0 obj\n` the xref test uses, so
 * a stray one inside a stream shows up there as a gap or a repeat rather than
 * silently answering a lookup here.
 */
function objectBodies(pdf: string): Map<number, string> {
  const bodies = new Map<number, string>();
  const re = /(?<=\n)(\d+) 0 obj\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pdf))) {
    const start = m.index + m[0].length;
    const end = pdf.indexOf("\nendobj\n", start);
    assert.ok(end > 0, `object ${m[1]} is never closed`);
    bodies.set(Number(m[1]), pdf.slice(start, end));
  }
  return bodies;
}

/** Follow one `N 0 R` out of `dict` and hand back the body it points AT. */
function deref(bodies: Map<number, string>, dict: string, ref: RegExp, what: string): string {
  const m = ref.exec(dict);
  assert.ok(m, `${what}: no ${ref} in ${JSON.stringify(dict.slice(0, 160))}`);
  const body = bodies.get(Number(m![1]));
  assert.ok(
    body !== undefined,
    `${what}: names object ${m![1]}, which the file does not contain`,
  );
  return body!;
}

/**
 * The content stream of a one-page document, reached THROUGH the page object's
 * own `/Contents` reference.
 *
 * ⚠ Not by matching the first `<< /Length n >>` in the file: a `/ToUnicode` map
 * and an embedded font file are that shape too, and a helper that grabbed the
 * wrong one would compare two things neither of which is the page.
 */
function contentStream(ops: DrawOp[], opts?: Parameters<typeof pagesToPdf>[1]): string {
  const pdf = text(pagesToPdf([page(ops)], opts));
  const bodies = objectBodies(pdf);
  const pageObj = [...bodies.values()].find((b) => /\/Type \/Page[^s]/.test(b));
  assert.ok(pageObj, "the document has no page object at all");
  const obj = deref(bodies, pageObj!, /\/Contents (\d+) 0 R/, "the page's /Contents");
  const head = /^<< \/Length (\d+) >>\nstream\n/.exec(obj);
  assert.ok(head, `the /Contents object is not a stream: ${JSON.stringify(obj.slice(0, 80))}`);
  return obj.slice(head![0].length, head![0].length + Number(head![1]));
}

test("the document has the structure a reader looks for", () => {
  const pdf = text(pagesToPdf(samplePages()));
  assert.ok(pdf.startsWith("%PDF-1.4\n"), "missing header");
  assert.match(pdf, /\/Type \/Catalog/);
  assert.match(pdf, /\/Type \/Pages/);
  assert.match(pdf, /\/Type \/Page[^s]/);
  assert.match(pdf, /\btrailer\b/);
  assert.match(pdf, /\/Root 1 0 R/);
  assert.ok(pdf.trimEnd().endsWith("%%EOF"), "missing EOF marker");
});

test("every xref offset points at the object it claims", () => {
  // The one thing that must be exact. A single wrong offset and no reader will
  // open the file at all — and nothing about the visible content would hint at
  // it, because the content is fine.
  const pdf = text(pagesToPdf(samplePages()));

  const startxref = /startxref\n(\d+)\n%%EOF/.exec(pdf);
  assert.ok(startxref, "no startxref");
  const xrefPos = Number(startxref![1]);
  assert.equal(pdf.slice(xrefPos, xrefPos + 4), "xref", "startxref does not point at the xref table");

  // ⚠ The expectation is derived from the OBJECTS THEMSELVES, never from
  // `xref\n0 N` — that header is the value under test, and taking the count
  // from it makes this a consistency check rather than a correctness one. An
  // earlier version did exactly that and an inflated header survived, because
  // the same inflation that broke the file also widened the window the test
  // looked through.
  const objNums = [...pdf.matchAll(/(?<=\n)(\d+) 0 obj\n/g)].map((m) => Number(m[1]));
  // Anchors the scan: a stray `N 0 obj` inside a stream would show up here as a
  // gap or a repeat rather than silently inflating the expected count.
  assert.deepEqual(
    objNums,
    objNums.map((_, k) => k + 1),
    `objects are not numbered 1..${objNums.length} in order: ${JSON.stringify(objNums)}`,
  );
  const objectCount = objNums.length;
  assert.ok(objectCount > 0, "the document contains no objects at all");

  const header = /xref\n0 (\d+)\n/.exec(pdf.slice(xrefPos));
  assert.ok(header);
  const count = Number(header![1]);
  assert.equal(
    count,
    objectCount + 1,
    `xref header declares ${count} entries, but the file contains ${objectCount} objects — ` +
      `it must declare ${objectCount + 1} (the free-list head plus one per object)`,
  );
  const size = /\ntrailer\n<< \/Size (\d+) /.exec(pdf);
  assert.ok(size, "no trailer /Size");
  assert.equal(
    Number(size![1]),
    objectCount + 1,
    `trailer /Size is ${size![1]} for ${objectCount} objects — it must be ${objectCount + 1}`,
  );

  // One line per object plus the free head, taken by COUNT rather than by
  // filtering: a missing or malformed entry has to be named, not skipped over.
  const lines = pdf.slice(xrefPos + header![0].length).split("\n");
  const entries = lines.slice(0, objectCount + 1);
  assert.equal(
    entries.length,
    objectCount + 1,
    `the xref table has ${entries.length} lines for ${objectCount} objects, expected ${objectCount + 1}`,
  );
  entries.forEach((l, k) =>
    assert.match(l, /^\d{10} \d{5} [nf] $/, `xref line ${k} is not a well-formed entry: ${JSON.stringify(l)}`),
  );

  // First entry is the free head; the rest are our objects, in order.
  assert.equal(entries[0], "0000000000 65535 f ", "missing the free-list head");
  let validated = 0;
  for (let i = 1; i <= objectCount; i++) {
    const off = Number(entries[i].slice(0, 10));
    const at = pdf.slice(off, off + 24);
    assert.ok(
      at.startsWith(`${i} 0 obj`),
      `xref entry ${i} points at ${JSON.stringify(at.slice(0, 12))}, not "${i} 0 obj"`,
    );
    validated++;
  }
  // ⚠ The loop bound is itself under test. An off-by-one here is invisible —
  // every entry it DOES check still passes — so the count is asserted out loud.
  assert.equal(
    validated,
    objectCount,
    `checked ${validated} xref offsets but the file contains ${objectCount} objects`,
  );
});

test("every stream's /Length matches the bytes actually written", () => {
  // A wrong /Length is the other way to make an unopenable file.
  const pdf = text(pagesToPdf(samplePages()));
  const re = /<< \/Length (\d+) >>\nstream\n/g;
  let m: RegExpExecArray | null;
  let checked = 0;
  while ((m = re.exec(pdf))) {
    const declared = Number(m[1]);
    const start = m.index + m[0].length;
    assert.equal(
      pdf.slice(start + declared, start + declared + "endstream".length),
      "endstream",
      "a stream's /Length does not land on endstream",
    );
    checked++;
  }
  assert.ok(checked > 0, "no content streams found at all");
});

test("the MediaBox is the page's physical size in points", () => {
  const [report] = shippedTemplates();
  const pages = plot({ template: report, sheet, result }).pages;
  const pdf = text(pagesToPdf(pages));
  // A3 landscape is 420×297mm = 1190.55×841.89pt.
  const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf);
  assert.ok(box, "no MediaBox");
  assert.ok(Math.abs(Number(box![1]) - (420 / 25.4) * 72) < 1, `width ${box![1]}pt is not A3 landscape`);
  assert.ok(Math.abs(Number(box![2]) - (297 / 25.4) * 72) < 1, `height ${box![2]}pt is not A3 landscape`);
});

test("a multi-page plot produces a multi-page PDF", () => {
  const pages = samplePages((t) => {
    t.page.fitToPages = null;
    t.page.mmPerDay = 14;
  });
  assert.ok(pages.length > 1, "the fixture must tile, or this proves nothing");
  const pdf = text(pagesToPdf(pages));
  assert.match(pdf, new RegExp(`/Count ${pages.length}`));
  assert.equal((pdf.match(/\/Type \/Page[^s]/g) ?? []).length, pages.length);
});

test("y is flipped — the display list grows downward, PDF grows up", () => {
  // The title sits near the TOP of the page, so in PDF space it must have a
  // HIGH y. Getting this backwards silently prints every page upside down.
  //
  // ⚠⚠ **This test was GREEN throughout the double-transform defect** (fixed
  // 2026-08-24) and could not have caught it: it asserts that SOMETHING reaches
  // the top of the page, not that any NAMED op went where it asked. A double
  // transform leaves text clustered near `h`, so `max(td) > 0.8 × h` held while
  // every run was in the wrong place. **It is true in both states.** What it
  // does still earn is the off-page bound below. The decisive check is
  // "text lands where the op ASKED", further down.
  const pages = samplePages();
  const page = pages[0];
  const heightPt = (page.heightMm / 25.4) * 72;
  const pdf = text(pagesToPdf([page]));
  const td = [...pdf.matchAll(/([\d.-]+) ([\d.-]+) Td/g)].map((m) => Number(m[2]));
  assert.ok(td.length > 0, "no text positioned");
  assert.ok(Math.max(...td) > heightPt * 0.8, "nothing near the top of the page");
  for (const y of td) {
    assert.ok(y >= -1 && y <= heightPt + 1, `text at y=${y} is off a ${heightPt}pt page`);
  }
});

test("⚠⚠ text lands where the op ASKED — the transform is applied ONCE, not twice", () => {
  /**
   * ⚠⚠ **A SHIPPED DEFECT, found 2026-08-24 by RASTERISING a page rather than
   * grepping one.** `place()` took parameters named `px`/`py` and called
   * `X()`/`Y()` on them, but its caller had ALREADY converted to points — it has
   * to, because `anchor` subtracts a measured width in points and `baseline`
   * subtracts a font size in points. So every text run in every exported PDF was
   * transformed TWICE, and the whole document's text collapsed toward one
   * corner while its rectangles stayed correct. The tell in the raster was the
   * legend: the swatches sat correctly at the foot of the sheet and their own
   * labels were at the very top, 754pt away on an 842pt page.
   *
   * ⚠⚠ **The existing y-flip test passed throughout** — it asserts only that
   * `max(text y) > 0.8 × height`, and a double transform leaves text clustered
   * near `h`, so it was TRUE IN BOTH STATES. This one names the ONE op it
   * places and computes where it must go.
   *
   * ⚠ The fixture deliberately makes a pixel HALF a point. On the A4 fixture
   * above, `k` is 1.0004 — so a squared `k` is invisible in x, and the defect
   * could hide in the one place it was most likely to be looked for.
   */
  const k = (210 / 25.4) * 72 / 1190;          // ≈ 0.5 pt per px
  const heightPt = (297 / 25.4) * 72;
  const wide: PlottedPage = {
    widthMm: 210, heightMm: 297, widthPx: 1190, heightPx: 1684, bleedPx: 0,
    ops: [{ op: "text", x: 400, y: 200, text: "anchor", size: 10, family: "Helvetica", fill: "#000000" }],
    index: 0, total: 1,
  };
  const pdf = text(pagesToPdf([wide]));
  const td = /([\d.-]+) ([\d.-]+) Td/.exec(pdf);
  assert.ok(td, "no text positioned");
  const [x, y] = [Number(td![1]), Number(td![2])];

  assert.ok(Math.abs(x - 400 * k) < 0.5, `x=${x} is not 400px in points (${400 * k}) — transformed twice gives ${400 * k * k}`);
  assert.ok(
    Math.abs(y - (heightPt - 200 * k)) < 0.5,
    `y=${y} is not the flip of 200px (${heightPt - 200 * k}) — transformed twice gives ${heightPt - (heightPt - 200 * k) * k}`,
  );
});

test("⚠ a legend swatch and its own label sit on the same line", () => {
  // The artefact-level statement of the same bug: two ops that are visually one
  // thing must agree, whatever the coordinate maths does on the way. A rect is
  // transformed once and text went through a second pass, so these diverged by
  // most of the page while every op was individually "present".
  const [report] = shippedTemplates();
  const pages = plot({ template: report, sheet, result }).pages;
  const pdf = text(pagesToPdf([pages[0]!]));
  const label = /([\d.-]+) ([\d.-]+) Td\n\(Task\) Tj/.exec(pdf);
  assert.ok(label, "no legend label 'Task' in the PDF");
  const swatches = [...pdf.matchAll(/([\d.-]+) ([\d.-]+) (8\.\d+) \3 re/g)].map((m) => Number(m[2]));
  assert.ok(swatches.length >= 4, `expected the legend swatches, found ${swatches.length}`);
  const labelY = Number(label![2]);
  const nearest = swatches.reduce((a, b) => (Math.abs(b - labelY) < Math.abs(a - labelY) ? b : a));
  assert.ok(
    Math.abs(nearest - labelY) < 20,
    `the legend label is at y=${labelY} and the nearest swatch at y=${nearest} — they are the same row`,
  );
});

test("parentheses and backslashes are escaped, or the file is corrupt", () => {
  assert.equal(pdfString("a(b)c\\d"), "a\\(b\\)c\\\\d");
  const pdf = text(pagesToPdf(samplePages()));
  assert.match(pdf, /M&E first fix/);
  assert.match(pdf, /\\\(phase 2\\\)/, "the title's parentheses were not escaped");
});

test("typographic characters map to WinAnsi, and the unmappable become '?'", () => {
  // `fitText` appends "…" and the title block joins with "—", so both appear on
  // essentially every plot.
  assert.equal(pdfString("…").charCodeAt(0), 0x85);
  assert.equal(pdfString("—").charCodeAt(0), 0x97);
  assert.equal(pdfString("’").charCodeAt(0), 0x92);
  // Latin-1 passes through unchanged.
  assert.equal(pdfString("é").charCodeAt(0), 0xe9);
  /**
   * ⛔⛔ **THE TOP OF THAT RANGE, AND THE ONLY CODE POINT THE BOUND TURNS ON.**
   * `code <= 255` differs from `code < 255` at exactly one input, and reaching it
   * needs `mapped === undefined` there too. `WIN_ANSI` maps only the CP1252
   * 0x80–0x9F block and `SUBSTITUTE` holds no Latin-1 at all, so `ÿ` (U+00FF)
   * arrives with nothing mapped and `code === 255`. `é` at 0xE9 sits comfortably
   * inside the bound and cannot see it; nor can `日本` or `🏗`, which are far
   * outside it.
   * ⚠⚠ **IT MUST NAME THE BYTE.** Both readings emit exactly ONE character —
   * `ÿ` or `?` — so a length assertion, a `.length === 1`, a "not empty" or a
   * `!== ""` passes under either reading and proves nothing. Measured 2026-09-08.
   */
  assert.equal(
    pdfString("ÿ").charCodeAt(0),
    0xff,
    "U+00FF has a WinAnsi byte of its own and must not be flattened to '?'",
  );
  // A glyph with no WinAnsi byte becomes a visible '?', never nothing.
  assert.equal(pdfString("日本"), "??");
  assert.equal(pdfString("🏗"), "?");
});

test("symbols the plotter emits get a near-identical WinAnsi mark, not '?'", () => {
  // ⚠ Found by rendering a real PDF and LOOKING at it. The Critical column
  // emits "●", which has no WinAnsi byte, so every critical row printed "?" —
  // a column of question marks down a contractual deliverable. The tests were
  // all green; only the rendered page showed it.
  assert.equal(pdfString("●").charCodeAt(0), 0x95, "the critical marker must survive as a bullet");
  assert.equal(pdfString("\u2264"), "<=");
  assert.equal(pdfString("\u2192"), "->");
  // The plotted Critical column must contain no lone question mark.
  const t = createTemplate("Critical column");
  t.page.splitRatio = 0.8;
  const pdf = text(pagesToPdf(plot({ template: t, sheet, result }).pages));
  assert.ok(pdf.includes("(\u0095) Tj"), "no bullet reached the page; the critical marker vanished");
  assert.ok(!pdf.includes("(?) Tj"), "a lone '?' was drawn as a cell value");
});

test("colours convert, and an unparseable one falls back to black", () => {
  assert.deepEqual(rgb("#ffffff"), [1, 1, 1]);
  assert.deepEqual(rgb("#000000"), [0, 0, 0]);
  assert.deepEqual(rgb("#fff"), [1, 1, 1]);
  assert.deepEqual(rgb("rgba(1,2,3,0.5)"), [0, 0, 0]);
  assert.deepEqual(rgb(undefined), [0, 0, 0]);
});

test("translucent ops get an ExtGState rather than being drawn opaque", () => {
  // The curtain is a 0.68 wash. Without /ca it would print as a solid block
  // over the programme it is supposed to be greying.
  const t = createTemplate("Curtained");
  t.curtain = { from: "2026-01-12", to: "2026-01-16", mode: "curtain" };
  const pdf = text(pagesToPdf(plot({ template: t, sheet, result }).pages));
  assert.match(pdf, /\/Type \/ExtGState/);
  assert.match(pdf, /\/ca 0\.68/);
  assert.match(pdf, /\/GS\d+ gs/);
});

test("nothing invalid reaches the file", () => {
  const pdf = text(pagesToPdf(samplePages()));
  assert.doesNotMatch(pdf, /NaN/);
  assert.doesNotMatch(pdf, /undefined/);
  assert.doesNotMatch(pdf, /Infinity/);
});

test("emitting is deterministic", () => {
  const a = pagesToPdf(samplePages());
  const b = pagesToPdf(samplePages());
  assert.deepEqual(Buffer.from(a), Buffer.from(b));
});

test("output is BYTES, and every one fits in a byte", () => {
  // Offsets in the xref are counted in bytes. If a multi-byte character ever
  // reached the buffer, every offset after it would be wrong.
  const bytes = pagesToPdf(samplePages());
  assert.ok(bytes instanceof Uint8Array);
  for (const b of bytes) assert.ok(b >= 0 && b <= 255);
  assert.equal(Buffer.from(bytes).toString("latin1").length, bytes.length);
});

test("§12.7 — a gradient becomes an axial SHADING, not a flattened solid", () => {
  // ⚠ The whole point of the option taken: the PDF is what the client receives,
  // so a ramp that only existed in the preview would be a fidelity gap in the
  // one artifact that matters. Verified beyond this by CoreGraphics rendering
  // it — `sips` rasterises the file and the ramp is there.
  const ops = fillOps({ x: 20, y: 20, w: 200, h: 60 }, {
    kind: "gradient", from: "#ff0000", to: "#0000ff", angleDeg: 0,
  });
  const pdf = text(pagesToPdf([page(ops)]));

  assert.match(pdf, /\/ShadingType 2/, "not an axial shading");
  assert.match(pdf, /\/ColorSpace \/DeviceRGB/);
  assert.match(pdf, /\/FunctionType 2/, "no interpolation function");
  assert.match(pdf, /\/C0 \[1 0 0\]/, "the from colour is wrong");
  assert.match(pdf, /\/C1 \[0 0 1\]/, "the to colour is wrong");
  assert.match(pdf, /\/Extend \[true true\]/, "without Extend a bar edge can go unpainted");
  // Painted through a clip rather than a pattern colour space — far less
  // machinery, and the reason this was tractable at all.
  assert.match(pdf, /W n\n\/Sh0 sh/, "the shading is not painted inside a clip");
  assert.match(pdf, /\/Shading << \/Sh0 \d+ 0 R >>/, "not declared in the page resources");
});

test("two bars with the same ramp share ONE shading object", () => {
  const g = { kind: "gradient" as const, from: "#ff0000", to: "#0000ff", angleDeg: 0 };
  const ops = [
    ...fillOps({ x: 20, y: 20, w: 100, h: 40 }, g),
    ...fillOps({ x: 20, y: 20, w: 100, h: 40 }, g),
  ];
  const pdf = text(pagesToPdf([page(ops)]));
  assert.equal((pdf.match(/\/ShadingType 2/g) ?? []).length, 1);
});

test("a page with no gradient declares no /Shading at all", () => {
  // The control: the resource dict must not grow for every ordinary page.
  const pdf = text(pagesToPdf([page(fillOps({ x: 0, y: 0, w: 10, h: 10 }, "#123456"))]));
  assert.equal(/\/Shading/.test(pdf), false);
});

test("hatch and pattern reach the PDF as ordinary lines", () => {
  // They are expanded to segments precisely so no backend needs pattern support
  // — see the note in model/barFill.ts.
  const ops = fillOps({ x: 20, y: 20, w: 100, h: 40 }, {
    kind: "hatch", color: "#006600", angleDeg: 45, spacing: 6, weight: 1,
  });
  assert.ok(ops.filter((o) => o.op === "line").length > 3, "the hatch drew almost nothing");
  const pdf = text(pagesToPdf([page(ops)]));
  assert.equal(/\/Pattern/.test(pdf), false, "a tiling pattern crept in");
  assert.match(pdf, / S\n|l\nS/, "no stroked segments in the content stream");
});

test("⚠ §3.5's italic selects an oblique FACE, not an upright one", () => {
  // `TextOp` carried `italic` from the start, SVG honoured it, and this emitter
  // dropped it — so a rule that italicised a cell produced two different
  // pictures from one display list, which is the one thing `output/` exists to
  // prevent. Helvetica-Oblique is one of the standard 14, so it costs a font
  // dictionary and no embedding.
  const t = { op: "text" as const, x: 20, y: 20, size: 10, family: "Helvetica", fill: "#000000" };
  const pdf = text(
    pagesToPdf([
      page([
        { ...t, text: "upright" },
        { ...t, y: 40, text: "slanted", italic: true },
        { ...t, y: 60, text: "heavy", weight: 700 },
        { ...t, y: 80, text: "heavy slanted", weight: 700, italic: true },
      ]),
    ]),
  );
  assert.match(pdf, /\/BaseFont \/Helvetica-Oblique/, "no oblique face was declared");
  assert.match(pdf, /\/BaseFont \/Helvetica-BoldOblique/, "no bold-oblique face was declared");
  // ⚠ Declaring the font is not using it — the control that matters is which
  // resource each run actually selects.
  assert.match(pdf, /\/F3 [\d.]+ Tf[\s\S]*?\(slanted\)/, "the italic run did not select /F3");
  assert.match(pdf, /\/F4 [\d.]+ Tf[\s\S]*?\(heavy slanted\)/, "the bold-italic run did not select /F4");
  assert.match(pdf, /\/F1 [\d.]+ Tf[\s\S]*?\(upright\)/, "the plain run stopped selecting /F1");
});

test("§12.7 — the stroke cap reaches the PDF as a J operator", () => {
  // A cap that only SVG honoured would be the fidelity gap this pipeline exists
  // to prevent: one display list, two pictures.
  const base = { op: "rect" as const, x: 10, y: 10, w: 100, h: 20, stroke: "#000000", dash: [6, 3] };
  const butt = text(pagesToPdf([page([{ ...base, cap: "butt" as const }])]));
  const round = text(pagesToPdf([page([{ ...base, cap: "round" as const }])]));
  const square = text(pagesToPdf([page([{ ...base, cap: "square" as const }])]));
  assert.match(butt, /\b0 J\b/);
  assert.match(round, /\b1 J\b/);
  assert.match(square, /\b2 J\b/);
  // ⚠ `butt` is EMITTED rather than left to the default. The graphics state
  // persists, and relying on q/Q to reset it is one un-wrapped op away from a
  // round cap leaking onto the next dashed line on the page.
  assert.equal(/\bJ\b/.test(text(pagesToPdf([page([base])]))), false, "no cap named, nothing emitted");
});

/* --- The tick, and the font it is actually shown in ---------------------- */

test("a ticked checkbox plots a real check, not the letter u-diaeresis", () => {
  // ⚠⚠ THE REGRESSION. `SUBSTITUTE` mapped "✓" to "ü" believing 0xFC a WinAnsi
  // check; 0xFC is a check in ZapfDingbats and u-with-diaeresis in Helvetica,
  // which is the font it was being shown in. `formatCell` renders a ticked
  // `checkbox` cell as "✓", so every ticked row printed `ü` — and it was found
  // by rasterising a plot and LOOKING at it, not by reading this stream.
  const pdf = text(pagesToPdf([page([
    { op: "text", x: 20, y: 20, text: "✓", size: 9, fill: "#000000", family: "sans-serif" },
  ])]));

  assert.match(pdf, /\/BaseFont \/ZapfDingbats/, "the dingbat face was not declared");
  // ⚠ ZapfDingbats must carry NO /Encoding — WinAnsi would re-map every code
  // back to the Latin glyph that is not there.
  assert.equal(
    /\/BaseFont \/ZapfDingbats \/Encoding/.test(pdf), false,
    "an encoding was imposed on ZapfDingbats",
  );
  assert.match(pdf, /\/F5 [\d.]+ Tf[\s\S]*?\(3\) Tj/, "the tick did not select /F5");
  assert.equal(pdf.includes("\u00fc"), false, "0xFC — the u-diaeresis — is back");
});

test("the tick survives the whole plot path, from a checkbox cell to the page", () => {
  // The unit above proves the emitter. This proves the thing a user sees: a
  // real sheet, a real checkbox column, through `plot`.
  const sheet = demoSheet();
  const col = { id: "c_tick", name: "Approved", type: "checkbox", width: 90, options: {} };
  sheet.columns.push(col as never);
  (sheet.rows[0] as { cells: Record<string, unknown> }).cells[col.id] = true;

  const t = createTemplate("Tick");
  t.columnIds = [sheet.columns[0].id, col.id];
  const pages = plot({ template: t, sheet, result: scheduleSheet(sheet)!, dataDate: "2026-01-12" }).pages;
  const pdf = text(pagesToPdf([pages[0]]));

  assert.match(pdf, /\/F5 [\d.]+ Tf/, "no run in a plotted page selected the dingbat face");
  assert.equal(pdf.includes("\u00fc"), false, "a plotted tick still prints as u-diaeresis");
});

test("text with no dingbat in it is ONE run, so the stream is unchanged", () => {
  // The guarantee that made this safe to land in a shipped format: splitting
  // runs must not perturb the text that was already right.
  const runs = textRuns("Pour ground-floor slab");
  assert.equal(runs.length, 1);
  assert.equal(runs[0].dingbat, false);
  assert.equal(runs[0].at, 0);

  // Mixed text splits, and each run's offset is its CHARACTER index — the unit
  // `estimateTextWidth` measures in, so the runs cannot disagree with the
  // `fitText` that already trimmed the string.
  const mixed = textRuns("ok ✓ done");
  assert.deepEqual(
    mixed.map((r) => [r.text, r.dingbat, r.at]),
    [["ok ", false, 0], ["✓", true, 3], [" done", false, 4]],
  );
});

test("§12.7 — a ramped CHEVRON is a shading clipped to the polygon, not a solid", () => {
  // The polygon path serves as both the clip and the stroke, so the ramp cannot
  // land anywhere other than inside the shape that was drawn.
  const chevron: [number, number][] = [
    [0, 0],
    [90, 0],
    [100, 10],
    [90, 20],
    [0, 20],
    [10, 10],
  ];
  const pdf = text(
    pagesToPdf([page(polygonFillOps(chevron, { kind: "gradient", from: "#ff0000", to: "#0000ff", angleDeg: 0 }))]),
  );
  assert.match(pdf, /\/ShadingType 2/, "a chevron's ramp was flattened to a solid");
  assert.match(pdf, /W n\n\/Sh0 sh/, "the shading is not painted inside the polygon clip");
  assert.match(pdf, /\/Shading << \/Sh0 \d+ 0 R >>/, "not declared in the page resources");
  // ⚠ The clip path must be the CHEVRON, not a rectangle: `re` would mean the
  // ramp painted the bounding box and the notch filled in.
  assert.doesNotMatch(pdf, /re\nW n/, "the clip is a rectangle, so the notch is painted over");
});

test("§12.7 — a ramped circular MILESTONE is a shading too", () => {
  const pdf = text(
    pagesToPdf([page(circleFillOps(40, 40, 12, { kind: "gradient", from: "#ff0000", to: "#0000ff", angleDeg: 0 }))]),
  );
  assert.match(pdf, /\/ShadingType 2/, "a circular milestone's ramp was flattened");
  assert.match(pdf, /W n\n\/Sh0 sh/);
});

test("⚠ every shading a page's ops REFERENCE is declared in its resources", () => {
  // The mirror of the SVG dangling-reference guard, and the same silent failure:
  // `/Sh0 sh` naming a resource that does not exist is an invalid content stream,
  // and a collector that filtered by op TYPE would have produced exactly that the
  // day a second op gained a ramp.
  const ramp = { kind: "gradient" as const, from: "#ff0000", to: "#0000ff", angleDeg: 0 };
  const chevron: [number, number][] = [[0, 0], [40, 0], [50, 10], [0, 20]];
  const pdf = text(
    pagesToPdf([
      page([
        ...fillOps({ x: 20, y: 20, w: 100, h: 40 }, ramp),
        ...polygonFillOps(chevron, { ...ramp, from: "#00ff00" }),
        ...circleFillOps(200, 200, 10, { ...ramp, from: "#ffff00" }),
      ]),
    ]),
  );
  const used = new Set([...pdf.matchAll(/\/(Sh\d+) sh/g)].map((m) => m[1]));
  assert.ok(used.size === 3, `expected three distinct ramps, got ${used.size}`);
  for (const name of used) {
    assert.match(
      pdf,
      new RegExp(`/Shading <<[^>]*/${name} \\d+ 0 R`),
      `${name} is painted but never declared — an invalid content stream`,
    );
  }
});

test("⚠ a `dots` pattern reaches the PDF with a round cap (`1 J`)", () => {
  // The same 0.01px-segment reasoning as SVG: with the default butt cap (`0 J`)
  // a dot is an empty rectangle and the pattern is invisible in the delivered
  // file. The PDF's line case has always written `capOp` — it was the OP that
  // never carried a cap.
  const dots = { kind: "pattern" as const, style: "dots" as const, color: "#003366", spacing: 6, weight: 2 };
  const pdf = text(pagesToPdf([page(fillOps({ x: 20, y: 20, w: 120, h: 40 }, dots))]));
  assert.match(pdf, /1 J/, "the dots carry no round cap, so the pattern paints nothing");

  const hatch = { kind: "hatch" as const, color: "#003366", angleDeg: 45, spacing: 5, weight: 2 };
  const hatched = text(pagesToPdf([page(fillOps({ x: 20, y: 20, w: 120, h: 40 }, hatch))]));
  assert.doesNotMatch(hatched, /1 J/, "a hatch took a round cap and now bleeds past its clip");
});

test("§12.9 — a logo becomes an image XObject, declared in the page resources", () => {
  const rgb = new Uint8Array(12 * 5 * 3).fill(120);
  const src = bytesToImageSrc(encodePng(rgb, 12, 5));
  const pdf = text(
    pagesToPdf([page([{ op: "image", x: 20, y: 20, w: 60, h: 25, src }])]),
  );
  assert.match(pdf, /\/Subtype \/Image/, "the logo is not an image XObject");
  assert.match(pdf, /\/Width 12 \/Height 5/, "the intrinsic size is wrong");
  assert.match(pdf, /\/ColorSpace \/DeviceRGB/);
  // ⚠⚠ /Columns is the width in SAMPLES and /Colors the components per sample.
  // Wrong values do not fail — the predictor walks the wrong stride and the
  // image smears, which reads as a corrupt file rather than a bad number.
  assert.match(pdf, /\/Predictor 15 \/Colors 3 \/BitsPerComponent 8 \/Columns 12/);
  assert.match(pdf, /\/XObject << \/Im0 \d+ 0 R >>/, "declared nowhere in the resources");
  assert.match(pdf, /\/Im0 Do/, "never drawn");
  /**
   * An image XObject is drawn into the UNIT SQUARE, so the `cm` matrix is the
   * only thing giving it a size and a place.
   *
   * ⚠ Asserted as a RATIO, not as raw numbers: the matrix is in POINTS and the
   * op is in page pixels, so `60 0 0 25` is what a first draft of this test
   * expected and 60.03 / 25.01 is what a correct implementation emits. Checking
   * the shape the op asked for survives the conversion is the real question.
   */
  const cm = /([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm/.exec(pdf);
  assert.ok(cm, "no placement matrix at all");
  const [sx, sy] = [Number(cm[1]), Number(cm[2])];
  assert.ok(Math.abs(sx / sy - 60 / 25) < 0.001, `the box aspect changed: ${sx} by ${sy}`);
  // No rotation or skew terms, and the image is not placed off the page.
  assert.ok(Number(cm[3]) >= 0 && Number(cm[4]) > 0, "placed outside the page");
});

test("⚠⚠ a GREYSCALE logo declares one colour component, not three", () => {
  /**
   * This case exists because its absence hid a bug. With only an RGB fixture,
   * hard-coding `/Colors 3` passed every assertion — and a grey image read at a
   * three-byte stride does not fail, it SMEARS, which reads as a corrupt file
   * rather than as a wrong number. Found by breaking the code and watching the
   * guard stay green.
   */
  const w = 10;
  const h = 4;
  const raw = Buffer.alloc(h * (1 + w));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (1 + w) + 1 + x] = x * 20;
  const be = (v: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(v >>> 0);
    return b;
  };
  const chunk = (type: string, body: Buffer) => {
    const t = Buffer.from(type, "latin1");
    return Buffer.concat([be(body.length), t, body, be(crc32(Buffer.concat([t, body])))]);
  };
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.concat([be(w), be(h), Buffer.from([8, 0, 0, 0, 0])])),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  const src = `data:image/png;base64,${png.toString("base64")}`;

  const pdf = text(pagesToPdf([page([{ op: "image", x: 5, y: 5, w: 40, h: 16, src }])]));
  assert.match(pdf, /\/ColorSpace \/DeviceGray/, "a grey image was declared as RGB");
  assert.match(pdf, /\/Colors 1 /, "the predictor stride is wrong — the image will smear");
  assert.match(pdf, new RegExp(`/Columns ${w}`), "the predictor's row width is wrong");
});

test("⚠ every image a page DRAWS is one the page DECLARES", () => {
  // The mirror of the shading guard, and the same failure: `/Im0 Do` naming a
  // resource that does not exist is an invalid content stream. An unparseable
  // image must therefore be dropped from BOTH, never from one.
  const good = bytesToImageSrc(encodePng(new Uint8Array(3 * 3 * 3).fill(9), 3, 3));
  const pdf = text(
    pagesToPdf([
      page([
        { op: "image", x: 0, y: 0, w: 10, h: 10, src: good },
        { op: "image", x: 20, y: 0, w: 10, h: 10, src: "data:image/png;base64,bm90YXBuZw==" },
      ]),
    ]),
  );
  const drawn = [...pdf.matchAll(/\/(Im\d+) Do/g)].map((m) => m[1]);
  assert.deepEqual(drawn, ["Im0"], "the unreadable image was drawn anyway");
  for (const name of drawn) {
    assert.match(pdf, new RegExp(`/XObject <<[^>]*/${name} \\d+ 0 R`), `${name} is drawn but undeclared`);
  }
});

// ---------------------------------------------------------------------------
// §12.11's embedded text — `sequence.plot`'s character gap
// ---------------------------------------------------------------------------

/**
 * A minimal TrueType font, built here.
 *
 * ⚠ Deliberately NOT imported from `font.test.ts`: importing one test file into
 * another registers its tests twice, and reading a font off disk makes the suite
 * depend on what this machine happens to have installed.
 */
function tinyFont(map: Array<[number, number]>): { bytes: Uint8Array; parsed: ParsedFont } {
  const be16 = (v: number) => [(v >> 8) & 0xff, v & 0xff];
  const be32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
  const numGlyphs = 40;
  const metrics = [0, 500, 600, 700, 800];
  const head = [...be32(0x00010000), ...be32(0), ...be32(0), ...be32(0x5f0f3cf5),
    ...be16(0), ...be16(1000), ...new Array(16).fill(0),
    ...be16(0xff9c), ...be16(0xff38), ...be16(1000), ...be16(900), ...be16(0),
    ...be16(8), ...be16(2), ...be16(0), ...be16(0)];
  const hhea = [...be32(0x00010000), ...be16(800), ...be16(0xff38), ...be16(0),
    ...new Array(24).fill(0), ...be16(metrics.length)];
  const hmtx = metrics.flatMap((a) => [...be16(a), ...be16(0)]);
  const maxp = [...be32(0x00010000), ...be16(numGlyphs), ...new Array(26).fill(0)];
  const segs = [...map.map(([cp, g]) => ({ cp, g })), { cp: 0xffff, g: 0 }];
  const nSeg = segs.length;
  const sub = [...be16(4), ...be16(16 + nSeg * 8), ...be16(0), ...be16(nSeg * 2),
    ...be16(0), ...be16(0), ...be16(0),
    ...segs.flatMap((s) => be16(s.cp)), ...be16(0), ...segs.flatMap((s) => be16(s.cp)),
    ...segs.flatMap((s) => be16((s.g - s.cp) & 0xffff)), ...segs.flatMap(() => be16(0))];
  const cmap = [...be16(0), ...be16(1), ...be16(3), ...be16(1), ...be32(12), ...sub];
  // ⚠ Real `glyf`/`loca`: a stub cannot be subset at all, so a fixture with one
  // silently exercises only the fall-back-to-whole-font path.
  const glyphData = Array.from({ length: numGlyphs }, (_, g) =>
    [...be16(1), ...be16(0), ...be16(0), ...be16(50), ...be16(50), ...be16(0), ...be16(0),
     ...new Array(8 + g).fill(0x22)]);
  const glyf: number[] = [];
  const locaOff: number[] = [];
  for (const gd of glyphData) {
    locaOff.push(glyf.length);
    glyf.push(...gd);
    while (glyf.length % 4) glyf.push(0);
  }
  locaOff.push(glyf.length);
  const loca = locaOff.flatMap((o) => be16(o / 2));

  const all: Array<[string, number[]]> = [["cmap", cmap], ["glyf", glyf],
    ["head", head], ["hhea", hhea], ["hmtx", hmtx], ["loca", loca], ["maxp", maxp]];
  let off = 12 + all.length * 16;
  const dir: number[] = [];
  const body: number[] = [];
  for (const [t, d] of all) {
    dir.push(...[...t].map((c) => c.charCodeAt(0)), ...be32(0), ...be32(off), ...be32(d.length));
    body.push(...d);
    off += d.length;
    while (off % 4) { body.push(0); off++; }
  }
  const bytes = new Uint8Array([...be32(0x00010000), ...be16(all.length),
    ...be16(0), ...be16(0), ...be16(0), ...dir, ...body]);
  return { bytes, parsed: parseFont(bytes)! };
}

/** `Ż` → glyph 3 is the whole point: a character WinAnsi cannot represent. */
const FACE = tinyFont([[0x41, 1], [0x42, 2], [0x17b, 3]]);

/**
 * Two faces that draw the SAME character as different glyphs.
 *
 * ⚠ That is what makes the family test decisive: the emitted `Tj` string is a
 * glyph id, so which face was chosen is readable straight out of the PDF. A test
 * comparing two faces that agree about `A` would pass whichever one was picked.
 */
const FACE_ALPHA = tinyFont([[0x41, 1]]);
const FACE_BETA = tinyFont([[0x41, 2]]);

test("⚠⚠ §12.7 — the TEMPLATE'S family reaches the PDF, which it never used to", () => {
  // The gap: every text op has always carried `op.family`, the SVG honoured it
  // because a browser did the resolving, and this file read it nowhere — so a
  // template set to a brand typeface previewed in that face and plotted in the
  // shipped one.
  const lib = fontLibrary([["Alpha", { regular: FACE_ALPHA }], ["Beta", { regular: FACE_BETA }]]);
  const op = (family: string): DrawOp => ({ op: "text", x: 10, y: 20, text: "A", size: 12, family, fill: "#000000" });

  const inAlpha = text(pagesToPdf([page([op("Alpha, sans-serif")])], { library: lib }));
  const inBeta = text(pagesToPdf([page([op("Beta, sans-serif")])], { library: lib }));

  // Glyph 1 in Alpha, glyph 2 in Beta — read straight out of the content stream.
  assert.match(inAlpha, /<0001> Tj/, "the Alpha family did not set glyph 1");
  assert.match(inBeta, /<0002> Tj/, "the Beta family did not set glyph 2");
  assert.equal(/<0002> Tj/.test(inAlpha), false, "the Alpha page set Beta's glyph");
});

test("⚠⚠ two families in ONE document each embed their own face", () => {
  // A title in a brand face over a grid in the shipped one is the ordinary case,
  // and it is the one a single `PdfFaces` could never express.
  const lib = fontLibrary([["Alpha", { regular: FACE_ALPHA }], ["Beta", { regular: FACE_BETA }]]);
  const pdf = text(
    pagesToPdf(
      [page([
        { op: "text", x: 10, y: 20, text: "A", size: 12, family: "Alpha", fill: "#000000" },
        { op: "text", x: 10, y: 40, text: "A", size: 12, family: "Beta", fill: "#000000" },
      ])],
      { library: lib },
    ),
  );
  assert.match(pdf, /<0001> Tj/, "the first family is missing");
  assert.match(pdf, /<0002> Tj/, "the second family is missing");
  // ⚠ TWO embedded font programs, not one. A document that resolved both
  // families to one face would pass the two assertions above by drawing both
  // glyphs from a single font, which is exactly the bug.
  assert.equal((pdf.match(/\/Subtype \/CIDFontType2/g) ?? []).length, 2, "only one face was embedded");
});

test("⚠ a family the library does not have falls back, and does NOT drop the text", () => {
  // A missing brand font must produce a readable deliverable in the wrong
  // typeface, never a blank page. `resolveFamily` is what tells a caller it
  // happened; this is what the emitter does about it.
  const lib = fontLibrary([["Alpha", { regular: FACE_ALPHA }]], { regular: FACE_BETA });
  const pdf = text(
    pagesToPdf([page([{ op: "text", x: 10, y: 20, text: "A", size: 12, family: "Acme Grotesk", fill: "#000000" }])], {
      library: lib,
    }),
  );
  assert.match(pdf, /<0002> Tj/, "an unresolvable family did not fall back to the fallback face");
});

test("⚠ `faces` without a library still behaves EXACTLY as it did", () => {
  // The compatibility control. Every existing caller — the app, the sweep, every
  // test above — passes `faces`, and a family-aware emitter that changed their
  // output would be a regression dressed as a feature.
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "A", size: 12, family: "anything at all", fill: "#000000" }];
  const pdf = text(pagesToPdf([page(ops)], { faces: { regular: FACE_ALPHA } }));
  assert.match(pdf, /<0001> Tj/, "the single-family shorthand stopped setting its face");
});

test("⚠⚠ §12.11 — an embedded face writes GLYPH IDS, and lifts the CP1252 ceiling", () => {
  // The defect: `Ż` (U+017B) has no WinAnsi byte, so the standard-14 path emits
  // `?`. Identity-H writes glyph indices, so any glyph the font has is reachable.
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "AŻB", size: 12, family: "s", fill: "#000000" }];
  const withFont = text(pagesToPdf([page(ops)], { faces: { regular: FACE } }));

  assert.match(withFont, /\/Subtype \/Type0/, "not a Type0 font");
  assert.match(withFont, /\/Encoding \/Identity-H/);
  assert.match(withFont, /\/Subtype \/CIDFontType2/);
  assert.match(withFont, /\/CIDToGIDMap \/Identity/, "without this a CID is not a glyph index");
  assert.match(withFont, /\/FontFile2 \d+ 0 R/, "the font file is not embedded");
  // The run is the three glyph ids, hex, two bytes each — not a literal string.
  assert.match(withFont, /<000100030002> Tj/, "the text was not written as glyph ids");
  assert.doesNotMatch(withFont, /\(A\?B\) Tj/, "the old WinAnsi substitution is still there");
});

test("⚠⚠ the embedded font is SUBSET, not the whole file", () => {
  // A plot uses on the order of 75 glyphs of Liberation's 2,620, and the
  // difference is a 415 KB deliverable against a 44 KB one — on a document that
  // gets emailed every month.
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "A", size: 12, family: "s", fill: "#000000" }];
  const pdf = text(pagesToPdf([page(ops)], { faces: { regular: FACE } }));
  const m = /\/Length (\d+) \/Length1 (\d+)/.exec(pdf);
  assert.ok(m, "no FontFile2 stream length");
  const embedded = Number(m[1]);
  assert.ok(
    embedded < FACE.bytes.length,
    `the whole font went in: ${embedded} bytes against the original ${FACE.bytes.length}`,
  );
  // /Length1 is the uncompressed length, which a reader uses to find the stream's
  // end — it must describe what was actually written, not the original file.
  assert.equal(Number(m[2]), embedded, "/Length1 describes a different font from the one embedded");
});

test("⚠⚠ /ToUnicode is present, or the text is unselectable and unsearchable", () => {
  // Identity-H writes indices that mean nothing outside the font. Without this
  // map, copying a task name out of the programme yields mojibake and a search
  // finds nothing — a REGRESSION against WinAnsi, which at least produced real
  // characters for the ones it could represent.
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "AŻ", size: 12, family: "s", fill: "#000000" }];
  const pdf = text(pagesToPdf([page(ops)], { faces: { regular: FACE } }));
  assert.match(pdf, /\/ToUnicode \d+ 0 R/, "no ToUnicode reference");
  assert.match(pdf, /beginbfchar/, "no bfchar block");
  assert.match(pdf, /<0001> <0041>/, "A does not map back to U+0041");
  assert.match(pdf, /<0003> <017B>/, "Ż does not map back to U+017B");
});

test("⚠ /W carries the used glyphs' real advances, and only the used ones", () => {
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "AB", size: 12, family: "s", fill: "#000000" }];
  const pdf = text(pagesToPdf([page(ops)], { faces: { regular: FACE } }));
  // Glyphs 1 and 2 are consecutive, so they share one run entry: 500 then 600.
  assert.match(pdf, /\/W \[1 \[500 600\]\]/, "the widths array is wrong");
  assert.doesNotMatch(pdf, /\/W \[.*\b3 \[/, "an unused glyph was described");
});

test("⚠⚠ with NO face supplied the output is exactly what it always was", () => {
  // The fallback is not a silent degradation — it is the old behaviour, and every
  // existing caller and test must be untouched by this feature existing.
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "AB", size: 12, family: "s", fill: "#000000" }];
  const plain = text(pagesToPdf([page(ops)]));
  assert.match(plain, /\(AB\) Tj/, "the standard-14 path changed");
  assert.doesNotMatch(plain, /\/Type0/, "a font was embedded when none was given");
  assert.doesNotMatch(plain, /\/FontFile2/);
});

test("⚠ every embedded face a page can SET is declared in that page's resources", () => {
  // A `/E0 Tf` naming nothing is an invalid content stream, and the fitter can
  // move a bold row onto any page.
  const ops: DrawOp[] = [
    { op: "text", x: 10, y: 20, text: "A", size: 12, family: "s", fill: "#000000" },
    { op: "text", x: 10, y: 40, text: "B", size: 12, family: "s", fill: "#000000", weight: 700 },
  ];
  const pdf = text(pagesToPdf([page(ops), page(ops)], { faces: { regular: FACE, bold: FACE } }));
  const used = new Set([...pdf.matchAll(/\/(E\d+) \d[\d.]* Tf/g)].map((m) => m[1]));
  assert.ok(used.size >= 1, "the control — no embedded face was set at all");
  for (const name of used) {
    const declared = [...pdf.matchAll(new RegExp(`/${name} (\\d+) 0 R`, "g"))];
    assert.ok(declared.length >= 2, `${name} is set but not declared on every page`);
  }
});

test("⚠ a dingbat run stays on ZapfDingbats even when a face is embedded", () => {
  // Those glyphs were substituted because Helvetica lacked them; a text face is
  // no likelier to carry `●`. Asking it to prints .notdef boxes down the column
  // that today prints marks.
  // ⚠ `✓`, not `●`. A first version used `●` and failed: that character is not a
  // dingbat run at all — it is a WinAnsi SUBSTITUTION (U+25CF has no byte, so it
  // is written as WinAnsi's bullet). Only `✓` and `✔` route to ZapfDingbats, and
  // testing the wrong character tested the wrong path.
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "✓ done", size: 12, family: "s", fill: "#000000" }];
  const pdf = text(pagesToPdf([page(ops)], { faces: { regular: FACE } }));
  /**
   * ⚠ Matched as a `Tf` OPERATOR, not as the bare name. A first version asserted
   * `/F5 ` and passed with dingbats routed through the embedded face — because
   * every page DECLARES `/F5` in its resource dictionary whether it sets it or
   * not. The declaration is not the use, and only the use was in question.
   */
  assert.match(pdf, /\/F5 [\d.]+ Tf/, "the dingbat run left ZapfDingbats");
  // ⚠ The rest of the string is an ordinary run and DOES embed — asserting no
  // glyph ids at all would be asserting the feature off.
  assert.match(pdf, /<[0-9A-F]+> Tj/, "the non-dingbat part did not embed");
});

/**
 * ⚠⚠ THE FIVE BELOW CAME FROM MUTATION, NOT FROM A FEATURE. Each pins a
 * one-operator change to `pdf.ts` that the ENTIRE suite did not notice, found by
 * `tools/mutation-sweep.mjs` and recorded in `MUTATION_SURVIVORS.md`. This is the
 * last file between a schedule and what a client is handed, so a survivor here
 * is a defect that reaches a printed page.
 */

test("⚠⚠ the embedded font stream is EXACTLY the subsetter's bytes, to the last one", () => {
  // ⚠ The mutant: `for (let i = 0; i < embedded.length; i++)` → `<=`. The extra
  // pass reads `embedded[embedded.length]`, which is `undefined`, and
  // `String.fromCharCode(undefined)` is NUL — so a byte of junk is appended to
  // the embedded font file, past its last table.
  //
  // ⚠⚠ **EVERY EXISTING CHECK ON THIS STREAM MEASURED IT AGAINST ITSELF**, which
  // is why all of them stayed green. `/Length` and `/Length1` are both computed
  // from the string that grew, so "every stream's /Length matches the bytes
  // actually written" still agrees with itself; and one byte more is still far
  // smaller than the whole font, so "the embedded font is SUBSET" agrees too.
  // The only reference that can see it is the subsetter's own output.
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "A", size: 12, family: "s", fill: "#000000" }];
  const pdf = text(pagesToPdf([page(ops)], { faces: { regular: FACE } }));

  const expected = subsetFont(FACE.bytes, glyphRun(FACE.parsed, "A").gids);
  assert.ok(expected, "the fixture font could not be subset, so this test proves nothing");

  // ⚠ `/Length1` appears in exactly one dictionary — the FontFile2 stream.
  const m = /\/Length (\d+) \/Length1 \d+ >>\nstream\n/.exec(pdf);
  assert.ok(m, "no FontFile2 stream in the document");
  const stream = pdf.slice(m.index + m[0].length, m.index + m[0].length + Number(m[1]));

  assert.equal(stream.length, expected.length, "the embedded font is not the length the subsetter produced");
  assert.equal(stream, Buffer.from(expected).toString("latin1"), "the embedded font is not the subsetter's bytes");
});

test("⚠⚠ weight 600 is BOLD on the standard-14 path", () => {
  // ⚠ The mutant: `(op.weight ?? 400) >= 600` → `> 600`. It survived because
  // every fixture in this file that had ever asked for heavy text asked for
  // **700**, and 700 is bold under both readings. **A threshold tested only from
  // far away is a threshold not tested.**
  const t = { op: "text" as const, x: 20, y: 20, size: 10, family: "Helvetica", fill: "#000000" };
  const pdf = text(
    pagesToPdf([page([
      { ...t, text: "six hundred", weight: 600 },
      { ...t, y: 40, text: "five ninety nine", weight: 599 },
    ])]),
  );
  assert.match(pdf, /\/F2 [\d.]+ Tf[\s\S]*?\(six hundred\)/, "weight 600 did not select the bold face");
  assert.match(pdf, /\/F1 [\d.]+ Tf[\s\S]*?\(five ninety nine\)/, "weight 599 stopped selecting the regular face");
});

test("⚠⚠ weight 600 is BOLD on the EMBEDDED-face path too — the threshold is written twice", () => {
  // ⛔⛔ **`pdf.ts` DECIDES BOLD IN TWO PLACES**: once inline on the standard-14
  // path and once in `faceKeyOf` for embedded faces, the same expression in both.
  // The test above exercises only the first, so on its own it reads exactly like
  // a test that covered both. **Mutation found the twin; the duplicate line did
  // not announce itself.**
  //
  // ⚠ `FACE` draws `A` as glyph 1 and `FACE_BETA` draws it as glyph 2, so which
  // face was chosen is readable straight out of the emitted `Tj` string — the
  // technique this file already relies on for the family tests, and the reason a
  // fixture whose two faces agreed about `A` would prove nothing.
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "A", size: 12, family: "s", fill: "#000000", weight: 600 }];
  const pdf = text(pagesToPdf([page(ops)], { faces: { regular: FACE, bold: FACE_BETA } }));
  assert.match(pdf, /<0002> Tj/, "weight 600 did not select the BOLD face's glyph");
  assert.doesNotMatch(pdf, /<0001> Tj/, "weight 600 fell back to the regular face");
});

test("⚠⚠ every heavier-than-regular weight the PLOTTER emits reaches the PDF bold", () => {
  // ⚠⚠ **This is why the threshold matters, and the two numbers live in different
  // files.** `plot.ts` writes `weight: i === 0 ? 600 : 400` for the top timescale
  // tier — the date band across the top of every plotted page — while `pdf.ts`
  // decides bold at `>= 600`. Nothing made them agree, so moving the threshold
  // one step unbolds that band on every page with the suite green.
  //
  // ⚠ It reads the weights OUT OF THE PLOT rather than naming 600, so a plotter
  // that starts emitting 550 is covered without this test being edited.
  const weights = [...new Set(
    samplePages()
      .flatMap((p) => p.ops)
      .filter((o): o is TextOp => o.op === "text")
      .map((o) => o.weight ?? 400)
      .filter((w) => w > 400),
  )];
  assert.ok(weights.includes(600), "the plotter no longer emits 600; this test's premise is gone");
  for (const weight of weights) {
    const pdf = text(
      pagesToPdf([page([{ op: "text", x: 10, y: 20, text: "H", size: 10, family: "Helvetica", fill: "#000000", weight }])]),
    );
    assert.match(pdf, /\/F2 [\d.]+ Tf/, `weight ${weight} did not select the bold face`);
  }
});

test("⚠⚠ ≥ and ≤ BOTH survive as two characters — a substitution that changes the meaning is worse than a '?'", () => {
  // ⚠ The mutant: `"≥": ">="` → `"≥": ">"`. It survived because the substitution
  // test above asserts `≤` and never its twin. **A pair tested on one side is a
  // pair not tested.**
  //
  // ⚠⚠ And the consequence is not cosmetic. `engine/schedule/quality.ts` states
  // its acceptance thresholds as `"≥ 90%"` and `"≥ 0.95"`; printed as `> 90%`
  // that is a DIFFERENT criterion, and the page carries nothing that would say
  // so. This module's own argument is that a `?` is a bug report while a wrong
  // mark "looks like data nobody will question" — dropping the `=` is exactly
  // that failure, in the one direction the table was meant to prevent.
  assert.equal(pdfString("≥"), ">=");
  assert.equal(pdfString("≤"), "<=");

  // ⚠ And the table as a whole: every substitution must land on characters
  // WinAnsi actually has, or it has swapped one unprintable mark for another.
  for (const ch of ["●", "◆", "▪", "→", "≤", "≥"]) {
    assert.doesNotMatch(pdfString(ch), /\?/, `${ch} substitutes to something WinAnsi cannot represent`);
  }
});

/**
 * ⚠⚠ **`pdf.ts:536` IS UNREACHABLE RATHER THAN EQUIVALENT.** `if (op.gradient &&
 * shName)` → `||`. One line above, `shName` is assigned `op.gradient ?
 * ctx.shading.get(…) : undefined` — **so `shName` is only ever set when
 * `op.gradient` is**, and `||` reduces to `op.gradient` alone. The two readings
 * part only when a gradient is present and NOT in the shading map, which
 * `collectGradients` registers every op's ramp to prevent.
 *
 * ⛔ It would start mattering the moment a page could carry a gradient the
 * shading pass had not seen — which is exactly what "⚠ every shading a page's
 * ops REFERENCE is declared in its resources" above exists to catch.
 */

// ---------------------------------------------------------------------------
// ⚠⚠ THE ROWS BELOW CAME FROM MUTATION, NOT FROM A FEATURE
//
// Each pins a one-operator change to `pdf.ts` that the whole suite did not
// notice. Recorded in `MUTATION_SURVIVORS.json`; every one was proved by
// re-applying the recorded mutant with `tools/mutation-control.mjs` and watching
// the named test go red.
// ---------------------------------------------------------------------------

test("⚠⚠ /Root RESOLVES to a real catalog — the reference TEXT is not the document", () => {
  /**
   * ⛔⛔ **THE MUTANT: `objects[num - 1] = body` → `objects[num]`.** Every object
   * in the document shifts up one place, and `CATALOG` is 1, so **object 1 —
   * the catalog — becomes `<< >>`** and the file has no catalog at all. No
   * reader opens it. That is precisely the failure the xref test above says it
   * guards, and **that test passes this mutant**, along with every other check
   * this file had:
   *   - `assert.match(pdf, /\/Root 1 0 R/)` — `CATALOG` is a constant the
   *     mutation never touches, so the REFERENCE is unchanged; only its TARGET
   *     moved.
   *   - "objects are numbered 1..n in order" — the shift is uniform.
   *   - "every xref offset points at the object it claims" — the offsets are
   *     written by the same loop that writes the bodies, so they follow.
   *   - `assert.match(pdf, /\/Type \/Catalog/)` — the catalog dictionary is
   *     still IN the file; it has merely moved to object 2, where nothing
   *     points at it.
   * ▶▶ **So the assertion has to dereference and then INSPECT WHAT IS THERE.**
   */
  const pdf = text(pagesToPdf(samplePages()));
  const bodies = objectBodies(pdf);

  const trailer = /\ntrailer\n<< [^\n]*\/Root (\d+) 0 R/.exec(pdf);
  assert.ok(trailer, "the trailer names no /Root at all");
  const rootNum = Number(trailer![1]);
  const root = bodies.get(rootNum);
  assert.ok(root !== undefined, `/Root names object ${rootNum}, which the file does not contain`);
  assert.match(
    root!,
    /\/Type \/Catalog/,
    `/Root points at object ${rootNum}, and object ${rootNum} is ` +
      `${JSON.stringify(root!.slice(0, 60))} — not a catalog`,
  );

  // ⚠ And on down the chain, because the shift moves every object, not just
  // this one: a catalog whose /Pages is an empty dictionary is as unopenable.
  const pageTree = deref(bodies, root!, /\/Pages (\d+) 0 R/, "the catalog's /Pages");
  assert.match(pageTree, /\/Type \/Pages/, `the catalog's /Pages is ${JSON.stringify(pageTree.slice(0, 60))}`);

  const kids = [...pageTree.matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));
  assert.ok(kids.length > 0, "the page tree has no kids");
  for (const kid of kids) {
    const body = bodies.get(kid);
    assert.ok(body !== undefined, `/Kids names object ${kid}, which the file does not contain`);
    assert.match(body!, /\/Type \/Page[^s]/, `kid ${kid} is ${JSON.stringify(body!.slice(0, 60))}, not a page`);
  }
});

test("⚠⚠ /DescendantFonts RESOLVES to the CIDFont, not to whatever object sits there", () => {
  /**
   * ⚠ The mutant: `/DescendantFonts [${base + 1} 0 R]` → `[${base + 2} 0 R]`.
   * `base + 2` is the FontDescriptor, a perfectly valid object of entirely the
   * wrong type — so every reference in the file still points at something that
   * exists, and a check that the number is in range or that a `CIDFontType2`
   * appears SOMEWHERE passes. The Type0 font's descendant is simply not a font.
   */
  const ops: DrawOp[] = [{ op: "text", x: 10, y: 20, text: "A", size: 12, family: "s", fill: "#000000" }];
  const pdf = text(pagesToPdf([page(ops)], { faces: { regular: FACE } }));
  const bodies = objectBodies(pdf);

  const type0 = [...bodies].filter(([, b]) => /\/Subtype \/Type0/.test(b));
  assert.equal(type0.length, 1, `expected one Type0 font, found ${type0.length}`);
  const [, font] = type0[0];

  const descendant = deref(bodies, font, /\/DescendantFonts \[(\d+) 0 R\]/, "/DescendantFonts");
  assert.match(
    descendant,
    /\/Subtype \/CIDFontType2/,
    `/DescendantFonts points at ${JSON.stringify(descendant.slice(0, 80))}, which is not a CIDFont`,
  );

  // The same reading of the other reference beside it, for the same reason.
  const toUnicode = deref(bodies, font, /\/ToUnicode (\d+) 0 R/, "/ToUnicode");
  assert.match(toUnicode, /begincmap/, "the /ToUnicode reference does not point at a CMap");

  const descriptor = deref(bodies, descendant, /\/FontDescriptor (\d+) 0 R/, "/FontDescriptor");
  assert.match(descriptor, /\/Type \/FontDescriptor/, "the CIDFont's descriptor is not a descriptor");
});

/* --- Degenerate geometry: a guard that emits NOTHING ---------------------- */

/**
 * ⚠⚠ **FIVE ROWS, FIVE FIXTURES, AND NO FIXTURE CAN SERVE TWO.** All five are
 * `<= 0` → `< 0` on a `return ""` guard, so pristine emits nothing at all and
 * every mutant emits a degenerate drawing.
 *
 * ⛔⛔ **A single `w: 0, h: 0` rect kills the `op.w` row ONLY.** Under the `op.h`
 * mutant the untouched `op.w <= 0` still fires and still returns `""`, so the
 * two readings are indistinguishable. **The w-fixture must have `h > 0` and the
 * h-fixture must have `w > 0`** — each clause independently short-circuits the
 * others, which is exactly what makes this different from a pair of mutants that
 * alter one shared value.
 *
 * ⚠ The claim is *"contributes nothing"*, so it is measured as a DIFFERENTIAL
 * between two different inputs — the page with the degenerate op against the
 * same page without it — not as a self-comparison. ⛔ Asserting the stream holds
 * no `re` would be wrong: other ops emit `re`.
 */
test("⚠⚠ a rect with no width — or no height — draws NOTHING", () => {
  const empty = contentStream([]);
  const base = { op: "rect" as const, x: 10, y: 10, fill: "#003366" };

  // The premise: an ordinary rect DOES draw, so an equality below means the
  // guard fired rather than that the fixture never drew anything.
  assert.notEqual(contentStream([{ ...base, w: 40, h: 20 }]), empty, "this fixture draws nothing even when valid");

  assert.equal(contentStream([{ ...base, w: 0, h: 20 }]), empty, "a zero-WIDTH rect reached the page");
  assert.equal(contentStream([{ ...base, w: 40, h: 0 }]), empty, "a zero-HEIGHT rect reached the page");
});

test("⚠⚠ a circle with no radius draws NOTHING", () => {
  const empty = contentStream([]);
  const base = { op: "circle" as const, cx: 60, cy: 60, fill: "#003366" };
  assert.notEqual(contentStream([{ ...base, r: 8 }]), empty, "this fixture draws nothing even when valid");
  // A zero radius still produces a full `circlePath` — four béziers collapsed
  // onto a point — and a paint operator over it.
  assert.equal(contentStream([{ ...base, r: 0 }]), empty, "a zero-radius circle reached the page");
});

test("⚠⚠ an image with no width — or no height — draws NOTHING", () => {
  /**
   * ⚠ PRECONDITION: `if (!name || …)` short-circuits FIRST, so the src must be
   * one the page actually registered in `ctx.images` or both readings return
   * `""` for a reason that has nothing to do with the guard under test. The
   * `notEqual` below is what holds that precondition shut.
   */
  const src = bytesToImageSrc(encodePng(new Uint8Array(4 * 3 * 3).fill(120), 4, 3));
  const empty = contentStream([]);
  const base = { op: "image" as const, x: 20, y: 20, src };

  assert.notEqual(
    contentStream([{ ...base, w: 40, h: 20 }]),
    empty,
    "the fixture's src is not registered, so both readings return '' and this proves nothing",
  );

  assert.equal(contentStream([{ ...base, w: 0, h: 20 }]), empty, "a zero-WIDTH image reached the page");
  assert.equal(contentStream([{ ...base, w: 40, h: 0 }]), empty, "a zero-HEIGHT image reached the page");
});

/* --- What a shape is actually PAINTED with -------------------------------- */

test("⚠⚠ a filled shape is filled, a stroked one is stroked — `f`/`S`, never `B`", () => {
  /**
   * ⚠ The mutant: `if (fill && stroke) return "B\n"` → `||`. Every filled shape
   * gains an outline in its fill colour and every stroked one gains a fill.
   * ⛔ **THE FIXTURE MUST NOT SET BOTH**: a fill+stroke op emits `B\n` under both
   * readings and cannot tell them apart. ⛔ And `assert.match(pdf, /[fSB]\n/)`
   * passes either way — the operator has to be named and its twin excluded.
   */
  const fillOnly = contentStream([{ op: "rect", x: 10, y: 10, w: 40, h: 20, fill: "#003366" }]);
  assert.match(fillOnly, /^f$/m, "a fill-only rect is not painted with `f`");
  assert.doesNotMatch(fillOnly, /^B$/m, "a fill-only rect gained a stroke");

  const strokeOnly = contentStream([{ op: "rect", x: 10, y: 10, w: 40, h: 20, stroke: "#003366" }]);
  assert.match(strokeOnly, /^S$/m, "a stroke-only rect is not painted with `S`");
  assert.doesNotMatch(strokeOnly, /^B$/m, "a stroke-only rect gained a fill");

  // Both set is `B`, and it is the only case that should be.
  const both = contentStream([{ op: "rect", x: 10, y: 10, w: 40, h: 20, fill: "#003366", stroke: "#000000" }]);
  assert.match(both, /^B$/m, "a filled AND stroked rect is not painted with `B`");
});

test("⚠⚠ the emitted line width is the op's OWN width, floored at 0.1 — not flattened to it", () => {
  /**
   * ⚠ The mutant: `Math.max(0.1, (width ?? 1) * k)` → `Math.min`, which makes
   * **every stroke in the document a 0.1pt hairline**. ⛔ `assert.match(pdf,
   * /[\d.]+ w\n/)` passes — `0.1 w` matches it. The VALUE is the whole question.
   */
  const widthOf = (strokeWidth: number): number => {
    const stream = contentStream([{ op: "rect", x: 10, y: 10, w: 60, h: 20, stroke: "#000000", strokeWidth }]);
    const all = [...stream.matchAll(/^([\d.]+) w$/gm)].map((m) => Number(m[1]));
    assert.equal(all.length, 1, `expected one line-width operator, found ${JSON.stringify(all)}`);
    return all[0];
  };

  // ⚠ Compared as a RATIO to the op's own width, not to a literal: the stream is
  // in POINTS and the op is in page pixels, so `4` becomes 4.00 and not 4 exactly.
  assert.ok(Math.abs(widthOf(4) - 4) < 0.05, `a 4px stroke emitted ${widthOf(4)} pt`);
  assert.ok(Math.abs(widthOf(8) - 8) < 0.05, `an 8px stroke emitted ${widthOf(8)} pt`);

  // The floor is the other half of the same expression: a hairline is clamped UP
  // to 0.1, never down to its own value.
  assert.equal(widthOf(0.01), 0.1, "a sub-hairline stroke was not floored to 0.1");
});

/* --- Which FACE a run is set in ------------------------------------------- */

/** `A` as glyph 3 — a third face, so bold, italic and regular are all readable apart. */
const FACE_GAMMA = tinyFont([[0x41, 3]]);

test("⚠⚠ a boldItalic run with no boldItalic face falls to BOLD, not to regular", () => {
  /**
   * ⚠⚠ **TWO ROWS, ONE FIXTURE, BECAUSE BOTH GATE ON THE SAME CONDITION AND
   * FLIP IT THE SAME WAY.** `pdf.ts` decides this twice — once in the COLLECTION
   * pass (`pick`'s chain, `want === "boldItalic" ? [want,"bold","italic","regular"]
   * : [want,"regular"]`) and once at EMISSION (`want === "boldItalic" ? (at("bold")
   * ?? at("italic")) : undefined`). Negating either sends a boldItalic run to the
   * REGULAR face; negating the emission one additionally leaves it asking for a
   * face the collection pass never embedded, so the run drops off the embedded
   * path entirely and sets in Helvetica.
   *
   * ⚠ The three faces draw `A` as three DIFFERENT glyphs, so which one was
   * chosen is read straight out of the `Tj` string. A fixture whose faces agreed
   * about `A` would pass whichever was picked.
   */
  const ops: DrawOp[] = [
    { op: "text", x: 10, y: 20, text: "A", size: 12, family: "s", fill: "#000000", weight: 700, italic: true },
  ];
  const pdf = text(
    pagesToPdf([page(ops)], { faces: { regular: FACE_ALPHA, bold: FACE_BETA, italic: FACE_GAMMA } }),
  );

  assert.match(pdf, /<0002> Tj/, "a boldItalic run did not fall back to the BOLD face");
  assert.doesNotMatch(pdf, /<0001> Tj/, "a boldItalic run fell all the way to the regular face");
  assert.doesNotMatch(pdf, /<0003> Tj/, "a boldItalic run took italic ahead of bold");
});

test("⚠⚠ two family strings resolving to the SAME faces embed the font ONCE", () => {
  /**
   * ⚠ The mutant: `if (idx < 0 && resolved)` → `idx <= 0`, in the family CACHE
   * rather than in the fallback chain. It parts only when `famFaces.indexOf`
   * answers exactly 0 — a SECOND family string resolving to a face set already
   * in the table — and then it pushes a duplicate, so the same face is numbered
   * twice and embedded twice.
   *
   * ⛔ `assert.match(pdf, /\/FontFile2 \d+ 0 R/)`, the form this file already
   * used, **passes with the duplicate present.** A count is required, not a
   * presence — and the cost of getting it wrong is the whole font file, twice,
   * in a deliverable that gets emailed every month.
   */
  const t = { op: "text" as const, x: 10, text: "A", size: 12, fill: "#000000" };
  const pdf = text(
    pagesToPdf(
      [page([
        { ...t, y: 20, family: "Alpha, sans-serif" },
        { ...t, y: 40, family: "Beta, sans-serif" },
      ])],
      // ⚠ The single-family shorthand: every stack resolves to this ONE object,
      // which is what makes the second lookup hit index 0.
      { faces: { regular: FACE_ALPHA } },
    ),
  );

  assert.equal((pdf.match(/\/FontFile2/g) ?? []).length, 1, "the same face was embedded more than once");
  assert.equal(
    (pdf.match(/\/Subtype \/CIDFontType2/g) ?? []).length,
    1,
    "one face set produced more than one CIDFont",
  );
});

/* --- Which opacities become resources ------------------------------------- */

test("⚠⚠ a fully opaque op adds NO ExtGState — 1.0 is not an alpha", () => {
  /**
   * ⚠ The mutant: `a !== undefined && a < 1` → `a <= 1`, which admits 1.0 to the
   * alpha set. That is not inert: a real `<< /Type /ExtGState /ca 1 /CA 1 >>`
   * object is written, the page's `/ExtGState` resource gains an entry, and
   * `firstPage = firstAlpha + alphas.length` SHIFTS EVERY SUBSEQUENT OBJECT
   * NUMBER in the document.
   *
   * ⛔ The existing `assert.match(pdf, /\/ca 0\.68/)` passes — it constrains
   * nothing about what ELSE is in the resource dictionary.
   */
  const t = { op: "rect" as const, x: 10, w: 40, h: 20, fill: "#003366" };
  const pdf = text(pagesToPdf([page([{ ...t, y: 10, opacity: 0.68 }, { ...t, y: 40, opacity: 1 }])]));
  assert.match(pdf, /\/ca 0\.68/, "the translucent op lost its alpha");
  assert.equal(
    (pdf.match(/\/Type \/ExtGState/g) ?? []).length,
    1,
    "an opaque op was given an ExtGState of its own",
  );
  assert.doesNotMatch(pdf, /\/ca 1[^0-9.]/, "opacity 1 reached the file as an alpha");
});

test("page logo image annotation and CJK/Hebrew/Arabic Unicode text with FontLibrary emit valid PDF XObjects & CIDFontType2", () => {
  const pngSrc = bytesToImageSrc(encodePng(new Uint8Array([46, 125, 50, 46, 125, 50, 46, 125, 50, 46, 125, 50]), 2, 2));
  const pages = samplePages((t) => {
    t.annotations.push({
      id: "ann_logo_1",
      kind: "image",
      anchor: { kind: "page", x: 0.1, y: 0.05, onPage: null },
      to: null,
      text: "",
      width: 24,
      height: 16,
      fontSize: 9,
      color: "#1a1c20",
      fill: null,
      stroke: null,
      strokeWidth: 1,
      opacity: 1,
      bearingDeg: 0,
      src: pngSrc,
    });
  });
  const pdfStr = text(pagesToPdf(pages));
  assert.match(pdfStr, /\/Subtype \/Image/, "image logo XObject emitted");
  assert.match(pdfStr, /\/Im0 Do/, "image logo drawn on page stream");

  const uniPdf = text(
    pagesToPdf(
      [page([{ op: "text", x: 10, y: 20, text: "A — 工程表 · جدول · שלב", size: 11, fill: "#111111", family: "Alpha, sans-serif" }])],
      { faces: { regular: FACE_ALPHA } },
    ),
  );
  assert.match(uniPdf, /\/Subtype \/CIDFontType2/);
  assert.match(uniPdf, /\/ToUnicode/);
  assert.match(uniPdf, /begincodespacerange/);

  // Bold callout / text annotation emits weight 700 op cleanly.
  const boldPages = samplePages((t) => {
    t.annotations.push({
      id: "ann_bold",
      kind: "callout",
      anchor: { kind: "page", x: 0.2, y: 0.2, onPage: null },
      to: { kind: "page", x: 0.4, y: 0.4, onPage: null },
      text: "Hold point",
      width: 0,
      height: 0,
      fontSize: 10,
      bold: true,
      color: "#1a1c20",
      fill: "#fef9c3",
      stroke: "#ca8a04",
      strokeWidth: 2,
      opacity: 1,
      bearingDeg: 0,
      src: "",
    });
  });
  const boldTextOp = boldPages[0]!.ops.find((o): o is TextOp => o.op === "text" && o.text === "Hold point");
  assert.equal(boldTextOp?.weight, 700);
  const boldSvg = pageToSvg(boldPages[0]!);
  assert.match(boldSvg, /font-weight="700"/);
});

test("Output Designer V5 helpers alignPageAnnotations and snapAnnotationPosition work cleanly", async () => {
  const { createAnnotation, alignPageAnnotations, snapAnnotationPosition } = await import("./annotation");
  const a1 = createAnnotation({ kind: "text", text: "A", anchor: { kind: "page", x: 0.12, y: 0.2, onPage: null } });
  const a2 = createAnnotation({ kind: "text", text: "B", anchor: { kind: "page", x: 0.64, y: 0.52, onPage: null } });

  const aligned = alignPageAnnotations([a1, a2], [a1.id, a2.id], "left");
  assert.equal((aligned[0]!.anchor as { x: number }).x, 0.12);
  assert.equal((aligned[1]!.anchor as { x: number }).x, 0.12);

  const alignedTop = alignPageAnnotations([a1, a2], [a1.id, a2.id], "top");
  assert.equal((alignedTop[1]!.anchor as { y: number }).y, 0.2);

  const snap = snapAnnotationPosition(0.496, 0.205, [{ x: 0.75, y: 0.2 }]);
  assert.equal(snap.x, 0.5);
  assert.equal(snap.y, 0.2);
  assert.equal(snap.guides.length, 2);
});
