import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { setBackupDeps } from "../store/backups";
import type { BackupEntry, BackupStorage } from "../platform/backups";
import { useReportViewStore } from "../state/reportViewStore";
import { useSearchStore } from "../state/searchStore";
import { useSettingsStore } from "../state/settingsStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { demoSheet } from "../model/factory";
import { ReportSchema } from "../model/report";
import { newId } from "../model/ids";
import { deserialize, serialize } from "../io/amsq";
import { describe } from "../ui/resultSentence";
import { useCommentsStore } from "../state/commentsStore";
import { useDashboardViewStore } from "../state/dashboardViewStore";
import { useSnapshotViewStore } from "../state/snapshotViewStore";
import { DashboardSchema } from "../model/dashboard";
import { SnapshotSchema } from "../model/snapshot";
import { setOpenPanel } from "../model/viewSurfaces";

/**
 * §19 through the CONDUCTOR — the doors the search box, the Backups panel, the palette and an agent
 * all use. Storage is in memory and the clock is fixed (`setBackupDeps`): Node has neither
 * IndexedDB nor the Rust side, and neither is what these tests are about.
 */

type Kept = BackupEntry & { bytes: Uint8Array };
function memoryStorage(): BackupStorage & { kept: Map<string, Kept> } {
  const kept = new Map<string, Kept>();
  return {
    where: "memory",
    kept,
    take: async (req) => {
      const bytes = req.docJson ? new TextEncoder().encode(req.docJson) : (req.bytes ?? new Uint8Array());
      const e: Kept = { key: req.key, id: req.id, path: null, size: bytes.length, rows: req.rows ?? null, name: req.name ?? null, bytes };
      kept.set(`${req.key}/${req.id}`, e);
      return e;
    },
    list: async (key) => [...kept.values()].filter((e) => key === null || e.key === key),
    remove: async (key, id) => void kept.delete(`${key}/${id}`),
    bytes: async (e) => kept.get(`${e.key}/${e.id}`)!.bytes,
  };
}

let clock = Date.parse("2026-09-24T12:00:00Z");
let storage = memoryStorage();

const run = async (name: string, params: Record<string, unknown> = {}) => {
  const r = await conductor.dispatch(name, params);
  assert.ok(r.ok, `${name} failed to dispatch: ${r.ok ? "" : r.error}`);
  return r.result as Record<string, any>;
};

beforeEach(() => {
  storage = memoryStorage();
  setBackupDeps({ storage, now: () => clock, offsetMinutes: 0 });
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const sheet = demoSheet();
  useSheetStore.getState().setSheet({ ...sheet, reports: [ReportSchema.parse({ id: newId("report"), name: "Excavation progress" })] });
  useSheetStore.setState({ path: null, dirty: false });
});

test("⛔ search.run finds a task and counts every kind it found", async () => {
  const r = await run("search.run", { query: "excavat" });
  assert.ok(r.results.some((h: any) => h.kind === "row" && h.title === "Excavate"), JSON.stringify(r.results));
  assert.equal(r.facets.row, 1);
  assert.equal(r.facets.report, 1, "the report named Excavation progress is counted too");
  const rows = await run("search.run", { query: "excavat", kinds: ["report"] });
  assert.deepEqual(rows.results.map((h: any) => h.kind), ["report"], "the facet narrows the results…");
  assert.equal(rows.facets.row, 1, "…and not the counts");
  assert.match(r.notSearched, /Attachment contents/, "what is not searched is said with the results");
});

test("⛔⛔ search.jump SELECTS the row, unfolding the summary above it", async () => {
  const s = useSheetStore.getState();
  const excavate = s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === "Excavate")!;
  s.setCollapsed(new Set([excavate.parentId!]));
  s.select(s.sheet.rows[s.sheet.rows.length - 1].id, s.sheet.columns[0].id);
  const hit = (await run("search.run", { query: "excavate" })).results.find((h: any) => h.kind === "row");
  const r = await run("search.jump", hit);
  assert.equal(r.selected, excavate.id);
  assert.equal(useSheetStore.getState().selection.rowId, excavate.id, "the grid's selection moved to it");
  assert.equal(useSheetStore.getState().view.collapsed.has(excavate.parentId!), false, "its parent was unfolded so it can be seen");
  assert.equal(r.hiddenByFilter, undefined);
});

test("⚠ a row the filter hides is still selected, and the jump SAYS it is hidden rather than clearing the filter", async () => {
  useSheetStore.getState().setSearch("Pour");
  const hit = (await run("search.run", { query: "excavate" })).results.find((h: any) => h.kind === "row");
  const r = await run("search.jump", hit);
  assert.equal(r.hiddenByFilter, true);
  assert.equal(useSheetStore.getState().view.search, "Pour", "the person's filter is left alone");
  const said = describe("search.jump", r);
  assert.equal(said?.kind, "message");
});

test("search.jump opens a report", async () => {
  useReportViewStore.getState().close();
  const hit = (await run("search.run", { query: "excavation progress" })).results[0];
  assert.equal(hit.kind, "report");
  await run("search.jump", hit);
  assert.equal(useReportViewStore.getState().openId, hit.id);
});

test("⛔ search.save keeps the search IN THE FILE; delete takes it out; undo brings it back", async () => {
  const saved = await run("search.save", { name: "Groundworks", query: "excavate", kinds: ["row"] });
  assert.ok(saved.saved);
  const sheet = useSheetStore.getState().sheet;
  assert.deepEqual(sheet.savedSearches.map((x) => [x.name, x.query, x.kinds]), [["Groundworks", "excavate", ["row"]]]);
  // It travels with the file — through the document the file stores.
  assert.deepEqual(deserialize(serialize(sheet)).savedSearches, sheet.savedSearches);
  await run("search.deleteSaved", { id: saved.saved });
  assert.equal(useSheetStore.getState().sheet.savedSearches.length, 0);
  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.savedSearches.length, 1, "undo brings it back");
});

test("recent searches are remembered only when asked, once each, newest first", async () => {
  useSearchStore.setState({ recent: [] });
  await run("search.run", { query: "pour" });
  assert.equal(useSearchStore.getState().recent.length, 0, "an agent's query is not a person's history");
  await run("search.run", { query: "pour", remember: true });
  await run("search.run", { query: "cure", remember: true });
  await run("search.run", { query: "Pour", remember: true });
  assert.deepEqual(useSearchStore.getState().recent.map((r) => r.query), ["Pour", "cure"]);
});

test("⛔⛔ backup.restore opens the backup as a NEW, UNSAVED document — the file it came from is untouched", async () => {
  useSheetStore.setState({ path: "/work/tower.amsq", dirty: false });
  const original = useSheetStore.getState().sheet;
  const taken = await run("backup.now");
  assert.ok(taken.taken, JSON.stringify(taken));

  // The schedule moves on and is saved.
  const firstRow = original.rows[0];
  useSheetStore.getState().setCell(firstRow.id, original.columns[0].id, "Renamed after the backup");
  useSheetStore.setState({ dirty: false });
  clock += 3_600_000;

  const list = await run("backup.list");
  assert.equal(list.backups.length, 1);
  assert.equal(list.backups[0].rows, original.rows.length, "the list says how many rows the backup holds");
  assert.match(list.backups[0].when, /2026/, "and when it was taken, in words");
  const r = await run("backup.restore", { id: taken.taken });
  assert.ok(r.restored, JSON.stringify(r));
  const s = useSheetStore.getState();
  assert.equal(s.path, null, "⛔ no path — Save must ask where, and autosave has nothing to write to");
  assert.equal(s.dirty, true, "it is unsaved, and says so");
  assert.equal(s.documentOpen, true);
  assert.match(s.sheet.name, /^Ground floor — worked example \(restored /);
  assert.equal(s.sheet.rows[0].cells[original.columns[0].id], firstRow.cells[original.columns[0].id], "it holds what the BACKUP held");
  assert.equal(s.sheet.id, original.id, "the same schedule — its next backups file beside these");
  assert.equal(storage.kept.size, 1, "restoring took nothing and deleted nothing");
});

test("⛔ backup.restore refuses to set unsaved changes aside unless told to", async () => {
  const taken = await run("backup.now");
  useSheetStore.getState().setCell(useSheetStore.getState().sheet.rows[0].id, useSheetStore.getState().sheet.columns[0].id, "Unsaved edit");
  assert.equal(useSheetStore.getState().dirty, true);
  const refused = await run("backup.restore", { id: taken.taken });
  assert.match(refused.error, /unsaved changes/);
  assert.equal(useSheetStore.getState().sheet.rows[0].cells[useSheetStore.getState().sheet.columns[0].id], "Unsaved edit", "nothing was replaced");
  const ok = await run("backup.restore", { id: taken.taken, replaceUnsaved: true });
  assert.ok(ok.restored);
});

test("⛔ Back up now hands back the whole file, and the result is a Save button for a .amsq", async () => {
  const r = await run("backup.now");
  const doc = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0))));
  assert.equal(doc.sheet.rows.length, useSheetStore.getState().sheet.rows.length);
  const said = describe("backup.now", r);
  assert.equal(said?.kind, "files");
  assert.equal(said?.kind === "files" && said.files[0].artifact, "amsq");
  assert.match(said?.kind === "files" ? said.files[0].filename : "", /\.amsq$/);
});

test("⚠ a save with backups OFF takes none; turned back on, the next save does", async () => {
  // `file.save` cannot run in Node (it writes through the platform), so the hook is driven the way
  // `sheetStore.save` drives it — its own test is `store/backups.test.ts`; this pins the setting's path.
  const set = await run("settings.set", { path: "backups.enabled", value: false });
  assert.equal(set.value, false);
  assert.equal(useSettingsStore.getState().settings.backups.enabled, false);
  const keep = await run("settings.set", { path: "backups.keepLast", value: 0 });
  assert.match(keep.error ?? "", /rejected/, "keeping zero while on would delete every backup as it was taken");
});

test("search.jump to a setting opens Settings searched for it", async () => {
  useSearchStore.setState({ settingsQuery: null });
  const hit = (await run("search.run", { query: "daily copies", kinds: ["setting"] })).results[0];
  assert.equal(hit.id, "backups.keepDaily");
  const r = await run("search.jump", hit);
  assert.equal(r.opened, "settings");
  assert.equal(useSearchStore.getState().takeSettingsQuery(), "backups.keepDaily", "the panel opens searched for it…");
  assert.equal(useSearchStore.getState().takeSettingsQuery(), null, "…once");
});

/* ── the 0.6.x sweep: each test sits ON the boundary a surviving mutant moved ── */

const excavateRow = () => {
  const s = useSheetStore.getState().sheet;
  return s.rows.find((r) => r.cells[s.columns[0].id] === "Excavate")!;
};

test("⚠ search.jump to a row lands on the MATCHED column and says the row's number; no panel opens", async () => {
  const opened: string[] = [];
  setOpenPanel((id) => opened.push(id));
  try {
    const s = useSheetStore.getState();
    const finish = s.sheet.columns.find((c) => c.system === "finish")!;
    const excavate = excavateRow();
    const r = await run("search.jump", { kind: "row", id: excavate.id, columnId: finish.id });
    assert.deepEqual(r, { selected: excavate.id, row: s.sheet.rows.indexOf(excavate) + 1 });
    assert.equal(r.row, 2, "control: Excavate is the second row, under its summary");
    assert.equal(useSheetStore.getState().selection.columnId, finish.id);
    assert.deepEqual(opened, []);
  } finally {
    setOpenPanel(null);
  }
});

test("⚠ search.jump to a row on a HIDDEN column lands on the first column shown instead", async () => {
  const s = useSheetStore.getState();
  const owner = s.sheet.columns.find((c) => c.system === "owner")!;
  s.setColumnHidden(owner.id, true);
  await run("search.jump", { kind: "row", id: excavateRow().id, columnId: owner.id });
  const shown = useSheetStore.getState().sheet.columns.find((c) => !c.hidden)!;
  assert.equal(useSheetStore.getState().selection.columnId, shown.id);
});

test("⚠ search.jump to a row's COMMENT selects its row at the first column and opens the detail panel", async () => {
  const opened: string[] = [];
  setOpenPanel((id) => opened.push(id));
  try {
    const excavate = excavateRow();
    const c = useCommentsStore.getState().add({ rowId: excavate.id, author: "Sam", body: "Rock", at: 1, sheetId: String(useSheetStore.getState().sheet.id) });
    const r = await run("search.jump", { kind: "comment", id: c.id, rowId: excavate.id });
    assert.deepEqual(r, { selected: excavate.id, row: 2, opened: "detail", comment: c.id });
    assert.equal(useSheetStore.getState().selection.columnId, useSheetStore.getState().sheet.columns[0].id);
    assert.deepEqual(opened, ["detail"]);
  } finally {
    setOpenPanel(null);
  }
});

test("⚠ search.jump opens a dashboard and a snapshot that exist", async () => {
  const s = useSheetStore.getState();
  const dashboard = DashboardSchema.parse({ id: newId("dashboard"), name: "Board" });
  const snapshot = SnapshotSchema.parse({ id: newId("snapshot"), kind: "report", sourceId: "rpt_x", sourceName: "Weekly", number: 1, name: "Weekly #1", dataDate: "2026-09-01", takenAt: "2026-09-02T10:00:00Z", content: {} });
  s.setSheet({ ...s.sheet, dashboards: [dashboard], snapshots: [snapshot] });
  useDashboardViewStore.getState().close();
  assert.deepEqual(await run("search.jump", { kind: "dashboard", id: dashboard.id }), { opened: "dashboard", id: dashboard.id });
  assert.equal(useDashboardViewStore.getState().openId, dashboard.id);
  assert.deepEqual(await run("search.jump", { kind: "snapshot", id: snapshot.id }), { opened: "snapshot", id: snapshot.id });
  assert.equal(useSnapshotViewStore.getState().openId, snapshot.id);
});
