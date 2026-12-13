import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// ⛔⛔ Required, not decorative — the convention `mutationSweepKill.test.ts` set. Without it the
// bare runner is GREEN and `npm test` is RED at `tsc`, with ZERO tests run.
// @ts-expect-error — untyped tool module, imported so the REAL rule is tested
import { releaseFacts } from "../tools/releasePlan.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = join(REPO, "tools", "version-sync.mjs");

/**
 * `releaseFacts` — IS `releasedOn` A REAL RELEASE, OR A PLACEHOLDER?
 *
 * ## ⛔⛔ THE DEFECT, AND WHY THE ANSWER CANNOT COME FROM A GIT TAG
 *
 * `releasedOn` in `version.json` is a PLACEHOLDER until `tools/release.mjs` cuts a release, and the
 * About box labelled it "Released" unconditionally. Draft shipped four weeks of builds dated to a
 * day they did not exist — and the same placeholder started Draft's beta expiry clock, so a tester
 * was told 120 days and got 93. (Sequence's builds do not expire from 0.6.4; the date still has to
 * be true.) The module's fix is `builtOn` + `isReleased`, rendering "Built <date>"
 * when a build is not a cut release.
 *
 * ⚠ The fact is read from the CHANGELOG heading rather than a git tag: **a CI clone is SHALLOW**, so
 * a tag lookup answers "unreleased" for every released build built in CI — wrong in the direction
 * nobody would notice.
 *
 * ## ⚠⚠ THE PART THIS REPOSITORY FOUND, AND IT IS WHY THE REAL CHANGELOG IS PINNED BELOW
 *
 * The first rule matched the heading by DISPLAY name only (`## 0.5.0 B2 — …`). **Sequence's
 * released heading is CANONICAL** — `## 0.5.0-beta.2 — 2026-08-27` — so it read a released build as
 * unreleased. Found by comparing the RULES across three repositories rather than their outputs;
 * Draft's copy had both latent bugs and neither was live, because Draft's CHANGELOG only ever had
 * `## Unreleased`. ▶▶ **Outputs would never have found it. Only reading the rules did.**
 *
 * ⚠ `tools/releasePlan.mjs` is VENDORED byte-identical from Redline so the family has one rule.
 * These tests are Sequence's own: they pin the behaviour this repo depends on, against this repo's
 * real files, so a future re-sync that changed the rule fails HERE rather than silently.
 */

const V = { version: "0.5.0", channel: "beta", counter: 2, releasedOn: "2026-08-27" };
const facts = (changelog: string, v = V, today = "2026-09-14") => releaseFacts(changelog, v, today);

test("⛔⛔ THE REAL FILES: this repo's own CHANGELOG marks this build RELEASED", () => {
  // ⚠ Deliberately against the tree rather than a fixture. The bug was that a rule disagreed with
  // THIS repository's actual heading style, and only the real file can catch that again.
  const changelog = readFileSync(join(REPO, "CHANGELOG.md"), "utf8");
  const v = JSON.parse(readFileSync(join(REPO, "version.json"), "utf8"));
  const f = releaseFacts(changelog, v, "2026-09-14");

  assert.equal(f.isReleased, true, "a display-only rule reads this repo's canonical heading as unreleased");
  assert.equal(f.heading, "released");
  assert.equal(f.dateText, v.releasedOn, "a released build shows its release date, not a build date");
});

test("⚠ either NAME in the heading counts — canonical or display", () => {
  assert.equal(facts("## 0.5.0-beta.2 — 2026-08-27\n").isReleased, true, "canonical");
  assert.equal(facts("## 0.5.0 B2 — 2026-08-27\n").isReleased, true, "display");
});

test("⛔ `unreleased` is a DIFFERENT fact from no heading, and is reported as one", () => {
  // Both give isReleased false, so asserting only that would conflate them. The distinction is
  // what lets a release script tell "nobody has written a heading" from "the heading says not yet".
  const marked = facts("## 0.5.0 B2 — unreleased\n");
  assert.equal(marked.isReleased, false);
  assert.equal(marked.heading, "marked-unreleased");

  const none = facts("## Unreleased\n\n## 0.4.0 B1 — 2026-01-01\n");
  assert.equal(none.isReleased, false);
  assert.equal(none.heading, "none", "no heading for THIS version is not the same as one saying unreleased");
});

test("⛔ a heading for this version with a DIFFERENT date is not this release", () => {
  assert.equal(facts("## 0.5.0 B2 — 2026-08-26\n").isReleased, false, "one day out is a different release");
  assert.equal(facts("## 0.4.0 B9 — 2026-08-27\n").isReleased, false, "the right date on the wrong version");
});

test("⛔⛔ B1 is not B12, and beta.1 is not beta.12 — the boundary a loose match eats", () => {
  // A rule anchored only at the start would match `0.5.0 B1` inside `0.5.0 B12` and report a
  // release that never happened. `$` on the whole line is what prevents it.
  const v1 = { ...V, counter: 1 };
  assert.equal(releaseFacts("## 0.5.0 B12 — 2026-08-27\n", v1, "x").isReleased, false, "B1 must not match B12");
  assert.equal(releaseFacts("## 0.5.0-beta.12 — 2026-08-27\n", v1, "x").isReleased, false, "beta.1 must not match beta.12");
  // ⚠ CONTROL — the exact one still matches, or the check above is just always-false.
  assert.equal(releaseFacts("## 0.5.0 B1 — 2026-08-27\n", v1, "x").isReleased, true);
});

test("⚠ builtOn is the date PASSED IN — never read off a clock inside the rule", () => {
  // `mutation-sweep.mjs` arrived at the same rule for its `--stamp`, and 2026-09-14 is why: a
  // session's clock read four days early for part of its run and stamped 29 dates into the record.
  assert.equal(facts("", V, "2026-01-02").builtOn, "2026-01-02");
  assert.equal(facts("", V, "2026-01-02").dateText, "built 2026-01-02", "an unreleased build shows its BUILD date");
});

/* -- the guards, driven through the real CLI ------------------------------- */

const INPUTS = [
  "version.json",
  "package.json",
  "src-tauri/tauri.conf.json",
  "src-tauri/Cargo.toml",
  // ⚠ Added 2026-09-16: `version-sync` writes this crate's version into the lock too, so a scratch
  // without it would exercise the absent-file branch instead of the rewrite.
  "src-tauri/Cargo.lock",
  "src/version.ts",
  "CHANGELOG.md",
];

function inScratch(mutate: (dir: string) => void, args: string[] = ["--write"]) {
  const dir = mkdtempSync(join(REPO, "node_modules", ".release-facts-"));
  try {
    for (const rel of INPUTS) {
      mkdirSync(join(dir, dirname(rel)), { recursive: true });
      cpSync(join(REPO, rel), join(dir, rel));
    }
    mutate(dir);
    const r = spawnSync("node", [TOOL, ...args], { cwd: dir, encoding: "utf8" });
    // ⚠ Read INSIDE the try — `finally` removes the directory, so a caller holding the path
    // would be reading a directory that no longer exists.
    let versionTs = "";
    try {
      versionTs = readFileSync(join(dir, "src/version.ts"), "utf8");
    } catch {
      /* a refused run may not have written one — that is a result, not an error */
    }
    // ⚠ Same reason as `versionTs`: read it HERE or not at all. version-sync writes the updater
    // endpoint into this file, and the directory is gone by the time the caller sees the result.
    let conf: Record<string, any> = {};
    try {
      conf = JSON.parse(readFileSync(join(dir, "src-tauri/tauri.conf.json"), "utf8"));
    } catch {
      /* ditto */
    }
    // ⚠ Same reason as the other two: read INSIDE the try — `finally` removes the directory.
    let lock = "";
    try {
      lock = readFileSync(join(dir, "src-tauri/Cargo.lock"), "utf8");
    } catch {
      /* a refused run may not have written one */
    }
    return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`, versionTs, conf, lock };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Re-run `--check` against a scratch whose version.ts has been edited by `edit`. */
function checkAfterEditing(edit: (ts: string) => string) {
  const dir = mkdtempSync(join(REPO, "node_modules", ".release-facts-chk-"));
  try {
    for (const rel of INPUTS) {
      mkdirSync(join(dir, dirname(rel)), { recursive: true });
      cpSync(join(REPO, rel), join(dir, rel));
    }
    const p = join(dir, "src/version.ts");
    writeFileSync(p, edit(readFileSync(p, "utf8")));
    const r = spawnSync("node", [TOOL, "--check"], { cwd: dir, encoding: "utf8" });
    return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("⚠ CONTROL — an untouched copy still stamps, or every refusal below proves nothing", () => {
  const { status, out } = inScratch(() => {});
  assert.equal(status, 0, `a faithful copy must still write. output:\n${out}`);
});

test("⛔⛔ A releasedOn THE CLOCK HAS NOT REACHED IS REFUSED — and the predate guard is SHADOWED here", () => {
  /*
   * ## ⛔⛔ THIS TEST USED TO ASSERT SOMETHING THE CLI CANNOT DO, AND PASSED BY TIMEZONE ACCIDENT
   *
   * It set `releasedOn` to `Date.now() + 1 day` **in UTC** and asserted the build-predates-release
   * guard refused it. That guard grew ONE day of tolerance on 2026-09-14 (two dates stamped on
   * different machines can honestly differ by a day). After that, the only way to trip it is a
   * `releasedOn` TWO days ahead — and at two days the FUTURE guard fires first, in the earlier
   * `problems` batch, which exits before this one is ever evaluated.
   *
   * ⚠⚠ So the assertion survived only while UTC was a calendar day ahead of Pacific: `tomorrow`
   * computed in UTC was +2 local days for seven hours a night, and +1 the rest of the time. **It
   * went red at midnight** — the exact shape I had spent the day warning about, in a test I had
   * left alone while changing the guard underneath it.
   *
   * ## ▶ WHAT IS ACTUALLY TRUE, ENUMERATED RATHER THAN ARGUED
   *
   *   releasedOn  -2d  -1d  +0d  +1d   +2d
   *   future       -    -    -    -    FIRES
   *   predate      -    -    -    -    FIRES
   *
   * `builtOn` is ALWAYS `localDate()` — today — so on this path "the build predates its release" and
   * "releasedOn is in the future" are the SAME condition measured twice, and the future guard both
   * fires first and says the more useful thing: a clock set back, or a typo in version.json.
   *
   * ⚠ `buildPredatesRelease` is NOT dead: it is vendored and shared, and in a caller that supplies a
   * `builtOn` from a different machine than `releasedOn` it is the only check of that pair. It is
   * covered as a PURE FUNCTION above, with boundaries and two known negatives. What is recorded here
   * is that **the CLI path cannot reach it**, so nobody adds a case expecting it to fire.
   */
  const day = (offset: number) => {
    const base = Date.parse(`${todayLocal()}T00:00:00Z`);
    return new Date(base + offset * 86_400_000).toISOString().slice(0, 10);
  };

  // ⚠ +2, not +1: +1 is inside BOTH tolerances and is a legitimate release date.
  const refused = withReleasedOn(day(2));
  assert.equal(refused.status, 1, `a releasedOn the clock has not reached must be refused:\n${refused.out}`);

  /*
   * ## ⚠⚠ EITHER RULE MAY SPEAK, AND WHICH ONE DEPENDS ON THE TIME OF NIGHT
   *
   * Asserting `/is in the future/` alone was wrong, and wrong in the same way as the test this
   * replaced. Measured at 17:46 -0700, when UTC is already the next day:
   *
   *     future  = releasedOnMs > Date.now() + 86_400_000   → +2 LOCAL days is only +1.03 UTC days
   *                                                          → does NOT fire
   *     predate = buildPredatesRelease(builtOn, releasedOn) → builtOn is localDate()
   *                                                          → DOES fire
   *
   * Seven hours a night the two SWAP which one reports. Both are correct refusals of the same
   * condition — on this path they measure one thing twice (see the note above) — so the assertion
   * is that the build is REFUSED and that the reason names one of them.
   * ▶ This is the strongest argument yet for merging the pair: a diagnostic that changes wording
   * with the hour is one nobody can search for in a log.
   */
  /*
   * ⚠⚠ ONE MESSAGE NOW, and the alternation is deliberately gone. This read
   * `/is in the future|cannot predate its own release/` because the two guards
   * shadowed each other and which one spoke depended on the HOUR — the future
   * guard compared a UTC-parsed midnight against a real instant while the predate
   * guard compared two local date strings, so for seven hours a night they traded
   * places. The future guard has been deleted; one rule, one wording, searchable.
   */
  assert.match(
    refused.out,
    /cannot predate its own release/,
    `refused without naming the rule:\n${refused.out}`,
  );
  assert.ok(
    !/is in the future/.test(refused.out),
    "⛔ the deleted guard must not speak — two wordings for one condition is the defect",
  );
  // ⚠ And the doc pointer survived the merge rather than going with the line that cited it.
  assert.match(refused.out, /versioning\.md section 7/, "the message still says where the rule is written");

  /*
   * ⚠⚠ THE CONTROLS, and they are the point. Without them this passes against a tool that refuses
   * everything — and "+1 day is fine" is a real requirement, not slack: a release cut at 18:00
   * Pacific on a UTC host is already tomorrow's date to a machine building it minutes later.
   */
  for (const offset of [-1, 0, 1]) {
    const ok = withReleasedOn(day(offset));
    assert.equal(ok.status, 0, `releasedOn ${day(offset)} (${offset >= 0 ? "+" : ""}${offset}d) must stamp:\n${ok.out}`);
  }
});

/** Today in the STUDIO's zone — the same calendar `version-sync` stamps `builtOn` with. */
function todayLocal(): string {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const at = (t: string) => p.find((q) => q.type === t)?.value ?? "";
  return `${at("year")}-${at("month")}-${at("day")}`;
}

function withReleasedOn(releasedOn: string) {
  return inScratch((dir) => {
    const p = join(dir, "version.json");
    const v = JSON.parse(readFileSync(p, "utf8"));
    v.releasedOn = releasedOn;
    writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
  });
}

test("⛔ the generated version.ts carries BOTH fields", () => {
  const { status, versionTs, out } = inScratch(() => {});
  assert.equal(status, 0, out);
  assert.match(versionTs, /builtOn: "\d{4}-\d{2}-\d{2}"/, "the build date must reach the app");
  assert.match(versionTs, /isReleased: (true|false)/, "and so must the fact it qualifies");
});

test("⛔⛔ `--check` STRIPS builtOn and does NOT strip isReleased — both directions", () => {
  /**
   * `builtOn` moves EVERY DAY. Comparing it would fail the gate on any checkout built on a
   * different day from its last commit — the "goes red on every clean checkout and gets switched
   * off" failure this comparison is deliberately partial for, in `version-sync`'s own words.
   *
   * ⛔ `isReleased` changes only when a release cuts, so it MUST be compared: a stale version.ts
   * after a cut would otherwise keep saying "Built" on a released build. Asserting only the strip
   * would pass just as well against a `stable()` that stripped the whole file.
   */
  const staleBuiltOn = checkAfterEditing((ts) => ts.replace(/builtOn: "[^"]*"/, 'builtOn: "1999-01-01"'));
  assert.equal(staleBuiltOn.status, 0, `a different builtOn must NOT fail the gate. output:\n${staleBuiltOn.out}`);

  const flippedIsReleased = checkAfterEditing((ts) =>
    ts.replace(/isReleased: (true|false)/, (_m, b) => `isReleased: ${b === "true" ? "false" : "true"}`),
  );
  assert.equal(flippedIsReleased.status, 1, `a flipped isReleased MUST fail the gate. output:\n${flippedIsReleased.out}`);
  assert.match(flippedIsReleased.out, /DRIFTED/, "and say the file has drifted");
});

test("⛔⛔ EVERY BUILD REFRESHES THE DATE — `npm run build` runs version-sync FIRST", () => {
  /**
   * ## Decided 2026-09-14: the date updates itself with each new build
   *
   * ⚠⚠ **IT DID NOT.** `builtOn` was written whenever somebody happened to run
   * `npm run version:sync`, and `--check` STRIPS it precisely so a stale one does not fail the gate
   * — which together meant a build could ship a build date from days earlier and nothing anywhere
   * would object. The About box and the start screen would both state it confidently.
   *
   * ▶ Redline had already fixed it, and this is their shape: `build` runs version-sync before
   * `tsc && vite build`. Measured here — a `builtOn` set to `1999-01-01` came back as today's date
   * after one `npm run build`.
   *
   * ⚠⚠ **THIS COVERS THE DESKTOP BUILD TOO, AND THAT IS NOT LUCK.** `tauri.conf.json`'s
   * `beforeBuildCommand` is `npm run build`, so the same line refreshes the date for the installers
   * as well as for the web bundle. If that ever stops being true, the desktop build silently goes
   * back to shipping whatever date was last committed.
   */
  const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
  const build = pkg.scripts.build as string;
  assert.match(build, /version-sync\.mjs/, "`npm run build` must refresh the version");
  assert.ok(
    build.indexOf("version-sync") < build.indexOf("vite build"),
    `version-sync must run BEFORE the bundle is built, or the date is stamped after it: ${build}`,
  );
  // ⚠ `--write` because writing is opt-in here since 2026-09-14 — a bare invocation refuses.
  assert.match(build, /version-sync\.mjs --write/, "it must pass --write, or the step refuses and the build fails");

  const conf = JSON.parse(readFileSync(join(REPO, "src-tauri/tauri.conf.json"), "utf8"));
  assert.equal(
    conf.build?.beforeBuildCommand,
    "npm run build",
    "the desktop build must go through the same script, or installers ship a stale date",
  );
});

/* -- the calendar the stamp is written in, and the endpoint it implies ------ */

// @ts-expect-error — untyped tool module, imported so the REAL guard is tested
import { clockBehindHead } from "../tools/version-sync.mjs";
// @ts-expect-error — untyped tool module
import { localDate, buildPredatesRelease } from "../tools/releasePlan.mjs";

test("⛔⛔ EVERY MACHINE STAMPS A BUILD WITH THE SAME DAY — this took three attempts", () => {
  /*
   * ## THE TWO WRONG ANSWERS, IN ORDER, BOTH OF WHICH PASSED THEIR OWN TESTS
   *
   * 1. UTC (`toISOString().slice(0, 10)`). A Pacific evening build was stamped TOMORROW —
   *    measured here at 17:13 -07:00, which produced "2026-09-15".
   * 2. The BUILDER'S zone. Right on a laptop, and it repairs nothing that ships: `npm run tauri
   *    build` runs this tool through `beforeBuildCommand` ON A GITHUB RUNNER, and a runner's zone
   *    is UTC. Every installer a tester downloads was still stamped by case 1, so the fix that
   *    looked verified on the developer's machine never touched a single published artefact.
   *    Draft hit this first and told us; their published files had the identical hole.
   *
   * ⚠ The instant below is 03:00Z, which is the 15th in UTC and still the 14th in Los Angeles.
   * A same-zone assertion cannot tell the three implementations apart — this one can.
   */
  const late = new Date("2026-09-15T03:00:00Z");
  assert.equal(localDate(late), "2026-09-14");
  assert.notEqual(localDate(late), late.toISOString().slice(0, 10), "the UTC answer is a different day, and is the bug");

  /*
   * ## ⚠⚠ THE ONLY ASSERTION IN THIS FILE THAT CAN SEE A REGRESSION, AND WHY
   *
   * This machine is Pacific. Under a BUILDER-LOCAL implementation every line above still passes,
   * because builder-local and project-pinned give the same answer here — a suite written in the
   * project's own timezone is blind to exactly the bug the project just shipped twice. Draft made
   * this point and proved the same shape in their tree, so the control is deliberate: run the real
   * tool in four zones and require one answer. Under `localDate` the UTC row returns 2026-09-15.
   */
  const inZone = (tz: string) =>
    spawnSync(process.execPath, ["-e", 'import("./tools/releasePlan.mjs").then(m => console.log(m.localDate(new Date("2026-09-15T03:00:00Z"))))'], {
      cwd: REPO,
      encoding: "utf8",
      env: { ...process.env, TZ: tz },
    });

  for (const tz of ["UTC", "America/Los_Angeles", "Europe/Berlin", "Asia/Tokyo"]) {
    const r = inZone(tz);
    assert.equal(r.status, 0, `localDate failed under TZ=${tz}: ${r.stderr}`);
    assert.equal(r.stdout.trim(), "2026-09-14", `TZ=${tz} must stamp the same day as every other machine`);
  }
});

test("⛔ a runtime that cannot apply the pinned zone REFUSES, rather than quietly using UTC", () => {
  /*
   * A node built with small-icu does not know "America/Los_Angeles". If that degraded to UTC the
   * tree would be back to bug #1 above — silently, on whichever machine happened to have the wrong
   * node, which is the machine nobody would think to check. So the tool probes a known instant and
   * throws. This asserts the probe EXISTS and is wired in; the throw itself is unreachable here
   * because the node running these tests has full ICU (which the assertion above just proved).
   */
  const src = readFileSync(join(REPO, "tools", "releasePlan.mjs"), "utf8");
  assert.match(src, /STUDIO_TIME_ZONE/, "the zone is named once and exported");
  assert.match(src, /formatToParts/, "assembled from parts, never from a locale's date pattern");
  assert.match(src, /2026-09-15T03:00:00Z/, "the probe instant, whose UTC and Pacific answers differ");
});

test("⛔⛔ THE CLOCK-BEHIND-HEAD GUARD COMPARES TWO DATES IN THE SAME CALENDAR", () => {
  /*
   * ## THE REGRESSION, WHICH THIS REPO SHIPPED FOR ABOUT AN HOUR ON 2026-09-14
   *
   * When `today` stopped being UTC, this guard was left comparing that date against a UTC INSTANT:
   *
   *     Date.parse(`${today}T23:59:59Z`) < headMs
   *
   * HEAD committed at 17:43 -07:00 is 00:43 on the 15th in UTC, so from ~17:00 Pacific onward every
   * ordinary build was refused — "your clock is BEHIND your own source" — and exited 1. It could
   * not reproduce on a UTC runner, so CI stayed green while the machine that cuts releases could
   * not build after five o'clock, and the message blamed the developer's clock, which was correct.
   *
   * ⚠⚠ The instants are ABSOLUTE (`...Z`), never `Date.now()` and never a local-constructor Date.
   * The bug was time-of-day dependent: a test on the current clock passes all morning and fails
   * after 5pm, which reads as flaky and gets retried. A local-constructor Date would have the same
   * blindness as the suite above. Pinned instants run identically at any hour in any zone.
   */
  const headLate = new Date("2026-09-15T00:43:19Z").getTime(); // 17:43 on the 14th, Pacific
  assert.equal(clockBehindHead("2026-09-14", headLate), "", "a build on the same project day as HEAD is fine");

  // ⚠ The known negative: the guard must still BITE, or the fix would be "delete the check".
  assert.equal(clockBehindHead("2026-09-13", headLate), "2026-09-14", "a clock a day behind HEAD is still refused");

  // ⚠ No git (a tarball, a fresh export) reports 0 ms — not "behind", and not a crash either.
  assert.equal(clockBehindHead("2026-09-14", 0), "");
  assert.equal(clockBehindHead("2026-09-14", Number.NaN), "");
});

test("⛔⛔ THE COMPILED-IN UPDATER ENDPOINT IS REGENERATED FROM version.json's CHANNEL", () => {
  /*
   * Each build polls ONE feed, baked in at build time: `<product>/<channel>/<target>.json`.
   * The endpoint used to be hand-maintained, so cutting an RC produced a binary that polled
   * `beta/` — it would be offered the next BETA and never the release. `updaterConfig.test.ts`
   * caught the mismatch, but only as a red gate somebody had to fix by hand at the exact moment
   * they were cutting a release. version.json is authoritative for the channel, so like every
   * other derived field the endpoint is now GENERATED.
   */
  const drive = (channel: string) =>
    inScratch((dir) => {
      const v = JSON.parse(readFileSync(join(dir, "version.json"), "utf8"));
      v.channel = channel;
      // ⚠ An rc or a release carrying a legacy `counter` would be named `0.5.0 RC2`. The counter
      // belongs to the published beta and to nothing else — see releasePlan.test.ts.
      if (channel !== "beta") delete v.counter;
      writeFileSync(join(dir, "version.json"), JSON.stringify(v, null, 2) + "\n");
    });

  for (const channel of ["rc", "release", "beta"]) {
    const r = drive(channel);
    assert.equal(r.status, 0, `version-sync refused the ${channel} channel: ${r.out}`);
    assert.equal(
      r.conf.plugins.updater.endpoints[0],
      `https://github.com/amalgative/Sequence/releases/download/updates-${channel}/{{target}}-{{arch}}.json`,
      `a ${channel} build must poll the ${channel} feed`,
    );
  }

  /*
   * ⚠⚠ THE KNOWN NEGATIVE, and it is the one that matters. `endpointForChannel` rewrites only the
   * channel SEGMENT of an endpoint already in the expected shape. If it were a looser rewrite it
   * would silently repair the endpoints `updaterConfig.test.ts` exists to refuse — a hardcoded
   * target, another product's path — and the gate would go green on a build nothing can update.
   */
  const hardcoded = drive2("https://github.com/amalgative/Sequence/releases/download/updates-beta/linux-x86_64.json");
  assert.equal(
    hardcoded.conf.plugins.updater.endpoints[0],
    "https://github.com/amalgative/Sequence/releases/download/updates-beta/linux-x86_64.json",
    "an endpoint that is not in the expected shape is left exactly as written, for the guard to refuse",
  );
});

/** Drive version-sync over a scratch whose updater endpoint has been replaced by `endpoint`. */
function drive2(endpoint: string) {
  return inScratch((dir) => {
    const p = join(dir, "src-tauri/tauri.conf.json");
    const conf = JSON.parse(readFileSync(p, "utf8"));
    conf.plugins.updater.endpoints = [endpoint];
    writeFileSync(p, JSON.stringify(conf, null, 2) + "\n");
  });
}

test("⛔⛔ BUILT-BEFORE-RELEASED ALLOWS ONE DAY, BECAUSE THE TWO DATES COME FROM DIFFERENT MACHINES", () => {
  /*
   * `builtOn` is stamped by whatever builds; `releasedOn` by whatever cut the release. A strict
   * `builtOn < releasedOn` on two date strings is sound only while both came from the same clock
   * in the same zone — which this tree does not have: the Linux host cuts releases and CI builds
   * in UTC. A release cut at 18:00 Pacific on a UTC host is the 15th; a Mac building it half an
   * hour later is the 14th, and the build was refused with an error blaming a correct clock.
   *
   * ⚠ Worth recording HOW this was found: sweeping for the timezone bug I inspected this exact
   * line and ruled it "string-vs-string, fine". Redline re-checked and it was not. The sweep
   * located the site and then got the call wrong, which is the failure mode a clean sweep hides.
   */
  assert.equal(buildPredatesRelease("2026-09-14", "2026-09-15"), false, "one day is zone skew, not a stale build");
  assert.equal(buildPredatesRelease("2026-09-14", "2026-09-14"), false);
  assert.equal(buildPredatesRelease("2026-09-15", "2026-09-14"), false, "built after the release is fine");

  // ⚠⚠ THE KNOWN NEGATIVES. Tolerance is one day; the guard must still refuse a real one, or the
  // "fix" would amount to deleting a check that exists to stop a stale binary shipping as a release.
  assert.equal(buildPredatesRelease("2026-09-13", "2026-09-15"), true, "two days is not a timezone");
  assert.equal(buildPredatesRelease("2026-07-01", "2026-09-01"), true, "weeks behind is the case this guard is for");

  // ⚠ Boundaries, where string comparison and day arithmetic diverge most.
  assert.equal(buildPredatesRelease("2026-08-31", "2026-09-01"), false, "across a month");
  assert.equal(buildPredatesRelease("2025-12-31", "2026-01-01"), false, "across a year");
  assert.equal(buildPredatesRelease("2026-02-28", "2026-03-01"), false, "across a non-leap February");
});

test("⛔⛔ SEQUENCE'S BUILDS DO NOT EXPIRE — an expiryDays or betaWave key is REFUSED, not silently ignored", () => {
  /*
   * ## THE RULE INVERTED, 2026-10-10
   *
   * Two tests stood here making a WRONG expiry loud — `1e999` (an infinite expiry that compiled),
   * and an ABSENT `expiryDays` on a beta (rendered exactly like a deliberate `null`). Ruled on
   * 2026-10-10: Sequence 0.6.4 is the open-source release, with no beta expiry: the key, the
   * generated `EXPIRES_AT_MS` and every surface that read it are gone.
   *
   * ⚠⚠ The failure left is the mirror of the old ones, and just as quiet: somebody restores
   * `"expiryDays": 120` from an old branch or a sibling's template, believing builds expire, and
   * nothing does. So the key is refused BY NAME rather than ignored — and `betaWave` with it, the
   * other beta-programme field nothing reads now.
   */
  const withKey = (key: string, value: unknown) =>
    inScratch((dir) => {
      const p = join(dir, "version.json");
      const v = JSON.parse(readFileSync(p, "utf8"));
      v[key] = value;
      writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
    });

  // ⚠ THE CONTROL FIRST: the real version.json carries neither key, and stamps.
  const real = inScratch(() => {});
  assert.equal(real.status, 0, `the real version.json must stamp: ${real.out}`);
  assert.doesNotMatch(real.versionTs, /expiry|EXPIRES_AT_MS|betaWave/i, "the generated version.ts says nothing about expiry");

  for (const [key, value] of [["expiryDays", 120], ["expiryDays", null], ["betaWave", 1]] as const) {
    const r = withKey(key, value);
    assert.equal(r.status, 1, `${key}: ${JSON.stringify(value)} must be refused`);
    assert.match(r.out, new RegExp(`version\\.json has ${key}, but Sequence's builds do not expire`));
  }
});

test("⛔⛔ Cargo.lock CARRIES THE CRATE'S VERSION, AND version-sync WRITES IT", () => {
  /*
   * ## THE THIRD VERSION-DERIVED ARTEFACT, AND IT BLOCKED THREE CUTS
   *
   * The lock records this crate's own version and only rewrites when cargo runs, so the committed
   * copy was permanently one release behind. The first local build after a release dirtied the
   * tree, and the NEXT release refused — measured on 0.5.3, 0.5.4 and 0.6.0, each of which needed
   * the lock committed by hand before the cut would proceed.
   *
   * ⚠⚠ Harmless in one direction only: no workflow builds with `--locked`, so CI regenerates it
   * silently. **The day somebody adds `--locked` as routine hardening, every release commit becomes
   * unbuildable** — and that is exactly the kind of change somebody makes without expecting it to
   * break a release.
   *
   * ▶ Ported from Redline `5da63e9c`, which hit the identical thing after its 0.7.1 B.
   */
  const bumped = inScratch((dir) => {
    const p = join(dir, "version.json");
    const v = JSON.parse(readFileSync(p, "utf8"));
    v.version = "9.9.9";
    writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
  });
  assert.equal(bumped.status, 0, bumped.out);

  const lock = bumped.lock ?? "";
  assert.match(lock, /name = "amalgative-sequence"\nversion = "9\.9\.9"/, "the crate's own entry follows version.json");

  /*
   * ⚠⚠ AND NOTHING ELSE MOVED. A regex that rewrote the first `version =` it found would repin a
   * DEPENDENCY instead — the sort of edit nobody reads in a 4,000-line lockfile, and one that
   * changes what gets compiled. The control is that every other package keeps its pin.
   */
  const before = readFileSync(join(REPO, "src-tauri/Cargo.lock"), "utf8");
  const pins = (text: string) =>
    [...text.matchAll(/\[\[package\]\]\nname = "([^"]+)"\nversion = "([^"]+)"/g)]
      .filter((m) => m[1] !== "amalgative-sequence")
      .map((m) => `${m[1]}@${m[2]}`);
  assert.deepEqual(pins(lock), pins(before), "every dependency's pin is byte-identical — only our crate moved");
  assert.ok(pins(lock).length > 100, `expected a real lockfile, saw ${pins(lock).length} dependencies`);
});
