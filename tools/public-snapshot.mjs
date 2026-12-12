#!/usr/bin/env node
/**
 * The PUBLIC SNAPSHOT — the files at HEAD that the open-source repository gets, written to a folder
 * and checked before anyone commits them anywhere.
 *
 *     node tools/public-snapshot.mjs <out-dir>          write the snapshot, then run the scans
 *     node tools/public-snapshot.mjs <out-dir> --full   ...and `npm ci`, `npm test`, `npm run build` in it
 *
 * ⛔⛔ **WHY THIS EXISTS (decided 2026-10-10: Sequence goes open source at 0.6.4).** The public
 * repository is a CLEAN SNAPSHOT, not this history: "just the things the app needs to build and keep
 * developing". The source was cleaned AT SOURCE first — the licence, the notice and the README are in
 * the tree, the owner's name is held out by `ownerNameSource.mjs` and other companies' product names
 * by `trademarkSource.mjs` — so this tool REWRITES NOTHING. It copies, leaves out what `EXCLUDE`
 * names, and then proves the result, instead of assuming it:
 *
 *   (a) the owner-name guard and the trademark guard, the SNAPSHOT'S OWN COPIES, run against the
 *       snapshot folder and pass — and the name forms the owner-name guard EXCUSES as fixed
 *       upstream are counted as what they are, text still in the copy (`ownerFormsExcused`);
 *   (b) `leakRules()` find no private account or repository name, home directory, hosting account
 *       or server, internal host, private e-mail address, key or token — every hit is listed;
 *   (c) the tests that read a left-out document skip in the public copy with a reason, through
 *       `publicCopySkip` below — `--full` is what proves it, by running the suite there;
 *   (d) with `--full`: `npm ci`, `npm test` and `npm run build` pass in the snapshot folder.
 *
 * Exit 0 only when every check passed. A hit is not fixed here — the snapshot is left in place for
 * reading, and the fix is made at source and the snapshot taken again.
 *
 * ⚠⚠ **FROM HEAD, AND ONLY FROM A CLEAN TREE.** The files are read out of git's object store at
 * HEAD (`git ls-tree` + `git cat-file --batch`), never from the working tree, so an untracked or
 * ignored file — a mutation-control log, a probe's screenshots, an `.env`, a scratch fixture — can
 * never reach the snapshot. And the tool refuses to run on a dirty tree, untracked files included,
 * because the snapshot would then not be what the person running it is looking at.
 *
 * ⚠ It never deletes anything: an existing, non-empty `<out-dir>` is refused, and so is one inside
 * this repository (the snapshot would turn up in `git status` as untracked work).
 *
 * ▶ The FIRST PUBLIC COMMIT is a separate, deliberate step, made in the snapshot folder with the
 * identity set FOR THAT REPOSITORY ONLY — never `--global`:
 *
 *     git init && git config user.name "Amalgative" && git config user.email "support@amalgative.com"
 *     git add . && git commit -m "Amalgative Sequence <version> — first public release"
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Left out of the snapshot. One list — every entry with its reason, and nothing left out anywhere
 * else. Repo-relative and `/`-separated; a trailing `/` is a directory; `*` matches within one path
 * segment; a pattern that opens with a `**` segment matches at any depth.
 * `kind: "internal-document"` marks the documents whose absence means "this is the public copy" to
 * `publicCopySkip`.
 *
 * ⚠ Other sessions taking a public snapshot of a sibling repository read THIS list to agree on what
 * is left out — keep it the one place, and keep every entry's reason a sentence.
 */
export const EXCLUDE = [
  // ── The internal documents: how the work is run, not what it builds ──────────────────────────
  { pattern: "HANDOFF.md", kind: "internal-document", reason: "session hand-off notes between working sessions" },
  { pattern: "NEXT_SESSION*.md", kind: "internal-document", reason: "the next session's brief, its local notes and its prompt" },
  { pattern: "PM_PROMPT.md", kind: "internal-document", reason: "the project manager session's prompt" },
  { pattern: "ROADMAP*.md", kind: "internal-document", reason: "internal planning status and the reasoning behind each row" },
  { pattern: "RELEASE.md", kind: "internal-document", reason: "the internal release runbook and roster" },
  { pattern: "MUTATION_SURVIVORS.*", kind: "internal-document", reason: "the internal mutation-testing record (the sweep writes a fresh one where it runs)" },
  { pattern: "handoff/", kind: "internal-document", reason: "session hand-off documents" },
  { pattern: "reconciliation/", kind: "internal-document", reason: "patches and notes for the sibling repositories, which are not published with this one" },

  // ── One machine's or one session's configuration ─────────────────────────────────────────────
  { pattern: ".claude/", kind: "session-config", reason: "agent configuration, skills and launch settings for the working sessions" },
  { pattern: ".devenv/", kind: "session-config", reason: "this development machine's display and viewport settings" },
  { pattern: ".vscode/", kind: "session-config", reason: "one editor's workspace recommendations" },

  // ── Workflows that can only run privately ────────────────────────────────────────────────────
  {
    pattern: ".github/workflows/couplings.yml",
    kind: "private-workflow",
    reason:
      "checks out an unreleased sibling repository by its private name and needs a private token — it " +
      "cannot run in the public repository (decided 2026-10-13: leave it out of the public copy)",
  },

  // ── Tools that only serve the documents above ────────────────────────────────────────────────
  { pattern: "tools/doc-audit.mjs", kind: "session-tool", reason: "audits only NEXT_SESSION.md, HANDOFF.md and MUTATION_SURVIVORS.*, none of which is published; nothing else runs it" },

  // ── Local artefacts `.gitignore` keeps out — never tracked today; listed so a force-added one stays out ──
  { pattern: "**/*.log", kind: "local-artefact", reason: "a log — mutation-control and sweep logs quote tests and run to megabytes" },
  { pattern: "**/.env", kind: "local-artefact", reason: "local environment — may hold credentials" },
  { pattern: "**/.env.*", kind: "local-artefact", reason: "local environment — may hold credentials", unless: /(^|\/)\.env\.example$/ },
  { pattern: "**/*.local", kind: "local-artefact", reason: "a machine-local override" },
  { pattern: "**/.DS_Store", kind: "local-artefact", reason: "a macOS folder-view file" },
  { pattern: ".mutation-*", kind: "local-artefact", reason: "a mutation fixture leaked by a killed run (see `.gitignore`)" },
];

const globToRegExp = (p) => {
  const anyDepth = p.startsWith("**/");
  const body = (anyDepth ? p.slice(3) : p).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
  return new RegExp(`^${anyDepth ? "(?:.*/)?" : ""}${body}${p.endsWith("/") ? "" : "$"}`);
};

/** The `EXCLUDE` entry that leaves `rel` out, or null. */
export function exclusionFor(rel, table = EXCLUDE) {
  for (const e of table) {
    if (e.unless && e.unless.test(rel)) continue;
    if (globToRegExp(e.pattern).test(rel)) return e;
  }
  return null;
}

/* ── git ─────────────────────────────────────────────────────────────────────────────────────── */

function git(repo, args, input) {
  const r = spawnSync("git", args, { cwd: repo, input, maxBuffer: 1 << 30 });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed (${r.status}): ${r.stderr.toString().trim()}`);
  }
  return r.stdout;
}

/** Every path with uncommitted work: staged, unstaged and untracked (ignored files are not work). */
export function dirtyPaths(repo) {
  const out = git(repo, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]).toString("utf8");
  const parts = out.split("\0").filter(Boolean);
  const paths = [];
  for (let i = 0; i < parts.length; i++) {
    paths.push(parts[i].slice(3));
    if (/^[RC]/.test(parts[i])) i++; // a rename's second entry is the original path
  }
  return paths;
}

/** The tree at HEAD: `{ mode, type, sha, path }` for every entry, recursively. */
export function treeAtHead(repo) {
  const out = git(repo, ["ls-tree", "-r", "-z", "--full-tree", "HEAD"]).toString("utf8");
  return out
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf("\t");
      const [mode, type, sha] = line.slice(0, tab).split(" ");
      return { mode, type, sha, path: line.slice(tab + 1) };
    });
}

/** Blob contents for `shas`, in order, from one `git cat-file --batch`. */
function blobs(repo, shas) {
  if (shas.length === 0) return [];
  const buf = git(repo, ["cat-file", "--batch"], shas.join("\n") + "\n");
  const out = [];
  let at = 0;
  for (const sha of shas) {
    const nl = buf.indexOf(0x0a, at);
    const header = buf.subarray(at, nl).toString("utf8");
    const [got, type, size] = header.split(" ");
    if (got !== sha || type !== "blob") throw new Error(`git cat-file: expected blob ${sha}, got "${header}"`);
    const start = nl + 1;
    out.push(buf.subarray(start, start + Number(size)));
    at = start + Number(size) + 1;
  }
  return out;
}

/* ── the snapshot ────────────────────────────────────────────────────────────────────────────── */

/**
 * Write the files at HEAD, minus `EXCLUDE`, into `outDir`. Refuses (throws, writing nothing) on a
 * dirty tree, an `outDir` inside the repository, or an `outDir` that already holds anything.
 * Returns what was written and what was left out, each with its reason.
 */
export function makeSnapshot(repo, outDir, { exclude = EXCLUDE } = {}) {
  repo = resolve(repo);
  outDir = resolve(outDir);
  const top = git(repo, ["rev-parse", "--show-toplevel"]).toString("utf8").trim();
  const inside = relative(resolve(top), outDir);
  if (inside === "" || (!inside.startsWith("..") && !isAbsolute(inside))) {
    throw new Error(`refusing: ${outDir} is inside the repository — the snapshot would show up as untracked work`);
  }
  const dirty = dirtyPaths(repo);
  if (dirty.length) {
    throw new Error(
      `refusing: the tree is dirty — the snapshot is taken from HEAD, so commit or set aside first:\n` +
        dirty.map((p) => `  ${p}`).join("\n"),
    );
  }
  if (existsSync(outDir) && readdirSync(outDir).length) {
    throw new Error(`refusing: ${outDir} is not empty — this tool never deletes; choose a new folder`);
  }

  const tree = treeAtHead(repo);
  const head = git(repo, ["rev-parse", "HEAD"]).toString("utf8").trim();
  const kept = [];
  const left = [];
  for (const e of tree) {
    if (e.type === "commit") throw new Error(`refusing: ${e.path} is a submodule — not supported`);
    if (e.path.includes("\n")) throw new Error(`refusing: a tracked path holds a newline: ${JSON.stringify(e.path)}`);
    const x = exclusionFor(e.path, exclude);
    if (x) left.push({ path: e.path, pattern: x.pattern, kind: x.kind, reason: x.reason });
    else kept.push(e);
  }
  const unused = exclude.filter((x) => !left.some((l) => l.pattern === x.pattern)).map((x) => x.pattern);

  mkdirSync(outDir, { recursive: true });
  const contents = blobs(repo, kept.map((e) => e.sha));
  let bytes = 0;
  kept.forEach((e, i) => {
    const abs = join(outDir, ...e.path.split("/"));
    mkdirSync(dirname(abs), { recursive: true });
    if (e.mode === "120000") {
      symlinkSync(contents[i].toString("utf8"), abs);
    } else {
      writeFileSync(abs, contents[i]);
      if (e.mode === "100755") chmodSync(abs, 0o755);
    }
    bytes += contents[i].length;
  });
  return { head, outDir, files: kept.map((e) => e.path), excluded: left, unusedPatterns: unused, bytes };
}

/* ── (c) the tests that read a left-out document ─────────────────────────────────────────────── */

/**
 * For a test that reads `rel`, an internal document the snapshot leaves out: the `skip` reason in
 * the public copy, and `false` everywhere else.
 *
 * ⚠⚠ **"Absent" alone is NOT enough to skip**, or deleting `RELEASE.md` here would quietly turn its
 * guard off. The public copy is recognised by EVERY internal document being absent from `repoDir`'s
 * top level; while any one of them is still there this is the private tree, the test runs, and a
 * missing document fails it as it should.
 */
export function publicCopySkip(repoDir, rel, { exclude = EXCLUDE } = {}) {
  if (existsSync(join(repoDir, rel))) return false;
  const docs = exclude.filter((e) => e.kind === "internal-document");
  // Only a document the snapshot leaves out may be missing for that reason; anything else is a failure.
  if (!docs.some((e) => globToRegExp(e.pattern).test(rel))) return false;
  const present = readdirSync(repoDir).filter((name) =>
    docs.some((e) => {
      const re = globToRegExp(e.pattern);
      return re.test(name) || re.test(`${name}/`);
    }),
  );
  if (present.length) return false;
  return `${rel} is an internal document, not in the public copy (tools/public-snapshot.mjs leaves it out)`;
}

/* ── (b) what must not be published ──────────────────────────────────────────────────────────── */

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

/**
 * The private GitHub account the repository lives under, as SHA-256 of the lower-cased name — the
 * owner-name guard's reason applies: a list spelled out in this file would publish the name it
 * exists to keep out. `src/publicSnapshot.test.ts` proves the hash against the private checkout's
 * own `origin` remote, without spelling it either.
 */
export const PRIVATE_ACCOUNT_SHA256 = ["581e4e8ef3edd601085539b643e553db4b2f364961ccec79227e94f3377fa742"];

/**
 * Users in example home paths that are made up — each says where it comes from. Anything else
 * after `/home/`, `/Users/` or `C:\Users\` is reported.
 */
export const PLACEHOLDER_USERS = {
  me: "the chooser's and the shell's example paths",
  u: "a one-letter example in the chooser's path tests",
  x: "a one-letter example",
  user: "the generic example",
  runner: "the GitHub-hosted runner's own home directory",
  dh_web: "a made-up hosting user in deploy-web's tests",
  dl_user: "a made-up hosting user in publishSsh's tests",
  qvole: "the owner-name guard's made-up user, in its own tests",
};

/** Paths whose text is other people's, reproduced verbatim — their authors' e-mail addresses ship. */
export const THIRD_PARTY = /^(tools\/notices-texts\/|src\/generated\/notices\.ts$|tools\/notices\.config\.json$)/;

/** E-mail domains reserved for examples (RFC 2606 / RFC 6761) — they reach nobody. */
const RESERVED_MAIL = /(^|\.)(example|test|invalid|localhost)$|^example\.(com|net|org)$/i;
const FILE_TLD = /^(png|jpe?g|gif|svg|ico|icns|webp|ts|tsx|js|mjs|cjs|json|md|html|css|rs|toml|ya?ml|txt|pdf)$/i;
const INTERNAL_SUFFIX = /\.(local|lan|internal|intranet|corp|home\.arpa|ts\.net)$/i;
const PRIVATE_IPV4 = /\b(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g;
const octetsOk = (ip) => ip.split(".").every((o) => Number(o) <= 255);

const all = (re, text, pick = (m) => m) => {
  const out = [];
  for (const m of text.matchAll(re)) {
    const r = pick(m);
    if (r) out.push({ index: m.index + (r.offset ?? 0), match: r.match ?? m[0] });
  }
  return out;
};

/**
 * Each rule: `(text, rel) => [{ index, match }]`. Built per run, because two inputs are the
 * running machine's: its host name, and the private account (overridable for the tests).
 */
export function leakRules({ accountSha256 = PRIVATE_ACCOUNT_SHA256, host = hostname(), placeholders = PLACEHOLDER_USERS } = {}) {
  const accounts = new Set(accountSha256);
  const hostWord = String(host).split(".")[0].toLowerCase();
  const watchHost = hostWord.length >= 4 && hostWord !== "localhost" ? hostWord : null;
  return [
    {
      id: "private-account",
      what: "the private GitHub account",
      find: (text) => all(/[A-Za-z0-9]+/g, text, (m) => accounts.has(sha256(m[0].toLowerCase())) && { match: m[0] }),
    },
    {
      id: "private-repo",
      what: "a private repository's name (the family's `amalgative_<name>` slugs)",
      find: (text) => all(/\bamalgative_[a-z][a-z_]*\b/g, text),
    },
    {
      id: "home-path",
      what: "a real user's home directory",
      find: (text) =>
        all(/(?:\/var\/home|\/home|\/Users|\b[A-Za-z]:(?:\\\\|\\|\/)Users)(?:\\\\|\\|\/)([A-Za-z0-9._-]+)/g, text, (m) =>
          !Object.hasOwn(placeholders, m[1]) && { match: m[0] }),
    },
    {
      id: "hosting-account",
      what: "a hosting shell account (DreamHost's generated `dh_` user names)",
      find: (text) => all(/\bdh_(?=[a-z0-9]*\d)[a-z0-9]{6}\b/g, text),
    },
    {
      id: "hosting-server",
      what: "a hosting provider's own server host name",
      find: (text) =>
        all(/\b([a-z0-9-]+)\.dreamhost(?:ers)?\.com\b/gi, text, (m) => !/^(www|panel|help)$/i.test(m[1]) && { match: m[0] }),
    },
    {
      id: "internal-host",
      what: "an internal host — a private address, an internal domain, or the machine that made the snapshot",
      find: (text) => [
        ...all(PRIVATE_IPV4, text, (m) => octetsOk(m[0]) && { match: m[0] }),
        ...all(/\b(?:https?|wss?|ssh|sftp):\/\/(?:[^@\s/]+@)?([A-Za-z0-9.-]+)/g, text, (m) =>
          INTERNAL_SUFFIX.test(m[1]) && { match: m[0] }),
        ...(watchHost ? all(new RegExp(`\\b${watchHost.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), text) : []),
      ],
    },
    {
      id: "email",
      what: "an e-mail address other than support@amalgative.com",
      find: (text, rel) =>
        THIRD_PARTY.test(rel)
          ? []
          : all(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.([A-Za-z]{2,}))\b/g, text, (m) => {
              const addr = m[0].toLowerCase();
              if (addr === "support@amalgative.com" || addr === "git@github.com") return null;
              if (RESERVED_MAIL.test(m[1]) || FILE_TLD.test(m[2])) return null;
              return { match: m[0] };
            }),
    },
    {
      id: "secret",
      what: "a private key, a token or a credential value",
      find: (text) => [
        ...all(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, text),
        // A minisign/rsign SECRET key, as text or base64-wrapped as Tauri stores it.
        ...all(/untrusted comment: [^\n]*secret key[^\n]*\n\s*[A-Za-z0-9+/]{40,}={0,2}/g, text),
        ...all(/dW50cnVzdGVkIGNvbW1lbnQ6[A-Za-z0-9+/]+={0,2}/g, text, (m) =>
          /secret key/i.test(Buffer.from(m[0], "base64").toString("latin1")) && { match: m[0] }),
        ...all(/\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|sk-(?:ant-)?[A-Za-z0-9_-]{20,})\b/g, text),
        // A credential-named field assigned a long value with both letters and digits in it.
        ...all(/\b[A-Za-z_]*(?:secret|token|passw(?:or)?d|api[_-]?key|private[_-]?key|access[_-]?key)[A-Za-z_]*["']?\s*[:=]\s*["']((?=[^"'\s]*\d)(?=[^"'\s]*[A-Za-z])[A-Za-z0-9+/_=.-]{16,})["']/gi, text),
      ],
    },
  ];
}

/** File NAMES that are keys or credentials whatever they hold. */
const SECRET_FILE = /(^|\/)(id_(rsa|dsa|ecdsa|ed25519)|[^/]+\.(pem|p12|pfx|keystore|jks|key))$/i;

/** Every hit of `rules` in the files `files` under `dir`. A file's PATH is published too. */
export function scanLeaks(dir, files, rules = leakRules()) {
  const hits = [];
  for (const rel of files) {
    if (SECRET_FILE.test(rel)) hits.push({ rule: "secret", file: rel, line: 0, match: rel, context: "a key or credential file" });
    for (const r of rules) for (const h of r.find(rel, rel)) hits.push({ rule: r.id, file: rel, line: 0, match: h.match, context: rel });
    const abs = join(dir, ...rel.split("/"));
    let buf;
    try {
      if (!statSync(abs).isFile()) continue;
      buf = readFileSync(abs);
    } catch (e) {
      if (e.code === "ENOENT") continue;
      throw e;
    }
    if (buf.subarray(0, 8192).includes(0)) continue; // binary
    const text = buf.toString("utf8");
    const found = rules.flatMap((r) => r.find(text, rel).map((h) => ({ ...h, rule: r.id })));
    found.sort((a, b) => a.index - b.index);
    let line = 1;
    let nl = text.indexOf("\n");
    for (const h of found) {
      while (nl >= 0 && nl < h.index) {
        line++;
        nl = text.indexOf("\n", nl + 1);
      }
      const context = text.slice(Math.max(0, h.index - 30), h.index + h.match.length + 30).replace(/\s+/g, " ");
      hits.push({ rule: h.rule, file: rel, line, match: h.match, context });
    }
  }
  return hits;
}

/* ── (a) the guards, and (d) the build ───────────────────────────────────────────────────────── */

/** Run one of the snapshot's OWN guard scripts with the snapshot as its working directory. */
export function runGuard(dir, script) {
  const r = spawnSync(process.execPath, [join("tools", script)], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28 });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  return { script, ok: r.status === 0, status: r.status, summary: output.split("\n").pop() ?? "", output };
}

export const GUARDS = ["ownerNameSource.mjs", "trademarkSource.mjs"];

/**
 * The owner's name forms the owner-name guard EXCUSES in the snapshot — in VENDORED, PINNED and
 * EXEMPT_AFTER files — as `{ file, line, what, reason }`.
 *
 * ⛔⛔ **A GUARD THAT PASSES IS NOT A NAME THAT IS GONE.** The guard excuses those files by design:
 * the fix is made upstream and synced down, never here. But the text is IN the public copy all the
 * same, and on 2026-10-13 the first snapshot carried 24 such occurrences in 13 files while the guard
 * printed "0 hit(s)". So they are reported here, by file, line and kind only — the forms themselves
 * are never printed — and they keep the snapshot NOT READY until the upstream fix is synced down.
 * The snapshot's OWN copy of the guard is what is asked, as for (a).
 */
export async function ownerFormsExcused(dir, opts = {}) {
  const mod = await import(pathToFileURL(join(dir, "tools", "ownerNameSource.mjs")).href);
  const { excused } = mod.scanOwnerName(dir, opts);
  const find = mod.formMatcher(opts.forms);
  const out = [];
  for (const file of new Set(excused.map((e) => e.file))) {
    const text = readFileSync(join(dir, ...file.split("/")), "utf8");
    const reason = excused.find((e) => e.file === file).reason;
    for (const h of find(text)) out.push({ file, line: text.slice(0, h.index).split("\n").length, what: h.what, reason });
  }
  return out;
}

/** Each `# tests …` block of a TAP run, as `{ tests, pass, fail, cancelled, skipped, todo }`. */
export function tapSummaries(tap) {
  const out = [];
  let cur = null;
  for (const line of tap.split("\n")) {
    const m = /^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$/.exec(line);
    if (!m) continue;
    if (m[1] === "tests") out.push((cur = {}));
    if (cur) cur[m[1]] = Number(m[2]);
  }
  return out;
}

function npm(dir, args) {
  const r = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", args, {
    cwd: dir,
    encoding: "utf8",
    maxBuffer: 1 << 30,
    env: { ...process.env, NODE_TEST_CONTEXT: undefined },
  });
  return { ok: r.status === 0, status: r.status, output: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

/* ── CLI ─────────────────────────────────────────────────────────────────────────────────────── */

async function main(argv) {
  const args = argv.filter((a) => !a.startsWith("--"));
  const full = argv.includes("--full");
  if (args.length !== 1) {
    console.error("usage: node tools/public-snapshot.mjs <out-dir> [--full]");
    return 2;
  }
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  let snap;
  try {
    snap = makeSnapshot(repo, args[0]);
  } catch (e) {
    console.error(`public-snapshot: ${e.message}`);
    return 1;
  }
  const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
  console.log(`public-snapshot: HEAD ${snap.head.slice(0, 12)} → ${snap.outDir}`);
  console.log(`  ${snap.files.length} files, ${mb(snap.bytes)}; ${snap.excluded.length} tracked files left out:`);
  const byPattern = new Map();
  for (const x of snap.excluded) byPattern.set(x.pattern, [...(byPattern.get(x.pattern) ?? []), x]);
  for (const [p, xs] of byPattern) console.log(`    ${String(xs.length).padStart(3)}  ${p} — ${xs[0].reason}`);
  if (snap.unusedPatterns.length) console.log(`  (patterns matching nothing at HEAD: ${snap.unusedPatterns.join(", ")})`);

  let failed = false;
  console.log("\n(a) the guards, run on the snapshot:");
  for (const g of GUARDS) {
    const r = runGuard(snap.outDir, g);
    if (!r.ok) failed = true;
    console.log(`  ${r.ok ? "pass" : "FAIL"}  ${g}: ${r.summary}`);
    if (!r.ok) for (const l of r.output.split("\n").slice(0, -1)) console.log(`        ${l}`);
  }
  const excused = await ownerFormsExcused(snap.outDir);
  if (excused.length) failed = true;
  console.log(
    `  ${excused.length ? "HIT " : "none"}  the owner's name forms that guard EXCUSES (fixed upstream) are still in the copy: ` +
      `${excused.length} in ${new Set(excused.map((e) => e.file)).size} file(s)`,
  );
  for (const e of excused) console.log(`        ${e.file}:${e.line}: ${e.what} — ${String(e.reason).split(/[;—]/)[0].trim()}`);

  console.log("\n(b) what must not be published:");
  const rules = leakRules();
  const hits = scanLeaks(snap.outDir, snap.files, rules);
  for (const r of rules) {
    const mine = hits.filter((h) => h.rule === r.id);
    console.log(`  ${mine.length ? "HIT " : "none"}  ${r.id} — ${r.what}: ${mine.length}`);
    for (const h of mine) console.log(`        ${h.file}:${h.line}: ${h.match}  …${h.context}…`);
  }
  if (hits.length) failed = true;
  console.log(`  ${hits.length} hit(s) in ${new Set(hits.map((h) => h.file)).size} file(s)`);

  if (full) {
    console.log("\n(c)+(d) npm ci, npm test, npm run build in the snapshot:");
    for (const [label, a] of [["npm ci", ["ci"]], ["npm test", ["test"]], ["npm run build", ["run", "build"]]]) {
      const r = npm(snap.outDir, a);
      if (!r.ok) failed = true;
      console.log(`  ${r.ok ? "pass" : "FAIL"}  ${label} (exit ${r.status})`);
      if (label === "npm test") {
        for (const s of tapSummaries(r.output)) console.log(`        ${JSON.stringify(s)}`);
        for (const l of r.output.split("\n").filter((x) => /^not ok |# SKIP/.test(x))) console.log(`        ${l}`);
      }
      if (!r.ok && label !== "npm test") console.log(r.output.split("\n").slice(-20).map((l) => `        ${l}`).join("\n"));
    }
  } else {
    console.log("\n(c)+(d) not run — add --full for npm ci, npm test and npm run build in the snapshot");
  }

  console.log(`\npublic-snapshot: ${failed ? "NOT READY — fix at source and take the snapshot again" : "ready"}`);
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
