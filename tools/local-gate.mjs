#!/usr/bin/env node
/**
 * THE GATE, RUN LOCALLY — every step `.github/workflows/gate.yml` runs, on this machine.
 *
 *   npm run gate              all steps
 *   npm run gate -- --quick   skip the production build and bundle audit (tests + Rust only)
 *
 * ⛔ Decided 2026-10-06: GitHub Actions run only when explicitly approved — their minutes are kept
 * for publishing a new version — and the gate runs at publish time and locally, through a local
 * gate. gate.yml now runs only when started by hand; this is the gate for every day, and
 * `tools/release.mjs` runs it before a version is cut.
 *
 * ⚠ It mirrors gate.yml step for step — `src/localGate.test.ts` fails if gate.yml gains a `run:`
 * this file does not run, so the two cannot quietly drift apart.
 * ⚠ The Rust steps need cargo and the WebKitGTK headers. On a host without cargo
 * they run inside the `sequence-build` distrobox, the same container the release is built in.
 * ⚠⚠ Before any step it FETCHES the siblings the drift checks read (`tools/fetchSiblings.mjs`), on
 * the host — never in the box, where fetches fail. A sibling that cannot be fetched does NOT fail the
 * gate (a gate run offline should still run), but it is named, loudly, before the steps and again in
 * the summary: its drift checks compared against whatever was fetched last. `release.mjs` refuses on it.
 * ⚠ It stops at the FIRST failing step — a later step's result would be measured on a tree already
 * known to be broken — and prints what passed, what failed and how long each took.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchLines, gateWarning, inBuildBox, runFetchStep } from "./fetchSiblings.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const QUICK = process.argv.includes("--quick");
export const CONTAINER = process.env.SEQUENCE_BUILD_CONTAINER ?? "sequence-build";

/** Every step, in gate.yml's order. `rust: true` steps need cargo. Exported for the sync test. */
export const STEPS = [
  { name: "npm test", cmd: "npm test", job: "typescript" },
  { name: "production build", cmd: "npm run build", job: "typescript", slow: true },
  { name: "bundle audit", cmd: "npm run audit", job: "typescript", slow: true },
  { name: "e2e smoke", cmd: "npm run test:e2e", job: "typescript", slow: true },
  { name: "a11y audit", cmd: "npm run test:a11y", job: "typescript", slow: true },
  { name: "cargo test", cmd: "cargo test --manifest-path src-tauri/Cargo.toml", job: "rust", rust: true },
  { name: "cargo check", cmd: "cargo check --manifest-path src-tauri/Cargo.toml", job: "rust", rust: true },
  { name: "third-party notices", cmd: "npm run notices:check", job: "rust", rust: true },
];

/** The steps a run takes: all of them, or with `--quick` all but the slow ones. Exported for the test. */
export const stepsToRun = (quick) => STEPS.filter((s) => !(quick && s.slow));

/** Whether `cargo` runs here. Exported so the test can hold it with cargo off the PATH. */
export const hasCargo = () => spawnSync("cargo", ["--version"], { stdio: "ignore" }).status === 0;
/** Whether this is already the build box — the one copy of the rule is `fetchSiblings.mjs`'s `inBuildBox`. */
const inContainer = () => inBuildBox();
/** The Rust steps go to the container only when this host has no cargo AND is not already the container. Exported for the test. */
export const viaContainerFor = (cargo, container) => !cargo && !container;

/** The program and arguments that run `step` — in the container, from the repository. Exported for the test. */
export function shellFor(step, viaContainer) {
  return viaContainer
    ? ["distrobox", ["enter", CONTAINER, "--", "bash", "-lc", `cd ${JSON.stringify(REPO)} && ${step.cmd}`]]
    : ["bash", ["-lc", step.cmd]];
}

/** Run one step, on the host or in the container. Exported for the test. */
export function runStep(step, viaContainer) {
  const shell = shellFor(step, viaContainer);
  const started = Date.now();
  const r = spawnSync(shell[0], shell[1], { cwd: REPO, stdio: "inherit" });
  return { ok: r.status === 0, ms: Date.now() - started, status: r.status };
}

/**
 * ⚠ `npm run build` stamps the commit and build date into `src/version.ts` (version-sync --write), so
 * a gate run left a TRACKED file modified — one `git add .` from being committed by accident. If the
 * file was clean before the gate, it is put back afterwards; if it was already edited, it is left alone.
 */
const STAMPED = "src/version.ts";
/**
 * Whether `path` has no uncommitted change. Exported for the test, which hands it its own scratch
 * repository as `cwd` — so the test holds in a folder that is not a checkout (the published snapshot).
 * ⚠ Outside a checkout `git diff` fails, so this reads NOT clean and the stamp is never "restored"
 * there — there is nothing to restore it from.
 */
export const isClean = (path, cwd = REPO) => spawnSync("git", ["diff", "--quiet", "--", path], { cwd }).status === 0;
const restore = (path) => spawnSync("git", ["checkout", "--", path], { cwd: REPO, stdio: "ignore" });

/**
 * Run `steps` in order, stopping at the first that fails. Only a Rust step goes to the container.
 * `run` and `say` are injected so the test can drive the loop without running the gate.
 */
export function runSteps(steps, viaContainer, run = runStep, say = console.log) {
  const results = [];
  for (const step of steps) {
    say(`\n▶ ${step.name}  —  ${step.cmd}`);
    const r = run(step, step.rust && viaContainer);
    results.push({ step, ...r });
    if (!r.ok) break;
  }
  return results;
}

/** One summary line per step: passed, FAILED with its exit, or not run. Exported for the test. */
export function summaryLines(steps, results) {
  return steps.map((s) => {
    const r = results.find((x) => x.step === s);
    const mark = !r ? "·  not run" : r.ok ? "✓  passed" : `✗  FAILED (exit ${r.status})`;
    return `  ${mark.padEnd(20)} ${s.name.padEnd(20)} ${r ? `${(r.ms / 1000).toFixed(0)}s` : ""}`;
  });
}

/** Put the build stamp back only when the gate dirtied a file that was clean before it. Exported for the test. */
export const shouldRestoreStamp = (wasClean, cleanNow) => wasClean && !cleanNow;

/**
 * Fetch the siblings and print what happened; returns the warning lines (empty when every present
 * sibling was fetched). ⚠ Never fails the gate. `fetch` and `say` are injected for the test.
 */
export function fetchSiblingsStep(fetch = runFetchStep, say = console.log) {
  say("\n▶ siblings  —  git fetch origin main in each sibling the drift checks read");
  const report = fetch();
  for (const line of fetchLines(report)) say(line);
  const warning = gateWarning(report);
  for (const line of warning) say(line);
  return warning;
}

function main() {
  const viaContainer = viaContainerFor(hasCargo(), inContainer());
  const stampWasClean = isClean(STAMPED);
  const steps = stepsToRun(QUICK);
  console.log(`\nlocal gate: ${steps.length} step(s)${QUICK ? " (--quick)" : ""}${viaContainer ? `, Rust steps in the '${CONTAINER}' distrobox` : ""}\n`);
  const staleWarning = fetchSiblingsStep();
  const results = runSteps(steps, viaContainer);
  if (shouldRestoreStamp(stampWasClean, isClean(STAMPED))) restore(STAMPED);
  console.log("\nlocal gate — summary");
  for (const line of summaryLines(steps, results)) console.log(line);
  if (QUICK) console.log("  (production build and bundle audit skipped by --quick — run the full gate before a release)");
  if (staleWarning.length) console.log(`\n${staleWarning.join("\n")}`);
  const failed = results.find((r) => !r.ok);
  console.log(failed ? `\n⛔ local gate FAILED at "${failed.step.name}".\n` : "\n✅ local gate passed.\n");
  return failed ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
