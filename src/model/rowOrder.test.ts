/**
 * Sibling keys against a real sheet — `plan.md` D14.
 *
 * ⚠ **`order.ts`'s tests prove the key algebra; these prove the rows agree with
 * it.** That is a different claim, and it is the one with the sheet in it: a key
 * that is correct in isolation and disagrees with the array is a row that renders
 * in one place and syncs to another.
 *
 * The last test is a stress test for the reason the last one in `order.test.ts` is:
 * three bugs in that module survived every worked example and died to 2000 random
 * insertions. Structural editing has more shapes than insertion does, so this one
 * drives the mutations themselves.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { FIRST_ORDER, isOrderKey, orderBetween } from "./order";
import {
  compactOrders,
  compareOrder,
  insertionIndexFor,
  ORDER_KEY_COMPACT_LENGTH,
  orderAfter,
  orderAtEnd,
  ordersWellFormed,
  reconcileOrders,
  orderBefore,
  withInitialOrders,
} from "./rowOrder";
import type { Row } from "./row";

/** Rows without the ceremony — ids are `row_a`-shaped so failures are readable. */
const r = (id: string, order: string, parentId: string | null = null): Row =>
  ({ id: `row_${id}`, parentId: parentId === null ? null : `row_${parentId}`, order, cells: {} }) as unknown as Row;

const ids = (rows: Row[]): string[] => rows.map((x) => x.id.replace("row_", ""));

test("the predicate can FAIL — every assertion below is worthless otherwise", () => {
  // The control. `ordersWellFormed` is the probe the rest of this file trusts, so
  // it is checked against a sheet that is wrong in each of the two ways it can be.
  assert.equal(ordersWellFormed([r("a", "n"), r("b", "t")]), true);
  assert.equal(ordersWellFormed([r("a", "t"), r("b", "n")]), false, "descending keys passed");
  assert.equal(ordersWellFormed([r("a", "n"), r("b", "n")]), false, "duplicate keys passed");
  assert.equal(ordersWellFormed([r("a", "na")]), false, "a dead-end key passed");
  // Two rows under DIFFERENT parents may hold the same key — the comparison is
  // per sibling set, and treating it as global would be a different scheme.
  assert.equal(ordersWellFormed([r("a", "n"), r("b", "n", "a")]), true);
});

test("ties break on row id, deterministically and in both directions", () => {
  assert.ok(compareOrder(r("a", "n"), r("b", "n")) < 0);
  assert.ok(compareOrder(r("b", "n"), r("a", "n")) > 0);
  assert.equal(compareOrder(r("a", "n"), r("a", "n")), 0);
  // The key still outranks the id — an id tie-break that overrode the key would
  // reorder a sheet on every insert.
  assert.ok(compareOrder(r("z", "n"), r("a", "t")) < 0);
});

test("orderAtEnd clears the HIGHEST key in the group, not the last one seen", () => {
  // Mid-repair the array can hold keys out of order; appending must still append.
  const rows = [r("a", "n"), r("b", "w"), r("c", "t")];
  const end = orderAtEnd(rows, null);
  for (const row of rows) assert.ok(end > row.order, `${end} does not clear ${row.order}`);
});

test("orderAfter lands between a row and the next key up, not the next row", () => {
  const rows = [r("a", "n"), r("b", "t"), r("c", "w")];
  const key = orderAfter(rows, "row_a" as Row["id"]);
  assert.ok("n" < key && key < "t", `${key} is not between n and t`);
  // ⚠ A sibling holding the SAME key as the anchor is not a bound: it would make
  // the two arguments equal and `orderBetween` would throw rather than reorder.
  const dupes = [r("a", "n"), r("b", "n"), r("c", "t")];
  const after = orderAfter(dupes, "row_a" as Row["id"]);
  assert.ok("n" < after && after < "t", `${after} is not between n and t`);
});

test("orderAfter on a lone child appends, because there is nothing above it", () => {
  const rows = [r("p", "n"), r("a", "n", "p")];
  const key = orderAfter(rows, "row_a" as Row["id"]);
  assert.ok(key > "n");
  assert.ok(isOrderKey(key));
});

test("withInitialOrders keys a hierarchy by position, and every group is ordered", () => {
  // The migration's shape: a depth-first array, keys assigned flat across it.
  const draft = [
    { id: "row_p", parentId: null, cells: {} },
    { id: "row_a", parentId: "row_p", cells: {} },
    { id: "row_b", parentId: "row_p", cells: {} },
    { id: "row_q", parentId: null, cells: {} },
  ] as unknown as Omit<Row, "order">[];
  const rows = withInitialOrders(draft) as Row[];
  assert.deepEqual(ids(rows), ["p", "a", "b", "q"], "the array order was disturbed");
  assert.ok(ordersWellFormed(rows));
  // Flat assignment means globally ascending at t=0, which is the strongest form
  // of "it opened exactly as it was saved".
  for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i - 1]!.order < rows[i]!.order);
});

test("⚠ withInitialOrders is DETERMINISTIC — two clients agree without speaking", () => {
  // The migration's whole promise. If these keys came from a clock, a counter or a
  // random source, two people opening the same emailed .ammg would disagree about
  // the order of a programme neither had edited.
  const draft = Array.from({ length: 50 }, (_, i) => ({ id: `row_${i}`, parentId: null, cells: {} }));
  const a = withInitialOrders(draft as unknown as Omit<Row, "order">[]);
  const b = withInitialOrders(draft as unknown as Omit<Row, "order">[]);
  assert.deepEqual(a.map((x) => x.order), b.map((x) => x.order));
});

test("reconcileOrders leaves a well-formed sheet ALONE, array identity included", () => {
  // Load-bearing: `commit` calls this on every keystroke, and a fresh array would
  // put an empty entry on the undo stack and a diff on the wire.
  const rows = [r("a", "n"), r("b", "t"), r("c", "n", "a")];
  assert.equal(reconcileOrders(rows), rows);
});

test("reconcileOrders re-keys the row that broke the order, and only that one", () => {
  // `c` moved above `b` in the array; greedy keeps everything up to it.
  const rows = [r("a", "n"), r("c", "w"), r("b", "t")];
  const out = reconcileOrders(rows);
  assert.deepEqual(ids(out), ["a", "c", "b"], "the array must not move");
  assert.equal(out[0]!.order, "n");
  assert.equal(out[1]!.order, "w");
  assert.ok(out[2]!.order > "w", "the displaced row was not re-keyed above its new predecessor");
  assert.ok(ordersWellFormed(out));
});

test("reconcileOrders fixes duplicates, dead ends and a whole moved block", () => {
  const rows = [r("a", "n"), r("b", "n"), r("c", "na"), r("d", "t")];
  const out = reconcileOrders(rows);
  assert.ok(ordersWellFormed(out));
  assert.deepEqual(ids(out), ["a", "b", "c", "d"]);
  assert.equal(out[0]!.order, "n", "a valid leading key was needlessly rewritten");
  assert.equal(out[3]!.order, "t", "the bound was not used — the last key should survive");
});

test("⚠ the bound is the next SURVIVING key, not the next row's", () => {
  // Three rows moved together above a fourth. Bounding by the immediate next
  // sibling would bound `b` by `c`, which is itself about to be re-keyed and sorts
  // below what `b` must get — `orderBetween` would throw.
  const rows = [r("x", "n"), r("a", "w"), r("b", "t"), r("c", "q"), r("d", "y")];
  const out = reconcileOrders(rows);
  assert.ok(ordersWellFormed(out));
  assert.deepEqual(ids(out), ["x", "a", "b", "c", "d"]);
});

test("reconcileOrders keys a row that arrived with a parent it does not fit", () => {
  // What `outdent` produces: `b` leaves `p` for the top level holding a key from
  // the sibling set it left.
  const rows = [r("p", "n"), r("b", "n"), r("q", "t")];
  const out = reconcileOrders(rows);
  assert.ok(ordersWellFormed(out));
  assert.ok(out[1]!.order > "n" && out[1]!.order < "t", "b was not keyed between p and q");
});

test("insertionIndexFor places a remote row by its key, above the first row it beats", () => {
  const rows = [r("a", "n"), r("b", "t"), r("c", "w")];
  const between = { id: "row_x", parentId: null, order: orderBetween("n", "t") } as unknown as Row;
  assert.equal(insertionIndexFor(rows, between), 1);
  const first = { id: "row_x", parentId: null, order: orderBetween(null, "n") } as unknown as Row;
  assert.equal(insertionIndexFor(rows, first), 0);
  const last = { id: "row_x", parentId: null, order: orderBetween("w", null) } as unknown as Row;
  assert.equal(insertionIndexFor(rows, last), 3);
});

test("⚠ a row landing after a sibling clears that sibling's whole SUBTREE", () => {
  // The bug this rules out: a colleague's new phase dropped inside the previous
  // phase, where it reads as one of its tasks.
  //
  // ⚠ No row below it on purpose. An earlier draft of this test put one there, so
  // the answer came from the "first sibling it sorts before" branch and the subtree
  // arithmetic it claims to check never ran — a mutation to that arithmetic left it
  // green. A test that passes for the wrong reason is the failure mode this file's
  // header is about.
  const rows = [r("a", "n"), r("a1", "n", "a"), r("a2", "t", "a")];
  const after = { id: "row_x", parentId: null, order: orderBetween("n", null) } as unknown as Row;
  assert.equal(insertionIndexFor(rows, after), 3, "landed inside the subtree above it");
});

test("⚠ a subtree that is NOT contiguous still bounds the insert", () => {
  // `outdent` produces exactly this array: `a1` stays put while its former sibling
  // `a2` remains under `a` below it. An insert routine assuming contiguity puts the
  // newcomer between them.
  const rows = [r("a", "n"), r("a1", "n"), r("a2", "t", "a")];
  const after = { id: "row_x", parentId: null, order: orderBetween("n", null) } as unknown as Row;
  assert.equal(insertionIndexFor(rows, after), 3);
});

test("a first child lands directly beneath its parent", () => {
  const rows = [r("p", "n"), r("q", "t")];
  const child = { id: "row_x", parentId: "row_p", order: FIRST_ORDER } as unknown as Row;
  assert.equal(insertionIndexFor(rows, child), 1);
});

test("⚠ a row whose parent this client does not hold still lands somewhere", () => {
  // Invariant 6: a filtered reader legitimately holds twelve rows of four hundred,
  // so an op naming a parent they cannot see is ordinary rather than corrupt.
  const rows = [r("a", "n")];
  const orphan = { id: "row_x", parentId: "row_unseen", order: FIRST_ORDER } as unknown as Row;
  assert.equal(insertionIndexFor(rows, orphan), 1);
});

/** Deterministic PRNG — a stress test that fails on an unrecorded seed is worse than none. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("⚠ 1500 random structural edits never break the invariant", () => {
  // Worked examples prove the cases you thought of. The failure mode of this
  // module is a sibling set nobody pictured: a block moved past a cousin, a row
  // outdented into a set it once left, a key regenerated between two that were
  // themselves regenerated this pass.
  const rnd = mulberry32(0x5eed_1204);
  const pick = <T,>(xs: T[]): T | undefined => (xs.length ? xs[Math.floor(rnd() * xs.length)] : undefined);

  let rows: Row[] = withInitialOrders(
    Array.from({ length: 6 }, (_, i) => ({ id: `row_s${i}`, parentId: null, cells: {} })) as unknown as Omit<
      Row,
      "order"
    >[],
  ) as Row[];
  let minted = 0;

  for (let step = 0; step < 1500; step += 1) {
    const anchor = pick(rows);
    const move = rnd();

    if (move < 0.4 || rows.length < 3) {
      // Insert after a random row, as `addRow` does.
      minted += 1;
      const id = `row_n${minted}` as Row["id"];
      const parentId = anchor ? anchor.parentId : null;
      const order = anchor ? orderAfter(rows, anchor.id) : orderAtEnd(rows, null);
      const at = anchor ? rows.findIndex((x) => x.id === anchor.id) + 1 : rows.length;
      rows = [...rows.slice(0, at), { id, parentId, order, cells: {} } as Row, ...rows.slice(at)];
    } else if (move < 0.6 && anchor) {
      // Indent: adopt the nearest row above at the same level, as `indent` does.
      const i = rows.findIndex((x) => x.id === anchor.id);
      const parent = rows.slice(0, i).reverse().find((x) => x.parentId === anchor.parentId);
      if (parent) {
        const order = orderAtEnd(rows, parent.id);
        rows = rows.map((x) => (x.id === anchor.id ? { ...x, parentId: parent.id, order } : x));
      }
    } else if (move < 0.8 && anchor && anchor.parentId) {
      // Outdent to the grandparent, keyed after the parent it leaves.
      const parent = rows.find((x) => x.id === anchor.parentId)!;
      const order = orderAfter(rows, parent.id);
      rows = rows.map((x) =>
        x.id === anchor.id ? { ...x, parentId: parent.parentId, order } : x,
      );
    } else if (anchor) {
      // Move one row up or down in the flat array, as `moveRow` does — the case
      // that relies on repair rather than on a key computed up front.
      const i = rows.findIndex((x) => x.id === anchor.id);
      const j = rnd() < 0.5 ? i - 1 : i + 1;
      if (j >= 0 && j < rows.length) {
        const next = [...rows];
        [next[i], next[j]] = [next[j]!, next[i]!];
        rows = next;
      }
    }

    rows = reconcileOrders(rows);
    assert.ok(
      ordersWellFormed(rows),
      `step ${step}: ${rows.map((x) => `${x.id}@${x.parentId ?? "-"}:${x.order}`).join(" ")}`,
    );
  }

  // And the sheet is still a sheet: no row lost, no row duplicated.
  assert.equal(new Set(rows.map((x) => x.id)).size, rows.length);
});

test("⚠ orderBefore lands between a row and the next key DOWN, not the row above it", () => {
  // The mirror of `orderAfter`. A row's predecessor in the ARRAY is often the last
  // descendant of the previous sibling, which is a different sibling set whose keys
  // say nothing about where this row sits — so the sibling set is asked directly.
  const rows = [r("a", "n"), r("a_child", "n", "a"), r("b", "t")];
  const key = orderBefore(rows, "row_b" as Row["id"]);
  assert.ok(key > "n" && key < "t", `${key} is not between the siblings' keys`);
});

test("⚠ orderBefore on a FIRST sibling opens the lower bound", () => {
  // "There is nothing above me" is an open bound, not a bound of zero.
  const rows = [r("first", "n"), r("second", "t")];
  const key = orderBefore(rows, "row_first" as Row["id"]);
  assert.ok(key < "n", `${key} did not sort before the first sibling`);
});

test("⚠ orderBefore ignores a sibling holding the SAME key", () => {
  // Taking it as a bound would hand `orderBetween` two equal bounds, which it
  // correctly refuses. Duplicates are `reconcileOrders`'s job, not this one's.
  const rows = [r("dup", "n"), r("target", "n")];
  assert.doesNotThrow(() => orderBefore(rows, "row_target" as Row["id"]));
});

test("orderBefore on an unknown row falls back rather than throwing", () => {
  assert.ok(orderBefore([r("a", "n")], "row_nope" as Row["id"]).length > 0);
});

// ---------------------------------------------------------------------------
// Key LENGTH (2026-10-06) — reconcile's runs and the on-open compaction
// ---------------------------------------------------------------------------

const longestKey = (rows: Row[]): number => rows.reduce((m, x) => Math.max(m, x.order.length), 0);

test("⚠⚠ reconcileOrders keys a 5,000-row block landing in a NARROW gap as one balanced run", () => {
  // A paste or an import's indent pass: thousands of rows with provisional keys that do not fit,
  // between two neighbours that already sit close. Chained, each fresh key re-split the gap below
  // the bound and the block reached ~1,000 characters; as one run it is log₂₆(5000) + a few.
  const block = Array.from({ length: 5_000 }, (_, i) => r(`m${i}`, "a1"));
  const rows = [r("lo", "nzm"), ...block, r("hi", "o")];
  const out = reconcileOrders(rows);
  assert.ok(ordersWellFormed(out), "the block was not keyed into order");
  assert.deepEqual(ids(out), ids(rows), "the array must not move");
  assert.equal(out[0]!.order, "nzm", "the lower neighbour was needlessly rewritten");
  assert.equal(out.at(-1)!.order, "o", "the bound was not used — the upper neighbour should survive");
  assert.ok(longestKey(out) <= 9, `the block reached ${longestKey(out)}-character keys`);
  // …and the same with nothing above it: a block at the END of a group.
  const tail = reconcileOrders([r("lo", "y"), ...block]);
  assert.ok(ordersWellFormed(tail));
  assert.ok(longestKey(tail) <= 8, `a trailing block reached ${longestKey(tail)}-character keys`);
});

test("⚠ reconcileOrders: a run of ONE still mints exactly the midpoint it always did", () => {
  // The single-row repair is every real edit; balancing runs must not have moved it.
  const out = reconcileOrders([r("a", "n"), r("c", "w"), r("b", "t"), r("d", "y")]);
  assert.equal(out[2]!.order, orderBetween("w", "y"));
  const end = reconcileOrders([r("a", "n"), r("b", "n")]);
  assert.equal(end[1]!.order, "t", "a trailing single re-key is the midpoint above, not a step");
});

/** Keys shaped like the pre-2026-10-06 chain: a character longer every five rows. */
const oldKeys = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => "z".repeat(Math.floor(i / 5)) + "nqtwy"[i % 5]!);

test("⚠⚠ compactOrders shortens a long group, keeps its order, and is deterministic", () => {
  const keys = oldKeys(400);
  assert.ok(keys.every(isOrderKey), "control: the fixture's keys are valid");
  const rows = [r("p", "n"), ...keys.map((k, i) => r(`c${i}`, k, "p"))];
  assert.ok(ordersWellFormed(rows), "control: the fixture is well-formed");
  assert.ok(longestKey(rows) > 70, "control: the fixture's keys are long");
  const out = compactOrders(rows);
  assert.deepEqual(ids(out), ids(rows), "the array must not move");
  assert.ok(ordersWellFormed(out), "compaction broke the order");
  assert.ok(longestKey(out) <= 4, `compacted keys are ${longestKey(out)} characters`);
  assert.equal(out[0], rows[0], "the top-level group held no long key and must not churn");
  assert.deepEqual(compactOrders(rows).map((x) => x.order), out.map((x) => x.order), "not deterministic");
  assert.equal(compactOrders(out), out, "compacting compacted rows changes nothing");
});

test("⚠⚠ compactOrders: the bound is exclusive, and a short group is left byte-identical", () => {
  const at = (len: number): Row[] => [r("a", "n"), r("b", "t" + "z".repeat(len - 2) + "m")];
  assert.equal(at(ORDER_KEY_COMPACT_LENGTH)[1]!.order.length, ORDER_KEY_COMPACT_LENGTH, "control");
  const exact = at(ORDER_KEY_COMPACT_LENGTH);
  assert.equal(compactOrders(exact), exact, "a key AT the bound is not long");
  const over = at(ORDER_KEY_COMPACT_LENGTH + 1);
  const out = compactOrders(over);
  assert.notEqual(out, over, "a key one past the bound is long");
  assert.deepEqual(out.map((x) => x.order), ["g", "n"]);
  assert.ok(ordersWellFormed(out));
});

test("⚠ compactOrders leaves a MALFORMED group to reconcileOrders, long keys and all", () => {
  // Out of order in the array: which of array and key is believed is reconcile's rule, not ours.
  const long = "t" + "z".repeat(40) + "m";
  const rows = [r("a", long), r("b", "n")];
  assert.equal(ordersWellFormed(rows), false, "control: the fixture is malformed");
  assert.equal(compactOrders(rows), rows);
  const dup = [r("a", long), r("b", long)];
  assert.equal(compactOrders(dup), dup, "a duplicated long key is malformed too");
});
