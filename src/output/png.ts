/**
 * PNG emitter — `spec.md` §12.11, `plan.md` A9.
 *
 * §12.11 calls PNG "the drop-into-a-deck path": the artifact someone pastes into
 * a slide or an email, where a vector file would be refused or mangled.
 *
 * ⚠ **This rasterises the SVG rather than drawing anything.** It is deliberately
 * NOT a fourth renderer over the display list. SVG and PDF are two backends that
 * must already agree; a third drawing implementation would be a third chance to
 * disagree, and the one that produced the PNG would be the one nobody checked —
 * PNG is the format people paste and never diff.
 *
 * So the pipeline is: display list → SVG (tested) → raster. If the PNG is wrong,
 * the SVG was wrong, and there is one place to look.
 *
 * ⚠ **This is the only part of `output/` that is not pure**, because rasterising
 * needs a canvas and an image decoder. Everything upstream stays testable
 * without a DOM; this module is the boundary where that stops, and it is small
 * on purpose.
 */

import type { PlottedPage } from "./draw";
import { pageToSvg } from "./svg";

export interface PngOptions {
  /**
   * Pixels per page pixel. The page is already laid out at the template's DPI,
   * so 1 is "as designed" and 2 is a retina-density copy for a slide.
   */
  scale?: number;
  /**
   * PNG has no page white — the display list draws a background rect, but a
   * template that turned it off would rasterise onto transparency and look
   * broken in a deck. Stated rather than assumed.
   */
  background?: string | null;
}

/**
 * One page as PNG bytes.
 *
 * Browser-only: it needs `Image`, `canvas` and `createObjectURL`. The caller is
 * a UI action, so that is where it belongs — and `output/` keeps its promise
 * that everything a test needs to check is pure.
 */
export async function pageToPng(page: PlottedPage, opts: PngOptions = {}): Promise<Blob> {
  const scale = Math.max(0.1, opts.scale ?? 2);
  const svg = pageToSvg(page);

  // A data: URL rather than a blob: URL — a blob URL for an <img> is subject to
  // the document's origin rules in some webviews, and the Tauri shell is a
  // webview. `encodeURIComponent` keeps the non-ASCII the plotter emits (task
  // names, the ellipsis, the bullet) intact.
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The plotted SVG could not be rasterised."));
    img.src = url;
  });

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(page.widthPx * scale);
  canvas.height = Math.round(page.heightPx * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas context is available.");

  const background = opts.background === undefined ? "#ffffff" : opts.background;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The canvas produced no PNG."))),
      "image/png",
    );
  });
}

/** Every page, in order. One file each — PNG has no second page, like SVG. */
export async function pagesToPng(pages: PlottedPage[], opts: PngOptions = {}): Promise<Blob[]> {
  const out: Blob[] = [];
  // Sequential rather than `Promise.all`: a 40-page plot at scale 2 would
  // otherwise hold forty full-page bitmaps in memory at once.
  for (const page of pages) out.push(await pageToPng(page, opts));
  return out;
}

/** What the clipboard part of the browser offers — injected, so the fallback path can be tested. */
export interface ClipboardEnv {
  clipboard?: { write?: (items: unknown[]) => Promise<void> } | null;
  ClipboardItem?: (new (items: Record<string, Blob | Promise<Blob>>) => unknown) | null;
}

/** Whether the image reached the clipboard, and if not, a sentence saying why. */
export type ClipboardOutcome = { copied: true } | { copied: false; reason: string };

/**
 * Put a PNG on the system clipboard.
 *
 * ⚠⚠ **The ClipboardItem is built with the PROMISE of the image, at once, before it is drawn.** A
 * browser lets a page write the clipboard only close to the click that asked — WebKit holds it to
 * the gesture itself — and rasterising a long programme can outlast that. Handing over the promise
 * now and the bytes later is the shape the Clipboard API provides for exactly this.
 *
 * ⚠ Checked on the desktop shell's WebKitGTK webview, 2026-10-06: `ClipboardItem.supports("image/png")`
 * is true, a promise-valued write succeeds, and the system clipboard then offers `image/png` with a
 * real PNG behind it — so the desktop needs no clipboard plugin.
 *
 * ⚠ Never throws and never fails silently: every refusal comes back as a `reason` the caller shows
 * beside the image, so the person can save it instead.
 */
export async function writePngToClipboard(png: Blob | Promise<Blob>, env: ClipboardEnv = browserClipboard()): Promise<ClipboardOutcome> {
  const write = env.clipboard?.write;
  if (typeof write !== "function" || typeof env.ClipboardItem !== "function") {
    // ⚠ The image may still be on its way; its failure is the caller's to report — it awaits it too.
    Promise.resolve(png).catch(() => {});
    return { copied: false, reason: "This browser does not let a page put an image on the clipboard." };
  }
  try {
    await write.call(env.clipboard, [new env.ClipboardItem({ "image/png": png })]);
    return { copied: true };
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    const why =
      name === "NotAllowedError"
        ? "The browser refused clipboard access — it allows it only right after a click, with the window focused."
        : `The clipboard would not take the image${e instanceof Error && e.message ? ` (${e.message})` : ""}.`;
    return { copied: false, reason: why };
  }
}

function browserClipboard(): ClipboardEnv {
  const nav = typeof navigator === "undefined" ? undefined : (navigator as { clipboard?: ClipboardEnv["clipboard"] });
  const Item = typeof ClipboardItem === "undefined" ? null : (ClipboardItem as unknown as ClipboardEnv["ClipboardItem"]);
  return { clipboard: nav?.clipboard ?? null, ClipboardItem: Item };
}
