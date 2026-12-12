/**
 * §18.2's `theme.scale`, and the one rule that makes it correct rather than
 * merely working: **the schedule never scales.**
 *
 * ⚠⚠ **THE GUARD IS ARCHITECTURAL ON PURPOSE.** The alternative — a list of
 * panel names to exclude — fails silently the day somebody adds a panel, and it
 * fails in the direction that breaks the Gantt. `ui/` is the chrome and
 * `render/` is the schedule; that boundary already exists and
 * `architecture.test.ts` already gates imports across it. This gates the class
 * across it too, so a new surface is safe by default and an unsafe one is loud.
 *
 * ⚠⚠ **IT KEYS ON THE CLASS TOKEN, NEVER ON THE WORD "zoom".** `render/`
 * contains **67** legitimate uses of "zoom" — the timescale zoom in and out,
 * which is the schedule's own feature. A sweep for "zoom" under `render/` would
 * return 67 findings and 0 real ones, which is this repo's most repeated
 * instrument failure and is exactly the shape that made "448 sites" mean the
 * wrong thing.
 *
 * ⛔ **DO NOT rewrite these assertions to read `getComputedStyle().fontSize`.**
 * Measured 2026-08-31: WebKit does not report `zoom` through computed style —
 * it returns the authored value while the text renders scaled — so such a test
 * passes in the Browser pane and means nothing on the desktop, which is the
 * runtime that ships.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { UI_SCALE_CLASS, UI_SCALE_VAR, UI_SCALE_MIN, UI_SCALE_MAX, normaliseScale, applyUiScale } from "./uiScale";
import { SETTINGS_TREE } from "../model/settingsTree";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

function filesUnder(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const full = join(dir, e);
    if (statSync(full).isDirectory()) filesUnder(full, out);
    else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) out.push(full);
  }
  return out;
}

/**
 * Every non-test source file that CARRIES the opt-in class — in code.
 *
 * ⚠⚠ **Comments stripped first, and this guard needed it more than most.** It
 * matches a bare identifier, so a `render/` file with a comment reading *"must
 * never carry `ui-scaled`"* — the exact sentence this rule invites somebody to
 * write — would have failed the boundary test while the code was correct. The
 * `theme/tokens.css` docblock already contains that sentence.
 *
 * ⚠ The one-liner form is this repo's existing convention for the job —
 * `enumDoors`, `deadCss` and `buttonWeight` each carry their own. ⚠ Only
 * FULL-LINE `//` comments are stripped, deliberately: a trailing `//` inside a
 * string or a URL is not a comment, and eating from there would remove real code.
 */
function wearers(dir: string): string[] {
  return filesUnder(dir)
    .filter((f) => {
      const code = readFileSync(f, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      return code.includes("UI_SCALE_CLASS") || code.includes(UI_SCALE_CLASS);
    })
    .map((f) => f.slice(SRC.length + 1));
}

/* ── the value that reaches the DOM ───────────────────────────────────────── */

test("⚠ a hand-edited settings file cannot collapse the chrome to nothing", () => {
  // ⚠⚠ `zoom: 0` would remove the chrome INCLUDING the way back to Settings.
  // Settings are persisted user data, so a junk value is a real input.
  assert.equal(normaliseScale(0), 1);
  assert.equal(normaliseScale(-3), 1);
  assert.equal(normaliseScale(NaN), 1);
  assert.equal(normaliseScale(undefined), 1);
  assert.equal(normaliseScale(null), 1);
  assert.equal(normaliseScale("nonsense"), 1);
});

test("⚠ the clamp agrees with the control's own declared bounds", () => {
  assert.equal(normaliseScale(5), UI_SCALE_MAX);
  assert.equal(normaliseScale(0.1), UI_SCALE_MIN);
  assert.equal(normaliseScale(1.25), 1.25);
  // ⚠ Both ends of §18.2's range survive unchanged — the drive cases.
  assert.equal(normaliseScale(0.75), 0.75);
  assert.equal(normaliseScale(1.75), 1.75);

  const scale = SETTINGS_TREE.flatMap((g) => g.sections.flatMap((s) => s.settings ?? [])).find(
    (s) => s.path === "theme.scale",
  );
  assert.ok(scale, "theme.scale is gone from the settings tree");
  const t = scale.type as { kind: string; min?: number; max?: number };
  assert.equal(t.min, UI_SCALE_MIN, "the control's min and the clamp disagree");
  assert.equal(t.max, UI_SCALE_MAX, "the control's max and the clamp disagree");
});

test("⚠⚠ the setting is no longer marked unapplied — it does something now", () => {
  const scale = SETTINGS_TREE.flatMap((g) => g.sections.flatMap((s) => s.settings ?? [])).find(
    (s) => s.path === "theme.scale",
  );
  assert.equal(scale?.unapplied, undefined, "theme.scale still claims to do nothing");
});

test("⚠ the property is written on the root, normalised", () => {
  const written: Record<string, string> = {};
  const fake = { style: { setProperty: (k: string, v: string) => void (written[k] = v) } };
  applyUiScale(fake, 1.25);
  assert.equal(written[UI_SCALE_VAR], "1.25");
  applyUiScale(fake, 99);
  assert.equal(written[UI_SCALE_VAR], String(UI_SCALE_MAX), "an out-of-range value reached the DOM");
});

/* ── the boundary ─────────────────────────────────────────────────────────── */

test("⛔⛔ NOTHING UNDER render/ SCALES — the schedule is not chrome", () => {
  const offenders = wearers(join(SRC, "render"));
  assert.deepEqual(
    offenders,
    [],
    `these are the SCHEDULE and must never carry ${UI_SCALE_CLASS}:\n  ${offenders.join("\n  ")}`,
  );
});

test("⚠⚠ CONTROL — the same scan DOES find the chrome, so the negative above means something", () => {
  // ⛔ Without this, deleting the class everywhere would make the test above
  // pass. A check that found nothing and a check with nothing to look at are
  // indistinguishable, and this repo has shipped that mistake.
  const found = wearers(join(SRC, "ui"));
  assert.ok(
    found.length >= 4,
    `the scan found only ${found.length} chrome surfaces — it is not reading the tree`,
  );
  // The surfaces the setting's own hint promises: "menus, panels, the rail".
  for (const expected of ["ui/App.tsx", "ui/StatusBar.tsx", "ui/panels/ActivityBar.tsx"]) {
    assert.ok(found.includes(expected), `${expected} stopped scaling with the rest of the chrome`);
  }
});

test("⚠⚠ the three render-backed dock panels are NOT wrapped, and detail IS", () => {
  // The dock is the one place a `render/` view sits next to a `ui/` one, so it
  // is the one place the boundary can be crossed by accident.
  const app = readFileSync(join(SRC, "ui/App.tsx"), "utf8");
  const map = app.slice(app.indexOf("const components = {"));
  const body = map.slice(0, map.indexOf("};") + 2);

  for (const view of ["<ScheduleView />", "<CalendarView />", "<BoardView />"]) {
    const line = body.split("\n").find((l) => l.includes(view)) ?? "";
    assert.ok(line.length, `${view} is no longer in the dock map — re-check this guard`);
    assert.ok(!line.includes(UI_SCALE_CLASS), `${view} is inside a scaled wrapper — that is the schedule`);
  }
  assert.ok(body.includes("UI_SCALE_CLASS"), "the detail panel stopped scaling with the rest of the chrome");
});

/* ── the stylesheet is the other half, and it can drift ───────────────────── */

test("⚠ the stylesheet rule and the constant name the same class", () => {
  const css = readFileSync(join(SRC, "theme/tokens.css"), "utf8");
  assert.ok(
    css.includes(`.${UI_SCALE_CLASS} {`),
    `tokens.css has no rule for .${UI_SCALE_CLASS} — the class is inert and every surface silently stopped scaling`,
  );
  assert.ok(css.includes(`var(${UI_SCALE_VAR}, 1)`), "the rule does not read the property, or lost its fallback");
});

test("⛔⛔ NO position:fixed POPUP IS ZOOMED — zoom rescales the offsets it was placed with", () => {
  /**
   * ⚠⚠ **This assertion is inverted from the one it replaces, and the reason is
   * a measurement.** The first version zoomed `.tooltip` and `.uisel-popup` too,
   * on the scoping note's line that "positioning needs no change". Driven at
   * 1.75 in WebKitGTK: a popup placed at `left: 900` — from the trigger's rect,
   * exactly as `common/Select.tsx` does it — **rendered at 1575**, 675px adrift
   * and 490px off the right edge of a 1400px viewport.
   *
   * `getBoundingClientRect` DOES return post-zoom coordinates, so reading the
   * trigger is right; the popup's own `zoom` then rescales the inline `left`
   * and `top` computed from it. ⛔ **Anyone re-adding these needs a different
   * mechanism, not a different opinion.**
   */
  // ⚠⚠ **COMMENTS STRIPPED FIRST.** Without this the scan reads the docblock
  // above the rule — which NAMES `.tooltip` and `.uisel-popup` in order to
  // explain why they are excluded — and reports them as present. The first run
  // of this assertion failed exactly that way: a guard matching prose rather
  // than declarations, which is the thing `command-register.mjs` warns against
  // in its own header.
  const css = readFileSync(join(SRC, "theme/tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  // ⚠ Built from the constant, not typed out: this assertion hard-coded
  // `--ui-scale` and silently matched nothing the moment the zoom moved to its
  // own variable — a guard that passes by finding zero is the failure mode this
  // file keeps warning about.
  const re = new RegExp(`([^{}]+)\\{[^}]*zoom:\\s*var\\(${UI_SCALE_VAR}`, "g");
  const zoomed = [...css.matchAll(re)].map((m) => m[1].trim());
  assert.ok(zoomed.length > 0, "no rule zooms on the scale variable at all — the scan is measuring nothing");
  const selectors = zoomed.join(" ");
  for (const unsafe of [".tooltip", ".uisel-popup", ".modal-backdrop"]) {
    assert.ok(
      !selectors.includes(unsafe),
      `${unsafe} is zoomed. A position:fixed popup's inline left/top are rescaled by its own zoom — measured 675px of drift at 1.75.`,
    );
  }
  // ✅ `.modal` carries no inline offsets and is centred by the backdrop's
  // flex, which re-centres it at the zoomed size. Measured: 420 → 735, centre
  // offset 0px on both axes.
  assert.ok(selectors.includes(".modal"), ".modal stopped scaling with the chrome it belongs to");
  assert.ok(selectors.includes(".uisel-scale"), ".uisel-scale lost its rule — the popups stopped scaling");
});

test("⚠⚠ each portalled popup zooms an INNER wrapper, never its positioned box", () => {
  /**
   * ⚠ The structural half of the rule above. The stylesheet can say
   * `.uisel-scale` is the zoomed thing; only this says the components actually
   * put it INSIDE the box that carries `left`/`top`, which is the property that
   * makes the coordinates survive.
   *
   * ✅ Measured in a real WebKitGTK window at 1.75: an unzoomed positioned box
   * around a zoomed inner wrapper lands at **0px drift on both axes**, against
   * 675px of drift when the box itself was zoomed.
   */
  for (const file of ["common/Select.tsx", "common/ContextMenu.tsx", "common/Tooltip.tsx"]) {
    const src = readFileSync(join(SRC, file), "utf8");
    assert.ok(src.includes("uisel-scale"), `${file} no longer scales its portal contents`);
    // ⛔ The box that carries the offsets must NOT itself be zoomed.
    assert.ok(
      !/className="[^"]*\buisel-scale\b[^"]*"[^>]*style=\{\{\s*[^}]*\bleft\b/s.test(src),
      `${file} put the scale class on the POSITIONED element — its left/top will be rescaled by the zoom`,
    );
  }
});

test("⛔⛔ THE ZOOM VARIABLE IS NOT `--ui-scale`, WHICH LEAKS INTO THE SCHEDULE", () => {
  /**
   * ⚠⚠ **This shipped and was caught by DRIVING, not by any test here.**
   * `--ui-scale` already existed in `tokens.css` — declared `1`, commented
   * *"chrome only; set by theme engine"*, and read by **seventeen** `calc()`
   * rules that nothing ever activated. Writing it turned them all on, and
   * **`body`'s font-size multiplied by it, which is not chrome**: at 1.75 the
   * GRID CELL font measured 13px → 22.75px, precisely what the setting's hint
   * promises will not happen. ⚠ The old name is DELETED from `tokens.css` now,
   * so this guard defends a name that no longer exists — which is the point.
   *
   * ⚠ The chrome ones compound as well — `.uisel` and `.ui-toggle` multiply by
   * the variable while already sitting inside a zoomed subtree.
   *
   * ⛔ So the two mechanisms must keep two variables, and this is what stops
   * them being merged by somebody tidying up.
   */
  assert.notEqual(UI_SCALE_VAR, "--ui-scale", "the zoom is reading the abandoned calc() variable again");

  const css = readFileSync(join(SRC, "theme/tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  // The body font-size rule must not read OUR variable, whatever it is called.
  const body = css.slice(css.indexOf("\nbody {"));
  const bodyBlock = body.slice(0, body.indexOf("}") + 1);
  assert.ok(
    bodyBlock.includes("font-size"),
    "the body font-size rule moved — re-point this guard before trusting it",
  );
  assert.ok(
    !bodyBlock.includes(UI_SCALE_VAR),
    `body's font-size reads ${UI_SCALE_VAR}, so the chrome scale now cascades into the schedule`,
  );

  // And nothing that contains the schedule may read it either.
  const dock = css.slice(css.indexOf(".dockroot {"));
  assert.ok(
    !dock.slice(0, dock.indexOf("}") + 1).includes(UI_SCALE_VAR),
    `.dockroot reads ${UI_SCALE_VAR} — it contains the schedule`,
  );
});

/**
 * ⛔⛔ **THE GUARD ABOVE NAMES TWO ANCESTORS, AND THERE ARE MORE THAN TWO.**
 * It asserts that `body` and `.dockroot` do not read the zoom. **`.app` is the
 * shell that contains the whole application, schedule included, and it is named
 * nowhere.** Proven by control rather than argued: adding
 * `zoom: var(--chrome-zoom, 1)` to `.app` — which reproduces the exact defect
 * that shipped, the schedule scaling with the chrome — left the FULL suite
 * green at **2693 / 0 / 0**.
 *
 * ⚠⚠ **So this one inverts the question.** A list of ancestors that must NOT
 * read the variable can never be complete: it is the set of routes somebody
 * thought of, which is the sentence the record already carries about this
 * defect. This lists the three selectors that MAY read it and fails on a
 * fourth, so a new reader becomes a decision made in this file rather than a
 * silence.
 *
 * ⚠ **Its own control is built in.** The expectation is a three-element set, so
 * a scan that stopped finding anything — a changed regex, a moved file, a
 * renamed variable — fails here too rather than passing with an empty list.
 *
 * ⚠ Comments are stripped before parsing. `tokens.css` names `--chrome-zoom` in
 * prose above the rules, and this repo has already had one guard let a comment
 * stand in for a definition and mask a real orphan.
 */
test("⛔⛔ EXACTLY THREE SELECTORS READ THE ZOOM — a fourth is a decision, not a silence", () => {
  const css = readFileSync(join(SRC, "theme/tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  // ⚠⚠ NOT `.includes(UI_SCALE_VAR)`. A control that renamed the property to
  // `--chrome-zoom-renamed` left this guard GREEN, because the old name is a
  // PREFIX of the new one — the scan was measuring a substring, not a variable.
  const reads = new RegExp(String.raw`var\(\s*${UI_SCALE_VAR}\s*[,)]`);
  const readers = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => reads.test(m[2]))
    .map((m) => m[1].trim().replace(/\s+/g, " "));

  assert.deepEqual(
    [...readers].sort(),
    [".modal", ".ui-scaled", ".uisel-scale"],
    `a selector reads ${UI_SCALE_VAR} that did not before — if it is an ANCESTOR of the schedule, the schedule now scales with the chrome`,
  );
});
