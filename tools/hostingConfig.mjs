/**
 * WHERE THE HOSTING SETTINGS COME FROM — the server, the SSH users and the site folders that
 * `tools/publish.mjs` (downloads) and `tools/deploy-web.mjs` (the web version) upload to.
 *
 * ⛔⛔ **THEY ARE NOT IN THE REPOSITORY.** Owner's ruling, 2026-10-13: the hosting accounts, the
 * server and their home folders are one person's deployment, not part of the source, so the
 * published repository carries none of them. They come from, in this order:
 *
 *   1. the ENVIRONMENT — the `DREAMHOST_*` variables below (CI sets them from repository secrets);
 *   2. an UNTRACKED local file, `tools/hosting.local.json` (gitignored; copy
 *      `tools/hosting.example.json`, which holds placeholders) — or the file
 *      `AMALGATIVE_HOSTING_CONFIG` names instead.
 *
 * ⚠ A variable that is set and NON-EMPTY wins over the file, value by value. An empty one counts as
 *   unset — the tests and the old instructions both blank a variable to mean "not configured".
 * ⚠ Nothing has a built-in default any more. A setting that is in neither place is a REFUSAL that
 *   names the variable AND the file key, never a guess: the old defaults were the real accounts.
 * ⚠ The file is per TARGET (`web`, `downloads`) because the two sites are different accounts on the
 *   same server, and `DREAMHOST_SSH_KEY_FILE` is one variable for two different keys. Each tool asks
 *   for its own target, so the file can hold both keys without one tool picking up the other's.
 * ⚠ The file's location is resolved against the root the CALLER passes: `publish.mjs` reads
 *   everything else from its working directory and passes that; `deploy-web.mjs` passes the
 *   repository it lives in. A test that runs either from a scratch folder therefore never sees the
 *   owner's real file.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

/** Names another config file instead of `tools/hosting.local.json`. */
export const HOSTING_CONFIG_VAR = "AMALGATIVE_HOSTING_CONFIG";
/** The untracked local file, repo-relative. `.gitignore` names it; the public snapshot never sees it. */
export const HOSTING_CONFIG_FILE = "tools/hosting.local.json";

/** Environment variable ← key in the file, per target. `host` is shared: one server, two accounts. */
export const HOSTING_KEYS = {
  web: {
    DREAMHOST_SSH_HOST: "host",
    DREAMHOST_SSH_USER: "web.user",
    DREAMHOST_WEB_PATH: "web.path",
    DREAMHOST_SSH_KEY_FILE: "web.keyFile",
  },
  downloads: {
    DREAMHOST_SSH_HOST: "host",
    DREAMHOST_DL_SSH_USER: "downloads.user",
    DREAMHOST_DL_PATH: "downloads.path",
    DREAMHOST_SSH_KEY_FILE: "downloads.keyFile",
  },
};

/** Every key the file may hold. Anything else is refused — a typo'd key would be silently unset. */
const ALLOWED = {
  "": ["$comment", "host", "hostFingerprint", "web", "downloads"],
  web: ["$comment", "user", "path", "keyFile"],
  downloads: ["$comment", "user", "path", "keyFile"],
};

const pick = (obj, dotted) => dotted.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);

/** What is wrong with a parsed config, or []. */
export function hostingConfigProblems(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) return ["it is not a JSON object"];
  const problems = [];
  for (const [section, keys] of Object.entries(ALLOWED)) {
    const obj = section ? config[section] : config;
    if (obj === undefined) continue;
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      problems.push(`"${section}" is not an object`);
      continue;
    }
    for (const [k, v] of Object.entries(obj)) {
      const name = section ? `${section}.${k}` : k;
      if (!keys.includes(k)) problems.push(`"${name}" is not a setting this file can hold (allowed: ${keys.filter((x) => x !== "$comment").join(", ")})`);
      else if (k !== "$comment" && typeof v !== "string" && !ALLOWED[k]) problems.push(`"${name}" must be a string`);
    }
  }
  return problems;
}

/**
 * Read the config file: `{ path, config }`, `config` null when the default file is simply absent.
 * Throws — with the path in the message — when `AMALGATIVE_HOSTING_CONFIG` names a file that is not
 * there, when the file is not JSON, or when it holds a key this module does not know.
 */
export function readHostingConfig(root, env = process.env) {
  const named = (env[HOSTING_CONFIG_VAR] ?? "").trim();
  const path = named ? resolve(root, named) : join(root, HOSTING_CONFIG_FILE);
  if (!existsSync(path)) {
    if (named) throw new Error(`${HOSTING_CONFIG_VAR} names ${path}, which does not exist`);
    return { path, config: null };
  }
  let config;
  try {
    config = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`${path} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  const problems = hostingConfigProblems(config);
  if (problems.length) throw new Error(`${path}:\n  - ${problems.join("\n  - ")}`);
  return { path, config };
}

/**
 * The environment a tool should read for `target`: `env` with every one of the target's variables
 * that is unset or empty filled from `config`. A non-empty variable is never replaced.
 * ⚠ `web.keyFile` / `downloads.keyFile` may start with `~/`, expanded against `home`.
 */
export function hostingEnv(target, env, config, home = homedir()) {
  const keys = HOSTING_KEYS[target];
  if (!keys) throw new Error(`no hosting target ${JSON.stringify(target)}`);
  const out = { ...env };
  if (!config) return out;
  for (const [name, key] of Object.entries(keys)) {
    if ((env[name] ?? "").trim() !== "") continue;
    let v = pick(config, key);
    if (typeof v !== "string" || v.trim() === "") continue;
    v = v.trim();
    if (key.endsWith("keyFile") && v.startsWith("~/")) v = join(home, v.slice(2));
    out[name] = v;
  }
  return out;
}

/** "DREAMHOST_SSH_HOST (or "host" in tools/hosting.local.json)" — how a refusal names a setting. */
export function whereToSet(target, name) {
  const key = HOSTING_KEYS[target]?.[name];
  return key ? `${name} (or "${key}" in ${HOSTING_CONFIG_FILE})` : name;
}

/** The one sentence every refusal ends with. */
export const HOSTING_HINT =
  `Set them in the environment, or in ${HOSTING_CONFIG_FILE} (untracked — copy tools/hosting.example.json); ` +
  `${HOSTING_CONFIG_VAR} names another file.`;

/** `{ env, path }` for `target`, read from `root` — the one call each tool makes. Throws as `readHostingConfig`. */
export function loadHosting(target, root, env = process.env, home = homedir()) {
  const { path, config } = readHostingConfig(isAbsolute(root) ? root : resolve(root), env);
  return { env: hostingEnv(target, env, config, home), path: config ? path : null };
}
