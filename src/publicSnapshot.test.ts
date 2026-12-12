import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  EXCLUDE,
  exclusionFor,
  leakRules,
  makeSnapshot,
  ownerFormsExcused,
  PRIVATE_ACCOUNT_SHA256,
  publicCopySkip,
  scanLeaks,
  tapSummaries,
  // @ts-expect-error — untyped tool module, imported so the REAL snapshot tool is tested
} from "../tools/public-snapshot.mjs";
// @ts-expect-error — untyped tool module
import { NOT_PUBLISHED as OWNER_NOT_PUBLISHED } from "../tools/ownerNameSource.mjs";
// @ts-expect-error — untyped tool module
import { NOT_PUBLISHED as TRADEMARK_NOT_PUBLISHED } from "../tools/trademarkSource.mjs";

/**
 * `tools/public-snapshot.mjs` — the open-source copy is HEAD minus one exclusion list, taken only
 * from a clean tree, and scanned for what must not be published.
 *
 * ⚠⚠ **EVERY PLANTED VALUE BELOW IS ASSEMBLED AT RUN TIME.** This file is itself published, and the
 * snapshot's own scan reads it: a key, a home path or a private repository name written out here
 * would be a hit in the very copy the tool checks. The last test holds that shut by scanning this
 * file and the tool with the real rules.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** ⚠ Scratch under node_modules/ — `fixtureIsolation.test.ts` says why. */
const SCRATCH = join(REPO, "node_modules");
const GIT_ABSENT = spawnSync("git", ["--version"]).status !== 0;

type Hit = { rule: string; file: string; line: number; match: string };

function git(dir: string, ...args: string[]) {
  const r = spawnSync(
    "git",
    ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "-c", "commit.gpgsign=false", ...args],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

/** A committed repository holding `files`; returns its folder and a fresh scratch folder beside it. */
function fixtureRepo(files: Record<string, string>, executable: string[] = []) {
  const base = mkdtempSync(join(SCRATCH, ".public-snapshot-"));
  const repo = join(base, "repo");
  mkdirSync(repo);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    writeFileSync(join(repo, rel), text);
  }
  for (const rel of executable) chmodSync(join(repo, rel), 0o755);
  git(repo, "init", "-q");
  git(repo, "add", "--force", ".");
  git(repo, "commit", "-q", "-m", "fixture");
  return { base, repo, out: join(base, "out") };
}

const FILES: Record<string, string> = {
  "README.md": "# kept\n",
  "src/a.ts": "export const a = 1;\n",
  "plan.md": "kept — a design document\n",
  "HANDOFF.md": "internal\n",
  "NEXT_SESSION.md": "internal\n",
  "NEXT_SESSION_LOCAL.md": "internal\n",
  "PM_PROMPT.md": "internal\n",
  "ROADMAP.md": "internal\n",
  "ROADMAP_NOTES.md": "internal\n",
  "RELEASE.md": "internal\n",
  "MUTATION_SURVIVORS.json": "{}\n",
  "MUTATION_SURVIVORS.md": "internal\n",
  "handoff/x.md": "internal\n",
  "reconciliation/y.patch": "internal\n",
  ".claude/agents/b.md": "internal\n",
  ".devenv/viewport.env": "DISPLAY=:96\n",
  ".vscode/extensions.json": "{}\n",
  "tools/doc-audit.mjs": "// internal\n",
  "tools/run.sh": "#!/bin/sh\necho kept\n",
  "sub/debug.log": "a force-added log\n",
  ".env.local": "TOKEN=x\n",
  ".env.example": "TOKEN=\n",
  "src/.DS_Store": "x",
};
const KEPT = [".env.example", "README.md", "plan.md", "src/a.ts", "tools/run.sh"];

function listFiles(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(join(dir, name)).isDirectory()) out.push(...listFiles(join(dir, name), rel));
    else out.push(rel);
  }
  return out.sort();
}

test("⚠⚠ the snapshot is HEAD minus the exclusion list — exactly the kept files, byte for byte, the executable bit kept", { skip: GIT_ABSENT ? "git is not installed" : false }, () => {
  const f = fixtureRepo(FILES, ["tools/run.sh"]);
  try {
    const snap = makeSnapshot(f.repo, f.out);
    assert.deepEqual([...snap.files].sort(), KEPT);
    assert.deepEqual(listFiles(f.out), KEPT, "what is on disk is what the tool says it wrote");
    for (const rel of KEPT) assert.equal(readFileSync(join(f.out, rel), "utf8"), FILES[rel], rel);
    if (process.platform !== "win32") {
      assert.ok(statSync(join(f.out, "tools/run.sh")).mode & 0o100, "tools/run.sh lost its executable bit");
      assert.equal(statSync(join(f.out, "README.md")).mode & 0o111, 0, "README.md gained an executable bit");
    }
    // Every left-out file is accounted for, each with a reason.
    const left = snap.excluded.map((x: { path: string }) => x.path).sort();
    assert.deepEqual(left, Object.keys(FILES).filter((p) => !KEPT.includes(p)).sort());
    for (const x of snap.excluded) assert.ok(String(x.reason).trim().length > 10, `${x.path}: no reason`);
  } finally {
    rmSync(f.base, { recursive: true, force: true });
  }
});

test("⚠⚠ a dirty tree is REFUSED — a modified tracked file, and an untracked one — and nothing is written", { skip: GIT_ABSENT ? "git is not installed" : false }, () => {
  const f = fixtureRepo({ "README.md": "# clean\n" });
  try {
    writeFileSync(join(f.repo, "README.md"), "# edited\n");
    assert.throws(() => makeSnapshot(f.repo, f.out), /dirty[\s\S]*README\.md/);
    assert.equal(existsSync(f.out), false, "a refused run wrote the out folder");

    git(f.repo, "checkout", "--", "README.md");
    writeFileSync(join(f.repo, "notes.txt"), "uncommitted work\n");
    assert.throws(() => makeSnapshot(f.repo, f.out), /dirty[\s\S]*notes\.txt/);
    assert.equal(existsSync(f.out), false);

    rmSync(join(f.repo, "notes.txt"));
    const snap = makeSnapshot(f.repo, f.out); // control: clean again, and it runs
    assert.deepEqual(snap.files, ["README.md"]);
  } finally {
    rmSync(f.base, { recursive: true, force: true });
  }
});

test("⚠ an out folder that holds anything, or sits inside the repository, is refused — the tool never deletes", { skip: GIT_ABSENT ? "git is not installed" : false }, () => {
  const f = fixtureRepo({ "README.md": "# r\n" });
  try {
    mkdirSync(f.out);
    writeFileSync(join(f.out, "keep-me.txt"), "someone's file\n");
    assert.throws(() => makeSnapshot(f.repo, f.out), /not empty/);
    assert.equal(readFileSync(join(f.out, "keep-me.txt"), "utf8"), "someone's file\n");
    assert.throws(() => makeSnapshot(f.repo, join(f.repo, "snap")), /inside the repository/);
  } finally {
    rmSync(f.base, { recursive: true, force: true });
  }
});

test("⚠⚠ ONE list: every document either guard calls 'not in the public snapshot' is left out by the snapshot tool", () => {
  const sample = (p: string) => (p.endsWith("/") ? `${p}a.md` : p.replace(/\*/g, "X"));
  const claimed = [OWNER_NOT_PUBLISHED, TRADEMARK_NOT_PUBLISHED]
    .flatMap((t: Record<string, string>) => Object.entries(t))
    .filter(([, why]) => /not in the public snapshot/.test(why))
    .map(([p]) => p);
  assert.ok(claimed.length >= 8, `only ${claimed.length} entries claim to be out of the snapshot — the filter stopped matching`);
  const notLeft = claimed.filter((p) => !exclusionFor(sample(p)));
  assert.deepEqual(notLeft, [], "a guard skips these as unpublished, but the snapshot would publish them unscanned");
  // And the other way: the licence texts the guards skip as other people's words ARE published.
  assert.equal(exclusionFor("tools/notices-texts/x/LICENSE"), null);
  assert.equal(exclusionFor("src/generated/notices.ts"), null);
  for (const e of EXCLUDE) assert.ok(String(e.reason).trim().length > 10, `${e.pattern}: no reason`);
});

test("⚠⚠ publicCopySkip skips ONLY in the public copy — a document missing beside the others is a failure, not a skip", () => {
  const base = mkdtempSync(join(SCRATCH, ".public-snapshot-skip-"));
  try {
    writeFileSync(join(base, "package.json"), "{}\n");
    const why = publicCopySkip(base, "RELEASE.md");
    assert.match(String(why), /RELEASE\.md is an internal document, not in the public copy/);
    assert.equal(publicCopySkip(base, "plan.md"), false, "a PUBLISHED document missing is a failure even in the public copy");

    writeFileSync(join(base, "HANDOFF.md"), "x\n"); // the private tree, with RELEASE.md deleted
    assert.equal(publicCopySkip(base, "RELEASE.md"), false, "a deleted RELEASE.md in the private tree must FAIL its test, not skip it");
    rmSync(join(base, "HANDOFF.md"));
    mkdirSync(join(base, "handoff")); // a directory entry counts too
    assert.equal(publicCopySkip(base, "RELEASE.md"), false);
    rmSync(join(base, "handoff"), { recursive: true });

    writeFileSync(join(base, "RELEASE.md"), "x\n");
    assert.equal(publicCopySkip(base, "RELEASE.md"), false, "present: the test runs");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

/* ── (b) the leak scan ─────────────────────────────────────────────────────────────────────── */

const ACCOUNT = "zarbok"; // made up; the real account is proven against `origin` below
const rules = leakRules({
  accountSha256: [createHash("sha256").update(ACCOUNT).digest("hex")],
  host: "frobhost.example",
});
const scan = (files: Record<string, string>): Hit[] => {
  const base = mkdtempSync(join(SCRATCH, ".public-snapshot-scan-"));
  try {
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(dirname(join(base, rel)), { recursive: true });
      writeFileSync(join(base, rel), text);
    }
    return scanLeaks(base, Object.keys(files), rules);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
};
const rulesHit = (text: string, rel = "src/x.ts") => scan({ [rel]: text }).map((h) => h.rule);

// Assembled, so this file's own text carries none of them (see the header).
const SLUG = "amalgative" + "_sequence";
const PEM = "-----BEGIN " + "RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----";
const MINISIGN_SECRET_B64 = Buffer.from("untrusted comment: " + "rsign encrypted secret key\nRWRTY0Iy" + "A".repeat(60) + "\n").toString("base64");
const MINISIGN_PUBLIC_B64 = Buffer.from("untrusted comment: minisign public key: 77538B\nRWT+" + "B".repeat(52) + "\n").toString("base64");
const GH_TOKEN = "gh" + "p_" + "a1B2c3D4e5".repeat(3) + "f6G7h8";

test("⚠⚠ a planted private account, private repository name, home path, hosting account and server are each CAUGHT", () => {
  assert.deepEqual(rulesHit(`see github.com/${ACCOUNT}/thing`), ["private-account"]);
  assert.deepEqual(rulesHit(`clone ${SLUG} here`), ["private-repo"]);
  assert.deepEqual(rulesHit(`const p = "/var/home/${"zed"}rose/Dev/app";`), ["home-path"]);
  assert.deepEqual(rulesHit(`C:\\Users\\${"zed"}\\AppData`), ["home-path"]);
  assert.deepEqual(rulesHit(`user = "${"dh_"}k3x9qz"`), ["hosting-account"]);
  assert.deepEqual(rulesHit(`host ${"iad1-shared-b7"}.dreamhost.com`), ["hosting-server"]);
  // A file NAME is published too.
  assert.deepEqual(scan({ [`docs/${SLUG}.md`]: "fine\n" }).map((h) => h.rule), ["private-repo"]);
});

test("⚠⚠ a planted internal host, private e-mail address, key and token are each CAUGHT", () => {
  assert.deepEqual(rulesHit("ssh://build" + ".lan/srv"), ["internal-host"]);
  assert.deepEqual(rulesHit(`fetch("http://${"192.168"}.1.20:8080/")`), ["internal-host"]);
  assert.deepEqual(rulesHit("built on Frobhost last week"), ["internal-host"], "the machine making the snapshot");
  assert.deepEqual(rulesHit(`mail ${"jo"}@realfirm.com`), ["email"]);
  assert.deepEqual(rulesHit(PEM), ["secret"]);
  assert.deepEqual(rulesHit(`"pubkey": "${MINISIGN_SECRET_B64}"`), ["secret"], "a minisign SECRET key, base64-wrapped");
  assert.deepEqual(rulesHit(`token: ${GH_TOKEN}`), ["secret"]);
  assert.deepEqual(rulesHit(`const apiKey = "${"Zx81"}qwertyuiop12345";`), ["secret"]);
  assert.deepEqual(scan({ "deploy/id_ed25519": "x\n" }).map((h) => h.rule), ["secret"], "a key FILE, whatever it holds");
});

test("⚠ the controls: placeholders, the support address, reserved domains, a PUBLIC key and a storage-key name are NOT hits", () => {
  assert.deepEqual(rulesHit("/home/me/Plans and C:\\Users\\me\\x and /home/runner/.ssh"), []);
  assert.deepEqual(rulesHit("support@amalgative.com, ann@example.com, bob@site.test, git@github.com, icon-128x128@2x.png"), []);
  assert.deepEqual(rulesHit(`"pubkey": "${MINISIGN_PUBLIC_B64}"`), [], "a minisign PUBLIC key is meant to ship");
  assert.deepEqual(rulesHit('const LS_SECRETS = "amalgative-secrets";'), []);
  assert.deepEqual(rulesHit("amalgative-sequence is the npm name; dh_web is made up; 10.0.19041.0 is a Windows build"), []);
  assert.deepEqual(rulesHit(`Authors: Jo <${"jo"}@realfirm.com>`, "tools/notices-texts/dep@1.0/LICENSE"), [], "other people's licence text ships verbatim");
});

test("⚠ a hit says where it is — file, line and the matched text", () => {
  const hits = scan({ "src/a.ts": `one\ntwo ${SLUG}\n` });
  assert.deepEqual(hits.map((h) => [h.file, h.line, h.match]), [["src/a.ts", 2, SLUG]]);
});

test("⚠⚠ the real account hash is the private checkout's own `origin` account — proved without spelling it", (t) => {
  const r = spawnSync("git", ["remote", "get-url", "origin"], { cwd: REPO, encoding: "utf8" });
  const m = r.status === 0 ? /github\.com[:/]([^/]+)\/([^/.]+)/.exec(r.stdout.trim()) : null;
  if (!m) return t.skip("no GitHub `origin` remote in this checkout — nothing to prove the hash against");
  const [, account] = m;
  if (account.toLowerCase() === "amalgative") return t.skip("`origin` is the public repository — its account is meant to be named");
  assert.ok(
    PRIVATE_ACCOUNT_SHA256.includes(createHash("sha256").update(account.toLowerCase()).digest("hex")),
    "`origin`'s GitHub account is not in PRIVATE_ACCOUNT_SHA256 — the private-account rule watches the wrong name",
  );
});

test("⚠⚠ this test file and the tool carry none of what they scan for — they are published too", () => {
  // The real rules, less the running machine's host name: that word belongs to whoever runs this,
  // and a short one ("node") would be found in any file.
  const real = leakRules({ host: "" });
  const hits = scanLeaks(REPO, ["src/publicSnapshot.test.ts", "tools/public-snapshot.mjs"], real);
  assert.deepEqual(hits.map((h: Hit) => `${h.file}:${h.line} ${h.rule} ${h.match}`), []);
});

test("⛔⛔ a name form the owner-name guard EXCUSES (vendored) is still reported — the guard passing is not the name gone", async () => {
  const base = mkdtempSync(join(SCRATCH, ".public-snapshot-owner-"));
  try {
    mkdirSync(join(base, "tools"));
    writeFileSync(join(base, "tools/ownerNameSource.mjs"), readFileSync(join(REPO, "tools/ownerNameSource.mjs")));
    mkdirSync(join(base, "src/updater"), { recursive: true });
    // A VENDORED file (excused by the guard) and one of ours (a hit the guard reports itself).
    writeFileSync(join(base, "src/updater/x.ts"), "// VENDORED from upstream\nconst at = 'frobb';\n");
    writeFileSync(join(base, "src/ours.ts"), "const at = 'frobb';\n");
    const forms = [{ kind: "word", sha256: createHash("sha256").update("frobb").digest("hex"), what: "made-up name" }];
    const got = await ownerFormsExcused(base, { forms });
    assert.deepEqual(
      got.map((e: { file: string; line: number; what: string; reason: string }) => [e.file, e.line, e.what, e.reason]),
      [["src/updater/x.ts", 2, "made-up name", "VENDORED"]],
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("tapSummaries reads every `# tests` block of a TAP run", () => {
  const tap = "# tests 3\n# pass 2\n# fail 0\n# skipped 1\nok\n# tests 2\n# pass 2\n# skipped 0\n";
  assert.deepEqual(tapSummaries(tap), [
    { tests: 3, pass: 2, fail: 0, skipped: 1 },
    { tests: 2, pass: 2, skipped: 0 },
  ]);
});
