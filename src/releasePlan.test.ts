import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// ⛔⛔ Required, not decorative — the convention `mutationSweepKill.test.ts` set. Without it the
// bare runner is GREEN and `npm test` is RED at `tsc`, with ZERO tests run.
// @ts-expect-error — untyped tool module, imported so the REAL rule is tested
import { canonicalOf, displayOf, planRelease, feedsFor, endpointForChannel, localDate, FEED_FILE_PATTERN, dlHtaccess, uploadNameFor } from "../tools/releasePlan.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * `releasePlan.mjs` — THE NAMES A RELEASE IS PUBLISHED UNDER, AND WHETHER IT REACHES ANYONE.
 *
 * ## ⛔⛔ WHY THIS IS TESTED HERE AND NOT LEFT TO REDLINE
 *
 * The file is VENDORED byte-identical from Redline `227bffe7`, and it is tempting to
 * argue that their tests already cover it. They cover THEIR copy. What this file pins is the part
 * a re-sync can silently change for Sequence: `version.json` here still carries `counter: 2`, and
 * `0.5.0 B2` is PUBLISHED under that name — tag `v0.5.0-beta.2`, a CHANGELOG heading, a directory
 * on dl.amalgative.com. A re-vendor that dropped the legacy branch would rename a released build,
 * and nothing else in this repo would notice.
 */

test("⛔⛔ THE COUNTER IS GONE FROM NEW NAMES, AND KEPT FOR THE ONES ALREADY PUBLISHED", () => {
  /*
   * Decided 2026-09-14: betas go 0.5.0 B, then 0.5.1 B, and so on — not b1, b2, b3.
   * Every beta that reaches a tester is a PATCH bump, so the counter has no work left to do.
   */
  assert.equal(canonicalOf({ version: "0.5.1", channel: "beta" }), "0.5.1-beta");
  assert.equal(displayOf({ version: "0.5.1", channel: "beta" }), "0.5.1 B");
  assert.equal(canonicalOf({ version: "1.0.0", channel: "rc" }), "1.0.0-rc");
  assert.equal(displayOf({ version: "1.0.0", channel: "rc" }), "1.0.0 RC");
  assert.equal(canonicalOf({ version: "1.0.0", channel: "release" }), "1.0.0");
  assert.equal(displayOf({ version: "1.0.0", channel: "release" }), "1.0.0 R");
  assert.equal(canonicalOf({ version: "0.6.0", channel: "dev" }), "0.6.0-dev");

  // ⚠⚠ THE LEGACY BRANCH. A `counter` still in the file means the OLD shape, because that is the
  // name the artifact was published under. This is not a shim to delete — see the header note.
  assert.equal(canonicalOf({ version: "0.5.0", channel: "beta", counter: 2 }), "0.5.0-beta.2");
  assert.equal(displayOf({ version: "0.5.0", channel: "beta", counter: 2 }), "0.5.0 B2");

  // ⚠ And this repo's own file is the legacy case TODAY. If this line ever fails, check that the
  // bump which dropped `counter` also moved the version — a bare deletion renames v0.5.0-beta.2.
  const v = JSON.parse(readFileSync(join(REPO, "version.json"), "utf8"));
  if (v.counter !== undefined) {
    assert.equal(canonicalOf(v), "0.5.0-beta.2", "version.json still carries counter 2, so it keeps its published name");
  }
});

test("⛔⛔ A CHANNEL CHANGE ON A SHIPPED NUMBER MOVES THE PATCH — or the RC is never offered", () => {
  /*
   * ## THE DEFECT, which Redline had recorded as OPEN and fixed on 2026-09-14
   *
   * The updater compares the PLAIN version (an MSI forbids a pre-release label, and the family
   * chose no custom comparator). So `1.0.0 B` -> `1.0.0 RC` -> `1.0.0 R` are three EQUAL versions:
   * an installed beta asks for updates, is told 1.0.0, already has 1.0.0, and reports "up to date"
   * forever. The release exists and no tester is ever offered it.
   */
  const tags = ["v0.5.0-beta.2"];
  const plan = (v: Record<string, unknown>, bump: string, t: string[] = tags) => planRelease(v, bump, t, "2026-09-14");
  const HERE = { version: "0.5.0", channel: "beta", counter: 2 }; // this repo, today

  assert.equal(plan(HERE, "rc").next.version, "0.5.1", "0.5.0 is shipped, so the RC moves");
  assert.equal(plan(HERE, "release").next.version, "0.5.1");
  assert.equal(plan(HERE, "patch").next.version, "0.5.1");

  // ⚠⚠ ...and the NEW plan drops `counter`, which is what makes the name counter-less from the
  // next bump on while `0.5.0 B2` keeps the name it was published under. Both halves, one rule.
  assert.equal(plan(HERE, "patch").next.counter, undefined);
  assert.equal(plan(HERE, "patch").toDisplay, "0.5.1 B");
  assert.equal(plan(HERE, "rc").to, "0.5.1-rc");
  assert.equal(plan(HERE, "release").to, "0.5.1");

  // ⚠ An UNSHIPPED number keeps it — that is what lets a fresh `minor`, or a dev build, be cut as
  // an RC without skipping a number nobody could possibly have installed.
  assert.equal(plan({ version: "0.6.0", channel: "dev" }, "rc").next.version, "0.6.0");

  /*
   * ⚠⚠ AND THE BUMP THAT USED TO MAKE A B2 IS NOW REFUSED OUTRIGHT. It is not enough that the
   * name lost its counter: `beta` on a beta would re-cut the SAME number, and the updater compares
   * plain semver, so that build could never be offered to anyone already holding it. The throw is
   * the feature — it sends the operator to `patch`, and it names the version they will get.
   */
  assert.throws(() => plan(HERE, "beta"), /every beta is a new patch now.*Use "patch".*0\.5\.1 B/s);
  assert.throws(() => plan({ version: "0.5.1", channel: "rc" }, "rc"), /use "patch"/);

  /*
   * ⚠⚠ THE NEAR MISSES. The check is on the number BEFORE the dash, compared whole. A prefix or
   * substring match would find "0.5.0" inside "v10.5.0" and inside "v0.5.03", and would move a
   * patch nobody shipped — the failure that looks like a mysteriously skipped version.
   */
  assert.equal(plan({ version: "0.5.0", channel: "dev" }, "rc", ["v10.5.0", "v0.5.03"]).next.version, "0.5.0");
});

test("⛔⛔ AN RC IS WRITTEN INTO THE BETA FEED TOO — the other half of the same defect", () => {
  /*
   * Each installed copy polls ONE feed, compiled into the binary at build time:
   * `<product>/<channel>/<target>.json`. Written only into its own feed, an RC is invisible to
   * every beta install — the number moved (above) and still nothing would be offered.
   *
   * A build reaches its own feed and every LESS stable one. The direction matters: a release
   * install must never be offered a beta, so `beta` does not fan out upward.
   */
  assert.deepEqual(feedsFor("beta"), ["beta"]);
  assert.deepEqual(feedsFor("rc"), ["beta", "rc"]);
  assert.deepEqual(feedsFor("release"), ["beta", "rc", "release"]);
  assert.deepEqual(feedsFor("dev"), ["dev"], "dev is its own world and promotes to nothing");
});

test("⛔ the compiled-in endpoint follows the channel, and an unrecognised one is left alone", () => {
  const ghBeta = "https://github.com/amalgative/Sequence/releases/download/updates-beta/{{target}}-{{arch}}.json";
  assert.equal(endpointForChannel(ghBeta, "rc"), "https://github.com/amalgative/Sequence/releases/download/updates-rc/{{target}}-{{arch}}.json");
  assert.equal(endpointForChannel(ghBeta, "release"), "https://github.com/amalgative/Sequence/releases/download/updates-release/{{target}}-{{arch}}.json");
  assert.equal(endpointForChannel(ghBeta, "beta"), ghBeta, "already right — unchanged, so version-sync reports no diff");

  const beta = "https://dl.amalgative.com/sequence/beta/{{target}}-{{arch}}.json";
  assert.equal(endpointForChannel(beta, "rc"), "https://dl.amalgative.com/sequence/rc/{{target}}-{{arch}}.json");
  assert.equal(endpointForChannel(beta, "release"), "https://dl.amalgative.com/sequence/release/{{target}}-{{arch}}.json");
  assert.equal(endpointForChannel(beta, "beta"), beta, "already right — unchanged, so version-sync reports no diff");

  /*
   * ⚠⚠ THE PART THAT MATTERS MORE THAN THE REWRITE. `updaterConfig.test.ts` refuses a hardcoded
   * target and a wrong product. If this function "helpfully" rewrote those into something that
   * looked right, it would REPAIR the endpoint that guard exists to reject — and publish would keep
   * writing a manifest nobody polls. Anything not exactly in the expected shape comes back as-is.
   */
  const hardcoded = "https://github.com/amalgative/Sequence/releases/download/updates-beta/linux-x86_64.json";
  assert.equal(endpointForChannel(hardcoded, "rc"), hardcoded, "a hardcoded target is NOT quietly fixed");
  assert.equal(endpointForChannel("", "rc"), "");
  const http = "http://example.test/a/b/{{target}}-{{arch}}.json";
  assert.equal(endpointForChannel(http, "rc"), http, "http, not https — not our shape");
});

test("⛔⛔ THE BUILD DATE IS THE BUILDER'S CALENDAR, NOT UTC — measured in this repo", () => {
  /*
   * `new Date().toISOString().slice(0, 10)` is UTC. At 17:13 -07:00 on 2026-09-14 that returned
   * "2026-09-15", so `builtOn` was TOMORROW: the About box dated a build to a day that had not
   * happened, and version-sync's own clock-behind-HEAD guard was comparing against it.
   *
   * ⚠ The instant pinned below is deliberately one where a Pacific machine and UTC DISAGREE, so a
   * copy of the UTC bug cannot pass this by accident. On a UTC runner they agree and it still holds.
   */
  const evening = new Date(2026, 8, 14, 17, 13, 0); // 2026-09-14 17:13 LOCAL, whatever the zone
  assert.equal(localDate(evening), "2026-09-14");
  if (evening.getTimezoneOffset() > 0) {
    assert.notEqual(localDate(evening), evening.toISOString().slice(0, 10), "west of UTC, the UTC answer is the WRONG day");
  }

  // ⚠ Zero-padding, and month is 0-based in the Date constructor but 1-based in the string.
  assert.equal(localDate(new Date(2026, 0, 5, 12, 0, 0)), "2026-01-05");
  assert.equal(localDate(new Date(2026, 11, 31, 23, 59, 59)), "2026-12-31");
});

test("⛔⛔ THE FEED RULE IS ACTUALLY WIRED INTO publish.mjs, not merely available to it", () => {
  /*
   * ## WHY A SOURCE-TEXT ASSERTION AND NOT A DRY RUN
   *
   * Driving `publish.mjs --dry-run` was tried first and does not reach this code: the tool reads
   * the product identity OUT of each built artifact and refuses anything that does not match
   * `tauri.conf.json`, so a synthetic 1KB stand-in is rejected before a manifest key is ever
   * built — correctly, that guard is the one stopping a renamed installer from being published.
   * Reaching the loop for real needs a signed AppImage, which is a CI artifact, not a test fixture.
   *
   * ⚠ So `feedsFor` is unit-tested above, and what is pinned here is the WIRING — the part a
   * revert or a careless re-vendor from a sibling would undo. The precise failure being guarded:
   * the key goes back to `v.channel`, publish keeps exiting 0, `dl.amalgative.com` looks right,
   * and an RC is simply never offered to anybody holding a beta. Nothing anywhere goes red.
   */
  const src = readFileSync(join(REPO, "tools", "publish.mjs"), "utf8");
  const body = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // comments are not wiring

  assert.match(body, /import \{[^}]*\bfeedsFor\b[^}]*\} from "\.\/releasePlan\.mjs"/, "feedsFor comes from the vendored plan");
  assert.match(body, /const feeds = feedsFor\(v\.channel\)/, "the feed list is computed from the channel");
  assert.match(body, /\$\{feedTag\(feed\)\}\/\$\{feedFile\}\.json/, "the manifest key is keyed on the FEED, not the channel");
  assert.doesNotMatch(body, /feedTag\(v\.channel\)\}\/\$\{feedFile\}/, "no manifest is written to the channel directly — that was the bug");

  // ⚠ And the two name helpers are imported rather than spelled again. They were inline copies,
  // and the counter-less rename is exactly the change that would have moved the tag and the
  // CHANGELOG heading while publish went on uploading `0.5.1-beta.1`.
  assert.match(body, /import \{[^}]*\bcanonicalOf\b[^}]*\} from "\.\/releasePlan\.mjs"/);
  assert.doesNotMatch(body, /channel === "release" \? `\$\{v\.version\} R`/, "displayOf is imported, not re-implemented");
});

/* ── GitHub Releases feed patterns ─────────────────────────────────────────────────────── */

/** Every feed target `publish.mjs` can write, read from its own UPDATABLE table. */
function feedTargetsOfPublish(): string[] {
  const src = readFileSync(join(REPO, "tools/publish.mjs"), "utf8");
  const table = /const UPDATABLE = \[([\s\S]*?)\n\];/.exec(src);
  assert.ok(table, "publish.mjs no longer declares UPDATABLE — re-point this test");
  return [...new Set([...table[1]!.matchAll(/^\s*\[\/.*?\/,\s*"([a-z0-9_-]+)"/gm)].map((m) => m[1]!))];
}

test("⛔⛔ every update feed publish.mjs writes matches FEED_FILE_PATTERN", () => {
  const targets = feedTargetsOfPublish();
  assert.ok(targets.length >= 3, `only ${targets.length} feed targets read from publish.mjs: ${targets}`);
  for (const t of ["linux-x86_64", "linux-aarch64", "windows-x86_64", "windows-aarch64", "darwin-x86_64", "darwin-aarch64"]) assert.ok(targets.includes(t), `${t} not found in UPDATABLE`);

  const feed = new RegExp(FEED_FILE_PATTERN);
  for (const t of targets) assert.ok(feed.test(`${t}.json`), `${t}.json is a feed and the pattern does not match it`);
});

test("⚠ the pattern is NARROW: an installer is immutable and does not match", () => {
  const feed = new RegExp(FEED_FILE_PATTERN);
  for (const n of [
    "Amalgative-Sequence_0.6.3_amd64.AppImage",
    "Amalgative-Sequence_0.6.3_aarch64.dmg",
    "Amalgative-Sequence_0.6.3_x64_en-US.msi",
    "Amalgative-Sequence_0.6.3_aarch64.app.tar.gz.sig",
    "latest.json",
    "linux-x86_64.json.bak",
    "notlinux-x86_64.json",
  ]) {
    assert.ok(!feed.test(n), `${n} matched the FEED pattern`);
  }
});

test("⛔ uploadNameFor: an AppImage's server name drops `_<version>_`; nothing else changes", () => {
  assert.equal(uploadNameFor("Amalgative-Sequence_0.6.4_amd64.AppImage", "0.6.4"), "Amalgative-Sequence_amd64.AppImage");
  // Not replaced in place, so they keep their versions.
  for (const n of [
    "Amalgative-Sequence_0.6.4_amd64.deb",
    "Amalgative-Sequence-0.6.4-1.x86_64.rpm",
    "Amalgative-Sequence_0.6.4_x64-setup.exe",
    "Amalgative-Sequence_0.6.4_x64_en-US.msi",
    "Amalgative-Sequence_0.6.4_aarch64.dmg",
    "Amalgative-Sequence_aarch64.app.tar.gz",
    "Amalgative-Sequence_0.6.4_amd64.AppImage.tar.gz",
  ]) assert.equal(uploadNameFor(n, "0.6.4"), n, n);
  // A name without THIS version is left alone rather than guessed at.
  assert.equal(uploadNameFor("Amalgative-Sequence_0.6.3_amd64.AppImage", "0.6.4"), "Amalgative-Sequence_0.6.3_amd64.AppImage");
  assert.equal(uploadNameFor("Amalgative-Sequence_amd64.AppImage", "0.6.4"), "Amalgative-Sequence_amd64.AppImage");
  // Exactly once, and only the delimited token: 0.6.4 inside 10.6.41 is not it.
  assert.equal(uploadNameFor("X_10.6.41_amd64.AppImage", "0.6.4"), "X_10.6.41_amd64.AppImage");
});

/**
 * ⚠ The bumps `release.mjs` actually offers, by their RESULT — the sweep of 2026-10-02 found
 * `major` and `minor` could move the number by two and nothing here noticed: every test above
 * drives `patch`, `rc`, `release` and `beta`, the bumps the channel defect was about.
 */
test("⚠ major and minor move the number by ONE and reset what is below it", () => {
  const plan = (v: Record<string, unknown>, bump: string) => planRelease(v, bump, ["v0.6.3-beta"], "2026-10-02");
  const v = { version: "0.6.3", channel: "beta" };
  assert.equal(plan(v, "major").next.version, "1.0.0");
  assert.equal(plan(v, "minor").next.version, "0.7.0");
  assert.equal(plan(v, "patch").next.version, "0.6.4", "the control: the bump every other test drives");
  assert.equal(plan(v, "minor").next.channel, "beta", "a number bump keeps the channel");
});

/**
 * ⛔ `first` cuts the CURRENT version unchanged — once, before any tag exists, and never on the
 * dev channel. Each refusal is the feature (the comment beside it in releasePlan.mjs says why),
 * and each needs its own fixture: with NO tags the first refusal must stay quiet, or `first` can
 * never succeed at all.
 */
test("⛔ first: allowed with no tag and a real channel; refused with a tag, and on dev", () => {
  const plan = (v: Record<string, unknown>, tags: string[]) => planRelease(v, "first", tags, "2026-10-02");
  const ok = plan({ version: "0.7.0", channel: "beta", releasedOn: "2026-08-18" }, []);
  assert.equal(ok.next.version, "0.7.0", "first cuts the version unchanged");
  assert.equal(ok.next.releasedOn, "2026-10-02", "…and stamps today");
  assert.throws(() => plan({ version: "0.7.0", channel: "dev" }, []), /cannot release the dev channel/);
  // ⚠ The tag list in the refusal: three are shown, and the ellipsis means MORE than three —
  // exactly three is the boundary, and it shows them all with nothing hidden.
  assert.throws(() => plan({ version: "0.7.0", channel: "beta" }, ["v1", "v2", "v3"]), (e: Error) => {
    assert.match(e.message, /3 release tag\(s\) already exist \(v1, v2, v3\)\./);
    return true;
  });
  assert.throws(() => plan({ version: "0.7.0", channel: "beta" }, ["v1", "v2", "v3", "v4"]), /\(v1, v2, v3, …\)\./);
});
