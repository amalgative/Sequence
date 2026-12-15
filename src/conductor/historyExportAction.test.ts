/**
 * §13.4's `history.export` — WHICH log it exports, and whether the rows and
 * columns in the file name the right things.
 *
 * ⚠⚠ **Eight survivors in one action, and every one of them produces a file that
 * LOOKS right.** The source guard picks between the room's record and this
 * machine's; the row numbers and column names are resolved by lookup. A wrong
 * answer here is not a crash — it is a CSV somebody argues from, with an
 * auditor's row number pointing at whatever sits there now.
 *
 * ⚠ The two logs are never merged, so the export has to pick one AND say which.
 * That makes the source guard a two-identity guard: live-with-a-room,
 * live-without-one, and not-live are three different fixtures, and any one alone
 * leaves two of its three mutants untouched.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useHistoryStore } from "../state/historyStore";
import { useCollabStore } from "../state/collabStore";
import { demoSheet } from "../model/factory";
import type { HistoryEntry } from "../model/history";

const AT = 1_760_000_000_000;

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as T;
};

/** The sheet's third row and its Owner column — neither of them first. */
function fixture() {
  const sheet = demoSheet();
  useSheetStore.getState().setSheet(sheet);
  const row = sheet.rows[2];
  const owner = sheet.columns.find((c) => c.name === "Owner")!;
  const local: HistoryEntry[] = [
    { id: "h1", at: AT, author: "ann@x", kind: "cell", rowId: String(row.id), columnId: String(owner.id), before: "A", after: "B" },
  ];
  useHistoryStore.setState({ entries: local, fileTotal: 99, remote: null });
  useCollabStore.setState({ status: "idle" });
  return { rowId: String(row.id), ownerId: String(owner.id) };
}

/** The data rows, split into cells with `csvCell`'s quoting undone. */
const dataCells = (csv: string): string[][] =>
  csv
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .slice(1)
    .map((l) => (l.match(/"([^"]*)"/g) ?? []).map((c) => c.slice(1, -1)));

// ---------------------------------------------------------------------------
// Which log, and how much of it.
// ---------------------------------------------------------------------------

test("⛔⛔ NOT LIVE exports THIS MACHINE's log and labels it local", async () => {
  fixture();
  const r = ok<{ source: string; csv: string }>(await conductor.dispatch("history.export", {}));
  assert.equal(r.source, "local");
  assert.match(r.csv, /THIS MACHINE only/, "the file does not say whose record it is");
});

test("⛔⛔ LIVE but with NO room record still exports the local log", async () => {
  // ⚠⚠ The case that separates `&&` from `||`. Under `||` this reads the room's
  // record — `h.remote!.entries` — which is null, so the export does not merely
  // mislabel itself, it throws.
  fixture();
  useCollabStore.setState({ status: "live" });
  const r = ok<{ source: string }>(await conductor.dispatch("history.export", {}));
  assert.equal(r.source, "local", "a live session with no room record claimed to export the room's");
});

test("⛔⛔ LIVE with a room record exports the ROOM's, and says so", async () => {
  const { rowId, ownerId } = fixture();
  useCollabStore.setState({ status: "live" });
  useHistoryStore.setState({
    remote: {
      sheetId: "s1",
      total: 7,
      entries: [{ id: "r1", at: AT, author: "bob@x", kind: "cell", rowId, columnId: ownerId, before: "X", after: "Y" }],
    },
  });

  const r = ok<{ source: string; of: number; csv: string }>(await conductor.dispatch("history.export", {}));
  assert.equal(r.source, "room", "a live session with a room record exported the local log");
  assert.equal(r.of, 7, "the room's total was not carried");
  assert.match(r.csv, /collaboration room/, "the file does not say whose record it is");
  assert.match(r.csv, /Y/, "the room's entry is not in the file");
});

test("⛔⛔ the local total is the LARGER of the file's count and what is loaded", async () => {
  // ⚠ `Math.max(h.fileTotal, h.entries.length)` — "a file may hold more than it
  // hands back". `Math.min` reports the loaded window as the whole record, so a
  // log trimmed for display exports as though nothing else exists.
  fixture(); // fileTotal 99, one entry loaded
  const r = ok<{ of: number; entries: number }>(await conductor.dispatch("history.export", {}));
  assert.equal(r.entries, 1, "control: exactly one entry is loaded");
  assert.equal(r.of, 99, "the export reported the loaded window as the whole record");
});

// ---------------------------------------------------------------------------
// §1.4's row number, and the column name.
// ---------------------------------------------------------------------------

test("⛔⛔ a row is numbered by ITS OWN position, from one", async () => {
  // Three mutants meet on this line: the lookup can be inverted (numbering by
  // the first row that does NOT match), the offset can become `+ 2`, and the
  // `-1` test can be inverted so a found row reports as missing. All three
  // produce a plausible number in a column an auditor reads as authoritative.
  const { rowId } = fixture();
  const r = ok<{ csv: string }>(await conductor.dispatch("history.export", {}));
  const cells = dataCells(r.csv)[0];

  assert.equal(cells[2], "3", `the third row was numbered ${cells[2]}`);
  assert.notEqual(cells[2], rowId, "the row was reported by id, as though it had been deleted");
});

test("⛔⛔ a DELETED row keeps its id and gets NO number", async () => {
  // The other side of the `-1` test: "a deleted row has no number, and inventing
  // one points an auditor at whatever sits there now". Inverted, it reports `0`.
  const { ownerId } = fixture();
  useHistoryStore.setState({
    entries: [{ id: "h2", at: AT, author: "ann@x", kind: "cell", rowId: "row_deleted", columnId: ownerId, before: "A", after: "B" }],
  });
  const r = ok<{ csv: string }>(await conductor.dispatch("history.export", {}));
  const cells = dataCells(r.csv)[0];

  assert.equal(cells[2], "row_deleted", `a deleted row was numbered ${cells[2]}`);
  assert.notEqual(cells[2], "0", "a deleted row was given row number zero");
});

test("⛔⛔ a column is named by ITS OWN id, not by a neighbour's", async () => {
  // `columns.find((c) => c.id === columnId)?.name`. Inverted it returns the first
  // column whose id DIFFERS — so every edit in the file is attributed to the
  // wrong column, with a real column's name.
  fixture();
  const r = ok<{ csv: string }>(await conductor.dispatch("history.export", {}));
  const cells = dataCells(r.csv)[0];
  assert.equal(cells[3], "Owner", `the edit was attributed to the ${cells[3]} column`);
});

// ---------------------------------------------------------------------------
// 0.6.6 — an identity holding a `#` is exported whole, from either log.
// ---------------------------------------------------------------------------

test("⛔⛔ this machine's log names ann#site2 WHOLE — not ann, who is somebody else", async () => {
  // Recorded while not connected, this log stores the identity as set (the shell's recorder).
  const { rowId, ownerId } = fixture();
  useHistoryStore.setState({
    entries: [{ id: "h3", at: AT, author: "ann#site2", kind: "cell", rowId, columnId: ownerId, before: "A", after: "B" }],
  });
  const r = ok<{ csv: string }>(await conductor.dispatch("history.export", {}));
  assert.equal(dataCells(r.csv)[0][6], "ann#site2", "the Who column cut the identity at its #");
  const asAnn = ok<{ entries: number }>(await conductor.dispatch("history.export", { author: "ann" }));
  assert.equal(asAnn.entries, 0, "ann#site2's change was filed under ann");
  const asSite2 = ok<{ entries: number }>(await conductor.dispatch("history.export", { author: "ann#site2" }));
  assert.equal(asSite2.entries, 1);
});

test("⛔ a recoverable row says WHO deleted it whole — ann#site2, not ann", async () => {
  fixture();
  useHistoryStore.setState({
    entries: [{ id: "h_del", at: AT, author: "ann#site2", kind: "rowDelete", rowId: "row_gone_site2", before: { c: 1 } as never }],
  });
  const r = ok<{ rows: { rowId: string; deletedBy: string | null }[] }>(await conductor.dispatch("history.recoverable", {}));
  assert.deepEqual(r.rows.map((x) => [x.rowId, x.deletedBy]), [["row_gone_site2", "ann#site2"]]);
});

test("⛔ an OLDER saved entry reads as it was written — the file's log is this machine's", async () => {
  const { rowId, ownerId } = fixture();
  // What a file saved before 0.6.6 hands back: the same shape, the identity as set.
  useHistoryStore.getState().load(
    [{ id: "h_old", at: AT, author: "ann#site2", kind: "cell", rowId, columnId: ownerId, before: "A", after: "B" }],
    1,
    AT,
  );
  const r = ok<{ csv: string }>(await conductor.dispatch("history.export", {}));
  assert.equal(dataCells(r.csv)[0][6], "ann#site2");
});

test("⛔⛔ the ROOM's ann#site2#<session> is exported as ann#site2 — the session dropped, the identity whole", async () => {
  const { rowId, ownerId } = fixture();
  useCollabStore.setState({ status: "live" });
  // Through `setRemote`, the way the room's reply arrives (`collabStore`'s `onHistory`).
  useHistoryStore.getState().setRemote(
    "s1",
    [
      { id: "r2", at: AT, author: "ann#site2#a1b2c3d4", kind: "cell", rowId, columnId: ownerId, before: "X", after: "Y" },
      { id: "r3", at: AT + 1, author: "ann#site2#0f0f0f0f", kind: "cell", rowId, columnId: ownerId, before: "Y", after: "Z" },
    ],
    2,
  );
  try {
    const r = ok<{ source: string; csv: string }>(await conductor.dispatch("history.export", { author: "ann#site2" }));
    assert.equal(r.source, "room", "control: the room's record was exported");
    assert.deepEqual(dataCells(r.csv).map((c) => c[6]), ["ann#site2", "ann#site2"], "both sessions, one person");
  } finally {
    useHistoryStore.getState().clearRemote();
    useCollabStore.setState({ status: "idle" });
  }
});
