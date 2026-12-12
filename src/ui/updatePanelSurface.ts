/**
 * The one door into §5's update panel — a module-level seam the shell fills in.
 *
 * ⚠ The same shape as `model/viewSurfaces.ts`'s `setOpenPanel`/`openPanel`, and for the same
 * reason recorded there: the panel's open state belongs to `App`'s component state, and the
 * modules that need to OPEN it (the status-bar indicator, the explicit check) cannot reach into
 * it. A store holding a second copy is how two places start disagreeing about what is open.
 *
 * ## ⚠⚠ WHY THE OPENER IS NOT SIMPLY `stage !== "idle"`
 *
 * Deriving "is the panel showing" from the updater store would mean the SILENT interval check
 * puts a modal in front of somebody mid-edit the moment a release is published. `updates.md` §5
 * is explicit that nothing happens without consent, and Redline's panel carries the same rule:
 * the indicator, the start screen's update button and Help ▸ Check for Updates… are the only routes in. The store's stage is what
 * makes the INDICATOR appear; a person is what makes the panel appear.
 *
 * ⚠ Unset is a no-op, not a throw. A test that renders a component without the shell, or a check
 * that runs before `App` has mounted, must not fail for want of a dialog.
 */
let showImpl: (() => void) | null = null;

export function setShowUpdatePanel(fn: (() => void) | null): void {
  showImpl = fn;
}

export function showUpdatePanel(): void {
  showImpl?.();
}
