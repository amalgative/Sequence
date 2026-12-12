import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// ⛔⛔ Required, not decorative — see `publishSsh.test.ts`: without it `npm test` is RED at `tsc`.
// @ts-expect-error — untyped tool module, imported so the REAL plan is tested
import { assetNames, deployConfigFrom, deployPlan, entryOf, liveMissing, pruneCommand, stageProblems, workerHeaderProblem } from "../tools/deploy-web.mjs";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * THE LOCAL WEB DEPLOY — `tools/deploy-web.mjs` — WITHOUT A SERVER.
 *
 * ⚠ Owner's ruling, 2026-09-23: with CI blocked on billing, the web deploys by a script he runs.
 * What can go wrong WITHOUT anything failing is the ORDER and the TARGET, so those are pinned:
 * an index uploaded before its assets serves a page that cannot load, a `--delete` strands every
 * open tab, and the web user paired with another account's folder writes to the wrong site.
 */

type Cmd = [string, string[]];
// ⚠ Placeholders: the real server and accounts are not in the repository (owner's ruling, 2026-10-13).
const CFG = { host: "host.example.invalid", user: "dh_web", root: "/home/dh_web/sequence.amalgative.com", keyFile: "/k/key" };
const KEEP = ["index-BH2DZYp7.js", "index-BgJHMeBk.css"];
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("⛔ assets go up FIRST and index.html LAST — no visitor loads an index before its assets", () => {
  const plan: Cmd[] = deployPlan(CFG, "/s", KEEP);
  const rsyncs = plan.filter(([c]) => c === "rsync").map(([, a]) => a);
  assert.equal(rsyncs.length, 3);
  assert.ok(rsyncs[0].includes("/s/assets/"), "the first upload is not the assets");
  assert.ok(rsyncs[1].includes("index.html") && rsyncs[1][rsyncs[1].indexOf("index.html") - 1] === "--exclude", "the middle upload does not exclude index.html");
  assert.ok(rsyncs[2].includes("/s/index.html"), "the last upload is not index.html");
  assert.equal(plan.map(([c]) => c).lastIndexOf("rsync"), 2, "something uploads after index.html");
});

test("⛔ nothing is --delete'd, and the prune spares EVERY file this build names, whatever its age", () => {
  const plan: Cmd[] = deployPlan(CFG, "/s", KEEP);
  assert.ok(!plan.some(([, a]) => a.some((x) => x.startsWith("--delete"))), "a mirroring deploy strands every open tab");
  const prune = plan.filter(([c]) => c === "ssh");
  assert.equal(prune.length, 1);
  // ⛔ Was pinned as the BARE `find … -mtime +7 -delete` — the command that, after the 0.6.3 web deploy,
  // deleted the live stylesheet: rsync -c leaves an unchanged file's old mtime (2026-10-02).
  assert.equal(
    prune[0][1].at(-1)!,
    "find '/home/dh_web/sequence.amalgative.com/assets' -type f -mtime +7 ! -name 'index-BH2DZYp7.js' ! -name 'index-BgJHMeBk.css' -delete",
  );
});

test("⚠ --dry-run changes nothing: every rsync gets -n and the prune is dropped", () => {
  const plan: Cmd[] = deployPlan(CFG, "/s", KEEP, { dryRun: true });
  assert.ok(plan.every(([c, a]) => c === "rsync" && a[0] === "-n"), "a dry run would write something");
  // ⚠ The control — a real run has no -n, or the assertion above passes on a plan that never uploads.
  assert.ok(deployPlan(CFG, "/s", KEEP).every(([, a]: Cmd) => a[0] !== "-n"));
});

const WEB_ENV = { DREAMHOST_SSH_HOST: "host.example.invalid", DREAMHOST_SSH_USER: "dh_web" };

test("⛔ the web user and a folder that is not theirs are REFUSED — they would write to the wrong site", () => {
  const ok = deployConfigFrom(WEB_ENV, "/home/me");
  assert.deepEqual(ok.problems, [], "a host and a user are enough — the folder and the key follow from the user");
  assert.equal(ok.cfg.root, "/home/dh_web/sequence.amalgative.com");
  assert.equal(ok.cfg.keyFile, "/home/me/.ssh/dreamhost_deploy_dh_web");
  const crossed = deployConfigFrom({ ...WEB_ENV, DREAMHOST_SSH_USER: "dl_user", DREAMHOST_WEB_PATH: "/home/dh_web/sequence.amalgative.com" }, "/h");
  assert.equal(crossed.problems.length, 1);
  assert.match(crossed.problems[0], /do not belong together/);
  assert.ok(deployConfigFrom({ ...WEB_ENV, DREAMHOST_WEB_PATH: "/home/dh_web/../x" }, "/h").problems.some((p: string) => /unsafe/.test(p)));
});

test("⛔⛔ NOTHING is assumed: no host and no user is a refusal naming the variable AND the file key", () => {
  /*
   * The defaults used to BE the owner's real server and web account, which is why they are gone
   * (owner's ruling, 2026-10-13). An empty variable counts as unset, as `hostingEnv` treats it.
   */
  for (const env of [{}, { DREAMHOST_SSH_HOST: "", DREAMHOST_SSH_USER: " " }]) {
    const { cfg, problems } = deployConfigFrom(env, "/home/me");
    assert.equal(cfg.host, "", "a host was assumed");
    assert.equal(cfg.user, "", "a user was assumed");
    assert.deepEqual(problems, [
      'DREAMHOST_SSH_HOST is empty — set DREAMHOST_SSH_HOST (or "host" in tools/hosting.local.json)',
      'DREAMHOST_SSH_USER is not set — set DREAMHOST_SSH_USER (or "web.user" in tools/hosting.local.json)',
    ]);
  }
});

test("⚠ a staged build is checked by its ARTEFACT — entry present, fonts, .htaccess", () => {
  const dir = mkdtempSync(join(process.cwd(), "node_modules/.deploy-web-test-"));
  try {
    assert.match(stageProblems(dir)[0], /no build here/);
    writeFileSync(join(dir, "index.html"), '<script type="module" src="/assets/index-Ab1_c.js"></script>');
    mkdirSync(join(dir, "assets"));
    mkdirSync(join(dir, "fonts"));
    const missing = stageProblems(dir).join("\n");
    assert.match(missing, /index-Ab1_c\.js, which is not in the build/);
    assert.match(missing, /LiberationSans-Regular/);
    assert.match(missing, /\.htaccess/);
    assert.match(missing, /sw\.js is missing — the web version would no longer load offline/);
    assert.match(missing, /sw-manifest\.json is missing/);
    writeFileSync(join(dir, "assets/index-Ab1_c.js"), "");
    for (const f of ["fonts/LiberationSans-Regular.ttf", "fonts/LiberationSans-Bold.ttf", ".htaccess", "sw.js", "sw-manifest.json"]) writeFileSync(join(dir, f), "");
    assert.deepEqual(stageProblems(dir), [], "a complete build is refused");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(entryOf('<script src="/assets/index-XyZ.js">'), "/assets/index-XyZ.js");
  assert.equal(entryOf("<html></html>"), null);
});

test("⚠ the offline worker must be served as JavaScript and never cached", () => {
  assert.equal(workerHeaderProblem("text/javascript", "no-cache"), null);
  assert.equal(workerHeaderProblem("application/javascript; charset=utf-8", "no-store"), null);
  assert.match(workerHeaderProblem("text/plain", "no-cache") ?? "", /not JavaScript — browsers refuse it silently/);
  assert.match(workerHeaderProblem("text/javascript", "public, max-age=31536000") ?? "", /pins visitors to an old build/);
  assert.match(workerHeaderProblem(null, null) ?? "", /served as 'nothing'/);
});

test("⛔ the prune refuses what would make it unsafe — an empty keep list is the old bare prune", () => {
  assert.throws(() => pruneCommand(CFG.root, []), /nothing to spare/);
  assert.throws(() => pruneCommand("relative/path", KEEP), /unsafe/);
  assert.throws(() => pruneCommand("/x'; rm -rf / #", KEEP), /unsafe/);
  assert.throws(() => pruneCommand(CFG.root, ["a'b.js"]), /unsafe/);
  assert.throws(() => deployPlan(CFG, "/s", [], { dryRun: true }), /nothing to spare/, "even a dry run refuses an empty keep list");
  // CONTROL: a sane call works.
  assert.match(pruneCommand(CFG.root, KEEP), /^find '\/home\/dh_web\/sequence\.amalgative\.com\/assets' -type f -mtime \+7 ! -name /);
});

/** The workflow's EXECUTABLE lines — comments stripped, because they quote the old command. */
function workflowCode(): string[] {
  return readFileSync(join(REPO, ".github/workflows/web-deploy.yml"), "utf8")
    .split("\n")
    .map((l) => l.replace(/^\s*#.*$/, "").trimEnd())
    .filter((l) => l.trim().length > 0);
}

test("⛔ web-deploy.yml deploys via GitHub Pages rather than rsync/DreamHost", () => {
  const code = workflowCode();
  assert.ok(code.length > 20, `only ${code.length} executable lines read`);
  assert.ok(!code.some((l) => /--delete/.test(l)), "a mirroring deploy strands every open tab");
  assert.ok(!code.some((l) => /^\s*rsync /.test(l)), "web-deploy.yml no longer deploys over rsync");
  assert.ok(code.some((l) => l.includes("actions/upload-pages-artifact@v3")), "must upload Pages artifact");
  assert.ok(code.some((l) => l.includes("actions/deploy-pages@v4")), "must deploy via GitHub Pages");
});

test("⚠ --prune-command against a real build: one line sparing every asset; a broken build prints NOTHING", () => {
  const dir = mkdtempSync(join(REPO, "node_modules", ".deploy-prune-"));
  try {
    mkdirSync(join(dir, "assets"));
    mkdirSync(join(dir, "fonts"));
    writeFileSync(join(dir, "index.html"), '<script type="module" src="/assets/index-AAA.js"></script>');
    for (const f of ["index-AAA.js", "index-BBB.css", "pdf.worker-CCC.mjs"]) writeFileSync(join(dir, "assets", f), "x");
    for (const f of ["fonts/LiberationSans-Regular.ttf", "fonts/LiberationSans-Bold.ttf", ".htaccess", "sw.js", "sw-manifest.json"]) writeFileSync(join(dir, f), "x");
    assert.deepEqual(stageProblems(dir), [], "the fixture is a deployable build");
    assert.deepEqual(assetNames(dir).sort(), ["index-AAA.js", "index-BBB.css", "pdf.worker-CCC.mjs"]);
    const ok = spawnSync(process.execPath, [join(REPO, "tools/deploy-web.mjs"), "--prune-command", dir, "/srv/site"], { encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    const line = ok.stdout.trim();
    assert.equal(line.split("\n").length, 1);
    for (const f of ["index-AAA.js", "index-BBB.css", "pdf.worker-CCC.mjs"]) assert.ok(line.includes(`! -name '${f}'`), `${f} not spared`);
    // A broken build: the entry its index names is gone.
    rmSync(join(dir, "assets", "index-AAA.js"));
    const bad = spawnSync(process.execPath, [join(REPO, "tools/deploy-web.mjs"), "--prune-command", dir, "/srv/site"], { encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout, "", "a refused build printed a command the workflow would run");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("⛔ liveMissing: only a 200 counts — a 404, a 500 or a network failure is missing", async () => {
  const answers: Record<string, number | Error> = { "a.js": 200, "b.css": 404, "c.mjs": 500, "d.wasm": new Error("ECONNRESET") };
  const head = async (url: string) => {
    const a = answers[url.split("/").pop()!];
    if (a instanceof Error) throw a;
    return { status: a };
  };
  const missing: string[] = await liveMissing("https://site", Object.keys(answers), head);
  assert.deepEqual(missing, ["b.css (404)", "c.mjs (500)", "d.wasm (ECONNRESET)"]);
  // CONTROL: all present is empty — "nothing to do" is only said then.
  assert.deepEqual(await liveMissing("https://site", ["a.js"], head), []);
  // The URL asked is the asset's own.
  const asked: string[] = [];
  await liveMissing("https://site", ["x.js"], async (u: string) => (asked.push(u), { status: 200 }));
  assert.deepEqual(asked, ["https://site/assets/x.js"]);
});

test("⛔ the deploy re-checks every asset AFTER the prune, and 'nothing to do' needs none missing", () => {
  const src = readFileSync(join(REPO, "tools/deploy-web.mjs"), "utf8");
  const run = src.indexOf("for (const [cmd, args] of plan) sh(cmd, args);\n\n    // ⚠ The live site must name THIS entry");
  const after = src.indexOf("const gone = await liveMissing(SITE, keep);");
  assert.ok(run > 0 && after > run, "the post-deploy asset check is missing, or runs before the plan (and its prune)");
  assert.match(src, /if \(gone\.length\) throw new Error/);
  assert.match(src, /const missing = await liveMissing\(SITE, keep\);\s*if \(!missing\.length\) \{/);
});

/**
 * ⚠ `--from <dir>` is the FIRST argument in the ordinary invocation, so the option reader must
 * find a flag at index 0 (sweep 2026-10-02: `i >= 0` → `i > 0` survived, which turns
 * `deploy-web.mjs --from dist` into the usage error). Driven with the host blanked so the run
 * stops at the config check — no network, no ssh — and that stop is the proof `--from` was read.
 */
test("⚠ --from as the FIRST argument is read: the run gets past the usage check to the config refusal", () => {
  // ⚠ Hermetic: the tool reads `tools/hosting.local.json` beside it, which on the owner's machine
  // holds the real host — so the file is pointed at an empty one rather than trusted to be absent.
  const env = { ...process.env, ...noHosting(), DREAMHOST_SSH_HOST: "" };
  // ⚠ The directory is the LAST argument, so the reader must take the word straight after the
  // flag — a reader that skipped one would find nothing there and fall back to the usage error.
  const r = spawnSync(process.execPath, [join(REPO, "tools/deploy-web.mjs"), "--from", "/nonexistent-build"], { encoding: "utf8", env });
  assert.equal(r.status, 1, `want the config refusal (1), not the usage error (2): ${r.stderr}`);
  assert.match(r.stderr, /Nothing deployed:[\s\S]*DREAMHOST_SSH_HOST is empty/);
  assert.doesNotMatch(r.stderr, /^usage:/m);
  // The control: with neither --from nor --build it IS the usage error.
  const none = spawnSync(process.execPath, [join(REPO, "tools/deploy-web.mjs"), "--dry-run"], { encoding: "utf8", env });
  assert.equal(none.status, 2);
  assert.match(none.stderr, /^usage:/m);
});

/* -- where the settings come from: the environment, then the untracked file ----------------- */

const DEPLOY_VARS = ["DREAMHOST_SSH_HOST", "DREAMHOST_SSH_USER", "DREAMHOST_WEB_PATH", "DREAMHOST_SSH_KEY_FILE"];
const HOSTING_DIR = mkdtempSync(join(REPO, "node_modules", ".deploy-hosting-"));
process.on("exit", () => rmSync(HOSTING_DIR, { recursive: true, force: true }));

/** Every deploy variable blanked, and the config pointed at a file holding `config` (default: none). */
function noHosting(config: object = {}): Record<string, string> {
  const file = join(HOSTING_DIR, `hosting-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, JSON.stringify(config));
  return { ...Object.fromEntries(DEPLOY_VARS.map((v) => [v, ""])), AMALGATIVE_HOSTING_CONFIG: file };
}

/** The real CLI, stopped at the key-file check — the last refusal before any network or ssh. */
function deployRefusal(env: Record<string, string>) {
  const r = spawnSync(process.execPath, [join(REPO, "tools/deploy-web.mjs"), "--from", "/nonexistent-build", "--dry-run"], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { status: r.status, err: r.stderr };
}

const FILE = { host: "host.example.invalid", web: { user: "dh_web", path: "/home/dh_web/sequence.amalgative.com", keyFile: "/nonexistent/key-from-file" } };

test("⛔⛔ the deploy reads the untracked hosting file for what the environment leaves unset", () => {
  const { status, err } = deployRefusal(noHosting(FILE));
  assert.equal(status, 1, err);
  // ⚠ The ONLY problem is the key that is not on this machine: host, user and folder came from the file.
  assert.match(err, /Nothing deployed:\n {2}- no deploy key at \/nonexistent\/key-from-file — /);
  assert.doesNotMatch(err, /DREAMHOST_SSH_HOST is empty|DREAMHOST_SSH_USER is not set/);
});

test("⛔ an exported variable WINS over the file", () => {
  const { status, err } = deployRefusal({ ...noHosting(FILE), DREAMHOST_SSH_KEY_FILE: "/nonexistent/key-from-env" });
  assert.equal(status, 1, err);
  assert.match(err, /no deploy key at \/nonexistent\/key-from-env/);
  assert.doesNotMatch(err, /key-from-file/, "the file's key was used over the exported one");
});

test("⛔ with neither, the run refuses and says where each setting goes", () => {
  const { status, err } = deployRefusal(noHosting());
  assert.equal(status, 1, err);
  assert.match(err, /DREAMHOST_SSH_HOST \(or "host" in tools\/hosting\.local\.json\)/);
  assert.match(err, /DREAMHOST_SSH_USER \(or "web\.user" in tools\/hosting\.local\.json\)/);
  assert.match(err, /copy tools\/hosting\.example\.json/);
});

test("⛔ a hosting file that names a missing file, or holds a misspelt key, is refused — not ignored", () => {
  const gone = deployRefusal({ ...noHosting(), AMALGATIVE_HOSTING_CONFIG: join(HOSTING_DIR, "no-such.json") });
  assert.equal(gone.status, 1, gone.err);
  assert.match(gone.err, /AMALGATIVE_HOSTING_CONFIG names .*no-such\.json, which does not exist/);
  const typo = deployRefusal(noHosting({ ...FILE, wbe: {} }));
  assert.equal(typo.status, 1, typo.err);
  assert.match(typo.err, /"wbe" is not a setting this file can hold/);
});
