import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { backupAfterSave, backupNow, listBackups, prune, useBackupStore } from "./backups";
import type { BackupEntry, BackupStorage } from "../platform/backups";
import { backupIdFor } from "../engine/backupRetention";
import { useSettingsStore } from "../state/settingsStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { createScheduleSheet, createRow } from "../model/factory";

/**
 * §19 — WHEN a backup is taken and what survives, run end to end against an in-memory storage and
 * a fixed clock. ⚠ No `Date.now()`: every instant is passed in.
 */

type Kept = BackupEntry & { bytes: Uint8Array };

/** A storage that remembers in a Map — the shape the desktop and web adapters share. */
function memoryStorage(seed: Kept[] = []) {
  const kept = new Map<string, Kept>(seed.map((e) => [`${e.key}/${e.id}`, e]));
  const calls = { take: 0, remove: 0 };
  const storage: BackupStorage & { kept: typeof kept; calls: typeof calls; fail?: string } = {
    where: "memory",
    kept,
    calls,
    take: async (req) => {
      calls.take++;
      if (storage.fail) throw new Error(storage.fail);
      if (kept.has(`${req.key}/${req.id}`)) throw new Error("exists");
      const bytes = req.docJson ? new TextEncoder().encode(req.docJson) : (req.bytes ?? new Uint8Array([1]));
      const e: Kept = { key: req.key, id: req.id, path: null, size: bytes.length, rows: req.rows ?? null, name: req.name ?? null, bytes };
      kept.set(`${req.key}/${req.id}`, e);
      return e;
    },
    list: async (key) => [...kept.values()].filter((e) => key === null || e.key === key),
    remove: async (key, id) => {
      calls.remove++;
      kept.delete(`${key}/${id}`);
    },
    bytes: async (e) => kept.get(`${e.key}/${e.id}`)!.bytes,
  };
  return storage;
}

const DAY = 86_400_000;
const T0 = Date.parse("2026-09-24T12:00:00Z");
const setBackups = (b: Partial<typeof DEFAULT_SETTINGS.backups>) =>
  useSettingsStore.getState().setSettings({ ...DEFAULT_SETTINGS, backups: { ...DEFAULT_SETTINGS.backups, ...b } });

beforeEach(() => {
  setBackups({});
  useBackupStore.setState({ last: null, version: 0 });
});

test("⛔⛔ backups OFF is honoured: a save takes nothing and prunes nothing", async () => {
  const sheet = createScheduleSheet("Tower");
  const seed: Kept[] = Array.from({ length: 12 }, (_, i) => ({ key: String(sheet.id), id: backupIdFor(T0 - i * DAY), path: null, size: 1, rows: 1, name: "Tower", bytes: new Uint8Array([1]) }));
  const storage = memoryStorage(seed);
  setBackups({ enabled: false });
  const r = await backupAfterSave(sheet, "/tmp/tower.amsq", { storage, now: () => T0 });
  assert.deepEqual(r, { skipped: "off" });
  assert.equal(storage.calls.take, 0, "nothing taken");
  assert.equal(storage.calls.remove, 0, "and nothing pruned — turning it off keeps what was taken");
  assert.equal(storage.kept.size, 12);

  // ⚠ The control: the same call with backups on DOES take one, so the zero above means "off".
  setBackups({ enabled: true });
  const on = await backupAfterSave(sheet, "/tmp/tower.amsq", { storage, now: () => T0 + 1 });
  assert.ok("taken" in on, JSON.stringify(on));
  assert.equal(storage.calls.take, 1);
});

test("⛔ each save takes one and the retention rule prunes the rest", async () => {
  const sheet = { ...createScheduleSheet("Tower"), rows: [createRow({}), createRow({})] };
  const storage = memoryStorage();
  setBackups({ keepLast: 2, keepDaily: 3, keepWeekly: 0 });
  for (let d = 9; d >= 0; d--) await backupAfterSave(sheet, null, { storage, now: () => T0 - d * DAY, offsetMinutes: 0 });
  const left = await listBackups(String(sheet.id), { storage });
  assert.deepEqual(
    left.map((b) => new Date(b.at).toISOString().slice(0, 10)),
    ["2026-09-24", "2026-09-23", "2026-09-22"],
    "the last two, and three days' dailies of which two are the same backups",
  );
  assert.equal(left[0].rows, 2, "the list says how many rows");
  assert.equal(useBackupStore.getState().last?.id, left[0].id, "the panel's 'last backed up' is the newest");
});

test("⛔ a failed backup never fails the save — it is recorded where the panel shows it", async () => {
  const sheet = createScheduleSheet("Tower");
  const storage = memoryStorage();
  storage.fail = "disk full";
  const r = await backupAfterSave(sheet, null, { storage, now: () => T0 });
  assert.deepEqual(r, { error: "disk full" });
  assert.equal(useBackupStore.getState().last?.error, "disk full");
});

test("⚠ a file this build did not name is never pruned — there is no instant to judge it by", async () => {
  const key = "sht_abc";
  const storage = memoryStorage([
    { key, id: "holiday-copy", path: null, size: 1, rows: 1, name: "x", bytes: new Uint8Array([1]) },
    ...Array.from({ length: 4 }, (_, i) => ({ key, id: backupIdFor(T0 - i * 3_600_000), path: null, size: 1, rows: 1, name: "x", bytes: new Uint8Array([1]) })),
  ]);
  const dropped = await prune(key, { keepLast: 1, keepDaily: 0, keepWeekly: 0 }, { storage, now: () => T0 });
  assert.equal(dropped, 3);
  assert.deepEqual([...storage.kept.values()].map((e) => e.id).sort(), ["20260924T120000000Z", "holiday-copy"]);
});

test("Back up now takes one even with backups off, from the document as it is on screen", async () => {
  const sheet = { ...createScheduleSheet("Tower"), rows: [createRow({}), createRow({}), createRow({})] };
  const storage = memoryStorage();
  setBackups({ enabled: false });
  const { entry } = await backupNow(sheet, null, [], [], { storage, now: () => T0 });
  const doc = JSON.parse(new TextDecoder().decode(storage.kept.get(`${entry.key}/${entry.id}`)!.bytes));
  assert.equal(doc.sheet.rows.length, 3, "the document that was on screen");
  assert.equal(entry.key, String(sheet.id), "filed under the schedule's own id");
});

test("two backups in the same millisecond do not overwrite each other", async () => {
  const sheet = createScheduleSheet("Tower");
  const storage = memoryStorage();
  await backupAfterSave(sheet, null, { storage, now: () => T0 });
  await backupAfterSave(sheet, null, { storage, now: () => T0 });
  assert.deepEqual([...storage.kept.values()].map((e) => e.id).sort(), ["20260924T120000000Z", "20260924T120000000Z-1"]);
});

test("⛔ BOTH saves take a backup after they succeed — pinned in the source, which a unit test cannot drive", async () => {
  /*
   * `save` and `saveAs` write through the platform file layer, which Node cannot reach without
   * mocking it (the store's own note says so). So the wiring is read, as `documentOpenDoors.test.ts`
   * reads the open paths: each save marks the document clean and THEN backs up what it wrote.
   * ⚠ Weaker than driving it, and written down as weaker — the browser drive is the real proof.
   */
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const src = readFileSync(fileURLToPath(new URL("./slices/ioSlice.ts", import.meta.url)), "utf8");
  for (const name of ["save", "saveAs"]) {
    const start = src.indexOf(`    ${name}: async () => {`);
    assert.ok(start > 0, `${name} not found — this test has gone blind`);
    const body = src.slice(start, src.indexOf("\n    },\n", start));
    const clean = body.indexOf("dirty: false");
    const backup = body.indexOf("await backupAfterSave(");
    assert.ok(clean > 0, `${name} never marks the document saved`);
    assert.ok(backup > clean, `${name} must back up AFTER the save succeeded — a failed save has nothing to copy`);
  }
});
