import { UI_SCALE_CLASS, applyUiScale } from "./uiScale";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { bindingFor, commandFor } from "../keys";
import type { ShortcutsValue } from "./ShortcutsTable";

function isShortcuts(v: unknown): v is ShortcutsValue {
  return (
    typeof v === "object" && v !== null &&
    Array.isArray((v as ShortcutsValue).bound) &&
    Array.isArray((v as ShortcutsValue).unwired)
  );
}
import { DockviewReact, themeAbyss, type DockviewReadyEvent } from "dockview-react";
import { useNativeMenuBar } from "./nativeMenu";
import { ShellControls } from "./ShellControls";
import { StatusBar } from "./StatusBar";
import { ScenarioEditBanner, ScenarioUnsharedSaid } from "./ScenarioEditBanner";
import { WebUpdateBanner } from "./WebUpdateBanner";
import { FileErrorBanner } from "./FileErrorBanner";
import { TransientNotice } from "./TransientNotice";
import { FormatPainterBanner } from "./FormatPainterBanner";
import { DuePackBanner } from "./DuePackBanner";
import { useFormatPainterStore } from "../state/formatPainterStore";
import { useNoticeStore } from "../state/noticeStore";
import { applyTheme, resolveTheme } from "../theme/themes";
import { applyDocumentLocale, t, useT } from "../i18n";
import { useSettingsStore } from "../state/settingsStore";
import { useSecretsStore } from "../state/secretsStore";
import {
  extractAuthTokenFromHash,
  extractConnectUriFromSearch,
  extractDeepLinkFromSearch,
  parseConnectUri,
  parseDeepLinkUri,
} from "../state/authCallback";
import { startSilentUpdateChecks } from "./silentUpdateCheck";
import { useUpdaterStore } from "../state/updaterStore";
import { detailPaneOnDemand, detailPanePlacement } from "./detailPane";
import { useOutputStore } from "../state/outputStore";
import { useCalendarLibraryStore } from "../state/calendarLibraryStore";
import { useReportViewStore } from "../state/reportViewStore";
import { useDashboardViewStore } from "../state/dashboardViewStore";
import { useMyWorkViewStore } from "../state/myWorkViewStore";
import { useSnapshotViewStore } from "../state/snapshotViewStore";
import { usePermissionsStore } from "../state/permissionsStore";
import { useRuleSetsStore } from "../state/ruleSetsStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useCostCodeStore } from "../state/costCodeStore";
import { useStudioBrandStore } from "../state/studioBrandStore";
import { usePortfolioModalStore } from "../state/portfolioModalStore";
import { useSheetComposerModalStore } from "../state/sheetComposerModalStore";
import { useWorkbookMatrixModalStore } from "../state/workbookMatrixModalStore";
import { useMaterialLibraryStore } from "../state/materialLibraryStore";
import { startMcpBridge, stopMcpBridge } from "../conductor/mcpBridge";
import { conductor } from "../conductor/actions";
import { startHistoryRecorder, startPermissionsRecorder, startRetentionWatch, useHistoryStore } from "../state/historyStore";
import { entriesForRow } from "../model/history";
import { useCollabStore } from "../state/collabStore";
import { closeShouldMentionUnsent } from "../state/offlineChanges";
import { newId } from "../model/ids";
import { MenuBar, openMenuSurface } from "./MenuBar";
import { SheetTabs } from "./SheetTabs";
import { setShellRunner } from "../state/shellActions";
import { AppToolbar } from "./AppToolbar";
import { useGanttImageDialogStore } from "./ganttImageForm";
import { useTemplatesStore } from "../state/templatesStore";
import { useTaskTemplatesStore } from "../state/taskTemplatesStore";
import { useColumnSetsStore } from "../state/columnSetsStore";
import { ActivityBar } from "./panels/ActivityBar";
import { RailResizer } from "./shell/RailResizer";
import { escapeBelongsToLevellingReview, escapeBelongsToMenuBar, escapeBelongsToOpenSelect, escapeClearsTrace, escapeLeavesLookAhead, escapeLeavesPresentation, escapeMayClosePanel } from "./escLadder";
import { shouldHandleGlobalUndoRedo } from "./globalUndo";
import { useMilestoneMapViewStore } from "../state/milestoneMapViewStore";
import { hydrateLayout } from "../state/layoutPersistence";
import { automationActor, startAutomation } from "../conductor/automation";
import { useSearchStore } from "../state/searchStore";
import { useNotificationsStore, startAlertRecorder } from "../state/notificationsStore";
import { matchesFilter } from "../model/arrange";
import { TOUR_CLOSED, shouldAutoShow, tourTransition, type TourEvent, type TourState } from "./tour";
import { setOpenTour, useTourStore } from "../state/tourStore";
import { setShowUpdatePanel } from "./updatePanelSurface";
const UpdatePanel = lazy(() => import("./UpdatePanel").then((m) => ({ default: m.UpdatePanel })));
import { panelById, type PanelId } from "../panels/panels";
import { useSheetStore, hasUnsavedWork } from "../store/sheetStore";
import { useStudioModeStore } from "../state/studioModeStore";
import { usePresentationDeckStore } from "../state/presentationDeckStore";

const PresentationDeckBar = lazy(() =>
  import("./PresentationDeckBar").then((m) => ({ default: m.PresentationDeckBar })),
);
const PresentationDeckNotes = lazy(() =>
  import("./PresentationDeckBar").then((m) => ({ default: m.PresentationDeckNotes })),
);
const StartScreen = lazy(() => import("./StartScreen").then((m) => ({ default: m.StartScreen })));
const ConflictBanner = lazy(() => import("./ConflictBanner").then((m) => ({ default: m.ConflictBanner })));

const FileDialog = lazy(() => import("./FileDialog").then((m) => ({ default: m.FileDialog })));
const ColumnDialogHost = lazy(() => import("./ColumnDialog").then((m) => ({ default: m.ColumnDialogHost })));
const TemplateDialogHost = lazy(() => import("./TemplateDialogs").then((m) => ({ default: m.TemplateDialogHost })));
const RecurrenceDialogHost = lazy(() => import("./RecurrenceDialog").then((m) => ({ default: m.RecurrenceDialogHost })));
const CommandPalette = lazy(() => import("./CommandPalette").then((m) => ({ default: m.CommandPalette })));
const AutomationQuestions = lazy(() => import("./AutomationQuestions").then((m) => ({ default: m.AutomationQuestions })));
const SearchPanel = lazy(() => import("./SearchPanel").then((m) => ({ default: m.SearchPanel })));
const FindReplacePanel = lazy(() => import("./FindReplacePanel").then((m) => ({ default: m.FindReplacePanel })));
const UnsavedCloseDialog = lazy(() => import("./UnsavedCloseDialog").then((m) => ({ default: m.UnsavedCloseDialog })));
const RowCommentsDialog = lazy(() => import("./RowCommentsDialog").then((m) => ({ default: m.RowCommentsDialog })));
const WorkflowRequestDialog = lazy(() => import("./WorkflowRequestDialog").then((m) => ({ default: m.WorkflowRequestDialog })));
const ImportWizardDialog = lazy(() => import("./ImportWizardDialog").then((m) => ({ default: m.ImportWizardDialog })));
const RailPanelContent = lazy(() => import("./RailPanelContent").then((m) => ({ default: m.RailPanelContent })));

const CalendarView = lazy(() => import("../render/calendar/CalendarView").then((m) => ({ default: m.CalendarView })));
const BoardView = lazy(() => import("../render/board/BoardView").then((m) => ({ default: m.BoardView })));
const NetworkView = lazy(() => import("../render/network/NetworkView").then((m) => ({ default: m.NetworkView })));
const MilestoneMapView = lazy(() => import("../render/milestoneMap/MilestoneMapView").then((m) => ({ default: m.MilestoneMapView })));
const MediaModal = lazy(() => import("../render/milestoneMap/MediaModal").then((m) => ({ default: m.MediaModal })));
const GanttImageDialogHost = lazy(() => import("./GanttImageDialog").then((m) => ({ default: m.GanttImageDialogHost })));
const OutputPreview = lazy(() => import("./OutputPreview").then((m) => ({ default: m.OutputPreview })));
const ReportView = lazy(() => import("./ReportView").then((m) => ({ default: m.ReportView })));
const DashboardView = lazy(() => import("./DashboardView").then((m) => ({ default: m.DashboardView })));
const MyWorkView = lazy(() => import("./MyWorkView").then((m) => ({ default: m.MyWorkView })));
const SnapshotView = lazy(() => import("./SnapshotView").then((m) => ({ default: m.SnapshotView })));
const ScenarioCompareView = lazy(() => import("./ScenarioCompareView").then((m) => ({ default: m.ScenarioCompareView })));
const LevellingReview = lazy(() => import("./LevellingReview").then((m) => ({ default: m.LevellingReview })));
const StudioPortfolioModal = lazy(() => import("./StudioPortfolioModal").then((m) => ({ default: m.StudioPortfolioModal })));
const SheetComposerModal = lazy(() => import("./SheetComposerModal").then((m) => ({ default: m.SheetComposerModal })));
const WorkbookMatrixModal = lazy(() => import("./WorkbookMatrixModal").then((m) => ({ default: m.WorkbookMatrixModal })));
const ShortcutsTable = lazy(() => import("./ShortcutsTable").then((m) => ({ default: m.ShortcutsTable })));
const ActionResult = lazy(() => import("./ActionResult").then((m) => ({ default: m.ActionResult })));
const WhyPanel = lazy(() => import("./panels/WhyPanel").then((m) => ({ default: m.WhyPanel })));
const ScheduleView = lazy(() => import("../render/ScheduleView").then((m) => ({ default: m.ScheduleView })));

function sameActionResult(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}
const SettingsPanel = lazy(() => import("./SettingsPanel").then((m) => ({ default: m.SettingsPanel })));
const WelcomeTour = lazy(() => import("./WelcomeTour").then((m) => ({ default: m.WelcomeTour })));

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

/**
 * Whether focus is inside the Calendar or the Board view (0.6.6) — each answers its own drags by
 * keyboard (`keys/defaults.ts`), so the shell must not read those chords as the grid's.
 */
const surfaceHasFocus = (surface: "calendar" | "board"): boolean => {
  const el = typeof document === "undefined" ? null : document.activeElement;
  return !!(el && el instanceof Element && el.closest(`[data-surface="${surface}"]`));
};

const shellContext = () => {
  const timeline = timelineHasFocus();
  const calendar = surfaceHasFocus("calendar");
  const board = surfaceHasFocus("board");
  return {
    app: true,
    timeline,
    calendar,
    board,
    // ⚠ Still "not another surface", never "the grid has focus" — `timelineHasFocus`'s reason.
    grid: !timeline && !calendar && !board,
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
const VIEW_CHORD_COMMANDS = ["view.splitRatio", "view.board", "view.calendar", "view.network", "view.dashboard", "view.milestoneMap"];
import {
  consumePendingInitialView,
  openPanel,
  setDockBridge,
  setOpenBoard,
  setOpenCalendar,
  setOpenMilestoneMap,
  setOpenNetwork,
  setOpenPanel,
  setShowBoard,
  setShowCalendar,
  setShowGrid,
  setShowNetwork,
  setToggleDetail,
} from "../model/viewSurfaces";
import { useUiDockStore } from "../state/uiDockStore";
import { selectionChordFor } from "./selectionChords";
import { undoChordFor } from "./undoChords";
import { useWorkspaceStore } from "../state/workspaceStore";
import { DOCK_PANELS, type DockPanelId } from "../model/workspace";
import { hydrateRecentFiles, useRecentFilesStore } from "../state/recentFilesStore";
import { useKeybindingsStore } from "../state/keybindingsStore";
import { useWorkspaceSettingsStore } from "../state/workspaceSettingsStore";
import { focusComposer } from "./composerFocus";
import { hasTauri, setUnsaved, takeLaunchDeepLink } from "../ipc/commands";
import { launchAction } from "./startup";
import { shouldAutosave } from "./autosave";
import { canSaveInPlace } from "../platform/file";
import { isWebFileKey } from "../platform/webHandles";
import { isDesktopSurface } from "../state/surface";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { decodeDataUrlBytes } from "../model/attachment";
import { registerAttachmentSaver, registerScheduleOpener } from "../state/fileExplorerStore";

const MAP_EDGE = "below" as const;

const components = {
  schedule: () => (
    <Suspense fallback={null}>
      <ScheduleView />
    </Suspense>
  ),
  detail: () => (
    <div className={UI_SCALE_CLASS} style={{ height: "100%" }}>
      <Suspense fallback={null}>
        <WhyPanel />
      </Suspense>
    </div>
  ),
  calendar: () => (
    <Suspense fallback={null}>
      <CalendarView />
    </Suspense>
  ),
  board: () => (
    <Suspense fallback={null}>
      <BoardView />
    </Suspense>
  ),
  network: () => (
    <Suspense fallback={null}>
      <NetworkView
        save={(kind, defaultName, data, mime) =>
          saveArtifact({ defaultName, data, mime, format: ARTIFACT_FORMATS[kind], title: "Export network diagram" })
        }
      />
    </Suspense>
  ),
  // §6.5 — `render/`, so like the three above it never takes `theme.scale`. Its exports are
  // written through `platform/`'s one save path, handed in because `render/` may not import it.
  map: () => (
    <Suspense fallback={null}>
      <MilestoneMapView
        save={(kind, defaultName, data, mime) => saveArtifact({ defaultName, data, mime, format: ARTIFACT_FORMATS[kind], title: "Export milestone map" })}
      />
    </Suspense>
  ),
};

registerAttachmentSaver(async (defaultName, dataUrl, mime) => {
  const bytes = decodeDataUrlBytes(dataUrl);
  if (!bytes) return false;
  const ext = defaultName.includes(".") ? defaultName.split(".").pop()!.toLowerCase() : "bin";
  await saveArtifact({
    defaultName,
    data: bytes,
    mime: mime || "application/octet-stream",
    format: { label: "Attached file", extensions: [ext] },
    title: `Save ${defaultName}`,
  });
  return true;
});

registerScheduleOpener(async (target) => {
  const st = useSheetStore.getState();
  if (st.dirty && typeof window !== "undefined" && typeof window.confirm === "function") {
    const proceed = window.confirm(`Open "${target.name}" and discard unsaved changes on "${st.sheet.name}"?`);
    if (!proceed) return false;
  }
  if (target.kind === "path") {
    await st.openRecent(target.path, { canAsk: true });
    return !useSheetStore.getState().ioError;
  }
  const bytes = await target.readBytes();
  await st.openWebBytes(target.name, bytes);
  return !useSheetStore.getState().ioError;
});

function dockPanelTitle(id: DockPanelId): string {
  switch (id) {
    case "schedule":
      return t("app.tab.schedule");
    case "detail":
      return t("app.tab.detail");
    case "calendar":
      return t("app.tab.calendar");
    case "board":
      return t("app.tab.board");
    case "network":
      return t("app.tab.network");
    case "map":
      return t("app.tab.milestoneMap");
  }
}

export default function App() {
  const theme = useSettingsStore((s) => s.settings.theme);
  const language = useSettingsStore((s) => s.settings.general.language);
  const { version: i18nVersion } = useT();
  const ganttImageOpen = useGanttImageDialogStore((s) => s.open);
  const outputPreviewOpen = useOutputStore((s) => s.previewOpen);
  const reportViewOpen = useReportViewStore((s) => s.openId !== null);
  const dashboardViewOpen = useDashboardViewStore((s) => s.openId !== null);
  const myWorkOpen = useMyWorkViewStore((s) => s.open);
  const snapshotViewOpen = useSnapshotViewStore((s) => s.openId !== null || s.compare !== null);
  const mediaModalOpen = useMilestoneMapViewStore((s) => s.mediaId !== null);
  const focusMode = useStudioModeStore((s) => s.focusMode);
  const compactToolbar = useStudioModeStore((s) => s.compactToolbar);
  const touchMode = useStudioModeStore((s) => s.touchMode);
  const portfolioOpen = usePortfolioModalStore((s) => s.open);
  const sheetComposerOpen = useSheetComposerModalStore((s) => s.open);
  const workbookMatrixOpen = useWorkbookMatrixModalStore((s) => s.isOpen || s.pendingPdfKind !== null);
  const deckActive = usePresentationDeckStore((s) => s.active);
  /*
   * ⚠ The row is SHORTER when the system bar carries the menus, because then it holds only the
   * theme and profile pickers. Keyed on INSTALLED rather than the platform, for the reason
   * `nativeMenu.ts` records: a failed `set_app_menu` must leave the full menu bar showing.
   */
  const nativeMenuBar = useNativeMenuBar();

  const documentOpen = useSheetStore((s) => s.documentOpen);

  useEffect(() => {
    const captureHashToken = () => {
      const token = extractAuthTokenFromHash(window.location.hash);
      if (!token) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      useSecretsStore.getState().setKey("collab.sessionToken", token);
      useNoticeStore.getState().show("Signed in via browser handoff (vouched session).");
      if (useSettingsStore.getState().settings.collab.serverUrl) {
        void conductor.dispatch("collab.checkSession", {});
      }
    };
    captureHashToken();
    window.addEventListener("hashchange", captureHashToken);
    return () => window.removeEventListener("hashchange", captureHashToken);
  }, []);

  useEffect(() => {
    const search = window.location.search;
    if (!search) return;
    const params = new URLSearchParams(search);
    let touched = false;

    const connectTarget = extractConnectUriFromSearch(search);
    if (connectTarget) {
      params.delete("connect");
      touched = true;
      const uri = `amalgative://connect?url=${encodeURIComponent(connectTarget.serverUrl)}${connectTarget.room ? `&room=${encodeURIComponent(connectTarget.room)}` : ""}`;
      void conductor.dispatch("collab.applyConnectUri", { uri });
      useNoticeStore.getState().show(`Paired with ${connectTarget.serverUrl}`);
    }

    const deepLink = extractDeepLinkFromSearch(search);
    if (deepLink) {
      for (const k of ["open", "kind", "id", "code", "label"]) params.delete(k);
      touched = true;
      if (deepLink.kind === "sequence_room") {
        void conductor.dispatch("collab.setRoom", { room: deepLink.id });
        useNoticeStore.getState().show(`Opened linked room ${deepLink.label || deepLink.id}`);
      }
    }

    if (touched) {
      const nextQs = params.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${nextQs ? `?${nextQs}` : ""}${window.location.hash}`);
    }
  }, []);

  useEffect(() => {
    if (!hasTauri()) return;
    const handleIncomingAppUri = (uri: string) => {
      const hashIdx = uri.indexOf("#");
      if (hashIdx >= 0) {
        const token = extractAuthTokenFromHash(uri.slice(hashIdx));
        if (token) {
          useSecretsStore.getState().setKey("collab.sessionToken", token);
          useNoticeStore.getState().show("Signed in via desktop handoff (vouched session).");
          if (useSettingsStore.getState().settings.collab.serverUrl) {
            void conductor.dispatch("collab.checkSession", {});
          }
          return;
        }
      }
      const pairing = parseConnectUri(uri);
      if (pairing) {
        void conductor.dispatch("collab.applyConnectUri", { uri });
        useNoticeStore.getState().show(`Paired with ${pairing.serverUrl}`);
        return;
      }
      const dl = parseDeepLinkUri(uri);
      if (dl && dl.kind === "sequence_room") {
        void conductor.dispatch("collab.setRoom", { room: dl.id });
        useNoticeStore.getState().show(`Opened linked room ${dl.label || dl.id}`);
      }
    };
    void takeLaunchDeepLink().then((uri) => {
      if (uri) handleIncomingAppUri(uri);
    });
  }, []);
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
    void import("./resultSentence").then(({ describe }) => {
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
        current && current[0] === title && sameActionResult(current[1], result) ? null : [title, result, action],
      );
    });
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
  const dockWrapRef = useRef<HTMLDivElement | null>(null);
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
    void useCalendarLibraryStore.getState().hydrate();
    // §14's authored rules are workspace assets too, and hydrate the same way.
    void usePermissionsStore.getState().hydrate();
    // §3.8 / §18.4's named standards, likewise. ⚠ Nothing is seeded for these,
    // so an empty list before this resolves is the correct state, not a gap.
    void useRuleSetsStore.getState().hydrate();
    // §18.4's saved schedule templates — the same workspace shelf.
    void useTemplatesStore.getState().hydrate();
    // Task templates, on the same shelf as the schedule templates.
    void useTaskTemplatesStore.getState().hydrate();
    // Saved reusable column sets — the same workspace shelf.
    void useColumnSetsStore.getState().hydrate();
    // §7.1's resource pool — workspace-level for the same reason (§18.1 lists it
    // beside billing and members) and seeded with nothing, for the same reason
    // as the standards above: there is no house crew anybody could ship.
    void useResourcePoolStore.getState().hydrate();
    // §8.3's chart of accounts, workspace-level for the same reason.
    void useCostCodeStore.getState().hydrate();
    void useStudioBrandStore.getState().hydrate();
    void useMaterialLibraryStore.getState().hydrate();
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
      const command = selectionChordFor(e, shellContext());
      if (!command) return;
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
   * Undo and Redo — `Ctrl`/`Cmd`+`Z`, `Ctrl`/`Cmd`+`Shift`+`Z`, `Ctrl`+`Y` — through `conductor.dispatch`
   * when focus is outside Grid/inputs (`undoChordFor` + `shouldHandleGlobalUndoRedo`).
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const command = undoChordFor(e, shellContext());
      if (!command) return;
      if (!shouldHandleGlobalUndoRedo(e.target as HTMLElement | null, useSheetStore.getState().editing)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      void conductor.dispatch(command, {});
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

  /** Global Mod+Z / Mod+Shift+Z / Mod+Y handled above via undoChordFor + shouldHandleGlobalUndoRedo. */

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
    const title = dockPanelTitle(id);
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
    (id: DockPanelId): "opened" | "closed" => {
      const api = dockApi.current;
      const existing = api?.getPanel(id);
      // Close when it is currently visible (critical for split-docked panes like
      // Row Detail whose group sits below Schedule/Board/Network while another pane
      // holds active focus) or active.
      if (existing && (existing.api.isVisible || existing.api.isActive)) {
        // ⚠ Never leave the window empty. Closing the last panel would give a
        // blank shell with no obvious way back, which reads as a crash.
        if ((api?.panels.length ?? 0) > 1) {
          api!.removePanel(existing);
          if (id === "detail") useUiDockStore.getState().setDetailOpen(false);
          return "closed";
        }
        return "opened";
      }
      showDockPanel(id);
      if (id === "detail") useUiDockStore.getState().setDetailOpen(Boolean(api?.getPanel("detail")));
      return "opened";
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
      // 0, also: focus is in the levelling review (non-modal) — it cancels itself (`LevellingReview.tsx`).
      if (escapeBelongsToLevellingReview(e.target as Element | null)) return;
      // 0b: an open <Select> popup handles Esc itself — do not close the dock panel beneath it.
      if (escapeBelongsToOpenSelect(e.target as Element | null, Boolean(document.querySelector(".uisel-popup")))) return;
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
    const toggler = (id: "calendar" | "board" | "network" | "map") => () => {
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
    setShowBoard(() => {
      if (!dockApi.current) return null;
      showDockPanel("board");
      return "opened";
    });
    setOpenNetwork(toggler("network"));
    setShowNetwork(() => {
      if (!dockApi.current) return null;
      showDockPanel("network");
      return "opened";
    });
    setShowGrid(() => {
      if (!dockApi.current) return null;
      showDockPanel("schedule");
      return "opened";
    });
    setToggleDetail(() => {
      if (!dockApi.current) return null;
      return toggleDockPanel("detail");
    });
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
      setShowBoard(null);
      setOpenNetwork(null);
      setShowNetwork(null);
      setShowGrid(null);
      setToggleDetail(null);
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
          splitRatio: useSheetStore.getState().view.splitRatio,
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
        if (dock.splitRatio !== undefined) useSheetStore.getState().setSplitRatio(dock.splitRatio);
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

  useEffect(() => {
    applyDocumentLocale(language);
  }, [language]);

  useEffect(() => {
    const api = dockApi.current;
    if (!api) return;
    for (const id of ["schedule", "detail", "calendar", "board", "network", "map"] as const) {
      api.getPanel(id)?.api.setTitle(dockPanelTitle(id));
    }
  }, [dockReady, language, i18nVersion]);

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
    const mustAsk = () => hasUnsavedWork(useSheetStore.getState()) || closeShouldMentionUnsent(useCollabStore.getState());
    void setUnsaved(mustAsk());
    const offSheet = useSheetStore.subscribe((st, prev) => {
      if (hasUnsavedWork(st) !== hasUnsavedWork(prev)) void setUnsaved(mustAsk());
    });
    const offCollab = useCollabStore.subscribe((c, p) => {
      if (closeShouldMentionUnsent(c) !== closeShouldMentionUnsent(p)) void setUnsaved(mustAsk());
    });
    return () => {
      offSheet();
      offCollab();
    };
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
      title: dockPanelTitle("detail"),
      position: { direction: detail.direction },
    });
    if (detail.sizeToHeight) {
      api.getPanel("detail")?.api.setSize({ height: Math.round(api.height * 0.26) });
    }
    useUiDockStore.getState().setDetailOpen(Boolean(api.getPanel("detail")));
  }, [dockReady, settingsHydrated]);

  useEffect(() => {
    const api = dockApi.current;
    if (!api || !dockReady) return;
    if (deckActive || (compactToolbar && !useSheetStore.getState().selection.rowId)) {
      const p = api.getPanel("detail");
      if (p) {
        p.api.close();
        useUiDockStore.getState().setDetailOpen(false);
      }
    }
  }, [deckActive, compactToolbar, dockReady, settingsHydrated]);

  /** Keep Dockview dimensions synchronized with its flex wrapper when viewport resizes (e.g. 900x700 -> 1280x800). */
  useEffect(() => {
    if (!documentOpen || !dockReady) return;
    const el = dockWrapRef.current;
    if (!el) return;
    const sync = () => {
      const api = dockApi.current;
      if (api && el.clientWidth > 0 && el.clientHeight > 0) {
        api.layout(el.clientWidth, el.clientHeight);
      }
    };
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    window.addEventListener("resize", sync);
    sync();
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [documentOpen, dockReady]);

  const onReady = (event: DockviewReadyEvent) => {
    // §6.4 opens as a TAB beside the schedule rather than replacing it: a
    // calendar and a Gantt answer different questions about the same week, and
    // swapping one for the other loses the comparison.
    dockApi.current = event.api;
    // Grid left, Gantt right — spec.md §6.2's split view, with the divider the
    // user can take to either extreme. Detail spans the bottom.
    // Grid and Gantt are ONE panel now (§6.2) — the divider inside it does the
    // splitting, and can be taken to either extreme for a single-pane view.
    event.api.addPanel({ id: "schedule", component: "schedule", title: dockPanelTitle("schedule") });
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
      useUiDockStore.getState().setDetailOpen(Boolean(event.api.getPanel("detail")));
    };
    syncHeaders();
    event.api.onDidLayoutChange(syncHeaders);
    event.api.onDidAddPanel(() => {
      useUiDockStore.getState().setDetailOpen(Boolean(event.api.getPanel("detail")));
    });
    // §6.5 — closing the map panel leaves presentation mode, so reopening it shows the controls.
    // ⚠ Here, not in the panel's unmount: StrictMode's rehearsal unmount would clear it on entry.
    event.api.onDidRemovePanel((p) => {
      if (p.id === "map") useMilestoneMapViewStore.getState().setPresenting(false);
      useUiDockStore.getState().setDetailOpen(Boolean(event.api.getPanel("detail")));
    });
    const wantedView = consumePendingInitialView();
    if (wantedView && wantedView !== "grid") {
      showDockPanel(wantedView);
    }
  };

  return (
    <div
      data-studio-compact={compactToolbar ? "true" : undefined}
      data-studio-touch={touchMode ? "true" : undefined}
      style={{ display: "flex", flexDirection: "column", height: "100vh" }}
    >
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
          display: deckActive ? "none" : "flex",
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
          It renders nothing when the workspace hides it or a client deck is playing. */}
      {!deckActive && <AppToolbar onResult={showResult} />}
      <Suspense fallback={null}>
        {/* The add-a-column dialog, mounted ONCE: Insert ▸ Column…, the toolbar, the column
            header's menu and the "+" after the last header all open it (`columnDialogStore.ts`). */}
        <ColumnDialogHost />
        {/* File ▸ Export ▸ Gantt as PNG… — size, dates, rows and colours, then Save or Copy. */}
        {ganttImageOpen && <GanttImageDialogHost onResult={showResult} />}
        {/* §18.4's New schedule chooser and Save as template — the File menu and the start screen
            both open them (`templateDialogStore.ts`). */}
        <TemplateDialogHost />
        {/* Insert ▸ Recurring task… and Change how it repeats… — mounted once, opened through its store. */}
        <RecurrenceDialogHost />
      </Suspense>

      {/* §13.3 — above the workspace, not inside a panel: a lost edit is not
          something to go looking for. It renders nothing when there is nothing. */}
      <WebUpdateBanner />
      <FileErrorBanner />
      <Suspense fallback={null}>
        <ConflictBanner />
      </Suspense>
      {/* Editing a scenario: every edit goes to it, not the live schedule — said above the grid. */}
      <ScenarioEditBanner />
      {/* A colleague unshared a scenario on screen: said politely, focus rescued (always mounted). */}
      <ScenarioUnsharedSaid />
      {/* What a bar drag just did, with Undo — floating, so it never moves the rows. */}
      <TransientNotice />
      {/* Copy formatting, armed: what the next click does, and how to stop it. */}
      <FormatPainterBanner />
      <DuePackBanner />

      {/* ⚠⚠ The in-app Open/Save chooser (adopted from Draft).
          Mounted ONCE at the top level and renders nothing until a request
          arrives — `serveFileDialog` takes a single listener and REPLACES it,
          so a second mount would silently swallow the first one's answer.
          `platform/file.ts` falls back to Tauri's native dialog when this is
          not mounted, so nothing breaks in a partial harness. */}
      <Suspense fallback={null}>
        <FileDialog />
      </Suspense>

      {deckActive && (
        <Suspense fallback={null}>
          <PresentationDeckNotes />
        </Suspense>
      )}

      <div style={{ flex: "1 1 auto", minHeight: 0, overflow: "hidden", display: "flex" }}>
        {!focusMode && !deckActive && (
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
        )}
        {/*
          ⚠⚠ **`settings` is excluded here and rendered as a MODAL below** — see
          `SettingsPanel`'s docblock. Without this clause the rail would still
          open a resizable column, empty, beside the modal: the panel id is what
          the ⚙ and `openPanel` set, and it is deliberately unchanged so the
          public surface does not move for a layout decision.

          ⚠ `schedule` and `detail` are excluded for the older reason — they
          live in the dock, not the drawer.
        */}
        {!focusMode && !deckActive && panel && panel !== "schedule" && panel !== "detail" && panel !== "settings" && (
          <>
            <div
              className={UI_SCALE_CLASS}
              style={{
                width: railWidth,
                flex: "0 0 auto",
                height: "100%",
                minHeight: 0,
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
                background: "var(--bg-panel)",
                borderRight: "1px solid var(--border)",
              }}
            >
              <div className="rail-drawer-head">
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {panelById(panel)?.label ?? panel}
                </span>
                <button
                  type="button"
                  aria-label="Close panel"
                  title="Close panel"
                  onClick={() => {
                    setPanel(null);
                    useWorkspaceStore.getState().setRailOpen(null);
                  }}
                  style={{
                    background: "transparent",
                    border: "1px solid transparent",
                    borderRadius: 4,
                    color: "var(--text-dim)",
                    cursor: "pointer",
                    fontSize: 12,
                    lineHeight: 1,
                    padding: "2px 6px",
                  }}
                >
                  ✕
                </button>
              </div>
              <div style={{ flex: "1 1 auto", minHeight: 0, overflow: "hidden" }}>
                <Suspense fallback={<div style={{ padding: 12, fontSize: 11, color: "var(--text-dim)" }}>Loading…</div>}>
                  <RailPanelContent panel={panel} onResult={showResult} />
                </Suspense>
              </div>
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
        <div
          ref={dockWrapRef}
          style={{
            flex: "1 1 auto",
            minWidth: 0,
            minHeight: 0,
            height: "100%",
            overflow: "hidden",
            paddingBottom: deckActive ? 68 : 0,
            boxSizing: "border-box",
          }}
        >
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
            <Suspense fallback={null}>
              <StartScreen />
            </Suspense>
          )}
        </div>
      </div>

      <Suspense fallback={null}>
        <CommandPalette onResult={showResult} />
        <RowCommentsDialog />
        <WorkflowRequestDialog />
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
          <Suspense fallback={null}>
            <UpdatePanel onClose={() => setUpdatePanelOpen(false)} prepareToRestart={prepareToRestart} />
          </Suspense>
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
      </Suspense>

      <Suspense fallback={null}>
        {/* §12 — the artifact, over everything. Opened by `output.preview`. */}
        {outputPreviewOpen && <OutputPreview />}
        {/* §12.1 — an open report, over everything like the output preview. */}
        {reportViewOpen && <ReportView />}
        {/* §12.2 — an open dashboard, at the report view's layer. */}
        {dashboardViewOpen && <DashboardView />}
        {/* §7.7 — My Work & cross-sheet person workload view, at the report/dashboard layer. */}
        {myWorkOpen && <MyWorkView />}
        {/* §6.6 — a picture opened full size, from the Milestone Map or the Gantt. */}
        {mediaModalOpen && <MediaModal />}
        {/* §12.3 — a frozen snapshot, or two compared; after the live views so it sits over them. */}
        {snapshotViewOpen && <SnapshotView />}
        {/* Compare scenarios — what-if versions side by side, with Adopt. */}
        <ScenarioCompareView />
        <LevellingReview />
        {portfolioOpen && <StudioPortfolioModal />}
        {sheetComposerOpen && <SheetComposerModal />}
        {workbookMatrixOpen && <WorkbookMatrixModal />}
        <ImportWizardDialog />
      </Suspense>

      {/*
        ⚠ The result panel opens BELOW the schedule while focus stays where the person was (the
        grid, usually), so a screen reader was never told an import or export report had appeared.
        One polite line, always mounted — a live region speaks when its text changes — says which
        (0.6.5 accessibility re-walk). Off-screen by the clip-rect idiom `ScheduleView` uses.
      */}
      <div data-action-result-said role="status" aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
        {actionResult ? `${actionResult[0]} — shown below the schedule.` : ""}
      </div>
      {actionResult && (
        <Suspense fallback={null}>
          <ActionResult
            title={actionResult[0]}
            value={actionResult[1]}
            action={actionResult[2]}
            onClose={() => setActionResult(null)}
            renderShortcuts={(v) => (isShortcuts(v) ? <ShortcutsTable value={v} /> : null)}
          />
        </Suspense>
      )}
      {!focusMode && !deckActive && <SheetTabs />}
      {!focusMode && !deckActive && <StatusBar />}
      {deckActive && (
        <Suspense fallback={null}>
          <PresentationDeckBar />
        </Suspense>
      )}
    </div>
  );
}
