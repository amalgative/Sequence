import { z } from "zod";
import { NO_ARGS, register, store } from "./context";
import { searchSettings, validateSetting } from "../../model/settingsTree";
import { explainScope, resolveScope } from "../../model/settingScope";
import type { PresetInitialView } from "../../model/projectPresets";
import { isDateStr, localToday, nextMonday, PROGRESS_SYSTEM_COLUMNS } from "../../model/scheduleTemplate";
import { setPendingInitialView, showBoard, showCalendar, showGrid, showNetwork } from "../../model/viewSurfaces";
import { useDashboardViewStore } from "../../state/dashboardViewStore";
import { useBoardViewStore } from "../../state/boardViewStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useWorkspaceSettingsStore } from "../../state/workspaceSettingsStore";
import { hasUnsavedWork } from "../../store/sheetStore";
import type { SheetId } from "../../model";

register({
  name: "project.listSheets",
  title: "List project sheets",
  summary: "List every sheet in the current project and which one is active",
  description:
    "List all sheets in the open project, showing each sheet's id, name, schedule status, row count, and whether it is active.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const s = store();
    return {
      activeSheetId: s.sheet.id,
      count: s.sheets.length,
      sheets: s.sheets.map((sh) => ({
        id: sh.id,
        name: sh.name,
        active: sh.id === s.sheet.id,
        scheduleEnabled: sh.scheduleEnabled,
        rows: sh.rows.length,
      })),
    };
  },
});

register({
  name: "project.addSheet",
  title: "Add project sheet",
  summary: "Create a new sheet inside the current project",
  description:
    "Add a new sheet inside the active project. Sibling sheets share the project calendar, data date, and project-scope settings, and tasks on one sheet can depend on tasks on another as Sheetname:12.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).optional().describe("Name for the new sheet; defaults to 'Sheet N'"),
    scheduleEnabled: z.boolean().default(true).describe("Whether scheduling is enabled on the new sheet"),
    switchTo: z.boolean().default(true).describe("Switch the active view to the new sheet"),
  }),
  handler: ({ name, scheduleEnabled, switchTo }) => {
    const s = store();
    const id = s.addSheet(name, scheduleEnabled, switchTo);
    const created = store().sheets.find((sh) => sh.id === id);
    return {
      id,
      name: created?.name ?? name ?? "Sheet",
      scheduleEnabled: created?.scheduleEnabled ?? scheduleEnabled,
      active: store().sheet.id === id,
      count: store().sheets.length,
    };
  },
});

register({
  name: "project.addKanbanSheet",
  title: "Add Kanban board sheet (no dates)",
  summary: "Create a non-scheduled Kanban board sheet in the current project",
  description:
    "Add a plain, unscheduled Kanban board sheet (no dates or durations) preconfigured with Item, Status, Owner, Priority, and multi-select Tags columns.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).optional().describe("Name for the sheet; defaults to 'Kanban Board'"),
    switchTo: z.boolean().default(true).describe("Switch the active view to the new sheet"),
  }),
  handler: ({ name, switchTo }) => {
    const s = store();
    const id = s.addKanbanSheet(name, switchTo);
    const created = store().sheets.find((sh) => sh.id === id);
    return {
      id,
      name: created?.name ?? name ?? "Kanban Board",
      scheduleEnabled: false,
      active: store().sheet.id === id,
      count: store().sheets.length,
    };
  },
});

register({
  name: "project.addChangeSheet",
  title: "Add Change Control sheet",
  summary: "Create a Change Control ledger sheet in the current project",
  description:
    "Add an unscheduled Change Control sibling sheet preconfigured with Title, Status, Budget delta, Committed, Actual, Cost code, and Currency columns.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).optional().describe("Name for the sheet; defaults to 'Change Control'"),
    switchTo: z.boolean().default(true).describe("Switch the active view to the new sheet"),
  }),
  handler: ({ name, switchTo }) => {
    const s = store();
    const id = s.addChangeSheet(name, switchTo);
    const created = store().sheets.find((sh) => sh.id === id);
    return {
      id,
      name: created?.name ?? name ?? "Change Control",
      active: store().sheet.id === id,
      count: store().sheets.length,
    };
  },
});

register({
  name: "project.switchSheet",
  title: "Switch project sheet",
  summary: "Switch the view to another sheet in this project",
  description:
    "Switch the active sheet in the open project by `sheetId` or case-insensitive `name`.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Id of the sheet to activate"),
    name: z.string().optional().describe("Name of the sheet to activate"),
  }),
  handler: ({ sheetId, name }) => {
    const s = store();
    const target = sheetId
      ? s.sheets.find((sh) => sh.id === sheetId)
      : name
        ? s.sheets.find((sh) => sh.name.trim().toLowerCase() === name.trim().toLowerCase())
        : undefined;
    if (!target) {
      return { error: `No sheet matching "${sheetId ?? name ?? ""}" in this project.` };
    }
    s.switchSheet(target.id);
    return { id: target.id, name: target.name, rows: target.rows.length };
  },
});

register({
  name: "project.renameSheet",
  title: "Rename project sheet",
  summary: "Rename a sheet in the current project",
  description:
    "Rename the active sheet (or `sheetId` when given). Stored cross-sheet predecessor ids are preserved across renames.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Sheet id to rename; defaults to the active sheet"),
    name: z.string().min(1).describe("New sheet name"),
  }),
  handler: ({ sheetId, name }) => {
    const s = store();
    const id = (sheetId as SheetId | undefined) ?? s.sheet.id;
    const ok = s.renameSheet(id, name);
    if (!ok) return { error: `Could not rename sheet "${id}".` };
    const updated = store().sheets.find((sh) => sh.id === id);
    return { id, name: updated?.name ?? name.trim() };
  },
});

register({
  name: "project.duplicateSheet",
  title: "Duplicate project sheet",
  summary: "Copy a sheet inside the current project and switch to the copy",
  description:
    "Duplicate the specified sheet (or the active sheet when omitted) inside the open project, placing the copy beside the original and switching to it.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Sheet id to duplicate; defaults to the active sheet"),
    name: z.string().min(1).optional().describe("Optional name for the duplicated sheet"),
  }),
  handler: ({ sheetId, name }) => {
    const s = store();
    const id = (sheetId as SheetId | undefined) ?? s.sheet.id;
    const copyId = s.duplicateSheet(id, name);
    if (!copyId) return { error: `No sheet "${id}" in this project.` };
    const created = store().sheets.find((sh) => sh.id === copyId);
    return {
      id: copyId,
      name: created?.name ?? name ?? "Sheet copy",
      count: store().sheets.length,
    };
  },
});

register({
  name: "project.cloneSheetStructure",
  title: "Clone sheet structure only",
  summary: "Duplicate a sheet inside the project with dates, progress, constraints, and baselines cleared",
  description:
    "Duplicate the specified sheet (or active sheet when omitted) and strip planned dates, constraints, progress columns, and baselines so the layout and WBS rows can be reused.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Sheet id to clone structure from; defaults to the active sheet"),
    name: z.string().min(1).optional().describe("Optional name for the cloned structure sheet"),
  }),
  handler: ({ sheetId, name }) => {
    const s = store();
    const id = (sheetId as SheetId | undefined) ?? s.sheet.id;
    const src = s.sheets.find((sh) => sh.id === id);
    if (!src) return { error: `No sheet "${id}" in this project.` };
    const copyId = s.duplicateSheet(id, name?.trim() || `${src.name} (structure)`);
    if (!copyId) return { error: `No sheet "${id}" in this project.` };
    const afterDup = store();
    const copy = afterDup.sheet;
    const clearSystems = new Set<string>([
      "start",
      "finish",
      "constraintType",
      "constraintDate",
      ...PROGRESS_SYSTEM_COLUMNS,
    ]);
    const clearColIds = copy.columns.filter((c) => c.system && clearSystems.has(c.system)).map((c) => c.id);
    const writes: { rowId: (typeof copy.rows)[number]["id"]; columnId: (typeof copy.columns)[number]["id"]; value: null }[] = [];
    for (const r of copy.rows) {
      for (const colId of clearColIds) {
        if (r.cells[colId] != null) {
          writes.push({ rowId: r.id, columnId: colId, value: null });
        }
      }
    }
    if (writes.length > 0) afterDup.setCells(writes);
    for (const b of [...store().sheet.baselines]) {
      store().deleteBaseline(b.id);
    }
    return {
      id: copyId,
      name: store().sheet.name,
      clearedCells: writes.length,
      count: store().sheets.length,
    };
  },
});

register({
  name: "project.reorderSheet",
  title: "Reorder project sheet",
  summary: "Move a sheet tab to another position in the project",
  description:
    "Move a sheet in the active project to zero-based index `toIndex` (clamped to the project's sheet count).",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().min(1).describe("Id of the sheet to move"),
    toIndex: z.number().int().min(0).describe("Zero-based destination index in the tab strip"),
  }),
  handler: ({ sheetId, toIndex }) => {
    const s = store();
    const found = s.sheets.find((sh) => sh.id === sheetId);
    if (!found) return { error: `No sheet "${sheetId}" in this project.` };
    s.reorderSheet(sheetId as SheetId, toIndex);
    const index = store().sheets.findIndex((sh) => sh.id === sheetId);
    return { id: sheetId, name: found.name, index };
  },
});

register({
  name: "project.setScheduleEnabled",
  title: "Toggle sheet scheduling",
  summary: "Enable or disable critical-path scheduling on a sheet in the project",
  description:
    "Enable or disable automatic scheduling for the specified sheet (or active sheet when omitted).",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Sheet id to update; defaults to the active sheet"),
    enabled: z.boolean().describe("Whether scheduling is enabled on this sheet"),
  }),
  handler: ({ sheetId, enabled }) => {
    const s = store();
    const id = (sheetId as SheetId | undefined) ?? s.sheet.id;
    const target = s.sheets.find((sh) => sh.id === id);
    if (!target) return { error: `No sheet "${id}" in this project.` };
    s.setSheetScheduleEnabled(id, enabled);
    return { id, name: target.name, scheduleEnabled: enabled };
  },
});

register({
  name: "project.deleteSheet",
  title: "Delete project sheet",
  summary: "Remove a sheet from the current project",
  description:
    "Delete a sheet from the project by `sheetId`. Refuses deleting the only remaining sheet.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().min(1).describe("Sheet id to remove"),
  }),
  handler: ({ sheetId }) => {
    const s = store();
    if (s.sheets.length <= 1) {
      return { error: "Cannot delete the only sheet in the project." };
    }
    const found = s.sheets.find((sh) => sh.id === sheetId);
    if (!found) return { error: `No sheet "${sheetId}" in this project.` };
    s.deleteSheet(sheetId as SheetId);
    const after = store();
    return { deleted: found.name, id: sheetId, active: after.sheet.name, count: after.sheets.length };
  },
});

register({
  name: "project.settings",
  title: "Show project setting overrides",
  summary: "List settings overridden at project level on the open programme",
  description:
    "Return all project-scoped settings overrides stored with the active project, together with effective resolution against any workspace standard or policy.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const proj = store().projectSettings;
    const ws = useWorkspaceSettingsStore.getState().values;
    const overrides = Object.entries(proj).map(([path, val]) => {
      const r = resolveScope({
        ...(ws[path] ? { workspace: ws[path] } : {}),
        project: val,
      });
      return {
        path,
        projectValue: val.value,
        applies: r.value,
        scope: r.scope,
        ignored: r.ignored,
        explanation: explainScope(r),
      };
    });
    return { count: overrides.length, overrides };
  },
});

register({
  name: "project.setSetting",
  title: "Set a project setting override",
  summary: "Override a setting for the current project rather than all projects",
  description:
    "Store a project-level override on the active project, such as quality.highDays, quality.tolerancePercent, or quality.checksSkipped. Validates against Settings' declared schema; refused if the path is unknown or invalid, and reports when a locked workspace policy overrules it.",
  kind: "mutate",
  params: z.object({
    path: z.string().min(1).describe("Setting dotted path"),
    value: z.unknown().describe("Value to store at project scope"),
  }),
  handler: ({ path, value }) => {
    const def = searchSettings("").find((x) => x.setting.path === path);
    if (!def) {
      return { error: `No such setting: ${path}. Call settings.list for the paths.` };
    }
    if (def.setting.scope !== "project" && def.setting.scope !== "workspace") {
      return { error: `${path} is ${def.setting.scope}-scoped and cannot be overridden per project.` };
    }
    const problem = validateSetting(def.setting.type, value);
    if (problem) return { error: `${path}: ${problem}` };
    store().setProjectSetting(path, value);
    const ws = useWorkspaceSettingsStore.getState().values[path];
    const r = resolveScope({ ...(ws ? { workspace: ws } : {}), project: { value } });
    return {
      path,
      value,
      applies: readEffective(path),
      ignored: r.ignored,
      explanation: explainScope(r),
    };
  },
});

register({
  name: "project.clearSetting",
  title: "Clear a project setting override",
  summary: "Remove a project-level setting override so workspace or user defaults apply again",
  description:
    "Clear a project-level setting override stored on the active project.",
  kind: "mutate",
  params: z.object({
    path: z.string().min(1).describe("Setting dotted path to clear from project scope"),
  }),
  handler: ({ path }) => {
    const s = store();
    if (!(path in s.projectSettings)) {
      return { path, cleared: false, note: "That setting has no project override." };
    }
    s.clearProjectSetting(path);
    return { path, cleared: true, applies: readEffective(path) };
  },
});

register({
  name: "project.syncConventions",
  title: "Align schedule conventions across project sheets",
  summary: "Copy active schedule calendar, data date, and rules to scheduled siblings",
  description:
    "Synchronize shared schedule conventions (project calendar, data date, project start, hour precision, critical threshold, out-of-sequence mode, and progress basis) from the active sheet onto every scheduled sheet in the project and recalculate.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const s = store();
    if (s.sheets.length <= 1) {
      return { syncedSheets: 0, names: [], note: "This project has only one sheet." };
    }
    return s.syncProjectScheduleConventions();
  },
});

register({
  name: "project.takeBaseline",
  title: "Take a synchronized project baseline",
  summary: "Capture a baseline with the same name and timestamp across every scheduled sheet in the project",
  description:
    "Take a baseline snapshot on every scheduled sheet in the open multi-sheet project using cross-sheet CPM dates so variances across sheets share one reference point.",
  kind: "mutate",
  params: z.object({
    name: z.string().trim().min(1).describe("Baseline name to apply across all scheduled sheets"),
    takenAt: z.string().optional().describe("ISO timestamp (defaults to now)"),
    takenBy: z.string().optional().describe("Author identity"),
  }),
  handler: ({ name, takenAt, takenBy }) => {
    const s = store();
    if (s.scenarioEdit) {
      return { error: "Return from scenario editing to take a project baseline." };
    }
    if (!s.sheets.some((sh) => sh.scheduleEnabled && sh.rows.length > 0)) {
      return { error: "No scheduled sheet has tasks to baseline." };
    }
    const who = takenBy ?? (useSettingsStore.getState().settings.collab.identity || undefined);
    return s.takeProjectBaseline(name, takenAt ?? new Date().toISOString(), who);
  },
});

export function activateInitialView(view: PresetInitialView): void {
  const dash = useDashboardViewStore.getState();
  if (view === "dashboard") {
    const first = (store().sheet.dashboards ?? [])[0];
    dash.open(first ? first.id : "__starter__");
    return;
  }
  if (dash.openId) dash.close();
  setPendingInitialView(null);
  if (view === "board") showBoard();
  else if (view === "network") showNetwork();
  else if (view === "calendar") showCalendar();
  else showGrid();
}

register({
  name: "project.listPresets",
  title: "List project & workflow presets",
  summary: "List multi-sheet AEC systems, design-phase schedules, boards, networks, and dashboard presets",
  description:
    "Returns shipped project and workflow presets spanning Architect/Pre-Design, 30% SD, 60% DD, 90% CD, 100% IFC, Bidding, Construction Admin (CA), and non-date Kanban boards or flow networks.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => ({
    presets: (await import("../../model/projectPresets")).listProjectPresets(),
  }),
});

register({
  name: "project.newFromPreset",
  title: "New project or sheet from preset",
  summary: "Start a multi-sheet AEC system, design-phase schedule, board, network, or dashboard preset",
  description:
    "Creates a new single-sheet or multi-sheet project from a shipped preset (e.g. Design-to-Construction System, Design Phase Board, Phase-Gate Flow Network, or Blank Kanban Board) and opens it in its matching workspace view.",
  kind: "mutate",
  params: z.object({
    preset: z.string().describe("Preset id or name from project.listPresets"),
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD").optional().describe("Project start date (defaults to next Monday)"),
    name: z.string().optional().describe("Optional name override for the created sheet/system"),
    initialView: z.enum(["auto", "grid", "board", "network", "calendar", "dashboard"]).default("auto").describe("Surface to open after creation"),
    replaceUnsaved: z.boolean().optional().describe("Discard unsaved changes on the open schedule"),
  }),
  handler: async ({ preset, start, name, initialView, replaceUnsaved }) => {
    const s = store();
    if (s.documentOpen && hasUnsavedWork(s) && !replaceUnsaved) {
      return { error: "The open schedule has unsaved changes. Save it first, or start the new one anyway to discard them." };
    }
    const when = start ?? nextMonday(localToday());
    if (!isDateStr(when)) return { error: `${when} is not a date. Use YYYY-MM-DD.` };
    const { resolveProjectPreset } = await import("../../model/projectPresets");
    const found = resolveProjectPreset(preset);
    if ("error" in found) return found;

    const built = found.build({ start: when, name });
    const active = built.sheets[built.activeIndex] ?? built.sheets[0]!;
    store().newFromTemplate(active, built.sheets);

    const targetView: PresetInitialView = initialView === "auto" ? found.defaultView : initialView;
    if (targetView === "board") {
      useBoardViewStore.getState().setMode(found.defaultBoardMode ?? "kanban");
    }
    activateInitialView(targetView);

    const after = store();
    return {
      created: active.name,
      preset: found.name,
      sheets: built.sheets.length,
      view: targetView,
      scheduleEnabled: active.scheduleEnabled,
      start: active.scheduleEnabled ? when : null,
      finish: active.scheduleEnabled ? (after.derived?.projectFinish ?? null) : null,
    };
  },
});

function readEffective(path: string): unknown {
  const s = useSettingsStore.getState().settings as unknown as Record<string, unknown>;
  let cur: unknown = s;
  for (const part of path.split(".")) {
    if (cur && typeof cur === "object") cur = (cur as Record<string, unknown>)[part];
    else return undefined;
  }
  return cur;
}
