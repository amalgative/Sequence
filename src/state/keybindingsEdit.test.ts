/**
 * ROADMAP 2.9 through the ACTIONS — `keys.bind`, `keys.unbind`, `keys.reset`,
 * `keys.customize` — against the LIVE registry the app resolves through.
 *
 * ⚠⚠ The live half is the point. Until this landed a rebind "took effect on
 * RESTART", so a test could only assert the file. These assert the next keystroke:
 * `keys.resolve` on the singleton `keys` the grid, the shell and the palette hold,
 * and `shortcutLabel`, which is what a menu label and a toolbar tooltip print.
 *
 * ⚠ Persistence is asserted by giving `configSave` somewhere to write: Node has no
 * `localStorage`, so without the stub every save throws and is swallowed by design,
 * and a persistence test would pass having written nothing.
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "../conductor/actions";
import { keys, shortcutLabel, formatChord, KeyRegistry, DEFAULT_BINDINGS, shortcutRows, type Binding } from "../keys";
import { parseUserBindings, useKeybindingsStore } from "./keybindingsStore";
import { takeSettingsSection } from "./settingsTarget";
import { rowMatches } from "../ui/ShortcutsSettings";

const GRID = { app: true, grid: true, editing: false, desktop: true };
const stored = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
};

const dispatch = async (name: string, params: Record<string, unknown>) => {
  const r = await conductor.dispatch(name, params);
  assert.equal(r.ok, true, `${name} failed to dispatch: ${!r.ok ? r.error : ""}`);
  return r.ok ? (r.result as Record<string, unknown>) : {};
};
const label = (c: string) => formatChord(c, keys.platformInfo);

beforeEach(async () => {
  await useKeybindingsStore.getState().setBindings([]);
  stored.clear();
});

test("⚠⚠ a rebind is LIVE — the next keystroke fires the new chord and the menu label moves", async () => {
  assert.equal(keys.resolve("mod+j", GRID), null, "the control: nothing is on Mod+J to begin with");
  assert.equal(shortcutLabel("edit.redo"), label("mod+shift+z"), "the control: Redo is advertised as shipped");

  const r = await dispatch("keys.bind", { key: "Mod+J", command: "edit.redo", replaces: "Mod+Shift+Z" });
  assert.equal(r.appliesOn, "now");
  assert.equal(keys.resolve("mod+j", GRID)?.command, "edit.redo", "the new chord does not fire until a restart");
  assert.equal(keys.resolve("mod+shift+z", GRID), null, "the moved-from chord still fires");
  assert.equal(shortcutLabel("edit.redo"), label("mod+j"), "the menu and the toolbar still advertise the old chord");
});

test("⚠⚠ a RESERVED chord is refused with its reason, and nothing is written", async () => {
  for (const [key, why] of [
    ["A", /edits the selected cell/],
    ["Delete", /never remove a row/],
    ["Enter", /built into the grid/],
    ["Mod+W", /belongs to the browser/], // Node is the WEB surface — no Tauri
  ] as const) {
    const r = await dispatch("keys.bind", { key, command: "edit.undo" });
    assert.match(String(r.error ?? ""), why, `${key} was not refused for the right reason`);
  }
  assert.deepEqual(useKeybindingsStore.getState().bindings, [], "a refused bind still wrote to the file");
  // The MOVE door refuses the same way — one rule, two doors.
  const moved = await dispatch("keys.bind", { key: "A", command: "edit.undo", replaces: "Mod+Z" });
  assert.match(String(moved.error ?? ""), /edits the selected cell/);
  assert.equal(keys.resolve("mod+z", GRID)?.command, "edit.undo", "the refused move still turned Undo's chord off");
});

test("⚠ an unbind line is never refused as reserved — it takes nothing from the grid", async () => {
  // ⚠ Mod+N IS reserved on the web surface (Node is one), and turning its shipped
  // desktop binding OFF must still be allowed: an unbind gives the key back.
  const bind = await dispatch("keys.bind", { key: "Mod+N", command: "file.new" });
  assert.match(String(bind.error ?? ""), /belongs to the browser/, "the control: Mod+N is reserved here");
  const r = await dispatch("keys.bind", { key: "Mod+N", command: "-file.new" });
  assert.equal(r.error, undefined, "turning a shipped binding OFF was refused as if it took the key");
  assert.equal(keys.resolve("mod+n", GRID), null);
});

test("⚠⚠ taking an occupied chord is ALLOWED and says what it takes the place of", async () => {
  const r = await dispatch("keys.bind", { key: "Mod+D", command: "edit.undo", replaces: "Mod+Z" });
  assert.deepEqual(r.shadows, ["Fill down"], "the conflict was not reported");
  assert.equal(keys.resolve("mod+d", GRID)?.command, "edit.undo", "the later (user) binding should win");
  // The control: a free chord shadows nothing.
  const free = await dispatch("keys.bind", { key: "Mod+Alt+J", command: "edit.redo", replaces: "Mod+Y" });
  assert.deepEqual(free.shadows, []);
});

test("⚠⚠ keys.unbind turns one binding OFF, and refuses when there is nothing on that key", async () => {
  await dispatch("keys.unbind", { key: "Mod+]", command: "row.indent" });
  assert.equal(keys.resolve("mod+]", GRID), null, "the binding still fires");
  assert.equal(keys.resolve("alt+shift+right", GRID)?.command, "row.indent", "the OTHER Indent chord went too");
  const again = await dispatch("keys.unbind", { key: "Mod+]", command: "row.indent" });
  assert.match(String(again.error ?? ""), /nothing to turn off/, "unbinding twice wrote a second line");
});

test("⚠⚠ keys.reset with a pair resets ONE; with nothing, all", async () => {
  await dispatch("keys.bind", { key: "Mod+J", command: "edit.redo", replaces: "Mod+Y" });
  await dispatch("keys.bind", { key: "Mod+Shift+J", command: "edit.undo", replaces: "Mod+Z" });
  // Named by its NEW chord — a person points at what they see.
  const one = await dispatch("keys.reset", { key: "Mod+J", command: "edit.redo" });
  assert.equal(one.binding, "Redo");
  assert.equal(keys.resolve("mod+y", GRID)?.command, "edit.redo", "Redo was not put back");
  assert.equal(keys.resolve("mod+shift+j", GRID)?.command, "edit.undo", "resetting one reset the other");
  await dispatch("keys.reset", {});
  assert.deepEqual(useKeybindingsStore.getState().bindings, []);
  assert.equal(keys.resolve("mod+z", GRID)?.command, "edit.undo", "reset all left Undo moved");
});

test("⚠⚠ what a rebind WRITES is what the next launch READS — the existing keybindings.json layer", async () => {
  await dispatch("keys.bind", { key: "Mod+Shift+K", command: "view.collapseToLevel", replaces: "Mod+Alt+3" });
  const raw = stored.get("amalgative-keybindings");
  assert.ok(raw, "nothing was written to the user layer's store");
  const reread = parseUserBindings(raw);
  assert.deepEqual(reread, useKeybindingsStore.getState().bindings, "the file and the live layer disagree");
  // A fresh registry, as a restart builds it: shipped + the file as read back.
  const fresh = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }, { name: "user", bindings: reread as Binding[] }], keys.platformInfo);
  assert.deepEqual(fresh.resolve("mod+shift+k", GRID)?.args, { level: 3 }, "after a restart the chord lost its level");
  assert.equal(fresh.resolve("mod+alt+3", GRID), null);
  // And the screen can find the pair it wrote: `replaces` survived the round trip.
  const row = shortcutRows(DEFAULT_BINDINGS, reread).find((r) => r.shippedChord === "mod+alt+3")!;
  assert.equal(row.state, "changed");
});

test("⚠ keys.customize opens Settings at General ▸ Shortcuts — and only once", async () => {
  takeSettingsSection();
  await dispatch("keys.customize", {});
  assert.deepEqual(takeSettingsSection(), { group: "general", section: "shortcuts" });
  assert.equal(takeSettingsSection(), null, "the hint was not consumed — plain Settings would open on Shortcuts forever");
});

test("⚠ the search box finds a binding by name, by command and by the chord as DISPLAYED", () => {
  const rows = shortcutRows(DEFAULT_BINDINGS, []);
  const hits = (q: string) => rows.filter((r) => rowMatches(r, q)).map((r) => r.title);
  assert.ok(hits("undo").includes("Undo"));
  assert.ok(hits("row.indent").includes("Indent"));
  assert.ok(hits(label("mod+z")).includes("Undo"), "searching the displayed chord found nothing");
  assert.deepEqual(hits("no such thing"), []);
  assert.equal(hits("").length, rows.length);
});
