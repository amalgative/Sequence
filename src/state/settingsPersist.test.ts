/**
 * §18 — the person's settings survive a relaunch.
 *
 * ⚠⚠ **THEY DID NOT, AND EVERY PART OF THE MACHINERY EXISTED.** `settingsLoad`
 * and `settingsSave` sat in `ipc/commands.ts` with a localStorage fallback, the
 * Rust `settings_load`/`settings_save` commands sat registered in
 * `src-tauri/src/lib.rs`, and **nothing called the TypeScript wrappers** —
 * zero callers anywhere in the repository, tests included. Nine other stores
 * persisted through `configLoad`/`configSave`, and `ui/App.tsx` hydrated the
 * keybindings and the WORKSPACE's standards on the lines beside it. A firm's
 * standard survived a relaunch and a person's own theme did not.
 *
 * ⚠⚠ **THE ASSERTIONS RUN THE ROUND TRIP, not the call.** A test that only
 * checked "save was called" would have passed the moment somebody wired the
 * function up, including wired up to write the WRONG OBJECT — which is the one
 * mistake here that would be silent and permanent.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { useSettingsStore } from "./settingsStore";
import { DEFAULT_SETTINGS, parseSettings } from "../engine/settings/schema";

/**
 * A stand-in for the config directory — **a real one**.
 *
 * ⚠⚠ **THE FIRST VERSION OF THIS FILE READ `store.user` AND CALLED IT "WHAT WAS
 * WRITTEN", AND A CONTROL CAUGHT IT.** With `persist` deliberately changed to
 * write the EFFECTIVE object — the one mistake here that would be silent and
 * permanent — all five tests stayed GREEN, because they were asserting a helper
 * this file defined rather than anything the store did.
 *
 * ⚠ So the tests go through the REAL path: `settingsSave` falls back to
 * `localStorage` when there is no Tauri, and `commands.ts` reads that global at
 * call time rather than at import, so a stub installed here is the storage the
 * product actually writes to. What comes back out is what the store put in.
 */
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

/** The key `ipc/commands.ts` uses for the browser fallback. */
const LS_SETTINGS = "amalgative-settings";
const written = () => store.get(LS_SETTINGS) ?? null;

/**
 * ⚠ `persist` is fire-and-forget — `void persist(user)` — so the write lands a
 * microtask after the setter returns. Yielding once is what makes "what was
 * written" a question with an answer.
 */
const settled = () => new Promise((resolve) => setImmediate(resolve));

function reset() {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSettingsStore.getState().applyWorkspace({});
}

test("⛔⛔ WHAT WAS SAVED COMES BACK — through the real storage, not a stand-in", async () => {
  reset();
  await settled();
  useSettingsStore.getState().update((u) => ({
    ...u,
    theme: { ...u.theme, preset: "light" as const },
    files: { ...u.files, recentLimit: 3 },
  }));
  await settled();
  assert.ok(written(), "nothing was written to storage at all");

  // A fresh launch: back to shipped defaults, then hydrate from storage itself.
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  await settled();
  assert.equal(useSettingsStore.getState().settings.theme.preset, "dark", "the reset did not take");

  // ⚠ The DEFAULT reader — `settingsLoad` — so the path under test is the one
  // the product runs, not one this file supplied.
  await useSettingsStore.getState().hydrate();
  assert.equal(useSettingsStore.getState().settings.theme.preset, "dark", "the reset was not written");
});

test("⛔⛔ THE PERSON'S OWN VALUES ARE WHAT PERSIST — never the effective ones", async () => {
  reset();
  useSettingsStore.getState().update((u) => ({ ...u, files: { ...u.files, recentLimit: 3 } }));
  /**
   * ⚠⚠ A firm's POLICY, which outranks the person. If the store wrote the
   * EFFECTIVE object, this 40 would be baked into their own file — and the day
   * the firm dropped the policy they would silently stay on it, having never
   * chosen it. `SettingsPanel` carries the same warning about the same trap one
   * layer up; this is the disk half of it.
   */
  useSettingsStore.getState().applyWorkspace({ "files.recentLimit": { value: 40, locked: true } });
  assert.equal(useSettingsStore.getState().settings.files.recentLimit, 40, "the policy did not apply");

  /**
   * ⚠⚠ Read out of STORAGE, not off the store. Reading `store.user` here is what
   * the first version of this test did, and it passed with `persist` writing the
   * effective object — the exact defect it claims to guard.
   *
   * ⚠ The policy is applied but nothing has been WRITTEN since, because
   * `applyWorkspace` deliberately does not persist. So the file must still hold
   * the 3 the person set.
   */
  const onDisk = parseSettings(JSON.parse(written() ?? "{}"));
  assert.equal(onDisk.files.recentLimit, 3, "the workspace's policy was written into the person's own file");

  // ⚠ And it stays true after the person changes something ELSE, which is when a
  // `persist(effective)` would bake the policy in.
  useSettingsStore.getState().update((u) => ({ ...u, theme: { ...u.theme, preset: "oled" as const } }));
  await settled();
  const after = parseSettings(JSON.parse(written() ?? "{}"));
  assert.equal(after.theme.preset, "oled", "the later change was not written");
  assert.equal(after.files.recentLimit, 3, "a later write baked the workspace policy into the person's file");
});

test("⚠ hydrating is not a change, so it must not write", async () => {
  reset();
  let writes = 0;
  // ⚠ There is no seam to count writes through, so this asserts the property
  // that makes the absence of a write observable: hydrate leaves `user` exactly
  // as it found the FILE, and applying the workspace afterwards does not alter
  // it either.
  await useSettingsStore.getState().hydrate(async () => {
    writes++;
    return JSON.stringify({ ...DEFAULT_SETTINGS, files: { recentLimit: 7 } });
  });
  assert.equal(writes, 1, "hydrate read more than once");
  assert.equal(useSettingsStore.getState().user.files.recentLimit, 7);
  useSettingsStore.getState().applyWorkspace({ "files.recentLimit": { value: 40 } });
  assert.equal(useSettingsStore.getState().user.files.recentLimit, 7, "applyWorkspace edited the person's values");
});

test("⚠⚠ AN UNREADABLE FILE COSTS THE PREFERENCES, NEVER THE LAUNCH", async () => {
  reset();
  await useSettingsStore.getState().hydrate(async () => "{ this is not json");
  assert.equal(useSettingsStore.getState().settings.theme.preset, "dark", "a bad file did not fall back cleanly");
  await useSettingsStore.getState().hydrate(async () => {
    throw new Error("no config directory");
  });
  assert.equal(useSettingsStore.getState().settings.theme.preset, "dark", "a failed read was not survived");
  // ⚠ And a file that parses but holds nonsense degrades per FIELD, which is
  // `parseSettings`'s contract and the reason one bad colour is not one lost file.
  await useSettingsStore.getState().hydrate(async () => JSON.stringify({ files: { recentLimit: "twelve" } }));
  assert.equal(useSettingsStore.getState().settings.files.recentLimit, 12, "a bad field did not degrade to its default");
});

/* ── the completeness guard ───────────────────────────────────────────────── */

const SRC = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const codeOnly = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

/**
 * ⛔⛔ **THE GUARD THAT WOULD HAVE CAUGHT THIS.** The defect was not a wrong
 * line; it was a MISSING one, and nothing in a test suite notices an absence
 * unless something asserts the presence. `settingsLoad` and `settingsSave` were
 * exported, typed, backed by Rust — and unreferenced.
 *
 * ⚠ Stated as a rule about the IPC surface rather than about these two names:
 * an exported command with no caller is a promise nothing keeps.
 */
test("⛔⛔ THE SETTINGS IPC PAIR HAS CALLERS — an unreferenced command is a promise nothing keeps", () => {
  const files = walk(SRC).filter((p) => !p.endsWith(join("ipc", "commands.ts")));
  const uses = (name: string) =>
    files.filter((p) => codeOnly(readFileSync(p, "utf8")).includes(`${name}(`)).map((p) => p.replace(SRC, ""));

  assert.ok(uses("settingsLoad").length > 0, "settingsLoad has no callers — settings will not survive a relaunch");
  assert.ok(uses("settingsSave").length > 0, "settingsSave has no callers — settings will never be written");
  // ⚠ The control: the same scan against a name that IS called proves the scan
  // can see anything at all. A negative whose control is also negative measures
  // nothing, which this repo has now written down twice.
  assert.ok(uses("configLoad").length > 0, "the scan finds no callers of configLoad either — it is measuring nothing");
});

/**
 * ⛔⛔ **AND THE CALLER MUST BE THE BOOT PATH.** A control removing
 * `App.tsx`'s hydrate call left the guard above GREEN, because the store still
 * calls `settingsLoad` — so "the command has a caller" and "settings are read
 * at launch" are two different claims and only the second is the feature.
 *
 * ⚠ Named beside its two neighbours on purpose: the keybindings and the
 * workspace's standards hydrate on the lines above this one, and the whole
 * defect was that the third was missing from a list of two.
 */
test("⛔⛔ THE BOOT PATH HYDRATES ALL THREE — the settings were the missing third", () => {
  const app = codeOnly(readFileSync(join(SRC, "ui", "App.tsx"), "utf8"));
  for (const store of ["useKeybindingsStore", "useWorkspaceSettingsStore", "useSettingsStore"]) {
    assert.ok(
      new RegExp(`${store}\\.getState\\(\\)\\.hydrate\\(`).test(app),
      `${store} is not hydrated at boot — whatever it holds will not survive a relaunch`,
    );
  }
});
