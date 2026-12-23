import { useState } from "react";
import { conductor } from "../conductor/actions";
import { useRecentFilesStore } from "../state/recentFilesStore";
import { useTemplateDialogStore } from "../state/templateDialogStore";
import { useStudioModeStore } from "../state/studioModeStore";
import { useUpdaterStore } from "../state/updaterStore";
import { useCollabStore } from "../state/collabStore";
import { isSafeExternalLinkUrl } from "../state/authCallback";
import { scanLanServers } from "../ipc/commands";
import { discoverLanServers, type DiscoveredServer } from "../state/lanDiscovery";
import type { CloudProjectLink } from "../sync/cloudClient";
import { usePwaInstallStore } from "../platform/pwaInstall";
import { openPanel } from "../model/viewSurfaces";
import { startScreenUpdateLabel } from "./startScreenUpdateOffer";
import { showUpdatePanel } from "./updatePanelSurface";
import { VERSION } from "../version";
import { LANGUAGE_OPTIONS, useT } from "../i18n";

/**
 * What the window shows with NO DOCUMENT OPEN.
 *
 * ⛔⛔ **THE WORKED EXAMPLE USED TO BE THE STARTUP STATE** — every launch opened a programme nobody
 * asked for, and closing a document dropped you back into it. Decided 2026-09-14: remove the default
 * schedule and show New / Open / Recent instead. Draft was told the same thing (closing a drawing
 * opened a new blank one) and this follows its shape.
 *
 * ⚠⚠ **EVERY BUTTON IS A DOOR ONTO A CONDUCTOR ACTION THAT ALREADY EXISTS** — `file.open`,
 * `file.openDemo`, `file.openRecent`, and New schedule… through the chooser to `file.newFromTemplate`.
 * That is Draft's rule for its start screen and it matters more here than anywhere: **a start
 * screen that opened a file itself would be a second implementation of Open, reached only from the
 * one state where nothing else can correct it.** It would also be invisible to `surface.mjs`,
 * which censuses the register rather than the UI.
 *
 * ⚠⚠ **THE APP UI STAYS.** Draft hides its ribbon and panels in this state; Redline keeps its
 * shell and puts the start screen where the document goes, and that shape was chosen for Sequence
 * (2026-09-14): the app UI stays. `App` swaps only the DOCUMENT AREA — the menu bar, rail and
 * status bar stay, so this is an additional door rather than the only one.
 *
 * ⚠ It reads the recent list from the store rather than taking a prop. Draft's first version took
 * one and was silently broken — its panel closed over the empty array from the render before the
 * list resolved, and nothing failed. Subscribing is what makes a later `hydrate()` show up.
 */
export function StartScreen() {
  const recent = useRecentFilesStore((s) => s.recent);
  const clear = useRecentFilesStore((s) => s.clear);
  const remove = useRecentFilesStore((s) => s.remove);
  const togglePin = useRecentFilesStore((s) => s.togglePin);
  const compactToolbar = useStudioModeStore((s) => s.compactToolbar);
  const setCompactToolbar = useStudioModeStore((s) => s.setCompactToolbar);
  const updateLabel = useUpdaterStore((s) => startScreenUpdateLabel(s));
  const canInstallPwa = usePwaInstallStore((s) => s.canInstall);
  const installingPwa = usePwaInstallStore((s) => s.installing);
  const serverUrl = useCollabStore((s) => s.serverUrl);
  const cloudProfile = useCollabStore((s) => s.cloudProfile);
  const cloudProjects = useCollabStore((s) => s.cloudProjects);
  const cloudStreamStatus = useCollabStore((s) => s.cloudStreamStatus);
  const { setting: languageSetting, t, tr } = useT();

  const [failure, setFailure] = useState<string | null>(null);
  const [recentSearch, setRecentSearch] = useState("");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudMessage, setCloudMessage] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [pairOpen, setPairOpen] = useState(false);
  const [pairUri, setPairUri] = useState("");
  const [pairBusy, setPairBusy] = useState(false);
  const [lanBusy, setLanBusy] = useState(false);
  const [lanServers, setLanServers] = useState<DiscoveredServer[] | null>(null);
  const [projectLinksById, setProjectLinksById] = useState<Record<string, CloudProjectLink[]>>({});
  const [expandedLinksId, setExpandedLinksId] = useState<string | null>(null);
  const [linksBusyId, setLinksBusyId] = useState<string | null>(null);

  const handleToggleProjectLinks = (projectId: string, existing?: readonly CloudProjectLink[]) => {
    if (expandedLinksId === projectId) {
      setExpandedLinksId(null);
      return;
    }
    setExpandedLinksId(projectId);
    if (projectLinksById[projectId] || (existing && existing.length > 0)) {
      if (!projectLinksById[projectId] && existing) {
        setProjectLinksById((prev) => ({ ...prev, [projectId]: [...existing] }));
      }
      return;
    }
    setLinksBusyId(projectId);
    setCloudError(null);
    void conductor
      .dispatch("collab.cloudProjectLinks", { projectId })
      .then((r) => {
        if (r.ok === false) {
          setCloudError(r.error);
        } else if (r.result && typeof r.result === "object" && "error" in r.result && typeof r.result.error === "string") {
          setCloudError(r.result.error);
        } else if (r.result && typeof r.result === "object" && "links" in r.result && Array.isArray(r.result.links)) {
          setProjectLinksById((prev) => ({
            ...prev,
            [projectId]: (r.result as { links: CloudProjectLink[] }).links,
          }));
        }
      })
      .catch((err: unknown) => setCloudError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLinksBusyId((cur) => (cur === projectId ? null : cur)));
  };

  const cloudIdentity =
    cloudProfile?.email || cloudProfile?.displayName || cloudProfile?.identity || serverUrl || tr("Not connected");

  const handleScanLan = () => {
    setLanBusy(true);
    setCloudError(null);
    setCloudMessage(null);
    void discoverLanServers({ desktopScan: scanLanServers })
      .then((found) => {
        setLanServers(found);
        if (found.length === 0) setCloudMessage(tr("No local servers found"));
      })
      .catch((err: unknown) => setCloudError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLanBusy(false));
  };

  const handleLoadCloudProjects = () => {
    const nextOpen = !cloudOpen;
    setCloudOpen(nextOpen);
    if (!nextOpen) return;
    setCloudBusy(true);
    setCloudError(null);
    setCloudMessage(null);
    void conductor
      .dispatch("collab.cloudProjects", {})
      .then((r) => {
        if (r.ok === false) {
          setCloudError(r.error);
        } else if (r.result && typeof r.result === "object" && "error" in r.result && typeof r.result.error === "string") {
          setCloudError(r.result.error);
        } else if (r.result && typeof r.result === "object" && "projects" in r.result && Array.isArray(r.result.projects)) {
          setCloudMessage(`${r.result.projects.length} ${tr("projects")}`);
        }
      })
      .catch((err: unknown) => setCloudError(err instanceof Error ? err.message : String(err)))
      .finally(() => setCloudBusy(false));
  };

  const handlePairSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pairUri.trim();
    if (!trimmed) return;
    setPairBusy(true);
    setCloudError(null);
    setCloudMessage(null);
    void conductor
      .dispatch("collab.applyConnectUri", { uri: trimmed })
      .then((r) => {
        if (r.ok === false) {
          setCloudError(r.error);
        } else if (r.result && typeof r.result === "object" && "error" in r.result && typeof r.result.error === "string") {
          setCloudError(r.result.error);
        } else if (r.result && typeof r.result === "object" && "serverUrl" in r.result && typeof r.result.serverUrl === "string") {
          setCloudMessage(`${tr("Paired with")} ${r.result.serverUrl}`);
          setPairUri("");
          setPairOpen(false);
        }
      })
      .catch((err: unknown) => setCloudError(err instanceof Error ? err.message : String(err)))
      .finally(() => setPairBusy(false));
  };

  /**
   * ⚠⚠ **NOT fire-and-forget, and that is a deliberate departure from how `App` dispatches.**
   * `App` does `void conductor.dispatch(...)` because it always has a menu, a palette and a status
   * bar to say what happened. **Here there is nothing else on screen.** A refused Open — a file that
   * has moved, a cancelled dialog, a guard — would leave the reader looking at the same start
   * screen with no indication anything was attempted.
   *
   * ⚠ Found by DRIVING, not by a test: the unit test asserts `dispatch` resolves `ok:true`, so a
   * discarded rejection is invisible to it by construction.
   */
  const run = (name: string, params: Record<string, unknown> = {}) => {
    setFailure(null);
    void conductor.dispatch(name, params).then((r) => {
      if (r.ok === false) setFailure(r.error);
    });
  };

  /*
   * ⛔ No "expires in N days" here any more. It was on screen because a beta build stopped running
   * ~120 days after its release; Sequence is open source from 0.6.4 and its builds do not expire
   * (decided 2026-10-10: no beta expiry), so `EXPIRES_AT_MS` is gone from `version.ts` and this line
   * with it — `src/openSource.test.ts` holds that it does not come back.
   */
  /**
   * ⛔⛔ **THE BUILD DATE IS ALWAYS SHOWN, AND THAT IS THE WHOLE POINT OF IT.**
   *
   * Decided 2026-09-14: the date updates itself with each new build. `builtOn` was made to
   * refresh on every build the same day — and it was still INVISIBLE, because the rule inherited
   * from the licence module only shows it when `isReleased` is false. Sequence's `isReleased` is
   * TRUE (there is a `v0.5.0-beta.2` tag and a dated CHANGELOG heading), so a build made today read
   * *"Released 2026-08-27"*. **A correct fix that changed nothing anybody could see.**
   *
   * ⚠ So the build date is unconditional here, and the release date joins it when there is one.
   * (The About box and Settings ▸ Licence agree since the module's `buildDateRows`, 2026-09-14.)
   */
  const dateLine =
    VERSION.builtOn === undefined
      ? t("start.released", { date: VERSION.releasedOn })
      : VERSION.isReleased === false
        ? t("start.built", { date: VERSION.builtOn })
        : t("start.releasedAndBuilt", { released: VERSION.releasedOn, built: VERSION.builtOn });

  return (
    <div
      data-surface="start-screen"
      style={{
        position: "relative",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "flex-start",
        overflowY: "auto",
        padding: "32px 16px",
        boxSizing: "border-box",
        background: "var(--bg-app)",
        color: "var(--text)",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 14,
          insetInlineEnd: 18,
          display: "flex",
          alignItems: "center",
          gap: 6,
          fontSize: 12,
        }}
      >
        <label htmlFor="start-language-select" style={{ color: "var(--text-dim)" }}>
          {t("start.language")}
        </label>
        <select
          id="start-language-select"
          data-start-language-select
          aria-label={t("start.language")}
          value={languageSetting}
          onChange={(e) => run("settings.set", { path: "general.language", value: e.target.value })}
          style={{
            height: 26,
            padding: "0 8px",
            fontSize: 12,
            background: "var(--bg-elev)",
            color: "var(--text)",
            border: "1px solid var(--border)",
            borderRadius: 4,
          }}
        >
          {LANGUAGE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.value === "auto" ? t("common.default") : opt.label}
            </option>
          ))}
        </select>
      </div>
      <div
        style={{
          margin: "auto 0",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 20,
          width: "100%",
        }}
      >
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 22, fontWeight: 600 }}>{VERSION.product}</div>
        <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 6 }}>
          {VERSION.display} · {dateLine}
        </div>
      </div>

      {failure !== null && (
        // ⚠ The action's own words. A start screen that invented its own message would be a second
        // place the same refusal is phrased, and the two would drift.
        <div role="alert" style={{ fontSize: 12, color: "var(--danger, #e06c75)", maxWidth: 520, textAlign: "center" }}>
          {failure}
        </div>
      )}

      <div style={{ display: "flex", gap: 10 }}>
        {/*
          ⚠ Opens the New schedule chooser — Blank, the shipped starters and saved templates, with a
          start date — the SAME dialog File ▸ New… opens, and it dispatches `file.newFromTemplate`.
          Still a door onto a registered action, one step later; a second chooser here would drift.
        */}
        <button type="button" data-start-new onClick={() => (setFailure(null), useTemplateDialogStore.getState().show("new"))}>
          {t("start.newProject")}
        </button>
        <button type="button" onClick={() => run("file.open")}>
          {t("start.openFile")}
        </button>
        <button type="button" data-start-import-wizard onClick={() => run("file.openImportWizard")}>
          {tr("Import with preview…")}
        </button>
        <button type="button" onClick={() => run("file.openDemo")}>
          {t("start.openDemo")}
        </button>
        {canInstallPwa && (
          <button
            type="button"
            data-pwa-install
            disabled={installingPwa}
            onClick={() => void usePwaInstallStore.getState().promptInstall()}
          >
            {installingPwa ? t("start.installing") : t("start.installApp")}
          </button>
        )}
        {updateLabel !== null && (
          /*
           * ⛔ Decided 2026-10-01: the update offer is a BLUE button beside New / Open when there is a
           * new version. `.btn` is the accent-filled affirming button (`--accent` is the blue). It
           * opens the update panel — the same door as the status-bar indicator — and never installs
           * by itself: §5's consent rule is the panel's, and a second install path would skip it.
           */
          <button type="button" className="btn" data-update-offer onClick={() => showUpdatePanel()}>
            {updateLabel}
          </button>
        )}
      </div>

      <div data-start-workspace-feel style={{ width: "min(620px, 90vw)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-panel)" }}>
        <div style={{ display: "grid", gap: 2 }}>
          <strong style={{ fontSize: 11 }}>{tr("Workspace feel")}</strong>
          <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
            {compactToolbar
              ? tr("Studio Creative: Clean 7-icon rail, studio bar finish & presentation framing")
              : tr("Full Scheduling: Classic dark/light grid with all 23 technical panels")}
          </span>
        </div>
        <div role="group" aria-label={tr("Workspace feel")} style={{ display: "inline-flex", border: "1px solid var(--border)", borderRadius: 6, overflow: "hidden" }}>
          <button
            type="button"
            data-workspace-feel="studio"
            aria-pressed={compactToolbar}
            onClick={() => {
              setCompactToolbar(true);
              run("settings.set", { path: "gantt.studioBarFinish", value: true });
            }}
            style={{
              border: "none",
              padding: "4px 10px",
              fontSize: 11,
              fontWeight: compactToolbar ? 600 : 400,
              background: compactToolbar ? "var(--accent)" : "var(--bg-app)",
              color: compactToolbar ? "var(--accent-fg)" : "var(--text)",
              cursor: "pointer",
            }}
          >
            {tr("Studio Creative")}
          </button>
          <button
            type="button"
            data-workspace-feel="engineering"
            aria-pressed={!compactToolbar}
            onClick={() => {
              setCompactToolbar(false);
              run("settings.set", { path: "gantt.studioBarFinish", value: false });
            }}
            style={{
              border: "none",
              borderLeft: "1px solid var(--border)",
              padding: "4px 10px",
              fontSize: 11,
              fontWeight: !compactToolbar ? 600 : 400,
              background: !compactToolbar ? "var(--accent)" : "var(--bg-app)",
              color: !compactToolbar ? "var(--accent-fg)" : "var(--text)",
              cursor: "pointer",
            }}
          >
            {tr("Full Scheduling")}
          </button>
        </div>
      </div>

      <div
        data-start-cloud-bar
        style={{
          width: "min(620px, 90vw)",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: "8px 12px",
          borderRadius: 8,
          border: "1px solid var(--border)",
          background: "var(--bg-panel)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "grid", gap: 2 }}>
            <strong style={{ fontSize: 11, display: "inline-flex", alignItems: "center", gap: 6 }}>
              {tr("Amalgative Cloud")}
              {cloudStreamStatus === "live" && (
                <span
                  data-start-cloud-live
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    padding: "1px 6px",
                    borderRadius: 999,
                    border: "1px solid var(--accent)",
                    color: "var(--accent)",
                  }}
                >
                  {tr("Cloud live")}
                </span>
              )}
            </strong>
            <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{cloudIdentity}</span>
            {!cloudProfile && !serverUrl && (
              <span data-start-cloud-helper style={{ fontSize: 10.5, color: "var(--text-dim)", maxWidth: 460 }}>
                {tr("Optional: connect an Amalgative Cloud server to browse shared team projects and cross-app links. Local .amsq files always work offline.")}
              </span>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              data-start-cloud-projects
              aria-expanded={cloudOpen}
              title={tr("Optional: connect an Amalgative Cloud server to browse shared team projects and cross-app links. Local .amsq files always work offline.")}
              onClick={handleLoadCloudProjects}
              style={{
                padding: "4px 10px",
                fontSize: 11,
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: cloudOpen ? "var(--accent)" : "var(--bg-app)",
                color: cloudOpen ? "var(--accent-fg)" : "var(--text)",
                cursor: "pointer",
              }}
            >
              {cloudBusy ? tr("Loading…") : tr("Cloud Projects")}
            </button>
            <button
              type="button"
              data-start-scan-lan
              disabled={lanBusy}
              onClick={handleScanLan}
              title={tr("Scan your local network for Amalgative Servers")}
              style={{
                padding: "4px 10px",
                fontSize: 11,
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "var(--bg-app)",
                color: "var(--text)",
                cursor: lanBusy ? "wait" : "pointer",
              }}
            >
              {lanBusy ? tr("Scanning…") : tr("Scan LAN")}
            </button>
            <button
              type="button"
              data-start-pair-uri-toggle
              aria-expanded={pairOpen}
              onClick={() => {
                setPairOpen((v) => !v);
                setCloudError(null);
              }}
              style={{
                padding: "4px 10px",
                fontSize: 11,
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: pairOpen ? "var(--accent)" : "var(--bg-app)",
                color: pairOpen ? "var(--accent-fg)" : "var(--text)",
                cursor: "pointer",
              }}
            >
              {tr("Pair Server…")}
            </button>
          </div>
        </div>

        {lanServers && lanServers.length > 0 && (
          <div data-start-lan-results style={{ display: "grid", gap: 4 }}>
            {lanServers.map((srv) => (
              <div
                key={srv.url}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "4px 8px",
                  borderRadius: 6,
                  border: "1px solid var(--border)",
                  background: "var(--bg-app)",
                  fontSize: 11,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <strong>{srv.name}</strong>
                  {srv.version && <span style={{ color: "var(--text-dim)", marginLeft: 6 }}>v{srv.version}</span>}
                  <div style={{ fontSize: 10, color: "var(--text-dim)", fontFamily: "monospace" }}>{srv.url}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void conductor.dispatch("collab.applyConnectUri", { uri: srv.url }).then((r) => {
                      if (r.ok) {
                        setCloudMessage(`${tr("Paired with")} ${srv.url}`);
                        setLanServers(null);
                      } else {
                        setCloudError(r.error);
                      }
                    });
                  }}
                  style={{
                    padding: "2px 8px",
                    fontSize: 10.5,
                    borderRadius: 5,
                    border: "1px solid var(--accent)",
                    background: "var(--accent)",
                    color: "var(--accent-fg)",
                    cursor: "pointer",
                  }}
                >
                  {tr("Connect")}
                </button>
              </div>
            ))}
          </div>
        )}

        {pairOpen && (
          <form onSubmit={handlePairSubmit} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="text"
              data-start-pair-uri-input
              value={pairUri}
              onChange={(e) => setPairUri(e.target.value)}
              placeholder="amalgative://connect?url=https://…"
              aria-label={tr("Server pairing URI")}
              style={{
                flex: 1,
                minWidth: 0,
                height: 26,
                padding: "0 8px",
                fontSize: 11,
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "var(--bg-app)",
                color: "var(--text)",
              }}
            />
            <button
              type="submit"
              data-start-pair-uri-submit
              disabled={pairBusy || pairUri.trim().length === 0}
              style={{
                height: 26,
                padding: "0 10px",
                fontSize: 11,
                borderRadius: 6,
                border: "1px solid var(--accent)",
                background: "var(--accent)",
                color: "var(--accent-fg)",
                cursor: pairBusy || pairUri.trim().length === 0 ? "default" : "pointer",
              }}
            >
              {tr("Connect")}
            </button>
          </form>
        )}

        {cloudError !== null && (
          <div role="alert" style={{ fontSize: 11, color: "var(--danger, #e06c75)" }}>
            {cloudError}
          </div>
        )}
        {cloudMessage !== null && cloudError === null && (
          <div role="status" style={{ fontSize: 11, color: "var(--text-dim)" }}>
            {cloudMessage}
          </div>
        )}

        {cloudOpen && !cloudBusy && cloudError === null && (
          <div data-start-cloud-project-list style={{ display: "grid", gap: 4 }}>
            {cloudProjects.length === 0 ? (
              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
                {tr("No cloud projects found.")}
              </div>
            ) : (
              cloudProjects.map((p) => {
                const links = projectLinksById[p.id] ?? (p.links ? [...p.links] : []);
                const linksExpanded = expandedLinksId === p.id;
                return (
                  <div
                    key={p.id}
                    style={{
                      display: "grid",
                      gap: 4,
                      padding: "4px 8px",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                      background: "var(--bg-app)",
                      fontSize: 11,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <div style={{ display: "grid", gap: 1, minWidth: 0 }}>
                        <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {p.name}
                        </span>
                        <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                          {[p.role, p.updatedAt !== undefined ? String(p.updatedAt) : null].filter(Boolean).join(" · ") || p.id}
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0, flexWrap: "wrap" }}>
                        {isSafeExternalLinkUrl(p.openUrl) && (
                          <a href={p.openUrl} style={{ fontSize: 10, color: "var(--accent)", textDecoration: "none", padding: "2px 4px" }}>
                            {tr("Open in App")}
                          </a>
                        )}
                        {isSafeExternalLinkUrl(p.webOpenUrl) && (
                          <a href={p.webOpenUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 10, color: "var(--accent)", textDecoration: "none", padding: "2px 4px" }}>
                            {tr("Open Web")}
                          </a>
                        )}
                        <button
                          type="button"
                          data-start-cloud-project-links={p.id}
                          aria-expanded={linksExpanded}
                          onClick={() => handleToggleProjectLinks(p.id, p.links)}
                          style={{
                            padding: "2px 8px",
                            fontSize: 10,
                            borderRadius: 4,
                            border: "1px solid var(--border)",
                            background: linksExpanded ? "var(--accent)" : "var(--bg-panel)",
                            color: linksExpanded ? "var(--accent-fg)" : "var(--text)",
                            cursor: "pointer",
                          }}
                        >
                          {linksBusyId === p.id ? tr("Loading…") : tr("Links")}
                        </button>
                        {p.roomId && (
                          <button
                            type="button"
                            data-start-cloud-join-room={p.id}
                            onClick={() => {
                              run("collab.setRoom", { room: p.roomId });
                              openPanel("permissions");
                            }}
                            style={{
                              padding: "2px 8px",
                              fontSize: 10,
                              borderRadius: 4,
                              border: "1px solid var(--border)",
                              background: "var(--bg-panel)",
                              color: "var(--text)",
                              cursor: "pointer",
                            }}
                          >
                            {tr("Join Room")}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openPanel("permissions")}
                          style={{
                            padding: "2px 8px",
                            fontSize: 10,
                            borderRadius: 4,
                            border: "1px solid var(--border)",
                            background: "var(--bg-panel)",
                            color: "var(--text)",
                            cursor: "pointer",
                          }}
                        >
                          {tr("Open Sync")}
                        </button>
                      </div>
                    </div>
                    {linksExpanded && linksBusyId !== p.id && (
                      <div style={{ display: "grid", gap: 3, paddingTop: 4, borderTop: "1px solid var(--border)", fontSize: 10 }}>
                        {links.length === 0 ? (
                          <span style={{ color: "var(--text-dim)" }}>{tr("No linked resources.")}</span>
                        ) : (
                          links.map((lk, idx) => (
                            <div key={lk.id ?? `${p.id}-lk-${idx}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                              <span style={{ color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {lk.label || lk.targetId || lk.kind || "Link"}
                              </span>
                              <span style={{ display: "inline-flex", gap: 6, flexShrink: 0 }}>
                                {isSafeExternalLinkUrl(lk.openUrl) && (
                                  <a href={lk.openUrl} style={{ color: "var(--accent)" }}>{tr("Open in App")}</a>
                                )}
                                {isSafeExternalLinkUrl(lk.webOpenUrl) && (
                                  <a href={lk.webOpenUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>{tr("Open Web")}</a>
                                )}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      <div data-start-quickstart style={{ width: "min(620px, 90vw)" }}>
        <div style={{ fontSize: 11, color: "var(--text-dim)", marginBottom: 6, fontWeight: 600 }}>
          {t("start.quickStart")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8 }}>
          <button
            type="button"
            data-quickstart-preset="preset-aec-full-system"
            onClick={() => run("project.newFromPreset", { preset: "preset-aec-full-system" })}
            style={{
              textAlign: "left",
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600 }}>{tr("Design-to-Construction System (SD · DD · CD · CA)")}</div>
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
              4 sheets · SD 30% · DD 60% · CD 90% · IFC · CA
            </div>
          </button>
          <button
            type="button"
            data-quickstart-preset="preset-design-board"
            onClick={() => run("project.newFromPreset", { preset: "preset-design-board" })}
            style={{
              textAlign: "left",
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600 }}>{tr("Design Phase Board (SD · DD · CD · IFC · CA)")}</div>
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
              Kanban · {t("board.noDatesBanner")}
            </div>
          </button>
          <button
            type="button"
            data-quickstart-preset="preset-design-network"
            onClick={() => run("project.newFromPreset", { preset: "preset-design-network" })}
            style={{
              textAlign: "left",
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600 }}>{tr("Phase-Gate Flow Network (Architect → DD → CD → CA)")}</div>
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
              {t("network.mode.flow")} · Architect → DD → CD → CA
            </div>
          </button>
          <button
            type="button"
            data-quickstart-preset="preset-blank-board"
            onClick={() => run("project.newFromPreset", { preset: "preset-blank-board" })}
            style={{
              textAlign: "left",
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600 }}>{tr("Blank Kanban Board (No Dates)")}</div>
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
              {t("board.noDatesBanner")}
            </div>
          </button>
          <button
            type="button"
            data-quickstart-preset="preset-mood-board-design"
            onClick={() => run("project.newFromPreset", { preset: "preset-mood-board-design" })}
            style={{
              textAlign: "left",
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600 }}>{tr("Design Board & Studio")}</div>
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
              {tr("Design Board")} · Images · PDFs · {t("board.noDatesBanner")}
            </div>
          </button>
          <button
            type="button"
            data-quickstart-preset="blank"
            onClick={() => run("file.newFromTemplate", { template: "Blank" })}
            style={{
              textAlign: "left",
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600 }}>{tr("Blank Schedule")}</div>
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
              {tr("Grid · Gantt · Clean slate")}
            </div>
          </button>
        </div>
      </div>
      <div data-start-showcases style={{ width: "min(620px, 90vw)" }}>
        <div style={{ fontSize: 11, color: "var(--text-dim)", marginBottom: 6, fontWeight: 600 }}>
          {tr("Studio showcases (pre-styled)")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 8 }}>
          {(
            [
              ["preset-studio-interior", "Canal Branch Library", "Paper Design Board · Architecture", ["#525860", "#c8a878", "#6d8b99"]],
              ["preset-residential-renovation", "Residential Renovation & Permit Track", "Arch Slate · AHJ Permits · Dashboard", ["#334155", "#4a6fa5", "#c28e2b"]],
              ["preset-creative-campaign", "Creative Campaign & Brand Launch", "Linen Design Board · Sage & Terracotta", ["#3d5245", "#5a7d6a", "#c06c52"]],
            ] as const
          ).map(([id, title, sub, swatches]) => (
            <button
              key={id}
              type="button"
              data-quickstart-preset={id}
              onClick={() => run("project.newFromPreset", { preset: id })}
              style={{
                textAlign: "left",
                padding: "8px 10px",
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text)",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", gap: 3, marginBottom: 5 }}>
                {swatches.map((hex) => (
                  <span key={hex} style={{ width: 14, height: 5, borderRadius: 2, background: hex }} />
                ))}
              </div>
              <div style={{ fontSize: 12, fontWeight: 600 }}>{tr(title)}</div>
              <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>{tr(sub)}</div>
            </button>
          ))}
        </div>
      </div>

      <div style={{ minWidth: 380, maxWidth: 560 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("start.recent")}</span>
          {recent.length > 0 && <span style={{ fontSize: 12, color: "var(--text-dim)" }}>({recent.length})</span>}
          {recent.length > 0 && (
            <>
              <input
                type="search"
                data-start-recent-search=""
                aria-label={tr("Filter recent projects")}
                placeholder={tr("Filter recent…")}
                value={recentSearch}
                onChange={(e) => setRecentSearch(e.target.value)}
                style={{
                  flex: "1 1 140px",
                  fontSize: 11,
                  padding: "2px 7px",
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg-elev)",
                  color: "var(--text)",
                }}
              />
              <button
                type="button"
                data-start-recent-pinned-only=""
                aria-pressed={pinnedOnly}
                onClick={() => setPinnedOnly((v) => !v)}
                style={{
                  fontSize: 11,
                  color: pinnedOnly ? "var(--accent)" : undefined,
                  borderColor: pinnedOnly ? "var(--accent)" : undefined,
                }}
              >
                {tr("Pinned only")}
              </button>
            </>
          )}
          {/*
            ⚠ Offered only when there is something to clear. A Clear that is always there, greyed,
            is one more control to read in the emptiest state the app has. (Redline's note.)
          */}
          {recent.length > 0 && (
            <button type="button" style={{ fontSize: 11 }} onClick={() => clear()}>
              {t("start.clearRecent")}
            </button>
          )}
        </div>
        {recent.length === 0 ? (
          /*
           * ⚠ A STATE, said plainly, rather than an empty box. A first run has no recents and that
           * is not a fault; leaving the area blank reads as something that failed to load.
           */
          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
            {t("start.noRecent")}
          </div>
        ) : (() => {
          const q = recentSearch.trim().toLowerCase();
          const ordered = [...recent]
            .sort((a, b) => (a.pinned ? 1 : 0) !== (b.pinned ? 1 : 0) ? (a.pinned ? -1 : 1) : b.openedAt - a.openedAt)
            .filter((r) => {
              if (pinnedOnly && !r.pinned) return false;
              if (!q) return true;
              return r.name.toLowerCase().includes(q) || r.path.toLowerCase().includes(q);
            });
          if (ordered.length === 0) {
            return (
              <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
                {tr("No matching recent projects.")}
              </div>
            );
          }
          return (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              {ordered.map((r) => (
                <li key={r.path} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button
                    type="button"
                    data-start-recent-pin={r.path}
                    aria-pressed={Boolean(r.pinned)}
                    aria-label={r.pinned ? `Unpin ${r.name}` : `Pin ${r.name}`}
                    title={r.pinned ? tr("Unpin project") : tr("Pin project")}
                    onClick={() => togglePin(r.path)}
                    style={{ fontSize: 12, lineHeight: 1, color: r.pinned ? "var(--accent)" : "var(--text-dim)" }}
                  >
                    {r.pinned ? "★" : "☆"}
                  </button>
                  {/*
                    ⚠ The PATH is the TITLE, the name is the label. Two programmes from different
                    jobs are routinely both `Programme.ammg`, and a list showing only the filename
                    cannot tell them apart — which is the whole reason anyone reaches for a recent
                    list. (Redline's note, and it applies unchanged here.)
                  */}
                  <button
                    type="button"
                    title={r.path}
                    onClick={() => run("file.openRecent", { path: r.path })}
                    style={{ flex: "1 1 auto", textAlign: "left", fontSize: 13 }}
                  >
                    {r.name}
                  </button>
                  {/*
                    ⚠⚠ A SIBLING, NEVER NESTED. A `<button>` inside a `<button>` is invalid HTML and
                    the browser's repair — hoisting it out — puts it somewhere neither the layout nor
                    the click handler expects. Two actions, two controls.
                    ⚠ `aria-label` names the FILE, not the glyph: twelve controls all announcing
                    "Remove" is a list nobody can navigate without sight of it.
                  */}
                  <button
                    type="button"
                    title={`Remove ${r.name} from this list`}
                    aria-label={`Remove ${r.name} from this list`}
                    onClick={() => remove(r.path)}
                    style={{ fontSize: 12, lineHeight: 1 }}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          );
        })()}
      </div>
      </div>
    </div>
  );
}
