import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IDLE,
  assignMnemonics,
  barChord,
  bareAltTracker,
  focusTarget,
  hoverItem,
  itemAt,
  leaveItem,
  menuKey,
  step,
  type KeyLike,
  type MenuNav,
  type NavItem,
  type NavMenu,
} from "./menuNav";
import { MENUS } from "./MenuBar";

/*
 * A bar shaped like the real one where it matters: a FIRST row that is disabled (Edit's Undo on a
 * fresh sheet), separators, a disabled row between two live ones, a submenu whose first child is
 * disabled, and a submenu parent with nothing built inside it.
 */
const leaf = (label: string, enabled = true): NavItem => ({ label, enabled });
const SEP: NavItem = { label: "", separator: true, enabled: false };
const MENUS_FIXTURE: NavMenu[] = [
  {
    label: "File",
    mnemonic: "f",
    items: [
      leaf("New"), // 0
      leaf("Open…"), // 1
      SEP, // 2
      leaf("Print", false), // 3 — greyed
      leaf("Save"), // 4
      { label: "Export", enabled: true, items: [leaf("PDF…", false), SEP, leaf("CSV…"), leaf("XER…")] }, // 5
      { label: "Import", enabled: false, items: [leaf("Nothing", false)] }, // 6 — nothing built
      SEP, // 7
      leaf("Settings…"), // 8
    ],
  },
  { label: "Edit", mnemonic: "e", items: [leaf("Undo", false), leaf("Redo", false), SEP, leaf("Cut"), leaf("Copy")] },
  { label: "Help", mnemonic: "h", items: [leaf("About")] },
];

const title = (t: number): MenuNav => ({ title: t, path: [] });
const press = (nav: MenuNav, ...keys: string[]) => {
  let r = { nav, handled: false } as ReturnType<typeof menuKey>;
  for (const k of keys) r = menuKey(MENUS_FIXTURE, r.nav, k);
  return r;
};

test("step skips separators and disabled rows, wraps both ways, and says -1 when nothing is selectable", () => {
  const file = MENUS_FIXTURE[0].items;
  assert.equal(step(file, -1, 1), 0, "first selectable from outside");
  assert.equal(step(file, -1, -1), 8, "last selectable from outside");
  assert.equal(step(file, 1, 1), 4, "Open → Save skips the separator AND the greyed Print");
  assert.equal(step(file, 4, -1), 1, "Save → Open skips them going up too");
  assert.equal(step(file, 8, 1), 0, "wraps off the bottom");
  assert.equal(step(file, 0, -1), 8, "wraps off the top");
  assert.equal(step(file, 5, 1), 8, "skips the Import parent with nothing built in it");
  assert.equal(step([leaf("a", false), SEP], -1, 1), -1);
  assert.equal(step([], -1, 1), -1);
  // ⚠ A separator is skipped because it IS one, not because its `enabled` happens to be false.
  assert.equal(step([{ label: "", separator: true, enabled: true }, leaf("b")], -1, 1), 1, "a separator marked enabled took focus");
  // Wrapping is a property of its own: from the last live row, ↓ must come back round, not stop.
  assert.equal(step([leaf("a"), leaf("b")], 1, 1), 0, "↓ off the end did not wrap");
  assert.equal(step([leaf("a"), leaf("b")], 0, -1), 1, "↑ off the top did not wrap");
});

test("a focused title: ←/→ move between titles and wrap; the menu stays closed", () => {
  assert.deepEqual(press(title(0), "ArrowRight").nav, title(1));
  assert.deepEqual(press(title(2), "ArrowRight").nav, title(0), "wraps off the right end");
  assert.deepEqual(press(title(0), "ArrowLeft").nav, title(2), "wraps off the left end");
  assert.deepEqual(press(title(1), "Home").nav, title(0));
  assert.deepEqual(press(title(0), "End").nav, title(2));
  assert.equal(press(title(0), "ArrowRight").handled, true);
});

test("↓, Enter and Space open the focused menu on its first ENABLED row; ↑ on its last", () => {
  for (const k of ["ArrowDown", "Enter", " "]) {
    assert.deepEqual(press(title(0), k).nav, { title: 0, path: [0] }, `${JSON.stringify(k)} on File`);
    // Edit's first two rows are greyed (nothing to undo) — the control that says "first ENABLED".
    assert.deepEqual(press(title(1), k).nav, { title: 1, path: [3] }, `${JSON.stringify(k)} on Edit lands on Cut, past Undo/Redo`);
  }
  assert.deepEqual(press(title(0), "ArrowUp").nav, { title: 0, path: [8] });
});

test("in an open menu ↑/↓ skip greyed rows and separators and wrap", () => {
  const open = { title: 0, path: [1] };
  assert.deepEqual(press(open, "ArrowDown").nav.path, [4], "Open → Save, over the separator and the greyed Print");
  assert.deepEqual(press(open, "ArrowDown", "ArrowDown", "ArrowDown").nav.path, [8], "Save → Export → (Import greyed) → Settings");
  assert.deepEqual(press({ title: 0, path: [8] }, "ArrowDown").nav.path, [0], "wraps to the top");
  assert.deepEqual(press({ title: 0, path: [0] }, "ArrowUp").nav.path, [8], "wraps to the bottom");
  // A menu opened by a click has nothing active yet: ↓ takes the first enabled, ↑ the last.
  assert.deepEqual(press({ title: 1, path: [-1] }, "ArrowDown").nav.path, [3]);
  assert.deepEqual(press({ title: 1, path: [-1] }, "ArrowUp").nav.path, [4]);
});

test("→ opens a submenu on its first enabled child; ← closes it back to the parent row", () => {
  const onExport = { title: 0, path: [5] };
  const inside = press(onExport, "ArrowRight").nav;
  assert.deepEqual(inside, { title: 0, path: [5, 2] }, "PDF… is greyed, so CSV… is first");
  assert.deepEqual(press(inside, "ArrowDown").nav, { title: 0, path: [5, 3] });
  assert.deepEqual(press(inside, "ArrowDown", "ArrowDown").nav, { title: 0, path: [5, 2] }, "wraps inside the submenu, skipping greyed PDF…");
  assert.deepEqual(press(inside, "ArrowLeft").nav, onExport, "← goes back to Export, the menu still open");
  // Enter on the parent opens it too.
  assert.deepEqual(press(onExport, "Enter").nav, inside);
});

test("→ on a row with no submenu moves to the NEXT menu, open; ← in a dropdown to the PREVIOUS", () => {
  assert.deepEqual(press({ title: 0, path: [0] }, "ArrowRight").nav, { title: 1, path: [3] });
  assert.deepEqual(press({ title: 0, path: [5, 2] }, "ArrowRight").nav, { title: 1, path: [3] }, "from inside a submenu too");
  assert.deepEqual(press({ title: 2, path: [0] }, "ArrowRight").nav, { title: 0, path: [0] }, "wraps");
  assert.deepEqual(press({ title: 0, path: [0] }, "ArrowLeft").nav, { title: 2, path: [0] }, "wraps leftward");
  assert.deepEqual(press({ title: 1, path: [-1] }, "ArrowLeft").nav, { title: 0, path: [0] }, "a click-opened menu too");
});

test("Enter / Space RUN a live row — exactly one effect, carrying the row's path — and close the bar", () => {
  for (const k of ["Enter", " "]) {
    const r = press({ title: 0, path: [4] }, k);
    assert.deepEqual(r.effect, { kind: "run", title: 0, path: [4] });
    assert.deepEqual(r.nav, IDLE);
    assert.equal(r.handled, true);
    const deep = press({ title: 0, path: [5, 3] }, k);
    assert.deepEqual(deep.effect, { kind: "run", title: 0, path: [5, 3] }, "a submenu row runs by its full path");
    assert.equal(itemAt(MENUS_FIXTURE, 0, [5, 3])?.label, "XER…");
  }
  // ⚠ The controls: a greyed row (reachable only by the pointer) and a level with nothing active
  // run NOTHING, and keep the menu as it was.
  const greyed = press({ title: 0, path: [3] }, "Enter");
  assert.equal(greyed.effect, undefined, "Enter on a greyed row ran it");
  assert.deepEqual(greyed.nav, { title: 0, path: [3] });
  assert.equal(press({ title: 0, path: [-1] }, "Enter").effect, undefined);
});

test("Esc closes ONE level: submenu → its row, dropdown → its title, title → out, restoring focus", () => {
  const sub = press({ title: 0, path: [5, 2] }, "Escape");
  assert.deepEqual(sub.nav, { title: 0, path: [5] });
  assert.equal(sub.effect, undefined);
  const drop = press(sub.nav, "Escape");
  assert.deepEqual(drop.nav, title(0));
  assert.equal(drop.effect, undefined, "closing the dropdown left the bar — that skips a level");
  const out = press(drop.nav, "Escape");
  assert.deepEqual(out.nav, IDLE);
  assert.deepEqual(out.effect, { kind: "exit", restore: true });
  for (const r of [sub, drop, out]) assert.equal(r.handled, true, "Esc must not travel on to the dock's Esc rung");
});

test("Tab leaves the bar without restoring focus, and lets the browser move focus on", () => {
  for (const nav of [title(1), { title: 0, path: [5, 2] }]) {
    const r = press(nav, "Tab");
    assert.deepEqual(r.nav, IDLE);
    assert.deepEqual(r.effect, { kind: "exit", restore: false });
    assert.equal(r.handled, false, "Tab must reach the browser so focus moves to the next control");
  }
});

test("the bar not in use answers nothing", () => {
  for (const k of ["ArrowDown", "Enter", "Escape", "f"]) assert.equal(menuKey(MENUS_FIXTURE, IDLE, k).handled, false);
});

// ── the boundaries the sweep of 2026-10-02 found unpinned ────────────────────

test("⚠ ↓ from the FIRST row moves to the second — row 0 is a real position, not 'nothing'", () => {
  // ⚠ ON the boundary: every other `step` fixture starts from -1 or from row 1 and up, so a
  // reading of `from <= 0` as "nothing highlighted" — which parks ↓ on row 0 for ever — passed.
  assert.equal(step(MENUS_FIXTURE[0].items, 0, 1), 1, "New → Open…");
  assert.deepEqual(press({ title: 0, path: [0] }, "ArrowDown").nav.path, [1], "the same through menuKey");
});

test("⚠ the FIRST menu's own letter opens it — index 0 is a match, not a miss", () => {
  // The fixture's other mnemonic tests all land on menus 1 and 2.
  assert.deepEqual(press(title(2), "f").nav, { title: 0, path: [0] });
  assert.equal(press(title(2), "f").handled, true);
});

test("⚠ a title ONE past the last menu (the bar shrank under it) answers nothing", () => {
  // `t >= n`, at n exactly: the existing out-of-range case is IDLE's -1, the other end.
  const stale: MenuNav = { title: MENUS_FIXTURE.length, path: [] };
  for (const k of ["ArrowRight", "ArrowDown", "Home", "Escape"]) {
    const r = menuKey(MENUS_FIXTURE, stale, k);
    assert.equal(r.handled, false, k);
    assert.deepEqual(r.nav, stale, `${k} moved a nav that points at no menu`);
  }
});

test("an underlined letter on a focused title opens that menu; a letter in a menu jumps to a row", () => {
  assert.deepEqual(press(title(0), "h").nav, { title: 2, path: [0] });
  assert.deepEqual(press(title(0), "E").nav, { title: 1, path: [3] }, "case-insensitive, first enabled");
  assert.equal(press(title(0), "z").handled, false, "no such letter: not ours");
  // Type-ahead: the NEXT selectable row starting with the letter, wrapping — and never a greyed one.
  assert.deepEqual(press({ title: 0, path: [0] }, "s").nav.path, [4], "Save");
  assert.deepEqual(press({ title: 0, path: [4] }, "s").nav.path, [8], "then Settings…");
  assert.deepEqual(press({ title: 0, path: [8] }, "s").nav.path, [4], "then round to Save");
  assert.deepEqual(press({ title: 0, path: [0] }, "p").nav.path, [0], "Print is greyed — nothing moves");
});

test("mnemonics are unique, stable, and assigned over EVERY menu", () => {
  const labels = MENUS.map((m) => m.label);
  const at = assignMnemonics(labels);
  const letters = labels.map((l, i) => l[at[i]]?.toLowerCase());
  assert.ok(at.every((i) => i >= 0), `a menu has no letter: ${labels.filter((_, i) => at[i] < 0)}`);
  assert.equal(new Set(letters).size, letters.length, `two menus share a letter: ${letters.join("")}`);
  // The first letter wherever it is free — the convention every desktop menu bar teaches.
  assert.equal(letters[labels.indexOf("File")], "f");
  assert.equal(letters[labels.indexOf("Edit")], "e");
  assert.equal(letters[labels.indexOf("Help")], "h");
  // Rules and Report both start with R; Rules comes first and keeps it.
  assert.equal(letters[labels.indexOf("Rules")], "r");
  assert.equal(letters[labels.indexOf("Report")], "p", "Report's first free letter (R and e are taken)");
  assert.deepEqual(assignMnemonics(["Ab", "Ab", "Ab", "Ab"]), [0, 1, -1, -1], "nothing left → -1, never a duplicate");
});

test("the pointer moves the same state: hover activates a row, a parent opens its submenu, leaving closes it", () => {
  const open = { title: 0, path: [-1] };
  assert.deepEqual(hoverItem(open, 0, 4, leaf("Save")), { title: 0, path: [4] });
  const exportRow = MENUS_FIXTURE[0].items[5];
  const hovered = hoverItem(open, 0, 5, exportRow);
  assert.deepEqual(hovered, { title: 0, path: [5, -1] }, "a live parent opens with nothing active inside");
  assert.deepEqual(hoverItem(open, 0, 6, MENUS_FIXTURE[0].items[6]), { title: 0, path: [6] }, "a parent with nothing built does NOT open");
  assert.deepEqual(hoverItem({ title: 0, path: [5, 2] }, 1, 3, leaf("XER…")), { title: 0, path: [5, 3] });
  assert.deepEqual(leaveItem(hovered, 0, 5), { title: 0, path: [5] }, "leaving the parent closes its submenu");
  assert.deepEqual(leaveItem(hovered, 0, 4), hovered, "leaving a different row changes nothing");
  // ⚠ Leaving a LEAF row returns the very same state object: the pointer crosses rows constantly,
  // and a new-but-equal object would re-render the whole bar on every one of them.
  const onLeaf = { title: 0, path: [4] };
  assert.equal(leaveItem(onLeaf, 0, 4), onLeaf, "leaving a leaf row made a new state");
  assert.deepEqual(hoverItem(IDLE, 0, 1, leaf("x")), IDLE, "no menu open, nothing to hover");
  // And the keyboard carries on from where the pointer left it.
  assert.deepEqual(press(hovered, "ArrowDown").nav, { title: 0, path: [5, 2] });
});

test("focus goes to the deepest ACTIVE row, else to what opened the level, else the title", () => {
  assert.equal(focusTarget(IDLE), null);
  assert.deepEqual(focusTarget(title(1)), { title: 1, item: null });
  assert.deepEqual(focusTarget({ title: 0, path: [-1] }), { title: 0, item: null });
  assert.deepEqual(focusTarget({ title: 0, path: [5, -1] }), { title: 0, item: [5] });
  assert.deepEqual(focusTarget({ title: 0, path: [5, 3] }), { title: 0, item: [5, 3] });
  // ⚠ Row 0 is a row (sweep 2026-10-02): every fixture above used 5, 3 or -1, so "active" read
  // as `> 0` passed while the FIRST row of every menu could never take focus.
  assert.deepEqual(focusTarget({ title: 0, path: [0] }), { title: 0, item: [0] });
  assert.deepEqual(focusTarget({ title: 0, path: [5, 0] }), { title: 0, item: [5, 0] });
});

test("⚠ type-ahead counts the LAST row and the FIRST row as positions like any other (sweep 2026-10-02)", () => {
  // Nothing highlighted in Export's submenu (the pointer opened it): the letter of its LAST row
  // must reach it — the search walks every row once, the last included.
  assert.deepEqual(press({ title: 0, path: [5, -1] }, "x").nav.path, [5, 3], "XER… is the last row");
  // From row 0, the NEXT match is wanted, even when row 0 itself matches: two rows start with S.
  const two: NavMenu[] = [{ label: "M", mnemonic: "m", items: [leaf("Save"), leaf("Settings")] }];
  assert.deepEqual(menuKey(two, { title: 0, path: [0] }, "s").nav.path, [1], "Save → Settings, not Save again");
  assert.deepEqual(menuKey(two, { title: 0, path: [1] }, "s").nav.path, [0], "the control: and round again");
});

const k = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });

test("F10 alone toggles the bar; Shift+F10 (the context-menu key) and modified F10 do not", () => {
  assert.deepEqual(barChord(k("F10"), false), { kind: "toggle" });
  assert.deepEqual(barChord(k("F10"), true), { kind: "toggle" }, "F10 works on a Mac too");
  for (const mods of [{ shiftKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
    assert.equal(barChord(k("F10", mods), false), null, JSON.stringify(mods));
  }
  assert.equal(barChord(k("F9"), false), null);
});

test("Alt+letter is a mnemonic only with NO other modifier, and never on macOS", () => {
  assert.deepEqual(barChord(k("f", { altKey: true }), false), { kind: "mnemonic", letter: "f" });
  assert.deepEqual(barChord({ ...k("ƒ", { altKey: true }), code: "KeyF" }, false), { kind: "mnemonic", letter: "f" }, "the physical key when the character is not a letter");
  assert.equal(barChord(k("D", { altKey: true, shiftKey: true }), false), null, "Alt+Shift+D is Describe the selection");
  assert.equal(barChord(k("m", { altKey: true, ctrlKey: true }), false), null, "Ctrl+Alt+M adds a comment — and Ctrl+Alt is AltGr");
  assert.equal(barChord(k("ArrowLeft", { altKey: true }), false), null, "Alt+← collapses a row");
  assert.equal(barChord(k("Enter", { altKey: true }), false), null);
  assert.equal(barChord(k("f", { altKey: true }), true), null, "Option+F types ƒ on a Mac");
  assert.equal(barChord(k("f"), false), null, "a bare letter edits the cell");
});

test("a bare Alt toggles the bar; Alt with anything in between does not", () => {
  const alt = bareAltTracker(false);
  // The control: pressed and released alone, it fires.
  alt.down(k("Alt", { altKey: true }));
  assert.equal(alt.up(k("Alt")), true, "a bare Alt did nothing");
  // Alt+← (collapse a row): the arrow in between disarms it.
  alt.down(k("Alt", { altKey: true }));
  alt.down(k("ArrowLeft", { altKey: true }));
  assert.equal(alt.up(k("Alt")), false, "Alt+← then releasing Alt focused the menu bar");
  // Alt-drag of the fill handle, Alt+Tab away.
  alt.down(k("Alt", { altKey: true }));
  alt.disarm();
  assert.equal(alt.up(k("Alt")), false, "a pointer press under Alt focused the menu bar");
  // Ctrl+Alt (AltGr), Shift+Alt — not a bare Alt.
  alt.down(k("Alt", { altKey: true, ctrlKey: true }));
  assert.equal(alt.up(k("Alt")), false);
  alt.down(k("Alt", { altKey: true, shiftKey: true }));
  assert.equal(alt.up(k("Alt")), false);
  // One release fires once.
  alt.down(k("Alt", { altKey: true }));
  assert.equal(alt.up(k("Alt")), true);
  assert.equal(alt.up(k("Alt")), false, "a second release with no press fired again");
  // A different key's release is not Alt's.
  alt.down(k("Alt", { altKey: true }));
  assert.equal(alt.up(k("x")), false);
  // macOS: never.
  const mac = bareAltTracker(true);
  mac.down(k("Alt", { altKey: true }));
  assert.equal(mac.up(k("Alt")), false, "Option alone focused the menu bar on a Mac");
});
