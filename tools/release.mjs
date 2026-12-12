#!/usr/bin/env node
/**
 * Cut a release.
 *
 *   node tools/release.mjs beta        next beta build   0.5.0-beta.1 -> beta.2
 *   node tools/release.mjs patch       0.5.0 -> 0.5.1
 *   node tools/release.mjs minor       0.5.0 -> 0.6.0
 *   node tools/release.mjs major       0.5.0 -> 1.0.0
 *   node tools/release.mjs rc          beta -> rc.1
 *   node tools/release.mjs release     rc -> the plain version
 *
 *   --dry-run    do every CHECK, mutate nothing
 *   --no-build   skip the bundle build (checks + bump + tag only)
 *
 * ⚠⚠ **THE CHECKS ARE THE PRODUCT.** A release script that only bumps numbers
 * is a `sed` command with ceremony. Every step before "writing" exists because
 * the alternative is finding out from a tester.
 *
 * ⚠ Named rather than numbered, deliberately: this said "everything below step
 * 4" and went stale the moment a check was inserted above it. A pointer that
 * depends on the count of the things it points past is a pointer that rots.
 *
 * ⚠ **ALL CHECKS RUN BEFORE ANYTHING IS WRITTEN.** A script that bumps the
 * version, then fails the test suite, leaves the repository in a state nobody
 * asked for and the next run refuses because the tree is dirty.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
/*
 * ⚠⚠ THE BUMP RULES COME FROM `releasePlan.mjs`, WHICH IS VENDORED FROM REDLINE AND SHARED BY ALL
 * THREE APPS. This file used to spell them again inline, and on 2026-09-14 that cost four rules at
 * once: it still wrote `counter: 1` on every bump (the counter was removed from the names), still
 * let `beta` cut another build OF a version (a build the updater can never offer, because it
 * compares plain semver), still built the canonical name with `.${counter}`, and knew nothing of
 * the shipped-number rule that makes an RC reach installs of its own version. A tag cut here would
 * have been `v0.5.1-beta.1` — the shape the whole family had just moved off.
 * ▶ One definition, imported. A second copy of a rule is a rule with a half-life.
 */
import { BUMPS, planRelease, canonicalOf, localDate, releasePushAdvice } from "./releasePlan.mjs";
import { newestReleaseTag, surfaceDiff, surfaceRemovalRefusal, surfaceReport } from "./surfaceReport.mjs";
import { licenceRefusalIn } from "./licenceGuard.mjs";
import { fetchLines, inBuildBox, releaseRefusal, runFetchStep } from "./fetchSiblings.mjs";
import { CONTAINER, hasCargo, shellFor, viaContainerFor } from "./local-gate.mjs";
const bump = process.argv[2];
const DRY = process.argv.includes("--dry-run");
const NO_BUILD = process.argv.includes("--no-build");

if (!BUMPS.includes(bump)) {
  console.error(`usage: node tools/release.mjs <${BUMPS.join("|")}> [--dry-run] [--no-build]`);
  process.exit(1);
}

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", stdio: opts.quiet ? ["ignore", "pipe", "pipe"] : "inherit", ...opts });

const fail = (why, fix) => {
  console.error(`\nrelease: REFUSED — ${why}`);
  if (fix) console.error(`  ${fix}`);
  console.error("");
  process.exit(1);
};

const step = (n, what) => console.log(`\n[${n}] ${what}`);

/* ═══ checks ═══════════════════════════════════════════════════════════════ */

step(1, "working tree");
const dirty = run("git", ["status", "--porcelain"], { quiet: true }).trim();
if (dirty) {
  fail(
    `the working tree has uncommitted changes:\n${dirty.split("\n").slice(0, 8).map((l) => "    " + l).join("\n")}`,
    "A release must be reproducible from a commit. Commit or stash first.",
  );
}
const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { quiet: true }).trim();
if (branch !== "main") {
  // ⚠ Not a warning. A tag on a branch that later gets rebased away points at a
  // commit nobody can find, and the artifacts are already published by then.
  fail(`on branch "${branch}", not main`, "Releases are cut from main so the tag cannot be orphaned.");
}
console.log("  clean, on main");

/*
 * ⛔⛔ THE SIBLINGS ARE FETCHED BEFORE ANYTHING READS ONE, AND A FAILED FETCH REFUSES THE CUT.
 * The drift checks (`common/chooserDrift`, `licensingVendorDrift`, `publishDrift`, …) read each
 * sibling's `origin/main` — the last-FETCHED ref — and until 2026-10-18 nothing here fetched, so a
 * sibling that had moved was invisible and a cut could pass against stale copies. A sibling with no
 * checkout is skipped, as its tests skip it; one that IS here and cannot be fetched is a refusal.
 * ⚠ In the build box the fetch is not even attempted (no credential helper there): that refuses
 * too, with "cut on the HOST". `tools/fetchSiblings.mjs` has the account.
 */
step("1b", "siblings fetched");
{
  const report = runFetchStep();
  for (const l of fetchLines(report)) console.log(l);
  const refusal = releaseRefusal(report);
  if (refusal) fail(refusal.why, refusal.fix);
}

step(2, "generated files are current");
/*
 * ⚠⚠ THE NOTICES CENSUS NEEDS `cargo` (it shells out to `cargo metadata`), and on the Linux host
 * cargo is only in the `sequence-build` distrobox. This step used to REFUSE on the host and say to
 * cut from inside the box — where every sibling fetch fails, so the cut compared against stale
 * siblings (measured 2026-10-18; Redline fixed the same at 4bbc14fa). Now the cut runs on the HOST
 * and only this one check goes into the box, routed exactly as `tools/local-gate.mjs` routes its
 * Rust steps (`hasCargo` / `viaContainerFor` / `shellFor` — imported, not copied).
 */
const noticesViaBox = viaContainerFor(hasCargo(), inBuildBox());
for (const [what, cmd, needsCargo] of [
  ["version", ["tools/version-sync.mjs", "--check"], false],
  ["notices", ["tools/notices.mjs", "--check"], true],
]) {
  if (!existsSync(cmd[0])) {
    console.log(`  ${what}: no ${cmd[0]} — skipped`);
    continue;
  }
  if (needsCargo && noticesViaBox) {
    // ⚠ Probed first, so "the box is not there" cannot be reported as "the notices are stale".
    const [prog, args] = shellFor({ name: "cargo probe", cmd: "cargo --version" }, true);
    let probe = "";
    try {
      probe = run(prog, args, { quiet: true }).trim().split("\n").pop();
    } catch (e) {
      fail(
        `no cargo on this host, and none reachable in the '${CONTAINER}' distrobox`,
        `\`distrobox enter ${CONTAINER} -- cargo --version\` failed: ${String(e.stderr || e.message || "").trim().split("\n").slice(-2).join(" / ")}\n` +
          "  Install a Rust toolchain, create the box, or name another with SEQUENCE_BUILD_CONTAINER.\n" +
          "  ⛔ Do NOT cut from inside the box to get round this: sibling fetches fail there.",
      );
    }
    console.log(`  cargo — no cargo on this host; the ${what} census runs in the '${CONTAINER}' distrobox (${probe})`);
  }
  try {
    if (needsCargo && noticesViaBox) {
      const [prog, args] = shellFor({ name: what, cmd: ["node", ...cmd].join(" ") }, true);
      run(prog, args, { quiet: true });
      console.log(`  ${what}: in sync (checked in the '${CONTAINER}' distrobox)`);
    } else {
      run("node", cmd, { quiet: true });
      console.log(`  ${what}: in sync`);
    }
  } catch (e) {
    const out = (e.stdout || e.stderr || "").toString();
    /**
     * ⚠ "Stale" and "the checker could not run" are different failures and must
     * not share a message. The notices census shells out to `cargo metadata`,
     * which on the Linux host exists only in the build box — so running it
     * without cargo reported perfectly current files as stale, which is the kind
     * of wrong diagnosis that costs an hour. (It is routed into the box above now;
     * this stays for a cargo that is there but broken.)
     */
    if (/cargo metadata` failed|command not found|ENOENT/.test(`${out}\n${e.code ?? ""}\n${e.message ?? ""}`)) {
      fail(
        `the ${what} check could not RUN here (not that it failed)`,
        `It needs \`cargo\`, reached ${noticesViaBox ? `in the '${CONTAINER}' distrobox` : "on this host"}, and that did not work.\n` +
          "  ⛔ Do NOT cut from inside the build box to get round it: sibling fetches fail there. Cut on the HOST:\n" +
          "    node tools/release.mjs patch      (every release is a patch; the cut sends only this check into the box)",
      );
    }
    fail(`${what} generated files are stale`, out.trim().split("\n").slice(-3).join("\n  "));
  }
}

/**
 * ⚠⚠ The release document, against the REGISTRY.
 *
 * Its own step rather than a row in the loop above, because that loop reports
 * every failure as "generated files are stale" unless the message matches its
 * cargo pattern — and this checker's other outcome is "the sibling repo is not
 * checked out", which is not staleness and must not be described as it. That is
 * the same distinction the comment in step 2 was written for.
 */
step(3, "release document vs the registry");
if (!existsSync("tools/release-doc.mjs")) {
  console.log("  no tools/release-doc.mjs — skipped");
} else {
  try {
    run("node", ["tools/release-doc.mjs", "--check"], { quiet: true });
    console.log("  RELEASE.md agrees with the registry");
  } catch (e) {
    const out = (e.stdout || e.stderr || "").toString();
    const status = e.status ?? e.code;
    if (status === 2) {
      fail(
        "the release-document check could not RUN here (not that it failed)",
        out.trim().split("\n").slice(0, 3).join("\n  "),
      );
    }
    fail(
      "RELEASE.md disagrees with the published registry",
      out.trim().split("\n").slice(0, 6).join("\n  ") +
        "\n  This file gates the release; a wrong state here sends the next session to build what exists.",
    );
  }
}

/**
 * ⛔⛔ The release ships the DECIDED open-source licence, stated identically everywhere. Sequence is
 * open source from 0.6.4 under Apache-2.0 (2026-10-10): the compiled-in licence must be it,
 * the root `LICENSE` must be the same bytes, and `NOTICE` must exist. Before every write, like every
 * other check here. `src/licenceGuard.test.ts` holds each refusal and runs it on the real tree.
 */
step("3b", "licence");
{
  const why = licenceRefusalIn(".");
  if (why) {
    fail(
      why,
      "The licence comes from amalgative-support (licence/eula/products.json, licence/eula/licences/);\n" +
        "  re-run its licence/tools/sync.mjs here, and keep NOTICE at the root.",
    );
  }
  console.log("  Apache-2.0; LICENSE and NOTICE match the app");
}

step(4, "changelog");
if (!existsSync("CHANGELOG.md")) fail("no CHANGELOG.md", "Every release must say what changed. Create one.");
const changelog = readFileSync("CHANGELOG.md", "utf8");
const unreleased = changelog.split(/^## Unreleased\s*$/m)[1]?.split(/^## /m)[0] ?? "";
/**
 * What counts as a note.
 *
 * ⚠⚠ **The first version of this counted the `---` separator as a note, so an
 * entirely empty Unreleased section reported "1 line(s) of notes" and the gate
 * passed.** A guard that cannot fail is not a guard — and this one would have
 * waved through the first release of every app, which is exactly the release
 * whose changelog matters most.
 *
 * So: drop the `### Added` style headings, drop horizontal rules, and drop any
 * line with no word characters in it at all.
 */
const notes = unreleased
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !/^#{1,4}\s/.test(l) && !/^-{3,}$/.test(l) && /\w/.test(l))
  .join("\n")
  .trim();
if (!notes) {
  fail(
    "CHANGELOG.md's ## Unreleased section is empty",
    "⚠ Write it for a TESTER — what changed for them, not which module moved.\n  `Removed` is the one never to skip: step 6 refuses a surface removal it does not mention.",
  );
}
console.log(`  ${notes.split("\n").length} line(s) of notes`);

/* -- the version ---------------------------------------------------------- */

step(5, "version");
const v = JSON.parse(readFileSync("version.json", "utf8"));

/*
 * ⚠ TODAY in the STUDIO'S zone, not UTC and not the clock of whoever is running this. `releasedOn`
 * dates the release — the start screen, About and the update manifest's `pub_date` all read it —
 * and the UTC form (`toISOString().slice(0, 10)`) stamped a Pacific evening release with TOMORROW,
 * measured in this repo at 17:13 -07:00. Until 0.6.4 it also started the 120-day beta expiry clock,
 * so a release dated a day early shortened every tester's window; Sequence is open source from 0.6.4
 * and its builds do not expire (decided 2026-10-10), so now it is only the wrong date — still wrong.
 */
const today = localDate();

/*
 * ⚠⚠ Existing tags are an INPUT, because whether this number has already shipped decides whether
 * a channel change moves the patch. A copy of `0.5.0` may be installed; offering it `0.5.0 RC`
 * offers it a version it already has, and nothing is ever installed again.
 */
const releaseTags = run("git", ["tag", "-l", "v*"], { quiet: true }).split("\n").filter(Boolean);

let plan;
try {
  plan = planRelease(v, bump, releaseTags, today);
} catch (e) {
  // ⚠ planRelease's message IS the refusal, written for the person cutting the release — it names
  // the bump to use instead. Passing it through beats re-wording it here.
  fail(String(e instanceof Error ? e.message : e), "See versioning.md.");
}
const next = plan.next;
const from = canonicalOf(v);
const to = plan.to;
console.log(`  ${from}  ->  ${to}   (${plan.toDisplay}, released ${next.releasedOn})`);

if (run("git", ["tag", "-l", `v${to}`], { quiet: true }).trim()) {
  fail(`tag v${to} already exists`, "A published version is never re-cut. Bump again.");
}

/* -- the public surface --------------------------------------------------- */

step(6, "public surface");
/**
 * ⚠ Each app exposes `npm run surface`, which WRITES `surface.json`. It is a
 * script rather than a shared importer because the three apps cannot all load
 * their own code the same way: Editor and Sequence run it under `tsx`, and Draft
 * cannot — its registry transitively imports `manifold-3d`, whose `.wasm` Node
 * refuses to resolve — so it runs the census under vitest, which already has
 * Vite's resolution. The release script should not know or care which.
 */
const hasSurface = JSON.parse(readFileSync("package.json", "utf8")).scripts?.surface;
if (!hasSurface) {
  console.log("  no `npm run surface` script — skipped (see versioning.md §4.1)");
} else {
  /*
   * ## ⛔⛔ THE BASELINE IS THE LAST RELEASE TAG, AND UNTIL 2026-09-14 IT WAS THE WORKING TREE
   *
   * This step is described in its own comment as "THE RULE THIS SCRIPT EXISTS TO ENFORCE": a
   * patch is fixes only, so a patch that adds a command must be refused. **It could never fire.**
   * It read `surface.json`, ran `npm run surface`, and compared the two — but step 2 above has
   * already REFUSED to continue unless `surface.json` is in sync, and `npm test` enforces the same
   * thing on every commit. So the two sides were identical by construction, every time, and the
   * guard reported "unchanged" no matter what had happened since the last release.
   *
   * ⚠⚠ Measured, not reasoned: with seven actions added since `v0.5.0-beta.2` — checkForUpdates,
   * the two calendar actions, three interchange actions and openDemo — a `patch` dry run printed
   * `public surface: unchanged` and passed. The one check standing between a release and a
   * mislabelled version number had been answering a question about nothing.
   *
   * ▶ The question is "what changed SINCE THE LAST RELEASE", so the baseline has to come from the
   * last release: `git show <tag>:surface.json`. The working tree is one side of that comparison,
   * never both.
   */
  // ⚠ By NUMBER — a string sort put 0.6.10 before 0.6.9. See newestReleaseTag.
  const previous = newestReleaseTag(releaseTags)?.replace(/^v/, "");
  let baseline = null;
  if (previous) {
    try {
      baseline = run("git", ["show", `v${previous}:surface.json`], { quiet: true });
    } catch {
      // ⚠ A release older than the census itself has none — not an error, and not a silent pass:
      // it is reported, because "no baseline" and "no change" must never look the same.
      baseline = null;
    }
  }
  const now = readFileSync("surface.json", "utf8");
  if (baseline === null) {
    console.log(previous ? `  v${previous} has no surface.json — nothing to compare against` : "  no previous release — census recorded");
  } else {
    /*
     * ## ⚠⚠⚠ A REPORT, NOT A GATE — owner, 2026-09-21
     *
     * Decided 2026-09-21: whatever the work — fixes or new scope — it ships as the next
     * version, 0.7.2, 0.7.3, 0.7.4 and so on. Every release is a `patch`, on every channel. This used to
     * REFUSE a release-channel patch that moved the surface (the 2026-09-14 scoping below the
     * old comment kept it for `release` and reported on beta); under the new policy that refusal
     * would stop the first 1.0.x carrying a feature, so it is gone on every channel. What
     * changed is printed in full — every id, removals first — and the release goes on.
     *
     * ⚠⚠ ONE refusal is kept: a REMOVAL (an action an agent calls, a panel, a settings path) that
     * CHANGELOG.md's `### Removed` is silent about. It was already the part this step called
     * "never silent"; now it cannot be skimmed past either. Writing the note is the fix and the
     * bump stays `patch`. Reasoning in tools/surfaceReport.mjs.
     */
    const diff = surfaceDiff(JSON.parse(baseline), JSON.parse(now));
    console.log(surfaceReport(diff, `v${previous}`));
    const why = surfaceRemovalRefusal(diff, changelog);
    if (why) {
      fail(
        why,
        "A removal breaks something a user or an agent already has: an action name, a panel, a saved setting.\n" +
          "  Say so under ### Removed in CHANGELOG.md's ## Unreleased, in words a tester understands, then re-run.\n" +
          "  The bump stays `patch` — every release is (PUBLISHING.md in Redline).",
      );
    }
  }
}

/* -- the tests ------------------------------------------------------------ */

step(7, "the gate (local)");
/*
 * ⛔ The FULL gate, run here — every step gate.yml runs (tests, production build, bundle audit,
 * cargo test/check, notices) via tools/local-gate.mjs. Decided 2026-10-06: Actions minutes are for
 * publishing and the gate runs locally, so the cut is where it must pass; gate.yml only runs by hand.
 */
if (DRY) {
  console.log("  skipped (--dry-run)");
} else {
  try {
    run("node", ["tools/local-gate.mjs"], { stdio: "inherit" });
    console.log("  green");
  } catch {
    // ⚠ No --force. A release script with an override is a release script that
    // gets overridden at 6pm on a Friday.
    fail("the test suite failed", "Fix it. There is deliberately no way to skip this.");
  }
}

if (DRY) {
  console.log(`\nrelease: DRY RUN — every check passed. ${from} -> ${to} would be cut.\n`);
  process.exit(0);
}

/* ═══ mutate ═══════════════════════════════════════════════════════════════ */

step(8, "writing");
writeFileSync("version.json", JSON.stringify(next, null, 2) + "\n");

/*
 * ## ⛔⛔ THE CHANGELOG HEADING IS WRITTEN **BEFORE** version-sync, AND THE ORDER IS THE POINT
 *
 * `version-sync` derives `isReleased` by looking for this version's heading in CHANGELOG.md — a
 * git tag cannot answer it, because a CI clone is SHALLOW and would report every released build as
 * unreleased. Run the generator first, as this script did until 2026-09-14, and it reads a
 * CHANGELOG that does not yet mention this version, writes `isReleased: false`, and that is what
 * gets committed AS the release. The next `npm test` then fails on the release commit itself —
 * the one commit where a red gate is most alarming and least explicable. Redline warned us; the
 * ordering was already wrong here.
 */
const heading = `## ${to} — ${next.releasedOn}`;
writeFileSync(
  "CHANGELOG.md",
  changelog.replace(
    /^## Unreleased\s*$/m,
    `## Unreleased\n\n### Added\n\n### Changed\n\n### Fixed\n\n### Removed\n\n---\n\n${heading}`,
  ),
);
console.log(`  CHANGELOG.md — ${heading}`);

/*
 * ⚠⚠ `--write`. Writing became OPT-IN on 2026-09-14, after an inverted entry guard made merely
 * IMPORTING version-sync rewrite the generated files — and this call site was not updated with it.
 * It failed here, at step 8, AFTER version.json and the CHANGELOG heading had been written and
 * BEFORE the commit and tag: a half-cut release, with the bumped number and the new heading loose
 * in the tree and nothing recording that a release had been attempted.
 * ⚠ Found by cutting a real release, not by a test — the dry run exits before step 8 by design,
 * so every check passed and the mutate half had never once been executed since the flag changed.
 */
run("node", ["tools/version-sync.mjs", "--write"], { quiet: true });
console.log("  version.json + generated targets");

/*
 * ## ⛔⛔ EVERY GENERATED FILE THAT EMBEDS THE VERSION, NOT JUST THE ONES version-sync OWNS
 *
 * `COMMAND_REGISTER.html` carries the version in its masthead, and the gate checks it for drift.
 * Cutting a release therefore made it stale AT THE MOMENT OF THE RELEASE COMMIT — measured:
 * `v0.5.1-beta` was tagged, and `npm test` on the tagged commit failed with
 * "register: COMMAND_REGISTER.html has DRIFTED". The tag was deleted and re-cut rather than
 * patched afterwards, because a tag that points at a red commit is worth exactly as much as the
 * gate that was supposed to stand behind it.
 *
 * ⚠ This is the SAME defect as the isReleased ordering two steps up, in a different file: a
 * generated artefact that depends on the version, regenerated everywhere except in the one script
 * that changes the version. Worth assuming there is a third.
 *
 * ⚠ The register tool also rewrites `register-ledger.json`. Verified before adding this: on a
 * version bump the ledger does not change at all — only the masthead string does.
 */
if (JSON.parse(readFileSync("package.json", "utf8")).scripts?.register) {
  run("npm", ["run", "register"], { quiet: true });
  console.log("  COMMAND_REGISTER.html");
}

step(9, "commit + tag");
/**
 * ⚠⚠ **`git add -A` in a tree a SECOND SESSION shares.** `NEXT_SESSION.md` says
 * never to do this by hand for exactly one reason: it commits the other
 * session's in-flight work. Here it is currently safe, and only because step 1
 * REFUSED a dirty tree — so everything uncommitted at this point was written by
 * the steps above.
 *
 * ⚠ "Currently safe" is not "safe". The window between step 1 and here is the
 * whole test suite and the version write, which is minutes; a file saved by
 * anyone else in that window lands in the RELEASE commit and under the tag,
 * silently. Narrowing it to the paths this script actually writes would be the
 * fix — left undone deliberately rather than papered over, because getting that
 * list wrong loses a generated file from the release instead.
 */
run("git", ["add", "-A"], { quiet: true });
run("git", ["commit", "-q", "-m", `release: ${to}`], { quiet: true });
run("git", ["tag", "-a", `v${to}`, "-m", `${to} — ${next.releasedOn}`], { quiet: true });
console.log(`  release: ${to}   tag v${to}`);

/* -- build + audit -------------------------------------------------------- */

if (NO_BUILD) {
  console.log("\n  --no-build: stopping before the bundle.\n");
} else {
  step(10, "build");
  run("npm", ["run", "build"], { stdio: "inherit" });

  step(11, "bundle audit");
  try {
    run("node", ["tools/bundle-audit.mjs"], { quiet: true });
    console.log("  clean");
  } catch (e) {
    // ⚠ AFTER the build and BEFORE anything is published: this is the last point
    // at which a bundle carrying something it should not can still be stopped.
    console.error((e.stdout || e.stderr || "").toString());
    fail("the bundle audit failed", "The tag is cut but nothing is published. Fix, then `git tag -d` and re-run.");
  }
}

/* ═══ done ═════════════════════════════════════════════════════════════════ */

console.log(`\nrelease: ${to} is tagged and built, and NOTHING IS PUBLISHED YET.\n`);
console.log("  next:");
console.log("    npm run tauri build          bundle the desktop artifacts");
console.log("    npm run publish:dry          check what would be uploaded");
console.log("    npm run publish:release      upload + write the update manifest");
/*
 * ⛔⛔ The push line is DERIVED from this checkout's `origin` and the release commit's author
 * (`releasePushAdvice`): releases come from the public repository only (decided 2026-10-10), and
 * its release.yml — run by hand with the tag since 2026-10-20; a tag push starts nothing — builds
 * the tag that repository holds. A checkout with no origin is told so, not crashed.
 */
let originPush = null;
try {
  originPush = run("git", ["remote", "get-url", "--push", "origin"], { quiet: true }).trim() || null;
} catch {
  originPush = null;
}
const headAuthor = run("git", ["log", "-1", "--format=%an <%ae>"], { quiet: true }).trim();
for (const l of releasePushAdvice(originPush, `v${to}`, headAuthor).lines) console.log(`    ${l}`);
console.log("");
console.log("  ⚠ Publishing is deliberately a separate step. A tag can be deleted;");
console.log("    an artifact somebody has already downloaded cannot.\n");
