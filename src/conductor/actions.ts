/**
 * Sequence's actions — the content half of `plan.md` A12. Forked from nothing:
 * the editor's `actions.ts` is 1,307 lines of `markup.draw` and none of it
 * generalizes.
 *
 * **Invariant 9: nothing is reachable only by clicking.** Every user-facing
 * capability registers here *before* it gets a button, because the registry is
 * what the GUI, the keymap, the command palette, automation actions
 * (`spec.md` §11.4) and MCP (`spec.md` §15.5) all dispatch through. A feature
 * that ships as a click handler is a feature all five surfaces silently lack.
 *
 * The menu bar is a RENDERING of this registry, not a parallel implementation —
 * that is the whole payoff of A13, and what stops the surfaces drifting. Adding
 * a feature means adding an action here first.
 *
 * Only capabilities that actually work are registered: a tool in the MCP
 * manifest that fails when called is worse than an honest short list.
 */

import { activeBaseline } from "../model/baseline";
import { REPORT_SUMMARY_FNS, ReportSchema } from "../model/report";
import { runReport } from "../model/reportRun";
import { useReportViewStore } from "../state/reportViewStore";
import { useDashboardViewStore } from "../state/dashboardViewStore";
import { DashboardSchema } from "../model/dashboard";
import { dashboardData } from "../engine/dashboard";
import { dashboardInputsFor } from "./dashboardInputs";
import { withPrintableImages } from "./widgetImages";
import { SNAPSHOT_KINDS, SnapshotSchema, type Snapshot } from "../model/snapshot";
import { PACK_PAGE_SIZES, PackSchema, type Pack } from "../model/pack";
import { changeRegister, lookaheadTable, producePack, type PackDeps, type PackRowState } from "./pack";
import { ACTION_KINDS, AutomationRuleSchema, TRIGGER_KINDS, UNAVAILABLE_ACTIONS, UNAVAILABLE_TRIGGERS, type AutomationRule } from "../model/automation";
import { ruleSentence } from "../model/automationSentence";
import { findLoop, loopSentence, ruleProblems } from "../engine/automation";
import { answerCatchUp, answerPaused, automationNow, checkDue, MAX_DEPTH, qualityCompleted, runNow, sentenceNames } from "./automation";
import { useAutomationStore } from "../state/automationStore";
import { zipFiles } from "../output/zip";
import { compareDashboards, compareReports, defaultName, nextNumber, reportCsv, snapshotsOf } from "../engine/snapshot";
import { useSnapshotViewStore } from "../state/snapshotViewStore";
import type { ReportResult } from "../model/reportRun";
import type { DashboardData } from "../engine/dashboard";
import { dashboardPages } from "../output/dashboardPage";
import type { PlottedPage } from "../output/draw";
import { isFormula, parse } from "../engine/formula/parse";
import { rowLabel } from "../model/rowLabel";
import { z } from "zod";
import { isPanelEnabled } from "../panels/panels";
import { sequenceHost } from "../licensing/sequenceHost";
import { openTour } from "../state/tourStore";
// ⚠⚠ These four handlers used to call `openDocumentation`/`reportIssue`/
// `requestFeature`/`supportDevelopment` from the VENDORED `licensing/ui/HelpDialogs`.
// Every one of those is `void host.openExternal(...)` / `void host.openMail(...)` —
// the promise is DISCARDED inside the vendored function, so a browser that never
// launched read back to the caller as `{ opened: … }`. The handlers now call the
// host directly and AWAIT it, so a rejection reaches whoever asked.
// ⚠ Importing a vendored module is not editing it: the constants and the two
// mail-composing functions below are the vendored helpers' own arguments,
// reproduced exactly rather than re-derived. `openMail` builds the `mailto:` and
// delegates to `openExternal` inside `sequenceHost.ts` — do not rebuild it here.
import { KOFI_URL, SUPPORT_EMAIL, githubIssueUrl, issueMailBody, issueMailSubject } from "../licensing/core/host.ts";
import { isOpenLicence, type OpenLicence } from "../licensing/core/types.ts";
import { conductor } from "./conductor";
import { COLUMN_TYPES, CONSTRAINT_LABELS, CONSTRAINT_TYPES, RELATIONSHIP_TYPES, SchedulingModeSchema, VIEW_TYPES } from "../model";
import type { CellValue, Column, ColumnId, RowId, Sheet } from "../model";
import { CREATABLE_COLUMN_TYPES, findSystemColumn, type ColumnType } from "../model/column";
import { collapsedForLevel } from "../model/row";
import { addLinkWrite, removeLinkWrite } from "../model/linkEdit";
import { moveBars, nudgeBar } from "../model/barNudgeSurface";
import { nothingToDo } from "../model/nothingToDo";
import { valuesFor } from "../model/dropdownValues";
import { choiceContext, choicesFor, visibleChoices } from "../model/cellChoices";
import { DEFAULT_SYMBOL_SET, SYMBOL_SET_IDS } from "../model/symbols";
import { isGroupable } from "../model/column";
import { hideRefusal, resolveInsertAfter } from "../model/columnPlacement";
import { checkColumnRules } from "../model/columnRules";
import { previewConversion } from "../model/convert";
import { viewIsShareable } from "../model/permissions";
import { newId } from "../model/ids";
import { lookaheadReaders } from "../model/lookaheadReaders";
import { assignmentLabel, AssignmentSchema, UNIT_KINDS } from "../model/assignment";
import { WEEKDAY_NAMES } from "../model/dates";
import { applyLevelling, proposeLevelling } from "../engine/levelling";
import { LOAD_UNITS, bucketLabel, loadBlocker, resourceLoad } from "../engine/resourceLoad";
import { useResourceLoadStore } from "../state/resourceLoadStore";
import { costMapFor, costOfFor, costReadersFor, rowCosts } from "../engine/cost";
import { compressionCandidates } from "../engine/compression";
import { compareBaselines } from "../engine/windows";
import { delayWindowsForSheet } from "../engine/delayWindows";
import { diffScenario } from "../engine/scenarioDiff";
import { shiftHours, shiftMinutes } from "../model/shifts";
import { DEFAULT_CALENDAR } from "../engine/calendar/calendar";
import { demoSheet } from "../model/factory";
import { KEPT, LEFT_OUT, instantiateTemplate, isDateStr, nextMonday } from "../model/scheduleTemplate";
import { STARTER_TEMPLATES } from "../model/starterTemplates";
import { useTemplatesStore } from "../state/templatesStore";
import { BLANK_TEMPLATE, resolveTemplate, templateChoices } from "./templates";

/**
 * How many empty rows `File ▸ New` starts a schedule with.
 *
 * ⚠ Ten is the number decided on (about ten), and the reason is mechanical rather than aesthetic: every way
 * of adding a row acts relative to an existing one, so zero rows is a state with no exit.
 */
const STARTER_ROWS = 10;
import { allocationProblem, rollUpByCostCode } from "../model/costCode";
import { useCostCodeStore } from "../state/costCodeStore";
import { useCommentsStore } from "../state/commentsStore";
import { isResolved, repliesTo, threadRoots } from "../model/comment";
import { projectEarnedValue } from "../engine/earnedValue";
import { EAC_FORMULAS, type EacFormula } from "../model/costSettings";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { serializeScheduleStatus } from "../model/scheduleStatus";
import { buildScheduleStatusDocument } from "../model/scheduleStatusExport";
import { makeValueReader, matchCounts, shadowSources, OVERRIDE, UNSCOPED } from "../model/formatting";
import { paintFormat, pickUpFormat, wholeRowsSelected } from "../model/formatPainter";
import { useFormatPainterStore } from "../state/formatPainterStore";
import { BAR_LABEL_SLOTS, FilterSchema, LINK_MODES, NAME_COLUMN, TIER_UNITS, isFiltering } from "../model/view";
import { arrayBufferToBase64, hasTauri } from "../ipc/commands";
import { useSheetStore } from "../store/sheetStore";
import { selectedRowIds } from "../store/rowSelection";
import { useCollabStore } from "../state/collabStore";
import { useNoticeStore } from "../state/noticeStore";
import { duplicateSentence } from "../model/duplicateRows";
import { useSecretsStore } from "../state/secretsStore";
import { qualityScore } from "../engine/schedule/quality";
import { qualityChecksFor } from "../engine/schedule/qualityFor";
import { drivenForward, drivingPathBack } from "../engine/schedule/drivingPath";
import { criticalFilterMatch } from "../engine/schedule/critical";
import { proposeDataDate } from "../engine/proposal";
import { planMarkComplete, planMarkNotStarted } from "../engine/progressMark";
import { lookaheadFor } from "../engine/lookahead";
import {
  anchorLabel,
  lengthLabel,
  LOOKAHEAD_MAX_DAYS,
  LOOKAHEAD_PRESETS,
  LOOKAHEAD_PRINT_SIZES,
  LOOKAHEAD_STARTS,
  LOOKAHEAD_TARGETS,
  LookaheadSettingsSchema,
  type LookaheadSettings,
  type LookaheadWindow,
} from "../model/lookAheadSettings";
import { lookAheadPrintSheet, lookAheadPrintTemplate, wallPrintPages, windowedResult } from "./lookAheadPrint";
import { tablePages } from "../output/packPages";
import { importDelimited } from "../io/import/csv";
import { importXlsx } from "../io/import/xlsx";
import { importXer } from "../io/import/xer";
import { toScheduleXml } from "../io/export/scheduleXml";
import { toScheduleXer } from "../io/export/xer";
import { importScheduleXml } from "../io/import/scheduleXml";
import { ReportBuilder, summarize } from "../io/fidelity";
import { toScheduleCsv } from "../io/export/csv";
import { toIcs } from "../io/export/ics";
import { toScheduleXlsx } from "../io/export/xlsx";
import { toLookaheadXlsx } from "../io/export/lookaheadXlsx";
import { useOutputStore } from "../state/outputStore";
import { useRuleSetsStore } from "../state/ruleSetsStore";
import { useRecentFilesStore } from "../state/recentFilesStore";
import { applyDock, captureDock, openBoard, openCalendar, openPanel, showCalendar } from "../model/viewSurfaces";
import { PANELS, VISIBLE_PANELS } from "../panels/panels";
import { MENU_IDS, resolveVisibleMenus } from "../model/menus";
import { useWorkspaceStore } from "../state/workspaceStore";
import { useProfilesStore } from "../state/profilesStore";
import { BUILTIN_PROFILES, builtinProfileById, isBuiltinProfileId } from "../state/builtinProfiles";
import { resolveVisible, unknownIds } from "../model/workspace";
import { DETAIL_SECTIONS, rowDetailFields } from "../model/rowDetail";
import {
  PLANNED_SECTIONS,
  SETTINGS_TREE,
  provenanceOf,
  readSetting,
  searchSettings,
  validateSetting,
  writeSetting,
} from "../model/settingsTree";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { useSettingsStore } from "../state/settingsStore";
import { withShareDefaults } from "../model/shareDefaults";
import { useNotificationsStore } from "../state/notificationsStore";
import { useKeybindingsStore } from "../state/keybindingsStore";
import { useWorkspaceSettingsStore } from "../state/workspaceSettingsStore";
import { LADDER, explainScope, resolveScope } from "../model/settingScope";
import { unreadCount, DIGEST_CADENCES } from "../model/notification";
import {
  effectiveRole,
  explainVerdict,
  ROLES,
  SCOPES,
  serverRole,
  viewExposure,
  type ScopePath,
} from "../model/permissions";
import { usePermissionsStore } from "../state/permissionsStore";
import { matchesFilter } from "../model/arrange";
import {
  OutputTemplateSchema,
  isTemplateLocked,
  readTemplatePath,
  writeTemplatePath,
} from "../output/template";
import { plot, type PlotInput } from "../output/plot";
import { pagesToSvg } from "../output/svg";
import { pagesToPdf } from "../output/pdf";
import { ensureFamilyLoaded, faceLibrary, faceMeasurer, fallbackNote, SHIPPED_FAMILY } from "../output/faceStore";
import { pageToPng } from "../output/png";
import type { PublishedLinkRow } from "../sync/publish";
import { pullPermissionModel, pushPermissionModel } from "../sync/permissionsApi";
import { HISTORY_LIMIT, useHistoryStore } from "../state/historyStore";
import { cellsAt, deletedRow, displayAuthor, recoverableRows, restorePoints, retentionCutoff } from "../model/history";
import { filterHistory, toCsv } from "../model/historyExport";
import {
  bytesToBase64,
  listPublishedLinks,
  mintPublishedLink,
  publishPreflight,
  revokePublishedLink,
} from "../sync/publish";
import { UNWIRED, formatChord, parseChord, keys } from "../keys";

/**
 * ⚠ **This module cannot be hot-updated, and the failure is silent.**
 *
 * Every registration below writes into a module-level registry that rejects
 * duplicate names — deliberately, because two actions answering to one name is a
 * real bug. On HMR Vite re-executes this file, the first registration throws
 * `Duplicate action: app.info`, Vite abandons the update, and the page keeps
 * running the OLD code while the editor shows the new. That is exactly the
 * "landed fix looks inert" trap.
 *
 * ⚠ `import.meta.hot.accept` does NOT fix it — Vite re-imports the module, which
 * throws, before any accept callback can run. The re-execution has to be made
 * harmless instead: detect that we have been here before, skip the registrations
 * (the old handlers are stale anyway) and force a full reload.
 */
const HOT_REEXECUTION = Boolean(import.meta.hot) && conductor.has("app.info");
if (HOT_REEXECUTION) window.location.reload();

/** `conductor.register`, but a no-op on the doomed re-execution above. */
function register(def: Parameters<typeof conductor.register>[0]): void {
  if (!HOT_REEXECUTION) conductor.register(def);
}

/** `conductor.alias`, under the same rule as `register`. */
function alias(oldName: string, target: string): void {
  if (!HOT_REEXECUTION) conductor.alias(oldName, target);
}

const store = () => useSheetStore.getState();

/**
 * Why this call would change nothing on the sheet as it stands, or null — `model/nothingToDo.ts`, the
 * SAME rule the menu bar greys by. ⚠ Asked BEFORE the action runs: afterwards there is always nothing.
 */
const idleReason = (action: string, params?: Record<string, unknown>): string | null => {
  const s = store();
  return nothingToDo(action, params, { view: s.view, rows: s.sheet.rows, baselines: s.sheet.baselines.length });
};

/**
 * A row's duration cell as it stands, so an action can report a change §7.4's
 * triangle made as a consequence of assigning.
 *
 * ⚠ Read from the CELL rather than from the schedule result: the triangle
 * rewrites the cell, and the result is downstream of it. Reading the result
 * would report the change one recalculation late.
 */
const durationCellOf = (sheet: Sheet, rowId: string): string | null => {
  const col = findSystemColumn(sheet.columns, "duration");
  const value = col ? sheet.rows.find((r) => r.id === rowId)?.cells[col.id] : undefined;
  return value === undefined || value === null ? null : String(value);
};

const NO_ARGS = z.object({});

register({
  name: "app.info",
  title: "Application info",
  summary: "Which surface this is (desktop or web) and what it can do",
  description:
    "Which surface this is (desktop or web) and what it can do. An agent should call this first — several operations are withheld from the web surface, and they are refused by capability rather than hidden.",
  kind: "read",
  params: z.object({}),
  handler: () => ({
    product: "Amalgative Sequence",
    surface: hasTauri() ? "desktop" : "web",
    phase: 0,
    capabilities: {
      /**
       * ⚠⚠ **These read `false` on BOTH surfaces, and used to read `hasTauri()`.**
       * §15.2 makes them desktop-only, which is true and was the whole of what
       * this said — so on desktop an agent was told levelling, scenario merge and
       * XER import were available while none of the three was built.
       *
       * ⚠⚠ **Two of the three are built now, and this paragraph was STALE about
       * them until 2026-08-18.** `schedule.level` (ROADMAP 6.2) and
       * `schedule.scenario.new/diff/remove/merge` (6.11) all landed 2026-08-12
       * and are all registered — the note directly below flipped `levelling` on
       * that day and this one was left describing the world before it. Scenario
       * merge is documented at `amalgative.com/docs/manage/scenarios.html`.
       *
       * ⚠ Still true of the THIRD: §17's schedule interchange is named in the
       * menu bar and registered nowhere (6.17, ⬜). Since 2026-08-18 the menu
       * drops it outside a dev build rather than rendering it dead —
       * `MenuBar.tsx`'s `withBuiltOnly` — so a beta tester never sees an import
       * that throws. **The entries are still there and still unbuilt.**
       *
       * ⚠⚠ They were briefly DELETED that day, on the reading that the
       * direction had been ruled out. It was scoped out of the BETA, not out of
       * the product: `spec.md` §17 specifies interchange in full and §17.2
       * argues for it on principle. Deleting the row turned "not yet" into
       * "never" in a file that only records status.
       *
       * ⚠ The comment above them said "stated rather than silently missing",
       * which is the right instinct implemented backwards — it stated them as
       * PRESENT. A capability report that overstates is worse than none: an agent
       * calling `app.info` first, exactly as the description tells it to, plans
       * around three operations that cannot run.
       *
       * ⚠ A capability is `available && built`. Restore the surface test on the
       * line that ships the feature, not before.
       */
      /**
       * ⚠ **Flipped 2026-08-12, on the line that ships the feature** — which is
       * exactly what the note above asks for. `schedule.level` is registered and
       * §7.6's proposal is built, so `available && built` is now `hasTauri()`
       * rather than a flat `false`.
       *
       * ⚠⚠ **And the handler REFUSES on web, not merely reports unavailable.**
       * §15.2 lists levelling among the operations not in the web surface, and
       * `plan.md` §7's table says they are "refused by capability, not hidden".
       * A capability that says no while the action quietly works is the same
       * class of lie as one that says yes while it does not exist.
       *
       * ⚠⚠ **Split 2026-08-12 — this now reports the APPLY half only.** §15.2 was
       * amended so a proposal may be previewed on web, so a flat `hasTauri()`
       * would now be the *other* lie this comment warns about: saying no while
       * the action works. `levellingPreview` below is the read half.
       */
      /**
       * ⛔ `true` since 2026-09-23: the owner allowed applying on the web behind confirmation, so
       * `hasTauri()` here would now be the under-reporting lie the comment above warns about.
       */
      levelling: true,
      /**
       * ⚠ Always true, and it is not decoration: an agent planning around
       * `levelling: false` on web would otherwise never call `schedule.level` at
       * all and would miss a proposal it is entitled to read.
       *
       * ⚠ The pair mirrors `plotSetup` / `outputPreview` immediately below —
       * setup-or-apply gated, reading open — which §15.2 already drew for §12
       * before levelling was built.
       */
      levellingPreview: true,
      /**
       * ⚠ Flipped 2026-08-12 on the line that ships the feature, as the note
       * above asks. `schedule.scenario.merge` is registered and §4.10's merge is
       * built, so `available && built` is `hasTauri()`.
       *
       * ⚠⚠ **§15.2 says "scenario MERGE", not "scenarios"** — and that wording
       * is load-bearing. `.new` and `.diff` are absent from the exclusion list,
       * so forking and comparing work on the web surface and only the merge
       * refuses. The spec draws the preview/apply line itself here, which is
       * evidence for the same split on levelling — except §15.2 lists
       * "levelling" wholesale, so that one stays refused entire and the question
       * stays with the owner.
       */
      // ⛔ `true` since 2026-09-23, with levelling — allowed on the web behind confirmation.
      scenarioMerge: true,
      /**
       * ⚠⚠ **`false` UNTIL 2026-09-17, AND IT WAS FALSE FOR THE WRONG REASON.** It
       * meant "neither direction exists". Both do now — `file.exportXer` (09-14)
       * and `file.importXer` — so reporting `false` would deny a capability the
       * menu offers, which is the under-reporting direction this repo keeps
       * finding in its own documents.
       *
       * ⛔⛔ **AND IT IS `true`, NOT `hasTauri()`, WHICH IS A FINDING RATHER THAN A
       * CHOICE.** `spec.md` §15.2 said the web surface would not import or export
       * XER and Schedule XML files. **Nothing enforces that for any of the four actions** —
       * `file.importXer`, `file.exportXer`, `file.importScheduleXml` and
       * `file.exportScheduleXml` all run on the web surface today, unlike
       * `schedule.level` and `schedule.scenario.merge`, which refuse there by
       * name. ▶ Advertising `hasTauri()` would claim a restriction that does not
       * happen, which is worse than either answer: this flag reports what the
       * product DOES.
       * ⚠ **Enforcing §15.2 would REMOVE working capability from the web build**,
       * including Schedule XML interchange that has shipped for weeks. That is a product
       * decision, not a tidy-up — it needs the owner, and until then this is the
       * honest reading.
       */
      importExportInterchange: true,
      /**
       * ⚠ `importExportInterchange` under its OLD name, which named an application rather than
       * the formats (decided 2026-10-10: renamed, with the old names kept as aliases). An agent's instructions written
       * against the old key still read the same answer; drop it only as a recorded removal.
       */
      importExportP6: true,
      /**
       * ⚠ This was `plotting: hasTauri()`, and that was a misreading of §15.2.
       * What the web surface is denied is **plot setup** — the low-frequency,
       * high-consequence page-and-template configuration nobody should do from
       * a phone at a site meeting. §15.2's *available* list says the opposite
       * about output itself: "reports, dashboards, snapshots, and export to
       * PDF/XLSX". Producing an artifact is exactly what a free viewer or an
       * external collaborator needs to be able to do.
       */
      /**
       * ⛔ `true` since 2026-09-23 (owner's ruling, WEB_PARITY.md #31): template editing always
       * worked on the web and this reported `false` — the under-reporting lie again. §15.2 amended.
       */
      plotSetup: true,
      outputPreview: true,
      outputExport: true,
    },
  }),
});

/**
 * The Help menu's actions — `plan.md` invariant 9: a capability an agent cannot
 * name is not a capability. `help.about` in particular EXISTED IN THE MENU AND
 * IN `menuActions.test.ts` SINCE BEFORE 2026-08-18 WITH NO HANDLER, so clicking
 * it did nothing at all: `MenuBar.run` drops any action the conductor does not
 * have, silently.
 *
 * ⚠ The four that open no dialog do their work in the handler and return what
 * happened. The three that do (`eula`, `acknowledgements`, `about`) return the
 * DATA as well, so an agent asking "what did I agree to" or "what build is this"
 * gets an answer without a window opening.
 */
/**
 * ⚠⚠ Sequence is OPEN SOURCE from 0.6.4 (2026-10-10): nothing is accepted and nothing
 * expires, so `help.about` names the LICENCE where it named an expiry, and `help.eula` — the id is
 * kept, so no agent or menu wiring breaks — returns the licence where it returned an agreement.
 * The compiled-in document is the licensing module's (`licensing/eula.ts`, `kind: "open"`), so
 * both read it rather than restating it.
 */
const sequenceLicence = (): OpenLicence => {
  const e = sequenceHost.eula;
  if (!isOpenLicence(e)) throw new Error("Sequence's compiled-in document is not an open license — re-sync src/licensing from amalgative-support");
  return e;
};

register({
  name: "help.about",
  title: "About Amalgative Sequence",
  summary: "This build's identity — version, channel, release date, and the open-source license it is released under",
  description:
    "This build's identity — version, channel, release date, and the open-source license it is released under. The identifier is the only thing that identifies a build, so it is what a bug report needs.",
  kind: "read",
  params: z.object({}),
  handler: () => {
    const licence = sequenceLicence();
    return {
      product: sequenceHost.build.product,
      version: sequenceHost.build.display,
      build: sequenceHost.build.canonical,
      identifier: sequenceHost.build.full,
      channel: sequenceHost.build.channel,
      releasedOn: sequenceHost.build.releasedOn,
      platform: sequenceHost.build.platform,
      licence: licence.name,
      spdx: licence.spdx,
      copyright: licence.copyright,
    };
  },
});

register({
  name: "help.eula",
  title: "License",
  summary: "The open-source license this build is released under, and its full text",
  description:
    "The open-source license this build is released under — Apache License 2.0 — with its SPDX identifier, copyright line and full text, exactly as the repository's LICENSE states it.",
  kind: "read",
  params: z.object({}),
  handler: () => {
    const licence = sequenceLicence();
    return {
      name: licence.name,
      spdx: licence.spdx,
      copyright: licence.copyright,
      sha256: licence.sha256,
      text: licence.markdown,
    };
  },
});

register({
  name: "help.acknowledgements",
  title: "Acknowledgements",
  summary: "The open-source components this build is made of, with their licenses",
  description:
    "The open-source components this build is made of, with their licenses. Reproducing these is a license obligation under MIT, BSD and Apache-2.0 rather than a courtesy.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    const mod = await sequenceHost.loadNotices?.();
    return {
      count: mod?.NOTICES.length ?? 0,
      components: (mod?.NOTICES ?? []).map((n) => ({ name: n.name, version: n.version, license: n.license })),
    };
  },
});

register({
  name: "app.checkForUpdates",
  title: "Check for updates",
  summary: "Ask whether a newer build exists, and report what was found",
  description:
    "Check whether a newer build of Sequence is available. ⚠⚠ It REPORTS; it never installs. Nothing may install without consent, so installing is a separate click after the unsaved-changes prompt. ⚠ A copy installed by a package manager answers `unavailable` with the reason rather than offering something it must not do: replacing a `.deb`'s binary from inside the app would leave the package database describing a file that is no longer there.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    /**
     * ⚠ Through the LICENCE host's `checkForUpdate`, the seam the licensing module's expiry
     * screen calls (`LicenseGate.tsx`) — a screen an open product never shows, and Sequence is
     * open source from 0.6.4. One implementation, kept for the module's other modes — a second
     * path that checked directly would be a second answer to "can this build update itself".
     */
    // ⚠ Attached by `main.tsx`; absent in a test that never booted the app, and the fallback
    // below is the safe answer rather than a throw.
    const outcome = await sequenceHost.checkForUpdate?.();
    return outcome ?? { kind: "unavailable", reason: "This build cannot update itself." };
  },
});

register({
  name: "help.docs",
  title: "Documentation",
  summary: "Open the documentation website in the default browser",
  description: "Open the documentation website in the default browser.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    // ⚠ AWAITED. `openExternal` rejects when the launch fails, and this action
    // reporting `{ opened }` over a browser that never opened was the bug.
    await sequenceHost.openExternal(sequenceHost.docsUrl);
    return { opened: sequenceHost.docsUrl };
  },
});

register({
  name: "help.report",
  title: "Report an Issue",
  summary: "Compose a bug report in the default mail client, with this build's identifier prefilled",
  description:
    "Compose a bug report in the default mail client, with this build's identifier prefilled. ⚠ The prefill is the point: Sequence is open source and issues no license key, so the identifier is the only thing that places a report against a build.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    await sequenceHost.openMail(
      SUPPORT_EMAIL,
      issueMailSubject(sequenceHost.build, "Issue"),
      issueMailBody(sequenceHost.build, "Issue", sequenceHost.eula),
    );
    return { composed: "issue", identifier: sequenceHost.build.full };
  },
});

register({
  name: "help.feature",
  title: "Request a Feature",
  summary: "Compose a feature request in the default mail client, with this build's identifier prefilled",
  description: "Compose a feature request in the default mail client, with this build's identifier prefilled.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    await sequenceHost.openMail(
      SUPPORT_EMAIL,
      issueMailSubject(sequenceHost.build, "Feature request"),
      issueMailBody(sequenceHost.build, "Feature request", sequenceHost.eula),
    );
    return { composed: "feature", identifier: sequenceHost.build.full };
  },
});

/**
 * Help ▸ Open an Issue on GitHub… — decided 2026-10-10: both routes, with email listed first. The two emails above
 * stay the private route; this opens a pre-filled NEW issue in Sequence's PUBLIC repository, through
 * the same `openExternal` that opens `mailto:` (the system browser, via `license_open_external`).
 * ⚠ The URL is the licensing module's (`githubIssueUrl`), built from the repository its product record
 * names — never spelled here.
 */
register({
  name: "help.github",
  title: "Open an Issue on GitHub",
  summary: "Open a new, PUBLIC issue on Sequence's GitHub repository, with this build's version prefilled",
  description:
    "Open a new issue on Sequence's public GitHub repository in the default browser, with this build's version and platform prefilled. ⚠ The issue is PUBLIC and needs a GitHub account — do not include project names, schedules or drawings; Report an Issue (email) is the private route.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    const url = githubIssueUrl(sequenceHost.build, sequenceHost.eula);
    if (!url) throw new Error("This build names no public repository to open an issue in.");
    // ⚠ AWAITED, like the mail actions: a browser that fails to launch must fail the action.
    await sequenceHost.openExternal(url);
    return { opened: url, public: true };
  },
});

register({
  name: "help.support",
  title: "Support Development",
  summary: "Open the Ko-fi page",
  description:
    "Open the Ko-fi page. ⚠ A contribution is a gift: it grants no license, no entitlement and no claim on any future release, and Settings ▸ License says so.",
  kind: "read",
  params: z.object({}),
  handler: async () => {
    await sequenceHost.openExternal(KOFI_URL);
    return { opened: "ko-fi", grants: "nothing — a contribution is a gift" };
  },
});

/**
 * Help ▸ Take the tour — the welcome tour again, after the first launch has shown it once.
 *
 * ⚠ It OPENS a surface rather than returning data, like `app.checkForUpdates` does when an update is
 * ready: the tour is a walk round the window, and there is nothing in it an agent could read instead.
 * Registered so the menu item has a handler at all (`MenuBar.run` drops any action the conductor
 * does not have, silently) and so an agent can show a person round — `plan.md` invariant 9.
 * ⚠ With no window to open it in (a test, an agent before the shell mounts) it says so as a value.
 */
register({
  name: "help.tour",
  title: "Take the tour",
  summary: "Show the short welcome tour of the main parts of the window",
  description:
    "Show the short welcome tour: six steps, each pointing at a part of the window — the panels rail, the grid and Gantt, recording progress, the look-ahead, reports and export, and updates. Back, Next and Skip tour move through it; Esc skips. With no schedule open it opens the example schedule when a step needs one to point at. Returns started: false with a reason when there is no window to show it in.",
  kind: "read",
  params: NO_ARGS,
  handler: () =>
    openTour() ? { started: true } : { started: false, reason: "There is no window to show the tour in." },
});

register({
  name: "help.shortcuts",
  title: "Keyboard shortcuts",
  summary: "Every key binding for this platform, plus the ones specified but not wired yet and why",
  description:
    "Every key binding, resolved for this platform, plus the ones that are planned but not wired yet, and why. An agent asking 'what can I press' gets the same answer the Help menu shows.",
  kind: "read",
  params: z.object({}),
  handler: () => ({
    // ⚠ Read from the registry, never from a hand-written list. A shortcut
    // reference that is maintained separately from the bindings is wrong within
    // one release, and being wrong about which key does what is worse than
    // having no reference at all.
    bound: keys
      .all()
      .map((b) => ({
        chord: formatChord(b.chord, keys.platformInfo),
        command: b.command,
        title: b.title ?? b.command,
        when: b.when ?? "always",
      }))
      .sort((a, b) => a.command.localeCompare(b.command)),
    // ⚠ Formatted the same way as the bound ones. Printing `Mod+G` beside `⌘Z`
    // in the same table makes the unwired rows look like a different kind of
    // thing rather than the same key, not yet listening.
    unwired: UNWIRED.map((u) => ({
      chord: formatChord(parseChord(u.key) ?? u.key, keys.platformInfo),
      title: u.title,
      why: u.why,
    })),
  }),
});

register({
  name: "schema.describe",
  title: "Describe the data model",
  summary: "The column types, constraint types, relationship types and view types this build understands",
  description:
    "The column types, constraint types, relationship types and view types this build understands. Lets a client discover the vocabulary instead of hardcoding it.",
  kind: "read",
  params: z.object({}),
  handler: () => ({
    columnTypes: COLUMN_TYPES,
    constraintTypes: CONSTRAINT_TYPES,
    relationshipTypes: RELATIONSHIP_TYPES,
    viewTypes: VIEW_TYPES,
  }),
});

// ---------------------------------------------------------------------------
// File
// ---------------------------------------------------------------------------

register({
  name: "file.new",
  title: "New schedule",
  summary: "Discard the current sheet and start an empty schedule-enabled one",
  description: "Discard the current sheet and start an empty schedule-enabled one.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    /**
     * ⚠⚠ **TEN EMPTY ROWS, NOT NONE.** Reported 2026-09-14: there was no easy way to add a cell
     * without one already on the screen — rows are inserted RELATIVE to a row, so a genuinely blank sheet
     * has no way in. ⚠ The store primitive still makes a blank one: ten test files call it and index
     * from `rows[0]`, and shifting those underneath would be a change nobody asked for. This is the
     * door a PERSON uses, and both of them — File ▸ New and the start screen — come through here.
     */
    store().newSheet(STARTER_ROWS);
    return null;
  },
});

// ---------------------------------------------------------------------------
// Templates — §18.4. The chooser (`ui/NewScheduleDialog.tsx`) and Save as template… are doors
// onto these; the list and the name resolution are `conductor/templates.ts`.
// ---------------------------------------------------------------------------

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");

register({
  name: "file.newFromTemplate",
  title: "New schedule…",
  summary: "Start a new schedule — blank, from a shipped starter, or from one of your saved templates",
  description:
    "Start a new schedule from a template, dated from a chosen start. The choices are listed by template.list: Blank, three shipped starters (a building fit-out, an earthworks and drainage package, and a skeleton programme with a 5-day and a 7-day calendar), and any templates saved with template.save. Every date in the template moves with the start date, except calendar holidays, which are real dates. The start defaults to next Monday. It replaces what is on screen, so a schedule with unsaved changes is refused unless replaceUnsaved is true.",
  kind: "mutate",
  params: z.object({
    template: z.string().describe("Blank, or a template's name or id from template.list"),
    start: ISO_DAY.optional().describe("The project start, YYYY-MM-DD. Defaults to next Monday"),
    name: z.string().optional().describe("The new schedule's name. Defaults to the template's"),
    replaceUnsaved: z.boolean().optional().describe("Discard unsaved changes on the open schedule"),
  }),
  handler: ({ template, start, name, replaceUnsaved }) => {
    const s = store();
    if (s.documentOpen && hasUnsavedWork(s) && !replaceUnsaved) {
      return { error: "The open schedule has unsaved changes. Save it first, or start the new one anyway to discard them." };
    }
    const when = start ?? nextMonday(localToday());
    if (!isDateStr(when)) return { error: `${when} is not a date. Use YYYY-MM-DD.` };
    const found = resolveTemplate(template);
    if ("error" in found) return found;
    if (found.kind === "blank") {
      store().newSheet(STARTER_ROWS, when);
      // Renamed through the new-document door, so the name is not an undo step.
      if (name?.trim()) store().newFromTemplate({ ...store().sheet, name: name.trim() });
      return { created: store().sheet.name, from: "Blank", start: when, rows: store().sheet.rows.length };
    }
    const sheet = instantiateTemplate(found, { start: when, name });
    store().newFromTemplate(sheet);
    const result = store().derived;
    return {
      created: sheet.name,
      from: found.name,
      start: when,
      finish: result?.projectFinish ?? null,
      rows: sheet.rows.length,
    };
  },
});

register({
  name: "template.list",
  title: "List schedule templates",
  summary: "The templates a new schedule can start from — blank, the shipped starters and your own",
  description:
    "Every template File > New offers, in its order: Blank, the three shipped starters, then the templates saved in this workspace. Shipped starters cannot be renamed or deleted. Saved templates are kept with the workspace (the app's settings folder on desktop, the browser's storage on the web), not in any schedule file.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({ templates: templateChoices() }),
});

register({
  name: "template.save",
  title: "Save as template…",
  summary: "Save this schedule's structure as a template a new schedule can start from",
  description:
    "Save the open schedule's STRUCTURE as a named template in this workspace. Kept: " +
    KEPT.join("; ") +
    ". Left out: " +
    LEFT_OUT.join("; ") +
    ". It is a copy taken now: later edits to the schedule do not change the template. A name already used by a saved template is refused unless replace is true; the shipped starters' names cannot be reused.",
  kind: "mutate",
  params: z.object({
    name: z.string().describe("What to call the template"),
    description: z.string().optional().describe("A line saying what it is for"),
    replace: z.boolean().optional().describe("Overwrite a saved template of the same name"),
  }),
  handler: async ({ name, description, replace }) => {
    const s = store();
    if (!s.documentOpen) return { error: "Open a schedule to save it as a template." };
    if (s.sheet.rows.length === 0) return { error: "This schedule has no rows to save as a template." };
    if (STARTER_TEMPLATES.some((t) => t.name.toLowerCase() === name.trim().toLowerCase()) || name.trim().toLowerCase() === BLANK_TEMPLATE) {
      return { error: `"${name.trim()}" is the name of a shipped template. Choose another name.` };
    }
    const saved = await useTemplatesStore.getState().save(s.sheet, name, { description, replace });
    if ("error" in saved) return saved;
    return {
      saved: saved.template.name,
      id: saved.template.id,
      replaced: saved.replaced,
      rows: saved.template.sheet.rows.length,
      kept: KEPT,
      leftOut: LEFT_OUT,
    };
  },
});

/** A saved template by id or name, or the reason it cannot be changed. */
function savedTemplateFor(ref: string): { id: string; name: string } | { error: string } {
  const found = resolveTemplate(ref);
  if ("error" in found) return found;
  if (found.kind !== "saved") return { error: `${found.kind === "blank" ? "Blank" : found.name} ships with the app and cannot be changed.` };
  return { id: found.id, name: found.name };
}

register({
  name: "template.rename",
  title: "Rename a schedule template",
  summary: "Rename one of your saved templates",
  description: "Rename a saved template, found by name or id. The shipped starters cannot be renamed. An empty name is refused.",
  kind: "mutate",
  params: z.object({ template: z.string(), name: z.string() }),
  handler: ({ template, name }) => {
    const found = savedTemplateFor(template);
    if ("error" in found) return found;
    if (!name.trim()) return { error: "A template needs a name." };
    const clash = templateChoices().find((c) => c.id !== found.id && c.name.toLowerCase() === name.trim().toLowerCase());
    if (clash) return { error: `There is already a template called "${clash.name}".` };
    useTemplatesStore.getState().rename(found.id, name);
    return { renamed: found.name, to: name.trim() };
  },
});

register({
  name: "template.delete",
  title: "Delete a schedule template",
  summary: "Delete one of your saved templates. Schedules made from it are not affected",
  description:
    "Delete a saved template, found by name or id. Schedules already made from it are separate files and are not touched. The shipped starters cannot be deleted.",
  kind: "mutate",
  params: z.object({ template: z.string() }),
  handler: ({ template }) => {
    const found = savedTemplateFor(template);
    if ("error" in found) return found;
    useTemplatesStore.getState().remove(found.id);
    return { deleted: found.name, remaining: useTemplatesStore.getState().templates.length };
  },
});

/**
 * Run a store file operation and hand back its error, if it had one — CLEARED, because the
 * command's result reports it and `FileErrorBanner` would otherwise say it a second time.
 *
 * ⛔⛔ Found 2026-09-23: these handlers read `path` after the store call and never `ioError`, and
 * nothing else in the interface showed it. A failed Save therefore answered "Saved <file>." — the
 * path a failure leaves in place — and a failed Open answered nothing at all. The stale error from
 * an earlier failure is cleared first, so a success is never reported as the last failure.
 */
async function withFileError(run: () => Promise<void>): Promise<string | null> {
  store().clearIoError();
  await run();
  const err = store().ioError;
  if (err) store().clearIoError();
  return err;
}

register({
  name: "file.open",
  title: "Open…",
  summary: "Open a schedule",
  description: "Open a schedule. Opens .amsq, and .ammg written before the 2026-08-26 rename. Prompts for a file; does nothing if cancelled.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const err = await withFileError(() => store().openFile());
    return err ? { error: err } : { path: store().path };
  },
});

register({
  name: "file.listRecent",
  title: "Open recent",
  summary: "Recently opened or saved schedules, most recent first",
  description:
    "Recently opened or saved schedules, most recent first. ⚠ In-memory only — the list does not survive a restart yet.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    recent: useRecentFilesStore.getState().recent.map((r) => ({
      path: r.path,
      name: r.name,
      openedAt: new Date(r.openedAt).toISOString(),
    })),
  }),
});

register({
  name: "file.openDemo",
  title: "Open the worked example",
  summary: "Open the demo programme — the one that used to load on every launch",
  description:
    "Open the worked example schedule. ⚠⚠ Until 2026-09-14 this WAS the startup state: every launch opened it and closing a document dropped you back into it. It is now a door you choose, reached from the start screen, so the worked example is available without being what you land on. ⚠ It replaces the current sheet like `file.new` does.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    // ⚠ Through `setSheet`, which is the door that raises `documentOpen` — never by
    // assigning the sheet directly, or the start screen would stay up over it.
    store().setSheet(demoSheet());
    return { opened: "the worked example" };
  },
});

register({
  name: "file.openRecent",
  title: "Open a recent schedule",
  summary: "Open a remembered path with no dialog, from the recent list",
  description:
    "Open a remembered path with no dialog. On the web the \"path\" is a kept File System Access handle's key (Chrome and Edge), and the browser may ask permission first; a plain path is refused there rather than quietly showing a file picker. A path that has moved is forgotten instead of failing forever.",
  kind: "mutate",
  params: z.object({ path: z.string() }),
  handler: async ({ path }) => {
    const err = await withFileError(() => store().openRecent(path));
    return err ? { error: err } : { opened: store().path };
  },
});

register({
  name: "file.forgetRecent",
  title: "Clear recent files",
  summary: "Empty the recent-files list",
  description: "Empty the recent-files list. Touches no file on disk.",
  kind: "mutate",
  params: z.object({ path: z.string().optional().describe("Omit to clear the whole list") }),
  handler: ({ path }) => {
    const store2 = useRecentFilesStore.getState();
    if (path) store2.remove(path);
    else store2.clear();
    return { remaining: useRecentFilesStore.getState().recent.length };
  },
});

register({
  name: "file.save",
  title: "Save",
  summary: "Save to the current path, or prompt for one if this has never been saved",
  description: "Save to the current path, or prompt for one if this has never been saved.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const err = await withFileError(() => store().save());
    return err ? { error: err } : { path: store().path, dirty: store().dirty };
  },
});

register({
  name: "file.saveAs",
  title: "Save as…",
  summary: "Save to a new path, which becomes the current one",
  description: "Save to a new path, which becomes the current one.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const wasDirty = store().dirty;
    const err = await withFileError(() => store().saveAs());
    // ⚠ `dirty` too, so a cancelled Save As on a changed schedule is not reported as saved.
    return err ? { error: err } : { path: store().path, dirty: wasDirty && store().dirty };
  },
});

/**
 * §17.2 — "export is not a retention hostage; a customer who wants to leave can
 * take a working schedule with them". These two are the data half of that; §17's
 * interchange formats are `sequence.scheduleInterchange`, and **the export half
 * of that is no longer deferred** — Schedule XML (`file.exportScheduleXml`) and XER
 * (`file.exportXer`) both ship. **Import is what remains.**
 *
 * ⚠⚠ **NAMING TRAP, still live in the REGISTRY though no longer in the menu.**
 * The registry key `sequence.exportSchedule` is THIS — CSV, XLSX and ICS —
 * while `sequence.scheduleInterchange` is the OTHER feature, §17's interchange.
 * Grepping `exportSchedule` for this work lands on the wrong one.
 * ⚠ There WAS a menu action `file.exportSchedule` making the collision worse;
 * **its row was removed 2026-08-31** once `file.exportXer` shipped the
 * capability it stood for. See `ui/MenuBar.tsx`, which records why the matching
 * IMPORT row stays.
 *
 * ⚠ Both return TEXT rather than writing a file, like `history.export`: an
 * action an agent dispatches must not open a file chooser. The menu path saves
 * what comes back — see `ActionResult`'s saveable renderer.
 */
register({
  name: "file.exportCsv",
  title: "Export as CSV…",
  summary: "The grid as delimited text, flat, with a WBS code column carrying the hierarchy",
  description:
    "The grid as delimited text — flat, with a WBS code column carrying the hierarchy that CSV has nowhere else to put. Derived columns export their COMPUTED value, so the file agrees with the screen. ⚠ Values that would execute in a spreadsheet are made inert. Returns the text; it is the caller's to write.",
  kind: "read",
  params: z
    .object({
      columnIds: z.array(z.string()).optional().describe("Omit for every column not hidden"),
      wbs: z.boolean().optional().describe("The WBS code column. Default true."),
    })
    .strict(),
  handler: ({ columnIds, wbs }) => {
    const { sheet, derived } = store();
    const report = new ReportBuilder("CSV", "export");
    const text = toScheduleCsv({
      sheet,
      // §5.1's on-demand comparison reaches the EXPORTS (ruled 2026-08-22), so
      // the artefact carries the baseline the reader is actually looking at —
      // and the fidelity report names it, because an export read against a
      // non-primary baseline that does not say so misrepresents itself.
      compareBaselineId: store().view.compareBaselineId,
      result: derived ?? null,
      columnIds,
      wbs,
      costOf: (rowId) => costOfFor(sheet, derived, useResourcePoolStore.getState().pool)(rowId),
      // §7.3's Resources column reads through the pool — `plan.md` D21.
      pool: useResourcePoolStore.getState().pool,
      report,
    });
    const fidelity = report.build(sheet.rows.length);
    return {
      filename: `${sheet.name || "schedule"}.csv`,
      mime: "text/csv;charset=utf-8",
      artifact: "csv" as const,
      rows: sheet.rows.length,
      summary: summarize(fidelity),
      fidelity,
      text,
    };
  },
});

register({
  name: "file.exportXlsx",
  title: "Export as a spreadsheet…",
  summary: "The grid as a spreadsheet, with the hierarchy as real outline levels that group and collapse",
  description:
    "The grid as an .xlsx workbook — hierarchy as real OUTLINE LEVELS so the rows group and collapse as they do on screen, plus a WBS column for wherever grouping is lost. The header row is frozen and bold. ⚠ NO FORMULAS: durations, dates and rollups are computed by the scheduling engine from logic and calendars, and there is no spreadsheet expression for them — a formula here would recalculate into disagreeing with the schedule. Values only. Returns the workbook base64-encoded, because it is bytes and JSON is not.",
  kind: "read",
  params: z
    .object({ columnIds: z.array(z.string()).optional().describe("Omit for every column not hidden") })
    .strict(),
  handler: ({ columnIds }) => {
    const { sheet, derived } = store();
    const report = new ReportBuilder("XLSX", "export");
    const bytes = toScheduleXlsx({
      sheet,
      // §5.1's on-demand comparison reaches the EXPORTS (ruled 2026-08-22), so
      // the artefact carries the baseline the reader is actually looking at —
      // and the fidelity report names it, because an export read against a
      // non-primary baseline that does not say so misrepresents itself.
      compareBaselineId: store().view.compareBaselineId,
      result: derived ?? null,
      columnIds,
      costOf: (rowId) => costOfFor(sheet, derived, useResourcePoolStore.getState().pool)(rowId),
      now: Date.now(),
      pool: useResourcePoolStore.getState().pool,
      report,
    });
    const fidelity = report.build(sheet.rows.length);
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return {
      filename: `${sheet.name || "schedule"}.xlsx`,
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      artifact: "xlsx" as const,
      rows: sheet.rows.length,
      bytes: bytes.length,
      summary: summarize(fidelity),
      fidelity,
      // ⚠ Named so nobody mistakes it for text, as `output.exportPdf` does.
      base64: btoa(binary),
    };
  },
});

register({
  name: "file.exportScheduleXml",
  title: "Export schedule XML…",
  summary: "The programme as schedule-interchange XML: hierarchy, logic with lag, constraints and progress",
  description:
    "The programme as a schedule-interchange XML export \u2014 hierarchy as OutlineLevel, logic with lag, constraints, actuals and percent complete. \u26a0 This is the first export that carries LOGIC rather than a table, so a competitor reads it as a schedule. Durations are written in HOURS and lag in TENTHS OF A MINUTE, which is what the format means regardless of how it is displayed. Calendars are not written, so every task carries the stated hours-per-day. Returns the text; it is the caller's to write. Returns the fidelity report.",
  kind: "read",
  params: z
    .object({
      hoursPerDay: z
        .number()
        .positive()
        .optional()
        .describe("Working hours in a day. Default 8. Written into the file and used for durations and lag."),
    })
    .strict(),
  handler: ({ hoursPerDay }) => {
    const { sheet, derived } = store();
    const report = new ReportBuilder("Schedule XML", "export");
    const text = toScheduleXml({
      sheet,
      result: derived ?? null,
      hoursPerDay,
      now: Date.now(),
      // \u00a75.1's comparison reaches the exports, as it does for CSV and XLSX \u2014
      // the report names the baseline the reader is actually looking at.
      compareBaselineId: store().view.compareBaselineId,
      report,
    });
    const fidelity = report.build(sheet.rows.length);
    return {
      filename: `${sheet.name || "schedule"}.xml`,
      mime: "application/xml;charset=utf-8",
      artifact: "schedulexml" as const,
      rows: sheet.rows.length,
      summary: summarize(fidelity),
      fidelity,
      text,
    };
  },
});

register({
  name: "file.exportXer",
  title: "Export XER…",
  summary: "The programme as an XER file: WBS, activities, logic with lag and progress",
  description:
    "The programme as an XER export, the last unbuilt direction of the interchange promise. WBS from the row hierarchy, leaf rows as activities, all four relationship types with lag, and progress. \u26a0\u26a0 Durations and lag are written in HOURS, which is what the format means. \u26a0 A summary row becomes a WBS NODE, not an activity, because that is how the format models containment. \u26a0\u26a0 NOT YET OPENED IN A SCHEDULER THAT READS XER: this is written from the format's published description and validated against no real file, and the report says so. No calendar working-time, no constraints, no resources \u2014 each is named in the report. Returns the text; it is the caller's to write.",
  kind: "read",
  params: z
    .object({
      hoursPerDay: z
        .number()
        .positive()
        .optional()
        .describe("Working hours in a day. Default 8. Every duration and lag in the file divides by it."),
    })
    .strict(),
  handler: ({ hoursPerDay }) => {
    const { sheet, derived } = store();
    const report = new ReportBuilder("XER", "export");
    const text = toScheduleXer({
      sheet,
      result: derived ?? null,
      hoursPerDay,
      now: Date.now(),
      compareBaselineId: store().view.compareBaselineId,
      report,
    });
    const fidelity = report.build(sheet.rows.length);
    return {
      filename: `${sheet.name || "schedule"}.xer`,
      mime: "text/plain;charset=utf-8",
      artifact: "xer" as const,
      rows: sheet.rows.length,
      summary: summarize(fidelity),
      fidelity,
      text,
    };
  },
});

register({
  name: "file.exportIcs",
  title: "Export a calendar file (ICS)…",
  summary: "Milestones and dated rows as a calendar file. It is a file, not a feed, so re-export after changes",
  description:
    "Milestones and dated rows as an iCalendar FILE. ⚠ A file, not a subscribable FEED — a feed is a URL the calendar re-fetches, and it needs published links. This is saved once and never updates itself, and saying so is the difference between a stale calendar and a lie. Milestones only by default; summaries are never exported, since they would duplicate their children's dates.",
  kind: "read",
  params: z
    .object({
      scope: z.enum(["milestones", "all"]).optional().describe("Default `milestones`"),
    })
    .strict(),
  handler: ({ scope }) => {
    const { sheet, derived } = store();
    const report = new ReportBuilder("iCalendar", "export", "events");
    const text = toIcs({ sheet, result: derived ?? null, now: Date.now(), scope, report });
    const events = (text.match(/BEGIN:VEVENT/g) ?? []).length;
    // ⚠ EVENTS, not `sheet.rows.length`. An ICS export is the one place where
    // "how many rows are in the sheet" is the wrong number: most rows are not
    // events, and reporting 400 for a file holding 9 milestones would misdescribe
    // the artifact in the line meant to describe it honestly.
    const fidelity = report.build(events);
    return {
      filename: `${sheet.name || "schedule"}.ics`,
      mime: "text/calendar;charset=utf-8",
      artifact: "ics" as const,
      events,
      summary: summarize(fidelity),
      fidelity,
      text,
    };
  },
});

register({
  name: "file.importDelimited",
  title: "Import CSV or TSV…",
  summary: "Import delimited text as a new schedule",
  description:
    "Import delimited text as a new schedule. Returns the fidelity report — what came across, what was approximated and what was dropped — which the caller should show before trusting the result.",
  kind: "mutate",
  params: z.object({
    text: z.string().min(1).describe("The file contents"),
    sheetName: z.string().optional(),
  }),
  handler: ({ text, sheetName }) => {
    const { sheet, report } = importDelimited(text, { sheetName });
    // ⚠ `replaceSheet`, not `setSheet`: an import is a new DOCUMENT, and
    // `setSheet` would carry the outgoing project's dates into it.
    store().replaceSheet(sheet);
    return { summary: summarize(report), report };
  },
});

register({
  name: "file.importXer",
  title: "Import an XER schedule…",
  summary: "Import an .xer file — WBS, activities, logic with lag, and progress",
  description:
    "Import an XER file, the last direction of the interchange promise. The WBS becomes the row hierarchy and activities hang off it; relationships carry all four types and their lag. \u26a0\u26a0 DURATIONS AND LAGS ARE HOURS IN THE FORMAT and are converted against the calendar each activity names through `clndr_id` \u2014 not against one number for the file. A calendar whose stated day length disagrees with its own shift pattern is REPORTED rather than resolved. \u26a0 The file's computed dates are NOT imported as authored values: the engine recalculates, and freezing them would hide the consequence of every later change. Actual dates and progress are carried. \u26a0\u26a0 Read the fidelity report before trusting the result \u2014 it names what was dropped, and it says which paths have never been read from a real export. Arrives BASE64-ENCODED because the format is commonly windows-1252, not UTF-8.",
  kind: "mutate",
  /**
   * ⚠⚠ **BASE64, not text — and that is about ENCODING, not size.** Real XER
   * exports are commonly **windows-1252**; every other importer here assumes
   * UTF-8. Measured: the bytes of `Béton "A"` decode correctly as windows-1252
   * and arrive as `B?ton ?A?` through UTF-8. Taking text would mean the shell had
   * already decoded it wrongly before this action ever saw it.
   */
  params: z.object({ base64: z.string().min(1).describe("The .xer file, base64-encoded") }),
  handler: ({ base64 }) => {
    // ⚠ `atob` gives one character per byte — anything treating that as text
    // corrupts the file before it is parsed. Same shape as `file.importXlsx`.
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const text = new TextDecoder("windows-1252").decode(bytes);

    const { sheet, report } = importXer(text);
    // ⚠ An import is a new DOCUMENT — `setSheet` would carry the outgoing
    // project's dates into it. See `file.importDelimited`.
    store().replaceSheet(sheet);
    return { summary: summarize(report), report };
  },
});

register({
  name: "file.importXlsx",
  title: "Import a spreadsheet…",
  summary: "Import an .xlsx workbook as a new schedule, hierarchy included",
  description:
    "Import an .xlsx workbook as a new schedule. The first sheet is read; its outline levels become the row hierarchy, and column mapping and type inference are the same ones the delimited importer uses. \u26a0 The workbook arrives BASE64-ENCODED because it is bytes and JSON is not \u2014 the mirror of what `file.exportXlsx` returns. Formulas arrive as the value they last produced. Returns the fidelity report, which the caller should show before trusting the result.",
  kind: "mutate",
  params: z.object({
    base64: z.string().min(1).describe("The .xlsx file, base64-encoded"),
    sheetName: z.string().optional(),
  }),
  handler: async ({ base64, sheetName }) => {
    // \u26a0 `atob` gives one character per byte; anything that treats the result
    // as text corrupts the archive before it is ever parsed.
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    const { sheet, report } = await importXlsx(bytes, { sheetName });
    // \u26a0 See `file.importDelimited` \u2014 an import is a new DOCUMENT, and
    // `setSheet` would carry the outgoing project's dates into it.
    store().replaceSheet(sheet);
    return { summary: summarize(report), report };
  },
});

register({
  name: "file.importScheduleXml",
  title: "Import schedule XML…",
  summary: "Import a schedule-interchange XML export: hierarchy, logic with lag, constraints and progress",
  description:
    "Import a schedule-interchange XML export: hierarchy, logic with lag, constraints and progress. Returns the fidelity report; resources, assignments and calendars are reported as not carried.",
  kind: "mutate",
  params: z.object({ xml: z.string().min(1) }),
  handler: ({ xml }) => {
    const { sheet, report } = importScheduleXml(xml);
    // ⚠ See `file.importDelimited` — a new document inherits no dates.
    store().replaceSheet(sheet);
    return { summary: summarize(report), report };
  },
});

/**
 * ⚠ OLD NAMES, still working (decided 2026-10-10: renamed, with the old names kept as aliases). The Schedule XML pair were
 * named after the application that defined the format until 0.6.4; an action name is an API, so a
 * saved shortcut, a script or an agent's instructions using the old name still runs the action.
 * Neither appears in a menu, the palette or the MCP manifest — `conductor.alias`.
 */
alias("file.importMsProject", "file.importScheduleXml");
alias("file.exportMsProject", "file.exportScheduleXml");

// ---------------------------------------------------------------------------
// Edit and Insert
// ---------------------------------------------------------------------------

register({
  name: "edit.undo",
  title: "Undo",
  summary: "Step back one change",
  description: "Step back one change.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    store().undo();
    return null;
  },
});

register({
  name: "edit.redo",
  title: "Redo",
  summary: "Step forward one change",
  description: "Step forward one change.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    store().redo();
    return null;
  },
});

register({
  name: "row.insert",
  title: "Row",
  summary: "Add a row beside the selection, as a sibling of it",
  description:
    "Add a row beside the selection, as a sibling of it. ⚠ `position` is 'below' by default, which is what Ctrl/Cmd+Enter does. 'above' inserts before the row AND before its children — the sibling position a person means when they point at a summary row and say 'above this'.",
  kind: "mutate",
  params: z.object({
    afterRowId: z.string().optional(),
    position: z.enum(["above", "below"]).optional(),
  }),
  handler: ({ afterRowId, position }) => ({
    rowId: store().addRow((afterRowId ?? store().selection.rowId ?? undefined) as never, position),
  }),
});

register({
  name: "row.delete",
  title: "Delete row",
  summary: "Delete rows and their whole subtrees",
  description: "Delete rows and their whole subtrees. A child never survives its parent.",
  kind: "mutate",
  params: z.object({ rowIds: z.array(z.string()).optional() }),
  handler: ({ rowIds }) => {
    const ids = rowIds ?? (store().selection.rowId ? [store().selection.rowId as string] : []);
    if (ids.length) store().deleteRows(ids as never);
    return { deleted: ids.length };
  },
});

register({
  name: "row.indent",
  title: "Indent",
  summary: "Make the row a child of the one above it",
  description: "Make the row a child of the one above it. Its parent becomes a summary.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().indent(id as never);
    return null;
  },
});

register({
  name: "row.outdent",
  title: "Outdent",
  summary: "Move the row up one level in the hierarchy",
  description: "Move the row up one level in the hierarchy.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().outdent(id as never);
    return null;
  },
});

/**
 * §3.3's "drag to reorder", as an ACTION rather than a gesture.
 *
 * ⚠ **Moving a row used to be reachable by keyboard and by nothing else.**
 * `row.moveUp` / `row.moveDown` lived in `Grid.tsx`'s local command table, bound to
 * `Alt+Shift+↑/↓` — so the command palette, the agent surface, the MCP bridge and
 * automation all silently lacked a capability the product has had since Phase 1.
 * Invariant 9 exists for exactly that shape of gap, and the row grip is what made it
 * worth closing: a gesture and a chord that both mean "move this row" should dispatch
 * one action, not two implementations.
 */
register({
  name: "row.move",
  title: "Move row",
  summary: "Move a row — and its whole subtree — to a named destination, in ONE edit",
  description:
    "Move a row — and its whole subtree — to a named destination, in ONE edit. Exactly one of `beforeRowId`, `afterRowId` or `endOfRowId` says where: `beforeRowId` lands immediately above that row as a sibling of it; `afterRowId` lands after that row AND everything beneath it; `endOfRowId` appends as its last child, or as the last top-level row when it is null. ⚠ Prefer this over repeating `row.moveUp` — each one-step move is its own commit, undo step, history entry and wire diff, through intermediate orders nobody chose. ⚠ A row cannot be moved inside its own subtree; that is declined, not clamped.",
  kind: "mutate",
  params: z
    .object({
      rowId: z.string().optional(),
      beforeRowId: z.string().optional(),
      afterRowId: z.string().optional(),
      /** ⚠ Nullable AND optional, and the two differ: `null` is the end of the sheet. */
      endOfRowId: z.string().nullable().optional(),
    })
    .refine(
      (p) =>
        [p.beforeRowId !== undefined, p.afterRowId !== undefined, p.endOfRowId !== undefined].filter(
          Boolean,
        ).length === 1,
      { message: "Give exactly one of beforeRowId, afterRowId or endOfRowId." },
    ),
  handler: ({ rowId, beforeRowId, afterRowId, endOfRowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return null;
    const target =
      beforeRowId !== undefined
        ? { before: beforeRowId }
        : afterRowId !== undefined
          ? { after: afterRowId }
          : { endOf: endOfRowId ?? null };
    store().moveRowTo(id as never, target as never);
    return null;
  },
});

register({
  name: "row.moveUp",
  title: "Move row up",
  summary: "Move the row one position up, taking everything under it",
  description:
    "Move the row one position up, taking its subtree with it. ⚠ One STEP, expressed against the flat array — for a move to a known destination use `row.move`, which is one edit rather than a run of them.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().moveRow(id as never, -1);
    return null;
  },
});

register({
  name: "row.moveDown",
  title: "Move row down",
  summary: "Move the row one position down, taking everything under it",
  description:
    "Move the row one position down, taking its subtree with it. ⚠ One STEP — see `row.move` for a destination.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const id = rowId ?? store().selection.rowId;
    if (id) store().moveRow(id as never, 1);
    return null;
  },
});

/**
 * Duplicate (2026-10-07) — Edit ▸ Duplicate, the grid's row menu and the bar menu all
 * dispatch this. The rules are `model/duplicateRows.ts`'s; the store commits them as one step.
 * ⚠ The notice is shown HERE, with Undo, so every door says the same sentence — the menu's
 * result sentence for this action is quiet for that reason.
 */
register({
  name: "rows.duplicate",
  title: "Duplicate",
  summary: "Copy the selected rows, and everything under a selected summary, directly below them",
  description:
    "Copy rows as one block placed directly below the last of them, at its level; a summary brings every row beneath it. The copies keep their names, values, formatting, resources and cost codes, and are selected afterwards. Links between copied rows are recreated between the copies; links to rows that were not copied are left off, so nothing outside is driven twice, and the notice says how many. Progress starts again on the copies: actual dates, remaining duration, percent complete and actual cost are cleared. Baselines, comments, attachments and Build quantity links stay with the originals. A locked row can be duplicated, and its copy is not locked. Give rows, or the selected rows are copied. One undo step.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids to copy; defaults to the selected rows"),
  }),
  handler: ({ rows }) => {
    const ids = rows ?? selectedRowRange();
    const unknown = ids.find((id: string) => !store().sheet.rows.some((r) => r.id === id));
    if (unknown) return { error: `No row ${unknown} on this sheet.` };
    const plan = store().duplicateRows(ids as RowId[]);
    if (!plan) return { error: "Select the rows to duplicate first." };
    const said = duplicateSentence(plan);
    useNoticeStore.getState().show(said, { undoAfter: store().sheet });
    return {
      duplicated: plan.rows.length,
      rows: plan.rows.map((r) => r.id as string),
      linksCopied: plan.linksKept,
      linksLeftOff: plan.linksDropped,
      said,
    };
  },
});

// ---------------------------------------------------------------------------
// Schedule — the menu no sibling product has (plan.md §7, Phase 3.5)
// ---------------------------------------------------------------------------

register({
  name: "schedule.read",
  title: "Read the schedule",
  summary: "Every row with its computed start, finish, float, criticality and status",
  description:
    "Every row with its computed start, finish, float, criticality and status — the whole schedule as the engine sees it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, derived } = store();
    if (!derived) return { rows: [], warnings: ["This sheet has no schedule enabled."] };
    const nameCol = sheet.columns[0].id;
    return {
      projectStart: derived.projectStart,
      projectFinish: derived.projectFinish,
      warnings: derived.warnings,
      rows: sheet.rows.map((r, i) => {
        const d = derived.tasks.get(r.id);
        return {
          number: i + 1,
          name: String(r.cells[nameCol] ?? ""),
          start: d?.start,
          finish: d?.finish,
          totalFloat: d?.totalFloat,
          critical: d?.critical,
          status: d?.status,
        };
      }),
    };
  },
});

register({
  name: "schedule.explain",
  title: "Why is this date?",
  summary: "For one row, what is driving its dates: the predecessor, the constraint, the calendar and its float",
  description:
    "For one row: the driving predecessor, the binding constraint, the calendar in force, float, and the non-working days inside its span. It is the answer to 'why did this move?', which is what a schedule review consists of.",
  kind: "read",
  params: z.object({ rowId: z.string().optional().describe("Defaults to the selected row") }),
  handler: ({ rowId }) => {
    const { sheet, derived, selection } = store();
    const id = rowId ?? selection.rowId;
    const r = id ? derived?.tasks.get(id) : undefined;
    if (!r) return { error: "No such row, or it has no computed dates." };
    const nameCol = sheet.columns[0].id;
    const label = (rid: string) => {
      const n = sheet.rows.findIndex((x) => x.id === rid) + 1;
      return `${n}. ${String(sheet.rows[n - 1]?.cells[nameCol] ?? "")}`;
    };
    const e = r.explanation;
    return {
      start: r.start,
      finish: r.finish,
      totalFloat: r.totalFloat,
      freeFloat: r.freeFloat,
      critical: r.critical,
      drivenBy: e.drivingPredecessor
        ? `${label(e.drivingPredecessor.id)} (${e.drivingPredecessor.type})`
        : "Nothing — it starts as early as the project allows.",
      otherPredecessors: e.otherPredecessors.map((x) => `${label(x.id)} — ${x.slackDays}d slack`),
      constraint: e.bindingConstraint ?? null,
      calendar: e.calendar,
      nonWorkingDaysInSpan: e.nonWorkingDaysInSpan.length,
      manualConflict: e.manualConflict ?? null,
      progress: e.progress ?? null,
    };
  },
});

register({
  name: "schedule.checkQuality",
  title: "Run the quality check",
  // ⚠ One palette line, 130 characters — `productCopy.test.ts` measures it.
  summary: "The DCMA 14-point assessment plus Sequence's own checks — pass, fail, why a check could not run, or that you switched it off",
  description:
    "The DCMA 14-point assessment plus Sequence's own additions. Each check reports pass, fail, or notApplicable WITH the reason it could not run — a 14-point report where four points quietly scored themselves is worse than one that admits to ten. A check the person has switched off in Scheduling ▸ Quality is still returned, with the status `deselected`: that is a DIFFERENT finding from notApplicable, which means the check asked for data nobody has.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    // ⚠ The ONE call — the Quality panel and §12.2's quality widget make the same one.
    const checks = qualityChecksFor(sheet, derived, useSettingsStore.getState().settings.quality)!;
    // §11.2 — "a schedule quality check completes" is a trigger. ⚠ Queued, not awaited: the check's
    // answer is the check's, and a rule it sets off lands in that rule's history.
    void qualityCompleted(checks);
    return { score: qualityScore(checks), checks };
  },
});

register({
  name: "schedule.takeBaseline",
  title: "Take a baseline…",
  summary: "Freeze today's computed dates under a name",
  description:
    "Freeze today's computed dates under a name. Append-only: an existing baseline is never overwritten, because a baseline is what a delay claim is argued against.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe('Something that means something in six months, e.g. "Rev C — approved 2026-03-14"'),
    takenBy: z.string().optional(),
    takenAt: z.string().optional().describe("ISO instant; defaults to now"),
  }),
  handler: ({ name, takenBy, takenAt }) => {
    store().takeBaseline(name, takenAt ?? new Date().toISOString(), takenBy);
    const list = store().sheet.baselines;
    const b = list[list.length - 1];
    return { id: b?.id, name: b?.name, rows: Object.keys(b?.rows ?? {}).length };
  },
});

register({
  name: "schedule.listBaselines",
  title: "Baselines…",
  summary: "Every baseline on this sheet, and which one variance compares against",
  description: "Every baseline on this sheet, and which one variance compares against.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet } = store();
    return {
      primaryId: sheet.schedule.primaryBaselineId,
      baselines: sheet.baselines.map((b) => ({
        id: b.id,
        name: b.name,
        takenAt: b.takenAt,
        rows: Object.keys(b.rows).length,
        partial: b.partial,
      })),
    };
  },
});

register({
  name: "schedule.setDataDate",
  title: "Set the data date…",
  summary: "The date all progress and variance is stated as of. Moving it re-forecasts every row still in progress",
  description:
    "The date all progress and variance is stated as of. Moving it re-forecasts every in-progress row's remainder — so it is BULK DATE MOVEMENT, which is always proposed as a diff rather than applied silently. Called normally it applies NOTHING and returns the rows that would move, largest movement first, with the project finish before and after. Pass `apply: true` to accept that diff and carry it out.",
  kind: "mutate",
  /**
   * ⚠ **The first guarded action in the product.** §3.1's `proposal` guard has
   * been implemented and tested since Phase 0 and was used by NOTHING — 71
   * actions, no guards — because levelling and scenario merge are Phase 6+.
   * This one moves dates in bulk today, and shipped as a plain mutate: an agent
   * could re-forecast an entire programme in one call with nothing shown to
   * anyone. `docs/hosting.md` §2.11 requires the server to enforce the same
   * refusal rather than trust a client that ignores it.
   */
  guard: "proposal",
  params: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    apply: z
      .boolean()
      .optional()
      .describe("Accept the proposed diff and move the dates. Omit to receive the diff only."),
  }),
  handler: ({ date, apply }) => {
    const s = store();
    const proposal = proposeDataDate(s.sheet, date);
    // ⚠ A blocked proposal is never applied, even with `apply: true`. Accepting
    // a diff that could not be computed would move dates nobody was shown.
    if (proposal.blocked) return { applied: false, ...proposal };
    if (!apply) return { applied: false, ...proposal };

    s.setSheet({ ...s.sheet, schedule: { ...s.sheet.schedule, dataDate: date } });
    return { applied: true, ...proposal };
  },
});

/**
 * §4.5's eight constraints — `Schedule ▸ Constraints ▸ …`, greyed since the menu
 * was written because no `schedule.constraint.*` action ever existed.
 *
 * ⚠⚠ **"Authorable through the constraint column" is true and badly overstates
 * it.** The column is a `dropdown` whose `options.values` is EMPTY — no system
 * dropdown in this product carries values — and the grid has **no dropdown cell
 * picker at all**, so a `dropdown` cell is a text box that accepts anything. The
 * only way to set a constraint before this action was to type the internal
 * identifier `startNoEarlierThan` into a hidden column, with the vocabulary
 * written down nowhere a user can reach. That is reachable in the sense that a
 * keyboard reaches it, and it is not a surface.
 *
 * ⚠ So this is an invariant 9 fix that also happens to be the first DISCOVERABLE
 * route: the menu spells the eight in English, which is what §4.5's own table
 * does.
 *
 * ⚠ **One commit, two cells** (§2.2's one-undo-step rule): the type and its date
 * land together, because a constraint whose date arrives in a second commit is a
 * row pinned to nothing for one press of undo.
 */
register({
  name: "schedule.constraint",
  title: "Set a constraint…",
  summary: "Put a constraint on the selected row, such as start no earlier than a given date",
  description:
    "The eight constraints on the selected row. ⚠ `asap` and `alap` take no date and CLEAR any existing one — a constraint date with no constraint to use it is a value nothing reads. The other six require a date. ⚠ Hard constraints (start-no-later-than, finish-no-later-than, must-start-on, must-finish-on) can drive float negative, which is intended and which the quality check counts — the engine preserves it rather than clamping.",
  kind: "mutate",
  params: z.object({
    type: z.enum(CONSTRAINT_TYPES),
    date: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Give a YYYY-MM-DD date, or omit it for asap/alap.")
      .optional()
      .describe("Required for the six dated constraints; ignored by asap and alap"),
  }),
  handler: ({ type, date }) => {
    const s = store();
    if (!s.selection.rowId) return { error: "Select a row first." };
    const typeCol = findSystemColumn(s.sheet.columns, "constraint");
    const dateCol = findSystemColumn(s.sheet.columns, "constraintDate");
    if (!typeCol || !dateCol) {
      return { error: "This sheet has no schedule, so a constraint would mean nothing." };
    }
    const dateless = type === "asap" || type === "alap";
    // ⚠ Refused rather than defaulted to today. A constraint is a commitment to a
    // DATE somebody chose; inventing one would pin a row to an arbitrary day and
    // look like it worked.
    // ⚠ In words: this reaches a person through the menu, and it said "startNoEarlierThan needs a date".
    if (!dateless && !date) return { error: `${(CONSTRAINT_LABELS as Record<string, string>)[type] ?? type} needs a date (YYYY-MM-DD).` };
    s.setCells([
      { rowId: s.selection.rowId, columnId: typeCol.id, value: type },
      { rowId: s.selection.rowId, columnId: dateCol.id, value: dateless ? null : date },
    ] as never);
    return { row: s.selection.rowId, constraint: type, date: dateless ? null : date };
  },
});

/**
 * §4.5's deadline — the writer the engine has been waiting for since Phase 1.
 *
 * ⚠⚠ **`Schedule ▸ Constraints ▸ Set a deadline…` named this action and it had
 * never existed**, which is how `TaskInput.deadline` stayed unreachable while
 * `schedule.ts` honoured it, `deadlineMissed` was produced and `App.tsx` drew
 * the badge. ROADMAP 1.6 said "✅ incl. deadlines" throughout.
 *
 * ⚠ **A plain `mutate`, unlike `schedule.setDataDate` above.** That one is
 * guarded because it moves dates in BULK; a deadline moves nothing at all —
 * §4.5's whole point is that it "never moves the schedule but raises a variance
 * flag". Guarding it would ask for consent to change no date.
 *
 * ⚠ Acts on the SELECTED row, the convention `schedule.rowDetail` uses, and an
 * empty date CLEARS rather than erroring: taking a promise back off a row is as
 * ordinary as making it, and there is no other way to do it once set.
 */
register({
  name: "schedule.deadline",
  title: "Set a deadline…",
  summary: "A date the selected row's finish must not pass. It warns rather than moving anything",
  description:
    "The deadline on the selected row — a date the finish must not pass. ⚠ It NEVER moves the schedule: unlike the eight constraints it sits beside in the menu, a deadline only raises a flag when the row finishes after it, which is why it is kept separate from constraints. Pass an empty date to clear it.",
  kind: "mutate",
  params: z.object({
    date: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Give a YYYY-MM-DD date, or an empty string to clear it.")
      .describe("YYYY-MM-DD, or empty to clear the deadline"),
  }),
  handler: ({ date }) => {
    const s = store();
    if (!s.selection.rowId) return { error: "Select a row first." };
    const col = findSystemColumn(s.sheet.columns, "deadline");
    // ⚠ Not an assertion — a sheet with the schedule off has no engine columns
    // at all (§1.2), and `reconcileSystemColumns` only repairs one that does.
    if (!col) return { error: "This sheet has no schedule, so a deadline would mean nothing." };
    s.setCell(s.selection.rowId, col.id, date === "" ? null : date);
    return { row: s.selection.rowId, deadline: date === "" ? null : date };
  },
});

register({
  name: "schedule.level",
  title: "Level resources…",
  summary: "Resolve resource over-allocation by delaying rows. It proposes the moves rather than making them",
  description:
    "Resolve resource over-allocation by delaying rows. Called normally it applies NOTHING and returns the suggested moves — each with the row, its current and proposed dates, the over-allocation being resolved, and whether the move fits inside the row's float — plus the knock-on to the project finish and any conflict it could NOT fix. Pass `accept` with the row ids you want to carry out. Levelling only ever delays; it never splits, stretches or re-rates anything.",
  kind: "mutate",
  /**
   * ⚠⚠ **The action `engine/proposal.ts` was written for.** Its header has said
   * since 2026-07-29 that "levelling and scenario merge are meant to reuse it
   * rather than grow their own"; `schedule.setDataDate` became the first guarded
   * action only because it moved dates before levelling existed. This is the
   * second, and the one `plan.md` invariant 4 names first.
   */
  guard: "proposal",
  params: z.object({
    withinFloatOnly: z
      .boolean()
      .optional()
      .describe(
        "The default (true). When false the project finish may move — a choice, never an assumption.",
      ),
    resourceIds: z.array(z.string()).optional().describe("Which resources to consider."),
    priorityColumnId: z
      .string()
      .optional()
      .describe("The priority column. Lower sorts first and is protected; blank moves first."),
    windowFrom: z.string().optional(),
    windowTo: z.string().optional(),
    accept: z
      .array(z.string())
      .optional()
      .describe(
        "Row ids from a previous call's moves. The whole accepted set lands as ONE undo step.",
      ),
  }),
  handler: ({ withinFloatOnly, resourceIds, priorityColumnId, windowFrom, windowTo, accept }) => {
    /**
     * ⚠⚠ **§15.2 keeps APPLYING a levelling proposal off the web surface — not
     * computing one.** Amended 2026-08-12 with the owner's decision; the spec
     * clause moved with it, because what a surface may do is behaviour.
     *
     * ⚠ The test is `accept`, not `hasTauri()` alone. Without `accept` this
     * action writes nothing — it returns a proposal — and `plan.md` §7's rule
     * that such operations are "refused by capability, not hidden" is about
     * consequence, which a read has none of.
     *
     * ⚠⚠ **The refusal stays on the APPLY path rather than moving to the panel.**
     * Guarding it in the UI would leave the action itself appliable on web by any
     * agent calling it directly — the capability rule enforced by whoever
     * happened to render a button. One chokepoint, as before.
     */
    /*
     * ⛔ **THE WEB REFUSAL THAT STOOD HERE WAS LIFTED BY THE OWNER, 2026-09-23** (WEB_PARITY.md #29):
     * applying is allowed on the web BEHIND CONFIRMATION. For an agent the confirmation is the
     * `proposal` guard, the same on both surfaces; for a person the panel asks before it dispatches
     * (`ui/webApply.ts`). The comment above records why it was refused — kept, because the reason
     * (high consequence) is what the confirmation now answers.
     */
    const s = store();
    const pool = useResourcePoolStore.getState().pool;
    const proposal = proposeLevelling(s.sheet, s.sheet.assignments, pool, {
      withinFloatOnly,
      resourceIds,
      priorityColumnId,
      window: windowFrom && windowTo ? { from: windowFrom, to: windowTo } : undefined,
    });

    // ⚠ A blocked proposal is never applied, even with `accept`. Accepting a diff
    // that could not be computed would move dates nobody was shown — the rule
    // `schedule.setDataDate` records.
    if (proposal.blocked) return { applied: false, ...proposal };
    if (!accept?.length) return { applied: false, ...proposal };

    /**
     * ⚠⚠ **ONE `setSheet`, so the whole accepted set is ONE undo step**, which
     * §7.6 requires outright. `setSheet` routes through the store's `commit`, so
     * applying move by move would put N entries on the undo stack and N diffs on
     * the wire for a single decision.
     */
    s.setSheet(applyLevelling(s.sheet, proposal.moves, accept));
    // ⚠ Reports what was ACCEPTED, not what was proposed: a caller that accepted
    // two of five moves should not read back a result claiming five.
    const applied = proposal.moves.filter((m) => accept.includes(m.rowId));
    return { applied: true, ...proposal, moves: applied };
  },
});

register({
  name: "cost.earnedValue",
  title: "Earned value",
  summary: "The eleven earned-value metrics at the data date, per row and rolled up for the project",
  description:
    "The eleven metrics at the data date — PV, EV, AC, CV, SV, CPI, SPI, EAC, ETC, VAC and TCPI — per row and rolled up for the project. EV is measured on % Complete (PHYSICAL), never the duration percentage: they are separate columns, and a CPI computed from duration progress looks exactly like a CPI and is not one. Every EAC names the formula that produced it, and anything that could not be computed says why.",
  kind: "read",
  params: z.object({
    formula: z
      .enum(EAC_FORMULAS)
      .optional()
      .describe("The selectable EAC formula. Defaults to the one chosen for this schedule (CPI-based if none was chosen)."),
  }),
  handler: ({ formula }) => {
    const { sheet } = store();
    // ⚠ The schedule's OWN formula when none is passed (2026-10-02), as the row panel and the
    // dashboard widgets use — so every surface quotes the same forecast. It was a bare "cpi".
    const chosen: EacFormula = formula ?? sheet.cost?.eacFormula ?? "cpi";
    /**
     * ⚠ Summaries are excluded, as they are from `rowCosts` and from the CPM
     * passes: a parent's budget is its children's, and rolling both up counts
     * every pound twice.
     * ⛔ Through `projectEarnedValue` — the ONE reader the S-curve and the
     * dashboard's cost widgets call too, so the three cannot disagree.
     */
    const { formulaLabel, project, rows } = projectEarnedValue(sheet, chosen);

    return {
      formula: chosen,
      // ⚠⚠ §8.5's requirement, carried in the payload rather than left to the
      // caller: "the formula in use is named on every report that carries an EAC".
      formulaLabel,
      project,
      rows,
    };
  },
});

register({
  name: "cost.byCode",
  title: "Cost by code",
  summary: "The same money as the WBS rollup, read up the cost-code tree instead",
  description:
    "The cost breakdown structure — the same money as the WBS rollup, read up the cost-code tree instead. Returns each code's own and rolled-up total, plus the cost that is UNCODED and the cost coded to a code this workspace does not hold. Neither is folded into a code: inventing a home for unclassified money is how a cost report comes to balance while being wrong.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    if (!sheet.costingEnabled) {
      return { error: "Costing is not enabled on this project." };
    }
    const costs = rowCosts(
      derived,
      sheet.assignments,
      useResourcePoolStore.getState().pool,
      costReadersFor(sheet),
    );
    const codes = useCostCodeStore.getState().codes;
    const rolled = rollUpByCostCode(costs, sheet.costAllocations, codes);
    /**
     * ⚠ §8.3's split problems are surfaced with the totals rather than left for
     * a caller to recompute: a chart of accounts that balances because 10% of a
     * row was never coded is the failure this reports.
     */
    const problems = Object.entries(sheet.costAllocations)
      .map(([rowId, split]) => ({ rowId, problem: allocationProblem(split) }))
      .filter((p): p is { rowId: string; problem: string } => p.problem !== null);
    return { ...rolled, problems };
  },
});

/**
 * §4.10's three, drawn in the menu bar since Phase 3.5 and registered nowhere
 * until 2026-08-12 — so they rendered greyed and dispatching one threw.
 */
register({
  name: "schedule.scenario.new",
  title: "New scenario…",
  summary: "Fork this schedule into a named sandbox that reschedules on its own and notifies nobody",
  description:
    "Fork this schedule into a named, sandboxed copy that reschedules independently and notifies nobody. It carries rows, columns and schedule settings — not baselines, comments or history, each for a stated reason. The live sheet is untouched.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe("`Recovery — 6 week pull`, not `Scenario 2`."),
    at: z.string().describe("ISO instant. ⚠ Supplied, never Date.now() — the model is clock-free."),
    by: z.string().optional(),
  }),
  handler: ({ name, at, by }) => {
    const s = store();
    if (!s.sheet.scheduleEnabled) {
      return { error: "This sheet has no schedule enabled, so there is nothing to fork." };
    }
    const created = s.forkScenario(name, at, by);
    return { id: created.id, name: created.name, rows: created.rows.length };
  },
});

register({
  name: "schedule.scenario.diff",
  title: "Compare with live",
  summary: "What a scenario changed: rows added and removed, every date and cost movement, and the effect on the finish",
  description:
    "The scenario diff: rows added, rows removed, and every date AND COST movement between a scenario and the live schedule, plus the knock-on to the project finish. Reports what it could not compute rather than returning an empty diff.",
  kind: "read",
  params: z.object({ scenarioId: z.string().min(1) }),
  handler: ({ scenarioId }) => {
    const { sheet } = store();
    const scenario = sheet.scenarios.find((s2) => s2.id === scenarioId);
    if (!scenario) return { error: `No scenario with id ${scenarioId}.` };
    return diffScenario(sheet, scenario, useResourcePoolStore.getState().pool);
  },
});

register({
  name: "schedule.scenario.remove",
  title: "Discard a scenario",
  summary: "Delete a scenario and everything in it. The live schedule is untouched",
  description:
    "Delete a scenario and everything in it. ⚠ The LIVE schedule is untouched; a scenario is a fork, so discarding one throws away only the what-if. ⚠ Irreversible except by undo, and it is not merged first: anything you wanted keeping should be merged before this.",
  kind: "mutate",
  /**
   * ⚠ NOT guarded. §3.1's `proposal` guard is for bulk DATE MOVEMENT, and this
   * moves no dates in the live programme — `schedule.scenario.merge` carries the
   * guard because it writes back, and this deliberately does not.
   */
  params: z.object({ scenarioId: z.string().min(1) }),
  handler: ({ scenarioId }) => {
    const s = store();
    const scenario = s.sheet.scenarios.find((x) => x.id === scenarioId);
    // ⚠ Named rather than silently a no-op: an agent that mistyped an id and got
    // `{removed:true}` would believe a scenario was gone that still exists.
    if (!scenario) return { removed: false, error: `No scenario with id ${scenarioId}.` };
    s.removeScenario(scenarioId);
    return { removed: true, scenarioId, name: scenario.name };
  },
});

register({
  name: "cost.allocate",
  title: "Split a row across cost codes",
  summary: "How one row's cost is divided between cost codes. Replaces the whole split rather than adding to it",
  description:
    "A second tree over the same money — how one row's cost is divided between cost codes. ⚠ Replaces the WHOLE split rather than adding to it: shares are read together, and an add-one-code call invites a caller to leave the total at 130% one call at a time. Pass an empty list to uncode the row. ⚠ Shares are percentages. A split that does NOT total 100 is accepted and REPORTED — an unbalanced split is reported rather than scaled, because a chart of accounts that always balances and is sometimes wrong is the worst combination available. The reply carries `total` and `balanced`.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    allocations: z.array(z.object({ codeId: z.string().min(1), share: z.number().min(0).max(100) })),
  }),
  handler: ({ rowId, allocations }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { allocated: false, reason: "No row given and none selected." };
    const sheet = store().sheet;
    if (!sheet.rows.some((r) => r.id === id)) {
      return { allocated: false, reason: `No row ${id} on this sheet.` };
    }

    /**
     * ⚠⚠ **REPORTED, never refused and never normalised.** The first draft of
     * this action rejected any split not totalling 100, which would have
     * contradicted a decision `CostPanel` states outright: "§8.3's splits are
     * reported when they do not total 100, never scaled — a chart of accounts
     * that always balances and is sometimes wrong is the worst combination
     * available." It would also have made the action strictly less capable than
     * the panel, which writes intermediate totals routinely — `setShare` edits
     * one share at a time and passes through 60/60 on the way to 60/40.
     *
     * ⚠ So the figure travels back instead. An agent gets told what it built.
     */
    const total = allocations.reduce((sum: number, a: { share: number }) => sum + a.share, 0);

    const codes = useCostCodeStore.getState().codes;
    const unknown = allocations
      .map((a: { codeId: string }) => a.codeId)
      .filter((c: string) => !codes.some((x) => x.id === c));
    if (unknown.length) {
      return { allocated: false, reason: `No cost code ${unknown.join(", ")}. Call cost.byCode to list them.` };
    }

    store().setCostAllocation(id as never, allocations);
    return {
      allocated: true,
      rowId: id,
      codes: allocations.length,
      total,
      // ⚠ Named so a caller cannot miss it, without the call failing.
      balanced: allocations.length === 0 || Math.abs(total - 100) < 0.001,
    };
  },
});

register({
  name: "schedule.scenario.merge",
  title: "Merge back…",
  summary: "Merge a scenario back into the live schedule, whole or row by row, as a single undo step",
  description:
    "Merge a scenario back into the live schedule, whole or row by row. Pass `accept` with the row ids to take; the whole accepted set lands as ONE undo step. ⚠ Accepting a row the scenario ADDED inserts it, and one it REMOVED deletes it. Columns are never merged. The scenario is kept afterwards, so it can be re-diffed.",
  kind: "mutate",
  /**
   * ⚠ Guarded, because this is bulk date movement by any reading — `plan.md`
   * invariant 4 names scenario merge in the same breath as levelling, and
   * `engine/proposal.ts` was written for both.
   */
  guard: "proposal",
  params: z.object({
    scenarioId: z.string().min(1),
    accept: z
      .array(z.string())
      .optional()
      .describe("Row ids from a `diff` call. Omit to receive the diff without merging."),
  }),
  handler: ({ scenarioId, accept }) => {
    const s = store();
    const scenario = s.sheet.scenarios.find((s2) => s2.id === scenarioId);
    if (!scenario) return { error: `No scenario with id ${scenarioId}.` };

    const diff = diffScenario(s.sheet, scenario, useResourcePoolStore.getState().pool);
    // ⚠ A blocked diff is never merged, even with `accept` — accepting a
    // comparison that could not be computed would move dates nobody was shown.
    // The rule `schedule.setDataDate` and `schedule.level` both record.
    if (diff.blocked) return { applied: false, ...diff };
    if (!accept?.length) return { applied: false, ...diff };

    /**
     * ⚠⚠ **§15.2 keeps scenario MERGE off the web surface — but not the diff.**
     * The refusal is here rather than at the top of the handler for that reason:
     * a browser may fork and compare all it likes, and only the operation that
     * changes the live programme is withheld. `plan.md` §7's table calls these
     * "refused by capability, not hidden", which is what this is.
     *
     * ⚠ `schedule.level` refuses at the TOP of its handler instead, because
     * §15.2 lists "levelling" wholesale rather than naming a step. The asymmetry
     * follows the spec's own wording and is not an oversight.
     */
    /*
     * ⛔ Lifted with levelling's, 2026-09-23 — allowed on the web behind confirmation. The guard is
     * the agent's confirmation; `ui/webApply.ts` is the person's.
     */

    s.mergeScenario(scenarioId, accept);
    return { applied: true, merged: accept.length, ...diff };
  },
});

register({
  name: "schedule.compression",
  title: "Compression assistant",
  summary: "Candidates for shortening the schedule: the rows on the critical path, longest first",
  description:
    "The candidates for shortening the schedule: the rows ON THE CRITICAL PATH, ranked longest first, with their duration, float, assigned resources and cost. It ranks and proposes; it does not act. ⚠ Rows with float are excluded — shortening one moves nothing, and offering it sends somebody to spend money on a row that is not the constraint. ⚠ Cost to CRASH is not computed: there is no crash model to compute it from.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const costs = sheet.costingEnabled
      ? costMapFor(derived, sheet.assignments, useResourcePoolStore.getState().pool, costReadersFor(sheet))
      : new Map();
    return compressionCandidates(
      derived,
      (rowId) => rowLabel(sheet.rows, sheet.columns, rowId),
      sheet.assignments,
      useResourcePoolStore.getState().pool,
      costs,
    );
  },
});

register({
  name: "schedule.fragnet.insert",
  title: "Insert a fragnet…",
  summary: "Model a delay as a small set of linked rows inside a scenario, and report what it costs the finish",
  description:
    "The fragnet insertion: model a delay event as a small set of rows with logic, insert it INTO A SCENARIO (never the live schedule), recalculate, and record the effect on the project finish as a named impact record. ⚠ The before/after is measured against the scenario as it stood, not against live — otherwise every other change the scenario carries is attributed to this delay.",
  kind: "mutate",
  /**
   * ⚠ Guarded. Inserting a delay event moves the project finish, which is bulk
   * date movement by any reading — `plan.md` invariant 4, and the same guard
   * levelling and scenario merge carry.
   */
  guard: "proposal",
  params: z.object({
    fragnetId: z.string().min(1),
    scenarioId: z.string().min(1).describe("Always a scenario, never the live schedule."),
    attachToRowId: z.string().min(1).describe("The row the fragnet hangs off."),
    name: z.string().optional().describe("The impact record's name. Defaults to the fragnet's."),
    at: z.string().describe("ISO instant. ⚠ Supplied, never Date.now()."),
  }),
  handler: ({ fragnetId, scenarioId, attachToRowId, name, at }) => {
    const record = store().insertFragnet(fragnetId, scenarioId, attachToRowId, name ?? "", at);
    if (!record) return { error: "No such fragnet or scenario on this sheet." };
    return record;
  },
});

register({
  name: "schedule.windows",
  title: "Windows analysis",
  summary: "Compare two baselines over a chosen window and report what moved, worst slip first",
  description:
    "The windows analysis: compare two baselines over a chosen window and report what moved, worst slip first, with rows added and removed named as scope change. ⚠ It reports MOVEMENT, NOT CAUSATION — a row that slipped inside its float caused nothing, and saying which row moved the project finish is forensic delay analysis, which is out of scope for this version. `critical` is carried so slippage that mattered can be told from slippage that did not. ⚠ Two points in HISTORY are not offered: the log is cell-level deltas, so reconstructing a past schedule from a possibly-trimmed log would compare against a schedule that never existed.",
  kind: "read",
  params: z.object({
    before: z.string().min(1).describe("Baseline id. ⚠ Direction is YOUR ordering, not the capture dates."),
    after: z.string().min(1),
    windowFrom: z.string().optional(),
    windowTo: z.string().optional(),
  }),
  handler: ({ before, after, windowFrom, windowTo }) => {
    const { sheet, derived } = store();
    const a = sheet.baselines.find((b) => b.id === before);
    const b = sheet.baselines.find((x) => x.id === after);
    if (!a) return { error: `No baseline with id ${before}.` };
    if (!b) return { error: `No baseline with id ${after}.` };
    return compareBaselines(
      a,
      b,
      (rowId) => rowLabel(sheet.rows, sheet.columns, rowId),
      windowFrom && windowTo ? { from: windowFrom, to: windowTo } : null,
      // ⚠ Only when the sheet actually schedules — otherwise `critical` stays
      // null, which says "nobody asked" rather than "off the critical path".
      derived ? (rowId) => derived.tasks.get(rowId)?.critical ?? false : undefined,
    );
  },
});

/**
 * §5.6's windows analysis, window by window — `engine/delayWindows.ts`, and the
 * clause under §5.6 that defines it.
 *
 * ⚠ The description is for the person reading the command palette as much as for
 * an agent, so it says what the windows are, what is charged and what is not
 * known in plain words, with no document references.
 */
register({
  name: "schedule.windows.finish",
  title: "Windows analysis: the finish, baseline to baseline",
  summary: "How far the finish moved between each baseline and the next, and which driving rows it is charged to",
  description:
    "Splits the schedule into windows, one between each whole-schedule baseline and the next in the order they were taken. For each window it reports how far the project finish moved in working days (or a milestone's, if you name one), the rows driving the finish when the window closed, and how the movement is charged to them: each driving row carries the time it added beyond what reached it from the row before, so the charges add up to the movement. A row that slipped inside its float is not on the driving rows and is charged nothing. Rows new in a window are charged together as added scope. Baselines that cover only a selection are left out and named. ⚠ A baseline keeps dates, not links, so the driving rows are traced through the links as they are now. This measures the movement; it does not settle cause, concurrency or entitlement.",
  kind: "read",
  params: z.object({
    milestoneRowId: z
      .string()
      .optional()
      .describe("Measure to this row's finish instead of the project finish."),
    baselineIds: z
      .array(z.string())
      .optional()
      .describe("Baseline ids in the order to compare them. Omit to use every whole-schedule baseline, oldest first."),
  }),
  handler: ({ milestoneRowId, baselineIds }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled." };
    if (milestoneRowId && !sheet.rows.some((r) => String(r.id) === milestoneRowId)) {
      return { error: `No row with id ${milestoneRowId}.` };
    }
    return delayWindowsForSheet(sheet, (rowId) => rowLabel(sheet.rows, sheet.columns, rowId), {
      milestoneRowId,
      baselineIds,
    });
  },
});

// ---------------------------------------------------------------------------
// Resources — spec.md §7.1 and §7.3
//
// ⚠⚠ **Invariant 9's exact shape, found while building §7.4.** "Nothing is
// reachable only by clicking. Every user-facing capability registers as a
// conductor action BEFORE it gets a button." §7.3's assignments shipped with a
// button and no action: the ONLY way to assign was the Resources panel, which
// acts on the grid selection. So the agent surface, the MCP bridge, the command
// palette and automation all lacked a capability the product has had since the
// pool landed — and the panel's own header admits the grid cell and the drag are
// not built, which left no route at all.
//
// ⚠ The pool is WORKSPACE-level and assignments are on the SHEET. Both are here
// because an agent cannot assign without first knowing what it may assign.
// ---------------------------------------------------------------------------

register({
  name: "resource.pool",
  title: "List the resource pool",
  summary: "Every resource in the workspace pool, with its kind, rates and capacity",
  description:
    "The workspace-level pool — every resource with its kind, rates and capacity profile. ⚠ The pool is shared across the workspace and is NOT in the .ammg, so a schedule opened from somebody else may name resources absent here.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    resources: useResourcePoolStore.getState().pool.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      external: r.external,
      rateNames: [...new Set(r.rates.map((x) => x.name))],
      // ⚠ Reported as a count, not a boolean: "has a profile" hides that an
      // unprofiled resource is assumed one full-time unit, which is what makes
      // the over-allocation list weak (§7.6).
      capacitySteps: r.capacity.length,
    })),
  }),
});

register({
  name: "resource.setDetails",
  title: "Set a resource's own details",
  summary: "A resource's own attributes — lead time, unit of measure, and the rest, by kind",
  description:
    "The per-kind attributes on a resource in the pool: mobilisation/material LEAD TIME (equipment and material), UNIT OF MEASURE and SUPPLIER (material), and SKILLS/TAGS (person). Omit a field to leave it. ⚠⚠ NOT `resource.update`, which edits an ASSIGNMENT's units and rate on a row — two different objects, and the names are one letter apart in meaning.",
  kind: "mutate",
  params: z.object({
    resource: z.string().min(1).describe("Resource id or name"),
    leadTimeDays: z.number().nonnegative().optional(),
    unitOfMeasure: z.string().optional(),
    supplier: z.string().optional(),
    tags: z.array(z.string()).optional(),
  }),
  handler: ({ resource, leadTimeDays, unitOfMeasure, supplier, tags }) => {
    const pool = useResourcePoolStore.getState().pool;
    const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
    if (!found) return { error: `No resource: ${resource}` };
    /**
     * ⚠ A PATCH — only the keys supplied are touched. Spreading `found` and
     * overwriting with `undefined` would clear the fields a caller did not
     * mention, which is how "set the supplier" silently erases a lead time.
     */
    const next = {
      ...found,
      ...(leadTimeDays === undefined ? {} : { leadTimeDays }),
      ...(unitOfMeasure === undefined ? {} : { unitOfMeasure }),
      ...(supplier === undefined ? {} : { supplier }),
      ...(tags === undefined ? {} : { tags }),
    };
    /**
     * ⚠ The store re-parses through `ResourceSchema`, so §7.1's own rules still
     * apply and a bad value is refused rather than stored. `update` returns
     * false in that case and this reports it rather than claiming success.
     */
    if (!useResourcePoolStore.getState().update(next)) {
      return { error: "The pool refused the change — see the rules for this kind." };
    }
    const after = useResourcePoolStore.getState().pool.find((r) => r.id === found.id)!;
    return {
      id: after.id,
      name: after.name,
      kind: after.kind,
      leadTimeDays: after.leadTimeDays,
      unitOfMeasure: after.unitOfMeasure,
      supplier: after.supplier,
      tags: after.tags,
    };
  },
});

register({
  name: "resource.assignments",
  title: "What is assigned",
  summary: "What is assigned to a row, or to every row, with units, rate and whether it drives the duration",
  description:
    "The assignments on a row, or on every row when none is given. Each carries its units, unit kind, rate selection, whether it drives duration, and its optional date sub-range. ⚠ A resource this workspace cannot name is reported as unknown rather than dropped.",
  kind: "read",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const sheet = store().sheet;
    const pool = useResourcePoolStore.getState().pool;
    const ids = rowId ? [rowId] : Object.keys(sheet.assignments);
    return {
      rows: ids.map((id) => ({
        rowId: id,
        label: assignmentLabel(sheet.assignments, id, pool),
        assignments: (sheet.assignments[id] ?? []).map((a) => ({
          id: a.id,
          resourceId: a.resourceId,
          resourceName: pool.find((r) => r.id === a.resourceId)?.name ?? null,
          units: a.units,
          unitKind: a.unitKind,
          rateName: a.rateName,
          driving: a.driving,
          from: a.from,
          to: a.to,
        })),
      })),
    };
  },
});

register({
  name: "resource.load",
  title: "Resource load over time",
  summary: "Each resource's load per day, week or month, against its capacity, with over-allocated periods flagged",
  description:
    "Each resource's load on this schedule over time, in periods of a day, a week or a month: the busiest day's load in each period (percent of one full-time unit) beside the lowest capacity in it, the person-days demanded, every task contributing, and whether any day in the period is over capacity. ⚠ A period is over-allocated exactly when it holds one of the days levelling would resolve — the same reading, not a second calculation. ⚠ Load counts working days only, and not summary rows or finished rows. ⚠ This schedule only: load from other projects sharing the same people is not included. When there is nothing to show, `blocked` says why and how to fix it.",
  kind: "read",
  params: z.object({
    resource: z.string().optional().describe("One resource, by id or name. Omit for every resource the schedule assigns."),
    unit: z.enum(LOAD_UNITS).optional().describe("Period length: day, week (the default) or month."),
    from: z.string().optional().describe("First day to cover, YYYY-MM-DD. Omit to start at the first loaded day."),
    to: z.string().optional().describe("Last day to cover, YYYY-MM-DD. Omit to end at the last loaded day."),
  }),
  handler: ({ resource, unit, from, to }) => {
    const { sheet, derived } = store();
    const pool = useResourcePoolStore.getState().pool;
    const blocked = loadBlocker(sheet, pool, derived);
    if (blocked) return { blocked, resources: [] };
    let resourceIds: string[] | undefined;
    if (resource) {
      const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
      const assigned = Object.values(sheet.assignments).some((l) => l.some((a) => a.resourceId === resource));
      if (!found && !assigned) return { error: `No resource ${resource} in the pool or on this schedule. Call resource.pool to list them.` };
      resourceIds = [found?.id ?? resource];
    }
    const weekStart = useSettingsStore.getState().settings.grid.firstDayOfWeek;
    const u = unit ?? "week";
    const r = resourceLoad(derived!, sheet.assignments, pool, { unit: u, weekStart, resourceIds, from, to });
    const nameCol = sheet.columns[0]?.id ?? "";
    const rowName = (id: string) => String(sheet.rows.find((row) => String(row.id) === id)?.cells[nameCol] ?? "") || null;
    const r1 = (n: number) => Math.round(n * 10) / 10;
    return {
      unit: u,
      range: r.range,
      scope: "This schedule only.",
      resources: r.series.map((sr) => ({
        resourceId: sr.resourceId,
        name: sr.name,
        peak: r1(sr.peak),
        overAllocatedDays: sr.overDays,
        indeterminateDays: sr.indeterminateDays,
        personDays: r1(sr.personDays),
        capacity: sr.capacity.map((c) => ({ start: c.start, end: c.end, capacity: c.capacity })),
        buckets: sr.buckets.map((b) => ({
          label: bucketLabel(u, b.start),
          start: b.start,
          end: b.end,
          peak: r1(b.peak),
          peakDate: b.peakDate,
          capacity: r1(b.capacity),
          personDays: r1(b.personDays),
          overAllocated: b.over,
          overDays: b.overDays,
          indeterminateDays: b.indeterminateDays,
          rows: b.rows.map((x) => ({ rowId: x.rowId, name: rowName(x.rowId), personDays: r1(x.personDays), atPeak: r1(x.atPeak) })),
        })),
      })),
    };
  },
});

register({
  name: "view.resourceLoad",
  title: "Show resource load under the Gantt",
  summary: "Show or hide the resource load chart under the Gantt, and choose the resource and period it shows",
  description:
    "Show or hide the chart of resource load under the Gantt — lined up with the Gantt's own zoom and scroll, over-allocated periods in red. Omit `shown` to toggle. `resource` (id or name) chooses whose load is drawn, `unit` the period (auto follows the zoom), `mode` stacks each bar by task or draws one bar per period. ⚠ A view setting only: it changes nothing in the schedule and is not saved. resource.load returns the same figures as data.",
  kind: "read",
  params: z
    .object({
      shown: z.boolean().optional().describe("true to show, false to hide; omit to toggle"),
      resource: z.string().optional().describe("Resource id or name to chart"),
      unit: z.enum(["auto", ...LOAD_UNITS]).optional(),
      mode: z.enum(["stacked", "single"]).optional(),
    })
    .strict(),
  handler: ({ shown, resource, unit, mode }) => {
    const st = useResourceLoadStore.getState();
    if (resource !== undefined) {
      const pool = useResourcePoolStore.getState().pool;
      const found = pool.find((r) => r.id === resource) ?? pool.find((r) => r.name === resource);
      if (!found) return { error: `No resource ${resource} in the pool. Call resource.pool to list them.` };
      st.setResource(found.id);
    }
    if (unit !== undefined) st.setUnit(unit);
    if (mode !== undefined) st.setMode(mode);
    st.setShown(shown ?? !st.shown);
    const after = useResourceLoadStore.getState();
    return { shown: after.shown, resourceId: after.resourceId, unit: after.unit, mode: after.mode };
  },
});

register({
  name: "resource.assign",
  title: "Assign a resource",
  summary: "Put a resource from the pool onto a row",
  description:
    "Put a resource from the pool onto a row. Units are a percentage of capacity, a headcount, or fixed hours — the kind is stated, never inferred from the resource. ⚠⚠ On a row whose Duration type is Fixed Work this CHANGES THE DURATION and therefore the dates; on the default Fixed Duration it does not. ⚠ Non-driving assignments cost and load but never influence duration. ⚠ Refused when the resourcing is off for the project, and when the resource is not in the pool.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    resourceId: z.string(),
    units: z.number().nonnegative().optional(),
    unitKind: z.enum(UNIT_KINDS).optional(),
    rateName: z.string().optional(),
    driving: z.boolean().optional(),
    from: z.string().nullable().optional(),
    to: z.string().nullable().optional(),
  }),
  handler: ({ rowId, resourceId, units, unitKind, rateName, driving, from, to }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { assigned: false, reason: "No row given and none selected." };

    const sheet = store().sheet;
    if (!sheet.rows.some((r) => r.id === id)) {
      return { assigned: false, reason: `No row ${id} on this sheet.` };
    }

    /**
     * ⚠ §7.2's per-project toggle, refused rather than ignored — the panel
     * disables its button for the same reason. Assigning into a project that has
     * opted out would store resourcing that DCMA 10 then declines to check,
     * which reads as the check being broken.
     */
    if (!sheet.resourcingEnabled) {
      return {
        assigned: false,
        reason: "Resourcing is off for this project. Turn it on before assigning.",
      };
    }

    /**
     * ⚠⚠ Refused, even though the MODEL allows an unresolvable resourceId. That
     * allowance exists so a sheet from another workspace keeps its resourcing on
     * open (`model/assignment.ts`) — it is about LOADING, not authoring. Minting
     * a new assignment against a resource nobody has is a typo, and accepting it
     * would put "Unknown resource" on the row with no way to tell which.
     */
    const pool = useResourcePoolStore.getState().pool;
    if (!pool.some((r) => r.id === resourceId)) {
      return {
        assigned: false,
        reason: `No resource ${resourceId} in the pool. Call resource.pool to list them.`,
      };
    }

    const assignment = AssignmentSchema.parse({
      id: newId("assignment"),
      resourceId,
      ...(units === undefined ? {} : { units }),
      ...(unitKind === undefined ? {} : { unitKind }),
      ...(rateName === undefined ? {} : { rateName }),
      ...(driving === undefined ? {} : { driving }),
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
    });

    const durationBefore = durationCellOf(store().sheet, id);
    store().assign(id as never, assignment);
    const durationAfter = durationCellOf(store().sheet, id);

    return {
      assigned: true,
      assignmentId: assignment.id,
      rowId: id,
      /**
       * ⚠ Surfaced rather than left to be noticed. §7.4's Fixed Work moves the
       * duration as a CONSEQUENCE of assigning, and an agent that assigned four
       * people should be told the programme moved rather than discovering it in
       * a later read.
       */
      durationChanged: durationBefore === durationAfter ? null : { from: durationBefore, to: durationAfter },
    };
  },
});

register({
  name: "resource.update",
  title: "Change an assignment",
  summary: "Change an assignment's units, rate or whether it drives the row's duration",
  description:
    "The units, unit kind, rate selection and driving flag on an existing assignment. ⚠⚠ Units and `driving` both feed the triangle, so changing either on a Fixed Work row MOVES THE DURATION — the reply says if it did. ⚠ A non-driving assignment still costs and still loads; it only stops influencing duration. ⚠ The rate is chosen by NAME because rates are effective-dated: \"standard\" is a series over time, and `rateAt` resolves it per date.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    assignmentId: z.string().min(1),
    units: z.number().nonnegative().optional(),
    unitKind: z.enum(UNIT_KINDS).optional(),
    rateName: z.string().optional(),
    driving: z.boolean().optional(),
  }),
  handler: ({ rowId, assignmentId, units, unitKind, rateName, driving }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { updated: false, reason: "No row given and none selected." };
    if (!(store().sheet.assignments[id] ?? []).some((a) => a.id === assignmentId)) {
      return { updated: false, reason: `No assignment ${assignmentId} on row ${id}.` };
    }

    const patch = {
      ...(units === undefined ? {} : { units }),
      ...(unitKind === undefined ? {} : { unitKind }),
      ...(rateName === undefined ? {} : { rateName }),
      ...(driving === undefined ? {} : { driving }),
    };
    if (Object.keys(patch).length === 0) {
      return { updated: false, reason: "Nothing to change — give at least one field." };
    }

    const durationBefore = durationCellOf(store().sheet, id);
    store().updateAssignment(id as never, assignmentId, patch);
    const durationAfter = durationCellOf(store().sheet, id);

    return {
      updated: true,
      rowId: id,
      assignmentId,
      changed: Object.keys(patch),
      durationChanged:
        durationBefore === durationAfter ? null : { from: durationBefore, to: durationAfter },
    };
  },
});

register({
  name: "resource.unassign",
  title: "Remove an assignment",
  summary: "Take one assignment off a row",
  description:
    "Take one assignment off a row. ⚠ On a Fixed Work row this changes the duration back. ⚠ Removing the LAST driving resource leaves the duration standing rather than stretching it — an unresourced Fixed Work row has no computable duration.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional(), assignmentId: z.string() }),
  handler: ({ rowId, assignmentId }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { removed: false, reason: "No row given and none selected." };
    if (!(store().sheet.assignments[id] ?? []).some((a) => a.id === assignmentId)) {
      return { removed: false, reason: `No assignment ${assignmentId} on row ${id}.` };
    }

    const durationBefore = durationCellOf(store().sheet, id);
    store().unassign(id as never, assignmentId);
    const durationAfter = durationCellOf(store().sheet, id);

    return {
      removed: true,
      rowId: id,
      durationChanged: durationBefore === durationAfter ? null : { from: durationBefore, to: durationAfter },
    };
  },
});

// ---------------------------------------------------------------------------
// §11 — automation
//
// ⚠ Thin on purpose: the rules are `model/automation.ts`, their sentence `model/automationSentence.ts`,
// matching, clocks and loops `engine/automation.ts`, and the runner `conductor/automation.ts`. These
// are the DOORS — the panel, the palette, the menu and an agent all come through them (invariant 9).
// ---------------------------------------------------------------------------

/** A rule as a person and an agent read it: the sentence first, then what it is made of. */
function automationView(rule: AutomationRule) {
  const { sheet } = store();
  const runs = (sheet.automationRuns ?? []).filter((r) => r.ruleId === rule.id);
  const last = runs[runs.length - 1];
  return {
    id: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    sentence: ruleSentence(rule, sentenceNames(sheet)),
    trigger: rule.trigger,
    conditions: rule.conditions,
    actions: rule.actions,
    runs: runs.length,
    lastRun: last ? { at: last.at, outcome: last.outcome, cause: last.cause } : null,
  };
}

/** Everything that stops a rule being saved — its own problems, then a loop through it (§11.5). */
function automationRefusal(rule: AutomationRule, others: AutomationRule[]): string | null {
  const { sheet } = store();
  const problems = ruleProblems(rule, sheet, { resourceIds: new Set(useResourcePoolStore.getState().pool.map((r) => r.id)) });
  if (problems.length) return `That rule cannot be saved: ${problems.join("; ")}.`;
  const loop = findLoop([...others, rule], rule.id, sheet.columns);
  if (loop) return `That rule would trigger itself, so it was not saved: ${loopSentence(loop, sheet.columns)}. Narrow a trigger to named columns or values, or change what the rule sets.`;
  return null;
}

register({
  name: "automation.describe",
  title: "What automation can do",
  summary: "The triggers, conditions and actions a rule can use — and the ones not available here, with why",
  description:
    "The automation vocabulary. Triggers: " +
    TRIGGER_KINDS.join(", ") +
    ". Actions: " +
    ACTION_KINDS.join(", ") +
    ". Conditions are groups of filter conditions ({columnId, op, value}) combined AND/OR, read through the same value reader as conditional formatting, so derived values (Start, Finish, Total float, Critical, variance) are conditions like any column. Messages, comments and baseline names interpolate {Column name}, {row}, {rule} and {today}. Also returns what is NOT available (email, update and approval requests, cross-sheet rows, form triggers) with the reason, and the row count above which a run pauses to ask.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    triggers: TRIGGER_KINDS,
    actions: ACTION_KINDS,
    unavailableTriggers: UNAVAILABLE_TRIGGERS,
    unavailableActions: UNAVAILABLE_ACTIONS,
    placeholders: ["{Column name}", "{row}", "{rule}", "{today}"],
    askAboveRows: useSettingsStore.getState().settings.automation.askAboveRows,
    maxChainDepth: MAX_DEPTH,
  }),
});

register({
  name: "automation.list",
  title: "Automation rules…",
  summary: "This sheet's automation rules, in the order they run, each read back as a sentence",
  description: "The rules on this sheet, in their stated order, each with its sentence, whether it is on, and its last run.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({ rules: (store().sheet.automations ?? []).map(automationView) }),
});

register({
  name: "automation.save",
  title: "Save an automation rule…",
  summary: "Create or replace an automation rule: a trigger, conditions and actions",
  description:
    "Create or replace a rule. `trigger` is one of: {kind:'rowAdded'}; {kind:'rowChanged', columnIds?}; {kind:'valueChanged', columnId, from?, to?}; {kind:'dateReached', columnId, offsetDays?, time?}; {kind:'recurring', every:'day'|'week'|'month', weekday?, dayOfMonth?, time?, workingDaysOnly?}; {kind:'qualityCheck', check?, onlyWhenFailing?}; {kind:'datesMoved', days, measure?}. `conditions` is {combinator, groups:[{combinator, conditions:[{columnId, op, value}]}]}. `actions`, in order: alert {to:{owner, me, people}, message}; setCell {columnId, value — text, or '=formula' for its result}; assignOwner {owner}; assignResource {resourceId, units}; lockRow {locked}; comment {body}; baseline {name}; snapshot {source, sourceId}; producePack {packId}. ⚠ Refused at SAVE — with the loop shown — when the rule would trigger itself, directly or through other rules, and when it names columns, reports or resources this sheet does not have. New rules go last; one undo step.",
  kind: "mutate",
  params: z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing rule's id to replace it in place."),
    name: z.string().min(1),
    enabled: z.boolean().optional(),
    trigger: z.record(z.string(), z.unknown()),
    conditions: z.record(z.string(), z.unknown()).optional(),
    actions: z.array(z.record(z.string(), z.unknown())),
  }),
  handler: (p) => {
    const list = store().sheet.automations ?? [];
    const existing = p.id ? list.find((r) => r.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No automation rule ${p.id} on this sheet.` };
    const t = automationNow();
    const parsed = AutomationRuleSchema.safeParse({
      id: existing?.id ?? newId("automation"),
      name: p.name.trim(),
      enabled: p.enabled ?? existing?.enabled ?? true,
      trigger: p.trigger,
      conditions: p.conditions ?? existing?.conditions ?? {},
      actions: p.actions,
      activeSince: existing?.activeSince ?? t,
    });
    if (!parsed.success) return { error: `That rule is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "rule"} — ${i.message}`).join("; ")}.` };
    const rule = parsed.data;
    // ⚠ A new trigger, or switching it on, starts its clock now — what came due before was never due.
    if (existing && (JSON.stringify(existing.trigger) !== JSON.stringify(rule.trigger) || (!existing.enabled && rule.enabled))) rule.activeSince = t;
    const refusal = automationRefusal(rule, list.filter((r) => r.id !== rule.id));
    if (refusal) return { error: refusal };
    store().saveAutomation(rule);
    return { saved: rule.id, name: rule.name, created: !existing, sentence: ruleSentence(rule, sentenceNames(store().sheet)) };
  },
});

register({
  name: "automation.enable",
  title: "Turn an automation rule on or off",
  summary: "Switch one automation rule on or off",
  description: "Turn one rule on or off; each rule is enabled individually. ⚠ Switching one ON re-checks it for loops with the rules already on, and starts its clock: occurrences while it was off are not owed. One undo step.",
  kind: "mutate",
  params: z.object({ ruleId: z.string(), enabled: z.boolean() }),
  handler: ({ ruleId, enabled }) => {
    const list = store().sheet.automations ?? [];
    const rule = list.find((r) => r.id === ruleId);
    if (!rule) return { error: `No automation rule ${ruleId} on this sheet.` };
    if (rule.enabled === enabled) return { ruleId, name: rule.name, enabled, changed: false };
    const next: AutomationRule = { ...rule, enabled, activeSince: enabled ? automationNow() : rule.activeSince };
    if (enabled) {
      const loop = findLoop([...list.filter((r) => r.id !== ruleId), next], ruleId, store().sheet.columns);
      if (loop) return { error: `Switching “${rule.name}” on would start a loop, so it stays off: ${loopSentence(loop, store().sheet.columns)}.` };
    }
    store().saveAutomation(next);
    return { ruleId, name: rule.name, enabled, changed: true };
  },
});

register({
  name: "automation.reorder",
  title: "Move an automation rule",
  summary: "Change where a rule runs in the sheet's order",
  description: "Rules run in a stated order. Move one rule to `position` (1 is first). One undo step.",
  kind: "mutate",
  params: z.object({ ruleId: z.string(), position: z.number().int().min(1) }),
  handler: ({ ruleId, position }) => {
    const list = store().sheet.automations ?? [];
    const rule = list.find((r) => r.id === ruleId);
    if (!rule) return { error: `No automation rule ${ruleId} on this sheet.` };
    store().moveAutomation(ruleId, position - 1);
    return { ruleId, name: rule.name, order: (store().sheet.automations ?? []).map((r) => r.name) };
  },
});

register({
  name: "automation.delete",
  title: "Delete an automation rule",
  summary: "Remove an automation rule — its history stays",
  description: "Remove a rule. Its run history is kept, because it is the record of what the rule did. One undo step brings the rule back.",
  kind: "mutate",
  params: z.object({ ruleId: z.string() }),
  handler: ({ ruleId }) => {
    const rule = (store().sheet.automations ?? []).find((r) => r.id === ruleId);
    if (!rule) return { error: `No automation rule ${ruleId} on this sheet.` };
    store().deleteAutomation(ruleId);
    return { deleted: ruleId, name: rule.name };
  },
});

register({
  name: "automation.run",
  title: "Run an automation rule now",
  summary: "Run one rule now, on the rows its conditions name",
  description:
    "Run a rule by hand, now, on every row its conditions match (a recurring or quality-check rule without conditions acts on the sheet only). It is an ordinary edit: one undo step, recorded in the rule's history and in the activity log. ⚠ More rows than the ask-above setting PAUSES it to ask, as any run does. A time-based rule's clock is not moved.",
  kind: "mutate",
  params: z.object({ ruleId: z.string() }),
  handler: async ({ ruleId }) => {
    const r = await runNow(ruleId);
    if (r.error) return { error: r.error };
    const rule = (store().sheet.automations ?? []).find((x) => x.id === ruleId)!;
    const runs = (store().sheet.automationRuns ?? []).filter((x) => x.ruleId === ruleId);
    const last = runs[runs.length - 1];
    return { ruleId, name: rule.name, rows: r.rows ?? 0, outcome: last?.outcome ?? null, changes: last?.changes.length ?? 0, effects: last?.effects ?? [], problems: last?.problems ?? [] };
  },
});

register({
  name: "automation.history",
  title: "Automation history…",
  summary: "What automation rules did — each run, what it touched, before and after",
  description:
    "The run history, newest first: each run's cause, outcome (ran, paused, declined, skipped, stopped, failed), depth in a chain, the rows and cells it touched with before → after, what else it did (alerts, comments, baselines, snapshots) and what it could not do. `ruleId` narrows to one rule. ⚠ Undo reverses a run's edits, never its record.",
  kind: "read",
  params: z.object({ ruleId: z.string().optional(), limit: z.number().int().min(1).max(500).optional() }),
  handler: ({ ruleId, limit }) => {
    const runs = (store().sheet.automationRuns ?? []).filter((r) => !ruleId || r.ruleId === ruleId);
    return { total: runs.length, runs: [...runs].reverse().slice(0, limit ?? 50) };
  },
});

register({
  name: "automation.pending",
  title: "Automation waiting for you",
  summary: "Runs paused to ask you, and rules that came due while the app was closed",
  description: "What automation is waiting to ask: runs PAUSED because they would act on more rows than the ask-above setting (answer with automation.answer), and time-based rules that came due while the app was closed (answer with automation.catchUp). Nothing in either list has run.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const s = useAutomationStore.getState();
    return { paused: s.paused, catchUp: s.catchUp ?? [] };
  },
});

register({
  name: "automation.answer",
  title: "Answer a paused automation run",
  summary: "Let a paused run go ahead, or decline it",
  description: "A run that would act on more rows than the ask-above setting waits for this. `run: true` lets it act on the rows it named (still one undo step); `false` declines, and the history records that you did.",
  kind: "mutate",
  params: z.object({ pausedId: z.string(), run: z.boolean() }),
  handler: async ({ pausedId, run }) => {
    const r = await answerPaused(pausedId, run);
    return r.error ? { error: r.error } : { pausedId, ran: run };
  },
});

register({
  name: "automation.catchUp",
  title: "Run rules that came due while closed",
  summary: "Answer the catch-up question: run the rules you choose, skip the rest",
  description:
    "Owner's ruling: time-based rules that came due while the app was closed are ASKED about on open, never run silently. Pass the ids of the rules to run in `run`; every other rule in the question is skipped. Both are recorded in each rule's history, and a skipped rule is not asked about again for the same occurrences.",
  kind: "mutate",
  params: z.object({ run: z.array(z.string()).default([]) }),
  handler: async ({ run }) => {
    if (!useAutomationStore.getState().catchUp) return { error: "No rules are waiting to be caught up." };
    return answerCatchUp(run);
  },
});

register({
  name: "automation.checkDue",
  title: "Run due automation rules",
  summary: "Run recurring and date rules that have come due since the last check",
  description: "The time-based triggers. Runs every enabled recurring or date-reached rule that has come due since it was last checked. The app calls this on a timer while it is open; an agent may call it too. ⚠ What came due while the app was CLOSED is not run here — it is asked about (automation.pending).",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const before = (store().sheet.automationRuns ?? []).length;
    await checkDue();
    const ran = (store().sheet.automationRuns ?? []).slice(before);
    return { runs: ran.map((r) => ({ rule: r.ruleName, outcome: r.outcome, cause: r.cause })) };
  },
});

register({
  name: "row.lock",
  title: "Lock row",
  summary: "Lock rows so their cells cannot be edited until unlocked",
  description: "The row lock — a visible state, not a silent failure: a locked row shows a padlock and refuses cell edits, pastes and automation writes, each saying why. Give `rowIds`, or the selected row. `locked: false` unlocks. One undo step.",
  kind: "mutate",
  params: z.object({ rowIds: z.array(z.string()).optional(), locked: z.boolean().default(true) }),
  handler: ({ rowIds, locked }) => {
    const ids = rowIds ?? (store().selection.rowId ? [store().selection.rowId as string] : []);
    if (ids.length === 0) return { error: "No row given and none selected." };
    const unknown = ids.filter((id: string) => !store().sheet.rows.some((r) => r.id === id));
    if (unknown.length) return { error: `No row ${unknown[0]} on this sheet.` };
    store().setRowsLocked(ids as RowId[], locked);
    return { locked, rows: ids.length, lockedNow: (store().sheet.lockedRows ?? []).length };
  },
});

register({
  name: "row.unlock",
  title: "Unlock row",
  summary: "Unlock rows so their cells can be edited again",
  description: "Unlock rows locked by hand or by an automation rule. Give `rowIds`, or the selected row. One undo step.",
  kind: "mutate",
  params: z.object({ rowIds: z.array(z.string()).optional() }),
  handler: ({ rowIds }) => {
    const ids = rowIds ?? (store().selection.rowId ? [store().selection.rowId as string] : []);
    if (ids.length === 0) return { error: "No row given and none selected." };
    store().setRowsLocked(ids as RowId[], false);
    return { locked: false, rows: ids.length, lockedNow: (store().sheet.lockedRows ?? []).length };
  },
});

// ---------------------------------------------------------------------------
// Mark complete / Mark not started — spec.md §4.7's progress as one gesture.
//
// ⚠⚠ Found by the 0.6.4 drive sweep: % Complete (Duration) is engine-owned so the grid
// will not take a typed value, and the Gantt's progress handle cannot be grabbed on a bar
// at 0% — the only way to finish a task was the HIDDEN Actual finish column. The rules
// (which date, summaries, milestones) are `engine/progressMark.ts`'s, written down there.
// ⚠ ONE `setCells` for the whole selection, so one undo step however many rows it covers.
// ---------------------------------------------------------------------------

/**
 * The rows the selection covers, in sheet order — a single row, the range between the anchor and
 * the active row, and any rows picked one at a time (Ctrl/Cmd-click, the timeline's rubber band).
 * ⚠ `selectedRowIds` is the one reading of that union (`store/rowSelection.ts`).
 */
function selectedRowRange(): string[] {
  const { selection, sheet } = store();
  return selectedRowIds(selection, sheet.rows.map((r) => r.id as string));
}

/** Today as a LOCAL calendar date — the UTC form is tomorrow for anyone west of Greenwich after dark. */
function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const progressParams = z.object({
  rowIds: z.array(z.string()).optional().describe("Defaults to the selected rows"),
  today: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe("The date to record against when the sheet has no data date. Defaults to today"),
});

function applyProgressPlan(plan: ReturnType<typeof planMarkComplete>) {
  if ("error" in plan) return plan;
  if (plan.writes.length) store().setCells(plan.writes as never);
  return {
    changed: plan.changed.length,
    unchanged: plan.unchanged.length,
    locked: plan.locked.length,
    summaries: plan.summaries.length,
    rows: plan.changed,
    asOf: plan.asOf,
    asOfSource: plan.asOfSource,
  };
}

register({
  name: "row.markComplete",
  title: "Mark complete",
  summary: "Record the selected rows as finished, with actual dates as of the data date or today",
  description:
    "Record rows as finished. Each unfinished task gets an actual start (its existing one, else its current start — or the data date if that is earlier) and an actual finish of the data date (today when the sheet has no data date) — or its current finish if that is earlier, so a task planned to end last month is recorded as ending then — never before its start. A milestone's actual start and finish are its own date, no later than the data date. Physical percent complete becomes 100% where that column exists. A summary row marks its unfinished tasks. Rows already finished are left exactly as they are, and locked rows are skipped. Give `rowIds`, or the selected rows. One undo step for all of them.",
  kind: "mutate",
  params: progressParams,
  handler: ({ rowIds, today }) => {
    const s = store();
    const ids = rowIds ?? selectedRowRange();
    return applyProgressPlan(planMarkComplete(s.sheet, s.derived, ids, today ?? localToday()));
  },
});

register({
  name: "row.markNotStarted",
  title: "Mark not started",
  summary: "Reopen the selected rows: clear their actual dates and progress",
  description:
    "Reopen rows. Clears actual start, actual finish, remaining duration, and the duration and physical percent complete on every task that has an actual date, so the schedule plans it again from its logic. A summary row reopens its tasks. Rows with no actual dates are left alone, and locked rows are skipped. Give `rowIds`, or the selected rows. One undo step for all of them.",
  kind: "mutate",
  params: progressParams,
  handler: ({ rowIds, today }) => {
    const s = store();
    const ids = rowIds ?? selectedRowRange();
    return applyProgressPlan(planMarkNotStarted(s.sheet, s.derived, ids, today ?? localToday()));
  },
});

// ---------------------------------------------------------------------------
// Split a task — spec.md §4.2's pause and resume (2026-10-07).
//
// ⚠ Invariant 9: the bar menu's *Split task here* and *Remove split*, a dragged piece of a split
// bar and the row details' pause list each end in one of these, so the palette and an agent reach
// exactly what the right-click does. The RULES are `engine/splitEdit.ts`'s; each is ONE cell write
// (the row's Splits cell), so one undo step.
// ---------------------------------------------------------------------------

import { planSplitAt, planSplitDays, planUnsplit, type SplitPlan } from "../engine/splitEdit";

/** The row's name as the grid shows it (its first column), for the sentence. */
function splitRowName(rowId: string): string {
  const { sheet } = store();
  const v = sheet.rows.find((r) => r.id === rowId)?.cells[sheet.columns[0]?.id ?? ""];
  return v === undefined || v === null ? "" : String(v);
}

/** Apply a split plan as ONE commit — or say why not, in words. */
function applySplitPlan(plan: SplitPlan, rowId: string) {
  if ("error" in plan) return plan;
  const before = store().sheet;
  store().setCell(plan.rowId as RowId, plan.columnId as ColumnId, plan.value as never);
  // ⚠ Measured, as `applyLinkWrite` does: a LOCKED row is left alone and the sheet is unchanged.
  if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to split it." };
  const task = store().derived?.tasks.get(rowId);
  return { row: rowId, splits: plan.value, said: plan.text, ...(task ? { start: task.start, finish: task.finish } : {}) };
}

register({
  name: "row.split",
  title: "Split a task…",
  summary: "Pause a task's work on a date and resume it later, pushing its finish out",
  description:
    "Split a task: its work stops on `at` (YYYY-MM-DD, a day inside its bar) and resumes `days` days later (default 1) — working days, or calendar days on a task whose duration is elapsed (ed). The duration stays the work; the finish moves out by the pause, and what follows the task moves with it. The pause is kept relative to the task's work, so it travels with the task when the task moves. A started task pauses only its remaining work. Refused, with the reason, on a summary, a milestone, a finished task, a day before the first day's work or after the last, and a day already inside a pause. Splitting at the first day of a later piece makes the pause before it longer. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("The first day of the pause, YYYY-MM-DD"),
    days: z.number().int().min(1).default(1).describe("How long the pause lasts, in the task's days"),
  }),
  handler: ({ row, at, days }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planSplitAt(s.sheet, s.derived, String(id), at, days, splitRowName(String(id))), String(id));
  },
});

register({
  name: "row.unsplit",
  title: "Remove a split…",
  summary: "Close a pause in a task, or every pause, so the work runs straight through",
  description:
    "Remove a pause from a split task. `index` is which pause, counting from 0 in the order they fall; leave it out to remove every pause. The finish comes back in by the pause, and what follows the task moves with it. Refused when the task has no pause or no pause with that number. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    index: z.number().int().min(0).optional().describe("Which pause, from 0; every pause when left out"),
  }),
  handler: ({ row, index }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planUnsplit(s.sheet, s.derived, String(id), index, splitRowName(String(id))), String(id));
  },
});

register({
  name: "row.setSplit",
  title: "Change a pause's length…",
  summary: "Make one pause in a split task longer or shorter",
  description:
    "Set how long one pause in a split task lasts: `days` days (at least 1 — remove the split to close it), in the task's days. `index` is which pause, counting from 0 in the order they fall. The finish and what follows the task move by the difference. Dragging a later piece of a split bar does the same. One undo step. `row` defaults to the selected row.",
  kind: "mutate",
  params: z.object({
    row: z.string().min(1).optional().describe("The row id; defaults to the selected row"),
    index: z.number().int().min(0).describe("Which pause, from 0"),
    days: z.number().int().min(1).describe("The pause's new length, in the task's days"),
  }),
  handler: ({ row, index, days }) => {
    const id = row ?? (store().selection.rowId as string | null);
    if (!id) return { error: "Select a task first." };
    const s = store();
    return applySplitPlan(planSplitDays(s.sheet, s.derived, String(id), index, days, splitRowName(String(id))), String(id));
  },
});

// ---------------------------------------------------------------------------
// The Gantt bar menu's verbs — link, unlink, nudge (2026-10-03).
//
// ⚠ Invariant 9: the bar menu's *Link to…* and *Unlink*, and the timeline's
// Alt+Shift+←/→, are each a registered action first, so the palette and an agent
// reach exactly what the right-click does. The RULES are not here:
// `model/linkEdit.ts` owns what a link may be (the drag asks it too), and a nudge
// is the drag's own move — `model/barNudgeSurface.ts` says why it is a seam.
// ---------------------------------------------------------------------------

/** A link write, applied as ONE commit — or the reason it was refused, in words. */
function applyLinkWrite(w: ReturnType<typeof addLinkWrite>): { error: string } | null {
  if ("error" in w) return w;
  const before = store().sheet;
  store().setCell(w.rowId as RowId, w.columnId as ColumnId, w.value as never);
  // ⚠ Measured: `setCell` leaves a LOCKED row alone and returns the same sheet. Reporting a link
  // that was never written would be a lie the person only finds when the schedule disagrees.
  if (store().sheet === before) return { error: "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to change its links." };
  return null;
}

register({
  name: "row.link",
  title: "Link two rows…",
  summary: "Make one row depend on another, finish-to-start unless you say otherwise",
  description:
    "Add a dependency: `to` depends on `from` (from is the predecessor). Type defaults to FS and lag to 0 days. Refused, with the reason, when it would link a row to itself, touch a summary (a summary's dates come from its children, so logic on it is ignored), duplicate an existing link between the two, or make a loop. One undo step. The Gantt's link drag and its bar menu's Link to… apply the same rule.",
  kind: "mutate",
  params: z.object({
    from: z.string().min(1).describe("The predecessor's row id"),
    to: z.string().min(1).describe("The successor's row id — the row that gains the predecessor"),
    type: z.enum(RELATIONSHIP_TYPES).default("FS"),
    lagDays: z.number().int().default(0).describe("Lag in working days; negative is a lead"),
  }),
  handler: ({ from, to, type, lagDays }) => {
    const refused = applyLinkWrite(addLinkWrite(store().sheet, from, to, type, lagDays));
    if (refused) return refused;
    return { linked: true, from, to, type, lagDays };
  },
});

register({
  name: "row.unlink",
  title: "Remove a link…",
  summary: "Remove the dependency between two rows",
  description:
    "Remove the dependency `from` → `to` (from is the predecessor), whatever its type and lag. Refused when the two are not linked. One undo step. The Gantt bar menu's Unlink lists a row's links both ways and calls this.",
  kind: "mutate",
  params: z.object({
    from: z.string().min(1).describe("The predecessor's row id"),
    to: z.string().min(1).describe("The successor's row id"),
  }),
  handler: ({ from, to }) => {
    const refused = applyLinkWrite(removeLinkWrite(store().sheet, from, to));
    if (refused) return refused;
    return { unlinked: true, from, to };
  },
});

register({
  name: "row.nudge",
  title: "Move a bar by days…",
  summary: "Move the selected bar earlier or later by whole days, exactly as dragging it would",
  description:
    "Move a row's bar by `days` (negative is earlier) through the SAME rules as dragging it on the Gantt: an unstarted auto-scheduled row gains a start-no-earlier-than constraint (or the drag constraint the settings choose) and what follows it moves by logic; a manual row's start moves; a started row moves its actual start and a finished row both actuals; a move earlier stops at the earliest date its logic allows, and an actual date stops at the data date (today without one) — the result says which. A summary is refused. One undo step, and the app shows a notice with Undo. `rowId` defaults to the selected row; with no `rowId` and several rows selected, every selected row moves together, as `rows.move` does.",
  kind: "mutate",
  params: z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole days; negative moves earlier"),
    rowId: z.string().optional().describe("Defaults to the selected row"),
  }),
  handler: ({ days, rowId }) => {
    // ⚠ Several rows selected and none named: the whole selection moves — the menu's *Move a day
    // later* means the bars you have selected, as the timeline's key does.
    if (!rowId) {
      const selected = selectedRowRange();
      if (selected.length > 1) return movedResult(moveBars(selected, days), selected);
    }
    const id = rowId ?? store().selection.rowId;
    if (!id) return { error: "Select a row first." };
    const out = nudgeBar(String(id), days);
    // ⚠ A stopped move that still wrote something is NOT an error — it moved, as far as it could.
    // ⚠⚠ A refusal the app's notice has ALREADY said is returned as `said`, not `error`: the menu
    // bar and the palette print an `error` as well, and the reason appeared twice (2026-10-03). An
    // agent reads `moved: false` and `said` all the same.
    if (out.moved) return { moved: true, row: id, said: out.text };
    return out.shown ? { moved: false, row: id, said: out.text } : { moved: false, error: out.text };
  },
});

/** A several-row move's outcome as an action result — the same `said`/`error` split `row.nudge` makes. */
function movedResult(out: ReturnType<typeof moveBars>, rows: readonly string[]) {
  if (out.moved) return { moved: true, rows: [...rows], said: out.text };
  return out.shown ? { moved: false, rows: [...rows], said: out.text } : { moved: false, error: out.text };
}

register({
  name: "rows.move",
  title: "Move several bars by days…",
  summary: "Move every selected bar earlier or later by the same whole days, as dragging them together would",
  description:
    "Move several rows' bars by the same `days` (negative is earlier) in one step, each by the rule that fits it — the same rules as dragging one bar: an unstarted auto-scheduled row gains a start-no-earlier-than constraint (or the drag constraint the settings choose) and what follows it moves by logic; a manual row's start moves; a started row moves its actual start and a finished row both actuals. Each row stops at its own limit — a move earlier at the earliest date its logic allows, an actual date at the data date (today without one). Summaries and locked rows are skipped. One undo step for all of them, and one notice that says how many moved and which stopped or were skipped, and why. `rows` defaults to the selected rows; one row behaves exactly as `row.nudge`.",
  kind: "mutate",
  params: z.object({
    days: z
      .number()
      .int()
      .refine((d) => d !== 0, "Give a non-zero number of days.")
      .describe("Whole days; negative moves earlier"),
    rows: z.array(z.string().min(1)).optional().describe("Row ids to move; defaults to the selected rows"),
  }),
  handler: ({ days, rows }) => {
    const ids = rows ?? selectedRowRange();
    if (ids.length === 0) return { error: "Select the rows to move first." };
    return movedResult(moveBars(ids, days), ids);
  },
});

// ---------------------------------------------------------------------------
// Link selected / Unlink selected — the several-row link verbs (2026-10-07).
//
// ⚠ The RULES are `model/linkChain.ts`'s (summaries left out, pairs already linked skipped, a loop
// refuses the whole chain, a locked successor skipped). Here: which rows (the selection in the order
// it is SHOWN — `store/displayOrder.ts`), ONE `setCells` so one undo step, and ONE notice with Undo.
// ⚠ The notice is the action's, so the Schedule menu, the bar and row menus, the chords, the palette
// and an agent all produce the same single sentence; `ui/resultSentence.ts` stays quiet on `said`.
// A refusal is returned as `error` and shown by whichever door asked.
// ---------------------------------------------------------------------------

import { planLinkChain, planUnlinkAmong } from "../model/linkChain";
import { selectedInDisplayOrder } from "../store/displayOrder";

/** The selected rows in the order the schedule shows them — the sheet's order with nothing on screen. */
function selectedShown(): string[] {
  const { selection, sheet } = store();
  return selectedInDisplayOrder(selection, sheet);
}

/** One `setCells` (one undo step), then the one notice — with Undo while it would undo this. */
function commitLinkPlan(writes: { rowId: string; columnId: string; value: string[] }[], text: string): void {
  store().setCells(writes as never);
  useNoticeStore.getState().show(text, { tone: "info", undoAfter: store().sheet });
}

register({
  name: "rows.link",
  title: "Link selected tasks",
  summary: "Chain the selected tasks one after another, finish-to-start, in the order shown",
  description:
    "Link the selected tasks into a chain in the order the schedule shows them, top to bottom — not the order they were clicked: each task becomes the predecessor of the next (A then B then C). Type defaults to FS (finish-to-start) and lag to 0 working days. Summary rows are left out of the chain, because a summary's dates come from its tasks and the schedule ignores links on one. A neighbouring pair that is already linked, by any type, is left as it is and counted. A locked task is skipped and named. If any new link would make a loop, nothing is linked and the reason names the two tasks. Refused when fewer than two tasks are selected. One undo step for every link, and one notice saying how many were linked. `rows` (row ids, in the order to chain them) defaults to the selected rows as shown. `Mod+L`.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids to chain, in order; defaults to the selected rows as shown"),
    type: z.enum(RELATIONSHIP_TYPES).default("FS").describe("The relationship type of every link; FS unless you say otherwise"),
    lagDays: z.number().int().default(0).describe("Lag on every link in working days; negative is a lead"),
  }),
  handler: ({ rows, type, lagDays }) => {
    const plan = planLinkChain(store().sheet, rows ?? selectedShown(), type, lagDays);
    if ("error" in plan) return plan;
    commitLinkPlan(plan.writes, plan.text);
    return {
      linked: plan.linked.length,
      tasks: plan.tasks,
      links: plan.linked,
      alreadyLinked: plan.alreadyLinked,
      summariesLeftOut: plan.summaries,
      lockedSkipped: plan.locked.map((p) => p.to),
      type,
      lagDays,
      said: plan.text,
    };
  },
});

register({
  name: "rows.unlink",
  title: "Unlink selected tasks",
  summary: "Remove every link between the selected tasks, keeping their links to other tasks",
  description:
    "Remove every link BETWEEN the selected tasks, in either direction and of any type or lag — whether or not the two are next to each other. Links from a selected task to a task outside the selection, or from outside into it, are kept. A link into a locked task is kept and named. Refused when fewer than two tasks are selected, or when none of them are linked to each other. One undo step, and one notice saying how many links were removed. `rows` (row ids) defaults to the selected rows as shown. `Mod+Shift+U`.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string().min(1)).optional().describe("Row ids whose links to each other are removed; defaults to the selected rows as shown"),
  }),
  handler: ({ rows }) => {
    const plan = planUnlinkAmong(store().sheet, rows ?? selectedShown());
    if ("error" in plan) return plan;
    commitLinkPlan(plan.writes, plan.text);
    return { unlinked: plan.unlinked.length, links: plan.unlinked, lockedKept: plan.locked, said: plan.text };
  },
});

// ---------------------------------------------------------------------------
// Comments — spec.md §13.1
//
// ⚠⚠ **§13.1's SHEET-LEVEL conversation was reachable by nothing.** The clause
// is "threaded, per row, **and** a sheet-level conversation", `CommentSchema`
// says outright that `rowId: null` "is a real value here, not 'unset'" and
// "must not be reachable only by omitting a field" — and `threadRoots(comments,
// null)` was never called. `RowComments` returns early without a selected row
// and always passes a real id. The model supported it, the store supported it,
// and no surface reached it.
//
// ⚠ Zero comment actions existed either, so it was not an agent's to reach.
// Invariant 9 again, on a capability the model documents in its own schema.
// ---------------------------------------------------------------------------

register({
  name: "comment.list",
  title: "Read comments",
  summary: "Read a row's conversation, or the sheet-level one",
  description:
    "The comment threads. Give `rowId` for one row's conversation; omit it for the SHEET-level conversation, which is a distinct thread rather than 'all comments'. ⚠ Pass `all: true` for every thread on the schedule. ⚠ Resolved threads are returned and marked, never hidden — they are kept, collapsed.",
  kind: "read",
  params: z.object({
    rowId: z.string().optional(),
    all: z.boolean().optional().describe("Every thread, row-level and sheet-level."),
  }),
  handler: ({ rowId, all }) => {
    const comments = useCommentsStore.getState().comments;
    const roots = all
      ? comments.filter((c) => c.parentId === null).sort((a, b) => a.at - b.at)
      : threadRoots(comments, rowId ?? null);
    return {
      // ⚠ Says WHICH thread was read, so an omitted `rowId` cannot be mistaken
      // for "everything" by a caller that expected it to mean that.
      scope: all ? "all" : rowId ? `row ${rowId}` : "the sheet-level conversation",
      threads: roots.map((root) => ({
        id: root.id,
        rowId: root.rowId,
        author: root.author,
        at: root.at,
        body: root.deletedAt ? null : root.body,
        deleted: root.deletedAt !== null,
        // ⚠ `isResolved`, not the expression: §13.1's rule is "a thread is
        // resolved when its ROOT is, not when every reply is", and the inline
        // version was right only because this variable happens to be named
        // `root`. The rule and its reason live in `model/comment.ts`.
        resolved: isResolved(root),
        resolvedBy: root.resolvedBy,
        replies: repliesTo(comments, root.id).map((r) => ({
          id: r.id,
          author: r.author,
          at: r.at,
          body: r.deletedAt ? null : r.body,
          deleted: r.deletedAt !== null,
        })),
      })),
    };
  },
});

register({
  name: "comment.add",
  title: "Post a comment",
  summary: "Post a comment on a row or on the sheet, optionally as a reply",
  description:
    "Add a comment. Give `rowId` to comment on a row, or omit it for the sheet-level conversation. `parentId` makes it a reply. ⚠⚠ An @mention GRANTS the mentioned person sight of that row — recorded, attributed and revocable, and it appears wherever permissions are listed. ⚠ A commenter cannot mention somebody into a row they cannot see themselves. ⚠ `at` is supplied, never read from a clock, so the model stays reproducible.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().nullable().optional(),
    parentId: z.string().nullable().optional(),
    body: z.string().min(1),
    at: z.number().int().nonnegative().describe("Epoch ms. ⚠ Supplied, never Date.now()."),
    author: z.string().optional().describe("Defaults to the configured identity."),
  }),
  handler: ({ rowId, parentId, body, at, author }) => {
    const actor = author ?? useSettingsStore.getState().settings.collab.identity;
    /**
     * ⚠ Refused rather than posted anonymously. `RowComments` makes the same
     * choice and says why: acting as an empty string would make every
     * unidentified person the same author and able to edit each other's
     * comments — and §13.1's mention grants are attributed to the commenter.
     */
    if (!actor) {
      return { posted: false, reason: "No identity is set, and a comment must be attributable." };
    }

    const target = rowId ?? null;
    if (target !== null && !store().sheet.rows.some((r) => r.id === target)) {
      return { posted: false, reason: `No row ${target} on this sheet.` };
    }

    const created = useCommentsStore.getState().add({
      rowId: target,
      parentId: parentId ?? null,
      author: actor,
      body,
      at,
      // ⚠ Handed over rather than reached for: `commentsStore` reading
      // `store/sheetStore` for this one id was half of §5's last layer cycle,
      // and this is the surface that legitimately holds both.
      sheetId: String(store().sheet.id),
    });
    return {
      posted: true,
      id: created.id,
      // ⚠ Echoed so a caller that omitted `rowId` can see it landed on the
      // sheet-level thread rather than silently on a row.
      scope: target === null ? "the sheet-level conversation" : `row ${target}`,
    };
  },
});

register({
  name: "comment.resolve",
  title: "Resolve or reopen a thread",
  summary: "Resolve a thread or reopen it",
  description:
    "Resolve or unresolve a comment thread. ⚠ A thread is resolved when its ROOT is, not when every reply is — resolving a reply is meaningless and is refused. ⚠ Resolved threads are RETAINED and collapsed, never deleted.",
  kind: "mutate",
  params: z.object({
    id: z.string().min(1),
    resolved: z.boolean().default(true),
    at: z.number().int().nonnegative(),
    actor: z.string().optional(),
  }),
  handler: ({ id, resolved, at, actor }) => {
    const who = actor ?? useSettingsStore.getState().settings.collab.identity;
    if (!who) return { resolved: false, reason: "No identity is set." };

    const comment = useCommentsStore.getState().comments.find((c) => c.id === id);
    if (!comment) return { resolved: false, reason: `No comment with id ${id}.` };
    // ⚠ `model/comment.ts` states the rule; enforcing it here keeps an agent
    // from creating a state the UI has no way to render.
    if (comment.parentId !== null) {
      return { resolved: false, reason: "Resolve the thread's root, not a reply." };
    }

    useCommentsStore.getState().resolve(id, who, resolved, at);
    return { resolved: true, id, nowResolved: resolved };
  },
});

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

register({
  name: "view.filter",
  title: "Filter rows…",
  summary: "Free-text filter across every column",
  description:
    "Free-text filter across every column. Matches keep their ancestors and descendants as greyed context, which are never counted.",
  kind: "mutate",
  params: z.object({ search: z.string() }),
  handler: ({ search }) => {
    store().setSearch(search);
    return { search };
  },
});

/**
 * §3.4's "show every row again" — `keymap.md`'s `Ctrl`/`Cmd`+`Shift`+`X`.
 *
 * ⚠⚠ **This was a PARTIAL VERB and shipped as one.** The handler was
 * `setSearch("")` and nothing else, while the title said "Clear filter" and the
 * description promised every row back. §3.4 specifies TWO things that hide a
 * row and says they compose — "a saved filter narrows the sheet, then search
 * narrows that" — so a sheet with a filter applied stayed filtered and the
 * action reported success.
 *
 * ⚠⚠ **Two doors, and they were exact MIRRORS.** `ViewsPanel.tsx`'s button
 * (aria-label "Clear the filter") calls `setFilter(undefined)` and leaves the
 * search; this cleared the search and left the filter. Neither cleared both, and
 * a person with both active had to find both controls — while the two controls
 * carried near-identical labels. Ruled 2026-08-22: this one clears everything
 * that hides a row.
 *
 * ⚠ The panel's button KEEPS its narrow behaviour, deliberately. Its label names
 * the filter specifically and it sits inside the filter editor beside the
 * conditions it removes; clearing a search box from in there would be a side
 * effect nobody asked for. **Different verbs, now with different names** — the
 * confusion was the labels, not the scopes.
 *
 * ⚠ `Toolbar.tsx` has held the correct definition of "is anything filtering"
 * all along (`search || filter.conditions.length`), which is the definition
 * used here.
 */
/**
 * `keymap.md`'s **Toggle filter** (`Ctrl`/`Cmd`+`Shift`+`L`) — §3.4's filter,
 * set aside and put back.
 *
 * ⚠⚠ **Distinct from `view.clearFilter`, and `keymap.md` is what settles it**:
 * the two chords sit on ADJACENT ROWS of the same table, one of them clears, so
 * this one cannot. The desktop spreadsheets' `Ctrl+Shift+L` means the same — turn filtering off
 * without losing the criteria. §3.4 names no toggle verb, so the neighbouring
 * row is the evidence rather than a preference of mine.
 *
 * ⚠ **A toggle needs a VERB, which is why the chord waited.** `Binding` carries
 * fixed arguments, so a chord can say "filter: X" but never "the other one" —
 * the alternation has to live in the action. That was `UNWIRED`'s reason and it
 * was true.
 *
 * ⚠ The SEARCH is untouched: it is visible in a box the person can empty
 * themselves, and blanking an input nobody asked to change is the side effect
 * `ViewsPanel`'s narrow Clear button also refuses.
 */
register({
  name: "view.toggleFilter",
  title: "Toggle filter",
  summary: "Set the saved filter aside without losing it, or put it back",
  description:
    "Set the saved filter aside without losing it, or put it back. \u26a0 Distinct from `view.clearFilter`, which discards BOTH the filter and the search: this one is reversible and touches neither the search nor the conditions. \u26a0 Reports `suspended`, `restored` or `nothing`, so a caller can tell an unfiltered sheet from a call that did not land.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const outcome = store().toggleFilter();
    return { outcome, filtering: isFiltering(store().view) };
  },
});

/**
 * §5.1's **on-demand baseline comparison** — "any other baseline can be compared
 * against on demand **without changing the primary**".
 *
 * ⚠⚠ **`Schedule ▸ Baselines ▸ Compare against…` OFFERED this and dispatched
 * `schedule.setPrimaryBaseline` instead**, found 2026-08-22 by the menu-label
 * sweep: a permanent change in answer to a request to look. This is the verb
 * that label was describing, and the menu now points at it.
 *
 * ⚠ **Scoped by §5.1's own sentence**: "variance columns and Gantt baseline bars
 * reference it". Earned value, the quality check and baseline alerts keep the
 * PRIMARY — they are statements about the contract, not about what you are
 * currently looking at.
 *
 * ⚠ Not undoable: it changes how the sheet is LOOKED at and touches no cell
 * (§3.4), so it does not belong on the same stack as a data edit.
 */
register({
  name: "view.compareBaseline",
  title: "Compare against a baseline",
  summary: "Read the variance columns and the baseline bars against another baseline, without changing the primary",
  description:
    "Read the variance columns and the Gantt's baseline bars against ANOTHER baseline, without changing the primary. \u26a0 The primary is the contractual baseline and is untouched; pass null to go back to it. \u26a0 A baseline named here that does not exist leaves the primary in place rather than blanking every variance column.",
  kind: "mutate",
  params: z.object({
    baseline: z.string().nullable().describe("A baseline id or name, or null to compare against the primary again."),
  }),
  handler: ({ baseline }) => {
    const s = store();
    if (baseline === null) {
      s.setCompareBaseline(null);
      return { comparing: null };
    }
    // ⚠ A sheet with none says so, rather than leaving the caller to wonder whether it misspelled one.
    const none = idleReason("view.compareBaseline", { baseline });
    if (none) return { error: `No baseline: ${baseline}. This sheet has none yet — ${none}` };
    const found =
      s.sheet.baselines.find((b) => b.id === baseline) ??
      s.sheet.baselines.find((b) => b.name === baseline);
    if (!found) return { error: `No baseline: ${baseline}` };
    s.setCompareBaseline(found.id);
    return { comparing: { id: found.id, name: found.name } };
  },
});

register({
  name: "view.clearFilter",
  title: "Clear all filters",
  summary: "Show every row again, clearing the search box, the saved filter's conditions and Show only critical",
  description:
    "Show every row again. Clears EVERY thing that hides a row: the free-text search, the saved filter's conditions and Show only critical. \u26a0 They are separate and they compose, so clearing one is not 'show every row again' — which is what this action promised while doing exactly that. ⚠ With nothing to clear it changes nothing and says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const idle = idleReason("view.clearFilter");
    const before = {
      search: store().view.search,
      conditions: store().view.filter?.conditions.length ?? 0,
      criticalOnly: store().view.criticalOnly,
    };
    store().setSearch("");
    store().setFilter(undefined);
    // ⚠ "Show only critical" is the third hider `isFiltering` counts, so "every row again" clears it too.
    store().setCriticalOnly(false);
    // ⚠ Reports what it cleared rather than null: an agent calling this on an
    // unfiltered sheet should be able to tell "nothing was hiding rows" from
    // "the call did nothing", and invariant 8 is to report rather than stay
    // silent. ⚠ `changed: false` + `note` is the shape every "nothing to clear"
    // answer takes, so a person reads the sentence the greyed menu item shows.
    return {
      clearedSearch: before.search.length > 0,
      clearedConditions: before.conditions,
      clearedCriticalOnly: before.criticalOnly,
      ...(idle ? { changed: false, note: idle } : {}),
    };
  },
});

register({
  name: "view.groupBy",
  title: "Group rows by…",
  summary: "Group rows by one or more columns, with a count and totals on each group header",
  description:
    "Group by a dropdown, contact, symbol or date column — or by several, nesting one level inside the next, outermost first — with a count and per-group aggregates on each group header. Grouping REPLACES the hierarchy in the display — rows flatten under their group — but moves nothing: clearing it restores the tree. Refuses a column type that cannot be grouped by.",
  kind: "mutate",
  /**
   * ⚠ A column NAME or id. Ids are opaque (invariant 7), so a menu prompt or an
   * agent asking for "Trade" is the realistic call; requiring `col_…` would make
   * this reachable only from a picker that already knows the id.
   */
  /**
   * ⚠ ONE parameter that takes one column or several, rather than a `column` and
   * a `columns` beside it. Two params meaning the same thing is two orders of
   * precedence to get wrong, and the caller that passes both would be answered
   * by whichever branch happened to be written first.
   */
  params: z.object({
    column: z
      .union([z.string(), z.array(z.string()).min(1)])
      .describe("A column name or id — or several, outermost first, to nest the grouping."),
  }),
  handler: ({ column: wanted }) => {
    const columns = store().sheet.columns;
    const asked = Array.isArray(wanted) ? wanted : [wanted];
    const resolved: Column[] = [];
    for (const one of asked) {
      const needle = one.trim().toLowerCase();
      const column =
        columns.find((c) => c.id === one) ??
        columns.find((c) => c.name.toLowerCase() === needle);
      if (!column) {
        return {
          error: `No column "${one}". Groupable columns: ${
            columns.filter(isGroupable).map((c) => c.name).join(", ") || "none on this sheet"
          }.`,
        };
      }
      // Reported, not silently ignored — an agent that groups by a text column
      // should be told why nothing happened rather than reading back an
      // ungrouped sheet and guessing.
      if (!isGroupable(column)) {
        return {
          error: `"${column.name}" is a ${column.type} column. Grouping is by dropdown, contact, symbol or date only.`,
        };
      }
      resolved.push(column);
    }
    /*
     * ⚠⚠ REFUSED whole rather than de-duplicated quietly. The store drops a
     * repeat because a view arriving from a file has to render as something, but
     * an agent that asked for "Trade then Trade" has made a mistake, and a
     * silently shorter answer than the one requested is how a caller learns the
     * wrong lesson about what it just did.
     */
    const dup = resolved.find((c, i) => resolved.findIndex((o) => o.id === c.id) !== i);
    if (dup) {
      return { error: `"${dup.name}" is named twice. Each level groups by a different column.` };
    }
    store().setGroupBy(resolved.map((c) => c.id));
    return {
      columnIds: resolved.map((c) => c.id),
      names: resolved.map((c) => c.name),
      // ⚠ Kept singular-shaped for the common case so a caller reading `name`
      // back from a one-level group still finds it.
      columnId: resolved[0].id,
      name: resolved[0].name,
    };
  },
});

register({
  name: "view.collapseToLevel",
  title: "Collapse to outline level",
  summary: "Collapse to an outline depth, so a long programme reads as its summary bars",
  description:
    "Show outline depths 0 \u2026 N\u22121 and collapse everything at or below N\u22121, so a 400-row programme reads as its summary bars. \u26a0 The SAME definition applies when plotting (`model/row.ts`), so the view and the page cannot disagree about what \"level 2\" means. \u26a0 Not undoable: it changes how the sheet is LOOKED at and touches no cell, so it does not belong on the same stack as a data edit. Pass level 0 or omit to expand everything. ⚠ A level that would fold or unfold nothing (already there, or no row nested that deep) says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: z.object({
    level: z.number().int().min(0).max(20).describe("Outline level. 1 is the top level alone; 0 expands everything."),
  }),
  handler: ({ level }) => {
    const s = store();
    const idle = idleReason("view.collapseToLevel", { level });
    // ⚠ Level 0 EXPANDS rather than collapsing to nothing — an explicit way back
    // out, since the menu's five items only ever go further in.
    const collapsed = level <= 0 ? new Set<string>() : collapsedForLevel(s.sheet.rows, level);
    s.setCollapsed(collapsed as never);
    return { level, collapsed: collapsed.size, rows: s.sheet.rows.length, ...(idle ? { changed: false, note: idle } : {}) };
  },
});

/**
 * §3.4's flatten toggle — "matches keep their ancestors and descendants as
 * greyed context, so context is never lost. **A toggle flattens instead.**"
 *
 * ⚠⚠ **It had no registered capability, which is the SORT defect one drawer
 * over.** `sortAction.test.ts` records that one in as many words: sorting worked
 * and the only way to do it was to click a grid header, so a person could and an
 * agent could not (invariant 9). Flatten was the same — `Toolbar.tsx`'s toggle
 * was the only writer, and an agent could reach the state only by APPLYING a
 * saved view somebody else had already flattened.
 *
 * ⚠ Found by the partial-verb pass, from the other end: `view.clearGroupBy`
 * promises to "restore the hierarchy in the display", which made flatten worth
 * checking. That turned out fine — see below — and this turned up instead.
 *
 * ⚠⚠ **Flatten only bites WHILE FILTERING** (`arrange.ts`: `if (filtering &&
 * opts.flatten)`), and the result says so. Without that an agent sets it on an
 * unfiltered sheet, sees the hierarchy unchanged, and reports the action broken.
 * That is also why `view.clearGroupBy` is NOT a partial verb: clearing the
 * grouping restores the tree whatever flatten says, because flatten is inert
 * unless a filter is narrowing the sheet.
 *
 * ⚠ View state, so not undoable — the rule every `view.*` action here follows.
 */
register({
  name: "view.flatten",
  title: "Flatten filtered rows",
  summary: "Show filter matches as a flat list instead of keeping their parents and children on screen as context",
  description:
    "Show filter matches as a flat list instead of keeping their ancestors and descendants on screen as greyed context. \u26a0\u26a0 This only has a VISIBLE effect while something is filtering: on an unfiltered sheet the setting is stored and the hierarchy is unchanged, which is why the result reports whether it is currently biting. \u26a0 Saved into a named view like the rest of the way you are looking at the sheet.",
  kind: "mutate",
  params: z.object({
    flatten: z.boolean().describe("true to flatten matches, false to keep greyed context rows"),
  }),
  handler: ({ flatten }) => {
    const s = store();
    s.setFlatten(flatten);
    const view = store().view;
    // ⚠ Invariant 8 — report rather than let it look like nothing happened.
    // ⚠ `isFiltering` is §3.4's rule, shared with the toolbar and the grid. This
    // line was a hand-written third copy when it was first added, an hour after
    // the same duplication caused `view.clearFilter` to ship a partial verb.
    const filtering = isFiltering(view);
    return { flatten: view.flatten, filtering, visibleEffect: filtering };
  },
});

register({
  name: "view.clearGroupBy",
  title: "Clear grouping",
  summary: "Restore the hierarchy on screen. No row is moved either way",
  description:
    "Restore the hierarchy in the display. No row is moved either way. ⚠ With nothing to clear it changes nothing and says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const idle = idleReason("view.clearGroupBy");
    store().setGroupBy([]);
    // ⚠ Nothing to clear is SAID, not returned as the same `null` a real clear returns.
    return idle ? { changed: false, note: idle } : null;
  },
});

/**
 * §2.2's column-type conversion — `Data ▸ Column type ▸ …`, seven items naming
 * `column.type.<t>`, none registered.
 *
 * ⚠⚠ **GUARDED, and it is the only one of the audit's gaps that needed to be.**
 * Sorting and constraints are reversible views of the same data; a conversion
 * DESTROYS cells — text → number turns "Phase 1" into nothing — and `plan.md`
 * invariant 4 is about exactly this. Called normally it applies nothing and
 * returns what would happen; `apply: true` accepts it. The shape is
 * `schedule.setDataDate`'s, deliberately: this repo already decided how a
 * destructive bulk operation should behave and a second answer would be a
 * second thing to learn.
 *
 * ⚠ **`needsConfirmation` maps onto the two-step flow rather than adding a
 * third.** §2.2 says "a conversion that would empty cells requires a second
 * confirmation", and `apply: true` IS that second confirmation — the preview is
 * the first. Inventing another gate would mean a rule the panel and the action
 * disagreed about.
 *
 * ⚠ Defaults to the SELECTED column so the menu needs no prompt, and takes a
 * name or id so an agent is not forced through a picker that already knows the
 * id (`view.sort`'s reason, invariant 7).
 *
 * ⚠ A SYSTEM column cannot be retyped while the schedule is on (§2.3) — the
 * store refuses silently, so this refuses loudly instead. A caller told nothing
 * would read back an unchanged column and guess.
 */
register({
  name: "column.insert",
  title: "Add a column",
  summary: "Add a column to this sheet",
  description:
    "Add a column to this sheet. ⚠⚠ Until 2026-08-20 NOTHING in this product added one: a sheet's shape was fixed when it was created unless you imported one, and `Insert ▸ Column…` was greyed for exactly that reason. Only AUTHORED types may be created — a derived type (`formula`, `createdAt`, the counts, the quantity) is owned by the engine or by Build, and `predecessors`, `resourceAssignment` and `linkToSheet` are system singletons or cross-sheet. ⚠ Placed with `after` or `before`; inserted inside the frozen block, the freeze grows by one so every column that was frozen stays frozen, and the result says so.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe("The column heading"),
    type: z.enum(CREATABLE_COLUMN_TYPES as unknown as [string, ...string[]]).default("text"),
    after: z
      .string()
      .optional()
      .describe("Column id to place it after (to its right). Omit both this and `before` to put it last"),
    before: z
      .string()
      .optional()
      .describe(
        "Column id to place it before (to its left). Refused for the first column, which holds each row's name",
      ),
    symbolSet: z
      .enum(SYMBOL_SET_IDS)
      .optional()
      .describe(
        "For a symbol column only: which icon set it draws — ryg (red, yellow, green), rygb (and blue), " +
          "stars, effort (bars), flags or priority (arrows). Omitted, the traffic light.",
      ),
  }),
  handler: ({ name, type, after, before, symbolSet }) => {
    // ⚠ Refused rather than ignored: a set named for a text column is a caller
    // who meant a different type, and quietly dropping it would hide that.
    if (symbolSet && type !== "symbol") {
      return { error: `A symbol set applies to a symbol column, and this one is "${type}".` };
    }
    const s = store();
    // ⚠ One rule for where it lands — the header menu greys "Insert column left…" with the same sentence.
    const place = resolveInsertAfter(s.sheet.columns, { after, before });
    if ("error" in place) return { error: place.error };
    const frozenBefore = s.view.frozenColumnCount;
    const id = s.addColumn(name, type as ColumnType, place.after as ColumnId | null, { symbolSet });
    if (!id) return { error: `Refused: a column cannot be created as "${type}", or the name was blank.` };
    const sheet = store().sheet;
    const made = sheet.columns.find((c) => c.id === id);
    return {
      id,
      name,
      type,
      ...(type === "symbol" ? { symbolSet: made?.options.symbolSet } : {}),
      /** Invariant 8 — where it landed, because "added" does not say that. */
      index: sheet.columns.findIndex((c) => c.id === id),
      columns: sheet.columns.length,
      // Inserted inside the frozen block, the block grew to keep every frozen column frozen — said, not silent.
      ...(store().view.frozenColumnCount !== frozenBefore
        ? { frozenColumnCount: store().view.frozenColumnCount }
        : {}),
    };
  },
});

register({
  name: "column.convertType",
  title: "Change column type…",
  summary: "Change a column's type. It reports what the conversion would do before anything is written",
  description:
    "Convert a column to another type. ⚠ Called normally it applies NOTHING and returns what the conversion would do — how many cells convert cleanly, how many are stored differently from what was typed, and how many would be EMPTIED, with examples. Pass `apply: true` to accept that and carry it out. ⚠ Emptying is real data loss and is why this is a proposal: it requires a second confirmation, and accepting the preview is that confirmation.",
  kind: "mutate",
  guard: "proposal",
  params: z.object({
    to: z
      .enum(CREATABLE_COLUMN_TYPES as unknown as [string, ...string[]])
      .describe(
        "The type to convert to. Only types a person may AUTHOR — the conversion moves a " +
          "column between authored types and no further. A derived type (`formula`, `autoNumber`, " +
          "the counts, the `quantity`) is owned by the engine or by Build, and `predecessors`, " +
          "`resourceAssignment` and `linkToSheet` are system singletons or cross-sheet.",
      ),
    column: z.string().optional().describe("A column name or id. Defaults to the selected column"),
    apply: z
      .boolean()
      .optional()
      .describe("Accept the preview and convert. Omit to receive the preview only."),
  }),
  handler: ({ to, column: wanted, apply }) => {
    const s = store();
    const columns = s.sheet.columns;
    const needle = wanted?.trim().toLowerCase();
    const column = wanted
      ? (columns.find((c) => c.id === wanted) ?? columns.find((c) => c.name.toLowerCase() === needle))
      : columns.find((c) => c.id === s.selection.columnId);

    if (!column) {
      return {
        error: wanted
          ? `No column "${wanted}". This sheet has: ${columns.map((c) => c.name).join(", ")}.`
          : "Select a column first, or name one.",
      };
    }
    if (column.type === to) return { applied: false, unchanged: `${column.name} is already ${to}.` };
    /**
     * ⚠⚠ **The same refusal `column.insert` makes, and now at the same door.**
     * `insert` takes `z.enum(CREATABLE_COLUMN_TYPES)` and this took
     * `z.enum(COLUMN_TYPES)` — the full list — so a type nobody may CREATE could
     * still be arrived at by converting something else into it.
     *
     * ⚠ Found 2026-08-21 by asking whether a `quantity` column can exist in a
     * real sheet. It could, by this route, and the answer was a mess: the grid
     * reads a bound quantity out of `sheet.quantityBindings` and shows
     * `42.50 m3`, while `rowDetailFields` and the plot know nothing about
     * quantities, so the same cell exported and printed BLANK. A value on screen
     * and absent from the deliverable is the worst shape this product has.
     *
     * ⚠⚠ **The refusal was a HANDLER branch until 2026-08-23, while the SCHEMA
     * went on advertising all 22 types.** The behaviour was right and the
     * published surface was wrong: `manifest()` is what an agent reads to decide
     * what to ask for, so this action invited twelve requests it would refuse.
     * The check is the `to` enum above now — derived from the same
     * `CREATABLE_COLUMN_TYPES` the handler used, so the two doors still cannot
     * drift, and `dispatch` validates before any handler runs. The reason a type
     * is missing moved into `.describe()`, where it is read BEFORE the call
     * rather than returned after it.
     *
     * ⚠ No leftover guard here on purpose: re-checking `isCreatable` after zod
     * has already enforced it is a branch that cannot fire, and this codebase
     * treats one of those as worse than no guard at all.
     * ⚠⚠ **Deleting the branch makes the enum the ONLY thing holding the rule**,
     * so `convertTypeAction.test.ts` carries both halves: one asserts the
     * refusal arrives as `ok: false` from the SCHEMA, the other pins the
     * advertised enum against `column.insert`'s. Widening this enum fails both.
     *
     * ⚠ The MENU never offered these: it names seven authored types explicitly.
     * This was reachable by an agent and not by a person — invariant 9's
     * asymmetry running the wrong way, which this repo has fixed twice in the
     * other direction.
     */
    // ⚠ Loud. `convertColumnType` returns the sheet untouched for this case, so a
    // silent pass-through would report success and change nothing.
    if (column.system && s.sheet.scheduleEnabled) {
      return {
        error: `"${column.name}" is a system column and the schedule is on — its type stays fixed so the engine can read it.`,
      };
    }

    const preview = previewConversion(s.sheet.rows, column, { ...column, type: to });
    if (!apply) return { applied: false, column: column.name, from: column.type, to, ...preview };

    s.convertColumnType(column.id as never, to as never);
    return { applied: true, column: column.name, from: column.type, to, ...preview };
  },
});

/**
 * §3.4's sort — the last of the menu audit's invariant 9 gaps.
 *
 * ⚠⚠ **Sorting worked and had no registered capability.** `Data ▸ Sort…` named
 * `data.sort`, which was never registered, and the only way to sort was to click
 * a grid header — so a person could and an agent could not. The Toolbar even
 * reports "sorted · the sheet's own order is unchanged" about a state nothing
 * outside the grid could produce.
 *
 * ⚠ **`toggleSort` is the header's verb and is the wrong shape here** — asc →
 * desc → off is right for a click and useless to a caller that knows which
 * direction it wants, so this goes through `setSort`. Cycling a toggle the right
 * number of times to land on "desc" is not a capability.
 *
 * ⚠ ONE column, matching what the grid can express (`view.sort` holds at most
 * one entry). A multi-column sort is a real §3.4 idea and the grid has no way to
 * author or show it — offering it here would put a state on screen that nothing
 * could explain or undo through the header.
 */
register({
  name: "view.sort",
  title: "Sort by…",
  summary: "Sort the view by one column. The sheet's own row order is never touched",
  description:
    "Sort the view by one column. ⚠ A VIEW property, not a reorder: the sheet's own row order is never touched, so clearing restores it exactly — which is the deliberate break from a spreadsheet that sorts your data in place. Captured by a saved view.",
  kind: "mutate",
  /** A column NAME or id, for `view.groupBy`'s reason — ids are opaque (invariant 7). */
  params: z.object({
    column: z.string(),
    dir: z.enum(["asc", "desc"]).optional().describe("Ascending by default"),
  }),
  handler: ({ column: wanted, dir }) => {
    const columns = store().sheet.columns;
    const needle = wanted.trim().toLowerCase();
    const column =
      columns.find((c) => c.id === wanted) ??
      columns.find((c) => c.name.toLowerCase() === needle);
    if (!column) {
      return { error: `No column "${wanted}". This sheet has: ${columns.map((c) => c.name).join(", ")}.` };
    }
    store().setSort([{ columnId: column.id as never, dir: dir ?? "asc" }]);
    return { column: column.name, dir: dir ?? "asc" };
  },
});

register({
  name: "view.clearSort",
  title: "Clear sort",
  summary: "Return to the sheet's own row order. Nothing moves — only the way it was displayed",
  description:
    "Return to the sheet's own row order. Nothing moves either way — the order was never changed, only the way it was displayed. ⚠ With nothing to clear it changes nothing and says so: `changed: false` and a `note`.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const idle = idleReason("view.clearSort");
    store().setSort([]);
    return idle ? { changed: false, note: idle } : null;
  },
});

register({
  name: "view.linkMode",
  title: "Relationship lines",
  summary: "How much of the logic the Gantt draws: every link, the critical path, or just the selected row's chain",
  description:
    "How much of the logic the Gantt draws: 'all', 'critical' for the critical path only, 'chain' for just the selected row's driving chain both ways, or 'none'. ⚠ On a large schedule 'all' is the unusable setting — there are more links than bars — and the chain mode is the one that makes a 4,000-row schedule legible.",
  kind: "mutate",
  params: z.object({ mode: z.enum(LINK_MODES) }),
  handler: ({ mode }) => {
    store().setLinkMode(mode);
    return { mode };
  },
});

// ---------------------------------------------------------------------------
// §4.3 / §6.2 — critical path tools (2026-10-03)
// ---------------------------------------------------------------------------

/**
 * The critical rows, named, for a result line. ⚠ The engine's own flag — the threshold is the
 * project's (§4.3) — and summaries left out for the reason `engine/schedule/critical.ts` gives.
 */
function criticalSummary() {
  const { sheet, derived } = store();
  const match = criticalFilterMatch(derived);
  const nameCol = sheet.columns[0]?.id;
  const rows = sheet.rows.filter((r) => match(r.id));
  return { count: rows.length, rows: rows.slice(0, 25).map((r) => String((nameCol && r.cells[nameCol]) ?? "")) };
}

/**
 * "Highlight critical path" — §6.2's critical styling turned into a lens: the Gantt draws the
 * critical bars and the critical DRIVING links at full strength and mutes everything else.
 *
 * ⚠ MUTES, never hides. Hiding is "Show only critical", a filter with a banner and a count;
 * this is a way of looking at the whole programme, so every bar keeps its place and its row.
 * ⚠ View state, captured by a saved view like the link mode; not undoable.
 */
register({
  name: "view.highlightCritical",
  title: "Highlight critical path",
  summary: "Draw the critical bars and links strongly on the Gantt and mute everything else — nothing is hidden",
  description:
    "Draw the critical path strongly on the Gantt — critical bars, and the driving links between critical rows — and mute every other bar and link. Nothing is hidden or moved; to hide the rest use 'Show only critical'. Pass on: true or false, or nothing to toggle. Saved with a named view.",
  kind: "mutate",
  params: z.object({ on: z.boolean().optional().describe("true to highlight, false to stop; omitted toggles") }),
  handler: ({ on }) => {
    const next = on ?? !store().view.highlightCritical;
    store().setHighlightCritical(next);
    return next ? { highlighting: true, critical: criticalSummary().count } : { highlighting: false };
  },
});

/**
 * "Show only critical" — a FILTER (§3.4) on the engine's critical flag (§4.3).
 *
 * ⚠⚠ A filter in every respect, through `isFiltering`: the toolbar counts "N of M rows", summaries
 * above a critical row come back greyed and uncounted, and **Clear all filters clears it** — a
 * fourth hider that Clear all filters left behind would be the partial verb that action's own
 * history records. ⚠ AND'd with the search and the conditions, as they are with each other.
 */
register({
  name: "view.criticalOnly",
  title: "Show only critical",
  summary: "Filter the grid and the Gantt down to the critical tasks, their summaries kept greyed for context",
  description:
    "Filter the grid and the Gantt down to the critical tasks — total float at or below the project's critical threshold. A summary is never a match itself; it stays on screen, greyed and uncounted, above the critical work inside it. Combines with the search and the filter conditions, and Clear all filters clears it. Pass on: true or false, or nothing to toggle. Saved with a named view.",
  kind: "mutate",
  params: z.object({ on: z.boolean().optional().describe("true to filter, false to show every row again; omitted toggles") }),
  handler: ({ on }) => {
    const next = on ?? !store().view.criticalOnly;
    store().setCriticalOnly(next);
    if (!next) return { criticalOnly: false };
    const { count, rows } = criticalSummary();
    // ⚠ Invariant 8 — an empty result is SAID, not left as a blank grid to be read as a fault.
    return count === 0
      ? { criticalOnly: true, matched: 0, note: "No task is critical — every one has float above the critical threshold." }
      : { criticalOnly: true, matched: count, rows };
  },
});

/**
 * "Trace drivers" / "Trace successors" — the selected row's driving chain drawn on the Gantt,
 * everything else muted.
 *
 * ⚠⚠ ONE reader with "Why is this date?": `drivingPathBack` / `drivenForward` read the same
 * per-row driving predecessor the panel names, so the trace and the panel cannot disagree about
 * what drives what. ⚠ A mode over the view, never saved; `Esc` with the schedule in front clears it.
 * ⚠ The same row and direction again TOGGLES it off — the toolbar button is a switch.
 */
register({
  name: "view.trace",
  title: "Trace drivers",
  summary: "Highlight what drives the selected task back to the start, or everything it drives — the rest muted",
  description:
    "Highlight a task's driving chain on the Gantt and mute everything else. direction 'drivers' follows what drives the task back to the start of its chain — the same driving predecessors 'Why is this date?' names; 'successors' follows everything the task drives, every branch; 'off' clears the trace. Acts on the selected row unless row is given. Asking again for the row and direction already traced clears it, and Esc clears it too. Not saved with a view.",
  kind: "mutate",
  params: z.object({
    direction: z.enum(["drivers", "successors", "off"]).default("drivers"),
    row: z.string().optional().describe("A row id or name; defaults to the selected row"),
  }),
  handler: ({ direction, row }) => {
    const s = store();
    if (direction === "off") {
      const idle = idleReason("view.trace", { direction });
      s.setTrace(null);
      return idle ? { changed: false, note: idle } : { tracing: null };
    }
    const nameCol = s.sheet.columns[0]?.id;
    const needle = row?.trim().toLowerCase();
    const id = row
      ? (s.sheet.rows.find((r) => r.id === row) ?? s.sheet.rows.find((r) => String((nameCol && r.cells[nameCol]) ?? "").toLowerCase() === needle))?.id
      : s.selection.rowId;
    if (!id) return { error: row ? `No row "${row}".` : "Select a task first — the trace follows the selected row." };
    if (!s.derived?.tasks.has(id)) return { error: "That row has no computed dates, so it has no driving chain." };
    // The toggle: the same trace again is "stop tracing".
    if (s.view.trace?.rowId === id && s.view.trace.direction === direction) {
      s.setTrace(null);
      return { tracing: null };
    }
    s.setTrace({ rowId: id as RowId, direction });
    const label = (rid: string) => String((nameCol && s.sheet.rows.find((r) => r.id === rid)?.cells[nameCol]) ?? "");
    if (direction === "drivers") {
      const path = drivingPathBack(s.derived, id);
      return {
        tracing: "drivers",
        row: label(id),
        // Read as the chain reads: the start of it first, this task last.
        chain: path.map((h) => label(h.id)),
        ...(path.length === 1 ? { note: "Nothing drives this task — it starts as early as the project allows." } : {}),
      };
    }
    const fwd = drivenForward(s.derived, id);
    return {
      tracing: "successors",
      row: label(id),
      drives: fwd.rows.slice(1).map(label),
      ...(fwd.rows.length === 1 ? { note: "This task drives nothing — a slip here moves no other task." } : {}),
    };
  },
});

// ---------------------------------------------------------------------------
// §3.5 / §3.8 — conditional formatting rules
// ---------------------------------------------------------------------------

/** The rule a name or id refers to, or null. Names are what a person says. */
function findRule(ref: string) {
  const rules = store().sheet.formatRules;
  return rules.find((r) => r.id === ref) ?? rules.find((r) => r.name === ref) ?? null;
}

register({
  name: "rules.list",
  title: "List formatting rules",
  summary: "The formatting rules in order, with what each matches, what it paints and whether it is on",
  description:
    "The ordered rule list, with everything a rule must state about itself: its position (order IS the semantics — first match wins per property), whether it is enabled, which properties it sets, its live match count, and ⚠ any property it sets that NEVER wins on any row it matches — shadowed by an earlier rule or by a per-bar override. A rule matching nothing is reported by its count of 0 rather than as shadowed.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, derived } = store();
    const primaryBaseline = activeBaseline(sheet);
    const read = makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline);
    const rowIds = sheet.rows.map((r) => r.id);
    const counts = matchCounts(sheet.formatRules, rowIds, read);
    const shadow = shadowSources(
      sheet.formatRules,
      rowIds,
      read,
      sheet.columns.map((c) => c.id),
      sheet.barOverrides,
    );
    const nameOf = (id: string) =>
      id === OVERRIDE
        ? "a per-bar override"
        : id === UNSCOPED
          ? "nothing — its columns are not on this sheet"
          : (sheet.formatRules.find((r) => r.id === id)?.name ?? id);
    return {
      rules: sheet.formatRules.map((r, i) => ({
        position: i + 1,
        id: r.id,
        name: r.name,
        enabled: r.enabled,
        sets: Object.keys(r.format),
        // §3.5 — "scoped to the whole row or named columns".
        scope:
          r.columnIds.length === 0
            ? "whole row"
            : r.columnIds.map((id) => sheet.columns.find((c) => c.id === id)?.name ?? id),
        matches: counts.get(r.id) ?? 0,
        // §3.8 — not just THAT a property is dead, but which rule won it.
        shadowed: Object.fromEntries(
          [...(shadow.get(r.id) ?? [])].map(([prop, winner]) => [prop, nameOf(winner)]),
        ),
      })),
    };
  },
});

register({
  name: "rules.add",
  title: "Add a formatting rule",
  summary: "Add a formatting rule. It starts with no conditions, which matches every row",
  description:
    "Append a rule. It starts with no conditions, which MATCHES EVERY ROW — that is how a whole sheet is painted, and a rule that matched nothing would be indistinguishable from a broken one.",
  kind: "mutate",
  params: z.object({ name: z.string().optional() }),
  handler: ({ name }) => {
    const id = store().addRule();
    if (name) store().updateRule(id, { name });
    return { added: id, position: store().sheet.formatRules.length };
  },
});

register({
  name: "rules.duplicate",
  title: "Duplicate a rule",
  summary: "Copy a rule by name or id",
  description:
    "Copy a rule by name or id. ⚠ The copy lands directly BELOW its original and arrives DISABLED: order is the semantics, so a copy appended to the bottom would be shadowed by the rule it came from, and two identical enabled rules change nothing while looking like they should.",
  kind: "mutate",
  params: z.object({ rule: z.string() }),
  handler: ({ rule }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const id = store().duplicateRule(found.id);
    return { duplicated: found.name, id, enabled: false };
  },
});

/**
 * ⚠ **Invariant 9's gap, found 2026-07-29.** The Rules panel writes four things
 * to a rule — `name`, `condition`, `format` and `enabled` — and only the last
 * had an action. So `rules.add` produced a rule that matches every row and does
 * NOTHING, and no agent, keybinding, palette entry or automation could give it a
 * condition, a colour or a name. "A feature that ships as a click handler is a
 * feature the agent surface, the command palette, the keymap and automation all
 * silently lack" — three quarters of §3.5 was exactly that.
 */
register({
  name: "rules.rename",
  title: "Rename a rule",
  summary: "Give a rule a name",
  description:
    "Give a rule a name. ⚠ Names are how every other rules action refers to one, so an unnamed rule is reachable by id alone.",
  kind: "mutate",
  params: z.object({ rule: z.string(), name: z.string() }),
  handler: ({ rule, name }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    if (!name.trim()) return { error: "A rule needs a name." };
    store().updateRule(found.id, { name: name.trim() });
    return { renamed: found.name, to: name.trim() };
  },
});

register({
  name: "rules.setCondition",
  title: "Set a rule's conditions",
  summary: "Replace a rule's conditions. It replaces them rather than adding to them",
  description:
    "Replace a rule's conditions. ⚠ REPLACES rather than appends — a rule's conditions are one expression, not a list you add to, and appending would silently narrow a rule every time it was called. Pass an empty list to match EVERY row, which is how a whole sheet is painted. The usual example is two conditions combined with `and`: Total Float < 5d AND Critical = false.",
  kind: "mutate",
  params: z.object({
    rule: z.string(),
    combinator: z.enum(["and", "or"]).optional(),
    conditions: z
      .array(
        z.object({
          column: z.string().describe("Column name or id"),
          op: z.enum([
            "equals",
            "notEquals",
            "contains",
            "notContains",
            "isEmpty",
            "isNotEmpty",
            "greaterThan",
            "lessThan",
            "between",
          ]),
          value: z.unknown().optional(),
        }),
      )
      .describe("Empty matches every row"),
  }),
  handler: ({ rule, combinator, conditions }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const all = store().sheet.columns;
    const resolved = [];
    const unknown: string[] = [];
    for (const c of conditions) {
      const col = all.find((x) => x.id === c.column) ?? all.find((x) => x.name === c.column);
      if (!col) unknown.push(c.column);
      else resolved.push({ columnId: col.id, op: c.op, value: c.value ?? null });
    }
    // Refused whole, like `rules.scope`: a rule built from three of four named
    // columns matches rows nobody asked for, silently (invariant 8).
    if (unknown.length) return { error: `No such column: ${unknown.join(", ")}` };
    store().updateRule(found.id, {
      condition: { combinator: combinator ?? "and", conditions: resolved } as never,
    });
    return { rule: found.name, conditions: resolved.length, matchesEveryRow: resolved.length === 0 };
  },
});

register({
  name: "rules.setFormat",
  title: "Set what a rule paints",
  summary: "What a rule paints. It merges with what the rule already sets",
  description:
    "Set any of the thirteen format properties on a rule. ⚠ MERGES with what the rule already sets — pass null for a property to CLEAR it, which is not the same as setting it to a falsy value: an absent property lets a later rule win it (rules resolve first-match-per-property), while a stored one blocks it forever.",
  kind: "mutate",
  params: z.object({
    rule: z.string(),
    background: z.string().nullable().optional().describe("Row background, e.g. #f5b301"),
    textColor: z.string().nullable().optional(),
    bold: z.boolean().nullable().optional(),
    italic: z.boolean().nullable().optional(),
    barFill: z.string().nullable().optional().describe("A colour; the gradient and hatch fills are panel-only"),
    barStroke: z.string().nullable().optional(),
    barStrokeWidth: z.number().nullable().optional(),
    barHeight: z.number().nullable().optional().describe("A FRACTION of the row; above 1 grows the row"),
    barOpacity: z.number().nullable().optional(),
    barLabel: z.string().nullable().optional(),
  }),
  handler: ({ rule, ...props }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const next: Record<string, unknown> = { ...found.format };
    const cleared: string[] = [];
    const set: string[] = [];
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined) continue;
      // ⚠ null CLEARS. `undefined` in a JSON payload is indistinguishable from
      // "absent", so null is the only way an agent can say "stop setting this".
      if (v === null) {
        delete next[k];
        cleared.push(k);
      } else {
        next[k] = v;
        set.push(k);
      }
    }
    if (!set.length && !cleared.length) return { error: "Name at least one property to set or clear." };
    store().updateRule(found.id, { format: next as never });
    return { rule: found.name, set, cleared };
  },
});

register({
  name: "rules.scope",
  title: "Scope a rule to columns",
  summary: "Limit a rule's cell colours to named columns instead of the whole row",
  description:
    "A rule is scoped to the whole row or to named columns. Pass column names to limit this rule's CELL properties (row colour, text colour, bold, italic) to those columns; pass none to go back to the whole row. ⚠ The BAR is always the row's and is never scoped — a bar has no column to belong to, so a rule scoped to Status still colours that row's bar.",
  kind: "mutate",
  params: z.object({
    rule: z.string(),
    columns: z.array(z.string()).describe("Column names or ids; empty means the whole row"),
  }),
  handler: ({ rule, columns }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const all = store().sheet.columns;
    const ids: string[] = [];
    const unknown: string[] = [];
    for (const ref of columns) {
      const col = all.find((c) => c.id === ref) ?? all.find((c) => c.name === ref);
      if (col) ids.push(col.id);
      else unknown.push(ref);
    }
    // ⚠ Refused whole rather than applied in part. Scoping to three of four
    // named columns, silently, is how a rule ends up styling less than the
    // author asked for with nothing on screen to say so (invariant 8).
    if (unknown.length) return { error: `No such column: ${unknown.join(", ")}` };
    store().updateRule(found.id, { columnIds: ids });
    return { rule: found.name, scopedTo: ids.length === 0 ? "whole row" : ids.length };
  },
});

register({
  name: "rules.enable",
  title: "Enable or disable a rule",
  summary: "Turn a rule off without deleting it, or back on",
  description:
    "Disabling is for a rule you do not want TODAY; deleting is for one that is wrong. A disabled rule keeps its position, its conditions and its match count, and contributes nothing.",
  kind: "mutate",
  params: z.object({ rule: z.string(), enabled: z.boolean() }),
  handler: ({ rule, enabled }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    store().updateRule(found.id, { enabled });
    return { rule: found.name, enabled };
  },
});

register({
  name: "rules.move",
  title: "Reorder a rule",
  summary: "Move a rule up or down",
  description:
    "Move a rule up or down. ⚠ This is an EDIT to how the sheet looks, not a display preference: rules resolve first-match-per-property, so order decides which rule wins. Undoable like any other edit.",
  kind: "mutate",
  params: z.object({ rule: z.string(), direction: z.enum(["up", "down"]) }),
  handler: ({ rule, direction }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    store().moveRule(found.id, direction === "up" ? -1 : 1);
    return { rule: found.name, position: store().sheet.formatRules.findIndex((r) => r.id === found.id) + 1 };
  },
});

register({
  name: "rules.delete",
  title: "Delete a rule",
  summary: "Remove a rule by name or id",
  description:
    "Remove a rule by name or id. Undoable. ⚠ If you are unsure, `rules.enable` with false keeps it and its match count — disable rather than delete.",
  kind: "mutate",
  params: z.object({ rule: z.string() }),
  handler: ({ rule }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    store().deleteRule(found.id);
    return { deleted: found.name };
  },
});

// ---------------------------------------------------------------------------
// §3.8 / §18.4 — named rule sets, saved to the workspace as a standard
// ---------------------------------------------------------------------------

/** The standard a name or id refers to, or null. Names are what a person says. */
function findRuleSet(ref: string) {
  const { sets } = useRuleSetsStore.getState();
  return sets.find((s) => s.id === ref) ?? sets.find((s) => s.name === ref) ?? null;
}

register({
  name: "rules.saveSet",
  title: "Save the rules as a named standard",
  summary: "Save this sheet's rules as a named standard other sheets can use",
  description:
    "Capture this sheet's rule list as a workspace standard that can be applied to another sheet. ⚠ It is a COPY taken now: editing the sheet's rules afterwards does not change the standard, and editing the standard does not change any sheet it was already applied to.",
  kind: "mutate",
  params: z.object({ name: z.string() }),
  handler: ({ name }) => {
    const rules = store().sheet.formatRules;
    if (rules.length === 0) return { error: "This sheet has no rules to save." };
    const saved = useRuleSetsStore.getState().save(name, rules);
    return { saved: saved.name, id: saved.id, rules: saved.rules.length };
  },
});

register({
  name: "rules.listSets",
  title: "List named rule standards",
  summary: "The workspace's saved rule standards",
  description:
    "The workspace's saved rule standards. These are workspace-level and reusable — the sheet's own rules travel in the file instead, and `rules.list` is the action for those.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    sets: useRuleSetsStore.getState().sets.map((s) => ({
      id: s.id,
      name: s.name,
      rules: s.rules.length,
    })),
  }),
});

register({
  name: "rules.applySet",
  title: "Apply a named standard",
  summary: "Apply a saved standard. It adds its rules to this sheet rather than replacing them",
  description:
    "Apply a saved standard by name or id. ⚠ It ADDS its rules to this sheet's existing list rather than replacing it: 'a sheet that silently lost its own formatting on import would be the worst possible outcome of a helpful act'. ⚠ They are appended at the END, which is the LOWEST precedence, so where the two disagree the sheet's own rules win — the result reports how many of the arriving properties are already shadowed, because a standard that lands doing nothing should say so rather than look applied.",
  kind: "mutate",
  params: z.object({ set: z.string() }),
  handler: ({ set }) => {
    const found = findRuleSet(set);
    if (!found) return { error: `No standard: ${set}` };
    const before = new Set(store().sheet.formatRules.map((r) => r.id));
    const added = store().applyRuleSet(found);

    // What actually landed live, judged the same way `rules.list` judges it.
    const { sheet, derived } = store();
    const primaryBaseline = activeBaseline(sheet);
    const read = makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline);
    const shadow = shadowSources(
      sheet.formatRules,
      sheet.rows.map((r) => r.id),
      read,
      sheet.columns.map((c) => c.id),
      sheet.barOverrides,
    );
    const arrived = sheet.formatRules.filter((r) => !before.has(r.id));
    const fullyShadowed = arrived.filter(
      (r) => Object.keys(r.format).length > 0 && (shadow.get(r.id)?.size ?? 0) === Object.keys(r.format).length,
    );
    return {
      applied: found.name,
      added,
      position: `${sheet.formatRules.length - added + 1}–${sheet.formatRules.length}`,
      // ⚠ Surfaced, not silent — `plan.md` invariant 8's reasoning: anywhere an
      // outcome is smaller than what was asked for, the shortfall is stated.
      fullyShadowed: fullyShadowed.length,
      note:
        fullyShadowed.length > 0
          ? `${fullyShadowed.length} of ${added} arrived with every property already set by an earlier rule — reorder them to take effect.`
          : undefined,
    };
  },
});

register({
  name: "rules.renameSet",
  title: "Rename a standard",
  summary: "Rename a saved rule standard",
  description: "Rename a saved rule standard. An empty name is refused rather than applied — a nameless standard cannot be picked out of a list.",
  kind: "mutate",
  params: z.object({ set: z.string(), name: z.string() }),
  handler: ({ set, name }) => {
    const found = findRuleSet(set);
    if (!found) return { error: `No standard: ${set}` };
    if (!name.trim()) return { error: "A standard needs a name." };
    useRuleSetsStore.getState().rename(found.id, name);
    return { renamed: found.name, to: name.trim() };
  },
});

register({
  name: "rules.deleteSet",
  title: "Delete a standard",
  summary: "Remove a saved rule standard from the workspace",
  description:
    "Remove a saved rule standard from the workspace. ⚠ This does NOT touch any sheet the standard was applied to — applying copies the rules in, so a sheet keeps what it was given.",
  kind: "mutate",
  params: z.object({ set: z.string() }),
  handler: ({ set }) => {
    const found = findRuleSet(set);
    if (!found) return { error: `No standard: ${set}` };
    useRuleSetsStore.getState().remove(found.id);
    return { deleted: found.name };
  },
});

// ---------------------------------------------------------------------------
// Copy formatting — the format painter (2026-10-07). Pick up one place's OWN formatting (its
// manual override, never a rule), then lay it on other rows. The scopes, the replace-not-merge ruling
// and why there is no per-cell layer are `model/formatPainter.ts`'s. The armed state is
// `state/formatPainterStore.ts`; only `format.paste` writes, as ONE commit.
// ---------------------------------------------------------------------------

/** Plain names for the properties a held format carries, for the result sentence. */
const PAINT_PROPERTY_WORDS: Partial<Record<string, string>> = {
  background: "fill",
  textColor: "text colour",
  bold: "bold",
  italic: "italic",
  barFill: "bar fill",
  barStroke: "bar outline",
  barStrokeWidth: "bar outline weight",
  barDash: "bar dash",
  barHeight: "bar height",
  barOpacity: "bar opacity",
  barLabel: "bar label",
  barShape: "bar shape",
  barMilestoneShape: "milestone shape",
};

register({
  name: "format.copy",
  title: "Copy formatting",
  summary: "Pick up a cell's or a row's own formatting, to apply to the next rows you click",
  description:
    "Pick up the OWN formatting of a cell or a row — its manual override, never a conditional formatting rule — so the next rows clicked (or format.paste) take it. A cell gives what a cell shows: fill, text colour, bold and italic. A row gives all of that and the bar's style too. Give `row` and `column` for a cell, `row` alone for a whole row; with neither, the selection decides — whole rows if rows are selected whole or the range spans every column shown, otherwise the active cell. `wholeRow: true` takes the active cell's whole row. Single-use: the first paste spends it. `sticky: true` keeps it until format.stop (Esc on screen). Nothing on the sheet changes until a paste.",
  kind: "mutate",
  params: z.object({
    row: z.string().optional().describe("The row to copy from; the selected row if omitted"),
    column: z.string().optional().describe("A column of that row, to copy a cell's formatting; omit for the whole row"),
    wholeRow: z.boolean().optional().describe("Copy the whole row's formatting, bar included, even with a cell selected"),
    sticky: z.boolean().optional().describe("Keep applying until stopped, instead of once"),
  }),
  handler: ({ row, column, wholeRow, sticky }) => {
    const { sheet, selection } = store();
    let rowId = row ?? (selection.rowId as string | null);
    if (!rowId) return { error: "Select a cell or a row to copy its formatting from." };
    if (!sheet.rows.some((r) => r.id === rowId)) return { error: `No row ${rowId} on this sheet.` };
    let columnId: string | null;
    if (wholeRow) columnId = null;
    else if (row !== undefined) columnId = column ?? null;
    else {
      const shown = sheet.columns.filter((c) => !c.hidden).map((c) => c.id as string);
      columnId = wholeRowsSelected(selection as never, shown) ? null : ((column ?? selection.columnId) as string | null);
    }
    if (columnId && !sheet.columns.some((c) => c.id === columnId)) return { error: `No column ${columnId} on this sheet.` };
    rowId = rowId as string;
    const held = pickUpFormat(sheet.barOverrides, rowId, columnId);
    useFormatPainterStore.getState().arm(held, Boolean(sticky));
    const props = Object.keys(held.format).map((p) => PAINT_PROPERTY_WORDS[p] ?? p);
    return {
      armed: true,
      scope: held.scope,
      sticky: Boolean(sticky),
      from: rowLabel(sheet.rows, sheet.columns, rowId),
      properties: props,
      ...(props.length === 0
        ? { note: "It has no formatting of its own, so pasting it will clear the target's own formatting. Rules still apply." }
        : {}),
    };
  },
});

register({
  name: "format.paste",
  title: "Paste formatting",
  summary: "Apply the copied formatting to rows",
  description:
    "Apply the formatting format.copy picked up to `rows` (the selected rows if omitted), as ONE undo step. The target's own formatting in scope is REPLACED, not merged: a property the source did not set is removed from the target, so copying from a plain row clears. A cell's formatting replaces the target row's fill, text colour, bold and italic and leaves its bar alone; a row's replaces everything, bar included. Conditional formatting rules are never changed — a rule still colours whatever the pasted formatting leaves unset. Locked rows are skipped and counted. Unless the copy was sticky, the first paste that reaches an unlocked row ends it.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string()).optional().describe("The rows to format; the selected rows if omitted"),
  }),
  handler: ({ rows }) => {
    const painter = useFormatPainterStore.getState();
    const held = painter.held;
    if (!held) return { error: "Nothing to paste — copy formatting first." };
    const { sheet } = store();
    const targets = rows ?? selectedRowRange();
    if (targets.length === 0) return { error: "Select the rows to apply the formatting to." };
    const known = new Set(sheet.rows.map((r) => r.id as string));
    const unknown = targets.filter((id: string) => !known.has(id));
    if (unknown.length) return { error: `No row ${unknown[0]} on this sheet.` };
    const result = paintFormat(sheet.barOverrides, held, targets, { locked: sheet.lockedRows ?? [], known });
    if (result.painted.length === 0 && result.unchanged.length === 0) {
      return {
        error:
          result.locked.length === 1
            ? "That row is locked — unlock it to change its formatting."
            : "Those rows are locked — unlock them to change their formatting.",
      };
    }
    store().setBarOverrides(result.overrides);
    // ⚠ Spent only by a paste that reached an unlocked row: a click on a locked row keeps it ready.
    if (!painter.sticky) painter.stop();
    return {
      painted: result.painted.length,
      unchanged: result.unchanged.length,
      locked: result.locked.length,
      scope: held.scope,
      stillCopying: painter.sticky,
    };
  },
});

register({
  name: "format.stop",
  title: "Stop copying formatting",
  summary: "Put the copied formatting down without applying it",
  description: "End Copy formatting — single-use or sticky — without applying it anywhere. Esc does the same on screen.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const painter = useFormatPainterStore.getState();
    if (!painter.held) return { changed: false, note: "Copy formatting is not on." };
    painter.stop();
    return { stopped: true };
  },
});

register({
  name: "view.timescale",
  title: "Timescale columns",
  summary: "Fix the timescale columns down the Gantt, or go back to choosing them automatically",
  description:
    "Fix the timescale tier pair — the columns down the Gantt — or pass no pair to go back to AUTO. ⚠ Auto is the default and picks a pair from the zoom so the header degrades gracefully; this is the escape hatch for a reader who wants weeks on a year-long schedule whatever the density heuristic says. Pairs only: a header reading `day / month` is nonsense. Captured by a saved view.",
  kind: "mutate",
  params: z.object({
    upper: z.enum(TIER_UNITS).optional().describe("The coarse band; omit both for auto"),
    lower: z.enum(TIER_UNITS).optional(),
  }),
  handler: ({ upper, lower }) => {
    if (upper === undefined && lower === undefined) {
      store().setTimescale(null);
      return { timescale: "auto" };
    }
    if (upper === undefined || lower === undefined) {
      return { error: "Give BOTH upper and lower, or neither for auto." };
    }
    // ⚠ Refused rather than silently swapped: an agent that asked for
    // `day / month` has a bug, and quietly reversing it hides that.
    if (TIER_UNITS.indexOf(upper) <= TIER_UNITS.indexOf(lower)) {
      return { error: `The upper tier must be coarser than the lower one; got ${upper} / ${lower}.` };
    }
    store().setTimescale({ upper, lower });
    return { timescale: store().view.timescale };
  },
});

/**
 * §6.2's divider — invariant 9's third gap in this area, found 2026-08-14.
 *
 * ⚠⚠ **It was reachable by DRAGGING and by nothing else.** `setSplitRatio` is a
 * store action with a mouse gesture in `ScheduleView` and no registered
 * capability, so an agent could not produce the one layout `ScheduleView`'s own
 * header points at — and `View ▸ Grid` / `View ▸ Gantt` sat greyed naming
 * actions that had never existed.
 *
 * ⚠ The ratio is the fraction the GRID takes: **1 is grid-only, 0 is the
 * standalone Gantt.** `null` means "back to the default", which is a different
 * state from being deliberately parked at `DEFAULT_SPLIT_RATIO` — only `null`
 * survives a later change to what that default means, which is why the
 * divider's own double-click sends `null` rather than the number.
 */
register({
  name: "view.splitRatio",
  title: "Split the schedule pane",
  summary: "Where the divider sits between the grid and the Gantt",
  description:
    "The divider, as the fraction of the width the GRID takes — 1 is grid only, 0 is the standalone Gantt, and omitting the ratio restores the default. ⚠ Deliberately NOT clamped away from the extremes: the divider can be taken to either end, and that is how the one-pane layouts are made. Captured by a saved view.",
  kind: "mutate",
  params: z.object({
    ratio: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe("0 = timeline only, 1 = grid only; omit to restore the default"),
  }),
  handler: ({ ratio }) => {
    store().setSplitRatio(ratio ?? null);
    return ratio === undefined ? { splitRatio: "default" } : { splitRatio: ratio };
  },
});

/**
 * ⚠ The Views panel's two remaining invariant 9 gaps. Column visibility and the
 * freeze count were reachable by clicking and by nothing else.
 */
register({
  name: "view.columnVisible",
  title: "Show or hide a column",
  summary: "Hide a column without deleting it, or show it again",
  description:
    "Hide a column without deleting it, or show a hidden one again. ⚠ A COMMIT, not view state: column visibility lives on the sheet and travels with the file, so it undoes like any other edit and a saved view restores it. ⚠ Refused for the last visible column, and for the first column, which holds each row's name. ⚠ Showing is the only way to see a column that ships hidden — the constraint block, the progress columns and the variances all do.",
  kind: "mutate",
  params: z.object({
    column: z.string().describe("A column id or its exact name"),
    visible: z.boolean().describe("false to hide it, true to show it again"),
  }),
  handler: ({ column, visible }) => {
    const s = store();
    const col =
      s.sheet.columns.find((c) => c.id === column) ?? s.sheet.columns.find((c) => c.name === column);
    if (!col) return { error: `No column: ${column}` };
    // ⚠ Refused rather than allowed to hide the last one. A grid with no visible
    // column is indistinguishable from one that failed to render, and the way
    // back is through a panel the user can no longer see the point of.
    // ⚠ Nor the FIRST: it is each row's name. `hideRefusal` is the one rule; the
    // header menu and the Views panel grey with its sentence.
    const refused = visible ? null : hideRefusal(s.sheet.columns, col.id);
    if (refused) return { error: refused };
    s.setColumnHidden(col.id as never, !visible);
    return { column: col.name, visible };
  },
});

register({
  name: "view.freezeColumns",
  title: "Freeze leading columns",
  summary: "Keep the leading columns in view while the rest scroll",
  description:
    "Keep a count of leading columns visible while the rest scroll, in the Grid and beside the Gantt. ⚠ CLAMPED to leave at least one column scrollable: freezing every column looks exactly like a grid that has stopped responding to horizontal scroll, and the way out is not discoverable. The clamped value is returned, so a caller asking for more is told what it got.",
  kind: "mutate",
  params: z.object({ count: z.number().int().min(0) }),
  handler: ({ count }) => {
    const s = store();
    s.setFrozenColumnCount(count);
    const applied = store().view.frozenColumnCount;
    return {
      frozenColumnCount: applied,
      // Invariant 8 — say so rather than quietly doing something smaller.
      clampedFrom: applied === count ? undefined : count,
    };
  },
});

register({
  name: "view.rowHeight",
  title: "Row height",
  summary: "Row height for the grid and the Gantt together — they are one view and share it",
  description:
    "Row height in pixels for the grid AND the Gantt — they are one view and share it. Clamped to a sensible range; out-of-range values are clamped rather than refused.",
  kind: "mutate",
  params: z.object({ px: z.number() }),
  handler: ({ px }) => {
    store().setRowHeight(px);
    return { rowHeight: store().view.rowHeight };
  },
});

register({
  name: "view.barLabel",
  title: "Bar label slot",
  summary: "Put a column's value in one of the four label slots around a Gantt bar, or switch the slot off",
  description:
    "Bind one of the four bar-label slots (left, right, inside, above) to a column, or pass no column to switch it off. Accepts a column NAME or id, or '__name' for the sheet's first column whatever it is called. A slot bound to a formula column shows the formula's result.",
  kind: "mutate",
  params: z.object({
    slot: z.enum(BAR_LABEL_SLOTS),
    column: z.string().optional(),
  }),
  handler: ({ slot, column }) => {
    if (column === undefined || column === "") {
      store().setBarLabelSlot(slot, null);
      return { slot, column: null };
    }
    if (column === NAME_COLUMN) {
      store().setBarLabelSlot(slot, NAME_COLUMN);
      return { slot, column: NAME_COLUMN };
    }
    const columns = store().sheet.columns;
    const needle = column.trim().toLowerCase();
    const found =
      columns.find((c) => c.id === column) ??
      columns.find((c) => c.name.toLowerCase() === needle);
    if (!found) {
      return { error: `No column "${column}". Try one of: ${columns.map((c) => c.name).join(", ")}.` };
    }
    store().setBarLabelSlot(slot, found.id);
    return { slot, column: found.name };
  },
});

// ---------------------------------------------------------------------------
// §6.5 Milestone Map and §6.6 media on the timeline
// ---------------------------------------------------------------------------

/*
 * ⚠ These imports sit with the section they serve rather than at the top of the file, so this whole
 * capability is ONE contiguous block — `import` declarations are hoisted, so where they appear in the
 * module changes nothing at run time. The logic is in `conductor/milestoneMap.ts` and
 * `output/milestoneMap.ts`; what follows is registrations.
 */
import { layoutMap, newMap, pdfPages, prepareImage, resolveMap } from "./milestoneMap";
import { MediaSchema, MilestoneMapSchema, MAP_LOGIC, MAP_PAGE_SIZES, MAP_PHASES, MAX_MEDIA_BYTES, UnderlaySchema, mediaSizeText, type MilestoneMap, type Underlay } from "../model/milestoneMap";
import { mapItems } from "../output/milestoneMap";
import { createAnnotation } from "../model/annotation";
import { useMilestoneMapViewStore } from "../state/milestoneMapViewStore";
import { openMilestoneMap } from "../model/viewSurfaces";
import { TimescalePairSchema } from "../model/view";

const mapView = () => useMilestoneMapViewStore.getState();
const MAP_ID = z.string().optional().describe("Omit for the map open in the panel, else the first on this schedule — or a new one if there is none.");

/**
 * The map an edit applies to. ⚠ When the schedule has none yet, a NEW one is made and the result
 * says `created` — the panel shows an unsaved default map, and its first drag must not be refused.
 */
function mapFor(mapId: string | undefined): { map: MilestoneMap; created: boolean } | { error: string } {
  const { sheet } = store();
  if (mapId) {
    const found = (sheet.milestoneMaps ?? []).find((m) => m.id === mapId);
    return found ? { map: found, created: false } : { error: `No milestone map ${mapId} on this schedule.` };
  }
  const found = resolveMap(sheet, undefined, mapView().openMapId);
  return found ? { map: found, created: false } : { map: newMap(), created: true };
}

/** Save a whole map through its schema — one undo step. */
function commitMap(map: MilestoneMap): MilestoneMap {
  const parsed = MilestoneMapSchema.parse(map);
  store().saveMilestoneMap(parsed);
  return parsed;
}

/** Is this row one the map places (a milestone, or a phase it shows) — hidden ones included? */
function onMap(map: MilestoneMap, rowId: string): boolean {
  const { sheet, derived } = store();
  return mapItems(sheet, derived, { ...map, hidden: [] }).items.some((i) => i.rowId === rowId);
}

// ⚠ KB under a megabyte — "0.13 MB" for a photo the detail panel lists as 130 KB (`mediaSizeText`).
const MB = mediaSizeText;

register({
  name: "view.milestoneMap",
  title: "Milestone map",
  summary: "Show or hide the milestone map — milestones and phases placed by date, laid out freely up and down",
  description:
    "Toggle the Milestone Map (`Mod+6`) — a dock panel beside the schedule, like Board and Calendar. Milestones (as the engine decides them) and phases (summaries, drawn as spans) are placed ACROSS by their live dates and DOWN wherever the map says; connectors, notes, pictures and underlays sit on it. It shows the printed page itself, so what it shows is what map.exportPdf prints.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const result = openMilestoneMap("toggle");
    return result ? { [result]: "map" } : { error: "The workspace is not ready yet." };
  },
});

register({
  name: "map.open",
  title: "Open a milestone map",
  summary: "Show a saved milestone map in its panel",
  description: "Show a saved milestone map in the Milestone Map panel, opening the panel if it is closed. For its contents, use map.read.",
  kind: "read",
  params: z.object({ mapId: z.string() }),
  handler: ({ mapId }) => {
    const map = (store().sheet.milestoneMaps ?? []).find((m) => m.id === mapId);
    if (!map) return { error: `No milestone map ${mapId} on this schedule.` };
    mapView().showMap(map.id);
    openMilestoneMap("show");
    return { opened: "map", name: map.name };
  },
});

/**
 * §6.5's presentation mode — the panel with its control rows, status line and empty-field hints
 * gone, so the page takes their height. ⚠ A VIEW state (`milestoneMapViewStore`), so `read`: it
 * changes nothing in the file, is not undoable, and the palette must not label it "changes data".
 */
register({
  name: "map.present",
  title: "Present milestone map",
  summary: "Show the milestone map without its editing controls, for a room or a slide — or go back to editing",
  description:
    "Turn the Milestone Map's presentation mode on (`on: true`), off (`on: false`), or omit `on` to switch it. Presenting hides the map's control rows, its status line and empty-field hints, and the page grows to fill the panel; markers cannot be dragged while it is on. Turning it on opens the map panel if it is closed. Escape in the map leaves it. Not saved with the file.",
  kind: "read",
  params: z.object({ on: z.boolean().optional().describe("Omit to switch.") }),
  handler: ({ on }) => {
    const next = on ?? !mapView().presenting;
    if (next && openMilestoneMap("show") === null) return { error: "The workspace is not ready yet." };
    mapView().setPresenting(next);
    return { presenting: next };
  },
});

register({
  name: "map.list",
  title: "Milestone maps…",
  summary: "The milestone maps saved on this schedule",
  description: "The milestone maps saved on this schedule, with how many markers each has placed by hand and what else is drawn on it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    maps: (store().sheet.milestoneMaps ?? []).map((m) => ({
      id: m.id,
      name: m.name,
      size: m.size,
      placed: Object.keys(m.markers).length,
      hidden: m.hidden.length,
      connectors: m.connectors.length,
      notes: m.annotations.length,
      underlays: m.underlays.length,
    })),
  }),
});

register({
  name: "map.save",
  title: "Save a milestone map…",
  summary: "Create a milestone map, or change one's name, page size, phases or logic lines",
  description:
    "Create a milestone map, or change an existing one's SETTINGS: name, description, page size (" +
    MAP_PAGE_SIZES.join(", ") +
    "), phases (" +
    MAP_PHASES.join(" | ") +
    " — which summaries show, as spans), logic (" +
    MAP_LOGIC.join(" | ") +
    " — the schedule's own links between shown markers; `all` also draws links that run through rows the map does not show, DASHED), timescale ({upper, lower} or null for auto) and showMedia. ⚠ Never touches the layout — positions, connectors, notes and underlays have their own actions. Saved with the schedule; one undo step.",
  kind: "mutate",
  params: z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing map's id to change its settings."),
    name: z.string().min(1),
    description: z.string().optional(),
    size: z.enum(MAP_PAGE_SIZES).optional(),
    phases: z.enum(MAP_PHASES).optional(),
    logic: z.enum(MAP_LOGIC).optional(),
    timescale: TimescalePairSchema.nullable().optional(),
    showMedia: z.boolean().optional(),
  }),
  handler: ({ id, ...fields }) => {
    const existing = id ? (store().sheet.milestoneMaps ?? []).find((m) => m.id === id) : undefined;
    if (id && !existing) return { error: `No milestone map ${id} on this schedule.` };
    const defined = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const saved = commitMap({ ...(existing ?? newMap(fields.name)), ...defined } as MilestoneMap);
    return { saved: saved.id, name: saved.name, created: !existing };
  },
});

register({
  name: "map.delete",
  title: "Delete a milestone map",
  summary: "Remove a saved milestone map",
  description: "Remove a saved milestone map — its layout, connectors, notes and underlays. The schedule and its pictures are untouched; one undo step brings it back.",
  kind: "mutate",
  params: z.object({ mapId: z.string() }),
  handler: ({ mapId }) => {
    const map = (store().sheet.milestoneMaps ?? []).find((m) => m.id === mapId);
    if (!map) return { error: `No milestone map ${mapId} on this schedule.` };
    store().deleteMilestoneMap(mapId);
    if (mapView().openMapId === mapId) mapView().showMap(null);
    return { deleted: mapId, name: map.name };
  },
});

register({
  name: "map.read",
  title: "Read a milestone map",
  summary: "Where every marker, picture and connector sits on a milestone map, from today's dates",
  description:
    "A milestone map laid out against the schedule AS IT IS NOW: each marker's row, kind (milestone or phase), live dates, page x (from its date — never stored) and vertical position (a 0–1 fraction of the lane band, saved or automatic), each picture's box, and what was left off and why. Reads the unsaved default map when the schedule has none.",
  kind: "read",
  params: z.object({ mapId: MAP_ID }),
  handler: ({ mapId }) => {
    const { sheet, derived } = store();
    const map = mapId ? (sheet.milestoneMaps ?? []).find((m) => m.id === mapId) : (resolveMap(sheet, undefined, mapView().openMapId) ?? newMap());
    if (!map) return { error: `No milestone map ${mapId} on this schedule.` };
    const out = layoutMap(sheet, derived, map, SHIPPED_FAMILY, faceMeasurer(SHIPPED_FAMILY) ?? undefined);
    return {
      map: { id: map.id, name: map.name, saved: (sheet.milestoneMaps ?? []).some((m) => m.id === map.id), size: map.size },
      window: { from: out.from, to: out.to, pxPerDay: out.pxPerDay },
      markers: out.markers.map((m) => ({ rowId: m.rowId, name: m.name, kind: m.kind, start: m.start, finish: m.finish, critical: m.critical, x: m.x, y: m.fraction, auto: m.auto })),
      media: out.media,
      connectors: map.connectors.length,
      notes: map.annotations.length,
      underlays: map.underlays.map((u) => ({ id: u.id, name: u.name, x: u.x, y: u.y, scale: u.scale, opacity: u.opacity })),
      omitted: out.omitted,
    };
  },
});

register({
  name: "map.placeMarker",
  title: "Move a marker up or down",
  summary: "Move a milestone map marker up or down — never in time, which is the schedule's",
  description:
    "Set where a marker sits VERTICALLY on a milestone map: `y` is 0 (top of the lane band) to 1 (the timescale). ⛔ There is no x and no date here, deliberately — a marker's place across the map IS its date, which the schedule owns; passing one is refused. To move a milestone in time, change the schedule. Saved with the schedule; one undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, rowId: z.string(), y: z.number().min(0).max(1) }).strict(),
  handler: ({ mapId, rowId, y }) => {
    const at = mapFor(mapId);
    if ("error" in at) return at;
    if (!onMap(at.map, rowId)) return { error: `${rowLabel(store().sheet.rows, store().sheet.columns, rowId)} is not on this map — only milestones, and the phases the map shows, are placed on it.` };
    const map = commitMap({ ...at.map, markers: { ...at.map.markers, [rowId]: { y } } });
    const task = store().derived?.tasks.get(rowId);
    return { placed: rowId, name: rowLabel(store().sheet.rows, store().sheet.columns, rowId), y, date: task?.start ?? null, map: map.name, created: at.created };
  },
});

register({
  name: "map.resetMarker",
  title: "Place a marker automatically",
  summary: "Let the map place a marker (or every marker) automatically again",
  description: "Forget a marker's hand-placed vertical position on a milestone map, so the automatic layout places it again — or every marker's, when `rowId` is omitted. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, rowId: z.string().optional() }),
  handler: ({ mapId, rowId }) => {
    const at = mapFor(mapId);
    if ("error" in at) return at;
    const markers = { ...at.map.markers };
    const count = rowId ? (rowId in markers ? 1 : 0) : Object.keys(markers).length;
    if (rowId) delete markers[rowId];
    const map = commitMap({ ...at.map, markers: rowId ? markers : {} });
    return { reset: count, map: map.name };
  },
});

register({
  name: "map.hideMarker",
  title: "Hide or show a marker",
  summary: "Leave a milestone off this map, or put it back",
  description: "Hide a milestone or phase on this map only (`hidden: true`), or show it again. A presentation choice — the row, its dates and its logic are untouched, and the printed map counts what it hides. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, rowId: z.string(), hidden: z.boolean() }),
  handler: ({ mapId, rowId, hidden }) => {
    const at = mapFor(mapId);
    if ("error" in at) return at;
    const set = new Set(at.map.hidden);
    if (hidden) set.add(rowId);
    else set.delete(rowId);
    const map = commitMap({ ...at.map, hidden: [...set] });
    return { [hidden ? "hid" : "showed"]: rowId, name: rowLabel(store().sheet.rows, store().sheet.columns, rowId), map: map.name };
  },
});

register({
  name: "map.connect",
  title: "Connect two markers",
  summary: "Draw a connector from one milestone map marker to another",
  description:
    "Draw a connector on a milestone map from one marker to another, optionally labelled. It is anchored to both ROWS, so it follows them as their dates move. ⚠ A drawn connector is presentation — it adds no logic to the schedule; the schedule's own links are drawn by the map's `logic` setting. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, from: z.string(), to: z.string(), label: z.string().optional() }),
  handler: ({ mapId, from, to, label }) => {
    const at = mapFor(mapId);
    if ("error" in at) return at;
    if (from === to) return { error: "A connector needs two different markers." };
    const { sheet } = store();
    for (const id of [from, to]) if (!onMap(at.map, id)) return { error: `${rowLabel(sheet.rows, sheet.columns, id)} is not on this map.` };
    const id = newId("mapConnector");
    const map = commitMap({ ...at.map, connectors: [...at.map.connectors, { id, from, to, label: label ?? "" }] });
    return { connected: id, from: rowLabel(sheet.rows, sheet.columns, from), to: rowLabel(sheet.rows, sheet.columns, to), map: map.name };
  },
});

register({
  name: "map.disconnect",
  title: "Remove a connector",
  summary: "Remove a connector drawn on a milestone map",
  description: "Remove a connector a person drew on a milestone map. The schedule's own logic lines are not connectors — switch them with map.save's `logic`. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, connectorId: z.string() }),
  handler: ({ mapId, connectorId }) => {
    const at = mapFor(mapId);
    if ("error" in at) return at;
    if (!at.map.connectors.some((k) => k.id === connectorId)) return { error: `No connector ${connectorId} on this map.` };
    const map = commitMap({ ...at.map, connectors: at.map.connectors.filter((k) => k.id !== connectorId) });
    return { disconnected: connectorId, map: map.name };
  },
});

register({
  name: "map.annotate",
  title: "Add a note to a milestone map",
  summary: "Add or change a note, callout, arrow or shape on a milestone map",
  description:
    "Add an annotation to a milestone map, or replace one by passing its `id` — the SAME model as an output template's annotation layer: kind (text, note, callout, arrow, line, rect, ellipse, northPoint, image), an `anchor` ({kind:'row', rowId, dx, dy} in mm from the marker — it moves with the marker; {kind:'date', date, y}; or {kind:'page', x, y} as fractions), optional `to` for a leader, text, width/height (mm), fontSize (pt), color, fill, stroke. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, annotation: z.record(z.string(), z.unknown()) }),
  handler: ({ mapId, annotation }) => {
    const at = mapFor(mapId);
    if ("error" in at) return at;
    let ann;
    try {
      ann = createAnnotation(annotation as never);
    } catch (e) {
      return { error: `That note is not valid: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}` };
    }
    const exists = at.map.annotations.some((a) => a.id === ann.id);
    const map = commitMap({ ...at.map, annotations: exists ? at.map.annotations.map((a) => (a.id === ann.id ? ann : a)) : [...at.map.annotations, ann] });
    return { annotated: ann.id, kind: ann.kind, text: ann.text, replaced: exists, map: map.name };
  },
});

register({
  name: "map.removeAnnotation",
  title: "Remove a note from a milestone map",
  summary: "Remove a note, callout or shape from a milestone map",
  description: "Remove one annotation from a milestone map. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, annotationId: z.string() }),
  handler: ({ mapId, annotationId }) => {
    const at = mapFor(mapId);
    if ("error" in at) return at;
    if (!at.map.annotations.some((a) => a.id === annotationId)) return { error: `No note ${annotationId} on this map.` };
    const map = commitMap({ ...at.map, annotations: at.map.annotations.filter((a) => a.id !== annotationId) });
    return { removed: annotationId, map: map.name };
  },
});

register({
  name: "map.setUnderlay",
  title: "Place an underlay behind a milestone map",
  summary: "Put a site plan or diagram behind a milestone map, or change its size, place or opacity",
  description:
    "The timeline underlay — a site plan, elevation or phase diagram drawn BEHIND the markers, a property of this map (not sheet data). Pass `src` (a data URL, PNG or JPEG) to add one; pass `underlayId` to change one. `x`/`y` place its top-left corner as fractions of the lane band, `scale` is its width as a fraction of the band's, `opacity` 0–1. Pictures over " +
    MB(MAX_MEDIA_BYTES) +
    " are downscaled to fit. One undo step.",
  kind: "mutate",
  params: z.object({
    mapId: MAP_ID,
    underlayId: z.string().optional(),
    src: z.string().optional(),
    page: z.number().int().positive().optional().describe("For a PDF: which page, 1-based."),
    name: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    scale: z.number().optional(),
    opacity: z.number().optional(),
  }),
  handler: async ({ mapId, underlayId, src, page, name, ...place }) => {
    const at = mapFor(mapId);
    if ("error" in at) return at;
    const existing = underlayId ? at.map.underlays.find((u) => u.id === underlayId) : undefined;
    if (underlayId && !existing) return { error: `No underlay ${underlayId} on this map.` };
    if (!existing && !src) return { error: "Give the picture to place (src) — or an underlayId to change one." };
    const built = await buildUnderlay(existing, src, page, name, place);
    if ("error" in built) return built;
    const underlays = existing ? at.map.underlays.map((u) => (u.id === existing.id ? built.underlay : u)) : [...at.map.underlays, built.underlay];
    const map = commitMap({ ...at.map, underlays });
    return { underlay: built.underlay.id, name: built.underlay.name, opacity: built.underlay.opacity, scale: built.underlay.scale, created: !existing, map: map.name, note: built.note };
  },
});

register({
  name: "map.removeUnderlay",
  title: "Remove an underlay",
  summary: "Take an underlay off a milestone map",
  description: "Remove an underlay from a milestone map. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, underlayId: z.string() }),
  handler: ({ mapId, underlayId }) => {
    const at = mapFor(mapId);
    if ("error" in at) return at;
    const u = at.map.underlays.find((x) => x.id === underlayId);
    if (!u) return { error: `No underlay ${underlayId} on this map.` };
    const map = commitMap({ ...at.map, underlays: at.map.underlays.filter((x) => x.id !== underlayId) });
    return { removed: underlayId, name: u.name, map: map.name };
  },
});

register({
  name: "view.setUnderlay",
  title: "Place an underlay behind the Gantt",
  summary: "Put a site plan or diagram behind the Gantt's bars, or change its size, place or opacity",
  description:
    "The underlay behind the GANTT's bars — a view property (\"not sheet data\"), like the link mode and the tier pair: it is in the live view and in any view saved after it (view.save), and ⚠ an underlay not saved into a view is not in the file. Pass `src` (a data URL — PNG, JPEG, or a PDF with `page`) to add one; `underlayId` to change one. Anchored in TIME: `x` is where its left edge falls as a fraction of the project's span and `scale` its width as a fraction of that span, so it stays under the same phase at any zoom and in print; `y` is a fraction of the rows' height; `opacity` 0–1. Pictures over " +
    MB(MAX_MEDIA_BYTES) +
    " are downscaled to fit. Printed behind the bars by every output.",
  kind: "mutate",
  params: z.object({
    underlayId: z.string().optional(),
    src: z.string().optional(),
    page: z.number().int().positive().optional().describe("For a PDF: which page, 1-based."),
    name: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    scale: z.number().optional(),
    opacity: z.number().optional(),
  }),
  handler: async ({ underlayId, src, page, name, ...place }) => {
    const list = store().view.underlays;
    const existing = underlayId ? list.find((u) => u.id === underlayId) : undefined;
    if (underlayId && !existing) return { error: `No underlay ${underlayId} behind the Gantt.` };
    if (!existing && !src) return { error: "Give the picture to place (src) — or an underlayId to change one." };
    const built = await buildUnderlay(existing, src, page, name, place);
    if ("error" in built) return built;
    store().setUnderlays(existing ? list.map((u) => (u.id === existing.id ? built.underlay : u)) : [...list, built.underlay]);
    return { underlay: built.underlay.id, name: built.underlay.name, opacity: built.underlay.opacity, scale: built.underlay.scale, created: !existing, view: "gantt", note: built.note };
  },
});

register({
  name: "view.removeUnderlay",
  title: "Remove the Gantt's underlay",
  summary: "Take an underlay off the Gantt",
  description: "Remove an underlay from behind the Gantt's bars (the live view). A saved view that carries it keeps it until saved again.",
  kind: "mutate",
  params: z.object({ underlayId: z.string() }),
  handler: ({ underlayId }) => {
    const list = store().view.underlays;
    const u = list.find((x) => x.id === underlayId);
    if (!u) return { error: `No underlay ${underlayId} behind the Gantt.` };
    store().setUnderlays(list.filter((x) => x.id !== underlayId));
    return { removed: underlayId, name: u.name, view: "gantt" };
  },
});

/**
 * An underlay built or changed — the picture prepared through the one pipeline (`prepareImage`),
 * the placement merged and validated. Shared by the map's and the Gantt's actions, so the two
 * cannot accept different pictures.
 */
async function buildUnderlay(
  existing: Underlay | undefined,
  src: string | undefined,
  page: number | undefined,
  name: string | undefined,
  place: Record<string, number | undefined>,
): Promise<{ underlay: Underlay; note: string | null } | { error: string }> {
  let picture: { src: string; width: number; height: number } | null = null;
  let note: string | null = null;
  if (src) {
    const prepared = await prepareImage(src, {}, { page });
    if ("error" in prepared) return prepared;
    picture = prepared;
    if (prepared.original && prepared.original.width !== prepared.width) note = `Reduced from ${prepared.original.width} × ${prepared.original.height} to ${prepared.width} × ${prepared.height} to fit in the file.`;
  }
  const defined = Object.fromEntries(Object.entries({ ...place, ...(name !== undefined ? { name } : {}) }).filter(([, v]) => v !== undefined));
  const parsed = UnderlaySchema.safeParse({ ...(existing ?? { id: newId("underlay") }), ...(picture ? { src: picture.src, width: picture.width, height: picture.height } : {}), ...defined });
  if (!parsed.success) return { error: `That underlay is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".")} — ${i.message}`).join("; ")}.` };
  return { underlay: parsed.data, note };
}

/** The page as printed — the shipped face loaded first, so the measure and the drawing agree. */
async function printedMap(mapId: string | undefined): Promise<{ page: PlottedPage; name: string } | { error: string }> {
  const { sheet, derived } = store();
  const map = mapId ? (sheet.milestoneMaps ?? []).find((m) => m.id === mapId) : (resolveMap(sheet, undefined, mapView().openMapId) ?? newMap());
  if (!map) return { error: `No milestone map ${mapId} on this schedule.` };
  await ensureFamilyLoaded(SHIPPED_FAMILY);
  return { page: layoutMap(sheet, derived, map, SHIPPED_FAMILY, faceMeasurer(SHIPPED_FAMILY) ?? undefined).page, name: map.name };
}

register({
  name: "map.exportPdf",
  title: "Export milestone map as PDF…",
  summary: "Print a milestone map to a vector PDF, pictures included",
  description:
    "Print a milestone map to a one-page vector PDF exactly as the panel shows it — markers at today's dates, the layout, connectors, notes, pictures and underlays (\"media participates in output\"). Returns the PDF base64-encoded.",
  kind: "read",
  params: z.object({ mapId: MAP_ID }),
  handler: async ({ mapId }) => {
    const printed = await printedMap(mapId);
    if ("error" in printed) return printed;
    const bytes = pagesToPdf([printed.page], { library: faceLibrary() });
    return { map: printed.name, pages: 1, bytes: bytes.length, base64: bytesToBase64(bytes) };
  },
});

register({
  name: "map.exportSvg",
  title: "Export milestone map as SVG…",
  summary: "Draw a milestone map as a vector SVG, pictures included",
  description: "Draw a milestone map as one SVG document, exactly as the panel and the PDF show it. Returns the document itself.",
  kind: "read",
  params: z.object({ mapId: MAP_ID }),
  handler: async ({ mapId }) => {
    const printed = await printedMap(mapId);
    if ("error" in printed) return printed;
    return { map: printed.name, document: pagesToSvg([printed.page])[0] };
  },
});

register({
  name: "map.exportPng",
  title: "Export milestone map as PNG…",
  summary: "Rasterise a milestone map to a PNG image, for a slide",
  description: "Rasterise a milestone map to PNG — the drop-into-a-deck path. Returns a data URL. Needs the app running (a canvas); use map.exportSvg headless.",
  kind: "read",
  params: z.object({ mapId: MAP_ID, scale: z.number().optional().describe("Pixels per page pixel; 2 is the UI's default, for a slide.") }),
  handler: async ({ mapId, scale }) => {
    if (typeof document === "undefined") return { error: "PNG needs a canvas to rasterise into, so this one only works with the app running. Use map.exportSvg for a headless artifact." };
    const printed = await printedMap(mapId);
    if ("error" in printed) return printed;
    const blob = await pageToPng(printed.page, scale === undefined ? {} : { scale });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { map: printed.name, bytes: bytes.byteLength, dataUrl: `data:image/png;base64,${bytesToBase64(bytes)}` };
  },
});

register({
  name: "media.attach",
  title: "Attach a picture to a row…",
  summary: "Attach a picture to a row or milestone — it moves with the row's date on the map and the Gantt",
  description:
    "Attach a picture to a ROW (the selected one when `rowId` is omitted): shown as a thumbnail beside it on the Milestone Map and the Gantt, opening full size on click, and printed with them (map, Gantt, packs). Bound to the row, so when its date moves the picture moves too. `src` is a data URL — PNG, JPEG, anything a browser decodes, or a PDF, of which `page` (1-based, default 1; media.pdfPages counts them) is rendered by pdf.js. ⛔ Stored INSIDE the file (owner's ruling), capped at " +
    MB(MAX_MEDIA_BYTES) +
    " per picture: a larger one is DOWNSCALED until it fits and the result says by how much — never refused for size alone. ⚠ Of a PDF only the rendered PAGE is stored; the PDF's own bytes are not kept. ⚠ Headless (no canvas), only a PNG without transparency under the cap can be attached, and no PDF. Draft renders are not reachable from here; attach an exported render. One undo step.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    src: z.string().min(1),
    page: z.number().int().positive().optional().describe("For a PDF: which page, 1-based. Default 1."),
    name: z.string().optional(),
    caption: z.string().optional(),
  }),
  handler: async ({ rowId, src, page, name, caption }) => {
    const { sheet, selection } = store();
    const target = rowId ?? selection.rowId ?? undefined;
    if (!target) return { error: "Select a row first, or name one (rowId)." };
    if (!sheet.rows.some((r) => String(r.id) === target)) return { error: `No row ${target} on this schedule.` };
    const prepared = await prepareImage(src, {}, { page });
    if ("error" in prepared) return prepared;
    const media = MediaSchema.parse({
      id: newId("media"),
      rowId: target,
      name: name ?? "",
      caption: caption ?? "",
      src: prepared.src,
      width: prepared.width,
      height: prepared.height,
      bytes: prepared.bytes,
      thumb: prepared.thumb,
      original: prepared.original,
      addedAt: new Date().toISOString(),
    });
    store().addMedia(media);
    const row = rowLabel(sheet.rows, sheet.columns, target);
    const fromPdf = prepared.original?.type === "application/pdf" ? ` (page ${prepared.original.page ?? 1} of the PDF; the PDF itself is not kept)` : "";
    const reduced = !fromPdf && prepared.original && (prepared.original.width !== prepared.width || prepared.original.bytes > prepared.bytes);
    return {
      attached: media.id,
      name: media.name,
      rowId: target,
      row,
      width: media.width,
      height: media.height,
      bytes: media.bytes,
      reduced: reduced ? prepared.original : null,
      note: reduced
        ? `Attached to ${row}, reduced from ${prepared.original!.width} × ${prepared.original!.height} (${MB(prepared.original!.bytes)}) to ${media.width} × ${media.height} (${MB(media.bytes)}) to fit in the file.`
        : `Attached to ${row}${fromPdf} (${media.width} × ${media.height}, ${MB(media.bytes)}).`,
    };
  },
});

register({
  name: "media.pdfPages",
  title: "Count a PDF's pages",
  summary: "How many pages a PDF has, before choosing one to attach",
  description: "How many pages a PDF (a data URL) has — what the page picker offers before media.attach, map.setUnderlay or view.setUnderlay renders the chosen one. Read by pdf.js, loaded on first use.",
  kind: "read",
  params: z.object({ src: z.string().min(1) }),
  handler: ({ src }) => pdfPages(src),
});

register({
  name: "media.remove",
  title: "Remove a picture",
  summary: "Remove a picture from its row",
  description: "Remove a picture from the row it is attached to — from the map, the Gantt and the file. One undo step brings it back.",
  kind: "mutate",
  params: z.object({ mediaId: z.string() }),
  handler: ({ mediaId }) => {
    const { sheet } = store();
    const m = (sheet.media ?? []).find((x) => x.id === mediaId);
    if (!m) return { error: `No picture ${mediaId} on this schedule.` };
    store().removeMedia(mediaId);
    if (mapView().mediaId === mediaId) mapView().closeMedia();
    return { removed: mediaId, name: m.name, row: rowLabel(sheet.rows, sheet.columns, m.rowId) };
  },
});

register({
  name: "media.list",
  title: "Pictures…",
  summary: "The pictures attached to rows on this schedule",
  description: "The pictures on this schedule — or on one row — with the row each is anchored to, its size in the file, and any whose row is no longer on the schedule.",
  kind: "read",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const { sheet } = store();
    const all = (sheet.media ?? []).filter((m) => !rowId || m.rowId === rowId);
    const rows = new Set(sheet.rows.map((r) => String(r.id)));
    return {
      media: all.map((m) => ({ id: m.id, name: m.name, caption: m.caption, rowId: m.rowId, row: rowLabel(sheet.rows, sheet.columns, m.rowId), width: m.width, height: m.height, bytes: m.bytes })),
      totalBytes: all.reduce((a, m) => a + m.bytes, 0),
      offSchedule: all.filter((m) => !rows.has(m.rowId)).length,
    };
  },
});

register({
  name: "media.open",
  title: "Open a picture",
  summary: "Open a picture full size",
  description: "Open a picture full size, with the row it is anchored to and that row's date as it is now.",
  kind: "read",
  params: z.object({ mediaId: z.string() }),
  handler: ({ mediaId }) => {
    const m = (store().sheet.media ?? []).find((x) => x.id === mediaId);
    if (!m) return { error: `No picture ${mediaId} on this schedule.` };
    mapView().openMedia(mediaId);
    return { opened: "media", name: m.name };
  },
});

// ---------------------------------------------------------------------------
// Period bands — spec.md §6.2 / §12.8
// ---------------------------------------------------------------------------

register({
  name: "view.listPeriodBands",
  title: "Period bands",
  summary: "The named bands drawn behind the bars — phases, sections, shutdowns, contract milestones",
  description:
    "The named period bands drawn behind the bars — phases, sections, shutdowns, contract milestones. Held on the SHEET, so the Gantt and printed output draw the same list and cannot disagree about where a phase runs.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    bands: store().sheet.periodBands.map((b, index) => ({ index, ...b })),
  }),
});

register({
  name: "view.addPeriodBand",
  title: "Add a period band",
  summary: "Add a named band behind the bars, from one date to another, both days included",
  description:
    "Add a named band behind the bars, from one date to another INCLUSIVE. Shows on the Gantt and in output. Dates are YYYY-MM-DD and both are required — a band with no dates draws nothing, which reads as a broken feature rather than an unfinished one.",
  kind: "mutate",
  params: z.object({
    from: z.string(),
    to: z.string(),
    label: z.string().optional(),
    color: z.string().optional(),
    opacity: z.number().min(0).max(1).optional(),
  }),
  handler: ({ from, to, label, color, opacity }) => {
    if (to < from) return { error: `"${to}" is before "${from}" — a band runs forwards.` };
    store().addPeriodBand({
      from,
      to,
      ...(label !== undefined ? { label } : {}),
      ...(color !== undefined ? { color } : {}),
      ...(opacity !== undefined ? { opacity } : {}),
    });
    return { count: store().sheet.periodBands.length };
  },
});

register({
  name: "view.deletePeriodBand",
  title: "Delete a period band",
  summary: "Remove a band by its index, as reported by view.listPeriodBands",
  description:
    "Remove a band by its index, as reported by view.listPeriodBands. One undo step, like any sheet edit.",
  kind: "mutate",
  params: z.object({ index: z.number().int().min(0) }),
  handler: ({ index }) => {
    const bands = store().sheet.periodBands;
    if (index >= bands.length) {
      return { error: `No band at index ${index} — there ${bands.length === 1 ? "is" : "are"} ${bands.length}.` };
    }
    const removed = bands[index];
    store().deletePeriodBand(index);
    return { removed: removed.label || `${removed.from}\u2192${removed.to}` };
  },
});

// ---------------------------------------------------------------------------
// Views — spec.md §6.8
// ---------------------------------------------------------------------------

register({
  name: "view.calendar",
  title: "Calendar",
  summary: "Show or hide the calendar view — tasks as spans, milestones as points, non-working days shaded",
  description:
    "Toggle the calendar view — month or week, tasks as spans and milestones as points, non-working days shaded. Opens beside the schedule rather than replacing it: a calendar and a Gantt answer different questions about the same week.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const result = openCalendar();
    return result ? { [result]: "calendar" } : { error: "The workspace is not ready yet." };
  },
});

register({
  name: "view.board",
  title: "Board",
  summary: "Show or hide the board view — cards grouped by a column, with optional swimlanes",
  description:
    "Toggle the board view — kanban over any dropdown, contact, symbol or checkbox column, with an optional second axis as swimlanes. ⚠ Dragging a card writes the grouping column's value and NEVER changes dates, because drag-to-reschedule would let anyone move a critical path from a phone.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const result = openBoard();
    return result ? { [result]: "board" } : { error: "The workspace is not ready yet." };
  },
});

register({
  name: "view.save",
  title: "Save this view…",
  summary: "Save the current way of looking at the sheet as a named view",
  description:
    "Save the current way of looking at the sheet as a named view \u2014 filter, search, sort, flatten, grouping, frozen count, link mode, timescale, bar labels, row height, split ratio, the Gantt's underlays and the visible COLUMN SELECTION. Views are objects saved WITH the sheet, not per-user layouts \u2014 the deliberate break from the established desktop schedulers. \u26a0 `shared` records intent only: permission is server-side per reader and there is no server until Phase 4.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    owner: z.string().optional().describe("A name. There are no accounts until Phase 4; nothing checks this"),
    shared: z.boolean().optional(),
  }),
  handler: ({ name, description, owner, shared }) => ({
    id: store().saveView(name, { description, owner, shared }),
  }),
});

register({
  name: "view.list",
  title: "Views…",
  summary: "The views saved on this sheet, and which one is the default",
  description: "The views saved on this sheet, and which one is the default.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, view } = store();
    return {
      current: { search: view.search, sort: view.sort.length, flatten: view.flatten },
      defaultViewId: sheet.defaultViewId,
      views: sheet.views.map((v) => ({
        id: v.id,
        name: v.name,
        description: v.description || null,
        owner: v.owner || null,
        shared: v.shared,
        isDefault: v.id === sheet.defaultViewId,
        filter: v.search || null,
        sorted: v.sort.length > 0,
      })),
    };
  },
});

register({
  name: "view.apply",
  title: "Apply a view",
  summary: "Restore a saved view — its filter, sort, grouping, timescale and the rest",
  description:
    "Restore a saved view \u2014 its filter, search, sort, flatten, grouping, frozen count, link mode, timescale, bar labels, row height, split ratio AND its column selection. \u26a0\u26a0 MOSTLY not undoable, and the exception is the one that matters: everything above is view state and never touches a cell, EXCEPT the column selection, which lives on the sheet and travels with the file \u2014 so a view that records one pushes a COMMIT and applying it CAN be undone. `view.columnVisible` says the same thing from the other side. \u26a0 Collapse and collapsed groups are deliberately NOT restored: which phases you have folded shut is where you are in the sheet, not what the view says about it.",
  kind: "mutate",
  params: z.object({ viewId: z.string() }),
  handler: ({ viewId }) => {
    if (!store().sheet.views.some((v) => v.id === viewId)) return { error: `No view "${viewId}"` };
    store().applyView(viewId);
    return { applied: viewId };
  },
});

register({
  name: "view.duplicate",
  title: "Duplicate a view…",
  summary: "Copy a view under a new name",
  description: "Copy a view under a new name.",
  kind: "mutate",
  params: z.object({ viewId: z.string(), name: z.string().min(1) }),
  handler: ({ viewId, name }) => {
    const id = store().duplicateView(viewId, name);
    return id ? { id } : { error: `No view "${viewId}"` };
  },
});

register({
  name: "view.delete",
  title: "Delete a view",
  summary: "Remove a saved view",
  description: "Remove a saved view. The sheet's rows and columns are untouched.",
  kind: "mutate",
  params: z.object({ viewId: z.string() }),
  handler: ({ viewId }) => {
    store().deleteView(viewId);
    return { deleted: viewId };
  },
});

// ---------------------------------------------------------------------------
// §12.1 — reports
// ---------------------------------------------------------------------------

/**
 * ⛔ Scope, by the owner's ruling (2026-09-23): a report covers THIS schedule. `model/report.ts`
 * says why and how the sources list grows later; every result carries a `scope` sentence so no
 * reader mistakes one schedule's report for a portfolio's.
 */
const reportParams = z.object({
  id: z.string().optional().describe("Omit to create. Pass an existing report's id to replace it whole."),
  name: z.string().min(1),
  description: z.string().optional(),
  columns: z.array(z.string()).optional().describe("Column NAMES, in order. Omit for every visible column."),
  filter: z
    .object({
      combinator: z.enum(["and", "or"]).optional(),
      conditions: z.array(z.object({ column: z.string(), op: z.string(), value: z.unknown().optional() })),
    })
    .optional(),
  groupBy: z.array(z.string()).optional().describe("Column names to group by, outermost first; each group carries subtotals."),
  sort: z.array(z.object({ column: z.string(), dir: z.enum(["asc", "desc"]) })).optional(),
  summaries: z
    .array(z.object({ column: z.string(), fn: z.enum(REPORT_SUMMARY_FNS) }))
    .optional()
    .describe("Summary rows: count, sum, average, min, max, earliest, latest, worst (a variance's or a float's bad end)."),
  includeSummaryRows: z.boolean().optional().describe("Also list rows that roll up children. Off by default — they would count the work twice."),
});

register({
  name: "report.save",
  title: "Save a report…",
  summary: "Create or replace a saved report on this schedule",
  description:
    "Create or replace a report — a saved query presented as rows: chosen columns (by NAME), a filter, grouping with subtotals, sort, and summary rows. Saved with the schedule, one undo step. ⚠ It covers this schedule only; reporting across schedules waits on what a Project is. A filter naming a column this schedule lacks makes the report refuse to run rather than widen.",
  kind: "mutate",
  params: reportParams,
  handler: (p) => {
    const existing = p.id ? (store().sheet.reports ?? []).find((r) => r.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No report ${p.id} on this schedule.` };
    const parsed = ReportSchema.safeParse({
      id: existing?.id ?? newId("report"),
      name: p.name,
      ...(p.description !== undefined ? { description: p.description } : {}),
      columns: p.columns ?? [],
      filter: { combinator: p.filter?.combinator ?? "and", conditions: p.filter?.conditions ?? [] },
      groupBy: p.groupBy ?? [],
      sort: p.sort ?? [],
      summaries: p.summaries ?? [],
      includeSummaryRows: p.includeSummaryRows ?? false,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    });
    if (!parsed.success) {
      return { error: `That report is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "report"} — ${i.message}`).join("; ")}.` };
    }
    store().saveReport(parsed.data);
    return { saved: parsed.data.id, name: parsed.data.name, created: !existing };
  },
});

register({
  name: "report.list",
  title: "Reports…",
  summary: "The reports saved on this schedule",
  description: "The reports saved on this schedule, with what each one asks.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    reports: (store().sheet.reports ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description ?? null,
      columns: r.columns,
      filters: r.filter.conditions.length,
      groupBy: r.groupBy,
      summaries: r.summaries.map((x) => `${x.fn} of ${x.column}`),
    })),
  }),
});

register({
  name: "report.run",
  title: "Run a report",
  summary: "Run a saved report against the schedule as it is now",
  description:
    "Run a saved report against the schedule as it stands — calculated dates and floats included — and return its rows, group subtotals, summary rows, and every column name that did not resolve. ⚠ Always carries `scope`: this schedule only.",
  kind: "read",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const { sheet, derived } = store();
    const report = (sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    const read = makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet));
    const result = runReport(sheet, report, read);
    return result.ok ? result : { error: result.error };
  },
});

register({
  name: "report.open",
  title: "Open a report",
  summary: "Open a saved report on screen, editable in place",
  description:
    "Open a saved report on screen — its rows, subtotals and summary rows over the schedule as it is now, with cells editable where the grid's are. For the data itself, use report.run.",
  kind: "read",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const report = (store().sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    useReportViewStore.getState().open(reportId);
    return { opened: "report", name: report.name };
  },
});

register({
  name: "report.delete",
  title: "Delete a report",
  summary: "Remove a saved report",
  description: "Remove a saved report. The schedule's rows and columns are untouched; one undo step brings it back.",
  kind: "mutate",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const report = (store().sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    store().deleteReport(reportId);
    return { deleted: reportId, name: report.name };
  },
});

// ---------------------------------------------------------------------------
// §12.2 — dashboards
// ---------------------------------------------------------------------------

/**
 * ⛔ One schedule's dashboard (owner's scope ruling, 2026-09-23), all eight of §12.2's widgets. The
 * data comes from `engine/dashboard.ts` through `dashboardInputsFor` — the same inputs the screen
 * and the printed page use.
 */
register({
  name: "dashboard.save",
  title: "Save a dashboard…",
  summary: "Create or replace a dashboard of widgets on this schedule",
  description:
    "Create or replace a dashboard: a grid of widgets — metric, chart (bar, column, stacked, line, area, pie, donut, scatter), sCurve, costSummary (budget at completion, the plan's total cost, planned value, earned value and actual cost at the data date — the figures cost.earnedValue reports), earnedValue (CPI and SPI, with the EAC and the programme's EAC formula named), resourceLoad (a heatmap of each resource's load by day, week or month against capacity, over-allocation in red with the figure — `unit`, and `resourceId` for one resource or null for all; the same reading as resource.load and levelling), report (an embedded saved report), gantt (a live Gantt through an output template), quality, shortcuts, text. Widgets read the schedule's work rows or a saved report's rows (`source.reportId`), columns by NAME. Saved with the schedule; one undo step. ⚠ This schedule only.",
  kind: "mutate",
  params: z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing dashboard's id to replace it whole."),
    name: z.string().min(1),
    description: z.string().optional(),
    columns: z.number().int().min(1).max(4).optional(),
    widgets: z.array(z.record(z.string(), z.unknown())).describe("Each needs `kind`; see the description for the kinds. `id` is assigned when omitted."),
  }),
  handler: (p) => {
    const existing = p.id ? (store().sheet.dashboards ?? []).find((d) => d.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No dashboard ${p.id} on this schedule.` };
    const parsed = DashboardSchema.safeParse({
      id: existing?.id ?? newId("dashboard"),
      name: p.name,
      ...(p.description !== undefined ? { description: p.description } : {}),
      columns: p.columns ?? existing?.columns ?? 3,
      widgets: p.widgets.map((w: Record<string, unknown>) => ({ ...w, id: typeof w.id === "string" ? w.id : newId("widget") })),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    });
    if (!parsed.success) {
      return { error: `That dashboard is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "dashboard"} — ${i.message}`).join("; ")}.` };
    }
    store().saveDashboard(parsed.data);
    return { saved: parsed.data.id, name: parsed.data.name, widgets: parsed.data.widgets.length, created: !existing };
  },
});

register({
  name: "dashboard.list",
  title: "Dashboards…",
  summary: "The dashboards saved on this schedule",
  description: "The dashboards saved on this schedule, with their widgets' kinds.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    dashboards: (store().sheet.dashboards ?? []).map((d) => ({ id: d.id, name: d.name, columns: d.columns, widgets: d.widgets.map((w) => w.kind) })),
  }),
});

register({
  name: "dashboard.data",
  title: "Read a dashboard",
  summary: "Every widget's data, as the dashboard shows it now",
  description:
    "Every widget of a dashboard, computed against the schedule as it stands — the same numbers the screen and the printed page draw — each with the notes that say what it could not show. ⚠ Carries `scope`: this schedule only.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: ({ dashboardId }) => {
    const { sheet, derived } = store();
    const dashboard = (sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    return dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id));
  },
});

register({
  name: "dashboard.open",
  title: "Open a dashboard",
  summary: "Show a saved dashboard on screen",
  description: "Show a saved dashboard on screen. For its numbers, use dashboard.data.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: ({ dashboardId }) => {
    const dashboard = (store().sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    useDashboardViewStore.getState().open(dashboardId);
    return { opened: "dashboard", name: dashboard.name };
  },
});

register({
  name: "dashboard.exportPdf",
  title: "Export dashboard as PDF…",
  summary: "Print a dashboard to a vector PDF, on as many pages as it needs",
  description:
    "Print a dashboard to an A3-landscape vector PDF (rows that do not fit carry on to the next page), drawn by the plotter from the SAME widget data the screen shows (dashboard.data). Charts are redrawn as vectors; a Gantt widget is plotted through its output template; a text widget's web-address image is fetched and embedded (PNG or JPEG, up to 5 MB), and when it cannot be, the widget's printed note says why. Returns the PDF base64-encoded.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: async ({ dashboardId }) => {
    const { sheet, derived } = store();
    const dashboard = (sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    // ⚠ A text widget's web-address picture is FETCHED here and drawn as bytes: the PDF writer
    // embeds only a data URL and silently dropped the address. When it cannot be fetched, the
    // widget's printed note says why (`widgetImages.ts`). The screen's data is not touched.
    const data = await withPrintableImages(dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id)));
    const gantt = new Map<string, PlottedPage>();
    for (const w of dashboard.widgets) {
      if (w.kind !== "gantt") continue;
      const ctx = await readyPlotContext(w.templateId ?? undefined);
      if ("error" in ctx) continue; // the page says "No Gantt could be plotted"
      const first = plot(ctx.input).pages[0];
      if (first) gantt.set(w.id, first);
    }
    const pages = dashboardPages({ data, family: SHIPPED_FAMILY, gantt, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return { template: dashboard.name, pages: pages.length, bytes: bytes.length, base64: btoa(binary) };
  },
});

register({
  name: "view.dashboard",
  title: "Dashboard",
  summary: "Show or hide a dashboard — the first one on this schedule, or the Dashboards panel if there is none",
  description:
    "Toggle the dashboard view (`Mod+5`): closes the open dashboard, otherwise opens the first one saved on this schedule — or, when there is none yet, the Dashboards panel to write one.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const view = useDashboardViewStore.getState();
    if (view.openId) {
      view.close();
      return { closed: "dashboard" };
    }
    const first = (store().sheet.dashboards ?? [])[0];
    if (first) {
      view.open(first.id);
      return { opened: "dashboard", name: first.name };
    }
    openPanel("dashboards");
    return { opened: "dashboards" };
  },
});

register({
  name: "dashboard.delete",
  title: "Delete a dashboard",
  summary: "Remove a saved dashboard",
  description: "Remove a saved dashboard. The schedule is untouched; one undo step brings it back.",
  kind: "mutate",
  params: z.object({ dashboardId: z.string() }),
  handler: ({ dashboardId }) => {
    const dashboard = (store().sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    store().deleteDashboard(dashboardId);
    return { deleted: dashboardId, name: dashboard.name };
  },
});

// ---------------------------------------------------------------------------
// §12.10 — packs
// ---------------------------------------------------------------------------

/** What a pack snapshot holds: the finished pages, where each section starts, and the schedule it printed. */
interface PackContent {
  pages: PlottedPage[];
  sections: { number: string; title: string; kind: string; firstPage: number; pageCount: number }[];
  rows: PackRowState[];
  problems: string[];
}

function pdfOf(pages: PlottedPage[]): { pages: number; bytes: number; base64: string } {
  const bytes = pagesToPdf(pages, { library: faceLibrary() });
  return { pages: pages.length, bytes: bytes.length, base64: bytesToBase64(bytes) };
}

/** The plotter as a pack drives it — `output.exportPdf`'s own path, with the rows and provenance a pack sets. */
const packPlot: PackDeps["plotPages"] = async (templateId, { sheet, snapshotName }) => {
  const ctx = await readyPlotContext(templateId ?? undefined);
  if ("error" in ctx) return { error: ctx.error ?? "The output template could not be readied." };
  return plot({ ...ctx.input, ...(sheet ? { sheet } : {}), snapshotName }).pages;
};

/**
 * §12.10 — produce a pack and FREEZE it (owner's ruling: the pages, not the data), as a §12.3
 * snapshot numbered with the pack's others. One click, and the snapshot is what reprints.
 */
async function takePackSnapshot(packId: string, name?: string): Promise<Record<string, unknown>> {
  const { sheet, derived } = store();
  const pack = (sheet.packs ?? []).find((p) => p.id === packId);
  if (!pack) return { error: `No pack ${packId} on this schedule.` };
  if (pack.parts.length === 0 && !pack.cover) return { error: `"${pack.name}" has nothing in it yet — add a part first.` };
  const dataDate = sheet.schedule.dataDate ?? null;
  const number = nextNumber(sheet.snapshots ?? [], pack.id);
  const snapshotName = name?.trim() || defaultName(pack.name, number, dataDate);
  await ensureFamilyLoaded(SHIPPED_FAMILY);
  const produced = await producePack(pack, snapshotName, { sheet, derived, plotPages: packPlot, family: SHIPPED_FAMILY, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined, pool: useResourcePoolStore.getState().pool });
  const content: PackContent = { pages: produced.assembled.pages, sections: produced.assembled.sections, rows: produced.rows, problems: produced.problems };
  const snapshot: Snapshot = SnapshotSchema.parse({
    id: newId("snapshot"),
    kind: "pack",
    sourceId: pack.id,
    sourceName: pack.name,
    number,
    name: snapshotName,
    dataDate,
    takenAt: new Date().toISOString(),
    content,
  });
  store().addSnapshot(snapshot);
  return { taken: snapshot.id, name: snapshot.name, number, dataDate, pages: content.pages.length, sections: content.sections, problems: content.problems };
}

register({
  name: "pack.save",
  title: "Save a report pack…",
  summary: "Create or replace a report pack: cover, contents and an ordered list of parts",
  description:
    "Create or replace a pack — an ordered set of outputs produced as ONE document. Branding: title, subtitle, organisation, logo (data URL), accent colour, and the page size of the pack's own pages (" +
    PACK_PAGE_SIZES.join(", ") +
    "); `cover` and `contents` switch those pages on. Parts, in order, each with optional `title` and `appendix` (appendices print last, lettered): narrative {text}, programme {templateId}, milestones {templateId}, milestoneMap {mapId — a milestone map printed as it looks; omit for the first}, lookahead {weeks}, report {reportId}, dashboard {dashboardId}, sCurve {unit}, quality, changes (the change register — what moved since this pack was last produced). A programme or milestone part plots at ITS template's page size. Saved with the schedule; one undo step.",
  kind: "mutate",
  params: z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing pack's id to replace it whole."),
    name: z.string().min(1),
    title: z.string().optional(),
    subtitle: z.string().optional(),
    organisation: z.string().optional(),
    logo: z.string().nullable().optional(),
    accent: z.string().optional(),
    size: z.enum(PACK_PAGE_SIZES).optional(),
    cover: z.boolean().optional(),
    contents: z.boolean().optional(),
    parts: z.array(z.record(z.string(), z.unknown())).describe("Each needs `kind`; see the description. `id` is assigned when omitted."),
  }),
  handler: (p) => {
    const existing = p.id ? (store().sheet.packs ?? []).find((x) => x.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No pack ${p.id} on this schedule.` };
    const { id: _id, parts, ...fields } = p;
    const defined = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const parsed = PackSchema.safeParse({
      ...(existing ?? {}),
      ...defined,
      id: existing?.id ?? newId("pack"),
      parts: parts.map((x: Record<string, unknown>) => ({ ...x, id: typeof x.id === "string" ? x.id : newId("packPart") })),
    });
    if (!parsed.success) {
      return { error: `That pack is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "pack"} — ${i.message}`).join("; ")}.` };
    }
    const unknown = packReferenceProblems(parsed.data);
    if (unknown.length) return { error: `That pack names things this schedule does not have: ${unknown.join("; ")}.` };
    store().savePack(parsed.data);
    return { saved: parsed.data.id, name: parsed.data.name, parts: parsed.data.parts.length, created: !existing };
  },
});

/** A part naming a report, dashboard or template that is not there — refused at save, not discovered at print. */
function packReferenceProblems(pack: Pack): string[] {
  const { sheet } = store();
  return pack.parts.flatMap((part, i) => {
    const at = `part ${i + 1} (${part.kind})`;
    // ⚠ An empty id is a part nobody finished filling in — said as that, not as "no report ".
    if (part.kind === "report" && !part.reportId) return [`${at}: choose which report it prints`];
    if (part.kind === "dashboard" && !part.dashboardId) return [`${at}: choose which dashboard it prints`];
    if (part.kind === "report" && !(sheet.reports ?? []).some((r) => r.id === part.reportId)) return [`${at}: no report ${part.reportId}`];
    if (part.kind === "dashboard" && !(sheet.dashboards ?? []).some((d) => d.id === part.dashboardId)) return [`${at}: no dashboard ${part.dashboardId}`];
    if ((part.kind === "programme" || part.kind === "milestones") && part.templateId && !plotTemplate(part.templateId)) return [`${at}: no output template ${part.templateId}`];
    if (part.kind === "milestoneMap" && part.mapId && !(sheet.milestoneMaps ?? []).some((m) => m.id === part.mapId)) return [`${at}: no milestone map ${part.mapId}`];
    return [];
  });
}

register({
  name: "pack.list",
  title: "Report packs…",
  summary: "The report packs saved on this schedule",
  description: "The packs saved on this schedule, with their parts in print order, and how many times each has been produced.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet } = store();
    return {
      packs: (sheet.packs ?? []).map((x) => ({
        id: x.id,
        name: x.name,
        parts: x.parts.map((part) => part.kind),
        produced: snapshotsOf(sheet.snapshots ?? [], x.id).length,
      })),
    };
  },
});

register({
  name: "pack.produce",
  title: "Produce a report pack",
  summary: "Produce a pack as one document and freeze it, so it reprints identically",
  description:
    "Produce a pack from the schedule as it is now — cover, contents, every part, with section and page numbers running across the whole document — and FREEZE the finished pages as a snapshot (\"<name> #N, data date D\"). Reprinting it later (snapshot.export, pack.exportZip) gives the same pages, whatever changes in the schedule, its templates or the app. Returns the snapshot and each section's first page.",
  kind: "mutate",
  params: z.object({ packId: z.string(), name: z.string().optional().describe("Omit for \"<name> #N, data date D\".") }),
  handler: ({ packId, name }) => takePackSnapshot(packId, name),
});

register({
  name: "pack.exportZip",
  title: "Export a report pack as one file per part…",
  summary: "A produced pack as a ZIP, one PDF per section",
  description:
    "One file per component: a produced pack (a pack snapshot) as a ZIP holding one PDF per section, in print order (01 Cover.pdf, 02 Contents.pdf, 03 1 Programme.pdf …), from the FROZEN pages — page numbers are the whole pack's. Returns the ZIP base64-encoded.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    if (s.kind !== "pack") return { error: `"${s.name}" is a ${s.kind} snapshot; only a produced pack exports one file per part.` };
    const c = s.content as PackContent;
    const safe = (t: string) => t.replace(/[\\/:*?"<>|]+/g, "-").trim() || "Section";
    const files = c.sections.map((sec, i) => ({
      // The cover is filed as "Cover" — its title is the pack's, which says nothing about which file it is.
      name: `${String(i + 1).padStart(2, "0")} ${safe(sec.kind === "cover" ? "Cover" : sec.number ? `${sec.number} ${sec.title}` : sec.title)}.pdf`,
      data: pagesToPdf(c.pages.slice(sec.firstPage - 1, sec.firstPage - 1 + sec.pageCount), { library: faceLibrary() }),
    }));
    // ⚠ The zip's dates are the snapshot's, never now: the same pack zips to the same bytes.
    const zip = zipFiles(files, new Date(s.takenAt));
    return { name: s.name, files: files.map((f) => f.name), bytes: zip.length, base64: bytesToBase64(zip) };
  },
});

register({
  name: "pack.delete",
  title: "Delete a report pack",
  summary: "Remove a saved report pack — the packs it produced stay",
  description: "Remove a saved pack. Its produced packs (snapshots) are kept — they are the record of what was issued. One undo step brings it back.",
  kind: "mutate",
  params: z.object({ packId: z.string() }),
  handler: ({ packId }) => {
    const pack = (store().sheet.packs ?? []).find((x) => x.id === packId);
    if (!pack) return { error: `No pack ${packId} on this schedule.` };
    store().deletePack(packId);
    return { deleted: packId, name: pack.name };
  },
});

// ---------------------------------------------------------------------------
// §12.3 — snapshots
// ---------------------------------------------------------------------------

/**
 * ⛔ A snapshot stores the RESULT, never the query (see `model/snapshot.ts`): re-running a report
 * to show last month's snapshot would restate it against today's schedule. A dashboard snapshot
 * also keeps the Gantt pages it drew, so its PDF prints what was frozen, not today's plot.
 */
register({
  name: "snapshot.take",
  title: "Take a snapshot",
  summary: "Freeze a report, dashboard or report pack as a dated, named, unchangeable record",
  description:
    "Freeze a report or dashboard as a snapshot — dated (the schedule's data date), numbered per source (#1, #2 …), named (default: \"<name> #N, data date D\") and immutable. It keeps what the report or dashboard SHOWED; opening it later never recalculates. Snapshots feed dashboards' trend arrows and the S-curve's earned/actual history. A `pack` source PRODUCES the pack and freezes its finished pages (the same as pack.produce).",
  kind: "mutate",
  params: z.object({
    source: z.enum(SNAPSHOT_KINDS),
    id: z.string(),
    name: z.string().optional().describe("Omit for the default: \"<name> #N, data date D\"."),
  }),
  handler: async ({ source, id, name }) => {
    if (source === "pack") return takePackSnapshot(id, name);
    const { sheet, derived } = store();
    const dataDate = sheet.schedule.dataDate ?? null;
    let sourceName: string;
    let content: unknown;
    if (source === "report") {
      const report = (sheet.reports ?? []).find((r) => r.id === id);
      if (!report) return { error: `No report ${id} on this schedule.` };
      const result = runReport(sheet, report, makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet)));
      if (!result.ok) return { error: `"${report.name}" cannot run, so there is nothing to freeze: ${result.error}` };
      sourceName = report.name;
      content = { result };
    } else {
      const dashboard = (sheet.dashboards ?? []).find((d) => d.id === id);
      if (!dashboard) return { error: `No dashboard ${id} on this schedule.` };
      // ⚠⚠ DELIBERATE: a text widget's web-address picture is fetched NOW and frozen as a data URL,
      // so the snapshot holds the image BYTES (up to `MAX_WIDGET_IMAGE_BYTES`), not the address. A
      // frozen dashboard that printed whatever the address serves next month would not be frozen —
      // and its PDF, drawn from this data by `snapshot.export`, could not print an address at all.
      // When the fetch fails, the address and a note saying why are what is frozen instead.
      const data = await withPrintableImages(dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id)));
      // ⚠ The frozen Gantt's title block says WHICH snapshot it is (§12.11's provenance), not
      // "Live data" — the plotter prints whichever it is told.
      // ⚠ Numbered from the store AFTER the image fetch above, not from `sheet`: that await can take
      // seconds, and a second take in the meantime would otherwise be given the same "#N".
      const number = nextNumber(store().sheet.snapshots ?? [], id);
      const snapshotName = name?.trim() || defaultName(dashboard.name, number, dataDate);
      const gantt: Record<string, PlottedPage> = {};
      for (const w of dashboard.widgets) {
        if (w.kind !== "gantt") continue;
        const ctx = await readyPlotContext(w.templateId ?? undefined);
        if ("error" in ctx) continue;
        const first = plot({ ...ctx.input, snapshotName }).pages[0];
        if (first) gantt[w.id] = first;
      }
      sourceName = dashboard.name;
      content = { data, gantt };
    }
    const number = nextNumber(store().sheet.snapshots ?? [], id);
    const snapshot = SnapshotSchema.parse({
      id: newId("snapshot"),
      kind: source,
      sourceId: id,
      sourceName,
      number,
      name: name?.trim() || defaultName(sourceName, number, dataDate),
      dataDate,
      takenAt: new Date().toISOString(),
      content,
    });
    store().addSnapshot(snapshot);
    return { taken: snapshot.id, name: snapshot.name, number, dataDate };
  },
});

register({
  name: "snapshot.list",
  title: "Snapshots…",
  summary: "The snapshots on this schedule, newest first",
  description: "The snapshots on this schedule, optionally of one report or dashboard, newest first.",
  kind: "read",
  params: z.object({ sourceId: z.string().optional() }),
  handler: ({ sourceId }) => {
    const all = store().sheet.snapshots ?? [];
    const list = sourceId ? snapshotsOf(all, sourceId) : [...all].sort((a, b) => b.takenAt.localeCompare(a.takenAt));
    return { snapshots: list.map((s) => ({ id: s.id, kind: s.kind, source: s.sourceName, number: s.number, name: s.name, dataDate: s.dataDate, takenAt: s.takenAt })) };
  },
});

register({
  name: "snapshot.read",
  title: "Read a snapshot",
  summary: "What a snapshot froze — its rows or widgets, exactly as they were",
  description: "What a snapshot froze, exactly as it was: a report's result or a dashboard's widget data. Never recalculated.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    // ⚠ A pack's content is its PAGES — drawing ops by the thousand. What it froze is said by its
    // sections and problems; the pages come out through snapshot.export / pack.exportZip.
    if (s.kind === "pack") {
      const c = s.content as PackContent;
      return { name: s.name, kind: s.kind, dataDate: s.dataDate, takenAt: s.takenAt, pages: c.pages.length, sections: c.sections, problems: c.problems };
    }
    return { name: s.name, kind: s.kind, dataDate: s.dataDate, takenAt: s.takenAt, content: s.content };
  },
});

register({
  name: "snapshot.compare",
  title: "Compare snapshots",
  summary: "What changed between two snapshots of the same report or dashboard",
  description:
    "Compare two snapshots of the SAME report or dashboard, earlier then later: rows added, removed and changed (by column NAME) and summary changes for a report; each widget's changed numbers for a dashboard. Compares what was frozen, never today's schedule.",
  kind: "read",
  params: z.object({ earlierId: z.string(), laterId: z.string() }),
  handler: ({ earlierId, laterId }) => {
    const all = store().sheet.snapshots ?? [];
    const a = all.find((x) => x.id === earlierId);
    const b = all.find((x) => x.id === laterId);
    if (!a || !b) return { error: "One of those snapshots is not on this schedule." };
    if (a.sourceId !== b.sourceId) return { error: `"${a.name}" and "${b.name}" are snapshots of different ${a.kind}s; only snapshots of the same one compare.` };
    const [earlier, later] = a.number <= b.number ? [a, b] : [b, a];
    if (a.kind === "pack") {
      // Two productions of one pack: what the schedule did between them — §12.10's change register.
      const changes = changeRegister((earlier.content as PackContent).rows, (later.content as PackContent).rows);
      return { kind: "pack", earlier: earlier.name, later: later.name, changes };
    }
    if (a.kind === "report") {
      const ea = (earlier.content as { result: Extract<ReportResult, { ok: true }> }).result;
      const lb = (later.content as { result: Extract<ReportResult, { ok: true }> }).result;
      return { kind: "report", earlier: earlier.name, later: later.name, ...compareReports(ea, lb) };
    }
    const ea = (earlier.content as { data: DashboardData }).data;
    const lb = (later.content as { data: DashboardData }).data;
    return { kind: "dashboard", earlier: earlier.name, later: later.name, ...compareDashboards(ea, lb) };
  },
});

register({
  name: "snapshot.open",
  title: "Open a snapshot",
  summary: "Show a frozen snapshot on screen",
  description: "Show a snapshot on screen, frozen — marked as a snapshot, with its date, and never recalculated.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    useSnapshotViewStore.getState().open(snapshotId);
    return { opened: "snapshot", name: s.name };
  },
});

register({
  name: "snapshot.export",
  title: "Export a snapshot…",
  summary: "Export a snapshot: a report as CSV, a dashboard as PDF",
  description:
    "Export a snapshot from what was FROZEN: a report snapshot as CSV (its rows as shown, then its summaries), a dashboard snapshot as a vector PDF drawn from its frozen widgets and Gantt pages.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    if (s.kind === "pack") {
      // ⛔ The FROZEN pages, exactly as produced — reprinting last month's pack is this, not a re-run.
      return { template: s.name, ...pdfOf((s.content as PackContent).pages) };
    }
    if (s.kind === "report") {
      return { name: s.name, csv: reportCsv((s.content as { result: Extract<ReportResult, { ok: true }> }).result) };
    }
    const content = s.content as { data: DashboardData; gantt?: Record<string, PlottedPage> };
    const pages = dashboardPages({
      data: { ...content.data, scope: `${content.data.scope} Snapshot: ${s.name}, taken ${s.takenAt.slice(0, 10)}.` },
      family: SHIPPED_FAMILY,
      gantt: new Map(Object.entries(content.gantt ?? {})),
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return { template: s.name, pages: pages.length, bytes: bytes.length, base64: btoa(binary) };
  },
});

register({
  name: "snapshot.delete",
  title: "Delete a snapshot",
  summary: "Remove a snapshot — its number is never reused",
  description: "Remove a snapshot. One undo step brings it back; its number is never reused, so #15 after a deleted #14 still says a month is missing.",
  kind: "mutate",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    store().deleteSnapshot(snapshotId);
    return { deleted: snapshotId, name: s.name };
  },
});

register({
  name: "view.setDefault",
  title: "Set as the sheet default",
  summary: "Which view a sheet opens on, or none",
  description:
    "A sheet's default view. Pass null to clear it. Per-role defaults need roles, which are Phase 4.",
  kind: "mutate",
  params: z.object({ viewId: z.string().nullable() }),
  handler: ({ viewId }) => {
    store().setDefaultView(viewId);
    return { defaultViewId: store().sheet.defaultViewId };
  },
});

/** The presets in words — "1, 2, 3, 4, 6, 8 and 12". */
const PRESET_WORDS = `${LOOKAHEAD_PRESETS.slice(0, -1).join(", ")} and ${LOOKAHEAD_PRESETS[LOOKAHEAD_PRESETS.length - 1]}`;

/**
 * The look-ahead's parameters — ONE schema, so the export cannot be asked for a different window
 * than the list. ⚠ Every field is optional and an omitted one is the schedule's REMEMBERED setting
 * (`Sheet.lookAhead`, 2026-10-03) — so an agent asking for "the look-ahead" gets the one the
 * site agreed to read, and the defaults of a schedule nobody has touched are the old ones exactly
 * (3 weeks from the data date, predecessors on).
 */
const LOOKAHEAD_PARAMS = z.object({
  weeks: z.number().positive().optional().describe(`Window length in weeks. The presets are ${PRESET_WORDS}. Omitted: the schedule's remembered length`),
  days: z.number().int().min(1).max(LOOKAHEAD_MAX_DAYS).optional().describe("Window length in days, instead of weeks"),
  start: z.enum(LOOKAHEAD_STARTS).optional().describe("Where the window opens: dataDate (the default), today, or nextMonday"),
  offsetWeeks: z.number().int().optional().describe("Whole weeks the window is stepped from where it opens (negative is earlier). Omitted: the step the view is using now"),
  dataDate: z.string().optional().describe("Defaults to the sheet's data date, then the project start"),
  groupBy: z.string().nullable().optional().describe("Column id — area, contractor, trade, anything; null for one list"),
  includePredecessors: z.boolean().optional(),
});
type LookaheadParams = z.infer<typeof LOOKAHEAD_PARAMS>;

/** The remembered settings with a call's overrides on top. ⚠ Not written anywhere — reads stay reads. */
function settingsWith(p: LookaheadParams): LookaheadSettings | { error: string } {
  if (p.weeks !== undefined && p.days !== undefined) return { error: "Give the window in weeks or in days, not both." };
  const saved = LookaheadSettingsSchema.parse(store().sheet.lookAhead ?? {});
  return {
    ...saved,
    ...(p.weeks !== undefined ? { length: p.weeks, unit: "weeks" as const } : {}),
    ...(p.days !== undefined ? { length: p.days, unit: "days" as const } : {}),
    ...(p.start !== undefined ? { start: p.start } : {}),
    ...(p.groupBy !== undefined ? { groupBy: p.groupBy } : {}),
    ...(p.includePredecessors !== undefined ? { includePredecessors: p.includePredecessors } : {}),
  };
}

/**
 * The look-ahead every action answers from, built once.
 *
 * ⚠ The readers come from `lookaheadReaders` — the same set the panel and the
 * pack take — so a flag the panel shows is a flag the workbook carries.
 * ⚠ Through `lookaheadFor`, the one entry point the panel and the main view's look-ahead mode use,
 * so "the look-ahead" is the same window whichever door asked for it.
 */
function buildLookahead(p: LookaheadParams) {
  const { sheet, derived } = store();
  if (!derived) return { error: "This sheet has no schedule enabled." };
  const settings = settingsWith(p);
  if ("error" in settings) return settings;
  const built = lookaheadFor(sheet, derived, settings, {
    today: localToday(),
    offsetWeeks: p.offsetWeeks ?? store().view.lookAhead?.offsetWeeks ?? 0,
    ...(p.dataDate ? { dataDate: p.dataDate } : {}),
    ...lookaheadReaders(sheet, useResourcePoolStore.getState().pool),
  });
  return { sheet, derived, settings, ...built, fallback: built.dataDateIsFallback };
}

/** What every look-ahead action says about the window it used — so an answer always names its anchor. */
function windowSummary(settings: LookaheadSettings, w: LookaheadWindow, fallback: boolean) {
  return {
    window: `${w.from} → ${w.to}`,
    length: lengthLabel(settings),
    anchoredTo: anchorLabel(w, { dataDateIsFallback: fallback }),
    offsetWeeks: w.offsetWeeks,
  };
}

register({
  name: "schedule.lookAhead",
  title: "Look-ahead…",
  summary: "A rolling window from the data date: what is active or starting, and the unstarted work holding it up",
  description:
    "The construction working artifact: a rolling window — from the data date, today or next Monday, stepped by whole weeks — showing what is active or starting, PLUS the unstarted predecessors holding it up, which is the part a plain date filter hides. Grouped by any column. Each row carries its constraint flags — what would stop it starting, from this schedule's own data: an unfinished predecessor, a start constraint after the data date, the date a resource with a lead time has to be ordered by, or nobody assigned while resourcing is on. Open RFIs, submittals, permits and document approvals are kept in Record and are not flagged here. Omitted parameters are the schedule's remembered look-ahead settings (schedule.setLookAhead).",
  kind: "read",
  params: LOOKAHEAD_PARAMS,
  handler: (params) => {
    const built = buildLookahead(params);
    if ("error" in built) return built;
    const { la } = built;
    return {
      ...windowSummary(built.settings, built.window, built.fallback),
      counts: la.counts,
      groups: la.groups.map((g) => ({
        group: g.key,
        rows: g.rows.map((r) => ({
          name: r.name,
          reason: r.reason,
          start: r.start,
          finish: r.finish,
          totalFloat: r.totalFloat,
          critical: r.critical,
          // §5.5's foreman fields. Omitted rather than sent as null, so an agent
          // reading the result is not told a row has no crew when nobody asked.
          ...(r.crew ? { crew: r.crew } : {}),
          ...(r.owner ? { owner: r.owner } : {}),
          // The sentence a foreman needs: what this is holding up.
          blocking: r.blocking.map(
            (id) => la.rows.find((x) => x.rowId === id)?.name ?? id,
          ),
          // §5.5's constraint flags. ⚠ ALWAYS present, unlike crew: they are
          // computed for every row, so an empty list is an answer, not silence.
          constraints: r.flags.map((f) => ({ kind: f.kind, text: f.text })),
        })),
      })),
    };
  },
});

register({
  name: "schedule.exportLookAheadXlsx",
  title: "Export the look-ahead as a spreadsheet…",
  summary: "The look-ahead as a spreadsheet, with each row's constraints in its own column",
  description:
    "The look-ahead as an .xlsx workbook: the same window, rows and grouping as the look-ahead, one row per task — why it is there, its dates, float, crew, owner, what it is holding up, and a Constraints column listing what would stop it starting. The first row states the window and the data date it rolled from. Values only, no formulas. Returns the workbook base64-encoded, because it is bytes and JSON is not.",
  kind: "read",
  params: LOOKAHEAD_PARAMS,
  handler: (params) => {
    const built = buildLookahead(params);
    if ("error" in built) return built;
    const { sheet, la, dataDate, fallback, settings } = built;
    const report = new ReportBuilder("XLSX", "export");
    const groupBy = settings.groupBy;
    const bytes = toLookaheadXlsx({
      la,
      sheetName: sheet.name,
      dataDate,
      dataDateIsFallback: fallback,
      groupName: groupBy ? (sheet.columns.find((c) => c.id === groupBy)?.name ?? null) : null,
      now: Date.now(),
      report,
    });
    const fidelity = report.build(la.rows.length);
    return {
      filename: `${sheet.name || "schedule"} look-ahead ${la.from}.xlsx`,
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      artifact: "xlsx" as const,
      rows: la.rows.length,
      bytes: bytes.length,
      summary: summarize(fidelity),
      fidelity,
      // ⚠ Named so nobody mistakes it for text, as `file.exportXlsx` does.
      base64: bytesToBase64(bytes),
    };
  },
});

/**
 * The settings `schedule.setLookAhead` and `view.lookAhead` both write — ONE parser for both.
 * ⚠ Whole numbers here, unlike the read's `weeks`: a remembered length is what a person picked from
 * a preset or typed into a labelled field, and neither produces 2.5 weeks.
 */
const LOOKAHEAD_SET_PARAMS = z.object({
  weeks: z.number().int().min(1).max(Math.floor(LOOKAHEAD_MAX_DAYS / 7)).optional().describe(`Window length in weeks — the presets are ${PRESET_WORDS}, any whole number up to 52 is allowed`),
  days: z.number().int().min(1).max(LOOKAHEAD_MAX_DAYS).optional().describe("Window length in days, instead of weeks"),
  start: z.enum(LOOKAHEAD_STARTS).optional().describe("Where the window opens: dataDate, today, or nextMonday"),
  groupBy: z.string().nullable().optional().describe("Column id to group by, or null for one list"),
  includePredecessors: z.boolean().optional(),
  printSize: z.enum(LOOKAHEAD_PRINT_SIZES).optional().describe("The wall print's page size"),
  step: z.number().int().optional().describe("Step the window by this many whole weeks (negative is earlier). Not saved"),
  offsetWeeks: z.number().int().optional().describe("Set the step outright; 0 puts the window back on its anchor. Not saved"),
});
type LookaheadSetParams = z.infer<typeof LOOKAHEAD_SET_PARAMS>;

/** Write what a set call asked for. Returns a refusal, or nothing. */
function applyLookaheadSettings(p: LookaheadSetParams): { error: string } | null {
  if (p.weeks !== undefined && p.days !== undefined) return { error: "Give the window in weeks or in days, not both." };
  if (p.step !== undefined && p.offsetWeeks !== undefined) return { error: "Give step or offsetWeeks, not both." };
  if (typeof p.groupBy === "string" && !store().sheet.columns.some((c) => c.id === p.groupBy)) {
    return { error: `No column "${p.groupBy}" on this sheet to group by.` };
  }
  const patch: Partial<LookaheadSettings> = {
    ...(p.weeks !== undefined ? { length: p.weeks, unit: "weeks" as const } : {}),
    ...(p.days !== undefined ? { length: p.days, unit: "days" as const } : {}),
    ...(p.start !== undefined ? { start: p.start } : {}),
    ...(p.groupBy !== undefined ? { groupBy: p.groupBy } : {}),
    ...(p.includePredecessors !== undefined ? { includePredecessors: p.includePredecessors } : {}),
    ...(p.printSize !== undefined ? { printSize: p.printSize } : {}),
  };
  if (Object.keys(patch).length) store().setLookAheadSettings(patch);
  if (p.step !== undefined) store().stepLookAhead(p.step);
  if (p.offsetWeeks !== undefined) store().stepLookAhead(p.offsetWeeks, true);
  return null;
}

/** The window and rows the CURRENT settings and step open — what a set call reports back. */
function currentLookahead() {
  const built = buildLookahead({});
  if ("error" in built) return built;
  return { ...windowSummary(built.settings, built.window, built.fallback), settings: built.settings, rows: built.la.rows.length, counts: built.la.counts };
}

register({
  name: "schedule.setLookAhead",
  title: "Set the look-ahead window",
  summary: "Choose the look-ahead's length, where it starts, its grouping and whether predecessors come too — remembered with the schedule",
  description:
    `Change the look-ahead's settings. Length (weeks — the presets are ${PRESET_WORDS} — or days), start (dataDate, today or nextMonday), groupBy, includePredecessors and the wall print's printSize are REMEMBERED WITH THE SCHEDULE and saved in the file. They are not an undo step and undo does not roll them back: choosing a window is not an edit to the programme. step / offsetWeeks move the window by whole weeks and are NOT saved — they are where you are looking now, and the answer always says what the window is anchored to and how far it has been stepped. If the main view is showing the look-ahead, it follows.`,
  kind: "mutate",
  params: LOOKAHEAD_SET_PARAMS,
  handler: (params) => {
    if (!store().derived) return { error: "This sheet has no schedule enabled." };
    const refused = applyLookaheadSettings(params);
    if (refused) return refused;
    return currentLookahead();
  },
});

register({
  name: "view.lookAhead",
  title: "Show the look-ahead in the Gantt or Calendar",
  summary: "Put the main Gantt (with the grid) or the Calendar into look-ahead mode, or leave it",
  description:
    "Look-ahead mode for the MAIN view. on (the default): the schedule — grid and Gantt together — and the calendar show only the look-ahead's rows (the unstarted predecessors too when that setting is on, ringed in the danger colour), the Gantt's timescale is fitted to the window with the data date marked, the calendar opens on the window's weeks, and a banner names the window and what it is anchored to. `in` says which surface to bring forward (gantt, the default, or calendar). Any window parameter is applied and remembered first, exactly as schedule.setLookAhead does. on: false leaves the mode and restores the view exactly as it was — filter, sort, grouping, zoom, divider and which panels were open — because the mode never changed any of them. Esc with the schedule or calendar in front does the same.",
  kind: "mutate",
  params: LOOKAHEAD_SET_PARAMS.extend({
    on: z.boolean().optional().describe("true (the default) to show the look-ahead, false to leave it"),
    in: z.enum(LOOKAHEAD_TARGETS).optional().describe("Which surface to bring forward. Default gantt"),
  }),
  handler: ({ on, in: target, ...settings }) => {
    if (on === false) {
      const was = store().exitLookAhead();
      if (!was) return { on: false, note: "The look-ahead was not showing." };
      // ⚠ The dock back as it was — a calendar the look-ahead opened is closed again, and the
      // panel that was in front is in front again.
      if (was.restoreDock) applyDock(was.restoreDock);
      return { on: false, restored: true };
    }
    if (!store().derived) return { error: "This sheet has no schedule enabled, so there is no look-ahead to show." };
    const refused = applyLookaheadSettings(settings);
    if (refused) return refused;
    const into = target ?? "gantt";
    // ⚠ Captured every time, and the STORE keeps the first (`showLookAhead`): switching Gantt →
    // Calendar must still exit to the view from before either. One place decides that, not two —
    // a mutation run found this call site's own copy of the rule could never be told apart.
    const restoreDock = captureDock();
    let restoreSplit: number | null = null;
    if (into === "gantt") {
      // ⚠ A divider taken to the grid-only extreme hides the Gantt the button promised; open it to
      // the default and put it back on Exit.
      const split = store().view.splitRatio;
      if (split !== null && split >= 0.95) {
        restoreSplit = split;
        store().setSplitRatio(null);
      }
      openPanel("schedule");
    } else {
      showCalendar();
    }
    store().showLookAhead({ target: into, restoreDock, restoreSplit });
    const now = currentLookahead();
    return { on: true, in: into, ...now };
  },
});

register({
  name: "schedule.exportLookAheadPdf",
  title: "Export the look-ahead as a wall print (PDF)…",
  summary: "The look-ahead as a large-format PDF with bars over the window, plus each row's constraints in full",
  description:
    "The look-ahead as a PDF for the site wall: page 1 is the look-ahead plotted ONE PAGE WIDE on a large sheet (A1 unless printSize or the remembered setting says otherwise) — bars over the window, the data date marked, and the foreman's columns beside them: why each row is there, start, finish, crew, owner and constraints, with the type scaled up with the sheet so it reads from across a room. The pages after it list every row's constraints one per line, on A3 pages, because a plotted cell is a single line. The same window, rows and grouping as the look-ahead. Returns the document base64-encoded, because a PDF is bytes and JSON is not.",
  kind: "read",
  params: LOOKAHEAD_PARAMS.extend({
    printSize: z.enum(LOOKAHEAD_PRINT_SIZES).optional().describe("Page size for the wall sheet. Omitted: the remembered setting (A1 by default)"),
    templateId: z.string().optional().describe("The output template to take the house style from. Omitted: the active one"),
  }),
  handler: async ({ printSize, templateId, ...params }) => {
    const built = buildLookahead(params);
    if ("error" in built) return built;
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const settings = printSize ? { ...built.settings, printSize } : built.settings;
    const printInput = {
      sheet: built.sheet,
      result: built.derived,
      la: built.la,
      settings,
      window: built.window,
      dataDate: built.dataDate,
      dataDateIsFallback: built.fallback,
      template: ctx.template,
    };
    const out = plot({
      ...ctx.input,
      template: lookAheadPrintTemplate(printInput),
      sheet: lookAheadPrintSheet(printInput),
      result: windowedResult(built.derived, built.window),
      // ⚠ The data date as the look-ahead judged it, so the line on the sheet is the one the
      // constraints were measured against — and no underlays: a site plan is the programme's.
      dataDate: built.dataDate,
      underlays: [],
    });
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const title = `${lengthLabel(settings)} look-ahead — constraints`;
    const table = tablePages({
      table: lookaheadTable(title, built.la),
      style: { size: "A3 landscape", family: SHIPPED_FAMILY, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined },
    });
    // ⚠ Through `wallPrintPages`: the wall sheet's caption counts sheets, not this PDF's pages.
    const pages = wallPrintPages(out.pages, table);
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return {
      filename: `${built.sheet.name || "schedule"} look-ahead ${built.window.from}.pdf`,
      mime: "application/pdf",
      artifact: "pdf" as const,
      ...windowSummary(settings, built.window, built.fallback),
      printSize: settings.printSize,
      rows: built.la.rows.length,
      pages: pages.length,
      wallSheets: out.pages.length,
      bytes: bytes.length,
      // ⚠ Named so nobody mistakes it for text. It is a PDF, base64-encoded.
      base64: bytesToBase64(bytes),
      ...fontNoteOf(ctx.template),
    };
  },
});

// ---------------------------------------------------------------------------
// Output — spec.md §12
// ---------------------------------------------------------------------------

/** Everything §12 needs from the current sheet, assembled once. */
/**
 * The template a plot will use — the ONE place that decides, so
 * `readyPlotContext` below cannot resolve a different one from `plotContext`.
 */
function plotTemplate(templateId?: string) {
  const out = useOutputStore.getState();
  return out.templates.find((t) => t.id === (templateId ?? out.activeId));
}

/**
 * §12.7 — load the template's typeface, THEN build the context.
 *
 * ⚠⚠ **Order matters and it is the whole reason this exists.** `plotContext`
 * captures `faceMeasurer(template.type.family)` at build time, so a face that
 * arrives afterwards is a face the measurer never saw: the text would be fitted
 * with the fallback's metrics and drawn with the real one. `faceStore`'s own
 * header makes the same argument about load-at-start versus load-at-export.
 *
 * ⚠ A no-op unless the machine has the family and it is not loaded yet, and it
 * never fails a plot: an unavailable typeface falls back, said out loud by
 * `resolveFamily`, rather than refusing to produce a page.
 */
/** `{ fontNote }` when the template's typeface fell back — invariant 8, a substitution is said. */
function fontNoteOf(template: { type: { family: string } }): { fontNote?: string } {
  const note = fallbackNote(template.type.family, hasTauri());
  return note ? { fontNote: note } : {};
}

async function readyPlotContext(templateId?: string) {
  const t = plotTemplate(templateId);
  if (t) await ensureFamilyLoaded(t.type.family);
  return plotContext(templateId);
}

function plotContext(templateId?: string) {
  const { sheet, derived } = store();
  if (!derived) return { error: "This sheet has no schedule enabled." as const };
  const template = plotTemplate(templateId);
  if (!template) return { error: `No output template "${templateId}"` as const };
  const baseline = activeBaseline(sheet) ?? null;
  return {
    input: {
      template,
      sheet,
      result: derived,
      baseline,
      dataDate: sheet.schedule.dataDate ?? undefined,
      // §12.11 wants "who produced it" in the title block. Sequence has no user
      // identity until Phase 4 (§13), so it is left unset and the block omits
      // the line — inventing a name from the settings profile would put a
      // plausible falsehood on a contractual deliverable.
      // §12.11 — the embedded faces' measurer, so an action-driven plot fits its
      // text exactly as the preview does. Absent falls back to the estimator.
      // ⚠ The TEMPLATE'S family: text must be fitted in the face it will be
      // drawn in, or a brand typeface truncates at the shipped face's metrics.
      measure: faceMeasurer(template.type.family) ?? undefined,
      // §6.6 — the Gantt view's underlays, which are the view's and not the template's.
      underlays: store().view.underlays,
    } satisfies PlotInput,
    template,
  };
}

register({
  name: "output.listTemplates",
  title: "Output templates…",
  summary: "The output templates available, each owning its page setup, columns, timescale and styles",
  description:
    "The output templates available. A template owns page setup, columns, timescale, styles and its own filter, and owns NO data — which is why one sheet yields a 40-page A3 working schedule and a one-page board slide that cannot disagree.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { templates, activeId } = useOutputStore.getState();
    return {
      active: activeId,
      templates: templates.map((t) => ({
        id: t.id,
        name: t.name,
        family: t.family,
        page: `${t.page.sizeId} ${t.page.orientation}`,
        filter: t.search || null,
      })),
    };
  },
});

register({
  name: "output.selectTemplate",
  title: "Use output template",
  summary: "Make a template the active one for preview and export",
  description: "Make a template the active one for preview and export.",
  kind: "mutate",
  params: z.object({ templateId: z.string() }),
  handler: ({ templateId }) => {
    const found = useOutputStore.getState().templates.some((t) => t.id === templateId);
    if (!found) return { error: `No output template "${templateId}"` };
    useOutputStore.getState().setActive(templateId);
    return { active: templateId };
  },
});

/**
 * ⚠ **§12's whole template was panel-only** — page size, orientation, fit,
 * scale, the three timescale tiers, palette, bar height and shape, progress
 * style, milestone, baseline bar, row banding, the annotation defaults. Fifteen
 * hand-written setters in `OutputSettings` and not one action (invariant 9).
 *
 * ⚠ **Path-addressed, and NOT backed by a declaration tree.** §18's settings got
 * one action because `SETTINGS_TREE` already existed and the panel renders from
 * it. `OutputSettings` renders hand-written controls, so a tree here would be a
 * SECOND source of truth that drifts the first time someone adds a control.
 * `OutputTemplateSchema` is the declaration instead: `.strict()`, no `.catch()`
 * anywhere, so it genuinely rejects both bad values and bogus paths — which is
 * exactly what `UserSettings` could not do.
 */
register({
  name: "output.setTemplate",
  title: "Change an output template",
  summary: "Change one property of an output template",
  description:
    "Set any property of an output template by dotted path — `page.size`, `bar.height`, `timescale.tier1.unit`, and so on. Call `output.listTemplates` for the templates. ⚠ A SHIPPED family cannot be edited (it is the reference your own is compared against) — duplicate it first with `output.duplicateTemplate`. ⚠ An unknown path or a value the schema refuses is rejected with the reason, and nothing changes.",
  kind: "mutate",
  params: z.object({
    template: z.string().optional().describe("Name or id; omit for the active one"),
    path: z.string().describe("Dotted path, e.g. page.orientation"),
    value: z.unknown(),
  }),
  handler: ({ template, path, value }) => {
    const out = useOutputStore.getState();
    const t = template
      ? (out.templates.find((x) => x.id === template) ??
        out.templates.find((x) => x.name === template))
      : out.templates.find((x) => x.id === out.activeId);
    if (!t) return { error: `No template: ${template}` };
    // The panel greys its controls on exactly this test; the action must refuse
    // on the same one or the two disagree about what is editable.
    if (isTemplateLocked(t)) {
      return {
        error: `“${t.name}” is a shipped ${t.family} template and stays as it shipped. Duplicate it first.`,
      };
    }

    const next = writeTemplatePath(t, path, value);
    if (!next) return { error: `No such path: ${path}` };
    const parsed = OutputTemplateSchema.safeParse(next);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { error: `${path} rejected that value: ${issue?.message ?? "invalid"}` };
    }

    const was = readTemplatePath(t, path);
    out.update(t.id, parsed.data);
    return { template: t.name, path, value: readTemplatePath(parsed.data, path), was };
  },
});

register({
  name: "output.duplicateTemplate",
  title: "Duplicate output template…",
  summary: "Copy an output template under a new name",
  description:
    "Copy a template under a new name. Two families ship precisely because most people will only ever adjust a shipped one — so adjusting means duplicating, never editing what shipped.",
  kind: "mutate",
  params: z.object({ templateId: z.string(), name: z.string().min(1) }),
  handler: ({ templateId, name }) => {
    const from = useOutputStore.getState().templates.find((t) => t.id === templateId);
    if (!from) return { error: `No output template "${templateId}"` };
    return { id: useOutputStore.getState().duplicate(templateId, name) };
  },
});

register({
  name: "output.preview",
  title: "Preview output…",
  summary: "Plot the current schedule through a template and open the preview",
  description:
    "Plot the current schedule through a template and open the preview. Returns the page count and what the template's own filter removed, so an agent can see the shape of the artifact without rendering it.",
  kind: "read",
  params: z.object({ templateId: z.string().optional() }),
  handler: async ({ templateId }) => {
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const out = plot(ctx.input);
    useOutputStore.getState().openPreview(ctx.template.id);
    return {
      template: ctx.template.name,
      pages: out.pageCount,
      rows: out.rowCount,
      // Invariant 8 — no silent truncation. A template that quietly printed 12
      // of 400 rows would look like a tidy programme rather than a filtered one.
      rowsRemovedByFilter: out.rowsFiltered,
      pageSize: `${out.pages[0]?.widthMm}×${out.pages[0]?.heightMm}mm`,
      ...fontNoteOf(ctx.template),
    };
  },
});

register({
  name: "output.exportSvg",
  title: "Export as SVG…",
  summary: "Plot to vector SVG, one document per page",
  description:
    "Plot to vector SVG, one document per page. Returns the documents themselves, so an agent gets the artifact rather than a path it cannot read.",
  kind: "read",
  params: z.object({
    templateId: z.string().optional(),
    page: z.number().optional().describe("1-based. Omit for every page."),
  }),
  handler: async ({ templateId, page }) => {
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const out = plot(ctx.input);
    const pages = page ? out.pages.filter((p) => p.index === page) : out.pages;
    if (page && pages.length === 0) return { error: `No page ${page}; the plot has ${out.pageCount}.` };
    return {
      template: ctx.template.name,
      pageCount: out.pageCount,
      documents: pagesToSvg(pages),
      ...fontNoteOf(ctx.template),
    };
  },
});

register({
  name: "output.exportPng",
  title: "Export as PNG…",
  summary: "Rasterise one plotted page to a PNG image",
  description:
    "Rasterise one plotted page to PNG (the drop-into-a-deck path). Returns the image as a base64 data URL, so an agent gets the artifact rather than a path it cannot read. One page per call — a raster is large, and PNG is meant for any single output.",
  kind: "read",
  params: z.object({
    templateId: z.string().optional(),
    page: z.number().optional().describe("1-based. Defaults to the first page."),
    scale: z
      .number()
      .optional()
      .describe("Pixels per page pixel. 1 is as-designed; 2 is the UI's default, for a slide."),
  }),
  /**
   * ⚠⚠ **The only action in this file that cannot run headless.** `pageToPng`
   * rasterises through `Image` and `canvas` — `output/png.ts` says so and calls
   * itself "the boundary where `output/`'s purity stops". The conductor runs
   * inside the app, so those exist; a future headless agent runner would get the
   * refusal below rather than a confusing DOM error.
   *
   * ⚠ **Added because §12.11 pairs PNG WITH SVG** — "any single output at a
   * chosen resolution" — and an agent could reach `exportSvg` and `exportPdf`
   * but not this one, while the UI offered all three. The asymmetry was the
   * defect, not a missing feature.
   */
  handler: async ({ templateId, page, scale }) => {
    if (typeof document === "undefined") {
      return {
        error:
          "PNG needs a canvas to rasterise into, so this one only works with the app running. Use output.exportSvg for a headless artifact.",
      };
    }
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const out = plot(ctx.input);
    const wanted = page ?? 1;
    const target = out.pages.find((p) => p.index === wanted);
    if (!target) return { error: `No page ${wanted}; the plot has ${out.pageCount}.` };
    const blob = await pageToPng(target, scale === undefined ? {} : { scale });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      template: ctx.template.name,
      page: wanted,
      pageCount: out.pageCount,
      bytes: bytes.byteLength,
      // ⚠ A data URL rather than bare base64: it is what an agent can hand
      // straight to anything that renders an image, and it carries its own type.
      dataUrl: `data:image/png;base64,${arrayBufferToBase64(bytes.buffer as ArrayBuffer)}`,
      ...fontNoteOf(ctx.template),
    };
  },
});

// ---------------------------------------------------------------------------
// The Gantt as a picture — Copy Gantt as image, and a PNG at a chosen size (2026-10-06).
// ⚠ The planning is `conductor/ganttImage.ts` and the layout `output/ganttImage.ts`; these two
// registrations gather the inputs and do the impure steps — the raster and the clipboard.
// ---------------------------------------------------------------------------

import { ganttImageFilename, planGanttImage, type GanttImagePlan, type GanttImageRequest } from "./ganttImage";
import { timelineVisible } from "../model/timelineSurface";
import { writePngToClipboard } from "../output/png";
import { imageSummary, IMAGE_WIDTH_PRESETS } from "../output/ganttImage";

const GANTT_IMAGE_PARAMS = z
  .object({
    range: z
      .enum(["visible", "programme", "custom"])
      .optional()
      .describe("visible (the default): the dates scrolled into view on the Gantt; programme: the whole programme; custom: from and to."),
    from: z.string().optional().describe("For range custom: the first date, YYYY-MM-DD."),
    to: z.string().optional().describe("For range custom: the last date, YYYY-MM-DD."),
    rows: z.enum(["view", "all"]).optional().describe("view (the default): the rows the schedule view shows, filter and folding applied; all: every row."),
    grid: z.boolean().optional().describe("Draw the grid's visible columns beside the bars. Default false: task names, bars and the timescale."),
    theme: z.enum(["light", "app"]).optional().describe("light (the default): the output template's own colours, for slides and print; app: the app's current theme."),
    titleBlock: z.boolean().optional().describe("Draw the title block (schedule name, dates, data date). Default false."),
    width: z.number().optional().describe(`Image width in pixels — wins over scale. The dialog offers ${IMAGE_WIDTH_PRESETS.join(", ")}.`),
    scale: z.number().optional().describe("Pixels per screen pixel: 2 is a crisp copy for a slide."),
  })
  .strict();

type GanttImageParams = z.infer<typeof GANTT_IMAGE_PARAMS>;

/** The request, from the action's params — the defaults are the copy's: what you see, at 2×. */
export function ganttImageRequest(p: GanttImageParams, fallbackWidth?: number): GanttImageRequest | { error: string } {
  if (p.range === "custom" && (!p.from || !p.to)) return { error: "A custom range needs both dates — from and to, as YYYY-MM-DD." };
  return {
    range: p.range === "custom" ? { from: p.from!, to: p.to! } : (p.range ?? "visible"),
    rows: p.rows ?? "view",
    grid: p.grid ?? false,
    theme: p.theme ?? "light",
    titleBlock: p.titleBlock ?? false,
    width: p.width ?? (p.scale === undefined ? fallbackWidth : undefined),
    scale: p.scale,
  };
}

/** Everything a Gantt image needs from the app — the active template's face loaded first. */
async function ganttImagePlan(p: GanttImageParams, fallbackWidth?: number): Promise<GanttImagePlan | { error: string }> {
  const req = ganttImageRequest(p, fallbackWidth);
  if ("error" in req) return req;
  const ctx = await readyPlotContext();
  if ("error" in ctx) return { error: String(ctx.error) };
  return planGanttImage(req, {
    sheet: ctx.input.sheet,
    result: ctx.input.result,
    template: ctx.template,
    baseline: ctx.input.baseline,
    dataDate: ctx.input.dataDate,
    measure: ctx.input.measure,
    underlays: ctx.input.underlays,
    viewport: timelineVisible(),
    appTheme: useSettingsStore.getState().settings.theme,
  });
}

const NEEDS_CANVAS = "An image needs a canvas to draw into, so this only works with the app running. Use output.exportSvg for a headless artifact.";

/** The fields both image actions return — the picture, its size and what it shows. */
function ganttImageResult(plan: GanttImagePlan, bytes: Uint8Array, verb: string) {
  return {
    rows: plan.rows,
    from: plan.from,
    to: plan.to,
    width: plan.canvas.width,
    height: plan.canvas.height,
    scale: Math.round(plan.canvas.scale * 1000) / 1000,
    bytes: bytes.byteLength,
    filename: ganttImageFilename(store().sheet.name),
    summary: imageSummary(verb, plan.rows, plan.from, plan.to, plan.canvas.width, plan.canvas.height),
    notes: plan.notes,
    dataUrl: `data:image/png;base64,${bytesToBase64(bytes)}`,
  };
}

register({
  name: "output.copyImage",
  title: "Copy Gantt as image",
  summary: "Copy the Gantt — the rows and dates on screen — to the clipboard as a picture",
  description:
    "Draw the Gantt as a PNG and put it on the clipboard, ready to paste into a slide or a mail. By default it is what you see: the rows the schedule view shows (filter and folding applied) across the dates scrolled into view, with task names, bars and the timescale, in the output template's light colours, at twice screen resolution. It is drawn by the same plotter as every printed Gantt, not a screenshot. When the clipboard refuses, the result carries the image to save instead (copied: false, and clipboardError says why) — it never fails silently. Also returns the image as a data URL.",
  kind: "read",
  params: GANTT_IMAGE_PARAMS,
  handler: async (p) => {
    if (typeof document === "undefined") return { error: NEEDS_CANVAS };
    // ⚠ The clipboard write starts NOW, holding the promise of the image (`writePngToClipboard`),
    // because a browser allows it only close to the click — the drawing can take longer than that.
    const planned = ganttImagePlan(p);
    const png = planned.then((plan) => ("error" in plan ? Promise.reject(new Error(plan.error)) : pageToPng(plan.page, { scale: plan.canvas.scale })));
    const clip = writePngToClipboard(png);
    const plan = await planned;
    if ("error" in plan) return plan;
    let blob: Blob;
    try {
      blob = await png;
    } catch (e) {
      return { error: `The image could not be drawn: ${e instanceof Error ? e.message : String(e)}` };
    }
    const outcome = await clip;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return outcome.copied
      ? { copied: true, ...ganttImageResult(plan, bytes, "Copied") }
      : { copied: false, clipboardError: outcome.reason, ...ganttImageResult(plan, bytes, "Drew") };
  },
});

register({
  name: "output.exportImage",
  title: "Export Gantt as PNG…",
  summary: "Draw the Gantt as a PNG at a chosen width, for a slide or a screen",
  description:
    "Draw the Gantt as one PNG at a chosen size — width in pixels (1280, 1920 and 3840 are the usual) or a scale — over the dates scrolled into view, the whole programme or a custom range, for the view's rows or every row. The same picture as Copy Gantt as image, drawn by the plotter. Defaults to 1920 wide. Returns the image as a data URL.",
  kind: "read",
  params: GANTT_IMAGE_PARAMS,
  handler: async (p) => {
    if (typeof document === "undefined") return { error: NEEDS_CANVAS };
    const plan = await ganttImagePlan(p, 1920);
    if ("error" in plan) return plan;
    const blob = await pageToPng(plan.page, { scale: plan.canvas.scale });
    return ganttImageResult(plan, new Uint8Array(await blob.arrayBuffer()), "Drew");
  },
});

register({
  name: "output.exportPdf",
  title: "Export as PDF…",
  summary: "Plot every page to a single PDF",
  description:
    "Plot to a single vector PDF — every page of the artifact in one file. Returns the document base64-encoded, because a PDF is bytes and JSON is not; decode it to get the file. Fonts are the standard 14 (Helvetica), not the template's.",
  kind: "read",
  params: z.object({ templateId: z.string().optional() }),
  handler: async ({ templateId }) => {
    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const out = plot(ctx.input);
    const bytes = pagesToPdf(out.pages, { library: faceLibrary() });
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return {
      template: ctx.template.name,
      pages: out.pageCount,
      bytes: bytes.length,
      // ⚠ Named so nobody mistakes it for text. It is a PDF, base64-encoded.
      base64: btoa(binary),
      ...fontNoteOf(ctx.template),
    };
  },
});

// ---------------------------------------------------------------------------
// §19 — search, and automatic backups
// ---------------------------------------------------------------------------
//
// ⛔ Owner's rulings, 2026-09-24. SEARCH covers the open schedule — rows (as displayed, dates
// included), comments, reports, dashboards, packs, snapshots, views, formatting rules, settings —
// with type facets, recent and saved searches, and a jump to whatever it finds. BACKUPS are taken
// on every save, kept per schedule (last 5 + 7 daily + 4 weekly), listed, restored as a NEW
// document, and taken on request. Their on/off and counts are ordinary settings, so `settings.set`
// is their door (`backups.enabled`, `backups.keepLast`, `backups.keepDaily`, `backups.keepWeekly`).
//
// ⚠ The logic is in `engine/search.ts`, `conductor/search.ts`, `engine/backupRetention.ts` and
// `store/backups.ts`; this section only registers it.

import { SEARCH_KINDS, SEARCH_NOT_YET, SavedSearchSchema } from "../model/savedSearch";
import { jumpTo, runSearch } from "./search";
import { useSearchStore } from "../state/searchStore";
import { backupBytes, backupNow, backupPolicy, backupsWhere, listBackups, readBackup } from "../store/backups";
import { backupKeyFor, formatBytes } from "../engine/backupRetention";
import { hasUnsavedWork } from "../store/sheetStore";

const SearchKindParam = z.enum(SEARCH_KINDS);

/** "Tue 24 Sep 2026, 14:05" in the person's own time — how the restore list says WHEN. */
const whenOf = (at: number) =>
  // ⚠ To the SECOND: three saves in one minute are three backups, and a list of three identical
  //   times gives nobody a way to choose between them (found by driving).
  new Date(at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

register({
  name: "search.open",
  title: "Search everything…",
  summary: "Search this schedule — rows, comments, reports, dashboards, packs, snapshots, views, rules and settings",
  description:
    "Open the search box over the open schedule, optionally with a query and facets already in it. Everything it finds is one keystroke away: Enter jumps to the selected result. For the results themselves, use search.run.",
  kind: "read",
  params: z.object({ query: z.string().optional(), kinds: z.array(SearchKindParam).optional() }),
  handler: ({ query, kinds }) => {
    useSearchStore.getState().show(query, kinds);
    return { opened: "search", query: useSearchStore.getState().query };
  },
});

register({
  name: "search.run",
  title: "Search",
  summary: "Find text anywhere in this schedule, with how many matches of each kind",
  description:
    "The search over the OPEN schedule: every column of every row as the grid DISPLAYS it (so computed start and finish dates, formula results, predecessors as row numbers and resource names are all found), comments, reports, dashboards, packs, snapshots (by name), views, conditional-formatting rules and settings. Every word must match; \"quoted phrases\" match whole; case and accents are ignored. `kinds` narrows the results to those facets — `facets` always counts every kind, so a narrowed search still says what else matched. `remember: true` adds the search to the person's recent searches. ⚠ Attachment contents and other schedules in the workspace are NOT searched: that needs the server. Jump to a result with search.jump.",
  kind: "read",
  params: z.object({
    query: z.string(),
    kinds: z.array(SearchKindParam).optional(),
    limit: z.number().int().min(1).max(500).optional(),
    remember: z.boolean().optional(),
  }),
  handler: ({ query, kinds, limit, remember }) => {
    const result = runSearch(query, kinds ?? [], limit ?? 50);
    if (remember && result.terms.length) useSearchStore.getState().remember(query, kinds ?? [], Date.now());
    return {
      query,
      kinds: kinds ?? [],
      total: result.total,
      facets: result.facets,
      results: result.hits.map((h) => ({
        kind: h.kind,
        id: h.id,
        title: h.title,
        where: h.where,
        field: h.field,
        snippet: h.snippet,
        ...(h.columnId ? { columnId: h.columnId } : {}),
        ...(h.kind === "comment" ? { rowId: h.rowId ?? null } : {}),
      })),
      more: result.more,
      notSearched: SEARCH_NOT_YET,
    };
  },
});

register({
  name: "search.jump",
  title: "Go to a search result",
  summary: "Go to what a search found — select the row, open the report or dashboard, or open its panel",
  description:
    "Take the screen to one search.run result: a row is selected (its collapsed parents unfolded, the matched cell selected when that column is shown) and `hiddenByFilter` says when the grid's filter or search box is hiding it — the filter is not cleared for you; a comment opens its row's detail panel (or the Comments panel for the schedule's own conversation); a report, dashboard or snapshot opens; a pack, view or rule opens its panel; a setting opens Settings searched for it. Pass `kind` and `id` from the result, and `columnId`/`rowId` when it had them.",
  kind: "read",
  params: z.object({ kind: SearchKindParam, id: z.string(), columnId: z.string().optional(), rowId: z.string().nullable().optional() }),
  handler: (t) => jumpTo(t),
});

register({
  name: "search.save",
  title: "Save a search…",
  summary: "Save a search with this schedule under a name, so anyone who opens it can run it again",
  description:
    "Save a search on the SHEET — like a view, it travels with the file. Pass an existing `id` to replace it. One undo step. Run it again with search.open or search.run using its query and kinds (search.list lists them).",
  kind: "mutate",
  params: z.object({ name: z.string().min(1), query: z.string().min(1), kinds: z.array(SearchKindParam).optional(), id: z.string().optional() }),
  handler: ({ name, query, kinds, id }) => {
    const list = store().sheet.savedSearches ?? [];
    if (id && !list.some((x) => x.id === id)) return { error: `No saved search ${id} on this schedule.` };
    const saved = SavedSearchSchema.parse({ id: id ?? newId("savedSearch"), name: name.trim(), query: query.trim(), kinds: kinds ?? [] });
    store().setSavedSearches(id ? list.map((x) => (x.id === id ? saved : x)) : [...list, saved]);
    return { saved: saved.id, name: saved.name, query: saved.query, kinds: saved.kinds, created: !id };
  },
});

register({
  name: "search.deleteSaved",
  title: "Delete a saved search",
  summary: "Remove a saved search from this schedule",
  description: "Remove one of the schedule's saved searches. One undo step.",
  kind: "mutate",
  params: z.object({ id: z.string() }),
  handler: ({ id }) => {
    const list = store().sheet.savedSearches ?? [];
    const gone = list.find((x) => x.id === id);
    if (!gone) return { error: `No saved search ${id} on this schedule.` };
    store().setSavedSearches(list.filter((x) => x.id !== id));
    return { deleted: id, name: gone.name };
  },
});

register({
  name: "search.list",
  title: "Saved and recent searches",
  summary: "This schedule's saved searches, and your recent ones",
  description:
    "The open schedule's saved searches (kept in the file) and the person's recent searches (kept with their own settings, never in the file), newest first.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    saved: (store().sheet.savedSearches ?? []).map((x) => ({ id: x.id, name: x.name, query: x.query, kinds: x.kinds })),
    recent: useSearchStore.getState().recent.map((r) => ({ query: r.query, kinds: r.kinds, at: new Date(r.at).toISOString() })),
  }),
});

register({
  name: "search.clearRecent",
  title: "Clear recent searches",
  summary: "Forget your recent searches",
  description: "Forget the person's recent searches. Saved searches are the schedule's and are not touched.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const n = useSearchStore.getState().recent.length;
    useSearchStore.getState().clearRecent();
    return { cleared: n };
  },
});

// ---------------------------------------------------------------------------
// Find and replace — Edit ▸ Find and replace… (Ctrl+H; Cmd+Option+F on a Mac, where Cmd+H hides the
// app). The dialog and `edit.replace` plan with ONE function (`conductor/findReplace.ts`), so the
// count a person sees and the count an agent is told cannot differ.
// ---------------------------------------------------------------------------

import { applyReplace, planReplace, selectionBlock, visibleRowOrder } from "./findReplace";
import { useFindReplaceStore } from "../state/findReplaceStore";

const FIND_SCOPES = ["all", "columns", "selection"] as const;

register({
  name: "edit.findReplace",
  title: "Find and replace…",
  summary: "Find text in the grid's cells and replace it, one match at a time or all at once",
  description:
    "Open the Find and replace dialog over the grid, optionally with its fields already filled in. The dialog counts matches as you type, highlights them in the grid, steps through them with Find next, and replaces one cell or all of them. To replace without the dialog, use edit.replace.",
  kind: "read",
  params: z
    .object({
      find: z.string().optional(),
      replace: z.string().optional(),
      matchCase: z.boolean().optional(),
      wholeWord: z.boolean().optional(),
      regex: z.boolean().optional(),
      scope: z.enum(FIND_SCOPES).optional(),
    })
    .strict(),
  handler: (prefill) => {
    useFindReplaceStore.getState().show(prefill);
    return { opened: "findReplace" };
  },
});

register({
  name: "edit.replace",
  title: "Replace text in cells",
  summary: "Replace text in the grid's cells, or count the matches first, as one undo step",
  description:
    "Find text in the cells a person can type into and replace it, as ONE undo step. Searches what each cell's editor shows (a date as 2026-01-09, a percentage as 50), in text, number, currency, percent, date, duration, dropdown, contact and symbol columns. Options: matchCase (off by default), wholeWord (no letter or digit touching either side), regex (a JavaScript regular expression; the replacement may use $1, $<name>, $& and $$ — without regex the replacement is literal). Scope: all (every such column), columns (only the ones named in columns, by name or id), or selection (the selected block of cells); rowIds narrows any scope further. Never replaced, and counted instead: cells in locked rows (lockedRows), results a column refuses — not a valid duration, number or date, off a restricted dropdown list, against the column's validation rules (refused, per column, with the reason), and cells holding a formula (formulas). Calculated columns such as Start, Finish and the floats, and a summary's duration, are not searched. dryRun: true counts and lists what would change and writes nothing. matchList lists the first matches (limit, default 50).",
  kind: "mutate",
  params: z
    .object({
      find: z.string().min(1).describe("The text, or the pattern when regex is on"),
      replace: z.string().optional().describe("What each match becomes. Required unless dryRun; an empty string deletes the matched text"),
      matchCase: z.boolean().optional(),
      wholeWord: z.boolean().optional(),
      regex: z.boolean().optional(),
      scope: z.enum(FIND_SCOPES).optional().describe("all (default), columns, or selection"),
      columns: z.array(z.string()).optional().describe("Column names or ids to look in"),
      rowIds: z.array(z.string()).optional().describe("Only these rows"),
      dryRun: z.boolean().optional().describe("Count and list, write nothing"),
      limit: z.number().int().min(0).max(500).optional().describe("How many matches to list. Default 50"),
    })
    .strict(),
  handler: ({ find, replace, matchCase, wholeWord, regex, scope = "all", columns: named, rowIds, dryRun, limit = 50 }) => {
    if (replace === undefined && !dryRun) {
      return { error: "Say what to replace it with — pass replace (an empty string deletes the matched text), or dryRun: true to count first." };
    }
    const s = store();
    const { sheet } = s;

    let columnIds: string[] | undefined;
    if (named?.length) {
      const resolved: string[] = [];
      for (const n of named) {
        const col = sheet.columns.find((c) => c.id === n) ?? sheet.columns.find((c) => c.name.toLowerCase() === n.trim().toLowerCase());
        if (!col) return { error: `No column "${n}". This sheet has: ${sheet.columns.map((c) => c.name).join(", ")}.` };
        resolved.push(col.id);
      }
      columnIds = resolved;
    } else if (scope === "columns") {
      return { error: "Name the columns to look in, or use scope all." };
    }

    let rows: string[] | undefined = rowIds;
    if (scope === "selection") {
      const block = selectionBlock();
      if (!block) return { error: "Select the cells to look in first, or use scope all." };
      columnIds = columnIds ? columnIds.filter((id) => block.columnIds.includes(id)) : block.columnIds;
      rows = rows ? rows.filter((id) => block.rowIds.includes(id)) : block.rowIds;
    }

    const plan = planReplace({
      sheet,
      derived: s.derived,
      spec: { find, matchCase, wholeWord, regex },
      replace: replace ?? "",
      columnIds,
      rowIds: rows,
      rowOrder: visibleRowOrder(),
    });
    if (plan.error) return { error: plan.error };
    if (!dryRun) applyReplace(plan);

    const position = new Map(sheet.rows.map((r, i) => [r.id as string, i + 1]));
    const nameOf = new Map(sheet.columns.map((c) => [c.id as string, c.name]));
    return {
      dryRun: !!dryRun,
      find,
      ...(replace !== undefined ? { replace } : {}),
      scope,
      matches: plan.matches,
      rows: plan.rows,
      replaced: dryRun ? 0 : plan.replaced,
      replacedRows: dryRun ? 0 : plan.replacedRows,
      ...(dryRun ? { wouldReplace: plan.replaced, wouldReplaceRows: plan.replacedRows } : {}),
      lockedRows: plan.lockedRows,
      refused: plan.refused.map((r) => ({ column: r.column, count: r.count, reason: r.reason })),
      formulas: plan.formulas,
      unchanged: plan.unchanged,
      matchList: plan.hits.slice(0, limit).map((h) => ({
        rowId: h.rowId,
        row: position.get(h.rowId) ?? null,
        columnId: h.columnId,
        column: nameOf.get(h.columnId) ?? h.columnId,
        before: h.before,
        after: h.after,
        status: h.status,
        ...(h.reason ? { reason: h.reason } : {}),
      })),
      more: Math.max(0, plan.hits.length - limit),
    };
  },
});

register({
  name: "backup.list",
  title: "Backups",
  summary: "The automatic backups of this schedule — when each was taken, its size and how many rows it had",
  description:
    "The automatic backups of the OPEN schedule (or of every schedule with `all: true` — the way back to a schedule whose file is lost), newest first: when, size in bytes, row count, and the schedule's name then. A schedule is identified by the id written inside its file, so a renamed or moved file keeps its backups. Restore one with backup.restore. `enabled` and `policy` are the person's settings (settings.set backups.*).",
  kind: "read",
  params: z.object({ all: z.boolean().optional() }),
  handler: async ({ all }) => {
    const key = all ? null : backupKeyFor(String(store().sheet.id));
    if (!all && (!store().documentOpen || !key)) return { error: "Open a schedule to see its backups, or pass all: true for every schedule's." };
    const { enabled, ...policy } = backupPolicy();
    try {
      const list = await listBackups(key);
      return {
        where: backupsWhere(),
        enabled,
        policy,
        backups: list.map((b) => ({ key: b.key, id: b.id, at: new Date(b.at).toISOString(), when: whenOf(b.at), size: b.size, rows: b.rows, name: b.name })),
      };
    } catch (e) {
      return { error: `The backups could not be listed: ${e instanceof Error ? e.message : String(e)}` };
    }
  },
});

register({
  name: "backup.restore",
  title: "Restore a backup…",
  summary: "Open a backup as a new, unsaved schedule — the file it was taken from is not touched",
  description:
    "Open one of backup.list's backups as a NEW, UNSAVED document named \"<name> (restored <when>)\": it has no file, so Save asks where and autosave leaves it alone, and the schedule's own file is never overwritten. ⚠ It REPLACES what is on screen, so a schedule with unsaved changes is refused unless `replaceUnsaved: true` — save first, or say so. Pass `key` for another schedule's backup (from backup.list all: true); it defaults to the open schedule.",
  kind: "mutate",
  params: z.object({ id: z.string(), key: z.string().optional(), replaceUnsaved: z.boolean().optional() }),
  handler: async ({ id, key, replaceUnsaved }) => {
    const s = store();
    if (s.documentOpen && hasUnsavedWork(s) && !replaceUnsaved) {
      return { error: "This schedule has unsaved changes. Save it first, or restore anyway to set them aside — the restored copy replaces what is on screen." };
    }
    const k = key ?? backupKeyFor(String(s.sheet.id));
    if (!k) return { error: "Say which schedule's backup — pass the key from backup.list." };
    try {
      const entry = (await listBackups(k)).find((b) => b.id === id);
      if (!entry) return { error: `There is no backup ${id} of that schedule.` };
      const opened = await readBackup(entry);
      const was = opened.sheet.name;
      const name = `${was} (restored ${whenOf(entry.at)})`;
      store().openAsNew(opened, name);
      return { restored: entry.id, name, from: was, when: whenOf(entry.at), rows: opened.sheet.rows.length, unsaved: true };
    } catch (e) {
      return { error: `That backup could not be opened: ${e instanceof Error ? e.message : String(e)}` };
    }
  },
});

register({
  name: "backup.now",
  title: "Back up now",
  summary: "Take a backup of the schedule as it is on screen, and save a copy wherever you like",
  description:
    "Take a backup of the open schedule AS IT IS ON SCREEN — unsaved changes included, over the file's last saved copy so its whole history comes too — even when automatic backups are off, then hand back the whole .amsq (base64) so a person can keep a copy outside the app. It is pruned like any other.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => {
    const s = store();
    if (!s.documentOpen) return { error: "Open a schedule to back it up." };
    try {
      const { entry, pruned } = await backupNow(s.sheet, hasTauri() ? s.path : null, useHistoryStore.getState().entries, useCommentsStore.getState().comments);
      const bytes = await backupBytes(entry);
      const stem = (entry.name ?? s.sheet.name).trim().replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-") || "schedule";
      return {
        taken: entry.id,
        name: entry.name ?? s.sheet.name,
        rows: entry.rows,
        size: entry.size,
        sizeText: formatBytes(entry.size),
        pruned,
        where: backupsWhere(),
        filename: `${stem}-backup-${entry.id.slice(0, 8)}.amsq`,
        base64: bytesToBase64(bytes),
      };
    } catch (e) {
      return { error: `The backup could not be taken: ${e instanceof Error ? e.message : String(e)}` };
    }
  },
});

// ---------------------------------------------------------------------------
// The workspace layout — plan.md D11
// ---------------------------------------------------------------------------

/**
 * ⚠ These exist BEFORE any button does, which is the point of invariant 9 —
 * "nothing is reachable only by clicking". They are also the only authoring
 * route for rail and menu visibility today, so the mechanism is drivable from
 * the command palette and by an agent rather than being a schema nothing fills
 * in. This product keeps finding code finished at both ends with nothing in the
 * middle; a workspace model with no way to author it would have been the next.
 */
const ws = () => useWorkspaceStore.getState();

register({
  name: "schedule.rowDetail",
  title: "Row detail",
  summary: "Open the row detail panel for the selected row, including the columns the grid hides",
  description:
    "Open the row detail panel for the selected row — every column INCLUDING the hidden ones (the constraint block, the progress columns and the variances all ship hidden, so this is the only surface that shows them), plus the explanation of the row's dates. ⚠ Read-only: the grid is the editing surface, and a derived column cannot be written back at all. ⚠ Comments, attachments, the activity log and linked records are named in and are NOT built — the panel says which section describes each and what blocks it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { selection, sheet, derived } = useSheetStore.getState();
    if (!selection.rowId) return { error: "Select a row first." };
    const row = sheet.rows.find((r) => r.id === selection.rowId);
    if (!row) return { error: "The selected row no longer exists." };
    openPanel("detail");
    const primaryBaseline = activeBaseline(sheet);
    const fields = rowDetailFields(
      sheet.columns,
      row,
      derived?.tasks.get(row.id),
      primaryBaseline,
      costOfFor(sheet, derived, useResourcePoolStore.getState().pool)(row.id),
      sheet.rows.map((r) => String(r.id)),
    );
    return {
      row: sheet.rows.findIndex((r) => r.id === row.id) + 1,
      // ⚠ The agent gets the same answer the panel shows, hidden columns and
      // all — A13's point is that the registry IS the surface, so a capability
      // that returned less than the panel would make the two disagree.
      fields: fields.map((f) => ({
        name: f.name,
        value: f.empty ? null : f.text,
        hidden: f.hidden || undefined,
        derived: f.derived || undefined,
      })),
      notBuilt: DETAIL_SECTIONS.filter((s) => !s.built).map((s) => `${s.label} — ${s.blockedBy}`),
    };
  },
});

// ---------------------------------------------------------------------------
// Shell polish — the app toolbar (ROADMAP 3.5.3), key rebinding (2.9) and the
// rail's order and visibility (3.5.4). Invariant 9: each is an action first.
//
// ⚠ ONE section, and the logic lives in its own modules (`model/timelineSurface`,
// `keys/rebind`, `keys/reserved`, `state/keybindingsEdit`, `model/railOrder`), so
// this file carries only the registrations — the brief that built it asked for
// exactly that, to keep a four-way merge of this file small. ⚠ The two EXISTING
// registrations it changes, `keys.bind` and `keys.reset`, are edited where they
// stand (further down, beside `keys.list`) rather than moved here.
// ---------------------------------------------------------------------------

import { NOTHING_SELECTED, timelineFitRows, timelineToday, timelineZoom } from "../model/timelineSurface";
import { bindRefusal, chordConflicts, moveKey, resetKeys, unbindKey } from "../state/keybindingsEdit";
import { requestSettingsSection } from "../state/settingsTarget";
import { drawnRail, reorderedRail } from "../model/railOrder";

register({
  name: "toolbar.toggle",
  title: "Show or hide the toolbar",
  summary: "Show or hide the toolbar under the menu bar",
  description:
    "Show or hide the app toolbar. Omit `shown` to toggle. ⚠ Recorded in the workspace layout, so a workspace profile captures it beside the rail and the menus — and like them it HIDES rather than removes: every toolbar button is a registered action, reachable from the menus, the palette and its chord whatever this says.",
  kind: "mutate",
  params: z.object({ shown: z.boolean().optional().describe("true to show, false to hide; omit to toggle") }).strict(),
  handler: ({ shown }) => {
    const w = ws().workspace;
    const hidden = shown === undefined ? !w.toolbar.hidden : !shown;
    ws().setWorkspace({ ...w, toolbar: { ...w.toolbar, hidden } });
    return { toolbar: hidden ? "hidden" : "shown" };
  },
});

register({
  name: "view.zoom",
  title: "Zoom the timeline",
  summary: "Zoom the timeline in or out, or fit the whole programme to its width",
  description:
    "Zoom the Gantt's timescale — `in`, `out`, or `fit` the whole programme to the timeline's width (the toolbar's buttons; `Mod+=`, `Mod+-` and `Mod+0` with the timeline focused). ⚠ Refuses with a reason when no timeline is showing rather than zooming something nobody can see. ⚠ The zoom is NOT saved with a view — whether a view pins its zoom is a decision `render/ScheduleView.tsx` records as unmade, and this action does not make it.",
  kind: "read",
  params: z.object({ direction: z.enum(["in", "out", "fit"]) }).strict(),
  handler: ({ direction }) => {
    const r = timelineZoom(direction);
    return r.ok ? { zoomed: direction, pxPerDay: Math.round(r.pxPerDay * 100) / 100 } : { error: r.reason };
  },
});

/**
 * *Zoom to fit* and *Zoom to selection* (2026-10-06) — the toolbar's and the View menu's
 * names for the two fits, beside `view.zoom`'s `fit`, which is the same fit and stays for anything
 * already calling it. ⚠ ONE fit behind all of them: `viewport.fitView`, through the timeline seam.
 */
register({
  name: "view.zoomToFit",
  title: "Zoom to fit",
  summary: "Zoom and scroll the timeline so the whole programme fits its width",
  description:
    "Zoom the Gantt's timescale and scroll it so every bar, first start to last finish, fits the timeline's visible width — with the timeline's own margin of three days before and seven after, room for the last bar's label. The header tiers follow the new zoom. Clamped to the zoom range the buttons reach, so a programme too long to fit at the widest zoom starts at the left edge and runs on. `Mod+0` with the timeline focused. ⚠ Refuses with a reason when no timeline is showing. ⚠ The zoom is not saved with a view.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const r = timelineZoom("fit");
    return r.ok ? { zoomed: "fit", pxPerDay: Math.round(r.pxPerDay * 100) / 100 } : { error: r.reason };
  },
});

register({
  name: "view.zoomToSelection",
  title: "Zoom to selection",
  summary: "Zoom and scroll the timeline so the selected tasks fill its width",
  description:
    "Zoom the Gantt's timescale and scroll it so the selected tasks' span — the earliest start to the latest finish among them, one row or many — fills the timeline's visible width, with a small margin either side, its start near the left edge. Pass `rows` to fit those rows instead of the selection. Clamped to the zoom range the buttons reach, so a single milestone zooms in as far as the timeline goes and sits at the left. `Mod+Shift+0` with the timeline focused; double-clicking a summary bar zooms to that summary. ⚠ Refuses with a reason when nothing is selected, when the selected rows have no dates, or when no timeline is showing.",
  kind: "read",
  params: z
    .object({ rows: z.array(z.string()).optional().describe("Row ids to fit; omit to fit the selection") })
    .strict(),
  handler: ({ rows }) => {
    const ids = rows ?? selectedRowRange();
    if (!ids.length) return { error: NOTHING_SELECTED };
    const r = timelineFitRows(ids);
    return r.ok
      ? { zoomedTo: { start: r.day, finish: r.finish }, rows: ids.length, pxPerDay: Math.round(r.pxPerDay * 100) / 100 }
      : { error: r.reason };
  },
});

register({
  name: "view.today",
  title: "Scroll the timeline to today",
  summary: "Scroll the timeline so today is in the middle",
  description:
    "Scroll the Gantt so today sits in the middle of the timeline (the toolbar's Today; `Mod+T` with the timeline focused, desktop only — the browser keeps it on the web). ⚠ Today is the one clock read on the timeline and is UI-only: this moves the view and changes nothing in the schedule.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const r = timelineToday();
    return r.ok ? { scrolledTo: r.day } : { error: r.reason };
  },
});

register({
  name: "keys.unbind",
  title: "Turn a key binding off",
  summary: "Turn off one key binding, so the key does nothing for that command",
  description:
    "Turn off the binding of `key` to `command`. A shipped binding gains a `-command` line in your layer, which is the cascade's own way to switch one off; one of your own is removed. ⚠ Takes effect immediately. ⚠ Refuses when that key is not bound to that command NOW — including one already turned off — rather than writing a line that changes nothing. `keys.reset` with the same pair turns it back on.",
  kind: "mutate",
  params: z
    .object({
      key: z.string().min(1).describe("The chord it is bound to now: `Ctrl/Cmd+Y`, `F9`"),
      command: z.string().min(1).describe("The command it runs, e.g. `edit.redo`"),
    })
    .strict(),
  handler: ({ key, command }) => unbindKey({ key, command }),
});

register({
  name: "keys.customize",
  title: "Customise keyboard shortcuts",
  summary: "Open the Keyboard shortcuts screen to search, change or reset a shortcut",
  description:
    "Open Settings at General ▸ Shortcuts — search the bindings, record a new chord by pressing it, see what it would take over, turn one off, or reset one or all. ⚠ The screen dispatches `keys.bind`, `keys.unbind` and `keys.reset`, so an agent has the identical reach without opening it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    requestSettingsSection({ group: "general", section: "shortcuts" });
    openPanel("settings");
    return { opened: "settings", section: "General ▸ Shortcuts" };
  },
});

/**
 * ⚠ The rail's four, ROADMAP 3.5.4. `rail.show` / `rail.hide` do what
 * `workspace.railPanel` does with a flag — kept, not replaced: that action is public
 * surface an agent may already call, and these are the names the rail's own menu
 * and drag dispatch, so the verbs read as what a person did.
 */
const RAIL_PANEL = z
  .enum(PANELS.map((p) => p.id) as unknown as [string, ...string[]])
  .describe("A panel id, e.g. `baselines`");
const railVisible = () => drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id);

register({
  name: "rail.reorder",
  title: "Reorder the rail",
  summary: "Put rail panels in the order you choose; the rest follow in their current order. Backups and Settings stay at the bottom",
  description:
    "Reorder the activity rail — what dragging an icon does. The panels named in `order` go first, in that order; every other panel keeps its current place behind them. ⚠ Backups and Settings are pinned to the bottom of the rail: naming them reorders that pair between themselves and never moves them to the top, and naming any other panel never moves it into the bottom pair. ⚠ Hidden panels keep their place too, so showing one again puts it back where it was. ⚠ Recorded in the workspace, so a profile captures it, and a panel added in a later release still appears at the end. ⚠ Ids this build does not know, from a profile written by a newer one, are kept rather than dropped.",
  kind: "mutate",
  params: z.object({ order: z.array(RAIL_PANEL).min(1).describe("Panel ids, first first") }).strict(),
  handler: ({ order }) => {
    const dupes = order.filter((id: string, i: number) => order.indexOf(id) !== i);
    if (dupes.length) return { error: `${[...new Set(dupes)].join(", ")} is named more than once.` };
    ws().setRailOrder(reorderedRail(PANELS, ws().workspace.rail, order));
    return { visible: railVisible() };
  },
});

register({
  name: "rail.hide",
  title: "Hide a rail panel",
  summary: "Take a panel's icon off the rail — the panel still opens from View ▸ Panels and the palette",
  description:
    "Hide one panel's icon from the activity rail. ⚠ Hides, never removes: the panel stays reachable by name, and the workspace records it as HIDDEN so a profile saved now still shows panels added later. Same effect as `workspace.railPanel` with `hidden: true`.",
  kind: "mutate",
  params: z.object({ panel: RAIL_PANEL }).strict(),
  handler: ({ panel }) => {
    ws().setRailPanelHidden(panel, true);
    return { hidden: panel, label: PANELS.find((p) => p.id === panel)?.label ?? panel, visible: railVisible() };
  },
});

register({
  name: "rail.show",
  title: "Show a rail panel",
  summary: "Put a hidden panel's icon back on the rail, where it was",
  description:
    "Show a hidden panel's icon on the activity rail again, in the place it held — hiding never forgot its position. Same effect as `workspace.railPanel` with `hidden: false`.",
  kind: "mutate",
  params: z.object({ panel: RAIL_PANEL }).strict(),
  handler: ({ panel }) => {
    ws().setRailPanelHidden(panel, false);
    return { shown: panel, label: PANELS.find((p) => p.id === panel)?.label ?? panel, visible: railVisible() };
  },
});

register({
  name: "rail.reset",
  title: "Reset the rail",
  summary: "Show every rail panel again, in the shipped workflow order, with Backups and Settings at the bottom",
  description:
    "Show every rail panel again, in the shipped order: arranged by workflow, with a thin line between each part, and Backups and Settings at the bottom. ⚠ The rail ONLY — the menus, the dock and the drawer's width are left as they are; `workspace.reset` is the whole layout.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const w = ws().workspace;
    ws().setWorkspace({ ...w, rail: { ...w.rail, hidden: [], order: [] } });
    return { visible: railVisible() };
  },
});

// ---------------------------------------------------------------------------
// Permissions — spec.md §14, plan.md D12. ⚠ AUTHORING ONLY (invariant 6).
// ---------------------------------------------------------------------------

/**
 * ⚠ Every action here writes a rule that NOTHING currently enforces, and each
 * one says so in its own description rather than relying on the panel's banner.
 * An agent reading the manifest must not conclude it has restricted anything —
 * invariant 6 puts evaluation on the server, per reader, per row, per column,
 * and there is no server until Phase 4.
 */
const perms = () => usePermissionsStore.getState();

register({
  name: "permission.list",
  title: "List permission rules",
  summary: "Every role assignment and dynamic view authored here, and what each one would expose",
  description:
    "Every role assignment and dynamic view authored in this workspace, plus what each view would expose. ⚠ NOTHING HERE IS ENFORCED: permission is evaluated server-side per reader, per row, per column, and collaboration is Phase 4. Until then anyone with the file has the whole file.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet } = useSheetStore.getState();
    const { assignments, dynamicViews } = perms();
    return {
      enforced: false,
      enforcedBy: "the collaboration server, from Phase 4",
      assignments: assignments.map((a) => ({
        id: a.id,
        who: `${a.principal.kind}:${a.principal.id}`,
        role: a.role,
        scope: a.scope,
        object: a.objectId || "(all)",
        // The wire vocabulary, so the two models cannot drift unnoticed (D12).
        serverRole: serverRole(a.role),
      })),
      dynamicViews: dynamicViews.map((v) => ({
        id: v.id,
        name: v.name,
        ...viewExposure(sheet, v, (rowId) => {
          const r = sheet.rows.find((x) => x.id === rowId);
          return r ? matchesFilter(sheet, r, { filter: v.rows }) : false;
        }),
      })),
    };
  },
});

register({
  name: "permission.explain",
  title: "Explain someone's effective role",
  summary: "Which grant decides this person's role here, and which grants lose out and why",
  description:
    "Which grant would decide this person's role here, and which grants would LOSE and why. ⚠ The winner is named and a loser is shown as having lost, because two of the three tie-breaks are not obvious — and one is deliberately the SURPRISING direction: between two group grants at the same scope the LEAST privileged wins, so adding somebody to a second group can REDUCE their access. Most systems union group grants. ⚠ Resolution, not enforcement: the server decides what anybody actually receives. ⚠ Only the sheet scope has a real id in this client, so scopes it cannot identify are treated as 'some object, unspecified' — a grant naming a specific workspace is excluded, one applying to every workspace is included.",
  kind: "read",
  params: z.object({
    principal: z.string().describe("A user id or email"),
    groups: z.array(z.string()).default([]).describe("Group memberships to resolve with"),
  }),
  handler: ({ principal, groups }) => {
    const { sheet } = useSheetStore.getState();
    const path: ScopePath = {
      workspace: "",
      project: "",
      sheet: sheet.id,
      report: "",
      dashboard: "",
      view: "",
    };
    const e = effectiveRole(perms().assignments, path, { id: principal, groups });
    return {
      role: e.role,
      // ⚠ `null` rather than a default. Absence is not "viewer" (§14.1's table
      // starts at a granted role), and a default here would report read access to
      // every person nobody had thought about.
      via: e.via?.id ?? null,
      groupsConsidered: e.groups,
      grants: e.considered.map((c) => ({
        id: c.assignment.id,
        who: `${c.assignment.principal.kind}:${c.assignment.principal.id}`,
        role: c.assignment.role,
        scope: c.assignment.scope,
        inForce: c.lostBecause === null,
        lostBecause: c.lostBecause,
        explanation: explainVerdict(c),
      })),
      enforced: false,
    };
  },
});

register({
  name: "permission.assign",
  title: "Assign a role",
  summary: "Give a person or group a role over the workspace, a project, a sheet or a view",
  description:
    "Author a role assignment: a user or group, a role (owner, admin, editor, editorNoShare, commenter, viewer) and a scope (workspace, project, sheet, report, dashboard, view), with the more specific scope winning. ⚠ AUTHORING ONLY — this grants nobody anything today; see `permission.list`. ⚠ `admin` is everything EXCEPT delete and transfer, and `editorNoShare` is an editor who cannot invite.",
  kind: "mutate",
  params: z.object({
    principal: z.string().describe("A user id/email, or a group name"),
    kind: z.enum(["user", "group"]).default("user"),
    role: z.enum(ROLES),
    scope: z.enum(SCOPES).default("sheet"),
    objectId: z.string().optional().describe("Which object at that scope; omit for all of them"),
  }),
  handler: ({ principal, kind, role, scope, objectId }) => {
    const a = perms().addAssignment({
      principal: { kind, id: principal },
      role,
      scope,
      objectId: objectId ?? "",
    });
    return { assigned: a.id, who: principal, role, scope, enforced: false };
  },
});

register({
  name: "permission.revoke",
  title: "Revoke a role assignment",
  summary: "Remove a role assignment",
  description:
    "Remove a role assignment by id. ⚠ Authoring only — it revokes a rule nothing is enforcing yet, so it does not cut anybody's access today.",
  kind: "mutate",
  params: z.object({ id: z.string() }),
  handler: ({ id }) => {
    if (!perms().assignments.some((a) => a.id === id)) return { error: `No assignment ${id}` };
    perms().removeAssignment(id);
    return { revoked: id };
  },
});

/**
 * §14.2's dynamic views — the last panel in the invariant 9 audit.
 *
 * ⚠ **Authoring only, exactly like `permission.assign` beside it.** D12 put the
 * whole permissions surface in Sequence and left ENFORCEMENT server-side
 * (invariant 6), and nothing evaluates these yet — the pure filter core exists
 * in the servers repo and is unwired. So these grant nobody anything today, and
 * they carry no guard for the same reason the assignment actions do not: §3.1's
 * `confirm` is for things that go OUT — transmittals, scheduled delivery,
 * published links. Authoring a rule is not sending one. ⚠ **When the sheet room
 * lands, revisit that** — the moment a dynamic view is enforced, creating one
 * IS an outward-facing act and `confirm` becomes owed.
 *
 * ⚠ **An empty column list exposes NOTHING, not everything**, and every result
 * here reports the exposure for that reason: the opposite default is the classic
 * permission bug, and §14.4 asks the author to see the sentence as a number
 * before they send it.
 */
register({
  name: "permission.listViews",
  title: "List dynamic views",
  summary: "The dynamic views, with how many rows and columns each exposes and how many are editable",
  description:
    "The dynamic views with what each would EXPOSE — rows of total, columns of total, how many are editable, and any column marked editable that is not exposed at all. ⚠ Authoring only: none of this is enforced yet.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet } = store();
    return {
      // ⚠ `shareable` is reported on every view, because an author finds out at the
      // moment they try to SHARE otherwise — and by then they have written the
      // filter. A view that cannot be shared is still a perfectly good view of your
      // own sheet; it just cannot grant anybody else access.
      views: perms().dynamicViews.map((v) => ({
        id: v.id,
        name: v.name,
        principals: v.principals.length,
        shareable: viewIsShareable(sheet, v),
        exposure: viewExposure(sheet, v, (rowId) => {
          const r = sheet.rows.find((x) => x.id === rowId);
          return r ? matchesFilter(sheet, r, { filter: v.rows }) : false;
        }),
      })),
    };
  },
});

register({
  name: "permission.createView",
  title: "Create a dynamic view",
  summary: "Create a dynamic view. It starts exposing nothing until you say what it may show",
  description:
    "Create a dynamic view. ⚠ It starts exposing NOTHING — an empty column list is no columns, not every column, because a half-finished view that quietly granted the whole sheet is the classic permission bug. Use `permission.updateView` to expose columns deliberately.",
  kind: "mutate",
  params: z.object({ name: z.string() }),
  handler: ({ name }) => {
    if (!name.trim()) return { error: "A dynamic view needs a name." };
    const created = perms().addDynamicView(name.trim());
    return { created: created.name, id: created.id, exposes: "nothing yet" };
  },
});

register({
  name: "permission.updateView",
  title: "Change a dynamic view",
  summary: "Set a dynamic view's exposed columns, editable columns or name, and report what it would then expose",
  description:
    "Set a dynamic view's exposed columns, editable columns or name, and report what it would then expose. ⚠ An editable column that is NOT exposed is reported back as `editableButHidden` rather than silently accepted — it reads as 'they can edit it' while the field is not on their screen.",
  kind: "mutate",
  params: z.object({
    view: z.string().describe("Name or id"),
    name: z.string().optional(),
    columns: z.array(z.string()).optional().describe("Column names or ids to EXPOSE; replaces"),
    editableColumns: z.array(z.string()).optional().describe("Of those, the writable ones"),
  }),
  handler: ({ view, name, columns, editableColumns }) => {
    const found =
      perms().dynamicViews.find((v) => v.id === view) ??
      perms().dynamicViews.find((v) => v.name === view);
    if (!found) return { error: `No dynamic view: ${view}` };

    const { sheet } = store();
    const resolve = (names: string[]) => {
      const ids: string[] = [];
      const unknown: string[] = [];
      for (const n of names) {
        const col = sheet.columns.find((c) => c.id === n) ?? sheet.columns.find((c) => c.name === n);
        if (col) ids.push(col.id);
        else unknown.push(n);
      }
      return { ids, unknown };
    };

    const patch: Record<string, unknown> = {};
    if (name !== undefined) {
      if (!name.trim()) return { error: "A dynamic view needs a name." };
      patch.name = name.trim();
    }
    for (const [key, value] of [
      ["columnIds", columns],
      ["editableColumnIds", editableColumns],
    ] as const) {
      if (!value) continue;
      const { ids, unknown } = resolve(value);
      // Refused whole — a view exposing three of four named columns is a
      // permission that differs from the one the author asked for (invariant 8).
      if (unknown.length) return { error: `No such column: ${unknown.join(", ")}` };
      patch[key] = ids;
    }
    if (Object.keys(patch).length === 0) return { error: "Name at least one thing to change." };

    perms().updateDynamicView(found.id, patch as never);
    const after = perms().dynamicViews.find((v) => v.id === found.id)!;
    return {
      view: after.name,
      // ⚠ Reported after every change, so an author who adds a `contains` condition
      // learns immediately that the view has stopped being shareable — rather than
      // when somebody cannot see their rows.
      shareable: viewIsShareable(sheet, after),
      exposure: viewExposure(sheet, after, (rowId) => {
        const r = sheet.rows.find((x) => x.id === rowId);
        return r ? matchesFilter(sheet, r, { filter: after.rows }) : false;
      }),
    };
  },
});

register({
  name: "permission.deleteView",
  title: "Delete a dynamic view",
  summary: "Remove a dynamic view",
  description:
    "Remove a dynamic view. ⚠ Authoring only — it withdraws a rule nothing is enforcing yet, so it cuts nobody's access today.",
  kind: "mutate",
  params: z.object({ view: z.string() }),
  handler: ({ view }) => {
    const found =
      perms().dynamicViews.find((v) => v.id === view) ??
      perms().dynamicViews.find((v) => v.name === view);
    if (!found) return { error: `No dynamic view: ${view}` };
    perms().removeDynamicView(found.id);
    return { deleted: found.name };
  },
});

/**
 * ⚠ **§18's entire surface was panel-only** until 2026-07-29 — `settings.open`
 * merely opened the drawer. Every setting in the product was reachable by
 * clicking and by nothing else (invariant 9).
 *
 * ⚠ **One action covers the whole tree because the tree is DATA** (invariant 5).
 * `SETTINGS_TREE` carries each setting's path, kind and label, so `settings.set`
 * needs no knowledge of any particular setting and gains new ones for free —
 * which is also why an action per setting would have been the wrong shape.
 */
register({
  name: "settings.list",
  title: "List settings",
  summary: "Every setting with its path, its current value, and whether that value was set or is the default",
  description:
    "Every setting with its path, current value, and whether that value was SET or is the shipped default. Pass a query to search by name, section or hint, the same search the panel uses.",
  kind: "read",
  params: z.object({ query: z.string().optional() }),
  handler: ({ query }) => {
    const settings = useSettingsStore.getState().settings;
    const defaults = DEFAULT_SETTINGS;
    return {
      settings: searchSettings(query ?? "").map(({ group, section, setting }) => ({
        path: setting.path,
        label: setting.label,
        group: group.label,
        section: section.label,
        type: setting.type,
        hint: setting.hint,
        scope: setting.scope,
        value: readSetting(settings, setting.path),
        provenance: provenanceOf(settings, defaults, setting.path),
      })),
    };
  },
});

register({
  name: "settings.set",
  title: "Change a setting",
  summary: "Change one setting by its path",
  description:
    "Set one of the settings by path — `settings.list` gives the paths. ⚠ An unknown path is REFUSED, and a value the schema rejects is refused with the reason: `writeSetting` ignores an unknown path silently, which is the right behaviour for a panel that cannot produce one and the wrong behaviour for a caller that can.",
  kind: "mutate",
  params: z.object({ path: z.string(), value: z.unknown() }),
  handler: ({ path, value }) => {
    const known = searchSettings("").find((s) => s.setting.path === path);
    // ⚠ Refused, not ignored. Invariant 8: a caller that misspells a path must
    // be told, not told nothing while the setting keeps its old value.
    if (!known) return { error: `No such setting: ${path}. Call settings.list for the paths.` };

    // ⚠ Validated against the TREE, not against `UserSettingsSchema`. The schema
    // writes its fields as `.catch(default)` so that a settings file from an
    // older build never throws — which means `safeParse` SUCCEEDS on junk,
    // having quietly substituted the default. It cannot reject, so it cannot
    // validate. The tree's `type` is the same declaration the panel builds its
    // control from. (A test asserting a rejection that never came found this.)
    const bad = validateSetting(known.setting.type, value);
    if (bad) return { error: `${path} rejected that value: ${bad}.` };

    const store = useSettingsStore.getState();
    const was = readSetting(store.settings, path);
    store.setSettings(writeSetting(store.settings, path, value));
    return { path, value: readSetting(useSettingsStore.getState().settings, path), was };
  },
});

register({
  name: "schedule.recalculate",
  title: "Recalculate the schedule",
  summary: "Run the forward and backward passes now and clear the out-of-date flag",
  description:
    "The explicit Recalculate. Runs the forward and backward passes now and clears the out-of-date flag. ⚠ In AUTOMATIC mode (the default) the schedule is already current and this changes nothing — it exists for MANUAL mode, where calculation is held back for bulk editing. ⚠ Not an edit: it touches no row, so it does not enter the undo stack, mark the file dirty, or replicate.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const s = store();
    const wasStale = s.scheduleStale;
    s.recalculate();
    const after = store();
    return {
      wasOutOfDate: wasStale,
      autoCalculate: after.sheet.schedule.autoCalculate,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  },
});

register({
  name: "schedule.setAutoCalculate",
  title: "Calculate automatically, or by hand",
  summary: "Recalculate on every change, or only when asked — useful while making many edits",
  description:
    "Calculation runs on change by default; manual calculation, with an explicit Recalculate, exists for bulk editing. Turn it off to hold the schedule still while making many edits; the dates on screen then stop following the rows and the status bar says so until you recalculate. Turning it back on recomputes at once.",
  kind: "mutate",
  params: z.object({ on: z.boolean() }),
  handler: ({ on }) => {
    store().setAutoCalculate(on);
    const after = store();
    return {
      autoCalculate: after.sheet.schedule.autoCalculate,
      outOfDate: after.scheduleStale,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  },
});

register({
  name: "schedule.setCalendar",
  title: "Set the project's working calendar",
  summary: "The programme's working week and its dated exceptions, such as shutdowns and worked weekends",
  description:
    "The working calendar for this programme: which WEEKDAYS are worked, and dated EXCEPTIONS in both directions — `working: false` is a site shutdown that removes a working day, `working: true` is a Saturday pour that adds one. Pass null to return to the built-in Monday-to-Friday. ⚠ Durations are a calendar WALK, so changing this re-plans every date in the programme.",
  kind: "mutate",
  params: z.object({
    workdays: z
      .array(z.enum(WEEKDAY_NAMES))
      .min(1)
      .nullable()
      .describe("Working weekdays, e.g. [\"monday\",…,\"saturday\"]. null restores the default."),
    name: z.string().optional().describe("What to call it, e.g. \"6-day site\""),
    exceptions: z
      .array(
        z.object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          working: z.boolean(),
          note: z.string().optional(),
        }),
      )
      .optional()
      .describe("Dated overrides, both directions"),
    hoursPerDay: z
      .number()
      .positive()
      .optional()
      .describe(
        "How many hours a working day of this calendar holds \u2014 what the `40h` converts against. \u26a0 DERIVED when `shifts` are given, so passing both is refused unless they agree.",
      ),
    shifts: z
      .array(z.object({ start: z.string(), end: z.string() }))
      .optional()
      .describe(
        "The working day as HH:MM windows, e.g. [{start:\"08:00\",end:\"12:00\"},{start:\"13:00\",end:\"17:00\"}]. A BREAK is the GAP between two windows. An end at or before its start runs past midnight (a night shift). Required before hour precision can do anything.",
      ),
  }),
  handler: ({ workdays, name, exceptions, shifts, hoursPerDay }) => {
    const s = store();
    if (workdays === null) {
      s.setProjectCalendar(null);
      return { projectCalendar: null, note: "Back to the built-in Monday-to-Friday." };
    }
    /**
     * ⚠ At least one working day, enforced by the schema above. A calendar with
     * none makes every duration an infinite walk — the engine would search
     * forward for a working day forever — so this is refused at the edge rather
     * than discovered as a hang.
     */
    /**
     * \u26a0\u26a0 **Validated HERE, not on arrival at the engine.** `shiftMinutes`
     * refuses overlaps, a zero-length window and an ambiguous `end === start`,
     * and `scheduleSheet` catches anything the engine throws by BLANKING every
     * date on the programme. Refusing at this door turns a wiped schedule into
     * a message naming the bad window.
     */
    if (shifts !== undefined) shiftMinutes(shifts);
    /**
     * ⚠⚠ **Refused at the door rather than left to disagree.** With shifts
     * present the working day's length is DERIVED from them; a stored
     * `hoursPerDay` saying otherwise is one fact with two answers, and this
     * codebase has now been bitten by that exact pair twice — `hoursPerDayOf`
     * read the stored number while the engine derived its own.
     */
    if (shifts !== undefined && hoursPerDay !== undefined) {
      const derived = shiftHours(shifts);
      if (derived !== hoursPerDay) {
        throw new Error(
          `These shifts work ${derived} hours a day, not ${hoursPerDay}. ` +
            `Give the shifts alone — the hours come from them.`,
        );
      }
    }
    const calendar = {
      id: s.sheet.schedule.projectCalendar?.id ?? "cal_project",
      name: name ?? s.sheet.schedule.projectCalendar?.name ?? "Project calendar",
      workdays,
      ...(exceptions === undefined ? {} : { exceptions }),
      ...(shifts === undefined ? {} : { shifts }),
      // ⚠ Only stored when there are NO shifts. With them it is derived, and
      // storing it too would recreate the disagreement this refuses above.
      ...(shifts === undefined && hoursPerDay !== undefined ? { hoursPerDay } : {}),
    };
    s.setProjectCalendar(calendar);
    const after = store();
    return {
      projectCalendar: after.sheet.schedule.projectCalendar,
      /**
       * ⚠ What it DID, not just what was set (invariant 8). A calendar change
       * re-plans the programme, and the finish date is the number somebody
       * actually wanted to know.
       */
      projectFinish: after.derived?.projectFinish ?? null,
    };
  },
});

register({
  name: "schedule.calendars",
  title: "List this sheet's working calendars",
  summary: "Every calendar a row may name, with the id to put in its Calendar cell",
  description:
    "The calendars for this programme \u2014 the project's own and any others defined beside it. \u26a0\u26a0 The `id` is what goes in a row's **Calendar** cell, NOT the name: `schedule.ts` matches on id, and a name is a label somebody may rename. A row with an empty Calendar cell works to the project calendar, which is what every row means unless it says otherwise.",
  kind: "read",
  params: z.object({}),
  handler: () => {
    const s = store();
    const project = s.sheet.schedule.projectCalendar;
    return {
      /**
       * \u26a0 The project's is listed FIRST and flagged, rather than left for the
       * caller to work out. `calendarsFor` puts it at the head because the engine
       * reads `calendars[0]` as `projectCalendarId`; reporting it in a different
       * order here would describe a precedence the product does not have.
       */
      calendars: [
        {
          id: project?.id ?? DEFAULT_CALENDAR.id,
          name: project?.name ?? DEFAULT_CALENDAR.name,
          workdays: project?.workdays ?? DEFAULT_CALENDAR.workdays,
          isProjectCalendar: true,
        },
        ...(s.sheet.schedule.calendars ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          workdays: c.workdays,
          isProjectCalendar: false,
        })),
      ],
      note:
        (s.sheet.schedule.calendars ?? []).length === 0
          ? "Only the project calendar is defined, so every row works to it. Define another with schedule.defineCalendar before naming one on a row."
          : "Put one of these ids in a row's Calendar cell. An empty cell means the project calendar.",
    };
  },
});

register({
  name: "schedule.defineCalendar",
  title: "Define a calendar rows can name",
  summary: "Add, replace or remove one named calendar beside the project's",
  description:
    "The per-row calendars \u2014 define a calendar a row may name in its **Calendar** column. \u26a0 This is NOT the project calendar; use `schedule.setCalendar` for that. \u26a0\u26a0 Replaces the calendar with this `id` if one exists, so calling twice does not create two. Pass `workdays: null` to REMOVE it \u2014 rows still naming it are then warned about by the scheduler rather than silently re-planned onto the project calendar.",
  kind: "mutate",
  params: z.object({
    id: z.string().describe("Stable id. This is what goes in a row's Calendar cell \u2014 rows name it by id, never by name."),
    name: z.string().optional().describe("What a person calls it, e.g. \"Six-day site\". Renaming is safe: rows name it by id."),
    workdays: z
      .array(z.enum(WEEKDAY_NAMES))
      .min(1)
      .nullable()
      .describe("Which weekdays are working. Pass null to REMOVE this calendar."),
    exceptions: z
      .array(z.object({ date: z.string(), working: z.boolean(), note: z.string().optional() }))
      .optional()
      .describe("Dated overrides, both directions"),
    hoursPerDay: z.number().positive().optional(),
    shifts: z.array(z.object({ start: z.string(), end: z.string() })).optional(),
  }),
  handler: ({ id, name, workdays, exceptions, shifts, hoursPerDay }) => {
    const s = store();
    const existing = s.sheet.schedule.calendars ?? [];

    /**
     * \u26a0\u26a0 **The project calendar's id is REFUSED here, not merged.** One
     * calendar, one home: `calendarsFor` de-duplicates by id keeping the project's,
     * so a calendar defined under that id would be silently dropped and the caller
     * would be told it had been stored. `schedule.setCalendar` is the door for that
     * one, and saying so is more use than an error code.
     */
    const projectId = s.sheet.schedule.projectCalendar?.id ?? DEFAULT_CALENDAR.id;
    if (id === projectId) {
      return {
        error: `"${id}" is the project calendar's id. Use schedule.setCalendar to change that one, or give this a different id.`,
      };
    }

    if (workdays === null) {
      if (!existing.some((c) => c.id === id)) return { error: `No calendar: ${id}` };
      s.setCalendars(existing.filter((c) => c.id !== id));
      const gone = store();
      return {
        removed: id,
        calendars: (gone.sheet.schedule.calendars ?? []).map((c) => c.id),
        projectFinish: gone.derived?.projectFinish ?? null,
      };
    }

    // \u26a0 The same two refusals `schedule.setCalendar` makes, at the same door and
    // for the same reasons \u2014 a bad window would otherwise blank every date on the
    // programme, and shifts plus a disagreeing `hoursPerDay` is one fact twice.
    if (shifts !== undefined) shiftMinutes(shifts);
    if (shifts !== undefined && hoursPerDay !== undefined) {
      const derived = shiftHours(shifts);
      if (derived !== hoursPerDay) {
        throw new Error(
          `These shifts work ${derived} hours a day, not ${hoursPerDay}. ` +
            `Give the shifts alone — the hours come from them.`,
        );
      }
    }

    const calendar = {
      id,
      name: name ?? existing.find((c) => c.id === id)?.name ?? id,
      workdays,
      ...(exceptions === undefined ? {} : { exceptions }),
      ...(shifts === undefined ? {} : { shifts }),
      ...(shifts === undefined && hoursPerDay !== undefined ? { hoursPerDay } : {}),
    };
    s.setCalendars([...existing.filter((c) => c.id !== id), calendar]);
    const after = store();
    return {
      calendar,
      calendars: (after.sheet.schedule.calendars ?? []).map((c) => c.id),
      /**
       * \u26a0 What it DID (invariant 8). Defining a calendar nothing names moves no
       * date, and a caller who expected one wants to see that immediately.
       */
      projectFinish: after.derived?.projectFinish ?? null,
      note: "Put this id in a row's Calendar cell to work that row to it.",
    };
  },
});

register({
  name: "schedule.setCriticalThreshold",
  title: "Set the critical-float threshold",
  summary: "How little total float still counts as critical, in days",
  description:
    "The critical threshold — a row is critical when its Total Float is at or below it — in days, per project. Default 0. ⚠ NEGATIVE is allowed and meaningful — a threshold of -5 means \"critical is already five days late\", which is how a recovery programme is run, and negative float is never clamped, because hiding it is how programmes lie.",
  kind: "mutate",
  params: z.object({
    days: z.number().finite().describe("Total float at or below which a row is critical. May be negative."),
  }),
  handler: ({ days }) => {
    const s = store();
    const was = s.sheet.schedule.criticalThresholdDays;
    s.setCriticalThreshold(days);
    /**
     * ⚠ Reports how many rows the change made critical, because a threshold is
     * only meaningful against a programme. "Set to 5" tells you nothing; "set to
     * 5, 18 rows are critical where 4 were" is the answer somebody actually
     * wanted, and invariant 8's habit of saying what a limit did.
     */
    const critical = [...(store().derived?.tasks.values() ?? [])].filter((t) => t.critical).length;
    return { criticalThresholdDays: days, was, critical };
  },
});

register({
  name: "schedule.setHourPrecision",
  title: "Turn hour precision on or off",
  summary: "Whether durations and dates carry hours as well as days",
  description:
    "Hour precision is a per-sheet setting, off by default: most construction programmes are day-grained and hour precision only adds noise. With it ON, a 4h task occupies half a working day and two of them in series share ONE day; with it off a sub-day duration is planned as a whole day. \u26a0\u26a0 It needs the project calendar to define SHIFTS (`schedule.setCalendar`) \u2014 without them the engine has no working day to place work inside, keeps the programme day-grained and says so in a warning. This reports whether that is the case rather than letting it be discovered later.",
  kind: "mutate",
  params: z.object({
    on: z.boolean().describe("true to schedule by the hour, false for whole days"),
  }),
  handler: ({ on }) => {
    const s = store();
    const was = s.sheet.schedule.hourPrecision;
    s.setHourPrecision(on);
    const after = store();
    /**
     * \u26a0 Invariant 8 \u2014 what it DID, not what was set. Turning this on with no
     * shifts defined changes nothing at all, and a caller told only "hourPrecision:
     * true" would reasonably believe the programme had been re-planned.
     */
    const shifts = after.sheet.schedule.projectCalendar?.shifts;
    return {
      hourPrecision: on,
      was,
      inEffect: on && !!shifts,
      note:
        on && !shifts
          ? "The project calendar defines no shifts, so the programme stays day-grained. Set them with schedule.setCalendar."
          : undefined,
      projectFinish: after.derived?.projectFinish ?? null,
    };
  },
});

register({
  name: "schedule.setDefaultSchedulingMode",
  title: "Set the default scheduling mode for new rows",
  summary: "Whether new rows are scheduled by the engine or carry dates you set yourself",
  description:
    "New rows are Auto by default; the default is a project setting. AUTO means the engine owns Start and Finish; MANUAL means the user does, logic still being recorded and drawn but not moving the row. \u26a0 Applies AT CREATION only: changing this never rewrites rows that already exist, so switching back to auto leaves the manual rows manual. \u26a0 The Scheduling column is hidden by default, so a project set to manual is best read with that column shown \u2014 the mode is per-row data, not a mode the whole sheet is in.",
  kind: "mutate",
  params: z.object({
    mode: SchedulingModeSchema.describe("auto (the engine owns the dates) or manual (the user does)"),
  }),
  handler: ({ mode }) => {
    const s = store();
    const was = s.sheet.schedule.defaultSchedulingMode;
    s.setDefaultSchedulingMode(mode);
    /**
     * \u26a0 Reports whether the Scheduling column is SHOWN, because setting the
     * default to manual while \u00a74.6's column is hidden makes new rows behave
     * differently with nothing on screen saying why. Invariant 8's habit of
     * saying what a limit did \u2014 the same reason the threshold reports its
     * critical count rather than echoing the number back.
     */
    const column = findSystemColumn(store().sheet.columns, "scheduling");
    return {
      defaultSchedulingMode: mode,
      was,
      schedulingColumnHidden: column ? column.hidden === true : null,
    };
  },
});

register({
  name: "schedule.setPrimaryBaseline",
  title: "Set the primary baseline",
  summary: "Which baseline the variance columns compare against",
  description:
    "Which baseline the variance columns compare against. ⚠ Load-bearing beyond the columns: DCMA checks 11 and 14 report `notApplicable` until a primary baseline exists, so this is what turns two of the fourteen checks on. Pass null to clear it.",
  kind: "mutate",
  params: z.object({ baseline: z.string().nullable().describe("Baseline name or id; null clears") }),
  handler: ({ baseline }) => {
    const s = store();
    if (baseline === null) {
      s.setPrimaryBaseline(null);
      return { primaryBaseline: null };
    }
    const none = idleReason("schedule.setPrimaryBaseline", { baseline });
    if (none) return { error: `No baseline: ${baseline}. This sheet has none yet — ${none}` };
    const found =
      s.sheet.baselines.find((b) => b.id === baseline) ??
      s.sheet.baselines.find((b) => b.name === baseline);
    if (!found) return { error: `No baseline: ${baseline}` };
    s.setPrimaryBaseline(found.id);
    return { primaryBaseline: found.name, id: found.id };
  },
});

register({
  name: "settings.open",
  title: "Settings",
  summary: "Open settings — one place, searchable, each row showing where its value came from",
  description:
    "Open the settings — one place, searchable, every setting showing its scope and whether it is the shipped default or has been changed. ⚠ The tree lists only what EXISTS: of the eight planned groups this build has the ones whose contents are real, with the rest named as planned-not-built rather than shown as empty tabs. ⚠ A group may hold a SURFACE rather than settings — General ▸ Profiles manages the saved profiles, which are records rather than preferences and so have no setting paths.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    openPanel("settings");
    return {
      groups: SETTINGS_TREE.map((g) => ({
        group: g.label,
        sections: g.sections.map((sec) => sec.settings.map((x) => x.path)).flat(),
        // ⚠ Reported separately, because the line above flattens SETTING PATHS
        // and a surface section has none — General came back as `sections: []`,
        // telling anyone reading this that the group was empty while the panel
        // beside it rendered a working profile manager. Found by driving the
        // app and reading this action's own output in the result drawer.
        surfaces: g.sections.filter((sec) => sec.surface).map((sec) => `${sec.label} (${sec.surface})`),
      })),
      // ⚠ `waitingOn` is the CUSTOMER's sentence and `note` is the engineering
      // detail — see `settingsTree.ts`. This action reports both, because the
      // reader here is automating or diagnosing and the clause reference is the
      // useful half; the PANEL reports only the first. One field served both
      // audiences until 2026-08-30 and the panel was rendering spec references
      // and retracted engineering claims to whoever opened Settings.
      specifiedNotBuilt: PLANNED_SECTIONS.map(
        (p) => `${p.group} ▸ ${p.section} — ${p.waitingOn}${p.note ? ` [${p.note}]` : ""}`,
      ),
    };
  },
});

register({
  name: "workspace.describe",
  title: "Describe the workspace",
  summary: "The current layout: which panels and menus are visible, in what order, and what is open",
  description:
    "The current workspace layout — which rail panels and menus are visible, in what order, and which drawer is open. ⚠ Reports ids that this build does not recognise rather than dropping them: a profile written by a newer version names panels this one has never heard of, and pruning them quietly would degrade the profile the moment it was re-saved.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const w = ws().workspace;
    return {
      rail: {
        visible: drawnRail(VISIBLE_PANELS, w.rail).map((p) => p.id),
        hidden: w.rail.hidden,
        open: w.rail.open,
        unknown: unknownIds([...w.rail.hidden, ...w.rail.order], PANELS),
      },
      menus: {
        // ⚠ Through `resolveVisibleMenus`, which applies §18.3's "a hidden panel
        // hides its menu too". The menu bar calls the same function — reporting
        // a menu here that the screen does not draw is the divergence this
        // codebase keeps finding.
        visible: resolveVisibleMenus(w.menus, w.rail.hidden).map((m) => m.id),
        hidden: w.menus.hidden,
        unknown: unknownIds([...w.menus.hidden, ...w.menus.order], MENU_IDS),
      },
      dock: w.dock,
    };
  },
});

register({
  name: "workspace.railPanel",
  title: "Show or hide a rail panel",
  summary: "Show or hide one of the panels in the rail",
  description:
    "Show or hide one of the activity bar's panels. ⚠ HIDING is what gets recorded, never the visible set — a profile that listed what to show would freeze the product at the day it was saved, and every panel added later would be silently absent from it.",
  kind: "mutate",
  params: z.object({
    /**
     * ⚠⚠ **`z.string()` until 2026-08-23, while the handler accepted a CLOSED
     * SET and printed it in the refusal** — `No such panel: X. Known: a, b, c`.
     * The vocabulary existed and was delivered only to a caller who had already
     * guessed wrong. `manifest()` is what an agent reads to decide what to ask
     * for, so a `describe()` naming ONE of sixteen ids was the whole hint.
     *
     * ⚠ Found by the two-door sweep that closed `column.convertType`'s identical
     * shape the same day: for a rule with two entry points, is there an
     * assertion naming BOTH? The schema and the handler are two doors.
     *
     * ⚠ DERIVED from `PANELS`, never listed out, so a panel added later joins the
     * enum without anybody remembering to — which is the same promise the
     * description makes about profiles.
     */
    panel: z
      .enum(PANELS.map((p) => p.id) as unknown as [string, ...string[]])
      .describe("A panel id, e.g. `baselines`"),
    hidden: z.boolean(),
  }),
  handler: ({ panel, hidden }) => {
    // ⚠ No `PANELS.some(...)` re-check: `dispatch` validates before any handler
    // runs and the enum above is built from this same list, so the branch could
    // not fire — and a guard that cannot fire is worse than no guard here.
    ws().setRailPanelHidden(panel, hidden);
    return { panel, hidden, visible: drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id) };
  },
});

register({
  name: "workspace.menu",
  title: "Show or hide a menu",
  summary: "Show or hide a top-level menu. The commands stay available by name",
  description:
    "Show or hide a top-level menu. ⚠ This hides the MENU, not the capability: every action stays dispatchable from the command palette, a keybinding and this registry, because what the product can do is not the same as what is on screen. A workspace that could delete capabilities would be a permission, and permission is server-side.",
  kind: "mutate",
  params: z.object({
    /** ⚠ `workspace.railPanel`'s shape exactly — see the note there. */
    menu: z
      .enum(MENU_IDS.map((m) => m.id) as unknown as [string, ...string[]])
      .describe("A menu id, e.g. `schedule`"),
    hidden: z.boolean(),
  }),
  handler: ({ menu, hidden }) => {
    // ⚠ The enum above is built from `MENU_IDS`, so a re-check here cannot fire.
    ws().setMenuHidden(menu, hidden);
    const w2 = ws().workspace;
    return { menu, hidden, visible: resolveVisibleMenus(w2.menus, w2.rail.hidden).map((m) => m.id) };
  },
});

register({
  name: "workspace.profile",
  title: "Switch to a shipped workspace profile",
  summary: "Switch to one of the two shipped layouts, scheduling or project management",
  description:
    "Apply one of the two shipped profiles — `scheduling` or `pm`. ⚠ LAYOUT ONLY: the rail, the menus and the dock change, and no preference does. A shipped profile that reset someone's theme or date format would be a role having an opinion about a person's screen. ⚠ A profile HIDES, it does not restrict: everything either profile hides stays dispatchable from here, the palette and a keybinding, and `workspace.reset` is always the way back. The other half: a profile is a view and must never become a price.",
  kind: "mutate",
  params: z.object({
    profile: z
      .string()
      .describe("A shipped profile id — `builtin:scheduling` or `builtin:pm`. The `builtin:` prefix is optional."),
  }),
  handler: ({ profile }) => {
    // Accept the bare name too: an agent reading §18.3 will say "pm", and
    // refusing that over a prefix it cannot see would be a needless dead end.
    const id = isBuiltinProfileId(profile) ? profile : `builtin:${profile}`;
    const builtin = builtinProfileById(id);
    if (!builtin) {
      return {
        error: `No such shipped profile: ${profile}. Known: ${BUILTIN_PROFILES.map((p) => p.id).join(", ")}`,
      };
    }
    useProfilesStore.getState().applyBuiltin(id);
    return {
      profile: builtin.id,
      name: builtin.name,
      description: builtin.description,
      rail: drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id),
      hiddenPanels: ws().workspace.rail.hidden,
      menus: resolveVisible(MENU_IDS, ws().workspace.menus).map((m) => m.id),
      hiddenMenus: ws().workspace.menus.hidden,
      dock: ws().workspace.dock,
      // ⚠ Stated in the RESULT, not just in the description: an agent that just
      // hid five panels on a user's behalf should be able to tell them how to
      // undo it without having to know the registry.
      note: "Nothing was restricted — hidden panels stay reachable by name. `workspace.reset` restores the shipped layout.",
    };
  },
});

/* ────────────────────────────────────────────────────────────────────────────
 * A person's SAVED profiles — `spec.md` §18.3, §18.2.1's General ▸ Profiles.
 *
 * ⚠⚠ **These exist because the store already could and nothing could ask.**
 * `profilesStore` has carried `saveCurrent`, `overwrite`, `apply`, `rename` and
 * `remove` since D11's extension landed; `rename` and `remove` had **no caller
 * anywhere in the product**, and the other three had exactly one — a dropdown.
 * That is the shape this repo has now recorded five times: a correct module with
 * nothing reaching for it, invisible to every test that only asks whether the
 * module works.
 *
 * ⚠ **Consequence a user could feel:** a saved profile was auto-named `Profile 1`
 * and could never be renamed, because `prompt()` is unreliable in the Tauri
 * webview and no other surface called `rename`. `ProfileSelect` told people to
 * "rename in Settings ▸ Profiles" — a section that did not exist.
 *
 * ⚠ **Distinct from `workspace.profile` above, deliberately.** That applies one
 * of §18.3's two SHIPPED profiles and swaps **layout only**; these carry a
 * person's own settings *and* layout. `builtinProfiles.ts` records why the two
 * entry points must not be folded together — a shipped profile carrying a
 * `UserSettings` would make somebody's theme into policy.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Find a saved profile by id or by name.
 *
 * ⚠ **Name as well as id, because the id is a UUID.** Every other surface shows
 * the name; an action reachable only by a string nobody can see is reachable in
 * name only (invariant 9 is about what can actually be dispatched).
 *
 * ⚠ **Ambiguity is REFUSED, never resolved by picking the first.** Names are not
 * unique — `saveCurrent` does not enforce it and should not — so two profiles
 * called "Site" are ordinary. Silently renaming or deleting one of them is the
 * kind of quiet wrong answer invariant 8 forbids for truncation, for the same
 * reason: the caller cannot tell it happened.
 */
const findProfile = (
  key: string,
): { profile: { id: string; name: string } } | { error: string } => {
  const profiles = useProfilesStore.getState().profiles;
  const byId = profiles.find((p) => p.id === key);
  if (byId) return { profile: byId };

  // ⚠ Answered BEFORE the name search, not after it. A builtin id would
  // otherwise fall through to "no such profile", which is true and useless —
  // the caller asked for a real thing at the wrong door.
  const builtin = builtinProfileById(isBuiltinProfileId(key) ? key : `builtin:${key}`);
  if (builtin) {
    return {
      error:
        `\`${builtin.name}\` is one of the shipped profiles, not a saved one. ` +
        "Apply it with `workspace.profile` — that swaps layout only and leaves every preference alone.",
    };
  }

  const named = profiles.filter((p) => p.name.toLowerCase() === key.trim().toLowerCase());
  if (named.length === 1) return { profile: named[0] };
  if (named.length > 1) {
    return {
      error:
        `${named.length} saved profiles are called \`${key}\`. Name one by id: ` +
        named.map((p) => p.id).join(", "),
    };
  }
  return {
    error:
      `No saved profile: ${key}. Saved: ${profiles.map((p) => p.name).join(", ") || "(none)"}. ` +
      `Shipped: ${BUILTIN_PROFILES.map((p) => p.id).join(", ")}.`,
  };
};

/** What every mutating profile action reports back. */
const profilesResult = () => {
  const s = useProfilesStore.getState();
  return {
    profiles: s.profiles.map((p) => ({ id: p.id, name: p.name })),
    active: s.activeProfileId,
  };
};

register({
  name: "workspace.profiles",
  title: "List workspace profiles",
  summary: "Every layout you can apply — the shipped ones and your own — and which is active",
  description:
    "Every profile this person can apply — the two shipped ones and whatever they have saved — and which is active. ⚠ The two kinds are reported SEPARATELY because they do different things: a shipped profile swaps layout only, a saved one carries settings and layout together.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const s = useProfilesStore.getState();
    return {
      shipped: BUILTIN_PROFILES.map((p) => ({ id: p.id, name: p.name, description: p.description })),
      saved: s.profiles.map((p) => ({ id: p.id, name: p.name })),
      active: s.activeProfileId,
      note: "`workspace.profile` applies a shipped one (layout only); `workspace.applyProfile` applies a saved one (settings and layout).",
    };
  },
});

register({
  name: "workspace.saveProfile",
  title: "Save the current setup as a profile",
  summary: "Save the current settings and layout as a named profile",
  description:
    "Snapshot the current settings AND workspace layout as a new named profile. ⚠ A profile is personal and carries no data and no permissions — a profile is a view and must never become a price.",
  kind: "mutate",
  params: z.object({
    name: z.string().describe("What to call it, e.g. `Site review`"),
  }),
  handler: ({ name }) => {
    // ⚠ Refused rather than defaulted. The store falls back to "Untitled" for an
    // empty name, which is right when a dropdown auto-names but wrong here: a
    // caller that passed "" meant something, and inventing a name hides it.
    if (!name.trim()) return { error: "A profile needs a name." };
    const profile = useProfilesStore.getState().saveCurrent(name);
    return { saved: { id: profile.id, name: profile.name }, ...profilesResult() };
  },
});

register({
  name: "workspace.applyProfile",
  title: "Apply a saved profile",
  summary: "Switch to one of your saved profiles, its settings and its layout",
  description:
    "Switch to one of this person's saved profiles — its settings AND its layout. ⚠ For the two SHIPPED profiles use `workspace.profile`, which swaps layout only. ⚠ A profile written by a newer build may name panels this one has never heard of; they are ignored on the way in rather than throwing, and `workspace.reset` is always the way back.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
  }),
  handler: ({ profile }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    useProfilesStore.getState().apply(found.profile.id);
    return { applied: { id: found.profile.id, name: found.profile.name }, ...profilesResult() };
  },
});

register({
  name: "workspace.updateProfile",
  title: "Update a profile from the current setup",
  summary: "Overwrite a saved profile with the setup in force right now",
  description:
    "Overwrite a saved profile with the settings and layout in force right now — the way to amend one without losing its name or making a second copy.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
  }),
  handler: ({ profile }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    useProfilesStore.getState().overwrite(found.profile.id);
    return { updated: { id: found.profile.id, name: found.profile.name }, ...profilesResult() };
  },
});

register({
  name: "workspace.renameProfile",
  title: "Rename a saved profile",
  summary: "Give a saved profile a different name",
  description:
    "Give a saved profile a different name. ⚠ This was unreachable by any route until General ▸ Profiles was built — the store could do it and nothing asked, so a profile auto-named `Profile 1` stayed that way permanently.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
    name: z.string().describe("The new name"),
  }),
  handler: ({ profile, name }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    // ⚠ Same refusal as `saveProfile`, and here the store's fallback is worse:
    // `rename` keeps the OLD name on an empty string, so a caller would be told
    // it succeeded and see nothing change.
    if (!name.trim()) return { error: "A profile needs a name." };
    useProfilesStore.getState().rename(found.profile.id, name);
    return { renamed: { id: found.profile.id, from: found.profile.name, to: name.trim() }, ...profilesResult() };
  },
});

register({
  name: "workspace.removeProfile",
  title: "Delete a saved profile",
  summary: "Delete a saved profile. The settings it holds stay as they are",
  description:
    "Delete one of this person's saved profiles. ⚠ Deletes the PROFILE, never the settings it holds: the live setup is untouched, so deleting the profile you are using changes nothing on screen — it only stops you switching back to it. ⚠ The two shipped profiles cannot be deleted, so a person may always get back to the shipped set.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
  }),
  handler: ({ profile }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    useProfilesStore.getState().remove(found.profile.id);
    return {
      removed: { id: found.profile.id, name: found.profile.name },
      ...profilesResult(),
      note: "The live settings and layout are unchanged — only the saved snapshot is gone.",
    };
  },
});

register({
  name: "workspace.reset",
  title: "Reset the workspace layout",
  summary: "Back to the shipped rail, menus and layout — the way out of a profile that hid something",
  description:
    "Back to the shipped rail, menus and dock. ⚠ The way out of a profile that hid the thing you need — including, on purpose, a workspace that hid the menu you would otherwise use to undo it.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    ws().reset();
    return { rail: drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id) };
  },
});

/* ────────────────────────────────────────────────────────────────────────────
 * Collaboration — `spec.md` §13.3, `plan.md` A16.
 *
 * ⚠ **These exist because A13 says a capability is an ACTION before it is a
 * button.** Joining a room from a menu item and nowhere else would leave the
 * command palette, the keymap, automation and the agent surface unable to do
 * something the product does — and retrofitting that means auditing every click
 * handler, which is the cost A13 was written to avoid paying twice.
 * ──────────────────────────────────────────────────────────────────────────── */

register({
  name: "permission.shareView",
  title: "Share a dynamic view",
  summary: "Give people access to exactly the rows and columns a dynamic view exposes, or take it away",
  description:
    "Give people access to exactly the rows and columns a dynamic view exposes, or take it away. ⚠ REFUSED when the view's filter is one the server could not read the same way — see `shareable` on `permission.views`.",
  kind: "mutate",
  params: z
    .object({
      view: z.string().describe("Name or id"),
      with: z.array(z.string()).optional().describe("User ids/emails to share with; ADDS"),
      withGroups: z.array(z.string()).optional().describe("Group ids to share with; ADDS"),
      remove: z.array(z.string()).optional().describe("User or group ids to stop sharing with"),
    })
    .strict(),
  handler: ({ view, with: users, withGroups, remove }) => {
    const found =
      perms().dynamicViews.find((v) => v.id === view) ?? perms().dynamicViews.find((v) => v.name === view);
    if (!found) return { error: `No dynamic view: ${view}` };

    /**
     * ⚠ **The gate, and it is the reason this action exists rather than a
     * `principals` field on `permission.updateView`.** A filter the server reads
     * differently from this grid hands a recipient rows the author never saw in the
     * exposure count — §14.4's promise, broken at the one moment it matters.
     *
     * ⚠ Refused with the REASONS, because "cannot be shared" is not actionable and
     * "Finish is a date column" is.
     */
    const { sheet } = store();
    const check = viewIsShareable(sheet, found);
    if (!check.ok && (users?.length || withGroups?.length)) {
      return { error: `This view cannot be shared: ${check.reasons.join("; ")}` };
    }

    const dropped = new Set(remove ?? []);
    const principals = [
      ...found.principals.filter((p) => !dropped.has(p.id)),
      ...(users ?? []).map((id: string) => ({ kind: "user" as const, id })),
      ...(withGroups ?? []).map((id: string) => ({ kind: "group" as const, id })),
    ];
    // ⚠ De-duplicated on (kind, id): sharing twice is not sharing more, and a
    // duplicate would show up as a second recipient in every count.
    const seen = new Set<string>();
    const unique = principals.filter((p) => {
      const key = `${p.kind}:${p.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    perms().updateDynamicView(found.id, { principals: unique });
    return {
      view: found.name,
      sharedWith: unique.map((p) => `${p.kind}:${p.id}`),
      // ⚠ **What they will actually get**, not what was asked for. §14.4 is the
      // clause people misread, so the answer says it in rows and columns.
      exposure: viewExposure(sheet, { ...found, principals: unique }, (rowId) => {
        const r = sheet.rows.find((x) => x.id === rowId);
        return r ? matchesFilter(sheet, r, { filter: found.rows }) : false;
      }),
      note:
        "Nothing is granted until the workspace's permission model reaches a server — " +
        "every check happens there, and this is the authoring half.",
    };
  },
});

register({
  name: "collab.createRoom",
  title: "Start a room for this schedule",
  summary: "Start a sync room for this schedule and bind it to the file",
  description:
    "Mint a sync room for this schedule and bind it to the file. ⚠ Refuses if it is already in one — moving a schedule between rooms is not a thing to do by accident.",
  kind: "mutate",
  params: z.object({ force: z.boolean().optional().describe("Re-mint even if already in a room") }).strict(),
  handler: ({ force }) => {
    const sheet = store().sheet;
    if (sheet.roomId && !force) {
      return { error: `This schedule is already in room ${sheet.roomId}.`, room: sheet.roomId };
    }
    // ⚠ `project:` + an opaque id. The room id is what a colleague types to join,
    // so it is minted here and travels IN the file — see A16 and `sheet.roomId`.
    const room = `project:${newId("project")}`;
    store().setSheet({ ...store().sheet, roomId: room });
    return {
      room,
      note: "Give this id and the server address to whoever should join. Save the schedule to keep it.",
    };
  },
});

register({
  name: "collab.connect",
  title: "Connect to the room",
  summary: "Join this schedule's sync room",
  description:
    "Join this schedule's sync room. The address, your identity and your colour come from Settings ▸ Collaboration; the ROOM comes from the schedule itself, and the join code from the local secret store — a credential must never travel in a settings template.",
  kind: "mutate",
  params: z
    .object({
      /** ⚠ Overrides for one call. Absent means "use what is configured". */
      room: z.string().optional(),
      url: z.string().optional(),
      token: z.string().optional(),
    })
    .strict(),
  handler: ({ room, url, token }) => {
    const settings = useSettingsStore.getState().settings.collab;
    const sheet = useSheetStore.getState().sheet;
    const roomId = room ?? sheet.roomId;
    const serverUrl = url ?? settings.serverUrl;
    // ⚠ Refuse with the REASON rather than dialling nothing. A connect that
    // silently does nothing is indistinguishable from a server that is down.
    // ⚠ **`error`, not `reason`** — every other action in this registry refuses with
    // `error`, and the one that did not had its refusals silently swallowed by the
    // first surface that tried to show them. A convention only helps while it is
    // one; a second word for the same thing is how a control ends up doing nothing
    // and saying nothing.
    if (!serverUrl) return { connected: false, error: "No server address is set (Settings ▸ Collaboration)." };
    if (!roomId) return { connected: false, error: "This schedule is not in a room yet." };
    if (!settings.identity) return { connected: false, error: "No identity is set (Settings ▸ Collaboration)." };

    useCollabStore.getState().connect({
      // ⚠ Handed over rather than imported by `collabStore` itself: `state`
      // reaching back into `store` was the last cycle in `plan.md` §5's layer
      // graph, and the conductor is the surface that legitimately holds both.
      store: useSheetStore,
      url: serverUrl,
      room: roomId,
      sheetId: sheet.id,
      token: token ?? useSecretsStore.getState().apiKeys["collab.joinCode"] ?? "",
      // ⚠ `author` must be stable per user and UNIQUE per session: two tabs
      // sharing one author id tie on `ts`, then tie on `author`, and `beats`
      // calls that "neither wins" — the second write vanishes while its author
      // watches. Identity is the person; this is the person in this session.
      author: `${settings.identity}#${crypto.randomUUID().slice(0, 8)}`,
      clientId: crypto.randomUUID(),
      identity: settings.identity,
      name: settings.displayName || settings.identity,
      color: settings.color,
    });
    return { connected: true, room: roomId, url: serverUrl };
  },
});

register({
  name: "collab.disconnect",
  title: "Leave the room",
  summary: "Stop syncing. Edits after this are local until you rejoin",
  description:
    "Stop syncing. ⚠ Edits made after this are local until you rejoin, and any conflicts already raised stay on screen — leaving is not an answer to them.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    useCollabStore.getState().disconnect();
    return { connected: false };
  },
});

register({
  name: "collab.setRoom",
  title: "Set this schedule's room",
  summary: "Bind this schedule to a sync room, or pass an empty id to unbind it",
  description:
    "Bind this schedule to a sync room, or pass an empty id to unbind it. ⚠ The room travels IN the file, because a room is a property of the schedule rather than of the person looking at it.",
  kind: "mutate",
  params: z.object({ room: z.string() }).strict(),
  handler: ({ room }) => {
    const store = useSheetStore.getState();
    store.setSheet({ ...store.sheet, roomId: room });
    return { room };
  },
});

register({
  name: "collab.status",
  title: "Collaboration status",
  summary: "Who is here, whether this client is connected, and how many local edits are waiting to be sent",
  description: "Who is here, whether this client is connected, and how many local edits are waiting to be sent.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const c = useCollabStore.getState();
    return {
      status: c.status,
      room: c.room,
      peers: c.peers.map((p) => ({ name: p.name, at: p.sheet?.rowId ?? null })),
      pending: c.pendingCount,
      conflicts: c.conflicts.length,
    };
  },
});

// ---------------------------------------------------------------------------
// §14.3 — published read-only links
// ---------------------------------------------------------------------------

/**
 * ⚠⚠ **`publish.link` is the FIRST action in this product to carry §3.1's
 * `confirm` guard**, and the guard has existed unused since Phase 0. §3.1 names
 * published links in its own list of outward-facing things, beside transmittals
 * and scheduled delivery: *"an agent must never be able to email forty
 * subcontractors"*. Publishing a programme to a URL anyone holding it can open is
 * the same act with a different envelope.
 *
 * ⚠ The consequence, which is the point rather than a side effect: **the MCP
 * bridge cannot publish.** It dispatches without consent and receives the refusal
 * — an agent may compose the export and must not be the thing that releases it.
 */
function publishDeps() {
  const settings = useSettingsStore.getState().settings.collab;
  return {
    serverUrl: settings.serverUrl,
    // ⚠ In `secretsStore` beside the join code, never in settings: a credential
    // must not travel in an exported settings template.
    adminToken: useSecretsStore.getState().apiKeys["collab.adminToken"] ?? "",
  };
}

register({
  name: "publish.link",
  title: "Publish a read-only link…",
  summary: "Publish this schedule as a read-only link anyone can open without an account",
  description:
    "Publish this schedule as a read-only link anyone can open without an account. ⚠ It serves a STATIC EXPORT frozen at this moment — a PDF of the current output template — so it does not update when the schedule does; re-publish for a fresh one. Optional expiry, password and a no-download flag. ⚠ The link carries YOUR access, frozen: it shows what you can see, not what the recipient could see, so publish the template that says what you mean to say. The URL is returned ONCE and cannot be recovered — the server keeps only a hash of it.",
  kind: "mutate",
  // ⚠ §3.1: outward-facing. See the note above.
  guard: "confirm",
  params: z
    .object({
      templateId: z.string().optional().describe("Which output template to plot. Default: the active one"),
      expiresInDays: z.number().int().positive().max(3650).optional(),
      password: z.string().min(1).optional(),
      noDownload: z.boolean().optional(),
    })
    .strict(),
  handler: async ({ templateId, expiresInDays, password, noDownload }) => {
    const deps = publishDeps();
    // ⚠ Refused BEFORE the plot: rendering a 40-page programme and then finding
    // there is nowhere to send it wastes the only slow part of this.
    const pre = publishPreflight(deps);
    if ("error" in pre) return pre;

    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const out = plot(ctx.input);
    const bytes = pagesToPdf(out.pages, { library: faceLibrary() });
    const sheet = useSheetStore.getState().sheet;
    const settings = useSettingsStore.getState().settings;
    const identity = settings.collab.identity;
    const now = Date.now();

    /**
     * §18.2.1's Collaboration ▸ Sharing, at WORKSPACE scope. ⚠ Applied HERE
     * rather than in the panel so an agent calling this action gets the firm's
     * standard too — the panel pre-fills the same values so the person sees what
     * they are about to publish, and this is the authority if the two disagree.
     */
    const opts = withShareDefaults({ expiresInDays, password, noDownload }, settings.sharing);

    const minted = await mintPublishedLink(deps, {
      capability: "viewSheet",
      targetId: sheet.id,
      ...(opts.expiresInDays ? { expiresAt: now + opts.expiresInDays * 86_400_000 } : {}),
      ...(opts.password ? { password: opts.password } : {}),
      ...(opts.noDownload ? { noDownload: opts.noDownload } : {}),
      // ⚠ A DECLARED name, and worth what `hello.identity` is worth on self-hosted
      // — useful in the listing, no kind of proof.
      createdBy: identity || "unknown",
      contentType: "application/pdf",
      filename: `${sheet.name || "Schedule"}.pdf`,
      renderedAt: now,
      bytesBase64: bytesToBase64(bytes),
    });
    if ("error" in minted) return minted;
    return {
      url: minted.url,
      id: minted.id,
      pages: out.pageCount,
      template: ctx.template.name,
      note: "Copy this URL now — the server keeps only a hash of it and cannot show it again.",
    };
  },
});

/**
 * ⚠ **One shape for one thing.** This action RESHAPES a link — `revokedAt` becomes
 * `revoked`, epoch ms become ISO strings — and the panel that reads it used to be
 * typed as the raw wire row, so it looked for `revokedAt` on an object that no
 * longer had one. A revoked link therefore rendered as live, with a Revoke button,
 * against a server that had already killed it. **TypeScript did not catch it
 * because the dispatch result was CAST**, and a cast is a claim rather than a
 * check. Exporting the type is what makes the compiler the thing that notices.
 */
export interface PublishedLinkSummary {
  id: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  accessCount: number;
  revoked: boolean;
  hasPassword: boolean;
}

export function summarizeLink(l: PublishedLinkRow): PublishedLinkSummary {
  return {
    id: l.id,
    createdBy: l.createdBy,
    createdAt: new Date(l.createdAt).toISOString(),
    expiresAt: l.expiresAt ? new Date(l.expiresAt).toISOString() : null,
    accessCount: l.accessCount,
    revoked: l.revokedAt !== null,
    hasPassword: l.hasPassword,
  };
}

register({
  name: "publish.list",
  title: "Published links…",
  summary: "Every link this workspace has published, with how often each has been opened",
  description:
    "Every link this workspace has published, with their access counts. ⚠ A revoked link is still LISTED — revocation is a stamp, so 'when did this stop working' has an answer — and its stored export is gone.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const listed = await listPublishedLinks(publishDeps());
    if ("error" in listed) return listed;
    return { links: listed.links.map(summarizeLink) };
  },
});

register({
  name: "publish.revoke",
  title: "Revoke a published link",
  summary: "Stop a published link working, immediately",
  description:
    "Stop a published link working, immediately. ⚠ Its stored export is DELETED with it: the row survives so the link stays listed with its access count, but the schedule somebody has withdrawn does not stay sitting on a server that serves it without an account. ⚠ There is no un-revoke — re-publish instead.",
  kind: "mutate",
  // ⚠ Not guarded. `confirm` is about outward-facing RELEASE (§3.1); withdrawing
  // access is the safe direction, and a guard on it would put a dialog between a
  // person and the fastest thing they can do about a link they regret.
  params: z.object({ id: z.string().min(1) }).strict(),
  handler: async ({ id }) => {
    const done = await revokePublishedLink(publishDeps(), id);
    if ("error" in done) return done;
    return { revoked: id };
  },
});

// ---------------------------------------------------------------------------
// docs/hosting.md §4a — the permission model, delivered to the server
// ---------------------------------------------------------------------------

/**
 * ⚠⚠ **D12 said the whole permissions surface lives in Sequence; invariant 6 says
 * only the SERVER may believe it. Until these two actions there was no way for the
 * rules to travel between the two.** The panel has authored a model since
 * 2026-07-28 that the server had no way to receive.
 *
 * ⚠ **`permission.push` carries §3.1's `confirm` guard**, and it is a judgement
 * call worth stating: §3.1's list names outward-facing SENDING — transmittals,
 * scheduled delivery, notifications, published links — and this is neither a send
 * nor a bulk date move. It is guarded because of what it does rather than what it
 * resembles: **it replaces, wholly and immediately, what every other person on that
 * server may see.** One push can revoke a team or hand a stranger a workspace, with
 * no undo on the far side. ⚠ The consequence is deliberate — an agent may draft a
 * model and may not install it. ⚠ If §3.1 is ever revised, this is an extension of
 * its list and wants a clause of its own rather than remaining an inference.
 */
register({
  name: "permission.push",
  title: "Send the permission model to the server…",
  summary: "Send the roles and dynamic views authored here to the server, which is what actually enforces them",
  description:
    "Send this workspace's authored roles and dynamic views to the collaboration server, which is the only thing that enforces them. ⚠ It REPLACES the server's model wholly — anything authored elsewhere and not present here is gone, and if two admins push at once the last one wins and the other is not told. ⚠ The server stamps its OWN workspace id. ⚠ Needs the server admin token (Permissions panel): self-hosted has no other authentication.",
  kind: "mutate",
  guard: "confirm",
  params: NO_ARGS,
  handler: async () => {
    const { assignments, dynamicViews } = usePermissionsStore.getState();
    const out = await pushPermissionModel(publishDeps(), { assignments, dynamicViews });
    if ("error" in out) return out;
    return {
      workspaceId: out.workspaceId,
      assignments: out.assignments,
      dynamicViews: out.dynamicViews,
      note: "The server now enforces this model for everyone who connects.",
    };
  },
});

register({
  name: "permission.pull",
  title: "What is the server enforcing?",
  summary: "Read back the permission model the server is really enforcing, to compare it with the authored one",
  description:
    "Read back the permission model the server is actually enforcing, so an authored model can be compared with a live one. ⚠ A NULL model means nothing is authored there, which grants nobody anything — it never means 'no restrictions'. ⚠ Read-only: this never changes what is on the server or in this app.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const out = await pullPermissionModel(publishDeps());
    if ("error" in out) return out;
    const local = usePermissionsStore.getState();
    return {
      workspaceId: out.workspaceId,
      enforcing: out.model
        ? { assignments: out.model.assignments.length, dynamicViews: out.model.dynamicViews.length }
        : null,
      authoredHere: { assignments: local.assignments.length, dynamicViews: local.dynamicViews.length },
      // ⚠ A count comparison, not a diff. Saying "in sync" from two numbers would
      // be a claim this cannot support — two models can agree on counts and differ
      // on every rule in them.
      note: out.model
        ? "Counts only. Equal counts are not proof the two models agree."
        : "The server is enforcing NOTHING, which grants nobody anything.",
    };
  },
});

// ---------------------------------------------------------------------------
// §13.4 — restoring a row to a prior state
// ---------------------------------------------------------------------------

register({
  name: "history.restoreRow",
  title: "Restore this row to an earlier state",
  summary: "Put a row's cells back as they stood at a moment in its history",
  description:
    "Put a row's cells back as they stood at a moment in its history. ⚠ It REFUSES when the log does not reach back that far — restoring to a state that was never real would write a fiction into the schedule and record it as an edit somebody made. ⚠ Only cells are restored: a deleted row is not resurrected and a move is not undone. ⚠ The restore is itself an edit — it is recorded, it syncs, and one undo takes it back.",
  kind: "mutate",
  params: z
    .object({
      rowId: z.string().min(1),
      at: z.number().int().positive().describe("Epoch ms — a moment from `history.points`"),
    })
    .strict(),
  handler: ({ rowId, at }) => {
    const sheet = useSheetStore.getState().sheet;
    const row = sheet.rows.find((r) => r.id === rowId);
    if (!row) return { error: `No row ${rowId} on this sheet.` };

    const entries = useHistoryStore.getState().entries;
    const out = cellsAt(entries, rowId, at, row.cells);
    /**
     * ⚠ **The refusal is the feature.** A plausible-but-unverifiable row is the one
     * outcome §13.4 must not produce, and the message says what would fix it.
     *
     * ⚠ **The PANEL cannot reach this branch, and that is a property worth knowing
     * rather than a dead path.** Its buttons come from `restorePoints`, which
     * returns the timestamps of entries the log actually holds — so every point a
     * person can click has an entry at that moment and is reachable by
     * construction. This branch is for the AGENT surface, where an arbitrary `at`
     * can be supplied, and for a caller that keeps a timestamp while the log moves
     * on beneath it. Verified by driving the panel: every offered point restored.
     */
    if (!out.complete) {
      return {
        error:
          "This row's history does not reach back that far, so it cannot be restored to that moment. " +
          "The log is bounded and older entries may have been dropped or left in the file.",
        restored: false,
      };
    }
    if (out.undone === 0) return { restored: false, note: "That is already how this row stands." };

    // ⚠ Through `setCells`, so it is ONE undo step (§2.2), one diff to the room,
    // and one set of history entries — a restore is an ordinary edit, not a
    // privileged rewrite of the past.
    const writes = [...new Set([...Object.keys(row.cells), ...Object.keys(out.cells)])].map((columnId) => ({
      rowId: rowId as RowId,
      columnId: columnId as ColumnId,
      value: (out.cells[columnId] ?? null) as CellValue,
    }));
    useSheetStore.getState().setCells(writes);
    return { restored: true, changes: out.undone, at: new Date(at).toISOString() };
  },
});

register({
  name: "history.points",
  title: "When could this row be restored to?",
  summary: "The moments a row could be restored to, newest first",
  description:
    "The moments a row could be restored to, newest first. ⚠ One per distinct TIMESTAMP rather than per entry: a single commit stamps every entry alike, so a point per entry would offer identical choices and let somebody restore to the middle of one edit.",
  kind: "read",
  params: z.object({ rowId: z.string().min(1) }).strict(),
  handler: ({ rowId }) => ({
    points: restorePoints(useHistoryStore.getState().entries, rowId).map((at) => ({
      at,
      when: new Date(at).toISOString(),
    })),
  }),
});

register({
  name: "history.export",
  title: "Export the activity log…",
  summary: "Export the activity log as CSV, filtered by row, column, person or date",
  description:
    "Export the activity log as CSV, filterable by row, column, person and date range. ⚠ The file carries its own PROVENANCE — which record it came from, the window it covers, how many entries exist beyond it, the RETENTION WINDOW it was cut with (re-applied at the moment of export, and how many entries that window and the log's 5000-entry limit dropped), and that the 'who' is a name declared by a client rather than an identity this system verified. An export for a claim is read by somebody who was not there, and a spreadsheet of names with no provenance reads as more than it is. ⚠ Values that would execute in a spreadsheet are made inert.",
  kind: "read",
  params: z
    .object({
      rowId: z.string().optional(),
      columnId: z.string().optional(),
      author: z.string().optional().describe("A person, not a session — 'ann@x', not 'ann@x#a1b2'"),
      kind: z
        .enum(["cell", "row", "rowDelete", "structure"])
        .optional()
        .describe("Which kinds of change. `structure` is sheet and permission changes."),
      from: z.number().int().positive().optional().describe("Epoch ms, inclusive"),
      to: z.number().int().positive().optional(),
    })
    .strict(),
  handler: (filter) => {
    const sheet = useSheetStore.getState().sheet;
    /**
     * ⚠⚠ §13.4's retention window is re-applied AT THE EXPORT'S OWN MOMENT, before
     * anything is read. The log prunes on append, so a session left idle past the
     * window still holds entries the window has passed — and an export is exactly
     * the document that must not contain them while its header says it does not.
     */
    const exportedAt = Date.now();
    useHistoryStore.getState().retain(exportedAt);
    const h = useHistoryStore.getState();
    const collab = useCollabStore.getState();
    /**
     * ⚠ **The ROOM's record when connected, and it is labelled as such.** The two
     * logs are never merged (see `historyStore`), so an export has to pick one and
     * say which — an export that silently blended them would be the fuzzy merge
     * this product declined to build, delivered as a file somebody argues from.
     */
    const useRoom = collab.status === "live" && h.remote !== null;
    const source = useRoom ? h.remote!.entries : h.entries;
    const total = useRoom ? h.remote!.total : Math.max(h.fileTotal, h.entries.length);

    const rows = sheet.rows;
    const retention = {
      days: h.retentionDays,
      cutoff: retentionCutoff(exportedAt, h.retentionDays),
      droppedByAge: h.droppedByAge,
      droppedByCap: h.droppedByCap,
      ceiling: HISTORY_LIMIT,
    };
    const csv = toCsv(filterHistory(source, filter), {
      source: useRoom ? "room" : "local",
      total,
      sheetName: sheet.name,
      exportedAt,
      retention,
      // ⚠ §1.4's row NUMBER, and `null` when the row is gone — a deleted row has no
      // number, and inventing one points an auditor at whatever sits there now.
      rowNumber: (rowId) => {
        const i = rows.findIndex((r) => r.id === rowId);
        return i === -1 ? null : i + 1;
      },
      columnName: (columnId) => sheet.columns.find((c) => c.id === columnId)?.name ?? columnId,
      // ⚠ The filter travels with the file — see `ExportContext.filter`.
      filter,
    });
    return {
      source: useRoom ? "room" : "local",
      entries: filterHistory(source, filter).length,
      of: total,
      // ⚠ The window as data, for an agent — the CSV states it in prose. `null`
      // for the room's record, which this machine's window never touched.
      retention: useRoom
        ? null
        : {
            days: retention.days,
            since: retention.cutoff === null ? null : new Date(retention.cutoff).toISOString(),
            droppedByAge: retention.droppedByAge,
            droppedByCap: retention.droppedByCap,
          },
      csv,
    };
  },
});

register({
  name: "history.recoverable",
  title: "What deleted rows can be recovered?",
  summary: "Deleted rows that could still be put back, newest first",
  description:
    "Rows the activity log says were deleted and could be put back, newest first. ⚠ The RETENTION WINDOW is the log's own reach — a row is recoverable for exactly as long as its deletion entry survives, and no longer. ⚠ A row already back on the sheet is not listed: recovering it again would duplicate it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const rows = useSheetStore.getState().sheet.rows;
    const onSheet = new Set(rows.map((r) => String(r.id)));
    return {
      rows: recoverableRows(useHistoryStore.getState().entries, (id) => onSheet.has(id)).map((r) => ({
        rowId: r.rowId,
        deletedAt: new Date(r.at).toISOString(),
        deletedBy: displayAuthor(r.author),
      })),
    };
  },
});

register({
  name: "history.recoverRow",
  title: "Recover a deleted row",
  summary: "Put a deleted row back with the values it held when it went",
  description:
    "Put a deleted row back with the values it held when it was deleted. ⚠ It REFUSES when the log no longer carries them — a row recovered without its values is not the row that was deleted, and returning an empty one under its old id would look like a successful recovery. ⚠ The row comes back at the END of the sheet, not at its old position: the rows around it have moved on, and guessing where it belonged would be a placement nobody chose.",
  kind: "mutate",
  params: z.object({ rowId: z.string().min(1) }).strict(),
  handler: ({ rowId }) => {
    const store = useSheetStore.getState();
    if (store.sheet.rows.some((r) => String(r.id) === rowId)) {
      return { error: "That row is already on this sheet.", recovered: false };
    }
    const found = deletedRow(useHistoryStore.getState().entries, rowId);
    if (!found) {
      return {
        error:
          "This row cannot be recovered: the activity log no longer carries the values it held. " +
          "A deleted row is recoverable for as long as the activity log keeps its deletion, and this one has passed out of it. Settings ▸ Advanced ▸ Data sets how long the log keeps changes.",
        recovered: false,
      };
    }

    /**
     * ⚠ **A NEW id, not the old one.** Re-using it would collide with the tombstone
     * the room holds for that id under LWW — the delete would win the race and the
     * recovered row would vanish again, in front of whoever recovered it. A recovery
     * is a new row carrying the old values, and the history says where they came
     * from.
     */
    const newRowId = store.addRow();
    store.setCells(
      Object.entries(found.cells).map(([columnId, value]) => ({
        rowId: newRowId,
        columnId: columnId as ColumnId,
        value: value as CellValue,
      })),
    );
    return {
      recovered: true,
      rowId: newRowId,
      from: rowId,
      deletedAt: new Date(found.at).toISOString(),
      note: "Recovered as a new row at the end of the sheet, with the values it held when deleted.",
    };
  },
});

export { conductor };

/* ─── §16.2's Build quantity link ─────────────────────────────────────────── */

register({
  name: "quantity.import",
  title: "Import quantities from Build",
  summary: "Read the quantities Build has published. It never overwrites one you have accepted",
  description:
    "Read the quantity-link document Build's QEXPORT writes. ⚠⚠ It NEVER rewrites an " +
    "accepted quantity: a row whose quantity has moved is FLAGGED out of date and shows old " +
    "versus new, because a schedule that changed because somebody moved a wall, without telling " +
    "anyone, is worse than a stale one. ⚠ A link no row is bound to is reported, never turned " +
    "into a row — what work a quantity represents is Sequence's to author. ⚠ A bound row whose " +
    "link vanished KEEPS its quantity. ⚠ Build owns the quantity; Sequence owns duration and cost.",
  kind: "mutate",
  params: z.object({ text: z.string().min(1) }),
  handler: ({ text }) => {
    const outcome = store().importQuantities(text);
    if ("refused" in outcome) throw new Error(outcome.refused);
    return outcome;
  },
});

register({
  name: "schedule.exportStatus",
  title: "Export schedule status for Build",
  summary: "Write the schedule-status document that Build reads to colour a view",
  description:
    "Write the schedule-status document — what Build colours a view by. " +
    "⚠⚠ It carries DATES, not just a status: a status is computed AT a date and the 4D scrub is " +
    "a date SLIDER, so a document of statuses could colour only the data date and nothing else. " +
    "⚠ Keyed by phase NAME and by link id, because a phase covers elements no row is bound to " +
    "while a link covers a row in no phase. ⚠ A phase here is a name that ARRIVED from Build — " +
    "Sequence authors no phase list, which is how \"the same phase\" holds by construction. " +
    "⚠ Only ACCEPTED quantities colour; `incoming` is what Build now says and nobody has taken on.",
  kind: "read",
  params: z.object({
    /**
     * ⚠ Sequence authors no project number — nothing in `spec.md` gives it one — so it is passed
     * or left empty rather than invented. It is metadata for a reader, never a key.
     */
    projectNumber: z.string().optional(),
  }),
  handler: ({ projectNumber }) => {
    const { sheet, derived } = store();
    // ⚠ A sheet the engine will not schedule has no dates to export, and a document of invented
    // ones would colour a model from nothing. Refused with the reason rather than emitted empty.
    if (!derived) {
      throw new Error(
        "This sheet has no schedule to export — turn scheduling on, and fix any dependency cycle first.",
      );
    }
    const document = buildScheduleStatusDocument(sheet, derived, {
      name: sheet.name,
      number: projectNumber ?? "",
    });
    return {
      text: serializeScheduleStatus(document),
      dataDate: document.dataDate,
      phases: document.entries.filter((e) => e.kind === "phase").length,
      links: document.entries.filter((e) => e.kind === "link").length,
      // ⚠ Reported, because zero is the answer a person needs explaining: nothing is bound to a
      // Build link yet, so there is nothing for Build to colour and the document is honest but
      // empty. Silence here would read as a broken export.
      note:
        document.entries.length === 0
          ? "No row is bound to a Build quantity, so this document colours nothing. Import a " +
            "quantity-link document and bind a row first."
          : null,
    };
  },
});

register({
  name: "quantity.bind",
  title: "Bind a row to a Build quantity",
  summary: "Point a row's quantity column at one of Build's links",
  description:
    "Point a row's quantity column at one of Build's links. ⚠ **This is the act that " +
    "makes a quantity a row's** — an import alone changes nothing, because it only touches " +
    "bindings that already exist. ⚠ One binding per (row, column): re-binding replaces, since a " +
    "cell with two quantities has no rule for which it shows.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().min(1),
    columnId: z.string().min(1),
    linkId: z.string().min(1),
    text: z.string().min(1),
  }),
  handler: ({ rowId, columnId, linkId, text }) => {
    const outcome = store().importQuantities(text);
    if ("refused" in outcome) throw new Error(outcome.refused);
    const link = outcome.links.find((l) => l.id === linkId);
    if (!link) {
      throw new Error(
        `That document has no link "${linkId}". It carries: ${outcome.links.map((l) => l.id).join(", ") || "(none)"}`,
      );
    }
    store().bindQuantity(rowId as never, columnId as never, link);
    return { rowId, columnId, linkId, value: link.value, unit: link.unit, basis: link.basisText };
  },
});

register({
  name: "quantity.accept",
  title: "Accept Build's new quantity",
  summary: "Take what Build now says a row's quantity is",
  description:
    "Take what Build now says for one row. ⚠⚠ **The only thing in the mechanism that " +
    "changes what a row is worth**, and it is a deliberate act — everything else can flag, " +
    "report and explain, and nothing else can rewrite.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional(), columnId: z.string().optional() }),
  handler: ({ rowId, columnId }) => {
    const r = rowId ?? store().selection.rowId;
    const c = columnId ?? store().selection.columnId;
    if (!r || !c) throw new Error("Select the quantity cell to accept, or name a row and column.");
    store().acceptQuantity(r as never, c as never);
    return { rowId: r, columnId: c };
  },
});

// ---- §13.5's notifications ------------------------------------------------
//
// ⚠ Invariant 9: none of the centre may be reachable only by clicking. The panel
// authors the same things these do.
//
// ⚠⚠ **None of these carries a `confirm` guard, and that is the correct reading
// of §3.1 rather than an omission.** `conductor.ts` names notifications among the
// outward-facing acts needing human approval — but what it means is SENDING one,
// which is §13.5's email channel and belongs to a server. Reading your own
// centre, marking something read, and choosing what to follow are none of them
// outward-facing: nothing leaves this machine. `publish.link` remains the guard's
// only user until something here actually sends.

register({
  name: "notifications.list",
  title: "List notifications",
  summary: "What you have been told and why, newest first",
  description:
    "The notification centre — what you have been told and why, newest first. ⚠ Each carries its CAUSE: the notification says why, not just that something changed. ⚠ A notification marked `heldFor` was DEFERRED into the digest by quiet hours or your hourly cap — it was never discarded, and it is shown here regardless. ⚠ You are never notified about your own actions, so working alone this is empty, which is correct rather than broken.",
  kind: "read",
  params: z.object({ unreadOnly: z.boolean().optional() }).strict(),
  handler: ({ unreadOnly }) => {
    const s = useNotificationsStore.getState();
    const me = useSettingsStore.getState().settings.collab.identity || "";
    const rows = [...s.notifications]
      .reverse()
      .filter((n) => (unreadOnly ? !n.read : true))
      .map((n) => ({
        id: n.id,
        at: n.at,
        kind: n.kind,
        cause: n.cause,
        actor: n.actor,
        rowId: n.rowId,
        read: n.read,
        heldFor: n.heldFor,
      }));
    return {
      // ⚠ Reported even when zero: an empty centre with no identity set means
      // "nothing can be addressed to you", which is a different fact from
      // "nothing happened", and an agent cannot tell them apart otherwise.
      identity: me || null,
      unread: unreadCount(s.notifications, me),
      total: s.notifications.length,
      notifications: rows,
    };
  },
});

register({
  name: "notifications.read",
  title: "Mark a notification read",
  summary: "Mark a notification read, or all of them, or put one back to unread",
  description:
    "Mark one notification read, or all of them with `all`. Pass `read: false` to put one back to unread.",
  kind: "mutate",
  params: z.object({ id: z.string().optional(), all: z.boolean().optional(), read: z.boolean().optional() }).strict(),
  handler: ({ id, all, read }) => {
    const s = useNotificationsStore.getState();
    if (all) {
      s.markAllRead();
      return { marked: "all" };
    }
    if (!id) return { error: "Name a notification id, or pass all: true. Call notifications.list for the ids." };
    if (!s.notifications.some((n) => n.id === id)) {
      return { error: `No such notification: ${id}. Call notifications.list for the ids.` };
    }
    s.markRead(id, read ?? true);
    return { id, read: read ?? true };
  },
});

register({
  name: "notifications.follow",
  title: "Follow something",
  summary: "Follow this schedule, a row, a saved view or a filter",
  description:
    "Notification subscriptions — follow this schedule, one row, a saved view, or a filter. ⚠ You are ALREADY notified about every @mention and about any thread you have spoken in, whether or not you follow anything: this adds to that, it does not replace it. ⚠ A per-target `cadence` overrides your digest setting for this one thing; omit it to inherit.",
  kind: "mutate",
  params: z
    .object({
      /**
       * ⚠⚠ **`filter` WAS MISSING HERE UNTIL 2026-08-29, AND EVERYTHING BEHIND IT
       * WAS ALREADY BUILT.** `SubscriptionTargetSchema` has carried four kinds
       * since it was written; `subscriptionCovers` handles `filter`; three tests
       * exercise that branch; and `App.tsx`'s injected `matchRow` implements it
       * against §3.4's `matchesFilter`. **The only thing missing was this list**,
       * so §13.5's own worked example — *"notify me about anything critical in
       * this project" is a filter subscription* — could not be expressed.
       *
       * ⚠⚠ **AND THE DESCRIPTION ABOVE ALREADY PROMISED IT** — *"a saved view, or
       * a filter"* — so the sentence and the schema contradicted each other
       * inside ONE registration. **A door that advertises what it refuses is
       * worse than one that stays quiet**, and it is the same defect
       * `column.convertType` had against `column.insert`.
       *
       * ⚠ It is the shape the comment below this one warns about, committed one
       * field above the warning: **the same rule at N doors**. `enumDoors` now
       * compares this list against the model's union so it cannot drift again.
       */
      target: z
        .enum(["sheet", "row", "view", "filter"])
        .describe("What to follow. `row` uses the selected row unless rowId is given; `filter` takes a filter."),
      rowId: z.string().optional(),
      viewId: z.string().optional(),
      /**
       * ⚠ §3.4's `FilterSchema`, never a second condition model — the same reuse
       * `model/notification.ts` insists on. An INLINE filter rather than a named
       * one because that is what the model stores: `view` already covers
       * following something saved, and §13.5's example is an expression.
       */
      filter: FilterSchema.optional(),
      // ⚠⚠ **`DIGEST_CADENCES`, not the literals.** This list is defined once in
      // `model/notification.ts` and was spelled out at three doors — the model,
      // this action and the settings schema. They AGREED, which is the only
      // reason nobody noticed: *the same rule at N doors* only bites when one
      // is extended, and then the new value is accepted by the model and
      // refused by every route that could set it.
      cadence: z.enum(DIGEST_CADENCES).optional(),
    })
    .strict(),
  handler: ({ target, rowId, viewId, filter, cadence }) => {
    const s = useNotificationsStore.getState();
    if (target === "sheet") {
      const sub = s.subscribe({ kind: "sheet" }, cadence ?? null);
      return { id: sub.id, following: "this schedule", cadence: sub.cadence };
    }
    if (target === "row") {
      const r = rowId ?? store().selection.rowId;
      if (!r) return { error: "Select a row to follow, or name one with rowId." };
      if (!store().sheet.rows.some((x) => String(x.id) === String(r))) {
        return { error: `No such row: ${r}` };
      }
      const sub = s.subscribe({ kind: "row", rowId: r as never }, cadence ?? null);
      return { id: sub.id, following: `row ${r}`, cadence: sub.cadence };
    }
    if (target === "filter") {
      // ⚠ Refused rather than defaulted. An empty filter matches every row, so a
      // caller who forgot the argument would silently get a SHEET subscription
      // wearing a filter's name — the quiet wrong answer this repo keeps finding.
      if (!filter || filter.conditions.length === 0) {
        return { error: "Give a filter with at least one condition. An empty filter follows the whole schedule — use target: \"sheet\" if that is what you mean." };
      }
      const sub = s.subscribe({ kind: "filter", filter }, cadence ?? null);
      return { id: sub.id, following: `a filter of ${filter.conditions.length} condition(s)`, cadence: sub.cadence };
    }
    if (!viewId) return { error: "Name a view with viewId. Call view.list for the ids." };
    if (!store().sheet.views.some((v) => String(v.id) === viewId)) {
      return { error: `No such view: ${viewId}. Call view.list for the ids.` };
    }
    const sub = s.subscribe({ kind: "view", viewId: viewId as never }, cadence ?? null);
    return { id: sub.id, following: `view ${viewId}`, cadence: sub.cadence };
  },
});

register({
  name: "notifications.unfollow",
  title: "Stop following something",
  summary: "Remove one subscription",
  description:
    "Remove one subscription. ⚠ It does NOT stop @mentions reaching you, and it does not leave a thread you have spoken in — both are unconditional.",
  kind: "mutate",
  params: z.object({ id: z.string() }).strict(),
  handler: ({ id }) => {
    const s = useNotificationsStore.getState();
    if (!s.subscriptions.some((x) => x.id === id)) {
      return { error: `No such subscription: ${id}. Call notifications.following for the ids.` };
    }
    s.unsubscribe(id);
    return { unfollowed: id };
  },
});

register({
  name: "notifications.following",
  title: "List what you follow",
  summary: "What you follow, and how often each one tells you",
  description:
    "Your notification subscriptions, with the cadence each resolves to. ⚠ `cadence: null` means it inherits your digest setting rather than being off — the two are different, and collapsing them would make changing your default silently skip every subscription made before it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    digestDefault: useSettingsStore.getState().settings.notifications.digest,
    subscriptions: useNotificationsStore.getState().subscriptions.map((s) => ({
      id: s.id,
      target: s.target,
      cadence: s.cadence,
      inherits: s.cadence === null,
    })),
  }),
});

register({
  name: "notifications.open",
  title: "Notifications",
  summary: "Open the notification centre in the rail",
  description: "Open the notification centre in the rail.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    openPanel("notifications");
    const s = useNotificationsStore.getState();
    const me = useSettingsStore.getState().settings.collab.identity || "";
    return { unread: unreadCount(s.notifications, me), total: s.notifications.length };
  },
});

// ---- View ▸ Panels --------------------------------------------------------
//
// ⚠⚠ **This whole submenu was DEAD.** `MenuBar.tsx` generates an item per panel
// named `panel.<id>`, `enabled()` is `conductor.has(item.action)`, and **no
// `panel.*` action was registered anywhere** — so all fourteen rendered disabled,
// including the nine that are built and reachable from the rail one icon away.
// A submenu of greyed items for features that exist is worse than no submenu: it
// reads as "not built yet" about things that are.
//
// ⚠ **Generated from `PANELS`, and only for `built: true`.** An unbuilt panel
// stays unregistered and therefore stays greyed, which is exactly the behaviour
// `panels.ts` documents ("`built: false` items render disabled rather than
// hidden"). Registering all fourteen would have made five stubs clickable.
//
// ⚠ One registration loop rather than fourteen hand-written blocks, because the
// list is data and a hand-kept copy is the thing that goes stale — the same
// argument `settings.list` makes for covering the whole settings tree.
for (const panel of PANELS) {
  if (!isPanelEnabled(panel)) continue;
  register({
    name: `panel.${panel.id}`,
    title: panel.label,
    // ⚠ Derived, and it is the one place a derived summary is right: every one
    // of these is the same sentence with a different noun, so writing sixteen
    // by hand would be sixteen chances to drift from the label beside them.
    summary: `Open the ${panel.label} panel`,
    description: `Open the ${panel.label} panel — the same as clicking its icon on the activity rail.`,
    kind: "read",
    params: NO_ARGS,
    handler: () => {
      openPanel(panel.id);
      return { opened: panel.id, spec: panel.spec };
    },
  });
}

// ---- `keymap.md` open item 1 — the user's own key bindings ----------------
//
// ⚠ Invariant 9: rebinding must not be reachable only by editing a file by hand.
//
// ⚠⚠ **THIS SAID "there is no rebinding UI, and §18.2.1's General ▸ Shortcuts
// stays planned until there is". BOTH ARE FALSE and were when written below.**
// `ui/ShortcutsSettings.tsx` captures a chord and calls `setBindings`, and
// `SettingsPanel.tsx` renders it as General ▸ Shortcuts —
// `profileActions.test.ts` asserts that surface is reported. ⚠ Twenty-two lines
// down, the same file already said so: "it is no longer the only one:
// `ShortcutsSettings.tsx` renders them". **One file, two comments, one of them
// describing a product that no longer exists.**

register({
  name: "keys.list",
  title: "List key bindings",
  summary: "Every key binding the app will act on, plus anything in your keybindings file that could not be read",
  description:
    "Every binding the app will act on, shipped and user, plus anything in your `keybindings.json` that could not be read. ⚠ `source` says which layer a binding came from — later layers win, so a `user` entry beats the `default` for the same chord. ⚠ `problems` is reported rather than dropped: a chord or `when` clause that does not parse is SKIPPED, never defaulted to always-on, because a binding whose guard is unreadable must not fire everywhere.",
  kind: "read",
  params: z.object({ command: z.string().optional() }).strict(),
  handler: ({ command }) => {
    const all = keys.all().filter((b) => (command ? b.command === command : true));
    return {
      platform: keys.platformInfo,
      bindings: all.map((b) => ({
        key: b.chord,
        command: b.command,
        when: b.when ?? null,
        title: b.title ?? null,
        source: b.source,
      })),
      // ⚠ `problems` accumulated in the registry from the day it was written
      // with NO consumer at all, and this action was the first to surface them.
      // ⚠ It is no longer the only one: `ShortcutsSettings.tsx` renders them
      // under "Could not be read", and says in its own comment that they were
      // "reported to nobody until `keys.list` landed". **Corrected 2026-08-22 —
      // this said "nothing else reads them", which was true when written.**
      // ⚠ Both still matter: a person reads the panel, an agent reads this.
      problems: keys.problems.map((p) => ({
        key: p.binding.key,
        command: p.binding.command,
        source: p.source,
        reason: p.reason,
      })),
      userLayer: useKeybindingsStore.getState().bindings,
    };
  },
});

register({
  name: "keys.bind",
  title: "Rebind a key",
  summary: "Add or replace a binding in your own layer",
  description:
    "Add or replace a binding in your own layer. Pass `replaces` to MOVE an existing binding — the shipped chord is turned off and its `when` and arguments travel with it, which is what the Keyboard shortcuts screen's Record does. ⚠⚠ **Takes effect IMMEDIATELY** — this said RESTART, because the registry could only append; it now rebuilds its contents in place, so every holder of the singleton keeps a live reference. ⚠ REFUSES a reserved chord — a bare printable key (it types into the cell), Delete and Backspace, the keys the grid and timeline handle themselves, and on the web Ctrl/Cmd+W/Q/T/N. ⚠ `shadows` names what else the chord already does: taking it is allowed, doing so unknowingly is how a person loses Undo. ⚠ Prefix the command with `-` to UNBIND a shipped default (`-row.indent`); `keys.unbind` does the same by name.",
  kind: "mutate",
  params: z
    .object({
      key: z.string().min(1).describe("A written chord: `Ctrl/Cmd+Shift+]`, `Alt+Shift+→`, `F9`"),
      command: z.string().min(1).describe("An action name, or `-name` to unbind a default"),
      when: z.string().optional().describe("A `when.ts` clause. Omit for always"),
      replaces: z.string().optional().describe("The chord this binding moves FROM — turns that one off"),
    })
    .strict(),
  handler: async ({ key, command, when, replaces }) => {
    // ⚠ The screen and this action are one door: both refuse here, both move through `moveKey`.
    const refused = bindRefusal(key, command);
    if (refused) return { error: refused };
    if (replaces !== undefined) return moveKey({ key, command, when, replaces });
    const shadows = command.startsWith("-") ? [] : chordConflicts(parseChord(key)!, command);
    const store = useKeybindingsStore.getState();
    // ⚠ Replace by chord+command so binding the same pair twice does not grow the
    // file — the registry would resolve it identically, and a file that silently
    // accumulates duplicates is one nobody can read afterwards.
    const rest = store.bindings.filter((b) => !(b.key === key && b.command === command));
    const next = [...rest, { key, command, ...(when === undefined ? {} : { when }) }];
    await store.setBindings(next);
    return { bound: { key, command, when: when ?? null }, appliesOn: "now", total: next.length, shadows };
  },
});

register({
  name: "keys.reset",
  title: "Reset key bindings",
  summary: "Put one key binding back as shipped, or all of them",
  description:
    "Name a `key` and a `command` to put that ONE binding back as shipped (or remove it, if it is one of your own); name neither to drop your whole layer. ⚠ Takes effect immediately — see `keys.bind`. ⚠ A binding may be named by the chord it has NOW or the chord it shipped with.",
  kind: "mutate",
  params: z.object({ key: z.string().optional(), command: z.string().optional() }).strict(),
  handler: async ({ key, command }) => {
    if (key !== undefined || command !== undefined) return resetKeys({ key, command });
    const had = useKeybindingsStore.getState().bindings.length;
    await useKeybindingsStore.getState().reset();
    return { cleared: had, appliesOn: "now" };
  },
});

// ---- §18.1's scope ladder --------------------------------------------------
//
// ⚠ Invariant 9: a workspace standard must not be settable only by clicking —
// and today it is not settable by clicking at all, so these ARE the surface.
// The panel shows which scope won; it does not yet author the workspace value.

register({
  name: "settings.scope",
  title: "Show a setting's scopes",
  summary: "Every scope with an opinion about one setting, which one wins, and why",
  description:
    "Every scope that has an opinion about one setting, which one applies, and why. ⚠⚠ `ignored: true` means a BROADER scope has locked it and a narrower value is being suppressed, which must be visible: 'a person changing a value that will be ignored is being lied to'. ⚠ `user` is deliberately not on this ladder — it is split by context (screen versus deliverable) rather than by specificity.",
  kind: "read",
  params: z.object({ path: z.string() }).strict(),
  handler: ({ path }) => {
    const ws = useWorkspaceSettingsStore.getState().values[path];
    const r = resolveScope(ws === undefined ? {} : { workspace: ws });
    return {
      path,
      // ⚠ Reported beside the ladder, never folded into it — see the action's note.
      userValue: readSetting(useSettingsStore.getState().settings, path),
      applies: r.value,
      scope: r.scope,
      lockedBy: r.lockedBy,
      ignored: r.ignored,
      explanation: explainScope(r),
      ladder: LADDER,
      stored: { workspace: ws ?? null, project: null, sheet: null, view: null },
    };
  },
});

register({
  name: "settings.setWorkspace",
  title: "Set a workspace standard",
  summary: "Author a value as a workspace standard rather than your own preference",
  description:
    "Author a value at WORKSPACE scope, the standard a firm sets once (filed beside output templates and rate tables). ⚠⚠ `locked: true` makes it a POLICY rather than a DEFAULT: narrower scopes may not override it, and that difference is visible wherever the setting is shown. ⚠ Only the workspace rung has storage today — project, sheet and view are on the ladder and have nowhere to live yet.",
  kind: "mutate",
  params: z
    .object({
      path: z.string(),
      value: z.unknown(),
      locked: z.boolean().optional().describe("Make it a policy — narrower scopes may not override"),
      clear: z.boolean().optional().describe("Remove the workspace's opinion entirely"),
    })
    .strict(),
  handler: async ({ path, value, locked, clear }) => {
    const def = searchSettings("").find((x) => x.setting.path === path);
    if (!def) {
      return { error: `No such setting: ${path}. Call settings.list for the paths.` };
    }
    const store = useWorkspaceSettingsStore.getState();
    if (clear) {
      await store.clear(path);
      return { path, cleared: true };
    }
    // ⚠ Validated through the TREE's declared type, not `UserSettingsSchema` —
    // its fields are `.catch(default)` so a bad value is SUBSTITUTED rather than
    // rejected, and `safeParse` cannot validate input at all. `settings.set`
    // records the same reasoning.
    const bad = validateSetting(def.setting.type, value);
    if (bad) return { error: `${path}: ${bad}` };
    await store.set(path, value, locked);
    return { path, value, locked: locked ?? false, scope: "workspace" };
  },
});

register({
  name: "column.setHeaderStyle",
  title: "Angle a column's header",
  summary: "The angle a column's header is drawn at, and where it sits across the column",
  description:
    "The angle a column's header is drawn at (0-90 degrees from horizontal) and where it sits across its column (start, middle, end). Both override the output template's defaults. ⚠ Pass `null` to clear either and fall back to the template; pass `clear: true` for both. ⚠ The default alignment DEPENDS on the angle — a level header starts at the leading edge, a rotated one is centred — so there is no number that means \"automatic\", which is why clearing is a separate request from setting. ⚠ The grid's header menu offers 0, 45 and 90 as one-click presets — they are the ones that matter — and \"Header angle…\" opens a dialog for any other value in the range.",
  kind: "mutate",
  params: z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      angle: z.number().min(0).max(90).nullable().optional(),
      align: z.enum(["start", "middle", "end"]).nullable().optional(),
      clear: z.boolean().optional().describe("Drop both, so the template's defaults apply"),
    })
    .strict(),
  handler: ({ columnId, angle, align, clear }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };
    if (clear) {
      store().setColumnHeaderStyle(id as never, { angle: null, align: null });
      return { columnId: id, angle: null, align: null };
    }
    if (angle === undefined && align === undefined) {
      return { error: "Nothing to set — give an angle, an alignment, or clear: true." };
    }
    store().setColumnHeaderStyle(id as never, { angle, align });
    const now = store().sheet.columns.find((c) => c.id === id)!;
    return { columnId: id, angle: now.headerAngle ?? null, align: now.headerAlign ?? null };
  },
});

register({
  name: "column.setValues",
  title: "Set a dropdown's list of values",
  summary: "What a dropdown column offers, in the order it offers them",
  description:
    "What a dropdown column OFFERS, in the order it offers them. Drives the cell picker, the board's lanes and the grid's group order, and is what `restrictToListValues` refuses against. ⚠ An empty list CLEARS the authored one, after which a SYSTEM dropdown falls back to its own vocabulary (constraints, scheduling, duration types, accruals) and a user column offers nothing. ⚠ Offering values and REFUSING everything else are separate: this offers, `column.setValidation`'s `restrictToListValues` refuses.",
  kind: "mutate",
  params: z.object({
    columnId: z.string().min(1),
    values: z.array(z.string()).describe("In display order. Blank entries and case-insensitive duplicates are dropped."),
  }),
  handler: ({ columnId, values }) => {
    const s = store();
    const column = s.sheet.columns.find((c) => c.id === columnId);
    if (!column) return { error: `No column: ${columnId}` };
    /**
     * ⚠ Refused on a non-dropdown rather than stored and ignored. Three of the
     * four readers key on the column being a dropdown, so a list on a text
     * column would be data nothing ever reads — the exact shape this whole
     * change exists to remove.
     */
    if (column.type !== "dropdown") {
      return { error: `“${column.name}” is a ${column.type} column; only a dropdown offers a list of values.` };
    }
    s.setColumnValues(columnId, values);
    const after = store().sheet.columns.find((c) => c.id === columnId)!;
    return { columnId, values: valuesFor(after), stored: (after.options.values as string[] | undefined) ?? null };
  },
});

/**
 * §2.1's cell pickers, for an agent — what the grid's cell editor OFFERS.
 *
 * ⚠⚠ **Invariant 9's other direction.** The picker shows a person the symbol
 * palette and the people a contact column knows; without this an agent writing a
 * status or an owner would have to guess the set's spelling ("Green"? "green"?
 * "G"?) or the owner's ("Sam Reid" or "S. Reid"). Read-only, and answered by
 * `choicesFor` — the function the picker itself calls — so the two cannot drift.
 */
register({
  name: "column.choices",
  title: "List what a column offers",
  summary: "The values a column's cell picker offers — a dropdown's list, a symbol set, the known people",
  description:
    "What a column's cell picker offers, in the order it offers them: a dropdown's values (authored, else a system column's own vocabulary), a symbol column's icon set (each with its mark), a contact column's known people (you, the people roles are granted to, the people in the resource pool, and every name already in this sheet's contact columns — each with where it came from), or the resource pool's names for the assignment column. `free` says whether a value OFF the list is accepted: always for a contact (a new person is typed in by name), never for a symbol, and for a dropdown unless restrict-to-list is set. `many` says the cell holds several, comma-separated — every contact column but the Owner. ⚠ A column type with no picker is an error, not an empty list; an empty list means the picker exists and has nothing to offer yet. Pass `query` to filter as typing in the editor does.",
  kind: "read",
  params: z
    .object({
      column: z.string().optional().describe("A column name or id. Defaults to the selected column"),
      query: z.string().optional().describe("Keep only choices containing this text, any case"),
    })
    .strict(),
  handler: ({ column: wanted, query }) => {
    const s = store();
    const columns = s.sheet.columns;
    const needle = wanted?.trim().toLowerCase();
    const column = wanted
      ? (columns.find((c) => c.id === wanted) ?? columns.find((c) => c.name.toLowerCase() === needle))
      : columns.find((c) => c.id === s.selection.columnId);
    if (!column) {
      return {
        error: wanted
          ? `No column "${wanted}". This sheet has: ${columns.map((c) => c.name).join(", ")}.`
          : "Select a column first, or name one.",
      };
    }
    const offered = choicesFor(
      column,
      choiceContext({
        pool: useResourcePoolStore.getState().pool,
        grants: usePermissionsStore.getState().assignments,
        collab: useSettingsStore.getState().settings.collab,
        columns,
        rows: s.sheet.rows,
      }),
    );
    if (!offered) {
      return { error: `“${column.name}” is a ${column.type} column, which has no list to choose from.` };
    }
    const shown = query ? visibleChoices(offered.choices, query, "", offered.many) : offered.choices;
    return {
      columnId: column.id,
      name: column.name,
      type: column.type,
      ...(column.type === "symbol" ? { symbolSet: column.options.symbolSet ?? DEFAULT_SYMBOL_SET } : {}),
      free: offered.free,
      many: offered.many,
      choices: shown.map((c) => ({
        value: c.value,
        ...(c.glyph ? { mark: c.glyph } : {}),
        ...(c.hint ? { from: c.hint } : {}),
      })),
    };
  },
});

register({
  name: "column.setFormula",
  title: "Set a column's formula",
  summary: "One formula for every row in the column, including rows added later",
  description:
    "A formula set on the column applies to every row and to new rows automatically; per-cell overrides are permitted and flagged. Pass `formula` with a leading `=`, or `clear: true` to remove it. \u26a0\u26a0 It writes NOTHING into any cell: the formula is applied when the sheet is EVALUATED, so a row added tomorrow is computed by the same pass. Stamping it into every cell on assignment is the obvious implementation and the wrong one \u2014 it makes every later row a bug, and clearing the column formula becomes a migration. \u26a0\u26a0 It also never overwrites anything. A cell holding its own formula keeps it, which is what makes an override an override; and a cell holding a TYPED VALUE keeps that too, because somebody typed it \u2014 a column gaining a formula must not silently erase numbers on every row at once. Only an empty cell takes the column's formula. \u26a0 The formula is validated here rather than at evaluation, so an unparseable one is refused with the parser's own message instead of appearing as an error on every row of the column.",
  kind: "mutate",
  params: z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      formula: z.string().optional().describe("A formula with its leading `=`, e.g. `=[Cost]@row * 2`"),
      clear: z.boolean().optional().describe("Remove the column's formula"),
    })
    .strict(),
  handler: ({ columnId, formula, clear }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };

    if (clear) {
      store().setColumnFormula(id as never, null);
      return { columnId: id, formula: null };
    }
    if (formula === undefined) {
      return { error: "Pass a formula, or `clear: true` to remove the one that is there." };
    }
    /*
     * \u26a0\u26a0 REFUSED HERE RATHER THAN AT EVALUATION. An unparseable column formula would
     * otherwise produce the same error on EVERY ROW of the column at once \u2014 a wall of identical
     * red that says nothing about where it came from. The parser's own message is better than
     * anything this could write, so it is passed through.
     */
    if (!isFormula(formula)) {
      return { error: `A formula starts with "=". Got: ${formula}` };
    }
    try {
      parse(formula);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
    store().setColumnFormula(id as never, formula);
    return { columnId: id, formula };
  },
});

register({
  name: "column.setValidation",
  title: "Set a column's validation rules",
  summary: "What a column will accept — required, unique, a range, a pattern, or a fixed list",
  description:
    "What a column will accept: required, unique, a numeric min/max, a regular-expression pattern, and restrict-to-list for a dropdown. Omit a field to leave it as it is; pass NULL for `min`, `max` or `pattern` to remove just that one; pass `clear: true` to remove every rule. \u26a0 A minimum above the maximum is refused \u2014 such a column rejects every value that will ever be typed into it and `validate()` gives no reason beyond \"out of range\". ⚠⚠ Nothing could author these until 2026-08-14: `coerce.ts`'s `validate()` implemented all six and the grid called it on every cell commit, but no writer existed, so `col.validation` was always undefined and the check returned null on its first line for every cell. ⚠ The three BOOLEAN rules are ticks on the grid's header menu; min, max and pattern need a typed value and are in its \"Validation rules…\" dialog. Until 2026-08-19 there was no dialog primitive at all and those three were reachable HERE and nowhere else — authorable by an agent and not by the person whose column it is.",
  kind: "mutate",
  params: z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      required: z.boolean().optional(),
      unique: z.boolean().optional(),
      /**
       * ⚠ NULLABLE, on `column.setHeaderStyle`'s reasoning. Omitting a field
       * leaves that rule alone — which is what makes a one-rule change safe —
       * so before this there was no way to remove a SINGLE rule at all:
       * `clear: true` drops all six. Pass null to drop just this one.
       */
      min: z.number().nullable().optional(),
      max: z.number().nullable().optional(),
      pattern: z
        .string()
        .nullable()
        .optional()
        .describe("A JavaScript regular expression, as source text. Null removes it"),
      restrictToListValues: z.boolean().optional(),
      clear: z.boolean().optional().describe("Remove every rule from the column"),
    })
    .strict(),
  handler: ({ columnId, clear, ...rules }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };

    if (clear) {
      store().setColumnValidation(id as never, null);
      return { columnId: id, validation: null };
    }
    // ⚠ MERGED onto what is there, not replaced. An agent setting `required`
    // must not silently drop a `pattern` somebody authored — the params are all
    // optional precisely so a caller can change one rule, and a replace would
    // make every partial call a destructive one.
    const next = { ...(col.validation ?? {}) };
    for (const [k, v] of Object.entries(rules)) {
      if (v === undefined) continue;
      // ⚠ null REMOVES the rule; undefined left it alone two lines up. Storing
      // the null instead would put it through `ColumnValidationSchema`, whose
      // fields are optional and not nullable, and the sheet would stop parsing.
      if (v === null) delete (next as Record<string, unknown>)[k];
      else (next as Record<string, unknown>)[k] = v;
    }
    /**
     * ⚠⚠ The SAME check the dialog runs — `model/columnRules.ts`. A rule refused
     * in one surface and accepted in the other is a limit on the person rather
     * than on the data, and this is the surface an agent uses.
     *
     * ⚠ A bad pattern is refused HERE rather than stored and swallowed later:
     * `validate()` catches a broken regex and returns null, "a config bug, not
     * the user's problem", which is right at checking time and wrong at
     * authoring time — it would accept the rule and then never enforce it.
     */
    const problem = checkColumnRules(next);
    if (problem) return { error: problem };
    store().setColumnValidation(id as never, next);
    return { columnId: id, validation: next };
  },
});
