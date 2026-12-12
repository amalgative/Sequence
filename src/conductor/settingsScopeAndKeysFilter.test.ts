/**
 * §18.1's `settings.scope` and `settings.setWorkspace`, and `keys.list`'s command
 * filter — three rows sweep twenty-three left alive, and all three are invisible
 * on the call an ordinary test makes.
 *
 * | row | the call that CANNOT see it | the call that can |
 * |---|---|---|
 * | `keys.list`'s `b.command === command` | `keys.list` with no `command` — the ternary takes its other branch | naming a command that some bindings carry and others do not |
 * | `settings.scope`'s `ws === undefined ? {} : { workspace: ws }` | a setting with NO workspace value — both readings resolve to the default | a setting WITH one, where inverted the rung disappears |
 * | `settings.setWorkspace`'s `x.setting.path === path` | a path that EXISTS — inverted, `find` still returns something truthy | a path that does NOT exist |
 *
 * ⛔⛔ **`settings.scope` INVERTED DELETES THE WORKSPACE RUNG FROM THE LADDER.**
 * `resolveScope` is handed `{}` instead of `{ workspace: ws }`, so a value the
 * firm has actually set stops being reported as applying and the answer falls
 * back to the default — **`settings.scope` is the surface §18.1 requires precisely
 * so that "a person changing a value that will be ignored is being lied to"
 * cannot happen, and inverted it is the thing doing the lying.** ⚠ The
 * complementary reading, `{ workspace: undefined }` when nothing is set, is
 * indistinguishable from `{}` — so **only the WITH-a-value direction
 * discriminates**, exactly as the period-band spreads did.
 *
 * ⚠⚠ **`settings.setWorkspace` inverted does not fail to find the setting — it
 * finds the WRONG one**, and then validates the incoming value against that
 * setting's declared type. On a path that does not exist it writes a workspace
 * value at a path no setting owns, and answers as though it succeeded.
 *
 * ⚠ Nothing here hardcodes a settings path or a binding count. Both are read out
 * of the product's own answers — `settings.list` for a real path,
 * `keys.list` for the unfiltered total — because a hardcoded count is the thing
 * this repository keeps finding wrong, and a keymap change would otherwise turn
 * this file red for no reason.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";

type Setting = { path: string; type: { kind: string }; value: unknown };
type Binding = { key: string; command: string };
/** ⚠ `stored.workspace` is the RECORD the store holds — `{ value, locked }` — not the bare value. */
type Scope = {
  path: string;
  applies: unknown;
  scope: string;
  stored: { workspace: { value: unknown } | null };
};

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const MISSING_PATH = "no.such.setting.path";

const allSettings = async () =>
  ok<{ settings: Setting[] }>(await conductor.dispatch("settings.list", {})).settings;

/** A real NUMBER setting, discovered rather than named. */
const aNumberSetting = async () => {
  const found = (await allSettings()).find((s) => s.type.kind === "number");
  assert.ok(found, "no number setting exists — this file needs one to author a workspace value");
  return found;
};

const scopeOf = async (path: string) => ok<Scope>(await conductor.dispatch("settings.scope", { path }));
const clearWorkspace = async (path: string) =>
  conductor.dispatch("settings.setWorkspace", { path, value: null, clear: true });

// ── keys.list — the command filter ──────────────────────────────────────────

test("⚠⚠ filtering by a command returns ONLY that command's bindings", async () => {
  const every = ok<{ bindings: Binding[] }>(await conductor.dispatch("keys.list", {})).bindings;
  const counts = new Map<string, number>();
  for (const b of every) counts.set(b.command, (counts.get(b.command) ?? 0) + 1);
  // ⚠ A command that some bindings carry and others do not — with every binding
  // sharing one command the two readings would return the same set.
  const [command, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  assert.ok(n > 0 && n < every.length, "the chosen command must be a proper subset of the bindings");

  const filtered = ok<{ bindings: Binding[] }>(await conductor.dispatch("keys.list", { command })).bindings;
  assert.equal(filtered.length, n, "the filter returned the wrong number of bindings");
  assert.equal(
    filtered.every((b) => b.command === command),
    true,
    "the filter returned bindings for OTHER commands — it is inverted",
  );
  assert.notEqual(filtered.length, every.length - n, "it returned everything BUT the command asked for");
});

test("⛔ KNOWN NEGATIVE: with no command the filter is not reached at all", async () => {
  const every = ok<{ bindings: Binding[] }>(await conductor.dispatch("keys.list", {})).bindings;
  assert.ok(every.length > 1, "the unfiltered list is the ternary's other branch and cannot discriminate");
});

// ── settings.setWorkspace — the path lookup ─────────────────────────────────

test("⚠⚠ a path that does NOT exist is refused, and writes nothing", async () => {
  const r = await conductor.dispatch("settings.setWorkspace", { path: MISSING_PATH, value: 1 });
  assert.match(errOf(r), /No such setting/, "a workspace value was written at a path no setting owns");
  const after = await scopeOf(MISSING_PATH);
  assert.equal(after.stored.workspace, null, "the refused write reached the store anyway");
});

test("⚠ a real path is accepted and stores the value", async () => {
  const s = await aNumberSetting();
  await clearWorkspace(s.path);
  ok(await conductor.dispatch("settings.setWorkspace", { path: s.path, value: 7 }));
  assert.deepEqual((await scopeOf(s.path)).stored.workspace, { value: 7 });
  await clearWorkspace(s.path);
});

// ── settings.scope — the workspace rung ─────────────────────────────────────

test("⚠⚠ a setting WITH a workspace value reports that value as applying", async () => {
  const s = await aNumberSetting();
  await clearWorkspace(s.path);
  const before = await scopeOf(s.path);
  assert.notEqual(before.scope, "workspace", "the fixture already had a workspace opinion");

  ok(await conductor.dispatch("settings.setWorkspace", { path: s.path, value: 7 }));
  const after = await scopeOf(s.path);
  assert.equal(after.scope, "workspace", "the workspace rung vanished from the ladder");
  assert.equal(after.applies, 7, "a value the firm set is not the one reported as applying");
  await clearWorkspace(s.path);
});

test("⛔ KNOWN NEGATIVE (does not discriminate): with NO workspace value it falls back", async () => {
  // `{}` and `{ workspace: undefined }` are the same to `resolveScope`, so this
  // direction passes under the mutant. Asserted because it is the contract.
  const s = await aNumberSetting();
  await clearWorkspace(s.path);
  const r = await scopeOf(s.path);
  assert.notEqual(r.scope, "workspace");
  assert.equal(r.stored.workspace, null);
});
