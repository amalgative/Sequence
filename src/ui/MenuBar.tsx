/**
 * The menu bar — `plan.md` §7 Phase 3.5, A13.
 *
 * **This file contains no behaviour.** Every item names a conductor action, and
 * clicking it dispatches that name. The labels, the descriptions shown on hover
 * and whether an item exists at all all come from the registry — so a menu item
 * cannot do something the command palette, the keymap, an automation rule or an
 * MCP client cannot also do. That is the whole payoff of A13, and the reason
 * this phase is mostly *rendering* rather than writing.
 *
 * An item naming an action that is not registered is drawn disabled with
 * "not built yet" rather than omitted. A menu that quietly hides what does not
 * exist tells you nothing about what the product is going to be; one that greys
 * it out tells you exactly.
 *
 * ⚠⚠ **That rule is right, its audience is the DEVELOPER, and since 2026-08-18
 * it applies to dev builds only** — `withBuiltOnly` below. It is the same
 * reversal `panels.ts` made for the activity rail on the same day, for the same
 * reason, and this file was simply the surface that did not get it: to a beta
 * tester twenty-seven greyed menu items are what an unfinished product looks
 * like, and none of them is anything they can act on. `licensing/core/stage.ts`
 * argues the whole case and this defers to it rather than restating it.
 *
 * ⚠ The inventory is NOT weakened. `menuActions.test.ts`'s `GREYED` list still
 * names every unregistered item and still fails in both directions — one that
 * goes dead and one that comes alive. A developer still sees all of them on the
 * rail and in the menus. Only the stranger's build is narrowed.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { HelpDialog, type HelpDialogKind } from "../licensing/ui/HelpDialogs";
import { CalendarDialog } from "./CalendarDialog";
import { useColumnDialogStore } from "../state/columnDialogStore";
import { useTemplateDialogStore } from "../state/templateDialogStore";
import { BaselinePickerDialog } from "./BaselinePickerDialog";
import { useGanttImageDialogStore } from "./ganttImageForm";
import type { BaselinePickAction } from "./baselinePicker";
import { sequenceHost } from "../licensing/sequenceHost";
import { reportItems } from "../licensing/core/host.ts";
import { DEFAULT_REPORT_TEXT } from "../licensing/core/text.ts";
import { commandFor, detectPlatform, shortcutLabel } from "../keys";
import { isDesktopSurface } from "../state/surface";
import {
  IDLE,
  assignMnemonics,
  barChord,
  bareAltTracker,
  focusTarget,
  hoverItem,
  leaveItem,
  menuKey,
  mnemonicIndex,
  openMenu,
  type MenuNav,
  type NavItem,
  type NavMenu,
} from "./menuNav";
import { actionAvailable, greyedWhy } from "./actionAvailability";
import { useAvailability } from "./useAvailability";
import { COLLAPSE_LEVELS } from "../keys/defaults";
import { conductor } from "../conductor/actions";
import { askConsent } from "./consent";
import { useSheetStore } from "../store/sheetStore";
import { useRecentFilesStore } from "../state/recentFilesStore";
import { useOutputStore } from "../state/outputStore";
import { useWorkspaceStore } from "../state/workspaceStore";
import { menuIdFor, resolveVisibleMenus } from "../model/menus";
import { PANELS, type PanelId } from "../panels/panels";
import { type Workspace } from "../model/workspace";
import { drawnRail } from "../model/railOrder";
import { VERSION, type Channel } from "../version";
import { visible as stageVisible } from "../licensing/core/stage.ts";
import { TIMESCALE_PAIRS } from "../model/view";
import { Tooltip } from "../common/Tooltip";
import { coerceParam, type SchemaShape } from "../common/promptParam";
import { specRef } from "./specRef";
import { nativeEcho, setNativeMenu, toNative, useNativeMenuBar, wantsNativeMenu } from "./nativeMenu";
import { hasTauri } from "../ipc/commands";
import { focusWorthRemembering, giveFocusBack } from "./focusReturn";

export interface Item {
  /** A registered action name, or `null` for a separator. */
  action: string | null;
  /**
   * A submenu. Nesting is for lists that are genuinely *sets* — every import
   * format, every export target, every panel — where flattening them would put
   * eight near-identical entries in a row and bury the items that differ.
   * It is not for making a short menu look tidier.
   */
  items?: Item[];
  /** Overrides the registry's title where the menu wants shorter wording. */
  label?: string;
  /** Supplied when the action needs arguments the menu can gather itself. */
  prompt?: { message: string; param: string; initial?: string };
  /** Reads a file and passes its text to the action. */
  /**
   * A file picker feeding one param.
   *
   * ⚠⚠ **`binary` is not a convenience.** `File.text()` decodes as UTF-8, which
   * silently mangles a `.xlsx` — it is a ZIP, and its bytes are not text. A
   * workbook read that way arrives corrupt with no error anywhere, so the
   * picker reads an ArrayBuffer and base64-encodes it instead, which is the
   * mirror of what `file.exportXlsx` RETURNS.
   */
  file?: { accept: string; param: string; binary?: boolean };
  /**
   * Fixed arguments for the action. Needed by menus whose ITEMS are data — the
   * recent-files list dispatches one action with a different path per entry, and
   * without this every entry would dispatch with no arguments and fail schema
   * validation.
   */
  params?: Record<string, unknown>;
  /**
   * Arguments read from the app's own state AT THE MOMENT OF THE CLICK — for an action that needs to
   * be told which thing the person means when the screen already says so. Duplicate template… copies
   * the output template in use; asking for its id in a prompt would be a spelling test of an
   * internal key.
   */
  fromState?: Record<string, () => unknown>;
  /**
   * Overrides the registry description as the hover text. Only for items that
   * share an action and must still be told apart: every recent file otherwise
   * shows the same sentence, and two jobs called "Programme.ammg" is the normal
   * case rather than the odd one.
   */
  tooltip?: string;
}

export interface Menu {
  label: string;
  items: Item[];
}

/**
 * Menu items that open a SURFACE instead of dispatching — because what the action needs cannot be
 * gathered by a prompt or a file picker, so the menu's job is to open the place that can.
 *
 * ⚠ The action stays registered and takes the same shape, so an agent and the command palette have
 * the identical reach; only a person clicking the menu is sent to the surface.
 * ⚠ `menuRequiredParams.test.ts` holds every OTHER live item to the rule that a click supplies every
 * argument its action requires. An item that cannot belongs here — it was the rule the Scenarios
 * submenu broke (found driving the app, 2026-10-02): three enabled items that dispatched `{}` and
 * showed a person a raw validation dump.
 */
export const MENU_SURFACE: Record<
  string,
  { dialog: "calendar" | "column" | "baseline" | "newSchedule" | "saveTemplate" | "ganttImage" } | { panel: PanelId }
> = {
  // A width, a date range, which rows and which colours — then Save or Copy.
  "output.exportImage": { dialog: "ganttImage" },
  // §18.4 — WHICH template, from a list the person can see, and the date it starts. The start
  // screen's New schedule button opens the same chooser (`templateDialogStore`).
  "file.newFromTemplate": { dialog: "newSchedule" },
  // A name, a description, and the list of what is kept and what is left out, said before saving.
  "template.save": { dialog: "saveTemplate" },
  // An array of weekdays and a list of dated exceptions — no single text box can collect them.
  "schedule.setCalendar": { dialog: "calendar" },
  // A column is a name AND a type.
  "column.insert": { dialog: "column" },
  // A scenario is named, picked and merged row by row in its panel — `.new` also needs the moment it
  // was forked, `.diff` and `.merge` WHICH scenario, and `.merge` which rows.
  "schedule.scenario.new": { panel: "scenarios" },
  "schedule.scenario.diff": { panel: "scenarios" },
  "schedule.scenario.merge": { panel: "scenarios" },
  // WHICH baseline — picked from the sheet's own list (`BaselinePickerDialog`), never typed from memory.
  "view.compareBaseline": { dialog: "baseline" },
  "schedule.setPrimaryBaseline": { dialog: "baseline" },
};

/** How the menu bar opens the surfaces it owns — its calendar editor, its baseline picker, a panel. */
export interface SurfaceOpeners {
  calendar: () => void;
  baseline: (action: BaselinePickAction, label: string) => void;
  panel: (panel: PanelId, label: string) => Promise<void> | void;
}

/**
 * Open the surface an item's action needs instead of dispatching it — true when it did.
 *
 * ⚠ OUT of the component so the macOS system bar's path can be driven headlessly: a native click
 * echoes an id, `nativeEcho` resolves it to the item, and the item comes HERE exactly as an
 * in-window click does (`nativeMenu.test.ts`). The add-a-column dialog is opened through its store,
 * which is mounted once in `App`; the other two dialogs are the menu bar's own.
 */
export async function openMenuSurface(item: Item, open: SurfaceOpeners): Promise<boolean> {
  const surface = item.action ? MENU_SURFACE[item.action] : undefined;
  if (!surface) return false;
  const label = item.label ?? item.action ?? "";
  if ("panel" in surface) {
    // ⚠ Through the panel's own action, so it opens exactly as View ▸ Panels opens it.
    await open.panel(surface.panel, label);
  } else if (surface.dialog === "calendar") open.calendar();
  else if (surface.dialog === "baseline") open.baseline(item.action as BaselinePickAction, label);
  // ⚠ Through the store, like the column dialog: the chooser is mounted once in `App`, because the
  // start screen opens it too.
  else if (surface.dialog === "newSchedule") useTemplateDialogStore.getState().show("new");
  else if (surface.dialog === "saveTemplate") useTemplateDialogStore.getState().show("save");
  // ⚠ Through its store, mounted once in `App`, like the template chooser.
  else if (surface.dialog === "ganttImage") useGanttImageDialogStore.getState().show();
  else useColumnDialogStore.getState().open({ at: "selected" });
  return true;
}

/**
 * `spec.md`-driven menu structure (`plan.md` §7). **Schedule** is the one no
 * sibling product has, and it is where the domain lives.
 *
 * ⚠ Exported for `menuActions.test.ts`, which asserts every `action` named here
 * is registered with the conductor. It is not exported for rendering — the menu
 * bar below is the only renderer, and `withVisiblePanels` is how the Panels
 * submenu is filled.
 */
export const MENUS: Menu[] = [
  {
    label: "File",
    items: [
      /*
       * ⚠ File ▸ New… opens the New schedule chooser (§18.4) — Blank is its first choice. `file.new`
       * stays registered and on Mod+N as the quick blank schedule; the menu offers the choice.
       */
      { action: "file.newFromTemplate", label: "New…" },
      { action: "file.open", label: "Open…" },
      // ⚠ Populated at RENDER time — see `withRecentFiles`. A static list here
      // would show whatever was open when the module first loaded.
      { action: null, label: "Open Recent", items: [{ action: "file.listRecent", label: "(none yet)" }] },
      { action: null },
      { action: "file.save", label: "Save" },
      { action: "file.saveAs", label: "Save as…" },
      { action: "template.save", label: "Save as template…" },
      // §19 — a copy on request, and the restore list, beside the saves that take them.
      { action: "backup.now", label: "Back up now" },
      { action: "panel.backups", label: "Backups…" },
      { action: null },
      {
        action: null,
        label: "Import",
        items: [
          {
            action: "file.importDelimited",
            label: "CSV or TSV…",
            file: { accept: ".csv,.tsv,.txt", param: "text" },
          },
          {
            // ⚠ Labelled by the FORMAT, not by the application that originated
            // it (2026-08-18). The importer is unchanged and its registry entry
            // stays `public: false` — this is the shipped label catching up with
            // the ruling, not a change of capability.
            action: "file.importScheduleXml",
            label: "Schedule XML…",
            file: { accept: ".xml", param: "xml" },
          },
          {
            action: "file.importXlsx",
            label: "Spreadsheet…",
            file: { accept: ".xlsx", param: "base64", binary: true },
          },
          // ⚠ §17.1's schedule interchange. Unbuilt, so `withBuiltOnly` drops
          // these outside a dev build — a tester never sees them. They were
          // briefly DELETED on 2026-08-18 on the reading that the direction was
          // ruled out; it was scoped out of the beta, not out of the product,
          // and §17 still specifies it. An unbuilt row belongs in the inventory.
          /*
           * ⚠⚠ **`file.importXer`, and it is REGISTERED now** — so `withBuiltOnly`
           * stops dropping it and a tester sees it. This was `file.importP6`,
           * an unregistered placeholder that rendered only in a dev build.
           * ⚠ Base64, because a `.xer` is commonly windows-1252 and reading it as
           * text would decode it wrongly before the importer ever saw it.
           */
          {
            action: "file.importXer",
            // ⚠ By FORMAT, like its siblings — "Schedule XML…", not the vendor's product name.
            // The vendor's name is a watched mark and this label is what put it in the bundle;
            // Export ▸ "XER…" already avoided it, which is why 0.6.0 passed the audit.
            label: "XER…",
            file: { accept: ".xer", param: "base64", binary: true },
          },
          { action: null },
          // §16.2's Build link. ⚠ Under Import beside the other formats rather than in a menu of
          // its own: from here it is one more thing a programme can be fed from, and the fact
          // that the other end is a sibling product is not a distinction a user has to learn.
          {
            action: "quantity.import",
            label: "Quantities from Build…",
            file: { accept: ".amqty", param: "text" },
          },
        ],
      },
      {
        action: null,
        label: "Export",
        items: [
          { action: "output.exportPdf", label: "PDF…" },
          { action: "file.exportXlsx", label: "Spreadsheet…" },
          // \u26a0 Labelled by the FORMAT and matching the IMPORT entry above word for
          // word, per the 2026-08-18 ruling. The row below it is the still-unbuilt
          // \u00a717 interchange and is a DIFFERENT feature \u2014 see the naming trap in
          // `conductor/actions.ts`.
          { action: "file.exportScheduleXml", label: "Schedule XML…" },
          /**
           * ⚠⚠ Labelled **XER…** — by the FORMAT, not by the application —
           * which is the 2026-08-18 ruling the Schedule XML rows already follow.
           * ⛔ The first version of this row named the vendor before "XER…" and
           * `npm run audit` FAILED it: the vendor name is on `bundle-audit`'s
           * trademark list, and its config records that an exemption for that
           * exact label existed once and was deleted when it covered nothing.
           * **The gate enforced a naming ruling, not just a legal one.**
           *
           * ⚠⚠ **The action is `file.exportXer` and NOT `file.exportSchedule`,
           * deliberately.** The command register's open gap
           * `interchange-xer-export` tests action NAMES against
           * `/export.*xer/i` — `file.exportSchedule` does not match it, so shipping under that name would have delivered the
           * capability while leaving its own gap open. The predicate is the
           * spec here, not a formality.
           */
          { action: "file.exportXer", label: "XER…" },
          /*
           * ⚠⚠ `file.exportSchedule` — a second "Schedule interchange…" row —
           * STOOD HERE AND WAS REMOVED 2026-08-31, by ruling. It predated Schedule
           * XML export and stood for §17's interchange while the EXPORT half
           * did not exist. It does now, as `file.exportXer` directly above.
           *
           * ⚠ The IMPORT row of the same name was deliberately kept (see the
           * Import submenu) while XER import was unbuilt — it shipped 2026-09-23
           * as `file.importXer` ("XER…"). That is the 2026-08-18 ruling — *"scoped out of the
           * beta, not out of the product … an unbuilt row belongs in the
           * inventory"* — APPLIED, not overturned. An unbuilt row stays; a row
           * whose capability now ships under a clearer name goes.
           *
           * ⛔ Do not re-add this without re-reading that note. Deleting BOTH
           * was tried on 2026-08-18 and reversed.
           */
          { action: "file.exportCsv", label: "CSV…" },
          /**
           * ⚠ Named `file.exportPng`, registered nowhere, while the capability
           * was `output.exportPng` the whole time — "rasterise one plotted page
           * to PNG (§12.11's drop-into-a-deck path)". ⚠ There is no `file.*`
           * raster path to be confused with: §12 owns every image the product
           * makes, which is why its siblings here are `output.exportPdf` and
           * `output.exportSvg` (the latter already correctly named, one menu
           * over under Report — the inconsistency is what made this easy to miss).
           */
          { action: "output.exportPng", label: "Image…" },
          // The Gantt as a PNG at a chosen width — a dialog for the size, dates, rows and colours
          // (`MENU_SURFACE`). ⚠ Not the page above: that one is a plotted template page.
          { action: "output.exportImage", label: "Gantt as PNG…" },
          { action: null },
          /**
           * ⚠⚠ **"file", not "feed" — the label promised the unbuilt half.**
           * `spec.md` §12.11 asks for ICS "as a subscribable calendar FEED";
           * what ships is a FILE, and the registry records `sequence.exportSchedule`
           * as `partial` for exactly that reason. `file.exportIcs`'s own title
           * says "Export a calendar FILE (ICS)…" — the action's author was
           * careful and the MENU was not. Corrected 2026-08-22 by the
           * label-versus-handler sweep.
           */
          { action: "file.exportIcs", label: "Calendar file (ICS)…" },
          { action: null },
          // §16.2's phase colouring, and the mirror of the Build import above — under Export
          // beside the other formats for the same reason: from here it is one more thing a
          // programme can be written out as.
          { action: "schedule.exportStatus", label: "Schedule status for Build…" },
        ],
      },
      { action: null },
      /**
       * ⚠⚠ This named `layout.plot`, which was registered NOWHERE, so it was
       * permanently greyed on every surface while the capability worked — the
       * same plot, reachable as `Report ▸ Preview output…`.
       *
       * ⚠ `output.preview` IS the print verb here, and that is the spec's
       * position rather than an assumption: §12's anti-pattern table opposes
       * "printing a Gantt by exporting an image and apologising" with
       * "**plotting is a first-class output** with page setup, tiling, title
       * block and legend (§12.5–§12.11)". The action's own description says it
       * "plots the current programme through a template". There is no
       * send-to-a-device path in §12.11's export list to be confused with.
       *
       * ⚠ Two items dispatching one action is deliberate: File is where a hand
       * reaches for Print, and `keymap.md` binds `Ctrl`/`Cmd`+`P` to it.
       */
      { action: "output.preview", label: "Print / plot…" },
      { action: null },
      /*
        ⚠ Settings, in File, because that is where a hand reaches for it — the
        ⚙ in the rail is the only way in otherwise, and a person who has never
        found the rail has never found their settings.
        ⚠ Two doors to one action, the same deliberate duplication `Print /
        plot…` already is: `settings.open` is one action, the menu and the ⚙
        both dispatch it, and neither is a second implementation to keep in step.
      */
      { action: "settings.open", label: "Settings…" },
    ],
  },
  {
    label: "Edit",
    items: [
      { action: "edit.undo", label: "Undo" },
      { action: "edit.redo", label: "Redo" },
      { action: null },
      // A copy of the selected rows — a summary with everything under it — placed below them.
      { action: "rows.duplicate", label: "Duplicate" },
      { action: "row.delete", label: "Delete row" },
      // §2.2 — the row lock, built with §11's lock action (2026-09-24).
      { action: "row.lock", label: "Lock row" },
      { action: "row.unlock", label: "Unlock row" },
      { action: null },
      // Find and replace — the dialog (Ctrl+H; Cmd+Option+F on a Mac). Its replacing is `edit.replace`.
      { action: "edit.findReplace", label: "Find and replace…" },
      // §19 — everything in this schedule, not just the grid (Ctrl/Cmd+Shift+F).
      { action: "search.open", label: "Search everything…" },
      { action: null },
      // The rows and dates on screen, as a picture on the clipboard — paste into a slide or a mail.
      { action: "output.copyImage", label: "Copy Gantt as image" },
      /**
       * Copy formatting — the format painter (2026-10-07). Picks up the active cell's own
       * formatting, or the row's (bar included) when whole rows are selected; the next click on a
       * cell or a bar applies it. The toolbar's brush is the same action, and a double-click there
       * keeps it on until Esc.
       */
      { action: "format.copy", label: "Copy formatting" },
      // The selected row's whole formatting, the bar's style included, whatever cell is selected —
      // what the chord does with the Gantt focused.
      { action: "format.copy", params: { wholeRow: true }, label: "Copy row formatting" },
    ],
  },
  {
    label: "Insert",
    items: [
      { action: "row.insert", label: "Row" },
      { action: null },
      { action: "row.indent", label: "Indent" },
      { action: "row.outdent", label: "Outdent" },
      { action: null },
      { action: "column.insert", label: "Column…" },
    ],
  },
  {
    label: "Data",
    items: [
      {
        action: "view.filter",
        label: "Filter…",
        prompt: { message: "Show only rows matching:", param: "search" },
      },
      // ⚠ "all filters", matching `keymap.md`'s name for Mod+Shift+X and what the
      // action now does. It cleared the SEARCH only while promising every row back.
      // A filter on the engine's critical flag — beside Filter… because it IS one: it counts, greys
      // the summaries as context, and Clear all filters below clears it. Toggles.
      { action: "view.criticalOnly", label: "Show only critical" },
      { action: "view.clearFilter", label: "Clear all filters" },
      { action: null },
      /**
       * ⚠⚠ Named `data.sort`, registered nowhere, while sorting worked from every
       * grid header — a person could and an agent could not (invariant 9). It is
       * `view.sort` now, and the pairing with "Clear sort" matches
       * "Group by… / Clear grouping" two lines down, which §3.4 treats as the
       * same kind of thing: a way of LOOKING that never moves a row.
       *
       * ⚠ `dir` comes from the item and the column from the person — the params
       * + prompt merge that §4.5's constraints needed. Ascending is the default a
       * header click gives, so the menu gives the same.
       */
      {
        action: "view.sort",
        params: { dir: "asc" },
        label: "Sort…",
        prompt: { message: `Sort rows by column (ascending)${specRef("§3.4")} — the sheet's own order is unchanged:`, param: "column" },
      },
      { action: "view.clearSort", label: "Clear sort" },
      {
        action: "view.groupBy",
        label: "Group by…",
        /*
         * ⚠ ONE column from here. The action takes several — §3.4's nested
         * levels — but a prompt is one line of text, and parsing a list out of
         * it would invent a syntax nobody is told about. ▶ The Views panel edits
         * the levels, and the message says so rather than leaving the capability
         * reachable only by an agent (invariant 9's converse).
         */
        prompt: {
          message: `Group rows by column${specRef("§3.4")} — dropdown, contact, symbol or date. Nest further levels in the Views panel:`,
          param: "column",
        },
      },
      { action: "view.clearGroupBy", label: "Clear grouping" },
      { action: null },
      {
        action: null,
        label: "Column type",
        items: [
          /**
           * ⚠⚠ Seven items naming `column.type.<t>`, none registered, so §2.2's
           * conversion was greyed on every surface while the Views panel's own
           * converter worked. One `column.convertType` action with the target as
           * a PARAM, on the `panel.*` loop's reasoning.
           *
           * ⚠ **The only one of the audit's gaps that is GUARDED.** Sorting and
           * constraints are reversible ways of looking; a conversion destroys
           * cells, so the action proposes and this menu's dispatch asks consent
           * first — `run` already does that for a guarded action, which is why
           * these carry no `apply` and no prompt.
           *
           * ⚠ They act on the SELECTED column. `column.convertType` takes a name
           * too, for a caller that is not a person with a cell selected.
           */
          { action: "column.convertType", params: { to: "text" }, label: "Text" },
          { action: "column.convertType", params: { to: "number" }, label: "Number" },
          { action: "column.convertType", params: { to: "date" }, label: "Date" },
          { action: "column.convertType", params: { to: "duration" }, label: "Duration" },
          { action: "column.convertType", params: { to: "dropdown" }, label: "Dropdown" },
          { action: "column.convertType", params: { to: "checkbox" }, label: "Checkbox" },
          { action: "column.convertType", params: { to: "contact" }, label: "Contact" },
        ],
      },
      { action: null },
      /**
       * ⚠ Named `data.conditionalFormatting`, registered nowhere, in front of a
       * panel `panels.ts` labels **"Conditional formatting"** verbatim, marks
       * `built: true` against §3.5, and backs with fifteen `rules.*` actions.
       * The greyed item and the working panel had the same name.
       */
      { action: "panel.rules", label: "Conditional formatting…" },
    ],
  },
  {
    label: "Schedule",
    items: [
      { action: "schedule.explain", label: "Why is this date?" },
      /**
       * The trace sits under the panel it shares a reader with: "Why is this date?" names the
       * driving predecessor, Trace drivers draws the whole chain of them on the Gantt. Both act on
       * the selected row; the trace toggles, and Esc or Clear trace ends it.
       */
      { action: "view.trace", params: { direction: "drivers" }, label: "Trace drivers" },
      { action: "view.trace", params: { direction: "successors" }, label: "Trace successors" },
      { action: "view.trace", params: { direction: "off" }, label: "Clear trace" },
      { action: null },
      {
        action: "schedule.setDataDate",
        label: "Set the data date…",
        prompt: { message: "Data date (YYYY-MM-DD):", param: "date" },
      },
      /**
       * §4.7's progress, beside the data date it is stated as of. ⚠ Found by the 0.6.4
       * drive sweep: % Complete is engine-owned and the Gantt's progress handle cannot be
       * grabbed at 0%, so finishing a task meant finding the HIDDEN Actual finish column.
       * Both act on the selected rows and need nothing typed.
       */
      { action: "row.markComplete", label: "Mark complete" },
      { action: "row.markNotStarted", label: "Mark not started" },
      /**
       * The selected task's bar, a day earlier or later — exactly as dragging it a day would
       * (`row.nudge`; the Gantt's Alt+Shift+←/→). ⚠ The door for the GRID, which has no chord for
       * it: every arrow chord there is already the outline's.
       */
      { action: "row.nudge", params: { days: -1 }, label: "Move a day earlier" },
      { action: "row.nudge", params: { days: 1 }, label: "Move a day later" },
      /**
       * The selection's logic in one step (2026-10-07): chain the selected tasks
       * finish-to-start in the order shown, or remove every link between them. Greyed, with the
       * action's own reason, when fewer than two tasks are selected or none are linked to each other.
       */
      { action: null },
      { action: "rows.link", label: "Link selected tasks" },
      { action: "rows.unlink", label: "Unlink selected tasks" },
      { action: null },
      /**
       * ⚠ §4.3's threshold, "configurable per project" — and until 2026-08-20
       * nothing in the product could configure it. The field was read by
       * `bridge.ts` and the engine and written by nobody.
       */
      {
        action: "schedule.setCriticalThreshold",
        label: "Critical threshold…",
        prompt: {
          message: "Total float at or below which a row is critical, in days. Negative is allowed — -5 means critical is already five days late:",
          param: "days",
          initial: "0",
        },
      },
      /**
       * §4.6's project default for new rows — "New rows are Auto by default; the
       * default is a project setting."
       *
       * ⚠⚠ **A SUBMENU of fixed `params`, not a prompt, and the reason is the
       * defect list.** A two-member enum typed into a free-text box is a spelling
       * test whose only feedback is a schema error; the two values ARE the two
       * items. It also sidesteps the 2026-08-20 finding that a menu prompt hands
       * the action a STRING — harmless for an enum, but there is no reason to
       * route through the mechanism that got that wrong.
       *
       * ⚠ Each item needs its own `tooltip`: they share one action, so without
       * it both would show the same registry sentence.
       */
      {
        action: null,
        label: "New rows are",
        items: [
          {
            action: "schedule.setDefaultSchedulingMode",
            label: "Auto",
            params: { mode: "auto" },
            tooltip: `New rows are scheduled by the engine — it owns Start and Finish${specRef("§4.6")}. The shipped default.`,
          },
          {
            action: "schedule.setDefaultSchedulingMode",
            label: "Manual",
            params: { mode: "manual" },
            tooltip: `New rows carry their own Start and Finish. Logic is still recorded and drawn, but does not move them, and a row contradicting its own logic is flagged${specRef("§4.6")}.`,
          },
        ],
      },
      /**
       * ⚠ This comment used to say the item was "honestly greyed" because
       * §4.3's manual-calculation mode did not exist. It shipped on 2026-08-20
       * — `autoCalculate` is read by `commit`'s gate and by the status bar, and
       * `schedule.recalculate` is registered — so the item is live and the note
       * was describing a state two commits old.
       */
      { action: "schedule.recalculate", label: "Recalculate" },
      /**
       * §4.3's manual-calculation mode — **the way IN**.
       *
       * ⚠⚠ **The mode shipped 2026-08-20 with an EXIT and no ENTRANCE.** The
       * status bar offers "Recalculate" and "automatic", but that whole block
       * renders only `{!autoCalculate && …}` — so the one control that turns it
       * OFF is visible only once you are already in it, and nothing anywhere
       * turned it ON. `schedule.setAutoCalculate` was reachable by an agent and
       * by nobody else.
       *
       * ⚠ Found 2026-08-21 while wiring `F9`, which is the spreadsheets' Recalculate and
       * therefore only means anything in this mode: a key that does nothing
       * visible reads as a broken app, and the reason it did nothing was that
       * the mode could not be entered.
       *
       * ⚠ A submenu of fixed `params`, like *New rows are* above — the two
       * values ARE the two items, and a boolean typed into a prompt is a
       * spelling test. ⚠ The status bar keeps its own "automatic" button: §4.3's
       * note is that the control belongs WITH the state, and this menu is the
       * entrance rather than a replacement for it.
       */
      {
        action: null,
        label: "Calculate",
        items: [
          {
            action: "schedule.setAutoCalculate",
            label: "Automatically",
            params: { on: true },
            tooltip: `Recalculate on every change${specRef("§4.3")}. The shipped default.`,
          },
          {
            action: "schedule.setAutoCalculate",
            label: "Manually",
            params: { on: false },
            tooltip: `Hold the schedule still while making many edits${specRef("§4.3")}. The dates stop following the rows and the status bar says so until you press Recalculate (F9).`,
          },
        ],
      },
      { action: null },
      {
        action: null,
        label: "Baselines",
        items: [
          {
            action: "schedule.takeBaseline",
            label: "Take a baseline…",
            prompt: {
              message: "Name this baseline — something that will mean something in six months:",
              param: "name",
              initial: "Contract baseline",
            },
          },
          { action: "schedule.listBaselines", label: "List baselines" },
          /**
           * ⚠⚠ **This named `schedule.compareBaseline` and rendered permanently
           * greyed while the capability was live** — the third misnaming found
           * this way, after `view.saved`/`view.columns` and `file.exportPng`.
           * `schedule.setPrimaryBaseline`'s own description is "which baseline
           * §5.2's variance columns compare against", and the Baselines panel
           * has a button reading *compare against this*. A greyed door to a
           * control one rail icon away.
           *
           * ⚠ It and *Set the primary baseline…* were PROMPTS for a typed name
           * until 2026-10-03 — a spelling test of something the sheet already
           * knows. Both open `BaselinePickerDialog` now (`MENU_SURFACE`), which
           * lists the sheet's baselines by name, date and author and dispatches
           * the chosen ID; with no baselines they grey with "Take a baseline
           * first" (`model/nothingToDo.ts`). The actions still take a name or an
           * id, so an agent passes what it always passed.
           */
          /**
           * ⚠⚠ **"Compare against…" is honest again**, because the verb it
           * describes now exists. It named `schedule.setPrimaryBaseline` until
           * this morning — a permanent change in answer to a request to look —
           * was relabelled to what that action does, and is relabelled BACK now
           * that `view.compareBaseline` delivers §5.1's real behaviour: the
           * variance columns and the Gantt's baseline bars read against another
           * baseline **without changing the primary**.
           *
           * ⚠ *Set the primary…* remains available as its own item below: the
           * primary is the CONTRACTUAL baseline and changing it is a different,
           * deliberate act.
           *
           * ## ⚠⚠ How this item got here — and a stale comment removed 2026-08-23
           *
           * Found 2026-08-22 by the label-versus-handler sweep, the worst
           * mismatch it turned up: the label promised §5.1's *"any other
           * baseline can be compared against on demand **without changing the
           * primary**"* while the action re-pointed every variance column and
           * the Gantt's baseline bars — **a permanent change in answer to a
           * request to look.** The label was corrected to what the action did,
           * that exposed eighteen hand-resolutions of "which baseline",
           * collapsing those made the real capability tractable, and it was
           * built the same day.
           *
           * ⚠⚠ **A SECOND comment block sat ABOVE this one until 2026-08-23,
           * saying "§5.1's on-demand comparison is UNBUILT: the only baseline
           * actions are `takeBaseline`, `listBaselines` and this one."** Both
           * halves were false — `view.compareBaseline` is registered and there
           * are FOUR baseline actions — and it had been false since that
           * morning, invalidated by the very change that added the block below
           * it. **The correction was written as a NEW block instead of by
           * editing the old one, so the file stated the falsehood FIRST and a
           * reader met it before the truth.** Found by the exclusivity-claim
           * sweep. ⚠ When a comment goes stale, EDIT IT — appending the
           * correction beneath leaves both, and order decides which is believed.
           */
          { action: "view.compareBaseline", label: "Compare against…" },
          { action: "schedule.setPrimaryBaseline", label: "Set the primary baseline…" },
        ],
      },
      {
        action: null,
        label: "Constraints",
        items: [
          /**
           * ⚠⚠ **All eight named `schedule.constraint.<abbrev>` and not one was
           * registered**, so §4.5's whole vocabulary was greyed. It is one
           * `schedule.constraint` action with the type as a PARAM now — eight
           * near-identical registrations would be the hand-kept copy the
           * `panel.*` loop already argues against.
           *
           * ⚠ These labels are §4.5's own table, and that matters more than
           * usual here: the `constraint` column is a dropdown with NO values and
           * the grid has no dropdown picker, so before this the only way to set
           * one was to type `startNoEarlierThan` into a hidden column. **This
           * submenu is the first place the vocabulary is written in English.**
           *
           * ⚠ `asap`/`alap` carry no prompt — they take no date and clear any
           * existing one.
           */
          { action: "schedule.constraint", params: { type: "asap" }, label: "As soon as possible" },
          { action: "schedule.constraint", params: { type: "alap" }, label: "As late as possible" },
          { action: null },
          {
            action: "schedule.constraint",
            params: { type: "startNoEarlierThan" },
            label: "Start no earlier than…",
            prompt: { message: "Start no earlier than (YYYY-MM-DD):", param: "date" },
          },
          {
            action: "schedule.constraint",
            params: { type: "startNoLaterThan" },
            label: "Start no later than…",
            prompt: { message: "Start no later than (YYYY-MM-DD):", param: "date" },
          },
          {
            action: "schedule.constraint",
            params: { type: "finishNoEarlierThan" },
            label: "Finish no earlier than…",
            prompt: { message: "Finish no earlier than (YYYY-MM-DD):", param: "date" },
          },
          {
            action: "schedule.constraint",
            params: { type: "finishNoLaterThan" },
            label: "Finish no later than…",
            prompt: { message: "Finish no later than (YYYY-MM-DD):", param: "date" },
          },
          { action: null },
          {
            action: "schedule.constraint",
            params: { type: "mustStartOn" },
            label: "Must start on…",
            prompt: { message: "Must start on (YYYY-MM-DD):", param: "date" },
          },
          {
            action: "schedule.constraint",
            params: { type: "mustFinishOn" },
            label: "Must finish on…",
            prompt: { message: "Must finish on (YYYY-MM-DD):", param: "date" },
          },
          { action: null },
          /**
           * ⚠ In the Constraints submenu but NOT a constraint — §4.5 is explicit
           * that a deadline is "separate from constraints" because it never
           * moves a date. It sits here because this is where a hand reaches for
           * it, and the action's description carries the distinction.
           */
          {
            action: "schedule.deadline",
            label: "Set a deadline…",
            prompt: { message: "Deadline (YYYY-MM-DD), or blank to clear:", param: "date" },
          },
        ],
      },
      /**
       * ⚠⚠ Named `schedule.calendars` and greyed since the menu was written —
       * honestly, because §4.1's calendars could not be supplied to the engine
       * at all. They can now, so it points at the action that does it.
       */
      { action: "schedule.setCalendar", label: "Calendars…" },
      { action: null },
      { action: "schedule.checkQuality", label: "Run the quality check" },
      { action: "schedule.lookAhead", label: "Look-ahead…" },
      // §5.5's XLSX, from the menu at the 3-week default; the Look-ahead panel's own button exports
      // the window it is showing.
      { action: "schedule.exportLookAheadXlsx", label: "Look-ahead as a spreadsheet…" },
      { action: null },
      { action: "schedule.level", label: "Level resources…" },
      {
        action: null,
        label: "Scenarios",
        items: [
          { action: "schedule.scenario.new", label: "New scenario…" },
          { action: "schedule.scenario.diff", label: "Compare with live" },
          { action: "schedule.scenario.merge", label: "Merge back…" },
        ],
      },
    ],
  },
  /**
   * §3.5 / §3.8's rules, as a menu.
   *
   * ⚠ A top-level menu rather than an item under Data or Format, because §3.8
   * makes a rule list an object with a lifecycle — add, duplicate, disable,
   * reorder, reuse — and burying that under a submenu is how it stays a thing
   * only the rail panel can do. The panel is still where a rule is *authored*;
   * this is how it is *managed* and, per §3.8, reachable by name.
   */
  {
    label: "Rules",
    items: [
      { action: "rules.list", label: "List rules and what they do" },
      { action: null },
      { action: "rules.add", label: "Add a rule" },
      {
        action: "rules.duplicate",
        label: "Duplicate a rule…",
        prompt: { param: "rule", message: "Which rule? (name)" },
      },
      { action: null },
      {
        action: "rules.enable",
        label: "Disable a rule…",
        params: { enabled: false },
        prompt: { param: "rule", message: "Which rule? (name)" },
      },
      {
        action: "rules.enable",
        label: "Enable a rule…",
        params: { enabled: true },
        prompt: { param: "rule", message: "Which rule? (name)" },
      },
      { action: null },
      {
        action: "rules.move",
        label: "Move a rule up…",
        params: { direction: "up" },
        prompt: { param: "rule", message: "Which rule? (name)" },
      },
      {
        action: "rules.move",
        label: "Move a rule down…",
        params: { direction: "down" },
        prompt: { param: "rule", message: "Which rule? (name)" },
      },
      { action: null },
      {
        action: "rules.delete",
        label: "Delete a rule…",
        prompt: { param: "rule", message: "Which rule? (name)" },
      },
      { action: null },
      // §3.8 / §18.4 — the workspace standards. ⚠ Below a separator and named
      // "standard" throughout, because these are a DIFFERENT object from the
      // rules above: those live in the sheet and travel with the file, these
      // live in the workspace and are reused across sheets.
      { action: "rules.listSets", label: "List saved standards" },
      {
        action: "rules.saveSet",
        label: "Save these rules as a standard…",
        prompt: { param: "name", message: "Name for this standard" },
      },
      {
        action: "rules.applySet",
        label: "Apply a standard…",
        prompt: { param: "set", message: "Which standard? (name) — ADDS to this sheet's rules" },
      },
      {
        action: "rules.deleteSet",
        label: "Delete a standard…",
        prompt: { param: "set", message: "Which standard? (name)" },
      },
    ],
  },
  {
    label: "View",
    items: [
      /**
       * ⚠⚠ **`view.grid` and `view.gantt` named actions that never existed**,
       * so both sat greyed while the capability — §6.2's divider taken to an
       * extreme — worked by dragging. It is `view.splitRatio` now, registered
       * for this. ⚠ The ratio is the fraction the GRID takes, so Grid is 1 and
       * Gantt is 0; `model/view.ts` had that direction backwards in a comment
       * until the same day.
       *
       * ⚠ Board and Calendar TOGGLE a dock panel and these two do not, because
       * the grid and the Gantt are one panel split by a divider rather than two
       * surfaces. Same menu group, different mechanism, deliberately.
       */
      { action: "view.splitRatio", params: { ratio: 1 }, label: "Grid" },
      { action: "view.splitRatio", params: { ratio: 0 }, label: "Gantt" },
      { action: "view.board", label: "Board" },
      { action: "view.calendar", label: "Calendar" },
      // §6.5 — a dock panel like the two above, and it toggles the same way.
      { action: "view.milestoneMap", label: "Milestone map" },
      // §6.5's presentation mode — the map without its controls. Toggles; Esc in the map also leaves it.
      { action: "map.present", label: "Present milestone map" },
      // ⚠ Stays greyed on purpose — §12.2's dashboards are genuinely unbuilt,
      // which is what a disabled item is FOR (`panels.ts`, `menuActions.test.ts`).
      { action: "view.dashboard", label: "Dashboard" },
      { action: null },
      /**
       * ⚠⚠ Both named actions that do not exist, in front of a panel that is
       * BUILT: `panels.ts` marks `views` `built: true`, and the Views panel
       * holds §6.8's saved views AND the column show/hide list that exists
       * "because `hidden` had no way back". Two doors to one room is honest;
       * two greyed doors to a room that works is the defect `menuActions.test.ts`
       * describes.
       */
      { action: "panel.views", label: "Saved views…" },
      { action: "panel.views", label: "Columns…" },
      { action: null },
      // Rendered FROM the activity bar's own list, so the rail and the menu can
      // never disagree about which panels exist.
      {
        action: null,
        label: "Panels",
        items: PANELS.map((p) => ({ action: `panel.${p.id}`, label: p.label })),
      },
      /**
       * ⚠⚠ **The whole submenu was dead, and it was dead in two ways.** Every
       * item named `view.timescale.<unit>` and no such action exists — the real
       * one is `view.timescale`, which has been registered and live in the
       * Toolbar throughout. ⚠ And the five items were single UNITS ("Days",
       * "Weeks"…) against an action that takes a PAIR: §6.2's header is two
       * tiers, `view.timescale` refuses an upper finer than its lower, and
       * "Years" is not the fine tier of anything. The menu had been written
       * against a one-tier model that was never built.
       *
       * ⚠ Generated from `TIMESCALE_PAIRS` rather than hand-listed, so the menu
       * and the Toolbar cannot drift — the reasoning `panel.*`'s registration
       * loop already carries ("the list is data and a hand-kept copy is the
       * thing that goes stale").
       */
      {
        action: null,
        label: "Timescale",
        items: [
          // Auto first and still the default: it degrades the header gracefully
          // as you zoom, and no params is exactly how the action spells it.
          { action: "view.timescale", params: {}, label: "Auto" },
          ...TIMESCALE_PAIRS.map((p) => ({
            action: "view.timescale",
            params: { upper: p.upper, lower: p.lower },
            label: p.label,
          })),
        ],
      },
      // The two fits (2026-10-06) — the toolbar's buttons. Zoom to selection greys, saying why, with
      // nothing selected; the chords are the timeline's own (`Mod+0`, `Mod+Shift+0`).
      { action: "view.zoomToFit", label: "Zoom to fit" },
      { action: "view.zoomToSelection", label: "Zoom to selection" },
      // A lens over the Gantt, not a filter — every bar stays, the non-critical ones muted. Toggles.
      { action: "view.highlightCritical", label: "Highlight critical path" },
      { action: null },
      /**
       * ⚠⚠ This named `window.resetLayout` — no such action, and no `window.*`
       * action exists at all. The capability was registered the whole time as
       * `workspace.reset`, and its own description says what the greying cost:
       * it is "the way out of a profile that hid the thing you need —
       * including, on purpose, a workspace that hid the menu you would
       * otherwise use to undo it". The one escape hatch, behind a greyed item.
       *
       * ⚠ Distinct from the 56 other greyed items in this menu bar, which name
       * features that are genuinely unbuilt and are SUPPOSED to render disabled.
       * The difference is that this room was furnished.
       */
      // ROADMAP 3.5.3 — shows or hides the app toolbar; a workspace profile records which.
      { action: "toolbar.toggle", label: "Toolbar" },
      { action: "workspace.reset", label: "Reset layout" },
      { action: "window.newWindow", label: "New window" },
      { action: null },
      {
        action: null,
        label: "Collapse to level",
        /**
         * ⚠⚠ These named `view.collapseToLevel1` … `5` — five actions, none of
         * which existed — and sat in `menuActions.test.ts`'s GREYED list, so the
         * items were dropped outside a dev build. ONE action with a fixed
         * `level` param instead, the shape *New rows are* and *Calculate*
         * already use: five near-identical registrations would be five places
         * for the definition to drift.
         *
         * ⚠⚠ **And the count outlived the phantoms.** Replacing five actions with
         * one left `[1, 2, 3, 4, 5]` behind, so the menu went on offering five
         * levels while `keymap.md` line 148 bound `Ctrl`/`Cmd`+`Alt`+`1`…`9` and
         * `keys/defaults.ts` generated all nine. **Five was never a decision** —
         * it was the length of a list of names that did not exist. Levels 6 to 9
         * had a chord and no menu item: this repo's usual invariant 9 gap running
         * backwards, a person unable to reach what an agent and the keyboard
         * could.
         *
         * ⚠ Both doors map over `COLLAPSE_LEVELS` now, so the number cannot be
         * written down twice again. It lives in `keys/` rather than beside
         * `collapsedForLevel` in `model/row.ts` because `plan.md` §5 gives `keys`
         * no dependencies at all — see the note on the constant.
         */
        items: [
          ...COLLAPSE_LEVELS.map((n) => ({
            action: "view.collapseToLevel",
            params: { level: n },
            label: `Level ${n}`,
            tooltip: `Show outline depths 0 to ${n - 1} — everything at or below level ${n} collapses.`,
          })),
          /**
           * ⚠ The way back out. The level items only ever go further in, and a
           * menu that can only fold is one somebody has to undo by hand.
           *
           * ⚠⚠ **This was spread into the MENU OBJECT rather than into `items`.**
           * `{ items: [...], ...[x] }` puts `x` on the key `"0"` of the object —
           * valid JavaScript, no type error, and the item never renders. So the
           * way back out has never been on screen, while the comment above it
           * described the state that actually shipped. Found 2026-08-22 by
           * opening the menu and reading it, not by the suite.
           */
          {
            action: "view.collapseToLevel",
            params: { level: 0 },
            label: "Expand all",
            tooltip: `Expand every row${specRef("§6.8")}.`,
          },
        ],
      },
    ],
  },
  /**
   * §12 has a renderer now, so **Report is a top-level menu** — the promise
   * this file made when it nested it under Tools ("when output templates exist,
   * Report comes back out to the top level"). What is still greyed is what is
   * still unbuilt: nothing, for now. (Reports, dashboards, snapshots and packs were greyed rows here until each was
   * built; they are reached from the Reports and Dashboards panels, and a snapshot from an open
   * report or dashboard — see `menuActions.test.ts`.)
   */
  {
    label: "Report",
    items: [
      // §12.1 — the reports panel: write, list and open reports over this schedule.
      { action: "panel.reports", label: "Reports…" },
      // §12.2 — the dashboards panel.
      { action: "panel.dashboards", label: "Dashboards…" },
      // §12.10 — the packs panel: write a pack, produce it, reprint what was produced.
      { action: "panel.packs", label: "Report packs…" },
      { action: null },
      { action: "output.preview", label: "Preview output…" },
      { action: "output.exportPdf", label: "Export as PDF…" },
      { action: "output.exportSvg", label: "Export as SVG…" },
      { action: null },
      { action: "output.listTemplates", label: "Output templates…" },
      {
        action: "output.duplicateTemplate",
        label: "Duplicate template…",
        prompt: { message: "Name for the copy of the output template in use:", param: "name" },
        fromState: { templateId: () => useOutputStore.getState().activeId },
      },
      { action: null },
    ],
  },
  /**
   * Tools now holds only §11. `plan.md` §7 lists Automate as a top-level menu
   * and it will be one — ⚠ since 2026-09-24 its Rules… opens the Automation panel,
   * and the other two stay greyed because they are Record's forms. One live item
   * does not yet earn a top-level menu; it comes out the same way Report did,
   * when there is more behind it.
   */
  {
    label: "Tools",
    items: [
      { action: "settings.open", label: "Settings…" },
      { action: null },
      /*
       * §13.3 — the room. ⚠ These render the registry like everything else here:
       * `collab.connect` reads the address and identity from Settings and the ROOM
       * from the programme (A16), and refuses with a REASON when either is missing,
       * so a menu item that cannot work says why rather than doing nothing.
       */
      { action: "collab.connect", label: "Connect to the room" },
      { action: "collab.disconnect", label: "Leave the room" },
      { action: null },
      /*
       * §18.2 — "there is no Settings MENU, and there must not be one". Settings
       * are one surface reached four ways; the only neighbours Tools carries are
       * the ones that SWITCH between saved bundles rather than setting anything.
       *
       * ⚠ The two shipped profiles are named here rather than generated from
       * `BUILTIN_PROFILES`, because this menu is static data on purpose (A13 —
       * it renders the registry) and File ▸ Open Recent is deliberately the ONE
       * place whose contents depend on runtime state. Two ids that cannot change
       * without a spec change are not runtime state.
       */
      {
        action: null,
        label: "Profiles",
        items: [
          { action: "workspace.profile", label: "Scheduling", params: { profile: "builtin:scheduling" } },
          { action: "workspace.profile", label: "Project management", params: { profile: "builtin:pm" } },
          { action: null },
          { action: "workspace.reset", label: "Reset to the shipped layout" },
        ],
      },
      { action: null },
      {
        action: null,
        label: "Automate",
        items: [
          // §11 — the Automation panel: rules, their sentences, order, history (2026-09-24).
          { action: "panel.automation", label: "Rules…" },
          { action: "automate.updateRequest", label: "Request an update…" },
          { action: "automate.approval", label: "Request an approval…" },
        ],
      },
    ],
  },
  {
    label: "Help",
    items: [
      { action: "app.checkForUpdates", label: "Check for Updates…" },
      { action: "help.docs", label: "Documentation…" },
      // The welcome tour, again — the first launch shows it once by itself (`tour.ts`).
      { action: "help.tour", label: "Take the tour" },
      { action: "help.shortcuts", label: "Keyboard shortcuts" },
      // ROADMAP 2.9 — the screen that CHANGES them; the item above lists them.
      { action: "keys.customize", label: "Customise keyboard shortcuts…" },
      // Sequence is open source from 0.6.4: the governing document is its licence, not an agreement.
      { action: "help.eula", label: "License…" },
      { action: "help.acknowledgements", label: "Acknowledgements…" },
      { action: "help.report", label: "Report an Issue…" },
      { action: "help.feature", label: "Request a Feature…" },
      // ⚠ THIRD, after the two private emails (decided 2026-10-10: both routes, email listed first), and only
      // while the licence module's record names a public repository (`reportItems`). The tooltip IS the
      // public warning — the module's own sentence, so the menu and the About box say the same thing.
      ...(reportItems(sequenceHost.eula).includes("github-issue")
        ? [{ action: "help.github", label: DEFAULT_REPORT_TEXT.openIssueOnGitHub, tooltip: DEFAULT_REPORT_TEXT.githubIsPublic }]
        : []),
      { action: "help.support", label: "Support Development…" },
      { action: "help.about", label: "About Amalgative Sequence" },
    ],
  },
];

/**
 * Narrow View ▸ Panels to the panels this workspace profile actually shows.
 *
 * ⚠⚠ **The rail and this menu were NOT resolved through one list, though
 * ROADMAP 3.5.8 said they were.** `ActivityBar` applies `resolveVisible(PANELS,
 * rail)`; the static tree above uses raw `PANELS`. So a profile that hid a panel
 * hid its rail icon and left its menu item — the two disagreeing about which
 * panels exist, which is the exact thing that clause claims cannot happen.
 *
 * ⚠ **It was invisible until 2026-08-11 and then became a real defect the same
 * day.** No `panel.*` action was registered, so every item rendered greyed and a
 * hidden panel looked no different from a shown one. Registering the actions made
 * the disagreement visible: a hidden panel would have drawn a live, clickable
 * item. The fix and the thing that exposed it land one commit apart.
 *
 * ⚠ Hiding is not restricting (§18.3) — everything stays reachable by name from
 * the command palette, which reads the registry and not this tree. That is why
 * narrowing the MENU is right and unregistering the ACTION would be wrong.
 */
export function withVisiblePanels(menus: Menu[], rail: Workspace["rail"]): Menu[] {
  // ⚠ `drawnRail`, so the menu lists the panels in the order the rail draws them —
  // Backups and Settings last, wherever an older stored order put them.
  const visible = drawnRail(PANELS, rail);
  return menus.map((menu) =>
    menu.label !== "View"
      ? menu
      : {
          ...menu,
          items: menu.items.map((item) =>
            item.label !== "Panels"
              ? item
              : {
                  ...item,
                  items: visible.length
                    ? visible.map((p) => ({ action: `panel.${p.id}`, label: p.label }))
                    : // ⚠ A profile may legitimately hide every panel. An empty
                      // submenu that says why beats one that looks broken — the
                      // rule Open Recent already follows below.
                      [{ action: "workspace.railPanel", label: "Every panel is hidden by this profile" }],
                },
          ),
        },
  );
}

/**
 * Drop items whose action is not registered — outside a dev build.
 *
 * ⚠⚠ **An unregistered action IS `planned`**, so this asks `stage.ts` the same
 * question the activity rail asks rather than testing the channel by hand. A
 * second literal reading of `VERSION.channel` is how one surface starts showing
 * a stranger what the other correctly hides — which is exactly the drift that
 * put this file a fortnight behind `panels.ts`.
 *
 * ⚠ A submenu whose children are ALL dropped is dropped too, and so is a
 * top-level menu left empty. Otherwise pruning turns "Export ▸" into a parent
 * that opens nothing, which is a worse answer than the greyed list it replaced.
 *
 * ⚠ Separators are kept during the walk and collapsed afterwards: pruning
 * around them leaves a menu opening or closing on a divider, or two dividers
 * with nothing between them.
 *
 * ⚠ Items with NO action (`action: null`) that carry children are containers,
 * not separators — they are judged on their children, never dropped outright.
 *
 * ⚠ The channel is a PARAMETER defaulting to the build's own. `VERSION` is a
 * generated constant, so a test that could not pass one could only ever assert
 * the channel it happened to be built at — and the half that matters most (a
 * dev build keeps every greyed item) is the half that would go unasserted.
 */
export function withBuiltOnly(menus: Menu[], channel: Channel = VERSION.channel): Menu[] {
  if (stageVisible("planned", channel)) return menus;

  const tidy = (items: Item[]): Item[] => {
    const out: Item[] = [];
    for (const item of items) {
      if (item.action === null && !item.items) {
        out.push(item); // separator — collapsed below
        continue;
      }
      if (item.items) {
        const kids = tidy(item.items);
        if (kids.some((k) => k.action !== null || k.items)) out.push({ ...item, items: kids });
        continue;
      }
      if (item.action && conductor.has(item.action)) out.push(item);
    }
    // Collapse runs of separators, and strip a leading or trailing one.
    const collapsed = out.filter(
      (it, i) =>
        !(it.action === null && !it.items) ||
        (i > 0 && i < out.length - 1 && !(out[i - 1]!.action === null && !out[i - 1]!.items)),
    );
    while (collapsed.length && collapsed[0]!.action === null && !collapsed[0]!.items) collapsed.shift();
    while (
      collapsed.length &&
      collapsed[collapsed.length - 1]!.action === null &&
      !collapsed[collapsed.length - 1]!.items
    )
      collapsed.pop();
    return collapsed;
  };

  return menus
    .map((menu) => ({ ...menu, items: tidy(menu.items) }))
    .filter((menu) => menu.items.length > 0);
}

/**
 * Splice the live recent-files list into File ▸ Open Recent.
 *
 * The menu is otherwise static data, which is the point (A13: it renders the
 * registry). This is the one place a menu's CONTENTS depend on runtime state, so
 * it is a transform over the static tree rather than making every menu dynamic.
 */
/**
 * The menu tree AS RENDERED — every filter applied, in order.
 *
 * ## ⛔⛔ EXTRACTED SO THE macOS SYSTEM BAR CANNOT DRIFT FROM THE IN-WINDOW ONE
 *
 * This expression used to live inline in the component, which was correct while the menu bar was
 * the only renderer. The macOS build adds a SECOND renderer — `ui/nativeMenu.ts` serialises this
 * tree and Rust draws it in the system bar — and a second renderer computing its own tree is the
 * two-copies defect this family keeps paying for. (Redline's case: `toolList.ts`'s `key:` against
 * the Viewport keymap, where Stamp advertised a shortcut that did nothing.)
 *
 * ▶ So there is ONE function and both renderers call it. The system bar hides exactly what the
 * in-window bar hides, including §18.3's *"a hidden panel hides its menu too"*, because the hiding
 * happens here rather than in either renderer.
 *
 * ⚠ Order matters and is not arbitrary: recent files are substituted first (they are DATA, and the
 * later filters must be able to see them), then unbuilt panels are dropped, then dev-only items,
 * then whole menus a workspace profile hides.
 * ⚠ An unknown label stays VISIBLE — `menuIdFor` returning undefined means the list has drifted,
 * and hiding it would make the drift invisible. That rule is the component's and is preserved here.
 */
export function visibleMenuTree(
  recent: { path: string; name: string }[],
  rail: Workspace["rail"],
  menuVis: Workspace["menus"],
): Menu[] {
  const visibleIds = new Set(resolveVisibleMenus(menuVis, rail.hidden).map((m) => m.id));
  return withBuiltOnly(withVisiblePanels(withRecentFiles(MENUS, recent), rail)).filter((m) => {
    const id = menuIdFor(m.label);
    return id === undefined || visibleIds.has(id);
  });
}

function withRecentFiles(menus: Menu[], recent: { path: string; name: string }[]): Menu[] {
  return menus.map((menu) =>
    menu.label !== "File"
      ? menu
      : {
          ...menu,
          items: menu.items.map((item) =>
            item.label !== "Open Recent"
              ? item
              : {
                  ...item,
                  items: recent.length
                    ? recent.map((r) => ({
                        action: "file.openRecent",
                        label: r.name,
                        // The path travels WITH the item — one action, one
                        // argument per entry.
                        params: { path: r.path },
                        // And the path is the hover text, because two jobs
                        // called "Programme.ammg" is the normal case.
                        tooltip: r.path,
                      }))
                    : // An empty submenu that says why beats one that looks broken.
                      [{ action: "file.listRecent", label: "Nothing opened yet" }],
                },
          ),
        },
  );
}

/**
 * ⚠ The three Help actions that have a WINDOW as well as a result. The conductor
 * action returns the data — so an agent asking "what build is this" gets an
 * answer with nothing opening — and this map is what additionally raises the
 * dialog when the request came from a human clicking a menu.
 */
const HELP_DIALOG: Record<string, HelpDialogKind> = {
  "help.eula": "eula",
  "help.acknowledgements": "acknowledgements",
  "help.about": "about",
};

/**
 * Each top-level menu's underlined letter (`Alt`+letter opens it), by label.
 * ⚠ From the FULL `MENUS` list, never the visible one — see `assignMnemonics`: hiding Rules with a
 * profile must not hand its letter to Report.
 */
const MNEMONIC_AT: ReadonlyMap<string, number> = (() => {
  const at = assignMnemonics(MENUS.map((m) => m.label));
  return new Map(MENUS.map((m, i) => [m.label, at[i]]));
})();

/**
 * Can this row be chosen? ONE rule for the mouse, the keyboard and the drawing: a leaf is live when
 * its action is available; a submenu parent is live when anything inside it is built — otherwise
 * "Export ▸" would open onto a list of greyed entries.
 */
function itemLive(item: Item, enabled: (item: Item) => boolean): boolean {
  if (item.items?.length) return item.items.some((c) => c.action !== null && conductor.has(c.action));
  return enabled(item);
}

/** The menu tree as the keyboard model sees it — labels, liveness and nesting, nothing else. */
function toNavItem(item: Item, enabled: (item: Item) => boolean): NavItem {
  if (item.action === null && !item.items) return { label: "", separator: true, enabled: false };
  return {
    label: item.label ?? item.action ?? "",
    enabled: itemLive(item, enabled),
    items: item.items?.length ? item.items.map((c) => toNavItem(c, enabled)) : undefined,
  };
}

/** The real `Item` at a keyboard path — what Enter runs. */
function itemAtPath(menus: Menu[], title: number, path: number[]): Item | undefined {
  let items = menus[title]?.items ?? [];
  let item: Item | undefined;
  for (const i of path) {
    item = items[i];
    items = item?.items ?? [];
  }
  return item;
}

/** A label with its mnemonic underlined — drawn only while the bar is in keyboard use or `Alt` is held. */
function titleText(label: string, show: boolean) {
  const at = MNEMONIC_AT.get(label) ?? -1;
  if (!show || at < 0) return label;
  return (
    <>
      {label.slice(0, at)}
      <u>{label[at]}</u>
      {label.slice(at + 1)}
    </>
  );
}

export function MenuBar({ onResult }: { onResult?: (title: string, result: unknown, action: string) => void }) {
  /**
   * Which title is active and which levels are open below it — `menuNav.ts`. ONE state for the
   * mouse and the keyboard, so a menu opened by a click can be walked with the arrows and a submenu
   * reached by the arrows is the same submenu hovering opens.
   */
  const [nav, setNav] = useState<MenuNav>(IDLE);
  /** Bumped by every KEYBOARD move, so focus follows the keyboard and never the pointer. */
  const [focusReq, setFocusReq] = useState(0);
  /** `Alt` is held: the titles show their underlined letters while it is. */
  const [altHeld, setAltHeld] = useState(false);
  const openTitle = nav.path.length ? nav.title : -1;
  const [helpDialog, setHelpDialog] = useState<HelpDialogKind | null>(null);
  /**
   * §4.1's calendar editor.
   *
   * ⚠ A DIALOG and not a prompt, and the reason is a guard rather than taste:
   * `schedule.setCalendar` takes `workdays` as an ARRAY, and
   * `common/promptParam`'s `isGatherable` refuses an array — a single text box
   * cannot honestly collect one. `promptParam.test.ts` walks every prompt item
   * in this file against the real schemas, so wiring this as a prompt would
   * have failed rather than shipped a menu item that dispatches nothing.
   */
  const [calendarOpen, setCalendarOpen] = useState(false);
  // §2.1's add-a-column dialog is mounted once in App.tsx (`ColumnDialogHost`) — the grid and the toolbar open it too.
  /** §5.1's baseline picker — which action it answers, and the item label its result is reported under. */
  const [baselinePick, setBaselinePick] = useState<{ action: BaselinePickAction; label: string } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  /**
   * What had focus when a menu title was pressed — given back when the item has run. ⚠ Without it
   * a chosen item unmounted with its menu and left focus on <body>, where no shortcut reaches: found
   * checking View ▸ Toolbar beside the toolbar's own focus defect (`focusReturn.ts`).
   */
  const returnTo = useRef<HTMLElement | null>(null);
  /*
   * Subscribing keeps enablement live — Undo greys out when there is nothing to undo, rather than
   * lying until you click it. ⚠ Clear sort, Clear grouping, Clear all filters, the collapse levels and
   * the baseline pickers grey when they would change nothing (`model/nothingToDo.ts` — the rule the
   * actions themselves report by), so the view is subscribed too. ⚠ ONE hook, shared with the app
   * toolbar (`useAvailability.ts`), so the two cannot grey by different subscriptions.
   */
  const availability = useAvailability();
  /** Why this item is greyed right now, or null — the greyed item's hover text, the toolbar's too. */
  const idleWhy = (item: Item): string | null => greyedWhy(item.action, item.params, availability);
  // ROADMAP 2.10. Subscribed, so opening a file updates the submenu without a
  // remount — a "recent" list that is one file behind is worse than none.
  const recent = useRecentFilesStore((s) => s.recent);
  /**
   * D11 — a workspace profile may hide a top-level menu.
   *
   * ⚠ It hides the MENU, never the capability. Every action behind a hidden
   * menu stays dispatchable from the command palette, its keybinding and the
   * registry, because invariant 9 is about what exists rather than what is on
   * screen — and a layout that could remove capabilities would be a permission
   * wearing a layout's clothes (invariant 6 puts those on the server).
   *
   * ⚠ Matched by ID, resolved through `MENU_IDS` by label once. A menu with no
   * id in that list is left VISIBLE rather than dropped: an unknown menu is a
   * list that has drifted, and hiding it would make the drift invisible.
   */
  const menuVis = useWorkspaceStore((s) => s.workspace.menus);
  // ⚠ The rail's own hidden/order list — the same one `ActivityBar` resolves
  // through, so the two surfaces finally agree about which panels exist.
  const rail = useWorkspaceStore((s) => s.workspace.rail);
  /**
   * ⚠ §18.3's "a hidden panel hides its menu too" comes from
   * `resolveVisibleMenus`, NOT from a second filter here — `workspace.menu`
   * reports through the same function, so an agent and a person cannot come to
   * disagree about which menus exist.
   *
   * ⚠ An unknown label is still left VISIBLE, for the reason the note above
   * gives: a menu with no id in `MENU_IDS` is a list that has drifted, and
   * hiding it would make the drift invisible.
   */
  const menus = visibleMenuTree(recent, rail, menuVis);

  /*
   * ## ⚠ THE macOS SYSTEM BAR GETS THE SAME TREE, EVERY TIME IT CHANGES
   *
   * Not once at startup: a workspace profile can hide a menu and the recent-files list changes as
   * files are opened, so a bar built once would be right until the first time anybody did anything.
   * ⚠ `menus` is recomputed each render, so the effect is keyed on a STABLE SERIALISATION of it
   * rather than the array identity — otherwise this would call the shell on every keystroke.
   * ⚠ No cleanup: the menu is replaced wholesale on the next change and there is nothing to undo.
   */
  /*
   * ⚠ A REF, because the echo listener is registered ONCE and would otherwise close over the menu
   * tree as it was at mount. The tree changes — recent files, a hidden menu — and a stale closure
   * would resolve a native id against the wrong shape and fire the wrong command.
   */
  const nativeMenuBar = useNativeMenuBar();
  const menusRef = useRef(menus);
  menusRef.current = menus;
  const nativeTree = wantsNativeMenu() ? JSON.stringify(toNative(menus)) : "";
  useEffect(() => {
    if (!nativeTree) return;
    void setNativeMenu(menus);
    // ⚠ `menus` deliberately absent from the deps: `nativeTree` IS its content, and including the
    // array would defeat the memo it exists to provide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeTree]);



  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setNav(IDLE);
    };
    window.addEventListener("mousedown", away);
    return () => window.removeEventListener("mousedown", away);
  }, []);

  const runItem = useCallback(
    async (item: Item) => {
      if (!item.action || !conductor.has(item.action)) return;
      const dialog = HELP_DIALOG[item.action];
      if (dialog) setHelpDialog(dialog);
      // §4.1's calendar is edited in a dialog rather than dispatched; the action
      // exists for an agent (invariant 9) and takes the same shape.
      /**
       * ⚠⚠ Opens the editor INSTEAD of dispatching, which `HELP_DIALOG` above
       * does not — those dispatch and raise a dialog as well. §4.1's calendar
       * cannot be gathered from a prompt (an array of weekdays and a list of
       * dated exceptions), so the menu's job here is to open the surface that
       * can collect it. The action stays registered and takes the same shape,
       * so an agent has the identical reach (invariant 9).
       */
      // An item whose action needs a dialog or a panel opens it instead of dispatching — `openMenuSurface`.
      const opened = await openMenuSurface(item, {
        calendar: () => setCalendarOpen(true),
        baseline: (action, label) => setBaselinePick({ action, label }),
        panel: async (panel, label) => {
          const r = await conductor.dispatch(`panel.${panel}`, {});
          onResult?.(label, r.ok ? r.result : { error: r.error }, `panel.${panel}`);
        },
      });
      if (opened) return;
      /**
       * ⚠⚠ **`params` is a BASE that `file`/`prompt` merge into — it was an
       * `else if` chain, so an item carrying both silently dropped the gathered
       * value.** Nothing combined them until §4.5's constraints, where six items
       * need a FIXED type and a TYPED date: `{ type: "mustStartOn" }` from the
       * item, the date from the person. Under the old chain those six dispatched
       * with no date at all and the action refused them — a menu item that opens
       * a prompt, takes an answer and then reports the answer missing.
       *
       * ⚠ The gathered value wins on a key collision, deliberately: the item's
       * params are a default and the person at the keyboard is the later, more
       * specific word.
       */
      let params: Record<string, unknown> = { ...(item.params ?? {}) };
      for (const [key, read] of Object.entries(item.fromState ?? {})) params[key] = read();

      if (item.file) {
        const text = await readFile(item.file.accept, item.file.binary);
        if (text === null) return;
        params = { ...params, [item.file.param]: text };
      } else if (item.prompt) {
        const value = window.prompt(item.prompt.message, item.prompt.initial ?? "");
        if (value === null) return;
        /**
         * ⚠⚠ **COERCED to whatever the action's schema says.** This passed the
         * raw string, and every prompt in this file happened to feed a
         * `z.string()` param — a search term, a column, a date, a name — so it
         * worked by coincidence until §4.3's critical threshold became the first
         * NUMERIC one. The item opened its prompt, took "12", dispatched a
         * string to `z.number()` and the action refused it. `CommandPalette`
         * had been coercing from the same schemas all along; the two now share
         * one function so they cannot drift apart again.
         */
        const schema = conductor.manifest().find((t) => t.name === item.action)?.inputSchema as
          | SchemaShape
          | undefined;
        params = { ...params, [item.prompt.param]: coerceParam(schema, item.prompt.param, value) };
      }

      // §3.1 — a guarded action needs a person's consent, and the menu bar IS a
      // person at a keyboard. ⚠ This used to dispatch with no context at all,
      // which was harmless only because no action carried a guard yet.
      const guard = conductor.list().find((a) => a.name === item.action)?.guard ?? "none";
      const consent = askConsent(guard, item.label ?? item.action);
      if (consent === null) return;

      const result = await conductor.dispatch(item.action, params, consent ? { consent } : undefined);
      // ⚠ The ACTION travels with the result so `ui/resultSentence.ts` can describe it for a
      // person; a failure is wrapped as `{ error }` so it reads as an error, not a remark.
      onResult?.(item.label ?? item.action, result.ok ? result.result : { error: result.error }, item.action);
    },
    [onResult],
  );

  const run = useCallback(
    async (item: Item) => {
      setNav(IDLE);
      // ⚠ In a `finally`, so a cancelled prompt, a declined consent and a dialog-opening item all
      // give it back too. `giveFocusBack` leaves alone focus that something the item opened took.
      try {
        await runItem(item);
      } finally {
        // ⚠ A Help dialog is rendered INSIDE the bar's element, so "in the bar" alone read focus the
        // dialog had just taken as stranded chrome and sent it to the grid behind the dialog. A
        // modal's focus is the modal's (2026-10-07, `tools/probes/a11y-keyboard.steps.mjs`).
        giveFocusBack(returnTo.current, (el) => !!barRef.current?.contains(el) && !el.closest('[aria-modal="true"]'));
      }
    },
    [runItem],
  );

  /*
   * The echo: Rust sends back the id of whatever was chosen, and the frontend dispatches it — the
   * same `run()` the in-window bar uses, so a native click and a mouse click are one code path.
   */
  useEffect(() => {
    if (!wantsNativeMenu() || !hasTauri()) return;
    let dispose: (() => void) | undefined;
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      dispose = await listen<string>("native-menu", (e) => nativeEcho(menusRef.current, e.payload, run));
    })();
    return () => dispose?.();
  }, [run]);

  const enabled = (item: Item): boolean => {
    // ⚠ ONE rule, shared with the app toolbar (ROADMAP 3.5.3) — `actionAvailability.ts`.
    // The toolbar greys "exactly when the menu does", and a second copy would not.
    if (!actionAvailable(item.action, (a) => conductor.has(a), availability.state)) return false;
    // ⚠ Greyed when it would change nothing — and the hover says why (`MenuItem`'s `why`).
    if (idleWhy(item)) return false;
    /**
     * ⚠⚠ A `file.save && !hasTauri()` branch stood here returning **`true`** —
     * the same value as the fallthrough below, so it changed nothing. Deleted
     * 2026-08-13. ✅ Confirmed by driving the web build: Save renders
     * `aria-disabled="false"` at full opacity, exactly as it does without the
     * line, and only `Print / plot…` is greyed.
     *
     * ⚠ It reads as an abandoned `return false` — "Save is not available on the
     * web surface". **Deleting it is behaviour-preserving; writing `false` would
     * NOT be**, and that is a product decision rather than a tidy-up:
     * `platform/file.ts` implements a deliberate web save (it hands the browser a
     * `.ammg.json` download and treats the filename as the document's identity
     * from then on), so greying the item would contradict a built feature.
     * **The question is recorded rather than answered — see `keymap.md`.**
     */
    return true;
  };

  /*
   * ## Keyboard navigation — `menuNav.ts` holds every rule; this wires keys to it.
   */
  const menubarRef = useRef<HTMLDivElement>(null);
  const inBar = useCallback((el: Element) => !!barRef.current?.contains(el), []);
  const navMenus: NavMenu[] = menus.map((m) => {
    const at = MNEMONIC_AT.get(m.label) ?? -1;
    return { label: m.label, mnemonic: at >= 0 ? m.label[at].toLowerCase() : undefined, items: m.items.map((i) => toNavItem(i, enabled)) };
  });
  /*
   * ⚠ REFS, because the window listener below is registered ONCE and would otherwise close over the
   * state as it was at mount — the same trap `menusRef` exists for.
   */
  const navRef = useRef(nav);
  navRef.current = nav;
  const navMenusRef = useRef(navMenus);
  navMenusRef.current = navMenus;

  /** Move by keyboard: the new state, and focus follows it. */
  const go = useCallback((next: MenuNav) => {
    setNav(next);
    setFocusReq((n) => n + 1);
  }, []);

  /** Into the bar from outside it — `F10`, `Alt`, `Alt`+letter. Remembers where focus was. */
  const enterBar = useCallback(
    (next: MenuNav) => {
      if (navRef.current.title < 0) returnTo.current = focusWorthRemembering(inBar);
      go(next);
    },
    [go, inBar],
  );

  /** Out of the bar by `Esc` (or `F10`/`Alt` again): focus goes back where it was. */
  const leaveBar = useCallback(() => {
    setNav(IDLE);
    giveFocusBack(returnTo.current, inBar);
  }, [inBar]);

  useLayoutEffect(() => {
    if (focusReq === 0) return;
    const target = focusTarget(navRef.current);
    if (!target) return;
    const sel = target.item ? `[data-menu-item="${target.title}:${target.item.join(".")}"]` : `[data-menu-title="${target.title}"]`;
    const el = menubarRef.current?.querySelector<HTMLElement>(sel);
    if (el && document.activeElement !== el) el.focus();
  }, [focusReq]);

  const onBarKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // Chords are the registry's: `Alt`+letter is answered by the window listener below, and
    // `Ctrl`/`Cmd` chords (Save, Undo…) keep working with a menu open.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    let cur = navRef.current;
    if (cur.title < 0) {
      // Reached by `Tab` (the roving title is in the tab order) or left focused by a click: the
      // focused title is the active one.
      const t = (e.target as Element).closest?.("[data-menu-title]")?.getAttribute("data-menu-title");
      if (t === null || t === undefined) return;
      cur = { title: Number(t), path: [] };
    }
    const r = menuKey(navMenusRef.current, cur, e.key);
    if (r.handled) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (r.effect?.kind === "run") {
      const item = itemAtPath(menus, r.effect.title, r.effect.path);
      setNav(IDLE);
      // ⚠ The SAME `run` a click calls — so a key dispatches exactly what the mouse does.
      if (item) void run(item);
      return;
    }
    if (r.effect?.kind === "exit") {
      if (r.effect.restore) return leaveBar();
      // `Tab`: put focus on the roving title first so the browser's own Tab moves on from the bar
      // rather than from a row that is about to unmount (which would start again at the top).
      menubarRef.current?.querySelector<HTMLElement>(`[data-menu-title="${cur.title}"]`)?.focus();
      setNav(IDLE);
      return;
    }
    if (r.handled) go(r.nav);
  };

  /*
   * `F10`, a bare `Alt`, and `Alt`+letter — answered from ANYWHERE in the window, which is why this
   * is a window listener rather than the bar's own `onKeyDown`.
   *
   * ⚠ CAPTURE phase, because a bare `Alt` is recognised by what did NOT happen between its press
   * and its release: `Alt`+`←` collapses a row in the grid, and if the grid stopped that keystroke
   * before it reached a bubble listener, this would never see it and would take the release as a
   * bare `Alt` — the menu bar grabbing focus after every collapse. Pointer presses (an `Alt`-drag of
   * the fill handle) and the window losing focus (`Alt`+`Tab`) disarm it too.
   *
   * ⚠ A chord the registry binds wins — `F10` is free in the shipped keymap and a person may give it
   * a meaning (`reserved.ts` does not refuse F-keys); `Alt`+letter likewise.
   * ⚠ Nothing here fires while a modal dialog is open — the menus are behind it.
   * ⚠ Not on macOS for `Alt`: Option is how a Mac types `é` and `ƒ`, and a Mac's menus are in the
   * system bar on the desktop build anyway. `F10` still works there.
   */
  useEffect(() => {
    if (nativeMenuBar) return;
    const mac = detectPlatform().mac;
    const alt = bareAltTracker(mac);
    const blocked = () => !!document.querySelector('[aria-modal="true"]');
    const bound = (e: KeyboardEvent) => {
      const editing = useSheetStore.getState().editing;
      const desktop = isDesktopSurface();
      return !!(
        commandFor(e, { app: true, grid: true, timeline: false, editing, desktop }) ??
        commandFor(e, { app: true, grid: false, timeline: true, editing, desktop })
      );
    };
    const toggle = () => (navRef.current.title >= 0 ? leaveBar() : enterBar({ title: 0, path: [] }));
    const down = (e: KeyboardEvent) => {
      if (alt.down(e)) return setAltHeld(true);
      if (e.key === "Alt" || e.defaultPrevented) return;
      const chord = barChord(e, mac);
      if (!chord || blocked() || bound(e)) return;
      const m = chord.kind === "mnemonic" ? mnemonicIndex(navMenusRef.current, chord.letter) : -1;
      if (chord.kind === "mnemonic" && m < 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (chord.kind === "toggle") toggle();
      else enterBar(openMenu(navMenusRef.current, m, 1));
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltHeld(false);
      if (!alt.up(e) || blocked()) return;
      // ⚠ Firefox and Chromium on Windows show their own menu on a bare `Alt` release.
      e.preventDefault();
      toggle();
    };
    const disarm = () => {
      alt.disarm();
      setAltHeld(false);
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("pointerdown", disarm, true);
    window.addEventListener("wheel", disarm, true);
    window.addEventListener("blur", disarm);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("pointerdown", disarm, true);
      window.removeEventListener("wheel", disarm, true);
      window.removeEventListener("blur", disarm);
    };
  }, [nativeMenuBar, enterBar, leaveBar]);

  const showMnemonics = altHeld || nav.title >= 0;
  /** The roving tab stop: the active title, else the first — one stop for the whole bar. */
  const tabStop = nav.title >= 0 ? nav.title : 0;
  const mac = detectPlatform().mac;

  return (
    <div ref={barRef} style={{ display: "flex", alignItems: "center", position: "relative" }}>
      {/* `returnFocus`: the menu row that opened it has unmounted by the time it closes, so the
          keyboard goes home to the grid — what `useModalFocus` does for every other modal here.
          ⚠⚠ PORTALLED to <body>, as `common/Dialog` is (2026-10-07). Mounted here it sat inside
          `.menubar` — a stacking context at 50 on Windows and Linux — so its own 9999 never reached
          the root, and the notices at 70–80 (a drag's notice with Undo, Copy formatting's armed
          notice, the automation question) were drawn OVER the About box. Driven:
          `tools/probes/a11y-help-over-dialog.steps.mjs`; held by `theme/popupStacking.test.ts`. */}
      {helpDialog &&
        createPortal(
          <HelpDialog
            kind={helpDialog}
            host={sequenceHost}
            onClose={() => setHelpDialog(null)}
            returnFocus={() => document.querySelector<HTMLElement>(".grid-root")}
          />,
          document.body,
        )}
      {calendarOpen && <CalendarDialog onClose={() => setCalendarOpen(false)} />}
      {baselinePick && (
        <BaselinePickerDialog action={baselinePick.action} label={baselinePick.label} onClose={() => setBaselinePick(null)} onResult={onResult} />
      )}
      {/*
        ## ⛔⛔ ON macOS THESE TITLES ARE NOT DRAWN — the same tree is in the system bar
        Found on the first build with the native bar: macOS showed two menu bars.
        ⚠⚠ The gate is whether the native bar is INSTALLED, not whether this is a Mac. If
        `set_app_menu` fails, these titles stay and the application still has menus — a
        platform-only condition would leave a failed macOS build with none at all, which is worse
        than two bars. Redline caught that; the first version here had it wrong.
        ⚠ The ROW is kept, not hidden: the theme and profile pickers live in it and macOS has
        nowhere else to put them — `render/Toolbar` is the next row down and `architecture.test.ts`
        gives `render` no `ui`.
      */}
      {/*
        ⚠ `role="menubar"` is on THIS div and not on `barRef`: the dialogs above are children of
        `barRef`, and a menubar's key handler around them would eat the arrows typed into the
        calendar editor. It is also what the `Esc` ladder asks (`escLadder.ts`).
      */}
      {!nativeMenuBar && (
        <div
          ref={menubarRef}
          role="menubar"
          aria-label="Menu bar"
          style={{ display: "flex", alignItems: "center" }}
          onKeyDown={onBarKeyDown}
          onFocus={(e) => {
            // Reached by `Tab` from outside: remember where from, so `Esc` can go back there. (`F10`,
            // `Alt` and a click have already remembered it, and the bar is active by now for them.)
            const from = e.relatedTarget;
            if (navRef.current.title < 0 && from instanceof HTMLElement && !inBar(from)) returnTo.current = from;
          }}
          // ⚠ A focused button's own Space activation fires on key UP; the keydown already ran the row.
          onKeyUp={(e) => e.key === " " && e.preventDefault()}
          onBlur={(e) => {
            // Focus went to another control (Tab, or something took it): the bar is not in use. ⚠ Not on
            // a null `relatedTarget` — a row unmounting under focus reports that, and so does a click on
            // a menu's padding; the outside-click listener above answers for clicks.
            const to = e.relatedTarget as Node | null;
            if (to && !menubarRef.current?.contains(to)) setNav(IDLE);
          }}
        >
          {menus.map((menu, ti) => (
            <div key={menu.label} role="none" style={{ position: "relative" }}>
              <button
                role="menuitem"
                data-menu-title={ti}
                tabIndex={ti === tabStop ? 0 : -1}
                aria-haspopup="menu"
                aria-expanded={openTitle === ti}
                aria-keyshortcuts={!mac && (MNEMONIC_AT.get(menu.label) ?? -1) >= 0 ? `Alt+${menu.label[MNEMONIC_AT.get(menu.label)!].toUpperCase()}` : undefined}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  if (nav.title < 0) returnTo.current = focusWorthRemembering(inBar);
                  setNav(openTitle === ti ? IDLE : { title: ti, path: [-1] });
                }}
                onMouseEnter={() => openTitle >= 0 && openTitle !== ti && setNav({ title: ti, path: [-1] })}
                style={{
                  background: openTitle === ti ? "var(--bg-elev)" : "transparent",
                  border: 0,
                  color: "var(--text)",
                  cursor: "pointer",
                  font: "inherit",
                  fontSize: 12,
                  padding: "4px 9px",
                  borderRadius: 3,
                }}
              >
                {titleText(menu.label, showMnemonics)}
              </button>
              {openTitle === ti && (
                <div
                  role="menu"
                  aria-label={menu.label}
                  style={{
                    position: "absolute",
                    top: "100%",
                    left: 0,
                    zIndex: 50,
                    minWidth: 250,
                    padding: "4px 0",
                    background: "var(--bg-panel)",
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
                  }}
                >
                  {menu.items.map((item, i) => (
                    <MenuItem key={i} item={item} title={ti} path={[i]} nav={nav} setNav={setNav} run={run} enabled={enabled} why={idleWhy} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * One item, which may be a separator, a leaf, or a submenu.
 *
 * A submenu opens on hover (or `→`/`Enter` from the keyboard) and stays anchored to its parent row.
 * A parent whose children are ALL unbuilt is itself disabled — otherwise "Export ▸" invites a
 * click that opens a list of nine greyed entries, which is a worse answer than
 * greying the parent and letting the hover text say why.
 *
 * ⚠ Whether this row is active and whether its submenu is open are READ from the bar's `nav`, not
 * kept here: the keyboard has to be able to open the same submenu the pointer does.
 */
function MenuItem({
  item,
  title,
  path,
  nav,
  setNav,
  run,
  enabled,
  why,
}: {
  item: Item;
  title: number;
  /** Row indices from the dropdown down to this row. */
  path: number[];
  nav: MenuNav;
  setNav: (update: (n: MenuNav) => MenuNav) => void;
  run: (item: Item) => void | Promise<void>;
  enabled: (item: Item) => boolean;
  /** Why a registered item would change nothing right now — its hover text while it is greyed. */
  why: (item: Item) => string | null;
}) {
  if (item.action === null && !item.items) {
    return <div role="separator" style={{ height: 1, background: "var(--border)", margin: "4px 0" }} />;
  }

  const depth = path.length - 1;
  const index = path[depth];
  const hasChildren = Boolean(item.items?.length);
  const live = itemLive(item, enabled);
  // ⚠ Ancestors need no check: this row is only rendered while every level above it is open.
  const active = nav.path[depth] === index;
  const openSub = hasChildren && live && active && nav.path.length > depth + 1;

  // ⚠ The REASON first: a greyed Clear sort that hovers "Return to the sheet's own row order"
  // describes what it would do, not why it will not.
  const description =
    (!live && !hasChildren ? why(item) : null) ??
    item.tooltip ??
    (item.action && conductor.has(item.action)
      ? // ⚠ `summary` — a tooltip is read by a person. `description` is the
        // agent's text and carries the notation this repo spent two days
        // removing from surfaces people look at.
        conductor.list().find((a) => a.name === item.action)?.summary
      : hasChildren
        ? live
          ? undefined
          : "Nothing in here is built yet"
        : "Not built yet");

  const row = (
    <div
      role="none"
      style={{ position: "relative" }}
      onMouseEnter={() => setNav((n) => hoverItem(n, depth, index, toNavItem(item, enabled)))}
      onMouseLeave={() => setNav((n) => leaveItem(n, depth, index))}
    >
      <button
        role="menuitem"
        // ⚠ Never in the tab order: the bar is ONE tab stop, and the arrows move within it.
        tabIndex={-1}
        data-menu-item={`${title}:${path.join(".")}`}
        aria-haspopup={hasChildren ? "menu" : undefined}
        aria-expanded={hasChildren ? openSub : undefined}
        // See ActivityBar: `disabled` would suppress the hover that explains WHY
        // it is disabled, which is the one thing a greyed item needs to say.
        aria-disabled={!live}
        onClick={() => live && !hasChildren && void run(item)}
        style={{
          display: "flex",
          width: "100%",
          alignItems: "center",
          gap: 16,
          background: active && live ? "var(--bg-elev)" : "transparent",
          border: 0,
          color: live ? "var(--text)" : "var(--text-dim)",
          cursor: live ? "pointer" : "default",
          font: "inherit",
          fontSize: 12,
          opacity: live ? 1 : 0.45,
          padding: "4px 12px",
          textAlign: "left",
        }}
      >
        <span style={{ flex: 1 }}>{item.label ?? item.action}</span>
        {/*
          ⚠ **The registry decides, and silence is the honest fallback.**
          `item.shortcut` is a hand-written string from `keymap.md`; several of
          them named keys nothing was listening for (⌘1 for Grid, ⌘H for find),
          so the menu was teaching people chords that do nothing. Showing the
          registry's answer means a rebind moves the label too, and showing
          NOTHING when there is no binding means the menu never lies. The
          specified-but-unwired ones are not lost — Help → Keyboard shortcuts
          lists them with the reason, from `defaults.ts` UNWIRED.
        */}
        {/*
          ⚠ `item.params` is passed, not just the action name. *Collapse to
          level* is ONE action at five levels and `keymap.md` binds nine of them;
          asking by name alone would print `Ctrl+Alt+1` beside every one of them
          and beside *Expand all*. It also keeps *Insert ▸ Row* on `Ctrl+Enter`
          rather than picking up `Ctrl+Shift+=`, which inserts above.
        */}
        {item.action && shortcutLabel(item.action, item.params) && (
          <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
            {shortcutLabel(item.action, item.params)}
          </span>
        )}
        {hasChildren && <span style={{ color: "var(--text-dim)", fontSize: 10 }}>▸</span>}
      </button>
      {openSub && (
        <div
          role="menu"
          aria-label={item.label ?? item.action ?? undefined}
          style={{
            position: "absolute",
            top: -4,
            left: "100%",
            zIndex: 60,
            minWidth: 210,
            padding: "4px 0",
            background: "var(--bg-panel)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
          }}
        >
          {item.items!.map((child, i) => (
            <MenuItem key={i} item={child} title={title} path={[...path, i]} nav={nav} setNav={setNav} run={run} enabled={enabled} why={why} />
          ))}
        </div>
      )}
    </div>
  );

  // An action's own description is the tooltip — so what a menu item does is
  // documented in exactly one place (the registry), and a disabled item explains
  // itself rather than just looking broken.
  return description ? (
    <Tooltip content={description} placement="right" delay={450}>
      {row}
    </Tooltip>
  ) : (
    row
  );
}

/**
 * A file picker that resolves to text, or to base64 for a binary format, or to
 * null if cancelled.
 *
 * ⚠ `binary` exists because `File.text()` decodes UTF-8 and a `.xlsx` is a ZIP.
 * See the `file` descriptor above.
 */
function readFile(accept: string, binary = false): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (!binary) return resolve(await file.text());
      const bytes = new Uint8Array(await file.arrayBuffer());
      // ⚠ Chunked: `String.fromCharCode(...bytes)` on a multi-megabyte workbook
      // overflows the argument limit and throws, which would read as a corrupt
      // file rather than as our own bug.
      let s = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      resolve(btoa(s));
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}
