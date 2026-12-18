import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assemblePack,
  contentsPages,
  coverPage,
  PACK_BODY_PT,
  PACK_CELL_PAD,
  PACK_FOOTER,
  PACK_PAGE_SIZES,
  PACK_TABLE_PT,
  packPageGeometry,
  tableColumns,
  tablePages,
  textPages,
  type PackStyle,
  type PackTable,
} from "./packPages";
import { estimateTextWidth, type PlottedPage, type TextOp } from "./draw";
import { bytesToImageSrc, encodePng } from "./image";
import { pagesToPdf } from "./pdf";
import { pagesToSvg } from "./svg";

/**
 * §12.10's PACK — its own pages and the assembler that binds them into one numbered run. These pin what a reader of
 * the printed pack relies on: nothing is lost across a page break, the contents points at the page the section is
 * really on, every page but the cover says where it is in the pack, and it all turns into a real PDF and SVG.
 */

const A4: PackStyle = { size: "A4 portrait", family: "Liberation Sans" };
const pt = (v: number) => (v / 72) * 96;
const mm = (v: number) => (v * 96) / 25.4;
const textOps = (p: PlottedPage): TextOp[] => p.ops.filter((o): o is TextOp => o.op === "text");
const texts = (p: PlottedPage) => textOps(p).map((o) => o.text);
const FOOTER = /Page \d+ of \d+$/;
const footerOf = (p: PlottedPage) => textOps(p).find((o) => FOOTER.test(o.text) && o.anchor === "end" && o.size === pt(PACK_FOOTER.pt));

test("⛔ the sizes are the model's, and each is the paper it names at 96 dpi", () => {
  assert.deepEqual([...PACK_PAGE_SIZES], ["A4 portrait", "A4 landscape", "A3 landscape", "11x17 landscape", "ARCH D landscape"]);
  assert.deepEqual(packPageGeometry("A4 portrait"), { widthMm: 210, heightMm: 297, widthPx: 794, heightPx: 1123 });
  assert.deepEqual(packPageGeometry("A4 landscape"), { widthMm: 297, heightMm: 210, widthPx: 1123, heightPx: 794 });
  assert.deepEqual(packPageGeometry("A3 landscape"), { widthMm: 420, heightMm: 297, widthPx: 1587, heightPx: 1123 });
  assert.deepEqual(packPageGeometry("11x17 landscape"), { widthMm: 431.8, heightMm: 279.4, widthPx: 1632, heightPx: 1056 });
  assert.deepEqual(packPageGeometry("ARCH D landscape"), { widthMm: 914.4, heightMm: 609.6, widthPx: 3456, heightPx: 2304 });
});

test("⛔ the cover prints the title and its provenance — data date and snapshot — IN the page", () => {
  const cover = (dataDate: string | null) =>
    coverPage({ title: "Riverside Tower", subtitle: "Monthly report", organisation: "Acme Build", logo: null, dataDate, snapshotName: "August close", style: A4 });
  const p = cover("2026-08-31");
  assert.ok(texts(p).includes("Riverside Tower"));
  assert.ok(texts(p).includes("Monthly report"));
  assert.ok(texts(p).includes("Acme Build"));
  assert.ok(texts(p).includes("Data date 2026-08-31"));
  assert.ok(texts(p).includes("Snapshot August close"));
  assert.ok(!texts(p).includes("No data date set"), "a dated cover also said it had no data date");
  const q = cover(null);
  assert.ok(texts(q).includes("No data date set"));
  assert.ok(!texts(q).some((t) => t.startsWith("Data date")));
  assert.deepEqual([p.widthMm, p.heightMm, p.bleedPx], [210, 297, 0]);
});

test("⚠ the cover's logo keeps its own aspect ratio; one that cannot be read says so rather than vanishing", () => {
  const rgb = new Uint8Array(40 * 10 * 3).fill(200);
  const logo = bytesToImageSrc(encodePng(rgb, 40, 10));
  const p = coverPage({ title: "T", subtitle: "", organisation: "", logo, dataDate: null, snapshotName: "S", style: A4 });
  const img = p.ops.find((o) => o.op === "image");
  assert.ok(img && img.op === "image");
  assert.ok(Math.abs(img.w / img.h - 4) < 1e-9, `the logo was squashed to ${img.w}×${img.h}`);
  const bad = coverPage({ title: "T", subtitle: "", organisation: "", logo: "data:image/png;base64,AAAA", dataDate: null, snapshotName: "S", style: A4 });
  assert.equal(bad.ops.filter((o) => o.op === "image").length, 0);
  assert.ok(texts(bad).includes("Logo could not be embedded"));
});

test("⛔ contents lists every section — number, title and first page on ONE line — appendices lettered as given", () => {
  const sections = [
    { number: "1", title: "Narrative", firstPage: 3 },
    { number: "2", title: "Programme", firstPage: 4 },
    { number: "A", title: "Change register", firstPage: 9 },
    { number: "B", title: "Quality scorecard", firstPage: 12 },
  ];
  const [p, ...rest] = contentsPages({ sections, style: A4 });
  assert.equal(rest.length, 0);
  for (const s of sections) {
    const title = textOps(p).find((o) => o.text === s.title);
    assert.ok(title, `${s.title} is not in the contents`);
    const onLine = textOps(p).filter((o) => o.y === title.y).map((o) => o.text);
    assert.ok(onLine.includes(s.number), `${s.title} lost its number ${s.number}`);
    assert.ok(onLine.includes(String(s.firstPage)), `${s.title} does not show page ${s.firstPage}`);
  }
  // ⚠ Control: the numbers are the caller's, in order — nothing renumbered "A" to "3".
  const numbers = textOps(p).filter((o) => o.weight === 700 && o.size === pt(11) && o.x === textOps(p).find((n) => n.text === "1")!.x).map((o) => o.text);
  assert.deepEqual(numbers, ["1", "2", "A", "B"]);
});

test("⚠ a long title in the contents is cut short of its page number, never through it", () => {
  const long = "A very long section title that goes on and on well beyond anything the column could hold ".repeat(3).trim();
  const [p] = contentsPages({ sections: [{ number: "1", title: long, firstPage: 123 }], style: A4 });
  const title = textOps(p).find((o) => o.text.endsWith("…"));
  const num = textOps(p).find((o) => o.text === "123");
  assert.ok(title && num, "the long title was not truncated");
  assert.ok(title.x + estimateTextWidth(title.text, title.size) < num.x - estimateTextWidth("123", num.size), "the title runs into the page number");
});

test("⛔ contents that span two pages shift every first page by the extra page", () => {
  const section = (i: number, pages = 1) => ({ number: String(i + 1), title: `Section ${i + 1}`, kind: "narrative", pages: Array.from({ length: pages }, () => textPages({ title: `S${i}`, text: "x", style: A4 })[0]) });
  const many = Array.from({ length: 60 }, (_, i) => section(i));
  const pack = assemblePack({ title: "Pack", cover: coverPage({ title: "Pack", subtitle: "", organisation: "", logo: null, dataDate: null, snapshotName: "S", style: A4 }), includeContents: true, sections: many, style: A4 });
  const contents = pack.sections.find((s) => s.kind === "contents")!;
  assert.ok(contents.pageCount >= 2, "sixty sections fitted one contents page — the test does not exercise the shift");
  // Cover is 1, contents 2..(1+k), so section i starts at 2 + k + i.
  const printed = new Map<string, string>();
  for (const p of pack.pages.slice(1, 1 + contents.pageCount)) {
    for (const o of textOps(p)) {
      if (!o.text.startsWith("Section ")) continue;
      const num = textOps(p).find((n) => n.y === o.y && n.anchor === "end" && n !== o && !FOOTER.test(n.text));
      printed.set(o.text, num!.text);
    }
  }
  assert.equal(printed.size, 60, "a section is missing from the contents");
  many.forEach((s, i) => {
    const landed = pack.sections.find((x) => x.title === s.title)!.firstPage;
    assert.equal(landed, 2 + contents.pageCount + i);
    assert.equal(printed.get(s.title), String(landed), `contents says ${s.title} is on ${printed.get(s.title)} but it landed on ${landed}`);
  });
  // ⚠ Control: a short pack has ONE contents page, and its first section is on page 3.
  const few = assemblePack({ title: "Pack", cover: pack.pages[0], includeContents: true, sections: many.slice(0, 3), style: A4 });
  assert.equal(few.sections.find((s) => s.kind === "contents")!.pageCount, 1);
  assert.equal(few.sections.find((s) => s.title === "Section 1")!.firstPage, 3);
});

test("⛔ narrative keeps every word across pages, and bullets render as bullets", () => {
  const words = Array.from({ length: 1800 }, (_, i) => `word${i}`);
  const text = [words.slice(0, 600).join(" "), words.slice(600, 1200).join(" "), words.slice(1200).map((w) => w).join(" ")].join("\n\n");
  const pages = textPages({ title: "Narrative", text, style: A4 });
  assert.ok(pages.length > 1, "1,800 words fitted on one A4 page");
  assert.deepEqual(pages.map((p) => [p.index, p.total]), pages.map((_, i) => [i + 1, pages.length]));
  const body = pages.flatMap((p) => textOps(p).filter((o) => o.size === pt(PACK_BODY_PT)).map((o) => o.text));
  assert.deepEqual(body.join(" ").split(" "), words, "a word went missing, or was duplicated, between pages");
  // Every body line stays inside the page.
  for (const p of pages) for (const o of textOps(p).filter((o) => o.size === pt(PACK_BODY_PT))) assert.ok(o.y <= p.heightPx - mm(15) + pt(PACK_BODY_PT) * 1.5, `a line ran off the foot of page ${p.index}`);

  const b = textPages({ title: "Risks", text: "Top risks this month:\n\n- Crane lift delayed\n- Façade supplier late\n\nClosing words.", style: A4 })[0];
  const bullets = textOps(b).filter((o) => o.text === "•");
  assert.equal(bullets.length, 2);
  const crane = textOps(b).find((o) => o.text === "Crane lift delayed")!;
  const intro = textOps(b).find((o) => o.text === "Top risks this month:")!;
  assert.ok(crane.x > intro.x, "the bullet's text is not indented");
  assert.equal(bullets[0].y, crane.y, "the bullet marker is not on its item's line");
  assert.ok(!texts(b).some((t) => t.startsWith("- ")), "the '- ' marker printed literally");
  // ⚠ Control: plain paragraphs get no bullet.
  assert.equal(textOps(textPages({ title: "T", text: "one\n\ntwo", style: A4 })[0]).filter((o) => o.text === "•").length, 0);
});

const table = (rows: PackTable["rows"]): PackTable => ({
  title: "Change register",
  notes: ["Since snapshot July close"],
  columns: [
    { name: "Activity", width: 3 },
    { name: "Field", width: 2 },
    { name: "Change", width: 1, align: "right" },
  ],
  rows,
  empty: "No changes since July close.",
});

test("⛔ a table repeats its header on every page and loses no row across pages", () => {
  const rows = Array.from({ length: 150 }, (_, i) => ({ cells: [`Row ${i}`, "Finish", `+${i}d`] }));
  const pages = tablePages({ table: table(rows), style: A4 });
  assert.ok(pages.length > 1, "150 rows fitted one page — the test does not exercise pagination");
  for (const p of pages) {
    for (const c of ["Activity", "Field", "Change"]) assert.ok(textOps(p).some((o) => o.text === c && o.weight === 700), `page ${p.index} lost the ${c} header`);
  }
  const printed = pages.flatMap((p) => texts(p).filter((t) => /^Row \d+$/.test(t)));
  assert.deepEqual(printed, rows.map((r) => r.cells[0]), "a row went missing, repeated, or moved between pages");
  // ⚠ "Printed" means ON the page: a row drawn below the bottom margin is in the op list and lost on paper.
  for (const p of pages) for (const o of textOps(p).filter((o) => /^Row \d+$/.test(o.text))) assert.ok(o.y <= p.heightPx - mm(15), `${o.text} is below the foot of page ${p.index}`);
  assert.ok(texts(pages[0]).includes("Since snapshot July close"));
  // ⚠ Control: a short table is ONE page.
  assert.equal(tablePages({ table: table(rows.slice(0, 5)), style: A4 }).length, 1);
});

test("⛔ an over-long cell is cut with … inside its OWN column, never into the next", () => {
  const long = "Install curtain wall panels on the north elevation levels 12 to 18 inclusive";
  const t = table([{ cells: [long, "Finish", "+3d"] }]);
  const [p] = tablePages({ table: t, style: A4 });
  const cols = tableColumns(t, A4);
  const cell = textOps(p).find((o) => o.text.startsWith("Install"))!;
  assert.ok(cell.text.endsWith("…"), `the cell was not truncated: ${cell.text}`);
  assert.ok(cell.x >= cols[0].x, "the cell starts before its column");
  assert.ok(cell.x + estimateTextWidth(cell.text, pt(PACK_TABLE_PT)) <= cols[0].x + cols[0].w - PACK_CELL_PAD + 1e-9, "the cell overflows into the next column");
  // ⚠ Control: a cell that fits is printed whole.
  assert.ok(texts(p).includes("Finish"));
  // A right-aligned column ends at its right padding.
  const change = textOps(p).find((o) => o.text === "+3d")!;
  assert.equal(change.anchor, "end");
  assert.ok(Math.abs(change.x - (cols[2].x + cols[2].w - PACK_CELL_PAD)) < 1e-9);
});

test("⛔ an empty table prints its `empty` line and no header", () => {
  const [p, ...rest] = tablePages({ table: table([]), style: A4 });
  assert.equal(rest.length, 0);
  assert.ok(texts(p).includes("No changes since July close."));
  assert.ok(!texts(p).includes("Activity"), "an empty table still drew its header");
  // ⚠ Control: a table WITH rows does not print the empty line.
  assert.ok(!texts(tablePages({ table: table([{ cells: ["a", "b", "c"] }]), style: A4 })[0]).includes("No changes since July close."));
});

test("⚠ tone colours a row's LAST cell only; bold rows print bold", () => {
  const [p] = tablePages({ table: table([{ cells: ["Late", "Finish", "+9d"], tone: "bad" }, { cells: ["Early", "Finish", "-2d"], tone: "good" }, { cells: ["Plain", "Start", "+1d"], tone: null }, { cells: ["Total", "", "8d"], bold: true }]), style: A4 });
  const fill = (t: string) => textOps(p).find((o) => o.text === t)!.fill;
  assert.equal(fill("+9d"), "#c53030");
  assert.equal(fill("-2d"), "#2f855a");
  assert.notEqual(fill("Late"), "#c53030", "tone coloured a cell other than the last");
  assert.notEqual(fill("+1d"), "#c53030");
  assert.notEqual(fill("+1d"), "#2f855a");
  assert.equal(textOps(p).find((o) => o.text === "Total")!.weight, 700);
  assert.notEqual(textOps(p).find((o) => o.text === "Plain")!.weight, 700);
});

/** A fake plotter page: 1000×500 px, a bleed, and its own left-aligned caption in the bottom margin. */
const programmePage = (): PlottedPage => ({
  index: 1,
  total: 1,
  widthPx: 1000,
  heightPx: 500,
  widthMm: 264.6,
  heightMm: 132.3,
  bleedPx: 12,
  ops: [
    { op: "rect", x: 100, y: 50, w: 200, h: 100, fill: "#123456" },
    { op: "text", x: 57, y: 500 - 12 - mm(12) / 2, text: "Page 1 of 1", size: pt(7), family: "F", fill: "#5f6b76", baseline: "middle" },
  ],
});

function samplePack() {
  const cover = coverPage({ title: "Riverside Tower", subtitle: "Monthly report", organisation: "Acme", logo: null, dataDate: "2026-08-31", snapshotName: "August close", style: A4 });
  const narrative = textPages({ title: "Narrative", text: Array.from({ length: 900 }, (_, i) => `w${i}`).join(" "), style: A4 });
  const programme = [programmePage()];
  const changes = tablePages({ table: table(Array.from({ length: 80 }, (_, i) => ({ cells: [`Row ${i}`, "Finish", "+1d"] }))), style: A4 });
  const sections = [
    { number: "1", title: "Narrative", kind: "narrative", pages: narrative },
    { number: "2", title: "Programme", kind: "programme", pages: programme },
    { number: "A", title: "Change register", kind: "changes", pages: changes },
  ];
  return { cover, sections, pack: assemblePack({ title: "Riverside Tower", cover, includeContents: true, sections, style: A4 }) };
}

test("⛔ assemblePack numbers pages 1..N with total N, and each section's firstPage is where it landed", () => {
  const { sections, pack } = samplePack();
  const N = pack.pages.length;
  assert.equal(N, 1 + 1 + sections.reduce((n, s) => n + s.pages.length, 0));
  assert.deepEqual(pack.pages.map((p) => p.index), pack.pages.map((_, i) => i + 1));
  assert.ok(pack.pages.every((p) => p.total === N));
  assert.deepEqual(pack.sections.map((s) => s.kind), ["cover", "contents", "narrative", "programme", "changes"]);
  for (const s of sections) {
    const rec = pack.sections.find((x) => x.kind === s.kind)!;
    assert.equal(rec.pageCount, s.pages.length);
    // The section's own first op (its background) is the first op of the page its firstPage names.
    assert.equal(pack.pages[rec.firstPage - 1].ops[0], s.pages[0].ops[0], `${s.title}'s firstPage ${rec.firstPage} is not where it landed`);
  }
  // ⚠ The caller's pages are copies, not mutated: the programme still says it is page 1 of 1 with its own ops.
  assert.deepEqual([sections[1].pages[0].index, sections[1].pages[0].total, sections[1].pages[0].ops.length], [1, 1, 2]);
});

test("⛔ each page keeps its OWN size — a programme page among A4 pages is not forced to A4", () => {
  const { pack } = samplePack();
  const prog = pack.pages[pack.sections.find((s) => s.kind === "programme")!.firstPage - 1];
  assert.deepEqual([prog.widthPx, prog.heightPx, prog.bleedPx], [1000, 500, 12]);
  // ⚠ Control: the pack's own pages ARE A4.
  assert.deepEqual([pack.pages[1].widthMm, pack.pages[1].heightMm], [210, 297]);
});

test("⛔ every page but the cover carries the running footer: pack, section, Page n of N", () => {
  const { pack } = samplePack();
  const N = pack.pages.length;
  assert.equal(footerOf(pack.pages[0]), undefined, "the cover carries a running footer");
  // ⚠ Control: page 2 (contents) does.
  assert.equal(footerOf(pack.pages[1])?.text, `Riverside Tower · Contents · Page 2 of ${N}`);
  for (const s of pack.sections.filter((x) => x.kind !== "cover" && x.kind !== "contents")) {
    for (let n = s.firstPage; n < s.firstPage + s.pageCount; n++) {
      const f = footerOf(pack.pages[n - 1]);
      assert.ok(f, `page ${n} has no running footer`);
      assert.equal(f.text, `Riverside Tower · ${s.number} ${s.title} · Page ${n} of ${N}`);
    }
  }
});

test("⚠ the footer sits in the bottom margin, inset from the trim, and gives way to text already there", () => {
  const { pack } = samplePack();
  const a4 = pack.pages[1];
  const f = footerOf(a4)!;
  assert.ok(Math.abs(f.y - (a4.heightPx - mm(PACK_FOOTER.aboveTrimMm))) < 1e-9);
  assert.ok(Math.abs(f.x - (a4.widthPx - mm(PACK_FOOTER.insetMm))) < 1e-9);
  const prog = pack.pages[pack.sections.find((s) => s.kind === "programme")!.firstPage - 1];
  const g = footerOf(prog)!;
  assert.ok(Math.abs(g.y - (500 - 12 - mm(PACK_FOOTER.aboveTrimMm))) < 1e-9, "the footer ignored the page's bleed vertically");
  assert.ok(Math.abs(g.x - (1000 - 12 - mm(PACK_FOOTER.insetMm))) < 1e-9, "the footer ignored the page's bleed horizontally");
  assert.equal(g.text, `Riverside Tower · 2 Programme · Page ${prog.index} of ${prog.total}`, "a 12 mm-margin caption forced the footer to truncate");

  // A page whose own caption sits LOW and runs wide (an 4 mm-high band, as an 8 mm-margin template draws it).
  const crowded: PlottedPage = { ...programmePage(), bleedPx: 0, ops: [{ op: "text", x: 40, y: 500 - mm(4), text: "x".repeat(160), size: pt(7), family: "F", fill: "#000", baseline: "middle" }] };
  const out = assemblePack({ title: "Riverside Tower", cover: null, includeContents: false, sections: [{ number: "2", title: "Programme", kind: "programme", pages: [crowded] }], style: A4 });
  const h = footerOf(out.pages[0])!;
  assert.ok(h.text.endsWith("Page 1 of 1"), "the page number was lost to the collision");
  const capRight = 40 + estimateTextWidth("x".repeat(160), pt(7));
  assert.ok(h.x - estimateTextWidth(h.text, h.size) >= capRight, "the footer overprints the plotter's caption");
});

test("⛔ the assembled pack becomes a real PDF and real SVG through the plotter's own paths", () => {
  const { pack } = samplePack();
  const pdf = pagesToPdf(pack.pages);
  assert.equal(new TextDecoder("latin1").decode(pdf.subarray(0, 5)), "%PDF-");
  const pageCount = (new TextDecoder("latin1").decode(pdf).match(/\/Type\s*\/Page\b/g) ?? []).length;
  assert.equal(pageCount, pack.pages.length, "the PDF does not have one page per pack page");
  const svgs = pagesToSvg(pack.pages);
  assert.equal(svgs.length, pack.pages.length);
  for (const s of svgs) assert.match(s, /^<svg[\s\S]*<\/svg>\s*$/);
  assert.match(svgs[0], /Data date 2026-08-31/);
});

// ── the 0.6.2 mutation sweep: each case sits ON the value that separates the code from its mutant ──────────────

test("⛔ the cover's logo fits INSIDE its 60×25 mm box, and the title starts a third of the way down", () => {
  const rgb = new Uint8Array(40 * 10 * 3).fill(200);
  const p = coverPage({ title: "T", subtitle: "", organisation: "", logo: bytesToImageSrc(encodePng(rgb, 40, 10)), dataDate: null, snapshotName: "S", style: A4 });
  const img = p.ops.find((o) => o.op === "image");
  assert.ok(img && img.op === "image");
  // 40×10 is width-bound: it fills the box's 60 mm and stays 15 mm tall — never scaled up to the 25 mm height.
  assert.ok(Math.abs(img.w - mm(60)) < 1e-9 && Math.abs(img.h - mm(15)) < 1e-9, `the logo is ${img.w}×${img.h}, not inside 60×25 mm`);
  // ⚠ The title at a third of the page (0.32 × 1123 px), well below the logo's foot + 20 mm (60 mm, 227 px).
  const title = textOps(p).find((o) => o.text === "T")!;
  assert.ok(Math.abs(title.y - 1123 * 0.32) < 1e-9, `the title sits at ${title.y}`);
  // Its accent rule is 80 mm long — the page is wider than that, so the rule does not run the full measure.
  const rule = p.ops.find((o) => o.op === "line" && o.strokeWidth === 3);
  assert.ok(rule && rule.op === "line" && Math.abs(rule.x2 - rule.x1 - mm(80)) < 1e-9, "the title rule is not 80 mm");
});

test("⛔ the cover's provenance ends ON the bottom margin — the snapshot line last, the data date one line above", () => {
  const p = coverPage({ title: "T", subtitle: "", organisation: "", logo: null, dataDate: "2026-08-31", snapshotName: "August close", style: A4 });
  const at = (t: string) => textOps(p).find((o) => o.text === t)!.y;
  assert.ok(Math.abs(at("Snapshot August close") - (1123 - mm(15))) < 1e-9, "the provenance does not end on the bottom margin");
  assert.ok(Math.abs(at("Snapshot August close") - at("Data date 2026-08-31") - pt(11) * 1.4) < 1e-9);
});

test("⚠ a builder's FIRST page carries the plain heading, and only the pages after it say (continued)", () => {
  const headingsOf = (pages: PlottedPage[]) => pages.map((p) => textOps(p).find((o) => o.weight === 700 && o.size === pt(16))!.text);
  const sections = Array.from({ length: 60 }, (_, i) => ({ number: String(i + 1), title: `Section ${i + 1}`, firstPage: i + 3 }));
  const contents = headingsOf(contentsPages({ sections, style: A4 }));
  assert.deepEqual([contents[0], contents[1]], ["Contents", "Contents (continued)"]);
  const words = Array.from({ length: 1800 }, (_, i) => `word${i}`).join(" ");
  const text = headingsOf(textPages({ title: "Narrative", text: words, style: A4 }));
  assert.deepEqual([text[0], text[1]], ["Narrative", "Narrative (continued)"]);
  const rows = Array.from({ length: 150 }, (_, i) => ({ cells: [`Row ${i}`, "Finish", `+${i}d`] }));
  const tbl = headingsOf(tablePages({ table: table(rows), style: A4 }));
  assert.deepEqual([tbl[0], tbl[1]], ["Change register", "Change register (continued)"]);
});

test("⚠ narrative: the first paragraph starts where a contents row would — no paragraph gap above it", () => {
  // ⚠ Both builders start their body at `heading(...) + size` at 11 pt, so under the same title the first body line
  //   and the first contents row share a y. A gap before paragraph ONE would push the narrative down.
  const [t] = textPages({ title: "Contents", text: "Hello", style: A4 });
  const [c] = contentsPages({ sections: [{ number: "1", title: "Hello", firstPage: 3 }], style: A4 });
  assert.equal(textOps(t).find((o) => o.text === "Hello")!.y, textOps(c).find((o) => o.text === "Hello")!.y);
});

test("⛔ a line break typed INSIDE a paragraph is kept as a new line of the same block", () => {
  const [p] = textPages({ title: "Site", text: "Site office\nUnit 4, Riverside\n\nAfter the gap", style: A4 });
  const y = (t: string) => textOps(p).find((o) => o.text === t)!.y;
  const lineH = pt(PACK_BODY_PT) * 1.45;
  assert.ok(Math.abs(y("Unit 4, Riverside") - y("Site office") - lineH) < 1e-9, "the typed line break was lost, or opened a new paragraph");
  // ⚠ Control: a blank line IS a new paragraph, with its gap.
  assert.ok(Math.abs(y("After the gap") - y("Unit 4, Riverside") - lineH - pt(PACK_BODY_PT) * 0.6) < 1e-9);
  assert.equal(textOps(p).filter((o) => o.text === "•").length, 0);
});

/**
 * The running footer's own band, computed as `runningFooter` computes it: `size` 7 pt, anchored `aboveTrimMm` above
 * the trim and `insetMm` in from it. The same expressions in the same order, so the values are bit-identical.
 */
const footerGeometry = (page: PlottedPage) => {
  const size = pt(PACK_FOOTER.pt);
  const y = page.heightPx - page.bleedPx - (PACK_FOOTER.aboveTrimMm * 96) / 25.4;
  return { x: page.widthPx - page.bleedPx - mm(PACK_FOOTER.insetMm), top: y - size * 0.6, bottom: y + size * 0.6 };
};

test("⚠ the footer's collision test ON its edges: text touching the band counts, text starting at the footer's edge does not", () => {
  const assembleWith = (op: PlottedPage["ops"][number]) => {
    const page: PlottedPage = { ...programmePage(), bleedPx: 0, ops: [op] };
    return footerOf(assemblePack({ title: "Riverside Tower", cover: null, includeContents: false, sections: [{ number: "2", title: "Programme", kind: "programme", pages: [page] }], style: A4 }).pages[0])!.text;
  };
  const g = footerGeometry({ ...programmePage(), bleedPx: 0 });
  const whole = "Riverside Tower · 2 Programme · Page 1 of 1";
  const wide = "x".repeat(200);
  // A wide caption whose band ENDS exactly where the footer's begins (a top-baselined 8 px run: [y, y + 8]).
  assert.notEqual(assembleWith({ op: "text", x: 40, y: g.top - 8, text: wide, size: 8, family: "F", fill: "#000", baseline: "top" }), whole, "text touching the band from above was ignored");
  // …and one whose band STARTS exactly where the footer's ends.
  assert.notEqual(assembleWith({ op: "text", x: 40, y: g.bottom, text: wide, size: 8, family: "F", fill: "#000", baseline: "top" }), whole, "text touching the band from below was ignored");
  // ⚠ Control: clear of the band, it is ignored.
  assert.equal(assembleWith({ op: "text", x: 40, y: g.top - 9, text: wide, size: 8, family: "F", fill: "#000", baseline: "top" }), whole);
  // Text that STARTS at the footer's own right edge is beyond it, so the footer keeps its words.
  assert.equal(assembleWith({ op: "text", x: g.x, y: g.top, text: "far right", size: 8, family: "F", fill: "#000", baseline: "top" }), whole);
});

test("⚠ the footer measures a 600-weight caption as BOLD — the width it really prints at", () => {
  // Bold twice as wide as regular, so which one the footer measured decides how far it must give way.
  const measure = (t: string, size: number, bold?: boolean) => t.length * size * (bold ? 1 : 0.5);
  const style: PackStyle = { ...A4, measure };
  const g = footerGeometry({ ...programmePage(), bleedPx: 0 });
  const footer = (weight: number) => {
    const page: PlottedPage = { ...programmePage(), bleedPx: 0, ops: [{ op: "text", x: 40, y: g.top, text: "x".repeat(90), size: 8, family: "F", fill: "#000", baseline: "top", weight }] };
    return footerOf(assemblePack({ title: "Riverside Tower", cover: null, includeContents: false, sections: [{ number: "2", title: "Programme", kind: "programme", pages: [page] }], style }).pages[0])!.text;
  };
  // 90 × 8 = 720 px bold reaches x 760, too far right for the footer's words; regular (360 px) only x 400.
  assert.equal(footer(600), footer(700), "a 600 weight was measured as regular");
  assert.notEqual(footer(600), footer(400), "the control: a regular caption leaves the footer more room");
});
