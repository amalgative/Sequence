/**
 * The size an export panel reports.
 *
 * ⚠⚠ **THIS DEFECT SURVIVED EVERY EXISTING TEST AND IT WAS FOUND BY READING THE
 * ARTEFACT.** The Schedule XML panel on the desktop build said *"4,181 bytes"*
 * and the file the chooser wrote was **4,185**. Nothing compares the two: the
 * count is display-only, so every round-trip and fidelity test passed in both
 * states. The lesson this file exists to hold is that **a number shown beside a
 * file is a claim about that file**, and the only way to test it is to produce
 * the real artefact and measure it.
 *
 * ⚠ The ASCII case below is deliberately kept and deliberately labelled: it is
 * TRUE IN BOTH STATES — it passes against the old `.length` implementation too.
 * It is a control for the encoder, not evidence of the fix, and reading it as
 * the latter is exactly how this class of defect stays alive.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { artifactByteLength } from "./artifactBytes";
import { toScheduleXml } from "../io/export/scheduleXml";
import { demoSheet } from "../model/factory";

/* ── the encoder itself ───────────────────────────────────────────────────── */

test("⚠ CONTROL — pure ASCII, where a code-unit count and a byte count agree", () => {
  // ⚠⚠ Passes against the BROKEN implementation as well. Its only job is to
  // prove the encoder is not inflating everything it touches.
  assert.equal(artifactByteLength({ text: "Excavate,5d\n" }), 12);
  assert.equal(artifactByteLength({ text: "" }), 0);
  assert.equal(artifactByteLength({}), 0);
});

test("⚠⚠ a character outside ASCII costs MORE BYTES than it costs string length", () => {
  // An em-dash is one UTF-16 code unit and three UTF-8 bytes.
  assert.equal("—".length, 1);
  assert.equal(artifactByteLength({ text: "—" }), 3);

  // £ is two bytes, € three, and an emoji is a surrogate PAIR — two code units
  // for four bytes, which is the case that also defeats "count the characters".
  assert.equal(artifactByteLength({ text: "£" }), 2);
  assert.equal(artifactByteLength({ text: "€" }), 3);
  assert.equal("🙂".length, 2);
  assert.equal(artifactByteLength({ text: "🙂" }), 4);
});

test("⚠ the BINARY branch was always right and must stay unchanged", () => {
  // ⚠ `atob(b64).length` is the same arithmetic `fromBase64` produced — it
  // builds a `Uint8Array` of exactly this length.
  const bytes = new Uint8Array([0, 1, 2, 250, 255]);
  const b64 = Buffer.from(bytes).toString("base64");
  assert.equal(artifactByteLength({ base64: b64 }), 5);

  // ⚠⚠ `base64` WINS when both are present, matching the writer: it saves the
  // decoded bytes and ignores `text`. A size that disagreed with what is
  // written would be the same defect in the other direction.
  assert.equal(artifactByteLength({ base64: b64, text: "—————————" }), 5);
});

/* ── the real artefact, which is what actually caught it ──────────────────── */

test("⚠⚠ the DEMO schedule's own Schedule XML export — the case that was wrong on screen", () => {
  const xml = toScheduleXml({ sheet: demoSheet(), result: null, now: 0 });

  // ⚠ The default document is not ASCII: it is named "Ground floor — worked
  // example", and that name is written TWICE (Name and Title). This is why the
  // very first export anybody performs showed a wrong number.
  const emDashes = [...xml].filter((c) => c === "—").length;
  assert.equal(emDashes, 2, "the demo schedule's name no longer carries the em-dash this pins");

  const reported = artifactByteLength({ text: xml });
  const onDisk = Buffer.byteLength(xml, "utf8");
  assert.equal(reported, onDisk, "the panel's number is not the size of the file written");

  // ⚠⚠ The regression assertion. Two em-dashes at two EXTRA bytes each is the
  // exact 4-byte gap measured on the desktop build (4,181 → 4,185).
  assert.equal(onDisk - xml.length, 4);
  assert.notEqual(reported, xml.length, "string length is being reported as a byte count again");
});
