/**
 * Notifications — `spec.md` §13.5.
 *
 * The in-app centre, the first of §13.5's three channels. What you were told,
 * why, and what you are following.
 *
 * ⚠ **The banner is not decoration.** Two of §13.5's three channels do not exist:
 * email is a server obligation, and the digest has nowhere to be sent until one
 * does. A panel that showed the settings for both without saying so would be
 * §18.2's wired-to-nothing switch — this product has shipped one before and the
 * switch did exactly as much on as off.
 *
 * ⚠ **A held notification is shown, not hidden.** Being held is about the bell,
 * never about whether you are told: the centre is the channel that always
 * delivers, which is what makes deferring safe in the other two.
 */

import { useState } from "react";
import { useCommentsStore } from "../../state/commentsStore";
import { useCollabStore } from "../../state/collabStore";
import { useNotificationsStore } from "../../state/notificationsStore";
import { useRowCommentsDialogStore } from "../../state/rowCommentsDialogStore";
import { useSettingsStore } from "../../state/settingsStore";
import { scenariosSheet, useSheetStore } from "../../store/sheetStore";
import { conductor } from "../../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import type { RowId } from "../../model";
import { openPanel } from "../../model/viewSurfaces";
import { scenarioThreadOf } from "../../model/scenarioShare";
import { summarizeHeldDigest } from "../../engine/notificationDigest";
import {
  DIGEST_CADENCES,
  unreadCount,
  type DigestCadence,
  type HeldReason,
  type SubscriptionTarget,
} from "../../model/notification";
import { specRef } from "../../specRef";
import { useT } from "../../i18n";

const HELD_WORDING: Record<HeldReason, string> = {
  cap: "held — over your hourly limit, arriving in the digest",
  quietHours: "held — quiet hours, arriving in the digest",
  cadence: "held for the digest",
};

function describeTarget(t: SubscriptionTarget, rowName: (id: string) => string): string {
  switch (t.kind) {
    case "sheet":
      return "This schedule";
    case "row":
      return `Row — ${rowName(t.rowId)}`;
    case "view":
      return "A saved view";
    case "filter":
      return `A filter — ${t.filter.conditions.length} condition${t.filter.conditions.length === 1 ? "" : "s"}`;
  }
}

const btn: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 11,
  padding: "3px 8px",
};

export function NotificationsPanel() {
  const { tr } = useT();
  const notifications = useNotificationsStore((s) => s.notifications);
  const subscriptions = useNotificationsStore((s) => s.subscriptions);
  const markRead = useNotificationsStore((s) => s.markRead);
  const markAllRead = useNotificationsStore((s) => s.markAllRead);
  const subscribe = useNotificationsStore((s) => s.subscribe);
  const unsubscribe = useNotificationsStore((s) => s.unsubscribe);
  const setCadence = useNotificationsStore((s) => s.setCadence);
  const notificationsCfg = useSettingsStore((s) => s.settings.notifications);
  const cloudStreamStatus = useCollabStore((s) => s.cloudStreamStatus);
  const cloudProfile = useCollabStore((s) => s.cloudProfile);
  const cloudNotifications = useCollabStore((s) => s.cloudNotifications);
  const clearCloudNotifications = useCollabStore((s) => s.clearCloudNotifications);
  const digestDefault = notificationsCfg.digest;
  /** `null` until a programme with a durable identity has been hydrated. */
  const persistedFor = useNotificationsStore((s) => s.sheetId);
  const identity = useSettingsStore((s) => s.settings.collab.identity);
  const sheet = useSheetStore((s) => s.sheet);
  const scenariosOf = useSheetStore(scenariosSheet);
  const scenarioNames = new Map(scenariosOf.scenarios.map((x) => [x.id, x.name]));
  const comments = useCommentsStore((s) => s.comments);
  const [copiedDigest, setCopiedDigest] = useState(false);
  const [kindFilter, setKindFilter] = useState<"all" | "unread" | "mention" | "alert" | "workflow">("all");
  const [cloudFilter, setCloudFilter] = useState<"all" | "draft" | "signrequest" | "upload" | "other">("all");
  const [search, setSearch] = useState("");
  const [exportNote, setExportNote] = useState<string | null>(null);

  const rowName = (id: string) => {
    // A shared scenario's conversation (0.6.6) is not a row of this schedule, and says which scenario.
    const thread = scenarioThreadOf(id);
    if (thread) {
      const named = scenarioNames.get(thread.scenarioId);
      return `scenario ${named ? `“${named}”` : "conversation"}`;
    }
    const row = sheet.rows.find((r) => String(r.id) === id);
    return row ? String(row.cells?.["__name"] ?? "(unnamed row)") : "(row not in this sheet)";
  };

  const unread = unreadCount(notifications, identity || "");
  const mentionCount = notifications.filter((n) => n.kind === "mention").length;
  const alertCount = notifications.filter((n) => n.kind === "alert").length;
  const notifQuery = search.trim().toLowerCase();
  const pendingWorkflowRequests = (sheet.workflowRequests ?? []).filter((r) => {
    if (r.status !== "pending") return false;
    if (!notifQuery) return true;
    const hay = `${r.kind} ${r.message} ${rowName(String(r.rowId))}`.toLowerCase();
    return hay.includes(notifQuery);
  });
  const workflowCount = (sheet.workflowRequests ?? []).filter((r) => r.status === "pending").length;
  const digestSummary = summarizeHeldDigest({
    notifications,
    recipient: identity || "",
    cadence: digestDefault,
    quietHours: {
      enabled: notificationsCfg.quietHours,
      startMinute: notificationsCfg.quietStart,
      endMinute: notificationsCfg.quietEnd,
    },
    hourlyCap: notificationsCfg.hourlyCap,
  });
  const newestFirst = [...notifications].reverse();
  const filtered = newestFirst.filter((n) => {
    if (kindFilter === "unread" && n.read) return false;
    if (kindFilter === "mention" && n.kind !== "mention") return false;
    if (kindFilter === "alert" && n.kind !== "alert") return false;
    if (kindFilter === "workflow") return false;
    if (notifQuery) {
      const hay = `${n.cause} ${n.actor ?? ""} ${n.kind} ${n.rowId ? rowName(n.rowId) : ""}`.toLowerCase();
      if (!hay.includes(notifQuery)) return false;
    }
    return true;
  });
  const followingSheet = subscriptions.some((s) => s.target.kind === "sheet");

  const exportCsv = async () => {
    const r = await conductor.dispatch("notifications.exportCsv", {
      unreadOnly: kindFilter === "unread",
      kind: kindFilter === "mention" || kindFilter === "alert" ? kindFilter : "all",
      query: search.trim() || undefined,
    });
    const res = (r.ok ? r.result : { error: String(r.error) }) as { filename?: string; csv?: string; count?: number; error?: string };
    if (res.error || typeof res.csv !== "string") {
      setExportNote(res.error ?? "Could not export notifications.");
      return;
    }
    const written = await saveArtifact({
      defaultName: res.filename ?? "notifications.csv",
      data: res.csv,
      mime: "text/csv;charset=utf-8",
      format: ARTIFACT_FORMATS.csv,
      title: tr("Export notifications CSV"),
    });
    setExportNote(written ? `Exported ${res.count ?? 0} notification${res.count === 1 ? "" : "s"}.` : "Export cancelled.");
  };

  return (
    <div className="rail-panel-body">
      {/*
        ⚠ Names both gaps, and names them as SERVER obligations rather than as
        things nobody built. §13.5's email is not a missing function in this repo.
      */}
      <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 }}>
        <div>
          This centre is live. <strong>Email and automated digests are not</strong> — both need a
          server to send them, so held notifications wait here rather than arriving
          anywhere. Nothing is discarded.
        </div>
      </div>

      {persistedFor === null && (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 }}>
          <div>
            This schedule has not been opened from a file, so what you follow here
            lasts for <strong>this session only</strong>. Save it, then reopen it, and
            your subscriptions and read state are remembered.
          </div>
        </div>
      )}

      {(cloudStreamStatus === "live" || cloudNotifications.length > 0) && (() => {
        const categoryOf = (ev: string): "draft" | "signrequest" | "upload" | "other" => {
          if (ev.startsWith("draft.")) return "draft";
          if (ev.startsWith("signrequest.")) return "signrequest";
          if (ev.startsWith("upload.")) return "upload";
          return "other";
        };
        const visibleCloud = cloudNotifications.filter(
          (ev) => cloudFilter === "all" || categoryOf(ev.event) === cloudFilter,
        );
        return (
          <div className="rail-card" data-cloud-activity-feed style={{ display: "grid", gap: 6 }}>
            <div className="rail-card-head" style={{ gap: 4, flexWrap: "wrap" }}>
              <span>
                {tr("Cloud live feed")} ({cloudNotifications.length})
              </span>
              <button
                type="button"
                className="rail-btn"
                data-cloud-feed-clear
                disabled={cloudNotifications.length === 0}
                onClick={() => clearCloudNotifications()}
              >
                {tr("Clear")}
              </button>
            </div>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {(
                [
                  ["all", tr("All")],
                  ["draft", tr("Draft")],
                  ["signrequest", tr("Sign Requests")],
                  ["upload", tr("Uploads")],
                  ["other", tr("Other")],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className="rail-btn"
                  aria-pressed={cloudFilter === id}
                  onClick={() => setCloudFilter(id)}
                  style={
                    cloudFilter === id
                      ? { background: "var(--accent)", color: "var(--accent-fg)", borderColor: "var(--accent)" }
                      : undefined
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            {visibleCloud.length === 0 ? (
              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{tr("No live cloud events yet.")}</div>
            ) : (
              <div style={{ display: "grid", gap: 4, maxHeight: 180, overflowY: "auto" }}>
                {visibleCloud.map((ev, idx) => (
                  <div
                    key={ev.id ?? `${ev.event}-${idx}`}
                    style={{
                      display: "grid",
                      gap: 2,
                      padding: "4px 6px",
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      background: "var(--bg-app)",
                      fontSize: 11,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {ev.title || ev.event}
                      </strong>
                      <span style={{ fontSize: 9, color: "var(--text-dim)", flexShrink: 0 }}>{ev.event}</span>
                    </div>
                    {ev.body && (
                      <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{ev.body}</div>
                    )}
                    {ev.roomId && (
                      <div>
                        <button
                          type="button"
                          className="rail-btn"
                          onClick={() => void conductor.dispatch("collab.setRoom", { room: ev.roomId })}
                          style={{ fontSize: 10, padding: "1px 6px" }}
                        >
                          {tr("Open Room")}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {!identity && (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 }}>
          <div>
            You are not identified, so nothing can be addressed to you. Set{" "}
            <strong>Settings ▸ Collaboration ▸ Server ▸ Your identity</strong> — it is the
            name an @mention has to match.
          </div>
        </div>
      )}

      <div className="rail-card">
        <div className="rail-card-head" style={{ gap: 4, flexWrap: "wrap" }}>
          <span>
            {unread} unread{notifications.length !== unread ? ` of ${notifications.length}` : ""}
            {cloudStreamStatus === "live" && (
              <span
                data-cloud-notifications-status
                title={cloudProfile?.identity ? `${cloudProfile.identity}` : undefined}
                style={{
                  marginLeft: 6,
                  padding: "1px 6px",
                  borderRadius: 999,
                  fontSize: 9,
                  fontWeight: 700,
                  background: "#dcfce7",
                  color: "#14532d",
                }}
              >
                ● {tr("Cloud live")}
              </span>
            )}
          </span>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            <button
              type="button"
              className="rail-btn"
              data-notif-export-csv
              onClick={() => void exportCsv()}
            >
              {tr("Export CSV…")}
            </button>
            <button
              type="button"
              className="rail-btn"
              data-notif-mark-filtered-read
              disabled={filtered.every((n) => n.read)}
              onClick={() => {
                for (const n of filtered) {
                  if (!n.read) markRead(n.id, true);
                }
              }}
            >
              {tr("Mark filtered read")}
            </button>
            <button type="button" className="rail-btn" onClick={() => markAllRead()} disabled={unread === 0}>
              {tr("Mark all read")}
            </button>
          </div>
        </div>
        <input
          type="search"
          data-notif-search
          aria-label={tr("Search notifications")}
          placeholder={tr("Search notifications…")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rail-input"
          style={{ marginTop: 4 }}
        />
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
          {(
            [
              ["all", tr("All")],
              ["unread", unread > 0 ? `${tr("Unread")} (${unread})` : tr("Unread")],
              ["mention", mentionCount > 0 ? `${tr("Mentions")} (${mentionCount})` : tr("Mentions")],
              ["alert", alertCount > 0 ? `${tr("Schedule")} (${alertCount})` : tr("Schedule")],
              ["workflow", workflowCount > 0 ? `${tr("Workflow")} (${workflowCount})` : tr("Workflow")],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="rail-btn"
              data-notif-filter={key}
              aria-pressed={kindFilter === key}
              onClick={() => setKindFilter(key)}
              style={{
                borderColor: kindFilter === key ? "var(--accent)" : undefined,
                color: kindFilter === key ? "var(--accent)" : undefined,
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {exportNote && (
          <div role="status" aria-live="polite" style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 4 }}>
            {exportNote}
          </div>
        )}
      </div>

      <div className="rail-card" data-digest-preview>
        <div className="rail-card-head">
          <span>Digest &amp; Quiet Hours{specRef("§13.5", "dot")}</span>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              className="rail-btn"
              type="button"
              data-notif-quiet-toggle
              aria-pressed={notificationsCfg.quietHours}
              onClick={() =>
                useSettingsStore.getState().update((s) => ({
                  ...s,
                  notifications: { ...s.notifications, quietHours: !notificationsCfg.quietHours },
                }))
              }
              style={{
                borderColor: notificationsCfg.quietHours ? "var(--accent)" : undefined,
                color: notificationsCfg.quietHours ? "var(--accent)" : undefined,
              }}
            >
              {notificationsCfg.quietHours ? tr("Quiet hours: On") : tr("Quiet hours")}
            </button>
            <button
              className="rail-btn"
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(digestSummary.plainText).catch(() => {});
                setCopiedDigest(true);
                setTimeout(() => setCopiedDigest(false), 1800);
              }}
            >
              {copiedDigest ? tr("Copied digest") : tr("Copy digest summary")}
            </button>
          </div>
        </div>
        <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
          <div>
            Cadence: <strong style={{ color: "var(--text)" }}>{digestSummary.cadence}</strong> · Cap:{" "}
            <strong style={{ color: "var(--text)" }}>{digestSummary.hourlyCap}/hr</strong>
          </div>
          <div>
            Quiet hours: <strong style={{ color: "var(--text)" }}>{digestSummary.quietHoursText}</strong>
          </div>
          <div>
            Held for digest:{" "}
            <strong style={{ color: "var(--text)" }}>{digestSummary.heldCount}</strong>
            {digestSummary.heldCount > 0 &&
              ` (cadence ${digestSummary.byReason.cadence}, quiet ${digestSummary.byReason.quietHours}, cap ${digestSummary.byReason.cap})`}
          </div>
        </div>
      </div>

      {(kindFilter === "all" || kindFilter === "workflow") && pendingWorkflowRequests.length > 0 && (
        <div className="rail-card" data-notif-workflow-list>
          <div className="rail-card-head">
            <span>{tr("Pending workflow requests")} ({pendingWorkflowRequests.length})</span>
            <button className="rail-btn" type="button" onClick={() => openPanel("automation")}>
              {tr("Open")}
            </button>
          </div>
          {pendingWorkflowRequests.slice(0, 6).map((req) => (
            <div key={req.id} style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 4, lineHeight: 1.4 }}>
              <strong style={{ color: "var(--text)" }}>{req.kind}</strong> · {rowName(String(req.rowId))} — {req.message}
            </div>
          ))}
        </div>
      )}

      {notifications.length === 0 && kindFilter !== "workflow" && (
        <div style={{ padding: 16, color: "var(--text-dim)", fontSize: 11, lineHeight: 1.6 }}>
          {/*
            ⚠ This said "working alone, it stays empty, and that is correct rather
            than broken" — written the morning §13.5 landed and made FALSE the same
            afternoon, when §5.3's alerts began filling it with no room at all.
            The exact pattern this repo keeps finding: a claim that was true when
            written and that nothing re-derives.
          */}
          Nothing yet. Schedule alerts{specRef("§5.3")} appear here on their own — a row going
          critical, slipping past its baseline, or being pushed by a predecessor —
          as soon as the schedule has a <strong>data date</strong> and you have set
          an identity. Comments and @mentions need a room
          (<strong>Tools ▸ Connect to the room</strong>); you are never notified about your own
          edits either way.
        </div>
      )}

      {(kindFilter === "workflow" ? pendingWorkflowRequests.length === 0 : notifications.length > 0 && filtered.length === 0) && (
        <div style={{ padding: 14, color: "var(--text-dim)", fontSize: 11 }}>
          {kindFilter === "mention"
            ? tr("No @mention notifications.")
            : kindFilter === "alert"
              ? tr("No schedule alerts.")
              : kindFilter === "workflow"
                ? tr("No pending workflow requests.")
                : tr("No unread notifications.")}
        </div>
      )}

      {filtered.map((n) => (
        <div
          key={n.id}
          style={{
            padding: "8px 12px",
            borderBottom: "1px solid var(--border)",
            borderInlineStart: n.read ? "2px solid transparent" : "2px solid var(--accent)",
            background: n.read ? "transparent" : "var(--bg-panel)",
          }}
        >
          <div style={{ color: "var(--text)", lineHeight: 1.5 }}>
            {/*
              ⚠ §5.3's alerts carry no actor — nobody caused a recalculation — so
              without a marker they read as something a colleague did. The badge
              says which kind of fact this is before the sentence does.
            */}
            {n.kind === "alert" && (
              <span
                style={{
                  fontSize: 9,
                  textTransform: "uppercase",
                  letterSpacing: 0.6,
                  color: "var(--warning, #f5b301)",
                  marginRight: 6,
                }}
              >
                schedule
              </span>
            )}
            {n.cause}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "baseline", marginTop: 3 }}>
            <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
              {/* ⚠ An alert's cause already names the row, so repeating it here
                  would say the same thing twice on one line. */}
              {n.kind === "alert" ? "from the schedule" : n.rowId ? rowName(n.rowId) : "sheet conversation"}
            </span>
            {n.heldFor && (
              <span style={{ fontSize: 10, color: "var(--text-dim)", fontStyle: "italic" }}>
                {HELD_WORDING[n.heldFor]}
              </span>
            )}
            <span style={{ flex: 1 }} />
            {n.rowId && !scenarioThreadOf(n.rowId) && sheet.rows.some((r) => String(r.id) === n.rowId) && (
              <button
                type="button"
                data-notif-jump={n.id}
                style={{ ...btn, fontSize: 10 }}
                onClick={() => {
                  useSheetStore.getState().select(n.rowId as RowId, sheet.columns[0]?.id ?? null);
                  if (n.kind !== "alert") {
                    useRowCommentsDialogStore.getState().openForRow(n.rowId!);
                  }
                  if (!n.read) markRead(n.id, true);
                }}
              >
                {tr("Jump")}
              </button>
            )}
            <button type="button" style={{ ...btn, fontSize: 10 }} onClick={() => markRead(n.id, !n.read)}>
              {n.read ? "Unread" : "Read"}
            </button>
          </div>
        </div>
      ))}

      <div style={{ padding: "10px 12px", borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)", marginTop: 12 }}>
        <div style={{ color: "var(--text)", marginBottom: 2 }}>Following</div>
        {/*
          ⚠ Being in a thread already subscribes you (§13.5's implicit rule), so
          this list is deliberately not the whole answer — saying otherwise would
          have somebody unfollow everything and still be notified.
        */}
        <div style={{ fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
          You are also notified about any thread you have spoken in, and about every
          @mention, whether or not you follow anything below.
        </div>
      </div>

      {subscriptions.length === 0 && (
        <div style={{ padding: "8px 12px", color: "var(--text-dim)", fontSize: 11 }}>
          Following nothing explicitly.
        </div>
      )}

      {subscriptions.map((s) => (
        <div key={s.id} style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)", display: "flex", gap: 8, alignItems: "baseline" }}>
          <span style={{ color: "var(--text)" }}>{describeTarget(s.target, rowName)}</span>
          <span style={{ flex: 1 }} />
          {/*
            §13.5's "per user with per-sheet overrides". ⚠ The model and
            `notifications.follow` have taken a cadence since they were written,
            and until this control existed it was settable by an agent and by
            nothing a person could click — invariant 9's converse, which this
            repo has shipped more than once.

            ⚠ "" is INHERIT, and is a real option rather than the absence of one:
            `null` means "whatever I have set generally" and is not `off`, so a
            person must be able to get back to it after choosing a cadence.
          */}
          <select
            aria-label={`Digest for ${describeTarget(s.target, rowName)}`}
            value={s.cadence ?? ""}
            onChange={(e) => setCadence(s.id, e.target.value === "" ? null : (e.target.value as DigestCadence))}
            style={{
              background: "var(--bg-panel)",
              border: "1px solid var(--border)",
              borderRadius: 3,
              color: s.cadence === null ? "var(--text-dim)" : "var(--text)",
              font: "inherit",
              fontSize: 10,
              padding: "1px 3px",
            }}
          >
            <option value="">inherit ({digestDefault})</option>
            {DIGEST_CADENCES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button type="button" style={{ ...btn, fontSize: 10 }} onClick={() => unsubscribe(s.id)} aria-label="Unfollow">
            ✕
          </button>
        </div>
      ))}

      <div style={{ padding: "8px 12px" }}>
        <button type="button" style={btn} onClick={() => subscribe({ kind: "sheet" })} disabled={followingSheet}>
          {followingSheet ? "Following this schedule" : "Follow this schedule"}
        </button>
      </div>

      <div style={{ padding: "0 12px 16px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
        {comments.length === 0
          ? "No comments on this schedule yet — comments and @mentions are what this centre reports."
          : `${comments.length} comment${comments.length === 1 ? "" : "s"} on this schedule.`}
      </div>
    </div>
  );
}
