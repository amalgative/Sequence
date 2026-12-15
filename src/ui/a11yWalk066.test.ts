/**
 * The 0.6.6 accessibility walk — what it found, held so it cannot come back unseen.
 *
 * The walk itself is `tools/probes/a11y-066.steps.mjs` (keyboard only, axe-core in both themes, and a
 * check that every announcement comes from ONE live region that was there before it spoke). The focus
 * decision is `focusRescue.test.ts`. This file holds the rest without a page: the contrast it computed
 * (from the theme presets, the way `a11yRewalk065.test.ts` does), the words it changed, and the live
 * regions and focus hand-offs it added — each read off the construct that carries it, never off a
 * line number.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { THEME_PRESETS, applyTheme, contrastColor, okColor, type ThemePreset } from "../theme/themes";
import { unsharedSentence, unsharedSpeech } from "./scenarioUnshared";
import { shareButtonLabel } from "./panels/ScenariosPanel";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const PRESETS = Object.keys(THEME_PRESETS) as ThemePreset[];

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
/** `rgba(top, alpha)` painted over `under` — per channel, as the browser composites it. */
const over = (top: number[], alpha: number, under: number[]) => top.map((v, i) => Math.round(v * alpha + under[i] * (1 - alpha)));

test("⛔ the status bar's \"All changes sent\" green reads at AA (4.5:1) on every surface of every preset", () => {
  // 0.6.6 painted it `var(--ok, #3aa76d)` — a token no theme defined: 3.0:1 on light's white panel.
  const bad: string[] = [];
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    const ok = okColor(p.bgPanel);
    for (const surface of ["bgApp", "bgPanel", "bgElev"] as const) {
      const r = ratio(rgb(ok), rgb(p[surface]));
      if (r < 4.5) bad.push(`${name}: --ok ${ok} on ${surface} = ${r.toFixed(2)}:1`);
    }
  }
  assert.deepEqual(bad, []);
  // Guarding the guard: the fallback every preset used to get FAILS on light, and dark keeps it.
  assert.ok(ratio(rgb("#3aa76d"), rgb(THEME_PRESETS.light.bgPanel)) < 4.5);
  assert.equal(okColor(THEME_PRESETS.dark.bgPanel), "#3aa76d");
});

test("⚠ applyTheme SETS --ok — the token the status bar reads", () => {
  const set = new Map<string, string>();
  const g = globalThis as unknown as { document?: unknown };
  const had = g.document;
  g.document = { documentElement: { style: { setProperty: (k: string, v: string) => set.set(k, v) } } };
  try {
    applyTheme(THEME_PRESETS.light);
    assert.equal(set.get("--ok"), okColor(THEME_PRESETS.light.bgPanel));
    applyTheme(THEME_PRESETS.dark);
    assert.equal(set.get("--ok"), okColor(THEME_PRESETS.dark.bgPanel));
  } finally {
    g.document = had;
  }
  assert.match(read("ui/StatusBar.tsx"), /"var\(--ok, #3aa76d\)"/, "the status bar reads --ok");
});

test("⛔ a task's own day off on the Calendar: the label stays readable over the hatch, and the day is marked by an edge that clears 3:1", () => {
  // The span is the accent (or, critical, the danger) fill; its words are `contrastColor` of that
  // fill (`--accent-fg` / `--danger-fg`); the hatch is the text colour at 0.55 over the fill.
  const bad: string[] = [];
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    for (const fillName of ["accent", "danger"] as const) {
      const fill = rgb(p[fillName]);
      const fg = rgb(contrastColor(p[fillName]));
      const stripe = over(rgb(p.text), 0.55, fill);
      const onFill = ratio(fg, fill);
      const onStripe = ratio(fg, stripe);
      // The words, on the plain fill and over a stripe: AA for text.
      if (onFill < 4.5) bad.push(`${name}/${fillName}: label on the fill ${onFill.toFixed(2)}:1`);
      if (onStripe < 4.5) bad.push(`${name}/${fillName}: label over a stripe ${onStripe.toFixed(2)}:1`);
      // The dotted edge is `currentColor` — the label's colour — against the fill: 1.4.11's 3:1.
      if (onFill < 3) bad.push(`${name}/${fillName}: the edge ${onFill.toFixed(2)}:1`);
    }
  }
  assert.deepEqual(bad, []);
  // Why the edge exists: the hatch alone is under 3:1 against the dark theme's blue span.
  const d = THEME_PRESETS.dark;
  assert.ok(ratio(over(rgb(d.text), 0.55, rgb(d.accent)), rgb(d.accent)) < 3, "the hatch alone is faint — the premise of the edge moved");
});

test("⚠ the own-day-off edge is currentColor, on the day's overlay AND on the legend's swatch", () => {
  const src = read("render/calendar/CalendarView.tsx");
  assert.match(src, /const OWN_DAY_OFF_EDGE = "2px dotted currentColor";/);
  assert.match(src, /data-own-day-off=\{d\}\s*style=\{\{[\s\S]{0,200}?background: OWN_DAY_OFF_HATCH, borderBottom: OWN_DAY_OFF_EDGE/);
  assert.match(src, /background: OWN_DAY_OFF_HATCH, border: "1px solid var\(--border\)", borderBottom: OWN_DAY_OFF_EDGE/);
  assert.match(src, /Hatched, with a dotted edge: a day off on the task's own calendar/);
});

test("⚠ the load chart's over-capacity triangle and its dashed \"load now\" outline clear 3:1 on the pane", () => {
  for (const name of PRESETS) {
    const p = THEME_PRESETS[name];
    assert.ok(ratio(rgb(p.danger), rgb(p.bgPanel)) >= 3, `${name}: the triangle (danger) on the pane`);
    assert.ok(ratio(rgb(p.text), rgb(p.bgPanel)) >= 3, `${name}: the dashed outline (text) on the pane`);
  }
  assert.match(read("render/ResourceLoadPane.tsx"), /Red<\/span>, with a ▲ over the bar, is over capacity/, "the legend names the triangle, not only the red");
});

// ── said once, by a region that was waiting ───────────────────────────────────────────────────

test("⛔ a colleague's unshare of the scenario I was LOOKING AT is said once — by the notice, not by the unshare region as well", () => {
  const open = { scenarioId: "s", name: "Plan B", by: "kim", wasOpen: true };
  const shut = { ...open, wasOpen: false };
  assert.equal(unsharedSpeech(open), "", "the notice already says it; a second region repeating it was heard twice");
  assert.equal(unsharedSpeech(shut), unsharedSentence(shut), "nothing else says it when it was not open");
  assert.match(unsharedSpeech(shut), /^Kim unshared “Plan B”; it has gone from your Scenarios panel\.$/);
  assert.match(read("ui/scenarioUnshared.ts"), /say\(unsharedSpeech\(u\)\);/, "the watcher speaks through the rule");
});

test("⛔ the transient notice's live region is ALWAYS mounted — each notice arrives inside it, keyed by its id", () => {
  const src = read("ui/TransientNotice.tsx");
  assert.match(src, /<div role="status" aria-live="polite" data-transient-notice-live/);
  assert.match(src, /\{notice && \(\s*<NoticeBox\s+key=\{notice\.id\}/);
  assert.doesNotMatch(src, /if \(!notice\) return null;/, "the region that arrives holding its words is back");
  assert.match(src, /if \(!notice \|\| hover \|\| focused\) return;/, "the timer waits while keyboard focus is in the notice");
});

test("⛔ the status bar's sync words are an always-mounted live region, with Send now beside it, not in it", () => {
  const src = read("ui/StatusBar.tsx");
  const fn = src.slice(src.indexOf("function SyncStatus()"), src.indexOf("function SyncStatus()") + 4000);
  assert.doesNotMatch(fn, /if \(!words\) return null;/);
  assert.match(fn, /<span data-sync-said role="status" aria-live="polite" aria-atomic="true">\s*\{words && \(/);
  const region = fn.slice(fn.indexOf("data-sync-said"), fn.indexOf("{canRetry && ("));
  assert.doesNotMatch(region, /Send now/, "Send now inside the region is read out with every change of state");
  assert.match(fn, /<span tabIndex=\{0\} style=\{\{ cursor: "help" \}\}>\{words\.text\}<\/span>/, "the words take focus, so their tooltip of waiting changes is reachable by keyboard");
});

test("⛔ the refused-changes and Keep theirs / Keep mine banner is an always-mounted polite region — not an atomic status", () => {
  const src = read("ui/ConflictBanner.tsx");
  assert.match(src, /if \(empty\) return <div aria-live="polite" data-conflict-banner \/>;/);
  assert.match(src, /<div\s+aria-live="polite"\s+data-conflict-banner\s+style=/);
  assert.doesNotMatch(src, /<div\s+role="status"/, "role=status is atomic: \"Copied.\" re-read the whole banner");
  assert.match(src, /\{copied && <div key=\{copies\}/, "a second Copy is a new line, heard again");
});

test("⚠ a scenario's refused share, the close dialog's save error: alerts that are there before they speak", () => {
  assert.match(read("ui/panels/ScenariosPanel.tsx"), /<div role="alert" data-scenario-problem=\{s\.id\}[^>]*>\s*\{problem \? `⚠ Not sent as it now stands: \$\{problem\}` : ""\}/);
  const close = read("ui/UnsavedCloseDialog.tsx");
  assert.match(close, /<p role="alert" data-unsaved-error[^>]*>\s*\{error \? `It could not be saved: \$\{error\}` : ""\}/);
  assert.doesNotMatch(close, /\{error && \(/);
});

test("⚠ the close dialogs are DESCRIBED by their sentences — focus lands on a button, and nothing else reads them", () => {
  const src = read("ui/UnsavedCloseDialog.tsx");
  assert.match(src, /aria-label="Changes not yet sent" aria-describedby=\{lineId\}/);
  assert.match(src, /<p id=\{lineId\}[^>]*data-unsent-changes>\{line\}<\/p>/);
  assert.match(src, /aria-label="Unsaved changes" aria-describedby=\{bodyId\}/);
  assert.match(src, /<div className="modal-body" id=\{bodyId\}>/);
});

// ── names ─────────────────────────────────────────────────────────────────────────────────────

test("⛔ Share, Unshare and Share as a copy are each NAMED starting with the words on the button (WCAG 2.5.3)", () => {
  const shown = { share: "Share", unshare: "Unshare", copy: "Share as a copy" } as const;
  for (const kind of ["share", "unshare", "copy"] as const) {
    const label = shareButtonLabel("Recovery", kind);
    assert.ok(label.startsWith(shown[kind]), `${kind}: "${label}" does not start with "${shown[kind]}"`);
    assert.match(label, /Recovery/, `${kind}: names the scenario`);
  }
  assert.notEqual(shareButtonLabel("R", "unshare"), shareButtonLabel("R", "share"), "Unshare and Share must not read alike");
  const src = read("ui/panels/ScenariosPanel.tsx");
  assert.match(src, /aria-label=\{shareButtonLabel\(s\.name, clash \? "copy" : shared \? "unshare" : "share"\)\}/);
  assert.match(src, /aria-label=\{shareButtonLabel\(s\.name, "unshare"\)\} onClick=\{onUnshare\}/, "the room list's Unshare too");
  assert.doesNotMatch(src, /aria-label=\{`Stop sharing/);
});

test("⛔ a Board card is named by what it shows — no aria-label over its fields — with its lane said and its keys described", () => {
  const src = read("render/board/BoardView.tsx");
  const card = src.slice(src.indexOf("data-card={`"), src.indexOf("draggable", src.indexOf("data-card={`")));
  assert.doesNotMatch(card, /aria-label=/, "an aria-label hid the card's fields from a screen reader (axe label-content-name-mismatch)");
  assert.match(card, /aria-describedby=\{keysHintId\}/);
  assert.match(src, /<span data-card-where style=\{HIDDEN\}>\s*\{`, in \$\{lane\.label\}\$\{swim\.label \? `, \$\{swim\.label\}` : ""\}\.`\}/);
  assert.match(src, /<span id=\{keysHintId\} style=\{HIDDEN\}>\s*\{keysHint\}/);
});

test("⚠ a conversation's Reply and Resolve say whose comment they act on", () => {
  const src = read("ui/panels/CommentsPanel.tsx");
  assert.match(src, /aria-label=\{`Reply to \$\{root\.author\}`\}>\s*Reply/);
  assert.match(src, /aria-label=\{`\$\{resolved \? "Reopen" : "Resolve"\} \$\{root\.author\}'s thread`\}/);
});

test("⚠ the load chart's proposal switch says what pressing it does, with no pressed state flipping beside its words", () => {
  const src = read("render/ResourceLoadPane.tsx");
  const btn = src.slice(src.indexOf("data-load-proposal-toggle"), src.indexOf("</button>", src.indexOf("data-load-proposal-toggle")));
  assert.doesNotMatch(btn, /aria-pressed/);
  assert.match(btn, /\{showProposal \? "Show the load now" : "Show the load with the proposal"\}/);
});

// ── focus ─────────────────────────────────────────────────────────────────────────────────────

test("⛔ every 0.6.6 control the walk found dropping focus hands it on after it goes", () => {
  const sites: [string, RegExp][] = [
    // Levelling review: Accept all / Reject all disable themselves; Let any task move goes.
    ["ui/LevellingReview.tsx", /review\(\)\.acceptAll\(\);\s*rescueFocusSoon\(\(\) => \[rejectAllRef\.current, finishChoice\(\)\]\);/],
    ["ui/LevellingReview.tsx", /review\(\)\.rejectAll\(\);\s*rescueFocusSoon\(\(\) => \[acceptAllRef\.current, finishChoice\(\)\]\);/],
    ["ui/LevellingReview.tsx", /setOptions\(\{ rowIds: \[\] \}\);\s*\/\/[^\n]*\n\s*rescueFocusSoon\(\(\) => \[finishChoice\(\)\]\);/],
    // The banner's answers.
    ["ui/ConflictBanner.tsx", /keepTheirs\(o\);\s*handOnFocus\(\);/],
    ["ui/ConflictBanner.tsx", /keepMine\(o\);\s*handOnFocus\(\);/],
    ["ui/ConflictBanner.tsx", /restore\(c\);\s*handOnFocus\(\);/],
    ["ui/ConflictBanner.tsx", /dismiss\(c\);\s*handOnFocus\(\);/],
    ["ui/ConflictBanner.tsx", /dismissRefusals\(\);\s*handOnFocus\(\);/],
    ["ui/ConflictBanner.tsx", /function handOnFocus\(\): void \{\s*rescueFocusSoon\(\(\) => \[document\.querySelector<HTMLElement>\("\[data-conflict-banner\] button"\)\]\);/],
    // A conversation: Post disables itself; cancel and Resolve go.
    ["ui/panels/CommentsPanel.tsx", /setReplyTo\(null\);\s*toBox\(\);\s*\};/],
    ["ui/panels/CommentsPanel.tsx", /store\.resolve\(root\.id, actor, root\.resolvedAt === null, Date\.now\(\)\);\s*toBox\(\);/],
    ["ui/panels/CommentsPanel.tsx", /const toBox = \(\) => rescueFocusSoon\(\(\) => \[boxRef\.current\]\);/],
    // A scenario's ✕ takes its row.
    ["ui/panels/ScenariosPanel.tsx", /removeScenario\(s\.id\);\s*rescueFocusSoon\(\(\) => \[next, prev, /],
    // The notice's Undo and ✕; Send now; the close dialog's Save.
    ["ui/TransientNotice.tsx", /undoNotice\(notice, useSheetStore\);\s*dismiss\(notice\.id\);\s*rescueFocusSoon\(\);/],
    ["ui/TransientNotice.tsx", /onClick=\{\(\) => \{\s*dismiss\(notice\.id\);\s*rescueFocusSoon\(\);/],
    ["ui/StatusBar.tsx", /if \(canRetry \|\| !retryHadFocus\.current\) return;\s*retryHadFocus\.current = false;\s*rescueFocusSoon\(\);/],
    ["ui/UnsavedCloseDialog.tsx", /setBusy\(false\);\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*rescueFocusSoon\(\(\) => \[saveRef\.current\]\);/],
    // The load chart's ✕ (render/ may not import ui/, so the same rule, written out).
    ["render/ResourceLoadPane.tsx", /setShown\(false\);\s*requestAnimationFrame\(\(\) => \{\s*const a = document\.activeElement;\s*if \(a && a !== document\.body && a\.isConnected\) return;\s*document\.querySelector<HTMLElement>\("\.grid-root"\)\?\.focus\(\);/],
  ];
  const missing = sites.filter(([rel, re]) => !re.test(read(rel))).map(([rel, re]) => `${rel}: ${re.source.slice(0, 60)}`);
  assert.deepEqual(missing, []);
});

test("⛔ the levelling review takes its opener ONCE, never from inside itself — Esc returns to the button that opened it", () => {
  const src = read("ui/LevellingReview.tsx");
  assert.match(src, /if \(!opener\.current && a instanceof HTMLElement && a !== document\.body && !frameRef\.current\?\.contains\(a\)\) opener\.current = a;/);
});

test("⚠ a date field shows the focus ring while one of its parts (day, month, year) has the keyboard", () => {
  const css = read("theme/tokens.css");
  assert.match(css, /:where\(input\[type="date"\], input\[type="time"\], input\[type="datetime-local"\], input\[type="month"\], input\[type="week"\]\):focus-within \{\s*outline: 2px solid var\(--accent\);/);
});
