/**
 * Run an action the way the MENU BAR runs it — from somewhere that is not the menu bar (decided
 * 2026-10-07: right-click empty Gantt space ▸ *Copy Gantt as image*, *Export Gantt as PNG…*).
 *
 * ⚠⚠ **Why a seam.** What happens after a menu item is clicked is the shell's: an item whose action
 * needs a dialog opens it (`MENU_SURFACE` — the Gantt-as-PNG dialog), and a result is told to the
 * person the shell's way (`describe` — "Copied …" in the notice, or, when the clipboard refuses, the
 * picture offered for saving). The Gantt is in `render/`, which may not import `ui/`, so `ui/App.tsx`
 * publishes the runner here as it mounts and a context menu asks for it by name. ONE path for a
 * menu-bar click and a right-click, so the two cannot say different things about the same action.
 *
 * Deliberately tiny and holding no state beyond the runner — the shape of `store/displayOrder.ts`.
 */

export type ShellRunner = (action: string, label: string) => void;

let runner: ShellRunner | null = null;

/** Published by `ui/App.tsx` as it mounts; `null` withdraws it. */
export function setShellRunner(fn: ShellRunner | null): void {
  runner = fn;
}

/** Run `action` as the menu bar would, labelled `label` in what it says. False when no shell is up. */
export function runInShell(action: string, label: string): boolean {
  if (!runner) return false;
  runner(action, label);
  return true;
}
