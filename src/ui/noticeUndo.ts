/**
 * The transient notice's Undo — `state/noticeStore.ts` says why it exists.
 *
 * ⚠ Its own module, not inside the component, so the one rule that matters is testable without a
 * DOM: **Undo reverses the gesture the notice describes, or nothing.** The store's undo pops the
 * LAST commit, so it is only the notice's gesture while the sheet is still the object that commit
 * produced.
 */
import type { Notice } from "../state/noticeStore";

export interface UndoTarget {
  getState(): { sheet: object; undo: () => void };
}

/** Whether the notice's Undo would still undo its own gesture. */
export function canUndoNotice(notice: Notice | null, store: UndoTarget): boolean {
  return !!notice?.undoAfter && store.getState().sheet === notice.undoAfter;
}

/** Undo the notice's gesture if it is still the last thing committed. Returns whether it did. */
export function undoNotice(notice: Notice | null, store: UndoTarget): boolean {
  if (!canUndoNotice(notice, store)) return false;
  store.getState().undo();
  return true;
}
