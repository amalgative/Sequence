import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module
import { FEED_FILE_PATTERN, assetUrl } from "../tools/releaseLayout.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = join(REPO, "tools", "publish.mjs");
const INPUTS = ["version.json", "package.json", "src-tauri/tauri.conf.json", "src/licensing/eula.ts", "LICENSE", "NOTICE"];

const PRODUCT = JSON.parse(readFileSync(join(REPO, "src-tauri", "tauri.conf.json"), "utf8")).productName;
const NUMBER = JSON.parse(readFileSync(join(REPO, "version.json"), "utf8")).version;
const V = JSON.parse(readFileSync(join(REPO, "version.json"), "utf8"));
const CANONICAL = V.channel === "release" ? V.version : `${V.version}-${V.channel}`;
const TAG = `v${CANONICAL}`;
const FEED_TAG = `updates-${V.channel}`;
const BASE = `https://github.com/amalgative/Sequence/releases/download/${TAG}`;

const LINUX = {
  [`appimage/${PRODUCT}_${NUMBER}_amd64.AppImage`]: "appimage",
  [`appimage/${PRODUCT}_${NUMBER}_amd64.AppImage.sig`]: "appimage-signature",
  [`deb/${PRODUCT}_${NUMBER}_amd64.deb`]: "deb",
  [`rpm/${PRODUCT}-${NUMBER}-1.x86_64.rpm`]: "rpm",
};
const windows = (exeDir: string, msiDir: string) => ({
  [`${exeDir}/${PRODUCT}_${NUMBER}_x64-setup.exe`]: "exe",
  [`${exeDir}/${PRODUCT}_${NUMBER}_x64-setup.exe.sig`]: "exe-signature",
  [`${msiDir}/${PRODUCT}_${NUMBER}_x64_en-US.msi`]: "msi",
  [`${msiDir}/${PRODUCT}_${NUMBER}_x64_en-US.msi.sig`]: "msi-signature",
});

function runDry(
  files: Record<string, string>,
  extraArgs: string[] = [],
  extraEnv: Record<string, string> = {},
  tree: (dir: string) => void = () => {},
) {
  const dir = mkdtempSync(join(REPO, "node_modules", ".publish-backend-"));
  try {
    for (const rel of INPUTS) {
      mkdirSync(join(dir, dirname(rel)), { recursive: true });
      cpSync(join(REPO, rel), join(dir, rel));
    }
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src", "version.ts"), `export const VERSION = {\n  builtOn: "2026-10-02",\n} as const;\n`);
    for (const [rel, body] of Object.entries(files)) {
      const p = join(dir, "src-tauri/target/release/bundle", rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, body);
    }
    tree(dir);
    const r = spawnSync("node", [TOOL, ...extraArgs], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, GITHUB_REPOSITORY: "", GITHUB_REF_TYPE: "", GITHUB_REF_NAME: "", AMED_BUNDLE_DIR: "", ...extraEnv },
    });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    const lines = out.split("\n").map((l) => l.trim());
    const puts = lines.filter((l) => l.startsWith("would PUT")).map((l) => l.split(/\s+/)[2]!);
    const feeds: Record<string, Record<string, { signature: string; url: string }>> = {};
    for (const l of lines.filter((x) => x.startsWith("manifest "))) {
      const [, key, ...json] = l.split(" ");
      feeds[key!] = JSON.parse(json.join(" "));
    }
    return { status: r.status, out, puts, feeds };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("⚠ CONTROL — a dry run succeeds against synthetic Linux + Windows bundles", () => {
  const r = runDry({ ...LINUX, ...windows("nsis", "msi") }, ["--dry-run"]);
  assert.equal(r.status, 0, r.out);
  assert.ok(r.puts.length > 0, "expected planned uploads");
});

test("⛔⛔ publish REFUSES a tree with no NOTICE, wrong LICENSE, or non-Apache eula.ts — and plans nothing", () => {
  const noNotice = runDry(LINUX, ["--dry-run"], {}, (dir) => rmSync(join(dir, "NOTICE")));
  assert.equal(noNotice.status, 1);
  assert.match(noNotice.out, /CANNOT PUBLISH — there is no NOTICE/);
  assert.deepEqual(noNotice.puts, []);

  const badLicense = runDry(LINUX, ["--dry-run"], {}, (dir) =>
    writeFileSync(join(dir, "LICENSE"), readFileSync(join(REPO, "LICENSE"), "utf8") + "\nExtra.\n"),
  );
  assert.equal(badLicense.status, 1);
  assert.match(badLicense.out, /CANNOT PUBLISH — LICENSE at the root is not the licence compiled into the app/);
  assert.deepEqual(badLicense.puts, []);

  const badEula = runDry(LINUX, ["--dry-run"], {}, (dir) => {
    const p = join(dir, "src/licensing/eula.ts");
    writeFileSync(p, readFileSync(p, "utf8").replace('spdx: "Apache-2.0",', 'spdx: "MIT",'));
  });
  assert.equal(badEula.status, 1);
  assert.match(badEula.out, /CANNOT PUBLISH — src\/licensing\/eula\.ts names "MIT", not Apache-2\.0/);
  assert.deepEqual(badEula.puts, []);
});

test("⛔⛔ the Windows feed carries all three keys in both directory walk orders", () => {
  for (const [label, exeDir, msiDir, exeFirst] of [
    ["msi first", "nsis", "msi", false],
    ["exe first", "a-nsis", "z-msi", true],
  ] as const) {
    const r = runDry({ ...LINUX, ...windows(exeDir, msiDir) }, ["--dry-run"]);
    assert.equal(r.status, 0, `${label}: ${r.out}`);
    const exeAt = r.puts.findIndex((k) => k.endsWith("x64-setup.exe"));
    const msiAt = r.puts.findIndex((k) => k.endsWith("en-US.msi"));
    assert.equal(exeAt < msiAt, exeFirst, label);

    const win = r.feeds[`${FEED_TAG}/windows-x86_64.json`];
    assert.ok(win, `missing Windows feed:\n${r.out}`);
    assert.deepEqual(Object.keys(win!).sort(), ["windows-x86_64", "windows-x86_64-msi", "windows-x86_64-nsis"]);
    const exe = `${BASE}/Amalgative-Sequence_${NUMBER}_x64-setup.exe`;
    const msi = `${BASE}/Amalgative-Sequence_${NUMBER}_x64_en-US.msi`;
    assert.deepEqual(win!["windows-x86_64"], { signature: "exe-signature", url: exe });
    assert.deepEqual(win!["windows-x86_64-nsis"], { signature: "exe-signature", url: exe });
    assert.deepEqual(win!["windows-x86_64-msi"], { signature: "msi-signature", url: msi });
  }
});

test("⛔ an AppImage is uploaded under a version-less name, and feeds match FEED_FILE_PATTERN", () => {
  const r = runDry({ ...LINUX, ...windows("nsis", "msi") }, ["--dry-run"]);
  assert.equal(r.status, 0, r.out);
  const appimage = `${TAG}/Amalgative-Sequence_amd64.AppImage`;
  assert.ok(r.puts.includes(appimage));
  assert.ok(r.puts.includes(`${appimage}.sig`));
  assert.deepEqual(r.puts.filter((k) => /\.AppImage/.test(k)), [appimage, `${appimage}.sig`]);
  assert.equal(r.feeds[`${FEED_TAG}/linux-x86_64.json`]!["linux-x86_64"]!.url, assetUrl(TAG, "Amalgative-Sequence_amd64.AppImage"));

  for (const key of Object.keys(r.feeds)) {
    assert.equal(new RegExp(FEED_FILE_PATTERN).test(key.split("/").pop()!), true, key);
  }
});

test("⛔ native Tauri 2 bare .app.tar.gz infers arch from companion .dmg and honours AMED_BUNDLE_DIR", () => {
  const r = runDry({
    [`dmg/${PRODUCT}_${NUMBER}_aarch64.dmg`]: "dmg",
    [`macos/${PRODUCT}.app.tar.gz`]: "mac-updater",
    [`macos/${PRODUCT}.app.tar.gz.sig`]: "mac-sig",
  }, ["--dry-run"]);
  assert.equal(r.status, 0, r.out);
  assert.ok(r.puts.includes(`${TAG}/Amalgative-Sequence_${NUMBER}_aarch64.dmg`));
  assert.ok(r.puts.includes(`${TAG}/Amalgative-Sequence_aarch64.app.tar.gz`));
  assert.ok(r.puts.includes(`${TAG}/Amalgative-Sequence_aarch64.app.tar.gz.sig`));
  assert.deepEqual(r.feeds[`${FEED_TAG}/darwin-aarch64.json`]?.["darwin-aarch64"], {
    signature: "mac-sig",
    url: `${BASE}/Amalgative-Sequence_aarch64.app.tar.gz`,
  });

  // AMED_BUNDLE_DIR override
  const dir = mkdtempSync(join(REPO, "node_modules", ".publish-amed-"));
  try {
    for (const rel of INPUTS) {
      mkdirSync(join(dir, dirname(rel)), { recursive: true });
      cpSync(join(REPO, rel), join(dir, rel));
    }
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src", "version.ts"), `export const VERSION = {\n  builtOn: "2026-10-02",\n} as const;\n`);
    const stage = join(dir, "staged-mac");
    mkdirSync(join(stage, "dmg"), { recursive: true });
    mkdirSync(join(stage, "macos"), { recursive: true });
    writeFileSync(join(stage, `dmg/${PRODUCT}_${NUMBER}_aarch64.dmg`), "dmg");
    writeFileSync(join(stage, `macos/${PRODUCT}.app.tar.gz`), "mac-updater");
    writeFileSync(join(stage, `macos/${PRODUCT}.app.tar.gz.sig`), "mac-sig");
    const res = spawnSync("node", [TOOL, "--dry-run"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, AMED_BUNDLE_DIR: stage },
    });
    assert.equal(res.status, 0, `${res.stdout}${res.stderr}`);
    assert.match(res.stdout, new RegExp(`${TAG}/Amalgative-Sequence_aarch64\\.app\\.tar\\.gz`));
    assert.match(res.stdout, new RegExp(`manifest ${FEED_TAG}/darwin-aarch64\\.json`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("⛔ leftover stale version, clash, unsafe name, and retired/unknown args are refused", () => {
  const stale = runDry({ ...LINUX, [`appimage/zz ${PRODUCT}_0.1.0_amd64.AppImage`]: "stale" }, ["--dry-run"]);
  assert.notEqual(stale.status, 0);
  assert.match(stale.out, /are not version/);
  assert.deepEqual(stale.puts, []);

  const clashAsset = runDry({
    ...LINUX,
    "appimage/Amalgative-Sequence_amd64.AppImage": "copy",
    "appimage/Amalgative-Sequence_amd64.AppImage.sig": "sig",
  }, ["--dry-run"]);
  assert.notEqual(clashAsset.status, 0);
  assert.match(clashAsset.out, /written by more than one artefact/);
  assert.deepEqual(clashAsset.puts, []);

  const clashKey = runDry({
    ...LINUX,
    [`appimage/${PRODUCT}_${NUMBER}_amd64.AppImage.tar.gz`]: "t1",
    [`appimage/${PRODUCT}_${NUMBER}_amd64.AppImage.tar.gz.sig`]: "t1-sig",
  }, ["--dry-run"]);
  assert.notEqual(clashKey.status, 0);
  assert.match(clashKey.out, /linux-x86_64\.json key "linux-x86_64"/);
  assert.deepEqual(clashKey.puts, []);

  const unsafe = runDry({ ...LINUX, [`deb/${PRODUCT}_${NUMBER}_amd64 (copy).deb`]: "dup" }, ["--dry-run"]);
  assert.notEqual(unsafe.status, 0);
  assert.match(unsafe.out, /would be changed by GitHub on upload/);
  assert.deepEqual(unsafe.puts, []);

  for (const args of [["--dry-rn"], ["--add-platform", "macos"], ["--drop-platform", "macos"], ["--pointer-only"], ["--finish-uploaded"]]) {
    const bad = runDry(LINUX, args);
    assert.notEqual(bad.status, 0, args.join(" "));
    assert.match(bad.out, /unknown argument/);
    assert.deepEqual(bad.puts, []);
  }
});
