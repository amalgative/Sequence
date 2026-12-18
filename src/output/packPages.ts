import { PACK_PAGE_SIZES, type PackPageSize } from "../model/pack";
import { wrap } from "./dashboardPage";
import { estimateTextWidth, fitText, type MeasureText, type PlottedPage, type TextOp } from "./draw";
import { readImageSrc } from "./image";

/**
 * §12.10 — a PACK's own pages (cover, contents, narrative, tables) and the assembler that binds a pack's
 * sections into ONE run of pages. Drawn with the plotter's own ops, so `pagesToPdf` and `pagesToSvg` turn a
 * pack into a file exactly as they do a Gantt — one printing path, not a second (the reasoning `dashboardPage.ts`
 * already carries).
 *
 * ⚠ Pure: no DOM, no store, no clock. A pack reproduced from the same inputs is the same pages — §12.10's
 * "reproducing last month's identically" is a property of this module, not a hope about its callers.
 *
 * ⚠ The page sizes are the MODEL's (`model/pack.ts`), re-exported here: the model cannot import `output/`, and
 * two lists of sizes would be two things to keep in step.
 */

export { PACK_PAGE_SIZES, type PackPageSize };

export interface PackStyle {
  size: PackPageSize;
  family: string;
  measure?: MeasureText;
  /** The pack's branding colour — §12.10's "the pack carries the branding". */
  accent?: string;
}

/** 96 dpi, like `DASHBOARD_PAGE` — so a dashboard and a pack page drawn side by side agree on scale. */
export const PACK_DPI = 96;
const PX = PACK_DPI / 25.4;
const mm = (v: number) => v * PX;
/** Points → page pixels at the pack's dpi. `plot.ts`'s `ptToPx`, inlined rather than dragging the plotter in. */
const pt = (v: number) => (v / 72) * PACK_DPI;

const SIZES_MM: Record<PackPageSize, { widthMm: number; heightMm: number }> = {
  "A4 portrait": { widthMm: 210, heightMm: 297 },
  "A4 landscape": { widthMm: 297, heightMm: 210 },
  "A3 landscape": { widthMm: 420, heightMm: 297 },
  "11x17 landscape": { widthMm: 431.8, heightMm: 279.4 },
  "ARCH D landscape": { widthMm: 914.4, heightMm: 609.6 },
};

/** A pack page size in millimetres and pixels. */
export function packPageGeometry(size: PackPageSize): { widthMm: number; heightMm: number; widthPx: number; heightPx: number } {
  const s = SIZES_MM[size];
  return { ...s, widthPx: Math.round(mm(s.widthMm)), heightPx: Math.round(mm(s.heightMm)) };
}

/** `dashboardPage.ts`'s colours, so a pack's dashboard page and its own pages read as one document. */
const C = {
  text: "#1b1f24",
  dim: "#5f6b76",
  line: "#c9d1d9",
  background: "#ffffff",
  card: "#f6f8fa",
  good: "#2f855a",
  bad: "#c53030",
};
export const PACK_DEFAULT_ACCENT = "#1f4e79";

const MARGIN_MM = 15;

/** Everything a page builder needs, resolved once. */
function frame(style: PackStyle) {
  const g = packPageGeometry(style.size);
  const margin = mm(MARGIN_MM);
  const measure = style.measure ?? estimateTextWidth;
  const accent = style.accent ?? PACK_DEFAULT_ACCENT;
  return { ...g, margin, measure, accent, family: style.family, left: margin, right: g.widthPx - margin, width: g.widthPx - margin * 2, bottom: g.heightPx - margin };
}
type Frame = ReturnType<typeof frame>;

function blank(f: Frame): PlottedPage {
  return { index: 1, total: 1, widthPx: f.widthPx, heightPx: f.heightPx, widthMm: f.widthMm, heightMm: f.heightMm, bleedPx: 0, ops: [{ op: "rect", x: 0, y: 0, w: f.widthPx, h: f.heightPx, fill: C.background }] };
}

function textOp(f: Frame, x: number, y: number, text: string, size: number, fill = C.text, extra: Partial<TextOp> = {}): TextOp {
  return { op: "text", x, y, text, size, family: f.family, fill, ...extra };
}

/** Number a builder's own pages 1..n; the assembler renumbers them across the pack. */
const numbered = (pages: PlottedPage[]): PlottedPage[] => pages.map((p, i) => ({ ...p, index: i + 1, total: pages.length }));

/** A bold run wrapped by BOLD advances — `wrap` measures regular, and bold is wider (draw.ts's `MeasureText` note). */
const wrapBold = (text: string, size: number, width: number, measure: MeasureText) => wrap(text, size, width, (t, s) => measure(t, s, true));

/** A section heading with an accent rule under it; returns the y the body starts at. */
function heading(f: Frame, page: PlottedPage, title: string): number {
  const size = pt(16);
  const lines = wrapBold(title, size, f.width, f.measure);
  let y = f.margin + size;
  for (const l of lines) {
    page.ops.push(textOp(f, f.left, y, l, size, C.text, { weight: 700 }));
    y += size * 1.25;
  }
  const rule = y - size * 0.25 + mm(1);
  page.ops.push({ op: "line", x1: f.left, y1: rule, x2: f.right, y2: rule, stroke: f.accent, strokeWidth: 1.5 });
  return rule + mm(6);
}

// ---------------------------------------------------------------------------
// Cover
// ---------------------------------------------------------------------------

/**
 * The cover. ⚠ The provenance block is IN THE PAGE: §12.11 says every plotted output records its data date and
 * snapshot on the page, not in a file property — a printed pack has no file properties.
 */
export function coverPage(input: { title: string; subtitle: string; organisation: string; logo: string | null; dataDate: string | null; snapshotName: string; style: PackStyle }): PlottedPage {
  const f = frame(input.style);
  const page = blank(f);
  const ops = page.ops;
  // The branding band down the left edge — the one place the accent is used as a fill.
  ops.push({ op: "rect", x: 0, y: 0, w: mm(8), h: f.heightPx, fill: f.accent });

  let y = f.margin;
  if (input.logo) {
    const box = { w: mm(60), h: mm(25) };
    const png = readImageSrc(input.logo);
    if (png) {
      // ⚠ The logo keeps its OWN aspect ratio inside the box — `annotation.ts`'s rule: nothing squashes a logo.
      const s = Math.min(box.w / png.width, box.h / png.height);
      ops.push({ op: "image", x: f.left, y, w: png.width * s, h: png.height * s, src: input.logo });
    } else {
      // ⚠ Visible, never silent — `image.ts`: a logo that vanishes from a client's PDF is the worst outcome.
      ops.push({ op: "rect", x: f.left, y, w: box.w, h: box.h, stroke: C.bad, strokeWidth: 1, dash: [4, 3] });
      ops.push(textOp(f, f.left + mm(3), y + box.h / 2 + pt(4), fitText("Logo could not be embedded", pt(9), box.w - mm(6), f.measure), pt(9), C.bad));
    }
    y += box.h;
  }

  // Title block at about a third of the page height, wherever the logo left us.
  y = Math.max(y + mm(20), f.heightPx * 0.32);
  const titleSize = pt(32);
  for (const l of wrapBold(input.title, titleSize, f.width, f.measure)) {
    ops.push(textOp(f, f.left, y, l, titleSize, C.text, { weight: 700 }));
    y += titleSize * 1.2;
  }
  ops.push({ op: "line", x1: f.left, y1: y - titleSize * 0.6, x2: f.left + Math.min(f.width, mm(80)), y2: y - titleSize * 0.6, stroke: f.accent, strokeWidth: 3 });
  y += mm(4);
  const subSize = pt(16);
  if (input.subtitle.trim()) {
    for (const l of wrap(input.subtitle, subSize, f.width, f.measure)) {
      ops.push(textOp(f, f.left, y, l, subSize, C.text));
      y += subSize * 1.3;
    }
  }
  const orgSize = pt(12);
  if (input.organisation.trim()) {
    y += mm(2);
    for (const l of wrap(input.organisation, orgSize, f.width, f.measure)) {
      ops.push(textOp(f, f.left, y, l, orgSize, C.dim));
      y += orgSize * 1.3;
    }
  }

  // Provenance, anchored to the bottom margin.
  const pSize = pt(11);
  const lines = [input.dataDate ? `Data date ${input.dataDate}` : "No data date set", input.snapshotName.trim() ? `Snapshot ${input.snapshotName.trim()}` : "No snapshot named"];
  let py = f.bottom - (lines.length - 1) * pSize * 1.4;
  ops.push({ op: "line", x1: f.left, y1: py - pSize * 1.4, x2: f.right, y2: py - pSize * 1.4, stroke: C.line, strokeWidth: 1 });
  for (const l of lines) {
    ops.push(textOp(f, f.left, py, fitText(l, pSize, f.width, f.measure), pSize, C.text));
    py += pSize * 1.4;
  }
  return page;
}

// ---------------------------------------------------------------------------
// Contents
// ---------------------------------------------------------------------------

const CONTENTS_ROW_MM = 8;

/** One line per section: number, title, a dotted leader, the first page. Paginates when long. */
export function contentsPages(input: { sections: { number: string; title: string; firstPage: number }[]; style: PackStyle }): PlottedPage[] {
  const f = frame(input.style);
  const size = pt(11);
  const row = mm(CONTENTS_ROW_MM);
  const pages: PlottedPage[] = [];
  let p = blank(f);
  let y = 0;
  const start = () => {
    p = blank(f);
    pages.push(p);
    y = heading(f, p, pages.length === 1 ? "Contents" : "Contents (continued)") + size;
  };
  start();
  const numW = mm(14);
  for (const s of input.sections) {
    if (y > f.bottom) start();
    const pageNo = String(s.firstPage);
    const pageW = f.measure(pageNo, size, false);
    if (s.number) p.ops.push(textOp(f, f.left, y, s.number, size, C.text, { weight: 700 }));
    // ⚠ The title is FITTED to leave room for a leader and the page number — a long title must never run into
    //   the number that is the whole point of the line.
    const room = f.width - numW - pageW - mm(8);
    const title = fitText(s.title, size, room, f.measure);
    p.ops.push(textOp(f, f.left + numW, y, title, size));
    const x1 = f.left + numW + f.measure(title, size, false) + mm(2);
    const x2 = f.right - pageW - mm(2);
    if (x2 > x1) p.ops.push({ op: "line", x1, y1: y, x2, y2: y, stroke: C.dim, strokeWidth: 1, dash: [1, 3], cap: "round" });
    p.ops.push(textOp(f, f.right, y, pageNo, size, C.text, { anchor: "end" }));
    y += row;
  }
  return numbered(pages);
}

// ---------------------------------------------------------------------------
// Narrative
// ---------------------------------------------------------------------------

/** The narrative's body size — exported so a test can tell body text from headings without guessing. */
export const PACK_BODY_PT = 11;

/**
 * Free text: paragraphs split on blank lines, `- ` lines as bullets, wrapped by measured width and paginated.
 * ⚠ A single newline inside a paragraph is KEPT as a line break — narrative is typed in a text box, and an
 * address or a list someone laid out by hand should print the way it was typed.
 */
export function textPages(input: { title: string; text: string; style: PackStyle }): PlottedPage[] {
  const f = frame(input.style);
  const size = pt(PACK_BODY_PT);
  const lineH = size * 1.45;
  const indent = mm(6);
  const pages: PlottedPage[] = [];
  let page = blank(f);
  let y = 0;
  const start = () => {
    page = blank(f);
    pages.push(page);
    y = heading(f, page, pages.length === 1 ? input.title : `${input.title} (continued)`) + size;
  };
  start();
  const room = () => {
    if (y > f.bottom) start();
  };

  const paragraphs = input.text.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/).map((p) => p.replace(/^\n+|\n+$/g, "")).filter((p) => p.trim());
  for (const [pi, para] of paragraphs.entries()) {
    if (pi > 0) y += size * 0.6;
    // Consecutive plain lines stay one block (their newlines kept); each "- " line is one bullet.
    const blocks: { bullet: boolean; text: string }[] = [];
    for (const line of para.split("\n")) {
      const b = /^\s*[-•]\s+/.exec(line);
      if (b) blocks.push({ bullet: true, text: line.slice(b[0].length) });
      else if (blocks.length && !blocks[blocks.length - 1].bullet) blocks[blocks.length - 1].text += `\n${line}`;
      else blocks.push({ bullet: false, text: line });
    }
    for (const b of blocks) {
      const lines = wrap(b.text, size, f.width - (b.bullet ? indent : 0), f.measure);
      lines.forEach((l, i) => {
        room();
        // ⚠ The marker is drawn with its FIRST line, so a bullet that breaks across a page does not leave a dot
        //   at the foot of one page and its text at the head of the next.
        if (b.bullet && i === 0) page.ops.push(textOp(f, f.left + mm(1.5), y, "•", size, f.accent));
        if (l) page.ops.push(textOp(f, f.left + (b.bullet ? indent : 0), y, l, size));
        y += lineH;
      });
    }
  }
  return numbered(pages);
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export interface PackTable {
  title: string;
  notes: string[];
  columns: { name: string; width: number; align?: "left" | "right" }[];
  rows: { cells: string[]; bold?: boolean; tone?: "good" | "bad" | null }[];
  /** Shown instead of the table when `rows` is empty. */
  empty: string;
}

export const PACK_TABLE_PT = 9;
/** Cell padding either side, in page pixels. */
export const PACK_CELL_PAD = 4;

/** Each column's left edge and width, in page pixels, across the page's measure. Exported for tests. */
export function tableColumns(table: PackTable, style: PackStyle): { x: number; w: number }[] {
  const f = frame(style);
  const total = table.columns.reduce((a, c) => a + Math.max(0, c.width), 0) || 1;
  let x = f.left;
  return table.columns.map((c) => {
    const w = (Math.max(0, c.width) / total) * f.width;
    const out = { x, w };
    x += w;
    return out;
  });
}

/**
 * A table, paginated with the header row REPEATED on every page — a register read from page 4 must say what its
 * columns are on page 4.
 *
 * ⚠ Every cell is fitted to its column by MEASURED width with an ellipsis (`fitText`). A cell that overflowed would
 * print over the next column's value, which is worse than a truncation because it reads as a different number.
 */
export function tablePages(input: { table: PackTable; style: PackStyle }): PlottedPage[] {
  const { table } = input;
  const f = frame(input.style);
  const size = pt(PACK_TABLE_PT);
  const rowH = size * 1.9;
  const cols = tableColumns(table, input.style);
  const pages: PlottedPage[] = [];
  let page = blank(f);
  let y = 0;

  const cell = (text: string, i: number, bold: boolean, fill: string) => {
    const c = cols[i];
    const col = table.columns[i];
    const fitted = fitText(text, size, c.w - PACK_CELL_PAD * 2, f.measure, bold);
    if (!fitted) return;
    const right = col.align === "right";
    page.ops.push(textOp(f, right ? c.x + c.w - PACK_CELL_PAD : c.x + PACK_CELL_PAD, y + rowH * 0.66, fitted, size, fill, { ...(right ? { anchor: "end" as const } : {}), ...(bold ? { weight: 700 } : {}) }));
  };
  const header = () => {
    page.ops.push({ op: "rect", x: f.left, y, w: f.width, h: rowH, fill: f.accent });
    table.columns.forEach((c, i) => cell(c.name, i, true, C.background));
    y += rowH;
  };
  const start = () => {
    page = blank(f);
    pages.push(page);
    y = heading(f, page, pages.length === 1 ? table.title : `${table.title} (continued)`);
    if (pages.length === 1) {
      const nSize = pt(9);
      for (const n of table.notes)
        for (const l of wrap(n, nSize, f.width, f.measure)) {
          page.ops.push(textOp(f, f.left, y, l, nSize, C.dim));
          y += nSize * 1.4;
        }
      if (table.notes.length) y += mm(2);
    }
  };
  start();
  if (!table.rows.length) {
    page.ops.push(textOp(f, f.left, y + size, table.empty, pt(10), C.dim, { italic: true }));
    return numbered(pages);
  }
  header();
  const last = table.columns.length - 1;
  for (const r of table.rows) {
    if (y + rowH > f.bottom) {
      start();
      header();
    }
    if (r.bold) page.ops.push({ op: "rect", x: f.left, y, w: f.width, h: rowH, fill: C.card });
    table.columns.forEach((_, i) => cell(r.cells[i] ?? "", i, !!r.bold, i === last && r.tone ? (r.tone === "bad" ? C.bad : C.good) : C.text));
    y += rowH;
    page.ops.push({ op: "line", x1: f.left, y1: y, x2: f.right, y2: y, stroke: C.line, strokeWidth: 0.75 });
  }
  return numbered(pages);
}

// ---------------------------------------------------------------------------
// The assembler
// ---------------------------------------------------------------------------

export interface PackSectionPages {
  /** "" for the cover. */
  number: string;
  title: string;
  kind: string;
  pages: PlottedPage[];
}

export interface AssembledPack {
  pages: PlottedPage[];
  sections: { number: string; title: string; kind: string; firstPage: number; pageCount: number }[];
}

/** The running footer's size and placement, exported so tests pin the same numbers the assembler uses. */
export const PACK_FOOTER = { pt: 7, aboveTrimMm: 4, insetMm: 10 } as const;

/**
 * Binds the sections, IN THE CALLER'S ORDER, into one run of pages numbered 1..N.
 *
 * ⚠ Each page keeps its OWN size. A programme comes from the plotter at its template's size (A1, say) while the
 * pack's own pages are A4 — a PDF carries a MediaBox per page, and forcing one size would either shrink a
 * programme to illegibility or blow a contents page up to a drawing sheet.
 *
 * ⚠ Section numbering is the CALLER's: only it knows which sections are appendices. This numbers PAGES.
 */
export function assemblePack(input: { title: string; cover: PlottedPage | null; includeContents: boolean; sections: PackSectionPages[]; style: PackStyle }): AssembledPack {
  const coverCount = input.cover ? 1 : 0;
  const listed = input.sections;
  const firstPages = (contentsCount: number) => {
    let at = coverCount + contentsCount + 1;
    return listed.map((s) => {
      const first = at;
      at += s.pages.length;
      return first;
    });
  };
  // ⚠ Contents' own length shifts every first page after it, so it is rendered once to learn its page count and
  //   again with the real numbers. Its row count does not depend on the numbers, so the second pass settles it;
  //   the loop is a guard against a future layout where it would not, not an expectation that it iterates.
  const entries = (firsts: number[]) =>
    listed.flatMap((s, i) => (s.pages.length ? [{ number: s.number, title: s.title, firstPage: firsts[i] }] : []));
  let contents: PlottedPage[] = [];
  if (input.includeContents) {
    contents = contentsPages({ sections: entries(firstPages(1)), style: input.style });
    for (let guard = 0; guard < 4; guard++) {
      const next = contentsPages({ sections: entries(firstPages(contents.length)), style: input.style });
      const settled = next.length === contents.length;
      contents = next;
      if (settled) break;
    }
  }
  const firsts = firstPages(contents.length);

  const parts: { number: string; title: string; kind: string; pages: PlottedPage[]; footer: boolean }[] = [
    ...(input.cover ? [{ number: "", title: input.title, kind: "cover", pages: [input.cover], footer: false }] : []),
    ...(contents.length ? [{ number: "", title: "Contents", kind: "contents", pages: contents, footer: true }] : []),
    ...listed.map((s) => ({ ...s, footer: true })),
  ];
  const total = parts.reduce((n, p) => n + p.pages.length, 0);
  const pages: PlottedPage[] = [];
  const sections: AssembledPack["sections"] = [];
  for (const part of parts) {
    const firstPage = pages.length + 1;
    sections.push({ number: part.number, title: part.title, kind: part.kind, firstPage, pageCount: part.pages.length });
    for (const p of part.pages) {
      const n = pages.length + 1;
      // ⚠ A COPY — the caller's pages (a plotted programme it may also be previewing) are never mutated.
      const out: PlottedPage = { ...p, index: n, total, ops: [...p.ops] };
      if (part.footer) out.ops.push(runningFooter(out, `${part.number ? `${part.number} ` : ""}${part.title}`, input.title, input.style));
      pages.push(out);
    }
  }
  // ⚠ The contents printed the numbers `firsts` predicted; they must be where the pages actually landed. A
  //   mismatch is a bug here, and a contents page that lies is worse than no pack — so it throws.
  const offset = sections.length - listed.length;
  listed.forEach((s, i) => {
    const got = sections[offset + i].firstPage;
    if (s.pages.length && got !== firsts[i]) throw new Error(`assemblePack: contents said "${s.title}" starts on page ${firsts[i]} but it landed on ${got}.`);
  });
  return { pages, sections };
}

/**
 * "<pack> · <section> · Page n of N", right-aligned in the bottom margin.
 *
 * ⚠ `plot.ts` draws its OWN footer (`pageCaption`) left-aligned at the content edge and vertically CENTRED in the
 * bottom margin — `heightPx - bleedPx - marginPx / 2`, so 6 mm above the trim on a 12 mm margin, not near the 12 mm
 * line. This sits 4 mm above the trim, right-aligned: clear of a 12 mm-margin caption by about 2 mm vertically.
 * ⚠ A template with a smaller margin puts its caption LOWER, into this band — so any text already in the band is
 * measured, and the pack/section part is truncated (ellipsis) to start right of it. "Page n of N", the part a
 * reader actually needs, is kept whole.
 */
function runningFooter(page: PlottedPage, section: string, packTitle: string, style: PackStyle): TextOp {
  const measure = style.measure ?? estimateTextWidth;
  const size = pt(PACK_FOOTER.pt);
  const x = page.widthPx - page.bleedPx - mm(PACK_FOOTER.insetMm);
  const y = page.heightPx - page.bleedPx - mm(PACK_FOOTER.aboveTrimMm);
  const tail = `Page ${page.index} of ${page.total}`;
  const tailW = measure(tail, size, false);
  // The leftmost x this footer may reach: the trim inset, or just right of any text already in its band.
  let minX = page.bleedPx + mm(PACK_FOOTER.insetMm);
  const [top, bottom] = [y - size * 0.6, y + size * 0.6];
  for (const op of page.ops) {
    if (op.op !== "text" || !op.text || (op.angle ?? 0) !== 0) continue;
    const [t, b] = textBand(op);
    if (b < top || t > bottom) continue;
    const w = measure(op.text, op.size, (op.weight ?? 400) >= 600);
    const left = op.anchor === "end" ? op.x - w : op.anchor === "middle" ? op.x - w / 2 : op.x;
    const right = left + w;
    if (left >= x) continue;
    minX = Math.max(minX, right + mm(3));
  }
  const room = x - minX - tailW - measure(" · ", size, false);
  const head = fitText(`${packTitle} · ${section}`, size, room, measure);
  return { op: "text", x, y, text: head ? `${head} · ${tail}` : tail, size, family: style.family, fill: C.dim, anchor: "end", baseline: "middle" };
}

/** A text op's vertical extent, roughly, by its baseline. */
function textBand(op: TextOp): [number, number] {
  switch (op.baseline) {
    case "top":
      return [op.y, op.y + op.size];
    case "middle":
      return [op.y - op.size * 0.6, op.y + op.size * 0.6];
    default:
      return [op.y - op.size * 0.8, op.y + op.size * 0.25];
  }
}
