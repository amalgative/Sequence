/**
 * Every path the chooser BUILDS or TAKES APART — Sequence's half of Draft's
 * d19e25b0 ("paths built and shown in the folder's own style").
 *
 * ⚠⚠ **The defect: `joinPath` and `split("/")` were POSIX-only, and Sequence
 * ships a Windows build.** In the folder `C:\Users\me` a save of `plan` went to
 * `C:\Users\me/plan.amsq`; New Folder and New File made `C:\Users\me/name`; a
 * rename wrote the same mixed spelling; and a selected file's "name" was its
 * whole path, so the Rename button compared `C:\Users\me\a.amsq` with the name
 * field, called them different, and offered to rename a file to itself.
 * Windows itself accepts either separator, so nothing FAILED — but the mixed
 * spelling is what is stored as the schedule's path and shown in Recent, and
 * the host's own listing spells the same file with `\` only.
 *
 * ## ⚠ Why this file exists beside `fileDialogTyped.ts`
 *
 * The separator rules live ONCE, in Draft's `fileDialogTyped.ts` (`joinIn`,
 * `leafOf`, on the one folder parse `typedTarget` uses), which is copied here
 * byte-for-byte and pinned by `chooserDrift.test.ts` — it may not be edited.
 * Draft's component calls those directly and its jsdom suite mounts it to
 * prove so. **This suite has no DOM**, so the doing is lifted out here, where
 * `chooserPaths.test.ts` drives it, and `FileChooser.tsx` is left as wiring
 * (its use of these is pinned as source in the same test file).
 *
 * ⚠ Imports nothing outside this folder — `portable.test.ts`.
 */

import { resolveSaveName, type DirEntry } from "./fileDialogModel";
import { joinIn, leafOf, typedTarget } from "./fileDialogTyped";

/**
 * Save's target: the name field resolved through `typedTarget` — the rule Open
 * and the location bar use — so an absolute, drive or UNC path stands as typed
 * and a relative one is placed IN the folder on screen, in that folder's style.
 * The format's extension is then added to the resolved LEAF when it has none.
 * Null when no name was given, or the name resolves to a root (no file name to
 * save under) — Save does nothing.
 *
 * ⛔ Draft 09d3d5bb, ported 2026-10-06: Save used `joinIn(dir, name)`, which
 * folds the typed text in BELOW the folder, so `/var/home/u/plan` typed in
 * `/home/u/Docs` saved to `/home/u/Docs/var/home/u/plan.amsq`, and `D:\x\plan`
 * typed in `C:\Users\u` to `C:\Users\u\D:\x\plan.amsq`.
 * ⚠ The extension goes on the leaf, never the typed text: `resolveSaveName`
 * reads the last dot, so `sub.d/plan` found the "extension" `d/plan` and got none.
 */
export function saveTarget(dir: string, name: string, extension: string): string | null {
  const target = typedTarget(dir, name);
  if (!target) return null;
  const leaf = leafOf(target.path);
  if (!leaf) return null;
  return target.path.slice(0, target.path.length - leaf.length) + resolveSaveName(leaf, extension);
}

/**
 * A NAME made inside the folder on screen — New Folder, New File, and both
 * renames. Null for a blank name, which every one of those refuses.
 */
export function nameIn(dir: string, name: string): string | null {
  const leaf = name.trim();
  return leaf ? joinIn(dir, leaf) : null;
}

/**
 * The path to SELECT after creating or renaming `leaf`: the host's own spelling
 * from the fresh listing when the row is there, else the path that was built.
 *
 * ⚠ Selecting the BUILT path when the host spells it differently selects
 * nothing — the row's `path` is what the list compares the selection against.
 */
export function listedPath(rows: readonly DirEntry[] | null, leaf: string, built: string): string {
  return rows?.find((e) => e.name === leaf)?.path ?? built;
}

/**
 * The selected file's own leaf, so Rename can tell an edit from the name as
 * listed. The HOST's name for the row when it is listed — it is what the name
 * field was filled from — and `leafOf` only for a selection the listing lacks
 * (a Recent pick outside the filter). Null selection reads as `""`.
 */
export function selectedLeaf(entries: readonly DirEntry[], selected: string | null): string {
  if (!selected) return "";
  return entries.find((e) => e.path === selected)?.name ?? leafOf(selected);
}

/**
 * The name SHOWN for a folder — a favourite, or "New folder in …".
 *
 * ⚠ A ROOT (`/`, `C:\`, `\\server\share`) has no leaf, so it shows itself;
 * the old `dir.split("/").pop() || "/"` showed `/` for `C:\` too.
 */
export function folderLabel(path: string): string {
  return leafOf(path) || path;
}
