import { idleReason, store } from "./handlerHelpers";
import { findSystemColumn } from "../../model/column";
import { viewIsShareable, effectiveRole, explainVerdict, permissionsMatrixToCsv, serverRole, viewExposure, type ScopePath } from "../../model/permissions";
import { shiftHours, shiftMinutes } from "../../model/shifts";
import { DEFAULT_CALENDAR } from "../../engine/calendar/calendar";
import { isResourceCalendarId } from "../../engine/resourceCalendar";
import { useSheetStore } from "../../store/sheetStore";
import { openPanel } from "../../model/viewSurfaces";
import { PLANNED_SECTIONS, SETTINGS_TREE, provenanceOf, readSetting, searchSettings, validateSetting, writeSetting } from "../../model/settingsTree";
import { DEFAULT_SETTINGS, parseSettings } from "../../engine/settings/schema";
import { useProfilesStore } from "../../state/profilesStore";
import { useSettingsStore } from "../../state/settingsStore";
import { usePermissionsStore } from "../../state/permissionsStore";
import { matchesFilter } from "../../model/arrange";
import type * as _AT from "../actions/permissionSettingsActions";

const perms = () => usePermissionsStore.getState();

export const h_permission_list = () => {
    const { sheet } = useSheetStore.getState();
    const { assignments, dynamicViews } = perms();
    return {
      enforced: false,
      enforcedBy: "the collaboration server, from Phase 4",
      assignments: assignments.map((a) => ({
        id: a.id,
        who: `${a.principal.kind}:${a.principal.id}`,
        role: a.role,
        scope: a.scope,
        object: a.objectId || "(all)",
        // The wire vocabulary, so the two models cannot drift unnoticed (D12).
        serverRole: serverRole(a.role),
      })),
      dynamicViews: dynamicViews.map((v) => ({
        id: v.id,
        name: v.name,
        ...viewExposure(sheet, v, (rowId) => {
          const r = sheet.rows.find((x) => x.id === rowId);
          return r ? matchesFilter(sheet, r, { filter: v.rows }) : false;
        }),
      })),
    };
  };
export const h_permission_explain: (args: _AT.P_permission_explain) => unknown = ({ principal, groups }) => {
    const { sheet } = useSheetStore.getState();
    const path: ScopePath = {
      workspace: "",
      project: "",
      sheet: sheet.id,
      report: "",
      dashboard: "",
      view: "",
    };
    const e = effectiveRole(perms().assignments, path, { id: principal, groups });
    return {
      role: e.role,
      // ⚠ `null` rather than a default. Absence is not "viewer" (§14.1's table
      // starts at a granted role), and a default here would report read access to
      // every person nobody had thought about.
      via: e.via?.id ?? null,
      groupsConsidered: e.groups,
      grants: e.considered.map((c) => ({
        id: c.assignment.id,
        who: `${c.assignment.principal.kind}:${c.assignment.principal.id}`,
        role: c.assignment.role,
        scope: c.assignment.scope,
        inForce: c.lostBecause === null,
        lostBecause: c.lostBecause,
        explanation: explainVerdict(c),
      })),
      enforced: false,
    };
  };
export const h_permission_assign: (args: _AT.P_permission_assign) => unknown = ({ principal, kind, role, scope, objectId }) => {
    const a = perms().addAssignment({
      principal: { kind, id: principal },
      role,
      scope,
      objectId: objectId ?? "",
    });
    return { assigned: a.id, who: principal, role, scope, enforced: false };
  };
export const h_permission_revoke: (args: _AT.P_permission_revoke) => unknown = ({ id }) => {
    if (!perms().assignments.some((a) => a.id === id)) return { error: `No assignment ${id}` };
    perms().removeAssignment(id);
    return { revoked: id };
  };
export const h_permission_listViews = () => {
    const { sheet } = store();
    return {
      // ⚠ `shareable` is reported on every view, because an author finds out at the
      // moment they try to SHARE otherwise — and by then they have written the
      // filter. A view that cannot be shared is still a perfectly good view of your
      // own sheet; it just cannot grant anybody else access.
      views: perms().dynamicViews.map((v) => ({
        id: v.id,
        name: v.name,
        principals: v.principals.length,
        shareable: viewIsShareable(sheet, v),
        exposure: viewExposure(sheet, v, (rowId) => {
          const r = sheet.rows.find((x) => x.id === rowId);
          return r ? matchesFilter(sheet, r, { filter: v.rows }) : false;
        }),
      })),
    };
  };
export const h_permission_createView: (args: _AT.P_permission_createView) => unknown = ({ name }) => {
    if (!name.trim()) return { error: "A dynamic view needs a name." };
    const created = perms().addDynamicView(name.trim());
    return { created: created.name, id: created.id, exposes: "nothing yet" };
  };
export const h_permission_updateView: (args: _AT.P_permission_updateView) => unknown = ({ view, name, columns, editableColumns }) => {
    const found =
      perms().dynamicViews.find((v) => v.id === view) ??
      perms().dynamicViews.find((v) => v.name === view);
    if (!found) return { error: `No dynamic view: ${view}` };

    const { sheet } = store();
    const resolve = (names: string[]) => {
      const ids: string[] = [];
      const unknown: string[] = [];
      for (const n of names) {
        const col = sheet.columns.find((c) => c.id === n) ?? sheet.columns.find((c) => c.name === n);
        if (col) ids.push(col.id);
        else unknown.push(n);
      }
      return { ids, unknown };
    };

    const patch: Record<string, unknown> = {};
    if (name !== undefined) {
      if (!name.trim()) return { error: "A dynamic view needs a name." };
      patch.name = name.trim();
    }
    for (const [key, value] of [
      ["columnIds", columns],
      ["editableColumnIds", editableColumns],
    ] as const) {
      if (!value) continue;
      const { ids, unknown } = resolve(value);
      // Refused whole — a view exposing three of four named columns is a
      // permission that differs from the one the author asked for (invariant 8).
      if (unknown.length) return { error: `No such column: ${unknown.join(", ")}` };
      patch[key] = ids;
    }
    if (Object.keys(patch).length === 0) return { error: "Name at least one thing to change." };

    perms().updateDynamicView(found.id, patch as never);
    const after = perms().dynamicViews.find((v) => v.id === found.id)!;
    return {
      view: after.name,
      // ⚠ Reported after every change, so an author who adds a `contains` condition
      // learns immediately that the view has stopped being shareable — rather than
      // when somebody cannot see their rows.
      shareable: viewIsShareable(sheet, after),
      exposure: viewExposure(sheet, after, (rowId) => {
        const r = sheet.rows.find((x) => x.id === rowId);
        return r ? matchesFilter(sheet, r, { filter: after.rows }) : false;
      }),
    };
  };
export const h_permission_deleteView: (args: _AT.P_permission_deleteView) => unknown = ({ view }) => {
    const found =
      perms().dynamicViews.find((v) => v.id === view) ??
      perms().dynamicViews.find((v) => v.name === view);
    if (!found) return { error: `No dynamic view: ${view}` };
    perms().removeDynamicView(found.id);
    return { deleted: found.name };
  };
export const h_permission_exportMatrixCsv = () => {
    const { sheet } = store();
    const p = perms();
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-permissions.csv`,
      csv: permissionsMatrixToCsv(p.assignments, p.dynamicViews),
      assignments: p.assignments.length,
      views: p.dynamicViews.length,
    };
  };
export const h_settings_list: (args: _AT.P_settings_list) => unknown = ({ query }) => {
    const settings = useSettingsStore.getState().settings;
    const defaults = DEFAULT_SETTINGS;
    return {
      settings: searchSettings(query ?? "").map(({ group, section, setting }) => ({
        path: setting.path,
        label: setting.label,
        group: group.label,
        section: section.label,
        type: setting.type,
        hint: setting.hint,
        scope: setting.scope,
        value: readSetting(settings, setting.path),
        provenance: provenanceOf(settings, defaults, setting.path),
      })),
    };
  };
export const h_settings_set: (args: _AT.P_settings_set) => unknown = ({ path, value }) => {
    const known = searchSettings("").find((s) => s.setting.path === path);
    // ⚠ Refused, not ignored. Invariant 8: a caller that misspells a path must
    // be told, not told nothing while the setting keeps its old value.
    if (!known) return { error: `No such setting: ${path}. Call settings.list for the paths.` };

    // ⚠ Validated against the TREE, not against `UserSettingsSchema`. The schema
    // writes its fields as `.catch(default)` so that a settings file from an
    // older build never throws — which means `safeParse` SUCCEEDS on junk,
    // having quietly substituted the default. It cannot reject, so it cannot
    // validate. The tree's `type` is the same declaration the panel builds its
    // control from. (A test asserting a rejection that never came found this.)
    const bad = validateSetting(known.setting.type, value);
    if (bad) return { error: `${path} rejected that value: ${bad}.` };

    const store = useSettingsStore.getState();
    const was = readSetting(store.settings, path);
    store.setSettings(writeSetting(store.settings, path, value));
    return { path, value: readSetting(useSettingsStore.getState().settings, path), was };
  };
export const h_settings_exportJson = () => {
    const settings = useSettingsStore.getState().settings;
    const profiles = useProfilesStore.getState().profiles;
    return {
      filename: "amalgative-sequence-settings.json",
      json: JSON.stringify({ version: 1, settings, profiles }, null, 2),
      profileCount: profiles.length,
    };
  };
export const h_settings_importJson: (args: _AT.P_settings_importJson) => unknown = ({ json }) => {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(json);
    } catch (e) {
      return { error: `Invalid settings JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (typeof parsedRaw !== "object" || parsedRaw === null) {
      return { error: "Settings JSON must be an object." };
    }
    const obj = parsedRaw as { settings?: unknown; profiles?: unknown };
    let settingsApplied = false;
    if (obj.settings && typeof obj.settings === "object") {
      useSettingsStore.getState().setSettings(parseSettings(obj.settings));
      settingsApplied = true;
    }
    let profilesImported = 0;
    let profilesSkipped = 0;
    if (Array.isArray(obj.profiles)) {
      const imp = useProfilesStore.getState().importProfilesJson(JSON.stringify({ profiles: obj.profiles }));
      profilesImported = imp.imported;
      profilesSkipped = imp.skipped;
    }
    if (!settingsApplied && profilesImported === 0 && profilesSkipped === 0) {
      return { error: "No settings or profiles found in JSON." };
    }
    return { settingsApplied, profilesImported, profilesSkipped };
  };
export const h_settings_resetSection: (args: _AT.P_settings_resetSection) => unknown = ({ sectionId }) => {
    let matchedSection: (typeof SETTINGS_TREE)[number]["sections"][number] | null = null;
    for (const g of SETTINGS_TREE) {
      const sec = g.sections.find((s) => s.id === sectionId);
      if (sec) {
        matchedSection = sec;
        break;
      }
    }
    if (!matchedSection) {
      return { error: `No settings section "${sectionId}".` };
    }
    const storeState = useSettingsStore.getState();
    let next = storeState.settings;
    let resetCount = 0;
    for (const st of matchedSection.settings) {
      const defVal = readSetting(DEFAULT_SETTINGS, st.path);
      if (provenanceOf(next, DEFAULT_SETTINGS, st.path) !== "default") {
        resetCount++;
      }
      next = writeSetting(next, st.path, defVal);
    }
    storeState.setSettings(next);
    return { sectionId, resetCount, total: matchedSection.settings.length };
  };
export const h_schedule_recalculate = () => {
    const s = store();
    const wasStale = s.scheduleStale;
    s.recalculate();
    const after = store();
    return {
      wasOutOfDate: wasStale,
      autoCalculate: after.sheet.schedule.autoCalculate,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  };
export const h_schedule_setAutoCalculate: (args: _AT.P_schedule_setAutoCalculate) => unknown = ({ on }) => {
    store().setAutoCalculate(on);
    const after = store();
    return {
      autoCalculate: after.sheet.schedule.autoCalculate,
      outOfDate: after.scheduleStale,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  };
export const h_schedule_setCalendar: (args: _AT.P_schedule_setCalendar) => unknown = ({ workdays, name, exceptions, shifts, hoursPerDay }) => {
    const s = store();
    if (workdays === null) {
      s.setProjectCalendar(null);
      return { projectCalendar: null, note: "Back to the built-in Monday-to-Friday." };
    }
    /**
     * ⚠ At least one working day, enforced by the schema above. A calendar with
     * none makes every duration an infinite walk — the engine would search
     * forward for a working day forever — so this is refused at the edge rather
     * than discovered as a hang.
     */
    /**
     * ⚠⚠ **Validated HERE, not on arrival at the engine.** `shiftMinutes`
     * refuses overlaps, a zero-length window and an ambiguous `end === start`,
     * and `scheduleSheet` catches anything the engine throws by BLANKING every
     * date on the programme. Refusing at this door turns a wiped schedule into
     * a message naming the bad window.
     */
    if (shifts !== undefined) shiftMinutes(shifts);
    /**
     * ⚠⚠ **Refused at the door rather than left to disagree.** With shifts
     * present the working day's length is DERIVED from them; a stored
     * `hoursPerDay` saying otherwise is one fact with two answers, and this
     * codebase has now been bitten by that exact pair twice — `hoursPerDayOf`
     * read the stored number while the engine derived its own.
     */
    if (shifts !== undefined && hoursPerDay !== undefined) {
      const derived = shiftHours(shifts);
      if (derived !== hoursPerDay) {
        throw new Error(
          `These shifts work ${derived} hours a day, not ${hoursPerDay}. ` +
            `Give the shifts alone — the hours come from them.`,
        );
      }
    }
    const calendar = {
      id: s.sheet.schedule.projectCalendar?.id ?? "cal_project",
      name: name ?? s.sheet.schedule.projectCalendar?.name ?? "Project calendar",
      workdays,
      ...(exceptions === undefined ? {} : { exceptions }),
      ...(shifts === undefined ? {} : { shifts }),
      // ⚠ Only stored when there are NO shifts. With them it is derived, and
      // storing it too would recreate the disagreement this refuses above.
      ...(shifts === undefined && hoursPerDay !== undefined ? { hoursPerDay } : {}),
    };
    s.setProjectCalendar(calendar);
    const after = store();
    return {
      projectCalendar: after.sheet.schedule.projectCalendar,
      /**
       * ⚠ What it DID, not just what was set (invariant 8). A calendar change
       * re-plans the programme, and the finish date is the number somebody
       * actually wanted to know.
       */
      projectFinish: after.derived?.projectFinish ?? null,
    };
  };
export const h_schedule_calendars = () => {
    const s = store();
    const project = s.sheet.schedule.projectCalendar;
    return {
      /**
       * ⚠ The project's is listed FIRST and flagged, rather than left for the
       * caller to work out. `calendarsFor` puts it at the head because the engine
       * reads `calendars[0]` as `projectCalendarId`; reporting it in a different
       * order here would describe a precedence the product does not have.
       */
      calendars: [
        {
          id: project?.id ?? DEFAULT_CALENDAR.id,
          name: project?.name ?? DEFAULT_CALENDAR.name,
          workdays: project?.workdays ?? DEFAULT_CALENDAR.workdays,
          isProjectCalendar: true,
        },
        ...(s.sheet.schedule.calendars ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          workdays: c.workdays,
          isProjectCalendar: false,
        })),
      ],
      note:
        (s.sheet.schedule.calendars ?? []).length === 0
          ? "Only the project calendar is defined, so every row works to it. Define another with schedule.defineCalendar before naming one on a row."
          : "Put one of these ids in a row's Calendar cell. An empty cell means the project calendar.",
    };
  };
export const h_schedule_defineCalendar: (args: _AT.P_schedule_defineCalendar) => unknown = ({ id, name, workdays, exceptions, shifts, hoursPerDay }) => {
    const s = store();
    const existing = s.sheet.schedule.calendars ?? [];

    /**
     * ⚠⚠ **The project calendar's id is REFUSED here, not merged.** One
     * calendar, one home: `calendarsFor` de-duplicates by id keeping the project's,
     * so a calendar defined under that id would be silently dropped and the caller
     * would be told it had been stored. `schedule.setCalendar` is the door for that
     * one, and saying so is more use than an error code.
     */
    const projectId = s.sheet.schedule.projectCalendar?.id ?? DEFAULT_CALENDAR.id;
    if (id === projectId) {
      return {
        error: `"${id}" is the project calendar's id. Use schedule.setCalendar to change that one, or give this a different id.`,
      };
    }
    if (isResourceCalendarId(id)) {
      return { error: `Calendar ids may not begin "resource:" — that is kept for people's own calendars. Choose another id.` };
    }

    if (workdays === null) {
      if (!existing.some((c) => c.id === id)) return { error: `No calendar: ${id}` };
      s.setCalendars(existing.filter((c) => c.id !== id));
      const gone = store();
      return {
        removed: id,
        calendars: (gone.sheet.schedule.calendars ?? []).map((c) => c.id),
        projectFinish: gone.derived?.projectFinish ?? null,
      };
    }

    // ⚠ The same two refusals `schedule.setCalendar` makes, at the same door and
    // for the same reasons — a bad window would otherwise blank every date on the
    // programme, and shifts plus a disagreeing `hoursPerDay` is one fact twice.
    if (shifts !== undefined) shiftMinutes(shifts);
    if (shifts !== undefined && hoursPerDay !== undefined) {
      const derived = shiftHours(shifts);
      if (derived !== hoursPerDay) {
        throw new Error(
          `These shifts work ${derived} hours a day, not ${hoursPerDay}. ` +
            `Give the shifts alone — the hours come from them.`,
        );
      }
    }

    const calendar = {
      id,
      name: name ?? existing.find((c) => c.id === id)?.name ?? id,
      workdays,
      ...(exceptions === undefined ? {} : { exceptions }),
      ...(shifts === undefined ? {} : { shifts }),
      ...(shifts === undefined && hoursPerDay !== undefined ? { hoursPerDay } : {}),
    };
    s.setCalendars([...existing.filter((c) => c.id !== id), calendar]);
    const after = store();
    return {
      calendar,
      calendars: (after.sheet.schedule.calendars ?? []).map((c) => c.id),
      /**
       * ⚠ What it DID (invariant 8). Defining a calendar nothing names moves no
       * date, and a caller who expected one wants to see that immediately.
       */
      projectFinish: after.derived?.projectFinish ?? null,
      note: "Put this id in a row's Calendar cell to work that row to it.",
    };
  };
export const h_schedule_setCriticalThreshold: (args: _AT.P_schedule_setCriticalThreshold) => unknown = ({ days }) => {
    const s = store();
    const was = s.sheet.schedule.criticalThresholdDays;
    s.setCriticalThreshold(days);
    /**
     * ⚠ Reports how many rows the change made critical, because a threshold is
     * only meaningful against a programme. "Set to 5" tells you nothing; "set to
     * 5, 18 rows are critical where 4 were" is the answer somebody actually
     * wanted, and invariant 8's habit of saying what a limit did.
     */
    const critical = [...(store().derived?.tasks.values() ?? [])].filter((t) => t.critical).length;
    return { criticalThresholdDays: days, was, critical };
  };
export const h_schedule_setHourPrecision: (args: _AT.P_schedule_setHourPrecision) => unknown = ({ on }) => {
    const s = store();
    const was = s.sheet.schedule.hourPrecision;
    s.setHourPrecision(on);
    const after = store();
    /**
     * ⚠ Invariant 8 — what it DID, not what was set. Turning this on with no
     * shifts defined changes nothing at all, and a caller told only "hourPrecision:
     * true" would reasonably believe the programme had been re-planned.
     */
    const shifts = after.sheet.schedule.projectCalendar?.shifts;
    return {
      hourPrecision: on,
      was,
      inEffect: on && !!shifts,
      note:
        on && !shifts
          ? "The project calendar defines no shifts, so the programme stays day-grained. Set them with schedule.setCalendar."
          : undefined,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  };
export const h_schedule_setDefaultSchedulingMode: (args: _AT.P_schedule_setDefaultSchedulingMode) => unknown = ({ mode }) => {
    const s = store();
    const was = s.sheet.schedule.defaultSchedulingMode;
    s.setDefaultSchedulingMode(mode);
    /**
     * ⚠ Reports whether the Scheduling column is SHOWN, because setting the
     * default to manual while §4.6's column is hidden makes new rows behave
     * differently with nothing on screen saying why. Invariant 8's habit of
     * saying what a limit did — the same reason the threshold reports its
     * critical count rather than echoing the number back.
     */
    const column = findSystemColumn(store().sheet.columns, "scheduling");
    return {
      defaultSchedulingMode: mode,
      was,
      schedulingColumnHidden: column ? column.hidden === true : null,
    };
  };
export const h_schedule_setPrimaryBaseline: (args: _AT.P_schedule_setPrimaryBaseline) => unknown = ({ baseline }) => {
    const s = store();
    if (baseline === null) {
      s.setPrimaryBaseline(null);
      return { primaryBaseline: null };
    }
    const none = idleReason("schedule.setPrimaryBaseline", { baseline });
    if (none) return { error: `No baseline: ${baseline}. This sheet has none yet — ${none}` };
    const found =
      s.sheet.baselines.find((b) => b.id === baseline) ??
      s.sheet.baselines.find((b) => b.name === baseline);
    if (!found) return { error: `No baseline: ${baseline}` };
    s.setPrimaryBaseline(found.id);
    return { primaryBaseline: found.name, id: found.id };
  };
export const h_settings_open = () => {
    openPanel("settings");
    return {
      groups: SETTINGS_TREE.map((g) => ({
        group: g.label,
        sections: g.sections.map((sec) => sec.settings.map((x) => x.path)).flat(),
        // ⚠ Reported separately, because the line above flattens SETTING PATHS
        // and a surface section has none — General came back as `sections: []`,
        // telling anyone reading this that the group was empty while the panel
        // beside it rendered a working profile manager. Found by driving the
        // app and reading this action's own output in the result drawer.
        surfaces: g.sections.filter((sec) => sec.surface).map((sec) => `${sec.label} (${sec.surface})`),
      })),
      // ⚠ `waitingOn` is the CUSTOMER's sentence and `note` is the engineering
      // detail — see `settingsTree.ts`. This action reports both, because the
      // reader here is automating or diagnosing and the clause reference is the
      // useful half; the PANEL reports only the first. One field served both
      // audiences until 2026-08-30 and the panel was rendering spec references
      // and retracted engineering claims to whoever opened Settings.
      specifiedNotBuilt: PLANNED_SECTIONS.map(
        (p) => `${p.group} ▸ ${p.section} — ${p.waitingOn}${p.note ? ` [${p.note}]` : ""}`,
      ),
    };
  };
