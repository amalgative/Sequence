import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// ⛔⛔ Required, not decorative — see `publishSsh.test.ts`: without it `npm test` is RED at `tsc`.
// @ts-expect-error — untyped tool module, imported so the REAL loader is tested
import { HOSTING_KEYS, hostingConfigProblems, hostingEnv, loadHosting, readHostingConfig } from "../tools/hostingConfig.mjs";
// @ts-expect-error — untyped tool module
import { leakRules, scanLeaks } from "../tools/public-snapshot.mjs";

/**
 * `tools/hostingConfig.mjs` — WHERE THE HOSTING SETTINGS COME FROM, NOW THAT THEY ARE NOT IN THE TREE.
 *
 * ⛔⛔ Owner's ruling, 2026-10-13: the hosting accounts, the server and their folders must not be in
 * the published repository. So `publish.mjs` and `deploy-web.mjs` read them from the environment,
 * and — for whatever the environment leaves unset — from the untracked `tools/hosting.local.json`.
 * What can go wrong WITHOUT anything failing:
 *   - the file is read OVER an exported variable (a one-off override silently ignored);
 *   - a misspelt key is skipped, and the tool refuses for a setting the reader can see is "there";
 *   - one target's key file reaches the other target (two accounts, one server);
 *   - the file is committed after all, or an account name creeps back into a tracked file.
 * Each has a case below. The tools' own wiring is driven end to end in `deployWeb.test.ts` and
 * `publishBackend.test.ts`.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRATCH = mkdtempSync(join(REPO, "node_modules", ".hosting-config-"));
process.on("exit", () => rmSync(SCRATCH, { recursive: true, force: true }));

const CONFIG = {
  host: "file-host.example.invalid",
  web: { user: "dh_web", path: "/home/dh_web/sequence.amalgative.com", keyFile: "~/.ssh/web-key" },
  downloads: { user: "dl_user", path: "/home/dl_user/dl.amalgative.com", keyFile: "/keys/dl-key" },
};

/** A root holding `tools/hosting.local.json` with `body` (a string is written as-is), or none. */
function root(body?: object | string): string {
  const dir = mkdtempSync(join(SCRATCH, "root-"));
  if (body !== undefined) {
    mkdirSync(join(dir, "tools"));
    writeFileSync(join(dir, "tools", "hosting.local.json"), typeof body === "string" ? body : JSON.stringify(body));
  }
  return dir;
}

test("⛔⛔ an exported, non-empty variable WINS over the file; an unset or empty one is filled from it", () => {
  const env = hostingEnv("downloads", { DREAMHOST_SSH_HOST: "env-host.example.invalid", DREAMHOST_DL_PATH: "", OTHER: "kept" }, CONFIG, "/home/me");
  assert.equal(env.DREAMHOST_SSH_HOST, "env-host.example.invalid", "the file replaced an exported variable");
  assert.equal(env.DREAMHOST_DL_PATH, "/home/dl_user/dl.amalgative.com", "an EMPTY variable must count as unset");
  assert.equal(env.DREAMHOST_DL_SSH_USER, "dl_user", "an unset variable must come from the file");
  assert.equal(env.OTHER, "kept", "the rest of the environment passes through");
  // ⚠ CONTROL — with nothing exported, the file's host is what is used, so the first line is a real override.
  assert.equal(hostingEnv("downloads", {}, CONFIG, "/home/me").DREAMHOST_SSH_HOST, "file-host.example.invalid");
  // A whitespace-only variable is as unset as an empty one.
  assert.equal(hostingEnv("downloads", { DREAMHOST_SSH_HOST: "  " }, CONFIG, "/home/me").DREAMHOST_SSH_HOST, "file-host.example.invalid");
});

test("⛔ each tool gets ITS OWN target — the web key never reaches the downloads account, nor the reverse", () => {
  const web = hostingEnv("web", {}, CONFIG, "/home/me");
  const dl = hostingEnv("downloads", {}, CONFIG, "/home/me");
  assert.equal(web.DREAMHOST_SSH_KEY_FILE, "/home/me/.ssh/web-key", "the web key, with ~/ expanded");
  assert.equal(dl.DREAMHOST_SSH_KEY_FILE, "/keys/dl-key");
  assert.equal(web.DREAMHOST_SSH_USER, "dh_web");
  assert.equal(web.DREAMHOST_DL_SSH_USER, undefined, "the web deploy was handed the downloads user");
  assert.equal(dl.DREAMHOST_SSH_USER, undefined, "the publish was handed the web user");
  assert.equal(dl.DREAMHOST_WEB_PATH, undefined);
  assert.throws(() => hostingEnv("dl", {}, CONFIG), /no hosting target/);
});

test("⚠ no file is not an error — the environment alone is enough (CI) — and nothing is invented", () => {
  const dir = root();
  const { path, config } = readHostingConfig(dir, {});
  assert.equal(config, null);
  assert.equal(path, join(dir, "tools", "hosting.local.json"));
  const { env, path: used } = loadHosting("web", dir, { DREAMHOST_SSH_HOST: "" });
  assert.deepEqual(env, { DREAMHOST_SSH_HOST: "" }, "a setting appeared from nowhere");
  assert.equal(used, null);
});

test("⛔⛔ the default file is read from the ROOT the caller passes, and AMALGATIVE_HOSTING_CONFIG overrides it", () => {
  const dir = root(CONFIG);
  const loaded = loadHosting("web", dir, {});
  assert.equal(loaded.env.DREAMHOST_SSH_HOST, "file-host.example.invalid");
  assert.equal(loaded.path, join(dir, "tools", "hosting.local.json"));
  // A named file replaces the default one entirely — relative names resolve against the root.
  const other = join(dir, "elsewhere.json");
  writeFileSync(other, JSON.stringify({ host: "named.example.invalid" }));
  assert.equal(loadHosting("web", dir, { AMALGATIVE_HOSTING_CONFIG: "elsewhere.json" }).env.DREAMHOST_SSH_HOST, "named.example.invalid");
  // An EMPTY name is no name: the default file again.
  assert.equal(loadHosting("web", dir, { AMALGATIVE_HOSTING_CONFIG: "" }).env.DREAMHOST_SSH_HOST, "file-host.example.invalid");
});

test("⛔⛔ a refusal NAMES what is wrong: a named file that is missing, a file that is not JSON, a key it cannot hold", () => {
  const dir = root();
  assert.throws(() => readHostingConfig(dir, { AMALGATIVE_HOSTING_CONFIG: "gone.json" }), /AMALGATIVE_HOSTING_CONFIG names .*gone\.json, which does not exist/);
  assert.throws(() => readHostingConfig(root("{ host: nope"), {}), /hosting\.local\.json is not valid JSON/);
  assert.throws(() => readHostingConfig(root({ ...CONFIG, dowloads: {} }), {}), /"dowloads" is not a setting this file can hold/);
  assert.throws(() => readHostingConfig(root({ web: { usr: "dh_web" } }), {}), /"web\.usr" is not a setting/);
  assert.throws(() => readHostingConfig(root({ host: 7 }), {}), /"host" must be a string/);
  assert.throws(() => readHostingConfig(root({ web: "dh_web" }), {}), /"web" is not an object/);
  assert.deepEqual(hostingConfigProblems([]), ["it is not a JSON object"]);
  // ⚠ CONTROL — the full, correct shape is accepted, or every refusal above could be a refuse-all.
  assert.deepEqual(hostingConfigProblems({ $comment: "x", hostFingerprint: "SHA256:x", ...CONFIG }), []);
});

test("⛔ tools/hosting.example.json is a valid file holding EVERY setting — with placeholders only", () => {
  const example = JSON.parse(readFileSync(join(REPO, "tools", "hosting.example.json"), "utf8"));
  assert.deepEqual(hostingConfigProblems(example), []);
  for (const target of Object.keys(HOSTING_KEYS)) {
    const env = hostingEnv(target, {}, example, "/home/me");
    for (const name of Object.keys(HOSTING_KEYS[target])) assert.ok(env[name], `the example does not show ${target}'s ${name}`);
  }
  assert.match(example.host, /\.invalid$/, "the example host must be a reserved name that reaches nobody");
});

/**
 * The two git-backed checks below need a git checkout. The public snapshot is built as a plain folder
 * (no history) before its first commit, and `tools/public-snapshot.mjs` scans that copy itself — so
 * there they skip with a reason rather than fail. A `git clone` of the public repository runs them.
 */
const inGitCheckout =
  spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: REPO, encoding: "utf8" }).stdout.trim() === REPO;
const NOT_A_CHECKOUT = !inGitCheckout && "not a git checkout (a plain-folder snapshot) — the snapshot tool scans the copy instead";

test("⛔⛔ the local file is IGNORED by git — it can never be committed by accident", { skip: NOT_A_CHECKOUT }, () => {
  const r = spawnSync("git", ["check-ignore", "-q", "--no-index", "tools/hosting.local.json"], { cwd: REPO });
  assert.equal(r.status, 0, ".gitignore does not ignore tools/hosting.local.json");
  // ⚠ CONTROL — the example beside it is NOT ignored, so the check above is not passing on a rule that ignores everything.
  assert.equal(spawnSync("git", ["check-ignore", "-q", "--no-index", "tools/hosting.example.json"], { cwd: REPO }).status, 1);
});

test("⛔⛔ no TRACKED file names a hosting account or a hosting server (owner's ruling, 2026-10-13)", { skip: NOT_A_CHECKOUT }, () => {
  /*
   * `tools/public-snapshot.mjs` finds these too — but only when a snapshot is taken, at a release.
   * This holds the ruling at every gate. Only the two hosting rules: the snapshot's other categories
   * are other work's to close.
   */
  const rules = leakRules().filter((r: { id: string }) => r.id === "hosting-account" || r.id === "hosting-server");
  assert.equal(rules.length, 2, "the snapshot tool's hosting rules were renamed");
  const files = spawnSync("git", ["ls-files", "-z"], { cwd: REPO, encoding: "utf8" }).stdout.split("\0").filter(Boolean);
  assert.ok(files.length > 100, `git ls-files listed ${files.length} files`);
  const hits = scanLeaks(REPO, files, rules).map((h: { file: string; line: number; match: string }) => `${h.file}:${h.line}: ${h.match}`);
  assert.deepEqual(hits, []);
  // ⚠ CONTROL — the same rules DO find a made-up account and server (built so this file holds neither).
  const probe = join(SCRATCH, "probe.txt");
  writeFileSync(probe, `ssh ${"dh_"}x1y2z3@${"zzz9-shared-01"}.dreamhost.com`);
  assert.equal(scanLeaks(SCRATCH, ["probe.txt"], rules).length, 2);
});
