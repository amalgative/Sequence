import { type SheetState } from "../sheetTypes";
import { gated, syncProjectSheets, recomputeFormulas } from "../sheetHelpers";
import { createKanbanSheet, createScheduleSheet } from "../../model/factory";
import { createChangeControlSheet } from "../../engine/changeControl";
import { createSovSheet } from "../../engine/scheduleOfValues";
import { SovSheetConfigSchema, findSystemColumn, newId, orderAtEnd, type CellValue, type Column, type Row, type Sheet } from "../../model";
import { isDerived, isDerivedColumn } from "../../model/column";
import { coerce, validate } from "../../model/coerce";
import { encodeLink } from "../../model/predecessorCell";
import { captureBaseline, type Baseline, type BaselineRowInput } from "../../model/baseline";
import { costOfFor } from "../../engine/cost";
import { scheduleProject } from "../../engine/bridge";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { evaluateApprovalOutcome, type WorkflowRequest } from "../../model/workflowRequest";
import type { DocumentLink, RecordDelayReviewItem, RecordDelayReviewStatus, RecordTimeFeedMode } from "../../model/interop";
import { useHistoryStore } from "../../state/historyStore";
import { useCommentsStore } from "../../state/commentsStore";
import { useSettingsStore } from "../../state/settingsStore";
import { type SheetGet, type SheetSet } from "./artifactsSlice";

type ProjectSlice = Pick<
  SheetState,
  | "addSheet"
  | "insertProjectSheet"
  | "addKanbanSheet"
  | "addChangeSheet"
  | "addSovSheet"
  | "updateSovConfig"
  | "applySovCells"
  | "setCellOnSheet"
  | "copyRowToSheet"
  | "addWorkflowRequest"
  | "respondUpdateRequest"
  | "respondApprovalRequest"
  | "setRecordTimeFeedMode"
  | "addDocumentLink"
  | "updateDocumentLink"
  | "removeDocumentLink"
  | "recordCalendarFeed"
  | "queueRecordDelays"
  | "updateRecordDelayStatus"
  | "switchSheet"
  | "renameSheet"
  | "duplicateSheet"
  | "reorderSheet"
  | "setSheetScheduleEnabled"
  | "deleteSheet"
  | "syncProjectScheduleConventions"
  | "takeProjectBaseline"
  | "setProjectSetting"
  | "clearProjectSetting"
  | "openProject"
>;

/** Multi-sheet project tabs, project-level setting overrides, and multi-sheet open actions. */
export function createProjectSlice(
  set: SheetSet,
  get: SheetGet,
  replacingDocument: (incoming: Sheet) => void,
  freshView: () => SheetState["view"],
  commit?: (fn: (sheet: Sheet) => Sheet) => void,
): ProjectSlice {
  return {
    addSheet: (name, scheduleEnabled = true, switchTo = true) => {
      if (switchTo) get().stopEditingScenario();
      const { sheet, sheets } = get();
      const label = name?.trim() || `Sheet ${sheets.length + 1}`;
      const base = createScheduleSheet(label);
      const created: Sheet = {
        ...base,
        scheduleEnabled,
        schedule: {
          ...base.schedule,
          projectStart: sheet.schedule.projectStart,
          dataDate: sheet.schedule.dataDate,
          projectCalendar: sheet.schedule.projectCalendar,
          hourPrecision: sheet.schedule.hourPrecision,
          criticalThresholdDays: sheet.schedule.criticalThresholdDays,
          outOfSequence: sheet.schedule.outOfSequence,
          progressBasis: sheet.schedule.progressBasis,
        },
      };
      const nextSheets = [...syncProjectSheets(sheets, sheet), created];
      if (switchTo) {
        replacingDocument(created);
        set({
          sheet: created,
          sheets: nextSheets,
          documentOpen: true,
          ...gated(created, null, nextSheets),
          formulas: recomputeFormulas(created, nextSheets),
          past: [],
          future: [],
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(sheet, get().derived, nextSheets),
          dirty: true,
        });
      }
      return created.id;
    },

    insertProjectSheet: (incoming, switchTo = false, afterSheetId) => {
      if (switchTo) get().stopEditingScenario();
      const { sheet, sheets } = get();
      const synced = syncProjectSheets(sheets, sheet);
      const created: Sheet = {
        ...incoming,
        schedule: {
          ...incoming.schedule,
          projectStart: incoming.schedule.projectStart || sheet.schedule.projectStart,
          dataDate: incoming.schedule.dataDate || sheet.schedule.dataDate,
          projectCalendar: incoming.schedule.projectCalendar ?? sheet.schedule.projectCalendar,
        },
      };
      const afterIdx = afterSheetId ? synced.findIndex((s) => s.id === afterSheetId) : -1;
      const nextSheets =
        afterIdx >= 0
          ? [...synced.slice(0, afterIdx + 1), created, ...synced.slice(afterIdx + 1)]
          : [...synced, created];
      if (switchTo) {
        replacingDocument(created);
        set({
          sheet: created,
          sheets: nextSheets,
          documentOpen: true,
          ...gated(created, null, nextSheets),
          formulas: recomputeFormulas(created, nextSheets),
          past: [],
          future: [],
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(sheet, get().derived, nextSheets),
          formulas: recomputeFormulas(sheet, nextSheets),
          dirty: true,
        });
      }
      return created.id;
    },

    addKanbanSheet: (name, switchTo = true) => {
      if (switchTo) get().stopEditingScenario();
      const { sheet, sheets } = get();
      const base = createKanbanSheet(name?.trim() || "Kanban Board");
      const created: Sheet = {
        ...base,
        schedule: {
          ...base.schedule,
          projectStart: sheet.schedule.projectStart,
          dataDate: sheet.schedule.dataDate,
        },
      };
      const nextSheets = [...syncProjectSheets(sheets, sheet), created];
      if (switchTo) {
        replacingDocument(created);
        set({
          sheet: created,
          sheets: nextSheets,
          documentOpen: true,
          ...gated(created, null, nextSheets),
          formulas: recomputeFormulas(created, nextSheets),
          past: [],
          future: [],
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(sheet, get().derived, nextSheets),
          dirty: true,
        });
      }
      return created.id;
    },

    addChangeSheet: (name, switchTo = true) => {
      if (switchTo) get().stopEditingScenario();
      const { sheet, sheets } = get();
      const base = createChangeControlSheet(name?.trim() || "Change Control");
      const created: Sheet = {
        ...base,
        schedule: {
          ...base.schedule,
          projectStart: sheet.schedule.projectStart,
          dataDate: sheet.schedule.dataDate,
        },
        cost: {
          ...sheet.cost,
        },
      };
      const nextSheets = [...syncProjectSheets(sheets, sheet), created];
      if (switchTo) {
        replacingDocument(created);
        set({
          sheet: created,
          sheets: nextSheets,
          documentOpen: true,
          ...gated(created, null, nextSheets),
          formulas: recomputeFormulas(created, nextSheets),
          past: [],
          future: [],
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(sheet, get().derived, nextSheets),
          dirty: true,
        });
      }
      return created.id;
    },

    addSovSheet: (opts = {}) => {
      const switchTo = opts.switchTo ?? true;
      if (switchTo) get().stopEditingScenario();
      const { sheet, sheets } = get();
      const base = createSovSheet(opts);
      const created: Sheet = {
        ...base,
        schedule: {
          ...base.schedule,
          projectStart: sheet.schedule.projectStart,
          dataDate: sheet.schedule.dataDate,
        },
        cost: {
          ...sheet.cost,
        },
      };
      const nextSheets = [...syncProjectSheets(sheets, sheet), created];
      if (switchTo) {
        replacingDocument(created);
        set({
          sheet: created,
          sheets: nextSheets,
          documentOpen: true,
          ...gated(created, null, nextSheets),
          formulas: recomputeFormulas(created, nextSheets),
          past: [],
          future: [],
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(sheet, get().derived, nextSheets),
          dirty: true,
        });
      }
      return created.id;
    },

    updateSovConfig: (sheetId, updater) => {
      const { sheet, sheets } = get();
      const applyUpdate = (target: Sheet): Sheet => ({
        ...target,
        sov: updater(target.sov ?? SovSheetConfigSchema.parse({})),
      });
      if (sheet.id === sheetId) {
        if (commit) {
          commit(applyUpdate);
        } else {
          const updated = applyUpdate(sheet);
          const nextSheets = syncProjectSheets(sheets, updated);
          set({ sheet: updated, sheets: nextSheets, dirty: true });
        }
        return true;
      }
      const synced = syncProjectSheets(sheets, sheet);
      if (!synced.some((s) => s.id === sheetId)) return false;
      const nextSheets = synced.map((s) => (s.id === sheetId ? applyUpdate(s) : s));
      set({ sheets: nextSheets, dirty: true });
      return true;
    },

    applySovCells: (sheetId, updates) => {
      if (updates.length === 0) return true;
      const { sheet, sheets } = get();
      const byRow = new Map<string, { colId: string; value: Sheet["rows"][number]["cells"][string] }[]>();
      for (const u of updates) {
        const key = String(u.rowId);
        let list = byRow.get(key);
        if (!list) {
          list = [];
          byRow.set(key, list);
        }
        list.push({ colId: String(u.colId), value: u.value });
      }
      const applyRows = (target: Sheet): Sheet => ({
        ...target,
        rows: target.rows.map((r) => {
          const edits = byRow.get(String(r.id));
          if (!edits) return r;
          const cells = { ...r.cells };
          for (const e of edits) {
            if (e.value === null || e.value === undefined) delete cells[e.colId];
            else cells[e.colId] = e.value;
          }
          return { ...r, cells };
        }),
      });
      if (sheet.id === sheetId) {
        if (commit) {
          commit(applyRows);
        } else {
          const updated = applyRows(sheet);
          const nextSheets = syncProjectSheets(sheets, updated);
          set({ sheet: updated, sheets: nextSheets, dirty: true });
        }
        return true;
      }
      const synced = syncProjectSheets(sheets, sheet);
      if (!synced.some((s) => s.id === sheetId)) return false;
      const nextSheets = synced.map((s) => (s.id === sheetId ? applyRows(s) : s));
      set({ sheets: nextSheets, dirty: true });
      return true;
    },

    setCellOnSheet: (sheetId, rowId, columnId, value) => {
      if (sheetId === get().sheet.id) {
        get().setCell(rowId, columnId, value);
        return true;
      }
      const { sheet, sheets } = get();
      const synced = syncProjectSheets(sheets, sheet);
      const target = synced.find((s) => s.id === sheetId);
      if (!target) return false;
      if ((target.lockedRows ?? []).includes(rowId)) return false;
      const nextTarget: Sheet = {
        ...target,
        rows: target.rows.map((r) => {
          if (r.id !== rowId) return r;
          const cells = { ...r.cells };
          if (value === null || value === undefined) delete cells[columnId];
          else cells[columnId] = value;
          return { ...r, cells };
        }),
      };
      const nextSheets = synced.map((s) => (s.id === sheetId ? nextTarget : s));
      set({
        sheets: nextSheets,
        ...gated(sheet, get().derived, nextSheets),
        formulas: recomputeFormulas(sheet, nextSheets),
        dirty: true,
      });
      return true;
    },

    copyRowToSheet: (sourceRowId, targetSheetId, opts = {}) => {
      const { sheet, sheets } = get();
      const synced = syncProjectSheets(sheets, sheet);
      const sourceRow = sheet.rows.find((r) => r.id === sourceRowId);
      if (!sourceRow) return { error: "The source row no longer exists on this sheet." };
      if ((opts.move || !opts.link) && targetSheetId === sheet.id) {
        return { error: "Choose a different target sheet than this one." };
      }
      if (opts.move && (sheet.lockedRows ?? []).includes(sourceRowId)) {
        return { error: "Locked rows cannot be moved to another sheet." };
      }
      const targetSheet = synced.find((s) => s.id === targetSheetId);
      if (!targetSheet) return { error: "The target sheet no longer exists." };

      const targetEligibleCols = targetSheet.columns.filter(
        (c) => !isDerivedColumn(c) && !isDerived(c.type) && c.system !== "predecessors",
      );
      const targetByName = new Map<string, Column>();
      const targetBySystem = new Map<string, Column>();
      for (const c of targetEligibleCols) {
        const key = c.name.trim().toLowerCase();
        if (!targetByName.has(key)) targetByName.set(key, c);
        if (c.system && !targetBySystem.has(c.system)) targetBySystem.set(c.system, c);
      }

      const cells: Record<string, CellValue> = {};
      for (const srcCol of sheet.columns) {
        if (isDerivedColumn(srcCol) || isDerived(srcCol.type) || srcCol.system === "predecessors") continue;
        const val = sourceRow.cells[srcCol.id];
        if (val === undefined || val === null) continue;
        const dstCol =
          targetByName.get(srcCol.name.trim().toLowerCase()) ??
          (srcCol.system ? targetBySystem.get(srcCol.system) : undefined);
        if (dstCol) cells[dstCol.id] = val;
      }

      if (opts.link) {
        const predCol = findSystemColumn(targetSheet.columns, "predecessors");
        if (predCol) {
          cells[predCol.id] = [
            encodeLink({
              from: sourceRowId,
              fromSheetId: sheet.id,
              type: opts.link.type,
              lagDays: opts.link.lagDays,
            }),
          ];
        }
      }

      const createdRowId = newId("row");
      const createdRow: Row = {
        id: createdRowId,
        parentId: null,
        order: orderAtEnd(targetSheet.rows, null),
        cells,
      };
      const updatedTarget: Sheet = { ...targetSheet, rows: [...targetSheet.rows, createdRow] };

      const removeSource = (s2: Sheet): Sheet => {
        const rows = s2.rows.filter((r) => r.id !== sourceRowId);
        const lockedRows = s2.lockedRows?.filter((id) => id !== sourceRowId);
        const assignments = { ...s2.assignments };
        delete assignments[sourceRowId];
        const costAllocations = { ...s2.costAllocations };
        delete costAllocations[sourceRowId];
        const recurrences = { ...s2.recurrences };
        delete recurrences[sourceRowId];
        return {
          ...s2,
          rows,
          assignments,
          costAllocations,
          recurrences,
          ...(lockedRows !== undefined ? { lockedRows } : {}),
        };
      };

      if (opts.move) {
        const nextSheetsBeforeRemove = synced.map((s) => (s.id === targetSheetId ? updatedTarget : s));
        set({ sheets: nextSheetsBeforeRemove });
        if (commit) {
          commit(removeSource);
        } else {
          const updatedSource = removeSource(sheet);
          const nextSheets = nextSheetsBeforeRemove.map((s) => (s.id === updatedSource.id ? updatedSource : s));
          set({
            sheet: updatedSource,
            sheets: nextSheets,
            ...gated(updatedSource, get().derived, nextSheets),
            formulas: recomputeFormulas(updatedSource, nextSheets),
            dirty: true,
          });
        }
      } else if (targetSheetId === sheet.id) {
        if (commit) {
          commit((s2) => ({ ...s2, rows: [...s2.rows, createdRow] }));
        } else {
          const updatedSource = { ...sheet, rows: [...sheet.rows, createdRow] };
          const nextSheets = synced.map((s) => (s.id === sheet.id ? updatedSource : s));
          set({
            sheet: updatedSource,
            sheets: nextSheets,
            ...gated(updatedSource, get().derived, nextSheets),
            formulas: recomputeFormulas(updatedSource, nextSheets),
            dirty: true,
          });
        }
      } else {
        const nextSheets = synced.map((s) => (s.id === targetSheetId ? updatedTarget : s));
        set({
          sheets: nextSheets,
          ...gated(sheet, get().derived, nextSheets),
          formulas: recomputeFormulas(sheet, nextSheets),
          dirty: true,
        });
      }
      return { createdRowId, targetSheetName: targetSheet.name };
    },

    addWorkflowRequest: (req: WorkflowRequest) => {
      const update = (s2: Sheet): Sheet => ({
        ...s2,
        workflowRequests: [...(s2.workflowRequests ?? []), req],
      });
      if (commit) {
        commit(update);
      } else {
        const updated = update(get().sheet);
        set({ sheet: updated, sheets: syncProjectSheets(get().sheets, updated), dirty: true });
      }
    },

    respondUpdateRequest: (requestId, values, opts = {}) => {
      const sheet = get().sheet;
      const req = (sheet.workflowRequests ?? []).find((r) => r.id === requestId);
      if (!req) return { error: `No workflow request ${requestId} on this sheet.` };
      if (req.kind !== "update") return { error: "That request is not an update request." };
      if (req.status !== "pending") return { error: `That request is already ${req.status}.` };
      const row = sheet.rows.find((r) => r.id === req.rowId);
      if (!row) return { error: "The target row no longer exists on this sheet." };
      if ((sheet.lockedRows ?? []).includes(req.rowId)) return { error: "That row is locked, so its values cannot be updated." };

      const allowedCols = req.columnIds.length > 0 ? new Set(req.columnIds) : null;
      const nextCells: Record<string, CellValue> = {};
      const updatedColumns: string[] = [];
      const problems: string[] = [];
      const submittedValues: Record<string, unknown> = {};

      for (const [colId, raw] of Object.entries(values)) {
        if (allowedCols && !allowedCols.has(colId)) {
          problems.push(`Column ${colId} was not requested for update`);
          continue;
        }
        const col = sheet.columns.find((c) => c.id === colId);
        if (!col) {
          problems.push(`Column ${colId} no longer exists`);
          continue;
        }
        if (isDerivedColumn(col) || isDerived(col.type)) {
          problems.push(`${col.name} is calculated and cannot be edited`);
          continue;
        }
        const coerced = coerce(raw, col);
        if (!coerced.ok) {
          problems.push(`${col.name}: ${coerced.reason}`);
          continue;
        }
        const others = sheet.rows.filter((r) => r.id !== req.rowId).map((r) => r.cells[col.id] ?? null);
        const invalid = validate(coerced.value, col, { others });
        if (invalid) {
          problems.push(invalid);
          continue;
        }
        nextCells[col.id] = coerced.value;
        submittedValues[col.id] = coerced.value;
        updatedColumns.push(col.name);
      }

      if (problems.length > 0 && updatedColumns.length === 0) {
        return { error: problems.join("; ") };
      }

      const resolvedAt = opts.at ?? Date.now();
      const apply = (s2: Sheet): Sheet => ({
        ...s2,
        rows: s2.rows.map((r) => (r.id === req.rowId ? { ...r, cells: { ...r.cells, ...nextCells } } : r)),
        workflowRequests: (s2.workflowRequests ?? []).map((item) =>
          item.id === requestId
            ? {
                ...item,
                status: "completed" as const,
                resolvedAt,
                submittedValues,
                responseComment: opts.comment ?? "",
              }
            : item,
        ),
      });
      if (commit) {
        commit(apply);
      } else {
        const updated = apply(sheet);
        const synced = syncProjectSheets(get().sheets, updated);
        set({
          sheet: updated,
          sheets: synced,
          ...gated(updated, get().derived, synced),
          formulas: recomputeFormulas(updated, synced),
          dirty: true,
        });
      }
      return { updatedColumns, problems };
    },

    respondApprovalRequest: (requestId, approver, decision, opts = {}) => {
      const sheet = get().sheet;
      const req = (sheet.workflowRequests ?? []).find((r) => r.id === requestId);
      if (!req) return { error: `No workflow request ${requestId} on this sheet.` };
      if (req.kind !== "approval") return { error: "That request is not an approval request." };
      if (req.status !== "pending") return { error: `That approval request is already ${req.status}.` };

      const cleanApprover = approver.trim();
      if (!cleanApprover) return { error: "Specify who is approving or rejecting." };

      const currentState = evaluateApprovalOutcome(req);
      if (req.mode === "sequential" && currentState.nextApprover && currentState.nextApprover.toLowerCase() !== cleanApprover.toLowerCase()) {
        return { error: `Sequential approval is waiting for ${currentState.nextApprover} first.` };
      }
      if (
        req.recipients.length > 0 &&
        !req.recipients.some((p) => p.trim().toLowerCase() === cleanApprover.toLowerCase())
      ) {
        return { error: `${cleanApprover} is not listed as an approver for this request.` };
      }
      if (req.decisions.some((d) => d.approver.trim().toLowerCase() === cleanApprover.toLowerCase())) {
        return { error: `${cleanApprover} has already recorded a decision on this request.` };
      }

      const resolvedAt = opts.at ?? Date.now();
      const nextDecisions = [
        ...req.decisions,
        { approver: cleanApprover, decision, comment: opts.comment ?? "", at: resolvedAt },
      ];
      const nextOutcome = evaluateApprovalOutcome({ ...req, decisions: nextDecisions });

      let outcomeWritten = false;
      let locked = false;
      const apply = (s2: Sheet): Sheet => {
        let rows = s2.rows;
        let lockedRows = s2.lockedRows;
        if (nextOutcome.status !== "pending") {
          const outcomeText = nextOutcome.status === "approved" ? (req.approvedValue ?? "Approved") : (req.rejectedValue ?? "Rejected");
          if (req.outcomeColumnId) {
            const col = s2.columns.find((c) => c.id === req.outcomeColumnId);
            if (col && !isDerivedColumn(col) && !isDerived(col.type)) {
              const coerced = coerce(outcomeText, col);
              if (coerced.ok) {
                outcomeWritten = true;
                rows = rows.map((r) => (r.id === req.rowId ? { ...r, cells: { ...r.cells, [col.id]: coerced.value } } : r));
              }
            }
          }
          if (nextOutcome.status === "approved" && req.lockOnApprove) {
            const setLocked = new Set(lockedRows ?? []);
            if (s2.rows.some((r) => r.id === req.rowId)) {
              setLocked.add(req.rowId);
              locked = true;
              lockedRows = [...setLocked];
            }
          }
        }
        return {
          ...s2,
          rows,
          ...(lockedRows !== undefined ? { lockedRows } : {}),
          workflowRequests: (s2.workflowRequests ?? []).map((item) =>
            item.id === requestId
              ? {
                  ...item,
                  decisions: nextDecisions,
                  status: nextOutcome.status,
                  resolvedAt: nextOutcome.status === "pending" ? null : resolvedAt,
                  responseComment: opts.comment ?? item.responseComment,
                }
              : item,
          ),
        };
      };
      if (commit) {
        commit(apply);
      } else {
        const updated = apply(sheet);
        const synced = syncProjectSheets(get().sheets, updated);
        set({
          sheet: updated,
          sheets: synced,
          ...gated(updated, get().derived, synced),
          formulas: recomputeFormulas(updated, synced),
          dirty: true,
        });
      }
      return { status: nextOutcome.status, locked, outcomeWritten };
    },

    setRecordTimeFeedMode: (mode: RecordTimeFeedMode) => {
      const apply = (s2: Sheet): Sheet => ({ ...s2, recordTimeFeedMode: mode });
      if (commit) {
        commit(apply);
      } else {
        const updated = apply(get().sheet);
        set({ sheet: updated, sheets: syncProjectSheets(get().sheets, updated), dirty: true });
      }
    },

    addDocumentLink: (rowId, link: DocumentLink) => {
      const apply = (s2: Sheet): Sheet => {
        const existing = s2.documentLinks?.[rowId] ?? [];
        return {
          ...s2,
          documentLinks: {
            ...(s2.documentLinks ?? {}),
            [rowId]: [...existing, link],
          },
        };
      };
      if (commit) {
        commit(apply);
      } else {
        const updated = apply(get().sheet);
        set({ sheet: updated, sheets: syncProjectSheets(get().sheets, updated), dirty: true });
      }
    },

    updateDocumentLink: (rowId, linkId, patch) => {
      const apply = (s2: Sheet): Sheet => {
        const existing = s2.documentLinks?.[rowId] ?? [];
        if (!existing.some((l) => l.id === linkId)) return s2;
        return {
          ...s2,
          documentLinks: {
            ...(s2.documentLinks ?? {}),
            [rowId]: existing.map((l) => (l.id === linkId ? { ...l, ...patch, id: l.id } : l)),
          },
        };
      };
      if (commit) {
        commit(apply);
      } else {
        const updated = apply(get().sheet);
        set({ sheet: updated, sheets: syncProjectSheets(get().sheets, updated), dirty: true });
      }
    },

    removeDocumentLink: (rowId, linkId) => {
      const apply = (s2: Sheet): Sheet => {
        const existing = s2.documentLinks?.[rowId] ?? [];
        const remaining = existing.filter((l) => l.id !== linkId);
        const nextMap = { ...(s2.documentLinks ?? {}) };
        if (remaining.length === 0) delete nextMap[rowId];
        else nextMap[rowId] = remaining;
        return { ...s2, documentLinks: nextMap };
      };
      if (commit) {
        commit(apply);
      } else {
        const updated = apply(get().sheet);
        set({ sheet: updated, sheets: syncProjectSheets(get().sheets, updated), dirty: true });
      }
    },

    recordCalendarFeed: (feed) => {
      const apply = (s2: Sheet): Sheet => {
        const existing = (s2.calendarFeeds ?? []).filter((f) => f.id !== feed.id);
        return { ...s2, calendarFeeds: [...existing, feed] };
      };
      if (commit) {
        commit(apply);
      } else {
        const updated = apply(get().sheet);
        set({ sheet: updated, sheets: syncProjectSheets(get().sheets, updated), dirty: true });
      }
    },

    queueRecordDelays: (items: readonly RecordDelayReviewItem[]) => {
      let added = 0;
      let updated = 0;
      const apply = (s2: Sheet): Sheet => {
        const prev = s2.recordDelays ?? [];
        const byId = new Map(prev.map((d) => [d.recordId, d]));
        const next = prev.slice();
        for (const item of items) {
          const existing = byId.get(item.recordId);
          if (existing) {
            const idx = next.findIndex((d) => d.recordId === item.recordId);
            if (idx >= 0) {
              next[idx] = {
                ...existing,
                date: item.date,
                delays: item.delays,
                weather: item.weather,
              };
            }
            updated++;
          } else {
            next.push(item);
            byId.set(item.recordId, item);
            added++;
          }
        }
        return { ...s2, recordDelays: next };
      };
      if (commit) {
        commit(apply);
      } else {
        const nextSheet = apply(get().sheet);
        set({ sheet: nextSheet, sheets: syncProjectSheets(get().sheets, nextSheet), dirty: true });
      }
      return { added, updated };
    },

    updateRecordDelayStatus: (recordId: string, status: RecordDelayReviewStatus, note?: string) => {
      let found = false;
      const apply = (s2: Sheet): Sheet => {
        const prev = s2.recordDelays ?? [];
        if (!prev.some((d) => d.recordId === recordId)) return s2;
        found = true;
        return {
          ...s2,
          recordDelays: prev.map((d) =>
            d.recordId === recordId
              ? { ...d, status, ...(note !== undefined ? { note } : {}) }
              : d,
          ),
        };
      };
      if (commit) {
        commit(apply);
      } else {
        const nextSheet = apply(get().sheet);
        set({ sheet: nextSheet, sheets: syncProjectSheets(get().sheets, nextSheet), dirty: true });
      }
      return found;
    },

    switchSheet: (sheetId) => {
      get().stopEditingScenario();
      const { sheet, sheets } = get();
      if (sheet.id === sheetId) return true;
      const synced = syncProjectSheets(sheets, sheet);
      const target = synced.find((s) => s.id === sheetId);
      if (!target) return false;
      replacingDocument(target);
      set({
        sheet: target,
        sheets: synced,
        documentOpen: true,
        ...gated(target, null, synced),
        formulas: recomputeFormulas(target, synced),
        past: [],
        future: [],
      });
      return true;
    },

    renameSheet: (sheetId, name) => {
      const trimmed = name.trim();
      if (!trimmed) return false;
      const { sheet, sheets } = get();
      if (!sheets.some((s) => s.id === sheetId)) return false;
      const nextSheets = sheets.map((s) => (s.id === sheetId ? { ...s, name: trimmed } : s));
      const nextActive = sheet.id === sheetId ? { ...sheet, name: trimmed } : sheet;
      set({ sheet: nextActive, sheets: nextSheets, dirty: true });
      return true;
    },

    duplicateSheet: (sheetId, name) => {
      get().stopEditingScenario();
      const { sheet, sheets } = get();
      const synced = syncProjectSheets(sheets, sheet);
      const idx = synced.findIndex((s) => s.id === sheetId);
      if (idx === -1) return null;
      const src = synced[idx]!;
      const clone = structuredClone(src);
      const id = newId("sheet");
      const created: Sheet = {
        ...clone,
        id,
        name: name?.trim() || `${src.name} (copy)`,
        views: clone.views.map((v) => ({ ...v, sheetId: id })),
      };
      const nextSheets = [...synced.slice(0, idx + 1), created, ...synced.slice(idx + 1)];
      replacingDocument(created);
      set({
        sheet: created,
        sheets: nextSheets,
        documentOpen: true,
        ...gated(created, null, nextSheets),
        formulas: recomputeFormulas(created, nextSheets),
        past: [],
        future: [],
        dirty: true,
      });
      return id;
    },

    reorderSheet: (sheetId, toIndex) => {
      const { sheet, sheets } = get();
      const synced = syncProjectSheets(sheets, sheet);
      const from = synced.findIndex((s) => s.id === sheetId);
      if (from === -1) return false;
      const clamped = Math.max(0, Math.min(synced.length - 1, Math.round(toIndex)));
      if (from === clamped) return true;
      const nextSheets = [...synced];
      const [moved] = nextSheets.splice(from, 1);
      nextSheets.splice(clamped, 0, moved!);
      const nextActive = nextSheets.find((s) => s.id === sheet.id) ?? sheet;
      set({ sheet: nextActive, sheets: nextSheets, dirty: true });
      return true;
    },

    setSheetScheduleEnabled: (sheetId, enabled) => {
      const { sheet, sheets } = get();
      const synced = syncProjectSheets(sheets, sheet);
      if (!synced.some((s) => s.id === sheetId)) return false;
      const nextSheets = synced.map((s) => (s.id === sheetId ? { ...s, scheduleEnabled: enabled } : s));
      if (sheet.id === sheetId) {
        const nextActive = nextSheets.find((s) => s.id === sheetId)!;
        set({
          sheet: nextActive,
          sheets: nextSheets,
          ...gated(nextActive, get().derived, nextSheets),
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(sheet, get().derived, nextSheets),
          dirty: true,
        });
      }
      return true;
    },

    deleteSheet: (sheetId) => {
      if (get().sheet.id === sheetId) get().stopEditingScenario();
      const { sheet, sheets } = get();
      if (sheets.length <= 1 || !sheets.some((s) => s.id === sheetId)) return false;
      const nextSheets = sheets.filter((s) => s.id !== sheetId);
      const nextActive = sheet.id === sheetId ? nextSheets[0]! : sheet;
      if (nextActive.id !== sheet.id) {
        replacingDocument(nextActive);
        set({
          sheet: nextActive,
          sheets: nextSheets,
          ...gated(nextActive, null, nextSheets),
          formulas: recomputeFormulas(nextActive, nextSheets),
          past: [],
          future: [],
          dirty: true,
        });
      } else {
        set({
          sheets: nextSheets,
          ...gated(nextActive, get().derived, nextSheets),
          dirty: true,
        });
      }
      return true;
    },

    syncProjectScheduleConventions: () => {
      const { sheet, sheets } = get();
      const withActive = sheets.some((s) => s.id === sheet.id)
        ? sheets.map((s) => (s.id === sheet.id ? sheet : s))
        : [...sheets, sheet];
      const src = sheet.schedule;
      const names: string[] = [];
      const nextSheets = withActive.map((s) => {
        if (s.id === sheet.id || !s.scheduleEnabled) return s;
        names.push(s.name);
        const existingCals = s.schedule.calendars ?? [];
        const srcCals = src.calendars ?? [];
        const mergedCals = [...existingCals];
        for (const c of srcCals) {
          if (!mergedCals.some((x) => x.id === c.id)) mergedCals.push(c);
        }
        return {
          ...s,
          schedule: {
            ...s.schedule,
            projectStart: src.projectStart,
            dataDate: src.dataDate,
            projectCalendar: src.projectCalendar,
            ...(mergedCals.length > 0 ? { calendars: mergedCals } : {}),
            hourPrecision: src.hourPrecision,
            criticalThresholdDays: src.criticalThresholdDays,
            outOfSequence: src.outOfSequence,
            progressBasis: src.progressBasis,
          },
        };
      });
      set({
        sheets: nextSheets,
        ...gated(sheet, get().derived, nextSheets),
        formulas: recomputeFormulas(sheet, nextSheets),
        dirty: names.length > 0 || get().dirty,
      });
      return { syncedSheets: names.length, names };
    },

    takeProjectBaseline: (name, takenAt, takenBy) => {
      const { sheet, sheets, scenarioEdit } = get();
      const label = name.trim() || "Project baseline";
      if (scenarioEdit) return { name: label, sheetCount: 0, sheets: [] };
      const allSheets = syncProjectSheets(sheets, sheet);
      const pool = useResourcePoolStore.getState().pool;
      const recordedNames: string[] = [];
      const nextSheets = allSheets.map((s) => {
        if (!s.scheduleEnabled || s.rows.length === 0) return s;
        const shDerived = scheduleProject(allSheets, s.id);
        if (!shDerived) return s;
        const costOf = costOfFor(s, shDerived, pool);
        const rows: Record<string, BaselineRowInput> = {};
        for (const row of s.rows) {
          const tr = shDerived.tasks.get(row.id);
          if (!tr) continue;
          rows[row.id] = {
            start: tr.start,
            finish: tr.finish,
            durationDays:
              Math.round(
                (Date.parse(`${tr.finish}T00:00:00Z`) - Date.parse(`${tr.start}T00:00:00Z`)) /
                  86_400_000,
              ) + 1,
            cost: costOf(String(row.id)),
          };
        }
        const baseline: Baseline = captureBaseline({
          id: `bsl_${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}`,
          name: label,
          takenAt,
          takenBy,
          rows,
          partial: false,
        });
        recordedNames.push(s.name);
        return {
          ...s,
          baselines: [...s.baselines, baseline],
          schedule: {
            ...s.schedule,
            primaryBaselineId: s.schedule.primaryBaselineId ?? baseline.id,
          },
        };
      });
      if (recordedNames.length === 0) return { name: label, sheetCount: 0, sheets: [] };
      const nextActive = nextSheets.find((s) => s.id === sheet.id) ?? sheet;
      set({
        sheet: nextActive,
        sheets: nextSheets,
        ...gated(nextActive, get().derived, nextSheets),
        dirty: true,
      });
      return { name: label, sheetCount: recordedNames.length, sheets: recordedNames };
    },

    setProjectSetting: (path, value) => {
      const next = { ...get().projectSettings, [path]: { value } };
      useSettingsStore.getState().applyProject(next);
      set({ projectSettings: next, dirty: true });
    },

    clearProjectSetting: (path) => {
      if (!(path in get().projectSettings)) return;
      const next = { ...get().projectSettings };
      delete next[path];
      useSettingsStore.getState().applyProject(next);
      set({ projectSettings: next, dirty: true });
    },

    openProject: (sheets, activeSheetId, projectSettings = {}, filePath = null) => {
      const list = sheets.length > 0 ? sheets : [createScheduleSheet()];
      const active = (activeSheetId ? list.find((s) => s.id === activeSheetId) : undefined) ?? list[0]!;
      const synced = syncProjectSheets(list, active);
      useHistoryStore.getState().load([], 0);
      useCommentsStore.getState().load([]);
      useSettingsStore.getState().applyProject(projectSettings);
      replacingDocument(active);
      set({
        sheet: active,
        sheets: synced,
        projectSettings,
        documentOpen: true,
        ...gated(active, null, synced),
        formulas: recomputeFormulas(active, synced),
        view: freshView(),
        path: filePath,
        dirty: false,
        past: [],
        future: [],
        lastPaste: null,
        ioError: null,
      });
    },
  };
}
