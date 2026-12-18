import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { findSystemColumn } from "../../model";
import { demoSheet } from "../../model/factory";
import { MOODBOARD_BACKGROUNDS, MoodboardSwatchSchema } from "../../model/moodboard";
import { BUILTIN_NAMED_STYLES } from "../../model/namedStyle";
import { executiveSummaryStarterDraft } from "../../model/dashboard";
import { summarise } from "../../model/reportRun";
import { STUDIO_VISUAL_THEMES, applyStudioThemeToSheet } from "../../model/studioThemes";
import { resolveProjectPreset } from "../../model/projectPresets";
import { makeValueReader } from "../../model/formatting";
import { widgetData } from "../../engine/dashboard";
import { scheduleSheet } from "../../engine/bridge";
import { qualityChecksFor } from "../../engine/schedule/qualityFor";
import { qualityScore } from "../../engine/schedule/quality";
import { usePresentationDeckStore } from "../../state/presentationDeckStore";
import { useStudioModeStore } from "../../state/studioModeStore";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../actions";
import "./viewFilterGroupActions";

describe("Studio polish V3 & presentation enhancements", () => {
  it("useStudioModeStore toggles compactToolbar and focusMode", () => {
    const store = useStudioModeStore.getState();
    store.setCompactToolbar(false);
    store.setFocusMode(false);
    assert.equal(useStudioModeStore.getState().compactToolbar, false);
    assert.equal(useStudioModeStore.getState().focusMode, false);

    store.toggleCompactToolbar();
    store.toggleFocusMode();
    assert.equal(useStudioModeStore.getState().compactToolbar, true);
    assert.equal(useStudioModeStore.getState().focusMode, true);

    store.setCompactToolbar(false);
    store.setFocusMode(false);
  });

  it("STUDIO_VISUAL_THEMES and Studio named styles apply cohesive formatting", () => {
    assert.ok(STUDIO_VISUAL_THEMES.length >= 5);
    assert.ok(BUILTIN_NAMED_STYLES.some((s) => s.category === "Studio"));

    const sheet = demoSheet();
    const derived = scheduleSheet(sheet);
    const overrides = applyStudioThemeToSheet(sheet, "architectural-slate", derived);
    assert.ok(Object.keys(overrides).length > 0);
    assert.ok(Object.values(overrides).some((fmt) => fmt.barFill));

    // Applying a second theme switches overrides to the new palette cleanly.
    const nextOverrides = applyStudioThemeToSheet(sheet, "sage-terracotta", derived);
    assert.ok(Object.keys(nextOverrides).length > 0);
    assert.notDeepEqual(overrides, nextOverrides);
  });

  it("view.presentDeck activates and steps the presentation deck", async () => {
    useSheetStore.getState().setSheet(demoSheet());
    usePresentationDeckStore.getState().stop();

    const r1 = await conductor.dispatch("view.presentDeck", { on: true, startAt: 1 });
    assert.equal(r1.ok, true);
    assert.equal(usePresentationDeckStore.getState().active, true);
    assert.equal(usePresentationDeckStore.getState().slideIndex, 1);

    usePresentationDeckStore.getState().next();
    assert.equal(usePresentationDeckStore.getState().slideIndex, 2);

    usePresentationDeckStore.getState().prev();
    assert.equal(usePresentationDeckStore.getState().slideIndex, 1);

    const r2 = await conductor.dispatch("view.presentDeck", { on: false });
    assert.equal(r2.ok, true);
    assert.equal(usePresentationDeckStore.getState().active, false);
  });

  it("MOODBOARD_BACKGROUNDS includes paper & linen and swatch schema allows textureUrl & width", () => {
    assert.ok(MOODBOARD_BACKGROUNDS.includes("paper"));
    assert.ok(MOODBOARD_BACKGROUNDS.includes("linen"));

    const parsed = MoodboardSwatchSchema.parse({
      id: "mbs_stone",
      label: "Travertine Limestone Honed",
      hex: "#D6CFC2",
      spec: "1200x600mm Matte Honed",
      textureUrl: "data:image/png;base64,iVBORw0KGgo=",
      width: 240,
      x: 40,
      y: 60,
    });
    assert.equal(parsed.width, 240);
    assert.equal(parsed.textureUrl, "data:image/png;base64,iVBORw0KGgo=");
  });

  it("pickCategoryCol skips hidden system dropdowns and Duration metric sums real days", () => {
    const preset = resolveProjectPreset("preset-design-schedule");
    assert.ok("build" in preset);
    const { sheets } = preset.build({ start: "2026-06-01" });
    const sheet = sheets[0]!;
    const discCol = sheet.columns.find((c) => c.name === "Discipline");
    assert.ok(discCol && (discCol.width ?? 0) >= 145);

    const starter = executiveSummaryStarterDraft(sheet, []);
    const chartWidget = starter.widgets.find((w) => w.kind === "chart") as { category?: string } | undefined;
    assert.ok(chartWidget);
    assert.notEqual(chartWidget?.category, "Duration type");
    assert.ok(["Phase", "Status", "Discipline"].includes(chartWidget?.category ?? ""));

    const durCol = findSystemColumn(sheet.columns, "duration");
    assert.ok(durCol);
    assert.equal(summarise("sum", durCol, ["15d", "5d", "40h"]), "25d");

    const derived = scheduleSheet(sheet);
    const checks = qualityChecksFor(sheet, derived, { highDays: 20, tolerancePercent: 5, checksSkipped: [] });
    const qScore = checks ? qualityScore(checks) : null;
    const summary =
      checks && qScore
        ? {
            passed: qScore.passed,
            failed: qScore.failed,
            notApplicable: qScore.notApplicable,
            checks: checks.map((c) => ({ name: `${c.ref} ${c.name}`, status: c.status })),
          }
        : null;

    const metric = widgetData(
      {
        id: "w_dur" as never,
        kind: "metric",
        title: "Duration",
        span: 1,
        column: durCol.name,
        fn: "sum",
        source: { reportId: null },
        good: null,
        bad: null,
      },
      {
        sheet,
        read: makeValueReader(sheet.columns, sheet.rows, derived, null),
        sheets: [sheet],
        quality: summary,
        sCurve: () => null,
        resourceLoad: () => ({ blocked: "unused" }),
        viewIds: [],
      },
    );
    assert.equal(metric.kind, "metric");
    if (metric.kind === "metric") {
      assert.ok((metric.raw ?? 0) > 0, `expected positive raw duration days, got ${metric.raw}`);
      assert.match(metric.value, /d$/);
    }
  });
});
