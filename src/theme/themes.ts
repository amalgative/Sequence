// FORKED from Redline (src/theme/themes.ts) on 2026-07-27.
// Sequence owns this copy and may diverge freely — that is the decision,
// not a lapse. The path is kept identical to the editor's so a shared
// package stays extractable if it is ever worth doing, which is a maybe,
// not a plan. Record divergence in ../../../SHARED_UI.md so the seam
// stays honest.

/**
 * Theme engine. A theme is a small set of color tokens applied at runtime as CSS
 * custom properties on :root (which tokens.css and the dockview var bindings both
 * read). Presets ship built-in; "custom" stores user-edited colors in settings.
 */
export interface ThemeColors {
  bgApp: string;
  bgPanel: string;
  bgElev: string;
  border: string;
  text: string;
  textDim: string;
  accent: string;
  selection: string;
  grip: string;
  danger: string;
}

export type ThemePreset = "dark" | "light" | "studio" | "oled";

export const THEME_PRESETS: Record<ThemePreset, ThemeColors> = {
  dark: {
    bgApp: "#0f1013",
    bgPanel: "#16181d",
    bgElev: "#1c1f26",
    border: "#2a2e37",
    text: "#e6e8ec",
    textDim: "#9aa0ab",
    accent: "#22c55e",
    selection: "#22c55e",
    grip: "#22c55e",
    danger: "#ff5c5c",
  },
  /**
   * ⚠⚠ **`danger` and `accent` here are DARKER than the obvious iOS red/blue, and they
   * are held there by `themeContrast.test.ts`.**
   *
   * **`danger` was a REAL DEFECT.** `#d92d20` reached only **4.04:1** against `bgElev`,
   * under WCAG AA's 4.5:1 — and three rules paint normal-size TEXT with it: `.error`,
   * `.tool.danger` and `.hint.warn`. Error messages were the least readable text in the
   * light theme. `#c92a1e` clears it at 4.58:1.
   *
   * ⚠ Sequence Green (`#22c55e`, 142° hue / 71% sat) is darkened in value to
   * `#157a3a` for Light so `--accent` clears WCAG AA `4.5:1` on `bgElev` (`4.53:1`,
   * `5.42:1` on `bgPanel`, `4.78:1` on `bgApp`) — required because `tokens.css` paints
   * link text (`:where(a[href])`) with `color: var(--accent)` — and its derived
   * `--accent-fg` (`#f5f7fa`) clears at `5.05:1`.
   *
   * ⚠ **Why the existing test did not catch it:** it checks `accent`/`danger` as FILLS
   * — whether the DERIVED foreground is readable ON them — and `text`/`textDim` on the
   * surfaces. The pair it never had was a fill colour used as a TEXT colour on a
   * surface, which is exactly this. The new case at the foot of that file reads
   * `tokens.css` and holds to 4.5:1 whichever tokens are actually painted as text, so
   * it follows the stylesheet instead of a hardcoded list.
   *
   * ⚠ Hue and saturation preserved; only value moved.
   */
  light: {
    bgApp: "#eef1f5",
    bgPanel: "#ffffff",
    bgElev: "#e7ebf1",
    border: "#ccd3dd",
    text: "#1b1f27",
    textDim: "#5b636f",
    accent: "#157a3a",
    selection: "#157a3a",
    grip: "#157a3a",
    danger: "#c92a1e",
  },
  studio: {
    bgApp: "#f4f1ea",
    bgPanel: "#fcfbf7",
    bgElev: "#eae5da",
    border: "#d3ccc0",
    text: "#1f1d1a",
    textDim: "#5d584f",
    accent: "#147236",
    selection: "#147236",
    grip: "#147236",
    danger: "#b8281c",
  },
  oled: {
    bgApp: "#000000",
    bgPanel: "#000000",
    bgElev: "#131417",
    border: "#26282e",
    text: "#e6e8ec",
    textDim: "#8b909a",
    accent: "#22c55e",
    selection: "#22c55e",
    grip: "#22c55e",
    danger: "#ff5c5c",
  },
};

/** Interface size presets (chrome scale multiplier; the PDF canvas is separate). */
export const UI_SCALES: { value: string; label: string; scale: number }[] = [
  { value: "0.9", label: "Compact", scale: 0.9 },
  { value: "1", label: "Normal", scale: 1 },
  { value: "1.15", label: "Large", scale: 1.15 },
  { value: "1.3", label: "Extra large", scale: 1.3 },
];

/** Ordered token → CSS variable map (drives both apply and the settings editor). */
export const THEME_TOKENS: { key: keyof ThemeColors; cssVar: string; label: string }[] = [
  { key: "bgApp", cssVar: "--bg-app", label: "App background" },
  { key: "bgPanel", cssVar: "--bg-panel", label: "Panel" },
  { key: "bgElev", cssVar: "--bg-elev", label: "Elevated / controls" },
  { key: "border", cssVar: "--border", label: "Borders" },
  { key: "text", cssVar: "--text", label: "Text" },
  { key: "textDim", cssVar: "--text-dim", label: "Dim text" },
  { key: "accent", cssVar: "--accent", label: "Accent" },
  { key: "selection", cssVar: "--selection", label: "Selected item" },
  { key: "grip", cssVar: "--grip", label: "Grab point outline" },
  { key: "danger", cssVar: "--danger", label: "Danger" },
];

export interface ThemeSettingsLike {
  preset: ThemePreset | "custom";
  colors: ThemeColors;
}

/** The effective colors: a preset's palette, or the stored custom colors. */
export function resolveTheme(theme: ThemeSettingsLike): ThemeColors {
  return theme.preset === "custom" ? theme.colors : THEME_PRESETS[theme.preset];
}

function relLuminance(hex: string): number {
  const c = hex.replace("#", "");
  if (c.length < 6) return 0;
  const lin = [0, 2, 4].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/** Best-contrast foreground (near-black or near-white) for text on `bg`. */
export function contrastColor(bg: string): string {
  const l = relLuminance(bg);
  const onWhite = (1 + 0.05) / (l + 0.05);
  const onBlack = (l + 0.05) / 0.05;
  return onBlack >= onWhite ? "#0a0a0a" : "#f5f7fa";
}

/**
 * The warning colour for TEXT on `bg` — `--warning`, set by `applyTheme`.
 *
 * ⚠⚠ The token was read at eleven call sites (`var(--warning, #f5b301)` — the look-ahead's
 * constraint flags among them) and defined by NO theme, so every preset got the amber fallback:
 * fine on dark, 1.85:1 on light's white panel (found driving the 0.6.4 sweep, 2026-10-06). Amber
 * cannot be bright and readable on white at once, so a light surface gets a dark amber (5.7:1 on
 * white, 4.7:1 on light's elevated grey) and a dark one keeps the amber it always had.
 */
export function warningColor(bg: string): string {
  return contrastColor(bg) === "#0a0a0a" ? "#8f5b00" : "#f5b301";
}

/**
 * The "all is well" green for TEXT on `bg` — `--ok`, set by `applyTheme` (0.6.6 accessibility walk).
 *
 * ⚠⚠ The same story as `--warning`, one colour over: read as `var(--ok, #3aa76d)` and defined by no
 * theme, so every preset got the bright green — 5.9:1 on dark, **3.0:1 on light's white** and 2.7:1 on
 * its grey, where 0.6.6's status bar says "All changes sent" in it. A light surface gets a dark green
 * (6.1:1 on white, 5.1:1 on the elevated grey); a dark one keeps the green it had.
 */
export function okColor(bg: string): string {
  return contrastColor(bg) === "#0a0a0a" ? "#18703f" : "#3aa76d";
}

/**
 * `"r, g, b"` for a hex colour — the form `rgba(var(--wash-rgb), 0.035)` needs.
 *
 * A triplet rather than a finished colour because the two wash sites use
 * DIFFERENT alphas (§6.2's non-working shading at 0.035, the selected row at
 * 0.05) and a `var()` cannot have an alpha applied to it after the fact.
 */
export function rgbTriplet(hex: string): string {
  const c = hex.replace("#", "");
  const full = c.length === 3 ? [...c].map((ch) => ch + ch).join("") : c;
  // ⚠ Length alone is not enough: "nonsense" is eight characters and parses to
  // `NaN, NaN, 14`, which reaches the page as a broken `rgba()` and paints
  // nothing. A custom theme stores free text, so this input is reachable.
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return "255, 255, 255";
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).join(", ");
}

/** Apply theme colors as CSS variables on :root (live). */
export function applyTheme(colors: ThemeColors): void {
  const root = document.documentElement;
  for (const { key, cssVar } of THEME_TOKENS) root.style.setProperty(cssVar, colors[key]);
  // Foreground used on accent-filled controls (auto-contrasting).
  root.style.setProperty("--accent-fg", contrastColor(colors.accent));
  // ⚠ The SAME question for danger-filled controls, and the answer differs by
  // preset: white reads on light's #d92d20 (4.83:1) and fails on dark's #ff5c5c
  // (3.03:1). Hardcoding `#fff` at the call site got the dark theme wrong —
  // found by driving the calendar. Derive it the way accent already is.
  root.style.setProperty("--danger-fg", contrastColor(colors.danger));
  // Warning TEXT, readable on the panels it is painted on — see `warningColor`.
  root.style.setProperty("--warning", warningColor(colors.bgPanel));
  // …and the "all is well" green, the same way — see `okColor`.
  root.style.setProperty("--ok", okColor(colors.bgPanel));
  /**
   * ⚠⚠ The wash used to say "nothing happens here" — weekends in the Gantt and
   * the calendar, and the selected row band.
   *
   * It was `rgba(255,255,255,0.035)` at every site, which is a wash on a DARK
   * background and nothing at all on a light one: measured on 2026-08-13, light
   * weekend vs weekday differed by **1 level in one channel** (rgb(240,242,246)
   * against rgb(239,242,246)) where dark differs by 8. Weekends and the row
   * selection were both invisible in the light theme.
   *
   * Deriving it from the theme's own TEXT colour flips it automatically — and
   * keeps working for a "custom" preset, which no hardcoded pair would.
   */
  root.style.setProperty("--wash-rgb", rgbTriplet(colors.text));
}
