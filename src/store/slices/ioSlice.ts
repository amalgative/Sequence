import { hasTauri } from "../../ipc/commands";
import { type Sheet } from "../../model";
import { createRow, createScheduleSheet } from "../../model/factory";
import * as files from "../../platform/file";
import { useCommentsStore } from "../../state/commentsStore";
import { useHistoryStore } from "../../state/historyStore";
import { useNotificationsStore } from "../../state/notificationsStore";
import { useRecentFilesStore } from "../../state/recentFilesStore";
import { useSettingsStore } from "../../state/settingsStore";
import { backupAfterSave } from "../backups";
import { gated, liveSheet, recomputeFormulas, rememberFile, syncProjectSheets } from "../sheetHelpers";
import { type SheetState } from "../sheetTypes";
import { type SheetCommit, type SheetGet, type SheetSet } from "./artifactsSlice";

type IoSlice = Pick<
  SheetState,
  | "setSheet"
  | "replaceSheet"
  | "lastPaste"
  | "lockSkipped"
  | "clearPasteReport"
  | "clearIoError"
  | "newSheet"
  | "newFromTemplate"
  | "save"
  | "saveAs"
  | "openRecent"
  | "openAsNew"
  | "openFile"
>;

/** Document lifecycle, file open/save, backup recovery, and transient IO state actions. */
export function createIoSlice(
  set: SheetSet,
  get: SheetGet,
  commit: SheetCommit,
  replacingDocument: (incoming: Sheet) => void,
  openNewDocument: (seeded: Sheet) => void,
  freshView: () => SheetState["view"],
): IoSlice {
  return {
    /**
     * `setSheet` is opening something — a file, a fixture, a scenario. A door that set the sheet and
     * left the start screen up would look like the open had failed.
     */
    setSheet: (sheet) => {
      // ⚠ Only when it is a DIFFERENT schedule: `setSheet` is also how a whole-sheet edit commits —
      // moving the data date, accepting a levelling — and those must not throw you out of the mode.
      if (sheet.id !== get().sheet.id) {
        replacingDocument(sheet);
        useSettingsStore.getState().applyProject({});
        set({ sheets: [sheet], projectSettings: {} });
      }
      commit(() => sheet);
      set({ documentOpen: true });
    },

    replaceSheet: (sheet) => {
      replacingDocument(sheet);
      useSettingsStore.getState().applyProject({});
      set({ sheet, sheets: [sheet], projectSettings: {}, ...gated(sheet, null), formulas: recomputeFormulas(sheet), dirty: false, documentOpen: true });
    },

    lastPaste: null,
    lockSkipped: null,
    clearPasteReport: () => set({ lastPaste: null }),
    clearIoError: () => set({ ioError: null }),

    newSheet: (seedRows = 0, projectStart) => {
      /**
       * §18.2.1's Scheduling ▸ Defaults and ▸ Progress, SEEDED (ruled
       * 2026-09-01). ⚠ `settings`, not `user` — the store's `settings` is the
       * pair already resolved through §18.1's ladder, so a workspace value the
       * firm LOCKED is policy here and an unlocked one is a default the person
       * may have overridden. Reading `user` would ignore the workspace half of
       * the row this whole section exists to author.
       *
       * ⚠ Only `File ▸ New`. A sheet OPENED from disk carries its own three,
       * and re-seeding them there would rewrite a stored programme's
       * conventions the first time this firm's machine opened it.
       */
      const ws = useSettingsStore.getState().settings;
      const sheet = createScheduleSheet(undefined, {
        defaultSchedulingMode: ws.scheduling.newRowMode,
        progressBasis: ws.progress.statedProgressWins,
        headlinePercent: ws.progress.headlinePercent,
      });
      /**
       * ⚠ Rows are seeded HERE rather than by the caller adding them afterwards: `addRow()` goes
       * through `commit`, so ten calls would be ten undo steps and a person's first Ctrl-Z on a new
       * schedule would delete a row they never added.
       */
      const withRows = seedRows > 0 ? { ...sheet, rows: Array.from({ length: seedRows }, () => createRow({})) } : sheet;
      // The New schedule chooser's start date. Absent, the factory's own default stands.
      const seeded = projectStart ? { ...withRows, schedule: { ...withRows.schedule, projectStart } } : withRows;
      openNewDocument(seeded);
    },

    newFromTemplate: (sheet) => openNewDocument(sheet),

    save: async () => {
      const { path, projectSettings } = get();
      const sheet = liveSheet(get());
      const sheets = syncProjectSheets(get().sheets, sheet);
      try {
        if (path) {
          const written = await files.saveTo(
            sheet,
            path,
            useHistoryStore.getState().entries,
            useCommentsStore.getState().comments,
            { sheets, projectSettings },
          );
          // ⚠ `null` is a web fallback's picker, cancelled: the document is NOT saved.
          if (written === null) return;
          set({ path: written, dirty: false, ioError: null });
          // §19 — a copy of what was just written. ⚠ Never throws: a failed backup is not a failed save.
          await backupAfterSave(sheet, written);
        } else {
          await get().saveAs();
        }
      } catch (e) {
        set({ ioError: e instanceof Error ? e.message : String(e) });
      }
    },

    saveAs: async () => {
      try {
        const { projectSettings } = get();
        const sheet = liveSheet(get());
        const sheets = syncProjectSheets(get().sheets, sheet);
        const path = await files.saveAs(
          sheet,
          useHistoryStore.getState().entries,
          useCommentsStore.getState().comments,
          { sheets, projectSettings },
        );
        // A cancelled dialog is not an error and must not clear the dirty flag —
        // telling someone their work is saved when they cancelled is the worst
        // possible lie for a file to tell.
        if (path) {
          set({ path, dirty: false, ioError: null });
          rememberFile(path, get().sheet);
          // §19 — as `save` above.
          await backupAfterSave(sheet, path);
        }
      } catch (e) {
        set({ ioError: e instanceof Error ? e.message : String(e) });
      }
    },

    openRecent: async (path, opts) => {
      try {
        const opened = await files.openPath(path, opts);
        if (!opened) {
          // The file has moved or gone. Drop it rather than leaving an entry
          // that fails every time it is clicked.
          // ⚠ A web entry's `path` is a handle KEY, so the message names the file instead.
          const name = useRecentFilesStore.getState().recent.find((r) => r.path === path)?.name;
          useRecentFilesStore.getState().remove(path);
          set({
            ioError: hasTauri()
              ? `That file is no longer at ${path}, so it has been forgotten.`
              : `${name ?? "That file"} can no longer be found, so it has been forgotten.`,
          });
          return;
        }
        // ⚠ §13.4's log comes from the FILE, replacing whatever this session
        // accumulated: the log belongs to the programme, not to the window. Merging
        // them would attribute edits made to a DIFFERENT programme to this one.
        useHistoryStore.getState().load(opened.entries ?? [], opened.total ?? 0);
        // §13.1's threads, beside history rather than folded into it: the two
        // have different lifetimes and a file may legitimately hold either alone.
        useCommentsStore.getState().load(opened.comments ?? []);
        // §13.5's centre, from WORKSPACE storage rather than from the file — a
        // subscription is personal, and one carried in the `.ammg` would hand
        // your follow list and your read state to everybody you send the
        // programme to. Keyed by sheet, because a row id is stable but not
        // unique across programmes.
        void useNotificationsStore.getState().hydrate(String(opened.sheet.id));
        const openedSheets = opened.sheets ?? [opened.sheet];
        const openedSettings = opened.projectSettings ?? {};
        useSettingsStore.getState().applyProject(openedSettings);
        replacingDocument(opened.sheet);
        set({
          sheet: opened.sheet,
          documentOpen: true,
          sheets: openedSheets,
          projectSettings: openedSettings,
          /**
           * ⚠⚠ **Load-bearing.** A stored `.ammg` can carry `autoCalculate:
           * false`, and passing the outgoing sheet's result would hand the
           * PREVIOUS project's dates to this one — silently, under a filename
           * that says otherwise. ⚠ NOT covered by a test: this path goes through
           * the platform file layer, so a unit test cannot reach it without
           * mocking `files.openPath`. Written down rather than assumed.
           */
          ...gated(opened.sheet, null, openedSheets),
          formulas: recomputeFormulas(opened.sheet, openedSheets),
          selection: {
            rowId: opened.sheet.rows[0]?.id ?? null,
            columnId: opened.sheet.columns[0]?.id ?? null,
          },
          path: opened.path,
          dirty: false,
          past: [],
          future: [],
          lastPaste: null,
          ioError: null,
        });
        rememberFile(opened.path, opened.sheet);
      } catch (e) {
        set({ ioError: e instanceof Error ? e.message : String(e) });
      }
    },

    openAsNew: (restored, name) => {
      /*
       * ⚠⚠ **`path: null` and `dirty: true` are the whole of "never overwriting the current one
       * silently".** With no path, Save asks where (Save As) and autosave does nothing — autosave
       * only ever writes a document that already has a file. The NAME is changed too, so the Save
       * As dialog does not offer the original's filename by default.
       * ⚠ The sheet keeps its id: it is the same schedule, restored, and its next backups file
       * beside the ones it came from.
       */
      const openedSheets = (restored.sheets ?? [restored.sheet]).map((s) =>
        s.id === restored.sheet.id ? { ...s, name } : s,
      );
      const openedSettings = restored.projectSettings ?? {};
      const opened = { ...restored, sheet: { ...restored.sheet, name } };
      useHistoryStore.getState().load(opened.entries ?? [], opened.total ?? 0);
      useCommentsStore.getState().load(opened.comments ?? []);
      void useNotificationsStore.getState().hydrate(String(opened.sheet.id));
      useSettingsStore.getState().applyProject(openedSettings);
      replacingDocument(opened.sheet);
      set({
        sheet: opened.sheet,
        documentOpen: true,
        sheets: openedSheets,
        projectSettings: openedSettings,
        // ⚠ `null` for `openFile`'s reason: a restored file computes once, even in manual mode.
        ...gated(opened.sheet, null, openedSheets),
        formulas: recomputeFormulas(opened.sheet, openedSheets),
        selection: {
          rowId: opened.sheet.rows[0]?.id ?? null,
          columnId: opened.sheet.columns[0]?.id ?? null,
        },
        view: freshView(),
        path: null,
        dirty: true,
        past: [],
        future: [],
        lastPaste: null,
        ioError: null,
      });
    },

    openFile: async () => {
      try {
        const opened = await files.open();
        if (!opened) return;
        // ⚠ §13.4's log comes from the FILE, replacing whatever this session
        // accumulated: the log belongs to the programme, not to the window. Merging
        // them would attribute edits made to a DIFFERENT programme to this one.
        useHistoryStore.getState().load(opened.entries ?? [], opened.total ?? 0);
        // §13.1's threads, beside history rather than folded into it: the two
        // have different lifetimes and a file may legitimately hold either alone.
        useCommentsStore.getState().load(opened.comments ?? []);
        // §13.5's centre, from WORKSPACE storage rather than from the file — a
        // subscription is personal, and one carried in the `.ammg` would hand
        // your follow list and your read state to everybody you send the
        // programme to. Keyed by sheet, because a row id is stable but not
        // unique across programmes.
        void useNotificationsStore.getState().hydrate(String(opened.sheet.id));
        const openedSheets = opened.sheets ?? [opened.sheet];
        const openedSettings = opened.projectSettings ?? {};
        useSettingsStore.getState().applyProject(openedSettings);
        replacingDocument(opened.sheet);
        set({
          sheet: opened.sheet,
          documentOpen: true,
          sheets: openedSheets,
          projectSettings: openedSettings,
          // ⚠ `null` — an OPENED file computes once even in manual mode. See above:
          // inheriting would put the previous project's dates on this one.
          ...gated(opened.sheet, null, openedSheets),
          formulas: recomputeFormulas(opened.sheet, openedSheets),
          selection: {
            rowId: opened.sheet.rows[0]?.id ?? null,
            columnId: opened.sheet.columns[0]?.id ?? null,
          },
          // A JSON container opened on the desktop is dirty on arrival: saving it
          // writes a real .amsq, and the user should be nudged to do that.
          // ⚠ ON THE DESKTOP ONLY, as the line above always said. On the web EVERY file is
          // the JSON container, so this marked every freshly opened file unsaved — and the
          // leave-page prompt then fired for a file nobody had touched (WEB_PARITY.md #4).
          // ⚠ And the web KEEPS the file's name as its path, as its Save does: with no path the
          // status bar called a file just opened from disk "Unsaved schedule".
          path: opened.json && hasTauri() ? null : opened.path,
          dirty: opened.json && hasTauri(),
          past: [],
          future: [],
          lastPaste: null,
          ioError: null,
        });
        // Only a real path is worth remembering. A JSON container opened on the
        // desktop has none yet, and an entry pointing nowhere is worse than a
        // shorter list.
        if (!opened.json && opened.path) rememberFile(opened.path, opened.sheet);
      } catch (e) {
        set({ ioError: e instanceof Error ? e.message : String(e) });
      }
    },
  };
}
