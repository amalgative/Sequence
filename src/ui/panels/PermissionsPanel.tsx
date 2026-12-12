/**
 * Permissions — `spec.md` §14, `plan.md` D12, invariant 6.
 *
 * D12 put this panel entirely in Sequence, tenant and seat administration
 * included, rather than splitting it with the collaboration server's own admin
 * GUI. What D12 explicitly did NOT do is move enforcement.
 *
 * ⚠ **The banner at the top of this panel is the most important thing in the
 * file.** Every rule authored here is inert until Phase 4's server evaluates it
 * (invariant 6, `docs/hosting.md` §2.6). An author who believed a dynamic view
 * was already hiding rows from a subcontractor would be wrong, and would find
 * out from the subcontractor. Nothing in this panel filters anything on screen,
 * on purpose: a client-side filter would be "a UI convenience wearing a
 * permission's clothes", and building one here would teach exactly the trust
 * that the sentence warns against.
 *
 * ⚠ The exposure counts beside a dynamic view are an AUTHORING aid — §14.4's
 * "exactly the rows and columns that object exposes", shown as a number before
 * the thing is sent rather than after.
 */

import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { isSaveableAssignment, usePermissionsStore } from "../../state/permissionsStore";
import { Select } from "../../common/Select";
import {
  can,
  CAPABILITIES,
  CAPABILITY_LABELS,
  effectiveRole,
  explainVerdict,
  ROLES,
  SCOPES,
  viewExposure,
  type Role,
  type Scope,
  type ScopePath,
} from "../../model/permissions";
import { matchesFilter } from "../../model/arrange";
import { useCollabStore } from "../../state/collabStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useSecretsStore } from "../../state/secretsStore";
import { displayAuthor } from "../../model/history";
import { askConsent } from "../consent";
import { Toggle } from "../../common/Toggle";
import type { PublishedLinkSummary } from "../../conductor/actions";
import {
  viewIsShareable,
  SHAREABLE_FILTER_OPS,
  SHAREABLE_FILTER_COLUMN_TYPES,
} from "../../model/permissions";
import type { DynamicView } from "../../model/permissions";
import { conductor } from "../../conductor/actions";
import { SpecRef, specRef } from "../specRef";

const row: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  padding: "6px 10px",
  fontSize: 12,
};

/**
 * A text input that obeys the theme.
 *
 * ⚠ **A bare `<input>` renders WHITE in dark mode**, with black text and the
 * platform's own grey border, because a browser's default control colours have
 * nothing to do with this app's tokens. Every field on this panel had that defect
 * — the ones added with §14.3's publishing and the five that predated it — while
 * the toolbar's own filter box has always been correct, because it inlines the
 * tokens by hand.
 *
 * ⚠ **One constant, applied at every field**, rather than the tokens copied into
 * each `style` prop: the copies are what let five fields sit wrong without anybody
 * noticing that the sixth was right. It lives here rather than in `common/`
 * because that directory is a FOUR-TREE fork (`../../../../SHARED_UI.md`) and a new shared
 * component there is a four-way change; this is one panel's bug.
 */
const field: React.CSSProperties = {
  padding: "3px 7px",
  fontSize: 12,
  backgroundColor: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
};

const groupTitle: React.CSSProperties = {
  fontSize: 11,
  letterSpacing: 0.6,
  textTransform: "uppercase",
  color: "var(--text-dim)",
  padding: "14px 10px 4px",
};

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
function EffectiveRole() {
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
 * The room this programme belongs to — `spec.md` §13.3, `plan.md` A16.
 *
 * ⚠ **It lives HERE, in the permissions panel, because a room is what makes any of
 * this real.** Every rule below is authored against a server that only exists once
 * this programme is in a room, and an author who cannot see whether it is has no way
 * to tell a written rule from an applied one.
 *
 * ⚠ **The room id is shown in full and is selectable**, because it is the thing you
 * send a colleague. A truncated id that has to be copied from a tooltip is a share
 * flow with a step nobody can complete over the phone.
 */
function RoomSection() {
  const roomId = useSheetStore((s) => s.sheet.roomId);
  const status = useCollabStore((s) => s.status);
  const peers = useCollabStore((s) => s.peers);
  const pending = useCollabStore((s) => s.pendingCount);
  const [note, setNote] = useState<string | null>(null);

  const dispatch = async (action: string, params: unknown = {}) => {
    const r = (await conductor.dispatch(action, params)) as { result?: { error?: string } };
    // ⚠ The action's own refusal text, verbatim. It says WHY — "No server address is
    // set (Settings ▸ Collaboration)" — and rewording it here would be a second
    // place to keep in step with the reasons.
    setNote(r.result?.error ?? null);
  };

  return (
    <>
      <div style={groupTitle}>Room<SpecRef style="dot">§13.3</SpecRef></div>
      <div style={{ ...row, flexDirection: "column", alignItems: "stretch", gap: 6 }}>
        {roomId ? (
          <div style={{ fontSize: 12, color: "var(--text)" }}>
            <span style={{ color: "var(--text-dim)" }}>Room </span>
            <code style={{ userSelect: "all" }}>{roomId}</code>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
            This schedule is not in a room. Nothing below applies to anyone.
          </div>
        )}
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {!roomId && (
            <button type="button" onClick={() => void dispatch("collab.createRoom")}>
              Start a room
            </button>
          )}
          {roomId && status === "idle" && (
            <button type="button" onClick={() => void dispatch("collab.connect")}>
              Connect
            </button>
          )}
          {status !== "idle" && (
            <button type="button" onClick={() => void dispatch("collab.disconnect")}>
              Leave
            </button>
          )}
          <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
            {status === "idle"
              ? "Not connected"
              : status === "live"
                ? `Connected · ${peers.length} other${peers.length === 1 ? "" : "s"} here`
                : `Connection: ${status}`}
            {pending > 0 ? ` · ${pending} edits waiting to send` : ""}
          </span>
        </div>
        {note && (
          <div style={{ fontSize: 11, color: "var(--danger, #d24b4b)" }}>{note}</div>
        )}
      </div>
    </>
  );
}

/**
 * §14.2's "rows where Contractor = them" — the row filter, on the panel that
 * decides who sees what.
 *
 * ⚠ **The choices are built FROM the shareability constants**, not from a list that
 * happens to match them. `SHAREABLE_FILTER_OPS` and
 * `SHAREABLE_FILTER_COLUMN_TYPES` are the same values `viewIsShareable` checks and
 * the server restricts itself to, so this builder cannot author a view that the gate
 * beside it will then refuse. A second list here would drift, and the drift would
 * show up as a warning nobody can act on: "you cannot share this" beneath a control
 * that offered it.
 *
 * ⚠ **That is narrower than the Views panel's filter, and deliberately.** An
 * ordinary view filter decides what YOU see of your own sheet and keeps every
 * condition; this one grants somebody else access, and is limited to what both
 * sides can evaluate identically. The trade is written up in
 * `model/permissions.ts`.
 *
 * ⚠ **A view with no conditions exposes every row its columns allow**, which is
 * what an empty filter means everywhere else. The exposure count below says so in
 * numbers, which is the honest place for it.
 */
function ViewRowFilter({ view }: { view: DynamicView }) {
  const sheet = useSheetStore((s) => s.sheet);
  const store = usePermissionsStore();
  const conditions = view.rows.conditions;
  const columns = sheet.columns.filter((c) => SHAREABLE_FILTER_COLUMN_TYPES.includes(c.type));

  const set = (next: Partial<DynamicView["rows"]>) =>
    store.updateDynamicView(view.id, { rows: { ...view.rows, ...next } });
  const update = (i: number, patch: Record<string, unknown>) =>
    set({ conditions: conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)) as never });

  if (columns.length === 0) {
    return (
      <div style={{ paddingTop: 6, color: "var(--text-dim)" }}>
        No text or dropdown column on this sheet to filter rows by — those are the
        only kinds a shared view can use.
      </div>
    );
  }

  return (
    <div style={{ paddingTop: 6, display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <span style={{ color: "var(--text-dim)" }}>Rows</span>
        {conditions.length > 1 && (
          <Select
            ariaLabel={`Combine ${view.name} conditions`}
            value={view.rows.combinator}
            onChange={(v) => set({ combinator: v as "and" | "or" })}
            options={[
              { value: "and", label: "match all" },
              { value: "or", label: "match any" },
            ]}
          />
        )}
        {conditions.length === 0 && (
          <span style={{ color: "var(--text-dim)" }}>every row these columns allow</span>
        )}
      </div>
      {conditions.map((c, i) => (
        <div key={i} style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <Select
            ariaLabel={`${view.name} condition ${i + 1} column`}
            value={c.columnId}
            onChange={(v) => update(i, { columnId: v })}
            options={columns.map((col) => ({ value: col.id, label: col.name }))}
          />
          <Select
            ariaLabel={`${view.name} condition ${i + 1} operator`}
            value={c.op}
            onChange={(v) => update(i, { op: v })}
            options={SHAREABLE_FILTER_OPS.map((o) => ({ value: o as string, label: o }))}
          />
          {c.op !== "isEmpty" && c.op !== "isNotEmpty" && (
            <input
              aria-label={`${view.name} condition ${i + 1} value`}
              value={String(c.value ?? "")}
              placeholder="value"
              onChange={(e) => update(i, { value: e.target.value })}
              style={{ ...field, width: 110 }}
            />
          )}
          <button
            type="button"
            aria-label={`Remove ${view.name} condition ${i + 1}`}
            onClick={() => set({ conditions: conditions.filter((_, j) => j !== i) as never })}
          >
            ✕
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          onClick={() =>
            set({
              conditions: [
                ...conditions,
                { columnId: columns[0]!.id, op: SHAREABLE_FILTER_OPS[0]!, value: "" },
              ] as never,
            })
          }
        >
          ＋ Add a row condition
        </button>
      </div>
    </div>
  );
}

/**
 * Who a dynamic view is shared with — `spec.md` §14.2, §14.4.
 *
 * ⚠ **It goes through `permission.shareView` rather than the store**, because that
 * action carries the gate: a filter the server would read differently from this grid
 * hands a recipient rows the author never saw in the exposure count. A panel that
 * wrote `principals` directly would be a second way in, past the check.
 *
 * ⚠ **The refusal is shown where the person is looking**, with the reasons the
 * action produced — "Finish is a date column" rather than "cannot be shared".
 *
 * ⚠ **A view that CANNOT be shared still shows its recipients and can still revoke.**
 * Somebody edits a filter and an already-shared view becomes unshareable; trapping
 * its recipients until the view is deleted would be the worst possible response.
 */
function ShareControls({ view }: { view: DynamicView }) {
  const sheet = useSheetStore((s) => s.sheet);
  const [who, setWho] = useState("");
  const [error, setError] = useState<string | null>(null);
  const check = viewIsShareable(sheet, view);

  const run = async (params: Record<string, unknown>) => {
    const r = (await conductor.dispatch("permission.shareView", { view: view.id, ...params })) as {
      result?: { error?: string };
    };
    setError(r.result?.error ?? null);
  };

  return (
    <div style={{ paddingTop: 6, display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ color: "var(--text-dim)" }}>Shared with</span>
        {view.principals.length === 0 && <span style={{ color: "var(--text-dim)" }}>nobody</span>}
        {view.principals.map((p) => (
          <span
            key={`${p.kind}:${p.id}`}
            style={{
              display: "inline-flex",
              gap: 4,
              alignItems: "center",
              border: "1px solid var(--border)",
              borderRadius: 3,
              padding: "0 4px",
            }}
          >
            {p.id}
            <button
              type="button"
              aria-label={`Stop sharing with ${p.id}`}
              onClick={() => void run({ remove: [p.id] })}
            >
              ✕
            </button>
          </span>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <input
          aria-label={`Share ${view.name} with`}
          placeholder="name@example.com"
          value={who}
          onChange={(e) => setWho(e.target.value)}
          style={{ ...field, flex: 1, minWidth: 0 }}
        />
        <button
          type="button"
          disabled={!who.trim() || !check.ok}
          title={check.ok ? undefined : check.reasons.join("; ")}
          onClick={() => {
            void run({ with: [who.trim()] });
            setWho("");
          }}
        >
          Share
        </button>
      </div>
      {!check.ok && (
        <div style={{ color: "var(--warning, #f5b301)" }}>
          ⚠ This view cannot be shared: {check.reasons.join("; ")}
        </div>
      )}
      {error && <div style={{ color: "var(--danger, #d24b4b)" }}>{error}</div>}
    </div>
  );
}


/**
 * §14.3's published links — the surface for the one thing in this product that
 * anybody can open with no account at all.
 *
 * ⚠⚠ **This panel ASKS for §3.1's consent, because `publish.link` is guarded.** It
 * is the fourth surface in this app that dispatches, and `askConsent` exists
 * because the third one forgot: a guarded action dispatched without consent comes
 * back refused, which reads as a dead button rather than a safe one. There is one
 * implementation of the question and every surface calls it.
 *
 * ⚠ **The URL is shown once and never again.** The server stores only a hash of the
 * token, so this box is the single moment the link exists in readable form — which
 * is why it stays on screen until it is dismissed rather than clearing on the next
 * render.
 *
 * ⚠ **What it publishes is a FROZEN PDF of the current output template**, and the
 * panel says so where somebody is about to press the button. A reader who thinks a
 * published link is live will believe a stale programme, which is a worse failure
 * than a link that plainly states its date.
 */
function PublishedLinks() {
  const adminToken = useSecretsStore((s) => s.apiKeys["collab.adminToken"] ?? "");
  const setKey = useSecretsStore((s) => s.setKey);
  const [links, setLinks] = useState<PublishedLinkSummary[] | null>(null);
  const [minted, setMinted] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /**
   * §18.2.1's Collaboration ▸ Sharing, at WORKSPACE scope.
   *
   * ⚠⚠ **PRE-FILLED, not merely applied.** `publish.link` fills these in itself
   * — it has to, so an agent gets the firm's standard as well — but a form that
   * published a 30-day expiry from an empty box would be telling the person one
   * thing and doing another. The action stays the authority; this is so the
   * fields say what is about to happen.
   *
   * ⚠ A `useState` initialiser, so it seeds the form once. Changing the standard
   * while this panel is open does not move a value the person may already have
   * edited — and the action would apply it regardless if they cleared the box.
   */
  const sharing = useSettingsStore((s) => s.settings.sharing);
  const [expiresInDays, setExpiresInDays] = useState(
    sharing.expiresInDays > 0 ? String(sharing.expiresInDays) : "",
  );
  const [password, setPassword] = useState("");
  const [noDownload, setNoDownload] = useState(sharing.noDownload);

  const refresh = async () => {
    const r = (await conductor.dispatch("publish.list")) as {
      result?: { error?: string; links?: PublishedLinkSummary[] };
    };
    if (r.result?.error) return setNote(r.result.error);
    setNote(null);
    setLinks(r.result?.links ?? []);
  };

  const publish = async () => {
    // ⚠ Ask FIRST — see the note above. `null` means the person declined, and a
    // decline must dispatch nothing at all rather than dispatch and be refused.
    const consent = askConsent("confirm", "Publish a read-only link");
    if (consent === null) return;
    const days = Number(expiresInDays);
    const r = (await conductor.dispatch(
      "publish.link",
      {
        ...(Number.isFinite(days) && days > 0 ? { expiresInDays: Math.floor(days) } : {}),
        ...(password ? { password } : {}),
        ...(noDownload ? { noDownload } : {}),
      },
      { consent },
    )) as { ok: boolean; error?: string; result?: { error?: string; url?: string } };
    const failure = r.error ?? r.result?.error;
    if (failure) return setNote(failure);
    setNote(null);
    setMinted(r.result?.url ?? null);
    setPassword("");
    void refresh();
  };

  const revoke = async (id: string) => {
    const r = (await conductor.dispatch("publish.revoke", { id })) as { result?: { error?: string } };
    if (r.result?.error) return setNote(r.result.error);
    void refresh();
  };

  return (
    <>
      <div style={groupTitle}>Published links<SpecRef style="dot">§14.3</SpecRef></div>
      <div style={{ ...row, flexDirection: "column", alignItems: "stretch", gap: 6 }}>
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
          A published link serves a <strong>frozen PDF</strong> of the current output
          template — anyone holding the URL can open it without an account, and it does
          not change when the schedule does. It shows what <strong>you</strong> can
          see, so publish the template that says what you mean to say.
        </div>
        {/*
          ⚠ The admin token lives in `secretsStore`, NOT in the settings tree, and
          the hint says why: a settings template is an exportable document and a
          credential in one travels with it. The join code sits in the same place
          for the same reason.
        */}
        <label style={{ fontSize: 11, color: "var(--text-dim)", display: "grid", gap: 3 }}>
          Server admin token
          <input
            type="password"
            value={adminToken}
            placeholder="Required to publish — self-hosted has no other authentication"
            onChange={(e) => setKey("collab.adminToken", e.target.value)}
            style={{ ...field, width: "100%" }}
          />
        </label>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="number"
            min={1}
            value={expiresInDays}
            placeholder="Expires in… days"
            onChange={(e) => setExpiresInDays(e.target.value)}
            style={{ ...field, width: 130 }}
            aria-label="Expires in days"
          />
          <input
            type="password"
            value={password}
            placeholder="Password (optional)"
            onChange={(e) => setPassword(e.target.value)}
            style={{ ...field, width: 150 }}
            aria-label="Link password"
          />
          <Toggle checked={noDownload} onChange={setNoDownload} label="No download" />
          <button type="button" onClick={() => void publish()}>
            Publish a link…
          </button>
          <button type="button" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
        {minted && (
          <div style={{ fontSize: 11, display: "grid", gap: 3 }}>
            <strong>Copy this now — it cannot be shown again.</strong>
            <code style={{ userSelect: "all", wordBreak: "break-all" }}>{minted}</code>
            <button type="button" onClick={() => setMinted(null)} style={{ justifySelf: "start" }}>
              Done
            </button>
          </div>
        )}
        {note && <div style={{ fontSize: 11, color: "var(--danger, #d24b4b)" }}>{note}</div>}
        {links?.length === 0 && (
          <div style={{ fontSize: 11, color: "var(--text-dim)" }}>Nothing published yet.</div>
        )}
        {links?.map((l) => (
          <div key={l.id} style={{ ...row, justifyContent: "space-between", gap: 6 }}>
            <span style={{ fontSize: 11, color: l.revoked ? "var(--text-dim)" : "var(--text)" }}>
              <code style={{ textDecoration: l.revoked ? "line-through" : "none" }}>{l.id}</code>{" "}
              {/* §14.3 — "listed with their access counts". */}
              {l.accessCount} view{l.accessCount === 1 ? "" : "s"}
              {l.hasPassword ? " · password" : ""}
              {l.expiresAt ? ` · expires ${new Date(l.expiresAt).toLocaleDateString()}` : ""}
              {/* ⚠ A revoked link is still listed — revocation is a stamp, so
                  "when did this stop working" keeps an answer. */}
              {l.revoked ? " · revoked" : ""}
            </span>
            {!l.revoked && (
              <button type="button" onClick={() => void revoke(l.id)}>
                Revoke
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}


/**
 * §4a — sending the authored model to the server that enforces it.
 *
 * ⚠⚠ **This is the control the banner above has been describing since 2026-07-28.**
 * The banner says these rules are enforced by the SERVER; until this button existed
 * there was no way for them to reach one, so the sentence was true and unactionable
 * at the same time.
 *
 * ⚠ **It asks for §3.1's consent**, because `permission.push` is guarded — one push
 * replaces, wholly and immediately, what every other person on that server may see.
 *
 * ⚠ **"Check" reports COUNTS, not a diff.** Equal counts are not proof two models
 * agree, and the note says so: claiming "in sync" from two numbers would be exactly
 * the kind of confident wrong answer this panel exists to avoid.
 */
function ServerModel() {
  const assignments = usePermissionsStore((s) => s.assignments);
  const dynamicViews = usePermissionsStore((s) => s.dynamicViews);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const push = async () => {
    const consent = askConsent("confirm", "Send the permission model to the server");
    if (consent === null) return;
    setBusy(true);
    const r = (await conductor.dispatch("permission.push", {}, { consent })) as {
      error?: string;
      result?: { error?: string; assignments?: number; dynamicViews?: number; workspaceId?: string };
    };
    setBusy(false);
    const failure = r.error ?? r.result?.error;
    setNote(
      failure ??
        `Sent — the server is enforcing ${r.result?.assignments ?? 0} assignment(s) and ${r.result?.dynamicViews ?? 0} dynamic view(s) for workspace ${r.result?.workspaceId ?? "?"}.`,
    );
  };

  const check = async () => {
    setBusy(true);
    const r = (await conductor.dispatch("permission.pull")) as {
      result?: {
        error?: string;
        enforcing?: { assignments: number; dynamicViews: number } | null;
        note?: string;
      };
    };
    setBusy(false);
    if (r.result?.error) return setNote(r.result.error);
    const e = r.result?.enforcing;
    setNote(
      e
        ? `The server is enforcing ${e.assignments} assignment(s) and ${e.dynamicViews} dynamic view(s); this app has ${assignments.length} and ${dynamicViews.length}. ${r.result?.note ?? ""}`
        : (r.result?.note ?? "The server is enforcing nothing."),
    );
  };

  return (
    <>
      <div style={groupTitle}>The server&rsquo;s copy<SpecRef style="dot">§4a</SpecRef></div>
      <div style={{ ...row, flexDirection: "column", alignItems: "stretch", gap: 6 }}>
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
          Rules are authored here and enforced there. Sending <strong>replaces</strong>{" "}
          the server&rsquo;s whole model — anything authored elsewhere and not present
          here is gone, and if two people send at once the last one wins.
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" onClick={() => void push()} disabled={busy}>
            Send to the server…
          </button>
          <button type="button" onClick={() => void check()} disabled={busy}>
            What is it enforcing?
          </button>
        </div>
        {note && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{note}</div>}
      </div>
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
function MentionGrants() {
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
              {displayAuthor(g.grantedBy)} on {new Date(g.at).toLocaleDateString()}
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

export function PermissionsPanel() {
  const sheet = useSheetStore((s) => s.sheet);
  const assignments = usePermissionsStore((s) => s.assignments);
  const dynamicViews = usePermissionsStore((s) => s.dynamicViews);
  const store = usePermissionsStore();
  /**
   * Row lookup for the exposure counts below.
   *
   * ⚠ One map for every dynamic view, not a `find` per row. See the note at the
   * list itself — the naive version is quadratic and looks fine on eight rows.
   */
  const rowById = new Map<string, (typeof sheet.rows)[number]>(
    sheet.rows.map((r) => [r.id, r]),
  );

  return (
    <div style={{ height: "100%", overflow: "auto" }}>
      {/*
        ⚠ Not a dismissible toast, not a tooltip. The one claim this panel must
        never let an author make by accident is "I have restricted this", and the
        sentence has to be visible at the moment they write a rule.
      */}
      <div
        style={{
          margin: 10,
          padding: "8px 10px",
          border: "1px solid var(--warning, #f5b301)",
          borderRadius: 4,
          fontSize: 12,
          lineHeight: 1.5,
          color: "var(--text)",
        }}
      >
        {/*
          ⚠ **This banner said "nothing here is enforced yet" until 2026-07-30, and
          it was true when written.** The server now resolves these rules into a
          grant on every join. What has NOT changed is the other half of the
          sentence, and it is the half people act on: a programme that is not in a
          room has nothing evaluating anything, so the file is the whole file.
          Saying "enforced" flatly would be the more dangerous inaccuracy of the two.
        */}
        <strong>These rules are enforced by the SERVER, not by this app.</strong>{" "}
        Permission is evaluated per reader, per row, per column, when somebody joins
        this schedule's room — so they apply to people who connect, and to nobody
        else. <strong>A schedule with no room, or a copy of the file, carries no
        restrictions at all:</strong> anyone holding it has the whole thing.
      </div>

      <RoomSection />

      <MentionGrants />

      <ServerModel />

      <PublishedLinks />

      <div style={groupTitle}>Role assignments<SpecRef style="dot">§14.1</SpecRef></div>
      {assignments.length === 0 && (
        <div style={{ ...row, color: "var(--text-dim)" }}>None yet.</div>
      )}
      {assignments.map((a) => (
        <div key={a.id}>
        <div style={row}>
          <Select
            ariaLabel="Principal kind"
            value={a.principal.kind}
            onChange={(v) =>
              store.updateAssignment(a.id, {
                principal: { ...a.principal, kind: v as "user" | "group" },
              })
            }
            options={[
              { value: "user", label: "User" },
              { value: "group", label: "Group" },
            ]}
          />
          <input
            aria-label="Principal"
            value={a.principal.id}
            placeholder="name@example.com"
            onChange={(e) =>
              store.updateAssignment(a.id, { principal: { ...a.principal, id: e.target.value } })
            }
            style={{ ...field, flex: 1, minWidth: 0 }}
          />
          <Select
            ariaLabel="Role"
            value={a.role}
            onChange={(v) => store.updateAssignment(a.id, { role: v as Role })}
            options={ROLES.map((r) => ({ value: r, label: r }))}
          />
          <Select
            ariaLabel="Scope"
            value={a.scope}
            onChange={(v) => store.updateAssignment(a.id, { scope: v as Scope })}
            options={SCOPES.map((s) => ({ value: s, label: s }))}
          />
          <button onClick={() => store.removeAssignment(a.id)} aria-label="Remove assignment">
            ✕
          </button>
        </div>
          {/**
           * ⚠⚠ **A row with no principal is NOT SAVED, and has to say so.**
           * `AssignmentSchema` requires a principal of at least one character,
           * so a draft written to disk was silently dropped on the next load —
           * the user added an assignment, restarted, and it was simply gone.
           * `permissionsStore` now declines to write it; this is the other half,
           * because a rule the user cannot see is a rule that surprises them.
           *
           * ⚠ The row stays fully editable. Naming somebody saves it — there is
           * no separate confirm step to forget.
           *
           * ⚠⚠ **On its OWN LINE, not beside the controls.** Written inline
           * first and ✅ driven: at the rail's real width the four controls and
           * the ✕ already fill the row, and the notice was cut off mid-word.
           * A warning nobody can read is not a warning — and this panel is
           * "laid out for the rail's 220px floor" for exactly this reason.
           */}
          {!isSaveableAssignment(a) && (
            <div
              style={{
                ...row,
                paddingTop: 0,
                paddingBottom: 2,
                color: "var(--text-dim)",
                fontSize: 10,
              }}
            >
              Not saved until you name somebody.
            </div>
          )}
        </div>
      ))}
      <div style={row}>
        <button
          onClick={() =>
            store.addAssignment({
              principal: { kind: "user", id: "" },
              role: "viewer",
              scope: "sheet",
              objectId: "",
            })
          }
        >
          ＋ Add assignment
        </button>
      </div>

      <EffectiveRole />

      <div style={groupTitle}>Dynamic views<SpecRef style="dot">§14.2</SpecRef></div>
      <div style={{ ...row, color: "var(--text-dim)", display: "block", lineHeight: 1.5 }}>
        A filtered, column-restricted slice of this sheet. The recipient never
        sees the sheet, the other rows, the hidden columns, or each other.
      </div>
      {/*
        ⚠ Built ONCE, outside the map. `viewExposure` calls its predicate per
        ROW, and a `sheet.rows.find()` in there is a full scan per row — 160,000
        of them on a four-hundred-row programme with one view, per render, and
        again for every view. That is the shape HANDOFF records from the engine:
        "a full scan per node is invisible at demo size and quadratic at real
        size."
      */}
      {dynamicViews.map((v) => {
        // ⚠ Authoring aid only — never used to hide anything on this screen.
        // ⚠ The SAME matcher the grid uses (`arrange`). §14.4 says a shared
        // object exposes exactly what it names, so the count an author is shown
        // has to be produced by the code that decides membership everywhere
        // else — a second filter implementation here would put a different
        // number in front of the person deciding what to send.
        const exposure = viewExposure(sheet, v, (rowId) => {
          const r = rowById.get(rowId);
          return r ? matchesFilter(sheet, r, { filter: v.rows }) : false;
        });
        return (
          <div key={v.id} style={{ ...row, display: "block" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                aria-label="Dynamic view name"
                value={v.name}
                onChange={(e) => store.updateDynamicView(v.id, { name: e.target.value })}
                style={{ ...field, flex: 1, minWidth: 0 }}
              />
              <button onClick={() => store.removeDynamicView(v.id)} aria-label="Remove view">
                ✕
              </button>
            </div>
            {/*
              §14.2's substance: "only these six columns, and may edit only %
              Complete and Comment". A view you can name but not scope would be
              a share button with no share in it.

              ⚠ Two checkboxes per column, not one tri-state: "can see" and "can
              write" are different grants, and the second is meaningless without
              the first — which is why ticking Edit ticks Show with it.
            */}
            <div style={{ paddingTop: 6, display: "flex", flexWrap: "wrap", gap: 8 }}>
              {sheet.columns.map((col) => {
                const shown = v.columnIds.includes(col.id);
                const editable = v.editableColumnIds.includes(col.id);
                return (
                  <label
                    key={col.id}
                    style={{ display: "flex", gap: 4, alignItems: "center", opacity: shown ? 1 : 0.55 }}
                  >
                    <input
                      type="checkbox"
                      checked={shown}
                      aria-label={`Expose ${col.name}`}
                      onChange={(e) =>
                        store.updateDynamicView(v.id, {
                          columnIds: e.target.checked
                            ? [...v.columnIds, col.id]
                            : v.columnIds.filter((c) => c !== col.id),
                          // Un-exposing a column must drop its write grant too,
                          // or the view keeps an editable column nobody can see.
                          editableColumnIds: e.target.checked
                            ? v.editableColumnIds
                            : v.editableColumnIds.filter((c) => c !== col.id),
                        })
                      }
                    />
                    <span>{col.name}</span>
                    <input
                      type="checkbox"
                      checked={editable}
                      aria-label={`Allow editing ${col.name}`}
                      title="May edit"
                      onChange={(e) =>
                        store.updateDynamicView(v.id, {
                          editableColumnIds: e.target.checked
                            ? [...v.editableColumnIds, col.id]
                            : v.editableColumnIds.filter((c) => c !== col.id),
                          columnIds:
                            e.target.checked && !shown ? [...v.columnIds, col.id] : v.columnIds,
                        })
                      }
                    />
                    <span style={{ opacity: 0.7 }}>edit</span>
                  </label>
                );
              })}
            </div>

            <ViewRowFilter view={v} />
            <ShareControls view={v} />

            {/* §14.4 as a number, before it is sent rather than after. */}
            <div style={{ color: "var(--text-dim)", paddingTop: 4 }}>
              {`Exposes ${exposure.rows} of ${exposure.totalRows} rows · ${exposure.columns} of ${exposure.totalColumns} columns · ${exposure.editableColumns} editable`}
              {exposure.editableButHidden.length > 0 && (
                <span style={{ color: "var(--warning, #f5b301)" }}>
                  {` · ⚠ ${exposure.editableButHidden.length} editable column(s) not exposed`}
                </span>
              )}
            </div>
          </div>
        );
      })}
      <div style={row}>
        <button onClick={() => store.addDynamicView(`View ${dynamicViews.length + 1}`)}>
          ＋ Add dynamic view
        </button>
      </div>

      {/*
        ⚠ **This block goes stale silently, and has TWICE.** It claimed the row
        filter had no builder here after one landed, and claimed §14.3's published
        links were unbuilt while the section above was serving them. A "not built"
        list is the one piece of copy that rots by other work succeeding, so it is
        wrong in the direction that matters — it tells somebody a capability is
        missing when it is on the same screen. **Re-read it whenever anything on
        this panel ships.**
      */}
      <div style={groupTitle}>Not built</div>
      <div style={{ ...row, color: "var(--text-dim)", display: "block", lineHeight: 1.5 }}>
        A dynamic view's row filter is restricted here on purpose — equality and
        emptiness on text and dropdown columns only — because a shared filter is a
        permission and both sides have to evaluate it identically. ⚠ The ordinary
        view filter in the Views panel is wider and is not a permission. Groups as
        workspace objects, and seat and tenant administration, are still
        unbuilt. Free viewers and commenters are a licensing matter{specRef("§16.4")}.
        ⚠ Published links{specRef("§14.3")} are built and serve a frozen export, but
        MINTING one needs the server's admin token above, so today only an admin can
        publish — self-hosted has no other authentication (see{" "}
        <code>docs/hosting.md</code>{specRef("§4a")}).
      </div>
    </div>
  );
}
