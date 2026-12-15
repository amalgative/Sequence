import { type SheetState } from "../sheetTypes";
import { gated, syncProjectSheets, recomputeFormulas } from "../sheetHelpers";
import { createScheduleSheet } from "../../model/factory";
import { createChangeControlSheet } from "../../engine/changeControl";
import { newId, type Sheet } from "../../model";
import { useHistoryStore } from "../../state/historyStore";
import { useCommentsStore } from "../../state/commentsStore";
import { useSettingsStore } from "../../state/settingsStore";
import { type SheetGet, type SheetSet } from "./artifactsSlice";

type ProjectSlice = Pick<
  SheetState,
  | "addSheet"
  | "addChangeSheet"
  | "switchSheet"
  | "renameSheet"
  | "duplicateSheet"
  | "reorderSheet"
  | "setSheetScheduleEnabled"
  | "deleteSheet"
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
): ProjectSlice {
  return {
    addSheet: (name, scheduleEnabled = true, switchTo = true) => {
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

    addChangeSheet: (name, switchTo = true) => {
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

    switchSheet: (sheetId) => {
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
        formulas: recomputeFormulas(created),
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
