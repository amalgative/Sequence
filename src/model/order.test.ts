/**
 * Fractional sibling ordering — `plan.md` D14.
 *
 * ⚠ **A bug here silently reorders a programme**, which is why the last test is a
 * stress test rather than more examples: hand-picked cases prove the cases you
 * thought of, and the failure mode of this algorithm is the case you did not.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { FIRST_ORDER, initialOrders, isOrderKey, orderBetween, ordersBetween } from "./order";

test("the ordering under test is plain string comparison, or nothing below holds", () => {
  // The control. Every claim here is about `<` on strings, and the alphabet was
  // chosen so byte order and reading order agree.
  assert.ok("a" < "b");
  assert.ok("a" < "aa", "a prefix sorts before what extends it");
  assert.ok("az" < "b");
});

test("a lone row gets a key with room on both sides", () => {
  assert.equal(orderBetween(null, null), FIRST_ORDER);
  assert.ok(orderBetween(null, FIRST_ORDER) < FIRST_ORDER);
  assert.ok(orderBetween(FIRST_ORDER, null) > FIRST_ORDER);
});

test("a key lands strictly between its neighbours", () => {
  const mid = orderBetween("a" + "n", "b");
  assert.ok("an" < mid && mid < "b", `${mid} is not between an and b`);
});

test("⚠ inserting before the very first row always has room", () => {
  let first = FIRST_ORDER;
  for (let i = 0; i < 40; i += 1) {
    const next = orderBetween(null, first);
    assert.ok(next < first, `${next} did not sort before ${first}`);
    assert.ok(isOrderKey(next), `${next} is not a well-formed key`);
    first = next;
  }
});

test("⚠ inserting after the very last row always has room", () => {
  let last = FIRST_ORDER;
  for (let i = 0; i < 40; i += 1) {
    const next = orderBetween(last, null);
    assert.ok(next > last, `${next} did not sort after ${last}`);
    assert.ok(isOrderKey(next), `${next} is not a well-formed key`);
    last = next;
  }
});

test("⚠ no key ever ends in the lowest digit — the rule the scheme rests on", () => {
  // There is no string between "a" and "aa", so a key ending in "a" is a dead end
  // with nothing insertable before it. ⚠ A first draft returned exactly that for
  // `orderBetween(null, "b")`.
  assert.ok(isOrderKey(orderBetween(null, "b")), "before('b') produced a dead-end key");
  assert.equal(isOrderKey("a"), false);
  assert.equal(isOrderKey("na"), false);
  assert.equal(isOrderKey(""), false);
  assert.equal(isOrderKey("n1"), false, "out of alphabet");
  assert.ok(isOrderKey("n"));
});

test("⚠ the alphabet's EDGES — one past either end is out, both ends are in (2026-10-03)", () => {
  // `isOrderKey` tests a char-code RANGE (a long key is ten million characters a commit on a
  // 10,000-row import). A range is off by one at the edges or nowhere, so test exactly there.
  assert.equal(isOrderKey("n`"), false, "'`' is the code just below 'a'");
  assert.equal(isOrderKey("n{"), false, "'{' is the code just above 'z'");
  assert.equal(isOrderKey("nA"), false, "upper case is out");
  assert.equal(isOrderKey("n\ud800"), false, "a lone surrogate half is out");
  assert.equal(isOrderKey(7), false, "a number is not a key");
  assert.ok(isOrderKey("z"), "'z' is the top digit");
  assert.ok(isOrderKey("ab"), "'a' is in the alphabet — only a TRAILING one is a dead end");
});

test("⚠ repeated insertion at the SAME point stays ordered", () => {
  // The pathological case, and the one the array index could not survive at all.
  // Keys grow a character at a time; what must not happen is a collision or an
  // inversion.
  const a = "a" + "n";
  let b = "b";
  const made: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    const k = orderBetween(a, b);
    assert.ok(a < k && k < b, `${k} escaped (${a}, ${b}) on iteration ${i}`);
    assert.equal(made.includes(k), false, `${k} was generated twice`);
    made.push(k);
    b = k; // squeeze into the same gap again
  }
});

test("initialOrders is strictly increasing, well-formed and deterministic", () => {
  const keys = initialOrders(50);
  assert.equal(keys.length, 50);
  for (let i = 1; i < keys.length; i += 1) {
    assert.ok(keys[i - 1]! < keys[i]!, `${keys[i - 1]} !< ${keys[i]} at ${i}`);
  }
  assert.ok(keys.every(isOrderKey));
  // ⚠ Determinism is what makes the migration safe — two clients opening the same
  // pre-D14 file must compute the same keys without having spoken.
  assert.deepEqual(initialOrders(50), keys);
});

test("⚠ arguments in the wrong order THROW rather than reorder the sheet", () => {
  assert.throws(() => orderBetween("z", "b"), /does not sort before/);
  assert.throws(() => orderBetween("n", "n"), /does not sort before/);
});

// ---------------------------------------------------------------------------
// The stress test — the one that actually guards this
// ---------------------------------------------------------------------------

test("⚠ 2000 random insertions never break the total order", () => {
  // Hand-picked cases prove the cases you thought of. This inserts at a random
  // position each time — front, back and every interior gap — and re-checks the
  // WHOLE list each round, so an inversion is caught on the iteration it appears
  // rather than at the end where it is unattributable.
  //
  // ⚠ Deterministic PRNG, not `Math.random`: a stress test that fails once a
  // fortnight on a seed nobody recorded is worse than no stress test.
  let seed = 42;
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };

  const keys: string[] = [orderBetween(null, null)];
  for (let step = 0; step < 2000; step += 1) {
    const at = rnd(keys.length + 1);
    const before = at === 0 ? null : keys[at - 1]!;
    const after = at === keys.length ? null : keys[at]!;
    const k = orderBetween(before, after);
    keys.splice(at, 0, k);

    assert.ok(isOrderKey(k), `step ${step}: ${k} is malformed`);
    for (let i = 1; i < keys.length; i += 1) {
      assert.ok(
        keys[i - 1]! < keys[i]!,
        `step ${step}: order broke — ${keys[i - 1]} !< ${keys[i]} at index ${i}`,
      );
    }
  }
  assert.equal(new Set(keys).size, keys.length, "a key was generated twice");
  // ⚠ And the growth stays sane. If this trips, the generator is padding rather
  // than bisecting — correct, but it would bloat a file over a long session.
  const longest = Math.max(...keys.map((k) => k.length));
  assert.ok(longest <= 12, `keys grew to ${longest} characters over 2000 inserts`);
});

/**
 * ⛔⛔ **THE STRESS TEST ABOVE CANNOT SEE THESE, AND THAT IS THE POINT OF THIS
 * ONE.** *"2000 random insertions never break the total order"* asserts an
 * INVARIANT, and mutations of the digit arithmetic below still satisfy it — the
 * keys come out DIFFERENT but they still sort correctly, so a property test over
 * ordering is structurally blind to them. The 2026-09-08 sweep found survivors in
 * `orderBetween` for exactly that reason.
 *
 * ▶▶ **So this pins the OUTPUT, which is what a minter's own unit test should
 * pin.** ⚠ That licence does not travel: `store/sheetStore.ts:3034`'s equivalence
 * turns on paste keys being PROVISIONAL and reconciled afterwards, so pinning
 * literal keys THERE would be pinning this function through a caller.
 *
 * ⚠⚠ **EVERY FIXTURE HERE IS A VALID ORDER KEY, AND THAT MATTERS.** A first
 * draft used `"a"` and `"aa"`, which `isOrderKey` REJECTS — no key may end in the
 * lowest digit — and `orderBetween(null, "a")` duly returned `"am"`, which is
 * GREATER than `"a"`. Pinning that would have pinned the behaviour of the
 * function on input it is never given. The `isOrderKey` assertions below are the
 * control against repeating it.
 */
test("⚠⚠ the keys themselves, not just their order — where the digit arithmetic slips", () => {
  // The control first: everything these assertions rest on is a key the scheme
  // would actually mint.
  for (const k of ["c", "ab", "bb", "an"]) assert.ok(isOrderKey(k), `${k} is not a valid order key`);

  /**
   * ⚠ Past the end of `before` reads as BELOW the alphabet — the sentinel is
   * `LOW - 1`, and `LOW` is 0, so it is `-1` and not `0`. Reading it as `0`
   * shifts every head-insert midpoint up a digit: 290 of the 6 786 valid pairs
   * measured move, so this is most head-insertions rather than a corner.
   */
  assert.equal(orderBetween(null, "c"), "an", "the head-insert midpoint moved");

  /**
   * ⚠⚠ THE CARRY BRANCH. `order.ts`'s comment on it says it is *"an OPTIMISATION,
   * not a correctness requirement… what it buys is SHORTER KEYS"* — so ordering
   * is untouched when it stops firing and only key LENGTH moves, which is why no
   * invariant test can reach it. 260 valid pairs differ.
   */
  assert.equal(orderBetween("ab", "bb"), "an", "the carry branch stopped firing — keys grow a place");

  // And the invariant still holds for both, so a wrong expectation above cannot
  // pass as a correct one.
  for (const [lo, hi] of [[null, "c"], ["ab", "bb"]] as [string | null, string][]) {
    const k = orderBetween(lo as never, hi as never);
    assert.ok(isOrderKey(k), `${k} is not a valid key`);
    if (lo !== null) assert.ok(lo < k, `${lo} < ${k}`);
    assert.ok(k < hi, `${k} < ${hi}`);
  }
});

// ---------------------------------------------------------------------------
// Key LENGTH (2026-10-06) — the bulk paths stay logarithmic
// ---------------------------------------------------------------------------

/**
 * ⚠⚠ **Why these exist.** Every test above is about ORDER, and the bug they could not see was
 * LENGTH: `initialOrders` and every importer's `orderBetween(prev, null)` loop minted keys that
 * grew a character every ~5 rows — ~2,000 characters at 10,000 rows, 10 MB of a 13 MB file — and
 * every one of those keys sorted perfectly. The stress test's `≤ 12` only covers RANDOM inserts,
 * which spread over every gap; a bulk path hammers one edge.
 *
 * The control for each bound sits in the same test: the length the CHAINED midpoint reached is
 * computed beside it, so a bound the old algorithm would also have met cannot pass for one.
 */

/** What every bulk path did before 2026-10-06: chain midpoints, each against the open top. */
function chainedMidpoints(count: number): string[] {
  // A local copy of the old append on purpose — `orderBetween(prev, null)` now STEPS, so the
  // module can no longer show the behaviour being guarded against.
  const D = "abcdefghijklmnopqrstuvwxyz";
  const out: string[] = [];
  let prev: string | null = null;
  for (let n = 0; n < count; n += 1) {
    if (prev === null) prev = "n";
    else {
      let prefix = "";
      for (let i = 0; ; i += 1) {
        const lo = i < prev.length ? D.indexOf(prev[i]!) : -1;
        if (26 - lo > 1) {
          prefix += D[Math.floor((lo + 26) / 2)]!;
          break;
        }
        prefix += D[lo]!;
      }
      prev = prefix.endsWith("a") ? prefix + "n" : prefix;
    }
    out.push(prev);
  }
  return out;
}
const longest = (keys: string[]): number => keys.reduce((m, k) => Math.max(m, k.length), 0);
function assertAscendingKeys(keys: string[], what: string): void {
  for (let i = 0; i < keys.length; i += 1) {
    assert.ok(isOrderKey(keys[i]), `${what}: ${keys[i]} at ${i} is not a well-formed key`);
    if (i > 0) assert.ok(keys[i - 1]! < keys[i]!, `${what}: ${keys[i - 1]} !< ${keys[i]} at ${i}`);
  }
}

test("⚠⚠ initialOrders at 10,000 rows: ascending, well-formed, and at most 6 characters", () => {
  const keys = initialOrders(10_000);
  assert.equal(keys.length, 10_000);
  assertAscendingKeys(keys, "initialOrders(10000)");
  assert.equal(new Set(keys).size, keys.length, "a key was minted twice");
  // The control: the chained algorithm this replaced, over the same count.
  assert.ok(longest(chainedMidpoints(10_000)) > 1_000, "control: the chained keys really were long");
  assert.ok(longest(keys) <= 6, `initialOrders(10000) minted a ${longest(keys)}-character key`);
  // ⚠ Deterministic — the migration's whole property.
  assert.deepEqual(initialOrders(10_000), keys);
});

test("⚠⚠ 10,000 consecutive APPENDS: ascending, well-formed, and at most 6 characters", () => {
  // Every importer, a paste past the last row and Enter on the last row run exactly this loop.
  const keys: string[] = [];
  let prev: string | null = null;
  for (let i = 0; i < 10_000; i += 1) {
    prev = orderBetween(prev, null);
    keys.push(prev);
  }
  assertAscendingKeys(keys, "appends");
  assert.ok(longest(chainedMidpoints(10_000)) > 1_000, "control: the chained appends really were long");
  assert.ok(longest(keys) <= 6, `10,000 appends minted a ${longest(keys)}-character key`);
});

test("⚠⚠ the append STEP, pinned — level edges, the dead-end skip, and an old long key", () => {
  // The output, for the reason the digit-arithmetic pin above gives: a mutant that mints
  // different-but-still-ascending keys passes every ordering test.
  for (const k of ["n", "y", "zaz", "zyz", "zz"]) assert.ok(isOrderKey(k), `control: ${k}`);
  assert.equal(orderBetween("n", null), "o", "level 0 counts one digit");
  assert.equal(orderBetween("y", null), "zab", "level 0 full: open level 1 at its bottom");
  assert.equal(orderBetween("zaz", null), "zbb", "never step onto a trailing 'a' — a dead end");
  assert.equal(orderBetween("zyz", null), "zzaab", "level 1 full: open level 2");
  assert.equal(orderBetween("zz", null), "zzaab", "a bare run of z's opens its own level");
  // ⚠ An append after a pre-2026-10-06 key is SHORT: the step truncates to its level's width.
  const old = "t" + "z".repeat(50) + "m";
  assert.ok(isOrderKey(old));
  assert.equal(orderBetween(old, null), "u", "an append after a 52-character key");
  assert.ok(orderBetween(old, null) > old);
});

test("⚠⚠ insert-between still works at EVERY position of a 10,000-row initial list", () => {
  // Short keys are worth nothing if they closed the gaps. Every gap, both ends included.
  const keys = initialOrders(10_000);
  for (let i = 0; i <= keys.length; i += 1) {
    const lo = i === 0 ? null : keys[i - 1]!;
    const hi = i === keys.length ? null : keys[i]!;
    const k = orderBetween(lo, hi);
    assert.ok(isOrderKey(k), `gap ${i}: ${k} is malformed`);
    if (lo !== null) assert.ok(lo < k, `gap ${i}: ${k} is not above ${lo}`);
    if (hi !== null) assert.ok(k < hi, `gap ${i}: ${k} is not below ${hi}`);
  }
});

test("⚠⚠ ordersBetween: a balanced run inside a NARROW gap stays short and inside it", () => {
  // The reconcile path: a 10,000-row block pasted between two neighbours that differ late.
  const [lo, hi] = ["nzm", "o"];
  const keys = ordersBetween(lo, hi, 10_000);
  assertAscendingKeys(keys, "ordersBetween(nzm, o)");
  assert.ok(lo < keys[0]! && keys.at(-1)! < hi, "the run escaped its bounds");
  assert.ok(longest(keys) <= lo.length + 6, `a run of 10,000 reached ${longest(keys)} characters`);
  // Open on either side, and the degenerate counts.
  assertAscendingKeys(ordersBetween(null, "c", 500), "open below");
  assertAscendingKeys(ordersBetween("x", null, 500), "open above");
  assert.deepEqual(ordersBetween("b", "d", 0), []);
  assert.deepEqual(ordersBetween("b", "d", 1), [orderBetween("b", "d")], "a run of one is the midpoint");
  assert.throws(() => ordersBetween("d", "b", 3), /does not sort before/);
  assert.throws(() => ordersBetween(null, null, -1), /not a count/);
});

test("⚠⚠ initialOrders' output, pinned — evenly spaced, not chained", () => {
  assert.deepEqual(initialOrders(5), ["c", "g", "n", "q", "t"]);
  assert.deepEqual(initialOrders(1), [FIRST_ORDER]);
  assert.deepEqual(initialOrders(0), []);
});
