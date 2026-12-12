import { useSheetStore } from "../store/sheetStore";

/**
 * A file error nobody else reported — a failed autosave, a schedule that could not be reopened at
 * launch.
 *
 * ⛔⛔ **`ioError` WAS SHOWN NOWHERE.** Found 2026-09-23: the store recorded every failed open and
 * save, and the only reader in the interface was the unsaved-changes dialog. So a failed File ▸
 * Save reported "Saved <file>." (its result read the path, which a failure leaves in place), a
 * failed autosave was silent for the rest of the session, and a launch that could not reopen the
 * last file just showed the demo.
 *
 * ⚠ The file COMMANDS now report their own failures in their result and clear the error, so what
 * reaches this banner is only what no command asked for. It stays until dismissed: a notice that
 * vanishes on a timer is one the person may never have seen.
 */
export function FileErrorBanner() {
  const error = useSheetStore((s) => s.ioError);
  if (!error) return null;
  return (
    <div
      role="alert"
      data-file-error
      style={{
        flex: "0 0 auto",
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "6px 10px",
        borderBottom: "1px solid var(--border)",
        borderLeft: "3px solid var(--danger)",
        background: "var(--bg-panel)",
        fontSize: 12,
      }}
    >
      <span style={{ color: "var(--text)" }}>{error}</span>
      <span style={{ flex: 1 }} />
      <button className="tool" onClick={() => useSheetStore.getState().clearIoError()}>
        Dismiss
      </button>
    </div>
  );
}
