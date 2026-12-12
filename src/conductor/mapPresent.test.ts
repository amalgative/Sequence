/**
 * `map.present` — the Milestone Map's presentation mode (`spec.md` §6.5, ROADMAP 5.11) through the
 * conductor, the door the panel's Present button, the View menu, the palette and an agent all use.
 *
 * What the panel DOES with the state (rows collapsed, the page taller, no placeholder text) is
 * measured in the real page by `tools/probes/milestone-map-presentation.steps.mjs`; this file holds
 * what the action itself promises: on / off / switch, entering opens the panel, a refusal when there
 * is no workspace to open it in, and that none of it touches the file.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useMilestoneMapViewStore } from "../state/milestoneMapViewStore";
import { setOpenMilestoneMap } from "../model/viewSurfaces";
import { demoSheet } from "../model/factory";

const view = () => useMilestoneMapViewStore.getState();

/** A stand-in dock: records every request to show or toggle the map panel. */
function fakeDock(): ("toggle" | "show")[] {
  const asked: ("toggle" | "show")[] = [];
  setOpenMilestoneMap((mode) => {
    asked.push(mode);
    return "opened";
  });
  return asked;
}

async function present(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await conductor.dispatch("map.present", params);
  assert.equal(r.ok, true, `map.present did not dispatch: ${(r as { error?: string }).error}`);
  return r.result as Record<string, unknown>;
}

test("map.present turns presentation on and off, and with no `on` it SWITCHES", async () => {
  view().setPresenting(false);
  fakeDock();
  assert.deepEqual(await present({ on: true }), { presenting: true });
  assert.equal(view().presenting, true);
  // `on: true` twice is still on — it sets, it does not switch.
  assert.deepEqual(await present({ on: true }), { presenting: true });
  assert.equal(view().presenting, true);
  assert.deepEqual(await present({}), { presenting: false }, "omitting `on` switched an ON map off");
  assert.equal(view().presenting, false);
  assert.deepEqual(await present({}), { presenting: true }, "omitting `on` switched an OFF map on");
  assert.deepEqual(await present({ on: false }), { presenting: false });
  assert.equal(view().presenting, false);
  setOpenMilestoneMap(null);
});

test("entering OPENS the map panel (never toggles it shut); leaving does not touch the dock", async () => {
  view().setPresenting(false);
  const asked = fakeDock();
  await present({ on: true });
  assert.deepEqual(asked, ["show"], "entering presentation must show the panel — a toggle could close an open one");
  await present({ on: false });
  assert.deepEqual(asked, ["show"], "leaving presentation asked the dock for something");
  setOpenMilestoneMap(null);
});

test("with no workspace to show the map in, entering is REFUSED and the state stays off", async () => {
  view().setPresenting(false);
  setOpenMilestoneMap(null);
  const r = await present({ on: true });
  assert.match(String(r.error ?? ""), /not ready/, "a presentation mode for a panel that cannot open was reported as on");
  assert.equal(view().presenting, false);
  // Leaving needs no panel, so it still answers.
  assert.deepEqual(await present({ on: false }), { presenting: false });
});

test("presenting is a VIEW state — the sheet is untouched and the palette does not say it changes data", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const before = useSheetStore.getState().sheet;
  fakeDock();
  await present({ on: true });
  await present({ on: false });
  assert.equal(useSheetStore.getState().sheet, before, "presenting replaced the sheet — it would be saved and undoable");
  const info = conductor.list().find((a) => a.name === "map.present");
  assert.ok(info, "map.present is registered");
  assert.equal(info.kind, "read", "a `mutate` would show as \"changes data\" in the command palette");
  // Person-facing words carry no internal document references.
  for (const words of [info.title, info.summary, info.description]) {
    assert.doesNotMatch(words, /§|spec\.md|ROADMAP|plan\.md|invariant/i, `internal reference in "${words}"`);
  }
  setOpenMilestoneMap(null);
});
