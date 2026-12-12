import { test } from "node:test";
import assert from "node:assert/strict";
// ⛔⛔ Required, not decorative — the convention `mutationSweepKill.test.ts` set. Without it the
// bare runner is GREEN and `npm test` is RED at `tsc`, with ZERO tests run.
// @ts-expect-error — untyped tool module, imported so the REAL splice is tested
import { familyDocument, BEGIN, END } from "../tools/shared-ui-index.mjs";

/**
 * `familyDocument` — THE SPLICE THAT WRITES INTO ANOTHER REPOSITORY'S FILE.
 *
 * ## ⛔⛔ WHY THIS FILE EXISTS (2026-09-10)
 *
 * The first sweep of `tools/` (2026-09-09) left three survivors here and filed them as *"the WRITE
 * path"*, reachable only by a run that writes `SHARED_UI.md` — which lives at the WORKSPACE root,
 * **outside this checkout, in a tree four other repositories share**. They were parked pending a
 * ruling on whether the suite may touch anything outside its own checkout.
 *
 * ▶▶ **That framing was wrong about this function, and the ruling was not needed for it.**
 * `familyDocument(existing, block)` is PURE: it takes the current text and returns the next text.
 * Only its CALLER writes. Exporting it — exactly as `renderBlock` is exported — closes all three
 * without a filesystem, a scratch directory or a sibling repo.
 *
 * ⚠ The outside-checkout ruling (2026-09-10: **no** — inject the paths instead) still governs the
 * REST of that survivor list. It does not govern this.
 *
 * ## ⛔ Why the three branches are not interchangeable
 *
 * The dangerous confusion is between "no markers" and "markers present". The family document is
 * shared prose: **four other repositories own the parts outside our markers.** Treat a marked file
 * as unmarked and our block is appended again on every run; treat an unmarked file as marked and
 * `slice(0, -1)` arithmetic runs over text this repository did not write.
 */

const BLOCK = `${BEGIN}\nour generated rows\n${END}`;

test("⛔ no file yet — the PREAMBLE is written, once", () => {
  const out = familyDocument(null, BLOCK);
  assert.match(out, /^# SHARED_UI\.md/, "a fresh document opens with the preamble, not with our block");
  assert.ok(out.includes(BLOCK), "and carries the block");
  // ⚠ The preamble is WRITE-ONCE by design — the tool's own docblock says editing the constant
  // does nothing to an existing file — so it must appear on this branch and no other.
});

test("⛔⛔ a family document another repo started is APPENDED to, never clobbered", () => {
  const theirs = "# SHARED_UI.md\n\nRedline's paragraph, which we did not write.\n";
  const out = familyDocument(theirs, BLOCK);
  assert.ok(out.includes("Redline's paragraph, which we did not write."), "their words survive");
  assert.ok(out.includes(BLOCK), "and ours is added");
  assert.ok(out.indexOf("Redline's paragraph") < out.indexOf(BEGIN), "ours goes after theirs");
  assert.doesNotMatch(
    out,
    /no shared UI package is planned/,
    "and the preamble is NOT re-written over a document somebody else already opened",
  );
});

test("⛔⛔ markers present — ONLY what lies between them is replaced", () => {
  const existing = [
    "# SHARED_UI.md",
    "",
    "Redline's paragraph above our block.",
    "",
    BEGIN,
    "STALE ROWS FROM A PREVIOUS RUN",
    END,
    "",
    "Redline's paragraph BELOW our block.",
    "",
  ].join("\n");

  const out = familyDocument(existing, BLOCK);
  assert.doesNotMatch(out, /STALE ROWS FROM A PREVIOUS RUN/, "the old rows go");
  assert.ok(out.includes("our generated rows"), "the new rows arrive");
  assert.ok(out.includes("Redline's paragraph above our block."), "prose above survives");
  assert.ok(out.includes("Redline's paragraph BELOW our block."), "and prose below survives");

  // ⛔ THE DISCRIMINATOR. Reading a MARKED document as unmarked appends a second copy and leaves
  // the stale one; every assertion above except this one would still pass on the stale text alone.
  assert.equal(
    out.split(BEGIN).length - 1,
    1,
    "exactly ONE generated block — appending instead of splicing duplicates it on every run",
  );
});

test("⚠ CONTROL — the three branches really do return three different things", () => {
  // Without this, three tests could be passing against one code path that happens to satisfy all
  // of them. Same shape as `versionSyncAlarm.test.ts`'s undrifted-copy control.
  const marked = `head\n${BEGIN}\nold\n${END}\ntail\n`;
  const outs = [familyDocument(null, BLOCK), familyDocument("head only\n", BLOCK), familyDocument(marked, BLOCK)];
  assert.equal(new Set(outs).size, 3, "fresh, append and splice must be three distinct results");
});
