import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { entryScriptOf, makeUpdateCheck, newerVersionAvailable, UPDATE_NOTICE } from "./webUpdate";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * THE WEB BUILD'S HALF OF §5 — telling an ALREADY-OPEN TAB that a deploy happened.
 *
 * ## ⚠⚠ WHY A CACHE HEADER DOES NOT SOLVE THIS
 *
 * `deploy/web/htaccess` sends `Cache-Control: no-cache` for index.html, so a new navigation
 * revalidates. A tab that is already open never navigates: it runs the JavaScript it loaded, for
 * as long as it stays open, and a restored tab can come back from memory without touching the
 * network. The header is necessary and does nothing for the case that actually bites.
 *
 * ⚠ Ported from Redline's `main:src/ipc/webUpdate.ts`. These tests are Sequence's.
 */

test("⛔ the entry script is read from the module script tag, and only from a hashed asset", () => {
  const built = '<!doctype html><html><head><script type="module" crossorigin src="/assets/index-a1b2c3d4.js"></script></head></html>';
  assert.equal(entryScriptOf(built), "/assets/index-a1b2c3d4.js");

  /*
   * ⚠⚠ THE DEV SERVER MUST READ AS UNKNOWN, NOT AS A VERSION. Its entry is `/src/main.tsx`, which
   * changes identity on every HMR-irrelevant restart. Treated as a version, a developer's tab
   * would announce a "new version" constantly — and the notice would be trained out of usefulness
   * long before it was ever true.
   */
  assert.equal(entryScriptOf('<script type="module" src="/src/main.tsx"></script>'), null);

  // ⚠ Non-module scripts are not the entry, however they are ordered or attributed.
  assert.equal(entryScriptOf('<script src="/assets/analytics-1234.js"></script>'), null);
  assert.equal(entryScriptOf("<html><body>no scripts at all</body></html>"), null);

  // ⚠ Attribute order and quoting vary with the bundler; the first MODULE script wins.
  const reordered = `<script crossorigin type='module' src='/assets/index-ffff.js'></script>`;
  assert.equal(entryScriptOf(reordered), "/assets/index-ffff.js");
  const twoScripts =
    '<script src="/assets/polyfill-0000.js"></script><script type="module" src="/assets/index-beef.js"></script>';
  assert.equal(entryScriptOf(twoScripts), "/assets/index-beef.js");
});

test("⛔⛔ UNKNOWN ON EITHER SIDE IS NO NEWS — never 'a new version'", () => {
  /*
   * The failure this refuses: the server is briefly unreachable, or returns a captive-portal page,
   * or an error page with no module script. `served` is null. A comparison that treated null as
   * "different from what we are running" would announce a new version every time the network
   * hiccupped — and the one time it was real, nobody would look.
   */
  assert.equal(newerVersionAvailable("/assets/index-a.js", "/assets/index-b.js"), true);
  assert.equal(newerVersionAvailable("/assets/index-a.js", "/assets/index-a.js"), false);
  assert.equal(newerVersionAvailable(null, "/assets/index-b.js"), false, "a dev build knows nothing about itself");
  assert.equal(newerVersionAvailable("/assets/index-a.js", null), false, "an unreadable server is not news");
  assert.equal(newerVersionAvailable(null, null), false);
});

test("⛔⛔ A DISMISSED VERSION IS NOT OFFERED AGAIN — AND A LATER DEPLOY IS", async () => {
  /*
   * ## THE DISTINCTION THIS PINS, WHICH IS EASY TO COLLAPSE BY ACCIDENT
   *
   * Dismissing is "not THIS version", not "not ever" and not "not for an hour". Collapse it to a
   * boolean and one of two bugs follows: the notice comes back every five minutes for a version
   * already refused, or the next deploy is silently suppressed. The second is worse — a tab left
   * open for a week would never learn about anything again, and nothing would look wrong.
   */
  let served = '<script type="module" src="/assets/index-v2.js"></script>';
  let showing = false;
  let announced = 0;
  const check = makeUpdateCheck({
    running: "/assets/index-v1.js",
    fetchIndex: async () => served,
    showing: () => showing,
    announce: () => {
      announced += 1;
      showing = true;
    },
  });

  assert.equal(await check(), "/assets/index-v2.js", "v2 is announced");
  assert.equal(announced, 1);

  // ⚠ While it is on screen, nothing more is announced — the notice has one slot.
  assert.equal(await check(), null);
  assert.equal(announced, 1);

  check.dismiss();
  showing = false;
  assert.equal(await check(), null, "v2 was refused; it is not offered again");
  assert.equal(announced, 1);

  // ⚠⚠ THE OTHER HALF, and the one a boolean would break: a LATER deploy is still announced.
  served = '<script type="module" src="/assets/index-v3.js"></script>';
  assert.equal(await check(), "/assets/index-v3.js");
  assert.equal(announced, 2);
});

test("⛔ hidden-but-not-dismissed is offered again; a failed fetch is silent", async () => {
  /*
   * A banner can leave the screen without being refused — a re-render, another notice taking the
   * slot. That version was never dismissed, so the next check must offer it again, or the deploy
   * is lost to an implementation detail of the UI.
   */
  let showing = true;
  let announced = 0;
  const check = makeUpdateCheck({
    running: "/assets/index-v1.js",
    fetchIndex: async () => '<script type="module" src="/assets/index-v2.js"></script>',
    showing: () => showing,
    announce: () => {
      announced += 1;
    },
  });
  assert.equal(await check(), null, "something is already showing");
  showing = false;
  assert.equal(await check(), "/assets/index-v2.js", "hidden without being dismissed — offer it again");
  assert.equal(announced, 1);

  // ⚠ A THROWING fetch is caught and answers "no news". An unhandled rejection on a five-minute
  // timer would be an unexplained console error every five minutes on a flaky connection.
  const offline = makeUpdateCheck({
    running: "/assets/index-v1.js",
    fetchIndex: async () => {
      throw new Error("offline");
    },
    showing: () => false,
    announce: () => assert.fail("must not announce on a failed fetch"),
  });
  assert.equal(await offline(), null);
});

test("⛔⛔ THE DESKTOP BUILD MUST NOT START THE WATCH, and `running` does not stop it", () => {
  /*
   * ## THE TRAP
   *
   * The module's own note says the dev server is excluded because its entry is `src/main.tsx`
   * rather than a hash. It is tempting to conclude that the same mechanism excludes desktop. IT
   * DOES NOT. A Tauri build is a BUILT page — its entry is `/assets/index-<hash>.js`, exactly like
   * the web build's — so `running` is non-null and the watch starts. It would then fetch `/` over
   * the Tauri protocol and reason about the bundled page as though it were a deploy.
   *
   * The installed app has a real updater: signatures, a download, an install step, an unsaved-work
   * prompt. Offering it a "Reload" instead is wrong in every direction. So the CALLER checks.
   */
  const banner = readFileSync(join(REPO, "src", "ui", "WebUpdateBanner.tsx"), "utf8");
  assert.match(banner, /if \(hasTauri\(\)\) return;/, "the guard is explicit, not inferred from the entry name");
  assert.ok(
    banner.indexOf("if (hasTauri()) return;") < banner.indexOf("startWebUpdateWatch("),
    "and it comes BEFORE the watch is started, or it guards nothing",
  );
});

test("⛔ it never reloads on its own, and the notice does not time out", () => {
  /*
   * A browser build's unsaved schedule lives in that tab and nowhere else, so an automatic reload
   * is the most destructive thing this feature could do. And a notice that disappears by itself is
   * one the person may never have seen — with no second chance until the next deploy.
   */
  const watch = readFileSync(join(REPO, "src", "ipc", "webUpdate.ts"), "utf8");
  assert.doesNotMatch(watch, /location\.reload/, "the watch decides nothing; the person clicks Reload");

  const banner = readFileSync(join(REPO, "src", "ui", "WebUpdateBanner.tsx"), "utf8");
  assert.match(banner, /onClick=\{\(\) => window\.location\.reload\(\)\}/, "reloading is a button, and only a button");
  assert.doesNotMatch(banner, /setTimeout/, "no self-dismissing toast");

  // ⚠⚠ Dismiss must call BOTH: the remembered refusal and the local hide. Calling only the local
  // hide makes every dismissal last five minutes; calling only the refusal leaves it on screen.
  assert.match(banner, /dismissWebUpdate\(\);[\s\S]{0,80}setShowing\(false\)/);

  /*
   * ⚠⚠ Read from `tauri.conf.json` rather than written here as a literal — twice useful. It keeps
   * this file out of `selfRepoName.test.ts`'s way (a bare product name IS this checkout's folder
   * name, and that guard fired on exactly this line), and it makes the assertion the real one: the
   * notice must name THE PRODUCT, wherever the product's name is decided. The port arrived saying
   * "Amalgative Redline", which is the mistake being guarded and not a hypothetical one.
   */
  const productName = JSON.parse(readFileSync(join(REPO, "src-tauri", "tauri.conf.json"), "utf8")).productName;
  assert.ok(UPDATE_NOTICE.includes(productName), `the notice must name this product (${productName}), got: ${UPDATE_NOTICE}`);
  assert.doesNotMatch(UPDATE_NOTICE, /Redline|Draft/, "the app it was ported from must not be left in the string");
});

test("⛔⛔ THE PARSER WORKS ON THIS APP'S REAL BUILT index.html, not only on fixtures", () => {
  /*
   * ## WHY A FIXTURE IS NOT ENOUGH HERE
   *
   * Every case above is HTML I wrote, which means every case above is HTML shaped like what I
   * expected Vite to emit. If the real output differs — a `nomodule` sibling, a different
   * attribute order, the entry moved out of `/assets/` by a config change, an inlined module with
   * no `src` at all — `entryScriptOf` returns null, `running` is null, and the watch silently
   * does nothing. Forever, in production, with a green suite: null is the SAFE answer everywhere
   * else in this file, which is exactly what makes it invisible here.
   *
   * ⚠ Skipped rather than failed when `dist/` is absent: this must not demand a build before the
   * suite can run. ⚠⚠ But it must also not pass QUIETLY in that case — a test that silently
   * succeeds when its subject is missing is the shape of the stale-guard problem this repo keeps
   * finding, so the skip is explicit and visible in the runner output.
   */
  const dist = join(REPO, "dist", "index.html");
  if (!existsSync(dist)) {
    // eslint-disable-next-line no-console
    console.log("# skipped: dist/index.html absent — run `npm run build` to check the real output");
    return;
  }
  const entry = entryScriptOf(readFileSync(dist, "utf8"));
  assert.ok(entry, "the parser found no module entry in this app's own built page");
  assert.match(entry, /^\/assets\/index-[\w-]+\.js$/, `a hashed entry under /assets, got ${entry}`);

  // ⚠ And it must differ from a made-up one, or `newerVersionAvailable` could never be true.
  assert.equal(newerVersionAvailable(entry, "/assets/index-different.js"), true);
  assert.equal(newerVersionAvailable(entry, entry), false);
});
