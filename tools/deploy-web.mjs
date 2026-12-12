#!/usr/bin/env node
/**
 * Deploy the web version to sequence.amalgative.com FROM THIS MACHINE.
 *
 *   node tools/deploy-web.mjs --from <dir>        deploy a build already made (host-release.sh's <stage>/web)
 *   node tools/deploy-web.mjs --build [--ref R]   build commit R (default HEAD) in a scratch worktree, then deploy
 *   … --dry-run                                   show what rsync WOULD change, then stop
 *
 * ⛔⛔ **THE OWNER RUNS THIS, AND IT ASKS BEFORE IT UPLOADS.** Owner's ruling, 2026-09-23: with
 * CI blocked on billing, the web deploys by a local script *he* runs — and the standing rule that
 * nothing reaches the website without his say still holds. So after every check passes it prints
 * what is live, what would replace it, and waits for `deploy` to be typed. A non-interactive run
 * refuses unless `--yes` is passed, and a session must not pass it.
 *
 * ⚠⚠ **IT DOES WHAT `.github/workflows/web-deploy.yml` DOES, IN THE SAME ORDER** — that file is
 * the reference and this is its local twin, so read the two side by side when either changes:
 *   1. the artefact is checked, not the exit code: the index names a hashed entry that exists,
 *      the Liberation faces the plotter embeds are there, and `bundle-audit` passes;
 *   2. `deploy/web/htaccess` goes in as `.htaccess`;
 *   3. rsync: new hashed assets FIRST (nothing points at them yet), then everything else, then
 *      `index.html` LAST, so no visitor loads an index whose assets have not arrived;
 *   4. assets older than a week are pruned — never newer ones, which an open tab still needs;
 *   5. the live site is fetched and must name THIS build's entry, the font must be served as a
 *      font, and the offline worker as uncached JavaScript. A deploy that silently did nothing
 *      leaves the old hash live. (The worker check is this script's own — the workflow predates it.)
 * ⚠ Nothing is ever `--delete`d. A mirroring deploy would remove the old assets that every tab
 *   opened before this deploy is still running.
 *
 * ⚠ `--from` exists because Redline's `tools/host-release.sh` (owner's call, 2026-09-22) already
 *   builds a release's web artefact from the TAG in a scratch worktree and stages it — and stops
 *   there deliberately. This is the upload half it leaves out. `--build` is for a deploy between
 *   releases, and it too builds a COMMIT in a scratch worktree, never the working checkout that
 *   other sessions share.
 *
 * ⛔⛔ The SSH settings are NOT in this repository (owner's ruling, 2026-10-13). They come from the
 *   environment — `DREAMHOST_SSH_HOST`, `DREAMHOST_SSH_USER`, `DREAMHOST_WEB_PATH`,
 *   `DREAMHOST_SSH_KEY_FILE`, the names `web-deploy.yml` reads as secrets — or, for any left unset,
 *   from the untracked `tools/hosting.local.json` (its `host` and `web` section; see
 *   `tools/hostingConfig.mjs` and `tools/hosting.example.json`). There are no built-in defaults:
 *   a missing host or user is a refusal that names both places to set it.
 *   The KEY defaults to `~/.ssh/dreamhost_deploy_<user>`, which `tools/setup-dreamhost.sh` created.
 *   This script checks the key file EXISTS and hands its path to ssh; it never reads it.
 *   ⚠ The WEB user and the downloads user are different DreamHost accounts on the same server, so
 *   a path that is not under `/home/<user>/` is refused — the wrong pairing would authenticate and
 *   write to the wrong site rather than fail.
 */

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HOSTING_HINT, loadHosting, whereToSet } from "./hostingConfig.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const SITE = "https://sequence.amalgative.com";
export const FONTS = ["fonts/LiberationSans-Regular.ttf", "fonts/LiberationSans-Bold.ttf"];
export const OFFLINE = ["sw.js", "sw-manifest.json"];

/**
 * What is wrong with how the server hands out the offline worker — or null.
 * ⚠ A worker served as anything but JavaScript is refused by the browser WITHOUT a visible error,
 *   and one the server lets be cached can pin a visitor to an old build's list. Both look like a
 *   working site until someone is offline.
 */
export function workerHeaderProblem(contentType, cacheControl) {
  if (!/javascript/i.test(contentType ?? "")) return `sw.js is served as '${contentType ?? "nothing"}', not JavaScript — browsers refuse it silently`;
  if (!/no-cache|no-store|max-age=0/i.test(cacheControl ?? "")) return `sw.js is served with Cache-Control '${cacheControl ?? "none"}' — a cached worker list pins visitors to an old build`;
  return null;
}

/**
 * The settings, from `env` (already merged with the local file by `loadHosting`), and what is wrong
 * with them. ⛔ No host or user is ever assumed: an unset one is a problem naming where to set it.
 * ⚠ An EMPTY variable counts as unset, the same rule `hostingEnv` applies.
 */
export function deployConfigFrom(env, home = homedir()) {
  const val = (name) => (env[name] ?? "").trim();
  const user = val("DREAMHOST_SSH_USER");
  const cfg = {
    host: val("DREAMHOST_SSH_HOST"),
    user,
    root: (val("DREAMHOST_WEB_PATH") || (user ? `/home/${user}/sequence.amalgative.com` : "")).replace(/\/+$/, ""),
    keyFile: val("DREAMHOST_SSH_KEY_FILE") || (user ? join(home, ".ssh", `dreamhost_deploy_${user}`) : ""),
  };
  const problems = [];
  if (!cfg.host) problems.push(`DREAMHOST_SSH_HOST is empty — set ${whereToSet("web", "DREAMHOST_SSH_HOST")}`);
  if (!cfg.user) {
    problems.push(`DREAMHOST_SSH_USER is not set — set ${whereToSet("web", "DREAMHOST_SSH_USER")}`);
    return { cfg, problems };
  }
  if (!/^[a-z0-9_]+$/i.test(cfg.user)) problems.push(`DREAMHOST_SSH_USER ${JSON.stringify(cfg.user)} is not a user name`);
  if (!cfg.root.startsWith(`/home/${cfg.user}/`)) {
    problems.push(`DREAMHOST_WEB_PATH ${cfg.root} is not under /home/${cfg.user}/ — the user and the site do not belong together`);
  }
  if (/['\n\r\0]|(^|\/)\.\.(\/|$)/.test(cfg.root)) problems.push(`DREAMHOST_WEB_PATH ${JSON.stringify(cfg.root)} is unsafe`);
  // ⚠ rsync's `-e` is split on spaces by rsync itself, so a key path with one cannot be passed.
  if (/\s/.test(cfg.keyFile)) problems.push(`DREAMHOST_SSH_KEY_FILE ${JSON.stringify(cfg.keyFile)} contains a space`);
  return { cfg, problems };
}

/** The hashed entry script an index.html names (`/assets/index-<hash>.js`), or null. */
export function entryOf(html) {
  return /\/assets\/index-[A-Za-z0-9_-]+\.js/.exec(html)?.[0] ?? null;
}

/**
 * Every remote command, in order, as `[cmd, args]` — so the ORDER is testable without a server.
 * ⚠ `--dry-run` adds `-n` to each rsync and drops the prune, which is the only step that deletes.
 * ⚠ `keep` is every asset name in THIS build (`assetNames`); the prune spares them whatever their age.
 */
/** Every file name under the build's `assets/` — what the prune must spare. */
export function assetNames(stage) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else out.push(e.name);
    }
  };
  walk(join(stage, "assets"));
  return out;
}

/**
 * The remote command that prunes old assets — **the ONE definition, for this tool AND the workflow.**
 *
 * ⛔⛔ **IT WAS A BARE `find … -type f -mtime +7 -delete`, AND ON 2026-10-01 IT DELETED THE LIVE
 * STYLESHEET.** `rsync -c` skips a file whose CONTENT is unchanged and leaves its old mtime, so an
 * asset untouched for a week looks "old" while the new index points straight at it. After the
 * owner's 0.6.3 web deploy, `/assets/index-BgJHMeBk.css` — unchanged since an earlier build —
 * answered 404 and sequence.amalgative.com loaded unstyled (measured 2026-10-02: 1 of 11 assets the
 * live index and offline list name). Redline lost six files to the same line in its workflow
 * (Redline `cde6597d`, ported here). Now every asset in THIS build is spared whatever
 * its age, and `web-deploy.yml` asks this file for the command rather than keeping its own.
 *
 * ⚠ Names and the folder land inside single quotes on a REMOTE shell — anything that could end the
 *   quote is refused, never escaped.
 * ⚠ An EMPTY `keep` is refused: it is the old bare prune exactly.
 */
export function pruneCommand(root, keep) {
  if (typeof root !== "string" || !root.startsWith("/") || /['\n\\]/.test(root)) throw new Error("the site folder is unsafe to name in a remote command");
  if (!keep.length) throw new Error("nothing to spare — a prune with no keep list deletes assets the new build still names");
  for (const k of keep) if (!/^[A-Za-z0-9._-]+$/.test(k)) throw new Error(`asset name ${JSON.stringify(k)} is unsafe to name in a remote command`);
  const spare = keep.flatMap((k) => ["!", "-name", `'${k}'`]).join(" ");
  return `find '${root}/assets' -type f -mtime +7 ${spare} -delete`;
}

/**
 * Which of `names` the live site does NOT serve under `/assets/` — `[]` when every one answers 200.
 * ⚠ Only a 200 counts; a network failure is "missing", never "probably fine".
 * ⚠ Asked twice: before deploying (an index naming this build is "nothing to do" only if nothing is
 *   missing) and AFTER the prune — the 2026-10-01 deploy "took" while its stylesheet had just been
 *   deleted. `head` is injectable so the rule is testable without a network.
 */
export async function liveMissing(site, names, head = (url) => fetch(url, { method: "HEAD", cache: "no-store" })) {
  const missing = [];
  for (const name of names) {
    try {
      const r = await head(`${site}/assets/${name}`);
      if (r.status !== 200) missing.push(`${name} (${r.status})`);
    } catch (e) {
      missing.push(`${name} (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  return missing;
}

export function deployPlan(cfg, stage, keep, { dryRun = false } = {}) {
  const ssh = `ssh -i ${cfg.keyFile} -o IdentitiesOnly=yes`;
  const dest = `${cfg.user}@${cfg.host}:${cfg.root}`;
  const rsync = (...a) => ["rsync", [...(dryRun ? ["-n", "--itemize-changes"] : []), ...a]];
  const plan = [
    rsync("-rlzc", "--chmod=D755,F644", "-e", ssh, `${stage}/assets/`, `${dest}/assets/`),
    rsync("-rlzc", "--chmod=D755,F644", "--exclude", "assets", "--exclude", "index.html", "-e", ssh, `${stage}/`, `${dest}/`),
    rsync("-lzc", "--chmod=F644", "-e", ssh, `${stage}/index.html`, `${dest}/index.html`),
  ];
  // ⚠ Built even for a dry run, so an unsafe name or an empty keep list is refused before anything is rehearsed.
  const prune = pruneCommand(cfg.root, keep);
  if (!dryRun) plan.push(["ssh", ["-i", cfg.keyFile, "-o", "IdentitiesOnly=yes", `${cfg.user}@${cfg.host}`, prune]]);
  return plan;
}

/** What is wrong with a staged build, or [] — the artefact, never an exit code. */
export function stageProblems(stage) {
  const problems = [];
  const index = join(stage, "index.html");
  if (!existsSync(index)) return [`${index} is missing — there is no build here`];
  const entry = entryOf(readFileSync(index, "utf8"));
  if (!entry) problems.push("index.html names no /assets/index-<hash>.js — the build is broken");
  else if (!existsSync(join(stage, entry))) problems.push(`index.html names ${entry}, which is not in the build`);
  for (const f of FONTS) if (!existsSync(join(stage, f))) problems.push(`${f} is missing — plotted PDFs would lose their embedded face`);
  if (!existsSync(join(stage, ".htaccess"))) problems.push(".htaccess is missing — index.html would be cached");
  // ⚠ The offline worker and its list (WEB_PARITY.md #28). Without them the site still works online,
  //   and silently stops working offline — which nothing else here would notice.
  for (const f of OFFLINE) if (!existsSync(join(stage, f))) problems.push(`${f} is missing — the web version would no longer load offline`);
  return problems;
}

const USAGE = `usage: node tools/deploy-web.mjs (--from <dir> | --build [--ref <commit>]) [--dry-run] [--yes]
  Deploys the web version to ${SITE}. Nothing is uploaded without typing "deploy".
       node tools/deploy-web.mjs --prune-command <built dir> <site folder>
  Prints the remote prune command for that build and does nothing else — no network, no ssh.`;

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(" ")}… exited ${r.status}`);
}

async function fetchText(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return await r.text();
}

async function main(argv) {
  const flag = (n) => argv.includes(`--${n}`);
  const opt = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
  /*
   * `--prune-command <built dir> <site folder>` — for `web-deploy.yml`, which runs its own rsync but
   * must not have its own prune. Prints ONE line and touches nothing: no network, no ssh. A build
   * `stageProblems` refuses prints NOTHING on stdout and exits 1.
   * ⚠ The folder is printed back inside the command, so the workflow must not echo this output.
   */
  if (flag("prune-command")) {
    const i = argv.indexOf("--prune-command");
    const [built, root] = [argv[i + 1], argv[i + 2]];
    if (!built || !root || built.startsWith("--") || root.startsWith("--")) { console.error(USAGE); return 2; }
    try {
      const problems = stageProblems(built);
      if (problems.length) throw new Error(`${built} is not a deployable build: ${problems.join("; ")}`);
      process.stdout.write(`${pruneCommand(root, assetNames(built))}\n`);
      return 0;
    } catch (e) {
      console.error(`⛔ ${e instanceof Error ? e.message : String(e)}`);
      return 1;
    }
  }
  const from = opt("from");
  if (!from === !flag("build")) {
    console.error(USAGE);
    return 2;
  }
  const dryRun = flag("dry-run");
  let hosting;
  try {
    hosting = loadHosting("web", REPO);
  } catch (e) {
    console.error(`⛔ Nothing deployed — the hosting settings could not be read:\n  ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
  const { cfg, problems } = deployConfigFrom(hosting.env);
  if (cfg.keyFile && !existsSync(cfg.keyFile)) problems.push(`no deploy key at ${cfg.keyFile} — tools/setup-dreamhost.sh creates it`);
  if (problems.length) {
    console.error(`⛔ Nothing deployed:\n  - ${problems.join("\n  - ")}\n  ${HOSTING_HINT}`);
    return 1;
  }

  const scratch = mkdtempSync(join(tmpdir(), "sequence-web-"));
  const stage = join(scratch, "web");
  let worktree = null;
  try {
    let source;
    if (from) {
      source = resolve(from);
      console.log(`▸ Deploying the build in ${source}`);
    } else {
      const ref = opt("ref") ?? "HEAD";
      const sha = spawnSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: REPO, encoding: "utf8" }).stdout.trim();
      if (!sha) throw new Error(`${ref} is not a commit`);
      worktree = join(scratch, "src");
      console.log(`▸ Building ${ref} (${sha.slice(0, 7)}) in a scratch worktree`);
      sh("git", ["worktree", "add", "--detach", worktree, sha], { cwd: REPO });
      sh("npm", ["ci", "--no-audit", "--no-fund"], { cwd: worktree });
      sh("npm", ["run", "build"], { cwd: worktree });
      source = join(worktree, "dist");
    }
    cpSync(source, stage, { recursive: true });
    cpSync(join(REPO, "deploy/web/htaccess"), join(stage, ".htaccess"));

    const bad = stageProblems(stage);
    if (bad.length) throw new Error(`the build is not deployable:\n  - ${bad.join("\n  - ")}`);
    // ⚠ Run from the scratch dir, where there is no src/: the audit's stale check compares src/
    //   against the dist it is given, and a staged build from a TAG is older than this checkout.
    sh(process.execPath, [join(REPO, "tools/bundle-audit.mjs"), "--dist", stage, "--config", join(REPO, "tools/bundle-audit.config.json")], { cwd: scratch });

    const want = entryOf(readFileSync(join(stage, "index.html"), "utf8"));
    let live = null;
    try { live = entryOf(await fetchText(`${SITE}/`)); } catch (e) { console.log(`  ⚠ could not read the live site: ${e.message}`); }
    console.log(`\n  live now:     ${live ?? "(unknown)"}\n  this build:   ${want}\n  files:        ${readdirSync(join(stage, "assets")).length} assets`);
    /*
     * ⛔ "Already serves this build" means the index AND every asset it needs. Until 2026-10-02 this
     * compared the entry script only, so a live site missing its stylesheet (deleted by the old
     * prune) read as "nothing to do" — and the one repair, re-deploying the same build, was refused.
     */
    const keep = assetNames(stage);
    if (live === want) {
      const missing = await liveMissing(SITE, keep);
      if (!missing.length) {
        console.log(`\n✓ ${SITE} already serves this build, every asset present. Nothing to do.`);
        return 0;
      }
      console.log(`\n  ⚠ ${SITE} serves this build's index but ${missing.length} of its assets are missing — re-deploying to repair:\n    ${missing.join("\n    ")}`);
    }

    const plan = deployPlan(cfg, stage, keep, { dryRun });
    if (dryRun) {
      for (const [cmd, args] of plan) sh(cmd, args);
      console.log("\n✓ Dry run — nothing was uploaded.");
      return 0;
    }
    if (!flag("yes")) {
      if (!process.stdin.isTTY) throw new Error("not a terminal — run it yourself, or pass --yes");
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = (await rl.question(`\nType "deploy" to publish ${want} to ${SITE}: `)).trim();
      rl.close();
      if (answer !== "deploy") {
        console.log("Nothing deployed.");
        return 1;
      }
    }
    for (const [cmd, args] of plan) sh(cmd, args);

    // ⚠ The live site must name THIS entry — the only check a no-op deploy cannot pass.
    await new Promise((r) => setTimeout(r, 3000));
    const after = entryOf(await fetchText(`${SITE}/`));
    if (after !== want) throw new Error(`the live index names ${after}, not ${want} — the deploy did not take`);
    const font = await fetch(`${SITE}/${FONTS[0]}`, { method: "HEAD", cache: "no-store" });
    const ctype = font.headers.get("content-type") ?? "";
    if (!font.ok || !/font|octet-stream/.test(ctype)) throw new Error(`the font is served as ${font.status} '${ctype}'`);
    const sw = await fetch(`${SITE}/sw.js`, { method: "HEAD", cache: "no-store" });
    const swProblem = sw.ok ? workerHeaderProblem(sw.headers.get("content-type"), sw.headers.get("cache-control")) : `sw.js answered ${sw.status}`;
    if (swProblem) throw new Error(swProblem);
    // ⛔ AFTER the prune: every asset this build names must still be served (2026-10-01's deploy
    // "took" while the prune had just deleted its stylesheet).
    const gone = await liveMissing(SITE, keep);
    if (gone.length) throw new Error(`the deploy took but ${gone.length} of this build's assets are not served:\n    ${gone.join("\n    ")}`);
    console.log(`\n✅ ${SITE} serves ${want} and all ${keep.length} of its assets; font served as ${ctype}; the offline worker is served uncached as JavaScript.`);
    return 0;
  } catch (e) {
    console.error(`\n⛔ ${e.message}`);
    return 1;
  } finally {
    if (worktree) spawnSync("git", ["worktree", "remove", "--force", worktree], { cwd: REPO });
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
