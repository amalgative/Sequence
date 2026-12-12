import { test } from "node:test";
import assert from "node:assert/strict";
// ⛔⛔ Required, not decorative — the convention `mutationSweepKill.test.ts` set. Without it the
// bare runner is GREEN and `npm test` is RED at `tsc`, with ZERO tests run.
// @ts-expect-error — untyped tool module, imported so the REAL command shapes are tested
import { checkKey, checkVersionDir, sshConfigFrom, sshBackend } from "../tools/publishSsh.mjs";

/**
 * THE SSH PUBLISH BACKEND — COMMAND SHAPES, WITHOUT A SERVER.
 *
 * ## ⚠ What this file is and is not
 *
 * `tools/publishSsh.mjs` is ported from Redline `c6e2876` with its body
 * byte-identical, so this is NOT a test of logic nobody here wrote — it is a test that the port
 * ARRIVED INTACT and that the two properties `publish.mjs`'s refusals rest on still hold.
 *
 * ⛔⛔ **THE ONE THAT MATTERS IS `exists` THROWING.** `publish.mjs` treats "does this version path
 * already exist" as an immutability check, and version paths are immutable because an artefact that
 * changes under an installed app is the worst failure this system can have: the updater verified a
 * signature against bytes that are no longer there, and every diagnosis starts from a false premise.
 * ▶▶ **An ssh that fails for ANY reason must not read as "absent".** Exit 255 is ssh itself —
 * unreachable, key refused — and answering `false` there would let a publish overwrite a release it
 * simply could not see. That is the assertion this file exists for.
 *
 * ⚠ `run` is injected and records what WOULD be run, so nothing here touches a network, a key or a
 * server. Every case is about the command's SHAPE.
 */

/** Records every invocation and answers with a scripted exit status. */
function recorder(statuses: number[] | ((cmd: string, args: string[]) => number)) {
  const calls: { cmd: string; args: string[] }[] = [];
  let i = 0;
  const run = (cmd: string, args: string[]) => {
    calls.push({ cmd, args });
    return typeof statuses === "function" ? statuses(cmd, args) : (statuses[i++] ?? 0);
  };
  return { calls, run, joined: () => calls.map((c) => `${c.cmd} ${c.args.join(" ")}`) };
}

// ⚠ Placeholders: the real server and accounts are not in the repository (owner's ruling, 2026-10-13).
const CFG = { host: "host.example.invalid", user: "dl_user", root: "/home/dl_user/dl.amalgative.com" };

/* -- the key guard -------------------------------------------------------- */

test("⛔ a key that could escape the root, or break quoting, is REFUSED rather than escaped", () => {
  // Every remote path is single-quoted, so a key carrying a quote would break out of it. These are
  // always sanitised file names, so refusing is correct and escaping would be the fragile choice.
  for (const bad of ["", "/absolute", "a/../../etc/passwd", "..", "has'quote", "has\nnewline", "has\0nul"]) {
    assert.throws(() => checkKey(bad), /refusing unsafe key|empty key/, `checkKey accepted ${JSON.stringify(bad)}`);
  }
});

test("⚠ CONTROL — the keys we actually publish are ACCEPTED", () => {
  // ⛔ Without this the guard above could be refusing everything and every case would pass.
  for (const good of ["sequence/latest.json", "sequence/0.5.0-beta.2/Amalgative-Sequence-0.5.0-amd64.AppImage", "sequence/.htaccess"]) {
    assert.equal(checkKey(good), good);
  }
  // ⚠ A dot-segment that is part of a NAME is fine; only a whole `..` path segment is not.
  assert.equal(checkKey("sequence/0.5.0-beta.2/x..y.deb"), "sequence/0.5.0-beta.2/x..y.deb");
});

/* -- the environment ------------------------------------------------------ */

test("⚠⚠ the dl user wins over the web-preview user, and that is not a preference", () => {
  // A repo can already hold the WEB deploy's DREAMHOST_SSH_USER; dl.amalgative.com may belong to a
  // different DreamHost user. Reading the web one would publish a release to the wrong account.
  const { cfg } = sshConfigFrom({
    DREAMHOST_SSH_HOST: "h",
    DREAMHOST_SSH_USER: "web_user",
    DREAMHOST_DL_SSH_USER: "dl_user",
    DREAMHOST_DL_PATH: "/home/dl_user/dl.amalgative.com",
  });
  assert.equal(cfg.user, "dl_user");
});

test("⛔ a missing or relative path is NAMED, not defaulted", () => {
  const bare = sshConfigFrom({});
  assert.deepEqual(bare.missing.length > 0, true);
  assert.ok(bare.missing.some((m: string) => m.includes("DREAMHOST_SSH_HOST")));
  assert.ok(bare.missing.some((m: string) => m.includes("DREAMHOST_DL_PATH")));

  // ⚠ A relative root would resolve against the ssh login's home and publish somewhere nobody chose.
  const rel = sshConfigFrom({ DREAMHOST_SSH_HOST: "h", DREAMHOST_DL_SSH_USER: "u", DREAMHOST_DL_PATH: "relative/path" });
  assert.ok(rel.missing.some((m: string) => m.includes("absolute")), `a relative root must be refused: ${rel.missing}`);

  // ⚠ CONTROL — a complete environment reports NOTHING missing, or the check is just always-fail.
  const ok = sshConfigFrom({ DREAMHOST_SSH_HOST: "h", DREAMHOST_DL_SSH_USER: "u", DREAMHOST_DL_PATH: "/abs" });
  assert.deepEqual(ok.missing, []);
});

/* -- exists: the immutability check --------------------------------------- */

test("⛔⛔ exists() THROWS on an ssh failure — it must never read as 'absent'", async () => {
  const r = recorder([255]);
  const be = sshBackend(CFG, r.run);
  await assert.rejects(
    () => be.exists("sequence/0.5.0-beta.2/x.AppImage"),
    /ssh exit 255/,
    "an unreachable server read as 'not there' lets a publish overwrite a release it cannot see",
  );
});

test("⚠ exists(): 0 is present, 1 is absent — and those two ALONE", async () => {
  // ⛔ The pairing is the point. Asserting only the throw above would pass against a backend that
  // threw on everything and could never answer the question at all.
  assert.equal(await sshBackend(CFG, recorder([0]).run).exists("k"), true);
  assert.equal(await sshBackend(CFG, recorder([1]).run).exists("k"), false);
});

test("⚠ exists() quotes the remote path and joins it to the configured root", async () => {
  const r = recorder([1]);
  await sshBackend(CFG, r.run).exists("sequence/latest.json");
  assert.match(
    r.joined()[0],
    /ssh .*dl_user@host\.example\.invalid test -e '\/home\/dl_user\/dl\.amalgative\.com\/sequence\/latest\.json'/,
  );
});

/* -- put: the atomic write ------------------------------------------------ */

test("⛔⛔ put() uploads to .part and MOVES it into place — never straight to the real name", async () => {
  const r = recorder([0, 0, 0]);
  await sshBackend(CFG, r.run).put("sequence/latest.json", '{"product":"sequence"}');
  const [mkdir, scp, move] = r.joined();

  assert.match(mkdir, /mkdir -p '\/home\/dl_user\/dl\.amalgative\.com\/sequence'/, "the directory must be made first");
  assert.match(scp, /^scp .*:\/home\/dl_user\/dl\.amalgative\.com\/sequence\/latest\.json\.part$/, "upload must land on .part");
  assert.match(move, /chmod 644 .*\.part' && mv -f .*\.part' '.*\/sequence\/latest\.json'/, "then chmod and an atomic mv");

  // ⛔ THE DISCRIMINATOR: a half-uploaded installer must never be served under its real name, so the
  // real path may appear ONLY in the final move. A test that just counted three calls would miss it.
  assert.ok(!scp.includes("latest.json'"), "scp must not write the real name");
});

test("⛔ a failed upload throws and does NOT go on to move anything into place", async () => {
  const r = recorder([0, 1]); // mkdir ok, scp fails
  await assert.rejects(() => sshBackend(CFG, r.run).put("sequence/x.deb", "body"), /upload of sequence\/x\.deb failed/);
  assert.equal(r.calls.length, 2, "the mv must not be attempted after a failed scp");
});

test("⛔ a failed mkdir throws before a single byte is sent", async () => {
  const r = recorder([1]);
  await assert.rejects(() => sshBackend(CFG, r.run).put("sequence/x.deb", "body"), /mkdir .* failed/);
  assert.equal(r.calls.length, 1, "nothing may be uploaded into a directory that could not be made");
});

/* -- the identity ---------------------------------------------------------- */

test("⚠⚠ a key file is used with IdentitiesOnly=yes, so CI cannot pick another identity", async () => {
  // Redline's note, and it is a real CI failure mode: a runner with another SSH identity loaded will
  // offer it first and authenticate as the wrong user, or exhaust the server's auth attempts.
  const r = recorder([1]);
  await sshBackend({ ...CFG, keyFile: "/tmp/dl_key" }, r.run).exists("k");
  const args = r.calls[0].args;
  assert.deepEqual(args.slice(0, 5), ["-i", "/tmp/dl_key", "-o", "IdentitiesOnly=yes", "-o"]);
  assert.ok(args.includes("BatchMode=yes"), "BatchMode, or a missing key hangs CI on a password prompt");

  // ⚠ CONTROL — with no key file the -i must be ABSENT rather than empty, or ssh reads the next
  // argument as the key path.
  const r2 = recorder([1]);
  await sshBackend(CFG, r2.run).exists("k");
  assert.ok(!r2.calls[0].args.includes("-i"), "no key file means no -i at all");
});

test("⚠ commands are argument ARRAYS — no local shell is involved", () => {
  // The remote command is one string by necessity (ssh takes it that way); the LOCAL invocation must
  // not be, or a key that survived checkKey could still reach a shell.
  const r = recorder([1]);
  sshBackend(CFG, r.run).exists("k");
  assert.ok(Array.isArray(r.calls[0].args), "args must be an array");
  assert.equal(r.calls[0].cmd, "ssh", "the command itself is never a shell string");
});


/* -- rmDir: the one destructive command ----------------------------------- */

test("⛔⛔ rmDir() REFUSES anything that is not exactly <product>/<version>", () => {
  /*
   * A one-segment key is the PRODUCT ROOT, and `rm -rf` on it takes every release
   * ever published. A three-segment key is a file inside a version, which is a
   * half-withdrawal: the folder stays listed and the rest stays installable.
   */
  for (const bad of ["sequence", "sequence/0.6.0-beta/x.AppImage", "", "sequence/", "/sequence/0.6.0-beta"]) {
    assert.throws(() => checkVersionDir(bad), /refusing|exactly/, `must refuse ${JSON.stringify(bad)}`);
  }
  // ⚠ Wildcards, even though the remote command is single-quoted and no shell would expand them.
  assert.throws(() => checkVersionDir("sequence/0.6.0-*"), /wildcard/);

  // ⚠ THE CONTROL: the real shape is accepted, or this passes against a guard that refuses everything.
  assert.equal(checkVersionDir("sequence/0.6.0-beta"), "sequence/0.6.0-beta");
  assert.equal(checkVersionDir("sequence/1.0.0"), "sequence/1.0.0");
});

test("⛔⛔ rmDir() REFUSES AN ABSENT FOLDER — `rm -rf` succeeds at removing nothing", async () => {
  /*
   * This is the failure a withdrawal exists to prevent, arriving as a green tick:
   * a typo'd version prints "removed" while the bad build carries on serving.
   */
  const r = recorder([1]); // test -d says absent
  await assert.rejects(
    () => sshBackend(CFG, r.run).rmDir("sequence/0.6.0-bet"),
    /not published/,
    "an absent version must be an error, not a silent success",
  );
  assert.equal(r.joined().length, 1, "⛔ and nothing was removed — it stopped at the check");
});

test("⛔⛔ rmDir() THROWS on an ssh failure rather than treating it as absent", async () => {
  const r = recorder([255]);
  await assert.rejects(() => sshBackend(CFG, r.run).rmDir("sequence/0.6.0-beta"), /ssh exit 255/);
  assert.equal(r.joined().length, 1, "it does not go on to remove anything");
});

test("⚠ rmDir() checks, then removes — quoted, and joined to the configured root", async () => {
  const r = recorder([0, 0]);
  await sshBackend(CFG, r.run).rmDir("sequence/0.6.0-beta");
  const [check, remove] = r.joined();
  assert.match(check, /test -d '\/home\/dl_user\/dl\.amalgative\.com\/sequence\/0\.6\.0-beta'/);
  assert.match(remove, /rm -rf '\/home\/dl_user\/dl\.amalgative\.com\/sequence\/0\.6\.0-beta'/);
  assert.equal(r.joined().length, 2, "two commands, no more");
});

test("⛔ a failed remove throws — it never reports a withdrawal that did not happen", async () => {
  const r = recorder([0, 1]); // present, then rm fails
  await assert.rejects(() => sshBackend(CFG, r.run).rmDir("sequence/0.6.0-beta"), /could not remove/);
});
