import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Every `.css` file under `src/` must close every block it opens.
 *
 * ## ⚠⚠ Why this is a test and not a lint rule you would notice anyway
 *
 * `common/fileChooser.css` shipped on 2026-08-13 ending on the line
 * `.filedlg-detail {` — body and closing brace both missing, cut off when the 44
 * rules were extracted out of Draft's `theme/tokens.css`.
 *
 * ⚠ **CSS NESTING means that is no longer a parse error.** An open block is now
 * valid syntax waiting for children, so the parser does not recover at the next
 * rule — it ADOPTS it. Every rule bundled after that file became a descendant of
 * `.filedlg-detail`, which matched nothing: **989 selectors** in the production
 * bundle, 554 of the app's own (`.modal-backdrop`, `.modal`, `.context-menu`,
 * `.btn`, `body`, `*`) and 435 of dockview's theme. Before nesting, a missing `}`
 * cost you exactly one rule and announced itself; now it costs everything
 * downstream and is silent.
 *
 * ## ⚠⚠ Why neither gate could see it, which is the part worth keeping
 *
 * `npm test` has no DOM and `tsc`/`vite build` do not typecheck CSS — the build
 * was **clean** with 989 dead selectors in its output. And the symptom was filed
 * as an ENGINE difference: *"the chooser's modal is placed correctly in Chromium
 * and wrongly in WebKitGTK"*. It was not.
 *
 * ⚠ **The real variable was dev-server versus production bundle.** `vite` in dev
 * serves each imported stylesheet as its own `<style>`, so an unclosed block can
 * only swallow the rest of its own file; `vite build` CONCATENATES, so it
 * swallows every file after it. The web surface was checked in dev and the
 * desktop build is always production, so the difference lined up exactly with the
 * two engines and pointed a whole session at WebKit. ✅ Both re-measured
 * 2026-08-13: Chromium against the BUILT bundle misplaces the modal identically.
 *
 * ⚠ So this test guards the file, not the engine, and it is deliberately blunt:
 * it does not parse CSS, it counts braces outside comments and strings. A rule
 * that balances is not necessarily correct — but an unbalanced one is always
 * wrong, and that is the whole failure that shipped.
 */

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * ⚠ `fileURLToPath`, never `new URL(…).pathname` — `.pathname` percent-encodes,
 * and every repo under `~/Dev` has a deliberate SPACE in its directory name, so
 * `readdirSync` would fail `ENOENT` on a directory that plainly exists.
 * `portable.test.ts` carries the same warning; it cost real time once already.
 */
function cssFiles(dir: string = SRC): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...cssFiles(path));
    else if (entry.name.endsWith(".css")) out.push(path);
  }
  return out;
}

/**
 * Brace depth per line, ignoring comments and quoted strings — `content: "}"` is
 * legal and a naive counter reads it as a close.
 */
function unclosedBlocks(text: string): number[] {
  const opened: number[] = [];
  let line = 1;
  let inComment = false;
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") line++;
    if (inComment) {
      if (ch === "*" && text[i + 1] === "/") {
        inComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      inComment = true;
      i++;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{") opened.push(line);
    else if (ch === "}") opened.pop();
  }
  return opened;
}

test("⚠ the sweep is actually reading something", () => {
  // `portable.test.ts`'s guard, for the same reason: a sweep that silently reads
  // nothing PASSES, and reports every stylesheet balanced forever.
  const files = cssFiles();
  assert.ok(files.length >= 2, `only ${files.length} stylesheets found — the reader is broken`);
  assert.ok(
    files.some((f) => f.endsWith("tokens.css")) && files.some((f) => f.endsWith("fileChooser.css")),
    "the two known stylesheets were not both found",
  );
  assert.ok(
    files.every((f) => readFileSync(f, "utf8").includes("{")),
    "a stylesheet read as empty",
  );
});

test("⚠⚠ every CSS block is closed — an open one ADOPTS the rest of the bundle", () => {
  const offenders: string[] = [];
  for (const file of cssFiles()) {
    for (const line of unclosedBlocks(readFileSync(file, "utf8"))) {
      offenders.push(`${relative(SRC, file)}:${line}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `a block is never closed, so every rule bundled after this file becomes its ` +
      `descendant and matches nothing:\n  ${offenders.join("\n  ")}`,
  );
});

test("⚠ the counter is not fooled by braces inside comments or strings", () => {
  // A test that has never gone red proves nothing — so assert both directions on
  // fixtures rather than trusting the balanced repo to exercise this.
  assert.deepEqual(unclosedBlocks(".a { color: red; }"), []);
  assert.deepEqual(unclosedBlocks("/* { */ .a { color: red; }"), []);
  assert.deepEqual(unclosedBlocks('.a::after { content: "{"; }'), []);
  assert.deepEqual(unclosedBlocks(".a { color: red; "), [1], "an unclosed block was not caught");
  assert.deepEqual(unclosedBlocks("\n\n.filedlg-detail {"), [3], "wrong line reported");
});
