/**
 * Edits to the user's key bindings — what `keys.bind`, `keys.unbind` and `keys.reset`
 * do, and therefore what the Keyboard shortcuts screen does. ROADMAP 2.9.
 *
 * ⚠⚠ **The screen DISPATCHES these actions rather than calling the store**, so a
 * person recording a chord and an agent calling `keys.bind` take one path: the same
 * reserved-chord refusal, the same conflict report, the same file written. Two
 * doors, one rule — the defect this repo keeps finding is the second door written
 * separately and drifting.
 *
 * Pure decisions live in `keys/rebind.ts` and `keys/reserved.ts`; this module reads
 * the live store and the live registry, decides, and saves.
 */

import { DEFAULT_BINDINGS, keys, parseChord, reservedReason, rebindRow, resetRow, shortcutRows, turnOffRow } from "../keys";
import type { ShortcutRow } from "../keys";
import { useKeybindingsStore } from "./keybindingsStore";
import { isDesktopSurface } from "./surface";

/** A refusal, in the shape the result drawer reads as an error. */
type Refused = { error: string };

const layer = () => useKeybindingsStore.getState().bindings;

/** The screen's rows, as they stand — shipped bindings, then your own. */
export function currentRows(): ShortcutRow[] {
  return shortcutRows(DEFAULT_BINDINGS, layer());
}

/**
 * The row a (chord, command) pair names. The CURRENT chord first — "the thing on
 * Ctrl+J" — then the shipped one, so an agent may name a moved binding either way.
 */
export function findRow(rows: readonly ShortcutRow[], key: string, command: string): ShortcutRow | undefined {
  const chord = parseChord(key);
  if (!chord) return undefined;
  return (
    rows.find((r) => r.command === command && r.chord === chord) ??
    rows.find((r) => r.command === command && r.shippedChord === chord)
  );
}

/**
 * What else a chord does right now, by title — the conflict a new binding makes.
 *
 * ⚠ Reported, never refused: `keymap.md`'s cascade exists so a later binding can
 * take a chord, and `Esc` carries three meanings on purpose. What is refused is
 * doing it UNKNOWINGLY — so the screen shows this before Save, and `keys.bind`
 * returns it after.
 */
export function chordConflicts(chord: string, command: string): string[] {
  return [
    ...new Set(
      keys
        .all()
        .filter((b) => b.chord === chord && b.command !== command)
        .map((b) => b.title ?? b.command),
    ),
  ];
}

/** Why this chord may not be bound on this surface, or null. */
export function refusalFor(chord: string): string | null {
  return reservedReason(chord, { desktop: isDesktopSurface() });
}

/**
 * Why `keys.bind` must refuse this line, or null — an unreadable chord, or a
 * reserved one. ⚠ An UNBIND line (`-command`) takes nothing away from the grid, so
 * it is never refused as reserved.
 */
export function bindRefusal(key: string, command: string): string | null {
  const chord = parseChord(key);
  if (!chord) return `"${key}" is not a key combination.`;
  return command.startsWith("-") ? null : refusalFor(chord);
}

/**
 * MOVE a binding to a new chord — what the screen's *Record* does, and `keys.bind`
 * with `replaces`. The row's `when` and `args` travel with it (`keys/rebind.ts`).
 */
export async function moveKey(p: {
  key: string;
  command: string;
  when?: string;
  replaces: string;
}): Promise<Refused | { bound: { key: string; command: string; when: string | null }; appliesOn: "now"; total: number; shadows: string[] }> {
  const refused = bindRefusal(p.key, p.command);
  if (refused) return { error: refused };
  const row = findRow(currentRows(), p.replaces, p.command);
  if (!row) return { error: `Nothing binds ${p.replaces} to ${p.command}, so there is nothing to move.` };
  const shadows = chordConflicts(parseChord(p.key)!, p.command);
  const when = p.when ?? row.when;
  const next = rebindRow(DEFAULT_BINDINGS, layer(), { ...row, when }, p.key);
  await useKeybindingsStore.getState().setBindings(next);
  return { bound: { key: p.key, command: p.command, when: when ?? null }, appliesOn: "now", total: next.length, shadows };
}

export async function unbindKey(p: { key: string; command: string }): Promise<Refused | { unbound: { key: string; command: string }; appliesOn: "now" }> {
  const chord = parseChord(p.key);
  const row = currentRows().find((r) => r.command === p.command && r.chord !== null && r.chord === chord);
  if (!row) return { error: `${p.key} is not bound to ${p.command}, so there is nothing to turn off.` };
  await useKeybindingsStore.getState().setBindings(turnOffRow(DEFAULT_BINDINGS, layer(), row));
  return { unbound: { key: p.key, command: p.command }, appliesOn: "now" };
}

/** Reset ONE binding when a pair is named, otherwise the whole user layer. */
export async function resetKeys(p: { key?: string; command?: string }): Promise<Refused | { cleared: number; appliesOn: "now"; binding?: string }> {
  const store = useKeybindingsStore.getState();
  if (p.key === undefined && p.command === undefined) {
    const had = store.bindings.length;
    await store.reset();
    return { cleared: had, appliesOn: "now" };
  }
  if (p.key === undefined || p.command === undefined) return { error: "Name both the key and the command to reset one binding, or neither to reset them all." };
  const row = findRow(currentRows(), p.key, p.command);
  if (!row) return { error: `Nothing binds ${p.key} to ${p.command}.` };
  const next = resetRow(DEFAULT_BINDINGS, store.bindings, row);
  await store.setBindings(next);
  return { cleared: store.bindings.length - next.length, appliesOn: "now", binding: row.title };
}
