import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(REPO, "tools", "setup-dreamhost.sh");
const src = readFileSync(SCRIPT, "utf8");

/**
 * `tools/setup-dreamhost.sh` — THE ONE SCRIPT NOBODY HERE MAY RUN.
 *
 * ## ⚠ Why a test over a shell script at all
 *
 * It generates SSH keys, prompts for a DreamHost password and writes a PRIVATE KEY into a GitHub
 * secret. **It is run by the maintainer, in their own terminal, and by nothing else** — so no test may execute
 * its body, and the usual "drive it and watch" is unavailable. What IS checkable is that the
 * properties it was chosen FOR are still there, and that a later re-copy has not undone them.
 *
 * ⚠ The GENERIC shell rules — it parses, `die` writes to stderr, no command substitution in an
 * unquoted heredoc, no `--body` for a key — moved to `src/shellScriptSafety.test.ts` on
 * 2026-09-14, which applies them to every `tools/*.sh` BY DISCOVERY. A second script arriving
 * with the same defect is the likely case; both of these were copied from Draft's.
 * What stays here is what is true of THIS script alone.
 *
 * ## ⛔⛔ THE PROPERTY THAT DECIDED WHICH SCRIPT TO COPY (2026-09-14)
 *
 * Three versions of this script existed in the family. A Redline session's — never committed, in a
 * scratch folder — defined `fail()` writing to STDOUT and called it from inside
 * `WEB_KEY="$(ensure_key …)"`. Command substitution CAPTURES stdout, so every failure message was
 * swallowed and `exit 1` exited only the subshell; `set -e` then killed the run with **no output at
 * all**. Reproduced verbatim before it was reported:
 *
 *     --- before ---
 *     ✓ progress message       ← stderr, shown
 *     SCRIPT EXIT=1            ← and nothing else
 *
 * ▶▶ **And it fired on the likeliest failure**: the only `fail` inside that function was *"your key
 * works, but that folder does not exist"* — exactly what happens when the site folder has not been
 * created yet. The one message the reader most needs was the one that could not print.
 *
 * ✅ Draft's copy cannot have it: `die()` writes to stderr, and `setup_user` is called as a
 * STATEMENT returning through a global. **That is why this file is a copy of Draft's**, and these
 * two facts are asserted rather than trusted, because a future re-copy could quietly reintroduce it.
 *
 * ⚠ The other reason for a test: this is a COPY, and the family's most-repeated defect is a stale
 * one. A re-copy from Draft that forgot to re-adapt would silently point Sequence's setup at
 * `draft.amalgative.com` and write Sequence's secrets into Draft's repo.
 */

test("⛔⛔ no helper that can `die` is called inside a command substitution", () => {
  // The structural half of the same defect, and the half a `>&2` alone does not fix: a function
  // that exits from inside `$( )` exits the SUBSHELL. Draft's returns through a global instead.
  for (const fn of ["setup_user", "ensure_key"]) {
    assert.ok(
      !new RegExp(`\\$\\(\\s*${fn}\\b`).test(src),
      `${fn} is called inside $( ) — its exit would only end the subshell, and its message would be captured`,
    );
  }
  // ⚠ CONTROL — `setup_user` really is called, so the check above is not passing vacuously.
  assert.match(src, /^\s*setup_user "\$\w+" "\$\w+"$/m, "setup_user must be called as a statement");
});

test("⛔⛔ it is adapted for SEQUENCE — a stale re-copy from Draft would point at the wrong site", () => {
  // The family's most-repeated defect is a stale copy. A re-copy that forgot to re-adapt would
  // write Sequence's secrets into Draft's repo and set up Draft's web folder.
  // ⚠ The repository the secrets go to is READ from the checkout's own remote (`gh repo view`, no
  // argument) — so a re-copy cannot carry Draft's repository in, and no repository name is written in
  // the script at all (this file is published; the private names are not).
  assert.match(
    src,
    /ask "GitHub repo" "\$\(cd "\$\(dirname "\$0"\)" && gh repo view --json nameWithOwner -q \.nameWithOwner/,
    "the default repo must be read from THIS checkout's remote",
  );
  assert.doesNotMatch(src, /ask "GitHub repo" "[\w.-]+\/[\w.-]+"/, "a repository name is written in as the default");
  assert.match(src, /sequence\.amalgative\.com/, "the web site must be Sequence's");
  // ⛔ The accounts and the server are NOT in this script any more (owner's ruling, 2026-10-13): its
  // defaults come from the untracked tools/hosting.local.json. Pinned by the questions asking for
  // them, so a re-copy from Draft that brings literal defaults back goes red here — and the
  // repository-wide scan in `hostingConfig.test.ts` names the account it brought.
  assert.match(src, /^LOCAL_SETTINGS="\$\(cd "\$\(dirname "\$0"\)" && pwd\)\/hosting\.local\.json"$/m, "the defaults must come from the untracked local file");
  for (const [question, key] of [
    ["DreamHost SERVER for these sites", "host"],
    ["SSH user for sequence.amalgative.com", "web.user"],
    ["SSH user for dl.amalgative.com", "downloads.user"],
  ]) {
    assert.ok(src.includes(`$(ask "${question}" "$(local_setting ${key})")`), `"${question}" must default to ${key} from the local file, not a literal`);
  }

  // ⛔ THE DISCRIMINATOR. Draft's name may legitimately appear in PROSE — this file says outright
  // that it was copied from Draft — so the check is on the executable lines only.
  const code = src.split("\n").filter((l) => !/^\s*#/.test(l) && l.trim() !== "");
  const stale = code.filter((l) => /draft\.amalgative\.com|[\w-]+\/\w*draft\b/i.test(l));
  assert.deepEqual(stale, [], "an executable line still names Draft's site or repo");
});

test("⛔⛔ what the script CLAIMS publishes must match the workflows that exist", () => {
  /**
   * ## ⚠⚠ THE FIRST VERSION OF THIS TEST ROTTED IN ONE COMMIT — deliberately, and it worked
   *
   * It asserted a fixed sentence ("NOTHING YET") and that `web-deploy.yml` was ABSENT, with a
   * comment saying it should fail the day the workflow landed and be updated in the same commit.
   * It did exactly that, within the hour. ▶▶ But a pin that has to be hand-edited every time the
   * tree moves is a pin somebody eventually edits WITHOUT re-reading the prose — so this derives
   * the expectation from the tree instead.
   *
   * ⛔ Draft's copy of this script ends by telling the reader the web preview publishes on the
   * next push and offering `gh workflow run web-deploy.yml`. That was FALSE in Sequence for as
   * long as the workflow did not exist, and copying it verbatim would have shipped a confident
   * instruction for a workflow that was not there. It is true now, and the script says so — but
   * only because this decides which, rather than either of us remembering.
   */
  assert.equal(existsWorkflow("release.yml"), false, "obsolete release.yml must be removed");
  assert.equal(existsWorkflow("web-deploy.yml"), true, "web-deploy.yml must exist");
  assert.equal(existsWorkflow("linux.yml"), true, "linux.yml must exist");
  assert.equal(existsWorkflow("windows.yml"), true, "windows.yml must exist");
  assert.match(src, /GitHub Pages/, "script should note web preview deploys to GitHub Pages");
  assert.match(src, /web-deploy\.yml/, "script should name web-deploy.yml");
  assert.match(src, /GitHub Releases/, "script should note desktop installers publish to GitHub Releases");
  assert.match(src, /linux\.yml/, "script should name linux.yml");
  assert.match(src, /windows\.yml/, "script should name windows.yml");
});

function existsWorkflow(name: string): boolean {
  try {
    statSync(join(REPO, ".github", "workflows", name));
    return true;
  } catch {
    return false;
  }
}

test("⛔⛔ the ssh-copy-id failure NAMES BOTH CAUSES — it must not guess at one", () => {
  /**
   * ## The measurement that forced this (2026-09-14)
   *
   * The web user failed at `ssh-copy-id` with a password its owner was certain of. Draft's original
   * message asserted snag (a) — *"a WRONG PASSWORD … it is NOT the symptom of an SFTP-only user"* —
   * and sent the reader to re-type something that was never wrong.
   *
   * ▶▶ **`ssh-copy-id` authenticates AND THEN RUNS A SHELL COMMAND** to append to
   * `~/.ssh/authorized_keys`. Those two halves fail differently. An account with SFTP access and no
   * shell accepts the password and then cannot run the command — snag (c), which the script's own
   * header describes and its error message denied.
   *
   * ⚠ Measured alongside it: the downloads user and a third account authenticated from the same machine
   * seconds later, both with `/bin/bash` and a real `~/.ssh`. So the host, the network and the key
   * format were all exonerated, and the script now says so automatically before guessing.
   */
  assert.ok(
    !/see snag \(a\) at the top of this script/.test(src),
    "the single-cause message is back — it blames a wrong password for a failure that is usually SFTP-only",
  );
  assert.match(src, /PubkeyAuthentication=no/, "it must give the ONE command that separates the two causes");
  assert.match(src, /SHELL_OK/, "and say what a working shell looks like");
  assert.match(src, /SFTP-ONLY \(snag c\)/, "snag (c) must be offered as a cause, not just described in the header");
  assert.match(src, /Permission denied' *the password really is being rejected \(snag a\)/, "and snag (a) kept as the other");

  // ⚠ The evidence line: if another DreamHost key on this machine logs in, the host and the key
  // format are not the problem. Verified working against the real keys before being committed.
  assert.match(src, /already logs in to \$HOST from this machine/, "it must exonerate the host automatically when it can");
  assert.ok(
    /case "\$other" in \*\.pub\) continue ;; esac/.test(src),
    "the evidence loop must skip .pub files, or it tries to authenticate with a public key",
  );
});

