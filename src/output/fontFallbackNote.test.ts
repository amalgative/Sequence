import { test } from "node:test";
import assert from "node:assert/strict";
import { fallbackNote, resetEmbeddedFaces, SHIPPED_FAMILY } from "./faceStore";
import { faceSlot } from "../ipc/commands";
import { describe } from "../ui/resultSentence";

/**
 * ⛔ WEB_PARITY.md #13, owner's ruling 2026-09-23: installed fonts through Local Font Access in
 * Chrome and Edge, and EVERY plot that falls back says so. Before this a template asking for
 * Arial plotted in Liberation Sans in silence — the comments promised `resolveFamily` would say it,
 * and nothing outside the tests ever called it.
 */

test("⛔ a typeface nobody could load is SAID, with the fallback named", () => {
  resetEmbeddedFaces(); // nothing loaded: the case a browser without Local Font Access is always in
  const web = fallbackNote("Arial", false);
  assert.equal(
    web,
    `Plotted in ${SHIPPED_FAMILY}: Arial is not available in this browser. Chrome and Edge can use your installed fonts if you allow it.`,
  );
  assert.equal(fallbackNote("Arial", true), `Plotted in ${SHIPPED_FAMILY}: Arial is not installed on this computer.`);
});

test("⚠ a generic family asks for no particular face, so nothing is missing", () => {
  resetEmbeddedFaces();
  assert.equal(fallbackNote("sans-serif", false), null);
});

test("⚠ the note travels onto the Save result of a plot", () => {
  const d = describe("output.exportPdf", { template: "Monthly", base64: "JVBERi0=", fontNote: "Plotted in X: Y is missing." });
  assert.equal(d?.kind, "files");
  assert.equal(d && d.kind === "files" ? d.note : undefined, "Plotted in X: Y is missing.");
  // The control — no substitution, no note.
  const clean = describe("output.exportPdf", { template: "Monthly", base64: "JVBERi0=" });
  assert.equal(clean && clean.kind === "files" ? clean.note : "absent", undefined);
});

test("⚠ Local Font Access style names map onto the four faces a plot uses — and no others", () => {
  assert.equal(faceSlot("Regular"), "regular");
  assert.equal(faceSlot("Book"), "regular");
  assert.equal(faceSlot("Bold"), "bold");
  assert.equal(faceSlot("Italic"), "italic");
  assert.equal(faceSlot("Oblique"), "italic");
  assert.equal(faceSlot("Bold Italic"), "bold_italic");
  assert.equal(faceSlot("Bold-Oblique"), "bold_italic");
  // ⚠ A weight the pipeline does not draw must not be mistaken for the regular face.
  assert.equal(faceSlot("Light"), null);
  assert.equal(faceSlot("Semibold Italic"), null);
});
