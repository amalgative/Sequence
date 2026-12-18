import { idleReason, NO_ARGS, register, store } from "./context";
import { z } from "zod";
import { SchedulingModeSchema } from "../../model";
import { findSystemColumn } from "../../model/column";
import { viewIsShareable, effectiveRole, explainVerdict, permissionsMatrixToCsv, ROLES, SCOPES, serverRole, viewExposure, type ScopePath } from "../../model/permissions";
import { WEEKDAY_NAMES } from "../../model/dates";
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

register({
  name: "permission.exportMatrixCsv",
  title: "Export permissions matrix CSV",
  summary: "Serialize role assignments and dynamic view shares into CSV",
  description:
    "Export all workspace role assignments and dynamic view principals (including column and editable column counts) as CSV text.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet } = store();
    const p = perms();
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-permissions.csv`,
      csv: permissionsMatrixToCsv(p.assignments, p.dynamicViews),
      assignments: p.assignments.length,
      views: p.dynamicViews.length,
    };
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
  name: "settings.exportJson",
  title: "Export settings & profiles JSON",
  summary: "Serialize user preferences and workspace profiles (never API keys or tokens) as JSON",
  description:
    "Export current user settings and saved workspace profiles as portable JSON. Local device secrets (API keys and session tokens) are never included.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const settings = useSettingsStore.getState().settings;
    const profiles = useProfilesStore.getState().profiles;
    return {
      filename: "amalgative-sequence-settings.json",
      json: JSON.stringify({ version: 1, settings, profiles }, null, 2),
      profileCount: profiles.length,
    };
  },
});

register({
  name: "settings.importJson",
  title: "Import settings & profiles JSON",
  summary: "Validate and apply user preferences and/or workspace profiles from JSON",
  description:
    "Parse a JSON settings bundle ({ settings, profiles }) and apply valid preferences and profiles safely via schema parsers.",
  kind: "mutate",
  params: z.object({ json: z.string().min(1) }),
  handler: ({ json }) => {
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
  },
});

register({
  name: "settings.resetSection",
  title: "Reset a settings section to defaults",
  summary: "Restore all settings in a Settings section to shipped defaults",
  description: "Reset every setting path in the specified Settings section id back to DEFAULT_SETTINGS.",
  kind: "mutate",
  params: z.object({ sectionId: z.string().min(1) }),
  handler: ({ sectionId }) => {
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
        "How many hours a working day of this calendar holds — what the `40h` converts against. ⚠ DERIVED when `shifts` are given, so passing both is refused unless they agree.",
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
  },
});

register({
  name: "schedule.calendars",
  title: "List this sheet's working calendars",
  summary: "Every calendar a row may name, with the id to put in its Calendar cell",
  description:
    "The calendars for this programme — the project's own and any others defined beside it. ⚠⚠ The `id` is what goes in a row's **Calendar** cell, NOT the name: `schedule.ts` matches on id, and a name is a label somebody may rename. A row with an empty Calendar cell works to the project calendar, which is what every row means unless it says otherwise.",
  kind: "read",
  params: z.object({}),
  handler: () => {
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
  },
});

register({
  name: "schedule.defineCalendar",
  title: "Define a calendar rows can name",
  summary: "Add, replace or remove one named calendar beside the project's",
  description:
    "The per-row calendars — define a calendar a row may name in its **Calendar** column. ⚠ This is NOT the project calendar; use `schedule.setCalendar` for that. ⚠⚠ Replaces the calendar with this `id` if one exists, so calling twice does not create two. Pass `workdays: null` to REMOVE it — rows still naming it are then warned about by the scheduler rather than silently re-planned onto the project calendar.",
  kind: "mutate",
  params: z.object({
    id: z.string().describe("Stable id. This is what goes in a row's Calendar cell — rows name it by id, never by name."),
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
    "Hour precision is a per-sheet setting, off by default: most construction programmes are day-grained and hour precision only adds noise. With it ON, a 4h task occupies half a working day and two of them in series share ONE day; with it off a sub-day duration is planned as a whole day. ⚠⚠ It needs the project calendar to define SHIFTS (`schedule.setCalendar`) — without them the engine has no working day to place work inside, keeps the programme day-grained and says so in a warning. This reports whether that is the case rather than letting it be discovered later.",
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
  },
});

register({
  name: "schedule.setDefaultSchedulingMode",
  title: "Set the default scheduling mode for new rows",
  summary: "Whether new rows are scheduled by the engine or carry dates you set yourself",
  description:
    "New rows are Auto by default; the default is a project setting. AUTO means the engine owns Start and Finish; MANUAL means the user does, logic still being recorded and drawn but not moving the row. ⚠ Applies AT CREATION only: changing this never rewrites rows that already exist, so switching back to auto leaves the manual rows manual. ⚠ The Scheduling column is hidden by default, so a project set to manual is best read with that column shown — the mode is per-row data, not a mode the whole sheet is in.",
  kind: "mutate",
  params: z.object({
    mode: SchedulingModeSchema.describe("auto (the engine owns the dates) or manual (the user does)"),
  }),
  handler: ({ mode }) => {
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
