/**
 * §3.3's row moves at their EDGES — seventeen survivors across `indent`,
 * `outdent`, `moveRow` and `moveRowTo`.
 *
 * ⚠⚠ **Every one of them lives at a boundary the existing fixtures step over.**
 * `sheetStore.test.ts` moves rows in the MIDDLE of the sheet and drops them at
 * positions where the row being moved is never the first sibling, never the
 * last, and never the one already in place. Those are exactly the four inputs
 * that separate `< 0` from `<= 0`, `>= length` from `> length`, `here >= 0` from
 * `here > 0`, and `siblings.length - 1` from `siblings.length`.
 *
 * ⛔⛔ **TWO OF THEM ARE A CRASH.** `moveRow`'s upper bound read as
 * `target > rows.length` indexes `sheet.rows[target]` one past the end and takes
 * `.id` off `undefined` — moving the LAST row down. And `moveRowTo`'s presence
 * check inverted lets an id no row carries through to `row.parentId`, where
 * `row` is `undefined`.
 *
 * ⚠⚠ **THE NO-OP DROPS ARE ASSERTED ON THE UNDO STACK, NOT ON THE ROWS.** A
 * missed no-op still puts the row back where it was — the array is unchanged and
 * every ordering assertion passes — but it mints a fresh key, commits, and sends
 * a diff to the room for an edit that moved nothing. **Releasing a drag on the
 * row's own position is an ordinary way to change your mind.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet, createRow } from "../model/factory";
import { ordersWellFormed } from "../model/rowOrder";
import type { ColumnId, RowId } from "../model";

const st = () => useSheetStore.getState();
const nameCol = (): ColumnId => st().sheet.columns[0].id;
const names = () => st().sheet.rows.map((r) => String(r.cells[nameCol()] ?? ""));
const depth = () => st().past.length;

/** Four flat rows: A B C D. */
function flat(): RowId[] {
  const base = createScheduleSheet("Programme");
  const col = base.columns[0].id;
  useSheetStore.getState().setSheet({
    ...base,
    rows: ["A", "B", "C", "D"].map((v, i) => createRow({ [col]: v }, null, "abcd"[i])),
  });
  return st().sheet.rows.map((r) => r.id);
}

/** A phase P with children Q and R, then a loose row S. */
function nested(): { p: RowId; q: RowId; r: RowId; s: RowId } {
  const base = createScheduleSheet("Programme");
  const col = base.columns[0].id;
  const p = createRow({ [col]: "P" }, null, "a");
  const q = createRow({ [col]: "Q" }, p.id, "a");
  const r = createRow({ [col]: "R" }, p.id, "b");
  const s = createRow({ [col]: "S" }, null, "b");
  useSheetStore.getState().setSheet({ ...base, rows: [p, q, r, s] });
  return { p: p.id, q: q.id, r: r.id, s: s.id };
}

/* ─── moveRow ──────────────────────────────────────────────────────────────── */

test("⚠⚠ the FIRST row can be moved down", () => {
  const ids = flat();
  st().moveRow(ids[0], 1);
  assert.deepEqual(names(), ["B", "A", "C", "D"], "the row at index 0 could not be moved down");
});

test("⚠⚠ the LAST row cannot be moved down — and the attempt does not throw", () => {
  /**
   * ⛔ `target >= rows.length` and `target > rows.length` differ on exactly the
   * index one past the end, which is what moving the last row down produces.
   * Past the bound the code reads `sheet.rows[target].id` off `undefined`.
   */
  const ids = flat();
  const before = depth();
  st().moveRow(ids[3], 1);
  assert.deepEqual(names(), ["A", "B", "C", "D"], "moving the last row down reordered the sheet");
  assert.equal(depth(), before, "a refused move cost an undo step");
});

test("⚠⚠ the SECOND row can be moved up — the insert-at-zero boundary", () => {
  /**
   * ⚠ Three separate mutants meet on this one call: `target < 0` versus
   * `target <= 0`, `insertAt < 0` versus `insertAt <= 0`, and `i - 1` versus
   * `i - 0`. All three refuse the move outright, so the assertion is simply that
   * it happened.
   */
  const ids = flat();
  st().moveRow(ids[1], -1);
  assert.deepEqual(names(), ["B", "A", "C", "D"], "the second row could not be moved to the top");
});

test("⚠⚠ a row moved up lands directly above its predecessor, not at the top", () => {
  /**
   * ⚠ The insertion index is found by looking the TARGET row up in the array the
   * moved row has already been spliced out of. Inverted, that lookup returns the
   * first row that is NOT the target — index 0 — and every upward move becomes a
   * move to the very top. A one-step move from index 1 cannot see it, because
   * the top IS the answer there.
   */
  const ids = flat();
  st().moveRow(ids[2], -1);
  assert.deepEqual(names(), ["A", "C", "B", "D"], "an upward move went to the top of the sheet");
});

test("⚠ the FIRST row cannot be moved up", () => {
  const ids = flat();
  const before = depth();
  st().moveRow(ids[0], -1);
  assert.deepEqual(names(), ["A", "B", "C", "D"]);
  assert.equal(depth(), before, "a refused move cost an undo step");
});

test("⚠ a summary carries its subtree when it moves (§3.3)", () => {
  const { p, s } = nested();
  st().moveRow(p, 1);
  assert.deepEqual(names(), ["S", "P", "Q", "R"], "the phase left its children behind");
  assert.ok(s);
  assert.ok(ordersWellFormed(st().sheet.rows));
});

/* ─── moveRowTo ────────────────────────────────────────────────────────────── */

test("⚠⚠ a move naming a row this sheet does not have changes nothing — and does not throw", () => {
  /**
   * ⛔ Inverted, `some((r) => r.id === rowId)` is true for ANY id once the sheet
   * holds more than one row, and the unknown id reaches `row.parentId` where
   * `row` is `undefined`.
   */
  const { s } = nested();
  const before = depth();
  const absent = "row_zzzzzzzzzzzzzzzzzzzzz9" as RowId;

  st().moveRowTo(absent, { before: s });

  assert.deepEqual(names(), ["P", "Q", "R", "S"], "a move for an absent row reordered the sheet");
  assert.equal(depth(), before, "a move for an absent row committed");
});

test("⚠⚠ dropping the FIRST sibling before its own next sibling costs no commit", () => {
  /**
   * ▶▶ `here >= 0` versus `here > 0`. The existing no-op test drops a row whose
   * position among its siblings is 1, where the two agree. **The boundary is the
   * FIRST child**, and there the mutant skips the no-op check entirely: the row
   * is re-keyed, committed and sent to the room for a drag released where it
   * started.
   */
  const { q, r } = nested();
  const before = depth();
  const key = st().sheet.rows.find((x) => x.id === q)!.order;

  st().moveRowTo(q, { before: r });

  assert.equal(depth(), before, "dropping a row where it already sits landed an undo step");
  assert.equal(st().sheet.rows.find((x) => x.id === q)!.order, key, "a no-op drop re-keyed the row");
});

test("⚠⚠ dropping the LAST child at the end of its own parent costs no commit", () => {
  /**
   * ▶▶ `here === siblings.length - 1` versus `- 0`. `here` can never equal the
   * COUNT, so the mutant's endOf no-op check can never fire at all.
   */
  const { p, r } = nested();
  const before = depth();
  st().moveRowTo(r, { endOf: p });
  assert.equal(depth(), before, "dropping the last child at the end of its parent landed an undo step");
});

test("⚠⚠ dropping a row after the sibling it already follows costs no commit", () => {
  /**
   * ▶▶ `siblings[here - 1]` versus `siblings[here - 0]`. `siblings[here]` is the
   * row itself, and a row is never its own anchor — that is refused earlier — so
   * the mutant's `after` no-op check can never fire either.
   *
   * ⚠ This is also the fixture for the `row` lookup beside it: `row` is used at
   * exactly one place, `row.parentId === parentId`, so a lookup returning a
   * DIFFERENT row (here the top-level phase, whose parent is `null`) fails that
   * test and skips the whole no-op block. It is invisible anywhere the first row
   * of the sheet happens to share the moved row's parent.
   */
  const { q, r } = nested();
  const before = depth();
  const key = st().sheet.rows.find((x) => x.id === r)!.order;

  st().moveRowTo(r, { after: q });

  assert.equal(depth(), before, "dropping a row after the sibling it already follows landed an undo step");
  assert.equal(st().sheet.rows.find((x) => x.id === r)!.order, key, "a no-op drop re-keyed the row");
});

test("⚠ the control — a drop that really moves a row DOES commit", () => {
  const { p, q, s } = nested();
  const before = depth();
  st().moveRowTo(q, { after: s });
  assert.equal(depth(), before + 1, "a real move landed no undo step");
  assert.equal(st().sheet.rows.find((x) => x.id === q)!.parentId, null, "the row did not leave its phase");
  assert.ok(p);
  assert.ok(ordersWellFormed(st().sheet.rows));
});

/* ─── indent ───────────────────────────────────────────────────────────────── */

test("⚠⚠ a top-level row whose predecessor is DEEPER cannot be indented — a known limitation, pinned", () => {
  /**
   * ⛔⛔ **THIS PINS BEHAVIOUR THAT IS ARGUABLY WRONG, AND SAYS SO.** `indent`
   * walks backwards for the nearest row at the SAME level, stopping as soon as it
   * leaves its own parent's subtree — `!ancestorsOf(c).some((a) => a.id ===
   * row.parentId)`. **For a TOP-LEVEL row `row.parentId` is `null`, and
   * `ancestorsOf` never yields a row with a null id**, so the scan breaks at the
   * first nested row it meets and the indent is refused. In `P / Q / R / S` above,
   * `S` cannot be indented under `P` even though `P` is its immediately preceding
   * sibling.
   *
   * ⚠ The limitation is already recorded in `sheetStore.test.ts`'s own comment
   * ("that is pre-existing behaviour, not D14's — noted rather than worked
   * around"), so this is not a discovery. **What was missing is an assertion**:
   * the mutant inverts that `some` and CHANGES the limitation — `S` becomes
   * indentable — and nothing went red.
   *
   * ▶▶ **Whether the limitation should stand is a product decision, not this
   * test's.** It is pinned so that changing it is deliberate.
   */
  const { p, s } = nested();
  const before = depth();

  st().indent(s);

  assert.equal(st().sheet.rows.find((x) => x.id === s)!.parentId, null, "the limitation has changed — see the note above");
  assert.equal(depth(), before, "a refused indent cost an undo step");
  assert.ok(p);
});

test("⚠ the control — a row whose predecessor is at its OWN level does indent", () => {
  const ids = flat();
  st().indent(ids[1]);
  assert.equal(st().sheet.rows.find((x) => x.id === ids[1])!.parentId, ids[0], "an ordinary indent was refused");
});

/* ─── outdent ──────────────────────────────────────────────────────────────── */

test("⚠⚠ an ORPHAN at index 0 can be outdented — the row that repairs a torn subtree", () => {
  /**
   * ⛔⛔ **THIS ONE WAS NEARLY FILED AS EQUIVALENT, AND PROBING IS WHAT SAVED
   * IT.** `outdent`'s `i < 0` guard versus `i <= 0` differs only for the row at
   * index 0, and the argument for equivalence is easy to write and wrong: *"in a
   * well-formed sheet a parent always precedes its child, so `rows[0]` is
   * top-level and the `!row.parentId` line below returns anyway."*
   *
   * ▶▶ **A row at index 0 CAN carry a parent, and collaboration is how.**
   * `applyRemoteRow` places a row by its KEY, not by where it arrived — that is
   * the whole point of it — so a colleague's child op delivered before the parent
   * op lands a row whose `parentId` names a row this client does not yet have.
   * On an empty sheet that row is index 0. Measured, not reasoned: the probe put
   * one there and `outdent` repaired it to the top level.
   *
   * ⚠ Under the mutant the repair is refused and the orphan stays pointing at a
   * row that does not exist — invisible in the grid, because `arrange` walks the
   * tree from the roots and a row parented to nothing is drawn nowhere.
   */
  const base = createScheduleSheet("Programme");
  useSheetStore.getState().setSheet({ ...base, rows: [] });
  useSheetStore.getState().applyRemoteRow({
    rowId: "row_ccccccccccccccccccccc1" as RowId,
    parentId: "row_ppppppppppppppppppppp1" as RowId,
    order: "a",
  });
  const orphan = st().sheet.rows[0];
  assert.equal(st().sheet.rows.length, 1, "the fixture did not produce a lone row");
  assert.ok(orphan.parentId, "the fixture's row is not parented — the outdent below would be a no-op anyway");

  st().outdent(orphan.id);

  assert.equal(st().sheet.rows[0].parentId, null, "an orphan at index 0 could not be outdented back into view");
});

/* ─── Three mutants here are EQUIVALENT, and the arguments live with them ─────
 *
 * ⛔ **DO NOT RETRY THESE.** Each was re-applied against the tests above and left
 * every one green, and each was then chased to a proof rather than filed as
 * "no fixture found".
 *
 * ▶▶ **`indent`'s `if (i <= 0) return sheet;` → `if (i < 0)`** — exhaustive over
 * three cases. `i < 0` (no such row) returns either way. `i > 0` is untouched.
 * At `i === 0` the mutant falls through to `for (let j = i - 1; j >= 0; j--)`,
 * whose initialiser is `-1`, so the loop body never runs, `newParent` stays
 * `undefined`, and the very next line is `if (!newParent) return sheet`. **The
 * fall-through reaches the same `return sheet` by a longer road.**
 * ⚠ Note this is NOT the same argument as `outdent`'s above, which looked
 * identical and was false — there the fall-through reaches code that DOES
 * something.
 *
 * ▶▶ **`moveRow`'s two `direction < 0` → `direction <= 0`** — the parameter is
 * typed `-1 | 1`, and all four call sites pass a literal: `conductor/actions.ts`
 * at its `row.moveUp`/`row.moveDown` handlers and `render/grid/Grid.tsx` at its
 * two keyboard cases. `0` is the only value that separates the readings and no
 * caller can produce it.
 *
 * ▶▶ **`moveRowTo`'s `row.parentId === parentId && here >= 0` → `||`** — the two
 * operands are the SAME PROPOSITION. `siblings` is `childrenOf(sheet.rows,
 * parentId)`, which is `rows.filter((r) => r.parentId === parentId)`, and `here`
 * is that array's index of `rowId`. The row is known to be in `sheet.rows` (the
 * presence check above guarantees it), so it is in `siblings` exactly when its
 * parent matches: `here >= 0` ⟺ `row.parentId === parentId`. **`a && a` and
 * `a || a` are the same test.**
 */
