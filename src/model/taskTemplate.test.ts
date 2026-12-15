/**
 * Task templates — `model/taskTemplate.ts`'s rules, pure: what a save captures, what an insert
 * writes, and the file round trip.
 *
 * ⚠ Every claim is checked beside a CONTROL in the same fixture — the link that is kept beside the
 * one that is dropped, the resource that is found beside the one that is not, the first task that is
 * constrained beside the linked one that is not — so a rule that did nothing, or did it to everything,
 * reads red.
 *
 * The source schedule, top to bottom:
 *
 *     X               2d
 *     A               summary
 *       a1            3d, started, 50% physical, Concrete crew + Pump, red bar
 *       a2            after a1 (SS +1d), after X (FS +2d), deadline, a note
 *     D               after a2
 *     E
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createScheduleSheet, demoSheet } from "./factory";
import { findSystemColumn } from "./column";
import { readLinks } from "./predecessorCell";
import { ordersWellFormed } from "./rowOrder";
import { ResourceSchema, type Resource } from "./resource";
import { newId } from "./ids";
import {
  TASK_TEMPLATE_FILE_KIND,
  TASK_TEMPLATE_FILE_VERSION,
  captureSentence,
  captureTaskTemplate,
  freeName,
  insertSentence,
  planTaskTemplateInsert,
  readTaskTemplateFile,
  taskTemplateFileName,
  taskTemplateFileText,
  type TaskTemplate,
} from "./taskTemplate";
import { applyDuplicate } from "./duplicateRows";
import { planCreateRecurring, RecurrencePatternSchema } from "./recurrence";
import type { Row, Sheet } from "./index";

const crew = ResourceSchema.parse({ id: newId("resource"), kind: "crew", name: "Concrete crew" });
const pump = ResourceSchema.parse({ id: newId("resource"), kind: "equipment", name: "Pump" });

function source() {
  const base = demoSheet();
  const notes = createColumn("Notes", "text");
  const columns = [...base.columns, notes];
  const col = (k: Parameters<typeof findSystemColumn>[1]) => findSystemColumn(columns, k)!.id as string;
  const name = columns[0]!.id as string;
  const c = {
    name,
    notes: notes.id as string,
    pred: col("predecessors"),
    dur: col("duration"),
    as: col("actualStart"),
    phys: col("percentCompletePhysical"),
    deadline: col("deadline"),
  };
  const row = (id: string, parentId: string | null, order: string, cells: Record<string, unknown>): Row =>
    ({ id, parentId, order, cells }) as Row;
  const rows: Row[] = [
    row("row_X", null, "c", { [name]: "X", [c.dur]: "2d" }),
    row("row_A", null, "e", { [name]: "A" }),
    row("row_a1", "row_A", "c", { [name]: "a1", [c.dur]: "3d", [c.as]: "2026-01-05", [c.phys]: 0.5 }),
    row("row_a2", "row_A", "e", { [name]: "a2", [c.dur]: "1d", [c.pred]: ["row_a1:SS:1", "row_X:FS:2"], [c.deadline]: "2026-01-20", [c.notes]: "check cover" }),
    row("row_D", null, "g", { [name]: "D", [c.pred]: ["row_a2:FS:0"] }),
    row("row_E", null, "i", { [name]: "E" }),
  ];
  const sheet: Sheet = {
    ...base,
    columns,
    rows,
    lockedRows: [],
    baselines: [],
    schedule: { ...base.schedule, projectStart: "2026-01-05", dataDate: null },
    assignments: {
      row_a1: [
        { id: newId("assignment"), resourceId: crew.id, units: 4, unitKind: "headcount", rateName: "standard", driving: true, from: null, to: null },
        { id: newId("assignment"), resourceId: pump.id, units: 100, unitKind: "percent", rateName: "standard", driving: false, from: null, to: null },
      ],
    } as Sheet["assignments"],
    barOverrides: { row_a1: { background: "#ff0000" } },
  };
  return { sheet, c };
}

/** Starts as an engine would give them: X and a1 on the project start. */
const starts = (id: string) => ({ row_X: "2026-01-05", row_A: "2026-01-05", row_a1: "2026-01-05", row_a2: "2026-01-06" })[id];

function saveA(pool: Resource[] = [crew, pump]) {
  const { sheet, c } = source();
  const cap = captureTaskTemplate(sheet, ["row_A"], { name: "  Pour a slab ", description: "Ground floor", pool, starts, now: new Date("2026-10-18T09:00:00Z") })!;
  return { ...cap, sheet, c };
}

/** A different schedule — different column ids — with one row, and a Notes column only when asked. */
function target(withNotes: boolean) {
  const made = createScheduleSheet("Other job");
  const sheet = { ...made, schedule: { ...made.schedule, projectStart: "2026-03-02" } };
  const columns = withNotes ? [...sheet.columns, createColumn("notes", "text")] : sheet.columns;
  const name = columns[0]!.id as string;
  const rows: Row[] = [
    { id: "row_P", parentId: null, order: "c", cells: { [name]: "P" } } as Row,
    { id: "row_Q", parentId: null, order: "e", cells: { [name]: "Q" } } as Row,
  ];
  return { ...sheet, columns, rows } as Sheet;
}

let n = 0;
const mint = { row: () => `row_n${++n}`, assignment: () => newId("assignment") as string };
const names = (sheet: Sheet, rows: Row[]) => rows.map((r) => r.cells[sheet.columns[0]!.id as string]);

// ── Save ─────────────────────────────────────────────────────────────────────────────────────

test("save captures the summary's whole subtree and nothing else", () => {
  const { template, sheet } = saveA();
  assert.equal(template.name, "Pour a slab");
  assert.equal(template.description, "Ground floor");
  const nameKey = template.columns.find((c) => c.isName)!.key;
  assert.deepEqual(template.rows.map((r) => r.cells[nameKey]), ["A", "a1", "a2"]);
  // The outline: A at the top, a1 and a2 under it.
  const [A, a1, a2] = template.rows;
  assert.equal(A!.parent, null);
  assert.equal(a1!.parent, A!.key);
  assert.equal(a2!.parent, A!.key);
  // Local keys, not the sheet's row ids.
  assert.ok(template.rows.every((r) => !sheet.rows.some((s) => s.id === r.key)));
});

test("save keeps the internal link and drops both outside links — and says how many", () => {
  const cap = saveA();
  const [, a1, a2] = cap.template.rows;
  assert.deepEqual(a2!.links, [`${a1!.key}:SS:1`], "a1 → a2 kept with its type and lag; X → a2 dropped");
  assert.deepEqual(a1!.links, []);
  assert.equal(cap.plan.linksKept, 1);
  assert.equal(cap.plan.linksDropped, 2, "X → a2 in, and a2 → D out");
  assert.equal(
    captureSentence(cap),
    "Saved “Pour a slab” as a task template: 3 rows and 1 link; 2 links to rows outside were left out. Progress was not saved.",
  );
});

test("save leaves progress out and keeps values, notes, dates, formatting and resources by name", () => {
  const { template } = saveA();
  const key = (system: string) => template.columns.find((c) => c.system === system)?.key;
  const notes = template.columns.find((c) => c.name === "Notes")!;
  const [, a1, a2] = template.rows;
  assert.equal(key("actualStart"), undefined, "no actual start column in the template at all");
  assert.equal(key("percentCompletePhysical"), undefined);
  assert.equal(a1!.cells[key("duration")!], "3d", "control: the duration beside it is kept");
  assert.equal(a2!.cells[notes.key], "check cover");
  assert.equal(a2!.cells[key("deadline")!], "2026-01-20");
  assert.deepEqual(a1!.format, { background: "#ff0000" });
  assert.deepEqual(a1!.resources.map((r) => [r.resource, r.units, r.unitKind, r.driving]), [
    ["Concrete crew", 4, "headcount", true],
    ["Pump", 100, "percent", false],
  ]);
  assert.equal(template.anchor, "2026-01-05", "the earliest start of the saved rows");
});

test("save of a row inside a summary brings only that row — the summary is not pulled in", () => {
  const { sheet } = source();
  const cap = captureTaskTemplate(sheet, ["row_a2"], { name: "One", pool: [], starts })!;
  assert.equal(cap.template.rows.length, 1);
  assert.equal(cap.template.rows[0]!.parent, null, "a top row of the template, whatever its parent was");
  assert.deepEqual(cap.template.rows[0]!.links, []);
  assert.equal(cap.plan.linksDropped, 3);
});

test("save of nothing on the sheet is null", () => {
  const { sheet } = source();
  assert.equal(captureTaskTemplate(sheet, ["row_nope"], { name: "x", pool: [] }), null);
});

// ── Insert ───────────────────────────────────────────────────────────────────────────────────

test("insert recreates the internal link between the NEW rows, with its type and lag", () => {
  const { template } = saveA();
  const sheet = target(true);
  const plan = planTaskTemplateInsert(sheet, template, { below: "row_P", pool: [crew], mint });
  const pred = findSystemColumn(sheet.columns, "predecessors")!.id;
  const [A, a1, a2] = plan.rows;
  assert.deepEqual(names(sheet, plan.rows), ["A", "a1", "a2"]);
  assert.deepEqual(readLinks(a2!.cells[pred]), [{ from: a1!.id, type: "SS", lagDays: 1 }]);
  assert.equal(a1!.cells[pred], undefined, "control: a1 has no link");
  assert.equal(plan.linksMade, 1);
  assert.equal(a1!.parentId, A!.id);
  assert.equal(A!.parentId, null);
});

test("insert goes directly below the given row's subtree, at its level, with well-formed keys", () => {
  const { template } = saveA();
  const sheet = target(true);
  const plan = planTaskTemplateInsert(sheet, template, { below: "row_P", pool: [], mint });
  assert.equal(plan.insertAt, 1, "between P and Q");
  const after = applyDuplicate(sheet, plan);
  assert.deepEqual(names(after, after.rows), ["P", "A", "a1", "a2", "Q"]);
  assert.ok(ordersWellFormed(after.rows));
  // With no row given, at the end.
  const end = planTaskTemplateInsert(sheet, template, { below: null, pool: [], mint });
  const atEnd = applyDuplicate(sheet, end);
  assert.deepEqual(names(atEnd, atEnd.rows), ["P", "Q", "A", "a1", "a2"]);
  assert.ok(ordersWellFormed(atEnd.rows));
});

test("insert below a summary goes after everything under it", () => {
  const { template } = saveA();
  const { sheet } = source();
  const plan = planTaskTemplateInsert(sheet, template, { below: "row_A", pool: [], mint });
  const after = applyDuplicate(sheet, plan);
  assert.deepEqual(names(after, after.rows), ["X", "A", "a1", "a2", "A", "a1", "a2", "D", "E"]);
  assert.ok(ordersWellFormed(after.rows));
});

test("insert re-links resources by NAME in this pool, and names the ones it cannot find", () => {
  const { template } = saveA();
  const sheet = target(true);
  // Another workspace: its own ids, and the name in a different case.
  const theirs = ResourceSchema.parse({ id: newId("resource"), kind: "crew", name: "concrete CREW" });
  const plan = planTaskTemplateInsert(sheet, template, { below: null, pool: [theirs], mint });
  const a1 = plan.rows[1]!;
  assert.deepEqual(plan.assignments[a1.id]!.map((a) => [a.resourceId, a.units, a.unitKind]), [[theirs.id, 4, "headcount"]]);
  assert.notEqual(plan.assignments[a1.id]![0]!.id, template.rows[1]!.resources[0]!.resourceId);
  assert.equal(plan.resourcesLinked, 1);
  assert.deepEqual(plan.missingResources, ["Pump"]);
  assert.match(insertSentence("Pour a slab", plan), / Not in the resource pool, so not assigned: Pump\./);
});

test("insert re-links by id when the name has changed in the same pool", () => {
  const { template } = saveA();
  const renamed = { ...crew, name: "Slab gang" };
  const plan = planTaskTemplateInsert(target(true), template, { below: null, pool: [renamed], mint });
  assert.equal(plan.assignments[plan.rows[1]!.id]![0]!.resourceId, crew.id);
});

test("insert writes no progress, even from a file that carries some", () => {
  const { template, sheet: src } = saveA();
  // A hand-made file: an actual start and a % physical typed into the template.
  const asCol = findSystemColumn(src.columns, "actualStart")!;
  const physCol = findSystemColumn(src.columns, "percentCompletePhysical")!;
  const withProgress: TaskTemplate = {
    ...template,
    columns: [...template.columns, { key: "cx", name: asCol.name, type: "date", system: "actualStart", isName: false }, { key: "cy", name: physCol.name, type: "percent", system: "percentCompletePhysical", isName: false }],
    rows: template.rows.map((r, i) => (i === 1 ? { ...r, cells: { ...r.cells, cx: "2026-01-05", cy: 0.5 } } : r)),
  };
  const sheet = target(true);
  const plan = planTaskTemplateInsert(sheet, withProgress, { below: null, pool: [], mint });
  const a1 = plan.rows[1]!;
  const as = findSystemColumn(sheet.columns, "actualStart")!.id;
  const phys = findSystemColumn(sheet.columns, "percentCompletePhysical")!.id;
  const dur = findSystemColumn(sheet.columns, "duration")!.id;
  assert.equal(a1.cells[as], undefined);
  assert.equal(a1.cells[phys], undefined);
  assert.equal(a1.cells[dur], "3d", "control: the duration is written");
});

test("insert matches columns by description, not id — and names a column this schedule lacks", () => {
  const { template } = saveA();
  const withNotes = target(true);
  const plan = planTaskTemplateInsert(withNotes, template, { below: null, pool: [], mint });
  const notes = withNotes.columns.find((c) => c.name === "notes")!.id;
  assert.equal(plan.rows[2]!.cells[notes], "check cover", "matched by name, whatever the case");
  assert.deepEqual(plan.columnsMissing, []);
  const without = planTaskTemplateInsert(target(false), template, { below: null, pool: [], mint });
  assert.deepEqual(without.columnsMissing, ["Notes"]);
  assert.match(insertSentence("Pour a slab", without), /This schedule has no Notes column, so its values were left out\./);
});

test("a start date pins only the FIRST task, and dated values move with it", () => {
  const { template } = saveA();
  const sheet = target(true);
  const plan = planTaskTemplateInsert(sheet, template, { below: null, start: "2026-03-09", pool: [crew, pump], mint });
  const [con, conDate, deadline] = (["constraint", "constraintDate", "deadline"] as const).map((k) => findSystemColumn(sheet.columns, k)!.id);
  const [A, a1, a2] = plan.rows;
  assert.equal(a1!.cells[con!], "startNoEarlierThan");
  assert.equal(a1!.cells[conDate!], "2026-03-09");
  assert.equal(a2!.cells[con!], undefined, "control: a2 is driven by its link, not pinned");
  assert.equal(A!.cells[con!], undefined, "control: the summary is not pinned");
  assert.equal(plan.constrained, 1);
  // 2026-01-05 → 2026-03-09 is 63 days; the deadline moves by the same.
  assert.equal(plan.shiftDays, 63);
  assert.equal(a2!.cells[deadline!], "2026-03-24");
  assert.equal(
    insertSentence("Pour a slab", plan),
    "Inserted “Pour a slab”: 3 rows and 1 link. The first task starts no earlier than 2026-03-09.",
  );
});

test("with no start date, nothing is pinned and dates move to the project start", () => {
  const { template } = saveA();
  const sheet = target(true);
  const plan = planTaskTemplateInsert(sheet, template, { below: null, pool: [], mint });
  const con = findSystemColumn(sheet.columns, "constraint")!.id;
  const deadline = findSystemColumn(sheet.columns, "deadline")!.id;
  assert.ok(plan.rows.every((r) => r.cells[con] === undefined));
  assert.equal(plan.constrained, 0);
  assert.equal(plan.rows[2]!.cells[deadline], "2026-03-17", "2026-01-20 moved by 2026-01-05 → 2026-03-02");
});

test("the same template inserted twice is two independent blocks", () => {
  const { template } = saveA();
  const sheet = target(true);
  const one = planTaskTemplateInsert(sheet, template, { below: null, pool: [], mint });
  const two = planTaskTemplateInsert(applyDuplicate(sheet, one), template, { below: null, pool: [], mint });
  const pred = findSystemColumn(sheet.columns, "predecessors")!.id;
  assert.ok(one.rows.every((r) => !two.rows.some((s) => s.id === r.id)));
  assert.equal(readLinks(two.rows[2]!.cells[pred])[0]!.from, two.rows[1]!.id, "the second a2 follows the second a1");
});

// ── File ─────────────────────────────────────────────────────────────────────────────────────

test("a template survives the file round trip exactly", () => {
  const { template } = saveA();
  const text = taskTemplateFileText(template);
  assert.equal(JSON.parse(text).kind, TASK_TEMPLATE_FILE_KIND);
  const back = readTaskTemplateFile(text);
  assert.ok("template" in back, JSON.stringify(back));
  assert.deepEqual(back.template, template);
  assert.equal(taskTemplateFileName({ name: "Pour a slab: level 2/3" }), "Pour a slab level 2 3.amtask");
});

test("a file that is not a task template, is newer, or is damaged is refused with the reason", () => {
  const { template } = saveA();
  assert.deepEqual(readTaskTemplateFile("not json"), { error: "This file is not a task template: it is not readable as one." });
  assert.deepEqual(readTaskTemplateFile(JSON.stringify({ kind: "something-else", version: 1, template })), { error: "This file is not a task template." });
  assert.match((readTaskTemplateFile(JSON.stringify({ kind: TASK_TEMPLATE_FILE_KIND, version: TASK_TEMPLATE_FILE_VERSION + 1, template })) as { error: string }).error, /newer version/);
  // A child listed before its parent cannot be rebuilt as an outline.
  const reversed = { ...template, rows: [...template.rows].reverse() };
  assert.match((readTaskTemplateFile(JSON.stringify({ kind: TASK_TEMPLATE_FILE_KIND, version: 1, template: reversed })) as { error: string }).error, /damaged/);
  // Control: the same file in the right order reads.
  assert.ok("template" in readTaskTemplateFile(JSON.stringify({ kind: TASK_TEMPLATE_FILE_KIND, version: 1, template })));
});

// ── pinned by the 0.6.5 mutation sweep ──────────────────────────────────────────────────────────

test("the anchor: the earliest computed start — or, with none, the earliest DATE cell (a date column's, never a text that looks like one)", () => {
  const { sheet, c } = source();
  const withCells = {
    ...sheet,
    rows: sheet.rows.map((r) => (r.id === "row_a2" ? { ...r, cells: { ...r.cells, [c.deadline]: "2026-01-02", [c.notes]: "2026-01-01" } } : r)),
  } as Sheet;
  const fromStarts = captureTaskTemplate(withCells, ["row_A"], { name: "T", pool: [], starts })!;
  assert.equal(fromStarts.template.anchor, "2026-01-05", "the computed starts decide; a dated cell earlier than them does not");
  const noStarts = captureTaskTemplate(sheet, ["row_A"], { name: "T", pool: [] })!;
  assert.equal(noStarts.template.anchor, "2026-01-20", "no computed start: the deadline, the one date cell");
  const textDate = captureTaskTemplate(
    { ...sheet, rows: sheet.rows.map((r) => (r.id === "row_a2" ? { ...r, cells: { ...r.cells, [c.notes]: "2026-01-01" } } : r)) } as Sheet,
    ["row_A"],
    { name: "T", pool: [] },
  )!;
  assert.equal(textDate.template.anchor, "2026-01-20", "a Notes cell that reads like a date is not a date");
});

test("insert from a hand-edited file whose rows are not depth-first: the block goes in OUTLINE order", () => {
  const { template } = saveA();
  // A, then a sibling B, then a1 under A — every parent before its children, which the file format
  // accepts, but not depth-first.
  const [a, a1] = template.rows;
  const b = { ...a!, key: "tB", cells: { ...a!.cells, [template.columns.find((x) => x.isName)!.key]: "B" }, links: [] };
  const handEdited: TaskTemplate = { ...template, rows: [a!, b, { ...a1!, links: [] }] };
  const sheet = target(true);
  const plan = planTaskTemplateInsert(sheet, handEdited, { below: null, pool: [], mint });
  const after = applyDuplicate(sheet, plan);
  assert.deepEqual(names(after, after.rows), ["P", "Q", "A", "a1", "B"]);
  assert.ok(ordersWellFormed(after.rows));
});

test("insert below a row that SHARES its order key with a sibling (two replicas not yet reconciled) — the sibling is no bound", () => {
  const { template } = saveA();
  const sheet = target(true);
  const twin = { ...sheet.rows[0]!, id: "row_P2", cells: { ...sheet.rows[0]!.cells } } as Row; // P2 has P's key, "c"
  const withTwin = { ...sheet, rows: [sheet.rows[0]!, twin, sheet.rows[1]!] } as Sheet;
  const plan = planTaskTemplateInsert(withTwin, template, { below: "row_P", pool: [], mint });
  const top = plan.rows.find((r) => r.parentId === null)!;
  assert.ok(top.order > "c" && top.order < "e", `the new block's key ${top.order} sits between P ("c") and Q ("e")`);
});

test("insertSentence: no links is not 'and 0 links'; the first-task pin only with a date AND a task it pinned; one broken link 'was'", () => {
  const { template } = saveA();
  const plan = planTaskTemplateInsert(target(true), template, { below: null, pool: [], mint });
  const quiet = { ...plan, linksMade: 0, startNoEarlierThan: null, constrained: 0, linksBroken: 0, missingResources: [], columnsMissing: [], recurring: [], recurringNotKept: [], occurrenceLinksDropped: 0 };
  assert.equal(insertSentence("T", quiet), "Inserted “T”: 3 rows.");
  assert.equal(insertSentence("T", { ...quiet, startNoEarlierThan: "2026-03-09", constrained: 0 }), "Inserted “T”: 3 rows.", "a date that pinned nothing is not said");
  assert.equal(insertSentence("T", { ...quiet, startNoEarlierThan: null, constrained: 2 }), "Inserted “T”: 3 rows.", "nothing is pinned without a date");
  assert.equal(insertSentence("T", { ...quiet, linksBroken: 1 }), "Inserted “T”: 3 rows. 1 link named a row the template does not have and was left off.");
  assert.equal(insertSentence("T", { ...quiet, linksBroken: 2 }), "Inserted “T”: 3 rows. 2 links named a row the template does not have and were left off.");
});

test("insert at the END: after the LAST top-level row by key — whatever rows sit below it, and however late its key", () => {
  const { template } = saveA();
  const sheet = target(true);
  const name = sheet.columns[0]!.id as string;
  // Top-level keys late in the alphabet, and a child (with an early key) last in the row list.
  const rows = [
    { id: "row_P", parentId: null, order: "w", cells: { [name]: "P" } },
    { id: "row_Q", parentId: null, order: "y", cells: { [name]: "Q" } },
    { id: "row_q1", parentId: "row_Q", order: "a", cells: { [name]: "q1" } },
  ] as Row[];
  const plan = planTaskTemplateInsert({ ...sheet, rows } as Sheet, template, { below: null, pool: [], mint });
  const top = plan.rows.find((r) => r.parentId === null)!;
  assert.ok(top.order > "y", `the new block's key ${top.order} must sort after Q's ("y")`);
});

test("insert with a start that is not a date pins nothing; into a sheet with NO start, dates do not move", () => {
  const { template } = saveA();
  const sheet = target(true);
  const con = findSystemColumn(sheet.columns, "constraint")!.id;
  const bad = planTaskTemplateInsert(sheet, template, { below: null, start: "soon", pool: [], mint });
  assert.equal(bad.constrained, 0);
  assert.ok(bad.rows.every((r) => r.cells[con] === undefined), "a constraint was written from a start that is not a date");
  const noStart = { ...sheet, schedule: { ...sheet.schedule, projectStart: null, dataDate: null } } as Sheet;
  const still = planTaskTemplateInsert(noStart, template, { below: null, pool: [], mint });
  const deadline = findSystemColumn(sheet.columns, "deadline")!.id;
  assert.equal(still.shiftDays, 0);
  assert.equal(still.rows[2]!.cells[deadline], "2026-01-20", "the deadline as it was saved");
});

test("a start date pins the first tasks that have NO constraint of their own (or ASAP) — a task's own constraint stays", () => {
  const { template } = saveA();
  const sheet = target(true);
  const con = template.columns.find((c) => c.system === "constraint");
  const conKey = con?.key ?? "cX";
  const columns = con ? template.columns : [...template.columns, { key: conKey, name: "Constraint", type: "dropdown" as const, system: "constraint", isName: false }];
  // a1 is the first task: give it a constraint of its own.
  const own: TaskTemplate = { ...template, columns, rows: template.rows.map((r) => (r.key === template.rows[1]!.key ? { ...r, cells: { ...r.cells, [conKey]: "mustStartOn" } } : r)) };
  const plan = planTaskTemplateInsert(sheet, own, { below: null, start: "2026-03-09", pool: [], mint });
  const conCol = findSystemColumn(sheet.columns, "constraint")!.id;
  assert.equal(plan.rows[1]!.cells[conCol], "mustStartOn", "the task's own constraint was overwritten");
  assert.equal(plan.constrained, 0);
});

test("the sentences: plain tasks are 'tasks', nothing outside or left behind is said, and two missing resources join with 'and'", () => {
  const { sheet } = source();
  const plain = captureTaskTemplate(sheet, ["row_E"], { name: "One", pool: [] })!;
  assert.equal(captureSentence(plain), "Saved “One” as a task template: 1 task.");
  const { template } = saveA();
  const plan = planTaskTemplateInsert(target(true), template, { below: null, pool: [], mint });
  const quiet = { ...plan, summaries: 0, linksMade: 0, startNoEarlierThan: null, constrained: 0, linksBroken: 0, missingResources: ["Pump", "Crane"], columnsMissing: [], recurring: [], recurringNotKept: [], occurrenceLinksDropped: 0 };
  assert.equal(insertSentence("T", quiet), "Inserted “T”: 3 tasks. Not in the resource pool, so not assigned: Pump and Crane.");
});

/** A weekly "Meeting" of three from Mon 2 Nov 2026, captured whole — after `edit` has had its way with the sheet. */
function recurringTemplate(edit: (sheet: Sheet, ids: { summary: string; occ: string[] }, col: (k: string) => string) => Sheet = (s) => s) {
  const base = createScheduleSheet("R");
  const made = planCreateRecurring(base, { name: "Meeting", pattern: RecurrencePatternSchema.parse({ every: "week", weekdays: [1], start: "2026-11-02", count: 3 }) });
  assert.ok(!("error" in made));
  const col = (k: string) => (k === "name" ? base.columns[0]!.id : findSystemColumn(base.columns, k as never)!.id) as string;
  const sheet = edit(made.sheet, { summary: String(made.summaryId), occ: made.occurrences.map((o) => String(o.rowId)) }, col);
  return captureTaskTemplate(sheet, [String(made.summaryId)], { name: "Weekly", pool: [] })!.template;
}
const setCell = (sheet: Sheet, rowId: string, colId: string, v: unknown): Sheet =>
  ({ ...sheet, rows: sheet.rows.map((r) => (String(r.id) === rowId ? { ...r, cells: { ...r.cells, [colId]: v } } : r)) }) as Sheet;
const insertRecurring = (template: TaskTemplate) =>
  planTaskTemplateInsert(createScheduleSheet("Other"), template, { below: null, start: "2026-12-07", pool: [], mint });

test("a recurring task saved without a name is inserted as 'A recurring task'", () => {
  const t = recurringTemplate((s, ids, col) => setCell(s, ids.summary, col("name"), ""));
  assert.deepEqual(insertRecurring(t).recurring.map((r) => r.name), ["A recurring task"]);
});

test("the inserted pattern starts from its first occurrence's MOVED date — unless that date is before the pattern's own start", () => {
  // The first occurrence was moved by hand to Fri 30 Oct, BEFORE the pattern's start (Mon 2 Nov).
  const early = recurringTemplate((s, ids, col) => setCell(s, ids.occ[0]!, col("constraintDate"), "2026-10-30"));
  const plan = insertRecurring(early);
  assert.equal(plan.shiftDays, 38, "control: the anchor is the 30 Oct date, and 7 Dec is 38 days on");
  assert.deepEqual(plan.recurring.map((r) => r.start), ["2026-12-10"], "the pattern's own start (2 Nov) moved 38 days — not 30 Oct moved");
});

test("a constraint-date cell holding TEXT is not an occurrence date", () => {
  // The first occurrence's date cell says "(moved)": the first DATE is the second occurrence's, 9 Nov.
  const t = recurringTemplate((s, ids, col) => setCell(s, ids.occ[0]!, col("constraintDate"), "(moved)"));
  const plan = insertRecurring(t);
  assert.equal(plan.shiftDays, 28, "control: the anchor is 9 Nov, and 7 Dec is 28 days on");
  assert.deepEqual(plan.recurring.map((r) => r.start), ["2026-12-07"], "from 9 Nov moved — not from the pattern's 2 Nov");
});

test("a free name: the name itself, else the first numbered one not taken", () => {
  assert.equal(freeName("Pour a slab", ["Strip"]), "Pour a slab");
  assert.equal(freeName("Pour a slab", ["pour a slab", "Pour a slab (2)"]), "Pour a slab (3)");
});
