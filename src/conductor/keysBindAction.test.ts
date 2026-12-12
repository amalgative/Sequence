/**
 * `keymap.md`'s `keys.bind` — the replace-by-chord-AND-command filter, and the
 * optional `when` clause. Sweep twenty-three left all four alive.
 *
 * ⚠⚠ **THE FILTER IS A GUARD OVER TWO IDENTITIES, SO IT NEEDS A FIXTURE PER
 * TERM.** `!(b.key === key && b.command === command)` keeps everything except the
 * exact pair being rebound, and the three recorded mutants each break it a
 * different way:
 *
 * | mutant | what it removes instead | what disappears |
 * |---|---|---|
 * | `b.key !== key && b.command === command` | same command, DIFFERENT key | your other chord for that command |
 * | `b.key === key && b.command !== command` | same key, DIFFERENT command | your other command on that chord |
 * | `b.key === key \|\| b.command === command` | either match | both of the above at once |
 *
 * ⛔⛔ **A FIXTURE HOLDING ONLY THE PAIR BEING REBOUND CANNOT SEE ANY OF THEM.**
 * With one binding in the layer, every reading removes it and re-adds it, and all
 * four produce an identical file. The fixture below therefore carries **all four
 * combinations** of two chords and two commands, so each term has a row that only
 * it can move.
 *
 * ⚠⚠ **AND THE COUNT ALONE WOULD NOT KILL TWO OF THEM.** Under the first two
 * mutants the layer still ends with FOUR bindings — one is dropped and the rebound
 * pair is added twice — so `total` is unchanged and only the SET is wrong. This
 * file's own recurring finding: *a count that agrees under the mutant is the
 * commonest way one of these guards proves nothing.* Every assertion below is on
 * the set, and the duplicate check is what makes the re-add visible.
 *
 * ⚠ `setBindings` persists through `configSave`, which throws in Node and is
 * swallowed by design — so the store's `bindings` array is the observable, and it
 * is the right one: `keys.bind` takes effect on RESTART, and the file is the whole
 * product of the action.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useKeybindingsStore, type UserBinding } from "../state/keybindingsStore";

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};

const KEY = "F9", OTHER_KEY = "F10";
const CMD = "schedule.run", OTHER_CMD = "schedule.explain";

/**
 * All four combinations of two chords and two commands. ⚠ Each row exists to be
 * moved by exactly one mutant; drop any of them and that term stops being tested.
 */
const seed = (): UserBinding[] => [
  { key: KEY, command: CMD },              // the pair being rebound — must be REPLACED
  { key: OTHER_KEY, command: CMD },        // same command, other chord — mutant 1 removes this
  { key: KEY, command: OTHER_CMD },        // same chord, other command — mutant 2 removes this
  { key: OTHER_KEY, command: OTHER_CMD },  // touches neither term — the control row
];

const reset = () => useKeybindingsStore.setState({ bindings: seed(), applied: false });
const layer = () => useKeybindingsStore.getState().bindings;
const shape = () =>
  layer()
    .map((b) => `${b.key}|${b.command}|${b.when ?? ""}`)
    .sort();

test("⚠ the fixture carries all four combinations — or a term below is untested", () => {
  reset();
  assert.equal(layer().length, 4);
  assert.deepEqual(shape(), [
    `${OTHER_KEY}|${OTHER_CMD}|`,
    `${OTHER_KEY}|${CMD}|`,
    `${KEY}|${OTHER_CMD}|`,
    `${KEY}|${CMD}|`,
  ].sort());
});

test("⚠⚠ rebinding a pair REPLACES exactly that pair and leaves the other three", async () => {
  reset();
  const r = ok<{ total: number }>(
    await conductor.dispatch("keys.bind", { key: KEY, command: CMD, when: "grid" }),
  );
  assert.deepEqual(shape(), [
    `${OTHER_KEY}|${OTHER_CMD}|`,
    `${OTHER_KEY}|${CMD}|`,
    `${KEY}|${OTHER_CMD}|`,
    `${KEY}|${CMD}|grid`,
  ].sort());
  assert.equal(r.total, 4);
});

test("⚠⚠ the SAME COMMAND on a DIFFERENT chord survives — it is a different binding", async () => {
  reset();
  await conductor.dispatch("keys.bind", { key: KEY, command: CMD, when: "grid" });
  const kept = layer().filter((b) => b.key === OTHER_KEY && b.command === CMD);
  assert.equal(kept.length, 1, `rebinding ${KEY} removed the ${OTHER_KEY} binding for the same command`);
});

test("⚠⚠ the SAME CHORD with a DIFFERENT command survives — also a different binding", async () => {
  reset();
  await conductor.dispatch("keys.bind", { key: KEY, command: CMD, when: "grid" });
  const kept = layer().filter((b) => b.key === KEY && b.command === OTHER_CMD);
  assert.equal(kept.length, 1, `rebinding ${CMD} removed the other command on ${KEY}`);
});

test("⚠⚠ and the rebound pair appears ONCE — the filter must remove before the re-add", async () => {
  reset();
  await conductor.dispatch("keys.bind", { key: KEY, command: CMD, when: "grid" });
  const same = layer().filter((b) => b.key === KEY && b.command === CMD);
  assert.equal(same.length, 1, "the old binding was not removed, so the pair is now in the file twice");
  assert.equal(same[0].when, "grid", "the surviving copy is the stale one");
});

test("⚠ a pair not already present is simply added, leaving all four", async () => {
  reset();
  ok(await conductor.dispatch("keys.bind", { key: "F11", command: "schedule.levelResources" }));
  assert.equal(layer().length, 5);
});

// ── the optional `when` clause ───────────────────────────────────────────────

test("⚠⚠ a given `when` reaches the stored binding — under the mutant it is dropped", async () => {
  reset();
  await conductor.dispatch("keys.bind", { key: KEY, command: CMD, when: "grid && !editing" });
  const bound = layer().find((b) => b.key === KEY && b.command === CMD)!;
  assert.equal(bound.when, "grid && !editing", "the `when` clause was dropped — the binding is now always-on");
});

test("⚠⚠ and an OMITTED `when` leaves no `when` key at all, not an undefined one", async () => {
  reset();
  await conductor.dispatch("keys.bind", { key: KEY, command: CMD });
  const bound = layer().find((b) => b.key === KEY && b.command === CMD)!;
  assert.deepStrictEqual(
    bound,
    { key: KEY, command: CMD },
    "an explicit `when: undefined` was written into the layer — it serialises into keybindings.json as a key",
  );
});

test("⚠ the answer reports the clause, and `null` when there is none", async () => {
  reset();
  const withWhen = ok<{ bound: { when: string | null } }>(
    await conductor.dispatch("keys.bind", { key: KEY, command: CMD, when: "grid" }),
  );
  assert.equal(withWhen.bound.when, "grid");
  reset();
  const without = ok<{ bound: { when: string | null } }>(
    await conductor.dispatch("keys.bind", { key: KEY, command: CMD }),
  );
  assert.equal(without.bound.when, null);
});
