/**
 * `keymap.md` open item 1 — the user layer, and the cascade it finally exercises.
 *
 * ⚠⚠ **The registry has taken layers since it was written and was only ever handed
 * one.** `keys/index.ts` said "the user layer is not loaded yet … reading it needs
 * a decision about where it lives on the web" — and `configLoad`/`configSave` had
 * been that decision for weeks. Every test below would have passed against an
 * empty cascade; the load-bearing ones are those that put a SECOND layer in and
 * check it wins.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { KeyRegistry } from "../keys/registry";
import { parseUserBindings } from "./keybindingsStore";
import { detectPlatform, parseChord } from "../keys/chord";

const platform = detectPlatform();

const registry = (layers: { name: string; bindings: unknown[] }[]) =>
  new KeyRegistry(layers as never, platform);

const ALWAYS = {} as never;

/**
 * ⚠ `resolve` takes the PARSED chord, not the written one — `parseChord("F9")`
 * is `"f9"`. Resolving with the written form returns null and reads exactly like
 * a cascade that does not work; it cost time here before the probe was doubted.
 */
const at = (written: string) => parseChord(written)!;

// ── the cascade ───────────────────────────────────────────────────────────────

test("⚠⚠ a USER binding beats the shipped one for the same chord", () => {
  const r = registry([
    { name: "default", bindings: [{ key: "F9", command: "schedule.run" }] },
    { name: "user", bindings: [{ key: "F9", command: "schedule.explain" }] },
  ]);
  assert.equal(r.resolve(at("F9"), ALWAYS)?.command, "schedule.explain");
});

test("⚠ layer ORDER is what decides — the same two layers reversed reverse the answer", () => {
  const r = registry([
    { name: "user", bindings: [{ key: "F9", command: "schedule.explain" }] },
    { name: "default", bindings: [{ key: "F9", command: "schedule.run" }] },
  ]);
  assert.equal(r.resolve(at("F9"), ALWAYS)?.command, "schedule.run");
});

test("⚠⚠ `-command` UNBINDS a shipped default — the only way to turn one off", () => {
  const r = registry([
    { name: "default", bindings: [{ key: "F9", command: "schedule.run" }] },
    { name: "user", bindings: [{ key: "F9", command: "-schedule.run" }] },
  ]);
  assert.equal(r.resolve(at("F9"), ALWAYS), null, "the default survived the unbind");
});

test("⚠ applyLayer appends, so a layer added AFTER construction still wins", () => {
  // This is the whole reason `applyLayer` is public: the user layer is read from
  // storage, which is async, and the registry is a singleton every consumer holds.
  const r = registry([{ name: "default", bindings: [{ key: "F9", command: "schedule.run" }] }]);
  assert.equal(r.resolve(at("F9"), ALWAYS)?.command, "schedule.run");
  r.applyLayer({ name: "user", bindings: [{ key: "F9", command: "schedule.explain" }] } as never);
  assert.equal(r.resolve(at("F9"), ALWAYS)?.command, "schedule.explain");
});

test("⚠ a binding the user did NOT touch keeps its shipped chord", () => {
  const r = registry([
    {
      name: "default",
      bindings: [
        { key: "F9", command: "schedule.run" },
        { key: "F5", command: "view.refresh" },
      ],
    },
    { name: "user", bindings: [{ key: "F9", command: "schedule.explain" }] },
  ]);
  assert.equal(r.resolve(at("F5"), ALWAYS)?.command, "view.refresh");
});

/**
 * ⚠⚠ **`resolve` and `chordsFor` rank layers by DIFFERENT mechanisms**, and only
 * one of them was covered until a mutation exposed it.
 *
 * - `resolve` (chord → what FIRES) scans insertion order backwards, so appending
 *   a layer is enough.
 * - `chordsFor` (command → what a MENU LABEL says) sorts by `layerIndex`
 *   descending. Without a distinct index per layer, a rebound command would still
 *   be advertised with the SHIPPED chord — the menu telling you to press one key
 *   while another one works.
 *
 * `shortcutLabel`'s own doc promises the opposite: "if they have rebound it, the
 * menu now says what they chose rather than what we shipped."
 */
test("⚠⚠ a rebound command is ADVERTISED with the user's chord, not the shipped one", () => {
  const r = registry([
    { name: "default", bindings: [{ key: "F9", command: "schedule.run" }] },
    { name: "user", bindings: [{ key: "F8", command: "schedule.run" }] },
  ]);
  assert.equal(
    r.chordsFor("schedule.run")[0],
    at("F8"),
    "the menu would say F9 while F8 is what works",
  );
});

test("⚠ with no user layer the shipped chord is still what is advertised", () => {
  const r = registry([{ name: "default", bindings: [{ key: "F9", command: "schedule.run" }] }]);
  assert.equal(r.chordsFor("schedule.run")[0], at("F9"));
});

// ── problems are reported, never silently dropped (invariant 8) ───────────────

test("⚠ an unreadable CHORD is reported with its source, not swallowed", () => {
  // ⚠ `Ctrl+` — a modifier with no key. Note that `parseChord` is otherwise
  // permissive: "NotAChord+++" parses to "notachord" rather than failing, so a
  // test written around that string asserts nothing.
  const r = registry([{ name: "user", bindings: [{ key: "Ctrl+", command: "x" }] }]);
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].source, "user");
  assert.match(r.problems[0].reason, /not a chord/);
});

test("⚠⚠ a binding with an unreadable WHEN clause is SKIPPED, never made always-on", () => {
  // `Delete` with a broken guard would clear cells from inside the filter box.
  const r = registry([
    { name: "user", bindings: [{ key: "F9", command: "row.delete", when: "!!!" }] },
  ]);
  assert.equal(r.resolve(at("F9"), ALWAYS), null, "a broken guard must not fire everywhere");
  assert.equal(r.problems.length, 1);
});

test("⚠ one bad binding does not cost the good ones in the same layer", () => {
  const r = registry([
    {
      name: "user",
      bindings: [
        { key: "Ctrl+", command: "x" },
        { key: "F9", command: "schedule.explain" },
      ],
    },
  ]);
  assert.equal(r.resolve(at("F9"), ALWAYS)?.command, "schedule.explain");
  assert.equal(r.problems.length, 1);
});

// ── parsing a stored file ─────────────────────────────────────────────────────

test("nothing stored is no bindings, not a crash", () => {
  assert.deepEqual(parseUserBindings(null), []);
  assert.deepEqual(parseUserBindings(""), []);
});

test("⚠ a file that is not JSON, or not an ARRAY, yields nothing rather than throwing", () => {
  // The app must start. A corrupt file costs the user their rebinds; it must not
  // cost them the product.
  assert.deepEqual(parseUserBindings("{{{"), []);
  assert.deepEqual(parseUserBindings('{"key":"F9"}'), []);
  assert.deepEqual(parseUserBindings("null"), []);
});

test("⚠⚠ ONE malformed entry costs that entry, never the file", () => {
  const raw = JSON.stringify([
    { key: "F9", command: "schedule.explain" },
    { key: 42, command: "broken" },
    { key: "F8", command: "view.refresh", when: "gridFocused" },
  ]);
  const out = parseUserBindings(raw);
  assert.equal(out.length, 2, "a binding written by a later build must not cost the rest");
  assert.deepEqual(out.map((b) => b.key), ["F9", "F8"]);
});

test("⚠ an unknown FIELD is refused rather than carried — the schema is strict", () => {
  // Carrying it would let a typo'd `wen:` look accepted while never guarding
  // anything, which is the silent half of a broken binding.
  const raw = JSON.stringify([{ key: "F9", command: "x", wen: "gridFocused" }]);
  assert.deepEqual(parseUserBindings(raw), []);
});

test("the round trip survives", () => {
  const bindings = [{ key: "F9", command: "schedule.explain", when: "gridFocused" }];
  assert.deepEqual(parseUserBindings(JSON.stringify(bindings)), bindings);
});

// ── the double-apply race ─────────────────────────────────────────────────────

/**
 * ⚠⚠ **Found by DRIVING, not by this file.** `hydrate` guarded with
 * `if (get().applied) return` and set the flag AFTER awaiting storage —
 * check-then-act across a suspension point. React's StrictMode runs effects twice
 * in development, so both calls passed the guard and the layer was applied twice:
 * every user binding appeared twice in the Shortcuts panel, on every launch.
 *
 * ⚠ The tests above call `hydrate` once and were green throughout. A store test
 * that never runs two callers concurrently cannot see a race, which is worth
 * remembering before treating a green store suite as evidence of one.
 */
test("⚠⚠ two concurrent hydrates apply the layer ONCE", async () => {
  const { useKeybindingsStore } = await import("./keybindingsStore");
  const { keys } = await import("../keys");
  const before = keys.all().length;

  // ⚠ A reader that actually RETURNS bindings and suspends first. Without both,
  // the layer is never applied in Node and this test cannot fail — which is what
  // the first version of it did.
  const read = async () => {
    await Promise.resolve();
    return JSON.stringify([{ key: "F13", command: "test.concurrent" }]);
  };

  const store = useKeybindingsStore.getState();
  await Promise.all([store.hydrate(read), store.hydrate(read)]);

  const added = keys.all().filter((b) => b.command === "test.concurrent");
  assert.equal(added.length, 1, `the layer was applied ${added.length} times`);
  assert.equal(keys.all().length, before + 1);
  assert.equal(useKeybindingsStore.getState().applied, true);
});

test("⚠ a later hydrate after settling is also a no-op", async () => {
  const { useKeybindingsStore } = await import("./keybindingsStore");
  const { keys } = await import("../keys");
  const before = keys.all().length;
  await useKeybindingsStore
    .getState()
    .hydrate(async () => JSON.stringify([{ key: "F14", command: "test.again" }]));
  assert.equal(keys.all().length, before, "a settled store re-applied the layer");
});

test("⚠ storage being unavailable claims the flag anyway — no retry loop", async () => {
  // The failure is a missing surface, not a transient, and re-entering would risk
  // the double-apply above.
  const { useKeybindingsStore } = await import("./keybindingsStore");
  await useKeybindingsStore.getState().hydrate(async () => {
    throw new Error("no storage");
  });
  assert.equal(useKeybindingsStore.getState().applied, true);
});

test("⚠⚠ applying an EMPTY user layer is EQUIVALENT — proved against the registry", () => {
  /**
   * ⚠⚠ **A survivor from sweep fourteen, and it is not a gap.**
   * `if (bindings.length > 0) keys.applyLayer({ name: "user", bindings })`
   * mutated to `>= 0` applies an empty layer on every hydrate, and **nothing
   * observable changes**: `addLayer` iterates `layer.bindings`, so an empty
   * layer adds no entry to `byChord` and no entry to `problems`. Its only other
   * effect is a `private layerCount++`, used solely to order layers RELATIVELY
   * — shifting every later index by one leaves every comparison identical.
   *
   * ⛔ **The guard stays anyway.** It is the difference between a person having
   * NO user layer and having an empty one, and `keys/defaults.ts` draws exactly
   * that distinction for deliberately-unbound commands. **An equivalence today
   * is not a licence to delete the line** — it is a fact about this build.
   *
   * ⚠ Proved rather than argued: the same registry is compared before and after,
   * and then a real layer is applied to show the comparison can tell them apart.
   */
  const platform = detectPlatform();
  const shipped = { name: "shipped", bindings: [{ key: "Ctrl+S", command: "file.save" }] };
  const reg = new KeyRegistry([shipped], platform);

  // ⚠ `all()` and `conflicts()` are the registry's whole observable surface
   // besides `problems` — if an empty layer changed anything, it would show here.
  const probe = () =>
    JSON.stringify({
      all: reg.all().map((b) => `${b.chord ?? ""}:${b.command}`).sort(),
      conflicts: reg.conflicts().length,
      problems: reg.problems.length,
    });

  const before = probe();
  reg.applyLayer({ name: "user", bindings: [] });
  assert.equal(probe(), before, "an empty layer changed what the registry resolves");

  // The control: a real layer DOES change it, so the probe can tell them apart.
  reg.applyLayer({ name: "user", bindings: [{ key: "Ctrl+S", command: "file.saveAs" }] });
  assert.notEqual(probe(), before, "the probe cannot see a layer at all");
});
