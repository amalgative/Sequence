/**
 * The outbox on disk — `spec.md` §15.4. What is written must come back, for every op kind; a blob for
 * somebody else, or one a crash cut short, must not be taken for this person's queue.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { outboxFileName, outboxKey, parseOutbox, sameOp, serializeOutbox, type QueuedChange } from "./outbox";
import type { SheetOp } from "../model/wire";
import type { CommentOp } from "../model/commentWire";

const SHEET = "sht_1";
const KEY = outboxKey("me@example.com", "project:p1", SHEET);

/** One op of every kind the wire carries (wire 1.4.0) and a comment — offline must cover them all. */
const EVERY_KIND: QueuedChange[] = [
  { seq: 1, keyspace: "sheet", op: { kind: "column", sheetId: SHEET, columnId: "col_crew", value: { name: "Crew", type: "text" }, after: "col_dur", ts: 11, author: "me#a" }, offline: true, label: "Column “Crew”" },
  { seq: 2, keyspace: "sheet", op: { kind: "row", sheetId: SHEET, rowId: "row_new", parentId: null, order: "a5", ts: 12, author: "me#a" }, offline: true },
  { seq: 3, keyspace: "sheet", op: { kind: "cell", sheetId: SHEET, rowId: "row_new", columnId: "col_crew", value: "Crew A", ts: 13, author: "me#a" }, offline: true, base: { ts: 4, author: "sam#b" }, previous: "old", label: "Row 3 · “Crew”" },
  { seq: 4, keyspace: "sheet", op: { kind: "rowDelete", sheetId: SHEET, rowId: "row_gone", ts: 14, author: "me#a" }, offline: true },
  { seq: 5, keyspace: "sheet", op: { kind: "resourceCalendar", sheetId: SHEET, resourceId: "res_alice", value: { exceptions: [] }, ts: 15, author: "me#a" }, offline: true },
  { seq: 6, keyspace: "sheet", op: { kind: "recurrence", sheetId: SHEET, rowId: "row_meet", value: null, ts: 16, author: "me#a" }, offline: true },
  { seq: 7, keyspace: "comment", op: { kind: "post", commentId: "cmt_1", stamp: { ts: 17, author: "me#a" }, rowId: "row_new", parentId: null, author: "me@example.com", at: 1, body: "on site" } as CommentOp, offline: true, attempts: 1 },
  // A shared scenario's row part and its header (wire 1.4.0), and a comment on its thread.
  { seq: 8, keyspace: "sheet", op: { kind: "scenario", sheetId: SHEET, scenarioId: "scn_1", part: 1, value: { rev: "abc", rows: [] }, ts: 18, author: "me#a" }, offline: true, label: "Scenario “Recovery” — its tasks" },
  { seq: 9, keyspace: "sheet", op: { kind: "scenario", sheetId: SHEET, scenarioId: "scn_1", part: 0, value: null, ts: 19, author: "me#a" }, offline: true },
  { seq: 10, keyspace: "comment", op: { kind: "post", commentId: "cmt_2", stamp: { ts: 20, author: "me#a" }, rowId: "scenario:scn_1", parentId: null, author: "me@example.com", at: 2, body: "have a look" } as CommentOp, offline: true },
];

test("⛔ every op kind survives the trip to disk and back — stamps, base, previous and words included", () => {
  const text = serializeOutbox(KEY, { entries: EVERY_KIND, refused: [] });
  const back = parseOutbox(text, KEY);
  assert.ok(back, "the blob did not come back");
  assert.equal(back.unreadable, 0);
  assert.deepEqual(back.entries, EVERY_KIND, "something written was not read back exactly");
});

test("⛔ refused changes are kept on disk too — they may be the only copy of what was typed", () => {
  const refused = [{ op: EVERY_KIND[2]!.op, keyspace: "sheet" as const, reason: "column-deleted", label: "Row 3 · “Crew”" }];
  const back = parseOutbox(serializeOutbox(KEY, { entries: [], refused }), KEY);
  assert.deepEqual(back?.refused, refused);
});

test("⛔ a blob written for somebody ELSE's key is not this person's queue", () => {
  // Two people on one computer, or the same person in another room: sending one person's queue under
  // another's connection would put words in a colleague's mouth.
  const other = outboxKey("sam@example.com", "project:p1", SHEET);
  assert.equal(parseOutbox(serializeOutbox(other, { entries: EVERY_KIND, refused: [] }), KEY), null);
  assert.ok(parseOutbox(serializeOutbox(KEY, { entries: EVERY_KIND, refused: [] }), KEY), "the control: its own key reads");
});

test("⚠ an unreadable entry is dropped and COUNTED, and costs nothing else", () => {
  const blob = JSON.parse(serializeOutbox(KEY, { entries: EVERY_KIND, refused: [] }));
  blob.entries.splice(1, 0, { seq: 99, keyspace: "sheet", op: { kind: "cell", sheetId: SHEET } });
  blob.entries.push({ seq: "x" });
  const back = parseOutbox(JSON.stringify(blob), KEY)!;
  assert.equal(back.unreadable, 2);
  assert.equal(back.entries.length, EVERY_KIND.length, "one bad entry cost a good one");
});

test("⚠ a blob a crash cut short is said, not thrown", () => {
  const text = serializeOutbox(KEY, { entries: EVERY_KIND, refused: [] });
  const back = parseOutbox(text.slice(0, text.length / 2), KEY);
  assert.deepEqual(back, { entries: [], refused: [], unreadable: 1 });
  assert.equal(parseOutbox(null, KEY), null);
});

test("entries come back in the order they were WRITTEN, whatever order the file holds", () => {
  const shuffled = [EVERY_KIND[3]!, EVERY_KIND[0]!, EVERY_KIND[6]!, EVERY_KIND[1]!];
  const back = parseOutbox(serializeOutbox(KEY, { entries: shuffled, refused: [] }), KEY)!;
  assert.deepEqual(back.entries.map((e) => e.seq), [1, 2, 4, 7]);
});

test("the file name is one the desktop shell accepts, and differs per person, room and schedule", () => {
  const names = [
    outboxFileName(KEY),
    outboxFileName(outboxKey("sam@example.com", "project:p1", SHEET)),
    outboxFileName(outboxKey("me@example.com", "project:p2", SHEET)),
    outboxFileName(outboxKey("me@example.com", "project:p1", "sht_2")),
  ];
  for (const n of names) assert.match(n, /^[a-z0-9_-]{1,64}$/, `${n} is not a valid config name`);
  assert.equal(new Set(names).size, names.length, "two queues would share a file");
  assert.equal(outboxFileName(KEY), names[0], "the same key must always find the same file");
});

test("sameOp matches the op a refusal names by kind, entity and stamp — not by key order", () => {
  const queued = EVERY_KIND[2]!.op as SheetOp;
  const echoed = JSON.parse(JSON.stringify({ author: "me#a", ts: 13, value: "Crew A", columnId: "col_crew", rowId: "row_new", sheetId: SHEET, kind: "cell" }));
  assert.equal(sameOp(queued, echoed), true);
  assert.equal(sameOp(queued, { ...echoed, ts: 14 }), false, "another stamp is another op");
  assert.equal(sameOp(queued, { ...echoed, columnId: "col_other" }), false, "another cell is another op");
  const post = EVERY_KIND[6]!.op;
  assert.equal(sameOp(post, JSON.parse(JSON.stringify(post))), true);
  assert.equal(sameOp(post, { ...(post as object), stamp: { ts: 18, author: "me#a" } } as CommentOp), false);
});
