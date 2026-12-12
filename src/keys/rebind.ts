/**
 * Rebinding as edits to the USER layer — ROADMAP 2.9's screen, `keymap.md` open item 1.
 *
 * The registry is a cascade (`registry.ts`): the shipped layer, then the user's
 * `keybindings.json`. A rebind is therefore never an edit to a shipped binding —
 * it is TWO lines appended to the user's file, on VS Code's own model:
 *
 *   { key: "Mod+Y",  command: "-edit.redo" }                               ← turn the shipped chord off
 *   { key: "Mod+J",  command: "edit.redo", when, args, replaces: "Mod+Y" } ← and bind the new one
 *
 * ⚠⚠ **`replaces` is what makes "reset THIS one" answerable.** Without it the
 * file cannot say which shipped binding a user line stands in for: Redo ships on
 * TWO chords, and after both are rebound there are two `edit.redo` lines and two
 * `-edit.redo` lines with nothing tying each pair together. Guessing would reset
 * the wrong one. The field is optional and ignored by the registry, so a
 * hand-written file without it still works — its lines simply show as "added".
 *
 * ⚠ **`when` and `args` are CARRIED from the shipped binding.** The screen that
 * preceded this wrote `{ key, command }` only, so a rebind dropped the clause —
 * `Mod+Z` rebound fired inside a cell editor, where the shipped one knows not to
 * — and dropped the arguments, so rebinding *Collapse to level 3* bound a key that
 * collapsed to the action's DEFAULT. Both are the binding's meaning, not its key.
 *
 * Pure: takes the shipped list and the user's list, returns a new user list.
 * `state/keybindingsStore.ts` persists it and hands it to the registry.
 */

import { parseChord } from "./chord";
import type { Binding, BindingArgs } from "./registry";

/** One line of the user's file — `Binding` plus the link back to what it replaced. */
export interface UserLine {
  key: string;
  command: string;
  when?: string;
  title?: string;
  args?: BindingArgs;
  /** The shipped chord this line stands in for, as written in the shipped table. */
  replaces?: string;
}

/**
 * One row of the rebinding screen.
 *
 * - `shipped` — a default binding, untouched.
 * - `changed` — a default binding the user moved to another chord.
 * - `off`     — a default binding the user turned off.
 * - `added`   — a line in the user's file that stands in for no shipped binding.
 */
export interface ShortcutRow {
  id: string;
  title: string;
  command: string;
  when?: string;
  args?: BindingArgs;
  /** What fires now, canonical — `null` when the row is turned off. */
  chord: string | null;
  /** The shipped chord, canonical — `null` for an added line. */
  shippedChord: string | null;
  state: "shipped" | "changed" | "off" | "added";
}

const argsKey = (args?: BindingArgs): string =>
  args
    ? JSON.stringify(
        Object.keys(args)
          .sort()
          .map((k) => [k, args[k]]),
      )
    : "";

const sameArgs = (a?: BindingArgs, b?: BindingArgs) => argsKey(a) === argsKey(b);

const canon = (written: string | undefined): string | null => (written ? parseChord(written) : null);

/** The row id for a shipped binding. Canonical chord, so `Ctrl/Cmd+Y` and `Mod+Y` agree. */
export function shippedRowId(b: Binding): string {
  return `${canon(b.key) ?? b.key}|${b.command}|${argsKey(b.args)}`;
}

/** Is this user line the stand-in for that shipped binding? */
function standsIn(line: UserLine, b: Binding): boolean {
  return (
    !line.command.startsWith("-") &&
    line.command === b.command &&
    line.replaces !== undefined &&
    canon(line.replaces) === canon(b.key) &&
    sameArgs(line.args, b.args)
  );
}

/** Is this user line the unbind of that shipped binding's chord? */
function unbinds(line: UserLine, b: Binding): boolean {
  return line.command === `-${b.command}` && canon(line.key) === canon(b.key);
}

/**
 * Every row the screen lists: each shipped binding in its shipped order, then
 * every user line that stands in for none of them.
 *
 * ⚠ Built from the two LAYERS rather than from `keys.all()`, because a turned-off
 * binding is absent from the registry — and a screen that cannot show what you
 * turned off cannot turn it back on.
 */
export function shortcutRows(shipped: readonly Binding[], user: readonly UserLine[]): ShortcutRow[] {
  const claimed = new Set<number>();
  const rows: ShortcutRow[] = shipped.map((b) => {
    const standIn = user.findIndex((l) => standsIn(l, b));
    const off = user.findIndex((l) => unbinds(l, b));
    if (standIn >= 0) claimed.add(standIn);
    if (off >= 0) claimed.add(off);
    const line = standIn >= 0 ? user[standIn] : undefined;
    return {
      id: shippedRowId(b),
      title: b.title ?? b.command,
      command: b.command,
      when: b.when,
      args: b.args,
      chord: line ? canon(line.key) : off >= 0 ? null : canon(b.key),
      shippedChord: canon(b.key),
      state: line ? "changed" : off >= 0 ? "off" : "shipped",
    };
  });
  user.forEach((l, i) => {
    // ⚠ A bare unbind the screen did not write (a hand-edited `-command` for a
    // chord nothing ships) has no row to hang on and nothing to show.
    if (claimed.has(i) || l.command.startsWith("-")) return;
    rows.push({
      id: `user:${i}`,
      title: l.title ?? l.command,
      command: l.command,
      when: l.when,
      args: l.args,
      chord: canon(l.key),
      shippedChord: null,
      state: "added",
    });
  });
  return rows;
}

/** The shipped binding a row stands for, or null for an added line. */
function shippedOf(shipped: readonly Binding[], row: ShortcutRow): Binding | null {
  return row.shippedChord === null ? null : (shipped.find((b) => shippedRowId(b) === row.id) ?? null);
}

/** The user's file with every line belonging to this row removed. */
function without(shipped: readonly Binding[], user: readonly UserLine[], row: ShortcutRow): UserLine[] {
  const b = shippedOf(shipped, row);
  if (!b) {
    const index = Number(row.id.slice("user:".length));
    return user.filter((_, i) => i !== index);
  }
  return user.filter((l) => !standsIn(l, b) && !unbinds(l, b));
}

/**
 * Put a row back as shipped — "reset one". For an added line, remove it.
 */
export function resetRow(shipped: readonly Binding[], user: readonly UserLine[], row: ShortcutRow): UserLine[] {
  return without(shipped, user, row);
}

/**
 * Move a row to a new chord.
 *
 * ⚠ Recording the shipped chord again is a RESET, not a no-op pair of lines: an
 * unbind followed by a rebind of the same chord resolves identically and leaves
 * two lines in the file that say nothing, which is the file nobody can read later.
 */
export function rebindRow(
  shipped: readonly Binding[],
  user: readonly UserLine[],
  row: ShortcutRow,
  newKey: string,
): UserLine[] {
  const rest = without(shipped, user, row);
  const b = shippedOf(shipped, row);
  const line = (key: string, replaces?: string): UserLine => ({
    key,
    command: row.command,
    ...(row.when === undefined ? {} : { when: row.when }),
    ...(row.title === row.command ? {} : { title: row.title }),
    ...(row.args === undefined ? {} : { args: row.args }),
    ...(replaces === undefined ? {} : { replaces }),
  });
  if (!b) return [...rest, line(newKey)];
  if (canon(newKey) === canon(b.key)) return rest;
  // ⚠ The unbind goes FIRST — see `turnOffRow`.
  return [{ key: b.key, command: `-${b.command}` }, ...rest, line(newKey, b.key)];
}

/** Turn a row off. A shipped binding gains an unbind; an added line is removed. */
export function turnOffRow(shipped: readonly Binding[], user: readonly UserLine[], row: ShortcutRow): UserLine[] {
  const rest = without(shipped, user, row);
  const b = shippedOf(shipped, row);
  /*
   * ⚠⚠ PREPENDED, NEVER APPENDED. `-command` removes every EARLIER binding of that
   * command on that chord, whatever layer it came from — including the user's own.
   * Appended, turning off *Indent* on `Mod+]` after moving the OTHER *Indent* row to
   * `Mod+]` would delete the move as well. Every unbind this screen writes targets a
   * SHIPPED chord, so the front of the user layer is always the right place for it.
   */
  return b ? [{ key: b.key, command: `-${b.command}` }, ...rest] : rest;
}
