import { selfUpdates } from "../updater/core/host";
import { hasTauri } from "../ipc/commands";
import { useUpdaterStore } from "../state/updaterStore";
import { showUpdatePanel } from "./updatePanelSurface";
import type { UpdateOutcome } from "../licensing/core/types";

/**
 * §5's *Check for updates* — the implementation behind `LicenseHost.checkForUpdate`.
 *
 * ⛔⛔ **IT LIVES HERE BECAUSE OF THE LAYER RULE.** `licensing` may import only `ipc` and
 * `version`; answering this needs `updater/core` and the updater store. `main.tsx` attaches it to
 * `sequenceHost`, which is why the hook is optional on the contract.
 *
 * ⚠⚠ **GATED ON `selfUpdates(source)`, NOT ON `hasTauri()`.** A `.deb` or `.rpm` is owned by the
 * OS package manager: replacing its binary from inside the app would leave the package database
 * describing a file that is no longer there. A packaged build reports `unavailable` WITH THE
 * REASON rather than offering something it must not do.
 *
 * ⚠⚠ **IT REPORTS; IT NEVER INSTALLS.** `updates.md` §5 is explicit that nothing may auto-install
 * without consent. `installing` here means "an update was found and the flow has started", and the
 * install itself is a later click after the unsaved-changes prompt.
 */
export async function checkForUpdate(): Promise<UpdateOutcome> {
  const store = useUpdaterStore.getState();
  if (!store.host.isSupported()) {
    /**
     * ⚠ The web version DOES update — on the server, with a Reload notice in the open tab
     * (`ipc/webUpdate.ts`) — so "this build cannot update itself" told a web user the
     * opposite of the truth (WEB_PARITY.md #18).
     */
    if (!hasTauri()) {
      return {
        kind: "unavailable",
        reason: "The web version is updated on the server. When a new version is deployed, a notice offers Reload.",
      };
    }
    return { kind: "unavailable", reason: "This build cannot update itself." };
  }
  // ⚠ `unknown` when the host cannot say — the value that withholds, never a guess.
  const source = store.host.installSource?.() ?? "unknown";
  if (!selfUpdates(source)) {
    return {
      kind: "unavailable",
      reason:
        source === "package"
          ? "This copy was installed by your package manager — update it the same way."
          : "This build cannot update itself.",
    };
  }
  // ⚠ `explicit: true` — a person asked, so it reports either way and ignores the silent interval.
  await store.runCheck(Date.now(), true, true);
  const after = useUpdaterStore.getState();
  if (after.stage === "error") return { kind: "unavailable", reason: after.error ?? undefined };
  const found = after.stage === "available" || after.stage === "downloading" || after.stage === "ready";
  /*
   * ⚠⚠ THE PANEL IS OPENED HERE AND NOWHERE ELSE ON THIS PATH. Only an EXPLICIT check reaches
   * this function — the silent interval check goes through `runCheck` directly — so opening a
   * dialog is answering a question somebody just asked, not interrupting them. Without this the
   * updater was complete and invisible: it found releases and reported `installing` to a caller
   * that had nothing to show.
   */
  if (found) showUpdatePanel();
  return found ? { kind: "installing" } : { kind: "up-to-date" };
}
