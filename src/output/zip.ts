/**
 * §12.10 — "packs export as a single PDF, or as one file per component"; the owner ruled the second is a ZIP of
 * PDFs. A minimal ZIP writer, STORE method only.
 *
 * ⚠ STORE, not DEFLATE: the members are PDFs whose streams are already compressed, so deflating them again buys
 * a few percent and costs a compressor — which this repo would have to ship and list in `notices.ts` (the reason
 * `pdf.ts` and `image.ts` hand-write their formats rather than take a library).
 *
 * ⚠⚠ REPRODUCIBLE: no clock. Every member carries the SAME DOS timestamp, taken from the caller's `date` (the
 * snapshot's, say) or 1980-01-01 00:00 — the earliest a DOS date can say — so the same pack zips to the same
 * bytes. §12.10's "reproducing last month's identically" means byte-identical, and a zip stamped with `now` would
 * differ on every export while its PDFs did not.
 *
 * ⚠ The timestamp is read in UTC. DOS times carry no zone, and reading local time would make the same snapshot
 * zip differently in Sydney and in London.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (IEEE 802.3, reflected, polynomial 0xEDB88320) — the checksum ZIP and PNG both use. */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 1980-01-01 00:00 UTC — DOS time's epoch, and the stamp when the caller gives none. */
const DOS_EPOCH = new Date(Date.UTC(1980, 0, 1, 0, 0, 0));

/** A DOS date and time. ⚠ Clamped to 1980–2107, the only years the format can hold; seconds are halved by it. */
function dosDateTime(d: Date): { date: number; time: number } {
  const ms = Number.isFinite(d.getTime()) ? d.getTime() : DOS_EPOCH.getTime();
  const u = new Date(Math.min(Math.max(ms, DOS_EPOCH.getTime()), Date.UTC(2107, 11, 31, 23, 59, 58)));
  return {
    date: ((u.getUTCFullYear() - 1980) << 9) | ((u.getUTCMonth() + 1) << 5) | u.getUTCDate(),
    time: (u.getUTCHours() << 11) | (u.getUTCMinutes() << 5) | (u.getUTCSeconds() >> 1),
  };
}

/** General-purpose bit 11: the name is UTF-8. Without it a reader assumes CP437 and mangles "Programme – Rev B". */
const UTF8_FLAG = 1 << 11;
/** 2.0 — the version that introduced folders and STORE/DEFLATE; nothing here needs more. */
const VERSION = 20;

/**
 * Zip `files` in the order given, STORE method.
 *
 * ⚠ Rejects a duplicate name and any name that could write outside the folder it is extracted into (`..`, a
 * leading `/`, a backslash, a drive letter) — a pack's file names come from section titles the user typed.
 */
export function zipFiles(files: { name: string; data: Uint8Array }[], date: Date = DOS_EPOCH): Uint8Array {
  const enc = new TextEncoder();
  const seen = new Set<string>();
  for (const f of files) {
    if (!f.name) throw new Error("zipFiles: a file has an empty name.");
    if (f.name.includes("\\")) throw new Error(`zipFiles: "${f.name}" contains a backslash — ZIP paths use "/".`);
    if (f.name.startsWith("/")) throw new Error(`zipFiles: "${f.name}" starts with "/" — a ZIP path must be relative.`);
    if (/^[A-Za-z]:/.test(f.name)) throw new Error(`zipFiles: "${f.name}" starts with a drive letter — a ZIP path must be relative.`);
    if (f.name.split("/").includes("..")) throw new Error(`zipFiles: "${f.name}" contains ".." — it would extract outside its folder.`);
    if (seen.has(f.name)) throw new Error(`zipFiles: "${f.name}" appears twice.`);
    seen.add(f.name);
  }
  // ⚠ No ZIP64: a pack of PDFs is nowhere near 4 GB or 65,535 members, and failing loudly beats a corrupt archive.
  // ⚠ 65,534, not 65,535 — owner's ruling 2026-09-24. A count of exactly 0xFFFF is the format's own signal to go and
  // look for a ZIP64 record this archive does not have; most readers cope, and "most" is not a property of a deliverable.
  if (files.length >= 0xffff) throw new Error(`zipFiles: ${files.length} files is more than a plain ZIP can hold (65,534 at most).`);
  const { date: dosDate, time: dosTime } = dosDateTime(date);

  const entries = files.map((f) => ({ name: enc.encode(f.name), data: f.data, crc: crc32(f.data) }));
  const localSize = entries.reduce((n, e) => n + 30 + e.name.length + e.data.length, 0);
  const centralSize = entries.reduce((n, e) => n + 46 + e.name.length, 0);
  if (localSize + centralSize + 22 > 0xffffffff) throw new Error("zipFiles: the archive would exceed 4 GB, which a ZIP without ZIP64 cannot hold.");
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  let at = 0;
  const u16 = (v: number) => {
    view.setUint16(at, v, true);
    at += 2;
  };
  const u32 = (v: number) => {
    view.setUint32(at, v >>> 0, true);
    at += 4;
  };
  const bytes = (b: Uint8Array) => {
    out.set(b, at);
    at += b.length;
  };

  const offsets: number[] = [];
  for (const e of entries) {
    offsets.push(at);
    u32(0x04034b50); // local file header
    u16(VERSION);
    u16(UTF8_FLAG);
    u16(0); // STORE
    u16(dosTime);
    u16(dosDate);
    u32(e.crc);
    u32(e.data.length); // compressed = uncompressed under STORE
    u32(e.data.length);
    u16(e.name.length);
    u16(0); // no extra field
    bytes(e.name);
    bytes(e.data);
  }
  const centralAt = at;
  entries.forEach((e, i) => {
    u32(0x02014b50); // central directory header
    u16(VERSION); // made by: MS-DOS / FAT attributes, spec 2.0
    u16(VERSION);
    u16(UTF8_FLAG);
    u16(0);
    u16(dosTime);
    u16(dosDate);
    u32(e.crc);
    u32(e.data.length);
    u32(e.data.length);
    u16(e.name.length);
    u16(0); // extra
    u16(0); // comment
    u16(0); // disk number start
    u16(0); // internal attributes
    u32(0); // external attributes
    u32(offsets[i]);
    bytes(e.name);
  });
  u32(0x06054b50); // end of central directory
  u16(0);
  u16(0);
  u16(entries.length);
  u16(entries.length);
  u32(centralSize);
  u32(centralAt);
  u16(0); // no comment
  // ⚠ The buffer was sized up front; a record whose layout drifted from the sum above must fail here, not ship.
  if (at !== out.length) throw new Error(`zipFiles: wrote ${at} bytes into a ${out.length}-byte archive.`);
  return out;
}
