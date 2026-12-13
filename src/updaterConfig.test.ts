import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// ⛔⛔ Required, not decorative — without it the bare runner is GREEN and `npm test` is RED at `tsc`.
// @ts-expect-error — untyped tool module, imported so the REAL rule is tested
import { updaterProblems, FOREIGN_PUBKEYS, PLACEHOLDER_PUBKEY } from "../tools/updaterConfig.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * THE UPDATER CONFIGURATION — GUARDED AGAINST WRONG KEYS AND STALE ENDPOINTS.
 *
 * Since moving releases to GitHub Releases (`updates-<channel>/<target>-<arch>.json`),
 * `tauri.conf.json` polls `https://github.com/amalgative/Sequence/releases/download/updates-<channel>/{{target}}-{{arch}}.json`.
 */

const PRODUCT = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).name.replace(/^amalgative-/, "");
const CHANNEL = JSON.parse(readFileSync(join(REPO, "version.json"), "utf8")).channel;
const OTHER_CHANNEL = CHANNEL === "release" ? "beta" : "release";
const EXPECT = { product: PRODUCT, channel: CHANNEL, targets: ["linux-x86_64", "windows-x86_64", "darwin-aarch64"] };
const GOOD_ENDPOINT = `https://github.com/amalgative/Sequence/releases/download/updates-${CHANNEL}/{{target}}-{{arch}}.json`;
const conf = (updater: unknown, artifacts = false) => ({
  plugins: updater === undefined ? {} : { updater },
  bundle: { createUpdaterArtifacts: artifacts },
});
const ok = { pubkey: "dW50cnVzdGVkIHNlcXVlbmNlIGtleQo=", endpoints: [GOOD_ENDPOINT] };

test("⛔⛔ THE REAL FILE: Sequence's updater config is clean, and points at GitHub Releases feed", () => {
  const real = JSON.parse(readFileSync(join(REPO, "src-tauri/tauri.conf.json"), "utf8"));
  assert.deepEqual(updaterProblems(real, EXPECT), [], "the real config must be clean");

  const updater = real.plugins?.updater;
  assert.ok(updater, "control: there IS an updater block now, so the above is not the empty case");
  assert.ok(updater.pubkey && updater.pubkey.length > 100, "and it carries a real key, not a placeholder");
  assert.match(updater.endpoints[0], new RegExp(`github\\.com/amalgative/Sequence/releases/download/updates-${CHANNEL}/`));
  assert.equal(real.bundle?.createUpdaterArtifacts, true, "the release workflows require a .sig beside every installer");
  assert.ok(updater.pubkey && !Object.values(FOREIGN_PUBKEYS).includes(updater.pubkey), "signed with OUR key, never a sibling's");
});

test("⚠ CONTROL — a WELL-FORMED updater config is accepted, or every refusal below is vacuous", () => {
  assert.deepEqual(updaterProblems(conf(ok), EXPECT), []);
});

test("⛔⛔ ANOTHER PRODUCT'S PUBLIC KEY IS REFUSED BY NAME — the 2026-09-14 incident, exactly", () => {
  for (const [owner, key] of Object.entries(FOREIGN_PUBKEYS) as [string, string][]) {
    const problems = updaterProblems(conf({ ...ok, pubkey: key }), EXPECT);
    assert.equal(problems.length, 1, `${owner}: expected exactly one problem, got ${JSON.stringify(problems)}`);
    assert.match(problems[0], new RegExp(`${owner.toUpperCase()}'S PUBLIC KEY`), "it must say WHOSE key it is");
    assert.match(problems[0], /every update would be rejected/, "and what it would cost");
  }
  assert.ok(Object.keys(FOREIGN_PUBKEYS).length >= 2, "both siblings' keys must be listed");
});

test("⛔ an empty or missing pubkey is refused — an updater without one trusts nothing", () => {
  assert.match(updaterProblems(conf({ ...ok, pubkey: "" }), EXPECT).join(), /no pubkey/);
  assert.match(updaterProblems(conf({ endpoints: [GOOD_ENDPOINT] }), EXPECT).join(), /no pubkey/);
  assert.match(updaterProblems(conf({ ...ok, pubkey: "   " }), EXPECT).join(), /no pubkey/);
});

test("⛔⛔ signed artefacts demanded with nothing to sign them is refused, in BOTH shapes", () => {
  assert.match(
    updaterProblems(conf({ ...ok, pubkey: PLACEHOLDER_PUBKEY }, true), EXPECT).join(),
    /placeholder/,
    "artefacts + placeholder must be refused",
  );
  assert.match(
    updaterProblems({ plugins: {}, bundle: { createUpdaterArtifacts: true } }, EXPECT).join(),
    /no `plugins.updater`/,
  );
  assert.deepEqual(updaterProblems(conf({ ...ok, pubkey: PLACEHOLDER_PUBKEY }, false), EXPECT), []);
});

test("⛔⛔ an endpoint that publish.mjs does not write is refused — the silent 'up to date' forever", () => {
  const wrongProduct = updaterProblems(
    conf({ ...ok, endpoints: ["https://github.com/amalgative/Draft/releases/download/updates-beta/{{target}}-{{arch}}.json"] }),
    EXPECT,
  );
  assert.match(wrongProduct.join(), /does not name this product/, "another product's path must be caught");

  const wrongChannel = updaterProblems(
    conf({ ...ok, endpoints: [`https://github.com/amalgative/Sequence/releases/download/updates-${OTHER_CHANNEL}/{{target}}-{{arch}}.json`] }),
    EXPECT,
  );
  assert.match(wrongChannel.join(), /does not name this channel/);

  const hardcoded = updaterProblems(
    conf({ ...ok, endpoints: [`https://github.com/amalgative/Sequence/releases/download/updates-${CHANNEL}/linux-x86_64.json`] }),
    EXPECT,
  );
  assert.match(hardcoded.join(), /\{\{target\}\}-\{\{arch\}\}/);

  const wrongSuffix = updaterProblems(
    conf({ ...ok, endpoints: [`https://github.com/amalgative/Sequence/releases/download/updates-${CHANNEL}/{{target}}-{{arch}}.manifest`] }),
    EXPECT,
  );
  assert.match(wrongSuffix.join(), /publish\.mjs does not write/);

  const httpUrl = updaterProblems(
    conf({ ...ok, endpoints: [`http://github.com/amalgative/Sequence/releases/download/updates-${CHANNEL}/{{target}}-{{arch}}.json`] }),
    EXPECT,
  );
  assert.match(httpUrl.join(), /https:\/\//);
});

test("⚠⚠ the expected targets are publish.mjs's OWN table, not a second copy of it", () => {
  const src = readFileSync(join(REPO, "tools/publish.mjs"), "utf8");
  const table = /const UPDATABLE = \[([\s\S]*?)\];/.exec(src)?.[1];
  assert.ok(table, "UPDATABLE not found in publish.mjs — the anchor has moved");
  const targets = [...table!.matchAll(/"([a-z0-9_-]+)"/g)].map((m) => m[1]);
  assert.ok(targets.length >= 4, `expected publish.mjs's target names, got ${JSON.stringify(targets)}`);

  for (const t of new Set(targets)) {
    assert.deepEqual(
      updaterProblems(conf(ok), { ...EXPECT, targets: [t] }),
      [],
      `publish.mjs writes a manifest for ${t} that the endpoint template does not reach`,
    );
  }
});
