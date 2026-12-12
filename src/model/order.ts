/**
 * Sibling order as a **fractional index** — `plan.md` D14, resolved 2026-07-30.
 *
 * A row's position among its siblings is a short string, and inserting between two
 * rows means generating a string that sorts strictly between their keys. No
 * renumbering, no coordination, and two people inserting in the same place at the
 * same time produce *different* keys rather than the same number for different
 * rows.
 *
 * ⚠ **The wire already assumed this.** `RowOp.order` is documented "sort key among
 * siblings. Opaque; the server never interprets it" — nobody writes that field for
 * an integer. This is the shape the design was built around; the model was the part
 * that had not caught up.
 *
 * ## Why not the obvious alternatives
 *
 * - **The array index**, which is what Sequence used before this. An index is not a
 *   sort key: inserting renumbers everything after it, so two concurrent inserts
 *   produce the same number for different rows and the result depends on whose
 *   packet arrived first. That is why structural sync could not ship.
 * - **Integers with gaps** (1000, 2000, …). The gaps run out, and closing them is a
 *   renumber — the same collision arriving later and louder.
 * - **A list CRDT.** Correct under any interleaving, and a second merge engine
 *   beside `sync-core`'s LWW, which `../CLAUDE.md` warns against directly.
 *
 * ## The one rule the whole scheme rests on
 *
 * ⚠ **A key never ends in the lowest digit.** There is no string between `"a"` and
 * `"aa"` — anything starting with `a` and longer sorts *after* `"a"`, and to sort
 * before `"aa"` it would need a digit below `a`, which does not exist. So a key
 * ending in `a` is a dead end with nothing insertable before it, and every key this
 * module produces is normalised away from one. **A first draft of this file got that
 * wrong**: `before("b")` returned `"a"`, which is a valid-looking key you can never
 * insert ahead of.
 *
 * ## Key LENGTH — logarithmic for every bulk path (2026-10-06)
 *
 * ⚠⚠ **Until 2026-10-06 an append took the MIDPOINT of the space above the last key**, and
 * halving the room on every call grows a key one character every ~5 rows: `initialOrders` and
 * every importer's `orderBetween(prev, null)` loop handed a 10,000-row programme keys up to
 * ~2,000 characters — 10 MB of a 13 MB `.amsq`. Two changes fix it, neither touching the alphabet:
 *
 * - **An append STEPS** (`keyAfter`): a counter whose width grows with a run of leading `z`s,
 *   so the n-th consecutive append is about 2·log₂₆(n) characters (5 at 10,000 appends).
 * - **A known-length run is BALANCED** (`ordersBetween`): `initialOrders`, and every run of
 *   rows `reconcileOrders` re-keys together, bisect the gap recursively — log₂₆(n) + a few.
 *
 * ⚠ **Keys still GROW when rows are repeatedly inserted at the same INTERIOR point** — one
 * character every ~5 inserts, as before: an interior insert has no length to plan for. There is
 * **no rebalancing in a room**: rewriting every key to shorten them is a renumber wearing a
 * different hat, and it would fight with anyone editing concurrently — the exact failure this
 * exists to avoid. A sheet with NO room is compacted on open past a bound —
 * `rowOrder.ts`'s `compactOrders`, the only place an existing key is ever rewritten for length.
 */

/**
 * The digits, in sort order.
 *
 * ⚠ **An ASCII range whose byte order matches its character order**, because the
 * scheme rests on plain `<` on strings. Lower-case only: mixing cases would put `Z`
 * before `a`, and mixing digits with letters puts `9` before `A` — both sort
 * correctly by byte and read as wrong to a person, which is the worst combination
 * for something that appears in a debug log.
 */
const DIGITS = "abcdefghijklmnopqrstuvwxyz";
const LOW = 0;
const HIGH = DIGITS.length - 1;
const MID = DIGITS[Math.floor(DIGITS.length / 2)]!; // "n"

/** The key a first-and-only row gets. */
export const FIRST_ORDER = MID;

/** The alphabet as a char-code range — `isOrderKey`'s test. */
const FIRST_CODE = DIGITS.charCodeAt(LOW);
const LAST_CODE = DIGITS.charCodeAt(HIGH);
// ⚠ A range test is a membership test only while the alphabet is ONE contiguous ascending run —
// asserted at load, so an alphabet edited into gaps fails loudly instead of accepting a gap.
if ([...DIGITS].some((d, i) => d.charCodeAt(0) !== FIRST_CODE + i)) {
  throw new Error("order.ts: DIGITS must be one contiguous ascending ASCII run");
}

/** Is this a well-formed key — non-empty, in-alphabet, and not a dead end? */
export function isOrderKey(key: unknown): key is string {
  if (typeof key !== "string" || key.length === 0) return false;
  // ⚠ The same test as `[...key].every(DIGITS.includes)` without allocating per key or per
  // character. `reconcileOrders` asks this of every row on every commit, and keys WERE long:
  // before 2026-10-06 `initialOrders` over a 10,000-row import handed out keys up to ~2,000
  // characters — ten million characters a commit — and a shared file written then still carries
  // them (`compactOrders` leaves a room's keys alone). The array spread was a tenth of an edit
  // (2026-10-02); a `Set` lookup per character was still a third of the commit's repair
  // (2026-10-03). A UTF-16 unit outside the alphabet (a surrogate half included) is outside the
  // range, so it fails as before.
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    if (c < FIRST_CODE || c > LAST_CODE) return false;
  }
  return key.charCodeAt(key.length - 1) !== FIRST_CODE;
}

/** Digit value at `i`, or a sentinel below/above the alphabet when past the end. */
const digitAt = (key: string | null, i: number, whenPast: number): number =>
  key === null || i >= key.length ? whenPast : DIGITS.indexOf(key[i]!);

/**
 * ⚠ A key ending in the lowest digit can never be inserted before, so extend it to
 * the middle of its own next place. `"a"` becomes `"an"`, which still sorts where
 * `"a"` did relative to everything else — `"a" < "an" < "b"` — while leaving room
 * on both sides.
 */
const normalise = (key: string): string => (key.endsWith(DIGITS[LOW]!) ? key + MID : key);

/** The wrong-way-round guard every minter shares — see `orderBetween`. */
function assertOrdered(before: string | null, after: string | null): void {
  if (before !== null && after !== null && before >= after) {
    throw new Error(
      `orderBetween: ${JSON.stringify(before)} does not sort before ${JSON.stringify(after)}`,
    );
  }
}

/**
 * The MIDPOINT key strictly between `before` and `after`; either may be `null` for "the
 * start" or "the end". This was `orderBetween` itself until 2026-10-06, and still is for
 * every case but an open-ended append (see `orderBetween`). The caller has checked order.
 */
function midpoint(before: string | null, after: string | null): string {
  if (before === null && after === null) return FIRST_ORDER;

  let prefix = "";
  for (let i = 0; ; i += 1) {
    // ⚠ Past the end of `before` reads as BELOW the alphabet and past the end of
    // `after` as ABOVE it, which is exactly how string comparison treats a prefix:
    // "ab" < "abc", and "abc" < "b".
    const lo = digitAt(before, i, LOW - 1);
    const hi = digitAt(after, i, HIGH + 1);

    if (hi - lo > 1) {
      // Room at this place: take the midpoint digit.
      return normalise(prefix + DIGITS[Math.floor((lo + hi) / 2)]!);
    }
    if (hi - lo === 1 && lo >= LOW) {
      // Adjacent digits, and `before` supplied the lower one — carry it and look a
      // place deeper. ⚠ Past here `after` constrains nothing: the key already
      // starts with a digit BELOW `after`'s, so whatever follows keeps it below.
      //
      // ⚠ **This branch is an OPTIMISATION, not a correctness requirement**, and a
      // mutation proved it: deleting it leaves every test green, because keeping a
      // bound that no longer binds only ever over-constrains. What it buys is
      // shorter keys — between `"a"` and `"ba"` it yields `"am"` where the general
      // path yields `"aam"`. Worth keeping, worth knowing it is not load-bearing,
      // and NOT worth "simplifying away" without re-measuring key growth.
      prefix += DIGITS[lo]!;
      after = null;
      continue;
    }
    // ⚠ **The digits coincide — carry one and keep BOTH bounds.** Either they are
    // equal, or `before` is exhausted and `after` sits on the lowest digit, which
    // amounts to the same thing: this place cannot separate them, so the search
    // continues one deeper with `after` still in force.
    //
    // Two drafts got this wrong and the stress test caught both. The first dropped
    // `after` whenever `hi <= lo`, so `orderBetween("an", "at")` returned `"at"` —
    // a new row landing exactly on its neighbour. The second dropped it whenever the
    // digits were adjacent, so `orderBetween(null, "am")` returned `"am"`, which is
    // the same collision reached from the other side.
    prefix += DIGITS[Math.max(lo, LOW)]!;
  }
}

/**
 * A key strictly ABOVE `before`, for an append — a STEP, not a midpoint.
 *
 * ⚠⚠ **Why not the midpoint of the space above.** The space above the last key is the one gap
 * that is re-split on every append, and halving it each time spends a character every ~5 rows
 * (`n t w y z zm zt …`) — linear growth, ~2,000 characters at 10,000 rows. A step instead
 * counts upward in a fixed width, and the width grows only when a counter fills:
 *
 * - a key opening with `k` copies of the top digit (`z`) is on LEVEL `k`, and level `k`
 *   counts in `k + 1` digits after those `z`s — level 0 is one digit (`n` steps `o p … y`); level 1 is
 *   `zab…zyz`; level 2 is `zzaab…`;
 * - a counter that would reach `z` in its first digit has filled its level, so the next key is
 *   the FIRST of level `k + 1`: `k + 1` `z`s, then `a…ab`;
 * - every level-`k + 1` key sorts above every level-`k` one, because it carries a `z` where
 *   they carry something lower.
 *
 * Level `k` holds ~25·26ᵏ keys and costs `2k + 1` characters, so the n-th consecutive append is
 * ~2·log₂₆(n): 3 characters by ~600 appends, 5 by ~16,000, 7 by ~400,000.
 *
 * ⚠ **The counter skips a trailing lowest digit** — `isOrderKey`'s dead-end rule (see the
 * header). `…az` steps to `…bb`, never `…ba`.
 *
 * ⚠ **A `before` longer than its level's width is TRUNCATED before the step**, which is what
 * lets an append after an old 2,000-character key come back short: the step is strictly above
 * the truncated prefix, so it is strictly above everything that prefix begins.
 */
function keyAfter(before: string): string {
  let k = 0;
  while (k < before.length && before.charCodeAt(k) === LAST_CODE) k += 1;
  const width = k + 1;
  // ⚠ Past the end reads as the LOWEST digit: `"m"` pads to `"maa"`, which `"m"` is a prefix of,
  // so anything above the padded counter is above `"m"` too.
  const d: number[] = [];
  for (let i = 0; i < width; i += 1) d.push(digitAt(before, k + i, LOW));
  const step = (): boolean => {
    for (let i = width - 1; i >= 0; i -= 1) {
      if (d[i]! < HIGH) {
        d[i] = d[i]! + 1;
        return true;
      }
      d[i] = LOW;
    }
    return false; // carried out of the first digit
  };
  let fits = step();
  if (fits && d[width - 1] === LOW) fits = step(); // never end on the dead-end digit
  if (!fits || d[0] === HIGH) {
    // The level is full: open the next one at its bottom.
    return DIGITS[HIGH]!.repeat(k + 1) + DIGITS[LOW]!.repeat(k + 1) + DIGITS[LOW + 1]!;
  }
  return DIGITS[HIGH]!.repeat(k) + d.map((x) => DIGITS[x]!).join("");
}

/**
 * A key strictly between `before` and `after`; either may be `null` for "the start"
 * or "the end" of the list.
 *
 * ⚠ **`before` must sort before `after`.** Passing them the wrong way round is a
 * caller bug that would otherwise produce a key outside the range and silently
 * reorder the sheet, so it throws rather than guessing.
 *
 * ⚠ **An append (`after === null`, `before` given) STEPS — `keyAfter` — and every other case
 * takes the midpoint.** Appending is the one insertion that repeats at the same edge without
 * end (an importer's loop, a paste past the last row, Enter on the last row), so it is the one
 * that must not spend a character every few calls. A head insert (`before === null`) keeps the
 * midpoint: it is rare, and its output is pinned in `order.test.ts`.
 */
export function orderBetween(before: string | null, after: string | null): string {
  assertOrdered(before, after);
  if (before !== null && after === null) return keyAfter(before);
  return midpoint(before, after);
}

/**
 * `count` keys strictly between `before` and `after`, ascending — a BALANCED run.
 *
 * ⚠ **Bisected, not chained.** Chaining from one key to the next re-splits the gap that just
 * shrank, which grows a character every few keys toward whichever bound is fixed — the bug this
 * replaced (2026-10-06). Bisecting takes the midpoint of the whole gap first, then of each half,
 * so every key is about log₂(count) halvings deep: log₂₆(count) plus a character or two.
 *
 * ⚠ **`count === 1` is exactly the midpoint of the gap**, so a single re-key in
 * `reconcileOrders` mints the key it always did.
 *
 * ⚠ **Deterministic** — a pure function of its three arguments.
 */
export function ordersBetween(before: string | null, after: string | null, count: number): string[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new Error(`ordersBetween: ${count} is not a count`);
  }
  assertOrdered(before, after);
  const out = new Array<string>(count);
  // Each entry: fill `out[lo..hi)` with keys strictly inside (a, b). An explicit stack rather than
  // recursion — the depth is only log₂(count) here, but an unbalanced split must not be able to
  // turn a long run into a stack overflow instead of a long key.
  const todo: [number, number, string | null, string | null][] = [[0, count, before, after]];
  for (let job = todo.pop(); job !== undefined; job = todo.pop()) {
    const [lo, hi, a, b] = job;
    if (lo >= hi) continue;
    const m = (lo + hi) >>> 1;
    const key = midpoint(a, b);
    out[m] = key;
    todo.push([lo, m, a, key], [m + 1, hi, key, b]);
  }
  return out;
}

/**
 * Keys for `count` rows, evenly spaced — for a fresh sheet or a migration.
 *
 * ⚠ **Deterministic**, which is what makes the migration safe: every client that
 * loads the same pre-D14 file computes the same keys, so the sheet opens with
 * exactly the order it had, and two people opening it independently agree without
 * having spoken.
 *
 * ⚠⚠ **Balanced since 2026-10-06** (`ordersBetween`), so the keys are ~log₂₆(count) long where
 * the chained version reached ~2,000 characters at 10,000 rows. ⚠ That changes WHICH keys a
 * pre-D14 (schema-1) file migrates to, between a build before that date and one after. It does
 * not break the property above: agreement matters for two clients reaching the same ROOM, and a
 * schema-1 file carries no `roomId` (that arrived at schema 3), so no room can hold two
 * independent migrations of one — whoever publishes it seeds the room with their keys.
 */
export function initialOrders(count: number): string[] {
  return ordersBetween(null, null, count);
}
