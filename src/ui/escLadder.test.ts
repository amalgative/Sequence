import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeBelongsToMenuBar, escapeBelongsToOpenSelect, escapeClearsTrace, escapeLeavesLookAhead, escapeLeavesPresentation, escapeMayClosePanel } from "./escLadder";

test("rung 0: Esc with focus in the MENU BAR is the menu bar's — the ladder defers; anywhere else it does not", () => {
  // A stand-in for `Element.closest`: the target sits inside whatever selectors it is given.
  const inside = (...sel: string[]) => ({ closest: (s: string) => (sel.includes(s) ? {} : null) });
  assert.equal(escapeBelongsToMenuBar(inside('[role="menubar"]')), true, "Esc in an open menu closed a dock panel instead");
  // ⚠ The controls: the grid, a dock panel, nothing at all — the ladder must still run for them.
  assert.equal(escapeBelongsToMenuBar(inside(".grid-root")), false, "Esc in the grid was handed to the menu bar");
  assert.equal(escapeBelongsToMenuBar(inside()), false);
  assert.equal(escapeBelongsToMenuBar(null), false);
  assert.equal(escapeBelongsToMenuBar({}), false, "a target with no closest() (the window, a text node)");
});

test("the shell's Esc ladder asks rung 0 BEFORE it can close a dock panel", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
  const ask = app.indexOf("escapeBelongsToMenuBar(e.target");
  const close = app.indexOf("api.removePanel(active)");
  assert.ok(ask > 0, "the ladder never asks whether the menu bar has the keystroke");
  assert.ok(close > ask, "the ladder can close a panel before asking the menu bar");
  // …and inside the same handler: no other effect starts between the two.
  assert.ok(!app.slice(ask, close).includes("useEffect("), "rung 0 is asked in a different handler from rung 4");
});

test("Esc on a PRESENTING map leaves presentation first; anything else falls to rung 4 as before", () => {
  assert.equal(escapeLeavesPresentation("map", true), true, "Esc on a presenting map would close the panel instead of leaving presentation");
  assert.equal(escapeLeavesPresentation("map", false), false, "a map that is not presenting must still close on Esc");
  // The schedule in front while the map presents: Esc there is the grid's (clear the selection).
  assert.equal(escapeLeavesPresentation("schedule", true), false, "Esc in the grid left the map's presentation mode");
  assert.equal(escapeLeavesPresentation(undefined, true), false);
});

test("⛔ Esc never closes the schedule; every other dock panel still closes (owner's ruling)", () => {
  assert.equal(escapeMayClosePanel("schedule"), false, "Esc in the grid closed the grid");
  // ⚠ The control: the rung still exists for the panels it was built for.
  for (const id of ["detail", "calendar", "board", "map", "reports", "automation"]) assert.equal(escapeMayClosePanel(id), true, `${id} no longer closes on Esc`);
});

test("rung 4, first: the schedule or calendar SHOWING the look-ahead leaves the mode on Esc — and closes nothing", () => {
  assert.equal(escapeLeavesLookAhead("schedule", true), true, "Esc in the grid did not leave the look-ahead");
  assert.equal(escapeLeavesLookAhead("calendar", true), true);
  // ⚠ The controls: another panel in front closes as it always has, and with the mode off the
  // schedule still declines rung 4 and falls through to the selection.
  assert.equal(escapeLeavesLookAhead("board", true), false, "Esc on the Board left the look-ahead instead of closing the Board");
  assert.equal(escapeLeavesLookAhead("detail", true), false);
  assert.equal(escapeLeavesLookAhead("schedule", false), false);
  assert.equal(escapeLeavesLookAhead(undefined, true), false);
});

test("the shell asks the look-ahead rung BEFORE the last-panel guard and before closing anything", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
  const ask = app.indexOf("escapeLeavesLookAhead(front?.id");
  const guard = app.indexOf("if (api.panels.length <= 1) return; // never leave the window empty");
  const close = app.indexOf("api.removePanel(active)");
  assert.ok(ask > 0 && guard > 0 && close > 0, "the anchors moved — this test is reading nothing");
  // ⚠ Before the guard: with the schedule as the ONLY panel the guard returns, and Esc would then
  // never leave the look-ahead at all.
  assert.ok(ask < guard && ask < close);
  assert.ok(app.includes('dispatch("view.lookAhead", { on: false })'), "Esc must leave through the same action as Exit");
});

test("rung 4, first of the modes: the schedule in front with a TRACE clears it on Esc — and closes nothing", () => {
  assert.equal(escapeClearsTrace("schedule", true), true, "Esc in the schedule left the trace on");
  // ⚠ The controls: the trace is drawn on the schedule's Gantt only, so another panel in front
  // closes as it always has, and with no trace the schedule declines and falls through.
  assert.equal(escapeClearsTrace("calendar", true), false, "Esc on the Calendar cleared a trace it does not draw");
  assert.equal(escapeClearsTrace("board", true), false);
  assert.equal(escapeClearsTrace("schedule", false), false, "Esc with nothing traced was swallowed");
  assert.equal(escapeClearsTrace(undefined, true), false);
});

test("the shell asks the trace rung BEFORE the look-ahead, the last-panel guard and closing anything", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
  const ask = app.indexOf("escapeClearsTrace(front?.id");
  const lookAhead = app.indexOf("escapeLeavesLookAhead(front?.id");
  const guard = app.indexOf("if (api.panels.length <= 1) return; // never leave the window empty");
  const close = app.indexOf("api.removePanel(active)");
  assert.ok(ask > 0 && lookAhead > 0 && guard > 0 && close > 0, "the anchors moved — this test is reading nothing");
  // ⚠ Innermost first: a trace drawn over the look-ahead goes on the first Esc, the look-ahead on the second.
  assert.ok(ask < lookAhead, "Esc would leave the look-ahead with a trace still drawn over it");
  assert.ok(ask < guard && ask < close, "with the schedule the only panel, the guard would return before the trace cleared");
  assert.ok(app.includes('dispatch("view.trace", { direction: "off" })'), "Esc must clear through the same action as Clear trace");
});

test("rung 0b: Esc inside an open Select belongs to Select and does not close the dock panel", async () => {
  const inside = (...sel: string[]) => ({ closest: (s: string) => (sel.includes(s) ? {} : null) });
  assert.equal(escapeBelongsToOpenSelect(null, true), true, "an open .uisel-popup must keep Esc out of the dock ladder");
  assert.equal(escapeBelongsToOpenSelect(inside('[role="combobox"][aria-expanded="true"]'), false), true);
  assert.equal(escapeBelongsToOpenSelect(inside('[role="combobox"][aria-expanded="false"]'), false), false);
  assert.equal(escapeBelongsToOpenSelect(inside(".grid-root"), false), false);
  assert.equal(escapeBelongsToOpenSelect(null, false), false);

  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
  const askSelect = app.indexOf("escapeBelongsToOpenSelect(");
  const close = app.indexOf("api.removePanel(active)");
  assert.ok(askSelect > 0 && close > askSelect, "App must check escapeBelongsToOpenSelect before closing a dock panel");
});
