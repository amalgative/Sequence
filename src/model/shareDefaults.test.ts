/**
 * §14.3's share-link defaults — `model/shareDefaults.ts`.
 *
 * ⚠⚠ **The interesting cases are all about the difference between "not said"
 * and "said no"**, which is the distinction `||` cannot make and the reason
 * this is a function rather than three spread operators at each call site.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withShareDefaults } from "./shareDefaults";

const NONE = { expiresInDays: 0, noDownload: false };
const FIRM = { expiresInDays: 30, noDownload: true };

test("⚠ THE CONTROL — with nothing set anywhere, nothing is added", () => {
  assert.deepEqual(withShareDefaults({}, NONE), {});
});

test("⛔⛔ THE FIRM'S STANDARD FILLS IN WHAT THE CALLER DID NOT SAY", () => {
  assert.deepEqual(withShareDefaults({}, FIRM), { expiresInDays: 30, noDownload: true });
});

test("⛔⛔ AN EXPLICIT `false` IS A SENTENCE, and a default must not overrule it", () => {
  // ⚠ The `||` bug this function exists to prevent: `false || true` is `true`,
  // so a person who cleared the box would publish a no-download link anyway.
  assert.deepEqual(withShareDefaults({ noDownload: false }, FIRM), { expiresInDays: 30 });
});

test("⚠ an explicit expiry wins over the standard", () => {
  assert.equal(withShareDefaults({ expiresInDays: 7 }, FIRM).expiresInDays, 7);
});

test("⚠⚠ ZERO DAYS MEANS NO DEFAULT EXPIRY, not an instantly-dead link", () => {
  assert.equal(withShareDefaults({}, { expiresInDays: 0, noDownload: false }).expiresInDays, undefined);
});

test("⛔⛔ A PASSWORD IS NEVER DEFAULTED, only passed through", () => {
  // ⚠ There is no password field in `ShareDefaults` at all, which is the real
  // guard; this pins the pass-through so a later "convenience" cannot be added
  // without failing here first.
  assert.equal(withShareDefaults({}, FIRM).password, undefined);
  assert.equal(withShareDefaults({ password: "hunter2" }, FIRM).password, "hunter2");
  assert.deepEqual(Object.keys(FIRM).filter((k) => /pass|secret|token/i.test(k)), []);
});

/* ── the completeness guard ───────────────────────────────────────────────── */

const SRC = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const codeOnly = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

/**
 * ⛔⛔ **The inverted shape, as with the quality thresholds.** Rather than naming
 * the one handler that must apply the defaults and hoping a second minting path
 * is noticed, this says: **anything that mints a published link applies them.**
 * A second caller of `mintPublishedLink` fails here until somebody decides
 * otherwise.
 *
 * ⚠ Its control is the count — a scan that stopped finding the minting call
 * fails rather than passing empty.
 */
test("⛔⛔ EVERY path that mints a published link applies the share defaults", () => {
  const minters = walk(SRC)
    .map((path) => ({ path, code: codeOnly(readFileSync(path, "utf8")) }))
    // ⚠ `sync/publish.ts` DEFINES it; defining is not minting.
    .filter((f) => !f.path.endsWith(join("sync", "publish.ts")))
    .filter((f) => f.code.includes("mintPublishedLink("));

  assert.equal(
    minters.length,
    1,
    `expected the one known minting path, found ${minters.length}: ${minters.map((m) => m.path).join(", ")}`,
  );
  for (const minter of minters) {
    assert.ok(
      minter.code.includes("withShareDefaults("),
      `${minter.path} mints a link without the workspace's share defaults`,
    );
  }
});
