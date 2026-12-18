import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { STUDIO_VISUAL_THEMES, applyStudioThemeToSheet } from "../../model/studioThemes";
import { BUILTIN_NAMED_STYLES } from "../../model/namedStyle";
import { resolveProjectPreset } from "../../model/projectPresets";
import { findSystemColumn } from "../../model";
import { scheduleSheet } from "../../engine/bridge";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../actions";
import "./outputLookaheadActions";

describe("Luxury Studio Craft Pass guarantees", () => {
  it("keeps every summary barHeight as a fractional proportion (<= 1.0) so rows never balloon", () => {
    for (const theme of STUDIO_VISUAL_THEMES) {
      if (theme.summary.barHeight !== undefined) {
        assert.ok(
          theme.summary.barHeight > 0 && theme.summary.barHeight <= 1,
          `theme ${theme.id} summary barHeight must be <= 1 (got ${theme.summary.barHeight})`,
        );
      }
    }
    const phaseRibbon = BUILTIN_NAMED_STYLES.find((s) => s.id === "style_phase_ribbon");
    assert.ok(phaseRibbon?.format.barHeight !== undefined);
    assert.ok(phaseRibbon.format.barHeight <= 1, "style_phase_ribbon barHeight must be a fraction <= 1");
  });

  it("applyStudioThemeToSheet differentiates tasks harmonically across phases", () => {
    const preset = resolveProjectPreset("preset-studio-interior");
    assert.ok("build" in preset);
    const { sheets } = preset.build({ start: "2026-06-01" });
    const sched = sheets[1]!;
    const derived = scheduleSheet(sched);
    const overrides = applyStudioThemeToSheet(sched, "warm-editorial", derived);
    const taskFills = new Set<string>();
    for (const r of sched.rows) {
      const task = derived?.tasks.get(String(r.id));
      if (!task || task.role === "summary" || task.role === "milestone" || task.critical) continue;
      const fill = overrides[String(r.id)]?.barFill;
      if (typeof fill === "string") taskFills.add(fill);
    }
    assert.ok(taskFills.size >= 2, `expected multiple phase bar colors, got ${taskFills.size}`);
  });

  it("showcase presets seed realistic mid-project progress above 0% and below 100%", () => {
    for (const id of ["preset-studio-interior", "preset-residential-renovation", "preset-creative-campaign"]) {
      const preset = resolveProjectPreset(id);
      assert.ok("build" in preset);
      const { sheets } = preset.build({ start: "2026-06-01" });
      const sched = sheets.find((s) => s.scheduleEnabled);
      assert.ok(sched, `expected scheduled sheet in ${id}`);
      const pctCol = findSystemColumn(sched.columns, "percentCompleteDuration");
      assert.ok(pctCol);
      const derived = scheduleSheet(sched);
      assert.ok(derived);
      const leafTasks = [...derived.tasks.values()].filter((t) => t.role !== "summary");
      const meanProgress =
        leafTasks.reduce((sum, t) => sum + t.percentCompleteDuration, 0) / Math.max(1, leafTasks.length);
      const values = sched.rows.map((r) => Number(r.cells[pctCol.id] ?? 0)).filter((v) => v > 0);
      assert.ok(values.length >= 2, `${id} should have progressed tasks`);
      assert.ok(
        meanProgress > 10 && meanProgress < 90,
        `${id} mean leaf progress should sit mid-project (got ${meanProgress.toFixed(1)}%)`,
      );
    }
  });

  it("output.exportSvg supports compactGrid for readable 4-column embedded dashboard plots", async () => {
    const preset = resolveProjectPreset("preset-studio-interior");
    assert.ok("build" in preset);
    const { sheets } = preset.build({ start: "2026-06-01" });
    useSheetStore.getState().setSheet(sheets[1]!);

    const res = await conductor.dispatch("output.exportSvg", { page: 1, compactGrid: true });
    assert.equal(res.ok, true);
    const payload = res.result as { documents?: string[]; error?: string };
    assert.ok(payload.documents && payload.documents.length === 1);
    const svg = payload.documents[0]!;
    assert.ok(svg.startsWith("<svg "));
    assert.ok(svg.includes("Duration") && svg.includes("Start") && svg.includes("Finish"));
    assert.ok(!svg.includes("Scheduling"), "compactGrid should exclude secondary wide columns like Scheduling");
  });
});
