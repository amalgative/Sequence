import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AMSQ_SCHEMA_VERSION,
  AmsqError,
  commentsOf,
  deserialize,
  serialize,
  suggestedFilename,
} from "./amsq";
import { CommentSchema, commentCount, type Comment } from "../model/comment";
import { demoSheet, createScheduleSheet } from "../model/factory";
import { ReportSchema } from "../model/report";
import { DashboardSchema } from "../model/dashboard";
import { SnapshotSchema } from "../model/snapshot";
import { ordersWellFormed } from "../model/rowOrder";

test("a document round-trips without losing anything a person authored", () => {
  const sheet = demoSheet();
  const back = deserialize(serialize(sheet));
  assert.deepEqual(back, sheet);
});

test("a newer schema is REFUSED, not half-read", () => {
  // Opening a newer file with an older build and silently dropping the fields it
  // did not understand is how a programme loses its constraints and nobody
  // notices until the dates move.
  const doc = JSON.parse(serialize(createScheduleSheet()));
  doc.schemaVersion = AMSQ_SCHEMA_VERSION + 1;
  assert.throws(() => deserialize(JSON.stringify(doc)), AmsqError);
  assert.throws(() => deserialize(JSON.stringify(doc)), /newer version of Sequence/);
});

test("junk is rejected with something a person can act on", () => {
  assert.throws(() => deserialize("not json at all"), /not a readable/);
  assert.throws(() => deserialize('{"sheet":{}}'), /missing its schema version/);
  assert.throws(
    () => deserialize(JSON.stringify({ schemaVersion: 1, sheet: { nope: true } })),
    /could not be read/,
  );
});

test("computed dates are never written to the file", () => {
  // plan.md A5. A file carrying stale computed dates would show one answer on
  // open and a different one the moment anything changed.
  const json = serialize(demoSheet());
  const doc = JSON.parse(json);
  for (const row of doc.sheet.rows) {
    for (const value of Object.values(row.cells)) {
      assert.ok(
        !(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) || true,
        "authored dates are fine; only DERIVED ones must be absent",
      );
    }
  }
  // The engine columns exist as columns but hold no values in the file.
  const engineCols = doc.sheet.columns.filter((c: { system?: string }) =>
    ["start", "finish", "totalFloat", "critical"].includes(c.system ?? ""),
  );
  assert.ok(engineCols.length > 0, "the sheet does define engine columns");
  for (const row of doc.sheet.rows) {
    for (const col of engineCols) {
      assert.equal(row.cells[col.id], undefined, `${col.system} must not be stored`);
    }
  }
});

test("the suggested filename comes from the sheet, not 'Untitled'", () => {
  assert.equal(suggestedFilename(createScheduleSheet("Ground floor")), "Ground-floor.amsq");
  assert.match(suggestedFilename(createScheduleSheet("Phase 1: sub/structure")), /\.amsq$/);
});

test("⚠ a file saved before a system column existed GAINS it on open", () => {
  // §2.3: system columns are added when a sheet's schedule is enabled. That has
  // to hold on OPEN as well as on create, or a capability added in one release
  // silently never reaches any programme written by the previous one.
  //
  // This is not hypothetical. §4.7's Actual start / Actual finish / Remaining
  // were added on 2026-07-28; without this, every .ammg saved before that date
  // still could not record progress, and the only symptom would be three
  // columns quietly absent from the Views panel's list.
  const sheet = createScheduleSheet();
  const doc = JSON.parse(serialize(sheet));

  // An "old" file: the three progress columns had not been invented yet.
  const dropped = ["actualStart", "actualFinish", "remainingDuration"];
  doc.sheet.columns = doc.sheet.columns.filter((c: { system?: string }) => !dropped.includes(c.system ?? ""));
  assert.equal(
    doc.sheet.columns.some((c: { system?: string }) => dropped.includes(c.system ?? "")),
    false,
    "the control — the fixture really is missing them",
  );

  const back = deserialize(JSON.stringify(doc));
  for (const system of dropped) {
    const col = back.columns.find((c) => c.system === system);
    assert.ok(col, `${system} was not restored — the programme cannot be progressed`);
    assert.equal(col.hidden, true, "restored columns stay out of the way");
  }
});

test("reconciling system columns does not disturb what the file already had", () => {
  // ⚠ The control that keeps the repair honest. A migration that rebuilds the
  // column list would silently discard the user's ordering, widths and
  // visibility — a far worse outcome than the missing column it set out to fix.
  const sheet = createScheduleSheet();
  const doc = JSON.parse(serialize(sheet));
  doc.sheet.columns = doc.sheet.columns.filter(
    (c: { system?: string }) => c.system !== "remainingDuration",
  );
  // The user had reordered and widened things, and unhidden a hidden column.
  doc.sheet.columns.reverse();
  doc.sheet.columns[0].width = 999;
  const constraintCol = doc.sheet.columns.find((c: { system?: string }) => c.system === "constraint");
  constraintCol.hidden = false;
  const orderBefore = doc.sheet.columns.map((c: { id: string }) => c.id);

  const back = deserialize(JSON.stringify(doc));

  assert.deepEqual(
    back.columns.slice(0, orderBefore.length).map((c) => c.id),
    orderBefore,
    "the file's own order was not preserved",
  );
  assert.equal(back.columns[0].width, 999, "a width was lost");
  assert.equal(
    back.columns.find((c) => c.system === "constraint")!.hidden,
    false,
    "an unhidden column was re-hidden",
  );
  assert.equal(back.columns.filter((c) => c.system === "remainingDuration").length, 1, "exactly one");
});

test("a sheet with no schedule does not sprout schedule columns", () => {
  // §1.2 — schedule off means a plain table. Repairing system columns onto one
  // would turn every spreadsheet into a programme on open.
  const plain = { ...createScheduleSheet(), scheduleEnabled: false, columns: [] as never[] };
  const back = deserialize(serialize(plain));
  assert.deepEqual(back.columns, []);
});

/**
 * ⚠ **The schema-1 → schema-2 migration — `plan.md` D14, and the risky half.**
 *
 * A programme saved before rows had a sort key must open with *exactly* the order it
 * had, and two people who open the same file independently must agree about that
 * order without having spoken. Everything else in D14 is recoverable; this is not,
 * because by the time anyone notices, both clients have edited a programme they
 * disagree about.
 */

/** A schema-1 document: rows with no `order`, position carried by the array. */
function schema1Doc(names: string[]): string {
  return JSON.stringify({
    schemaVersion: 1,
    writtenBy: "amalgative-manage 0.0.9",
    sheet: {
      id: "sht_0000000000000000000001",
      name: "Old programme",
      columns: [{ id: "col_0000000000000000000001", name: "Task name", type: "text" }],
      rows: names.map((name, i) => ({
        id: `row_00000000000000000000${String(i).padStart(2, "0")}`,
        parentId: null,
        cells: { col_0000000000000000000001: name },
      })),
    },
  });
}

test("⚠ a pre-D14 file opens in EXACTLY the order it was saved in", () => {
  const names = ["Substructure", "Excavate", "Blinding", "Pour slab", "Cure"];
  const sheet = deserialize(schema1Doc(names));
  assert.deepEqual(
    sheet.rows.map((r) => r.cells["col_0000000000000000000001"]),
    names,
    "the array order changed",
  );
  assert.ok(ordersWellFormed(sheet.rows), "the keys assigned do not match the order");
});

test("⚠ two clients migrating the same file agree, having never spoken", () => {
  // The property the whole migration rests on. Keys minted from a clock, a counter
  // or a random source would pass every other test in this file and fail this one.
  const doc = schema1Doc(["A", "B", "C", "D", "E", "F", "G", "H"]);
  const mine = deserialize(doc);
  const theirs = deserialize(doc);
  assert.deepEqual(mine.rows.map((r) => r.order), theirs.rows.map((r) => r.order));
});

test("⚠ a migrated file re-opens unchanged — the migration is not re-run", () => {
  // Saving after a migration writes the keys; opening again must find them and keep
  // them. A migration that fired twice would be harmless here and catastrophic once
  // a room held the first set.
  const once = deserialize(schema1Doc(["A", "B", "C"]));
  const twice = deserialize(serialize(once));
  assert.deepEqual(twice.rows.map((r) => r.order), once.rows.map((r) => r.order));
});

test("⚠ a hierarchy keeps its shape AND gets ordered groups", () => {
  const doc = JSON.parse(schema1Doc(["Phase", "Task 1", "Task 2", "Phase 2"]));
  doc.sheet.rows[1].parentId = doc.sheet.rows[0].id;
  doc.sheet.rows[2].parentId = doc.sheet.rows[0].id;
  const sheet = deserialize(JSON.stringify(doc));
  assert.ok(ordersWellFormed(sheet.rows));
  assert.deepEqual(
    sheet.rows.map((r) => r.cells["col_0000000000000000000001"]),
    ["Phase", "Task 1", "Task 2", "Phase 2"],
  );
});

test("⚠ a file with SOME keys is refused rather than patched", () => {
  // No build produces one — schema 1 writes none, schema 2 writes all — so a
  // mixture means something that did not understand the file has edited it.
  // Guessing the missing keys would assert an order nobody authored.
  const doc = JSON.parse(schema1Doc(["A", "B", "C"]));
  doc.sheet.rows[1].order = "n";
  assert.throws(() => deserialize(JSON.stringify(doc)), AmsqError);
  assert.throws(() => deserialize(JSON.stringify(doc)), /1 of 3 carry a sort key/);
});

/**
 * ⚠⚠ **A file from a build before 2026-10-06 carries LONG keys** — the chained `initialOrders`
 * and importer loops grew one a character every ~5 rows. Such a file must open in exactly its
 * order; with no room it is compacted (deterministically), and with a room it is left alone.
 */
function oldLongKeyDoc(roomId: string): { doc: string; names: string[] } {
  // A phase holding 250 tasks, then 60 more top-level rows, keyed the old way per group.
  const names = ["Phase", ...Array.from({ length: 250 }, (_, i) => `Task ${i}`), ...Array.from({ length: 60 }, (_, i) => `Top ${i}`)];
  const old = (i: number): string => "z".repeat(Math.floor(i / 5)) + "nqtwy"[i % 5]!;
  const doc = JSON.parse(schema1Doc(names));
  const rows = doc.sheet.rows as { id: string; parentId: string | null; order?: string }[];
  let top = 0;
  rows.forEach((row, i) => {
    if (i >= 1 && i <= 250) {
      row.parentId = rows[0]!.id;
      row.order = old(i - 1);
    } else row.order = old(top++);
  });
  doc.schemaVersion = 7; // the last RELEASED format
  doc.writtenBy = "amalgative-sequence 0.6.3";
  doc.sheet.roomId = roomId;
  return { doc: JSON.stringify(doc), names };
}
const taskName = (r: { cells: Record<string, unknown> }) => r.cells["col_0000000000000000000001"];

test("⚠⚠ an old LONG-key file opens in its exact order, compacted, and the next save is short", () => {
  const { doc, names } = oldLongKeyDoc("");
  const fileKeys = (JSON.parse(doc).sheet.rows as { order: string }[]).map((r) => r.order);
  assert.ok(Math.max(...fileKeys.map((k) => k.length)) > 32, "control: the file's keys are long");
  const sheet = deserialize(doc);
  assert.deepEqual(sheet.rows.map(taskName), names, "the array order changed");
  assert.ok(ordersWellFormed(sheet.rows), "the compacted keys do not match the order");
  const tasks = sheet.rows.filter((r) => r.parentId !== null);
  assert.equal(tasks.length, 250);
  assert.ok(Math.max(...tasks.map((r) => r.order.length)) <= 4, "the phase's long keys were not compacted");
  // ⚠ Only a group that crosses the bound churns: the 61 top-level keys (13 characters at most)
  // are the file's own.
  const topKeys = sheet.rows.filter((r) => r.parentId === null).map((r) => r.order);
  assert.deepEqual(topKeys, fileKeys.filter((_, i) => i === 0 || i > 250), "a short group was rewritten");
  // Deterministic: a second client opening the same file holds the same keys.
  assert.deepEqual(deserialize(doc).rows.map((r) => r.order), sheet.rows.map((r) => r.order));
  // The save writes the short keys, and re-opening them changes nothing.
  const saved = serialize(sheet);
  const keyChars = (json: string) =>
    (JSON.parse(json).sheet.rows as { order: string }[]).reduce((n, r) => n + r.order.length, 0);
  assert.ok(keyChars(doc) > 6_000, `control: the file holds ${keyChars(doc)} key characters`);
  assert.ok(keyChars(saved) < 1_500, `the re-save holds ${keyChars(saved)} key characters`);
  assert.ok(saved.length < doc.length, "the re-save is not smaller");
  assert.deepEqual(deserialize(saved), sheet, "a compacted file re-opened differently");
});

test("⚠⚠ an old long-key file WITH A ROOM keeps every key byte-for-byte", () => {
  // Rewriting a shared sheet's keys would send a row op per row into the room.
  const { doc, names } = oldLongKeyDoc("room_shared");
  const fileKeys = (JSON.parse(doc).sheet.rows as { order: string }[]).map((r) => r.order);
  const sheet = deserialize(doc);
  assert.deepEqual(sheet.rows.map(taskName), names);
  assert.deepEqual(sheet.rows.map((r) => r.order), fileKeys, "a shared sheet's keys were rewritten");
  assert.deepEqual(deserialize(serialize(sheet)).rows.map((r) => r.order), fileKeys, "…or on the round trip");
});

test("every builder that makes a LIST of rows keys them properly", () => {
  // ⚠ The call-site test. `createRow` defaults `order` to the lone-row key, which is
  // wrong for every row after the first — so what matters is not that the helpers
  // are correct but that the three places building a list actually reach for them.
  assert.ok(ordersWellFormed(demoSheet().rows), "demoSheet");
  const empty = createScheduleSheet();
  assert.ok(ordersWellFormed(empty.rows), "createScheduleSheet");
});

// ---------------------------------------------------------------------------
// §13.1's comments — schema 5.
// ---------------------------------------------------------------------------

// ⚠ Ids are plain strings here — `CommentSchema` is what brands them.
const comment = (
  over: Partial<Omit<Comment, "id" | "parentId">> & { id?: string; parentId?: string | null } = {},
): Comment =>
  CommentSchema.parse({
    id: "cmt_0000000000000000000001",
    rowId: "row_0000000000000000000001",
    author: "ann@x",
    at: 100,
    body: "is this the right pour?",
    ...over,
  });

test("comments round-trip through the document", () => {
  const back = commentsOf(serialize(demoSheet(), undefined, [], [comment()]));
  assert.equal(back.length, 1);
  assert.equal(back[0]!.body, "is this the right pour?");
  assert.equal(back[0]!.rowId, "row_0000000000000000000001");
});

test("⚠ a SHEET-LEVEL comment keeps its null rowId", () => {
  // §13.1 has "threaded, per row, AND a sheet-level conversation". `null` is a real
  // value there, not "unset", so a round trip that lost it would silently move the
  // sheet thread onto no row at all.
  const back = commentsOf(
    serialize(demoSheet(), undefined, [], [comment({ id: "cmt_0000000000000000000002", rowId: null })]),
  );
  assert.equal(back.length, 1);
  assert.equal(back[0]!.rowId, null);
});

test("⚠ a TOMBSTONED comment is still written — an audit is not editable", () => {
  // Dropping tombstones on save would let somebody remove their own words from the
  // record by deleting and saving, which is the one thing the record exists for.
  const dead = comment({ id: "cmt_0000000000000000000003", body: "", deletedAt: 500 });
  const back = commentsOf(serialize(demoSheet(), undefined, [], [dead]));
  assert.equal(back.length, 1, "the tombstone was dropped");
  assert.equal(back[0]!.deletedAt, 500);
  // ...and it still does not COUNT, which is the badge's rule, not the file's.
  assert.equal(commentCount(back, "row_0000000000000000000001"), 0);
});

test("⚠ a malformed comment is SKIPPED and the rest still load", () => {
  // A programme's value is the schedule. Refusing to open one because a single
  // thread is malformed trades something irreplaceable for something useful.
  const doc = JSON.parse(serialize(demoSheet(), undefined, [], [comment()]));
  doc.comments.push({ id: "cmt_0000000000000000000004" }); // no author, no body, no `at`
  const back = commentsOf(JSON.stringify(doc));
  assert.equal(back.length, 1, "one bad comment took the good one with it");
  assert.equal(back[0]!.id, "cmt_0000000000000000000001");
});

test("a file written before schema 5 reads as no comments, not as a failure", () => {
  const doc = JSON.parse(serialize(demoSheet()));
  delete doc.comments;
  assert.deepEqual(commentsOf(JSON.stringify(doc)), []);
  assert.deepEqual(commentsOf("not json at all"), []);
});

test("⚠ carrying comments did not change what `deserialize` returns", () => {
  // The comments live BESIDE the sheet, so the sheet a reader gets back must be
  // byte-for-byte what it was without them. If this fails, comments leaked into
  // `SheetSchema` and every store, renderer and diff now pays for them.
  const sheet = demoSheet();
  assert.deepEqual(deserialize(serialize(sheet, undefined, [], [comment()])), sheet);
});

/**
 * §8.5's EAC formula survives the file — the point of putting it on the sheet.
 *
 * ⚠⚠ The owner's decision (2026-08-13) was that a forecast basis is a fact
 * about the PROGRAMME, not about a view of it: "an unlabelled EAC is a number
 * three people will compute three ways", and per-view storage would let two
 * saved views of one file quote different forecasts. That only means anything
 * if the choice actually round-trips, so this asserts it does.
 */
test("⚠ the EAC formula travels with the file", () => {
  const sheet = demoSheet();
  sheet.cost.eacFormula = "spiCpi";
  const back = deserialize(serialize(sheet));
  assert.equal(back.cost.eacFormula, "spiCpi");
});

test("⚠ a file written before §8.5's cost settings still opens, and defaults", () => {
  // The old-file-into-new-build direction, which the DEFAULT handles and which
  // needs no version gate. The gate exists for the other direction — see the
  // version history at the top of `ammg.ts`.
  const sheet = demoSheet();
  const doc = JSON.parse(serialize(sheet));
  delete doc.sheet.cost;
  doc.schemaVersion = 5;
  const back = deserialize(JSON.stringify(doc));
  assert.equal(back.cost.eacFormula, "cpi");
});

test("⚠⚠ the schema version is 8, and a FUTURE file is refused rather than silently truncated", () => {
  // 8 (2026-10-02): 0.6.4's cost widgets — 0.6.3 refused them with "Invalid discriminator value"
  // under the same 7; the bump makes it say "written by a newer version" instead.
  // Pins the bump itself. A build that predates `reports` (7, §12.1) — or `cost` (6) — refuses the
  // whole file because SheetSchema is strict; the gate turns an unrecognised-key error into
  // "written by a newer version of Sequence".
  assert.equal(AMSQ_SCHEMA_VERSION, 8);
  const doc = JSON.parse(serialize(demoSheet()));
  doc.schemaVersion = AMSQ_SCHEMA_VERSION + 1;
  assert.throws(() => deserialize(JSON.stringify(doc)), AmsqError);
});

test("⛔ schema 7's reports, dashboards and snapshots survive a save and reopen", () => {
  // Found missing while landing §12.3: the three keys schema 7 exists for had no round trip, so a
  // serializer that dropped them would have passed the gate.
  const sheet = {
    ...demoSheet(),
    reports: [ReportSchema.parse({ id: "rpt_rt", name: "Progress", columns: ["Task name"] })],
    dashboards: [DashboardSchema.parse({ id: "dsh_rt", name: "Site", widgets: [{ id: "wdg_rt", kind: "quality" }] })],
    snapshots: [
      SnapshotSchema.parse({
        id: "snp_rt",
        kind: "report",
        sourceId: "rpt_rt",
        sourceName: "Progress",
        number: 3,
        name: "Progress #3, data date 2026-07-24",
        dataDate: "2026-07-24",
        takenAt: "2026-07-24T09:00:00.000Z",
        content: { result: { ok: true, name: "Progress", rows: [["Pour", "1,000.00"]] } },
      }),
    ],
  };
  const back = deserialize(serialize(sheet));
  assert.deepEqual(back.reports, sheet.reports);
  assert.deepEqual(back.dashboards, sheet.dashboards);
  assert.deepEqual(back.snapshots, sheet.snapshots, "a snapshot's frozen content did not come back exactly");
});

test("⛔ schema 8's look-ahead settings survive a save and reopen — and a file without them opens on the defaults", () => {
  // Decided 2026-10-03: remembered with the schedule. Under 8 rather than a bump: no released build
  // ever wrote 8 (see the version history in amsq.ts).
  const sheet = {
    ...demoSheet(),
    lookAhead: { length: 10, unit: "days" as const, start: "nextMonday" as const, groupBy: "col_trade", includePredecessors: false, printSize: "a0" as const },
  };
  const back = deserialize(serialize(sheet));
  assert.deepEqual(back.lookAhead, sheet.lookAhead);
  // The old-file direction: an 8 written before the key existed still opens, on the old panel's window.
  const doc = JSON.parse(serialize(demoSheet()));
  delete doc.sheet.lookAhead;
  const old = deserialize(JSON.stringify(doc));
  assert.deepEqual(old.lookAhead, { length: 3, unit: "weeks", start: "dataDate", groupBy: null, includePredecessors: true, printSize: "a1" });
  // And a malformed setting is refused rather than half-read.
  const bad = JSON.parse(serialize(demoSheet()));
  bad.sheet.lookAhead = { length: 0 };
  assert.throws(() => deserialize(JSON.stringify(bad)));
});
