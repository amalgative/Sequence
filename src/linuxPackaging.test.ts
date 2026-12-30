import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PKG_DIR = join(REPO, "packaging");

test("packaging manifests and desktop metadata exist and carry Amalgative-only attribution", () => {
  const required = [
    "amalgative-sequence.desktop",
    "com.amalgative.sequence.metainfo.xml",
    "com.amalgative.sequence.yml",
    "build-flatpak.sh",
    "build-arch.sh",
    "PKGBUILD",
  ];
  for (const name of required) {
    const p = join(PKG_DIR, name);
    assert.ok(existsSync(p), `missing packaging/${name}`);
    const body = readFileSync(p, "utf8");
    assert.ok(body.includes("amalgative-sequence") || body.includes("com.amalgative.sequence"), `${name} should reference Sequence`);
    assert.ok(!/lm-mail|amalgative-mail/i.test(body), `${name} contains stale Mail attribution`);
  }

  assert.ok(existsSync(join(REPO, "src-tauri/icons/128x128@2x.png")), "256x256 icon required by build-flatpak.sh and build-arch.sh");
  const flatpakYml = readFileSync(join(PKG_DIR, "com.amalgative.sequence.yml"), "utf8");
  assert.match(flatpakYml, /app-id:\s*com\.amalgative\.sequence/);
  assert.match(flatpakYml, /command:\s*amalgative-sequence/);
  assert.match(flatpakYml, /strip:\s*false/);
  assert.match(flatpakYml, /no-debuginfo:\s*true/);
});

test("packaging/build-arch.sh builds valid x86_64 and aarch64 .pkg.tar.zst packages from an AppImage", (t) => {
  const hasZstd = spawnSync("which", ["zstd"], { encoding: "utf8" }).status === 0;
  if (!hasZstd) {
    t.skip("zstd binary not available on host");
    return;
  }

  const work = mkdtempSync(join(REPO, "node_modules", ".arch-pkg-test-"));
  try {
    const fakeAppImage = join(work, "mock-bundle.AppImage");
    writeFileSync(
      fakeAppImage,
      [
        "#!/usr/bin/env bash",
        "set -e",
        'if [ "${1:-}" = "--appimage-extract" ]; then',
        "  mkdir -p squashfs-root/usr/bin",
        "  printf '#!/bin/sh\\nexit 0\\n' > squashfs-root/AppRun",
        "  printf '#!/bin/sh\\nexit 0\\n' > squashfs-root/usr/bin/amalgative-sequence",
        "  chmod +x squashfs-root/AppRun squashfs-root/usr/bin/amalgative-sequence",
        "fi",
      ].join("\n"),
    );
    chmodSync(fakeAppImage, 0o755);

    for (const arch of ["x86_64", "aarch64"] as const) {
      const outDir = join(work, `out-${arch}`);
      const outDirArg = arch === "x86_64" ? relative(REPO, outDir) : outDir;
      const res = spawnSync("bash", [join(PKG_DIR, "build-arch.sh"), fakeAppImage, "0.9.45", arch, outDirArg], {
        cwd: REPO,
        encoding: "utf8",
      });
      assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
      const pkgFile = ["amalgative", "sequence", "0.9.45", "1", `${arch}.pkg.tar.zst`].join("-");
      const pkgPath = join(outDir, pkgFile);
      assert.ok(existsSync(pkgPath), `missing ${pkgPath}`);

      const list = spawnSync("tar", ["--zstd", "-tf", pkgPath], { encoding: "utf8" });
      assert.equal(list.status, 0, list.stderr);
      const entries = list.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
      for (const expected of [
        ".PKGINFO",
        "opt/amalgative-sequence/AppRun",
        "usr/bin/amalgative-sequence",
        "usr/share/applications/amalgative-sequence.desktop",
        "usr/share/icons/hicolor/256x256/apps/amalgative-sequence.png",
        "usr/share/metainfo/com.amalgative.sequence.metainfo.xml",
      ]) {
        assert.ok(entries.includes(expected), `${arch} package missing ${expected}`);
      }

      const pkginfo = spawnSync("tar", ["--zstd", "-xOf", pkgPath, ".PKGINFO"], { encoding: "utf8" });
      assert.equal(pkginfo.status, 0, pkginfo.stderr);
      assert.match(pkginfo.stdout, /^pkgname = amalgative-sequence$/m);
      assert.match(pkginfo.stdout, new RegExp(`^arch = ${arch}$`, "m"));
      assert.match(pkginfo.stdout, /^packager = Amalgative <support@amalgative\.com>$/m);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
