/**
 * `returnToLive` — the way back from a scenario that the banner, the status bar and the panel share.
 * It says what became of the edits only when there were some, and says a refusal as one. Pinned by
 * the 0.6.5 mutation sweep (the banner itself is a component this suite does not mount).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { returnToLive } from "./ScenarioEditBanner";
import { useSheetStore } from "../store/sheetStore";
import { useNoticeStore } from "../state/noticeStore";
import { appendRow, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import type { Row, Sheet } from "../model";

const SCN = "scn_returntolive00000000001";

function open(): { dig: string; dur: string } {
  const base = createScheduleSheet("Programme");
  const name = base.columns[0]!.id as string;
  const dur = base.columns.find((c) => c.system === "duration")!.id as string;
  const rows: Row[] = [];
  const r = appendRow(rows, { [name]: "Dig", [dur]: "5d" });
  rows.push(r);
  const sheet: Sheet = { ...base, rows, schedule: { ...base.schedule, projectStart: "2026-11-02" } };
  useSheetStore.getState().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-19T00:00:00Z" })] });
  useNoticeStore.setState({ notice: null });
  return { dig: r.id as string, dur };
}

test("returning with EDITS says where they went, as information", async () => {
  const { dig, dur } = open();
  useSheetStore.getState().editScenario(SCN);
  useSheetStore.getState().setCell(dig as never, dur as never, "9d");
  await returnToLive();
  const n = useNoticeStore.getState().notice;
  assert.equal(useSheetStore.getState().scenarioEdit, null, "control: back on the live schedule");
  assert.match(n?.text ?? "", /^Back on the live schedule\. "Recovery" keeps your edits/);
  assert.equal(n?.tone, "info");
});

test("returning with NO edits says nothing — there is nothing to tell", async () => {
  open();
  useSheetStore.getState().editScenario(SCN);
  await returnToLive();
  assert.equal(useSheetStore.getState().scenarioEdit, null, "control: back on the live schedule");
  assert.equal(useNoticeStore.getState().notice, null);
});

test("returning with nothing open is said as a refusal", async () => {
  open();
  await returnToLive();
  const n = useNoticeStore.getState().notice;
  assert.ok(n, "a refusal was swallowed");
  assert.equal(n.tone, "refusal");
});
