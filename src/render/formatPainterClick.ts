/**
 * Copy formatting, applied by a CLICK — the one path the grid's cells and the timeline's bars share.
 *
 * ⚠ Through `format.paste`, never the store: the click, `Mod+Alt+V` and an agent run one action, so
 * the replace-not-merge rule, the locked-row skip and the single-use spend cannot differ by door.
 *
 * ⚠ It says what it did in the transient notice with **Undo** — the paste is one commit, so Undo
 * reverses exactly that paste — and a refusal (a locked row) is SAID, never swallowed.
 */

import { conductor } from "../conductor/actions";
import { useFormatPainterStore } from "../state/formatPainterStore";
import { useNoticeStore } from "../state/noticeStore";
import { useSheetStore } from "../store/sheetStore";
import { rowNameOf } from "./scheduleMove";

/** Whether a click on a cell or a bar should apply formatting rather than only select. */
export function painterArmed(): boolean {
  return useFormatPainterStore.getState().held !== null;
}

/** The notice after a paste — what changed, and what was left alone. `firstName` only for a single row. */
export function paintedSentence(r: { painted: number; unchanged: number; locked: number }, firstName: string): string {
  const head =
    r.painted === 0
      ? "Already formatted like that."
      : r.painted === 1 && firstName
        ? `Formatting applied to ${firstName}.`
        : `Formatting applied to ${r.painted === 1 ? "1 row" : `${r.painted} rows`}.`;
  const locked = r.locked ? ` ${r.locked === 1 ? "1 locked row was" : `${r.locked} locked rows were`} left alone.` : "";
  return `${head}${locked}`;
}

/** Apply the held formatting to `rowIds`, and say so. */
export async function paintRows(rowIds: string[]): Promise<void> {
  if (rowIds.length === 0) return;
  const before = useSheetStore.getState().sheet;
  const r = await conductor.dispatch("format.paste", { rows: rowIds });
  const res = r.ok ? ((r.result ?? null) as Record<string, unknown> | null) : null;
  const notice = useNoticeStore.getState();
  const error = !r.ok ? r.error : typeof res?.error === "string" ? res.error : null;
  if (error) {
    notice.show(error, { tone: "refusal", undoAfter: null });
    return;
  }
  const after = useSheetStore.getState().sheet;
  const counts = {
    painted: Number(res?.painted ?? 0),
    unchanged: Number(res?.unchanged ?? 0),
    locked: Number(res?.locked ?? 0),
  };
  // A row is named only when it is the one row clicked; a range is counted.
  const name = rowIds.length === 1 ? rowNameOf(after)(rowIds[0]!) : "";
  notice.show(paintedSentence(counts, name), { undoAfter: after !== before ? after : null });
}
