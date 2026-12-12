import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  changelogUnreleased,
  markScanner,
  readMarks,
  scanSource,
  SOURCE_ONLY_MARKS,
  sourceMarks,
  unwatchedMarks,
  // @ts-expect-error — untyped tool module, imported so the REAL scanner is tested
} from "../tools/trademarkSource.mjs";

/**
 * ⛔ OTHER COMPANIES' PRODUCT NAMES STAY OUT OF THE PUBLISHED SOURCE AND DOCUMENTS (decided
 * 2026-10-10: replace them everywhere — 0.6.4 is the open-source release).
 *
 * `bundle-audit.mjs` guards the BUILT bundle, where comments are gone; this guards what a reader
 * of the source snapshot sees. The list is the family's, read out of `bundle-audit.mjs` exactly as
 * `amalgative-support/site/verify.mjs` reads it, so this file names no product: every probe below
 * is built from the list or from invented terms.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

type Hit = { file: string; line: number; mark: string; context: string };
type Scan = { hits: Hit[]; scanned: number; files: string[]; badExemptions: string[] };

test("⛔⛔ no watched product name in the published source, tests or documents", () => {
  const { hits, files, badExemptions } = scanSource(REPO) as Scan;
  // VACUITY CONTROL — a scan that read nothing passes. These are the files the ruling is about:
  // the menu's action text, the spec, the changelog, the published register and its generator.
  for (const f of ["src/conductor/actions.ts", "src/ui/MenuBar.tsx", "spec.md", "keymap.md", "CHANGELOG.md", "COMMAND_REGISTER.html", "tools/command-register.mjs"]) {
    assert.ok(files.includes(f), `${f} was not scanned — the walk no longer reaches the published tree`);
  }
  // ⚠ A count and the first few, not a deepEqual: a diff over thousands of hits (a stray local
  // file read by mistake) takes longer than the test timeout to print, and a timeout names nothing.
  assert.equal(
    hits.length,
    0,
    `${hits.length} product name(s) in published text. Describe the FORMAT or the behaviour instead ` +
      `("Schedule XML", "XER", "the established desktop schedulers"); \`node tools/trademarkSource.mjs\` ` +
      `lists every hit.\n${hits.slice(0, 20).map((h) => `  ${h.file}:${h.line} ${h.mark} — …${h.context}…`).join("\n")}`,
  );
  assert.deepEqual(badExemptions, [], "an exemption is stale, unreasoned, or names no mark");
});

test("⚠⚠ every mark on the family list is matched by the scanner AS ITSELF", () => {
  const marks: string[] = readMarks(REPO);
  assert.ok(marks.length > 0, "the list read as EMPTY — the reader no longer finds `trademarks: [...]`");
  assert.deepEqual(unwatchedMarks(marks), [], "a mark on the list the scanner cannot match — it reads as watched and is not");
  // CONTROL: the self-test CAN fail. A trailing hyphen defeats the closing word boundary — the
  // planted-term-with-a-hyphen shape `site/check.mjs` was caught passing.
  assert.deepEqual(unwatchedMarks([...marks, "zzqx-"]), ["zzqx-"]);
  // CONTROL: and a longer term shadowed by a shorter one is reported, not passed.
  assert.deepEqual(unwatchedMarks(["zzqx", "zzqx pro"], new RegExp("(zzqx|zzqx pro)", "gi")), ["zzqx pro"]);
});

/**
 * ⛔ THE WIDENING OF 2026-10-10 STAYS WIDE (decided that day: the new names are watched).
 *
 * The family list grew from 18 marks to 30, and the source scan watches four more short names that
 * cannot be bundle substrings (`SOURCE_ONLY_MARKS`, each with its measurement). Pinned by COUNT —
 * this file names no product — so a mark quietly dropped from either list turns this red. A count
 * that changes on purpose changes here, in the same commit, with the sibling repositories' lists.
 */
test("⛔ the family list carries 30 marks and the source scan 4 more, every one matched as itself", () => {
  const family: string[] = readMarks(REPO);
  const all: string[] = sourceMarks(REPO);
  assert.equal(family.length, 30, `the family list has ${family.length} marks — site/check.mjs, Draft and Redline must change with it`);
  assert.equal(Object.keys(SOURCE_ONLY_MARKS).length, 4);
  assert.equal(all.length, 34, "the source scan does not watch the family list plus the source-only marks");
  assert.deepEqual(all.slice(0, family.length), family, "the family list must come FIRST, so its phrases match before a short name inside them");
  // ⚠⚠ The source-only short names sit INSIDE family phrases; read in the wrong order the phrase
  // would never match as itself. This is the check that order is right.
  assert.deepEqual(unwatchedMarks(all), [], "a watched mark the source scanner cannot match as itself");
  // ⚠ A count cannot see one mark SWAPPED for another (found by mutation control, 2026-10-10), and
  // this file may not spell them, so each list is pinned by the SHA-256 of its sorted entries joined
  // with "|". A deliberate change updates the hash here — and, for the family list, the siblings.
  const digest = (xs: string[]) => createHash("sha256").update([...xs].sort().join("|")).digest("hex");
  assert.equal(digest(family), "4a437f71aa14d0d273a07f0dc048ee875a7cbc142a4eeb5371e424e4cc21f7d1", "the family list changed");
  assert.equal(digest(Object.keys(SOURCE_ONLY_MARKS)), "31348c7df2a89c7bdcc07d053d4389f3223b47021e045af7fd96ba40dd4e7280", "the source-only list changed");
  for (const [mark, why] of Object.entries(SOURCE_ONLY_MARKS)) {
    assert.ok(!family.includes(mark), `${mark} is on the family list too — then it is not source-only`);
    assert.match(String(why), /\d+ substring hits?/, `${mark} carries no measurement of why it is not on the family list`);
  }
});

test("⚠ the scanner reads whole words, so a mark inside an ordinary word is not a hit", () => {
  const scan = markScanner(["zork"]);
  assert.equal("Opened in Zork today.".match(scan)?.length, 1, "a whole-word mark, any case, must match");
  assert.equal("a zorkish idea".match(scan), null, "a mark inside a longer word is prose, not a product");
});

test("⚠ CHANGELOG: only the unreleased part is the guard's; released history is left as written", () => {
  const text = "# Changelog\n\n## Unreleased\n\nnew zork\n\n## 0.1.0 — 2026-01-01\n\nold zork\n";
  const part = changelogUnreleased(text);
  assert.match(part, /new zork/);
  assert.doesNotMatch(part, /old zork/);
});

/**
 * ⛔ CONTROL, end to end: a planted repository with invented marks. Every rule the real scan relies
 * on is shown to FIRE here — otherwise the green above could be a walker that read nothing, a skip
 * list that swallowed `src/`, or an exemption that silences everything.
 */
test("⛔ CONTROL: planted marks are reported, and only where they should be", () => {
  // ⚠ Under node_modules/, never in the tree the repo-root walkers read (`fixtureIsolation.test.ts`).
  const dir = mkdtempSync(join(REPO, "node_modules", ".trademark-source-fixture-"));
  try {
    const put = (rel: string, body: string | Buffer) => {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), body);
    };
    put("tools/bundle-audit.mjs", 'const cfg = {\n  trademarks: [\n    "acme widget", "zork",\n  ],\n};\n');
    put("src/a.ts", "// planned in Acme Widget first\n");
    put("src/b.ts", "// a zorkish word is not a mark\n");
    put("src/c.ts", "// pinned copy: Zork ships its own dialog\n");
    put("docs/guide.md", "Export for zork users.\n\nplain\nand zork again, and zork\n");
    put("mutation-control.log", "not ok — the report named zork\n");
    put("CHANGELOG.md", "## Unreleased\n\n- opens zork files\n\n## 0.1.0\n\n- zork, historically\n");
    put("HANDOFF.md", "zork, internally\n");
    put("node_modules/dep/index.js", "zork\n");
    put(".claude/worktrees/x/src/a.ts", "zork\n");
    put("src/bin.dat", Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(" zork ")]));

    const exempt = [
      { file: "src/c.ts", text: "Zork ships its", reason: "byte-pinned copy" },
      { file: "src/c.ts", text: "no longer here zork", reason: "stale" },
      { file: "src/a.ts", text: "planned in", reason: "names no mark" },
      { file: "src/b.ts", text: "zorkish word", reason: "" },
    ];
    const { hits, files, badExemptions } = scanSource(dir, { exempt }) as Scan;
    const where = hits.map((h) => `${h.file}:${h.line}:${h.mark.toLowerCase()}`).sort();
    assert.deepEqual(where, [
      "CHANGELOG.md:3:zork",
      "docs/guide.md:1:zork",
      "docs/guide.md:4:zork",
      "docs/guide.md:4:zork",
      "src/a.ts:1:acme widget",
    ]);
    // Read, and still not reported: the exempted text, the word-boundary miss.
    assert.ok(files.includes("src/c.ts") && files.includes("src/b.ts"));
    // Not read at all: internal documents, dependencies, agent worktrees, binaries, the list itself,
    // and a tool's local log.
    for (const f of ["HANDOFF.md", "node_modules/dep/index.js", ".claude/worktrees/x/src/a.ts", "src/bin.dat", "tools/bundle-audit.mjs", "mutation-control.log"]) {
      assert.ok(!files.includes(f), `${f} was scanned`);
    }
    assert.deepEqual(badExemptions.sort(), [
      'src/a.ts: "planned in" names no mark',
      'src/b.ts: "zorkish word" has no reason',
      'src/c.ts: "no longer here zork" matches nothing any more',
    ]);

    // ⛔ The default scan watches the SOURCE-ONLY marks as well as the planted family list — every
    // one of them, planted in prose, is reported without being passed in.
    const shortNames = Object.keys(SOURCE_ONLY_MARKS);
    put("docs/short.md", shortNames.map((m) => `Planned in ${m.toUpperCase()} first.`).join("\n") + "\n");
    const shortHits = (scanSource(dir, { exempt: [] }) as Scan).hits.filter((h) => h.file === "docs/short.md");
    assert.deepEqual(shortHits.map((h) => h.mark.toLowerCase()), shortNames, "the default scan does not read SOURCE_ONLY_MARKS");

    // The config's override wins over the script's literal, as `site/verify.mjs` reads it.
    put("tools/bundle-audit.config.json", JSON.stringify({ trademarks: ["Frobozz"] }));
    assert.deepEqual(readMarks(dir), ["frobozz"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
