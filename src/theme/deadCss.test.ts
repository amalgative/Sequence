import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * A class styled in `tokens.css` must be a class this app renders.
 *
 * ## ⚠⚠ 316 of 375 class names here were the EDITOR's
 *
 * Sequence was forked from the PDF editor and took its stylesheet whole:
 * `bmk-*` (bookmarks), `lyr-*` (layers), `mk-*` (markups), `pages-*` (page
 * thumbnails), `props-*` (the properties bar), `sb-*` (its status bar),
 * `tbx-*` (the toolbox), `text-layer`. **424 rules, 4078 lines → 947**, and the
 * bundled CSS fell from 188,831 to 129,659 bytes.
 *
 * ⚠ It was invisible because dead CSS does nothing — that is the whole problem
 * with it. It cost every build, every download and every reader who searched
 * this file for a rule and found six candidates from another product.
 *
 * ⚠⚠ **It also hid a real defect for a whole session.** The `--bg-hover` token
 * was undefined and I recorded "12 hover rules give no feedback" — they gave no
 * feedback because **nothing renders those elements**, which is a different
 * fact. Dead CSS makes every other CSS finding ambiguous.
 *
 * ## ⚠ Verified by pixels, because a test cannot see rendering
 *
 * Four surfaces were screenshotted on `:96` before and after the deletion —
 * Settings, Permissions, the output preview and Resources — and every one is
 * **pixel-identical**. That is the evidence; this test only keeps it true.
 *
 * ## ⚠ The exceptions, and why each is not a leak
 *
 * - `dv-*` / `dockview-*` — the dockview package renders its own DOM, so no
 *   `.tsx` here names them and they are very much alive.
 * - `filedlg-*` / `modal*` — the portable chooser's classes. `FileChooser.tsx`
 *   builds some by concatenation, and `chooserDrift.test.ts` pins that file
 *   byte-identical to Editor's, so it must not be edited to satisfy a sweep.
 */

const THEME = dirname(fileURLToPath(import.meta.url));
const SRC = join(THEME, "..");

const VENDOR = ["dv-", "dockview", "filedlg", "modal"];

function sources(): string {
  let out = "";
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !e.name.includes(".test.")) out += readFileSync(p, "utf8");
    }
  };
  walk(SRC);
  return out;
}

/**
 * Class names in SELECTOR position — the text before each `{`, comments removed.
 *
 * ⚠ Reading the whole file instead reports `.org`, because the select caret's
 * data URI contains `http://www.w3.org/2000/svg`. A declaration VALUE is not a
 * selector, and a sweep that cannot tell the difference invents work.
 */
function styledClasses(): string[] {
  const css = readFileSync(join(THEME, "tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
  const names = new Set<string>();
  for (const m of css.matchAll(/(^|})([^{}]*)\{/g)) {
    for (const c of m[2].matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g)) names.add(c[1]);
  }
  return [...names];
}

test("⚠ the sweep is reading both sides", () => {
  assert.ok(styledClasses().length >= 20, "tokens.css yielded almost no classes — reader broken");
  const src = sources();
  assert.ok(src.length > 100_000, "the sources read as too small");
  assert.ok(src.includes("className"), "no className in any source — the reader is wrong");
});

test("⚠⚠ every class styled in tokens.css is one this app renders", () => {
  const src = sources();
  const orphans = styledClasses()
    .filter((c) => !VENDOR.some((v) => c.startsWith(v)))
    .filter((c) => !new RegExp(`["'\`\\s.]${c.replace(/[-]/g, "\\-")}["'\`\\s.]`).test(src));
  assert.deepEqual(
    orphans,
    [],
    "these style nothing — they are almost certainly more of the Editor's stylesheet:\n  " +
      orphans.join("\n  "),
  );
});
