/**
 * The sheet sync client — `spec.md` §13.3.
 *
 * The claim under test is narrow and specific: **a person's value is never lost
 * without them being told, by name, with a way to put it back.** So most of what
 * follows is about the loser rather than the winner, and several tests exist to
 * prove the detection cannot be fooled by an ordering the room can actually
 * produce.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { SheetSyncClient, type Conflict } from "./client";
import { beats } from "./lww";
import type { CellOp, SheetOp } from "../model/wire";

const SHEET = "sht_1";

function client(author = "me") {
  const sent: SheetOp[] = [];
  const applied: SheetOp[] = [];
  const c = new SheetSyncClient({
    author,
    send: (ops) => sent.push(...ops),
    apply: (op) => applied.push(op),
  });
  return { c, sent, applied };
}

/** A remote cell write, as the room would fan it out. */
const remote = (rowId: string, columnId: string, value: unknown, ts: number, author = "them"): CellOp => ({
  kind: "cell",
  sheetId: SHEET,
  rowId,
  columnId,
  value: value as CellOp["value"],
  ts,
  author,
});

// ---------------------------------------------------------------------------
// The order, which must match the server's exactly
// ---------------------------------------------------------------------------

test("⚠ `beats` is the server's rule, tie-break included", () => {
  // Duplicated from sync-core rather than shared (`plan.md` A14). If the two ever
  // disagree the client shows one value and the room holds another, with NEITHER
  // able to detect it — each is correct by its own rule. So it is asserted here
  // rather than assumed.
  assert.equal(beats({ ts: 2, author: "a" }, { ts: 1, author: "z" }), true, "ts dominates");
  assert.equal(beats({ ts: 1, author: "z" }, { ts: 1, author: "a" }), true, "…then author");
  assert.equal(beats({ ts: 1, author: "a" }, { ts: 1, author: "z" }), false);
  assert.equal(beats({ ts: 1, author: "a" }, { ts: 1, author: "a" }), false, "nothing beats itself");
});

// ---------------------------------------------------------------------------
// Producing ops
// ---------------------------------------------------------------------------

test("a local edit is stamped, sent, and monotonic", () => {
  const { c, sent } = client();
  const a = c.localCell(SHEET, "row_1", "col_1", "Excavate");
  const b = c.localCell(SHEET, "row_1", "col_2", "5d");
  assert.equal(sent.length, 2);
  assert.equal(a.author, "me");
  assert.ok(b.ts > a.ts, "the clock did not advance");
});

test("⚠ the clock observes an incoming op, so the next local write WINS", () => {
  // The failure this guards is silent: a client that ticked without observing
  // stamps its next write behind state it can already see, loses a race it should
  // have won, and the person watches their edit vanish with nothing said.
  const { c } = client();
  c.receive([remote("row_1", "col_1", "theirs", 500)]);
  const mine = c.localCell(SHEET, "row_1", "col_1", "mine");
  assert.ok(mine.ts > 500, `local write stamped at ${mine.ts}, behind the op it followed`);
});

test("⚠ a STALE op observes the clock too", () => {
  // It came from the room, so it is in this client's causal past whether or not it
  // won anything here. Observing only the winners is the same silent bug by a
  // narrower route.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine"); // ts 1
  const res = c.receive([remote("row_1", "col_1", "old", 900, "aaa")]);
  assert.equal(res.applied.length, 1, "ts 900 beats ts 1 — this is not the stale case");
  const res2 = c.receive([remote("row_1", "col_1", "older", 5, "aaa")]);
  assert.equal(res2.stale.length, 1);
  assert.ok(c.localCell(SHEET, "row_1", "col_9", "x").ts > 900);
});

// ---------------------------------------------------------------------------
// Consuming ops — live cells
// ---------------------------------------------------------------------------

test("a winning remote op is applied; a stale one is reported, not dropped", () => {
  // The control for everything below: the client must be capable of BOTH answers.
  const { c, applied } = client();
  const win = c.receive([remote("row_1", "col_1", "first", 10)]);
  assert.deepEqual(win.applied.length, 1);
  assert.deepEqual(win.stale, []);
  const lose = c.receive([remote("row_1", "col_1", "older", 5, "aaa")]);
  assert.deepEqual(lose.applied, []);
  assert.equal(lose.stale.length, 1, "a reconnect replay must be reported, not swallowed");
  assert.equal(applied.length, 1, "the stale op reached local state");
});

test("§13.3 — edits to DIFFERENT cells of one row both apply, and conflict with nothing", () => {
  const { c, applied } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine");
  const res = c.receive([remote("row_1", "col_2", "theirs", 50)]);
  assert.equal(res.applied.length, 1);
  assert.deepEqual(res.conflicts, [], "different columns are different LWW entities");
  assert.equal(applied.length, 1);
});

test("the same cell in two SHEETS does not collide", () => {
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine");
  const res = c.receive([{ ...remote("row_1", "col_1", "other sheet", 50), sheetId: "sht_2" }]);
  assert.deepEqual(res.conflicts, [], "a different sheet is a different entity");
  assert.equal(res.applied.length, 1);
});

// ---------------------------------------------------------------------------
// §13.3 — the loser is told, by name, with a way back
// ---------------------------------------------------------------------------

test("⚠ §13.3 — an overwrite of MY value produces a conflict naming who did it", () => {
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "my duration");
  const res = c.receive([remote("row_1", "col_1", "their duration", 400, "sam")]);
  assert.equal(res.conflicts.length, 1);
  assert.deepEqual(res.conflicts[0], {
    sheetId: SHEET,
    rowId: "row_1",
    columnId: "col_1",
    mine: "my duration",
    theirs: "their duration",
    by: "sam",
  } satisfies Conflict);
  assert.equal(c.conflicts.length, 1, "…and it stays outstanding until answered");
});

test("⚠ a remote write over a cell I never touched is NOT a conflict", () => {
  // The control for the test above. A client that called every remote write a
  // conflict would bury the real ones, which is the same as not reporting them.
  const { c } = client();
  const res = c.receive([remote("row_1", "col_1", "theirs", 400, "sam")]);
  assert.deepEqual(res.conflicts, []);
  assert.equal(c.conflicts.length, 0);
});

test("⚠ my OWN op echoed back is not a conflict with myself", () => {
  // A room may fan an op back on reconnect replay. Reporting it would tell somebody
  // they had overwritten themselves and offer to restore the value they are
  // already looking at.
  const { c } = client();
  const op = c.localCell(SHEET, "row_1", "col_1", "mine");
  const res = c.receive([{ ...op }]);
  assert.deepEqual(res.conflicts, []);
  assert.equal(res.stale.length, 1, "and it is stale — nothing beats itself");
});

test("⚠ a stale remote op does NOT raise a conflict", () => {
  // My value is still in the cell, so nothing was lost. A banner here would tell
  // somebody they had been overwritten by a write that never landed.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine"); // ts 1
  const res = c.receive([remote("row_1", "col_1", "theirs", 1, "aaa")]); // loses on author
  assert.deepEqual(res.stale.length, 1);
  assert.deepEqual(res.conflicts, []);
});

test("⚠ a SECOND overwrite updates the record rather than stacking another", () => {
  // What this person lost is still what they typed; what replaced it is whatever is
  // there NOW. A second record would offer to restore over a value that has since
  // changed again, and would name the wrong person as having done it.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine");
  c.receive([remote("row_1", "col_1", "sam's", 400, "sam")]);
  c.receive([remote("row_1", "col_1", "priya's", 500, "priya")]);
  assert.equal(c.conflicts.length, 1);
  assert.equal(c.conflicts[0]!.mine, "mine", "still what I typed");
  assert.equal(c.conflicts[0]!.theirs, "priya's", "…and what is there now");
  assert.equal(c.conflicts[0]!.by, "priya");
});

test("⚠ typing into the cell again resolves the conflict", () => {
  // This person has just decided what the cell should say. Offering to restore a
  // value they have themselves replaced is offering to undo their own edit.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine");
  c.receive([remote("row_1", "col_1", "theirs", 400, "sam")]);
  assert.equal(c.conflicts.length, 1);
  c.localCell(SHEET, "row_1", "col_1", "decided");
  assert.equal(c.conflicts.length, 0);
});

test("⚠ restore is a FRESH write that wins by the ordinary rule", () => {
  // Not a rewind. Reaching behind LWW to reinstate an old stamp would leave the two
  // clients disagreeing about which value is current — worse than the overwrite it
  // was fixing. So it goes out above everything seen, and the other person watches
  // it arrive.
  const { c, sent } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine");
  c.receive([remote("row_1", "col_1", "theirs", 4_000, "sam")]);
  const restored = c.restore(c.conflicts[0]!);
  assert.equal(restored.value, "mine");
  assert.ok(restored.ts > 4_000, `restore stamped at ${restored.ts} — it would lose`);
  assert.equal(restored.author, "me");
  assert.equal(c.conflicts.length, 0, "the banner is answered");
  assert.equal(sent.at(-1), restored, "…and it actually went out");
});

test("⚠ a restore can itself be overwritten, and that raises a NEW conflict", () => {
  // The mechanism has to keep working after it is used once, or a second
  // disagreement between the same two people is silent.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine");
  c.receive([remote("row_1", "col_1", "theirs", 4_000, "sam")]);
  c.restore(c.conflicts[0]!);
  const res = c.receive([remote("row_1", "col_1", "theirs again", 9_000, "sam")]);
  assert.equal(res.conflicts.length, 1);
  assert.equal(res.conflicts[0]!.mine, "mine");
});

test("dismiss clears the banner and writes nothing", () => {
  // §13.3 rules out blocking locks, so a banner answerable only by restoring would
  // leave somebody choosing between overwriting a colleague and living with it.
  const { c, sent } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine");
  c.receive([remote("row_1", "col_1", "theirs", 400, "sam")]);
  const before = sent.length;
  c.dismiss(c.conflicts[0]!);
  assert.equal(c.conflicts.length, 0);
  assert.equal(sent.length, before, "dismiss must not write");
});

test("⚠ clearing a cell is an EDIT and races like one — null is a value", () => {
  // `wire.ts`: there is no cell delete. A null that was treated as "no value
  // authored" would make an overwrite of a cleared cell silent, which is the one
  // case where the person is most likely to think their clear did not take.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", null);
  const res = c.receive([remote("row_1", "col_1", "back again", 400, "sam")]);
  assert.equal(res.conflicts.length, 1);
  assert.equal(res.conflicts[0]!.mine, null);
});

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

test("row and rowDelete ops are stamped and applied, and raise no conflicts", () => {
  // §13.3's banner is about a value that was overwritten. "Somebody moved this row
  // while you were moving it" is a different event and is not spec'd here.
  const { c, applied } = client();
  c.localRow({ kind: "row", sheetId: SHEET, rowId: "row_1", parentId: null, order: "m" });
  const del = c.receive([{ kind: "rowDelete", sheetId: SHEET, rowId: "row_1", ts: 900, author: "sam" }]);
  assert.equal(del.applied.length, 1);
  assert.deepEqual(del.conflicts, []);
  assert.equal(applied.length, 1);
  c.localRowDelete(SHEET, "row_2");
});

test("⚠ a row and a cell of that row are different entities", () => {
  // `entityKey` gives a row its bare id and a cell `rowId:columnId`. The server
  // keeps them in two collections for this reason and the client must agree, or a
  // row op and a cell op would race each other.
  const { c } = client();
  c.localRow({ kind: "row", sheetId: SHEET, rowId: "row_1", parentId: null, order: "m" });
  const res = c.receive([remote("row_1", "col_1", "x", 2, "aaa")]);
  assert.equal(res.applied.length, 1, "the cell op lost to the row op's stamp");
});

test("lastSeen tracks the clock — A16's cache needs it", () => {
  const { c } = client();
  assert.equal(c.lastSeen, 0);
  c.receive([remote("row_1", "col_1", "x", 77)]);
  assert.equal(c.lastSeen, 77);
});

// ---------------------------------------------------------------------------
// ⚠⚠ THE THREE-IDENTITY FINDS — a conflict is matched on sheet, row AND column
//
// Sweep fifteen (2026-09-02) found the SAME expression written twice, and BOTH
// halves survived: `recordOverwrite`'s `find` and `resolveAt`'s `findIndex` are the
// one rule "is this the conflict for that cell", and every existing test above put
// its conflicts on a single cell — so a fixture could not tell `&&` from `||`.
//
// ⚠⚠ **This is the twin shape and the wrong-row shape at once**: a conjunction over
// THREE identities needs a fixture that matches SOME of them and not all, or the
// `||` mutant is indistinguishable. One conflict per test can never do that.
// ⚠ The two are tested separately rather than through one scenario: they are two
// call sites, and a single test passing through both could be killed by either.
// ---------------------------------------------------------------------------

test("⚠⚠ a second overwrite on a DIFFERENT cell is its own conflict, not an update of the first", () => {
  // `recordOverwrite` looks for an existing record of THIS cell. Matched on the
  // sheet alone — or the row alone — a second person overwriting a different cell
  // would silently rewrite the first banner instead of raising its own: one of the
  // two people is never told they were overwritten, and the surviving banner then
  // names the wrong person and offers to restore into the wrong cell.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine A");
  c.localCell(SHEET, "row_2", "col_2", "mine B");
  c.receive([remote("row_1", "col_1", "sam's", 400, "sam")]);
  c.receive([remote("row_2", "col_2", "priya's", 500, "priya")]);

  assert.equal(c.conflicts.length, 2, "the second overwrite was folded into the first cell's banner");
  const a = c.conflicts.find((x) => x.rowId === "row_1")!;
  const b = c.conflicts.find((x) => x.rowId === "row_2")!;
  assert.equal(a.mine, "mine A");
  assert.equal(a.by, "sam");
  assert.equal(b.mine, "mine B");
  assert.equal(b.by, "priya");
});

test("⚠ two overwrites sharing a ROW but not a column are still two conflicts", () => {
  // The second axis on its own. `sheetId` matches here AND so does `rowId`, so this
  // is the fixture that separates a rule matching two thirds of the identity from
  // one matching all of it.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine A");
  c.localCell(SHEET, "row_1", "col_2", "mine B");
  c.receive([remote("row_1", "col_1", "theirs A", 400, "sam")]);
  c.receive([remote("row_1", "col_2", "theirs B", 500, "sam")]);
  assert.equal(c.conflicts.length, 2);
  assert.deepEqual(c.conflicts.map((x) => x.columnId).sort(), ["col_1", "col_2"]);
});

test("⚠⚠ dismissing one banner leaves the OTHER one standing", () => {
  // `resolveAt`'s findIndex is the same three-part identity. Matched on the sheet
  // alone it removes whichever conflict happens to be first — so dismissing one
  // banner silently discards somebody else's overwrite, and the value it was
  // offering to restore is gone with no record that it ever existed.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine A");
  c.localCell(SHEET, "row_2", "col_2", "mine B");
  c.receive([remote("row_1", "col_1", "sam's", 400, "sam")]);
  c.receive([remote("row_2", "col_2", "priya's", 500, "priya")]);
  assert.equal(c.conflicts.length, 2);

  // ⚠⚠ **The one dismissed must NOT be the first in the list**, and the first draft
  // of this test got that wrong: dismissing `row_1` passed against the `||` mutant
  // too, because index 0 is the conflict it wrongly matches AND the one meant to go.
  // A fixture that would be right by accident proves nothing about the rule.
  c.dismiss(c.conflicts.find((x) => x.rowId === "row_2")!);

  assert.equal(c.conflicts.length, 1);
  assert.equal(c.conflicts[0]!.rowId, "row_1", "the WRONG conflict was dismissed");
  assert.equal(c.conflicts[0]!.mine, "mine A");
});

test("⚠⚠ dismissing one of two conflicts in the SAME COLUMN leaves the other standing", () => {
  /**
   * ⚠⚠ **This fixture exists because the test above was NOT ENOUGH, and how that was
   * found is the point.** `resolveAt`'s identity is `sheet && row && column` — TWO
   * `&&`s — and the sweep used to flip BOTH at once, so a single compound mutant died
   * against the test above and the line read as fully covered. Fixing the generator to
   * mutate ONE occurrence at a time (2026-09-02) split it in two, and the second half
   * survived:
   *
   *     (c) => c.sheetId === sheetId && c.rowId === rowId || c.columnId === columnId
   *
   * `&&` binds tighter than `||`, so that reads *(sheet AND row) OR column*. The test
   * above uses two conflicts differing in BOTH row and column, where the trailing
   * `|| column` never fires — so it passes against the mutant.
   *
   * ⚠ **Two conflicts sharing a COLUMN is what separates them.** Dismissing the second
   * makes the mutant match the FIRST on its column alone and discard somebody else's
   * overwrite — the value it was offering to restore gone with no record it existed.
   *
   * ▶▶ **The rule: a conjunction over N identities needs a fixture per TERM — one that
   * matches that term and misses the others.** A compound kill proves less than it
   * reads as, and this is that weakness found inside a test written the same morning.
   */
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine A");
  c.localCell(SHEET, "row_2", "col_1", "mine B"); // same column, different row
  c.receive([remote("row_1", "col_1", "sam's", 400, "sam")]);
  c.receive([remote("row_2", "col_1", "priya's", 500, "priya")]);
  assert.equal(c.conflicts.length, 2);

  c.dismiss(c.conflicts.find((x) => x.rowId === "row_2")!);

  assert.equal(c.conflicts.length, 1);
  assert.equal(c.conflicts[0]!.rowId, "row_1", "a conflict sharing only its COLUMN was dismissed instead");
  assert.equal(c.conflicts[0]!.mine, "mine A");
});

test("⚠ typing into one cell resolves only THAT cell's conflict", () => {
  // `localCell` calls the same `resolveAt`. This is the path a person actually takes
  // — they type, rather than clicking dismiss — so the wrong-row bug reaches them
  // without their ever having touched a banner.
  const { c } = client();
  c.localCell(SHEET, "row_1", "col_1", "mine A");
  c.localCell(SHEET, "row_2", "col_2", "mine B");
  c.receive([remote("row_1", "col_1", "sam's", 400, "sam")]);
  c.receive([remote("row_2", "col_2", "priya's", 500, "priya")]);

  // ⚠ The SECOND cell, for the reason given in the test above — typing into the
  // first would clear the right banner even under a rule matching the sheet alone.
  c.localCell(SHEET, "row_2", "col_2", "decided");

  assert.equal(c.conflicts.length, 1);
  assert.equal(c.conflicts[0]!.rowId, "row_1", "typing in one cell cleared another cell's banner");
});

// ---------------------------------------------------------------------------
// ⚠⚠ TWO EQUIVALENT MUTANTS IN `lww.ts` — proved, not retried (sweep fifteen)
//
// ⛔ **Do not spend a session trying to kill either of these.** Both are `>` → `>=`
// on a comparison whose equal case is unreachable or inert, so no input separates
// them. They are recorded in `MUTATION_SURVIVORS.json` as `equivalent`, and the
// controls below are what makes that claim checkable rather than asserted.
// ---------------------------------------------------------------------------

test("⚠ EQUIVALENT — `beats`'s `a.ts > b.ts` is guarded by `a.ts !== b.ts`, so `>=` cannot differ", () => {
  // `if (a.ts !== b.ts) return a.ts > b.ts;` — the comparison is only ever evaluated
  // on two DIFFERENT timestamps, where `>` and `>=` agree by definition. The equal
  // case has already left through the author tie-break on the next line.
  //
  // ⛔ The guard is what makes this safe. Collapse it to a bare `a.ts >= b.ts` and
  // the tie-break dies with it: two ops at one timestamp would both beat each other
  // depending on argument order, and two replicas replaying the same ops would reach
  // DIFFERENT state — the one thing `lww.ts`'s header says the total order exists to
  // prevent. The mutant is equivalent; the simplification it resembles is not.
  const geWouldDiffer = (a: number, b: number) => a !== b && (a > b) !== (a >= b);
  for (let a = -20; a <= 20; a++) {
    for (let b = -20; b <= 20; b++) {
      assert.equal(geWouldDiffer(a, b), false, `${a} vs ${b} separates > from >=`);
    }
  }
  // …and the equal case really does reach the author tie-break rather than the
  // comparison at all — the control for the sentence above.
  assert.equal(beats({ ts: 5, author: "b" }, { ts: 5, author: "a" }), true);
  assert.equal(beats({ ts: 5, author: "a" }, { ts: 5, author: "b" }), false);
});

test("⚠ EQUIVALENT — `Lamport.observe`'s `ts > this.t` is inert at equality", () => {
  // `if (ts > this.t) this.t = ts;` — under `>=` the extra branch taken is exactly
  // `ts === this.t`, where the body assigns `this.t = this.t`. The clock's observable
  // state after `observe(ts)` is `max(start, ts)` either way.
  //
  // ⚠ Exhaustive over the grid rather than argued: the clock is the thing that
  // decides who wins every race in the product, so "obviously the same" is not the
  // standard. `peek()` is the whole of its state.
  const { c } = client();
  assert.equal(c.lastSeen, 0);
  // ⚠ Not named `before` — that is `node:test`'s own hook, and shadowing it makes
  // `tsc` infer the local circularly (TS7022). The bare test runner is happy with it;
  // `npm test` is not, which is the difference the sweep tool's header warns about.
  for (const ts of [0, 1, 5, 5, 4, 9, 9, 9, 2, 100]) {
    const seen: number = c.lastSeen;
    c.receive([remote("row_1", "col_1", "x", ts, "them")]);
    assert.equal(c.lastSeen, Math.max(seen, ts), `observe(${ts}) from ${seen}`);
  }
});
