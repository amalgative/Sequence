/**
 * §13.4's retention WINDOW — the pure half: which entries a window keeps, why each
 * dropped one went, and what the panel and the export SAY about it.
 *
 * ⚠⚠ Every assertion here has a CONTROL beside it — an entry that must survive
 * next to the one that must not. A test that only checks "the old one is gone"
 * passes against a window that drops everything.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyRetention, DAY_MS, retentionCutoff, type HistoryEntry } from "./history";
import { toCsv } from "./historyExport";
import { retentionLines } from "../ui/panels/activityLog";

const NOW = 1_800_000_000_000;
const CUTOFF_30 = NOW - 30 * DAY_MS;

const e = (id: string, at: number): HistoryEntry => ({ id, at, author: null, kind: "cell", rowId: "r", columnId: "c" });

/** Oldest first, as the store holds them. */
const log = () => [
  e("old", CUTOFF_30 - 1),
  e("edge", CUTOFF_30),
  e("young", CUTOFF_30 + 1),
  e("fresh", NOW),
];

test("a DAY is 86,400,000 ms and the cutoff counts back whole days from now", () => {
  assert.equal(DAY_MS, 86_400_000);
  assert.equal(retentionCutoff(NOW, 1), NOW - 86_400_000);
  assert.equal(retentionCutoff(NOW, 30), CUTOFF_30);
});

test("⛔ an entry OLDER than the window is dropped, and a younger one is kept", () => {
  const r = applyRetention(log(), { now: NOW, days: 30, cap: 5000 });
  assert.ok(!r.kept.some((x) => x.id === "old"), "an entry older than 30 days survived a 30-day window");
  // CONTROL — the window drops the old, not everything.
  assert.ok(r.kept.some((x) => x.id === "young"), "a 29-day-old entry was dropped by a 30-day window");
  assert.ok(r.kept.some((x) => x.id === "fresh"));
  assert.equal(r.byAge, 1);
  assert.equal(r.byCap, 0);
  assert.equal(r.cutoff, CUTOFF_30);
});

test("⛔⛔ the BOUNDARY is inside — an entry exactly `days` old is still held", () => {
  // A 30-day window that drops the entry from exactly 30 days ago is a 29.99-day
  // window, and the entry at the edge is the one an auditor counts back to.
  const r = applyRetention(log(), { now: NOW, days: 30, cap: 5000 });
  assert.ok(r.kept.some((x) => x.id === "edge"), "the entry exactly at the cutoff was dropped");
  // CONTROL — one millisecond older is outside.
  assert.ok(!r.kept.some((x) => x.id === "old"), "one millisecond past the edge was kept");
});

test("⛔ ZERO days is no time window — everything is kept, not nothing", () => {
  const r = applyRetention(log(), { now: NOW, days: 0, cap: 5000 });
  assert.deepEqual(r.kept.map((x) => x.id), ["old", "edge", "young", "fresh"]);
  assert.equal(r.byAge, 0);
  assert.equal(r.cutoff, null, "no window must not report a cutoff");
});

test("⛔⛔ the CEILING and the WINDOW are counted APART — a broken promise is not a kept one", () => {
  const young = Array.from({ length: 5 }, (_, i) => e(`y${i}`, NOW - i * 1000)).reverse();
  const r = applyRetention([e("a", CUTOFF_30 - 5), e("b", CUTOFF_30 - 2), ...young], {
    now: NOW,
    days: 30,
    cap: 3,
  });
  assert.equal(r.byAge, 2, "the two old entries are AGE drops");
  assert.equal(r.byCap, 2, "two in-window entries went to the ceiling, and must be counted as such");
  // The NEWEST three survive the ceiling — it drops from the front.
  assert.deepEqual(r.kept.map((x) => x.id), ["y2", "y1", "y0"]);
});

test("⚠ under the ceiling nothing goes to it — `byCap` is zero, not negative", () => {
  const r = applyRetention(log(), { now: NOW, days: 0, cap: 4 });
  assert.equal(r.byCap, 0);
  assert.equal(r.kept.length, 4);
  // CONTROL — one over, one dropped, the oldest.
  const over = applyRetention(log(), { now: NOW, days: 0, cap: 3 });
  assert.equal(over.byCap, 1);
  assert.equal(over.kept[0]!.id, "edge");
});

// ── what the panel says ─────────────────────────────────────────────────────

const fmt = (ms: number) => `<${ms}>`;

test("⛔ the panel NAMES the window, the moment it reaches back to, and that the file keeps the rest", () => {
  const lines = retentionLines({ days: 30, cutoff: CUTOFF_30, droppedByAge: 3, droppedByCap: 0, ceiling: 5000 }, fmt);
  const text = lines.join(" ");
  assert.match(text, /Kept for 30 days/);
  assert.ok(text.includes(`<${CUTOFF_30}>`), "the cutoff moment is not stated");
  assert.match(text, /saved file keeps them/);
  assert.match(text, /3 entries older than that dropped/);
  // CONTROL — no ceiling drop, no ceiling warning.
  assert.doesNotMatch(text, /limit/);
});

test("⛔⛔ a CEILING drop inside the window is its own warning, with the ceiling named", () => {
  const text = retentionLines(
    { days: 30, cutoff: CUTOFF_30, droppedByAge: 0, droppedByCap: 2, ceiling: 5000 },
    fmt,
  ).join(" ");
  assert.match(text, /2 entries still inside that window dropped/);
  assert.match(text, /5000-entry limit/);
  // CONTROL — no age drop, no age sentence.
  assert.doesNotMatch(text, /older than that dropped/);
});

test("⚠ no window says so, and still reports what the ceiling and an EARLIER window dropped", () => {
  const text = retentionLines({ days: 0, cutoff: null, droppedByAge: 4, droppedByCap: 1, ceiling: 5000 }, fmt).join(" ");
  assert.match(text, /No time limit: the newest 5000 changes are kept/);
  assert.match(text, /1 entry older dropped/);
  assert.match(text, /4 entries dropped earlier by a retention window/);
  // CONTROL — nothing dropped, nothing claimed.
  const quiet = retentionLines({ days: 0, cutoff: null, droppedByAge: 0, droppedByCap: 0, ceiling: 5000 }, fmt);
  assert.equal(quiet.length, 1);
});

test("one day is a day, not 'days'", () => {
  const text = retentionLines({ days: 1, cutoff: NOW - DAY_MS, droppedByAge: 1, droppedByCap: 0, ceiling: 5000 }, fmt).join(" ");
  assert.match(text, /Kept for 1 day:/);
  assert.match(text, /1 entry older than that dropped/);
});

// ── what the export says ────────────────────────────────────────────────────

const header = (csv: string) => csv.split("\n").filter((l) => l.startsWith("#"));

test("⛔⛔ the EXPORT states the window it was cut with, its cutoff, and the age drops", () => {
  const csv = toCsv([e("fresh", NOW)], {
    source: "local",
    total: 1,
    sheetName: "S",
    exportedAt: NOW,
    retention: { days: 30, cutoff: CUTOFF_30, droppedByAge: 4, droppedByCap: 0, ceiling: 5000 },
  });
  const line = header(csv).find((l) => l.startsWith("# Retention:"));
  assert.ok(line, "the export does not state its retention window");
  assert.match(line!, /30 days/);
  assert.ok(line!.includes(new Date(CUTOFF_30).toISOString()), "the cutoff moment is missing");
  assert.match(line!, /4 dropped by age/);
  assert.match(line!, /remain in the saved file/);
  // CONTROL — no ceiling drop, no ceiling warning.
  assert.ok(!header(csv).some((l) => /limit/.test(l)));
  // ⚠ In the HEADER, before the column row — not after the data.
  const lines = csv.split("\n");
  assert.ok(lines.indexOf(line!) < lines.findIndex((l) => l.startsWith('"When"')));
});

test("⛔ a ceiling drop is a WARNING line in the export, saying it was inside the window", () => {
  const csv = toCsv([], {
    source: "local",
    total: 0,
    sheetName: "S",
    exportedAt: NOW,
    retention: { days: 30, cutoff: CUTOFF_30, droppedByAge: 0, droppedByCap: 7, ceiling: 5000 },
  });
  const warn = header(csv).find((l) => l.includes("5000-entry limit"));
  assert.ok(warn, "a ceiling drop was not reported");
  assert.match(warn!, /^# WARNING: 7 entries were dropped/);
  assert.match(warn!, /inside the retention window/);
});

test("⚠ with NO window, a ceiling drop is still a warning — but it says nothing about a window (sweep 2026-10-02)", () => {
  // ⚠ The case the test above cannot reach: `days` is 0, so there IS no retention window, and
  // "while still inside the retention window" would describe a policy nobody set.
  const csv = toCsv([], {
    source: "local",
    total: 0,
    sheetName: "S",
    exportedAt: NOW,
    retention: { days: 0, cutoff: null, droppedByAge: 0, droppedByCap: 7, ceiling: 5000 },
  });
  const warn = header(csv).find((l) => l.includes("5000-entry limit"));
  assert.ok(warn, "the control: a ceiling drop with no window is still reported");
  assert.match(warn!, /^# WARNING: 7 entries were dropped/);
  assert.doesNotMatch(warn!, /retention window/, "a window was named where none is set");
});

test("⚠ no window and the ROOM's record each say what they are", () => {
  const none = toCsv([], {
    source: "local", total: 0, sheetName: "S", exportedAt: NOW,
    retention: { days: 0, cutoff: null, droppedByAge: 0, droppedByCap: 0, ceiling: 5000 },
  });
  assert.ok(header(none).some((l) => l === "# Retention: no time window — the newest 5000 entries are held, however old"));

  // The room's record is the server's; this machine's window never touched it.
  const room = toCsv([], {
    source: "room", total: 0, sheetName: "S", exportedAt: NOW,
    retention: { days: 30, cutoff: CUTOFF_30, droppedByAge: 9, droppedByCap: 0, ceiling: 5000 },
  });
  const line = header(room).find((l) => l.startsWith("# Retention:"))!;
  assert.match(line, /kept by the server/);
  assert.doesNotMatch(line, /30 days/, "this machine's window was stated over the server's record");
});
