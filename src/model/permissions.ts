/**
 * Roles, scopes and dynamic views — `spec.md` §14, `plan.md` D12, invariant 6.
 *
 * ⚠ **NOTHING HERE ENFORCES ANYTHING, AND IT MUST NOT.** Invariant 6: "permission
 * is evaluated server-side, per reader, per row, per column." `docs/hosting.md`
 * §2.6 says it in the sharpest available terms — "a client-side filter would be
 * a UI convenience wearing a permission's clothes." This module is an AUTHORING
 * model: it says what a rule *is*, so the panel (D12) can write one and a person
 * can see what it would expose. The server decides what anybody actually
 * receives.
 *
 * ⚠ The distinction that keeps this honest: the client may use `viewExposure` to
 * answer **"what would this person see?"** while authoring. It may never use it
 * to hide something it has already received — if the client received a row, the
 * server already decided that reader may have it, and hiding it locally would
 * teach an author to trust a filter that stops at the network boundary.
 *
 * ⚠ **The role list is a SUPERSET of the collaboration server's** (four roles:
 * owner, editor, commenter, viewer). §14.1 needs six. D12 accepted that the two
 * models must not drift into disagreeing, so the mapping is written down here —
 * `serverRole()` — rather than being rediscovered on the wire.
 */

import { z } from "zod";
import { FilterSchema, type Filter } from "./view";
import type { ColumnType } from "./column";
import { idSchema } from "./ids";

/**
 * §14.1's six roles, ordered **most privileged first**.
 *
 * ⚠ The order is load-bearing: `leastPrivileged` reads it, and that is what
 * decides a tie. Reordering this list changes who can do what.
 */
export const ROLES = [
  "owner",
  "admin",
  "editor",
  "editorNoShare",
  "commenter",
  "viewer",
] as const;
export type Role = (typeof ROLES)[number];

export const RoleSchema = z.enum(ROLES);

/** Everything a role can be asked to allow. §14.1's table, as capabilities. */
export const CAPABILITIES = [
  "read",
  "export",
  "comment",
  "attach",
  "respondToUpdateRequest",
  "editCells",
  "editStructure",
  "managePermissions",
  "invite",
  "delete",
  "transfer",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * §14.1's table, transcribed. Read it against the spec, not against intuition —
 * two rows differ from the obvious reading and both are deliberate:
 *
 * - **Admin does everything except delete and transfer**, including permissions,
 *   locks and structure.
 * - **Editor (no share) is an Editor that cannot invite.** It exists because
 *   "can edit" and "can hand the programme to someone else" are different
 *   powers, and conflating them is how a subcontract programme leaves the
 *   building.
 */
const MATRIX: Record<Role, ReadonlySet<Capability>> = {
  owner: new Set(CAPABILITIES),
  admin: new Set(CAPABILITIES.filter((c) => c !== "delete" && c !== "transfer")),
  editor: new Set<Capability>([
    "read",
    "export",
    "comment",
    "attach",
    "respondToUpdateRequest",
    "editCells",
    "invite",
  ]),
  editorNoShare: new Set<Capability>([
    "read",
    "export",
    "comment",
    "attach",
    "respondToUpdateRequest",
    "editCells",
  ]),
  commenter: new Set<Capability>([
    "read",
    "export",
    "comment",
    "attach",
    "respondToUpdateRequest",
  ]),
  viewer: new Set<Capability>(["read", "export"]),
};

/**
 * ⚠ **This had NO production caller until 2026-08-13**, found by sweeping §14:
 * `can(` appeared exactly once in this file — its own definition — and
 * `CAPABILITIES` and `MATRIX` existed only to type and feed it, so §14.1's whole
 * capability table was transcribed, tested and read by nothing.
 *
 * ⚠ Invariant 6 did not explain it away. Enforcement being the server's means
 * nothing here may GATE on this table — and it still must not — but the server
 * is not given it either: Sequence's six roles reach the wire down-mapped to four
 * through `serverRole`. It was local knowledge nothing read, rather than a
 * contract awaiting a server the way `model/wire.ts` is.
 *
 * The owner's call was to WIRE it, on `effectiveRole`'s precedent and for
 * §14.1's own stated reason — "a permission model that resolves silently is one
 * an administrator cannot audit". `PermissionsPanel`'s `EffectiveRole` already
 * answered *which* role somebody resolves to and which grant produced it; it now
 * also answers what that role may then DO.
 */
export function can(role: Role, capability: Capability): boolean {
  return MATRIX[role].has(capability);
}

/**
 * §14.1's capabilities in words, for the one surface that shows them.
 *
 * ⚠ A `Record<Capability, string>` rather than a lookup with a fallback: the
 * compiler then refuses a new capability that ships unlabelled, which is the
 * same reason `Alert.owner` is required rather than optional. A fallback would
 * render the raw camelCase id to an administrator and look deliberate.
 */
export const CAPABILITY_LABELS: Record<Capability, string> = {
  read: "read it",
  export: "export it",
  comment: "comment",
  attach: "attach files",
  respondToUpdateRequest: "respond to update requests",
  editCells: "edit cells",
  editStructure: "edit structure",
  managePermissions: "manage permissions",
  invite: "invite others",
  delete: "delete it",
  transfer: "transfer ownership",
};

/** The less privileged of two roles — the tie-break, and the safe direction. */
export function leastPrivileged(a: Role, b: Role): Role {
  return ROLES.indexOf(a) >= ROLES.indexOf(b) ? a : b;
}

/**
 * The collaboration server's four-role vocabulary (`packages/protocol`).
 *
 * ⚠ **Down-mapped, never up.** `admin` becomes `editor` on the wire because the
 * server has no admin; anything that needs the distinction must ask Sequence, not
 * infer it from the room. `editorNoShare` becomes `editor` for the same reason —
 * the *inability to invite* is enforced by whatever issues invitations, not by
 * the sync room, and pretending otherwise would put a permission in the one
 * place invariant 6 says it must not live.
 */
export function serverRole(role: Role): "owner" | "editor" | "commenter" | "viewer" {
  switch (role) {
    case "owner":
      return "owner";
    case "admin":
    case "editor":
    case "editorNoShare":
      return "editor";
    case "commenter":
      return "commenter";
    case "viewer":
      return "viewer";
  }
}

/**
 * §14.1 — "Roles apply at workspace, project, sheet, report, dashboard and view
 * level, with the more specific winning." Ordered LEAST specific first.
 */
export const SCOPES = ["workspace", "project", "sheet", "report", "dashboard", "view"] as const;
export type Scope = (typeof SCOPES)[number];

export const PrincipalSchema = z
  .object({
    kind: z.enum(["user", "group"]),
    /** An id or an email. Nothing checks it — there are no accounts until Phase 4. */
    id: z.string().min(1),
  })
  .strict();
export type Principal = z.infer<typeof PrincipalSchema>;

export const AssignmentSchema = z
  .object({
    id: idSchema("permission"),
    principal: PrincipalSchema,
    role: RoleSchema,
    scope: z.enum(SCOPES),
    /** Which object at that scope. Empty means "every object at this scope". */
    objectId: z.string().default(""),
  })
  .strict();
export type Assignment = z.infer<typeof AssignmentSchema>;

/** Where a reader is standing: the object ids of each scope, innermost last. */
export type ScopePath = Partial<Record<Scope, string>>;

/**
 * The role a principal has at a place, and why.
 *
 * §14.1 states one rule — the more specific scope wins — and is silent on the
 * two ties a real assignment list produces. Both are decided here, both are
 * flagged, and both are registered in `spec.md` §21 rather than left as
 * behaviour nobody chose:
 *
 * ⚠ **1. A direct user assignment beats a group assignment at the same scope.**
 * A user is more specific than a group they happen to be in, which is the same
 * principle §14.1 already states for scopes.
 * ⚠ **2. Between two GROUP assignments at the same scope, the LEAST privileged
 * wins.** Someone in "Subcontractors" and "Site team" gets the lesser of the
 * two. That is the safe direction for a mechanism whose failure mode is showing
 * a subcontractor a programme they should never have seen, and it is reversible
 * once the spec says otherwise — the opposite default is not, because nobody
 * notices over-permission until it has already leaked.
 */
/**
 * Why an applicable assignment did not produce the effective role.
 *
 * ⚠ **One reason per rule, so the explanation cannot be vaguer than the
 * mechanism.** §14.1 requires a grant that lost a tie to be "shown as having lost
 * and why", and "another grant won" is not a why — it is the thing the reader
 * already knew.
 */
export type LossReason =
  /** A more specific scope was in force. §14.1's one stated rule. */
  | "less-specific-scope"
  /** Same scope, but the winner named the person directly. */
  | "group-beaten-by-direct"
  /**
   * Same scope, same kind of principal, and this one granted MORE.
   *
   * ⚠ The surprising direction, and the whole reason §14.1 demands reporting:
   * most systems people have used union group grants, so an administrator may not
   * expect that adding somebody to a second group can *reduce* their access.
   */
  | "more-privileged";

/** One applicable assignment and its verdict. `lostBecause` is null on the winner. */
export interface Considered {
  assignment: Assignment;
  lostBecause: LossReason | null;
}

export interface Effective {
  role: Role | null;
  /** The winning assignment, for "why can this person edit?". */
  via: Assignment | null;
  /** Group memberships considered, so the answer can be explained. */
  groups: string[];
  /**
   * Every assignment that applied here, **winner first**, each saying why it lost.
   *
   * ⚠ §14.1: "Wherever an effective role is shown, the grant that produced it is
   * named, and a grant that *lost* a tie is shown as having lost and why. A
   * permission model that resolves silently is one an administrator cannot audit."
   * This is that clause as data. It is the same claim §4.9 makes about dates and
   * §18.2 about settings — the product explains its own state — and it is worth
   * more here than in either, because the cost of being wrong is a disclosure
   * rather than a wrong date.
   *
   * ⚠ Only APPLICABLE assignments appear. One for a scope this reader is not
   * standing in, or a group they are not in, did not lose — it was never in the
   * running, and listing it would pad the audit with noise that hides the ties.
   */
  considered: Considered[];
}

/**
 * Why `loser` lost to `winner`. Both must be applicable at the same path.
 *
 * ⚠ Classified against the WINNER pairwise rather than recorded as the resolution
 * runs, so the reason a person is shown is the reason that actually decided the
 * outcome. A loser knocked out early by an assignment that then lost itself would
 * otherwise be explained by a grant that is not in force.
 */
function lossReason(loser: Assignment, winner: Assignment): LossReason {
  if (SCOPES.indexOf(loser.scope) < SCOPES.indexOf(winner.scope)) return "less-specific-scope";
  if (loser.principal.kind === "group" && winner.principal.kind === "user") {
    return "group-beaten-by-direct";
  }
  return "more-privileged";
}

export function effectiveRole(
  assignments: Assignment[],
  path: ScopePath,
  who: { id: string; groups?: string[] },
): Effective {
  const groups = who.groups ?? [];
  const applicable = assignments.filter((a) => {
    const object = path[a.scope];
    if (object === undefined) return false;
    if (a.objectId !== "" && a.objectId !== object) return false;
    return a.principal.kind === "user"
      ? a.principal.id === who.id
      : groups.includes(a.principal.id);
  });
  if (applicable.length === 0) return { role: null, via: null, groups, considered: [] };

  // Most specific scope first; a user beats a group at the same scope.
  let best: Assignment | null = null;
  for (const a of applicable) {
    if (!best) {
      best = a;
      continue;
    }
    const depth = SCOPES.indexOf(a.scope) - SCOPES.indexOf(best.scope);
    if (depth > 0) {
      best = a;
    } else if (depth === 0) {
      const aUser = a.principal.kind === "user";
      const bUser = best.principal.kind === "user";
      if (aUser && !bUser) best = a;
      else if (aUser === bUser) {
        // ⚠ Same scope, same kind — LEAST privilege, and this now covers two
        // DIRECT assignments as well as two groups. It used to cover only groups,
        // which left two direct assignments for the same person at the same scope
        // resolving by LIST ORDER: the first one seen won, so the same data could
        // grant different access depending on how it happened to be stored. A
        // permission that depends on insertion order is one nobody can audit, and
        // the safe direction is the one §14.1 already argues for — over-permission
        // is the failure nobody notices until it has leaked.
        best = leastPrivileged(a.role, best.role) === a.role ? a : best;
      }
    }
  }
  const winner = best!;
  const considered: Considered[] = [
    { assignment: winner, lostBecause: null },
    ...applicable
      .filter((a) => a !== winner)
      .map((a) => ({ assignment: a, lostBecause: lossReason(a, winner) })),
  ];
  return { role: winner.role, via: winner, groups, considered };
}

/**
 * One line of plain English per verdict — what a person actually reads.
 *
 * ⚠ Lives beside the model rather than in the panel so the command palette, the
 * agent surface (A13) and the panel all say the same sentence. §14.1's requirement
 * is that the product explains itself; three surfaces explaining it three ways is
 * a slower version of not explaining it.
 */
export function explainVerdict(c: Considered): string {
  const who =
    c.assignment.principal.kind === "user"
      ? c.assignment.principal.id
      : `the group “${c.assignment.principal.id}”`;
  const where = c.assignment.objectId === "" ? `any ${c.assignment.scope}` : c.assignment.scope;
  const grant = `${c.assignment.role} to ${who} at ${where}`;
  switch (c.lostBecause) {
    case null:
      return `In force: ${grant}.`;
    case "less-specific-scope":
      return `Overridden: ${grant} — a more specific scope applies.`;
    case "group-beaten-by-direct":
      return `Overridden: ${grant} — this person is named directly at the same level, and naming a person is the more deliberate act.`;
    case "more-privileged":
      // ⚠ The illustration depends on WHO lost, and getting this wrong was a real
      // bug: the group sentence was shown for two DIRECT assignments, where there
      // is no group to add anybody to. Same rule, different surprise — a group tie
      // surprises an administrator who expects grants to union, and a duplicate
      // direct grant surprises one who expects the newer to win.
      return (
        `Overridden: ${grant} — it granted MORE than another grant at the same level, and the least privileged wins. ` +
        (c.assignment.principal.kind === "group"
          ? "Adding someone to a second group can reduce their access."
          : "Two grants name this person at the same level, so which was authored first does not decide it.")
      );
  }
}

/**
 * §14.2's dynamic view: a filtered, column-restricted slice of a sheet.
 *
 * "This subcontractor sees only rows where Contractor = them, only these six
 * columns, and may edit only % Complete and Comment."
 *
 * ⚠ **"…or each other" is a clause, not a flourish** (§14.2), and it is the one
 * part of this object that is NOT about rows and columns. A recipient must not be
 * shown the other recipients — which means the *presence roster* is filtered by
 * how access was granted, not by what it exposes:
 *
 * - Access via an `Assignment` — real membership — shows the other members. A
 *   `viewer` on the team legitimately sees who else is in the sheet.
 * - Access via a `DynamicView` shows **nobody**. Same role, no roster.
 *
 * ⚠ So it cannot be derived from `role`, and there is deliberately no field for
 * it here: it is a property of the grant the server issues, never something an
 * author can switch on for one view and forget on the next. Recorded because the
 * rule is easy to lose — filter every cursor position perfectly and a recipient
 * still receives the guest list. `docs/hosting.md` §2.6 owns the server half.
 */
/**
 * §13.1's mention grant — `plan.md` D17.
 *
 * "**@mentions** … **grant the mentioned person visibility of that row.** The grant
 * is for **that row only**, never the sheet."
 *
 * ⚠⚠ **§14.1's scopes have NO row level** — workspace, project, sheet, report,
 * dashboard, view — so this is deliberately NOT an assignment at a finer scope. It
 * is its own object, and the server resolves it into the same `Grant.rows`
 * allow-list a dynamic view already produces (§14.2's narrowing chokepoint). One
 * filtering path, not two.
 *
 * ⚠⚠ **`grantedBy` is not decoration: it is what makes §13.1's "mentioning does not
 * let somebody grant what they do not have" enforceable.** A client cannot check it
 * — invariant 6 puts every such answer server-side — so the granter travels with the
 * grant and **the server must refuse one whose granter could not see that row
 * themselves.** Until it does, this is authored and unenforced, exactly as every
 * other rule here was before D15(i).
 *
 * ⚠ **Revocable like any other grant, and independently of the comment.** §13.1:
 * revoking the row's grant does not delete the comment, and deleting the comment
 * does not revoke the grant — collapsing them would make tidying a thread silently
 * change who can see a programme.
 */
export const MentionGrantSchema = z
  .object({
    id: idSchema("permission"),
    principal: PrincipalSchema,
    sheetId: z.string().min(1),
    /** ⚠ ONE row. A list would quietly become a way to grant a sheet. */
    rowId: z.string().min(1),
    /** ⚠ Who mentioned them — see above. The server checks this, not the client. */
    grantedBy: z.string().min(1),
    at: z.number().int().nonnegative(),
    /** The comment that caused it, for the audit trail. ⚠ Never a lifetime link. */
    commentId: z.string().optional(),
  })
  .strict();
export type MentionGrant = z.infer<typeof MentionGrantSchema>;

export const DynamicViewSchema = z
  .object({
    id: idSchema("dynamicView"),
    name: z.string().default(""),
    /** Which rows the recipient sees. Empty conditions means every row. */
    rows: FilterSchema.default({ combinator: "and", conditions: [] }),
    /** Column ids exposed. EMPTY MEANS NONE — see `viewExposure`. */
    columnIds: z.array(z.string()).default([]),
    /** Of those, the ones the recipient may write. Must be a subset. */
    editableColumnIds: z.array(z.string()).default([]),
    /** Who it is shared with. Intent only until Phase 4 (invariant 6). */
    principals: z.array(PrincipalSchema).default([]),
  })
  .strict();
export type DynamicView = z.infer<typeof DynamicViewSchema>;

export interface Exposure {
  rows: number;
  totalRows: number;
  columns: number;
  totalColumns: number;
  editableColumns: number;
  /**
   * Editable ids that are not exposed at all — an authoring mistake that would
   * otherwise read as "they can edit it" while the field is not on their screen.
   */
  editableButHidden: string[];
}

/**
 * What a dynamic view would expose — an AUTHORING aid, never a filter.
 *
 * ⚠ §14.4: "granting access to a view grants access to exactly the rows and
 * columns that object exposes." The panel shows these counts so the author sees
 * that sentence as a number before they send it, which is the whole reason the
 * clause is stated separately in the spec.
 *
 * ⚠ **An empty column list exposes NOTHING, not everything.** The opposite
 * default is the classic permission bug: a half-finished view that quietly
 * grants the whole sheet. A view nobody has finished writing must expose the
 * least, not the most.
 */
export function viewExposure(
  sheet: { rows: { id: string }[]; columns: { id: string }[] },
  view: DynamicView,
  matches: (rowId: string) => boolean,
): Exposure {
  const columnIds = new Set(view.columnIds);
  const editable = new Set(view.editableColumnIds);
  return {
    rows: sheet.rows.filter((r) => matches(r.id)).length,
    totalRows: sheet.rows.length,
    columns: sheet.columns.filter((c) => columnIds.has(c.id)).length,
    totalColumns: sheet.columns.length,
    editableColumns: sheet.columns.filter((c) => editable.has(c.id) && columnIds.has(c.id)).length,
    editableButHidden: [...editable].filter((id) => !columnIds.has(id)),
  };
}

/** A dynamic view's row filter, for the exposure preview. */
export type ViewFilter = Filter;

/**
 * The conditions a view may use ONCE IT IS SHARED — decided 2026-07-30.
 *
 * ⚠ **A filter that grants somebody access has to mean the same thing on the server
 * as it does in this grid, and the server cannot format a cell.** `arrange.ts`
 * matches on `formatCell`'s text; the server has no column types and A15 keeps cell
 * parsing out of it. So a SHARED view is restricted to the cases where `formatCell`
 * is the identity — equality and emptiness on `text` and single-`select`, whose
 * formatted text is the raw string. Both sides then agree by construction rather
 * than by two implementations being kept in step.
 *
 * ⚠ **This restricts SHARING, not filtering.** An ordinary view filter keeps every
 * condition: it decides what YOU see of your own sheet and gets that answer from
 * this grid. Only a filter that grants access to somebody else is limited.
 *
 * ⚠ **This is the half of the check only Sequence can make.** The server enforces the
 * OPS (they are in the model it stores); the column TYPES are here, because only
 * this side knows Finish is a date. `packages/protocol/src/permissionModel.ts` in
 * the servers repo carries the other half and what the split costs.
 */
export const SHAREABLE_FILTER_OPS: readonly Filter["conditions"][number]["op"][] = [
  "equals",
  "notEquals",
  "isEmpty",
  "isNotEmpty",
];

/**
 * Column types whose formatted text IS their raw value. See above.
 *
 * ⚠ `dropdown` is this product's single-select. `multiSelect` is NOT here: it formats
 * as `join(", ")`, so an equality against one tag would silently mean "the whole list
 * is exactly this tag" — an author would read it as membership and be wrong.
 */
export const SHAREABLE_FILTER_COLUMN_TYPES: readonly ColumnType[] = ["text", "dropdown"];

export interface ShareableCheck {
  ok: boolean;
  /** Why not, in words an author can act on. Empty when `ok`. */
  reasons: string[];
}

/**
 * May this view be shared — i.e. used to grant somebody access?
 *
 * ⚠ **Fails closed and says why.** A view the server would read differently from
 * this panel hands a recipient rows the author never saw in the exposure count,
 * which is the promise §14.4 exists to keep.
 */
export function viewIsShareable(
  sheet: { columns: { id: string; name: string; type: ColumnType }[] },
  view: DynamicView,
): ShareableCheck {
  const reasons: string[] = [];
  for (const c of view.rows.conditions) {
    if (!SHAREABLE_FILTER_OPS.includes(c.op)) {
      reasons.push(`"${c.op}" cannot be used in a view you share — only ${SHAREABLE_FILTER_OPS.join(", ")}`);
    }
    const col = sheet.columns.find((x) => x.id === c.columnId);
    if (!col) {
      reasons.push(`the filter names a column that is not on this sheet`);
    } else if (!SHAREABLE_FILTER_COLUMN_TYPES.includes(col.type)) {
      reasons.push(
        `${col.name} is a ${col.type} column — a view you share can only filter on ` +
          `${SHAREABLE_FILTER_COLUMN_TYPES.join(" and ")} columns`,
      );
    }
  }
  return { ok: reasons.length === 0, reasons };
}

function permCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Serialize role assignments and shared dynamic views as RFC 4180 CSV. */
export function permissionsMatrixToCsv(
  assignments: readonly Assignment[],
  dynamicViews: readonly DynamicView[],
): string {
  const header = [
    "Kind",
    "PrincipalKind",
    "Principal",
    "Role",
    "Scope",
    "ViewName",
    "ColumnsExposed",
    "EditableColumns",
  ].join(",");
  const rows: string[] = [];
  for (const a of assignments) {
    rows.push(
      [
        "assignment",
        a.principal.kind,
        a.principal.id,
        a.role,
        a.scope,
        "",
        "",
        "",
      ]
        .map(permCsvCell)
        .join(","),
    );
  }
  for (const v of dynamicViews) {
    const base = [
      "dynamicView",
      "",
      "",
      "view",
      "view",
      v.name,
      String(v.columnIds.length),
      String(v.editableColumnIds.length),
    ];
    if (v.principals.length === 0) {
      rows.push(base.map(permCsvCell).join(","));
    } else {
      for (const p of v.principals) {
        rows.push(
          [
            "dynamicView",
            p.kind,
            p.id,
            "view",
            "view",
            v.name,
            String(v.columnIds.length),
            String(v.editableColumnIds.length),
          ]
            .map(permCsvCell)
            .join(","),
        );
      }
    }
  }
  return [header, ...rows].join("\r\n");
}
