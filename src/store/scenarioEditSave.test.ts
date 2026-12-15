/**
 * Saving while a scenario is open for editing (0.6.5) — the file must hold the LIVE schedule as the
 * programme, and the scenario (with every edit made in it) in its list. Never the scenario's rows as
 * the programme's: that would be the what-if silently replacing the plan the moment autosave ran.
 *
 * ⚠ Driven through the real `save()` and the real `platform/file.ts`, with the desktop shell stubbed
 * the way `sequenceUpdaterHost.test.ts` stubs it: `window.__TAURI_INTERNALS__.invoke` records the
 * `amsq_write` call, and the document it was handed is read back with the real `deserialize`.
 */

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { appendRow, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { deserialize } from "../io/amsq";
import type { Row, Sheet } from "../model";

const g = globalThis as Record<string, unknown>;
const writes: { path: string; docJson: string }[] = [];
g.window = globalThis;
g.__TAURI_INTERNALS__ = {
  transformCallback: () => 0,
  unregisterCallback: () => {},
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    if (cmd === "amsq_write") writes.push(args as { path: string; docJson: string });
    return null;
  },
};
after(() => {
  delete g.__TAURI_INTERNALS__;
  delete g.window;
});

const store = () => useSheetStore.getState();
const SCN = "scn_recovery000000000000001";

function fixture() {
  const base = createScheduleSheet("Programme");
  const name = base.columns[0]!.id as string;
  const dur = base.columns.find((c) => c.system === "duration")!.id as string;
  const rows: Row[] = [];
  const dig = appendRow(rows, { [name]: "Dig", [dur]: "5d" });
  rows.push(dig);
  const sheet: Sheet = { ...base, rows, schedule: { ...base.schedule, projectStart: "2026-11-02" } };
  store().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-19T00:00:00Z" })] });
  useSheetStore.setState({ path: "/projects/programme.ammg" });
  return { dig: dig.id, dur };
}

const durOf = (s: Sheet, rowId: string, dur: string) => s.rows.find((r) => String(r.id) === rowId)?.cells[dur];

test("⛔ Save while a scenario is open writes the LIVE schedule, with the scenario's edits in its list", async () => {
  const f = fixture();
  store().editScenario(SCN);
  store().setCell(f.dig, f.dur as never, "9d");
  const extra = store().addRow(f.dig, "below");
  writes.length = 0;

  await store().save();

  assert.equal(store().ioError, null, `the save failed: ${store().ioError}`);
  assert.equal(writes.length, 1, "nothing was written");
  const saved = deserialize(writes[0]!.docJson);
  assert.equal(durOf(saved, String(f.dig), f.dur), "5d", "the scenario's edit was saved as the programme's");
  assert.ok(!saved.rows.some((r) => r.id === extra), "a row added in the scenario was saved into the programme");
  const sc = saved.scenarios.find((s) => s.id === SCN)!;
  assert.equal(durOf(sc as unknown as Sheet, String(f.dig), f.dur), "9d", "the scenario's edit was not saved with it");
  assert.ok(sc.rows.some((r) => r.id === extra));
  assert.equal(store().scenarioEdit?.scenarioId, SCN, "saving does not close the scenario");
  assert.equal(store().dirty, false);
});
