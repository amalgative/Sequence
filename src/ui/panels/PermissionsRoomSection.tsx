import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { usePermissionsStore } from "../../state/permissionsStore";
import { useCollabStore } from "../../state/collabStore";
import { useSecretsStore } from "../../state/secretsStore";
import { askConsent } from "../consent";
import { conductor } from "../../conductor/actions";
import { SpecRef } from "../specRef";
import { isCloudOrgOwner, summarizeCloudCapabilities, type CloudCapabilitiesMap } from "../../model/cloudCapabilities";
import { buildResourceOpenUrl } from "../../state/authCallback";
import { buildQrInviteCardSvg } from "../../output/qrInviteCard";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { Dialog } from "../../common/Dialog";
import { useT } from "../../i18n";

import { row, field, groupTitle } from "./permissionsPanelStyles";

interface CloudOrgSummary {
  id: string;
  name: string;
  plan?: string;
  defaultRole?: string;
}

interface ServerDiscoverySummary {
  version: string;
  license?: string;
  serverSchema: string | null;
  clientSchema: string;
  schemaCompatible: boolean;
  oidcStartUrl: string | null;
  loginUrl?: string | null;
  auth?: { mode: string; emailEnabled: boolean; oidcEnabled: boolean };
  capabilities?: CloudCapabilitiesMap;
  deepLinks?: { enabled: boolean; openPath?: string; scheme?: string } | null;
  services?: Partial<Record<string, boolean>>;
}

interface SessionSummary {
  id?: string;
  provider?: string;
  lastSeen?: number;
  current?: boolean;
}

interface DiscoveredRoom {
  roomId: string;
  sheetIds: string[];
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
export function RoomSection() {
  const { tr } = useT();
  const roomId = useSheetStore((s) => s.sheet.roomId);
  const sheetName = useSheetStore((s) => s.sheet.name);
  const status = useCollabStore((s) => s.status);
  const serverUrl = useCollabStore((s) => s.serverUrl);
  const collabServerInfo = useCollabStore((s) => s.serverInfo);
  const cloudProfile = useCollabStore((s) => s.cloudProfile);
  const cloudProjects = useCollabStore((s) => s.cloudProjects);
  const peers = useCollabStore((s) => s.peers);
  const pending = useCollabStore((s) => s.pendingCount);
  const sessionToken = useSecretsStore((s) => s.apiKeys["collab.sessionToken"] ?? "");
  const sessionEmail = useSecretsStore((s) => s.apiKeys["collab.sessionEmail"] ?? "");
  const setKey = useSecretsStore((s) => s.setKey);
  const [note, setNote] = useState<string | null>(null);
  const [serverInfo, setServerInfo] = useState<ServerDiscoverySummary | null>(null);
  const [rooms, setRooms] = useState<DiscoveredRoom[] | null>(null);
  const [emailDraft, setEmailDraft] = useState(sessionEmail);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [tokenPaste, setTokenPaste] = useState("");
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [cloudOrg, setCloudOrg] = useState<CloudOrgSummary | null>(null);
  const [orgNameDraft, setOrgNameDraft] = useState("");
  const [newProjectName, setNewProjectName] = useState("");
  const [billingLink, setBillingLink] = useState<{ label: string; url: string } | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  const loadCloudOrg = async () => {
    const r = (await conductor.dispatch("collab.cloudOrg", {})) as {
      result?: { error?: string; org?: CloudOrgSummary };
    };
    if (r.result?.error) return setNote(r.result.error);
    if (r.result?.org) {
      setCloudOrg(r.result.org);
      setOrgNameDraft(r.result.org.name);
      setNote(null);
    }
  };

  const renameCloudOrg = async () => {
    const name = orgNameDraft.trim();
    if (!name) return;
    const r = (await conductor.dispatch("collab.cloudUpdateOrg", { name })) as {
      result?: { error?: string; org?: CloudOrgSummary };
    };
    if (r.result?.error) return setNote(r.result.error);
    if (r.result?.org) {
      setCloudOrg(r.result.org);
      setOrgNameDraft(r.result.org.name);
      setNote(`Renamed organization to "${r.result.org.name}".`);
    }
  };

  const deleteOrgProject = async (projectId: string, projectName: string) => {
    if (askConsent("confirm", `Delete cloud project "${projectName}"`) === null) return;
    const r = (await conductor.dispatch("collab.cloudDeleteProject", { projectId })) as {
      result?: { error?: string; deleted?: boolean };
    };
    if (r.result?.error) return setNote(r.result.error);
    setNote(`Deleted cloud project "${projectName}".`);
  };

  const createOrgProject = async () => {
    const name = newProjectName.trim();
    if (!name) return;
    const r = (await conductor.dispatch("collab.cloudCreateProject", { name })) as {
      result?: { error?: string; project?: { name: string } };
    };
    if (r.result?.error) return setNote(r.result.error);
    setNewProjectName("");
    setNote(`Created cloud project "${r.result?.project?.name ?? name}".`);
  };

  const openBilling = async (action: "collab.cloudBillingPortal" | "collab.cloudBillingCheckout", label: string) => {
    const r = (await conductor.dispatch(action, {})) as {
      result?: { error?: string; url?: string };
    };
    if (r.result?.error) return setNote(r.result.error);
    if (r.result?.url) {
      setBillingLink({ label, url: r.result.url });
      setNote(null);
    }
  };

  const dispatch = async (action: string, params: unknown = {}) => {
    const r = (await conductor.dispatch(action, params)) as { result?: { error?: string } };
    // ⚠ The action's own refusal text, verbatim. It says WHY — "No server address is
    // set (Settings ▸ Collaboration)" — and rewording it here would be a second
    // place to keep in step with the reasons.
    setNote(r.result?.error ?? null);
    return r;
  };

  const inspectServer = async () => {
    const r = (await conductor.dispatch("collab.serverInfo", {})) as {
      result?: ServerDiscoverySummary & { error?: string };
    };
    if (r.result?.error) return setNote(r.result.error);
    setNote(null);
    if (r.result) setServerInfo(r.result);
  };

  const discoverRooms = async () => {
    const r = (await conductor.dispatch("collab.listRooms", {})) as {
      result?: { error?: string; sheets?: DiscoveredRoom[] };
    };
    if (r.result?.error) return setNote(r.result.error);
    setNote(null);
    setRooms(r.result?.sheets ?? []);
  };

  const loadSessions = async () => {
    const r = (await conductor.dispatch("collab.listSessions", {})) as {
      result?: { error?: string; sessions?: SessionSummary[] };
    };
    if (r.result?.error) return setNote(r.result.error);
    setNote(null);
    setSessions(r.result?.sessions ?? []);
  };

  const signOutOthers = async () => {
    const r = (await conductor.dispatch("collab.logoutOthers", {})) as {
      result?: { error?: string; revoked?: number };
    };
    if (r.result?.error) return setNote(r.result.error);
    setNote(`Signed out ${r.result?.revoked ?? 0} other session(s).`);
    void loadSessions();
  };

  const startOtp = async () => {
    const r = (await conductor.dispatch("collab.emailStart", { email: emailDraft })) as {
      result?: { error?: string; challengeId?: string };
    };
    if (r.result?.error) return setNote(r.result.error);
    setNote("Verification code sent — check your inbox.");
    setChallengeId(r.result?.challengeId ?? null);
  };

  const verifyOtp = async () => {
    if (!challengeId) return;
    const r = (await conductor.dispatch("collab.emailVerify", {
      challengeId,
      email: emailDraft,
      code: otpCode,
    })) as { result?: { error?: string; identity?: string } };
    if (r.result?.error) return setNote(r.result.error);
    setChallengeId(null);
    setOtpCode("");
    setNote(`Signed in as ${r.result?.identity ?? emailDraft} (vouched session).`);
  };

  return (
    <>
      <div style={groupTitle}>{tr("Room")}<SpecRef style="dot">§13.3</SpecRef></div>
      <div style={{ ...row, flexDirection: "column", alignItems: "stretch", gap: 6 }}>
        {roomId ? (
          <div style={{ fontSize: 12, color: "var(--text)", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ color: "var(--text-dim)" }}>{tr("Room")} </span>
            <code style={{ userSelect: "all" }}>{roomId}</code>
            <button
              type="button"
              data-room-copy-invite
              onClick={() => {
                const invite = serverUrl ? `${serverUrl} · Room ${roomId}` : roomId;
                void navigator.clipboard
                  ?.writeText(invite)
                  .then(() => setNote("Copied room invite."))
                  .catch(() => setNote(`Room ID: ${roomId}`));
              }}
              style={{ fontSize: 10, padding: "1px 6px" }}
            >
              {tr("Copy invite")}
            </button>
            <button
              type="button"
              data-room-copy-deeplink
              onClick={() => {
                const links = buildResourceOpenUrl(
                  serverUrl,
                  { kind: "sequence_room", id: roomId, label: sheetName },
                  serverInfo?.deepLinks ?? collabServerInfo?.deepLinks,
                );
                const toCopy = links.webOpenUrl ?? links.openUrl;
                void navigator.clipboard
                  ?.writeText(toCopy)
                  .then(() => setNote("Copied cross-app deep link."))
                  .catch(() => setNote(toCopy));
              }}
              style={{ fontSize: 10, padding: "1px 6px" }}
            >
              {tr("Copy deep link")}
            </button>
            <button
              type="button"
              data-room-qr-invite
              onClick={() => setQrOpen(true)}
              style={{ fontSize: 10, padding: "1px 6px" }}
            >
              {tr("QR Invite…")}
            </button>
            {qrOpen && (() => {
              const links = buildResourceOpenUrl(
                serverUrl,
                { kind: "sequence_room", id: roomId, label: sheetName },
                serverInfo?.deepLinks ?? collabServerInfo?.deepLinks,
              );
              const targetUrl = links.webOpenUrl ?? links.openUrl;
              const qr = buildQrInviteCardSvg({
                url: targetUrl,
                title: sheetName || "Amalgative Sequence Room",
                subtitle: "Scan to join room",
              });
              return (
                <Dialog
                  title={tr("QR Invite")}
                  confirmLabel={tr("Close")}
                  onConfirm={() => setQrOpen(false)}
                  onCancel={() => setQrOpen(false)}
                >
                  <div data-room-qr-dialog style={{ display: "grid", gap: 10, justifyItems: "center" }}>
                    {"error" in qr ? (
                      <div style={{ fontSize: 12, color: "var(--danger)" }}>{qr.error}</div>
                    ) : (
                      <>
                        <div
                          dangerouslySetInnerHTML={{ __html: qr.svg }}
                          style={{ maxWidth: "100%", overflow: "hidden", borderRadius: 12 }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const defaultName = `${(sheetName || "room").replace(/[^\w-]+/g, "_")}-invite-qr.svg`;
                            void saveArtifact({
                              defaultName,
                              data: qr.svg,
                              mime: "image/svg+xml;charset=utf-8",
                              format: ARTIFACT_FORMATS.svg,
                              title: tr("Download SVG"),
                            }).catch((err: unknown) => {
                              setNote(err instanceof Error ? err.message : String(err));
                            });
                          }}
                        >
                          {tr("Download SVG")}
                        </button>
                      </>
                    )}
                  </div>
                </Dialog>
              );
            })()}
          </div>
        ) : (
          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
            This schedule is not in a room. Nothing below applies to anyone.
          </div>
        )}
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {!roomId && (
            <button type="button" onClick={() => void dispatch("collab.createRoom")}>
              {tr("Start a room")}
            </button>
          )}
          {roomId && status === "idle" && (
            <button type="button" onClick={() => void dispatch("collab.connect")}>
              {tr("Connect")}
            </button>
          )}
          {status !== "idle" && (
            <button type="button" onClick={() => void dispatch("collab.disconnect")}>
              {tr("Leave")}
            </button>
          )}
          <button type="button" onClick={() => void inspectServer()}>
            {tr("Check server")}
          </button>
          <button type="button" onClick={() => void discoverRooms()}>
            {tr("Discover rooms")}
          </button>
          <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
            {status === "idle"
              ? tr("Not connected")
              : status === "live"
                ? `Connected · ${peers.length} other${peers.length === 1 ? "" : "s"} here`
                : `Connection: ${status}`}
            {pending > 0 ? ` · ${pending} edits waiting to send` : ""}
          </span>
        </div>

        {serverInfo && (
          <div style={{ fontSize: 11, color: "var(--text-dim)", padding: "4px 6px", border: "1px solid var(--border)", borderRadius: 3 }}>
            <div>
              Server v{serverInfo.version} ({serverInfo.license ?? "Apache-2.0"}) · Sequence schema{" "}
              {serverInfo.serverSchema ?? "legacy"}
              {!serverInfo.schemaCompatible ? " ⚠ major mismatch" : ""} · Auth: {serverInfo.auth?.mode ?? "off"}
            </div>
            {(() => {
              const cloud = summarizeCloudCapabilities(serverInfo.capabilities);
              return (
                <div data-testid="server-cloud-capabilities" style={{ marginTop: 2 }}>
                  {cloud.enabled
                    ? `Cloud capabilities: ${cloud.features.join(" · ")}`
                    : "Self-hosted core · no cloud extensions reported"}
                </div>
              );
            })()}
            {serverInfo.deepLinks?.enabled && (
              <div data-testid="server-deep-links" style={{ marginTop: 2 }}>
                Deep links: {serverInfo.deepLinks.scheme ?? "amalgative://open"} · {serverInfo.deepLinks.openPath ?? "/open/resource"}
              </div>
            )}
            {serverInfo.services?.sequence === false && (
              <div
                data-testid="server-service-disabled-sequence"
                style={{ marginTop: 3, color: "var(--danger, #d24b4b)", fontWeight: 600 }}
              >
                ⚠ Sequence service is disabled on this server (re-enable it in /admin ▸ Services).
              </div>
            )}
            {(() => {
              const svcs = serverInfo.services;
              if (!svcs) return null;
              const off: string[] = [];
              if (svcs.record === false) off.push("Record");
              if (svcs.mailDav === false) off.push("CalDAV/CardDAV");
              if (svcs.mcp === false) off.push("Remote MCP");
              if (off.length === 0) return null;
              return (
                <div data-testid="server-disabled-services" style={{ marginTop: 2, color: "var(--warn, #d97706)" }}>
                  Disabled on server: {off.join(" · ")} (/admin ▸ Services)
                </div>
              );
            })()}
          </div>
        )}

        {(sessionToken || serverInfo?.auth?.emailEnabled || serverInfo?.auth?.oidcEnabled) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "6px", border: "1px solid var(--border)", borderRadius: 3 }}>
            {sessionToken ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap", fontSize: 11 }}>
                  <span style={{ color: "var(--accent)" }}>
                    Signed in{sessionEmail ? ` as ${sessionEmail}` : ""} (vouched ams_…)
                  </span>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    <button type="button" onClick={() => void loadSessions()}>
                      {tr("Sessions")}
                    </button>
                    <button type="button" onClick={() => void signOutOthers()}>
                      {tr("Sign out others")}
                    </button>
                    <button type="button" onClick={() => { setSessions(null); void dispatch("collab.logout"); }}>
                      {tr("Sign out")}
                    </button>
                  </div>
                </div>
                {sessions && (
                  <div style={{ fontSize: 10, color: "var(--text-dim)", display: "flex", flexDirection: "column", gap: 2 }}>
                    {sessions.length === 0 ? (
                      <span>No active sessions returned.</span>
                    ) : (
                      sessions.map((s, idx) => (
                        <span key={s.id ?? idx}>
                          {s.current ? "This device" : "Other device"} · {s.provider ?? "auth"}
                          {s.lastSeen ? ` · ${new Date(s.lastSeen).toLocaleString()}` : ""}
                        </span>
                      ))
                    )}
                  </div>
                )}
                <div
                  data-cloud-org-section
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    marginTop: 4,
                    paddingTop: 6,
                    borderTop: "1px solid var(--border)",
                    fontSize: 11,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 600 }}>
                      {tr("Cloud Organization & Billing")}
                      {(isCloudOrgOwner(cloudProfile) || cloudOrg?.defaultRole === "owner") && (
                        <span
                          style={{
                            marginInlineStart: 6,
                            fontSize: 9,
                            padding: "1px 5px",
                            borderRadius: 999,
                            border: "1px solid var(--accent)",
                            color: "var(--accent)",
                          }}
                        >
                          {tr("Owner")}
                        </span>
                      )}
                    </span>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                      <button type="button" data-cloud-load-org onClick={() => void loadCloudOrg()} style={{ fontSize: 10, padding: "1px 6px" }}>
                        {tr("Load Org")}
                      </button>
                      <button type="button" data-cloud-billing-portal onClick={() => void openBilling("collab.cloudBillingPortal", "Billing Portal")} style={{ fontSize: 10, padding: "1px 6px" }}>
                        {tr("Billing Portal")}
                      </button>
                      <button type="button" data-cloud-billing-checkout onClick={() => void openBilling("collab.cloudBillingCheckout", "Upgrade / Checkout")} style={{ fontSize: 10, padding: "1px 6px" }}>
                        {tr("Upgrade / Checkout")}
                      </button>
                    </div>
                  </div>
                  {cloudOrg && (
                    <div style={{ display: "grid", gap: 4 }}>
                      <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                        {cloudOrg.name}
                        {cloudOrg.plan ? ` · ${cloudOrg.plan}` : ""}
                        {cloudOrg.defaultRole ? ` · role: ${cloudOrg.defaultRole}` : ""}
                      </div>
                      <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                        <input
                          type="text"
                          value={orgNameDraft}
                          onChange={(e) => setOrgNameDraft(e.target.value)}
                          placeholder={tr("Organization name")}
                          aria-label={tr("Organization name")}
                          style={{ ...field, flex: "1 1 140px", fontSize: 11 }}
                        />
                        <button
                          type="button"
                          data-cloud-rename-org
                          disabled={!orgNameDraft.trim() || orgNameDraft.trim() === cloudOrg.name}
                          onClick={() => void renameCloudOrg()}
                          style={{ fontSize: 10, padding: "2px 8px" }}
                        >
                          {tr("Rename")}
                        </button>
                      </div>
                    </div>
                  )}
                  <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                    <input
                      type="text"
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder={tr("New cloud project")}
                      aria-label={tr("New cloud project")}
                      style={{ ...field, flex: "1 1 140px", fontSize: 11 }}
                    />
                    <button
                      type="button"
                      data-cloud-create-project
                      disabled={!newProjectName.trim()}
                      onClick={() => void createOrgProject()}
                      style={{ fontSize: 10, padding: "2px 8px" }}
                    >
                      {tr("Create")}
                    </button>
                  </div>
                  {cloudProjects.length > 0 && (
                    <div style={{ display: "grid", gap: 3, marginTop: 2 }}>
                      {cloudProjects.map((cp) => (
                        <div
                          key={cp.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 6,
                            fontSize: 10,
                          }}
                        >
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {cp.name}
                          </span>
                          <span style={{ display: "inline-flex", gap: 4, flexShrink: 0 }}>
                            {cp.roomId && (
                              <button
                                type="button"
                                onClick={() => void dispatch("collab.setRoom", { room: cp.roomId })}
                                style={{ fontSize: 10, padding: "1px 6px" }}
                              >
                                {tr("Join Room")}
                              </button>
                            )}
                            <button
                              type="button"
                              data-cloud-delete-project={cp.id}
                              onClick={() => void deleteOrgProject(cp.id, cp.name)}
                              style={{ fontSize: 10, padding: "1px 6px" }}
                            >
                              {tr("Delete")}
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {billingLink && (
                    <a
                      href={billingLink.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: 10, color: "var(--accent)" }}
                    >
                      {tr("Open")} {billingLink.label} ↗
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <>
                {(serverInfo?.loginUrl && (serverInfo.auth?.emailEnabled || serverInfo.auth?.oidcEnabled)) && (
                  <div style={{ fontSize: 11 }}>
                    <a href={serverInfo.loginUrl} target="_blank" rel="noopener noreferrer">
                      Sign in in browser…
                    </a>
                  </div>
                )}
                {serverInfo?.auth?.emailEnabled && (
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                    <input
                      type="email"
                      value={emailDraft}
                      placeholder="Email for 6-digit sign-in code…"
                      onChange={(e) => setEmailDraft(e.target.value)}
                      style={{ ...field, flex: "1 1 150px" }}
                      aria-label="Sign-in email"
                    />
                    <button type="button" onClick={() => void startOtp()}>
                      Send code
                    </button>
                    {challengeId && (
                      <>
                        <input
                          type="text"
                          value={otpCode}
                          placeholder="6-digit code"
                          onChange={(e) => setOtpCode(e.target.value)}
                          style={{ ...field, width: 92 }}
                          aria-label="Email OTP code"
                        />
                        <button type="button" onClick={() => void verifyOtp()}>
                          Verify
                        </button>
                      </>
                    )}
                  </div>
                )}
                {serverInfo?.auth?.oidcEnabled && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 11 }}>
                    {serverInfo.oidcStartUrl && (
                      <a href={serverInfo.oidcStartUrl} target="_blank" rel="noopener noreferrer">
                        Sign in with SSO
                      </a>
                    )}
                    <input
                      type="password"
                      value={tokenPaste}
                      placeholder="Paste ams_… token…"
                      onChange={(e) => setTokenPaste(e.target.value)}
                      style={{ ...field, flex: "1 1 130px" }}
                      aria-label="Paste session token"
                    />
                    <button
                      type="button"
                      disabled={!tokenPaste.trim()}
                      onClick={() => {
                        setKey("collab.sessionToken", tokenPaste.trim());
                        setTokenPaste("");
                        setNote("Vouched session token saved locally.");
                      }}
                    >
                      Save token
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {rooms && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11 }}>
            {rooms.length === 0 ? (
              <span style={{ color: "var(--text-dim)" }}>No persisted rooms found on server.</span>
            ) : (
              rooms.map((rm) => (
                <div key={rm.roomId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <code>
                    {rm.roomId} ({rm.sheetIds.length} sheet{rm.sheetIds.length === 1 ? "" : "s"})
                  </code>
                  <button type="button" onClick={() => void dispatch("collab.setRoom", { room: rm.roomId })}>
                    Use
                  </button>
                </div>
              ))
            )}
          </div>
        )}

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
  const { tr } = useT();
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
            {tr("Send to the server…")}
          </button>
          <button type="button" onClick={() => void check()} disabled={busy}>
            {tr("What is it enforcing?")}
          </button>
        </div>
        {note && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{note}</div>}
      </div>
    </>
  );
}
