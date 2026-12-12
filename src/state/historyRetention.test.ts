/**
 * §13.4's retention WINDOW against the REAL stores — the log, the settings that
 * set it, the workspace policy that can lock it, and the export that states it.
 *
 * ⚠⚠ **`model/historyRetention.test.ts` proves the window keeps the right entries;
 * this proves anything APPLIES it.** A retention setting nothing pushes into the
 * log is the wired-to-nothing switch: it would save, the panel would say "30
 * days", and the log would keep everything.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DAY_MS, type HistoryEntry } from "../model/history";
import { HISTORY_LIMIT, startRetentionWatch, useHistoryStore } from "./historyStore";
import { useSettingsStore } from "./settingsStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { PLANNED_SECTIONS, SETTINGS_TREE, validateSetting, writeSetting } from "../model/settingsTree";
import { conductor } from "../conductor/actions";
import { useSheetStore } from "../store/sheetStore";
import { useCollabStore } from "./collabStore";
import { demoSheet } from "../model/factory";

// ⚠ Deliberately NOT near the real clock (2027-01-15): a store that measured
// from `Date.now()` instead of the entries' own moment would keep or drop
// different entries, and these tests would say so.
const NOW = 1_800_000_000_000;
const CUTOFF_30 = NOW - 30 * DAY_MS;
const e = (id: string, at: number): HistoryEntry => ({ id, at, author: null, kind: "cell", rowId: "r", columnId: "c" });

function reset() {
  useHistoryStore.getState().clear();
  useHistoryStore.setState({ retentionDays: 0 });
}

test("⛔ setting a window PRUNES what is held: older dropped, edge and younger kept, counted by age", () => {
  reset();
  useHistoryStore.setState({ entries: [e("old", CUTOFF_30 - 1), e("edge", CUTOFF_30), e("young", NOW - DAY_MS)] });
  useHistoryStore.getState().setRetention(30, NOW);
  const s = useHistoryStore.getState();
  assert.deepEqual(s.entries.map((x) => x.id), ["edge", "young"]);
  assert.equal(s.retentionDays, 30);
  assert.equal(s.droppedByAge, 1);
  assert.equal(s.droppedByCap, 0);
  assert.equal(s.dropped, 1, "`dropped` is the total of both reasons");
});

test("⛔⛔ an APPEND prunes, measured from the new entry's own moment — not the wall clock", () => {
  reset();
  useHistoryStore.setState({ retentionDays: 30, entries: [e("stale", NOW - 31 * DAY_MS), e("kept", NOW - 29 * DAY_MS)] });
  useHistoryStore.getState().record([e("new", NOW)]);
  const s = useHistoryStore.getState();
  // From NOW, 31 days is outside and 29 inside. From the real clock (2026) both
  // would be in the FUTURE and both would be kept.
  assert.deepEqual(s.entries.map((x) => x.id), ["kept", "new"]);
  assert.equal(s.droppedByAge, 1);
});

test("⛔ OPENING a file applies the window to what it hands back, and says how many by age", () => {
  reset();
  useHistoryStore.setState({ retentionDays: 30 });
  useHistoryStore.getState().load(
    // Newest first, as the file hands them back.
    [e("fresh", NOW), e("edge", CUTOFF_30), e("ancient", NOW - 400 * DAY_MS), e("old", CUTOFF_30 - 1)],
    40,
    NOW,
  );
  const s = useHistoryStore.getState();
  assert.deepEqual(s.entries.map((x) => x.id), ["edge", "fresh"]);
  assert.equal(s.droppedByAge, 2);
  assert.equal(s.droppedByCap, 0);
  // The log HELD begins where the window does, not where the file did.
  assert.equal(s.startedAt, CUTOFF_30);
  // The file still holds them — its count is untouched.
  assert.equal(s.fileTotal, 40);
});

test("⚠ with NO window an open keeps everything, as before the window existed", () => {
  reset();
  useHistoryStore.getState().load([e("ancient", NOW - 4000 * DAY_MS), e("fresh", NOW)], 2, NOW);
  assert.deepEqual(useHistoryStore.getState().entries.map((x) => x.id), ["ancient", "fresh"]);
  assert.equal(useHistoryStore.getState().dropped, 0);
});

test("⛔⛔ the ceiling's drops INSIDE the window are counted apart from the window's", () => {
  reset();
  useHistoryStore.setState({ retentionDays: 30 });
  useHistoryStore.getState().record(Array.from({ length: HISTORY_LIMIT + 3 }, (_, i) => e(`x${i}`, NOW)));
  const s = useHistoryStore.getState();
  assert.equal(s.entries.length, HISTORY_LIMIT);
  assert.equal(s.droppedByCap, 3, "in-window entries dropped by the ceiling were not counted as such");
  assert.equal(s.droppedByAge, 0, "a ceiling drop was filed as an age drop");
});

test("⚠ a window change and an export-time prune COUNT a ceiling drop too, not only an age drop", () => {
  // `record` and `load` already hold the log under the ceiling, so this is the
  // defensive path — but a prune that drops entries and does not count them is
  // the silent truncation the counts exist to prevent, whichever door it is.
  const over = () => Array.from({ length: HISTORY_LIMIT + 2 }, (_, i) => e(`y${i}`, NOW));
  reset();
  useHistoryStore.setState({ entries: over() });
  useHistoryStore.getState().setRetention(30, NOW);
  assert.equal(useHistoryStore.getState().droppedByCap, 2, "setRetention dropped to the ceiling without counting");
  assert.equal(useHistoryStore.getState().droppedByAge, 0);

  reset();
  useHistoryStore.setState({ entries: over(), retentionDays: 30 });
  useHistoryStore.getState().retain(NOW);
  assert.equal(useHistoryStore.getState().droppedByCap, 2, "retain dropped to the ceiling without counting");
  assert.equal(useHistoryStore.getState().entries.length, HISTORY_LIMIT);
});

test("⚠ `clear()` empties the log and keeps the WINDOW — closing a file is not a policy change", () => {
  reset();
  useHistoryStore.getState().setRetention(14, NOW);
  useHistoryStore.getState().record([e("a", NOW)]);
  useHistoryStore.getState().clear();
  assert.equal(useHistoryStore.getState().entries.length, 0);
  assert.equal(useHistoryStore.getState().retentionDays, 14);
});

test("⚠ `retain` with nothing to drop leaves the SAME state, so nothing re-renders", () => {
  reset();
  useHistoryStore.setState({ retentionDays: 30, entries: [e("fresh", NOW)] });
  const before = useHistoryStore.getState();
  useHistoryStore.getState().retain(NOW);
  assert.equal(useHistoryStore.getState(), before);
  // CONTROL — a later moment that passes the window does drop it.
  useHistoryStore.getState().retain(NOW + 31 * DAY_MS);
  assert.equal(useHistoryStore.getState().entries.length, 0);
  assert.equal(useHistoryStore.getState().droppedByAge, 1);
});

// ── the setting reaches the log ─────────────────────────────────────────────

test("⛔⛔ the SETTING drives the window — the production watch, against the real settings store", () => {
  reset();
  useSettingsStore.getState().applyWorkspace({});
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useHistoryStore.setState({ entries: [e("week-old", NOW - 8 * DAY_MS), e("today", NOW)] });
  const stop = startRetentionWatch(useSettingsStore, () => NOW);
  try {
    assert.equal(useHistoryStore.getState().retentionDays, 0, "the default is no window");
    assert.equal(useHistoryStore.getState().entries.length, 2, "the default dropped something");

    useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, "history.retentionDays", 7));
    assert.equal(useHistoryStore.getState().retentionDays, 7, "changing the setting did not reach the log");
    assert.deepEqual(useHistoryStore.getState().entries.map((x) => x.id), ["today"]);
  } finally {
    stop();
    useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  }
  // Stopped means stopped.
  useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, "history.retentionDays", 3));
  assert.equal(useHistoryStore.getState().retentionDays, 7, "the watch outlived its teardown");
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
});

test("⛔⛔ a LOCKED workspace policy is the window that applies, over a person's own value", async () => {
  // §18.1: a workspace standard that cannot be overridden is a POLICY. This is
  // "an administrator's choice rather than yours", and it reaches the log through
  // the same effective settings everything else reads.
  reset();
  useSettingsStore.getState().applyWorkspace({});
  useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, "history.retentionDays", 365));
  const stop = startRetentionWatch(useSettingsStore, () => NOW);
  try {
    assert.equal(useHistoryStore.getState().retentionDays, 365);
    // Through the AGENT's door, which is the same one the panel's lock uses.
    const r = await conductor.dispatch("settings.setWorkspace", { path: "history.retentionDays", value: 30, locked: true });
    assert.equal(r.ok, true);
    assert.equal(useHistoryStore.getState().retentionDays, 30, "the firm's locked policy did not reach the log");
  } finally {
    stop();
    await conductor.dispatch("settings.setWorkspace", { path: "history.retentionDays", clear: true });
    useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  }
});

test("⛔⛔ the APP starts the watch — on the real settings store, and stops it on teardown", () => {
  // Every test above hands the watch a store; none of them proves the shell does.
  // A watch nothing starts is the setting that saves and changes nothing, so the
  // call site is pinned by its text, beside the recorder it bounds.
  const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "ui", "App.tsx"), "utf8");
  assert.match(app, /const stopRetention = startRetentionWatch\(useSettingsStore, \(\) => Date\.now\(\)\);/);
  assert.match(app, /\n\s*stopRetention\(\);\n/, "the watch is started and never stopped");
});

test("⚠ the setting lives in Advanced ▸ Data at WORKSPACE scope, and that section is no longer only planned", () => {
  const advanced = SETTINGS_TREE.find((g) => g.label === "Advanced")!;
  const data = advanced.sections.find((s) => s.label === "Data");
  assert.ok(data, "Advanced ▸ Data is not rendered");
  const def = data!.settings.find((s) => s.path === "history.retentionDays");
  assert.ok(def, "the retention window is not in Advanced ▸ Data");
  assert.equal(def!.scope, "workspace");
  assert.equal(validateSetting(def!.type, 0), null, "zero — no window — must be settable");
  assert.equal(validateSetting(def!.type, 3650), null);
  assert.notEqual(validateSetting(def!.type, -1), null);
  assert.ok(!PLANNED_SECTIONS.some((p) => p.group === "Advanced" && p.section === "Data"));
  assert.equal(DEFAULT_SETTINGS.history.retentionDays, 0);
});

// ── the export ──────────────────────────────────────────────────────────────

test("⛔⛔ an EXPORT re-applies the window at its own moment and states it — an idle session exports nothing stale", async () => {
  reset();
  const sheet = demoSheet();
  useSheetStore.getState().setSheet(sheet);
  useCollabStore.setState({ status: "idle" });
  const now = Date.now();
  // Put straight into the store, BYPASSING every prune — the idle session: nothing
  // has been appended since these went stale.
  useHistoryStore.setState({
    retentionDays: 30,
    entries: [e("stale", now - 40 * DAY_MS), e("recent", now - DAY_MS)],
    fileTotal: 2,
  });
  const r = await conductor.dispatch("history.export", {});
  assert.equal(r.ok, true);
  const out = r.result as {
    csv: string;
    entries: number;
    retention: { days: number; since: string | null; droppedByAge: number; droppedByCap: number } | null;
  };
  assert.equal(out.entries, 1, "the export carried an entry older than the window");
  assert.equal(out.retention?.days, 30);
  assert.equal(out.retention?.droppedByAge, 1);
  assert.ok(out.retention?.since, "the export did not say when its window begins");
  assert.match(out.csv, /^# Retention: 30 days — entries before /m);
  // CONTROL — the recent entry IS there.
  const data = out.csv.split("\n").filter((l) => l && !l.startsWith("#")).slice(1);
  assert.equal(data.length, 1);
});

test("⚠ an export of the ROOM's record does not claim this machine's window", async () => {
  reset();
  useSheetStore.getState().setSheet(demoSheet());
  useHistoryStore.setState({ retentionDays: 30, entries: [], remote: { sheetId: "s", entries: [e("srv", Date.now())], total: 1 } });
  useCollabStore.setState({ status: "live" });
  try {
    const r = await conductor.dispatch("history.export", {});
    assert.equal(r.ok, true);
    const out = r.result as { source: string; retention: unknown; csv: string };
    assert.equal(out.source, "room");
    assert.equal(out.retention, null);
    assert.match(out.csv, /^# Retention: kept by the server/m);
  } finally {
    useCollabStore.setState({ status: "idle" });
    useHistoryStore.setState({ remote: null, retentionDays: 0 });
  }
});
