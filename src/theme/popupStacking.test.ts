import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

/**
 * ⚠⚠ **TWO FILES PICK z-indexes FOR THE SAME ROOT STACKING CONTEXT AND NEITHER
 * KNOWS THE OTHER EXISTS.** That is the root cause, not any one number.
 *
 * `common/Select.tsx`, `common/Tooltip.tsx` and `common/ContextMenu.tsx` all
 * `createPortal(..., document.body)`, and every one of them is `position: fixed`.
 * So they do not nest — **they compete in the ROOT stacking context**, where the
 * only thing that orders them is `z-index`. One of the competitors is in a
 * **vendored** file this repo may not edit:
 *
 *   `theme/tokens.css`            `.uisel-popup`, `.tooltip`, `.menubar`, `.modal-backdrop`
 *   `licensing/ui/licensing.css`  `.lic-overlay` — `inset: 0`, **opaque**, vendored
 *
 * ⚠ `.uisel-popup` was **300**, under `.tooltip` (9000) and under `.lic-overlay`
 * (9999). Found in **Draft** by driving its AppImage; Draft and Redline both
 * moved to 10000 before this repo did.
 *
 * ⚠⚠ **THE GATE HALF IS LATENT HERE AND THE COMMENT THAT TRAVELLED WITH THE FIX
 * GOT THAT WRONG.** Redline's fix comment claims *"its gate has a language
 * chooser for the same reason Draft's does"* — false for Redline and false for
 * us. `main.tsx` passes no `languageChooser`, and `LicenseGate.tsx` states it:
 * *"Redline and Sequence pass nothing and render nothing."* **This file therefore
 * asserts the ORDERING, which is true in both worlds, rather than a story about a
 * chooser, which is true in neither.** A guard written against the wrong reason
 * goes stale the moment the reason changes.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const TOKENS = join(HERE, "tokens.css");
const LICENSING = join(HERE, "..", "licensing", "ui", "licensing.css");
const CONTEXT_MENU = join(HERE, "..", "common", "ContextMenu.tsx");

/**
 * ⚠⚠ **COMMENTS ARE STRIPPED FIRST, AND THIS IS NOT THEORETICAL HERE.** The
 * comment now sitting above `.uisel-popup`'s declaration NAMES 9000, 9999, 300
 * and 321 in order to explain them. A reader that does not strip first will
 * happily parse the number out of the prose describing the bug.
 *
 * ⚠ Draft hit exactly this: its first draft of this guard read the `9999` quoted
 * inside the new comment and **failed a correct fix**.
 */
const stripCss = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * ⚠⚠ **THE KNOWN POSITIVE. A sweep that has not re-found one is broken and you
 * cannot tell** — this repo's most repeated instrument lesson, and the stripper
 * is the instrument every assertion below depends on.
 */
test("⚠⚠ CONTROL — the comment stripper actually removes a number in a comment", () => {
  const fixture = `.a { z-index: 1; }
/* a comment naming z-index: 99999 and .lic-overlay 9999 */
.b {
  /* z-index: 88888 */
  z-index: 2;
}`;
  const stripped = stripCss(fixture);
  assert.ok(!stripped.includes("99999"), "the single-line comment survived stripping");
  assert.ok(!stripped.includes("88888"), "the in-rule comment survived stripping");
  assert.ok(stripped.includes("z-index: 1"), "the stripper ate real code");
  assert.ok(stripped.includes("z-index: 2"), "the stripper ate real code");
});

/** The `z-index` of a rule, read from comment-stripped source. */
function zIndexOf(file: string, selector: string): number {
  const css = stripCss(readFileSync(file, "utf8"));
  const re = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`);
  const rule = css.match(re);
  assert.ok(rule, `${selector} not found in ${file} — the selector was renamed, or the rule was deleted`);
  const z = rule[1].match(/z-index:\s*(\d+)/);
  assert.ok(z, `${selector} in ${file} has no z-index. If that is deliberate, this guard needs rewriting, not deleting`);
  return Number(z[1]);
}

test("⚠⚠ the Select popup out-stacks BOTH things that portal above it", () => {
  const popup = zIndexOf(TOKENS, ".uisel-popup");
  const tooltip = zIndexOf(TOKENS, ".tooltip");
  const overlay = zIndexOf(LICENSING, ".lic-overlay");

  assert.ok(
    popup > tooltip,
    `.uisel-popup (${popup}) must sit ABOVE .tooltip (${tooltip}).\n` +
      "  A list somebody opened ON PURPOSE must not paint under a hover hint.",
  );
  assert.ok(
    popup > overlay,
    `.uisel-popup (${popup}) must sit ABOVE .lic-overlay (${overlay}).\n` +
      "  ⚠ .lic-overlay is VENDORED (licensing/ui/licensing.css) and is inset:0 with an OPAQUE\n" +
      "    background, so a list losing to it does not merely overlap — it vanishes, and the\n" +
      "    trigger focuses with nothing on screen. That reads as a DEAD CONTROL, not a z-index bug.\n" +
      "  ⚠ Latent today: main.tsx passes no languageChooser, so nothing of ours opens a list\n" +
      "    inside the gate. It becomes real the day it does — which is why it is guarded now.",
  );
});

/**
 * ⚠⚠ **THE SECOND DOOR — CLOSED 2026-08-29, and it is the half a sibling could
 * never have found.** `ContextMenu.tsx` carries the same `.uisel-popup` class
 * **and sets `z-index` INLINE**, where a class cannot reach it. So lifting
 * `.uisel-popup` 300 → 10000 moved the Select list and **left the context menu
 * exactly where it was**, at 320/321, still under `.tooltip`.
 *
 * ⚠⚠ **THIS DOCBLOCK CLAIMED `ContextMenu.tsx` EXISTED IN NO OTHER APP. THAT WAS
 * FALSE AND THE DEFECT IS FAMILY-WIDE.** It is in all five: Redline, Draft,
 * Record and Build carry it at `src/ui/common/ContextMenu.tsx`, and only
 * Sequence's sits at `src/common/`, because `ui/common/` moved out from under
 * `ui/` here on 2026-08-24. **The probe checked ONE path and read "absent" four
 * times** — a negative from one probe, believed, for the second time in one
 * session. ⚠ Corrected by a peer session that read its own tree.
 *
 * ⚠⚠ **AND THE CORRECTED MEASUREMENT IS WORSE THAN THE CLAIM IT REPLACED: all
 * four siblings sit at `320`/`321` with their `.tooltip` at 9000, so every one
 * has this door OPEN** — and Redline and Draft both moved `.uisel-popup` to
 * 10000 believing that closed it. **The inline value is not in the stylesheet
 * their guard reads.**
 *
 * ⚠ Editing Sequence's copy is sanctioned by its fork header — *"Sequence owns
 * this copy and may diverge freely — that is the decision, not a lapse"* — not by
 * the file being unshared.
 *
 * ⚠⚠ **THAT HEADER ALSO SAYS TO RECORD DIVERGENCE IN `SHARED_UI.md`, AND WHEN
 * THIS WAS WRITTEN NO SUCH FILE EXISTED IN ANY OF THE FIVE REPOSITORIES** — a
 * dangling pointer in the very header that authorises this edit.
 * ✅ **CLOSED 2026-08-29 by ruling G**: the file exists at the workspace root,
 * it is GENERATED, and `src/sharedUiIndex.test.ts` now fails if any
 * `SHARED_UI.md` reference in this repo stops resolving. **Corrected here rather
 * than annotated below, so a reader does not meet the falsehood first.**
 *
 * ⚠ This test was written to WATCH the gap and now asserts its CLOSURE. Kept
 * rather than deleted, because the direction nobody watches is the regression —
 * *a stale exemption is a hole nobody is watching*, and so is a deleted one.
 */

/**
 * ⚠⚠ **JS/JSX COMMENTS STRIPPED FIRST, FOR THE SAME REASON THE CSS IS.** The
 * comment now above those two declarations names **320**, **321**, 9000, 9999 and
 * 10000 in order to explain them. ⚠ The current regex requires a literal
 * `zIndex:` prefix, so it would not match prose today — **but that is a property
 * of the regex, not of the file**, and the next person to loosen it would
 * silently start reading the history out of the comment. Strip first; do not rely
 * on a narrow pattern to stay narrow.
 */
const stripJs = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

test("⚠⚠ CONTROL — the JS stripper removes a zIndex written inside a comment", () => {
  const fixture = `<div style={{ zIndex: 11 }} />
/* this comment says zIndex: 77777 and it must not be read */
{/* JSX form: zIndex: 88888 */}
<div style={{ zIndex: 22 }} />`;
  const stripped = stripJs(fixture);
  const found = [...stripped.matchAll(/zIndex:\s*(\d+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(found, [11, 22], `the stripper let a commented zIndex through: ${found.join(", ")}`);
});

test("⚠⚠ the context menu out-stacks the tooltip AND the Select list — the second door", () => {
  const inline = [...stripJs(readFileSync(CONTEXT_MENU, "utf8")).matchAll(/zIndex:\s*(\d+)/g)].map((m) =>
    Number(m[1]),
  );
  assert.equal(
    inline.length,
    2,
    `ContextMenu.tsx should set exactly two inline z-indexes (backdrop, menu) — found ${inline.length}. ` +
      "A third means a new layer nobody has ordered against the rest.",
  );

  const tooltip = zIndexOf(TOKENS, ".tooltip");
  const popup = zIndexOf(TOKENS, ".uisel-popup");
  const [backdrop, menu] = inline;

  assert.ok(
    Math.min(...inline) > tooltip,
    `the context menu (${inline.join("/")}) must sit ABOVE .tooltip (${tooltip}).\n` +
      "  ⚠⚠ This is the door a stylesheet fix cannot reach: the value is INLINE, so\n" +
      "     changing .uisel-popup moves the Select list and leaves this behind.",
  );
  assert.ok(
    backdrop > popup,
    `the context-menu backdrop (${backdrop}) must sit ABOVE .uisel-popup (${popup}), not level with it.\n` +
      "  ⚠ A TIE resolves by DOM order, which is not a decision anybody wrote down.",
  );
  assert.ok(
    menu > backdrop,
    `the menu (${menu}) must sit above its own click-away backdrop (${backdrop}), or it cannot be clicked.`,
  );
});

/**
 * ⚠⚠ **EVERY INLINE `zIndex` IN THE TREE IS A DECISION, AND THIS IS THE REGISTER
 * OF THEM.** Pinning `ContextMenu`'s two numbers would have caught `ContextMenu`
 * — the one already found. This catches **the next one**, which is the only
 * thing worth building after a defect has been fixed.
 *
 * ⚠ An inline z-index is not banned and must not be: `Grid.tsx`'s small values
 * order frozen panes **inside the grid's own stacking context**, where they are
 * correct and the root scale is irrelevant. **What is refused is a new one
 * arriving without a stated reason.**
 *
 * ⚠⚠ **THE ROOT-CONTEXT TEST IS NOT "is it a big number", IT IS "does any
 * ancestor create a stacking context".** Measured in the running app rather than
 * reasoned about: `#root` and the app shell create none, so anything
 * `position: fixed` under them competes directly with `.tooltip` (9000),
 * `.lic-overlay` (9999) and `.uisel-popup` (10000).
 *
 * ⚠⚠ **AND `elementFromPoint` IS THE WRONG INSTRUMENT FOR THIS ENTIRE CLASS** —
 * a lesson from the Draft session, which drove it. `.tooltip` is
 * `pointer-events: none`, so that call answers *"what receives the pointer"*, not
 * *"what is painted"*, and it reports the covered element as being on top.
 * **It makes the defect look absent.** ⚠ It also makes the defect worse than it
 * reads: the covered menu stayed **clickable while invisible** — it looked dead
 * and was not.
 *
 * ⚠ **Comment lines are skipped by PREFIX, never stripped.** In JS the stripper
 * is the riskier half: eating from `//` also eats the `//` inside a URL, and
 * over-stripping **HIDES a site**, which is a false green. Prefix-matching can
 * drop a line it should have read, but it cannot delete code.
 *
 * ## ⚠⚠ THE LAYERING, AND A "DEFECT" IN IT THAT WAS NOT ONE
 *
 *   `.menubar` 50 → `OutputPreview` 60 → `.modal-backdrop` 100 →
 *   `CommandPalette` 200 → `.tooltip` 9000 → `.lic-overlay` 9999 →
 *   `.uisel-popup` 10000 → context menu 10001 / 10002
 *
 * ⚠⚠ **`OutputPreview` WAS FILED AS A DEFECT AND IT IS CORRECT.** The reasoning
 * was: its own comment says the artifact goes *"over everything"* while 60 puts
 * it under four things — a claim and a number disagreeing in adjacent lines.
 * **The claim was read too literally.** *Over everything* means over the
 * application chrome, and at 60 it does cover `.menubar` at 50.
 *
 * ⚠⚠ **AND RAISING IT WOULD HAVE SHIPPED A REAL DEFECT.** `saveArtifact` opens
 * the IN-APP chooser; `<FileDialog />` renders at **App level, a SIBLING of
 * `<OutputPreview />`**, on `.modal-backdrop` (100). So the save chooser opened
 * FROM the preview sits above it **because** the preview is 60. Lift the preview
 * over `.tooltip` and that chooser renders **underneath it, invisible** —
 * breaking artifact export, which is §12's whole point.
 *
 * ⚠ Everything above the preview is either a modal that SHOULD out-stack it or a
 * transient popup that MUST: it renders its own `<Select>`, whose list portals to
 * `document.body` at 10000. **A tooltip inside a dialog has to be visible too**,
 * which is why `.tooltip` sits above every modal surface rather than below them.
 *
 * ⚠⚠ **The transferable part: a comment claiming primacy is not a z-index bug.**
 * The ContextMenu defect was real because a value was overridden INLINE where the
 * class could not reach it; this one only looked the same from the outside.
 * **Price the fix before believing the finding** — the fix is where this one died.
 */
const Z_REGISTER: Record<string, { values: number[]; why: string }> = {
  "common/ContextMenu.tsx": {
    values: [10001, 10002],
    why: "backdrop + menu, ROOT context, deliberately above .uisel-popup (10000) so no tie resolves by DOM order",
  },
  "render/grid/ColumnFilterPopover.tsx": {
    values: [120],
    why: "fixed column quick-filter popover in ROOT context, above .menubar (50) and .modal-backdrop (100), below .tooltip (9000) and .uisel-popup (10000) so its own <Select> operator list paints above it",
  },
  "render/ResourceLoadPane.tsx": {
    values: [2, 1, 1],
    why: "sticky capacity heatmap corner header and period/resource sticky headers inside the pane's own overflow scroller",
  },
  "render/board/BoardView.tsx": {
    values: [20],
    why: "lane-options popover anchored inside BoardView (`position: relative`), above board lane cards inside the dock pane stacking context; card-fields now portals to document.body with .uisel-popup",
  },
  "render/board/MoodboardView.tsx": {
    values: [20, 900, 899, 30, 100],
    why: "sticky file-drop banner above cards (20), equal-spacing and alignment snap guides above cards (900/899) inside the canvas transform context, floating mini-map navigator inside the canvas wrapper (30), and Pin-Up Compare overlay modal (100, matching .modal-backdrop above .menubar 50 and below .tooltip 9000 / CommandPalette 200). Frames, shapes, cards, swatches, and pins now share unified dynamic z values via model/moodboard.ts.",
  },
  "render/calendar/CalendarView.tsx": {
    values: [2],
    why: "week-row bottom-edge resize handle inside the calendar grid scroller (2), so dragging day-card height works cleanly across cell borders while staying below menus and dialogs",
  },
  "render/grid/Grid.tsx": {
    // Two z-index 2 values moved with `GroupHeaderRow` into `GroupHeaderRow.tsx` and two more with `GridRow` into `GridRow.tsx`.
    values: [3, 4, 3],
    why: "grid header sticky gutter (3), drop indicator (4), and summary footer sticky corner gutter (3) above frozen summary cells (2), ordered INSIDE the grid's own stacking context",
  },
  "render/grid/GridRow.tsx": {
    values: [2, 2],
    why: "row WBS gutter and cell fill handle, extracted from `Grid.tsx` inside the grid's own stacking context",
  },
  "render/grid/GroupHeaderRow.tsx": {
    values: [2, 2],
    why: "group-header sticky gutter and shared `stickyStyleFor` helper, extracted from `Grid.tsx` inside the grid's own stacking context",
  },
  "render/gantt/UnderlayControl.tsx": {
    values: [20],
    why: "§6.6's Gantt-underlay popover, PORTALLED to document.body (so the ROOT context) and fixed under its toolbar button — above the dock panes (auto) it drops over, BELOW .menubar (50), .modal-backdrop (100) and every transient popup, so the page picker and a Select opened from it cover it",
  },
  "ui/FindReplacePanel.tsx": {
    values: [30],
    why: "the Find and replace dialog — NOT modal, fixed over the grid's corner in the ROOT context (the shell makes none): above the dock panes (auto) and the Gantt underlay popover (20), BELOW .menubar (50) so a menu opened beside it drops over it, and below .modal-backdrop (100) so a dialog opened while it is up covers it",
  },
  "ui/LevellingReview.tsx": {
    values: [30],
    why: "the levelling review (0.6.6) — NOT modal, so the Gantt's ghost bars and the load chart stay visible; Find and replace's layer for Find and replace's reason: above the dock panes (auto) and the underlay popover (20), BELOW .menubar (50) and .modal-backdrop (100), so a menu, a dialog and its own Select popups (10000) all cover it",
  },
  "ui/MenuBar.tsx": {
    values: [50],
    why: "the bar's dropdown matches .menubar (50) inside the bar's own stacking context",
  },
  "ui/MenuItem.tsx": {
    values: [60],
    why: "nested submenu inside the menu bar's own stacking context, extracted from `MenuBar.tsx`",
  },
  "ui/CommandPalette.tsx": {
    values: [200],
    why: "the modal scrim, above .modal-backdrop (100) so the palette covers an open dialog, and BELOW the transient popups — CORRECT, see the layering note below",
  },
  "ui/SearchPanel.tsx": {
    values: [200],
    why: "§19's search box — the command palette's scrim and layer, for the palette's reason: it covers an open dialog and sits BELOW the transient popups",
  },
  "ui/DashboardView.tsx": {
    values: [60],
    why: "§12.2's open dashboard — the report view's and OutputPreview's layer, for their reason: above .menubar (50), BELOW .modal-backdrop (100)",
  },
  "ui/MyWorkView.tsx": {
    values: [60],
    why: "§7.7's My Work & cross-sheet workload view — the report/dashboard layer: above .menubar (50), BELOW .modal-backdrop (100)",
  },
  "ui/ReportView.tsx": {
    values: [60],
    why: "§12.1's open report — the OutputPreview's layer for the same reason: above .menubar (50), BELOW .modal-backdrop (100) so a dialog opened over it is not hidden",
  },
  "ui/ScenarioCompareView.tsx": {
    values: [60],
    why: "Compare scenarios — the report, dashboard and snapshot views' layer: above .menubar (50), BELOW .modal-backdrop (100) so a dialog opened over it is not hidden",
  },
  "ui/SnapshotView.tsx": {
    values: [60],
    why: "§12.3's frozen snapshot — the report and dashboard views' layer, mounted after them so one opened from a live view sits over it; BELOW .modal-backdrop (100)",
  },
  "ui/AutomationQuestions.tsx": {
    values: [70],
    why: "§11's catch-up and paused-run questions — above the report, dashboard and snapshot views (60) so an open view cannot hide a question nothing runs without; BELOW .modal-backdrop (100)",
  },
  "ui/FormatPainterBanner.tsx": {
    values: [80],
    why: "Copy formatting's armed notice (2026-10-07) — the transient notice's layer and for its reasons: position: fixed in the ROOT context, over the views it tells you to click, BELOW every dialog and popup. Drawn higher up the window than the transient notice, so the two never overlap",
  },
  "ui/TransientNotice.tsx": {
    values: [80],
    why: "the drag notice with Undo (2026-10-03), position: fixed in the ROOT context — above the dock panes, .menubar (50) and the full-window views (60/70) so it is never hidden behind the surface it reports on, and BELOW .modal-backdrop (100), the palette (200) and every transient popup, so a dialog or a tooltip covers it",
  },
  "ui/WelcomeTour.tsx": {
    values: [150],
    why: "the welcome tour's overlay (2026-10-03), position: fixed in the ROOT context — above .modal-backdrop (100) so Help ▸ Take the tour is not hidden behind an open dialog, BELOW the palette (200) and every transient popup; the spotlight and callout order by DOM inside its own context",
  },
  "ui/OutputPreview.tsx": {
    values: [60],
    why: "the artifact scrim, above .menubar (50) and BELOW .modal-backdrop (100) — load-bearing, see the layering note below",
  },
};

/**
 * ⚠⚠ **THE REPO ROOT, NOT `src/` — and this gate walked `src/` only until a peer
 * session pointed at it.**
 *
 * ⚠⚠ **It is the exact TWIN of a fault committed the same day**: ruling G's fork
 * sweep also walked `src/`, and therefore could not see `mcp-server/server.mjs`
 * — the NINTH forked file, which `ROADMAP.md` had named all along. **A sweep that
 * takes its SCOPE from where you expect the answer inherits your expectation.**
 *
 * ⚠ The gap was measured EMPTY when it was closed — no inline `zIndex` exists
 * outside `src/` today, across 14 files. **That is not a reason to leave it open:**
 * `mcp-server/` is precisely where the other blind spot was hiding, and an
 * unguarded empty region is how a first instance arrives unnoticed.
 *
 * ⚠ `src-tauri` is skipped for cost, not coverage — it is Rust plus a build
 * `target/` of thousands of files, and carries no TS or JSX at all.
 */
const ROOT = join(HERE, "..", "..");
// ⚠ `.claude` (2026-10-02): agent worktrees at `.claude/worktrees/<id>/` are whole copies of the repo.
const SKIP = new Set(["node_modules", ".git", "dist", "src-tauri", ".vite", "coverage", ".claude"]);

function walkRepo(exts: RegExp, out: string[] = [], dir: string = ROOT): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walkRepo(exts, out, p);
    else if (exts.test(e.name) && !/\.test\.[cm]?[jt]sx?$/.test(e.name)) out.push(p);
  }
  return out;
}

test("⚠⚠ every inline z-index is in the register — a new one is a decision, not a default", () => {
  const SRC = join(HERE, "..");
  const files = walkRepo(/\.[cm]?[jt]sx?$/);

  // VACUITY CONTROLS — an empty walk would make every assertion below pass free.
  assert.ok(files.length > 100, `walked only ${files.length} files — this gate is not reading the tree`);
  // ⚠ And it must actually leave `src/` — the fault this walk was widened to fix
  // would otherwise reappear silently the next time someone edits the walker.
  assert.ok(
    files.some((f) => !f.startsWith(SRC + "/")),
    "the walk found nothing outside src/ — it has been narrowed back, which is the exact regression this widening exists to prevent",
  );

  const found: Record<string, number[]> = {};
  for (const f of files) {
    let inBlock = false;
    const hits: number[] = [];
    for (const line of readFileSync(f, "utf8").split("\n")) {
      const t = line.trimStart();
      if (inBlock) {
        if (t.includes("*/")) inBlock = false;
        continue;
      }
      if (t.startsWith("/*") || t.startsWith("{/*")) {
        if (!line.includes("*/")) inBlock = true;
        continue;
      }
      if (t.startsWith("//") || t.startsWith("*")) continue;
      const m = line.match(/zIndex:\s*(\d+)/);
      // ⚠ FILE ORDER, never sorted: sorting would make "the backdrop is below its
      // own menu" true by construction, an assertion that cannot fail.
      if (m) hits.push(Number(m[1]));
    }
    if (hits.length) found[relative(SRC, f)] = hits;
  }

  assert.deepEqual(
    Object.fromEntries(Object.entries(found).sort()),
    Object.fromEntries(Object.entries(Z_REGISTER).map(([k, v]) => [k, v.values]).sort()),
    "The inline z-indexes in the tree are not the ones on the register.\n" +
      "  A NEW one: add it with a reason saying which stacking context it competes in.\n" +
      "  ⚠ Check that first — `#root` and the app shell create NO stacking context, so a\n" +
      "    `position: fixed` element under them lands in the ROOT context against\n" +
      "    .tooltip (9000), .lic-overlay (9999) and .uisel-popup (10000).\n" +
      "  A CHANGED one: if the layering moved on purpose, move the register with it.",
  );
});

/**
 * ⚠⚠ **A REGISTER ACCEPTS ANY NUMBER THE MOMENT SOMEBODY WRITES A REASON FOR IT.**
 * That is the register's job and also its hole: the mutant it cannot catch is a
 * NEW component carrying `.uisel-popup` with `zIndex: 400`, duly registered.
 * The set matches, the reason reads fine, and the element renders **below the
 * class it is wearing**.
 *
 * ⚠⚠ **THIS RULE AIMS AT THE MECHANISM INSTEAD** — an inline value BELOW what the
 * element's own class declares. **That is exactly the ContextMenu defect**: it
 * carried `.uisel-popup` and overrode it inline at 321, a tenth of the class's
 * value, where no stylesheet fix could reach it. *(The idea is the Draft
 * session's, which hit the same defect and closed the class rather than the
 * instance.)*
 *
 * ⚠ **Not a ban on overriding.** Going ABOVE the class is how the context menu
 * legitimately sits over the Select list. **What is refused is going below** —
 * wearing a class for its look while silently discarding its layer.
 *
 * ⚠ **Its limit, stated:** the association is proximity — an inline `zIndex`
 * within a short window after a `className` naming a z-indexed class. A style
 * object far from its `className`, or one assembled from a variable, is invisible
 * to it. **It raises the floor; it does not close the class.**
 */
test("⚠⚠ no element sets an inline z-index BELOW the class it is wearing", () => {
  const css = stripCss(readFileSync(TOKENS, "utf8"));
  const classZ = new Map<string, number>();
  for (const m of css.matchAll(/\.([a-z][\w-]*)\s*\{([^}]*)\}/g)) {
    const z = m[2].match(/z-index:\s*(\d+)/);
    if (z) classZ.set(m[1], Number(z[1]));
  }
  assert.ok(classZ.size >= 3, `read only ${classZ.size} z-indexed classes from tokens.css`);

  /** ⚠ The control: the rule must catch the defect as it actually shipped. */
  const check = (source: string) => {
    const lines = stripJs(source).split("\n");
    const bad: string[] = [];
    lines.forEach((line, i) => {
      const cn = line.match(/className="([^"]+)"/);
      if (!cn) return;
      const declared = cn[1]
        .split(/\s+/)
        .map((c) => classZ.get(c))
        .filter((z): z is number => typeof z === "number");
      if (!declared.length) return;
      const ceiling = Math.max(...declared);
      for (let j = i; j < Math.min(i + 12, lines.length); j++) {
        if (j > i && /className="/.test(lines[j])) break;
        const z = lines[j].match(/zIndex:\s*(\d+)/);
        if (z && Number(z[1]) < ceiling) bad.push(`${cn[1]} declares ${ceiling}, inline sets ${z[1]}`);
      }
    });
    return bad;
  };

  assert.deepEqual(
    check(`<div className="uisel-popup context-menu" style={{ position: "fixed", zIndex: 321 }} />`),
    ["uisel-popup context-menu declares 10000, inline sets 321"],
    "CONTROL FAILED — the rule cannot see the defect exactly as it shipped, so a green run means nothing",
  );
  assert.deepEqual(
    check(`<div className="uisel-popup" style={{ zIndex: 10002 }} />`),
    [],
    "CONTROL FAILED — going ABOVE the class must be allowed; that is how the context menu sits over the Select list",
  );

  // ⚠ Repo root, for the same reason as the register above. Still `.tsx` only:
  // this rule needs a `className` beside a style object, which is JSX.
  const offenders: string[] = [];
  for (const p of walkRepo(/\.tsx$/)) {
    for (const b of check(readFileSync(p, "utf8"))) offenders.push(`${relative(ROOT, p)}: ${b}`);
  }

  assert.deepEqual(
    offenders,
    [],
    "An element wears a class for its look and silently discards its layer.\n" +
      "  ⚠ An inline style beats the stylesheet, so the guard reading the CSS measures a value\n" +
      "    that is NOT in force — which is how the context menu sat under the tooltip while\n" +
      "    two sibling apps believed a `.uisel-popup` change had fixed it.\n" +
      "  Raise the inline value, or stop carrying the class.\n  " +
      offenders.join("\n  "),
  );
});

/**
 * ## ⚠⚠ THE HELP DIALOGS' LAYER — `--lic-help-z`, AND WHY SEQUENCE LEAVES IT UNSET
 *
 * The licensing module's Help dialogs (About, the licence, Acknowledgements) carry
 * `.lic-overlay.lic-help`, whose layer is `var(--lic-help-z, 9999)` — a HOST setting added
 * 2026-10-07, because Draft measured its in-app save chooser opening BEHIND the opaque overlay
 * when "Save a copy" asked for it.
 *
 * ⚠⚠ **Sequence does not have that defect, and setting the variable here would cost something.**
 * Measured in the dev build with a fake shell: "Save a copy" calls `sequenceHost.saveTextAs`, which
 * asks the SYSTEM's save window (`pickSaveAnyFile` → `@tauri-apps/plugin-dialog`'s `save`) and
 * mounts no `.filedlg` at all — a separate window, above every layer of this page. Pulling the Help
 * layer below `.modal-backdrop` (100) would buy nothing, and would put an About box opened from the
 * macOS system bar BEHIND an open dialog: the system bar is not covered by the page's backdrop, so
 * Help ▸ About can be chosen with any dialog open. The Help dialog is portalled to `<body>` on every
 * platform (the test below), so this number competes in the ROOT context everywhere.
 * Probe: `tools/probes/a11y-chooser.steps.mjs`, part 5.
 *
 * ⚠ So this holds the DECISION and its PREMISE together: if `saveTextAs` ever moves onto the in-app
 * chooser (as `platform/file.ts`'s saves did), this fails, and `--lic-help-z` must then be set below
 * the chooser's `.modal-backdrop` — with the macOS case above re-decided.
 */
test("⚠⚠ the Help dialogs sit above every dialog — because their Save a copy opens no in-app chooser", () => {
  const help = stripCss(readFileSync(LICENSING, "utf8")).match(/\.lic-overlay\.lic-help\s*\{[^}]*z-index:\s*var\(--lic-help-z,\s*(\d+)\)/);
  assert.ok(help, ".lic-overlay.lic-help no longer reads var(--lic-help-z, …) — the licensing module changed how a host sets the Help layer (its spec.md §6.4)");

  // Every stylesheet in the repo that SETS the variable (reading it is `var(--lic-help-z, …)`: no colon).
  const sets = walkRepo(/\.css$/).flatMap((f) =>
    [...stripCss(readFileSync(f, "utf8")).matchAll(/--lic-help-z\s*:\s*(\d+)/g)].map((m) => ({ file: relative(ROOT, f), z: Number(m[1]) })),
  );
  assert.ok(sets.length <= 1, `--lic-help-z is set in ${sets.length} places — one decision, one place: ${JSON.stringify(sets)}`);
  const layer = sets[0]?.z ?? Number(help[1]);

  // The premise: Save a copy asks the SYSTEM's save window.
  const host = readFileSync(join(HERE, "..", "licensing", "sequenceHost.ts"), "utf8");
  const save = host.slice(host.indexOf("async saveTextAs("), host.indexOf("async quit("));
  assert.ok(save.length > 50, "sequenceHost.saveTextAs not found — the reader is broken");
  assert.match(save, /pickSaveAnyFile\(/, "saveTextAs no longer asks pickSaveAnyFile");
  assert.doesNotMatch(
    save,
    /requestFilePaths?\b|fileDialogAvailable/,
    "⚠⚠ saveTextAs now asks the IN-APP chooser. The Help dialog it is called from sits at " +
      `${layer}, above the chooser's .modal-backdrop — set --lic-help-z below it, and re-decide this test.`,
  );
  const ipc = readFileSync(join(HERE, "..", "ipc", "commands.ts"), "utf8");
  const pick = ipc.slice(ipc.indexOf("export async function pickSaveAnyFile"));
  assert.match(pick.slice(0, pick.indexOf("\n}")), /await saveDialog\(/, "pickSaveAnyFile no longer opens the system's save window");
  assert.match(ipc, /import \{[^}]*\bsave as saveDialog\b[^}]*\} from "@tauri-apps\/plugin-dialog"/, "saveDialog is no longer the plugin's save");

  // The decision: a Help dialog covers every modal surface of the application.
  const under: Record<string, number> = {
    ".modal-backdrop": zIndexOf(TOKENS, ".modal-backdrop"),
    WelcomeTour: Z_REGISTER["ui/WelcomeTour.tsx"].values[0],
    CommandPalette: Z_REGISTER["ui/CommandPalette.tsx"].values[0],
  };
  for (const [name, z] of Object.entries(under)) {
    assert.ok(
      layer > z,
      `the Help dialogs (${layer}) must sit ABOVE ${name} (${z}) — opened from the macOS system bar they are drawn in the ROOT context, over whatever is open`,
    );
  }
});

/**
 * ## ⛔ THE HELP DIALOG IS PORTALLED OUT OF `.menubar`
 *
 * `MenuBar` raises the licensing module's Help dialog, and until 2026-10-07 MOUNTED it there too —
 * inside `.menubar`, whose `position: relative; z-index: 50` makes it a stacking context. The
 * dialog's 9999 (above) therefore ordered it only among the bar's own children, and in the root it
 * stood at 50: the window-wide surfaces registered above the bar — the automation question (70), a
 * drag's notice with Undo and Copy formatting's armed notice (80) — were drawn OVER an open About
 * box, and the automation question took clicks through its opaque overlay. Driven and screenshotted:
 * `tools/probes/a11y-help-over-dialog.steps.mjs`. (`common/Dialog`, which the bar's calendar and
 * baseline dialogs use, already portals.)
 *
 * ⚠ Held two ways: the PREMISE (the bar is a context below surfaces that can be up when Help opens),
 * so this test is re-read rather than deleted if the bar stops being one; and the FIX, read off
 * comment-stripped JSX: the one `<HelpDialog` in `MenuBar.tsx` is the first argument of a
 * `createPortal(…, document.body)`.
 */
test("⛔ the Help dialog is portalled to <body> — mounted in .menubar (50) the notices at 70–80 drew over it", () => {
  const bar = zIndexOf(TOKENS, ".menubar");
  const above = ["ui/AutomationQuestions.tsx", "ui/TransientNotice.tsx", "ui/FormatPainterBanner.tsx"].map((f) => ({ f, z: Z_REGISTER[f].values[0] }));
  assert.ok(
    above.some(({ z }) => z > bar),
    `the premise moved: no non-modal root surface sits above .menubar (${bar}) — ${JSON.stringify(above)}. Re-decide whether the Help dialog still needs its portal`,
  );

  /** The `<HelpDialog … />` uses in `source`, and whether one is portalled to <body>. */
  const read = (source: string) => {
    const js = stripJs(source);
    const uses = js.match(/<HelpDialog\b/g)?.length ?? 0;
    // ⚠ `[\s\S]*?` and not `[^>]*`: a prop carries a generic (`querySelector<HTMLElement>`).
    const portalled = /createPortal\(\s*<HelpDialog\b[\s\S]*?\/>\s*,\s*document\.body\s*,?\s*\)/.test(js);
    return { uses, portalled };
  };
  assert.deepEqual(
    read(`{help && <HelpDialog kind={help} onClose={() => setHelp(null)} />}`),
    { uses: 1, portalled: false },
    "CONTROL FAILED — the reader cannot see the dialog mounted in place, as it shipped",
  );
  assert.deepEqual(
    read(`{help && createPortal(<HelpDialog kind={help} onClose={() => setHelp(null)} />, document.body)}`),
    { uses: 1, portalled: true },
    "CONTROL FAILED — the reader cannot see a portalled dialog",
  );

  const menuBar = readFileSync(join(HERE, "..", "ui", "MenuBar.tsx"), "utf8");
  const got = read(menuBar);
  assert.equal(got.uses, 1, `MenuBar.tsx renders <HelpDialog ${got.uses} times — this reads one`);
  assert.ok(
    got.portalled,
    "MenuBar.tsx renders <HelpDialog in place: inside .menubar's stacking context its 9999 reaches the root as " +
      `${bar}, and the notices at ${above.map((a) => a.z).join("/")} draw over the About box. createPortal it to document.body.`,
  );
});

test(".tooltip wraps long descriptions instead of overflowing its max-width box", () => {
  const css = stripCss(readFileSync(TOKENS, "utf8"));
  const block = css.match(/\.tooltip\s*\{([^}]*)\}/);
  assert.ok(block, ".tooltip rule must exist in tokens.css");
  const body = block[1]!;
  assert.match(body, /white-space:\s*normal/, ".tooltip must wrap multi-word descriptions cleanly");
  assert.doesNotMatch(body, /white-space:\s*nowrap/, ".tooltip must not force nowrap inside a fixed max-width box");
  assert.match(body, /overflow-wrap:\s*break-word/, ".tooltip should break overly long unbroken tokens");
});
