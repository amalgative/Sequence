import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { usePermissionsStore } from "../../state/permissionsStore";
import { useCollabStore } from "../../state/collabStore";
import { askConsent } from "../consent";
import { conductor } from "../../conductor/actions";
import { SpecRef } from "../specRef";

import { row, groupTitle } from "./permissionsPanelStyles";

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
export function RoomSection() {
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
export function ServerModel() {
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
