import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// ⛔⛔ Required, not decorative — without it the bare runner is GREEN and `npm test` is RED at `tsc`.
// @ts-expect-error — untyped tool module, imported so the REAL rule is tested
import { PUBLIC_REPO, PUBLIC_AUTHOR, githubRepoOf, releasePushAdvice } from "../tools/releasePlan.mjs";
import { EULA } from "./licensing/eula";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * WHERE A RELEASE TAG IS PUSHED — `releasePushAdvice` in `tools/releasePlan.mjs`.
 *
 * ⛔⛔ Decided 2026-10-10: after the open release, builds and releases come FROM the public
 * repository, authored `Amalgative <support@amalgative.com>`. Its `release.yml`, run by hand with
 * the tag (a tag push starts nothing since 2026-10-20), builds that tag and publishes to
 * dl.amalgative.com — so the push line `release.mjs` prints is derived from the checkout's own
 * `origin`, and refused for anything else.
 *
 * ⚠ The URLs below that are not the public repository are invented (`example-owner/...`): this
 * file is published, and no private repository name belongs in it.
 */

const TAG = "v0.6.4";

test("⛔⛔ THE PUBLIC REPOSITORY IS ONE ADDRESS — the release tool's copy is the Help menu's", () => {
  // The issue link (Help ▸ Open an Issue on GitHub…) and the release tool must name the same
  // repository; eula.ts is vendored, so releasePlan.mjs holds a copy and this holds them together.
  assert.equal(PUBLIC_REPO, EULA.publicRepo);
  assert.equal(PUBLIC_REPO, "https://github.com/amalgative/Sequence");
  assert.equal(PUBLIC_AUTHOR, "Amalgative <support@amalgative.com>");
});

test("githubRepoOf reads every form of a GitHub remote, and nothing that is not one", () => {
  for (const url of [
    "https://github.com/amalgative/Sequence",
    "https://github.com/amalgative/Sequence.git",
    "https://github.com/amalgative/Sequence/",
    // A credential-helper user in the URL (`https://<user>@github.com/...`), built so this file
    // carries no e-mail-shaped text for the public snapshot's scan to flag.
    `https://x-access-token${"@"}github.com/amalgative/Sequence.git`,
    "git@github.com:amalgative/Sequence.git",
    "ssh://git@github.com/amalgative/Sequence.git",
    "  https://github.com/AMALGATIVE/sequence  ",
  ]) {
    assert.equal(githubRepoOf(url), "amalgative/sequence", url);
  }
  for (const url of [
    "https://gitlab.com/amalgative/Sequence.git",
    "https://github.com.example.invalid/amalgative/Sequence",
    "https://github.com/amalgative",
    "https://github.com/amalgative/Sequence/tree/main",
    "/srv/git/Sequence.git",
    "",
    null,
    undefined,
  ]) {
    assert.equal(githubRepoOf(url), null, String(url));
  }
});

test("⛔⛔ a checkout whose origin is NOT the public repository is told not to push the tag", () => {
  for (const origin of [
    "https://github.com/example-owner/example_private.git",
    "git@github.com:example-owner/Sequence.git", // same NAME, another owner — a fork is not the public repo
    "https://github.com/amalgative/Sequence-old.git", // a prefix is not a match
    "https://gitlab.com/amalgative/Sequence.git",
    null,
  ]) {
    const a = releasePushAdvice(origin, TAG, PUBLIC_AUTHOR);
    assert.equal(a.ok, false, `${origin}: pushing from here would release from the wrong repository`);
    const text = a.lines.join("\n");
    assert.doesNotMatch(text, /git push/, `${origin}: no push command may be offered`);
    assert.match(text, /do NOT push v0\.6\.4/);
    assert.ok(text.includes(PUBLIC_REPO), "it names where the release belongs");
    assert.ok(text.includes(origin ?? "(none)"), "and what this checkout's origin actually is");
  }
});

test("⛔ the public repository with a commit NOT authored as Amalgative is refused too", () => {
  for (const author of ["Some Person <person@example.com>", "Amalgative <someone@example.com>", "", "amalgative <support@amalgative.com>"]) {
    const a = releasePushAdvice("https://github.com/amalgative/Sequence.git", TAG, author);
    assert.equal(a.ok, false, `authored ${JSON.stringify(author)}`);
    assert.doesNotMatch(a.lines.join("\n"), /git push/);
    assert.ok(a.lines.join("\n").includes(PUBLIC_AUTHOR), "it names the identity a public commit carries");
  }
});

test("▶ the public repository, authored as Amalgative: push the branch and the tag to origin", () => {
  for (const origin of ["https://github.com/amalgative/Sequence.git", "git@github.com:amalgative/Sequence.git"]) {
    const a = releasePushAdvice(origin, TAG, PUBLIC_AUTHOR);
    assert.equal(a.ok, true, origin);
    assert.deepEqual(a.lines, ["git push origin HEAD && git push origin v0.6.4"]);
  }
});

test("⛔ the README links the PUBLIC repository, and no other one", () => {
  // A copy of the source (a tarball, a fork) must still say where the project lives and where to
  // report a problem — and the address must be the one the Help menu's issue link uses.
  const readme = readFileSync(join(REPO, "README.md"), "utf8");
  const links = [...readme.matchAll(/https:\/\/github\.com\/[^\s)>\]]+/g)].map((m) => m[0]);
  assert.ok(links.length >= 2, `the README names the repository and its issues: ${links.join(", ")}`);
  for (const l of links) {
    assert.equal(githubRepoOf(l.replace(/\/issues$/, "")), githubRepoOf(PUBLIC_REPO), `${l} is not the public repository`);
  }
  assert.ok(links.includes(`${PUBLIC_REPO}/issues`), "the issues link");
});

test("⛔ release.mjs prints the DERIVED advice — no written-in push line, origin read from git", () => {
  const src = readFileSync(join(REPO, "tools", "release.mjs"), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(code, /import \{[^}]*\breleasePushAdvice\b[^}]*\} from "\.\/releasePlan\.mjs"/);
  assert.match(code, /releasePushAdvice\(originPush, `v\$\{to\}`, headAuthor\)/, "and it is actually called with the tag");
  assert.match(code, /\["remote", "get-url", "--push", "origin"\]/, "origin's PUSH url, read from git");
  assert.match(code, /\["log", "-1", "--format=%an <%ae>"\]/, "the release commit's author, read from git");
  assert.doesNotMatch(code, /git push origin v\$\{to\}/, "the old unconditional push line");
});
