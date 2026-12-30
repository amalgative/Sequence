import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module
import { FEED_CHANNELS, FEED_FILE_PATTERN, OLD_FEED_URL, PUBLIC_REPOSITORY, SAFE_ASSET_NAME, assetUrl, dlRedirectHtaccess, feedTag, updaterEndpoint, uploadName, versionTag } from "../tools/releaseLayout.mjs";
// @ts-expect-error — untyped tool module
import { feedsFor } from "../tools/releasePlan.mjs";
// @ts-expect-error — untyped tool module
import { publicCopySkip } from "../tools/public-snapshot.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FEED_FILES = ["linux-x86_64.json", "linux-aarch64.json", "windows-x86_64.json", "windows-aarch64.json", "darwin-x86_64.json", "darwin-aarch64.json"];

test("⛔ uploadName: an AppImage loses its `_X.Y.Z_`, and nothing else does", () => {
  const v = "0.6.4";
  assert.equal(uploadName("Amalgative Sequence_0.6.4_amd64.AppImage", v), "Amalgative-Sequence_amd64.AppImage");
  assert.equal(uploadName("Amalgative Sequence_0.6.4_aarch64.AppImage", v), "Amalgative-Sequence_aarch64.AppImage");

  for (const [local, key] of [
    ["Amalgative Sequence_0.6.4_amd64.deb", "Amalgative-Sequence_0.6.4_amd64.deb"],
    ["Amalgative Sequence_0.6.4_arm64.deb", "Amalgative-Sequence_0.6.4_arm64.deb"],
    ["Amalgative Sequence-0.6.4-1.x86_64.rpm", "Amalgative-Sequence-0.6.4-1.x86_64.rpm"],
    ["Amalgative Sequence-0.6.4-1.aarch64.rpm", "Amalgative-Sequence-0.6.4-1.aarch64.rpm"],
    ["Amalgative-Sequence_0.6.4_x86_64.flatpak", "Amalgative-Sequence_0.6.4_x86_64.flatpak"],
    ["Amalgative-Sequence_0.6.4_aarch64.flatpak", "Amalgative-Sequence_0.6.4_aarch64.flatpak"],
    ["amalgative-sequence-0.6.4-1-x86_64.pkg.tar.zst", "amalgative-sequence-0.6.4-1-x86_64.pkg.tar.zst"],
    ["amalgative-sequence-0.6.4-1-aarch64.pkg.tar.zst", "amalgative-sequence-0.6.4-1-aarch64.pkg.tar.zst"],
    ["Amalgative Sequence_0.6.4_x64-setup.exe", "Amalgative-Sequence_0.6.4_x64-setup.exe"],
    ["Amalgative Sequence_0.6.4_arm64-setup.exe", "Amalgative-Sequence_0.6.4_arm64-setup.exe"],
    ["Amalgative Sequence_0.6.4_x64_en-US.msi", "Amalgative-Sequence_0.6.4_x64_en-US.msi"],
    ["Amalgative Sequence_0.6.4_aarch64.dmg", "Amalgative-Sequence_0.6.4_aarch64.dmg"],
    ["Amalgative Sequence_aarch64.app.tar.gz", "Amalgative-Sequence_aarch64.app.tar.gz"],
    ["Amalgative Sequence_0.6.4_amd64.AppImage.tar.gz", "Amalgative-Sequence_0.6.4_amd64.AppImage.tar.gz"],
  ] as const) {
    assert.equal(uploadName(local, v), key, local);
    assert.equal(SAFE_ASSET_NAME.test(key), true, key);
    assert.equal(SAFE_ASSET_NAME.test(`${key}.sig`), true, `${key}.sig`);
  }

  assert.equal(uploadName("Amalgative Sequence_0.6.3_amd64.AppImage", v), "Amalgative-Sequence_0.6.3_amd64.AppImage");
  assert.equal(uploadName("App_10.6.4_amd64.AppImage", v), "App_10.6.4_amd64.AppImage");
  assert.equal(uploadName("App_0.6.44_amd64.AppImage", v), "App_0.6.44_amd64.AppImage");
  const once = uploadName("Amalgative Sequence_0.6.4_amd64.AppImage", v);
  assert.equal(uploadName(once, v), once);

  for (const bad of ["Amalgative Sequence_amd64.AppImage", "Sequence (1).AppImage", "Sequence#1.exe", "Sequence_é.deb", ".hidden"]) {
    assert.equal(SAFE_ASSET_NAME.test(bad), false, bad);
  }
});

test("⛔ the addresses: one repository, a tag per version, a release per channel's feed", () => {
  assert.equal(PUBLIC_REPOSITORY, "amalgative/Sequence");
  assert.equal(updaterEndpoint("beta"), "https://github.com/amalgative/Sequence/releases/download/updates-beta/{{target}}-{{arch}}.json");
  assert.equal(
    assetUrl(versionTag("0.6.4-beta"), "Amalgative-Sequence_amd64.AppImage"),
    "https://github.com/amalgative/Sequence/releases/download/v0.6.4-beta/Amalgative-Sequence_amd64.AppImage",
  );
  const release = readFileSync(join(REPO, "tools/release.mjs"), "utf8");
  assert.match(release, /run\("git", \["tag", "-a", `v\$\{to\}`/);
  assert.equal(versionTag("0.6.4-beta"), "v0.6.4-beta");

  for (const channel of ["dev", "beta", "rc", "release"]) {
    for (const feed of feedsFor(channel)) {
      assert.ok(FEED_CHANNELS.includes(feed), `${channel} writes ${feed}`);
    }
  }
  assert.equal(feedTag("beta"), "updates-beta");
});

test("⛔⛔ the old feed address redirects to the new feed, file for file", () => {
  const text: string = dlRedirectHtaccess();
  const line = text.split("\n").find((l) => l.startsWith("RedirectMatch "));
  assert.ok(line, text);
  const m = /^RedirectMatch 302 "([^"]+)" "([^"]+)"$/.exec(line!);
  assert.ok(m, line);
  assert.equal((text.match(/^RedirectMatch /gm) ?? []).length, 1);

  const redirect = (path: string): string | null => {
    const re = new RegExp(m![1]!);
    const hit = re.exec(path);
    return hit ? m![2]!.replace(/\$(\d)/g, (_, n: string) => hit[Number(n)] ?? "") : null;
  };

  // Literal 0.6.3 endpoint compiled into shipped copies before 0.6.4:
  const shipped = "https://dl.amalgative.com/sequence/beta/{{target}}-{{arch}}.json";
  for (const file of FEED_FILES) {
    const target = file.replace(/\.json$/, "");
    const oldPath = new URL(shipped.replace("{{target}}-{{arch}}", target)).pathname;
    assert.equal(redirect(oldPath), updaterEndpoint("beta").replace("{{target}}-{{arch}}", target), oldPath);
  }

  for (const channel of FEED_CHANNELS) {
    for (const file of FEED_FILES) {
      const oldPath = new URL(OLD_FEED_URL.replace("<channel>", channel).replace("<file>", file)).pathname;
      assert.equal(redirect(oldPath), assetUrl(feedTag(channel), file), oldPath);
      assert.equal(new RegExp(FEED_FILE_PATTERN).test(file), true, file);
    }
  }

  for (const path of [
    "/sequence/0.6.3-beta/Amalgative-Sequence_amd64.AppImage",
    "/sequence/0.6.3-beta/Amalgative-Sequence_amd64.AppImage.sig",
    "/sequence/latest.json",
    "/sequence/beta/linux-x86_64.json.sig",
    "/sequence/beta/latest.json",
    "/sequence/stable/linux-x86_64.json",
    "/draft/beta/linux-x86_64.json",
    "/x/sequence/beta/linux-x86_64.json",
  ]) {
    assert.equal(redirect(path), null, path);
  }
});

test(
  "⛔ handoff/PUBLIC_REPO_SETUP.md carries dlRedirectHtaccess() byte for byte",
  { skip: publicCopySkip(REPO, "handoff/PUBLIC_REPO_SETUP.md") },
  () => {
    const setup = readFileSync(join(REPO, "handoff/PUBLIC_REPO_SETUP.md"), "utf8");
    assert.ok(setup.includes(dlRedirectHtaccess()), "handoff/PUBLIC_REPO_SETUP.md must match dlRedirectHtaccess()");
  },
);
