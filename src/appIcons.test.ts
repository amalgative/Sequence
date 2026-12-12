import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";
// @ts-expect-error — untyped tool module, imported so the SAME rule the generator applies is the one checked
import { markFor, icnsPixels, SMALL_MARK_MAX_PX } from "../tools/generate-icons.mjs";

/**
 * SEQUENCE'S ICON: THE FULL "AS" MARK AT EVERY SIZE, THE WEB FAVICON TOO.
 *
 * ⛔⛔ Decided 2026-10-01, REVERSING the 2026-09-23 rule (the small "A" at 32 px and below):
 * the Linux icon was wrong — it showed a plain green A — and should be the AS monogram.
 * Shown the monogram and the small A side by side at 16/24/32 px, the choice was the monogram
 * everywhere, favicon included. `tools/generate-icons.mjs` keeps its two-mark machinery with
 * `SMALL_MARK_MAX_PX = 0`, so it still diffs to Draft's by one line.
 *
 * The history below is the 09-23 rule's, kept because the lesson in it still applies.
 *
 * ## ⛔⛔ THIS FILE PINNED THE OPPOSITE RULE FOR ONE DAY, AND THAT IS WHY IT EXISTS
 *
 * Its first version, written the same morning, asserted that EVERY size carries
 * the full mark. It read the small "A" at 16/24/32 px as a stale leftover, called
 * the set "mixed", regenerated every size from the full mark, and pinned that.
 * **The small frames were the design.** The shipped set already followed the rule
 * everywhere but one file (`Square44x44Logo.png` held the small A at 44 px), and
 * `public/favicon.svg` was already byte-identical to the official small mark.
 *
 * ⚠ The error was reading a pattern as a defect without asking whether the pattern
 * was drawn on purpose. The brand README answered it in one paragraph. The Draft
 * session's report of the ruling arrived first; it was verified against the README
 * and the source files before anything was changed back.
 *
 * ▶ What is pinned here is the SHIPPED PIXELS, per image — every loose PNG, every
 * `.ico` frame, every PNG chunk in the `.icns` — against the generator's own
 * `markFor`, so the rule has one definition. Draft pins the rule and the sources;
 * this adds the output, because a partial or hand-patched regeneration leaves every
 * file present, correctly named and the right size.
 */

const here = dirname(fileURLToPath(import.meta.url));
const ICONS = join(here, "..", "src-tauri", "icons");
const SOURCE = join(ICONS, "source");
const FAVICON = join(here, "..", "public", "favicon.svg");
const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Decode an 8-bit RGBA, non-interlaced PNG — the only kind `tauri icon` writes.
 *
 * ⚠ Deliberately NOT general. It REFUSES anything else rather than guessing, so a
 * future generator writing a different format fails here loudly instead of this
 * test reading garbage and passing on it.
 */
function decodeRgba(label: string, bytes: Uint8Array): { w: number; h: number; px: Uint8Array } {
  const buf = Buffer.from(bytes);
  assert.ok(buf.subarray(0, 8).equals(PNG_SIG), `${label} is not a PNG`);
  let off = 8;
  let w = 0, h = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      assert.equal(data[8], 8, `${label}: bit depth ${data[8]}, this decoder reads 8 only`);
      assert.equal(data[9], 6, `${label}: colour type ${data[9]}, this decoder reads RGBA (6) only`);
      assert.equal(data[12], 0, `${label}: interlaced, this decoder reads non-interlaced only`);
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * 4;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const left = x >= 4 ? px[y * stride + x - 4] : 0;
      const up = y > 0 ? px[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= 4 ? px[(y - 1) * stride + x - 4] : 0;
      let out: number;
      if (f === 0) out = v;
      else if (f === 1) out = v + left;
      else if (f === 2) out = v + up;
      else if (f === 3) out = v + ((left + up) >> 1);
      else if (f === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        out = v + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
      } else throw new Error(`${label}: unknown PNG filter ${f} on row ${y}`);
      px[y * stride + x] = out & 0xff;
    }
  }
  return { w, h, px };
}

/**
 * Which mark the pixels depict.
 *
 * The full mark's A is WHITE; the small mark is a green A with no white at all.
 * So white decides it, and green is required either way (both marks are this
 * product's colour) so a blank or wrongly-coloured image is neither.
 */
function depicted(label: string, bytes: Uint8Array): "full" | "small" | "neither" {
  const { w, h, px } = decodeRgba(label, bytes);
  let white = 0, green = 0;
  for (let i = 0; i < w * h; i++) {
    const [r, g, b, a] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2], px[i * 4 + 3]];
    if (a < 128) continue;
    if (r > 180 && g > 180 && b > 180) white++;
    else if (g > 150 && r < 120) green++;
  }
  const n = w * h;
  return green / n <= 0.02 ? "neither" : white / n > 0.02 ? "full" : "small";
}

/** Every image the app ships, with its pixel size and its bytes. */
function everyImage(): { label: string; px: number; bytes: Buffer }[] {
  const out: { label: string; px: number; bytes: Buffer }[] = [];
  for (const f of readdirSync(ICONS).filter((f) => f.endsWith(".png"))) {
    const bytes = readFileSync(join(ICONS, f));
    out.push({ label: f, px: bytes.readUInt32BE(16), bytes });
  }
  const ico = readFileSync(join(ICONS, "icon.ico"));
  for (let i = 0; i < ico.readUInt16LE(4); i++) {
    const o = 6 + i * 16;
    const px = ico[o] || 256; // ⚠ 0 in the directory means 256
    const data = ico.subarray(ico.readUInt32LE(o + 12), ico.readUInt32LE(o + 12) + ico.readUInt32LE(o + 8));
    /*
     * ⚠ PNG frames only, and REFUSED otherwise rather than skipped — a skipped frame
     * is an image this test says nothing about while passing. `tauri-cli` 2.11 writes
     * PNG frames. ⚠⚠ The `0.6.1` `.ico` that built and ran on Windows was ALL BMP; if a
     * future generator returns to BMP, this needs a DIB decoder, not a looser check.
     */
    assert.ok(
      data.subarray(0, 8).equals(PNG_SIG),
      `icon.ico's ${px}px frame is not a PNG — this decoder reads PNG frames only; add a DIB decoder rather than skipping it`,
    );
    out.push({ label: `icon.ico@${px}`, px, bytes: data });
  }
  const icns = readFileSync(join(ICONS, "icon.icns"));
  for (let o = 8; o < icns.length; ) {
    const type = icns.toString("latin1", o, o + 4);
    const len = icns.readUInt32BE(o + 4);
    const data = icns.subarray(o + 8, o + len);
    // ⚠ The legacy is32/il32 chunks are Apple's own RLE format for pre-2012 macOS
    // and are NOT decoded — the one part of the set this test cannot see.
    if (data.subarray(0, 8).equals(PNG_SIG)) out.push({ label: `icon.icns ${type}`, px: data.readUInt32BE(16), bytes: data });
    o += len;
  }
  return out;
}

test("⛔⛔ EVERY SHIPPED IMAGE CARRIES THE MARK ITS PIXEL SIZE CALLS FOR", () => {
  const images = everyImage();
  assert.ok(images.length >= 25, `the control: the whole set is being read (${images.length} images)`);
  // ⚠ The control on the RULE: the smallest sizes are in the set and are asked for the FULL
  // mark — the sizes the 09-23 rule gave the small A, and the ones a stale set would still hold.
  for (const px of [16, 32]) assert.ok(images.some((i) => i.px === px), `no ${px} px image in the set`);
  assert.deepEqual([...new Set(images.map((i) => markFor(i.px)))], ["full"], "every size is asked for the full mark");

  const wrong = images
    .map((i) => ({ ...i, got: depicted(i.label, i.bytes), want: markFor(i.px) }))
    .filter((i) => i.got !== i.want)
    .map((i) => `${i.label} (${i.px}px): wants the ${i.want} mark, depicts ${i.got}`);
  assert.deepEqual(wrong, [], "⛔ regenerate with `node tools/generate-icons.mjs` rather than patching a size by hand");
});

test("⚠ the check tells the two marks apart — and rejects each where the other belongs", () => {
  /*
   * ⚠⚠ THE CONTROL. A check that passed every image would pass the test above. So
   * each mark is built as a tiny image in its own colours and must be read as itself,
   * and the full mark must be REJECTED where the small one belongs — which is exactly
   * the mistake this file's first version made. Built in memory: nothing touches disk.
   */
  const png = (pixel: (x: number) => number[]) => {
    const w = 8, h = 8, rows: number[] = [];
    for (let y = 0; y < h; y++) { rows.push(0); for (let x = 0; x < w; x++) rows.push(...pixel(x)); }
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
      return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
    return Buffer.concat([PNG_SIG, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", Buffer.alloc(0))]);
  };
  const GREEN = [34, 197, 94, 255], WHITE = [255, 255, 255, 255], BLACK = [0, 0, 0, 255];
  const small = png((x) => (x > 2 && x < 6 ? GREEN : BLACK));
  const full = png((x) => (x < 3 ? WHITE : x < 6 ? GREEN : BLACK));
  const blank = png(() => BLACK);

  assert.equal(depicted("small", small), "small", "a green A with no white is the small mark");
  assert.equal(depicted("full", full), "full", "a white A beside green is the full mark");
  assert.equal(depicted("blank", blank), "neither", "a blank tile is neither");
  // ⛔ The small A is now wrong EVERYWHERE — rejected at the smallest size and the largest.
  assert.notEqual(depicted("small", small), markFor(16), "⛔ the small A must be rejected at 16px");
  assert.notEqual(depicted("small", small), markFor(256), "⛔ and at 256px");
});

test("⛔⛔ the rule: the full mark at EVERY size (decided 2026-10-01)", () => {
  assert.equal(SMALL_MARK_MAX_PX, 0);
  for (const px of [1, 16, 24, 30, 32, 33, 44, 48, 64, 128, 256, 1024]) assert.equal(markFor(px), "full", `${px} px`);
  // The .icns chunks the 09-23 rule gave the small mark — is32 (16), il32 (32), ic11 (32 px @2x).
  for (const t of ["is32", "il32", "ic11", "ic12"]) assert.equal(markFor(icnsPixels(t)), "full", t);
  assert.equal(icnsPixels("TOC "), null, "a chunk that is not an image has no size");
});

test("⛔⛔ THE LINUX WINDOW ICON IS THE FULL MARK — the dock draws it at 48–64 px", () => {
  /*
   * Decided 2026-10-01: the Linux icon was wrong — a plain green A — and should be the AS
   * monogram. On Linux `tauri-codegen` (2.6.3, `context.rs` `default_window_icon`) embeds the
   * FIRST `.png` in `bundle.icon` as the window's only icon — and that was `32x32.png`, the small
   * A, which is right AT 32 px and wrong where it is drawn: an AppImage has no installed
   * `.desktop`, so the dock and alt-tab scale up `_NET_WM_ICON`. Measured on the published 0.6.3:
   * one 32×32 icon, the green A. Windows takes the `.ico` (every size) and macOS the `.icns`.
   */
  const conf = JSON.parse(readFileSync(join(here, "..", "src-tauri", "tauri.conf.json"), "utf8"));
  const list: string[] = conf.bundle.icon;
  const first = list.find((i) => i.endsWith(".png"));
  assert.ok(first, "bundle.icon names no .png — tauri-codegen would fall back to icons/icon.png");
  const bytes = readFileSync(join(here, "..", "src-tauri", first));
  const px = bytes.readUInt32BE(16);
  // ⚠ LARGE, not merely the right mark: a 32 px window icon scaled up to a 64 px dock is a blur.
  assert.ok(px >= 128, `the Linux window icon is ${first} at ${px} px — the dock would scale it up`);
  assert.equal(depicted(first, bytes), "full", `${first} must depict the full AS mark`);
  // ⚠ Not every size: ~256 px is enough for a HiDPI dock, and the raw RGBA is compiled into the binary.
  assert.ok(px <= 256, `${first} is ${px} px — its RGBA (${px * px * 4} bytes) is embedded in the executable`);
  // CONTROL: 32x32.png is still SHIPPED (the hicolor 32x32 slot) — moved down the list, not dropped.
  assert.ok(list.includes("icons/32x32.png"), "icons/32x32.png left the bundle");
});

test("⛔ THE WEB FAVICON IS THE FULL MARK — decided 2026-10-01, the favicon included", () => {
  /*
   * ⚠⚠ It was the small mark from 2026-09-23 (the brand README's "four grey smudges" at
   * 16 px) until the monogram was chosen at every size, having seen it at 16/24/32 px.
   */
  assert.deepEqual(
    readFileSync(FAVICON),
    readFileSync(join(SOURCE, "amalgative-sequence.svg")),
    "⛔ public/favicon.svg must be the full mark, byte for byte",
  );
});

test("⛔⛔ the README's recorded hashes are the source files' actual hashes", () => {
  // ⚠ A copy can fall behind, and the README is what says where it came from.
  const readme = readFileSync(join(SOURCE, "README.md"), "utf8");
  for (const f of ["amalgative-sequence.svg", "amalgative-sequence-small.svg"]) {
    const bytes = readFileSync(join(SOURCE, f));
    assert.match(bytes.toString("utf8"), /viewBox="0 0 100 100"/, `${f} is square, so rasterising crops nothing`);
    const actual = createHash("sha256").update(bytes).digest("hex");
    assert.ok(readme.includes(actual), `${f}'s hash in README.md is stale`);
  }
});
