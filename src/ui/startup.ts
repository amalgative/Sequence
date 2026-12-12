/**
 * §18.2.1's General ▸ General — **what opens on launch**.
 *
 * ⚠⚠ **THE DECISION IS HERE AND THE DOING IS IN `App.tsx`**, because this suite
 * cannot mount a React component (sweep thirteen: 11 of 12 mutants across React
 * files survived) and a rule left inline in one is a rule nothing can assert.
 * `render/grid/rowChrome.ts` records the same move for the same reason.
 *
 * ⛔⛔ **THIS CANNOT RUN AT STORE CONSTRUCTION, AND THAT IS THE WHOLE REASON THE
 * MODULE EXISTS.** `sheetStore` builds `demoSheet()` in its initialiser, at
 * module load; `settingsStore.hydrate()` is an async IPC read that lands
 * afterwards. A launch choice read at construction reads `DEFAULT_SETTINGS` and
 * the person's own answer never arrives. **That is exactly the defect
 * `layout.detailPane` shipped with** — the setting persisted correctly, survived
 * a relaunch, and did nothing, because `App.onReady` built the dock before
 * hydration landed. The cure there was `settingsStore.hydrated`, and it is the
 * cure here.
 *
 * ⛔⛔ **AND BECAUSE IT RUNS LATE, IT CAN RACE THE PERSON.** Hydration resolves
 * after first paint, so somebody can already be typing into the demo sheet when
 * the answer arrives. **Replacing a document under a cursor is worse than
 * ignoring the setting**, so `touched` outranks every other input below.
 */

/**
 * ⚠ The vocabulary is `model/launch.ts`'s, not this module's. It was defined
 * here first and `enumDoors.test.ts` refused it — the schema was spelling the
 * same three values out inline, which is a second door that can drift.
 */
export { LAUNCH_CHOICES, type LaunchChoice } from "../model/launch";
import type { LaunchChoice } from "../model/launch";

export interface LaunchContext {
  choice: LaunchChoice;
  /** The most recently opened file's path, or `null` on a first launch. */
  mostRecent: string | null;
  /**
   * Has this document been touched since it was minted?
   *
   * ⚠ Read from the undo stack and the dirty flag, never from a timer: "the
   * person has started" is a fact about the document, and any elapsed-time
   * proxy for it is a race with a slower machine.
   */
  touched: boolean;
  /**
   * Can this build open a file BY PATH at all?
   *
   * ⚠ False in the browser: `platform/file.ts`'s web branch opens through an
   * `<input type="file">` and has no path to reopen. A web build that silently
   * did nothing here would look like the setting was ignored.
   */
  canOpenPath: boolean;
}

export type LaunchAction =
  /** Leave what the store already built — the shipped demo programme. */
  | { kind: "keep"; why: string }
  | { kind: "blank" }
  | { kind: "open"; path: string };

/**
 * What should happen once settings have hydrated.
 *
 * ⚠⚠ **EVERY REFUSAL CARRIES ITS REASON** rather than collapsing to a bare
 * "keep". `plan.md` invariant 8: a refusal is a value, and the caller — and the
 * next reader of a bug report — has to be able to tell "you asked for your last
 * file and this build cannot open one" from "you have no last file" from "you
 * chose the demo".
 */
export function launchAction(ctx: LaunchContext): LaunchAction {
  /**
   * ⚠⚠ **FIRST, AND ABOVE THE CHOICE ITSELF.** Hydration lands after first
   * paint, so an edit may already be in progress. Nothing below is worth
   * throwing somebody's typing away for.
   */
  if (ctx.touched) return { kind: "keep", why: "the document has already been edited" };

  if (ctx.choice === "blank") return { kind: "blank" };

  if (ctx.choice === "lastFile") {
    // ⚠ The build's capability before the data: a web build has no path to
    // reopen whatever the recent list happens to remember.
    if (!ctx.canOpenPath) return { kind: "keep", why: "this build cannot open a file by path" };
    if (!ctx.mostRecent) return { kind: "keep", why: "there is no recent file to open" };
    return { kind: "open", path: ctx.mostRecent };
  }

  return { kind: "keep", why: "the demo programme is the chosen start" };
}
