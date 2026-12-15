import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "../conductor/actions";
import { projectResourceLoad } from "./resourceLoad";
import { scheduleProject } from "./bridge";
import { AssignmentSchema } from "../model/assignment";
import { ResourceSchema } from "../model/resource";
import { newId, type Sheet } from "../model";
import { createRow, createScheduleSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useResourceLoadStore } from "../state/resourceLoadStore";

const store = () => useSheetStore.getState();

function makeResource(name: string) {
  return ResourceSchema.parse({
    id: newId("resource"),
    kind: "person",
    name,
  });
}

beforeEach(() => {
  useResourcePoolStore.setState({ pool: [] });
  useResourceLoadStore.setState({ shown: false, resourceId: null, unit: "week", mode: "stacked", scope: "activeSheet" });
});

test("projectResourceLoad aggregates shared resource demand across sibling sheets and flags combined over-allocation", async () => {
  const alice = makeResource("Alice");
  useResourcePoolStore.setState({ pool: [alice] });

  const s1: Sheet = createScheduleSheet("Structure");
  const s2: Sheet = createScheduleSheet("Fitout");
  s1.resourcingEnabled = true;
  s2.resourcingEnabled = true;

  const dur1 = s1.columns.find((c) => c.system === "duration")!;
  const dur2 = s2.columns.find((c) => c.system === "duration")!;
  const r1 = createRow({ [s1.columns[0]!.id]: "Frame walls", [dur1.id]: "3d" }, null, "n");
  const r2 = createRow({ [s2.columns[0]!.id]: "Install drylining", [dur2.id]: "3d" }, null, "n");

  s1.rows = [r1];
  s2.rows = [r2];
  s1.schedule = { ...s1.schedule, projectStart: "2026-03-02", dataDate: "2026-03-02" };
  s2.schedule = { ...s2.schedule, projectStart: "2026-03-02", dataDate: "2026-03-02" };
  s1.assignments = {
    [r1.id]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: alice.id, units: 60 })],
  };
  s2.assignments = {
    [r2.id]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: alice.id, units: 60 })],
  };

  store().openProject([s1, s2], s1.id);

  // Active-sheet-only load is 60% (no over-allocation).
  const single = await conductor.dispatch("resource.load", { scope: "activeSheet", unit: "day" });
  assert.ok(single.ok);
  const singleRes = single.result as { resources: { peak: number; overAllocatedDays: number }[] };
  assert.equal(singleRes.resources[0]!.peak, 60);
  assert.equal(singleRes.resources[0]!.overAllocatedDays, 0);

  // Pure engine + project-wide conductor call combine 60% + 60% = 120% (over-allocated across all 3 working days).
  const resultsMap = new Map<string, ReturnType<typeof scheduleProject>>([
    [s1.id, scheduleProject([s1, s2], s1.id)],
    [s2.id, scheduleProject([s1, s2], s2.id)],
  ]);
  const pureCombined = projectResourceLoad([s1, s2], resultsMap, [alice], { unit: "day" });
  assert.equal(pureCombined.sheetCount, 2);
  assert.equal(pureCombined.series[0]!.peak, 120);
  assert.equal(pureCombined.series[0]!.overDays, 3);
  assert.equal(pureCombined.rowMeta.get(r2.id)!.sheetName, "Fitout");

  const combined = await conductor.dispatch("resource.load", { scope: "allProjectSheets", unit: "day" });
  assert.ok(combined.ok);
  const res = combined.result as {
    scope: string;
    resources: { peak: number; overAllocatedDays: number; buckets: { rows: { rowId: string; sheetName?: string }[] }[] }[];
  };
  assert.equal(res.scope, "All project sheets.");
  assert.equal(res.resources[0]!.peak, 120);
  assert.equal(res.resources[0]!.overAllocatedDays, 3);
  assert.ok(
    res.resources[0]!.buckets[0]!.rows.some((r) => r.sheetName === "Fitout"),
    "combined bucket rows should include sibling sheet identity",
  );
});
