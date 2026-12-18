import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { usePermissionsStore } from "../../state/permissionsStore";
import { Select } from "../../common/Select";
import { useSettingsStore } from "../../state/settingsStore";
import { useSecretsStore } from "../../state/secretsStore";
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
import { SpecRef } from "../specRef";

import { row, field, groupTitle } from "./permissionsPanelStyles";

const EMPTY_CALENDAR_FEEDS: NonNullable<ReturnType<typeof useSheetStore.getState>["sheet"]["calendarFeeds"]> = [];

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
export function ViewRowFilter({ view }: { view: DynamicView }) {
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
        <div key={i} style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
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
              style={{ ...field, flex: "1 1 90px", minWidth: 70 }}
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
export function ShareControls({ view }: { view: DynamicView }) {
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
export function PublishedLinks() {
  const adminToken = useSecretsStore((s) => s.apiKeys["collab.adminToken"] ?? "");
  const setKey = useSecretsStore((s) => s.setKey);
  const calendarFeeds = useSheetStore((s) => s.sheet.calendarFeeds) ?? EMPTY_CALENDAR_FEEDS;
  const [links, setLinks] = useState<PublishedLinkSummary[] | null>(null);
  const [minted, setMinted] = useState<string | null>(null);
  const [feedMinted, setFeedMinted] = useState<{ url?: string; webcalUrl?: string; note?: string } | null>(null);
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

  const publishFeed = async () => {
    const days = Number(expiresInDays);
    const r = (await conductor.dispatch("schedule.publishCalendarFeed", {
      ...(Number.isFinite(days) && days > 0 ? { expiresInDays: Math.floor(days) } : {}),
    })) as {
      ok: boolean;
      error?: string;
      result?: {
        error?: string;
        url?: string;
        webcalUrl?: string;
        note?: string;
        serverError?: string;
        events?: number;
      };
    };
    const failure = r.error ?? r.result?.error;
    if (failure) return setNote(failure);
    setNote(null);
    setFeedMinted({
      url: r.result?.url,
      webcalUrl: r.result?.webcalUrl,
      note: r.result?.serverError ?? r.result?.note,
    });
    if (r.result?.url) void refresh();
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
          Server admin or workspace-owner token (amw_…)
          <input
            type="password"
            value={adminToken}
            placeholder="Admin token or scoped amw_… owner token"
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
          <button type="button" onClick={() => void publishFeed()}>
            Publish calendar feed
          </button>
          <button type="button" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
        {feedMinted && (
          <div style={{ fontSize: 11, display: "grid", gap: 3 }}>
            {feedMinted.webcalUrl && (
              <>
                <strong>Calendar subscription URL (`webcal://`):</strong>
                <code style={{ userSelect: "all", wordBreak: "break-all" }}>{feedMinted.webcalUrl}</code>
              </>
            )}
            {feedMinted.note && (
              <span style={{ color: "var(--text-dim)" }}>
                Local enhanced ICS feed ready (server upload skipped: {feedMinted.note}).
              </span>
            )}
          </div>
        )}
        {calendarFeeds.length > 0 && (
          <div style={{ fontSize: 11, color: "var(--text-dim)", display: "grid", gap: 2 }}>
            {calendarFeeds.map((f) => (
              <div key={f.id} style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  Feed: <code style={{ userSelect: "all" }}>{f.webcalUrl}</code> ({f.eventCount} events)
                </span>
              </div>
            ))}
          </div>
        )}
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
        {links?.map((l) => {
          const expiresMs = l.expiresAt ? Date.parse(l.expiresAt) : NaN;
          const isExpired = Number.isFinite(expiresMs) && expiresMs < Date.now();
          const expiryLabel = !l.expiresAt
            ? "No expiry"
            : isExpired
              ? "Expired"
              : `Active · expires ${new Date(Number.isFinite(expiresMs) ? expiresMs : l.expiresAt).toLocaleDateString()}`;
          return (
            <div key={l.id} style={{ ...row, justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11, color: l.revoked ? "var(--text-dim)" : "var(--text)", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <code style={{ textDecoration: l.revoked ? "line-through" : "none" }}>{l.id}</code>
                {/* §14.3 — "listed with their access counts". */}
                <span>{l.accessCount} view{l.accessCount === 1 ? "" : "s"}</span>
                {l.hasPassword && <span>· password</span>}
                <span
                  data-link-expiry-badge={l.id}
                  style={{
                    fontSize: 10,
                    padding: "0 5px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    color: l.revoked || isExpired ? "var(--danger, #d24b4b)" : "var(--accent)",
                  }}
                >
                  {l.revoked ? "Revoked" : expiryLabel}
                </span>
              </span>
              {!l.revoked && (
                <button type="button" onClick={() => void revoke(l.id)}>
                  Revoke
                </button>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

