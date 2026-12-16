import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { demoSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";

test("format.setRowStyle sets, merges, clears, and undoes all item & bar styling options", async () => {
  const sheet = demoSheet();
  useSheetStore.getState().replaceSheet(sheet);
  const r0 = String(sheet.rows[0]!.id);
  const r1 = String(sheet.rows[1]!.id);

  // Set rich style properties across selected rows
  const res = await conductor.dispatch("format.setRowStyle", {
    rows: [r0, r1],
    barShape: "chevron",
    barCornerRadius: 6,
    barFill: { kind: "gradient", from: "#38bdf8", to: "#1d4ed8", angleDeg: 45 },
    barStroke: "#1e40af",
    barStrokeWidth: 2,
    barDash: [5, 3],
    barShadow: true,
    barOpacity: 0.85,
    barProgressColor: "#15803d",
    barStartCap: "diamond",
    barEndCap: "flag",
    barLabel: "Priority",
    barLabelColor: "#ffffff",
    background: "#eff6ff",
    textColor: "#1e3a8a",
    bold: true,
    italic: true,
  });
  assert.equal(res.ok, true);
  assert.equal((res.result as { updated: number }).updated, 2);

  const s1 = useSheetStore.getState().sheet;
  assert.equal(s1.barOverrides[r0]?.barShape, "chevron");
  assert.equal(s1.barOverrides[r0]?.barCornerRadius, 6);
  assert.equal(s1.barOverrides[r0]?.barShadow, true);
  assert.equal(s1.barOverrides[r0]?.barStartCap, "diamond");
  assert.equal(s1.barOverrides[r0]?.barEndCap, "flag");
  assert.equal(s1.barOverrides[r1]?.barLabelColor, "#ffffff");

  // Clear one property cleanly while merging
  const partial = await conductor.dispatch("format.setRowStyle", {
    rows: [r0],
    barCornerRadius: null,
    barOpacity: 0.7,
  });
  assert.equal(partial.ok, true);
  const s2 = useSheetStore.getState().sheet;
  assert.equal(s2.barOverrides[r0]?.barCornerRadius, undefined);
  assert.equal(s2.barOverrides[r0]?.barOpacity, 0.7);
  assert.equal(s2.barOverrides[r0]?.barShape, "chevron");

  // Clear all on r0
  const cleared = await conductor.dispatch("format.setRowStyle", { rows: [r0], clear: true });
  assert.equal(cleared.ok, true);
  assert.equal(useSheetStore.getState().sheet.barOverrides[r0], undefined);

  // Undo restores previous state
  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.barOverrides[r0]?.barOpacity, 0.7);

  // Locked row refusal
  useSheetStore.getState().replaceSheet({ ...sheet, lockedRows: [r0 as never] });
  const lockedRes = await conductor.dispatch("format.setRowStyle", { rows: [r0], barFill: "#ef4444" });
  assert.equal(lockedRes.ok, true);
  assert.match(String((lockedRes.result as { error?: string }).error), /locked/i);
});

test("rules.setFormat supports hatch fill, shape, caps, corner radius, shadow, progress and label colour", async () => {
  const sheet = demoSheet();
  useSheetStore.getState().replaceSheet(sheet);
  await conductor.dispatch("rules.add", { name: "RichRule" });
  const res = await conductor.dispatch("rules.setFormat", {
    rule: "RichRule",
    barFill: { kind: "hatch", color: "#ef4444", background: "#fee2e2", angleDeg: 45, spacing: 5, weight: 1.5 },
    barShape: "banded",
    barCornerRadius: 4,
    barProgressColor: "#991b1b",
    barLabelColor: "#ffffff",
    barShadow: true,
    barStartCap: "circle",
    barEndCap: "triangle",
    barDash: [2, 2],
    barMilestoneShape: "flag",
  });
  assert.equal(res.ok, true);
  const rule = useSheetStore.getState().sheet.formatRules.find((r) => r.name === "RichRule")!;
  assert.equal(rule.format.barShape, "banded");
  assert.equal(rule.format.barCornerRadius, 4);
  assert.equal(rule.format.barProgressColor, "#991b1b");
  assert.equal(rule.format.barLabelColor, "#ffffff");
  assert.equal(rule.format.barShadow, true);
  assert.equal(rule.format.barStartCap, "circle");
  assert.equal(rule.format.barEndCap, "triangle");
  assert.deepEqual(rule.format.barDash, [2, 2]);
  assert.equal(rule.format.barMilestoneShape, "flag");
});
