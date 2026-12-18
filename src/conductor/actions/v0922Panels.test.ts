import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatWhyExplanationJson,
  formatWhyExplanationMarkdown,
} from "../../engine/schedule/explainExport";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useProfilesStore } from "../../state/profilesStore";
import { useSecretsStore } from "../../state/secretsStore";
import { useCommandPaletteStore } from "../../state/commandPaletteStore";
import { DEFAULT_SETTINGS } from "../../engine/settings/schema";
import {
  categoryOfCommand,
  filterCommandsByCategory,
  type CommandLike,
} from "../../ui/commandRank";
import { timeCaptureTemplateCsv } from "../../model/timeCaptureImport";
import { exportRecordedTimesheetCsv } from "../../engine/interopBridge";
import { findSystemColumn, type Sheet } from "../../model";
import { demoSheet } from "../../model/factory";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../actions";
import "../../render/gantt/nudge";

describe("v0.9.22 panels & actions", () => {
  it("formatWhyExplanationMarkdown and formatWhyExplanationJson format trace outputs", () => {
    const input = {
      sheetName: "Tower A",
      rowId: "row_5",
      rowNumber: 5,
      rowName: "Slab Pour",
      start: "2026-05-04",
      finish: "2026-05-08",
      critical: true,
      totalFloat: 0,
      freeFloat: 0,
      drivenBy: "Row 4 — Formwork (FS)",
      otherPredecessors: [{ rowId: "row_2", label: "Row 2 — Rebar", detail: "2d slack" }],
      constraint: "SNET — starts on or after 2026-05-04",
      calendar: "Standard 5d",
      resourceCalendars: ["Crew A (5d/wk, 8h/d)"],
      pauseLines: ["1 pause (2d)"],
      chainSummary: "2 hops to 2026-05-20 · critical throughout",
      chainHops: [
        { rowId: "row_5", label: "5 Slab Pour", critical: true },
        { rowId: "row_6", label: "6 Strip Forms", critical: true, link: "→FS→" },
      ],
    };

    const md = formatWhyExplanationMarkdown(input);
    assert.ok(md.includes("# Row 5: Slab Pour — Schedule Explanation"));
    assert.ok(md.includes("2026-05-04 → 2026-05-08"));
    assert.ok(md.includes("Row 2 — Rebar (2d slack)"));
    assert.ok(md.includes("## Forward Driving Chain"));

    const parsed = JSON.parse(formatWhyExplanationJson(input)) as {
      version: number;
      critical: boolean;
      chainHops: unknown[];
    };
    assert.equal(parsed.version, 1);
    assert.equal(parsed.critical, true);
    assert.equal(parsed.chainHops.length, 2);
  });

  it("resource.duplicate, resource.exportPoolJson, and resource.importPoolJson manage pool entries", async () => {
    const prevPool = [...useResourcePoolStore.getState().pool];
    try {
      useResourcePoolStore.setState({ pool: [] });
      const created = useResourcePoolStore.getState().add("person", "Crane Operator");
      const dupRes = await conductor.dispatch("resource.duplicate", { resourceId: created.id });
      assert.equal(dupRes.ok, true);
      const dupOut = dupRes.result as { duplicated: string; name: string };
      assert.notEqual(dupOut.duplicated, created.id);
      assert.equal(dupOut.name, "Crane Operator (copy)");
      assert.equal(useResourcePoolStore.getState().pool.length, 2);

      const expRes = await conductor.dispatch("resource.exportPoolJson", {});
      assert.equal(expRes.ok, true);
      const expOut = expRes.result as { json: string; count: number; filename: string };
      assert.equal(expOut.count, 2);
      assert.equal(expOut.filename, "amalgative-resource-pool.json");
      const bundle = JSON.parse(expOut.json) as { resources: Record<string, unknown>[] };

      const impRes = await conductor.dispatch("resource.importPoolJson", {
        json: JSON.stringify({ resources: [...bundle.resources, { badEntry: true }] }),
      });
      assert.equal(impRes.ok, true);
      const impOut = impRes.result as { imported: number; skipped: number };
      assert.equal(impOut.imported, 2);
      assert.equal(impOut.skipped, 1);
      assert.equal(useResourcePoolStore.getState().pool.length, 4);
    } finally {
      useResourcePoolStore.setState({ pool: prevPool });
    }
  });

  it("settings export/import exclude local API secrets and settings.resetSection restores defaults", async () => {
    const prevSettings = useSettingsStore.getState().settings;
    const prevProfiles = [...useProfilesStore.getState().profiles];
    const prevKeys = { ...useSecretsStore.getState().apiKeys };
    try {
      useSecretsStore.getState().setKey("ai.openai", "dummy-local-key-not-exported");
      useProfilesStore.setState({ profiles: [], activeProfileId: null });
      useProfilesStore.getState().saveCurrent("Field Layout");

      const expRes = await conductor.dispatch("settings.exportJson", {});
      assert.equal(expRes.ok, true);
      const expOut = expRes.result as { json: string; profileCount: number; filename: string };
      assert.equal(expOut.profileCount, 1);
      assert.equal(expOut.json.includes("dummy-local-key-not-exported"), false);

      // Modify grid settings, verify resetSection restores them
      const mod = await conductor.dispatch("settings.set", { path: "grid.rowBanding", value: !DEFAULT_SETTINGS.grid.rowBanding });
      assert.equal(mod.ok, true);
      const resetRes = await conductor.dispatch("settings.resetSection", { sectionId: "rows-and-columns" });
      assert.equal(resetRes.ok, true);
      assert.equal(useSettingsStore.getState().settings.grid.rowBanding, DEFAULT_SETTINGS.grid.rowBanding);

      const impRes = await conductor.dispatch("settings.importJson", { json: expOut.json });
      assert.equal(impRes.ok, true);
      assert.equal((impRes.result as { settingsApplied: boolean }).settingsApplied, true);
      assert.equal((impRes.result as { profilesImported: number }).profilesImported, 1);

      const profJson = useProfilesStore.getState().exportProfilesJson();
      const profImp = useProfilesStore.getState().importProfilesJson(profJson);
      assert.equal(profImp.imported, 2);
      assert.equal(profImp.skipped, 0);
    } finally {
      useSettingsStore.getState().setSettings(prevSettings);
      useProfilesStore.setState({ profiles: prevProfiles });
      useSecretsStore.setState({ apiKeys: prevKeys });
    }
  });

  it("commandRank categories and commandPaletteStore recent/pinned work reliably", () => {
    const sampleTools: CommandLike[] = [
      { name: "pack.exportPdf", title: "Export Pack PDF", summary: "Export", description: "Export" },
      { name: "view.board", title: "Open Board", summary: "View", description: "View" },
      { name: "settings.open", title: "Open Settings", summary: "Settings", description: "Settings" },
      { name: "row.nudge", title: "Move a bar", summary: "Move", description: "Move" },
    ];
    assert.equal(categoryOfCommand("pack.exportPdf"), "exports");
    assert.equal(categoryOfCommand("view.board"), "views");
    assert.equal(categoryOfCommand("settings.open"), "panels");
    assert.equal(categoryOfCommand("row.nudge"), "schedule");
    assert.equal(filterCommandsByCategory(sampleTools, "exports").length, 1);
    assert.equal(filterCommandsByCategory(sampleTools, "all").length, 4);

    useCommandPaletteStore.getState().clearRecent();
    useCommandPaletteStore.getState().recordRecent("view.board");
    useCommandPaletteStore.getState().recordRecent("row.nudge");
    assert.deepEqual(useCommandPaletteStore.getState().recent.slice(0, 2), ["row.nudge", "view.board"]);

    const wasPinned = useCommandPaletteStore.getState().pinned.includes("pack.exportPdf");
    useCommandPaletteStore.getState().togglePin("pack.exportPdf");
    assert.equal(useCommandPaletteStore.getState().pinned.includes("pack.exportPdf"), !wasPinned);
    useCommandPaletteStore.getState().togglePin("pack.exportPdf");
    assert.equal(useCommandPaletteStore.getState().pinned.includes("pack.exportPdf"), wasPinned);
  });

  it("timeCaptureTemplateCsv, exportRecordedTimesheetCsv, and interop.exportRecordTimeCsv export valid CSV", async () => {
    const prev = useSheetStore.getState().sheet;
    try {
      const sheet: Sheet = demoSheet();
      useSheetStore.getState().setSheet(sheet);

      const tpl = timeCaptureTemplateCsv(sheet);
      assert.ok(tpl.startsWith("taskName,approvedHours,period,actualCost"));
      assert.ok(tpl.split(/\r?\n/).length >= 2);

      const { csv, rowCount } = exportRecordedTimesheetCsv(sheet);
      assert.equal(rowCount, sheet.rows.length);
      assert.ok(csv.startsWith("RowId,TaskName,UnitsPercentComplete,PhysicalPercentComplete"));

      const actionRes = await conductor.dispatch("interop.exportRecordTimeCsv", {});
      assert.equal(actionRes.ok, true);
      const out = actionRes.result as { filename: string; csv: string; rows: number };
      assert.ok(out.filename.endsWith("-timesheet.csv"));
      assert.equal(out.rows, sheet.rows.length);
    } finally {
      useSheetStore.getState().setSheet(prev);
    }
  });

  it("row.bulkEdit applies cell fills, percent complete, shiftDays, and resources across rows", async () => {
    const prev = useSheetStore.getState().sheet;
    const prevPool = [...useResourcePoolStore.getState().pool];
    try {
      const sheet = demoSheet();
      useSheetStore.getState().setSheet(sheet);
      useSheetStore.getState().setResourcingEnabled(true);
      const crane = useResourcePoolStore.getState().add("equipment", "Tower Crane");

      const leafIds = sheet.rows.slice(1, 3).map((r) => String(r.id));
      assert.equal(leafIds.length, 2);
      const textCol = sheet.columns[0]!;

      const res = await conductor.dispatch("row.bulkEdit", {
        rowIds: leafIds,
        columnId: textCol.id,
        value: "Bulk Concrete Crew",
        shiftDays: 2,
        resourceId: crane.id,
      });
      assert.equal(res.ok, true);
      const out = res.result as { updatedRows: number; fields: string[] };
      assert.equal(out.updatedRows, 2);
      assert.ok(out.fields.includes(textCol.name));
      assert.ok(out.fields.some((f) => f.includes("+2d")));

      const after = useSheetStore.getState().sheet;
      for (const rId of leafIds) {
        const row = after.rows.find((x) => String(x.id) === rId)!;
        assert.equal(row.cells[textCol.id], "Bulk Concrete Crew");
        const assigned = after.assignments[rId as never] ?? [];
        assert.ok(assigned.some((a) => a.resourceId === crane.id));
      }

      const physCol = findSystemColumn(after.columns, "percentCompletePhysical");
      if (physCol) {
        const pctRes = await conductor.dispatch("row.bulkEdit", {
          rowIds: leafIds,
          percentComplete: 60,
        });
        assert.equal(pctRes.ok, true);
        const afterPct = useSheetStore.getState().sheet;
        for (const rId of leafIds) {
          const row = afterPct.rows.find((x) => String(x.id) === rId)!;
          assert.equal(row.cells[physCol.id], 0.6);
        }
      }
    } finally {
      useSheetStore.getState().setSheet(prev);
      useResourcePoolStore.setState({ pool: prevPool });
    }
  });
});
