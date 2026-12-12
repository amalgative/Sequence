/**
 * A minimal ZIP **reader** — enough to open an `.xlsx`, which is an OPC package
 * and therefore a ZIP.
 *
 * ⚠⚠ **`export/zip.ts` is the writer and is deliberately STORE-ONLY.** Its
 * header explains why it stores rather than deflates: *"Deflate would mean
 * shipping a compressor"*, and a bundled dependency is a licence obligation
 * reproduced under Help ▸ Acknowledgements. **That reasoning does not carry over
 * to reading**, and assuming it did is what made XLSX import look impossible:
 * every workbook a desktop spreadsheet writes is DEFLATED, so a reader that only understood
 * stored entries would fail on every real file while passing happily on our own
 * export.
 *
 * ⚠⚠ **The decompressor is the PLATFORM's.** `DecompressionStream("deflate-raw")`
 * is in every browser this app supports and in Node 18+, so inflate costs no
 * dependency, no bundle weight and no notices entry. **That is the whole reason
 * this half is a file rather than a project.**
 *
 * ⚠ It is therefore ASYNC, and that is the one architectural price. Every other
 * function under `io/` is synchronous; a streaming decompressor cannot be. The
 * cost is paid at the action boundary, where handlers may already be `async`.
 *
 * ⚠ This reads the CENTRAL DIRECTORY, never by scanning for local headers. A
 * local header may carry zeroed sizes with the real ones in a trailing data
 * descriptor, so it is not a reliable source for how long an entry is — the
 * central directory always is, and it is also what tells us an entry is there
 * at all.
 */

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

/** Everything ZIP stores is little-endian. */
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) =>
  (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/**
 * Find the End of Central Directory record.
 *
 * ⚠ Scanned BACKWARDS from the end because the record is last and its own
 * length is variable — it ends with a comment of up to 65,535 bytes. The bound
 * is that maximum plus the record's fixed 22 bytes; searching the whole file
 * would find a signature inside compressed data on a long enough archive.
 */
function findEocd(bytes: Uint8Array): number {
  const min = Math.max(0, bytes.length - (0xffff + 22));
  for (let i = bytes.length - 22; i >= min; i--) {
    if (u32(bytes, i) === EOCD_SIG) return i;
  }
  return -1;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export interface ZipRead {
  /** Entry name → its decompressed bytes. Directories are not included. */
  files: Map<string, Uint8Array>;
}

/**
 * Read every entry of a ZIP archive.
 *
 * ⚠⚠ **An unsupported compression method THROWS BY NAME rather than yielding
 * empty bytes.** A reader that quietly returned nothing for a method it did not
 * know would surface as "this spreadsheet has no rows", which sends somebody
 * looking at their data instead of at the file.
 */
export async function readZip(bytes: Uint8Array): Promise<ZipRead> {
  const eocd = findEocd(bytes);
  if (eocd < 0) {
    throw new Error("That is not a spreadsheet — the file is not a ZIP archive.");
  }

  const count = u16(bytes, eocd + 10);
  let offset = u32(bytes, eocd + 16);

  /**
   * ⚠ ZIP64 is REFUSED rather than mis-read. The sentinel `0xffffffff` in the
   * directory offset means the real value lives in a ZIP64 record this reader
   * does not parse — carrying on would seek to a nonsense offset and report a
   * corrupt file, blaming the spreadsheet for our own gap.
   */
  if (offset === 0xffffffff || count === 0xffff) {
    throw new Error("That spreadsheet uses the ZIP64 format, which is not supported yet.");
  }

  const files = new Map<string, Uint8Array>();

  for (let i = 0; i < count; i++) {
    if (u32(bytes, offset) !== CEN_SIG) break;
    const method = u16(bytes, offset + 10);
    const compressedSize = u32(bytes, offset + 20);
    const nameLen = u16(bytes, offset + 28);
    const extraLen = u16(bytes, offset + 30);
    const commentLen = u16(bytes, offset + 32);
    const localOffset = u32(bytes, offset + 42);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;

    // A directory entry. Nothing to read, and it is not a part.
    if (name.endsWith("/")) continue;

    if (u32(bytes, localOffset) !== LOC_SIG) {
      throw new Error(`That spreadsheet is damaged — the entry "${name}" is not where its index says.`);
    }
    /**
     * ⚠ The local header's OWN name and extra lengths, not the central
     * directory's. They are routinely different: writers put extra fields in one
     * and not the other, and using the directory's lengths here lands the read a
     * few bytes into the data on files that are perfectly valid.
     */
    const localNameLen = u16(bytes, localOffset + 26);
    const localExtraLen = u16(bytes, localOffset + 28);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    const raw = bytes.subarray(start, start + compressedSize);

    if (method === 0) {
      files.set(name, raw);
    } else if (method === 8) {
      files.set(name, await inflateRaw(raw));
    } else {
      throw new Error(
        `That spreadsheet uses compression method ${method}, which is not supported. Re-save it from your spreadsheet application.`,
      );
    }
  }

  return { files };
}

/** An entry's bytes as text, or `undefined` when the archive has no such part. */
export function partText(zip: ZipRead, name: string): string | undefined {
  const bytes = zip.files.get(name);
  return bytes === undefined ? undefined : new TextDecoder().decode(bytes);
}
