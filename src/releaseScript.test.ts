import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = readFileSync(join(REPO, "tools", "release.mjs"), "utf8");
/** ⚠ Comments explain rules; they do not enforce them. Every assertion below is about CODE. */
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/**
 * `tools/release.mjs` — THE SCRIPT THAT CUTS A TAG, AND THE RULES IT MUST NOT KEEP ITS OWN COPY OF.
 *
 * ## ⛔⛔ WHAT THIS FILE FOUND, ON THE DAY THE FIRST SIGNED TAG WAS ABOUT TO BE CUT
 *
 * `releasePlan.mjs` is vendored from Redline and shared by all three applications. `release.mjs`
 * had a complete INLINE COPY of its bump logic, written before the counter-less scheme, and it
 * had gone quietly stale in four separate ways at once:
 *
 *   - `counter: 1` on every bump — re-adding a field the family had just removed from the names
 *   - `beta` cutting another build OF a version — the exact bump `planRelease` now refuses,
 *     because the updater compares plain semver and can never offer a B2 of a version you hold
 *   - an inline `canonicalOf` building `${version}-${channel}.${counter}` — the old tag shape
 *   - no knowledge of the shipped-number rule, so an RC would never reach installs of its version
 *
 * ⚠⚠ **Nothing was red.** Every one of those is correct-looking code that agrees with itself, and
 * the first thing that would have disagreed with it was a published tag named `v0.5.1-beta.1`.
 */

test("⛔⛔ THE BUMP RULES ARE IMPORTED, NOT SPELLED AGAIN HERE", () => {
  assert.match(CODE, /import \{[^}]*\bplanRelease\b[^}]*\} from "\.\/releasePlan\.mjs"/);
  assert.match(CODE, /import \{[^}]*\bBUMPS\b[^}]*\} from "\.\/releasePlan\.mjs"/, "even the list of legal bumps");
  assert.match(CODE, /planRelease\(v, bump, releaseTags, today\)/, "and it is actually CALLED");

  /*
   * ⚠ The known negatives — each is a line that was really in this file until 2026-09-14, so none
   * of them is a hypothetical shape invented to make an assertion look thorough.
   */
  assert.doesNotMatch(CODE, /counter: 1/, "the counter is gone from new versions; re-adding it renames every release");
  assert.doesNotMatch(CODE, /Number\(v\.counter \?\? 1\) \+ 1/, "the B2-of-the-same-version bump is refused upstream now");
  assert.doesNotMatch(CODE, /const canonicalOf = /, "a second canonicalOf is a second answer to what a tag is called");
  assert.doesNotMatch(CODE, /switch \(bump\)/, "the whole inline ladder");
});

test("⛔⛔ EXISTING TAGS ARE AN INPUT — or an RC is cut on a number people already have", () => {
  /*
   * The shipped-number rule cannot work from `version.json` alone: whether this number has
   * already reached anybody is a fact about the tags. Pass an empty list and `planRelease` decides
   * every number is unshipped, so `0.5.0 B` -> `0.5.0 RC` keeps 0.5.0 — equal under plain semver,
   * so no installed copy is ever offered it. The script would exit 0 and publish a release that
   * reaches nobody.
   */
  assert.match(CODE, /git", \["tag", "-l", "v\*"\]/, "the real tag list, read from git");
  assert.match(CODE, /const releaseTags = /);
  assert.ok(
    CODE.indexOf("const releaseTags") < CODE.indexOf("planRelease(v, bump"),
    "read before the plan is made, or the plan is made without them",
  );
});

test("⛔⛔ releasedOn IS THE STUDIO'S DAY, NOT UTC — it gates update entitlement", () => {
  /*
   * `releasedOn` gates update entitlement (and, until Sequence went open source on 2026-10-10,
   * started the beta expiry countdown). The UTC form
   * stamped a Pacific evening release with TOMORROW (measured in this repo at 17:13 -07:00), and
   * a release dated a day early silently shortens the window every tester gets — by a day here,
   * and by however far the two disagree anywhere else.
   *
   * ⚠ This was the LAST surviving `toISOString().slice(0, 10)` in the tree, in the one place that
   * sets the date the others merely copy. The sweep that removed the others walked past it.
   */
  assert.match(CODE, /const today = localDate\(\)/);
  assert.doesNotMatch(CODE, /toISOString\(\)\.slice\(0, 10\)/, "the UTC form, anywhere in this script");
  assert.match(CODE, /import \{[^}]*\blocalDate\b[^}]*\} from "\.\/releasePlan\.mjs"/);
});

test("⛔⛔ THE CHANGELOG HEADING IS WRITTEN BEFORE version-sync RUNS", () => {
  /*
   * ## THE ORDERING BUG, WHICH FAILS ON THE RELEASE COMMIT ITSELF
   *
   * `version-sync` derives `isReleased` by looking for this version's heading in CHANGELOG.md. It
   * cannot use a git tag: a CI clone is SHALLOW, so a tag lookup answers "unreleased" for every
   * released build built in CI — wrong in the direction nobody notices.
   *
   * Run the generator BEFORE the heading is written, as this script did, and it reads a CHANGELOG
   * that does not yet mention this version, writes `isReleased: false`, and that is what gets
   * committed AS the release. The next `npm test` then fails on the release commit — the one
   * commit where a red gate is most alarming and hardest to explain.
   *
   * ⚠ Redline warned us about this and the ordering was already wrong here. The warning arrived
   * before the first tag by luck, not by process.
   */
  const heading = CODE.indexOf('const heading = ');
  const sync = CODE.indexOf('run("node", ["tools/version-sync.mjs", "--write"]');
  assert.ok(heading > 0 && sync > 0, "both steps must exist");
  assert.ok(heading < sync, "the CHANGELOG heading must be written first, or the release commits isReleased:false");
});

test("⛔ the refusal from planRelease reaches the person, rather than becoming a stack trace", () => {
  /*
   * `planRelease` throws a message written FOR the operator — "every beta is a new patch now. Use
   * `patch` (→ 0.5.1 B)". Letting that surface as an unhandled rejection at 6pm on a release day
   * turns a clear instruction into a stack trace, and the script's own convention is that every
   * refusal says what to do instead.
   */
  assert.match(CODE, /catch \(e\)[\s\S]{0,200}fail\(String\(/);
});

test("⛔⛔ THE PATCH RULE'S BASELINE IS THE LAST RELEASE TAG, NOT THE WORKING TREE", () => {
  /*
   * ## A GUARD THAT COULD NEVER FIRE, IN THE STEP THAT CALLS ITSELF THE POINT OF THE SCRIPT
   *
   * The surface step is commented "THE RULE THIS SCRIPT EXISTS TO ENFORCE" — a patch is fixes
   * only, so a patch that adds a command must be refused. It read `surface.json`, ran
   * `npm run surface`, and compared the two.
   *
   * **Step 2 of the same script refuses to continue unless `surface.json` is in sync**, and
   * `npm test` enforces that on every commit. So both sides of the comparison were identical by
   * construction, always. The guard answered a question about nothing.
   *
   * ⚠⚠ Measured on 2026-09-14, not reasoned: with seven actions added since `v0.5.0-beta.2`, a
   * `patch` dry run printed `public surface: unchanged` and passed every check. The only thing
   * standing between a release and a mislabelled version was reporting on an empty comparison.
   *
   * ⚠ This is why "the tests pass" and "the guard works" are different claims. Nothing was red at
   * any point: a comparison of a file with itself is correct code, and it is even the right code
   * for the question "is surface.json stale" — which step 2 was already asking.
   */
  assert.match(CODE, /git", \["show", `v\$\{previous\}:surface\.json`\]/, "the baseline is read from the tag");
  assert.doesNotMatch(
    CODE,
    /const before = existsSync\("surface\.json"\)/,
    "the working tree must not be both sides of the comparison",
  );
  // ⚠ 2026-09-21: the patch refusal is gone (every release is a patch); the report and the
  // removal refusal read the same tag baseline — see the next test.
  assert.match(CODE, /surfaceDiff\(JSON\.parse\(baseline\), JSON\.parse\(now\)\)/, "the report diffs the TAG baseline");

  /*
   * ⚠ "No baseline" and "no change" must not look the same. A release older than the census has
   * no surface.json to show, and reporting that as "unchanged" would quietly let the first patch
   * after any such gap add commands freely.
   */
  assert.match(CODE, /baseline === null/);
  assert.match(CODE, /nothing to compare against/);
});

test("⛔⛔⛔ THE SURFACE CHECK IS A REPORT — a patch is never refused for GROWING, on any channel", () => {
  /*
   * ## SUPERSEDED 2026-09-21 — EVERY RELEASE IS THE NEXT PATCH NUMBER
   *
   * Decided 2026-09-21: whatever the work (fixes or new scope), it is released as the next
   * version — 0.7.2, 0.7.3, 0.7.4 and so on. This test used to pin the 2026-09-14 scoping — refuse a
   * RELEASE-channel patch that moved the surface, report on beta. Under the new policy that
   * refusal would stop the first 1.0.x carrying a feature, so it is gone, and this asserts it
   * STAYS gone: no branch on `patch`, no branch on the channel, in the surface step.
   *
   * ⚠⚠ What is KEPT is the removal refusal, and it is asserted to be CALLED — a helper nothing
   * calls guards nothing. Its behaviour is tested directly in `surfaceReport.test.ts`.
   */
  const step = CODE.slice(CODE.indexOf('step(6, "public surface")'), CODE.indexOf('step(7, "test suite")'));
  assert.ok(step.length > 300, "could not find step 6 — the shape of release.mjs changed");
  assert.doesNotMatch(step, /bump === "patch"/, "the surface step branches on `patch` again — retired 2026-09-21");
  assert.doesNotMatch(step, /promisesCompatibility|next\.channel/, "the surface step branches on the channel again — retired 2026-09-21");
  assert.match(step, /console\.log\(surfaceReport\(diff/, "the report is not printed");
  assert.match(step, /surfaceRemovalRefusal\(diff, changelog\)[\s\S]{0,80}if \(why\)[\s\S]{0,40}fail\(/, "a removal no longer refuses");
  assert.match(step, /newestReleaseTag\(releaseTags\)/, "the baseline tag is not chosen by number");
});

test("⛔⛔ EVERY version-sync CALL IN THE MUTATE HALF PASSES --write", () => {
  /*
   * ## THE HALF-CUT RELEASE
   *
   * Writing became opt-in behind `--write` on 2026-09-14 (an inverted entry guard had made merely
   * IMPORTING version-sync rewrite the generated files). This call site was missed. Cutting the
   * first signed tag failed at step 8 — AFTER version.json and the CHANGELOG heading were written,
   * BEFORE the commit and tag — leaving a bumped version and a release heading loose in the tree
   * with nothing recording that a release had been attempted.
   *
   * ⚠⚠ **THE DRY RUN CANNOT SEE THIS.** It exits before step 8 by design, so every check passed,
   * repeatedly, while the mutate half had not been executed once since the flag changed. A green
   * dry run says the CHECKS pass; it says nothing about the half that writes.
   *
   * ⚠ This test is the cheap substitute for executing that half. It is not equivalent — it pins
   * one known failure rather than exercising the code — and the honest way to find the next one is
   * still to cut a release into a throwaway clone.
   */
  const calls = [...CODE.matchAll(/run\("node", \["tools\/version-sync\.mjs"([^\]]*)\]/g)];
  assert.ok(calls.length > 0, "the release must regenerate the version files");
  for (const c of calls) {
    assert.match(c[1], /"--write"/, `version-sync is called without --write, so it writes nothing: ${c[0]}`);
  }
});

test("⛔⛔ EVERY GENERATED FILE THAT EMBEDS THE VERSION IS REGENERATED BY THE RELEASE", () => {
  /*
   * ## A TAG POINTING AT A RED COMMIT
   *
   * `COMMAND_REGISTER.html` prints the version in its masthead and the gate checks it for drift.
   * Nothing regenerated it during a release, so cutting one made it stale AT THE RELEASE COMMIT.
   * Measured, not predicted: `v0.5.1-beta` was tagged and `npm test` on the tagged commit failed
   * with "register: COMMAND_REGISTER.html has DRIFTED". The tag was deleted and the release re-cut
   * rather than patched afterwards — a tag pointing at a red commit is worth exactly as much as
   * the gate that was supposed to stand behind it.
   *
   * ⚠⚠ This is the SAME defect as the isReleased ordering, in a different file: an artefact that
   * derives from the version, regenerated everywhere except in the one script that CHANGES the
   * version. Both were invisible to the dry run, which stops before anything is written.
   *
   * ⚠ Worth assuming there is a third. This asserts the two known ones are wired, which is not the
   * same as asserting the set is complete, and the comment says so rather than implying otherwise.
   */
  assert.match(CODE, /run\("npm", \["run", "register"\]/, "the command register embeds the version");
  const sync = CODE.indexOf('run("node", ["tools/version-sync.mjs", "--write"]');
  const register = CODE.indexOf('run("npm", ["run", "register"]');
  assert.ok(sync > 0 && register > sync, "and it runs AFTER version-sync, or it regenerates from the old version");

  // ⚠ Guarded on the script existing, like the surface census above — the three apps do not all
  // have one, and a missing script must skip rather than crash a release half-written.
  assert.match(CODE, /scripts\?\.register/);
});

test("⛔⛔ NO WORKFLOW SPELLS THE VERSION RULE OUT — and platform publish workflows verify the tag matches version.json", () => {
  const workflows = readdirSync(join(REPO, ".github", "workflows")).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(workflows.length >= 4, `expected the workflow directory, found ${workflows.length} files`);

  for (const f of workflows) {
    const yml = readFileSync(join(REPO, ".github", "workflows", f), "utf8");
    const code = yml.replace(/^\s*#.*$/gm, "");
    assert.doesNotMatch(code, /counter\s*\?\?\s*1/, `${f} defaults the beta counter — that rule was deleted from the names`);
    assert.doesNotMatch(
      code,
      /channel === "release" \? v\.version/,
      `${f} spells out the canonical version rule; import canonicalOf from tools/releasePlan.mjs instead`,
    );
  }

  for (const f of ["linux.yml", "macos.yml", "windows.yml"]) {
    const yml = readFileSync(join(REPO, ".github", "workflows", f), "utf8");
    const code = yml.replace(/^\s*#.*$/gm, "");
    assert.match(code, /node tools\/ciChecks\.mjs gate-passed "\$GITHUB_SHA"/, `${f} must verify the gate passed`);
    assert.match(code, /node tools\/publish\.mjs/, `${f} must publish with tools/publish.mjs`);
  }
});
