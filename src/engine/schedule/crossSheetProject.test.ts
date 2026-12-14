import { test } from "node:test";
import assert from "node:assert/strict";
import initSqlJs from "sql.js";
import { appendRow, createScheduleSheet } from "../../model/factory";
import {
  decodeLink,
  encodeLink,
  formatPredecessorCell,
  parsePredecessorCell,
  type SheetRef,
} from "../../model/predecessorCell";
import { scheduleProject } from "../bridge";
import type { Sheet, CellValue, Row } from "../../model";
import { useSheetStore } from "../../store/sheetStore";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SETTINGS } from "../settings/schema";
import { conductor } from "../../conductor/actions";
import { deserializeProject, serialize } from "../../io/amsq";
import { readAmsqSqlite, writeAmsqSqlite } from "../../io/amsqSqlite";

const SQL = await initSqlJs();

function colId(sheet: Sheet, system: string): string {
  const c = sheet.columns.find((col) => col.system === system);
  assert.ok(c, `missing system column ${system}`);
  return c.id;
}

function makeSimpleSheet(name: string, taskNames: string[], durations: number[]): Sheet {
  const base = createScheduleSheet(name);
  const nameCol = base.columns[0].id;
  const durCol = colId(base, "duration");
  const rows: Row[] = [];
  for (let i = 0; i < taskNames.length; i++) {
    rows.push(
      appendRow(rows, {
        [nameCol]: taskNames[i],
        [durCol]: `${durations[i] ?? 5}d`,
      } as Record<string, CellValue>),
    );
  }
  return {
    ...base,
    name,
    rows,
  };
}

function resetStores() {
  const fresh = makeSimpleSheet("Sheet A", ["Design", "Build"], [3, 4]);
  useSheetStore.getState().openProject([fresh], fresh.id, {});
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSettingsStore.getState().applyWorkspace({});
  useSettingsStore.getState().applyProject({});
}

test("encodeLink & decodeLink preserve fromSheetId for cross-sheet predecessors", () => {
  const cross = { from: "r2", fromSheetId: "sheet_1", type: "FS" as const, lagDays: 2 };
  const encoded = encodeLink(cross);
  assert.equal(encoded, "sheet_1/r2:FS:2");
  assert.deepEqual(decodeLink(encoded), cross);

  const local = { from: "r1", type: "SS" as const, lagDays: -1 };
  assert.equal(encodeLink(local), "r1:SS:-1");
  assert.deepEqual(decodeLink("r1:SS:-1"), local);
});

test("parsePredecessorCell & formatPredecessorCell handle Sheetname:row, quoted names, self-sheet normalization, and missing targets", () => {
  const r1 = "a1";
  const r2 = "a2";
  const otherSheets: SheetRef[] = [
    { id: "sheet_b", name: "Procurement", rowIds: ["b1", "b2", "b3"] },
    { id: "sheet_c", name: "Site Works", rowIds: ["c1", "c2"] },
  ];

  // Unquoted sibling sheet reference with type and lag
  const p1 = parsePredecessorCell("Procurement:2SS+1d", [r1, r2], r1, otherSheets, "Main");
  assert.deepEqual(p1.errors, []);
  assert.deepEqual(p1.links, [{ from: "b2", fromSheetId: "sheet_b", type: "SS", lagDays: 1 }]);
  assert.equal(formatPredecessorCell(p1.links, [r1, r2], otherSheets), "Procurement:2SS+1d");

  // Quoted sheet name containing spaces (also parses back unquoted formatted form)
  const p2 = parsePredecessorCell("'Site Works':1FF-2d", [r1, r2], r2, otherSheets, "Main");
  assert.deepEqual(p2.errors, []);
  assert.deepEqual(p2.links, [{ from: "c1", fromSheetId: "sheet_c", type: "FF", lagDays: -2 }]);
  const formatted2 = formatPredecessorCell(p2.links, [r1, r2], otherSheets);
  assert.equal(formatted2, "Site Works:1FF-2d");
  assert.deepEqual(parsePredecessorCell(formatted2, [r1, r2], r2, otherSheets, "Main").links, p2.links);

  // Self-sheet reference normalizes to a local link without fromSheetId
  const pSelf = parsePredecessorCell("Main:1", [r1, r2], r2, otherSheets, "Main");
  assert.deepEqual(pSelf.errors, []);
  assert.deepEqual(pSelf.links, [{ from: r1, type: "FS", lagDays: 0 }]);
  assert.equal(formatPredecessorCell(pSelf.links, [r1, r2], otherSheets), "1");

  // Unknown sheet or out-of-range row returns a clear error
  const badSheet = parsePredecessorCell("MissingSheet:1", [r1, r2], r1, otherSheets, "Main");
  assert.equal(badSheet.errors.length > 0, true);
  const badRow = parsePredecessorCell("Procurement:99", [r1, r2], r1, otherSheets, "Main");
  assert.equal(badRow.errors.length > 0, true);
});

test("scheduleProject drives active sheet dates across sibling sheets and reports cross-sheet open-ends & cycles", () => {
  const sheetA = makeSimpleSheet("Design", ["Concept", "Detail"], [5, 5]);
  const sheetB = makeSimpleSheet("Construction", ["Foundation", "Framing"], [4, 3]);

  const rA1 = sheetA.rows[0].id;
  const rA2 = sheetA.rows[1].id;
  const rB1 = sheetB.rows[0].id;
  const rB2 = sheetB.rows[1].id;

  // Link Design#2 -> Design#1 (local FS)
  const predA = colId(sheetA, "predecessors");
  sheetA.rows[1].cells[predA] = [encodeLink({ from: rA1, type: "FS", lagDays: 0 })];

  // Link Construction#1 -> Design:2 (cross-sheet FS) and Construction#2 -> Construction#1
  const predB = colId(sheetB, "predecessors");
  sheetB.rows[0].cells[predB] = [
    encodeLink({ from: rA2, fromSheetId: sheetA.id, type: "FS", lagDays: 0 }),
  ];
  sheetB.rows[1].cells[predB] = [encodeLink({ from: rB1, type: "FS", lagDays: 0 })];

  const resB = scheduleProject([sheetA, sheetB], sheetB.id);
  assert.ok(resB, "cross-sheet schedule should return a result");
  assert.deepEqual(resB.cycles, []);
  assert.equal(resB.tasks.size, 2, "only active sheet tasks are returned");
  const foundation = resB.tasks.get(rB1);
  assert.ok(foundation);
  const resA = scheduleProject([sheetA, sheetB], sheetA.id);
  assert.ok(resA);
  const detail = resA.tasks.get(rA2);
  assert.ok(detail);
  // Foundation starts strictly after Detail finishes across the sheet boundary
  assert.ok(foundation.startDay > detail.finishDay);
  // Design#2 has a cross-sheet successor on Construction#1, so openEnds must NOT flag it
  assert.equal(resA.openEnds.noSuccessor.includes(rA2), false);
  assert.equal(resA.openEnds.noPredecessor.includes(rA1), true);

  // Introduce a cross-sheet cycle: Design#1 depends on Construction#2
  sheetA.rows[0].cells[predA] = [
    encodeLink({ from: rB2, fromSheetId: sheetB.id, type: "FS", lagDays: 0 }),
  ];
  const cycleRes = scheduleProject([sheetA, sheetB], sheetB.id);
  assert.ok(cycleRes);
  assert.equal(cycleRes.cycles.length > 0, true, "cross-sheet cycle must be detected");
});

test("project.* conductor actions manage sheets & project settings, and workspace policy overrides project overrides in schedule.checkQuality", async () => {
  resetStores();

  const added = await conductor.dispatch("project.addSheet", { name: "Procurement" });
  assert.equal(added.ok, true);
  const addedId = (added.ok === true ? added.result : null) as { id: string };

  const list1 = await conductor.dispatch("project.listSheets", {});
  assert.equal(list1.ok, true);
  if (list1.ok) {
    const out = list1.result as { count: number; sheets: { id: string; name: string; active: boolean }[] };
    assert.equal(out.count, 2);
    assert.equal(out.sheets.some((s) => s.name === "Procurement" && s.active), true);
  }

  const renamed = await conductor.dispatch("project.renameSheet", {
    sheetId: addedId.id,
    name: "Long Lead",
  });
  assert.equal(renamed.ok, true);

  // Switch back to Sheet A (which has scheduled rows) to check quality thresholds end to end
  const swToA = await conductor.dispatch("project.switchSheet", { name: "Sheet A" });
  assert.equal(swToA.ok, true);

  // Set project-level quality.highDays = 22
  const setProj = await conductor.dispatch("project.setSetting", {
    path: "quality.highDays",
    value: 22,
  });
  assert.equal(setProj.ok, true);

  const qProj = await conductor.dispatch("schedule.checkQuality", {});
  assert.equal(qProj.ok, true);
  if (qProj.ok) {
    const res = qProj.result as { checks?: { name: string }[]; error?: string };
    assert.equal(res.error, undefined);
    const checks = res.checks!;
    const hf = checks.find((c) => c.name.startsWith("High float"));
    assert.ok(hf && hf.name.includes("22"), `expected project override 22d, got ${hf?.name}`);
  }

  // Workspace policy locks quality.highDays = 10 and must beat the project setting (22)
  const lockWs = await conductor.dispatch("settings.setWorkspace", {
    path: "quality.highDays",
    value: 10,
    locked: true,
  });
  assert.equal(lockWs.ok, true);

  const scopeRes = await conductor.dispatch("settings.scope", { path: "quality.highDays" });
  assert.equal(scopeRes.ok, true);
  if (scopeRes.ok) {
    const res = scopeRes.result as { scope: string; lockedBy?: string; ignored: boolean; applies: unknown };
    assert.equal(res.scope, "workspace");
    assert.equal(res.lockedBy, "workspace");
    assert.equal(res.ignored, true);
    assert.equal(res.applies, 10);
  }

  const qPolicy = await conductor.dispatch("schedule.checkQuality", {});
  assert.equal(qPolicy.ok, true);
  if (qPolicy.ok) {
    const checks = (qPolicy.result as { checks: { name: string }[] }).checks;
    const hf = checks.find((c) => c.name.startsWith("High float"));
    assert.ok(hf && hf.name.includes("10"), `expected policy lock 10d to win, got ${hf?.name}`);
  }

  // Clear project setting, delete Long Lead sheet
  const cleared = await conductor.dispatch("project.clearSetting", { path: "quality.highDays" });
  assert.equal(cleared.ok, true);
  const del = await conductor.dispatch("project.deleteSheet", { sheetId: addedId.id });
  assert.equal(del.ok, true);
  const list2 = await conductor.dispatch("project.listSheets", {});
  if (list2.ok) {
    assert.equal((list2.result as { count: number }).count, 1);
  }
});

test("multi-sheet projects & projectSettings round-trip through JSON and SQLite .amsq", () => {
  const s1 = makeSimpleSheet("Phase 1", ["Start", "Finish"], [2, 3]);
  const s2 = makeSimpleSheet("Phase 2", ["Handover"], [5]);
  const pred2 = colId(s2, "predecessors");
  const encodedCross = encodeLink({ from: s1.rows[1].id, fromSheetId: s1.id, type: "FS", lagDays: 1 });
  s2.rows[0].cells[pred2] = [encodedCross];
  const projSettings = {
    "quality.highDays": { value: 18 },
  };

  const json = serialize(s1, "Tester", [], [], { sheets: [s1, s2], projectSettings: projSettings });
  const parsedJson = deserializeProject(json);
  assert.equal(parsedJson.sheets.length, 2);
  assert.equal(parsedJson.sheets[1].name, "Phase 2");
  assert.deepEqual(parsedJson.sheets[1].rows[0].cells[pred2], [encodedCross]);
  assert.deepEqual(parsedJson.projectSettings["quality.highDays"], projSettings["quality.highDays"]);

  const sqliteBytes = writeAmsqSqlite(SQL, json);
  const backJson = readAmsqSqlite(SQL, sqliteBytes);
  const parsedSqlite = deserializeProject(backJson);
  assert.equal(parsedSqlite.sheets.length, 2);
  assert.equal(parsedSqlite.sheets[0].name, "Phase 1");
  assert.deepEqual(parsedSqlite.sheets[1].rows[0].cells[pred2], [encodedCross]);
  assert.deepEqual(parsedSqlite.projectSettings["quality.highDays"], projSettings["quality.highDays"]);
});
