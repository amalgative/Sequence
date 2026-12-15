/**
 * The shipped default bindings — the machine-readable form of `keymap.md`.
 *
 * ⚠ **`keymap.md` is the authority and this file is its transcription**, not
 * the other way round. The doc hierarchy is `plan.md` → `spec.md` → `keymap.md`,
 * and a binding changed here without changing there puts the product and its own
 * canonical keymap into silent disagreement. `defaults.test.ts` asserts the two
 * agree on every chord it can check.
 *
 * ## What is here and what is not
 *
 * Only what `keymap.md` marks Phase 1–2 **and** has something to dispatch to.
 * A binding for a feature that does not exist would be worse than no binding: a
 * key that swallows the keystroke and does nothing reads as a broken app, and
 * `keymap.md`'s own Phase column exists precisely to keep "specified" and
 * "wired" distinguishable. Rows deliberately absent are listed at the bottom.
 *
 * ## Contexts
 *
 * `grid` — a grid cell is selected and focus is inside the grid.
 * `editing` — a cell editor is open.
 * `app` — anywhere the app has focus and no text field is taking the keystroke.
 *
 * ⚠ Almost everything is `grid && !editing`. The exceptions are the file and
 * edit chords, which must work with the Gantt or a panel focused too.
 */

import type { Binding } from "./registry";

/**
 * §6.8's collapse levels, as ONE list — the depths a programme may be folded to,
 * read by BOTH doors that offer them.
 *
 * ⚠⚠ **The two doors disagreed for two days and each was internally consistent.**
 * `keymap.md` line 148 binds `Ctrl`/`Cmd`+`Alt`+`1`…`9` and the bindings below
 * generated all nine; `MenuBar.tsx` generated FIVE, inherited from the era when
 * this family was five phantom `view.collapseToLevel1`…`5` actions that were
 * never registered. **Nobody ever chose five** — it was the length of a list of
 * names that did not exist, and it outlived them by a rewrite. Levels 6 to 9 had
 * a chord and no menu item.
 *
 * ⚠⚠ **It lives HERE and not in `model/` because `plan.md` §5 says `keys`
 * depends on nothing** — and `src/architecture.test.ts` enforces that now. The
 * obvious home is beside `collapsedForLevel` in `model/row.ts`; importing it
 * from there would mean widening `keys: []`, and that table may shrink and never
 * grow. `ui → keys` is already allowed, so the menu reaches it from here.
 *
 * ⚠ Nine is not a claim about how deep a programme goes. A level deeper than the
 * outline collapses nothing, which is a better answer than a missing key: the
 * reader learns their programme is shallow rather than that the product is.
 */
export const COLLAPSE_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export const DEFAULT_BINDINGS: Binding[] = [
  // ---- File (keymap.md "Clipboard and fill" + the File menu) ----
  { key: "Mod+S", command: "file.save", when: "app", title: "Save" },
  { key: "Mod+Shift+S", command: "file.saveAs", when: "app", title: "Save as…" },
  { key: "Mod+O", command: "file.open", when: "app", title: "Open…" },
  /**
   * ⚠⚠ **`desktop`, and it is the whole point of this binding.** `keymap.md`
   * §Reserved says `Ctrl`/`Cmd` + `W` / `Q` / `T` / `N` "belong to the browser
   * and are not captured… A web app that fights `Cmd+W` loses." So this is not
   * "bind it everywhere": on the web surface the chord must reach the browser
   * and the New button is the door.
   *
   * ⚠ Found 2026-08-26 by `keymapCoverage.test.ts`: specified since the File
   * table was written, in NO register, and `file.new` had been dispatchable the
   * whole time — it takes `NO_ARGS`. **Specified, buildable, never connected.**
   */
  { key: "Mod+N", command: "file.new", when: "app && desktop", title: "New sheet" },
  /**
   * ⚠⚠ `keymap.md` has specified `Ctrl`/`Cmd`+`P` for "Print / plot
   * (§12.5–§12.11)" all along, and NOTHING bound it — nor was it in `UNWIRED`
   * below, so the register that exists precisely to say "specified, not
   * shipped" did not know about it either. It fell through both.
   *
   * ⚠ `output.preview` is the print verb here: §12's anti-pattern table opposes
   * "printing a Gantt by exporting an image and apologising" with "plotting is
   * a first-class output (§12.5–§12.11)", and the action plots the programme
   * through a template. ⚠ It is a `read` — a keystroke that opens a preview
   * changes nothing, which is what makes it safe to bind.
   */
  { key: "Mod+P", command: "output.preview", when: "app", title: "Print / plot…" },

  // ---- Edit ----
  /**
   * ⚠⚠ **These three sat in `UNWIRED` with reasons that had all gone FALSE.**
   * Each `why` named a feature as missing that had since shipped — §4.3's manual
   * calculation (2026-08-20), §18's settings surface, and §3.7's row detail
   * panel. `keymap.md` specifies all three (lines 188, 80, 149) and has done
   * throughout, so the document and its own transcription disagreed.
   *
   * ⚠ `F9` diverges from Draft, which binds it to grid snap. `keymap.md` records
   * the divergence as deliberate — the spreadsheets' binding for the exact feature — so
   * nobody later "fixes" it for suite consistency.
   *
   * ⚠ `panel.detail` is registered DYNAMICALLY (`panel.${id}`), which is why a
   * grep for `name: "panel.detail"` finds nothing and reports it missing. The
   * registry, not the source, is the thing to ask.
   */
  { key: "F9", command: "schedule.recalculate", when: "app && !editing", title: "Recalculate" },
  { key: "Mod+,", command: "settings.open", when: "app", title: "Settings" },
  { key: "Mod+Shift+Space", command: "panel.detail", when: "app && !editing", title: "Row detail panel" },
  /**
   * ⚠⚠ **NOT `comment.add`, and the difference is the whole design.**
   * `keymap.md` asks for *Add a comment on the row*, and `comment.add` requires
   * `body: z.string().min(1)` — text a keystroke does not have. Binding the
   * chord straight to the action would dispatch something guaranteed to fail
   * validation: a key that looks live and does nothing, which this codebase
   * rates worse than a dead key. So the chord opens the COMPOSER, and the person
   * supplies the body. ⚠ A row's comments live in its Detail panel deliberately
   * (`panels.ts`), which is why this opens that panel rather than a new surface.
   *
   * ⚠ `!editing`, like `panel.detail` above: inside a cell editor `Alt` chords
   * belong to the text field.
   */
  { key: "Mod+Alt+M", command: "comment.compose", when: "app && !editing", title: "Add a comment on the row" },

  /**
   * Copy formatting and its paste (2026-10-07) — the online word processors' pair. `keymap.md`
   * §Clipboard says why not the desktop word processor's `Shift` pair: `Mod+Shift+V` is *Paste values only*, and `Mod+Shift+C` is the
   * browser's inspect-element on the web. ⚠ Handled in `App.tsx` for BOTH surfaces, one listener: on
   * the timeline a selection is a bar, so the copy takes the whole row (`wholeRow`), bar included.
   */
  { key: "Mod+Alt+C", command: "format.copy", when: "grid && !editing", title: "Copy formatting" },
  { key: "Mod+Alt+C", command: "format.copy", when: "timeline && !editing", title: "Copy the row's formatting", args: { wholeRow: true } },
  { key: "Mod+Alt+V", command: "format.paste", when: "app && !editing", title: "Paste formatting onto the selected rows" },

  /**
   * §3.3's collapse-all / expand-all. ⚠ Their `UNWIRED` reason claimed collapse
   * lived in "the grid's LOCAL state"; it is `view.collapsed` on the store, and
   * `row.collapse` had been writing it through the same setter all along.
   */
  { key: "Mod+Shift+[", command: "row.collapseAll", when: "grid && !editing", title: "Collapse all" },
  { key: "Mod+Shift+]", command: "row.expandAll", when: "grid && !editing", title: "Expand all" },
  /**
   * §6.8's Collapse to level, from the keyboard.
   *
   * ⚠⚠ **NINE, not five.** `keymap.md` line 148 writes the chord as
   * `Ctrl`/`Cmd`+`Alt`+`1`…`9`; `UNWIRED` carried only `Mod+Alt+1` as shorthand
   * for the family. The spec is the keymap, so all nine are bound — the deeper
   * ones simply collapse nothing on a shallow programme, which is the right
   * answer rather than a missing key.
   *
   * ⚠ Generated, as `MenuBar.tsx` generates the same family's menu items — nine
   * hand-copied lines differing in one digit are nine places for the `when`
   * clause to drift. It is still DATA (invariant 5): the array `menuActions.test.ts`
   * reads holds nine ordinary bindings by the time anything looks at it.
   */
  ...COLLAPSE_LEVELS.map((level) => ({
    key: `Mod+Alt+${level}`,
    command: "view.collapseToLevel",
    when: "grid && !editing",
    title: `Collapse to level ${level}`,
    args: { level },
  })),

  { key: "Mod+Z", command: "edit.undo", when: "app && !editing", title: "Undo" },
  { key: "Mod+Shift+Z", command: "edit.redo", when: "app && !editing", title: "Redo" },
  // keymap.md: "Redo (Win/Linux alias) — Ctrl+Y". Harmless on macOS, where the
  // chord is Cmd+Y and nothing else claims it.
  { key: "Mod+Y", command: "edit.redo", when: "app && !editing", title: "Redo" },

  // ---- Clipboard and fill ----
  { key: "Mod+C", command: "grid.copy", when: "grid && !editing", title: "Copy" },
  // ⚠ `keymap.md` line 128 gives the three together — "Copy / Cut / Paste". Cut
  // was the odd one out, and its `UNWIRED` reason ("copy and paste are wired;
  // cut is not") was the rare entry that was simply TRUE.
  { key: "Mod+X", command: "grid.cut", when: "grid && !editing", title: "Cut" },
  { key: "Mod+V", command: "grid.paste", when: "grid && !editing", title: "Paste" },
  { key: "Mod+D", command: "grid.fillDown", when: "grid && !editing", title: "Fill down" },
  /**
   * ⚠⚠ **`UNWIRED` named the wrong mechanism, and checking it was the whole
   * job.** Its reason read "`fillSeriesAcross` EXISTS — the gap is what 'right'
   * means"; the mechanism this chord needs is `fillDown`'s twin, not
   * `fillSeries`'s. The vertical pair is ALREADY two operations — the CHORD
   * copies and the DRAG extrapolates — and `keymap.md` lists *Fill right*
   * directly under *Fill down*. So `fillRight` was written; wiring this to the
   * series path would have turned `Ctrl+R` on a `5` into a `6`.
   *
   * ⚠ The ruling it was waiting on (user, 2026-08-22): **both of the desktop
   * spreadsheets' senses.** A multi-column selection fills rightward from its leftmost column;
   * a single column copies the column to its LEFT into it. `Grid.tsx`'s handler
   * is where that choice is made, and why.
   */
  { key: "Mod+R", command: "grid.fillRight", when: "grid && !editing", title: "Fill right" },

  // ---- Rows and hierarchy ----
  { key: "Mod+Enter", command: "row.insert", when: "grid && !editing", title: "Insert row below" },
  /**
   * ⚠⚠ **The first binding in this table to carry ARGUMENTS**, and the reason
   * that capability was built. `row.insert` defaults to below, so before `args`
   * existed this chord could only have duplicated `Mod+Enter` — silently, which
   * is the failure mode `UNWIRED` exists to prevent.
   *
   * ⚠ `Mod+Shift+=` is unpressable if a binding matches on `e.key`: with Shift
   * held a US keyboard reports `+`. `chord.ts`'s `physicalKey` is what makes it
   * work, and it says so.
   */
  {
    key: "Mod+Shift+=",
    command: "row.insert",
    when: "grid && !editing",
    title: "Insert row above",
    args: { position: "above" },
  },
  { key: "Mod+-", command: "row.delete", when: "grid && !editing", title: "Delete row" },
  /**
   * *Duplicate* (2026-10-18) — the chord `keymap.md` has specified all along, out of `UNWIRED` now it
   * is ruled in. The command was built 2026-10-07 (Edit ▸ Duplicate, the grid's and the bar's
   * right-click menus) and the chord left unbound beside *Fill down*'s `Mod+D`; it does not collide
   * with it — the registry matches the whole chord, so `Mod+D` without Shift is still Fill down.
   * ⚠ `app`, not `grid`: a selection made by Ctrl-clicking bars is duplicated with the timeline
   * focused, as `Mod+L` links one. `App.tsx` dispatches it with `rows.link`'s listener.
   * ⚠ `preventDefault` matters on the web: `Ctrl`/`Cmd`+`Shift`+`D` is the browser's bookmark-all-
   * tabs (Chrome, Edge, Firefox) and Safari's Reading List. Not while typing in a text field.
   */
  { key: "Mod+Shift+D", command: "rows.duplicate", when: "app && !editing", title: "Duplicate rows" },
  { key: "Mod+]", command: "row.indent", when: "grid && !editing", title: "Indent" },
  { key: "Mod+[", command: "row.outdent", when: "grid && !editing", title: "Outdent" },
  // ⚠ Not a fallback — keymap.md calls the Alt aliases "an equal first-class
  // binding", because Cmd+[ / Cmd+] are browser back/forward on the web surface.
  { key: "Alt+Shift+→", command: "row.indent", when: "grid && !editing", title: "Indent" },
  { key: "Alt+Shift+←", command: "row.outdent", when: "grid && !editing", title: "Outdent" },
  { key: "Alt+Shift+↑", command: "row.moveUp", when: "grid && !editing", title: "Move row up" },
  { key: "Alt+Shift+↓", command: "row.moveDown", when: "grid && !editing", title: "Move row down" },
  { key: "Alt+←", command: "row.collapse", when: "grid && !editing", title: "Collapse row" },
  { key: "Alt+→", command: "row.expand", when: "grid && !editing", title: "Expand row" },
  /**
   * Move the selected BAR a day — the same chords as Outdent/Indent above, on the OTHER surface
   * (2026-10-03). `Alt`+`←`/`→` was asked for and is taken twice: collapse/expand here, pan
   * on the timeline. On the grid `Alt`+`Shift`+arrow moves the row in the outline; on the timeline
   * it moves the bar in time. `grid` is `!timeline` in the shell's context, so the two pairs can
   * never both match. Resolved and dispatched by `ScheduleView.tsx`'s timeline key handler.
   */
  { key: "Alt+Shift+←", command: "row.nudge", when: "(timeline || calendar) && !editing", title: "Move the bar a day earlier", args: { days: -1 } },
  { key: "Alt+Shift+→", command: "row.nudge", when: "(timeline || calendar) && !editing", title: "Move the bar a day later", args: { days: 1 } },
  /**
   * The CALENDAR's drags by keyboard (0.6.6; invariant 9 — nothing only by mouse). The two lines
   * above serve it too (`calendar` in their `when`): the same chord moves the focused task a day,
   * through the same `row.nudge`. ⚠ ONE binding for both surfaces, not a second line per surface —
   * a shipped binding's row in Settings ▸ Shortcuts is keyed by chord, command and arguments
   * (`keys/rebind.ts`), so a twin would be two rows nobody could tell apart.
   * `↑`/`↓` with it move a WEEK, because on a month grid up and down are the week before and after.
   * The finish edge's drag is `Alt`+`Shift`+`=` / `-`, a working day longer / shorter
   * (`row.resize`) — plus and minus for length. ⚠ Not `Mod`+`Shift`+arrow: the grid reads that
   * family itself and `keys/reserved.ts` refuses it. `CalendarView.tsx` resolves these with `grid`
   * false, so the grid's `Alt`+`Shift`+`↑`/`↓` (move the row) can never match there.
   */
  { key: "Alt+Shift+↑", command: "row.nudge", when: "calendar && !editing", title: "Move the task a week earlier", args: { days: -7 } },
  { key: "Alt+Shift+↓", command: "row.nudge", when: "calendar && !editing", title: "Move the task a week later", args: { days: 7 } },
  { key: "Alt+Shift+-", command: "row.resize", when: "calendar && !editing", title: "Shorten the task by a working day", args: { days: -1 } },
  { key: "Alt+Shift+=", command: "row.resize", when: "calendar && !editing", title: "Lengthen the task by a working day", args: { days: 1 } },
  /**
   * The BOARD's drag by keyboard (0.6.6): the focused card one lane left or right — `board.moveCard`,
   * the same single write a drop makes, never a date. Resolved by `BoardView.tsx` with `board` true.
   */
  { key: "Alt+Shift+←", command: "board.moveCard", when: "board && !editing", title: "Move the card a lane left", args: { step: -1 } },
  { key: "Alt+Shift+→", command: "board.moveCard", when: "board && !editing", title: "Move the card a lane right", args: { step: 1 } },

  // ---- Views ----
  { key: "Mod+Shift+P", command: "app.commandPalette", when: "app", title: "Command palette" },
  // §19's search, beside the palette — `SearchPanel` handles the chord and dispatches `search.open`.
  { key: "Mod+Shift+F", command: "search.open", when: "app", title: "Search everything" },
  /*
   * Find and replace — `FindReplacePanel` handles the chord and dispatches `edit.findReplace`.
   * ⚠ TWO chords, one per platform: Cmd+H is macOS's own Hide, taken by the system before the page
   * sees it, so a Mac gets Cmd+Option+F — what Xcode, VS Code and Pages use for the same dialog.
   * `Binding.platform` drops the other platform's line, so the menu never prints the wrong one.
   */
  { key: "Mod+H", command: "edit.findReplace", when: "app", platform: "other", title: "Find and replace" },
  { key: "Mod+Alt+F", command: "edit.findReplace", when: "app", platform: "mac", title: "Find and replace" },

  /**
   * §3.4's "show every row again".
   *
   * ⚠⚠ **Its `UNWIRED` reason blamed a missing grid context — one `when` clause.**
   * The real blocker was that `view.clearFilter` cleared the SEARCH and not the
   * filter, so binding it here would have advertised a verb it did not perform.
   * The action clears both now, which is what made the chord bindable.
   */
  { key: "Mod+Shift+X", command: "view.clearFilter", when: "grid && !editing", title: "Clear all filters" },
  /**
   * §3.4's Toggle filter. ⚠ Its `UNWIRED` reason was TRUE and stayed true for
   * two corrections: the first claimed `view.filter` took a filter OBJECT (it
   * takes a string), and the real blocker — a binding's arguments are FIXED and
   * a toggle must ALTERNATE — held until `view.toggleFilter` existed to carry
   * the alternation.
   */
  { key: "Mod+Shift+L", command: "view.toggleFilter", when: "grid && !editing", title: "Toggle filter" },

  /**
   * `keymap.md`'s Views table, lines 175–178.
   *
   * ⚠⚠ **`UNWIRED` said "views are dock panels, not a switchable mode."** The
   * View menu switches between them three lines apart — Grid and Gantt are the
   * SAME pane at `view.splitRatio` 1 and 0. The fourth reason in that list found
   * to be wrong about the codebase rather than merely stale.
   *
   * ⚠ Grid and Gantt need `args` to carry the ratio: `view.splitRatio` treats an
   * omitted ratio as "restore the default", so without arguments BOTH chords
   * would have done the same neither-end thing.
   *
   * ⚠ **Board and Calendar TOGGLE**, because `view.board` and `view.calendar`
   * do — their own descriptions say so. The chord and the menu item are one
   * path, deliberately.
   *
   * ⚠ App-scoped, and the listener is in `App.tsx`: switching view has to work
   * with the Gantt focused, not only the grid.
   */
  { key: "Mod+1", command: "view.splitRatio", when: "app && !editing", title: "Grid", args: { ratio: 1 } },
  { key: "Mod+2", command: "view.splitRatio", when: "app && !editing", title: "Gantt", args: { ratio: 0 } },
  { key: "Mod+3", command: "view.board", when: "app && !editing", title: "Board" },
  { key: "Mod+4", command: "view.calendar", when: "app && !editing", title: "Calendar" },
  // §12.2 — reserved "Dashboard view" until 2026-09-23, when dashboards were built.
  { key: "Mod+5", command: "view.dashboard", when: "app && !editing", title: "Dashboard" },
  // §6.5 — reserved "Milestone map" in `UNWIRED` until 2026-09-23, when the map was built. TOGGLES,
  // like Board and Calendar, because `view.milestoneMap` does.
  { key: "Mod+6", command: "view.milestoneMap", when: "app && !editing", title: "Milestone map" },

  // ---- Schedule ----
  { key: "Mod+Shift+Y", command: "schedule.explain", when: "grid", title: "Why is this date?" },
  /**
   * *Link selected* / *Unlink selected* (2026-10-07) — the chords `keymap.md` §Schedule has
   * specified all along, out of `UNWIRED` now the actions exist. The desktop schedulers' `Ctrl+F2` was
   * the other candidate and is refused: the F-keys are §Reserved as unbound in the shipped keymap.
   * ⚠ `app`, not `grid`: a selection made by Ctrl-clicking bars is linked with the timeline focused.
   * `App.tsx` dispatches them and says a refusal; the action shows the notice for what it did.
   * ⚠ `preventDefault` matters on the web: `Ctrl`/`Cmd`+`L` is the browser's address bar.
   */
  { key: "Mod+L", command: "rows.link", when: "app && !editing", title: "Link selected tasks" },
  { key: "Mod+Shift+U", command: "rows.unlink", when: "app && !editing", title: "Unlink selected tasks" },
];

/**
 * Bindings `keymap.md` specifies that are deliberately NOT shipped yet, and why.
 *
 * ⚠ This list is the point. A registry that silently omits half its keymap is
 * indistinguishable from one that is finished, and the next session cannot tell
 * whether `Ctrl+G` is missing because it is hard or because nobody noticed.
 * Exported so a shortcut list can show them greyed rather than pretend they do
 * not exist — the same reasoning as the disabled rail icons in `panels.ts`.
 */
/**
 * Chords `keymap.md` specifies that the REGISTRY deliberately does not hold —
 * the third register, and the one a coverage check cannot work without.
 *
 * ⚠⚠ **Without this list, "is every chord in `keymap.md` bound or `UNWIRED`?"
 * reports LIVE CODE AS DEAD** — this repo's oldest recorded mistake. `Enter`,
 * `Tab`, the arrows, `Delete` and `Esc` all work, and none of them is a binding:
 * they are `Grid.tsx`'s own `switch (e.key)`, which runs AFTER the registry
 * declines the chord. A key that must behave differently while a cell editor is
 * open is not data — it is control flow.
 *
 * ⚠ **`where` names a MECHANISM, not a reason**, because this codebase's repeated
 * lesson is that an entry naming a mechanism can be checked and a bare reason
 * rots. `keys.test.ts` greps each named location for the key it claims to
 * handle, so a `where` that goes false FAILS rather than misleads.
 */
export const HANDLED_ELSEWHERE: { key: string; title: string; where: string }[] = [
  /**
   * ⚠⚠ **ONLY `Mod+=` IS LISTED, AND `Mod+-` IS DELIBERATELY NOT** — even though
   * `ScheduleView.tsx` handles both. `Mod+-` is `row.delete` in
   * `DEFAULT_BINDINGS`, and the registers must not overlap: a chord belongs to
   * exactly one, or the coverage check stops meaning anything. Its SECOND
   * meaning — *Timescale zoom out*, `keymap.md` line 212 — is a chord-on-a-
   * surface, which no register here can express. It is recorded in `keymap.md`
   * beside the `Cmd+[` collision, and in `ScheduleView.tsx` at the handler.
   * ⚠ **This is a real limit of the three-register model, not an omission.**
   * Both chords became expressible at all only on 2026-08-27, when the Gantt got
   * a `tabIndex` and `shellContext()` stopped hardcoding `grid: true`.
   *
   * ⚠ Handled in `ScheduleView.tsx` rather than dispatched, deliberately:
   * `pxPerDay` is component state with no `ViewSchema` field, and whether a view
   * pins its own zoom is a question two comments refuse to settle as a side
   * effect. This register exists to say "bound, just not by the conductor".
   */
  { key: "Mod+=", title: "Timescale zoom in", where: "ScheduleView.tsx — timeline focus only" },

  /**
   * ⚠⚠ **`keymap.md` SAYS WHICH OF THESE IS TIMELINE-SCOPED BY WHERE IT PUTS
   * THEM, and one of the four is deliberately not.** *Fit the programme*, *Fit
   * the selection* and *Scroll to today* are in **Timeline navigation** (lines
   * 240–242) and require the timeline to hold focus. `Mod+Shift+G` is in
   * **Schedule** (line 219): *scroll the timeline to the SELECTION* is reached
   * while the GRID has focus, having just picked a row, so scoping it to the
   * timeline would make it useless exactly when it is wanted.
   *
   * ⚠⚠ **`Mod+T` CARRIES A `desktop` TERM AND THE OMISSION WOULD BE INVISIBLE.**
   * §Reserved gives `Ctrl`/`Cmd`+`W`/`Q`/`T`/`N` to the browser on the web
   * surface. A missing check behaves identically on desktop and only shows up in
   * a browser tab, as a stolen chord — the same trap `Mod+N` documents.
   */
  { key: "Mod+0", title: "Fit the programme to the window", where: "ScheduleView.tsx — timeline focus only" },
  { key: "Mod+Shift+0", title: "Fit the selection", where: "ScheduleView.tsx — timeline focus only" },
  { key: "Mod+T", title: "Scroll to today", where: "ScheduleView.tsx — timeline focus, DESKTOP only (the browser keeps it on the web)" },
  { key: "Mod+Shift+G", title: "Scroll the timeline to the selection", where: "ScheduleView.tsx — any surface; a Schedule chord, not a Timeline one" },
  /**
   * ⚠ *Describe the selection*, 2026-08-28 — the last of `keymap.md` open item 4.
   * Handled in `ScheduleView.tsx` rather than dispatched for the same reason the
   * zoom is: it writes to a live region that is component state, and there is no
   * document change to put through the conductor. **A chord that alters nothing
   * an undo could reach is not a command.**
   */
  { key: "Alt+Shift+D", title: "Describe the selection", where: "ScheduleView.tsx — timeline focus only" },
  { key: "Enter", title: "Commit / begin editing", where: "Grid.tsx onKeyDown" },
  { key: "Shift+Enter", title: "Commit and move up", where: "Grid.tsx onKeyDown" },
  { key: "Tab", title: "Move or commit right", where: "Grid.tsx onKeyDown" },
  { key: "Shift+Tab", title: "Move or commit left", where: "Grid.tsx onKeyDown" },
  // ⚠ Two rungs of `keymap.md` line 55's ladder now: cancel the edit, then
  // collapse the selection. The middle rung (close the panel) is not this
  // file's — panels close from their own handlers.
  { key: "Esc", title: "Cancel the edit, then collapse the selection", where: "Grid.tsx onKeyDown" },
  { key: "Delete", title: "Clear cell contents", where: "Grid.tsx onKeyDown" },
  { key: "Backspace", title: "Clear cell contents", where: "Grid.tsx onKeyDown" },
  { key: "F2", title: "Begin editing", where: "Grid.tsx onKeyDown" },
  // ⚠ One entry per arrow: `keymap.md` writes "arrow" as a word and the switch
  // has four cases. A family in one row could not be checked against either.
  //
  // ⚠⚠ **UP AND DOWN HAVE TWO HANDLERS SINCE 2026-08-27** — `Grid.tsx` when the
  // grid holds focus and `ScheduleView.tsx` when the timeline does. That is
  // `keymap.md` open item 4, and the answer came from open item 5, which had
  // already ruled the principle: *"arrows always move the grid selection behind
  // the view."* ⚠ LEFT and RIGHT keep the single Grid.tsx handler: on the grid
  // they move between COLUMNS, and the timeline has none — the browser scrolls a
  // focused scroller horizontally for free, which is the better answer.
  // ⚠ The guard below checks the FIRST file named, so Grid.tsx stays first.
  { key: "↑", title: "Move selection up", where: "Grid.tsx onKeyDown — and ScheduleView.tsx when the timeline holds focus" },
  { key: "↓", title: "Move selection down", where: "Grid.tsx onKeyDown — and ScheduleView.tsx when the timeline holds focus" },
  { key: "←", title: "Move selection left", where: "Grid.tsx onKeyDown" },
  { key: "→", title: "Move selection right", where: "Grid.tsx onKeyDown" },
  /**
   * ⚠ Built 2026-08-22. These nine were in UNWIRED for exactly one commit —
   * specified by `keymap.md`, in no register, and doing NOTHING when pressed.
   * §3.1 and §0.1 put this grammar in Tier 1, "Inherit (from the spreadsheet)".
   */
  // ⚠⚠ **`Home`/`End` GAINED A SECOND HANDLER ON 2026-08-28**, the same shape
  // `↑`/`↓` took the day before — but a DIFFERENT KIND of second meaning. Up and
  // down do the same thing on both surfaces; these do not. On the grid they move
  // the CELL CURSOR, on the timeline the VIEWPORT: `keymap.md` §Timeline
  // navigation ruled *scroll the programme's start / finish into view*, which
  // leaves the selection alone deliberately.
  // ⚠ The guard checks the FIRST file named, so Grid.tsx stays first.
  { key: "Home", title: "First cell of row", where: "Grid.tsx onKeyDown — and ScheduleView.tsx (scroll to the programme's start) when the timeline holds focus" },
  { key: "End", title: "Last cell of row", where: "Grid.tsx onKeyDown — and ScheduleView.tsx (scroll to the programme's finish) when the timeline holds focus" },
  { key: "Mod+Home", title: "Top of sheet", where: "Grid.tsx onKeyDown" },
  { key: "Mod+End", title: "Bottom of sheet", where: "Grid.tsx onKeyDown" },
  { key: "PgUp", title: "Page up", where: "Grid.tsx onKeyDown" },
  { key: "PgDn", title: "Page down", where: "Grid.tsx onKeyDown" },
  { key: "Space", title: "Toggle a checkbox cell", where: "Grid.tsx onKeyDown" },
  { key: "Shift+Space", title: "Select row", where: "Grid.tsx onKeyDown" },
  { key: "Mod+Space", title: "Select column", where: "Grid.tsx onKeyDown" },
  /**
   * ⚠⚠ **The arrow families, and the `mod` that was silently IGNORED.** Until
   * 2026-08-22 `Ctrl`/`Cmd`+arrow fell through to the plain arrow case and moved
   * ONE cell — reporting success while doing the wrong thing, which is worse
   * than a dead key. `edge()` reads the modifier now and `navigate.ts` owns the
   * rule. ⚠ `Shift`+arrow always worked; `move()` has read `e.shiftKey` all
   * along, and recording it as unhandled was my error.
   *
   * ⚠ Not enumerated as twelve rows differing by one glyph: they resolve to the
   * same four `case "Arrow…"` labels the entries above already guard.
   */
];

/**
 * A key `keymap.md` reserves whose command does not exist yet.
 *
 * ⚠⚠ **TWO AUDIENCES, TWO FIELDS — the same split `PLANNED_SECTIONS` needed,
 * and found the same day (2026-08-30) by driving Settings ▸ Shortcuts rather
 * than by reading this file.** `ShortcutsSettings` renders `title` and `why`
 * VERBATIM under "Specified, not wired". Six `why` strings carried `§` clause
 * references, two carried backticked identifiers that rendered as literal
 * backtick characters, and five TITLES ended in a bracketed spec number — the
 * name of the command, with a document reference stapled to it.
 *
 * - `title` and `why` are **product copy**. Plain sentences, no clause, no
 *   identifier, and `why` says what the person can expect the key to do TODAY,
 *   which for the first two entries is the important half: they are not dead,
 *   they silently do something else.
 * - `note` is the engineering detail, and is rendered nowhere.
 *
 * ⚠ Guarded by `keys.test.ts`, on the same rule as `PLANNED_SECTIONS`.
 */
export const UNWIRED: { key: string; title: string; why: string; note?: string }[] = [
  /**
   * ⚠⚠ **Found 2026-08-22 by sweeping for SILENTLY IGNORED MODIFIERS** — the
   * class that produced `Ctrl`/`Cmd`+arrow moving one cell. Neither of these is
   * dead: each falls through to the UNMODIFIED case and does that instead, so
   * the key reports success while doing the wrong thing.
   *
   * ⚠ Both blocked on a MECHANISM rather than on wiring, which is why they are
   * recorded rather than bound — check the mechanism before pricing either.
   */
  { key: "Alt+Enter", title: "Newline within a cell", why: "The key commits the cell instead. A cell cannot hold more than one line yet.", note: "falls through and COMMITS — the cell editor is an `<input>` and cannot hold a newline; needs a textarea, which changes row height, commit, paste and the fill handle" },
  { key: "Alt+↓", title: "Open the dropdown of a list cell", why: "The key moves the selection instead. The list picker cannot be opened from the keyboard.", note: "falls through and MOVES the selection — the picker is a `<datalist>` on the input, and no browser exposes an API to open one; needs a real popup first" },
  { key: "Mod+G", title: "Go to row number", why: "There is nowhere to type a row number yet." },
  // ⚠ The `why` said "the filter box is the only way to search" after §19's Search everything shipped
  //   (found capturing the docs). It names the menu item, not a chord: `key` is rendered per platform
  //   and a sentence cannot be.
  { key: "Mod+F", title: "Find in sheet", why: "Not built yet. Edit ▸ Find and replace… steps through matches in the grid, Edit ▸ Search everything… finds text anywhere in the schedule, and the filter box narrows the rows.", note: "a find-only bar is not built; edit.findReplace (Mod+H, Mod+Alt+F on macOS) finds with next/replace, and §19's search.open is bound to Mod+Shift+F" },
  // ⚠ "Mod+Shift+F — Search everything" was here. §19's search is BUILT (2026-09-24) and bound above.
  { key: "Mod+Shift+V", title: "Paste values only", why: "Paste has no values-only mode yet." },
  // ⚠ "Mod+Shift+D — Duplicate rows" was here; bound 2026-10-18 (`rows.duplicate`, above).
  { key: "Mod+B", title: "Bold", why: "Cell appearance comes from conditional formatting rules. There is no way to style one cell directly.", note: "cell styling is rule-driven (§3.5); there is no direct format" },
  /**
   * ⚠⚠ **These three were specified by `keymap.md` and were in NEITHER list** —
   * not bound, and not recorded here as missing either. They fell through both,
   * exactly as `Mod+P` did (see `output.preview` above), and the register that
   * exists precisely to say "specified, not shipped" did not know about them.
   *
   * `keymap.md`'s Views table has SIX rows and `UNWIRED` knew four. ⚠ Added with
   * the guard below, which now fails if any chord in `keymap.md` is neither
   * bound nor listed — the coverage nothing was checking.
   */
  { key: "Mod+PgDn", title: "Next saved view", why: "Views are applied by name, so there is no next or previous to step through.", note: "views apply by name; there is no ordered cursor" },
  { key: "Mod+PgUp", title: "Previous saved view", why: "Views are applied by name, so there is no next or previous to step through.", note: "as above — and `keymap.md` specifies the PAIR, of which only one was recorded" },
  // ⚠ "Mod+L — Link selected rows" and "Mod+Shift+U — Unlink selected rows" were here; built
  //   2026-10-07 (`rows.link`, `rows.unlink`) and bound above.
  { key: "Mod+K", title: "Insert link", why: "Linked rows are not built yet.", note: "§2.1 linked rows are not built" },

  /**
   * ⚠⚠ **The 2026-08-27 rulings.** These ten were specified by `keymap.md` and
   * sat in `keymapCoverage.test.ts`'s `KNOWN_GAPS` — pinned as a list so they
   * could not grow silently, but with no reason recorded anywhere. A gap with no
   * reason is indistinguishable from an oversight, which is the whole point of
   * this register. Ruled and moved here; `KNOWN_GAPS` now holds ONE entry.
   *
   * ⚠ `Mod+I` is the ruling that cost nothing and mattered most: `Mod+B` had sat
   * here since the Views pass with a reason that applies WORD FOR WORD to its
   * pair, and `Mod+I` was recorded nowhere at all. **Half a pair recorded is how
   * the Views table went wrong too** — the second half looks deliberate.
   */
  { key: "Mod+I", title: "Italic", why: "Cell appearance comes from conditional formatting rules. There is no way to style one cell directly.", note: "cell styling is rule-driven (§3.5); there is no direct format — the same reason as Mod+B, whose PAIR this is" },
  { key: "Mod+A", title: "Select all", why: "Nothing in the app can select everything yet.", note: "there is no select-all action on any surface" },
  { key: "Mod+Shift+W", title: "My work", why: "Not built yet, and this key would clash with closing the window in a browser.", note: "§7.7; phase 2, and `keymap.md` open item 2 records the browser close-window collision this chord still has to resolve" },
  { key: "Mod+Shift+A", title: "Attach a file to the row", why: "Attachments are not built yet." },
  { key: "Mod+Shift+I", title: "Import", why: "There are two importers and no way to choose between them, so one key cannot know which you meant.", note: "§17.1 — two importers and no picker to choose between them" },
  { key: "Mod+Shift+E", title: "Export", why: "There are eight exporters and no way to choose between them, so one key cannot know which you meant.", note: "eight exporters and the same problem; §17.2 has no default" },

  /**
   * ⚠⚠ **THE TIMELINE HAS NO KEYBOARD SURFACE, AND THAT — NOT A MISSING ACTION —
   * IS WHY THESE FOUR ARE HERE.** Ruled 2026-08-27 to bind timescale zoom on the
   * timeline; the ruling could not be carried out, and the reason is worth more
   * than the binding would have been.
   *
   * `Mod+-` is specified TWICE: *Delete row(s)* on the grid (`keymap.md` line
   * 141) and *Timescale zoom out* on the timeline (line 212). A `when` clause is
   * the obvious separator and **it cannot work today**: `App.tsx`'s
   * `shellContext()` hardcodes `grid: true`, so `when: "grid && !editing"` is in
   * practice `!editing`, and the grid claims the chord on every surface. Nor can
   * the handler ask the DOM instead — **`Gantt.tsx` has no `tabIndex`**, so the
   * timeline cannot hold focus at all, while `Grid.tsx` has two. That is
   * `keymap.md` open item 4 ("the timeline is the one surface with no obvious
   * keyboard model"), reached from the other direction.
   *
   * ⚠ And the zoom has no home even if it had a surface: `pxPerDay` is
   * `useState(14)` in `ScheduleView.tsx`, with no `ViewSchema` field, and TWO
   * comments say adding one is its own decision rather than a side effect.
   *
   * ⚠⚠ `Mod+-` itself is NOT listed here — it IS dispatchable, as `row.delete`.
   * What is missing is its SECOND meaning, which no register can express: this
   * file records chords, and the thing that is unwired is a chord-on-a-surface.
   * Measured tree-wide, that gap is **exactly one row of 83** — so it wants this
   * note, not a surface-aware register.
   */
];
