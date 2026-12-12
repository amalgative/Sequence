import { test } from "node:test";
import assert from "node:assert/strict";
import { familyNames, fontLibrary, isGenericFamily, resolveFamily } from "./fontLibrary";
import type { PdfFaces } from "./pdf";

/**
 * ⚠ A marker object, not a real font. Resolution is about NAMES; parsing a face
 * to test which name wins would be testing `font.ts` through this module.
 */
const face = (tag: string) => ({ regular: { tag } } as unknown as PdfFaces);
const tagOf = (f: PdfFaces | null) => (f as unknown as { regular: { tag: string } } | null)?.regular.tag;

const BRAND = face("brand");
const FALLBACK = face("liberation");

test("§12.7 — a family STACK is resolved in order, not just its first name", () => {
  // The field holds a CSS stack; the default is "system-ui, -apple-system,
  // sans-serif". Resolving only the first name would make every template that
  // lists a fallback resolve to nothing.
  assert.deepEqual(familyNames("Inter, Segoe UI, sans-serif"), ["Inter", "Segoe UI", "sans-serif"]);
  const lib = fontLibrary([["Segoe UI", BRAND]], FALLBACK);
  assert.equal(tagOf(lib.resolve("Inter, Segoe UI, sans-serif")), "brand", "the second name was never tried");
});

test("⚠ quotes and doubled spaces are the SAME family", () => {
  // `"Segoe UI"`, `'Segoe UI'` and `Segoe  UI` are one family written three
  // ways, and a lookup that treats them as three misses the loaded face.
  assert.deepEqual(familyNames(`"Segoe UI", 'Helvetica Neue', Arial`), ["Segoe UI", "Helvetica Neue", "Arial"]);
  const lib = fontLibrary([["Segoe  UI", BRAND]]);
  assert.equal(tagOf(lib.resolve(`"Segoe UI"`)), "brand");
  assert.equal(tagOf(lib.resolve(`'segoe ui'`)), "brand", "matching is not case-insensitive");
});

test("⚠⚠ a GENERIC is skipped, and the stack continues PAST it", () => {
  // "Brand, sans-serif, Other" is legal CSS. Stopping at the generic would hide
  // a face that is registered, and treating the generic as a name would let
  // anything registered under `sans-serif` beat the real request.
  assert.ok(isGenericFamily("sans-serif") && isGenericFamily("system-ui"));
  const lib = fontLibrary([["Other", BRAND]]);
  assert.equal(tagOf(lib.resolve("Missing, sans-serif, Other")), "brand", "the stack stopped at the generic");
  // ⚠ The control: a generic alone resolves to nothing, so the caller falls back.
  assert.equal(lib.resolve("sans-serif, system-ui"), null);
});

test("⚠⚠ `resolve` returns NULL rather than the fallback, and that distinction is the point", () => {
  // "the author's typeface is not here" and "the author asked for the default"
  // are different facts, and only one of them is worth telling somebody about.
  const lib = fontLibrary([["Brand", BRAND]], FALLBACK);
  assert.equal(lib.resolve("Nothing Here"), null, "resolve hid a miss behind the fallback");
  assert.equal(tagOf(lib.fallback), "liberation");
});

test("§12.7 — a template's brand typeface WINS over the fallback", () => {
  // The gap this closes: the template carried a family, every op carried it, and
  // the PDF embedded Liberation Sans regardless.
  const lib = fontLibrary([["Brand", BRAND]], FALLBACK);
  const hit = resolveFamily(lib, "Brand, sans-serif");
  assert.equal(tagOf(hit.faces), "brand");
  assert.equal(hit.matched, true);
  assert.deepEqual(hit.missing, []);
});

test("⚠⚠ a substitution is REPORTED, not silent — invariant 8", () => {
  // A plot that quietly falls back has produced a deliverable in the wrong
  // typeface, and the only place that shows is the printed sheet.
  const lib = fontLibrary([["Brand", BRAND]], FALLBACK);
  const miss = resolveFamily(lib, "Acme Grotesk, Helvetica, sans-serif");
  assert.equal(miss.matched, false, "a miss reported itself as a match");
  assert.equal(tagOf(miss.faces), "liberation", "it did not fall back, so nothing would plot");
  // ⚠ Both missing names, and NOT the generic — a generic is not a request for
  // a file, so listing it would tell the author to go and install "sans-serif".
  assert.deepEqual(miss.missing, ["Acme Grotesk", "Helvetica"]);
});

test("⚠ an empty library falls back to nothing, and says so rather than throwing", () => {
  // This is the state the app is in before any face has loaded, and the plotter
  // must still produce a page — it did before this module existed.
  const empty = fontLibrary([], null);
  assert.equal(empty.resolve("Anything"), null);
  assert.deepEqual(empty.families(), []);
  const r = resolveFamily(empty, "Anything");
  assert.equal(r.faces, null);
  assert.equal(r.matched, false);
});

test("families() lists what a chooser can offer, deduplicated and sorted", () => {
  const lib = fontLibrary([["Zeta", BRAND], ["alpha", BRAND], ["Zeta", FALLBACK]]);
  assert.deepEqual(lib.families(), ["alpha", "Zeta"]);
  // ⚠ First registration wins on a duplicate: a later one silently replacing it
  // would make load ORDER decide which face a name means.
  assert.equal(tagOf(lib.resolve("Zeta")), "brand");
});

test("⚠ a blank or junk stack resolves to nothing rather than to the first face", () => {
  const lib = fontLibrary([["Brand", BRAND]], FALLBACK);
  for (const junk of ["", "   ", ",,,", ", ,"]) {
    assert.equal(lib.resolve(junk), null, `"${junk}" resolved to a face`);
  }
  /**
   * ⛔ `resolve` alone cannot see the `n.length > 0` filter: an empty segment
   * kept in the list is simply a name nothing is registered under, so the lookup
   * misses and the junk stack still resolves to null. **The names themselves are
   * what the filter is about.** A doubled or trailing comma is the malformed
   * stack it exists for, and an author writing `Inter,, sans-serif` must not get
   * a nameless family in the middle of their fallback chain — nor an empty
   * string reported to them by `resolveFamily` as a typeface to install.
   */
  assert.deepEqual(familyNames("Brand,,Other"), ["Brand", "Other"], "a doubled comma became a nameless family");
  assert.deepEqual(familyNames("Brand, "), ["Brand"], "a trailing comma became a nameless family");
  assert.deepEqual(familyNames(""), [], "an empty stack names one empty family");
  // ⚠ The control: a stack with no empty segment is untouched by the filter, so
  // this pair alone would pass with the filter removed entirely.
  assert.deepEqual(familyNames("Brand, Other"), ["Brand", "Other"]);
  assert.deepEqual(resolveFamily(lib, "Brand,,").missing, [], "an empty segment was reported as a missing typeface");
});
