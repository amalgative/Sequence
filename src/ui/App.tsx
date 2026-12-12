import type { FidelityReport } from "../io/fidelity";
import { isImportResult, type ImportResultValue } from "./importResult";
import { artifactByteLength } from "./artifactBytes";
import { UI_SCALE_CLASS, applyUiScale } from "./uiScale";
import { useCallback, useEffect, useRef, useState } from "react";
import { bindingFor, commandFor } from "../keys";
import { describeWhen } from "../keys/when";
import { DockviewReact, themeAbyss, type DockviewReadyEvent } from "dockview-react";
import { StartScreen } from "./StartScreen";
import { useNativeMenuBar } from "./nativeMenu";
import { ShellControls } from "./ShellControls";
import { StatusBar } from "./StatusBar";
import { ConflictBanner } from "./ConflictBanner";
import { WebUpdateBanner } from "./WebUpdateBanner";
import { FileErrorBanner } from "./FileErrorBanner";
import { TransientNotice } from "./TransientNotice";
import { FormatPainterBanner } from "./FormatPainterBanner";
import { useFormatPainterStore } from "../state/formatPainterStore";
import { useNoticeStore } from "../state/noticeStore";
import { FileDialog } from "./FileDialog";
import { applyTheme, resolveTheme } from "../theme/themes";
import { useSettingsStore } from "../state/settingsStore";
import { startSilentUpdateChecks } from "./silentUpdateCheck";
import { useUpdaterStore } from "../state/updaterStore";
import { detailPaneOnDemand, detailPanePlacement } from "./detailPane";
import { useOutputStore } from "../state/outputStore";
import { usePermissionsStore } from "../state/permissionsStore";
import { useRuleSetsStore } from "../state/ruleSetsStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useCostCodeStore } from "../state/costCodeStore";
import { startMcpBridge, stopMcpBridge } from "../conductor/mcpBridge";
import { conductor } from "../conductor/actions";
import { startHistoryRecorder, startPermissionsRecorder, startRetentionWatch, useHistoryStore } from "../state/historyStore";
import { entriesForRow } from "../model/history";
import { useCollabStore } from "../state/collabStore";
import { newId } from "../model/ids";
import { formatLag } from "../model/predecessorCell";
import { ScheduleView } from "../render/ScheduleView";
import { CalendarView } from "../render/calendar/CalendarView";
import { BoardView } from "../render/board/BoardView";
import { MilestoneMapView } from "../render/milestoneMap/MilestoneMapView";
import { MediaModal } from "../render/milestoneMap/MediaModal";
import { MenuBar, openMenuSurface } from "./MenuBar";
import { setShellRunner } from "../state/shellActions";
import { AppToolbar } from "./AppToolbar";
import { ColumnDialogHost } from "./ColumnDialog";
import { GanttImageDialogHost } from "./GanttImageDialog";
import { TemplateDialogHost } from "./TemplateDialogs";
import { useTemplatesStore } from "../state/templatesStore";
import { CommandPalette } from "./CommandPalette";
import { OutputPreview } from "./OutputPreview";
import { ActivityBar } from "./panels/ActivityBar";
import { RailResizer } from "./shell/RailResizer";
import { QualityPanel } from "./panels/QualityPanel";
import { ResourcesPanel } from "./panels/ResourcesPanel";
import { LookaheadPanel } from "./panels/LookaheadPanel";
import { CostPanel } from "./panels/CostPanel";
import { ScenariosPanel } from "./panels/ScenariosPanel";
import { RecoveryPanel } from "./panels/RecoveryPanel";
import { BaselinesPanel } from "./panels/BaselinesPanel";
import { ViewsPanel } from "./panels/ViewsPanel";
import { ReportsPanel } from "./panels/ReportsPanel";
import { ReportView } from "./ReportView";
import { DashboardsPanel } from "./panels/DashboardsPanel";
import { PacksPanel } from "./panels/PacksPanel";
import { escapeBelongsToMenuBar, escapeClearsTrace, escapeLeavesLookAhead, escapeLeavesPresentation, escapeMayClosePanel } from "./escLadder";
import { useMilestoneMapViewStore } from "../state/milestoneMapViewStore";
import { hydrateLayout } from "../state/layoutPersistence";
import { AutomationPanel } from "./panels/AutomationPanel";
import { AutomationQuestions } from "./AutomationQuestions";
import { automationActor, startAutomation } from "../conductor/automation";
import { BackupsPanel } from "./panels/BackupsPanel";
import { SearchPanel } from "./SearchPanel";
import { FindReplacePanel } from "./FindReplacePanel";
import { useSearchStore } from "../state/searchStore";
import { DashboardView } from "./DashboardView";
import { SnapshotView } from "./SnapshotView";
import { RulesPanel } from "./panels/RulesPanel";
import { NotificationsPanel } from "./panels/NotificationsPanel";
import { HistoryPanel } from "./panels/HistoryPanel";
import { CommentsPanel } from "./panels/CommentsPanel";
import { useNotificationsStore, startAlertRecorder } from "../state/notificationsStore";
import { matchesFilter } from "../model/arrange";
import { PermissionsPanel } from "./panels/PermissionsPanel";
import { SettingsPanel } from "./SettingsPanel";
import { UpdatePanel } from "./UpdatePanel";
import { WelcomeTour } from "./WelcomeTour";
import { TOUR_CLOSED, shouldAutoShow, tourTransition, type TourEvent, type TourState } from "./tour";
import { setOpenTour, useTourStore } from "../state/tourStore";
import { UnsavedCloseDialog } from "./UnsavedCloseDialog";
import { setShowUpdatePanel } from "./updatePanelSurface";
import { RowDetailFields, RowDetailStubs, DetailSectionTitle, RowFormatProvenance, RowActivity, RowComments, RowEarnedValue, RowSplits } from "./panels/RowDetailPanel";
import type { PanelId } from "../panels/panels";
import { useSheetStore, hasUnsavedWork } from "../store/sheetStore";

/**
 * The `when` context every SHELL key listener evaluates against.
 *
 * ⚠⚠ **`editing` is here because without it every `!editing` clause on a shell
 * chord was INERT.** An unknown context key reads as false (`when.ts`), so
 * `app && !editing` evaluated to `!false` — true — and `Mod+Shift+Space` opened
 * the row detail panel from inside a cell editor, which is precisely what its
 * own binding says it must not do. The clause was correct and unreachable; the
 * grid path supplies the flag and the shell never did.
 *
 * ⚠ Read from the store at EVENT time, not captured in the effect. These
 * listeners are registered once with `[]` deps, so a captured value would be
 * whatever `editing` was at mount and would never change again — a guard that
 * is inert in a second, less visible way.
 */
/**
 * Which of the two panes holds focus, asked of the DOM at event time.
 *
 * ⚠⚠ **`grid: true` WAS HARDCODED, AND IT MADE EVERY `when` CLAUSE NAMING THE
 * GRID A NO-OP.** Thirty bindings say `when: "grid && !editing"`; with `grid`
 * always true that read as `!editing`, so they fired wherever focus was. It cost
 * nothing while the grid was the only focusable surface — and it silently
 * blocked `keymap.md` line 212, because `Mod+-` (*Timescale zoom out*) could
 * never be told apart from `Mod+-` (*Delete row(s)*).
 *
 * ⚠ Deliberately conservative: `grid` is `!timeline`, NOT "the grid has focus".
 * With nothing focused — after a toolbar click, a dialog closing, a fresh load —
 * `grid` stays true and every chord behaves exactly as it did before. The ONLY
 * behaviour that changes is while the timeline itself holds focus, which was
 * unreachable until the Gantt got a `tabIndex` in the same change. **A guard
 * that can only alter a state that did not previously exist cannot regress one
 * that did.**
 *
 * ⚠ `closest()` rather than an identity check: focus lands on the scroller, but
 * a future control inside the timeline should count as the timeline too.
 */
const timelineHasFocus = (): boolean => {
  const el = typeof document === "undefined" ? null : document.activeElement;
  return !!(el && el instanceof Element && el.closest('[data-surface="timeline"]'));
};

const shellContext = () => {
  const timeline = timelineHasFocus();
  return {
    app: true,
    timeline,
    grid: !timeline,
    editing: useSheetStore.getState().editing,
    // ⚠ Which SURFACE this is. `keymap.md` §Reserved hands Mod+N/W/Q/T to the
    // browser on the web build, so a binding can ask rather than assume desktop.
    desktop: isDesktopSurface(),
  };
};

/**
 * The four commands the Views chords may dispatch — `keymap.md` lines 175–178.
 *
 * ⚠ An explicit list, not "whatever the registry resolved". There is no generic
 * dispatch loop in this app by design; see the `Mod+P` note below for the cost
 * of assuming there is.
 */
const VIEW_CHORD_COMMANDS = ["view.splitRatio", "view.board", "view.calendar", "view.dashboard", "view.milestoneMap"];
import { openPanel, setDockBridge, setOpenBoard, setOpenCalendar, setOpenMilestoneMap, setOpenPanel, setShowCalendar } from "../model/viewSurfaces";
import { describe, type FileToSave } from "./resultSentence";
import { useWorkspaceStore } from "../state/workspaceStore";
import { DOCK_PANELS, type DockPanelId } from "../model/workspace";
import { hydrateRecentFiles, useRecentFilesStore } from "../state/recentFilesStore";
import { useKeybindingsStore } from "../state/keybindingsStore";
import { useWorkspaceSettingsStore } from "../state/workspaceSettingsStore";
import { drivingPathForward, drivingPathSummary } from "../engine/schedule/drivingPath";
import { freeFloatConsumer, totalFloatConsumer } from "../engine/schedule/floatConsumers";
import { focusComposer } from "./composerFocus";
import { hasTauri, setUnsaved } from "../ipc/commands";
import { launchAction } from "./startup";
import { shouldAutosave } from "./autosave";
import { canSaveInPlace } from "../platform/file";
import { isWebFileKey } from "../platform/webHandles";
import { isDesktopSurface } from "../state/surface";
import { DataDateProposal } from "./panels/DataDateProposal";
import { isDateProposal } from "./panels/dataDateProposalModel";
import { ConvertTypeProposal } from "./panels/ConvertTypeProposal";
import { isConversionProposal } from "./panels/convertTypeProposalModel";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { hasSubDayDuration } from "../model/scheduleSettings";
import { SpecRef } from "./specRef";

/**
 * Phase 0 shell (plan.md §8).
 *
 * This is the chassis forked from the editor with the PDF domain removed — it
 * proves the theme engine, the settings/profile system, the dockview layout and
 * both shells (Tauri and browser) work before any Sequence feature exists.
 *
 * The panels below are placeholders. render/grid and render/gantt (plan.md §5)
 * replace them in phases 2 and 3; nothing here is a design for either.
 */

function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13 }}>
      <div style={{ color: "var(--text)", fontSize: 15, marginBottom: 8 }}>{title}</div>
      <div style={{ maxWidth: 460, lineHeight: 1.6 }}>{note}</div>
    </div>
  );
}

/**
 * The row detail panel — `spec.md` §3.7, with §4.9 inside it.
 *
 * ⚠ This WAS §4.9's "Why is this date?" panel and still is, as a section: §3.7
 * says the detail panel *contains* it. The dock id, the rail icon and
 * `Ctrl+Shift+Y` are unchanged, so everything that opened Detail still lands on
 * the same answer with the row's fields above it.
 *
 * Every §4.9 field below is read straight off the engine's explanation
 * (invariant 3); nothing here is recomputed, which is the whole reason the
 * passes emit it as they go.
 */
function WhyPanel() {
  const selection = useSheetStore((s) => s.selection);
  const derived = useSheetStore((s) => s.derived);
  const sheet = useSheetStore((s) => s.sheet);
  const select = useSheetStore((s) => s.select);
  const r = selection.rowId ? derived?.tasks.get(selection.rowId) : undefined;
  const rowNumber = (id: string) => sheet.rows.findIndex((x) => x.id === id) + 1;
  const name = (id: string) => String(sheet.rows.find((x) => x.id === id)?.cells[sheet.columns[0].id] ?? id);

  /**
   * §4.2's hour precision is OFF by default, and a sub-day duration is then
   * accepted, echoed here, and ignored by the schedule — see
   * `hasSubDayDuration`, which carries the reasoning and the two wrong ways to
   * key this.
   */
  const durationCol = sheet.columns.find((c) => c.system === "duration");
  const durationCell =
    durationCol && selection.rowId
      ? sheet.rows.find((x) => x.id === selection.rowId)?.cells[durationCol.id]
      : undefined;
  const subDayDuration = hasSubDayDuration(sheet.schedule, durationCell);

  // §3.7 — the panel exists for ANY row; §4.9's explanation is the part that
  // needs a scheduled one. A row with no schedule result still shows its fields,
  // which on a plain table (§1.2) is the whole panel.
  if (!r) {
    return (
      <div style={{ padding: "14px 18px", overflow: "auto", height: "100%" }}>
        {selection.rowId ? (
          <>
            <RowDetailFields />
            <DetailSectionTitle>Why is this date?<SpecRef style="dot">§4.9</SpecRef></DetailSectionTitle>
            <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
              Not scheduled — this row has no computed dates to explain.
            </div>
            {/* ⚠ Shown on an UNSCHEDULED row too. §3.5's rules are not a
                scheduling feature — a plain table (§1.2) can be formatted, and
                "why is this row amber" is just as answerable there. */}
            <RowFormatProvenance />
            {/* §13.4's log, on the unscheduled branch too — a plain table's rows
                are edited exactly as often, and history is not a scheduling
                feature any more than §3.5's rules are. */}
            <RowEarnedValue />
            <RowComments />
            <RowActivity />
            <RowDetailStubs />
          </>
        ) : (
          <Placeholder title="Row detail" note="Select a row." />
        )}
      </div>
    );
  }
  const e = r.explanation;

  /** §4.9 item 1: "Named, and clickable." A named row you cannot jump to is a
   *  reference the reader has to go and find by hand. */
  const RowLink = ({ id, children }: { id: string; children: React.ReactNode }) => (
    <button
      onClick={() => select(id as never, selection.columnId)}
      style={{
        background: "transparent",
        border: 0,
        padding: 0,
        font: "inherit",
        color: "var(--accent, #4a9eff)",
        cursor: "pointer",
        textAlign: "left",
      }}
    >
      {children}
    </button>
  );
  const freeConsumer = derived && selection.rowId ? freeFloatConsumer(derived, selection.rowId) : null;
  const totalConsumer = derived && selection.rowId ? totalFloatConsumer(derived, selection.rowId) : null;

  /**
   * §4.9 item 4's second half, as one clause after the number.
   *
   * ⚠ It reads as a CONSEQUENCE — "spend it and X starts late" — rather than as a
   * label. A reviewer is asking what happens if this slips, and a noun phrase
   * ("bound by row 12") makes them do the last step of the reasoning themselves.
   * ⚠⚠ A row with nothing waiting on it gets a DIFFERENT sentence, not a blank:
   * "0d and something would eat it" and "nothing depends on this row" are opposite
   * readings and the panel must never print one for the other.
   */
  const FloatSpent = ({ consumer }: { consumer: ReturnType<typeof freeFloatConsumer> }) => {
    if (!consumer) return null;
    const a = consumer.against;
    /*
     * ⛔ "SPEND IT" IS THE WRONG VERB AT ZERO, and zero is the commonest case in a
     * real programme — every critical row has it. Seen on the first driven run:
     * "0d — spend it and Row 3 — Blinding starts late" asks the reader to spend
     * something they have none of. ▶ A row with no float has nothing to spend and
     * everything to lose, so it gets the sentence that says that.
     */
    const lead = consumer.days === 0 ? "any slip at all and " : "spend it and ";
    if (a.kind === "projectFinish") {
      return <span style={{ color: "var(--text-dim)" }}>{` — ${lead}the project finish moves`}</span>;
    }
    const others = a.kind === "successor" && a.andOthers > 0 ? ` and ${a.andOthers} other${a.andOthers > 1 ? "s" : ""}` : "";
    const how = a.kind === "successor" ? ` (${a.type})` : a.hops > 1 ? `, ${a.hops} hops on` : "";
    return (
      <span style={{ color: "var(--text-dim)" }}>
        {` — ${lead}`}
        <RowLink id={a.id}>{`Row ${rowNumber(a.id)} — ${name(a.id)}`}</RowLink>
        {how}
        {others}
        {a.kind === "successor" ? " starts late" : " is pushed"}
      </span>
    );
  };

  const Item = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div style={{ display: "flex", gap: 10, padding: "3px 0", fontSize: 12 }}>
      <div style={{ width: 150, flex: "0 0 auto", color: "var(--text-dim)" }}>{label}</div>
      <div style={{ color: "var(--text)" }}>{children}</div>
    </div>
  );
  return (
    <div style={{ padding: "14px 18px", overflow: "auto", height: "100%" }}>
      {/* §3.7's own first clause — every column, hidden ones marked. */}
      <RowDetailFields />
      <DetailSectionTitle>Why is this date?<SpecRef style="dot">§4.9</SpecRef></DetailSectionTitle>
      <div style={{ fontSize: 14, marginBottom: 10, color: "var(--text)" }}>
        {r.start} → {r.finish}
      </div>
      <Item label="Driven by">
        {e.drivingPredecessor ? (
          <RowLink id={e.drivingPredecessor.id}>
            {`Row ${rowNumber(e.drivingPredecessor.id)} — ${name(e.drivingPredecessor.id)} (${e.drivingPredecessor.type}${formatLag(e.drivingPredecessor.lagDays, e.drivingPredecessor.lagElapsed)})`}
          </RowLink>
        ) : (
          "Nothing — this row starts as early as the project allows."
        )}
      </Item>
      {e.otherPredecessors.length > 0 && (
        <Item label="Other predecessors">
          {e.otherPredecessors.map((p) => `Row ${rowNumber(p.id)} (${p.slackDays}d slack)`).join(", ")}
        </Item>
      )}
      {e.bindingConstraint && (
        <Item label="Constraint">{`${e.bindingConstraint.type} — ${e.bindingConstraint.effect}`}</Item>
      )}
      <Item label="Calendar">{`${e.calendar.id} (from the ${e.calendar.source})`}</Item>
      {/*
        * §4.9 item 4 is "Total and free float, AND WHAT WOULD CONSUME THEM". The
        * two numbers alone were the least actionable lines in this panel: `7d`
        * says how much room there is and nothing about what holds the other end,
        * which is the half a reviewer came to find out.
        *
        * ⚠⚠ The two floats have DIFFERENT subjects and that is the point — free
        * float against this row's own successor, total float against the far end
        * of the chain it drives, often a row it has no link to. Both come from
        * the engine's own arithmetic rather than being derived a second time here.
        */}
      {/*
        * ⚠ BLANK on a finished row — the engine gives `null`, no float, as the established
        * schedulers show it (ruled 2026-10-02; it read `0d`).
        * The consumers are null too, so no "spend it and…" clause follows.
        */}
      <Item label="Total float">
        {r.totalFloat !== null && (
          <span style={{ color: r.totalFloat < 0 ? "var(--danger)" : undefined }}>
            {r.totalFloat}d{r.critical ? " — critical" : ""}
          </span>
        )}
        <FloatSpent consumer={totalConsumer} />
      </Item>
      <Item label="Free float">
        {r.freeFloat !== null && `${r.freeFloat}d`}
        <FloatSpent consumer={freeConsumer} />
      </Item>
      {e.nonWorkingDaysInSpan.length > 0 && (
        <Item label="Non-working days">
          {e.nonWorkingDaysInSpan.length} inside the span ({e.nonWorkingDaysInSpan.slice(0, 4).join(", ")}
          {e.nonWorkingDaysInSpan.length > 4 ? "…" : ""})
        </Item>
      )}
      {e.progress && (
        <Item label="Progress">
          {`${e.progress.status}, ${e.progress.remainingDays}d remaining`}
          {subDayDuration && " — planned as a whole day (hour precision is off)"}
        </Item>
      )}
      {e.manualConflict && (
        <Item label="⚠ Manual conflict">
          <span style={{ color: "var(--danger)" }}>{e.manualConflict}</span>
        </Item>
      )}
      {e.deadlineMissed && (
        <Item label="⚠ Deadline">
          <span style={{ color: "var(--danger)" }}>
            {`${e.deadlineMissed.byDays}d past ${e.deadlineMissed.deadline}`}
          </span>
        </Item>
      )}

      {/* §4.9 item 5 — "the chain to the project finish, walkable one hop at a
          time". Items 1–4 say why this row sits where it does; this says what a
          day lost here costs, which is the sentence that ends the argument. */}
      {(() => {
        if (!derived || !selection.rowId) return null;
        const path = drivingPathForward(derived, selection.rowId);
        const s = drivingPathSummary(path);
        if (s.hops === 0) {
          return (
            <Item label="Chain forward">
              <span style={{ color: "var(--text-dim)" }}>
                Nothing is driven by this row — it is the end of its chain.
              </span>
            </Item>
          );
        }
        return (
          <div style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid var(--border)" }}>
            <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 4 }}>
              Chain forward — {s.hops} hop{s.hops === 1 ? "" : "s"} to {s.endDate}
              {s.criticalThroughout ? (
                <span style={{ color: "var(--danger)" }}>
                  {" "}· critical throughout, so a day lost here is a day lost at the end
                </span>
              ) : (
                <span> · there is float on this route</span>
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center", fontSize: 12 }}>
              {path.map((h, i) => (
                <span key={h.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  {i > 0 && (
                    <span style={{ color: "var(--text-dim)" }}>
                      {`→${h.type ?? ""}${formatLag(h.lagDays ?? 0, h.lagElapsed)}→`}
                    </span>
                  )}
                  <RowLink id={h.id}>
                    <span style={{ color: h.critical ? "var(--danger)" : undefined }}>
                      {rowNumber(h.id)} {name(h.id)}
                    </span>
                  </RowLink>
                </span>
              ))}
            </div>
          </div>
        );
      })()}

      {/* §4.2's split task — the row's pauses, each to lengthen, shorten or remove. */}
      <RowSplits />

      {/* §3.8's other half. §4.9 above answers "why is this DATE"; this answers
          "why does this row LOOK like this", and the spec asks for both in the
          same breath — "the same question §4.9 answers for dates". */}
      <RowFormatProvenance />

      {/* §8.5's earned value, above the conversation: it is a fact about the row
          and belongs with the other facts, not among the discussion of them. */}
      <RowEarnedValue />

      {/* §13.1's thread, above the log: a conversation is what somebody opens
          the panel for, and the audit trail is what they consult. */}
      <RowComments />

      {/* §13.4's activity log — D16's local half. */}
      <RowActivity />

      {/* §3.7's remaining three parts, each naming what blocks it. */}
      <RowDetailStubs />
    </div>
  );
}

/**
 * Where a dispatched action's RESULT goes.
 *
 * A menu that runs `schedule.checkQuality` and shows nothing is a menu that
 * appears broken. Read actions return data, so something has to display it —
 * and until §12's report surfaces exist, honest JSON beats a silent no-op.
 */
/**
 * A result that IS a file — §12.11's CSV and ICS exports.
 *
 * ⚠⚠ **The action returns text and does NOT write the file**, deliberately:
 * `file.exportCsv` is dispatchable by an agent, and an action that opens a file
 * chooser cannot be. So the saving lives here, on the surface where a person is.
 *
 * ⚠ Without this the menu item would dispatch, a wall of CSV would appear in
 * this panel, and nothing would be written — which is how `output.exportPdf`
 * still behaves from the menu today (it renders base64). A menu item ending in
 * "…" promises a chooser.
 */
type Saveable = {
  filename: string;
  mime: string;
  artifact: "csv" | "ics" | "xlsx" | "schedulexml" | "xer" | "pdf" | "svg" | "png" | "json" | "zip" | "amsq";
  /** Text formats. ⚠ Exactly one of `text` and `base64` is ever present. */
  text?: string;
  /** Binary formats — a workbook is bytes, and JSON is not. */
  base64?: string;
  /**
   * §17.3's fidelity report — "what came across, what was approximated, and what
   * has no equivalent".
   *
   * ⚠⚠ **Optional on the TYPE and required in practice**, because an export
   * action that stops attaching one would otherwise fail nowhere: this panel is
   * the only place a PERSON sees it. The action tests in
   * `conductor/exportFidelity.test.ts` are what actually hold the three
   * exporters to it.
   */
  summary?: string;
  fidelity?: FidelityReport;
};

function isSaveable(v: unknown): v is Saveable {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.filename === "string" &&
    typeof r.mime === "string" &&
    (typeof r.text === "string" || typeof r.base64 === "string") &&
    (r.artifact === "csv" || r.artifact === "ics" || r.artifact === "xlsx" || r.artifact === "schedulexml" || r.artifact === "xer")
  );
}

/** base64 → bytes, so a workbook is written as the bytes it is. */
function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * §17.3's report, as a person reads it — shared by EXPORT and IMPORT.
 *
 * ⛔⛔ **EXTRACTED 2026-09-23, BECAUSE ONLY EXPORTS HAD IT.** This JSX lived inside
 * `SaveableResult`, so a report reached a person only when the result was a
 * FILE. All four importers — CSV, Schedule XML, spreadsheet and XER — return
 * `{ summary, report }`, matched none of `ActionResult`'s renderers, and fell
 * through to a raw `JSON.stringify` dump. §17.3 says "Import AND export both
 * produce a fidelity report"; both produced one, and only one was ever shown.
 *
 * ⚠ The 2026-09-17 handoff recorded the XER import's report as rendering —
 * *"91 rows from [vendor] XER · 1 approximated · 81 dropped"*. That line is the
 * `summary` FIELD, the first string inside the JSON. Quoting it made a dump read
 * like a report.
 *
 * ⚠ Moved verbatim, so an export renders exactly as before: `carried` entries are
 * not listed, because a list of everything that went fine is what trains people
 * to stop reading it.
 */
function FidelityEntries({ summary, report }: { summary?: string; report: FidelityReport }) {
  return (
    <div style={{ marginTop: 8, fontSize: 11 }}>
      <div style={{ color: "var(--text-dim)" }}>{summary}</div>
      {report.entries
        .filter((e) => e.level !== "carried")
        .map((e) => (
          <div key={`${e.level}:${e.what}`} style={{ marginTop: 4, lineHeight: 1.45 }}>
            <span style={{ color: e.level === "dropped" ? "var(--danger)" : "var(--warning, #f5b301)" }}>
              {e.level === "dropped" ? "✕" : "≈"}
            </span>{" "}
            <span style={{ color: "var(--text)" }}>
              {e.what}
              {e.count > 1 ? ` (${e.count})` : ""}
            </span>
            <div style={{ color: "var(--text-dim)", paddingLeft: 14 }}>{e.detail}</div>
          </div>
        ))}
    </div>
  );
}

/** How many unreadable values to list before summarising the rest. */
const FAILURES_SHOWN = 12;

/**
 * What an import brought across — the same report an export shows, plus the two
 * things only an import has.
 *
 * ⚠ **VALUES that could not be read** (`report.failures`). The row is still
 * imported — `fidelity.ts` records that choice and why — so each line says WHICH
 * value, on which line, and why, rather than implying a missing row. That wording
 * has shipped wrong once already: "2 could not be read" beside "5 rows" sent a
 * scheduler hunting for two rows that had all landed.
 *
 * ⚠⚠ **A CLEAN IMPORT SAYS SO.** When nothing is listed and nothing failed, an
 * empty box under a summary reads as a report that failed to load. So it states the
 * positive claim instead of drawing nothing.
 */
function ImportResult({ value }: { value: ImportResultValue }) {
  const { report } = value;
  const shown = report.failures.slice(0, FAILURES_SHOWN);
  /*
   * ⚠⚠ "Clean" is judged by WHAT IS ON SCREEN, not by `needsAttention`, and not
   * only because `ui` may not import `io`'s values (plan.md §5 — the first version
   * did, and `architecture.test.ts` refused it). `needsAttention` counts a
   * `preserved` entry as clean, but `FidelityEntries` LISTS it — so that condition
   * could print "everything came across" directly under a line saying otherwise.
   * The sentence is true exactly when nothing above it is.
   */
  const nothingListed = report.entries.every((e) => e.level === "carried") && report.failures.length === 0;
  return (
    <div style={{ padding: "8px 10px", fontSize: 12 }}>
      <FidelityEntries summary={value.summary} report={report} />
      {nothingListed && (
        <div style={{ marginTop: 6, fontSize: 11, color: "var(--text-dim)" }}>
          Everything in the file came across.
        </div>
      )}
      {shown.length > 0 && (
        <div style={{ marginTop: 6, fontSize: 11 }}>
          {/* ⚠ No heading: the summary line directly above already says how many
              values could not be read AND that the rows were kept. A first version
              repeated both in a second sentence — found by looking at it, not by a test. */}
          {shown.map((f, i) => (
            <div key={`${f.line}:${i}`} style={{ color: "var(--text-dim)", paddingLeft: 14, marginTop: 2 }}>
              line {f.line}: {f.reason}
            </div>
          ))}
          {report.failures.length > shown.length && (
            <div style={{ color: "var(--text-dim)", paddingLeft: 14, marginTop: 2 }}>
              …and {report.failures.length - shown.length} more
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SaveableResult({ value }: { value: Saveable }) {
  const [note, setNote] = useState<string | null>(null);
  const save = async () => {
    let written: string | null;
    try {
      written = await saveArtifact({
        defaultName: value.filename,
        data: value.base64 !== undefined ? fromBase64(value.base64) : (value.text ?? ""),
        mime: value.mime,
        format: ARTIFACT_FORMATS[value.artifact],
        title: "Export",
      });
    } catch (e) {
      return setNote(`Could not write the file: ${e instanceof Error ? e.message : String(e)}`);
    }
    // ⚠ Cancelling is not exporting, and must not report success.
    // ⚠ On the web the file is a DOWNLOAD — `saveArtifact` returns its name, not a path it wrote
    //   (WEB_PARITY.md #10) — so the note says where it actually went.
    setNote(written ? (hasTauri() ? `Written to ${written}` : `Downloaded ${written}.`) : "Export cancelled.");
  };
  // ⚠⚠ **Measured in BYTES, not string length** — see `ui/artifactBytes.ts`.
  // `(text).length` counts UTF-16 code units, so an em-dash in the schedule's
  // name made this read 4,181 beside a file of 4,185.
  const size = artifactByteLength(value);
  return (
    <div style={{ padding: "8px 10px", fontSize: 12 }}>
      <button onClick={save} style={{ font: "inherit", padding: "4px 10px", cursor: "pointer" }}>
        Save {value.filename}…
      </button>
      <span style={{ marginLeft: 10, color: "var(--text-dim)" }}>
        {size.toLocaleString()} bytes
      </span>
      {note && <div style={{ marginTop: 6, color: "var(--text-dim)" }}>{note}</div>}
      {/**
        * §17.3 — "Import and export both produce a fidelity report: what came
        * across, what was approximated, and what has no equivalent."
        *
        * ⚠⚠ **Export produced none until 2026-08-21.** The report module was
        * built, correct, and wired only to the two importers, so a scheduler
        * sending a workbook to a client was never told that it carries no
        * formulas — or, worse, that an .ics file will never update itself.
        *
        * ⚠ ABOVE the preview and below the Save button, deliberately. What was
        * lost is the thing to read before deciding to send the file, and putting
        * it under 2,000 characters of CSV is the same as not showing it.
        *
        * ⚠ `carried` entries are NOT listed. A reader scanning this needs what
        * changed; a list of everything that went fine is what trains people to
        * stop reading it — the same judgement the gutter comment badge makes by
        * not drawing a zero.
        */}
      {value.fidelity && <FidelityEntries summary={value.summary} report={value.fidelity} />}
      {/* ⚠ No preview for a binary artifact: a <pre> of workbook bytes is
          noise, and worse, it looks like corruption. */}
      {/* ⚠ Only formats a PERSON reads as text. An SVG's text is markup and the
          schedule-status file's is JSON — previewing either puts back exactly the raw
          dump `resultSentence.ts` exists to remove. */}
      {value.text !== undefined && value.artifact !== "svg" && value.artifact !== "json" && (
        <pre style={{ marginTop: 8, maxHeight: 160, overflow: "auto", fontSize: 11 }}>
          {value.text.slice(0, 2000)}
          {value.text.length > 2000 ? "\n…" : ""}
        </pre>
      )}
    </div>
  );
}

/** A finished action, as the sentence `resultSentence.ts` wrote for it. */
function DescribedMessage({ text, lines, error }: { text: string; lines?: string[]; error?: boolean }) {
  return (
    <div style={{ padding: "8px 10px", fontSize: 12, color: error ? "var(--danger)" : "var(--text)" }}>
      {error && <span aria-hidden>⚠ </span>}
      {text}
      {lines && lines.length > 0 && (
        <div style={{ marginTop: 6, fontSize: 11, color: "var(--text-dim)", whiteSpace: "pre-wrap" }}>
          {lines.join("\n")}
        </div>
      )}
    </div>
  );
}

/** A file `resultSentence.ts` found in a result, in the shape the Save renderer takes. */
function toSaveable(f: FileToSave): Saveable {
  return { filename: f.filename, mime: f.mime, artifact: f.artifact, text: f.text, base64: f.base64 };
}

function ActionResult({
  title,
  value,
  action,
  onClose,
}: {
  title: string;
  value: unknown;
  action: string;
  onClose: () => void;
}) {
  const described = describe(action, value);
  return (
    <div
      style={{
        flex: "0 0 auto",
        maxHeight: "34%",
        overflow: "auto",
        borderTop: "1px solid var(--border)",
        background: "var(--bg-panel)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "5px 10px",
          borderBottom: "1px solid var(--border)",
          fontSize: 11,
          color: "var(--text-dim)",
        }}
      >
        <strong style={{ color: "var(--text)" }}>{title}</strong>
        <span style={{ flex: 1 }} />
        <button
          onClick={onClose}
          style={{ background: "transparent", border: 0, color: "var(--text-dim)", cursor: "pointer", font: "inherit" }}
        >
          ✕
        </button>
      </div>
      {/* ⚠ §4.7 before the generic JSON. `schedule.setDataDate` is guarded and
          returns a diff that MUST be acceptable — the consent copy promises it
          — so it gets invariant 4's renderer rather than a <pre>. */}
      {/* §12.11's exports are FILES, so they get a Save rather than a <pre>. */}
      {isSaveable(value) ? (
        <SaveableResult value={value} />
      ) : isDateProposal(value) ? (
        <DataDateProposal value={value} />
      ) : /* ⚠ §2.2's conversion, for the same reason as the data date one
             above: `column.convertType` is guarded and its consent copy
             promises an acceptable proposal, so it gets a renderer with an
             accept rather than a <pre>. */
        isConversionProposal(value) ? (
        <ConvertTypeProposal value={value} />
      ) : isShortcuts(value) ? (
        <ShortcutsTable value={value} />
      ) : /* ⚠ All four importers return `{ summary, report }` and this is the only
             place a person sees it — before 2026-09-23 it fell to the <pre>. */
        isImportResult(value) ? (
        <ImportResult value={value} />
      ) : described?.kind === "message" ? (
        <DescribedMessage text={described.text} lines={described.lines} />
      ) : described?.kind === "error" ? (
        <DescribedMessage text={described.text} error />
      ) : described?.kind === "files" ? (
        <div>
          {described.note && <DescribedMessage text={described.note} />}
          {described.files.map((f) => (
            <SaveableResult key={f.filename} value={toSaveable(f)} />
          ))}
        </div>
      ) : (
        <pre
          style={{
            margin: 0,
            padding: "8px 10px",
            fontSize: 11,
            lineHeight: 1.5,
            color: "var(--text)",
            whiteSpace: "pre-wrap",
          }}
        >
          {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  );
}

/**
 * Whether two action results say the same thing.
 *
 * Structural rather than referential: a handler that rebuilds its return value
 * every call — which is all of them — would never compare equal by identity,
 * and the toggle above would never fire.
 */
function sameResult(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    // A cyclic or unserialisable result is not a reference document; treat it as
    // changed so it is shown rather than silently swallowed.
    return false;
  }
}

interface ShortcutsValue {
  bound: { chord: string; title: string; when: string }[];
  unwired: { chord: string; title: string; why: string }[];
}

/**
 * ⚠ The ONE action result that gets a view instead of the JSON dump.
 *
 * Every other action returns something an agent reads and a person glances at;
 * this one is a reference a person actually reads, and a keyboard reference
 * rendered as JSON is a reference nobody uses. The action still returns
 * structured data — the agent-facing contract is unchanged (A13) — this is only
 * how it is drawn.
 */
function isShortcuts(v: unknown): v is ShortcutsValue {
  return (
    typeof v === "object" && v !== null && Array.isArray((v as ShortcutsValue).bound) &&
    Array.isArray((v as ShortcutsValue).unwired)
  );
}

function ShortcutsTable({ value }: { value: ShortcutsValue }) {
  const cell: React.CSSProperties = { padding: "2px 10px", verticalAlign: "top" };
  const chord: React.CSSProperties = {
    ...cell,
    fontFamily: "ui-monospace, monospace",
    whiteSpace: "nowrap",
    color: "var(--text)",
  };
  return (
    <div style={{ padding: "6px 0", fontSize: 12 }}>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <tbody>
          {value.bound.map((b, i) => (
            <tr key={`b${i}`}>
              <td style={chord}>{b.chord}</td>
              <td style={cell}>{b.title}</td>
              {/* ⚠ In words — the clause ("app && !editing") is for keybindings files and agents. */}
              <td style={{ ...cell, color: "var(--text-dim)" }}>{describeWhen(b.when)}</td>
            </tr>
          ))}
          {value.unwired.length > 0 && (
            <tr>
              <td colSpan={3} style={{ ...cell, color: "var(--text-dim)", paddingTop: 10 }}>
                Planned and not wired yet — shown so a
                missing key is a known gap rather than a mystery:
              </td>
            </tr>
          )}
          {value.unwired.map((u, i) => (
            <tr key={`u${i}`} style={{ opacity: 0.55 }}>
              <td style={chord}>{u.chord}</td>
              <td style={cell}>{u.title}</td>
              <td style={{ ...cell, color: "var(--text-dim)" }}>{u.why}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The dock's four panels — and **the line §18.2's `theme.scale` must not
 * cross**, drawn here because this is where a fifth one gets added.
 *
 * ⚠⚠ `schedule`, `calendar` and `board` are `render/` — **they are the
 * schedule, and they must never scale.** The setting's own hint promises
 * exactly that, and the Gantt hit-tests from `getBoundingClientRect`.
 * `detail` is `ui/` chrome (`WhyPanel` is defined in this file), so it opts in.
 *
 * ⚠ Wrapped HERE rather than inside `WhyPanel`, which has two return branches
 * and would need the class on both. Wrapping at the map also puts the boundary
 * in front of whoever adds the next panel, instead of in a file they will not
 * open. `ui/uiScale.test.ts` fails if a `render/` view ever picks up the class.
 */
/**
 * §6.5 — the edge the Milestone Map opens on, under the schedule. ⚠ NOT the Detail pane's edge,
 * which is a setting (`detailPane.ts`, guarded by `detailPane.test.ts` against a hard-coded
 * direction): the map has no such setting, and a constant here says so rather than a bare literal.
 */
const MAP_EDGE = "below" as const;

const components = {
  schedule: () => <ScheduleView />,
  detail: () => (
    <div className={UI_SCALE_CLASS} style={{ height: "100%" }}>
      <WhyPanel />
    </div>
  ),
  calendar: () => <CalendarView />,
  board: () => <BoardView />,
  // §6.5 — `render/`, so like the three above it never takes `theme.scale`. Its exports are
  // written through `platform/`'s one save path, handed in because `render/` may not import it.
  map: () => (
    <MilestoneMapView
      save={(kind, defaultName, data, mime) => saveArtifact({ defaultName, data, mime, format: ARTIFACT_FORMATS[kind], title: "Export milestone map" })}
    />
  ),
};

export default function App() {
  const theme = useSettingsStore((s) => s.settings.theme);
  /*
   * ⚠ The row is SHORTER when the system bar carries the menus, because then it holds only the
   * theme and profile pickers. Keyed on INSTALLED rather than the platform, for the reason
   * `nativeMenu.ts` records: a failed `set_app_menu` must leave the full menu bar showing.
   */
  const nativeMenuBar = useNativeMenuBar();

  const documentOpen = useSheetStore((s) => s.documentOpen);
  /**
   * ⚠ A schedule opened from the start screen puts keyboard focus on its GRID (2026-10-06, the
   * accessibility pass). The button pressed unmounts with the start screen, focus fell to <body>,
   * and the app's keys do not reach <body>: a keyboard user pressed Enter on Worked example and
   * every key after it did nothing. Only focus left on <body> is moved — a dialog the opening
   * raised keeps it. The grid mounts inside the dock a frame or two later, so it is polled briefly.
   */
  useEffect(() => {
    if (!documentOpen) return;
    let tries = 0;
    let raf = 0;
    const land = () => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const grid = document.querySelector<HTMLElement>(".grid-root");
      if (grid) grid.focus();
      else if (++tries < 30) raf = requestAnimationFrame(land);
    };
    raf = requestAnimationFrame(land);
    return () => cancelAnimationFrame(raf);
  }, [documentOpen]);
  const [actionResult, setActionResult] = useState<[string, unknown, string] | null>(null);
  /**
   * ⛔⛔ Where a finished action's result goes — decided HERE, before the panel opens.
   *
   * Until 2026-09-23 every result opened `ActionResult`, and 100 of 137 menu items
   * showed a person raw JSON — including every rail panel opened from the View menu,
   * whose JSON landed on top of the panel it had just opened. `describe` says whether
   * the visible change is the feedback (quiet), whether the data belongs in a rail
   * panel that already shows it properly, or what sentence to show.
   *
   * ⚠ A quiet result CLOSES a stale panel rather than leaving it: the panel describes
   * the LAST action, and "Saved plan.amsq.json" still showing after an Undo is a claim
   * about something that is no longer the latest thing that happened.
   */
  const showResult = (title: string, result: unknown, action: string) => {
    const d = describe(action, result);
    // ⚠ A copy that FAILED must not sit under an earlier copy's "Copied …" notice — found by looking
    // at the fallback beside a notice still claiming success.
    if (action === "output.copyImage") useNoticeStore.getState().dismiss();
    if (d?.kind === "quiet") return setActionResult(null);
    if (d?.kind === "panel") {
      openPanel(d.panel);
      return setActionResult(null);
    }
    // The effect is off screen (the clipboard), so one line in the transient notice says it happened.
    if (d?.kind === "notice") {
      useNoticeStore.getState().show(d.text);
      return setActionResult(null);
    }
    setActionResult((current) =>
      current && current[0] === title && sameResult(current[1], result) ? null : [title, result, action],
    );
  };
  /**
   * A context menu's request to run an action as the menu bar does — `state/shellActions.ts` (the
   * timeline's right-click ▸ *Copy Gantt as image* / *Export Gantt as PNG…*, 2026-10-07). A surface
   * item opens its surface (`openMenuSurface`, the menu bar's own); anything else is dispatched and
   * its result told through `showResult`, exactly as a menu-bar click's is.
   * ⚠ Through a ref: published once, it must reach the `showResult` of the latest render.
   */
  const showResultRef = useRef(showResult);
  showResultRef.current = showResult;
  useEffect(() => {
    setShellRunner((action, label) => {
      void (async () => {
        const opened = await openMenuSurface(
          { action, label },
          {
            // ⚠ The calendar editor and the baseline picker belong to the menu bar's own state; no
            // context menu offers them. Said rather than silently ignored should one ever ask.
            calendar: () => useNoticeStore.getState().show(`${label} opens from the menu bar.`, { tone: "refusal", undoAfter: null }),
            baseline: () => useNoticeStore.getState().show(`${label} opens from the menu bar.`, { tone: "refusal", undoAfter: null }),
            panel: async (p, l) => {
              const r = await conductor.dispatch(`panel.${p}`, {});
              showResultRef.current(l, r.ok ? r.result : { error: r.error }, `panel.${p}`);
            },
          },
        );
        if (opened) return;
        const r = await conductor.dispatch(action, {});
        showResultRef.current(label, r.ok ? r.result : { error: r.error }, action);
      })();
    });
    return () => setShellRunner(null);
  }, []);
  // The rail's current panel. `null` closes the drawer entirely, which is what
  // clicking the active icon again should do.
  const [panel, setPanel] = useState<PanelId | null>(null);
  /**
   * §5's update panel. ⚠ Deliberately NOT derived from the updater store's stage: the silent
   * interval check sets that stage, and a modal that opened itself would land in front of
   * somebody mid-edit the moment a release was published. A person opens this — see
   * `updatePanelSurface.ts`.
   */
  const [updatePanelOpen, setUpdatePanelOpen] = useState(false);
  /**
   * ⛔ The SILENT update check — Redline's effect, ported 2026-10-01. Before it, nothing but Help ▸
   * Check for Updates… ever asked, so an installed copy never offered a release (reported 2026-10-01: it
   * was not working on macOS and Linux). It only sets the store's stage; the panel still waits for a person.
   * See `silentUpdateCheck.ts`.
   */
  useEffect(
    () =>
      startSilentUpdateChecks(
        (now, autoCheck) => useUpdaterStore.getState().runCheck(now, autoCheck),
        () => useSettingsStore.getState().settings.updates.autoCheck,
      ),
    [],
  );
  /*
   * ## ⚠⚠ ONE QUESTION, TWO ASKERS — closing the window, and installing an update
   *
   * Both mean "this application is about to exit and the schedule is unsaved", and the update
   * panel's own note has always said the restart must be *"exactly as careful as quitting"*. The
   * moment quitting gained Save / Don't save / Cancel, a two-way `ask()` on the update path made
   * the updater the LESS careful of the two — the same defect, one door along.
   *
   * ▶ So the pending decision is held once, as a resolver. Whoever asked gets the answer.
   */
  const [exitAsk, setExitAsk] = useState<{ resolve: (safe: boolean) => void } | null>(null);
  /**
   * Close whatever the rail has open, in BOTH places that know about it.
   *
   * ⚠⚠ **`setRailOpen` is not bookkeeping — D11 snapshots it into a workspace
   * profile**, so clearing `panel` alone leaves the store saying Settings is
   * open. Found by driving on 2026-08-30: Escape dismissed the modal and
   * `rail.open` still read `"settings"`, which meant a profile saved after
   * closing Settings recorded it as the open drawer and would have reopened the
   * modal on apply. The rail's own toggle has always written both; the modal's
   * close was a second exit that only wrote one.
   *
   * ⚠ The ⚙'s `aria-pressed` reads `panel`, not the store, so the button looked
   * right the whole time — the disagreement was invisible on screen and only
   * visible in the state.
   */
  const closePanel = useCallback(() => {
    setPanel(null);
    useWorkspaceStore.getState().setRailOpen(null);
  }, []);
  /**
   * The rail drawer's width.
   *
   * ⚠ Two sources on purpose: the workspace store is the durable one (a profile
   * captures it, D11), and `dragWidth` is the live one that exists only while
   * the pointer is down. Writing every pointer move into the store would
   * re-render every subscriber of it a few hundred times to move a divider; see
   * `RailResizer`.
   */
  const storedRailWidth = useWorkspaceStore((s) => s.workspace.rail.width);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const railWidth = dragWidth ?? storedRailWidth;
  const dockApi = useRef<DockviewReadyEvent["api"] | null>(null);
  /** Set by `onReady`. ⚠ State, not a ref — the effect below has to re-run on it. */
  const [dockReady, setDockReady] = useState(false);
  /** §18.2.1's Interface ▸ Layout waits on this — see `settingsStore.hydrated`. */
  const settingsHydrated = useSettingsStore((s) => s.hydrated);

  /**
   * §12.5 — output templates are workspace assets and outlive the session.
   *
   * ⚠ Hydrated once, and AFTER first paint rather than blocking it: the shipped
   * families are already in the store, so the preview has something to draw
   * immediately and the saved set merges in when it arrives.
   */
  /**
   * §18.2.1's General ▸ General — **what opens on launch**.
   *
   * ⛔⛔ **WAITS ON `settingsHydrated`, AND THAT IS NOT OPTIONAL.** `sheetStore`
   * builds `demoSheet()` in its initialiser at module load, while
   * `settingsStore.hydrate()` is an async IPC read that lands after first paint.
   * Reading the choice any earlier reads `DEFAULT_SETTINGS` and the person's own
   * answer never arrives — **precisely the defect `layout.detailPane` shipped
   * with**, where the control worked, the value reached `settings.json`, and the
   * launch it governed had already happened.
   *
   * ⚠⚠ **ONCE, and never again**: `applied` guards the ref rather than the
   * effect's dependency list, because `settingsHydrated` can flip more than once
   * in a session (a workspace standard arriving re-resolves the settings) and
   * re-applying a launch choice mid-session would throw away live work.
   *
   * ⚠ The decision itself is `ui/startup.ts`, which is testable; this only
   * spends it. **`touched` is what stops it racing the person** — hydration
   * lands after paint, so an edit may already be in progress.
   */
  const launchApplied = useRef(false);
  useEffect(() => {
    if (!settingsHydrated || launchApplied.current) return;
    launchApplied.current = true;
    const store = useSheetStore.getState();
    const action = launchAction({
      choice: useSettingsStore.getState().settings.files.onLaunch,
      mostRecent: useRecentFilesStore.getState().recent[0]?.path ?? null,
      // ⚠ The undo stack AND the dirty flag: a paste that was undone leaves the
      // stack non-empty with nothing on screen to show for it, and an import
      // marks the sheet dirty without touching `past`.
      touched: store.past.length > 0 || store.dirty,
      // ⚠ The web can reopen a kept File System Access handle (2026-09-23) — never a path.
      canOpenPath: hasTauri() || isWebFileKey(useRecentFilesStore.getState().recent[0]?.path ?? ""),
    });
    if (action.kind === "blank") store.newSheet();
    else if (action.kind === "open") void store.openRecent(action.path, { canAsk: false });
  }, [settingsHydrated]);

  /**
   * §18.2.1's General ▸ General — **autosave**.
   *
   * ⚠⚠ **THE IN-FLIGHT FLAG IS A REF, NOT STORE STATE**, and deliberately: it is
   * a fact about THIS timer, not about the document. Putting it in the store
   * would make every consumer re-render on it and would let a manual `save()`
   * from the File menu block the timer for reasons the timer cannot see.
   *
   * ⚠ The interval is fixed at 30s and the CADENCE is checked inside, rather
   * than re-creating the interval whenever the setting changes: a timer rebuilt
   * on every keystroke-driven settings read would never fire. `shouldAutosave`
   * owns the arithmetic and is tested; this only asks it.
   *
   * ⛔ It waits on `settingsHydrated` for the reason the launch effect above
   * does — a cadence read before hydration reads the default, which is `0`, and
   * autosave would silently never start.
   */
  const autosaveInFlight = useRef(false);
  const lastAutosave = useRef<number | null>(null);
  useEffect(() => {
    if (!settingsHydrated) return;
    const tick = async () => {
      const store = useSheetStore.getState();
      const verdict = shouldAutosave({
        everyMinutes: useSettingsStore.getState().settings.files.autosaveMinutes,
        hasPath: store.path !== null,
        writesInPlace: canSaveInPlace(store.sheet),
        dirty: store.dirty,
        saving: autosaveInFlight.current,
        sinceLastMs: lastAutosave.current === null ? null : Date.now() - lastAutosave.current,
      });
      // ⚠ The clock starts at the first tick AFTER autosave is switched on, not
      // at mount: otherwise turning it on mid-session fires immediately, which
      // reads as the setting having saved without being asked.
      if (lastAutosave.current === null) lastAutosave.current = Date.now();
      if (!verdict.save) return;
      autosaveInFlight.current = true;
      try {
        await store.save();
        lastAutosave.current = Date.now();
      } finally {
        // ⚠ In a `finally`: a save that THREW must not wedge autosave off for
        // the rest of the session. `save()` already records `ioError` itself.
        autosaveInFlight.current = false;
      }
    };
    const id = setInterval(() => void tick(), 30_000);
    return () => clearInterval(id);
  }, [settingsHydrated]);

  useEffect(() => {
    void useOutputStore.getState().hydrate();
    // §14's authored rules are workspace assets too, and hydrate the same way.
    void usePermissionsStore.getState().hydrate();
    // §3.8 / §18.4's named standards, likewise. ⚠ Nothing is seeded for these,
    // so an empty list before this resolves is the correct state, not a gap.
    void useRuleSetsStore.getState().hydrate();
    // §18.4's saved schedule templates — the same workspace shelf.
    void useTemplatesStore.getState().hydrate();
    // §7.1's resource pool — workspace-level for the same reason (§18.1 lists it
    // beside billing and members) and seeded with nothing, for the same reason
    // as the standards above: there is no house crew anybody could ship.
    void useResourcePoolStore.getState().hydrate();
    // §8.3's chart of accounts, workspace-level for the same reason.
    void useCostCodeStore.getState().hydrate();
    // The shell layout (rail, menus, toolbar) and the saved profiles — never saved until 2026-09-24; see there.
    void hydrateLayout();
  }, []);

  // §6.2's bar context menu opens the Rules panel; `render/` cannot reach this
  // component's state, so the shell registers the opener (see viewSurfaces).
  useEffect(() => {
    // ⚠ `setOpenPanel` used to be registered here and is now published beside
    // the dock togglers below — it needs `showDockPanel`, which does not exist
    // until the dock does.
  }, []);

  /**
   * The MCP bridge — ROADMAP 3.11, `spec.md` §15.5.
   *
   * ⚠ **`startMcpBridge` had never been called.** `conductor/mcpBridge.ts` was
   * forked complete and `settings.ai.mcpBridge` gated it, so the setting was a
   * switch wired to nothing: turning it on did exactly as much as leaving it
   * off. Forked from the editor's own effect, which is where the pattern comes
   * from.
   *
   * Opt-in and local-only: off unless the setting says otherwise, and it dials
   * OUT to `mcp-server/` because a webview cannot host a server.
   */
  useEffect(() => {
    const apply = () => {
      const b = useSettingsStore.getState().settings.ai.mcpBridge;
      if (b.enabled && b.url) startMcpBridge(b.url);
      else stopMcpBridge();
    };
    apply();
    const unsub = useSettingsStore.subscribe(apply);
    return () => {
      unsub();
      // ⚠ Always stop on unmount, even when the setting is on — a live socket
      // outliving the component would keep answering dispatches against a store
      // nothing is rendering.
      stopMcpBridge();
    };
  }, []);

  /**
   * §13.4's history recorder — `plan.md` D16's local half.
   *
   * ⚠ **Started here because a recorder nothing starts is the shape this product
   * keeps producing**: `startMcpBridge` above was a switch wired to nothing until
   * 2026-07-28, and `effectiveRole` had no caller at all. The recorder and its call
   * site land together.
   *
   * ⚠ **It runs whether or not there is a room.** A solo project is A16's
   * empty-room case, not a third mode, and history is one of the few things Phase 2
   * users get from Phase 4's work.
   *
   * ⚠ **The author is the settings identity, which is a DECLARED name** — see
   * `authorIsProven`. `null` when nothing is set, which the panel renders as
   * "on this machine" rather than as a person.
   */
  useEffect(() => {
    // ⚠ §13.4's permission changes need their OWN subscription — `permissionsStore`
    // is not the sheet, so the recorder below never hears about a grant.
    const stopPermissions = startPermissionsRecorder(usePermissionsStore, {
      now: () => Date.now(),
      author: () => useSettingsStore.getState().settings.collab.identity || null,
      newId: () => newId("history"),
    });
    const stopSheet = startHistoryRecorder(useSheetStore, {
      now: () => Date.now(),
      // ⚠ §11 — an edit an automation RULE is applying is attributed to the rule, not the person.
      author: () => automationActor() ?? (useSettingsStore.getState().settings.collab.identity || null),
      newId: () => newId("history"),
      // ⚠ Read through the store each time rather than captured: the bridge is
      // created and torn down as somebody connects and leaves, so a captured
      // reference would stop being the live one on the first reconnect.
      isRemote: () => useCollabStore.getState().isApplyingRemote?.() ?? false,
    });
    /**
     * §13.5's subscriptions evaluate §3.4's conditions, which needs `arrange` —
     * and `plan.md` §5 points model → engine → render, never back, so the store
     * cannot import it. The shell injects it here instead.
     *
     * ⚠⚠ **Without this the store FAILS CLOSED and every `view`/`filter`
     * subscription silently matches nothing.** That is the right default for a
     * store nobody has wired, and exactly the wrong outcome in the running app —
     * it would look like a feature that does nothing rather than one not
     * connected. The injection and its consumer land together.
     */
    useNotificationsStore.getState().setMatchRow((rowId, target) => {
      const sheet = useSheetStore.getState().sheet;
      const row = sheet.rows.find((r) => String(r.id) === rowId);
      if (!row) return false;
      if (target.kind === "filter") return matchesFilter(sheet, row, { filter: target.filter });
      if (target.kind === "view") {
        const view = sheet.views?.find((v) => String(v.id) === target.viewId);
        return view?.filter ? matchesFilter(sheet, row, { filter: view.filter }) : false;
      }
      return false;
    });

    /**
     * §5.3's alerts — ROADMAP 6.5's ready-made half.
     *
     * ⚠⚠ **Watches the derived RESULT, not `commit`.** A recalculation can change
     * criticality and float with nobody editing a cell — moving the data date is
     * the obvious case — and a `commit` hook would miss exactly the alerts worth
     * having.
     *
     * ⚠ `lastChangedAt` comes from §13.4's history so the stale-in-progress rule
     * can fire; it returns `null` for a row the log cannot reach, which DISABLES
     * that rule for it rather than reporting it abandoned.
     */
    const stopAlerts = startAlertRecorder(useSheetStore, {
      now: () => Date.now(),
      lastChangedAt: (rowId) => {
        // ⚠ `entriesForRow` is the MODEL's, over the store's list — the store
        // holds entries, the model knows how to read them.
        const mine = entriesForRow(useHistoryStore.getState().entries, rowId);
        return mine.length > 0 ? mine[mine.length - 1].at : null;
      },
    });

    /**
     * §11 — automation: triggers after each committed edit, a timer for time-based rules, and the
     * catch-up question on open. ⚠ Started beside the history recorder, which it writes through.
     */
    const stopAutomation = startAutomation();

    /**
     * §13.4's retention WINDOW — Settings ▸ Advanced ▸ Data. ⚠ Pushed into the log
     * from the EFFECTIVE setting, so a firm's locked workspace policy is the window
     * that applies; started beside the recorder it bounds, so neither runs without
     * the other.
     */
    const stopRetention = startRetentionWatch(useSettingsStore, () => Date.now());

    return () => {
      stopSheet();
      stopPermissions();
      stopAlerts();
      stopAutomation();
      stopRetention();
    };
  }, []);

  // `keymap.md`'s Ctrl/Cmd+Shift+Y — the third consumer of the one registry
  // (ROADMAP 2.9). It lives here rather than in the grid because opening a rail
  // panel is the shell's job, and the chord is meant to work with the Gantt
  // focused too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (commandFor(e, shellContext()) === "schedule.explain") {
        e.preventDefault();
        // Focus rather than toggle: the key is "why is this date?", so pressing
        // it while the panel is already open should answer the question, not
        // close the answer.
        showDockPanel("detail");
        setPanel("detail");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /**
   * `keymap.md`'s Ctrl/Cmd+P — Print / plot (§12.5–§12.11).
   *
   * ⚠⚠ **A binding in `keys/defaults.ts` dispatches NOTHING on its own, and
   * that is the trap this chord fell into first.** There is no generic
   * "registry says X, so run action X" loop: `Grid`'s `COMMANDS` table handles
   * sixteen commands, `CommandPalette` handles its own chord, and this file
   * handles `schedule.explain`. Adding `Mod+P` to the defaults made the menu
   * show "Ctrl+P" beside the item — the label reads the same registry — while
   * the key itself did nothing at all. ✅ Driven on :96: `Ctrl+O` and `Ctrl+S`
   * fired, `Ctrl+P` did not, which is what a key bound to nothing looks like.
   * ⚠ Registering the ACTION is not wiring the KEY.
   *
   * ⚠ It lives here rather than in `Grid`'s table for the reason the block
   * above gives: opening output is the shell's job and the chord must work with
   * the Gantt focused too.
   *
   * ⚠ It goes through `conductor.dispatch` rather than calling `openPreview`
   * directly, so the key and `File ▸ Print / plot…` are ONE path — a second
   * route into the same panel is how two surfaces come to disagree about what
   * the verb does.
   */
  /**
   * §18's Settings (`Mod+,`) and §3.7's row detail panel (`Mod+Shift+Space`).
   *
   * ⚠⚠ Both sat in `UNWIRED` with reasons that had gone false — "no settings
   * surface" and "the panel opens from the rail only" — while `keymap.md`
   * specified both chords throughout. The document and its own transcription
   * disagreed, and nothing was watching that direction.
   *
   * ⚠ Through `conductor.dispatch`, like `output.preview` above and for the same
   * reason: the key and the rail must be ONE path, or two surfaces come to
   * disagree about what the verb does.
   *
   * ⚠ No `preventDefault`: neither chord is claimed by the browser, and
   * swallowing a keystroke that was going to do nothing anyway is how a text
   * field stops receiving a comma.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const command = commandFor(e, shellContext());
      if (command !== "settings.open" && command !== "panel.detail") return;
      void conductor.dispatch(command, {});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /**
   * *Link selected tasks* / *Unlink selected tasks* — `Ctrl`/`Cmd`+`L` and `Ctrl`/`Cmd`+`Shift`+`U`
   * (2026-10-07). From the grid OR the timeline: a selection made by Ctrl-clicking bars is
   * linked with the timeline focused. The action takes the selection in the order it is shown and
   * shows its own notice, with Undo; a refusal (fewer than two tasks, a loop) is said here.
   *
   * ⚠ `preventDefault`: on the web `Ctrl`/`Cmd`+`L` is the browser's address bar.
   * ⚠ Not while typing in a text field (a panel's search box): the chord is the field's there.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const command = commandFor(e, shellContext());
      if (command !== "rows.link" && command !== "rows.unlink") return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) return;
      e.preventDefault();
      void conductor.dispatch(command, {}).then((r) => {
        const error = r.ok ? (r.result as { error?: string } | null)?.error : r.error;
        if (error) useNoticeStore.getState().show(error, { tone: "refusal", undoAfter: null });
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /**
   * Copy formatting's chords (2026-10-07) — `Mod+Alt+C` picks up, `Mod+Alt+V` pastes onto the
   * selected rows. ⚠ ONE listener for the grid and the timeline, reading the binding's ARGUMENTS: on
   * the timeline the copy takes the whole row (`wholeRow`), because a selected bar is a row. The grid
   * lets both chords fall through (neither is in its command table), so nothing runs twice.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const binding = bindingFor(e, shellContext());
      if (binding?.command !== "format.copy" && binding?.command !== "format.paste") return;
      e.preventDefault();
      void conductor.dispatch(binding.command, binding.args ?? {}).then((r) => {
        const error = r.ok ? (r.result as { error?: unknown } | null)?.error : r.error;
        if (typeof error === "string") useNoticeStore.getState().show(error, { tone: "refusal", undoAfter: null });
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /**
   * `keymap.md`'s Ctrl/Cmd+Alt+M — *Add a comment on the row*.
   *
   * ⚠⚠ **The chord opens the COMPOSER; it does not post.** `comment.add`
   * requires a `body` of at least one character, so a keystroke cannot complete
   * it — see the note beside the binding in `keys/defaults.ts`. What the person
   * asked for is somewhere to type, and a row's comments live in its Detail
   * panel deliberately (`panels.ts`), so this opens that panel and puts the
   * caret in the field.
   *
   * ⚠ Focus is deferred a frame: the panel is opened by a state change, and the
   * input does not exist in the DOM until React has rendered it.
   *
   * ⚠⚠ **With no identity configured the composer is NOT RENDERED** — `RowComments`
   * refuses to post anonymously, because acting as an empty string would make
   * every unidentified person the same author. The panel still opens and says
   * *"Set an identity in Settings ▸ Collaboration to post."*, which is the
   * honest outcome: the chord takes you to the answer rather than failing
   * silently. **Do not "fix" this by focusing something else.**
   *
   * ⚠ Here rather than in `Grid`'s COMMANDS table, for the reason the
   * `schedule.explain` block gives: opening a rail panel is the shell's job and
   * the chord must work with the Gantt focused too.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (commandFor(e, shellContext()) !== "comment.compose") return;
      e.preventDefault();
      showDockPanel("detail");
      setPanel("detail");
      focusComposer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /**
   * `keymap.md`'s Views table, lines 175–178 — `Ctrl`/`Cmd`+`1`…`4`.
   *
   * ⚠⚠ **`UNWIRED` said "views are dock panels, not a switchable mode", and the
   * View menu three lines away switches between them.** Grid and Gantt are the
   * SAME pane at `view.splitRatio` 1 and 0; Board and Calendar are their own
   * actions. The reason was wrong about the mechanism — the fourth entry in that
   * list to be, which is why the list is re-read rather than trusted.
   *
   * ⚠ Grid and Gantt need `Binding.args` to carry the ratio; without it both
   * chords could only have restored the default split.
   *
   * ⚠ **Board and Calendar TOGGLE** — both actions say so in their own
   * descriptions. The chord inherits that, which is what *View ▸ Board* already
   * does, and is why the pair is dispatched rather than reimplemented here.
   *
   * ⚠ Here rather than in `Grid`'s table: switching view must work with the
   * Gantt focused. And gated on an explicit list of four commands, because there
   * deliberately is NO generic "registry says X, run X" loop — see the note on
   * `Mod+P` above for what that costs.
   *
   * ⚠ `Mod+5` (Dashboard) joined 2026-09-23 with §12.2's dashboards, and `Mod+6` (Milestone
   * Map) the same day with §6.5's map — it left `UNWIRED` then.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const binding = bindingFor(e, shellContext());
      if (!binding || !VIEW_CHORD_COMMANDS.includes(binding.command)) return;
      void conductor.dispatch(binding.command, binding.args ?? {});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (commandFor(e, shellContext()) !== "output.preview") return;
      // ⚠ WebKitGTK and Chromium both claim Ctrl+P for their own print dialog.
      e.preventDefault();
      void conductor.dispatch("output.preview", {});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /**
   * Where each dock panel belongs when it has to be recreated.
   *
   * ⚠ `position` is not optional. Without it dockview adds the panel as a TAB in
   * whatever group is active — which put Detail on top of the grid and hid the
   * whole programme behind a tab. `below` recreates the layout `onReady` builds,
   * and the height matches for the same reason: a pane that comes back a
   * different size reads as the app having lost the layout.
   */
  const showDockPanel = useCallback((id: DockPanelId) => {
    const api = dockApi.current;
    if (!api) return;
    const existing = api.getPanel(id);
    if (existing) {
      existing.api.setActive();
      return;
    }
    const title = { schedule: "Schedule", detail: "Detail", calendar: "Calendar", board: "Board", map: "Milestone map" }[id];
    if (id === "schedule") {
      api.addPanel({ id, component: id, title });
    } else if (id === "detail") {
      /**
       * §18.2.1's Interface ▸ Layout. ⚠⚠ **READ HERE AS WELL AS IN `onReady`,
       * AND THAT IS THE POINT OF THIS FUNCTION'S OWN DOCBLOCK** — *"a pane that
       * comes back a different size reads as the app having lost the layout"*.
       * The same is true of a pane that comes back on a different EDGE, so the
       * two places that place the Detail pane read one setting.
       *
       * ⚠ `closed` is not consulted here. This function runs because somebody
       * ASKED for the pane — from the rail, the View menu or an action — and a
       * default about what opens on launch must not refuse a direct request.
       */
      const where = detailPaneOnDemand(useSettingsStore.getState().settings.layout.detailPane);
      api.addPanel({ id, component: id, title, position: { direction: where.direction } });
      if (where.sizeToHeight) api.getPanel(id)?.api.setSize({ height: Math.round(api.height * 0.26) });
    } else if (id === "map") {
      /**
       * §6.5 — its OWN pane below the schedule, at a readable height. ⚠ Found by driving: added as
       * a tab it landed in the short Detail strip, the page drew a few centimetres tall and its
       * markers sat below the window edge, out of reach of a drag. Below rather than beside because
       * the map is a landscape page with the same left-to-right time axis as the Gantt above it.
       */
      const beside = api.getPanel("schedule");
      api.addPanel({ id, component: id, title, ...(beside ? { position: { referencePanel: beside, direction: MAP_EDGE } } : {}) });
      api.getPanel(id)?.api.setSize({ height: Math.round(api.height * 0.55) });
    } else {
      // §6.4 — beside, never replacing. A calendar and a Gantt answer different
      // questions about the same week, and swapping one for the other loses the
      // comparison.
      api.addPanel({ id, component: id, title });
    }
  }, []);

  /**
   * Open a dock panel, or close it if it is already the active one.
   *
   * ⚠ **This is what makes hiding single-panel tab headers safe.** With the
   * header gone there is no ✕, so a panel needs some other route out —
   * invariant 9 is "nothing reachable only by clicking", and a panel with no
   * route to close it fails the spirit of that from the other direction.
   *
   * ⚠⚠ **This said "the rail and the View menu are the ONLY way out", and it was
   * true only because `keymap.md`'s `Esc` rung was unbuilt.** It is built now —
   * see the ladder above — so `Esc` is a third route whenever more than one
   * panel is open. **The claim was accurate and its accuracy depended on a gap**,
   * which is the least durable reason a sentence can be right.
   */
  const toggleDockPanel = useCallback(
    (id: DockPanelId) => {
      const api = dockApi.current;
      const existing = api?.getPanel(id);
      // Only close when it is already the one in front. Clicking the rail for a
      // panel buried behind a sibling tab should bring it forward, not remove
      // it — closing something the user cannot currently see is a surprise.
      if (existing && existing.api.isActive) {
        // ⚠ Never leave the window empty. Closing the last panel would give a
        // blank shell with no obvious way back, which reads as a crash.
        if ((api?.panels.length ?? 0) > 1) api!.removePanel(existing);
        return;
      }
      showDockPanel(id);
    },
    [showDockPanel],
  );

  /**
   * `keymap.md`'s **`Esc` ladder**, middle rung — *"Cancel the edit, then close
   * the panel, then clear the selection"*, layered innermost-first.
   *
   * ⚠⚠ **RULED 2026-08-27, because "the panel" meant two things and the document
   * never said which.** `Esc` closes a modal today (`common/Dialog.tsx` and the
   * licensing overlays each handle it) and closed no DOCK panel at all — sixteen
   * rail panels, no `Escape` handler between them. `defaults.ts` had already
   * noticed and deferred it: *"the middle rung is not this file's — panels close
   * from their own handlers"*. **The dock panels never grew one.** Ruled: the
   * ladder means whatever is INNERMOST, so both.
   *
   * ⚠⚠ **THE ORDER IS THE RULING AND IS WRITTEN DOWN, in `keymap.md` and here.**
   * Implementing it without stating it would leave the next person to infer the
   * precedence from five handlers in four files:
   *
   *   1. a modal dialog        it closes itself                    `[aria-modal]`
   *   2. a timeline drag       it cancels itself                 `[data-dragging]`
   *   3. a cell edit           `Grid.tsx` cancels it             `store.editing`
   *   4. a dock panel          THIS, and only this rung is new
   *   5. the selection         `Grid.tsx` collapses it
   *
   * ⚠ Rungs 1–3 are checked and DEFERRED TO, never re-implemented: this handler's
   * job at those levels is to do nothing and get out of the way. It runs in the
   * CAPTURE phase because two of them listen on `window` and were registered
   * later than it — bubble order would have put this first anyway, so phase is
   * not what protects them; the checks are.
   *
   * ⚠⚠ **RUNG 4 CAN DECLINE, AND THEN THE LADDER MUST FALL THROUGH.**
   * `toggleDockPanel` refuses to close the LAST panel — *"never leave the window
   * empty… reads as a crash"* — and that rule is not suspended just because the
   * key came from a keyboard. When it declines, this returns WITHOUT stopping
   * propagation, so rung 5 gets the keystroke. **A rung that swallows a key it
   * did not act on is the dead-chord defect wearing a ladder.**
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // 0: the menu bar has focus — it closes one level of menu itself (`MenuBar.tsx`).
      if (escapeBelongsToMenuBar(e.target as Element | null)) return;
      // 1–2: something inner owns this keystroke. Ask the DOM, not a store.
      if (document.querySelector('[aria-modal="true"]')) return;
      if (document.querySelector('[data-surface="timeline"][data-dragging="true"]')) return;
      // 3: the cell editor is inner too, and `Grid.tsx` already answers for it.
      if (useSheetStore.getState().editing) return;
      // 4, first of all the modes: Copy formatting is ARMED — Esc puts it down and closes nothing. It is
      // not a mode of any one panel (it applies on the grid and the timeline alike), so it is asked
      // before which panel is in front. Through the action, as the trace below is.
      if (useFormatPainterStore.getState().held) {
        e.preventDefault();
        e.stopPropagation();
        void conductor.dispatch("format.stop", {});
        return;
      }

      const api = dockApi.current;
      if (!api) return;
      // 4, first: a presenting milestone map leaves presentation and stays open (§6.5). Checked
      // before the last-panel guard — that guard is about closing, and this closes nothing.
      const front = api.panels.find((p) => p.api.isActive);
      const mapView = useMilestoneMapViewStore.getState();
      if (escapeLeavesPresentation(front?.id, mapView.presenting)) {
        e.preventDefault();
        e.stopPropagation();
        mapView.setPresenting(false);
        return;
      }
      // 4, also first and innermost of the modes: a trace on the schedule's Gantt — Esc clears it
      // and closes nothing (`escapeClearsTrace`). Through the action, as the look-ahead below is.
      if (escapeClearsTrace(front?.id, Boolean(useSheetStore.getState().view.trace))) {
        e.preventDefault();
        e.stopPropagation();
        void conductor.dispatch("view.trace", { direction: "off" });
        return;
      }
      // 4, also first: the Gantt or Calendar in front is SHOWING the look-ahead — Esc leaves the
      // mode and closes nothing (§5.5, 2026-10-03). The same shape as presentation: a mode of
      // the view is innermost, so a second Esc reaches the rungs below.
      if (escapeLeavesLookAhead(front?.id, Boolean(useSheetStore.getState().view.lookAhead?.showing))) {
        e.preventDefault();
        e.stopPropagation();
        void conductor.dispatch("view.lookAhead", { on: false });
        return;
      }
      if (api.panels.length <= 1) return; // never leave the window empty
      const active = front;
      if (!active) return;
      // ⛔ Never the schedule — it declines, and rung 5 (the grid clearing its selection) gets the key.
      if (!escapeMayClosePanel(active.id)) return;
      e.preventDefault();
      e.stopPropagation();
      api.removePanel(active);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // The conductor owns the capability (invariant 9); this is the surface it
  // needs, published once the dock exists.
  //
  // ⚠ These TOGGLE now. A single-panel group has no tab header and therefore no
  // ✕, so if View → Calendar could only ever open, a calendar alone in its own
  // group would have no way out. The action reports which it did rather than
  // claiming "opened" either way.
  useEffect(() => {
    const toggler = (id: "calendar" | "board" | "map") => () => {
      if (!dockApi.current) return null;
      const wasOpen = Boolean(dockApi.current.getPanel(id)?.api.isActive);
      toggleDockPanel(id);
      return wasOpen ? ("closed" as const) : ("opened" as const);
    };
    setOpenCalendar(toggler("calendar"));
    // §5.5 — the look-ahead's "Show in Calendar": forward, never closed.
    setShowCalendar(() => {
      if (!dockApi.current) return null;
      showDockPanel("calendar");
      return "opened";
    });
    setOpenBoard(toggler("board"));
    // §6.5 — the same toggle, plus a non-toggling `show` for `map.open`.
    setOpenMilestoneMap((mode) => {
      if (mode === "toggle") return toggler("map")();
      if (!dockApi.current) return null;
      showDockPanel("map");
      return "opened";
    });

    /**
     * ⚠⚠ **The panel seam lives HERE, not in the mount effect it used to.**
     * It was `setOpenPanel((id) => setPanel(id))`, which is wrong for the two
     * DOCK panels: the drawer renders nothing for `schedule` or `detail`, so
     * `panel.schedule` set a state nobody draws and produced a blank rail — the
     * "greyed promise" failure the rail's own handler was written to avoid,
     * arrived at through the other door.
     *
     * ⚠ `showDockPanel`, not `toggleDockPanel`: an action named *open* must not
     * close the thing when it is already open. The rail toggles because a person
     * clicking the same icon twice means "put it away"; an action does not.
     */
    setOpenPanel((id) => {
      const p = id as PanelId;
      if (p === "schedule" || p === "detail") {
        showDockPanel(p);
        return;
      }
      setPanel(p);
      // D11 — the same bookkeeping the rail does, so a profile saved right after
      // an action can restore what the action opened.
      useWorkspaceStore.getState().setRailOpen(p);
    });

    return () => {
      setOpenCalendar(null);
      setShowCalendar(null);
      setOpenBoard(null);
      setOpenMilestoneMap(null);
      setOpenPanel(null);
    };
  }, [toggleDockPanel, showDockPanel]);

  /**
   * The dock half of a workspace profile — `plan.md` D11.
   *
   * ⚠ Published as a bridge rather than mirrored into a store: dockview owns
   * which panels are open and how big they are, and a second copy in state is
   * how the dock and the app start disagreeing about what is open. Same seam,
   * same reasoning, as the two togglers above.
   *
   * ⚠ The Detail pane's height is captured as a FRACTION of the dock. A profile
   * saved on a 27" display and applied on a laptop would otherwise restore a
   * pane taller than the window.
   */
  useEffect(() => {
    setDockBridge({
      capture: () => {
        const api = dockApi.current;
        const panels = (api?.panels ?? [])
          .map((p) => p.id)
          .filter((id): id is DockPanelId => (DOCK_PANELS as readonly string[]).includes(id));
        const active = panels.find((id) => api?.getPanel(id)?.api.isActive) ?? null;
        const detail = api?.getPanel("detail");
        const height = api?.height ?? 0;
        return {
          panels,
          active,
          detailHeight:
            detail && height > 0
              ? Math.min(1, Math.max(0, (detail.api.height ?? 0) / height))
              : 0.26,
        };
      },
      apply: (dock) => {
        const api = dockApi.current;
        if (!api) return;
        // Remove what the profile does not name, then add what it does. In that
        // order: closing first frees the space the additions are sized against.
        for (const panel of [...api.panels]) {
          if (!(dock.panels as readonly string[]).includes(panel.id)) api.removePanel(panel);
        }
        for (const id of dock.panels) showDockPanel(id);
        const detail = api.getPanel("detail");
        if (detail && api.height > 0) {
          detail.api.setSize({ height: Math.round(api.height * dock.detailHeight) });
        }
        if (dock.active) api.getPanel(dock.active)?.api.setActive();
      },
    });
    return () => setDockBridge(null);
  }, [showDockPanel]);

  useEffect(() => {
    applyTheme(resolveTheme(theme));
    /**
     * §18.2's `theme.scale`, on the SAME subscription as the palette — both are
     * `theme.*` and both are one property write on the root. ⚠ It has to be a
     * root custom property rather than a prop: the four portalled surfaces
     * render outside this tree entirely, and no prop can reach them.
     */
    applyUiScale(document.documentElement, theme.scale);
  }, [theme]);

  // ROADMAP 2.10 — read the Open Recent list back at boot. Fire-and-forget: a
  // missing or corrupt list is one short menu, not a broken launch.
  useEffect(() => {
    void hydrateRecentFiles();
    // §19 — the person's recent searches, from their own config.
    void useSearchStore.getState().hydrate();
    /**
     * `keymap.md` open item 1 / `plan.md` D4's other half — the user's own key
     * bindings, layered over the shipped set.
     *
     * ⚠ **Fire-and-forget, and it must be**: the shipped layer is already live,
     * so a missing or unreadable `keybindings.json` costs the user their own
     * rebinds and nothing else. Failing the launch over it would trade every
     * shortcut for one.
     *
     * ⚠ The store guards against being applied twice — the registry APPENDS and
     * cannot retract a layer, so a second call would stack a duplicate copy.
     */
    void useKeybindingsStore.getState().hydrate();
    // §18.1's workspace scope. ⚠ Fire-and-forget for the same reason: the user
    // scope still applies, so a missing blob costs a firm its standards and not
    // the launch.
    void useWorkspaceSettingsStore.getState().hydrate();
    /**
     * §18's own settings — the person's.
     *
     * ⚠⚠ **THIS LINE DID NOT EXIST AND EVERYTHING ABOVE IT DID.** `settingsLoad`
     * and `settingsSave` had zero callers anywhere in the repository while the
     * Rust commands sat registered and the keybindings and the workspace's
     * standards hydrated on the two lines above — so a firm's standard survived
     * a relaunch and a person's own theme did not. `state/settingsStore.ts`'s
     * header even claimed this file did it.
     *
     * ⚠ Fire-and-forget like its neighbours: the shipped defaults are already
     * live, so an unreadable settings file costs someone their preferences and
     * not the launch.
     */
    void useSettingsStore.getState().hydrate();
  }, []);

  /**
   * Is it safe to exit? Resolves false to stay put.
   *
   * ⚠⚠ THE SAME QUESTION THE CLOSE HANDLER ASKS, deliberately. Installing an update exits the
   * application, so anything less careful than the quit path is a way to lose a schedule that
   * happens to be reached through a different button. In the Tauri shell that is a real dialog
   * naming the situation; in a browser build there is nothing to install, so the decision never
   * arises and the honest answer is "no".
   */
  const prepareToRestart = useCallback(async () => {
    if (!useSheetStore.getState().dirty) return true;
    // ⚠ A browser build cannot install anything, so the question never arises and "no" is honest.
    if (!hasTauri()) return false;
    /*
     * ⚠⚠ THE SAME DIALOG THE CLOSE BUTTON RAISES, not a second two-way prompt. Installing an update
     * exits the application; offering "close without saving?" here while the ✕ offers Save would
     * make the updater the one door in the product that cannot keep your work.
     */
    return await new Promise<boolean>((resolve) => setExitAsk({ resolve }));
  }, []);

  /*
   * ⚠ The shell publishes the opener the same way it publishes `setOpenPanel` — the status-bar
   * indicator and the explicit check both call it, and neither can reach this component's state.
   */
  useEffect(() => {
    setShowUpdatePanel(() => setUpdatePanelOpen(true));
    return () => setShowUpdatePanel(null);
  }, []);

  /**
   * The welcome tour (`tour.ts`). Open state lives here like the update panel's, and the conductor's
   * `help.tour` reaches it through `setOpenTour` for the same reason.
   *
   * ⚠⚠ **App only mounts once the licence gate has nothing left to ask** (`main.tsx` wraps it), so
   * "after the licence gate" needs no check of its own here — the tour cannot open over the gate.
   * It waits on its own store's hydration instead: `seen: false` before the disk answers means
   * "not known", and acting on it would flash the tour at everybody (`shouldAutoShow`).
   */
  const [tour, setTour] = useState<TourState>(TOUR_CLOSED);
  const tourSeen = useTourStore((s) => s.seen);
  const tourHydrated = useTourStore((s) => s.hydrated);
  const tourOffered = useRef(false);
  // ⚠ Read through a ref, not a state updater: writing "seen" is a side effect, and StrictMode runs updaters twice.
  const tourNow = useRef<TourState>(TOUR_CLOSED);
  const onTourEvent = useCallback((e: TourEvent) => {
    const t = tourTransition(tourNow.current, e);
    tourNow.current = t.state;
    setTour(t.state);
    if (t.markSeen) useTourStore.getState().markSeen();
  }, []);
  useEffect(() => {
    void useTourStore.getState().hydrate();
    setOpenTour(() => onTourEvent("start"));
    return () => setOpenTour(null);
  }, [onTourEvent]);
  useEffect(() => {
    // ⚠ Once per launch: a tour closed this session never reopens by itself, whatever the store says.
    if (tourOffered.current) return;
    if (!shouldAutoShow({ hydrated: tourHydrated, seen: tourSeen, devBuild: import.meta.env.DEV, search: window.location.search })) return;
    tourOffered.current = true;
    onTourEvent("start");
  }, [tourHydrated, tourSeen, onTourEvent]);

  // Closing with unsaved changes must ask. The dirty flag was tracked and shown
  // for a while before anything acted on it, which meant the status bar said
  // "unsaved" and the window closed anyway — the flag was decoration.
  /*
   * ⚠⚠ Asks `hasUnsavedWork` AT THE MOMENT OF LEAVING, not `dirty` at render. The web had only
   * `dirty`, so a cell edit typed and never committed — real work the desktop guard below counts —
   * was lost on a reload with no question asked (WEB_PARITY.md #8). A draft does not re-render
   * this component, so the check has to happen when the browser asks, not before.
   */
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedWork(useSheetStore.getState())) return;
      e.preventDefault();
      // Browsers ignore custom text and show their own wording; returning a
      // value is still what triggers the prompt at all.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  // The Tauri shell gets a real dialog rather than the browser's generic one,
  // because a desktop app closing a document can say what document it is.
  /*
   * ## ⛔⛔ THE CLOSE GUARD IS RUST'S NOW — THIS SIDE ONLY REPORTS AND ANSWERS
   *
   * `0.5.2 B` could not close its window on ANY platform: the webview's `onCloseRequested` returned
   * to allow a close, `@tauri-apps/api` turns that into `destroy()`, and `destroy` was not granted,
   * so the call was denied and the rejection was swallowed inside Tauri's own listener.
   *
   * ⚠⚠ Patching that handler works on macOS — measured on a Mac, the clean close exits — and is
   * UNPROVEN on Linux and Windows, where Draft measured the callback attaching, reporting success,
   * and never being called. **A listener that attaches and never runs reads exactly like a working
   * guard.** `0.5.3 B` publishes Windows and Linux, so the guard moved to `on_window_event`, which
   * the runtime delivers. Owner's decision, 2026-09-15, with both measurements in front of him.
   *
   * ▶ Two jobs remain here, and neither decides anything:
   *   1. push `dirty` into the shell whenever it changes, so Rust can answer without asking;
   *   2. answer the `close-requested` event Rust emits when it has prevented a close.
   * ⚠ There is deliberately NO `onCloseRequested` registration. Keeping one as a belt-and-braces
   * second guard would put two answers behind one question, and the one that fires first wins.
   */
  useEffect(() => {
    if (!hasTauri()) return;
    // ⚠ `getState()` first, then subscribe: the effect runs after the store may already be dirty
    // (a restored session, a file opened before this mounted), and a subscription alone only ever
    // sees the NEXT change.
    /*
     * ⚠⚠ `dirty || pendingEdit`. A cell editor holding text nobody has committed is REAL WORK ON
     * SCREEN, and `dirty` cannot see it — the draft lives in the grid until Enter. Without this, a
     * person who types into a cell and presses ✕ loses those keystrokes with no question asked,
     * which is the same silent loss the guard exists to prevent, one layer up.
     * ⚠ They stay two flags: `dirty` means the DOCUMENT has changes a save would write, and a draft
     * is not one of those. Folding them together would make `save()` claim to have written it.
     */
    void setUnsaved(hasUnsavedWork(useSheetStore.getState()));
    return useSheetStore.subscribe((st, prev) => {
      if (hasUnsavedWork(st) !== hasUnsavedWork(prev)) void setUnsaved(hasUnsavedWork(st));
    });
  }, []);

  /*
   * Rust prevented a close because the schedule has unsaved work. Ask, and close if told to.
   *
   * ⚠⚠ THE TWO-WAY QUESTION IS A KNOWN GAP, NOT THE INTENDED END STATE. The owner's requirement is
   * Save / Don't save / Cancel, with Save reaching the file dialog when the schedule has no path —
   * `ask()` cannot express three answers, so that needs the app's own dialog and is a later cut
   * (owner, 2026-09-15: the Rust guard ships in 0.5.3 B, the prompt does not).
   * ⚠ Also still open: an UNCOMMITTED cell edit is real work on screen and never reaches `dirty`,
   * so this guard cannot see it. Measured 2026-09-15 — `setCell` does set `dirty`; an editor left
   * open does not.
   */
  useEffect(() => {
    if (!hasTauri()) return;
    let dispose: (() => void) | undefined;
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      // ⚠ The event only OPENS the dialog. What happens next is three answers, and `ask()` can
      // express two — see `UnsavedCloseDialog`.
      dispose = await listen("close-requested", () => {
        setExitAsk({
          resolve: (safe) => {
            if (!safe) return;
            void (async () => {
              // ⚠ Tell Rust FIRST. `destroy()` raises another CloseRequested on some platforms, and
              // a guard still holding `unsaved` would prevent the very close just approved.
              await setUnsaved(false);
              const { getCurrentWindow } = await import("@tauri-apps/api/window");
              await getCurrentWindow().destroy();
            })();
          },
        });
      });
    })();
    return () => dispose?.();
  }, []);

  /**
   * §18.2.1's Interface ▸ Layout, placed ONCE and only after the settings are in.
   *
   * ⚠⚠ **BOTH CONDITIONS ARE REQUIRED AND NEITHER IMPLIES THE OTHER.**
   * `onReady` fires when dockview mounts; `hydrate()` resolves whenever the IPC
   * read comes back. They race, so this effect runs on each and does the work
   * when both are true. Placing the pane in `onReady` alone is the defect this
   * replaces: it read `DEFAULT_SETTINGS` on every launch.
   *
   * ⚠ **`placedDetail` is a ref, not state.** Re-running would place a second
   * pane or fight a person who has since closed it — the setting says where the
   * pane STARTS, and after that the dock owns it. Changing the setting takes
   * effect at the next launch, or the next time it is opened from the rail,
   * which is what the row's own hint tells the user.
   */
  const placedDetail = useRef(false);
  useEffect(() => {
    const api = dockApi.current;
    if (!api || !dockReady || !settingsHydrated || placedDetail.current) return;
    placedDetail.current = true;
    const detail = detailPanePlacement(useSettingsStore.getState().settings.layout.detailPane);
    // ⚠ `closed` leaves the Schedule panel alone in the dock — never an empty
    // window, which is what `toggleDockPanel` also refuses. The Detail pane is
    // one click from the rail either way.
    if (!detail.open) return;
    api.addPanel({
      id: "detail",
      component: "detail",
      title: "Detail",
      position: { direction: detail.direction },
    });
    if (detail.sizeToHeight) {
      api.getPanel("detail")?.api.setSize({ height: Math.round(api.height * 0.26) });
    }
  }, [dockReady, settingsHydrated]);

  const onReady = (event: DockviewReadyEvent) => {
    // §6.4 opens as a TAB beside the schedule rather than replacing it: a
    // calendar and a Gantt answer different questions about the same week, and
    // swapping one for the other loses the comparison.
    dockApi.current = event.api;
    // Grid left, Gantt right — spec.md §6.2's split view, with the divider the
    // user can take to either extreme. Detail spans the bottom.
    // Grid and Gantt are ONE panel now (§6.2) — the divider inside it does the
    // splitting, and can be taken to either extreme for a single-pane view.
    event.api.addPanel({ id: "schedule", component: "schedule", title: "Schedule" });
    /**
     * ⚠⚠ **THE DETAIL PANE IS NOT PLACED HERE ANY MORE, AND THAT IS A FIX RATHER
     * THAN A REORGANISATION.** §18.2.1's Interface ▸ Layout decides where it
     * docks, and `settingsStore.hydrate()` is an async IPC read that lands
     * **after** dockview mounts — so placing it here read `DEFAULT_SETTINGS`
     * every time. **Found by driving on 2026-09-01: the control worked, the
     * value reached `settings.json`, and the launch it governs had already
     * happened.** The effect that owns it waits on `settingsStore.hydrated`.
     */
    setDockReady(true);

    // ⚠ **A tab strip over a single panel is 28px spent telling you what you are
    // already looking at.** Two of them cost 56px of a 1044px window, and the
    // Detail pane is only 26% tall — its own header is a tenth of the pane.
    //
    // Hidden per group, NOT globally, because tabs earn their space the moment a
    // group holds two: §6.4 opens Calendar as a tab BESIDE the schedule so a
    // Gantt and a calendar can be compared, and Detail + Calendar in one group
    // needs the strip to switch between them. So the rule is "one panel, no
    // header" and the header comes back on its own when a second joins.
    //
    // ⚠ The cost is the ✕. A lone panel with no header cannot be closed from the
    // dock, which is why the rail and the View menu toggle these panels — see
    // `togglePanel`. Without that this would violate invariant 9.
    const syncHeaders = () => {
      for (const group of event.api.groups) {
        group.model.header.hidden = group.panels.length <= 1;
      }
    };
    syncHeaders();
    event.api.onDidLayoutChange(syncHeaders);
    // §6.5 — closing the map panel leaves presentation mode, so reopening it shows the controls.
    // ⚠ Here, not in the panel's unmount: StrictMode's rehearsal unmount would clear it on entry.
    event.api.onDidRemovePanel((p) => {
      if (p.id === "map") useMilestoneMapViewStore.getState().setPresenting(false);
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      {/*
        ⚠⚠ **THE BAR'S HEIGHT SCALES IN CSS; ONLY ITS CONTENTS ZOOM.** The
        obvious version — `zoom` on this element — was built first and DRIVEN,
        and it overflowed: at 1.75 the menubar rendered 77px tall but the flex
        column had already sized the middle row against the UNZOOMED 44, so the
        dock ran 51px past the viewport. Horizontally the same fault put 30px of
        the SCHEDULE off-screen.
        ⚠ **`zoom` on a flex item does not feed back into how its container
        sizes the item's siblings.** So the dimension the layout depends on is a
        real `calc()` the flex algorithm understands, and the zoom moves inside
        to the content that has no layout duty. Found at 1.75, which is exactly
        why the plan said to drive both ends of the range.
      */}
      {/*
        ⚠⚠ SHORTER ON macOS, because the menus are in the system bar and this row holds only the
        theme and profile pickers. They were asked to move down a bar — they cannot move
        into the SCHEDULE's toolbar, which is the next row down: that lives in `render/`, and
        `architecture.test.ts` gives `render` no `ui`, so a shell control cannot be placed there.
        It would also vanish on the start screen, the board and the calendar, none of which have
        that row. So the row stays and loses its height instead.
      */}
      {/*
        ⛔⛔ NOT RENDERED AT ALL when the system bar carries the menus. It held nothing but the theme
        and profile pickers there, and those moved to the STATUS BAR — which is always mounted, so
        unmounting this row cannot strand them. (An earlier version portalled them into the
        schedule's toolbar and had to keep this row alive at height 0 to do it; dockview unmounts a
        hidden panel, so that version made the controls jump on a tab change.)
        ⚠ Windows and Linux keep the row — it still carries their menus.
      */}
      {nativeMenuBar ? (
        /*
         * ⛔⛔ THE MENU BAR STAYS MOUNTED ON macOS — only its ROW goes. Until 2026-10-03 it went with
         * the row, so the moment `set_app_menu` succeeded the component holding the "native-menu"
         * listener unmounted: every system-bar click echoed an id nobody heard, the dialogs it owns
         * (calendar, baseline picker, help) had nowhere to open, and the tree stopped being re-sent
         * as recent files changed. It draws no titles here (`MenuBar` gates them on the same flag)
         * and takes no height.
         */
        <MenuBar onResult={showResult} />
      ) : (
      <div
        className="menubar"
        style={{
          display: "flex",
          height: "calc(var(--topbar-h) * var(--chrome-zoom, 1))",
          background: "var(--bg-panel)",
          borderBottom: "1px solid var(--border)",
          flex: "0 0 auto",
        }}
      >
      <div
        className={UI_SCALE_CLASS}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "0 10px",
          width: "100%",
          height: "100%",
          boxSizing: "border-box",
        }}
      >
        <MenuBar
          // ⚠ Repeating an action closes the panel only when the ANSWER is unchanged —
          // `showResult` keeps that rule (Help → Keyboard shortcuts is a reference you
          // open and dismiss; View → Calendar's second answer is a different one).
          onResult={showResult}
        />
        <span style={{ flex: 1 }} />
        {/* ⚠ ONE declaration; the portal decides WHERE. `inline` is this row saying it has room —
            false when the slot has taken them, so they are never drawn twice. */}
        <ShellControls home="shell" />
      </div>
      </div>
      )}

      {/* ROADMAP 3.5.3 — the app toolbar. Outside the menubar's `!nativeMenuBar` guard
          on purpose: macOS moves the MENUS to the system bar, not the everyday verbs.
          It renders nothing when the workspace hides it. */}
      <AppToolbar onResult={showResult} />
      {/* The add-a-column dialog, mounted ONCE: Insert ▸ Column…, the toolbar, the column
          header's menu and the "+" after the last header all open it (`columnDialogStore.ts`). */}
      <ColumnDialogHost />
      {/* File ▸ Export ▸ Gantt as PNG… — size, dates, rows and colours, then Save or Copy. */}
      <GanttImageDialogHost onResult={showResult} />
      {/* §18.4's New schedule chooser and Save as template — the File menu and the start screen
          both open them (`templateDialogStore.ts`). */}
      <TemplateDialogHost />

      {/* §13.3 — above the workspace, not inside a panel: a lost edit is not
          something to go looking for. It renders nothing when there is nothing. */}
      <WebUpdateBanner />
      <FileErrorBanner />
      <ConflictBanner />
      {/* What a bar drag just did, with Undo — floating, so it never moves the rows. */}
      <TransientNotice />
      {/* Copy formatting, armed: what the next click does, and how to stop it. */}
      <FormatPainterBanner />

      {/* ⚠⚠ The in-app Open/Save chooser (adopted from Draft).
          Mounted ONCE at the top level and renders nothing until a request
          arrives — `serveFileDialog` takes a single listener and REPLACES it,
          so a second mount would silently swallow the first one's answer.
          `platform/file.ts` falls back to Tauri's native dialog when this is
          not mounted, so nothing breaks in a partial harness. */}
      <FileDialog />

      <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex" }}>
        <ActivityBar
          active={panel}
          onSelect={(id) => {
            // Schedule and Detail are DOCK panels, not drawer panels — the
            // drawer below excludes them. Their rail icons used to only light
            // up, which is the "greyed promise" failure: an icon that looks
            // live and does nothing.
            if (id === "schedule" || id === "detail") toggleDockPanel(id);
            const next = panel === id ? null : id;
            setPanel(next);
            /**
             * D11 — so a profile can restore the drawer that was open. Recorded
             * here rather than derived at save time, because `panel` is React
             * state and the store is what a profile snapshots.
             *
             * ⚠ In the HANDLER, never inside the `setPanel` updater. It was
             * inside it, and React said so on every click: "Cannot update a
             * component (ActivityBar) while rendering a different component
             * (App)". An updater runs during render and must be pure — React
             * may call it twice — so a store write in there is a render-phase
             * side effect that happens to work until it does not.
             */
            useWorkspaceStore.getState().setRailOpen(next);
          }}
        />
        {/*
          ⚠⚠ **`settings` is excluded here and rendered as a MODAL below** — see
          `SettingsPanel`'s docblock. Without this clause the rail would still
          open a resizable column, empty, beside the modal: the panel id is what
          the ⚙ and `openPanel` set, and it is deliberately unchanged so the
          public surface does not move for a layout decision.

          ⚠ `schedule` and `detail` are excluded for the older reason — they
          live in the dock, not the drawer.
        */}
        {panel && panel !== "schedule" && panel !== "detail" && panel !== "settings" && (
          <>
            <div
              className={UI_SCALE_CLASS}
              style={{
                width: railWidth,
                flex: "0 0 auto",
                minHeight: 0,
                background: "var(--bg-panel)",
              }}
            >
              {panel === "quality" && <QualityPanel />}
              {panel === "resources" && <ResourcesPanel />}
              {panel === "lookahead" && <LookaheadPanel />}
              {panel === "cost" && <CostPanel />}
              {panel === "scenarios" && <ScenariosPanel />}
              {panel === "recovery" && <RecoveryPanel />}
              {panel === "baselines" && <BaselinesPanel />}
              {panel === "views" && <ViewsPanel />}
              {panel === "reports" && <ReportsPanel />}
              {panel === "dashboards" && <DashboardsPanel />}
              {panel === "packs" && <PacksPanel />}
              {panel === "automation" && <AutomationPanel />}
              {panel === "backups" && <BackupsPanel onResult={showResult} />}
              {panel === "rules" && <RulesPanel />}
              {panel === "notifications" && <NotificationsPanel />}
              {panel === "history" && <HistoryPanel />}
              {panel === "comments" && <CommentsPanel />}
              {panel === "permissions" && <PermissionsPanel />}
            </div>
            <RailResizer
              width={railWidth}
              onDrag={setDragWidth}
              onCommit={(w) => {
                // ⚠ Store first, then drop the local override — clearing it
                // first would render one frame at the OLD stored width and
                // the divider would visibly snap back before landing.
                useWorkspaceStore.getState().setRailWidth(w);
                setDragWidth(null);
              }}
            />
          </>
        )}
        <div style={{ flex: "1 1 auto", minWidth: 0 }}>
          {/*
            ⛔⛔ **NO DOCUMENT OPEN: THE DOCK IS REPLACED, THE APP UI IS NOT.** Decided 2026-09-14:
            the app UI stays, and the start screen is ported from Draft or Redline, which built
            it. ▶▶ **The first version of this returned the start screen INSTEAD of the whole
            window** — menu bar, rail and status bar all gone, which is Draft's shape and the wrong
            one here. Redline's is a panel inside its shell and keeps the chrome; that is what was
            asked for and what this follows.

            ⚠ Only the DOCUMENT AREA changes. Everything a person needs to open something — the File
            menu, the command palette, the rail — stays exactly where it is, so the start screen is
            an additional door rather than the only one.
          */}
          {documentOpen ? (
            /* `dockroot` + themeAbyss is the editor's pairing: tokens.css binds dockview's
               own --dv-* variables to our tokens, so the dock follows the theme engine
               instead of dockview's hardcoded palette. */
            <DockviewReact
              className="dockroot"
              theme={themeAbyss}
              components={components}
              onReady={onReady}
            />
          ) : (
            <StartScreen />
          )}
        </div>
      </div>

      <CommandPalette onResult={showResult} />
      {/* §11 — the catch-up question and paused runs, asked whatever panel is open. */}
      <AutomationQuestions />
      {/* §19's search — beside the palette and shaped like it: one finds commands, this finds content. */}
      <SearchPanel onResult={showResult} />
      <FindReplacePanel />

      {/*
        §18.2's settings, as a modal — the shape Draft and Redline have both
        used since the fork, and the one `tokens.css`'s `.modal-*` rules were
        written for. Rendered here as a sibling of the other shell-level
        surfaces rather than inside the rail column, so the backdrop covers the
        application rather than one drawer.
      */}
      {panel === "settings" && <SettingsPanel onClose={() => closePanel()} />}

      {/*
        §5's update panel, over the shell like Settings. ⚠ `prepareToRestart` is the SAME
        unsaved-changes question the close handler asks, not a lighter one written for this
        button: installing an update exits the application, so it must be exactly as careful as
        quitting. A second, more casual routine here is the path that loses a schedule.
      */}
      {updatePanelOpen && (
        <UpdatePanel onClose={() => setUpdatePanelOpen(false)} prepareToRestart={prepareToRestart} />
      )}

      {/* The welcome tour — over the shell and its dialogs, under the palette and transient popups. */}
      {tour.open && <WelcomeTour index={tour.index} onEvent={onTourEvent} />}

      {/*
        ⚠⚠ Rust has already PREVENTED this close (`closeguard.rs`); the window stays open until this
        dialog says otherwise. So the only destructive path runs through a button somebody pressed.
      */}
      {exitAsk && (
        <UnsavedCloseDialog
          onStay={() => {
            exitAsk.resolve(false);
            setExitAsk(null);
          }}
          onDiscard={() => {
            exitAsk.resolve(true);
            setExitAsk(null);
          }}
        />
      )}

      {/* §12 — the artifact, over everything. Opened by `output.preview`. */}
      <OutputPreview />
      {/* §12.1 — an open report, over everything like the output preview. */}
      <ReportView />
      {/* §12.2 — an open dashboard, at the report view's layer. */}
      <DashboardView />
      {/* §6.6 — a picture opened full size, from the Milestone Map or the Gantt. */}
      <MediaModal />
      {/* §12.3 — a frozen snapshot, or two compared; after the live views so it sits over them. */}
      <SnapshotView />

      {actionResult && (
        <ActionResult
          title={actionResult[0]}
          value={actionResult[1]}
          action={actionResult[2]}
          onClose={() => setActionResult(null)}
        />
      )}
      <StatusBar />
    </div>
  );
}
