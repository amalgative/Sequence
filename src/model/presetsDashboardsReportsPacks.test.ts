import { test } from "node:test";
import assert from "node:assert/strict";
import { createKanbanSheet, demoSheet } from "./factory";
import { DashboardSchema } from "./dashboard";
import { ReportSchema } from "./report";
import { PackSchema } from "./pack";
import { DASHBOARD_STARTERS } from "../ui/dashboardWidgetHelper";
import { REPORT_PRESETS } from "./reportPresets";
import { PACK_PRESETS } from "./packPresets";
import { newId } from "./ids";

test("all 11 DASHBOARD_STARTERS produce valid DashboardSchema objects for scheduled and Kanban sheets", () => {
  assert.equal(DASHBOARD_STARTERS.length, 11);
  const sheets = [demoSheet(), createKanbanSheet("Kanban")];
  for (const sh of sheets) {
    const names: string[] = [];
    for (const starter of DASHBOARD_STARTERS) {
      const draft = starter.build({ columns: sh.columns, scheduleEnabled: sh.scheduleEnabled }, names);
      names.push(draft.name);
      const parsed = DashboardSchema.parse({
        id: newId("dashboard"),
        name: draft.name,
        columns: draft.columns,
        widgets: draft.widgets.map((w) => ({ ...w, id: newId("widget") })),
      });
      assert.ok(parsed.widgets.length >= 4, `${starter.id}: at least 4 widgets`);
    }
  }
});

test("all 8 REPORT_PRESETS produce valid ReportSchema specs on scheduled and Kanban sheets", () => {
  assert.equal(REPORT_PRESETS.length, 8);
  const sheets = [demoSheet(), createKanbanSheet("Kanban")];
  for (const sh of sheets) {
    const names: string[] = [];
    for (const preset of REPORT_PRESETS) {
      const draft = preset.build({ columns: sh.columns, scheduleEnabled: sh.scheduleEnabled }, names);
      names.push(draft.name);
      const parsed = ReportSchema.parse({
        id: newId("report"),
        ...draft,
      });
      assert.ok(parsed.name.length > 0);
    }
  }
});

test("all 6 PACK_PRESETS produce valid PackSchema specs with and without reports/dashboards", () => {
  assert.equal(PACK_PRESETS.length, 6);
  const hints = [
    { name: "Empty Project", scheduleEnabled: true, reports: [], dashboards: [] },
    {
      name: "Populated Project",
      scheduleEnabled: true,
      reports: [{ id: "rep_1", name: "R1" }],
      dashboards: [{ id: "dash_1", name: "D1" }],
    },
  ];
  for (const hint of hints) {
    const names: string[] = [];
    for (const preset of PACK_PRESETS) {
      const draft = preset.build(hint, names);
      names.push(draft.name);
      const parsed = PackSchema.parse({
        id: newId("pack"),
        ...draft,
        parts: draft.parts.map((p) => ({ ...p, id: newId("packPart") })),
      });
      assert.ok(parsed.parts.length >= 3, `${preset.id}: at least 3 parts`);
    }
  }
});
