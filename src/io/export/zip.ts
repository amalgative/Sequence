/**
 * A minimal, STORE-ONLY ZIP writer — enough to build an `.xlsx`, which is an
 * OPC package and therefore a ZIP.
 *
 * ⚠ **Hand-written rather than a dependency, for `output/pdf.ts`'s reason.** A
 * dependency here is not just bytes: every bundled package is a licence
 * obligation reproduced in `src/generated/notices.ts` under Help ▸
 * Acknowledgements. A hundred lines that only ever has to store four small XML
 * parts is a smaller commitment than a general archiver.
 *
 * ⚠ **Stored, not deflated** (method 0). Deflate would mean shipping a
 * compressor; stored entries are valid ZIP and every reader accepts them. The
 * cost is file size on a format whose parts are a few KB of XML.
 */

/**
 * CRC-32, the ZIP variant. ⚠ The table is built once: a per-byte computation is
 * fine for four small parts and measurably not fine for a large sheet.
 */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  /** Forward-slashed path inside the archive. */
  name: string;
  data: Uint8Array;
}

/** MS-DOS date and time, which is what a ZIP header carries. */
function dosDateTime(ms: number): { date: number; time: number } {
  const d = new Date(ms);
  return {
    // ⚠ Years are from 1980 and the DOS epoch has no room below it. A date
    // before 1980 would wrap into a plausible-looking wrong year.
    date: (Math.max(0, d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
    // Seconds are stored in TWO-second units, so odd seconds are lost. That is
    // the format, not a rounding choice.
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1),
  };
}

/** Little-endian writer — every multi-byte field in a ZIP is little-endian. */
class Out {
  private parts: Uint8Array[] = [];
  length = 0;
  u16(v: number) {
    this.push(new Uint8Array([v & 0xff, (v >>> 8) & 0xff]));
  }
  u32(v: number) {
    this.push(new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]));
  }
  push(b: Uint8Array) {
    this.parts.push(b);
    this.length += b.length;
  }
  done(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

/**
 * The archive.
 *
 * ⚠ `now` is injected rather than read, so the same input produces the same
 * bytes — a test can assert the whole archive, and two exports of an unchanged
 * schedule do not differ.
 */
export function zip(entries: ZipEntry[], now: number): Uint8Array {
  const { date, time } = dosDateTime(now);
  const enc = new TextEncoder();
  const out = new Out();
  const central: { name: Uint8Array; crc: number; size: number; offset: number }[] = [];

  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    central.push({ name, crc, size: e.data.length, offset: out.length });

    out.u32(0x04034b50); // local file header
    out.u16(20); // version needed
    out.u16(0); // flags
    out.u16(0); // method 0 — stored
    out.u16(time);
    out.u16(date);
    out.u32(crc);
    out.u32(e.data.length); // compressed == uncompressed when stored
    out.u32(e.data.length);
    out.u16(name.length);
    out.u16(0); // extra
    out.push(name);
    out.push(e.data);
  }

  const cdOffset = out.length;
  for (const c of central) {
    out.u32(0x02014b50); // central directory header
    out.u16(20); // version made by
    out.u16(20); // version needed
    out.u16(0);
    out.u16(0);
    out.u16(time);
    out.u16(date);
    out.u32(c.crc);
    out.u32(c.size);
    out.u32(c.size);
    out.u16(c.name.length);
    out.u16(0); // extra
    out.u16(0); // comment
    out.u16(0); // disk number
    out.u16(0); // internal attrs
    out.u32(0); // external attrs
    out.u32(c.offset);
    out.push(c.name);
  }
  const cdSize = out.length - cdOffset;

  out.u32(0x06054b50); // end of central directory
  out.u16(0); // this disk
  out.u16(0); // disk with the central directory
  out.u16(central.length);
  out.u16(central.length);
  out.u32(cdSize);
  out.u32(cdOffset);
  out.u16(0); // comment length
  return out.done();
}
