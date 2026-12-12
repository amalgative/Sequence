/**
 * Chords a person may NOT rebind — `keymap.md` §Reserved and §The fork, as a rule.
 *
 * ROADMAP 2.9's rebinding screen records a chord by pressing it, and a recorder
 * with no refusals would let somebody take the letter `A` away from the grid in
 * one keystroke. `keymap.md` already says which keys are not the keymap's to give
 * out; this module is that list made checkable, so the SCREEN and `keys.bind`
 * refuse the same chords with the same sentence (two doors, one rule).
 *
 * ## ⚠ What is refused, and the clause each comes from
 *
 * 1. **Every bare printable key**, Shift included — §The fork: *"a bare printable
 *    keystroke starts editing the selected cell and becomes its first character.
 *    This is not negotiable."* `Shift+A` is a capital A, so it is the same case.
 * 2. **The chords `HANDLED_ELSEWHERE` names** — `Enter`, `Tab`, `Esc`, `Delete`,
 *    the arrows, `Home`/`End`, the timeline's zoom and scroll chords. Those are
 *    CONTROL FLOW in `Grid.tsx` and `ScheduleView.tsx`, not bindings: the grid's
 *    registry lookup runs FIRST, so a user binding on `Enter` would silently
 *    take cell editing away, and the timeline's handlers do not consult the
 *    registry at all, so a binding on `Mod+T` would fire BESIDE them.
 *    ⚠ `Delete` is in that list and is also §Reserved's own rule — *"clears
 *    contents, never removes a row"* — which is why its refusal says so.
 * 3. **The arrow families** — `Ctrl`/`Cmd`+arrow and `Shift`+arrow and both
 *    together. `defaults.ts` does not enumerate them ("not enumerated as twelve
 *    rows differing by one glyph") because `Grid.tsx`'s four arrow cases read the
 *    modifiers themselves; they are handled all the same.
 * 4. **On the web surface, `Ctrl`/`Cmd` + `W` / `Q` / `T` / `N`** — §Reserved:
 *    they "belong to the browser and are not captured… A web app that fights
 *    `Cmd+W` loses." Desktop may bind them, exactly as the shipped `Mod+N` does.
 *
 * ## ⚠ What is deliberately NOT refused
 *
 * **`F1`–`F8`, `F10`–`F12`.** §Reserved lists them as "unbound", and that is a
 * statement about the SHIPPED keymap — it leaves them free "so a Draft user's
 * fingers hit nothing rather than something wrong". A person choosing `F5` for
 * Recalculate on their own machine is exactly what a free key is for, and
 * `keysBindAction.test.ts` has bound `F9`/`F10` through the user layer since that
 * action existed. ⚠ **This is a ruling, and it is recorded as one** — flip it
 * here if the owner reads §Reserved the other way.
 * ⚠ **`F10` now focuses the menu bar (2026-10-02), and it is STILL not refused**:
 * the bar is control flow, not a binding, and it asks the registry first — a
 * person who binds `F10` gets their binding and the bar steps aside
 * (`ui/MenuBar.tsx`, `keymap.md` §Menu bar). Refusing it here would have taken a
 * free key away from people to protect a convenience that has another route
 * (`Alt`).
 *
 * Pure, and in `keys/` because `keys` may import nothing but itself — the rule is
 * a fact about chords, and both callers already depend on this layer.
 */

import { parseChord } from "./chord";
import { HANDLED_ELSEWHERE } from "./defaults";

export interface ChordSurface {
  /** The desktop app, rather than a browser tab — `state/surface.ts` answers it. */
  desktop: boolean;
}

/** The browser's own four — §Reserved. Canonical form. */
const BROWSER_OWNED = ["mod+w", "mod+q", "mod+t", "mod+n"] as const;

const ARROWS = new Set(["up", "down", "left", "right"]);

/**
 * The HANDLED_ELSEWHERE chords, canonical, with where each is handled.
 *
 * ⚠ Computed from the register rather than copied, so a chord added there is
 * refused here the same day without anybody remembering to.
 */
const ELSEWHERE: ReadonlyMap<string, string> = new Map(
  HANDLED_ELSEWHERE.flatMap((h) => {
    const chord = parseChord(h.key);
    return chord ? [[chord, h.title] as const] : [];
  }),
);

function split(chord: string): { mods: Set<string>; key: string } {
  const parts = chord.split("+");
  // ⚠ The KEY may itself be "+" is impossible here: `parseChord` splits on "+" and
  // a chord ending in one has no key, so it never reaches this function.
  return { mods: new Set(parts.slice(0, -1)), key: parts[parts.length - 1] };
}

/**
 * Why this chord cannot be bound, or `null` when it can.
 *
 * Takes the CANONICAL chord (`parseChord`'s output), which is what the recorder
 * produces and what `keys.bind` normalises to — so a written `Shift+a` and a
 * pressed Shift+A are judged identically.
 *
 * ⚠ The sentence is product copy: the rebinding screen shows it verbatim.
 */
export function reservedReason(chord: string, surface: ChordSurface): string | null {
  const { mods, key } = split(chord);

  // 1 — §The fork. `space` is printable too: it types a space into the cell.
  const onlyShift = [...mods].every((m) => m === "shift");
  if (onlyShift && (key.length === 1 || key === "space")) {
    const elsewhere = ELSEWHERE.get(chord);
    // `Space` and `Shift+Space` are ALSO grid commands; name the more specific use.
    if (elsewhere) return `${elsewhere} is built into the grid, so this key cannot be changed.`;
    return "Typing this key edits the selected cell, so it cannot be a shortcut.";
  }

  // 2 — control flow in the grid and the timeline.
  if (key === "delete" || key === "backspace") {
    return "Delete and Backspace clear a cell's contents and never remove a row, so they cannot be changed.";
  }
  const elsewhere = ELSEWHERE.get(chord);
  if (elsewhere) return `${elsewhere} is built into the grid or the timeline, so this key cannot be changed.`;

  // 3 — the arrow families `Grid.tsx` reads for itself.
  if (ARROWS.has(key) && [...mods].every((m) => m === "mod" || m === "shift")) {
    return "The grid uses this key to move and extend the selection, so it cannot be changed.";
  }

  // 4 — §Reserved: the browser's own four, on the web surface only.
  if (!surface.desktop && (BROWSER_OWNED as readonly string[]).includes(chord)) {
    return "In a browser this key belongs to the browser itself, so it cannot be a shortcut here.";
  }

  return null;
}
