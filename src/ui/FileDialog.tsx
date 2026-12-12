/**
 * Sequence's wiring for the portable file chooser.
 *
 * ⚠⚠ **This file and `ipc/chooserFs.ts` are the ONLY things that know the
 * chooser is running inside Sequence**, which is the whole point of the split.
 * `common/FileChooser.tsx` imports nothing from this application — no IPC, no
 * store, no conductor — and `common/portable.test.ts` enforces that rather
 * than asking for it.
 *
 * ⚠ **Adopted from Draft on 2026-08-13**, which built it to be
 * taken — its save, load, import and export dialogs were made portable so that
 * Editor and Manage could use them as well. The three copied files needed **zero edits** to
 * typecheck here, and Sequence already had all ten CSS tokens they are written
 * against.
 *
 * ⚠⚠ **REPLACED THE SAME DAY by Editor's version** (Editor is now Redline), by decision,
 * because Editor's chooser was the more mature version of Draft's. So the
 * chain is **Draft → Editor → Sequence**, `chooserDrift.test.ts` pins this copy to
 * EDITOR's, and Editor's own drift test pins its copy to Draft's. ⚠ Draft's
 * paragraph above is kept rather than rewritten because the portability that let
 * either copy arrive unedited is Draft's doing, and the ten tokens are still its
 * list.
 *
 * ⚠ **This adapter did not change, and that is the result worth recording**:
 * `ChooserFs` is byte-identical between the two repos and the component's props
 * are the same three, so a more mature chooser dropped in without the host
 * knowing. ⚠ What Editor's version brings is not cosmetic — `fileDialogAccept.ts`
 * fixes a defect this copy HAD: `accept()` ended `if (selected) await
 * chooseFile(selected)` with no directory check, so selecting a folder and
 * pressing **Open** handed the caller a directory and the app answered `Is a
 * directory (os error 21)`. ✅ Driven here after the port: Open on a selected
 * folder now enters it.
 *
 * ## ⚠ Why an in-app chooser rather than the native one
 *
 * A GTK dialog is styled by the toolkit and not by us, so it can never look like
 * the app. ✅ Confirmed on Sequence's own desktop build on 2026-08-13: driving
 * Save opened a chooser sharing none of Sequence's theme, on a display where every
 * other pixel was ours.
 *
 * ## ⚠ What is deliberately NOT supplied
 *
 * `ChooserFs.describeSelection` and the `preview` node are both optional and
 * both omitted. Draft fills them with a drawing's §18 version tree; Sequence has
 * no equivalent yet, and inventing one to fill a slot would be building a
 * feature because a prop exists. §13.4's history is per-SHEET and needs the file
 * open to read, which is the opposite of what a chooser can do.
 */

import { useEffect, useMemo } from "react";
/**
 * ⚠⚠ The chooser's own rules — a FOURTH porting requirement Draft's instructions
 * do not list. They name an fs adapter, a prefs object and ten CSS tokens; the
 * 44 `.filedlg-*` rules live in Draft's `theme/tokens.css` and were not
 * mentioned. ✅ Without them the chooser renders unstyled even with every token
 * present — observed here, name and date columns collapsed into each other.
 *
 * ⚠ Imported HERE rather than from `common/FileChooser.tsx` so that file stays
 * byte-identical to Draft's and the two copies remain diffable.
 */
import "../common/fileChooser.css";
import { FileChooser } from "../common/FileChooser";
import { chooserFs } from "../ipc/chooserFs";
import { useChooserPrefsStore } from "../state/chooserPrefsStore";
import { useRecentFilesStore } from "../state/recentFilesStore";

export function FileDialog() {
  const favourites = useChooserPrefsStore((s) => s.favourites);
  const setFavourites = useChooserPrefsStore((s) => s.setFavourites);
  const hydrate = useChooserPrefsStore((s) => s.hydrate);
  /**
   * ⚠ Sequence's recents are `{ path, name, openedAt }`; the chooser wants paths,
   * newest first. `recentFilesStore` already holds them in that order, so this
   * maps rather than sorts — re-sorting here would be a second opinion about
   * what "recent" means.
   *
   * ⚠⚠ **The map is in a `useMemo`, NOT in the selector, and this is not style.**
   * Written first as `useRecentFilesStore((s) => s.recent.map((r) => r.path))`,
   * which returns a NEW ARRAY on every call — so zustand's `useSyncExternalStore`
   * saw a changed snapshot every render and looped: *"The result of getSnapshot
   * should be cached"*, then *"Maximum update depth exceeded"*, and **the whole
   * app rendered blank**. ⚠ 1885 tests passed and `npm run build` was clean
   * through all of it; there is no DOM in the suite, so only driving the app
   * could see it. **Select a stored value; derive outside the selector.**
   */
  const recentFiles = useRecentFilesStore((s) => s.recent);
  const recent = useMemo(() => recentFiles.map((r) => r.path), [recentFiles]);

  /**
   * ⚠⚠ Claimed SYNCHRONOUSLY would be wrong here and it is not needed: `hydrate`
   * only ever `set`s the same values from the same blob, so React StrictMode's
   * double-invoke costs one extra read and cannot double anything. The
   * check-then-act hazard this repo records applies to code that MUTATES on the
   * far side of an await; this only replaces state with what the disk says.
   */
  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <FileChooser
      fs={chooserFs}
      /**
       * ⚠⚠ **Sequence's button vocabulary, stated because the component no
       * longer guesses.** It used to hardcode `className="btn"` on all
       * eighteen of its buttons — and `.btn` here is the ACCENT FILL, so the
       * navigation arrows, `Open`, `Cancel` and `Keep it` all rendered as the
       * same loud blue. Measured in the running app before it was changed.
       *
       * ⚠ `tool` is the neutral control everywhere else in this product, so a
       * dismissal recedes; `btn` is the one action the surface is FOR. Same
       * mapping `Dialog`'s footer and the updater module use, so the three
       * agree by name rather than by coincidence.
       */
      neutralButtonClass="tool"
      affirmingButtonClass="btn"
      dangerButtonClass="btn btn-danger"
      prefs={{
        /**
         * ⚠ **No `workingFolder`.** The prop is optional and Draft fills it;
         * Sequence deleted the field because nothing here ever set it — see
         * `state/chooserPrefsStore.ts`. The chooser falls back through "last
         * used → home", which is what it always actually did.
         */
        favourites,
        onFavouritesChange: setFavourites,
        recent,
      }}
    />
  );
}
