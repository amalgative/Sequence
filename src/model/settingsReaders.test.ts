/**
 * ⛔⛔ **EVERY SETTING IN THE TREE HAS A READER THAT CHANGES BEHAVIOUR.**
 *
 * The owner's ruling, 2026-10-02: no switch may do nothing — each setting
 * nothing reads is either WIRED to what its label and hint promise, or REMOVED.
 * Marking one "not applied yet" stopped being a holding position that day.
 *
 * ⚠⚠ **Why a declared route rather than a bare grep for the path.** The sweep
 * that found the first five unread settings (2026-08-11) grepped each PATH,
 * and the method is sound but not mechanical: half the real readers reach a
 * leaf through a local — `show.rowCount` after `settings.statusBar`,
 * `prefs.quietStart` after `settings.notifications`, `fmt.dateFormat` after the
 * whole of `settings.grid` is handed to `formatCell`. A path grep misses all of
 * those and would demand exemptions; a leaf grep matches `timescale`,
 * `barScale` and prose. So each path names the chain from the settings store to
 * the line that USES the value, and every link must be present in code — with
 * comments stripped, because a comment quoting `backups.keepLast` is exactly
 * what made this repo believe a setting was wired when it was not.
 *
 * ⚠⚠ **What it caught on the day it was written:** `grid.firstDayOfWeek`.
 * `buildTimescale` took a week start and `displayFormat.startOfWeek` honoured
 * it, both tested — and `Gantt.tsx` never passed it, so the Gantt header
 * started on Monday whatever the setting said. The tree's own comment claimed
 * the opposite. Every link but the last was there.
 *
 * ⚠ A new setting fails the first test until it names its reader here. That is
 * the point: adding a row to the tree is not the same act as making it do
 * something, and this is where the second act is proved.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SETTINGS_TREE } from "./settingsTree";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

/** One link: the file (under `src/`) and the code that must appear in it. */
type Link = readonly [file: string, read: RegExp];

/**
 * Path → the chain from the store to the behaviour. Every link must match.
 * ⚠ Patterns are specific on purpose — `show\.rowCount &&` rather than
 * `rowCount`, so the GATE on the element is what is pinned, not the word.
 */
const READERS: Record<string, readonly Link[]> = {
  "general.language": [
    ["state/settingsStore.ts", /syncedLanguage = useSettingsStore\.getState\(\)\.settings\.general\.language;/],
    ["ui/App.tsx", /applyDocumentLocale\(language\);/],
  ],
  "files.onLaunch": [["ui/App.tsx", /choice: useSettingsStore\.getState\(\)\.settings\.files\.onLaunch/]],
  "files.autosaveMinutes": [["ui/App.tsx", /everyMinutes: useSettingsStore\.getState\(\)\.settings\.files\.autosaveMinutes/]],
  "files.recentLimit": [["state/recentFilesStore.ts", /settings\.files\.recentLimit/]],

  "backups.enabled": [
    ["store/backups.ts", /return useSettingsStore\.getState\(\)\.settings\.backups;/],
    ["store/backups.ts", /if \(!backupPolicy\(\)\.enabled\) return \{ skipped: "off" \}/],
  ],
  "backups.keepLast": [
    ["store/backups.ts", /prune\(key, backupPolicy\(\), d\)/],
    ["engine/backupRetention.ts", /count\(policy\.keepLast\)/],
  ],
  // Row 4.5 (2026-10-02): the activity log's time window, pushed into the log by the watch and
  // applied by the pure rule.
  "history.retentionDays": [
    ["state/historyStore.ts", /apply\(store\.getState\(\)\.settings\.history\.retentionDays\);/],
    ["state/historyStore.ts", /applyRetention\(all, \{ now, days: s\.retentionDays, cap: HISTORY_LIMIT \}\)/],
    ["model/history.ts", /return days > 0 \? now - days \* DAY_MS : null;/],
  ],
  "backups.keepDaily": [
    ["store/backups.ts", /prune\(key, backupPolicy\(\), d\)/],
    ["engine/backupRetention.ts", /count\(policy\.keepDaily\)/],
  ],
  "backups.keepWeekly": [
    ["store/backups.ts", /prune\(key, backupPolicy\(\), d\)/],
    ["engine/backupRetention.ts", /count\(policy\.keepWeekly\)/],
  ],

  "updates.autoCheck": [["ui/App.tsx", /useSettingsStore\.getState\(\)\.settings\.updates\.autoCheck/]],

  "theme.preset": [
    ["ui/App.tsx", /const theme = useSettingsStore\(\(s\) => s\.settings\.theme\)/],
    ["ui/App.tsx", /applyTheme\(resolveTheme\(theme\)\)/],
    ["theme/themes.ts", /theme\.preset === "custom" \? theme\.colors : THEME_PRESETS\[theme\.preset\]/],
  ],
  "theme.scale": [
    ["ui/App.tsx", /const theme = useSettingsStore\(\(s\) => s\.settings\.theme\)/],
    ["ui/App.tsx", /applyUiScale\(document\.documentElement, theme\.scale\)/],
  ],

  "layout.detailPane": [["ui/App.tsx", /detailPanePlacement\(useSettingsStore\.getState\(\)\.settings\.layout\.detailPane\)/]],

  "statusBar.rowCount": [
    ["ui/StatusBar.tsx", /useSettingsStore\(\(s\) => s\.settings\.statusBar\)/],
    ["ui/StatusBar.tsx", /\{show\.rowCount && /],
  ],
  "statusBar.projectFinish": [
    ["ui/StatusBar.tsx", /useSettingsStore\(\(s\) => s\.settings\.statusBar\)/],
    ["ui/StatusBar.tsx", /\{show\.projectFinish && /],
  ],
  "statusBar.collaborators": [
    ["ui/StatusBar.tsx", /useSettingsStore\(\(s\) => s\.settings\.statusBar\)/],
    ["ui/StatusBar.tsx", /\{show\.collaborators && <PresenceStrip/],
  ],
  "statusBar.surface": [
    ["ui/StatusBar.tsx", /useSettingsStore\(\(s\) => s\.settings\.statusBar\)/],
    ["ui/StatusBar.tsx", /\{show\.surface && /],
  ],

  "grid.rowHeight": [
    ["store/sheetStore.ts", /const grid = useSettingsStore\.getState\(\)\.settings\.grid;/],
    ["store/sheetStore.ts", /rowHeight: clampRowHeight\(grid\.rowHeight\)/],
  ],
  "grid.frozenColumnCount": [
    ["store/sheetStore.ts", /const grid = useSettingsStore\.getState\(\)\.settings\.grid;/],
    ["store/sheetStore.ts", /frozenColumnCount: grid\.frozenColumnCount/],
  ],
  "grid.rowBanding": [
    ["render/grid/Grid.tsx", /const rowBanding = useSettingsStore\(\(s\) => s\.settings\.grid\.rowBanding\)/],
    ["render/grid/Grid.tsx", /isBanded\(ri, rowBanding\)/],
  ],
  "grid.indentGuides": [
    ["render/grid/Grid.tsx", /const indentGuides = useSettingsStore\(\(s\) => s\.settings\.grid\.indentGuides\)/],
    ["render/grid/GridRow.tsx", /indentGuideOffsets\(depth, indentGuides\)/],
  ],
  "grid.dateFormat": [
    ["render/grid/Grid.tsx", /const displayFormat = useSettingsStore\(\(s\) => s\.settings\.grid\)/],
    ["render/grid/Grid.tsx", /formatCell\(raw \?\? null, col, displayFormat/],
    ["model/coerce.ts", /formatDate\(String\(value\), fmt\.dateFormat/],
  ],
  "grid.durationDisplay": [
    ["render/grid/Grid.tsx", /const displayFormat = useSettingsStore\(\(s\) => s\.settings\.grid\)/],
    ["render/grid/Grid.tsx", /formatCell\(raw \?\? null, col, displayFormat/],
    ["model/coerce.ts", /formatStoredDuration\(String\(value\), fmt\.durationDisplay\)/],
  ],
  "grid.numberGrouping": [
    ["render/grid/Grid.tsx", /const displayFormat = useSettingsStore\(\(s\) => s\.settings\.grid\)/],
    ["render/grid/Grid.tsx", /formatCell\(raw \?\? null, col, displayFormat/],
    ["model/coerce.ts", /formatNumber\(Number\(value\), fmt\.numberGrouping/],
  ],
  "gantt.weekendShading": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.weekendShading/],
  ],
  "gantt.gridLines": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.gridLines/],
  ],
  "gantt.linkWeight": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.linkWeight/],
  ],
  "gantt.barRadius": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.barRadius/],
  ],
  "gantt.barFontSize": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.barFontSize/],
  ],
  "gantt.showProgressOverlay": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.showProgressOverlay/],
  ],
  "gantt.showTodayLine": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.showTodayLine/],
  ],
  "gantt.criticalHighlight": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.criticalHighlight/],
  ],
  "gantt.neckCollapsedSummaries": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.neckCollapsedSummaries/],
  ],
  "gantt.studioBarFinish": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.studioBarFinish/],
  ],
  "gantt.showProgressLine": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.showProgressLine/],
  ],
  "gantt.progressLineColor": [
    ["render/gantt/Gantt.tsx", /const ganttLook = useSettingsStore\(\(s\) => s\.settings\.gantt\)/],
    ["render/gantt/Gantt.tsx", /ganttLook\.progressLineColor/],
  ],
  "grid.firstDayOfWeek": [
    ["render/gantt/Gantt.tsx", /const weekStart = useSettingsStore\(\(s\) => s\.settings\.grid\.firstDayOfWeek\)/],
    // ⚠ BOTH calls: the header's and the one that sizes the label room. One
    // without the other draws the bars against a timeline measured differently.
    ["render/gantt/Gantt.tsx", /buildTimescale\(window_\.from, window_\.to, pxPerDay, chosenTiers, weekStart(?:, bcp47)?\)/],
    ["render/gantt/Gantt.tsx", /buildTimescale\(programmeWindow\.from, programmeWindow\.to, pxPerDay, chosenTiers, weekStart(?:, bcp47)?\)/],
    ["render/gantt/timescale.ts", /ticksFor\(pair\.lower, from, to, pxPerDay, weekStart(?:, bcp47)?\)/],
    ["render/gantt/timescale.ts", /return startOfWeek\(day, weekStart\)/],
    // The Calendar view (owner's ruling, 2026-10-02): the SAME helper, re-exported
    // by `calendar/layout.ts` rather than restated, and the headings derived from it.
    ["render/calendar/CalendarView.tsx", /const weekStart = useSettingsStore\(\(s\) => s\.settings\.grid\.firstDayOfWeek\)/],
    // ⚠ The look-ahead's span passes through the same call (2026-10-03), so the week rows of a
    // look-ahead window start on the person's first day of the week too.
    ["render/calendar/CalendarView.tsx", /calendarGrid\(\{ anchor, mode: lens \? "week" : mode, result: derived, rowIds: shownRowIds, weekStart, range: lensRange \}\)/],
    ["render/calendar/CalendarView.tsx", /weekdayHeadings\(weekStart(?:, bcp47)?\)\.map/],
    ["render/calendar/layout.ts", /gridRange\(input\.anchor, input\.mode, input\.weekStart, input\.range\)/],
    ["render/calendar/layout.ts", /if \(range\) return \{ from: startOfWeek\(range\.from, weekStart\), to: startOfWeek\(range\.to, weekStart\) \+ 6 \}/],
    ["render/calendar/layout.ts", /from: startOfWeek\(first, weekStart\), to: startOfWeek\(last, weekStart\) \+ 6/],
    ["render/calendar/layout.ts", /const from = startOfWeek\(day, weekStart\)/],
  ],

  "scheduling.newRowMode": [["store/slices/ioSlice.ts", /defaultSchedulingMode: ws\.scheduling\.newRowMode/]],
  "scheduling.dragConstraint": [["render/scheduleMove.ts", /settings\.scheduling\.dragConstraint/]],
  "scheduling.newRowDurationDays": [["store/sheetStore.ts", /settings\.scheduling\.newRowDurationDays/]],

  "progress.headlinePercent": [
    ["store/slices/ioSlice.ts", /headlinePercent: ws\.progress\.headlinePercent/],
    ["model/headlinePercent.ts", /sheet\.schedule\.headlinePercent/],
  ],
  "progress.statedProgressWins": [["store/slices/ioSlice.ts", /progressBasis: ws\.progress\.statedProgressWins/]],
  "progress.dataDateCadence": [
    ["conductor/actions/costScenarioActions.ts", /const cadence = useSettingsStore\.getState\(\)\.settings\.progress\.dataDateCadence/],
    ["ui/StatusBar.tsx", /const dataDateCadence = useSettingsStore\(\(s\) => s\.settings\.progress\.dataDateCadence\)/],
  ],

  "quality.highDays": [
    ["ui/panels/QualityPanel.tsx", /const quality = useSettingsStore\(\(s\) => s\.settings\.quality\)/],
    ["engine/schedule/qualityFor.ts", /\.\.\.thresholdsFrom\(quality\)/],
    ["engine/schedule/quality.ts", /highDays: quality\.highDays/],
  ],
  "quality.tolerancePercent": [
    ["ui/panels/QualityPanel.tsx", /const quality = useSettingsStore\(\(s\) => s\.settings\.quality\)/],
    ["engine/schedule/qualityFor.ts", /\.\.\.thresholdsFrom\(quality\)/],
    ["engine/schedule/quality.ts", /tolerance: quality\.tolerancePercent \/ 100/],
  ],
  "quality.checksSkipped": [
    ["ui/panels/QualityPanel.tsx", /const quality = useSettingsStore\(\(s\) => s\.settings\.quality\)/],
    ["engine/schedule/qualityFor.ts", /skipChecks: quality\.checksSkipped/],
  ],

  "output.defaultPageSize": [
    ["state/outputStore.ts", /const size = pageSizeId \?\? useSettingsStore\.getState\(\)\.settings\.output\.defaultPageSize;/],
    ["state/outputStore.ts", /const created = createTemplate\(name, undefined, size\);/],
  ],
  "output.rasterScale": [
    ["ui/OutputPreview.tsx", /const scale = useSettingsStore\.getState\(\)\.settings\.output\.rasterScale/],
    ["ui/OutputPreview.tsx", /pageToPng\(current, \{ scale \}\)/],
  ],

  "ai.enabled": [
    ["ui/panels/AssistantPanel.tsx", /const ai = useSettingsStore\(\(s\) => s\.settings\.ai\);/],
    ["engine/aiClient.ts", /if \(!config\.enabled\)/],
  ],
  "ai.provider": [
    ["ui/panels/AssistantPanel.tsx", /const ai = useSettingsStore\(\(s\) => s\.settings\.ai\);/],
    ["engine/aiClient.ts", /resolveAiEndpoint\(config\)/],
  ],
  "ai.model": [
    ["ui/panels/AssistantPanel.tsx", /const ai = useSettingsStore\(\(s\) => s\.settings\.ai\);/],
    ["engine/aiClient.ts", /config\.model\.trim\(\) \|\| DEFAULT_MODELS\[config\.provider\]/],
  ],
  "ai.baseUrl": [
    ["ui/panels/AssistantPanel.tsx", /const ai = useSettingsStore\(\(s\) => s\.settings\.ai\);/],
    ["engine/aiClient.ts", /config\.baseUrl\.trim\(\) \|\| DEFAULT_BASE_URLS\[config\.provider\]/],
  ],
  "ai.requireConfirm": [
    ["ui/panels/AssistantPanel.tsx", /const ai = useSettingsStore\(\(s\) => s\.settings\.ai\);/],
    ["ui/panels/AssistantPanel.tsx", /requireConfirm: ai\.requireConfirm,/],
    ["engine/aiAssistantLoop.ts", /if \(opts\.requireConfirm \|\| isMutatingAction\(call\.name, guard\)\)/],
  ],

  "ai.mcpBridge.enabled": [
    ["ui/App.tsx", /const b = useSettingsStore\.getState\(\)\.settings\.ai\.mcpBridge;/],
    ["ui/App.tsx", /if \(b\.enabled && b\.url\) startMcpBridge\(b\.url\)/],
  ],
  "ai.mcpBridge.url": [
    ["ui/App.tsx", /const b = useSettingsStore\.getState\(\)\.settings\.ai\.mcpBridge;/],
    ["ui/App.tsx", /startMcpBridge\(b\.url\)/],
  ],

  "sharing.expiresInDays": [
    ["ui/panels/PermissionsSharingSection.tsx", /const sharing = useSettingsStore\(\(s\) => s\.settings\.sharing\)/],
    ["ui/panels/PermissionsSharingSection.tsx", /sharing\.expiresInDays > 0 \? String\(sharing\.expiresInDays\)/],
  ],
  "sharing.noDownload": [
    ["ui/panels/PermissionsSharingSection.tsx", /const sharing = useSettingsStore\(\(s\) => s\.settings\.sharing\)/],
    ["ui/panels/PermissionsSharingSection.tsx", /useState\(sharing\.noDownload\)/],
  ],

  "notifications.digest": [
    ["state/notificationsStore.ts", /const prefs = useSettingsStore\.getState\(\)\.settings\.notifications;/],
    ["state/notificationsStore.ts", /cadence: prefs\.digest/],
  ],
  "notifications.quietHours": [
    ["state/notificationsStore.ts", /const prefs = useSettingsStore\.getState\(\)\.settings\.notifications;/],
    ["state/notificationsStore.ts", /enabled: prefs\.quietHours/],
  ],
  "notifications.quietStart": [
    ["state/notificationsStore.ts", /const prefs = useSettingsStore\.getState\(\)\.settings\.notifications;/],
    ["state/notificationsStore.ts", /startMinute: prefs\.quietStart/],
  ],
  "notifications.quietEnd": [
    ["state/notificationsStore.ts", /const prefs = useSettingsStore\.getState\(\)\.settings\.notifications;/],
    ["state/notificationsStore.ts", /endMinute: prefs\.quietEnd/],
  ],
  "notifications.hourlyCap": [
    ["state/notificationsStore.ts", /const prefs = useSettingsStore\.getState\(\)\.settings\.notifications;/],
    ["state/notificationsStore.ts", /capPerHour: prefs\.hourlyCap/],
  ],

  "automation.askAboveRows": [
    ["conductor/automation.ts", /const limit = useSettingsStore\.getState\(\)\.settings\.automation\.askAboveRows/],
    ["conductor/automation.ts", /job\.rows\.length > limit/],
  ],

  "collab.serverUrl": [
    ["conductor/actions/workspaceCollabActions.ts", /const settings = useSettingsStore\.getState\(\)\.settings\.collab;/],
    ["conductor/actions/workspaceCollabActions.ts", /const serverUrl = url \?\? settings\.serverUrl/],
  ],
  "collab.identity": [
    ["conductor/actions/workspaceCollabActions.ts", /const settings = useSettingsStore\.getState\(\)\.settings\.collab;/],
    ["conductor/actions/workspaceCollabActions.ts", /const effectiveIdentity = settings\.identity \|\|/],
  ],
  "collab.displayName": [
    ["conductor/actions/workspaceCollabActions.ts", /const settings = useSettingsStore\.getState\(\)\.settings\.collab;/],
    ["conductor/actions/workspaceCollabActions.ts", /name: settings\.displayName \|\| effectiveIdentity/],
  ],
  "collab.color": [
    ["conductor/actions/workspaceCollabActions.ts", /const settings = useSettingsStore\.getState\(\)\.settings\.collab;/],
    ["conductor/actions/workspaceCollabActions.ts", /color: settings\.color,/],
  ],

  "developer.verboseLogging": [
    ["state/diagnosticsStore.ts", /if \(!useSettingsStore\.getState\(\)\.settings\.developer\.verboseLogging\) return;/],
  ],
};

/**
 * Source with comments removed. ⚠ `//` only at a line start or after
 * whitespace, so `"ws://127.0.0.1"` survives; block comments (and JSX's
 * `{/* … *\/}`) go whole.
 */
function codeOnly(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[ \t])\/\/.*$/gm, "$1");
}

const cache = new Map<string, string>();
const code = (file: string) => {
  let c = cache.get(file);
  if (c === undefined) cache.set(file, (c = codeOnly(readFileSync(join(SRC, file), "utf8"))));
  return c;
};

const treePaths = () => SETTINGS_TREE.flatMap((g) => g.sections.flatMap((s) => s.settings.map((x) => x.path)));

test("⛔⛔ every setting in the tree names a reader, and no reader names a setting that is gone", () => {
  const paths = treePaths();
  // ⚠ Control: a tree walker that returned nothing would pass every check below
  // vacuously. 46 settings on 2026-10-02; the floor sits under that so a removal
  // is not a test failure, but an empty walk is.
  assert.ok(paths.length >= 40, `the tree walk found only ${paths.length} settings`);
  assert.equal(new Set(paths).size, paths.length, "a path appears twice in the tree");

  const unread = paths.filter((p) => !(p in READERS));
  assert.deepEqual(
    unread,
    [],
    "These settings have no reader. A switch that does nothing is not allowed: wire it to what its " +
      "label and hint promise and name the reading code in READERS, or remove the setting.",
  );
  const stale = Object.keys(READERS).filter((p) => !paths.includes(p));
  assert.deepEqual(stale, [], "READERS names settings the tree no longer has");
});

test("⛔⛔ every link in every reader's chain is present in CODE, not in a comment", () => {
  const missing: string[] = [];
  for (const [path, chain] of Object.entries(READERS)) {
    assert.ok(chain.length > 0, `${path} names an empty chain`);
    for (const [file, read] of chain) {
      assert.ok(!/\.test\.tsx?$/.test(file), `${path}: a test is not a reader (${file})`);
      if (!read.test(code(file))) missing.push(`${path}: ${file} no longer has ${read}`);
    }
  }
  assert.deepEqual(missing, [], "a setting has lost the code that reads it");
});

test("control — the comment stripper is what stops a comment counting as a reader", () => {
  // `searchShellActions.ts` quotes the four backup paths in a comment. Raw, the text is
  // there; stripped, it must not be — otherwise a comment could wire a setting.
  const raw = readFileSync(join(SRC, "conductor/actions/searchShellActions.ts"), "utf8");
  assert.match(raw, /`backups\.keepLast`/);
  assert.doesNotMatch(code("conductor/actions/searchShellActions.ts"), /`backups\.keepLast`/);

  assert.equal(codeOnly("a(); // settings.x.y\nb();"), "a(); \nb();");
  assert.equal(codeOnly("/** settings.x.y */ go(settings.x.z);"), " go(settings.x.z);");
  assert.equal(codeOnly('{/* show.rowCount && */}{show.surface && <b/>}'), "{}{show.surface && <b/>}");
  // ⚠ A URL is not a comment.
  assert.equal(codeOnly('url: "ws://127.0.0.1:8787"'), 'url: "ws://127.0.0.1:8787"');
});
