/**
 * `rows.link` / `rows.unlink` — *Link selected tasks* and *Unlink selected tasks* (2026-10-07),
 * through the conductor and the real store. The rules are `model/linkChain.ts`'s; here, that each
 * one is what the action DOES: the order chained is the order SHOWN (not the order clicked, not the
 * sheet's when a sort says otherwise), pairs already linked are skipped and said, a loop refuses the
 * lot, summaries are left out, Unlink touches only links between the selected rows, and either is one
 * undo step with one notice.
 */

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useNoticeStore } from "../state/noticeStore";
import { setDisplayOrderReader } from "../store/displayOrder";
import { toggleRow, menuKeepsSelection } from "../store/rowSelection";
import { appendRow, createScheduleSheet } from "../model/factory";
import { findSystemColumn, type Row, type Sheet } from "../model";
import { describe } from "../ui/resultSentence";
import { greyedWhy } from "../ui/actionAvailability";
import { linkWhysFor } from "../ui/useAvailability";
import { planLinkChain, rowLabel } from "../model/linkChain";
import { barMenuEntries } from "../render/gantt/barMenu";
import { MENUS, type Item } from "../ui/MenuBar";
import { DEFAULT_BINDINGS, UNWIRED } from "../keys/defaults";

afterEach(() => setDisplayOrderReader(null));

/**
 * A phase holding four UNLINKED tasks A–D, then two loose tasks X and Y outside it. `links` adds
 * `[successor, predecessor, type]` triples before the sheet is opened.
 */
function open(links: [string, string, string?][] = [], locked: string[] = []) {
  const base = createScheduleSheet("Link selected");
  const name = base.columns[0].id;
  const dur = findSystemColumn(base.columns, "duration")!.id;
  const pred = findSystemColumn(base.columns, "predecessors")!.id;
  const rows: Row[] = [];
  const add = (n: string, d: string, parent: string | null = null) => {
    const r = appendRow(rows, { [name]: n, [dur]: d }, parent);
    rows.push(r);
    return r;
  };
  const phase = add("Phase", "0");
  for (const n of ["A", "B", "C", "D"]) add(n, "2d", phase.id);
  add("X", "3d");
  add("Y", "1d");
  const byName = (n: string) => rows.find((r) => r.cells[name] === n)!;
  for (const [to, from, type] of links) {
    const r = byName(to);
    r.cells[pred] = [...((r.cells[pred] as string[] | undefined) ?? []), `${byName(from).id}:${type ?? "FS"}:0`];
  }
  const sheet: Sheet = { ...base, rows, lockedRows: locked.map((n) => byName(n).id) } as Sheet;
  useSheetStore.getState().replaceSheet(sheet);
  useSheetStore.setState({ past: [], future: [] });
  useNoticeStore.setState({ notice: null });
  const id = (n: string) => useSheetStore.getState().sheet.rows.find((r) => r.cells[name] === n)!.id as string;
  const order = () => useSheetStore.getState().sheet.rows.map((r) => r.id as string);
  return { id, order, pred };
}

/** Each named row's predecessors cell, read back as names and types — `A FS`. */
function predsOf(n: string): string[] {
  const s = useSheetStore.getState().sheet;
  const name = s.columns[0].id;
  const col = findSystemColumn(s.columns, "predecessors")!.id;
  const nameOf = (id: string) => String(s.rows.find((r) => r.id === id)?.cells[name]);
  const row = s.rows.find((r) => r.cells[name] === n)!;
  return ((row.cells[col] as string[] | undefined) ?? []).map((v) => {
    const [from, type] = v.split(":");
    return `${nameOf(from!)} ${type}`;
  });
}

/** Ctrl-click these rows, in THIS order, starting from a plain click on the first. */
function ctrlPick(names: string[], ctx: ReturnType<typeof open>) {
  const s = useSheetStore.getState();
  const col = s.sheet.columns[0].id;
  s.select(ctx.id(names[0]!) as never, col as never);
  for (const n of names.slice(1)) {
    const live = useSheetStore.getState();
    live.setSelection(toggleRow(live.selection, ctx.id(n), col, ctx.order()));
  }
}

const result = (r: unknown) => (r as { ok: boolean; result: Record<string, unknown> }).result;
const startOf = (rowId: string) => useSheetStore.getState().derived!.tasks.get(rowId)!.start;
const finishOf = (rowId: string) => useSheetStore.getState().derived!.tasks.get(rowId)!.finish;

test("⛔ Link selected chains in DISPLAY order, not the order the tasks were Ctrl-clicked — and the dates move", async () => {
  const ctx = open();
  ctrlPick(["C", "A", "D", "B"], ctx);
  const startD = startOf(ctx.id("D"));
  const r = result(await conductor.dispatch("rows.link", {}));
  assert.equal(r.linked, 3);
  assert.deepEqual(predsOf("A"), []);
  assert.deepEqual(predsOf("B"), ["A FS"]);
  assert.deepEqual(predsOf("C"), ["B FS"]);
  assert.deepEqual(predsOf("D"), ["C FS"]);
  // The engine sees the chain: each task starts after the one before finishes.
  assert.ok(startOf(ctx.id("B")) > finishOf(ctx.id("A")), "B starts after A finishes");
  assert.ok(startOf(ctx.id("D")) > startD, "D moved later — it now waits for C");
});

test("⛔ with the view SORTED, the chain follows what is shown, not the sheet's own order", async () => {
  const ctx = open();
  ctrlPick(["A", "B", "C"], ctx);
  // The view shows C, B, A top to bottom (a sort the sheet's order knows nothing about).
  setDisplayOrderReader(() => ["Phase", "C", "B", "A", "D", "X", "Y"].map((n) => ctx.id(n)));
  const r = result(await conductor.dispatch("rows.link", {}));
  assert.equal(r.linked, 2);
  assert.deepEqual(predsOf("B"), ["C FS"]);
  assert.deepEqual(predsOf("A"), ["B FS"]);
  assert.deepEqual(predsOf("C"), []);
});

test("⛔ one undo step and ONE notice, with Undo, in the words the person reads", async () => {
  const ctx = open();
  ctrlPick(["A", "B", "C", "D"], ctx);
  const r = result(await conductor.dispatch("rows.link", {}));
  assert.equal(useSheetStore.getState().past.length, 1, "three links, one undo step");
  const n = useNoticeStore.getState().notice!;
  assert.equal(n.text, "Linked 4 tasks in a chain (3 links).");
  assert.equal(n.undoAfter, useSheetStore.getState().sheet, "Undo is offered for exactly this change");
  assert.equal(r.said, n.text);
  assert.deepEqual(describe("rows.link", r), { kind: "quiet" }, "the menu does not say it a second time");
  useSheetStore.getState().undo();
  for (const t of ["B", "C", "D"]) assert.deepEqual(predsOf(t), [], `${t}'s link is gone after one undo`);
});

test("⛔ a pair already linked — by any type — is skipped and said, never duplicated", async () => {
  const ctx = open([["B", "A", "SS"]]);
  ctrlPick(["A", "B", "C"], ctx);
  const r = result(await conductor.dispatch("rows.link", {}));
  assert.equal(r.linked, 1);
  assert.deepEqual(predsOf("B"), ["A SS"], "the SS link stands, alone");
  assert.deepEqual(predsOf("C"), ["B FS"]);
  assert.equal(useNoticeStore.getState().notice!.text, "Linked 3 tasks in a chain (1 link); 1 pair was already linked.");
});

test("⛔ every pair already linked: nothing to do, refused in words, nothing on the undo stack", async () => {
  const ctx = open([["B", "A"], ["C", "B"]]);
  ctrlPick(["A", "B", "C"], ctx);
  const r = result(await conductor.dispatch("rows.link", {}));
  assert.deepEqual(r, { error: "Nothing was linked: every pair of the selected tasks is already linked." });
  assert.equal(useSheetStore.getState().past.length, 0);
});

test("⛔ a link that would close a LOOP refuses the whole chain and names the pair", async () => {
  // C already leads to A (A depends on C). Chaining A → B → C would close C → A → B → C.
  const ctx = open([["A", "C"]]);
  ctrlPick(["A", "B", "C"], ctx);
  const r = result(await conductor.dispatch("rows.link", {}));
  assert.deepEqual(r, { error: "Nothing was linked: B → C would make a loop, because C already leads to B." });
  assert.deepEqual(predsOf("B"), [], "not even the harmless first link was written");
  assert.equal(useSheetStore.getState().past.length, 0);
});

/**
 * ⚠ Pinned by the 0.6.5 mutation sweep. `hasLoop` is the one-pass filter; a sheet whose EVERY row has a
 * predecessor once the chain is added (no row it can start a walk from that has none) is where a
 * walk that skips a row's predecessors finds nothing — and the loop would be written.
 */
test("⛔ a loop is refused on a sheet where every row has a predecessor once the chain is added", () => {
  const base = createScheduleSheet("Three");
  const name = base.columns[0].id;
  const pred = findSystemColumn(base.columns, "predecessors")!.id;
  const rows: Row[] = [];
  for (const n of ["A", "B", "C"]) rows.push(appendRow(rows, { [name]: n }));
  const [a, b, c] = rows.map((r) => r.id as string);
  rows[0] = { ...rows[0]!, cells: { ...rows[0]!.cells, [pred]: [`${c}:FS:0`] } }; // A already depends on C
  const sheet = { ...base, rows } as Sheet;
  assert.deepEqual(planLinkChain(sheet, [a!, b!, c!]), { error: "Nothing was linked: B → C would make a loop, because C already leads to B." });
});

test("rowLabel: a row with no name is its row NUMBER, counted from 1", () => {
  const base = createScheduleSheet("Labels");
  const name = base.columns[0].id;
  const rows: Row[] = [];
  for (const n of ["Named", "", "Third"]) rows.push(appendRow(rows, { [name]: n }));
  const label = rowLabel({ ...base, rows } as Sheet);
  assert.equal(label(rows[1]!.id as string), "row 2");
  assert.equal(label(rows[2]!.id as string), "Third");
});

test("a loop the sheet ALREADY had, elsewhere, does not block a chain that adds none", async () => {
  // X and Y depend on each other — a loop that is not this chain's doing.
  const ctx = open([["X", "Y"], ["Y", "X"]]);
  ctrlPick(["A", "B"], ctx);
  const r = result(await conductor.dispatch("rows.link", {}));
  assert.equal(r.linked, 1);
  assert.deepEqual(predsOf("B"), ["A FS"]);
});

test("⛔ a summary in the selection is left out of the chain, and the notice says why", async () => {
  const ctx = open();
  // A range from the phase down to B: Phase, A, B.
  const s = useSheetStore.getState();
  s.select(ctx.id("Phase") as never, s.sheet.columns[0].id as never);
  s.extendSelection(ctx.id("B") as never, s.sheet.columns[0].id as never);
  const r = result(await conductor.dispatch("rows.link", {}));
  assert.deepEqual(r.tasks, [ctx.id("A"), ctx.id("B")]);
  assert.deepEqual(r.summariesLeftOut, [ctx.id("Phase")]);
  assert.deepEqual(predsOf("A"), [], "the phase was not made A's predecessor");
  assert.deepEqual(predsOf("Phase"), []);
  assert.deepEqual(predsOf("B"), ["A FS"]);
  assert.equal(useNoticeStore.getState().notice!.text, "Linked 2 tasks in a chain (1 link). Phase is a summary and was left out — a summary's dates come from its tasks.");
});

test("⛔ fewer than two TASKS is refused with the reason — a summary does not count as one", async () => {
  const ctx = open();
  ctrlPick(["A"], ctx);
  assert.deepEqual(result(await conductor.dispatch("rows.link", {})), { error: "Select two or more tasks to link." });
  ctrlPick(["Phase", "A"], ctx);
  assert.deepEqual(result(await conductor.dispatch("rows.link", {})), {
    error: "Select two or more tasks to link. A summary takes no links — its dates come from its tasks.",
  });
  assert.equal(useSheetStore.getState().past.length, 0);
});

test("a locked successor is skipped and named; the rest of the chain is written", async () => {
  const ctx = open([], ["C"]);
  ctrlPick(["A", "B", "C", "D"], ctx);
  const r = result(await conductor.dispatch("rows.link", {}));
  assert.equal(r.linked, 2);
  assert.deepEqual(predsOf("C"), []);
  assert.deepEqual(predsOf("D"), ["C FS"]);
  assert.equal(useNoticeStore.getState().notice!.text, "Linked 4 tasks in a chain (2 links). Skipped C — it is locked.");
});

test("`type` and `lagDays` apply to every link; `rows` chains in the order given", async () => {
  const ctx = open();
  const r = result(await conductor.dispatch("rows.link", { rows: [ctx.id("D"), ctx.id("A")], type: "SS", lagDays: 2 }));
  assert.equal(r.linked, 1);
  const s = useSheetStore.getState();
  const cell = s.sheet.rows.find((x) => x.id === ctx.id("A"))!.cells[ctx.pred];
  assert.deepEqual(cell, [`${ctx.id("D")}:SS:2`]);
});

test("⛔ Unlink selected removes links BETWEEN the selected tasks only — either way, adjacent or not", async () => {
  // A→B, B→C, A→C between the selection; X→B in from outside, B→Y out to outside.
  const ctx = open([["B", "A"], ["C", "B"], ["C", "A", "SS"], ["B", "X"], ["Y", "B"]]);
  ctrlPick(["A", "B", "C"], ctx);
  const r = result(await conductor.dispatch("rows.unlink", {}));
  assert.equal(r.unlinked, 3);
  assert.deepEqual(predsOf("B"), ["X FS"], "the link in from X, outside the selection, is kept");
  assert.deepEqual(predsOf("C"), []);
  assert.deepEqual(predsOf("Y"), ["B FS"], "the link out to Y, outside the selection, is kept");
  assert.equal(useSheetStore.getState().past.length, 1, "one undo step");
  assert.equal(
    useNoticeStore.getState().notice!.text,
    "Removed 3 links between the 3 selected tasks. Links to other tasks are left alone.",
  );
  assert.deepEqual(describe("rows.unlink", r), { kind: "quiet" });
  useSheetStore.getState().undo();
  assert.deepEqual(predsOf("C"), ["B FS", "A SS"], "undo puts both back");
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: the locked rows' words, for one and for several. */
test("Unlink selected keeps the links into LOCKED rows and says so — 'it is' for one, 'they are' for several", async () => {
  // A→B, A→C, A→D; B and C locked.
  const ctx = open([["B", "A"], ["C", "A"], ["D", "A"]], ["B", "C"]);
  ctrlPick(["A", "B", "D"], ctx);
  const some = result(await conductor.dispatch("rows.unlink", {}));
  assert.equal(some.unlinked, 1);
  assert.equal(useNoticeStore.getState().notice!.text, "Removed 1 link between the 3 selected tasks. Links to other tasks are left alone. Kept the links into B — it is locked.");
  ctrlPick(["A", "B", "C"], ctx);
  assert.deepEqual(result(await conductor.dispatch("rows.unlink", {})), { error: "Nothing was unlinked: B, C are locked." });
  ctrlPick(["A", "B"], ctx);
  assert.deepEqual(result(await conductor.dispatch("rows.unlink", {})), { error: "Nothing was unlinked: B is locked." });
});

test("⛔ Unlink selected acts on the rows SHOWN — a row the view hides inside the range is not selected", async () => {
  const ctx = open([["B", "A"], ["C", "B"], ["C", "A"]]);
  const s = useSheetStore.getState();
  s.select(ctx.id("A") as never, s.sheet.columns[0].id as never);
  s.extendSelection(ctx.id("C") as never, s.sheet.columns[0].id as never);
  // A filter hides B: the view shows Phase, A, C, D, X, Y.
  setDisplayOrderReader(() => ["Phase", "A", "C", "D", "X", "Y"].map((n) => ctx.id(n)));
  const r = result(await conductor.dispatch("rows.unlink", {}));
  assert.equal(r.unlinked, 1);
  assert.deepEqual(predsOf("C"), ["B FS"], "only A → C went; B is not selected while hidden");
  assert.deepEqual(predsOf("B"), ["A FS"]);
});

test("⛔ Unlink selected refuses when the selected tasks are not linked to each other", async () => {
  const ctx = open([["B", "X"]]);
  ctrlPick(["A", "B"], ctx);
  assert.deepEqual(result(await conductor.dispatch("rows.unlink", {})), {
    error: "The selected tasks are not linked to each other. Links to other tasks are left alone.",
  });
  ctrlPick(["B"], ctx);
  assert.deepEqual(result(await conductor.dispatch("rows.unlink", {})), {
    error: "Select two or more tasks to remove the links between them.",
  });
  assert.deepEqual(predsOf("B"), ["X FS"]);
  assert.equal(useSheetStore.getState().past.length, 0);
});

test("⛔ the menus grey both items by the action's own rule, with its sentence", () => {
  const ctx = open([["B", "A"]]);
  const idle = { view: { search: "", sort: [], groupBy: [], collapsed: new Set<string>() }, rows: [], baselines: 0 };
  const why = () => {
    const s = useSheetStore.getState();
    return linkWhysFor(s.sheet, s.selection, s.view);
  };
  ctrlPick(["A"], ctx);
  let w = why();
  assert.equal(greyedWhy("rows.link", undefined, { state: { canUndo: false, canRedo: false, linkWhy: w.link, unlinkWhy: w.unlink }, idle }), "Select two or more tasks to link.");
  assert.equal(greyedWhy("rows.unlink", undefined, { state: { canUndo: false, canRedo: false, linkWhy: w.link, unlinkWhy: w.unlink }, idle }), "Select two or more tasks to remove the links between them.");
  ctrlPick(["A", "B"], ctx);
  w = why();
  assert.equal(greyedWhy("rows.link", undefined, { state: { canUndo: false, canRedo: false, linkWhy: w.link, unlinkWhy: w.unlink }, idle }), null);
  assert.equal(greyedWhy("rows.unlink", undefined, { state: { canUndo: false, canRedo: false, linkWhy: w.link, unlinkWhy: w.unlink }, idle }), null);
  ctrlPick(["C", "D"], ctx);
  w = why();
  assert.equal(w.unlink, "The selected tasks are not linked to each other. Links to other tasks are left alone.");
  assert.equal(w.link, null);
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: the memo's key is all THREE — sheet, selection and view. */
test("linkWhysFor remembers one answer for the same sheet, selection and view — and asks again when any of them is new", () => {
  const ctx = open([["B", "A"]]);
  ctrlPick(["A", "B"], ctx);
  const s = useSheetStore.getState();
  const first = linkWhysFor(s.sheet, s.selection, s.view);
  assert.equal(linkWhysFor(s.sheet, s.selection, s.view), first, "the same three: the remembered answer");
  assert.notEqual(linkWhysFor({ ...s.sheet }, s.selection, s.view), first, "a new sheet was answered from the old one");
  const again = linkWhysFor(s.sheet, s.selection, s.view);
  assert.notEqual(linkWhysFor(s.sheet, s.selection, { ...s.view }), again, "a new view was answered from the old one");
});

test("the Schedule menu offers both, and their chords are bound (out of the not-built list)", () => {
  const schedule = MENUS.find((m) => m.label === "Schedule")!;
  const flat = (items: Item[]): Item[] => items.flatMap((i) => (i.items ? flat(i.items) : [i]));
  const actions = flat(schedule.items).map((i) => i.action);
  assert.ok(actions.includes("rows.link"));
  assert.ok(actions.includes("rows.unlink"));
  const bound = (cmd: string) => DEFAULT_BINDINGS.filter((b) => b.command === cmd).map((b) => b.key);
  assert.deepEqual(bound("rows.link"), ["Mod+L"]);
  assert.deepEqual(bound("rows.unlink"), ["Mod+Shift+U"]);
  assert.ok(!UNWIRED.some((u) => u.key === "Mod+L" || u.key === "Mod+Shift+U"));
});

test("⛔ the bar menu offers the selection's verbs only with several selected and this bar among them", () => {
  const ctx = open([["B", "A"]]);
  const s = useSheetStore.getState();
  const entries = (rowId: string, selected: string[]) =>
    barMenuEntries({ sheet: s.sheet, result: s.derived, rowId, identity: "", nameOf: () => "", selected }).filter((e) =>
      e.id === "linkSelected" || e.id === "unlinkSelected",
    );
  const three = [ctx.id("A"), ctx.id("B"), ctx.id("C")];
  const got = entries(ctx.id("B"), three);
  assert.deepEqual(
    got.map((e) => [e.id, e.label, e.action, e.params, e.disabled ?? false]),
    [
      ["linkSelected", "Link 3 selected tasks", "rows.link", { rows: three }, false],
      ["unlinkSelected", "Unlink selected tasks", "rows.unlink", { rows: three }, false],
    ],
  );
  assert.deepEqual(entries(ctx.id("B"), [ctx.id("B")]), [], "one bar selected: not offered");
  assert.deepEqual(entries(ctx.id("D"), three), [], "right-clicked outside the selection: not offered");
  const unlinked = entries(ctx.id("C"), [ctx.id("C"), ctx.id("D")]);
  assert.equal(unlinked[1]!.disabled, true);
  assert.equal(unlinked[1]!.title, "The selected tasks are not linked to each other. Links to other tasks are left alone.");
});

test("a right-click inside a multi-selection keeps it; on the lone selected row or outside, it does not", () => {
  const ctx = open();
  ctrlPick(["A", "C"], ctx);
  const sel = useSheetStore.getState().selection;
  assert.equal(menuKeepsSelection(sel, ctx.id("C"), ctx.order()), true);
  assert.equal(menuKeepsSelection(sel, ctx.id("B"), ctx.order()), false, "B is between them but not picked");
  ctrlPick(["A"], ctx);
  assert.equal(menuKeepsSelection(useSheetStore.getState().selection, ctx.id("A"), ctx.order()), false);
});
