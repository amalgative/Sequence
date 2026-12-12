import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as ladder from "./escLadder";
// ⚠ Read off the module object rather than imported by name, so that the rule being ABSENT fails these
// assertions instead of failing the file at import — which is how the red-before was taken.

/**
 * ⛔ Esc closes Print / plot's preview — rung 1 of the Esc ladder ("a modal dialog closes itself").
 *
 * Found driving the app before 0.6.4 (`tools/probes/sweep-menus.steps.mjs`): File ▸ Print / plot…
 * opens a full-window overlay that Esc did not close. Its only Escape handler cleared an annotation
 * selection; with nothing selected the key did nothing at all, and every other full-window surface in
 * the app (the open dashboard, report and snapshot views, Settings, Search) closes on it. It was not
 * `aria-modal` either, so the shell's ladder did not defer to it — Esc pressed over the preview could
 * fall through to the dock panel hidden BEHIND it, and Alt / F10 could open the menu bar under it.
 */

type PreviewState = { otherModal: boolean; regionDrag: boolean; drag: boolean; selected: boolean };
const previewEscape = (ladder as unknown as { previewEscape?: (s: PreviewState) => string }).previewEscape;
const idle: PreviewState = { otherModal: false, regionDrag: false, drag: false, selected: false };

test("⛔ with nothing in progress and nothing selected, Esc CLOSES the preview", () => {
  assert.equal(typeof previewEscape, "function", "escLadder has no rule for the preview");
  assert.equal(previewEscape!(idle), "close");
});

test("innermost first: a region drag, then an annotation drag, then the selection — each takes one Esc", () => {
  assert.equal(previewEscape!({ ...idle, regionDrag: true, drag: true, selected: true }), "cancel-region");
  assert.equal(previewEscape!({ ...idle, drag: true, selected: true }), "cancel-drag");
  assert.equal(previewEscape!({ ...idle, selected: true }), "deselect", "a selected annotation lost on the same key that closes");
});

test("⚠ a dialog opened OVER the preview (the save chooser) gets the key — the preview does not close under it", () => {
  assert.equal(previewEscape!({ ...idle, otherModal: true }), "defer");
  assert.equal(previewEscape!({ ...idle, otherModal: true, selected: true }), "defer");
});

test("the preview is aria-modal and its Escape handler asks the rule and closes on its answer", () => {
  const src = readFileSync(new URL("./OutputPreview.tsx", import.meta.url), "utf8");
  const root = src.slice(src.indexOf('aria-label="Output preview"') - 200, src.indexOf('aria-label="Output preview"') + 60);
  assert.match(root, /aria-modal="true"/, "the overlay is not aria-modal, so the shell's ladder does not defer to it");
  const handler = src.slice(src.indexOf('if (e.key !== "Escape") return;'), src.indexOf("if (!open) return null;"));
  assert.match(handler, /previewEscape\(/, "the Escape handler does not ask escLadder's rule");
  assert.match(handler, /=== "close"\)[\s\S]{0,80}close\(\)/, "the Escape handler never closes the preview");
});
