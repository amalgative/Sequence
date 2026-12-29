import { NO_ARGS, register } from "./context";
import { isPanelEnabled, PANELS } from "../../panels/panels";
import { openPanel } from "../../model/viewSurfaces";
import { z } from "zod";
import { DATE_FORMATS } from "../../model/displayFormat";
import { FilterSchema } from "../../model/view";
import { DIGEST_CADENCES } from "../../model/notification";

let _implPromise: Promise<typeof import("../impl/tailHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/tailHandlers"));

const _p_quantity_import = z.object({ text: z.string().min(1) });
export type P_quantity_import = z.infer<typeof _p_quantity_import>;
register({
  name: "quantity.import",
  title: "Import quantities from Build",
  summary: "Read the quantities Build has published. It never overwrites one you have accepted",
  description:
    "Read the quantity-link document Build's QEXPORT writes. ⚠⚠ It NEVER rewrites an " +
    "accepted quantity: a row whose quantity has moved is FLAGGED out of date and shows old " +
    "versus new, because a schedule that changed because somebody moved a wall, without telling " +
    "anyone, is worse than a stale one. ⚠ A link no row is bound to is reported, never turned " +
    "into a row — what work a quantity represents is Sequence's to author. ⚠ A bound row whose " +
    "link vanished KEEPS its quantity. ⚠ Build owns the quantity; Sequence owns duration and cost.",
  kind: "mutate",
  params: _p_quantity_import,
  handler: async (args) => (await _impl()).h_quantity_import(args),
});

const _p_schedule_exportStatus = z.object({
    /**
     * ⚠ Sequence authors no project number — nothing in `spec.md` gives it one — so it is passed
     * or left empty rather than invented. It is metadata for a reader, never a key.
     */
    projectNumber: z.string().optional(),
    /** Optional 4D companion export preset (`full` | `draft-bim` | `redline-4d`). */
    preset: z.enum(["full", "draft-bim", "redline-4d"]).default("full"),
  });
export type P_schedule_exportStatus = z.infer<typeof _p_schedule_exportStatus>;
register({
  name: "schedule.exportStatus",
  title: "Export schedule status for Build",
  summary: "Write the schedule-status document that Build reads to colour a view",
  description:
    "Write the schedule-status document — what Build colours a view by. " +
    "⚠⚠ It carries DATES, not just a status: a status is computed AT a date and the 4D scrub is " +
    "a date SLIDER, so a document of statuses could colour only the data date and nothing else. " +
    "⚠ Keyed by phase NAME and by link id, because a phase covers elements no row is bound to " +
    "while a link covers a row in no phase. ⚠ A phase here is a name that ARRIVED from Build — " +
    "Sequence authors no phase list, which is how \"the same phase\" holds by construction. " +
    "⚠ Only ACCEPTED quantities colour; `incoming` is what Build now says and nobody has taken on.",
  kind: "read",
  params: _p_schedule_exportStatus,
  handler: async (args) => (await _impl()).h_schedule_exportStatus(args),
});

const _p_quantity_bind = z.object({
    rowId: z.string().min(1),
    columnId: z.string().min(1),
    linkId: z.string().min(1),
    text: z.string().min(1),
  });
export type P_quantity_bind = z.infer<typeof _p_quantity_bind>;
register({
  name: "quantity.bind",
  title: "Bind a row to a Build quantity",
  summary: "Point a row's quantity column at one of Build's links",
  description:
    "Point a row's quantity column at one of Build's links. ⚠ **This is the act that " +
    "makes a quantity a row's** — an import alone changes nothing, because it only touches " +
    "bindings that already exist. ⚠ One binding per (row, column): re-binding replaces, since a " +
    "cell with two quantities has no rule for which it shows.",
  kind: "mutate",
  params: _p_quantity_bind,
  handler: async (args) => (await _impl()).h_quantity_bind(args),
});

const _p_quantity_accept = z.object({ rowId: z.string().optional(), columnId: z.string().optional() });
export type P_quantity_accept = z.infer<typeof _p_quantity_accept>;
register({
  name: "quantity.accept",
  title: "Accept Build's new quantity",
  summary: "Take what Build now says a row's quantity is",
  description:
    "Take what Build now says for one row. ⚠⚠ **The only thing in the mechanism that " +
    "changes what a row is worth**, and it is a deliberate act — everything else can flag, " +
    "report and explain, and nothing else can rewrite.",
  kind: "mutate",
  params: _p_quantity_accept,
  handler: async (args) => (await _impl()).h_quantity_accept(args),
});

const _p_notifications_list = z.object({ unreadOnly: z.boolean().optional() }).strict();
export type P_notifications_list = z.infer<typeof _p_notifications_list>;
register({
  name: "notifications.list",
  title: "List notifications",
  summary: "What you have been told and why, newest first",
  description:
    "The notification centre — what you have been told and why, newest first. ⚠ Each carries its CAUSE: the notification says why, not just that something changed. ⚠ A notification marked `heldFor` was DEFERRED into the digest by quiet hours or your hourly cap — it was never discarded, and it is shown here regardless. ⚠ You are never notified about your own actions, so working alone this is empty, which is correct rather than broken.",
  kind: "read",
  params: _p_notifications_list,
  handler: async (args) => (await _impl()).h_notifications_list(args),
});

const _p_notifications_exportCsv = z
    .object({
      unreadOnly: z.boolean().optional(),
      kind: z.enum(["all", "mention", "alert"]).optional(),
      query: z.string().optional(),
    })
    .strict();
export type P_notifications_exportCsv = z.infer<typeof _p_notifications_exportCsv>;
register({
  name: "notifications.exportCsv",
  title: "Export notifications CSV",
  summary: "Serialize notifications (newest first, optionally filtered) to CSV text",
  description:
    "Export notifications from the in-app notification centre to CSV (timestamp, kind, read status, actor, target row/scenario, cause, and digest hold reason).",
  kind: "read",
  params: _p_notifications_exportCsv,
  handler: async (args) => (await _impl()).h_notifications_exportCsv(args),
});

const _p_notifications_read = z.object({ id: z.string().optional(), all: z.boolean().optional(), read: z.boolean().optional() }).strict();
export type P_notifications_read = z.infer<typeof _p_notifications_read>;
register({
  name: "notifications.read",
  title: "Mark a notification read",
  summary: "Mark a notification read, or all of them, or put one back to unread",
  description:
    "Mark one notification read, or all of them with `all`. Pass `read: false` to put one back to unread.",
  kind: "mutate",
  params: _p_notifications_read,
  handler: async (args) => (await _impl()).h_notifications_read(args),
});

const _p_notifications_follow = z
    .object({
      /**
       * ⚠⚠ **`filter` WAS MISSING HERE UNTIL 2026-08-29, AND EVERYTHING BEHIND IT
       * WAS ALREADY BUILT.** `SubscriptionTargetSchema` has carried four kinds
       * since it was written; `subscriptionCovers` handles `filter`; three tests
       * exercise that branch; and `App.tsx`'s injected `matchRow` implements it
       * against §3.4's `matchesFilter`. **The only thing missing was this list**,
       * so §13.5's own worked example — *"notify me about anything critical in
       * this project" is a filter subscription* — could not be expressed.
       *
       * ⚠⚠ **AND THE DESCRIPTION ABOVE ALREADY PROMISED IT** — *"a saved view, or
       * a filter"* — so the sentence and the schema contradicted each other
       * inside ONE registration. **A door that advertises what it refuses is
       * worse than one that stays quiet**, and it is the same defect
       * `column.convertType` had against `column.insert`.
       *
       * ⚠ It is the shape the comment below this one warns about, committed one
       * field above the warning: **the same rule at N doors**. `enumDoors` now
       * compares this list against the model's union so it cannot drift again.
       */
      target: z
        .enum(["sheet", "row", "view", "filter"])
        .describe("What to follow. `row` uses the selected row unless rowId is given; `filter` takes a filter."),
      rowId: z.string().optional(),
      viewId: z.string().optional(),
      /**
       * ⚠ §3.4's `FilterSchema`, never a second condition model — the same reuse
       * `model/notification.ts` insists on. An INLINE filter rather than a named
       * one because that is what the model stores: `view` already covers
       * following something saved, and §13.5's example is an expression.
       */
      filter: FilterSchema.optional(),
      // ⚠⚠ **`DIGEST_CADENCES`, not the literals.** This list is defined once in
      // `model/notification.ts` and was spelled out at three doors — the model,
      // this action and the settings schema. They AGREED, which is the only
      // reason nobody noticed: *the same rule at N doors* only bites when one
      // is extended, and then the new value is accepted by the model and
      // refused by every route that could set it.
      cadence: z.enum(DIGEST_CADENCES).optional(),
    })
    .strict();
export type P_notifications_follow = z.infer<typeof _p_notifications_follow>;
register({
  name: "notifications.follow",
  title: "Follow something",
  summary: "Follow this schedule, a row, a saved view or a filter",
  description:
    "Notification subscriptions — follow this schedule, one row, a saved view, or a filter. ⚠ You are ALREADY notified about every @mention and about any thread you have spoken in, whether or not you follow anything: this adds to that, it does not replace it. ⚠ A per-target `cadence` overrides your digest setting for this one thing; omit it to inherit.",
  kind: "mutate",
  params: _p_notifications_follow,
  handler: async (args) => (await _impl()).h_notifications_follow(args),
});

const _p_notifications_unfollow = z.object({ id: z.string() }).strict();
export type P_notifications_unfollow = z.infer<typeof _p_notifications_unfollow>;
register({
  name: "notifications.unfollow",
  title: "Stop following something",
  summary: "Remove one subscription",
  description:
    "Remove one subscription. ⚠ It does NOT stop @mentions reaching you, and it does not leave a thread you have spoken in — both are unconditional.",
  kind: "mutate",
  params: _p_notifications_unfollow,
  handler: async (args) => (await _impl()).h_notifications_unfollow(args),
});

register({
  name: "notifications.following",
  title: "List what you follow",
  summary: "What you follow, and how often each one tells you",
  description:
    "Your notification subscriptions, with the cadence each resolves to. ⚠ `cadence: null` means it inherits your digest setting rather than being off — the two are different, and collapsing them would make changing your default silently skip every subscription made before it.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_notifications_following(),
});

register({
  name: "notifications.open",
  title: "Notifications",
  summary: "Open the notification centre in the rail",
  description: "Open the notification centre in the rail.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_notifications_open(),
});

for (const panel of PANELS) {
  if (!isPanelEnabled(panel)) continue;
  register({
    name: `panel.${panel.id}`,
    title: panel.label,
    summary: `Open the ${panel.label} panel`,
    description: `Open the ${panel.label} panel — the same as clicking its icon on the activity rail.`,
    kind: "read",
    params: NO_ARGS,
    handler: () => {
      openPanel(panel.id);
      return { opened: panel.id, spec: panel.spec };
    },
  });
}

const _p_keys_list = z.object({ command: z.string().optional() }).strict();
export type P_keys_list = z.infer<typeof _p_keys_list>;
register({
  name: "keys.list",
  title: "List key bindings",
  summary: "Every key binding the app will act on, plus anything in your keybindings file that could not be read",
  description:
    "Every binding the app will act on, shipped and user, plus anything in your `keybindings.json` that could not be read. ⚠ `source` says which layer a binding came from — later layers win, so a `user` entry beats the `default` for the same chord. ⚠ `problems` is reported rather than dropped: a chord or `when` clause that does not parse is SKIPPED, never defaulted to always-on, because a binding whose guard is unreadable must not fire everywhere.",
  kind: "read",
  params: _p_keys_list,
  handler: async (args) => (await _impl()).h_keys_list(args),
});

const _p_keys_bind = z
    .object({
      key: z.string().min(1).describe("A written chord: `Ctrl/Cmd+Shift+]`, `Alt+Shift+→`, `F9`"),
      command: z.string().min(1).describe("An action name, or `-name` to unbind a default"),
      when: z.string().optional().describe("A `when.ts` clause. Omit for always"),
      replaces: z.string().optional().describe("The chord this binding moves FROM — turns that one off"),
    })
    .strict();
export type P_keys_bind = z.infer<typeof _p_keys_bind>;
register({
  name: "keys.bind",
  title: "Rebind a key",
  summary: "Add or replace a binding in your own layer",
  description:
    "Add or replace a binding in your own layer. Pass `replaces` to MOVE an existing binding — the shipped chord is turned off and its `when` and arguments travel with it, which is what the Keyboard shortcuts screen's Record does. ⚠⚠ **Takes effect IMMEDIATELY** — this said RESTART, because the registry could only append; it now rebuilds its contents in place, so every holder of the singleton keeps a live reference. ⚠ REFUSES a reserved chord — a bare printable key (it types into the cell), Delete and Backspace, the keys the grid and timeline handle themselves, and on the web Ctrl/Cmd+W/Q/T/N. ⚠ `shadows` names what else the chord already does: taking it is allowed, doing so unknowingly is how a person loses Undo. ⚠ Prefix the command with `-` to UNBIND a shipped default (`-row.indent`); `keys.unbind` does the same by name.",
  kind: "mutate",
  params: _p_keys_bind,
  handler: async (args) => (await _impl()).h_keys_bind(args),
});

const _p_keys_reset = z.object({ key: z.string().optional(), command: z.string().optional() }).strict();
export type P_keys_reset = z.infer<typeof _p_keys_reset>;
register({
  name: "keys.reset",
  title: "Reset key bindings",
  summary: "Put one key binding back as shipped, or all of them",
  description:
    "Name a `key` and a `command` to put that ONE binding back as shipped (or remove it, if it is one of your own); name neither to drop your whole layer. ⚠ Takes effect immediately — see `keys.bind`. ⚠ A binding may be named by the chord it has NOW or the chord it shipped with.",
  kind: "mutate",
  params: _p_keys_reset,
  handler: async (args) => (await _impl()).h_keys_reset(args),
});

const _p_settings_scope = z.object({ path: z.string() }).strict();
export type P_settings_scope = z.infer<typeof _p_settings_scope>;
register({
  name: "settings.scope",
  title: "Show a setting's scopes",
  summary: "Every scope with an opinion about one setting, which one wins, and why",
  description:
    "Every scope that has an opinion about one setting, which one applies, and why. ⚠⚠ `ignored: true` means a BROADER scope has locked it and a narrower value is being suppressed, which must be visible: 'a person changing a value that will be ignored is being lied to'. ⚠ `user` is deliberately not on this ladder — it is split by context (screen versus deliverable) rather than by specificity.",
  kind: "read",
  params: _p_settings_scope,
  handler: async (args) => (await _impl()).h_settings_scope(args),
});

const _p_settings_setWorkspace = z
    .object({
      path: z.string(),
      value: z.unknown(),
      locked: z.boolean().optional().describe("Make it a policy — narrower scopes may not override"),
      clear: z.boolean().optional().describe("Remove the workspace's opinion entirely"),
    })
    .strict();
export type P_settings_setWorkspace = z.infer<typeof _p_settings_setWorkspace>;
register({
  name: "settings.setWorkspace",
  title: "Set a workspace standard",
  summary: "Author a value as a workspace standard rather than your own preference",
  description:
    "Author a value at WORKSPACE scope, the standard a firm sets once (filed beside output templates and rate tables). ⚠⚠ `locked: true` makes it a POLICY rather than a DEFAULT: narrower scopes may not override it, and that difference is visible wherever the setting is shown. ⚠ Only the workspace rung has storage today — project, sheet and view are on the ladder and have nowhere to live yet.",
  kind: "mutate",
  params: _p_settings_setWorkspace,
  handler: async (args) => (await _impl()).h_settings_setWorkspace(args),
});

const _p_column_setHeaderStyle = z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      angle: z.number().min(0).max(90).nullable().optional(),
      align: z.enum(["start", "middle", "end"]).nullable().optional(),
      clear: z.boolean().optional().describe("Drop both, so the template's defaults apply"),
    })
    .strict();
export type P_column_setHeaderStyle = z.infer<typeof _p_column_setHeaderStyle>;
register({
  name: "column.setHeaderStyle",
  title: "Angle a column's header",
  summary: "The angle a column's header is drawn at, and where it sits across the column",
  description:
    "The angle a column's header is drawn at (0-90 degrees from horizontal) and where it sits across its column (start, middle, end). Both override the output template's defaults. ⚠ Pass `null` to clear either and fall back to the template; pass `clear: true` for both. ⚠ The default alignment DEPENDS on the angle — a level header starts at the leading edge, a rotated one is centred — so there is no number that means \"automatic\", which is why clearing is a separate request from setting. ⚠ The grid's header menu offers 0, 45 and 90 as one-click presets — they are the ones that matter — and \"Header angle…\" opens a dialog for any other value in the range.",
  kind: "mutate",
  params: _p_column_setHeaderStyle,
  handler: async (args) => (await _impl()).h_column_setHeaderStyle(args),
});

const _p_column_setDateFormat = z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      format: z.enum(DATE_FORMATS).nullable().optional(),
      clear: z.boolean().optional().describe("Clear the column override so the global date format applies"),
    })
    .strict();
export type P_column_setDateFormat = z.infer<typeof _p_column_setDateFormat>;
register({
  name: "column.setDateFormat",
  title: "Set a column's date format",
  summary: "Override how dates display in one date column, or use the global date format",
  description:
    "Sets or clears a per-column display date format (`iso`, `mdy`, `dmy`, `medium`) on a `date` column. Pass `format: null` or `clear: true` to fall back to the global setting.",
  kind: "mutate",
  params: _p_column_setDateFormat,
  handler: async (args) => (await _impl()).h_column_setDateFormat(args),
});

const _p_column_setValues = z.object({
    columnId: z.string().min(1),
    values: z.array(z.string()).describe("In display order. Blank entries and case-insensitive duplicates are dropped."),
    colors: z
      .record(z.string())
      .optional()
      .describe("Optional pill colour hex map keyed by option value."),
    multiSelect: z
      .boolean()
      .optional()
      .describe("When set, toggle multi-value comma-separated selection for this dropdown column."),
  });
export type P_column_setValues = z.infer<typeof _p_column_setValues>;
register({
  name: "column.setValues",
  title: "Set a dropdown's list of values",
  summary: "What a dropdown column offers, in the order it offers them",
  description:
    "What a dropdown column OFFERS, in the order it offers them. Drives the cell picker, the board's lanes and the grid's group order, and is what `restrictToListValues` refuses against. ⚠ An empty list CLEARS the authored one, after which a SYSTEM dropdown falls back to its own vocabulary (constraints, scheduling, duration types, accruals) and a user column offers nothing. ⚠ Offering values and REFUSING everything else are separate: this offers, `column.setValidation`'s `restrictToListValues` refuses.",
  kind: "mutate",
  params: _p_column_setValues,
  handler: async (args) => (await _impl()).h_column_setValues(args),
});

const _p_column_choices = z
    .object({
      column: z.string().optional().describe("A column name or id. Defaults to the selected column"),
      query: z.string().optional().describe("Keep only choices containing this text, any case"),
    })
    .strict();
export type P_column_choices = z.infer<typeof _p_column_choices>;
register({
  name: "column.choices",
  title: "List what a column offers",
  summary: "The values a column's cell picker offers — a dropdown's list, a symbol set, the known people",
  description:
    "What a column's cell picker offers, in the order it offers them: a dropdown's values (authored, else a system column's own vocabulary), a symbol column's icon set (each with its mark), a contact column's known people (you, the people roles are granted to, the people in the resource pool, and every name already in this sheet's contact columns — each with where it came from), or the resource pool's names for the assignment column. `free` says whether a value OFF the list is accepted: always for a contact (a new person is typed in by name), never for a symbol, and for a dropdown unless restrict-to-list is set. `many` says the cell holds several, comma-separated — every contact column but the Owner. ⚠ A column type with no picker is an error, not an empty list; an empty list means the picker exists and has nothing to offer yet. Pass `query` to filter as typing in the editor does.",
  kind: "read",
  params: _p_column_choices,
  handler: async (args) => (await _impl()).h_column_choices(args),
});

const _p_column_setFormula = z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      formula: z.string().optional().describe("A formula with its leading `=`, e.g. `=[Cost]@row * 2`"),
      clear: z.boolean().optional().describe("Remove the column's formula"),
    })
    .strict();
export type P_column_setFormula = z.infer<typeof _p_column_setFormula>;
register({
  name: "column.setFormula",
  title: "Set a column's formula",
  summary: "One formula for every row in the column, including rows added later",
  description:
    "A formula set on the column applies to every row and to new rows automatically; per-cell overrides are permitted and flagged. Pass `formula` with a leading `=`, or `clear: true` to remove it. \u26a0\u26a0 It writes NOTHING into any cell: the formula is applied when the sheet is EVALUATED, so a row added tomorrow is computed by the same pass. Stamping it into every cell on assignment is the obvious implementation and the wrong one \u2014 it makes every later row a bug, and clearing the column formula becomes a migration. \u26a0\u26a0 It also never overwrites anything. A cell holding its own formula keeps it, which is what makes an override an override; and a cell holding a TYPED VALUE keeps that too, because somebody typed it \u2014 a column gaining a formula must not silently erase numbers on every row at once. Only an empty cell takes the column's formula. \u26a0 The formula is validated here rather than at evaluation, so an unparseable one is refused with the parser's own message instead of appearing as an error on every row of the column.",
  kind: "mutate",
  params: _p_column_setFormula,
  handler: async (args) => (await _impl()).h_column_setFormula(args),
});

const _p_column_setValidation = z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      required: z.boolean().optional(),
      unique: z.boolean().optional(),
      /**
       * ⚠ NULLABLE, on `column.setHeaderStyle`'s reasoning. Omitting a field
       * leaves that rule alone — which is what makes a one-rule change safe —
       * so before this there was no way to remove a SINGLE rule at all:
       * `clear: true` drops all six. Pass null to drop just this one.
       */
      min: z.number().nullable().optional(),
      max: z.number().nullable().optional(),
      pattern: z
        .string()
        .nullable()
        .optional()
        .describe("A JavaScript regular expression, as source text. Null removes it"),
      restrictToListValues: z.boolean().optional(),
      clear: z.boolean().optional().describe("Remove every rule from the column"),
    })
    .strict();
export type P_column_setValidation = z.infer<typeof _p_column_setValidation>;
register({
  name: "column.setValidation",
  title: "Set a column's validation rules",
  summary: "What a column will accept — required, unique, a range, a pattern, or a fixed list",
  description:
    "What a column will accept: required, unique, a numeric min/max, a regular-expression pattern, and restrict-to-list for a dropdown. Omit a field to leave it as it is; pass NULL for `min`, `max` or `pattern` to remove just that one; pass `clear: true` to remove every rule. \u26a0 A minimum above the maximum is refused \u2014 such a column rejects every value that will ever be typed into it and `validate()` gives no reason beyond \"out of range\". ⚠⚠ Nothing could author these until 2026-08-14: `coerce.ts`'s `validate()` implemented all six and the grid called it on every cell commit, but no writer existed, so `col.validation` was always undefined and the check returned null on its first line for every cell. ⚠ The three BOOLEAN rules are ticks on the grid's header menu; min, max and pattern need a typed value and are in its \"Validation rules…\" dialog. Until 2026-08-19 there was no dialog primitive at all and those three were reachable HERE and nowhere else — authorable by an agent and not by the person whose column it is.",
  kind: "mutate",
  params: _p_column_setValidation,
  handler: async (args) => (await _impl()).h_column_setValidation(args),
});
