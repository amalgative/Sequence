/**
 * The settings tree — `spec.md` §18.2.1.
 *
 * Two levels: a group in the rail, sections within it. That shape is shared
 * with Editor deliberately (`../../../SHARED_UI.md`) so a person moving between
 * the two products does not learn a second filing system. The CONTENTS are
 * Sequence's; Editor's drawing, measurement and stamp sections do not exist here.
 *
 * ⚠ **A section is listed only when the thing it configures exists** (§18.2.1).
 * The spec's table names eight groups; this file carries the ones that have
 * something to show TODAY, and `plannedSections` names the rest so the gap is
 * visible rather than looking like an oversight. An empty tab reading "coming
 * soon" is the wired-to-nothing switch in a different hat.
 *
 * ⚠ **Every setting declares its scope** (§18.1). Editor's settings are all one
 * user's; Sequence's ladder — user, workspace, project, sheet, view — is the
 * substance of §18.1, and flattening it to make the two products match would
 * throw the clause away.
 */

import type { UserSettings } from "../engine/settings/schema";
import { LAUNCH_CHOICES, LAUNCH_LABELS } from "./launch";
import { QUALITY_CHECKS } from "./qualityChecks";
import { PAGE_SIZE_IDS, PAGE_SIZE_LABELS } from "./pageSize";
import { LANGUAGE_OPTIONS } from "./locales";

export const SETTING_SCOPES = ["user", "workspace", "project", "sheet", "view"] as const;
export type SettingScope = (typeof SETTING_SCOPES)[number];

export type SettingKind =
  | { kind: "enum"; options: { value: string; label: string }[] }
  | { kind: "boolean" }
  | { kind: "number"; min: number; max: number; step?: number }
  /**
   * ⚠⚠ **A TIME OF DAY, STORED AS MINUTES AFTER MIDNIGHT.** Added 2026-08-30
   * because the quiet-hours rows were `number` 0–1439 and their hint read
   * *"Minutes after midnight, local"* — **the storage format was the
   * interface.** A person wanting quiet from 10pm had to know to type `1320`,
   * and a plausible `22` silently meant twenty past midnight.
   *
   * ⚠ The STORAGE is unchanged and deliberately so: minutes-after-midnight is
   * the right thing on disk — it sorts, it subtracts, and it has no timezone or
   * locale in it. Only the control changes. A settings schema migration to fix
   * a rendering problem would have been the expensive way to do this.
   */
  | { kind: "time" }
  /**
   * ⚠⚠ **A SET of the options, stored as an array of their values.** Added
   * 2026-09-07 for §18.2.1's *"which DCMA checks run"*, which is seventeen
   * independent yes/no answers to one question.
   *
   * ⚠ **Seventeen `boolean` rows would have been the other way to do it**, and
   * it is the wrong one twice over: the settings page would carry seventeen
   * rows of one setting, and `UserSettings` would carry seventeen fields that a
   * new check has to be added to by hand. One row, one field, one list.
   *
   * ⚠ The stored order follows the OPTIONS, not the order they were ticked in,
   * so two people who chose the same set have the same file.
   */
  | { kind: "multi"; options: { value: string; label: string }[] }
  | { kind: "text"; placeholder?: string };

export interface SettingDef {
  /**
   * Set when the control is authored and **nothing reads the value yet**.
   *
   * ⚠⚠ `schema.ts`'s own header forbids exactly this — "add a setting here only
   * when the thing it configures exists; a switch wired to nothing is worse than
   * a missing feature" — and `theme.scale` had slipped past it: the row promises
   * "scales the chrome" and the value is read by tests and by nothing else.
   *
   * ⚠ Marked rather than deleted, on `UNWIRED`'s and `PLANNED_SECTIONS`' rule: a
   * control that vanishes tells you nothing about what the product will be, and
   * one that says why is a promise you can hold it to. **Removing it is also a
   * legitimate answer** — this is the honest holding position, not a preference
   * for keeping it.
   *
   * ⛔⛔ **SUPERSEDED as a holding position by the owner's ruling, 2026-10-02: no
   * switch that does nothing** — each one is wired or removed. A marked setting
   * now FAILS the gate like any other: `settingsReaders.test.ts` requires every
   * path in this tree to name the code that reads it, marked or not. The field
   * survives only so a row that is applied in part can still say what is
   * missing; it is no longer a way to ship a control nothing reads.
   */
  unapplied?: string;
  /** Dotted path into `UserSettings`. Also the id a person searches for. */
  path: string;
  label: string;
  /** What it does, in one line. Shown beside the control, not in a tooltip. */
  hint: string;
  scope: SettingScope;
  type: SettingKind;
}

/**
 * A section whose contents are not a list of `UserSettings` rows.
 *
 * ⚠ **This is a name, never a component.** The model says *which* surface a
 * section shows and `SettingsPanel` decides what that looks like — the same
 * direction every other file here runs, and the reason this module has no React
 * import. A `SettingDef` with a `render` function would put the panel inside the
 * data and make the tree untestable without a DOM.
 *
 * ⚠ It exists because §18.2.1's **General ▸ Profiles** genuinely is not a
 * setting: a profile is a *record a person creates*, so the section manages a
 * list — save, apply, rename, delete — and there is no dotted path to point a
 * control at. Bending `SettingDef` to cover it would have meant a path that
 * reads nothing, which the first test in this file exists to forbid.
 */
export type SettingSurface =
  | "profiles"
  | "shortcuts"
  | "license"
  | "updates"
  | "calendarLibrary"
  | "columnSets"
  | "aiSecrets"
  /**
   * §18.2.1's Output ▸ Templates. ⚠ The FIFTH, and the first added since the
   * clause was widened on 2026-08-30 from *"Licence"* to *"the test is whether
   * the section has a value to point a control at"*. A template is a record a
   * person creates, so the section lists records — the same reasoning as
   * Profiles, applied to a section nobody had applied it to.
   */
  | "outputTemplates";

export interface SettingSection {
  id: string;
  label: string;
  settings: SettingDef[];
  /**
   * Render this bespoke surface instead of `settings`.
   *
   * ⚠ A section must have one or the other — see the test. A section with
   * neither is the empty "coming soon" tab §18.2.1 forbids, and it would reach
   * the panel looking like an ordinary section that had simply lost its rows.
   */
  surface?: SettingSurface;
}

export interface SettingGroup {
  id: string;
  label: string;
  sections: SettingSection[];
}

/**
 * §18.2.1's groups, limited to what exists.
 *
 * ⚠ Interface ▸ Theme and Agent ▸ AI/MCP are the whole of it today, because
 * `UserSettings` is the whole of it today. The MCP bridge in particular has
 * been read by the app and authorable by NOTHING since it landed — a switch
 * wired to a feature, with no way to reach the switch.
 */
export const SETTINGS_TREE: SettingGroup[] = [
  {
    // ⚠ FIRST, per §18.2.1's own table order, which makes Profiles the section
    // the panel opens on. That is a deliberate change from Interface ▸ Theme:
    // the spec lists General first, and the tree following a different order
    // than the clause it implements is how the two quietly stop matching.
    id: "general",
    label: "General",
    sections: [
      /**
       * ⚠⚠ **The first section in General that is actually a SETTING.**
       * Profiles, Shortcuts, Licence and Updates are all bespoke surfaces, so
       * until this landed General held four sections and **zero** settings —
       * and it is the group Settings opens on. A person opening Settings saw a
       * screen with nothing settable on it.
       *
       * ⚠ It is first in the list on purpose: `SettingsPanel` opens on the
       * first section that declares a setting, and a real one should lead.
       *
       * ⚠⚠ **CALLED "General", NOT "Files", AND THE SUITE IS WHY.** I invented
       * a `General ▸ Files` section and `settingsTree.test.ts` refused it:
       * §18.2.1's table is parsed from `spec.md` and a section the clause does
       * not name is exactly the drift that produced "Collaboration ▸ Room
       * server". **§18.2.1 already had a home for this** — *General ▸ General:
       * "Startup behaviour, what opens on launch, recent-file count,
       * autosave"* — and recent-file count is named in it. The guard sent me to
       * read the clause instead of inventing a filing system beside it.
       *
       * ⚠ It stays in `PLANNED_SECTIONS` as well, and the guard permits that
       * because it takes the UNION. That is the honest state: the section is
       * built and holds **all four** of the things §18.2.1 names for it, as of
       * 2026-09-04: recent-file count, *what opens on launch*, *autosave*, and
       * *startup behaviour* — which was ruled to be an umbrella for the second
       * rather than a fourth setting. ⚠ This said "one of the four", then "two",
       * and was edited each time rather than corrected underneath. It is not
       * the Profiles case, where the row outlived a feature that had fully
       * arrived.
       */
      {
        id: "general",
        label: "General",
        settings: [
          {
            path: "general.language",
            label: "Language",
            hint: "Display language for menus, toolbars, settings, and localized dates. System default follows your OS or browser language.",
            scope: "user",
            type: {
              kind: "enum",
              options: LANGUAGE_OPTIONS,
            },
          },
          {
            path: "files.onLaunch",
            label: "What opens on launch",
            hint: "The demo programme, an empty sheet, or the file you had open last. In a browser, reopening works in Chrome and Edge for a file you opened or saved there, and the browser may ask you to allow it first.",
            scope: "user",
            // ⚠ Derived from the shared vocabulary, never listed here: a
            // fourth choice must appear in the picker without anyone
            // remembering this line exists.
            type: {
              kind: "enum",
              options: LAUNCH_CHOICES.map((value) => ({ value, label: LAUNCH_LABELS[value] })),
            },
          },
          {
            path: "files.autosaveMinutes",
            label: "Autosave every",
            hint: "Minutes between automatic saves. Zero turns it off. Only a document that already has a file is saved — autosave never opens a Save As dialog.",
            scope: "user",
            type: { kind: "number", min: 0, max: 60, step: 1 },
          },
          {
            path: "files.recentLimit",
            label: "Recent files remembered",
            hint: "How many entries File ▸ Open Recent keeps. Set it to zero to keep no list at all.",
            scope: "user",
            type: { kind: "number", min: 0, max: 50, step: 1 },
          },
          /*
           * §19's automatic backups (owner's ruling, 2026-09-24). ⚠ Beside autosave rather than a
           * section of their own: §18.2.1's table has no Backups row, and a backup is taken by a
           * save, so this is where a person looking at how their files are saved will find it.
           */
          {
            path: "backups.enabled",
            label: "Back up on every save",
            hint: "Keeps a copy of the schedule each time it is saved, in the app's own folder or this browser's storage. Turning it off keeps the backups already taken.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "backups.keepLast",
            label: "Backups: keep the last",
            hint: "The newest this many backups of each schedule are always kept.",
            scope: "user",
            type: { kind: "number", min: 1, max: 50, step: 1 },
          },
          {
            path: "backups.keepDaily",
            label: "Backups: daily copies",
            hint: "Also keep the last backup of each of this many days. Zero keeps none by day.",
            scope: "user",
            type: { kind: "number", min: 0, max: 60, step: 1 },
          },
          {
            path: "backups.keepWeekly",
            label: "Backups: weekly copies",
            hint: "Also keep the last backup of each of this many weeks. Zero keeps none by week.",
            scope: "user",
            type: { kind: "number", min: 0, max: 52, step: 1 },
          },
        ],
      },
      {
        id: "profiles",
        label: "Profiles",
        // ⚠ Empty, and that is not an oversight — see `surface`. §18.2.1 files
        // this row as "Named bundles of settings + layout (§18.3)", user scope,
        // and a bundle is not a preference.
        settings: [],
        surface: "profiles",
      },
      {
        // §18.2.1: "The keybinding registry (`keymap.md`), including unbound
        // commands and their reasons". ⚠ A surface for the same reason Profiles
        // is one — a BINDING is a record a person creates, not a preference, and
        // there is no dotted path into `UserSettings` to point a control at.
        id: "shortcuts",
        label: "Shortcuts",
        settings: [],
        surface: "shortcuts",
      },
      {
        id: "license",
        label: "License",
        // ⚠ Empty for the same reason Profiles and Shortcuts are: this is not a
        // list of settings. It reports the licence this build is under —
        // Apache-2.0, open source from 0.6.4 — with Read and Save a copy. (Through
        // 0.6.3 B it reported which agreement was accepted and how long was left.)
        settings: [],
        surface: "license",
      },
      {
        // §18.2.1's "Updates, About — Version, release channel, licence (§16.4)".
        //
        // ⚠ A surface for the same reason Licence is: it REPORTS rather than
        // configures. There is no release channel to pick — the feed URL is
        // baked in at build time, so a selector here would move and change
        // nothing, which is the control-wired-to-nothing failure this product
        // has shipped before.
        //
        // ⚠ It said here that this build "cannot update itself"; the feed and key were issued on
        // 2026-09-14 and the read-out has reported the real state since. What it still lacked
        // until 2026-10-01 was an AUTOMATIC check — the switch below.
        id: "updates",
        label: "Updates, About",
        // ⚠ The section's ONE setting, rendered under the surface (2026-10-01 — Sequence ran
        // no automatic check until then; see `ui/silentUpdateCheck.ts`).
        settings: [
          {
            path: "updates.autoCheck",
            label: "Check for updates automatically",
            hint: "At launch and every four hours. Checks GitHub (github.com/amalgative/Sequence) for the latest build, naming your platform (and your IP address). Help ▸ Check for Updates… works either way.",
            scope: "user",
            type: { kind: "boolean" },
          },
        ],
        surface: "updates",
      },
    ],
  },
  {
    id: "interface",
    label: "Interface",
    sections: [
      {
        id: "theme",
        label: "Theme",
        settings: [
          {
            path: "theme.preset",
            label: "Theme",
            hint: "Dark, light, OLED, or the colours you have set yourself.",
            scope: "user",
            type: {
              kind: "enum",
              options: [
                { value: "dark", label: "Dark" },
                { value: "light", label: "Light" },
                { value: "studio", label: "Warm Studio" },
                { value: "oled", label: "OLED black" },
                { value: "custom", label: "Custom" },
              ],
            },
          },
          {
            path: "theme.scale",
            /**
             * ⚠⚠ **APPLIED 2026-08-31.** This carried `unapplied: "the chrome is
             * sized in fixed pixels, so this does nothing yet"`, and the note
             * beside it said applying this needed either those pixels converted
             * to relative units or a zoom on the SHELL ROOT — which would shift
             * the Gantt, since it hit-tests from `getBoundingClientRect`.
             *
             * ⚠ **Both horns were false, and the count that implied them was
             * right.** It is neither 449 conversions nor a root zoom: `zoom` is
             * bound on five chrome surfaces that opt IN by class, so the
             * schedule is never inside a scaled subtree and needs no exclusion.
             * `ui/uiScale.ts` carries the mechanism; `ui/uiScale.test.ts` gates
             * the boundary. Measured in WebKitGTK 2.52.5, not only in Chromium.
             */
            label: "Interface size",
            hint: "Scales the chrome — menus, panels, the rail. Not the schedule.",
            scope: "user",
            type: { kind: "number", min: 0.75, max: 1.75, step: 0.05 },
          },
          {
            path: "gantt.weekendShading",
            label: "Weekend shading",
            hint: "How non-working days are shaded behind Gantt bars.",
            scope: "user",
            type: {
              kind: "enum",
              options: [
                { value: "subtle", label: "Subtle tint" },
                { value: "bold", label: "Bold tint" },
                { value: "hatched", label: "Diagonal hatch" },
                { value: "off", label: "Off" },
              ],
            },
          },
          {
            path: "gantt.gridLines",
            label: "Timeline grid lines",
            hint: "Which reference grid lines are drawn across the Gantt canvas.",
            scope: "user",
            type: {
              kind: "enum",
              options: [
                { value: "both", label: "Both" },
                { value: "vertical", label: "Vertical only" },
                { value: "horizontal", label: "Horizontal only" },
                { value: "none", label: "None" },
              ],
            },
          },
          {
            path: "gantt.linkWeight",
            label: "Link line thickness",
            hint: "Base stroke width in pixels for dependency arrows.",
            scope: "user",
            type: { kind: "number", min: 0.5, max: 3, step: 0.5 },
          },
          {
            path: "gantt.barRadius",
            label: "Default bar corner radius",
            hint: "Default corner rounding in pixels for Gantt task bars without an override.",
            scope: "user",
            type: { kind: "number", min: 0, max: 12, step: 1 },
          },
          {
            path: "gantt.barFontSize",
            label: "Bar label font size",
            hint: "Font size in pixels used for labels drawn on or beside Gantt bars.",
            scope: "user",
            type: { kind: "number", min: 9, max: 15, step: 1 },
          },
          {
            path: "gantt.showProgressOverlay",
            label: "Show progress shading",
            hint: "Draw completed-percentage shading inside task bars.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "gantt.showTodayLine",
            label: "Show Today marker",
            hint: "Draw the vertical Today line on the Gantt timeline.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "gantt.criticalHighlight",
            label: "Highlight critical path",
            hint: "Colour critical tasks and driving critical links in the warning/danger colour.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "gantt.neckCollapsedSummaries",
            label: "Neck collapsed summaries",
            hint: "Show thinned gaps on collapsed summary bars for periods without child activity.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "gantt.studioBarFinish",
            label: "Studio bar finish",
            hint: "Softly elevate Gantt bars with subtle studio shadow and smooth corners for client presentations.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "gantt.showProgressLine",
            label: "Show progress line",
            hint: "Draw the jagged progress line anchored at the data date across rows.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "gantt.progressLineColor",
            label: "Progress line colour",
            hint: "Custom hex colour for the Gantt progress line (leave blank to use the active theme accent).",
            scope: "user",
            type: { kind: "text", placeholder: "#2e7d32" },
          },
        ],
      },
      /**
       * §18.2.1: *"Layout — Where the rail and panels dock, which panels exist,
       * what opens by default"*.
       *
       * ⚠⚠ **THIS WAS A REFUSAL, AND IT WAS OVERRULED (2026-09-01).** It read
       * *"Layout is saved as a workspace profile instead of as settings"* —
       * true about §18.3 and not an answer to this clause, which asks for the
       * DEFAULT the shell starts from rather than a record somebody saved.
       *
       * ⚠ **One row for three subjects, and the other two are accounted for**:
       * *where panels dock* and *what opens by default* are one decision about
       * the Detail pane; *which panels exist* is already authored by
       * `workspace.railPanel`, and a settings row per panel would be a second
       * door onto that state. See `LayoutSchema` and the tracked
       * `interface-layout-panel-visibility`.
       */
      {
        id: "layout",
        label: "Layout",
        settings: [
          {
            path: "layout.detailPane",
            label: "Detail pane",
            hint: "Where the row detail opens when the app starts, or whether it opens at all. You can still open it from the rail.",
            scope: "user",
            type: {
              kind: "enum",
              options: [
                { value: "below", label: "Below the schedule" },
                { value: "right", label: "Beside the schedule" },
                { value: "closed", label: "Closed" },
              ],
            },
          },
        ],
      },
      /**
       * §18.2.1: *"Status bar — Which elements it shows"*.
       *
       * ⚠⚠ **ITS REFUSAL WAS AN ARGUMENT FOR BUILDING IT.** *"The status bar
       * always shows the same things, so there is nothing to choose"* — which
       * is a description of the gap, not a reason for it. Overruled
       * 2026-09-01.
       *
       * ⛔⛔ **FOUR ELEMENTS, NOT SEVEN.** Manual calculation, circular logic and
       * the engine's warnings are the bar saying the dates on screen do not
       * follow from the rows; a switch that hides one is a way of shipping a
       * schedule that lies quietly, which §4.3 refuses by name. Guarded by
       * `ui/statusBarElements.test.ts`, because a comment is not a guard.
       */
      {
        id: "status-bar",
        label: "Status bar",
        settings: [
          {
            path: "statusBar.rowCount",
            label: "Row count",
            hint: "How many rows the schedule has.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "statusBar.projectFinish",
            label: "Project finish",
            hint: "The date the programme currently finishes on.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "statusBar.collaborators",
            label: "Who else is here",
            hint: "The initials of anybody else in the room, and how many of your edits are still to send.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "statusBar.surface",
            label: "Desktop or web",
            hint: "Which surface you are on and the file extension it saves.",
            scope: "user",
            type: { kind: "boolean" },
          },
        ],
      },
    ],
  },
  /**
   * §18.2.1's Grid group — **two of the three sections the table names**.
   *
   * ⚠⚠ **This comment said "one of three" and named Dates and units as having
   * "no reader anywhere". That was true and expired on 2026-09-01**, when the
   * readers were built — which was always the work, rather than adding the
   * settings. **New sheets** is the one that remains, waiting on §2.4's column
   * sets, and it stays in `PLANNED_SECTIONS`.
   */
  {
    id: "grid",
    label: "Grid",
    sections: [
      /**
       * §18.2.1: *"Rows and columns — Default row height, banding, freeze count,
       * indentation guides"*, scoped **User (view may override)**.
       *
       * ⚠⚠ **ALL FOUR, AS OF 2026-09-04.** This comment said "TWO OF THE FOUR,
       * AND THE TWO THAT EXIST" and explained that banding and indentation
       * guides were drawn nowhere, so settings for them would be wired to
       * nothing. **That was true and expired when the grid learned to draw
       * them** — the drawing was always the work, not the setting. Edited rather
       * than corrected below, on this repository's own measured rule.
       *
       * ⚠⚠ **THE FOUR ARE NOT THE SAME KIND OF SETTING, AND THE SPLIT IS
       * DELIBERATE.** `rowHeight` and `frozenColumnCount` are DEFAULTS for a new
       * view — `freshView()` reads them and a person dragging a row taller
       * afterwards is the override, which is what "user, view may override"
       * means. `rowBanding` and `indentGuides` have **no per-sheet gesture**, so
       * there is nothing for a view to override WITH; they are read by the grid
       * on every render instead. Giving them `ViewState` and `ViewSchema` fields
       * would be surface with no door, and it would put them behind
       * `settingsStore`'s hydration order for no gain.
       */
      {
        id: "rows-and-columns",
        label: "Rows and columns",
        settings: [
          {
            path: "grid.rowHeight",
            label: "Default row height",
            hint: "How tall a row starts out, in pixels. Dragging a row taller changes this sheet only.",
            scope: "user",
            type: { kind: "number", min: 16, max: 64, step: 1 },
          },
          {
            path: "grid.frozenColumnCount",
            label: "Frozen columns",
            hint: "How many columns stay pinned to the left when a new sheet is opened. Zero pins none.",
            scope: "user",
            type: { kind: "number", min: 0, max: 10, step: 1 },
          },
          {
            path: "grid.rowBanding",
            label: "Band alternate rows",
            hint: "Shades every other row so the eye can follow one across a wide sheet. Off by default — turning it on changes only your screen.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "grid.indentGuides",
            label: "Indentation guides",
            hint: "Draws a vertical rule for each level of the WBS, so a deep row shows which phase it belongs to without counting the indent.",
            scope: "user",
            type: { kind: "boolean" },
          },
        ],
      },
      /**
       * §18.2.1: *"Dates and units — Date display format, first day of the week,
       * duration display (`d` / `ed`, §4.2), number and currency format"*.
       *
       * ⚠⚠ **SCOPED `user`, AND THE SPEC SAYS "Workspace standard, user override
       * for their own screen only".** Both halves already work and neither needed
       * building: `settingScope.effectiveValue` resolves a locked workspace value
       * as policy, then a deliberate user choice, then an unlocked workspace
       * standard, then the shipped default. `user` is the accurate declaration
       * because the spec's own words are that the OVERRIDE is the person's; a
       * firm publishing a standard is the workspace store holding the same path.
       *
       * ⚠ This section was in `PLANNED_SECTIONS` saying *"Nothing reads a date
       * format or a duration style yet, so choosing one would have no effect"*.
       * That was true and is no longer: every row below drives something —
       * `coerce.formatCell` for the first, third and fourth, and
       * `displayFormat.startOfWeek` for the second, which
       * `render/gantt/timescale.ts` had hard-coded to ISO Monday.
       *
       * ⚠⚠ **The second claim was FALSE until 2026-10-02.** The timescale took a
       * week start and `Gantt.tsx` never passed one, so the header began on
       * Monday whatever this row said — authorable, persisted, searchable, and
       * read by nothing. Found by measuring every path for a reader; it is wired
       * now and `settingsReaders.test.ts` fails the gate on the next one.
       */
      {
        id: "dates-and-units",
        label: "Dates and units",
        settings: [
          {
            path: "grid.dateFormat",
            label: "Date format",
            hint: "How dates are shown. The stored value never changes, so a file written on one setting reads correctly on another.",
            scope: "user",
            type: {
              kind: "enum",
              options: [
                { value: "iso", label: "2026-01-05" },
                { value: "dmy", label: "05/01/2026" },
                { value: "mdy", label: "01/05/2026" },
                { value: "medium", label: "5 Jan 2026" },
              ],
            },
          },
          {
            path: "grid.firstDayOfWeek",
            label: "First day of the week",
            hint: "Which day a week starts on, in the Gantt header's week band and in the Calendar view's weeks.",
            scope: "user",
            type: {
              kind: "enum",
              options: [
                { value: "monday", label: "Monday" },
                { value: "sunday", label: "Sunday" },
              ],
            },
          },
          {
            path: "grid.durationDisplay",
            label: "Duration display",
            hint: "Whether a duration reads as 5d or as 5 days. Elapsed durations stay marked either way.",
            scope: "user",
            type: {
              kind: "enum",
              options: [
                { value: "short", label: "5d / 3ed" },
                { value: "long", label: "5 days / 3 elapsed days" },
              ],
            },
          },
          {
            path: "grid.numberGrouping",
            label: "Group thousands",
            hint: "Whether numbers and money are shown with thousand separators, so a budget reads 1,000,000 rather than 1000000.",
            scope: "user",
            type: { kind: "boolean" },
          },
        ],
      },
      {
        id: "new-sheets",
        label: "New sheets",
        surface: "columnSets",
        settings: [],
      },
    ],
  },
  /**
   * ⚠⚠ **THE FIRST GROUP WHOSE SETTINGS ARE NOT `user` SCOPE.** §18.1's ladder
   * has been built since 2026-08-11 — `state/workspaceSettingsStore.ts`,
   * `model/settingScope.ts`'s `workspace → project → sheet → view`, and a
   * "Set as standard" control on every row of the panel — and until now every
   * one of the fourteen settings in this file declared `user`. **The rung
   * existed and had no subject.**
   *
   * ⚠ Placed here to match §18.2.1's table order (Grid, then Scheduling, before
   * Output and Collaboration). ⚠ This carried "Grid has no group yet, so
   * Scheduling follows Interface directly" until 2026-09-01, when Grid grew
   * one — a comment describing the neighbour it happened to have rather than
   * the rule it sits under.
   */
  {
    id: "scheduling",
    label: "Scheduling",
    sections: [
      {
        id: "calendars",
        label: "Calendars",
        settings: [],
        surface: "calendarLibrary",
      },
      /**
       * §18.2.1: *"Defaults — New rows auto or manual (§4.6), default constraint
       * behaviour, default duration"*.
       *
       * ⚠⚠ **THE SPEC SCOPES THIS ROW `Project` AND IT SHIPS AT `workspace`
       * (ruled 2026-09-01), WITH §4.6 AND §18.2.1 AMENDED TO MATCH.**
       * `project` is in §18.1's `LADDER` and `resolveScope` walks it; what does
       * not exist is a project to author one AT — §1.2's multi-sheet project is
       * deferred and `sheetStore` holds a single sheet. **The row's old
       * `waitingOn` blamed the scope and the scope was never the blocker**,
       * which is the third time a planned row here named the wrong thing.
       *
       * ⚠⚠ **THE FIRST TWO BEHAVE DIFFERENTLY FROM THE THIRD, DELIBERATELY.**
       * `newRowMode` is SEEDED onto `sheet.schedule.defaultSchedulingMode` at
       * `File ▸ New` because that field is already authored per sheet, by
       * `schedule.setDefaultMode`, and a workspace standard resolving ahead of
       * it would silently overrule a choice somebody made on this programme.
       * `dragConstraint` and `newRowDurationDays` have no per-sheet field to
       * overrule, so they are read live. **The difference is whether there is
       * something to overrule, not which section the row is in.**
       */
      {
        id: "defaults",
        label: "Defaults",
        settings: [
          {
            path: "scheduling.newRowMode",
            label: "New rows",
            hint: "Whether a new row is scheduled by the engine or by you. This sets where a new file starts; changing it later does not rewrite rows that already exist.",
            scope: "workspace",
            type: {
              kind: "enum",
              options: [
                { value: "auto", label: "Auto — the engine owns the dates" },
                { value: "manual", label: "Manual — you own the dates" },
              ],
            },
          },
          {
            path: "scheduling.dragConstraint",
            label: "Constraint set by dragging",
            // ⚠ The hint says the row is still ASKED, because the prompt is
            // §6.2's actual safeguard and a setting that looked like it removed
            // one would be read as turning the asking off.
            hint: "Which constraint dragging an automatically scheduled bar writes. You are always asked before one is set.",
            scope: "workspace",
            type: {
              kind: "enum",
              options: [
                { value: "startNoEarlierThan", label: "Start No Earlier Than — not before this date" },
                { value: "mustStartOn", label: "Must Start On — exactly this date" },
              ],
            },
          },
          {
            path: "scheduling.newRowDurationDays",
            label: "Duration of a new row",
            hint: "How many working days a new row starts with. Zero makes every new row a milestone.",
            scope: "workspace",
            type: { kind: "number", min: 0, max: 365, step: 1 },
          },
        ],
      },
      /**
       * §18.2.1: *"Progress — How % complete is measured, whether a stated
       * percentage or remaining duration wins (§4.7), data-date cadence"*.
       *
       * ⚠⚠ **THREE THINGS ARE NAMED AND TWO ARE BUILT.** *"Data-date cadence"*
       * has no reader and no clause under it: §4.7's only sentence about the
       * data date is *"Per project, set explicitly"* — explicitly is the
       * opposite of on a cadence — and nothing in the schedule has a cadence at
       * all. A control for it would be the switch wired to nothing, so it is
       * tracked as `progress-data-date-cadence` in `tools/command-register.mjs`
       * where it checks itself off when a reader arrives. **A section being real
       * is not the same as a section being finished**, the same distinction
       * Quality below is held to.
       *
       * ⚠ Same workspace amendment as Defaults above, and §4.7 is amended with
       * §4.6.
       */
      {
        id: "progress",
        label: "Progress",
        settings: [
          {
            path: "progress.headlinePercent",
            label: "Headline % complete",
            // ⚠ "Reports" and not "the grid", because §4.7 is explicit that the
            // other two columns REMAIN VISIBLE. A hint implying this hides them
            // would describe a feature the product deliberately does not have.
            hint: "Which of the three % complete columns a report shows when it has room for only one. All three stay visible on the sheet.",
            scope: "workspace",
            type: {
              kind: "enum",
              options: [
                { value: "duration", label: "% Complete (Duration)" },
                { value: "physical", label: "% Complete (Physical)" },
                { value: "units", label: "% Complete (Units)" },
              ],
            },
          },
          {
            path: "progress.statedProgressWins",
            label: "When both are stated",
            hint: "Which number wins on a row that carries both a remaining duration and a percentage complete. The other is worked out from it.",
            scope: "workspace",
            type: {
              kind: "enum",
              options: [
                { value: "remainingDuration", label: "Remaining duration" },
                { value: "percentComplete", label: "Percentage complete" },
              ],
            },
          },
          {
            path: "progress.dataDateCadence",
            label: "Data-date reporting cadence",
            hint: "Expected interval between progress updates. Flags overdue data dates and proposes the next reporting date.",
            scope: "project",
            type: {
              kind: "enum",
              options: [
                { value: "none", label: "Manual (no cadence)" },
                { value: "weekly", label: "Weekly (every 7 days)" },
                { value: "fortnightly", label: "Fortnightly (every 14 days)" },
                { value: "monthly", label: "Monthly (same day next month)" },
              ],
            },
          },
        ],
      },
      /**
       * §18.2.1: *"Quality — Which DCMA checks run and their thresholds (§5.4)"*,
       * scoped **Workspace, project override**.
       *
       * ⚠⚠ **BOTH THRESHOLDS AND THE SELECTION, as of 2026-09-07.** This said
       * *"THE THRESHOLDS ONLY. Which checks run IS NOT BUILT"*, and it was true
       * until `checkQuality` learned to take a skip list. Edited in place rather
       * than corrected underneath, because a correction appended below leaves the
       * file stating the falsehood first.
       *
       * ⚠ **The project override is still missing** — project scope has no
       * storage — and is tracked as `scheduling-quality-project-override` in
       * `tools/command-register.mjs`, where it checks itself off. **A section
       * being real is not the same as a section being finished, and the half
       * that is missing is named rather than implied.**
       *
       * ⚠ The engine has taken these since it was written and nothing supplied
       * them: the `PLANNED_SECTIONS` row said the thresholds were FIXED, was
       * corrected to say the field was missing, and named `runQuality` — a
       * function that does not exist. It is `checkQuality`.
       */
      {
        id: "quality",
        label: "Quality",
        settings: [
          {
            path: "quality.highDays",
            label: "High float and duration cut-off",
            // ⚠ Both, in one sentence, because it IS one number: the engine
            // reads `highDays` for the high-float check and the high-duration
            // check alike, and a hint naming only one would be a hint that is
            // half wrong on the row it sits beside.
            hint: "Days above which the quality report calls a float or a duration high. The DCMA standard is 44.",
            scope: "project",
            type: { kind: "number", min: 1, max: 365, step: 1 },
          },
          {
            path: "quality.tolerancePercent",
            label: "Tolerance",
            // ⚠ A PERCENTAGE, which is what every check already prints beside
            // its result (`≤ 5%`). The engine's option is the fraction; see
            // `QualitySchema` for why the stored field is not.
            hint: "How many rows a check may fail before the check itself fails. The DCMA standard is 5%.",
            scope: "project",
            type: { kind: "number", min: 0, max: 100, step: 1 },
          },
          {
            path: "quality.checksSkipped",
            label: "Checks to leave out",
            /**
             * ⚠⚠ **The hint has to say the row STAYS**, because the alternative
             * is what a person will assume: that unticking a check removes it
             * from the report. It does not, and that is the whole design —
             * `engine/schedule/quality.ts` marks it switched off and keeps it,
             * so a seventeen-point assessment never quietly returns fourteen
             * points.
             *
             * ⚠ Ticking means OFF, which the label and the hint both say in as
             * many words. The stored list is the checks that are skipped rather
             * than the checks that run, so that a check added in a later build
             * is graded for everybody instead of being silently absent from
             * every list saved before it existed.
             */
            hint: "Tick a check to stop it being graded. It still appears in the report, marked as switched off, so nothing disappears from the assessment without saying so.",
            scope: "project",
            type: {
              kind: "multi",
              // ⚠ From `model/qualityChecks.ts`, which is also what the engine's
              // own test measures its seventeen results against. A second list
              // written out here would agree today and drift the day a check is
              // added — this product's signature defect, and the reason that
              // module exists at all.
              options: QUALITY_CHECKS.map((c) => ({ value: c.ref, label: `${c.ref} — ${c.name}` })),
            },
          },
        ],
      },
    ],
  },
  /**
   * §18.2.1's **Output** group — created 2026-09-01, and it did not exist
   * until then. Both of its sections were REFUSALS and both refusals are
   * overruled (ruled 2026-09-01).
   */
  {
    id: "output",
    label: "Output",
    sections: [
      /**
       * §18.2.1: *"Templates — The workspace's output templates (§12.5) and
       * which is the default"*, scoped **Workspace**.
       *
       * ⚠⚠ **A BESPOKE SURFACE, on §18.2.1's own test** — *"whether the section
       * has a value to point a control at, not which section it is"*. A template
       * is a record a person creates, exactly as a profile is, and an `enum`
       * could only have offered the SHIPPED ids, so a firm's own template could
       * never have been its default. See `ui/OutputTemplatesSettings.tsx`.
       *
       * ⚠ The default is stored beside the templates (`outputStore`), not in
       * `UserSettings`: §18.2.1 calls them *the WORKSPACE's* templates, and
       * §12.5 already keeps them in the workspace config.
       */
      {
        id: "templates",
        label: "Templates",
        settings: [],
        surface: "outputTemplates",
      },
      /**
       * §18.2.1: *"Export — Default page size, DPI, what a 'quick export'
       * produces (§12.11)"*, scoped **User, workspace default**.
       *
       * ⚠⚠ **ONE OF THE THREE, AND THE OTHER TWO ARE NOT DEFERRALS — THEY ARE
       * DIFFERENT ANSWERS.**
       * - **DPI** is here. `OutputPreview.tsx` passed the literal `2` to
       *   `pageToPng` and `output.exportPng` documented it as *"the UI's
       *   default"* — a resolution chosen for everybody, reachable by nobody.
       * - **Page size** belongs to the template (§12.5) and every new template
       *   is a DUPLICATE of an existing one, so a default has no creation path
       *   to seed. Tracked as `output-default-page-size`.
       * - **"What a quick export produces"** cannot be built because there is no
       *   quick export: §12.11 is *Fidelity, binding and export* and defines
       *   none. Raised in `spec.md` as an inconsistency, not invented here.
       */
      {
        id: "export",
        label: "Export",
        settings: [
          {
            path: "output.defaultPageSize",
            label: "Default page size",
            hint: "Page size given to a new blank output template. Duplicating an existing template keeps that template's own size.",
            scope: "user",
            type: {
              kind: "enum",
              options: PAGE_SIZE_IDS.map((id) => ({ value: id, label: PAGE_SIZE_LABELS[id] })),
            },
          },
          {
            path: "output.rasterScale",
            label: "Image resolution",
            // ⚠ The arithmetic is in the hint because the CONTROL sets a
            // multiple and a person thinks in dots per inch. Naming a dpi the
            // control does not set would be the storage format becoming the
            // interface, pointed the other way.
            hint: "How many image pixels are drawn per page pixel when a page is saved as an image. Two doubles the template's own resolution, so a 150 dpi page saves at 300.",
            scope: "user",
            type: { kind: "number", min: 1, max: 4, step: 1 },
          },
        ],
      },
    ],
  },
  {
    id: "agent",
    label: "Agent",
    sections: [
      {
        id: "ai",
        label: "AI",
        surface: "aiSecrets",
        settings: [
          {
            path: "ai.enabled",
            label: "Enable AI Assistant",
            hint: "Turn on the in-app AI Assistant panel using your own provider and API key.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "ai.provider",
            label: "Provider",
            hint: "Which AI API backend the assistant calls.",
            scope: "user",
            type: {
              kind: "enum",
              options: [
                { value: "openai", label: "OpenAI-compatible" },
                { value: "anthropic", label: "Anthropic" },
                { value: "gemini", label: "Gemini" },
                { value: "ollama", label: "Ollama (local)" },
                { value: "custom", label: "Custom OpenAI endpoint" },
              ],
            },
          },
          {
            path: "ai.model",
            label: "Model",
            hint: "Model identifier sent to the chosen provider (leave blank for provider default).",
            scope: "user",
            type: { kind: "text", placeholder: "gpt-4o-mini" },
          },
          {
            path: "ai.baseUrl",
            label: "Base URL",
            hint: "Optional API base URL override (required for custom endpoints, defaults to local Ollama for Ollama).",
            scope: "user",
            type: { kind: "text", placeholder: "https://api.openai.com/v1" },
          },
          {
            path: "ai.requireConfirm",
            label: "Confirm schedule edits",
            hint: "Always ask for explicit approval before applying any mutating assistant action.",
            scope: "user",
            type: { kind: "boolean" },
          },
        ],
      },
      {
        id: "mcp",
        label: "MCP",
        settings: [
          {
            path: "ai.mcpBridge.enabled",
            label: "Local MCP bridge",
            hint: "Lets an external AI client drive this app through the same actions the menus use. Local only, and it can do anything you can do — nothing checks it separately.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "ai.mcpBridge.url",
            label: "Bridge address",
            hint: "Where the standalone MCP server is listening.",
            scope: "user",
            type: { kind: "text", placeholder: "ws://127.0.0.1:8787" },
          },
        ],
      },
    ],
  },
  {
    id: "collaboration",
    label: "Collaboration",
    sections: [
      /**
       * §18.2.1: *"Sharing — Default share behaviour, link expiry, whether
       * external people may comment (§14.3)"*, scoped **Workspace**, and placed
       * above Notifications to match the order the clause lists — Sharing,
       * Notifications, Server.
       *
       * ⚠⚠ **NO DEFAULT PASSWORD, and that is the interesting omission.** A
       * password is a secret and settings travel; `model/shareDefaults.ts`
       * carries the reasoning beside the code that would have applied it.
       * ⚠ "Whether external people may comment" is not here either — nothing in
       * §14.3 distinguishes an external commenter yet. Tracked.
       */
      {
        id: "sharing",
        label: "Sharing",
        settings: [
          {
            path: "sharing.expiresInDays",
            label: "Links expire after",
            hint: "Days before a published link stops working. Zero leaves links open until someone revokes them.",
            scope: "workspace",
            type: { kind: "number", min: 0, max: 3650, step: 1 },
          },
          {
            path: "sharing.noDownload",
            label: "Links do not allow downloading",
            hint: "A reader can look at the published schedule but not save a copy. They can still screenshot it.",
            scope: "workspace",
            type: { kind: "boolean" },
          },
        ],
      },
      {
        id: "notifications",
        // ⚠ "Notifications", per §18.2.1's table, and placed above Server to match
        // the order the clause lists — Sharing, Notifications, Server. The drift
        // test matches on the LABEL, so this one is not free to be friendlier.
        label: "Notifications",
        settings: [
          {
            path: "notifications.digest",
            label: "Digest",
            hint: "How often held notifications arrive. Off silences the digest, never the centre — you are still told, and @mentions still reach you.",
            scope: "user",
            type: {
              kind: "enum",
              options: [
                { value: "immediate", label: "Immediately" },
                { value: "daily", label: "Daily" },
                { value: "weekly", label: "Weekly" },
                { value: "off", label: "Off" },
              ],
            },
          },
          {
            path: "notifications.quietHours",
            label: "Quiet hours",
            hint: "Hold notifications overnight. They are deferred into the digest, never dropped.",
            scope: "user",
            type: { kind: "boolean" },
          },
          {
            path: "notifications.quietStart",
            label: "Quiet from",
            hint: "When quiet hours begin. Later than the end time is normal — overnight is the usual case.",
            scope: "user",
            type: { kind: "time" },
          },
          {
            path: "notifications.quietEnd",
            label: "Quiet until",
            hint: "When quiet hours end.",
            scope: "user",
            type: { kind: "time" },
          },
          {
            path: "notifications.hourlyCap",
            label: "Most per hour",
            hint: "Above this, the rest arrive as one digest rather than a stream — an app that floods you gets filtered to a folder, and then its alerts stop working.",
            scope: "user",
            type: { kind: "number", min: 1, max: 200, step: 1 },
          },
          {
            // §11.1 — the guard against a rule that emails four hundred people. ⚠ Beside the cap
            // because it is the same worry one step earlier: not "how many reach me" but "how many rows
            // a rule may touch before it asks".
            path: "automation.askAboveRows",
            label: "Ask before a rule acts on more than",
            hint: "Rows. An automation rule that would act on more rows than this at once pauses and asks you first, listing what it would do.",
            scope: "user",
            type: { kind: "number", min: 1, max: 10000, step: 1 },
          },
        ],
      },
      {
        id: "room",
        // ⚠ "Server", per §18.2.1's table. It rendered as "Room server" until
        // 2026-08-05 — renamed at build time, so the tree and the clause it
        // implements disagreed, and the struck planned row above still called it
        // Server. spec.md is the authority on behaviour, so the tree moved.
        label: "Server",
        settings: [
          {
            path: "collab.serverUrl",
            label: "Server address",
            hint: "ws://host:port, or wss:// for a server with a certificate. The browser version can only reach wss:// (or a server on this computer). The room travels with the schedule.",
            scope: "user",
            type: { kind: "text" },
          },
          {
            path: "collab.identity",
            label: "Your identity",
            hint: "What the server resolves your permissions against — an id or an email. On a self-hosted server it is taken as declared, so it is a claim rather than a proof.",
            scope: "user",
            type: { kind: "text" },
          },
          {
            path: "collab.displayName",
            label: "Display name",
            hint: "What other people in the room see beside your cursor.",
            scope: "user",
            type: { kind: "text" },
          },
          {
            path: "collab.color",
            label: "Your colour",
            hint: "Rings the cell you are working in, on everybody else's screen. Any CSS colour.",
            scope: "user",
            type: { kind: "text" },
          },
        ],
      },
    ],
  },
  /**
   * §18.2.1's **Advanced** group — created 2026-09-01 by ruling, and it
   * had NO SECTIONS.
   *
   * ✅ **`Data` is BUILT as of 2026-10-02** — §13.4's retention window, below —
   * so the group is no longer an empty tab and the contradiction this paragraph
   * records is over for it. `Developer` is still planned. The ruling and the
   * argument are kept as they were, because they are why the group existed
   * before anything was in it.
   *
   * ⛔⛔ **THIS CONTRADICTS §18.2.1 AND THE CONTRADICTION IS RECORDED RATHER
   * THAN ARGUED.** The clause says *"A section appears only when the thing it
   * configures exists"* and *"It does not license an empty tab"* — the
   * coming-soon tab it forbids by name. **Neither of Advanced's two sections is
   * buildable**: `Data` waits on §19's retention windows, which are ADMIN scope
   * and outside §18.1's ladder, and `Developer` waits on diagnostics and verbose
   * logging, of which the only trace in `src/` is a comment about font-scan skip
   * counts. Both were re-measured on 2026-09-01, not read.
   *
   * ⚠⚠ **The ruling was asked for with that conflict stated and the answer was
   * to create the group anyway**, so the group renders and its two planned rows
   * appear beneath it as the reason it is empty — which is §18.2's *no hidden
   * settings* served, at the cost of §18.2.1's empty-tab clause. ⚠ **This is
   * the one place in this file where the spec and the code knowingly disagree.**
   * The clause is not amended, because the disagreement is temporary: the group
   * fills when either subject ships, and amending §18.2.1 to permit empty tabs
   * would license the defect generally to settle one case.
   *
   * ⚠ Placed LAST, per §18.2.1's own table order.
   */
  {
    id: "advanced",
    label: "Advanced",
    sections: [
      /**
       * §18.2.1: *"Data — Retention windows, export of the activity log (§19)"*,
       * scoped **Workspace**. Built 2026-10-02, and the group above is no longer
       * empty — the paragraph over it records the ruling it was created under.
       *
       * ⚠⚠ **WORKSPACE scope, which is how "an administrator's choice" is
       * expressed today.** The planned row this replaced told customers the
       * window "will be an administrator's choice rather than yours". §18.1's
       * answer to that is a workspace standard, and LOCKING it makes it a policy a
       * person's own value cannot override — `settings.setWorkspace` with
       * `locked: true`, or the lock in this panel. ⚠ What does NOT exist is a
       * check that the person setting it IS an administrator: the workspace rung
       * has no roles yet, the same limit every workspace setting here has.
       *
       * ⚠ *"Export of the activity log"* is the History panel's Export button and
       * `history.export`; it has no value to point a control at, so it is not a
       * row here. The export states the window it was cut with.
       *
       * ⛔ The hint says the saved file keeps everything, because it does — the
       * window governs what the app holds, never what the file holds. A person
       * setting 30 days to REMOVE records would otherwise believe they had.
       */
      {
        id: "data",
        label: "Data",
        settings: [
          {
            path: "history.retentionDays",
            label: "Keep activity for (days)",
            hint: "How long a change stays in the activity log, where it can be restored, recovered and exported. Zero keeps the newest 5,000 changes however old. Older changes are not deleted from the saved file.",
            scope: "workspace",
            type: { kind: "number", min: 0, max: 3650, step: 1 },
          },
        ],
      },
      {
        id: "developer",
        label: "Developer",
        settings: [
          {
            path: "developer.verboseLogging",
            label: "Verbose logging",
            hint: "Records action dispatches and timings in the diagnostics log and developer console.",
            scope: "user",
            type: { kind: "boolean" },
          },
        ],
      },
    ],
  },
];

/**
 * §18.2.1's sections that are specified and have nothing to configure yet.
 *
 * ⚠ Named rather than rendered. The spec's rule is that a section appears when
 * the thing it configures exists; a person who reads the spec and then finds
 * six missing tabs deserves to know that is deliberate, and the honest place to
 * say so is here rather than as six empty tabs.
 *
 * ⚠⚠ **TWO AUDIENCES, TWO FIELDS, AND THE SPLIT IS THE WHOLE POINT.** This was
 * one field, `waitingOn`, written as a note to the next developer — and
 * `SettingsPanel` rendered it VERBATIM to customers. Of sixteen rows, ten
 * carried `§` spec references, eight carried backticked identifiers, four
 * carried ⚠, and two RETRACTED earlier engineering claims in front of whoever
 * opened Settings; the longest ran 417 characters. The list itself was right and
 * stays — §18.2's *no hidden settings* — so what was wrong was the prose having
 * only one voice for two readers.
 *
 * - `waitingOn` is **what a customer reads**. Plain sentences, no spec clause,
 *   no identifier, no warning glyph, no argument with a previous author. It
 *   answers "why is this not here?" and nothing else.
 * - `note` is **what the next developer reads** — the clause, the symbol, the
 *   retraction, the thing that stops someone rebuilding what already exists.
 *   `settings.open` reports it; the panel never does.
 *
 * ⚠ **A wrong `note` is worse than a stale one** — it sends the next session to
 * build something that already exists, which is exactly what three of these rows
 * did before they were corrected. There is no mechanical guard for whether prose
 * is TRUE. There is one for whether it is customer-safe: `settingsTree.test.ts`
 * fails the build if a `waitingOn` grows a `§`, a backtick, a ⚠ or bold marks.
 *
 * ## ✅ ALL TWELVE RE-VERIFIED AGAINST THE CODE, 2026-09-01
 *
 * Every row below was checked against the tree rather than re-read. **Ten were
 * accurate; two were false in BOTH fields** and are corrected in place with the
 * evidence — see `Scheduling ▸ Defaults`.
 *
 * ⛔⛔ **FOUR WERE CALLED REFUSALS AND ALL FOUR ARE NOW BUILT — THE REFUSAL
 * WAS OVERRULED (2026-09-01).** They were `Interface ▸ Layout` ("layout is a
 * §18.3 profile"), `Interface ▸ Status bar` ("nothing to choose"),
 * `Output ▸ Templates` and `Output ▸ Export` ("both belong to an output
 * template, §12.5"). This paragraph said building any of them *"would move a
 * setting away from the thing it describes"*.
 *
 * ⚠⚠ **EACH ARGUMENT WAS TRUE ABOUT SOMETHING AND NOT AN ANSWER TO §18.2.1.**
 * Layout IS a §18.3 profile — and §18.2.1 asks for the DEFAULT the shell starts
 * from, not a record somebody saved. The status bar DID always show the same
 * things — a description of the gap, not a reason for it. Page setup DOES belong
 * to a template — and the raster scale does not, and neither does which template
 * a workspace opens on, which nothing in the product could name. **A refusal
 * that argues against a NEIGHBOURING claim reads exactly like one that answers
 * the clause, and this list carried four of them for months.**
 *
 * ⚠ **What survived the build is written into each section rather than lost**:
 * templates are still edited in the output panel, page size is still the
 * template's, and "which panels exist" is still `workspace.railPanel`'s. Three
 * of the twelve subjects §18.2.1 names across these four rows are TRACKED, not
 * built, and one of those cannot be built at all — §18.2.1 cites a "quick
 * export" that §12.11 does not define.
 *
 * ✅ **Six are genuinely blocked, and the blockers were CONFIRMED by measurement,
 * not by reading the note:** `Agent ▸ AI` (no provider transport);
 * `Grid ▸ Dates and units` — **nothing in `src/` reads a date format or duration
 * style**, so a chooser would drive nothing; `Grid ▸ New sheets` — **no
 * `columnSet` code exists**; `Scheduling ▸ Calendars` — **no calendar library or
 * store exists**; `Advanced ▸ Data` — `model/history.ts` states outright that
 * the retention window *is* the history's own reach and §13.4's recoverable-row
 * clause **is not built**; `Advanced ▸ Developer` — **no diagnostics or
 * log-level setting exists** (the only `diagnostics` hit in `src/` is a comment
 * about font-scan skip counts).
 *
 * ⚠⚠ **"NOTHING IN THIS LIST IS BUILDABLE TODAY" STOOD HERE AND WAS WRONG WITHIN
 * THE DAY.** Six rows left this list on 2026-09-01: `Grid ▸ Dates and units`
 * (whose blocker was accurate — *nothing reads a date format* — and the WORK was
 * building the readers), the two Scheduling rows, and the four refusals above.
 * **The sentence was a conclusion drawn from twelve accurate blockers, and an
 * accurate blocker is not the same as an immovable one**: three of the four
 * refusals needed no new capability at all, only a reader pointed at a literal
 * that was already there.
 *
 * ⚠ `Advanced ▸ Data` left on 2026-10-02 when §13.4's retention window was
 * built — its blocker was the window, and the window now exists.
 *
 * ⚠ **FIVE rows remained** — `Agent ▸ AI`, `Grid ▸ New sheets`,
 * `Scheduling ▸ Calendars`, `Advanced ▸ Data`, `Advanced ▸ Developer` — and
 * their blockers were measured rather than read. ⚠ **Count them from the array,
 * never from this sentence**: a tally beside a list is a second place to be
 * right, and it is the one that goes stale. Redo the check when a blocker's
 * subject ships.
 */
export type PlannedSection = {
  group: string;
  section: string;
  /** Customer-facing. Guarded — see the note above before editing. */
  waitingOn: string;
  /** Engineering detail. Never rendered in the panel. */
  note?: string;
};

export const PLANNED_SECTIONS: PlannedSection[] = [
  // ⚠ "Agent ▸ AI" shipped: settings (`ai.enabled`, `ai.provider`, `ai.model`, `ai.baseUrl`,
  // `ai.requireConfirm`) plus `aiSecrets` (local-only API keys in `secretsStore`) power the
  // AI Assistant panel.
  // ⚠ "General ▸ Profiles" was here, waiting on "profiles exist; nothing edits
  // them yet". Half of that was true and half of it was the bug: profiles have
  // existed since §18.3 shipped, and `profilesStore.rename` / `.remove` were
  // built, typed and called by NOTHING — while `ProfileSelect` told people to
  // "rename in Settings ▸ Profiles", a section that did not exist. The row is
  // struck on the same rule the Server row below was: a planned row that
  // outlives its feature is a promise the product keeps making after it has
  // kept it.
  /**
   * ⚠⚠ **"General ▸ General" WAS HERE AND IS STRUCK, 2026-08-30 — the section
   * is BUILT.** `files.recentLimit` landed, so the section renders, and
   * `settingsTree.test.ts` forbids a section being both planned and rendered:
   * *"a section appears only when the thing it configures exists"*. Same rule
   * that struck Profiles and Server.
   *
   * ⚠ **What is lost by striking it, said plainly rather than left implicit:**
   * the panel no longer tells anyone that STARTUP BEHAVIOUR and AUTOSAVE are
   * unconfigurable. §18.2.1 names four things for this section — startup, what
   * opens on launch, recent-file count, autosave.
   * ⚠⚠ **TWO NOW EXIST**: recent-file count, and `files.onLaunch` as of
   * 2026-09-04. This said *"only the third exists"* and was edited when the
   * second landed. There is still no category here for *a missing setting
   * inside a built section*.
   *
   * ⛔⛔ **AND THE TRACKING WENT WITH IT, WHICH IS THE PART TO ACT ON.**
   * `general-startup-settings` in `tools/command-register.mjs`'s `TRACKED`
   * closes on `/startup|autosave|onLaunch/`, so shipping `files.onLaunch`
   * checked the row off — **while AUTOSAVE and STARTUP BEHAVIOUR remain
   * unbuilt and are now tracked by nothing.** A predicate that closes on the
   * first of several clauses is a predicate that stops watching too early.
   * ▶▶ Raise them as their own rows, or narrow that one.
   *
   * ✅ **"Startup behaviour" WAS RULED ON 2026-09-04: it is an UMBRELLA for "what
   * opens on launch", not a separate feature.** So `files.onLaunch` satisfies it
   * and §18.2.1's General ▸ General is COMPLETE — three settings built, and the
   * fourth phrase naming one of them.
   * ▶▶ The evidence: Interface ▸ Layout already owns *"where the rail and panels
   * dock, which panels exist, what opens by default"*. **Layout restore is
   * spoken for elsewhere in the same clause**, so reading it into General ▸
   * General would give one capability two homes — which is the duplicated-door
   * shape `enumDoors.test.ts` exists to refuse, one layer up.
   * ⚠ This said the phrase was undefined and needed a ruling. Edited in place
   * once it had one.
   */
  // ⚠ "General ▸ Shortcuts" was here. Its `waitingOn` said the registry had no
  // user layer, which stopped being true on 2026-08-11 — and the rebinding
  // control it then named landed the same day. Struck on the rule Profiles and
  // Server were struck on: a planned row that outlives its blocker is a promise
  // the product keeps making after it has kept it.
  // ⚠ "General ▸ Updates, About" was here, waiting on "there is no release
  // channel, and §16.4's licence is resolved server-side — nothing local to
  // configure". Both halves were true and neither was the whole story: the
  // section reports rather than configures, which is exactly what §18.2.1
  // sanctions, and it is BUILT now against the vendored updater module. Struck
  // on the rule Profiles, Shortcuts and Server were struck on — a planned row
  // that outlives its feature is a promise the product keeps making after it
  // has kept it.
  /**
   * ⚠⚠ **"Interface ▸ Layout" AND "▸ Status bar" WERE HERE AND ARE STRUCK — both
   * sections are BUILT** (ruled 2026-09-01). Their reasons were
   * *"Layout is saved as a workspace profile instead of as settings"* and
   * *"The status bar always shows the same things, so there is nothing to
   * choose"*.
   *
   * ⚠ **Neither was FALSE, and that is what makes them worth recording.** A
   * profile really is where a saved layout lives; the bar really did show one
   * fixed set. **Both answered a question §18.2.1 was not asking** — it asks for
   * the default the shell STARTS from, and for which elements the bar shows.
   * A refusal built out of a true sentence about the neighbouring feature is
   * indistinguishable, in this list, from one that engages with the clause.
   *
   * ⛔ **What did NOT get built, and is tracked rather than implied:**
   * `interface-layout-panel-visibility` — §18.2.1's *"which panels exist"*,
   * which `workspace.railPanel` already authors, so a settings row would be a
   * second door onto one piece of state.
   */
  /**
   * ⚠⚠ **"Grid ▸ Rows and columns" WAS HERE AND IS STRUCK — the section is
   * BUILT**, holding two of the four things §18.2.1 names for it. A section may
   * not be both planned and rendered.
   *
   * ⚠ **What is lost by striking it, said plainly:** the panel no longer tells
   * anyone that BANDING and INDENTATION GUIDES are unavailable. There is no
   * category here for *a missing setting inside a built section* — the same gap
   * General ▸ General hit — and inventing one to hold two rows would be worse.
   * ✅ Both are tracked: `grid-banding` and `grid-indent-guides`.
   *
   * ⚠ The old row said all four "cannot be set yet", which was true of the
   * SETTINGS and hid the difference that matters: two of them configure fields
   * the product already reads, and two configure nothing that exists.
   */
  // ⚠ "Grid ▸ Dates and units" was here, waiting on "nothing reads a date format
  // or a duration style yet". It is STRUCK because that stopped being true: the
  // section is built and every one of its four rows drives a real reader. A
  // planned row that outlives its blocker is a promise the product keeps making
  // after it has kept it — the same rule that struck General ▸ Profiles.

  // ⚠ "Grid ▸ New sheets" was here; shipped as workspace Column Sets & Standards (`columnSets`).
  // ⚠ "Scheduling ▸ Calendars" was here; shipped as the shared workspace calendar library (`calendarLibrary`).
  /**
   * ⚠⚠ **BOTH FIELDS ON THIS ROW AND THE NEXT WERE FALSE, AND THE REFUTATION WAS
   * THE NEXT ENTRY IN THIS ARRAY.** They said *"§18.1's scope ladder has only
   * `user` today"* and told a CUSTOMER *"settings can so far only be saved for
   * one person"* — while the struck `Scheduling ▸ Quality` block immediately
   * below records that `quality.highDays` and `quality.tolerancePercent` ship at
   * **workspace** scope, in this same group, one tab away.
   *
   * ⚠ Measured 2026-09-01, not argued: `LADDER` is
   * `["workspace", "project", "sheet", "view"]`, `resolveScope` walks all four,
   * and FOUR settings ship above `user` — the two above plus
   * `sharing.expiresInDays` and `sharing.noDownload`.
   *
   * ⛔ **The real blocker is that nothing can AUTHOR a project-scoped value.**
   * `project` is in the ladder and is resolved, but there is no project entity
   * to attach one to — §1.2's multi-sheet project is deferred and `sheetStore`
   * holds a single sheet — and no project store beside
   * `state/workspaceSettingsStore.ts`. **The conclusion was right and the reason
   * was wrong**, which is the third time a `waitingOn` here has blamed the wrong
   * thing.
   *
   * ⚠⚠ **A false `waitingOn` is worse than a false `note`**: the note misleads a
   * developer, the `waitingOn` misleads a paying customer, and this one denied a
   * capability the product visibly has.
   */
  /**
   * ⚠⚠ **"Scheduling ▸ Defaults" AND "▸ Progress" WERE HERE AND ARE STRUCK —
   * both sections are BUILT**, at WORKSPACE scope, by the ruling of
   * 2026-09-01. `spec.md` §4.6, §4.7 and §18.2.1's scope column were amended in
   * the same commit, because a section shipping at a scope its own clause
   * forbids is the specified-in-one-place-enforced-in-another shape this repo
   * spends most of its guards on.
   *
   * ⚠⚠ **THESE TWO ROWS WERE THE ONLY ONES IN THIS ARRAY EVER FOUND FALSE IN
   * BOTH FIELDS.** The `note` said *"§18.1's scope ladder has only `user`
   * today"* — refuted by the Quality block below it, in the same group, one tab
   * away. The `waitingOn` told a paying customer *"settings can so far only be
   * saved for one person"*, denying a capability the product visibly has.
   * **A false `waitingOn` is worse than a false `note`.** Corrected in
   * `299763c`; struck here when the sections landed.
   *
   * ⚠ The conclusion the rows reached was nevertheless RIGHT and the reason was
   * wrong: what is missing is a PROJECT to author a project-scoped value at,
   * not the scope. That remains true, and is what the ruling routes around.
   *
   * ⛔ **What is genuinely still missing is tracked, not lost:**
   * `progress-data-date-cadence` — §18.2.1's third Progress subject, which has
   * no reader and no clause behind it — in `tools/command-register.mjs`.
   */
  /**
   * ⚠⚠ **"Scheduling ▸ Quality" WAS HERE AND IS STRUCK — the section is BUILT.**
   * `quality.highDays` and `quality.tolerancePercent` are authored at WORKSPACE
   * scope and read by both callers, so the section renders and a section may not
   * be both planned and rendered. Same rule that struck Profiles, Shortcuts,
   * Server and General ▸ General.
   *
   * ⚠⚠ **THIS ROW HAD BEEN WRONG TWICE, EACH TIME IN A DIFFERENT WAY.** It first
   * said the thresholds were FIXED, which was corrected to say the field was
   * missing; the correction then named **`runQuality`**, a function that has
   * never existed — it is `checkQuality` — which is the failure this list's own
   * header calls worse than staleness, because it sends the next session
   * looking for the wrong thing. ⚠ And its customer-facing half said "settings
   * can so far only be saved for one person", which stopped being true when
   * §18.1's workspace rung landed on 2026-08-11.
   *
   * ✅ **"Which DCMA checks run" ARRIVED on 2026-09-07** — `quality.checksSkipped`
   * above, read by `checkQuality` through both of its callers. It was tracked as
   * `scheduling-quality-check-selection` and it checked itself off, which is what
   * that list is for.
   *
   * ✅ **What is genuinely still missing is tracked, not lost:** the project
   * override §18.2.1 asks for (`scheduling-quality-project-override`), in
   * `tools/command-register.mjs`'s `TRACKED`, with a control, checking itself
   * off when it arrives.
   */
  /**
   * ⚠⚠ **"Output ▸ Templates" AND "▸ Export" WERE HERE AND ARE STRUCK — both
   * sections are BUILT, and the Output GROUP was created with them** (ruled
   * 2026-09-01). Their reasons were *"Templates are edited in the output
   * panel rather than here"* and *"Page size and resolution belong to each
   * output template rather than to you"*.
   *
   * ⚠⚠ **THE EXPORT ROW CONFLATED TWO NUMBERS AND WAS RIGHT ABOUT ONE.** Page
   * size does belong to the template and still does — every new template is a
   * DUPLICATE, so a default has nothing to seed. **The RASTER SCALE never lived
   * on a template at all**: `OutputPreview.tsx` passed the literal `2` to
   * `pageToPng`, and `output.exportPng` documented it as *"the UI's default"*.
   * A refusal that names two things and checks one is how a true half carries a
   * false half for months.
   *
   * ⚠ The Templates row was right that editing belongs in the output panel, and
   * that has not moved. What §18.2.1 asks for beyond the list is *"which is the
   * default"*, and **nothing in the product could name one** — `hydrate` fell to
   * `templates[0].id`, so a firm's own template was never what a session opened
   * on. It is a bespoke surface, on §18.2.1's own test for one.
   *
   * ⛔ **Still tracked, not built:** `output-default-page-size` (no creation
   * path to seed) and — unbuildable rather than pending — §18.2.1's *"what a
   * quick export produces (§12.11)"*, **which cites a clause that defines no
   * quick export**. Raised in `spec.md`; a ruling, not a gap.
   */
  /**
   * ⚠⚠ **"Collaboration ▸ Sharing" WAS HERE AND IS STRUCK — the section is
   * BUILT**, holding expiry and the no-download rule at WORKSPACE scope.
   *
   * ⚠⚠ **THIS ROW WAS WRONG TWICE OVER, AND EACH CORRECTION FOUND THE NEXT
   * WRONG REASON.** It first said §14.3 had no authored share options; that
   * expired on 2026-07-31 when `publish.link` grew expiry, a password and a
   * no-download flag. The correction blamed the WORKSPACE SCOPE — which has
   * existed since 2026-08-11. What was actually missing was the smallest thing
   * of the three: nobody read a default. **A blocker naming the largest missing
   * piece rather than the true one keeps a row alive for months.**
   *
   * ⚠ Two things §18.2.1 lists here are deliberately NOT settings: a default
   * PASSWORD, because settings travel and a secret must not (see
   * `model/shareDefaults.ts`), and whether external people may comment, which
   * nothing in §14.3 can yet distinguish. The second is tracked as
   * `sharing-external-comments`; the first is a decision, not a gap.
   */
  // ⚠ "Collaboration ▸ Notifications" was here, waiting on "§13.5 is unbuilt —
  // there is nothing to be notified about yet". That was true when it was
  // written and expired on 2026-07-31, when §13.1's comments, @mentions and
  // §13.4's history all landed: there has been plenty to be notified about ever
  // since, and the row went on saying otherwise. Struck on the rule the Profiles
  // and Server rows were struck on — a planned row that outlives its blocker is
  // a promise the product keeps making after it has kept it.
  // ⚠ "Advanced ▸ Data" was here, waiting on "§19's RETENTION windows are
  // unbuilt". BUILT 2026-10-02 — `history.retentionDays` at workspace scope, in
  // the tree above. Its customer sentence promised "an administrator's choice";
  // a LOCKED workspace standard is that, and the tree's note says what is not
  // checked (that the person locking it is an administrator).
  // ⚠ "Advanced ▸ Developer" was here; shipped via `developer.verboseLogging` and `developer.diagnostics`.
  // ⚠ "Collaboration ▸ Server" was here, waiting on Phase 4. It is BUILT now and
  // lives in the tree above — a planned row that outlives its feature is a promise
  // the product keeps making after it has kept it.
];


/** Read a dotted path out of settings. Returns `undefined` for a bad path. */
/**
 * Is `value` acceptable for a setting of this declared type? `null` means yes,
 * otherwise a reason.
 *
 * ⚠ **The schema cannot answer this and it is not meant to.** `UserSettings`
 * fields are written `ThemePresetSchema.catch("dark")` — a bad value is silently
 * SUBSTITUTED, never rejected, because a settings file written by an older build
 * must not take the shell down. That is right for loading and useless for
 * validating input: `safeParse` returns success for junk, having quietly
 * replaced it. Found by a test asserting a rejection that never came.
 *
 * ⚠ So the TREE is the authority on what a setting accepts — the same
 * declaration the panel renders its control from, which is what makes an action
 * and the panel agree by construction rather than by two lists kept in step.
 */
export function validateSetting(type: SettingKind, value: unknown): string | null {
  switch (type.kind) {
    case "enum":
      return type.options.some((o) => o.value === value)
        ? null
        : `expected one of: ${type.options.map((o) => o.value).join(", ")}`;
    case "boolean":
      return typeof value === "boolean" ? null : "expected true or false";
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return "expected a number";
      return value < type.min || value > type.max
        ? `expected a number between ${type.min} and ${type.max}`
        : null;
    // ⚠ Validated as MINUTES, not as the "HH:MM" the control shows — the stored
    // shape is what an action or a profile can set, and `settings.set` reaches
    // this by a path with a raw value. Bounds are the day, exclusive of 24:00.
    case "time":
      if (typeof value !== "number" || !Number.isInteger(value)) return "expected minutes after midnight";
      return value < 0 || value > 1439 ? "expected a time of day" : null;
    // ⚠ Every member must be one of the OPTIONS. The schema stores this as a
    // bare `string[]` and will keep whatever it is given, on the degrade-rather-
    // than-reject rule above — so this door is the only thing between an agent
    // and a stored ref that names no check.
    case "multi": {
      if (!Array.isArray(value)) return "expected a list";
      const unknown = value.filter((v) => !type.options.some((o) => o.value === v));
      return unknown.length === 0
        ? null
        : `expected any of: ${type.options.map((o) => o.value).join(", ")}`;
    }
    case "text":
      return typeof value === "string" ? null : "expected text";
  }
}

export function readSetting(settings: UserSettings, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc === null || typeof acc !== "object") return undefined;
    return (acc as Record<string, unknown>)[key];
  }, settings);
}

/** A copy of `settings` with `path` set to `value`. Unknown paths are ignored. */
export function writeSetting(
  settings: UserSettings,
  path: string,
  value: unknown,
): UserSettings {
  const keys = path.split(".");
  const clone = structuredClone(settings) as Record<string, unknown>;
  let node: Record<string, unknown> = clone;
  for (const key of keys.slice(0, -1)) {
    const next = node[key];
    if (next === null || typeof next !== "object") return settings;
    node = next as Record<string, unknown>;
  }
  node[keys[keys.length - 1]] = value;
  return clone as unknown as UserSettings;
}

/**
 * §18.2 — "searchable by name". Matches the label, the section, the group and
 * the hint, because a person looks for "dark" as readily as for "theme".
 */
export function searchSettings(query: string): { group: SettingGroup; section: SettingSection; setting: SettingDef }[] {
  const q = query.trim().toLowerCase();
  const out: { group: SettingGroup; section: SettingSection; setting: SettingDef }[] = [];
  for (const group of SETTINGS_TREE) {
    for (const section of group.sections) {
      for (const setting of section.settings) {
        const hay = `${group.label} ${section.label} ${setting.label} ${setting.hint} ${setting.path}`.toLowerCase();
        if (q === "" || hay.includes(q)) out.push({ group, section, setting });
      }
    }
  }
  return out;
}

/**
 * §18.2's search, for the sections that hold no settings.
 *
 * ⚠ **`searchSettings` cannot find these and never will** — it walks
 * `section.settings`, and a surface section has none. Without this, typing
 * "profiles" into the settings search would report *no matches* for a section
 * sitting one click away, which is §18.2's "a field nobody can find is
 * indistinguishable from one that does not exist" arriving through the back
 * door: the section exists, and the search says it does not.
 */
export function searchSurfaces(query: string): { group: SettingGroup; section: SettingSection }[] {
  const q = query.trim().toLowerCase();
  const out: { group: SettingGroup; section: SettingSection }[] = [];
  for (const group of SETTINGS_TREE) {
    for (const section of group.sections) {
      if (!section.surface) continue;
      if (q === "" || `${group.label} ${section.label} ${section.surface}`.toLowerCase().includes(q)) {
        out.push({ group, section });
      }
    }
  }
  return out;
}

/**
 * Where a value came from — §18.2's "set here, inherited, or shipped default".
 *
 * ⚠ Only two answers are possible today, and saying so is the point: every
 * setting is `user` scope, so there is nothing to inherit FROM. When workspace
 * standards arrive this gains a third answer, and the surface already asks the
 * question in the right shape.
 */
export function provenanceOf(
  settings: UserSettings,
  defaults: UserSettings,
  path: string,
): "set" | "default" {
  return JSON.stringify(readSetting(settings, path)) === JSON.stringify(readSetting(defaults, path))
    ? "default"
    : "set";
}
