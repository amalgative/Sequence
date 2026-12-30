/**
 * Stable identity — `spec.md` §1.4, `plan.md` invariant 7.
 *
 * Every row, column, sheet and view carries an id that survives reorder, indent,
 * sort, move between sheets, import and export. Predecessor cells *display* row
 * numbers because that is what people can read, but they *store* these — which
 * is why reordering a sheet never rewires its logic.
 *
 * Ids are opaque. Nothing may parse one, sort by one, or infer position from one.
 *
 * ⚠ **One place compares two ids, deliberately** — `rowOrder.ts`'s `compareOrder`
 * breaks a tie between two rows holding the *same* order key. That is not position
 * inference: the key states the position and the id only settles a draw, which
 * concurrent inserts at one point make reachable. Every replica holds the same ids,
 * so every replica breaks the tie the same way. Nothing else may do this.
 */

import { z } from "zod";

/** Branded so a ColumnId can never be passed where a RowId is wanted. */
export type Id<Kind extends string> = string & { readonly __kind: Kind };

export type WorkspaceId = Id<"workspace">;
export type ProjectId = Id<"project">;
export type SheetId = Id<"sheet">;
export type RowId = Id<"row">;
export type ColumnId = Id<"column">;
export type ViewId = Id<"view">;
export type RuleId = Id<"rule">;
export type RuleSetId = Id<"ruleset">;
export type PermissionId = Id<"permission">;
export type DynamicViewId = Id<"dynamicView">;
export type SovApplicationId = Id<"sovApplication">;
export type RetentionStepId = Id<"retentionStep">;
export type WorkflowRequestId = Id<"workflowRequest">;
export type ColumnSetId = Id<"columnSet">;
export type AttachmentId = Id<"attachment">;
export type SummaryFieldId = Id<"summaryField">;
export type SummaryScenarioId = Id<"summaryScenario">;

const PREFIX = {
  workspace: "wsp",
  project: "prj",
  sheet: "sht",
  row: "row",
  column: "col",
  view: "viw",
  /** §3.5 conditional-formatting rules. */
  rule: "rul",
  /** §3.8 / §18.4 named rule sets — a workspace standard, not sheet data.
   *  ⚠ Its own kind rather than a reused `rule` id: a set and a rule have
   *  separate lifetimes, and `applyRuleSet` reissues rule ids while the set
   *  keeps its own. */
  ruleset: "rst",
  /** §14.1 role assignments. ⚠ Identity matters here for the same reason it
   *  does for a row: a permission that changed id when it was edited could not
   *  be revoked by anything holding a reference to it. */
  permission: "perm",
  /** §14.2 dynamic views — the object a share actually grants. */
  dynamicView: "dyn",
  /** §13.4's history entries — `plan.md` D16. */
  history: "hist",
  /** §13.1's comments. */
  comment: "cmt",
  /** §13.5's notifications. */
  notification: "ntf",
  /** §13.5's subscriptions — a sheet, view, row or saved filter somebody follows.
   *  ⚠ Its own kind rather than reusing the target's id: one person may follow
   *  the same row twice over from different targets, and unsubscribing has to be
   *  able to name WHICH subscription goes. */
  subscription: "sub",
  /** §7.1's resource pool — person, crew, equipment or material.
   *  ⚠ **Workspace-level, unlike almost everything else here.** §18.1 puts the
   *  pool beside billing and members, and §7.1 says resources "may be shared
   *  across projects", so a resource id must stay valid in a sheet that has
   *  never met the pool it came from. */
  resource: "res",
  /** §7.1's named rates — standard, overtime, weekend — which carry effective
   *  dates. ⚠ Its own kind rather than a name key, because an assignment
   *  SELECTS a rate (§7.3) and renaming "Weekend" must not silently repoint
   *  every assignment that chose it. */
  rate: "rate",
  /** §7.3's assignments — resource + row + units.
   *  ⚠ Its own kind rather than reusing the resource's id: §7.3 allows the same
   *  resource on one row twice over (different sub-ranges or rates), so an
   *  assignment must be nameable independently of who it names. */
  assignment: "asg",
  /** §8.3's cost codes — a workspace-level coded list, hierarchical.
   *  ⚠ Its own kind rather than reusing `row`: §8.3's whole point is that the
   *  code tree is INDEPENDENT of the WBS, and sharing an id space with rows
   *  would be the first step towards conflating them. */
  costCode: "cc",
  /** §4.10's scenarios — a named, sandboxed fork of a programme.
   *  ⚠ Its own kind rather than reusing `sheet`: a scenario is not a sheet (it
   *  carries no views, baselines, comments or history — see `model/scenario.ts`),
   *  and sharing the id space would invite code that treats one as the other. */
  scenario: "scn",
  /** §5.6's fragnets — a named delay event as a small set of rows with logic.
   *  ⚠ Its own kind because §8.6 says a change "may CARRY a fragnet … inserted
   *  on approval": it exists before, and independently of, any insertion. */
  fragnet: "frg",
  /** §5.6's impact records — the before/after and the inserted rows, together. */
  impact: "imp",
  report: "rpt",
  dashboard: "dsh",
  widget: "wdg",
  snapshot: "snp",
  /** §12.10 packs, and the parts they are made of. */
  pack: "pck",
  packPart: "ppt",
  /** §11 automation rules, and the runs they made. ⚠ A run is its own kind: the history names
   *  WHICH run touched a row, and a rule runs many times. */
  automation: "aut",
  automationRun: "arn",
  /** §19's saved searches, kept on the sheet like views. */
  savedSearch: "ssr",
  /** §6.5's milestone maps, and the connectors and underlays drawn on them. */
  milestoneMap: "mmp",
  mapConnector: "mcn",
  underlay: "und",
  /** §6.6's media, anchored to a row. */
  media: "med",
  /** §18.4's schedule templates — a workspace object, not sheet data. ⚠ Its own kind rather than
   *  `sheet`: a template is never opened as a programme, only copied into a new one. */
  scheduleTemplate: "tpl",
  /** Task templates — a saved group of linked rows, dropped into any schedule. A workspace object
   *  like `scheduleTemplate`, and its own kind: it is never a whole schedule. */
  taskTemplate: "ttp",
  /** §8.8's numbered periodic payment application snapshots. */
  sovApplication: "app",
  /** §8.8's retention release milestones. */
  retentionStep: "rts",
  /** §11.4's in-app update and approval requests. */
  workflowRequest: "req",
  /** §2.4 / §18.4's reusable named column sets. */
  columnSet: "cst",
  /** §13.2 general row file attachments. */
  attachment: "att",
  /** Freeform Mood Board section frames, palette swatches, connectors, ink strokes, and canvas shapes. */
  mbFrame: "mbf",
  mbSwatch: "mbs",
  mbConn: "mbc",
  mbStroke: "mbk",
  mbShape: "mbp",
  mbPin: "pin",
  mbGroup: "mbg",
  mbRevision: "mbr",
  materialEntry: "mat",
  summaryField: "sum",
  summaryScenario: "ssc",
} as const;

export type IdKind = keyof typeof PREFIX;

/** Mint a new id. Random, not sequential — position is never encoded in identity. */
export function newId<K extends IdKind>(kind: K): Id<K> {
  return `${PREFIX[kind]}_${crypto.randomUUID().replace(/-/g, "").slice(0, 22)}` as Id<K>;
}

/** Schema for an id of a given kind. Validates the prefix, nothing more. */
export function idSchema<K extends IdKind>(kind: K) {
  const p = `${PREFIX[kind]}_`;
  return z
    .string()
    .startsWith(p, { message: `expected a ${kind} id (${p}…)` })
    .min(p.length + 1)
    .transform((s) => s as Id<K>);
}

/** True if `value` is an id of `kind`. Cheap guard for untrusted input. */
export function isId<K extends IdKind>(kind: K, value: unknown): value is Id<K> {
  return typeof value === "string" && value.startsWith(`${PREFIX[kind]}_`);
}
