/**
 * The seam between the conductor and React's dock — `plan.md` invariant 9, A13, D11.
 *
 * ⚠⚠ **8 of its 9 value exports were named by no test anywhere**, found by
 * `tools/symbol-reach.mjs` on 2026-09-02. It is also a file the mutation sweep
 * generates ZERO mutants for — module-level singletons and null checks, with no
 * comparison, arithmetic or `&&` for the operators to change. So it came back
 * "swept" having never been measured, and nothing named it either.
 *
 * ⚠⚠ **WHAT IT ACTUALLY GUARDS IS A DATA-LOSS PATH.** Its own header, on the dock
 * bridge: *"capturing before the dock is mounted must be distinguishable from
 * capturing an empty dock, or a profile saved a moment too early would silently
 * record 'no panels' and restore a blank shell."* That is §18.3 losing somebody's
 * workspace, and the ONLY thing standing between it and the user is `captureDock`
 * returning `null` rather than a layout. Every assertion below is about the
 * unmounted answers being distinct, not about the happy path.
 *
 * ⚠ **Module-level singletons**, deliberately — the header explains why a second
 * store for "which panels are open" is how the dock and the app start disagreeing.
 * So every test resets the registry it touched; `reset()` runs first in each.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyDock,
  captureDock,
  openBoard,
  openCalendar,
  openNetwork,
  openPanel,
  setDockBridge,
  setOpenBoard,
  setOpenCalendar,
  setOpenNetwork,
  setOpenPanel,
} from "./viewSurfaces";
import { DockLayoutSchema, type DockLayout } from "./workspace";

/** Put every singleton back to "nothing is mounted". */
function reset(): void {
  setOpenCalendar(null);
  setOpenBoard(null);
  setOpenNetwork(null);
  setOpenPanel(null);
  setDockBridge(null);
}

const emptyDock = (): DockLayout => DockLayoutSchema.parse({});

test("⚠⚠ before the dock is mounted, every accessor says so RATHER THAN guessing", () => {
  // The whole point of the module. An `openCalendar` that returned "closed" when no
  // dock exists would tell an agent it had just closed something; a `captureDock`
  // that returned an empty layout would let a profile record "no panels".
  reset();
  assert.equal(openCalendar(), null, "a calendar toggle answered before the dock existed");
  assert.equal(openBoard(), null, "a board toggle answered before the dock existed");
  assert.equal(openNetwork(), null, "a network toggle answered before the dock existed");
  assert.equal(captureDock(), null, "an unmounted dock was captured as a LAYOUT — a profile would save a blank shell");
  assert.equal(applyDock(emptyDock()), false, "applying to no dock reported success");
  assert.doesNotThrow(() => openPanel("history"), "opening a panel before the shell exists threw");
});

test("⚠⚠ an EMPTY dock and an UNMOUNTED dock are different answers", () => {
  // The distinction the header names, asserted directly rather than implied by the
  // test above. A real dock that happens to hold nothing must capture as a layout;
  // only the absence of a dock is `null`. Collapsing the two is how §18.3 saves a
  // profile that restores a blank shell.
  reset();
  assert.equal(captureDock(), null);

  const dock = emptyDock();
  setDockBridge({ capture: () => dock, apply: () => {} });
  assert.deepEqual(captureDock(), dock, "a mounted-but-empty dock captured as `null`");
  assert.notEqual(captureDock(), null, "the two states are indistinguishable");
  reset();
});

test("⚠ a toggle's own answer passes through — `closed` is not flattened to `opened`", () => {
  // §A13: these TOGGLE, and "an action that says 'opened' when it closed something is
  // worse than no answer, for a person and for an agent". Both values are asserted
  // because a passthrough that hard-coded either one would satisfy a single case.
  reset();
  setOpenCalendar(() => "closed");
  assert.equal(openCalendar(), "closed");
  setOpenCalendar(() => "opened");
  assert.equal(openCalendar(), "opened");
  reset();
});

test("⚠⚠ the calendar and the board are INDEPENDENT registrations", () => {
  // Two singletons, and one assignment must not fill the other. Three fixtures: each
  // alone, then both — one registration cannot separate "two slots" from "one slot
  // read twice".
  reset();
  setOpenCalendar(() => "opened");
  assert.equal(openCalendar(), "opened");
  assert.equal(openBoard(), null, "registering the calendar also registered the board");

  reset();
  setOpenBoard(() => "opened");
  assert.equal(openBoard(), "opened");
  assert.equal(openCalendar(), null, "registering the board also registered the calendar");

  reset();
  setOpenCalendar(() => "opened");
  setOpenBoard(() => "closed");
  assert.equal(openCalendar(), "opened");
  assert.equal(openBoard(), "closed", "the two surfaces share one slot");
  reset();
});

test("⚠ unregistering ONE surface leaves the other mounted", () => {
  // The unmount path. `App` clears these when the dock goes away; clearing one must
  // not silently take the other with it.
  reset();
  setOpenCalendar(() => "opened");
  setOpenBoard(() => "opened");
  setOpenCalendar(null);
  assert.equal(openCalendar(), null);
  assert.equal(openBoard(), "opened", "unregistering the calendar unmounted the board too");
  reset();
});

test("⚠⚠ `setDockBridge(null)` clears BOTH halves, not just the one it is asked about", () => {
  // `captureDockImpl` and `applyDockImpl` are set from one object and must be cleared
  // together. A half-cleared bridge is the worst of the three states: `applyDock`
  // would report success while `captureDock` says nothing is mounted, so a profile
  // could be applied to a dock it could never have been captured from.
  reset();
  const applied: DockLayout[] = [];
  setDockBridge({ capture: emptyDock, apply: (d) => applied.push(d) });
  assert.notEqual(captureDock(), null, "the control — the bridge really was registered");
  assert.equal(applyDock(emptyDock()), true);

  setDockBridge(null);
  assert.equal(captureDock(), null, "capture survived the bridge being cleared");
  assert.equal(applyDock(emptyDock()), false, "apply survived the bridge being cleared");
  assert.equal(applied.length, 1, "a cleared bridge was still called");
  reset();
});

test("⚠ `applyDock` reaches the dock with the layout it was given, and says it did", () => {
  reset();
  const applied: DockLayout[] = [];
  const dock = emptyDock();
  setDockBridge({ capture: emptyDock, apply: (d) => applied.push(d) });

  assert.equal(applyDock(dock), true);
  assert.equal(applied.length, 1, "applyDock reported success without calling the dock");
  assert.deepEqual(applied[0], dock, "the dock was handed a different layout");
  reset();
});

test("⚠ a registered panel opener is called with the id it was given", () => {
  reset();
  const opened: string[] = [];
  setOpenPanel((id) => opened.push(id));
  openPanel("history");
  openPanel("quality");
  assert.deepEqual(opened, ["history", "quality"]);

  setOpenPanel(null);
  openPanel("history");
  assert.deepEqual(opened, ["history", "quality"], "a cleared opener was still called");
  reset();
});
