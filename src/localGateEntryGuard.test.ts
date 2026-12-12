/**
 * `tools/local-gate.mjs`'s ENTRY GUARD, held from a file that does NOT import the tool.
 *
 * ⚠ Mutation sweep 2026-10-06: with the guard's `===` flipped, the gate ran whenever the tool was
 * imported by any OTHER script — including `localGate.test.ts`, which imports it statically, so
 * that file died at load (running the whole gate, `npm test` and `npm run build` included — the
 * build stamped `src/version.ts` in the working tree) and never named a failure. This file only
 * spawns a driver, so the broken guard shows up as a named test.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("⛔ imported from ANOTHER script, the gate does not run — the entry guard compares the path, not just its presence", () => {
  // `toolEntryGuards.test.ts` imports every tool with `-e`, where argv[1] is EMPTY — a guard that
  // ran main() for any OTHER script passes that. Here argv[1] is a real, different file.
  // ⛔ The driver replaces `child_process.spawnSync` BEFORE importing the tool, so a broken guard
  // runs main() against a stub — it prints, and this fails — and never runs a real step.
  const dir = mkdtempSync(join(REPO, "node_modules", ".local-gate-import-"));
  try {
    const driver = join(dir, "driver.mjs");
    writeFileSync(
      driver,
      `import cp from "node:child_process";\n` +
        `import { syncBuiltinESMExports } from "node:module";\n` +
        `cp.spawnSync = () => ({ status: 1, signal: null, stdout: "", stderr: "", output: [] });\n` +
        `syncBuiltinESMExports();\n` +
        `await import(${JSON.stringify(pathToFileURL(join(REPO, "tools/local-gate.mjs")).href)});\n`,
    );
    const r = spawnSync(process.execPath, [driver], { cwd: REPO, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, `the import exited ${r.status}: ${r.stderr}`);
    assert.equal(`${r.stdout}${r.stderr}`.trim(), "", "importing the gate printed — it RAN");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
