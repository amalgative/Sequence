import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBoard, UNCATEGORIZED, valueForLane } from "./layout";
import { createColumn, createRow, createScheduleSheet } from "../../model/factory";
import { scheduleSheet } from "../../engine/bridge";
import {
  FormatRuleSchema,
  makeValueReader,
  resolveFormat,
  rowPropertyResolver,
  rowProvenance,
  ruleAppliesToView,
  shadowSources,
} from "../../model/formatting";
import { BarFormatMemo } from "../gantt/barFormats";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../../conductor/actions";
import type { Sheet } from "../../model";

function wipBoardSheet(): Sheet {
  const sheet = createScheduleSheet("WIP & View Rules");
  const status = createColumn("Status", "dropdown", {
    options: { values: ["Not started", "In progress", "Done"] },
  });
  const trade = createColumn("Trade", "dropdown", {
    options: { values: ["Civil", "MEP"] },
  });
  const columns = [...sheet.columns, status, trade];
  const nameId = columns[0]!.id;
  const durId = columns.find((c) => c.system === "duration")!.id;
  const rows = [
    createRow({ [nameId]: "Excavate", [durId]: "5d", [status.id]: "In progress", [trade.id]: "Civil" }),
    createRow({ [nameId]: "Formwork", [durId]: "4d", [status.id]: "In progress", [trade.id]: "Civil" }),
    createRow({ [nameId]: "Pour slab", [durId]: "2d", [status.id]: "In progress", [trade.id]: "MEP" }),
    createRow({ [nameId]: "Commission", [durId]: "3d", [trade.id]: "MEP" }),
  ];
  return { ...sheet, columns, rows };
}

test("buildBoard computes wipLimit and wipExceeded across lanes and swimlanes without hiding cards", () => {
  const sheet = wipBoardSheet();
  const statusCol = sheet.columns.find((c) => c.name === "Status")!;
  const tradeCol = sheet.columns.find((c) => c.name === "Trade")!;

  const flat = buildBoard({
    sheet,
    groupByColumnId: statusCol.id,
    wipLimits: { "In progress": 2, "Not started": 1, [UNCATEGORIZED]: 1 },
  })!;
  const lanes = flat.swimlanes[0]!.lanes;
  const inProg = lanes.find((l) => l.key === "In progress")!;
  const notStarted = lanes.find((l) => l.key === "Not started")!;
  const done = lanes.find((l) => l.key === "Done")!;
  const uncat = lanes.find((l) => l.key === UNCATEGORIZED)!;

  assert.equal(inProg.cards.length, 3);
  assert.equal(inProg.wipLimit, 2);
  assert.equal(inProg.wipExceeded, true);
  assert.equal(notStarted.wipLimit, 1);
  assert.equal(notStarted.wipExceeded, false);
  assert.equal(done.wipLimit, null);
  assert.equal(done.wipExceeded, false);
  assert.equal(uncat.cards.length, 1);
  assert.equal(uncat.wipLimit, 1);
  assert.equal(uncat.wipExceeded, false);

  const swim = buildBoard({
    sheet,
    groupByColumnId: statusCol.id,
    swimlaneColumnId: tradeCol.id,
    wipLimits: { "In progress": 1 },
  })!;
  const civilInProg = swim.swimlanes.find((s) => s.key === "Civil")!.lanes.find((l) => l.key === "In progress")!;
  const mepInProg = swim.swimlanes.find((s) => s.key === "MEP")!.lanes.find((l) => l.key === "In progress")!;
  assert.equal(civilInProg.cards.length, 2);
  assert.equal(civilInProg.wipExceeded, true);
  assert.equal(mepInProg.cards.length, 1);
  assert.equal(mepInProg.wipExceeded, false);
});

test("WIP limits are soft warnings: dropping a card into an over-limit lane still moves it and never alters dates", async () => {
  const base = wipBoardSheet();
  const statusCol = base.columns.find((c) => c.name === "Status")!;
  const st = useSheetStore.getState();
  st.setSheet(base);

  const beforeSchedule = scheduleSheet(useSheetStore.getState().sheet)!;
  const res = await conductor.dispatch("view.setBoardWipLimit", {
    column: "Status",
    lane: "In progress",
    limit: 2,
  });
  assert.equal(res.ok, true);

  const viewId = useSheetStore.getState().saveView("WIP board");
  const commissionRow = base.rows[3]!;
  useSheetStore.getState().setCell(commissionRow.id, statusCol.id, valueForLane("In progress", statusCol));

  const afterSheet = useSheetStore.getState().sheet;
  const afterSchedule = scheduleSheet(afterSheet)!;
  for (const row of afterSheet.rows) {
    assert.deepEqual(
      afterSchedule.tasks.get(row.id)?.start,
      beforeSchedule.tasks.get(row.id)?.start,
      "moving card across WIP limit must never move task dates",
    );
  }

  // Round-trip via saved view restores boardWipLimits cleanly.
  useSheetStore.getState().setBoardWipLimit(statusCol.id, "In progress", null);
  assert.equal(useSheetStore.getState().view.boardWipLimits[statusCol.id]?.["In progress"], undefined);
  useSheetStore.getState().applyView(viewId);
  assert.equal(useSheetStore.getState().view.boardWipLimits[statusCol.id]?.["In progress"], 2);
  assert.equal(useSheetStore.getState().view.activeViewId, viewId);
});

test("view-scoped format rules filter resolveFormat, rowPropertyResolver, rowProvenance, shadowSources, and BarFormatMemo", async () => {
  const base = wipBoardSheet();
  const nameCol = base.columns[0]!;
  const st = useSheetStore.getState();
  st.setSheet(base);
  const viewA = useSheetStore.getState().saveView("Exec View");
  const viewB = useSheetStore.getState().saveView("Site View");

  const globalRule = FormatRuleSchema.parse({
    id: "rul_global",
    name: "Global bold",
    enabled: true,
    viewIds: [],
    format: { bold: true, background: "#eeeeee" },
  });
  const viewOnlyRule = FormatRuleSchema.parse({
    id: "rul_view_a",
    name: "Exec highlight",
    enabled: true,
    viewIds: [viewA],
    format: { background: "#ffe08a", barFill: "#d97706", barHeight: 1.5, barLabel: "Exec" },
  });
  // Put viewOnlyRule FIRST (first match wins per property).
  const rules = [viewOnlyRule, globalRule];
  const rowId = base.rows[0]!.id;
  const read = makeValueReader(base.columns, base.rows, null);

  assert.equal(ruleAppliesToView(globalRule, null), true);
  assert.equal(ruleAppliesToView(globalRule, viewB), true);
  assert.equal(ruleAppliesToView(viewOnlyRule, null), false);
  assert.equal(ruleAppliesToView(viewOnlyRule, viewB), false);
  assert.equal(ruleAppliesToView(viewOnlyRule, viewA), true);

  // Under viewA, viewOnlyRule wins background and sets bar properties.
  assert.equal(resolveFormat(rules, rowId, read, nameCol.id, undefined, viewA).format.background, "#ffe08a");
  assert.equal(resolveFormat(rules, rowId, read, undefined, undefined, viewA).format.barFill, "#d97706");
  // Under viewB or no active view, viewOnlyRule is skipped and globalRule wins background.
  assert.equal(resolveFormat(rules, rowId, read, nameCol.id, undefined, viewB).format.background, "#eeeeee");
  assert.equal(resolveFormat(rules, rowId, read, undefined, undefined, viewB).format.barFill, undefined);
  assert.equal(resolveFormat(rules, rowId, read, nameCol.id, undefined, null).format.background, "#eeeeee");

  // rowPropertyResolver & rowProvenance respect activeViewId.
  assert.equal(rowPropertyResolver(rules, {}, read, "barHeight", viewA)(rowId), 1.5);
  assert.equal(rowPropertyResolver(rules, {}, read, "barHeight", viewB)(rowId), undefined);
  const provA = rowProvenance(rules, rowId, read, [nameCol.id], undefined, viewA);
  assert.equal(provA.find((p) => p.property === "background")?.source, "rul_view_a");
  const provB = rowProvenance(rules, rowId, read, [nameCol.id], undefined, viewB);
  assert.equal(provB.find((p) => p.property === "background")?.source, "rul_global");

  // shadowSources ignores rules outside the active view so view-specific rules do not shadow global ones in other views.
  const shadowInB = shadowSources(rules, [rowId], read, [nameCol.id], {}, viewB);
  assert.equal(shadowInB.has("rul_view_a"), false);
  assert.equal(shadowInB.has("rul_global"), false);

  // BarFormatMemo recompiles on activeViewId changes even when rule array identity is unchanged.
  const memo = new BarFormatMemo();
  const frameA = memo.frame(rules, {}, read, viewA);
  assert.equal(frameA.labelOf(rowId), "Exec");
  assert.equal(frameA.heightOf(rowId), 1.5);
  assert.equal(frameA.formatOf(rowId).barFill, "#d97706");

  const frameB = memo.frame(rules, {}, read, viewB);
  assert.equal(frameB.labelOf(rowId), undefined);
  assert.equal(frameB.heightOf(rowId), undefined);
  assert.equal(frameB.formatOf(rowId).barFill, undefined);

  // Store + conductor rules.setViews + deleteView clearing activeViewId.
  const current = useSheetStore.getState().sheet;
  useSheetStore.getState().setSheet({ ...current, formatRules: rules });
  useSheetStore.getState().applyView(viewA);
  assert.equal(useSheetStore.getState().view.activeViewId, viewA);

  const scopedRes = await conductor.dispatch("rules.setViews", {
    rule: "Global bold",
    views: ["Site View"],
  });
  assert.equal(scopedRes.ok, true);
  assert.deepEqual(
    useSheetStore.getState().sheet.formatRules.find((r) => r.id === "rul_global")?.viewIds,
    [viewB],
  );

  // Deleting viewA clears activeViewId rather than leaving a dangling active view id.
  useSheetStore.getState().deleteView(viewA);
  assert.equal(useSheetStore.getState().view.activeViewId, null);
});
