/**
 * The embedded text faces, loaded once for the app — `spec.md` §12.11.
 *
 * ⚠⚠ **LOADED AT START, NOT AT EXPORT, AND THAT IS THE WHOLE DESIGN.** Text
 * fitting happens in `plot.ts`, once, producing ONE display list that both the
 * SVG preview and the PDF consume. If the faces arrived only when somebody
 * pressed Export, the preview would be laid out with an estimated width and the
 * PDF with a real one, and the two would truncate differently — the same list,
 * two pictures, which is the one thing `output/` exists to prevent.
 *
 * ⚠ So this is a cache the app fills early and everything else reads
 * synchronously. `output/` itself stays pure: `plot.ts` and `pdf.ts` take faces
 * as an argument and load nothing.
 *
 * ⚠ **Failure is NOT fatal and is NOT silent.** A font that will not load leaves
 * the plotter on its estimator and the PDF on the standard 14 — which is exactly
 * what shipped before this existed, so nothing is worse than it was — and
 * `faceLoadError()` says so for anywhere that wants to tell the user why their
 * Cyrillic is printing as question marks.
 */

import { measure, parseFont, type ParsedFont } from "./font";
import { familyNames, fontLibrary, isGenericFamily, resolveFamily, type FontLibrary } from "./fontLibrary";
import { fontsList, fontRead, type FontScan } from "../ipc/commands";
import type { MeasureText } from "./draw";
import type { PdfFaces } from "./pdf";

export interface LoadedFace {
  bytes: Uint8Array;
  parsed: ParsedFont;
}

/**
 * ⚠ Served from `public/`, not bundled. A `.ttf` imported as base64 would add
 * ~1.1 MB to the JS every user downloads whether they ever plot a PDF or not,
 * and `tools/vendored.json` is what keeps the licence obligation visible either
 * way.
 */
const SOURCES: Record<keyof PdfFaces, string> = {
  regular: "fonts/LiberationSans-Regular.ttf",
  bold: "fonts/LiberationSans-Bold.ttf",
  // ⚠ Not vendored. `pdf.ts` resolves a missing face through its fallback chain,
  // so italic runs set the regular face rather than dropping to the standard 14
  // and putting two typefaces on one line. Stated here so the absence is a
  // decision rather than a gap somebody assumes is a bug.
  italic: "",
  boldItalic: "",
};

let faces: PdfFaces | null = null;
let error: string | null = null;
let started = false;

/**
 * The family name the shipped faces are registered under.
 *
 * ⚠⚠ **The REAL name, matched against what a template's stack asks for.** A
 * template naming "Liberation Sans" must resolve to the face that IS Liberation
 * Sans, or the library would answer "not here" and fall back to it anyway — the
 * right picture for the wrong reason, and `resolveFamily` would report a
 * substitution that did not happen.
 */
export const SHIPPED_FAMILY = "Liberation Sans";

/**
 * §12.7's typeface library — what a template's `family` resolves against.
 *
 * ⚠ Rebuilt per call rather than cached, and that is cheap because it holds one
 * entry: the map is built over faces that are already parsed. When system fonts
 * register here the cost changes and so should this, deliberately rather than by
 * a cache nobody revisits.
 *
 * ⚠⚠ **The shipped faces are also the FALLBACK.** A template asking for a
 * typeface this machine has not got must still plot — in the wrong face, said
 * out loud by `resolveFamily`, never as a blank page.
 */
export function faceLibrary(): FontLibrary {
  const f = faces;
  // ⚠ The shipped family FIRST, so it wins a name collision with an installed
  // font of the same name — the shipped bytes are the ones every other machine
  // reading this template also has.
  const entries: Array<readonly [string, PdfFaces]> = f ? [[SHIPPED_FAMILY, f] as const] : [];
  for (const [name, set] of customFaces) entries.push([name, set] as const);
  for (const [name, set] of systemFaces) entries.push([name, set] as const);
  return fontLibrary(entries, f);
}

/**
 * §12.7's typeface, from the fonts the machine already has — the families whose
 * BYTES have been loaded, keyed by family name.
 *
 * ⚠ Separate from `faces`, which is the shipped pair and the fallback. These
 * arrive later and one at a time.
 */
const systemFaces = new Map<string, PdfFaces>();
const customFaces = new Map<string, PdfFaces>();

/** Register a user-uploaded TrueType font for preview measurement and PDF embedding. */
export function registerCustomFont(
  familyName: string,
  bytes: Uint8Array,
): { ok: true; name: string } | { ok: false; error: string } {
  const cleanName = familyName.replace(/\.(ttf|otf|ttc)$/i, "").trim();
  if (!cleanName) return { ok: false, error: "Font name is empty." };
  if (bytes.byteLength < 12) return { ok: false, error: "File is too small to be a TrueType or OpenType font." };
  const parsed = parseFont(bytes);
  if (!parsed) return { ok: false, error: "Not a valid TrueType (.ttf), OpenType CFF (.otf), or collection (.ttc) font with embeddable glyphs." };
  const existing = customFaces.get(cleanName);
  const loaded: LoadedFace = { bytes: new Uint8Array(bytes), parsed };
  customFaces.set(cleanName, existing ? { ...existing, regular: loaded } : { regular: loaded });
  return { ok: true, name: cleanName };
}

/** Return the list of custom uploaded font family names currently registered. */
export function customFontNames(): string[] {
  return [...customFaces.keys()];
}

/** Test seam: clear uploaded custom fonts. */
export function clearCustomFonts(): void {
  customFaces.clear();
}

/** What `fonts_list` reported, or null before anything asked. */
let scan: FontScan | null = null;

/**
 * The installed families this pipeline can embed, for a chooser.
 *
 * ⚠ Desktop discovery now accepts valid standalone `OTTO` (OpenType CFF with
 * a `CFF ` table) and `ttcf` collections (such as system CJK fonts), embedding
 * CFF outlines via `/FontFile3` (`CIDFontType0C`). Only malformed collections or
 * `OTTO` files missing `CFF ` remain counted in `skipped_collections` /
 * `skipped_cff`.
 */
export async function systemFamilies(): Promise<FontScan> {
  if (scan) return scan;
  const found = await fontsList();
  // ⚠ An EMPTY scan is not cached: in a browser it usually means the person has not been asked
  //   yet, or the request had no click behind it — the next plot may be allowed to ask.
  if (found.families.length > 0) scan = found;
  return found;
}

/**
 * Load and register the faces for a template's family stack, if the machine has
 * it and it is not loaded already.
 *
 * ⚠⚠ **Called BEFORE plotting, never during.** `faceStore`'s whole design is
 * that faces are present before `plot.ts` measures, because the one display list
 * it produces is consumed by both the SVG preview and the PDF — a face arriving
 * mid-plot would fit text with one measure and draw it with another.
 *
 * ⚠ Returns whether anything was loaded, so a caller can tell "now present"
 * from "this machine has not got it" — the second is worth telling the user and
 * the first is not.
 */
/** Split a desktop font slot string like `/path/to/Noto.ttc#2` into file path and collection face index. */
export function splitFontFacePath(spec: string): { path: string; faceIndex: number } {
  const hashIdx = spec.lastIndexOf("#");
  if (hashIdx > 0) {
    const tail = spec.slice(hashIdx + 1);
    if (/^\d+$/.test(tail)) {
      return { path: spec.slice(0, hashIdx), faceIndex: Number.parseInt(tail, 10) };
    }
  }
  return { path: spec, faceIndex: 0 };
}

export async function ensureFamilyLoaded(stack: string): Promise<boolean> {
  const wanted = familyNames(stack).filter((n) => !isGenericFamily(n));
  if (wanted.length === 0) return false;
  // Already resolvable — the shipped face or a previous load answers it.
  if (faceLibrary().resolve(stack)) return false;

  const found = (await systemFamilies()).families;
  for (const name of wanted) {
    const hit = found.find((f) => f.family.toLowerCase() === name.toLowerCase());
    if (!hit?.regular) continue;
    const one = async (rawPath?: string | null): Promise<LoadedFace | undefined> => {
      if (!rawPath) return undefined;
      const { path, faceIndex } = splitFontFacePath(rawPath);
      const bytes = await fontRead(path);
      if (!bytes) return undefined;
      const parsed = parseFont(bytes, faceIndex);
      // ⚠ Refused here rather than handed on, exactly as the shipped faces are:
      // a half-usable face embeds into a PDF that fails to render, and the
      // failure lands in the client's copy rather than in this log.
      if (!parsed) return undefined;
      return { bytes, parsed };
    };
    const regular = await one(hit.regular);
    if (!regular) continue;
    systemFaces.set(hit.family, {
      regular,
      bold: await one(hit.bold),
      italic: await one(hit.italic),
      boldItalic: await one(hit.bold_italic),
    });
    return true;
  }
  return false;
}

/** Why the faces are unavailable, or `null` when they loaded or were never asked for. */
export function faceLoadError(): string | null {
  return error;
}

/**
 * Load the shipped faces. Safe to call more than once; the second call is a
 * no-op rather than a second fetch.
 *
 * ⚠ `base` is passed in rather than read from `import.meta`, so a test or a
 * different shell can point it somewhere else without this module knowing what
 * a shell is.
 */
export async function loadEmbeddedFaces(base = "/"): Promise<PdfFaces | null> {
  if (started) return faces;
  started = true;
  try {
    const one = async (path: string): Promise<LoadedFace | undefined> => {
      if (!path) return undefined;
      const res = await fetch(`${base}${path}`);
      if (!res.ok) throw new Error(`${path} — HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const parsed = parseFont(bytes);
      // ⚠ A font that does not parse is REFUSED here rather than handed on. A
      // half-usable face would embed into a PDF that fails to render, and the
      // failure would land in the client's copy rather than in this log.
      if (!parsed) throw new Error(`${path} — not a TrueType font this can embed`);
      return { bytes, parsed };
    };
    const regular = await one(SOURCES.regular);
    if (!regular) throw new Error("no regular face is configured");
    faces = {
      regular,
      bold: await one(SOURCES.bold),
      italic: await one(SOURCES.italic),
      boldItalic: await one(SOURCES.boldItalic),
    };
    return faces;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    faces = null;
    return null;
  }
}

/** Test seam: forget what was loaded. */
export function resetEmbeddedFaces(): void {
  faces = null;
  error = null;
  started = false;
  systemFaces.clear();
  customFaces.clear();
  scan = null;
}

/**
 * A `MeasureText` backed by the loaded faces, or `null` when none are loaded.
 *
 * ⚠⚠ **This is what stops the plotter guessing.** `estimateTextWidth` gives every
 * character the same width, which is wrong by +7% to +23% on ordinary task names
 * — so labels truncate to "2026-01-…" while there is room — and by −43% on wide
 * glyphs, where the text overflows its column instead. Measured against
 * Liberation Sans: `IIIIIIIIIIII` is over-estimated by 94%, `WWWWWWWWWWWW`
 * under-estimated by 43%.
 *
 * ⚠ Bold is measured with the BOLD face when one is loaded. Measuring a column
 * header with the regular face makes it fit by a hair and overflow when drawn.
 */
export function faceMeasurer(family?: string): MeasureText | null {
  /**
   * ⚠⚠ **Measured in the face the text will be DRAWN in.** Fitting a brand
   * typeface with the shipped face's metrics truncates at the wrong place —
   * `plot.ts` measures once and both the SVG and the PDF consume that one
   * display list, so a wrong measure here is wrong in every output at once.
   *
   * ⚠ Falls back to the shipped faces when the family is not here, which is the
   * same face the emitter will fall back to. The measure and the drawing agree
   * about the substitution or they disagree about where the text ends.
   */
  const f = (family ? faceLibrary().resolve(family) : null) ?? faces;
  if (!f) return null;
  return (text, size, bold) => {
    const face = (bold && f.bold) || f.regular;
    return measure(face.parsed, text, size);
  };
}

/**
 * The sentence a plot owes the person when the template's typeface was not available — or null.
 *
 * ⛔ Ruled 2026-09-23 (WEB_PARITY.md #13): a substituted font is said out loud. The comments around here promised a
 * fallback "said out loud by `resolveFamily`", and nothing outside tests ever called it, so a
 * template asking for Arial plotted in Liberation Sans in silence — on the desktop without the
 * font, and on the web always.
 * ⚠ A generic family (`sans-serif`) is never "missing": it asks for no particular face.
 */
export function fallbackNote(stack: string, desktop: boolean): string | null {
  const r = resolveFamily(faceLibrary(), stack);
  if (r.matched || r.missing.length === 0) return null;
  const names = r.missing.join(", ");
  return desktop
    ? `Plotted in ${SHIPPED_FAMILY}: ${names} is not installed on this computer.`
    : `Plotted in ${SHIPPED_FAMILY}: ${names} is not available in this browser. Chrome and Edge can use your installed fonts if you allow it.`;
}
