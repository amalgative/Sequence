import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(REPO, "tools", "publish.mjs");
const INPUTS = ["version.json", "package.json", "src-tauri/tauri.conf.json", "src/licensing/eula.ts", "LICENSE", "NOTICE"];
const V = JSON.parse(readFileSync(join(REPO, "version.json"), "utf8"));
const NUM = V.version as string;
const P = "Amalgative Sequence";

function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

test("⛔⛔ publish.mjs: every refusal is written before the first upload", () => {
  const src = code(readFileSync(SCRIPT, "utf8"));
  const firstPut = src.indexOf("await put(");
  const before = src.slice(0, firstPut);
  const after = src.slice(firstPut);

  assert.ok(firstPut > 0, "no `await put(` call found");
  assert.match(before, /async function put\(/);
  assert.match(after.trimStart(), /^await put\(key, readFileSync\(file\)/);
  const refusals = before.match(/process\.exit\(1\)/g) ?? [];
  assert.ok(refusals.length >= 14, `expected >= 14 refusals above upload, got ${refusals.length}`);
  assert.match(before, /await exists\(u\.key\)/);

  const late = [...after.matchAll(/process\.exit\(1\)|\brefuse\(|console\.error\(/g)].map((m) => m[0]);
  assert.deepEqual(late, [], `refusal found after first upload: ${late.join(", ")}`);
});

function drive(files: Record<string, string>, withVersionTs = true) {
  const root = mkdtempSync(join(REPO, "node_modules", ".publish-ordering-"));
  try {
    for (const rel of INPUTS) {
      mkdirSync(join(root, dirname(rel)), { recursive: true });
      cpSync(join(REPO, rel), join(root, rel));
    }
    if (withVersionTs) {
      mkdirSync(join(root, "src"), { recursive: true });
      writeFileSync(join(root, "src", "version.ts"), `export const VERSION = {\n  builtOn: "2026-10-02",\n} as const;\n`);
    }
    for (const [rel, body] of Object.entries(files)) {
      const p = join(root, "src-tauri/target/release/bundle", rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, body);
    }
    const r = spawnSync(process.execPath, [SCRIPT, "--dry-run"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, GITHUB_REPOSITORY: "", GITHUB_REF_TYPE: "", GITHUB_REF_NAME: "", AMED_BUNDLE_DIR: "" },
    });
    return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const LINUX = {
  [`appimage/${P}_${NUM}_amd64.AppImage`]: "a",
  [`appimage/${P}_${NUM}_amd64.AppImage.sig`]: "stand-in",
  [`deb/${P}_${NUM}_amd64.deb`]: "b",
  [`rpm/${P}-${NUM}-1.x86_64.rpm`]: "c",
};

test("⛔ missing builtOn and signed non-updatable artefact refuse before any upload", () => {
  const noBuilt = drive(LINUX, false);
  assert.notEqual(noBuilt.code, 0);
  assert.ok(noBuilt.out.includes("cannot read builtOn"));
  assert.ok(!noBuilt.out.includes("would PUT"));

  const badSig = drive({ ...LINUX, [`deb/${P}_${NUM}_amd64.deb.sig`]: "signed, not updatable" });
  assert.notEqual(badSig.code, 0);
  assert.ok(badSig.out.includes("SIGNED but are not update targets"));
  assert.ok(!badSig.out.includes("would PUT"));

  const control = drive(LINUX);
  assert.equal(control.code, 0, control.out);
  assert.ok(control.out.includes("would PUT"));
});
