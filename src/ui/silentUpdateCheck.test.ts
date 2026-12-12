import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startSilentUpdateChecks, FIRST_CHECK_MS, TICK_MS } from "./silentUpdateCheck";
import { useUpdaterStore } from "../state/updaterStore";
import { DEFAULT_SETTINGS, parseSettings } from "../engine/settings/schema";
import type { UpdaterHost } from "../updater/core/host";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * ⛔⛔ THE SILENT CHECK — reported 2026-10-01: the update system was not working
 * on macOS and Linux. Sequence asked the feed ONLY from Help ▸ Check for Updates…, so an installed copy
 * never offered a published release on its own. These drive the REAL store through the schedule with
 * a stand-in host, because the failure was that nothing ever called it — not that the call was wrong.
 */

/** Manual timers: `fire(ms)` runs everything due by then. */
function fakeTimers() {
  let now = 0;
  let next = 1;
  const jobs = new Map<number, { at: number; every: number | null; fn: () => void }>();
  return {
    timers: {
      setTimeout: (fn: () => void, ms: number) => (jobs.set(next, { at: now + ms, every: null, fn }), next++),
      setInterval: (fn: () => void, ms: number) => (jobs.set(next, { at: now + ms, every: ms, fn }), next++),
      clearTimeout: (id: unknown) => void jobs.delete(id as number),
      clearInterval: (id: unknown) => void jobs.delete(id as number),
    },
    advance(ms: number) {
      const until = now + ms;
      for (;;) {
        const due = [...jobs.entries()].filter(([, j]) => j.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, j] = due;
        now = j.at;
        if (j.every === null) jobs.delete(id);
        else j.at += j.every;
        j.fn();
      }
      now = until;
    },
    pending: () => jobs.size,
  };
}

function offeringHost(version: string | null): UpdaterHost & { checks: number } {
  const h = {
    checks: 0,
    isSupported: () => true,
    installSource: () => "appimage" as const,
    async check() {
      h.checks += 1;
      return version === null ? null : { version, notes: null, bytes: null };
    },
    async download() {},
    async installAndRestart() {},
  };
  return h;
}

const settle = () => new Promise((r) => setImmediate(r));

test("⛔⛔ a published release is OFFERED with nobody asking — 5 s after launch, through the real store", async () => {
  const host = offeringHost("0.6.3");
  useUpdaterStore.getState().setHost(host);
  const t = fakeTimers();
  const stop = startSilentUpdateChecks((now, auto) => useUpdaterStore.getState().runCheck(now, auto), () => true, t.timers);

  t.advance(FIRST_CHECK_MS - 1);
  await settle();
  assert.equal(host.checks, 0, "not before the first tick");
  t.advance(1);
  await settle();
  assert.equal(host.checks, 1, "the first tick asked the feed");
  assert.equal(useUpdaterStore.getState().stage, "available");
  assert.equal(useUpdaterStore.getState().version, "0.6.3");

  // The one-minute tick re-ASKS the policy; the policy's four hours decide, so no second fetch yet.
  t.advance(TICK_MS * 5);
  await settle();
  assert.equal(host.checks, 1, "the tick does not hammer the feed — `shouldCheck`'s interval governs");

  stop();
  assert.equal(t.pending(), 0, "unmount clears both timers");
  useUpdaterStore.getState().reset();
});

test("⚠ the switch OFF stops the silent check — read on every tick, so no relaunch is needed", async () => {
  const host = offeringHost("0.6.3");
  useUpdaterStore.getState().setHost(host);
  const t = fakeTimers();
  let on = false;
  const stop = startSilentUpdateChecks((now, auto) => useUpdaterStore.getState().runCheck(now, auto), () => on, t.timers);
  t.advance(FIRST_CHECK_MS + TICK_MS * 3);
  await settle();
  assert.equal(host.checks, 0, "off: nothing asked");
  assert.equal(useUpdaterStore.getState().stage, "idle");
  on = true; // turned on in Settings while running
  t.advance(TICK_MS);
  await settle();
  assert.equal(host.checks, 1, "on: the next tick asks");
  stop();
  useUpdaterStore.getState().reset();
});

test("⚠ no release, no offer — and a browser (unsupported host) never asks", async () => {
  const none = offeringHost(null);
  useUpdaterStore.getState().setHost(none);
  const t = fakeTimers();
  const stop = startSilentUpdateChecks((now, auto) => useUpdaterStore.getState().runCheck(now, auto), () => true, t.timers);
  t.advance(FIRST_CHECK_MS);
  await settle();
  assert.equal(none.checks, 1);
  assert.equal(useUpdaterStore.getState().stage, "idle", "an up-to-date build shows nothing");
  stop();

  const browser = { ...offeringHost("0.6.3"), isSupported: () => false };
  useUpdaterStore.getState().setHost(browser);
  const t2 = fakeTimers();
  const stop2 = startSilentUpdateChecks((now, auto) => useUpdaterStore.getState().runCheck(now, auto), () => true, t2.timers);
  t2.advance(FIRST_CHECK_MS + TICK_MS);
  await settle();
  assert.equal(browser.checks, 0, "isSupported() false → never asked");
  stop2();
  useUpdaterStore.getState().reset();
});

test("⛔ the switch is ON by default, and an unreadable value falls back to ON", () => {
  assert.equal(DEFAULT_SETTINGS.updates.autoCheck, true);
  assert.equal(parseSettings({ updates: { autoCheck: "yes please" } }).updates.autoCheck, true);
  assert.equal(parseSettings({ updates: { autoCheck: false } }).updates.autoCheck, false, "a person's off is kept");
});

test("⛔⛔ App STARTS it — with the real store and the live setting", () => {
  // The whole defect was a correct function nothing called. So the call site is pinned.
  const app = readFileSync(join(here, "App.tsx"), "utf8");
  assert.match(app, /import \{ startSilentUpdateChecks \} from "\.\/silentUpdateCheck";/);
  assert.match(
    app,
    /useEffect\(\s*\(\) =>\s*startSilentUpdateChecks\(\s*\(now, autoCheck\) => useUpdaterStore\.getState\(\)\.runCheck\(now, autoCheck\),\s*\(\) => useSettingsStore\.getState\(\)\.settings\.updates\.autoCheck,\s*\),\s*\[\],\s*\);/,
    "App must run the silent check once, on mount, returning its cleanup",
  );
});

test("⚠ unmounted BEFORE the first tick: nothing is left to fire", async () => {
  // StrictMode mounts, unmounts and remounts every effect in development — a leaked launch timer
  // would ask the feed twice.
  const host = offeringHost("0.6.3");
  useUpdaterStore.getState().setHost(host);
  const t = fakeTimers();
  const stop = startSilentUpdateChecks((now, auto) => useUpdaterStore.getState().runCheck(now, auto), () => true, t.timers);
  stop();
  assert.equal(t.pending(), 0, "both timers cleared");
  t.advance(FIRST_CHECK_MS + TICK_MS);
  await settle();
  assert.equal(host.checks, 0, "nothing fired after unmount");
  useUpdaterStore.getState().reset();
});
