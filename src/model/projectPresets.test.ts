import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleSheet } from "../engine/bridge";
import { NETWORK_MODES } from "./networkCanvas";
import { PROJECT_PRESETS, listProjectPresets, resolveProjectPreset } from "./projectPresets";
import { SheetSchema } from "./sheet";

test("PROJECT_PRESETS build valid AEC and plain project systems, schedules, boards, networks, and dashboards", () => {
  const metas = listProjectPresets();
  assert.equal(metas.length, PROJECT_PRESETS.length);
  assert.ok(metas.length >= 13);

  for (const preset of PROJECT_PRESETS) {
    const built = preset.build({ start: "2026-11-02" });
    assert.equal(built.sheets.length, preset.sheetCount, `${preset.id}: sheet count`);
    assert.ok(built.activeIndex >= 0 && built.activeIndex < built.sheets.length);

    for (const sh of built.sheets) {
      SheetSchema.parse(sh);
    }

    const active = built.sheets[built.activeIndex]!;
    assert.equal(active.scheduleEnabled, preset.scheduleEnabled, `${preset.id}: scheduleEnabled`);

    if (active.scheduleEnabled) {
      assert.equal(active.schedule.projectStart, "2026-11-02", `${preset.id}: shifts start date`);
      const res = scheduleSheet(active)!;
      assert.ok(res);
      assert.deepEqual(res.cycles, [], `${preset.id}: no cycles`);
      assert.deepEqual(res.warnings, [], `${preset.id}: no schedule warnings`);
      assert.equal(res.tasks.size, active.rows.length, `${preset.id}: every row scheduled`);
    }

    if (preset.defaultView === "network") {
      assert.ok(active.networkLayout, `${preset.id}: has networkLayout`);
      assert.ok(NETWORK_MODES.includes(active.networkLayout!.mode), `${preset.id}: valid mode`);
      if (preset.id === "preset-design-network") {
        assert.equal(active.networkLayout!.mode, "flow");
        assert.ok(active.networkLayout!.flowEdges.length >= 8);
        assert.ok(Object.keys(active.networkLayout!.nodeColors).length >= 8);
      }
      if (preset.id === "preset-plain-process-flow") {
        assert.equal(active.networkLayout!.mode, "flow");
        assert.ok(Object.values(active.networkLayout!.nodeShapes).includes("diamond"));
      }
    }

    if (preset.defaultView === "dashboard") {
      assert.ok((active.dashboards?.length ?? 0) >= 1, `${preset.id}: has starter dashboard`);
      assert.equal(active.dashboards![0]!.widgets.some((w) => w.kind === "chart"), true);
    }
  }
});

test("resolveProjectPreset resolves by id or case-insensitive name and refuses unknown presets", () => {
  const byId = resolveProjectPreset("preset-aec-full-system");
  assert.ok(!("error" in byId));
  assert.equal(byId.id, "preset-aec-full-system");

  const byName = resolveProjectPreset("design phase board (sd · dd · cd · ifc · ca)");
  assert.ok(!("error" in byName));
  assert.equal(byName.id, "preset-design-board");

  const bad = resolveProjectPreset("nonexistent-preset");
  assert.ok("error" in bad);
  assert.match(bad.error, /Unknown preset/);
});

test("preset-studio-interior builds the Canal Branch Library architectural showcase", () => {
  const preset = resolveProjectPreset("preset-studio-interior");
  assert.ok(!("error" in preset));
  assert.equal(preset.name, "Canal Branch Library");
  const built = preset.build({ start: "2026-06-01" });
  assert.equal(built.sheets.length, 3);
  const board = built.sheets[0]!;
  assert.equal(board.name, "Canal Branch Library — 60% DD");
  assert.equal(board.moodboard?.background, "paper");
  assert.equal(board.moodboard?.frames.length, 3);
  assert.deepEqual(
    board.moodboard?.frames.map((f) => f.title),
    ["Canal Facade & Shading", "Reading Room & Materials", "60% DD Deliverables"],
  );
  assert.equal(board.moodboard?.swatches.length, 5);
  assert.ok(board.moodboard?.swatches.every((sw) => sw.layout === "tall" && sw.width === 216));
  assert.equal(board.moodboard?.exportHeader?.clientName, "Canal Branch Library");
});
