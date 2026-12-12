import { test } from "node:test";
import assert from "node:assert/strict";
import { convertCells, describeConversion, previewConversion } from "./convert";
import { createColumn } from "./factory";
import type { Row } from "./index";
import { newId } from "./ids";

const text = createColumn("Note", "text");
const number = createColumn("Qty", "number");
const date = createColumn("When", "date");
const checkbox = createColumn("Done", "checkbox");

function rowsWith(col: { id: string }, values: unknown[]): Row[] {
  return values.map((v) => ({
    id: newId("row"),
    parentId: null,
    cells: { [col.id]: v },
  })) as Row[];
}

test("a clean conversion reports every cell clean", () => {
  const rows = rowsWith(text, ["1", "2", "3"]);
  const p = previewConversion(rows, text, number);
  assert.equal(p.clean, 3);
  assert.equal(p.coerced, 0);
  assert.equal(p.emptied, 0);
  assert.equal(p.needsConfirmation, false);
});

test("⚠ a value that CHANGES is coerced, not clean", () => {
  // The whole reason §2.2 asks for three numbers. `1,200` converting to `1200`
  // succeeded and changed; folding it into "clean" is how a conversion that
  // silently rewrote four hundred cells gets reported as having gone perfectly.
  //
  // ⚠ The first version of this asserted `clean + coerced === 1`, which is true
  // whichever bucket it lands in — and it landed in the WRONG one, because
  // `coerce` returns no note for a reformat. Assert the bucket.
  const p = previewConversion(rowsWith(text, ["1,200"]), text, number);
  assert.equal(p.coerced, 1, "a reformatted value was reported as clean");
  assert.equal(p.clean, 0);
  assert.equal(p.emptied, 0);
});

test("an ambiguous conversion is coerced and says why", () => {
  // `coerce`'s own note survives — it is more useful than the round trip.
  const p = previewConversion(rowsWith(text, ["3/4/26"]), text, date);
  assert.equal(p.coerced, 1);
  assert.match(p.samples[0].note, /day-first/);
});

test("a value that survives unchanged really is clean", () => {
  // The control. Without it, "coerced" could simply be counting everything.
  const p = previewConversion(rowsWith(text, ["1200"]), text, number);
  assert.equal(p.clean, 1);
  assert.equal(p.coerced, 0);
});

test("⚠ a value that cannot convert is counted as EMPTIED and forces confirmation", () => {
  // §2.2: "a conversion that would empty cells requires a second confirmation".
  // This is the number the dialog exists to show.
  const rows = rowsWith(text, ["1", "not a number", "3"]);
  const p = previewConversion(rows, text, number);
  assert.equal(p.emptied, 1);
  assert.equal(p.needsConfirmation, true);
});

test("a conversion that loses nothing does NOT ask twice", () => {
  // The other half. A confirmation that always appears is one nobody reads.
  const p = previewConversion(rowsWith(text, ["1", "2"]), text, number);
  assert.equal(p.needsConfirmation, false);
});

test("⚠ already-empty cells are never counted as a loss", () => {
  // Otherwise a sparse column reports hundreds of cells "emptied" by a
  // conversion that destroys nothing, and the warning becomes noise.
  const rows = rowsWith(text, ["1", "", null, undefined, "2"]);
  const p = previewConversion(rows, text, number);
  assert.equal(p.blank, 3);
  assert.equal(p.emptied, 0);
  assert.equal(p.needsConfirmation, false);
});

test("⚠ samples lead with what will be LOST", () => {
  // A preview that leads with successes buries the only line that matters. The
  // dialog exists to stop a destructive conversion, not to reassure.
  const rows = rowsWith(text, ["1,200", "nope", "2,400", "also nope"]);
  const p = previewConversion(rows, text, number);
  assert.ok(p.samples.length > 0);
  const firstEmptied = p.samples.findIndex((s) => s.to === null);
  const firstKept = p.samples.findIndex((s) => s.to !== null);
  if (firstKept >= 0) assert.ok(firstEmptied < firstKept, "a survivor was listed before a loss");
});

test("every sample says WHY", () => {
  const p = previewConversion(rowsWith(text, ["nope"]), text, number);
  assert.ok(p.samples[0].note.length > 0, "a sample with no reason is not a preview");
});

test("⚠ the preview and the write agree, cell for cell", () => {
  // They are separate functions; if they ever computed differently the dialog
  // would be a preview of something that never happens.
  const rows = rowsWith(text, ["1", "nope", "1,200", ""]);
  const p = previewConversion(rows, text, number);
  const written = convertCells(rows, text, number);
  const emptiedByWrite = [...written.values()].filter((v) => v === null).length;
  assert.equal(emptiedByWrite, p.emptied);
  // The blank cell is skipped entirely rather than written as null.
  assert.equal(written.size, p.clean + p.coerced + p.emptied);
});

test("a cell that cannot convert is EMPTIED, not left holding the old type", () => {
  const rows = rowsWith(text, ["nope"]);
  const written = convertCells(rows, text, number);
  assert.equal(written.get(rows[0].id), null);
});

test("percent is compared as the user SEES it, not as it is stored", () => {
  // ⚠ A percent stores 0.5 and shows 50. Converting to text must preserve what
  // was on screen; comparing the raw value would silently turn 50% into "0.5".
  const percent = createColumn("Progress", "percent");
  const rows = rowsWith(percent, [0.5]);
  const written = convertCells(rows, percent, text);
  assert.equal(String(written.get(rows[0].id)), "50");
});

test("dates round-trip through text cleanly", () => {
  const rows = rowsWith(date, ["2026-01-05"]);
  const p = previewConversion(rows, date, text);
  assert.equal(p.emptied, 0);
});

test("a checkbox converting to text keeps a readable value", () => {
  const rows = rowsWith(checkbox, [true, false]);
  const written = convertCells(rows, checkbox, text);
  const values = [...written.values()].map(String);
  assert.ok(values.every((v) => v.length > 0), `unreadable: ${values.join(", ")}`);
});

test("the summary names the destructive part explicitly", () => {
  const p = previewConversion(rowsWith(text, ["1", "nope"]), text, number);
  assert.match(describeConversion(p), /EMPTIED/);
});

test("an empty sheet converts without drama", () => {
  const p = previewConversion([], text, number);
  assert.equal(describeConversion(p), "nothing to convert");
  assert.equal(p.needsConfirmation, false);
});
