import { idleReason, NO_ARGS, register, store, ws } from "./context";
import { readyPlotContext } from "./plotContext";
import { z } from "zod";
import { SchedulingModeSchema, type CellValue, type ColumnId, type RowId } from "../../model";
import { findSystemColumn } from "../../model/column";
import { viewIsShareable, effectiveRole, explainVerdict, ROLES, SCOPES, serverRole, viewExposure, type ScopePath } from "../../model/permissions";
import { newId } from "../../model/ids";
import { WEEKDAY_NAMES } from "../../model/dates";
import { shiftHours, shiftMinutes } from "../../model/shifts";
import { DEFAULT_CALENDAR } from "../../engine/calendar/calendar";
import { useSheetStore } from "../../store/sheetStore";
import { useCollabStore } from "../../state/collabStore";
import { useSecretsStore } from "../../state/secretsStore";
import { openPanel } from "../../model/viewSurfaces";
import { PANELS, VISIBLE_PANELS } from "../../panels/panels";
import { MENU_IDS, resolveVisibleMenus } from "../../model/menus";
import { useProfilesStore } from "../../state/profilesStore";
import { BUILTIN_PROFILES, builtinProfileById, isBuiltinProfileId } from "../../state/builtinProfiles";
import { resolveVisible, unknownIds } from "../../model/workspace";
import { PLANNED_SECTIONS, SETTINGS_TREE, provenanceOf, readSetting, searchSettings, validateSetting, writeSetting } from "../../model/settingsTree";
import { DEFAULT_SETTINGS } from "../../engine/settings/schema";
import { useSettingsStore } from "../../state/settingsStore";
import { withShareDefaults } from "../../model/shareDefaults";
import { usePermissionsStore } from "../../state/permissionsStore";
import { matchesFilter } from "../../model/arrange";
import { faceLibrary } from "../../output/faceStore";
import { type PublishedLinkRow, bytesToBase64, listPublishedLinks, mintPublishedLink, publishPreflight, revokePublishedLink } from "../../sync/publish";
import { pullPermissionModel, pushPermissionModel } from "../../sync/permissionsApi";
import { HISTORY_LIMIT, useHistoryStore } from "../../state/historyStore";
import { cellsAt, deletedRow, displayAuthor, recoverableRows, restorePoints, retentionCutoff } from "../../model/history";
import { filterHistory, toCsv } from "../../model/historyExport";
import { drawnRail } from "../../model/railOrder";
import { clearDiagnostics, getDiagnostics } from "../../state/diagnosticsStore";
import { CALENDAR_APPLY_TARGETS, type ProjectCalendar } from "../../model/scheduleSettings";
import { useCalendarLibraryStore } from "../../state/calendarLibraryStore";

// ---------------------------------------------------------------------------
// Permissions — spec.md §14, plan.md D12. ⚠ AUTHORING ONLY (invariant 6).
// ---------------------------------------------------------------------------

/**
 * ⚠ Every action here writes a rule that NOTHING currently enforces, and each
 * one says so in its own description rather than relying on the panel's banner.
 * An agent reading the manifest must not conclude it has restricted anything —
 * invariant 6 puts evaluation on the server, per reader, per row, per column,
 * and there is no server until Phase 4.
 */
const perms = () => usePermissionsStore.getState();

register({
  name: "permission.list",
  title: "List permission rules",
  summary: "Every role assignment and dynamic view authored here, and what each one would expose",
  description:
    "Every role assignment and dynamic view authored in this workspace, plus what each view would expose. ⚠ NOTHING HERE IS ENFORCED: permission is evaluated server-side per reader, per row, per column, and collaboration is Phase 4. Until then anyone with the file has the whole file.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "permission.explain",
  title: "Explain someone's effective role",
  summary: "Which grant decides this person's role here, and which grants lose out and why",
  description:
    "Which grant would decide this person's role here, and which grants would LOSE and why. ⚠ The winner is named and a loser is shown as having lost, because two of the three tie-breaks are not obvious — and one is deliberately the SURPRISING direction: between two group grants at the same scope the LEAST privileged wins, so adding somebody to a second group can REDUCE their access. Most systems union group grants. ⚠ Resolution, not enforcement: the server decides what anybody actually receives. ⚠ Only the sheet scope has a real id in this client, so scopes it cannot identify are treated as 'some object, unspecified' — a grant naming a specific workspace is excluded, one applying to every workspace is included.",
  kind: "read",
  params: z.object({
    principal: z.string().describe("A user id or email"),
    groups: z.array(z.string()).default([]).describe("Group memberships to resolve with"),
  }),
  handler: ({ principal, groups }) => {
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
  },
});

register({
  name: "permission.assign",
  title: "Assign a role",
  summary: "Give a person or group a role over the workspace, a project, a sheet or a view",
  description:
    "Author a role assignment: a user or group, a role (owner, admin, editor, editorNoShare, commenter, viewer) and a scope (workspace, project, sheet, report, dashboard, view), with the more specific scope winning. ⚠ AUTHORING ONLY — this grants nobody anything today; see `permission.list`. ⚠ `admin` is everything EXCEPT delete and transfer, and `editorNoShare` is an editor who cannot invite.",
  kind: "mutate",
  params: z.object({
    principal: z.string().describe("A user id/email, or a group name"),
    kind: z.enum(["user", "group"]).default("user"),
    role: z.enum(ROLES),
    scope: z.enum(SCOPES).default("sheet"),
    objectId: z.string().optional().describe("Which object at that scope; omit for all of them"),
  }),
  handler: ({ principal, kind, role, scope, objectId }) => {
    const a = perms().addAssignment({
      principal: { kind, id: principal },
      role,
      scope,
      objectId: objectId ?? "",
    });
    return { assigned: a.id, who: principal, role, scope, enforced: false };
  },
});

register({
  name: "permission.revoke",
  title: "Revoke a role assignment",
  summary: "Remove a role assignment",
  description:
    "Remove a role assignment by id. ⚠ Authoring only — it revokes a rule nothing is enforcing yet, so it does not cut anybody's access today.",
  kind: "mutate",
  params: z.object({ id: z.string() }),
  handler: ({ id }) => {
    if (!perms().assignments.some((a) => a.id === id)) return { error: `No assignment ${id}` };
    perms().removeAssignment(id);
    return { revoked: id };
  },
});

/**
 * §14.2's dynamic views — the last panel in the invariant 9 audit.
 *
 * ⚠ **Authoring only, exactly like `permission.assign` beside it.** D12 put the
 * whole permissions surface in Sequence and left ENFORCEMENT server-side
 * (invariant 6), and nothing evaluates these yet — the pure filter core exists
 * in the servers repo and is unwired. So these grant nobody anything today, and
 * they carry no guard for the same reason the assignment actions do not: §3.1's
 * `confirm` is for things that go OUT — transmittals, scheduled delivery,
 * published links. Authoring a rule is not sending one. ⚠ **When the sheet room
 * lands, revisit that** — the moment a dynamic view is enforced, creating one
 * IS an outward-facing act and `confirm` becomes owed.
 *
 * ⚠ **An empty column list exposes NOTHING, not everything**, and every result
 * here reports the exposure for that reason: the opposite default is the classic
 * permission bug, and §14.4 asks the author to see the sentence as a number
 * before they send it.
 */
register({
  name: "permission.listViews",
  title: "List dynamic views",
  summary: "The dynamic views, with how many rows and columns each exposes and how many are editable",
  description:
    "The dynamic views with what each would EXPOSE — rows of total, columns of total, how many are editable, and any column marked editable that is not exposed at all. ⚠ Authoring only: none of this is enforced yet.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "permission.createView",
  title: "Create a dynamic view",
  summary: "Create a dynamic view. It starts exposing nothing until you say what it may show",
  description:
    "Create a dynamic view. ⚠ It starts exposing NOTHING — an empty column list is no columns, not every column, because a half-finished view that quietly granted the whole sheet is the classic permission bug. Use `permission.updateView` to expose columns deliberately.",
  kind: "mutate",
  params: z.object({ name: z.string() }),
  handler: ({ name }) => {
    if (!name.trim()) return { error: "A dynamic view needs a name." };
    const created = perms().addDynamicView(name.trim());
    return { created: created.name, id: created.id, exposes: "nothing yet" };
  },
});

register({
  name: "permission.updateView",
  title: "Change a dynamic view",
  summary: "Set a dynamic view's exposed columns, editable columns or name, and report what it would then expose",
  description:
    "Set a dynamic view's exposed columns, editable columns or name, and report what it would then expose. ⚠ An editable column that is NOT exposed is reported back as `editableButHidden` rather than silently accepted — it reads as 'they can edit it' while the field is not on their screen.",
  kind: "mutate",
  params: z.object({
    view: z.string().describe("Name or id"),
    name: z.string().optional(),
    columns: z.array(z.string()).optional().describe("Column names or ids to EXPOSE; replaces"),
    editableColumns: z.array(z.string()).optional().describe("Of those, the writable ones"),
  }),
  handler: ({ view, name, columns, editableColumns }) => {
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
  },
});

register({
  name: "permission.deleteView",
  title: "Delete a dynamic view",
  summary: "Remove a dynamic view",
  description:
    "Remove a dynamic view. ⚠ Authoring only — it withdraws a rule nothing is enforcing yet, so it cuts nobody's access today.",
  kind: "mutate",
  params: z.object({ view: z.string() }),
  handler: ({ view }) => {
    const found =
      perms().dynamicViews.find((v) => v.id === view) ??
      perms().dynamicViews.find((v) => v.name === view);
    if (!found) return { error: `No dynamic view: ${view}` };
    perms().removeDynamicView(found.id);
    return { deleted: found.name };
  },
});

/**
 * ⚠ **§18's entire surface was panel-only** until 2026-07-29 — `settings.open`
 * merely opened the drawer. Every setting in the product was reachable by
 * clicking and by nothing else (invariant 9).
 *
 * ⚠ **One action covers the whole tree because the tree is DATA** (invariant 5).
 * `SETTINGS_TREE` carries each setting's path, kind and label, so `settings.set`
 * needs no knowledge of any particular setting and gains new ones for free —
 * which is also why an action per setting would have been the wrong shape.
 */
register({
  name: "settings.list",
  title: "List settings",
  summary: "Every setting with its path, its current value, and whether that value was set or is the default",
  description:
    "Every setting with its path, current value, and whether that value was SET or is the shipped default. Pass a query to search by name, section or hint, the same search the panel uses.",
  kind: "read",
  params: z.object({ query: z.string().optional() }),
  handler: ({ query }) => {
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
  },
});

register({
  name: "settings.set",
  title: "Change a setting",
  summary: "Change one setting by its path",
  description:
    "Set one of the settings by path — `settings.list` gives the paths. ⚠ An unknown path is REFUSED, and a value the schema rejects is refused with the reason: `writeSetting` ignores an unknown path silently, which is the right behaviour for a panel that cannot produce one and the wrong behaviour for a caller that can.",
  kind: "mutate",
  params: z.object({ path: z.string(), value: z.unknown() }),
  handler: ({ path, value }) => {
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
  },
});

register({
  name: "schedule.recalculate",
  title: "Recalculate the schedule",
  summary: "Run the forward and backward passes now and clear the out-of-date flag",
  description:
    "The explicit Recalculate. Runs the forward and backward passes now and clears the out-of-date flag. ⚠ In AUTOMATIC mode (the default) the schedule is already current and this changes nothing — it exists for MANUAL mode, where calculation is held back for bulk editing. ⚠ Not an edit: it touches no row, so it does not enter the undo stack, mark the file dirty, or replicate.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const s = store();
    const wasStale = s.scheduleStale;
    s.recalculate();
    const after = store();
    return {
      wasOutOfDate: wasStale,
      autoCalculate: after.sheet.schedule.autoCalculate,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  },
});

register({
  name: "schedule.setAutoCalculate",
  title: "Calculate automatically, or by hand",
  summary: "Recalculate on every change, or only when asked — useful while making many edits",
  description:
    "Calculation runs on change by default; manual calculation, with an explicit Recalculate, exists for bulk editing. Turn it off to hold the schedule still while making many edits; the dates on screen then stop following the rows and the status bar says so until you recalculate. Turning it back on recomputes at once.",
  kind: "mutate",
  params: z.object({ on: z.boolean() }),
  handler: ({ on }) => {
    store().setAutoCalculate(on);
    const after = store();
    return {
      autoCalculate: after.sheet.schedule.autoCalculate,
      outOfDate: after.scheduleStale,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  },
});

register({
  name: "schedule.setCalendar",
  title: "Set the project's working calendar",
  summary: "The programme's working week and its dated exceptions, such as shutdowns and worked weekends",
  description:
    "The working calendar for this programme: which WEEKDAYS are worked, and dated EXCEPTIONS in both directions — `working: false` is a site shutdown that removes a working day, `working: true` is a Saturday pour that adds one. Pass null to return to the built-in Monday-to-Friday. ⚠ Durations are a calendar WALK, so changing this re-plans every date in the programme.",
  kind: "mutate",
  params: z.object({
    workdays: z
      .array(z.enum(WEEKDAY_NAMES))
      .min(1)
      .nullable()
      .describe("Working weekdays, e.g. [\"monday\",…,\"saturday\"]. null restores the default."),
    name: z.string().optional().describe("What to call it, e.g. \"6-day site\""),
    exceptions: z
      .array(
        z.object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          working: z.boolean(),
          note: z.string().optional(),
        }),
      )
      .optional()
      .describe("Dated overrides, both directions"),
    hoursPerDay: z
      .number()
      .positive()
      .optional()
      .describe(
        "How many hours a working day of this calendar holds \u2014 what the `40h` converts against. \u26a0 DERIVED when `shifts` are given, so passing both is refused unless they agree.",
      ),
    shifts: z
      .array(z.object({ start: z.string(), end: z.string() }))
      .optional()
      .describe(
        "The working day as HH:MM windows, e.g. [{start:\"08:00\",end:\"12:00\"},{start:\"13:00\",end:\"17:00\"}]. A BREAK is the GAP between two windows. An end at or before its start runs past midnight (a night shift). Required before hour precision can do anything.",
      ),
  }),
  handler: ({ workdays, name, exceptions, shifts, hoursPerDay }) => {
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
     * \u26a0\u26a0 **Validated HERE, not on arrival at the engine.** `shiftMinutes`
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
  },
});

register({
  name: "schedule.calendars",
  title: "List this sheet's working calendars",
  summary: "Every calendar a row may name, with the id to put in its Calendar cell",
  description:
    "The calendars for this programme \u2014 the project's own and any others defined beside it. \u26a0\u26a0 The `id` is what goes in a row's **Calendar** cell, NOT the name: `schedule.ts` matches on id, and a name is a label somebody may rename. A row with an empty Calendar cell works to the project calendar, which is what every row means unless it says otherwise.",
  kind: "read",
  params: z.object({}),
  handler: () => {
    const s = store();
    const project = s.sheet.schedule.projectCalendar;
    return {
      /**
       * \u26a0 The project's is listed FIRST and flagged, rather than left for the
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
  },
});

register({
  name: "schedule.defineCalendar",
  title: "Define a calendar rows can name",
  summary: "Add, replace or remove one named calendar beside the project's",
  description:
    "The per-row calendars \u2014 define a calendar a row may name in its **Calendar** column. \u26a0 This is NOT the project calendar; use `schedule.setCalendar` for that. \u26a0\u26a0 Replaces the calendar with this `id` if one exists, so calling twice does not create two. Pass `workdays: null` to REMOVE it \u2014 rows still naming it are then warned about by the scheduler rather than silently re-planned onto the project calendar.",
  kind: "mutate",
  params: z.object({
    id: z.string().describe("Stable id. This is what goes in a row's Calendar cell \u2014 rows name it by id, never by name."),
    name: z.string().optional().describe("What a person calls it, e.g. \"Six-day site\". Renaming is safe: rows name it by id."),
    workdays: z
      .array(z.enum(WEEKDAY_NAMES))
      .min(1)
      .nullable()
      .describe("Which weekdays are working. Pass null to REMOVE this calendar."),
    exceptions: z
      .array(z.object({ date: z.string(), working: z.boolean(), note: z.string().optional() }))
      .optional()
      .describe("Dated overrides, both directions"),
    hoursPerDay: z.number().positive().optional(),
    shifts: z.array(z.object({ start: z.string(), end: z.string() })).optional(),
  }),
  handler: ({ id, name, workdays, exceptions, shifts, hoursPerDay }) => {
    const s = store();
    const existing = s.sheet.schedule.calendars ?? [];

    /**
     * \u26a0\u26a0 **The project calendar's id is REFUSED here, not merged.** One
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

    // \u26a0 The same two refusals `schedule.setCalendar` makes, at the same door and
    // for the same reasons \u2014 a bad window would otherwise blank every date on the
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
       * \u26a0 What it DID (invariant 8). Defining a calendar nothing names moves no
       * date, and a caller who expected one wants to see that immediately.
       */
      projectFinish: after.derived?.projectFinish ?? null,
      note: "Put this id in a row's Calendar cell to work that row to it.",
    };
  },
});

register({
  name: "schedule.setCriticalThreshold",
  title: "Set the critical-float threshold",
  summary: "How little total float still counts as critical, in days",
  description:
    "The critical threshold — a row is critical when its Total Float is at or below it — in days, per project. Default 0. ⚠ NEGATIVE is allowed and meaningful — a threshold of -5 means \"critical is already five days late\", which is how a recovery programme is run, and negative float is never clamped, because hiding it is how programmes lie.",
  kind: "mutate",
  params: z.object({
    days: z.number().finite().describe("Total float at or below which a row is critical. May be negative."),
  }),
  handler: ({ days }) => {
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
  },
});

register({
  name: "schedule.setHourPrecision",
  title: "Turn hour precision on or off",
  summary: "Whether durations and dates carry hours as well as days",
  description:
    "Hour precision is a per-sheet setting, off by default: most construction programmes are day-grained and hour precision only adds noise. With it ON, a 4h task occupies half a working day and two of them in series share ONE day; with it off a sub-day duration is planned as a whole day. \u26a0\u26a0 It needs the project calendar to define SHIFTS (`schedule.setCalendar`) \u2014 without them the engine has no working day to place work inside, keeps the programme day-grained and says so in a warning. This reports whether that is the case rather than letting it be discovered later.",
  kind: "mutate",
  params: z.object({
    on: z.boolean().describe("true to schedule by the hour, false for whole days"),
  }),
  handler: ({ on }) => {
    const s = store();
    const was = s.sheet.schedule.hourPrecision;
    s.setHourPrecision(on);
    const after = store();
    /**
     * \u26a0 Invariant 8 \u2014 what it DID, not what was set. Turning this on with no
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
  },
});

register({
  name: "schedule.setDefaultSchedulingMode",
  title: "Set the default scheduling mode for new rows",
  summary: "Whether new rows are scheduled by the engine or carry dates you set yourself",
  description:
    "New rows are Auto by default; the default is a project setting. AUTO means the engine owns Start and Finish; MANUAL means the user does, logic still being recorded and drawn but not moving the row. \u26a0 Applies AT CREATION only: changing this never rewrites rows that already exist, so switching back to auto leaves the manual rows manual. \u26a0 The Scheduling column is hidden by default, so a project set to manual is best read with that column shown \u2014 the mode is per-row data, not a mode the whole sheet is in.",
  kind: "mutate",
  params: z.object({
    mode: SchedulingModeSchema.describe("auto (the engine owns the dates) or manual (the user does)"),
  }),
  handler: ({ mode }) => {
    const s = store();
    const was = s.sheet.schedule.defaultSchedulingMode;
    s.setDefaultSchedulingMode(mode);
    /**
     * \u26a0 Reports whether the Scheduling column is SHOWN, because setting the
     * default to manual while \u00a74.6's column is hidden makes new rows behave
     * differently with nothing on screen saying why. Invariant 8's habit of
     * saying what a limit did \u2014 the same reason the threshold reports its
     * critical count rather than echoing the number back.
     */
    const column = findSystemColumn(store().sheet.columns, "scheduling");
    return {
      defaultSchedulingMode: mode,
      was,
      schedulingColumnHidden: column ? column.hidden === true : null,
    };
  },
});

register({
  name: "schedule.setPrimaryBaseline",
  title: "Set the primary baseline",
  summary: "Which baseline the variance columns compare against",
  description:
    "Which baseline the variance columns compare against. ⚠ Load-bearing beyond the columns: DCMA checks 11 and 14 report `notApplicable` until a primary baseline exists, so this is what turns two of the fourteen checks on. Pass null to clear it.",
  kind: "mutate",
  params: z.object({ baseline: z.string().nullable().describe("Baseline name or id; null clears") }),
  handler: ({ baseline }) => {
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
  },
});

register({
  name: "settings.open",
  title: "Settings",
  summary: "Open settings — one place, searchable, each row showing where its value came from",
  description:
    "Open the settings — one place, searchable, every setting showing its scope and whether it is the shipped default or has been changed. ⚠ The tree lists only what EXISTS: of the eight planned groups this build has the ones whose contents are real, with the rest named as planned-not-built rather than shown as empty tabs. ⚠ A group may hold a SURFACE rather than settings — General ▸ Profiles manages the saved profiles, which are records rather than preferences and so have no setting paths.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "workspace.describe",
  title: "Describe the workspace",
  summary: "The current layout: which panels and menus are visible, in what order, and what is open",
  description:
    "The current workspace layout — which rail panels and menus are visible, in what order, and which drawer is open. ⚠ Reports ids that this build does not recognise rather than dropping them: a profile written by a newer version names panels this one has never heard of, and pruning them quietly would degrade the profile the moment it was re-saved.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const w = ws().workspace;
    return {
      rail: {
        visible: drawnRail(VISIBLE_PANELS, w.rail).map((p) => p.id),
        hidden: w.rail.hidden,
        open: w.rail.open,
        unknown: unknownIds([...w.rail.hidden, ...w.rail.order], PANELS),
      },
      menus: {
        // ⚠ Through `resolveVisibleMenus`, which applies §18.3's "a hidden panel
        // hides its menu too". The menu bar calls the same function — reporting
        // a menu here that the screen does not draw is the divergence this
        // codebase keeps finding.
        visible: resolveVisibleMenus(w.menus, w.rail.hidden).map((m) => m.id),
        hidden: w.menus.hidden,
        unknown: unknownIds([...w.menus.hidden, ...w.menus.order], MENU_IDS),
      },
      dock: w.dock,
    };
  },
});

register({
  name: "workspace.railPanel",
  title: "Show or hide a rail panel",
  summary: "Show or hide one of the panels in the rail",
  description:
    "Show or hide one of the activity bar's panels. ⚠ HIDING is what gets recorded, never the visible set — a profile that listed what to show would freeze the product at the day it was saved, and every panel added later would be silently absent from it.",
  kind: "mutate",
  params: z.object({
    /**
     * ⚠⚠ **`z.string()` until 2026-08-23, while the handler accepted a CLOSED
     * SET and printed it in the refusal** — `No such panel: X. Known: a, b, c`.
     * The vocabulary existed and was delivered only to a caller who had already
     * guessed wrong. `manifest()` is what an agent reads to decide what to ask
     * for, so a `describe()` naming ONE of sixteen ids was the whole hint.
     *
     * ⚠ Found by the two-door sweep that closed `column.convertType`'s identical
     * shape the same day: for a rule with two entry points, is there an
     * assertion naming BOTH? The schema and the handler are two doors.
     *
     * ⚠ DERIVED from `PANELS`, never listed out, so a panel added later joins the
     * enum without anybody remembering to — which is the same promise the
     * description makes about profiles.
     */
    panel: z
      .enum(PANELS.map((p) => p.id) as unknown as [string, ...string[]])
      .describe("A panel id, e.g. `baselines`"),
    hidden: z.boolean(),
  }),
  handler: ({ panel, hidden }) => {
    // ⚠ No `PANELS.some(...)` re-check: `dispatch` validates before any handler
    // runs and the enum above is built from this same list, so the branch could
    // not fire — and a guard that cannot fire is worse than no guard here.
    ws().setRailPanelHidden(panel, hidden);
    return { panel, hidden, visible: drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id) };
  },
});

register({
  name: "workspace.menu",
  title: "Show or hide a menu",
  summary: "Show or hide a top-level menu. The commands stay available by name",
  description:
    "Show or hide a top-level menu. ⚠ This hides the MENU, not the capability: every action stays dispatchable from the command palette, a keybinding and this registry, because what the product can do is not the same as what is on screen. A workspace that could delete capabilities would be a permission, and permission is server-side.",
  kind: "mutate",
  params: z.object({
    /** ⚠ `workspace.railPanel`'s shape exactly — see the note there. */
    menu: z
      .enum(MENU_IDS.map((m) => m.id) as unknown as [string, ...string[]])
      .describe("A menu id, e.g. `schedule`"),
    hidden: z.boolean(),
  }),
  handler: ({ menu, hidden }) => {
    // ⚠ The enum above is built from `MENU_IDS`, so a re-check here cannot fire.
    ws().setMenuHidden(menu, hidden);
    const w2 = ws().workspace;
    return { menu, hidden, visible: resolveVisibleMenus(w2.menus, w2.rail.hidden).map((m) => m.id) };
  },
});

register({
  name: "workspace.profile",
  title: "Switch to a shipped workspace profile",
  summary: "Switch to one of the two shipped layouts, scheduling or project management",
  description:
    "Apply one of the two shipped profiles — `scheduling` or `pm`. ⚠ LAYOUT ONLY: the rail, the menus and the dock change, and no preference does. A shipped profile that reset someone's theme or date format would be a role having an opinion about a person's screen. ⚠ A profile HIDES, it does not restrict: everything either profile hides stays dispatchable from here, the palette and a keybinding, and `workspace.reset` is always the way back. The other half: a profile is a view and must never become a price.",
  kind: "mutate",
  params: z.object({
    profile: z
      .string()
      .describe("A shipped profile id — `builtin:scheduling` or `builtin:pm`. The `builtin:` prefix is optional."),
  }),
  handler: ({ profile }) => {
    // Accept the bare name too: an agent reading §18.3 will say "pm", and
    // refusing that over a prefix it cannot see would be a needless dead end.
    const id = isBuiltinProfileId(profile) ? profile : `builtin:${profile}`;
    const builtin = builtinProfileById(id);
    if (!builtin) {
      return {
        error: `No such shipped profile: ${profile}. Known: ${BUILTIN_PROFILES.map((p) => p.id).join(", ")}`,
      };
    }
    useProfilesStore.getState().applyBuiltin(id);
    return {
      profile: builtin.id,
      name: builtin.name,
      description: builtin.description,
      rail: drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id),
      hiddenPanels: ws().workspace.rail.hidden,
      menus: resolveVisible(MENU_IDS, ws().workspace.menus).map((m) => m.id),
      hiddenMenus: ws().workspace.menus.hidden,
      dock: ws().workspace.dock,
      // ⚠ Stated in the RESULT, not just in the description: an agent that just
      // hid five panels on a user's behalf should be able to tell them how to
      // undo it without having to know the registry.
      note: "Nothing was restricted — hidden panels stay reachable by name. `workspace.reset` restores the shipped layout.",
    };
  },
});

/* ────────────────────────────────────────────────────────────────────────────
 * A person's SAVED profiles — `spec.md` §18.3, §18.2.1's General ▸ Profiles.
 *
 * ⚠⚠ **These exist because the store already could and nothing could ask.**
 * `profilesStore` has carried `saveCurrent`, `overwrite`, `apply`, `rename` and
 * `remove` since D11's extension landed; `rename` and `remove` had **no caller
 * anywhere in the product**, and the other three had exactly one — a dropdown.
 * That is the shape this repo has now recorded five times: a correct module with
 * nothing reaching for it, invisible to every test that only asks whether the
 * module works.
 *
 * ⚠ **Consequence a user could feel:** a saved profile was auto-named `Profile 1`
 * and could never be renamed, because `prompt()` is unreliable in the Tauri
 * webview and no other surface called `rename`. `ProfileSelect` told people to
 * "rename in Settings ▸ Profiles" — a section that did not exist.
 *
 * ⚠ **Distinct from `workspace.profile` above, deliberately.** That applies one
 * of §18.3's two SHIPPED profiles and swaps **layout only**; these carry a
 * person's own settings *and* layout. `builtinProfiles.ts` records why the two
 * entry points must not be folded together — a shipped profile carrying a
 * `UserSettings` would make somebody's theme into policy.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Find a saved profile by id or by name.
 *
 * ⚠ **Name as well as id, because the id is a UUID.** Every other surface shows
 * the name; an action reachable only by a string nobody can see is reachable in
 * name only (invariant 9 is about what can actually be dispatched).
 *
 * ⚠ **Ambiguity is REFUSED, never resolved by picking the first.** Names are not
 * unique — `saveCurrent` does not enforce it and should not — so two profiles
 * called "Site" are ordinary. Silently renaming or deleting one of them is the
 * kind of quiet wrong answer invariant 8 forbids for truncation, for the same
 * reason: the caller cannot tell it happened.
 */
const findProfile = (
  key: string,
): { profile: { id: string; name: string } } | { error: string } => {
  const profiles = useProfilesStore.getState().profiles;
  const byId = profiles.find((p) => p.id === key);
  if (byId) return { profile: byId };

  // ⚠ Answered BEFORE the name search, not after it. A builtin id would
  // otherwise fall through to "no such profile", which is true and useless —
  // the caller asked for a real thing at the wrong door.
  const builtin = builtinProfileById(isBuiltinProfileId(key) ? key : `builtin:${key}`);
  if (builtin) {
    return {
      error:
        `\`${builtin.name}\` is one of the shipped profiles, not a saved one. ` +
        "Apply it with `workspace.profile` — that swaps layout only and leaves every preference alone.",
    };
  }

  const named = profiles.filter((p) => p.name.toLowerCase() === key.trim().toLowerCase());
  if (named.length === 1) return { profile: named[0] };
  if (named.length > 1) {
    return {
      error:
        `${named.length} saved profiles are called \`${key}\`. Name one by id: ` +
        named.map((p) => p.id).join(", "),
    };
  }
  return {
    error:
      `No saved profile: ${key}. Saved: ${profiles.map((p) => p.name).join(", ") || "(none)"}. ` +
      `Shipped: ${BUILTIN_PROFILES.map((p) => p.id).join(", ")}.`,
  };
};

/** What every mutating profile action reports back. */
const profilesResult = () => {
  const s = useProfilesStore.getState();
  return {
    profiles: s.profiles.map((p) => ({ id: p.id, name: p.name })),
    active: s.activeProfileId,
  };
};

register({
  name: "workspace.profiles",
  title: "List workspace profiles",
  summary: "Every layout you can apply — the shipped ones and your own — and which is active",
  description:
    "Every profile this person can apply — the two shipped ones and whatever they have saved — and which is active. ⚠ The two kinds are reported SEPARATELY because they do different things: a shipped profile swaps layout only, a saved one carries settings and layout together.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const s = useProfilesStore.getState();
    return {
      shipped: BUILTIN_PROFILES.map((p) => ({ id: p.id, name: p.name, description: p.description })),
      saved: s.profiles.map((p) => ({ id: p.id, name: p.name })),
      active: s.activeProfileId,
      note: "`workspace.profile` applies a shipped one (layout only); `workspace.applyProfile` applies a saved one (settings and layout).",
    };
  },
});

register({
  name: "workspace.saveProfile",
  title: "Save the current setup as a profile",
  summary: "Save the current settings and layout as a named profile",
  description:
    "Snapshot the current settings AND workspace layout as a new named profile. ⚠ A profile is personal and carries no data and no permissions — a profile is a view and must never become a price.",
  kind: "mutate",
  params: z.object({
    name: z.string().describe("What to call it, e.g. `Site review`"),
  }),
  handler: ({ name }) => {
    // ⚠ Refused rather than defaulted. The store falls back to "Untitled" for an
    // empty name, which is right when a dropdown auto-names but wrong here: a
    // caller that passed "" meant something, and inventing a name hides it.
    if (!name.trim()) return { error: "A profile needs a name." };
    const profile = useProfilesStore.getState().saveCurrent(name);
    return { saved: { id: profile.id, name: profile.name }, ...profilesResult() };
  },
});

register({
  name: "workspace.applyProfile",
  title: "Apply a saved profile",
  summary: "Switch to one of your saved profiles, its settings and its layout",
  description:
    "Switch to one of this person's saved profiles — its settings AND its layout. ⚠ For the two SHIPPED profiles use `workspace.profile`, which swaps layout only. ⚠ A profile written by a newer build may name panels this one has never heard of; they are ignored on the way in rather than throwing, and `workspace.reset` is always the way back.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
  }),
  handler: ({ profile }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    useProfilesStore.getState().apply(found.profile.id);
    return { applied: { id: found.profile.id, name: found.profile.name }, ...profilesResult() };
  },
});

register({
  name: "workspace.updateProfile",
  title: "Update a profile from the current setup",
  summary: "Overwrite a saved profile with the setup in force right now",
  description:
    "Overwrite a saved profile with the settings and layout in force right now — the way to amend one without losing its name or making a second copy.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
  }),
  handler: ({ profile }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    useProfilesStore.getState().overwrite(found.profile.id);
    return { updated: { id: found.profile.id, name: found.profile.name }, ...profilesResult() };
  },
});

register({
  name: "workspace.renameProfile",
  title: "Rename a saved profile",
  summary: "Give a saved profile a different name",
  description:
    "Give a saved profile a different name. ⚠ This was unreachable by any route until General ▸ Profiles was built — the store could do it and nothing asked, so a profile auto-named `Profile 1` stayed that way permanently.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
    name: z.string().describe("The new name"),
  }),
  handler: ({ profile, name }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    // ⚠ Same refusal as `saveProfile`, and here the store's fallback is worse:
    // `rename` keeps the OLD name on an empty string, so a caller would be told
    // it succeeded and see nothing change.
    if (!name.trim()) return { error: "A profile needs a name." };
    useProfilesStore.getState().rename(found.profile.id, name);
    return { renamed: { id: found.profile.id, from: found.profile.name, to: name.trim() }, ...profilesResult() };
  },
});

register({
  name: "workspace.removeProfile",
  title: "Delete a saved profile",
  summary: "Delete a saved profile. The settings it holds stay as they are",
  description:
    "Delete one of this person's saved profiles. ⚠ Deletes the PROFILE, never the settings it holds: the live setup is untouched, so deleting the profile you are using changes nothing on screen — it only stops you switching back to it. ⚠ The two shipped profiles cannot be deleted, so a person may always get back to the shipped set.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
  }),
  handler: ({ profile }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    useProfilesStore.getState().remove(found.profile.id);
    return {
      removed: { id: found.profile.id, name: found.profile.name },
      ...profilesResult(),
      note: "The live settings and layout are unchanged — only the saved snapshot is gone.",
    };
  },
});

register({
  name: "workspace.reset",
  title: "Reset the workspace layout",
  summary: "Back to the shipped rail, menus and layout — the way out of a profile that hid something",
  description:
    "Back to the shipped rail, menus and dock. ⚠ The way out of a profile that hid the thing you need — including, on purpose, a workspace that hid the menu you would otherwise use to undo it.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    ws().reset();
    return { rail: drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id) };
  },
});

/* ────────────────────────────────────────────────────────────────────────────
 * Collaboration — `spec.md` §13.3, `plan.md` A16.
 *
 * ⚠ **These exist because A13 says a capability is an ACTION before it is a
 * button.** Joining a room from a menu item and nowhere else would leave the
 * command palette, the keymap, automation and the agent surface unable to do
 * something the product does — and retrofitting that means auditing every click
 * handler, which is the cost A13 was written to avoid paying twice.
 * ──────────────────────────────────────────────────────────────────────────── */

register({
  name: "permission.shareView",
  title: "Share a dynamic view",
  summary: "Give people access to exactly the rows and columns a dynamic view exposes, or take it away",
  description:
    "Give people access to exactly the rows and columns a dynamic view exposes, or take it away. ⚠ REFUSED when the view's filter is one the server could not read the same way — see `shareable` on `permission.views`.",
  kind: "mutate",
  params: z
    .object({
      view: z.string().describe("Name or id"),
      with: z.array(z.string()).optional().describe("User ids/emails to share with; ADDS"),
      withGroups: z.array(z.string()).optional().describe("Group ids to share with; ADDS"),
      remove: z.array(z.string()).optional().describe("User or group ids to stop sharing with"),
    })
    .strict(),
  handler: ({ view, with: users, withGroups, remove }) => {
    const found =
      perms().dynamicViews.find((v) => v.id === view) ?? perms().dynamicViews.find((v) => v.name === view);
    if (!found) return { error: `No dynamic view: ${view}` };

    /**
     * ⚠ **The gate, and it is the reason this action exists rather than a
     * `principals` field on `permission.updateView`.** A filter the server reads
     * differently from this grid hands a recipient rows the author never saw in the
     * exposure count — §14.4's promise, broken at the one moment it matters.
     *
     * ⚠ Refused with the REASONS, because "cannot be shared" is not actionable and
     * "Finish is a date column" is.
     */
    const { sheet } = store();
    const check = viewIsShareable(sheet, found);
    if (!check.ok && (users?.length || withGroups?.length)) {
      return { error: `This view cannot be shared: ${check.reasons.join("; ")}` };
    }

    const dropped = new Set(remove ?? []);
    const principals = [
      ...found.principals.filter((p) => !dropped.has(p.id)),
      ...(users ?? []).map((id: string) => ({ kind: "user" as const, id })),
      ...(withGroups ?? []).map((id: string) => ({ kind: "group" as const, id })),
    ];
    // ⚠ De-duplicated on (kind, id): sharing twice is not sharing more, and a
    // duplicate would show up as a second recipient in every count.
    const seen = new Set<string>();
    const unique = principals.filter((p) => {
      const key = `${p.kind}:${p.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    perms().updateDynamicView(found.id, { principals: unique });
    return {
      view: found.name,
      sharedWith: unique.map((p) => `${p.kind}:${p.id}`),
      // ⚠ **What they will actually get**, not what was asked for. §14.4 is the
      // clause people misread, so the answer says it in rows and columns.
      exposure: viewExposure(sheet, { ...found, principals: unique }, (rowId) => {
        const r = sheet.rows.find((x) => x.id === rowId);
        return r ? matchesFilter(sheet, r, { filter: found.rows }) : false;
      }),
      note:
        "Nothing is granted until the workspace's permission model reaches a server — " +
        "every check happens there, and this is the authoring half.",
    };
  },
});

register({
  name: "collab.createRoom",
  title: "Start a room for this schedule",
  summary: "Start a sync room for this schedule and bind it to the file",
  description:
    "Mint a sync room for this schedule and bind it to the file. ⚠ Refuses if it is already in one — moving a schedule between rooms is not a thing to do by accident.",
  kind: "mutate",
  params: z.object({ force: z.boolean().optional().describe("Re-mint even if already in a room") }).strict(),
  handler: ({ force }) => {
    const sheet = store().sheet;
    if (sheet.roomId && !force) {
      return { error: `This schedule is already in room ${sheet.roomId}.`, room: sheet.roomId };
    }
    // ⚠ `project:` + an opaque id. The room id is what a colleague types to join,
    // so it is minted here and travels IN the file — see A16 and `sheet.roomId`.
    const room = `project:${newId("project")}`;
    store().setSheet({ ...store().sheet, roomId: room });
    return {
      room,
      note: "Give this id and the server address to whoever should join. Save the schedule to keep it.",
    };
  },
});

register({
  name: "collab.connect",
  title: "Connect to the room",
  summary: "Join this schedule's sync room",
  description:
    "Join this schedule's sync room. The address, your identity and your colour come from Settings ▸ Collaboration; the ROOM comes from the schedule itself, and the join code from the local secret store — a credential must never travel in a settings template.",
  kind: "mutate",
  params: z
    .object({
      /** ⚠ Overrides for one call. Absent means "use what is configured". */
      room: z.string().optional(),
      url: z.string().optional(),
      token: z.string().optional(),
    })
    .strict(),
  handler: ({ room, url, token }) => {
    const settings = useSettingsStore.getState().settings.collab;
    const sheet = useSheetStore.getState().sheet;
    const roomId = room ?? sheet.roomId;
    const serverUrl = url ?? settings.serverUrl;
    // ⚠ Refuse with the REASON rather than dialling nothing. A connect that
    // silently does nothing is indistinguishable from a server that is down.
    // ⚠ **`error`, not `reason`** — every other action in this registry refuses with
    // `error`, and the one that did not had its refusals silently swallowed by the
    // first surface that tried to show them. A convention only helps while it is
    // one; a second word for the same thing is how a control ends up doing nothing
    // and saying nothing.
    if (!serverUrl) return { connected: false, error: "No server address is set (Settings ▸ Collaboration)." };
    if (!roomId) return { connected: false, error: "This schedule is not in a room yet." };
    if (!settings.identity) return { connected: false, error: "No identity is set (Settings ▸ Collaboration)." };

    useCollabStore.getState().connect({
      // ⚠ Handed over rather than imported by `collabStore` itself: `state`
      // reaching back into `store` was the last cycle in `plan.md` §5's layer
      // graph, and the conductor is the surface that legitimately holds both.
      store: useSheetStore,
      url: serverUrl,
      room: roomId,
      sheetId: sheet.id,
      token: token ?? useSecretsStore.getState().apiKeys["collab.joinCode"] ?? "",
      // ⚠ `author` must be stable per user and UNIQUE per session: two tabs
      // sharing one author id tie on `ts`, then tie on `author`, and `beats`
      // calls that "neither wins" — the second write vanishes while its author
      // watches. Identity is the person; this is the person in this session.
      author: `${settings.identity}#${crypto.randomUUID().slice(0, 8)}`,
      clientId: crypto.randomUUID(),
      identity: settings.identity,
      name: settings.displayName || settings.identity,
      color: settings.color,
    });
    return { connected: true, room: roomId, url: serverUrl };
  },
});

register({
  name: "collab.disconnect",
  title: "Leave the room",
  summary: "Stop syncing. Edits after this are local until you rejoin",
  description:
    "Stop syncing. ⚠ Edits made after this are local until you rejoin, and any conflicts already raised stay on screen — leaving is not an answer to them.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    useCollabStore.getState().disconnect();
    return { connected: false };
  },
});

register({
  name: "collab.setRoom",
  title: "Set this schedule's room",
  summary: "Bind this schedule to a sync room, or pass an empty id to unbind it",
  description:
    "Bind this schedule to a sync room, or pass an empty id to unbind it. ⚠ The room travels IN the file, because a room is a property of the schedule rather than of the person looking at it.",
  kind: "mutate",
  params: z.object({ room: z.string() }).strict(),
  handler: ({ room }) => {
    const store = useSheetStore.getState();
    store.setSheet({ ...store.sheet, roomId: room });
    return { room };
  },
});

register({
  name: "collab.status",
  title: "Collaboration status",
  summary: "Who is here, whether this client is connected, and how many local edits are waiting to be sent",
  description: "Who is here, whether this client is connected, and how many local edits are waiting to be sent.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const c = useCollabStore.getState();
    return {
      status: c.status,
      room: c.room,
      peers: c.peers.map((p) => ({ name: p.name, at: p.sheet?.rowId ?? null })),
      pending: c.pendingCount,
      conflicts: c.conflicts.length,
    };
  },
});

// ---------------------------------------------------------------------------
// §14.3 — published read-only links
// ---------------------------------------------------------------------------

/**
 * ⚠⚠ **`publish.link` is the FIRST action in this product to carry §3.1's
 * `confirm` guard**, and the guard has existed unused since Phase 0. §3.1 names
 * published links in its own list of outward-facing things, beside transmittals
 * and scheduled delivery: *"an agent must never be able to email forty
 * subcontractors"*. Publishing a programme to a URL anyone holding it can open is
 * the same act with a different envelope.
 *
 * ⚠ The consequence, which is the point rather than a side effect: **the MCP
 * bridge cannot publish.** It dispatches without consent and receives the refusal
 * — an agent may compose the export and must not be the thing that releases it.
 */
function publishDeps() {
  const settings = useSettingsStore.getState().settings.collab;
  return {
    serverUrl: settings.serverUrl,
    // ⚠ In `secretsStore` beside the join code, never in settings: a credential
    // must not travel in an exported settings template.
    adminToken: useSecretsStore.getState().apiKeys["collab.adminToken"] ?? "",
  };
}

register({
  name: "publish.link",
  title: "Publish a read-only link…",
  summary: "Publish this schedule as a read-only link anyone can open without an account",
  description:
    "Publish this schedule as a read-only link anyone can open without an account. ⚠ It serves a STATIC EXPORT frozen at this moment — a PDF of the current output template — so it does not update when the schedule does; re-publish for a fresh one. Optional expiry, password and a no-download flag. ⚠ The link carries YOUR access, frozen: it shows what you can see, not what the recipient could see, so publish the template that says what you mean to say. The URL is returned ONCE and cannot be recovered — the server keeps only a hash of it.",
  kind: "mutate",
  // ⚠ §3.1: outward-facing. See the note above.
  guard: "confirm",
  params: z
    .object({
      templateId: z.string().optional().describe("Which output template to plot. Default: the active one"),
      expiresInDays: z.number().int().positive().max(3650).optional(),
      password: z.string().min(1).optional(),
      noDownload: z.boolean().optional(),
    })
    .strict(),
  handler: async ({ templateId, expiresInDays, password, noDownload }) => {
    const deps = publishDeps();
    // ⚠ Refused BEFORE the plot: rendering a 40-page programme and then finding
    // there is nowhere to send it wastes the only slow part of this.
    const pre = publishPreflight(deps);
    if ("error" in pre) return pre;

    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const [{ plot }, { pagesToPdf }] = await Promise.all([
      import("../../output/plot"),
      import("../../output/pdf"),
    ]);
    const out = plot(ctx.input);
    const bytes = pagesToPdf(out.pages, { library: faceLibrary() });
    const sheet = useSheetStore.getState().sheet;
    const settings = useSettingsStore.getState().settings;
    const identity = settings.collab.identity;
    const now = Date.now();

    /**
     * §18.2.1's Collaboration ▸ Sharing, at WORKSPACE scope. ⚠ Applied HERE
     * rather than in the panel so an agent calling this action gets the firm's
     * standard too — the panel pre-fills the same values so the person sees what
     * they are about to publish, and this is the authority if the two disagree.
     */
    const opts = withShareDefaults({ expiresInDays, password, noDownload }, settings.sharing);

    const minted = await mintPublishedLink(deps, {
      capability: "viewSheet",
      targetId: sheet.id,
      ...(opts.expiresInDays ? { expiresAt: now + opts.expiresInDays * 86_400_000 } : {}),
      ...(opts.password ? { password: opts.password } : {}),
      ...(opts.noDownload ? { noDownload: opts.noDownload } : {}),
      // ⚠ A DECLARED name, and worth what `hello.identity` is worth on self-hosted
      // — useful in the listing, no kind of proof.
      createdBy: identity || "unknown",
      contentType: "application/pdf",
      filename: `${sheet.name || "Schedule"}.pdf`,
      renderedAt: now,
      bytesBase64: bytesToBase64(bytes),
    });
    if ("error" in minted) return minted;
    return {
      url: minted.url,
      id: minted.id,
      pages: out.pageCount,
      template: ctx.template.name,
      note: "Copy this URL now — the server keeps only a hash of it and cannot show it again.",
    };
  },
});

/**
 * ⚠ **One shape for one thing.** This action RESHAPES a link — `revokedAt` becomes
 * `revoked`, epoch ms become ISO strings — and the panel that reads it used to be
 * typed as the raw wire row, so it looked for `revokedAt` on an object that no
 * longer had one. A revoked link therefore rendered as live, with a Revoke button,
 * against a server that had already killed it. **TypeScript did not catch it
 * because the dispatch result was CAST**, and a cast is a claim rather than a
 * check. Exporting the type is what makes the compiler the thing that notices.
 */
export interface PublishedLinkSummary {
  id: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  accessCount: number;
  revoked: boolean;
  hasPassword: boolean;
}

export function summarizeLink(l: PublishedLinkRow): PublishedLinkSummary {
  return {
    id: l.id,
    createdBy: l.createdBy,
    createdAt: new Date(l.createdAt).toISOString(),
    expiresAt: l.expiresAt ? new Date(l.expiresAt).toISOString() : null,
    accessCount: l.accessCount,
    revoked: l.revokedAt !== null,
    hasPassword: l.hasPassword,
  };
}

register({
  name: "publish.list",
  title: "Published links…",
  summary: "Every link this workspace has published, with how often each has been opened",
  description:
    "Every link this workspace has published, with their access counts. ⚠ A revoked link is still LISTED — revocation is a stamp, so 'when did this stop working' has an answer — and its stored export is gone.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const listed = await listPublishedLinks(publishDeps());
    if ("error" in listed) return listed;
    return { links: listed.links.map(summarizeLink) };
  },
});

register({
  name: "publish.revoke",
  title: "Revoke a published link",
  summary: "Stop a published link working, immediately",
  description:
    "Stop a published link working, immediately. ⚠ Its stored export is DELETED with it: the row survives so the link stays listed with its access count, but the schedule somebody has withdrawn does not stay sitting on a server that serves it without an account. ⚠ There is no un-revoke — re-publish instead.",
  kind: "mutate",
  // ⚠ Not guarded. `confirm` is about outward-facing RELEASE (§3.1); withdrawing
  // access is the safe direction, and a guard on it would put a dialog between a
  // person and the fastest thing they can do about a link they regret.
  params: z.object({ id: z.string().min(1) }).strict(),
  handler: async ({ id }) => {
    const done = await revokePublishedLink(publishDeps(), id);
    if ("error" in done) return done;
    return { revoked: id };
  },
});

// ---------------------------------------------------------------------------
// docs/hosting.md §4a — the permission model, delivered to the server
// ---------------------------------------------------------------------------

/**
 * ⚠⚠ **D12 said the whole permissions surface lives in Sequence; invariant 6 says
 * only the SERVER may believe it. Until these two actions there was no way for the
 * rules to travel between the two.** The panel has authored a model since
 * 2026-07-28 that the server had no way to receive.
 *
 * ⚠ **`permission.push` carries §3.1's `confirm` guard**, and it is a judgement
 * call worth stating: §3.1's list names outward-facing SENDING — transmittals,
 * scheduled delivery, notifications, published links — and this is neither a send
 * nor a bulk date move. It is guarded because of what it does rather than what it
 * resembles: **it replaces, wholly and immediately, what every other person on that
 * server may see.** One push can revoke a team or hand a stranger a workspace, with
 * no undo on the far side. ⚠ The consequence is deliberate — an agent may draft a
 * model and may not install it. ⚠ If §3.1 is ever revised, this is an extension of
 * its list and wants a clause of its own rather than remaining an inference.
 */
register({
  name: "permission.push",
  title: "Send the permission model to the server…",
  summary: "Send the roles and dynamic views authored here to the server, which is what actually enforces them",
  description:
    "Send this workspace's authored roles and dynamic views to the collaboration server, which is the only thing that enforces them. ⚠ It REPLACES the server's model wholly — anything authored elsewhere and not present here is gone, and if two admins push at once the last one wins and the other is not told. ⚠ The server stamps its OWN workspace id. ⚠ Needs the server admin token (Permissions panel): self-hosted has no other authentication.",
  kind: "mutate",
  guard: "confirm",
  params: NO_ARGS,
  handler: async () => {
    const { assignments, dynamicViews } = usePermissionsStore.getState();
    const out = await pushPermissionModel(publishDeps(), { assignments, dynamicViews });
    if ("error" in out) return out;
    return {
      workspaceId: out.workspaceId,
      assignments: out.assignments,
      dynamicViews: out.dynamicViews,
      note: "The server now enforces this model for everyone who connects.",
    };
  },
});

register({
  name: "permission.pull",
  title: "What is the server enforcing?",
  summary: "Read back the permission model the server is really enforcing, to compare it with the authored one",
  description:
    "Read back the permission model the server is actually enforcing, so an authored model can be compared with a live one. ⚠ A NULL model means nothing is authored there, which grants nobody anything — it never means 'no restrictions'. ⚠ Read-only: this never changes what is on the server or in this app.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const out = await pullPermissionModel(publishDeps());
    if ("error" in out) return out;
    const local = usePermissionsStore.getState();
    return {
      workspaceId: out.workspaceId,
      enforcing: out.model
        ? { assignments: out.model.assignments.length, dynamicViews: out.model.dynamicViews.length }
        : null,
      authoredHere: { assignments: local.assignments.length, dynamicViews: local.dynamicViews.length },
      // ⚠ A count comparison, not a diff. Saying "in sync" from two numbers would
      // be a claim this cannot support — two models can agree on counts and differ
      // on every rule in them.
      note: out.model
        ? "Counts only. Equal counts are not proof the two models agree."
        : "The server is enforcing NOTHING, which grants nobody anything.",
    };
  },
});

// ---------------------------------------------------------------------------
// §13.4 — restoring a row to a prior state
// ---------------------------------------------------------------------------

register({
  name: "history.restoreRow",
  title: "Restore this row to an earlier state",
  summary: "Put a row's cells back as they stood at a moment in its history",
  description:
    "Put a row's cells back as they stood at a moment in its history. ⚠ It REFUSES when the log does not reach back that far — restoring to a state that was never real would write a fiction into the schedule and record it as an edit somebody made. ⚠ Only cells are restored: a deleted row is not resurrected and a move is not undone. ⚠ The restore is itself an edit — it is recorded, it syncs, and one undo takes it back.",
  kind: "mutate",
  params: z
    .object({
      rowId: z.string().min(1),
      at: z.number().int().positive().describe("Epoch ms — a moment from `history.points`"),
    })
    .strict(),
  handler: ({ rowId, at }) => {
    const sheet = useSheetStore.getState().sheet;
    const row = sheet.rows.find((r) => r.id === rowId);
    if (!row) return { error: `No row ${rowId} on this sheet.` };

    const entries = useHistoryStore.getState().entries;
    const out = cellsAt(entries, rowId, at, row.cells);
    /**
     * ⚠ **The refusal is the feature.** A plausible-but-unverifiable row is the one
     * outcome §13.4 must not produce, and the message says what would fix it.
     *
     * ⚠ **The PANEL cannot reach this branch, and that is a property worth knowing
     * rather than a dead path.** Its buttons come from `restorePoints`, which
     * returns the timestamps of entries the log actually holds — so every point a
     * person can click has an entry at that moment and is reachable by
     * construction. This branch is for the AGENT surface, where an arbitrary `at`
     * can be supplied, and for a caller that keeps a timestamp while the log moves
     * on beneath it. Verified by driving the panel: every offered point restored.
     */
    if (!out.complete) {
      return {
        error:
          "This row's history does not reach back that far, so it cannot be restored to that moment. " +
          "The log is bounded and older entries may have been dropped or left in the file.",
        restored: false,
      };
    }
    if (out.undone === 0) return { restored: false, note: "That is already how this row stands." };

    // ⚠ Through `setCells`, so it is ONE undo step (§2.2), one diff to the room,
    // and one set of history entries — a restore is an ordinary edit, not a
    // privileged rewrite of the past.
    const writes = [...new Set([...Object.keys(row.cells), ...Object.keys(out.cells)])].map((columnId) => ({
      rowId: rowId as RowId,
      columnId: columnId as ColumnId,
      value: (out.cells[columnId] ?? null) as CellValue,
    }));
    useSheetStore.getState().setCells(writes);
    return { restored: true, changes: out.undone, at: new Date(at).toISOString() };
  },
});

register({
  name: "history.points",
  title: "When could this row be restored to?",
  summary: "The moments a row could be restored to, newest first",
  description:
    "The moments a row could be restored to, newest first. ⚠ One per distinct TIMESTAMP rather than per entry: a single commit stamps every entry alike, so a point per entry would offer identical choices and let somebody restore to the middle of one edit.",
  kind: "read",
  params: z.object({ rowId: z.string().min(1) }).strict(),
  handler: ({ rowId }) => ({
    points: restorePoints(useHistoryStore.getState().entries, rowId).map((at) => ({
      at,
      when: new Date(at).toISOString(),
    })),
  }),
});

register({
  name: "history.export",
  title: "Export the activity log…",
  summary: "Export the activity log as CSV, filtered by row, column, person or date",
  description:
    "Export the activity log as CSV, filterable by row, column, person and date range. ⚠ The file carries its own PROVENANCE — which record it came from, the window it covers, how many entries exist beyond it, the RETENTION WINDOW it was cut with (re-applied at the moment of export, and how many entries that window and the log's 5000-entry limit dropped), and that the 'who' is a name declared by a client rather than an identity this system verified. An export for a claim is read by somebody who was not there, and a spreadsheet of names with no provenance reads as more than it is. ⚠ Values that would execute in a spreadsheet are made inert.",
  kind: "read",
  params: z
    .object({
      rowId: z.string().optional(),
      columnId: z.string().optional(),
      author: z.string().optional().describe("A person, not a session — 'ann@x', not 'ann@x#a1b2'"),
      kind: z
        .enum(["cell", "row", "rowDelete", "structure"])
        .optional()
        .describe("Which kinds of change. `structure` is sheet and permission changes."),
      from: z.number().int().positive().optional().describe("Epoch ms, inclusive"),
      to: z.number().int().positive().optional(),
    })
    .strict(),
  handler: (filter) => {
    const sheet = useSheetStore.getState().sheet;
    /**
     * ⚠⚠ §13.4's retention window is re-applied AT THE EXPORT'S OWN MOMENT, before
     * anything is read. The log prunes on append, so a session left idle past the
     * window still holds entries the window has passed — and an export is exactly
     * the document that must not contain them while its header says it does not.
     */
    const exportedAt = Date.now();
    useHistoryStore.getState().retain(exportedAt);
    const h = useHistoryStore.getState();
    const collab = useCollabStore.getState();
    /**
     * ⚠ **The ROOM's record when connected, and it is labelled as such.** The two
     * logs are never merged (see `historyStore`), so an export has to pick one and
     * say which — an export that silently blended them would be the fuzzy merge
     * this product declined to build, delivered as a file somebody argues from.
     */
    const useRoom = collab.status === "live" && h.remote !== null;
    const source = useRoom ? h.remote!.entries : h.entries;
    const total = useRoom ? h.remote!.total : Math.max(h.fileTotal, h.entries.length);

    const rows = sheet.rows;
    const retention = {
      days: h.retentionDays,
      cutoff: retentionCutoff(exportedAt, h.retentionDays),
      droppedByAge: h.droppedByAge,
      droppedByCap: h.droppedByCap,
      ceiling: HISTORY_LIMIT,
    };
    const csv = toCsv(filterHistory(source, filter), {
      source: useRoom ? "room" : "local",
      total,
      sheetName: sheet.name,
      exportedAt,
      retention,
      // ⚠ §1.4's row NUMBER, and `null` when the row is gone — a deleted row has no
      // number, and inventing one points an auditor at whatever sits there now.
      rowNumber: (rowId) => {
        const i = rows.findIndex((r) => r.id === rowId);
        return i === -1 ? null : i + 1;
      },
      columnName: (columnId) => sheet.columns.find((c) => c.id === columnId)?.name ?? columnId,
      // ⚠ The filter travels with the file — see `ExportContext.filter`.
      filter,
    });
    return {
      source: useRoom ? "room" : "local",
      entries: filterHistory(source, filter).length,
      of: total,
      // ⚠ The window as data, for an agent — the CSV states it in prose. `null`
      // for the room's record, which this machine's window never touched.
      retention: useRoom
        ? null
        : {
            days: retention.days,
            since: retention.cutoff === null ? null : new Date(retention.cutoff).toISOString(),
            droppedByAge: retention.droppedByAge,
            droppedByCap: retention.droppedByCap,
          },
      csv,
    };
  },
});

register({
  name: "history.recoverable",
  title: "What deleted rows can be recovered?",
  summary: "Deleted rows that could still be put back, newest first",
  description:
    "Rows the activity log says were deleted and could be put back, newest first. ⚠ The RETENTION WINDOW is the log's own reach — a row is recoverable for exactly as long as its deletion entry survives, and no longer. ⚠ A row already back on the sheet is not listed: recovering it again would duplicate it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const rows = useSheetStore.getState().sheet.rows;
    const onSheet = new Set(rows.map((r) => String(r.id)));
    return {
      rows: recoverableRows(useHistoryStore.getState().entries, (id) => onSheet.has(id)).map((r) => ({
        rowId: r.rowId,
        deletedAt: new Date(r.at).toISOString(),
        deletedBy: displayAuthor(r.author),
      })),
    };
  },
});

register({
  name: "history.recoverRow",
  title: "Recover a deleted row",
  summary: "Put a deleted row back with the values it held when it went",
  description:
    "Put a deleted row back with the values it held when it was deleted. ⚠ It REFUSES when the log no longer carries them — a row recovered without its values is not the row that was deleted, and returning an empty one under its old id would look like a successful recovery. ⚠ The row comes back at the END of the sheet, not at its old position: the rows around it have moved on, and guessing where it belonged would be a placement nobody chose.",
  kind: "mutate",
  params: z.object({ rowId: z.string().min(1) }).strict(),
  handler: ({ rowId }) => {
    const store = useSheetStore.getState();
    if (store.sheet.rows.some((r) => String(r.id) === rowId)) {
      return { error: "That row is already on this sheet.", recovered: false };
    }
    const found = deletedRow(useHistoryStore.getState().entries, rowId);
    if (!found) {
      return {
        error:
          "This row cannot be recovered: the activity log no longer carries the values it held. " +
          "A deleted row is recoverable for as long as the activity log keeps its deletion, and this one has passed out of it. Settings ▸ Advanced ▸ Data sets how long the log keeps changes.",
        recovered: false,
      };
    }

    /**
     * ⚠ **A NEW id, not the old one.** Re-using it would collide with the tombstone
     * the room holds for that id under LWW — the delete would win the race and the
     * recovered row would vanish again, in front of whoever recovered it. A recovery
     * is a new row carrying the old values, and the history says where they came
     * from.
     */
    const newRowId = store.addRow();
    store.setCells(
      Object.entries(found.cells).map(([columnId, value]) => ({
        rowId: newRowId,
        columnId: columnId as ColumnId,
        value: value as CellValue,
      })),
    );
    return {
      recovered: true,
      rowId: newRowId,
      from: rowId,
      deletedAt: new Date(found.at).toISOString(),
      note: "Recovered as a new row at the end of the sheet, with the values it held when deleted.",
    };
  },
});

register({
  name: "developer.diagnostics",
  title: "Diagnostics log",
  summary: "Read or clear recent verbose action diagnostics",
  description:
    "Return recent entries recorded while Settings ▸ Advanced ▸ Developer ▸ Verbose logging is enabled. Pass `clear: true` to empty the buffer.",
  kind: "read",
  params: z.object({ clear: z.boolean().optional().describe("When true, clear buffered diagnostics after reading") }),
  handler: ({ clear }) => {
    const verboseLogging = useSettingsStore.getState().settings.developer.verboseLogging;
    const entries = getDiagnostics();
    if (clear) clearDiagnostics();
    return { verboseLogging, count: entries.length, cleared: Boolean(clear), entries };
  },
});

register({
  name: "calendar.listLibrary",
  title: "List workspace calendar library",
  summary: "List working calendars saved in the shared workspace library",
  description:
    "Return all reusable working calendars saved in the workspace calendar library (`Settings ▸ Scheduling ▸ Calendars`).",
  kind: "read",
  params: z.object({}),
  handler: () => {
    const calendars = useCalendarLibraryStore.getState().calendars;
    return {
      count: calendars.length,
      calendars: calendars.map((c) => ({
        id: c.id,
        name: c.name,
        workdays: c.workdays,
        hoursPerDay: c.hoursPerDay ?? null,
        exceptions: c.exceptions?.length ?? 0,
      })),
    };
  },
});

register({
  name: "calendar.saveToLibrary",
  title: "Save calendar to workspace library",
  summary: "Save the sheet's project calendar or a named calendar to the workspace library",
  description:
    "Save a working calendar from the active sheet into the shared workspace calendar library so other programmes can reuse it. Defaults to the sheet's project calendar; pass `calendarId` to save a per-row calendar instead.",
  kind: "mutate",
  params: z.object({
    calendarId: z.string().optional().describe("Per-row calendar id on the active sheet; omit to save the project calendar"),
    name: z.string().min(1).optional().describe("Optional display name in the workspace library"),
  }),
  handler: ({ calendarId, name }) => {
    const s = store();
    let source: ProjectCalendar;
    if (calendarId) {
      const found = (s.sheet.schedule.calendars ?? []).find((c) => c.id === calendarId);
      if (!found) return { error: `No calendar on this sheet with id "${calendarId}".` };
      source = found;
    } else {
      const project = s.sheet.schedule.projectCalendar;
      source = project ?? {
        id: DEFAULT_CALENDAR.id,
        name: DEFAULT_CALENDAR.name,
        workdays: [...DEFAULT_CALENDAR.workdays],
        hoursPerDay: DEFAULT_CALENDAR.hoursPerDay,
      };
    }
    const lib = useCalendarLibraryStore.getState();
    const id = source.id === DEFAULT_CALENDAR.id && name ? newId("row").replace("row_", "cal_") : source.id;
    const saved: ProjectCalendar = {
      ...source,
      id,
      name: name ?? source.name,
    };
    lib.upsert(saved);
    return { saved: saved.name, id: saved.id, count: useCalendarLibraryStore.getState().calendars.length };
  },
});

register({
  name: "calendar.applyFromLibrary",
  title: "Apply calendar from workspace library",
  summary: "Apply a saved workspace calendar as the project calendar or a per-row calendar",
  description:
    "Copy a calendar from the workspace calendar library onto the active sheet — either as its project calendar (`target: \"project\"`, default) or into its named per-row calendars (`target: \"row\"`).",
  kind: "mutate",
  params: z.object({
    id: z.string().min(1).describe("Workspace calendar id to apply"),
    target: z.enum(CALENDAR_APPLY_TARGETS).default("project").describe("Apply as the sheet's project calendar or as a named per-row calendar"),
  }),
  handler: ({ id, target }) => {
    const cal = useCalendarLibraryStore.getState().calendars.find((c) => c.id === id);
    if (!cal) return { error: `No workspace calendar with id "${id}".` };
    const s = store();
    if (target === "project") {
      s.setProjectCalendar({ ...cal, id: s.sheet.schedule.projectCalendar?.id ?? DEFAULT_CALENDAR.id });
      const after = store();
      return {
        applied: cal.name,
        id: cal.id,
        target,
        projectFinish: after.derived?.projectFinish ?? null,
      };
    }
    const projectId = s.sheet.schedule.projectCalendar?.id ?? DEFAULT_CALENDAR.id;
    const rowId = cal.id === projectId ? `cal_${newId("row").slice(4)}` : cal.id;
    const existing = s.sheet.schedule.calendars ?? [];
    const entry: ProjectCalendar = { ...cal, id: rowId };
    const idx = existing.findIndex((c) => c.id === rowId);
    const next = idx >= 0 ? existing.map((c, i) => (i === idx ? entry : c)) : [...existing, entry];
    s.setCalendars(next);
    const after = store();
    return {
      applied: cal.name,
      id: rowId,
      target,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  },
});

register({
  name: "calendar.removeFromLibrary",
  title: "Remove calendar from workspace library",
  summary: "Delete a saved working calendar from the shared workspace library",
  description:
    "Remove a saved working calendar from the workspace calendar library by `id`. Programmes that already applied a copy keep theirs.",
  kind: "mutate",
  params: z.object({ id: z.string().min(1).describe("Workspace calendar id to remove") }),
  handler: ({ id }) => {
    const lib = useCalendarLibraryStore.getState();
    const found = lib.calendars.find((c) => c.id === id);
    if (!found) return { error: `No workspace calendar with id "${id}".` };
    lib.remove(id);
    return { removed: found.name, id, count: useCalendarLibraryStore.getState().calendars.length };
  },
});
