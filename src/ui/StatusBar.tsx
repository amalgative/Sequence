import { hasTauri } from "../ipc/commands";
import { useSheetStore } from "../store/sheetStore";
import { describeCycle } from "../engine/schedule/graph";
import { evaluateDataDateCadence } from "../engine/dataDateCadence";
import { fileCapabilities } from "../platform/file";
import { Tooltip } from "../common/Tooltip";
import { useCollabStore } from "../state/collabStore";
import { useSettingsStore } from "../state/settingsStore";
import { specRef } from "./specRef";
import { UI_SCALE_CLASS } from "./uiScale";
import { useUpdaterStore } from "../state/updaterStore";
import { showUpdatePanel } from "./updatePanelSurface";
import { ShellControls } from "./ShellControls";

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
 * ⚠ **The pending count is A16's queue**, not a spinner: it is how many of this
 * person's edits the room has not been told about, which §15.4 requires to be
 * visible alongside the offline state rather than discovered on reconnect.
 */
function PresenceStrip() {
  const status = useCollabStore((s) => s.status);
  const peers = useCollabStore((s) => s.peers);
  const pending = useCollabStore((s) => s.pendingCount);
  if (status === "idle") return null;

  const live = status === "live";
  return (
    <Tooltip
      placement="top"
      content={
        <div style={{ maxWidth: 320, lineHeight: 1.5 }}>
          <div>{live ? "Connected to the room" : `Not connected (${status})`}</div>
          {peers.length === 0 && <div>Nobody else is here.</div>}
          {peers.map((p) => (
            <div key={p.clientId}>
              {p.name || p.clientId}
              {p.sheet?.rowId ? "" : " — in the project, on no sheet"}
            </div>
          ))}
          {pending > 0 && <div>{pending} of your edits are waiting to be sent.</div>}
        </div>
      }
    >
      <span style={{ display: "flex", alignItems: "center", gap: 6, cursor: "help" }}>
        <span
          aria-hidden
          style={{
            width: 7,
            height: 7,
            borderRadius: "50%",
            background: live ? "var(--ok, #3aa76d)" : "var(--text-dim)",
          }}
        />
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
        {pending > 0 && <span>{pending} queued</span>}
      </span>
    </Tooltip>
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
  const caps = fileCapabilities();
  const name = path ? path.split(/[/\\]/).pop() : "Unsaved schedule";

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
      {show.rowCount && <span>{sheet.rows.length} rows</span>}
      {show.projectFinish && derived?.projectFinish && <span>finish {derived.projectFinish}</span>}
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
      <span style={{ flex: 1 }} />
      <UpdateIndicator />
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
      {show.surface && (
        <Tooltip
          placement="top"
          content={caps.note ?? "Saving writes a real sqlite .amsq on this surface"}
        >
          <span style={{ cursor: "help" }}>
            {hasTauri() ? "Desktop" : "Web"} · {caps.extension}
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
