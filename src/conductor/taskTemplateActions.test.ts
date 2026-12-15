/**
 * Task templates at the ACTION boundary — `taskTemplate.save`, `.insert`, `.list`, `.rename`,
 * `.delete`, `.export`, `.import` — driven through the conductor exactly as the two dialogs, the
 * menus and an agent reach them, plus the menu doors.
 *
 * ⚠ `configSave` needs somewhere to write: Node has no `localStorage`, so it is stubbed — without it
 * every save would (correctly) report a failed write, and a persistence test would be testing the
 * failure path. `templateActions.test.ts` does the same.
 *
 * The schedule: the worked example plus a "Pour" summary over three chained tasks
 * (Formwork → Rebar (SS +1d) → Pour), with an outside link Excavate → Formwork, and Formwork carrying
 * the Concrete crew and a Pump.
 */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const stored = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
};

const { conductor } = await import("./actions");
const { useSheetStore } = await import("../store/sheetStore");
const { useTaskTemplatesStore } = await import("../state/taskTemplatesStore");
const { useResourcePoolStore } = await import("../state/resourcePoolStore");
const { useNoticeStore } = await import("../state/noticeStore");
const { useTemplateDialogStore } = await import("../state/templateDialogStore");
const { MENUS, MENU_SURFACE, openMenuSurface } = await import("../ui/MenuBar");
const { describe } = await import("../ui/resultSentence");
const { demoSheet } = await import("../model/factory");
const { findSystemColumn } = await import("../model/column");
const { readLinks } = await import("../model/predecessorCell");
const { ResourceSchema } = await import("../model/resource");
const { newId } = await import("../model/ids");
const { diffSheet } = await import("../sync/diff");
type Row = import("../model").Row;
type Sheet = import("../model").Sheet;

const st = () => useSheetStore.getState();
const run = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.equal(r.ok, true, `${name} failed to dispatch: ${r.ok ? "" : r.error}`);
  return (r.ok ? r.result : {}) as Record<string, unknown>;
};
const nameCol = () => st().sheet.columns[0]!.id as string;
const idOf = (name: string, nth = 0) => st().sheet.rows.filter((r) => r.cells[nameCol()] === name)[nth]!.id as string;
const col = (k: Parameters<typeof findSystemColumn>[1]) => findSystemColumn(st().sheet.columns, k)!.id as string;

const crew = ResourceSchema.parse({ id: newId("resource"), kind: "crew", name: "Concrete crew" });

function fixture() {
  const base = demoSheet();
  const c = (k: Parameters<typeof findSystemColumn>[1]) => findSystemColumn(base.columns, k)!.id as string;
  const name = base.columns[0]!.id as string;
  const excavate = base.rows.find((r) => r.cells[name] === "Excavate")!.id as string;
  const last = base.rows.filter((r) => r.parentId === null).map((r) => r.order).sort().pop()!;
  const row = (id: string, parentId: string | null, order: string, cells: Record<string, unknown>): Row => ({ id, parentId, order, cells }) as Row;
  const added: Row[] = [
    row("row_pour", null, `${last}m`, { [name]: "Pour" }),
    row("row_form", "row_pour", "c", { [name]: "Formwork", [c("duration")]: "2d", [c("predecessors")]: [`${excavate}:FS:0`], [c("actualStart")]: "2026-01-05" }),
    row("row_rebar", "row_pour", "e", { [name]: "Rebar", [c("duration")]: "3d", [c("predecessors")]: ["row_form:SS:1"] }),
    row("row_conc", "row_pour", "g", { [name]: "Pour", [c("duration")]: "1d", [c("predecessors")]: ["row_rebar:FS:0"] }),
  ];
  const pump = newId("resource");
  const sheet: Sheet = {
    ...base,
    rows: [...base.rows, ...added],
    assignments: {
      row_form: [
        { id: newId("assignment"), resourceId: crew.id, units: 3, unitKind: "headcount", rateName: "standard", driving: true, from: null, to: null },
        { id: newId("assignment"), resourceId: pump, units: 100, unitKind: "percent", rateName: "standard", driving: true, from: null, to: null },
      ],
    } as Sheet["assignments"],
  };
  st().replaceSheet(sheet);
  useSheetStore.setState({ documentOpen: true, dirty: false, pendingEdit: false });
  // The pool knows the crew, and once knew the pump by name.
  useResourcePoolStore.setState({ pool: [crew, ResourceSchema.parse({ id: pump, kind: "equipment", name: "Pump" })] });
}

const select = (rowId: string) => st().select(rowId as never, nameCol() as never);

async function savePour() {
  select("row_pour");
  return run("taskTemplate.save", { name: "Pour a slab", description: "Ground-bearing slab" });
}

beforeEach(() => {
  stored.clear();
  useTaskTemplatesStore.setState({ templates: [] });
  useNoticeStore.setState({ notice: null });
  fixture();
});

test("save keeps the selected summary and its tasks — per user, not in the schedule — and changes nothing on the sheet", async () => {
  const before = st().sheet;
  const depth = st().past.length;
  const r = await savePour();
  assert.equal(r.error, undefined, String(r.error));
  assert.equal(r.saved, "Pour a slab");
  assert.equal(r.rows, 4);
  assert.equal(r.linksKept, 2, "Formwork → Rebar and Rebar → Pour");
  assert.equal(r.linksLeftOut, 1, "Excavate → Formwork");
  assert.equal(st().sheet, before, "the schedule itself is untouched");
  assert.equal(st().past.length, depth, "nothing to undo");
  const kept = JSON.parse(stored.get("amalgative-task-templates") ?? "[]");
  assert.equal(kept.length, 1, "written to the per-user shelf");
  assert.equal(kept[0].name, "Pour a slab");
  assert.equal(
    useNoticeStore.getState().notice?.text,
    "Saved “Pour a slab” as a task template: 4 rows and 2 links; 1 link to rows outside was left out. Progress was not saved.",
  );
  // A second save under the same name is refused; with replace it overwrites in place.
  const again = await run("taskTemplate.save", { name: "pour a slab" });
  assert.match(String(again.error), /already a task template called "Pour a slab"/);
  const replaced = await run("taskTemplate.save", { name: "pour a slab", replace: true });
  assert.equal(replaced.replaced, true);
  assert.equal(useTaskTemplatesStore.getState().templates.length, 1);
});

test("save with nothing selected is refused in words", async () => {
  useSheetStore.setState({ selection: { rowId: null, columnId: null, anchorRowId: null, anchorColumnId: null } as never });
  const r = await run("taskTemplate.save", { name: "Nothing" });
  assert.equal(r.error, "Select the rows to save as a task template first.");
});

test("resolveTaskTemplate: by id or by name — the one meant, not another — and refusals for none, unknown and ambiguous (0.6.5 mutation sweep)", async () => {
  const { resolveTaskTemplate } = await import("./taskTemplates");
  assert.match(String((resolveTaskTemplate("Pour a slab") as { error: string }).error), /^There are no task templates yet/);
  await savePour();
  select("row_pour");
  await run("taskTemplate.save", { name: "Second slab" });
  const [first, second] = useTaskTemplatesStore.getState().templates;
  assert.equal((resolveTaskTemplate(second!.id) as { id: string }).id, second!.id, "by id");
  assert.equal((resolveTaskTemplate("second SLAB") as { id: string }).id, second!.id, "by name, any case");
  assert.equal((resolveTaskTemplate("Pour a slab") as { id: string }).id, first!.id);
  assert.match(String((resolveTaskTemplate("Nothing like it") as { error: string }).error), /^No task template called "Nothing like it"\. Saved: /);
  // Two of one name: refused, with the ids to choose between.
  useTaskTemplatesStore.setState({ templates: [first!, { ...second!, name: "Pour a slab" }] });
  assert.match(String((resolveTaskTemplate("Pour a slab") as { error: string }).error), /^More than one task template is called "Pour a slab"/);
});

test("replacing one template, or deleting one, leaves the OTHERS as they were (0.6.5 mutation sweep)", async () => {
  await savePour();
  select("row_pour");
  await run("taskTemplate.save", { name: "Second slab" });
  const [pour, second] = useTaskTemplatesStore.getState().templates;
  select("row_pour");
  const replaced = await run("taskTemplate.save", { name: "Second slab", description: "replaced", replace: true });
  assert.equal(replaced.replaced, true);
  const after = useTaskTemplatesStore.getState().templates;
  assert.deepEqual(after.map((t) => [t.id, t.name]), [[pour!.id, "Pour a slab"], [second!.id, "Second slab"]]);
  assert.equal(after[0], pour, "the other template is the same one, untouched");
  assert.equal(after[1]!.description, "replaced");
  await run("taskTemplate.delete", { template: pour!.id });
  assert.deepEqual(useTaskTemplatesStore.getState().templates.map((t) => t.name), ["Second slab"]);
});

test("save naming a row that is not on the sheet is refused, and nothing is saved (0.6.5 mutation sweep)", async () => {
  fixture();
  const before = useTaskTemplatesStore.getState().templates.length;
  const r = await run("taskTemplate.save", { name: "Ghost", rows: [idOf("Pour slab"), "row_nope"] });
  assert.equal(r.error, "No row row_nope on this sheet.");
  assert.equal(useTaskTemplatesStore.getState().templates.length, before);
});

test("⛔ insert: below the selection, links recreated, progress empty, dates from the links, ONE undo step", async () => {
  await savePour();
  const target = idOf("Excavate");
  select(target);
  const before = st().sheet;
  const depth = st().past.length;
  const r = await run("taskTemplate.insert", { template: "Pour a slab", start: "2026-02-02" });
  assert.equal(r.error, undefined, String(r.error));
  assert.equal(r.inserted, 4);
  assert.equal(st().past.length, depth + 1, "one undo step");

  const made = r.rows as string[];
  const at = st().sheet.rows.findIndex((x) => x.id === target);
  assert.deepEqual(st().sheet.rows.slice(at + 1, at + 5).map((x) => x.id), made, "directly below Excavate");
  const [pour, form, rebar, conc] = made.map((id) => st().sheet.rows.find((x) => x.id === id)!);
  assert.equal(form!.parentId, pour!.id);
  assert.equal(pour!.parentId, st().sheet.rows[at]!.parentId, "at Excavate's level");
  assert.deepEqual(readLinks(rebar!.cells[col("predecessors")]), [{ from: form!.id, type: "SS", lagDays: 1 }]);
  assert.deepEqual(readLinks(conc!.cells[col("predecessors")]), [{ from: rebar!.id, type: "FS", lagDays: 0 }]);
  assert.equal(form!.cells[col("predecessors")], undefined, "the outside link Excavate → Formwork is not recreated");
  assert.equal(form!.cells[col("actualStart")], undefined, "progress starts empty");
  assert.equal(form!.cells[col("duration")], "2d");

  // Scheduled: Formwork no earlier than the date, Rebar one working day after it starts.
  const d = st().derived!;
  assert.equal(d.tasks.get(form!.id)!.start, "2026-02-02");
  assert.equal(d.tasks.get(rebar!.id)!.start, "2026-02-03");
  // The originals are untouched.
  assert.deepEqual(readLinks(st().sheet.rows.find((x) => x.id === "row_rebar")!.cells[col("predecessors")]), [{ from: "row_form", type: "SS", lagDays: 1 }]);

  // Selected, and said with Undo.
  assert.deepEqual(st().selection.rows, made);
  const notice = useNoticeStore.getState().notice!;
  assert.equal(notice.text, r.said);
  assert.equal(notice.undoAfter, st().sheet);
  assert.match(String(r.said), /^Inserted “Pour a slab”: 4 rows and 2 links\. The first task starts no earlier than 2026-02-02\./);

  // The room hears new rows only.
  const diff = diffSheet(before, st().sheet);
  assert.deepEqual(diff.deletes, []);
  assert.ok(diff.cells.every((c) => made.includes(c.rowId)), "no existing row's cell was touched");

  st().undo();
  assert.equal(st().sheet, before, "one undo puts it back exactly");
});

test("insert re-links resources by name in this workspace's pool, and names the one it cannot find", async () => {
  await savePour();
  // Another workspace: the crew under a new id, and no pump at all.
  const theirs = ResourceSchema.parse({ id: newId("resource"), kind: "crew", name: "Concrete crew" });
  useResourcePoolStore.setState({ pool: [theirs] });
  const r = await run("taskTemplate.insert", { template: "Pour a slab", atEnd: true });
  const form = (r.rows as string[])[1]!;
  assert.deepEqual(st().sheet.assignments[form]!.map((a) => [a.resourceId, a.units]), [[theirs.id, 3]]);
  assert.equal(r.resourcesAssigned, 1);
  assert.deepEqual(r.resourcesNotInPool, ["Pump"]);
  assert.match(String(useNoticeStore.getState().notice?.text), /Not in the resource pool, so not assigned: Pump\./);
  // At the end, as asked.
  assert.deepEqual(st().sheet.rows.slice(-4).map((x) => x.id), r.rows);
});

test("insert with no selection goes at the end; an unknown template or row is refused", async () => {
  await savePour();
  useSheetStore.setState({ selection: { rowId: null, columnId: null, anchorRowId: null, anchorColumnId: null } as never });
  const r = await run("taskTemplate.insert", { template: "Pour a slab" });
  assert.deepEqual(st().sheet.rows.slice(-4).map((x) => x.id), r.rows);
  assert.match(String((await run("taskTemplate.insert", { template: "Strip" })).error), /No task template called "Strip"/);
  assert.equal((await run("taskTemplate.insert", { template: "Pour a slab", below: "row_nope" })).error, "No row row_nope on this sheet.");
  assert.match(String((await run("taskTemplate.insert", { template: "Pour a slab", start: "2026-02-31" })).error), /is not a date/);
});

test("export and import: the file round trip, a second import is numbered, and a stray file is refused", async () => {
  await savePour();
  const file = await run("taskTemplate.export", { template: "Pour a slab" });
  assert.equal(file.filename, "Pour a slab.amtask");
  const a = await run("taskTemplate.import", { text: file.text as string });
  assert.equal(a.imported, "Pour a slab (2)");
  assert.equal(a.renamedFrom, "Pour a slab");
  const list = useTaskTemplatesStore.getState().templates;
  assert.equal(list.length, 2);
  assert.notEqual(list[0]!.id, list[1]!.id, "a fresh id, so neither overwrites the other");
  assert.deepEqual(list[1]!.rows, list[0]!.rows, "the rows came across exactly");
  // The imported one inserts like the original.
  const r = await run("taskTemplate.insert", { template: "Pour a slab (2)", atEnd: true });
  assert.equal(r.inserted, 4);
  assert.equal(r.links, 2);
  assert.deepEqual(await run("taskTemplate.import", { text: "{}" }), { error: "This file is not a task template." });
});

test("rename and delete, by name or id; an ambiguous or taken name is refused", async () => {
  await savePour();
  const id = useTaskTemplatesStore.getState().templates[0]!.id;
  await run("taskTemplate.import", { text: (await run("taskTemplate.export", { template: id })).text as string, name: "Strip" });
  assert.match(String((await run("taskTemplate.rename", { template: "Strip", name: "pour a slab" })).error), /already a task template/);
  assert.deepEqual(await run("taskTemplate.rename", { template: id, name: "Slab" }), { renamed: "Pour a slab", to: "Slab" });
  const listed = (await run("taskTemplate.list")).templates as { name: string; rows: number; links: number; resources: string[] }[];
  assert.deepEqual(listed.map((t) => [t.name, t.rows, t.links]), [["Slab", 4, 2], ["Strip", 4, 2]]);
  assert.deepEqual(listed[0]!.resources, ["Concrete crew", "Pump"]);
  assert.deepEqual(await run("taskTemplate.delete", { template: "strip" }), { deleted: "Strip", remaining: 1 });
});

test("the doors: Insert ▸ From task template… and Save as task template… open their dialogs; File ▸ Import takes a file", async () => {
  const insert = MENUS.find((m) => m.label === "Insert")!;
  const from = insert.items.find((i) => i.action === "taskTemplate.insert")!;
  const save = insert.items.find((i) => i.action === "taskTemplate.save")!;
  assert.equal(from.label, "From task template…");
  assert.equal(save.label, "Save as task template…");
  assert.deepEqual(MENU_SURFACE["taskTemplate.insert"], { dialog: "insertTaskTemplate" });
  const openers = { calendar: () => {}, baseline: () => {}, panel: () => {} };
  useTemplateDialogStore.getState().close();
  assert.equal(await openMenuSurface(from, openers), true);
  assert.equal(useTemplateDialogStore.getState().open, "insertTask");
  assert.equal(await openMenuSurface(save, openers), true);
  assert.equal(useTemplateDialogStore.getState().open, "saveTask");
  useTemplateDialogStore.getState().close();
  const imp = MENUS.find((m) => m.label === "File")!.items.find((i) => i.label === "Import")!.items!.find((i) => i.action === "taskTemplate.import")!;
  assert.deepEqual(imp.file, { accept: ".amtask,.json", param: "text" });
  // The menu's sentence stays quiet where the action showed its own notice — and not on a refusal.
  assert.deepEqual(describe("taskTemplate.insert", { inserted: 4, said: "Inserted." }), { kind: "quiet" });
  assert.notDeepEqual(describe("taskTemplate.insert", { error: "No task template called \"x\"." }), { kind: "quiet" });
});

test("⛔ a recurring task inserted from a task template opens folded, as a new one does — no existing fold changes, one undo step", async () => {
  const made = await run("recurrence.create", { name: "Site meeting", every: "week", weekdays: ["monday"], start: "2026-02-02", count: 3 });
  assert.equal(made.error, undefined, String(made.error));
  const original = made.rowId as string;
  // Open the original; fold an unrelated summary. Neither may change.
  st().setCollapsed(new Set(["row_pour" as never]));
  select(original);
  const saved = await run("taskTemplate.save", { name: "Meeting" });
  assert.equal(saved.error, undefined, String(saved.error));
  select("row_pour");
  const depth = st().past.length;
  const r = await run("taskTemplate.insert", { template: "Meeting", start: "2026-03-02" });
  assert.equal(r.error, undefined, String(r.error));
  assert.equal((r.recurringTasks as unknown[]).length, 1, "it came in repeating");
  const copy = (r.rows as string[])[0]!;
  assert.ok(copy in st().sheet.recurrences);
  const folded = st().view.collapsed;
  assert.ok(folded.has(copy as never), "the inserted recurring task is folded");
  assert.ok(!folded.has(original as never), "the original stays open");
  assert.ok(folded.has("row_pour" as never), "an unrelated fold is kept");
  assert.equal(folded.size, 2);
  assert.equal(st().past.length, depth + 1, "one undo step");
});

test("a task template with nothing repeating folds nothing on insert", async () => {
  await savePour();
  const before = st().view.collapsed;
  await run("taskTemplate.insert", { template: "Pour a slab" });
  assert.equal(st().view.collapsed, before);
});
