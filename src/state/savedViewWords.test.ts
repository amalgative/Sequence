/**
 * The Views panel's summary of a saved view names its Board lanes and swimlanes and its Calendar
 * person (0.6.6) — `savedViewWords` — in plain words, and only what the view chose.
 *
 * ⚠ Each claim is asserted against a view that chose something ELSE beside it, so a summary that
 * printed the same words for every view, or none, fails.
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { savedViewWords } from "./savedViewSettings";
import { useBoardViewStore, PEOPLE_SWIMLANES } from "./boardViewStore";
import { useCalendarViewStore, NOBODY_ASSIGNED } from "./calendarViewStore";
import { useResourcePoolStore } from "./resourcePoolStore";
import { useSheetStore } from "../store/sheetStore";
import { ViewsPanel } from "../ui/panels/ViewsPanel";
import { ResourceSchema } from "../model/resource";
import { demoSheet } from "../model/factory";
import type { ColumnId } from "../model/ids";

const s = () => useSheetStore.getState();
const mason = ResourceSchema.parse({ id: "res_mason_words", kind: "person", name: "A. Mason" });

let status: ColumnId;
let trade: ColumnId;

beforeEach(() => {
  s().setSheet(demoSheet());
  status = s().addColumn("Status", "dropdown")!;
  trade = s().addColumn("Trade", "dropdown")!;
  useResourcePoolStore.setState({ pool: [mason] });
  useBoardViewStore.setState({ lanesBy: null, swimlanesBy: "" });
  useCalendarViewStore.setState({ person: null });
});

const words = (view: Parameters<typeof savedViewWords>[2]) => savedViewWords(s().sheet, [mason], view);

test("lanes, swimlanes by a column or by person, and the calendar's person — each in plain words", () => {
  assert.deepEqual(words({ board: { lanes: trade, swimlanes: { by: "column", columnId: status } } }), ["board lanes by Trade, swimlanes by Status"]);
  assert.deepEqual(words({ board: { lanes: status, swimlanes: { by: "people" } } }), ["board lanes by Status, swimlanes by person"]);
  assert.deepEqual(words({ calendar: { person: { show: "person", resourceId: mason.id } } }), ["calendar shows A. Mason's tasks"]);
  assert.deepEqual(words({ calendar: { person: { show: "nobody" } } }), ["calendar shows tasks nobody is assigned to"]);
  assert.deepEqual(words({ board: { swimlanes: { by: "people" } }, calendar: { person: { show: "nobody" } } }), [
    "board swimlanes by person",
    "calendar shows tasks nobody is assigned to",
  ]);
});

test("⛔ nothing for a view that carries no board or calendar — and nothing for the defaults it carries", () => {
  assert.deepEqual(words({}), [], "a view saved before 0.6.6");
  assert.deepEqual(words({ board: { lanes: null, swimlanes: { by: "none" } }, calendar: { person: { show: "everyone" } } }), [], "lanes left to the board, no swimlanes, everyone");
  // The control: one choice among the defaults is said, alone.
  assert.deepEqual(words({ board: { lanes: null, swimlanes: { by: "none" } }, calendar: { person: { show: "person", resourceId: mason.id } } }), ["calendar shows A. Mason's tasks"]);
});

test("a deleted column and a person not in the pool are named as such, not as ids", () => {
  assert.deepEqual(words({ board: { lanes: "col_gone" as ColumnId, swimlanes: { by: "column", columnId: "col_gone2" as ColumnId } } }), [
    "board lanes by a removed column, swimlanes by a removed column",
  ]);
  assert.deepEqual(words({ calendar: { person: { show: "person", resourceId: "res_nobody_here" } } }), ["calendar shows an unknown resource's tasks"]);
  assert.deepEqual(words({ zoomPxPerDay: 24.4 }), ["zoom 24px/d"]);
});

/** Render with the stores as they ARE — a static render reads a store's initial state (`calendarShading.test.ts`). */
function render(): string {
  const stores = [useSheetStore, useResourcePoolStore] as unknown as { getState: () => object; getInitialState: () => object }[];
  const saved = stores.map((x) => ({ ...x.getInitialState() }));
  stores.forEach((x) => Object.assign(x.getInitialState(), x.getState()));
  try {
    return renderToStaticMarkup(createElement(ViewsPanel)).replace(/<!-- -->/g, "");
  } finally {
    stores.forEach((x, i) => {
      const init = x.getInitialState() as Record<string, unknown>;
      for (const k of Object.keys(init)) delete init[k];
      Object.assign(init, saved[i]);
    });
  }
}

test("⛔ the Views panel's line for each view says its board and calendar — saved through the real path", () => {
  useBoardViewStore.setState({ lanesBy: trade, swimlanesBy: PEOPLE_SWIMLANES });
  useCalendarViewStore.setState({ person: mason.id });
  s().saveView("Mason's board");
  useBoardViewStore.setState({ lanesBy: null, swimlanesBy: "" });
  useCalendarViewStore.setState({ person: NOBODY_ASSIGNED });
  s().saveView("Unassigned");
  useCalendarViewStore.setState({ person: null });
  s().saveView("Plain");

  const html = render();
  const line = (name: string) => {
    const at = html.indexOf(`>${name}</strong>`);
    assert.ok(at >= 0, `no view called ${name}`);
    const next = html.indexOf("</strong>", at + name.length + 10);
    return html.slice(at, next < 0 ? undefined : next).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  };
  assert.match(line("Mason&#x27;s board"), /no filter · board lanes by Trade, swimlanes by person · calendar shows A\. Mason&#x27;s tasks/);
  assert.match(line("Unassigned"), /no filter · calendar shows tasks nobody is assigned to/);
  assert.doesNotMatch(line("Unassigned"), /board/);
  assert.doesNotMatch(line("Plain"), /board|calendar/);
});
