import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { THEME_TOKENS } from "./themes";

/**
 * Every `var(--token)` must name a token that exists.
 *
 * ## ⚠⚠ A missing token is SILENT, and lands as the browser's default
 *
 * `var(--nope)` with no fallback resolves to nothing. On a `<div>` background
 * that is invisible; on a **form control** it means the browser paints its own
 * default — **white, with black text, in a dark panel**.
 *
 * ⚠ Found by driving: the Resources panel's kind `<select>` rendered white, and
 * the cause was `background: var(--bg)` — where the app defines `--bg-app`,
 * `--bg-panel` and `--bg-elev`, and no `--bg` at all. **16 uses.**
 *
 * ⚠⚠ The second one was worse to find and cost nothing to see: `--bg-hover`,
 * used by **12 hover rules in `tokens.css`**, was equally undefined — so twelve
 * hover states set their background to nothing and gave **no feedback at all**.
 * Nobody had reported it, because a hover that does nothing looks like a hover
 * that was never designed.
 *
 * ⚠ Neither is reachable by any other gate: CSS is not typechecked, the suite
 * has no DOM, and a missing custom property is not an error in any engine — it
 * is a defined behaviour that happens to look like a bug.
 *
 * ## ⚠ What counts as "defined"
 *
 * A token declared in any `.css` under `src/`, or set at runtime from
 * `THEME_TOKENS` — the theme applies those to the document element, so they are
 * real even where no stylesheet declares them. ⚠ Both sources are read, because
 * checking only the CSS would report every themed token as missing.
 *
 * ⚠ A `var(--x, fallback)` is ALLOWED to name an unknown token: that is what a
 * fallback is for, and `--danger, #c0392b` reads perfectly well.
 */

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

function files(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(tsx?|css)$/.test(e.name) && !e.name.includes(".test.")) out.push(p);
  }
  return out;
}

/**
 * Comment bodies replaced by spaces, so a scan reads CODE and not PROSE.
 *
 * ⚠⚠ **This guard fired on a DOCBLOCK three times on 2026-08-31** — twice on a
 * comment explaining a deleted token, the second time on the example written to
 * explain the first failure. `bundle-audit.mjs`'s own header states the cost:
 * *"gate on things that are BOUNDED AND MEANINGFUL, and never on loose prose. A
 * guard that fires on rewording gets switched off, and then it guards nothing."*
 *
 * ⛔⛔ **AND THE DANGEROUS DIRECTION IS THE OTHER ONE.** `defined()` below scans
 * for `--name:` declarations. A token name written inside a block comment would
 * therefore DEFINE it, and a genuine orphan pointing at that name would go
 * unreported — a guard silently weakened by a comment. That is the reason this
 * blanks comments on BOTH sides rather than only where it was inconvenient.
 *
 * ⚠ **Spaces, not deletion**, so every offset and line number is unchanged and
 * the failure message still points at the right line.
 *
 * ⚠ `//` is a comment in TS and NOT in CSS — a CSS `url(https://…)` would be
 * eaten by a naive pass. It also walks strings, because `"// not a comment"` is
 * a string in TS and blanking from there would swallow real code.
 */
function codeOnly(text: string, isCss: boolean): string {
  const out = text.split("");
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === "\\") i++;
        i++;
      }
      i++;
      continue;
    }
    if (c === "/" && n === "*") {
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < text.length) { out[i] = " "; out[i + 1] = " "; i += 2; }
      continue;
    }
    if (!isCss && c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") { out[i] = " "; i++; }
      continue;
    }
    i++;
  }
  return out.join("");
}

const read = (f: string) => codeOnly(readFileSync(f, "utf8"), f.endsWith(".css"));

function defined(): Set<string> {
  const names = new Set(THEME_TOKENS.map((t) => t.cssVar));
  for (const f of files(SRC)) {
    if (!f.endsWith(".css")) continue;
    for (const m of read(f).matchAll(/^\s*(--[a-zA-Z0-9-]+)\s*:/gm)) names.add(m[1]);
  }
  return names;
}

/** `var(--x)` with NO fallback — `var(--x, red)` is deliberate and allowed. */
const USE = /var\(\s*(--[a-zA-Z0-9-]+)\s*\)/g;

test("⚠ the sweep is reading both sides", () => {
  const names = defined();
  assert.ok(names.size >= 20, `only ${names.size} tokens found — tokens.css is not being read`);
  assert.ok(names.has("--bg-app") && names.has("--text"), "the core tokens are missing");
  const used = files(SRC).flatMap((f) => [...read(f).matchAll(USE)]);
  assert.ok(used.length >= 100, `only ${used.length} var() uses found — the reader is broken`);
});

test("⚠⚠ no var() names a token that does not exist", () => {
  const names = defined();
  const orphans: string[] = [];
  for (const f of files(SRC)) {
    const text = read(f);
    for (const m of text.matchAll(USE)) {
      if (names.has(m[1])) continue;
      orphans.push(`${m[1]} at ${relative(SRC, f)}:${text.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(
    orphans,
    [],
    "these resolve to NOTHING — a form control falls back to browser white, and a " +
      "hover rule stops giving feedback:\n  " + orphans.join("\n  "),
  );
});

test("⚠ a var() WITH a fallback may name anything, and is not reported", () => {
  // Guarding the guard: `var(--danger, #c0392b)` is a legitimate pattern in this
  // codebase and must not be dragged in by a regex that ignores the comma.
  assert.deepEqual([...'color: var(--nope, #c0392b)'.matchAll(USE)].map((m) => m[1]), []);
  assert.deepEqual([...'color: var(--text)'.matchAll(USE)].map((m) => m[1]), ["--text"]);
});
