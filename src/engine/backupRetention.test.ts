import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_RETENTION,
  atOfBackupId,
  backupIdFor,
  backupKeyFor,
  dayOf,
  formatBytes,
  freshBackupId,
  selectRetained,
  weekOf,
} from "./backupRetention";
import { DEFAULT_SETTINGS } from "./settings/schema";

/**
 * §19's retention — the last 5, plus 7 daily and 4 weekly (ruled 2026-09-24), with FIXED clocks.
 * ⚠ Every instant here is written out; nothing reads the time. 2026-09-24 is a Thursday.
 */

const at = (iso: string) => Date.parse(iso);
const b = (iso: string) => ({ id: backupIdFor(at(iso)), at: at(iso) });
const ids = (xs: { at: number }[]) => xs.map((x) => new Date(x.at).toISOString().slice(0, 16)).sort().reverse();

test("⛔ the owner's numbers are the shipped defaults, in the engine and in Settings", () => {
  assert.deepEqual(DEFAULT_RETENTION, { keepLast: 5, keepDaily: 7, keepWeekly: 4 });
  const { enabled, ...counts } = DEFAULT_SETTINGS.backups;
  assert.equal(enabled, true, "backups are ON unless somebody turns them off");
  assert.deepEqual(counts, DEFAULT_RETENTION);
});

test("ten saves in one afternoon keep the last five — one day, one week, nothing older to hold", () => {
  const all = Array.from({ length: 10 }, (_, i) => b(`2026-09-24T14:${String(i * 5).padStart(2, "0")}:00Z`));
  const { keep, drop } = selectRetained(all, DEFAULT_RETENTION);
  assert.deepEqual(ids(keep), ["2026-09-24T14:45", "2026-09-24T14:40", "2026-09-24T14:35", "2026-09-24T14:30", "2026-09-24T14:25"]);
  assert.equal(drop.length, 5);
});

test("⛔⛔ sixty days of saves: the last 5, the newest of each of 7 days, the newest of each of 4 weeks", () => {
  const all = [
    // one a day at noon, from 2026-07-27 to 2026-09-24
    ...Array.from({ length: 60 }, (_, i) => b(new Date(at("2026-09-24T12:00:00Z") - i * 86_400_000).toISOString())),
    // three more today, after it
    b("2026-09-24T13:00:00Z"),
    b("2026-09-24T14:00:00Z"),
    b("2026-09-24T15:00:00Z"),
  ];
  const { keep, drop } = selectRetained(all, DEFAULT_RETENTION);
  assert.deepEqual(ids(keep), [
    // the last five: four today and yesterday
    "2026-09-24T15:00", "2026-09-24T14:00", "2026-09-24T13:00", "2026-09-24T12:00", "2026-09-23T12:00",
    // seven days — Thu 24 back to Fri 18 — of which 24 and 23 are already kept
    "2026-09-22T12:00", "2026-09-21T12:00", "2026-09-20T12:00", "2026-09-19T12:00", "2026-09-18T12:00",
    // four weeks, Monday-start — this week's newest and last week's (Sun 20) are already kept
    "2026-09-13T12:00", "2026-09-06T12:00",
  ]);
  assert.equal(keep.length + drop.length, all.length, "every backup is either kept or dropped");
});

test("⚠ a day with no backup is not counted — seven DAILIES survive a fortnight's holiday", () => {
  const all = [b("2026-09-24T09:00:00Z"), b("2026-09-01T09:00:00Z"), b("2026-08-31T09:00:00Z")];
  const { keep } = selectRetained(all, { keepLast: 0, keepDaily: 2, keepWeekly: 0 });
  assert.deepEqual(ids(keep), ["2026-09-24T09:00", "2026-09-01T09:00"]);
});

test("⚠ days are the person's LOCAL days — the time zone moves the boundary", () => {
  // 02:00Z on the 24th is 19:00 on the 23rd in Los Angeles (UTC−7 in September).
  const all = [b("2026-09-24T02:00:00Z"), b("2026-09-23T20:00:00Z")];
  const daily2 = { keepLast: 0, keepDaily: 2, keepWeekly: 0 };
  assert.equal(selectRetained(all, daily2, 0).keep.length, 2, "in UTC these are two days");
  const la = selectRetained(all, daily2, -420);
  assert.deepEqual(ids(la.keep), ["2026-09-24T02:00"], "in Los Angeles they are one day, and its newest is kept");
});

test("weeks start on Monday", () => {
  assert.equal(weekOf(at("2026-09-21T00:30:00Z")), weekOf(at("2026-09-27T23:30:00Z")), "Monday and the Sunday after share a week");
  assert.notEqual(weekOf(at("2026-09-21T00:30:00Z")), weekOf(at("2026-09-20T23:30:00Z")), "Sunday belongs to the week before");
  assert.equal(dayOf(at("2026-09-24T23:30:00Z"), 60), dayOf(at("2026-09-25T00:10:00Z")), "an hour east, 23:30Z is already tomorrow");
});

test("zero of everything keeps nothing; a fraction or negative is read as its floor, never below zero", () => {
  const all = [b("2026-09-24T09:00:00Z"), b("2026-09-23T09:00:00Z")];
  assert.equal(selectRetained(all, { keepLast: 0, keepDaily: 0, keepWeekly: 0 }).keep.length, 0);
  assert.equal(selectRetained(all, { keepLast: 1.9, keepDaily: -3, keepWeekly: Number.NaN }).keep.length, 1);
});

test("the order storage lists them in does not change the answer", () => {
  const all = Array.from({ length: 20 }, (_, i) => b(new Date(at("2026-09-24T12:00:00Z") - i * 7 * 3_600_000).toISOString()));
  const forward = ids(selectRetained(all, DEFAULT_RETENTION).keep);
  const backward = ids(selectRetained([...all].reverse(), DEFAULT_RETENTION).keep);
  assert.deepEqual(backward, forward);
});

test("a backup's id is its instant, sortable, and read back exactly", () => {
  const t = at("2026-09-24T14:15:03.123Z");
  assert.equal(backupIdFor(t), "20260924T141503123Z");
  assert.equal(atOfBackupId("20260924T141503123Z"), t);
  assert.equal(atOfBackupId("20260924T141503123Z-2"), t, "a counter does not change the instant");
  assert.equal(atOfBackupId("holiday-copy"), null, "a name this build did not write has no instant");
  assert.equal(freshBackupId(t, new Set(["20260924T141503123Z"])), "20260924T141503123Z-1");
  assert.ok(backupIdFor(at("2026-09-24T09:00:00Z")) < backupIdFor(at("2026-09-24T10:00:00Z")), "text order is time order");
});

test("⛔ a schedule id that could leave the backups folder is refused, not cleaned up", () => {
  assert.equal(backupKeyFor("sht_033252ed3f1b4220b10f8a"), "sht_033252ed3f1b4220b10f8a");
  for (const bad of ["../x", "a/b", "a\\b", "", "sht x", "x".repeat(65)]) assert.equal(backupKeyFor(bad), null, bad);
});

test("⚠ formatBytes: each unit up to and INCLUDING its last whole value is the smaller unit's", () => {
  assert.equal(formatBytes(0), "0 B", "an empty backup is zero bytes, not blank");
  assert.equal(formatBytes(1023), "1023 B");
  assert.equal(formatBytes(1024), "1.0 KB");
  assert.equal(formatBytes(1024 * 1024 - 1), "1024.0 KB");
  assert.equal(formatBytes(1024 * 1024), "1.0 MB");
  assert.equal(formatBytes(-1), "");
});
