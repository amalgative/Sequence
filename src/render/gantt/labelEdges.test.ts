/**
 * The Gantt's label-edge pass, split in two (`labelEdges.ts`): the labels' TEXT once per change,
 * the placing and measuring per zoom.
 *
 * ⚠⚠ The claim is that the split changes nothing: the edges — and so the drawn window
 * (`drawnWindow`) — are exactly what the single pass gave, on every bar of the 10,000-row programme
 * and the worked example, at zooms from a fifth of a pixel a day to eighty, for every slot layout.
 * `singlePass` below IS the loop `Gantt.tsx` ran before the split, kept as the reference.
 *
 * ⚠ And that what the split caches is invalidated by what it reads: a renamed row, a §3.5 rule's
 * label, a different slot binding. The Gantt keys the text half on those (`bars`' memo) — pinned
 * against the source at the end.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { labelledBars, labelRightEdges } from "./labelEdges";
import { barLabelPlacements } from "./barLabels";
import { barRect, buildTimescale, type Timescale } from "./timescale";
import { drawnWindow, timelineWindow } from "./viewport";
import { largeSchedule } from "../../../test/perf/largeSchedule";
import { scheduleSheet } from "../../engine/bridge";
import { makeValueReader, resolveFormat, type FormatRule, type RowFormat, type ValueReader } from "../../model/formatting";
import { activeBaseline } from "../../model/baseline";
import { BarLabelsSchema, NAME_COLUMN, type BarLabels } from "../../model/view";
import { demoSheet } from "../../model/factory";
import { buildRowModel } from "../rowModel";
import { useSheetStore } from "../../store/sheetStore";
import type { Sheet } from "../../model";
import { instant } from "../../model/dates";

/** A deterministic stand-in for the canvas's `measureText` — varies by character, so text matters. */
function measure(text: string): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) w += 5 + ((text.charCodeAt(i) * 7) % 5) * 0.37;
  return w;
}

interface Setup {
  sheet: Sheet;
  derived: NonNullable<ReturnType<typeof scheduleSheet>>;
  read: ValueReader;
  rows: { row: { id: string } }[];
  formatOf: (id: string) => RowFormat;
}
/**
 * §4.2's hour precision draws a bar to its MOMENTS (`barRect`'s `startAt`/`finishAt`). Every other
 * task is given a 08:00–16:00 day here, so the split must carry the moments through to the zoom.
 */
function withMoments(derived: NonNullable<ReturnType<typeof scheduleSheet>>): NonNullable<ReturnType<typeof scheduleSheet>> {
  let i = 0;
  const tasks = new Map([...derived.tasks].map(([id, t]) => [id, i++ % 2 ? { ...t, startAt: instant(t.startDay, 480), finishAt: instant(t.finishDay, 959) } : t]));
  return { ...derived, tasks };
}

function setup(sheet: Sheet, moments = false): Setup {
  const derived = moments ? withMoments(scheduleSheet(sheet)!) : scheduleSheet(sheet)!;
  const read = makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet));
  const rows = buildRowModel({ sheet, view: useSheetStore.getState().view, read }).rows;
  const cache = new Map<string, RowFormat>();
  const formatOf = (id: string) => {
    let f = cache.get(id);
    if (!f) {
      f = sheet.formatRules.length || sheet.barOverrides[id] ? resolveFormat(sheet.formatRules, id, read, undefined, sheet.barOverrides[id]).format : {};
      cache.set(id, f);
    }
    return f;
  };
  return { sheet, derived, read, rows, formatOf };
}

/** The pass as `Gantt.tsx` ran it before the split — every label read, placed and measured, per zoom. */
function singlePass(s: Setup, slots: BarLabels, base: Timescale): number[] {
  const edges: number[] = [];
  for (const a of s.rows) {
    const r = s.derived.tasks.get(a.row.id);
    if (!r) continue;
    const fmt = s.formatOf(a.row.id);
    const { x, width } = barRect(base, r.startDay, r.finishDay, r.startAt, r.finishAt);
    for (const label of barLabelPlacements({
      sheet: s.sheet,
      rowId: a.row.id,
      slots,
      box: { x, width, top: 0, height: 0 },
      read: s.read,
      ...(fmt.barLabel !== undefined ? { ruleLabel: fmt.barLabel } : {}),
    })) {
      if (label.maxWidth !== null) continue;
      const w = measure(label.text);
      edges.push(label.align === "center" ? label.x + w / 2 : label.align === "right" ? label.x : label.x + w);
    }
  }
  return edges;
}

const split = (s: Setup, slots: BarLabels, base: Timescale) =>
  labelRightEdges(labelledBars({ sheet: s.sheet, rows: s.rows, derived: s.derived, slots, read: s.read, ruleLabelOf: (id) => s.formatOf(id).barLabel }), base, measure);

const BIG = largeSchedule({ rows: 10_000 });
/** A §3.5 rule that relabels some bars, so the rule-label path is in the comparison. */
function withRuleLabel(sheet: Sheet): Sheet {
  const name = sheet.columns[0]!.id;
  const rule = {
    id: "rul_lbl",
    name: "relabel",
    enabled: true,
    columnIds: [],
    condition: { combinator: "and", conditions: [{ columnId: name, op: "contains", value: "1" }] },
    format: { barLabel: "⚠ LONG LEAD" },
  } as unknown as FormatRule;
  return { ...sheet, formatRules: [...sheet.formatRules, rule] };
}
function slotLayouts(sheet: Sheet): Record<string, BarLabels> {
  const sys = (s: string) => sheet.columns.find((c) => c.system === s)?.id ?? null;
  return {
    default: BarLabelsSchema.parse({}),
    all: BarLabelsSchema.parse({ left: sys("duration"), right: NAME_COLUMN, inside: sys("start"), above: sys("finish") }),
    above: BarLabelsSchema.parse({ right: null, above: NAME_COLUMN }),
    none: BarLabelsSchema.parse({ right: null }),
  };
}

for (const [name, sheet, moments] of [
  ["the 10,000-row programme", withRuleLabel(BIG.sheet), false],
  ["the worked example", withRuleLabel(demoSheet()), false],
  ["the worked example, half its bars drawn to the hour", withRuleLabel(demoSheet()), true],
] as const) {
  test(`the split gives the single pass's edges and drawn window, edge for edge — ${name}`, () => {
    const s = setup(sheet, moments);
    const win = timelineWindow(s.derived)!;
    let compared = 0;
    for (const [layout, slots] of Object.entries(slotLayouts(sheet))) {
      for (const px of [0.2, 1.37, 4, 14, 80]) {
        for (const tiers of [null, { major: "year", minor: "month" }] as const) {
          const base = buildTimescale(win.from, win.to, px, tiers as never, "monday");
          const want = singlePass(s, slots, base);
          const got = split(s, slots, base);
          assert.deepEqual(got, want, `${layout} at ${px} px/day`);
          assert.deepEqual(drawnWindow(win, got, px), drawnWindow(win, want, px));
          compared += want.length;
        }
      }
    }
    assert.ok(compared > (name.startsWith("the 10") ? 100_000 : 50), `compared ${compared} edges`);
  });
}

/* ── what the text half caches, and what must invalidate it ─────────────────────────────────── */

const SMALL = largeSchedule({ rows: 600 });
const edgesFor = (sheet: Sheet, slots: BarLabels = BarLabelsSchema.parse({})) => {
  const s = setup(sheet);
  const base = buildTimescale(timelineWindow(s.derived)!.from, timelineWindow(s.derived)!.to, 4, null, "monday");
  return split(s, slots, base);
};

test("renaming a bar's row moves its label's edge — and only that one", () => {
  const before = edgesFor(SMALL.sheet);
  const target = SMALL.leafIds[37]!;
  const name = SMALL.sheet.columns[0]!.id;
  const renamed = {
    ...SMALL.sheet,
    rows: SMALL.sheet.rows.map((r) => (r.id === target ? { ...r, cells: { ...r.cells, [name]: `${String(r.cells[name])} — with a much longer name` } } : r)),
  };
  const after = edgesFor(renamed);
  const moved = after.map((e, i) => (e !== before[i] ? i : -1)).filter((i) => i >= 0);
  assert.equal(moved.length, 1, `one edge moved, not ${moved.length}`);
  assert.ok(after[moved[0]!]! > before[moved[0]!]!, "the longer name ends further right");
});

test("a §3.5 rule's bar label, and editing it, move the edges it applies to", () => {
  const before = edgesFor(SMALL.sheet);
  const labelled = withRuleLabel(SMALL.sheet);
  const withRule = edgesFor(labelled);
  assert.notDeepEqual(withRule, before, "the rule's label replaced the right-hand captions it matches");
  const edited = {
    ...labelled,
    formatRules: labelled.formatRules.map((r) => (r.id === "rul_lbl" ? { ...r, format: { barLabel: "⚠ LONG LEAD — CHECK WITH THE SUPPLIER" } } : r)),
  };
  assert.notDeepEqual(edgesFor(edited), withRule, "an edited rule label moves them again");
});

test("re-binding a slot moves the edges", () => {
  const sheet = SMALL.sheet;
  assert.notDeepEqual(edgesFor(sheet, slotLayouts(sheet).above), edgesFor(sheet, slotLayouts(sheet).default));
});

/**
 * ⚠⚠ WORK — the per-ZOOM half reads no values at all. That is the whole gain: the wheel zoom runs
 * it every frame, and before the split every frame read and formatted every label of the programme.
 */
test("⚠⚠ WORK — a zoom frame reads no values; the text half reads at most one per slot per bar", () => {
  const s = setup(BIG.sheet);
  let reads = 0;
  const read: ValueReader = (rowId, columnId) => {
    reads++;
    return s.read(rowId, columnId);
  };
  const slots = slotLayouts(BIG.sheet).all;
  const bars = labelledBars({ sheet: s.sheet, rows: s.rows, derived: s.derived, slots, read, ruleLabelOf: (id) => s.formatOf(id).barLabel });
  assert.ok(reads <= 4 * bars.length, `the text half read ${reads} values for ${bars.length} bars`);
  reads = 0;
  const win = timelineWindow(s.derived)!;
  for (const px of [2, 3, 4]) labelRightEdges(bars, buildTimescale(win.from, win.to, px, null, "monday"), measure);
  assert.equal(reads, 0, `three zoom frames read ${reads} values`);
});

test("the Gantt keys the label TEXT on what it reads, and the per-zoom edges on the zoom", () => {
  const src = readFileSync("src/render/gantt/Gantt.tsx", "utf8");
  const depsOf = (from: string, to: string): string[] => {
    const start = src.indexOf(from);
    const end = src.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `found ${from}`);
    const body = src.slice(start, end);
    const open = body.lastIndexOf("[");
    return body.slice(open + 1, body.indexOf("]", open)).split(",").map((d) => d.trim());
  };
  const text = depsOf("const bars = useMemo(", "const labelRightEdges = useMemo(");
  for (const d of ["derived", "rows", "sheet", "barLabels", "readValue", "barFormats"]) {
    assert.ok(text.includes(d), `the label-text memo's dependencies [${text.join(", ")}] are missing ${d}`);
  }
  const zoom = depsOf("const labelRightEdges = useMemo(", "const window_ = useMemo(");
  for (const d of ["bars", "pxPerDay", "programmeWindow", "chosenTiers", "weekStart"]) {
    assert.ok(zoom.includes(d), `the edge memo's dependencies [${zoom.join(", ")}] are missing ${d}`);
  }
  assert.ok(!zoom.includes("sheet"), "the per-zoom half no longer reads the sheet — it reads `bars`");
});
