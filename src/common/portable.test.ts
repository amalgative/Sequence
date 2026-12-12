import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * `src/common/` is PORTABLE — it may not import this application.
 *
 * ⚠⚠ **Adopted from Draft's `ui/common/portable.test.ts` on
 * 2026-08-13, along with the file chooser itself.** Draft's header states the
 * reason and it is worth keeping verbatim: the chooser "was written importing
 * Draft's `ipc/commands` and settings store, which made it Draft's forever. It
 * takes adapters now — but a single convenient import tomorrow quietly un-does
 * that, the build stays green, and nobody finds out until another app tries to
 * copy the folder and drags half of Draft with it."
 *
 * ⚠ **A test rather than a comment.** This repo has recorded, repeatedly, that a
 * note naming a rule is not the rule. Anything genuinely shared comes IN as a
 * prop or an adapter.
 *
 * ## ⚠⚠ Two deliberate differences from Draft's version — do not "restore" them
 *
 * 1. **`node:fs`, not `import.meta.glob`.** Draft's file carries a warning that a
 *    `node:` import would break its `npm run build`, because its app tsconfig has
 *    no `@types/node`. ✅ Checked here rather than inherited: Sequence's
 *    `tsconfig.json` EXCLUDES `src/**\/*.test.ts`, so the build never typechecks
 *    this file, and `tsconfig.test.json` — which does — already has Node types,
 *    with five existing tests importing `node:fs`. Draft's constraint is real
 *    for Draft and does not hold here.
 *
 * 2. **The rule is "may not escape the folder", not a list of forbidden
 *    directories.** Draft enumerates `../ipc/`, `../state/` and so on. An
 *    enumeration cannot see a directory added tomorrow, and this repo's whole
 *    failure mode is a declaration nothing re-derives. A portable folder needs
 *    exactly two kinds of import — a bare package, or a sibling in this folder —
 *    so anything containing `..` is wrong by construction.
 */

/**
 * ⚠⚠ **`fileURLToPath`, never `new URL(…).pathname`** — and this checkout is
 * exactly where that bites. `.pathname` PERCENT-ENCODES, so the workspace's
 * deliberate space turns into `/home/me/Dev/Amalgative%20Manage/…` and
 * `readdirSync` fails `ENOENT` on a directory that plainly exists.
 *
 * ⚠ Draft's version cannot hit this — `import.meta.glob` is resolved by Vite at
 * build time and never touches a filesystem path — so the trap arrives with the
 * PORT, not with the original. Written down because every repo under `~/Dev`
 * has a space in its directory name.
 */
const DIR = dirname(fileURLToPath(import.meta.url));

function sourceFiles(): [string, string][] {
  return readdirSync(DIR)
    .filter((n) => (n.endsWith(".ts") || n.endsWith(".tsx")) && !n.endsWith(".test.ts"))
    .map((n) => [n, readFileSync(join(DIR, n), "utf8")] as [string, string]);
}

/** Import specifiers only — prose in a comment may mention anything. */
function importsOf(text: string): string[] {
  // ⚠ Comments stripped first: an import COMMENTED OUT inside a `/* */` block
  // still begins a line with `import`, so the anchor does not save it and a
  // refactor-in-progress would be reported as a violation. Safe direction —
  // it fails loudly rather than hiding one — but a guard that fires on
  // commented-out code is a guard someone switches off.
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  return [...code.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1],
  );
}

test("⚠ the sweep is actually reading something", () => {
  // Draft's own guard carries this check and it is the important one: a sweep
  // that silently reads nothing PASSES, and reports the folder as clean forever.
  const files = sourceFiles();
  assert.ok(
    files.length >= 4,
    `only ${files.length} portable sources found — the reader is broken, not the folder clean`,
  );
  assert.ok(
    files.some(([n]) => n === "FileChooser.tsx"),
    "FileChooser.tsx not seen by the sweep",
  );
  assert.ok(
    files.every(([, text]) => text.length > 0),
    "a portable source read as empty",
  );
});

test("⚠⚠ src/common/ does not import this application", () => {
  const offenders: string[] = [];
  for (const [name, text] of sourceFiles()) {
    for (const spec of importsOf(text)) {
      // A bare package (react, react-dom) is fine. A sibling ("./Select") is
      // fine. Anything that climbs out of this folder is not.
      if (spec.includes("..")) offenders.push(`${name} → ${spec}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `portable UI reached into the application:\n  ${offenders.join("\n  ")}`,
  );
});
