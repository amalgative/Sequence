import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(REPO, "tools", "setup-signing-key.sh");
const src = readFileSync(SCRIPT, "utf8");

/**
 * `tools/setup-signing-key.sh` — C1, AND THE ONE MISTAKE THAT CANNOT BE UNDONE.
 *
 * ⚠ The generic shell rules live in `src/shellScriptSafety.test.ts`, applied to every `tools/*.sh`.
 * This file holds what is true of THIS script alone, and all of it is about ORDER and REFUSAL.
 *
 * ## ⛔⛔ WHY THE ORDER IS THE WHOLE CORRECTNESS
 *
 * Losing the private half is unrecoverable: every build trusts exactly one public key, so without
 * it no future build can be signed for anyone already running one. **And it fails silently** — the
 * app checks for updates forever and installs none. So the script's value is not what it does but
 * what it refuses to do, and in which order it refuses.
 *
 * ⚠ Ported from Redline `9ca503a9`, which carries two corrections this session
 * found by reading their earlier copy. The passphrase check below is one of them: it is not a
 * nicety, it is the difference between a typo surfacing now and surfacing as a CI signing error
 * days later that nobody connects to it.
 */

const positionOf = (needle: RegExp) => {
  const m = needle.exec(src);
  assert.ok(m, `not found in the script: ${needle}`);
  return m!.index;
};

test("⛔⛔ the passphrase is VERIFIED BEFORE any secret is written", () => {
  /**
   * The passphrase is typed twice — once to `tauri signer generate`, once for the CI secret. A typo
   * between them leaves a GOOD key and a WRONG secret, and the failure lands much later as a CI
   * signing error. So the script signs a throwaway file with the key and the second copy, and
   * stops if it does not unlock.
   *
   * ⛔ Pinned by POSITION, not presence. A check that ran AFTER the secrets were set would still
   * "verify the passphrase" and would have already written the wrong one to GitHub.
   */
  const check = positionOf(/tauri signer sign -f "\$KEY" -p "\$PASS"/);
  const firstSecret = positionOf(/gh secret set/);
  assert.ok(check < firstSecret, "the passphrase check must run BEFORE the first `gh secret set`");
  assert.match(src, /does NOT unlock/, "and say plainly what failed");
  assert.match(src, /nothing was saved to GitHub/, "and that nothing was written");
});

test("⛔⛔ it refuses to overwrite an existing key, and to replace a configured one", () => {
  // Two different irreversibles. Overwriting the FILE destroys the only copy; replacing the key in
  // `tauri.conf.json` strands everyone running a build that trusts the old one.
  assert.match(src, /\[ -e "\$KEY" \] && die/, "an existing key file must stop the script outright");
  assert.match(src, /will not overwrite a key/, "and say so");
  assert.match(src, /Replacing it strands everyone running a build that trusts it/, "replacing a configured key must be explained, not just confirmed");
});

test("⛔ the backup stop comes before the secrets, and names the way out", () => {
  // ⚠ A "have you backed it up?" that ran after the secrets were set would be a question whose
  // only honest answer changes nothing.
  const backup = positionOf(/have you backed it up somewhere that survives/);
  assert.ok(backup < positionOf(/gh secret set/), "the backup confirmation must precede any secret");
  // ⚠ Declining leaves the key ON DISK, so a re-run hits the no-overwrite refusal above. The exit
  // must name that remedy or the second run reads as a different problem — this session's review.
  assert.match(src, /move it aside/, "the declined-backup exit must name the re-run remedy");
});

test("⚠⚠ it writes only the PUBLIC half to the repo, and never prints the private one", () => {
  assert.match(src, /c\.plugins\.updater\.pubkey\s*=\s*pub/, "the public half goes into tauri.conf.json");
  assert.match(src, /\$KEY\.pub/, "read from the .pub file, not from the private key");
  assert.match(src, /was never printed/, "and it must say the private half was not printed");
  // ⛔ The private key reaches exactly one place: `gh secret set` on stdin.
  const privateUses = src.split("\n").filter((l) => /"\$KEY"/.test(l) && !/\$KEY\.pub/.test(l));
  for (const line of privateUses) {
    assert.ok(
      /-e |-f |die |chmod|gh secret set|tauri signer|KEY=/.test(line),
      `the private key appears somewhere unexpected: ${line.trim()}`,
    );
  }
});

test("⛔ it is adapted for SEQUENCE — a stale port would key the wrong product", () => {
  // Each app gets its OWN key, so one leak cannot affect both. A copy still naming Redline's repo
  // would set Sequence's secrets on THEIR repository.
  // ⚠ The default is READ from the checkout's own remote (`gh repo view`, no argument), so a stale
  // port cannot carry another product's repository in — and no repository name is written at all.
  assert.match(
    src,
    /ask "GitHub repo" "\$\(gh repo view --json nameWithOwner -q \.nameWithOwner/,
    "the default repo must be read from THIS checkout's remote",
  );
  assert.doesNotMatch(src, /ask "GitHub repo" "[\w.-]+\/[\w.-]+"/, "a repository name is written in as the default");
  assert.match(src, /sequence-updater\.key/, "and the key file must be Sequence's");
  const code = src.split("\n").filter((l) => !/^\s*#/.test(l) && l.trim() !== "");
  const stale = code.filter((l) => /redline/i.test(l));
  assert.deepEqual(stale, [], "an executable line still names Redline");
});

test("⚠⚠ it says the plugin must NOT be registered before this has run", () => {
  /**
   * Redline measured it in the plugin's source: `tauri-plugin-updater` PANICS AT STARTUP when
   * `plugins.updater.pubkey` is absent — `Config.pubkey` is not optional. So registering the plugin
   * before the key exists does not degrade, it breaks the app on launch. The script is where
   * somebody will be standing when that ordering matters.
   */
  assert.match(src, /PANICS AT STARTUP/, "the panic must be stated where the key is generated");
  assert.match(src, /NOTHING HERE BUILDS TAURI/, "and that this repo cannot verify the rest by running it");
});

test("⛔⛔ moving where releases are built keeps the SAME key — said before the replace question", () => {
  /**
   * Decided 2026-10-10: after the open release, builds come from the public repository. Every
   * installed copy trusts the one public key in `tauri.conf.json`, whichever repository built the
   * update, so moving the builds means the same private half set on the new repository — and
   * running this script there would offer to REPLACE the key, stranding every installed copy.
   * The warning must be on screen before the `replace it anyway?` answer is typed, not after.
   */
  const warn = positionOf(/Releases moving to another repository\? Do NOT replace the key/);
  const replace = positionOf(/confirm "replace it anyway\?"/);
  assert.ok(warn < replace, "the moving-repository warning must come before the replace confirmation");
  assert.ok(warn > positionOf(/already carries an updater key/), "and inside the branch that found a configured key");
  assert.match(src, /TAURI_SIGNING_PRIVATE_KEY \(the backed-up key file's contents\)/, "naming the secret and where its value comes from");
});
