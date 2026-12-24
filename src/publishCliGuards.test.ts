import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const PUBLISH_SCRIPT = join(REPO, "tools", "publish.mjs");
const SCRATCH_ROOT = join(REPO, "node_modules");

function makePublishFixture(): { root: string; bundleDir: string; versionJson: string; productName: string } {
  const root = mkdtempSync(join(SCRATCH_ROOT, "seq-publish-guard-"));
  const bundleDir = join(root, "src-tauri", "target", "release", "bundle");
  mkdirSync(join(root, "src", "licensing"), { recursive: true });
  mkdirSync(join(root, "src-tauri"), { recursive: true });
  mkdirSync(bundleDir, { recursive: true });

  cpSync(join(REPO, "version.json"), join(root, "version.json"));
  cpSync(join(REPO, "src-tauri", "tauri.conf.json"), join(root, "src-tauri", "tauri.conf.json"));
  cpSync(join(REPO, "src", "licensing", "eula.ts"), join(root, "src", "licensing", "eula.ts"));
  cpSync(join(REPO, "LICENSE"), join(root, "LICENSE"));
  cpSync(join(REPO, "NOTICE"), join(root, "NOTICE"));
  const conf = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8")) as { productName: string };
  return { root, bundleDir, versionJson: join(root, "version.json"), productName: conf.productName };
}

describe("tools/publish.mjs bundle safety guards", () => {
  it("refuses a partial Linux bundle missing .AppImage and names it as the only updatable format", () => {
    const fx = makePublishFixture();
    try {
      const ver = JSON.parse(readFileSync(fx.versionJson, "utf8")).version as string;
      const deb = join(fx.bundleDir, `${fx.productName}_${ver}_amd64.deb`);
      const rpm = join(fx.bundleDir, `${fx.productName}-${ver}-1.x86_64.rpm`);
      writeFileSync(deb, "deb");
      writeFileSync(rpm, "rpm");

      // Keep artifacts newer than version.json
      const future = new Date(Date.now() + 60_000);
      utimesSync(deb, future, future);
      utimesSync(rpm, future, future);

      const res = spawnSync("node", [PUBLISH_SCRIPT, "--dry-run"], {
        cwd: fx.root,
        encoding: "utf8",
        env: { ...process.env, AMED_BUNDLE_DIR: "" },
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /\.AppImage   <- the only UPDATABLE format/);
      assert.match(res.stderr, /rm -rf src-tauri\/target\/release\/bundle && npm run tauri build/);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });

  it("refuses artifacts whose mtime predates version.json", () => {
    const fx = makePublishFixture();
    try {
      const version = JSON.parse(readFileSync(fx.versionJson, "utf8")).version as string;
      const appImage = join(fx.bundleDir, `${fx.productName}_${version}_amd64.AppImage`);
      const deb = join(fx.bundleDir, `${fx.productName}_${version}_amd64.deb`);
      const rpm = join(fx.bundleDir, `${fx.productName}-${version}-1.x86_64.rpm`);
      writeFileSync(appImage, "appimage");
      writeFileSync(deb, "deb");
      writeFileSync(rpm, "rpm");

      const past = new Date(Date.now() - 3600_000);
      utimesSync(appImage, past, past);
      utimesSync(deb, past, past);
      utimesSync(rpm, past, past);

      const res = spawnSync("node", [PUBLISH_SCRIPT, "--dry-run"], {
        cwd: fx.root,
        encoding: "utf8",
        env: { ...process.env, AMED_BUNDLE_DIR: "" },
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /were built BEFORE/);
      assert.match(res.stderr, /rm -rf src-tauri\/target\/release\/bundle && npm run tauri build/);
    } finally {
      rmSync(fx.root, { recursive: true, force: true });
    }
  });
});
