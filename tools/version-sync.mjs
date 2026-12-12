#!/usr/bin/env node
/**
 * version-sync - one source of truth for what build this is.
 *
 * `version.json` is authoritative. Everything else is GENERATED from it:
 *
 *   package.json          version  -> full canonical  ("0.5.0-beta.1")
 *   src-tauri/tauri.conf.json      -> numeric only    ("0.5.0")
 *   src-tauri/Cargo.toml           -> numeric only    ("0.5.0")
 *   src/version.ts                 -> the constant the app reads
 *
 * WHY the bundle version is numeric-only: Windows MSI ProductVersion takes
 * numeric fields only and macOS CFBundleShortVersionString is happiest that way.
 * Tauri's config schema does not reject a prerelease string - the BUNDLER is
 * where it would fail, which is the worst moment to find out. The channel and
 * counter live in version.ts instead; the app knows it is beta 1, the installer
 * does not need to.
 *
 * WHY `releasedOn` is load-bearing: it is the day this version was released, and
 * the start screen, About and the update manifest's `pub_date` all say so. The
 * paid plan this note was written for gated update entitlement on a build's RELEASE
 * DATE (`entitledToVersion`), and until 0.6.4 the date also started the 120-day
 * beta expiry clock. Sequence is open source from 0.6.4 (Apache-2.0, decided
 * 2026-10-10): nothing is entitled and nothing expires. A wrong date is still a
 * false statement on every one of those surfaces, so the checks below still refuse it.
 *
 * Usage:  node tools/version-sync.mjs [--check]
 * Exit:   0 in sync (or written) | 1 drifted (--check) or malformed input
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { canonicalOf, displayOf, releaseFacts, localDate, endpointForChannel, buildPredatesRelease } from "./releasePlan.mjs";

const CHECK = process.argv.includes("--check");
const SRC = "version.json";

/**
 * Was the tree this build came from dirty?
 *
 * ⚠⚠ **THE ONLY REASON THIS IS A NAMED FUNCTION IS THAT IT COULD NOT BE TESTED
 * INLINE.** `dirty` is written into `version.ts` for BUG REPORTS — a trailing
 * `+` on the commit is the only signal that a build was not clean — and
 * `--check`'s `stable()` deliberately STRIPS `dirty` before comparing, because a
 * gate that went red on every dirty working tree would get switched off. So the
 * value was computed on every run and verified nowhere: invert the comparison
 * and every build reports the opposite of the truth about its own provenance,
 * with the whole suite and every gate still green.
 *
 * ⚠ `git status --porcelain` prints NOTHING for a clean tree, so emptiness is
 * the whole test. The caller passes `""` as `execSync`'s fallback, which means a
 * git failure reads as clean — deliberately: a build outside a checkout is not
 * a dirty build, and claiming it was would put a false `+` in a bug report.
 *
 * Ruled 2026-09-10 (mutation record `tools/version-sync.mjs`).
 */
export const isDirty = (porcelain) => porcelain !== "";

/**
 * ⚠ Run the CLI only when this file IS the program — the idiom
 * `mutation-sweep.mjs` and `shared-ui-index.mjs` already use, so `isDirty` can
 * be imported and tested without the module writing four files on import.
 *
 * ⛔ The hazard this introduces is named in `tools/gateLiveness.test.ts`: invert an
 * entry guard and the gate produces NO OUTPUT and exits 0, which `npm test`'s
 * `&&` chain cannot tell from a pass. That file asserts this gate SPEAKS, so the
 * guard is watched rather than merely added.
 *
 * ⛔⛔ **LINES 81-110 ARE THE BODY OF A TEMPLATE LITERAL AND CARRY NO CODE
 * INDENTATION.** Indenting them into this function would have added two spaces
 * to every line of the `src/version.ts` this tool GENERATES — measured: it made
 * `--check` report drift against the committed file. They are left flush.
 */
/*
 * ⚠⚠ THE PINNED-ZONE BUILD DATE NOW LIVES UPSTREAM. Sequence carried its own `releaseDay` and
 * `buildPredatesRelease` for a few hours because `releasePlan.mjs` is vendored byte-identical and
 * Redline had not pushed theirs. Both landed at 89a438a5 / 3765a3ad under the names deliberately
 * matched here, so the local copies are gone and these are imports — one definition for all three
 * applications, which is the whole point of the vendored file.
 *
 * ⚠ `localDate` is no longer the builder's clock: upstream it now formats in
 * `STUDIO_TIME_ZONE` and refuses to run on a node that cannot apply the zone. The three attempts
 * that got there (UTC -> builder-local -> pinned) are recorded on the function itself.
 */

/**
 * HEAD's commit day when the clock is behind it, `""` when it is not — a PURE function of
 * `today` and an absolute instant, so it can be tested at a fixed hour instead of at whatever
 * o'clock the suite happens to run.
 *
 * ## ⛔⛔ WHY IT IS ITS OWN FUNCTION: THE TWO SIDES MUST BE THE SAME CALENDAR
 *
 * This was `Date.parse(`${today}T23:59:59Z`) < headMs` — `today` in one calendar compared against
 * a UTC INSTANT. The moment `today` stopped being UTC, the two sides disagreed for seven hours a
 * day: HEAD committed at 17:43 -07:00 is 09-15 in UTC, so an ordinary evening build was told its
 * clock was "BEHIND its own source" and exited 1. Every evening. On a UTC runner, never.
 * ▶ `%ct` is an absolute instant; render it with the SAME `localDate` that produced `today`.
 *
 * ⚠ A `function`, not a `const` arrow: `main()` is invoked ABOVE this line and a const in the
 * temporal dead zone throws `Cannot access before initialization` — which is how this was found.
 *
 * @param {string} today  `YYYY-MM-DD` from {@link localDate}
 * @param {number} headMs  HEAD's commit time in ms, or 0 when there is no git
 */
export function clockBehindHead(today, headMs) {
  if (!(headMs > 0)) return "";
  const headDay = localDate(new Date(headMs));
  return today < headDay ? headDay : "";
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main();

/**
 * HEAD's commit day when the clock is behind it, `""` when it is not — a PURE function of
 * `today` and an absolute instant, so it can be tested at a fixed hour instead of at whatever
 * o'clock the suite happens to run.
 *
 * ## ⛔⛔ WHY IT IS ITS OWN FUNCTION: THE TWO SIDES MUST BE THE SAME CALENDAR
 *
 * This was `Date.parse(`${today}T23:59:59Z`) < headMs` — `today` in the BUILDER'S calendar
 * compared against a UTC instant. The moment `today` stopped being UTC (2026-09-14, so that a
 * Pacific evening build stopped being stamped tomorrow), the two sides disagreed for seven hours
 * a day: HEAD committed at 17:43 -07:00 is 09-15 in UTC, so an ordinary evening build was told
 * its clock was "BEHIND its own source" and exited 1. Every evening. On a UTC runner, never.
 * ▶ `%ct` is an absolute instant; render it with the SAME `localDate` that produced `today`.
 *
 * @param {string} today  `YYYY-MM-DD` from {@link localDate}
 * @param {number} headMs  HEAD's commit time in ms, or 0 when there is no git
 */
function main() {
  if (!existsSync(SRC)) {
    console.error(`version-sync: no ${SRC} in ${process.cwd()}`);
    process.exit(1);
  }
  const v = JSON.parse(readFileSync(SRC, "utf8"));

  /* -- validate ------------------------------------------------------------- */
  const CHANNELS = ["dev", "beta", "rc", "release"];
  const problems = [];
  if (!/^\d+\.\d+\.\d+$/.test(v.version ?? "")) problems.push(`version must be X.Y.Z, got ${JSON.stringify(v.version)}`);
  if (!CHANNELS.includes(v.channel)) problems.push(`channel must be one of ${CHANNELS.join(" | ")}, got ${JSON.stringify(v.channel)}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.releasedOn ?? "")) problems.push(`releasedOn must be YYYY-MM-DD, got ${JSON.stringify(v.releasedOn)}`);
  const releasedOnMs = Date.parse(`${v.releasedOn}T00:00:00Z`);
  if (Number.isNaN(releasedOnMs)) problems.push(`releasedOn is not a real date: ${v.releasedOn}`);
  /*
   * ## ⛔⛔ SEQUENCE'S BUILDS DO NOT EXPIRE — AND A KEY THAT SAYS THEY DO IS REFUSED, NOT IGNORED
   *
   * Decided 2026-10-10: Sequence 0.6.4 is the open-source release, and at start-up nothing at
   * all — no agreement screen, no beta expiry. The licence module stopped running the kill
   * switch for an open product (amalgative-support `licence/spec.md` §6.5–6.7), so `expiryDays`
   * and `betaWave` were deleted from `version.json`, and `EXPIRES_AT_MS` from the generated
   * `version.ts`, in the same change.
   *
   * ⚠⚠ **Refused rather than silently dropped.** This tool spent three fixes making a WRONG expiry
   * loud (`1e999`, an absent key read as `null`, Draft's unusable Intl). The failure left now is
   * the mirror: somebody restores `"expiryDays": 120` from an old branch or a sibling's template,
   * believing builds expire, and nothing does — a statement in the authoritative file that no code
   * honours. Noise is the right direction for that, so either key stops the stamp by name.
   * ▶ `tools/releasePlan.mjs` (vendored from Redline) reads neither; Redline's newer copy exports an
   * `expiryRefusal` that refuses a beta WITHOUT `expiryDays` — Sequence must not call it.
   */
  for (const key of ["expiryDays", "betaWave"]) {
    if (Object.prototype.hasOwnProperty.call(v, key)) {
      problems.push(
        `version.json has ${key}, but Sequence's builds do not expire (open source from 0.6.4, decided 2026-10-10) — delete the key; nothing reads it`,
      );
    }
  }
  /*
   * ## ⛔⛔ THE FUTURE GUARD IS GONE — IT WAS THE PREDATE GUARD, ON A DIFFERENT CLOCK
   *
   * This line read `releasedOnMs > Date.now() + 86_400_000` and refused a
   * `releasedOn` the clock had not reached. Below, `buildPredatesRelease(builtOn,
   * releasedOn)` refuses a build dated before the release it claims — and since
   * `builtOn` is ALWAYS `localDate()`, those are one condition measured twice.
   *
   * ⚠⚠ **Twice on clocks that disagree for seven hours a night.** This one parsed a
   * date as UTC midnight and compared it to a real instant; the other compares two
   * LOCAL date strings. Measured 2026-09-15 at 17:46 -0700, when UTC has already
   * rolled: at `releasedOn` +2 local days the predate guard fired and this one did
   * not. ▶ **A refusal whose wording changes with the time of night is one nobody
   * can search a log for**, and two rules that shadow each other mean the message
   * you get depends on which batch ran first.
   *
   * ▶ ONE RULE, and the one kept compares like with like: two local date strings,
   * so its answer does not move between 17:00 and midnight. `versioning.md` §7 is
   * cited in the surviving message instead of here.
   */
  if (problems.length) {
    console.error(`version-sync: ${SRC} is malformed\n  - ${problems.join("\n  - ")}`);
    process.exit(1);
  }

  /* -- derive --------------------------------------------------------------- */
  /*
   * ⚠ `null` when there is no counter, NOT a defaulted 1. Under the counter-less scheme an absent
   * `counter` means the version HAS no counter — `0.5.2 B`, not "beta build 1 of 0.5.2" — and
   * `?? 1` made the generated file assert a build number that does not exist.
   *
   * ⚠⚠ Contrast `expiryDays` above, where the identical `?? "null"` shape is a DEFECT and is now
   * refused: there, absent and null are different decisions and rendering them alike hid a beta
   * that never expires. Here they are genuinely the same fact. The difference is not the syntax —
   * it is whether the missing value means something. Nothing reads `VERSION.counter`, so this is
   * a correctness fix to a statement the file makes, not a behaviour change.
   */
  const counter = v.counter ?? null;
  /**
   * ⚠⚠ **IMPORTED, NOT WRITTEN HERE — AND THIS IS A DELETION, NOT AN ADDITION.**
   * Both rules used to be spelled out inline in this file, a second copy of what
   * `releasePlan.mjs` already defines and what `release.mjs` and the CHANGELOG
   * heading all have to agree with. Redline's copy of that module says so in its
   * own header: *"Both rules live here; version-sync and release.mjs import them."*
   * ⚠ `releaseFacts` matches the CHANGELOG heading on EITHER name, so a second
   * copy of the naming rule here would be one of the two things it compares —
   * which is the shape where a drift cannot be detected by the comparison itself.
   * ✅ Proven byte-identical across the swap: the pristine tool and this one run in
   * two scratch copies, all four generated artefacts diffed.
   */
  const canonical = canonicalOf(v);
  const display = displayOf(v);

  const git = (cmd, fallback) => {
    try {
      return execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
      return fallback;
    }
  };
  const commit = git("git rev-parse --short HEAD", "unknown");
  const dirty = isDirty(git("git status --porcelain", ""));

  /**
   * §The build date, and whether `releasedOn` describes a real release.
   *
   * ⚠⚠ **`releasedOn` IS A PLACEHOLDER UNTIL A RELEASE ACTUALLY CUTS**, and labelling it
   * "Released" dates a build to a day it did not exist. Draft shipped four weeks of builds
   * that way, under a heading that said Released — and the same placeholder started the beta
   * expiry clock (Draft's, and Sequence's before 0.6.4), so a tester was told 120 days and got 93.
   *
   * ⚠ `releaseFacts` reads the CHANGELOG heading rather than a git tag, because a CI clone is
   * SHALLOW and a tag lookup answers "unreleased" for every released build built in CI —
   * wrong in the direction nobody would notice. It matches the version as DISPLAY **or**
   * CANONICAL: this repo's released heading is `## 0.5.0-beta.2 — 2026-08-27`, canonical, and
   * a display-only rule read it as unreleased.
   *
   * ⛔⛔ **CHANGELOG.md IS NOW A cwd-RELATIVE INPUT AND THE TEST HARNESSES LIST THEM.**
   * `versionSyncAlarm.test.ts` and `versionSyncDirtyFlag.test.ts` copy the inputs into a
   * scratch directory; one missing file makes every case there fail for the wrong reason.
   */
  const problems2 = [];
  const changelog = existsSync("CHANGELOG.md") ? readFileSync("CHANGELOG.md", "utf8") : "";
  /*
   * ⚠⚠ `localDate`, which formats in the STUDIO'S zone — not `toISOString().slice(0, 10)`, and
   * not the builder's clock either. Its docblock in `releasePlan.mjs` records why both of those
   * were wrong about the machine that actually stamps a shipped installer.
   */
  const today = localDate();
  const facts = releaseFacts(changelog, v, today);

  /**
   * ⛔⛔ **THE CLOCK IS NOT A TRUSTWORTHY INSTRUMENT AND THIS REPO MEASURED IT.** On 2026-09-14
   * a session's clock read 2026-09-10 for part of its run: `date` and `node` both said 09-10
   * while the harness, a sibling repository's commits and an unrelated session's arithmetic
   * all said 09-14. Git stamped every commit of that session four days early.
   *
   * ⚠⚠ **THE FIRST GUARD HAS A BLIND SPOT, AND IT IS NAMED RATHER THAN LEFT TO BE FOUND.**
   * A clock that is uniformly wrong also stamps HEAD, so `today` and HEAD's commit date agree
   * and this passes — which is EXACTLY the case that happened. It catches the other one: pull
   * newer commits, then build on a machine whose clock is behind. Keep it, do not trust it.
   * ▶▶ **No purely local check can catch a uniform skew**; the reference has to come from
   * outside the machine. The second guard is the one that bites hardest in practice.
   */
  /*
   * ⚠⚠ BOTH SIDES ARE THE SAME CALENDAR, AND THAT COST AN EVENING TO FIND. This compared
   * `today` (now LOCAL) against a UTC instant, and the mismatch refused every build made
   * after ~17:00 Pacific: HEAD committed 2026-09-14T17:43-07:00 is 09-15 in UTC, so a
   * perfectly ordinary build was told its clock was "BEHIND its own source" and exited 1.
   * ▶ Compare HEAD's date in the SAME calendar the stamp is written in. `%ct` is an
   * absolute instant, so `localDate` renders it in the builder's zone exactly as `today`.
   */
  const headBehind = clockBehindHead(today, Number(git("git log -1 --format=%ct", "0")) * 1000);
  if (headBehind) {
    problems2.push(
      `the clock says ${today}, which is BEHIND this checkout's HEAD commit ` +
        `(${headBehind}). A build cannot predate its own source.`,
    );
  }
  // ⚠ A build cannot predate the release it claims to be. This one DOES catch a uniform skew,
  // whenever the skew crosses `releasedOn` — which is the case worth catching.
  if (buildPredatesRelease(facts.builtOn, v.releasedOn)) {
    problems2.push(
      `built ${facts.builtOn} but releasedOn is ${v.releasedOn} — a build cannot predate its own release ` +
        `(this also covers a releasedOn the clock has not reached — see versioning.md section 7)`,
    );
  }
  if (problems2.length) {
    console.error(`version-sync: refusing to stamp this build\n  - ${problems2.join("\n  - ")}`);
    process.exit(1);
  }

  const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  const product = conf.productName;
  const full = `${product} ${display} (${commit}${dirty ? "+" : ""}, ${v.releasedOn})`;

  /* -- render targets ------------------------------------------------------- */
  const versionTs = `// GENERATED by tools/version-sync.mjs from version.json - do not edit.
// Run \`npm run version:sync\` after changing version.json.

export type Channel = "dev" | "beta" | "rc" | "release";

export const VERSION = {
  product: ${JSON.stringify(product)},
  /** Numeric only - what the OS installer sees. */
  version: ${JSON.stringify(v.version)},
  channel: ${JSON.stringify(v.channel)} as Channel,
  counter: ${counter},
  /** Sorts correctly, feeds tooling: "0.5.0-beta.1". */
  canonical: ${JSON.stringify(canonical)},
  /** What a human quotes: "0.5.0 B1". */
  display: ${JSON.stringify(display)},
  /** Bug reports. A trailing + on the commit means the tree was dirty. */
  full: ${JSON.stringify(full)},
  commit: ${JSON.stringify(commit)},
  dirty: ${dirty},
  /** The date this binary was BUILT. Always true about the thing in front of you. */
  builtOn: ${JSON.stringify(facts.builtOn)},
  /**
   * Whether \`releasedOn\` describes a real release rather than a placeholder.
   *
   * ⚠⚠ **\`as boolean\` IS LOAD-BEARING.** \`VERSION\` is \`as const\`, so an unannotated
   * \`true\` narrows to the LITERAL type \`true\` — and every consumer that branches on it
   * (\`isReleased === false\`) is then a COMPILE ERROR rather than a branch. Found by the
   * start screen, 2026-09-14; the About box only ever passed it through to an optional
   * \`boolean\` field, so nothing had branched on it before.
   */
  isReleased: ${facts.isReleased} as boolean,
  /** Release date, epoch ms. Gates update entitlement - see versioning.md. */
  releasedOnMs: ${releasedOnMs},
  releasedOn: ${JSON.stringify(v.releasedOn)},
} as const;
`;

  const targets = [];

  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  if (pkg.version !== canonical) {
    pkg.version = canonical;
    targets.push(["package.json", JSON.stringify(pkg, null, 2) + "\n"]);
  }

  /**
   * The window title carries the version on every channel EXCEPT release.
   *
   * A beta tester's screenshot is often the whole bug report, and a title bar
   * reading "Amalgative Draft 0.5.0 B1" answers "which build?" without anyone
   * having to ask. A shipped product with a version in its title bar looks
   * unfinished, so `release` gets the bare product name back.
   */
  const wantTitle = v.channel === "release" ? product : `${product} ${display}`;
  const win = conf.app?.windows?.[0];

  /*
   * ## ⚠⚠ THE UPDATER ENDPOINT FOLLOWS THE CHANNEL, AND IS WRITTEN HERE
   *
   * A build polls exactly ONE feed, compiled in: `<product>/<channel>/<target>.json`.
   * On a channel change the endpoint stayed on the old segment, so an RC build polled
   * `beta/` — `updaterConfig.test.ts` caught that, but only as a red gate somebody had
   * to go and fix by hand, at exactly the moment they were cutting a release.
   * ▶ version.json is authoritative for the channel, so the endpoint is GENERATED from
   * it like every other derived field. `endpointForChannel` rewrites only the channel
   * segment of an endpoint that already has this shape, and returns anything else
   * unchanged — a hand-written or hardcoded-target endpoint is left for the test to refuse.
   * ⚠ The other half is publish.mjs writing into `feedsFor(channel)`, so an RC's manifest
   * is in the beta feed too and a beta install can actually see it.
   */
  const ep = conf.bundle?.updater?.endpoints ?? conf.plugins?.updater?.endpoints;
  const wantEp = ep?.map((e) => endpointForChannel(e, v.channel));
  const epChanged = wantEp !== undefined && wantEp.join("\n") !== ep.join("\n");

  if (conf.version !== v.version || (win && win.title !== wantTitle) || epChanged) {
    conf.version = v.version;
    if (win) win.title = wantTitle;
    if (epChanged) ep.splice(0, ep.length, ...wantEp);
    targets.push(["src-tauri/tauri.conf.json", JSON.stringify(conf, null, 2) + "\n"]);
  }

  const cargoPath = "src-tauri/Cargo.toml";
  const cargo = readFileSync(cargoPath, "utf8");
  const cargoNew = cargo.replace(/^(version\s*=\s*)"[^"]*"/m, `$1"${v.version}"`);
  if (cargoNew !== cargo) targets.push([cargoPath, cargoNew]);

  /*
   * ## ⛔⛔ Cargo.lock CARRIES THIS CRATE'S VERSION TOO — the THIRD version-derived artefact
   *
   * Left at the old number, the first local `cargo build` after a release rewrites it, the tree
   * goes dirty, and the NEXT release refuses. **Measured here three releases running** — 0.5.3,
   * 0.5.4 and 0.6.0 each had to have the lock committed by hand before the cut would proceed.
   *
   * ⚠⚠ It is worse than an annoyance in one direction: no workflow builds with `--locked` today,
   * so CI regenerates it silently and nothing fails — but the committed lock never matches the
   * committed `Cargo.toml`, and the day somebody adds `--locked` as routine hardening, **every
   * release commit becomes unbuildable**.
   *
   * ⚠ ONLY THIS CRATE'S ENTRY is touched, matched by its `[package] name` from `Cargo.toml`. Every
   * dependency's pin is cargo's business and stays byte-identical — a regex that rewrote the first
   * `version =` it found would repin a dependency instead, which is the kind of edit nobody reads
   * in a 4,000-line lockfile.
   * ⚠ `cargo metadata --offline` does NOT refresh it — measured, before reaching for this.
   *
   * ▶ Ported from Redline `5da63e9c`, which hit the identical thing after its 0.7.1 B.
   */
  const lockPath = "src-tauri/Cargo.lock";
  const crate = cargo.match(/^\[package\][^[]*?^name\s*=\s*"([^"]+)"/ms)?.[1];
  if (crate && existsSync(lockPath)) {
    const lock = readFileSync(lockPath, "utf8");
    const esc = crate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const lockNew = lock.replace(
      new RegExp(`(\\[\\[package\\]\\]\\nname = "${esc}"\\nversion = )"[^"]*"`),
      `$1"${v.version}"`,
    );
    if (lockNew !== lock) targets.push([lockPath, lockNew]);
  }

  const tsPath = "src/version.ts";
  if (!existsSync(tsPath) || readFileSync(tsPath, "utf8") !== versionTs) targets.push([tsPath, versionTs]);

  /* -- apply or report ------------------------------------------------------ */
  if (CHECK) {
    // The commit hash and dirty flag move on every commit, so version.ts is
    // compared on everything EXCEPT those - otherwise `--check` would fail on
    // every clean checkout and get switched off.
    const stable = (s) =>
      s
        .replace(/commit: "[^"]*"/, "")
        .replace(/dirty: (true|false)/, "")
        .replace(/full: "[^"]*"/, "")
        // ⚠ `builtOn` moves EVERY DAY, so comparing it would fail the gate on any checkout
        // built on a different day from the last commit — the "goes red on every clean
        // checkout and gets switched off" failure this comparison is deliberately partial for.
        // ⚠⚠ `isReleased` is deliberately NOT stripped: it changes only when a release cuts,
        // so a stale version.ts after a cut MUST fail here.
        .replace(/builtOn: "[^"]*"/, "");
    const drifted = targets.filter(([p, body]) =>
      p !== tsPath ? true : !existsSync(p) || stable(readFileSync(p, "utf8")) !== stable(body),
    );
    if (!drifted.length) {
      console.log(`version-sync: in sync - ${product} ${display} (${canonical})`);
      process.exit(0);
    }
    console.error(`\nversion-sync: DRIFTED from ${SRC} (${canonical})\n`);
    for (const [p] of drifted) console.error(`  * ${p}`);
    console.error(`\nRun: npm run version:sync\n`);
    process.exit(1);
  }


  /**
   * ⛔⛔ **WRITING IS OPT-IN, AND THE REASON IS MEASURED RATHER THAN CAUTIOUS.**
   *
   * On 2026-09-10 a mutation sweep of this file mutated its own CLI entry guard. A test IMPORTS
   * this module for its helpers; with the guard inverted, `main()` ran at IMPORT TIME, inside the
   * test process, with the real roots and `cwd` at the repository root.
   * ▶▶ **Measured — the workspace `SHARED_UI.md` and `src/version.ts` both carry timestamps from inside that
   * sweep.** The content was undamaged, but nothing about that was guaranteed.
   *
   * ⚠⚠ **A GUARD CANNOT DEFEND AGAINST ITS OWN MUTATION**, so the defence is not another guard: the
   * DESTRUCTIVE path now needs a flag nobody sets by accident. A stray `main()` finds neither
   * `--check` nor `--write` and stops having written nothing.
   *
   * ⚠ `npm run version:sync` is unchanged as a command — only `package.json`'s body of it gained the
   * flag — so every message in this file that says "run `npm run version:sync`" is still correct.
   */
  if (!process.argv.includes("--write")) {
    console.error(
      `version-sync: nothing written — pass --write to write, --check to verify.\n` +
        `  (writing is opt-in: an inverted entry guard once made an IMPORT write these files)`,
    );
    process.exit(2);
  }
  for (const [p, body] of targets) writeFileSync(p, body);
  console.log(
    targets.length
      ? `version-sync: wrote ${targets.length} file(s) - ${product} ${display} (${canonical})`
      : `version-sync: already in sync - ${product} ${display} (${canonical})`,
  );
}
