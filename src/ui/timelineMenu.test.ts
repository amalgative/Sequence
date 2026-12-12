/**
 * Right-click on EMPTY timeline space ▸ *Copy Gantt as image* / *Export Gantt as PNG…*
 * (2026-10-07) — `render/gantt/barMenu.ts`'s `TIMELINE_MENU` and `onEmptySpace`, run through
 * `state/shellActions.ts` exactly as the menu bar runs the same two actions. The right-click itself
 * is driven in `tools/probes/gantt-loose-ends.steps.mjs`.
 *
 * ⚠ Here, in `ui/`, because the claim is that the timeline's menu and the MENU BAR agree — and only
 * `ui/` may read both.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MENUS, MENU_SURFACE, type Item } from "./MenuBar";
import { conductor } from "../conductor/actions";
import { onEmptySpace, TIMELINE_MENU } from "../render/gantt/barMenu";
import { runInShell, setShellRunner } from "../state/shellActions";
import { describe } from "./resultSentence";

const leaves = (items: Item[]): Item[] => items.flatMap((i) => (i.items ? leaves(i.items) : [i]));
const menuBarItems = MENUS.flatMap((m) => leaves(m.items));

test("the timeline menu offers the picture's two outputs — both registered actions", () => {
  assert.deepEqual(TIMELINE_MENU.map((t) => t.action), ["output.copyImage", "output.exportImage"]);
  const registered = new Set(conductor.list().map((a) => a.name));
  for (const t of TIMELINE_MENU) assert.ok(registered.has(t.action), `${t.action} is registered`);
});

test("⚠ the SAME actions the menu bar offers: Copy is Edit's wording; Export opens the same dialog File ▸ Export does", () => {
  const copy = menuBarItems.find((i) => i.action === "output.copyImage");
  assert.equal(copy?.label, TIMELINE_MENU[0]!.label, "Copy Gantt as image — one name for one action");
  // Export Gantt as PNG… is a SURFACE item: what `openMenuSurface` opens for both doors.
  assert.deepEqual(MENU_SURFACE["output.exportImage"], { dialog: "ganttImage" });
  assert.ok(TIMELINE_MENU[1]!.label.endsWith("…"), "and its label says it asks something first");
  // Copy is not a surface item: it dispatches, and its result is a notice — never raw JSON.
  assert.equal(MENU_SURFACE["output.copyImage"], undefined);
  assert.equal(describe("output.copyImage", { copied: true, summary: "Drew 9 rows" })?.kind, "notice");
});

test("onEmptySpace: no bar under the press — no row, or a row's lane beside its bar — and NOT a summary's body", () => {
  assert.equal(onEmptySpace(null, false), true, "between rows, or a row with no bar");
  assert.equal(onEmptySpace({ zone: "none" }, false), true, "beside a bar on its row, or below the last row");
  assert.equal(onEmptySpace({ zone: "none" }, true), false, "a summary's body: zone none, but a bar");
  for (const zone of ["move", "resize-start", "resize-finish", "progress", "link"]) {
    assert.equal(onEmptySpace({ zone }, false), false, `${zone} is a bar's`);
  }
});

test("runInShell: the shell's runner, by name — and false, with nothing run, when no shell is up", () => {
  const ran: string[] = [];
  setShellRunner(null);
  assert.equal(runInShell("output.copyImage", "Copy Gantt as image"), false);
  setShellRunner((action, label) => ran.push(`${action}|${label}`));
  try {
    assert.equal(runInShell("output.copyImage", "Copy Gantt as image"), true);
    assert.deepEqual(ran, ["output.copyImage|Copy Gantt as image"]);
  } finally {
    setShellRunner(null);
  }
  assert.equal(runInShell("output.exportImage", "x"), false, "withdrawn");
  assert.equal(ran.length, 1);
});
