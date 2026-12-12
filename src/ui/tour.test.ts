import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ANCHOR_GAP,
  EDGE_MARGIN,
  FIRST_RUN_FLAG,
  TOUR_CLOSED,
  TOUR_STEPS,
  anchorSelector,
  bodyRuns,
  placeCallout,
  shouldAutoShow,
  spotlightRect,
  unionRect,
  tourKey,
  tourTransition,
  type Rect,
  type TourAnchor,
  type TourState,
} from "./tour";
import { MENUS, type Item } from "./MenuBar";
import { PANELS, isPanelEnabled } from "../panels/panels";
import { conductor } from "../conductor/actions";
import { describe } from "./resultSentence";
import { setOpenTour } from "../state/tourStore";

/**
 * The welcome tour's decisions (`tour.ts`). The component draws; everything it decides is here.
 *
 * ⚠ Every block below has a CONTROL beside the claim — the input on the other side of the rule —
 * because a test of "it does not show" passes perfectly against a tour that never shows at all.
 */

/* ---- shows once ---------------------------------------------------------- */

const first = { hydrated: true, seen: false, devBuild: false, search: "" };

test("a first launch shows the tour, and a launch after it was seen does not", () => {
  assert.equal(shouldAutoShow(first), true, "CONTROL: a shipped build, never seen, offers it");
  assert.equal(shouldAutoShow({ ...first, seen: true }), false, "seen once → never again by itself");
});

test("⚠ nothing is shown before the disk has answered — not-known is not not-seen", () => {
  assert.equal(shouldAutoShow({ ...first, hydrated: false }), false);
});

test("⚠⚠ a dev build shows it only when the URL asks, so fresh-context probes are not blocked", () => {
  assert.equal(shouldAutoShow({ ...first, devBuild: true }), false, "a dev build with no flag stays out of the way");
  assert.equal(shouldAutoShow({ ...first, devBuild: true, search: `?tour=${FIRST_RUN_FLAG}` }), true, "CONTROL: the probe's flag");
  assert.equal(shouldAutoShow({ ...first, devBuild: true, search: "?tour=nope" }), false, "only that value");
  assert.equal(
    shouldAutoShow({ ...first, devBuild: true, seen: true, search: `?tour=${FIRST_RUN_FLAG}` }),
    false,
    "the flag makes a dev build behave like a first launch — it does not override having seen it",
  );
});

/* ---- moving through it ----------------------------------------------------- */

const at = (index: number): TourState => ({ open: true, index });

test("Next walks every step in order and Done on the last closes AND marks seen", () => {
  let s = tourTransition(TOUR_CLOSED, "start").state;
  assert.deepEqual(s, at(0));
  for (let i = 1; i < TOUR_STEPS.length; i++) {
    const t = tourTransition(s, "next");
    assert.deepEqual(t.state, at(i));
    assert.equal(t.markSeen, false, `step ${i} is not the end`);
    s = t.state;
  }
  const done = tourTransition(s, "next");
  assert.deepEqual(done.state, TOUR_CLOSED, "Next on the last step closes");
  assert.equal(done.markSeen, true, "and a finished tour is a seen tour");
});

test("⚠⚠ Skip — and Esc, which is Skip — closes from ANY step and persists seen", () => {
  for (let i = 0; i < TOUR_STEPS.length; i++) {
    const t = tourTransition(at(i), "skip");
    assert.deepEqual(t.state, TOUR_CLOSED);
    assert.equal(t.markSeen, true, `skipping at step ${i + 1} must be remembered`);
  }
  assert.deepEqual(tourKey("Escape", false, 0, 3), { kind: "skip" }, "Esc is the skip key");
  // CONTROL: a closed tour has nothing to dismiss, so nothing is written.
  assert.equal(tourTransition(TOUR_CLOSED, "skip").markSeen, false);
});

test("Back stops at the first step; Start always begins at the first", () => {
  assert.deepEqual(tourTransition(at(0), "back").state, at(0));
  assert.deepEqual(tourTransition(at(3), "back").state, at(2), "CONTROL: Back from the middle goes back one");
  assert.deepEqual(tourTransition(at(4), "start").state, at(0), "Help ▸ Take the tour restarts it");
  assert.equal(tourTransition(at(2), "back").markSeen, false);
});

/* ---- keys ----------------------------------------------------------------- */

test("⚠⚠ Tab is trapped inside the callout: it wraps, both ways", () => {
  assert.deepEqual(tourKey("Tab", false, 0, 3), { kind: "focus", index: 1 });
  assert.deepEqual(tourKey("Tab", false, 2, 3), { kind: "focus", index: 0 }, "past the last → the first, never out");
  assert.deepEqual(tourKey("Tab", true, 0, 3), { kind: "focus", index: 2 }, "Shift+Tab before the first → the last");
  assert.deepEqual(tourKey("Tab", true, 2, 3), { kind: "focus", index: 1 });
  // Focus outside the callout comes back in at the near end.
  assert.deepEqual(tourKey("Tab", false, -1, 3), { kind: "focus", index: 0 });
  assert.deepEqual(tourKey("Tab", true, -1, 3), { kind: "focus", index: 2 });
  // Nothing focusable in the callout: Tab is swallowed, never sent to an index that is not there.
  assert.deepEqual(tourKey("Tab", false, -1, 0), { kind: "swallow" });
});

test("arrows step; every other key is kept from the app behind the modal", () => {
  assert.deepEqual(tourKey("ArrowRight", false, 0, 3), { kind: "next" });
  assert.deepEqual(tourKey("ArrowLeft", false, 0, 3), { kind: "back" });
  for (const k of ["Delete", "z", "Enter", " "]) assert.deepEqual(tourKey(k, false, 0, 3), { kind: "swallow" }, k);
});

/* ---- placement ------------------------------------------------------------ */

const VIEW = { width: 1600, height: 1000 };
const SIZE = { width: 340, height: 170 };
const inside = (p: { left: number; top: number }, view = VIEW, size = SIZE) =>
  p.left >= EDGE_MARGIN &&
  p.top >= EDGE_MARGIN &&
  p.left + size.width <= view.width - EDGE_MARGIN &&
  p.top + size.height <= view.height - EDGE_MARGIN;
const overlaps = (p: { left: number; top: number }, r: Rect, size = SIZE) =>
  p.left < r.left + r.width && p.left + size.width > r.left && p.top < r.top + r.height && p.top + size.height > r.top;

test("the callout sits beside its target on the side asked for, without covering it", () => {
  const rail: Rect = { left: 0, top: 74, width: 40, height: 902 };
  const p = placeCallout(rail, SIZE, VIEW, "right");
  assert.equal(p.side, "right");
  assert.ok(p.left >= 40, "to the right of the rail");
  assert.ok(!overlaps(p, rail), "not over it");
});

test("⛔⛔ the callout is never cut off at a window edge, wherever its target is", () => {
  const targets: [string, Rect][] = [
    ["the rail, flush left and full height", { left: 0, top: 74, width: 40, height: 902 }],
    ["a menu title in the top-left corner", { left: 16, top: 12, width: 40, height: 25 }],
    ["a menu title in the top-right corner", { left: 1560, top: 12, width: 40, height: 25 }],
    ["the status-bar indicator, bottom right", { left: 1480, top: 978, width: 110, height: 20 }],
    ["the Gantt, filling the window", { left: 40, top: 74, width: 1560, height: 902 }],
    ["a target partly off screen", { left: -50, top: -20, width: 80, height: 40 }],
  ];
  for (const side of ["right", "left", "top", "bottom"] as const) {
    for (const [name, r] of targets) {
      const p = placeCallout(r, SIZE, VIEW, side);
      assert.ok(inside(p), `${name}, preferring ${side}: callout at ${p.left},${p.top} leaves the window`);
    }
  }
  // A small window too — the menu titles crowd the top and the callout must still fit.
  const small = { width: 800, height: 520 };
  for (const [name, r] of targets) assert.ok(inside(placeCallout(r, SIZE, small, "bottom"), small), `${name} in a small window`);
});

test("a side without room flips; no target centres it", () => {
  const indicator: Rect = { left: 1480, top: 978, width: 110, height: 20 };
  const p = placeCallout(indicator, SIZE, VIEW, "bottom");
  assert.equal(p.side, "top", "no room below the status bar → above it");
  assert.ok(!overlaps(p, indicator), "and clear of it");
  const c = placeCallout(null, SIZE, VIEW, "right");
  assert.equal(c.side, "center");
  assert.equal(c.left, (VIEW.width - SIZE.width) / 2);
  assert.equal(c.top, (VIEW.height - SIZE.height) / 2);
});

test("⚠ a callout that fits EXACTLY on the side asked for goes there — the margin is a minimum, met, not exceeded", () => {
  // Mutation sweep 2026-10-06: every side's room check was only ever tested with room to spare or
  // none at all. Here each one is met to the pixel: gap + callout + margin lands ON the edge.
  const box = { width: 200, height: 100 };
  const view = { width: 1000, height: 800 };
  const mid = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height });
  // right: right edge + gap + 200 + margin = 1000
  const right = mid(1000 - EDGE_MARGIN - 200 - ANCHOR_GAP - 50, 350, 50, 50);
  assert.equal(placeCallout(right, box, view, "right").side, "right");
  // left: left edge − gap − 200 = margin
  const left = mid(EDGE_MARGIN + 200 + ANCHOR_GAP, 350, 50, 50);
  assert.equal(placeCallout(left, box, view, "left").side, "left");
  // bottom: bottom edge + gap + 100 + margin = 800
  const bottom = mid(400, 800 - EDGE_MARGIN - 100 - ANCHOR_GAP - 50, 50, 50);
  assert.equal(placeCallout(bottom, box, view, "bottom").side, "bottom");
  // top: top edge − gap − 100 = margin
  const top = mid(400, EDGE_MARGIN + 100 + ANCHOR_GAP, 50, 50);
  assert.equal(placeCallout(top, box, view, "top").side, "top");
  // Controls: one pixel less room and each flips away.
  assert.notEqual(placeCallout({ ...right, left: right.left + 1 }, box, view, "right").side, "right");
  assert.notEqual(placeCallout({ ...left, left: left.left - 1 }, box, view, "left").side, "left");
  assert.notEqual(placeCallout({ ...bottom, top: bottom.top + 1 }, box, view, "bottom").side, "bottom");
  assert.notEqual(placeCallout({ ...top, top: top.top - 1 }, box, view, "top").side, "top");
});

test("⚠ the frame's own geometry: two parts of different heights, a target flush with the BOTTOM, and its height", () => {
  // Mutation sweep 2026-10-06.
  // The union reaches the LOWER of two bottoms, whichever comes first.
  assert.deepEqual(unionRect([{ left: 0, top: 0, width: 10, height: 50 }, { left: 20, top: 10, width: 10, height: 10 }]), { left: 0, top: 0, width: 30, height: 50 });
  assert.deepEqual(unionRect([{ left: 20, top: 10, width: 10, height: 10 }, { left: 0, top: 0, width: 10, height: 50 }]), { left: 0, top: 0, width: 30, height: 50 });
  // A status-bar target flush with the window's bottom: the frame stops one pixel inside it.
  const status: Rect = { left: 100, top: 980, width: 200, height: 20 };
  const f = spotlightRect(status, VIEW, 4);
  assert.equal(f.top, 976, "padded above, where there is room");
  assert.equal(f.top + f.height, VIEW.height - 1, "the bottom edge is kept inside the window");
  assert.equal(f.height, 23);
});

test("⚠ a body that OPENS in bold has no empty run in front of it", () => {
  assert.deepEqual(bodyRuns("**Bold** then plain", false), [
    { text: "Bold", bold: true },
    { text: " then plain", bold: false },
  ]);
});

test("⚠ the spotlight frame stays on screen beside a target flush with the window edge", () => {
  const rail: Rect = { left: 0, top: 74, width: 40, height: 902 };
  const f = spotlightRect(rail, VIEW, 4);
  assert.equal(f.left, 1, "not at -4, where its left edge would be off the window");
  assert.equal(f.top, 70, "CONTROL: padded where there is room");
  assert.equal(f.left + f.width, 44, "the right edge keeps its padding");
  const gantt: Rect = { left: 745, top: 151, width: 855, height: 590 };
  const g = spotlightRect(gantt, VIEW, 4);
  assert.equal(g.left + g.width, VIEW.width - 1, "flush right is kept inside the window too");
});

test("a two-part stop is framed as one: the grid and the chart together", () => {
  const grid: Rect = { left: 40, top: 111, width: 699, height: 630 };
  const chart: Rect = { left: 745, top: 151, width: 855, height: 590 };
  assert.deepEqual(unionRect([grid, chart]), { left: 40, top: 111, width: 1560, height: 630 });
  assert.equal(unionRect([]), null, "nothing on screen → no frame, and the callout centres");
  const schedule = TOUR_STEPS.find((s) => s.id === "schedule")!;
  assert.equal(schedule.frameAll, true, "the Grid and Gantt step frames both");
  assert.equal(TOUR_STEPS.filter((s) => s.frameAll).length, 1, "CONTROL: the others frame their first target only");
});

/* ---- the copy ------------------------------------------------------------- */

test("about six steps, each with a title and one or two short sentences", () => {
  assert.ok(TOUR_STEPS.length >= 5 && TOUR_STEPS.length <= 7, `${TOUR_STEPS.length} steps`);
  assert.equal(new Set(TOUR_STEPS.map((s) => s.id)).size, TOUR_STEPS.length, "step ids are unique");
  for (const s of TOUR_STEPS) {
    assert.ok(s.title.length > 0 && s.title.length <= 30, `${s.id}: title "${s.title}"`);
    const sentences = s.body.split(/[.!?…](?:\*\*)?(?:\s|$)/).filter((x) => x.trim()).length;
    assert.ok(sentences >= 1 && sentences <= 3, `${s.id}: ${sentences} sentences`);
    assert.ok(s.body.length <= 160, `${s.id}: ${s.body.length} chars — a callout is read standing up`);
  }
});

test("{mod} reads Ctrl, or Cmd on a Mac, and bold runs come out of the markup", () => {
  const schedule = TOUR_STEPS.find((s) => s.id === "schedule")!;
  const pc = bodyRuns(schedule.body, false).map((r) => r.text).join("");
  const mac = bodyRuns(schedule.body, true).map((r) => r.text).join("");
  assert.match(pc, /Ctrl\+scroll zooms/);
  assert.match(mac, /Cmd\+scroll zooms/);
  assert.ok(!/[{}]/.test(pc + mac), "no unresolved token reaches the screen");
  const runs = bodyRuns("Use **File ▸ Export** now.", false);
  assert.deepEqual(runs, [
    { text: "Use ", bold: false },
    { text: "File ▸ Export", bold: true },
    { text: " now.", bold: false },
  ]);
  for (const s of TOUR_STEPS) assert.ok(!bodyRuns(s.body, false).some((r) => r.text.includes("*")), `${s.id}: stray asterisk`);
});

/** Walk a "Menu ▸ Item ▸ …" path by exact labels; the item reached, or undefined. */
function walk(path: string): Item | undefined {
  const [title, ...rest] = path.split(" ▸ ");
  let items: Item[] = MENUS.find((m) => m.label === title)?.items ?? [];
  let hit: Item | undefined;
  for (const part of rest) {
    hit = items.find((i) => i.label === part);
    if (!hit) return undefined;
    items = hit.items ?? [];
  }
  return hit;
}

test("⚠⚠ every menu path the tour names is the exact label of an item that exists — and every path is bold", () => {
  const paths: string[] = [];
  for (const s of TOUR_STEPS) {
    for (const r of bodyRuns(s.body, false)) {
      if (r.bold) paths.push(r.text);
      // A path outside bold is a path this check cannot see the end of.
      else assert.ok(!r.text.includes("▸"), `${s.id}: an unbolded menu path in "${r.text}"`);
    }
  }
  assert.ok(paths.length >= 4, `only ${paths.length} paths found — the scan is not reading the steps`);
  const wrong = paths.filter((p) => !walk(p));
  assert.deepEqual(wrong, [], "the tour sends people to menu items that do not exist");
  // CONTROL: the walker refuses a near miss, so a pass above means something.
  assert.equal(walk("Help ▸ Check for Updates"), undefined, "the label carries its ellipsis");
});

test("Help ▸ Take the tour is a live item on the registered action", () => {
  const item = walk("Help ▸ Take the tour");
  assert.ok(item, "the Help menu has the item");
  assert.equal(item.action, "help.tour");
  assert.ok(conductor.has("help.tour"), "and the action is registered, so the item is not greyed");
});

/* ---- Help reopens --------------------------------------------------------- */

test("⚠⚠ help.tour opens the tour through the shell's door — and says so as a value when there is none", async () => {
  let opened = 0;
  setOpenTour(() => opened++);
  try {
    const r = await conductor.dispatch("help.tour", {});
    assert.equal(r.ok, true);
    assert.equal(opened, 1, "the shell's opener ran once");
    assert.deepEqual(r.ok && r.result, { started: true });
    assert.equal(describe("help.tour", { started: true })?.kind, "quiet", "the tour is its own feedback");
  } finally {
    setOpenTour(null);
  }
  const none = await conductor.dispatch("help.tour", {});
  assert.equal(opened, 1, "CONTROL: with no shell nothing ran");
  assert.equal(none.ok && (none.result as { started: boolean }).started, false);
  const said = describe("help.tour", none.ok ? (none.result as Record<string, unknown>) : {});
  assert.equal(said?.kind, "error", "a refusal is said, not swallowed");
});

test("⚠ help.tour does not take the palette's \"worked example\" search from the item that opens it", () => {
  /**
   * Found by `tools/probes/lookahead-views.steps.mjs`: the palette searches `description` as well as
   * `summary`, and keeps registry order — so a tour description that mentioned "the worked example"
   * sat above `file.openDemo`, and Enter on "worked example" opened the TOUR. Every probe that opens
   * the Worked example through the palette walked into it.
   */
  const q = "worked example";
  const first = conductor
    .manifest()
    .find((t) => [t.title, t.summary, t.description].some((x) => x.toLowerCase().includes(q)));
  assert.equal(first?.name, "file.openDemo", `the palette's first hit for "${q}" is ${first?.name}`);
});

/* ---- the anchors exist ---------------------------------------------------- */

const SRC = fileURLToPath(new URL("..", import.meta.url));

/** Every JSX element in the app's source, as its file and its attributes (`name → literal | true`). */
function jsxElements(): { file: string; attrs: Map<string, string | true> }[] {
  const files: string[] = [];
  (function walkDir(d: string) {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walkDir(p);
      else if (p.endsWith(".tsx") && !p.endsWith(".test.tsx")) files.push(p);
    }
  })(SRC);
  const out: { file: string; attrs: Map<string, string | true> }[] = [];
  for (const file of files) {
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (n: ts.Node): void => {
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        const attrs = new Map<string, string | true>();
        for (const a of n.attributes.properties) {
          if (!ts.isJsxAttribute(a)) continue;
          const name = a.name.getText(sf);
          attrs.set(name, a.initializer && ts.isStringLiteral(a.initializer) ? a.initializer.text : true);
        }
        out.push({ file: relative(SRC, file), attrs });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}

/** `[a="b"][c]` → [["a","b"],["c",null]]. Anything else is a selector this registry cannot prove. */
function attrSelector(css: string): [string, string | null][] | null {
  const parts = [...css.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)];
  if (parts.map((m) => m[0]).join("") !== css) return null;
  return parts.map((m) => [m[1], m[2] ?? null]);
}

/**
 * Where on screen an anchor comes from, or why it cannot be found. ⚠ This suite cannot mount the
 * app, so "the app renders it" is proved from the source the app is rendered from:
 *
 * - `css`: ONE JSX element carries every attribute in the selector, literally;
 * - `panel`: the panel is real and enabled, and the rail renders `data-panel` from `PANELS`;
 * - `menu`: the menu exists, and the menu bar renders `data-menu-title` on its titles.
 *
 * The probe (`tools/probes/welcome-tour.steps.mjs`) then finds each one in the running page.
 */
function witness(a: TourAnchor, els: ReturnType<typeof jsxElements>): string | null {
  if ("css" in a) {
    const want = attrSelector(a.css);
    if (!want) return `"${a.css}" is not a plain attribute selector`;
    const el = els.find((e) => want.every(([k, v]) => e.attrs.has(k) && (v === null || e.attrs.get(k) === v)));
    return el ? null : `no element carries ${a.css}`;
  }
  if ("panel" in a) {
    const p = PANELS.find((x) => x.id === a.panel);
    if (!p) return `no panel "${a.panel}"`;
    if (!isPanelEnabled(p)) return `panel "${a.panel}" is not enabled`;
    const rail = els.find((e) => e.file.endsWith("ActivityBar.tsx") && e.attrs.get("data-panel") === true);
    return rail ? null : "the rail no longer renders data-panel";
  }
  if (!MENUS.some((m) => m.label === a.menu)) return `no "${a.menu}" menu`;
  return els.some((e) => e.file.endsWith("MenuBar.tsx") && e.attrs.has("data-menu-title")) ? null : "menu titles carry no data-menu-title";
}

test("⛔⛔ every step's anchor is something the app renders", () => {
  const els = jsxElements();
  assert.ok(els.length > 2000, `only ${els.length} JSX elements read — the scan has gone blind`);
  const missing: string[] = [];
  for (const s of TOUR_STEPS) {
    for (const a of s.anchors) {
      const why = witness(a, els);
      if (why) missing.push(`${s.id}: ${why}`);
    }
  }
  assert.deepEqual(missing, [], "a tour step points at something that is no longer there");
});

test("⚠ the anchor registry can fail — controls for each kind", () => {
  const els = jsxElements();
  assert.notEqual(witness({ css: '[data-surface="no-such-surface"]' }, els), null);
  assert.notEqual(witness({ css: '[role="toolbar"][aria-label="Nope"]' }, els), null, "every attribute on ONE element");
  assert.notEqual(witness({ css: ".grid-root" }, els), null, "a class selector is not provable here");
  assert.notEqual(witness({ panel: "no-such-panel" }, els), null);
  assert.notEqual(witness({ menu: "Window" }, els), null);
});

test("every step but those that need a schedule can point at something on the start screen", () => {
  // The rail and the menu bar stay on the start screen (`App` swaps only the document area).
  for (const s of TOUR_STEPS.filter((x) => !x.needsDocument)) {
    const always = s.anchors.some((a) => "menu" in a || ("css" in a && a.css.includes('aria-label="Panels"')));
    assert.ok(always, `${s.id} is shown without a schedule but has no anchor that is always there`);
  }
  assert.equal(TOUR_STEPS[0].needsDocument, false, "skipping on the first step must open nothing");
  // `anchorSelector` keys a rail button to the rail, not to any `data-panel` elsewhere.
  assert.match(anchorSelector({ panel: "lookahead" }), /aria-label="Panels"\] \[data-panel="lookahead"\]/);
});
