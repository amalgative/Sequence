/**
 * ROADMAP 2.9's rebinding, as pure rules — `keys/reserved.ts`, `keys/rebind.ts` and
 * `KeyRegistry.replaceLayer`.
 *
 * ⚠ Every assertion about a rebind is made against a REGISTRY built from the shipped
 * layer and the user layer the edit produced — what FIRES and what a menu SAYS —
 * never against the shape of the file alone. A file can look right and resolve wrong;
 * that is the two-mechanism trap `registry.ts` records between `resolve` and `chordsFor`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { KeyRegistry, type Binding } from "./registry";
import { parseChord, type Platform } from "./chord";
import { DEFAULT_BINDINGS, HANDLED_ELSEWHERE } from "./defaults";
import { reservedReason } from "./reserved";
import { rebindRow, resetRow, shippedRowId, shortcutRows, turnOffRow, type UserLine } from "./rebind";

const PC: Platform = { mac: false };
const DESKTOP = { desktop: true };
const WEB = { desktop: false };
const GRID = { app: true, grid: true, editing: false, desktop: true };

const registry = (user: UserLine[]) =>
  new KeyRegistry(
    [
      { name: "default", bindings: DEFAULT_BINDINGS },
      { name: "user", bindings: user as Binding[] },
    ],
    PC,
  );
const rowFor = (user: UserLine[], command: string, written: string) =>
  shortcutRows(DEFAULT_BINDINGS, user).find((r) => r.command === command && r.shippedChord === parseChord(written))!;

// ── reserved chords ─────────────────────────────────────────────────────────

test("⚠⚠ a bare printable key is refused — §The fork: it types into the cell", () => {
  for (const k of ["a", "z", "7", "=", "[", ";", "/"]) {
    assert.match(reservedReason(parseChord(k)!, DESKTOP) ?? "", /edits the selected cell/, `${k} was bindable`);
  }
  // ⚠ Shift+A is a capital A — the same keystroke into the cell.
  assert.match(reservedReason("shift+a", DESKTOP) ?? "", /edits the selected cell/, "Shift+A was bindable");
});

test("⚠ a chord with a real modifier is NOT reserved — the control for the rule above", () => {
  for (const k of ["Mod+J", "Alt+J", "Mod+Shift+J", "Mod+Alt+K", "F5", "F3", "Alt+Enter"]) {
    assert.equal(reservedReason(parseChord(k)!, DESKTOP), null, `${k} was refused`);
  }
});

test("⚠⚠ every chord the grid or timeline handles ITSELF is refused, on both surfaces", () => {
  assert.ok(HANDLED_ELSEWHERE.length > 20, "the control: the register is being read");
  for (const h of HANDLED_ELSEWHERE) {
    const chord = parseChord(h.key)!;
    for (const surface of [DESKTOP, WEB]) {
      assert.notEqual(reservedReason(chord, surface), null, `${h.key} (${h.title}) was bindable`);
    }
  }
});

test("⚠ Delete and Backspace say §Reserved's own rule — they never remove a row", () => {
  for (const k of ["Delete", "Backspace", "Mod+Delete"]) {
    assert.match(reservedReason(parseChord(k)!, DESKTOP) ?? "", /never remove a row/, k);
  }
});

test("⚠ the arrow families the grid reads for itself are refused; Alt+arrow is a binding and is not", () => {
  for (const k of ["Mod+↑", "Shift+↓", "Mod+Shift+←", "→"]) assert.notEqual(reservedReason(parseChord(k)!, DESKTOP), null, k);
  for (const k of ["Alt+↑", "Alt+Shift+→"]) assert.equal(reservedReason(parseChord(k)!, DESKTOP), null, k);
});

test("⚠⚠ Ctrl/Cmd+W, Q and N belong to the browser on the WEB and are bindable on the desktop", () => {
  for (const k of ["Mod+W", "Mod+Q", "Mod+N"]) {
    assert.match(reservedReason(parseChord(k)!, WEB) ?? "", /belongs to the browser/, `${k} on the web`);
    assert.equal(reservedReason(parseChord(k)!, DESKTOP), null, `${k} on the desktop`);
  }
});

test("⚠ the SHIPPED keymap obeys the rule — and on the web only its desktop-only chords are reserved", () => {
  const onDesktop = DEFAULT_BINDINGS.filter((b) => reservedReason(parseChord(b.key)!, DESKTOP));
  assert.deepEqual(onDesktop.map((b) => b.key), [], "the shipped keymap binds a chord it calls reserved");
  const onWeb = DEFAULT_BINDINGS.filter((b) => reservedReason(parseChord(b.key)!, WEB));
  assert.deepEqual(onWeb.map((b) => b.key), ["Mod+N"]);
  assert.match(onWeb[0].when ?? "", /desktop/, "Mod+N ships desktop-only, which is why the web may not take it");
});

// ── rows ────────────────────────────────────────────────────────────────────

test("⚠ every shipped binding is its own addressable row — no two share an id", () => {
  const ids = DEFAULT_BINDINGS.map(shippedRowId);
  assert.equal(new Set(ids).size, ids.length, "two shipped bindings collapse into one row");
  const rows = shortcutRows(DEFAULT_BINDINGS, []);
  assert.equal(rows.length, DEFAULT_BINDINGS.length);
  assert.ok(rows.every((r) => r.state === "shipped" && r.chord === r.shippedChord));
});

test("⚠ a hand-written line is shown as YOURS; a stray unbind of nothing shipped is not a row", () => {
  const rows = shortcutRows(DEFAULT_BINDINGS, [
    { key: "F7", command: "schedule.recalculate" },
    { key: "F8", command: "-nothing.ships.this" },
  ]);
  const added = rows.filter((r) => r.state === "added");
  assert.deepEqual(added.map((r) => [r.chord, r.command]), [["f7", "schedule.recalculate"]]);
});

// ── rebinding, resolved through a registry ──────────────────────────────────

test("⚠⚠ a rebind MOVES the binding: the new chord fires, the old one no longer does, the menu says the new one", () => {
  const redo = rowFor([], "edit.redo", "Mod+Y");
  const user = rebindRow(DEFAULT_BINDINGS, [], redo, "Mod+J");
  const r = registry(user);
  assert.equal(r.resolve("mod+j", GRID)?.command, "edit.redo", "the new chord does not fire");
  assert.equal(r.resolve("mod+y", GRID), null, "the old chord still fires — it was added, not moved");
  assert.equal(r.resolve("mod+shift+z", GRID)?.command, "edit.redo", "the OTHER Redo chord was taken too");
  assert.equal(r.chordsFor("edit.redo")[0], "mod+j", "the menu still advertises the shipped chord");
  const row = rowFor(user, "edit.redo", "Mod+Y");
  assert.equal(row.state, "changed");
  assert.equal(row.chord, "mod+j");
});

test("⚠⚠ a rebind CARRIES the binding's `when` and ARGUMENTS — the defects the old screen shipped", () => {
  // Undo is `app && !editing`: rebound without it, the new chord fires inside a cell editor.
  const undo = rowFor([], "edit.undo", "Mod+Z");
  const u1 = rebindRow(DEFAULT_BINDINGS, [], undo, "Mod+J");
  assert.equal(registry(u1).resolve("mod+j", { ...GRID, editing: true }), null, "the rebound Undo fires while editing a cell");
  // Collapse to level 3 is one command at nine levels: rebound without args it collapses to the default.
  const level3 = rowFor([], "view.collapseToLevel", "Mod+Alt+3");
  const u2 = rebindRow(DEFAULT_BINDINGS, [], level3, "Mod+Shift+K");
  assert.deepEqual(registry(u2).resolve("mod+shift+k", GRID)?.args, { level: 3 }, "the level travelled nowhere");
  assert.equal(registry(u2).chordsFor("view.collapseToLevel", { level: 3 })[0], "mod+shift+k");
  assert.equal(registry(u2).chordsFor("view.collapseToLevel", { level: 4 })[0], "mod+alt+4", "level 4 was moved too");
});

test("⚠ recording the SHIPPED chord again is a reset, not two lines that say nothing", () => {
  const redo = rowFor([], "edit.redo", "Mod+Y");
  const moved = rebindRow(DEFAULT_BINDINGS, [], redo, "Mod+J");
  const back = rebindRow(DEFAULT_BINDINGS, moved, rowFor(moved, "edit.redo", "Mod+Y"), "Ctrl/Cmd+Y");
  assert.deepEqual(back, []);
});

test("⚠⚠ reset ONE puts that binding back and leaves another change alone", () => {
  let user = rebindRow(DEFAULT_BINDINGS, [], rowFor([], "edit.redo", "Mod+Y"), "Mod+J");
  user = rebindRow(DEFAULT_BINDINGS, user, rowFor(user, "edit.undo", "Mod+Z"), "Mod+Shift+J");
  user = resetRow(DEFAULT_BINDINGS, user, rowFor(user, "edit.redo", "Mod+Y"));
  const r = registry(user);
  assert.equal(r.resolve("mod+y", GRID)?.command, "edit.redo", "Redo was not put back");
  assert.equal(r.resolve("mod+j", GRID), null, "the moved Redo chord survived its reset");
  assert.equal(r.resolve("mod+shift+j", GRID)?.command, "edit.undo", "resetting Redo reset Undo too");
  assert.equal(r.resolve("mod+z", GRID), null);
});

test("⚠ Redo ships on TWO chords, and resetting one of two moved rows resets THAT one — `replaces` is the link", () => {
  let user = rebindRow(DEFAULT_BINDINGS, [], rowFor([], "edit.redo", "Mod+Y"), "Mod+J");
  user = rebindRow(DEFAULT_BINDINGS, user, rowFor(user, "edit.redo", "Mod+Shift+Z"), "Mod+K");
  user = resetRow(DEFAULT_BINDINGS, user, rowFor(user, "edit.redo", "Mod+Shift+Z"));
  const r = registry(user);
  assert.equal(r.resolve("mod+shift+z", GRID)?.command, "edit.redo", "the reset row did not come back");
  assert.equal(r.resolve("mod+k", GRID), null, "the reset row's new chord survived");
  assert.equal(r.resolve("mod+j", GRID)?.command, "edit.redo", "the OTHER Redo row was reset instead");
  assert.equal(r.resolve("mod+y", GRID), null);
});

test("⚠ turning a binding OFF: nothing fires, the row says Off, and reset turns it back on", () => {
  const user = turnOffRow(DEFAULT_BINDINGS, [], rowFor([], "row.indent", "Mod+]"));
  assert.equal(registry(user).resolve("mod+]", GRID), null);
  const row = rowFor(user, "row.indent", "Mod+]");
  assert.equal(row.state, "off");
  assert.equal(row.chord, null);
  assert.deepEqual(resetRow(DEFAULT_BINDINGS, user, row), []);
});

test("⛔ turning one row off does not delete ANOTHER row's move onto the same chord — unbinds go first", () => {
  // Indent ships twice. Move the Alt+Shift+→ row onto Mod+], then turn the Mod+] row off.
  let user = rebindRow(DEFAULT_BINDINGS, [], rowFor([], "row.indent", "Alt+Shift+→"), "Mod+]");
  user = turnOffRow(DEFAULT_BINDINGS, user, rowFor(user, "row.indent", "Mod+]"));
  // `-row.indent` removes EARLIER bindings on the chord; appended, it would take the move with it.
  assert.equal(registry(user).resolve("mod+]", GRID)?.command, "row.indent", "turning one row off deleted the other's move");
});

// ── the registry swaps a layer in place ─────────────────────────────────────

test("⚠⚠ replaceLayer REPLACES — the same layer saved three times does not stack", () => {
  const r = new KeyRegistry([{ name: "default", bindings: DEFAULT_BINDINGS }], PC);
  const before = r.all().length;
  for (let i = 0; i < 3; i++) r.replaceLayer({ name: "user", bindings: [{ key: "F7", command: "schedule.recalculate" }] });
  assert.equal(r.all().length, before + 1, "each save stacked another copy");
  r.replaceLayer({ name: "user", bindings: [] });
  assert.equal(r.all().length, before, "an emptied layer left its old binding behind");
  assert.equal(r.resolve("f7", GRID), null);
});

test("⚠⚠ a REPLACED user layer still outranks the shipped one — in what fires AND what a menu says", () => {
  const r = new KeyRegistry([{ name: "default", bindings: [{ key: "F9", command: "a.run" }] }], PC);
  r.replaceLayer({ name: "user", bindings: [{ key: "F8", command: "a.run" }] });
  r.replaceLayer({ name: "user", bindings: [{ key: "F7", command: "a.run" }] });
  assert.equal(r.chordsFor("a.run")[0], "f7", "the menu advertises the shipped chord after a second save");
  r.replaceLayer({ name: "user", bindings: [{ key: "F9", command: "b.run" }] });
  assert.equal(r.resolve("f9", {})?.command, "b.run", "the replaced layer lost to the shipped one");
});

test("⚠ `problems` is rebuilt with the layer — a line the person fixed stops being reported", () => {
  const r = new KeyRegistry([{ name: "default", bindings: [] }], PC);
  r.replaceLayer({ name: "user", bindings: [{ key: "Ctrl+", command: "x" }] });
  assert.equal(r.problems.length, 1, "the control: a bad line is reported");
  r.replaceLayer({ name: "user", bindings: [{ key: "Ctrl+K", command: "x" }] });
  assert.equal(r.problems.length, 0, "the fixed line is still reported as unreadable");
});

// ── the 0.6.x sweep: each test sits ON the boundary a surviving mutant moved ──

test("⚠ a stand-in on the FIRST line of the file is still that row's — not a second, added row", () => {
  const redo = rowFor([], "edit.redo", "Mod+Y");
  const user = rebindRow(DEFAULT_BINDINGS, [], redo, "Mod+J");
  // Put the stand-in first, ahead of the unbind the screen writes.
  const standIn = user.find((l) => !l.command.startsWith("-"))!;
  const first = [standIn, ...user.filter((l) => l !== standIn)];
  const rows = shortcutRows(DEFAULT_BINDINGS, first);
  assert.equal(rows.filter((r) => r.state === "added").length, 0, "the line was shown twice");
  const row = rows.find((r) => r.id === redo.id)!;
  assert.equal(row.state, "changed");
  assert.equal(row.chord, "mod+j");
});

test("⚠ resetting an ADDED line removes that line and keeps every other", () => {
  const user: UserLine[] = [{ key: "F7", command: "schedule.recalculate" }, { key: "F8", command: "view.zoomIn" }];
  const added = shortcutRows(DEFAULT_BINDINGS, user).find((r) => r.state === "added" && r.chord === "f7")!;
  assert.deepEqual(resetRow(DEFAULT_BINDINGS, user, added), [{ key: "F8", command: "view.zoomIn" }]);
});

test("⚠ a rebound line keeps the binding's own TITLE, and a line whose title is its command carries none", () => {
  const save = rowFor([], "file.save", "Mod+S");
  assert.deepEqual(rebindRow(DEFAULT_BINDINGS, [], save, "Mod+J").at(-1), { key: "Mod+J", command: "file.save", when: "app", title: "Save", replaces: "Mod+S" });
  const added = shortcutRows(DEFAULT_BINDINGS, [{ key: "F7", command: "schedule.recalculate" }]).find((r) => r.state === "added")!;
  assert.deepEqual(rebindRow(DEFAULT_BINDINGS, [{ key: "F7", command: "schedule.recalculate" }], added, "F9"), [{ key: "F9", command: "schedule.recalculate" }]);
});
