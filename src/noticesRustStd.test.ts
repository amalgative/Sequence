import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module, imported so the REAL rule is tested
import { rustStdDrift, rustStdWarningLines } from "../tools/noticesRules.mjs";

/**
 * ⚠ THE RUST STANDARD LIBRARY'S NOTICE IS PINNED TO ONE TOOLCHAIN; CI BUILDS WITH RUSTUP'S CURRENT
 * STABLE (2026-10-07). The choice: a loud warning at every `tauri build` and `notices` run when
 * the rustc about to be used is not the recorded version — not a failing `notices:check`, which would
 * fail one of the two builders on every run. These drive the rule and pin where it is called.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vendored = { assets: [{ name: "Some font", version: "1" }, { name: "Rust standard library", version: "1.97.1" }] };

test("⚠ the recorded toolchain builds: no warning — Fedora's and rustup's spellings of `rustc --version` both read", () => {
  assert.equal(rustStdDrift("rustc 1.97.1 (8bab26f4f 2026-07-14) (Fedora 1.97.1-1.fc44)\n", vendored), null);
  assert.equal(rustStdDrift("rustc 1.97.1 (8bab26f4f 2026-07-14)", vendored), null);
  assert.deepEqual(rustStdWarningLines(null, { githubActions: true }), []);
});

test("⛔ another toolchain builds: the warning names both versions and the fix", () => {
  const w = rustStdDrift("rustc 1.99.0 (0f1e2d3c4 2026-09-28)\n", vendored);
  assert.ok(w, "a different rustc must warn");
  assert.match(w, /compiles the Rust standard library 1\.99\.0 into the binary, but Help > Acknowledgements lists the texts of 1\.97\.1/);
  assert.match(w, /github\.com\/rust-lang\/rust at tag 1\.99\.0\) with tools\/notices-texts\/rust-std@1\.97\.1\//);
  assert.ok(rustStdDrift("rustc 1.97.0 (x 2026-07-01)", vendored), "an OLDER rustc warns too — the texts are of another release");
  assert.ok(rustStdDrift("rustc 1.97.10 (x 2026-07-01)", vendored), "1.97.10 is not 1.97.1");
});

test("⛔ no rustc, an unreadable version, or no std entry at all — each warns rather than passing quietly", () => {
  assert.match(rustStdDrift("", vendored), /could not read the rustc version \(got ""\)/);
  assert.match(rustStdDrift("cargo 1.97.1", vendored), /could not read the rustc version/);
  assert.match(rustStdDrift("rustc 1.97.1", { assets: [] }), /no "Rust standard library" entry/);
});

test("⚠ loud: a banner, and on GitHub Actions an annotation on the run", () => {
  const w = "W";
  assert.deepEqual(rustStdWarningLines(w, { githubActions: false }), ["", "⚠⚠⚠ RUST STANDARD LIBRARY NOTICE ⚠⚠⚠", "  W", ""]);
  assert.equal(rustStdWarningLines(w, { githubActions: true }).at(-1), "::warning title=Rust standard library notice::W");
});

test("⚠ wired in: the committed std entry is read, and `tauri build` and `notices` both ask", () => {
  const real = JSON.parse(readFileSync(join(REPO, "tools/vendored.json"), "utf8"));
  const rec = real.assets.find((a: { name: string }) => a.name === "Rust standard library");
  assert.equal(rustStdDrift(`rustc ${rec.version} (x 2026-01-01)`, real), null, "the rule finds the real entry");
  const tauri = readFileSync(join(REPO, "tools/tauri.mjs"), "utf8");
  assert.match(tauri, /if \(process\.argv\[2\] === "build"\) \{\n\s+const rustc = spawnSync\("rustc", \["--version"\][^\n]*\n[^\n]*vendored\.json[^\n]*\n\s+for \(const line of rustStdWarningLines\(rustStdDrift\(rustc\.stdout/);
  const notices = readFileSync(join(REPO, "tools/notices.mjs"), "utf8");
  assert.match(notices, /rustStdWarningLines\(rustStdDrift\(rustc, JSON\.parse\(readFileSync\(VENDORED_PATH/);
});
