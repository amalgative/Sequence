import { useEffect, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { useUpdaterStore } from "../state/updaterStore";
import { sourceOf } from "../updater/core/host";
import { DEFAULT_UPDATE_PANEL_TEXT } from "../updater/defaultText";
import { sequenceHost } from "../licensing/sequenceHost";
import { UpdateStatusBody, UpdateStatusFooter, updatePanelTitle, type UpdateStatusProps } from "../updater/ui/UpdateStatusView";

/**
 * `updates.md` §5's update panel — version, notes, size, then "Install and restart" / "Later".
 *
 * Ported from Redline's `main:src/updater/ui/UpdatePanel.tsx` (itself from
 * Draft's `26bca893`). The body is theirs; what changed is listed below, and nothing else.
 *
 * ## ⛔⛔ WHY THIS FILE IS IN `ui/` AND REDLINE'S IS IN `updater/`
 *
 * Their copy lives inside the vendored tree and imports `../../state/updaterStore` and
 * `../../licensing/redlineHost` from there. Sequence's `plan.md` §5 gives `updater` an EMPTY
 * permission list — the vendored tree may import nothing of ours — and `architecture.test.ts`
 * enforces it. So the panel sits on our side of the seam and imports the vendored VIEW, which is
 * the direction that layer rule allows. Same component, one import edge reversed.
 *
 * ## ⚠⚠ OPENED BY A PERSON, NEVER BY THE CHECK
 *
 * Redline's rule and it carries over: the status-bar indicator, the start screen's update button
 * (2026-10-01) and Help ▸ Check for Updates… are the only routes in. The silent interval check may set the store's stage — that is what makes
 * the indicator appear — but it must not put a dialog in front of somebody mid-edit.
 *
 * ⚠ Two clicks, Draft's design: the first consents to DOWNLOADING in the background; the restart
 * asks again when it is actually about to happen.
 */
export function UpdatePanel({
  onClose,
  prepareToRestart,
}: {
  onClose: () => void;
  /** Resolves true when it is safe to exit, false to stay open. */
  prepareToRestart: () => Promise<boolean>;
}) {
  const stage = useUpdaterStore((s) => s.stage);
  const version = useUpdaterStore((s) => s.version);
  const notes = useUpdaterStore((s) => s.notes);
  const bytesTotal = useUpdaterStore((s) => s.bytesTotal);
  const bytesDone = useUpdaterStore((s) => s.bytesDone);
  const error = useUpdaterStore((s) => s.error);
  const host = useUpdaterStore((s) => s.host);
  const startDownload = useUpdaterStore((s) => s.startDownload);
  const dismiss = useUpdaterStore((s) => s.dismiss);
  const [restarting, setRestarting] = useState(false);
  const text = DEFAULT_UPDATE_PANEL_TEXT;

  /**
   * ⚠ CAPTURE phase. Redline measured this with a real key press: a bubble-phase window listener
   * never saw Escape close the panel (a synthetic dispatch did), because something earlier in the
   * bubble order stops real key events. Sequence has a global key handler of its own, so the same
   * hazard exists here for the same reason. Capture runs first.
   */
  useEffect(() => {
    // ⚠ Only while it is the modal on top — `isTopModalNow`; else the key is left for the one that is.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && isTopModalNow(dialogRef.current) && onClose();
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const status: UpdateStatusProps = {
    text,
    stage,
    // ⚠ From the HOST: how the build was installed is a fact about the process, not a setting.
    source: sourceOf(host),
    installedVersion: sequenceHost.build.display,
    offeredVersion: version ?? null,
    notes: notes ?? null,
    bytesTotal,
    bytesDone,
    error: error ?? null,
    downloadUrl: sequenceHost.downloadUrl,
    /*
     * ⚠⚠ Sequence's `.btn` IS the accent fill and `.tool` is neutral — the same way round as
     * Redline, the OPPOSITE of Draft. The view's own docblock records that a previous fix made
     * only the affirming class host-supplied and left the neutral one a literal `btn`, which
     * rendered "Later" exactly as emphatic as the button that installs software and restarts.
     */
    affirmingButtonClass: "btn",
    neutralButtonClass: "tool",
  };

  // ⚠ Focus in on open and kept in by Tab — `modalFocus.ts`.
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef);

  const later = () => {
    dismiss();
    onClose();
  };

  const restart = () => {
    if (restarting) return;
    setRestarting(true);
    void prepareToRestart()
      .then((ok) => (ok ? host.installAndRestart() : undefined))
      .catch((e: unknown) => useUpdaterStore.setState({ stage: "error", error: String(e) }))
      .finally(() => setRestarting(false));
  };

  return (
    /*
     * ⚠ `onMouseDown` with an `e.target === e.currentTarget` test, which is `SettingsPanel`'s
     * convention here rather than Redline's `onClick`: a drag that STARTS inside the dialog and
     * releases on the backdrop fires `click` on the backdrop, closing a panel mid-interaction.
     */
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-label={text.ariaDialog} data-update-panel>
        <div className="modal-head">
          <strong>{updatePanelTitle({ stage, offeredVersion: version ?? null, text })}</strong>
        </div>
        <div className="modal-body">
          <UpdateStatusBody {...status} />
        </div>
        {/* ⚠ nowrap: Draft saw "Install and restart" break inside its button. */}
        <div className="modal-foot" style={{ whiteSpace: "nowrap" }}>
          <UpdateStatusFooter {...status} onLater={later} onBeginDownload={() => void startDownload()} onRestart={restart} />
        </div>
      </div>
    </div>
  );
}
