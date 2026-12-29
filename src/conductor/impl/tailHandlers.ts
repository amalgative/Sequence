import { store } from "./handlerHelpers";
import { isFormula, parse } from "../../engine/formula/parse";
import { dropdownColorsOf, isMultiSelectDropdown, valuesFor } from "../../model/dropdownValues";
import { choiceContext, choicesFor, visibleChoices } from "../../model/cellChoices";
import { DEFAULT_SYMBOL_SET } from "../../model/symbols";
import { checkColumnRules } from "../../model/columnRules";
import { columnDateFormat } from "../../model/displayFormat";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { serializeScheduleStatus } from "../../model/scheduleStatus";
import { buildScheduleStatusDocument } from "../../model/scheduleStatusExport";
import { openPanel } from "../../model/viewSurfaces";
import { readSetting, searchSettings, validateSetting } from "../../model/settingsTree";
import { useSettingsStore } from "../../state/settingsStore";
import { useNotificationsStore } from "../../state/notificationsStore";
import { useKeybindingsStore } from "../../state/keybindingsStore";
import { useWorkspaceSettingsStore } from "../../state/workspaceSettingsStore";
import { LADDER, explainScope, resolveScope } from "../../model/settingScope";
import { unreadCount, notificationsToCsv } from "../../model/notification";
import { scenarioThreadOf } from "../../model/scenarioShare";
import { rowLabel } from "../../model/rowLabel";
import { scenariosSheet } from "../../store/sheetStore";
import { usePermissionsStore } from "../../state/permissionsStore";
import { parseChord, keys } from "../../keys";
import { bindRefusal, chordConflicts, moveKey, resetKeys } from "../../state/keybindingsEdit";
import type * as _AT from "../actions/tailActions";


export const h_quantity_import: (args: _AT.P_quantity_import) => unknown = ({ text }) => {
    const outcome = store().importQuantities(text);
    if ("refused" in outcome) throw new Error(outcome.refused);
    return outcome;
  };
export const h_schedule_exportStatus: (args: _AT.P_schedule_exportStatus) => unknown = ({ projectNumber, preset }) => {
    const { sheet, derived } = store();
    // ⚠ A sheet the engine will not schedule has no dates to export, and a document of invented
    // ones would colour a model from nothing. Refused with the reason rather than emitted empty.
    if (!derived) {
      throw new Error(
        "This sheet has no schedule to export — turn scheduling on, and fix any dependency cycle first.",
      );
    }
    const document = buildScheduleStatusDocument(sheet, derived, {
      name: sheet.name,
      number: projectNumber ?? "",
    });
    const stem = (sheet.name || "schedule").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "schedule";
    const filenameSuffix = preset === "draft-bim" ? "-draft-4d" : preset === "redline-4d" ? "-redline-4d" : "";
    const targetApp = preset === "draft-bim" ? "Draft BIM" : preset === "redline-4d" ? "Redline 3D" : "Build / 4D";
    const phaseNames = [...new Set(document.entries.filter((e) => e.kind === "phase").map((e) => e.key))].sort();
    return {
      text: serializeScheduleStatus(document),
      dataDate: document.dataDate,
      phases: document.entries.filter((e) => e.kind === "phase").length,
      links: document.entries.filter((e) => e.kind === "link").length,
      preset,
      targetApp,
      filename: `${stem}${filenameSuffix}.amsts`,
      phaseNames,
      // ⚠ Reported, because zero is the answer a person needs explaining: nothing is bound to a
      // Build link yet, so there is nothing for Build to colour and the document is honest but
      // empty. Silence here would read as a broken export.
      note:
        document.entries.length === 0
          ? "No row is bound to a Build quantity, so this document colours nothing. Import a " +
            "quantity-link document and bind a row first."
          : null,
    };
  };
export const h_quantity_bind: (args: _AT.P_quantity_bind) => unknown = ({ rowId, columnId, linkId, text }) => {
    const outcome = store().importQuantities(text);
    if ("refused" in outcome) throw new Error(outcome.refused);
    const link = outcome.links.find((l) => l.id === linkId);
    if (!link) {
      throw new Error(
        `That document has no link "${linkId}". It carries: ${outcome.links.map((l) => l.id).join(", ") || "(none)"}`,
      );
    }
    store().bindQuantity(rowId as never, columnId as never, link);
    return { rowId, columnId, linkId, value: link.value, unit: link.unit, basis: link.basisText };
  };
export const h_quantity_accept: (args: _AT.P_quantity_accept) => unknown = ({ rowId, columnId }) => {
    const r = rowId ?? store().selection.rowId;
    const c = columnId ?? store().selection.columnId;
    if (!r || !c) throw new Error("Select the quantity cell to accept, or name a row and column.");
    store().acceptQuantity(r as never, c as never);
    return { rowId: r, columnId: c };
  };
export const h_notifications_list: (args: _AT.P_notifications_list) => unknown = ({ unreadOnly }) => {
    const s = useNotificationsStore.getState();
    const me = useSettingsStore.getState().settings.collab.identity || "";
    const rows = [...s.notifications]
      .reverse()
      .filter((n) => (unreadOnly ? !n.read : true))
      .map((n) => ({
        id: n.id,
        at: n.at,
        kind: n.kind,
        cause: n.cause,
        actor: n.actor,
        rowId: n.rowId,
        read: n.read,
        heldFor: n.heldFor,
      }));
    return {
      // ⚠ Reported even when zero: an empty centre with no identity set means
      // "nothing can be addressed to you", which is a different fact from
      // "nothing happened", and an agent cannot tell them apart otherwise.
      identity: me || null,
      unread: unreadCount(s.notifications, me),
      total: s.notifications.length,
      notifications: rows,
    };
  };
export const h_notifications_exportCsv: (args: _AT.P_notifications_exportCsv) => unknown = ({ unreadOnly, kind, query }) => {
    const notifStore = useNotificationsStore.getState();
    const state = store();
    const sheet = state.sheet;
    const scenarioNames = new Map(scenariosSheet(state).scenarios.map((x) => [x.id, x.name]));
    const resolveRowName = (rowId: string) => {
      const thread = scenarioThreadOf(rowId);
      if (thread) {
        const named = scenarioNames.get(thread.scenarioId);
        return named ? `scenario ${named}` : "scenario conversation";
      }
      return rowLabel(sheet.rows, sheet.columns, rowId);
    };
    const q = (query ?? "").trim().toLowerCase();
    const filtered = [...notifStore.notifications].reverse().filter((n) => {
      if (unreadOnly && n.read) return false;
      if (kind === "mention" && n.kind !== "mention") return false;
      if (kind === "alert" && n.kind !== "alert") return false;
      if (q) {
        const hay = `${n.cause} ${n.actor ?? ""} ${n.kind} ${n.rowId ? resolveRowName(n.rowId) : ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-notifications.csv`,
      csv: notificationsToCsv(filtered, resolveRowName),
      count: filtered.length,
    };
  };
export const h_notifications_read: (args: _AT.P_notifications_read) => unknown = ({ id, all, read }) => {
    const s = useNotificationsStore.getState();
    if (all) {
      s.markAllRead();
      return { marked: "all" };
    }
    if (!id) return { error: "Name a notification id, or pass all: true. Call notifications.list for the ids." };
    if (!s.notifications.some((n) => n.id === id)) {
      return { error: `No such notification: ${id}. Call notifications.list for the ids.` };
    }
    s.markRead(id, read ?? true);
    return { id, read: read ?? true };
  };
export const h_notifications_follow: (args: _AT.P_notifications_follow) => unknown = ({ target, rowId, viewId, filter, cadence }) => {
    const s = useNotificationsStore.getState();
    if (target === "sheet") {
      const sub = s.subscribe({ kind: "sheet" }, cadence ?? null);
      return { id: sub.id, following: "this schedule", cadence: sub.cadence };
    }
    if (target === "row") {
      const r = rowId ?? store().selection.rowId;
      if (!r) return { error: "Select a row to follow, or name one with rowId." };
      if (!store().sheet.rows.some((x) => String(x.id) === String(r))) {
        return { error: `No such row: ${r}` };
      }
      const sub = s.subscribe({ kind: "row", rowId: r as never }, cadence ?? null);
      return { id: sub.id, following: `row ${r}`, cadence: sub.cadence };
    }
    if (target === "filter") {
      // ⚠ Refused rather than defaulted. An empty filter matches every row, so a
      // caller who forgot the argument would silently get a SHEET subscription
      // wearing a filter's name — the quiet wrong answer this repo keeps finding.
      if (!filter || filter.conditions.length === 0) {
        return { error: "Give a filter with at least one condition. An empty filter follows the whole schedule — use target: \"sheet\" if that is what you mean." };
      }
      const sub = s.subscribe({ kind: "filter", filter }, cadence ?? null);
      return { id: sub.id, following: `a filter of ${filter.conditions.length} condition(s)`, cadence: sub.cadence };
    }
    if (!viewId) return { error: "Name a view with viewId. Call view.list for the ids." };
    if (!store().sheet.views.some((v) => String(v.id) === viewId)) {
      return { error: `No such view: ${viewId}. Call view.list for the ids.` };
    }
    const sub = s.subscribe({ kind: "view", viewId: viewId as never }, cadence ?? null);
    return { id: sub.id, following: `view ${viewId}`, cadence: sub.cadence };
  };
export const h_notifications_unfollow: (args: _AT.P_notifications_unfollow) => unknown = ({ id }) => {
    const s = useNotificationsStore.getState();
    if (!s.subscriptions.some((x) => x.id === id)) {
      return { error: `No such subscription: ${id}. Call notifications.following for the ids.` };
    }
    s.unsubscribe(id);
    return { unfollowed: id };
  };
export const h_notifications_following = () => ({
    digestDefault: useSettingsStore.getState().settings.notifications.digest,
    subscriptions: useNotificationsStore.getState().subscriptions.map((s) => ({
      id: s.id,
      target: s.target,
      cadence: s.cadence,
      inherits: s.cadence === null,
    })),
  });
export const h_notifications_open = () => {
    openPanel("notifications");
    const s = useNotificationsStore.getState();
    const me = useSettingsStore.getState().settings.collab.identity || "";
    return { unread: unreadCount(s.notifications, me), total: s.notifications.length };
  };
export const h_keys_list: (args: _AT.P_keys_list) => unknown = ({ command }) => {
    const all = keys.all().filter((b) => (command ? b.command === command : true));
    return {
      platform: keys.platformInfo,
      bindings: all.map((b) => ({
        key: b.chord,
        command: b.command,
        when: b.when ?? null,
        title: b.title ?? null,
        source: b.source,
      })),
      // ⚠ `problems` accumulated in the registry from the day it was written
      // with NO consumer at all, and this action was the first to surface them.
      // ⚠ It is no longer the only one: `ShortcutsSettings.tsx` renders them
      // under "Could not be read", and says in its own comment that they were
      // "reported to nobody until `keys.list` landed". **Corrected 2026-08-22 —
      // this said "nothing else reads them", which was true when written.**
      // ⚠ Both still matter: a person reads the panel, an agent reads this.
      problems: keys.problems.map((p) => ({
        key: p.binding.key,
        command: p.binding.command,
        source: p.source,
        reason: p.reason,
      })),
      userLayer: useKeybindingsStore.getState().bindings,
    };
  };
export const h_keys_bind: (args: _AT.P_keys_bind) => unknown = async ({ key, command, when, replaces }) => {
    // ⚠ The screen and this action are one door: both refuse here, both move through `moveKey`.
    const refused = bindRefusal(key, command);
    if (refused) return { error: refused };
    if (replaces !== undefined) return moveKey({ key, command, when, replaces });
    const shadows = command.startsWith("-") ? [] : chordConflicts(parseChord(key)!, command);
    const store = useKeybindingsStore.getState();
    // ⚠ Replace by chord+command so binding the same pair twice does not grow the
    // file — the registry would resolve it identically, and a file that silently
    // accumulates duplicates is one nobody can read afterwards.
    const rest = store.bindings.filter((b) => !(b.key === key && b.command === command));
    const next = [...rest, { key, command, ...(when === undefined ? {} : { when }) }];
    await store.setBindings(next);
    return { bound: { key, command, when: when ?? null }, appliesOn: "now", total: next.length, shadows };
  };
export const h_keys_reset: (args: _AT.P_keys_reset) => unknown = async ({ key, command }) => {
    if (key !== undefined || command !== undefined) return resetKeys({ key, command });
    const had = useKeybindingsStore.getState().bindings.length;
    await useKeybindingsStore.getState().reset();
    return { cleared: had, appliesOn: "now" };
  };
export const h_settings_scope: (args: _AT.P_settings_scope) => unknown = ({ path }) => {
    const ws = useWorkspaceSettingsStore.getState().values[path];
    const proj = useSettingsStore.getState().project[path];
    const r = resolveScope({
      ...(ws === undefined ? {} : { workspace: ws }),
      ...(proj === undefined ? {} : { project: proj }),
    });
    return {
      path,
      // ⚠ Reported beside the ladder, never folded into it — see the action's note.
      userValue: readSetting(useSettingsStore.getState().settings, path),
      applies: r.value,
      scope: r.scope,
      lockedBy: r.lockedBy,
      ignored: r.ignored,
      explanation: explainScope(r),
      ladder: LADDER,
      stored: { workspace: ws ?? null, project: proj ?? null, sheet: null, view: null },
    };
  };
export const h_settings_setWorkspace: (args: _AT.P_settings_setWorkspace) => unknown = async ({ path, value, locked, clear }) => {
    const def = searchSettings("").find((x) => x.setting.path === path);
    if (!def) {
      return { error: `No such setting: ${path}. Call settings.list for the paths.` };
    }
    const store = useWorkspaceSettingsStore.getState();
    if (clear) {
      await store.clear(path);
      return { path, cleared: true };
    }
    // ⚠ Validated through the TREE's declared type, not `UserSettingsSchema` —
    // its fields are `.catch(default)` so a bad value is SUBSTITUTED rather than
    // rejected, and `safeParse` cannot validate input at all. `settings.set`
    // records the same reasoning.
    const bad = validateSetting(def.setting.type, value);
    if (bad) return { error: `${path}: ${bad}` };
    await store.set(path, value, locked);
    return { path, value, locked: locked ?? false, scope: "workspace" };
  };
export const h_column_setHeaderStyle: (args: _AT.P_column_setHeaderStyle) => unknown = ({ columnId, angle, align, clear }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };
    if (clear) {
      store().setColumnHeaderStyle(id as never, { angle: null, align: null });
      return { columnId: id, angle: null, align: null };
    }
    if (angle === undefined && align === undefined) {
      return { error: "Nothing to set — give an angle, an alignment, or clear: true." };
    }
    store().setColumnHeaderStyle(id as never, { angle, align });
    const now = store().sheet.columns.find((c) => c.id === id)!;
    return { columnId: id, angle: now.headerAngle ?? null, align: now.headerAlign ?? null };
  };
export const h_column_setDateFormat: (args: _AT.P_column_setDateFormat) => unknown = ({ columnId, format, clear }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };
    if (col.type !== "date") return { error: `“${col.name}” is not a date column.` };
    if (!clear && format === undefined) {
      return { error: "Nothing to set — give a date format, or clear: true." };
    }
    store().setColumnDateFormat(id as never, clear ? null : (format ?? null));
    const updated = store().sheet.columns.find((c) => c.id === id);
    return { columnId: id, format: columnDateFormat(updated) };
  };
export const h_column_setValues: (args: _AT.P_column_setValues) => unknown = ({ columnId, values, colors, multiSelect }) => {
    const s = store();
    const column = s.sheet.columns.find((c) => c.id === columnId);
    if (!column) return { error: `No column: ${columnId}` };
    /**
     * ⚠ Refused on a non-dropdown rather than stored and ignored. Three of the
     * four readers key on the column being a dropdown, so a list on a text
     * column would be data nothing ever reads — the exact shape this whole
     * change exists to remove.
     */
    if (column.type !== "dropdown") {
      return { error: `“${column.name}” is a ${column.type} column; only a dropdown offers a list of values.` };
    }
    s.setColumnValues(column.id, values, { colors, multiSelect });
    const after = store().sheet.columns.find((c) => c.id === columnId)!;
    const afterColors = dropdownColorsOf(after);
    return {
      columnId,
      values: valuesFor(after),
      stored: (after.options.values as string[] | undefined) ?? null,
      ...(Object.keys(afterColors).length > 0 ? { colors: afterColors } : {}),
      ...(isMultiSelectDropdown(after) ? { multiSelect: true } : {}),
    };
  };
export const h_column_choices: (args: _AT.P_column_choices) => unknown = ({ column: wanted, query }) => {
    const s = store();
    const columns = s.sheet.columns;
    const needle = wanted?.trim().toLowerCase();
    const column = wanted
      ? (columns.find((c) => c.id === wanted) ?? columns.find((c) => c.name.toLowerCase() === needle))
      : columns.find((c) => c.id === s.selection.columnId);
    if (!column) {
      return {
        error: wanted
          ? `No column "${wanted}". This sheet has: ${columns.map((c) => c.name).join(", ")}.`
          : "Select a column first, or name one.",
      };
    }
    const offered = choicesFor(
      column,
      choiceContext({
        pool: useResourcePoolStore.getState().pool,
        grants: usePermissionsStore.getState().assignments,
        collab: useSettingsStore.getState().settings.collab,
        columns,
        rows: s.sheet.rows,
        sheets: s.sheets,
        activeSheetId: s.sheet.id,
        activeRowId: s.selection.rowId ?? undefined,
      }),
    );
    if (!offered) {
      return { error: `“${column.name}” is a ${column.type} column, which has no list to choose from.` };
    }
    const shown = query ? visibleChoices(offered.choices, query, "", offered.many) : offered.choices;
    return {
      columnId: column.id,
      name: column.name,
      type: column.type,
      ...(column.type === "symbol" ? { symbolSet: column.options.symbolSet ?? DEFAULT_SYMBOL_SET } : {}),
      free: offered.free,
      many: offered.many,
      choices: shown.map((c) => ({
        value: c.value,
        ...(c.glyph ? { mark: c.glyph } : {}),
        ...(c.hint ? { from: c.hint } : {}),
      })),
    };
  };
export const h_column_setFormula: (args: _AT.P_column_setFormula) => unknown = ({ columnId, formula, clear }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };

    if (clear) {
      store().setColumnFormula(id as never, null);
      return { columnId: id, formula: null };
    }
    if (formula === undefined) {
      return { error: "Pass a formula, or `clear: true` to remove the one that is there." };
    }
    /*
     * \u26a0\u26a0 REFUSED HERE RATHER THAN AT EVALUATION. An unparseable column formula would
     * otherwise produce the same error on EVERY ROW of the column at once \u2014 a wall of identical
     * red that says nothing about where it came from. The parser's own message is better than
     * anything this could write, so it is passed through.
     */
    if (!isFormula(formula)) {
      return { error: `A formula starts with "=". Got: ${formula}` };
    }
    try {
      parse(formula);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
    store().setColumnFormula(id as never, formula);
    return { columnId: id, formula };
  };
export const h_column_setValidation: (args: _AT.P_column_setValidation) => unknown = ({ columnId, clear, ...rules }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };

    if (clear) {
      store().setColumnValidation(id as never, null);
      return { columnId: id, validation: null };
    }
    // ⚠ MERGED onto what is there, not replaced. An agent setting `required`
    // must not silently drop a `pattern` somebody authored — the params are all
    // optional precisely so a caller can change one rule, and a replace would
    // make every partial call a destructive one.
    const next = { ...(col.validation ?? {}) };
    for (const [k, v] of Object.entries(rules)) {
      if (v === undefined) continue;
      // ⚠ null REMOVES the rule; undefined left it alone two lines up. Storing
      // the null instead would put it through `ColumnValidationSchema`, whose
      // fields are optional and not nullable, and the sheet would stop parsing.
      if (v === null) delete (next as Record<string, unknown>)[k];
      else (next as Record<string, unknown>)[k] = v;
    }
    /**
     * ⚠⚠ The SAME check the dialog runs — `model/columnRules.ts`. A rule refused
     * in one surface and accepted in the other is a limit on the person rather
     * than on the data, and this is the surface an agent uses.
     *
     * ⚠ A bad pattern is refused HERE rather than stored and swallowed later:
     * `validate()` catches a broken regex and returns null, "a config bug, not
     * the user's problem", which is right at checking time and wrong at
     * authoring time — it would accept the rule and then never enforce it.
     */
    const problem = checkColumnRules(next);
    if (problem) return { error: problem };
    store().setColumnValidation(id as never, next);
    return { columnId: id, validation: next };
  };
