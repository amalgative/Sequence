/**
 * §6.6's pictures from the ROW DETAIL panel (§3.7) — the panel's half, through the conductor.
 *
 * ⚠⚠ **Until this existed, "Attach a photo or drawing to any row" was true only of rows the Milestone
 * Map shows.** The one way in was *Attach picture…* on a selected map marker, and the map shows
 * milestones and phases — so an ordinary task could carry a picture (the Gantt draws one beside any
 * bar) and nobody could give it one. Found by the docs agent, capturing screenshots.
 *
 * ⚠ Every call goes through the same actions an agent uses — `media.list`, `media.attach`,
 * `media.remove` (invariant 9) — so the panel cannot attach a picture the map would not, and a
 * refusal (too large headless, an unreadable PDF) comes back in the action's own words.
 */

import { conductor } from "../../conductor/actions";
import type { ChosenPicture } from "../../render/milestoneMap/usePictureChooser";

/** One picture on a row, as `media.list` gives it. */
export interface RowPicture {
  id: string;
  name: string;
  width: number;
  height: number;
  bytes: number;
}

export interface PictureNote {
  text: string;
  error?: boolean;
}

async function run(name: string, params: Record<string, unknown>): Promise<Record<string, unknown> | { error: string }> {
  const r = await conductor.dispatch(name, params);
  const res = (r.ok ? r.result : { error: r.error }) as Record<string, unknown> | null;
  if (res && typeof res.error === "string") return { error: res.error };
  return res ?? {};
}

/** The pictures on `rowId`, oldest first — `media.list`'s order. A refusal lists none. */
export async function rowPictures(rowId: string): Promise<RowPicture[]> {
  const res = await run("media.list", { rowId });
  if ("error" in res) return [];
  const media = (res.media ?? []) as RowPicture[];
  return media.map(({ id, name, width, height, bytes }) => ({ id, name, width, height, bytes }));
}

/**
 * Attach a chosen picture (a PDF page already picked by `usePictureChooser`) to `rowId`.
 * ⚠ The row is NAMED, never left to `media.attach`'s "the selected one" — the panel shows one row,
 * and a selection that moved while a PDF page was being chosen must not receive the picture.
 */
export async function attachToRow(rowId: string, pic: ChosenPicture): Promise<PictureNote> {
  const res = await run("media.attach", { rowId, src: pic.src, name: pic.name, ...(pic.page ? { page: pic.page } : {}) });
  if ("error" in res) return { text: String(res.error), error: true };
  return { text: String(res.note ?? `Attached ${pic.name}.`) };
}

export async function removeFromRow(mediaId: string): Promise<PictureNote> {
  const res = await run("media.remove", { mediaId });
  if ("error" in res) return { text: String(res.error), error: true };
  const name = String(res.name ?? "");
  return { text: `Removed ${name ? `“${name}”` : "the picture"} from ${String(res.row ?? "the row")}. Undo brings it back.` };
}
