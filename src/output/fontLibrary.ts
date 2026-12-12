/**
 * Which typeface a run of text actually gets — `spec.md` §12.7's *"Font family
 * and per-element size, weight, colour and case"*.
 *
 * ⚠⚠ **The template has always CARRIED a family and the PDF has always IGNORED
 * it.** `template.type.family` is a CSS font stack, it reaches every text op as
 * `op.family`, the SVG honours it because a browser does the resolving — and
 * `pdf.ts` reads it nowhere, embedding whatever single `PdfFaces` it was handed.
 * So a template set to a brand typeface previewed in that typeface and plotted
 * in Liberation Sans. This module is the missing step: a family string in, a set
 * of faces out.
 *
 * ⚠ **A library, not a font loader.** Nothing here reads a file, fetches, or
 * knows where bytes come from — `plan.md` A8 and D13 put asset storage in a
 * different product, and `output/` is pure besides. Faces are REGISTERED into it
 * by whoever obtained them; the resolution is what is worth testing and it is
 * all that lives here.
 */

import type { PdfFaces } from "./pdf";

/**
 * Split a CSS font stack into the names it names, in order.
 *
 * ⚠ A stack, not a name, because that is what the field holds — the default is
 * `"system-ui, -apple-system, sans-serif"`. Resolving only the first name would
 * make every template that lists a fallback resolve to nothing.
 *
 * ⚠ Quotes stripped and whitespace collapsed: `"Segoe UI"`, `'Segoe UI'` and
 * `Segoe  UI` are one family written three ways, and a lookup that treats them
 * as three misses the face that is actually loaded.
 */
export function familyNames(stack: string): string[] {
  return stack
    .split(",")
    .map((n) => n.trim().replace(/^["']|["']$/g, "").replace(/\s+/g, " "))
    .filter((n) => n.length > 0);
}

/**
 * The CSS generic families, which name no file.
 *
 * ⚠ Skipped during resolution rather than looked up. They are legitimate in a
 * stack and always last, so treating `sans-serif` as a face name would either
 * miss (harmless) or — if somebody ever registered a face under that name —
 * silently win over the real request. Named here so the skip is a decision.
 */
const GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded", "math", "emoji", "fangsong"]);

export function isGenericFamily(name: string): boolean {
  return GENERIC.has(name.toLowerCase());
}

export interface FontLibrary {
  /**
   * The faces for this stack, or `null` when it names nothing the library has.
   *
   * ⚠ Returns null rather than the fallback, so a CALLER can tell "the author's
   * typeface is not here" from "the author asked for the default". The
   * difference is the whole of whether to warn somebody.
   */
  resolve(stack: string): PdfFaces | null;
  /** The faces used when a stack resolves to nothing. May be null. */
  fallback: PdfFaces | null;
  /** Every registered family name, for a chooser. Sorted, case as registered. */
  families(): string[];
}

/**
 * Build a library over already-loaded faces.
 *
 * ⚠ Matching is CASE-INSENSITIVE. A stack says `"Segoe UI"` and a system
 * enumeration may hand back `"Segoe UI"` or `"segoe ui"` depending on where it
 * read it; a library that distinguishes them fails to find a font that is
 * present, which is the failure that looks like a missing font and is not.
 */
export function fontLibrary(
  registered: Iterable<readonly [string, PdfFaces]>,
  fallback: PdfFaces | null = null,
): FontLibrary {
  const byLower = new Map<string, PdfFaces>();
  const names: string[] = [];
  for (const [name, faces] of registered) {
    const key = name.trim().replace(/\s+/g, " ").toLowerCase();
    if (!key || byLower.has(key)) continue;
    byLower.set(key, faces);
    names.push(name.trim().replace(/\s+/g, " "));
  }
  names.sort((a, b) => a.localeCompare(b));

  return {
    fallback,
    families: () => [...names],
    resolve(stack: string): PdfFaces | null {
      for (const name of familyNames(stack)) {
        // ⚠ A generic is skipped, not failed on: the stack continues past it,
        // because `"Brand, sans-serif, Other"` is legal and `Other` may be here.
        if (isGenericFamily(name)) continue;
        const hit = byLower.get(name.toLowerCase());
        if (hit) return hit;
      }
      return null;
    },
  };
}

/**
 * What a page will actually be drawn in, and whether that is what was asked for.
 *
 * ⚠⚠ **This exists so the substitution can be SURFACED rather than discovered in
 * the client's copy.** A plot that quietly falls back has produced a deliverable
 * in the wrong typeface, and the only place that is visible is the printed
 * sheet. Invariant 8: surfaced, never silently applied.
 */
export interface FamilyResolution {
  /** The stack the template asked for. */
  requested: string;
  /** The faces chosen, or null when the library is empty and nothing can plot. */
  faces: PdfFaces | null;
  /** True when a face was found for a name the stack actually asked for. */
  matched: boolean;
  /**
   * The names that were asked for and are not here — generics excluded, since
   * they are not requests for a file.
   */
  missing: string[];
}

export function resolveFamily(lib: FontLibrary, stack: string): FamilyResolution {
  const faces = lib.resolve(stack);
  const missing = familyNames(stack).filter((n) => !isGenericFamily(n) && !lib.resolve(n));
  return {
    requested: stack,
    faces: faces ?? lib.fallback,
    matched: faces !== null,
    missing,
  };
}
