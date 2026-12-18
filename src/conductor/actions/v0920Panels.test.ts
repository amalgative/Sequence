import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { useSheetStore } from "../../store/sheetStore";
import { useNotificationsStore } from "../../state/notificationsStore";
import { demoSheet } from "../../model/factory";
import { conductor } from "../actions";
import { notificationsToCsv, type Notification } from "../../model/notification";
import { compressionReportToCsv, type CompressionReport } from "../../engine/compression";
import { scheduleSheet } from "../../engine/bridge";
import type { Id } from "../../model/ids";

describe("v0.9.20 panels & actions", () => {
  it("schedule.scenario.duplicate copies an existing scenario and exports comparison CSV/XLSX", async () => {
    const prev = useSheetStore.getState().sheet;
    try {
      const base = demoSheet();
      useSheetStore.getState().setSheet(base);

      const created = await conductor.dispatch("schedule.scenario.new", {
        name: "Baseline Recovery",
        at: "2026-04-01T10:00:00.000Z",
      });
      assert.equal(created.ok, true);
      const src = created.result as { id: string; name: string };
      assert.equal(src.name, "Baseline Recovery");

      const dup = await conductor.dispatch("schedule.scenario.duplicate", {
        scenarioId: src.id,
        name: "Baseline Recovery Alt",
        at: "2026-04-02T10:00:00.000Z",
      });
      assert.equal(dup.ok, true);
      const dupRes = dup.result as { id: string; name: string; sourceId: string; rows: number };
      assert.notEqual(dupRes.id, src.id);
      assert.equal(dupRes.name, "Baseline Recovery Alt");
      assert.equal(dupRes.sourceId, src.id);
      assert.equal(dupRes.rows, base.rows.length);
      assert.equal(useSheetStore.getState().sheet.scenarios.length, 2);

      const missing = await conductor.dispatch("schedule.scenario.duplicate", {
        scenarioId: "scn_missing",
      });
      const missingErr = missing.ok ? (missing.result as { error?: string }).error : missing.error;
      assert.equal(missingErr?.includes("No scenario"), true);

      const csvRes = await conductor.dispatch("schedule.scenario.exportComparison", {
        versions: ["current", src.id],
        format: "csv",
      });
      assert.equal(csvRes.ok, true);
      assert.equal(typeof (csvRes.result as { text?: string }).text, "string");

      const xlsxRes = await conductor.dispatch("schedule.scenario.exportComparison", {
        versions: ["current", src.id],
        format: "xlsx",
      });
      assert.equal(xlsxRes.ok, true);
      assert.equal(typeof (xlsxRes.result as { base64?: string }).base64, "string");
    } finally {
      useSheetStore.getState().setSheet(prev);
    }
  });

  it("notificationsToCsv and notifications.exportCsv filter and serialize cleanly", async () => {
    const prevSheet = useSheetStore.getState().sheet;
    const prevNotifs = useNotificationsStore.getState().notifications;
    try {
      const base = demoSheet();
      const rowId = String(base.rows[0]!.id);
      useSheetStore.getState().setSheet(base);

      const sample: Notification[] = [
        {
          id: "ntf_1" as Id<"notification">,
          at: Date.UTC(2026, 3, 1, 9, 0, 0),
          kind: "mention",
          recipient: "pm",
          actor: "eng",
          rowId,
          commentId: "cmt_1" as Id<"comment">,
          cause: "eng mentioned you on structural pour, with commas",
          read: false,
          heldFor: null,
        },
        {
          id: "ntf_2" as Id<"notification">,
          at: Date.UTC(2026, 3, 2, 12, 0, 0),
          kind: "alert",
          recipient: "pm",
          actor: "",
          rowId,
          commentId: "cmt_2" as Id<"comment">,
          cause: "Task went critical",
          read: true,
          heldFor: "quietHours",
        },
      ];
      const csvDirect = notificationsToCsv(sample, () => "Foundation Pour");
      assert.ok(csvDirect.includes("At,Kind,Read,Actor,Row,Cause,HeldFor"));
      assert.ok(csvDirect.includes('"eng mentioned you on structural pour, with commas"'));
      assert.ok(csvDirect.includes("quietHours"));

      useNotificationsStore.setState({ notifications: sample });
      const resAll = await conductor.dispatch("notifications.exportCsv", {});
      assert.equal(resAll.ok, true);
      assert.equal((resAll.result as { count: number }).count, 2);

      const resUnread = await conductor.dispatch("notifications.exportCsv", { unreadOnly: true, kind: "mention" });
      assert.equal(resUnread.ok, true);
      const unreadData = resUnread.result as { count: number; csv: string };
      assert.equal(unreadData.count, 1);
      assert.ok(unreadData.csv.includes("eng"));
      assert.ok(!unreadData.csv.includes("Task went critical"));
    } finally {
      useNotificationsStore.setState({ notifications: prevNotifs });
      useSheetStore.getState().setSheet(prevSheet);
    }
  });

  it("view.rename, view.exportJson, and view.importJson support renaming and JSON round-trip", async () => {
    const prev = useSheetStore.getState().sheet;
    try {
      const base = demoSheet();
      useSheetStore.getState().setSheet(base);

      const vid = useSheetStore.getState().saveView("Critical Watch", { description: "Focus on critical path" });
      const renamed = await conductor.dispatch("view.rename", { viewId: vid, name: "Exec Critical Watch" });
      assert.equal(renamed.ok, true);
      assert.equal(useSheetStore.getState().sheet.views.find((v) => v.id === vid)?.name, "Exec Critical Watch");

      const exported = await conductor.dispatch("view.exportJson", {});
      assert.equal(exported.ok, true);
      const expRes = exported.result as { count: number; json: string };
      assert.ok(expRes.count >= 1);
      assert.ok(expRes.json.includes("Exec Critical Watch"));

      const beforeCount = useSheetStore.getState().sheet.views.length;
      const imported = await conductor.dispatch("view.importJson", {
        json: JSON.stringify({
          version: 1,
          views: [JSON.parse(expRes.json).views[0], { bad: true }],
        }),
      });
      assert.equal(imported.ok, true);
      const impRes = imported.result as { imported: number; skipped: number };
      assert.equal(impRes.imported, 1);
      assert.equal(impRes.skipped, 1);
      assert.equal(useSheetStore.getState().sheet.views.length, beforeCount + 1);
    } finally {
      useSheetStore.getState().setSheet(prev);
    }
  });

  it("compressionReportToCsv and schedule.exportCompressionCsv export critical candidates", async () => {
    const prev = useSheetStore.getState().sheet;
    try {
      const base = demoSheet();
      useSheetStore.getState().setSheet(base);
      const derived = scheduleSheet(base);
      useSheetStore.setState((st) => ({ ...st, derived }));

      const sampleReport: CompressionReport = {
        candidates: [
          {
            rowId: "row_1",
            name: 'Steel "Erection"',
            durationDays: 10,
            totalFloat: 0,
            resources: ["Crew A"],
            cost: 5000,
            dailyCost: 500,
            costToCrash: null,
          },
        ],
        costToCrashNote: "note",
      };
      const csvDirect = compressionReportToCsv(sampleReport);
      assert.ok(csvDirect.includes("RowId,Task,DurationDays,Resources,Cost,DailyCost"));
      assert.ok(csvDirect.includes('"Steel ""Erection"""'));

      const res = await conductor.dispatch("schedule.exportCompressionCsv", {});
      assert.equal(res.ok, true);
      const data = res.result as { count: number; csv: string };
      assert.ok(data.count >= 1);
      assert.ok(data.csv.includes("RowId,Task,DurationDays,Resources,Cost,DailyCost"));
    } finally {
      useSheetStore.getState().setSheet(prev);
    }
  });

  it("RTL CSS preserves LTR coordinate space for spatial canvases", () => {
    const css = readFileSync("src/theme/tokens.css", "utf8");
    for (const sel of [
      '[dir="rtl"] .setting',
      '[dir="rtl"] .rail-drawer-head',
      '[dir="rtl"] [data-surface="timeline"]',
      '[dir="rtl"] [data-surface="network-canvas"] svg',
      '[dir="rtl"] [data-moodboard-canvas]',
      '[dir="rtl"] [data-map-page]',
      '[dir="rtl"] [data-testid="output-page"]',
      '[dir="rtl"] input[data-formula-input]',
    ]) {
      assert.ok(css.includes(sel), `Expected RTL CSS selector ${sel}`);
    }
  });
});
