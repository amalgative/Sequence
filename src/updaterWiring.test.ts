import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const main = readFileSync(join(REPO, "src/main.tsx"), "utf8");

/**
 * THE TWO INJECTIONS THE UPDATER DEPENDS ON — AND BOTH FAIL SILENTLY.
 *
 * ## ⛔⛔ Why they are injections at all
 *
 * `architecture.test.ts` enforces `plan.md` §5's layer rule, and it refused two arrangements here
 * within the hour:
 *   · `state/updaterStore.ts` may not import the HOST, which lives in `ui/` — `state → ui` is a
 *     cycle, because `ui` already imports `state`.
 *   · `licensing/sequenceHost.ts` may not import `updater/core` or the store: `licensing` gets
 *     `ipc` and `version` and nothing else.
 *
 * ⚠⚠ **AND MY SECOND ATTEMPT EVADED THE RULE RATHER THAN SATISFYING IT.** I reached the store from
 * `licensing/` through a DYNAMIC import, which the scan does not see, so it passed. That is worse
 * than the static violation it caught — a rule that can be stepped around by changing the import
 * syntax is not a rule. Both implementations now live in `ui/` and are attached at startup.
 *
 * ## ⚠ Why this file exists rather than trusting the wiring
 *
 * **Neither failure is visible.** Without the host the app simply never finds an update; without
 * the hook `app.checkForUpdates` reports
 * "this build cannot update itself" — which is a sentence a packaged build legitimately returns, so
 * it does not even read as broken. ⛔ And no test here can catch it by running the app: `main.tsx`
 * boots React and Tauri, and this suite has neither.
 */

test("⛔⛔ the updater HOST is injected at startup, or nothing ever finds an update", () => {
  assert.match(main, /setHost\(sequenceUpdaterHost\)/, "main.tsx must install the real host");
  assert.match(main, /from "\.\/ui\/sequenceUpdaterHost"/, "and take it from ui/, where the seam lives");
});

test("⛔⛔ `checkForUpdate` is attached to the licence host, or Help ▸ Check for Updates cannot check", () => {
  // `app.checkForUpdates` calls `sequenceHost.checkForUpdate?.()` (and the vendored gate does on a beta
  // product's expiry screen, which an open product never shows — 2026-10-10). The hook is
  // OPTIONAL on the contract precisely so it can be attached by the app rather than implemented in
  // a module that may not reach the updater.
  assert.match(main, /sequenceHost\.checkForUpdate = checkForUpdate/, "main.tsx must attach the hook");
  assert.match(main, /from "\.\/ui\/checkForUpdate"/, "from ui/, not from licensing/");
});

test("⚠⚠ the install source is PRIMED before the first render", () => {
  /**
   * The update panel reads the source DURING render. A promise resolving mid-render would change
   * the answer under it — the same reason `primeLicenseHost` is awaited for the OS user name.
   */
  assert.match(main, /primeInstallSource\(\)/, "it must be primed");
  assert.match(main, /Promise\.all\(\[[^\]]*primeInstallSource\(\)/s, "and AWAITED with the other startup reads, not fired and forgotten");
});

test("⛔ the store's DEFAULT host reports it cannot update — the safe direction", () => {
  /**
   * If the injection is ever removed, the app must fall back to "cannot self-update" rather than to
   * a host that claims support and then throws. Same rule as `unknown` for an install source: the
   * safe value is the one that WITHHOLDS the button.
   */
  const store = readFileSync(join(REPO, "src/state/updaterStore.ts"), "utf8");
  assert.match(store, /isSupported:\s*\(\)\s*=>\s*false/, "the default host must report no support");
  assert.ok(!/sequenceUpdaterHost/.test(store), "and the store must NOT import the host — that would be a state → ui cycle");
});

test("⚠ nothing reaches the updater from `licensing/`, by any import syntax", () => {
  // ⛔ Including dynamic ones, which `architecture.test.ts` cannot see. This is the specific hole I
  // fell into, so it is closed by text rather than by the layer scan.
  const host = readFileSync(join(REPO, "src/licensing/sequenceHost.ts"), "utf8");
  for (const forbidden of ["updater/core", "state/updaterStore"]) {
    assert.ok(!host.includes(`"../${forbidden}`), `licensing/sequenceHost.ts must not import ${forbidden}`);
    assert.ok(!new RegExp(`import\\(["'][^"']*${forbidden}`).test(host), `nor reach ${forbidden} dynamically`);
  }
});
