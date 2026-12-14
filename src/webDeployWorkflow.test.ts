import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOWS = join(REPO, ".github", "workflows");
const web = readFileSync(join(WORKFLOWS, "web-deploy.yml"), "utf8");
const PUBLIC_FILES = ["gate.yml", "linux.yml", "macos.yml", "web-deploy.yml", "windows.yml"];

/**
 * `web-deploy.yml` — GitHub Pages deploy to `https://sequence.amalgative.com`.
 */

test("⛔ it targets SEQUENCE's site via GitHub Pages — never DreamHost and never a sibling's", () => {
  assert.match(web, /sequence\.amalgative\.com/, "the verify step must check Sequence's own site");
  const code = web.split("\n").filter((l) => !/^\s*#/.test(l));
  const stale = code.filter((l) => /redline\.amalgative\.com|draft\.amalgative\.com/.test(l));
  assert.deepEqual(stale, [], "an executable line still names a sibling's site");
  assert.ok(!/secrets\.DREAMHOST_/.test(web), "web-deploy.yml must not read DreamHost secrets");
  assert.match(web, /actions\/upload-pages-artifact@v3/);
  assert.match(web, /actions\/deploy-pages@v4/);
  assert.match(web, /pages:\s*write/);
  assert.match(web, /id-token:\s*write/);
});

test("⚠⚠ it waits on a workflow that EXISTS, deploys the gated commit, and checks gate-passed on dispatch", () => {
  const waitsOn = /workflows:\s*\[([^\]]+)\]/.exec(web)?.[1].trim();
  assert.ok(waitsOn, "no workflow_run trigger found");
  const names = PUBLIC_FILES.map((f) => /^name:\s*(.+)$/m.exec(readFileSync(join(WORKFLOWS, f), "utf8"))?.[1]?.trim());
  assert.ok(names.includes(waitsOn!), `it waits on a workflow named "${waitsOn}", and none of ${JSON.stringify(names)} is`);

  // ⛔⛔ `head_sha`, never "whatever main is now": a newer commit the gate has not seen must not
  // reach the live site on the strength of an older commit's green tick.
  assert.match(web, /ref:\s*\$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}/, "it must deploy the sha the gate checked");
  assert.match(web, /if:\s*github\.event_name == 'workflow_dispatch'[\s\S]{0,160}ciChecks\.mjs gate-passed "\$GITHUB_SHA"/);
});

test("⚠ the build asserts the ARTEFACT, not just a zero exit", () => {
  assert.match(web, /cp dist\/index\.html dist\/404\.html/, "SPA 404 fallback must be copied");
  assert.match(web, /grep -oE '\/assets\/index-\[A-Za-z0-9_-\]\+\\\.js' dist\/index\.html/, "the entry must be named in the index");
  assert.match(web, /dist\/fonts\/LiberationSans-Regular\.ttf/, "the fonts must be proven present");
  assert.match(web, /dist\/sw\.js/, "the service worker must be proven present");
  assert.ok(!/pdf\.worker/.test(web), "Sequence ships no pdf.js worker — that assertion is Redline's");
});

test("⛔ node's version has ONE home, and every workflow reads it", () => {
  const nvmrc = readFileSync(join(REPO, ".nvmrc"), "utf8").trim();
  assert.match(nvmrc, /^\d+$/, `.nvmrc must be a bare major version, got ${JSON.stringify(nvmrc)}`);
  for (const f of PUBLIC_FILES) {
    const text = readFileSync(join(WORKFLOWS, f), "utf8");
    if (!text.includes("setup-node")) continue;
    assert.ok(
      !/node-version:\s*\d/.test(text),
      `${f} hardcodes a node version — it must read node-version-file: .nvmrc`,
    );
    assert.match(text, /node-version-file:\s*\.nvmrc/, `${f} sets up node without reading .nvmrc`);
  }
});
