/**
 * §6.5's Milestone Map and §6.6's media, as drawn — the pure half (`output/milestoneMap.ts`).
 *
 * ⛔ The rule every test here leans on: **x is the engine's, y is the map's.** A marker's place
 * ACROSS the page is computed from `derived` on every draw; its place DOWN is the map's saved
 * fraction. Each test below reads the answer from an independent source — the engine's own day
 * index, the op actually drawn — rather than from the layout object it is checking, because a test
 * that compares a layout to itself passes with the behaviour removed.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet, appendRow, createRow, createScheduleSheet } from "../model/factory";
import { fromDayIndex, toDayIndex } from "../model/dates";
import type { ScheduleResult } from "../engine/schedule/types";
import { scheduleSheet } from "../engine/bridge";
import type { Sheet } from "../model";
import { MilestoneMapSchema, MediaSchema, type MilestoneMap } from "../model/milestoneMap";
import { serialize, deserialize } from "../io/amsq";
import { bytesToImageSrc, encodePng } from "./image";
import { estimateTextWidth } from "./draw";
import {
  autoFractions,
  fractionAt,
  snapMarkerFraction,
  logicLines,
  MAP_COLOURS,
  mapDate,
  mapFrame,
  mapItems,
  mapTiers,
  milestoneMapPage,
  type MapItem,
  type MilestoneMapLayout,
} from "./milestoneMap";
import { pagesToPdf } from "./pdf";

const FAMILY = "Liberation Sans";

/**
 * The worked example plus three milestones, each there for one reason:
 * - "Formwork ready" — mid-way, so logic runs from it to "Substructure complete" THROUGH hidden tasks;
 * - "Formwork inspected" — the SAME day as it, so the auto layout must stack the two in lanes;
 * - "Pour signed off" — linked DIRECTLY from it, the one solid (non-dashed) logic line.
 */
function fixture(): Sheet {
  const sheet = demoSheet();
  const col = (sys: string) => sheet.columns.find((c) => c.system === sys)!.id;
  const name = sheet.columns[0].id;
  const rows = [...sheet.rows];
  const byName = (n: string) => rows.find((r) => r.cells[name] === n)!;
  const ready = appendRow(rows, { [name]: "Formwork ready", [col("duration")]: "0", [col("predecessors")]: [`${byName("Rebar and formwork").id}:FS:0`] }, byName("Substructure").id);
  rows.push(ready);
  rows.push(appendRow(rows, { [name]: "Formwork inspected", [col("duration")]: "0", [col("predecessors")]: [`${byName("Rebar and formwork").id}:FS:0`] }, byName("Substructure").id));
  rows.push(appendRow(rows, { [name]: "Pour signed off", [col("duration")]: "0", [col("predecessors")]: [`${ready.id}:FS:0`] }, byName("Substructure").id));
  // The pour now waits on the new milestone, so the chain is Formwork ready → … → Substructure complete.
  byName("Pour slab").cells[col("predecessors")] = [`${ready.id}:FS:0`];
  return { ...sheet, rows };
}

const idOf = (sheet: Sheet, n: string) => String(sheet.rows.find((r) => r.cells[sheet.columns[0].id] === n)!.id);
const blankMap = (patch: Partial<MilestoneMap> = {}): MilestoneMap => MilestoneMapSchema.parse({ id: "mmp_test", name: "Board map", ...patch });
const draw = (sheet: Sheet, map: MilestoneMap): MilestoneMapLayout => milestoneMapPage({ sheet, derived: scheduleSheet(sheet), map, family: FAMILY });

/** A real, embeddable 4 × 3 PNG — the only form the PDF writer prints. */
const PNG = bytesToImageSrc(encodePng(new Uint8Array(4 * 3 * 3).fill(200), 4, 3));
const picture = (rowId: string, id = "med_one") => MediaSchema.parse({ id, rowId, name: "Slab photo", src: PNG, width: 4, height: 3, bytes: 80 });

/** The drawn diamond for a row: the polygon op tagged with its marker, and its centre. */
function diamondCentre(layout: MilestoneMapLayout, rowId: string): { x: number; y: number } {
  const op = layout.page.ops.find((o) => o.op === "polygon" && o.from === `marker:${rowId}`);
  assert.ok(op && op.op === "polygon", `no diamond drawn for ${rowId}`);
  const xs = op.points.map((p) => p[0]);
  const ys = op.points.map((p) => p[1]);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

test("⛔ date → x: a milestone's diamond is drawn at the centre of the ENGINE's day for it", () => {
  const sheet = fixture();
  const derived = scheduleSheet(sheet)!;
  const layout = draw(sheet, blankMap());
  for (const n of ["Formwork ready", "Substructure complete"]) {
    const id = idOf(sheet, n);
    const day = derived.tasks.get(id)!.startDay;
    // Independent of the layout's own marker object: the scale, the engine's day, and the op drawn.
    const expected = layout.lanes.x + (day - layout.from) * layout.pxPerDay + layout.pxPerDay / 2;
    assert.ok(Math.abs(diamondCentre(layout, id).x - expected) < 1e-6, `${n}: drawn at ${diamondCentre(layout, id).x}, its day is at ${expected}`);
  }
  // And later is further right — the control that the two are not both at one place.
  const a = diamondCentre(layout, idOf(sheet, "Formwork ready")).x;
  const b = diamondCentre(layout, idOf(sheet, "Substructure complete")).x;
  assert.ok(b > a + layout.pxPerDay * 5, `the later milestone is not to the right: ${a} vs ${b}`);
});

test("⚠ a phase is a SPAN from its start day to the end of its finish day, not a point", () => {
  const sheet = fixture();
  const derived = scheduleSheet(sheet)!;
  const layout = draw(sheet, blankMap());
  const sub = idOf(sheet, "Substructure");
  const t = derived.tasks.get(sub)!;
  const bar = layout.page.ops.find((o) => o.op === "rect" && o.from === `marker:${sub}`);
  assert.ok(bar && bar.op === "rect", "the phase drew no bar");
  assert.ok(Math.abs(bar.x - (layout.lanes.x + (t.startDay - layout.from) * layout.pxPerDay)) < 1e-6);
  assert.ok(Math.abs(bar.x + bar.w - (layout.lanes.x + (t.finishDay + 1 - layout.from) * layout.pxPerDay)) < 1e-6, "inclusive finish");
});

test("⛔⛔ a row's date change moves its marker AND its picture — and neither moves up or down", () => {
  const sheet0 = fixture();
  // ⚠ A MID-programme milestone: the last one sits at the right edge, where its picture is set to
  //   its left instead (the edge flip, tested below) — a discrete jump this test is not about.
  const done = idOf(sheet0, "Formwork ready");
  const map = blankMap({ markers: { [done]: { y: 0.3 } } });
  const sheet1 = { ...sheet0, media: [picture(done)] };
  const before = draw(sheet1, map);

  // Lengthen the first task by five working days. Nothing on the map is touched.
  const dur = sheet1.columns.find((c) => c.system === "duration")!.id;
  const later: Sheet = { ...sheet1, rows: sheet1.rows.map((r) => (r.cells[sheet1.columns[0].id] === "Excavate" ? { ...r, cells: { ...r.cells, [dur]: "10d" } } : r)) };
  const after = draw(later, map);

  const d0 = diamondCentre(before, done);
  const d1 = diamondCentre(after, done);
  const moved = scheduleSheet(later)!.tasks.get(done)!.startDay - scheduleSheet(sheet1)!.tasks.get(done)!.startDay;
  assert.ok(moved > 0, "control: the change did move the milestone in the schedule");
  assert.ok(d1.x > d0.x, `the marker did not move right: ${d0.x} → ${d1.x}`);
  assert.ok(Math.abs(d1.y - d0.y) < 1e-6, "the marker moved up or down — the date must never do that");

  const img = (l: MilestoneMapLayout) => l.page.ops.find((o) => o.op === "image" && o.from === "media:med_one");
  const i0 = img(before);
  const i1 = img(after);
  assert.ok(i0 && i0.op === "image" && i1 && i1.op === "image", "the picture was not drawn");
  // ⚠ By the SAME distance as its marker: it is anchored to the row, not parked at the old place.
  assert.ok(Math.abs(i1.x - i0.x - (d1.x - d0.x)) < 1e-6, `picture moved ${i1.x - i0.x}, marker moved ${d1.x - d0.x}`);
  assert.ok(Math.abs(i1.y - i0.y) < 1e-6, "the picture moved up or down");
});

test("⛔ y is the map's: a saved fraction places the marker in the lane band, and fractionAt reads only y", () => {
  const sheet = fixture();
  const id = idOf(sheet, "Formwork ready");
  const at = (y: number) => diamondCentre(draw(sheet, blankMap({ markers: { [id]: { y } } })), id);
  const top = at(0.1);
  const low = at(0.8);
  const layout = draw(sheet, blankMap());
  assert.ok(Math.abs(top.y - (layout.lanes.y + 0.1 * layout.lanes.h)) < 1e-6, `drawn at ${top.y}`);
  assert.ok(Math.abs(low.y - (layout.lanes.y + 0.8 * layout.lanes.h)) < 1e-6, `drawn at ${low.y}`);
  assert.equal(top.x, low.x, "moving a marker down moved it in time");
  // The drag's inverse: a page y → the fraction, clamped into the band. It has no x to read.
  assert.equal(fractionAt(layout.lanes, layout.lanes.y + layout.lanes.h / 4), 0.25);
  assert.equal(fractionAt(layout.lanes, layout.lanes.y - 500), 0);
  assert.equal(fractionAt(layout.lanes, layout.lanes.y + layout.lanes.h * 3), 1);
  assert.equal(fractionAt.length, 2, "fractionAt grew a parameter — a drag must never take an x");
});

test("⚠ the auto layout never reads a saved position — placing one marker cannot move another", () => {
  const sheet = fixture();
  // Two milestones on ONE day: the auto layout must stack them, so each one's lane depends on the other.
  const a = idOf(sheet, "Formwork ready");
  const b = idOf(sheet, "Formwork inspected");
  const derived = scheduleSheet(sheet)!;
  assert.equal(derived.tasks.get(a)!.startDay, derived.tasks.get(b)!.startDay, "control: the two share a day");
  const free = draw(sheet, blankMap());
  assert.notEqual(diamondCentre(free, a).y, diamondCentre(free, b).y, "control: stacked in different lanes");
  const withA = diamondCentre(draw(sheet, blankMap({ markers: { [a]: { y: 0.05 } } })), b);
  assert.deepEqual(withA, diamondCentre(free, b), "dragging one marker moved the other");
});

test("⛔ the saved layout round-trips through the file — positions, connectors, notes, underlays, hidden, pictures", () => {
  const sheet0 = fixture();
  const a = idOf(sheet0, "Formwork ready");
  const b = idOf(sheet0, "Substructure complete");
  const map = MilestoneMapSchema.parse({
    id: "mmp_rt",
    name: "Round trip",
    size: "16:9 slide",
    phases: "all",
    logic: "direct",
    markers: { [a]: { y: 0.2 }, [b]: { y: 0.7 } },
    hidden: [idOf(sheet0, "Pour signed off")],
    connectors: [{ id: "mcn_rt", from: a, to: b, label: "Pour window" }],
    annotations: [{ id: "ann_rt", kind: "callout", text: "Crane on site", anchor: { kind: "row", rowId: b, dx: 5, dy: -12 } }],
    underlays: [{ id: "und_rt", name: "Site plan", src: PNG, width: 4, height: 3, x: 0.1, y: 0.2, scale: 0.5, opacity: 0.4 }],
  });
  const sheet: Sheet = { ...sheet0, milestoneMaps: [map], media: [picture(b)] };
  const back = deserialize(serialize(sheet));
  assert.deepEqual(back.milestoneMaps, sheet.milestoneMaps);
  assert.deepEqual(back.media, sheet.media);
  // And it DRAWS the same — the layout is the saved data, nothing else.
  assert.deepEqual(draw(back, back.milestoneMaps[0]).page, draw(sheet, map).page);
  // The controls: what was saved is really IN FORCE after reopening — not merely equal on both sides
  // of a schema that dropped it from both.
  const reopened = draw(back, back.milestoneMaps[0]);
  assert.ok(Math.abs(reopened.markers.find((m) => m.rowId === a)!.fraction - 0.2) < 1e-9, "the saved position is not in force");
  assert.equal(reopened.omitted.hidden, 1, "the hidden marker is showing again");
  assert.ok(!reopened.markers.some((m) => m.rowId === idOf(sheet0, "Pour signed off")));
  assert.ok(reopened.page.ops.some((o) => o.from === "connector:mcn_rt"), "the connector did not survive");
  assert.ok(reopened.page.ops.some((o) => o.from === "ann_rt"), "the note did not survive");
  assert.ok(reopened.page.ops.some((o) => o.from === "underlay:und_rt"), "the underlay did not survive");
  assert.ok(reopened.page.ops.some((o) => o.from === "media:med_one"), "the picture did not survive");
});

test("⚠ an older file with no maps or media opens with none — the schema-7 keys default", () => {
  const sheet = fixture();
  const json = JSON.parse(serialize(sheet));
  delete json.sheet.milestoneMaps;
  delete json.sheet.media;
  const back = deserialize(JSON.stringify(json));
  assert.deepEqual(back.milestoneMaps, []);
  assert.deepEqual(back.media, []);
});

test("⛔ the printed page carries the picture — an image op, and an image XObject in the PDF", () => {
  const sheet0 = fixture();
  const done = idOf(sheet0, "Substructure complete");
  const layout = draw({ ...sheet0, media: [picture(done)] }, blankMap());
  const op = layout.page.ops.find((o) => o.op === "image" && o.from === "media:med_one");
  assert.ok(op && op.op === "image" && op.src === PNG, "no picture on the page");
  const pdf = new TextDecoder("latin1").decode(pagesToPdf([layout.page]));
  assert.match(pdf, /\/Subtype \/Image/, "the PDF embeds no image");
  assert.match(pdf, /\/Im0 Do/, "the page never draws the image it embeds");
  // The control: without the picture there is no image in the PDF, so the match above is the picture's.
  const bare = new TextDecoder("latin1").decode(pagesToPdf([draw(sheet0, blankMap()).page]));
  assert.doesNotMatch(bare, /\/Subtype \/Image/);
});

test("⚠ a picture on a row the map does not show is COUNTED and printed as such, never silently dropped", () => {
  const sheet0 = fixture();
  const layout = draw({ ...sheet0, media: [picture(idOf(sheet0, "Excavate"))] }, blankMap());
  assert.equal(layout.omitted.mediaOffMap, 1);
  assert.ok(layout.page.ops.some((o) => o.op === "text" && /1 media item on rows this map does not show/.test(o.text)));
});

test("⚠ the underlay is drawn FIRST, behind the markers, at its opacity and scale", () => {
  const sheet = fixture();
  const layout = draw(sheet, MilestoneMapSchema.parse({ id: "mmp_test", name: "Board map", underlays: [{ id: "und_a", name: "Plan", src: PNG, width: 4, height: 3, x: 0.25, y: 0.1, scale: 0.5, opacity: 0.3 }] }));
  const at = layout.page.ops.findIndex((o) => o.from === "underlay:und_a");
  const firstMarker = layout.page.ops.findIndex((o) => o.from?.startsWith("marker:"));
  assert.ok(at > 0 && at < firstMarker, "the underlay is not behind the markers");
  const op = layout.page.ops[at];
  assert.ok(op.op === "image");
  assert.equal(op.opacity, 0.3);
  assert.ok(Math.abs(op.w - 0.5 * layout.lanes.w) < 1e-6);
  assert.ok(Math.abs(op.h - (op.w * 3) / 4) < 1e-6, "the underlay was squashed off its own aspect ratio");
  assert.ok(Math.abs(op.x - (layout.lanes.x + 0.25 * layout.lanes.w)) < 1e-6);
});

test("⚠ logic: a link through rows the map does not show is DASHED, a direct one is solid", () => {
  const sheet = fixture();
  const a = idOf(sheet, "Formwork ready");
  const b = idOf(sheet, "Substructure complete");
  const c = idOf(sheet, "Pour signed off");
  // Formwork ready → Pour → Cure → Strip → Substructure complete: through three hidden tasks.
  assert.deepEqual(logicLines(sheet, new Set([a, b]), "all"), [{ from: a, to: b, through: true }]);
  assert.deepEqual(logicLines(sheet, new Set([a, b]), "direct"), [], "a path through hidden rows is not a direct link");
  // Formwork ready → Pour signed off: one link, nothing hidden between.
  assert.deepEqual(logicLines(sheet, new Set([a, c]), "direct"), [{ from: a, to: c, through: false }]);
  const layout = draw(sheet, blankMap({ logic: "all" }));
  const through = layout.page.ops.find((o) => o.from === `logic:${a}:${b}`);
  assert.ok(through && through.op === "polyline" && through.dash && through.dash.length > 0, "the hidden-path link is not dashed");
  const direct = layout.page.ops.find((o) => o.from === `logic:${a}:${c}`);
  assert.ok(direct && direct.op === "polyline" && !direct.dash, "a direct link is dashed — dash means only 'you cannot see all of it'");
});

test("⚠ a note anchored to a ROW moves with its marker when the date moves", () => {
  const sheet0 = fixture();
  const done = idOf(sheet0, "Substructure complete");
  const map = blankMap({ annotations: [{ id: "ann_m", kind: "text", text: "Handover", anchor: { kind: "row", rowId: done, dx: 0, dy: -10 } } as never] });
  const text = (l: MilestoneMapLayout) => l.page.ops.find((o) => o.op === "text" && o.from === "ann_m");
  const dur = sheet0.columns.find((c) => c.system === "duration")!.id;
  const later: Sheet = { ...sheet0, rows: sheet0.rows.map((r) => (r.cells[sheet0.columns[0].id] === "Excavate" ? { ...r, cells: { ...r.cells, [dur]: "10d" } } : r)) };
  const t0 = text(draw(sheet0, MilestoneMapSchema.parse(map)));
  const t1 = text(draw(later, MilestoneMapSchema.parse(map)));
  assert.ok(t0 && t1 && t0.op === "text" && t1.op === "text");
  const shift = diamondCentre(draw(later, map), done).x - diamondCentre(draw(sheet0, map), done).x;
  assert.ok(shift > 0 && Math.abs(t1.x - t0.x - shift) < 1e-6, `note moved ${t1.x - t0.x}, marker ${shift}`);
});

test("⚠ a milestone at the right edge sets its label and picture to its LEFT, so neither leaves the page", () => {
  const base = fixture();
  const done = idOf(base, "Substructure complete");
  // A long name on the LAST milestone — the case the first printed map ran to the sheet edge with.
  const LONG = "Substructure complete and handed over to the frame contractor";
  const name = base.columns[0].id;
  const sheet0: Sheet = { ...base, rows: base.rows.map((r) => (String(r.id) === done ? { ...r, cells: { ...r.cells, [name]: LONG } } : r)) };
  // TWO pictures: one alone still fits beside the last milestone, two side by side do not.
  const layout = draw({ ...sheet0, media: [picture(done), picture(done, "med_two")] }, blankMap());
  const right = layout.lanes.x + layout.lanes.w;
  const d = diamondCentre(layout, done);
  const label = layout.page.ops.find((o) => o.op === "text" && o.from === `marker:${done}` && o.text === LONG);
  assert.ok(label && label.op === "text");
  // Control: the last milestone really is near the edge, so a right-hand label would overflow —
  // measured with the layout's own default measure, bold, at the label's size.
  assert.ok(d.x + 12 + estimateTextWidth(label.text, label.size) > right, "control: the fixture's last milestone is not near the edge");
  assert.equal(label.anchor, "end", "the label still runs off the right of the page");
  assert.ok(label.x < d.x);
  const imgs = ["med_one", "med_two"].map((id) => layout.page.ops.find((o) => o.op === "image" && o.from === `media:${id}`));
  for (const img of imgs) assert.ok(img && img.op === "image" && img.x + img.w <= right + 1e-6, `a picture leaves the page: ends at ${img && img.op === "image" ? img.x + img.w : "?"}`);
  // …and the row of pictures is held at the edge, still OVER its milestone rather than flipped away from it.
  const first = imgs[0]!;
  const last = imgs[1]!;
  assert.ok(first.op === "image" && last.op === "image");
  assert.ok(Math.abs(last.x + last.w - right) < 1e-6, "the pictures are not held at the page edge");
  assert.ok(first.x <= d.x && last.x + last.w >= d.x, "the pictures are no longer over their milestone");
  // …and an early milestone keeps its label on the right.
  const early = layout.page.ops.find((o) => o.op === "text" && o.text === "Formwork ready");
  assert.ok(early && early.op === "text" && early.anchor === undefined);
});

test("⛔ auto-placed milestones a few days apart near the right edge do not draw their labels over each other", () => {
  // Found capturing the docs' screenshots: a label near the edge is drawn to the LEFT of its diamond,
  // and the auto layout reserved room to its RIGHT — so it landed on an earlier marker's label.
  const base = fixture();
  const name = base.columns[0].id;
  const col = (sys: string) => base.columns.find((c) => c.system === sys)!.id;
  const rows = [...base.rows];
  const done = rows.find((r) => r.cells[name] === "Substructure complete")!;
  const late: [string, number][] = [["Frame start", 1], ["Scaffold up and inspected", 3], ["Handover to the frame contractor", 4], ["Tower crane on site and erected", 6]];
  for (const [n, lag] of late) rows.push(appendRow(rows, { [name]: n, [col("duration")]: "0", [col("predecessors")]: [`${done.id}:FS:${lag}`] }, done.parentId));
  const layout = draw({ ...base, rows }, blankMap());
  // Every label box as DRAWN — the text ops, measured with the layout's own default measure.
  const boxes = layout.page.ops.flatMap((o) => {
    if (o.op !== "text" || !String(o.from ?? "").startsWith("marker:")) return [];
    const w = estimateTextWidth(o.text, o.size);
    const x0 = o.anchor === "end" ? o.x - w : o.x;
    return [{ from: o.from!, text: o.text, flipped: o.anchor === "end", x0, x1: x0 + w, y0: o.y - o.size, y1: o.y + o.size * 0.25 }];
  });
  // Controls: the late milestones are all auto-placed, and at least one label really is flipped left.
  for (const [n] of late) assert.ok(layout.markers.find((m) => m.name === n)?.auto, `${n} is not auto-placed`);
  assert.ok(boxes.some((b) => b.flipped && late.some(([n]) => n === b.text)), "control: no late label is set to the left, so this tests nothing");
  const clashes: string[] = [];
  for (const a of boxes) for (const b of boxes) {
    if (a.from >= b.from) continue;
    if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) clashes.push(`“${a.text}” over “${b.text}”`);
  }
  assert.deepEqual(clashes, []);
});

/* ─────────────────────────────────────────────────────────────────────────────────────────────
 * The 0.6.x sweep: each test below sits ON the boundary a surviving mutant moved.
 * ⚠ Most use a schedule result written out BY HAND, so a window, a span or a critical flag is
 *   exactly what the test needs it to be rather than whatever the demo programme happens to give.
 * ───────────────────────────────────────────────────────────────────────────────────────────── */

interface Spec {
  name: string;
  role: "milestone" | "summary" | "task";
  start: string;
  finish?: string;
  critical?: boolean;
  parent?: string;
  preds?: string[];
}

function handMade(specs: Spec[]): { sheet: Sheet; derived: ScheduleResult; id: (name: string) => string } {
  const base = createScheduleSheet("Hand made");
  const name = base.columns[0].id;
  const pred = base.columns.find((c) => c.system === "predecessors")!.id;
  const ids = new Map<string, string>();
  const rows = specs.map((sp) => {
    const r = createRow({ [name]: sp.name });
    ids.set(sp.name, String(r.id));
    return r;
  });
  specs.forEach((sp, i) => {
    if (sp.parent) rows[i] = { ...rows[i], parentId: ids.get(sp.parent)! as never };
    if (sp.preds) rows[i] = { ...rows[i], cells: { ...rows[i].cells, [pred]: sp.preds.map((p) => `${ids.get(p)}:FS:0`) } };
  });
  const tasks = new Map(
    specs.map((sp) => {
      const finish = sp.finish ?? sp.start;
      return [ids.get(sp.name)!, { role: sp.role, start: sp.start, finish, startDay: toDayIndex(sp.start), finishDay: toDayIndex(finish), critical: sp.critical ?? false }];
    }),
  );
  const days = specs.flatMap((sp) => [toDayIndex(sp.start), toDayIndex(sp.finish ?? sp.start)]);
  const derived = { tasks, projectStartDay: Math.min(...days), projectFinishDay: Math.max(...days) } as unknown as ScheduleResult;
  return { sheet: { ...base, rows }, derived, id: (n) => ids.get(n)! };
}

const page = (h: ReturnType<typeof handMade>, map: MilestoneMap = blankMap(), extra: Partial<Parameters<typeof milestoneMapPage>[0]> = {}) =>
  milestoneMapPage({ sheet: h.sheet, derived: h.derived, map, family: FAMILY, ...extra });

const texts = (l: MilestoneMapLayout) => l.page.ops.filter((o): o is Extract<typeof o, { op: "text" }> => o.op === "text");
const lines = (l: MilestoneMapLayout) => l.page.ops.filter((o): o is Extract<typeof o, { op: "line" }> => o.op === "line");
const TIER_H = 17;

test("⚠ phases: `top` shows the outline's first level, `all` every summary, `none` none — and a task is never one", () => {
  const h = handMade([
    { name: "Top", role: "summary", start: "2026-03-02", finish: "2026-03-20" },
    { name: "Nested", role: "summary", start: "2026-03-02", finish: "2026-03-10", parent: "Top" },
    { name: "Dig", role: "task", start: "2026-03-02", finish: "2026-03-10", parent: "Nested" },
    { name: "Done", role: "milestone", start: "2026-03-20", parent: "Top" },
  ]);
  const phases = (phases: "top" | "all" | "none") => mapItems(h.sheet, h.derived, blankMap({ phases })).items.filter((i) => i.kind === "phase").map((i) => i.name);
  assert.deepEqual(phases("top"), ["Top"]);
  assert.deepEqual(phases("all"), ["Top", "Nested"]);
  assert.deepEqual(phases("none"), []);
  assert.deepEqual(mapItems(h.sheet, h.derived, blankMap({ phases: "all" })).items.map((i) => i.name).sort(), ["Done", "Nested", "Top"]);
});

test("⚠ the window runs from the EARLIEST item to the latest, padded, and the page's width is exactly its days", () => {
  // ⚠ The project runs wider than its milestones, so the project's own window is not the answer.
  const h = handMade([
    { name: "Mobilise", role: "task", start: "2026-01-05", finish: "2026-10-30" },
    { name: "Start", role: "milestone", start: "2026-06-01" },
    { name: "Middle", role: "milestone", start: "2026-03-02" },
    { name: "End", role: "milestone", start: "2026-08-31" },
  ]);
  const l = page(h);
  const span = toDayIndex("2026-08-31") - toDayIndex("2026-03-02");
  const pad = Math.max(3, Math.round(span * 0.04));
  assert.equal(l.from, toDayIndex("2026-03-02") - pad);
  assert.equal(l.to, toDayIndex("2026-08-31") + pad);
  assert.ok(Math.abs(l.pxPerDay * (l.to - l.from + 1) - l.lanes.w) < 1e-6, "the last day does not end at the band's right edge");
});

test("⚠ mapTiers: the auto pair changes ABOVE 45, 200 and 900 days, and a chosen pair is used as chosen", () => {
  const units = (days: number, patch: Partial<MilestoneMap> = {}) => mapTiers(blankMap(patch), days).map((t) => t.unit).join("/");
  assert.deepEqual([45, 46, 200, 201, 900, 901].map((d) => units(d)), ["week/day", "month/week", "month/week", "quarter/month", "quarter/month", "year/quarter"]);
  assert.deepEqual(mapTiers(blankMap({ timescale: { upper: "month", lower: "week" } }), 10), [
    { unit: "month", format: "mmm-yyyy" },
    { unit: "week", format: "d-mmm" },
  ]);
  assert.equal(units(10, { timescale: { upper: "day", lower: "hour" } }), "day/day", "the page has no hours: hour reads as day");
});

/** 38 days apart, padded by 3 each side: a window of EXACTLY 45 days. */
const fortyFive = () =>
  handMade([
    { name: "Kick-off", role: "milestone", start: "2026-03-02" },
    { name: "Handover", role: "milestone", start: fromDayIndex(toDayIndex("2026-03-02") + 38) },
  ]);

test("⚠ the page's timescale at a window of exactly 45 days is weeks over days", () => {
  const l = page(fortyFive());
  assert.equal(l.to - l.from + 1, 45, "control: the fixture's window");
  const { axisY } = mapFrame(blankMap());
  const lowerTicks = lines(l).filter((o) => o.y1 === axisY + TIER_H && o.y2 === axisY + 2 * TIER_H && o.x1 === o.x2);
  assert.equal(lowerTicks.length, 45, "one day cell per day");
});

test("⚠ the timescale's labels: the upper tier bold at 10, the lower dim at 9 — and bold is MEASURED bold", () => {
  const l = page(fortyFive());
  const { axisY } = mapFrame(blankMap());
  const upper = texts(l).filter((o) => o.y === axisY + TIER_H / 2 + 3.5);
  const lower = texts(l).filter((o) => o.y === axisY + TIER_H + TIER_H / 2 + 3.5);
  assert.ok(upper.length > 2 && lower.length > 2, "control: both tiers are labelled");
  for (const o of upper) assert.deepEqual([o.size, o.weight, o.fill], [10, 600, MAP_COLOURS.text]);
  for (const o of lower) assert.deepEqual([o.size, o.weight, o.fill], [9, undefined, MAP_COLOURS.dim]);
  // A measure under which nothing BOLD fits anywhere: the upper tier loses its labels, the lower keeps them.
  const boldNeverFits = (t: string, size: number, bold?: boolean) => (bold ? 1e6 : t.length * size * 0.5);
  const m = page(fortyFive(), blankMap(), { measure: boldNeverFits });
  assert.equal(texts(m).filter((o) => o.y === axisY + TIER_H / 2 + 3.5).length, 0);
  assert.ok(texts(m).filter((o) => o.y === axisY + TIER_H + TIER_H / 2 + 3.5).length > 2);
});

test("⚠ a faint rule rises from each UPPER-tier boundary — not the band's own left edge, not the lower tier's", () => {
  const l = page(fortyFive());
  const { axisY } = mapFrame(blankMap());
  const upperTicks = lines(l).filter((o) => o.y1 === axisY && o.y2 === axisY + TIER_H && o.x1 === o.x2);
  const faint = lines(l).filter((o) => o.y1 === l.lanes.y && o.y2 === axisY && o.opacity === 0.6);
  assert.ok(upperTicks.length > 2, "control: several weeks");
  assert.equal(upperTicks[0].x1, l.lanes.x, "control: the first cell starts on the band's edge");
  assert.deepEqual(faint.map((o) => o.x1), upperTicks.slice(1).map((o) => o.x1));
});

test("⚠ a boundary under two pixels in from the band's edge still gets its faint rule", () => {
  // ~801 days on A3: under two px a day. The window opens on 31 Dec, so Q1 starts one day in.
  const first = fromDayIndex(toDayIndex("2025-12-31") + 30);
  const h = handMade([
    { name: "Open", role: "milestone", start: first },
    { name: "Close", role: "milestone", start: fromDayIndex(toDayIndex(first) + 740) },
  ]);
  const l = page(h);
  assert.equal(fromDayIndex(l.from), "2025-12-31", "control: the window's first day");
  assert.ok(l.pxPerDay > 1 && l.pxPerDay <= 2, `control: ${l.pxPerDay} px a day`);
  const { axisY } = mapFrame(blankMap());
  const faint = lines(l).filter((o) => o.y1 === l.lanes.y && o.y2 === axisY && o.opacity === 0.6);
  assert.ok(faint.some((o) => Math.abs(o.x1 - (l.lanes.x + l.pxPerDay)) < 1e-9), "1 January has no rule");
});

test("⚠ a milestone draws a date leader to the axis; a phase draws none", () => {
  const h = handMade([
    { name: "Phase", role: "summary", start: "2026-03-02", finish: "2026-03-20" },
    { name: "Gate", role: "milestone", start: "2026-03-10" },
  ]);
  const l = page(h);
  const { axisY } = mapFrame(blankMap());
  const gate = l.markers.find((m) => m.rowId === h.id("Gate"))!;
  const leaders = lines(l).filter((o) => o.y2 === axisY && o.from?.startsWith("marker:"));
  assert.deepEqual(leaders.map((o) => [o.from, o.x1, o.y1]), [[`marker:${gate.rowId}`, gate.x, gate.y + 7]]);
});

test("⚠ a logic line is red only when BOTH ends are critical and nothing hidden lies between", () => {
  const h = handMade([
    { name: "A", role: "milestone", start: "2026-03-02", critical: true },
    { name: "B", role: "milestone", start: "2026-03-09", critical: true, preds: ["A"] },
    { name: "C", role: "milestone", start: "2026-03-16", critical: false, preds: ["A"] },
    { name: "Hidden", role: "task", start: "2026-03-17", finish: "2026-03-20", critical: true, preds: ["B"] },
    { name: "D", role: "milestone", start: "2026-03-23", critical: true, preds: ["Hidden"] },
  ]);
  const l = page(h, blankMap({ logic: "all" }));
  const stroke = (a: string, b: string) => {
    const op = l.page.ops.find((o) => o.from === `logic:${h.id(a)}:${h.id(b)}`);
    assert.ok(op && op.op === "polyline", `no line ${a} → ${b}`);
    return op.stroke;
  };
  assert.equal(stroke("A", "B"), MAP_COLOURS.critical);
  assert.equal(stroke("A", "C"), MAP_COLOURS.logic, "a critical source alone is not a critical link");
  assert.equal(stroke("B", "D"), MAP_COLOURS.logic, "through a hidden row, even critical to critical");
});

test("⚠ connectors leave a milestone at its diamond's right point and a phase at its end; they arrive short of each", () => {
  const h = handMade([
    { name: "Gate", role: "milestone", start: "2026-03-02" },
    { name: "Phase", role: "summary", start: "2026-03-09", finish: "2026-03-20" },
    { name: "Late", role: "milestone", start: "2026-04-06" },
  ]);
  const l = page(h, blankMap({ logic: "none", connectors: [{ id: "mcn_a", from: h.id("Gate"), to: h.id("Phase") }, { id: "mcn_b", from: h.id("Phase"), to: h.id("Late") }] as never }));
  const at = (n: string) => l.markers.find((m) => m.rowId === h.id(n))!;
  const points = (id: string) => {
    const op = l.page.ops.find((o) => o.op === "polyline" && o.from === `connector:${id}`);
    assert.ok(op && op.op === "polyline");
    return op.points;
  };
  assert.deepEqual(points("mcn_a"), [[at("Gate").x + 7, at("Gate").y], [at("Phase").x0 - 2, at("Phase").y]]);
  assert.deepEqual(points("mcn_b"), [[at("Phase").x1, at("Phase").y], [at("Late").x - 9, at("Late").y]]);
});

test("⚠ a milestone's name sits one px above its centre line; a phase's label reads start – finish", () => {
  const h = handMade([
    { name: "Gate", role: "milestone", start: "2026-03-02" },
    { name: "Phase", role: "summary", start: "2026-03-09", finish: "2026-03-20" },
    { name: "Day phase", role: "summary", start: "2026-03-23", finish: "2026-03-23" },
  ]);
  const l = page(h, blankMap({ phases: "all" }));
  const gate = l.markers.find((m) => m.rowId === h.id("Gate"))!;
  assert.equal(texts(l).find((o) => o.text === "Gate")!.y, gate.y - 1);
  const labels = texts(l).map((o) => o.text);
  assert.ok(labels.includes("2 Mar 2026"), "the milestone's date");
  assert.ok(labels.includes("9 Mar 2026 – 20 Mar 2026"), "the phase's span");
  assert.ok(labels.includes("23 Mar 2026"), "a one-day phase is one date");
});

test("⚠ mapDate names the month the date is IN", () => {
  assert.equal(mapDate("2026-03-13"), "13 Mar 2026");
  assert.equal(mapDate("2026-12-01"), "1 Dec 2026");
  assert.equal(mapDate("not a date"), "not a date");
});

test("⚠ the foot says 'nothing to show' only when there is nothing, and counts connectors in the singular", () => {
  const onlyTasks = handMade([{ name: "Dig", role: "task", start: "2026-03-02", finish: "2026-03-06" }]);
  const foot = (l: MilestoneMapLayout) => texts(l).at(-1)!.text;
  assert.match(foot(page(onlyTasks)), /No milestones or phases to show/);
  const h = handMade([{ name: "Gate", role: "milestone", start: "2026-03-02" }]);
  assert.doesNotMatch(foot(page(h)), /No milestones/);
  const gone = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `mcn_${i}`, from: h.id("Gate"), to: "row_gone" }));
  assert.match(foot(page(h, blankMap({ connectors: gone(1) as never }))), /· 1 connector to a marker not shown/);
  assert.match(foot(page(h, blankMap({ connectors: gone(2) as never }))), /· 2 connectors to a marker not shown/);
});

test("⚠ a note anchored to the window's FIRST or LAST day is drawn", () => {
  const h = handMade([
    { name: "Open", role: "milestone", start: "2026-03-02" },
    { name: "Close", role: "milestone", start: "2026-04-30" },
  ]);
  const l0 = page(h);
  const note = (id: string, day: number) => ({ id, kind: "text", text: id, anchor: { kind: "date", date: fromDayIndex(day), y: 0.5, dx: 0 } });
  const l = page(h, MilestoneMapSchema.parse({ id: "mmp_test", name: "Board map", annotations: [note("ann_first", l0.from), note("ann_last", l0.to)] }));
  assert.ok(l.page.ops.some((o) => o.from === "ann_first"), "the first day's note is missing");
  assert.ok(l.page.ops.some((o) => o.from === "ann_last"), "the last day's note is missing");
});

test("⚠ a thumbnail fits INSIDE 32 × 22 mm, framed 1.5 px all round", () => {
  const h = handMade([
    { name: "Gate", role: "milestone", start: "2026-03-02" },
    { name: "Close", role: "milestone", start: "2026-04-30" },
  ]);
  const l = page(h, blankMap({ markers: { [h.id("Gate")]: { y: 0.6 } } }), { sheet: { ...h.sheet, media: [picture(h.id("Gate"))] } });
  const img = l.page.ops.find((o) => o.op === "image" && o.from === "media:med_one");
  const frame = l.page.ops.find((o) => o.op === "rect" && o.from === "media:med_one");
  assert.ok(img && img.op === "image" && frame && frame.op === "rect");
  const PXMM = 96 / 25.4;
  assert.ok(img.w <= 32 * PXMM + 1e-9 && img.h <= 22 * PXMM + 1e-9, `${img.w} × ${img.h} overflows the box`);
  assert.ok(Math.abs(img.h - 22 * PXMM) < 1e-9, "a 4:3 picture is limited by the box's height");
  assert.deepEqual([frame.x, frame.y, frame.w, frame.h], [img.x - 1.5, img.y - 1.5, img.w + 3, img.h + 3]);
});

test("⚠ a thumbnail whose top would sit EXACTLY on the band's top still goes above its marker", () => {
  const h = handMade([
    { name: "Gate", role: "milestone", start: "2026-03-02" },
    { name: "Close", role: "milestone", start: "2026-04-30" },
  ]);
  const sheet = { ...h.sheet, media: [picture(h.id("Gate"))] };
  const { lanes } = mapFrame(blankMap());
  const hPx = 22 * (96 / 25.4) * 1; // the 4:3 picture's drawn height, from the test above
  const probe = page(h, blankMap({ markers: { [h.id("Gate")]: { y: 0.6 } } }), { sheet });
  const img0 = probe.page.ops.find((o) => o.op === "image" && o.from === "media:med_one")!;
  assert.ok(img0.op === "image" && Math.abs(img0.h - hPx) < 1e-9);
  // The fraction whose marker puts `m.y - 16 - h` exactly on `lanes.y`, found in the code's own float order.
  const f0 = (16 + img0.h) / lanes.h;
  let f: number | null = null;
  for (let k = -64; k <= 64 && f === null; k++) {
    const c = f0 + k * Number.EPSILON;
    if (lanes.y + c * lanes.h - 16 - img0.h === lanes.y) f = c;
  }
  assert.ok(f !== null, "control: no fraction lands the picture's top exactly on the band's top");
  const l = page(h, blankMap({ markers: { [h.id("Gate")]: { y: f } } }), { sheet });
  const img = l.page.ops.find((o) => o.op === "image" && o.from === "media:med_one")!;
  assert.ok(img.op === "image");
  assert.equal(img.y, lanes.y, "the picture dropped below its marker");
});

test("⚠ a label that reaches EXACTLY to the band's right edge stays on the right", () => {
  const h = handMade([
    { name: "Open", role: "milestone", start: "2026-03-02" },
    { name: "Close", role: "milestone", start: "2026-04-30" },
  ]);
  const first = page(h);
  const close = first.markers.find((m) => m.rowId === h.id("Close"))!;
  const edge = first.lanes.x + first.lanes.w;
  let width: number | null = null;
  const w0 = edge - (close.x + 7 + 5);
  for (let k = -64; k <= 64 && width === null; k++) {
    const c = w0 + k * Number.EPSILON * Math.max(1, Math.abs(w0));
    if (close.x + 7 + 5 + c === edge) width = c;
  }
  assert.ok(width !== null && width > 0, "control: no width reaches the edge exactly");
  const measure = (t: string, size: number) => (t === "Close" && size === 11 ? width! : 1);
  const l = page(h, blankMap(), { measure });
  const label = texts(l).find((o) => o.text === "Close")!;
  assert.equal(label.anchor, undefined, "a label that fits was flipped to the left");
});

/* ── the auto layout, driven directly with a known label width ── */

const item = (rowId: string, kind: "milestone" | "phase", startDay: number, finishDay = startDay): MapItem => ({
  rowId,
  kind,
  name: rowId,
  startDay,
  finishDay,
  start: fromDayIndex(startDay),
  finish: fromDayIndex(finishDay),
  critical: false,
});
const band = (h: number) => ({ x: 0, y: 0, w: 2000, h });
const auto = (items: MapItem[], h = 12 * 44) => autoFractions(items, band(h), 0, 1, () => 10);

test("⚠ auto layout: 44 px a lane, at least 3 and at most 12; milestones from the bottom, phases from the top", () => {
  assert.equal(auto([item("m", "milestone", 0)]).get("m"), 11.5 / 12);
  assert.equal(auto([item("p", "phase", 0, 9)]).get("p"), 0.5 / 12);
  assert.equal(auto([item("m", "milestone", 0)], 20 * 44).get("m"), 11.5 / 12, "capped at twelve lanes");
  assert.equal(auto([item("m", "milestone", 0)], 2 * 44).get("m"), 2.5 / 3, "never fewer than three");
});

test("⚠ auto layout: a milestone shares a lane only when it starts MORE than 8 px after the last one's label ends", () => {
  // A at day 0 ends at 0.5 + 7 + 6 + 10 = 23.5. B's left is its centre − 9, so it shares at day 41 and not 40.
  assert.equal(auto([item("a", "milestone", 0), item("b", "milestone", 40)]).get("b"), 10.5 / 12);
  assert.equal(auto([item("a", "milestone", 0), item("b", "milestone", 41)]).get("b"), 11.5 / 12);
});

test("⚠ auto layout: a phase's lane is taken from its start to its finish, and its label from its start", () => {
  // P1 runs days 0–9: x0 0, x1 10. P2 shares lane 0 when its start is past 10 + 8.
  assert.equal(auto([item("p1", "phase", 0, 9), item("p2", "phase", 19, 30)]).get("p2"), 0.5 / 12);
  assert.equal(auto([item("p1", "phase", 0, 9), item("p2", "phase", 18, 30)]).get("p2"), 1.5 / 12);
});

test("⚠ auto layout: with every lane taken, the next goes in the one that frees FIRST — the first such in its order", () => {
  const four = ["a", "b", "c", "d"].map((id) => item(id, "milestone", 0));
  const f = auto(four, 2 * 44);
  assert.deepEqual(["a", "b", "c"].map((id) => f.get(id)), [2.5 / 3, 1.5 / 3, 0.5 / 3]);
  assert.equal(f.get("d"), 2.5 / 3, "all three end together: the milestone order's first, the bottom");
});

/* ── pictures in the auto layout (2026-09-28) ──────────────────────────────────────────────────
 * Found making the amalgative.com Sequence hero: the auto layout reserved each LABEL's span and
 * nothing else, so a milestone's picture — drawn up to 22 mm tall above it — landed on the name of
 * the next milestone, which the layout had put in the lane just above. */

test("⛔ auto layout: a neighbour's label is kept out from under a picture", () => {
  // 12 lanes of 44 px; lane i's centre is (i + 0.5) × 44. Labels 10 px wide.
  // A (day 0) takes the bottom lane, y 506, and carries an 80 × 60 picture: drawn at x 10.5 (its
  // centre 0.5, + 10) and y 506 − 16 − 60 = 430, framed 1.5 px — the box x 9–92, y 428.5–491.5.
  // B (day 20, x 20.5): its label spans x 11.5–43.5, too close to share A's lane (A's ends at 23.5).
  // The old layout put it in lane 10, y 462, its label y 451–476: INSIDE the picture.
  // Lane 9, y 418, label y 407–432, still meets the picture's top (428.5). Lane 8, y 374, is clear.
  const pics = (it: MapItem) => (it.rowId === "a" ? [{ w: 80, h: 60 }] : undefined);
  const f = autoFractions([item("a", "milestone", 0), item("b", "milestone", 20)], band(12 * 44), 0, 1, () => 10, pics);
  assert.equal(f.get("a"), 11.5 / 12);
  assert.equal(f.get("b"), 8.5 / 12, "lanes 10 and 9 are under A's picture");
  // Control: without the picture, B takes the lane the old layout gave it.
  assert.equal(auto([item("a", "milestone", 0), item("b", "milestone", 20)]).get("b"), 10.5 / 12);
});

test("⛔ auto layout: a picture is not put down over a label already placed", () => {
  // The mirror: the label comes FIRST and the picture second. A (day 0, label 10 px) takes lane 11,
  // its label ending at 23.5. A2 (day 0, a 300 px label) cannot share it, so takes lane 10 (y 462):
  // label x −8.5–313.5, y 451–476. B (day 131, x 131.5) clears A's label, so the old layout put it in
  // lane 11 (y 506) — and its 80 × 60 picture, framed x 140–223, y 428.5–491.5, over A2's name.
  // Lane 10 is A2's to x 313.5; lane 9 (y 418) puts the picture at y 340.5–403.5, clear of it.
  const width = (it: MapItem) => (it.rowId === "a2" ? 300 : 10);
  const pics = (it: MapItem) => (it.rowId === "b" ? [{ w: 80, h: 60 }] : undefined);
  const items = [item("a", "milestone", 0), item("a2", "milestone", 0), item("b", "milestone", 131)];
  const f = autoFractions(items, band(12 * 44), 0, 1, width, pics);
  assert.equal(f.get("a2"), 10.5 / 12);
  assert.equal(f.get("b"), 9.5 / 12, "lane 11 would put B's picture on A2's label");
  // Control: without the picture, B shares A's lane exactly as before.
  assert.equal(autoFractions(items, band(12 * 44), 0, 1, width).get("b"), 11.5 / 12);
});

test("⛔ the drawn page: no picture covers another marker's label (the hero's shape)", () => {
  // Milestones a week or two apart across a year, a picture on the second — the frame model on
  // "Frame topped out" in the hero, whose neighbours' names it covered.
  const h = handMade([
    { name: "Notice to proceed", role: "milestone", start: "2026-01-05" },
    { name: "Frame topped out", role: "milestone", start: "2026-07-29" },
    { name: "Building watertight", role: "milestone", start: "2026-08-12" },
    { name: "Permanent power on", role: "milestone", start: "2026-08-26" },
    { name: "Practical completion", role: "milestone", start: "2027-02-26" },
  ]);
  const media = [picture(h.id("Frame topped out"))];
  const l = page(h, blankMap(), { sheet: { ...h.sheet, media } });
  const frame = l.page.ops.find((o) => o.op === "rect" && o.from === "media:med_one");
  assert.ok(frame && frame.op === "rect", "control: the picture is drawn");
  const hits = texts(l).filter((t) => {
    if (!t.from?.startsWith("marker:") || t.from === `marker:${h.id("Frame topped out")}`) return false;
    // ⚠ The page's own default measure (no `measure` is passed), so this is the width it laid out.
    const w = estimateTextWidth(t.text, t.size);
    const x0 = t.anchor === "end" ? t.x - w : t.x;
    const y0 = t.y - t.size * 0.8;
    const y1 = t.y + t.size * 0.25;
    return x0 < frame.x + frame.w && frame.x < x0 + w && y0 < frame.y + frame.h && frame.y < y1;
  });
  assert.deepEqual(hits.map((t) => t.text), [], "text under the picture");
});

test("snapMarkerFraction snaps magnetically to peer fractions and page centerline within threshold", () => {
  assert.deepEqual(snapMarkerFraction(0.258, [0.25, 0.75]), { y: 0.25, snappedTo: 0.25 });
  assert.deepEqual(snapMarkerFraction(0.492, [0.25]), { y: 0.5, snappedTo: 0.5 });
  const free = snapMarkerFraction(0.35, [0.25, 0.75]);
  assert.equal(free.snappedTo, null);
  assert.equal(free.y, 0.35);
});
