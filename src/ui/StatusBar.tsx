import { useEffect, useRef } from "react";
import { hasTauri } from "../ipc/commands";
import { liveSheet, scenariosSheet, useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";
import { changeLine, describeChange, syncStatusWords } from "../state/offlineChanges";
import { describeCycle } from "../engine/schedule/graph";
import { evaluateDataDateCadence } from "../engine/dataDateCadence";
import { fileCapabilities } from "../platform/file";
import { describeOfflineStatus, useOfflineReadiness } from "../platform/offline";
import { Tooltip } from "../common/Tooltip";
import { useCollabStore } from "../state/collabStore";
import { useSettingsStore } from "../state/settingsStore";
import { specRef } from "./specRef";
import { UI_SCALE_CLASS } from "./uiScale";
import { useUpdaterStore } from "../state/updaterStore";
import { showUpdatePanel } from "./updatePanelSurface";
import { ShellControls } from "./ShellControls";
import { useScenarioCompareStore } from "../state/scenarioCompareStore";
import { returnToLive } from "./ScenarioEditBanner";
import { rescueFocusSoon } from "./focusRescue";
import { openPanel } from "../model/viewSurfaces";
import { formatDate } from "../model/displayFormat";
import { summarizeCloudCapabilities } from "../model/cloudCapabilities";
import { useT } from "../i18n";

/**
 * Phase 2 status bar. Shows what document is open and whether it is saved —
 * the two facts a person checks before closing a laptop. Data date, calculation
 * mode and sync state land here as later phases arrive (spec.md §4.3, §13.3).
 */
/**
 * Who is here, and whether this client is connected — `spec.md` §13.3.
 *
 * ⚠ **A person on NO sheet is listed, not omitted.** §13.3 is explicit: someone
 * reading a dashboard or a report is present with no position, and "who is on this
 * project" is a different question from "who is in this sheet". Both get an honest
 * answer, so a dot with no cell is a state rather than a gap.
 *
 * ⚠ **An empty roster is not the same as being offline**, and the two must not
 * render alike. A dynamic-view recipient is shown NOBODY by design (§14.2 — they
 * never see each other), so "nobody else here" is a legitimate live state and the
 * connection indicator is what tells them apart.
 *
 * ⚠ **The pending count is NOT here any more (0.6.6).** It moved to `SyncStatus`, which is not
 * switchable: this strip hides with `statusBar.collaborators`, and how many of this person's edits
 * the room has not been told about is a warning that must not hide with it (§15.4).
 */
function PresenceStrip() {
  const status = useCollabStore((s) => s.status);
  const peers = useCollabStore((s) => s.peers);
  const serverInfo = useCollabStore((s) => s.serverInfo);
  const cloud = summarizeCloudCapabilities(serverInfo?.capabilities);
  const { t } = useT();
  if (status === "idle") return null;

  const live = status === "live";
  return (
    <Tooltip
      placement="top"
      content={
        <div style={{ maxWidth: 320, lineHeight: 1.5 }}>
          <div>{live ? "Connected to the room" : `Not connected (${status})`}</div>
          {cloud.enabled && <div>Cloud: {cloud.features.join(" · ")}</div>}
          {peers.length === 0 && <div>Nobody else is here.</div>}
          {peers.map((p) => (
            <div key={p.clientId}>
              {p.name || p.clientId}
              {p.sheet?.rowId ? "" : " — in the project, on no sheet"}
            </div>
          ))}
        </div>
      }
    >
      <button
        type="button"
        className="tool"
        data-collab-status-pill
        onClick={() => openPanel("permissions")}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "0 6px",
          fontSize: 11,
          color: live ? "var(--ok, #3aa76d)" : "var(--text-dim)",
        }}
      >
        <span
          aria-hidden
          style={{
            width: 7,
            height: 7,
            borderRadius: "50%",
            background: live ? "var(--ok, #3aa76d)" : "var(--text-dim)",
          }}
        />
        <span>{live ? (peers.length > 0 ? t("status.livePeers", { count: peers.length }) : t("status.live")) : status}</span>
        {peers.slice(0, 4).map((p) => (
          <span
            key={p.clientId}
            title={p.name || p.clientId}
            style={{
              width: 14,
              height: 14,
              borderRadius: "50%",
              background: p.color || "var(--text-dim)",
              color: "var(--bg-app)",
              fontSize: 9,
              lineHeight: "14px",
              textAlign: "center",
            }}
          >
            {(p.name || p.clientId).slice(0, 1).toUpperCase()}
          </span>
        ))}
        {peers.length > 4 && <span>+{peers.length - 4}</span>}
        {live && cloud.enabled && (
          <span
            data-collab-cloud-badge
            style={{
              padding: "0 5px",
              borderRadius: 999,
              border: "1px solid var(--accent)",
              fontSize: 9,
              fontWeight: 700,
              color: "var(--accent)",
            }}
          >
            Cloud
          </span>
        )}
      </button>
    </Tooltip>
  );
}

/**
 * §15.4 — the sync state: "Offline — N changes not yet sent", "Sending…", "All changes sent".
 *
 * ⛔ **NOT switchable, unlike the presence strip.** `statusBar.collaborators` hides who is here; it
 * must not hide that this person's work has not reached the room. That is a warning, and §18.2.1's
 * rule for this bar is that a warning has no switch (`statusBarElements.test.ts`).
 *
 * ⚠ The words are `syncStatusWords`, the same sentence `collab.status` and `collab.pendingChanges`
 * answer with — three phrasings of "not yet sent" is how a person ends up unsure whether two counts
 * are the same count.
 *
 * ⚠ "Send now" is `collab.retrySend`, the same action Tools ▸ Offline changes runs.
 *
 * ## ⚠⚠ Said, not only shown (0.6.6 accessibility walk)
 *
 * This returned `null` while there was nothing to say and a `role="status"` span holding the words
 * once there was — a live region that arrives with its words, so going offline was shown and never
 * heard. The region is now ALWAYS mounted (`data-sync-said`), taken out of the bar's flex flow while
 * empty so it adds no gap, and holds only the words: "Send now" sits beside it, not in it, so it is
 * not read out as part of every change of state. ⚠ `data-sync-status` is still only on the page while
 * there is something to show — probes read its absence as "a healthy session says nothing".
 *
 * ⚠ Send now goes when the changes are sent — its own action takes it away, a moment later. Focus
 * that was on it is handed on (`focusRescue.ts`), not left on `<body>`. ⚠ The words take focus
 * (Tab), so the waiting changes in their tooltip are reachable without a pointer.
 */
function SyncStatus() {
  const status = useCollabStore((s) => s.status);
  const pendingCount = useCollabStore((s) => s.pendingCount);
  const sending = useCollabStore((s) => s.sending);
  const allSent = useCollabStore((s) => s.allSent);
  const connectionError = useCollabStore((s) => s.connectionError);
  const outbox = useCollabStore((s) => s.outbox);
  const words = syncStatusWords({ status, pendingCount, sending, allSent, connectionError });
  const canRetry = !!words && (status === "offline" || status === "refused" || (status === "connecting" && pendingCount > 0));
  /** Whether Send now had focus when it last lost it to nothing — see the effect below. */
  const retryHadFocus = useRef(false);
  useEffect(() => {
    if (canRetry || !retryHadFocus.current) return;
    retryHadFocus.current = false;
    rescueFocusSoon();
  }, [canRetry]);
  const color = !words
    ? undefined
    : words.tone === "warn"
      ? "var(--warning, #d08b00)"
      : words.tone === "ok"
        ? "var(--ok, #3aa76d)"
        : "var(--text)";
  const sheet = liveSheet(useSheetStore.getState());
  const shown = outbox.slice(0, 8);
  return (
    <span
      data-sync-status={words ? "" : undefined}
      style={words ? { display: "flex", alignItems: "center", gap: 6, color } : { position: "absolute", width: 0, height: 0, overflow: "hidden" }}
    >
      <span data-sync-said role="status" aria-live="polite" aria-atomic="true">
        {words && (
      <Tooltip
        placement="top"
        content={
          // ⚠ `whiteSpace: normal`: `.tooltip` is nowrap, and these sentences ran off the window.
          <div style={{ whiteSpace: "normal", lineHeight: 1.5 }}>
            <div>{words.text}.</div>
            {pendingCount > 0 && (
              <div>
                They are kept on this computer — closing Sequence or losing power does not lose them — and are
                sent when the connection is back. Tools ▸ Offline changes lists them all.
              </div>
            )}
            {shown.map((e) => (
              <div key={e.seq} style={{ color: "var(--text-dim)" }}>
                {changeLine(e.label ?? describeChange(sheet, e.op), e.op)}
              </div>
            ))}
            {outbox.length > shown.length && <div style={{ color: "var(--text-dim)" }}>…and {outbox.length - shown.length} more.</div>}
          </div>
        }
      >
        <span tabIndex={0} style={{ cursor: "help" }}>{words.text}</span>
      </Tooltip>
        )}
      </span>
      {canRetry && (
        <button
          type="button"
          className="tool"
          data-sync-retry
          style={{ fontSize: 10, padding: "0 5px" }}
          onFocus={() => (retryHadFocus.current = true)}
          // ⚠ Only a blur that went SOMEWHERE clears it: the button taken off the page leaves focus nowhere.
          onBlur={(e) => {
            if (e.relatedTarget) retryHadFocus.current = false;
          }}
          onClick={() => void conductor.dispatch("collab.retrySend", {})}
        >
          Send now
        </button>
      )}
      {words && (
        <button
          type="button"
          className="tool"
          data-sync-permissions
          style={{ fontSize: 10, padding: "0 5px" }}
          onClick={() => openPanel("permissions")}
        >
          Share &amp; Sync
        </button>
      )}
    </span>
  );
}

/**
 * §4.3's two status-bar controls — small, quiet, and beside what they act on.
 *
 * ⚠⚠ **ABOVE the component, and it was below.** Declared after it, this threw
 * `ReferenceError: statusButton is not defined` the moment the manual-mode block
 * first rendered — the module had not finished evaluating when the component was
 * called, so the `const` was still in its temporal dead zone. The status bar
 * VANISHED and 2326 tests were green: nothing rendered React here, so nothing
 * saw it. Found by driving, and the same shape as the hooks-after-early-return
 * white screen this repo shipped once before.
 */
const statusButton: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text-dim)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 10,
  padding: "0 5px",
};

export function StatusBar() {
  const path = useSheetStore((s) => s.path);
  const dirty = useSheetStore((s) => s.dirty);
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  /** §4.3's calculation mode, and whether the dates still follow the rows. */
  const autoCalculate = useSheetStore((s) => s.sheet.schedule.autoCalculate);
  const scheduleStale = useSheetStore((s) => s.scheduleStale);
  /** §4.4 — circular logic, so the dates shown are the last valid ones. */
  const blockedByCycles = useSheetStore((s) => s.blockedByCycles);
  const setAutoCalculate = useSheetStore((s) => s.setAutoCalculate);
  const recalculate = useSheetStore((s) => s.recalculate);
  /**
   * §18.2.1's Interface ▸ Status bar — *"Which elements it shows"*.
   *
   * ⛔⛔ **ONLY THE FOUR. The manual-calculation badge, the circular-logic
   * badge and the warning count are NOT switchable and must never become so** —
   * they are the bar saying the dates on screen do not follow from the rows, and
   * a switch that turns off a warning is a way of shipping a schedule that lies
   * quietly. `statusBarElements.test.ts` guards that, because a comment does
   * not.
   */
  const show = useSettingsStore((s) => s.settings.statusBar);
  const dataDateCadence = useSettingsStore((s) => s.settings.progress.dataDateCadence);
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const cadenceStatus =
    sheet.scheduleEnabled && dataDateCadence !== "none"
      ? evaluateDataDateCadence(sheet.schedule.dataDate, dataDateCadence, todayIso)
      : null;
  /** Compare scenarios' Gantt overlay — which scenario the ghost bars are, while one is shown. */
  // ⚠ A colleague's shared scenario too (0.6.6) — `scenariosSheet`, read only.
  const overlaid = useSheetStore((s) =>
    s.view.compareScenarioId ? scenariosSheet(s).scenarios.find((x) => x.id === s.view.compareScenarioId) ?? null : null,
  );
  /** The scenario open for editing (or, 0.6.6, to look at), by name, or null when the live schedule is on screen. */
  const editingScenario = useSheetStore((s) =>
    s.scenarioEdit ? (scenariosSheet(s).scenarios.find((x) => x.id === s.scenarioEdit!.scenarioId)?.name ?? "") : null,
  );
  const readOnlyScenario = useSheetStore((s) => s.scenarioEdit?.readOnly === true);
  const caps = fileCapabilities();
  const { bcp47, t } = useT();
  const dateFormat = useSettingsStore((s) => s.settings.grid.dateFormat);
  const name = path ? path.split(/[/\\]/).pop() : sheet.name?.trim() || t("status.noFile");

  return (
    /*
     * ⚠ §18.2's `theme.scale`: HEIGHT in CSS, contents zoomed — see
     * `ui/uiScale.ts`. `zoom` on this element sized the flex column against the
     * unzoomed 24px and ran the shell past the viewport at 1.75.
     */
    <div
      style={{
        display: "flex",
        height: "calc(24px * var(--chrome-zoom, 1))",
        flex: "0 0 auto",
        background: "var(--bg-panel)",
        borderTop: "1px solid var(--border)",
        color: "var(--text-dim)",
        fontSize: 11,
      }}
    >
      <div
        className={UI_SCALE_CLASS}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "0 10px",
          width: "100%",
          height: "100%",
          boxSizing: "border-box",
        }}
      >
      <Tooltip content={path ?? "Never saved — Ctrl/Cmd+S to choose a location"} placement="top">
        <span>
          {name}
          {dirty ? " •" : ""}
        </span>
      </Tooltip>
      {show.rowCount && <span>{sheet.rows.length === 1 ? t("status.rowSingle") : t("status.rows", { count: sheet.rows.length })}</span>}
      {show.projectFinish && derived?.projectFinish && (
        <span>{t("status.finish", { date: formatDate(derived.projectFinish, dateFormat, bcp47) })}</span>
      )}
      {cadenceStatus && (cadenceStatus.status === "overdue" || cadenceStatus.status === "dueToday") && (
        <Tooltip
          placement="top"
          content={`Reporting cadence (${cadenceStatus.cadence}): next update expected ${cadenceStatus.nextDate ?? todayIso}`}
        >
          <span style={{ color: "var(--warning, #f5b301)", cursor: "help" }}>
            {cadenceStatus.status === "overdue"
              ? `data date ${cadenceStatus.overdueDays}d overdue`
              : "data date due"}
          </span>
        </Tooltip>
      )}

      {/*
        §4.3's manual calculation, said out loud.

        ⚠⚠ **This is what makes manual mode safe to offer at all.** Holding the
        schedule back means the dates on screen no longer follow from the rows
        above them, and a product that shows those without saying so is lying in
        exactly the way §4.3's own "negative float is information, and hiding it
        is how programmes lie" refuses. Nothing is shown in AUTOMATIC mode —
        there is nothing to say, and a permanent badge reading "automatic" is
        noise that teaches people to stop reading the bar.

        ⚠ The CONTROL sits with the state rather than in a menu: the two things
        somebody wants on seeing this are "recalculate now" and "stop doing
        this", and both are here.
      */}
      {!autoCalculate && (
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Tooltip
            placement="top"
            content={
              scheduleStale
                ? `The rows have changed since this schedule was calculated, so these dates no longer follow from them${specRef("§4.3")}. Recalculate to bring them up to date.`
                : `Manual calculation: edits will not move any dates until you recalculate${specRef("§4.3")}.`
            }
          >
            <span style={{ color: scheduleStale ? "var(--danger)" : "var(--text-dim)", cursor: "help" }}>
              {scheduleStale ? "⚠ dates out of date" : "manual calculation"}
            </span>
          </Tooltip>
          <button
            aria-label="Recalculate the schedule"
            onClick={() => recalculate()}
            style={statusButton}
          >
            Recalculate
          </button>
          <button
            aria-label="Calculate automatically"
            onClick={() => setAutoCalculate(true)}
            style={statusButton}
          >
            automatic
          </button>
        </span>
      )}
      {/*
        §4.4 — *"the affected rows are highlighted and the last-valid dates
        retained"*. The dates on screen are NOT a calculation of the rows as they
        stand, and saying so is what makes retaining them honest rather than a
        schedule that lies quietly.

        ⚠⚠ **No Recalculate offered here, deliberately, and that is the whole
        reason this is not `scheduleStale`.** Recomputing a circular programme
        hits the same cycle and changes nothing; a button that cannot work
        teaches the reader that the message is noise.

        ⚠ The loops are NAMED in the tooltip, never counted — §4.4 forbids the
        count by name, and this repo shipped that exact defect until it was
        fixed one commit before this one.
      */}
      {blockedByCycles && (
        <Tooltip
          placement="top"
          content={
            `The logic is circular, so these dates are the last ones that followed from the rows${specRef("§4.4")}. ` +
            `Break a link in each: ${blockedByCycles.map(describeCycle).join("; ")}`
          }
        >
          <span style={{ color: "var(--danger)", cursor: "help" }}>⚠ circular logic — dates are last valid</span>
        </Tooltip>
      )}
      {(derived?.warnings.length ?? 0) > 0 && (
        <Tooltip
          placement="top"
          content={
            <div style={{ maxWidth: 380, lineHeight: 1.5 }}>
              {derived?.warnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          }
        >
          <span style={{ color: "var(--danger)", cursor: "help" }}>
            ⚠ {derived?.warnings.length}
          </span>
        </Tooltip>
      )}
      {/*
        ⚠ Not switchable, like the badges above: while it is on, the Gantt's ghost bars are a
        scenario's dates and not the baseline's, and nothing else on screen says so.
      */}
      {/*
        ⚠ Not switchable either: while a scenario is open for editing, every edit goes to it and
        not to the live schedule, and that must be on screen the whole time — here and in the
        banner above the grid (`ScenarioEditBanner`).
      */}
      {editingScenario !== null && (
        <span data-scenario-editing style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--accent)", fontWeight: 600 }}>
          {readOnlyScenario ? "Looking at scenario" : "Editing scenario"} “{editingScenario}”
          <button
            className="tool"
            style={{ fontSize: 10, padding: "0 5px", fontWeight: 400 }}
            onClick={() => void returnToLive()}
          >
            Return to live
          </button>
        </span>
      )}
      {overlaid && (
        <span data-scenario-overlay style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--text)" }}>
          Ghost bars: “{overlaid.name}”
          <button
            className="tool"
            style={{ fontSize: 10, padding: "0 5px" }}
            onClick={() => useScenarioCompareStore.getState().show(["current", overlaid.id])}
          >
            Compare…
          </button>
          <button
            className="tool"
            style={{ fontSize: 10, padding: "0 5px" }}
            aria-label="Stop showing the scenario on the Gantt"
            onClick={() => {
              useSheetStore.getState().setCompareScenario(null);
              // The strip goes with the ghost bars, and this button with it: focus on to the grid.
              rescueFocusSoon();
            }}
          >
            Stop
          </button>
        </span>
      )}
      <span style={{ flex: 1 }} />
      <UpdateIndicator />
      <SyncStatus />
      {show.collaborators && <PresenceStrip />}
      {/*
        ⚠⚠ THE THEME AND PROFILE PICKERS LIVE HERE ON macOS, and nowhere else on any platform.
        Once the menus moved to the system bar the shell's top row held only these two — a whole
        row of chrome for two selects. The status bar is the only always-mounted chrome other than
        that row, so they never move: the schedule's toolbar, which is the line asked for,
        belongs to a dock panel that unmounts when you change tab.
        ⚠ `ShellControls` renders NOTHING here on Windows and Linux — their top row still carries
        the menus and keeps these beside them. One declaration, one home per platform.
        ⚠ Before the surface badge, so the right-hand end still reads as the platform's own.
      */}
      <ShellControls home="status" />
      <OfflineIndicator />
      {show.surface && (
        <Tooltip
          placement="top"
          content={caps.note ?? "Saving writes a real sqlite .amsq on this surface"}
        >
          <span style={{ cursor: "help" }}>
            {hasTauri() ? t("status.surfaceDesktop") : t("status.surfaceWeb")} · {caps.extension}
          </span>
        </Tooltip>
      )}
      </div>
    </div>
  );
}

/**
 * §5's update indicator — a route into the panel beside Help ▸ Check for Updates… and the start
 * screen's update button (with no document open).
 *
 * ## ⛔⛔ THE GAP THIS CLOSES
 *
 * Before this, a found update had NOWHERE TO APPEAR. The store learned an update existed, the
 * interval check kept finding it, `checkForUpdate` returned `{kind: "installing"}` — and the
 * window looked exactly as it had a second earlier. The whole updater was wired end to end and
 * was, from where a tester sits, indistinguishable from not existing.
 *
 * ⚠⚠ RENDERS NOTHING WHEN THERE IS NOTHING TO SAY. `idle`, `checking` and `up-to-date` are
 * silent: a permanent "no updates" badge is noise in a bar that exists to carry document state,
 * and `error` is silent here too — a feed that cannot be reached is not the person's problem to
 * act on, and it is reported in Settings ▸ Updates where somebody went looking for it.
 *
 * ⚠ A BUTTON, not a bare span. It is the one thing in this bar that performs an action rather
 * than describing state, so it must be reachable by keyboard like any other control.
 */
function UpdateIndicator() {
  const stage = useUpdaterStore((s) => s.stage);
  if (stage !== "available" && stage !== "downloading" && stage !== "ready") return null;
  const label =
    stage === "ready" ? "Update ready" : stage === "downloading" ? "Downloading update…" : "Update available";
  return (
    <Tooltip placement="top" content={`${label} — open the update panel`}>
      <button
        type="button"
        className="tool"
        data-update-indicator
        onClick={() => showUpdatePanel()}
        style={{ font: "inherit", fontSize: 11, padding: "0 6px", height: "100%", color: "var(--accent)" }}
      >
        ↑ {label}
      </button>
    </Tooltip>
  );
}

function OfflineIndicator() {
  const readiness = useOfflineReadiness();
  const info = describeOfflineStatus(readiness);
  if (!info) return null;
  const color =
    info.tone === "ok"
      ? "var(--accent)"
      : info.tone === "warn"
        ? "var(--warning, #d08b00)"
        : "var(--text-dim)";
  return (
    <Tooltip placement="top" content={info.tooltip}>
      <span
        data-offline-indicator={readiness}
        style={{
          fontSize: 10,
          padding: "0 6px",
          borderRadius: 999,
          border: `1px solid ${info.tone === "ok" ? "var(--accent)" : "var(--border)"}`,
          color,
          cursor: "help",
          whiteSpace: "nowrap",
        }}
      >
        ● {info.label}
      </span>
    </Tooltip>
  );
}
