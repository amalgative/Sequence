/**
 * The one registry the app reads — `plan.md` A13's "one registry serves five
 * consumers", applied to the input layer.
 *
 * Before this, each surface carried its own `if (e.metaKey && e.key === …)`, so
 * `Ctrl+Shift+P` was written out twice and `keymap.md` was authoritative over
 * neither.
 *
 * ⚠⚠ **THIS SAID "THREE CONSUMERS… THE GRID, THE COMMAND PALETTE AND THE APP
 * SHELL" AND HAD BEEN WRONG FOR SOME TIME.** Found by the 2026-08-27 exclusivity
 * sweep, which is a sweep for exactly this shape. Surfaces that RESOLVE a
 * keystroke — those three plus `ui/ShortcutsSettings.tsx`, which captures a
 * chord to rebind it, `render/ScheduleView.tsx`, which matches the timeline's
 * own chords, `ui/SearchPanel.tsx`, §19's search box, which resolves its own
 * chord as the palette does, and `ui/FindReplacePanel.tsx`, the Find and replace dialog (2026-10-06),
 * which does the same, `ui/selectionChords.ts`, which resolves the chords that act on the selected
 * rows (Link, Unlink, Duplicate) for the shell's listener (2026-10-18), `ui/undoChords.ts`, which
 * resolves Undo and Redo for the shell's listener from every surface but the grid (2026-10-19),
 * `render/calendar/calendarKeys.ts`, which resolves the Calendar's and the Board's drags by keyboard
 * with each surface's own context (0.6.6)
 * — plus `ui/MenuBar.tsx`, which labels menu items AND, since keyboard
 * menu navigation (2026-10-02), resolves `F10` and `Alt`+letter so that a person's own binding on
 * either wins over the menu bar — and more read the registry without resolving anything:
 * `ui/AppToolbar.tsx` labels its tooltips
 * (ROADMAP 3.5.3), `ui/MenuItem.tsx` labels menu shortcuts, `ui/ShortcutsTable.tsx`
 * formats `when` clauses for the Help shortcuts reference, `conductor/actions.ts` formats and inspects,
 * `state/keybindingsStore.ts` manages the registry itself, and
 * `state/keybindingsEdit.ts` decides what a rebind writes (ROADMAP 2.9), and `ui/WelcomeTour.tsx`
 * asks the registry's platform whether to say Ctrl or Cmd in the tour (2026-10-03), and
 * `render/board/BoardView.tsx` and `render/calendar/CalendarView.tsx` name their own keys on screen
 * (0.6.6).
 *
 * ⚠ **The three it named were all still there.** Nothing had been removed; the
 * count simply stopped counting, which is why a stale count reads as true — every
 * word of it checks out except the first.
 *
 * ⚠ So the consumers are a **LIST in `keys.test.ts`, not a number here**. A count
 * in prose rots the moment the list changes and nothing notices; the list fails
 * loudly and names what moved. Same reason `KNOWN_GAPS` is a list.
 *
 * ⚠ **A singleton, deliberately.** A per-component registry would let two
 * surfaces disagree about what a chord means, which is the exact failure the
 * cascade exists to prevent. When a user layer arrives it is loaded here, once.
 */

import { chordFromEvent, detectPlatform, formatChord, type ChordEvent } from "./chord";
import { DEFAULT_BINDINGS } from "./defaults";
import { KeyRegistry, type ResolvedBinding } from "./registry";
import type { WhenContext } from "./when";

export * from "./chord";
export * from "./registry";
export * from "./when";
// ROADMAP 2.9's rebinding screen — the user-layer edits and the chords nobody may take.
export * from "./rebind";
export * from "./reserved";
export { DEFAULT_BINDINGS, UNWIRED } from "./defaults";

const platform = detectPlatform();

/**
 * The shipped layer. ⚠ **The USER layer is added at startup, not here** —
 * `state/keybindingsStore.ts` reads it and calls `keys.applyLayer`, because it
 * comes from storage and storage is async.
 *
 * ⚠ This block used to read "the user layer is not loaded yet … reading it needs
 * the desktop surface's fs and a decision about where it lives on the web
 * (`plan.md` D4's other half)". **That blocker had already dissolved**:
 * `configLoad` / `configSave` are exactly that decision — the config dir on
 * desktop, localStorage in the browser — and three other stores had been using
 * them for weeks. The note outlived the thing it was waiting for.
 */
export const keys = new KeyRegistry(
  [{ name: "default", bindings: DEFAULT_BINDINGS }],
  platform,
);

/**
 * The whole binding a keystroke resolves to, or null to let it through.
 *
 * ⚠ **Use this, not `commandFor`, wherever the ARGUMENTS matter** — a chord can
 * name a variant of a command (`Mod+Alt+3` is `view.collapseToLevel` at level 3)
 * and a caller reading only the name would run its defaults. `commandFor` is
 * kept for the three shell listeners that compare against one fixed name, where
 * there is nothing to carry.
 */
export function bindingFor(e: ChordEvent, ctx: WhenContext): ResolvedBinding | null {
  const chord = chordFromEvent(e, platform);
  if (!chord) return null;
  return keys.resolve(chord, ctx);
}

/** The command a keystroke means in this context, or null to let it through. */
export function commandFor(e: ChordEvent, ctx: WhenContext): string | null {
  return bindingFor(e, ctx)?.command ?? null;
}

/**
 * How to write a command's chord for a menu or a tooltip.
 *
 * Returns the *first* binding, which is the shipped one unless the user has
 * rebound it — and if they have, the menu now says what they chose rather than
 * what we shipped. That is the whole point of reading the label from the same
 * data that fires.
 *
 * ⚠⚠ **Pass `args` for any command bound at more than one variant.** A menu item
 * dispatching `view.collapseToLevel` with `{level: 3}` must be labelled with the
 * chord that means level 3, not with the first of the nine. Omitting them asks
 * about the argument-free binding and correctly answers nothing when there is
 * none — see `bindingAccepts` in `registry.ts` for why both directions matter.
 */
export function shortcutLabel(
  command: string,
  args?: Readonly<Record<string, unknown>>,
): string | null {
  const b = keys.bindingsFor(command, args)[0];
  return b ? formatChord(b.chord, platform) + surfaceNote(b) : null;
}

/**
 * The surface note a chord's label carries when it works on ONE surface and not on the grid —
 * " (Gantt)", " (Calendar)" or " (Board)" (0.6.6 added the last two: the Calendar's and the
 * Board's drags by keyboard reuse chords the grid gives to the outline). `TIMELINE_NOTE`'s reason.
 */
export function surfaceNote(b: ResolvedBinding): string {
  if (timelineOnly(b)) return TIMELINE_NOTE;
  const base = { app: true, editing: false, desktop: true, timeline: false };
  const off = !b.test({ ...base, grid: true });
  if (off && b.test({ ...base, grid: false, calendar: true })) return CALENDAR_NOTE;
  if (off && b.test({ ...base, grid: false, board: true })) return BOARD_NOTE;
  return "";
}

/** What a label adds to a chord that works only with the Calendar view focused. */
export const CALENDAR_NOTE = " (Calendar)";
/** What a label adds to a chord that works only with the Board view focused. */
export const BOARD_NOTE = " (Board)";

/**
 * What a label adds to a chord that works ONLY with the timeline focused — " (Gantt)".
 *
 * ⚠⚠ Found 2026-10-03: *Schedule ▸ Move a day later* printed `Alt+Shift+→`, which in the GRID is
 * Indent — the menu advertising a key that, from where most people open the menu, does something
 * else. Chosen over hiding the chord unless the timeline holds focus, because opening the menu bar
 * with the mouse or `F10` TAKES focus from the timeline: the chord would almost never be shown.
 * "Gantt" because that is what the View menu and the toolbar call the surface; "timeline" appears
 * on no screen.
 */
export const TIMELINE_NOTE = " (Gantt)";

/**
 * Whether a binding fires with the timeline focused and NOT with the grid — asked of the binding's
 * own `when`, so a rebinding (or a user's own timeline-scoped key) is labelled by the same rule.
 */
export function timelineOnly(b: ResolvedBinding): boolean {
  const base = { app: true, editing: false, desktop: true };
  return b.test({ ...base, timeline: true, grid: false }) && !b.test({ ...base, timeline: false, grid: true });
}
