import { z } from "zod";
import { idSchema } from "./ids";
import { FilterSchema } from "./view";
import { APPROVAL_MODES } from "./workflowRequest";

/**
 * §11 — **automation**: per-sheet rules, each *trigger → conditions → actions*, read back as a
 * sentence (`automationSentence.ts`), run in a stated order, with a history of what each run touched.
 *
 * ⛔ Owner's rulings, 2026-09-24:
 * - **Every LOCAL action** — alert in-app, set a cell (a value or a formula's result), assign an
 *   owner or a resource, lock or unlock the row, post a comment, record a baseline, take a snapshot
 *   of a report or dashboard, produce a pack. The rest of §11.4 is listed in `UNAVAILABLE_ACTIONS`
 *   WITH its reason, never silently absent.
 * - **Every §11.2 trigger but "a form is submitted"**, which is Record's.
 * - **Time-based rules that came due while the app was closed are caught up ON OPEN, after ASKING.**
 *
 * ⚠⚠ **Conditions are NOT a third condition language.** A condition group is §3.4's `FilterSchema`
 * — the grid filter's and §3.5's conditional formatting's — evaluated through `makeValueReader`, so
 * a rule reads DERIVED values (float, criticality, §5.2's variance) exactly as a formatting rule
 * does. What §11.3 adds is AND/OR *grouping*: an outer combinator over several filter groups.
 *
 * ⚠ Columns are named by ID, not by name: a rule is per sheet (§11.1), unlike a report, which reads
 * several sheets by column name (§12.1). The sentence renderer resolves names for the reader.
 *
 * ⚠ Saved on the sheet in file schema 7 (no release has written 7).
 */

/** "HH:MM", 24-hour, local time. */
const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "a time like 08:00");

export const RECURRENCES = ["day", "week", "month"] as const;
export type Recurrence = (typeof RECURRENCES)[number];

export const DATE_MOVE_MEASURES = ["start", "finish", "either"] as const;

export const AutomationTriggerSchema = z.discriminatedUnion("kind", [
  /** A row is added — by a person, a paste or an import into this sheet. */
  z.object({ kind: z.literal("rowAdded") }).strict(),
  /** A row changes. ⚠ Empty `columnIds` means ANY column — §11.2's "any column, or named columns". */
  z.object({ kind: z.literal("rowChanged"), columnIds: z.array(z.string()).default([]) }).strict(),
  /**
   * A column's value changes to and/or from a specific value. `null` is "any value". The comparison
   * is the `equals` of §3.4's filter — case-insensitive text — so a rule and a filter agree on what
   * "is Delayed" means.
   */
  z
    .object({
      kind: z.literal("valueChanged"),
      columnId: z.string().min(1),
      from: z.string().nullable().default(null),
      to: z.string().nullable().default(null),
    })
    .strict(),
  /**
   * A date column is reached — or N days before (negative) or after (positive) it — at `time`.
   * ⚠ Reads the value through the same reader as conditions, so Start and Finish are the ENGINE's
   * dates, not whatever was last typed.
   */
  z
    .object({
      kind: z.literal("dateReached"),
      columnId: z.string().min(1),
      offsetDays: z.number().int().min(-365).max(365).default(0),
      time: TimeSchema.default("08:00"),
    })
    .strict(),
  /**
   * On a recurring schedule. ⚠ `workingDaysOnly` reads the SCHEDULE's project calendar: a daily
   * rule skips a non-working day; a weekly or monthly one moves to the next working day.
   */
  z
    .object({
      kind: z.literal("recurring"),
      every: z.enum(RECURRENCES).default("day"),
      /** For `week`: 0 Sunday … 6 Saturday. */
      weekday: z.number().int().min(0).max(6).default(1),
      /** For `month`: 1–31; a month shorter than this runs on its last day. */
      dayOfMonth: z.number().int().min(1).max(31).default(1),
      time: TimeSchema.default("08:00"),
      workingDaysOnly: z.boolean().default(false),
    })
    .strict(),
  /**
   * §5.4's quality check completes (`schedule.checkQuality`). `check` is a check's ref ("7", "M3")
   * or null for any. With `onlyWhenFailing`, the rule acts on the rows the failing check names.
   */
  z
    .object({
      kind: z.literal("qualityCheck"),
      check: z.string().nullable().default(null),
      onlyWhenFailing: z.boolean().default(true),
    })
    .strict(),
  /** A row's dates moved by more than N calendar days — the engine's result before and after the edit. */
  z
    .object({
      kind: z.literal("datesMoved"),
      days: z.number().int().min(0).max(3650).default(5),
      measure: z.enum(DATE_MOVE_MEASURES).default("either"),
    })
    .strict(),
  /** An in-app update request was submitted for a row. */
  z
    .object({
      kind: z.literal("requestSubmitted"),
      ruleId: z.string().nullable().default(null),
    })
    .strict(),
  /** An approval request reached an outcome (approved or rejected). */
  z
    .object({
      kind: z.literal("approvalDecided"),
      outcome: z.enum(["any", "approved", "rejected"]).default("any"),
    })
    .strict(),
]);
export type AutomationTrigger = z.infer<typeof AutomationTriggerSchema>;
export type TriggerKind = AutomationTrigger["kind"];
export const TRIGGER_KINDS = [
  "rowAdded",
  "rowChanged",
  "valueChanged",
  "dateReached",
  "recurring",
  "qualityCheck",
  "datesMoved",
  "requestSubmitted",
  "approvalDecided",
] as const satisfies readonly TriggerKind[];

/** Triggers that come due with the clock rather than after an edit — caught up on open, run on a timer. */
export const TIME_TRIGGERS: ReadonlySet<TriggerKind> = new Set<TriggerKind>(["dateReached", "recurring"]);
/** Triggers with no triggering ROW: the rows a run acts on come from its conditions (or a failing check). */
export const SHEET_TRIGGERS: ReadonlySet<TriggerKind> = new Set<TriggerKind>(["recurring", "qualityCheck"]);

/**
 * §11.3 — conditions: an outer AND/OR over groups, each group §3.4's filter with its own AND/OR.
 * ⚠ No groups is "every triggering row".
 */
export const AutomationConditionsSchema = z
  .object({
    combinator: z.enum(["and", "or"]).default("and"),
    groups: z.array(FilterSchema).default([]),
  })
  .strict();
export type AutomationConditions = z.infer<typeof AutomationConditionsSchema>;

/** Who an alert addresses. §7.7: "Alerts … address the owner". `me` is whoever is at this machine. */
export const AlertRecipientsSchema = z
  .object({
    owner: z.boolean().default(true),
    me: z.boolean().default(true),
    people: z.array(z.string().min(1)).default([]),
  })
  .strict();

export const AUTOMATION_LINK_TYPES = ["FS", "SS", "FF", "SF"] as const;
export type AutomationLinkType = (typeof AUTOMATION_LINK_TYPES)[number];

export const AutomationActionSchema = z.discriminatedUnion("kind", [
  /** In-app alert. `message` interpolates `{Column name}`, `{row}`, `{rule}` and `{today}`. */
  z.object({ kind: z.literal("alert"), to: AlertRecipientsSchema.default({}), message: z.string().min(1) }).strict(),
  /**
   * Set a cell. `value` is TEXT, coerced through the column's type exactly as a person's typing is;
   * a value starting "=" is a formula, evaluated by the formula engine for the row and its RESULT
   * written (§11.4: "including to a formula result").
   */
  z.object({ kind: z.literal("setCell"), columnId: z.string().min(1), value: z.string() }).strict(),
  /** §7.7's Owner — written to the Owner column. */
  z.object({ kind: z.literal("assignOwner"), owner: z.string().min(1) }).strict(),
  /** §7.3 — put a resource from the pool on the row. */
  z.object({ kind: z.literal("assignResource"), resourceId: z.string().min(1), units: z.number().nonnegative().default(100) }).strict(),
  /** §2.2's row lock. */
  z.object({ kind: z.literal("lockRow"), locked: z.boolean().default(true) }).strict(),
  /** §13.1 — on the row, or the sheet-level conversation when the run has no rows. `@name` mentions. */
  z.object({ kind: z.literal("comment"), body: z.string().min(1) }).strict(),
  /** §5.1 — "baseline monthly on the 1st". `name` interpolates like a message. */
  z.object({ kind: z.literal("baseline"), name: z.string().min(1) }).strict(),
  /** §12.3 — freeze a report or dashboard. */
  z.object({ kind: z.literal("snapshot"), source: z.enum(["report", "dashboard"]), sourceId: z.string().min(1) }).strict(),
  /** §12.10 — produce a pack (which freezes it). */
  z.object({ kind: z.literal("producePack"), packId: z.string().min(1) }).strict(),
  /** §11.4 — move matching row(s) to a sibling sheet in this project, matching columns by name. */
  z.object({ kind: z.literal("moveRow"), targetSheetId: z.string().min(1) }).strict(),
  /** §11.4 — copy matching row(s) to a sibling sheet in this project, matching columns by name. */
  z.object({ kind: z.literal("copyRow"), targetSheetId: z.string().min(1) }).strict(),
  /** §11.4 — create a row on a sibling sheet linked via a cross-sheet predecessor to the source row. */
  z
    .object({
      kind: z.literal("createLinkedRow"),
      targetSheetId: z.string().min(1),
      linkType: z.enum(AUTOMATION_LINK_TYPES).default("FS"),
      lagDays: z.number().int().default(0),
    })
    .strict(),
  /** §11.4 — request a structured update for selected editable columns. */
  z
    .object({
      kind: z.literal("requestUpdate"),
      to: AlertRecipientsSchema.default({}),
      columnIds: z.array(z.string().min(1)).default([]),
      message: z.string().min(1),
    })
    .strict(),
  /** §11.4 — request sequential or parallel approval, optionally writing the outcome and locking the row. */
  z
    .object({
      kind: z.literal("requestApproval"),
      approvers: z.array(z.string().min(1)).min(1),
      mode: z.enum(APPROVAL_MODES).default("parallel"),
      outcomeColumnId: z.string().min(1).optional(),
      approvedValue: z.string().default("Approved"),
      rejectedValue: z.string().default("Rejected"),
      lockOnApprove: z.boolean().default(true),
      message: z.string().min(1),
    })
    .strict(),
]);
export type AutomationAction = z.infer<typeof AutomationActionSchema>;
export type ActionKind = AutomationAction["kind"];
export const ACTION_KINDS = [
  "alert",
  "setCell",
  "assignOwner",
  "assignResource",
  "lockRow",
  "comment",
  "baseline",
  "snapshot",
  "producePack",
  "moveRow",
  "copyRow",
  "createLinkedRow",
  "requestUpdate",
  "requestApproval",
] as const satisfies readonly ActionKind[];

/** Actions that act on each ROW a run covers; the rest act once per run. */
export const ROW_ACTIONS: ReadonlySet<ActionKind> = new Set<ActionKind>([
  "setCell",
  "assignOwner",
  "assignResource",
  "lockRow",
  "moveRow",
  "copyRow",
  "createLinkedRow",
  "requestUpdate",
  "requestApproval",
]);

/**
 * ⛔ §11.4's actions this build does NOT offer, each with its reason (owner's ruling: shown as
 * unavailable, never silently absent). The editor lists them greyed; `automation.describe` returns them.
 */
export const UNAVAILABLE_ACTIONS: readonly { kind: string; label: string; reason: string }[] = [
  { kind: "email", label: "Send an email", reason: "Email needs the server, which sends on the workspace's behalf. In-app alerts and requests work now." },
];

/** ⛔ The one §11.2 trigger this build does not offer, and why. */
export const UNAVAILABLE_TRIGGERS: readonly { kind: string; label: string; reason: string }[] = [
  { kind: "formSubmitted", label: "A form is submitted", reason: "Forms are Amalgative Record's; a submission reaches this sheet as an edit." },
];

export const AutomationRuleSchema = z
  .object({
    id: idSchema("automation"),
    name: z.string().min(1),
    enabled: z.boolean().default(true),
    trigger: AutomationTriggerSchema,
    conditions: AutomationConditionsSchema.default({}),
    actions: z.array(AutomationActionSchema).default([]),
    /**
     * Epoch ms from which this rule's time-based occurrences count — set when it is created, enabled
     * or its trigger changes. ⚠ So a rule switched off for a month does not come back owing a month
     * of runs: what was due while it was OFF was never due.
     */
    activeSince: z.number().int().nonnegative().default(0),
  })
  .strict();
export type AutomationRule = z.infer<typeof AutomationRuleSchema>;

/**
 * One run — or one decision not to run — in a rule's history (§11.1: "a run history with what they
 * touched").
 *
 * ⚠⚠ **The history is NOT undone with the run.** Undoing a run reverses its edits; the record that
 * it ran, and that it was undone, is the audit, and a history that forgot on undo would also forget
 * a time-based rule's clock and run it again at once. `sheetStore`'s undo carries this list forward.
 */
export const RUN_OUTCOMES = ["ran", "paused", "declined", "skipped", "stopped", "failed"] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];

export const AutomationRunSchema = z
  .object({
    id: idSchema("automationRun"),
    ruleId: z.string(),
    ruleName: z.string(),
    /** Epoch ms. */
    at: z.number().int().nonnegative(),
    outcome: z.enum(RUN_OUTCOMES),
    /** Why it ran, in words — "Status changed to Delayed on Pour slab", "Every day at 08:00". */
    cause: z.string(),
    /** 1 for a run a person's edit or the clock caused; 2 and 3 for a chain (§11.5). */
    depth: z.number().int().min(1).default(1),
    /** Time-based rules: every occurrence up to this instant is handled (ran or skipped). */
    through: z.number().int().nonnegative().nullable().default(null),
    rows: z.array(z.string()).default([]),
    /** What it touched — row, column, before → after. `column` is a name at the time of the run. */
    changes: z
      .array(z.object({ rowId: z.string(), row: z.string(), column: z.string(), before: z.string(), after: z.string() }).strict())
      .default([]),
    /** What it did that is not a cell — "Alerted Ann", "Recorded the baseline “May”". */
    effects: z.array(z.string()).default([]),
    /** What it could not do, and why — a locked row, a value the column refused. */
    problems: z.array(z.string()).default([]),
  })
  .strict();
export type AutomationRun = z.infer<typeof AutomationRunSchema>;

/** How many runs a sheet keeps. ⚠ Bounded, and trimming NEVER drops a rule's latest clocked run — see `trimRuns`. */
export const RUN_LIMIT = 500;

/**
 * Keep the newest `limit` runs — **and every rule's latest clocked one**, whatever its age.
 *
 * ⚠⚠ The clock (`through`) is how a time-based rule knows what it has already done. Dropping it with
 * an old run would make the next open ask to run a year of occurrences again.
 */
export function trimRuns(runs: readonly AutomationRun[], limit = RUN_LIMIT): AutomationRun[] {
  if (runs.length <= limit) return [...runs];
  const keep = new Set<string>();
  const latest = new Map<string, AutomationRun>();
  for (const r of runs) if (r.through !== null && (latest.get(r.ruleId)?.through ?? -1) <= r.through) latest.set(r.ruleId, r);
  for (const r of latest.values()) keep.add(r.id);
  const newest = runs.slice(-limit);
  for (const r of newest) keep.add(r.id);
  return runs.filter((r) => keep.has(r.id));
}

/** Where a time-based rule's occurrences count from: its activation, or its last handled occurrence. */
export function clockOf(rule: Pick<AutomationRule, "id" | "activeSince">, runs: readonly AutomationRun[]): number {
  let since = rule.activeSince;
  for (const r of runs) if (r.ruleId === rule.id && r.through !== null && r.through > since) since = r.through;
  return since;
}

/** The `{…}` placeholders in a message, in order. */
export function placeholdersIn(text: string): string[] {
  return [...text.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]!.trim());
}

/** The placeholders every message understands, beside column names. */
export const BUILTIN_PLACEHOLDERS = ["row", "rule", "today"] as const;

/** Fill `{Column name}`, `{row}`, `{rule}` and `{today}`. An unknown name is left as typed. */
export function interpolate(text: string, value: (name: string) => string | undefined): string {
  return text.replace(/\{([^{}]+)\}/g, (whole, name: string) => value(name.trim()) ?? whole);
}

/** Only the enabled rules, in their stated order. ⚠ The ARRAY is the order, as `formatRules` is. */
export function enabledRules(rules: readonly AutomationRule[]): AutomationRule[] {
  return rules.filter((r) => r.enabled);
}
