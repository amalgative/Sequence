/**
 * §18.2.1's General ▸ General — **autosave**.
 *
 * ⚠⚠ **THE DECISION IS HERE AND THE TIMER IS IN `App.tsx`**, for the reason
 * `ui/startup.ts` and `render/grid/rowChrome.ts` both record: this suite cannot
 * mount a React component, so a rule left inline in one is a rule nothing can
 * assert.
 *
 * ⛔⛔ **AUTOSAVE MUST NEVER OPEN A DIALOG, AND THAT IS THE WHOLE SHAPE OF IT.**
 * `sheetStore.save()` falls through to `saveAs()` when there is no path, and
 * `saveAs()` opens a file chooser. **A timer that opened a Save As dialog while
 * somebody was typing would be the worst thing in the product** — it steals
 * focus, it interrupts an edit nobody asked to interrupt, and cancelling it is
 * the only way out. So autosave saves a document that ALREADY HAS A FILE and
 * does nothing otherwise.
 *
 * ⚠ That is not a limitation to apologise for; it is what every editor does. A
 * document with no file has nowhere to be saved TO, and the honest answer is to
 * leave it alone until somebody names one.
 *
 * ⚠ It also never runs while a save is already in flight. `saveTo` is async and
 * a slow disk or a large programme can outlast a short cadence; two overlapping
 * writes to one path is a corrupted file, which is the one outcome worse than
 * not saving at all.
 */

/** How often autosave may run, in minutes. `0` is off — see `AUTOSAVE_OFF`. */
export const AUTOSAVE_OFF = 0;

export interface AutosaveContext {
  /** The cadence in minutes, straight from the setting. `0` disables it. */
  everyMinutes: number;
  /** Does the document have a file to be saved to? */
  hasPath: boolean;
  /**
   * Can this build write back to that file, with no dialog and no download?
   *
   * ⚠⚠ **`hasPath` alone said yes on the web and meant a DOWNLOAD** (WEB_PARITY.md #7).
   * After one save the web's download NAME stands in as the path, so every tick with
   * changes handed the browser another copy of the schedule — `Plan (1).amsq.json`,
   * `Plan (2).amsq.json`, one per interval, for as long as somebody kept typing.
   */
  writesInPlace: boolean;
  /** Are there unsaved changes? */
  dirty: boolean;
  /** Is a save already running? */
  saving: boolean;
  /** Milliseconds since the last autosave attempt, or `null` if none yet. */
  sinceLastMs: number | null;
}

export type AutosaveVerdict =
  | { save: true }
  | { save: false; why: string };

/**
 * Should autosave write, right now?
 *
 * ⚠⚠ **EVERY REFUSAL CARRIES ITS REASON** (invariant 8). "Autosave did nothing"
 * has six different causes here and they send somebody to six different
 * places — off, no file, a build that can only download, no changes, already
 * saving, too soon. A bare
 * `false` would make a support question unanswerable.
 */
export function shouldAutosave(ctx: AutosaveContext): AutosaveVerdict {
  if (ctx.everyMinutes <= AUTOSAVE_OFF) return { save: false, why: "autosave is off" };
  /**
   * ⚠⚠ **BEFORE `dirty`, because it is the one that could open a DIALOG.** A
   * new sheet with unsaved changes and no path is the exact case that would
   * reach `save()` → `saveAs()`, and ordering this after the dirty check would
   * leave that possible on the first tick.
   */
  if (!ctx.hasPath) return { save: false, why: "the document has no file yet — autosave never opens a dialog" };
  if (!ctx.writesInPlace) return { save: false, why: "this version cannot write back to the file — every save here is a download" };
  if (!ctx.dirty) return { save: false, why: "there are no unsaved changes" };
  // ⚠ Two overlapping writes to one path is a corrupted file.
  if (ctx.saving) return { save: false, why: "a save is already in flight" };
  /**
   * ⚠ `null` means nothing has been autosaved yet in this session, and it waits
   * a full interval rather than firing immediately: saving the instant a
   * document is opened and touched is a write nobody asked for, and it makes the
   * cadence setting look ignored.
   */
  if (ctx.sinceLastMs === null) return { save: false, why: "the first interval has not elapsed yet" };
  if (ctx.sinceLastMs < ctx.everyMinutes * 60_000) return { save: false, why: "the interval has not elapsed" };
  return { save: true };
}
