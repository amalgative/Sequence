/**
 * A shared scenario on the wire (0.6.6, wire 1.4.0) — cut into parts that each fit, cut where the
 * row ids say so an edit re-sends one part, refused in words only when a single task is too big, and
 * put back together only when every part the header names has arrived at the rev it names. Plus the
 * thread key its conversation rides on.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assembleSharedScenario,
  contentHash,
  encodeSharedScenario,
  isScenarioThread,
  partStride,
  SCENARIO_OP_MAX_BYTES,
  scenarioThreadId,
  scenarioThreadOf,
  utf8Bytes,
  type ShareMeta,
} from "./scenarioShare";
import { forkScenario, type Scenario } from "./scenario";
import { appendRow, createColumn, createScheduleSheet } from "./factory";
import { newId } from "./ids";
import type { Row, Sheet } from ".";

const SCN = "scn_recovery000000000000001";
const META: ShareMeta = { sharedBy: "ann@example.com", sharedByName: "Ann", sharedAt: 1_760_000_000_000 };

/** A scenario of `n` tasks, each with `noteBytes` of notes. */
function scenarioOf(n: number, noteBytes = 40): Scenario {
  const base = createScheduleSheet("P");
  const notes = createColumn("Notes", "text");
  const name = base.columns[0]!.id;
  const rows: Row[] = [];
  for (let i = 0; i < n; i++) rows.push(appendRow(rows, { [name]: `Task ${i}`, [notes.id]: "n".repeat(noteBytes) }));
  const sheet: Sheet = { ...base, columns: [...base.columns, notes], rows };
  return forkScenario(sheet, { id: SCN, name: "Recovery — 6 week pull", createdAt: "2026-10-21T00:00:00Z" });
}

/** The parts map a receiver would hold after every op of an encoding arrived. */
function delivered(enc: Extract<ReturnType<typeof encodeSharedScenario>, { ok: true }>): Map<number, Record<string, unknown> | null> {
  const m = new Map<number, Record<string, unknown> | null>();
  m.set(0, JSON.parse(JSON.stringify(enc.header)));
  enc.parts.forEach((p, i) => m.set(i + 1, JSON.parse(JSON.stringify(p))));
  return m;
}

const opBytes = (value: unknown) =>
  utf8Bytes(JSON.stringify({ t: "sheetOp", ops: [{ kind: "scenario", sheetId: "sht_x", scenarioId: SCN, part: 99, value, ts: 1e12, author: "ann@example.com#s1" }] }));

test("⛔ a round trip: encode, deliver every part, assemble — the same scenario, with who shared it", () => {
  const s = scenarioOf(30);
  const enc = encodeSharedScenario(s, META);
  assert.ok(enc.ok);
  const got = assembleSharedScenario(SCN, delivered(enc).get(0), delivered(enc));
  assert.equal(got.state, "complete");
  if (got.state !== "complete") return;
  assert.deepEqual(got.shared.scenario, s);
  assert.equal(got.shared.sharedBy, "ann@example.com");
  assert.equal(got.shared.sharedByName, "Ann");
  assert.equal(got.shared.sharedAt, META.sharedAt);
});

test("⛔⛔ a LARGE scenario is cut into parts, and every frame holding one stays under the room's 512 KiB limit", () => {
  // ~3,000 tasks with 600 bytes of notes each: megabytes, which as ONE op would close the socket.
  const s = scenarioOf(3000, 600);
  const whole = utf8Bytes(JSON.stringify(s.rows));
  assert.ok(whole > 2 * 512 * 1024, `the control: the rows alone are ${whole} bytes, over the frame limit`);
  const enc = encodeSharedScenario(s, META);
  assert.ok(enc.ok);
  assert.ok(enc.parts.length > 4, `cut into ${enc.parts.length} parts`);
  for (const p of enc.parts) assert.ok(opBytes(p) <= SCENARIO_OP_MAX_BYTES, `a part's frame is ${opBytes(p)} bytes`);
  assert.ok(opBytes(enc.header) <= SCENARIO_OP_MAX_BYTES);
  assert.ok(SCENARIO_OP_MAX_BYTES <= 512 * 1024 / 2, "half the room's limit, for headroom");
  assert.equal(enc.parts.reduce((n, p) => n + p.rows.length, 0), 3000, "every task, once");
  assert.deepEqual(enc.header.parts, enc.parts.map((p) => p.rev));
});

test("⛔⛔ a big task among small ones: the part holding it is cut by SIZE where the row ids would not cut it", () => {
  // Small tasks make the stride long, so the id cuts are far apart; one 250 KB task among them would
  // ride in a part with its neighbours and pass the limit, unless the size cut ends the part.
  const s = scenarioOf(200, 1000);
  const notes = s.columns.at(-1)!.id;
  const rows = s.rows.map((r, i) => (i === 100 ? { ...r, cells: { ...r.cells, [notes]: "b".repeat(250 * 1024) } } : r));
  const enc = encodeSharedScenario({ ...s, rows }, META);
  assert.ok(enc.ok);
  assert.ok(partStride(rows.length, utf8Bytes(JSON.stringify(rows))) > 4, "the control: the id cuts are far apart");
  for (const p of enc.parts) assert.ok(opBytes(p) <= SCENARIO_OP_MAX_BYTES, `a part's frame is ${opBytes(p)} bytes`);
  assert.equal(enc.parts.reduce((n, p) => n + p.rows.length, 0), 200, "every task, once");
});

test("⛔⛔ an edit to ONE task changes ONE part's rev — the cuts follow the row ids, not the byte count", () => {
  const s = scenarioOf(2000, 200);
  const a = encodeSharedScenario(s, META);
  const notes = s.columns.at(-1)!.id;
  const rows = s.rows.map((r, i) => (i === 1234 ? { ...r, cells: { ...r.cells, [notes]: "a much longer note ".repeat(20) } } : r));
  const b = encodeSharedScenario({ ...s, rows }, META);
  assert.ok(a.ok && b.ok);
  assert.ok(a.parts.length > 3);
  assert.equal(a.parts.length, b.parts.length);
  const changed = a.parts.filter((p, i) => p.rev !== b.parts[i]!.rev).length;
  assert.equal(changed, 1, "one part re-sent, not every part after the edit");
  assert.notEqual(a.headerRev, b.headerRev, "the header names the new rev");
});

test("⛔⛔ whatever the row ids, an edit that keeps a task's size changes exactly ONE part — over 200 random sets of ids", () => {
  // Row ids are random (`newId`), so where the cuts fall differs on every machine and every run: one
  // set cuts a scenario into twenty parts, another into two. The claim must hold for all of them,
  // not for whichever set a single run happened to draw.
  // ⚠ The new note is VARIED text of the same length, not one letter repeated: FNV-1a's low bits come
  // back to where they started over a long run of one character, so "eee…" for "nnn…" would leave a
  // hash of the CONTENT unmoved too, and a cut on content would pass for a cut on ids.
  const template = scenarioOf(300, 1000);
  const notes = template.columns.at(-1)!.id;
  const counts = new Set<number>();
  for (let k = 0; k < 200; k++) {
    const s = { ...template, rows: template.rows.map((r) => ({ ...r, id: newId("row") })) };
    const a = encodeSharedScenario(s, META);
    const at = (k * 37) % 300;
    const varied = Array.from({ length: 1000 }, (_, j) => "abcdefghij"[(j * 7 + k) % 10]).join("");
    const rows = s.rows.map((r, i) => (i === at ? { ...r, cells: { ...r.cells, [notes]: varied } } : r));
    const b = encodeSharedScenario({ ...s, rows }, META);
    assert.ok(a.ok && b.ok);
    counts.add(a.parts.length);
    assert.equal(b.parts.length, a.parts.length, `set ${k}: the same cuts`);
    const changed = a.parts.map((p, i) => (p.rev !== b.parts[i]!.rev ? i : -1)).filter((i) => i >= 0);
    assert.equal(changed.length, 1, `set ${k}: parts ${changed.join(",")} of ${a.parts.length} changed`);
    assert.ok(b.parts[changed[0]!]!.rows.some((r) => r.id === s.rows[at]!.id), `set ${k}: the part that changed is the one holding the edit`);
  }
  assert.ok(counts.size > 1, "the control: the random ids did cut differently from set to set");
});

test("⛔ inserting a task changes the part it lands in, and not every part after it", () => {
  const s = scenarioOf(2000, 200);
  const a = encodeSharedScenario(s, META);
  const rows = [...s.rows];
  rows.splice(300, 0, { ...s.rows[300]!, id: "row_inserted000000000000001" as Row["id"] });
  const b = encodeSharedScenario({ ...s, rows }, META);
  assert.ok(a.ok && b.ok);
  const before = new Set(a.parts.map((p) => p.rev));
  const fresh = b.parts.filter((p) => !before.has(p.rev)).length;
  assert.ok(fresh <= 2, `${fresh} new parts — the insert's own, at most split in two by its cut`);
});

test("partStride is a power of two that moves only when the average task size doubles", () => {
  assert.equal(partStride(0, 0), 1);
  for (const [n, bytes] of [[1000, 200_000], [1000, 300_000], [10, 10_000_000]] as const) {
    const s = partStride(n, bytes);
    assert.equal(s & (s - 1), 0, `${s} is a power of two`);
  }
  assert.equal(partStride(1000, 200_000), partStride(1000, 230_000), "a 15% growth keeps every cut");
  assert.equal(partStride(10, 10_000_000), 1, "huge tasks: one per part");
});

test("⛔ one task larger than a change may carry is REFUSED, in words naming it — nothing cuts a task in half", () => {
  const s = scenarioOf(5);
  const notes = s.columns.at(-1)!.id;
  const rows = s.rows.map((r, i) => (i === 3 ? { ...r, cells: { ...r.cells, [notes]: "x".repeat(SCENARIO_OP_MAX_BYTES) } } : r));
  const enc = encodeSharedScenario({ ...s, rows }, META);
  assert.equal(enc.ok, false);
  if (enc.ok) return;
  assert.match(enc.reason, /Task 4 of “Recovery — 6 week pull”/);
  assert.match(enc.reason, /256 KB/);
});

test("⛔ an empty scenario is a header with no parts, and assembles", () => {
  const s = scenarioOf(0);
  const enc = encodeSharedScenario(s, META);
  assert.ok(enc.ok);
  assert.equal(enc.parts.length, 0);
  const got = assembleSharedScenario(SCN, enc.header as unknown as Record<string, unknown>, new Map());
  assert.equal(got.state, "complete");
});

test("⛔⛔ a version still arriving is INCOMPLETE, not unreadable — a missing part, or a part from another version", () => {
  const s = scenarioOf(1500, 200);
  const enc = encodeSharedScenario(s, META);
  assert.ok(enc.ok && enc.parts.length > 2);
  const parts = delivered(enc);
  const header = parts.get(0)!;
  parts.delete(2);
  assert.equal(assembleSharedScenario(SCN, header, parts).state, "incomplete", "part 2 not here yet");
  parts.set(2, { rev: "0000000000000000", rows: [] });
  assert.equal(assembleSharedScenario(SCN, header, parts).state, "incomplete", "part 2 is from another version");
  assert.equal(assembleSharedScenario(SCN, null, delivered(enc)).state, "incomplete", "no header yet");
});

test("⛔ a header from a newer build, or one that does not parse, is UNREADABLE and says so", () => {
  const enc = encodeSharedScenario(scenarioOf(3), META);
  assert.ok(enc.ok);
  const parts = delivered(enc);
  const newer = assembleSharedScenario(SCN, { ...parts.get(0)!, v: 99 }, parts);
  assert.equal(newer.state, "unreadable");
  if (newer.state === "unreadable") assert.match(newer.reason, /newer build/);
  assert.equal(assembleSharedScenario(SCN, { name: 1 }, parts).state, "unreadable");
  const badRows = new Map(parts);
  badRows.set(1, { rev: enc.parts[0]!.rev, rows: [{ not: "a row" }] });
  assert.equal(assembleSharedScenario(SCN, parts.get(0), badRows).state, "unreadable");
});

test("utf8Bytes counts what the socket sends — two bytes for é, four for an emoji", () => {
  assert.equal(utf8Bytes("abc"), 3);
  assert.equal(utf8Bytes("é"), 2);
  assert.equal(utf8Bytes("—"), 3);
  assert.equal(utf8Bytes("👍"), 4);
  assert.equal(utf8Bytes("x".repeat(1000)), new TextEncoder().encode("x".repeat(1000)).length);
});

test("contentHash tells two texts apart and is stable", () => {
  assert.equal(contentHash("a"), contentHash("a"));
  assert.notEqual(contentHash("a"), contentHash("b"));
  assert.match(contentHash(""), /^[0-9a-f]{16}$/);
});

test("⛔ the thread key: a scenario's whole conversation, and one task's in it — and an ordinary row is neither", () => {
  assert.equal(scenarioThreadId(SCN), `scenario:${SCN}`);
  assert.equal(scenarioThreadId(SCN, "row_abc"), `scenario:${SCN}:row_abc`);
  assert.deepEqual(scenarioThreadOf(scenarioThreadId(SCN)), { scenarioId: SCN, rowId: null });
  assert.deepEqual(scenarioThreadOf(scenarioThreadId(SCN, "row_abc")), { scenarioId: SCN, rowId: "row_abc" });
  assert.equal(scenarioThreadOf("row_abc"), null);
  // A real row id is longer than the prefix — the case a check on length alone would miss.
  assert.equal(scenarioThreadOf("row_01HZX4K7Q9ABCDEFGH"), null);
  assert.equal(isScenarioThread("row_01HZX4K7Q9ABCDEFGH"), false);
  assert.equal(scenarioThreadOf(null), null);
  assert.equal(scenarioThreadOf("scenario:"), null);
  assert.equal(isScenarioThread(scenarioThreadId(SCN)), true);
  assert.equal(isScenarioThread("row_abc"), false);
  assert.equal(isScenarioThread(null), false);
});
