/**
 * §13.4's activity log, prepared for the screen.
 *
 * ⚠⚠ The case that matters is `structure`. Those entries have been recorded
 * since §13.4's store landed — by sheet diffs, by §14's permission changes and
 * by comments — and **nothing rendered one**, because a `structure` entry
 * carries no `rowId` and the only surface filtered by `rowId`. Correct at the
 * row level, which is precisely what hid the sheet level.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  authorsIn,
  inRange,
  matchesAuthor,
  parseDateRange,
  byKind,
  countsByKind,
  describeAuthor,
  describeEntry,
  newestFirst,
} from "./activityLog";
import type { HistoryEntry } from "../../model/history";
import { useHistoryStore } from "../../state/historyStore";

const entry = (over: Partial<HistoryEntry> & { id: string }): HistoryEntry => ({
  at: 1_000,
  author: null,
  kind: "cell",
  ...over,
});

/** The room's record as the panel receives it: through `setRemote`, in the order given. */
function useHistoryRoom(authors: { author: string }[]): HistoryEntry[] {
  useHistoryStore.getState().setRemote(
    "sht_1",
    authors.map((a, i) => entry({ id: `srv_${i}`, at: 1_000 + i, author: a.author })),
    authors.length,
  );
  const held = useHistoryStore.getState().remote!.entries;
  useHistoryStore.getState().clearRemote();
  return held;
}

const names = {
  rowNumber: (rowId: string) => (rowId === "gone" ? null : 3),
  columnName: (columnId: string) => (columnId === "c1" ? "Duration" : columnId),
};

test("newest first, with a stable tie-break", () => {
  const out = newestFirst([
    entry({ id: "a", at: 1 }),
    entry({ id: "c", at: 3 }),
    entry({ id: "b", at: 3 }),
  ]);
  assert.deepEqual(out.map((e) => e.id), ["c", "b", "a"]);
});

test("⚠ sorting does not mutate the caller's array", () => {
  const input = [entry({ id: "a", at: 1 }), entry({ id: "b", at: 2 })];
  newestFirst(input);
  assert.deepEqual(input.map((e) => e.id), ["a", "b"]);
});

test("⚠⚠ a STRUCTURE entry survives filtering and describes itself", () => {
  // The whole point of the panel: these were recorded and unreadable.
  const e = entry({ id: "s", kind: "structure", summary: "Column 'Budget' retyped to currency" });
  assert.deepEqual(byKind([e], "structure"), [e]);
  assert.deepEqual(byKind([e], "all"), [e]);
  assert.equal(describeEntry(e, names), "Column 'Budget' retyped to currency");
});

test("⚠ a structure entry with no summary still says something", () => {
  assert.equal(describeEntry(entry({ id: "s", kind: "structure" }), names), "A structural change");
});

test("⚠ a structure entry is NOT attached to a row — it has no rowId to match", () => {
  // Inventing a placeholder id would file every structural change under one
  // unlucky row, which `history.ts` warns about directly.
  assert.equal(entry({ id: "s", kind: "structure" }).rowId, undefined);
});

test("byKind narrows to one kind and 'all' keeps everything", () => {
  const es = [
    entry({ id: "1", kind: "cell" }),
    entry({ id: "2", kind: "row" }),
    entry({ id: "3", kind: "rowDelete" }),
    entry({ id: "4", kind: "structure" }),
  ];
  assert.equal(byKind(es, "all").length, 4);
  assert.equal(byKind(es, "cell").length, 1);
  assert.equal(byKind(es, "structure").length, 1);
});

test("counts cover every kind, including the ones with none", () => {
  const c = countsByKind([entry({ id: "1", kind: "cell" }), entry({ id: "2", kind: "cell" })]);
  assert.deepEqual(c, { cell: 2, row: 0, rowDelete: 0, structure: 0 });
});

test("⚠⚠ a null author is NOT offered as a person", () => {
  // `history.ts`: it "is not 'unknown user'; it is a change made on this machine
  // by whoever was at it". Listing it would invent somebody.
  const es = [
    entry({ id: "1", author: null }),
    entry({ id: "2", author: "ann@x" }),
    entry({ id: "3", author: "bob@x" }),
    entry({ id: "4", author: "ann@x" }),
  ];
  assert.deepEqual(authorsIn(es), ["ann@x", "bob@x"]);
});

test("a null author reads as the machine, never as a name", () => {
  assert.equal(describeAuthor(entry({ id: "1", author: null })), "on this machine");
  assert.equal(describeAuthor(entry({ id: "2", author: "ann@x" })), "ann@x");
});

test("a cell entry names the column, the row and both sides", () => {
  const e = entry({ id: "1", kind: "cell", rowId: "r1", columnId: "c1", before: "5d", after: "8d" });
  assert.equal(describeEntry(e, names), "Duration on row 3: 5d → 8d");
});

test("⚠ an empty side reads as a dash, not as blank", () => {
  const e = entry({ id: "1", kind: "cell", rowId: "r1", columnId: "c1", before: "", after: "8d" });
  assert.equal(describeEntry(e, names), "Duration on row 3: — → 8d");
});

test("⚠⚠ a DELETED row keeps its id rather than borrowing a number", () => {
  // `history.export` makes the same choice: inventing a number points an auditor
  // at whatever sits in that position now.
  const e = entry({ id: "1", kind: "rowDelete", rowId: "gone" });
  assert.equal(describeEntry(e, names), "Deleted row gone (deleted)");
});

test("row added and deleted read differently", () => {
  assert.match(describeEntry(entry({ id: "1", kind: "row", rowId: "r1" }), names), /^Added row 3$/);
  assert.match(
    describeEntry(entry({ id: "2", kind: "rowDelete", rowId: "r1" }), names),
    /^Deleted row 3$/,
  );
});

test("⚠⚠ authors are listed by PERSON — the room's sessions were dropped on the way in", () => {
  // The room records `identity#session`; `historyStore.setRemote` makes each a person once
  // (`personOfRoomAuthor`), so a room log reaches here as people and the picker lists each once.
  const room = useHistoryRoom([
    { author: "ann@x#a1b2" },
    { author: "ann@x#c3d4" },
    { author: "bob@x#e5f6" },
  ]);
  assert.deepEqual(authorsIn(room), ["ann@x", "bob@x"]);
  assert.equal(matchesAuthor(room[0]!, "ann@x"), true);
  assert.equal(matchesAuthor(room[1]!, "ann@x"), true);
  assert.equal(matchesAuthor(room[2]!, "ann@x"), false);
});

test("⚠⚠ an identity holding a `#` is ONE person, shown whole — in the room's log and in this machine's", () => {
  // This machine's log stores the identity as set; cutting it at a `#` named somebody else (0.6.6).
  const local = [
    entry({ id: "1", author: "ann#site2" }),
    entry({ id: "2", author: "ann" }),
    entry({ id: "3", author: "Automation · Pour #2" }),
  ];
  assert.deepEqual(authorsIn(local), ["Automation · Pour #2", "ann", "ann#site2"]);
  assert.equal(describeAuthor(local[0]!), "ann#site2");
  assert.equal(matchesAuthor(local[0]!, "ann#site2"), true);
  assert.equal(matchesAuthor(local[0]!, "ann"), false, "ann#site2's change filed under ann");
  // The room's author for the same person is `ann#site2#<session>`: the same person on the way in.
  const room = useHistoryRoom([{ author: "ann#site2#a1b2c3d4" }]);
  assert.deepEqual(authorsIn(room), ["ann#site2"]);
  assert.equal(describeAuthor(room[0]!), "ann#site2");
});

// ── §19's audit export over a date range ─────────────────────────────────────

const ms = (iso: string) => Date.parse(iso);

test("⚠⚠ the TO bound covers the WHOLE named day, not its midnight", () => {
  /**
   * The off-by-one that matters most here. `filterHistory` compares inclusively,
   * so a `to` of midnight excludes everything that happened ON the day the
   * auditor asked for — silently, leaving a plausible shorter list.
   */
  const r = parseDateRange("", "2026-03-05");
  assert.ok(r.ok);
  if (!r.ok) return;

  const lateThatDay = { id: "1", at: ms("2026-03-05T23:59:59.000Z"), author: null, kind: "cell" as const };
  const nextDay = { id: "2", at: ms("2026-03-06T00:00:00.000Z"), author: null, kind: "cell" as const };
  assert.equal(inRange(lateThatDay, r), true, "the last minute of the 5th was excluded");
  assert.equal(inRange(nextDay, r), false, "the 6th leaked in");
});

test("⚠ the FROM bound starts at the beginning of its day", () => {
  const r = parseDateRange("2026-03-05", "");
  assert.ok(r.ok);
  if (!r.ok) return;
  const firstMoment = { id: "1", at: ms("2026-03-05T00:00:00.000Z"), author: null, kind: "cell" as const };
  const dayBefore = { id: "2", at: ms("2026-03-04T23:59:59.999Z"), author: null, kind: "cell" as const };
  assert.equal(inRange(firstMoment, r), true);
  assert.equal(inRange(dayBefore, r), false);
});

test("⚠ a single-day range covers exactly that day", () => {
  const r = parseDateRange("2026-03-05", "2026-03-05");
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(inRange({ id: "1", at: ms("2026-03-05T12:00:00Z"), author: null, kind: "cell" }, r), true);
  assert.equal(inRange({ id: "2", at: ms("2026-03-04T12:00:00Z"), author: null, kind: "cell" }, r), false);
  assert.equal(inRange({ id: "3", at: ms("2026-03-06T12:00:00Z"), author: null, kind: "cell" }, r), false);
});

test("⚠ parsed as UTC, so two people exporting the same range get the same file", () => {
  const r = parseDateRange("2026-03-05", "");
  assert.ok(r.ok && r.from === Date.parse("2026-03-05T00:00:00Z"));
});

test("both boxes blank means no bound at all", () => {
  const r = parseDateRange("", "");
  assert.deepEqual(r, { ok: true });
});

test("⚠ a malformed date is refused, naming which box", () => {
  assert.match((parseDateRange("5 March", "") as { reason: string }).reason, /From/);
  assert.match((parseDateRange("", "soon") as { reason: string }).reason, /To/);
});

test("⚠⚠ a range that ends before it starts is refused", () => {
  const r = parseDateRange("2026-03-06", "2026-03-05");
  assert.equal(r.ok, false);
  assert.match((r as { reason: string }).reason, /ends before it starts/);
});

test("⚠ an impossible date is refused rather than silently rolling over", () => {
  // `Date.parse("2026-02-31T00:00:00Z")` is NaN rather than 3 March.
  assert.equal(parseDateRange("2026-02-31", "").ok, false);
});

test("⛔⛔ the TO bound includes its very last millisecond, not 999 short of it", () => {
  /**
   * ⚠⚠ **THE TEST ABOVE NAMES THIS OFF-BY-ONE AND THEN STOPS 999ms SHORT OF
   * IT.** `parseDateRange` sets `to = midnight + DAY_MS - 1` — `23:59:59.999` —
   * and the existing fixture asserts an entry at **`23:59:59.000`**. Under
   * `entry.at >= range.to` that entry is still inside the range, so the mutant
   * survives and the assertion passes. **Only the final millisecond separates
   * the two readings, and nothing used it.**
   *
   * ⚠⚠ **Its docblock had the concern exactly right** — *"a `to` of midnight
   * excludes everything that happened ON the day the auditor asked for —
   * silently, leaving a plausible shorter list"* — which is what makes this
   * worth writing down rather than merely fixing: **the test knew what it was
   * guarding and landed just outside it.** That is the same shape as
   * `coerce.test.ts` asserting 0 and 5 against `min: 1` and never 1, and as
   * `regions.test.ts` covering the legend's guard and not its twin's. Three
   * instances in one day.
   *
   * ⛔ §19's audit export is *"the full activity log over a date range"*. An
   * entry at the last millisecond of the last day is exactly the one a dispute
   * turns on, and dropping it leaves a shorter list that still looks complete.
   */
  const r = parseDateRange("", "2026-03-05");
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.to, ms("2026-03-05T00:00:00.000Z") + 86_400_000 - 1, "the bound is not the day's last millisecond");

  const at = (t: string) => ({ id: "x", at: ms(t), author: null, kind: "cell" as const });
  assert.equal(inRange(at("2026-03-05T23:59:59.999Z"), r), true, "the day's LAST millisecond was excluded");
  // The control, one millisecond later: the next day must still not leak in.
  assert.equal(inRange(at("2026-03-06T00:00:00.000Z"), r), false, "the 6th leaked in");
});

test("⚠ a single-day range is valid, and `to < from` cannot fire on one", () => {
  /**
   * ⚠⚠ **`to < from` mutated to `to <= from` SURVIVES, and it is EQUIVALENT
   * rather than untested.** `from` is always a midnight and `to` is always
   * `midnight + DAY_MS - 1`, so `from === to` is unreachable: the two readings
   * can never disagree. **Proved here rather than asserted**, because an
   * equivalent mutant is a fact about the code and a fact needs a proof.
   *
   * ⛔ It stays `<` anyway. The day somebody makes `to` a midnight — an
   * exclusive end, which is what ICS does two modules away — `<=` would reject
   * a legitimate single-day range with "The range ends before it starts."
   */
  const same = parseDateRange("2026-03-05", "2026-03-05");
  assert.equal(same.ok, true, "a one-day range was refused");
  if (!same.ok) return;
  assert.ok(same.from !== undefined && same.to !== undefined && same.to > same.from);
  // The gap between them is the whole day less a millisecond, and it is never 0.
  assert.equal(same.to! - same.from!, 86_400_000 - 1);
  // The control: a genuinely backwards range is still refused.
  assert.equal(parseDateRange("2026-03-06", "2026-03-05").ok, false);
});
