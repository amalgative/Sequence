import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const wf = (n: string) => readFileSync(join(REPO, ".github", "workflows", n), "utf8");
const linux = wf("linux.yml");
const macos = wf("macos.yml");
const windows = wf("windows.yml");
const gate = wf("gate.yml");

test("⛔⛔ every .sig is uploaded BY NAME — Draft's first green Windows build lost one to a glob", () => {
  assert.match(windows, /\*-setup\.exe\.sig/, "the NSIS signature must be uploaded");
  assert.match(windows, /\*\.msi\.sig/, "and the MSI's");
  assert.match(linux, /\*\.AppImage\.sig/, "and the AppImage's");
  assert.match(macos, /\*\.app\.tar\.gz\.sig/, "and the macOS updater archive's");
  assert.match(macos, /\*\.dmg/, "and the companion macOS .dmg");
  assert.match(macos, /unset APPLE_SIGNING_IDENTITY/, "macos must keep the GitHub Release bundle unsigned");

  // ⛔ And the builds REFUSE when the signature is absent, rather than uploading an unsigned one.
  assert.match(linux, /no \.sig beside the AppImage/, "linux must fail without a signature");
  assert.match(windows, /expected a \.sig beside the setup \.exe and the \.msi/, "windows must fail without one");
  assert.match(macos, /expected a \.sig beside the \.app\.tar\.gz/, "macos must fail without an updater signature");
});

test("⛔⛔ the flag that MAKES those signatures is on, or every release build fails", () => {
  const conf = JSON.parse(readFileSync(join(REPO, "src-tauri/tauri.conf.json"), "utf8"));
  assert.equal(
    conf.bundle?.createUpdaterArtifacts,
    true,
    "the build workflows require a .sig beside every installer, and Tauri only writes one when this is true",
  );
  assert.ok(conf.plugins?.updater?.pubkey, "and signing needs the keypair whose public half lives here");
});

test("⛔ each platform workflow has build (read-only) + publish (tag-only, after gate-passed)", () => {
  for (const [name, text] of [["linux.yml", linux], ["macos.yml", macos], ["windows.yml", windows]] as const) {
    const pub = text.slice(text.indexOf("\n  publish:\n"));
    assert.ok(pub.length > 0 && text.includes("\n  publish:\n"), `${name} has no publish job`);
    assert.match(pub, /needs:\s*build/, `${name}: publish must wait for build`);
    assert.match(
      pub,
      /if:\s*github\.repository == 'amalgative\/Sequence' && github\.ref_type == 'tag' && !inputs\.ref/,
      `${name}: publish must run only on public tag pushes with no inputs.ref`,
    );
    assert.match(pub, /contents:\s*write/, `${name}: publish needs contents: write`);
    assert.match(pub, /actions:\s*read/, `${name}: publish needs actions: read`);

    const gateAt = pub.indexOf('node tools/ciChecks.mjs gate-passed "$GITHUB_SHA"');
    const pubAt = pub.indexOf("node tools/publish.mjs");
    assert.ok(gateAt >= 0, `${name}: publish must check ciChecks.mjs gate-passed`);
    assert.ok(pubAt > gateAt, `${name}: publish must run after gate-passed`);
    assert.doesNotMatch(pub, /\bnpm (ci|install)\b/, `${name}: publish must not install dependencies`);

    const buildOnly = text
      .slice(text.indexOf("\n  build:\n"), text.indexOf("\n  publish:\n"))
      .split("\n")
      .filter((l) => !/^\s*#/.test(l))
      .join("\n");
    assert.doesNotMatch(buildOnly, /tools\/publish\.mjs/, `${name}: build job must never publish`);
  }
});

test("⛔ every path and artefact names SEQUENCE — no stale sibling names", () => {
  const all = gate + linux + macos + windows;
  const code = all.split("\n").filter((l) => !/^\s*#/.test(l));
  const stale = code.filter((l) => /amalgative-redline-|amalgative-draft-|amalgative\/(Draft|Redline)/.test(l));
  assert.deepEqual(stale, [], "an executable line still names a sibling's artefact or repository");
  assert.match(linux, /amalgative-sequence-linux/);
  assert.match(macos, /amalgative-sequence-macos/);
  assert.match(windows, /amalgative-sequence-windows/);
});

test("⛔⛔⛔ no workflow step runs an npm script or names a config file THIS repo does not have", () => {
  const files = ["gate.yml", "linux.yml", "macos.yml", "windows.yml", "web-deploy.yml"];
  const scripts = new Set(Object.keys(JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).scripts));
  const problems: string[] = [];

  for (const f of files) {
    const text = wf(f);
    for (const line of text.split("\n")) {
      if (/^\s*#/.test(line)) continue;
      for (const m of line.matchAll(/npm run ([a-z0-9:-]+)/g)) {
        if (!scripts.has(m[1])) problems.push(`${f}: \`npm run ${m[1]}\` is not a script in package.json`);
      }
      for (const m of line.matchAll(/--config\s+(\S+)/g)) {
        const rel = m[1].replace(/["']/g, "");
        try {
          readFileSync(join(REPO, rel));
        } catch {
          problems.push(`${f}: --config names ${rel}, which does not exist`);
        }
      }
    }
  }
  assert.deepEqual(problems, [], "a workflow step reaches for something this repo does not have:\n  " + problems.join("\n  "));
});

test("⛔ secrets read across all public workflows are ONLY the signing key and password", () => {
  const files = ["gate.yml", "linux.yml", "macos.yml", "windows.yml", "web-deploy.yml"];
  const read = new Set(
    files.flatMap((f) =>
      [...wf(f).split("\n").filter((l) => !/^\s*#/.test(l)).join("\n").matchAll(/secrets\.([A-Za-z_]+)/g)].map((m) => m[1]!),
    ),
  );
  assert.deepEqual([...read].sort(), ["TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD"]);
});
