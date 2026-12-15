/**
 * The 0.6.5 accessibility re-walk — what it found, held so it cannot come back unseen.
 *
 * The walk itself is `tools/probes/a11y-065.steps.mjs` (keyboard only, axe-core in both themes) and
 * the focus decisions are `focusRescue.test.ts`. This file holds the rest with no DOM: the contrast
 * it measured (computed from the theme presets, the way `theme/themeContrast.test.ts` does), the
 * shapes that replace colour-only state, and the names and live regions it added — each read off
 * the construct that carries it, never off a line number.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { THEME_PRESETS } from "../theme/themes";
import { BANNER_TINT_PERCENT } from "./ScenarioEditBanner";
import { dayLook } from "./panels/ResourceCalendarSection";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

// ── contrast ──────────────────────────────────────────────────────────────────────────────────

const rgb = (hex: string) => {
  const c = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
};
const lum = ([r, g, b]: number[]) => {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** `color-mix(in srgb, top P%, under)` — per channel, in gamma-encoded sRGB, as the browser mixes it. */
const mix = (top: number[], under: number[], pct: number) => top.map((v, i) => Math.round((v * pct + under[i] * (100 - pct)) / 100));

test("⛔ the Editing-scenario banner's accent title reads at AA (4.5:1) on its tint, in the dark AND the light theme", () => {
  // axe measured 4.34:1 in the light theme at the 16% tint the banner shipped with (12px bold text
  // is not "large"). Computed here from the presets, so a tint or a token that breaks it fails.
  for (const preset of ["dark", "light"] as const) {
    const t = THEME_PRESETS[preset];
    const bg = mix(rgb(t.accent), rgb(t.bgPanel), BANNER_TINT_PERCENT);
    const title = ratio(rgb(t.accent), bg);
    const body = ratio(rgb(t.textDim), bg);
    assert.ok(title >= 4.5, `${preset}: the accent title on the banner reads ${title.toFixed(2)}:1`);
    assert.ok(body >= 4.5, `${preset}: the dim sentence on the banner reads ${body.toFixed(2)}:1`);
  }
});

test("⚠ the banner's tint is the constant the contrast above was computed for", () => {
  assert.match(read("ui/ScenarioEditBanner.tsx"), /background: `color-mix\(in srgb, var\(--accent\) \$\{BANNER_TINT_PERCENT\}%, var\(--bg-panel\)\)`/);
});

// ── not by colour alone ───────────────────────────────────────────────────────────────────────

test("⛔ a person's day off differs from a working day by SHAPE, not colour alone", () => {
  const on = dayLook(true);
  const off = dayLook(false);
  assert.notEqual(on.textDecoration, off.textDecoration, "struck through when off");
  assert.equal(off.textDecoration, "line-through");
  assert.match(String(off.border), /dashed/, "a dashed border when off");
  assert.match(String(on.border), /solid/, "a solid border when working");
});

test("⚠ the weekday buttons are drawn by dayLook and still say their state to a screen reader", () => {
  const src = read("ui/panels/ResourceCalendarSection.tsx");
  assert.match(src, /aria-pressed=\{workdays\.includes\(day\)\}/);
  assert.match(src, /style=\{\{ \.\.\.ghost, padding: "1px 3px", \.\.\.dayLook\(workdays\.includes\(day\)\) \}\}/);
});

// ── names ─────────────────────────────────────────────────────────────────────────────────────

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...tsxFiles(p));
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

test("⛔ every aria-modal surface in src/ carries a NAME — aria-label or aria-labelledby on the same element", () => {
  const unnamed: string[] = [];
  let seen = 0;
  for (const f of tsxFiles(SRC)) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/<div\b(?:[^>]|=>)*?aria-modal="true"(?:[^>]|=>)*>/gs)) {
      seen++;
      if (!/aria-label(?:ledby)?=/.test(m[0])) unnamed.push(`${relative(SRC, f)}: ${m[0].slice(0, 80).replace(/\s+/g, " ")}`);
    }
  }
  assert.ok(seen >= 12, `only ${seen} modal elements read — the reader is broken, not the tree clean`);
  assert.deepEqual(unnamed, []);
});

test("⛔ a task template's radio is named by the template alone — not by the Rename, Export… and Delete inside its label", () => {
  const src = read("ui/TaskTemplateDialogs.tsx");
  assert.match(src, /type="radio"\s+name="task-template"\s+aria-labelledby=\{`tt-name-\$\{c\.id\}`\}/);
  assert.match(src, /<span id=\{`tt-name-\$\{c\.id\}`\}[^>]*>\{c\.name\}<\/span>/, "the element it points at holds the name and nothing else");
});

test("⚠ the result panel (import and export reports) is a named region, and its ✕ is named in words", () => {
  const src = read("ui/ActionResult.tsx");
  assert.match(src, /role="region"\s*\n\s*aria-label=\{title\}/);
  assert.match(src, /aria-label=\{`Close \$\{title\}`\}/);
  assert.match(src, /<pre tabIndex=\{0\} role="region" aria-label=\{`Preview of \$\{value\.filename\}`\}/, "its scrolling preview is reachable by keyboard");
});

// ── live regions: there BEFORE they speak ─────────────────────────────────────────────────────

test("⛔ the dialog's error line is ONE polite live region, always mounted — not an error span swapped in", () => {
  const src = read("common/Dialog.tsx");
  assert.match(src, /<span data-dialog-error aria-live="polite" aria-atomic="true"[^>]*>\s*\{error \?\? ""\}\s*<\/span>/);
  assert.doesNotMatch(src, /\{error \? \(/, "a conditional swap is back: a region that arrives holding its text says nothing");
});

test("⚠ Compare's note and the task-template dialog's note are live regions that are always there", () => {
  assert.match(read("ui/ScenarioCompareView.tsx"), /<span data-compare-note role="status"[^>]*>\s*\{note\?\.text \?\? ""\}/);
  assert.match(read("ui/TaskTemplateDialogs.tsx"), /<span role="status" style=\{dim\}>\{note \?\? ""\}<\/span>/);
  assert.match(read("ui/panels/ResourceCalendarSection.tsx"), /<div role="alert"[^>]*>\s*\{error\}/);
});

test("⚠ the Editing-scenario banner is announced when it appears — a polite status, as the format painter's is", () => {
  assert.match(read("ui/ScenarioEditBanner.tsx"), /<div\s+role="status"\s+aria-live="polite"\s+data-scenario-edit-banner=/);
});

test("⚠ the result panel's arrival is said by an always-mounted polite line", () => {
  assert.match(read("ui/App.tsx"), /data-action-result-said role="status" aria-live="polite"[^>]*>\s*\{actionResult \? `\$\{actionResult\[0\]\} — shown below the schedule\.` : ""\}/);
});

// ── focus ─────────────────────────────────────────────────────────────────────────────────────

test("⛔ Compare scenarios gives focus back through useModalFocus ALONE — no second return that lands on the grid", () => {
  const src = read("ui/ScenarioCompareView.tsx");
  assert.match(src, /useModalFocus\(dialogRef, \{ open \}\);/);
  assert.match(src, /window\.addEventListener\("keydown", onKey\);\s*return \(\) => window\.removeEventListener\("keydown", onKey\);\s*\}, \[open, close\]\);/);
  assert.doesNotMatch(src, /querySelector<HTMLElement>\("\.grid-root"\)/, "a hand-rolled return to the grid is back");
});

test("⚠ Adopt's confirmation takes focus when it opens, onto a button that can be pressed", () => {
  const src = read("ui/ScenarioCompareView.tsx");
  assert.match(src, /if \(!adopting\) return;[\s\S]{0,200}\(buttons\.find\(\(b\) => !b\.disabled\) \?\? box\)\?\.focus\(\);\s*\}, \[adopting\]\);/);
});

// ── motion ────────────────────────────────────────────────────────────────────────────────────

test("⚠ asking the system for reduced motion stops every transition and animation", () => {
  const css = read("theme/tokens.css");
  const block = css.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/);
  assert.ok(block, "no reduced-motion block in tokens.css");
  assert.match(block[1], /transition-duration: 0s !important;/);
  assert.match(block[1], /animation-duration: 0s !important;/);
});
