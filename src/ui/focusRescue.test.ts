/**
 * `focusRescue.ts` — where focus goes when a control's own action takes it off the page. The decision
 * is held here with plain values; the DOM half (focus really landing) is driven by
 * `tools/probes/a11y-065.steps.mjs`, and the last test pins that each 0.6.5 surface that found the
 * defect ASKS it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rescueFocusSoon, rescueTarget, type RescueScene } from "./focusRescue";

const BODY = "body";
/** A little page: what is on it, and what has focus. */
const scene = (active: string | null, attached: string[], candidates: (string | null)[]): RescueScene<string> => ({
  active,
  isBody: (el) => el === BODY,
  // ⚠ Throws on `null`, as `el.isConnected` does in a page: asking it of "nothing focused" is a bug.
  isAttached: (el) => el.length >= 0 && (el === BODY || attached.includes(el)),
  candidates,
});

test("⛔ focus dropped to <body> goes to the first candidate still on the page", () => {
  assert.equal(rescueTarget(scene(BODY, ["rename", "grid"], ["rename", "grid"])), "rename");
});

test("⛔ focus on an element that has LEFT the page counts as lost too", () => {
  // The pressed button, unmounted, can still be document.activeElement for a moment.
  assert.equal(rescueTarget(scene("gone-button", ["grid"], ["grid"])), "grid");
  assert.equal(rescueTarget(scene(null, ["grid"], ["grid"])), "grid", "nothing focused at all");
});

test("⛔ focus still on the page is LEFT where it is — the button survived, or the action opened a field", () => {
  assert.equal(rescueTarget(scene("keep", ["keep", "rename", "grid"], ["rename", "grid"])), null);
});

test("⚠ a candidate that has gone, or is missing, is passed over for the next", () => {
  assert.equal(rescueTarget(scene(BODY, ["grid"], [null, "deleted-row", "grid"])), "grid");
});

test("⚠ <body> is never a target, even offered as a candidate; nothing left → null", () => {
  assert.equal(rescueTarget(scene(BODY, [], [BODY])), null);
  assert.equal(rescueTarget(scene(BODY, [], [])), null);
});

/**
 * 0.6.6 accessibility walk: a button that DISABLES itself — the levelling review's Accept all with
 * every move ticked, a conversation's Post with the box now empty — still has focus, attached, in the
 * frame after it is pressed. The browser drops it to <body> only afterwards.
 */
test("⛔ focus on a control that has just been DISABLED counts as lost — it is about to go to <body>", () => {
  const disabled = new Set(["accept-all"]);
  const s = { ...scene("accept-all", ["accept-all", "reject-all", "grid"], ["reject-all", "grid"]), canHoldFocus: (el: string) => !disabled.has(el) };
  assert.equal(rescueTarget(s), "reject-all");
  // Control: the same scene with the button still enabled — focus is left where it is.
  assert.equal(rescueTarget({ ...s, canHoldFocus: () => true }), null);
});

test("⛔ a DISABLED candidate is passed over, as one that has gone is", () => {
  const disabled = new Set(["post", "reject-all"]);
  const s = { ...scene(BODY, ["reject-all", "box", "grid"], ["reject-all", "box", "grid"]), canHoldFocus: (el: string) => !disabled.has(el) };
  assert.equal(rescueTarget(s), "box");
});

test("⚠ with no canHoldFocus, every attached element can hold focus — the 0.6.5 callers are unchanged", () => {
  assert.equal(rescueTarget(scene("keep", ["keep"], ["grid"])), null);
  assert.equal(rescueTarget(scene(BODY, ["rename"], ["rename"])), "rename");
});

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

/**
 * ⚠ Pinned by the 0.6.5 mutation sweep: `rescueFocusSoon` itself, against the smallest page that has
 * a window, a document, an element type and a grid — stubbed, and put back afterwards.
 */
test("rescueFocusSoon: focus lost to <body> lands on the grid after the frame; focus still on the page is left alone", () => {
  class FakeElement {
    isConnected = true;
    focused = 0;
    focus() {
      this.focused++;
    }
  }
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, document: g.document, HTMLElement: g.HTMLElement };
  const body = new FakeElement();
  const gridEl = new FakeElement();
  const doc = { activeElement: body as FakeElement, body, querySelector: (sel: string) => (sel === ".grid-root" ? gridEl : null) };
  g.HTMLElement = FakeElement;
  g.document = doc;
  g.window = { requestAnimationFrame: (f: (t: number) => void) => (f(0), 1) };
  try {
    rescueFocusSoon();
    assert.equal(gridEl.focused, 1, "focus on <body> was not rescued to the grid");
    const button = new FakeElement();
    doc.activeElement = button;
    rescueFocusSoon();
    assert.equal(gridEl.focused, 1, "control: focus still on the page is left where it is");
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
  }
});

test("⛔ rescueFocusSoon reads a DISABLED focused control as lost, and does not land on a disabled candidate", () => {
  class FakeElement {
    isConnected = true;
    disabled = false;
    focused = 0;
    focus() {
      this.focused++;
    }
  }
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, document: g.document, HTMLElement: g.HTMLElement };
  const body = new FakeElement();
  const gridEl = new FakeElement();
  const doc = { activeElement: body as FakeElement, body, querySelector: (sel: string) => (sel === ".grid-root" ? gridEl : null) };
  g.HTMLElement = FakeElement;
  g.document = doc;
  g.window = { requestAnimationFrame: (f: (t: number) => void) => (f(0), 1) };
  try {
    const acceptAll = new FakeElement();
    acceptAll.disabled = true; // pressed, and every move is now ticked
    const rejectAll = new FakeElement();
    rejectAll.disabled = true; // a candidate that cannot take it either
    doc.activeElement = acceptAll;
    rescueFocusSoon(() => [rejectAll as unknown as HTMLElement]);
    assert.equal(rejectAll.focused, 0, "a disabled candidate took focus");
    assert.equal(gridEl.focused, 1, "focus on a disabled control was not rescued");
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
  }
});

test("⛔ every control the re-walk found dropping focus asks rescueFocusSoon after it goes", () => {
  // Each entry: the file, and the text of the construct that removes the focused control.
  const sites: [string, RegExp][] = [
    ["ui/ScenarioEditBanner.tsx", /stopEditing", \{\}\);\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*rescueFocusSoon\(\)/],
    ["ui/StatusBar.tsx", /setCompareScenario\(null\);\s*\/\/[^\n]*\n\s*rescueFocusSoon\(\)/],
    ["ui/panels/ResourceCalendarSection.tsx", /"resource\.removeLeave"[\s\S]{0,400}rescueFocusSoon\(/],
    ["ui/TaskTemplateDialogs.tsx", /const toIdle = [\s\S]{0,120}rescueFocusSoon\(/],
    ["ui/ScenarioCompareView.tsx", /const closeConfirm = \(\) => \{\s*setAdopting\(null\);\s*rescueFocusSoon\(/],
  ];
  for (const [rel, re] of sites) assert.match(read(rel), re, `${rel}: the control goes and focus is not rescued`);
});
