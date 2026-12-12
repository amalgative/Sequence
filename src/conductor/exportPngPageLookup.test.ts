/**
 * §12.11's `output.exportPng` — the page lookup, reached by giving the suite the
 * one thing the handler checks for.
 *
 * ⛔⛔ **`exportPngAction.test.ts` SAYS THE HAPPY PATH "CANNOT RUN HERE AT ALL",
 * AND THAT IS TRUE OF THE RASTERISER, NOT OF THIS LINE.** The handler's first
 * statement is `if (typeof document === "undefined") return { error: … }`, so
 * headless it returns before reaching anything. **The obstacle was the FIXTURE,
 * not the code** — this repository's three previous "unreachable" notes each named
 * the wrong obstacle the same way, and a written argument for unreachability is
 * still a claim to be re-derived rather than inherited.
 *
 * ▶▶ **Defining `document` is enough to reach the page lookup**, which sits well
 * before the rasteriser:
 *
 * ```ts
 * const target = out.pages.find((p) => p.index === wanted);
 * if (!target) return { error: `No page ${wanted}; the plot has ${out.pageCount}.` };
 * const blob = await pageToPng(target, …);   // ← needs Image + canvas; still out of reach
 * ```
 *
 * ⚠⚠ **So the assertion is about WHERE EXECUTION GETS TO, and it is honest
 * precisely because the rasteriser fails.** Asking for a page that EXISTS must
 * fail at `pageToPng` (`Image is not defined`); asking for one that does NOT must
 * be refused by the guard, in a sentence naming the real page count. **Inverted,
 * the lookup returns nothing for the page that exists and the two swap places.**
 * ⚠ A test asserting only "page 99 is refused" passes under the mutant — the
 * refusal is what the mutant produces for every valid page too.
 *
 * ⛔ **`document` IS STUBBED, AND ONLY A `typeof` CHECK EVER SEES IT.** Nothing on
 * this path calls a DOM method before `pageToPng`, so the stub cannot make the
 * action believe something false about its environment. Node runs each test file
 * in its own process, so this does not leak into `exportPngAction.test.ts`, which
 * asserts the opposite — that with NO document the action refuses in a sentence.
 *
 * ⚠⚠ **THE SECOND ROW ON THIS HANDLER — `pageToPng(target, scale === undefined ? {} : { scale })`
 * — IS REACHED HERE TOO, WITHOUT A DOM, AND ITS NOTE NAMED THE WRONG OBSTACLE FOR SIX DAYS.**
 * Inverted, the ternary swaps which calls carry a scale: a caller asking for `scale: 1` gets `{}`
 * and `png.ts` rasterises at its default of 2. The row said reaching it needed *"a working `Image`
 * AND a 2D canvas context"*, because `png.ts` does not USE `opts.scale` until `canvas.width` —
 * after the `new Image()` that throws here. ▶▶ **Re-derived 2026-09-23: it does not need to USE
 * it, only to READ it, and the read is on `pageToPng`'s FIRST line, before the throw.** `{}` and
 * `{ scale: 1 }` differ in whether `opts.scale` is an OWN property, and a read of an absent property
 * walks to `Object.prototype` — so a getter parked there for the duration of one dispatch sees the
 * read if and only if the options object did NOT carry the scale. That is the whole mutant, and it
 * is observed at the product's own line, not through a stand-in.
 * ⛔ **No canvas is fabricated and nothing computes in the stub** — the getter returns `undefined`,
 * exactly what an absent property yields, and only records WHO asked. The record's refusal to fake a
 * canvas stands, and so does its reason: an assertion about a mock's arithmetic proves nothing.
 * ⚠ It kills THIS row and no other: `png.ts :47` and `:69` stay open by the owner's standing
 * decision, and neither is visible to an own-property check (`:47` changes a VALUE, `:69` is read
 * after the throw). `png.ts`'s pixels are still verified by driving the app.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

/**
 * ⛔⛔ **THIS FILE USED TO GET ITS SHEET FOR FREE, AND THAT WAS THE DEFAULT DOING UNDECLARED WORK.**
 * Until 2026-09-14 the store opened with `demoSheet()`, so every test here dispatched against a
 * worked example nobody had asked for in this file. Removing the default schedule (decided 2026-09-14 —
 * the window now opens on a start screen) turned that into 13 failures across five files, all
 * saying variations of "this sheet has no schedule enabled".
 *
 * ▶▶ **The failures were the point.** A test that depends on a fixture it never names is a test
 * whose subject can be changed from somewhere else entirely. Declaring it here costs one line and
 * makes the dependency visible.
 */
useSheetStore.getState().setSheet(demoSheet());


/**
 * ⚠ Before importing `actions`, because the handler reads `document` at call time
 * but this makes the intent explicit: the stub is the fixture, not a side effect.
 */
(globalThis as { document?: unknown }).document = {};

const { conductor } = await import("./actions");

const errOf = (r: { ok: boolean; result?: unknown; error?: unknown }) =>
  r.ok ? String((r.result as { error?: string } | undefined)?.error ?? "") : String(r.error ?? "");

test("⚠ the fixture: `document` is defined, so the headless refusal is NOT what we are reading", async () => {
  assert.notEqual(typeof document, "undefined", "the stub did not take, and every test below is vacuous");
  const r = await conductor.dispatch("output.exportPng", { page: 1 });
  assert.doesNotMatch(errOf(r), /needs a canvas to rasterise/, "the handler still took the headless exit");
});

test("⚠⚠ a page THAT EXISTS gets past the lookup — it fails at the rasteriser, not the guard", async () => {
  const r = await conductor.dispatch("output.exportPng", { page: 1 });
  assert.doesNotMatch(
    errOf(r),
    /No page 1/,
    "the lookup did not find page 1, so it is matching the wrong page",
  );
  assert.match(
    errOf(r),
    /Image is not defined/,
    "execution did not reach `pageToPng`, so this test is no longer measuring the lookup",
  );
});

test("⚠ defaulting to page 1 when none is named reaches the rasteriser too", async () => {
  const r = await conductor.dispatch("output.exportPng", {});
  assert.doesNotMatch(errOf(r), /No page 1/, "`page ?? 1` did not resolve to a real page");
  assert.match(errOf(r), /Image is not defined/);
});

test("⛔ KNOWN NEGATIVE: a page that does NOT exist is refused, and names the count", async () => {
  const r = await conductor.dispatch("output.exportPng", { page: 99 });
  assert.equal(r.ok, true, "an out-of-range page is a refusal, not a thrown dispatch");
  assert.match(errOf(r), /No page 99/, "an out-of-range page was not refused");
  assert.match(
    errOf(r),
    /the plot has \d+\./,
    "the refusal must say how many pages there are — invariant 8, no silent truncation",
  );
});

/**
 * ⛔⛔ THE SCALE A CALLER ASKS FOR IS THE SCALE THE RASTERISER IS HANDED — see the header for why
 * this needs no DOM.
 *
 * ⚠ The accessor is `configurable` and NON-enumerable, so `for…in` (zod's strip pass) and
 * `Object.keys` never see it, and it is removed in a `finally`: the only thing it can change is
 * `"scale" in x`, and nothing on this path asks that. ⚠ Hits are filtered to reads made FROM
 * `output/png.ts`, so an unrelated `.scale` read anywhere else in plotting cannot be counted.
 */
async function pngReadsWithoutOwnScale(run: () => Promise<unknown>): Promise<number> {
  let hits = 0;
  Object.defineProperty(Object.prototype, "scale", {
    configurable: true,
    enumerable: false,
    get() {
      // ⚠ The IMMEDIATE caller only — frame [2], after "Error" and this getter. Matching anywhere
      // in the stack would also count a `.scale` read in `svg.ts` made while `pageToPng` is on it.
      const caller = (new Error().stack ?? "").split("\n")[2] ?? "";
      if (/output[\\/]png\.ts/.test(caller)) hits += 1;
      return undefined;
    },
    /*
     * ⛔ A getter alone BREAKS ASSIGNMENT: `x.scale = 1` on any object that lacks its own `scale`
     * throws "has only a getter" in strict code — measured, zod's `mergeObjectSync` does exactly
     * that when it builds the parsed params. So assignment is given back its ordinary meaning: an
     * own, writable, enumerable data property on the receiver, as if the getter were not there.
     */
    set(value: unknown) {
      Object.defineProperty(this, "scale", { value, writable: true, enumerable: true, configurable: true });
    },
  });
  try {
    await run();
  } finally {
    delete (Object.prototype as { scale?: unknown }).scale;
  }
  return hits;
}

test("⚠⚠ CONTROL — the probe SEES `png.ts` read an options object that carries no scale", async () => {
  // ⚠ Called directly, so this does not pin which shape the ACTION passes when no scale is asked
  // for — `{}` and `{ scale: undefined }` rasterise identically, and either is a fine handler.
  const { pageToPng } = await import("../output/png");
  const { plot } = await import("../output/plot");
  const { scheduleSheet } = await import("../engine/bridge");
  const { createTemplate } = await import("../output/template");
  const sheet = demoSheet();
  const page = plot({ template: createTemplate("Probe"), sheet, result: scheduleSheet(sheet)! }).pages[0];
  const hits = await pngReadsWithoutOwnScale(() => pageToPng(page, {}).catch(() => undefined));
  assert.ok(hits >= 1, "the getter never fired for a read from png.ts — every assertion below would pass vacuously");
});

test("⛔⛔ `scale: 1` REACHES `pageToPng` AS ITS OWN PROPERTY — not dropped for the default of 2", async () => {
  let err = "";
  const hits = await pngReadsWithoutOwnScale(async () => {
    err = errOf(await conductor.dispatch("output.exportPng", { page: 1, scale: 1 }));
  });
  assert.match(err, /Image is not defined/, "execution did not reach `pageToPng`, so the probe measured nothing");
  assert.equal(
    hits,
    0,
    "⛔ `png.ts` found no `scale` on the options it was handed — the caller's resolution was dropped and the PNG would be rasterised at the default",
  );
});
