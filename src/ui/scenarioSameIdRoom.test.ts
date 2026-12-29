/**
 * A colleague's room scenario with the SAME id as one of this file's own (0.6.6).
 *
 * Two copies of one schedule carry the same scenario ids. `scenariosSheet` dropped only a room copy
 * marked `mine`, so a colleague's same-id scenario sat beside this file's own: the Scenarios panel's
 * "Compare scenarios…" opened Compare on that id TWICE (two children under one React key — seen
 * driving the app), and Compare's version list named this person's own "shared by" the colleague.
 * The file's own is kept and listed once; the colleague's is still in the room's list, said beside
 * the file's own, with Share as a copy offered.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sameIdSharedByColleague, scenariosSheet, useSheetStore, type RoomScenario } from "../store/sheetStore";
import { useScenarioCompareStore } from "../state/scenarioCompareStore";
import { ScenarioCompareView } from "./ScenarioCompareView";
import { demoSheet } from "../model/factory";
import { forkScenario, type Scenario } from "../model/scenario";

const OWN = "scn_samesame00000000000000001";
const ROOM_ONLY = "scn_roomonly00000000000000001";

function fixture() {
  const base = demoSheet();
  const own = forkScenario(base, { id: OWN, name: "Recovery", createdAt: "2026-10-21T00:00:00Z" });
  const sheet = { ...base, scenarios: [own] };
  const kims: Scenario = { ...own, name: "Kim's Recovery" };
  const other: Scenario = { ...own, id: ROOM_ONLY as Scenario["id"], name: "Kim's resequence" };
  const room = (scenario: Scenario, mine = false): RoomScenario => ({ scenario, sharedBy: "kim@example.com", sharedByName: "Kim", sharedAt: 1, mine });
  return { sheet, own, kims, other, shared: [room(kims), room(other), room({ ...other, name: "a second copy of it" })] };
}

test("⛔⛔ every scenario id ONCE — the file's own kept, a colleague's same-id copy left out of the list", () => {
  const f = fixture();
  const s = { sheet: f.sheet, scenarioEdit: null, sharedScenarios: f.shared };
  const every = scenariosSheet(s).scenarios;
  assert.deepEqual(every.map((x) => x.id), [OWN, ROOM_ONLY], "an id listed twice");
  assert.equal(every[0], f.own, "the file's own was not the one kept");
  assert.equal(every[1], f.other, "the room's first copy of a room-only id was not the one kept");
  // ⚠ Share as a copy stands: it reads the room's list, which still holds the colleague's.
  assert.equal(sameIdSharedByColleague(s, OWN)?.scenario, f.kims, "Share as a copy is no longer offered");
});

/** Render with the stores as they ARE — `identityWhole.test.ts`'s way: a static render reads the initial state. */
function render(): string {
  const stores = [useSheetStore, useScenarioCompareStore] as unknown as { getState: () => object; getInitialState: () => object }[];
  const saved = stores.map((s) => ({ ...s.getInitialState() }));
  stores.forEach((s) => Object.assign(s.getInitialState(), s.getState()));
  try {
    return renderToStaticMarkup(createElement(ScenarioCompareView));
  } finally {
    stores.forEach((s, i) => {
      const init = s.getInitialState() as Record<string, unknown>;
      for (const k of Object.keys(init)) delete init[k];
      Object.assign(init, saved[i]);
    });
  }
}

test("⛔ Compare names this person's own scenario as theirs — not 'shared by' a colleague who shares the same id", () => {
  const f = fixture();
  useSheetStore.getState().setSheet(f.sheet);
  useSheetStore.setState({ sharedScenarios: f.shared });
  useScenarioCompareStore.getState().show(["current", OWN, ROOM_ONLY]);
  try {
    const html = render();
    const labels = [...html.matchAll(/<span class="uisel-label">([^<]*)<\/span>/g)].map((m) => m[1]);
    assert.ok(labels.length >= 3, `the control: Compare rendered its version pickers: ${JSON.stringify(labels)}`);
    assert.ok(labels.includes("Recovery"), `the file's own was mislabelled: ${JSON.stringify(labels)}`);
    assert.ok(!labels.some((n) => n?.includes("Kim&#x27;s Recovery")), `the colleague's same-id copy leaked: ${JSON.stringify(labels)}`);
    assert.ok(labels.includes("Kim&#x27;s resequence (shared by Kim)"), `the room's own lost its label: ${JSON.stringify(labels)}`);
  } finally {
    useScenarioCompareStore.getState().close();
    useSheetStore.setState({ sharedScenarios: [] });
  }
});
