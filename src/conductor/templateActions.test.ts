/**
 * §18.4's templates at the ACTION boundary — `file.newFromTemplate`, `template.list`, `.save`,
 * `.rename`, `.delete` — and the two menu doors.
 *
 * ⚠ `configSave` needs somewhere to write: Node has no `localStorage`, and without the stub every
 * save would fail and `template.save` would (correctly) report it — so a persistence test would be
 * testing the failure path. `keybindingsEdit.test.ts` stubs it the same way.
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
const { useTemplatesStore } = await import("../state/templatesStore");
const { useCommentsStore } = await import("../state/commentsStore");
const { useHistoryStore } = await import("../state/historyStore");
const { useTemplateDialogStore } = await import("../state/templateDialogStore");
const { MENUS, MENU_SURFACE, openMenuSurface } = await import("../ui/MenuBar");
const { demoSheet } = await import("../model/factory");
const { findSystemColumn } = await import("../model/column");
const { nextMonday, localToday } = await import("../model/scheduleTemplate");
const { CommentSchema } = await import("../model/comment");
const { newId } = await import("../model/ids");

const store = () => useSheetStore.getState();
const run = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.equal(r.ok, true, `${name} failed to dispatch: ${r.ok ? "" : r.error}`);
  return (r.ok ? r.result : {}) as Record<string, unknown>;
};
const names = () => store().sheet.rows.map((r) => String(r.cells[store().sheet.columns[0].id]));

beforeEach(() => {
  stored.clear();
  useTemplatesStore.setState({ templates: [] });
  store().setSheet(demoSheet());
  useSheetStore.setState({ dirty: false, pendingEdit: false });
});

test("template.list offers Blank, then the three starters, then nothing of yours on a first run", async () => {
  const { templates } = await run("template.list");
  const list = templates as { id: string; name: string; kind: string; rows: number }[];
  assert.deepEqual(
    list.map((t) => [t.name, t.kind]),
    [
      ["Blank", "blank"],
      ["Building fit-out", "starter"],
      ["Earthworks and drainage package", "starter"],
      ["Programme with 5-day and 7-day calendars", "starter"],
    ],
  );
  assert.ok(list.slice(1).every((t) => t.rows >= 10));
});

test("⛔ New from Building fit-out with a start date: the schedule is on screen with dates, no file and nothing to undo", async () => {
  // A previous document's conversation and log, which must not follow into the new one.
  useCommentsStore.getState().load([CommentSchema.parse({ id: newId("comment"), rowId: null, author: "A", at: 1, body: "old job" })]);
  useHistoryStore.getState().load([{ id: "hist_1", at: 1, author: "A", kind: "cell" }], 1);
  useSheetStore.setState({ path: "/tmp/old.amsq", documentOpen: false });

  const r = await run("file.newFromTemplate", { template: "Building fit-out", start: "2026-11-02" });
  assert.equal(r.error, undefined, String(r.error));
  assert.equal(r.created, "Building fit-out");
  const s = store();
  assert.equal(s.documentOpen, true, "the start screen goes");
  assert.equal(s.sheet.name, "Building fit-out");
  assert.equal(s.sheet.schedule.projectStart, "2026-11-02");
  assert.ok(names().includes("Practical completion"));
  assert.equal(s.derived?.projectStart, "2026-11-02", "it has been scheduled");
  assert.ok(s.derived && s.derived.tasks.size === s.sheet.rows.length, "every row has a bar");
  assert.equal(r.finish, s.derived?.projectFinish);
  assert.equal(s.path, null, "a new document has no file");
  assert.equal(s.past.length, 0, "and nothing to undo");
  assert.deepEqual(useCommentsStore.getState().comments, [], "no comments carried over");
  assert.deepEqual(useHistoryStore.getState().entries, [], "no history carried over");
});

test("⛔ File ▸ New (blank) also starts with no comments and no history from the previous schedule", async () => {
  useCommentsStore.getState().load([CommentSchema.parse({ id: newId("comment"), rowId: null, author: "A", at: 1, body: "old job" })]);
  useHistoryStore.getState().load([{ id: "hist_1", at: 1, author: "A", kind: "cell" }], 1);
  await run("file.new");
  assert.deepEqual(useCommentsStore.getState().comments, []);
  assert.deepEqual(useHistoryStore.getState().entries, []);
});

test("Blank from the chooser takes the chosen start and name; with no start it defaults to next Monday", async () => {
  await run("file.newFromTemplate", { template: "blank", start: "2027-02-01", name: "Tender programme" });
  assert.equal(store().sheet.schedule.projectStart, "2027-02-01");
  assert.equal(store().sheet.name, "Tender programme");
  assert.equal(store().sheet.rows.length, 10, "ten rows to type into, as File ▸ New gives");
  assert.equal(store().past.length, 0, "the name is not an undo step");

  await run("file.newFromTemplate", { template: "Earthworks and drainage package" });
  assert.equal(store().sheet.schedule.projectStart, nextMonday(localToday()));
});

test("a schedule with unsaved changes is not discarded unless the caller says so", async () => {
  useSheetStore.setState({ dirty: true, documentOpen: true });
  const refused = await run("file.newFromTemplate", { template: "Building fit-out" });
  assert.match(String(refused.error), /unsaved changes/);
  assert.equal(store().sheet.name, "Ground floor — worked example", "the open schedule is untouched");
  const done = await run("file.newFromTemplate", { template: "Building fit-out", replaceUnsaved: true });
  assert.equal(done.error, undefined);
  assert.equal(store().sheet.name, "Building fit-out");
});

test("bad input is refused in words: an unknown template, a date that does not exist", async () => {
  assert.match(String((await run("file.newFromTemplate", { template: "Bridge deck" })).error), /No template called "Bridge deck"/);
  assert.match(String((await run("file.newFromTemplate", { template: "blank", start: "2026-02-31" })).error), /not a date/);
});

test("⛔ ROUND TRIP — Save as template, find it in the list, make a schedule from it, rename it, delete it", async () => {
  // A demo with progress on it, and a comment.
  const s0 = store().sheet;
  const actual = findSystemColumn(s0.columns, "actualStart")!.id;
  const excavate = s0.rows.find((r) => r.cells[s0.columns[0].id] === "Excavate")!;
  store().setCell(excavate.id, actual, "2026-01-05");
  useCommentsStore.getState().load([CommentSchema.parse({ id: newId("comment"), rowId: excavate.id, author: "A", at: 1, body: "SECRET-THREAD" })]);
  const before = names();

  const saved = await run("template.save", { name: "Slab package", description: "Ground floor slab" });
  assert.equal(saved.error, undefined, String(saved.error));
  assert.equal(saved.saved, "Slab package");
  assert.ok(Array.isArray(saved.kept) && Array.isArray(saved.leftOut), "it says what was kept and what was left out");

  // Persisted to the workspace shelf, without the progress or the comment.
  const blob = stored.get("amalgative-schedule-templates") ?? "";
  assert.ok(blob.includes("Slab package"), "written to workspace storage");
  assert.ok(!blob.includes("SECRET-THREAD"), "no comment text in the template");
  assert.ok(!blob.includes(`"${actual}":"2026-01-05"`), "no actual start in the template");
  assert.ok(blob.includes("Rebar and formwork"), "the control: the rows ARE in it");

  const list = (await run("template.list")).templates as { id: string; name: string; kind: string }[];
  const mine = list.find((t) => t.name === "Slab package");
  assert.equal(mine?.kind, "saved");
  assert.equal(list.at(-1)?.name, "Slab package", "yours come after the shipped ones");

  // Make a schedule from it.
  useSheetStore.setState({ dirty: false });
  await run("file.newFromTemplate", { template: "Slab package", start: "2026-09-07" });
  assert.deepEqual(names(), before, "every row arrived, in order");
  assert.equal(store().sheet.schedule.projectStart, "2026-09-07");
  const s1 = store().sheet;
  const actual1 = findSystemColumn(s1.columns, "actualStart")!.id;
  assert.ok(s1.rows.every((r) => r.cells[actual1] === undefined), "no progress arrived");
  assert.deepEqual(useCommentsStore.getState().comments, [], "no comments arrived");
  const preds = findSystemColumn(s1.columns, "predecessors")!.id;
  assert.equal(s1.rows.filter((r) => Array.isArray(r.cells[preds]) && (r.cells[preds] as string[]).length > 0).length, 6, "the logic arrived");

  // Rename, then delete, by name.
  assert.equal((await run("template.rename", { template: "Slab package", name: "Slab, ground floor" })).to, "Slab, ground floor");
  assert.ok(stored.get("amalgative-schedule-templates")!.includes("Slab, ground floor"), "the rename is persisted");
  const del = await run("template.delete", { template: "Slab, ground floor" });
  assert.equal(del.deleted, "Slab, ground floor");
  assert.equal(((await run("template.list")).templates as unknown[]).length, 4, "back to Blank and the three starters");
  assert.ok(!stored.get("amalgative-schedule-templates")!.includes("Slab"), "the delete is persisted");
});

test("names: a clash is refused unless replacing, shipped names cannot be reused, shipped templates cannot be changed", async () => {
  const first = await run("template.save", { name: "Mine" });
  assert.equal(first.error, undefined);
  assert.match(String((await run("template.save", { name: "mine" })).error), /already a template called "Mine"/);
  const replaced = await run("template.save", { name: "Mine", replace: true });
  assert.equal(replaced.replaced, true);
  assert.equal(useTemplatesStore.getState().templates.length, 1, "replaced in place, not added");
  assert.equal(replaced.id, first.id, "and it keeps its id, so anything holding the id still finds it");
  // With another template beside it, a replace touches ONLY the one it names (mutation sweep 2026-10-06).
  assert.equal((await run("template.save", { name: "Other" })).error, undefined);
  await run("template.save", { name: "Mine", replace: true });
  assert.deepEqual(useTemplatesStore.getState().templates.map((t) => t.name).sort(), ["Mine", "Other"]);
  await run("template.delete", { template: "Other" });

  assert.match(String((await run("template.save", { name: "Building fit-out" })).error), /shipped template/);
  assert.match(String((await run("template.delete", { template: "Building fit-out" })).error), /ships with the app/);
  assert.match(String((await run("template.rename", { template: "blank", name: "x" })).error), /ships with the app/);
  assert.match(String((await run("template.rename", { template: "Mine", name: "Building fit-out" })).error), /already a template/);
  assert.match(String((await run("template.save", { name: "   " })).error), /needs a name/);
});

test("Save as template needs an open schedule with rows", async () => {
  useSheetStore.setState({ documentOpen: false });
  assert.match(String((await run("template.save", { name: "X" })).error), /Open a schedule/);
});

test("a failed write is REPORTED, and the template is not listed as if it had been saved", async () => {
  const r = await useTemplatesStore.getState().save(store().sheet, "Doomed", {
    write: async () => {
      throw new Error("disk full");
    },
  });
  assert.ok("error" in r && /disk full/.test(r.error));
  assert.deepEqual(useTemplatesStore.getState().templates, []);
});

test("⛔ the File menu's New… and Save as template… open the two template dialogs instead of dispatching", async () => {
  const file = MENUS.find((m) => m.label === "File")!;
  const newItem = file.items.find((i) => i.action === "file.newFromTemplate");
  const saveItem = file.items.find((i) => i.action === "template.save");
  assert.equal(newItem?.label, "New…");
  assert.equal(saveItem?.label, "Save as template…");
  assert.deepEqual(MENU_SURFACE["file.newFromTemplate"], { dialog: "newSchedule" });
  assert.deepEqual(MENU_SURFACE["template.save"], { dialog: "saveTemplate" });

  const openers = { calendar: () => assert.fail("calendar"), baseline: () => assert.fail("baseline"), panel: () => assert.fail("panel") };
  useTemplateDialogStore.getState().close();
  assert.equal(await openMenuSurface(newItem!, openers), true);
  assert.equal(useTemplateDialogStore.getState().open, "new");
  assert.equal(await openMenuSurface(saveItem!, openers), true);
  assert.equal(useTemplateDialogStore.getState().open, "save");
  useTemplateDialogStore.getState().close();
});

test("two saved templates with one name are refused by name — naming both ids — and reached by id", async () => {
  await run("template.save", { name: "Site A" });
  await run("template.save", { name: "Site B" });
  // ⚠ Forced past the rename guard: a workspace file merged from two machines can hold this.
  useTemplatesStore.setState({ templates: useTemplatesStore.getState().templates.map((t) => ({ ...t, name: "Twin" })) });
  const [a, b] = useTemplatesStore.getState().templates;
  const r = await run("template.delete", { template: "Twin" });
  assert.match(String(r.error), /More than one template is called "Twin"/);
  assert.ok(String(r.error).includes(a.id) && String(r.error).includes(b.id), "both candidates are named");
  assert.equal(useTemplatesStore.getState().templates.length, 2, "nothing was deleted");
  assert.equal((await run("template.delete", { template: b.id })).deleted, "Twin");
  assert.deepEqual(useTemplatesStore.getState().templates.map((t) => t.id), [a.id]);
});
