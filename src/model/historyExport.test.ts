/**
 * §13.4's audit export — "filterable and exportable, which is what an audit or a
 * claim actually needs".
 *
 * ⚠⚠ **The clause names a CLAIM, and that is what most of this file is about.** An
 * export is read by somebody who was not there, months later, often adversarially —
 * so it has to carry its provenance, say what it does not contain, and be inert when
 * opened.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { csvCell, filterHistory, rowAudit, toCsv, type ExportContext } from "./historyExport";
import type { HistoryEntry } from "./history";

const AT = 1_800_000_000_000;

const entry = (over: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id: "h1",
  at: AT,
  // ⚠ A person: the room's `identity#session` is made one where its record is adopted
  // (`historyStore.setRemote`), so no session reaches the export.
  author: "ann@example.test",
  kind: "cell",
  rowId: "row_1",
  columnId: "col_1",
  before: "old",
  after: "new",
  ...over,
});

const ctx = (over: Partial<ExportContext> = {}): ExportContext => ({
  source: "room",
  total: 1,
  sheetName: "Ground floor",
  exportedAt: AT,
  rowNumber: () => 3,
  columnName: () => "Task name",
  ...over,
});

// ── The security one ────────────────────────────────────────────────────────

test("⚠⚠ a value that would EXECUTE in a spreadsheet is made inert", () => {
  // CSV injection. An audit export is the worst carrier for it: a document produced
  // specifically to be opened by somebody else, on another machine, in a spreadsheet.
  for (const nasty of ["=1+1", "+1", "-1", "@SUM(A1)", "=HYPERLINK(\"http://x\",\"click\")", "=cmd|'/c calc'!A1"]) {
    const out = csvCell(nasty);
    assert.equal(out.startsWith(`"'`), true, `not neutralised: ${out}`);
  }
  // ⚠ And the VALUE is still readable — prefixed, not stripped. A programme
  // legitimately holds `-5d` for negative float and `=…` for a formula, and an
  // audit that silently altered its own evidence would be worse than one that runs.
  assert.equal(csvCell("-5d"), `"'-5d"`);
  assert.ok(csvCell("-5d").includes("-5d"));
});

test("⚠ an ordinary value is NOT prefixed — the control for the test above", () => {
  assert.equal(csvCell("Excavate"), `"Excavate"`);
  assert.equal(csvCell(5), `"5"`);
  assert.equal(csvCell(null), `""`);
  assert.equal(csvCell(undefined), `""`);
});

test("⚠ a comma, a quote or a newline cannot shift the columns", () => {
  assert.equal(csvCell('Strip formwork, level 2'), `"Strip formwork, level 2"`);
  assert.equal(csvCell('He said "go"'), `"He said ""go"""`);
  assert.equal(csvCell("two\nlines"), `"two\nlines"`);
});

// ── Provenance ──────────────────────────────────────────────────────────────

test("⚠⚠ the export SAYS the author is a claim, not a verified identity", () => {
  // The sentence an auditor most needs and is least likely to be told. Without it a
  // spreadsheet of names reads as proof of who did what.
  const csv = toCsv([entry()], ctx());
  assert.match(csv, /not an identity this\n# system verified|declared by the client/i);
  assert.match(csv, /claim, not as proof/i);
});

test("⚠ a LOCAL export says a colleague's changes are missing", () => {
  // The local log deliberately skips a colleague's edits to avoid misattributing
  // them. An export that did not say so would present a partial record as a whole.
  const local = toCsv([entry()], ctx({ source: "local" }));
  assert.match(local, /THIS MACHINE only/);
  assert.match(local, /colleague's changes are not included/);
  // And a room export says the opposite, so the two are never confusable.
  assert.match(toCsv([entry()], ctx()), /everyone's changes/);
});

test("⚠ the header says how many entries exist BEYOND the export", () => {
  const csv = toCsv([entry()], ctx({ total: 4321 }));
  assert.match(csv, /# Entries: 1 of 4321/);
});

test("⚠ provenance comes FIRST, so it cannot be separated from the data", () => {
  const csv = toCsv([entry()], ctx());
  assert.ok(csv.startsWith("# Amalgative Sequence"), "the header is not first");
  // Comment-prefixed so a spreadsheet shows it as text rather than parsing it.
  for (const line of csv.split("\n").slice(0, 7)) assert.ok(line.startsWith("#"), line);
});

// ── The rows ────────────────────────────────────────────────────────────────

test("an edit exports both values, the row NUMBER and the person", () => {
  const csv = toCsv([entry()], ctx());
  const row = csv.trim().split("\n").at(-1)!;
  assert.match(row, /"edit"/);
  assert.match(row, /"3"/, "the row number is missing");
  assert.match(row, /"Task name"/);
  assert.match(row, /"old"/);
  assert.match(row, /"new"/);
  // ⚠ The person, not the session — the log stores `identity#session`.
  assert.match(row, /"ann@example\.test"/);
});

test("⚠ a DELETED row exports its id, because it no longer has a number", () => {
  // Inventing a number for a row that is gone would misdirect an auditor to
  // whatever row now sits at that position.
  const csv = toCsv([entry({ kind: "rowDelete", columnId: undefined, before: undefined, after: undefined })], ctx({ rowNumber: () => null }));
  const row = csv.trim().split("\n").at(-1)!;
  assert.match(row, /"row deleted"/);
  assert.match(row, /"row_1"/);
});

test("⚠ an unidentified author is named as such, never left blank", () => {
  // A blank cell in an audit reads as missing data. "Nobody was identified" is a
  // fact about the record, and it is different from a name that failed to export.
  const csv = toCsv([entry({ author: null })], ctx({ source: "local" }));
  assert.match(csv, /\(unidentified, on this machine\)/);
});

test("rows come out newest first", () => {
  const csv = toCsv([entry({ id: "a", at: AT }), entry({ id: "b", at: AT + 1000, after: "newest" })], ctx({ total: 2 }));
  const dataRows = csv.trim().split("\n").filter((l) => !l.startsWith("#")).slice(1);
  assert.match(dataRows[0]!, /"newest"/);
});

test("⚠ the file ends with a newline, so concatenated exports do not run together", () => {
  assert.ok(toCsv([entry()], ctx()).endsWith("\n"));
});

// ── Filtering ───────────────────────────────────────────────────────────────

test("§13.4 — the log is filterable on every axis a claim is argued along", () => {
  const entries = [
    entry({ id: "a", at: 100, rowId: "r1", columnId: "c1", author: "ann" }),
    entry({ id: "b", at: 200, rowId: "r2", columnId: "c1", author: "bob" }),
    entry({ id: "c", at: 300, rowId: "r1", columnId: "c2", author: "ann" }),
    entry({ id: "d", at: 400, rowId: "r3", columnId: "c3", author: "ann#site2" }),
  ];
  assert.deepEqual(filterHistory(entries, { rowId: "r1" }).map((e) => e.id), ["a", "c"]);
  assert.deepEqual(filterHistory(entries, { columnId: "c1" }).map((e) => e.id), ["a", "b"]);
  assert.deepEqual(filterHistory(entries, { from: 150, to: 250 }).map((e) => e.id), ["b"]);
  // ⚠ Author matches the person WHOLE — the room's sessions were dropped on the way in, and an
  // identity holding a `#` is somebody else, not "ann" (0.6.6).
  assert.deepEqual(filterHistory(entries, { author: "ann" }).map((e) => e.id), ["a", "c"]);
  assert.deepEqual(filterHistory(entries, { author: "ann#site2" }).map((e) => e.id), ["d"]);
});

test("⚠ the Who column writes an identity holding a `#` whole — ann#site2, not ann (0.6.6)", () => {
  const csv = toCsv([entry({ author: "ann#site2" })], ctx({ source: "local" }));
  assert.match(csv, /,"ann#site2"\n$/, `the Who column cut the identity: ${csv.slice(-40)}`);
});

test("filters combine, and an empty filter keeps everything", () => {
  const entries = [entry({ id: "a", rowId: "r1", at: 100 }), entry({ id: "b", rowId: "r1", at: 900 })];
  assert.deepEqual(filterHistory(entries, { rowId: "r1", from: 500 }).map((e) => e.id), ["b"]);
  assert.equal(filterHistory(entries, {}).length, 2);
});

test("rowAudit is one row's history, newest first", () => {
  const entries = [entry({ id: "a", at: 100 }), entry({ id: "b", at: 300 }), entry({ id: "c", rowId: "other" })];
  assert.deepEqual(rowAudit(entries, "row_1").map((e) => e.id), ["b", "a"]);
});

test("⚠⚠ filterHistory narrows by KIND — the panel's picker must scope the export", () => {
  /**
   * The History panel filtered by kind and the export could not, so narrowing to
   * "sheet and permissions" and exporting returned everything — a control that
   * appears to scope the file and does not.
   */
  const es: HistoryEntry[] = [
    { id: "1", at: 1, author: null, kind: "cell", rowId: "r1", columnId: "c1" },
    { id: "2", at: 2, author: null, kind: "structure", summary: "Column retyped" },
    { id: "3", at: 3, author: null, kind: "row", rowId: "r2" },
  ];
  assert.deepEqual(filterHistory(es, { kind: "structure" }).map((e) => e.id), ["2"]);
  assert.deepEqual(filterHistory(es, { kind: "cell" }).map((e) => e.id), ["1"]);
  assert.equal(filterHistory(es, {}).length, 3, "no kind means every kind");
});

test("⚠ kind composes with the other axes rather than replacing them", () => {
  const es: HistoryEntry[] = [
    { id: "1", at: 1, author: "ann@x", kind: "structure", summary: "a" },
    { id: "2", at: 2, author: "bob@x", kind: "structure", summary: "b" },
  ];
  assert.deepEqual(
    filterHistory(es, { kind: "structure", author: "ann@x" }).map((e) => e.id),
    ["1"],
  );
});

test("⚠⚠ the header states the FILTER — a slice must not read as a whole record", () => {
  /**
   * `history.export`'s description promises "the window it covers" and the
   * header did not say it. "Entries: 1 of 1" is true of a filtered export and
   * tells an auditor nothing about the filter, so they cannot tell a whole log
   * from a slice — for a document produced specifically to be argued from, that
   * is the difference that matters.
   */
  const es: HistoryEntry[] = [
    { id: "1", at: Date.parse("2026-03-05T10:00:00Z"), author: null, kind: "structure", summary: "x" },
  ];
  const csv = toCsv(es, {
    source: "local",
    total: 1,
    sheetName: "S",
    exportedAt: 0,
    filter: { kind: "structure", from: Date.parse("2026-03-01T00:00:00Z") },
  });
  const line = csv.split("\n").find((l) => l.startsWith("# Filter:"))!;
  assert.match(line, /kind "structure"/);
  assert.match(line, /2026-03-01/);
});

test("⚠ an UNFILTERED export says so rather than staying silent", () => {
  const csv = toCsv([], { source: "local", total: 0, sheetName: "S", exportedAt: 0 });
  const line = csv.split("\n").find((l) => l.startsWith("# Filter:"))!;
  assert.match(line, /none — this is the whole record/);
});

test("⚠ an open-ended range names the open end rather than leaving it blank", () => {
  const csv = toCsv([], {
    source: "local",
    total: 0,
    sheetName: "S",
    exportedAt: 0,
    filter: { to: Date.parse("2026-03-05T23:59:59.999Z") },
  });
  const line = csv.split("\n").find((l) => l.startsWith("# Filter:"))!;
  assert.match(line, /the beginning/);
  assert.match(line, /2026-03-05/);
});

/**
 * ⛔⛔ **THE DATE RANGE IS INCLUSIVE AT BOTH ENDS, AND NOTHING SAT ON EITHER.**
 * `e.at < f.from` and `e.at > f.to` exclude only what falls OUTSIDE the range, so
 * an entry stamped exactly at `from` or exactly at `to` is IN it. ⚠ For an audit
 * export that is the whole point of a range: somebody asks for a day, and the
 * events at its first and last instant belong to that day. Each end needs its own
 * assertion — one inclusive end and one exclusive end passes any test that only
 * checks the middle.
 */
test("⚠⚠ §13.4 — a date range includes the entries exactly ON its ends", () => {
  const at = (n: number) => entry({ id: `h${n}`, at: n });
  const all = [at(100), at(200), at(300)];
  assert.deepEqual(
    filterHistory(all, { from: 100, to: 300 }).map((e) => e.at),
    [100, 200, 300],
    "an entry exactly on a range end was excluded",
  );
  assert.deepEqual(filterHistory(all, { from: 200 }).map((e) => e.at), [200, 300], "the `from` end is exclusive");
  assert.deepEqual(filterHistory(all, { to: 200 }).map((e) => e.at), [100, 200], "the `to` end is exclusive");
  // The controls: a range that genuinely excludes still does.
  assert.deepEqual(filterHistory(all, { from: 101, to: 299 }).map((e) => e.at), [200]);
});

/* ── the whole export, byte for byte ───────────────────────────────────────── */

/**
 * ⛔⛔ **NOTHING PINNED THE EXPORTED FILE UNTIL 2026-09-09.** `tools/formatter-audit.mjs` found
 * `toCsv` asserted only LOOSELY: every test above matches ONE line of the header with a regex, so
 * the individual sentences are policed and **the document is not**. Nothing noticed the ORDER of
 * the header lines, the column heading row, or a line quietly disappearing from between two that
 * are checked.
 *
 * ⚠⚠ **THIS ARTEFACT LEAVES THE BUILDING.** §13.4's activity log is produced specifically to be
 * opened by somebody else, on another machine, as evidence — the same reason `csvCell` neutralises
 * formulae above. **Its provenance header is the whole of its trustworthiness**, and the most
 * important line in it is a WARNING that the "who" is a claim rather than a verified identity. A
 * header line can be lost in a refactor without any single-line regex noticing that the LINE ABOVE
 * it moved.
 *
 * ⚠ Deterministic because `exportedAt` and every entry `at` are injected — asserted below in its
 * own right, with a known negative, because the golden is worthless if the export ignores them.
 *
 * ▶ When this fails and the change was deliberate, read the diff, then regenerate rather than
 * patching the literal by hand.
 */
const DEMO_HISTORY_CSV = [
  "# Amalgative Sequence — activity log",
  "# Sheet: Ground floor",
  "# Exported: 2027-01-15T08:00:00.000Z",
  "# Source: the collaboration room — everyone's changes, as the server recorded them",
  "# Entries: 1 of 1 held by that source",
  "# Filter: none — this is the whole record held by that source",
  "# WARNING: the \"who\" is a name declared by the client, not an identity this",
  "# system verified. Treat it as a claim, not as proof.",
  "\"When\",\"Change\",\"Row\",\"Column\",\"Before\",\"After\",\"Who\"",
  "\"2027-01-15T08:00:00.000Z\",\"edit\",\"3\",\"Task name\",\"old\",\"new\",\"ann@example.test\"",
  "",
].join("\n");

test("⛔⛔ the exported activity log is byte-for-byte what it was — the WHOLE document", () => {
  assert.equal(
    toCsv([entry()], ctx()),
    DEMO_HISTORY_CSV,
    "the §13.4 activity-log export changed. Read the diff: if deliberate, regenerate this golden; " +
      "if not, this is a silent drift in a document produced to be read as evidence.",
  );
});

test("⚠ the activity-log export is DETERMINISTIC — the golden above is worthless if it is not", () => {
  assert.equal(toCsv([entry()], ctx()), toCsv([entry()], ctx()), "two exports of the same log differ");

  // ⛔ KNOWN NEGATIVE: a comparison that cannot fail proves nothing. Move the injected clock and
  // the bytes must move, or the equality above is vacuous.
  assert.notEqual(
    toCsv([entry()], ctx()),
    toCsv([entry()], ctx({ exportedAt: AT + 86_400_000 })),
    "the export ignored its injected exportedAt — then the equality above proves nothing",
  );
});
