/**
 * The Board finds each card's row once (0.6.6 performance pass) — and builds the same board.
 *
 * `BoardView` hands `buildBoard` every task's id, and each id was searched for along the rows: the
 * square of the programme, most of a board's build on a 6,700-row schedule. Now the rows are indexed
 * once. ⚠ Counted (row reads through a Proxy), never timed; proved red by breaking the source
 * (`tools/mutation-control.mjs`; the case is in the handback).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBoard } from "./layout";
import { schedule065 } from "../../../test/perf/schedule065";
import type { Column, Sheet } from "../../model";

const F = schedule065({ rows: 600, series: 1, scenarios: 1 });
const STAGES = ["Not started", "In progress", "Done"];
const stage = { ...F.sheet.columns[0]!, id: "col_stage" as Column["id"], name: "Stage", type: "dropdown", options: { values: STAGES } } as Column;
const base: Sheet = {
  ...F.sheet,
  columns: [...F.sheet.columns, stage],
  rows: F.sheet.rows.map((r, i) => (i % 4 ? { ...r, cells: { ...r.cells, [stage.id]: STAGES[i % 3]! } } : r)),
};

test("⚠⚠ a board of every task reads each row a bounded number of times, not once per other row", () => {
  let reads = 0;
  const rows = new Proxy(base.rows, {
    get(t, k, r) {
      if (typeof k === "string" && /^\d+$/.test(k)) reads++;
      return Reflect.get(t, k, r);
    },
  });
  const sheet: Sheet = { ...base, rows };
  const ids = [...F.leafIds].reverse(); // the last rows first: a search would walk nearly all of them
  const people = { assignments: base.assignments, nameOf: (id: string) => F.pool.find((p) => p.id === id)?.name ?? "Unknown resource" };
  const board = buildBoard({ sheet, groupByColumnId: stage.id, rowIds: ids, swimlanePeople: people, fieldColumnIds: [F.col.duration!] })!;
  assert.ok(reads <= 3 * base.rows.length, `a ${ids.length}-card board read ${reads} rows of ${base.rows.length} — each card searched the rows`);

  // The same board as from the plain rows, in the same order.
  const plain = buildBoard({ sheet: base, groupByColumnId: stage.id, rowIds: ids, swimlanePeople: people, fieldColumnIds: [F.col.duration!] })!;
  assert.deepEqual(board, plain);
  const cards = board.swimlanes.flatMap((s) => s.lanes.flatMap((l) => l.cards.map((c) => c.rowId)));
  assert.ok(cards.length >= ids.length, "every task is on the board (a shared task once per person)");
  // An id the sheet does not hold is left out, as before.
  const withStranger = buildBoard({ sheet: base, groupByColumnId: stage.id, rowIds: ["row_nobody", ...ids.slice(0, 5)] })!;
  assert.equal(withStranger.swimlanes[0]!.lanes.flatMap((l) => l.cards).length, 5);
  // Two rows with one id (it should never happen): the FIRST is the card, as the search found.
  const original = base.rows.find((r) => r.id === ids[0])!;
  const twin = { ...original, cells: { ...original.cells, [F.sheet.columns[0]!.id]: "The twin", [stage.id]: "Done" } };
  const doubled = buildBoard({ sheet: { ...base, rows: [...base.rows, twin] }, groupByColumnId: stage.id, rowIds: [ids[0]!] })!;
  const only = doubled.swimlanes[0]!.lanes.flatMap((l) => l.cards);
  assert.deepEqual(only.map((c) => c.title), [String(original.cells[F.sheet.columns[0]!.id])]);
});

test("board supports hideDates mode, multi-select tags, and inline row checklists", () => {
  const tagsCol = { ...stage, id: "col_tags" as Column["id"], name: "Tags", type: "dropdown", options: { multiSelect: true, values: ["Design", "Urgent"], colors: { Urgent: "#e05a47" } } } as Column;
  const row0 = { ...base.rows[0]!, cells: { ...base.rows[0]!.cells, [stage.id]: "In progress", [tagsCol.id]: "Design, Urgent" } };
  const sheetWithMeta: Sheet = {
    ...base,
    scheduleEnabled: false,
    columns: [...base.columns, tagsCol],
    rows: [row0, ...base.rows.slice(1)],
    checklists: {
      [row0.id]: [
        { id: "c1", text: "Wire schema", done: true },
        { id: "c2", text: "Test view", done: false },
      ],
    },
  };
  const board = buildBoard({ sheet: sheetWithMeta, groupByColumnId: stage.id, rowIds: [row0.id], hideDates: true })!;
  const card = board.swimlanes[0]!.lanes.flatMap((l) => l.cards)[0]!;
  assert.equal(card.startDate ?? null, null);
  assert.equal(card.finishDate ?? null, null);
  assert.equal(Boolean(card.isCritical), false);
  assert.equal(Boolean(card.isMilestone), false);
  assert.deepEqual(card.tags?.map((t) => t.label), ["Design", "Urgent"]);
  assert.equal(card.tags?.[1]?.color, "#e05a47");
  assert.deepEqual(card.checklist, { done: 1, total: 2 });
});
