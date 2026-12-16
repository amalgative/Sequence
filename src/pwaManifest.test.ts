import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    assert.equal(buf[i], sig[i], `${filePath} is not a valid PNG`);
  }
  const chunk = buf.subarray(12, 16).toString("ascii");
  assert.equal(chunk, "IHDR", `${filePath} missing IHDR chunk`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test("public/manifest.webmanifest has required PWA installability fields and icons", () => {
  const raw = readFileSync(join(ROOT, "public/manifest.webmanifest"), "utf8");
  const manifest = JSON.parse(raw) as {
    name?: string;
    short_name?: string;
    start_url?: string;
    display?: string;
    background_color?: string;
    theme_color?: string;
    icons?: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    file_handlers?: Array<{ action: string; accept: Record<string, string[]> }>;
  };

  assert.equal(manifest.name, "Amalgative Sequence");
  assert.equal(manifest.short_name, "Sequence");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.theme_color);
  assert.ok(manifest.background_color);

  const icon192 = manifest.icons?.find((i) => i.src === "/icon-192.png");
  const icon512 = manifest.icons?.find((i) => i.src === "/icon.png");
  assert.ok(icon192, "manifest lists /icon-192.png");
  assert.equal(icon192.sizes, "192x192");
  assert.ok(icon512, "manifest lists /icon.png");
  assert.equal(icon512.sizes, "512x512");

  const handlerExts = (manifest.file_handlers ?? []).flatMap((h) => Object.values(h.accept).flat());
  assert.ok(handlerExts.includes(".amsq"), "manifest declares .amsq file_handlers");

  assert.deepStrictEqual(readPngDimensions(join(ROOT, "public/icon-192.png")), { width: 192, height: 192 });
  assert.deepStrictEqual(readPngDimensions(join(ROOT, "public/icon.png")), { width: 512, height: 512 });
});

test("index.html links manifest, theme-color, and apple-touch-icon", () => {
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  assert.ok(html.includes('<link rel="manifest" href="/manifest.webmanifest"'), "index.html links manifest.webmanifest");
  assert.ok(html.includes('<meta name="theme-color"'), "index.html sets theme-color");
  assert.ok(html.includes('<link rel="apple-touch-icon" href="/icon-192.png"'), "index.html links apple-touch-icon");
});
