#!/usr/bin/env node
/**
 * What the public repository's workflows ask before they publish or deploy,
 * as a tool so the answers are testable rather than shell in a YAML file.
 *
 *     node tools/ciChecks.mjs gate-passed <sha>   the gate workflow passed on that commit
 *
 * Exit 0 yes, 1 no (and why), 2 cannot tell.
 *
 * ## gate-passed
 *
 * ⛔ The signed builds publish, and the web build deploys, only a commit the GATE passed
 * (`gate.yml`, on a push to main or by hand — never a pull request's run, which tested a
 * merge). A tag is usually pushed right after its commit, so a gate still running is WAITED
 * for (up to 90 minutes), and only a finished, successful one says yes.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export const EXIT = { YES: 0, NO: 1, UNKNOWN: 2 };

/**
 * The gate's verdict on a commit, from the workflow runs GitHub lists for it:
 * "passed" | "failed" | "pending" | "none". A pull request's run is not counted.
 * ⚠ The NEWEST counted run decides: a red run after a green one says "failed", and a green
 * one after a red one says "passed" — the latest word on that commit, not the kindest.
 */
export function gateVerdictOf(runs) {
  const counted = (runs ?? [])
    .filter((r) => r && (r.event === "push" || r.event === "workflow_dispatch"))
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  if (!counted.length) return "none";
  const newest = counted[0];
  if (newest.status !== "completed") return "pending";
  return newest.conclusion === "success" ? "passed" : "failed";
}

function gatePassed(sha, { attempts = 90, intervalMs = 60_000 } = {}) {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) return [EXIT.UNKNOWN, `gate-passed needs a full commit sha, not "${sha}"`];
  if (!repo) return [EXIT.UNKNOWN, "GITHUB_REPOSITORY is not set — this asks about a run on GitHub"];
  for (let i = 0; i < attempts; i++) {
    const r = spawnSync(
      "gh",
      ["api", `repos/${repo}/actions/workflows/gate.yml/runs?head_sha=${sha}&per_page=50`, "--jq", ".workflow_runs"],
      { encoding: "utf8" },
    );
    if (r.status !== 0) return [EXIT.UNKNOWN, `cannot list the gate's runs: ${(r.stderr || r.stdout || "").trim()}`];
    const verdict = gateVerdictOf(JSON.parse(r.stdout || "[]"));
    if (verdict === "passed") return [EXIT.YES, `the gate passed on ${sha}`];
    if (verdict === "failed") return [EXIT.NO, `the gate FAILED on ${sha} — nothing is published from a commit it refused`];
    if (verdict === "none") return [EXIT.NO, `the gate never ran on ${sha} — push the commit to main and let it pass first`];
    process.stdout.write(`the gate is still running on ${sha}; waiting (${i + 1}/${attempts})\n`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, intervalMs);
  }
  return [EXIT.NO, `the gate did not finish on ${sha} in time`];
}

export function main(argv) {
  const [what, arg] = argv;
  if (what === "gate-passed") return gatePassed(arg);
  return [EXIT.UNKNOWN, "usage: node tools/ciChecks.mjs gate-passed <sha>"];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [code, message] = main(process.argv.slice(2));
  // ⚠ As a workflow annotation when it fails, so the reason is on the run's summary page.
  if (code === EXIT.YES) process.stdout.write(`${message}\n`);
  else process.stdout.write(`${process.env.GITHUB_ACTIONS ? "::error::" : ""}${message}\n`);
  process.exitCode = code;
}
