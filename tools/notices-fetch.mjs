#!/usr/bin/env node
/**
 * Fetch the licence text of a dependency that ships NONE, from the project's own repository at the
 * version in our tree, and record it as a `supply` in `tools/notices.config.json`.
 *
 * ⚠ Decided 2026-10-07: fetch the real texts — explicitly approved. 52 dependencies (the objc2 family,
 * dockview, jni, ndk, unic-*, selectors, …) publish packages with no LICENSE file in them, so the
 * Acknowledgements screen listed them with nothing to read. `tools/notices.mjs` now FAILS on such an
 * entry and names this tool, so a dependency bump that brings one in cannot pass unnoticed.
 *
 * ⚠⚠ **Only the project's own repository, and the version we ship where it can be found:**
 *   1. the commit the crate was published from (`.cargo_vcs_info.json`, written by `cargo publish`),
 *      or the npm package's `gitHead`;
 *   2. else a tag naming the version (`v1.2.3`, `1.2.3`, `<name>-v1.2.3`, …);
 *   3. else the default branch, PINNED to its current commit — and the record says so, because a
 *      licence read from a branch is a weaker claim than one read at the release.
 * The licence files are taken from the package's directory in the repository, or the nearest parent
 * that has any (a workspace's licence usually lives at its root). Every file found is fetched — a
 * dual licence is two files and a NOTICE is a third.
 *
 * Every row records each file's URL, the ref it was read at, and its sha256; `notices.mjs` checks the
 * sha256 on every run.
 *
 * ⚠ `--standard Zlib,Apache-2.0,MIT --spdx-tag v3.29.0` (decided 2026-10-07: add the standard texts): for a
 * project whose own licence file NAMES its licences without reproducing them (objc2's LICENSE.md), also
 * fetch SPDX's standard text of each from github.com/spdx/license-list-data at that tag's commit, into
 * the shared `tools/notices-texts/spdx-license-list-data@<tag>/`. Each is recorded with `standard` and
 * `tag`; `noticesSupply.mjs` refuses one the package does not declare and heads it on the screen as
 * SPDX's standard text, not the project's file.
 *
 * Usage:  node tools/notices-fetch.mjs <name@version>… [--repo owner/repo] [--ref REF] [--path DIR]
 *                                       [--files A,B] [--note "why"] [--standard IDS --spdx-tag TAG]
 *         (run where `npm ci` has installed node_modules and cargo has fetched the crates)
 * Needs:  network; `gh` if present (authenticated GitHub API), else anonymous api.github.com.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";
import { isLicenseFileName, licenseFileNames } from "./noticesText.mjs";

const CONFIG_PATH = "tools/notices.config.json";
const TEXTS_DIR = "tools/notices-texts";

const args = process.argv.slice(2);
const opt = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
/**
 * Overrides for the projects that do not follow the convention: `--files` names the file(s) outright
 * (r-efi keeps its licence in AUTHORS), `--note` says WHY a hand-picked repository, ref or file is the
 * right one — it goes into the recorded `source`, so the reason travels with the text.
 */
const OVERRIDE = { repo: opt("--repo"), ref: opt("--ref"), path: opt("--path"), files: opt("--files"), note: opt("--note") };
const STANDARD = opt("--standard")?.split(",").filter(Boolean) ?? [];
const SPDX_TAG = opt("--spdx-tag");
if (STANDARD.length && !SPDX_TAG) {
  console.error("--standard needs --spdx-tag <tag of github.com/spdx/license-list-data>");
  process.exit(1);
}
const KEYS = args;
if (!KEYS.length) {
  console.error("usage: node tools/notices-fetch.mjs <name@version>… [--repo owner/repo] [--ref REF] [--path DIR]");
  process.exit(1);
}

/** A directory name that is legal on every OS this repository is checked out on (`<` `>` are not, on Windows). */
const safeDirName = (key) => key.replace(/[^A-Za-z0-9._+@-]/g, "_");

const hasGh = (() => {
  try {
    execFileSync("gh", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const apiCache = new Map();
/** GET an api.github.com path; null on 404. */
async function api(path) {
  if (apiCache.has(path)) return apiCache.get(path);
  let out = null;
  if (hasGh) {
    try {
      out = JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
    } catch (e) {
      if (!/404|Not Found/.test(String(e.stderr ?? e.message))) throw new Error(`gh api ${path}: ${e.stderr ?? e.message}`);
    }
  } else {
    const r = await fetch(`https://api.github.com/${path}`, { headers: { accept: "application/vnd.github+json" } });
    if (r.status !== 404) {
      if (!r.ok) throw new Error(`GET api.github.com/${path}: ${r.status}`);
      out = await r.json();
    }
  }
  apiCache.set(path, out);
  return out;
}

const githubRepo = (url) => {
  const m = /github\.com[/:]([^/]+)\/([^/#?]+?)(?:\.git)?\/?(?:[#?].*)?$/.exec(String(url ?? ""));
  return m ? `${m[1]}/${m[2]}` : null;
};

/** Where the installed package is, and what it says about its own origin. */
function locate(name, version) {
  // npm — including the platform-neutral `<parent>-<platform>` name, whose origin is its parent's.
  const npmName = name.endsWith("-<platform>") ? name.slice(0, -"-<platform>".length) : name;
  const pj = join("node_modules", npmName, "package.json");
  if (existsSync(pj)) {
    const p = JSON.parse(readFileSync(pj, "utf8"));
    if (p.version === version) {
      const repo = typeof p.repository === "string" ? p.repository : p.repository?.url;
      return { kind: "npm", repo: githubRepo(repo), commit: p["git" + "Head"] ?? null, path: p.repository?.directory ?? null };
    }
  }
  // cargo — the registry source cargo has already unpacked.
  const registry = join(process.env.CARGO_HOME ?? join(homedir(), ".cargo"), "registry", "src");
  for (const index of existsSync(registry) ? readdirSync(registry) : []) {
    const dir = join(registry, index, `${name}-${version}`);
    if (!existsSync(dir)) continue;
    const toml = readFileSync(join(dir, "Cargo.toml"), "utf8");
    const repo = /^repository\s*=\s*"([^"]+)"/m.exec(toml)?.[1];
    const vcsFile = join(dir, ".cargo_vcs_info.json");
    const vcs = existsSync(vcsFile) ? JSON.parse(readFileSync(vcsFile, "utf8")) : {};
    return { kind: "cargo", repo: githubRepo(repo), commit: vcs.git?.sha1 ?? null, path: vcs.path_in_vcs ?? null };
  }
  return null;
}

/** The ref to read at, and how it was chosen. */
async function resolveRef(repo, name, version, commit) {
  if (OVERRIDE.ref) return { ref: OVERRIDE.ref, how: `${/^[0-9a-f]{40}$/.test(OVERRIDE.ref) ? "commit" : "tag"} ${OVERRIDE.ref}` };
  if (commit) return { ref: commit, how: `commit ${commit}, the commit this version was published from` };
  const bare = name.replace(/^@[^/]+\//, "").replace(/-<platform>$/, "");
  for (const tag of [`v${version}`, `${version}`, `${bare}-v${version}`, `${bare}-${version}`, `${bare}@${version}`, `${bare}/v${version}`, `${name}@${version}`]) {
    if (await api(`repos/${repo}/git/ref/tags/${encodeURIComponent(tag)}`)) return { ref: tag, how: `tag ${tag}` };
  }
  const meta = await api(`repos/${repo}`);
  const branch = meta.default_branch;
  const head = await api(`repos/${repo}/commits/${encodeURIComponent(branch)}`);
  return { ref: head.sha, how: `commit ${head.sha}, the head of ${branch} on ${new Date().toISOString().slice(0, 10)} — no tag names version ${version}` };
}

/** The licence files at `dir` (or the nearest parent with any), at `ref`. */
async function licenceFiles(repo, ref, candidates) {
  for (const start of candidates) {
    if (start === null || start === undefined) continue;
    const listing = await api(`repos/${repo}/contents${start ? `/${start}` : ""}?ref=${encodeURIComponent(ref)}`);
    if (!Array.isArray(listing)) continue; // that directory is not there; try the next guess
    let dir = start;
    for (;;) {
      const here = dir === start ? listing : await api(`repos/${repo}/contents${dir ? `/${dir}` : ""}?ref=${encodeURIComponent(ref)}`);
      const names = licenseFileNames((Array.isArray(here) ? here : []).filter((e) => e.type === "file" && isLicenseFileName(e.name)).map((e) => e.name));
      if (names.length) return { dir, names };
      if (dir === "") break;
      dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
    }
  }
  return null;
}

const config = existsSync(CONFIG_PATH) ? JSON.parse(readFileSync(CONFIG_PATH, "utf8")) : {};
config.supply ??= {};
const today = new Date().toISOString().slice(0, 10);
let failed = 0;

for (const key of KEYS) {
  const at = key.lastIndexOf("@");
  const name = key.slice(0, at);
  const version = key.slice(at + 1);
  const found = locate(name, version) ?? { kind: "?", repo: null, commit: null, path: null };
  const repo = OVERRIDE.repo ?? found.repo;
  if (!repo) {
    console.error(`${key}: no GitHub repository known — pass --repo owner/repo`);
    failed++;
    continue;
  }
  const { ref, how } = await resolveRef(repo, name, version, found.commit);
  const bare = name.replace(/^@[^/]+\//, "").replace(/-<platform>$/, "");
  const files = OVERRIDE.files
    ? { dir: OVERRIDE.path ?? "", names: OVERRIDE.files.split(",") }
    : await licenceFiles(repo, ref, [OVERRIDE.path, found.path, bare, `crates/${bare}`, `packages/${bare}`, ""]);
  if (!files) {
    console.error(`${key}: github.com/${repo} at ${ref} has no licence file in the package's directory or above it`);
    failed++;
    continue;
  }
  const outDir = join(TEXTS_DIR, safeDirName(key));
  mkdirSync(outDir, { recursive: true });
  const fetched = [];
  for (const file of files.names) {
    const path = files.dir ? `${files.dir}/${file}` : file;
    const url = `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`GET ${url}: ${r.status}`);
    const bytes = Buffer.from(await r.arrayBuffer());
    const rel = `${outDir}/${file}`;
    writeFileSync(rel, bytes);
    fetched.push({ file: rel, url, ref, sha256: createHash("sha256").update(bytes).digest("hex") });
    console.log(`${key}: ${url}`);
  }
  if (STANDARD.length) {
    // The tag's COMMIT, so the URL is immutable (an annotated tag's ref names the tag object; peel it).
    const tagRef = await api(`repos/spdx/license-list-data/git/ref/tags/${encodeURIComponent(SPDX_TAG)}`);
    if (!tagRef) throw new Error(`spdx/license-list-data has no tag ${SPDX_TAG}`);
    const commit = tagRef.object.type === "tag" ? (await api(`repos/spdx/license-list-data/git/tags/${tagRef.object.sha}`)).object.sha : tagRef.object.sha;
    const spdxDir = join(TEXTS_DIR, `spdx-license-list-data@${SPDX_TAG}`);
    mkdirSync(spdxDir, { recursive: true });
    for (const id of STANDARD) {
      const url = `https://raw.githubusercontent.com/spdx/license-list-data/${commit}/text/${id}.txt`;
      const r = await fetch(url);
      if (!r.ok) throw new Error(`GET ${url}: ${r.status}`);
      const bytes = Buffer.from(await r.arrayBuffer());
      const rel = `${spdxDir}/${id}.txt`;
      writeFileSync(rel, bytes);
      fetched.push({ file: rel, url, ref: commit, tag: SPDX_TAG, standard: id, sha256: createHash("sha256").update(bytes).digest("hex") });
      console.log(`${key}: ${url}`);
    }
  }
  const kind = found.kind === "cargo" ? "crate" : "package";
  config.supply[key] = {
    textFiles: fetched.map((f) => f.file),
    fetched,
    source:
      `${files.names.join(" and ")} from github.com/${repo}${files.dir ? `/${files.dir}` : " (repository root)"} at ${how}; ` +
      `the published ${kind} ships no licence file` +
      (OVERRIDE.note ? `. ${OVERRIDE.note}` : "") +
      (STANDARD.length
        ? `. ${files.names.join(" and ")} names this ${kind}'s licences (${STANDARD.join(", ")}) without reproducing them, so SPDX's standard text of each follows it, from github.com/spdx/license-list-data ${SPDX_TAG}`
        : ""),
    read: today,
  };
}

config.supply = Object.fromEntries(Object.entries(config.supply).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n");
process.exit(failed ? 1 : 0);
