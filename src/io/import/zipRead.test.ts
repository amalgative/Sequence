import { test } from "node:test";
import assert from "node:assert/strict";
import { readZip } from "./zipRead";

/**
 * `findEocd`'s SCAN BOUNDS — the three edges nothing reached.
 *
 * ## ⛔⛔ WHY THIS FILE EXISTS (2026-09-09)
 *
 * A mutation sweep left four survivors in this module and three of them are on the two lines that
 * decide WHERE the end-of-central-directory record is looked for. Every existing test drives
 * `readZip` with an archive our own `zip()` just wrote — a well-formed one, EOCD in the ordinary
 * place — so **not one of them is anywhere near the bounds**. That is 2026-09-08's recurring cause
 * again: ask first whether any fixture is ON the boundary at all.
 *
 * ⚠ The fixtures here are built BY HAND rather than by `zip()`. When the thing under test is a
 * READER, the writer beside it is the wrong fixture generator — it can only produce the shapes the
 * reader already handles, which is the one class of input that proves nothing.
 *
 * ⚠ Each archive below is VALID or INVALID in exactly one respect, and the surrounding bytes are
 * zeros so nothing else can be the reason a case passes.
 */

const EOCD_SIG = [0x50, 0x4b, 0x05, 0x06];

/**
 * An end-of-central-directory record with no entries.
 *
 * ⚠ 22 bytes: signature(4) thisDisk(2) cdDisk(2) entriesHere(2) entriesTotal(2) cdSize(4)
 * cdOffset(4) commentLen(2). All zero but the signature and the comment length — an archive that
 * contains nothing is still an archive.
 */
function eocd(commentLen = 0): Uint8Array {
  const r = new Uint8Array(22);
  r.set(EOCD_SIG, 0);
  r[20] = commentLen & 0xff;
  r[21] = (commentLen >>> 8) & 0xff;
  return r;
}

test("⛔ an EMPTY archive is read, not rejected — its EOCD sits at offset 0", () => {
  // ⚠⚠ `findEocd` returns -1 for "absent" and an INDEX otherwise, so offset 0 is a real answer and
  // not a failure. `eocd < 0` is the only guard that reads it correctly; `<= 0` throws away the one
  // archive whose record is at the very start. An empty ZIP is exactly 22 bytes, and it is valid.
  return assert.doesNotReject(
    () => readZip(eocd()),
    "a valid empty archive was rejected as 'not a ZIP archive'",
  );
});

test("⛔ an archive whose comment is the MAXIMUM 65,535 bytes is still found", async () => {
  // ⚠⚠ THE EXACT BOUNDARY THE SCAN IS COMPUTED FROM. `min` is `length - (0xffff + 22)`, so a
  // maximum-length comment puts the EOCD on `min` itself — the one index `i >= min` includes and
  // `i > min` does not. ⚠ Ten bytes of filler first, so the record is NOT also at offset 0 and this
  // case cannot be passing for the previous test's reason.
  const filler = 10;
  const comment = 0xffff;
  const bytes = new Uint8Array(filler + 22 + comment);
  bytes.set(eocd(comment), filler);
  const read = await readZip(bytes);
  assert.deepEqual([...read.files.keys()], [], "the archive holds no entries, but it was found");
});

test("⛔⛔ a stray EOCD signature EARLIER in the file is not treated as the record", async () => {
  // ⚠⚠ THIS IS THE BOUND'S WHOLE PURPOSE, in the module's own words: *"searching the whole file
  // would find a signature inside compressed data on a long enough archive."* Widen `min` to 0 and
  // that is exactly what happens — a file with no real record at the end is READ as if the stray
  // four bytes were one, and a corrupt archive is reported as an empty spreadsheet instead of a
  // corrupt file.
  const bytes = new Uint8Array(70_000); // > 0xffff + 22, so the scan cannot legitimately reach 100
  bytes.set(EOCD_SIG, 100);
  await assert.rejects(
    () => readZip(bytes),
    /not a ZIP archive/,
    "a stray signature far outside the scan window was accepted as the end-of-directory record",
  );
});
