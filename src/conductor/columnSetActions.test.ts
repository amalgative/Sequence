import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

const stored = new Map<string, string>();
const prevLS = (globalThis as { localStorage?: unknown }).localStorage;
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
};
after(() => {
  if (prevLS === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
  else (globalThis as { localStorage?: unknown }).localStorage = prevLS;
});

import { conductor } from "./actions";
import { demoSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";
import { useColumnSetsStore } from "../state/columnSetsStore";
import { useNamedStylesStore } from "../state/namedStylesStore";
import { useProfilesStore } from "../state/profilesStore";
import { useOutputStore } from "../state/outputStore";
import { shippedTemplates } from "../output/template";

const store = () => useSheetStore.getState();

const call = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed: ${!r.ok && r.error}`);
  return r.result as Record<string, unknown> & { error?: string };
};

beforeEach(() => {
  stored.clear();
  useColumnSetsStore.setState({ sets: [] });
  store().setSheet(demoSheet());
});

test("columnSet.save, apply, and delete share custom columns across sheets without overwriting conflicts", async () => {
  const sheetAId = store().sheet.id;
  store().addColumn("Trade Package", "text");
  store().addColumn("Submittal Required", "checkbox");

  const saved = await call("columnSet.save", {
    name: "Field Standard",
    description: "Shared trade tracking columns",
  });
  assert.ok(saved.saved, String(saved.error));
  assert.ok(Number(saved.columns) >= 2);

  const listed = await call("columnSet.list");
  assert.equal((listed.sets as unknown[]).length, 1);

  // Create sibling sheet where one column name collides with a different type.
  const sheetBId = store().addSheet("Fitout", true, true);
  store().addColumn("Trade Package", "number");

  const applied = await call("columnSet.apply", { name: "Field Standard", sheetId: sheetBId });
  assert.equal(applied.error, undefined);
  assert.deepEqual(applied.added, ["Budget", "Submittal Required"]);
  assert.equal((applied.conflicts as { name: string }[]).length, 1);
  assert.equal((applied.conflicts as { name: string; existingType: string; setType: string }[])[0]!.existingType, "number");

  // Re-applying skips already-present matching columns and is a single undo step for the previous add.
  const again = await call("columnSet.apply", { name: "Field Standard", sheetId: sheetBId });
  assert.deepEqual(again.added, []);
  assert.deepEqual(again.skipped, ["Budget", "Submittal Required"]);

  // Undo removes the added column cleanly.
  store().undo();
  assert.equal(store().sheet.columns.some((c) => c.name === "Submittal Required"), false);

  const del = await call("columnSet.delete", { name: "Field Standard" });
  assert.ok(del.deleted);
  assert.equal((await call("columnSet.list")).sets && ((await call("columnSet.list")).sets as unknown[]).length, 0);
  void sheetAId;
});

test("standards.export and standards.import round-trip workspace standards cleanly", async () => {
  useNamedStylesStore.setState({ custom: [] });
  useProfilesStore.setState({ profiles: [], activeProfileId: null });
  useOutputStore.setState({ templates: shippedTemplates(), past: [], future: [], canUndo: false, canRedo: false });

  store().addColumn("Cost Code", "text");
  await call("columnSet.save", { name: "Cost Standard" });
  useNamedStylesStore.getState().saveStyle({ name: "Critical Red", format: { barFill: "#dc2626" } });
  useProfilesStore.getState().saveCurrent("Estimator Profile");
  useOutputStore.getState().create("Custom Executive");

  const exported = await call("standards.export", { name: "Firm Standard" });
  assert.equal(exported.filename, "firm-standard.amstd");
  assert.deepEqual(exported.counts, { columnSets: 1, namedStyles: 1, profiles: 1, outputTemplates: 1 });

  // Reset all stores and import bundle
  useColumnSetsStore.setState({ sets: [] });
  useNamedStylesStore.setState({ custom: [] });
  useProfilesStore.setState({ profiles: [], activeProfileId: null });
  useOutputStore.setState({ templates: shippedTemplates(), past: [], future: [], canUndo: false, canRedo: false });

  const imported = await call("standards.import", { json: String(exported.json) });
  assert.deepEqual(imported.imported, { columnSets: 1, namedStyles: 1, profiles: 1, outputTemplates: 1 });
  assert.equal(useColumnSetsStore.getState().sets.length, 1);
  assert.equal(useNamedStylesStore.getState().custom.length, 1);
  assert.equal(useProfilesStore.getState().profiles.length, 1);
  assert.ok(useOutputStore.getState().templates.some((t) => t.name === "Custom Executive"));
});
