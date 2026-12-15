/**
 * Whether a global Mod+Z / Mod+Shift+Z / Mod+Y keystroke should dispatch app-level undo/redo.
 *
 * Defers while an inline grid cell editor is open or focus is inside a text input / textarea /
 * select / contenteditable so native text editing undo continues to work normally, while enabling
 * Undo/Redo across the Gantt timeline, Board, Calendar, Milestone Map, and rail panels.
 */
export function shouldHandleGlobalUndoRedo(
  target: {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  } | null | undefined,
  editing: boolean,
): boolean {
  if (editing) return false;
  const tag = target?.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return false;
  if (target?.isContentEditable) return false;
  if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return false;
  return true;
}
