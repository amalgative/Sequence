/**
 * A tool must not RUN when it is imported.
 *
 * ## ⛔⛔ THE SURVIVOR THIS CLOSES, IN TWO TOOLS AND COUNTING
 *
 * Each of these files ends with an entry guard —
 * `process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href`
 * — deciding whether it executes or merely exports. Mutate ` && ` to ` || ` and
 * **any import runs the whole tool**: `main()` executes on load, in every test
 * file that imports a helper from it.
 *
 * ⚠⚠ **The suite failed and the sweep could not tell.** Measured 2026-09-17: the
 * runner reports `not ok 1 - src/versionSyncDirtyFlag.test.ts`, a FILE-level
 * failure naming no subtest, because the module printed and exited while the
 * file was loading. `runVerdict` classifies a non-zero exit naming no test as
 * INDETERMINATE and — correctly, to avoid a false kill — takes it as SURVIVED.
 * ▶ So the mutant was caught and uncounted at the same time, in
 * `version-sync.mjs` AND in `shared-ui-index.mjs`, one honest sweep apart.
 *
 * ⚠⚠ **THE LIST IS DERIVED, NEVER DECLARED.** A hand-written list of tools is a
 * CLAIM, and the fourth tool to grow an entry guard would not be on it. Every
 * `tools/*.mjs` carrying one is found here and tested, so a new tool is covered
 * the day it is written rather than the day somebody remembers this file.
 *
 * ⚠ Both tools already carry the same comment — *"an inverted entry guard once
 * made an IMPORT write these files"*. The guard exists because it has happened;
 * nothing named it until now.
 *
 * ⚠ Each import runs in a SUBPROCESS. Importing them here to prove they are
 * side-effect free is the one thing this test cannot do: under the mutant the
 * side effect is exactly what would take this file down with it, un-named again.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Every `tools/*.mjs` that decides for itself whether to run.
 *
 * ⚠ The pattern is the TWO halves together — `import.meta.url` compared against
 * `process.argv[1]`. A file mentioning either alone is doing something else.
 */
function toolsWithEntryGuards(): string[] {
  return readdirSync(`${REPO}/tools`)
    .filter((f) => f.endsWith(".mjs"))
    .filter((f) => {
      const src = readFileSync(`${REPO}/tools/${f}`, "utf8");
      return src.includes("import.meta.url") && /process\.argv\[1\]/.test(src);
    })
    .sort();
}

/**
 * Run node with `args` and return **stdout AND stderr**.
 *
 * ⚠⚠ Both streams. Every one of these tools prints its no-flag notice to
 * STDERR — *"nothing written — pass --write"* — so a stdout-only capture reads a
 * tool that RAN on import as one that stayed silent, which is the exact
 * confusion this file exists to remove.
 */
function capture(args: string[]): string {
  const r = spawnSync(process.execPath, args, { cwd: REPO, encoding: "utf8", timeout: 120_000 });
  return `${r.stdout ?? ""}${r.stderr ?? ""}`;
}

test("⛔⛔ IMPORTING A TOOL PRINTS NOTHING AND CHANGES NOTHING", () => {
  const tools = toolsWithEntryGuards();

  /*
   * ⛔ THE VACUITY CONTROL. If the detector stops matching — the guard is
   * reworded, the files move — this test would pass over an empty list and go on
   * passing forever while covering nothing. Three are known today; fewer than
   * two means the derivation broke, not that the tools changed.
   */
  assert.ok(
    tools.length >= 3,
    `expected at least 3 tools with an entry guard, found ${tools.length}: ${tools.join(", ")} — ` +
      "has the guard been reworded? An empty list passes this test while testing nothing.",
  );

  for (const tool of tools) {
    const out = capture(["--import", "tsx", "-e", `await import('./tools/${tool}');`]);
    assert.equal(
      out.trim(),
      "",
      `importing tools/${tool} must be silent — it printed:\n${out}\n` +
        "⛔ That means it RAN on import: its entry guard is not holding.",
    );
  }
});

test("⚠ THE CONTROL — run as a program, each one DOES speak", () => {
  /*
   * ⛔ Without this, the assertion above is satisfied by a tool that does nothing
   * under any circumstances — one deleted to a stub would pass it. The pairing is
   * the whole test: silent when imported, loud when run.
   *
   * ⚠ Corrected 2026-09-23: this said `mutation-sweep.mjs` was EXCLUDED from the
   * loud half. It never was — nothing filtered it. It is safe to run here only
   * because, given no arguments, it prints its usage line and exits 2, which IS
   * speaking and costs nothing.
   *
   * ⛔⛔ `generate-icons.mjs` IS excluded, and from this half ONLY. Run as a program
   * it takes no arguments and does its whole job: two ImageMagick rasterisations,
   * two `tauri icon` runs, and a rewrite of `src-tauri/icons/`. Ported on
   * 2026-09-23, it was picked up here automatically and **every `npm test` after
   * that regenerated the icon set in the working tree** — found only because the
   * `.icns` chunk order is not deterministic, so that one file showed as modified.
   * ▶ Its "not a stub" proof is `appIcons.test.ts`, which imports `markFor` and pins
   * the pixels the tool produced. Its SILENCE on import is still tested above.
   */
  // ⚠ local-gate.mjs, run as a program, runs the WHOLE gate — `npm test` included, so here it would
  // recurse into this very suite and time out. Its import silence is still tested above.
  const WRITES_WHEN_RUN = new Set(["generate-icons.mjs", "local-gate.mjs"]);
  for (const tool of toolsWithEntryGuards().filter((t) => !WRITES_WHEN_RUN.has(t))) {
    const out = capture([`tools/${tool}`]);
    assert.match(
      out,
      /\S/,
      `tools/${tool} run as a program printed nothing — "silent on import" proves nothing against a stub`,
    );
  }
});
