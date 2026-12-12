/**
 * What the chooser DOES with a name typed into its name field (open mode) or
 * its location bar — Sequence's half of the typed-name fix.
 *
 * ⚠⚠ **The defect, as Draft's PM found it driving the built app on
 * 2026-10-03, and Sequence had it identically:** in OPEN mode a name typed in
 * the name field went nowhere and said nothing. The Open button was computed
 * from the SELECTION alone, so with no row selected it was disabled; Enter in
 * the field reached an `accept` whose `acceptAction` answered `none`. A full
 * path did nothing either. Only a double-click could open a file. Two more
 * came with it: Enter in the name field accepted TWICE (the field's handler
 * and the dialog's both ran), and a RELATIVE path in the location bar was
 * handed to the host as written, so the host resolved it against the app's
 * working directory instead of the folder on screen.
 *
 * ## ⚠ Why this file exists beside `fileDialogTyped.ts`
 *
 * `fileDialogTyped.ts` is Draft's, COPIED byte-for-byte and pinned there by
 * `chooserDrift.test.ts` — a new module back-ports by being copied, the same
 * way `fileDialogAccept.ts` did. It answers WHERE a typed entry points. What
 * the chooser then does about it lives inside Draft's `FileChooser.tsx`, which
 * Sequence does not share (ours is a fork, with multi-select), and a DOM is
 * what Draft's own tests use to reach it. **This suite has no DOM**, so the
 * doing is lifted out here, where `chooserTypedOpen.test.ts` drives it against
 * a fake filesystem. The component is left as wiring.
 *
 * ⚠ Imports nothing outside this folder — `portable.test.ts`.
 */

import type { ChooserFs } from "./FileChooser";
import { typedTarget } from "./fileDialogTyped";

/*
 * ⚠⚠ **`resolveTyped` lived here and is GONE (2026-10-06).** It wrapped
 * `typedTarget` because Draft's first `fileDialogTyped.ts` knew only `/`: in
 * `C:\Users\me` a bare `plan.amsq` became `/C:\Users\me/plan.amsq`, and a
 * location-bar `D:\jobs` was joined onto the folder as if it were a name. The
 * wrapper let drive and UNC paths stand and joined the rest with `/`. Draft
 * then taught `typedTarget` Windows itself (12d51e3d, re-synced here at
 * f4c9f4cf): drive and UNC paths absolute, relative text joined in the
 * FOLDER'S style, `..` stopping at `C:\` or `\\server\share`. Keeping the
 * wrapper would have kept its `/`-joined `C:\Users\me/plan.amsq` — the very
 * spelling the shared rule now avoids — so the call sites use `typedTarget`
 * directly and `chooserTypedOpen.test.ts` drives the Windows cases through
 * this module's call path.
 */

/**
 * Does a typed name answer the request on its own — enabling Open with
 * nothing selected, and outranking the selection and the ticks?
 *
 * ⚠ OPEN mode only. A save name is already what Save acts on, and folder mode
 * has no name field. `typed` is whether the person TYPED the field's text, as
 * opposed to a row click putting a leaf there — the component tracks it, and
 * its note on `nameTyped` says why it cannot be inferred from the text.
 */
export function typedNameAnswers(mode: string, typed: boolean, name: string): boolean {
  return mode === "open" && typed && name.trim().length > 0;
}

/** What the chooser does with a name typed in open mode. */
export type TypedOpenOutcome =
  /** Nothing was typed. */
  | { readonly kind: "none" }
  /** The typed text names the folder already on screen — re-read it, no history. */
  | { readonly kind: "refresh" }
  /** A folder: go there. The name has been spent getting there. */
  | { readonly kind: "enter"; readonly path: string }
  /** A file: that is the answer. */
  | { readonly kind: "open"; readonly path: string }
  /** Nothing there, or the host could not say — the sentence to show. */
  | { readonly kind: "refuse"; readonly message: string };

/**
 * Resolve a name typed in open mode against the folder on screen.
 *
 * ⚠⚠ **Never silent.** Every way out either answers, moves, or carries a
 * sentence for the dialog — the defect was a name that went nowhere and said
 * nothing.
 *
 * ⚠ **The type FILTER is not consulted, deliberately.** The filter is a view —
 * the dialog appends "All files" itself so that no file is unreachable — and
 * somebody who types `notes.txt` has named the file more precisely than any
 * row could. Refusing here would make typing LESS capable than clicking.
 *
 * ⚠ **One `try` round both stats.** Each is a host call that REJECTS when the
 * host cannot answer; the component calls this from a `void`, so a rejection
 * left unhandled is the same silence the defect was. It becomes a refusal.
 */
export async function typedOpenOutcome(
  fs: Pick<ChooserFs, "isDir" | "pathExists">,
  dir: string,
  text: string,
): Promise<TypedOpenOutcome> {
  const target = typedTarget(dir, text);
  if (!target) return { kind: "none" };
  try {
    if (await fs.isDir(target.path)) {
      return target.path === dir ? { kind: "refresh" } : { kind: "enter", path: target.path };
    }
    if (await fs.pathExists(target.path)) return { kind: "open", path: target.path };
    return {
      kind: "refuse",
      // A bare name was looked for HERE, so the sentence says so; a path names
      // its own place, so the sentence quotes the path instead.
      message: target.bare
        ? `No file called ${target.typed} here`
        : `No such file or folder: ${target.path}`,
    };
  } catch (err) {
    return { kind: "refuse", message: String(err) };
  }
}
