import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, zipFiles } from "./zip";

/**
 * §12.10's "one file per component" — a ZIP of PDFs. These pin that the archive is a REAL zip (read back by a reader
 * written here, independently of the writer, and by `unzip -t` where it exists) and that it is reproducible: the
 * same pack and date zip to the same bytes.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const enc = new TextEncoder();
const dec = new TextDecoder();

/** A tiny reader: EOCD → central directory → each local header → the stored bytes. Written from the format, not the writer. */
function readZip(z: Uint8Array): { name: string; flags: number; method: number; crc: number; size: number; data: Uint8Array; date: number; time: number }[] {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const eocd = z.length - 22;
  assert.equal(v.getUint32(eocd, true), 0x06054b50, "no end-of-central-directory record at the end");
  const count = v.getUint16(eocd + 10, true);
  const cdSize = v.getUint32(eocd + 12, true);
  let at = v.getUint32(eocd + 16, true);
  assert.equal(at + cdSize, eocd, "the central directory does not end where the EOCD begins");
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(at, true), 0x02014b50, `central header ${i} has the wrong signature`);
    const flags = v.getUint16(at + 8, true);
    const method = v.getUint16(at + 10, true);
    const time = v.getUint16(at + 12, true);
    const date = v.getUint16(at + 14, true);
    const crc = v.getUint32(at + 16, true);
    const csize = v.getUint32(at + 20, true);
    const size = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const extraLen = v.getUint16(at + 30, true);
    const commentLen = v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const name = dec.decode(z.subarray(at + 46, at + 46 + nameLen));
    assert.equal(csize, size, "a STORE member's compressed and uncompressed sizes differ");
    assert.equal(v.getUint32(local, true), 0x04034b50, `local header for ${name} has the wrong signature`);
    assert.equal(v.getUint32(local + 14, true), crc, `local and central CRC disagree for ${name}`);
    assert.equal(v.getUint16(local + 6, true), flags, `local and central flags disagree for ${name}`);
    const lName = v.getUint16(local + 26, true);
    const lExtra = v.getUint16(local + 28, true);
    assert.equal(dec.decode(z.subarray(local + 30, local + 30 + lName)), name, "local and central names disagree");
    const start = local + 30 + lName + lExtra;
    out.push({ name, flags, method, crc, size, data: z.slice(start, start + size), date, time });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const two = () => [
  { name: "01 Programme.pdf", data: enc.encode("%PDF-1.4 programme bytes\n%%EOF") },
  { name: "02 Look-ahead – Rev B.pdf", data: new Uint8Array(Array.from({ length: 3000 }, (_, i) => (i * 37) & 0xff)) },
];

test("⛔ crc32 is the standard CRC-32 — the check value of \"123456789\" is 0xCBF43926", () => {
  assert.equal(crc32(enc.encode("123456789")), 0xcbf43926);
  // ⚠ Control: the empty input is 0, and a one-byte change changes it.
  assert.equal(crc32(new Uint8Array()), 0);
  assert.notEqual(crc32(enc.encode("123456788")), 0xcbf43926);
});

test("⛔ a zip of two files reads back: names, sizes, CRCs and bytes", () => {
  const files = two();
  const z = zipFiles(files);
  assert.deepEqual([...z.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04], "does not start with PK\\x03\\x04");
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  assert.equal(v.getUint32(z.length - 22, true), 0x06054b50);
  assert.equal(v.getUint16(z.length - 22 + 10, true), 2, "the EOCD does not count two entries");
  const back = readZip(z);
  assert.deepEqual(back.map((e) => e.name), files.map((f) => f.name));
  for (const [i, e] of back.entries()) {
    assert.equal(e.method, 0, "not STORE");
    assert.equal(e.flags & (1 << 11), 1 << 11, "the UTF-8 name flag is not set — an en dash would read as CP437");
    assert.equal(e.size, files[i].data.length);
    assert.equal(e.crc, crc32(files[i].data));
    assert.deepEqual(e.data, files[i].data, `${e.name}'s bytes did not survive`);
  }
});

test("⛔ reproducible: the same files and date zip to the same bytes, and the default stamp is 1980-01-01 00:00", (t) => {
  // ⚠ A zone far from UTC, so a stamp read in LOCAL time fails here on every machine — not only off-UTC ones.
  //   node --test runs each file in its own process, and the zone is put back after.
  const tz = process.env.TZ;
  process.env.TZ = "Pacific/Auckland";
  t.after(() => (tz === undefined ? delete process.env.TZ : (process.env.TZ = tz)));
  const d = new Date(Date.UTC(2026, 8, 23, 14, 30, 10));
  assert.notEqual(d.getHours(), 14, "the zone did not take — this test cannot tell UTC from local time");
  assert.deepEqual(zipFiles(two(), d), zipFiles(two(), d));
  const [e] = readZip(zipFiles(two(), d));
  assert.equal(e.date, (46 << 9) | (9 << 5) | 23, "the DOS date is not 2026-09-23 read in UTC");
  assert.equal(e.time, (14 << 11) | (30 << 5) | 5, "the DOS time is not 14:30:10 read in UTC");
  const [z] = readZip(zipFiles(two()));
  assert.deepEqual([z.date, z.time], [(0 << 9) | (1 << 5) | 1, 0]);
  // ⚠ Control: the stamp is really read from the argument — a different date changes the bytes.
  assert.notDeepEqual(zipFiles(two(), d), zipFiles(two()));
});

test("⛔ duplicate and escaping names are refused, saying which", () => {
  const data = new Uint8Array([1]);
  assert.throws(() => zipFiles([{ name: "a.pdf", data }, { name: "a.pdf", data }]), /"a\.pdf" appears twice/);
  assert.throws(() => zipFiles([{ name: "../a.pdf", data }]), /"\.\.\/a\.pdf" contains "\.\."/);
  assert.throws(() => zipFiles([{ name: "x/../../a.pdf", data }]), /contains "\.\."/);
  assert.throws(() => zipFiles([{ name: "/etc/a.pdf", data }]), /"\/etc\/a\.pdf" starts with "\/"/);
  assert.throws(() => zipFiles([{ name: "dir\\a.pdf", data }]), /backslash/);
  assert.throws(() => zipFiles([{ name: "C:/a.pdf", data }]), /drive letter/);
  // ⚠ Control: a name that merely CONTAINS dots is fine.
  assert.doesNotThrow(() => zipFiles([{ name: "Rev..B/a.pdf", data }, { name: "a.b.pdf", data }]));
});

const hasUnzip = (() => {
  try {
    execSync("command -v unzip", { stdio: "ignore", shell: "/bin/sh" });
    return true;
  } catch {
    return false;
  }
})();

test(`⚠ unzip -t accepts the archive${hasUnzip ? "" : " (SKIPPED: unzip is not on PATH)"}`, { skip: hasUnzip ? false : "unzip is not on PATH, so the external reader check cannot run" }, () => {
  // ⚠ Under node_modules/, which every repo walker skips — see `fixtureIsolation.test.ts`.
  const dir = mkdtempSync(join(REPO, "node_modules", ".zip-fixture-"));
  try {
    const path = join(dir, "pack.zip");
    writeFileSync(path, zipFiles(two(), new Date(Date.UTC(2026, 0, 2, 3, 4, 6))));
    const out = execFileSync("unzip", ["-t", path], { encoding: "utf8" });
    assert.match(out, /No errors detected/, out);
    assert.match(out, /01 Programme\.pdf/);
    // ⚠ Control: unzip really does check — a flipped data byte fails its CRC.
    const bad = zipFiles(two());
    bad[30 + "01 Programme.pdf".length + 3] ^= 0xff; // a DATA byte of the first member, past its 30-byte header and name
    writeFileSync(path, bad);
    assert.throws(() => execFileSync("unzip", ["-t", path], { encoding: "utf8", stdio: "pipe" }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("⚠ 65,534 members is the most — 65,535 is the format's ZIP64 signal and is refused (owner's ruling)", () => {
  // ⚠ ON the boundary: 0xFFFF in the end record's 16-bit count means "see the ZIP64 record", which this writer never writes.
  const files = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `f${i}`, data: new Uint8Array(0) }));
  const z = zipFiles(files(0xfffe));
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  assert.equal(v.getUint16(z.length - 22 + 10, true), 0xfffe, "the end record does not count all 65,534 members");
  assert.throws(() => zipFiles(files(0xffff)), /65535 files is more than a plain ZIP can hold \(65,534 at most\)/);
});
