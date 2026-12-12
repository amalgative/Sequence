/**
 * §12.11's `output.exportSvg` — the page filter and the guard over it. Sweep
 * twenty-three left all three alive.
 *
 * ```ts
 * const pages = page ? out.pages.filter((p) => p.index === page) : out.pages;
 * if (page && pages.length === 0) return { error: `No page ${page}; …` };
 * ```
 *
 * ⚠⚠ **ALL THREE MUTANTS ARE INVISIBLE UNLESS A PAGE IS ACTUALLY NAMED**, and
 * `output.exportSvg` is almost always called without one — `conductor.test.ts`
 * dispatches it bare and asserts it returns SVG, which is true under every
 * reading here. With `page` omitted the filter is not reached at all and the
 * guard short-circuits on `page` being undefined, so the whole line is dead:
 *
 * | mutant | with no `page` | asking for page 1 |
 * |---|---|---|
 * | `p.index !== page` | not reached | 0 pages, then the guard refuses a page that exists |
 * | `pages.length !== 0` | short-circuits | refuses BECAUSE the page was found |
 * | `page \|\| pages.length === 0` | `undefined \|\| false` | refuses on any named page at all |
 *
 * ▶▶ **So the discriminating call is the one that names a page THAT EXISTS.**
 * Each mutant turns it into a refusal, by a different route, and the ordinary
 * bare call cannot see any of them.
 *
 * ⚠ **The known negative is what stops the fix being "delete the guard".** Asking
 * for a page that does NOT exist must still refuse, and the refusal must name the
 * real page count — invariant 8's no-silent-truncation, which is the reason this
 * guard exists rather than returning an empty document list.
 *
 * ⚠ The default template plots to ONE page, so page 1 is the page that exists and
 * page 2 is the one that does not. **The count is read from the answer rather
 * than written down here** — a template change that added a page would otherwise
 * turn this file red for no reason.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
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


type Svg = { template: string; pageCount: number; documents: string[]; error?: string };

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const all = async () => ok<Svg>(await conductor.dispatch("output.exportSvg", {}));

test("⚠ the bare call plots every page — and CANNOT see any of the three mutants", async () => {
  const r = await all();
  assert.equal(r.documents.length, r.pageCount, "a bare export must return one document per page");
  assert.ok(r.documents[0].startsWith("<svg "), "that is not an SVG document");
});

test("⚠⚠ naming a page THAT EXISTS returns exactly that page — the discriminating call", async () => {
  const every = await all();
  const r = ok<Svg>(await conductor.dispatch("output.exportSvg", { page: 1 }));
  assert.equal(r.documents.length, 1, "asking for one page did not return exactly one document");
  assert.equal(
    r.documents[0],
    every.documents[0],
    "the document returned for page 1 is not the plot's first page",
  );
  assert.equal(r.pageCount, every.pageCount, "the reported page count must be the plot's, not the slice's");
});

test("⚠ every page can be asked for by number, one at a time", async () => {
  const every = await all();
  for (let n = 1; n <= every.pageCount; n++) {
    const r = ok<Svg>(await conductor.dispatch("output.exportSvg", { page: n }));
    assert.equal(r.documents.length, 1, `page ${n} did not come back as a single document`);
    assert.equal(r.documents[0], every.documents[n - 1], `page ${n} returned the wrong page`);
  }
});

test("⛔ KNOWN NEGATIVE: a page that does NOT exist still refuses, and names the count", async () => {
  const every = await all();
  const beyond = every.pageCount + 1;
  const r = await conductor.dispatch("output.exportSvg", { page: beyond });
  assert.match(errOf(r), new RegExp(`No page ${beyond}`), "an out-of-range page was not refused");
  assert.match(
    errOf(r),
    new RegExp(`has ${every.pageCount}`),
    "the refusal must say how many pages there are — invariant 8, no silent truncation",
  );
});
