import { NO_ARGS, register } from "./context";
import { z } from "zod";
import { SchedulingModeSchema } from "../../model";
import { ROLES, SCOPES } from "../../model/permissions";
import { WEEKDAY_NAMES } from "../../model/dates";

let _implPromise: Promise<typeof import("../impl/permissionSettingsHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/permissionSettingsHandlers"));

register({
  name: "permission.list",
  title: "List permission rules",
  summary: "Every role assignment and dynamic view authored here, and what each one would expose",
  description:
    "Every role assignment and dynamic view authored in this workspace, plus what each view would expose. ⚠ NOTHING HERE IS ENFORCED: permission is evaluated server-side per reader, per row, per column, and collaboration is Phase 4. Until then anyone with the file has the whole file.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_permission_list(),
});

const _p_permission_explain = z.object({
    principal: z.string().describe("A user id or email"),
    groups: z.array(z.string()).default([]).describe("Group memberships to resolve with"),
  });
export type P_permission_explain = z.infer<typeof _p_permission_explain>;
register({
  name: "permission.explain",
  title: "Explain someone's effective role",
  summary: "Which grant decides this person's role here, and which grants lose out and why",
  description:
    "Which grant would decide this person's role here, and which grants would LOSE and why. ⚠ The winner is named and a loser is shown as having lost, because two of the three tie-breaks are not obvious — and one is deliberately the SURPRISING direction: between two group grants at the same scope the LEAST privileged wins, so adding somebody to a second group can REDUCE their access. Most systems union group grants. ⚠ Resolution, not enforcement: the server decides what anybody actually receives. ⚠ Only the sheet scope has a real id in this client, so scopes it cannot identify are treated as 'some object, unspecified' — a grant naming a specific workspace is excluded, one applying to every workspace is included.",
  kind: "read",
  params: _p_permission_explain,
  handler: async (args) => (await _impl()).h_permission_explain(args),
});

const _p_permission_assign = z.object({
    principal: z.string().describe("A user id/email, or a group name"),
    kind: z.enum(["user", "group"]).default("user"),
    role: z.enum(ROLES),
    scope: z.enum(SCOPES).default("sheet"),
    objectId: z.string().optional().describe("Which object at that scope; omit for all of them"),
  });
export type P_permission_assign = z.infer<typeof _p_permission_assign>;
register({
  name: "permission.assign",
  title: "Assign a role",
  summary: "Give a person or group a role over the workspace, a project, a sheet or a view",
  description:
    "Author a role assignment: a user or group, a role (owner, admin, editor, editorNoShare, commenter, viewer) and a scope (workspace, project, sheet, report, dashboard, view), with the more specific scope winning. ⚠ AUTHORING ONLY — this grants nobody anything today; see `permission.list`. ⚠ `admin` is everything EXCEPT delete and transfer, and `editorNoShare` is an editor who cannot invite.",
  kind: "mutate",
  params: _p_permission_assign,
  handler: async (args) => (await _impl()).h_permission_assign(args),
});

const _p_permission_revoke = z.object({ id: z.string() });
export type P_permission_revoke = z.infer<typeof _p_permission_revoke>;
register({
  name: "permission.revoke",
  title: "Revoke a role assignment",
  summary: "Remove a role assignment",
  description:
    "Remove a role assignment by id. ⚠ Authoring only — it revokes a rule nothing is enforcing yet, so it does not cut anybody's access today.",
  kind: "mutate",
  params: _p_permission_revoke,
  handler: async (args) => (await _impl()).h_permission_revoke(args),
});

register({
  name: "permission.listViews",
  title: "List dynamic views",
  summary: "The dynamic views, with how many rows and columns each exposes and how many are editable",
  description:
    "The dynamic views with what each would EXPOSE — rows of total, columns of total, how many are editable, and any column marked editable that is not exposed at all. ⚠ Authoring only: none of this is enforced yet.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_permission_listViews(),
});

const _p_permission_createView = z.object({ name: z.string() });
export type P_permission_createView = z.infer<typeof _p_permission_createView>;
register({
  name: "permission.createView",
  title: "Create a dynamic view",
  summary: "Create a dynamic view. It starts exposing nothing until you say what it may show",
  description:
    "Create a dynamic view. ⚠ It starts exposing NOTHING — an empty column list is no columns, not every column, because a half-finished view that quietly granted the whole sheet is the classic permission bug. Use `permission.updateView` to expose columns deliberately.",
  kind: "mutate",
  params: _p_permission_createView,
  handler: async (args) => (await _impl()).h_permission_createView(args),
});

const _p_permission_updateView = z.object({
    view: z.string().describe("Name or id"),
    name: z.string().optional(),
    columns: z.array(z.string()).optional().describe("Column names or ids to EXPOSE; replaces"),
    editableColumns: z.array(z.string()).optional().describe("Of those, the writable ones"),
  });
export type P_permission_updateView = z.infer<typeof _p_permission_updateView>;
register({
  name: "permission.updateView",
  title: "Change a dynamic view",
  summary: "Set a dynamic view's exposed columns, editable columns or name, and report what it would then expose",
  description:
    "Set a dynamic view's exposed columns, editable columns or name, and report what it would then expose. ⚠ An editable column that is NOT exposed is reported back as `editableButHidden` rather than silently accepted — it reads as 'they can edit it' while the field is not on their screen.",
  kind: "mutate",
  params: _p_permission_updateView,
  handler: async (args) => (await _impl()).h_permission_updateView(args),
});

const _p_permission_deleteView = z.object({ view: z.string() });
export type P_permission_deleteView = z.infer<typeof _p_permission_deleteView>;
register({
  name: "permission.deleteView",
  title: "Delete a dynamic view",
  summary: "Remove a dynamic view",
  description:
    "Remove a dynamic view. ⚠ Authoring only — it withdraws a rule nothing is enforcing yet, so it cuts nobody's access today.",
  kind: "mutate",
  params: _p_permission_deleteView,
  handler: async (args) => (await _impl()).h_permission_deleteView(args),
});

register({
  name: "permission.exportMatrixCsv",
  title: "Export permissions matrix CSV",
  summary: "Serialize role assignments and dynamic view shares into CSV",
  description:
    "Export all workspace role assignments and dynamic view principals (including column and editable column counts) as CSV text.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_permission_exportMatrixCsv(),
});

const _p_settings_list = z.object({ query: z.string().optional() });
export type P_settings_list = z.infer<typeof _p_settings_list>;
register({
  name: "settings.list",
  title: "List settings",
  summary: "Every setting with its path, its current value, and whether that value was set or is the default",
  description:
    "Every setting with its path, current value, and whether that value was SET or is the shipped default. Pass a query to search by name, section or hint, the same search the panel uses.",
  kind: "read",
  params: _p_settings_list,
  handler: async (args) => (await _impl()).h_settings_list(args),
});

const _p_settings_set = z.object({ path: z.string(), value: z.unknown() });
export type P_settings_set = z.infer<typeof _p_settings_set>;
register({
  name: "settings.set",
  title: "Change a setting",
  summary: "Change one setting by its path",
  description:
    "Set one of the settings by path — `settings.list` gives the paths. ⚠ An unknown path is REFUSED, and a value the schema rejects is refused with the reason: `writeSetting` ignores an unknown path silently, which is the right behaviour for a panel that cannot produce one and the wrong behaviour for a caller that can.",
  kind: "mutate",
  params: _p_settings_set,
  handler: async (args) => (await _impl()).h_settings_set(args),
});

register({
  name: "settings.exportJson",
  title: "Export settings & profiles JSON",
  summary: "Serialize user preferences and workspace profiles (never API keys or tokens) as JSON",
  description:
    "Export current user settings and saved workspace profiles as portable JSON. Local device secrets (API keys and session tokens) are never included.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_settings_exportJson(),
});

const _p_settings_importJson = z.object({ json: z.string().min(1) });
export type P_settings_importJson = z.infer<typeof _p_settings_importJson>;
register({
  name: "settings.importJson",
  title: "Import settings & profiles JSON",
  summary: "Validate and apply user preferences and/or workspace profiles from JSON",
  description:
    "Parse a JSON settings bundle ({ settings, profiles }) and apply valid preferences and profiles safely via schema parsers.",
  kind: "mutate",
  params: _p_settings_importJson,
  handler: async (args) => (await _impl()).h_settings_importJson(args),
});

const _p_settings_resetSection = z.object({ sectionId: z.string().min(1) });
export type P_settings_resetSection = z.infer<typeof _p_settings_resetSection>;
register({
  name: "settings.resetSection",
  title: "Reset a settings section to defaults",
  summary: "Restore all settings in a Settings section to shipped defaults",
  description: "Reset every setting path in the specified Settings section id back to DEFAULT_SETTINGS.",
  kind: "mutate",
  params: _p_settings_resetSection,
  handler: async (args) => (await _impl()).h_settings_resetSection(args),
});

register({
  name: "schedule.recalculate",
  title: "Recalculate the schedule",
  summary: "Run the forward and backward passes now and clear the out-of-date flag",
  description:
    "The explicit Recalculate. Runs the forward and backward passes now and clears the out-of-date flag. ⚠ In AUTOMATIC mode (the default) the schedule is already current and this changes nothing — it exists for MANUAL mode, where calculation is held back for bulk editing. ⚠ Not an edit: it touches no row, so it does not enter the undo stack, mark the file dirty, or replicate.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_schedule_recalculate(),
});

const _p_schedule_setAutoCalculate = z.object({ on: z.boolean() });
export type P_schedule_setAutoCalculate = z.infer<typeof _p_schedule_setAutoCalculate>;
register({
  name: "schedule.setAutoCalculate",
  title: "Calculate automatically, or by hand",
  summary: "Recalculate on every change, or only when asked — useful while making many edits",
  description:
    "Calculation runs on change by default; manual calculation, with an explicit Recalculate, exists for bulk editing. Turn it off to hold the schedule still while making many edits; the dates on screen then stop following the rows and the status bar says so until you recalculate. Turning it back on recomputes at once.",
  kind: "mutate",
  params: _p_schedule_setAutoCalculate,
  handler: async (args) => (await _impl()).h_schedule_setAutoCalculate(args),
});

const _p_schedule_setCalendar = z.object({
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
  });
export type P_schedule_setCalendar = z.infer<typeof _p_schedule_setCalendar>;
register({
  name: "schedule.setCalendar",
  title: "Set the project's working calendar",
  summary: "The programme's working week and its dated exceptions, such as shutdowns and worked weekends",
  description:
    "The working calendar for this programme: which WEEKDAYS are worked, and dated EXCEPTIONS in both directions — `working: false` is a site shutdown that removes a working day, `working: true` is a Saturday pour that adds one. Pass null to return to the built-in Monday-to-Friday. ⚠ Durations are a calendar WALK, so changing this re-plans every date in the programme.",
  kind: "mutate",
  params: _p_schedule_setCalendar,
  handler: async (args) => (await _impl()).h_schedule_setCalendar(args),
});

register({
  name: "schedule.calendars",
  title: "List this sheet's working calendars",
  summary: "Every calendar a row may name, with the id to put in its Calendar cell",
  description:
    "The calendars for this programme — the project's own and any others defined beside it. ⚠⚠ The `id` is what goes in a row's **Calendar** cell, NOT the name: `schedule.ts` matches on id, and a name is a label somebody may rename. A row with an empty Calendar cell works to the project calendar, which is what every row means unless it says otherwise.",
  kind: "read",
  params: z.object({}),
  handler: async () => (await _impl()).h_schedule_calendars(),
});

const _p_schedule_defineCalendar = z.object({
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
  });
export type P_schedule_defineCalendar = z.infer<typeof _p_schedule_defineCalendar>;
register({
  name: "schedule.defineCalendar",
  title: "Define a calendar rows can name",
  summary: "Add, replace or remove one named calendar beside the project's",
  description:
    "The per-row calendars — define a calendar a row may name in its **Calendar** column. ⚠ This is NOT the project calendar; use `schedule.setCalendar` for that. ⚠⚠ Replaces the calendar with this `id` if one exists, so calling twice does not create two. Pass `workdays: null` to REMOVE it — rows still naming it are then warned about by the scheduler rather than silently re-planned onto the project calendar.",
  kind: "mutate",
  params: _p_schedule_defineCalendar,
  handler: async (args) => (await _impl()).h_schedule_defineCalendar(args),
});

const _p_schedule_setCriticalThreshold = z.object({
    days: z.number().finite().describe("Total float at or below which a row is critical. May be negative."),
  });
export type P_schedule_setCriticalThreshold = z.infer<typeof _p_schedule_setCriticalThreshold>;
register({
  name: "schedule.setCriticalThreshold",
  title: "Set the critical-float threshold",
  summary: "How little total float still counts as critical, in days",
  description:
    "The critical threshold — a row is critical when its Total Float is at or below it — in days, per project. Default 0. ⚠ NEGATIVE is allowed and meaningful — a threshold of -5 means \"critical is already five days late\", which is how a recovery programme is run, and negative float is never clamped, because hiding it is how programmes lie.",
  kind: "mutate",
  params: _p_schedule_setCriticalThreshold,
  handler: async (args) => (await _impl()).h_schedule_setCriticalThreshold(args),
});

const _p_schedule_setHourPrecision = z.object({
    on: z.boolean().describe("true to schedule by the hour, false for whole days"),
  });
export type P_schedule_setHourPrecision = z.infer<typeof _p_schedule_setHourPrecision>;
register({
  name: "schedule.setHourPrecision",
  title: "Turn hour precision on or off",
  summary: "Whether durations and dates carry hours as well as days",
  description:
    "Hour precision is a per-sheet setting, off by default: most construction programmes are day-grained and hour precision only adds noise. With it ON, a 4h task occupies half a working day and two of them in series share ONE day; with it off a sub-day duration is planned as a whole day. ⚠⚠ It needs the project calendar to define SHIFTS (`schedule.setCalendar`) — without them the engine has no working day to place work inside, keeps the programme day-grained and says so in a warning. This reports whether that is the case rather than letting it be discovered later.",
  kind: "mutate",
  params: _p_schedule_setHourPrecision,
  handler: async (args) => (await _impl()).h_schedule_setHourPrecision(args),
});

const _p_schedule_setDefaultSchedulingMode = z.object({
    mode: SchedulingModeSchema.describe("auto (the engine owns the dates) or manual (the user does)"),
  });
export type P_schedule_setDefaultSchedulingMode = z.infer<typeof _p_schedule_setDefaultSchedulingMode>;
register({
  name: "schedule.setDefaultSchedulingMode",
  title: "Set the default scheduling mode for new rows",
  summary: "Whether new rows are scheduled by the engine or carry dates you set yourself",
  description:
    "New rows are Auto by default; the default is a project setting. AUTO means the engine owns Start and Finish; MANUAL means the user does, logic still being recorded and drawn but not moving the row. ⚠ Applies AT CREATION only: changing this never rewrites rows that already exist, so switching back to auto leaves the manual rows manual. ⚠ The Scheduling column is hidden by default, so a project set to manual is best read with that column shown — the mode is per-row data, not a mode the whole sheet is in.",
  kind: "mutate",
  params: _p_schedule_setDefaultSchedulingMode,
  handler: async (args) => (await _impl()).h_schedule_setDefaultSchedulingMode(args),
});

const _p_schedule_setPrimaryBaseline = z.object({ baseline: z.string().nullable().describe("Baseline name or id; null clears") });
export type P_schedule_setPrimaryBaseline = z.infer<typeof _p_schedule_setPrimaryBaseline>;
register({
  name: "schedule.setPrimaryBaseline",
  title: "Set the primary baseline",
  summary: "Which baseline the variance columns compare against",
  description:
    "Which baseline the variance columns compare against. ⚠ Load-bearing beyond the columns: DCMA checks 11 and 14 report `notApplicable` until a primary baseline exists, so this is what turns two of the fourteen checks on. Pass null to clear it.",
  kind: "mutate",
  params: _p_schedule_setPrimaryBaseline,
  handler: async (args) => (await _impl()).h_schedule_setPrimaryBaseline(args),
});

register({
  name: "settings.open",
  title: "Settings",
  summary: "Open settings — one place, searchable, each row showing where its value came from",
  description:
    "Open the settings — one place, searchable, every setting showing its scope and whether it is the shipped default or has been changed. ⚠ The tree lists only what EXISTS: of the eight planned groups this build has the ones whose contents are real, with the rest named as planned-not-built rather than shown as empty tabs. ⚠ A group may hold a SURFACE rather than settings — General ▸ Profiles manages the saved profiles, which are records rather than preferences and so have no setting paths.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_settings_open(),
});
