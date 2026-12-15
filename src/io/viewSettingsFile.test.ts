/**
 * A saved view's `board` and `calendar` settings in the file — schema 9, read by 0.6.5, written
 * from 0.6.6 (`model/view.ts`'s `BoardViewSettingsSchema` header; `amsq.ts`'s schema-9 note).
 *
 * ⚠⚠ **What this pins is that 0.6.5 OPENS a 0.6.6 file and gives its views back WHOLE.** The
 * fields are written by a build that does not exist on this branch, so every input below is the
 * raw JSON such a build writes, never something this build produced and then reads back — a
 * round trip of our own output would pass against a reader that had never heard of the keys.
 *
 * ⚠ And a bad value is DROPPED, never a refusal — per setting, so the good one beside it stays.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { AmsqError, AMSQ_SCHEMA_VERSION, deserialize, serialize } from "./amsq";
import { demoSheet } from "../model/factory";
import { ViewSchema } from "../model/view";
import { newId } from "../model/ids";
import { useSheetStore } from "../store/sheetStore";

/** A view exactly as this build writes it today — every default filled, no board or calendar. */
function plainView(sheetId: string, name = "Site board"): Record<string, unknown> {
  return JSON.parse(JSON.stringify(ViewSchema.parse({ id: newId("view"), name, type: "gantt", sheetId })));
}

const BOARD = { lanes: "col_status", swimlanes: { by: "column", columnId: "col_trade" } };
const CALENDAR = { person: { show: "person", resourceId: "res_alice" } };

/** A schema-9 file as 0.6.6 writes it: the given views, raw, on a real sheet. */
function fileWith(views: (sheetId: string) => Record<string, unknown>[]): string {
  const doc = JSON.parse(serialize(demoSheet()));
  doc.sheet.views = views(doc.sheet.id);
  assert.equal(
    doc.schemaVersion,
    AMSQ_SCHEMA_VERSION,
    "writes the current schema version (10 after merging 0.6.5/0.6.6 with 0.8.2's schema 9)",
  );
  return JSON.stringify(doc);
}

const viewsOf = (file: string): Record<string, unknown>[] => JSON.parse(file).sheet.views;

test("⛔ a schema-9 view with board and calendar settings opens in schema 10 cleanly", () => {
  const doc = JSON.parse(fileWith((sheetId) => [{ ...plainView(sheetId), board: BOARD, calendar: CALENDAR }]));
  doc.schemaVersion = 9;
  const saved = serialize(deserialize(JSON.stringify(doc)));
  assert.equal(JSON.stringify(viewsOf(saved)[0].board), JSON.stringify(BOARD));
  assert.equal(JSON.stringify(viewsOf(saved)[0].calendar), JSON.stringify(CALENDAR));
});

test("⛔ a 0.6.6 view's board and calendar settings open in 0.6.5 and save back byte for byte", () => {
  const file = fileWith((sheetId) => [{ ...plainView(sheetId), board: BOARD, calendar: CALENDAR }]);
  const saved = serialize(deserialize(file));
  // The WHOLE view, byte for byte — not just the two keys: a reader that kept them but re-shaped
  // anything around them would be a different file on the next save.
  assert.equal(JSON.stringify(viewsOf(saved)), JSON.stringify(viewsOf(file)));
  assert.equal(JSON.stringify(viewsOf(saved)[0].board), JSON.stringify(BOARD));
  assert.equal(JSON.stringify(viewsOf(saved)[0].calendar), JSON.stringify(CALENDAR));
});

test("⛔ every shape 0.6.6 can write is accepted and kept", () => {
  const boards = [
    { lanes: null, swimlanes: { by: "none" } },
    { lanes: "col_status", swimlanes: { by: "people" } },
    { lanes: "col_status", swimlanes: { by: "column", columnId: "col_trade" } },
    { lanes: "col_status" },
    {},
  ];
  const calendars = [
    { person: { show: "everyone" } },
    { person: { show: "nobody" } },
    { person: { show: "person", resourceId: "res_alice" } },
    {},
  ];
  const file = fileWith((sheetId) => [
    ...boards.map((board, i) => ({ ...plainView(sheetId, `B${i}`), board })),
    ...calendars.map((calendar, i) => ({ ...plainView(sheetId, `C${i}`), calendar })),
  ]);
  const back = viewsOf(serialize(deserialize(file)));
  assert.deepEqual(back.slice(0, boards.length).map((v) => v.board), boards);
  assert.deepEqual(back.slice(boards.length).map((v) => v.calendar), calendars);
});

test("⛔ a 0.6.5 user's own edits and a duplicated view keep a 0.6.6 view's settings", () => {
  // The path a person actually takes: open the file, change something else, save.
  const file = fileWith((sheetId) => [{ ...plainView(sheetId), board: BOARD, calendar: CALENDAR }]);
  const s = useSheetStore.getState;
  s().setSheet(deserialize(file));
  const sheet = s().sheet;
  const leaf = sheet.rows.find((r) => !sheet.rows.some((c) => c.parentId === r.id))!;
  s().setCell(leaf.id, sheet.columns[0].id, "Renamed in 0.6.5");
  assert.notEqual(s().sheet, sheet, "the edit landed");
  const copy = s().duplicateView(sheet.views[0].id, "Site board (copy)");
  assert.ok(copy);
  const saved = viewsOf(serialize(s().sheet));
  assert.equal(saved.length, 2);
  for (const v of saved) {
    assert.equal(JSON.stringify(v.board), JSON.stringify(BOARD), `${String(v.name)} lost its board settings`);
    assert.equal(JSON.stringify(v.calendar), JSON.stringify(CALENDAR), `${String(v.name)} lost its calendar person`);
  }
});

test("⛔ an older view gains nothing: no board or calendar key is invented on save", () => {
  const file = fileWith((sheetId) => [plainView(sheetId)]);
  const saved = viewsOf(serialize(deserialize(file)));
  assert.equal(JSON.stringify(saved), JSON.stringify(viewsOf(file)));
  assert.ok(!("board" in saved[0]) && !("calendar" in saved[0]));
  // And a schema-8 file (0.6.4) with views opens exactly as before.
  const old = JSON.parse(file);
  old.schemaVersion = 8;
  delete old.sheet.resourceCalendars;
  delete old.sheet.recurrences;
  assert.equal(JSON.stringify(viewsOf(serialize(deserialize(JSON.stringify(old))))), JSON.stringify(viewsOf(file)));
});

test("⚠ a value that does not parse is DROPPED — the file opens, and the good setting beside it stays", () => {
  const cases: { board?: unknown; calendar?: unknown; wantBoard: unknown; wantCalendar: unknown; what: string }[] = [
    { what: "lanes not a column id", board: { lanes: "res_alice", swimlanes: { by: "people" } }, wantBoard: { swimlanes: { by: "people" } }, wantCalendar: undefined },
    { what: "lanes a number", board: { lanes: 5, swimlanes: { by: "none" } }, wantBoard: { swimlanes: { by: "none" } }, wantCalendar: undefined },
    { what: "a swimlane kind no build writes", board: { lanes: "col_status", swimlanes: { by: "role" } }, wantBoard: { lanes: "col_status" }, wantCalendar: undefined },
    { what: "a column swimlane with no column", board: { lanes: "col_status", swimlanes: { by: "column" } }, wantBoard: { lanes: "col_status" }, wantCalendar: undefined },
    { what: "a column swimlane naming a person", board: { swimlanes: { by: "column", columnId: "res_alice" } }, wantBoard: {}, wantCalendar: undefined },
    { what: "an extra key inside a swimlane choice", board: { lanes: "col_status", swimlanes: { by: "people", order: "role" } }, wantBoard: { lanes: "col_status" }, wantCalendar: undefined },
    { what: "an extra key inside a person choice", calendar: { person: { show: "nobody", also: "res_alice" } }, wantBoard: undefined, wantCalendar: {} },
    { what: "an unknown key inside board",board: { lanes: "col_status", wipLimits: { a: 3 } }, wantBoard: { lanes: "col_status" }, wantCalendar: undefined },
    { what: "board not an object", board: 7, calendar: CALENDAR, wantBoard: undefined, wantCalendar: CALENDAR },
    { what: "a person with no id", calendar: { person: { show: "person" } }, wantBoard: undefined, wantCalendar: {} },
    { what: "a person with an empty id", calendar: { person: { show: "person", resourceId: "" } }, wantBoard: undefined, wantCalendar: {} },
    { what: "a person filter kind no build writes", calendar: { person: { show: "crew" } }, wantBoard: undefined, wantCalendar: {} },
    { what: "calendar not an object", board: BOARD, calendar: "res_alice", wantBoard: BOARD, wantCalendar: undefined },
  ];
  for (const c of cases) {
    const raw: Record<string, unknown> = {};
    if ("board" in c) raw.board = c.board;
    if ("calendar" in c) raw.calendar = c.calendar;
    const file = fileWith((sheetId) => [{ ...plainView(sheetId), ...raw }]);
    let saved: Record<string, unknown>[];
    try {
      saved = viewsOf(serialize(deserialize(file)));
    } catch (e) {
      assert.fail(`${c.what}: the file was refused (${String(e)})`);
    }
    assert.deepEqual(saved[0].board, c.wantBoard, `${c.what}: board`);
    assert.deepEqual(saved[0].calendar, c.wantCalendar, `${c.what}: calendar`);
    // The rest of the view is untouched by the drop.
    assert.equal(saved[0].name, "Site board", c.what);
  }
});

test("⚠ control: the view itself is still STRICT — only these two keys were taught", () => {
  // Accepting the settings must not have loosened `ViewSchema` into ignoring any key it does not
  // know: a top-level key no build defines still refuses the file, with words.
  const file = fileWith((sheetId) => [{ ...plainView(sheetId), wipLimits: { a: 3 } }]);
  assert.throws(() => deserialize(file), AmsqError);
});
