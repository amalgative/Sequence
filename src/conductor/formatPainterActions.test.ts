/**
 * Copy formatting through its ACTIONS — `format.copy`, `format.paste`, `format.stop` — against the
 * real store: scope, replace-not-merge, rules untouched, locked rows, one undo step, single-use vs
 * sticky, and the doors (keys, Esc, menu, toolbar, bar menu) that reach them.
 *
 * ⚠ Proved by breaking the source with `tools/mutation-control.mjs` on 2026-10-07 — 13 cases in the
 * actions, 2 in the store (a paste that rewrites the rules; a no-op that commits), the Esc rung in
 * `App.tsx` and the grid's click — all RED.
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useFormatPainterStore } from "../state/formatPainterStore";
import { useNoticeStore } from "../state/noticeStore";
import { paintedSentence, painterArmed, paintRows } from "../render/formatPainterClick";
import { createScheduleSheet } from "../model/factory";
import { KeyRegistry } from "../keys/registry";
import { DEFAULT_BINDINGS } from "../keys/defaults";
import type { RowFormat } from "../model/formatting";

const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");
const res = (r: unknown) => (r as { result: Record<string, unknown> }).result;
const st = () => useSheetStore.getState();
const own = (rowId: string) => st().sheet.barOverrides[rowId];

const SOURCE: RowFormat = { bold: true, textColor: "#cc0000", barFill: "#2e7d32" };
const TARGET: RowFormat = { italic: true, barFill: "#c0392b" };

/** Four rows: A (formatted), B (formatted differently), C (plain), D (plain). */
function sheet(): { a: string; b: string; c: string; d: string; nameCol: string } {
  st().setSheet(createScheduleSheet());
  for (let i = 0; i < 4; i++) st().addRow();
  const [a, b, c, d] = st().sheet.rows.map((r) => r.id as string);
  st().setBarOverride(a as never, structuredClone(SOURCE));
  st().setBarOverride(b as never, structuredClone(TARGET));
  const nameCol = st().sheet.columns[0]!.id as string;
  st().select(a as never, nameCol as never);
  useFormatPainterStore.getState().stop();
  return { a: a!, b: b!, c: c!, d: d!, nameCol };
}

beforeEach(() => useFormatPainterStore.getState().stop());

test("copying a CELL then pasting: the cell slice moves, the target's bar stays", async () => {
  const { a, b, nameCol } = sheet();
  const r = await conductor.dispatch("format.copy", { row: a, column: nameCol });
  assert.equal(err(r), "");
  assert.equal(res(r).scope, "cell");
  await conductor.dispatch("format.paste", { rows: [b] });
  assert.deepEqual(own(b), { bold: true, textColor: "#cc0000", barFill: "#c0392b" });
});

test("copying a ROW then pasting: everything moves, the bar's colour included", async () => {
  const { a, b } = sheet();
  const r = await conductor.dispatch("format.copy", { row: a });
  assert.equal(res(r).scope, "row");
  await conductor.dispatch("format.paste", { rows: [b] });
  assert.deepEqual(own(b), SOURCE, "the target's italic and red bar were merged in, not replaced");
});

test("with no arguments the SELECTION decides: a cell is a cell, a range across every column is the row", async () => {
  const { a, nameCol } = sheet();
  st().select(a as never, nameCol as never);
  assert.equal(res(await conductor.dispatch("format.copy", {})).scope, "cell");
  const shown = st().sheet.columns.filter((c) => !c.hidden);
  st().setSelection({ rowId: a as never, columnId: shown.at(-1)!.id, anchorRowId: a as never, anchorColumnId: shown[0]!.id });
  assert.equal(res(await conductor.dispatch("format.copy", {})).scope, "row");
  st().select(a as never, nameCol as never);
  assert.equal(res(await conductor.dispatch("format.copy", { wholeRow: true })).scope, "row", "wholeRow: true takes the row");
});

test("⚠⚠ conditional formatting rules are NEVER touched by a paste", async () => {
  const { a, b, c } = sheet();
  const id = st().addRule();
  st().updateRule(id, { name: "Amber", format: { background: "#ffbf00" } });
  const rulesBefore = st().sheet.formatRules;
  const snapshot = JSON.stringify(rulesBefore);
  await conductor.dispatch("format.copy", { row: a });
  await conductor.dispatch("format.paste", { rows: [b, c] });
  assert.equal(st().sheet.formatRules, rulesBefore, "the rule list was rewritten");
  assert.equal(JSON.stringify(st().sheet.formatRules), snapshot);
});

test("⚠⚠ ONE undo step however many rows were painted — and Undo restores every one", async () => {
  const { a, b, c, d } = sheet();
  await conductor.dispatch("format.copy", { row: a });
  const before = st().past.length;
  const overridesBefore = st().sheet.barOverrides;
  const r = await conductor.dispatch("format.paste", { rows: [b, c, d] });
  assert.equal(res(r).painted, 3);
  assert.equal(st().past.length, before + 1, "the paste took more than one undo step");
  st().undo();
  assert.equal(st().sheet.barOverrides, overridesBefore, "Undo did not restore the overrides");
});

test("a paste that changes nothing costs no undo step", async () => {
  const { a } = sheet();
  await conductor.dispatch("format.copy", { row: a, sticky: true });
  const before = st().past.length;
  const r = await conductor.dispatch("format.paste", { rows: [a] });
  assert.equal(res(r).unchanged, 1);
  assert.equal(st().past.length, before);
});

test("⚠ locked rows are left alone and counted; a paste only onto locked rows refuses and keeps the painter", async () => {
  const { a, b, c } = sheet();
  st().setRowsLocked([b as never], true);
  await conductor.dispatch("format.copy", { row: a });
  const refused = await conductor.dispatch("format.paste", { rows: [b] });
  assert.match(err(refused), /locked/);
  assert.deepEqual(own(b), TARGET, "a locked row was formatted");
  assert.ok(useFormatPainterStore.getState().held, "a refused click spent the single-use painter");
  const mixed = await conductor.dispatch("format.paste", { rows: [b, c] });
  assert.equal(res(mixed).painted, 1);
  assert.equal(res(mixed).locked, 1);
  assert.deepEqual(own(b), TARGET);
  assert.deepEqual(own(c), SOURCE);
});

/* ── the CLICK path (`render/formatPainterClick.ts`), pinned by the 0.6.5 mutation sweep ───────── */

test("paintedSentence: none, one by name, one unnamed, several — and the locked rows left alone", () => {
  assert.equal(paintedSentence({ painted: 0, unchanged: 1, locked: 0 }, ""), "Already formatted like that.");
  assert.equal(paintedSentence({ painted: 1, unchanged: 0, locked: 0 }, "Pour"), "Formatting applied to Pour.");
  assert.equal(paintedSentence({ painted: 1, unchanged: 0, locked: 0 }, ""), "Formatting applied to 1 row.");
  assert.equal(paintedSentence({ painted: 3, unchanged: 0, locked: 1 }, ""), "Formatting applied to 3 rows. 1 locked row was left alone.");
  assert.equal(paintedSentence({ painted: 2, unchanged: 0, locked: 2 }, ""), "Formatting applied to 2 rows. 2 locked rows were left alone.");
});

test("paintRows: armed only once copied; one row is named; the notice offers Undo of the paste; a refusal is said as one", async () => {
  const { a, b, c, nameCol } = sheet();
  assert.equal(painterArmed(), false);
  await conductor.dispatch("format.copy", { row: a, sticky: true });
  assert.equal(painterArmed(), true);
  st().setCell(c as never, nameCol as never, "Pour");
  useNoticeStore.setState({ notice: null });
  await paintRows([]);
  assert.equal(useNoticeStore.getState().notice, null, "nothing to paint, nothing said");
  await paintRows([c]);
  const done = useNoticeStore.getState().notice!;
  assert.equal(done.text, "Formatting applied to Pour.");
  assert.equal(done.undoAfter, st().sheet, "Undo is offered for the paste's own commit");
  st().setRowsLocked([b as never], true);
  await paintRows([b]);
  const refused = useNoticeStore.getState().notice!;
  assert.equal(refused.tone, "refusal");
  assert.match(refused.text, /locked/);
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: the words for ONE locked row and for several. */
test("a paste refused on locked rows says 'That row' for one and 'Those rows' for several", async () => {
  const { a, b, c } = sheet();
  st().setRowsLocked([b as never, c as never], true);
  await conductor.dispatch("format.copy", { row: a, sticky: true });
  assert.equal(err(await conductor.dispatch("format.paste", { rows: [b] })), "That row is locked — unlock it to change its formatting.");
  assert.equal(err(await conductor.dispatch("format.paste", { rows: [b, c] })), "Those rows are locked — unlock them to change their formatting.");
});

test("format.copy from a FORMATTED row carries no note; from a plain one it says pasting will clear", async () => {
  const { a, c } = sheet();
  const formatted = res(await conductor.dispatch("format.copy", { row: a }));
  assert.equal("note" in formatted, false);
  const plain = res(await conductor.dispatch("format.copy", { row: c }));
  assert.match(String(plain.note), /pasting it will clear/);
});

test("⚠ single-use by default: the first paste spends it", async () => {
  const { a, b, c } = sheet();
  await conductor.dispatch("format.copy", { row: a });
  await conductor.dispatch("format.paste", { rows: [b] });
  assert.equal(useFormatPainterStore.getState().held, null, "single-use stayed armed");
  assert.match(err(await conductor.dispatch("format.paste", { rows: [c] })), /copy formatting first/);
  assert.equal(own(c), undefined);
});

test("⚠ sticky keeps applying until stopped — and stop ends it", async () => {
  const { a, b, c, d } = sheet();
  await conductor.dispatch("format.copy", { row: a, sticky: true });
  await conductor.dispatch("format.paste", { rows: [b] });
  await conductor.dispatch("format.paste", { rows: [c] });
  assert.ok(useFormatPainterStore.getState().held, "sticky was spent by a paste");
  assert.deepEqual(own(c), SOURCE);
  const stopped = await conductor.dispatch("format.stop", {});
  assert.equal(res(stopped).stopped, true);
  assert.equal(useFormatPainterStore.getState().held, null);
  assert.match(err(await conductor.dispatch("format.paste", { rows: [d] })), /copy formatting first/);
  assert.equal(res(await conductor.dispatch("format.stop", {})).changed, false, "stopping twice is a no-op, said");
});

test("refusals: nothing selected, an unknown row, an unknown column", async () => {
  const { a } = sheet();
  st().setSelection({ rowId: null, columnId: null });
  assert.match(err(await conductor.dispatch("format.copy", {})), /Select a cell or a row/);
  assert.match(err(await conductor.dispatch("format.copy", { row: "row_nope" })), /No row/);
  assert.match(err(await conductor.dispatch("format.copy", { row: a, column: "col_nope" })), /No column/);
  await conductor.dispatch("format.copy", { row: a });
  assert.match(err(await conductor.dispatch("format.paste", { rows: ["row_nope"] })), /No row/);
});

test("the paste defaults to the SELECTED rows", async () => {
  const { a, c, d, nameCol } = sheet();
  await conductor.dispatch("format.copy", { row: a });
  st().setSelection({ rowId: d as never, columnId: nameCol as never, anchorRowId: c as never, anchorColumnId: nameCol as never });
  const r = await conductor.dispatch("format.paste", {});
  assert.equal(res(r).painted, 2);
  assert.deepEqual(own(c), SOURCE);
  assert.deepEqual(own(d), SOURCE);
});

// ── the doors ──────────────────────────────────────────────────────────────

test("Mod+Alt+C copies (the whole row on the timeline), Mod+Alt+V pastes, never inside a cell editor", () => {
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], { mac: false });
  const grid = { app: true, grid: true, timeline: false, editing: false, desktop: true };
  const timeline = { ...grid, grid: false, timeline: true };
  assert.equal(r.resolve("mod+alt+c", grid)?.command, "format.copy");
  assert.equal(r.resolve("mod+alt+c", grid)?.args, undefined, "the grid copy is the selection's");
  assert.deepEqual(r.resolve("mod+alt+c", timeline)?.args, { wholeRow: true });
  assert.equal(r.resolve("mod+alt+v", grid)?.command, "format.paste");
  assert.equal(r.resolve("mod+alt+v", timeline)?.command, "format.paste");
  assert.equal(r.resolve("mod+alt+c", { ...grid, editing: true }), null);
  assert.equal(r.resolve("mod+alt+v", { ...grid, editing: true }), null);
});

const src = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

test("⚠ Esc stops an armed painter FIRST — before any panel mode or panel closes", () => {
  const app = src("../ui/App.tsx");
  const ladder = app.slice(app.indexOf('if (e.key !== "Escape") return;'));
  const armed = ladder.indexOf("useFormatPainterStore.getState().held");
  const stop = ladder.indexOf('conductor.dispatch("format.stop"', armed);
  const panels = ladder.indexOf("const api = dockApi.current;");
  assert.ok(armed > 0 && stop > armed && panels > stop, "the Esc ladder does not stop the painter before the panel rungs");
});

test("the doors: Edit menu, toolbar brush (double-click is sticky), the grid's row menu, the bar menu", () => {
  const menu = src("../ui/MenuBar.tsx");
  assert.match(menu, /\{ action: "format\.copy", label: "Copy formatting" \}/);
  const items = src("../ui/toolbarItems.ts");
  assert.match(items, /action: "format\.copy",\s*label: "Copy formatting",\s*icon: "copyFormat",\s*doubleClickParams: \{ sticky: true \}/);
  const bar = src("../ui/AppToolbar.tsx");
  assert.match(bar, /clicks === 2 && item\.doubleClickParams \? item\.doubleClickParams/);
  const grid = src("../render/grid/Grid.tsx");
  assert.match(grid, /label: (?:tr\()?"Copy formatting"\)?[\s\S]{0,200}"format\.copy"/);
  assert.match(grid, /if \(e\.button === 0 && painterArmed\(\)\)/, "a grid click no longer applies the armed painter");
  const gantt = src("../render/gantt/Gantt.tsx");
  assert.match(gantt, /if \(e\.button === 0 && hit && painterArmed\(\)\)/, "a bar click no longer applies the armed painter");
});
