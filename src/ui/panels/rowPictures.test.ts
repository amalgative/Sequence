/**
 * §6.6 from the row detail panel — "Attach a photo or drawing to any row", made true of rows the
 * Milestone Map does not show. Driven through the REAL conductor and store, then read back from the
 * printed Gantt, so "the Gantt shows it" is the plotter's answer and not the helper's.
 *
 * ⚠ The second test pins the WIRING: a helper that works and a panel that never renders it is the
 * gap this repo keeps finding ("every reader, no writer"), and no store test can see it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { useSheetStore } from "../../store/sheetStore";
import { demoSheet } from "../../model/factory";
import { MilestoneMapSchema } from "../../model/milestoneMap";
import { scheduleSheet } from "../../engine/bridge";
import { mapItems } from "../../output/milestoneMap";
import { bytesToImageSrc, encodePng } from "../../output/image";
import { createTemplate } from "../../output/template";
import { plot } from "../../output/plot";
import { attachToRow, removeFromRow, rowPictures } from "./rowPictures";

const store = () => useSheetStore.getState();
const idOf = (n: string) => String(store().sheet.rows.find((r) => r.cells[store().sheet.columns[0].id] === n)!.id);
const PNG = bytesToImageSrc(encodePng(new Uint8Array(4 * 3 * 3).fill(120), 4, 3));

test("⛔ a picture attaches to an ORDINARY task from the panel's helpers — listed, printed beside its bar, and removable", async () => {
  store().setSheet(demoSheet());
  const task = idOf("Excavate");
  // Control: the map cannot reach this row — it is a task, not a milestone or phase — so the map's
  // Attach picture… never could have given it one.
  const map = MilestoneMapSchema.parse({ id: "mmp_t", name: "Map" });
  assert.ok(!mapItems(store().sheet, scheduleSheet(store().sheet), map).items.some((i) => i.rowId === task), "control: Excavate is on the map");
  // ⚠ Another row is SELECTED: the panel's row is named, never left to "the selected one".
  store().select(idOf("Blinding") as never, null);

  const note = await attachToRow(task, { src: PNG, name: "Dig photo" });
  assert.equal(note.error, undefined, note.text);
  assert.match(note.text, /^Attached to Excavate/);
  const listed = await rowPictures(task);
  assert.deepEqual(listed.map((p) => p.name), ["Dig photo"]);
  assert.deepEqual(await rowPictures(idOf("Blinding")), [], "it went to the selected row instead");

  const printed = plot({ template: createTemplate("T"), sheet: store().sheet, result: scheduleSheet(store().sheet)!, dataDate: "2026-01-12" }).pages[0];
  assert.ok(printed.ops.some((o) => o.op === "image" && o.from === `media:${listed[0].id}`), "the printed Gantt does not show it");

  const removed = await removeFromRow(listed[0].id);
  assert.match(removed.text, /^Removed “Dig photo” from Excavate\. Undo brings it back\.$/);
  assert.deepEqual(await rowPictures(task), []);
  // A refusal comes back as the action's own words, marked as an error.
  const refused = await removeFromRow("med_gone1");
  assert.equal(refused.error, true);
  assert.match(refused.text, /No picture med_gone1/);
});

test("⛔ the row detail panel RENDERS the pictures section, and it attaches through the PDF-aware chooser", () => {
  const src = readFileSync(new URL("./RowDetailPanel.tsx", import.meta.url), "utf8");
  const sf = ts.createSourceFile("RowDetailPanel.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fn = (name: string) => {
    let found: ts.FunctionDeclaration | undefined;
    sf.forEachChild((n) => {
      if (ts.isFunctionDeclaration(n) && n.name?.text === name) found = n;
    });
    assert.ok(found, `no function ${name} in RowDetailPanel.tsx`);
    return found!;
  };
  /** Every JSX tag name and every called identifier inside a node — comments are not nodes. */
  const used = (node: ts.Node) => {
    const out = new Set<string>();
    const walk = (n: ts.Node) => {
      if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName)) out.add(`<${n.tagName.text}>`);
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) out.add(`${n.expression.text}()`);
      if (ts.isJsxAttribute(n) && n.initializer && ts.isJsxExpression(n.initializer) && n.initializer.expression && ts.isIdentifier(n.initializer.expression)) out.add(`${n.name.getText(sf)}={${n.initializer.expression.text}}`);
      n.forEachChild(walk);
    };
    walk(node);
    return out;
  };
  // Rendered by RowDetailFields — the part BOTH of App's detail branches render.
  assert.ok(used(fn("RowDetailFields")).has("<RowPictures>"), "RowDetailFields does not render RowPictures");
  const pictures = used(fn("RowPictures"));
  for (const need of ["usePictureChooser()", "rowPictures()", "attachToRow()", "removeFromRow()", "accept={PICTURE_ACCEPT}"]) {
    assert.ok(pictures.has(need), `RowPictures does not use ${need}`);
  }
});
