import type { UpdateState } from "../updater/core/policy";

/**
 * The words on the start screen's update button — or `null`, and then there is no button.
 *
 * ⛔⛔ **Decided 2026-10-01:** the update offer is a blue button next to New / Open on
 * the start screen when there is a new version, and the same goes for Draft and Sequence in their
 * next versions. Until then the only offer was the status bar's small `↑ Update available`, which
 * the Redline session had to crop and enlarge a screenshot to read.
 *
 * ⚠ The SAME decision as the status-bar indicator (`StatusBar.tsx` `UpdateIndicator`): shown for
 * `available`, `downloading` and `ready`, silent for `idle`, `checking`, `up-to-date` and `error`.
 * It reads the one updater store, so the two cannot disagree and nothing polls a second time.
 */
export function startScreenUpdateLabel(
  s: Pick<UpdateState, "stage" | "version" | "bytesDone" | "bytesTotal">,
): string | null {
  if (s.stage === "available") return s.version ? `Update to ${s.version}` : "Update available";
  if (s.stage === "downloading") {
    const what = s.version ? `Downloading ${s.version}…` : "Downloading update…";
    /*
     * ⛔ Decided 2026-10-01, for all three apps: the version and the percent done. The rounding is the
     * vendored `indicatorLabel`'s, so the button and the status bar never show different numbers;
     * with no total (or a zero one) the percent is left off — never `NaN%`. Wording matches
     * Redline's `next/start-screen-update`.
     */
    if (s.bytesTotal && s.bytesTotal > 0) return `${what} ${Math.min(100, Math.round((s.bytesDone / s.bytesTotal) * 100))}%`;
    return what;
  }
  if (s.stage === "ready") return "Restart to update";
  return null;
}
