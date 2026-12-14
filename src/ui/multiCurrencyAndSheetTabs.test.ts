import { test } from "node:test";
import assert from "node:assert/strict";
import { COMMON_CURRENCIES, missingExchangeRates } from "../model/costSettings";
import { createRow, createScheduleSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";

test("COMMON_CURRENCIES contains major currencies and missingExchangeRates resolves effective-dated coverage", () => {
  assert.ok(COMMON_CURRENCIES.includes("USD"));
  assert.ok(COMMON_CURRENCIES.includes("EUR"));
  assert.ok(COMMON_CURRENCIES.includes("GBP"));

  const rates = [
    { currency: "EUR", rateToBase: 1.08, effectiveFrom: null },
    { currency: "JPY", rateToBase: 0.0067, effectiveFrom: "2026-04-01" },
  ];

  // USD matches base; EUR has undated rate; JPY starts 2026-04-01 so missing before then; GBP & CAD missing -> sorted.
  assert.deepEqual(
    missingExchangeRates("USD", rates, ["GBP", "usd", "EUR", "JPY", "CAD", "GBP"], "2026-03-15"),
    ["CAD", "GBP", "JPY"],
  );
  assert.deepEqual(
    missingExchangeRates("USD", rates, ["JPY", "EUR", "USD"], "2026-04-10"),
    [],
  );
});

test("project.duplicateSheet, project.reorderSheet, and project.setScheduleEnabled work through store and conductor", async () => {
  const s1 = createScheduleSheet("Alpha");
  const s2 = createScheduleSheet("Beta");
  const st = useSheetStore.getState();
  st.openProject([s1, s2], s1.id);

  // Duplicate s1 and verify view sheetId re-pointing + placement right after Alpha.
  const copyId = st.duplicateSheet(s1.id, "Alpha Copy");
  assert.ok(copyId);
  const afterDup = useSheetStore.getState();
  assert.equal(afterDup.sheet.id, copyId);
  assert.deepEqual(
    afterDup.sheets.map((s) => s.name),
    ["Alpha", "Alpha Copy", "Beta"],
  );
  assert.ok(afterDup.sheet.views.every((v) => v.sheetId === copyId));

  // Reorder via conductor (clamp beyond bounds too)
  const reRes = await conductor.dispatch("project.reorderSheet", { sheetId: copyId, toIndex: 99 });
  assert.equal(reRes.ok, true);
  assert.deepEqual(
    useSheetStore.getState().sheets.map((s) => s.name),
    ["Alpha", "Beta", "Alpha Copy"],
  );

  // Toggle scheduleEnabled via conductor on both inactive and active sheets
  const disRes = await conductor.dispatch("project.setScheduleEnabled", { sheetId: s1.id, enabled: false });
  assert.equal(disRes.ok, true);
  assert.equal(useSheetStore.getState().sheets.find((s) => s.id === s1.id)?.scheduleEnabled, false);

  const disActive = await conductor.dispatch("project.setScheduleEnabled", { enabled: false });
  assert.equal(disActive.ok, true);
  assert.equal(useSheetStore.getState().sheet.scheduleEnabled, false);
  assert.equal(useSheetStore.getState().derived, null);

  // Invalid sheet id fails cleanly
  const badRes = await conductor.dispatch("project.duplicateSheet", { sheetId: "sheet_missing" });
  assert.equal(badRes.ok, true);
  assert.ok((badRes.result as { error?: string }).error);
});

test("column.choices on Predecessors suggests local rows and cross-sheet Sheetname:row targets", async () => {
  const baseA = createScheduleSheet("Civil Works");
  const nameA = baseA.columns[0]!.id;
  const s1 = {
    ...baseA,
    rows: [
      createRow({ [nameA]: "Site clearance" }),
      createRow({ [nameA]: "Foundations" }),
    ],
  };
  const baseB = createScheduleSheet("Steel, Erection");
  const nameB = baseB.columns[0]!.id;
  const s2 = {
    ...baseB,
    rows: [createRow({ [nameB]: "Columns" })],
  };

  useSheetStore.getState().openProject([s1, s2], s1.id);
  useSheetStore.getState().select(s1.rows[1]!.id, baseA.columns.find((c) => c.type === "predecessors")!.id);

  const res = await conductor.dispatch("column.choices", { column: "Predecessors" });
  assert.equal(res.ok, true);
  const out = res.result as {
    free: boolean;
    many: boolean;
    choices: { value: string; hint?: string }[];
  };
  assert.equal(out.free, true);
  assert.equal(out.many, true);
  const values = out.choices.map((c) => c.value);
  assert.ok(values.includes("1"), "local row 1 suggested");
  assert.ok(!values.includes("2"), "active row 2 excluded as self");
  assert.ok(values.includes("'Steel, Erection':1"), "quoted cross-sheet target suggested");

  const filtered = await conductor.dispatch("column.choices", { column: "Predecessors", query: "Columns" });
  assert.equal(filtered.ok, true);
  const fValues = (filtered.result as { choices: { value: string }[] }).choices.map((c) => c.value);
  assert.deepEqual(fValues, ["'Steel, Erection':1"]);
});
