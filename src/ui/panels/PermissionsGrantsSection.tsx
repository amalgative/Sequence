import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { usePermissionsStore } from "../../state/permissionsStore";
import {
  can,
  CAPABILITIES,
  CAPABILITY_LABELS,
  effectiveRole,
  explainVerdict,
  type Role,
  type ScopePath,
} from "../../model/permissions";
import { SpecRef } from "../specRef";

import { row, field, groupTitle } from "./permissionsPanelStyles";

/**
 * §14.1's grant reporting — "wherever an effective role is shown, the grant that
 * produced it is named, and a grant that lost a tie is shown as having lost and
 * why. A permission model that resolves silently is one an administrator cannot
 * audit."
 *
 * ⚠ **This is the FIRST place in the product that shows an effective role**, which
 * is why the clause could sit spec'd-and-unbuilt without anything looking broken.
 * `effectiveRole` had no production caller at all.
 *
 * ⚠ **Two of the three verdicts explain a rule §14.1 does not state**, and one of
 * those is deliberately the surprising direction — between two group grants at the
 * same scope, the LEAST privileged wins. An administrator who expects group grants
 * to union will otherwise conclude the product is broken, and the sentence they
 * read here is the difference between a support request and a lost customer.
 *
 * ⚠ **It resolves, it does not enforce.** Same as everything else in this panel:
 * the server decides what anybody receives (invariant 6). What this answers is
 * "what WOULD this resolve to", which is an authoring question.
 */
export function EffectiveRole() {
  const sheet = useSheetStore((s) => s.sheet);
  const assignments = usePermissionsStore((s) => s.assignments);
  const [who, setWho] = useState("");
  const [groups, setGroups] = useState("");

  /**
   * ⚠ **The scopes this client cannot identify are entered as "unspecified"**
   * (`""`), which is a statement about what the client knows rather than a fake
   * id. It resolves both cases correctly: a grant naming a *specific* workspace or
   * project is excluded, because we cannot confirm we are in it, and one that
   * applies to *every* object at that scope is included, because it does. Only
   * `sheet` has a real id today — there is no workspace or project id in the client
   * yet, and inventing one would make this explainer confidently wrong on the one
   * surface where that is least acceptable.
   */
  const path: ScopePath = {
    workspace: "",
    project: "",
    sheet: sheet.id,
    report: "",
    dashboard: "",
    view: "",
  };

  const memberships = groups
    .split(",")
    .map((g) => g.trim())
    .filter(Boolean);
  const effective = who.trim()
    ? effectiveRole(assignments, path, { id: who.trim(), groups: memberships })
    : null;

  return (
    <>
      <div style={groupTitle}>Effective role<SpecRef style="dot">§14.1</SpecRef></div>
      <div style={row}>
        <input
          aria-label="Person to resolve"
          value={who}
          placeholder="name@example.com"
          onChange={(e) => setWho(e.target.value)}
          style={{ ...field, flex: 1, minWidth: 0 }}
        />
        <input
          aria-label="Their groups"
          value={groups}
          placeholder="groups, comma-separated"
          onChange={(e) => setGroups(e.target.value)}
          style={{ ...field, flex: 1, minWidth: 0 }}
        />
      </div>
      {effective === null && (
        <div style={{ ...row, color: "var(--text-dim)" }}>
          Name somebody to see which grant would apply to them here, and which
          grants would lose.
        </div>
      )}
      {effective !== null && (
        <div style={{ ...row, display: "block", lineHeight: 1.6 }}>
          <div>
            {effective.role === null ? (
              <>
                <strong>No role.</strong> No grant applies to this person on this
                sheet — which is not “viewer”, it is nothing.
              </>
            ) : (
              <>
                <strong>{effective.role}</strong>
                {` — ${effective.considered.length} grant(s) applied.`}
              </>
            )}
          </div>
          {/*
            §14.1's audit clause, one step on from the role itself: "a permission
            model that resolves silently is one an administrator cannot audit."
            Naming the role answers WHO won; this answers what that then permits.

            ⚠⚠ Until 2026-08-13 `can` had no production caller at all, so §14.1's
            capability table was transcribed, tested and shown to nobody — the
            same state `effectiveRole` itself was in before this panel existed.

            ⚠ **It resolves, it does not enforce** (invariant 6, as everywhere in
            this panel): the server decides what anybody actually receives. This
            answers "what WOULD this role permit", which is an authoring question.

            ⚠ The DENIED half is the point, and is why both lists are shown rather
            than just the granted one. An administrator checking whether a
            contractor can delete the programme is looking for an absence, and an
            absence from a list of permissions is not an answer — "may not delete
            it" is.
          */}
          {effective.role !== null && (
            <div style={{ paddingTop: 6, lineHeight: 1.5 }}>
              <div>
                <span style={{ color: "var(--text-dim)" }}>May </span>
                {CAPABILITIES.filter((c) => can(effective.role as Role, c))
                  .map((c) => CAPABILITY_LABELS[c])
                  .join(", ")}
                .
              </div>
              {CAPABILITIES.some((c) => !can(effective.role as Role, c)) && (
                <div>
                  <span style={{ color: "var(--text-dim)" }}>May not </span>
                  {CAPABILITIES.filter((c) => !can(effective.role as Role, c))
                    .map((c) => CAPABILITY_LABELS[c])
                    .join(", ")}
                  .
                </div>
              )}
            </div>
          )}
          {effective.considered.map((c) => (
            <div
              key={c.assignment.id}
              style={{
                paddingTop: 4,
                color: c.lostBecause === null ? "var(--text)" : "var(--text-dim)",
                // ⚠ Struck through as well as dimmed. §14.1 asks for a loser to be
                // shown "as having lost", and dimming alone reads as secondary
                // information rather than as overridden.
                textDecoration: c.lostBecause === null ? "none" : "line-through",
              }}
            >
              {explainVerdict(c)}
            </div>
          ))}
          {/*
            ⚠ The wording turns on whether a GROUP lost, for the same reason
            `explainVerdict` does: "most systems union group grants" is the right
            warning for a group tie and nonsense for two grants that both name the
            person. Showing it anyway was a real bug, found by reading what the
            panel actually rendered rather than what it was meant to.
          */}
          {effective.considered.some((c) => c.lostBecause === "more-privileged") && (
            <div style={{ paddingTop: 6, color: "var(--warning, #f5b301)" }}>
              {effective.considered.some(
                (c) => c.lostBecause === "more-privileged" && c.assignment.principal.kind === "group",
              )
                ? "⚠ Least privilege won a tie. Most systems union group grants, so this is the surprising direction — and it is deliberate."
                : "⚠ Least privilege won a tie between two grants that both name this person. The order they were authored in is deliberately not what decides it."}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/**
 * §13.1's mention grants — `plan.md` D17.
 *
 * ⚠⚠ **This section is required by the clause, not offered by it.** §13.1: the
 * grant "appears wherever permissions are listed, saying who granted it to whom and
 * when, and it can be withdrawn without withdrawing the comment". **An access grant
 * that exists only inside a comment thread is one nobody can audit** — and this one
 * widens access without an administrator, so being visible here is what makes the
 * whole decision survivable.
 *
 * ⚠ **Revoking takes the ACCESS and leaves the comment.** §13.1 keeps them separate
 * deliberately: collapsing them would make tidying a thread silently change who can
 * see a programme, and deleting a comment to remove somebody's access would be a
 * cure that erases the evidence.
 */
export function MentionGrants() {
  const grants = usePermissionsStore((s) => s.mentionGrants);
  const remove = usePermissionsStore((s) => s.removeMentionGrant);
  const sheet = useSheetStore((s) => s.sheet);

  const rowLabel = (rowId: string) => {
    const i = sheet.rows.findIndex((r) => String(r.id) === rowId);
    // ⚠ A row that is gone keeps its id rather than borrowing a number — the grant
    // outlives the row, and pointing at whatever sits there now would misdirect.
    return i === -1 ? rowId : `Row ${i + 1}`;
  };

  return (
    <>
      <div style={groupTitle}>Mention grants<SpecRef style="dot">§13.1</SpecRef></div>
      <div style={{ ...row, flexDirection: "column", alignItems: "stretch", gap: 6 }}>
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
          @mentioning somebody in a row comment lets them see <strong>that row</strong>,
          never the sheet. Listed here so it can be audited and withdrawn.
          {/* ⚠ The honest state, stated where the grants are: nothing enforces
              these yet, exactly as the banner above says of every rule here. */}
          {" "}⚠ Not enforced yet — the server resolves these once it reads them.
        </div>
        {grants.length === 0 && (
          <div style={{ fontSize: 11, color: "var(--text-dim)" }}>None — nobody has been mentioned into a row.</div>
        )}
        {grants.map((g) => (
          <div key={g.id} style={{ ...row, justifyContent: "space-between", gap: 6 }}>
            <span style={{ fontSize: 11 }}>
              <strong>{g.principal.id}</strong> can see {rowLabel(g.rowId)} — granted by{" "}
              {/* ⚠ Whole: `grantedBy` is the mentioning comment's author — an identity, with no
                  session to drop (`RowComments` says why a session cut is wrong here). */}
              {g.grantedBy} on {new Date(g.at).toLocaleDateString()}
            </span>
            <button type="button" onClick={() => remove(g.id)} title="Withdraw the access; the comment stays">
              Revoke
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
