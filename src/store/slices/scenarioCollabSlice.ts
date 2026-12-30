import { descendantsOf, newId, type RowId, type Sheet } from "../../model";
import { applyColumnChange, fromWireColumn } from "../../model/columnSync";
import { snapshotBrokenHammocks } from "../../model/hammockCell";
import { MoodboardLayoutSchema } from "../../model/moodboard";
import { SheetSummarySyncPayloadSchema } from "../../model/sheetSummary";
import { RecurrenceSchema } from "../../model/recurrence";
import { ResourceCalendarSchema } from "../../model/resourceCalendar";
import {
  adoptedColumns,
  adoptionColumns,
  adoptionRowIds,
  contentOf,
  mergeScenario as mergeScenarioInto,
  type Scenario,
} from "../../model/scenario";
import { encodeSharedScenario, scenarioThreadId } from "../../model/scenarioShare";
import { validateColumnOp } from "../../model/wire";
import { useCommentsStore } from "../../state/commentsStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useSettingsStore } from "../../state/settingsStore";
import {
  frozenOnRedo,
  frozenOnUndo,
  gated,
  growFreezeFor,
  holdRecomputed,
  liveSheet,
  placeRemoteRow,
  recomputeFormulas,
  remoteCells,
  roomScenarioOf,
  sameIdSharedByColleague,
  sameIdWords,
  syncProjectSheets,
} from "../sheetHelpers";
import { type RoomScenario, type ScenarioUnshared, type SheetState } from "../sheetTypes";
import { type SheetCommit, type SheetGet, type SheetSet } from "./artifactsSlice";

type ScenarioCollabSlice = Pick<
  SheetState,
  | "removeScenario"
  | "mergeScenario"
  | "adoptScenario"
  | "editScenario"
  | "stopEditingScenario"
  | "shareScenario"
  | "unshareScenario"
  | "shareScenarioAsCopy"
  | "applyRemoteScenario"
  | "clearRoomScenarios"
  | "viewScenario"
  | "applyRemoteCells"
  | "applyRemoteRow"
  | "applyRemoteRows"
  | "applyRemoteRowDelete"
  | "applyRemoteResourceCalendar"
  | "applyRemoteMoodboard"
  | "applyRemoteSummarySync"
  | "applyRemoteRecurrence"
  | "applyRemoteColumn"
>;

/**
 * Editable/shared scenario lifecycle (0.6.5/0.6.6) and remote room state application.
 */
export function createScenarioCollabSlice(
  set: SheetSet,
  get: SheetGet,
  commit: SheetCommit,
  leaveScenario: () => { name: string; changed: boolean } | null,
  applyRemote: (change: (live: Sheet) => Sheet, options?: { unlessCycle?: boolean }) => boolean,
): ScenarioCollabSlice {
  const recordInThread = (scenarioId: string, room: RoomScenario | null, what: string): void => {
    if (!room && !(scenarioId in get().scenarioShares)) return;
    const identity = useSettingsStore.getState().settings.collab.identity;
    useCommentsStore.getState().add({
      rowId: scenarioThreadId(scenarioId),
      parentId: null,
      author: identity || "unidentified",
      body: what,
      at: Date.now(),
      sheetId: null,
    });
  };

  return {
    removeScenario: (scenarioId) => {
      if (get().scenarioEdit?.scenarioId === scenarioId) leaveScenario();
      commit((sheet) => {
        const next = sheet.scenarios.filter((s2) => s2.id !== scenarioId);
        return next.length === sheet.scenarios.length ? sheet : { ...sheet, scenarios: next };
      });
      if (scenarioId in get().scenarioShares && !liveSheet(get()).scenarios.some((s2) => s2.id === scenarioId)) {
        get().unshareScenario(scenarioId);
      }
    },

    editScenario: (scenarioId) => {
      const st = get();
      if (!st.sheet.scheduleEnabled) return "This sheet has no schedule enabled, so it has no scenarios to edit.";
      if (st.scenarioEdit?.scenarioId === scenarioId) return null;
      if (!st.sheet.scenarios.some((x) => x.id === scenarioId)) return `No scenario with id ${scenarioId}.`;
      leaveScenario();
      const from = get();
      holdRecomputed(from.sheet);
      const scenario = from.sheet.scenarios.find((x) => x.id === scenarioId)!;
      const entry = contentOf(scenario);
      const working: Sheet = { ...from.sheet, ...entry };
      const workingSheets = syncProjectSheets(from.sheets, working);
      set({
        scenarioEdit: { scenarioId, live: contentOf(from.sheet), entry, livePast: from.past, liveFuture: from.future },
        sheet: working,
        ...gated(working, null, workingSheets),
        formulas: recomputeFormulas(working, workingSheets),
        past: [],
        future: [],
        editing: false,
      });
      return null;
    },

    stopEditingScenario: () => leaveScenario(),

    shareScenario: (scenarioId, at) => {
      const st = get();
      const scenario = liveSheet(st).scenarios.find((x) => x.id === scenarioId);
      if (!scenario) {
        return roomScenarioOf(st, scenarioId)
          ? "That scenario is shared by somebody else; only the person who shared it can share or unshare it."
          : `No scenario with id ${scenarioId} on this schedule.`;
      }
      const clash = sameIdSharedByColleague(st, scenarioId);
      if (clash) return sameIdWords(scenario.name, clash);
      if (scenarioId in st.scenarioShares) return null;
      const encoded = encodeSharedScenario(scenario, { sharedBy: "-", sharedByName: "", sharedAt: at });
      if (!encoded.ok) return encoded.reason;
      set({ scenarioShares: { ...st.scenarioShares, [scenarioId]: at } });
      return null;
    },

    unshareScenario: (scenarioId) => {
      const st = get();
      if (!(scenarioId in st.scenarioShares)) {
        return roomScenarioOf(st, scenarioId)
          ? "That scenario is shared by somebody else; only the person who shared it can unshare it."
          : "That scenario is not shared with the room.";
      }
      const { [scenarioId]: _gone, ...rest } = st.scenarioShares;
      const sharedScenarios = st.sharedScenarios.filter((r) => !(r.mine && r.scenario.id === scenarioId));
      if (st.scenarioEdit?.readOnly && st.scenarioEdit.scenarioId === scenarioId) leaveScenario();
      set({ scenarioShares: rest, ...(sharedScenarios.length !== st.sharedScenarios.length ? { sharedScenarios } : {}) });
      return null;
    },

    shareScenarioAsCopy: (scenarioId, at) => {
      const original = liveSheet(get()).scenarios.find((x) => x.id === scenarioId);
      if (!original) return { error: `No scenario with id ${scenarioId} on this schedule.` };
      const copy: Scenario = { ...structuredClone(original), id: newId("scenario"), name: `${original.name} (copy)` };
      const encoded = encodeSharedScenario(copy, { sharedBy: "-", sharedByName: "", sharedAt: at });
      if (!encoded.ok) return { error: encoded.reason };
      if (get().scenarioEdit?.readOnly) {
        const nextLive = { ...get().sheet, scenarios: [...get().sheet.scenarios, copy] };
        const st = get();
        const updatedLiveSheet = { ...liveSheet(st), scenarios: nextLive.scenarios };
        set({
          sheet: nextLive,
          sheets: syncProjectSheets(st.sheets, updatedLiveSheet),
          dirty: true,
        });
      } else {
        commit((sheet) => ({ ...sheet, scenarios: [...sheet.scenarios, copy] }));
      }
      const refused = get().shareScenario(copy.id, at);
      return refused ? { error: refused } : { copy };
    },

    applyRemoteScenario: (scenarioId, shared, mine) => {
      const st = get();
      const at = st.sharedScenarios.findIndex((r) => r.scenario.id === scenarioId);
      const sharedScenarios = [...st.sharedScenarios];
      if (shared) {
        const entry: RoomScenario = { ...shared, mine };
        if (at >= 0) sharedScenarios[at] = entry;
        else sharedScenarios.push(entry);
      } else if (at >= 0) {
        sharedScenarios.splice(at, 1);
      }
      let scenarioShares = st.scenarioShares;
      if (shared && mine && !(scenarioId in scenarioShares)) scenarioShares = { ...scenarioShares, [scenarioId]: shared.sharedAt };
      if (!shared && scenarioId in scenarioShares) {
        const { [scenarioId]: _gone, ...rest } = scenarioShares;
        scenarioShares = rest;
      }
      const gone = !shared && at >= 0 ? st.sharedScenarios[at]! : null;
      const edit = get().scenarioEdit;
      const wasOpen = !!gone && !!edit?.readOnly && edit.scenarioId === scenarioId;
      const announced: ScenarioUnshared | null =
        gone && !(gone.mine && liveSheet(st).scenarios.some((x) => x.id === scenarioId))
          ? { scenarioId, name: gone.scenario.name, by: gone.mine ? "you, from another copy of this schedule," : gone.sharedByName || gone.sharedBy, wasOpen }
          : null;
      set({ sharedScenarios, scenarioShares, ...(announced ? { scenarioUnshared: announced } : {}) });

      if (!edit?.readOnly || edit.scenarioId !== scenarioId) return;
      if (!shared) {
        leaveScenario();
        useNoticeStore
          .getState()
          .show(
            `“${gone?.scenario.name ?? "The scenario"}” is no longer shared — ${announced?.by ?? "its sharer"} unshared it — so it has closed and the live schedule is back.`,
          );
        return;
      }
      const entry = contentOf(shared.scenario);
      const working: Sheet = { ...get().sheet, ...entry };
      const workingSheets = syncProjectSheets(get().sheets, working);
      set({
        scenarioEdit: { ...edit, entry },
        sheet: working,
        ...gated(working, null, workingSheets),
        formulas: recomputeFormulas(working, workingSheets),
      });
    },

    clearRoomScenarios: () => {
      if (get().scenarioEdit?.readOnly) leaveScenario();
      if (get().sharedScenarios.length === 0 && Object.keys(get().scenarioShares).length === 0) return;
      set({ sharedScenarios: [], scenarioShares: {} });
    },

    viewScenario: (scenarioId) => {
      const st = get();
      if (!st.sheet.scheduleEnabled) return "This sheet has no schedule enabled, so it has no scenarios to open.";
      const room = roomScenarioOf(st, scenarioId);
      if (!room) {
        return liveSheet(st).scenarios.some((x) => x.id === scenarioId)
          ? get().editScenario(scenarioId)
          : `No scenario with id ${scenarioId}.`;
      }
      if (st.scenarioEdit?.scenarioId === scenarioId) return null;
      leaveScenario();
      const from = get();
      holdRecomputed(from.sheet);
      const entry = contentOf(room.scenario);
      const working: Sheet = { ...from.sheet, ...entry };
      const workingSheets = syncProjectSheets(from.sheets, working);
      set({
        scenarioEdit: { scenarioId, live: contentOf(from.sheet), entry, livePast: from.past, liveFuture: from.future, readOnly: true },
        sheet: working,
        ...gated(working, null, workingSheets),
        formulas: recomputeFormulas(working, workingSheets),
        past: [],
        future: [],
        editing: false,
      });
      return null;
    },

    mergeScenario: (scenarioId, acceptedRowIds) => {
      const room = roomScenarioOf(get(), scenarioId);
      if (get().scenarioEdit && acceptedRowIds.length > 0) leaveScenario();
      const before = get().sheet;
      commit((sheet) => {
        const scenario = sheet.scenarios.find((s2) => s2.id === scenarioId) ?? room?.scenario;
        if (!scenario || acceptedRowIds.length === 0) return sheet;
        return { ...sheet, ...mergeScenarioInto(sheet, scenario, acceptedRowIds) };
      });
      if (get().sheet !== before) recordInThread(scenarioId, room, `Merged ${acceptedRowIds.length} task${acceptedRowIds.length === 1 ? "" : "s"} from it into the live schedule.`);
    },

    adoptScenario: (scenarioId) => {
      const own = liveSheet(get()).scenarios.some((s2) => s2.id === scenarioId);
      const room = own ? null : roomScenarioOf(get(), scenarioId);
      if (!own && !room) return null;
      if (get().scenarioEdit) leaveScenario();
      const before = get().sheet;
      const scenario = before.scenarios.find((s2) => s2.id === scenarioId) ?? room!.scenario;
      const added = adoptionColumns(before, scenario).map((c) => String(c.id));
      commit((sheet) => ({
        ...sheet,
        ...mergeScenarioInto(sheet, scenario, adoptionRowIds(sheet, scenario)),
        columns: adoptedColumns(sheet, scenario),
      }));
      if (added.length > 0) growFreezeFor(set, get, before, added);
      if (get().sheet !== before) recordInThread(scenarioId, room, "Adopted it into the live schedule.");
      return added;
    },

    applyRemoteCells: (writes, options) => {
      if (writes.length === 0) return;
      if (options?.inOrder && writes.length > 1) {
        if (applyRemote(remoteCells(writes), { unlessCycle: true })) return;
        for (const w of writes) applyRemote(remoteCells([w]));
        return;
      }
      applyRemote(remoteCells(writes));
    },

    applyRemoteRow: (op) =>
      applyRemote((sheet) => {
        const rows = placeRemoteRow(sheet.rows, op);
        return rows === sheet.rows ? sheet : { ...sheet, rows };
      }),

    applyRemoteRows: (ops) => {
      if (ops.length === 0) return;
      applyRemote((sheet) => {
        let rows = sheet.rows;
        for (const op of ops) rows = placeRemoteRow(rows, op);
        return rows === sheet.rows ? sheet : { ...sheet, rows };
      });
    },

    applyRemoteRowDelete: (rowId) =>
      applyRemote((sheet) => {
        if (!sheet.rows.some((r) => r.id === rowId)) return sheet;
        const doomed = new Set<RowId>([rowId, ...descendantsOf(sheet.rows, rowId).map((r) => r.id)]);
        const snapshotted = snapshotBrokenHammocks(sheet, get().scenarioEdit ? null : get().derived, doomed);
        return { ...sheet, rows: snapshotted.filter((r) => !doomed.has(r.id)) };
      }),

    applyRemoteResourceCalendar: (resourceId, value) => {
      let parsedOk = true;
      applyRemote((sheet) => {
        let nextCalendars: Sheet["resourceCalendars"];
        if (value === null) {
          if (!(resourceId in sheet.resourceCalendars)) return sheet;
          nextCalendars = { ...sheet.resourceCalendars };
          delete nextCalendars[resourceId];
        } else {
          const parsed = ResourceCalendarSchema.safeParse(value);
          if (!parsed.success) {
            parsedOk = false;
            return sheet;
          }
          nextCalendars = { ...sheet.resourceCalendars, [resourceId]: parsed.data };
        }
        return { ...sheet, resourceCalendars: nextCalendars };
      });
      return parsedOk;
    },

    applyRemoteMoodboard: (value) => {
      let parsedOk = true;
      applyRemote((sheet) => {
        if (value === null || value === undefined) {
          if (sheet.moodboard === undefined) return sheet;
          const nextSheet = { ...sheet };
          delete nextSheet.moodboard;
          return nextSheet;
        }
        const parsed = MoodboardLayoutSchema.safeParse(value);
        if (!parsed.success) {
          parsedOk = false;
          return sheet;
        }
        if (JSON.stringify(sheet.moodboard ?? null) === JSON.stringify(parsed.data)) {
          return sheet;
        }
        return { ...sheet, moodboard: parsed.data };
      });
      return parsedOk;
    },

    applyRemoteSummarySync: (value) => {
      let parsedOk = true;
      applyRemote((sheet) => {
        if (value === null || value === undefined) {
          if (sheet.summaryFields === undefined && sheet.summaryScenarios === undefined) return sheet;
          const nextSheet = { ...sheet };
          delete nextSheet.summaryFields;
          delete nextSheet.summaryScenarios;
          return nextSheet;
        }
        const parsed = SheetSummarySyncPayloadSchema.safeParse(value);
        if (!parsed.success) {
          parsedOk = false;
          return sheet;
        }
        const nextFields = parsed.data.summaryFields;
        const nextScenarios = parsed.data.summaryScenarios;
        if (
          JSON.stringify(sheet.summaryFields ?? null) === JSON.stringify(nextFields ?? null) &&
          JSON.stringify(sheet.summaryScenarios ?? null) === JSON.stringify(nextScenarios ?? null)
        ) {
          return sheet;
        }
        const nextSheet = { ...sheet };
        if (nextFields && nextFields.length > 0) nextSheet.summaryFields = nextFields;
        else delete nextSheet.summaryFields;
        if (nextScenarios && nextScenarios.length > 0) nextSheet.summaryScenarios = nextScenarios;
        else delete nextSheet.summaryScenarios;
        return nextSheet;
      });
      return parsedOk;
    },

    applyRemoteRecurrence: (summaryId, value) => {
      let parsedOk = true;
      applyRemote((sheet) => {
        let next: Sheet["recurrences"];
        if (value === null) {
          if (!(summaryId in (sheet.recurrences ?? {}))) return sheet;
          next = { ...(sheet.recurrences ?? {}) };
          delete next[summaryId];
        } else {
          const parsed = RecurrenceSchema.safeParse(value);
          if (!parsed.success) {
            parsedOk = false;
            return sheet;
          }
          next = { ...(sheet.recurrences ?? {}), [summaryId]: parsed.data };
        }
        return { ...sheet, recurrences: next };
      });
      return parsedOk;
    },

    applyRemoteColumn: (columnId, value, after) => {
      if (value !== null && (typeof value !== "object" || Array.isArray(value))) return "unreadable";
      const live = liveSheet(get());
      const local = live.columns.find((c) => c.id === columnId);
      if (!validateColumnOp({ columnId, value: value as Record<string, unknown> | null }, live.columns).ok) {
        return "system-column";
      }
      const column = value === null ? null : fromWireColumn(columnId, value, local);
      if (value !== null && column === null) return "unreadable";
      applyRemote((sheet) => applyColumnChange(sheet, columnId, column, after));
      const creating = !local && column !== null;
      const rebase = (stack: Sheet[]): Sheet[] => {
        let changed = false;
        const out = stack.map((snap) => {
          if (snap.id !== live.id) return snap;
          let col = column;
          if (col) {
            const held = snap.columns.find((c) => c.id === columnId);
            const { width: _w, hidden: _h, ...shared } = col;
            col = { ...shared, ...(held?.width !== undefined ? { width: held.width } : {}), ...(held?.hidden !== undefined ? { hidden: held.hidden } : {}) };
          }
          const next = applyColumnChange(snap, columnId, col, after, creating);
          if (next === snap) return snap;
          changed = true;
          const onUndo = frozenOnUndo.get(snap);
          if (onUndo) frozenOnUndo.set(next, onUndo);
          const onRedo = frozenOnRedo.get(snap);
          if (onRedo) frozenOnRedo.set(next, onRedo);
          return next;
        });
        return changed ? out : stack;
      };
      const st = get();
      if (st.scenarioEdit) {
        const edit = st.scenarioEdit;
        set({ scenarioEdit: { ...edit, livePast: rebase(edit.livePast), liveFuture: rebase(edit.liveFuture) } });
      } else {
        set({ past: rebase(st.past), future: rebase(st.future) });
      }
      return null;
    },
  };
}
