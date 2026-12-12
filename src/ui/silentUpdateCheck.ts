/**
 * The SILENT update check (`updates.md` §5) — at launch, then re-asked every minute; the vendored
 * `shouldCheck` decides whether four hours have passed and whether `updates.autoCheck` allows it.
 *
 * ⛔⛔ **SEQUENCE RAN NO AUTOMATIC CHECK UNTIL 2026-10-01.** Reported that day: the update
 * system was not working on macOS and Linux; decided: do what Redline does, which is known to
 * work. The only caller of `runCheck` was Help ▸ Check for Updates…, so an installed 0.6.2 opened
 * after 0.6.3 was published said nothing at all — the status-bar indicator and the start-screen
 * button both wait on a stage that only an explicit check could set. Redline's
 * `App.tsx` has run this since 2026-09-14 and its installed 0.7.3 offered 0.7.4 on its own; this is
 * that effect, its timings unchanged (5 s after launch, a one-minute tick), lifted into a function
 * so the schedule can be tested without React.
 *
 * ⚠ A no-op in a browser: `runCheck` returns at once when the host reports `isSupported()` false.
 * ⚠ `autoCheck` is read on EVERY tick rather than captured, so turning the switch off in Settings
 * takes effect without a relaunch — and the first tick lands after settings have hydrated.
 */
export function startSilentUpdateChecks(
  runCheck: (now: number, autoCheck: boolean) => Promise<void>,
  autoCheck: () => boolean,
  timers: {
    setTimeout: (fn: () => void, ms: number) => unknown;
    setInterval: (fn: () => void, ms: number) => unknown;
    clearTimeout: (id: unknown) => void;
    clearInterval: (id: unknown) => void;
  } = {
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id as number),
    clearInterval: (id) => window.clearInterval(id as number),
  },
): () => void {
  const tick = () => void runCheck(Date.now(), autoCheck());
  const first = timers.setTimeout(tick, FIRST_CHECK_MS);
  const every = timers.setInterval(tick, TICK_MS);
  return () => {
    timers.clearTimeout(first);
    timers.clearInterval(every);
  };
}

/** After launch — long enough that the window has painted and settings have hydrated. */
export const FIRST_CHECK_MS = 5_000;
/** How often the policy is RE-ASKED; the four-hour interval is `shouldCheck`'s, not this. */
export const TICK_MS = 60_000;
