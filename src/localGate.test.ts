import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module, imported so the REAL step list is tested
import { STEPS, hasCargo, isClean, runStep, runSteps, shellFor, shouldRestoreStamp, stepsToRun, summaryLines, viaContainerFor } from "../tools/local-gate.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * ⛔ The local gate must run EVERYTHING gate.yml runs (decided 2026-10-06: Actions minutes are for
 * publishing; the gate runs locally). gate.yml's checks are its `run:` lines minus the setup ones
 * (`npm ci`, toolchain installs). A new check added to gate.yml and not to tools/local-gate.mjs
 * would make "the local gate passed" a smaller claim than "the gate passed".
 */
test("⛔ tools/local-gate.mjs runs every check gate.yml runs", () => {
  const yml = readFileSync(join(REPO, ".github/workflows/gate.yml"), "utf8");
  const runs = [...yml.matchAll(/^\s*-\s*run:\s*(.+)$/gm)].map((m) => m[1]!.trim());
  assert.ok(runs.length >= 5, `only ${runs.length} run: lines read from gate.yml`);
  const SETUP = /^(npm ci|rustup |sudo |apt-get |npx playwright )/;
  const checks = runs.filter((r) => !SETUP.test(r));
  const ours = new Set((STEPS as { cmd: string }[]).map((s) => s.cmd));
  const missing = checks.filter((c) => !ours.has(c));
  assert.deepEqual(missing, [], "gate.yml runs checks the local gate does not");
  // CONTROL: the core checks are there by name.
  for (const c of ["npm test", "npm run build", "npm run audit", "npm run notices:check"]) assert.ok(ours.has(c), c);
});

test("⚠ the release cut runs the full local gate, not only npm test", () => {
  const release = readFileSync(join(REPO, "tools/release.mjs"), "utf8");
  assert.match(release, /run\("node", \["tools\/local-gate\.mjs"\]/);
  assert.doesNotMatch(release, /run\("npm", \["test"\], \{ stdio: "inherit" \}\)/, "release.mjs still runs only npm test");
});

test("⚠ the local gate puts back the build stamp it writes into src/version.ts", () => {
  const src = readFileSync(join(REPO, "tools/local-gate.mjs"), "utf8");
  assert.match(src, /const stampWasClean = isClean\(STAMPED\);/);
  assert.match(src, /if \(shouldRestoreStamp\(stampWasClean, isClean\(STAMPED\)\)\) restore\(STAMPED\);/);
  assert.match(src, /const STAMPED = "src\/version\.ts";/);
});

test("⚠ with cargo NOT on the PATH, the gate knows it has no cargo — and takes the Rust steps to the container", () => {
  // Mutation sweep 2026-10-06: an inverted `hasCargo` sends the Rust steps to a host without cargo
  // (and to the container on a host that has it). Held with cargo provably absent, so it does not
  // depend on this machine having or lacking it.
  const was = process.env.PATH;
  process.env.PATH = "";
  try {
    assert.equal(hasCargo(), false);
  } finally {
    process.env.PATH = was;
  }
});

test("⚠ --quick skips ONLY the slow steps; without it every step runs", () => {
  type Step = { name: string; slow?: boolean };
  const names = (list: Step[]) => list.map((s) => s.name);
  assert.deepEqual(names(stepsToRun(false)), names(STEPS), "the full gate is every step");
  const quick = names(stepsToRun(true));
  assert.deepEqual(quick, names((STEPS as Step[]).filter((s) => !s.slow)));
  assert.ok(quick.includes("npm test") && quick.includes("cargo test"), "tests and Rust still run under --quick");
  assert.ok(!quick.includes("production build") && !quick.includes("bundle audit"));
});

test("⚠ a step passes on exit 0 and FAILS on anything else — the exit status is carried", () => {
  const pass = runStep({ name: "pass", cmd: "exit 0" }, false);
  assert.equal(pass.ok, true);
  assert.equal(pass.status, 0);
  const fail = runStep({ name: "fail", cmd: "exit 3" }, false);
  assert.equal(fail.ok, false, "a failing step must stop the gate, not read as passed");
  assert.equal(fail.status, 3);
});

test("⚠ the Rust steps go to the container ONLY on a host with no cargo that is not already the container", () => {
  assert.equal(viaContainerFor(false, false), true, "no cargo, on the host: the container");
  assert.equal(viaContainerFor(true, false), false, "cargo here: run here");
  assert.equal(viaContainerFor(false, true), false, "already in the container: run here");
  assert.equal(viaContainerFor(true, true), false);
});

/*
 * ⚠ In a scratch repository of its own, not this one: the published snapshot is a plain folder
 * with no `.git`, and against THIS folder there the assertion failed on "not a git repository"
 * (2026-10-10), which says nothing about the gate. Both directions are held, so `isClean` cannot
 * pass by answering `true` to everything. Scratch under node_modules/ (fixtureIsolation.test.ts).
 */
test(
  "⚠ a path with no uncommitted change reads as CLEAN, an edited one does not — so the build stamp is put back only when it was",
  { skip: spawnSync("git", ["--version"]).status !== 0 ? "git is not installed" : false },
  () => {
    const dir = mkdtempSync(join(REPO, "node_modules", ".local-gate-clean-"));
    try {
      const git = (...args: string[]) => {
        const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
        assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
      };
      git("init", "--quiet");
      git("config", "user.email", "scratch@example.invalid");
      git("config", "user.name", "Scratch");
      writeFileSync(join(dir, "version.ts"), "export const v = 1;\n");
      git("add", "version.ts");
      git("-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "scratch");
      assert.equal(isClean("version.ts", dir), true, "a committed, unmodified file is clean");
      assert.equal(isClean("no-such-file-for-the-gate-test.txt", dir), true, "a path with no change at all is clean");
      writeFileSync(join(dir, "version.ts"), "export const v = 2;\n");
      assert.equal(isClean("version.ts", dir), false, "an edited file is NOT clean");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "⚠ outside any checkout a path is NOT clean — git's own failure is not read as \"no change\"",
  { skip: spawnSync("git", ["--version"]).status !== 0 ? "git is not installed" : false },
  () => {
    const dir = mkdtempSync(join(REPO, "node_modules", ".local-gate-nogit-"));
    // ⚠ The ceiling stops git climbing out of the scratch folder into THIS checkout, so the folder
    // is "not a git repository" exactly as the published snapshot is.
    const was = process.env.GIT_CEILING_DIRECTORIES;
    process.env.GIT_CEILING_DIRECTORIES = dirname(dir);
    try {
      writeFileSync(join(dir, "version.ts"), "export const v = 1;\n");
      const probe = spawnSync("git", ["rev-parse", "--git-dir"], { cwd: dir, encoding: "utf8" });
      assert.notEqual(probe.status, 0, `control: the scratch folder must not be inside a repository — git found ${probe.stdout}`);
      assert.equal(isClean("version.ts", dir), false);
    } finally {
      if (was === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
      else process.env.GIT_CEILING_DIRECTORIES = was;
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("⚠ in the container a step runs FROM the repository: `cd <repo> && <cmd>`, never the command alone", () => {
  const [prog, args] = shellFor({ name: "cargo test", cmd: "cargo test --manifest-path src-tauri/Cargo.toml" }, true) as [string, string[]];
  assert.equal(prog, "distrobox");
  assert.equal(args.at(-1), `cd ${JSON.stringify(REPO)} && cargo test --manifest-path src-tauri/Cargo.toml`, "a failed cd must stop the step, not run it elsewhere");
  assert.deepEqual(shellFor({ name: "npm test", cmd: "npm test" }, false), ["bash", ["-lc", "npm test"]], "on the host it is the command as written");
});

type GateStep = { name: string; cmd: string; rust?: boolean; slow?: boolean };
type GateResult = { step: GateStep; ok: boolean; ms: number; status: number | null };

test("⚠ the steps run in order, ONLY the Rust ones go to the container, and the first failure stops the gate", () => {
  const steps: GateStep[] = [
    { name: "npm test", cmd: "npm test" },
    { name: "cargo test", cmd: "cargo test", rust: true },
    { name: "notices", cmd: "npm run notices:check", rust: true },
    { name: "after", cmd: "true" },
  ];
  const calls: [string, boolean][] = [];
  const run = (step: GateStep, container: boolean) => {
    calls.push([step.name, !!container]);
    return { ok: step.name !== "notices", ms: 0, status: step.name === "notices" ? 2 : 0 };
  };
  const results = runSteps(steps, true, run, () => {}) as GateResult[];
  assert.deepEqual(calls, [["npm test", false], ["cargo test", true], ["notices", true]], "npm test on the host; the Rust steps in the container; nothing after the failure");
  assert.deepEqual(results.map((r) => [r.step.name, r.ok]), [["npm test", true], ["cargo test", true], ["notices", false]]);
  // Without the container, nothing goes there.
  calls.length = 0;
  runSteps(steps.slice(0, 2), false, run, () => {});
  assert.deepEqual(calls, [["npm test", false], ["cargo test", false]]);
});

test("⚠ the summary says, for EACH step, passed / FAILED with its exit / not run", () => {
  const a: GateStep = { name: "first", cmd: "a" };
  const b: GateStep = { name: "second", cmd: "b" };
  const c: GateStep = { name: "third", cmd: "c" };
  const lines = summaryLines([a, b, c], [{ step: a, ok: true, ms: 2000, status: 0 }, { step: b, ok: false, ms: 1000, status: 3 }]) as string[];
  assert.equal(lines.length, 3);
  assert.match(lines[0]!, /✓ {2}passed\s+first\s+2s/);
  assert.match(lines[1]!, /✗ {2}FAILED \(exit 3\)\s+second\s+1s/);
  assert.match(lines[2]!, /· {2}not run\s+third\s*$/);
});

test("⛔ the build stamp is put back ONLY when the gate dirtied a file that was clean — an edit already there is left alone", () => {
  assert.equal(shouldRestoreStamp(true, false), true, "clean before, dirty after: the gate did it — put it back");
  assert.equal(shouldRestoreStamp(false, false), false, "dirty before: somebody's edit — never touch it");
  assert.equal(shouldRestoreStamp(true, true), false, "still clean: nothing to do");
  assert.equal(shouldRestoreStamp(false, true), false);
});
