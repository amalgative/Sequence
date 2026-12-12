/**
 * Sequence's Rust half of the portable file chooser.
 *
 * ⚠⚠ **This module and `ui/FileDialog.tsx` are the ONLY things that know the
 * chooser is running inside Sequence** — which is the entire point of the split
 * Draft made. `common/FileChooser.tsx` imports nothing from this
 * application, and `common/portable.test.ts` is what keeps that true rather
 * than merely stated.
 *
 * ⚠ Nine thin wrappers, no logic. Anything that decides something belongs either
 * in the chooser (portable) or in `platform/file.ts` (Sequence's own file model),
 * never here. ⚠ Draft's own header calls these "six thin wrappers"; `ChooserFs`
 * declares NINE required members, and a missing one is a runtime failure inside
 * a dialog rather than a compile error — so they are listed exhaustively.
 *
 * ⚠⚠ **Deliberately NOT added to `ipc/commands.ts`.** That file is a fork of the
 * editor's and still carries ten wrappers whose Rust commands Sequence has never
 * implemented (`amed_*`, `session_*`, `read_pdf_bytes`, `parent_directory`) —
 * all with zero callers, swept 2026-08-13. Adding a live seam beside dead ones
 * would make the dead ones harder to find.
 */

import { invoke } from "@tauri-apps/api/core";
import type { ChooserFs } from "../common/FileChooser";
import type { DirEntry } from "../common/fileDialogModel";

/**
 * ⚠ The Rust DTO serialises `camelCase` (`#[serde(rename_all = "camelCase")]`),
 * so it already IS a `DirEntry` — `isDir`, `modified` and `hidden` included.
 * No mapping layer, deliberately: a mapper here is a second place for the two
 * shapes to drift apart silently.
 */
export const chooserFs: ChooserFs = {
  listDir: (path) => invoke<DirEntry[]>("list_dir", { path }),
  userPlaces: () => invoke<[string, string][]>("user_places"),
  pathExists: (path) => invoke<boolean>("path_exists", { path }),
  parentDir: (path) => invoke<string | null>("parent_dir", { path }),
  makeDir: (path) => invoke<void>("make_dir", { path }),
  isDir: (path) => invoke<boolean>("is_dir", { path }),
  rename: (from, to) => invoke<void>("rename_path", { from, to }),
  remove: (path) => invoke<void>("delete_path", { path }),
  createFile: (path) => invoke<void>("create_file", { path }),
};
