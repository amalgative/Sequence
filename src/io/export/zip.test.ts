import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32 as zlibCrc32 } from "node:zlib";
import { crc32, zip } from "./zip";

/**
 * The ZIP container's CHECKSUMS — `spec.md` §17.2, and the half of the seam that had no oracle.
 *
 * ## ⛔⛔ WHY THIS FILE EXISTS (2026-09-09)
 *
 * A mutation sweep flipped `CRC_TABLE`'s inner loop — `for (let k = 0; k < 8; …)` to `k <= 8`,
 * nine rounds instead of eight — and **the entire suite stayed green**. That mutant does not
 * produce a subtly different checksum for one input: it builds a DIFFERENT TABLE, so **every CRC
 * in every archive this product writes is wrong**. `crc32("hello world")` goes from `0x0d4a1185`,
 * the published value, to `0x3763716f`.
 *
 * ⛔ **A REAL UNZIP WOULD REJECT THOSE FILES AND NOTHING HERE WOULD KNOW.** Every `.xlsx` we
 * export is a ZIP; the desktop spreadsheets, Windows Explorer and `unzip` all verify CRCs.
 *
 * ## ⚠⚠ WHY NOTHING CAUGHT IT — the two sides were wrong together
 *
 * - **`readZip` never verifies a CRC.** `grep crc src/io/import/zipRead.ts` finds nothing, so a
 *   round trip through our own reader is blind to it by construction.
 * - **Every existing assertion compares `crc32` WITH ITSELF.** `exporters.test.ts` asserts the
 *   archive's stored checksum equals `crc32(a)` — which is true under ANY table, correct or not —
 *   and `import/xlsx.test.ts` uses `crc32` to BUILD its fixture, so the fixture and the code share
 *   the same error. **This repo's own words for that: "the wrong fixture generator."**
 *
 * ▶▶ **THE SIBLING FORMAT ALREADY SOLVED THIS AND THE ZIP HALF NEVER GOT IT.**
 * `output/image.test.ts` carries *"⚠⚠ THE EXPECTED CRC IS `node:zlib`'s. Computing it with the
 * module's own `crc32` would pass with every mutation of that function and of the table behind
 * it — the two sides would be wrong together"*, and pins PNG's chunk CRCs against `node:zlib`.
 * **PNG has had an independent oracle for months; ZIP had none.** This is that test, for ZIP.
 *
 * ⚠ `node:zlib`'s `crc32` is the oracle precisely because it is NOT ours. A published constant
 * would also work for one input; zlib scales to as many as we like.
 */

/** ⚠ Chosen to exercise the table broadly: empty, ASCII, high bytes, and every byte value once. */
const CASES: [string, Uint8Array][] = [
  ["empty", new Uint8Array(0)],
  ["hello world", new TextEncoder().encode("hello world")],
  ["xml part", new TextEncoder().encode('<?xml version="1.0"?><sheet/>')],
  ["all 256 byte values", Uint8Array.from({ length: 256 }, (_, i) => i)],
  ["high bytes", Uint8Array.from({ length: 64 }, (_, i) => 0xff - i)],
];

test("⛔⛔ our crc32 is node:zlib's crc32 — an oracle that is NOT the code under test", () => {
  for (const [name, bytes] of CASES) {
    assert.equal(
      crc32(bytes),
      zlibCrc32(Buffer.from(bytes)) >>> 0,
      `crc32 disagrees with node:zlib for "${name}" — the table is wrong, and every archive we ` +
        `write carries bad checksums that no reader in this repo verifies`,
    );
  }
});

test("⚠ and the published value, so a reader can check the oracle itself by hand", () => {
  // ⚠⚠ Both sides of the previous test could in principle be wrong together if `node:zlib` were
  // somehow not CRC-32/ISO-HDLC. One universally published constant settles that, and costs a line.
  assert.equal(crc32(new TextEncoder().encode("hello world")), 0x0d4a1185);
  assert.equal(crc32(new Uint8Array(0)), 0x00000000);
});

test("⛔ the checksum STORED in the archive is node:zlib's, not merely our own", () => {
  // ⚠ The end-to-end direction: a correct `crc32` is no use if the writer stores something else.
  // Local file header: signature(4) version(2) flags(2) method(2) time(2) date(2) crc(4) at :14.
  const body = new TextEncoder().encode("<?xml version=\"1.0\"?><x/>");
  const bytes = zip([{ name: "x.xml", data: body }], Date.UTC(2026, 0, 5));
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(
    dv.getUint32(14, true),
    zlibCrc32(Buffer.from(body)) >>> 0,
    "the CRC written into the local file header is not the one node:zlib computes over the same bytes",
  );
});

/**
 * ⛔ The MS-DOS date and time fields — the other thing in the header nothing looked at.
 *
 * `(d.getUTCMonth() + 1) << 5` survived the same sweep: `+ 2` shifts every archive's month by one
 * and **no test anywhere decodes the header's date**. ⚠ It is not merely cosmetic at the year's
 * end — December is `getUTCMonth() === 11`, so `+ 2` encodes month **13**, which is not a valid
 * MS-DOS month at all and is what a file listing would try to render.
 *
 * ⚠⚠ **DECODED HERE RATHER THAN COMPARED TO A MAGIC NUMBER.** Asserting the raw `0x…` word would
 * pass with the bit layout wrong in a compensating way, and would tell the next reader nothing
 * about which field moved. The shifts below are the format's, from its published layout:
 * date = `year-1980 << 9 | month << 5 | day`, time = `hour << 11 | minute << 5 | second/2`.
 */
test("⛔ the archive's MS-DOS date and time decode back to the timestamp they were given", () => {
  const body = new TextEncoder().encode("x");
  // ⚠ DECEMBER on purpose — the month where an off-by-one leaves the DOS range entirely.
  const when = Date.UTC(2026, 11, 25, 13, 47, 30);
  const bytes = zip([{ name: "x.xml", data: body }], when);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const time = dv.getUint16(10, true);
  const date = dv.getUint16(12, true);

  assert.equal((date >>> 9) + 1980, 2026, "the year field is wrong");
  assert.equal((date >>> 5) & 0x0f, 12, "the month field is wrong — December must encode as 12");
  assert.equal(date & 0x1f, 25, "the day field is wrong");
  assert.equal(time >>> 11, 13, "the hour field is wrong");
  assert.equal((time >>> 5) & 0x3f, 47, "the minute field is wrong");
  // ⚠ Two-second units: 30 seconds is 15. That is the format, not a rounding choice.
  assert.equal((time & 0x1f) * 2, 30, "the seconds field is wrong");
});
