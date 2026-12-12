/**
 * What a person is shown after *Copy Gantt as image* and *Gantt as PNG…* — and the clipboard
 * FALLBACK, which must hand over the picture to save rather than fail quietly.
 *
 * ⚠ Driven through `describe`, the one function the shell routes every result through, with the
 * fields the actions actually return (`conductor/actions.ts`, `ganttImageResult`).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { describe } from "./resultSentence";

const IMAGE = {
  rows: 9,
  from: "2026-01-05",
  to: "2026-02-06",
  width: 1800,
  height: 620,
  scale: 2,
  bytes: 3,
  filename: "Ground_floor-gantt.png",
  summary: "Copied 9 rows, 5 Jan – 6 Feb, 1800×620",
  notes: [] as string[],
  dataUrl: "data:image/png;base64,iVBORw0K",
};

test("copied: ONE line in the notice — nothing to save, nothing in a panel", () => {
  const d = describe("output.copyImage", { copied: true, ...IMAGE });
  assert.deepEqual(d, { kind: "notice", text: "Copied 9 rows, 5 Jan – 6 Feb, 1800×620." });
});

test("copied, with a fallback taken: the note rides along in the same line", () => {
  const d = describe("output.copyImage", { copied: true, ...IMAGE, notes: ["The Gantt is not showing, so the image covers the whole programme."] });
  assert.equal(d?.kind, "notice");
  assert.match(d && d.kind === "notice" ? d.text : "", /not showing/);
});

test("⛔ NOT copied: the refusal is said, and the picture is a Save button — never silent, never lost", () => {
  const d = describe("output.copyImage", {
    copied: false,
    clipboardError: "The browser refused clipboard access — it allows it only right after a click, with the window focused.",
    ...IMAGE,
    summary: "Drew 9 rows, 5 Jan – 6 Feb, 1800×620",
  });
  assert.equal(d?.kind, "files", "the fallback is a file to save, not an error that drops the picture");
  if (d?.kind !== "files") return;
  assert.deepEqual(d.files.map((f) => [f.filename, f.mime, f.artifact, f.base64]), [["Ground_floor-gantt.png", "image/png", "png", "iVBORw0K"]]);
  assert.match(d.note ?? "", /refused clipboard access/);
  assert.match(d.note ?? "", /Save it instead/);
});

test("export: the picture to save, with what it shows", () => {
  const d = describe("output.exportImage", { ...IMAGE, summary: "Drew 9 rows, 5 Jan – 6 Feb, 1920×661", width: 1920, height: 661 });
  assert.equal(d?.kind, "files");
  if (d?.kind !== "files") return;
  assert.equal(d.files[0].base64, "iVBORw0K", "the base64 is taken AFTER the data-URL prefix");
  assert.equal(d.note, "Drew 9 rows, 5 Jan – 6 Feb, 1920×661.");
});

test("an error is an error for both", () => {
  assert.equal(describe("output.copyImage", { error: "The view shows no rows" })?.kind, "error");
  assert.equal(describe("output.exportImage", { error: "x" })?.kind, "error");
});
