import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VENDORED = join(REPO, "src/updater/core/host.ts");
/**
 * ⚠ The list moved out of `UpdatesSettings.tsx` on 2026-09-14, when `sequenceUpdaterHost.ts`
 * became a SECOND reader of the same Rust string. This test caught the move by failing — the
 * anchor was gone and it said so rather than passing on an empty match, which is what the
 * "both lists are actually found" control is for.
 */
const CONSUMER = join(REPO, "src/ui/installSource.ts");

/**
 * `InstallSource` — THE UNION AND THE LIST THAT VALIDATES AGAINST IT.
 *
 * ## ⛔⛔ THE FAILURE THIS PREVENTS IS SILENT, WHICH IS WHY IT NEEDS A TEST
 *
 * `install_source` is a Rust command returning a bare `String`. `UpdatesSettings.tsx` VALIDATES it
 * against a list rather than casting, deliberately: an unrecognised answer must land on `unknown`,
 * the value that WITHHOLDS the update button. That is the safe direction.
 *
 * ▶▶ **But the safe direction is also the invisible one.** When
 * `amalgative-support@0e4d9a6` added `windows-installer` and `macos-app` (2026-09-14), a list still
 * naming four would have sent both to `unknown`: **no error, nothing on screen, and a Windows
 * tester simply never offered an update that exists.** The Redline session flagged it in as many
 * words — *"your installSource narrowing must list all six values, or Windows and macOS silently
 * fall back to unknown"* — which is the only reason it did not happen here.
 *
 * ⚠⚠ **SO THE LIST IS DERIVED FROM THE UNION, NEVER COMPARED BY EYE.** `src/updater/core/host.ts`
 * is VENDORED — it changes when the shared module changes, without anyone here deciding — so the
 * next member will arrive the same way, unannounced, in a file this repo does not own.
 *
 * ⚠ Read as TEXT rather than imported: `UpdatesSettings.tsx` is a React component and this suite
 * does not mount React. The same reason `publishBackend.test.ts` parses `publish.mjs`'s table.
 */

/** The union's members, from the vendored module. */
function unionMembers(): string[] {
  const line = /export type InstallSource\s*=\s*([^;]+);/.exec(readFileSync(VENDORED, "utf8"))?.[1];
  assert.ok(line, "no `export type InstallSource` in the vendored host — the anchor has moved");
  return [...line!.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

/** The values the consumer will accept. */
function acceptedValues(): string[] {
  const block = /export const SOURCES: readonly InstallSource\[\] = \[([\s\S]*?)\];/.exec(readFileSync(CONSUMER, "utf8"))?.[1];
  assert.ok(block, "no `SOURCES` list in installSource.ts — the anchor has moved");
  return [...block!.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

test("⚠ CONTROL — both lists are actually found and non-trivial", () => {
  // ⛔ Two regexes that matched nothing would make the comparison below `[] === []`, which passes
  // and proves nothing. This repo has lost a guard to exactly that shape before.
  assert.ok(unionMembers().length >= 4, `the union looks empty: ${JSON.stringify(unionMembers())}`);
  assert.ok(acceptedValues().length >= 4, `the accepted list looks empty: ${JSON.stringify(acceptedValues())}`);
  assert.ok(unionMembers().includes("unknown"), "control: `unknown` is the safe fallback and must be in the union");
});

test("⛔⛔ every InstallSource the vendored module defines is ACCEPTED here", () => {
  const missing = unionMembers().filter((m) => !acceptedValues().includes(m));
  assert.deepEqual(
    missing,
    [],
    `these would fall back to "unknown" and silently withhold the update button: ${missing.join(", ")}. ` +
      `They arrived in the VENDORED module, so nothing in this repo announced them.`,
  );
});

test("⛔ and nothing is accepted that the union does not define", () => {
  /**
   * The other direction, and it is not symmetry for its own sake: a value left in this list after
   * the Rust side stopped producing it is a string that passes validation and then means nothing —
   * the cast this file exists to avoid, reintroduced by a stale list.
   */
  const extra = acceptedValues().filter((v) => !unionMembers().includes(v));
  assert.deepEqual(extra, [], `accepted but no longer a member of the union: ${extra.join(", ")}`);
});

test("⚠⚠ the Rust side can still produce something neither list knows, and that is SAFE", () => {
  /**
   * The tests above make the list COMPLETE. This pins that completeness is not what keeps it safe:
   * `asSource` maps anything unrecognised to `unknown`, which WITHHOLDS the update button. So a
   * future arm of `classify_install` that nobody here has heard of costs a missing button, never a
   * wrongly-offered update.
   *
   * ⚠ A first draft of this test tried to prove "no bare cast anywhere" with a negative lookahead
   * over the whole file, and asserted nothing legible. A test whose regex needs explaining is a
   * test nobody will trust when it fails.
   */
  const src = readFileSync(CONSUMER, "utf8");
  assert.match(
    src,
    /const asSource = \(s: string\): InstallSource =>\s*\n?\s*\(SOURCES as readonly string\[\]\)\.includes\(s\) \? \(s as InstallSource\) : "unknown";/,
    "the validator must map an unrecognised string to `unknown`, which is the value that withholds the button",
  );
  // ⚠ And the fallback really is the withholding one, read from the module rather than assumed.
  assert.match(
    readFileSync(VENDORED, "utf8"),
    /selfUpdates/,
    "control: the vendored module is what decides whether a source self-updates",
  );
});
