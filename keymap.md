# Amalgative Sequence — Canonical Keymap

> **What this is.** The physical input layer: keys, chords and mouse gestures
> mapped to command ids. It is the human-readable form of the shipped
> `keybindings.json` defaults, on the same VS Code-style cascade Draft specifies
> (Draft `spec.md` §11.1) — immutable shipped defaults deep-merged with the
> user's file, `when` clauses, deterministic conflict resolution.
>
> **What this is not.** It is not the feature reference. Where this file and
> `spec.md` disagree about a binding, **`spec.md` wins**, and one of them gets
> fixed the same day. The doc hierarchy is `plan.md` (when written) → `spec.md` →
> this file.
>
> **Status.** ⚠⚠ **This block said *"21 of these bindings fire"* and *"when
> there is an app"*. Both were written 2026-07-28, and the app has been shipping
> since.** The registry is built (`src/keys/`) and **no count is written down
> here** — `src/keys/defaults.ts` is authoritative, in three registers:
> `DEFAULT_BINDINGS` fire through the registry, `HANDLED_ELSEWHERE` names the
> chords handled in other files and where, and `UNWIRED` names each unbuilt one
> with its reason. The **Phase** column maps each binding to `spec.md` §20's
> release shape, so the difference between "specified" and "scheduled" is
> visible in one place. ⚠ **The transition that block promised has NOT
> happened:** the column is still Phase, not Draft's *Wired*, and
> *"does this key actually do anything"* is answered by `defaults.ts`, not here.
>
> **Reference model.** The spreadsheet — desktop, online or hosted — not
> the editor and not the desktop scheduler. See the fork below.

## The fork from the editor: bare letters go into the cell

The editor binds bare letters to tools: `L` activates the line tool. **Sequence
cannot**, for the same structural reason Draft cannot, arrived at from the other
direction.

In Draft, a bare printable keystroke is captured into the command line. In
Sequence, **a bare printable keystroke starts editing the selected cell and
becomes its first character.** Typing `L` on a selected cell types `L`. This is
not negotiable — it is the single most-exercised behaviour in a spreadsheet, and
breaking it is what makes a grid feel like a form.

So all three products in the family independently converge on the same rule, and
only the editor — which has a canvas rather than a text-entry surface under the
cursor — can afford bare-letter tool keys.

**Consequence for this file:** the only keys it can own are the ones that must
*not* reach the cell — modifier chords, function keys, Esc, Enter, Tab, Delete,
the arrows, and the mouse.

## Modifier philosophy

| Modifier | Purpose |
|---|---|
| **bare printable key** | Begins editing the selected cell. Never bound here |
| **Ctrl** (Linux/Win) · **Cmd** (macOS) | File, edit and structural operations |
| **Ctrl+Shift** · **Cmd+Shift** | The inverse or the broader form of the Ctrl action |
| **Alt** (both platforms) | Hierarchy and timeline navigation |
| **Shift** | Extend selection; modify a drag |
| **Function keys** | Spreadsheet conventions — `F2` edit, `F9` recalculate |
| **Esc** | Cancel the edit, then close the panel, then clear the selection |

**On the Alt/Ctrl platform swap.** The editor swaps its navigation modifier —
`Alt` on Linux/Windows, `Ctrl` on macOS — because bare `Ctrl` is free there.
Sequence does **not** inherit the swap for arrow chords: `Ctrl+←/→` is jump-to-edge
in every spreadsheet on every platform, and that convention outranks internal
consistency. `Alt` means the same thing on both platforms here.

---

## Grid navigation

| Action | Chord | Phase |
|---|---|---|
| Move selection | `↑ ↓ ← →` | 1 |
| Move to edge of data | `Ctrl`/`Cmd` + arrow | 1 |
| Move right / left one cell | `Tab` / `Shift+Tab` | 1 |
| First / last cell of row | `Home` / `End` | 1 |
| Top / bottom of sheet | `Ctrl`/`Cmd` + `Home` / `End` | 1 |
| Page up / down | `PgUp` / `PgDn` | 1 |
| Go to row number | `Ctrl`/`Cmd` + `G` | 1 |
| Find in sheet | `Ctrl`/`Cmd` + `F` | 1 |
| Find and replace | `Ctrl`/`Cmd` + `H` · alias `Ctrl`/`Cmd` + `Alt` + `F` | 1 |
| Global search (§19) | `Ctrl`/`Cmd` + `Shift` + `F` | 1 |
| Command palette | `Ctrl`/`Cmd` + `Shift` + `P` | 1 |
| Settings | `Ctrl`/`Cmd` + `,` | 1 |

`Tab` is captured by the grid whenever a cell is selected, including in the web
surface, where it would otherwise move browser focus — **except at the row's
edge**: `Tab` on the last column and `Shift+Tab` on the first go through, and
focus leaves the grid (on to the timeline, or back to the control before the
grid). Until 2026-10-06 the edge did nothing, which made the grid a keyboard
trap. `End` then `Tab` leaves from anywhere in a row. `Shift+Tab` moves left;
it does not extend the selection.

**Find and replace is one chord per platform.** `Cmd+H` is macOS's own *Hide*,
taken by the system before the app sees it, so on a Mac the dialog is
`Cmd+Option+F` — what Xcode, VS Code and Pages use for the same dialog — and on
Windows and Linux it is `Ctrl+H`. Each platform's registry carries only its own
line, so the Edit menu prints the chord that works on that machine.

## Selection

| Action | Chord | Phase |
|---|---|---|
| Extend selection | `Shift` + arrow | 1 |
| Extend to edge of data | `Ctrl`/`Cmd` + `Shift` + arrow | 1 |
| Select row | `Shift` + `Space` | 1 |
| Select column | `Ctrl`/`Cmd` + `Space` | 1 |
| Select all | `Ctrl`/`Cmd` + `A` | 1 |
| Clear selection | `Esc` (when not editing) | 1 |

## Cell editing

| Action | Chord | Phase |
|---|---|---|
| **Begin editing, replacing** | any printable key | 1 |
| **Begin editing, keeping content** | `Enter`, or `F2`, or double-click | 1 |
| Commit and move down | `Enter` | 1 |
| Commit and move up | `Shift` + `Enter` | 1 |
| Commit and move right / left | `Tab` / `Shift+Tab` | 1 |
| Cancel the edit | `Esc` | 1 |
| Newline within a cell | `Alt` + `Enter` | 1 |
| Clear cell contents | `Delete` / `Backspace` | 1 |
| Toggle a checkbox cell | `Space` | 1 |
| Open the dropdown of a list cell | `Alt` + `↓` | 1 |
| Insert a link / linked row (§2.1) | `Ctrl`/`Cmd` + `K` | 1 |

**`Enter` opens the editor on a selected cell and commits while editing.** This
is the online spreadsheets' behaviour, adopted deliberately over the desktop spreadsheet's `F2`-only route:
`F2` is unreachable on a default macOS keyboard without `fn`, and a binding most
Mac users cannot press is not a binding. `F2` is kept as an alias for desktop-spreadsheet
muscle memory. `spec.md` §3.1 carries the same table.

**`Delete` clears cell contents. It never deletes a row.** Row deletion is
`Ctrl+-` or the context menu, both of which name what they are about to remove.
This is stated as a rule rather than a row in a table because a grid that
deletes records on the `Delete` key will eventually delete a programme.

## Clipboard and fill

| Action | Chord | Phase |
|---|---|---|
| Copy / Cut / Paste | `Ctrl`/`Cmd` + `C` / `X` / `V` | 1 |
| Paste values only | `Ctrl`/`Cmd` + `Shift` + `V` | 1 |
| Fill down | `Ctrl`/`Cmd` + `D` | 1 |
| Fill right | `Ctrl`/`Cmd` + `R` | 1 |
| Undo / Redo | `Ctrl`/`Cmd` + `Z` / `Shift+Z` | 1 |
| Redo (Win/Linux alias) | `Ctrl` + `Y` | 1 |
| Copy formatting (the selection's own; the timeline takes the whole row) | `Ctrl`/`Cmd` + `Alt` + `C` | 1 |
| Paste formatting onto the selected rows | `Ctrl`/`Cmd` + `Alt` + `V` | 1 |

**Copy formatting is `Alt`, not `Shift`** (2026-10-07). The desktop word processor's `Ctrl`/`Cmd`+`Shift`+`C`/`V` was
the first candidate and is taken twice over: `Ctrl`/`Cmd`+`Shift`+`V` is *Paste values only* in the
table above, and `Ctrl`/`Cmd`+`Shift`+`C` is the browser's inspect-element on the web surface.
`Ctrl`/`Cmd`+`Alt`+`C`/`V` is the online word processors' pair for the same feature, beside the
`Ctrl`/`Cmd`+`Alt`+`M` comment chord this file already takes from them. Clicking a cell or a bar
while it is armed applies it too, and `Esc` stops it.

**Undo and Redo work from every surface, not only the grid** (2026-10-19). The three chords were
bound `when: "app && !editing"` from the start, but only the grid listened, so with the TIMELINE
focused — straight after duplicating or linking from a bar — `Ctrl`/`Cmd`+`Z` did nothing. A shell
listener in `App.tsx` (`src/ui/undoChords.ts`) now takes them from the timeline, a view, or anywhere
that is not a text field. The grid keeps its own handler and runs first; it calls `preventDefault`,
and the shell listener lets a handled keystroke go, so one press is one undo step on either surface.
A text field (a panel's search box) keeps the chord for its own undo, and the cell editor keeps it
through `!editing`.

## Rows, columns and hierarchy

| Action | Chord | Phase |
|---|---|---|
| Insert row below | `Ctrl`/`Cmd` + `Enter` | 1 |
| Insert row above | `Ctrl`/`Cmd` + `Shift` + `=` | 1 |
| Delete row(s) | `Ctrl`/`Cmd` + `-` | 1 |
| Duplicate row(s) | `Ctrl`/`Cmd` + `Shift` + `D` | 1 |
| **Indent** (make a child) | `Ctrl`/`Cmd` + `]` · alias `Alt+Shift+→` | 1 |
| **Outdent** | `Ctrl`/`Cmd` + `[` · alias `Alt+Shift+←` | 1 |
| Move row(s) up / down | `Alt` + `Shift` + `↑` / `↓` | 1 |
| Collapse / expand the current row | `Alt` + `←` / `→` | 1 |
| Collapse / expand all | `Ctrl`/`Cmd` + `Shift` + `[` / `]` | 1 |
| Collapse to level N | `Ctrl`/`Cmd` + `Alt` + `1`…`9` | 1 |
| Open the row detail panel (§3.7) | `Ctrl`/`Cmd` + `Shift` + `Space` | 1 |

**The `Ctrl`/`Cmd`+`-` collision, and it is TWO SURFACES not two modes.** This
chord is specified twice: *Delete row(s)* here, and *Timescale zoom out* in
Timeline navigation below. The four other doubly-specified chords — `Tab`,
`Shift+Tab`, `Esc`, `Enter` — are MODE-dependent and the registry holds each as
one combined entry, so they are fine. This one is not: two different actions on
two different surfaces.

✅ **BOTH HALVES ARE BUILT, 2026-08-27** — and what had to change first was not
the binding. Until that day `App.tsx`'s `shellContext()` reported `grid: true`
unconditionally, so `when: "grid && !editing"` meant `!editing` and the grid
claimed the chord on every surface; and `Gantt.tsx` had no `tabIndex`, so the DOM
could not be asked either. **Neither half of the collision was expressible.**
The Gantt is now a focusable surface and `grid` is `!timeline`, so the two
meanings finally separate: over the grid the chord deletes rows, over the
timeline it zooms out.

⚠ Zoom is handled in `ScheduleView.tsx` rather than dispatched as a command,
because `pxPerDay` is component state with no `ViewSchema` field — whether a
saved view pins its own zoom is a real question and is still open. The toolbar's
`−`/`+` buttons take the same code path.

⚠ **This made the timeline FOCUSABLE, not NAVIGABLE**, and that was true for
one day: the arrow model landed 2026-08-27 and the announcements 2026-08-28, so
open item 4 is now closed. **Kept as written because the
distinction is the useful part** — focusable and navigable are different
properties, and this is the entry that separated them. ✅ What it is no longer is a blocker on binding
chords to the timeline: *Fit the programme*, *Fit the selection* and *Scroll to
today* were all bound the same day, and so was §Schedule's *Scroll the timeline
to the selection*.

⚠⚠ **Those four divide on WHICH SURFACE, and this document is what says so.**
The three in *Timeline navigation* below move the timeline's own viewport and
require it focused. `Ctrl`/`Cmd`+`Shift`+`G` is in *Schedule* instead, and that
is load-bearing: scrolling the timeline **to the selection** is reached while the
GRID has focus, having just picked a row, so scoping it to the timeline would
make it useless exactly when it is wanted. ⚠ `Ctrl`/`Cmd`+`T` carries a
**desktop-only** term — §Reserved gives it to the browser on the web surface, and
a missing check there behaves identically on desktop and only shows as a stolen
chord in a browser tab.

**The `Cmd+[` collision.** In the web surface on macOS, `Cmd+[` and `Cmd+]` are
browser back and forward. The grid captures them while a cell is selected, but
users whose muscle memory is the browser will fight it, and any user can be told
to reach for the alias. `Alt+Shift+←/→` is the outline convention (word processors,
mail clients, desktop schedulers) and is safe everywhere — it is an alias, not a fallback,
and is documented as an equal first-class binding.

✅ **Duplicate row(s) — BUILT 2026-10-07, its chord BOUND 2026-10-18.** Edit ▸ *Duplicate* and the
grid's and the bar's right-click menus run `rows.duplicate` — a summary brings its subtree, links
inside the copy are kept and links to rows outside it are left off, progress is cleared, one undo
step. `Ctrl`/`Cmd` + `Shift` + `D` was left unbound when the command was built and sat in `UNWIRED`;
it is now bound with `when: "app && !editing"` — the GRID or the TIMELINE, because a selection made by
Ctrl-clicking bars is duplicated with the timeline focused, exactly as `Ctrl`/`Cmd` + `L` links one.
It shares *Link selected*'s listener in `App.tsx` (`src/ui/selectionChords.ts`): the action shows
its own notice with Undo, and a refusal (nothing selected) is said by the listener.

Conflicts checked:

- **`Ctrl`/`Cmd` + `D` is *Fill down*** — no collision: the registry matches the WHOLE chord, so
  `Shift` held is a different binding. Pinned by `selectionChords.test.ts`'s control.
- **The browser, on the web surface**: `Ctrl`/`Cmd` + `Shift` + `D` is *Bookmark all tabs* in
  Chrome, Edge and Firefox, and *Add to Reading List* in Safari. The listener calls
  `preventDefault`. Whether every browser lets a page have the chord first is INFERRED — not pressed
  in a real browser (`WEB_PARITY.md` #47). It is not one of the four §Reserved leaves to the browser.
- **Not while typing**: in a cell editor (`!editing`) or any text field (a panel's search box) the
  chord is the field's, as *Link selected*'s is.
- **The timeline's own chords**: `Alt` + `Shift` + `D` is *Describe the selection*
  (`HANDLED_ELSEWHERE`) — a different modifier set, no collision.

`Ctrl+Shift+Space` reads as "select the row, then open it" — `Shift+Space`
already selects the row. Double-clicking the row gutter is the mouse route.

## Filter, sort and format

| Action | Chord | Phase |
|---|---|---|
| Toggle filter | `Ctrl`/`Cmd` + `Shift` + `L` | 1 |
| Clear all filters | `Ctrl`/`Cmd` + `Shift` + `X` | 1 |
| Conditional formatting rules (§3.5) | menu | 1 |
| Bold / Italic | `Ctrl`/`Cmd` + `B` / `I` | 1 |
| Freeze to the selected column | menu | 1 |

## Views

| Action | Chord | Phase |
|---|---|---|
| Grid | `Ctrl`/`Cmd` + `1` | 1 |
| Gantt | `Ctrl`/`Cmd` + `2` | 1 |
| Board | `Ctrl`/`Cmd` + `3` | 1 |
| Calendar | `Ctrl`/`Cmd` + `4` | 1 |
| Dashboard | `Ctrl`/`Cmd` + `5` | 1 |
| Milestone Map (§6.5) | `Ctrl`/`Cmd` + `6` | 3 |
| Next / previous saved view | `Ctrl`/`Cmd` + `PgDn` / `PgUp` | 1 |
| My Work (§7.7) | `Ctrl`/`Cmd` + `Shift` + `W`… **see collision below** | 2 |

## Schedule

| Action | Chord | Phase |
|---|---|---|
| **Recalculate** (§4.3 manual mode) | `F9` | 1 |
| **Why is this date?** (§4.9) | `Ctrl`/`Cmd` + `Shift` + `Y` | 1 |
| **Link selected tasks** FS, in the order shown | `Ctrl`/`Cmd` + `L` | 1 |
| **Unlink selected tasks** (only the links between them) | `Ctrl`/`Cmd` + `Shift` + `U` | 1 |
| Scroll the timeline to the selection | `Ctrl`/`Cmd` + `Shift` + `G` | 1 |
| Set the data date | menu | 1 |
| Take a baseline (§5.1) | menu | 1 |
| Run the quality check (§5.4) | menu | 2 |

**`F9` diverges from Draft**, which binds it to grid snap. The divergence is
deliberate: `F9` is the spreadsheets' Recalculate, Sequence's reference model is the
spreadsheet, and §4.3's manual-calculation mode is the exact feature the spreadsheets'
`F9` addresses. Recorded here so nobody later "fixes" it for suite consistency.

**`Ctrl+Shift+Y` for "Why is this date?"** — `W` was the obvious mnemonic and is
taken by My Work, which is more frequent. `Y` is the second letter and is free
across all three products.

✅ **Link / Unlink selected, built 2026-10-07.** `Ctrl`/`Cmd` + `L` chains
the selected tasks finish-to-start in the order the schedule SHOWS them (not the
order they were clicked); `Ctrl`/`Cmd` + `Shift` + `U` removes every link
between them and keeps their links to other tasks. Both work with the grid or the
timeline focused (a selection made by `Ctrl`-clicking bars is linked from the
timeline), not while a cell or a text field is being typed in, and on macOS they
are `Cmd` + `L` and `Cmd` + `Shift` + `U`. ⚠ **The desktop schedulers' `Ctrl`+`F2` /
`Ctrl`+`Shift`+`F2` were considered and NOT taken**: §Reserved leaves `F1`–`F8`
unbound in the shipped keymap, `F2` needs `fn` on a Mac, and these two chords were
already specified here. On the web, `Ctrl`/`Cmd` + `L` is taken from the
browser's address bar while the schedule has focus. Also on Schedule ▸ *Link
selected tasks* / *Unlink selected tasks*, and in the bar and row right-click menus
when several tasks are selected (a right-click inside the selection keeps it).

## Timeline navigation (Gantt, Calendar, Milestone Map)

Follows the editor's viewport scheme so the family's canvases behave alike.

| Action | Chord | Phase |
|---|---|---|
| Move the selection up / down | `↑` / `↓` | 1 |
| Pan the timeline left / right | `Alt` + `←` / `→` | 1 |
| Move the selected bar(s) a day earlier / later | `Alt` + `Shift` + `←` / `→` | 1 |
| Timescale zoom in / out | `Ctrl`/`Cmd` + `=` / `-` | 1 |
| Fit the programme to the window | `Ctrl`/`Cmd` + `0` | 1 |
| Fit the selection | `Ctrl`/`Cmd` + `Shift` + `0` | 1 |
| Scroll to today | `Ctrl`/`Cmd` + `T` | 1 |
| Scroll to the programme's start / finish | `Home` / `End` | 1 |
| Describe the selection | `Alt` + `Shift` + `D` | 1 |
| Quick-pan (hold) | `Space` + drag | 1 |

✅ **The Calendar and the Board, built 0.6.6.** With a task focused on the Calendar,
`Alt` + `Shift` + `←` / `→` moves it a day (the row above — one binding, its `when` is
`(timeline || calendar)`), `Alt` + `Shift` + `↑` / `↓` moves it a WEEK (up and down on a
month grid are the week before and after), and `Alt` + `Shift` + `=` / `-` makes it a working
day longer / shorter — the finish edge's drag (`row.resize`; plus and minus for length).
⚠ Not `Ctrl`/`Cmd` + `Shift` + arrow, which was the first choice: the grid reads that family
itself and §Reserved refuses it. With a card focused on the Board, `Alt` + `Shift` + `←` / `→`
moves it one lane (`board.moveCard`). On the grid these are the outline's chords (Outdent,
Indent, Move row up / down); `calendar` and `board` are surfaces of their own, resolved with
`grid` false, so the two readings never meet. Menus label them "(Calendar)" and "(Board)".

✅ *Fit the programme* and *Fit the selection* are the toolbar's and View menu's **Zoom to fit**
and **Zoom to selection** (`view.zoomToFit`, `view.zoomToSelection`, 2026-10-06): the chords go
through the same fit the buttons dispatch to, so a margin cannot differ between them. Zoom to fit
keeps the timeline's own margin (three days before the first bar, seven after the last, room for
its label); Zoom to selection fits every selected row — a range, and bars picked with
`Ctrl`/`Cmd` + click or a rubber band — keeping a twentieth of the span a side, at least a day. Since 2026-10-07 both also
zoom out just far enough to keep the fitted rows' right-hand labels on screen (a summary's name
ran off the edge); a label too long for any zoom is left to run on. Both respect
the zoom range the `+`/`−` buttons reach, and put the span's start near the left edge. **Zoom to
selection greys, saying why, with nothing selected**; the chord says the same sentence. No new
chord was added: `Ctrl`/`Cmd` + `0` and `Ctrl`/`Cmd` + `Shift` + `0` were already these two, and
on the web `Ctrl`/`Cmd` + `0` is the browser's zoom reset everywhere EXCEPT the focused timeline.

**The arrows are open item 5's answer, not a new one.** That item already ruled
the principle for the Board — *"arrows always move the grid selection behind the
view"* — and the Gantt is the same rows drawn differently, so it inherits it
rather than inventing a second model. `Shift` extends, as on the grid, so a
selection begun on the timeline can be handed straight to *Fit the selection*.

⚠ **Bare `←` and `→` are absent from the SELECTION, deliberately** — on the grid
they move between COLUMNS and the timeline has none, so a cell cursor nobody can
see is the wrong answer. They do not scroll either: **driven 2026-08-27, six `→`
presses with the timeline focused left `scrollLeft` at 0**, so the browser does
not pan a focused scroller for free the way an earlier draft of this paragraph
claimed. ✅ **`Alt`+`←`/`→` answers it**, and a keyboard-only user can pan.

**The `Alt`+`←`/`→` collision, and the modifier table already ruled it.** This
chord is *Collapse / expand the current row* on the grid (line 146) and *Pan the
timeline* here. That is not a clash to resolve: §Modifier philosophy gives `Alt`
to **"hierarchy AND timeline navigation"**, and the surface picks which half.
⚠ Every other arrow chord is taken on the grid too — `Ctrl`/`Cmd`+arrow is
jump-to-edge, `Alt`+`Shift`+arrow is indent/outdent and move-row — so a timeline
arrow binding is NECESSARILY a second meaning, and this is the one the document
reserved for it.

✅ **Driven 2026-08-27, and the collision resolves in BOTH directions.** Timeline
focused: `Alt`+`→` moves `scrollLeft` by exactly one step each press, `Alt`+`←`
returns it, and it clamps at 0 rather than scrolling negative — **with the grid's
row count untouched**. Grid focused: `Alt`+`←` collapses the row (visible rows
**9 → 2**) and `Alt`+`→` expands it back — **with the timeline's `scrollLeft`
untouched**. The same chord, two surfaces, neither leaking into the other.

**Moving a bar from the keyboard — `Alt`+`Shift`+`←`/`→`, ruled 2026-10-03.** Asked for as
`Alt`+`←`/`→`, which is taken on BOTH surfaces (pan here, collapse/expand on the grid). `Alt`+`Shift`
already means *move the thing* — on the grid it moves the ROW in the outline (indent, outdent, up,
down) — so on the timeline it moves the BAR in time, one day per press. The grid keeps its outline
meaning: the two surfaces never both match, because the grid's context is "not the timeline".
`Ctrl`/`Cmd`+`Alt`+arrow was the other candidate and was rejected: on Linux it is the desktop's own
workspace switch, and on macOS in a browser `Cmd`+`Option`+arrow changes tab.
A press moves the bar exactly as dragging it one day would — an unstarted task gains a
*Start no earlier than*, a started or finished one moves its actual dates, logic and the data date
stop it with a reason — and the notice at the foot of the window carries **Undo**. **One undo step
per press**, deliberately: folding rapid presses together would make what Undo reverses depend on
typing speed. There is no grid chord for it — every arrow chord there is taken — so from the grid
it is *Schedule ▸ Move a day earlier / Move a day later*, or the command palette (*Move a bar by
days…*).

✅ **Several bars at once, 2026-10-06.** With several rows selected — `Ctrl`/`Cmd`-clicked bars, a
`Shift`-click range, a rubber band, or a range in the grid — the same press moves every one of them
a day, each by its own rule and each stopped at its own limit, as ONE undo step with one notice
(*"Moved 3 tasks 2 days later; 1 stopped at its logic limit (Blinding)."*). Summaries and locked
rows are left alone. *Schedule ▸ Move a day earlier / later* act on the whole selection too. No new
chord: the command (`rows.move`) is reached through the same binding.

⚠ **One press is a QUARTER of the visible width**, which is the single judgement
call here. Days would move a different visible distance at every zoom, so the key
would feel different after every `Ctrl`+`=`; a fixed pixel count would crawl on a
wide monitor and lurch on a narrow one. Four presses move a full screen with a
quarter of overlap.

✅ **`Home`/`End` — RULED 2026-08-28. They move the VIEW, not the SELECTION.**
`Home` scrolls the programme's start to the left edge, `End` brings its finish to
the right edge.

⚠⚠ **This row exists because the ruling came FIRST and the code second, which is
the whole point of it being here.** They had been left out deliberately — on the
grid they are the first and last cell OF A ROW, the timeline has no cells, and
*"plausible is not ruled"*. Two readings were live and both were defensible:
**first/last ROW**, which is the grid's shape carried over, and **the ends of the
TIMELINE**, which is what `Home`/`End` mean on any horizontally scrolling
surface. The second was chosen for two reasons: it matches `Alt`+`←`/`→` panning
already living on this surface, and **it leaves the selection alone**, so a
reader can survey how far a programme runs without losing the row they were on.
The row reading cannot offer that — it necessarily moves you.

⚠ **The DISPLAYED rows, not every task.** A filtered or collapsed view's "end" is
the end of what is on screen; the span measured is the same one *Fit the
selection* uses, so the two surfaces cannot disagree about where a programme ends.

⚠ **`End` puts the day AFTER the finish against the right edge**, not the finish
day itself — a day occupies the band up to the next one, so scrolling to the
finish leaves the final bar one column off screen. That is the one thing `End`
exists to show, so it is pinned in `viewport.test.ts` with `scrollLeftToStart` as
the control: the two answers differ by exactly one viewport minus one day, and a
helper that returned the same number would make its own test vacuous.

⚠ **A programme with nothing scheduled has no ends and both keys do nothing** —
rather than scrolling to 0, which would read as *"`Home` worked and `End` is
broken"*.

✅ **DRIVEN 2026-08-28, and the collision resolves in BOTH directions.** Timeline
focused: `Home` → `scrollLeft` **42**, `End` → **663**, repeatable, and the
grid's selected ROW and COLUMN both untouched. Grid focused: `Home` returns the
cell cursor to the first column and `End` goes to the last, **with the timeline's
`scrollLeft` untouched at 663**. The same chord, two surfaces, neither leaking.
⚠ Both measured values equal what `scrollLeftToStart`/`scrollLeftToEnd` predict
from the live geometry, and at `End` the finish day's right edge lands flush with
the viewport's — where the left-edge alternative would have left it **32px off
screen**.

⚠⚠ **A CONTROL FAILED WITH ME, FOR THE FIFTH TIME IN THIS CODEBASE'S RECORD.**
The grid's `Home` first appeared to do NOTHING, which reads exactly like a
regression from the new binding. It was not: the selection was already on column
index 0, so `Home` had nowhere to go. **Move the cursor first, then test the key
that returns it** — a key that cannot be observed to move something is not a key
that failed.

⚠ `Ctrl`/`Cmd`+`Home`/`End` stay the GRID's *top/bottom of sheet* and are not
given a timeline meaning. One unruled pair at a time.

✅ **`Alt`+`Shift`+`D` — *Describe the selection*, RULED 2026-08-28. This closes
open item 4.**

⚠⚠ **IT EXISTS TO PAY OFF A SILENCE THIS DOCUMENT CHOSE.** The live region
rations — links always, progress and baseline only when they DEVIATE — and that
ruling has a stated cost: **a row saying nothing about its baseline is either ON
PLAN or NOT BASELINED, and a listener cannot tell which.** The chord says all of
it, every time, including the zeroes and the absences. ⚠ **The fix was never to
lengthen the announcement**, which is why this is a chord and not more words.

⚠ **Why `Alt`+`Shift`+`D`.** §Modifier philosophy gives `Alt` to *"hierarchy AND
timeline navigation"*, so it is already this surface's family; **D for
describe**; and no browser claims it on any platform, so the web surface is safe
where `Ctrl`/`Cmd`+`Shift`+`R` and `Ctrl`/`Cmd`+`Shift`+`D` are not — the first
is hard-reload and the second is *Duplicate row(s)* on line 142. ⚠ The one
argument against it, recorded rather than dismissed: `Alt`+`Shift` is otherwise
the OUTLINE family (indent/outdent, move row), so this is a letter joining an
arrow family. It does not collide, and no uncollided option was better.

⚠ **Pressing it twice must say it twice**, and that is not free: an `aria-live`
region speaks when its text CHANGES, so a repeat would announce once and then be
mute — reading as a broken key. `ScheduleView.tsx` alternates a zero-width space,
which readers do not pronounce.

⚠ **`↑`/`↓` and `Home`/`End` now have TWO handlers each** — `Grid.tsx` when the
grid holds focus, `ScheduleView.tsx` when the timeline does — and `HANDLED_ELSEWHERE`
names both files for all four.

✅ **DRIVEN 2026-08-28, with the fourth line that makes the other three mean
something.** On a bare row the short form said *"Excavate, 2026-01-05 to
2026-01-09, 1 successor"* and the chord said *"…no predecessors, 1 successor,
progress not measured, not baselined"* — **the silence resolved, which is the
entire reason it exists.** On a row loud in all four subjects the two sentences
were **IDENTICAL**, which is the property `selectionSpeech.test.ts` asserts,
confirmed in the running product. Pressing it three times alternated the DOM text
by one character while the spoken content stayed identical, so a repeat is
announced rather than swallowed. ⚠ Grid focused: the same chord touched nothing —
live region, selection, row count and edit state all unchanged, so it does not
reach *Duplicate row(s)* or the cell. ⚠⚠ **And then the same chord with the
timeline focused and nothing blocking FIRED** — without that line, every "nothing
happened" above is equally explained by an event that never arrived.


## Collaboration

| Action | Chord | Phase |
|---|---|---|
| Add a comment on the row | `Ctrl`/`Cmd` + `Alt` + `M` | 1 |
| Attach a file to the row | `Ctrl`/`Cmd` + `Shift` + `A` | 1 |
| Row history (§13.4) | menu | 1 |
| Send an update request (§11.4) | menu | 2 |

`Ctrl+Alt+M` is the word processors' new-comment binding, and comment-on-selection is the same
gesture in both.

## File and application

| Action | Chord | Phase |
|---|---|---|
| Open project / sheet | `Ctrl`/`Cmd` + `O` | 1 |
| **Save** | `Ctrl`/`Cmd` + `S` | 1 |
| New sheet | `Ctrl`/`Cmd` + `N` | 1 |
| Print / plot (§12.5–§12.11) — ✅ bound 2026-08-13 to `output.preview` | `Ctrl`/`Cmd` + `P` | 1 |
| Import (§17.1) | `Ctrl`/`Cmd` + `Shift` + `I` | 1 |
| Export (§17.2) | `Ctrl`/`Cmd` + `Shift` + `E` | 1 |
| Close the panel / cancel | `Esc` | 1 |

**⚠⚠ `Ctrl+S` SAVES A FILE. Corrected 2026-08-13 — this paragraph described a
product that was never built.** It read: *"`Ctrl+S` in a product with no save.
Sequence syncs continuously; there is nothing to save. The binding is kept anyway
and flushes any pending edit, then confirms with a transient 'All changes saved'
toast naming the time."* Three claims, and ✅ all three are false against the
code:

- **There is a save, on both surfaces.** `Mod+S` → `file.save` (`keys/defaults.ts`)
  → `sheetStore.save()`. On DESKTOP that writes a real `.ammg` — a SQLite database,
  through Rust's `ammg_write`. On WEB it hands the browser a `.ammg.json` download
  (`platform/file.ts`), because there is no path to write to.
- **Sequence does not sync continuously today.** A room is optional; A16 states that
  a project with no room is the ordinary solo desktop case, where **the file is
  all there is**. "Nothing to save" is exactly wrong there.
- **The toast does not exist.** `grep -rn "All changes saved" src/` returns
  nothing, and nothing else fires on save.

⚠ **`Ctrl+Shift+S` is Save as…**, and on desktop it opens the native file dialog.

⚠⚠ **A correction to this section's own first draft, made the same day.** It said
the menu "greys **Save** when `!hasTauri()`, so the menu item is web-disabled
while the binding still reaches the download path", and called that an
asymmetry. **There is no asymmetry.** The `MenuBar` branch reading
`file.save && !hasTauri()` returned **`true`** — the same value as the
fallthrough — so it never disabled anything. ✅ Driven on the web build: Save
renders `aria-disabled="false"` at full opacity, and only `Print / plot…` is
greyed. The dead branch is deleted.

⚠⚠ **"only `Print / plot…` is greyed" was true of the FILE menu and false of the
menu bar, and the difference matters.** Counted 2026-08-13: **58 of 131 items**
name an action nobody registered, so they all render disabled. Nearly all are
right to — spreadsheet import, Schedule XML export, the constraint verbs, calendars —
and greying an unbuilt feature is the same honest choice `panels.ts` makes with
`built: false`. ⚠ **Two were not**: `Print / plot…` named `layout.plot` while the
plot worked as `Report ▸ Preview output…`, and `View ▸ Reset layout` named
`window.resetLayout` while the capability was `workspace.reset` all along. Both
are wired now, and `ui/menuActions.test.ts` pins the remaining 56 so the next
misnaming shows up as a failure instead of blending into the crowd.

⚠ **A greyed control in front of an unbuilt feature is honest; one in front of a
working feature is a defect** — and nothing mechanical tells them apart. Only
reading each name and asking whether the capability exists under another one
does, which is how both of these were found.

⚠ **The question it was reaching for is still open, and is the owner's:** should
**Save** be offered on the web surface at all? It works there — `platform/file.ts`
hands the browser a `.ammg.json` download and treats that filename as the
document's identity from then on — so greying it would remove a built feature,
not hide a missing one. Deleting the dead branch was behaviour-preserving;
writing `false` in its place would not be.

✅ **The round trip is verified end to end (2026-08-13), which the SUITE CANNOT
DO** — it has no storage. Driven on the real desktop build: saved an 8-row
programme, confirmed the file is SQLite carrying `sheet_row` / `sheet_column` /
`sheet_history` / `sheet_comment`, **mutated a task name in the file on disk**,
reopened it, and saw the mutated name in the grid. Dates and durations survived,
including `7ed`.

⚠ **What was right, and is worth keeping**: thirty years of muscle memory will
press this key regardless, and a key that appears to do nothing reads as a
product that lost your work. That argument was used to justify a *cosmetic*
binding; the binding turned out real, and the argument now simply says why it
must never silently no-op.

**The `Esc` ladder — RULED 2026-08-27, because "the panel" meant two things.**
§Modifier philosophy gives `Esc` as *"cancel the edit, then close the panel, then
clear the selection"* and §Suite-consistent adds *"layered innermost-first"*.
Neither said whether **the panel** is a modal dialog or a dock panel. It closed a
modal and closed no dock panel at all — sixteen rail panels with no `Escape`
handler between them — while `keys/defaults.ts` recorded the rung as deferred:
*"not this file's — panels close from their own handlers."* They never grew one.

**Ruled: it means whatever is innermost, so both.** The order, which is the
ruling and not an implementation detail:

| | rung | who answers |
|---|---|---|
| 0 | focus is in the menu bar | it closes one level of menu itself — §Menu bar below (added 2026-10-02) |
| 1 | a modal dialog is open | it closes itself — `common/Dialog.tsx`, the licensing overlays |
| 2 | a timeline drag is in progress | it cancels itself — `Gantt.tsx` |
| 3 | a cell edit is in progress | `Grid.tsx` cancels the edit |
| 4 | a dock panel is in front | the shell closes it — **the only new rung** — ⛔ **never the Schedule** (ruled 2026-09-24: `Esc` in the grid closed the grid; it now falls through to 5). ⚠ A **presenting** Milestone Map leaves presentation mode instead and stays open (`spec.md` §6.5, 2026-10-02) — presentation is a state of the panel, so it is innermost; a second `Esc` closes it. ⚠ Likewise the **Schedule or Calendar showing the look-ahead** leaves look-ahead mode and closes nothing (`spec.md` §5.5, 2026-10-03, `escapeLeavesLookAhead`) — with another panel in front, that panel closes first. ⚠ And before even that, the **Schedule showing a trace** (Trace drivers / Trace successors, 2026-10-03, `escapeClearsTrace`) clears the trace and closes nothing — the trace is drawn over whatever the schedule shows, look-ahead included, so it is the innermost mode |
| 5 | otherwise | `Grid.tsx` collapses the selection |

⚠⚠ **Rung 4 MAY DECLINE, and the ladder then falls through to 5.** The dock
refuses to close its LAST panel — *"never leave the window empty… reads as a
crash"* — and that rule is not suspended because the key came from a keyboard.
**A rung that swallows a key it did not act on is a dead chord wearing a ladder.**

⚠ Rungs 1–3 are CHECKED AND DEFERRED TO, never reimplemented. Two of them listen
on `window` and register later than the shell does, so the shell cannot rely on
event order to protect them — it asks the DOM (`[aria-modal]`, `[data-dragging]`)
and the store (`editing`), and gets out of the way.

✅ **Driven 2026-08-27, with the control that makes it mean anything.** Two panels
open: a modal open → **not closed**; a timeline drag → **not closed**; a cell edit
→ **not closed**; **then the same keystroke with nothing blocking → CLOSED.**
Without that last line every "not closed" above could equally have been an event
that never arrived — which has been the wrong answer four times in one day.
⚠ And with one panel left, `Esc` declined AND the keystroke still reached the
grid, so rung 5 got it.

⚠ **Rung 0 was found by building the menu bar's keys, not designed in advance.**
The shell's ladder listens in the CAPTURE phase, so it hears `Esc` before the menu
bar does: with a dock panel in front, backing out of a menu closed the PANEL and
left the menu open. It is asked of the event's target (`escLadder.ts`,
`escapeBelongsToMenuBar`), the same way rungs 1–2 ask the DOM.

## Menu bar

The in-window menu bar (Windows, Linux, and the web build — on macOS the desktop
build puts the same menus in the system bar, and the OS owns its keys) follows
the desktop menu-bar convention. Built 2026-10-02; the rules live in
`ui/menuNav.ts` and are tested there.

| Key | In the menu bar |
|---|---|
| `F10`, or `Alt` pressed and released alone | Focus the first title (File). Pressed again: leave, focus goes back |
| `Alt` + underlined letter | Open that menu — **F**ile, **E**dit, **I**nsert, **D**ata, **S**chedule, **R**ules, **V**iew, Re**p**ort, **T**ools, **H**elp |
| `←` / `→` on a title | The previous / next title, wrapping |
| `↓`, `Enter`, `Space` on a title | Open it on its first enabled row (`↑`: its last) |
| `↑` / `↓` in a menu | The previous / next enabled row, wrapping. Greyed rows and separators are skipped |
| `→` in a menu | Open the row's submenu (Export ▸) on its first enabled row; on a row with no submenu, the next menu |
| `←` in a menu | Close the submenu back to its row; in a top-level menu, the previous menu |
| `Home` / `End` | The first / last title, or the first / last enabled row |
| a letter, in an open menu | The next enabled row starting with it |
| `Enter` / `Space` on a row | Run it — exactly what clicking it does |
| `Esc` | Close ONE level: submenu → its row → its menu's title → out of the bar, focus back where it was |
| `Tab` | Leave the bar, closing everything; focus moves on to the next control |

⚠ **These are the bar's own control flow, like the grid's arrows, not registry
bindings** — which is why this table is not in the `Action | Chord | Phase`
shape `keymapCoverage.test.ts` reads. Two consequences, both deliberate:

- **A person's own binding wins.** `F10` is free in the shipped keymap and
  `reserved.ts` does not refuse F-keys; if someone binds `F10` (or an
  `Alt`+letter) the bar asks the registry first and steps aside.
- **`Alt`+letter is a mnemonic only with NO other modifier.** `Alt`+`Shift`+`D`
  (*Describe the selection*), `Ctrl`+`Alt`+`M` (comment) and AltGr (which Windows
  reports as `Ctrl`+`Alt`) are untouched, and `Alt` with an arrow is still
  hierarchy and timeline navigation (§Modifier philosophy). A bare `Alt` is
  recognised by what did NOT happen: any key pressed while it is held (`Alt`+`←`
  collapsing a row), a pointer press (`Alt`-drag of the fill handle) or the window
  losing focus (`Alt`+`Tab`) makes the release mean nothing.

⚠ **Not on macOS for `Alt`**: Option+letter TYPES there (`é`, `ƒ`), and bare
Option is a modifier and nothing else. `F10` still works on the web build on a Mac.
⚠ Nothing here fires while a modal dialog is open.
⚠ The underlined letters show only while the bar is in use or `Alt` is held.
⚠ Disabled rows are SKIPPED rather than focused (WAI-ARIA permits either); a
developer build's greyed inventory would otherwise cost a dozen presses to step
past. The pointer still shows why a row is greyed.

✅ **Driven 2026-10-02** — `tools/probes/menu-keyboard-navigation.steps.mjs`:
F10 → File; arrows wrap across the titles; `↓` on Edit with nothing to undo lands
past the greyed Undo and Redo; File ▸ Export ▸ CSV… run by `Enter` puts the CSV
on screen; the `Esc` chain closes one level at a time and ends back in the grid;
and with the row-detail panel in front, backing out of a menu leaves it open
while the same `Esc` pressed in that panel closes it (the control).

## Mouse

| Gesture | Action | Phase |
|---|---|---|
| Click | Select cell | 1 |
| Double-click | Edit cell | 1 |
| Drag | Select a range | 1 |
| `Shift` + click | Extend selection | 1 |
| `Ctrl`/`Cmd` + click | Add to selection | 1 |
| Right-click | Context menu | 1 |
| Drag the **fill handle** | Fill the series (§3.2) | 1 |
| `Alt` + drag the fill handle | Fill by calendar days rather than working days | 1 |
| Double-click the fill handle | Fill down to the adjacent column's extent | 1 |
| Drag the **row gutter** | Reorder, children following | 1 |
| Double-click the row gutter | Open the row detail panel | 1 |
| Drag a **column edge** | Resize | 1 |
| Double-click a column edge | Autofit width | 1 |
| **Wheel** | Scroll vertically (the rows) | 1 |
| `Shift` + wheel | Scroll horizontally — over the timeline, pan it. A sideways trackpad swipe pans natively | 1 |
| `Ctrl`/`Cmd` + wheel, or a trackpad **pinch** | Timescale zoom, cursor-anchored — over the timeline only | 1 |
| **MMB drag** | Pan the timeline | 1 |

### Gantt-specific

| Gesture | Action | Phase |
|---|---|---|
| Drag a bar | Move the row — on an auto-scheduled row not yet started, sets Start No Earlier Than at once (§4.6), with a notice and **Undo**; never earlier than its logic allows. A **started** row moves its Actual start; a **finished** row moves Actual start and Actual finish together — never past the data date (today without one) | 1 |
| Drag a bar's edge | Change duration — except on a **finished** row, where the start edge moves the Actual start and the finish edge the Actual finish, and the **start** edge of a started row, which moves its Actual start | 1 |
| `Esc` during a bar drag | Cancel it — nothing written | 1 |
| Drag the progress handle | Set % complete (duration) | 1 |
| Drag from one bar to another | Create an FS relationship | 1 |
| `Shift` + drag between bars | Choose the relationship type | 1 |
| Double-click a relationship line | Edit type and lag | 1 |
| Double-click a bar | Open the row detail panel | 1 |
| Double-click a **summary** bar | Zoom to its span — *Zoom to selection* for that one row | 1 |
| `Ctrl`/`Cmd` + click a bar | Add it to the selection, or take it out | 1 |
| `Shift` + click a bar | Select every row from the last one clicked to this one | 1 |
| Drag on **empty** timeline space | Draw a box; every bar it touches is selected (`Ctrl`/`Cmd` or `Shift` held adds; `Esc` puts the old selection back). Past the timeline's edge it scrolls, faster the further past | 1 |
| Drag one of **several selected** bars | Move them all by the same days, each by its own rule — one undo step; `Esc` cancels | 1 |
| Right-click a bar | The bar menu. It selects the bar's row, unless the bar is inside a selection of several, which is kept | 1 |
| Right-click **empty** timeline space | *Copy Gantt as image* and *Export Gantt as PNG…* | 1 |
| Drag a **later piece** of a split bar | Lengthen or shorten that pause (at least a day); the first piece moves the whole task | 1 |
| Click a cell or bar while *Copy formatting* is on | Paint that row; `Shift` + click paints a range. Single use, or until `Esc` after a double-click on the toolbar's brush | 1 |

✅ **The wheel and the bar drag, built and driven 2026-10-03 (decided that day)** —
`tools/probes/gantt-wheel-drag.steps.mjs`.

- **`Ctrl`/`Cmd` + wheel zooms at the pointer**: the date under the cursor stays under
  it (driven: day 11.000 → 10.994 over three notches). A pinch arrives as a `Ctrl`
  wheel in every browser, so it is the same gesture, and its many small deltas
  compound smoothly; a mouse notch is clamped to one `+`/`−` step. The header tiers
  follow (driven: week / day → month / week → quarter / month → year / quarter →
  year / year), and the toolbar's *Auto — …* label with them, because it is the same
  zoom the `+`/`−` buttons and `Ctrl`/`Cmd` + `=` / `-` write. The listener is on the
  timeline, so `Ctrl` + wheel over the grid never zooms the Gantt; it calls
  `preventDefault` so the page itself does not zoom. ⚠ At the ends of a short
  programme there may be nothing left to scroll, and there the anchor slides.
- **`Shift` + wheel pans** the timeline; a plain wheel still scrolls rows.
- **A bar drag no longer asks.** It commits as one undo step and a notice at the foot
  of the window says what was written, with **Undo** (offered only while nothing else
  has been committed since). Dragged earlier than its predecessors allow, the bar stops
  at the earliest date logic permits and the notice says why — *"Can't start before
  2026-01-12 — waiting on Excavate."* While a move or an edge is held, every row whose
  dates would change is drawn as a ghost at its new place, the original faded; `Esc`
  cancels and leaves no trace. A summary bar refuses the drag and says why on hover.
- **A started or finished bar moves its actual dates** (decided 2026-10-03 —
  `tools/probes/gantt-actual-drag.steps.mjs`). Driven on the worked example: Schedule ▸
  Mark complete on Excavate, drag it two days earlier → Actual start / finish
  2026-01-05 / 09 → 2026-01-03 / 07, no constraint, one undo step, notice *"Excavate:
  Actual start moved to 2026-01-03, actual finish to 2026-01-07."*, Undo restores. A
  started Blinding dragged two days later → Actual start 2026-01-14. With a data date
  of 2026-01-15, dragged ten days later, the ghost stops at the data date and the
  notice opens *"The actual start can't be later than 2026-01-15 — that is the data
  date…"*. Its finish edge still writes a duration (2d → 4d) and no actual finish.

### Board and Calendar

| Gesture | Action | Phase |
|---|---|---|
| Drag a card between lanes | Write the grouping column's value — **never a date** (§6.3) | 1 |
| Drag a card within a lane | Reorder | 1 |
| Drag a calendar item | Reschedule — the same flow as a Gantt bar: no prompt, a notice with Undo (§4.6) | 1 |

---

## Suite-consistent bindings

These mean the same thing in Redline, Draft and Sequence. Changing one changes all
three, and any divergence belongs in the table below it.

| Chord | Meaning |
|---|---|
| `Ctrl`/`Cmd` + `Z` · `Shift+Z` | Undo · Redo |
| `Ctrl`/`Cmd` + `C` / `X` / `V` | Copy / Cut / Paste |
| `Ctrl`/`Cmd` + `A` | Select all |
| `Ctrl`/`Cmd` + `O` / `S` / `P` | Open / Save / Print-plot |
| `Ctrl`/`Cmd` + `Shift` + `I` / `E` | Import / Export |
| `Ctrl`/`Cmd` + `=` / `-` / `0` | Zoom in / out / fit |
| `Ctrl`/`Cmd` + `,` | Settings |
| `Space` + drag · MMB drag | Pan |
| Wheel | Zoom or scroll the primary surface |
| `Esc` | Cancel, layered innermost-first |

## Known divergences from the rest of the suite

| Chord | Here | Elsewhere | Why |
|---|---|---|---|
| bare letters | Edit the cell | Redline: tool activation | §The fork |
| `F9` | Recalculate | Draft: grid snap | The spreadsheets' binding for the exact feature |
| `F3`, `F7`, `F8` | Unbound | Draft: drafting toggles | No equivalent modes. Left free rather than repurposed, so a Draft user's fingers hit nothing rather than something wrong |
| `F10` | Focus the menu bar (§Menu bar) | Draft: a drafting toggle | Was unbound for the reason above. Given to the menu bar 2026-10-02 because that is what `F10` means on every Windows and Linux desktop — a Draft user's fingers now land on the menus, which is nothing they can damage |
| `Ctrl` + `L` | Link rows FS | Redline: `L` is the line tool | Different modifier, no real collision |
| `Alt` | Hierarchy and timeline | Redline: viewport nav on Alt/Ctrl per platform | Sequence does not swap by platform — `Ctrl+arrow` is jump-to-edge everywhere |
| `Ctrl` + `Y` | Redo, bound as `mod`+`Y` | Win/Linux convention is a literal `Ctrl`+`Y`; macOS has no `Cmd`+`Y` redo | **Ruled 2026-08-27.** Line 133 spells a literal `Ctrl` where every neighbouring row spells `Ctrl`/`Cmd`, and the registry binds `mod`+`Y` — which is `Cmd`+`Y` on macOS, where that is not the alias. Kept, and recorded here rather than "fixed": redo is reachable on every platform by `Ctrl`/`Cmd`+`Shift`+`Z`, the alias is a convenience for Windows and Linux muscle memory, and nothing on macOS claims `Cmd`+`Y`. The cost of the divergence is one harmless extra chord on one platform; the cost of a literal-`Ctrl` binding is a special case in the registry for no user-visible gain |

## Reserved, and deliberately unbound

- **Every bare printable key** — reaches the cell (§The fork).
- **`Delete`** — clears contents, never removes a row.
- **`F1`–`F8`, `F11`–`F12`** — unbound. `F1` when a help system exists.
  `F10` focuses the menu bar (§Menu bar) — and still yields to a person's own
  binding on it.
- **`Ctrl`/`Cmd` + `W` / `Q` / `T` / `N` in the web surface** — belong to the
  browser and are not captured. The desktop surface binds `Ctrl+N`; the web
  surface does not, and uses the New button. A web app that fights `Cmd+W` loses.

⚠ **The rebinding screen (ROADMAP 2.9) enforces this list on a person's own
bindings too** — `src/keys/reserved.ts` refuses every bare printable key (Shift
included), `Delete`/`Backspace`, every chord `HANDLED_ELSEWHERE` names, the
grid's `Ctrl`/`Cmd`/`Shift` + arrow families, and the browser's four on the web.
⚠ **The F-keys are NOT refused there**: "unbound" above is read as a rule for the
SHIPPED keymap, and a person may give `F5` a meaning on their own machine. That
is a ruling awaiting confirmation, and it lives in one function.

## Known open items

1. **The keybinding registry itself.** ~~Bindings must be data, not code, on
   Draft's `keybindings.json` cascade. Until it exists this file is a
   specification and nothing more.~~ **Partly built, 2026-07-28** — `src/keys/`
   implements the cascade (layers, `when` clauses, `-command` unbinding,
   per-platform `mod`), and the grid, the command palette and the app shell all
   resolve through it. ⚠⚠ **AND THE USER LAYER IS BUILT — this said *"nothing
   reads a `keybindings.json` yet, so the cascade currently has exactly one
   layer"* and both halves are FALSE.** `state/keybindingsStore.ts` reads the
   persisted bindings through `configLoad` (the config dir on desktop,
   `localStorage` in the browser) and calls `keys.applyLayer({ name: "user" })`;
   `App.tsx` hydrates it at startup, and `ui/ShortcutsSettings.tsx` is the
   rebinding UI. ⚠⚠ **The literal string `keybindings.json` appears nowhere in
   `src/`** — the store spells it `CONFIG_NAME = "keybindings"` — **so a grep for
   the filename says "not built" about a feature that ships.**
   `src/keys/defaults.ts` is the machine-readable transcription of the tables
   below, and its `UNWIRED` list names every binding here that is specified but
   not yet dispatchable, with the reason. ⚠ **This file remains the authority** —
   change a binding here first, then the transcription.
2. **`Ctrl+Shift+W` for My Work** collides with browser close-window on some
   platforms. Needs a second look when the web surface is real; `Ctrl+Shift+M`
   is the likely answer, which then wants `Ctrl+Alt+M` for comments to move.
3. **Numeric-keypad bindings** for date and duration entry — unexplored, and
   plausibly valuable for the people entering a thousand rows.
4. **Screen-reader and keyboard-only navigation of the Gantt** — the timeline had
   no keyboard model at all. ✅ **Largely CLOSED 2026-08-27.** The Gantt is a
   focusable surface (`tabIndex`, `data-surface="timeline"`, a `:focus-visible`
   ring); `shellContext()` distinguishes it from the grid; **six chords** are
   bound (zoom in/out, fit the programme, fit the selection, scroll to today, and
   §Schedule's scroll-to-selection); **`↑`/`↓` move the selection**, per open item
   5; and a `role="status"` live region announces the selected row **with the
   dates the engine DERIVED**.

   ⚠⚠ **The announcement says the schedule and nothing else, deliberately.**
   Every other fact the Gantt draws is a re-presentation of rows the grid already
   exposes semantically, so a parallel ARIA tree of every bar would duplicate the
   accessible surface that exists — in the harder-to-maintain half. A row's start
   and finish are **not cells** (A5) and are off screen in the default column
   set: that is the one thing only this surface can say.

   ✅ **CLOSED 2026-08-28, except for one named successor.** The four things
   this paragraph listed are done: `Alt`+`←`/`→` pans (2026-08-27), `Home`/`End`
   are RULED and built (see §Timeline navigation), and the LINKS, the progress
   line and the baseline comparison are now announced — *"2 predecessors,
   1 successor, 3 days behind the data date, 4 days late against baseline"*.

   ⚠⚠ **The announcement RATIONS, and the rationing is the ruling.** Everything
   that applies to a row, spoken on every arrow press, is complete and unusable —
   a reader stepping twenty rows hears several hundred words. So **links are
   always stated, because a count is two words and a dependency is never noise;
   progress and baseline are stated only when they DEVIATE.** On an on-plan
   programme every row reads exactly as it did before, and every kink in the
   chart has a sentence — the same rule §4.7 draws the progress line by, said out
   loud. `render/gantt/selectionSpeech.ts` holds it, tested.

   ⚠⚠ **THE ACCEPTED COST, AND IT IS NOW PAID:** silence is ambiguous — a row
   saying nothing about its baseline is either ON PLAN or NOT BASELINED and a
   listener cannot tell which. **The fix was never more words in that sentence.**
   ✅ **`Alt`+`Shift`+`D` — *Describe the selection* — RULED AND BUILT the same
   day**, and it states every clause the short form omits, zeroes and absences
   included. `selectionSpeech.test.ts` asserts that correspondence field by
   field, so the two forms cannot drift into being different descriptions of one
   row.

   ✅✅ **OPEN ITEM 4 IS CLOSED.** Focusable (2026-08-27), navigable
   (2026-08-27), announced and describable (2026-08-28).

   ⚠ **ONE SUCCESSOR, and it is a SPECIFICATION question rather than an
   accessibility one:** the live region names the selected ROW only, so a reader
   surveys a programme by stepping through it. A summary utterance — *"18 rows,
   4 late, 2 critical"* — is the obvious answer and is **unruled**: what counts as
   worth summarising is a product decision nobody has made, and the whole lesson
   of the ration above is that *"say everything"* is not it. ⚠ It is deliberately
   NOT filed as a defect. **A false open item looks like diligence and is harder
   to spot than a false refusal.**

   ✅ **AND THE GRID IS A REAL `role="grid"` NOW — 2026-08-27.** It was found by
   looking beside the Gantt: the timeline announced itself and the pane next to it
   was an unnamed `generic`, and **arrowing through it announced NOTHING** —
   selection running *Substructure → Blinding* in silence, on the product's
   primary surface. It now carries `grid` / `row` / `columnheader` / `rowheader` /
   `gridcell`, `aria-rowcount`/`aria-colcount`, `aria-sort` on a sorted column,
   and **`aria-activedescendant` onto the selected cell** — so a reader is told
   which cell is active without focus ever leaving the container.
   ⚠⚠ **THE COUNTS ARE THE POINT UNDER VIRTUALISATION:** only visible rows are in
   the DOM, so without `aria-rowcount` a reader is told a 400-row programme has
   eleven rows, confidently and wrongly. `aria-rowindex` is a LINE index for the
   same reason — group headers occupy row positions.
   ⚠ `role="button"` moved off the §3.4 group header bar and onto the chevron
   inside its gutter cell: a button among a grid's children says the structure is
   broken exactly where grouping is in use. **The whole bar still toggles for a
   mouse** — only what assistive technology is told changed.
   ⚠ **Driven end to end.** `↓` moves the active cell *Substructure → Excavate*
   (`aria-rowindex` 2 → 3); `→` moves it along the row to *Duration* `5d` and then
   *Start* `2026-01-05`, which reports `aria-readonly`; the column header at each
   `aria-colindex` is the column the value is actually in — **1 Row number, 2 Task
   name, 3 Duration, 4 Start** — so the off-by-one that would have misreported
   every value is disproven rather than assumed.
5. **Per-view binding overrides** — should the Board rebind arrows to move
   between cards? Currently no; arrows always move the grid selection behind the
   view.
