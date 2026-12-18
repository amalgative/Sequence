import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { findSystemColumn, type Sheet } from "../../model";
import { newId } from "../../model/ids";
import { demoSheet } from "../../model/factory";
import { DEFAULT_CALENDAR } from "../../engine/calendar/calendar";
import { formatSnapshotSummaryMarkdown } from "../../engine/snapshot";
import type { LevellingProposal } from "../../engine/levelling";
import type { TaskComparison } from "../../engine/scenarioCompare";
import {
  buildNetworkLayout,
  buildNetworkSvg,
  NETWORK_SPACING_PRESETS,
} from "../../output/networkDiagram";
import { useRecentFilesStore } from "../../state/recentFilesStore";
import { useCalendarLibraryStore } from "../../state/calendarLibraryStore";
import { useColumnSetsStore } from "../../state/columnSetsStore";
import {
  BOARD_CARD_HEIGHT_MAX,
  BOARD_CARD_HEIGHT_MIN,
  BOARD_CARD_WIDTH_MAX,
  BOARD_CARD_WIDTH_MIN,
  clampBoardCardHeight,
  clampBoardCardWidth,
  useBoardViewStore,
} from "../../state/boardViewStore";
import { useSheetStore } from "../../store/sheetStore";
import { matchesDeltaFilter } from "../../ui/ScenarioCompareView";
import { levellingProposalToCsv } from "../../ui/levellingReviewModel";
import { conductor } from "../actions";
import "../../render/gantt/nudge";

describe("v0.9.23 panels & actions", () => {
  it("recentFilesStore records and preserves pinned entries across updates", () => {
    const prev = useRecentFilesStore.getState().recent;
    try {
      useRecentFilesStore.setState({ recent: [] });
      useRecentFilesStore.getState().record({
        path: "/tmp/tower-alpha.amlg",
        name: "tower-alpha",
      });
      useRecentFilesStore.getState().togglePin("/tmp/tower-alpha.amlg");
      assert.equal(useRecentFilesStore.getState().recent[0]?.pinned, true);

      // Re-recording the same file preserves its pinned flag.
      useRecentFilesStore.getState().record({
        path: "/tmp/tower-alpha.amlg",
        name: "tower-alpha-renamed",
      });
      const updated = useRecentFilesStore.getState().recent.find((f) => f.path === "/tmp/tower-alpha.amlg");
      assert.equal(updated?.pinned, true);
      assert.equal(updated?.name, "tower-alpha-renamed");

      useRecentFilesStore.getState().togglePin("/tmp/tower-alpha.amlg");
      assert.equal(useRecentFilesStore.getState().recent[0]?.pinned, false);
    } finally {
      useRecentFilesStore.setState({ recent: prev });
    }
  });

  it("formatSnapshotSummaryMarkdown renders frozen report metadata and summaries", () => {
    const md = formatSnapshotSummaryMarkdown({
      id: newId("snapshot"),
      kind: "report",
      sourceId: "rpt_monthly",
      sourceName: "Monthly Progress",
      number: 4,
      name: "Monthly Progress #4",
      dataDate: "2026-07-01",
      takenAt: "2026-07-01T09:00:00Z",
      content: {
        result: {
          ok: true,
          scope: "Active tasks",
          rowCount: 8,
          columns: [{ id: "col_1", name: "Task" }, { id: "col_2", name: "Duration" }],
          lines: [],
          summaries: [{ column: "Duration", fn: "sum", value: "42d" }],
        },
      },
    });
    assert.ok(md.includes("# Snapshot: Monthly Progress #4"));
    assert.ok(md.includes("- **Kind:** report"));
    assert.ok(md.includes("- **Rows:** 8"));
    assert.ok(md.includes("## Summaries"));
    assert.ok(md.includes("**sum of Duration:** 42d"));
  });

  it("matchesDeltaFilter and levellingProposalToCsv filter and escape safely", () => {
    const makeTaskCmp = (finishDays: number, critical?: "became critical"): TaskComparison => ({
      rowId: "row_1",
      name: "Slab Pour",
      changed: true,
      states: [null, null],
      diffs: [
        { status: "reference" },
        { status: "changed", finishDays, critical },
      ],
    });
    assert.equal(matchesDeltaFilter(makeTaskCmp(3), "slipped"), true);
    assert.equal(matchesDeltaFilter(makeTaskCmp(3), "improved"), false);
    assert.equal(matchesDeltaFilter(makeTaskCmp(-2), "improved"), true);
    assert.equal(matchesDeltaFilter(makeTaskCmp(0, "became critical"), "critical"), true);
    assert.equal(matchesDeltaFilter(makeTaskCmp(0), "critical"), false);

    const proposal: LevellingProposal = {
      moves: [
        {
          rowId: "row_a",
          name: "=SUM(A1)",
          before: { start: "2026-05-04", finish: "2026-05-06" },
          after: { start: "2026-05-07", finish: "2026-05-11" },
          delayDays: 3,
          delayWorkingDays: 3,
          floatBefore: 1,
          finishImpactDays: 2,
          withinFloat: false,
          resolves: {
            resourceId: "res_1",
            resourceName: "Crew Lead",
            date: "2026-05-04",
            allocated: 2,
            available: 1,
          },
        },
      ],
      projectFinish: { before: "2026-05-10", after: "2026-05-12", deltaDays: 2, deltaWorkingDays: 2 },
      unresolved: [],
      basis: "fp_1",
    };
    const csv = levellingProposalToCsv(proposal, new Set(["row_a"]), () => "Crew Lead");
    assert.ok(csv.startsWith("row_id,task,status,resource,"));
    assert.ok(csv.includes("'=SUM(A1),accepted,Crew Lead,2026-05-04,200,100,3,"));
  });

  it("calendarLibraryStore duplicate and calendar.exportLibraryJson / importLibraryJson round-trip", async () => {
    const prev = useCalendarLibraryStore.getState().calendars;
    try {
      useCalendarLibraryStore.setState({
        calendars: [
          {
            ...DEFAULT_CALENDAR,
            id: "cal_shift_a",
            name: "Shift A",
          },
        ],
      });
      const dup = useCalendarLibraryStore.getState().duplicate("cal_shift_a");
      assert.ok(dup);
      assert.equal(dup.name, "Shift A copy");
      assert.notEqual(dup.id, "cal_shift_a");

      const exported = await conductor.dispatch("calendar.exportLibraryJson", {});
      assert.equal(exported.ok, true);
      const exportPayload = exported.result as { count: number; json: string };
      assert.equal(exportPayload.count, 2);

      useCalendarLibraryStore.setState({ calendars: [] });
      const imported = await conductor.dispatch("calendar.importLibraryJson", {
        json: exportPayload.json,
        replace: false,
      });
      assert.equal(imported.ok, true);
      const impPayload = imported.result as { imported: number; skipped: number; count: number };
      assert.equal(impPayload.imported, 2);
      assert.equal(impPayload.skipped, 0);
      assert.equal(impPayload.count, 2);
    } finally {
      useCalendarLibraryStore.setState({ calendars: prev });
    }
  });

  it("columnSetsStore duplicate and importSetsJson round-trip", async () => {
    const prev = useColumnSetsStore.getState().sets;
    const noopWrite = async () => {};
    try {
      const id = newId("columnSet");
      useColumnSetsStore.setState({
        sets: [
          {
            id,
            name: "Site Tracking",
            description: "Custom fields",
            columns: [{ name: "Zone", type: "text", width: 120, options: {} }],
            updatedAt: 1000,
          },
        ],
      });
      const dup = await useColumnSetsStore.getState().duplicate(id, undefined, { write: noopWrite });
      assert.ok(dup);
      assert.equal(dup.name, "Site Tracking copy");

      const bundle = JSON.stringify({ sets: useColumnSetsStore.getState().sets });
      useColumnSetsStore.setState({ sets: [] });
      const res = await useColumnSetsStore.getState().importSetsJson(bundle, { write: noopWrite });
      assert.equal(res.error, undefined);
      assert.equal(res.imported, 2);
      assert.equal(useColumnSetsStore.getState().sets.length, 2);
    } finally {
      useColumnSetsStore.setState({ sets: prev });
    }
  });

  it("project.cloneSheetStructure clones layout & rows with blank dates and baselines cleared", async () => {
    const s = useSheetStore.getState();
    const prevSheet = s.sheet;
    const prevSheets = s.sheets;
    try {
      const sheet: Sheet = demoSheet();
      const startCol = findSystemColumn(sheet.columns, "start");
      const finishCol = findSystemColumn(sheet.columns, "finish");
      assert.ok(startCol && finishCol);

      s.openProject([sheet], sheet.id);
      const targetRowId = sheet.rows[0]!.id;
      useSheetStore.getState().setCell(targetRowId, startCol.id, "2026-06-01");
      assert.equal(useSheetStore.getState().sheet.rows[0]!.cells[startCol.id], "2026-06-01");

      const res = await conductor.dispatch("project.cloneSheetStructure", {
        sheetId: sheet.id,
        name: "Template Clone",
      });
      assert.equal(res.ok, true);
      const payload = res.result as { id: string; name: string; count: number };
      assert.equal(payload.name, "Template Clone");
      assert.equal(payload.count, 2);

      const cloned = useSheetStore.getState().sheet;
      assert.equal(cloned.rows.length, sheet.rows.length);
      assert.equal(cloned.baselines.length, 0);
      for (const r of cloned.rows) {
        assert.equal(r.cells[startCol.id] ?? null, null);
        assert.equal(r.cells[finishCol.id] ?? null, null);
      }
      // Original sheet stays intact.
      const orig = useSheetStore.getState().sheets.find((sh) => sh.id === sheet.id);
      assert.ok(orig);
      assert.equal(orig.rows[0]!.cells[startCol.id], "2026-06-01");
    } finally {
      useSheetStore.getState().openProject(prevSheets.length ? prevSheets : [prevSheet], prevSheet.id);
    }
  });

  it("NETWORK_SPACING_PRESETS widen layout coordinates and buildNetworkSvg renders title & summary", () => {
    const sheet = demoSheet();
    const compact = buildNetworkLayout(sheet, null, { spacing: "compact" });
    const wide = buildNetworkLayout(sheet, null, { spacing: "wide" });
    assert.ok(NETWORK_SPACING_PRESETS.wide.layerGapX > NETWORK_SPACING_PRESETS.compact.layerGapX);
    assert.ok(wide.width >= compact.width);
    const svg = buildNetworkSvg(wide, { title: "Foundation Logic" });
    assert.ok(svg.includes("<title>Foundation Logic</title>"));
    assert.ok(svg.includes(">Foundation Logic</text>"));
    assert.ok(svg.includes("nodes ·"));
  });

  it("Moodboard updates skip no-op undo entries and boardViewStore manages Kanban card sizes", async () => {
    const s = useSheetStore.getState();
    const prevSheet = s.sheet;
    const prevSheets = s.sheets;
    const prevWidth = useBoardViewStore.getState().cardWidth;
    const prevHeights = useBoardViewStore.getState().cardHeights;
    try {
      const sheet: Sheet = demoSheet();
      s.openProject([sheet], sheet.id);

      const addFrame = await conductor.dispatch("moodboard.addFrame", { title: "Concept", x: 32, y: 32 });
      assert.equal(addFrame.ok, true);
      const frameId = (addFrame.result as { frameId: string }).frameId;
      const pastAfterAdd = useSheetStore.getState().past.length;

      // Updating a frame with identical values produces 0 extra undo entries.
      await conductor.dispatch("moodboard.updateFrame", { frameId, title: "Concept", x: 32, y: 32 });
      assert.equal(useSheetStore.getState().past.length, pastAfterAdd);

      // Single-step card drag commit unrolls cleanly in one undo().
      const rowId = String(sheet.rows[0]!.id);
      const prevBox = { x: 48, y: 48, w: 244, h: 220, z: 1, frame: "card" as const };
      useSheetStore.getState().setMoodboardLayout((prev) => ({
        ...prev,
        cards: { ...prev.cards, [rowId]: prevBox },
      }));
      const pastBeforeMove = useSheetStore.getState().past.length;
      useSheetStore.getState().setMoodboardLayout((prev) => ({
        ...prev,
        cards: { ...prev.cards, [rowId]: { ...prevBox, x: 240, y: 180 } },
      }));
      assert.equal(useSheetStore.getState().past.length, pastBeforeMove + 1);
      useSheetStore.getState().undo();
      assert.equal(useSheetStore.getState().sheet.moodboard?.cards[rowId]?.x, 48);

      // Kanban card width & height clamping and resets.
      assert.equal(clampBoardCardWidth(10), BOARD_CARD_WIDTH_MIN);
      assert.equal(clampBoardCardWidth(999), BOARD_CARD_WIDTH_MAX);
      assert.equal(clampBoardCardHeight(10), BOARD_CARD_HEIGHT_MIN);
      assert.equal(clampBoardCardHeight(999), BOARD_CARD_HEIGHT_MAX);

      useBoardViewStore.getState().setCardWidth(340);
      useBoardViewStore.getState().setCardHeight(rowId, 180);
      assert.equal(useBoardViewStore.getState().cardWidth, 340);
      assert.equal(useBoardViewStore.getState().cardHeights[rowId], 180);

      useBoardViewStore.getState().resetCardSizes();
      assert.equal(useBoardViewStore.getState().cardWidth, null);
      assert.deepEqual(useBoardViewStore.getState().cardHeights, {});
    } finally {
      useBoardViewStore.setState({ cardWidth: prevWidth, cardHeights: prevHeights });
      useSheetStore.getState().openProject(prevSheets.length ? prevSheets : [prevSheet], prevSheet.id);
    }
  });
});
