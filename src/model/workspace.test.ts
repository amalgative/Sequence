import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MENU_IDS, menuIdFor } from "./menus";
import {
  defaultWorkspace,
  isApplicableDock,
  parseWorkspace,
  RAIL_DEFAULT_WIDTH,
  RAIL_MAX_WIDTH,
  RAIL_MIN_WIDTH,
  resolveVisible,
  unknownIds,
  WorkspaceSchema,
} from "./workspace";

const panels = [
  { id: "schedule" },
  { id: "detail" },
  { id: "quality" },
  { id: "baselines" },
];

test("a profile saved before workspaces existed gets a usable default", () => {
  const w = defaultWorkspace();
  assert.ok(w.dock.panels.includes("schedule"), "the default must open the programme");
  assert.equal(w.rail.open, null, "and must not force a drawer open");
  assert.deepEqual(w.menus.hidden, []);
});

test("⚠ a half-written or newer-build workspace parses to the default, never throws", () => {
  // A profile is DATA (invariant 5): hand-edited, half-entered, or written by a
  // later version. Throwing here takes the shell down as a profile is applied.
  assert.deepEqual(parseWorkspace(undefined), defaultWorkspace());
  assert.deepEqual(parseWorkspace({ dock: { panels: ["nonsense"] } }), defaultWorkspace());
  assert.deepEqual(parseWorkspace("not an object"), defaultWorkspace());
  assert.deepEqual(parseWorkspace({ dock: { detailHeight: 40 } }), defaultWorkspace());
});

test("a workspace saved before the rail had a width still parses", () => {
  // The migration case. Every profile on disk today predates `rail.width`, and
  // one that threw would take the shell down as the profile is applied.
  const old = { rail: { hidden: [], order: [], open: "rules" }, menus: { hidden: [], order: [] } };
  const parsed = parseWorkspace(old);
  assert.equal(parsed.rail.width, RAIL_DEFAULT_WIDTH);
  assert.equal(parsed.rail.open, "rules", "and the rest of the rail survived");
});

test("⚠ a rail width outside the bounds is CORRECTED, not honoured", () => {
  // A drawer restored at 4000px is a shell with no dock and no obvious way back
  // — the same failure `isApplicableDock` guards against for an empty dock.
  assert.equal(parseWorkspace({ rail: { width: 4000 } }).rail.width, RAIL_DEFAULT_WIDTH);
  assert.equal(parseWorkspace({ rail: { width: 2 } }).rail.width, RAIL_DEFAULT_WIDTH);
  assert.equal(parseWorkspace({ rail: { width: -1 } }).rail.width, RAIL_DEFAULT_WIDTH);
});

test("⚠ a non-numeric rail width is corrected rather than throwing", () => {
  // `.catch` rather than a bare default: a hand-edited `"320px"` must not take
  // the whole workspace down with it.
  assert.equal(parseWorkspace({ rail: { width: "320px" } }).rail.width, RAIL_DEFAULT_WIDTH);
  assert.equal(parseWorkspace({ rail: { width: null } }).rail.width, RAIL_DEFAULT_WIDTH);
});

test("a rail width inside the bounds is kept exactly", () => {
  // The control for the two tests above — clamping must not mean ignoring.
  assert.equal(parseWorkspace({ rail: { width: 480 } }).rail.width, 480);
  assert.equal(parseWorkspace({ rail: { width: RAIL_MIN_WIDTH } }).rail.width, RAIL_MIN_WIDTH);
  assert.equal(parseWorkspace({ rail: { width: RAIL_MAX_WIDTH } }).rail.width, RAIL_MAX_WIDTH);
});

test("the shipped rail width sits inside its own bounds", () => {
  // Cheap, and it catches the three constants being edited apart from each other.
  assert.ok(RAIL_DEFAULT_WIDTH >= RAIL_MIN_WIDTH && RAIL_DEFAULT_WIDTH <= RAIL_MAX_WIDTH);
  assert.equal(defaultWorkspace().rail.width, RAIL_DEFAULT_WIDTH);
});

test("⚠ hiding is recorded as HIDDEN, so a panel added later shows up in old profiles", () => {
  // The whole reason this is not a list of visible ids. A profile saved today
  // must not freeze the product at today's panel set — the same additive rule
  // `reconcileSystemColumns` follows for §2.3's columns.
  const saved = WorkspaceSchema.parse({ rail: { hidden: ["quality"] } });
  const later = [...panels, { id: "resources" }];
  const shown = resolveVisible(later, saved.rail).map((p) => p.id);
  assert.deepEqual(shown, ["schedule", "detail", "baselines", "resources"]);
  assert.ok(shown.includes("resources"), "a panel added after the profile was saved must appear");
});

test("an explicit order wins, and unlisted ids keep their natural order AFTER it", () => {
  const v = { hidden: [], order: ["baselines", "detail"] };
  assert.deepEqual(
    resolveVisible(panels, v).map((p) => p.id),
    ["baselines", "detail", "schedule", "quality"],
  );
});

test("⚠ two unlisted ids keep their order relative to each other", () => {
  // Ranking both at MAX_SAFE_INTEGER makes them tie, and a tie-break that read
  // the wrong way would shuffle every panel nobody has ever reordered.
  const v = { hidden: [], order: ["baselines"] };
  assert.deepEqual(
    resolveVisible(panels, v).map((p) => p.id),
    ["baselines", "schedule", "detail", "quality"],
  );
});

test("no order at all leaves the list exactly as it came in", () => {
  // The control for every assertion above: the feature costs nothing unused.
  assert.deepEqual(
    resolveVisible(panels, { hidden: [], order: [] }),
    panels,
  );
});

test("⚠ an id this build has never heard of is REPORTED, not silently dropped", () => {
  // Invariant 8. A profile from a newer build names panels this one lacks;
  // pruning them quietly degrades the profile, and re-saving makes it permanent.
  const saved = WorkspaceSchema.parse({ rail: { hidden: ["quality", "timesheets"] } });
  assert.deepEqual(unknownIds(saved.rail.hidden, panels), ["timesheets"]);
  // And it stays in the stored list rather than being edited out.
  assert.ok(saved.rail.hidden.includes("timesheets"));
});

test("⚠ an empty dock is treated as unset, never applied", () => {
  // Applying it would leave a blank shell with no obvious way back — the same
  // thing `toggleDockPanel` already refuses to do.
  assert.equal(isApplicableDock(defaultWorkspace().dock), true, "the control");
  assert.equal(isApplicableDock({ panels: [], active: null, detailHeight: 0.26 }), false);
});

test("⚠ the detail pane's height is a FRACTION, and out-of-range is refused", () => {
  // Pixels would restore a pane taller than the window when a profile saved on a
  // large display is applied on a laptop — §3.5's `barHeight` lesson, again.
  assert.ok(defaultWorkspace().dock.detailHeight <= 1);
  assert.equal(WorkspaceSchema.safeParse({ dock: { detailHeight: 1.5 } }).success, false);
  assert.equal(WorkspaceSchema.safeParse({ dock: { detailHeight: 0.5 } }).success, true);
});

test("an unknown field is refused rather than carried", () => {
  // `.strict()`, like the rest of the model's schemas: a typo'd key that parsed
  // silently would read as a setting that does nothing.
  assert.equal(WorkspaceSchema.safeParse({ dock: { panels: ["schedule"], nope: 1 } }).success, false);
});

// ---------------------------------------------------------------------------
// The two lists the resolver serves must not drift — D11
// ---------------------------------------------------------------------------

test("⚠ every top-level menu has an id, and every id names a real menu", () => {
  // The menus are declared twice — as React structures in `MenuBar.tsx` and as
  // ids in `menus.ts` — because the conductor has to be able to name one
  // (invariant 9) and cannot import the React file. Two lists is two chances to
  // drift, so this compares them against the SOURCE rather than trusting care.
  const bar = readFileSync(new URL("../ui/MenuBar.tsx", import.meta.url), "utf8");
  // Top-level menu labels sit at two-space indentation inside `MENUS`.
  const labels = [...bar.matchAll(/^    label: "([^"]+)",$/gm)].map((m) => m[1]);
  assert.ok(labels.length >= 9, `expected the menu bar's labels, found ${labels.length}`);

  for (const label of labels) {
    assert.ok(menuIdFor(label), `menu "${label}" is on screen with no id — a profile cannot name it`);
  }
  for (const m of MENU_IDS) {
    assert.ok(labels.includes(m.label), `MENU_IDS names "${m.label}", which the menu bar does not render`);
  }
});

test("⚠ a menu the id list has never heard of stays VISIBLE", () => {
  // The failure mode worth choosing deliberately: if the two lists drift, the
  // product must over-show rather than under-show. A menu that vanished because
  // an id was missing would look like a bug in the menu, not in a registry.
  assert.equal(menuIdFor("Nonexistent"), undefined);
});

test("DockLayoutSchema preserves optional splitRatio for Grid/Split/Gantt profile restore", async () => {
  const { DockLayoutSchema } = await import("./workspace");
  assert.equal(DockLayoutSchema.parse({ panels: ["schedule"], active: "schedule", splitRatio: 0.45 }).splitRatio, 0.45);
  assert.equal(DockLayoutSchema.parse({ panels: ["schedule"], active: "schedule", splitRatio: 0 }).splitRatio, 0);
  assert.equal(DockLayoutSchema.parse({ panels: ["schedule"], active: "schedule", splitRatio: 1 }).splitRatio, 1);
  assert.equal(DockLayoutSchema.parse({ panels: ["schedule"], active: "schedule", splitRatio: null }).splitRatio, null);
  assert.equal(DockLayoutSchema.parse({ panels: ["schedule"], active: "schedule" }).splitRatio, undefined);
});
