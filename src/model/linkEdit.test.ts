/**
 * `model/linkEdit.ts` — the one rule for adding and removing a dependency, shared by the Gantt's
 * link drag, its bar menu (*Link to…*, *Unlink*) and the `row.link` / `row.unlink` actions.
 *
 * ⚠ Every refusal is asserted by its SENTENCE against a control that is not refused, so a check
 * deleted from `linkRefusal` turns the refused case into a write and fails here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "./factory";
import { findSystemColumn, type Sheet } from ".";
import { addLinkWrite, linkRefusal, linksOf, removeLinkWrite, SUMMARY_LINK_REFUSAL } from "./linkEdit";

function demo() {
  const sheet = demoSheet() as Sheet;
  const name = sheet.columns[0].id;
  const id = (n: string) => sheet.rows.find((r) => r.cells[name] === n)!.id as string;
  const pred = findSystemColumn(sheet.columns, "predecessors")!.id;
  return { sheet, id, pred };
}

test("control: a fresh forward link between two tasks is allowed", () => {
  const { sheet, id } = demo();
  assert.equal(linkRefusal(sheet, id("Excavate"), id("Cure")), null);
});

test("a row on itself, a summary either end, a duplicate and a loop are each refused, in words", () => {
  const { sheet, id } = demo();
  assert.equal(linkRefusal(sheet, id("Cure"), id("Cure")), "A row cannot depend on itself");
  assert.equal(linkRefusal(sheet, id("Substructure"), id("Cure")), SUMMARY_LINK_REFUSAL);
  assert.equal(linkRefusal(sheet, id("Cure"), id("Substructure")), SUMMARY_LINK_REFUSAL);
  assert.equal(linkRefusal(sheet, id("Excavate"), id("Blinding")), "That link already exists");
  // Cure is downstream of Excavate, so Cure → Excavate closes a loop.
  assert.equal(linkRefusal(sheet, id("Cure"), id("Excavate")), "That would make a circular reference");
});

test("addLinkWrite APPENDS to the successor's cell — the links it had are kept, FS +0 by default", () => {
  const { sheet, id } = demo();
  const w = addLinkWrite(sheet, id("Excavate"), id("Cure"));
  assert.ok(!("error" in w));
  assert.equal(w.rowId, id("Cure"), "the SUCCESSOR's cell is the one written");
  assert.deepEqual(w.value, [`${id("Pour slab")}:FS:0`, `${id("Excavate")}:FS:0`]);
  const ss = addLinkWrite(sheet, id("Excavate"), id("Cure"), "SS", 2);
  assert.ok(!("error" in ss));
  assert.equal(ss.value[1], `${id("Excavate")}:SS:2`);
});

test("addLinkWrite refuses what linkRefusal refuses, and an unknown row, with a sentence", () => {
  const { sheet, id } = demo();
  assert.deepEqual(addLinkWrite(sheet, id("Cure"), id("Excavate")), { error: "That would make a circular reference." });
  assert.deepEqual(addLinkWrite(sheet, "row_nope", id("Excavate")), { error: "There is no row row_nope on this sheet." });
});

test("removeLinkWrite drops exactly the named link and keeps the rest", () => {
  const { sheet, id, pred } = demo();
  // Give Cure a second predecessor so "keeps the rest" is a real claim.
  const cure = id("Cure");
  const two: Sheet = {
    ...sheet,
    rows: sheet.rows.map((r) => (r.id === cure ? { ...r, cells: { ...r.cells, [pred]: [`${id("Pour slab")}:FS:0`, `${id("Excavate")}:SS:1`] } } : r)),
  };
  const w = removeLinkWrite(two, id("Excavate"), cure);
  assert.ok(!("error" in w));
  assert.deepEqual(w.value, [`${id("Pour slab")}:FS:0`]);
  assert.deepEqual(removeLinkWrite(sheet, id("Excavate"), cure), { error: "Those two rows are not linked." });
});

test("linksOf lists predecessors and successors both ways — Blinding has one of each, a new row none", () => {
  const { sheet, id } = demo();
  const b = linksOf(sheet, id("Blinding"));
  assert.deepEqual(b.predecessors.map((l) => l.rowId), [id("Excavate")]);
  assert.deepEqual(b.successors.map((l) => l.rowId), [id("Rebar and formwork")]);
  const ex = linksOf(sheet, id("Excavate"));
  assert.deepEqual(ex.predecessors, []);
  assert.deepEqual(ex.successors.map((l) => l.rowId), [id("Blinding")], "a successor is found by reading the OTHER rows' cells");
});
