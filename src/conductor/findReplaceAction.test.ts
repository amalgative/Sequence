/**
 * Find and replace's CELL half, through `edit.replace` — the door the dialog and an agent share.
 *
 * Each test has a CONTROL: a sibling the same call must leave alone (an unlocked row beside the
 * locked one, a Notes cell beside the Duration it shares text with), so a mutant that skips
 * everything — or writes everything — fails one half. "Nothing changed" alone passes against a
 * replace that does nothing at all.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { createColumn } from "../model/factory";
import { KeyRegistry } from "../keys/registry";
import { chordFromEvent } from "../keys/chord";
import { DEFAULT_BINDINGS } from "../keys/defaults";
import { MENUS } from "../ui/MenuBar";
import { describe } from "../ui/resultSentence";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import type { Sheet } from "../model";
import { selectionBlock, visibleRowOrder } from "./findReplace";

type Result = Record<string, unknown> & {
  error?: string;
  matches: number;
  rows: number;
  replaced: number;
  replacedRows: number;
  lockedRows: number;
  refused: { column: string; count: number; reason: string }[];
  formulas: number;
  unchanged: number;
  matchList: { rowId: string; column: string; before: string; after: string; status: string }[];
};

const run = async (params: Record<string, unknown>): Promise<Result> => {
  const r = await conductor.dispatch("edit.replace", params);
  assert.ok(r.ok, `dispatch failed: ${JSON.stringify(r)}`);
  return r.result as Result;
};

const st = () => useSheetStore.getState();
const NAME = () => st().sheet.columns[0].id;
const colId = (name: string) => st().sheet.columns.find((c) => c.name === name)!.id;
const sysCol = (system: string) => st().sheet.columns.find((c) => c.system === system)!.id;
const rowNamed = (name: string) => st().sheet.rows.find((r) => r.cells[NAME()] === name)!;
const cell = (rowName: string, columnId: string) => rowNamed(rowName).cells[columnId];

/** The worked example, plus whatever extra columns a test asks for — set straight on the sheet. */
function fresh(extra: (s: Sheet) => Sheet = (s) => s): void {
  useSheetStore.getState().setSheet(extra(demoSheet()));
}

/** A column added with a value in the named rows. */
const withColumn = (column: ReturnType<typeof createColumn>, values: Record<string, unknown>) => (s: Sheet): Sheet => {
  const name = s.columns[0].id;
  return {
    ...s,
    columns: [...s.columns, column],
    rows: s.rows.map((r) => (String(r.cells[name]) in values ? { ...r, cells: { ...r.cells, [column.id]: values[String(r.cells[name])] as never } } : r)),
  };
};

test("formwork → shuttering in task names: counted, replaced, and ONE undo puts both back", async () => {
  fresh();
  const dry = await run({ find: "formwork", dryRun: true });
  assert.equal(dry.matches, 2);
  assert.equal(dry.rows, 2);
  assert.equal(dry.wouldReplace, 2);
  assert.equal(cell("Rebar and formwork", NAME()), "Rebar and formwork", "a dry run writes nothing");

  const pastBefore = st().past.length;
  const done = await run({ find: "formwork", replace: "shuttering", columns: ["Task name"] });
  assert.equal(done.replaced, 2);
  assert.equal(done.replacedRows, 2);
  assert.ok(rowNamed("Rebar and shuttering"), "first row replaced");
  assert.ok(rowNamed("Strip shuttering"), "second row replaced");
  assert.ok(rowNamed("Excavate"), "control: a row without the word is untouched");
  assert.equal(st().past.length, pastBefore + 1, "one undo step");

  st().undo();
  assert.ok(rowNamed("Rebar and formwork") && rowNamed("Strip formwork"), "one Undo restores every replaced cell");
});

test("⚠ a replace that writes Duration AND a text column is still ONE undo step", async () => {
  // Duration goes through `setCell` (it closes the duration triangle) and Notes through `setCells`;
  // without `runAsOneStep` that would be three undo entries, and one Undo would restore one cell.
  fresh(withColumn(createColumn("Notes", "text"), { Excavate: "about 2d" }));
  const durations = sysCol("duration");
  const done = await run({ find: "2d", replace: "3d" });
  assert.equal(done.replaced, 3, "Blinding's and Strip formwork's Duration, and Excavate's note");
  assert.equal(cell("Blinding", durations), "3d");
  assert.equal(cell("Excavate", colId("Notes")), "about 3d");

  st().undo();
  assert.equal(cell("Blinding", durations), "2d");
  assert.equal(cell("Strip formwork", durations), "2d");
  assert.equal(cell("Excavate", colId("Notes")), "about 2d");
});

test("a Duration replaced on an assigned row closes the duration triangle, as typing it would", async () => {
  // The triangle is closed by the store's single-cell write; a bulk write would leave Work stale.
  fresh();
  const blinding = rowNamed("Blinding").id;
  st().setCell(blinding, sysCol("durationType"), "fixedUnits");
  st().assign(blinding, AssignmentSchema.parse({ id: newId("assignment"), resourceId: "res_x", units: 200 }));
  assert.equal(cell("Blinding", sysCol("work")), 4, "fixture: two units over two days");
  await run({ find: "2d", replace: "5d", columns: ["Duration"] });
  assert.equal(cell("Blinding", sysCol("duration")), "5d");
  assert.equal(cell("Blinding", sysCol("work")), 10, "work followed the replaced duration");
});

test("typed columns refuse what they cannot read, per column, and the text column beside them takes it", async () => {
  fresh(withColumn(createColumn("Notes", "text"), { Blinding: "2d of blinding" }));
  const durations = sysCol("duration");
  const r = await run({ find: "2d", replace: "two days" });
  assert.equal(r.matches, 3);
  assert.equal(r.replaced, 1, "only the Notes cell");
  assert.deepEqual(r.refused.map((x) => [x.column, x.count]), [["Duration", 2]]);
  assert.match(r.refused[0].reason, /two days/i, "the column's own reason, naming the value");
  assert.equal(cell("Blinding", durations), "2d", "the refused Duration is left as it was");
  assert.equal(cell("Blinding", colId("Notes")), "two days of blinding", "control: the text column took it");
});

test("a number, a date and a restricted dropdown each refuse an unreadable result and take a readable one", async () => {
  const qty = createColumn("Qty", "number");
  const inspect = createColumn("Inspection", "date");
  const zone = createColumn("Zone", "dropdown", { options: { values: ["North", "South"] }, validation: { restrictToListValues: true } });
  fresh((s) => withColumn(zone, { Excavate: "North", Blinding: "North" })(withColumn(inspect, { Excavate: "2026-03-04" })(withColumn(qty, { Excavate: 5 })(s))));

  const n = await run({ find: "5", replace: "five", columns: ["Qty"] });
  assert.deepEqual(n.refused.map((x) => [x.column, x.count]), [["Qty", 1]]);
  assert.equal(cell("Excavate", colId("Qty")), 5);
  const n2 = await run({ find: "5", replace: "7", columns: ["Qty"] });
  assert.equal(n2.replaced, 1);
  assert.equal(cell("Excavate", colId("Qty")), 7, "stored as a NUMBER, coerced as the grid would");

  const d = await run({ find: "03", replace: "xx", columns: ["Inspection"] });
  assert.deepEqual(d.refused.map((x) => [x.column, x.count]), [["Inspection", 1]]);
  assert.equal(cell("Excavate", colId("Inspection")), "2026-03-04");
  await run({ find: "03", replace: "05", columns: ["Inspection"] });
  assert.equal(cell("Excavate", colId("Inspection")), "2026-05-04");

  const z = await run({ find: "North", replace: "East", columns: ["Zone"] });
  assert.deepEqual(z.refused.map((x) => [x.column, x.count]), [["Zone", 2]]);
  const z2 = await run({ find: "North", replace: "south", columns: ["Zone"] });
  assert.equal(z2.replaced, 2);
  assert.equal(cell("Excavate", colId("Zone")), "South", "matched to the list's own spelling");
});

test("a SYSTEM dropdown takes only its own words — auto may become manual, never a typo", async () => {
  fresh();
  const scheduling = sysCol("scheduling");
  st().setCell(rowNamed("Excavate").id, scheduling, "auto");
  st().setCell(rowNamed("Blinding").id, scheduling, "auto");
  const bad = await run({ find: "auto", replace: "automatic", columns: [scheduling] });
  assert.deepEqual(bad.refused.map((x) => x.count), [2], "not one of auto/manual, though the column has no restrict flag");
  assert.equal(cell("Excavate", scheduling), "auto");
  const good = await run({ find: "auto", replace: "Manual", columns: [scheduling] });
  assert.equal(good.replaced, 2);
  assert.equal(cell("Excavate", scheduling), "manual", "matched to the vocabulary's own spelling");
});

test("a column's validation rules refuse a result — required, and unique against the OTHER replacements", async () => {
  const code = createColumn("Code", "text", { validation: { unique: true } });
  const owner = createColumn("Lead", "text", { validation: { required: true } });
  fresh((s) => withColumn(owner, { Excavate: "Sam" })(withColumn(code, { Excavate: "A1", Blinding: "A2" })(s)));

  const u = await run({ find: "A\\d", regex: true, replace: "A", columns: ["Code"] });
  assert.equal(u.replaced, 1, "the first becomes A");
  assert.deepEqual(u.refused.map((x) => [x.column, x.count]), [["Code", 1]], "the second would duplicate the first");
  assert.equal(cell("Excavate", colId("Code")), "A");
  assert.equal(cell("Blinding", colId("Code")), "A2");

  const req = await run({ find: "Sam", replace: "", columns: ["Lead"] });
  assert.deepEqual(req.refused.map((x) => [x.column, x.count]), [["Lead", 1]]);
  assert.equal(cell("Excavate", colId("Lead")), "Sam");
});

test("a replacement that reads as the value already there is counted as unchanged, not as replaced", async () => {
  fresh(withColumn(createColumn("Notes", "text"), { Excavate: "2d" }));
  const pastBefore = st().past.length;
  // "2d" to "2 d" is a different TEXT, but Duration reads it as the same "2d" it holds.
  const r = await run({ find: "2d", replace: "2 d", columns: ["Duration", "Notes"] });
  assert.equal(r.unchanged, 2, "Blinding's and Strip formwork's Duration");
  assert.equal(r.replaced, 1, "control: the Notes cell is different text, so it is replaced");
  assert.equal(cell("Excavate", colId("Notes")), "2 d");
  assert.equal(st().past.length, pastBefore + 1);
});

test("a percent cell's text is a percentage — 50 replaced to 1 is 1%, not 100%", async () => {
  fresh(withColumn(createColumn("Done", "percent"), { Excavate: 0.5 }));
  const r = await run({ find: "50", replace: "1", columns: ["Done"] });
  assert.equal(r.replaced, 1);
  assert.equal(cell("Excavate", colId("Done")), 0.01);
});

test("locked rows are skipped and counted; the unlocked row beside them is replaced", async () => {
  fresh();
  st().setRowsLocked([rowNamed("Strip formwork").id], true);
  const r = await run({ find: "formwork", replace: "shuttering" });
  assert.equal(r.matches, 2, "the locked row's match is still COUNTED");
  assert.equal(r.lockedRows, 1);
  assert.equal(r.replaced, 1);
  assert.ok(rowNamed("Strip formwork"), "the locked row is untouched");
  assert.ok(rowNamed("Rebar and shuttering"), "control: the unlocked row was replaced");
  assert.deepEqual(r.matchList.map((m) => m.status).sort(), ["locked", "replace"]);
});

test("⛔ derived columns and formulas are never replaced — and a plain cell beside them is", async () => {
  const formula = createColumn("Twice", "number", { formula: "=[Budget]@row * 2" });
  const notes = createColumn("Notes", "text");
  fresh((s) => {
    const start = s.columns.find((c) => c.system === "start")!.id;
    const name = s.columns[0].id;
    return {
      ...s,
      columns: [...s.columns, formula, notes],
      rows: s.rows.map((r) =>
        r.cells[name] === "Excavate"
          ? // A stray value in an engine-owned cell, a value under a column formula, a cell's own formula.
            { ...r, cells: { ...r.cells, [start]: "zebra", [formula.id]: "zebra", [notes.id]: '="zebra"' } }
          : r.cells[name] === "Blinding"
            ? { ...r, cells: { ...r.cells, [notes.id]: "zebra crossing" } }
            : r,
      ),
    };
  });
  const r = await run({ find: "zebra", replace: "horse" });
  assert.equal(cell("Excavate", sysCol("start")), "zebra", "the engine's column is not searched");
  assert.equal(cell("Excavate", colId("Twice")), "zebra", "a formula column is not searched");
  assert.equal(cell("Excavate", colId("Notes")), '="zebra"', "a cell's own formula is left alone");
  assert.equal(r.formulas, 1, "…and counted");
  assert.equal(cell("Blinding", colId("Notes")), "horse crossing", "control: the plain cell was replaced");
  assert.equal(r.matches, 1);
});

test("a summary's Duration is derived from its span, so it is not searched; a milestone's is", async () => {
  fresh();
  const r = await run({ find: "^0$", regex: true, columns: ["Duration"], dryRun: true });
  assert.deepEqual(r.matchList.map((m) => m.before), ["0"]);
  assert.equal(r.matchList.length, 1, "Substructure complete only — the Substructure summary is skipped");
  assert.equal(st().sheet.rows.find((x) => x.id === r.matchList[0].rowId)!.cells[NAME()], "Substructure complete");
});

test("Selection only replaces inside the selected block and nowhere else", async () => {
  fresh();
  const strip = rowNamed("Strip formwork").id;
  st().select(strip, NAME());
  const r = await run({ find: "formwork", replace: "shuttering", scope: "selection" });
  assert.equal(r.matches, 1);
  assert.ok(rowNamed("Strip shuttering"), "the selected cell was replaced");
  assert.ok(rowNamed("Rebar and formwork"), "control: the row outside the selection was not");
});

test("Selection only covers the whole rectangle between the anchor and the active cell", async () => {
  fresh();
  st().select(rowNamed("Rebar and formwork").id, NAME());
  st().extendSelection(rowNamed("Strip formwork").id, NAME());
  const r = await run({ find: "formwork", scope: "selection", dryRun: true });
  assert.equal(r.matches, 2, "both ends of the block");
  st().select(rowNamed("Excavate").id, NAME());
  st().extendSelection(rowNamed("Pour slab").id, NAME());
  const r2 = await run({ find: "formwork", scope: "selection", dryRun: true });
  assert.equal(r2.matches, 1, "Rebar and formwork is inside Excavate…Pour slab; Strip formwork is not");
});

test("Selection only is the selected COLUMNS too — the same text elsewhere on the selected row is left alone", async () => {
  fresh(withColumn(createColumn("Notes", "text"), { Blinding: "2d" }));
  st().select(rowNamed("Blinding").id, sysCol("duration"));
  const r = await run({ find: "2d", replace: "4d", scope: "selection" });
  assert.equal(r.matches, 1, "only the selected Duration cell");
  assert.equal(cell("Blinding", sysCol("duration")), "4d");
  assert.equal(cell("Blinding", colId("Notes")), "2d", "control: Notes, on the same row, is outside the selection");
});

test("Chosen columns look only there — the same text in another column is left alone", async () => {
  fresh(withColumn(createColumn("Notes", "text"), { Blinding: "2d" }));
  const r = await run({ find: "2d", replace: "4d", columns: ["Notes"] });
  assert.equal(r.replaced, 1);
  assert.equal(cell("Blinding", colId("Notes")), "4d");
  assert.equal(cell("Blinding", sysCol("duration")), "2d", "control: Duration was not in scope");
  const bad = await run({ find: "2d", replace: "4d", columns: ["Nope"] });
  assert.match(bad.error ?? "", /No column "Nope"/);
  const none = await run({ find: "2d", replace: "4d", scope: "columns" });
  assert.match(none.error ?? "", /Name the columns/);
});

test("the options reach the cells: Match case and Whole word through the action", async () => {
  fresh();
  assert.equal((await run({ find: "Formwork", dryRun: true })).matches, 2);
  assert.equal((await run({ find: "Formwork", matchCase: true, dryRun: true })).matches, 0);
  assert.equal((await run({ find: "form", dryRun: true, columns: ["Task name"] })).matches, 2);
  assert.equal((await run({ find: "form", wholeWord: true, dryRun: true, columns: ["Task name"] })).matches, 0);
  const bad = await run({ find: "(", regex: true, dryRun: true });
  assert.match(bad.error ?? "", /not valid/);
});

test("replacing needs a replacement — an empty one is allowed, a missing one is refused", async () => {
  fresh();
  const r = await run({ find: "formwork" });
  assert.match(r.error ?? "", /Say what to replace it with/);
  assert.ok(rowNamed("Strip formwork"));
  await run({ find: " formwork", replace: "" });
  assert.ok(rowNamed("Strip"), "an empty replacement deletes the text");
});

test("the palette's result panel says it in a sentence — the replace, and the dry run as a would", async () => {
  fresh();
  st().setRowsLocked([rowNamed("Strip formwork").id], true);
  const dry = await run({ find: "formwork", replace: "x", dryRun: true });
  assert.deepEqual(describe("edit.replace", dry), {
    kind: "message",
    text: "2 matches in 2 rows. Would replace 1 in 1 row; 1 locked row skipped.",
  });
  const done = await run({ find: "formwork", replace: "x" });
  assert.deepEqual(describe("edit.replace", done), {
    kind: "message",
    text: "Replaced 1 in 1 row; 1 locked row skipped. Undo puts every one back.",
  });
  assert.deepEqual(describe("edit.findReplace", { opened: "findReplace" }), { kind: "quiet" });
});

test("Ctrl+H on Windows and Linux, Cmd+Option+F on a Mac — each registry carries only its own", () => {
  const pc = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], { mac: false });
  const mac = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], { mac: true });
  assert.deepEqual(pc.chordsFor("edit.findReplace"), ["mod+h"]);
  assert.deepEqual(mac.chordsFor("edit.findReplace"), ["mod+alt+f"], "Cmd+H hides the app on a Mac");
  assert.equal(pc.resolve("mod+h", { app: true })?.command, "edit.findReplace");
  assert.equal(mac.resolve("mod+h", { app: true }), null, "nothing on Cmd+H on a Mac");
  assert.equal(pc.resolve("mod+alt+f", { app: true }), null);
});

test("Cmd+Option+F reaches the binding though Option makes the key report \"ƒ\"", () => {
  const MAC = { mac: true };
  // What a Mac browser reports for Cmd+Option+F: the CHARACTER Option made, and the physical key.
  assert.equal(chordFromEvent({ key: "ƒ", code: "KeyF", metaKey: true, altKey: true }, MAC), "mod+alt+f");
  // A layout whose Option leaves the letter alone keeps the letter it reports (not the US position).
  assert.equal(chordFromEvent({ key: "f", code: "KeyU", metaKey: true, altKey: true }, MAC), "mod+alt+f");
  // Off a Mac, Alt does not change the character, and nothing is re-read.
  assert.equal(chordFromEvent({ key: "ƒ", code: "KeyF", ctrlKey: true, altKey: true }, { mac: false }), "mod+alt+ƒ");
  // Without Option, a Mac reads the character as before.
  assert.equal(chordFromEvent({ key: "h", code: "KeyJ", metaKey: true }, MAC), "mod+h");
});

// ── Mutation sweep 2026-10-06 ───────────────────────────────────────────────────────────────────

test("a block anchored on the FIRST row the grid lists still covers the whole rectangle", async () => {
  fresh();
  const order = visibleRowOrder();
  const [first, second, third] = order;
  st().select(first as never, NAME());
  st().extendSelection(third as never, NAME());
  assert.deepEqual(selectionBlock()!.rowIds, [first, second, third], "anchor at index 0 → three rows, not the active one alone");
  const between = String(st().sheet.rows.find((r) => r.id === second)!.cells[NAME()]);
  const r = await run({ find: between, scope: "selection", dryRun: true });
  assert.equal(r.matches, 1, `the middle row (${between}) is inside the block`);
  // …and the other way round: anchored on the third, extended UP to the first.
  st().select(third as never, NAME());
  st().extendSelection(first as never, NAME());
  assert.deepEqual(selectionBlock()!.rowIds, [first, second, third], "active at index 0 → the same three rows");
});

test("a WORK replaced on an assigned row closes the triangle too — the duration follows, as typing it would", async () => {
  fresh();
  const blinding = rowNamed("Blinding").id;
  // Fixed work: the work typed stands, and the duration is what gives.
  st().setCell(blinding, sysCol("durationType"), "fixedWork");
  st().assign(blinding, AssignmentSchema.parse({ id: newId("assignment"), resourceId: "res_x", units: 200 }));
  assert.equal(cell("Blinding", sysCol("work")), 4, "fixture: two units over two days");
  // What typing 8 into Work does, on a copy of the same state — the replace must land the same.
  const typed = (() => {
    const before = st().sheet;
    st().setCell(blinding, sysCol("work"), 8);
    const d = cell("Blinding", sysCol("duration"));
    st().setSheet(before);
    return d;
  })();
  assert.notEqual(typed, "2d", "control: typing the work really moves the duration");
  const r = await run({ find: "^4$", regex: true, replace: "8", columns: ["Work"] });
  assert.equal(r.replaced, 1);
  assert.equal(cell("Blinding", sysCol("work")), 8);
  assert.equal(cell("Blinding", sysCol("duration")), typed, "the duration followed the replaced work");
});

test("the result echoes the replacement only when one was given", async () => {
  fresh();
  const withIt = await run({ find: "formwork", replace: "shuttering", dryRun: true });
  assert.equal(withIt.replace, "shuttering");
  const without = await run({ find: "formwork", dryRun: true });
  assert.equal("replace" in without, false, "a find with no replacement says none");
});

test("the match list numbers rows as the grid does, from 1, and says how many more there are", async () => {
  fresh();
  const all = await run({ find: "formwork", dryRun: true });
  const want = (rowId: string) => st().sheet.rows.findIndex((r) => r.id === rowId) + 1;
  for (const m of all.matchList as unknown as { rowId: string; row: number }[]) assert.equal(m.row, want(m.rowId));
  assert.equal((all.matchList as unknown as { row: number }[])[0]!.row, 4, "Rebar and formwork is the fourth row");
  assert.equal(all.more, 0, "every match listed: none more");
  const one = await run({ find: "formwork", dryRun: true, limit: 1 });
  assert.equal(one.matchList.length, 1);
  assert.equal(one.more, 1);
});

test("a USER dropdown without the restrict flag takes any word — only a SYSTEM one is held to its vocabulary", async () => {
  const zone = createColumn("Zone", "dropdown", { options: { values: ["North", "South"] } });
  fresh(withColumn(zone, { Excavate: "North" }));
  const r = await run({ find: "North", replace: "East", columns: ["Zone"] });
  assert.deepEqual(r.refused, [], "nothing refused: the column does not restrict to its list");
  assert.equal(r.replaced, 1);
  assert.equal(cell("Excavate", colId("Zone")), "East");
});

test("a formula is counted as 'left alone' only when the find text is IN it", async () => {
  const notes = createColumn("Notes", "text");
  fresh((s) => {
    const name = s.columns[0].id;
    return {
      ...s,
      columns: [...s.columns, notes],
      rows: s.rows.map((r) =>
        r.cells[name] === "Excavate"
          ? { ...r, cells: { ...r.cells, [notes.id]: '="zebra"' } }
          : r.cells[name] === "Blinding"
            ? { ...r, cells: { ...r.cells, [notes.id]: '="horse"' } }
            : r,
      ),
    };
  });
  const r = await run({ find: "zebra", dryRun: true });
  assert.equal(r.formulas, 1, "Blinding's formula has no zebra in it, so it is not one that was left alone");
});

test("Edit ▸ Find and replace… opens the dialog, and opening it needs no argument", async () => {
  const edit = MENUS.find((m) => m.label === "Edit")!;
  const item = edit.items.find((i) => i.label === "Find and replace…");
  assert.equal(item?.action, "edit.findReplace");
  const { useFindReplaceStore } = await import("../state/findReplaceStore");
  useFindReplaceStore.getState().hide();
  const r = await conductor.dispatch("edit.findReplace", { find: "formwork" });
  assert.ok(r.ok);
  assert.equal(useFindReplaceStore.getState().open, true);
  assert.equal(useFindReplaceStore.getState().prefill.find, "formwork");
  useFindReplaceStore.getState().hide();
});
