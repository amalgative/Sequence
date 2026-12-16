import { test } from "node:test";
import assert from "node:assert/strict";
import { findSystemColumn } from "../model";
import { coerce, formatCell, parseDate, type CoerceResult } from "../model/coerce";
import { derivedCellText } from "../model/derived";
import { columnDateFormat, formatDate } from "../model/displayFormat";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "./actions";
import { MENUS } from "../ui/MenuBar";
import { withDateFormatChecks } from "../ui/menuTreeFilter";

test("derivedCellText and formatCell honor global dateFormat and per-column overrides", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet)!;
  const startCol = findSystemColumn(sheet.columns, "start")!;
  const finishCol = findSystemColumn(sheet.columns, "finish")!;
  const rowId = sheet.rows[0]!.id;
  const result = derived.tasks.get(rowId)!;

  assert.equal(derivedCellText(startCol, result, rowId, undefined, undefined, "mdy"), "01/05/2026");
  assert.equal(
    derivedCellText({ ...finishCol, options: { dateFormat: "medium" } }, result, rowId, undefined, undefined, "mdy"),
    formatDate(result.finish, "medium"),
  );
  assert.match(
    derivedCellText({ ...finishCol, options: { dateFormat: "medium" } }, result, rowId, undefined, undefined, "mdy") ?? "",
    /^\d{1,2} [A-Z][a-z]{2} 2026$/,
  );

  // Per-column override wins over global format in formatCell too
  assert.equal(
    formatCell("2026-01-05", { ...startCol, options: { dateFormat: "dmy" } }, {
      dateFormat: "mdy",
      firstDayOfWeek: "monday",
      durationDisplay: "short",
      numberGrouping: true,
    }),
    "05/01/2026",
  );
});

const valOf = (r: CoerceResult) => {
  assert.equal(r.ok, true);
  return r.value;
};

test("parseDate and coerce interpret slash dates month-first under mdy and day-first otherwise", () => {
  assert.equal(valOf(parseDate("01/05/2026")), "2026-05-01");
  assert.equal(valOf(parseDate("01/05/2026", "mdy")), "2026-01-05");
  assert.equal(valOf(parseDate("15/01/2026", "mdy")), "2026-01-15");

  const sheet = demoSheet();
  const startCol = findSystemColumn(sheet.columns, "start")!;
  assert.equal(valOf(coerce("01/05/2026", startCol, "mdy")), "2026-01-05");
  assert.equal(
    valOf(coerce("01/05/2026", { ...startCol, options: { dateFormat: "dmy" } }, "mdy")),
    "2026-05-01",
  );
});

test("column.setDateFormat sets, clears, and undoes per-column format and refuses non-date columns", async () => {
  const s = useSheetStore.getState();
  s.setSheet(demoSheet());
  const startCol = findSystemColumn(useSheetStore.getState().sheet.columns, "start")!;
  const durCol = findSystemColumn(useSheetStore.getState().sheet.columns, "duration")!;

  const setRes = await conductor.dispatch("column.setDateFormat", { columnId: startCol.id, format: "mdy" });
  assert.equal(setRes.ok, true);
  assert.equal(columnDateFormat(useSheetStore.getState().sheet.columns.find((c) => c.id === startCol.id)), "mdy");

  // Undo reverts per-column override
  useSheetStore.getState().undo();
  assert.equal(columnDateFormat(useSheetStore.getState().sheet.columns.find((c) => c.id === startCol.id)), null);

  // Re-apply and clear via clear: true
  await conductor.dispatch("column.setDateFormat", { columnId: startCol.id, format: "medium" });
  await conductor.dispatch("column.setDateFormat", { columnId: startCol.id, clear: true });
  assert.equal(columnDateFormat(useSheetStore.getState().sheet.columns.find((c) => c.id === startCol.id)), null);

  // Non-date column is refused
  const bad = await conductor.dispatch("column.setDateFormat", { columnId: durCol.id, format: "mdy" });
  assert.match(String((bad.ok ? (bad.result as { error?: string })?.error : bad.error) ?? ""), /not a date column/i);
});

test("View ▸ Date format and Data ▸ Column date format exist in MENUS and receive active checkmarks", () => {
  const viewMenu = MENUS.find((m) => m.label === "View");
  const dataMenu = MENUS.find((m) => m.label === "Data");
  assert.ok(viewMenu?.items.some((i) => i.label === "Date format" && i.items?.length === 4));
  assert.ok(dataMenu?.items.some((i) => i.label === "Column date format" && (i.items?.length ?? 0) >= 5));

  const checked = withDateFormatChecks(MENUS, "mdy", null);
  const viewItems = checked.find((m) => m.label === "View")!.items.find((i) => i.label === "Date format")!.items!;
  const mdyItem = viewItems.find((i) => i.params?.value === "mdy")!;
  const isoItem = viewItems.find((i) => i.params?.value === "iso")!;
  assert.equal(mdyItem.label?.startsWith("✓ "), true);
  assert.equal(isoItem.label?.startsWith("   "), true);

  const dataItems = checked.find((m) => m.label === "Data")!.items.find((i) => i.label === "Column date format")!.items!;
  const globalItem = dataItems.find((i) => i.params?.clear === true)!;
  assert.equal(globalItem.label?.startsWith("✓ "), true);
});
