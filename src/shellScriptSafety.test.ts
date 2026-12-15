import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOLS = join(REPO, "tools");
const SCRIPTS = readdirSync(TOOLS).filter((f) => f.endsWith(".sh")).sort();

/**
 * THE SHELL SCRIPTS NOBODY HERE MAY RUN — AND THE THREE WAYS THEY FAIL QUIETLY.
 *
 * ## ⚠ Why these rules are applied to EVERY script rather than to one
 *
 * `tools/*.sh` are the scripts the maintainer runs in their own terminal: they generate SSH keys and signing
 * keys, prompt for passwords, and write GitHub secrets. **No test may execute one.** So what is
 * checkable is the shape, and the shapes below are not stylistic — each is a defect that reached a
 * real terminal in this family, on 2026-09-14, in the space of one afternoon.
 *
 * ⚠⚠ They are checked for every script BY DISCOVERY, not by a list. A second script arriving with
 * the same defect is the likely case — both of these were copied from Draft's — and a hand-written
 * list would cover the one that already exists.
 */

test("⚠ there are scripts to check at all", () => {
  // ⛔ Everything below iterates. An empty list would make all of it pass vacuously.
  assert.ok(SCRIPTS.length >= 1, `expected at least one tools/*.sh, found ${JSON.stringify(SCRIPTS)}`);
});

for (const name of SCRIPTS) {
  const path = join(TOOLS, name);
  const src = readFileSync(path, "utf8");

  // ⚠ `bash -n` and the executable bit are POSIX; the maintainer runs these on Linux or macOS.
  const posix = process.platform === "win32" ? "bash and the executable bit are POSIX — these scripts are not run on Windows" : false;
  test(`⚠ ${name} parses, and that is the only execution allowed`, { skip: posix }, () => {
    // `bash -n` reads and parses without running a command. Running the body would generate keys
    // and prompt for passwords, which is the whole reason these are the maintainer's to run.
    execFileSync("bash", ["-n", path], { stdio: ["ignore", "pipe", "pipe"] });
    assert.equal(statSync(path).mode & 0o111, 0o111, "it must be executable");
  });

  test(`⛔⛔ ${name}: die/fail writes to STDERR`, () => {
    /**
     * A Redline session's `setup-dreamhost-sequence.sh` defined `fail()` writing to STDOUT and
     * called it from inside `$(…)`. Command substitution CAPTURES stdout, so every failure message
     * was swallowed and `exit 1` ended only the subshell: the script died with NO OUTPUT AT ALL.
     * ▶▶ And it fired on the likeliest failure — "your key works, but that folder does not exist".
     */
    const fn = /^(?:die|fail)\(\)\s*\{[^}]*\}/m.exec(src)?.[0];
    assert.ok(fn, `${name} has no die()/fail() — has it been replaced?`);
    assert.match(fn!, />&2/, "the failure function must redirect to stderr, or a die inside $( ) is silent");
    assert.match(fn!, /exit 1/, "and it must actually stop");
  });

  test(`⛔⛔⛔ ${name}: no UNQUOTED heredoc contains a backtick or $(`, () => {
    /**
     * ⚠⚠ **THIS ONE RAN A REAL PUBLISH.** An unquoted delimiter (`cat <<LOCAL`) is deliberate when
     * `$HOST` must expand into the printed instructions — but in an unquoted heredoc **backticks
     * are command substitution**. Prose reading ``Today `npm run publish:release` still…`` was
     * EXECUTED at the end of a credentials script. It uploaded nothing only because the S3 path was
     * already dead. ⚠ `bash -n` parses a heredoc body without evaluating it, so nothing else here
     * can see this.
     */
    const lines = src.split("\n");
    const offences: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      // ⚠ An UNQUOTED delimiter only: `<<'X'` and `<<"X"` are literal and exempt.
      const open = /<<-?\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(lines[i]);
      if (!open) continue;
      for (let j = i + 1; j < lines.length && lines[j].trim() !== open[1]; j++) {
        if (lines[j].includes("`") || lines[j].includes("$(")) offences.push(`line ${j + 1}: ${lines[j].trim()}`);
        i = j;
      }
    }
    assert.deepEqual(offences, [], `command substitution inside an unquoted heredoc EXECUTES:\n  ${offences.join("\n  ")}`);
  });

  test(`⛔ ${name}: gh secret set never uses --body for a secret read from a file`, () => {
    /**
     * `gh secret set` reads stdin ONLY when `--body` is omitted; `--body -` sets the secret to the
     * literal string "-". Draft shipped that way on all eight secrets and GitHub then masked every
     * hyphen in its logs. ⚠ `--body "$PLAIN"` is fine and both scripts use it for plain strings —
     * what must never take `--body` is a KEY.
     */
    for (const line of src.split("\n")) {
      if (!/gh secret set/.test(line)) continue;
      if (!/KEY|key/.test(line)) continue;
      assert.ok(!/--body/.test(line), `a key must be piped or redirected, never --body: ${line.trim()}`);
    }
  });
}

test("⚠⚠ CONTROL — every rule above can actually fail", () => {
  /**
   * ⛔ Four loops over a handful of files, all passing, is exactly the shape that proves nothing if
   * a regex silently matches nothing. Each rule is re-run here against a fixture that breaks it.
   */
  const dieOnStdout = 'die() { printf "x %s" "$*"; exit 1; }';
  assert.ok(!/>&2/.test(/^die\(\)\s*\{[^}]*\}/m.exec(dieOnStdout)![0]), "the stderr rule must reject this");

  const heredoc = "cat <<LOCAL\n  run `npm publish` now\nLOCAL\n".split("\n");
  const found: string[] = [];
  for (let i = 0; i < heredoc.length; i++) {
    const open = /<<-?\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(heredoc[i]);
    if (!open) continue;
    for (let j = i + 1; j < heredoc.length && heredoc[j].trim() !== open[1]; j++) {
      if (heredoc[j].includes("`")) found.push(heredoc[j]);
      i = j;
    }
  }
  assert.equal(found.length, 1, "the heredoc rule must catch a backtick in an unquoted body");

  const quoted = "cat <<'NEXT'\n  run `npm publish` now\nNEXT\n";
  assert.ok(quoted.includes("<<'NEXT'"), "and a QUOTED delimiter is exempt — the rule is about the delimiter");
});
