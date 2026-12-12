import { test } from "node:test";
import assert from "node:assert/strict";
import { cellMarkers, localPresence, peerAt, rowMarkers, type Peer } from "./presence";

const SHEET = "sht_1";
const OTHER = "sht_2";

const peer = (clientId: string, sheetId: string | null, rowId: string | null, columnId: string | null): Peer => ({
  clientId,
  name: clientId,
  color: "#fff",
  sheet: sheetId === null ? undefined : { sheetId, rowId, columnId, editing: false },
});

// ---------------------------------------------------------------------------
// Outbound — this client's own anchor
// ---------------------------------------------------------------------------

test("a cell selection publishes a full anchor", () => {
  assert.deepEqual(localPresence(SHEET, { rowId: "row_1", columnId: "col_1" }), {
    sheetId: SHEET,
    rowId: "row_1",
    columnId: "col_1",
    editing: false,
  });
});

test("no selection publishes a sheet and no position", () => {
  // §13.3: somebody with the project open and nothing selected is present, not
  // omitted — and this is also what a fully narrowed position looks like on the
  // reader's side, deliberately.
  assert.deepEqual(localPresence(SHEET, { rowId: null, columnId: null }), {
    sheetId: SHEET,
    rowId: null,
    columnId: null,
    editing: false,
  });
});

test("⚠ a column with no row is never published from a cell selection", () => {
  // The pair comes from the grid together, so a null row means nothing is selected
  // and a column alone would be an anchor to nowhere. A whole-COLUMN selection is
  // the one legitimate source of that shape and the grid cannot express it yet.
  assert.equal(localPresence(SHEET, { rowId: null, columnId: "col_1" }).columnId, null);
});

test("⚠ `editing` cannot be true without a cell to edit", () => {
  // Advisory, not a lock (§13.3) — but a lock-shaped hint on a cell nobody is in is
  // the one way an advisory mark misleads.
  assert.equal(localPresence(SHEET, { rowId: "row_1", columnId: "col_1" }, true).editing, true);
  assert.equal(localPresence(SHEET, { rowId: "row_1", columnId: null }, true).editing, false);
  assert.equal(localPresence(SHEET, { rowId: null, columnId: null }, true).editing, false);
});

// ---------------------------------------------------------------------------
// Inbound — what the grid draws
// ---------------------------------------------------------------------------

const peers: Peer[] = [
  peer("cell-here", SHEET, "row_1", "col_1"),
  peer("row-only", SHEET, "row_2", null),
  peer("nowhere", SHEET, null, null),
  peer("other-sheet", OTHER, "row_1", "col_1"),
  peer("no-sheet-at-all", null, null, null),
];

test("markers are split by which axes the anchor has, and by SHEET", () => {
  // The control: each bucket must be non-empty and disjoint, or the assertions
  // below could pass over a function that returned everything or nothing.
  assert.deepEqual(cellMarkers(peers, SHEET).map((p) => p.clientId), ["cell-here"]);
  assert.deepEqual(rowMarkers(peers, SHEET).map((p) => p.clientId), ["row-only"]);
  assert.deepEqual(cellMarkers(peers, OTHER).map((p) => p.clientId), ["other-sheet"]);
});

test("⚠ a peer with a row and NO column is drawn, not discarded", () => {
  // This is the state §13.3 requires a withheld column to look like. Code that
  // treated a missing column as incomplete data would erase both a legitimate
  // whole-row selection AND the redaction — and the redaction is silent only if the
  // client draws it as an ordinary state.
  assert.equal(rowMarkers(peers, SHEET).length, 1);
  assert.equal(cellMarkers(peers, SHEET).some((p) => p.clientId === "row-only"), false);
});

test("a peer on another sheet never lands on this one", () => {
  // A room is a project and a project has many sheets (§1.1). Without the sheet
  // filter every marker in the project would pile onto whichever sheet is open.
  assert.equal(cellMarkers(peers, SHEET).some((p) => p.clientId === "other-sheet"), false);
  assert.equal(rowMarkers(peers, SHEET).some((p) => p.clientId === "other-sheet"), false);
});

test("peerAt finds the occupant of one cell, and nobody where there is nobody", () => {
  assert.equal(peerAt(peers, SHEET, "row_1", "col_1")?.clientId, "cell-here");
  assert.equal(peerAt(peers, SHEET, "row_1", "col_9"), null);
  assert.equal(peerAt(peers, OTHER, "row_1", "col_1")?.clientId, "other-sheet");
});

test("two peers on one cell resolve to one — a grid cell has nowhere to stack", () => {
  const crowded = [...peers, peer("late", SHEET, "row_1", "col_1")];
  assert.equal(peerAt(crowded, SHEET, "row_1", "col_1")?.clientId, "late");
  assert.equal(cellMarkers(crowded, SHEET).length, 2, "…while both stay in the marker list");
});
