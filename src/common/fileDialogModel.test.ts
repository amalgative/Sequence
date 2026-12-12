import { test } from "node:test";
import assert from "node:assert/strict";
import {
  breadcrumbs,
  extensionOf,
  formatModified,
  formatSize,
  joinPath,
  renameForFormat,
  resolveSaveName,
  visibleEntries,
  type DirEntry,
} from "./fileDialogModel.ts";

/**
 * The in-app file chooser's rules (§13).
 *
 * ⚠ **These are the boring judgements, which is exactly why they are tested.**
 * A file dialog loses work not by crashing but by writing `plan.pdf.pdf`, by
 * hiding the folder the document is in, or by putting the one file that was
 * wanted below two hundred that were not.
 *
 * ⚠ Ported from Draft's vitest suite to this repo's `node:test`.
 * The ASSERTIONS are Draft's; only the runner changed. `chooserDrift.test.ts`
 * is what notices if the two implementations stop agreeing.
 */

const entry = (over: Partial<DirEntry> & { name: string }): DirEntry => ({
  path: `/d/${over.name}`,
  isDir: false,
  size: 0,
  modified: 0,
  hidden: over.name.startsWith("."),
  ...over,
});

test("⚠⚠ DIRECTORIES survive the filter, whatever it is", () => {
  // A filter says which FILES are interesting. Hiding folders because they are
  // not PDFs would hide the route to every document that is not in this one.
  const rows = visibleEntries([entry({ name: "sub", isDir: true }), entry({ name: "a.txt" })], ["pdf"], false);
  assert.deepEqual(rows.map((r) => r.name), ["sub"]);
});

test("no filter shows everything, and the match is case-insensitive", () => {
  const all = visibleEntries([entry({ name: "a.txt" }), entry({ name: "b.pdf" })], [], false);
  assert.deepEqual(all.map((r) => r.name), ["a.txt", "b.pdf"]);
  const upper = visibleEntries([entry({ name: "SHEET.PDF" })], ["pdf"], false);
  assert.deepEqual(upper.map((r) => r.name), ["SHEET.PDF"]);
});

test("dotfiles stay hidden until asked for", () => {
  const rows = [entry({ name: ".hidden.pdf" }), entry({ name: "shown.pdf" })];
  assert.deepEqual(visibleEntries(rows, ["pdf"], false).map((r) => r.name), ["shown.pdf"]);
  assert.equal(visibleEntries(rows, ["pdf"], true).length, 2);
});

test("⚠ folders first, then NATURAL order — plan10 after plan2", () => {
  // What anyone numbering sheets expects, and what a plain string sort gets
  // wrong: "plan10" sorts before "plan2" lexically.
  const rows = visibleEntries(
    [
      entry({ name: "plan10.pdf" }),
      entry({ name: "plan2.pdf" }),
      entry({ name: "zz", isDir: true }),
      entry({ name: "aa", isDir: true }),
    ],
    ["pdf"],
    false,
  );
  assert.deepEqual(rows.map((r) => r.name), ["aa", "zz", "plan2.pdf", "plan10.pdf"]);
});

test("⚠ a dotfile has no extension — `.bashrc` is hidden, not a `bashrc` file", () => {
  assert.equal(extensionOf(".bashrc"), "");
  assert.equal(extensionOf("plan.set.PDF"), "pdf");
  assert.equal(extensionOf("noext"), "");
});

test("⚠⚠ Save adds the extension only when MISSING, never twice", () => {
  assert.equal(resolveSaveName("plan", "pdf"), "plan.pdf");
  assert.equal(resolveSaveName("plan.pdf", "pdf"), "plan.pdf", "wrote plan.pdf.pdf");
  assert.equal(resolveSaveName("  plan  ", "pdf"), "plan.pdf");
  assert.equal(resolveSaveName("", "pdf"), "");
});

test("⚠ a DIFFERENT extension is respected, not corrected", () => {
  // Exporting `notes.txt` from a PDF prompt is deliberate; silently renaming it
  // leaves someone hunting for a file that does not exist.
  assert.equal(resolveSaveName("notes.txt", "pdf"), "notes.txt");
});

test("⚠⚠ the format dropdown re-points only an extension IT put there", () => {
  assert.equal(renameForFormat("plan.pdf", "pdf", "json"), "plan.json");
  // `v2` is part of a chosen name, not a format. Touching it would rename the file.
  assert.equal(renameForFormat("site.v2", "pdf", "json"), "site.v2");
  assert.equal(renameForFormat("plan", "pdf", "json"), "plan.json");
  assert.equal(renameForFormat("plan.PDF", "pdf", "json"), "plan.json", "old ext must match case-insensitively");
  // The All-files row has no extension, so it re-points nothing.
  assert.equal(renameForFormat("plan.pdf", "pdf", ""), "plan.pdf");
});

test("paths join without doubling the separator, and the root is its own crumb", () => {
  assert.equal(joinPath("/a/b", "c.pdf"), "/a/b/c.pdf");
  assert.equal(joinPath("/a/b/", "c.pdf"), "/a/b/c.pdf");
  assert.deepEqual(breadcrumbs("/home/me/Dev"), [
    { label: "/", path: "/" },
    { label: "home", path: "/home" },
    { label: "me", path: "/home/me" },
    { label: "Dev", path: "/home/me/Dev" },
  ]);
  // At the root there is still something to click.
  assert.deepEqual(breadcrumbs("/"), [{ label: "/", path: "/" }]);
});

test("sizes read as sizes, and a directory has none", () => {
  assert.equal(formatSize(4096, true), "");
  assert.equal(formatSize(512, false), "512 B");
  assert.equal(formatSize(2048, false), "2.0 kB");
  assert.equal(formatSize(15 * 1024, false), "15 kB");
});

test("⚠ modified shows a CLOCK today and a DATE when older", () => {
  // Among this morning's exports the time tells them apart; among last year's
  // the date does. One format answers only one of those.
  const noon = new Date(2026, 7, 11, 12, 0, 0).getTime();
  assert.equal(formatModified(new Date(2026, 7, 11, 9, 5).getTime(), noon), "09:05");
  assert.equal(formatModified(new Date(2025, 0, 2).getTime(), noon), "2025-01-02");
  // 0 is "the platform would not say", not 1970.
  assert.equal(formatModified(0, noon), "");
});

// ── formatSize's boundaries — sweep twenty-four ──────────────────────────────
//
// ⛔⛔ **FIVE MUTANTS LIVED IN THIS ONE FUNCTION AND THE SWEEP SCORED IT 100%.**
// `chooserDrift.test.ts` byte-compares this file against Redline's copy, so ANY
// mutation fails that compare and every mutant "died" — a perfect score over five
// untested boundaries. **A pin is not a test of what the code does.**
//
// ⚠ Every one of them is an off-by-one at a threshold, and each is visible on
// EXACTLY ONE input. The existing size test uses round numbers, which is why it
// caught none of them: `<` and `<=` agree everywhere except at the boundary
// itself.
//
// | mutant | the one input that sees it |
// |---|---|
// | `bytes < 1024` → `<=` | exactly **1024** |
// | `n >= 1024` → `>` | exactly **1 MiB**, where n lands on 1024 |
// | `i < units.length - 1` → `<=` or `< length - 0` | **1 TiB**, the first size that runs off the end of `units` |
// | `n < 10` → `<=` | exactly **10 kB**, where the format switches from one decimal to rounded |

test("⚠⚠ 1024 bytes is 1.0 kB, not 1024 B — the `< 1024` boundary", () => {
  assert.equal(formatSize(1023, false), "1023 B");
  assert.equal(formatSize(1024, false), "1.0 kB", "the last byte value fell through to the B branch");
});

test("⚠⚠ 1 MiB steps up to MB — the `n >= 1024` boundary", () => {
  assert.equal(formatSize(1024 * 1024, false), "1.0 MB", "it stopped one unit short and reported 1024 kB");
});

test("⚠⚠ a size past the last unit STAYS in GB — it must not run off `units`", () => {
  // ⚠ `units` is kB/MB/GB, so a terabyte has no unit to step into. Stepping
  // anyway reads `units[3]`, which is `undefined`, and the size renders as
  // "1.0 undefined" — a number a drafter cannot act on.
  assert.equal(formatSize(1024 ** 4, false), "1024 GB", "it stepped past the last unit");
  assert.doesNotMatch(formatSize(1024 ** 4, false), /undefined/);
  assert.doesNotMatch(formatSize(1024 ** 5, false), /undefined/, "and still not at a petabyte");
});

test("⚠⚠ 10 kB is rounded, 9.9 kB keeps its decimal — the `n < 10` boundary", () => {
  assert.equal(formatSize(10 * 1024, false), "10 kB", "at exactly 10 it kept a decimal it should have dropped");
  assert.equal(formatSize(9 * 1024, false), "9.0 kB");
});
