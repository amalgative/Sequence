/**
 * §6.6's "PDF pages" — one page of a PDF turned into a picture, through pdf.js (`pdfjs-dist`,
 * Apache-2.0; owner's ruling 2026-09-24 to take the dependency).
 *
 * ⚠ pdf.js is INJECTED (`PdfjsLike`), never imported here. The app reaches the real one through
 * `pdfjsLoader.ts`, which must only ever be imported DYNAMICALLY so pdf.js (and its 1.3 MB worker,
 * fetched by URL) cost nothing until somebody attaches a PDF — Draft measured the static import at
 * +37.8% gzip on every launch. Tests hand in pdf.js loaded straight from `node_modules`, so they
 * exercise this same code rather than a second entry point.
 *
 * ⚠ The PDF's own bytes are NOT kept. What is stored is the rendered page, as a picture, under
 * `MAX_MEDIA_BYTES` like every other picture — it is what prints and what the modal shows, and a
 * 60 MB drawing set carried whole inside a programme to show one sheet of it is the file bloat
 * the cap exists to stop. The result records the page number and the PDF's size instead.
 */

/** The slice of pdf.js this uses — a structural type, so tests can hand in a stub or the real thing. */
export interface PdfjsLike {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean }): { promise: Promise<PdfDocLike> };
}
export interface PdfDocLike {
  numPages: number;
  getPage(n: number): Promise<PdfPageLike>;
  destroy?: () => Promise<void> | void;
}
export interface PdfPageLike {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: unknown; canvas: unknown; viewport: unknown; background?: string }): { promise: Promise<void> };
}

/** A canvas to render into — a DOM or Offscreen canvas in the app, anything with a 2-D context in a test. */
export type CanvasMaker = (width: number, height: number) => { canvas: unknown; context: unknown };

async function open(pdfjs: PdfjsLike, bytes: Uint8Array): Promise<PdfDocLike> {
  // ⚠ A COPY: pdf.js transfers the buffer to its worker, which detaches it — the caller's bytes
  //   would be empty afterwards, and the next page rendered from them would be a blank document.
  // ⚠ `isEvalSupported: false` — pdf.js must never `eval` font programs from a file somebody sent.
  return pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
}

/** How many pages a PDF has — what the page picker offers. Throws on a file pdf.js cannot read. */
export async function pdfPageCount(pdfjs: PdfjsLike, bytes: Uint8Array): Promise<number> {
  const doc = await open(pdfjs, bytes);
  try {
    return doc.numPages;
  } finally {
    await doc.destroy?.();
  }
}

/**
 * Render one page, 1-based, so its LONG edge is `longEdge` pixels, onto white.
 *
 * ⚠ Onto WHITE (`background`): a PDF page is transparent where nothing is drawn, and the stored
 * picture must be the RGB-without-alpha form the PDF writer embeds (`output/image.ts`) — a
 * transparent page flattened later onto black would print as a black sheet.
 */
export async function renderPdfPage(
  pdfjs: PdfjsLike,
  bytes: Uint8Array,
  page: number,
  longEdge: number,
  makeCanvas: CanvasMaker,
): Promise<{ canvas: unknown; width: number; height: number; pages: number }> {
  const doc = await open(pdfjs, bytes);
  try {
    if (!Number.isInteger(page) || page < 1 || page > doc.numPages) {
      throw new PdfPageError(`That PDF has ${doc.numPages} page${doc.numPages === 1 ? "" : "s"}; there is no page ${page}.`);
    }
    const p = await doc.getPage(page);
    const unit = p.getViewport({ scale: 1 });
    const scale = longEdge / Math.max(unit.width, unit.height);
    const viewport = p.getViewport({ scale });
    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));
    const { canvas, context } = makeCanvas(width, height);
    await p.render({ canvasContext: context, canvas, viewport, background: "#ffffff" }).promise;
    return { canvas, width, height, pages: doc.numPages };
  } finally {
    await doc.destroy?.();
  }
}

/** A refusal about the request itself (a page that does not exist), as opposed to a broken file. */
export class PdfPageError extends Error {}
