/**
 * Compare scenarios' task list draws only the rows in view once it is long (0.6.5 performance pass).
 *
 * Every changed task was a table row of four cells: comparing four versions of a 6,700-row
 * programme put ~6,000 rows into the page and opening the view took ~2.9 s, nearly all of it
 * building them (dev build, measured with `tools/probes/perf-065.steps.mjs`; ~0.45 s after).
 *
 * Rendered to markup here, where nothing scrolls: a list at or under `TASK_LIST_WINDOW_FROM` is drawn
 * whole, exactly as before; a longer one draws a window of it and says how many rows it stands for.
 * That the window follows the scroll to the very last row is the probe's to show — this file pins
 * that the long list is NOT drawn whole, which is the cost.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CompareTasks, TASK_LIST_WINDOW_FROM } from "./ScenarioCompareView";
import type { ScenarioComparison, TaskComparison } from "../engine/scenarioCompare";

function comparison(changed: number): ScenarioComparison {
  const side = (id: string, name: string) => ({
    id,
    name,
    isCurrent: id === "current",
    finish: "2027-01-01",
    finishDeltaDays: 0,
    criticalFloat: 0,
    criticalCount: 1,
    becameCritical: 0,
    leftCritical: 0,
    cost: null,
    costDelta: null,
    costByCode: null,
    changedCount: changed,
  });
  const state = (finish: string) => ({ start: "2026-11-02", finish, startDay: 0, finishDay: 3, durationDays: 4, totalFloat: 0, critical: false, links: [], cost: null });
  const tasks: TaskComparison[] = Array.from({ length: changed }, (_, i) => ({
    rowId: `row_${i}`,
    name: `Task ${i}`,
    states: [state("2026-11-05"), state("2026-11-09")],
    diffs: [{ status: "reference" }, { status: "changed", finishDays: 4 }],
    changed: true,
  }));
  return { sides: [side("current", "Current schedule"), side("scn_a", "Recovery")], tasks };
}

const drawn = (html: string) => (html.match(/data-task-row="/g) ?? []).length;

test("⚠ a list at the threshold is drawn whole, as it always was — no row count, every row", () => {
  const html = renderToStaticMarkup(createElement(CompareTasks, { cmp: comparison(TASK_LIST_WINDOW_FROM), onlyChanged: true, scrollEl: null }));
  assert.equal(drawn(html), TASK_LIST_WINDOW_FROM);
  assert.ok(!html.includes("aria-rowcount"), "a short list states a row count it does not need");
  assert.ok(html.includes("finish 4 days later"), "each row says what changed");
});

test("⚠⚠ a long list is NOT drawn whole — a window of it, and the row count for assistive technology", () => {
  const n = 3000;
  const html = renderToStaticMarkup(createElement(CompareTasks, { cmp: comparison(n), onlyChanged: true, scrollEl: null }));
  assert.ok(drawn(html) < 100, `${drawn(html)} of ${n} rows drawn — the whole list went into the page`);
  assert.ok(html.includes(`aria-rowcount="${n + 1}"`), "the table does not say how many rows it stands for");
  // Pinned by the 0.6.5 mutation sweep: a spacer stands for rows above or below the window. Rendered
  // here with no scroller, the window is EMPTY (nothing is in view), so there are no rows for a
  // spacer to stand for — and none may be drawn.
  assert.equal(drawn(html), 0, "control: with no scroller, nothing is in view");
  assert.ok(!html.includes('aria-hidden="true"'), "a spacer was drawn standing for no rows");
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: what each cell of a task row says. */
test("a task row: dates, duration and float in the row's own words — a summary has no duration, a finished row no float; 'no change' is not said", () => {
  const cmp = comparison(1);
  const t = cmp.tasks[0]!;
  const summary = { ...t.states[0]!, durationDays: null, totalFloat: null };
  const changed = { ...t.states[1]!, totalFloat: 3, critical: true };
  const rows: TaskComparison[] = [
    { ...t, rowId: "row_s", name: "Summary", states: [summary, summary], diffs: [{ status: "reference" }, { status: "same" }] },
    { ...t, rowId: "row_c", name: "Changed", states: [t.states[0]!, changed], diffs: [{ status: "reference" }, { status: "changed", finishDays: 4 }] },
    { ...t, rowId: "row_r", name: "Removed", states: [t.states[0]!, null], diffs: [{ status: "reference" }, { status: "removed" }] },
  ];
  const html = renderToStaticMarkup(createElement(CompareTasks, { cmp: { ...cmp, tasks: rows.map((r) => ({ ...r, changed: true })) }, onlyChanged: false, scrollEl: null }));
  const row = (id: string) => html.slice(html.indexOf(`data-task-row="${id}"`), html.indexOf("</tr>", html.indexOf(`data-task-row="${id}"`)));
  assert.match(row("row_s"), />float —</, "a summary: no duration, and a blank float");
  assert.ok(!/\dd · /.test(row("row_s")), "a summary has no duration");
  assert.match(row("row_c"), /4d · float 3d · critical/);
  assert.ok(!row("row_s").includes("data-change"), "'no change' is not said, and the reference column says nothing");
  assert.equal((row("row_c").match(/data-change/g) ?? []).length, 1, "one change, under the version that changed — none under the reference");
  assert.match(row("row_r"), /data-change[^>]*color:var\(--danger\)[^>]*>removed</);
  assert.match(row("row_c"), /data-change[^>]*color:var\(--accent\)[^>]*>finish 4 days later</);
});
