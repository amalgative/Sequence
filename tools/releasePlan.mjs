/* ─────────────────────────────────────────────────────────────────────────────
 * ⛔⛔ SEQUENCE'S OWN — FORKED from Redline's `main:tools/releasePlan.mjs` (last taken
 * 2026-09-14 at `89a438a5`: counter-less names, and the shipped-number/feed rule that lets
 * an RC and a release reach copies already installed). Decided 2026-10-13: Sequence owns this
 * file. It had already diverged — Sequence added the AppImage upload-name block (2026-10-02),
 * and Redline has since added ~287 lines Sequence does not take, among them an expiry refusal
 * that would refuse Sequence's open-source releases (no expiry from 0.6.4). Port a Redline fix
 * by hand when it applies; there is no byte-identity to keep.
 *
 * ⚠⚠ **SEQUENCE'S `version.json` STILL CARRIES `counter: 2`, AND THAT IS CORRECT.**
 * `0.5.0 B2` is published under that name — tag `v0.5.0-beta.2`, CHANGELOG heading
 * `## 0.5.0-beta.2 — 2026-08-27` — and `hasCounter` keeps the old shape for exactly
 * that reason: renaming the version the tree already describes would call a released
 * build unreleased. **The next bump drops the field**, and every version after it
 * reads `0.5.1 B` / `v0.5.1-beta`.
 *
 * ⚠ Sequence uses `releaseFacts`, `canonicalOf`, `displayOf` and now `localDate`.
 * The rest came from Redline's `release.mjs` and is unused here — carried from the time this
 * file was kept byte-identical to Redline's.
 * ───────────────────────────────────────────────────────────────────────────── */
/**
 * **What a release cuts — the version arithmetic and two refusals, as PURE
 * functions `release.mjs` calls and the test suite can drive.**
 *
 * `release.mjs` is a script that builds, commits and tags, so none of its logic
 * could be tested without cutting a release. The version switch was the part
 * most worth testing and the only part that could be lifted out cleanly, so it
 * lives here now. Imported by `release.mjs`; exercised by
 * `src/engine/testing/releasePlan.test.ts`.
 *
 * ## ⚠⚠ WHY `first` EXISTS — 2026-09-13
 *
 * `0.7.0 B1` was set in `version.json` and **never released**: no `v*` tag, a
 * CHANGELOG section headed *"0.7.0 B1 — unreleased"*, `releasedOn` a documented
 * placeholder, and an empty download directory. Every existing bump MOVES the
 * number — `beta` from `0.7.0-beta.1` gives `beta.2` — so there was no way to
 * publish the version the app, the CHANGELOG and every screenshot already
 * carry. The owner chose to release it as `0.7.0 B1`.
 *
 * ▶ `first` cuts the CURRENT version unchanged and stamps `releasedOn`.
 * ⚠⚠ It is refused the moment any `v*` tag exists: after the first release, a
 * "first" is a re-cut of a published version under a new date, which is exactly
 * what `release.mjs`'s *"a published version is never re-cut"* forbids.
 */

export const BUMPS = ["major", "minor", "patch", "beta", "rc", "release", "first"];

/*
 * ## ⚠⚠ THE TWO NAMES OF A VERSION — DEFINED ONCE, HERE
 *
 * `tools/version-sync.mjs` derived `canonical` and `display` inline, and this file
 * (lifted from `release.mjs`) carried a SECOND copy of `canonical` — which had
 * already drifted: it used `x.counter` raw while version-sync defaulted it to 1,
 * so a `version.json` without a counter would have been cut as
 * `0.7.0-beta.undefined`. Found 2026-09-13 when the owner asked for the changelog
 * heading to read `0.7.0 B1`, which needed the display rule in a THIRD place.
 * ▶ Both rules live here; version-sync and release.mjs import them.
 */
/*
 * ## ⚠⚠⚠ NO BETA COUNTER — owner's call, 2026-09-14, for all three apps
 *
 * Decided 2026-09-14: betas are numbered 0.5.0 B, then 0.5.1 B, with no B1/B2/B3
 * counter. Every beta that reaches testers is a PATCH bump (the updater compares
 * plain semver, so a B2 of the same version was never offered — see RELEASE.md),
 * and the counter left the names:
 *
 *   display  `0.7.1 B`,  `1.0.0 RC`,  `1.0.0 R`,  `0.7.0 D`
 *   tag      `v0.7.1-beta`, `v1.0.0-rc`, `v1.0.0`
 *
 * ⚠⚠ A `version.json` that still CARRIES a `counter` keeps the OLD shape — `0.7.0 B1`,
 * `0.7.0-beta.1`. That is not a compatibility shim to delete later: 0.7.0 B1 is
 * PUBLISHED under that name (tag `v0.7.0-beta.1`, `dl.amalgative.com/redline/
 * 0.7.0-beta.1/`, a CHANGELOG heading `## 0.7.0 B1`), and renaming the version the
 * tree already describes would call a released build unreleased. The next bump drops
 * the field, and every version after it has the new shape.
 * ⚠ This REVERSES the 2026-09-13 rule that a missing counter means counter 1.
 */
const hasCounter = (x) => x.counter !== undefined && x.counter !== null;

/** Sortable, for tags and package.json: `0.7.1-beta`, `1.0.0-rc`, `1.0.0`, `0.7.0-dev` (legacy: `0.7.0-beta.1`). */
export const canonicalOf = (x) =>
  x.channel === "release" ? x.version
  : x.channel === "dev" ? `${x.version}-dev`
  : `${x.version}-${x.channel}${hasCounter(x) ? `.${Number(x.counter)}` : ""}`;

/** What a human reads, and what the app shows: `0.7.1 B`, `1.0.0 RC`, `1.0.0 R`, `0.7.0 D` (legacy: `0.7.0 B1`). */
export const displayOf = (x) =>
  x.channel === "release" ? `${x.version} R`
  : x.channel === "dev" ? `${x.version} D`
  : `${x.version} ${x.channel === "rc" ? "RC" : "B"}${hasCounter(x) ? Number(x.counter) : ""}`;

/**
 * Today's date in the STUDIO'S zone (America/Los_Angeles), `YYYY-MM-DD` — owner's call,
 * 2026-09-14: the date is the local date where the build is made. Amalgative is Seattle
 * and Portland.
 *
 * ⚠⚠ It was `new Date().toISOString().slice(0, 10)`, which is UTC: a build or a
 * release made on a Pacific evening was stamped TOMORROW (measured by the Sequence
 * session, 17:13 -07:00 → "2026-09-15").
 * ⚠⚠⚠ THE FIRST FIX READ THE MACHINE'S OWN ZONE, AND THAT FIXED NOTHING THAT SHIPS.
 * This comment said *"A CI runner's local zone is UTC, so CI is unchanged"* as though
 * that were fine — but the INSTALLERS are built on runners (`tauri build` →
 * `beforeBuildCommand` → `npm run build` → version-sync), so every published build
 * kept the UTC date. Found by Draft in its own published files, relayed by Sequence.
 * ▶ So the zone is pinned, and a laptop, the Linux host and a runner agree.
 *
 * ⚠ The trade, taken knowingly: this now needs ICU time-zone data, which the old
 * getFullYear/getMonth/getDate deliberately avoided. `formatToParts`, never a formatted
 * string — the SHAPE of a locale's rendering is locale data too. And the zone is PROVED
 * once per process: a runtime without the data must throw, never quietly fall back to
 * UTC, which would restore the original bug on exactly the machine nobody looks at.
 */
export const STUDIO_TIME_ZONE = "America/Los_Angeles";
let studioZoneProved = false;
export function localDate(d = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: STUDIO_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
  const ymd = (x) => {
    const p = Object.fromEntries(fmt.formatToParts(x).map((q) => [q.type, q.value]));
    return `${p.year}-${p.month}-${p.day}`;
  };
  if (!studioZoneProved) {
    // 03:00 UTC on the 15th is the evening of the 14th in Los Angeles, PDT or PST alike.
    const probe = ymd(new Date("2026-09-15T03:00:00Z"));
    if (probe !== "2026-09-14") {
      throw new Error(`localDate: this runtime cannot place a date in ${STUDIO_TIME_ZONE} (probe gave ${JSON.stringify(probe)}, expected "2026-09-14") — it needs full ICU time-zone data.`);
    }
    studioZoneProved = true;
  }
  const out = ymd(d);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out)) throw new Error(`localDate: ${JSON.stringify(out)} is not YYYY-MM-DD`);
  return out;
}

/**
 * Does a build date fall BEFORE the release date it carries — by more than the one
 * calendar day two honest clocks can disagree by?
 *
 * ⚠⚠ Both are LOCAL dates now (`localDate`), stamped on DIFFERENT machines: `releasedOn`
 * where the release was cut, `builtOn` where it is built. Across zones they differ by up
 * to a day with both clocks right — a release cut at 18:00 Pacific on a UTC host is the
 * 15th, a Mac building it at 18:30 Pacific is still the 14th, and a strict `<` refused
 * that build blaming the clock. The Sequence session found the same half-change in its
 * clock-behind-HEAD guard (2026-09-14): a local date compared with a UTC one.
 * ▶ Compared as whole days, so a month or year boundary is not a string accident.
 */
export function buildPredatesRelease(builtOn, releasedOn) {
  const day = (s) => Date.parse(`${s}T00:00:00Z`) / 86_400_000;
  return day(builtOn) < day(releasedOn) - 1;
}

/**
 * The release a bump would cut. Throws an `Error` whose message is the refusal.
 *
 * @param {{version: string, channel: string, counter?: number, releasedOn?: string}} v  `version.json`
 * @param {string} bump  one of {@link BUMPS}
 * @param {string[]} releaseTags  existing `v*` tags
 * @param {string} today  `YYYY-MM-DD` — passed IN, never read off the clock here
 */
export function planRelease(v, bump, releaseTags, today) {
  if (!BUMPS.includes(bump)) throw new Error(`unknown bump "${bump}" — one of ${BUMPS.join(", ")}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error(`today must be YYYY-MM-DD, got ${JSON.stringify(today)}`);
  const [maj, min, pat] = v.version.split(".").map(Number);
  const next = { ...v };
  /*
   * ## ⚠⚠⚠ A CHANNEL CHANGE ON A SHIPPED NUMBER MOVES THE PATCH — owner, 2026-09-14
   *
   * Decided 2026-09-14 that it be solved then, not left as the problem RELEASE.md had
   * recorded as OPEN: the
   * updater compares the PLAIN number (MSI forbids a pre-release label, and the family
   * chose no custom comparator), so `1.0.0 B` → `1.0.0 RC` → `1.0.0 R` are three equal
   * versions and no installed copy is ever offered the RC or the release.
   * ▶ So `beta`, `rc` and `release` take the next patch whenever ANY tag already
   * carries this number — a copy of it may be installed. On an unshipped number
   * (a dev build, a fresh `minor` never tagged) they keep it, which is what lets a
   * version be cut as an RC or a release without skipping a number nobody has.
   * ⚠ The cost, accepted: 1.0 ships as `1.0.N`, not `1.0.0`, when its betas were 1.0.
   * ⚠ The other half is publish.mjs writing an rc/release into the LOWER channels'
   * feeds (`feedsFor`), or a beta install would never even look at the RC's manifest.
   */
  const numberShipped = releaseTags.some((t) => t.replace(/^v/, "").split("-")[0] === v.version);
  const channelVersion = numberShipped ? `${maj}.${min}.${pat + 1}` : v.version;

  switch (bump) {
    // ⚠ Every bump that moves the version DROPS `counter` — the new shape (see above).
    case "major":
      Object.assign(next, { version: `${maj + 1}.0.0` });
      delete next.counter;
      break;
    case "minor":
      Object.assign(next, { version: `${maj}.${min + 1}.0` });
      delete next.counter;
      break;
    case "patch":
      Object.assign(next, { version: `${maj}.${min}.${pat + 1}` });
      delete next.counter;
      break;
    case "beta":
      /* ⚠⚠ REFUSED since 2026-09-14 (owner): a beta is a PATCH bump. The old `beta`
         bump made B2 of the same version — a build the updater never offers, because
         it compares plain semver — and the counter is gone from the names. */
      if (v.channel === "beta") {
        throw new Error(`"beta" no longer makes another build of ${v.version} — every beta is a new patch now. Use "patch" (→ ${maj}.${min}.${pat + 1} B).`);
      }
      Object.assign(next, { version: channelVersion, channel: "beta" });
      delete next.counter;
      break;
    case "rc":
      if (v.channel === "rc") {
        throw new Error(`"rc" no longer makes another candidate of ${v.version} — use "patch" for the next one.`);
      }
      Object.assign(next, { version: channelVersion, channel: "rc" });
      delete next.counter;
      break;
    case "release":
      Object.assign(next, { version: channelVersion, channel: "release" });
      delete next.counter;
      break;
    case "first":
      /* ⚠⚠ The refusal IS the feature. With a tag present this would re-cut a
         published version under a new releasedOn — restarting its expiry clock
         for builds testers already hold. */
      if (releaseTags.length > 0) {
        throw new Error(
          `"first" cuts the current version unchanged, and ${releaseTags.length} release tag(s) already exist ` +
            `(${releaseTags.slice(0, 3).join(", ")}${releaseTags.length > 3 ? ", …" : ""}). ` +
            "After the first release, bump instead — a published version is never re-cut.",
        );
      }
      if (v.channel === "dev") throw new Error(`"first" cannot release the dev channel — set a beta/rc/release channel first`);
      break;
  }
  // ⚠ TODAY, always. This starts the beta expiry clock and gates update
  // entitlement; a carried-over date silently shortens the window testers get.
  next.releasedOn = today;
  return { next, from: canonicalOf(v), to: canonicalOf(next), toDisplay: displayOf(next) };
}

/**
 * The update FEEDS a published build is written into — its own channel and every
 * LESS stable one. Owner, 2026-09-14 (the second half of the shipped-number rule above).
 *
 * ⚠⚠ Each build polls ONE feed, compiled in: `<product>/<its channel>/<target>.json`
 * (version-sync writes the endpoint from `version.json`). Written only into its own
 * feed, an RC is invisible to every beta install and a release to every beta and RC
 * install — testers would sit on an expiring beta while the release existed.
 * ▶ So a release reaches beta, rc and release feeds; an rc reaches beta and rc; a beta
 * only beta. A MORE stable install is never offered a less stable build.
 * ⚠ dev is its own feed only. ⚠ Not guarded: publishing an OLDER line into a feed that
 * holds a newer version. The updater only offers a HIGHER number, so installs already
 * past it are untouched — but an install below both would be offered the older one.
 * Cut releases in ladder order.
 */
/**
 * **The pattern, as Apache reads it, that names an UPDATE FEED file** —
 * `<product>/<channel>/<target>-<arch>.json` (`linux-x86_64.json`, `darwin-aarch64.json`).
 * One string, used in `.htaccess` and tested against every target `publish.mjs` writes.
 */
export const FEED_FILE_PATTERN = String.raw`^(linux|windows|darwin)-[A-Za-z0-9_]+\.json$`;

/**
 * `<product>/.htaccess` on dl.amalgative.com.
 *
 * ⚠ `latest.json` is read by amalgative.com's download buttons from another origin, so it
 * needs CORS, and it changes every release, so it is not cached.
 *
 * ⛔⛔ **THE UPDATE FEEDS CHANGE EVERY RELEASE TOO, AND UNTIL 2026-10-01 THEY WERE SERVED
 * `Cache-Control: max-age=172800`** — the host's default for `.json`, two days. Only
 * `latest.json` was exempted. Found the day Sequence 0.6.3 and Draft 0.6.5 went out, when the
 * owner's installed copy still reported the old version: measured on all nine feeds of all
 * three products. Tauri's own updater keeps no HTTP cache, so this was not proved to be the
 * cause — but any caching layer between a tester and the server could serve a feed that is
 * two days stale, on the one file whose whole job is to say "there is something newer".
 * ⚠ The installers stay cacheable on purpose: a version path is immutable.
 * ⚠ REWRITTEN every release, so a fix made on the server alone is undone by the next publish —
 * the server files were corrected by hand the same day, and this is what keeps them so.
 */
export function dlHtaccess() {
  return [
    "# Written by tools/publish.mjs. The download buttons on amalgative.com read latest.json",
    "# from another origin, so it needs CORS; and it changes every release, so it is not cached.",
    "<IfModule mod_headers.c>",
    '  <Files "latest.json">',
    '    Header set Access-Control-Allow-Origin "https://amalgative.com"',
    '    Header set Cache-Control "no-cache"',
    "  </Files>",
    "  # The update feeds (<channel>/<target>-<arch>.json) change every release too. The host's",
    "  # default marked them cacheable for two days (max-age=172800), found 2026-10-01.",
    `  <FilesMatch "${FEED_FILE_PATTERN}">`,
    '    Header set Cache-Control "no-cache"',
    "  </FilesMatch>",
    "</IfModule>",
    "",
  ].join("\n");
}

/**
 * **The AppImage's name ON THE SERVER carries no version** — decided 2026-10-01/02.
 * `Amalgative-Sequence_0.6.4_amd64.AppImage` is uploaded as `Amalgative-Sequence_amd64.AppImage`.
 *
 * ⚠ Why: the updater replaces an AppImage IN PLACE and keeps the name the tester downloaded, so a
 * file named `…_0.6.2_amd64.AppImage` came to hold 0.6.3. Only the AppImage — `.deb`, `.rpm`, the
 * Windows installers and the dmg are not updated in place and keep their versions.
 * ⚠ The UPLOAD KEY changes and the built file does not (the owner's ruling, Draft PM's proposal):
 * every local guard that reads the version from a bundle's name keeps working, and the key stays
 * unique because it sits under `<product>/<version>/`.
 * ⚠ Safe for the updater, measured 2026-10-02: Tauri verifies the BYTES against the feed's
 * `signature` string (`minisign` `verify(data, sig)`); the `.sig`'s trusted comment still names the
 * original file and is not compared with anything. The published 0.6.3 AppImage, copied under the
 * version-less name, verified against the live feed; one flipped byte did not.
 * ⚠ Exactly `_<version>_` is removed, once — a name without it (an earlier build, a different
 * product) is returned unchanged rather than guessed at.
 */
export function uploadNameFor(name, version) {
  if (!/\.AppImage$/.test(name)) return name;
  return name.replace(`_${version}_`, "_");
}

/** The updater endpoint with its CHANNEL segment set — GitHub Releases `updates-<channel>` (or legacy `dl.amalgative.com/<product>/<channel>`). Anything else is returned unchanged. */
export function endpointForChannel(endpoint, channel) {
  const gh = /^(https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/updates-)[^/]+(\/\{\{target\}\}-\{\{arch\}\}\.json)$/;
  if (gh.test(endpoint)) return endpoint.replace(gh, `$1${channel}$2`);
  return endpoint.replace(/^(https:\/\/[^/]+\/[^/]+\/)[^/]+(\/\{\{target\}\}-\{\{arch\}\}\.json)$/, `$1${channel}$2`);
}

export function feedsFor(channel) {
  const ORDER = ["beta", "rc", "release"];
  const i = ORDER.indexOf(channel);
  return i < 0 ? [channel] : ORDER.slice(0, i + 1);
}

/**
 * The marker a DRAFTED changelog carries until a person has edited it.
 *
 * ⚠⚠ A drafted `## Unreleased` has real sentences in it, so `release.mjs`'s
 * "notes must not be empty" gate would PASS on it — an unreviewed draft would
 * ship as the release notes with nothing saying so. The draft carries this
 * line; the release refuses while it is there; the person editing it deletes it.
 */
export const DRAFT_MARKER = "DRAFT — NOT REVIEWED";

/** Does a changelog's `## Unreleased` section still carry the draft marker? */
export function unreleasedIsDraft(changelog) {
  const unreleased = changelog.split(/^## Unreleased\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  return unreleased.includes(DRAFT_MARKER);
}

/**
 * ## ⚠⚠⚠ THE FILES A RELEASE WRITES — AND ONLY THESE ARE COMMITTED
 *
 * `release.mjs` committed with `git add -A`. `CLAUDE.md` forbids that in this
 * working tree, because one `git add -A` swallowed another session's in-flight
 * file into an unrelated commit. Step 1 refuses a dirty tree, but the steps
 * after it run the whole test suite and a surface census for MINUTES before the
 * commit, and anything written in that window would have become part of a
 * tagged release. Found 2026-09-13 while preparing the first public beta.
 *
 * Measured against every writer the release runs, not guessed:
 *   step 5  `npm run surface`        → surface.json
 *   step 7  release.mjs              → version.json, CHANGELOG.md
 *   step 7  tools/version-sync.mjs   → package.json, src-tauri/tauri.conf.json,
 *                                      src-tauri/Cargo.toml, src/version.ts,
 *                                      .devenv/viewport.env (only if it exists)
 * ⚠ If a release step gains a writer, add its file here — or the release will
 * refuse to commit it, which is the safe direction to be wrong in.
 */
export const RELEASE_WRITES = [
  "version.json",
  "CHANGELOG.md",
  "surface.json",
  "package.json",
  "src-tauri/tauri.conf.json",
  "src-tauri/Cargo.toml",
  "src/version.ts",
  ".devenv/viewport.env",
];

/**
 * Paths changed in a `git status --porcelain -z` output.
 *
 * ⚠ `-z`, not plain porcelain: plain porcelain QUOTES a path containing a space,
 * and this checkout's own path has one. NUL-separated entries are `XY path`; a
 * rename or copy (`R`/`C` in X) is followed by one more entry, the ORIGINAL path,
 * and both count as changed.
 */
export function porcelainPaths(statusZ) {
  const parts = statusZ.split("\0");
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    out.push(entry.slice(3));
    if (xy[0] === "R" || xy[0] === "C") {
      if (parts[i + 1]) out.push(parts[i + 1]);
      i++;
    }
  }
  return out;
}

/**
 * What to stage for the release commit, and what must stop it.
 * `unexpected` non-empty means REFUSE: something the release did not write changed
 * while it ran.
 */
export function releaseStaging(statusZ, allowed = RELEASE_WRITES) {
  const changed = [...new Set(porcelainPaths(statusZ))];
  return {
    stage: changed.filter((p) => allowed.includes(p)),
    unexpected: changed.filter((p) => !allowed.includes(p)),
  };
}

/**
 * ## ⚠⚠⚠ A RELEASE REFUSES MISSING FIXTURES — BECAUSE THE SUITE NO LONGER DOES
 *
 * Until 2026-09-14, eighteen redaction tests FAILED with ENOENT wherever
 * `BB_textpad`/`BB_dashes`/`BB_image` were absent, and `release.mjs` refuses a
 * failing suite — so a machine without the fixtures could not cut a release.
 * **That enforcement was an accident**, and it went away the day those tests were
 * made to skip properly (for CI). A skipped test and a passing one are the same
 * exit code, so `npm test` alone would now let a release through with the
 * redaction interop tests never having run.
 * ▶ So the release asks the fixture registry directly (`FIXTURES` in
 * `src/engine/testing/fixtures.ts`, read through a subprocess — this file runs
 * under bare node and cannot import TypeScript) and refuses on any absence.
 *
 * @param {string[]} missing  paths `missingFixtures()` reported
 * @param {string} fixtureDir the directory they were looked for in
 * @returns {string | null}   the refusal, or null when every fixture is present
 */
export function missingFixturesRefusal(missing, fixtureDir) {
  if (!Array.isArray(missing)) throw new Error("missingFixturesRefusal: expected the list missingFixtures() printed");
  if (missing.length === 0) return null;
  const shown = missing.slice(0, 8).map((m) => `    ${m}`).join("\n");
  const more = missing.length > 8 ? `\n    … and ${missing.length - 8} more` : "";
  return (
    `${missing.length} registered fixture(s) are absent from ${fixtureDir}/ — the tests that read them SKIP, ` +
    `and a skip passes npm test:\n${shown}${more}\n` +
    "  Put them there, or set AMED_FIXTURES to a directory that has them. There is no override."
  );
}

/**
 * ## Is this version released, and when was this binary built?
 *
 * Owner's call, 2026-09-14. `VERSION.full` read `0.7.0 B1 (012cae9+, 2026-08-18)`,
 * and 2026-08-18 was `releasedOn`'s PLACEHOLDER: nothing was released that day,
 * and 0.7.0 B1 has never been released at all. A bug report quoting it pointed at
 * a date that means nothing.
 *
 * ⚠⚠ **ONE MECHANISM FOR THE FAMILY (2026-09-14).** Redline first answered this with
 * `aboutDate`, a STRING. The licence module then gained `BuildInfo.builtOn` and
 * `isReleased` (amalgative-support 1b2710a) and renders "Built"/"Released" itself —
 * two mechanisms for one fact, which the Sequence session caught. The owner ruled
 * that each app syncs the module; this returns the module's two FACTS, and
 * `VERSION.full`'s date is derived from the same two, so About and a bug report
 * cannot disagree.
 *
 * ⚠⚠ "Released" is read from `CHANGELOG.md`, NOT from a git tag. `release.mjs`
 * writes the heading `## <display> — <releasedOn>` IN the release commit, so the
 * answer travels with the tree — and CI checks out a shallow clone with no tags,
 * where a tag lookup would call every release build "unreleased".
 * ⚠⚠ The heading may name the version as DISPLAY or CANONICAL (`0.5.0 B2` or
 * `0.5.0-beta.2`): Sequence's released heading is canonical, and a display-only
 * match read it as unreleased — found by the Sequence session. A heading whose date
 * is the literal word `unreleased` is a DIFFERENT fact from no heading, so it is
 * reported as such rather than falling out of a failed match.
 * ⚠ Display only. `releasedOn` still starts the beta expiry clock either way.
 *
 * @param {string} changelog  CHANGELOG.md's text
 * @param {{version: string, channel: string, counter?: number, releasedOn: string}} v  version.json
 * @param {string} today  YYYY-MM-DD, passed in — the BUILD date
 * @returns {{isReleased: boolean, builtOn: string, heading: "released" | "marked-unreleased" | "none", dateText: string}}
 */
export function releaseFacts(changelog, v, today) {
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const names = `(?:${esc(displayOf(v))}|${esc(canonicalOf(v))})`;
  const lines = [...changelog.matchAll(new RegExp(`^## ${names} — (\\S+)\\s*$`, "gm"))].map((m) => m[1]);
  const isReleased = lines.includes(v.releasedOn);
  const heading = isReleased ? "released" : lines.some((d) => /^unreleased$/i.test(d)) ? "marked-unreleased" : "none";
  return { isReleased, builtOn: today, heading, dateText: isReleased ? v.releasedOn : `built ${today}` };
}

/**
 * ## The updater key a release will ship — refused unless it is Redline's own
 *
 * ⚠⚠ Every build trusts exactly ONE public key, baked in at build time. Draft shipped
 * builds trusting a DEVELOPMENT key whose private half was never backed up
 * (fingerprint `a9844c6847878b4a`) and had to pull them from dl.amalgative.com
 * (2026-09-14). Redline's key was generated by `tools/setup-signing-key.sh` the same
 * day; owner's call: Redline has its OWN key, never Draft's.
 *
 * The fingerprint is `sha256(pubkey string).hex.slice(0, 16)` — Draft's convention.
 *
 * @param {{bundle?: {createUpdaterArtifacts?: unknown}, plugins?: {updater?: {pubkey?: string, endpoints?: string[]}}}} conf  tauri.conf.json
 * @param {(s: string) => string} fingerprint
 * @returns {string | null}  why the release is refused, or null
 */
export const FOREIGN_UPDATER_KEYS = {
  a9844c6847878b4a: "Draft's DEVELOPMENT key (its private half was never backed up)",
  "769e6e556f428029": "Draft's release key — Redline signs with its own",
};
export function updaterKeyRefusal(conf, fingerprint) {
  const pk = conf?.plugins?.updater?.pubkey ?? "";
  if (!pk) return "tauri.conf.json has no plugins.updater.pubkey — run tools/setup-signing-key.sh";
  const fp = fingerprint(pk);
  if (fp in FOREIGN_UPDATER_KEYS) return `the updater pubkey is ${FOREIGN_UPDATER_KEYS[fp]} (fingerprint ${fp})`;
  if (conf?.bundle?.createUpdaterArtifacts !== true) {
    return "bundle.createUpdaterArtifacts is not true — the build would not sign, and installed copies could never update to it";
  }
  if (!(conf?.plugins?.updater?.endpoints ?? []).length) return "plugins.updater.endpoints is empty — installed builds would have nowhere to look";
  return null;
}

/**
 * ## Where a release tag is pushed — only ever to the PUBLIC repository
 *
 * ⛔⛔ **Decided 2026-10-10: from the open release on, builds and releases come FROM the public
 * repository**, and its commits are authored `Amalgative <support@amalgative.com>`. Its
 * `.github/workflows/release.yml`, run by hand with the tag, builds that tag and uploads to
 * dl.amalgative.com — so the tag it builds must be the public repository's own, and
 * `git push origin v<tag>` from a checkout whose `origin` is any other repository releases from
 * there, the opposite of the ruling.
 * ⚠ Since 2026-10-20 a tag push starts no workflow anywhere (`release.yml` is manual-only); this
 * advice is about where the release's tag lives, not about what the push sets off.
 *
 * ▶ So the push instruction `release.mjs` prints at the end is DERIVED from this checkout's own
 * `origin` push URL, compared with `PUBLIC_REPO`, rather than written in. Only `origin` counts: a
 * second remote pointing at the public repository is NOT offered as a push target, because a
 * working checkout's history is not the public one (the public repository is a clean snapshot)
 * and pushing it there would publish every internal commit.
 *
 * ⚠ `PUBLIC_REPO` is the address `src/licensing/eula.ts` carries as `EULA.publicRepo` (the Help
 * menu's issue link). That file is vendored, so this is a copy — and
 * `src/releasePushAdvice.test.ts` fails the moment the two differ.
 */
export const PUBLIC_REPO = "https://github.com/amalgative/Sequence";
/** Who a public commit is authored by (the ruling of 2026-10-10). */
export const PUBLIC_AUTHOR = "Amalgative <support@amalgative.com>";

/**
 * `owner/repo` of a GitHub remote URL, lower-cased (GitHub names are case-insensitive), or null
 * for anything that is not a github.com repository. Takes the https, `ssh://` and scp-like forms.
 * @param {string | null | undefined} url
 */
export function githubRepoOf(url) {
  const m = /^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(
    String(url ?? "").trim(),
  );
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

/**
 * What `release.mjs` tells the person cutting `tag` to do about pushing it.
 * @param {string | null} originPushUrl  `git remote get-url --push origin`, or null when there is none
 * @param {string} tag                   e.g. `v0.6.4`
 * @param {string} headAuthor            `git log -1 --format='%an <%ae>'` — the release commit's author
 * @returns {{ ok: boolean, lines: string[] }}  `ok` only when pushing from here is what the ruling asks
 */
export function releasePushAdvice(originPushUrl, tag, headAuthor, publicRepo = PUBLIC_REPO) {
  const isPublic = originPushUrl != null && githubRepoOf(originPushUrl) === githubRepoOf(publicRepo);
  if (!isPublic) {
    return {
      ok: false,
      lines: [
        `⛔ do NOT push ${tag} from this checkout: its origin is ${originPushUrl || "(none)"}, not ${publicRepo}.`,
        "  Releases are built and published FROM the public repository (decided 2026-10-10): its",
        "  release workflow, run by hand with the tag, builds the tag that repository holds.",
        `  Bring the release into a checkout of ${publicRepo} and cut and push it there.`,
      ],
    };
  }
  if (headAuthor !== PUBLIC_AUTHOR) {
    return {
      ok: false,
      lines: [
        `⛔ do NOT push ${tag} yet: the release commit is authored "${headAuthor}", and a public commit is`,
        `  authored "${PUBLIC_AUTHOR}". Set that for this repository only (git config user.name and`,
        "  user.email, never --global), then re-cut the release.",
      ],
    };
  }
  return { ok: true, lines: [`git push origin HEAD && git push origin ${tag}`] };
}
