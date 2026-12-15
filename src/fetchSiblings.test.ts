import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module, imported so the REAL functions are tested
import { FETCH_ARGS, fetchLines, fetchSiblings, gateWarning, gitFetch, inBuildBox, releaseRefusal, runFetchStep } from "../tools/fetchSiblings.mjs";
// @ts-expect-error — untyped tool module
import { fetchSiblingsStep } from "../tools/local-gate.mjs";

/**
 * `tools/fetchSiblings.mjs` — the drift checks read each sibling's LAST-FETCHED `origin/main`, and
 * until 2026-10-18 nothing fetched first, so a sibling that had moved was invisible and a cut could
 * pass against stale copies. The release now fetches and REFUSES on a failed fetch; the local gate
 * fetches and WARNS. Neither ever fetches inside the build box (no credential helper there).
 *
 * ⚠ The release is driven END TO END here — the real `release.mjs`, copied with the files it imports
 * into a scratch workspace beside FAKE sibling repositories — because a test of the verdict function
 * alone would pass with the release never calling it.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const code = (p: string) => readFileSync(join(REPO, p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

type Result = { repo: string; path: string | null; state: "fetched" | "absent" | "failed"; message?: string };
type Report = { inBox: boolean; error: string | null; results: Result[] };
const report = (results: Result[]): Report => ({ inBox: false, error: null, results });

/* ── the pure core, with fakes ─────────────────────────────────────────────────────────── */

test("⛔ the one git command is a fetch of origin main — nothing here pushes", () => {
  assert.deepEqual([...FETCH_ARGS], ["fetch", "--quiet", "origin", "main"]);
  for (const f of ["tools/fetchSiblings.mjs", "tools/local-gate.mjs", "tools/release.mjs"]) {
    assert.doesNotMatch(code(f), /["']push["']/, `${f} names a git push`);
  }
});

test("⛔ absent sibling → skipped, never fetched; present → fetched; a failed fetch carries git's words", () => {
  const calls: string[] = [];
  const results = fetchSiblings(
    [
      { repo: "Redline", path: "/ws/Redline" },
      { repo: "Draft", path: null },
      { repo: "Server", path: "/ws/Server" },
    ],
    (path: string) => {
      calls.push(path);
      return path.endsWith("Server") ? { ok: false, message: "fatal: could not read Username (exit 128)" } : { ok: true };
    },
  );
  assert.deepEqual(calls, ["/ws/Redline", "/ws/Server"], "an absent sibling must not be fetched");
  assert.deepEqual(
    results.map((r: Result) => r.state),
    ["fetched", "absent", "failed"],
  );
  assert.equal(results[2].message, "fatal: could not read Username (exit 128)");
  const lines = fetchLines(report(results)).join("\n");
  assert.match(lines, /✓ Redline\s+fetched/);
  assert.match(lines, /· Draft\s+not present — skipped/);
  assert.match(lines, /✗ Server\s+FAILED — fatal: could not read Username/);
});

test("⛔⛔ the RELEASE refuses on any failed sibling, on the box, and on a fetch step that could not run — and only then", () => {
  const ok = report([
    { repo: "Redline", path: "/ws/Redline", state: "fetched" },
    { repo: "Draft", path: null, state: "absent" },
  ]);
  assert.equal(releaseRefusal(ok), null, "fetched + absent must let the cut proceed");
  assert.equal(releaseRefusal(report([])), null);

  const stale = releaseRefusal(report([...ok.results, { repo: "Server", path: "/ws/Server", state: "failed", message: "boom" }]));
  assert.ok(stale, "a failed fetch of a PRESENT sibling must refuse the cut");
  assert.match(stale.why, /1 sibling\(s\) could not be fetched/);
  assert.match(stale.why, /Server \(\/ws\/Server\): boom/);

  const box = releaseRefusal({ inBox: true, error: null, results: [] });
  assert.ok(box);
  assert.match(box.fix, /Cut on the HOST/);
  assert.ok(releaseRefusal({ inBox: false, error: "tsx not found", results: [] }), "a fetch that never ran must not pass a release");
});

test("⚠ the GATE only warns — loudly, naming each stale sibling — and says nothing when all were fetched", () => {
  assert.deepEqual(gateWarning(report([{ repo: "Redline", path: "/ws/Redline", state: "fetched" }, { repo: "Draft", path: null, state: "absent" }])), []);
  const offline: Result = { repo: "Draft", path: "/ws/Draft", state: "failed", message: "offline" };
  const w = gateWarning(report([offline])).join("\n");
  assert.match(w, /SIBLINGS NOT FETCHED/);
  assert.match(w, /STALE: Draft \(\/ws\/Draft\) — offline/);
  assert.match(gateWarning({ inBox: true, error: null, results: [] }).join("\n"), /build box/);

  // The local gate's own step: prints the report and the warning, and RETURNS the warning — it never throws.
  const said: string[] = [];
  const warning = fetchSiblingsStep(() => report([{ repo: "Draft", path: "/ws/Draft", state: "failed", message: "offline" }]), (l: string) => said.push(l));
  assert.match(warning.join("\n"), /STALE: Draft/);
  assert.match(said.join("\n"), /✗ Draft\s+FAILED — offline/);
  assert.match(said.join("\n"), /STALE: Draft/);
});

test("⛔⛔ in the build box the fetch is NOT ATTEMPTED — nothing is spawned", () => {
  let spawned = 0;
  const spawn = () => {
    spawned++;
    return { status: 0, stdout: "[]", stderr: "" };
  };
  assert.deepEqual(runFetchStep({ inBox: true, spawn }), { inBox: true, error: null, results: [] });
  assert.equal(spawned, 0, "a fetch was started inside the build box");
  // CONTROL: on the host the same call does spawn, and reads the child's JSON.
  const out = runFetchStep({ inBox: false, spawn: () => ({ status: 0, stdout: JSON.stringify([{ repo: "Redline", path: null, state: "absent" }]), stderr: "" }) });
  assert.deepEqual(out, { inBox: false, error: null, results: [{ repo: "Redline", path: null, state: "absent" }] });
  // A child that failed, or spoke something other than the JSON list, is an ERROR — never "nothing to fetch".
  assert.match(runFetchStep({ inBox: false, spawn: () => ({ status: 1, stdout: "", stderr: "Cannot find package 'tsx'" }) }).error, /tsx/);
  assert.ok(runFetchStep({ inBox: false, spawn: () => ({ status: 0, stdout: "not json", stderr: "" }) }).error);
  // The box is recognised by either variable distrobox/toolbox sets.
  assert.equal(inBuildBox({ CONTAINER_ID: "sequence-build" }), true);
  assert.equal(inBuildBox({ DISTROBOX_ENTER_PATH: "/usr/bin/distrobox-enter" }), true);
  assert.equal(inBuildBox({}), false);
});

test("⚠ the local gate fetches BEFORE its steps and repeats the warning in its summary; it never fails on it", () => {
  const gate = code("tools/local-gate.mjs");
  const main = gate.slice(gate.indexOf("function main()"));
  assert.ok(main.indexOf("const staleWarning = fetchSiblingsStep();") > 0, "the gate no longer fetches the siblings");
  assert.ok(main.indexOf("fetchSiblingsStep()") < main.indexOf("runSteps(steps"), "the fetch must come before the steps that read the siblings");
  assert.match(main, /if \(staleWarning\.length\) console\.log/, "the summary no longer names the stale siblings");
  assert.match(main, /return failed \? 1 : 0;/, "the gate's exit must still be its steps' alone");
});

/* ── real git: a fake sibling whose fetch works, and one whose fetch fails ─────────────── */

const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync("git", ["-c", "user.email=scratch@example.invalid", "-c", "user.name=Scratch", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed in ${cwd}: ${r.stderr}`);
  return r.stdout.trim();
};
const commit = (dir: string, file: string, text: string) => {
  writeFileSync(join(dir, file), text);
  git(dir, "add", "-A");
  git(dir, "commit", "--quiet", "-m", file);
  return git(dir, "rev-parse", "HEAD");
};
/** An "origin" with one commit, and a clone of it as the sibling. Returns both paths. */
function fakeSibling(ws: string, name: string) {
  const origin = join(ws, `${name}.origin`);
  mkdirSync(origin, { recursive: true });
  git(origin, "init", "--quiet", "-b", "main");
  commit(origin, "a.txt", "one\n");
  git(ws, "clone", "--quiet", origin, name);
  return { origin, sibling: join(ws, name) };
}
const NO_GIT = spawnSync("git", ["--version"]).status !== 0 ? "git is not installed" : false;
/** The release fixture's fake `bin/` is POSIX — `sh` scripts, symlinks, `/bin/sh` — so not on Windows. */
const NO_POSIX_BIN = process.platform === "win32" ? "the fake bin/ is POSIX sh scripts and symlinks; a release is cut on Linux" : NO_GIT;

test("⛔ gitFetch, for real: a sibling whose origin moved is brought up to it; one whose origin is gone FAILS with git's message", { skip: NO_GIT }, () => {
  const ws = mkdtempSync(join(REPO, "node_modules", ".fetch-siblings-git-"));
  try {
    const { origin, sibling } = fakeSibling(ws, "Redline");
    const moved = commit(origin, "b.txt", "two\n");
    assert.notEqual(git(sibling, "rev-parse", "origin/main"), moved, "control: the sibling starts STALE");
    assert.deepEqual(gitFetch(sibling), { ok: true });
    assert.equal(git(sibling, "rev-parse", "origin/main"), moved, "the fetch did not bring origin/main up to date");

    git(sibling, "remote", "set-url", "origin", join(ws, "no-such-origin"));
    const r = gitFetch(sibling);
    assert.equal(r.ok, false, "a fetch from a missing origin must FAIL");
    assert.match(r.message, /no-such-origin|not appear to be a git repository/);
    assert.match(r.message, /\(exit \d+\)/);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

/* ── the release, end to end, against fake siblings ───────────────────────────────────── */

/**
 * A scratch workspace: `seq/` (the real `release.mjs` and every file it imports, committed on a
 * clean `main`) beside whatever fake siblings the case adds. PATH is a fake `bin/` with git, node and
 * a fake `distrobox` that logs what it was asked to run and runs it — and NO cargo, so the notices
 * census must be routed into "the box". Under node_modules/, so tsx resolves from REPO.
 */
function scratchRelease() {
  const ws = mkdtempSync(join(REPO, "node_modules", ".fetch-siblings-release-"));
  const seq = join(ws, "seq");
  for (const f of ["tools/release.mjs", "tools/releasePlan.mjs", "tools/surfaceReport.mjs", "tools/licenceGuard.mjs", "tools/fetchSiblings.mjs", "tools/local-gate.mjs", "src/model/siblingRepo.ts", "package.json"]) {
    mkdirSync(dirname(join(seq, f)), { recursive: true });
    copyFileSync(join(REPO, f), join(seq, f));
  }
  // A stand-in census: it says where it ran, so the test can see the box ran it.
  writeFileSync(join(seq, "tools/notices.mjs"), `console.log("fake notices ran");\n`);
  git(ws, "init", "--quiet", "-b", "main", "seq");
  git(seq, "add", "-A");
  git(seq, "commit", "--quiet", "-m", "scratch");

  const bin = join(ws, "bin");
  mkdirSync(bin);
  const which = (b: string) => spawnSync("sh", ["-c", `command -v ${b}`], { encoding: "utf8" }).stdout.trim();
  symlinkSync(which("git"), join(bin, "git"));
  symlinkSync(process.execPath, join(bin, "node"));
  const log = join(ws, "distrobox.log");
  // args: enter <box> -- bash -lc "<cmd>"
  writeFileSync(
    join(bin, "distrobox"),
    `#!/bin/sh\necho "$*" >> ${JSON.stringify(log)}\ncase "$6" in *"cargo --version") echo "cargo 0.0.0-fake"; exit 0;; esac\nexec /bin/sh -c "$6"\n`,
  );
  chmodSync(join(bin, "distrobox"), 0o755);

  const env: Record<string, string | undefined> = { ...process.env, PATH: bin };
  delete env.CONTAINER_ID;
  delete env.DISTROBOX_ENTER_PATH;
  delete env.SEQUENCE_BUILD_CONTAINER;
  delete env.NODE_TEST_CONTEXT;
  const release = (extra: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [join(seq, "tools/release.mjs"), "patch", "--dry-run"], { cwd: seq, env: { ...env, ...extra }, encoding: "utf8", timeout: 120_000 });
    return { status: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
  };
  const boxLog = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
  return { ws, seq, release, boxLog, done: () => rmSync(ws, { recursive: true, force: true }) };
}

test("⛔⛔ RELEASE: a present sibling whose fetch FAILS refuses the cut, before step 2", { skip: NO_POSIX_BIN }, () => {
  const s = scratchRelease();
  try {
    const { sibling } = fakeSibling(s.ws, "Redline");
    git(sibling, "remote", "set-url", "origin", join(s.ws, "no-such-origin"));
    const r = s.release();
    assert.equal(r.status, 1, `the release did not refuse:\n${r.out}\n${r.err}`);
    assert.match(r.err, /release: REFUSED — 1 sibling\(s\) could not be fetched/);
    assert.match(r.err, /Redline/);
    assert.match(r.out, /\[1b\] siblings fetched/);
    assert.match(r.out, /✗ Redline\s+FAILED/);
    assert.match(r.out, /· Draft\s+not present — skipped/, "an absent sibling is skipped, not failed");
    assert.doesNotMatch(r.out, /\[2\]/, "the cut went on past a stale sibling");
  } finally {
    s.done();
  }
});

test("⛔⛔ RELEASE: fetched siblings and absent ones let it proceed — and the notices census goes into the box, nothing else", { skip: NO_POSIX_BIN }, () => {
  const s = scratchRelease();
  try {
    const { origin, sibling } = fakeSibling(s.ws, "Redline");
    const moved = commit(origin, "b.txt", "two\n");
    const r = s.release();
    assert.match(r.out, /✓ Redline\s+fetched origin\/main/, `${r.out}\n${r.err}`);
    assert.match(r.out, /· Server\s+not present — skipped/);
    assert.equal(git(sibling, "rev-parse", "origin/main"), moved, "the release did not actually fetch the sibling");
    assert.match(r.out, /\[2\] generated files are current/, "the cut stopped although every present sibling was fetched");
    assert.doesNotMatch(r.err, /could not be fetched/);
    // The cargo step, and only it, went to the box — from the repository, under the default box name.
    assert.match(r.out, /notices: in sync \(checked in the 'sequence-build' distrobox\)/, `${r.out}\n${r.err}`);
    const box = s.boxLog();
    assert.match(box, /^enter sequence-build -- bash -lc cd .* && cargo --version$/m);
    assert.match(box, new RegExp(`^enter sequence-build -- bash -lc cd ${JSON.stringify(s.seq).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")} && node tools/notices.mjs --check$`, "m"));
    assert.doesNotMatch(box, /\bgit (fetch|push)\b/, "a git fetch or push was sent into the box");
    assert.equal(box.trim().split("\n").length, 2, `only the probe and the census belong in the box:\n${box}`);
  } finally {
    s.done();
  }
});

test("⛔⛔ RELEASE inside the build box: refused with 'cut on the HOST', and NO fetch is attempted", { skip: NO_POSIX_BIN }, () => {
  const s = scratchRelease();
  try {
    const { origin, sibling } = fakeSibling(s.ws, "Redline");
    const before = git(sibling, "rev-parse", "origin/main");
    commit(origin, "b.txt", "two\n");
    const r = s.release({ CONTAINER_ID: "sequence-build" });
    assert.equal(r.status, 1, `${r.out}\n${r.err}`);
    assert.match(r.err, /REFUSED — this is the build box/);
    assert.match(r.err, /Cut on the HOST/);
    assert.equal(git(sibling, "rev-parse", "origin/main"), before, "a fetch ran inside the build box");
    assert.equal(s.boxLog(), "");
  } finally {
    s.done();
  }
});

test("⛔ the stale advice is gone: no '<app>-build', no 'npm run release beta', no 'cut releases from inside it'", () => {
  const src = readFileSync(join(REPO, "tools/release.mjs"), "utf8");
  for (const stale of ["<app>-build", "npm run release beta", "cut releases from inside it"]) {
    assert.ok(!src.includes(stale), `release.mjs still says "${stale}"`);
  }
  assert.match(code("tools/release.mjs"), /import \{ CONTAINER, hasCargo, shellFor, viaContainerFor \} from "\.\/local-gate\.mjs";/, "the box route is copied, not imported");
});
