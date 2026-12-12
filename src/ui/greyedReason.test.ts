/**
 * A greyed toolbar button gives the SAME reason the menu gives for the same action — one source,
 * `greyedWhy` (`actionAvailability.ts`), read by both renderers (2026-10-06). And Today greys
 * when the programme's timeline does not reach today, with the sentence `view.today` and `Mod+T`
 * refuse by as its reason.
 *
 * ⚠ The rule is tested as data, then the TOOLBAR is rendered to static markup against the real
 * store, so a button whose grey had come loose from the rule fails here — not only a source pin.
 * The tooltip opens on hover only, so its text is pinned by source and looked at in the sweep probe.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { conductor } from "../conductor/actions";
import { NOTHING } from "../model/nothingToDo";
import { demoSheet } from "../model/factory";
import { fromDayIndex, toDayIndex } from "../model/dates";
import { useSheetStore } from "../store/sheetStore";
import { useWorkspaceStore } from "../state/workspaceStore";
import { timelineWindow, todayLocal, todayOffTimeline } from "../render/gantt/viewport";
import { actionAvailable, greyedWhy, UNAVAILABLE, type Availability } from "./actionAvailability";
import { todayOffFor, useAvailability } from "./useAvailability";
import { TOOLBAR_GROUPS } from "./toolbarItems";
import { AppToolbar } from "./AppToolbar";

const has = (a: string) => conductor.has(a);
const ITEMS = TOOLBAR_GROUPS.flatMap((g) => g.items);
const idle = (over: Partial<Availability["idle"]["view"]> = {}): Availability["idle"] => ({
  view: { search: "", sort: [], groupBy: [], collapsed: new Set(), ...over },
  rows: [],
  baselines: 0,
});
const ok: Availability = { state: { canUndo: true, canRedo: true, todayOff: null }, idle: idle() };

// ── the one rule, as data ───────────────────────────────────────────────────

test("Undo and Redo: greyed with their own sentence when their stack is empty, and no sentence when not", () => {
  assert.equal(greyedWhy("edit.redo", undefined, { ...ok, state: { ...ok.state, canRedo: false } }), UNAVAILABLE.redo);
  assert.equal(greyedWhy("edit.undo", undefined, { ...ok, state: { ...ok.state, canUndo: false } }), UNAVAILABLE.undo);
  // Controls — the stacks are read separately, and a full stack gives no reason.
  assert.equal(greyedWhy("edit.redo", undefined, { ...ok, state: { ...ok.state, canUndo: false } }), null, "an empty UNDO stack greyed Redo");
  assert.equal(greyedWhy("edit.undo", undefined, { ...ok, state: { ...ok.state, canRedo: false } }), null, "an empty REDO stack greyed Undo");
  assert.notEqual(UNAVAILABLE.undo, UNAVAILABLE.redo);
});

test("⚠ Today: greyed with the timeline's own sentence when it does not reach today — and ONLY Today", () => {
  const off = "Today (2026-10-06) is after the end of this schedule's timeline (2026-02-10), so there is nothing to scroll to.";
  const a: Availability = { ...ok, state: { ...ok.state, todayOff: off } };
  assert.equal(actionAvailable("view.today", has, a.state), false, "Today stayed live off the timeline");
  assert.equal(greyedWhy("view.today", undefined, a), off);
  assert.equal(actionAvailable("view.today", has, ok.state), true, "control: Today is live when the timeline reaches today");
  assert.equal(greyedWhy("view.today", undefined, ok), null);
  const greyed = ITEMS.filter((i) => !actionAvailable(i.action, has, a.state)).map((i) => i.label);
  assert.deepEqual(greyed, ["Today"], "the timeline missing today greyed other buttons too");
});

test("the menu's 'would change nothing' reasons come through the SAME function", () => {
  assert.equal(greyedWhy("view.clearSort", undefined, ok), NOTHING.sort);
  assert.equal(greyedWhy("view.clearSort", undefined, { ...ok, idle: idle({ sort: [{}] }) }), null, "control: a sort to clear");
  assert.equal(greyedWhy(null, undefined, ok), null, "a separator has no reason");
});

test("⛔ every toolbar button greyed by state HAS a reason — no silent grey, at any combination", () => {
  for (const canUndo of [true, false])
    for (const canRedo of [true, false])
      for (const todayOff of [null, "Off the timeline."]) {
        const a: Availability = { state: { canUndo, canRedo, todayOff }, idle: idle() };
        for (const item of ITEMS) {
          const live = actionAvailable(item.action, has, a.state);
          const why = greyedWhy(item.action, item.params, a);
          assert.equal(why === null, live, `${item.label} (undo ${canUndo}, redo ${canRedo}, today ${todayOff}): live=${live} but reason=${why}`);
        }
      }
});

// ── what the toolbar reads Today's state from ───────────────────────────────

const spanning = (from: number, to: number) => ({ tasks: new Map([["a", { startDay: from, finishDay: to }]]) }) as never;

test("todayOffFor: the timeline's own sentence when today is past the window, null inside it, null with no schedule", () => {
  const t = toDayIndex(todayLocal());
  const past = spanning(t - 60, t - 30);
  const win = timelineWindow(past)!;
  assert.ok(win.to < todayLocal(), "control: the window ends before today");
  assert.equal(todayOffFor(past), todayOffTimeline(todayLocal(), win));
  assert.match(todayOffFor(past) ?? "", /after the end of this schedule's timeline/);
  assert.equal(todayOffFor(spanning(t - 5, t + 5)), null, "today inside the window greyed Today");
  assert.match(todayOffFor(spanning(t + 30, t + 60)) ?? "", /before the start/);
  assert.equal(todayOffFor(null), null, "no schedule is the action's refusal, not this grey");
});

test("⚠ todayOffFor asks again when the DAY changes — a session left open past the schedule's end greys Today", (t) => {
  // Mutation sweep 2026-10-06: the memo's key includes the day; nothing had moved the clock.
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 0, 10, 12).getTime() });
  const d = toDayIndex(todayLocal());
  const fixed = spanning(d - 5, d + 5);
  assert.equal(todayOffFor(fixed), null, "control: today is inside the window");
  t.mock.timers.setTime(new Date(2027, 5, 1, 12).getTime());
  assert.match(todayOffFor(fixed) ?? "", /after the end of this schedule's timeline/, "the same result, a later day: asked again");
});

test("todayOffFor answers for the schedule it is GIVEN — a new result is asked again, not served the last answer", () => {
  const t = toDayIndex(todayLocal());
  const past = spanning(t - 60, t - 30);
  assert.ok(todayOffFor(past));
  assert.equal(todayOffFor(spanning(t - 5, t + 5)), null, "a stale answer was served for a different schedule");
  assert.ok(todayOffFor(past), "and back again");
});

// ── the toolbar, rendered against the real store ────────────────────────────

/*
 * ⚠⚠ Static markup reads a zustand store through `useSyncExternalStore`'s SERVER snapshot, which is
 * the store's INITIAL state object — a `setState` is invisible to the render (`activityBarLayout
 * .test.ts` met this first). The first draft of this file set the live store, and its Redo
 * assertion passed only because the initial stack happens to be empty. So the state a render should
 * see is put on that initial object, for this file's process only.
 */
const initial = useSheetStore.getInitialState() as unknown as Record<string, unknown>;
const renderWith = (patch: Record<string, unknown>, el: ReactElement = createElement(AppToolbar)) => {
  Object.assign(initial, patch);
  return renderToStaticMarkup(el);
};
const button = (html: string, label: string) => {
  const m = html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`));
  assert.ok(m, `no ${label} button`);
  return m![0];
};
const t = toDayIndex(todayLocal());
/** A schedule that finished a month ago: Today has nothing to scroll to. */
const finished = spanning(t - 60, t - 30);
const running = spanning(t - 5, t + 5);

test("⚠⚠ the RENDERED toolbar greys Redo with nothing to redo and Today off the timeline — and not otherwise", () => {
  useWorkspaceStore.getState().reset();
  const sheet = demoSheet();
  let html = renderWith({ sheet, derived: finished, past: [sheet], future: [] });
  assert.match(button(html, "Redo"), /aria-disabled="true"/, "Redo live with nothing to redo");
  assert.match(button(html, "Today"), /aria-disabled="true"/, "Today live on a timeline that ends before today");
  assert.match(button(html, "Undo"), /aria-disabled="false"/, "control: Undo has something to undo");
  assert.match(button(html, "Save"), /aria-disabled="false"/, "control: Save is live");

  // Control: today inside the timeline, and something to redo.
  html = renderWith({ derived: running, future: [sheet] });
  assert.match(button(html, "Today"), /aria-disabled="false"/, "Today greyed on a timeline that reaches today");
  assert.match(button(html, "Redo"), /aria-disabled="false"/, "Redo greyed with something to redo");
  renderWith({ derived: null, past: [], future: [] }, createElement("i"));
});

test("useAvailability hands the store's state to the rule — the stacks AND today's place on the timeline", () => {
  const Probe = () => createElement("i", null, JSON.stringify(useAvailability().state));
  const read = (patch: Record<string, unknown>) =>
    JSON.parse(renderWith(patch, createElement(Probe)).replace(/^<i>|<\/i>$/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'"));
  const off = read({ sheet: demoSheet(), derived: finished, past: [], future: [] });
  assert.equal(off.canRedo, false);
  assert.equal(off.canUndo, false);
  assert.match(off.todayOff, new RegExp(`after the end of this schedule's timeline \\(${fromDayIndex(t - 30 + 7)}\\)`));
  const on = read({ derived: running, future: [demoSheet()] });
  assert.equal(on.todayOff, null, "control: today inside the timeline");
  assert.equal(on.canRedo, true);
  read({ derived: null, past: [], future: [] });
});

// ── both renderers read the one rule ────────────────────────────────────────

const src = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), "utf8");

test("⛔ the menu and the toolbar both ask greyedWhy, through the one hook — and the toolbar SHOWS the reason", () => {
  const menu = src("./MenuBar.tsx");
  const bar = src("./AppToolbar.tsx");
  for (const [name, s] of [["MenuBar.tsx", menu], ["AppToolbar.tsx", bar]] as const) {
    assert.match(s, /= useAvailability\(\);/, `${name} subscribes by a list of its own`);
    assert.match(s, /greyedWhy\(item\.action, item\.params, availability\)/, `${name} does not ask greyedWhy`);
    assert.doesNotMatch(s, /useSheetStore\(\(s\) => s\.(past|future)\.length/, `${name} reads a stack itself again`);
  }
  assert.match(bar, /const reason = live \? null : why\(item\);/, "the toolbar does not look up a greyed button's reason");
  assert.match(bar, /\{reason && <span data-greyed-why[^>]*>\{reason\}<\/span>\}/, "the toolbar tooltip does not show the reason");
  assert.match(bar, /title: available\(item\) \? undefined : \(why\(item\) \?\? undefined\),/, "a greyed overflow row does not say why");
  assert.match(bar, /actionAvailable\(item\.action, \(a\) => conductor\.has\(a\), availability\.state\) && why\(item\) === null/, "the toolbar greys by a rule other than the menu's");
});
