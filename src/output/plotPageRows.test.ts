/**
 * §12.6's row bands — every row on EXACTLY ONE sheet, including the tall one that did not fit.
 *
 * ⛔⛔ **THE DEFECT IS A ROW PRINTED TWICE.** `plotPage` takes its rows as
 * `rows.slice(page.fromRow, page.toRow + 1)`. Widen that to `+ 2` and each page also carries the
 * FIRST row of the next band. The body clip (`box.y + box.h > bodyY + bodyH`) is what would have to
 * refuse it — ⚠⚠ **but the extra row's box is not its own.** `pageMetrics` is built from the
 * UNWIDENED slice, so the extra index has no height and `boxOf` falls back to `m.rowHeight`: the
 * clip asks whether a DEFAULT-height row fits in the slack, not whether THIS row does.
 *
 * ▶▶ **So the axis that separates the two versions is ROW-HEIGHT VARIANCE, and nothing before this
 * file varied it.** With uniform rows `m.rowHeight` IS the real height, `rowBands` stopped exactly
 * because the next row did not fit, and the clip refuses the extra row every time — which is why
 * `boundaryTemplate()`'s 24 uniform `Filler N` rows came back byte-identical across 6, then 41, then
 * 61 configurations (`MUTATION_SURVIVORS.json`, `plot.ts` row, refuted 2026-09-07). Here the row
 * after the break is 3× tall (a §3.5 `barHeight` rule — `barFractionOf` feeds it to `rowHeightFor`,
 * which multiplies the default row by it), and the page before it keeps TWO default rows of slack:
 * the tall row does not fit, so the band ends; a default-height box does fit, so under `+ 2` the
 * clip lets it through and the row prints at the foot of page 1 AND at the head of page 2.
 * ✅ Measured 2026-09-23 by applying `+ 2` with `tools/mutation-control.mjs`: the last test goes red.
 *
 * ⚠⚠ **THE FIXTURE IS DERIVED, NOT HARD-CODED, AND THE CONTROLS SAY SO FIRST.** The tall row goes
 * at `perPage - 2`, where `perPage` is counted off a uniform plot at the same template. That keeps
 * the slack at ≥ 2 default rows and < 3 whatever the page size or type metrics become — `perPage`
 * is `floor(body / row)`, so `body - (perPage - 2)·row` lies in `[2·row, 3·row)`. If the controls
 * fail, the fixture has drifted off the boundary: re-derive it, do not relax them.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRow, demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { FormatRuleSchema } from "../model/formatting";
import { createTemplate } from "./template";
import { plot } from "./plot";
import type { PlottedPage } from "./draw";

const TALL = "TALLROW";
const ROWS = 60;
const base = demoSheet();
const nameCol = base.columns[0].id;

/** `ROWS` uniform filler rows, one of them named `TALL` and grown 3× by a §3.5 rule. */
function sheetWith(tallAt: number | null) {
  const rows = Array.from({ length: ROWS }, (_, i) => createRow({ [nameCol]: i === tallAt ? TALL : `F${i}` }));
  return {
    ...base,
    rows,
    formatRules: [
      FormatRuleSchema.parse({
        id: "rul_tall_row",
        name: "Tall row",
        enabled: true,
        columnIds: [],
        condition: { combinator: "and", conditions: [{ columnId: nameCol, op: "equals", value: TALL }] },
        format: { barHeight: 3 },
      }),
    ],
  } as typeof base;
}

function template() {
  const t = createTemplate("Row bands");
  t.page = { ...t.page, sizeId: "a4", orientation: "landscape" };
  return t;
}

/** The row names each programme page prints, in order — the grid's name cells. */
function namesPerPage(tallAt: number | null): string[][] {
  const sheet = sheetWith(tallAt);
  const out = plot({ template: template(), sheet, result: scheduleSheet(sheet)! });
  const isRowName = (s: string) => s === TALL || /^F\d+$/.test(s);
  return out.pages
    .map((p: PlottedPage) => p.ops.flatMap((o) => (o.op === "text" && isRowName(String(o.text)) ? [String(o.text)] : [])))
    .filter((names) => names.length > 0);
}

const perPage = namesPerPage(null)[0].length;
const tallAt = perPage - 2;

test("⚠⚠ CONTROL — uniform rows paginate, so there IS a next band to leak from", () => {
  const uniform = namesPerPage(null);
  assert.ok(uniform.length >= 2, `the fixture must span at least two row bands, got ${uniform.length}`);
  assert.ok(perPage >= 3, `the page must hold at least three default rows, got ${perPage}`);
  assert.deepEqual(uniform.flat(), Array.from({ length: ROWS }, (_, i) => `F${i}`), "every uniform row prints once, in order");
});

test("⚠⚠ CONTROL — the tall row is the first of page 2 with ≥ 2 default rows of slack left on page 1", () => {
  const pages = namesPerPage(tallAt);
  // ⚠ The tall row is filtered OUT of page 1 here on purpose: this control measures where the BAND
  // broke, and whether the tall row also leaked onto page 1 is the test below's question, not this
  // one's. Counted with it, the control goes red under the mutant too and stops being a control.
  const band1 = pages[0].filter((n) => n !== TALL);
  assert.equal(band1.length, tallAt, `page 1's band must stop just before the tall row (${tallAt} rows) — it holds ${band1.length}`);
  // ⚠ No separate "slack ≥ 2 rows" assertion: with `band1.length === perPage - 2` it would be
  // arithmetic on the line above and could not fail. The equality IS the slack check.
  assert.equal(pages[1][0], TALL, "the tall row did not open page 2 — the band broke somewhere else");
});

test("⛔⛔ A ROW TOO TALL FOR THE SLACK PRINTS ON ONE SHEET, NOT AT THE FOOT OF THIS ONE AND THE HEAD OF THE NEXT", () => {
  const pages = namesPerPage(tallAt);
  const onPages = pages.flatMap((names, i) => (names.includes(TALL) ? [i + 1] : []));
  assert.deepEqual(onPages, [2], `${TALL} must print on programme page 2 only — it printed on ${onPages.join(", ")}`);
  assert.equal(pages[0].at(-1), `F${tallAt - 1}`, "page 1 must end on the row before the tall one");
  // ⚠ The whole-sheet form of the same invariant: every row, once, in order.
  const expected = Array.from({ length: ROWS }, (_, i) => (i === tallAt ? TALL : `F${i}`));
  assert.deepEqual(pages.flat(), expected, "a row was printed twice or dropped across the page break");
});
