import { selectedRowRange, store } from "./handlerHelpers";
import { qualityCompleted } from "../automation";
import { CONSTRAINT_LABELS, type RowId } from "../../model";
import { CHECKLIST_TEMPLATES, addChecklistItem, applyChecklistTemplate, removeChecklistItem, toggleChecklistItem } from "../../model/checklist";
import { findSystemColumn } from "../../model/column";
import { applyLevelling, evaluateLevellingSelection, proposeLevelling, type LevellingOptions } from "../../engine/levelling";
import { useLevellingReviewStore } from "../../state/levellingReviewStore";
import { explainPausesFor } from "../../engine/schedule/explainPauses";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useNoticeStore } from "../../state/noticeStore";
import { duplicateSentence } from "../../model/duplicateRows";
import { qualityScore } from "../../engine/schedule/quality";
import { qualityChecksFor } from "../../engine/schedule/qualityFor";
import { proposeDataDate } from "../../engine/proposal";
import { useSettingsStore } from "../../state/settingsStore";
import { bytesToBase64 } from "../../sync/publish";
import type * as _AT from "../actions/editScheduleActions";

type LevelOptionParams = {
  withinFloatOnly?: boolean;
  resourceIds?: string[];
  rowIds?: string[];
  priorityColumnId?: string;
  windowFrom?: string;
  windowTo?: string;
};
function levellingOptionsOf(p: LevelOptionParams): LevellingOptions {
  return {
    withinFloatOnly: p.withinFloatOnly,
    resourceIds: p.resourceIds,
    rowIds: p.rowIds,
    priorityColumnId: p.priorityColumnId,
    window: p.windowFrom && p.windowTo ? { from: p.windowFrom, to: p.windowTo } : undefined,
  };
}
function levellingScope(): { scenarioId: string | null; scope: string } {
  const s = store();
  const id = s.scenarioEdit?.scenarioId ?? null;
  const scenario = id ? s.sheet.scenarios.find((x) => x.id === id) : undefined;
  return id
    ? { scenarioId: id, scope: `scenario “${scenario?.name ?? id}” — the live schedule is not touched` }
    : { scenarioId: null, scope: "the live schedule" };
}
function levellingProposalFor(p: LevelOptionParams) {
  const s = store();
  const pool = useResourcePoolStore.getState().pool;
  return proposeLevelling(s.sheet, s.sheet.assignments, pool, levellingOptionsOf(p));
}
function applyLevellingNow(p: LevelOptionParams, accept: string[], basis?: string) {
  const s = store();
  const pool = useResourcePoolStore.getState().pool;
  const options = levellingOptionsOf(p);
  const proposal = proposeLevelling(s.sheet, s.sheet.assignments, pool, options);
  if (proposal.blocked) return { applied: false, ...proposal };
  if (basis !== undefined && basis !== proposal.basis) {
    return {
      applied: false,
      error: "The schedule has changed since that proposal was made, so its moves are not the ones on offer now. Propose again and review the new moves.",
      basis: proposal.basis,
    };
  }
  const proposed = new Set(proposal.moves.map((m) => m.rowId));
  const strangers = accept.filter((id) => !proposed.has(id));
  if (basis !== undefined && strangers.length) {
    return { applied: false, error: `Not moves of this proposal: ${strangers.join(", ")}. Accept only row ids from its moves.` };
  }
  if (!accept.some((id) => proposed.has(id))) {
    return { applied: false, ...proposal, error: "None of those rows is a move of this proposal, so nothing was applied." };
  }
  const selection = evaluateLevellingSelection(s.sheet, s.sheet.assignments, pool, proposal, accept, options);
  s.setSheet(applyLevelling(s.sheet, proposal.moves, accept));
  const applied = proposal.moves.filter((m) => accept.includes(m.rowId));
  return {
    applied: true,
    ...proposal,
    moves: applied,
    projectFinish: selection.projectFinish,
    unresolved: selection.remaining,
    ...levellingScope(),
  };
}

export const h_edit_undo = () => {
    store().undo();
    return null;
  };
export const h_edit_redo = () => {
    store().redo();
    return null;
  };
export const h_row_insert: (args: _AT.P_row_insert) => unknown = ({ afterRowId, position }) => ({
    rowId: store().addRow((afterRowId ?? store().selection.rowId ?? undefined) as never, position),
  });
export const h_row_delete: (args: _AT.P_row_delete) => unknown = ({ rowIds }) => {
    const ids = rowIds ?? (store().selection.rowId ? [store().selection.rowId as string] : []);
    if (ids.length) store().deleteRows(ids as never);
    return { deleted: ids.length };
  };
export const h_row_indent: (args: _AT.P_row_indent) => unknown = ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().indent(id as never);
    return null;
  };
export const h_row_outdent: (args: _AT.P_row_outdent) => unknown = ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().outdent(id as never);
    return null;
  };
export const h_row_move: (args: _AT.P_row_move) => unknown = ({ rowId, beforeRowId, afterRowId, endOfRowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return null;
    const target =
      beforeRowId !== undefined
        ? { before: beforeRowId }
        : afterRowId !== undefined
          ? { after: afterRowId }
          : { endOf: endOfRowId ?? null };
    store().moveRowTo(id as never, target as never);
    return null;
  };
export const h_row_moveUp: (args: _AT.P_row_moveUp) => unknown = ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().moveRow(id as never, -1);
    return null;
  };
export const h_row_moveDown: (args: _AT.P_row_moveDown) => unknown = ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().moveRow(id as never, 1);
    return null;
  };
export const h_rows_duplicate: (args: _AT.P_rows_duplicate) => unknown = ({ rows }) => {
    const ids = rows ?? selectedRowRange();
    const unknown = ids.find((id: string) => !store().sheet.rows.some((r) => r.id === id));
    if (unknown) return { error: `No row ${unknown} on this sheet.` };
    const plan = store().duplicateRows(ids as RowId[]);
    if (!plan) return { error: "Select the rows to duplicate first." };
    const said = duplicateSentence(plan);
    useNoticeStore.getState().show(said, { undoAfter: store().sheet });
    return {
      duplicated: plan.rows.length,
      rows: plan.rows.map((r) => r.id as string),
      linksCopied: plan.linksKept,
      linksLeftOff: plan.linksDropped,
      recurringTasks: Object.keys(plan.recurrences).length,
      occurrencesAsOrdinaryTasks: plan.occurrencesAsTasks,
      said,
    };
  };
export const h_schedule_read = () => {
    const { sheet, derived } = store();
    if (!derived) return { rows: [], warnings: ["This sheet has no schedule enabled."] };
    const nameCol = sheet.columns[0].id;
    return {
      projectStart: derived.projectStart,
      projectFinish: derived.projectFinish,
      warnings: derived.warnings,
      rows: sheet.rows.map((r, i) => {
        const d = derived.tasks.get(r.id);
        return {
          number: i + 1,
          name: String(r.cells[nameCol] ?? ""),
          start: d?.start,
          finish: d?.finish,
          totalFloat: d?.totalFloat,
          critical: d?.critical,
          status: d?.status,
        };
      }),
    };
  };
export const h_schedule_explain: (args: _AT.P_schedule_explain) => unknown = ({ rowId }) => {
    const { sheet, derived, selection } = store();
    const id = rowId ?? selection.rowId;
    const r = id ? derived?.tasks.get(id) : undefined;
    if (!r) return { error: "No such row, or it has no computed dates." };
    const nameCol = sheet.columns[0].id;
    const label = (rid: string) => {
      const n = sheet.rows.findIndex((x) => x.id === rid) + 1;
      return `${n}. ${String(sheet.rows[n - 1]?.cells[nameCol] ?? "")}`;
    };
    const e = r.explanation;
    return {
      start: r.start,
      finish: r.finish,
      totalFloat: r.totalFloat,
      freeFloat: r.freeFloat,
      critical: r.critical,
      drivenBy: e.drivingPredecessor
        ? `${label(e.drivingPredecessor.id)} (${e.drivingPredecessor.type})`
        : "Nothing — it starts as early as the project allows.",
      otherPredecessors: e.otherPredecessors.map((x) => `${label(x.id)} — ${x.slackDays}d slack`),
      constraint: e.bindingConstraint ?? null,
      calendar: e.calendar,
      nonWorkingDaysInSpan: e.nonWorkingDaysInSpan.length,
      manualConflict: e.manualConflict ?? null,
      progress: e.progress ?? null,
      pauses: explainPausesFor(sheet, id!, r),
    };
  };
export const h_schedule_checkQuality = () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    // ⚠ The ONE call — the Quality panel and §12.2's quality widget make the same one.
    const checks = qualityChecksFor(sheet, derived, useSettingsStore.getState().settings.quality)!;
    // §11.2 — "a schedule quality check completes" is a trigger. ⚠ Queued, not awaited: the check's
    // answer is the check's, and a rule it sets off lands in that rule's history.
    void qualityCompleted(checks);
    return { score: qualityScore(checks), checks };
  };
export const h_schedule_exportQualityCsv = async () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const checks = qualityChecksFor(sheet, derived, useSettingsStore.getState().settings.quality)!;
    const rowNumberOf = (id: string) => sheet.rows.findIndex((r) => r.id === id) + 1;
    const { qualityChecksToCsv } = await import("../../output/qualityReport");
    const csv = qualityChecksToCsv(sheet.name, checks, rowNumberOf);
    return { name: sheet.name, csv };
  };
export const h_schedule_exportQualityPdf = async () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const checks = qualityChecksFor(sheet, derived, useSettingsStore.getState().settings.quality)!;
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { qualityChecksToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/qualityReport"),
        import("../../output/pdf"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const rowNumberOf = (id: string) => sheet.rows.findIndex((r) => r.id === id) + 1;
    const pages = qualityChecksToPdfPages(sheet.name, checks, {
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
      rowNumberOf,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return { name: sheet.name, pages: pages.length, bytes: bytes.length, base64: bytesToBase64(bytes) };
  };
export const h_baseline_exportVarianceCsv: (args: _AT.P_baseline_exportVarianceCsv) => unknown = async ({ baselineId }) => {
    const { sheet, derived } = store();
    if (!sheet.baselines.length) return { error: "Take a baseline first to export variances." };
    const { baselineVarianceToCsv } = await import("../../output/baselineReport");
    const { csv, summary } = baselineVarianceToCsv(sheet, derived, baselineId);
    if (!summary.baselineId) return { error: "No active baseline selected to compare against." };
    return {
      name: sheet.name,
      baselineName: summary.baselineName,
      slipped: summary.slipped,
      rowCount: summary.baselined,
      csv,
    };
  };
export const h_baseline_exportVariancePdf: (args: _AT.P_baseline_exportVariancePdf) => unknown = async ({ baselineId }) => {
    const { sheet, derived } = store();
    if (!sheet.baselines.length) return { error: "Take a baseline first to export variances." };
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { baselineVarianceToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/baselineReport"),
        import("../../output/pdf"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const { pages, summary } = baselineVarianceToPdfPages(sheet, derived, {
      baselineId,
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    if (!summary.baselineId) return { error: "No active baseline selected to compare against." };
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return {
      name: sheet.name,
      baselineName: summary.baselineName,
      slipped: summary.slipped,
      pageCount: pages.length,
      pdfBase64: bytesToBase64(bytes),
    };
  };
export const h_schedule_takeBaseline: (args: _AT.P_schedule_takeBaseline) => unknown = ({ name, takenBy, takenAt }) => {
    if (store().scenarioEdit) {
      return {
        error: "A scenario is open for editing, and a baseline records the live schedule's dates. Return to the live schedule first (Schedule ▸ Scenarios ▸ Return to the live schedule).",
      };
    }
    store().takeBaseline(name, takenAt ?? new Date().toISOString(), takenBy);
    const list = store().sheet.baselines;
    const b = list[list.length - 1];
    return { id: b?.id, name: b?.name, rows: Object.keys(b?.rows ?? {}).length };
  };
export const h_schedule_listBaselines = () => {
    const { sheet } = store();
    return {
      primaryId: sheet.schedule.primaryBaselineId,
      baselines: sheet.baselines.map((b) => ({
        id: b.id,
        name: b.name,
        takenAt: b.takenAt,
        rows: Object.keys(b.rows).length,
        partial: b.partial,
      })),
    };
  };
export const h_schedule_setDataDate: (args: _AT.P_schedule_setDataDate) => unknown = ({ date, apply }) => {
    const s = store();
    const proposal = proposeDataDate(s.sheet, date);
    // ⚠ A blocked proposal is never applied, even with `apply: true`. Accepting
    // a diff that could not be computed would move dates nobody was shown.
    if (proposal.blocked) return { applied: false, ...proposal };
    if (!apply) return { applied: false, ...proposal };

    s.setSheet({ ...s.sheet, schedule: { ...s.sheet.schedule, dataDate: date } });
    return { applied: true, ...proposal };
  };
export const h_schedule_constraint: (args: _AT.P_schedule_constraint) => unknown = ({ type, date }) => {
    const s = store();
    if (!s.selection.rowId) return { error: "Select a row first." };
    const typeCol = findSystemColumn(s.sheet.columns, "constraint");
    const dateCol = findSystemColumn(s.sheet.columns, "constraintDate");
    if (!typeCol || !dateCol) {
      return { error: "This sheet has no schedule, so a constraint would mean nothing." };
    }
    const dateless = type === "asap" || type === "alap";
    // ⚠ Refused rather than defaulted to today. A constraint is a commitment to a
    // DATE somebody chose; inventing one would pin a row to an arbitrary day and
    // look like it worked.
    // ⚠ In words: this reaches a person through the menu, and it said "startNoEarlierThan needs a date".
    if (!dateless && !date) return { error: `${(CONSTRAINT_LABELS as Record<string, string>)[type] ?? type} needs a date (YYYY-MM-DD).` };
    s.setCells([
      { rowId: s.selection.rowId, columnId: typeCol.id, value: type },
      { rowId: s.selection.rowId, columnId: dateCol.id, value: dateless ? null : date },
    ] as never);
    return { row: s.selection.rowId, constraint: type, date: dateless ? null : date };
  };
export const h_schedule_deadline: (args: _AT.P_schedule_deadline) => unknown = ({ date }) => {
    const s = store();
    if (!s.selection.rowId) return { error: "Select a row first." };
    const col = findSystemColumn(s.sheet.columns, "deadline");
    // ⚠ Not an assertion — a sheet with the schedule off has no engine columns
    // at all (§1.2), and `reconcileSystemColumns` only repairs one that does.
    if (!col) return { error: "This sheet has no schedule, so a deadline would mean nothing." };
    s.setCell(s.selection.rowId, col.id, date === "" ? null : date);
    return { row: s.selection.rowId, deadline: date === "" ? null : date };
  };
export const h_schedule_levelPropose: (args: _AT.P_schedule_levelPropose) => unknown = ({ accept, ...p }) => {
    const s = store();
    const pool = useResourcePoolStore.getState().pool;
    const proposal = levellingProposalFor(p);
    const selection =
      accept && !proposal.blocked
        ? evaluateLevellingSelection(s.sheet, s.sheet.assignments, pool, proposal, accept, levellingOptionsOf(p))
        : undefined;
    return { applied: false, ...proposal, ...(selection ? { selection } : {}), ...levellingScope() };
  };
export const h_schedule_levelApply: (args: _AT.P_schedule_levelApply) => unknown = ({ accept, basis, ...p }) => applyLevellingNow(p, accept, basis);
export const h_schedule_level: (args: _AT.P_schedule_level) => unknown = ({ accept, ...p }) => {
    if (!accept?.length) {
      const proposal = levellingProposalFor(p);
      return { applied: false, ...proposal };
    }
    return applyLevellingNow(p, accept);
  };
export const h_schedule_levelReview: (args: _AT.P_schedule_levelReview) => unknown = ({ resource, selected, withinFloatOnly }) => {
    const s = store();
    if (!s.sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled, so there is nothing to level." };
    if (!s.sheet.resourcingEnabled) {
      return { error: "Resourcing is not enabled on this project, so there is nothing to level. Turn it on in the Resources panel." };
    }
    let resourceIds: string[] = [];
    if (resource) {
      const pool = useResourcePoolStore.getState().pool;
      const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
      if (!found) return { error: `No resource ${resource} in the pool. Call resource.pool to list them.` };
      resourceIds = [found.id];
    }
    let rowIds: string[] = [];
    if (selected) {
      rowIds = selectedRowRange();
      if (rowIds.length === 0) return { error: "Select the tasks to level first." };
    }
    useLevellingReviewStore.getState().show({
      resourceIds,
      rowIds,
      ...(withinFloatOnly === false ? { withinFloatOnly: false } : {}),
    });
    return { opened: "levelling review", resourceIds, rowIds, ...levellingScope() };
  };
export const h_row_checklist_list: (args: _AT.P_row_checklist_list) => unknown = ({ rowId }) => {
    const s = store();
    const id = rowId ?? s.selection.rowId;
    if (!id) return { error: "Select a row first." };
    const items = s.sheet.checklists?.[id] ?? [];
    return { rowId: id, items };
  };
export const h_row_checklist_add: (args: _AT.P_row_checklist_add) => unknown = ({ rowId, text }) => {
    const s = store();
    const id = (rowId ?? s.selection.rowId) as RowId | null;
    if (!id || !s.sheet.rows.some((r) => r.id === id)) return { error: "Row not found." };
    const next = addChecklistItem(s.sheet.checklists?.[id], text);
    s.setRowChecklist(id, next);
    return { rowId: id, count: next.length, items: next };
  };
export const h_row_checklist_toggle: (args: _AT.P_row_checklist_toggle) => unknown = ({ rowId, itemId, done }) => {
    const s = store();
    const id = (rowId ?? s.selection.rowId) as RowId | null;
    if (!id || !s.sheet.rows.some((r) => r.id === id)) return { error: "Row not found." };
    const next = toggleChecklistItem(s.sheet.checklists?.[id], itemId, done);
    s.setRowChecklist(id, next);
    return { rowId: id, items: next };
  };
export const h_row_checklist_remove: (args: _AT.P_row_checklist_remove) => unknown = ({ rowId, itemId }) => {
    const s = store();
    const id = (rowId ?? s.selection.rowId) as RowId | null;
    if (!id || !s.sheet.rows.some((r) => r.id === id)) return { error: "Row not found." };
    const next = removeChecklistItem(s.sheet.checklists?.[id], itemId);
    s.setRowChecklist(id, next);
    return { rowId: id, count: next.length, items: next };
  };
export const h_row_checklist_applyTemplate: (args: _AT.P_row_checklist_applyTemplate) => unknown = ({ rowId, templateId }) => {
    const s = store();
    const id = (rowId ?? s.selection.rowId) as RowId | null;
    if (!id || !s.sheet.rows.some((r) => r.id === id)) return { error: "Row not found." };
    const tpl = CHECKLIST_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return { error: `Unknown checklist template "${templateId}".` };
    const before = s.sheet.checklists?.[id] ?? [];
    const next = applyChecklistTemplate(before, templateId);
    s.setRowChecklist(id, next);
    return {
      rowId: id,
      templateId,
      templateName: tpl.name,
      added: next.length - before.length,
      count: next.length,
      items: next,
    };
  };
