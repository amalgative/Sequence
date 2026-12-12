#!/usr/bin/env node
/**
 * **FETCH THE SIBLINGS** — `git fetch origin main` in every sibling checkout the drift checks read,
 * so they compare against what each sibling has PUBLISHED, not against whenever somebody last
 * fetched it by hand.
 *
 *   node --import tsx tools/fetchSiblings.mjs --fetch    fetch, print one line per sibling, exit 1 if any failed
 *   node --import tsx tools/fetchSiblings.mjs --json     the same, as JSON on stdout (what the callers read)
 *
 * ⚠⚠ WHY (measured 2026-10-18). `common/chooserDrift`, `licensingVendorDrift`, `publishDrift`,
 * `sharedUiIndex`, the protocol and quantity drifts all read a sibling's `origin/main` with
 * `git show` — the LAST-FETCHED ref. Nothing in `npm test`, `tools/local-gate.mjs` or
 * `tools/release.mjs` fetched first, so a sibling that had moved since was invisible and a cut
 * could pass against stale copies. Now:
 *   - `tools/release.mjs` runs this BEFORE anything else reads a sibling and REFUSES the cut if a
 *     sibling that is present could not be fetched — a stale comparison must not pass a release.
 *   - `tools/local-gate.mjs` runs it too and only WARNS, loudly, naming the stale siblings — a gate
 *     run offline should still run.
 *   - `npm test` does NOT fetch: a test run must not need the network.
 *
 * ⛔⛔ NEVER INSIDE THE BUILD BOX. In the `sequence-build` distrobox every fetch fails — there is no
 * credential helper (`gh` not found, `ksshaskpass` missing, "could not read Username", exit 128) —
 * while the same fetch exits 0 on the host. So `runFetchStep` does not even try there: it reports
 * `inBox`, the release refuses ("cut on the HOST"), and the gate warns. Only the Rust steps and the
 * notices census go into the box (`tools/local-gate.mjs`'s `shellFor`); a fetch never does.
 * ⛔ Nothing here pushes: the one git command is `FETCH_ARGS`, pinned by `src/fetchSiblings.test.ts`.
 *
 * ⚠ The siblings are `src/model/siblingRepo.ts`'s `SIBLING_REPOS`, resolved by ITS resolver — the
 * folder-name fold and `sibling-repos.local.json` — so this fetches exactly the checkouts the drift
 * tests read (amalgative-support included). A sibling with no checkout is reported "not present"
 * and skipped, as the tests skip it. That module is TypeScript, so the resolving half runs under
 * `tsx` in a child process (`runFetchStep`); everything the callers import from this file is plain
 * node.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SELF = fileURLToPath(import.meta.url);

/** The ONE git command this tool runs, in each sibling. A fetch of `main` only — never a push. */
export const FETCH_ARGS = Object.freeze(["fetch", "--quiet", "origin", "main"]);

/**
 * Whether this process is inside a distrobox/toolbox container — the build box. The ONE copy of the
 * rule; `tools/local-gate.mjs` and `tools/release.mjs` both read it.
 */
export const inBuildBox = (env = process.env) => !!env.CONTAINER_ID || !!env.DISTROBOX_ENTER_PATH;

/**
 * Fetch `origin main` in the checkout at `path`. `{ ok: true }`, or `{ ok: false, message }` carrying
 * git's own words. ⚠ `GIT_TERMINAL_PROMPT=0`: a fetch that wants a password FAILS rather than waiting
 * on a prompt nobody is looking at.
 */
export function gitFetch(path, spawn = spawnSync) {
  const r = spawn("git", ["-C", path, ...FETCH_ARGS], {
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (r.status === 0) return { ok: true };
  const said = `${r.stderr ?? ""}${r.stdout ?? ""}`.trim() || r.error?.message || "";
  const how = r.status === null ? `killed (${r.signal ?? "timeout"})` : `exit ${r.status}`;
  // git's FIRST words are the cause (`fatal: …`); what follows is boilerplate about access rights.
  const lines = said.split("\n").map((l) => l.trim()).filter(Boolean);
  return { ok: false, message: `${lines.slice(0, 2).join(" / ") || "no output"} (${how})` };
}

/**
 * The pure core: each located sibling → `fetched`, `absent` (no checkout — skipped, as the drift
 * tests skip it) or `failed` (with git's message). `located` is `[{ repo, path }]`, `path` null when
 * the sibling is not on this disk.
 */
export function fetchSiblings(located, fetch = gitFetch) {
  return located.map(({ repo, path }) => {
    if (path === null) return { repo, path: null, state: "absent" };
    const r = fetch(path);
    return r.ok ? { repo, path, state: "fetched" } : { repo, path, state: "failed", message: r.message };
  });
}

/** The siblings that are on this disk and could NOT be fetched — the stale ones. */
export const staleSiblings = (report) => report.results.filter((r) => r.state === "failed");

/** One line per sibling, for the person watching. */
export function fetchLines(report) {
  if (report.inBox) return ["  ⛔ NOT FETCHED — this is the build box, and fetches fail here (no credential helper)"];
  if (report.error) return [`  ⛔ the fetch step could not run: ${report.error}`];
  return report.results.map((r) =>
    r.state === "fetched"
      ? `  ✓ ${r.repo.padEnd(20)} fetched origin/main   (${r.path})`
      : r.state === "absent"
        ? `  · ${r.repo.padEnd(20)} not present — skipped, as its drift tests skip`
        : `  ✗ ${r.repo.padEnd(20)} FAILED — ${r.message}   (${r.path})`,
  );
}

/**
 * ⛔ The release's verdict: `null` to go on, or `{ why, fix }` to refuse. It refuses when the fetch
 * did not happen at all (the box, or the step could not run) and when ANY present sibling failed:
 * either way the drift checks would compare against whatever was fetched last.
 */
export function releaseRefusal(report) {
  if (report.inBox) {
    return {
      why: "this is the build box — sibling fetches fail here (no credential helper), so the drift checks would compare against stale siblings",
      fix: "Cut on the HOST: `node tools/release.mjs <bump>`. Only the notices census goes into the box, and the release sends it there itself.",
    };
  }
  if (report.error) {
    return { why: `the sibling fetch could not run: ${report.error}`, fix: "Is `npm ci` done? The resolver runs under tsx." };
  }
  const stale = staleSiblings(report);
  if (stale.length === 0) return null;
  return {
    why:
      `${stale.length} sibling(s) could not be fetched, so the drift checks would compare against stale copies:\n` +
      stale.map((s) => `    ${s.repo} (${s.path}): ${s.message}`).join("\n"),
    fix: "Fix the fetch (network, credentials) and re-run. A stale comparison must not pass a release.",
  };
}

/**
 * ⚠ The gate's verdict: never a failure, but LOUD — the lines to print (empty when every present
 * sibling was fetched). A gate run offline still runs; it just says what it compared against.
 */
export function gateWarning(report) {
  const head = "⚠⚠ SIBLINGS NOT FETCHED — the drift checks compare against the last-fetched origin/main:";
  if (report.inBox) return [head, "    all of them (this is the build box, and fetches fail here — run the gate on the host)"];
  if (report.error) return [head, `    all of them (the fetch step could not run: ${report.error})`];
  const stale = staleSiblings(report);
  if (stale.length === 0) return [];
  return [head, ...stale.map((s) => `    STALE: ${s.repo} (${s.path}) — ${s.message}`)];
}

/**
 * Run the fetch — in a child under `tsx`, which can read `siblingRepo.ts` — and return the report
 * `{ inBox, error, results }`. ⛔ In the build box it returns `inBox` WITHOUT spawning anything.
 * `spawn` is injected for the tests.
 */
export function runFetchStep({ inBox = inBuildBox(), spawn = spawnSync, repo = REPO } = {}) {
  if (inBox) return { inBox: true, error: null, results: [] };
  const r = spawn(process.execPath, ["--import", "tsx", resolve(repo, "tools/fetchSiblings.mjs"), "--json"], {
    cwd: repo,
    encoding: "utf8",
    timeout: 900_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status === 0) {
    try {
      const results = JSON.parse(r.stdout);
      if (Array.isArray(results)) return { inBox: false, error: null, results };
    } catch {
      /* falls through to the error below */
    }
  }
  const said = `${r.stderr ?? ""}`.trim().split("\n").slice(-3).join(" / ") || r.error?.message || `exit ${r.status}`;
  return { inBox: false, error: said, results: [] };
}

/** Every sibling the drift checks read, located by `siblingRepo.ts`'s resolver (needs tsx). */
async function locateAll() {
  const { SIBLING_REPOS, resolveSiblingRepo } = await import(pathToFileURL(resolve(REPO, "src/model/siblingRepo.ts")).href);
  return SIBLING_REPOS.map(({ repo }) => ({ repo, path: resolveSiblingRepo(repo) }));
}

async function main(args) {
  const json = args.includes("--json");
  if (!json && !args.includes("--fetch")) {
    console.error("usage: node --import tsx tools/fetchSiblings.mjs --fetch | --json   (git fetch origin main in each sibling)");
    return 2;
  }
  if (inBuildBox()) {
    console.error("fetchSiblings: REFUSED — this is the build box; fetches fail here. Run it on the host.");
    return 2;
  }
  const results = fetchSiblings(await locateAll());
  if (json) {
    process.stdout.write(JSON.stringify(results));
    return 0;
  }
  const report = { inBox: false, error: null, results };
  for (const l of fetchLines(report)) console.log(l);
  return staleSiblings(report).length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) process.exitCode = await main(process.argv.slice(2));
