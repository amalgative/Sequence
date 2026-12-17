/**
 * The critical path tools' Gantt lens (2026-10-03) — which bars and links stay bright under
 * "Highlight critical path" and "Trace drivers / successors", and the two engine walks the trace
 * reads (`drivingPathBack`, `drivenForward`).
 *
 * ⚠ Every test names the row or link that must be MUTED as well as the ones that must be bright:
 * a lens that brightened everything would pass any "these are bright" assertion.
 * ⚠ Proved red by breaking the source — see the report that landed this file.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { schedule } from "../../engine/schedule/schedule";
import { DEFAULT_CALENDAR } from "../../engine/calendar/calendar";
import { drivenForward, drivingPathBack } from "../../engine/schedule/drivingPath";
import type { ScheduleInput } from "../../engine/schedule/types";
import { edgeKey, visibleLinks } from "./linkVisibility";
import { MUTED_ALPHA, ganttEmphasis, linkEmphasisAlpha, rowEmphasisAlpha } from "./emphasis";

const HERE = dirname(fileURLToPath(import.meta.url));

const base = {
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-01-05",
} satisfies Omit<ScheduleInput, "tasks">;

/**
 *   ex ─→ bl ─→ rebar ─→ pour ─→ cure          the critical route (Excavate → … → Cure)
 *          └─→ inspect ──┘                     near-critical: 1 day of float into pour (NON-driving)
 *   ex ─→ order                                 slack: drives nothing, float to the finish
 *   ex ─→ cure  (non-driving FS)                a non-driving link between two CRITICAL rows
 */
function fixture() {
  return schedule({
    ...base,
    tasks: [
      { id: "ex", durationDays: 5 },
      { id: "bl", durationDays: 2, predecessors: [{ from: "ex", type: "FS", lagDays: 0 }] },
      { id: "rebar", durationDays: 6, predecessors: [{ from: "bl", type: "FS", lagDays: 0 }] },
      { id: "inspect", durationDays: 5, predecessors: [{ from: "bl", type: "FS", lagDays: 0 }] },
      {
        id: "pour",
        durationDays: 1,
        predecessors: [
          { from: "rebar", type: "FS", lagDays: 0 },
          { from: "inspect", type: "FS", lagDays: 0 },
        ],
      },
      {
        id: "cure",
        durationDays: 7,
        predecessors: [
          { from: "pour", type: "FS", lagDays: 0 },
          { from: "ex", type: "FS", lagDays: 0 },
        ],
      },
      { id: "order", durationDays: 3, predecessors: [{ from: "ex", type: "FS", lagDays: 0 }] },
    ],
  });
}

test("the control: the fixture really is split into critical, near-critical and slack", () => {
  const r = fixture();
  for (const id of ["ex", "bl", "rebar", "pour", "cure"]) assert.equal(r.tasks.get(id)!.critical, true, `${id} should be critical`);
  assert.equal(r.tasks.get("inspect")!.critical, false);
  assert.equal(r.tasks.get("inspect")!.totalFloat, 1, "inspect is the NEAR-critical row — one day of float");
  assert.equal(r.tasks.get("order")!.critical, false);
  assert.equal(r.tasks.get("pour")!.explanation.drivingPredecessor?.id, "rebar", "rebar, not inspect, drives pour");
  assert.equal(r.tasks.get("cure")!.explanation.drivingPredecessor?.id, "pour", "ex → cure is NOT the driver");
});

// ── the engine walks ────────────────────────────────────────────────────────

test("⚠⚠ drivingPathBack walks the driving predecessors back to the start, earliest first", () => {
  const r = fixture();
  const path = drivingPathBack(r, "cure");
  assert.deepEqual(path.map((h) => h.id), ["ex", "bl", "rebar", "pour", "cure"]);
  assert.equal(path[0].type, undefined, "the first hop is driven by nothing");
  assert.equal(path[4].type, "FS");
});

test("⚠⚠ ONE reader with 'Why is this date?' — every hop's driver IS the engine's drivingPredecessor", () => {
  // The panel names `explanation.drivingPredecessor`; the trace must name the same row at every hop.
  const r = fixture();
  for (const target of ["cure", "pour", "inspect", "order", "bl"]) {
    const path = drivingPathBack(r, target);
    for (let i = 1; i < path.length; i++) {
      const d = r.tasks.get(path[i].id)!.explanation.drivingPredecessor!;
      assert.equal(path[i - 1].id, d.id, `${target}: hop ${i} disagrees with the explanation`);
      assert.equal(path[i].lagDays, d.lagDays);
    }
    assert.equal(r.tasks.get(path[0].id)!.explanation.drivingPredecessor, undefined, `${target}: the walk stopped early`);
    assert.equal(path[path.length - 1].id, target, `${target}: the traced row is last`);
  }
});

test("drivingPathBack of an unknown row is empty, of a first row is just that row", () => {
  const r = fixture();
  assert.deepEqual(drivingPathBack(r, "nope"), []);
  assert.deepEqual(drivingPathBack(r, "ex").map((h) => h.id), ["ex"]);
});

test("⚠ drivenForward follows EVERY driving branch, not the tightest one", () => {
  const r = fixture();
  const f = drivenForward(r, "bl");
  // bl drives rebar AND inspect (inspect's only predecessor). inspect drives nothing — pour is rebar's.
  assert.deepEqual(new Set(f.rows), new Set(["bl", "rebar", "inspect", "pour", "cure"]));
  assert.equal(f.rows[0], "bl");
  assert.ok(f.edges.some(([a, b]) => a === "bl" && b === "inspect"), "the slacker branch was dropped");
  assert.ok(!f.edges.some(([a, b]) => a === "inspect" && b === "pour"), "a NON-driving link was followed");
  assert.ok(!f.rows.includes("order"), "a row bl does not drive was included");
});

// ── Highlight critical path ─────────────────────────────────────────────────

test("⚠⚠ highlight: critical bars bright, the near-critical and slack bars muted", () => {
  const e = ganttEmphasis({ result: fixture(), highlightCritical: true, trace: null })!;
  for (const id of ["ex", "bl", "rebar", "pour", "cure"]) assert.equal(rowEmphasisAlpha(e, id), 1, `${id} was muted`);
  assert.equal(rowEmphasisAlpha(e, "inspect"), MUTED_ALPHA, "the near-critical bar stayed bright");
  assert.equal(rowEmphasisAlpha(e, "order"), MUTED_ALPHA, "the slack bar stayed bright");
});

test("⚠⚠ highlight: only critical DRIVING links stay bright — not a non-driving link between critical rows", () => {
  const e = ganttEmphasis({ result: fixture(), highlightCritical: true, trace: null })!;
  for (const [a, b] of [["ex", "bl"], ["bl", "rebar"], ["rebar", "pour"], ["pour", "cure"]]) {
    assert.equal(linkEmphasisAlpha(e, edgeKey(a, b)), 1, `${a}→${b} was muted`);
  }
  assert.equal(linkEmphasisAlpha(e, edgeKey("ex", "cure")), MUTED_ALPHA, "a non-driving link between two critical rows was brightened");
  assert.equal(linkEmphasisAlpha(e, edgeKey("bl", "inspect")), MUTED_ALPHA, "a link into a near-critical row was brightened");
  assert.equal(linkEmphasisAlpha(e, edgeKey("inspect", "pour")), MUTED_ALPHA);
  assert.equal(linkEmphasisAlpha(e, edgeKey("ex", "order")), MUTED_ALPHA);
  assert.equal(e.links.size, 4, "exactly the four critical driving links");
});

test("nothing on — nothing is muted (the ordinary Gantt)", () => {
  const e = ganttEmphasis({ result: fixture(), highlightCritical: false, trace: null });
  assert.equal(e, null);
  assert.equal(rowEmphasisAlpha(e, "order"), 1);
  assert.equal(linkEmphasisAlpha(e, edgeKey("ex", "order")), 1);
  assert.ok(MUTED_ALPHA > 0 && MUTED_ALPHA < 0.5, "muted is present but clearly subordinate — never hidden");
});

// ── Trace drivers / successors ──────────────────────────────────────────────

test("⚠⚠ trace drivers of cure: exactly drivingPathBack's rows and hops bright, everything else muted", () => {
  const r = fixture();
  const e = ganttEmphasis({ result: r, highlightCritical: false, trace: { rowId: "cure", direction: "drivers" } })!;
  assert.deepEqual([...e.rows].sort(), drivingPathBack(r, "cure").map((h) => h.id).sort());
  assert.deepEqual(
    [...e.links].sort(),
    [edgeKey("ex", "bl"), edgeKey("bl", "rebar"), edgeKey("rebar", "pour"), edgeKey("pour", "cure")].sort(),
  );
  assert.equal(rowEmphasisAlpha(e, "inspect"), MUTED_ALPHA);
  assert.equal(linkEmphasisAlpha(e, edgeKey("ex", "cure")), MUTED_ALPHA, "the non-driving ex→cure link is not a driver");
});

test("⚠ trace drivers of a NON-critical row follows its own chain, critical or not", () => {
  const e = ganttEmphasis({ result: fixture(), highlightCritical: false, trace: { rowId: "inspect", direction: "drivers" } })!;
  assert.deepEqual([...e.rows].sort(), ["bl", "ex", "inspect"]);
  assert.equal(rowEmphasisAlpha(e, "rebar"), MUTED_ALPHA, "a critical row OFF the traced chain must be muted");
});

test("⚠ trace successors of bl: every row it drives, every branch, and nothing upstream", () => {
  const e = ganttEmphasis({ result: fixture(), highlightCritical: false, trace: { rowId: "bl", direction: "successors" } })!;
  assert.deepEqual([...e.rows].sort(), ["bl", "cure", "inspect", "pour", "rebar"]);
  assert.equal(rowEmphasisAlpha(e, "ex"), MUTED_ALPHA, "a driver of bl is not something bl pushes");
  assert.equal(linkEmphasisAlpha(e, edgeKey("bl", "inspect")), 1);
  assert.equal(linkEmphasisAlpha(e, edgeKey("inspect", "pour")), MUTED_ALPHA, "inspect does not drive pour");
});

test("⚠⚠ a trace WINS over the highlight; a trace of a row no longer scheduled falls back to it", () => {
  const r = fixture();
  const both = ganttEmphasis({ result: r, highlightCritical: true, trace: { rowId: "inspect", direction: "drivers" } })!;
  assert.equal(rowEmphasisAlpha(both, "inspect"), 1, "the traced near-critical row must be bright");
  assert.equal(rowEmphasisAlpha(both, "cure"), MUTED_ALPHA, "the highlight leaked through the trace");
  const gone = ganttEmphasis({ result: r, highlightCritical: true, trace: { rowId: "deleted", direction: "drivers" } })!;
  assert.equal(rowEmphasisAlpha(gone, "cure"), 1, "a dangling trace must not grey every bar");
  assert.equal(rowEmphasisAlpha(gone, "order"), MUTED_ALPHA);
});

test("⚠ the chain mode reads the same walks the trace does (one reader)", () => {
  // `visibleLinks`'s 'chain' mode is drivers + successors of the selection — the trace's two sets.
  const r = fixture();
  const chain = visibleLinks({ result: r, mode: "chain", selectedRowId: "rebar" });
  const drivers = ganttEmphasis({ result: r, highlightCritical: false, trace: { rowId: "rebar", direction: "drivers" } })!;
  const succ = ganttEmphasis({ result: r, highlightCritical: false, trace: { rowId: "rebar", direction: "successors" } })!;
  assert.deepEqual([...chain].sort(), [...new Set([...drivers.links, ...succ.links])].sort());
});

// ── the canvas reads it ─────────────────────────────────────────────────────

test("⛔ the Gantt multiplies every bar's and link's alpha by the lens, and draws the bright links in any link mode", () => {
  const src = readFileSync(join(HERE, "Gantt.tsx"), "utf8");
  assert.match(src, /const rowAlpha = \(a\.contextOnly \? 0\.4 : 1\) \* rowEmphasisAlpha\(emphasis, a\.row\.id\)/);
  // ⚠ No bar fill may fall back to the context-only alpha alone — that would draw a muted row bright.
  assert.doesNotMatch(src, /globalAlpha = \(?a\.contextOnly \? 0\.4 : 1\)?/, "a bar paint ignores the lens");
  assert.match(src, /const mute = linkEmphasisAlpha\(emphasis, key\)/);
  assert.equal((src.match(/s\.alpha \* mute/g) ?? []).length, 4, "both link strokes and both arrowheads take the lens");
  assert.match(src, /if \(emphasis\) for \(const k of emphasis\.links\) shown\.add\(k\)/);
});

test("trace direction 'both' spotlights upstream drivers and downstream driven chain while muting unrelated tasks", () => {
  const r = fixture();
  const both = ganttEmphasis({ result: r, highlightCritical: false, trace: { rowId: "rebar", direction: "both" } })!;
  for (const id of ["ex", "bl", "rebar", "pour", "cure"]) {
    assert.equal(rowEmphasisAlpha(both, id), 1, `${id} should be spotlighted`);
  }
  assert.equal(rowEmphasisAlpha(both, "order"), MUTED_ALPHA, "slack branch 'order' should stay muted");
  assert.equal(rowEmphasisAlpha(both, "inspect"), MUTED_ALPHA, "non-driving 'inspect' should stay muted");
  assert.equal(linkEmphasisAlpha(both, edgeKey("ex", "bl")), 1);
  assert.equal(linkEmphasisAlpha(both, edgeKey("bl", "rebar")), 1);
  assert.equal(linkEmphasisAlpha(both, edgeKey("rebar", "pour")), 1);
  assert.equal(linkEmphasisAlpha(both, edgeKey("ex", "order")), MUTED_ALPHA);
});
