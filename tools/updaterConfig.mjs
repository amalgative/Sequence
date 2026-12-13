/**
 * **THE UPDATER'S CONFIGURATION, CHECKED BEFORE IT CAN SHIP A BUILD NOBODY CAN UPDATE.**
 *
 * ## ⛔⛔ THE INCIDENT THIS EXISTS FOR (2026-09-14)
 *
 * Draft published four builds to `dl.amalgative.com` and **pulled all four**, because the
 * `pubkey` shipped inside the app was its DEVELOPMENT key rather than its release key.
 * `draft/latest.json` now carries an empty `files`. An updater holding the wrong public key
 * rejects every genuine update, and **nothing about the build looks wrong**: it compiles, it
 * installs, it runs, and it silently never updates again.
 *
 * ⚠⚠ **A WRONG KEY IS WORSE THAN NO KEY.** With no updater, the download page says "download
 * the newest build here" and that is true. With the wrong one, the app tells the user it is up
 * to date forever.
 *
 * ## ⚠ Why this is a separate file rather than a line in `tauri.conf.json`
 *
 * **Nothing in this repository builds Tauri.** `npm test` runs five gates and the node test
 * runner; there is no `cargo` step, and no cargo on the machine this was written on. So a
 * `tauri.conf.json` that is wrong — a foreign key, a stale endpoint, updater artefacts demanded
 * with no key to sign them — is INVISIBLE to every gate here and is found at release time.
 * These are pure functions so the test runner can be the thing that catches it.
 *
 * ⚠ Sequence moved its update feeds to GitHub Releases on `github.com/amalgative/Sequence`
 * (`updates-<channel>/<target>-<arch>.json`), matching Draft's `releaseLayout.mjs`.
 */
import { PUBLIC_REPOSITORY, assetUrl, feedTag } from "./releaseLayout.mjs";

/** Public keys belonging to OTHER products. Copying one in is the Draft incident exactly. */
export const FOREIGN_PUBKEYS = {
  // ⚠ Draft's, read from its committed `src-tauri/tauri.conf.json` on 2026-09-14. A PUBLIC key,
  // so recording it here discloses nothing — and it is the specific string that has to be
  // impossible to paste into this repo by accident.
  draft:
    "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDc3NTM4Qjc4MjU0ODg1RkUKUldUK2hVZ2xlSXRUZHhDeFBGYkVQTmJEM1ZvM0pyNUFFWThWbUZkRzY2K3N0MHhBK0JUUGFaLzQK",
  // ⚠ Redline's, added 2026-09-14 when their C1 landed. The ruling for that repo was that each
  // app gets its OWN key, so one leak cannot affect both apps — which makes a copied key a
  // policy breach as well as a broken updater, and worth refusing by name rather than by shape.
  redline: "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDQ0NjZFNzZCNjdCNkRCOTMKUldTVDI3Wm5hK2RtUkFSWnd2eTZtUGwyWFNSY0V3WGZCZXRQRk9TdFBSd010amwwb09HT0d2Vy8K",
};

/** What a `pubkey` reads while nobody has generated Sequence's key. Must never ship. */
export const PLACEHOLDER_PUBKEY = "PUBKEY-NOT-GENERATED-SEE-tools/setup-dreamhost.sh";

/**
 * @param {object} conf                parsed `src-tauri/tauri.conf.json`
 * @param {{product: string, channel: string, targets: string[]}} expect
 * @returns {string[]} problems, empty when there is nothing wrong
 */
export function updaterProblems(conf, expect) {
  const updater = conf?.plugins?.updater;
  const artifacts = conf?.bundle?.createUpdaterArtifacts === true;

  if (!updater) {
    // ⚠ Not configured is not a defect — but demanding signed artefacts with no updater to
    // consume them is, and it is the shape that fails a release build rather than a test.
    return artifacts ? ["createUpdaterArtifacts is true but there is no `plugins.updater` to use them"] : [];
  }

  const problems = [];
  const key = typeof updater.pubkey === "string" ? updater.pubkey.trim() : "";

  if (key === "") problems.push("plugins.updater has no pubkey — an updater without one trusts nothing");
  for (const [owner, foreign] of Object.entries(FOREIGN_PUBKEYS)) {
    if (key === foreign) {
      problems.push(
        `plugins.updater.pubkey is ${owner.toUpperCase()}'S PUBLIC KEY. ` +
          `This product cannot sign with it, so every update would be rejected — the 2026-09-14 incident.`,
      );
    }
  }
  if (key === PLACEHOLDER_PUBKEY && artifacts) {
    problems.push("createUpdaterArtifacts is true while the pubkey is still the placeholder — nothing could sign them");
  }

  const expectedFeed = feedTag(expect.channel);
  const endpoints = Array.isArray(updater.endpoints) ? updater.endpoints : [];
  if (endpoints.length === 0) problems.push("plugins.updater has no endpoints");
  for (const e of endpoints) {
    if (!String(e).startsWith("https://")) {
      problems.push(`endpoint must use https:// (tauri-plugin-updater panics on http): ${e}`);
    }
    const repoLower = PUBLIC_REPOSITORY.toLowerCase();
    const expectedRepoForProduct = `amalgative/${expect.product}`.toLowerCase();
    if (!String(e).toLowerCase().includes(`github.com/${expectedRepoForProduct}/`) || !String(e).toLowerCase().includes(`github.com/${repoLower}/`)) {
      problems.push(`endpoint does not name this product (${expect.product} / ${PUBLIC_REPOSITORY}): ${e}`);
    }
    if (!String(e).includes(`/${expectedFeed}/`)) {
      problems.push(`endpoint does not name this channel (${expectedFeed}): ${e}`);
    }
    /**
     * ⚠⚠ `publish.mjs` writes the feed at `releases/download/updates-<channel>/<target>.json`
     * where `target` is one of ITS OWN table's names. Tauri expands `{{target}}-{{arch}}` to the
     * same strings — `linux-x86_64`, `windows-x86_64`, `darwin-aarch64`. If the two ever disagree
     * the updater fetches a URL nobody writes and reports "up to date" forever.
     */
    if (!String(e).includes("{{target}}-{{arch}}")) {
      problems.push(`endpoint must use {{target}}-{{arch}}, or it cannot match what publish.mjs writes: ${e}`);
    }
    for (const t of expect.targets) {
      const url = String(e).replace("{{target}}-{{arch}}", t);
      const wantUrl = assetUrl(expectedFeed, `${t}.json`);
      if (!url.endsWith(`/releases/download/${expectedFeed}/${t}.json`)) {
        problems.push(`endpoint expands to a path publish.mjs does not write, for ${t}: ${url} (expected ${wantUrl})`);
      }
    }
  }
  return problems;
}
