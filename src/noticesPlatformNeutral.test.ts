import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module, imported so the REAL rule is tested
import { isPlatformBinary, platformNeutralName } from "../tools/noticesRules.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * ⛔ THE NOTICES FILE MUST NOT DEPEND ON THE MACHINE THAT GENERATED IT (2026-10-02).
 * `@napi-rs/canvas` installs one of eleven per-platform binaries, so a census naming
 * `-linux-x64-gnu` failed `notices:check` on gate.yml's macOS runner every time. `tools/notices.mjs`
 * now lists such a binary as `<parent>-<platform>`. This reads the COMMITTED file against
 * package-lock's own list of per-platform binaries, so a regeneration that slips back fails here on
 * any machine.
 */
test("⛔ no per-platform binary is named in the notices — they appear as `<parent>-<platform>`", () => {
  const lock = JSON.parse(readFileSync(join(REPO, "package-lock.json"), "utf8")).packages as Record<string, { optional?: boolean; os?: string[]; cpu?: string[]; dev?: boolean }>;
  const binaries = Object.entries(lock)
    .filter(([, p]) => p.optional && (p.os || p.cpu) && !p.dev)
    .map(([k]) => k.replace(/^.*node_modules\//, ""));
  // ⚠ SIZE first: an empty list would pass everything below.
  assert.ok(binaries.length >= 2, `only ${binaries.length} per-platform binaries found in package-lock`);
  const notices = readFileSync(join(REPO, "src/generated/notices.ts"), "utf8");
  const named = binaries.filter((b) => notices.includes(`"name": "${b}"`));
  assert.deepEqual(named, [], "a platform-specific binary is named — the file now differs by machine");
  // CONTROL: the canvas binary IS attributed, under its neutral name, beside its parent.
  assert.match(notices, /"name": "@napi-rs\/canvas-<platform>"/);
  assert.match(notices, /"name": "@napi-rs\/canvas"/);
});

test("⛔ isPlatformBinary: optional AND os/cpu-restricted — nothing else", () => {
  const lock = {
    "node_modules/@napi-rs/canvas-linux-x64-gnu": { optional: true, os: ["linux"], cpu: ["x64"] },
    "node_modules/cpu-only": { optional: true, cpu: ["arm64"] },
    "node_modules/os-only": { optional: true, os: ["darwin"] },
    "node_modules/optional-anywhere": { optional: true },
    "node_modules/required-linux": { os: ["linux"] },
  };
  assert.equal(isPlatformBinary(lock, "@napi-rs/canvas-linux-x64-gnu"), true);
  assert.equal(isPlatformBinary(lock, "cpu-only"), true, "a cpu restriction alone counts");
  assert.equal(isPlatformBinary(lock, "os-only"), true, "an os restriction alone counts");
  assert.equal(isPlatformBinary(lock, "optional-anywhere"), false, "optional but for every platform");
  assert.equal(isPlatformBinary(lock, "required-linux"), false, "restricted but not optional");
  assert.equal(isPlatformBinary(lock, "absent"), false);
  assert.equal(isPlatformBinary(undefined, "absent"), false, "no lockfile");
});

test("⛔ platformNeutralName: only a platform binary named after its parent is renamed", () => {
  assert.equal(platformNeutralName("@napi-rs/canvas-darwin-arm64", "@napi-rs/canvas", true), "@napi-rs/canvas-<platform>");
  // Each condition on its own is not enough.
  assert.equal(platformNeutralName("@napi-rs/canvas-darwin-arm64", "@napi-rs/canvas", false), "@napi-rs/canvas-darwin-arm64", "not a platform binary");
  assert.equal(platformNeutralName("esbuild-linux-64", "vite", true), "esbuild-linux-64", "not named after this parent");
  assert.equal(platformNeutralName("@napi-rs/canvas-darwin-arm64", undefined, true), "@napi-rs/canvas-darwin-arm64", "no parent (a top-level dependency)");
  // …even for a name that happens to start with the string "undefined-" (a missing parent must not
  // be stringified into a prefix).
  assert.equal(platformNeutralName("undefined-linux-x64", undefined, true), "undefined-linux-x64");
  // `<parent>-` exactly: a sibling sharing a prefix but not the dash is not renamed.
  assert.equal(platformNeutralName("@napi-rs/canvasx", "@napi-rs/canvas", true), "@napi-rs/canvasx");
});
