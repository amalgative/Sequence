# Amalgative Sequence — Behaviour Spec

> **What this is.** The canonical description of *what Sequence does* — the data
> model as the user meets it, the scheduling rules, the views, and the workflows
> around them. One section per subsystem.
>
> **What this is not.** It says nothing about *how* anything is implemented. No
> rendering strategy, no data structures, no libraries, no file formats, no
> agent/subagent decomposition. Architecture will live in `plan.md` when there is
> one, as it does for Draft.
>
> **Provenance.** Supersedes the 29-line §10 sketch of the same name, archived in
> git at `3713442`. The behavioural intent survived — parametric data-driven
> styling (§11.5), media anchors and timeline underlays (§6.6), suite
> interoperability (§16). The technology prescriptions did not, and are not
> preserved as requirements.
>
> **Reference model.** The hosted spreadsheet for the data-entry surface, the
> established enterprise CPM scheduler for the scheduling substance, the kanban
> board and issue tracker for the board and workflow surface. Where the
> spreadsheet and the scheduler conflict, §0.1 says which wins and why.
>
> **The name.** Settled as *Sequence*. *Plan* was rejected: in AEC "the plans" means
> the drawings, and the flagship product is a plan viewer — "open the plans in
> Redline" versus "open it in Plan" is a collision that never stops costing.
> *Track* and *Program* were considered; *Track* narrows to monitoring and
> undersells §7–§10, *Program* is UK/AU-only and collides with software usage.

---

## The familiarity principle

Sequence's market position is **the CPM schedule that a project engineer will
actually keep updated.**

The established CPM schedulers have the scheduling substance — logic, float,
baselines, delay analysis — and are operated by a trained scheduler, once a month,
in a room nobody else enters. The hosted spreadsheet has the input surface
everyone can use on day one, because it is a spreadsheet, and nothing else about it is a schedule:
no float, no calendars, no baseline that means anything, no critical path you'd
put in front of a claim.

The gap is the product: **a spreadsheet on the surface, a real CPM engine
underneath.** Everything the team touches daily — adding rows, typing dates,
dragging a card, ticking a box, filling in a form — must feel like a
spreadsheet. Everything the schedule is judged on — the forward and backward
pass, float, baselines, progress override, the critical path — must be correct
enough to defend.

Three tiers:

**Tier 1 — Inherit (from the spreadsheet).** The grid interaction grammar: cell
editing, keyboard navigation, the fill handle, paste from a spreadsheet, column types,
indent/outdent for hierarchy, right-click menus, filters, sort, freeze,
conditional formatting. This is where the muscle memory lives, it costs little
to match, and getting it wrong is what makes a tool feel like enterprise
software. Deviate here only with a strong reason.

**Tier 2 — Cover (from the CPM schedulers).** The scheduling substance most projects actually
need: four relationship types with lag, working calendars, constraints,
forward/backward pass, total and free float, named baselines, progress with a
data date, resource assignment, cost loading. Breadth over depth — a scheduler
blocked by missing FF logic or a missing baseline stops evaluating, but almost
nobody misses the long tail of an enterprise scheduler.

**Tier 3 — Drop or modernize.** The established schedulers carry thirty years of scaffolding
that exists because removing it would break old files. Sequence has no old files.
See §0.1.

The test for any divergence: *would a project engineer who has used both, on
encountering this, be annoyed for ten seconds and then prefer it — or be
confused and go back to the spreadsheet they were emailing around?* The first is
fine. The second is the whole failure mode.

**The corollary that governs every design decision below:** a schedule that is
correct and three weeks stale is worth less than a schedule that is approximate
and current. Where rigour and update-friction conflict, reduce friction and make
the rigour *visible* (§4.9, §5.4) rather than mandatory.

## 0.1 Legacy explicitly not carried over

| Legacy | What Sequence does instead |
|---|---|
| The enterprise scheduler's four parallel hierarchies (EPS, OBS, WBS, Project) | One containment tree: Workspace → Project → Sheet → Row. WBS is just row hierarchy (§1.3) |
| Three overlapping tagging systems (Activity Codes, UDFs, Project Codes) | One thing: columns (§2). A code is a dropdown column; a UDF is any other column |
| `% Complete` meaning duration, physical or units depending on a hidden per-task setting | Three separate named columns — **% Complete (Duration)**, **% Complete (Physical)**, **% Complete (Units)**. Never one ambiguous number (§4.7) |
| The desktop scheduler's manual/auto scheduling as a hidden per-task mode that silently stops honouring logic | A visible **Scheduling** column, and a warning glyph on any manual row whose dates contradict its own logic (§4.6) |
| Task Inspector — drivers technically available, practically invisible | The **Why is this date?** panel, always one click from any row, showing the driving chain, binding constraint, calendar and float (§4.9) |
| A separate network / PERT diagram as the place logic is read | Logic is read where the row is. The Gantt draws the dependency arrows, and **Why is this date?** (§4.9) names the driving predecessor with its relationship and lag, gives the slack on every non-driving one, and walks the driving chain to the project finish one hop at a time. **What is not carried over is the diagram, not the reading it exists for** — a boxes-and-arrows page that has to be laid out, scrolled and re-found is the least direct route to a question always asked about one row |
| Global vs project vs resource calendar sprawl | One project calendar plus named exception calendars, assignable per row and per resource (§4.1) |
| Baseline as a single whole-project snapshot | Unlimited named baselines, timestamped and attributed, capturable over a selection (§5.1) |
| Resource levelling as one opaque button that scrambles the schedule | Levelling produces a **proposed diff** — every move, with its reason — that you accept whole, in part, or not at all (§7.6) |
| Layouts and filters saved per-user, unshareable | Views are first-class shareable objects (§6.8) |
| `.mpp` / `.xer` as the interchange format | Our own format is the interchange. `.xer`, Schedule XML, CSV and XLSX are **imported and exported**, with an honest fidelity table (§17.3) |
| Per-seat licensing for people who only look at the thing | Viewers and commenters are free. Form submitters need no account at all (§14.3) |
| A "resource" being a person, a crew, a machine and a bag of cement in one undifferentiated list | Typed resources — Person, Crew, Equipment, Material — with the attributes each actually has (§7.1) |
| Printing a Gantt by exporting an image and apologising | Plotting is a first-class output with page setup, tiling, title block and legend (§12.5–§12.11) |

Nothing in this table is load-bearing for a scheduler's workflow. Everything in
Tier 2 is — do not confuse the two.

## Conventions

- **Sheet** is a table of rows. **Row** is one record — a task, a punch item, an
  RFI, depending on the sheet. **Column** is a typed field. **View** is a saved
  way of looking at one or more sheets.
- **Working day** means a day the applicable calendar marks as working. Plain
  `d` durations consume working days; `ed` (elapsed) durations consume calendar
  days and ignore all calendars (§4.2).
- **Dates are inclusive.** A task starting Monday with a 5d duration finishes
  Friday, not the following Monday. Finish dates display as the end of the
  working day unless hour-precision is enabled.
- **Data date** (XER usage) and **status date** (Schedule XML usage) are the same thing.
  This spec says *data date*; the UI accepts both as search terms.
- **Positive variance is late.** Every variance column in this spec is
  `actual − baseline`, so `+3d` means three days behind. This is stated once
  here and applies everywhere.
- Unresolved questions are marked **[OPEN]**.

---

# 1. Objects and hierarchy

## 1.1 The containment tree

```
Workspace              billing, members, resource pool, rate tables, templates,
                       branding, cost codes (§8.3)
  └ Project            calendar, data date, baselines, permissions
      └ Sheet          columns, rows, views
          └ Row        cells, comments, attachments, history
```

Reports, dashboards, forms and automation rules live at workspace or project
level and may draw across sheets. They are not children of a sheet.

⚠ **Cost codes moved to Workspace on 2026-08-12**, resolving a contradiction with
§8.3 ("a workspace-level coded list") and §18.1's scope table, which both placed
them there while this tree placed them under Project. The tree was the outlier and
is corrected. ⚠ A **project override** — a firm's chart of accounts, varied by a
job under §18.1's "anything a job legitimately does differently" — remains the
likely eventual shape and is not built: §18.1's project rung does not exist yet.

⚠ **`calendar` above is a project's CHOSEN calendar, not the named list.** §18.1
puts named calendars (§4.1) at Workspace, and this line is about which one a job
runs on. Left as it is rather than swept up with the cost-code fix, because that
distinction is real and the wording is not obviously wrong.

A **workspace** is the firm or the division. A **project** is the job. Most
firms will run one workspace; multi-workspace exists for joint ventures and for
firms that need hard separation between clients.

## 1.2 Sheets are not all schedules

A sheet starts as a plain typed table — a spreadsheet-style list. Punch lists,
RFI registers, submittal logs, risk registers and equipment lists are sheets and
never need a date engine.

**Enabling the schedule** on a sheet adds the system columns (§2.3), makes the
Gantt and Calendar views available, and puts the rows under the scheduling
engine (§4). This is a per-sheet toggle, reversible, and it is the only thing
separating a task list from a programme.

A project may hold many scheduled sheets. Dependencies may cross sheets within a
project (§4.4); cross-*project* logic is **[OPEN]** and deliberately deferred —
it is where enterprise schedulers get complicated and where most firms don't need to go.

## 1.3 Row hierarchy is the WBS

Rows indent under other rows. There is no separate WBS object, no separate
outline structure, and no "summary task" type to create.

**Row role is emergent, never declared:**

| Condition | Role | Behaviour |
|---|---|---|
| Has children | **Summary** | Start = earliest child start, Finish = latest child finish, Duration derived, % complete and cost roll up weighted (§4.8). Its own date cells become read-only and show the rolled value |
| Duration = 0 | **Milestone** | Rendered as a diamond, occupies a single point in time, may carry logic on both sides |
| Otherwise | **Task** | The normal case |

Indenting a row under a plain task turns that task into a summary immediately;
its typed dates are retained but greyed and re-derived. Outdenting the last
child restores them. This roundtrip must be lossless — a user who indents by
accident and outdents back has lost nothing.

Depth is unbounded. A **WBS Code** column (auto-generated, `1.2.3` style,
optionally with a project prefix) is available on any hierarchical sheet and
renumbers on reorder.

## 1.4 Row identity

Every row has a stable identifier that survives reorder, indent, sort, move
between sheets, import and export. Predecessor references (§4.4), links,
comments, automation targets and external references all bind to it, never to
the visible row number.

The visible **row number** is positional and changes constantly. Predecessor
cells *display* row numbers because that is what people can read, but store
identity — reordering a sheet never rewires the logic.

A row's **place among its siblings** is held apart from its identity, and stays
short: it does not grow as rows are appended or pasted, so ordering a
10,000-row programme costs a few characters a row (2026-10-06 — before, it grew
a character every few rows and was most of a large file). A file saved with long
placements opens in exactly the same order; an unshared one is compacted as it
opens and the next save writes the smaller file. **A shared sheet keeps the
placements it has**, because rewriting every row's place would send every
collaborator a change to every row.

---

# 2. Columns and data types

## 2.1 Type list

| Type | Notes |
|---|---|
| **Text** | Single or multi-line. Optional character limit |
| **Number** | Precision, thousands separator, optional unit suffix |
| **Currency** | Workspace currency (§8.7). Right-aligned, symbol per locale |
| **Percent** | Stored 0–1, displayed 0–100 |
| **Date** | Date, or date+time where the sheet enables hour precision |
| **Duration** | Accepts `5d`, `40h`, `2w`, `3ed` (§4.2) |
| **Checkbox** | |
| **Dropdown** | Single or multi-select. Values are a managed list with per-value colour |
| **Contact** | One or many people. Resolves against workspace members and external contacts |
| **Symbol** | Icon sets — RYG traffic light, RYGB, stars, effort bars, flags, priority arrows |
| **Attachment count** | Read-only, derived. ⚠ Not yet live — §13.2's attachments are unbuilt |
| **Comment count** | Read-only, derived from §13.1's threads. Excludes deleted comments, which are tombstones rather than absences. A count of zero renders **blank**, not `0` |
| **Formula** | §3.6 |
| **Auto-number** | Configurable prefix and padding — `RFI-0042` |
| **Created by / Created at / Modified by / Modified at** | Read-only, system-maintained |
| **Link to sheet** | A reference to one or more rows on another sheet, rendered as a chip. The referenced row's key fields are readable in formulas |
| **Predecessors** | §4.4. Only on scheduled sheets |
| **Resource assignment** | §7.3. Only where resourcing is enabled |

## 2.2 Column behaviour

- **Insert, rename, hide, reorder, freeze, resize, delete.** Freeze applies to a
  count of leading columns; the frozen block is always visible in Grid and Gantt.
- **Type conversion** is permitted and always previewed: the dialog reports how
  many cells convert cleanly, how many coerce, and how many will be emptied,
  before anything is written. A conversion that would empty cells requires a
  second confirmation and is a single undo step.
- **Validation** may be set per column: required, unique, range, regex, or
  "restrict to list values". Invalid entries are rejected at commit with an
  inline message; existing invalid data is flagged, never silently rewritten.
- **Description** — a per-column help note surfaced on hover. Sheets shared with
  subcontractors live or die on this.
- **Locking** — a locked column is editable by Admins only. A locked row is
  editable by Admins only. Both are visible states, not silent failures.

## 2.3 System columns

Enabling the schedule adds: Start, Finish, Duration, Predecessors, Successors
(read-only, derived), % Complete (Duration), Constraint, Constraint Date,
Calendar, Scheduling, Total Float, Free Float, Critical (read-only, derived),
Actual Start, Actual Finish, Remaining Duration.

System columns may be hidden and reordered but not deleted or retyped while the
schedule is enabled. Their values are engine-owned except where §4.6 gives the
row to the user. Enabling resourcing (§7) or costing (§8) adds their own system
columns on the same terms.

## 2.4 Column sets

A **column set** is a named, reusable group of columns — an office standard.
Applying one to a sheet adds any missing columns with their types, validation,
dropdown values and descriptions intact. This is how a firm makes twenty project
sheets that report against each other (§12.1) without twenty people inventing
twenty spellings of "Status".

---

# 3. The grid

The grid is the primary input surface and the reason the product exists. It
behaves like a spreadsheet. Where this spec is silent on a grid interaction,
**the spreadsheet behaviour is the specification.**

## 3.1 Navigation and editing

| Action | Binding |
|---|---|
| Move selection | Arrow keys |
| Edit cell (replace) | Start typing |
| Edit cell (keep content) | `Enter`, or `F2`, or double-click |
| Commit and move down | `Enter` |
| Commit and move right | `Tab` |
| Commit and move up / left | `Shift+Enter` / `Shift+Tab` |
| Cancel edit | `Esc` |
| Clear cell contents | `Delete` |
| Extend selection | `Shift` + arrows |
| Jump to edge of data | `Ctrl`/`Cmd` + arrows |
| Select row / column | `Shift+Space` / `Ctrl+Space` |
| Insert row below | `Ctrl`/`Cmd` + `Enter` |
| Delete row | `Ctrl`/`Cmd` + `-` |
| Indent / Outdent row | `Ctrl`/`Cmd` + `]` / `[`, or `Alt+Shift` + `→` / `←` |
| Fill down | `Ctrl`/`Cmd` + `D` |
| Undo / Redo | `Ctrl`/`Cmd` + `Z` / `Shift+Z` |

**A bare printable key begins editing the selected cell and becomes its first
character.** This is the most-exercised behaviour in a spreadsheet, and it means
Sequence — like Draft, for a different reason — can never bind bare letters to
commands. The editor's bare-letter tool keys have no analogue here.

**`Enter` opens the editor on a selected cell and commits while editing** —
the online spreadsheets' behaviour, chosen over the desktop spreadsheet's `F2`-only route because `F2` needs
`fn` on a default macOS keyboard. `F2` remains an alias.

**`Delete` clears cell contents and never deletes a row.** Row deletion is
`Ctrl+-` or the context menu, both of which name what they will remove.

**The grid is never a keyboard trap.** `Tab` moves one cell right and
`Shift+Tab` one cell left — they move, they do not extend the selection
(`Shift` + arrow extends). At the row's edge they let focus go: `Tab` on the
last column moves on out of the grid (to the timeline), `Shift+Tab` on the
first moves back to the control before it, and `End` then `Tab` leaves from
anywhere in a row. ⚠ **Ruled 2026-10-06** — until then the edge did nothing,
and a keyboard user who entered the grid could not leave it.

**Every surface is usable by keyboard alone, by the same rules** (2026-10-06):

- A **modal dialog** takes focus when it opens, keeps `Tab` / `Shift+Tab` inside
  itself while open, closes on `Esc`, and gives focus back to where it came
  from — usually the grid, so the next key works. With two stacked, the one
  opened last holds focus. The licence screen, the Help dialogs and the
  desktop's own Open/Save window, shared with the rest of the suite, follow the
  same rules and are announced by their titles.
- A control that **takes itself away** when pressed — Return to the live
  schedule, a ✕ that removes its line, an inline Delete or Cancel — hands focus
  to the nearest thing still there (the button the inline question came from,
  the next line), else the grid; never to nothing. A confirmation that opens in
  place takes focus when it appears. ⚠ Ruled by the 0.6.5 accessibility re-walk.
  A control that **disables itself** when pressed (Accept all once every move is
  ticked, Post once the box is empty) has taken itself away too — the 0.6.6 walk.
- A message that appears in place (a dialog's reason OK will not work, a note
  after an export or an adoption, a report opening under the schedule) is a live
  region present before it speaks, so a screen reader hears it; and the
  timeline's sentence describes what the canvas draws — a recurring task's
  pattern, and the scenario a slip is measured against while one is shown.
  Each event is **said once**: where a visible notice already speaks, no second
  region repeats it (0.6.6).
- A control's **accessible name begins with the words shown on it** (WCAG
  2.5.3), so a person driving by voice can say what they see; extra words —
  which scenario, whose comment — follow them (0.6.6).
- A **toolbar** or the **panel rail** is one `Tab` stop, moved along with the
  arrows (`Home` / `End` to its ends); `Tab` from a rail icon goes into the panel
  it opened.
- A focused control always shows a ring in the theme's accent colour, in every
  theme; a mouse click leaves none.
- The **timeline** says what it is to a screen reader — a drawing of the grid's
  rows — and that the grid is the way to read and edit them (§6.2); the grid
  names only a cell that is actually on screen as the active one.
- Opening a schedule leaves its first cell selected and, from the start screen,
  the keyboard in its grid.

**The menu bar is reachable from the keyboard** on the desktop convention: `F10`
or a bare `Alt` focuses it, `Alt` + the underlined letter opens a menu, the arrows
move between menus and rows (greyed rows are skipped), `Enter` runs a row exactly
as a click does, and `Esc` backs out one level at a time to wherever focus was.
The full table is [`keymap.md`](keymap.md) §Menu bar. On macOS the desktop build's
menus are in the system bar and the OS owns their keys.

Bindings are user-remappable on the Draft/VS Code model — a `keybindings.json`
cascade, not a modal preferences dialog. The full default map is
[`keymap.md`](keymap.md) alongside this spec, which also records the
suite-consistent bindings and the deliberate divergences from Redline and Draft.

## 3.2 Fill and paste

- **Fill handle** drags in all four directions. Dragging a date series
  increments by working days by default, calendar days with `Alt` held.
  Double-clicking the handle fills down to the extent of the adjacent column.
- **Paste from a spreadsheet** expands the sheet to fit — adding rows and,
  with confirmation, columns. Column types are honoured: pasted values coerce,
  and anything that cannot coerce is reported in a summary ("312 cells pasted,
  4 could not be read as dates") with a jump-to-first-problem link. Nothing is
  silently dropped.
- **Paste preserves indentation** when the source is another Sequence sheet, and
  detects indentation from leading whitespace when the source is a spreadsheet.
- **Copy out** produces TSV that pastes cleanly into a spreadsheet, with hierarchy as
  leading spaces.

## 3.3 Rows

- Multi-select by click, `Shift`-click, `Ctrl`/`Cmd`-click, or dragging the row
  gutter — and on the Gantt by `Ctrl`/`Cmd`-click, `Shift`-click or a box drawn on
  empty timeline (§6.2). **There is one selection, whichever surface made it**: a
  range in the grid selects those bars, bars picked one at a time show as picked
  rows in the grid, and every command that acts on "the selected rows" — move,
  link, mark complete, duplicate, zoom to selection, paste formatting — reads the
  same set.
- **The selection survives rows disappearing** (2026-10-07). When selected rows
  go — undo of an insert or a duplicate, a delete, a collaborator's delete — the
  active row moves to the nearest surviving row **above** it in the order shown,
  else the nearest below, else to nothing; picked rows that survive stay picked.
  Undoing an insert therefore puts you back on the row you started from, and no
  panel is left describing a row that is not there.
- **Drag to reorder.** The row gutter carries a **grip lane** of its own, to the
  left of the WBS number and divided from it; dragging a row's grip moves the
  row. Dragging a summary row takes its children with it, always. There is no
  mode where a parent moves without its subtree. A drag is separated from a
  click by a movement threshold, as a column header drag is (§2.2), so the rest
  of the gutter keeps its multi-select drag above.
  - The lane is **always present, even where reordering is unavailable** — the
    handle inside it goes, the lane does not. A lane that collapsed under a sort
    would shift every column sideways, which reads as the grid flinching.
  - **Depth is decided by the row BELOW the drop line: the moved row becomes a
    sibling of it.** A boundary between two rows does not say how deep the drop
    is meant to be, and this is the rule that resolves it. Dropping directly
    beneath an expanded summary therefore makes the row that summary's **first
    child** — the line sat above the summary's first child, and that is where
    the row lands. Under a *collapsed* summary the row below the line is the
    next phase, so the same drop makes the row a **sibling of the summary**.
    The two differ because what is on screen differs.
  - The drop line is **indented to the depth the drop will produce**, so the
    outcome is readable before the button is released, and carries a knob at its
    leading end so a thin rule is not lost among the row borders it resembles.
  - **The row being carried, and its whole subtree, dim while it is dragged.**
    The rows do not follow the pointer, so without this a drag reads as a
    control that does not work — and dimming the subtree is the only warning,
    before the drop, that a whole phase is coming along.
  - ⚠ **A drop cannot express "last child of that phase"** — at the foot of a
    subtree the row below the line belongs to the next phase, so the drop
    resolves outside. Appending to the end of a phase is a drop above its
    current last child, then a move down; or a drop anywhere inside it. This is
    a known limit of a single-axis gesture, not an oversight.
  - **Reordering is unavailable while the view is sorted or grouped**, and the
    grip is not drawn. §3.4 makes sorting a view property rather than a
    reorder, so under a sort the displayed order is not the order a drop would
    be editing; a grouped view's order is the grouping's. §3.4's explicit
    "apply this order to the sheet" is the way to make a sorted order real.
  - A row may not be dropped inside its own subtree; those boundaries show no
    drop line. Dropping a row where it already sits is not an edit and costs no
    undo step.
- Insert above/below, duplicate, delete, move to another sheet, copy to another
  sheet. Move and copy carry attachments, comments and history by default, each
  individually deselectable.
- **Duplicate** copies the selected rows as one block directly below the last of
  them, at its level (rows picked from several levels land together, at the last
  one's). ⚠ **Ruled 2026-10-07: always with children** — a summary brings its
  whole subtree, as a drag does (above); the "with or without children" choice
  this clause once offered is not built. The copies keep their names (no
  "(copy)"), values, formatting, assignments and cost codes, and are selected
  afterwards. **Links among the copies are copied; links to rows outside the
  copy are not**, in either direction, so nothing outside is driven twice.
  Progress is cleared — the same list a saved template empties (§18.4) — and
  baselines, comments, attachments and Build quantity links stay with the
  originals; a locked row's copy is unlocked. One undo step, and one notice that
  counts what was copied and what was left off. The keymap's chord for it is not
  bound yet. A recurring task copied with all of its occurrences repeats as the
  original does and arrives folded; occurrences copied without their task are
  ordinary tasks (§4.12).
- **Row expand/collapse**, plus expand-all/collapse-all and collapse-to-level-N.

## 3.4 Filter, sort, group

- **Filters** are named, saved objects. A filter is a set of conditions on any
  columns, combined with AND/OR groups. Filters may be personal or shared.
- Filtering a hierarchical sheet shows matching rows **with their ancestors**,
  greyed, so context is never lost. A toggle flattens instead.
- **A match also brings its descendants**, greyed on the same basis. Searching a
  phase name and being handed an empty phase is useless, and in a hierarchy the
  subtree is part of what was matched. Greyed rows — above or below — are never
  counted, so "12 of 400 rows" always means twelve real matches.
- **Sort** applies within each parent and never flattens the hierarchy. Sorting
  is a view property, not a destructive reorder — the underlying row order is
  untouched, and clearing the sort restores it. A separate explicit "apply sort
  order to the sheet" command exists for when the user really means it.
- **Group by** any dropdown, contact, symbol or date column, with counts and
  per-group summary rows. Grouping is a view property and coexists with the
  hierarchy by replacing it in the display.

## 3.5 Conditional formatting

Rules are an ordered list, evaluated top to bottom. Each rule is
*condition → format*, scoped to the whole row or named columns.

Formats: background, text colour, bold/italic, and — on scheduled sheets — the
Gantt bar's fill, stroke colour, stroke weight, dash pattern, bar height,
opacity and label. This is where the original §10.3 "parametric styling engine"
lands, as data-driven formatting rather than manual colour-picking.

**Conflict resolution:** first matching rule wins *per format property*, not per
rule. A rule that only sets bar dash does not block a later rule that only sets
fill. Rules are reorderable by drag, and each shows a live count of matching
rows.

**A row's own formatting** — the manual override §6.2 permits — is not a rule. It
holds the row's fill, text colour, bold and italic and its bar's style; it wins
where it sets a property, and the rules style whatever it leaves unset. The grid
draws its fill, text colour, bold and italic, as print always did. ⚠
**Formatting belongs to the row, not the cell**: there is no per-cell style.

**Copy formatting** (2026-10-07) is the format painter for that override, and
only for it — it never creates, edits or copies a rule. Picked up from a cell it
carries what a cell shows (fill, text colour, bold, italic) and leaves the
target's bar alone; picked up as a row — rows selected, a bar's menu, *Copy row
formatting* — it carries the whole override, bar included. Pasting
**replaces** the target's override within that scope rather than merging, so
copying from a plain row clears. Applied by clicking cells or bars (`Shift`
paints a range) or onto the selected rows (`Ctrl`/`Cmd`+`Alt`+`V`); single use,
or sticky until `Esc` from a double-click on the toolbar's brush. One undo step
per paste; locked rows are skipped and counted.

Worked examples, carried forward from the original sketch:

- `Status = Delayed` → bar stroke 2px, dashed, red.
- Bar height scales with the **Budget** column, normalized across the sheet.
- Bar fill opacity modulates with **% Complete**.
- `Total Float < 5d AND Critical = false` → amber row — the near-critical work
  that nothing else flags.

## 3.6 Formulas

Spreadsheet-style, `=` prefixed, referencing cells by column name and row:
`=[Budget]@row - [Actual]@row`.

- Standard function library: arithmetic, `IF`, `AND`/`OR`/`NOT`, `SUM`, `AVG`,
  `MIN`, `MAX`, `COUNT`, `COUNTIF`, `SUMIF`, text functions, date functions
  including `WORKDAY` and `NETWORKDAYS` (which honour the row's calendar, §4.1).
- **Hierarchy functions** — `CHILDREN()`, `PARENT()`, `ANCESTORS()`,
  `DESCENDANTS()` — so a summary row can compute over its subtree without
  hardcoded ranges. These are the functions that make hierarchical sheets work
  and their absence is what forces people back to the spreadsheet.
- **Cross-sheet references** to a named range or column on another sheet in the
  same workspace, subject to the reader's permissions on that sheet.
- Column formulas: a formula set on the column applies to every row and to new
  rows automatically. Per-cell overrides are permitted and flagged.
- Circular references are detected and reported **with the cycle listed**, cell
  by cell.

## 3.7 Per-row detail

Any row opens into a detail panel showing every column (including hidden ones,
marked), the comment thread, attachments, the activity log, linked records, and
— on scheduled sheets — the **Why is this date?** panel (§4.9).

## 3.8 Managing rules

§3.5 says what a rule *is*. This says how a person lives with a list of them.

**A rule set is an object, not a preference.** It belongs to the sheet and
travels with it — send someone the programme and they see the same amber rows
you do. A rule set can also be **saved to the workspace as a named standard**
and applied to another sheet (§18.4); applying it **adds** its rules to the
existing list rather than replacing it, because a sheet that silently lost its
own formatting on import would be the worst possible outcome of a helpful act.

**Operations**, all reachable by name and not only from the rules panel: add,
duplicate, rename, enable/disable, reorder, delete, and *delete all*. Every one
is undoable. **Order is the semantics** (§3.5 resolves first-match-per-property),
so reordering is an edit to how the sheet looks, not a display preference.

**Disabled, not deleted, is the normal state of a rule you are unsure about.**
A disabled rule keeps its position, its conditions and its match count, and
contributes nothing. Deleting is for rules that are wrong; disabling is for
rules that are not wanted *today*.

**Every rule states what it is doing:**

- Its **live match count** (§3.5), which turns red at zero — a rule that matches
  nothing is nearly always a rule whose column was renamed or whose value was
  retyped.
- Which **properties** it sets, so a list of twelve rules can be read without
  opening each one.
- **Which rule won**, per property, for any row — the same question §4.9 answers
  for dates. "Why is this row amber" must have an answer that names a rule.

**Conflicts are shown, never resolved silently.** Where a later rule sets a
property an earlier one already set, the later one is marked as shadowed *for
that property*. It is not an error — §3.5's per-property resolution makes it
ordinary — but a list where three rules all set bar fill and only the first ever
applies should say so.

**A rule may be limited to a view** [OPEN]. Rules are a property of the sheet
today, and every reader sees them. Whether a saved view (§6.8) may carry its own
rule set — "my near-critical highlighting, not yours" — is undecided, and the
answer interacts with §14.2: a dynamic view that could restyle rows is a way to
mislead a reader about a programme they cannot see in full.

## 3.9 Find and replace

Edit ▸ *Find and replace…* — `Ctrl+H`, and `Cmd+Option+F` on macOS, where
`Cmd+H` is the system's Hide (2026-10-06). It does not block the grid.

- **Find** counts as it is typed — "12 matches in 9 rows" — and tints every
  matching cell. *Find next* steps through the matches in the grid's displayed
  order.
- Options: match case, whole word, regular expression (with `$1`-style groups
  in the replacement; an invalid pattern is said in words and nothing runs).
  Scope: all columns, chosen columns, or the selected cells.
- *Replace* replaces the current match and moves on. **Replace all is one undo
  step**, and says what it did and what it skipped, and why.
- **A replacement is an edit, so it must survive the column** exactly as typing
  would: read as the column's type, then held to the column's validation rules
  (uniqueness checked against the other replacements too); a restricted
  dropdown takes only its own values. What does not fit is left as it was and
  counted, per column, with the column's reason.
- **What is never written:** locked rows (skipped and counted), the columns the
  engine owns (Start, Finish, the floats — §4), formula columns, a summary's
  derived duration, and any cell holding a formula. A duration replaced is
  typed into the duration triangle (§7.4), as any typed duration is.
- The dialog and the agent action plan the replacement with one rule, and the
  action can count and list without writing.
- *Find* on its own (`Ctrl`/`Cmd`+`F`) is not built; *Search everything* (§19)
  finds text anywhere in the schedule.

---

# 4. The scheduling engine

Behaviour only. The engine is deterministic: the same inputs, the same data
date, and the same settings produce the same dates every time.

## 4.1 Calendars

- A **project calendar** defines working days of the week, working hours per
  day, and a holiday list. Defaults to Mon–Fri, 8h.
- **Named calendars** are exceptions — `6-day`, `7-day`, `Night shift`,
  `Concrete cure (7-day, no holidays)`, `Steel supplier`. Any number, defined at
  workspace level so they are reusable, overridable per project.
- Assignment precedence: **row calendar → resource calendar → project calendar.**
  The row wins because in construction the activity's working pattern is the
  fact, and the crew is substitutable. ⚠ **Decided 2026-10-18 (0.6.5).** A
  person's calendar is a base calendar (the project's or another of the
  programme's) with their own weekdays, hours and dated leave/extra days laid
  over it, and it is stored **on the programme**, keyed by resource, because it
  moves dates and the file must schedule the same everywhere. The resource term
  is decided by the **driving** assignments only (§7.3): one driving person →
  their calendar; several → the days they **all** work (a driving person with no
  calendar of their own counts as working the project calendar); none with a
  calendar → the project calendar. Established schedulers lay each person's share
  on that person's calendar and finish when the last share does; Sequence keeps
  one calendar per task, so it uses the shared time — the same answer for one
  person, the later finish where they differ. People with no weekday in common
  leave the task on the project calendar, and the schedule says so. Off when
  resourcing is off (§7.2). For load and levelling (§7.5, §7.6) a day off by a
  person's own calendar has **no capacity**: work booked on it (a row whose own
  calendar overrides theirs) is over-allocation, levelling moves it, and the load
  chart hatches the days they are off.
  - Stored as `Sheet.resourceCalendars` (`model/resourceCalendar.ts`; file
    schema 9, which a build reading 8 reports as written by a newer version). In
    a shared room each person's calendar is one `resourceCalendar` op, written
    whole and resolved last-writer-wins (wire 1.1.0, `model/wire.ts`), so a week,
    hours and leave set by different people at different moments cannot combine
    into a calendar nobody wrote.
- Calendars carry **exception dates** in both directions — a non-working day
  inserted (site shutdown), or a working day inserted into a weekend (a
  Saturday pour).
- Changing a calendar reschedules everything on it and reports the affected row
  count and largest date movement before applying.

## 4.2 Durations

- Entered as `5d`, `40h`, `2w`, `1mo`, or `3ed`.
- `d`/`h`/`w`/`mo` consume **working time** on the applicable calendar.
- `ed` (elapsed) consumes **calendar time** and ignores every calendar — the
  correct way to model curing, drying, lead times and contractual periods that
  do not care about weekends.
- Duration, Start and Finish are mutually constrained. Typing any two derives
  the third. Typing a Finish on an auto-scheduled row sets a constraint and says
  so (§4.5) rather than silently disconnecting the row.
- Hour precision is a per-sheet setting, off by default. Most construction
  programmes are day-grained and hour precision only adds noise.
- **A task may be split** — its work stops and resumes later (the crew leaves
  for another job, a permit lapses). ⚠ **Decided 2026-10-07.** A pause is
  stored on the row as *days of work done before it* and *how long it lasts* —
  `2d after 3d` — in the row's own days (working days of its calendar, or
  calendar days on an `ed` row), never as dates, so it travels with the task
  when the task moves. **Duration stays the work**: the pause pushes the finish
  out and is not work, so nothing weighted by duration sees it. Successors follow
  the finish (FS, FF) and the start (SS, SF) as for any row; the backward pass
  lays the same span back, so total and free float are the same answer from
  either side; at hour precision a pause is whole days of the calendar's hours.
  **A started task pauses only its remaining work** — what has been worked is
  history (§4.7), so a pause inside it moves nothing and is not drawn. A pause
  on a summary or a milestone, or past the end of the work, does nothing and is
  reported. The Gantt draws the task as its pieces joined by a thin **solid**
  line through each gap (dash is reserved, §6.2): right-click a bar ▸ *Split task
  here* pauses it for a day from the day clicked; dragging a later piece makes
  that pause longer or shorter (at least a day); dragging the first piece moves
  the whole task; right-click a gap ▸ *Remove split*. The row's details list the
  pauses to lengthen, shorten or remove. Schedule XML and XER exports write the
  work as the duration and the scheduled dates (which include the pause) and say
  in the fidelity report that the pause itself is not written. ⚠ **Open,
  2026-10-07:** a Schedule XML file's own splits are not read on import, and
  *Why is this date?* (§4.9) does not yet name a pause among the reasons for a
  finish.

## 4.3 The passes

- **Forward pass** computes early start and early finish from the logic,
  calendars and constraints.
- **Backward pass** computes late start and late finish from the project finish
  (or an imposed one).
- **Total float** = late start − early start. **Free float** = the delay
  available before any successor's early start moves.
- **A finished row has no float.** Its total and free float are **blank**, not
  `0`, as the established CPM schedulers show them: its dates are actuals and nothing about it can
  slip. A blank is not zero to anything that reads it — no condition compares it,
  no quality check counts it, and a finished row is never critical. ⚠ **Ruled
  2026-10-02** (blank, as those schedulers show it); it read `0` after d3a6266.
- **Critical** is `Total Float ≤ threshold`, threshold configurable per project,
  default `0d`. Negative float is permitted, displayed, and never clamped —
  negative float is information, and hiding it is how programmes lie.
- **Longest path** is available as a separate designation alongside float-based
  criticality, for projects with multiple calendars where the two diverge.
- Calculation runs on change by default; a per-sheet **manual calculation** mode
  with an explicit Recalculate command exists for bulk editing.

## 4.4 Logic

- All four relationships: **FS, SS, FF, SF**, each with lag or lead.
- Lag in duration units (`+3d`, `-2d`) or as a percentage of the predecessor's
  duration (`+50%`). Negative lag is permitted, flagged by the quality check
  (§5.4) as it usually indicates a missing activity.
- **A lag runs on the SUCCESSOR's calendar** — the row the link holds back. So
  does an FS link's one-step gap: a successor starts at its own next working
  day after the predecessor finishes. A 7-day row finishing Wednesday with
  `FS+2d` into a Mon–Fri row gives Thursday and Friday as the lag and a Monday
  start. A lag may also be **elapsed**: calendar days that ignore every
  calendar, exactly as an `ed` duration does (§4.2). ⚠ An elapsed lag is
  counted in calendar days and then **lands on the successor's next working
  moment** — `FS+1ed` after a Thursday finish starts a Mon–Fri successor on
  Monday (08:00 by the hour), never Saturday, and an `FF+1ed` bound on a
  Saturday finishes it Monday, never the Friday before. A working-day lag
  always landed on a working day; an elapsed one now does too (2026-10-03).
- **The backward pass and free float read every link by the same rule,
  reversed** — the same calendar, the same kind of lag. A row's float must not
  depend on which direction computed it: reading the lag back on the
  predecessor's calendar gave a 7-day row phantom float, and reading an elapsed
  lag back in working days gave an on-time chain negative float. ⚠ **Ruled
  2026-10-03.** This section did not say which calendar a lag uses, so the rule
  is the one the forward pass already used. The enterprise scheduler XER comes
  from makes it a scheduling option and its default is the predecessor's calendar; that difference is listed in
  §21.
- Predecessor cell syntax: comma-separated, `12FS+3d, 18SS, 24FF-1d`. `FS` is
  implied when the type is omitted, so `12` is valid. An **elapsed** lag takes
  the `ed` suffix an elapsed duration does: `12FS+3ed`, `12SS-1ed`. It is shown
  back as typed, stored as `<rowId>:<type>:3ed` (a working-day lag stays a bare
  number, so older files read unchanged), and a zero elapsed lag is no lag.
  Interchange: Schedule XML carries it (`LagFormat` 8, `LinkLag` in calendar
  minutes); CSV carries the cell text; XER has no per-relationship elapsed
  flag, so import reads lags as elapsed only when the project lays every lag on
  the 24-hour calendar, and export writes an elapsed lag as the same number of
  working days and says so in the fidelity report.
- A **Successors** column is maintained automatically and is editable — editing
  it writes the corresponding predecessor entry on the other row.
- Logic may cross sheets within a project; the reference displays as
  `Sheetname:12`.
- **Cycles** are detected on every calculation and reported as the full cycle,
  listed row by row with the relationship types, not as "circular reference
  found". The affected rows are highlighted and the last-valid dates retained.
- **Open ends** — rows with no predecessor or no successor — are counted and
  surfaced (§5.4). They are not errors; unmanaged, they are how a critical path
  becomes fiction.
- Drawing a dependency by dragging between bars in the Gantt is supported and
  creates FS by default, with a modifier for the other types.
- **Link selected / Unlink selected** (2026-10-07; `Ctrl`/`Cmd`+`L`,
  `Ctrl`/`Cmd`+`Shift`+`U`). *Link* chains the selected rows FS in the order the
  view **shows** them — never the order they were clicked — so a sorted or
  filtered view chains what is seen. Summaries are left out of the chain (their
  dates are derived, §1.3); a pair already linked by any type is left as it is
  and counted; a locked successor is skipped and named; and if any new link
  would close a cycle, **nothing is linked** and the pair is named. *Unlink*
  removes every link *between* the selected rows, either direction, and keeps
  their links to rows outside the selection. Each is one undo step and one
  notice, and each is greyed, with the reason, while fewer than two rows are
  selected.

## 4.5 Constraints

| Constraint | Effect |
|---|---|
| **As Soon As Possible** | Default. Row starts at its early date |
| **As Late As Possible** | Row consumes its float |
| **Start No Earlier Than** | Soft. Pushes forward, never back |
| **Start No Later Than** | Hard. May produce negative float |
| **Finish No Earlier Than** | Soft |
| **Finish No Later Than** | Hard. The usual sectional-completion tool |
| **Must Start On** / **Must Finish On** | Hard, both directions. Pins absolutely |

- **Deadline** is separate from constraints: a date that never moves the
  schedule but raises a variance flag when the finish passes it. Most people
  reaching for Must Finish On want a deadline, and the UI says so at the point
  of choosing.
- Hard constraints are counted by the quality check (§5.4) — they are the most
  common way a programme is made to look achievable.
- Every constraint's effect is stated in the **Why is this date?** panel (§4.9).

## 4.6 Auto and manual scheduling

A visible **Scheduling** column, per row, with two values:

- **Auto** — the engine owns Start and Finish. The cells are computed and
  editing one is interpreted as setting a constraint, with a prompt.
- **Manual** — the user owns Start and Finish. Logic is still recorded and still
  drawn, but does not move the row.

A manual row whose dates contradict its own logic — starting before a
predecessor's FS finish, say — shows a **warning glyph** in the row gutter, and
the conflict is spelled out in the detail panel. It is never silently accepted
and never silently corrected. This is the single biggest source of desktop-scheduler
programmes that are quietly wrong.

Manual rows are counted in the quality check. New rows are Auto by default; the
default is a **workspace** setting.

⚠ **Amended 2026-09-01.** This read *"a project setting"*. **`project` is in
§18.1's scope ladder and is resolved; what does not exist is a project to author
one AT** — §1.2's multi-sheet project is deferred, the product holds a single
sheet, and there is no project store. The default is therefore authored at
**workspace** scope in §18.2.1's Scheduling ▸ Defaults, and it SEEDS the sheet
when one is created rather than resolving ahead of it: `defaultSchedulingMode` is
already a per-sheet field with its own action, and a firm's standard must not
silently overrule a choice somebody made on this programme. **When §1.2 lands,
the rung this belongs on is `project` and the amendment is owed back.**

## 4.7 Progress

- **Data date.** Per project, set explicitly. All progress is stated as of the
  data date, and every earned-value and variance figure derives from it.
- **Actual Start** and **Actual Finish** are dates, entered directly. Setting an
  Actual Start moves the row's start; setting an Actual Finish closes it.
- **Remaining Duration** is the forward-looking number and drives the forecast.
- **Mark complete / Mark not started** (2026-10-03) finish or un-finish the
  selected rows without reaching for the actual-date columns. Actual start and
  finish are stated as of the data date — or today without one, when a planned
  finish already past is recorded on that date — and never after it; a started row
  keeps its actual start, a milestone is recorded on its own date, a summary
  marks its tasks, and % Complete (Physical) becomes 100%. Finished rows are left
  exactly as they are, locked rows are skipped and named, and the whole
  selection is one undo step. *Mark not started* clears the actuals, the
  remaining duration and the percentages, so the row is planned from its logic
  again.
- Three progress columns, never conflated:

  | Column | Meaning | Drives |
  |---|---|---|
  | **% Complete (Duration)** | Elapsed vs total duration | The bar's progress shading, and nothing else |
  | **% Complete (Physical)** | Judgement, or a quantity-based rollup | Earned value (§8.5) |
  | **% Complete (Units)** | Actual units vs planned units | Resource and cost actuals (§8.4) |

  A workspace chooses which one is the "headline" for reporting; the others
  remain visible. Any may be linked to the others by an opt-in rule.

  ⚠ **Amended 2026-09-01**, from *"A project chooses"*, on §4.6's reasoning
  above and by the same ruling. Authored in §18.2.1's Scheduling ▸ Progress and
  seeded onto the sheet at creation. ⚠ **The headline is what a report with ONE
  slot shows** — the look-ahead, Schedule XML's `PercentComplete`, XER's percent
  field — and it does not reach anything DERIVED from a percentage: XER's
  remaining duration and status stay on % Complete (Duration), because remaining
  duration is about time and a physical percentage is judgement about work done.
- **Out-of-sequence progress** — an activity progressed before its predecessor —
  is handled by a per-programme setting, stated plainly rather than buried:
  **Retained Logic** (default; the remainder still waits for the predecessor) or
  **Progress Override** (the remainder proceeds). The choice is reported on every
  printed schedule.
- **Progress line** on the Gantt, drawn at the data date, deviating left for
  behind and right for ahead.
- **Update from actuals** — where timesheets (§9) or a linked quantity feed
  exist, remaining duration and % complete can be proposed automatically. Always
  proposed, never applied silently; §7.6's accept/reject diff model.

## 4.8 Rollups

Summary rows derive: Start (earliest child), Finish (latest child), Duration
(working days between, on the summary's calendar), % Complete (weighted by
duration, or by budget cost where costing is enabled — a project setting), cost
columns (sum), and float (the minimum across the subtree).

Rollup weighting is stated in the column header tooltip, because an unweighted
average of % complete is the most common way a schedule reports 60% on a job
that is 20% built.

**Progress by level.** A rolled-up percentage answers "how far along is this
package" and hides the thing a person actually wants next, which is *which child
is dragging it*. So a progress column, on a summary row, shows the weighted
rollup **and** — while that summary is expanded — each child's own contribution
against it, at the level the child sits at.

- **It is not a fourth measure.** This displays §4.8's existing weighted rollup
  of whichever of §4.7's three columns is in view. Adding a fourth percentage to
  a product that went out of its way to keep three unconflated would undo §4.7.
- **The weight is shown, not just the result.** A child at 90% that carries 2% of
  the package's duration must not read the same as a child at 90% carrying 60% of
  it. The child's share is what makes the number actionable.
- **Depth is the row's own depth**, however deep the hierarchy goes. There is no
  fixed number of "levels"; a level is wherever a row is.
- **A collapsed summary shows the rollup alone.** The breakdown is detail, and it
  appears where the detail is already visible rather than being a second thing to
  switch on.

## 4.9 "Why is this date?"

For any selected row, a panel that answers, in plain language and in this order:

1. **The driving predecessor** — which row, which relationship, which lag, and
   how much slack the non-driving predecessors have. Named, and clickable.
2. **The binding constraint**, if any, and what it did.
3. **The calendar** in force, where it came from (row/resource/project), and the
   non-working days consumed inside the row's span.
4. **Total and free float**, and what would consume them.
5. **The chain to the project finish** — the driving path from this row forward,
   walkable one hop at a time.

This panel is the answer to "why did this move?", which is the question every
schedule review actually consists of. It is available in the web viewer.

⚠ **Open, 2026-10-07:** a split task's pauses (§4.2) move its finish, and the
panel does not mention them yet.

## 4.10 What-if

A scheduled sheet can be forked into a **scenario** — a named, sandboxed copy
that reschedules independently and does not notify anyone.

- Scenarios show a **diff against the live sheet**: rows added, removed, and
  every date and cost movement.
- A scenario may be **merged** back whole or row by row, or discarded.
- A scenario may be kept indefinitely and re-diffed as the live sheet moves —
  which is what a recovery programme actually is.
- **Compare scenarios** (0.6.5) puts two to four versions side by side — the
  live sheet usually among them, the first column being what the others are
  measured against: finish, least total float on the critical path, critical
  task count and tasks joining or leaving the path, cost total and by cost code,
  and a per-task list (start/finish/duration/float changes, rows added and
  removed, links changed), filterable to the changed rows and exportable as
  XLSX or CSV. One scenario at a time can be drawn on the Gantt as ghost bars in
  the baseline bars' place — view state like the choice of comparison baseline,
  never stored as a baseline and never an edit; a discarded scenario's ghost
  falls back to the baseline bars. **Adopt** is the merge taken whole — every
  scenario row plus every live row it dropped: changed tasks take the scenario's
  values, tasks it added are added, tasks it does not have are deleted. So it is
  one undo step, brings the schedule settings (data date included) and the
  scenario's recurring-task patterns across, and keeps the scenario. It also
  **adds the columns the scenario has and the live sheet does not** (matched by
  column id; a fork keeps ids), with the scenario rows' values for them — so a
  column made while editing a scenario is not lost. Each goes after the column
  that precedes it in the scenario, else at the end, by the same placement and
  frozen-block rule as a column added by hand, in the same undo step; a system
  column the live sheet already holds is not added twice. The live columns are
  left exactly as they are — never renamed, retyped, moved or removed, even
  where the scenario changed or deleted one. Adopt is a live edit, so the new
  columns' values reach the collaboration room as cell edits, as any added
  column's do. It is confirmed first, against what would change — tasks
  changed, added and removed, the finish and cost movement, and the columns it
  adds (`Adds 1 column: "Pour crew".`, said only when there are some) — and is
  refused for a scenario with no tasks or one that does not schedule: nothing is
  adopted that could not be compared.
  A merge of some rows — or of every row through Merge — keeps the live columns
  unchanged and adds none: only Adopt brings columns across. It changes only the
  patterns of the recurring tasks whose summary rows it accepts.
- **Editing inside a scenario** (0.6.5). A scenario can be opened for editing:
  its tasks take the grid and the Gantt, and every edit — durations, dates,
  constraints, links, added and deleted tasks, recurring tasks — goes to the
  scenario until **Return to the live schedule**. A banner and the status bar say
  so for as long as it is true. A scenario owns its rows, columns, schedule
  settings and recurring-task patterns (`SCENARIO_CONTENT_KEYS`,
  `model/scenario.ts`); views, rules, baselines, people's calendars and the
  scenario list stay the programme's, shared by both. Meanwhile:
  - **The live schedule is untouched.** Save writes the live schedule, with the
    scenario's edits kept in its list. Compare, the ghost bars and Adopt see each
    edit as it is made. Merge, Adopt, discarding the open scenario, and opening or
    replacing the document all return to the live schedule first.
  - **Scenario edits are local** — unless the scenario is shared (below). A
    private scenario travels in the file and is never sent to the collaboration
    room; nobody else sees an edit made in one until it is merged or adopted into
    the live schedule. A colleague's edit arriving meanwhile lands on the live
    schedule, not on the scenario on screen.
  - **Undo.** Inside the scenario, Undo and Redo work on the scenario's own
    history, starting empty. On return, a visit that changed anything becomes
    **one step** in the live schedule's history — Undo there takes the scenario's
    edits back, Redo restores them — and a visit that changed nothing leaves that
    history exactly as it was. Moving from one scenario to another goes through
    the live schedule, so each visit is its own step.
  - **Nothing notifies or fires.** History (§13.4) records live changes only;
    alerts (§5.3) are not raised on a what-if's dates; automation rules (§11) do
    not run on scenario edits, and a timed rule that comes due waits, unmarked,
    and runs on the live schedule after return.
  - **No baselines.** Taking a baseline is refused while a scenario is open: a
    baseline records the live schedule's dates (§5.1).
  - A scenario keeps its recurring tasks' patterns (file schema 9), so a series
    can be changed inside it and comes back with it on Adopt.
- **Sharing and discussing a scenario** (0.6.6). In a shared schedule (§13.3),
  the person who made a scenario can **Share** it with the room (the Scenarios
  panel; `schedule.scenario.share`). It then appears in the Scenarios panel of
  everyone in the room who sees the whole schedule, marked with who shared it:
  they can compare it (Compare scenarios), draw it as ghost bars, open it **to
  look at** — on the grid and the Gantt, every edit refused and said, until
  Return to the live schedule — and discuss it. **Unshare** takes it out of every
  colleague's panel (and closes it for anyone looking at it); the sharer's own
  copy is untouched. Discarding a shared scenario unshares it.
  - **Who edits it: the person who shared it, and nobody else.** Every edit they
    make to it — inside it, as above — reaches their colleagues' copies. Everyone
    else's copy is read-only; their way to change it is a fork of their own, or a
    comment. The room enforces it: a change to a shared scenario from anyone
    but its sharer is refused. A shared scenario is never written into a
    colleague's file — it is the room's, held for the session.
  - **Discussing it** is §13.1's comments, not a second system: the scenario has
    a conversation of its own in the Scenarios panel, and while a shared scenario
    is open each of its tasks has its own thread in the Detail panel, apart from
    the live task's. @mentions there notify (§13.5) and grant nothing — the
    thread is not a row.
  - **Adopting it together.** Adopting (or merging) a shared scenario is an
    ordinary live edit by whoever does it, with Adopt's usual confirmation, and
    needs the rights any live edit needs — the room refuses it from a reader who
    may not change the schedule. The scenario's conversation records it: a
    comment from the person who adopted it, at the time they did.
  - **Who is sent one.** A scenario is a copy of every row and column, so it — and
    its conversation — goes only to people who see the whole schedule. A reader
    whose access is narrowed to some rows or columns (§14.2) is never sent one
    and is not told one exists, in the same way as people's calendars and
    recurring-task patterns.
  - **Offline**, sharing, unsharing, edits to a shared scenario and comments on
    it wait in the outbox (§15.4) like any other change, and go when the
    connection is back; a scenario edited many times while away waits as its
    latest version, not as every version.
  - **Size.** A shared scenario travels in parts, each well under what the room
    accepts in one message, so a large programme's scenario can be shared and
    an edit re-sends only the part it touched. Refused, with the task named, only
    when a single task is too large on its own to send.

## 4.11 Hammock and level-of-effort rows

A **hammock** takes its duration from the span between two other rows, rather
than from a typed value or from its children. Site supervision, tower crane
hire, temporary works and the site cabin all sit on one: things that cost money
for exactly as long as something else takes, and that should stretch by
themselves when it slips.

- A hammock names **two endpoints explicitly** — a start source and a finish
  source, each a row and an end of that row. **This is not containment.** The
  endpoints need not be siblings, need not be children, and need not sit
  anywhere near each other in the hierarchy; that is the whole difference from
  §4.8's summary rollup, which derives from the subtree and cannot express
  "from the first excavation to the last handover".
- It is **driven, never driving**. A hammock takes its dates from its endpoints,
  and no logic may make it a predecessor: a row that both follows and leads its
  own span is a cycle, and the engine (§4.3) must reject it as one rather than
  quietly picking an order.
- Its duration is **read-only and calendar-aware**. A hammock spanning a
  shutdown reports the working time it actually consumes, not the wall-clock
  gap, on its own calendar (§4.1, §4.2).
- **Cost and resources behave as on any other row**, which is the entire reason
  to model it: a level-of-effort cost that follows the work it supports is the
  alternative to a typed duration that silently goes stale the first time the
  schedule moves.
- If an endpoint row is deleted, the hammock reports itself as **broken** and
  keeps its last span, rather than collapsing to zero and quietly removing a
  cost from the programme.

## 4.12 Recurring tasks

A **recurring task** is one row that repeats — a weekly site meeting, a monthly
inspection — expanded into **occurrences that are each a real row**: linkable,
progressable, commentable, each with its own notes.

- **Shape: a summary whose children are its occurrences** (§1.3, §4.8). Each
  occurrence is held on its date by a Start No Earlier Than constraint (§4.5), so a
  predecessor can still push one occurrence later without moving the series. The
  engine knows nothing of the pattern; the pattern is stored on the sheet against
  the summary's row id, with the list of rows it generated.
- **Patterns:** daily (every Nth day); weekly on chosen weekdays, every N weeks;
  monthly on a day of the month (a shorter month uses its last day) or on the
  first–fourth or last given weekday, every N months. Ends after a count (in all,
  started occurrences included) or by a date. Each occurrence has one duration
  (`0d` makes each a milestone). At most 500 occurrences; a pattern that would
  make more, falls on no working day before it ends, or ends before it starts is
  refused with a sentence saying which, before anything is inserted.
- **Created as one block, folded.** The summary and every occurrence arrive in one
  undo step, inserted folded so the programme shows one line for the series. A
  recurring task that arrives as a copy (below) is folded the same way; no other
  row's fold changes.
- **Drawn as a rhythm, not a span.** On the Gantt — screen and printed page alike
  — the summary's line is a hairline across the series with a mark on each
  occurrence (a diamond for a milestone occurrence), so a weekly meeting does not
  read as a six-month activity. The grid marks the row as repeating, with the
  pattern in words on hover.
- **Non-working days — the rule recurring automations already use (§11.2):** a
  daily pattern SKIPS a non-working day; a weekly or monthly one MOVES to the next
  working day. A moved occurrence that would land on or before the previous one is
  dropped, so a series never has two on a day. The summary's own calendar if it
  names one, else the project calendar.
- **Editing the pattern** keeps every occurrence that has started or finished
  (an actual date or any % complete) exactly as it is. The not-started ones are
  re-dated, in order, to the new pattern's dates after the last started one —
  keeping their rows (and row ids), links, comments and notes; leftovers are
  removed and extra dates get new rows. An occurrence that has rows indented
  under it is kept as a started one is. A row someone indents under the summary
  is a child, not an occurrence, and an edit leaves it alone. A generated name
  ("Site meeting 3") is renumbered to its new place in the series; one a person
  changed is kept. Create and edit are each one undo step.
- **Stop repeating** forgets the pattern and keeps every occurrence as an ordinary
  task on its date, under the summary. Deleting the summary deletes the series
  and its pattern; deleting one occurrence removes only that row.
- **Copies keep the pattern** (§3.3, §18.4). Duplicating a recurring task with all
  of its occurrences gives a recurring task: new rows, the same pattern, the copies
  as its occurrences. Occurrences copied without their task become ordinary tasks,
  and the notice says so. A task template saved from the whole series keeps the
  pattern; on insert the pattern moves with the block — its start from the first
  occurrence's moved date, an end date by the same days — and the occurrences are
  re-dated from the pattern on the receiving schedule's working days, so a Tuesday
  meeting still lands on Tuesdays. A pattern that cannot repeat from its new start
  leaves its occurrences as ordinary tasks, and the notice says why.
- **Quality check** (§5.4): occurrences have no logic by design, so check 1
  (open ends) leaves them out of both the count and the total, and check 6 (high
  float) leaves out an occurrence with nothing after it — its float only measures
  the distance to the project finish. An occurrence something follows is graded
  like any task, and every other check counts occurrences as the real tasks they
  are. Each check that left rows out says how many.
- **Interchange:** Schedule XML carries the format's recurring flag on the summary
  and the occurrences as ordinary tasks with their Start No Earlier Than dates; on
  import the pattern is worked out again from the occurrences' dates (each one's
  Start No Earlier Than date, else its scheduled start), and a series that fits
  none stays an ordinary summary. XER has no recurring activity, so the series is
  flattened to a WBS node with each occurrence an activity, without the
  constraint holding it. XLSX and CSV write the summary and its occurrences as
  rows; ICS writes each occurrence as its own event, not one repeating event. In
  every case the pattern itself is not carried and the fidelity report (§17.3)
  says so.
- **Stored and synced.** The pattern lives on the sheet against the summary's row
  id (`Sheet.recurrences`, `model/recurrence.ts`; file schema 9, `io/amsq.ts`).
  In a shared room it travels as one `recurrence` op per summary (wire 1.2.0,
  `model/wire.ts`): the pattern and its occurrence list are one value, written
  whole and resolved last-writer-wins, so two people editing it at once cannot
  combine into a rhythm neither chose. The occurrences are ordinary rows and cells
  sent before it, so a peer that cannot read the op still gets every occurrence on
  its date. The collaboration server sends and accepts patterns for full-sheet
  members only: a reader narrowed to some rows gets the occurrences they may see
  without the repeat mark, since an occurrence list would name rows hidden from
  them.

---

# 5. Staying on schedule

The section the product is sold on. §4 makes the schedule correct; §5 makes it
*used*.

## 5.1 Baselines

- **Unlimited, named, timestamped and attributed** — `Contract Baseline`,
  `Rev C — approved 2026-03-14`, `Recovery Plan`.
- Captured over the whole sheet or a selection; a partial baseline records what
  it covered and reports rows outside it as unbaselined rather than as zero
  variance.
- A project designates one baseline as **primary**; variance columns and Gantt
  baseline bars reference it. Any other baseline can be compared against on
  demand without changing the primary.
- Baseline columns: Baseline Start, Baseline Finish, Baseline Duration, Baseline
  Cost, Baseline Units — plus their variances, `actual − baseline`, positive
  meaning late or over.
- Baselines are immutable once taken. Re-baselining creates a new one; the old
  one is never overwritten. This is a contractual position, not a preference.

## 5.2 Variance and drift

- Variance columns on every row and rolled up on summaries.
- **Float erosion** — total float tracked over time per row, so a task drifting
  from 20 days of float to 2 is visible *before* it goes critical. The
  near-critical work is where recoverable slippage lives, and no mainstream tool
  shows it.
- **Movement since last update** — the date each row moved, by how much, and
  what moved it, computed between any two points in the sheet's history.
- **Slip streaks** — rows whose finish has moved later on three consecutive
  updates. A row slipping a day at a time never trips a threshold alert and is
  the most reliable early warning there is.

## 5.3 Alerts and nudges

Built on §11's automation engine, but shipped as ready-made rules a project can
switch on:

- A row's finish moved past its baseline finish → notify the owner and the PM.
- A row went critical → notify.
- A row is due to start within N days and has no Actual Start → notify the owner.
- A row is past its finish date and not marked complete → notify, escalating
  after N days.
- Total float on any row dropped below N days → notify the PM.
- A predecessor slipped and pushed your row → notify the affected owner, naming
  the cause. **The notification says why**, not just that something changed.
- A row has been unchanged for N days while showing in-progress → request an
  update (§11.4).

## 5.4 Schedule quality check

A runnable check over a scheduled sheet, modelled on the DCMA 14-point
assessment, which AEC schedulers already know and clients already ask for.
Each rule reports pass/fail, the threshold, the count, and a clickable row list.

| # | Check | Default threshold |
|---|---|---|
| 1 | Logic — incomplete (open ends) | ≤ 5% |
| 2 | Leads (negative lag) | 0 |
| 3 | Lags | ≤ 5% |
| 4 | Relationship types — FS proportion | ≥ 90% |
| 5 | Hard constraints | ≤ 5% |
| 6 | High float (> 44d) | ≤ 5% |
| 7 | Negative float | 0 |
| 8 | High duration (> 44d) | ≤ 5% |
| 9 | Invalid dates — actuals after the data date, forecasts before it | 0 |
| 10 | Resources assigned | ≤ 5% unresourced |
| 11 | Missed tasks against baseline | ≤ 5% |
| 12 | Critical path test — inject a large delay on a critical row, confirm the project finish moves | pass |
| 13 | Critical Path Length Index (CPLI) | ≥ 0.95 |
| 14 | Baseline Execution Index (BEI) | ≥ 0.95 |

Plus Sequence's own additions: manual-scheduled row count, rows with no owner,
rows with no calendar assigned deliberately, and rows whose logic crosses sheets.

Occurrences of a recurring task (§4.12) are held by their pattern, not by logic:
check 1 leaves them out entirely, and check 6 leaves out the ones nothing
follows. Each check that leaves rows out says how many.

Thresholds are per project. The check is runnable on demand, on a schedule, and
as an automation trigger, and its result is a dashboard widget (§12.2).

## 5.5 Look-ahead

The construction working artifact. A **look-ahead** is a generated view over a
rolling window from the data date — 3 weeks and 6 weeks as presets, any window
configurable. *(Owner, 2026-10-03: presets 1, 2, 3, 4, 6, 8 and 12 weeks plus a
custom length in weeks or days; the window may also start today or next Monday
and be stepped a week at a time, always saying what it is anchored to; the
settings are saved with the schedule; and the look-ahead can be shown in the
main Gantt and Calendar — only its rows, fitted to the window, with an Exit that
restores the view.)*

- Includes rows active or starting in the window, plus their unstarted
  predecessors so constraints are visible.
- Grouped by area, contractor, trade or any column.
- Carries the fields a foreman needs — crew, quantity, constraint status,
  linked RFI/submittal — not the fields a scheduler needs.
- Exportable to PDF and XLSX in one action, deliverable on a recurring schedule
  (§12.4), and printable at a size that survives a site office wall. *(Built
  2026-10-03: the wall print is one page wide on A0–A3, ARCH D/E or ANSI D, with
  the type scaled to the sheet and the constraints in full on the pages after
  it; several wall sheets are captioned "Sheet 1 of 3", a single one carries no
  count.)*
- **Look-ahead mode** in the main Gantt and Calendar shows only the look-ahead's
  rows, fitted to the window, under a banner that says what is shown, what the
  window is anchored to and how far it has been stepped. Exit, or `Esc` with
  the view in front, restores the filter, sort, grouping, zoom, divider and
  panels exactly; opening another schedule leaves the mode the same way. The
  settings are saved with the file but are not an undo step, and the week step
  is not saved.
- **Constraint flags**: a look-ahead row shows any open linked record — RFI,
  submittal, delivery, permit — that would prevent it starting. This is the
  single most valuable join between §10 and §4, and it is why forms and the
  schedule live in the same product. *(Built 2026-10-02 from the schedule's own
  data — an unfinished predecessor, a start constraint still to come, work with
  nobody assigned, an order-by date for a lead-time item. Open RFIs, submittals
  and permits wait on Record.)*

## 5.6 Impact and recovery

- **Fragnet insertion** — model a delay event as a small set of rows with logic,
  insert it into a scenario (§4.10), recalculate, and record the effect on the
  project finish. The before/after and the inserted rows are captured together
  as a named impact record.
- **Windows analysis** — compare two baselines or two points in history over a
  chosen window and attribute the movement to rows. Depth beyond this is
  **[OPEN]**; full forensic delay analysis is a specialism and out of scope for
  v1.
  - *The windows.* Whole-sheet baselines (§5.1), in the order they were taken,
    bound the windows: each baseline and the next is one window. A partial
    baseline is left out and named — the latest date in a selection is not the
    project's finish.
  - *Per window:* how far the **project finish** — or one milestone the reader
    chooses — moved, in working days on the project calendar (calendar days
    alongside); the **driving rows** to that finish as the window closed; and
    the movement **charged** to those rows. The driving rows are traced
    backwards from the finish through the links whose dates leave no
    working-day gap. Each is charged the movement of the date it hands on,
    less what the row before it handed on, so the charges add up to the
    finish's movement. A negative charge is time recovered, or float a row had
    in hand when the window opened. A row that slipped off the driving rows —
    inside its float — is charged nothing. Rows new in the window are charged
    together as added scope. Movement left over because a different row held
    the finish when the window opened is reported as uncharged, not spread.
  - *What it cannot know.* A baseline freezes dates, not logic or float, so the
    driving rows are traced through the links **as they stand now**; a link
    changed since a baseline was taken changes that window's answer. Points in
    history (§13.4) do not bound windows yet. This is the contemporaneous
    measure, not a finding: concurrency, pacing and entitlement are the
    forensic specialism excluded above.
- **Compression assistant** — lists candidate rows on the critical path with
  their duration, float, assigned resources and, where costing is on, the cost
  to crash. It ranks and proposes; it does not act.
- **Target-date solving** is **[OPEN]** and probably should not exist —
  automatic compression produces programmes nobody believes.

---

# 6. Views

A **view** is a saved way of looking at one or more sheets: a view type, a
column selection, a filter, a sort or grouping, and type-specific settings. Any
sheet supports many views.

## 6.1 Grid

The default (§3). Settings: visible columns, freeze count, row height, filter,
sort, grouping, conditional formatting, hierarchy expand state.

## 6.2 Gantt

A split view — grid on the left, timeline on the right, with a draggable
divider that can be taken to either extreme.

- **Timescale** zooms continuously from hours to years, with a two-tier header
  (e.g. months over weeks). **Zoom to fit** and **Zoom to selection** (toolbar,
  View menu; `Ctrl`/`Cmd`+`0` and `Ctrl`/`Cmd`+`Shift`+`0` with the timeline
  focused): the programme, or every selected row, fills the timeline's width with
  its start near the left edge, zoomed out just far enough to keep those rows'
  right-hand labels on screen — a label too long for any zoom runs on.
  Zoom to selection is greyed, with the reason, while nothing is selected; a lone
  milestone zooms in as far as the timeline goes. **Double-clicking a summary
  bar** is Zoom to selection for that row (2026-10-06).
  Ctrl/Cmd+wheel (and a trackpad pinch) zooms anchored at the pointer — the date
  under the cursor stays under it — and Shift+wheel pans (ruled 2026-10-03).
- **Bars** show planned span, progress shading, and an optional baseline bar
  beneath. Summary bars are rendered distinctly; milestones as diamonds.
- **Bar labels** are configurable — left, right, inside, above — each slot
  bound to any column or a formula.
- **Bar styling** is data-driven via conditional formatting (§3.5), not
  hand-painted per bar. A manual override on a single bar is possible and is
  flagged as an override.
- **Relationship lines** with a visibility toggle, a "critical only" mode, and a
  "selected row's chain only" mode — the one that makes a 4,000-row programme
  legible. **Styled by state, never by type** — see below.
- **Overlays**: today line, data date line, progress line (§4.7), non-working
  time shading, and named period bands (phases, sections, contract milestones)
  drawn behind the bars.
- **Direct manipulation**: drag a bar to move it, drag its edge to change
  duration, drag its centre-right handle to set progress, drag between bars to
  create logic. On an auto-scheduled row not yet started, dragging writes a Start No Earlier
  Than constraint (§4.5) **without a prompt**: it commits as one undo step and a
  transient notice states what was written, with Undo (ruled 2026-10-03 — this
  replaced a confirmation prompt). A drag cannot place a row earlier than its
  logic allows: it stops at the earliest permitted date and the notice names
  what the row is waiting on. **A started or finished row moves its actual
  dates instead** (§4.7 — actuals are facts the engine never moves, so a
  constraint there would change nothing; ruled 2026-10-03): a move on a started
  row shifts its Actual start, the remainder following by the engine; on a
  finished row it shifts Actual start and Actual finish by the same days. A
  finished row's start edge moves its actual start alone (never past its actual
  finish) and its finish edge its actual finish alone (never before its actual
  start); a started row's start edge moves its actual start, and its finish
  edge still changes the duration and never writes an actual finish. No actual
  goes past the data date, or today without one: the drag stops there and the
  notice says why. The calendar's drag (§6.4) follows the same rules. While a
  move or an edge is held, every row whose dates would change is drawn as a
  ghost at its new position, originals faded; Esc cancels with nothing written.
- **Several bars at once** (2026-10-06). `Ctrl`/`Cmd`-click toggles a bar in the
  selection, `Shift`-click extends from the anchor in row order, and a drag on
  empty timeline draws a box that selects every bar it touches (a modifier adds;
  `Esc` restores the previous selection; past the timeline's edge the view
  scrolls, faster the further past). Dragging any selected bar moves them all by
  the same days, **each by its own rule above** — a constraint, actuals or a
  manual start — with the logic limits worked out for the group together, so a
  selected successor is not stopped by a selected predecessor moving with it.
  Each row stops at its own limit and the notice says which did; summaries and
  locked rows are left alone. One undo step; `Alt`+`Shift`+`←`/`→` moves the
  selection a day a press. Resizing, progress and linking stay one bar at a time,
  and a plain click on one of the selected bars selects only it.
- **Right-click.** On a bar: the task's own commands — mark complete or not
  started, link to…, unlink…, set constraint…, trace drivers or successors, add
  a note, open details, duplicate, copy row formatting, split here — above its
  styling. It selects the bar's row, unless that row is inside a selection of
  several, which is kept. On empty timeline: *Copy Gantt as image* and *Export
  Gantt as PNG…* (§12.11) — never the nearest row's bar menu.
- **Critical path tools** (2026-10-03). *Highlight critical path* fades every
  bar and link but the critical ones and the links that drive them (saved with a
  view). *Show only critical* filters to rows at or under the critical threshold,
  keeps their summaries greyed (§3.4) and combines with any other filter (saved
  with a view). *Trace drivers* / *Trace successors* draw one row's driving
  chain back, or everything it pushes forward, at full strength and fade the
  rest — a state of the session, not saved with a view.
- **Row height and bar height** adjustable, including the data-driven bar height
  of §3.5.

### Relationship-line styling

**A line's appearance states what the line is doing, not what type it is.** The
question a scheduler asks of a 4,000-row programme is *which of these is driving
the date* — never *which of these is finish-to-start*. Type is available on
selection and in the detail panel (§3.7); it does not get the visual budget.

| State | Drawn as |
|---|---|
| **Driving and critical** | Heaviest weight, the palette's critical colour (§12.7) |
| **Driving** | Solid, normal weight, the palette's default line colour |
| **Non-driving** | Lighter colour and thinner than driving — present, clearly subordinate |
| **Crossing a hidden row** | **Dashed**, whatever else it is |

- **Dash means one thing only: a dependency you cannot fully see.** Where a
  filter, a collapsed summary or a dynamic view (§14.2) hides one end of a
  relationship, the line is dashed and stops at the edge of what is shown. This
  is §3's no-silent-truncation rule applied to logic: a dependency that vanished
  because a row was filtered out is a dependency someone will plan around.
  Because dash carries this meaning, **nothing else may use it** — relationship
  type must not, and neither may a conditional format.
- **Endpoints.** A small filled arrowhead at the successor end, nothing at the
  predecessor end. Direction is the only thing an endpoint encodes.
- **Lag** is labelled at the line's midpoint when non-zero, and not drawn at all
  when zero. A lag is a decision someone made and is worth reading off the
  screen; a `+0d` on every line is noise.
- **Colour comes from the palette** (§12.7), never from a per-line choice. There
  is no hand-painted relationship line, for the same reason §3.5 gives for bars.
- **The *relative* order is fixed** — critical heavier than driving heavier than
  non-driving. A base weight, adjustable as a display preference so a line set
  legible on a 27" display stays legible on a projector, is **[OPEN]**: the
  ordering is built and the preference is not, and it is left unauthored rather
  than shipped as a control wired to nothing (§18.2).

## 6.3 Board

Kanban. Group by any dropdown, contact, symbol or checkbox column; lanes are
that column's values plus an "uncategorized" lane.

- Cards show a configurable field set and up to one image attachment.
- **Dragging a card between lanes writes the grouping column's value. It never
  changes dates.** This is stated because the alternative — drag-to-reschedule —
  is a plausible-sounding feature that would let anyone move a critical path
  from a phone.
- Swimlanes: a second grouping axis, giving a grid of lanes (e.g. status ×
  contractor). **The second axis may be the PEOPLE on each task** (§7.3's
  assignments, 0.6.6): one swimlane per person, ordered by name, plus *Nobody
  assigned* when anything is; a task with several people is in each of their
  swimlanes and its card names the others. ⚠ That axis is for reading — moving a
  card into another person's swimlane does **not** reassign it, because
  reassigning can move dates (§4.1's resource calendars, §7.4's driving units)
  and a board drag never does.
- **By keyboard** (invariant 9): with a card focused, `Alt`+`Shift`+`←`/`→` moves
  it one lane — the same single write a drop makes. The lanes and swimlanes are
  also actions (`board.setLanes`, `board.setSwimlanes`, `board.moveCard`) and
  View-menu items.
- **A saved view remembers the board's axes** (§6.8, 0.6.6): the lane column and
  the swimlanes — none, a column, or people. Applying the view restores them;
  where the sheet has moved since, each falls back on its own to what the board
  would show anyway — a deleted lane column to the first column that can be
  lanes, a swimlane column that is gone or is now the lanes to none. A view saved
  before 0.6.6 leaves the board as it is. ⚠ In the file this is the view's
  optional `board` key, under schema 9 with no number of its own: 0.6.5 was
  taught to read and keep it before it shipped (decided 2026-10-21), so a 0.6.6
  file opens in 0.6.5 and saves back with its views whole.
- Per-lane WIP limits with a soft warning **[OPEN]** — useful for design and
  submittal workflows, meaningless for site work.

## 6.4 Calendar

Month, week and agenda. Tasks render as spans, milestones as points. Drag to
reschedule with the same auto/manual flow as §6.2. Overlays: holidays from the
project calendar, and any date column selectable as an additional layer
(deliveries, inspections).

- **A move is §6.2's move, day for day** (0.6.6): the same constraint (Start No
  Earlier Than, or the drag constraint Settings choose), the same stop at the
  earliest date logic allows with what it waits on named, a started or finished
  task moving its actual dates and stopping at the data date, a summary or a
  locked row refused in the same words, one undo step and a notice with Undo.
  While a drag is held every task whose dates would change is drawn as an
  outline at its new place and the header says what release will write; `Esc`
  cancels with nothing written.
- **The finish edge** of a span changes its length. ⚠ It lands **on the day it is
  dropped on**: the working days between the old finish and that day, on the
  task's own calendar, are added or taken away. (On the Gantt a day column is a
  unit of length; on a calendar a cell is a date, so Friday → Monday is one
  working day, not three.) An elapsed duration counts calendar days; a finished
  task's finish edge moves its actual finish; a milestone has no finish edge.
- **A drop on a day off snaps the way the engine does and says so**: a start on
  a day the task does not work begins on the next day it does, a finish on the
  last day before, and the notice names the calendar — "Saturday 7 March is not
  a working day on the project calendar", "… on A. Mason's own calendar". The
  Gantt's drag and its `Alt`+`Shift`+arrow say the same sentence.
- **Each task's own days off** — a person's leave, a crew's shorter week (§4.1's
  row → resource → project) — are hatched on its span, distinct from the
  project's days off, which are washed across the whole day. Named in the span's
  tooltip and accessible name; information never by colour alone.
- **By keyboard** (invariant 9): with a task focused, `Alt`+`Shift`+`←`/`→` moves
  it a day, `Alt`+`Shift`+`↑`/`↓` a week, `Alt`+`Shift`+`=`/`-` makes it a working
  day longer or shorter (`row.nudge`, `row.resize`; the Schedule menu too). Focus
  follows the task to its new place, the page turns when it leaves the one
  showing, and the notice is announced.
- **Recurring tasks** (§4.2): the recurring task's own row is not drawn — on a
  calendar each occurrence already sits on its day, so the series' span would
  only add a misleading bar from the first to the last (the reason the Gantt
  draws a hairline and marks). Occurrences show ↻ and drag one at a time.
- **A person filter** shows one person's tasks, or the tasks nobody is on
  (`calendar.showPerson`); the header says whose tasks are showing, in words.
  A saved view remembers it (§6.8, 0.6.6, the view's `calendar` key — §6.3 says
  how 0.6.5 keeps it). A person the sheet no longer names — not in the resource
  pool and on no task — falls back to everyone when the view is applied; a view
  saved before 0.6.6 leaves the filter as it is.
- While a scenario is open (§4.10) every edit here goes to the scenario.

## 6.5 Timeline / Milestone Map

The presentation view carried forward from the original §10.1's "free-form
Milestone Map". A horizontal timeline canvas on which milestones and phase
markers are placed, positioned by date but laid out freely in the vertical axis,
with connectors, annotations, and the media of §6.6.

Its purpose is the board pack and the client presentation — the artifact people
currently rebuild by hand in a slide deck every month from a schedule that is
already out of date. Here it is a view of the live data, so it is never stale.

**Presentation mode (on screen).** A map shown to a room, or captured for a slide,
should be the schedule and not its editor. Presentation mode is the map panel with
its editing furniture taken away:

- **What collapses.** The map's three control rows — the name/export row, the
  instruction line (or the selected marker's tools, which share its place), and the
  underlay/hidden/connector/notes row — and the status line under them. The page
  grows to take the freed height. Nothing on the page changes: the same layout the
  PDF prints, minus the selection highlight, which is editor chrome.
- **Empty-field hints.** No placeholder text is on screen while presenting: the
  map's own fields go with their rows, and the schedule toolbar's empty filter
  field drops its "Filter rows…" hint. A filter that is actually in force still
  shows its text — it says what the schedule beside the map is showing. No other
  placeholder in the app is touched; this is the map's mode, not the window's.
- **It is for looking at.** While presenting, a marker cannot be dragged or
  nudged; clicking a picture still opens it full size.
- **Entered and left** by a *Present* button in the map's own control row, by the
  View menu, and by one conductor action (`map.present`, a toggle, or `on:
  true|false`), so the command palette and an agent reach it as a person does.
  Entering opens the map panel if it is closed. **`Esc` leaves it** when the map
  panel is the one in front — before the Esc ladder's "close the panel" rung, which
  only applies once the map is back to editing. A small *Done presenting* control
  shows in the corner while the pointer is over the map or the control has keyboard
  focus, and is otherwise invisible so it is not in the capture. No default chord
  to enter it: `Mod+1`–`Mod+6` each open a surface, presentation is a state of one
  of them and is entered rarely, and the palette already reaches it from the keys.
- **Not saved.** It is a per-session view state, like which map is open: not in the
  file, not undoable, not shared. Closing the map panel leaves it.

## 6.6 Media on the timeline

Available in Gantt and Milestone Map.

- **Media anchors.** Images, PDF pages, and Draft renders attach to a specific
  row or milestone. The anchor is bound to the row, so when the row moves on the
  timeline the media moves with it. Rendered as a thumbnail; expands to a
  readable modal on click.
- **Timeline underlays.** A site plan, elevation or phase diagram placed behind
  the bars, so temporal phases read against physical zones. Scale, position and
  opacity adjustable; the underlay is a view property, not sheet data.
- Media participates in output (§12.8) — the presentation is the point.

## 6.7 Portfolio

A view across many sheets in a workspace: one row per project, with rolled
summary fields (finish date, variance, % complete, budget, open critical count,
last quality-check score) and drill-through. Filterable by any project-level
attribute.

## 6.8 Views are objects

- Named, described, and owned.
- **Personal or shared.** A shared view is a permissioned object in its own
  right — sharing a view does not share the sheet behind it beyond the columns
  and rows the view exposes (§14.4).
- Duplicable, and settable as a sheet's default for everyone or for a role.
- A view carries its type-specific settings: the Gantt's (§6.2), and since 0.6.6
  the Board's lanes and swimlanes (§6.3) and the Calendar's person filter (§6.4).
- Views appear in search, in dashboards, and as automation targets.

---

# 7. Resources and people

## 7.1 The resource sheet

A workspace-level pool, typed:

| Type | Attributes |
|---|---|
| **Person** | Contact, role, calendar, capacity (hours/day or %), rate(s), cost code, skills/tags |
| **Crew** | A named set of people and/or a headcount, with a blended rate and its own calendar |
| **Equipment** | Quantity available, calendar, hourly/daily rate, mobilization lead time |
| **Material** | Unit of measure, unit cost, supplier, lead time. Consumable — no capacity curve |

- **Rates carry effective dates.** A rate change on 1 July does not retroactively
  restate last quarter's costs. Each resource may hold several named rates
  (standard, overtime, weekend) selectable per assignment.
- **Availability** is a calendar plus a capacity profile over time — part-time,
  leave, a crew that grows from 4 to 12 in July.
- Resources may be shared across projects in the workspace; capacity views
  (§7.5) are therefore cross-project by default.
- External resources — a subcontractor's crew — exist in the pool without those
  people holding accounts.

## 7.2 Enabling resourcing

Per project. Adds the assignment column and the units/work columns to scheduled
sheets. A project can run scheduling without resourcing indefinitely; most first
programmes do.

## 7.3 Assignments

An assignment is *resource + row + units*, where units are a percentage of
capacity, a headcount, or a fixed hours figure.

- Multiple resources per row; each assignment carries its own units, rate
  selection, and optional date sub-range within the row.
- **Driving vs non-driving.** An assignment may be marked non-driving, meaning
  it contributes cost and workload but never influences duration. Inspectors,
  supervision and overheads are non-driving; the crew doing the work is driving.
- Assignment via the grid cell, the detail panel, or drag from a resource list
  onto Gantt bars.

## 7.4 The duration triangle

`Work = Duration × Units`. Fixing two determines the third. Per row, one of:

| Mode | Behaviour |
|---|---|
| **Fixed Duration** (default) | Duration holds. Changing units changes work |
| **Fixed Units** | Units hold. Changing duration changes work |
| **Fixed Work** | Work holds. Adding resources shortens duration |

The default is **Fixed Duration, non-effort-driven**, because that is how
construction programmes are actually built — a 10-day wall is 10 days whether
two or three people are on it, and the alternative default produces schedules
that leap around when someone edits a resource. The established desktop
scheduler's opposite default is a well-known source of confusion.

The mode is a visible column, not a hidden per-task property.

## 7.5 Workload and capacity

- A **heatmap** — resource down, time across — showing allocated versus
  available, at day, week or month granularity. Over-allocation is coloured by
  severity and shows the figure, not just the colour.
- Drill into any cell for the contributing assignments, across every project in
  the workspace.
- **Filters** by role, tag, crew, contractor, project.
- **Forecast view**: committed work against capacity forward in time — the
  resourcing question that actually gets asked, which is "can we take the next
  job?"
- Availability gaps (leave, a crew ending) are drawn on the same surface.
- A **load chart under the Gantt** (2026-10-03), on the Gantt's own timescale so
  a bar sits under the tasks causing it: the busiest day in each period against
  the resource's capacity, over-capacity in red — exactly the days levelling
  (§7.6) would try to resolve — with the contributing tasks on hover. It covers
  the open schedule only for now; load from other projects is not included. A
  resource-by-period table of the same load is a dashboard widget (§12.2).

## 7.6 Levelling

Levelling never rewrites the schedule. It **produces a proposal**:

- A list of suggested moves — row, current dates, proposed dates, the
  over-allocation being resolved, and the knock-on effect on the project finish.
- Each move is individually acceptable or rejectable; accepting a subset
  recomputes the remainder and re-proposes.
- Options: level within float only (default), allow the finish to move, priority
  column to respect, resources to consider, date window to level.
- The whole accepted set is a **single undo step**.

**The review** (0.6.6, *Levelling you approve*). Schedule ▸ Level resources… opens a
non-modal review beside the Gantt — non-modal because the proposed positions are drawn
on the Gantt as ghost bars (the Compare scenarios drawing) and the load chart shows the
proposed load, and a backdrop would hide what the person is deciding about.

- Each move states the row, its dates now and proposed, the delay in **working days on
  the row's own calendar**, the over-allocation it resolves (person, day, load against
  capacity), the float it uses, and — past its float — how far it moves the project
  finish on its own. A move past float says so in words, never by colour alone.
- Accept all, reject all, or move by move; the project finish and the over-allocated
  days left are recomputed on every tick (one schedule run) and spoken by a polite live
  region. Moves keep the dates the whole proposal gave them; leaving one out can leave a
  later one further out than it now needs, which levelling again after applying finds.
- What could not be resolved is listed by person and run of days, each with its
  reason: one task needing more than the person has on its own; every task on the day
  started, an occurrence, constrained, or outside the tasks chosen; or a move that
  would cost the finish while it is being kept. A day nothing can fix is set aside
  with its reason and levelling carries on to the next.
- Options in plain words: keep the finish date or let it move; who moves first (most
  float, or a number column — lowest stays put, blank moves first); whose bookings to
  fix; an optional date window. **Level selected tasks** lets only the selected rows
  move (other rows on the day still count as load); **Level this person** levels one
  resource. Both are on the load chart under the Gantt and in the Schedule menu.
- **Never moved:** a started row; an **occurrence of a recurring task** (§4.12's
  recurrences are held on their pattern's date by start-no-earlier-than, and levelling
  writes its delay into that same constraint — moving one would re-date it off its
  pattern, and the next pattern edit would silently undo the levelling — so an
  occurrence keeps its date, still counts as load, and the other tasks move round it);
  and a row with any constraint other than start-no-earlier-than, which levelling
  would otherwise overwrite.
- Each person's own calendar and leave (§7.1) are their capacity: a day off has none,
  and a move never lands a booking on it.
- Inside a scenario edit (§4.10) the proposal is about the scenario and applying writes
  into it; the live schedule and the room are untouched. On the live schedule applying
  is an ordinary edit, shared through the same operations as any other.
- Applying sends back the proposal's fingerprint; if the schedule changed so that a
  fresh proposal's moves differ, nothing is applied and the person is asked to review
  again. Conductor: `schedule.levelPropose` (read; previews a subset with `accept`),
  `schedule.levelApply` (guarded), `schedule.levelReview` (opens the review);
  `schedule.level` is kept for existing callers.
- The resource load chart (§7.5) lists over-capacity periods in words beside the chart
  and marks each over-capacity bar with a shape as well as colour; while a review is
  open it shows the load with the accepted moves, the load now as a dashed outline.

The same accept/reject diff model is used by scenario merge (§4.10) and by
progress-from-actuals (§4.7). Any operation that would move many dates at once
proposes first. This is a product-wide rule, not a levelling detail.

## 7.7 People, not resources

Separately from the resource pool, every row has an **Owner** — a contact who is
accountable, distinct from whoever is assigned to do the work. Alerts, update
requests and approvals address the owner. A row with no owner is flagged by the
quality check (§5.4), because unowned work is the most reliable predictor of
late work.

**My Work** is a per-person cross-project view: rows they own or are assigned
to, grouped by due window, with the update actions inline. It is the first thing
most users see, and for many it is the only thing they ever use.

---

# 8. Cost and budget

## 8.1 Enabling costing

Per project, independently of resourcing — a project may cost-load rows with
fixed amounts and no resources at all. Enabling adds the cost columns to
scheduled sheets and unlocks §8.5 and §12's cost widgets.

## 8.2 Cost sources

Three, summed per row:

1. **Resource cost** — assignment units × rate × duration, on the assignment's
   rate and dates.
2. **Fixed cost** — a typed amount on the row, with an accrual setting: at
   start, at finish, or prorated across the span.
3. **Quantity cost** — a quantity column × a unit-rate column. This is how
   AEC actually estimates, and where Build's elements bind in (§16.2).

## 8.3 The cost breakdown structure

**Cost codes** are a workspace-level coded list, hierarchical, independent of
the WBS. A row carries a cost code; a row may split its cost across several.
Reporting rolls up either tree — by WBS for the programme, by cost code for the
commercial team — from the same data. Keeping these independent is what lets one
sheet serve both, and conflating them is the usual mistake.

## 8.4 Cost columns

> ⚠⚠ **BUDGET, COMMITTED AND ACTUAL ARE NOW READ-ONLY HERE, 2026-08-28.**
> Record (the records app's `spec.md` §5.4) is the sole writer of commercial
> cost. Sequence displays these and computes over them; it never writes one.
>
> ⚠ The line is *sync the inputs, never the outputs* — A5, and Build `plan.md`
> §7.3 calls it the family rule. **Record holds commercial cost; Sequence
> computes scheduled cost.** Budget moves only through a change order, which is
> Record's object now (§8.6 below).

| Column | Meaning | Writer |
|---|---|---|
| **Budget** | The approved figure | ⚠ **Record** §5.4. Moves only via an approved change order |
| **Baseline Cost** | Captured with the baseline (§5.1) | **Sequence** — it is a snapshot of a derived value, which invariant 2 permits |
| **Committed** | Placed orders and let subcontracts | ⚠ **Record** §5.4 |
| **Actual** | Incurred to the data date | ⚠ **Record** §5.4, fed by its own time capture and supplier invoices |
| **Remaining** | Forecast still to spend | **Sequence** — derived |
| **Forecast (EAC)** | Actual + Remaining | **Sequence** — derived (§8.5) |
| **Variance** | Forecast − Budget. Positive is over | **Sequence** — derived |

⚠ Where Record is absent these are typed locally and stale-flagged, exactly as
Record degrades without Sequence. Neither product requires the other.

## 8.5 Earned value

Computed at the data date, on **% Complete (Physical)** (§4.7), available per
row, per summary, per cost code and per project:

PV (BCWS), EV (BCWP), AC (ACWP), CV, SV, **CPI**, **SPI**, EAC (with selectable
formula — CPI-based, SPI×CPI-based, or remaining-at-budget), ETC, VAC, TCPI.

The formula in use is named on every report that carries an EAC. An unlabelled
EAC is a number three people will compute three ways.

## 8.6 Change control

> ⚠⚠ **MOVED TO RECORD, 2026-08-28.** A change order is a commercial artifact
> with line items, a signature, a content hash and an approver, and it moves the
> contract sum. That is the records app's `spec.md` §5.2, and Record is the only
> writer of it. **Sequence never approves a change order.**
>
> **What Sequence keeps is the fragnet.** An approved change order carries a time
> impact in days; Sequence reads that impact and decides what it does to the
> programme, inserting a fragnet (§5.6) in a scenario first. ⚠ Record says
> "+4 days" and does not say what the programme becomes — if it ever did, the
> seam would be wrong.
>
> ⚠ The mirror rule is Record's: **Record never writes a task.** The two
> sentences are one seam stated from both sides.

## 8.7 Cash flow

- **Time-phased cost** spreads each row's cost across its span by its accrual
  rule, producing period totals.
- **S-curve**: cumulative planned, earned and actual against time, with the
  baseline curve — the single chart every progress meeting opens with.
- Cash flow by period (week, month, quarter), by cost code or WBS, exportable.
- One currency per workspace. Multi-currency is **[OPEN]**.

## 8.8 Schedule of values and payment applications

> **[SPECIFICATION SETTLED — 2026-12-15.]** All six open design questions
> below were answered and implemented alongside the scope boundary settled on
> 2026-07-29: **Sequence owns the schedule of values, periodic payment
> applications, certification/notice tracking, and retention held/released in
> both directions (`outgoing` Owner Claim Out and `incoming` Subcontract Claim
> In), and stops at a certified claim.** Sequence never owns the chart of
> accounts, invoice numbers, tax treatment, payment runs, or ledgers.

A **schedule of values** breaks the contract sum into billable line items, and a
**payment application** claims a percentage of each of them for a period. It is
how the money actually moves on a construction project, and §8 currently stops
short of it: budget, earned value, change control and cash flow are all here,
and none of them is what a contractor sends out on the 25th of the month.

**Both sides of the contract, and that is the point.** A firm runs an SOV in two
directions at once:

- **As contractor** — one SOV against the owner, claimed monthly, certified,
  retained against, and reconciled to approved changes (§8.6).
- **As subcontractor administration** — one SOV per subcontract, each claiming
  *in* against the firm on the same cycle, each with its own retention and its
  own approvals.

The subcontractor SOVs are the majority of the cost on most jobs, so the
contractor's claim out is largely an aggregation of the claims in, plus its own
labour, plant, preliminaries and margin. A product that models only one direction
makes the other a spreadsheet, and the spreadsheet is where the reconciliation
errors live.

**What it must connect to, rather than duplicate:**

- **The cost breakdown structure (§8.3).** An SOV line is a commercial view of
  cost codes, not a fourth tree. Where an SOV line and a cost code disagree, the
  disagreement itself is reportable.
- **Progress (§4.7).** A claimed percentage and a physical percent complete are
  different assertions about the same work, and the gap between them is a
  question worth putting on a report rather than resolving silently.
- **Change control (§8.6).** An approved change moves the SOV; a pending one is
  exposure and is claimed by nobody. The two states must be separately visible.
- **Committed and Actual (§8.4).** A certified claim in is what turns Committed
  into Actual for that subcontract.
- **Invariant 4.** Any bulk movement of claimed values proposes a diff.
- **Permissions (§14).** A subcontractor seeing another subcontractor's SOV is
  the worst disclosure this product could make. Dynamic views (§14.2) are the
  mechanism; whether a subcontractor gets a seat at all is §16.4.

**Settled design decisions (2026-12-15):**

| Question | Decision |
|---|---|
| Standard forms & exports | **Neutral internal model exporting both US continuation-sheet (G702/G703-style) and UK interim valuation & payment / pay-less notice layouts** (CSV, XLSX, JSON). |
| Progress derivation | **Cost code + optional schedule row links**, proposing claimed `This period` values from `% Complete (Physical)` through invariant 4's accept/reject diff (never overwriting silently) and reporting claimed-vs-physical variance. |
| Retention | **Contract default rate + optional per-line override**, with tracked held-vs-released retention and **stepped release milestones** (default 50% at Practical Completion, 100% at Final Completion). |
| Stored materials / materials on site | **Dedicated `Materials stored` column** on each SOV line — counted in total completed & stored and retention, excluded from physical % variance. |
| Contractor vs subcontract SOV structure | **Same unscheduled SOV sheet type** carrying `direction` (`outgoing` vs `incoming`), counterparty, and contract metadata; certified claims-in roll up into Actuals and beside the contractor's Claim Out. |
| Certification & notice cycle | **Built directly into §8.8** as periodic application snapshots (`draft` → `submitted` → `certified` / `disputed`) with certified amounts, disallowance reasons, and payment / pay-less notice dates, so §10 approvals can wrap it later. |
| Scope boundary | **Answered 2026-07-29:** ends at a certified claim; hands invoices, tax, payment runs, and ledgers to the finance system. |

⚠ **The last question came first, and is now answered.** `plan.md`'s risk
register names "document control drifts into building a DMS" as the thing to say
no to early, and "payment applications drift into building an accounting system"
is the same risk wearing different clothes. The scope taken is the defensible
one: **it ends at a certified claim and hands the ledger to whatever the firm
already runs.**

**Where the line falls, stated so it can be enforced:**

| Sequence owns | The finance system owns |
|---|---|
| The SOV — its lines, their values, their mapping onto §8.3's cost codes | The chart of accounts |
| The periodic application: what is claimed, against which line, for which period | The invoice, its number, and its tax treatment |
| Certification: what was assessed, what was allowed, what was disallowed and why | Payment itself — the run, the remittance, the bank |
| Retention held and released, tracked per line | Creditor and debtor ledgers, ageing, reconciliation to bank |
| The audit trail of all of the above (§13.4) | Statutory reporting |

**What follows from taking this line, and is therefore required:**

- **A claim may be derived from progress, and the derivation is visible.** A
  claimed percentage proposed from §4.7's progress is the one thing no accounting
  package can do, because it has no programme. It is proposed, never applied
  silently — invariant 4's accept/reject diff (§7.6) governs it, as any bulk
  movement of claimed values must.
- **The gap between claimed and physical percent complete is reportable, not
  reconciled.** They are different assertions about the same work (§4.7 and
  §8.5), and the difference is a question for a person.
- **Export is a boundary, not an integration.** Certified values, retention and
  cost-code actuals leave in a documented shape (§17.2) and certified amounts can
  come back so §8.4's Committed and Actual stay honest. Direct posting into a
  finance system is **[OPEN]** and is deliberately not promised here.
- **Nothing in §8.8 may become the record of a payment.** A product that stores
  what was paid will be asked to reconcile it, and reconciliation is the whole of
  the thing this section refuses to become.

⚠ **The disclosure risk is the largest in the product.** A subcontractor seeing
another subcontractor's SOV is the worst thing this product could leak; §14.2's
dynamic views are the mechanism and `plan.md` invariant 6 is why it is evaluated
server-side. No SOV surface may be built before that enforcement exists.

---

# 9. Time capture — split with Record

> ⚠⚠ **SPLIT 2026-08-28, and this is a correction to the first draft of the
> split**, which said "§9 moves to Record" outright. Reading §9.4 showed that is
> wrong: entry is a site record, but *feeding the schedule* is scheduling and
> belongs here.

| Was | Now |
|---|---|
| §9.1 Entry, §9.2 Crew entry, §9.3 Approval, §9.5 Export | ⚠ **Record** §4.7. Time capture is a record of what happened on site, which is Record's whole subject. The weekly grid, the foreman's crew entry, the approval workflow and the export all go with it |
| §9.4 Feeding the schedule | ✅ **Stays here**, retargeted |

## 9.4 Feeding the schedule

Sequence reads **approved** hours from Record (the records app's `spec.md`
§4.7). Unapproved hours are not visible to it, because approval is what makes an
hour a fact.

Whether approved hours update progress is a per-project setting, unchanged:

- **Off** — hours are cost only.
- **Suggest** (default) — proposes a % Complete (Units) and remaining duration,
  in the accept/reject diff of §7.6.
- **Automatic** — writes % Complete (Units) directly. ⚠ Never writes % Complete
  (Physical), because hours burned is not work done, and pretending otherwise is
  how earned value gets discredited.

⚠ **Actual Cost is no longer written here.** It is Record's §5.4 column and
Sequence reads it. Actual *Units* remain Sequence's, being a schedule quantity.

⚠ Where Record is absent, hours are entered directly against rows and this
section behaves as it did before the split.

# 10. Records and document control — moved to Record

> ⚠⚠ **MOVED TO RECORD, 2026-08-28. This is the largest single item in the
> split** and the one that decides whether the split was real.
>
> §10 was written when this product was called Manage and was the whole product.
> It is now the records app's `spec.md` §2 and §4, and leaving both descriptions
> standing is exactly how two job lists get born.

| Was | Now |
|---|---|
| §10.1 The principle — *"an RFI log, a submittal register, a punch list and a daily report are all the same thing: a sheet, a form, a status workflow and a report"* | ⚠ **Record §4.1, inherited verbatim.** It is the single most valuable idea the split carries across and re-deriving it would have cost a year |
| §10.2 The form builder | **Record §4.8** |
| §10.3 Records and the schedule | ⚠ **Split.** The records are Record's; *days of cover* — a drawing required for an activity starting in nine days — is a schedule question and returns here as a read of Record's register |
| §10.4 Shipped record templates | **Record §4.2** |
| §10.5 Document control | **Record §2.** ⚠ Record inherits this section's governing distinction unchanged: *document **control**, not document **storage***, and no folder tree |
| §10.6 Documents and revisions | **Record §2.3** |
| §10.7 Transmittals and distribution | **Record §2.4, §2.5** |
| §10.8 Review cycles and comment consolidation | **Record §2.6** |

⚠ **What Sequence keeps is one link and one number.** A schedule row may link to
a document in Record's register, and §10.3's days-of-cover is computed here
because it is a function of the programme. Everything else is read.

⚠ **Sequence does not degrade without Record.** A row's document link becomes a
plain URL, and days-of-cover has nothing to compute over. Both are absences, not
errors — the same honest degradation Record offers in the other direction.

# 11. Automation

## 11.1 Shape

Every rule is **trigger → conditions → actions**, stated in a sentence the user
can read back: *"When Status changes to Delayed, if Total Float is less than 5
days, alert the project manager and set Priority to High."*

Rules are per sheet, named, individually enabled, and show a run history with
what they touched. A rule that would act on more than N rows at once pauses and
asks — the guard against a rule that emails four hundred people.

## 11.2 Triggers

- A row is added.
- A row changes (any column, or named columns).
- A column's value changes to / from a specific value.
- A date column is reached, or is N days before/after.
- A form is submitted.
- On a recurring schedule (daily, weekly, monthly, working days only).
- A schedule quality check completes (§5.4).
- A row's dates moved by more than N days.

## 11.3 Conditions

Any combination of column conditions with AND/OR grouping, including
schedule-derived values — float, criticality, variance, days of cover (§10.3).

## 11.4 Actions

- **Alert someone** — in-app and/or email, with a message that can interpolate
  column values.
- **Request an update** — send a named person a form containing only the fields
  they need to fill, editable without an account and without access to the
  sheet. This is how progress gets collected from subcontractors, and it is the
  single most-used feature of this class of product.
- **Request an approval** — sequential or parallel approvers, with
  approve/reject/comment, writing the outcome to a column and locking the row on
  approval.
- **Assign** an owner or a resource.
- **Set a cell value**, including to a formula result.
- **Move or copy the row** to another sheet.
- **Lock or unlock** the row.
- **Create a linked row** on another sheet — the mechanism behind "an approved
  change creates a fragnet" (§8.6) and "a failed inspection creates a punch
  item".
- **Post a comment**, optionally @mentioning.
- **Record a baseline** — used by "baseline monthly on the 1st".

## 11.5 Ordering and loops

Rules on a sheet run in a stated order, reorderable. A rule's action that
triggers another rule is permitted to a depth of 3, after which the chain stops
and is reported. Self-triggering rules are detected at save time and refused
with the loop shown.

---

# 12. Reporting, output and presentation

## 12.1 Reports

A **report** is a saved query across one or many sheets, presented as rows.

- Source: any set of sheets the reader can access, including "every sheet in
  this workspace matching a name pattern" so new projects are picked up
  automatically.
- Columns are chosen by name; sheets that share a column set (§2.4) report
  together cleanly, which is the reason column sets exist.
- Filters, grouping with subtotals, sort, and summary rows (count, sum, average,
  min, max, and the schedule aggregates — earliest start, latest finish, worst
  variance).
- **Reports are editable in place** where the reader has edit rights on the
  source row. A report of "everything overdue across all projects" that you can
  fix from is worth more than one you have to navigate away from.
- **Sheet summary reports** — one row per source sheet, of sheet-level values
  (project finish, total variance, budget) — for portfolio reporting.

## 12.2 Dashboards

A grid of widgets, per project or per portfolio:

| Widget | |
|---|---|
| **Metric** | A single number with a label, trend arrow, and conditional colour |
| **Chart** | Bar, column, stacked, line, area, pie, donut, scatter |
| **S-curve** | §8.7 |
| **Report table** | An embedded report, live |
| **Gantt snapshot** | A live Gantt at a fixed timescale |
| **Quality check** | §5.4's scorecard |
| **Shortcut list** | Links to sheets, views, reports, files, URLs |
| **Rich text / image** | Titles, logos, notes |

Widgets respect the viewer's permissions — a dashboard shared widely shows each
viewer only the source rows they may see, and says when it is hiding something
rather than silently under-reporting a total.

## 12.3 Report snapshots

Any report or dashboard can be **frozen** as a dated, named, immutable
snapshot — `Progress Report #14, data date 2026-07-24`. Snapshots are listed,
comparable against each other, and exportable. Monthly reporting is contractual;
a report that silently restates last month's numbers when you reopen it is
worse than useless.

## 12.4 Scheduled delivery

Any report, dashboard, view or look-ahead can be delivered on a cadence to a
list of recipients — including people with no account — as PDF or XLSX,
optionally taking a snapshot (§12.3) at the same moment. Recipients, cadence,
format and the accompanying message are all per-delivery.

## 12.5 Output templates

**The working view and the published artifact are different objects.** This is
the central claim of §12.5–§12.11, and it is why people currently rebuild their
programme in a slide deck every month: the established desktop schedulers print
the screen with a page border around it, so anything presentable has to be made somewhere else,
by hand, from data that is stale before the deck is finished.

An **output template** is a named, saved, reusable definition of how a schedule
renders. It owns page setup, the column selection, the timescale, the bar and
milestone styles, the palette, the typography, the title block, the legend, the
annotation layer, and its own filter. It owns **no data**.

Consequences, and each is the point:

- **One sheet produces many artifacts.** The same programme is a 40-page A3
  working schedule, a one-page A1 client summary, a 16:9 slide for the board
  pack, and a 3-week look-ahead for the site wall — four templates, no
  duplicated data, no divergence.
- **Templates outlive the data.** Next month's report is last month's template
  re-run against a new data date. That is the entire monthly-reporting workflow,
  and it should take one click.
- **Templates are workspace assets.** Branded once, applied to every project, so
  every job's output looks like the firm's rather than like whoever produced it.
- **Changing how it looks never changes how you work.** A template cannot write
  to the sheet.

Templates are versioned, shareable, duplicable, and applied to Gantt, Grid,
Board, Calendar, Milestone Map and reports alike — each type honouring the parts
that apply to it.

## 12.6 Page and canvas

- **Page size**: ISO A0–A4, ANSI A–E, ARCH A–E, plus **16:9 and 4:3 slide**
  sizes and an arbitrary custom size. Slide sizes exist because "presentation"
  usually means a deck, and a Gantt that plots to a slide drops in without being
  rebuilt.
- Orientation, margins, bleed, and a safe area.
- **Fit modes**: fit the programme to N pages wide, fit to one page, or fix the
  timescale and tile. Tiled output carries match lines, page coordinates and an
  index sheet.
- **Grid/timeline split ratio** independent of the screen, including
  timeline-only (no columns at all — the presentation case) and grid-only.
- **Row filtering and depth**: the template's own filter, plus collapse-to-level
  N, so a client sees twelve summary bars of the same programme the site sees
  four hundred rows of.
- **Necking and summarization** — a collapsed summary bar may render as a single
  span, or as a necked bar showing the gaps where no child is active. The second
  is honest and is the default; the first is prettier and is a setting.
- **Repeating elements**: column headers, timescale header, title block and
  legend repeat per page, per tile, or once.

## 12.7 The style system

Everything visual is a named, reusable style — never a per-bar colour choice.

**Palettes.** A named colour palette at workspace level, with a **mapping from
data to colour**: status, phase, discipline, contractor, trade, or any dropdown
column drives the fill. Change the palette, every output re-skins. Palettes
carry a print-safe variant and a monochrome variant, because the A3 that goes in
the monthly report is very often photocopied.

**Bar styles.** A named library. Each style sets:

- Shape — rectangle, rounded, chevron, hairline, split, banded. The last two are
  defined below, because a shape nobody has defined is a shape somebody will
  invent.
- Fill — solid, gradient, hatch, pattern, or none.
- Stroke — colour, weight, dash array, cap.
- Height, as a fixed value or scaled from a numeric column (§3.5).
- Progress rendering — overlay bar, hatch, darkened fill, or a separate thin bar
  beneath.
- Baseline rendering — beneath, behind, ghosted, or omitted.
- Endpoints and milestone shapes — diamond, triangle, flag, circle, square, or a
  supplied icon.
- Labels: up to four slots (left, right, inside, above), each bound to any
  column or formula, each with its own type style and an overflow rule.

**`split` and `banded`, defined.** Both are **geometry**, like the four beside
them — a shape is chosen in a named style library, so a shape may not depend on
data the engine has to produce.

- **`split`** — the bar is drawn as **two stacked bands**, each half the bar's
  height, sharing its span. The upper and lower band each take their fill from
  their own binding, so one bar can carry two assertions about the same work
  across the same dates: plan over actual, two contractors sharing a task, or a
  status over a discipline. With only one binding set, the lower band is drawn in
  the same fill at reduced emphasis rather than left empty — a half-height bar
  with a gap under it reads as a rendering fault.
- **`banded`** — a **full-height bar with a contrasting horizontal band through
  its middle third**, the band's colour taken from a second data mapping. The
  band is an annotation on a bar, not a division of it: the bar's own span,
  progress and endpoints are unchanged and still read normally at a glance. This
  is the shape for "these are all procurement activities, and some of them are
  late" — one bar, two facts, one of them subordinate.

⚠ **`split` is NOT the interrupted bar of the established desktop schedulers.** A task whose work
stops and restarts is a *scheduling* fact, and drawing it needs suspend and
resume periods the engine does not produce. It would belong in §12.8's overlays
or in §4, never in a style library — and calling it `split` here would mean a
bar style silently required engine data. Sequence draws interrupted bars since
2026-10-07 — that is §4.2's split task, and still not this clause.

**Which style a bar gets** is decided by the same ordered rule list as §3.5,
resolved per property. A template may **inherit the sheet's screen formatting,
override it entirely, or layer on top of it** — stated explicitly per template,
because inheriting silently is how a client deliverable ends up carrying the
scheduler's private amber highlighting.

**Typography.** Font family and per-element size, weight, colour and case for:
title, subtitle, column header, cell text, summary row, bar label, milestone
label, timescale tiers, legend, footnote. Row banding, indentation guides and
grid line weights sit here too.
The families offered are the ones installed on the computer, **except the
operating system's own** — any family whose name starts with `.` (`.SF NS`,
`.New York`; 16 of 175 on a Mac, measured 2026-09-30). Every font menu on the
platform hides them and the webview refuses the name, so one chosen here would
preview in a fallback font. Owner report, 2026-09-30.

**Column header angle.** A column header may be set at an angle — horizontal,
diagonal or vertical — as a template default with a per-column override, on the
same layering the rest of §12.7 uses.

It exists because a narrow column with a long name is the ordinary case and not
the exception: a grid strip sized to leave room for the timeline gives
*Predecessors* and *% Complete (Duration)* nothing, and the alternative is
truncating the one piece of text that says what the column **is**.

**What bounds the text changes with the angle, and that is the substance of this
clause.** At 0° a header is bounded by the column's **width**. At 90° it is
bounded by the header band's **height**. Between them it is bounded by neither
alone. A header rotated without its bound moving with it is a header truncated to
nothing — worse than the horizontal one it replaced.

**The header band sizes itself to the angle**, to a stated maximum. Rotation buys
room only if the band may grow into it; a fixed band with vertical text is a
heading nobody can read.

**Any angle from 0° to 90° is allowed**, not a fixed set. 0, 45 and 90 are the
ones that matter and a chooser should offer them, but the value is a number: a
header tuned to exactly fill its band is a legitimate thing to want, and refusing
it would be an arbitrary limit dressed as a design. The consequence is that band
sizing is trigonometric rather than three known cases, and that a saved template
may carry any value in the range.

Rotated text reads **bottom-to-top**, ascending left to right. Top-to-bottom is
legible and wrong in Latin script — every spreadsheet and drawing schedule a
reader has seen goes the other way.

**Where the header sits in its column.** A header is aligned within its own
column — at the **start**, the **middle** or the **end** of the column's width —
as a template default with a per-column override, alongside the angle.

⚠ **A rotated header must clear the column rule.** Its baseline runs along the
column's edge, which is exactly where the dividing line is drawn, so an
unadjusted rotated header has the rule struck through its glyphs. Alignment is
measured from the column's inner edge, never from the line itself.

The default depends on the angle, because the sensible place differs: a level
header starts at the column's leading edge, where it sits over the cells it
names, and a rotated one is **centred**, which is the conventional look and
clears both rules by the widest margin. Stating one default for both would make
one of them wrong.

The angle and the alignment are separate settings because they answer different
questions: the angle is how much horizontal room the header needs, and the
alignment is where the room it does not need goes.

**Screen and page both.** §12.5 lets the published artifact look different from
the working view, but the constraint is identical in each: the grid on screen has
the same narrow columns and the same long names. Two answers to one question is
the drift §12.7's shared style vocabulary exists to prevent.

## 12.8 Timescale, overlays and emphasis

- **Timescale**: up to three tiers, each with its own unit, format, and
  alignment. Fiscal years, ISO week numbers, project-relative weeks ("Week 34"),
  and contract periods are all selectable — a client who thinks in contract
  weeks should not be handed calendar dates.
- **Period bands** drawn behind the bars: phases, sections, contract milestones,
  seasons, shutdowns. Named, coloured, labelled, and driven by data or entered
  on the template.
- **Non-working shading**, today line, data date line, progress line (§4.7) —
  each independently on, off, or styled.
- **Emphasis**: a **curtain** greys everything outside a chosen date window or
  row set, and a **highlight** does the inverse. This is what turns a 400-row
  programme into a slide about the next six weeks without producing a second
  schedule that will disagree with the first.
- **Media and underlays** (§6.6) render with the schedule — the site plan behind
  the bars, the render anchored to the milestone.

## 12.9 The annotation layer

A template carries a persistent layer of things placed on the page rather than
derived from data: text boxes, callouts with leaders, arrows, shapes, images,
logos, a legend block, a north point, a QR code to the live view, and freeform
notes.

Annotations are anchored either to the **page** (a logo, a title) or to a **row
or date** (a callout on the critical milestone), and an anchored annotation
moves when its target moves. They persist across re-runs, which is what makes
next month's report a re-run rather than a rebuild.

This layer is the single largest reason people leave a scheduling tool to
produce a deliverable, and its absence is why the deliverable stops matching the
schedule.

**Legend blocks** are generated, not drawn: the bar styles actually used, the
formatting rules in force, relationship types, the calendar key, the data date,
and §4.7's out-of-sequence setting. A legend that is hand-maintained is a legend
that is wrong.

## 12.10 Packs

A **pack** is an ordered set of outputs produced in one action as one document:
cover page, contents, narrative, the programme, the look-ahead, the S-curve,
the quality-check scorecard, the change register, the milestone map, appendices.

- Section numbering, page numbering and pagination run across the whole pack.
- Each component carries its own template; the pack carries the branding.
- **The monthly report is a pack**, bound to a snapshot (§12.3) and delivered on
  a schedule (§12.4). Producing it should be one click, and reproducing last
  month's identically should also be one click.
- Packs export as a single PDF, or as one file per component.

## 12.11 Fidelity, binding and export

- **The designer is WYSIWYG.** What the layout designer shows is what plots,
  at the same page size, with the same fonts and the same pagination. Anything
  else and the template gets tuned by trial-and-error against a printer.
- **Outputs bind to a snapshot or to live data**, stated per output. A report
  pack binds to a snapshot so it is reproducible; a dashboard binds live. An
  unbound output that silently restates itself is worse than no output.
- **Every plotted output records** its data date, snapshot, template name and
  version, and who produced it — in the title block, not in a file property.

| Format | Contents |
|---|---|
| **PDF** | Any view or pack, vector, via §12.5–§12.10. Optionally with OCG layers per phase, contractor or status, toggleable in Redline (§16.1) |
| **PNG / SVG** | Any single output at a chosen resolution — the drop-into-a-deck path |
| **XLSX** | Grid data with hierarchy, formatting and formulas where they translate |
| **CSV** | Flat, with a WBS code column to carry hierarchy |
| **ICS** | Milestones and dated rows, as a subscribable calendar feed |
| **Schedule XML / XER** | §17 |

**The Gantt as an image** (2026-10-06). *Copy Gantt as image* puts the view's
rows, across the dates on screen, on the clipboard as a PNG — drawn by the
plotter, never a screenshot, so no selection marks or scroll bars; light
colours at twice screen resolution — and says what it copied. A clipboard that
refuses says why and offers the picture as a file. *Export ▸ Gantt as PNG…*
chooses the width (or a scale), the dates, the rows, whether the grid's columns
and the title block are drawn, and light or the app's colours; included columns
keep their own widths, so the picture widens rather than cutting a header.

**[OPEN]** — an editable PPTX export. Slide-shaped PDF and PNG cover the real
need (the artifact lands in the deck and stays correct); a genuinely editable
PPTX invites someone to edit the numbers, which is the failure mode this whole
section is designed to remove. Deferred, and possibly refused.

## 12.12 The two shipped families

Templates ship in two families, because the two jobs pull in opposite
directions and most users will only ever adjust a shipped one.

| | **Report** | **Presentation** |
|---|---|---|
| For | The monthly pack, the contractual submission, the site wall | The board deck, the client update, the bid |
| Page | A3/A4 portrait or landscape, tiled | A1/A0, or 16:9 slide |
| Density | Every row, full column set, small type | Collapsed to summary, few or no columns, large type |
| Colour | Print-safe and photocopy-safe; status-driven | Full brand palette; phase-driven |
| Bars | Plain, baseline shown, progress hatched | Styled, gradients, media anchors, period bands |
| Emphasis | None — the whole programme is the point | Curtain to the window being discussed |
| Annotation | Legend, title block, footnotes | Callouts, imagery, narrative text |
| Binding | Snapshot | Snapshot |

---

# 13. Collaboration

## 13.1 Comments

- Threaded, per row, and a sheet-level conversation — and, since 0.6.6, a
  conversation per shared scenario and per task inside one (§4.10), on the same
  comments: an @mention there notifies and grants nothing.
- **@mentions** notify regardless of subscription settings and **grant the
  mentioned person visibility of that row.** *(Decided 2026-07-31 by the user.
  The `[OPEN]` above it read: "auto-granting access is convenient and is also how
  data leaks; the default should probably be to notify and request access on
  their behalf." **The decision goes the other way, deliberately** — a mention
  that does not let somebody see what they were mentioned about is a
  notification about nothing, and the request-and-approve alternative puts an
  admin between a site engineer and a question about one task.)*
  - The grant is for **that row only**, never the sheet.
  - ⚠ **It is recorded, attributed and revocable like any other grant** — it
    appears wherever permissions are listed, saying who granted it to whom and
    when, and it can be withdrawn without withdrawing the comment. An access
    grant that exists only as a side effect of a comment is one nobody can
    audit, and this one widens access without an administrator, so it is the
    last thing that should be invisible.
  - ⚠ **Mentioning does not let somebody grant what they do not have.** A
    commenter who cannot see a row cannot mention somebody into it.
  - ⚠ **Revoking the row's grant does not delete the comment**, and deleting the
    comment does not revoke the grant. They are separate acts with separate
    records; collapsing them would make "tidying up a thread" silently change
    who can see a programme.
- Resolve/unresolve, with resolved threads collapsed but retained.
- Reactions, edit, delete-own. Deleted comments leave a tombstone in the
  activity log.
- Comments survive row moves between sheets.
- **A per-row indicator in the row gutter** shows how many comments a row
  carries, and opens that row's thread. It is drawn only when the count is
  above zero — a badge on every row of a four-hundred-row programme trains
  people to stop seeing the one that matters.
  - ⚠ **The gutter indicator cannot be turned off, and that is the point.**
    §2.1's Comment count column may be hidden, reordered, or never added, so a
    column alone would let a sheet hide the fact that somebody has asked an
    unanswered question on a row. The column is what makes the count sortable
    and filterable; the gutter is what makes it unmissable.
- **Comments are stored with the programme** and survive closing and reopening
  it. They are **not yet shared** — a collaborator does not see them, and the
  panel says so. A thread is saved, not sent.

## 13.2 Attachments

- Per row and per sheet. Drag-and-drop, paste, or from a linked storage service
  **[OPEN]**.
- **Versions** — re-uploading the same filename creates a version, with the
  history retained and any version restorable.
- Preview in place for images and PDFs; PDFs open in Redline where it is
  installed (§16.1).

## 13.3 Presence and concurrent editing

### Presence

**Presence** is who is here and where they are working: a name, a colour, the
sheet a person has open, and the cell they have selected in it.

- A person may be in the project and on **no sheet** — reading a dashboard, a
  report, a portfolio. They are listed as present with no position rather than
  omitted; "who is on this project" is a different question from "who is in this
  sheet", and both get an honest answer.
- **A position is one anchor cell, never a selection range.** What a collaborator
  needs is where somebody is working, and the spreadsheets everyone already uses
  show exactly that. A range is also the one shape that cannot be shown safely:
  spanning rows a reader may not see, it either draws a highlight over nothing or
  reveals how far the sheet extends, and §14.2's whole promise is that a recipient
  is never told what to ignore.
- **A whole-row selection is reported as a row with no column, and a whole-column
  selection as a column with no row** — even though §3.1's `Shift+Space` and
  `Ctrl+Space` leave the underlying active cell with both. A marker on the row edge
  is the accurate picture of "this person has the row"; picking out one cell inside
  it would be a worse one. ⚠ It also matters for the second axis below: it makes
  "a row with no column" an ordinary state a reader sees every day.
- **An anchor may be marked as being edited**, so a cell somebody is typing into
  is visible before the value lands. It is advisory and never a lock: it exists to
  make the overwrite below *rarer*, and it must not be able to prevent one.
- **A dropped connection removes a person immediately.** A cursor that lingers
  after someone has gone reports that they are watching when nobody is, which is
  worse than showing nothing at all.
- **Presence is attention, not action, and is never history.** §13.4 records what
  *changed*; where a cursor was is not retained, not exportable and not in the
  audit log. A tool that logged where people looked would be a different product,
  and one nobody should want on a project.

### Presence is filtered by permission, on two axes

Both follow from §14.2, and neither is a display preference:

- **The roster — who a reader is shown at all.** A member of the sheet sees the
  other members. A **dynamic-view recipient sees nobody but themselves**: §14.2
  promises that recipients never see "each other", and a presence roster is the
  easiest place in the product to break that promise, because it would name every
  other subcontractor on the job without anyone deciding to.
- **The position — where a reader is shown they are.** For the people a reader
  does see, an anchor is narrowed to what that reader may see. A row they may not
  see is withheld; so is a column they may not see. **Anything withheld takes the
  editing mark with it** — "somebody is typing on this row, in no cell you can
  see" is itself the disclosure that a hidden column exists.

**Every narrowed result is a state a reader already sees for innocent reasons.** A
withheld column leaves a row with no column, which is what a whole-row selection
looks like; a withheld row leaves a position in the sheet and nothing in it, which
is what somebody who has clicked away from the grid looks like. Redaction that
produced a *distinctive* shape would announce itself, and "that person is
somewhere I am not allowed to see" is the fact §14.2 is trying not to state.

### Concurrent editing

- Concurrent edits to different cells apply live to everyone.
- Concurrent edits to the *same* cell resolve last-write-wins, and the loser is
  shown a banner naming who overwrote them, with a one-click restore of their
  value. Silent loss is the failure mode to design out; blocking locks are worse
  than the problem.
- Structural operations that affect many rows — a sort applied to the sheet, a
  levelling merge, a scenario merge, a column type change — take a brief
  exclusive lock, announced to anyone in the sheet. **That announcement is about
  the sheet, not about a person, and is not presence** — it must arrive for
  someone who is shown no roster at all.
- Exact conflict semantics beyond this are **[OPEN]** and belong in `plan.md`.

### Columns in a shared sheet

- **Stored and synced.** A column's *shared definition* — name, type, description,
  locked, header angle and alignment (§12.7), column formula (§3.6), validation
  (§2.2), the type's options (a dropdown's values, a currency, a symbol set) and its
  system role — travels live as one `column` op per column (wire 1.3.0,
  `model/wire.ts`, `model/columnSync.ts`), written whole and resolved
  last-writer-wins, so a rename and a retype made at once by two people cannot
  combine into a column neither described. Its place travels with it, as the column
  before it. Adding a column (Insert ▸ Column…, or Adopt bringing a scenario's
  columns, §4.10), retyping, a formula, rules, values and moving are all sent;
  removing one — today only by undoing its addition — is sent as a delete.
- **Each person's way of looking does not travel:** column **width**, **hidden**
  and the frozen block stay with the person. A colleague's change keeps this
  person's width and hidden for the column, and a new column arrives visible at the
  default width.
- **A column arrives before the values written to it**: its op goes in a frame of
  its own ahead of the commit's rows and cells. A value that does arrive first is
  kept and shows the moment its column lands.
- **A delete is final against anything older.** It takes the column's values with
  it, as a row delete takes the row's cells; the room keeps the delete as the
  winner, so a late, older add cannot bring the column back, and a value for the
  deleted column that arrives afterwards is dropped. A newer add does bring it back.
- **The schedule's own columns are the engine's** (A5): the room may move or rename
  one, never create, delete, retype or re-role one — each client mints them for
  itself (`reconcileSystemColumns`), so a remote create would double them.
- **Not an undo step, and never undone here.** A colleague's column is carried
  into this person's undo and redo history, so their next Undo cannot delete it
  (and send that delete to everyone); Undo of their own add still removes it.
- **Scenarios stay local** (§4.10): columns added, moved or retyped while editing
  a scenario are not sent as column ops, and a colleague's column lands on the live
  schedule, not on the scenario on screen. (A *shared* scenario's columns travel
  inside the scenario itself — below.)
- **Known limit.** One column always converges; two people reordering *different*
  columns of the same neighbourhood in the same instant can leave that
  neighbourhood's order differing between screens until somebody next moves one.
  Columns have no stored order key (rows do, D14), and adding one is a file-schema
  change. A move placed beside a column another person is deleting does converge.
- An older collaboration server, or a colleague on a version before 1.3.0, refuses
  the column frame and nothing else: they get the values, as before, without the
  column.

### Scenarios in a shared sheet

What §4.10's **Share** sends, and to whom (0.6.6, wire 1.4.0).

- **A shared scenario travels as `scenario` ops** (`model/wire.ts`,
  `model/scenarioShare.ts`): a header — name, note, columns, schedule settings,
  recurring patterns, who shared it and when — and the tasks in parts, each part
  its own last-writer-wins value, and every message well under what the room
  accepts in one. A colleague's screen shows a version only once every part of it
  has arrived, and keeps the last whole one meanwhile. An edit re-sends the part
  it touched and the header; unsharing sends the header's removal first and then
  clears the parts. The room keeps the removal, so an older share arriving late
  cannot bring a scenario back.
- **They go after everything else** in a batch, each in a message of its own, so
  an older server or colleague that does not know the kind loses the scenario and
  nothing else.
- **Only to full members.** A scenario is a copy of every row and column: the room
  sends one only to a reader who sees the whole schedule, refuses one from anyone
  else, and refuses a change to a shared scenario from anyone but the person who
  shared it. Its conversation is withheld from the same readers.
- **Not the file, and not the undo history.** A colleague's shared scenario is held
  for the session, never written into this person's file and never an undo step;
  leaving the room takes it away.
- **Joining.** A joiner is sent the room's shared scenarios with the rest of the
  schedule. The room's copy of a scenario this person shared themselves marks it
  shared again, and anything they changed in it since — even with no session open —
  is sent.
- **The same scenario id in two places.** Scenario ids travel in the file, so two
  people working from copies of one schedule hold the same scenario under one id.
  The room keeps whichever was shared first and refuses the other's share as not
  theirs to write. The second person is told so — at Share when the colleague's is
  already in the room, in the refused changes when the two crossed — and offered
  **Share as a copy**: the same scenario under a new id, the original left as it is.
- **A colleague's unshare is said.** When a scenario on this person's screen is
  withdrawn — open to look at, or in their Scenarios panel — a screen reader hears
  who withdrew it, and focus that was on its banner, its row or its conversation
  moves somewhere that remains rather than being lost.

## 13.4 History and audit

- **Cell history** — every change, with old value, new value, who and when,
  reachable from any cell.
- **Row history** — the same, rolled up, plus creation, moves, and linked-record
  events.
- **Sheet history** — structural changes: columns added or retyped, rules
  changed, baselines taken, calendars edited, permissions changed.
- Any row is **restorable** to a prior state; a deleted row is recoverable from
  a retention window.
- The activity log is filterable and exportable, which is what an audit or a
  claim actually needs.

## 13.5 Notifications

- In-app centre, email, and a digest (immediate / daily / weekly / off) set per
  user with per-sheet overrides.
- Subscribe to a sheet, a view, a row, or a saved filter — "notify me about
  anything critical in this project" is a filter subscription.
- Every notification names the **cause**, not just the effect (§5.3).
- A per-workspace quiet-hours setting, and a hard cap on notifications per user
  per hour, above which the rest arrive as one digest. A tool that floods people
  gets filtered to a folder and then the alerts stop working.

## 13.6 The rule about discussion

A comment thread is never the source of truth. Where a decision changes the
work, it must land in a column — a status, a date, an owner. The UI supports
this directly: any comment can be promoted into a cell edit or a linked record
in one action, and the resulting change cites the comment.

---

# 14. Sharing and permissions

## 14.1 Roles

| Role | Can |
|---|---|
| **Owner** | Everything, including delete and transfer |
| **Admin** | Everything except delete/transfer. Manages permissions, locks, structure |
| **Editor** | Edit rows and cells, comment, attach. Cannot change structure |
| **Editor (no share)** | As Editor, cannot invite anyone |
| **Commenter** | Read, comment, attach, respond to update requests |
| **Viewer** | Read and export |

Roles apply at workspace, project, sheet, report, dashboard and view level, with
the more specific winning. Group-based assignment is supported; groups are
workspace objects.

**Two ties that "more specific wins" does not settle, both decided 2026-07-29:**

- **A direct assignment beats a group assignment at the same scope.** A user is
  more specific than a group they happen to be in, which is the principle this
  section already applies to scopes. Naming a person is the more deliberate act,
  and it should not be overridden by their membership of something.
- **Between two group assignments at the same scope, the LEAST privileged wins.**
  This is the safe direction rather than the expected one, and it is chosen
  knowingly: most systems people have used union group grants, so an administrator
  may be surprised that adding someone to a second group can *reduce* their
  access. That surprise is the cheaper failure. Nobody notices over-permission
  until it has leaked, and §8.8 names the worst case this product has — one
  subcontractor seeing another's schedule of values. Widening access later costs
  a support request; narrowing it after a disclosure costs the customer.

⚠ **Because the second rule is the surprising one, the product must explain it.**
Wherever an effective role is shown, the grant that produced it is named, and a
grant that *lost* a tie is shown as having lost and why. A permission model that
resolves silently is one an administrator cannot audit, and this is the same claim
§4.9 makes about dates and §18.2 makes about settings: the product explains its
own state.

## 14.2 Dynamic views

The mechanism that makes external collaboration workable: a **dynamic view**
gives someone a filtered, column-restricted slice of a sheet.

- "This subcontractor sees only rows where Contractor = them, only these six
  columns, and may edit only % Complete and Comment."
- The recipient never sees the sheet, the other rows, the hidden columns, or
  each other. They do not need to be told what to ignore.
- Edits write through to the sheet and appear in history attributed to them.

This is how a schedule gets updated by the twenty people who actually know the
status, without any of them being given the programme.

## 14.3 External people

- **Viewers and commenters are free.** Charging for the people who only read the
  thing is how these products end up with three users and a monthly PDF.
- ~~**Form submitters need no account** (§10.2).~~ ➡️ **Record's, 2026-08-28** — the form builder moved with §10. The principle is unchanged and Record inherits it; it is simply no longer a thing Sequence does.
- **Update-request recipients need no account** (§11.4).
- Published read-only links, with optional expiry, password and a "no download"
  flag. Published links are listed with their access counts and revocable
  individually.

## 14.4 Sharing a view is not sharing a sheet

Stated explicitly because it is the most common way permission models leak:
granting access to a view, report or dashboard grants access to **exactly the
rows and columns that object exposes**, evaluated per reader, and nothing more.
Where a shared object would show a reader data they cannot see, it hides it and
says so.

---

# 15. Desktop, web and agent

Three surfaces, one product.

## 15.1 Desktop

The authoring environment, and the peer of Redline and Draft. Everything in this
spec, plus:

- Bulk grid work at scale, and long undo history.
- Levelling (§7.6), scenarios (§4.10), impact analysis (§5.6).
- Output template design and plotting (§12.5–§12.11).
- Import and export (§17).
- Redline and Draft interoperability (§16).
- Offline (§15.4).

## 15.2 Web

Available to everyone, including free viewers and external collaborators:

- All view types, read and — with rights — write.
- Cell editing, row detail, comments, attachments, @mentions.
- The **Why is this date?** panel (§4.9). Anyone questioning a date should be
  able to get the answer where they are.
- Timesheets (§9), forms (§10), update requests and approvals (§11.4).
- Reports, dashboards, snapshots, and export to PDF/XLSX.
- Dynamic views (§14.2).

Not in the web surface: **applying** a levelling proposal, scenario merge, plot
setup, and structural sheet administration. These are low-frequency,
high-consequence operations, and a browser is the wrong place to do them from a
phone at a site meeting.

> ## ⚠⚠ AMENDED 2026-09-23 — **levelling apply and scenario merge are allowed on the web, behind confirmation**
>
> Owner's ruling (`WEB_PARITY.md` #29, #30), when the owner set the goal of the web version
> working like the desktop. The reason above still stands — both are high-consequence — so the
> answer to it is a CONFIRMATION rather than a refusal: the web asks a person before applying or
> merging, and an agent needs the `proposal` consent on every surface, as it always did. Each lands
> as one undo step. ▶ The list above now reads, in effect: *plot setup and structural sheet
> administration* — and `WEB_PARITY.md` #31/#32 record that neither of those is enforced by the
> code either, which is still open.

> ## ⚠⚠ AMENDED AGAIN 2026-09-23 — **the list is EMPTY: the web surface withholds nothing**
>
> Owner's rulings on `WEB_PARITY.md` #31 and #32, the same day, toward the goal that the web
> version works like the desktop:
> - **Plot setup** is allowed on the web. Choosing, duplicating and editing an output template had
>   always worked there; only `app.info` said otherwise, and it now reports `plotSetup: true`.
> - **"Structural sheet administration" is struck.** Nothing ever defined it or enforced it, and
>   the nearest readings — column structure, permission administration — have always run on the
>   web.
>
> ▶ What remains different about the web is what a browser cannot do (`WEB_PARITY.md` group d) and
> what it does through different means (files, fonts, offline) — not what it is refused.

> ## ⚠⚠ AMENDED 2026-09-17 — **interchange left this list, because it had never been on it in the code**
>
> This clause read *"…plot setup, **import/export of XER/Schedule XML files**, and
> structural sheet administration"*. **Nothing has ever enforced that.**
> `file.importXer`, `file.exportXer`, `file.importScheduleXml` and
> `file.exportScheduleXml` all run on the web surface, while `schedule.level` and
> `schedule.scenario.merge` refuse there by name — so the clause named four
> actions and reached none of them. Schedule XML interchange has shipped that way for weeks.
>
> ⚠ **The exclusion's own reason does not carry to interchange.** The three that
> remain are *low-frequency and high-consequence*: applying a levelling proposal
> rewrites dates across a programme, a scenario merge is irreversible, plot setup
> configures what a client is handed. An import creates a NEW DOCUMENT and an
> export only produces a file — neither destroys anything, and export is how
> somebody takes their schedule elsewhere, which §17.2 calls a commercial promise
> rather than a convenience.
>
> ▶ Ruled by the owner, 2026-09-17: leave it running and amend the clause. ⛔ The
> alternative was enforcing it, which would have **removed working capability
> from a shipped web build** — a spec correcting itself against behaviour nobody
> had complained about, at the cost of the one direction §17.2 says must never be
> a retention hostage.

⚠ **Levelling may be PREVIEWED on the web surface; only applying it is desktop.**
Amended 2026-08-12. What makes an operation belong on this list is *consequence*,
and showing a proposal has none — it moves no date and writes nothing. Refusing
the preview denied a reader the answer to "what would it take to resolve this
over-allocation?" on the surface §14.3 promises free viewers, while the conflicts
that prompt the question were already listed right above it.

⚠ **This is the line this list already draws elsewhere, not a new principle.** It
says "scenario **merge**", not "scenarios" — forking and diffing work on the web
and only the merge refuses. §12 is the same shape: plot *setup* is excluded while
preview and export are explicitly available. Levelling was the outlier in naming
a whole feature where the others name the applying step.

## 15.3 The field

There is no separate mobile application in this scope. The web surface is
responsive, and the workflows a site actually needs from a phone — daily
report, punch item with photo, timesheet, % complete update, look-ahead review —
are designed to work at that size, single-column, with large targets and camera
upload. A native field app is **[OPEN]**, deferred until the responsive surface
proves insufficient rather than assumed.

## 15.4 Offline

Desktop only. A project may be taken offline; cached sheets remain readable and
editable, and changes queue. On reconnect, changes replay and conflicts surface
per cell with both values and a choice — never a silent merge, never a silent
loss. The offline state, and which projects are cached, are always visible.

**A cached project is a copy, and the product says so.** Where a project also
lives on a server, the server's copy is the one that is right and the local copy
never claims otherwise. Three things a user can see follow from that:

- **Which is authoritative, and when.** A project open from a cache while
  disconnected is labelled as such, alongside how many of its own changes are
  waiting to be sent.
- **A partial cache says it is partial.** Someone who may see twelve rows of a
  four-hundred-row programme (§14.2) caches twelve rows, and the cache is
  presented as twelve rows of a larger programme — never as a four-hundred-row
  programme that happens to be missing rows. Saving it back can only ever offer
  those twelve rows' changes; it can never assert anything about the rest.
- **Reconnecting can lose a change, and must show which.** Every queued change
  that loses its race arrives as the same per-cell choice above, with the value
  that beat it and who wrote it. A reconnection that reported nothing is a
  reconnection that hid something.

> The mechanism behind this — what the file holds, how the queue replays, and
> how the two copies are reconciled — is implementation and lives in `plan.md`
> **A16**, which resolves it as a cache rather than a second authority.

### Working offline in a shared schedule — what is built (0.6.6)

Someone in a shared schedule whose connection drops keeps working, and nothing
they do is lost or silently decided for them:

- **Every change waits until the room confirms it.** A change is not "sent" when
  it leaves the computer but when the room has handled it; a connection that dies
  quietly (out of Wi-Fi range, a closed lid) puts everything unconfirmed back in
  the queue. A sent change that goes unconfirmed for half a minute is treated as
  a dropped connection, so "Offline" shows promptly rather than after the network
  gives up.
- **The queue survives a restart or a crash.** It is written to the app's own
  storage as it changes — not into the schedule file, so it does not depend on
  saving — one queue per person, room and schedule. The next time that person
  connects to that room, the queue is restored *before* the room's copy arrives,
  its changes are put back on screen (even if the schedule was never saved), and
  they are sent with the stamps they were written with: an hour-old offline edit
  never beats what happened while its author was away.
- **The person always knows the state.** The status bar says *Offline — N changes
  not yet sent*, *Sending…*, and *All changes sent*; it is not switchable, because
  it is a warning. Its tooltip lists the waiting changes, and **Send now** retries
  without waiting for the next backoff step. Closing the window with changes
  waiting says how many, that they are kept, and that they will be sent next time.
- **Reconnecting is paced.** The waiting changes go only after the room has
  accepted the connection (a refused connection keeps them), in batches the room's
  limits allow, a column before the values written to it and comments last. A
  batch the server refuses whole is retried, and after three attempts reported.
- **Others' edits made meanwhile arrive and merge** by the ordinary
  last-writer-wins rule — through the reconnect delta, or the room's whole copy
  for a fresh session, which is raced against the queue rather than written over
  it.
- **A refused change is said, and kept.** "That column was deleted by a colleague",
  "your role on this schedule does not allow that change" and the rest, in words,
  with the change described as it was when it was made (its row and column may no
  longer exist) and its value in full. The list survives a restart until the person
  clears it, and each change — or all of them — can be copied to put back wherever
  it belongs now. Re-applying a refused change automatically would be a second
  edit guessing what the person meant, against a room that just said no. An edit
  made offline to a row a colleague deleted meanwhile joins the same list — the row
  has gone from the screen with the delete, and the room would otherwise take the
  edit without a word.
- **A queued change that replaced a colleague's value is surfaced.** The rule
  stays last-writer-wins. But when an offline change wins over a value somebody
  wrote while this person was away — a value they never saw — a notice names the
  colleague, shows both values, and offers **Keep theirs** (an ordinary new edit
  that puts their value back) or **Keep mine**. It is decided by what the person
  had seen when they typed, not by comparing clocks alone: the value they chose to
  replace, or one older than it, is not news. A queued change that *loses* is
  §13.3's conflict, with its restore.

Everything here is reachable by name as well as on screen — Tools ▸ Offline
changes: `collab.pendingChanges`, `collab.retrySend`, `collab.keepTheirs`,
`collab.keepMine`, `collab.dismissRefused`.

**Not yet built.** The cached-project model above — taking a project offline on
purpose, a list of cached projects, a partial cache labelled as partial. A row a
colleague deleted is learned only from the reconnect's catch-up of recent changes:
after a restart, or an absence longer than the room keeps those, the room's whole
copy is merged instead — a reader with limited access is sent only some rows, so a
missing row cannot be read as a deleted one — and the row stays here, with any
offline edit to it sent. "Replaced a colleague's value" notices are not kept
across a restart. Edits made after *leaving* the room on purpose are not queued —
only a dropped connection queues.

## 15.5 The agent surface

**Everything Sequence can do is available to an AI agent, because everything
Sequence can do is a named, schema-validated action** — the same one the button
calls. There is no separate "AI feature", no parallel code path, and no subset
of the product reachable only by clicking.

The practical claim: a project engineer can ask their assistant *"which
activities starting in the next three weeks are waiting on an open RFI, and
what's the days-of-cover on each"* and get a real answer from the live
programme — because §5.5, §10.3 and §4.9 are all actions, not screens.

**It acts as a person, not as software.** An agent connects on behalf of a
signed-in user and has *exactly* that user's rights (§14.1). It sees what a
dynamic view (§14.2) would show them and nothing more. There is no service
account with elevated access, and a tool call is never a permission bypass.

**Three levels of consent**, because "an agent can do everything a user can do"
is only safe if the dangerous things still ask:

| | What the agent may do |
|---|---|
| **Read** | Freely. Query any sheet, view, report, resource or explanation it has rights to |
| **Change** | Single-row edits directly. Anything that would move many dates — levelling, scenario merge, progress-from-actuals — comes back as an accept/reject proposal (§7.6), never applied |
| **Send** | Never alone. Transmittals (§10.7), scheduled delivery (§12.4), notifications and published links require explicit human approval at the moment of sending |

**Where it runs.** Locally against the desktop app, and remotely against the
collaboration server. The second matters more than it sounds: a firm running
self-hosted (§16.4) gets an agent that can read and drive its programme
**without any project data leaving the building** — which is the only form of
AI assistance a lot of this industry's clients will permit at all.

**What it is not.** Not an autonomous scheduler. Nothing in this section lets an
agent re-baseline, re-plan or compress a programme unattended; §5.6 already
refuses automatic target-date solving for humans, and it is not on offer here
either.

---

# 16. Suite interoperability

Sequence is the third product of the family, after Redline and Draft, and there is
now a fourth it interoperates with: **Build**, a parametric building modeller
whose elements know what they are. What follows is behaviour available when the
sibling application is present; nothing here is required for Sequence to work
standalone.

⚠ **Draft and Build are not interchangeable here, and §16.2 says which is which.**
Draft draws geometry and every line means only what it looks like; Build's wall is
a wall, on a level, in a phase. Anything Sequence wants to *reconcile over time* — a
quantity that must still be the same quantity next week, a phase, a 4D scrub —
needs the second kind. Raw geometry is still Draft's.

## 16.1 Redline, and Record

> ⚠⚠ **RENAMED AND LARGELY MOVED, 2026-08-28.** *Editor* is **Redline**. And
> everything in this section that was about pinning a record to a drawing is
> Record's, because Record owns both the drawing register (§2) and the anchor
> (§3) — a durable reference to a place on a sheet that survives the sheet being
> reissued, which is a problem this section never solved.

| Was | Now |
|---|---|
| Open a drawing from a task | ✅ **Stays.** A schedule row links into Record's register, which opens it in Redline |
| Punch items pinned to drawings | ⚠ **Record §3, §4.3.** The pin is an **anchor**, and Record carries it forward across revisions |
| Markups become records | ⚠ **Record §11.2.** Redline writes markup geometry; Record holds status, assignee and due date, linked by id |
| Plot the programme with layers | ✅ **Stays.** Gantt output (§12.11) is Sequence's own artifact |
| Register reconciliation | ⚠ **Record §2.3.** *Current-set-always* and the superseded-revision watermark are Record's mechanism |

⚠ **Build `plan.md` §7.2 cites "Manage's `spec.md` §16.1" for the punch-item
pattern it extends.** That citation now resolves here and is redirected to
the records app's `spec.md` §3 — see the amendment owed to Build.

## 16.2 Build, and Draft

⚠ **Amended 2026-07-30.** This section specified all four of the clauses below
against **Draft**, and every one of them actually wants **Build**. The mechanism
was right and is preserved word for word; only the sibling it points at has
changed. The reason is short: Draft has assemblies of solids, and *a volume from
Draft is a number with no identity to reconcile against next week*. Build has a
wall, of a type, on a level, in a phase — which is what a quantity column that
must stay the same quantity, and a 4D scrub, actually need.

### From Build

- **Element to task.** Selecting an element or a selection of them in Build and
  dragging it into a Sequence sheet creates a row carrying the element's identity
  and its quantity (volume, area, length, count) into a quantity column, which
  then drives cost (§8.2) and duration where a production rate is set.
- **The link is live and non-destructive.** When the model changes, the row is
  **flagged out of date** and shows old versus new quantity. It is never silently
  rewritten — a programme that changes because someone moved a wall, without
  telling anyone, is worse than a stale one.
- **Phase assignment.** Build elements can be tagged with a Sequence row or phase,
  and Sequence can colour a Build view by schedule status. ⚠ **A phase in Build and
  a phase in Sequence are the same phase**, not two lists that happen to share
  names — otherwise the colouring is a confident lie, which is worse than no
  colouring.
  - ⚠ **The status is asked AT A DATE, and the date is a parameter.** *Not
    started*, *in progress* and *complete* are not properties of a phase; they are
    what a phase is at a moment. The colouring asks at the data date and the 4D
    scrub asks at whatever the slider says, and they are the same question. A
    colouring that fixed the date would be a scrub that cannot slide.
  - ⚠⚠ **Unmatched must render AS unmatched.** An element whose phase names no
    Sequence phase, a phase Build could not agree on, and a phase with no rows in it
    are each *unknown* — and they may **not** fall through to *not started*, which
    is a schedule claim. That is this bullet's own rule applied to the one case
    that produces it: a model quietly showing "nothing has started here" about work
    Sequence has never heard of is the confident lie, arriving by the back door.
  - ⚠ A phase covers elements no Sequence row is bound to, and a bound row may sit in
    no phase. **Both are ordinary**, not error states, and the reader is told which
    it is looking at rather than being left to infer it from a colour.

  ⚠ **What crosses, and how, is `plan.md` D19** — an architecture decision and
  deliberately not stated here.
- **4D scrub** — a date slider over the Build model showing what is built, in
  progress and not started at that date, driven live by the schedule. This is the
  payoff of the family owning all of this. ⚠ **The `[OPEN]` on scope is closed**:
  it was gated on Draft's 3D work, and it is not — it needs Build's phases and the
  element↔row link, and nothing else.

⚠ **How the quantity actually crosses** *(written 2026-07-31, building it — this
section described the promise and named no transport)*: **Build exports a
quantity-link document and Sequence imports it.** A link names the Build elements it
stands for and what to measure over them; **Build never stores the number** and
re-measures it each time, which is what makes *"live"* true rather than aspirational.
⚠ The dragging gesture above is a **courier** for exactly this record, not a
different mechanism.

- ⚠⚠ **An import NEVER writes an accepted quantity.** It sets the incoming value
  beside it and the row reads *out of date — was X, Build now says Y*. Accepting is
  a deliberate act, and it is the only thing in the mechanism that can change what a
  row is worth.
- ⚠⚠ **A changed BASIS flags the row even when the number is identical.** Build's
  §14.3 gives three ways to measure a wall and they can coincide; a row silently
  re-based is exactly the change-without-telling-anyone this section refuses.
  A changed element COUNT flags it too — the same total over fewer walls is a
  different quantity, and it is how a deletion in Build becomes visible.
- ⚠ **A link no row is bound to is reported, never turned into a row.** What work a
  quantity represents, when it happens and what it costs are Sequence's to author.
  ⚠ And a bound row whose link vanished **keeps its quantity** — a link deleted in
  Build does not mean the work stopped, and zeroing a priced row would be the silent
  rewrite this section forbids.
- ⚠ **The quantity does not live in the row's cells.** Those are authored values
  (A5), and this is a value Sequence neither authored nor can derive — it has no model
  to recompute it from. It is a third kind of value and it has its own home.

⚠ **Neither product writes the other's derived values** (`plan.md` A5, applied
across the boundary). **Build owns the quantity**, because it falls out of the
model; **Sequence owns the duration and the cost**. A quantity Sequence could edit
would be a number the model no longer agrees with, and a duration Build could set
would be a schedule nobody typed.

### From Draft

- **Raw geometry** — a length, an area, a count taken off a drawing — still comes
  from Draft, and lands the same way. ⚠ What it does **not** get is the live link
  above: there is nothing stable to re-measure against, so the quantity arrives as
  a value somebody took off, and stays one. That is a real difference in what the
  row promises, and §4.9's rule applies — the row says which kind it is rather
  than leaving the reader to assume.

## 16.3 Shared across the suite

One account, one workspace membership, one notification centre, one contact
list, one set of firm branding assets used by Redline's stamps, Draft's title
blocks and Sequence's output templates (§12.7).

## 16.4 Hosting: self-hosted or cloud

Sequence is hosted by the same collaboration server Redline uses, in the same
two configurations, on the same licence. This is a product commitment, not an
implementation note: **a firm can run the entire suite on its own hardware, and
its project data never leaves the building.**

**What the server holds for Sequence:**

- Live sheet state — the collaborative session behind §13.3's presence and
  concurrent editing.
- ~~**Document revisions and their file bytes** (§10.5–§10.8)~~ ➡️ **Record's, 2026-08-28** — document control moved, so a Sequence server holds no document revisions. ⚠ **Attachments (§13.2) STAY** — they hang off a comment, which is §13's, not off a register entry. Their version history stays with them.
- Snapshots and produced packs (§12.3, §12.10).
- The activity and audit log (§13.4).

**Self-hosted.** A licensed firm runs the server on its own box. Every one of
the above lives on their infrastructure, under their backup policy and their
retention rules. Nothing is phoned home except licence validation. This is the
answer for the firms — government, defence, and a growing share of contractors
whose client contracts now say so — that cannot put project data in someone
else's cloud, and it is a position most competitors in this category cannot
take at all.

**Cloud.** We operate it. Same behaviour, same features; the difference is
operational, not functional. There is no capability withheld from the
self-hosted build to drive people to the cloud.

**Moving between them** is supported in both directions, using §19's portable
workspace archive. A firm that starts on the cloud and later must self-host is
not trapped, and neither is the reverse.

**One set of members and roles.** The server's own administration and Sequence's
workspace administration (§19) are two views of the same membership, never two
lists that can disagree. An admin who removes someone in either surface has
removed them.

**Seat metering counts editors only.** §14.3 promises that viewers, commenters,
form submitters and update-request recipients are free, and that promise is
load-bearing — it is the reason the schedule gets updated by the twenty people
who know the status. Metering must therefore count only members holding Editor
rights or above. A metering rule that counts anyone who opens a dashboard would
quietly delete §14.2 and §14.3 from the product.

**Sequence is its own licensed product, additive on the same licence and the same
server.** Decided 2026-07-29 (`plan.md` D6). What a customer can therefore
expect:

- **A firm running Redline self-hosted adds Sequence to the server it already has.**
  It is enabled on the licence they already hold — no second install, no second
  server, no second administration surface. The "one set of members and roles"
  promise above requires this, and would be broken by anything else.
- **Metering is per product, on the rule this section already states.** A person
  holding Editor rights or above *in Sequence* consumes a Sequence seat. Viewers,
  commenters, form submitters and update-request recipients remain free, in both
  products, and §14.3's promise is unchanged.
- **Someone who marks up drawings and never opens a programme costs nothing in
  Sequence**, and the reverse. The two products have different users inside the
  same firm, and a single bundled tier would charge every Redline customer for a
  scheduler they did not ask for.

⚠ **Packaging does NOT follow §18.3's two views.** A cheaper "scheduler-only"
seat was considered and refused: §5.5's constraint join — an activity starting in
nine days whose drawing is not issued for construction — only exists while
documents and the schedule are one product, and selling a seat that cannot see
documents would sell that join away. §18.3 also states plainly that a profile
never carries permissions; making one into an entitlement would contradict it.
**A profile is a view, and must never become a price.**

**[OPEN]** — whether agent access is an entitlement or on by default, and whether
an agent session consumes a metered seat (§15.5). It is the same commercial
question one level down, and it is not settled by the above.

> **Architecture note, deliberately not made here.** How the server stores sheet
> state, how document bytes are held and versioned, how the sync semantics of
> §13.3 are realized, and how the wire schema is versioned are all
> implementation, and this spec does not decide them. They belong in `plan.md`
> and in the servers repo. What §16.4 fixes is only what a user can choose and
> what they are promised as a result.

---

# 17. Import, export and interchange

## 17.1 Getting in

| Source | Notes |
|---|---|
| **XLSX / CSV** | A column mapper with type inference and a preview. Hierarchy detected from leading indentation, from a WBS-code column, or from a nominated outline-level column |
| **Schedule XML** | Tasks, hierarchy, logic with lag, calendars, constraints, baselines, resources, assignments, costs |
| **XER, and its XML counterpart** | The same, plus activity codes → dropdown columns, UDFs → typed columns, and the WBS → row hierarchy |
| **Hosted-spreadsheet export** | Sheets, columns, hierarchy, attachments where the export carries them |
| **Paste** | §3.2, for the common case of a fragment of someone's spreadsheet |

## 17.2 Getting out

XLSX, CSV, PDF, PNG, ICS (§12.11), Schedule XML, and XER. Export is not a
retention hostage; a customer who wants to leave can take a working schedule
with them, and saying so plainly is worth more in a sales conversation than the
lock-in is worth in renewals.

## 17.3 Fidelity

Import and export both produce a **fidelity report**: what came across, what was
approximated, and what has no equivalent. It is shown before the import commits
and is saved with the sheet.

Fields with no Sequence equivalent are **preserved as opaque columns**, hidden by
default and written back on export. A round trip through Sequence must not destroy
data it did not understand.

## 17.4 Round-trip caveats

Stated up front rather than discovered:

- Sequence's three % complete columns (§4.7) collapse on export to whichever the
  project nominates as headline; the other two are exported as UDFs where the
  target supports them.
- Sequence's data-driven bar formatting (§3.5) has no equivalent in either target
  and exports as static bar colours.
- Scenarios, dynamic views, automation rules, dashboards, forms and comment
  threads do not export to Schedule XML or XER at all. They are listed in the fidelity
  report so nobody assumes they did.
- A recurring task's pattern (§4.12) exports to none of them. Its occurrences go
  out as ordinary tasks or rows (and as separate events in ICS); Schedule XML also
  carries the format's recurring flag, which is what lets Sequence work the
  pattern out again on import.

---

# 18. Settings, templates and standards

## 18.1 Where a setting lives

Every setting is authored at exactly one of five scopes, and the **more specific
scope wins** — the same precedence rule §14.1 uses for roles, deliberately, so
this product has one answer to "which one applies" rather than two:

| Scope | Holds | Example |
|---|---|---|
| **User** | Preferences that follow a person between projects and machines | Theme, density, which panels are open, keyboard layout |
| **Workspace** | Standards a firm sets once | Branding, output templates (§12.5), named calendars (§4.1), cost codes (§8.3), date and number display, first day of the week |
| **Project** | Anything a job legitimately does differently | Its own calendar, data date cadence, currency |
| **Sheet** | Behaviour of one sheet | Whether the schedule engine is on (§1.2), column set, rule set (§3.8) |
| **View** | How this saved way of looking behaves (§6.8) | Timescale tiers, row height, link mode, bar labels |

**A setting declares whether narrower scopes may override it.** A workspace
standard that cannot be overridden is a *policy*; one that can is a *default*.
Both are legitimate and the difference must be visible — a person changing a
value that will be ignored is being lied to.

⚠ **Personal versus standard is decided per setting, not per category, and the
hard cases are hard.** Date display is a preference to the person reading a
screen and a standard to a firm whose reports must match. The rule: **if it can
appear on a deliverable, the workspace may set a standard for it**, and the
user's preference applies only to their own screen. Where that line falls for
units, number formatting and week numbering is **[OPEN]**.

**What is not a setting**, and must not drift into being one:

- **Permissions** (§14) — a permission is evaluated per reader; a setting is not.
- **Templates and rule sets** (§18.4, §3.8) — objects that are named, saved and
  applied, with their own lifecycle.
- **View state** (§6.8) — a saved view is a named object, not a preference.
- **Anything that changes data.** A setting changes how the product behaves, not
  what the programme says. A "setting" that edited a date would be an edit.

## 18.2 The settings surface

**One place, and everything in it.** Every setting that changes behaviour
appears here, is **searchable by name**, and is reachable without a mouse. A
setting that exists but cannot be found is indistinguishable from one that does
not exist, and a product accumulates those quietly.

Each setting shows:

- **Its scope**, and **where its current value came from** — set here, inherited
  from the workspace, or shipped default. This is the same claim §4.9 makes
  about dates and §3.8 makes about rules: the product explains its own state.
- **Reset**, per setting and per group, back to the inherited value. Reset means
  "inherit again", not "shipped default", wherever something is inherited.

**Changing a workspace standard is offered to projects as a diff, never pushed
silently** — the same rule §18.4 states for templates. A firm that retitles its
report block should not discover it has restyled forty live programmes.

**Settings are readable and writable by name**, so an agent, the command palette
and a keyboard user reach the same list a person clicks through. There is no
settings-only capability.

⚠ **There is no Settings *menu*, and there must not be one.** Settings are
reached from **Tools ▸ Settings…**, from the rail, from the command palette and
by keyboard — four ways into *one* surface. A top-level Settings menu would
inevitably grow items that change behaviour without appearing in the panel, and
the first such item breaks this section's whole claim. The only neighbouring
items Tools carries are the ones that *switch* between saved bundles rather than
setting anything: **Tools ▸ Profiles ▸** (§18.3's shipped and personal profiles).

⚠ **No hidden settings, and no settings for things that are not built.** A
switch wired to nothing is worse than a missing feature: it is a promise the
product does not keep, and it is invisible in a screenshot.

## 18.2.1 The settings tree

Two levels: a group in the left rail, a strip of sections within it. That is
the shape Redline uses and the one this family should share — a person moving
between the two products should not have to learn a second filing system.

⚠ **The SHAPE is shared; the contents are not.** Redline's tree is full of
drawing, measurement, stamps and takeoff. None of that exists here, and
carrying it across would be the fork rotting in place. What follows is Sequence's
own, and every row names the scope (§18.1) it is authored at.

| Group | Section | Holds | Scope |
|---|---|---|---|
| **General** | General | Startup behaviour, what opens on launch, recent-file count, autosave | User |
| | Profiles | Named bundles of settings + layout (§18.3) | User |
| | License | This build's version and dates; the licence it is under (Apache-2.0 from 0.6.4), its copyright, Read and Save a copy of the licence; a way to support development. Sequence is open source from 0.6.4 (decided 2026-10-10): nothing is accepted and no build expires, so there is no agreement, no countdown, no key field and no Buy button. (Through 0.6.3 B this section showed which beta agreement was accepted and when, and how long the build had left) | Machine |
| | Shortcuts | The keybinding registry (`keymap.md`), including unbound commands and their reasons | User |
| | Updates, About | Version, release channel, licence (§16.4) | User |
| **Interface** | Theme | Light/dark/system, accent, density | User |
| | Layout | Where the rail and panels dock, which panels exist, what opens by default | User |
| | Status bar | Which elements it shows | User |
| **Grid** | Rows and columns | Default row height, banding, freeze count, indentation guides | User (view may override) |
| | Dates and units | Date display format, first day of the week, duration display (`d` / `ed`, §4.2), number and currency format | ⚠ Workspace standard, user override for their own screen only — §18.1's deliverable rule |
| | New sheets | Default column set (§2.4), whether the schedule engine starts on (§1.2) | Workspace |
| **Scheduling** | Calendars | Named calendars, the workspace default, working weeks and holidays (§4.1) | Workspace, project override |
| | Defaults | New rows auto or manual (§4.6), default constraint behaviour, default duration | Workspace |
| | Progress | How % complete is measured, whether a stated percentage or remaining duration wins (§4.7), data-date cadence | Workspace |
| | Quality | Which DCMA checks run and their thresholds (§5.4) | Workspace, project override |
| **Output** | Templates | The workspace's output templates (§12.5) and which is the default | Workspace |
| | Export | Default page size, DPI, what a "quick export" produces (§12.11) | User, workspace default |
| **Collaboration** | Sharing | Default share behaviour, link expiry, whether external people may comment (§14.3) | Workspace |
| | Notifications | Digests, quiet hours, what is worth telling someone about (§13.5) | User |
| | Server | Which server this workspace talks to, self-hosted or cloud (§16.4) | Workspace |
| **Agent** | AI | Provider, model, what an agent may do without asking (§3.1's guards) | User, workspace policy |
| | MCP | The local bridge, and the remote endpoint when it exists (§15.5) | User |
| **Advanced** | Data | Retention windows, export of the activity log (§19) | Workspace |
| | Developer | Diagnostics, verbose logging | User |

⚠⚠ **The two Scheduling rows above read `Project` until 2026-09-01 and now read
`Workspace`.** Same amendment as §4.6 and §4.7, and the same reason: `project` is
in §18.1's ladder and is resolved, and there is no project entity to author a
value at. **The rows were blocked on a missing ENTITY, and every document here
said they were blocked on a missing SCOPE** — which is why they sat unbuilt while
Scheduling ▸ Quality shipped at workspace scope one tab away. When §1.2's
multi-sheet project lands, both rows move to `Project` and the workspace value
becomes the firm's standard beneath it.

⛔ **`Output ▸ Export` cites "what a quick export produces (§12.11)" and there is
no quick export.** §12.11 is *Fidelity, binding and export* and defines nothing
of the kind; nothing in the product does one. **Raised rather than invented** —
either §12.11 grows the clause or this cell loses the phrase, and which is a
ruling. Recorded 2026-09-01 while building the row.

⚠ **Five of these sections are not lists of settings, and that is correct.**
**General ▸ Profiles**, **Shortcuts**, **License**, **Updates, About** and
**Output ▸ Templates** render a **bespoke surface** rather than a column of
controls, because none of them has a value to point a control at:

- a **profile** is a record a person creates — save, apply, rename, delete — and
  a list of records is not a setting (§18.3);
- a **keybinding** belongs to the registry in `keymap.md`, including the commands
  that are deliberately unbound and the reason for each;
- **License** and **Updates, About** *report* rather than configure — what was
  accepted and when, what this build is and whether it can update itself;
- an **output template** is a record too (§12.5), and the section publishes one
  of them as the workspace's default. A fixed list of choices could only name
  the templates that ship, so the one a firm actually made could never be its
  default — half a feature, in the shape of a whole one.

⚠⚠ **This clause named only License until 2026-08-30, and the product had grown
three more that fit the same reasoning.** The sanction was written for the first
case anybody met and read afterwards as an exception for that case, which left
three surfaces looking like drift when they are the rule applied consistently.
**The test is whether the section has a value to point a control at, not which
section it is.**

⚠ **A fifth joined on 2026-09-01 — Output ▸ Templates — and the count above is
the part to distrust.** The rule is the sentence in bold; the list is an example
of it and has now been wrong twice. **Apply the test, do not check the list.**

⛔ **It does not license an empty tab.** A section still appears only when the
thing it shows exists — a bespoke surface that reports nothing is the
"coming soon" tab this clause forbids, wearing a different hat.

⚠ **Permissions are NOT in this tree**, though §19's admin duties overlap it.
A permission is evaluated per reader (§14); a setting is not. The permissions
surface is its own thing, and putting "who may see what" one tab away from
"which theme" invites the mistake of treating access as a preference.

⚠ **A section appears only when the thing it configures exists.** Scheduling ▸
Quality is real; Collaboration ▸ Server is not, until there is a server. An
empty tab that says "coming soon" is the wired-to-nothing switch again, wearing
a different hat.

## 18.3 Profiles

A **profile** is a named bundle of one person's settings *and* their workspace
layout — which panels, which menus, which arrangement. Switching profile swaps
both, so "Scheduling" and "Project management" are one click apart rather than
twenty.

- Profiles are **personal**. A workspace may ship suggested ones; a person may
  edit, add and delete their own, and may always get back to the shipped set.
- A profile **never carries data, permissions or project settings**. Switching
  profile cannot change what a programme says, only what you are looking at.
- **Two are shipped**, matching §0's two audiences, and they are deliberately
  **asymmetric** — not a full view and a cut-down one. Each hides what the other
  needs, because the point is two working products inside one, and a "subset"
  profile would only be the same product with fewer icons.

| | **Scheduling** | **Project management** |
|---|---|---|
| **Rail panels** | Schedule · Row detail · Quality check · Baselines · Views and filters · Conditional formatting · Resources · Settings | Schedule · Row detail · Documents · Comments · Notifications · History · Resources · Views and filters · Permissions · Settings |
| **Hidden panels** | Documents · Comments · Notifications · History · Automation · Permissions | Quality check · Baselines · Conditional formatting · Automation |
| **Dock** | Schedule + Row detail, Schedule in front | Schedule + Board + Row detail, **Board** in front |
| **Menus** | All | All except **Schedule** and **Rules** |

**Resources appears in both**, and deliberately: §7.6's levelling is a scheduling
act and §7.5's capacity is a management one. A panel two roles both need is not
evidence the split is wrong.

**Notifications (§13.5) goes with the conversation, not with the logic.** The
centre reports comments and @mentions, so a profile that hides Comments and
History and then showed a feed of events about them would be reporting on a
conversation it had decided not to carry. It is hidden in Scheduling for the same
reason those are, and it is not a judgement that a scheduler wants no
notifications — hiding is not restricting, and the panel stays one command away.

**A hidden panel hides its menu too.** Project management hides the Conditional
formatting panel, so it hides the Rules menu with it — a menu that authors an
object whose panel is absent is the wired-to-nothing switch §18.2 warns about,
arrived at from the other end.

⚠ **Neither profile may leave the programme off the screen.** Project management
leads with the Board, because a PM works the job through statuses — but the
Schedule is docked beside it, not omitted. A profile that opened onto a board
with the programme nowhere would be a view of the product with the product
missing, and on a sheet with no groupable column (§6.3) it would open to an empty
panel. **A profile chooses what leads, never whether the schedule exists.**

**What each is for.** Scheduling is the profile for the person who owns the
logic: the DCMA check (§5.4), baselines and variance (§5.1–§5.2), and the
formatting that makes a critical path readable. Project management is the profile
for the person who owns the *job*: what is issued, what is asked, who answered,
and §5.5's constraint join — an activity starting in nine days whose drawing is
not issued for construction — which is the reason §0 treats these as one product
and not two.

Beyond those founding two asymmetric profiles, five additional role-tuned
profiles are shipped: **Design Studio** (Board / Mood Board and Network leading
with File Explorer, Comments, and Resources visible), **Executive & Reporting**
(Milestone Map leading alongside Dashboards, Reports, Baselines, Cost, and
Scenarios), **Field & Look-ahead** (Calendar and Board leading with Look-ahead
and File Explorer), **Network & Systems** (Network leading beside Board and
Automation), and **Full Studio** (all workspace views and rail panels visible).

⚠ **Hiding is not restricting, and a profile is not a permission.** Everything a
profile hides remains reachable by name from the command palette and by keyboard
(`keymap.md`), and switching profile is one click. A project manager who needs a
baseline is one search away from taking one; nothing is withheld, and no profile
grants anything. This is the clause above — "a profile never carries data,
permissions or project settings" — read the other way round, and it is why the
two sets can be aggressive without being a licensing surface.

⚠ **A profile records what it HIDES, never what it shows.** A profile listing its
visible panels would freeze at the day it was saved: every panel added in a later
release would be absent from every existing profile, with nothing on screen to
say why. The two shipped profiles above are therefore defined by their *Hidden*
row, and the panels named in the first row are what remains today.

## 18.4 Templates and standards

- **Project templates** — calendars, cost codes, column sets, standard sheets,
  automation rules, report and dashboard set, branding, permission groups.
- **Sheet templates**, **form templates**, **report and dashboard templates**.
- **Column sets** (§2.4), **rate tables** (§7.1), **named calendars** (§4.1) —
  workspace-level and reusable.
- A template can be updated and its changes **offered** to projects created from
  it, as an accept/reject diff. Never pushed silently.
- *Built 2026-10-03:* **File ▸ New…** starts from Blank, a shipped programme or a
  saved template, at a chosen start date that every template date moves with
  (calendar holidays are real dates and stay). **Save as template…** keeps the
  structure — rows, outline, logic, constraints, columns, calendars, views,
  rules, bands, reports, dashboards, automation and settings — and leaves out
  progress, the data date, baselines and snapshots, comments and history,
  scenarios, assignments, pictures and maps, and locked rows; the dialog lists
  both before saving.
- **Task templates** (0.6.5) — a saved group of linked rows ("Pour a slab":
  formwork → rebar → pour → cure → strip) dropped into any schedule.
  **Insert ▸ Save as task template…** keeps the selected rows — a summary with its
  whole subtree — by Duplicate's rules (§3.3): links among the saved rows with
  their types and lags, values, constraints, deadlines and manual dates,
  formatting and resources are kept; links to rows not saved, progress,
  baselines, comments, attachments, cost-code splits, Build quantity links and
  locks are not. The dialog lists both. Task templates are kept per user, not in
  the schedule, so saving one is not an edit; a name already taken is refused
  unless replacing is asked for. They can be renamed, deleted, and exported and
  imported as a file.
  - **Insert ▸ From task template…** places the block below the selected row's
    subtree at its level, or at the end of the schedule, as one undo step, and
    selects the new rows. Rows are new every time, so the same template inserted
    twice is two independent blocks.
  - Values are matched to the receiving schedule's columns by description — the
    name column, a system column by its role, any other column by name and type —
    never by id. A value with no matching column is left out and named.
    Resources are found again by name in this workspace's pool; one the pool does
    not have is not assigned, and is named.
  - **Dates move with the block**: every dated value shifts by the days between
    the template's earliest start and the chosen start (or, with none chosen, the
    data date, else the project start). An optional "start no earlier than" date
    pins each first task — one with no link into it from inside the template —
    unless the template gave it a constraint of its own.
  - A recurring task saved with all of its occurrences keeps its pattern, and is
    re-dated on insert as §4.12 describes.
- Shipped library: Design & Procurement Programme, Site Works Programme, Fitout
  Programme, 3-Week Look-Ahead, Punch List, RFI Log, Submittal Register, Daily
  Report, Risk Register, Change Register, Resource Capacity.

---

# 19. Search, admin and retention

- **Global search** across sheets, rows, comments, attachment contents, reports
  and dashboards, permission-filtered, with type and workspace facets. Recent
  and saved searches.
- **Admin**: members, groups, roles, licence assignment, domain policy, SSO
  **[OPEN]**, workspace-level defaults for every per-project setting in this
  spec.
- **Retention**: deleted rows, sheets and attachments recoverable for a
  configurable window before hard deletion. Hard deletion is an explicit,
  logged, Owner-only action.
- **Backup and restore** of a whole workspace to a portable archive, restorable
  into a new workspace. Scheduled automatically, and downloadable by the Owner
  at any time.
- **Audit export** — the full activity log over a date range (§13.4).

---

# 20. Release shape

Not a commitment, but the order that keeps each phase independently useful. A
phase that does not stand alone is not a phase.

**Phase 1 — the schedule people will keep updated.**
§1 objects · §2 columns · §3 grid · §4 scheduling engine · §5.1–5.3 baselines,
variance, alerts · §5.5 look-ahead · §6.1–6.4 grid/Gantt/board/calendar ·
§12.1–12.2 basic reports and dashboards · §12.5–12.9 output templates ·
§13 collaboration · §14 sharing including dynamic views · §15.1–15.2 desktop and
web · §16.4 hosting · §17 XLSX/CSV/Schedule XML import.

Deliberately included in Phase 1 despite the cost:

- **Dynamic views (§14.2)** — the only reason the schedule gets updated by
  anyone but the scheduler.
- **"Why is this date?" (§4.9)** — the only reason anyone trusts it.
- **Output templates (§12.5–§12.9)** — the artifact *is* the product to everyone
  who does not open the app. A schedule nobody can present is a schedule that
  gets re-drawn in a slide deck, and from that moment the tool is bookkeeping.
  This is why §12 is the largest section in the spec.
- **§16.4 hosting** — self-hosting is not a late-stage enterprise feature here;
  it is the reason a whole class of firm can buy at all, and retrofitting it is
  much harder than starting with it.

⚠⚠ **AMENDED 2026-08-28 BY THE SPLIT WITH RECORD.** Phases 2 and 3 below were
written when this product was the whole product. **Forms, records, document
control and time capture are Record's now** and are struck here rather than
deleted, because a release shape that silently loses a line reads as a phase
that was finished.

**Phase 2 — the project management product.**
§7 resources and capacity · §8 cost, budget and earned value ·
~~§10.1–10.4 forms and records~~ **→ Record §4** — ⚠ but **§10.3's constraint
flags STAY**, as a *read* of Record's register: *days of cover* (a drawing
required for an activity starting in nine days) is a question about the
programme · §11 automation and update requests · §5.4 quality check ·
§12.3–12.4 snapshots and scheduled delivery · §12.10 packs ·
§17 XER import/export · §18 templates.

**Phase 3 — depth.** ⚠ It was *"document control and depth"*; the document
control half is gone.
~~§10.5–10.8 document control, transmittals and comment consolidation~~
**→ Record §2** · ~~§9 timesheets~~ **→ Record §4.7, except §9.4 *feeding the
schedule*, which stays** · §7.6 levelling · §4.10 scenarios · §5.6 impact and
recovery · §6.5–6.6 milestone map and media · **§16.2** Build and Draft
interoperability — ⚠ §16.1 is **Redline** now and largely Record's, keeping only
*open a drawing from a task* and *plot the programme with layers* ·
§15.4 offline.

⚠⚠ **AND THE REASONING BELOW WENT WITH IT.** This paragraph said document
control lands in Phase 3 *"because §10.8's comment consolidation depends on
Editor interoperability, and shipping a register without the review cycle would
be shipping the half that already exists in a spreadsheet."* **That argument is
still correct and is now Record's to act on** — it is why the sequencing claim
here no longer has a document-control phase to justify.

**Beyond.** §16.2's 4D scrub over the Build model, forensic delay analysis, native field app,
multi-currency, cross-project logic, editable PPTX.

---

# 21. Open questions

| § | Question |
|---|---|
| 1.2 | Cross-*project* dependency logic — deferred, but is it deferred or refused? |
| 4.4 | **Which calendar a lag runs on.** Current position, ruled 2026-10-03: the **successor's**, in both passes. This was always the forward pass's rule, and the backward pass now matches it. ⚠ The enterprise scheduler XER comes from makes this a scheduling option (predecessor's, successor's, 24-hour or the project default calendar) and **its default is the predecessor's**, so under the familiarity principle the question is whether to follow that default, keep the successor's, or offer the option. Only rows on different calendars joined by a non-zero lag see any difference |
| ~~3.1~~ | ~~The keybinding registry — bindings must be data, not code (`keymap.md`, open item 1)~~ **Answered 2026-07-28** — the bindings are data in a layered cascade with a user layer and a rebinding screen; `keymap.md` stays the authority and its open item 1 records what is left |
| ~~3.1~~ | ~~Keyboard navigation of the Gantt for screen-reader and keyboard-only users (`keymap.md`, open item 4)~~ **Answered 2026-08-28** (`keymap.md` open item 4, closed): the timeline is focusable, navigable and announced. ⚠ The 2026-10-06 accessibility pass added §3.1's keyboard rules for every other surface |
| 6.3 | Per-lane WIP limits — worth it for design workflows, noise for site work |
| 5.6 | How far into forensic delay analysis to go, if at all |
| 5.6 | Whether target-date solving should exist. Current position: no |
| 3.8 | Whether a saved view (§6.8) may carry its own rule set — "my near-critical highlighting, not yours". Interacts with §14.2: a dynamic view that could restyle rows is a way to mislead a reader about a programme they cannot see in full |
| 18.1 | Where the personal/standard line falls for units, number formatting and week numbering. The stated rule is "if it can appear on a deliverable, the workspace may set a standard for it" — these three sit on the boundary |
| ~~18.3~~ | ~~The exact panel and menu set for each of the two shipped profiles~~ **Answered 2026-07-29 — §18.3 now states both.** Deliberately **asymmetric**: each hides what the other needs, rather than one being a subset of the other. Scheduling hides documents, comments, history, automation and permissions; Project management hides the quality check, baselines, conditional formatting, automation and the whole Schedule menu. ⚠ A profile hides, it does not restrict — everything stays reachable by name, which is what lets the two sets be aggressive without becoming a licensing surface (§16.4) |
| 8.7 | Multi-currency |
| 8.8 | **Schedule of values and payment applications** — recorded 2026-07-28, contractor *and* subcontractor sides. ⚠ **The scope question is ANSWERED (2026-07-29): it is Sequence's scope, and it ends at a certified claim** — Sequence owns the SOV, the application, certification and retention; the ledger, the invoice, the tax and the payment run belong to whatever the firm already runs, and §8.8 now carries the boundary as a table. **Six questions remain open** and are listed there: which standard forms are targets, whether an SOV line maps to schedule rows, retention rates and release, stored materials, whether a subcontract SOV is a distinct record type, and whether certification lives here or in §10. None is now blocked |
| 9.5 | Payroll system integration |
| 10.8 | Whether "Revise and Resubmit" auto-inserts the resubmission into the schedule. Current position: flag only |
| 12.11 | Editable PPTX export. Current position: deferred, possibly refused |
| ~~16.4~~ | ~~Whether Sequence needs its own licence tier, and how a self-hosted Editor firm adds Sequence to the same server~~ **Answered 2026-07-29 (`plan.md` D6) — its own tier, additive on the same licence and the same server.** No second install, no second admin surface; metering stays per-product on §16.4's existing "Editor rights and above" rule. ⚠ Packaging deliberately does **not** follow §18.3's two views: a profile is a view and must never become a price |
| 15.5 | Whether agent access is a licence entitlement or on by default, and whether an agent session consumes a metered seat (§16.4) |
| ~~13.1~~ | ~~Whether an @mention auto-grants row visibility, or requests it~~ **Answered 2026-07-31 by the user — it DOES grant**, and §13.1 has carried the decision and its reasoning ever since. ⚠ This row went on listing it as open for eleven days; struck 2026-08-11 on finding the clause and the question disagreeing. The clause is the authority, and a §21 row that outlives its answer invites re-litigating a decision that was made deliberately and against the clause's own lean |
| 13.5 | **Whether quiet hours are a WORKSPACE setting or a USER one.** §13.5 says "a per-workspace quiet-hours setting"; §18.2.1's table scopes the whole Collaboration ▸ Notifications section to **User**. ⚠ Raised 2026-08-11 while building §13.5's local half, and **not resolved by the implementation**: §18.1's scope ladder has only `user` built, so workspace scope is unbuildable today whichever clause is right, and it is authored at the scope that exists. ⚠ The two readings are genuinely different products — a workspace window is a firm saying "nobody is disturbed at night", a user one is a person saying "not me" — and the deliverable rule in §18.1 does not settle it, because a notification is not a deliverable. Likely resolves with the rest of the ladder |
| 13.2 | External storage services for attachments |
| 13.3 | Exact concurrent-edit conflict semantics — belongs in `plan.md` |
| ~~14.1~~ | ~~Two precedence ties §14.1 does not decide~~ **Confirmed 2026-07-29 and moved into §14.1 proper**, in the direction already implemented: (a) a DIRECT user assignment beats a group one at the same scope; (b) between two GROUP assignments at the same scope, the LEAST privileged wins. (b) was confirmed knowing it is the *surprising* direction — most systems union group grants — because over-permission is the failure nobody notices until it has leaked, and §8.8's subcontractor case is the worst leak this product has. ⚠ §14.1 now also requires the product to NAME the winning grant and show a losing one as having lost |
| 14.2 | Whether a dynamic view's row filter is authored with §3.4's condition builder or its own — the exposure preview exists, the row filter is not authorable yet |
| 15.3 | Native field application, versus the responsive web surface |
| ~~15.4~~ | ~~Offline sync model — belongs in `plan.md`~~ **Resolved 2026-07-29 as `plan.md` A16 (D9): the file is a CACHE of the room, never a second authority.** §15.4 now states the user-visible half — which copy is authoritative, that a partial cache is presented as partial, and that a reconnection which reported nothing hid something. ⚠ The reasoning is `plan.md` invariant 6: a permission-filtered reader's cache holds only their slice, so a file that could claim truth would let an ordinary save delete rows its holder was never allowed to see |
| ~~16.2~~ | ~~4D scrub scope, gated on Draft's 3D work~~ **Closed 2026-07-30 — it was never gated on Draft.** §16.2 is retargeted to **Build**: the scrub needs Build's phases and the element↔row link, not Draft's 3D pane. ⚠ The `[OPEN]` had been pointing at the wrong sibling since it was written, which is what made it look further away than it is |
| 19 | SSO |
| — | Whether a `plan.md` (architecture authority) is written before or after Phase 1 scoping |


