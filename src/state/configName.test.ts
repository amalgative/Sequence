import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Every `CONFIG_NAME` must be a name the Rust side will accept.
 *
 * ## ⚠⚠ §14 never persisted on the desktop, and nothing could see it
 *
 * `permissionsStore` used `"permissions.json"`. The Rust side appends the
 * extension itself — `safe_config_name` returns `format!("{name}.json")` — and
 * **refuses anything containing a dot**, deliberately: *"silently writing to a
 * DIFFERENT file than asked for is its own bug"*. So every `config_load` and
 * `config_save` for permissions was rejected, and §14's assignments, dynamic
 * views and §13.1's mention grants were gone on the next launch.
 *
 * ⚠ **It was invisible three times over.** The save failure was swallowed by
 * `persist`'s `catch` (correctly — a toast per keystroke would be worse); the
 * load failure surfaced only as an unhandled rejection, into a console nobody
 * can open on the desktop; and this suite has **no storage at all**, so no test
 * could have watched the round trip. It was found by instrumenting the running
 * app while chasing an unrelated defect.
 *
 * ⚠ Eight other stores had it right. One outlier, no feedback, permanent data
 * loss — which is exactly the shape that needs a mechanical guard rather than
 * care.
 *
 * ## What this asserts
 *
 * The rule is COPIED from `src-tauri/src/commands/mod.rs`'s `safe_config_name`:
 * non-empty, at most 64 chars, and only `a-z`, `0-9`, `-`, `_`. ⚠ A copy can
 * drift from its original, so the test also reads the Rust source and fails if
 * the character class there no longer matches what is asserted here — the seam
 * this repo keeps getting caught by is exactly this kind, a rule written twice.
 */

const STATE = dirname(fileURLToPath(import.meta.url));
const MOD_RS = join(STATE, "..", "..", "src-tauri", "src", "commands", "config.rs");

/** `const CONFIG_NAME = "…";` in any store. */
const DECL = /const\s+CONFIG_NAME\s*=\s*["']([^"']*)["']/g;

function configNames(): [string, string][] {
  const out: [string, string][] = [];
  for (const entry of readdirSync(STATE, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) continue;
    const text = readFileSync(join(STATE, entry.name), "utf8");
    for (const m of text.matchAll(DECL)) out.push([entry.name, m[1]]);
  }
  return out;
}

test("⚠ the sweep is actually finding the stores", () => {
  // A reader that finds nothing PASSES and calls every name valid forever.
  const found = configNames();
  assert.ok(found.length >= 6, `only ${found.length} CONFIG_NAME declarations found`);
  assert.ok(
    found.some(([file]) => file === "permissionsStore.ts"),
    "permissionsStore.ts — the one that was wrong — is not being read",
  );
});

test("⚠⚠ every CONFIG_NAME is one the Rust command will accept", () => {
  const bad = configNames()
    .filter(([, name]) => !/^[a-z0-9_-]{1,64}$/.test(name))
    .map(([file, name]) => `${file}: "${name}"`);
  assert.deepEqual(
    bad,
    [],
    "Rust appends `.json` itself and refuses anything else — these are rejected " +
      "at runtime, so the store never persists:\n  " + bad.join("\n  "),
  );
});

test("⚠ the rule this test copies still matches the Rust it was copied from", () => {
  /**
   * ⚠ A rule written in two places drifts. If `safe_config_name` ever allows a
   * dot — or stops appending `.json` — the assertion above becomes wrong in the
   * direction that matters, and this is what says so.
   */
  const rs = readFileSync(MOD_RS, "utf8");
  const fn = rs.slice(rs.indexOf("fn safe_config_name"));
  assert.ok(
    fn.includes("is_ascii_lowercase") &&
      fn.includes("is_ascii_digit") &&
      fn.includes("c == '-'") &&
      fn.includes("c == '_'"),
    "safe_config_name's character class changed — re-derive the pattern above",
  );
  assert.ok(
    fn.includes('format!("{name}.json")'),
    "Rust no longer appends .json — the names here may need the extension after all",
  );
});
