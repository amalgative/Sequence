import { localToday, selectedRowRange, store } from "./handlerHelpers";
import { findSystemColumn, newId, type ColumnId, type RowId } from "../../model";
import { AssignmentSchema } from "../../model/assignment";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { addLinkWrite, removeLinkWrite } from "../../model/linkEdit";
import { moveBars, nudgeBar, resizeBar } from "../../model/barNudgeSurface";
import { scenariosSheet } from "../../store/sheetStore";
import { roomScenarioOf } from "../../store/sheetStore";
import { scenarioThreadId } from "../../model/scenarioShare";
import { useCommentsStore } from "../../state/commentsStore";
import { isResolved, repliesTo, threadRoots } from "../../model/comment";
import { useNoticeStore } from "../../state/noticeStore";
import { planMarkComplete, planMarkNotStarted } from "../../engine/progressMark";
import { useSettingsStore } from "../../state/settingsStore";
import { planSplitAt, planSplitDays, planUnsplit, type SplitPlan } from "../../engine/splitEdit";
import { planClearHammock, planSetHammock, type HammockPlan } from "../../engine/hammockEdit";
import { planLinkChain, planUnlinkAmong } from "../../model/linkChain";
import { selectedInDisplayOrder } from "../../store/displayOrder";
import type * as _AT from "../actions/taskEditActions";

function applyProgressPlan(plan: ReturnType<typeof planMarkComplete>) {
  if ("error" in plan) return plan;
  if (plan.writes.length) store().setCells(plan.writes as never);
  return {
    changed: plan.changed.length,
    unchanged: plan.unchanged.length,
    locked: plan.locked.length,
    summaries: plan.summaries.length,
    rows: plan.changed,
    asOf: plan.asOf,
    asOfSource: plan.asOfSource,
  };
}
function splitRowName(rowId: string): string {
  const { sheet } = store();
  const v = sheet.rows.find((r) => r.id === rowId)?.cells[sheet.columns[0]?.id ?? ""];
  return v === undefined || v === null ? "" : String(v);
}
function applySplitPlan(plan: SplitPlan, rowId: string) {
  if ("error" in plan) return plan;
  const before = store().sheet;
  store().setCell(plan.rowId as RowId, plan.columnId as ColumnId, plan.value as never);
  // ⚠ Measured, as `applyLinkWrite` does: a LOCKED row is left alone and the sheet is unchanged.
  if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to split it." };
  const task = store().derived?.tasks.get(rowId);
  return { row: rowId, splits: plan.value, said: plan.text, ...(task ? { start: task.start, finish: task.finish } : {}) };
}
function applyHammockPlan(plan: HammockPlan, rowId: string) {
  if ("error" in plan) return plan;
  const before = store().sheet;
  store().setCell(plan.rowId as RowId, plan.columnId as ColumnId, plan.value as never);
  if (store().sheet === before) {
    return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to update its hammock." };
  }
  const task = store().derived?.tasks.get(rowId);
  if (plan.hammock === null) {
    return { row: rowId, cleared: true, said: plan.text };
  }
  return {
    row: rowId,
    hammock: plan.hammock,
    said: plan.text,
    ...(task ? { start: task.start, finish: task.finish, ...(task.spanDays !== undefined ? { spanDays: task.spanDays } : {}) } : {}),
  };
}
function applyLinkWrite(w: ReturnType<typeof addLinkWrite>): { error: string } | null {
  if ("error" in w) return w;
  const before = store().sheet;
  store().setCell(w.rowId as RowId, w.columnId as ColumnId, w.value as never);
  // ⚠ Measured: `setCell` leaves a LOCKED row alone and returns the same sheet. Reporting a link
  // that was never written would be a lie the person only finds when the schedule disagrees.
  if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to change its links." };
  return null;
}
function movedResult(out: ReturnType<typeof moveBars>, rows: readonly string[]) {
  if (out.moved) return { moved: true, rows: [...rows], said: out.text };
  return out.shown ? { moved: false, rows: [...rows], said: out.text } : { moved: false, error: out.text };
}
function selectedShown(): string[] {
  const { selection, sheet } = store();
  return selectedInDisplayOrder(selection, sheet);
}
function commitLinkPlan(writes: { rowId: string; columnId: string; value: string[] }[], text: string): void {
  store().setCells(writes as never);
  useNoticeStore.getState().show(text, { tone: "info", undoAfter: store().sheet });
}
const findAnyScenarioInComments = (idOrName: string) => {
  const all = scenariosSheet(store()).scenarios;
  return all.find((x) => x.id === idOrName) ?? all.find((x) => x.name === idOrName) ?? null;
};
function commentCsvCell(v: string): string {
  const s = String(v ?? "");
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[,"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const h_row_markComplete: (args: _AT.P_row_markComplete) => unknown = ({ rowIds, today }) => {
    const s = store();
    const ids = rowIds ?? selectedRowRange();
    return applyProgressPlan(planMarkComplete(s.sheet, s.derived, ids, today ?? localToday()));
  };
export const h_row_markNotStarted: (args: _AT.P_row_markNotStarted) => unknown = ({ rowIds, today }) => {
    const s = store();
    const ids = rowIds ?? selectedRowRange();
    return applyProgressPlan(planMarkNotStarted(s.sheet, s.derived, ids, today ?? localToday()));
  };
export const h_row_split: (args: _AT.P_row_split) => unknown = ({ row, at, days }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planSplitAt(s.sheet, s.derived, String(id), at, days, splitRowName(String(id))), String(id));
  };
export const h_row_unsplit: (args: _AT.P_row_unsplit) => unknown = ({ row, index }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planUnsplit(s.sheet, s.derived, String(id), index, splitRowName(String(id))), String(id));
  };
export const h_row_setSplit: (args: _AT.P_row_setSplit) => unknown = ({ row, index, days }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planSplitDays(s.sheet, s.derived, String(id), index, days, splitRowName(String(id))), String(id));
  };
export const h_row_setHammock: (args: _AT.P_row_setHammock) => unknown = ({ row, startRow, startEnd, finishRow, finishEnd }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a row first." };
    const s = store();
    return applyHammockPlan(
      planSetHammock(s.sheet, String(id), startRow, startEnd, finishRow, finishEnd, splitRowName(String(id))),
      String(id),
    );
  };
export const h_row_clearHammock: (args: _AT.P_row_clearHammock) => unknown = ({ row }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a hammock row first." };
    const s = store();
    return applyHammockPlan(planClearHammock(s.sheet, String(id), splitRowName(String(id))), String(id));
  };
export const h_row_link: (args: _AT.P_row_link) => unknown = ({ from, to, type, lagDays }) => {
    const refused = applyLinkWrite(addLinkWrite(store().sheet, from, to, type, lagDays));
    if (refused) return refused;
    return { linked: true, from, to, type, lagDays };
  };
export const h_row_unlink: (args: _AT.P_row_unlink) => unknown = ({ from, to }) => {
    const refused = applyLinkWrite(removeLinkWrite(store().sheet, from, to));
    if (refused) return refused;
    return { unlinked: true, from, to };
  };
export const h_row_nudge: (args: _AT.P_row_nudge) => unknown = ({ days, rowId }) => {
    // ⚠ Several rows selected and none named: the whole selection moves — the menu's *Move a day
    // later* means the bars you have selected, as the timeline's key does.
    if (!rowId) {
      const selected = selectedRowRange();
      if (selected.length > 1) return movedResult(moveBars(selected, days), selected);
    }
    const id = rowId ?? store().selection.rowId;
    if (!id) return { error: "Select a row first." };
    const out = nudgeBar(String(id), days);
    // ⚠ A stopped move that still wrote something is NOT an error — it moved, as far as it could.
    // ⚠⚠ A refusal the app's notice has ALREADY said is returned as `said`, not `error`: the menu
    // bar and the palette print an `error` as well, and the reason appeared twice (2026-10-03). An
    // agent reads `moved: false` and `said` all the same.
    if (out.moved) return { moved: true, row: id, said: out.text };
    return out.shown ? { moved: false, row: id, said: out.text } : { moved: false, error: out.text };
  };
export const h_row_resize: (args: _AT.P_row_resize) => unknown = ({ days, rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { error: "Select a task first." };
    const out = resizeBar(String(id), days);
    if (out.moved) return { changed: true, row: id, said: out.text };
    return out.shown ? { changed: false, row: id, said: out.text } : { changed: false, error: out.text };
  };
export const h_rows_move: (args: _AT.P_rows_move) => unknown = ({ days, rows }) => {
    const ids = rows ?? selectedRowRange();
    if (ids.length === 0) return { error: "Select the rows to move first." };
    return movedResult(moveBars(ids, days), ids);
  };
export const h_rows_link: (args: _AT.P_rows_link) => unknown = ({ rows, type, lagDays }) => {
    const plan = planLinkChain(store().sheet, rows ?? selectedShown(), type, lagDays);
    if ("error" in plan) return plan;
    commitLinkPlan(plan.writes, plan.text);
    return {
      linked: plan.linked.length,
      tasks: plan.tasks,
      links: plan.linked,
      alreadyLinked: plan.alreadyLinked,
      summariesLeftOut: plan.summaries,
      lockedSkipped: plan.locked.map((p) => p.to),
      type,
      lagDays,
      said: plan.text,
    };
  };
export const h_rows_unlink: (args: _AT.P_rows_unlink) => unknown = ({ rows }) => {
    const plan = planUnlinkAmong(store().sheet, rows ?? selectedShown());
    if ("error" in plan) return plan;
    commitLinkPlan(plan.writes, plan.text);
    return { unlinked: plan.unlinked.length, links: plan.unlinked, lockedKept: plan.locked, said: plan.text };
  };
export const h_comment_list: (args: _AT.P_comment_list) => unknown = ({ rowId, scenarioId, all }) => {
    const comments = useCommentsStore.getState().comments;
    const scenario = scenarioId ? findAnyScenarioInComments(scenarioId) : null;
    if (scenarioId && !scenario) return { error: `No scenario called "${scenarioId}".` };
    const key = scenario ? scenarioThreadId(scenario.id, rowId ?? null) : (rowId ?? null);
    const roots = all
      ? comments.filter((c) => c.parentId === null).sort((a, b) => a.at - b.at)
      : threadRoots(comments, key);
    return {
      // ⚠ Says WHICH thread was read, so an omitted `rowId` cannot be mistaken
      // for "everything" by a caller that expected it to mean that.
      scope: all
        ? "all"
        : scenario
          ? `scenario “${scenario.name}”${rowId ? `, task ${rowId}` : ""}`
          : rowId
            ? `row ${rowId}`
            : "the sheet-level conversation",
      threads: roots.map((root) => ({
        id: root.id,
        rowId: root.rowId,
        author: root.author,
        at: root.at,
        body: root.deletedAt ? null : root.body,
        deleted: root.deletedAt !== null,
        // ⚠ `isResolved`, not the expression: §13.1's rule is "a thread is
        // resolved when its ROOT is, not when every reply is", and the inline
        // version was right only because this variable happens to be named
        // `root`. The rule and its reason live in `model/comment.ts`.
        resolved: isResolved(root),
        resolvedBy: root.resolvedBy,
        replies: repliesTo(comments, root.id).map((r) => ({
          id: r.id,
          author: r.author,
          at: r.at,
          body: r.deletedAt ? null : r.body,
          deleted: r.deletedAt !== null,
        })),
      })),
    };
  };
export const h_comment_add: (args: _AT.P_comment_add) => unknown = ({ rowId, scenarioId, parentId, body, at, author }) => {
    if (scenarioId !== undefined) {
      const who = author ?? useSettingsStore.getState().settings.collab.identity;
      if (!who) return { posted: false, reason: "No identity is set, and a comment must be attributable." };
      const scenario = findAnyScenarioInComments(scenarioId);
      if (!scenario) return { posted: false, reason: `No scenario called "${scenarioId}".` };
      const s = store();
      if (!(scenario.id in s.scenarioShares) && !roomScenarioOf(s, scenario.id)) {
        return { posted: false, reason: `“${scenario.name}” is not shared with the room, so there is nobody to discuss it with. Share it first (schedule.scenario.share).` };
      }
      if (rowId && !scenario.rows.some((r) => r.id === rowId)) return { posted: false, reason: `No task ${rowId} in “${scenario.name}”.` };
      const created = useCommentsStore.getState().add({
        rowId: scenarioThreadId(scenario.id, rowId ?? null),
        parentId: parentId ?? null,
        author: who,
        body,
        at,
        sheetId: null,
      });
      return { posted: true, id: created.id, scope: `scenario “${scenario.name}”${rowId ? `, task ${rowId}` : ""}` };
    }
    const actor = author ?? useSettingsStore.getState().settings.collab.identity;
    /**
     * ⚠ Refused rather than posted anonymously. `RowComments` makes the same
     * choice and says why: acting as an empty string would make every
     * unidentified person the same author and able to edit each other's
     * comments — and §13.1's mention grants are attributed to the commenter.
     */
    if (!actor) {
      return { posted: false, reason: "No identity is set, and a comment must be attributable." };
    }

    const target = rowId ?? null;
    if (target !== null && !store().sheet.rows.some((r) => r.id === target)) {
      return { posted: false, reason: `No row ${target} on this sheet.` };
    }

    const created = useCommentsStore.getState().add({
      rowId: target,
      parentId: parentId ?? null,
      author: actor,
      body,
      at,
      // ⚠ Handed over rather than reached for: `commentsStore` reading
      // `store/sheetStore` for this one id was half of §5's last layer cycle,
      // and this is the surface that legitimately holds both.
      sheetId: String(store().sheet.id),
    });
    return {
      posted: true,
      id: created.id,
      // ⚠ Echoed so a caller that omitted `rowId` can see it landed on the
      // sheet-level thread rather than silently on a row.
      scope: target === null ? "the sheet-level conversation" : `row ${target}`,
    };
  };
export const h_comment_resolve: (args: _AT.P_comment_resolve) => unknown = ({ id, resolved, at, actor }) => {
    const who = actor ?? useSettingsStore.getState().settings.collab.identity;
    if (!who) return { resolved: false, reason: "No identity is set." };

    const comment = useCommentsStore.getState().comments.find((c) => c.id === id);
    if (!comment) return { resolved: false, reason: `No comment with id ${id}.` };
    // ⚠ `model/comment.ts` states the rule; enforcing it here keeps an agent
    // from creating a state the UI has no way to render.
    if (comment.parentId !== null) {
      return { resolved: false, reason: "Resolve the thread's root, not a reply." };
    }

    useCommentsStore.getState().resolve(id, who, resolved, at);
    return { resolved: true, id, nowResolved: resolved };
  };
export const h_comment_exportCsv: (args: _AT.P_comment_exportCsv) => unknown = ({ rowId, search, author, includeResolved }) => {
    const s = store();
    const comments = useCommentsStore.getState().comments;
    const byId = new Map<string, (typeof comments)[number]>(comments.map((c) => [String(c.id), c]));
    const nameCol = s.sheet.columns[0]?.id;
    const rowLabelById = new Map<string, string>(
      s.sheet.rows.map((r, idx) => [
        String(r.id),
        `Row ${idx + 1}: ${String((nameCol ? r.cells[nameCol] : "") ?? "").trim() || "(unnamed)"}`,
      ]),
    );
    const q = (search ?? "").trim().toLowerCase();
    const wantAuthor = (author ?? "").trim();

    const filtered = comments
      .filter((c) => c.deletedAt === null)
      .filter((c) => {
        if (rowId !== undefined && c.rowId !== rowId) return false;
        const root = c.parentId ? byId.get(c.parentId) ?? c : c;
        if (!includeResolved && isResolved(root)) return false;
        if (wantAuthor && c.author !== wantAuthor) return false;
        if (q) {
          const rowText = c.rowId ? (rowLabelById.get(c.rowId) ?? c.rowId) : "Sheet conversation";
          const hay = `${c.body} ${c.author} ${rowText}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.at - b.at);

    const lines: string[] = [
      ["ID", "Scope", "Row", "Author", "Created At", "Status", "Parent ID", "Body"].map(commentCsvCell).join(","),
    ];
    for (const c of filtered) {
      const root = c.parentId ? byId.get(c.parentId) ?? c : c;
      const scope = c.rowId ? "Row" : "Sheet";
      const rowText = c.rowId ? (rowLabelById.get(c.rowId) ?? c.rowId) : "";
      const created = new Date(c.at).toISOString();
      const status = isResolved(root) ? "Resolved" : "Open";
      lines.push(
        [c.id, scope, rowText, c.author, created, status, c.parentId ?? "", c.body]
          .map(commentCsvCell)
          .join(","),
      );
    }
    return {
      name: s.sheet.name || "comments",
      count: filtered.length,
      csv: lines.join("\r\n"),
    };
  };
export const h_row_bulkEdit: (args: _AT.P_row_bulkEdit) => unknown = ({
    rowIds,
    percentComplete,
    shiftDays,
    columnId,
    value,
    resourceId,
  }: {
    rowIds: string[];
    percentComplete?: number;
    shiftDays?: number;
    columnId?: string;
    value?: string | number | boolean | null;
    resourceId?: string;
  }) => {
    const s = store();
    const rowSet = new Set(s.sheet.rows.map((r) => String(r.id)));
    const validRowIds = rowIds.filter((id) => rowSet.has(id));
    if (validRowIds.length === 0) return { error: "None of the requested rows exist on this sheet." };

    const fields: string[] = [];
    const writes: { rowId: RowId; columnId: ColumnId; value: string | number | boolean | null }[] = [];

    if (typeof percentComplete === "number") {
      const pctCol = findSystemColumn(s.sheet.columns, "percentCompletePhysical");
      if (!pctCol) return { error: "This sheet has no writable % Physical column." };
      const fraction = Math.round((percentComplete / 100) * 1000) / 1000;
      for (const rId of validRowIds) {
        writes.push({ rowId: rId as RowId, columnId: pctCol.id, value: fraction });
      }
      fields.push("% Complete");
    }

    if (columnId !== undefined) {
      const targetCol = s.sheet.columns.find((c) => c.id === columnId);
      if (!targetCol) return { error: `No column ${columnId} on this sheet.` };
      for (const rId of validRowIds) {
        writes.push({ rowId: rId as RowId, columnId: targetCol.id, value: value ?? null });
      }
      fields.push(targetCol.name);
    }

    if (writes.length > 0) {
      s.setCells(writes as never);
    }

    if (typeof shiftDays === "number" && shiftDays !== 0) {
      moveBars(validRowIds, shiftDays);
      fields.push(`shifted ${shiftDays > 0 ? `+${shiftDays}` : shiftDays}d`);
    }

    if (resourceId) {
      const res = useResourcePoolStore.getState().pool.find((p) => p.id === resourceId);
      if (!res) return { error: `No resource ${resourceId} in workspace pool.` };
      if (!store().sheet.resourcingEnabled) {
        return { error: "Resourcing is turned off on this project. Enable it in Resources first." };
      }
      for (const rId of validRowIds) {
        const existing = store().sheet.assignments[rId as RowId] ?? [];
        if (existing.some((a) => a.resourceId === resourceId)) continue;
        store().assign(
          rId as RowId,
          AssignmentSchema.parse({ id: newId("assignment"), resourceId }),
        );
      }
      fields.push(`assigned ${res.name}`);
    }

    if (fields.length === 0) {
      return { error: "Choose at least one bulk edit change (progress, shift days, column value, or resource)." };
    }
    return { updatedRows: validRowIds.length, fields };
  };
