import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module
import { assetUrl } from "../tools/releaseLayout.mjs";
// @ts-expect-error — untyped tool module
import { feedsFor } from "../tools/releasePlan.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(REPO, "tools", "publish.mjs");
const B = "src-tauri/target/release/bundle";
const P = "Amalgative Sequence";
const TARGET_REPO = "amalgative/Sequence";
const INPUTS = ["version.json", "package.json", "src-tauri/tauri.conf.json", "src/licensing/eula.ts", "LICENSE", "NOTICE"];

const V = JSON.parse(readFileSync(join(REPO, "version.json"), "utf8"));
const NUM = V.version as string;
const CANON = V.channel === "release" ? NUM : `${NUM}-${V.channel}`;
const TAG = `v${CANON}`;
const FEEDS: string[] = feedsFor(V.channel);
const FEED_TAGS = FEEDS.map((f) => `updates-${f}`);

const LINUX: Record<string, string> = {
  [`appimage/${P}_${NUM}_amd64.AppImage`]: "appimage",
  [`appimage/${P}_${NUM}_amd64.AppImage.sig`]: "appimage-signature",
  [`deb/${P}_${NUM}_amd64.deb`]: "deb",
  [`rpm/${P}-${NUM}-1.x86_64.rpm`]: "rpm",
};

const FAKE_GH = String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const file = process.env.FAKE_GH_STATE;
const st = JSON.parse(fs.readFileSync(file, "utf8"));
const a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(a) + "\n");
const save = () => fs.writeFileSync(file, JSON.stringify(st));
const repoOk = (i) => a[a.indexOf("--repo", i) + 1] === "amalgative/Sequence";
if (a[0] === "api") {
  const tag = a[1].split("/git/ref/tags/")[1];
  if (st.tags.includes(tag)) { process.stdout.write("0123abcd\n"); process.exit(0); }
  process.stderr.write("gh: Not Found (HTTP 404)\n"); process.exit(1);
}
if (a[0] === "release" && !repoOk(0)) { process.stderr.write("wrong --repo\n"); process.exit(8); }
if (a[0] === "release" && a[1] === "view") {
  if (st.viewError) { process.stderr.write(st.viewError + "\n"); process.exit(1); }
  const r = st.releases[a[2]];
  if (!r) { process.stderr.write("release not found\n"); process.exit(1); }
  process.stdout.write(r.assets.map((x) => x + "\n").join("")); process.exit(0);
}
if (a[0] === "release" && a[1] === "create") {
  if (st.raceCreate) { st.releases[a[2]] = { assets: [], flags: ["by another job"] }; save(); process.stderr.write("a release with the same tag name already exists\n"); process.exit(1); }
  st.releases[a[2]] = { assets: [], flags: a.filter((x) => x.startsWith("--")) }; save(); process.exit(0);
}
if (a[0] === "release" && a[1] === "upload") {
  const r = st.releases[a[2]];
  const name = path.basename(a[3]);
  if (!r) { process.stderr.write("release not found\n"); process.exit(1); }
  if (r.assets.includes(name) && !a.includes("--clobber")) { process.stderr.write("asset under the same name already exists\n"); process.exit(1); }
  if (!r.assets.includes(name)) r.assets.push(name);
  st.bodies[a[2] + "/" + name] = fs.readFileSync(a[3], "utf8"); save(); process.exit(0);
}
process.stderr.write("fake gh: unexpected " + a.join(" ") + "\n"); process.exit(9);
`;

interface State {
  tags: string[];
  releases: Record<string, { assets: string[]; flags?: string[] }>;
  bodies: Record<string, string>;
  viewError?: string;
  raceCreate?: boolean;
}

function withFakeGh(
  files: Record<string, string>,
  state: Partial<State>,
  fn: (run: (args?: string[], env?: Record<string, string>) => { code: number; out: string; calls: string[][]; state: State }, root: string) => void,
) {
  const root = mkdtempSync(join(REPO, "node_modules", ".publish-github-"));
  try {
    for (const rel of INPUTS) {
      mkdirSync(join(root, dirname(rel)), { recursive: true });
      cpSync(join(REPO, rel), join(root, rel));
    }
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "version.ts"), `export const VERSION = {\n  builtOn: "2026-10-02",\n} as const;\n`);
    for (const [rel, body] of Object.entries(files)) {
      const p = join(root, B, rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, body);
    }
    const bin = join(root, ".fake-bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "package.json"), JSON.stringify({ type: "commonjs" }));
    writeFileSync(join(bin, "gh"), FAKE_GH);
    chmodSync(join(bin, "gh"), 0o755);
    const full: State = { tags: [TAG], releases: {}, bodies: {}, ...state };
    writeFileSync(join(root, ".fake-gh.json"), JSON.stringify(full));

    const run = (args: string[] = [], env: Record<string, string> = {}) => {
      const log = join(root, ".fake-gh.log");
      writeFileSync(log, "");
      const r = spawnSync(process.execPath, [SCRIPT, ...args], {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}:${dirname(process.execPath)}`,
          FAKE_GH_STATE: join(root, ".fake-gh.json"),
          FAKE_GH_LOG: log,
          GITHUB_REPOSITORY: "",
          GITHUB_REF_TYPE: "",
          GITHUB_REF_NAME: "",
          GITHUB_SHA: "",
          AMED_BUNDLE_DIR: "",
          ...env,
        },
      });
      const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]);
      const st = JSON.parse(readFileSync(join(root, ".fake-gh.json"), "utf8")) as State;
      return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}`, calls, state: st };
    };
    fn(run, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const writes = (calls: string[][]) => calls.filter((c) => c[0] === "release" && (c[1] === "upload" || c[1] === "create"));

test("⚠ stand-in gh: dry run never calls gh, real run does", () => {
  withFakeGh(LINUX, {}, (run) => {
    const dry = run(["--dry-run"]);
    assert.equal(dry.code, 0, dry.out);
    assert.deepEqual(dry.calls, []);
    const real = run();
    assert.equal(real.code, 0, real.out);
    assert.ok(real.calls.length > 5);
  });
});

test("⛔⛔ real publish end-to-end: version release, immutable assets, clobbered feed last", () => {
  withFakeGh(LINUX, {}, (run) => {
    const { code, out, calls, state } = run();
    assert.equal(code, 0, out);

    const create = calls.find((c) => c[1] === "create" && c[2] === TAG)!;
    assert.ok(create, out);
    for (const flag of ["--verify-tag", "--repo", TARGET_REPO]) {
      assert.ok(create.includes(flag), `missing ${flag}`);
    }
    if (V.channel === "release") {
      assert.ok(!create.includes("--prerelease"), "release build must not be prerelease");
      assert.ok(!create.includes("--latest=false"), "release build must not pass --latest=false");
    } else {
      assert.ok(create.includes("--prerelease"), "missing --prerelease");
      assert.ok(create.includes("--latest=false"), "missing --latest=false");
    }
    for (const ft of FEED_TAGS) {
      const feedCreate = calls.find((c) => c[1] === "create" && c[2] === ft)!;
      assert.ok(feedCreate, `missing create for ${ft}: ${out}`);
      assert.ok(feedCreate.includes("--prerelease"), `${ft}: missing --prerelease`);
      assert.ok(feedCreate.includes("--latest=false"), `${ft}: missing --latest=false`);
      assert.ok(!feedCreate.includes("--verify-tag"), `${ft}: must not pass --verify-tag`);
      assert.deepEqual(state.releases[ft]!.assets, ["linux-x86_64.json"]);
    }

    assert.deepEqual([...state.releases[TAG]!.assets].sort(), [
      `Amalgative-Sequence-${NUM}-1.x86_64.rpm`,
      `Amalgative-Sequence_${NUM}_amd64.deb`,
      "Amalgative-Sequence_amd64.AppImage",
      "Amalgative-Sequence_amd64.AppImage.sig",
    ]);

    const uploads = calls.filter((c) => c[1] === "upload");
    const feedStart = uploads.length - FEED_TAGS.length;
    for (const c of uploads.slice(0, feedStart)) {
      assert.equal(c[2], TAG, c.join(" "));
      assert.ok(!c.includes("--clobber"), c.join(" "));
    }
    for (const c of uploads.slice(feedStart)) {
      assert.ok(FEED_TAGS.includes(c[2]), c.join(" "));
      assert.ok(c.includes("--clobber"), c.join(" "));
    }

    for (const ft of FEED_TAGS) {
      const feed = JSON.parse(state.bodies[`${ft}/linux-x86_64.json`]!);
      assert.equal(feed.version, NUM);
      assert.deepEqual(feed.platforms, {
        "linux-x86_64": { signature: "appimage-signature", url: assetUrl(TAG, "Amalgative-Sequence_amd64.AppImage") },
      });
    }
  });
});

test("⚠ race on release create, and second platform leaves first feed untouched", () => {
  withFakeGh(LINUX, { raceCreate: true }, (run) => {
    const { code, out, state } = run();
    assert.equal(code, 0, out);
    assert.ok(state.releases[TAG]!.assets.includes("Amalgative-Sequence_amd64.AppImage"));
  });

  const seededFeeds = Object.fromEntries(FEED_TAGS.map((ft) => [ft, { assets: ["linux-x86_64.json"] }]));
  withFakeGh(
    {
      [`nsis/${P}_${NUM}_x64-setup.exe`]: "exe",
      [`nsis/${P}_${NUM}_x64-setup.exe.sig`]: "exe-signature",
      [`msi/${P}_${NUM}_x64_en-US.msi`]: "msi",
      [`msi/${P}_${NUM}_x64_en-US.msi.sig`]: "msi-signature",
    },
    {
      releases: {
        [TAG]: { assets: ["Amalgative-Sequence_amd64.AppImage", "Amalgative-Sequence_amd64.AppImage.sig"] },
        ...seededFeeds,
      },
    },
    (run) => {
      const { code, out, calls, state } = run();
      assert.equal(code, 0, out);
      assert.deepEqual(calls.filter((c) => c[1] === "create"), []);
      for (const ft of FEED_TAGS) {
        assert.deepEqual([...state.releases[ft]!.assets].sort(), ["linux-x86_64.json", "windows-x86_64.json"]);
        assert.ok(!(`${ft}/linux-x86_64.json` in state.bodies));
      }
    },
  );
});

test("⛔ every GitHub-side refusal comes before any write", () => {
  withFakeGh(LINUX, { tags: [] }, (run) => {
    const r = run();
    assert.notEqual(r.code, 0);
    assert.ok(r.out.includes(`the tag ${TAG} is not on ${TARGET_REPO}`));
    assert.deepEqual(writes(r.calls), []);
  });

  withFakeGh(LINUX, { releases: { [TAG]: { assets: [`Amalgative-Sequence_${NUM}_amd64.deb`] } } }, (run) => {
    const r = run();
    assert.notEqual(r.code, 0);
    assert.ok(r.out.includes("1 asset(s) already exist"));
    assert.deepEqual(writes(r.calls), []);
  });

  withFakeGh(LINUX, { viewError: "HTTP 502: Bad Gateway" }, (run) => {
    const r = run();
    assert.notEqual(r.code, 0);
    assert.ok(r.out.includes("HTTP 502"));
    assert.deepEqual(writes(r.calls), []);
  });

  withFakeGh(LINUX, {}, (run, root) => {
    const forkRun = run([], { GITHUB_REPOSITORY: "someone/Fork" });
    assert.notEqual(forkRun.code, 0);
    assert.ok(forkRun.out.includes("belongs to someone/Fork"));
    assert.deepEqual(forkRun.calls, []);

    const mismatchTag = run([], { GITHUB_REPOSITORY: TARGET_REPO, GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v9.9.9-beta" });
    assert.notEqual(mismatchTag.code, 0);
    assert.ok(mismatchTag.out.includes("this run is for the tag v9.9.9-beta"));
    assert.deepEqual(mismatchTag.calls, []);

    const okRun = run([], { GITHUB_REPOSITORY: TARGET_REPO, GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: TAG });
    assert.equal(okRun.code, 0, okRun.out);
    assert.equal(existsSync(join(root, B)), true);
  });
});

test("dual-arch Linux (x64 + arm64 with Flatpak & Arch) and Windows (x64 + arm64) publish all assets and 4 feeds", () => {
  const DUAL_LINUX: Record<string, string> = {
    [`appimage/${P}_${NUM}_amd64.AppImage`]: "appimage-x64",
    [`appimage/${P}_${NUM}_amd64.AppImage.sig`]: "sig-linux-x64",
    [`deb/${P}_${NUM}_amd64.deb`]: "deb-x64",
    [`rpm/${P}-${NUM}-1.x86_64.rpm`]: "rpm-x64",
    [`flatpak/Amalgative-Sequence_${NUM}_x86_64.flatpak`]: "flatpak-x64",
    [`arch/amalgative-sequence-${NUM}-1-x86_64.pkg.tar.zst`]: "arch-x64",
    [`appimage/${P}_${NUM}_aarch64.AppImage`]: "appimage-arm64",
    [`appimage/${P}_${NUM}_aarch64.AppImage.sig`]: "sig-linux-arm64",
    [`deb/${P}_${NUM}_arm64.deb`]: "deb-arm64",
    [`rpm/${P}-${NUM}-1.aarch64.rpm`]: "rpm-arm64",
    [`flatpak/Amalgative-Sequence_${NUM}_aarch64.flatpak`]: "flatpak-arm64",
    [`arch/amalgative-sequence-${NUM}-1-aarch64.pkg.tar.zst`]: "arch-arm64",
  };
  const DUAL_WINDOWS: Record<string, string> = {
    [`nsis/${P}_${NUM}_x64-setup.exe`]: "exe-x64",
    [`nsis/${P}_${NUM}_x64-setup.exe.sig`]: "sig-win-x64-exe",
    [`msi/${P}_${NUM}_x64_en-US.msi`]: "msi-x64",
    [`msi/${P}_${NUM}_x64_en-US.msi.sig`]: "sig-win-x64-msi",
    [`nsis/${P}_${NUM}_arm64-setup.exe`]: "exe-arm64",
    [`nsis/${P}_${NUM}_arm64-setup.exe.sig`]: "sig-win-arm64-exe",
  };

  withFakeGh({ ...DUAL_LINUX, ...DUAL_WINDOWS }, {}, (run) => {
    const { code, out, state } = run();
    assert.equal(code, 0, out);

    assert.deepEqual([...state.releases[TAG]!.assets].sort(), [
      `Amalgative-Sequence-${NUM}-1.aarch64.rpm`,
      `Amalgative-Sequence-${NUM}-1.x86_64.rpm`,
      `Amalgative-Sequence_${NUM}_aarch64.flatpak`,
      `Amalgative-Sequence_${NUM}_amd64.deb`,
      `Amalgative-Sequence_${NUM}_arm64-setup.exe`,
      `Amalgative-Sequence_${NUM}_arm64-setup.exe.sig`,
      `Amalgative-Sequence_${NUM}_arm64.deb`,
      `Amalgative-Sequence_${NUM}_x64-setup.exe`,
      `Amalgative-Sequence_${NUM}_x64-setup.exe.sig`,
      `Amalgative-Sequence_${NUM}_x64_en-US.msi`,
      `Amalgative-Sequence_${NUM}_x64_en-US.msi.sig`,
      `Amalgative-Sequence_${NUM}_x86_64.flatpak`,
      "Amalgative-Sequence_aarch64.AppImage",
      "Amalgative-Sequence_aarch64.AppImage.sig",
      "Amalgative-Sequence_amd64.AppImage",
      "Amalgative-Sequence_amd64.AppImage.sig",
      `amalgative-sequence-${NUM}-1-aarch64.pkg.tar.zst`,
      `amalgative-sequence-${NUM}-1-x86_64.pkg.tar.zst`,
    ]);

    for (const ft of FEED_TAGS) {
      assert.deepEqual([...state.releases[ft]!.assets].sort(), [
        "linux-aarch64.json",
        "linux-x86_64.json",
        "windows-aarch64.json",
        "windows-x86_64.json",
      ]);
      const armLinux = JSON.parse(state.bodies[`${ft}/linux-aarch64.json`]!) as {
        platforms: Record<string, { signature: string; url: string }>;
      };
      assert.equal(armLinux.platforms["linux-aarch64"]?.signature, "sig-linux-arm64");
      assert.equal(armLinux.platforms["linux-aarch64"]?.url, assetUrl(TAG, "Amalgative-Sequence_aarch64.AppImage"));

      const armWin = JSON.parse(state.bodies[`${ft}/windows-aarch64.json`]!) as {
        platforms: Record<string, { signature: string; url: string }>;
      };
      assert.deepEqual(Object.keys(armWin.platforms).sort(), ["windows-aarch64", "windows-aarch64-nsis"]);
      assert.equal(armWin.platforms["windows-aarch64"]?.signature, "sig-win-arm64-exe");
      assert.equal(armWin.platforms["windows-aarch64"]?.url, assetUrl(TAG, `Amalgative-Sequence_${NUM}_arm64-setup.exe`));
    }
  });
});
