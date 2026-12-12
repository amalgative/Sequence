import type { InstallSource } from "../updater/core/host";

/**
 * The install sources this build will ACCEPT from the Rust side, and the validator both readers use.
 *
 * ⛔⛔ **ONE LIST, TWO READERS, AND IT USED TO BE ONE READER.** `install_source` is a Rust command
 * returning a bare `String`. `UpdatesSettings.tsx` validated it against a list rather than casting —
 * deliberately, so an unrecognised answer lands on `unknown`, the value that WITHHOLDS the update
 * button. When `sequenceUpdaterHost.ts` arrived it needed the same answer, and the obvious move was
 * a second copy or a cast. ▶▶ **Redline's host casts (`installSource()` is typed `InstallSource`
 * there). Sequence does not**, because the whole reason the list exists is that the Rust side can
 * say something this build has never heard of.
 *
 * ⚠⚠ The failure is SILENT in the safe direction, which is why it needs a test rather than care:
 * when `amalgative-support@0e4d9a6` added `windows-installer` and `macos-app`, a list still naming
 * four would have sent both to `unknown` — no error, nothing on screen, and a Windows tester simply
 * never offered an update that exists. `src/updaterSourceCoverage.test.ts` derives this list from
 * the vendored union so the next member cannot be missed the same way.
 */
export const SOURCES: readonly InstallSource[] = [
  "appimage",
  "windows-installer",
  "macos-app",
  "package",
  "dev",
  "unknown",
];

/** ⚠ Anything unrecognised becomes `unknown`, which withholds the button. Never a cast. */
export const asSource = (s: string): InstallSource =>
  (SOURCES as readonly string[]).includes(s) ? (s as InstallSource) : "unknown";
