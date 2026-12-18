import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { THEME_PRESETS, applyTheme, contrastColor, rgbTriplet, warningColor, type ThemePreset } from "./themes";
import { flattenFill } from "../model/barFill";

/**
 * Every preset has to be READABLE, and its washes have to be VISIBLE.
 *
 * ## ⚠⚠ Why this exists: the light theme had never been looked at
 *
 * Every defect found up to 2026-08-13 was found in the DARK theme, and two
 * whole classes of bug are invisible from there:
 *
 * 1. **A hardcoded white wash.** `rgba(255,255,255,0.035)` says "nothing
 *    happens here" on a dark background and says nothing at all on a light one.
 *    Driven and measured: the light theme's weekend cells composited to
 *    `rgb(240,242,246)` against a working day's `rgb(239,242,246)` — **one
 *    level of one channel**, where the dark theme differs by eight. §6.2's
 *    non-working shading and the Gantt's selected-row band were both gone.
 * 2. **A hardcoded foreground on a filled chip.** `#fff` on the calendar's
 *    critical spans reads at 4.83:1 on light's `#d92d20` and **3.03:1** on
 *    dark's `#ff5c5c`. The same literal is right in one theme and wrong in the
 *    other, so no single hardcoded value could have been correct.
 *
 * ⚠ Neither is reachable by any other gate, and that is the point: `tsc` and
 * `vite build` do not typecheck CSS, `cssTokens.test.ts` only asks whether a
 * token EXISTS, and the suite has no DOM. A token can be defined, spelled
 * correctly, and still paint white on white.
 *
 * ⚠ This asserts on the PRESETS rather than on rendered pixels, because the
 * suite cannot render. What it can do is hold the palette to the contract the
 * call sites now depend on — so a future preset (or an edit to an existing one)
 * that breaks readability arrives here as a failure rather than on a screen.
 *
 * ## ⚠⚠ The "custom" preset is DELIBERATELY out of scope — decided 2026-08-13
 *
 * A custom theme stores whatever colours the user picked, so every assertion
 * here is reachably false: choose a `text` close to `bgApp` and the wash goes
 * invisible again, which is precisely the defect above.
 *
 * **The owner's call was to leave it.** A custom theme is the user's own doing,
 * and if their text is that close to their background then unreadable TEXT is
 * the bigger problem and it is one they can see. Guarding it would mean either
 * warning about a combination somebody chose on purpose, or silently overriding
 * it — and the third option, deriving the wash from mid-grey instead of from
 * `--text`, was rejected for hiding a theme the user should see is broken.
 *
 * ⚠ Written down because the gap is obvious enough to be "fixed" by the next
 * reader who notices it. It is not an oversight; do not close it without asking.
 */

const PRESETS = Object.keys(THEME_PRESETS) as ThemePreset[];

function channels(hex: string): [number, number, number] {
  const c = hex.replace("#", "");
  const full = c.length === 3 ? [...c].map((ch) => ch + ch).join("") : c;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

/** Deliberately a SECOND implementation of the luminance in `themes.ts`: a
 *  guard that shares its subject's arithmetic cannot catch that arithmetic. */
function luminance(hex: string): number {
  const lin = channels(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `fg` at `alpha` over an opaque `bg`, as the compositor would do it. */
function over(fg: string, alpha: number, bg: string): [number, number, number] {
  const f = channels(fg);
  const b = channels(bg);
  return [0, 1, 2].map((i) => f[i] * alpha + b[i] * (1 - alpha)) as [number, number, number];
}

test("⚠ body text is readable on every surface of every preset", () => {
  const bad: string[] = [];
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    for (const surface of ["bgApp", "bgPanel", "bgElev"] as const) {
      const ratio = contrast(p.text, p[surface]);
      if (ratio < 4.5) bad.push(`${name}.text on ${name}.${surface} = ${ratio.toFixed(2)}:1`);
    }
  }
  assert.deepEqual(bad, [], `below 4.5:1 (WCAG AA for body text):\n  ${bad.join("\n  ")}`);
});

test("⚠ dim text still clears the large-text bar on every preset", () => {
  // --text-dim is used at 11px in places, but it is deliberately quieter than
  // --text; holding it to 4.5 would force it to stop being dim. 3:1 is the bar
  // it must not fall under, and both presets clear it comfortably today.
  const bad: string[] = [];
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    const ratio = contrast(p.textDim, p.bgPanel);
    if (ratio < 3) bad.push(`${name}.textDim on ${name}.bgPanel = ${ratio.toFixed(2)}:1`);
  }
  assert.deepEqual(bad, [], bad.join("\n  "));
});

test("⚠⚠ the derived foreground is readable on the fill it is derived from", () => {
  // This is the invariant `#fff` broke: white passes on light's danger and
  // fails on dark's. `contrastColor` picks per preset, so both must clear AA.
  const bad: string[] = [];
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    for (const fill of ["accent", "danger"] as const) {
      const ratio = contrast(contrastColor(p[fill]), p[fill]);
      if (ratio < 4.5) bad.push(`${name}: --${fill}-fg on --${fill} = ${ratio.toFixed(2)}:1`);
    }
  }
  assert.deepEqual(bad, [], `a filled chip's label is unreadable:\n  ${bad.join("\n  ")}`);
});

test("⚠⚠ a hardcoded #fff would FAIL this, which is why the token is derived", () => {
  // Guarding the guard: if the assertion above cannot tell `#fff` from a
  // derived foreground, it is not testing anything. Dark's danger is the case
  // that was actually shipping wrong.
  assert.ok(contrast("#ffffff", THEME_PRESETS.dark.danger) < 4.5);
  assert.ok(contrast(contrastColor(THEME_PRESETS.dark.danger), THEME_PRESETS.dark.danger) >= 4.5);
});

test("⚠⚠ the wash is VISIBLE on every preset, not just the dark ones", () => {
  // The defect this file was written for. A wash derived from --text moves the
  // background AWAY from itself in every theme; a hardcoded white moves it by
  // nothing on a light one.
  const WEAKEST_ALPHA = 0.035; // §6.2's non-working shading, the fainter of the two
  const bad: string[] = [];
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    const washed = over(p.text, WEAKEST_ALPHA, p.bgApp);
    const base = channels(p.bgApp);
    const delta = Math.max(...[0, 1, 2].map((i) => Math.abs(washed[i] - base[i])));
    if (delta < 5) bad.push(`${name}: the wash moves the background by ${delta.toFixed(1)} levels`);
  }
  assert.deepEqual(
    bad,
    [],
    `a wash nobody can see is a feature that is not there:\n  ${bad.join("\n  ")}`,
  );
});

test("⚠⚠ a hardcoded WHITE wash would FAIL this on the light preset", () => {
  // Guarding the guard, with the exact value that shipped. Measured in the
  // running app: 1 level, against 8 for the same code in the dark theme.
  const light = THEME_PRESETS.light;
  const white = over("#ffffff", 0.035, light.bgApp);
  const base = channels(light.bgApp);
  const whiteDelta = Math.max(...[0, 1, 2].map((i) => Math.abs(white[i] - base[i])));
  assert.ok(whiteDelta < 5, `a white wash moved light's background by ${whiteDelta} — expected ~1`);

  const derived = over(light.text, 0.035, light.bgApp);
  const derivedDelta = Math.max(...[0, 1, 2].map((i) => Math.abs(derived[i] - base[i])));
  assert.ok(derivedDelta >= 5, `the derived wash only moved it by ${derivedDelta}`);
});

/**
 * §6.2's `inside` bar label sits ON the bar, so its colour has to come from the
 * bar's own fill — the other three slots sit on the programme background and
 * correctly use `--text-dim`.
 *
 * ⚠⚠ Driven and measured 2026-08-13, BEFORE the fix: `--text-dim` over the
 * default fills read **1.05:1 on dark's accent and 1.15:1 on dark's danger**,
 * 1.66 and 1.26 in light. The label rendered — turning the slot on changed 446
 * canvas pixels — and could not be read in any theme.
 *
 * ⚠ The composition under test is `contrastColor(flattenFill(fill))`, which is
 * what the Gantt now draws with, and it is asserted over RICH fills too: a §3.5
 * rule or a §12.7 template can put a gradient or a hatch under that text, and
 * `flattenFill` is the "one colour that stands in for a fill" the renderer
 * already uses elsewhere. A solid-only test would pass while a gradient bar
 * stayed unreadable.
 */
test("default preset accent uses Sequence Green", () => {
  for (const name of ["dark", "oled"] as const) {
    assert.equal(THEME_PRESETS[name].accent, "#22c55e");
    assert.equal(THEME_PRESETS[name].selection, "#22c55e");
    assert.equal(THEME_PRESETS[name].grip, "#22c55e");
  }
  assert.equal(THEME_PRESETS.light.accent, "#157a3a");
  assert.equal(THEME_PRESETS.light.selection, "#157a3a");
  assert.equal(THEME_PRESETS.light.grip, "#157a3a");
});

test("⚠⚠ an inside bar label is readable on the fill it is drawn over", () => {
  const bad: string[] = [];
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    const fills: { label: string; fill: Parameters<typeof flattenFill>[0] }[] = [
      { label: "accent (default task bar)", fill: p.accent },
      { label: "danger (default critical bar)", fill: p.danger },
      { label: "gradient", fill: { kind: "gradient", from: p.accent, to: "#0d6e32", angleDeg: 0 } },
      { label: "hatch", fill: { kind: "pattern", style: "crosshatch", color: "#333333", spacing: 5, weight: 1 } },
    ];
    for (const { label, fill } of fills) {
      const under = flattenFill(fill);
      const ratio = contrast(contrastColor(under), under);
      if (ratio < 4.5) bad.push(`${name}: inside label on ${label} (${under}) = ${ratio.toFixed(2)}:1`);
    }
  }
  assert.deepEqual(bad, [], `an unreadable label on a bar:\n  ${bad.join("\n  ")}`);
});

test("⚠⚠ --text-dim would FAIL that, which is the defect the slot shipped with", () => {
  // Guarding the guard with the measured values. If this ever passes, the
  // presets have changed enough that the test above is no longer proving
  // anything about the case that was actually broken.
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    assert.ok(
      contrast(p.textDim, p.danger) < 4.5,
      `${name}: --text-dim on --danger is ${contrast(p.textDim, p.danger).toFixed(2)}:1`,
    );
  }
});

/**
 * ⚠⚠ `--warning` — the look-ahead's constraint flags ("Waiting on Excavate to finish"), the
 * notifications and permissions notes, the grid's warning marks. Eleven call sites paint TEXT with
 * `var(--warning, #f5b301)` and NO theme ever defined the token, so every preset got the amber
 * fallback: 9:1 on dark, **1.85:1 on light's white panel** — the look-ahead's whole point unreadable
 * in the light theme (found driving the 0.6.4 sweep, 2026-10-06). It is derived from the panel
 * surface now, as `--accent-fg` is from the accent.
 */
test("⚠⚠ the warning colour is readable as TEXT on every surface of every preset", () => {
  const bad: string[] = [];
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    const warn = warningColor(p.bgPanel);
    for (const surface of ["bgApp", "bgPanel", "bgElev"] as const) {
      const ratio = contrast(warn, p[surface]);
      if (ratio < 4.5) bad.push(`${name}: --warning ${warn} on ${surface} = ${ratio.toFixed(2)}:1`);
    }
  }
  assert.deepEqual(bad, [], `warning text is unreadable:\n  ${bad.join("\n  ")}`);
  // Guarding the guard: the fallback every preset used to get FAILS on light, and stays on dark.
  assert.ok(contrast("#f5b301", THEME_PRESETS.light.bgPanel) < 4.5);
  assert.equal(warningColor(THEME_PRESETS.dark.bgPanel), "#f5b301", "dark keeps the amber it always had");
});

test("⚠⚠ applyTheme SETS --warning — the token the call sites read", () => {
  const set = new Map<string, string>();
  const g = globalThis as unknown as { document?: unknown };
  const had = g.document;
  g.document = { documentElement: { style: { setProperty: (k: string, v: string) => set.set(k, v) } } };
  try {
    applyTheme(THEME_PRESETS.light);
    assert.equal(set.get("--warning"), warningColor(THEME_PRESETS.light.bgPanel));
    applyTheme(THEME_PRESETS.dark);
    assert.equal(set.get("--warning"), warningColor(THEME_PRESETS.dark.bgPanel));
  } finally {
    g.document = had;
  }
});

test("rgbTriplet feeds rgba() the form it needs", () => {
  assert.equal(rgbTriplet("#ffffff"), "255, 255, 255");
  assert.equal(rgbTriplet("#1b1f27"), "27, 31, 39");
  assert.equal(rgbTriplet("#fff"), "255, 255, 255"); // shorthand
  assert.equal(rgbTriplet("nonsense"), "255, 255, 255"); // never emits broken CSS
});

/**
 * ⚠ The regression guard proper. The fix above is only as durable as the next
 * person's habit, and `rgba(255,255,255,0.035)` is the natural thing to type
 * while looking at a dark screen.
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
 * The same text with every comment blanked to spaces — offsets preserved, so a
 * reported line number still points at the real line.
 *
 * ⚠⚠ This is not defensive tidiness. Written without it, the guard below FAILED
 * ON THIS FILE'S OWN PROSE and on `themes.ts`'s, both of which quote the literal
 * they exist to forbid. That is the oldest recorded mistake in this repo's
 * handoff — a sweep matching the words that describe it — and it arrives fresh
 * every time somebody writes a new one. Strings are tracked too, so a `//`
 * inside a URL is not mistaken for a comment.
 */
function withoutComments(text: string): string {
  const out = [...text];
  let block = false;
  let line = false;
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (block) {
      if (ch === "*" && next === "/") { out[i] = out[i + 1] = " "; block = false; i++; }
      else if (ch !== "\n") out[i] = " ";
      continue;
    }
    if (line) {
      if (ch === "\n") line = false;
      else out[i] = " ";
      continue;
    }
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && next === "*") { out[i] = out[i + 1] = " "; block = true; i++; }
    else if (ch === "/" && next === "/") { out[i] = out[i + 1] = " "; line = true; i++; }
    else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
  }
  return out.join("");
}

test("⚠ the comment blanker keeps offsets and is not fooled by a string", () => {
  // Guarding the guard, again: a blanker that shifts offsets reports the wrong
  // line, and one that treats "https://x" as a comment blinds the sweep.
  const src = 'a /* rgba(255,255,255,0.1) */ b';
  assert.equal(withoutComments(src).length, src.length);
  assert.ok(!withoutComments(src).includes("rgba"));
  assert.ok(withoutComments('const u = "https://x"; // note').includes("https://x"));
  assert.ok(!withoutComments('const u = "https://x"; // note').includes("note"));
  assert.ok(withoutComments("// c\nreal").includes("real"));
});

test("⚠⚠ nothing paints a hardcoded near-transparent WHITE wash", () => {
  // ⚠ Deliberately only near-transparent whites: an OPAQUE white is a legitimate
  // colour (the output preview's paper is white in both themes, on purpose) and
  // a black scrim (`rgba(0,0,0,0.45)` behind a modal) darkens correctly either
  // way. It is the faint white — the one that means "wash" — that is a bug.
  const WASH = /rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.\d+\s*\)/g;
  const found: string[] = [];
  for (const f of files(SRC)) {
    const text = withoutComments(readFileSync(f, "utf8"));
    for (const m of text.matchAll(WASH)) {
      const alpha = Number(m[0].split(",")[3].replace(")", ""));
      if (alpha > 0.25) continue; // a heavy white is a highlight, not a wash
      found.push(`${m[0]} at ${relative(SRC, f)}:${text.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(
    found,
    [],
    "this is invisible in the light theme — use rgba(var(--wash-rgb), α):\n  " + found.join("\n  "),
  );
});

/**
 * ⚠⚠⚠ **THE PAIR THIS FILE NEVER CHECKED: a FILL colour used as a TEXT colour.**
 *
 * Added 2026-09-19, after `danger` was measured at **4.04:1** on light's `bgElev` while
 * every test above passed. The gap is precise, and it is the kind worth naming:
 *
 *   - `body text is readable on every surface` checks **`text`**, and only `text`.
 *   - `the derived foreground is readable on the fill it is derived from` checks
 *     `accent` and `danger` — but as **FILLS**, asking whether `--danger-fg` is legible
 *     ON `--danger`.
 *
 * Nobody had asked whether `--danger` is legible **on a surface**, which is what
 * `.error`, `.tool.danger` and `.hint.warn` actually do. Both existing tests were
 * correct and both were green; the pair simply did not exist. ▶ **A token's role is not
 * a property of the token — it is a property of how the stylesheet uses it**, and this
 * palette uses `danger` both ways.
 *
 * ⚠⚠ **It reads `tokens.css` rather than hardcoding which tokens are text.** A list
 * would be right today and wrong the first time somebody writes
 * `color: var(--accent)` — which is exactly how this defect arrived. Following the
 * stylesheet means the gate tightens by itself: `accent` is NOT painted as text here
 * today (0 rules, so 1.4.11's 3:1 is its bar), and the day one rule does, this test
 * starts holding it to 4.5:1 without anyone remembering to.
 *
 * ⚠ Comments are blanked first with the same `withoutComments` the sweep below uses, so
 * a `color: var(--danger)` sitting in prose cannot enrol a token.
 */
test("⚠⚠ any token painted as TEXT is readable on every surface — read from tokens.css", () => {
  const css = withoutComments(readFileSync(join(SRC, "theme", "tokens.css"), "utf8"));
  assert.ok(css.length > 1000, "tokens.css read as nothing — every assertion below would be vacuous");

  /** CSS variable → the `ThemeColors` key it is written from, for the tokens that vary. */
  const NAMED = { "--accent": "accent", "--danger": "danger", "--text": "text", "--text-dim": "textDim" } as const;
  const painted = (Object.keys(NAMED) as (keyof typeof NAMED)[]).filter((v) =>
    new RegExp(String.raw`(^|[;{])\s*color\s*:\s*var\(${v}\)`, "m").test(css),
  );

  /**
   * ⚠⚠ ANTI-VACUITY, and not a formality: if this regex ever stopped matching, the
   * filter would empty and the sweep would pass having compared NOTHING — the failure
   * mode `CLAUDE.md` calls indistinguishable from a real pass. `--danger` is the case
   * that motivated the test, so its presence is the floor.
   */
  assert.ok(
    painted.includes("--danger"),
    `no token matched as a text colour (found ${JSON.stringify(painted)}). Either the stylesheet ` +
      `genuinely stopped painting text with a theme token — in which case delete this test on ` +
      `purpose — or the pattern no longer matches and this whole sweep is passing over an empty set.`,
  );

  const bad: string[] = [];
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    for (const v of painted)
      for (const surface of ["bgApp", "bgPanel", "bgElev"] as const) {
        /* ⚠ --text-dim keeps its own 3:1 bar, decided above and deliberately not 4.5. */
        const bar = v === "--text-dim" ? 3 : 4.5;
        const ratio = contrast(p[NAMED[v]], p[surface]);
        if (ratio < bar) bad.push(`${name}: ${v} as TEXT on ${surface} = ${ratio.toFixed(2)}:1 (needs ${bar})`);
      }
  }
  assert.deepEqual(
    bad,
    [],
    `A token used as a TEXT colour is held to WCAG AA, not to the 3:1 that would apply if it only ` +
      `filled shapes. Darken it at constant hue until it clears bgElev, which is the binding ` +
      `surface — a dark foreground loses contrast as its background darkens, so the white panel ` +
      `is the easiest of the three and passing there proves nothing:\n  ${bad.join("\n  ")}`,
  );
});

/**
 * ⚠⚠⚠ **A RECORDED FAILURE, HELD AT ITS MEASURED VALUE — NOT AN AMNESTY.**
 *
 * `--border` is a non-text UI boundary, and WCAG 1.4.11 asks **3:1** where a border is the
 * only thing identifying a control. **It reaches 1.21–1.51 across all three presets and
 * every surface** — measured 2026-09-19, below the bar everywhere, in a shipping product.
 *
 * ▶ Raising it is a **visible redesign of every panel edge in the app**, and it needs a
 * decision this session cannot make: which borders are STRUCTURAL and which are
 * DECORATIVE. Decorative ones are exempt from 1.4.11, and most of these are — a panel
 * divider is not what identifies a control. **That work is not this commit's.**
 *
 * ⚠⚠ **So the band asserts the CURRENT value, and moving it in EITHER direction fails.**
 * Written as a range on the measured figures rather than `< 3`, because a `< 3` assertion
 * would go on passing while somebody made the contrast WORSE — and a token already under
 * the bar is exactly where a silent regression is least likely to be noticed by eye.
 * Improving it is meant to be a deliberate edit to these two numbers, with the structural
 * -versus-decorative ruling made and written down.
 *
 * ## ⚠ Why Sequence is getting this now, and why the numbers are its own
 *
 * Redline `3064ed9f` added this pin, and Draft carries it; Sequence
 * had no equivalent, so its border could have moved in either direction with nothing to
 * say so. ⚠⚠ **The band is the SAME (1.15–1.60) because the measurement happens to be the
 * same (1.21–1.51) — not because the number was copied.** Sequence's palettes are its own
 * (`dark`, `light`, `oled`, where Redline's third is different), and this was re-measured
 * in this tree rather than inherited. **If they ever diverge, the measurement wins.**
 *
 * ⚠ The `custom` preset stays out of scope, for the reason this file's header already
 * gives: a user's own colours make every assertion here reachably false, and that was the
 * owner's call on 2026-08-13. `PRESETS` is `THEME_PRESETS`, which never includes it.
 */
test("⚠⚠ RECORDED: `border` misses WCAG 1.4.11's 3:1 in every preset — pinned, not forgiven", () => {
  const SURFACES = ["bgApp", "bgPanel", "bgElev"] as const;
  const measured: Record<string, number> = {};
  for (const name of PRESETS)
    for (const surface of SURFACES)
      measured[`${name}.${surface}`] = Number(
        contrast(THEME_PRESETS[name].border, THEME_PRESETS[name][surface]).toFixed(2),
      );

  /**
   * ⚠⚠ ANTI-VACUITY, and it is the same one the sweeps above carry: a loop over an empty
   * set passes for ever, and a preset losing its `border` token would empty it silently.
   * Assert the POPULATION before asserting anything about its contents.
   */
  assert.equal(
    Object.keys(measured).length,
    12,
    `4 presets × 3 surfaces — got ${Object.keys(measured).length}. A preset appeared or ` +
      "vanished, and the band below is no longer measuring what it was written against.",
  );
  assert.ok(
    Object.values(measured).every((r) => Number.isFinite(r) && r >= 1),
    "a ratio came back as NaN or below 1 — the border token is missing and `contrast` is " +
      "being handed undefined, which no range check would catch",
  );

  for (const [where, r] of Object.entries(measured)) {
    assert.ok(
      r >= 1.15 && r <= 1.6,
      `border contrast at ${where} is ${r}:1, outside the RECORDED band 1.15–1.60.\n` +
        `  If you RAISED it: good — but say which borders are structural and which are ` +
        `decorative, and move this band deliberately rather than to whatever it now measures.\n` +
        `  If you LOWERED it: that is a regression on a value already below WCAG 1.4.11's 3:1.`,
    );
  }
});
