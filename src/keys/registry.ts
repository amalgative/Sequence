/**
 * The keybinding registry — ROADMAP 2.9, `keymap.md` open item 1, `plan.md` D4.
 *
 * "Immutable shipped defaults deep-merged with the user's file, `when` clauses,
 * deterministic conflict resolution" (`keymap.md`), which is the VS Code model
 * `spec.md` §3.1 names.
 *
 * ⚠ **Bindings are DATA** — invariant 5 lists them first: "Bindings, styles,
 * palettes, templates and column sets are data, not code." Until this existed
 * they were an `if` chain in `Grid.tsx` and `keymap.md` was, in its own words,
 * "a specification and nothing more".
 *
 * ## The cascade
 *
 * Layers are applied in order and **the last binding for a chord wins**. The
 * shipped defaults are one layer; the user's file is the next. Within a layer,
 * later entries win over earlier ones, so a user appending a line always gets
 * what they just wrote.
 *
 * ⚠ **`when` narrows, it does not rank.** Two bindings on the same chord with
 * different `when` clauses are both live; the first one *whose clause passes*,
 * scanning from the end, fires. A more specific clause does not beat a later
 * one — see the note in `when.ts` for why.
 *
 * ## Unbinding
 *
 * A `command` prefixed with `-` removes earlier bindings of that command on
 * that chord, exactly as VS Code does. This is how a user disables a shipped
 * default without having to know what to put in its place — and why `resolve`
 * can return nothing for a chord that `keymap.md` documents.
 */

import { parseChord, type Platform } from "./chord";
import { parseWhen, type WhenContext } from "./when";

/**
 * What a binding may carry to its command.
 *
 * ⚠ **Scalars only, deliberately.** Bindings are DATA (invariant 5) and a user's
 * `keybindings.json` is one of the layers, so this type is also the contract for
 * hand-written JSON. Objects and arrays would let a binding express a whole
 * action payload, and the moment it can, the keymap becomes a second, untyped
 * way of scripting the conductor. A chord names a variant of a command; it does
 * not compose one.
 */
export type BindingArgValue = string | number | boolean;
export type BindingArgs = Readonly<Record<string, BindingArgValue>>;

export interface Binding {
  /** A written chord: `Ctrl/Cmd+Shift+]`, `Alt+Shift+→`, `F9`. */
  key: string;
  /** A conductor action name (`row.indent`) or a UI-local command id. */
  command: string;
  /** A `when.ts` clause. Absent means "always", which is rarely what you want. */
  when?: string;
  /** Free text for a shortcut list. Falls back to the command name. */
  title?: string;
  /**
   * Arguments for the command — `keymap.md`'s `Ctrl/Cmd+Alt+1`…`9`, which are
   * ONE command at nine levels.
   *
   * ⚠⚠ **This field is why three chords `keymap.md` specifies were unshipped.**
   * Without it a chord could only ever dispatch an action's DEFAULTS, so
   * `Mod+Shift+=` ("insert row above") would have had the exact behaviour of
   * `Mod+Enter` — silently, because `row.insert` defaults to below. `UNWIRED`
   * recorded three separate reasons for what was one missing capability.
   *
   * ⚠ Absent is not the same as `{}`: a command reads its own defaults when
   * nothing is passed, and that is what every binding shipped before this did.
   */
  args?: BindingArgs;
  /**
   * Only on this platform — `"mac"`, or `"other"` for Windows and Linux. Absent means both.
   *
   * ⚠ For the rare chord the OPERATING SYSTEM takes on one platform: Cmd+H hides the app on macOS
   * before the page ever sees it, so Find and replace is `Ctrl+H` on Windows and Linux and
   * `Cmd+Option+F` on a Mac. A binding for the other platform is DROPPED when the layer is applied
   * — not merely never matched — so the menu cannot print a chord that this machine cannot press.
   */
  platform?: "mac" | "other";
}

export interface ResolvedBinding {
  chord: string;
  command: string;
  when?: string;
  title?: string;
  /** What the binding passes to the command. See `Binding.args`. */
  args?: BindingArgs;
  /** Which layer it came from, for "why is this key doing that". */
  source: string;
  /** Which layer this came from. Higher wins — the user layer is after defaults. */
  layerIndex: number;
  /** Declaration order within the whole cascade, for stable display ordering. */
  order: number;
  test: (ctx: WhenContext) => boolean;
}

export interface BindingProblem {
  binding: Binding;
  source: string;
  reason: string;
}

export interface Layer {
  name: string;
  bindings: Binding[];
}

/**
 * Does this binding describe the command-plus-arguments being asked about?
 *
 * ⚠⚠ **The menu asks this, and the failure it prevents is the menu LYING.**
 * `MenuBar.tsx` labels an item from the registry precisely so a rebind moves the
 * label — its own note says "showing NOTHING when there is no binding means the
 * menu never lies". Once one command has nine bindings at nine levels, matching
 * on the NAME alone would print `Ctrl+Alt+1` beside all nine *Collapse to level*
 * items and beside *Expand all*.
 *
 * The rule: every key the BINDING names must be present in the request with an
 * equal value. Two consequences are deliberate.
 *
 * ⚠ A binding with no args matches ANY request — it is the general case, which
 * is what `Mod+Enter` is to *Insert row*.
 * ⚠ A request with no args matches only the argument-free bindings. Asking
 * about bare `row.insert` must NOT answer `Mod+Shift+=`, because that chord
 * inserts above and the item does not.
 *
 * Extra keys in the request are ignored: a menu item passes `afterRowId` and no
 * chord ever will, and requiring equality both ways would match nothing.
 */
function bindingAccepts(b: ResolvedBinding, args?: Readonly<Record<string, unknown>>): boolean {
  if (!b.args) return true;
  const req = args ?? {};
  return Object.entries(b.args).every(([k, v]) => k in req && req[k] === v);
}

function argCount(b: ResolvedBinding): number {
  return b.args ? Object.keys(b.args).length : 0;
}

export class KeyRegistry {
  /** Insertion order per chord; the winner is found by scanning backwards. */
  private byChord = new Map<string, ResolvedBinding[]>();
  private seq = 0;
  readonly problems: BindingProblem[] = [];

  /** How many layers have been added, so a later one always outranks an earlier. */
  private layerCount = 0;

  /** Every layer applied, in order, with the index it ranks at — what `replaceLayer` rebuilds from. */
  private layers: { layer: Layer; index: number }[] = [];

  constructor(
    layers: Layer[],
    private platform: Platform,
  ) {
    layers.forEach((layer) => this.applyLayer(layer));
  }

  /**
   * Add a layer on top of the ones already present — `keymap.md`'s cascade.
   *
   * ⚠ **Public because the USER layer cannot be a constructor argument.** It is
   * read from storage, which is async, and the registry is a singleton every
   * consumer already holds a reference to (`keys`). Rebuilding it would leave the
   * grid, the palette and the shell each pointing at a dead object.
   *
   * ⚠ **Later wins, by insertion order** — `resolve` scans backwards — so a user
   * binding beats the shipped one for the same chord, and `-command` unbinds a
   * default. That is the whole cascade, and it falls out of appending rather than
   * needing a precedence rule of its own.
   */
  applyLayer(layer: Layer): void {
    const index = this.layerCount++;
    this.layers.push({ layer, index });
    this.addLayer(layer, index);
  }

  /**
   * Swap a named layer for a new version of itself — ROADMAP 2.9's LIVE rebind.
   *
   * ⚠⚠ **This is what "a rebind takes effect on RESTART" was waiting for, and the
   * blocker was never the singleton.** The reason recorded in three places was
   * that the registry "appends and cannot retract a layer" and that rebuilding it
   * "would leave the grid, the palette and the shell holding a dead reference".
   * Both are true of REPLACING THE OBJECT. Rebuilding its CONTENTS in place leaves
   * every reference valid — `keys` is still `keys` — and every consumer already
   * resolves at event time, so the next keystroke sees the new layer.
   *
   * ⚠ The layer keeps its INDEX, so a replaced user layer still outranks the
   * shipped one in `chordsFor` (the menu label) exactly as `resolve` (what fires)
   * ranks it — the two-mechanism trap the header of this class records.
   * ⚠ `problems` is rebuilt with everything else: a bad line the person just fixed
   * must stop being reported, and one they just wrote must start.
   * ⚠ A name never applied is APPENDED, so the first save of a user layer on a
   * machine that had none behaves as `applyLayer` would.
   */
  replaceLayer(layer: Layer): void {
    const at = this.layers.findIndex((l) => l.layer.name === layer.name);
    if (at < 0) return this.applyLayer(layer);
    this.layers[at] = { layer, index: this.layers[at].index };
    this.byChord.clear();
    this.problems.length = 0;
    this.seq = 0;
    for (const l of this.layers) this.addLayer(l.layer, l.index);
  }

  private addLayer(layer: Layer, layerIndex: number): void {
    for (const b of layer.bindings) {
      if (b.platform && (b.platform === "mac") !== this.platform.mac) continue;
      const chord = parseChord(b.key);
      if (!chord) {
        this.problems.push({ binding: b, source: layer.name, reason: `"${b.key}" is not a chord` });
        continue;
      }
      const list = this.byChord.get(chord) ?? [];

      if (b.command.startsWith("-")) {
        // VS Code's unbind. Removing every entry for that command on that chord
        // — not just the last — so one line reliably disables a default however
        // many times it was bound.
        const target = b.command.slice(1);
        this.byChord.set(
          chord,
          list.filter((x) => x.command !== target),
        );
        continue;
      }

      let test: (ctx: WhenContext) => boolean = () => true;
      if (b.when !== undefined) {
        const parsed = parseWhen(b.when);
        if (!parsed) {
          this.problems.push({
            binding: b,
            source: layer.name,
            reason: `"${b.when}" is not a when clause`,
          });
          // ⚠ Skipped, not defaulted to always-true. A binding whose guard could
          // not be read must not fire everywhere — `Delete` with a broken clause
          // would clear cells from inside the filter box.
          continue;
        }
        test = parsed;
      }
      list.push({
        chord,
        command: b.command,
        when: b.when,
        title: b.title,
        args: b.args,
        source: layer.name,
        layerIndex,
        order: this.seq++,
        test,
      });
      this.byChord.set(chord, list);
    }
  }

  /** The command a chord fires in this context, or null. */
  resolve(chord: string, ctx: WhenContext): ResolvedBinding | null {
    const list = this.byChord.get(chord);
    if (!list) return null;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].test(ctx)) return list[i];
    }
    return null;
  }

  /**
   * Every chord bound to a command, in the order a menu should prefer them.
   *
   * This is what a menu item or a shortcut list reads, so the label beside
   * "Indent" is generated from the same data that fires it. A hand-typed label
   * is how a menu comes to advertise a key that was rebound three versions ago.
   *
   * ⚠ **Ordering is two rules, and getting it wrong is visible immediately.**
   * A later LAYER wins, so a user's rebind is what the menu shows. Within a
   * layer, the EARLIER declaration wins, because that is the author's priority:
   * `keymap.md` gives Redo as `Ctrl/Cmd+Shift+Z` with `Ctrl+Y` as the "Win/Linux
   * alias", and a naive "most recently added" rule put ⌘Y in the Mac menu.
   */
  chordsFor(command: string, args?: Readonly<Record<string, unknown>>): string[] {
    return this.bindingsFor(command, args).map((b) => b.chord);
  }

  /**
   * The bindings behind `chordsFor`, in the same order — for a label that needs to know more than
   * the chord (where it works: `shortcutLabel`'s surface note).
   */
  bindingsFor(command: string, args?: Readonly<Record<string, unknown>>): ResolvedBinding[] {
    const hits: ResolvedBinding[] = [];
    for (const list of this.byChord.values()) {
      for (const b of list) if (b.command === command && bindingAccepts(b, args)) hits.push(b);
    }
    // ⚠ Specificity ranks BELOW the layer, above declaration order. A user's
    // rebind still wins outright; within one layer the binding that names the
    // variant being asked about beats the one that names none.
    hits.sort(
      (a, b) =>
        b.layerIndex - a.layerIndex ||
        argCount(b) - argCount(a) ||
        a.order - b.order,
    );
    return hits;
  }

  /** Everything currently bound — for a shortcut list and for tests. */
  all(): ResolvedBinding[] {
    return [...this.byChord.values()].flat();
  }

  get platformInfo(): Platform {
    return this.platform;
  }

  /**
   * Chords carrying more than one binding, with what shadows what.
   *
   * Not an error: `Esc` deliberately means three things depending on context
   * (`keymap.md`: "Cancel the edit, then close the panel, then clear the
   * selection"). It is a report, for a settings screen and for the test that
   * asserts no two bindings share a chord AND a context.
   */
  conflicts(): { chord: string; bindings: ResolvedBinding[] }[] {
    const out: { chord: string; bindings: ResolvedBinding[] }[] = [];
    for (const [chord, list] of this.byChord) {
      if (list.length > 1) out.push({ chord, bindings: list });
    }
    return out;
  }
}
