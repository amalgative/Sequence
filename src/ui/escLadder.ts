/**
 * `keymap.md`'s `Esc` ladder, rung 4 — which dock panels `Esc` may CLOSE.
 *
 * ⛔ Owner's ruling, 2026-09-24: **never the schedule.** Found by driving the merged 0.6.x build: rung 4 closed
 * "the dock panel in front", and when the grid itself had focus that panel WAS the schedule — so `Esc` pressed in the
 * grid, the key thirty years of muscle memory presses to clear a selection, closed the grid and left the row detail
 * filling the window. The grid is not a panel you are "in front of"; it is the thing the panels are about. So `Esc`
 * there DECLINES rung 4 and falls through to rung 5 (`Grid.tsx` collapses the selection), exactly as the ladder's own
 * "a rung that declines must fall through" rule says. Every other dock panel still closes on `Esc`.
 */
export function escapeMayClosePanel(panelId: string): boolean {
  return panelId !== "schedule";
}

/**
 * Rung 4's first answer when the map is in front: a PRESENTING milestone map leaves presentation
 * mode on `Esc` and stays open — `spec.md` §6.5. Presentation is a state of the panel, so it is
 * innermost: the panel closes only on a second `Esc`, once it is back to editing. Any other panel in
 * front, or a map that is not presenting, gets rung 4 as before.
 */
export function escapeLeavesPresentation(activePanelId: string | undefined, presenting: boolean): boolean {
  return presenting && activePanelId === "map";
}

/**
 * Rung 4, also first: the schedule or the calendar in front is SHOWING THE LOOK-AHEAD — `Esc` leaves
 * look-ahead mode and closes nothing (`spec.md` §5.5, decided 2026-10-03: Exit, and Esc, restore the
 * previous view exactly).
 *
 * ⚠ The presentation rule's shape exactly: a mode of the view is innermost, so it takes the key
 * before any panel can be closed — and the schedule, which rung 4 never closes, still gets to leave
 * the mode. Only the two surfaces that SHOW the look-ahead answer: with any other panel in front
 * (Board, the row detail) `Esc` closes that panel first, as it always has, and a second `Esc` with
 * the schedule in front leaves the mode.
 */
export function escapeLeavesLookAhead(activePanelId: string | undefined, showing: boolean): boolean {
  return showing && (activePanelId === "schedule" || activePanelId === "calendar");
}

/**
 * Rung 4, first of all: the schedule in front is showing a TRACE ("Trace drivers" / "Trace
 * successors", 2026-10-03) — `Esc` clears the trace and closes nothing.
 *
 * ⚠ The look-ahead's shape, and checked BEFORE it: a trace is drawn over whatever the schedule
 * shows, look-ahead included, so it is the innermost mode and the first `Esc` takes it; a second
 * leaves the look-ahead, a third reaches the grid's selection. Only the SCHEDULE answers — the
 * trace is drawn on its Gantt — so with another panel in front that panel closes first.
 */
export function escapeClearsTrace(activePanelId: string | undefined, tracing: boolean): boolean {
  return tracing && activePanelId === "schedule";
}

/**
 * Rung 0: `Esc` pressed while the MENU BAR has keyboard focus belongs to the menu bar, which closes
 * one level of menu — `keymap.md` §Menu bar. The ladder defers, exactly as it defers to a modal.
 *
 * ⚠ Found while building keyboard navigation: the ladder listens in the CAPTURE phase, so it hears
 * `Esc` before the menu bar does, and with a dock panel in front it closed the PANEL while the menu
 * the person was backing out of stayed open. Asked of the event's target, not of a store, because
 * "where is focus" is the question and the DOM is what answers it — the same reason rungs 1–2 ask
 * the DOM.
 */
export function escapeBelongsToMenuBar(target: { closest?: (selector: string) => unknown } | null | undefined): boolean {
  return !!target?.closest?.('[role="menubar"]');
}

/**
 * Rung 0b: `Esc` pressed while a `<Select>` popup is open belongs to the select popup, not the
 * enclosing dock panel — closing an open `Lanes`/`Swimlanes` dropdown must not dismiss the Board tab.
 */
export function escapeBelongsToOpenSelect(
  target: { closest?: (selector: string) => unknown } | null | undefined,
  hasOpenPopup = false,
): boolean {
  return hasOpenPopup || !!target?.closest?.('[role="combobox"][aria-expanded="true"]');
}

/**
 * Rung 0c: `Esc` pressed inside the LEVELLING REVIEW (0.6.6) belongs to it — it cancels the
 * review, and nothing changes. The review is NON-modal (the Gantt's ghost bars must stay visible), so
 * rung 1's `[aria-modal="true"]` test does not see it, and without this the ladder — listening in the
 * capture phase — closed the dock panel in front while the review stayed open.
 */
export function escapeBelongsToLevellingReview(target: { closest?: (selector: string) => unknown } | null | undefined): boolean {
  return !!target?.closest?.("[data-levelling-review]");
}

/** What `Esc` does inside Print / plot's preview — see `previewEscape`. */
export type PreviewEscape = "defer" | "cancel-region" | "cancel-drag" | "deselect" | "close";

/**
 * Rung 1 for Print / plot's preview (`OutputPreview.tsx`) — the full-window overlay is a modal, and a
 * modal closes itself on `Esc`. Innermost first, one level per keystroke: a region drag is abandoned,
 * then an annotation drag, then the selected annotation is let go, and only then does the preview close.
 *
 * ⚠ Found driving the app before 0.6.4: the preview's only `Escape` handler cleared the selection, so
 * with nothing selected `Esc` did nothing, unlike every other full-window surface here.
 * ⚠ A dialog opened OVER the preview (the save chooser sits on the higher modal layer) owns the key:
 * closing the preview under it would leave a chooser for a file whose preview had gone.
 */
export function previewEscape(s: { otherModal: boolean; regionDrag: boolean; drag: boolean; selected: boolean }): PreviewEscape {
  if (s.otherModal) return "defer";
  if (s.regionDrag) return "cancel-region";
  if (s.drag) return "cancel-drag";
  if (s.selected) return "deselect";
  return "close";
}
