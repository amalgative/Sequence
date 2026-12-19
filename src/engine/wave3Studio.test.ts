import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { conductor } from "../conductor/actions";
import "../conductor/actions/moodboardActions";
import "../conductor/actions/projectActions";
import { newId } from "../model/ids";
import { useStudioModeStore } from "../state/studioModeStore";
import { useSheetStore } from "../store/sheetStore";
import {
  auditDesignBoardReadiness,
  draftPackCoverNarrative,
  generateDesignPhaseScheduleProposal,
} from "./aiStudioWorkflows";
import { portfolioToCsv, portfolioToMarkdown, summarizePortfolioProjects } from "./portfolio";

async function seedProject(preset = "preset-studio-interior") {
  const res = await conductor.dispatch("project.newFromPreset", {
    preset,
    start: "2026-06-01",
    replaceUnsaved: true,
  });
  assert.equal(res.ok, true);
  return useSheetStore.getState().sheets;
}

describe("Wave 3 — Touch Studio Mode, Multi-File Portfolio & AI Studio Workflows", () => {
  it("toggles Touch / iPad Studio Mode via store and conductor action", async () => {
    useStudioModeStore.getState().setTouchMode(false);
    assert.equal(useStudioModeStore.getState().touchMode, false);

    const on = await conductor.dispatch("view.toggleTouchMode", {});
    assert.equal(on.ok, true);
    assert.equal((on.result as { enabled: boolean }).enabled, true);
    assert.equal(useStudioModeStore.getState().touchMode, true);

    const off = await conductor.dispatch("view.toggleTouchMode", { enabled: false });
    assert.equal(off.ok, true);
    assert.equal(useStudioModeStore.getState().touchMode, false);
  });

  it("summarizes multi-file studio portfolio milestones, approvals, and cross-project resource load", async () => {
    const p1Sheets = await seedProject("preset-studio-interior");
    const st1 = useSheetStore.getState();
    const r0 = st1.sheet.rows[0]!.id;
    st1.setMoodboardLayout((prev) => ({
      ...prev,
      cards: {
        ...prev.cards,
        [r0]: { x: 40, y: 40, w: 220, h: 180, z: 1, frame: "card", approval: "approved", specKey: "01" },
      },
    }));
    const projA = { fileName: "CanalLibrary.amsq", sheets: useSheetStore.getState().sheets };

    const cTitle = newId("column");
    const cOwner = newId("column");
    const cDue = newId("column");
    const cDur = newId("column");
    const row1 = newId("row");
    const projB = {
      fileName: "DesertClinic.amsq",
      sheets: [
        {
          ...p1Sheets[0]!,
          id: newId("sheet"),
          name: "Desert Clinic",
          columns: [
            { id: cTitle, name: "Task", type: "text", width: 200, order: "a0" },
            { id: cOwner, name: "Owner", type: "text", width: 140, order: "a1" },
            { id: cDue, name: "Finish", type: "date", width: 120, order: "a2", system: "finish" },
            { id: cDur, name: "Duration", type: "text", width: 90, order: "a3", system: "duration" },
          ],
          rows: [
            { id: row1, order: "a0", cells: { [cTitle]: "60% DD Gate", [cOwner]: "Alex", [cDue]: "2026-08-15", [cDur]: "0d" } },
          ],
          moodboard: {
            background: "paper",
            snapToGrid: true,
            frames: [],
            swatches: [],
            cards: {
              [row1]: { x: 20, y: 20, w: 200, h: 180, z: 1, frame: "card", approval: "revise" },
            },
            shapes: [],
            connectors: [],
            pins: [],
            strokes: [],
          },
        } as never,
      ],
    };

    const summary = summarizePortfolioProjects([projA, projB]);
    assert.equal(summary.projectCount, 2);
    assert.ok(summary.totalMilestones >= 1);
    assert.ok(summary.approvals.approved >= 1);
    assert.ok(summary.approvals.revise >= 1);
    assert.ok(summary.resources.some((r) => r.resource === "Alex"));

    const md = portfolioToMarkdown(summary);
    assert.match(md, /Studio Portfolio Executive Summary/);
    assert.match(md, /60% DD Gate/);
    const csv = portfolioToCsv(summary);
    assert.match(csv, /Desert Clinic/);

    const act = await conductor.dispatch("portfolio.summarizeCurrent", {});
    assert.equal(act.ok, true);
    assert.match(String((act.result as { markdown: string }).markdown), /Studio Portfolio/);
  });

  it("generates AI studio phase schedules, Design Board audits, and pack cover narratives", async () => {
    await seedProject("preset-studio-interior");

    const proposal = generateDesignPhaseScheduleProposal("New Branch Library expansion, 28 weeks", "2026-07-01");
    assert.equal(proposal.estimatedWeeks, 28);
    assert.ok(proposal.tasks.some((t) => t.phase === "SD"));
    assert.ok(proposal.tasks.some((t) => t.phase === "CA"));
    assert.match(proposal.markdown, /Proposed SD → DD → CD → CA Schedule/);

    const previewRes = await conductor.dispatch("studio.proposePhaseSchedule", {
      brief: "Community Center renovation 20 weeks",
      startDate: "2026-09-01",
      apply: false,
    });
    assert.equal(previewRes.ok, true);
    assert.equal((previewRes.result as { applied: boolean }).applied, false);

    const beforeSheets = useSheetStore.getState().sheets.length;
    const applyRes = await conductor.dispatch("studio.proposePhaseSchedule", {
      brief: "Community Center renovation 20 weeks",
      startDate: "2026-09-01",
      apply: true,
    });
    assert.equal(applyRes.ok, true);
    assert.equal((applyRes.result as { applied: boolean }).applied, true);
    assert.equal(useSheetStore.getState().sheets.length, beforeSheets + 1);

    const st = useSheetStore.getState();
    const audit = auditDesignBoardReadiness(st.sheets, st.sheet);
    assert.ok(audit.readinessScore >= 0 && audit.readinessScore <= 100);
    assert.match(audit.markdown, /Design Board Readiness Audit/);

    const auditAct = await conductor.dispatch("studio.auditDesignBoard", {});
    assert.equal(auditAct.ok, true);

    const narrative = draftPackCoverNarrative(st.sheets, st.sheet, { firmName: "Sonoran Studio", date: "2026-12-18" });
    assert.match(narrative.markdown, /Sonoran Studio/);

    const narAct = await conductor.dispatch("studio.draftPackNarrative", { date: "2026-12-18" });
    assert.equal(narAct.ok, true);
    assert.match(String((narAct.result as { markdown: string }).markdown), /Client Review/);
  });
});
