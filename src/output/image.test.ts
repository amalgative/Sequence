import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync, inflateSync, crc32 } from "node:zlib";
import {
  MAX_IMAGE_BYTES,
  base64ToBytes,
  bytesToImageSrc,
  encodePng,
  imageByteLength,
  pngScanlines,
  readImageSrc,
  readPng,
} from "./image";

/** An RGB ramp, so a wrong stride shows up as a shift rather than as noise. */
function samples(w: number, h: number): Uint8Array {
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      rgb[i] = x * 7 + 1;
      rgb[i + 1] = y * 11 + 2;
      rgb[i + 2] = (x + y) * 3 + 4;
    }
  }
  return rgb;
}

test("a PNG this module wrote is a PNG this module can read", () => {
  const png = encodePng(samples(9, 4), 9, 4);
  const back = readPng(png);
  assert.ok(back, "the encoder produced something the reader refuses");
  assert.equal(back.width, 9);
  assert.equal(back.height, 4);
  assert.equal(back.colors, 3, "colour type 2 is the one form the PDF can embed");
});

/**
 * ⚠⚠ **Written by `node:zlib`, not by us.** A round trip through one
 * implementation proves the two halves agree with each other and nothing else —
 * it would pass just as happily if both were wrong in the same way. This is the
 * `HANDOFF` rule about a matcher rebuilt from the list it is checking.
 */
function foreignPng(
  w: number,
  h: number,
  colorType: 0 | 2 | 6,
  bitDepth = 8,
  /** Chunks placed between IHDR and IDAT — what a real encoder emits and no synthetic one did. */
  ancillary: [string, string][] = [],
): string {
  const comps = colorType === 0 ? 1 : colorType === 2 ? 3 : 4;
  const raw = Buffer.alloc(h * (1 + w * comps));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * comps)] = 0;
    for (let i = 0; i < w * comps; i++) raw[y * (1 + w * comps) + 1 + i] = (y * 31 + i * 7) & 0xff;
  }
  const be = (v: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(v >>> 0);
    return b;
  };
  const chunk = (type: string, body: Buffer) => {
    const t = Buffer.from(type, "latin1");
    return Buffer.concat([be(body.length), t, body, be(crc32(Buffer.concat([t, body])))]);
  };
  const ihdr = Buffer.concat([be(w), be(h), Buffer.from([bitDepth, colorType, 0, 0, 0])]);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    ...ancillary.map(([t, body]) => chunk(t, Buffer.from(body, "latin1"))),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return png.toString("latin1");
}

test("⚠ a PNG written by node:zlib reads too — the two halves are not just agreeing", () => {
  const rgb = readPng(foreignPng(12, 5, 2));
  assert.ok(rgb, "a foreign RGB PNG was refused");
  assert.equal(rgb.width, 12);
  assert.equal(rgb.height, 5);
  assert.equal(rgb.colors, 3);

  const grey = readPng(foreignPng(6, 3, 0));
  assert.equal(grey?.colors, 1, "greyscale must read as one component, not three");
});

test("⚠⚠ the forms the PDF cannot embed are REFUSED, not half-read", () => {
  // Each of these would produce a file that opens and looks wrong, which is
  // worse than one that is rejected: alpha needs an /SMask, 16-bit needs
  // re-sampling, and interlacing reorders the scanlines the predictor assumes.
  assert.equal(readPng(foreignPng(8, 4, 6)), null, "RGBA was accepted — a canvas emits exactly this");
  assert.equal(readPng(foreignPng(8, 4, 2, 16)), null, "16-bit was accepted");
  assert.equal(readPng("not a png at all"), null);
  assert.equal(readPng(""), null);
});

test("⚠ every IDAT chunk is used, not the first", () => {
  // An encoder may split the zlib stream at any boundary. Taking one chunk gives
  // a truncated stream — some readers draw half an image, others refuse the file.
  const whole = encodePng(samples(40, 40), 40, 40);
  const one = readPng(whole)!;
  // Re-cut the same image into two IDATs and check the payload is identical.
  const split = (() => {
    const half = Math.floor(one.data.length / 2);
    const be = (v: number) =>
      String.fromCharCode((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
    // Reuse the real header and trailer, replacing the single IDAT with two.
    const head = whole.slice(0, whole.indexOf("IDAT") - 4);
    const mk = (body: string) => be(body.length) + "IDAT" + body + be(0); // CRC unread here
    return head + mk(one.data.slice(0, half)) + mk(one.data.slice(half)) + be(0) + "IEND" + be(0);
  })();
  const back = readPng(split);
  assert.ok(back, "a two-chunk PNG was refused");
  assert.equal(back.data, one.data, "the two IDATs were not concatenated");
});

test("base64 round-trips, and the byte length is the one the ceiling checks", () => {
  const png = encodePng(samples(7, 7), 7, 7);
  const src = bytesToImageSrc(png);
  assert.match(src, /^data:image\/png;base64,/);
  assert.equal(base64ToBytes(src.split(",")[1]), png, "the base64 round trip lost bytes");
  assert.equal(imageByteLength(src), png.length, "the measured length is not the encoded length");
  assert.ok(readImageSrc(src), "the stored form did not read back");
});

test("⚠ a stored image has a ceiling, and it is a real number of bytes", () => {
  // Invariant 8: a limit that exists is a limit that is surfaced. This asserts
  // the constant is meaningful, since the panel reports against it.
  assert.equal(MAX_IMAGE_BYTES, 512 * 1024);
  const big = encodePng(samples(200, 200), 200, 200);
  assert.ok(big.length > 100_000, "the fixture is too small to exercise the ceiling at all");
  assert.ok(readPng(big), "a large image must still be VALID — the ceiling is a policy, not a bug");
});

test("an empty image still terminates its stream", () => {
  // A zlib stream with no final block is a truncated file to a strict reader,
  // which reports corruption rather than emptiness.
  const png = encodePng(new Uint8Array(3), 1, 1);
  assert.ok(readPng(png));
});

/**
 * The chunks of a PNG byte string, laid out for an assertion to reach into.
 *
 * ⚠ This walks the container ONLY — length, type, body, and the four CRC bytes
 * that follow it. `crc32` and `chunk` are deliberately NOT exported from
 * `image.ts`; reading the trailing four bytes here is a parse of the file
 * format, not a hole opened in the module's surface for a test's convenience.
 */
function pngChunks(png: string): { type: string; body: string; crc: number }[] {
  const be = (at: number) =>
    ((png.charCodeAt(at) << 24) |
      (png.charCodeAt(at + 1) << 16) |
      (png.charCodeAt(at + 2) << 8) |
      png.charCodeAt(at + 3)) >>>
    0;
  const out: { type: string; body: string; crc: number }[] = [];
  let at = 8;
  while (at + 8 <= png.length) {
    const len = be(at);
    const type = png.slice(at + 4, at + 8);
    const body = png.slice(at + 8, at + 8 + len);
    out.push({ type, body, crc: be(at + 8 + len) });
    at = at + 8 + len + 4;
  }
  return out;
}

/**
 * ⚠⚠ **INFLATED BY `node:zlib`, NOT READ BACK BY US.** `foreignPng` above exists
 * because a round trip *"would pass just as happily if both were wrong in the
 * same way"* — and until this test it defended ONE DIRECTION. `readPng` copies
 * the `IDAT` payload out verbatim and never inflates it, so every assertion
 * about what the encoder wrote compared our writer to our reader. Nothing on
 * this machine had ever decompressed a stream this module produced.
 *
 * ⛔ **It must compare BYTES, not merely survive.** `pngScanlines` is exported
 * for exactly this: it is the one thing the stream is supposed to contain, and
 * an assertion that inflate did not throw would be asserting the shape of the
 * container rather than the identity of the contents.
 */
test("⚠⚠ node:zlib can inflate what we deflated, and it is the scanlines we filtered", () => {
  for (const [w, h] of [
    [9, 4],
    [1, 1],
    // ⚠ raw is 400 × (1 + 180) = 72 400 bytes, so the stored-block loop runs
    // TWICE and the second block's length is the short one.
    [60, 400],
  ] as [number, number][]) {
    const rgb = samples(w, h);
    const png = encodePng(rgb, w, h);
    const idat = pngChunks(png)
      .filter((c) => c.type === "IDAT")
      .map((c) => c.body)
      .join("");
    const inflated = inflateSync(Buffer.from(idat, "latin1"));
    assert.deepEqual(
      new Uint8Array(inflated),
      pngScanlines(rgb, w, h),
      `${w}×${h}: the inflated stream is not the filtered scanlines`,
    );
  }
});

/**
 * ⚠⚠ **THE EXPECTED CRC IS `node:zlib`'s.** Computing it with the module's own
 * `crc32` would pass with every mutation of that function and of the table
 * behind it — the two sides would be wrong together, which is the exact failure
 * `foreignPng` was written to avoid on the reading side.
 *
 * ⚠ `readPng` never verifies a CRC (`// CRC unread here`, above), so no other
 * test in this file can notice a wrong one. This is the only reader.
 */
test("⚠⚠ every chunk CRC we write matches node:zlib's, not merely our own", () => {
  const png = encodePng(samples(9, 4), 9, 4);
  const seen = pngChunks(png);
  assert.deepEqual(
    seen.map((c) => c.type),
    ["IHDR", "IDAT", "IEND"],
  );
  for (const c of seen) {
    assert.equal(
      c.crc,
      crc32(Buffer.from(c.type + c.body, "latin1")) >>> 0,
      `the ${c.type} CRC is not the one node:zlib computes over the same bytes`,
    );
  }
});

/**
 * ⚠⚠ **THE PADDING TAIL WAS DEAD IN EVERY OTHER TEST IN THIS FILE.**
 * `encodePng(samples(7, 7), 7, 7)` is 222 bytes and `222 % 3 === 0`, so every
 * three-byte group was full, both ternaries took their true arm always, and the
 * `: "="` arms never executed once.
 *
 * ⛔ **AND `base64ToBytes(bytesToImageSrc(x)) === x` CANNOT SEE IT EITHER**, at
 * any length: our decoder stops at the first `=` and ignores whatever our
 * encoder put in the padding position, so a wrong pad character round-trips
 * perfectly. The oracle has to be somebody else's encoder.
 */
test("⚠⚠ the base64 padding tail is node:zlib-adjacent Buffer's, at every length mod 3", () => {
  for (let n = 1; n <= 9; n++) {
    const bytes = Array.from({ length: n }, (_, i) => String.fromCharCode((i * 37 + 5) & 0xff)).join("");
    assert.equal(
      bytesToImageSrc(bytes),
      `data:image/png;base64,${Buffer.from(bytes, "latin1").toString("base64")}`,
      `length ${n} (${n % 3} mod 3) does not encode the way a base64 encoder encodes it`,
    );
  }
});

/**
 * ⚠⚠ **TWO GUARDS, SO TWO FIXTURES.** `width <= 0 || height <= 0` is two
 * comparisons, and a zero-WIDTH PNG still trips the WIDTH half when the HEIGHT
 * half is broken. One fixture closes half of this and looks exactly like it
 * closed all of it — commit `aaefea2`, "Two copies of one guard need two
 * assertions", is this repository learning that once already.
 */
test("⚠⚠ a zero-dimension PNG is refused — width and height each on their own", () => {
  assert.equal(readPng(foreignPng(0, 4, 2)), null, "a zero-WIDTH PNG was accepted");
  assert.equal(readPng(foreignPng(8, 0, 2)), null, "a zero-HEIGHT PNG was accepted");
});

/** The same two guards on the writing side, and there is no other `assert.throws` here. */
test("⚠ encodePng refuses a zero dimension — width and height each on their own", () => {
  assert.throws(() => encodePng(new Uint8Array(0), 0, 1), /smaller than the stated image/);
  assert.throws(() => encodePng(new Uint8Array(0), 1, 0), /smaller than the stated image/);
});

/**
 * ⚠⚠ **NO FIXTURE IN THIS FILE HAD EVER CARRIED AN ANCILLARY CHUNK.**
 * `foreignPng` emitted IHDR/IDAT/IEND and so does `encodePng`, while every PNG
 * out of a real tool carries `pHYs`, `tEXt` or `gAMA`. A reader that treats an
 * unrecognised chunk as the end of the file loses every IDAT after it — and with
 * only synthetic three-chunk fixtures there is nothing after it to lose.
 */
test("⚠⚠ an unrecognised chunk is skipped, not treated as the end of the file", () => {
  const png = foreignPng(6, 3, 2, 8, [["tEXt", "Software\0Sequence"]]);
  const back = readPng(png);
  assert.ok(back, "a PNG with a tEXt chunk before IDAT was refused");
  assert.equal(back.width, 6);
  assert.equal(back.height, 3);
  assert.ok(back.data.length > 0, "the IDAT after the ancillary chunk was never reached");
});

/**
 * ⚠⚠ **THE TWO BOUNDS OF THE CHUNK WALK, AND THEY DISCRIMINATE IN OPPOSITE
 * DIRECTIONS.** `while (at + 8 <= bytes.length)` and
 * `if (body + len > bytes.length) return null` are one line apart and both are
 * off-by-one-shaped, but no single fixture moves them together: one needs input
 * that must be ACCEPTED, the other input that must be REFUSED. Every other test
 * in this file feeds `readPng` a WHOLE PNG, where both comparisons sit far from
 * their boundary and either can be loosened with the file still read correctly.
 * Measured 2026-09-08: both mutants survive this file.
 *
 * ✅ **NEITHER FIXTURE NEEDS A CRC.** `readPng` never verifies one (`// CRC
 * unread here`), and it never inflates — so this is a container-walk test and
 * the `inflateSync` asymmetry that governs the deflate clusters does not apply.
 * Cross-checked 2026-09-08: each fixture leaves the OTHER row green.
 */
test("⚠⚠ the chunk walk's two bounds — a body flush with the input, and a header with no body", () => {
  const png = encodePng(samples(4, 3), 4, 3);
  // The controls, first: the shape every offset below is computed from.
  assert.deepEqual(
    pngChunks(png).map((c) => c.type),
    ["IHDR", "IDAT", "IEND"],
    "the encoder's chunk layout changed; the offsets below are no longer what they say",
  );
  assert.equal(png.indexOf("IDAT"), png.lastIndexOf("IDAT"), "more than one IDAT — indexOf is ambiguous");

  const beAt = (at: number) =>
    ((png.charCodeAt(at) << 24) | (png.charCodeAt(at + 1) << 16) | (png.charCodeAt(at + 2) << 8) | png.charCodeAt(at + 3)) >>> 0;
  const be = (v: number) =>
    String.fromCharCode((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  const typeAt = png.indexOf("IDAT");
  const len = beAt(typeAt - 4);
  const bodyEnd = typeAt + 4 + len; // the IDAT body's last byte + 1; its CRC follows
  assert.ok(len > 0, "a zero-length IDAT would put both readings on the same side");

  /**
   * `body + len > bytes.length` — cut the file so the IDAT BODY ends exactly on
   * the last byte and its CRC is gone. `body + len === bytes.length`, the one
   * place `>` and `>=` part. The chunk is entirely present, so it must be READ;
   * `>=` throws away a complete chunk because nothing follows it.
   */
  const flush = png.slice(0, bodyEnd);
  const back = readPng(flush);
  assert.ok(back, "a final IDAT whose body ends flush with the input was refused — its bytes are all there");
  assert.equal(back.width, 4, "the flush-cut PNG reported the wrong width");
  assert.equal(back.height, 3, "the flush-cut PNG reported the wrong height");
  assert.equal(back.data.length, len, "the flush-cut IDAT body was not taken whole");

  /**
   * `at + 8 <= bytes.length` — keep the IDAT's CRC, then append EXACTLY eight
   * bytes: a chunk header declaring a five-byte body that is not there. `at + 8
   * === bytes.length`, the one place `<=` and `<` part. `<=` enters, finds the
   * body missing and refuses the file; `<` walks off the end and hands back an
   * image built from a truncated container.
   * ⚠ The declared length MUST be non-zero — at zero the header needs no body,
   * both readings return the image, and the fixture proves nothing.
   */
  const headerOnly = png.slice(0, bodyEnd + 4) + be(5) + "tEXt";
  assert.equal(headerOnly.length, bodyEnd + 12, "the trailing header is not exactly eight bytes");
  assert.equal(
    readPng(headerOnly),
    null,
    "a trailing chunk header promising five bytes that are absent was accepted — the walk ran off the end",
  );
});
