import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AI_PROMPT_TEMPLATES,
  formatAssistantTranscriptJson,
  formatAssistantTranscriptMarkdown,
} from "../../engine/aiAssistantLoop";
import { permissionsMatrixToCsv, type Assignment, type DynamicView } from "../../model/permissions";
import { usePermissionsStore } from "../../state/permissionsStore";
import { useSheetStore } from "../../store/sheetStore";
import { demoSheet } from "../../model/factory";
import { conductor } from "../actions";
import type { Id } from "../../model/ids";

describe("v0.9.21 panels & actions", () => {
  it("AI_PROMPT_TEMPLATES and transcript formatters include markdown & JSON export", () => {
    assert.ok(AI_PROMPT_TEMPLATES.includes("Check float erosion & baseline slip"));
    assert.ok(AI_PROMPT_TEMPLATES.includes("Prepare 3-week look-ahead standup"));
    assert.ok(AI_PROMPT_TEMPLATES.includes("Audit cost & earned value variances"));

    const items = [
      { id: "m1", role: "user", text: "Check float erosion" },
      {
        id: "m2",
        role: "assistant",
        text: "2 tasks lost >3d float.",
        results: [{ name: "schedule.baselineAudit", summary: "2 slipped" }],
      },
    ];
    const md = formatAssistantTranscriptMarkdown(items, "Tower A");
    assert.ok(md.includes("# AI Assistant Transcript — Tower A"));
    assert.ok(md.includes("## You"));
    assert.ok(md.includes("## Assistant"));
    assert.ok(md.includes("2 tasks lost >3d float."));
    assert.ok(md.includes("`schedule.baselineAudit`"));

    const parsed = JSON.parse(
      formatAssistantTranscriptJson(items, { sheetName: "Tower A", provider: "openai", model: "gpt-test" }),
    ) as {
      version: number;
      sheetName: string;
      provider: string;
      model: string;
      items: { role: string; text: string }[];
    };
    assert.equal(parsed.version, 1);
    assert.equal(parsed.sheetName, "Tower A");
    assert.equal(parsed.provider, "openai");
    assert.equal(parsed.model, "gpt-test");
    assert.equal(parsed.items.length, 2);
  });

  it("pack, dashboard, and report JSON export/import round-trip safely and skip invalid items", async () => {
    const prev = useSheetStore.getState().sheet;
    try {
      useSheetStore.getState().setSheet(demoSheet());

      const packSaved = await conductor.dispatch("pack.save", {
        name: "Executive Monthly Pack",
        cover: false,
        contents: false,
        parts: [{ kind: "narrative", title: "Summary", text: "Monthly schedule update." }],
      });
      assert.equal(packSaved.ok, true);
      assert.equal((packSaved.result as { error?: string }).error, undefined);

      const packExp = await conductor.dispatch("pack.exportJson", {});
      assert.equal(packExp.ok, true);
      const packJson = (packExp.result as { json: string; count: number }).json;
      assert.equal((packExp.result as { count: number }).count >= 1, true);
      const packBundle = JSON.parse(packJson) as { packs: Record<string, unknown>[] };

      const packImp = await conductor.dispatch("pack.importJson", {
        json: JSON.stringify({ packs: [...packBundle.packs, { invalid: true }] }),
      });
      assert.equal(packImp.ok, true);
      const packImpRes = packImp.result as { imported: number; skipped: number };
      assert.equal(packImpRes.imported, packBundle.packs.length);
      assert.equal(packImpRes.skipped, 1);

      const dashSaved = await conductor.dispatch("dashboard.save", {
        name: "Site Control Board",
        widgets: [{ kind: "gantt" }],
      });
      assert.equal(dashSaved.ok, true);

      const dashExp = await conductor.dispatch("dashboard.exportJson", {});
      assert.equal(dashExp.ok, true);
      const dashBundle = JSON.parse((dashExp.result as { json: string }).json) as { dashboards: Record<string, unknown>[] };
      const dashImp = await conductor.dispatch("dashboard.importJson", {
        json: JSON.stringify({ dashboards: [...dashBundle.dashboards, { bad: 1 }] }),
      });
      assert.equal(dashImp.ok, true);
      assert.equal((dashImp.result as { imported: number }).imported, dashBundle.dashboards.length);
      assert.equal((dashImp.result as { skipped: number }).skipped, 1);

      const repSaved = await conductor.dispatch("report.save", {
        name: "Critical Path Audit",
      });
      assert.equal(repSaved.ok, true);

      const repExp = await conductor.dispatch("report.exportJson", {});
      assert.equal(repExp.ok, true);
      const repBundle = JSON.parse((repExp.result as { json: string }).json) as { reports: Record<string, unknown>[] };
      const repImp = await conductor.dispatch("report.importJson", {
        json: JSON.stringify({ reports: [...repBundle.reports, { bad: 1 }] }),
      });
      assert.equal(repImp.ok, true);
      assert.equal((repImp.result as { imported: number }).imported, repBundle.reports.length);
      assert.equal((repImp.result as { skipped: number }).skipped, 1);
    } finally {
      useSheetStore.getState().setSheet(prev);
    }
  });

  it("permissionsMatrixToCsv and permission.exportMatrixCsv serialize assignments & dynamic views", async () => {
    const prevAssignments = [...usePermissionsStore.getState().assignments];
    const prevViews = [...usePermissionsStore.getState().dynamicViews];
    try {
      const sampleAssign: Assignment[] = [
        {
          id: "perm_test1" as Id<"permission">,
          principal: { kind: "user", id: "sub@example.com" },
          role: "editor",
          scope: "sheet",
          objectId: "sht_1",
        },
      ];
      const sampleViews: DynamicView[] = [
        {
          id: "dvw_test1" as Id<"dynamicView">,
          name: "Concrete Sub View",
          rows: { combinator: "and", conditions: [] },
          columnIds: ["col_1", "col_2"],
          editableColumnIds: ["col_2"],
          principals: [{ kind: "user", id: "sub@example.com" }],
        },
      ];
      const directCsv = permissionsMatrixToCsv(sampleAssign, sampleViews);
      assert.ok(directCsv.includes("Kind,PrincipalKind,Principal,Role,Scope,ViewName,ColumnsExposed,EditableColumns"));
      assert.ok(directCsv.includes("assignment,user,sub@example.com,editor,sheet"));
      assert.ok(directCsv.includes("dynamicView,user,sub@example.com,view,view,Concrete Sub View,2,1"));

      usePermissionsStore.setState({ assignments: sampleAssign, dynamicViews: sampleViews });
      const res = await conductor.dispatch("permission.exportMatrixCsv", {});
      assert.equal(res.ok, true);
      const out = res.result as { filename: string; csv: string; assignments: number; views: number };
      assert.equal(out.assignments, 1);
      assert.equal(out.views, 1);
      assert.ok(out.filename.endsWith("-permissions.csv"));
      assert.ok(out.csv.includes("sub@example.com"));
    } finally {
      usePermissionsStore.setState({ assignments: prevAssignments, dynamicViews: prevViews });
    }
  });
});
