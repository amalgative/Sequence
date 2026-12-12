/**
 * ## Publishing to dl.amalgative.com over SSH — DreamHost web hosting
 *
 * ⛔⛔ **PORTED FROM Redline's `main:tools/publishSsh.mjs` (c6e2876) ON
 * 2026-09-14, AND EVERYTHING BELOW THE IMPORTS IS BYTE-IDENTICAL TO IT ON PURPOSE.**
 * Put Sequence-specific notes in THIS HEADER and nowhere else. `publish.mjs` is already
 * "vendored into three repositories" by its own docblock and the copies have since
 * diverged — Redline's is 33,468 bytes and this repo's 28,427 — which is how the family
 * ends up with one fact and three answers. A file that can be diffed clean against its
 * source is the only kind that gets re-synced.
 *
 * ⚠⚠ **WHY THIS EXISTS AT ALL: `publish.mjs` HERE STILL TARGETS DreamObjects OVER S3/SigV4**
 * (`objects-us-east-1.dream.io`), and that path is DEAD. Confirmed 2026-09-14 by the
 * Redline session: `dl.amalgative.com` is DreamHost WEB HOSTING, not a bucket — a bucket
 * cannot have a dotted name — and the 2026-09-13 bucket-behind-a-CDN plan was dropped and
 * never set up. ▶▶ **So this is a PORT, not a tweak.** Redline keeps the S3 code and uses
 * this backend whenever `DREAMHOST_DL_PATH` is set; Sequence should do the same rather
 * than delete a path another product may still want.
 *
 * ⚠ **NOTHING IS WIRED TO THIS YET.** `publish.mjs` is untouched, because the `latest.json`
 * it would write carries a `released` date, and which mechanism decides that — the licence
 * module's `builtOn`/`isReleased`, or Redline's `aboutDate()` reading the CHANGELOG — is an
 * open ruling. **Two mechanisms for one fact already exist; this repo will not
 * write a third.** The transport is portable ahead of that decision; the manifest is not.
 *
 * ## What it does
 *
 * The same two operations `publish.mjs` already had, so none of its refusals move:
 *   exists(key)    — is `<root>/<key>` on the server? (the immutability check)
 *   put(key, body) — write it: to `<key>.part`, then an atomic `mv`, so a half-uploaded
 *                    installer is never served under its real name.
 *
 * ⚠ Commands run with argument ARRAYS (no local shell), and every remote path is
 * single-quoted — a key containing a single quote or a `..` segment is REFUSED outright
 * rather than escaped, because keys here are always sanitised file names.
 * ⚠⚠ **`exists` throws on any ssh exit that is not 0 or 1**, and that is the load-bearing
 * line: 255 is ssh itself failing (unreachable, key refused). Reading it as "not there"
 * would let a publish overwrite a version it could not see, and version paths are
 * immutable precisely because an artefact that changes under an installed app is the worst
 * failure this system can have.
 * ⚠ `run` is injectable, so every command SHAPE is tested without a server —
 * `src/publishSsh.test.ts`.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";

/** Refuse a key that could escape `root` or break quoting. */
export function checkKey(key) {
  if (typeof key !== "string" || key.length === 0) throw new Error("publish (ssh): empty key");
  if (key.includes("'") || key.startsWith("/") || key.split("/").includes("..") || /[\n\r\0]/.test(key)) {
    throw new Error(`publish (ssh): refusing unsafe key ${JSON.stringify(key)}`);
  }
  return key;
}

/**
 * Refuse anything that is not exactly one version folder — `<product>/<version>`.
 *
 * ⛔⛔ Only [`rmDir`] uses this, and it is the guard that stands between a typo and
 * every release this product has ever published. A ONE-segment key is the product
 * root. A three-segment key is a file inside a version, which is a half-withdrawal:
 * the folder stays listed and the rest of it stays installable.
 *
 * ⚠ Wildcards are refused even though the remote command is single-quoted and the
 * shell would not expand them. Defence in depth costs one line here, and the thing
 * being defended is unrecoverable.
 */
export function checkVersionDir(key) {
  /*
   * ⚠⚠ NOT filtered for empty segments, and that is the fix rather than the
   * style: `/sequence/0.6.0-beta` filters down to two parts and read as valid
   * here. `checkKey` refuses a leading slash, so `rmDir` was safe — but this is
   * EXPORTED, and a guard that is only correct because of what its caller does
   * first is one refactor from being wrong. ⚠ A trailing slash goes the same way.
   */
  const parts = key.split("/");
  if (parts.length !== 2 || parts.some((x) => x === "")) {
    throw new Error(
      `publish (ssh): refusing to remove ${JSON.stringify(key)} — a withdrawal is exactly <product>/<version>`,
    );
  }
  if (/[*?[\]]/.test(key)) throw new Error(`publish (ssh): refusing a key with a wildcard: ${JSON.stringify(key)}`);
  return parts.join("/");
}

const q = (s) => `'${s}'`;

/** The environment this backend needs, or the list of what is missing. */
export function sshConfigFrom(env) {
  const cfg = {
    host: (env.DREAMHOST_SSH_HOST ?? "").trim(),
    // ⚠ DREAMHOST_DL_SSH_USER first: a repo can hold the WEB preview's user as
    // DREAMHOST_SSH_USER, and dl.amalgative.com may belong to another user.
    user: (env.DREAMHOST_DL_SSH_USER ?? env.DREAMHOST_SSH_USER ?? "").trim(),
    root: (env.DREAMHOST_DL_PATH ?? "").trim().replace(/\/+$/, ""),
    keyFile: (env.DREAMHOST_SSH_KEY_FILE ?? "").trim(),
  };
  const missing = [];
  if (!cfg.host) missing.push("DREAMHOST_SSH_HOST");
  if (!cfg.user) missing.push("DREAMHOST_DL_SSH_USER (or DREAMHOST_SSH_USER)");
  if (!cfg.root) missing.push("DREAMHOST_DL_PATH");
  if (cfg.root && !cfg.root.startsWith("/")) missing.push("DREAMHOST_DL_PATH (must be an absolute path)");
  return { cfg, missing };
}

const defaultRun = (cmd, args, opts = {}) => {
  try {
    execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
    return 0;
  } catch (e) {
    return typeof e.status === "number" ? e.status : 255;
  }
};

/**
 * @param {{host: string, user: string, root: string, keyFile?: string}} cfg
 * @param {(cmd: string, args: string[]) => number} [run]  returns the exit status
 */
export function sshBackend(cfg, run = defaultRun) {
  const target = `${cfg.user}@${cfg.host}`;
  const sshArgs = [...(cfg.keyFile ? ["-i", cfg.keyFile, "-o", "IdentitiesOnly=yes"] : []), "-o", "BatchMode=yes"];
  const remote = (command) => run("ssh", [...sshArgs, target, command]);

  return {
    describe: () => `ssh ${target}:${cfg.root}`,

    async exists(key) {
      const path = posix.join(cfg.root, checkKey(key));
      const status = remote(`test -e ${q(path)}`);
      if (status === 0) return true;
      if (status === 1) return false;
      // ⚠ 255 is ssh itself failing (unreachable, key refused). Reading that as "not
      // there" would let a publish overwrite an existing version it could not see.
      throw new Error(`publish (ssh): could not check ${path} on ${cfg.host} (ssh exit ${status})`);
    },

    /**
     * Remove a published VERSION FOLDER and everything in it.
     *
     * ## ⛔⛔ THIS IS THE ONLY DESTRUCTIVE COMMAND IN THIS SYSTEM
     *
     * Everything else here writes; this deletes, remotely, with `-r`. So the key
     * is checked twice over and the shape is checked once more:
     * `checkKey` refuses quoting and traversal as it does for a write, and
     * [`checkVersionDir`] additionally refuses anything that is not exactly
     * `<product>/<version>` — two segments, no wildcards. A one-segment key is
     * the PRODUCT ROOT, and `rm -rf` on it takes every release ever published.
     *
     * ⚠⚠ **It refuses an absent directory rather than reporting success.** `rm -rf`
     * is happy to remove nothing at all, so a typo'd version would print "pulled"
     * and leave the real one serving. That is the failure a withdrawal exists to
     * prevent, arriving as a green tick.
     *
     * ⚠ Not atomic and deliberately not dressed up as such: there is no rename
     * that makes a folder disappear from a web root. What makes this safe is that
     * the version path is IMMUTABLE — nothing is ever half-written there — so the
     * only states are "the release is served" and "it is not".
     */
    async rmDir(key) {
      const path = posix.join(cfg.root, checkVersionDir(checkKey(key)));
      const present = remote(`test -d ${q(path)}`);
      if (present === 1) throw new Error(`publish (ssh): ${key} is not published — nothing to withdraw`);
      if (present !== 0) {
        throw new Error(`publish (ssh): could not check ${path} on ${cfg.host} (ssh exit ${present})`);
      }
      const status = remote(`rm -rf ${q(path)}`);
      if (status !== 0) throw new Error(`publish (ssh): could not remove ${key} on ${cfg.host} (ssh exit ${status})`);
    },

    async put(key, body) {
      const path = posix.join(cfg.root, checkKey(key));
      const dir = posix.dirname(path);
      const tmp = mkdtempSync(join(tmpdir(), "amed-publish-"));
      try {
        const local = join(tmp, "upload");
        writeFileSync(local, body);
        if (remote(`mkdir -p ${q(dir)}`) !== 0) throw new Error(`publish (ssh): mkdir ${dir} failed on ${cfg.host}`);
        const copy = run("scp", [...sshArgs, "-q", local, `${target}:${path}.part`]);
        if (copy !== 0) throw new Error(`publish (ssh): upload of ${key} failed (scp exit ${copy})`);
        if (remote(`chmod 644 ${q(`${path}.part`)} && mv -f ${q(`${path}.part`)} ${q(path)}`) !== 0) {
          throw new Error(`publish (ssh): could not move ${key}.part into place on ${cfg.host}`);
        }
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    },
  };
}
