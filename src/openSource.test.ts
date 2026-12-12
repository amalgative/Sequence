import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sequenceHost } from "./licensing/sequenceHost";
import { LicenseGate } from "./licensing/ui/LicenseGate";
import { HelpDialog } from "./licensing/ui/HelpDialogs";
import { LicensePanel } from "./licensing/ui/LicensePanel";
import { StartScreen } from "./ui/StartScreen";
import { MENUS } from "./ui/MenuBar";
import { SETTINGS_TREE } from "./model/settingsTree";
import { conductor } from "./conductor/actions";
import * as version from "./version";

/**
 * ## SEQUENCE IS OPEN SOURCE FROM 0.6.4 — decided 2026-10-10
 *
 * Nothing at all is shown at start-up: no agreement screen, no beta expiry. Help ▸ About and
 * Acknowledgements show the open-source licence and the third-party notices.
 *
 * The licensing module holds its own surfaces against a beta control in amalgative-support
 * (`licence/src/ui/open.render.test.ts`). These hold the SEQUENCE end: the real host, the real
 * vendored document, the real start screen and agent actions — that the switch is actually on here,
 * and that nothing Sequence owns still speaks of expiry.
 *
 * ⚠ `react-dom/server` runs no effects, which is the point for the gate: a beta gate renders NOTHING
 * on its first render (it is waiting on a `license.json` read), so the application's markup on the
 * first render is the observable proof that start-up waits on no read and draws no overlay.
 */
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("⛔⛔ start-up shows the APPLICATION straight away — no overlay, no agreement, nothing read", () => {
  let reads = 0;
  const watched = { ...sequenceHost, load: async () => (reads++, null) };
  const out = html(createElement(LicenseGate, { host: watched, children: createElement("div", { id: "app" }, "app") }));
  assert.equal(out, '<div id="app">app</div>', "the application, and nothing around it");
  assert.equal(reads, 0);
});

test("⛔⛔ Help ▸ About names the licence and its copyright, links to the licence and the notices, and never says 'expires'", () => {
  const out = text(html(createElement(HelpDialog, { kind: "about", host: sequenceHost, onClose: () => {} })));
  assert.match(out, /Amalgative Sequence/); // self-repo-name-ok — the product name in the About box
  assert.match(out, new RegExp(version.VERSION.display));
  assert.match(out, /License Apache License 2\.0 \(Apache-2\.0\)/, "the licence row");
  assert.match(out, /Copyright © 2026 Amalgative LLC/);
  assert.match(out, /provided without warranty/);
  assert.match(out, /Read the license/);
  assert.match(out, /Acknowledgements/);
  assert.doesNotMatch(out, /expire|Agreement|All rights reserved/i);
});

test("⛔ Help ▸ Licence shows the licence text, with Save a copy; Settings ▸ Licence shows the licence, not acceptance", () => {
  const dialog = html(createElement(HelpDialog, { kind: "eula", host: sequenceHost, onClose: () => {} }));
  assert.match(dialog, /<pre class="eula-plain">\s*Apache License\s+Version 2\.0, January 2004/);
  assert.match(text(dialog), /Save a copy/);
  assert.doesNotMatch(dialog, /lic-accepted|End User License Agreement/);
  const panel = text(html(createElement(LicensePanel, { host: sequenceHost })));
  assert.match(panel, /License Apache License 2\.0 \(Apache-2\.0\)/);
  assert.match(panel, /Save a copy of the license…/);
  assert.doesNotMatch(panel, /expire|Status|accepted|Where this is stored/i);
});

test("⛔⛔ nothing Sequence owns carries an expiry: version.json, version.ts, the host, the start screen", () => {
  const vj = JSON.parse(readFileSync(new URL("../version.json", import.meta.url), "utf8"));
  assert.equal("expiryDays" in vj, false, "version.json: expiryDays");
  assert.equal("betaWave" in vj, false, "version.json: betaWave");
  assert.equal("EXPIRES_AT_MS" in version, false, "version.ts still exports EXPIRES_AT_MS");
  assert.equal("expiryDays" in version.VERSION, false);
  assert.equal(sequenceHost.build.expiresAtMs, null, "the host passes an expiry to the module");
  // ⚠ The start screen said "· expires in N days" under the version until 2026-10-10.
  const start = text(html(createElement(StartScreen)));
  assert.match(start, new RegExp(version.VERSION.display), "the reader is broken: no version line on the start screen");
  assert.doesNotMatch(start, /expire/i);
});

test("⛔ the agents' doors agree: help.about names the licence (no expiresAtMs); help.eula returns the licence text", async () => {
  const about = await conductor.dispatch("help.about", {});
  assert.ok(about.ok, JSON.stringify(about));
  const a = (about as { ok: true; result: Record<string, unknown> }).result;
  assert.equal("expiresAtMs" in a, false);
  assert.equal(a.spdx, "Apache-2.0");
  assert.equal(a.licence, "Apache License 2.0");
  assert.equal(a.copyright, "Copyright © 2026 Amalgative LLC");
  const doc = await conductor.dispatch("help.eula", {});
  assert.ok(doc.ok, JSON.stringify(doc));
  const d = (doc as { ok: true; result: Record<string, unknown> }).result;
  assert.equal(d.spdx, "Apache-2.0");
  assert.equal("placeholder" in d, false);
  assert.equal(d.text, readFileSync(new URL("../LICENSE", import.meta.url), "utf8"), "help.eula's text is LICENSE's");
});

test("⛔ the AppImage's source offer still finds its copyright holder — now in the licence, not the agreement", () => {
  // `tools/appimage-licences.mjs` read "© 2026 Amalgative LLC. All rights reserved" out of the beta
  // agreement; that text is gone from `eula.ts`, and the tool refuses to write a source offer with no
  // holder. Driven for real, over an EMPTY AppDir in --dry-run: it reads the holder first and stops.
  // ⚠ Under node_modules/, where every fixture in this repo lives (`fixtureIsolation.test.ts`).
  // ⚠ With a FAKE os-release beside the AppDir: off Linux there is no /etc/os-release (measured on
  // macOS, 2026-10-13), and the holder is what this test is about, on every platform.
  const base = mkdtempSync(join(fileURLToPath(new URL("../node_modules/", import.meta.url)), ".appimage-holder-"));
  const dir = join(base, "AppDir");
  mkdirSync(dir);
  writeFileSync(join(base, "os-release"), 'ID=testdistro\nPRETTY_NAME="Test Distro 1"\n');
  const tool = fileURLToPath(new URL("../tools/appimage-licences.mjs", import.meta.url));
  try {
    const env = { ...process.env, APPIMAGE_OS_RELEASE: join(base, "os-release") };
    const r = spawnSync(process.execPath, [tool, dir, "--dry-run"], { encoding: "utf8", env });
    assert.doesNotMatch(`${r.stdout}${r.stderr}`, /could not read/, "the holder or the contact could not be read");
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /packages installed on Test Distro 1/, "the fake os-release was not the one read");

    // ...and with no os-release at all it stops with the reason, not a bare ENOENT.
    const gone = spawnSync(process.execPath, [tool, dir, "--dry-run"], {
      encoding: "utf8",
      env: { ...process.env, APPIMAGE_OS_RELEASE: join(base, "missing-os-release") },
    });
    assert.equal(gone.status, 1);
    assert.match(gone.stderr, /missing-os-release — the AppImage is built on Linux/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("⛔⛔ Help: the two support EMAILS first, then 'Open an Issue on GitHub…' with the public warning as its tooltip", () => {
  // Decided 2026-10-10: both routes, email listed first. Read from the menu tree the app builds, not the source text.
  const help = MENUS.find((m) => m.label === "Help");
  assert.ok(help?.items, "no Help menu");
  const actions = help.items.map((i) => i.action);
  const at = (a: string) => actions.indexOf(a);
  assert.ok(at("help.report") >= 0 && at("help.feature") >= 0 && at("help.github") >= 0, actions.join(" | "));
  assert.ok(at("help.report") < at("help.github") && at("help.feature") < at("help.github"), `emails first: ${actions.join(" | ")}`);
  const gh = help.items[at("help.github")]!;
  assert.equal(gh.label, "Open an Issue on GitHub…");
  assert.match(gh.tooltip ?? "", /GitHub issues are public and need a GitHub account/);
});

test("⚠ the Help menu entry reads 'License…' (one spelling family-wide, 2026-10-13), and still dispatches help.eula", () => {
  const menu = readFileSync(new URL("./ui/MenuBar.tsx", import.meta.url), "utf8");
  assert.match(menu, /\{ action: "help\.eula", label: "License…" \}/);
  assert.doesNotMatch(menu, /End User Licen[cs]e Agreement/);
});

test("⛔ ONE spelling family-wide (decided 2026-10-13): what a person reads says 'License', never 'Licence'", () => {
  // The shared licensing module's dialogs say "License"; Sequence's own menu, Settings section and
  // command titles said "Licence" until this ruling. Walked whole rather than named, so the next
  // label added in the old spelling fails here. Ids stay as they are (`help.eula`, `license`).
  const strings = (node: unknown, where: string, out: string[] = []): string[] => {
    if (typeof node === "string") out.push(`${where}: ${node}`);
    else if (Array.isArray(node)) node.forEach((n, i) => strings(n, `${where}[${i}]`, out));
    else if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) strings(v, `${where}.${k}`, out);
    return out;
  };
  const seen = [
    ...strings(MENUS, "MENUS"),
    ...strings(SETTINGS_TREE, "SETTINGS_TREE"),
    ...conductor.list().flatMap((a) => strings({ title: a.title, summary: a.summary, description: a.description }, a.name)),
  ];
  assert.deepEqual(seen.filter((s) => /licence/i.test(s)), []);
  // ...and the two places a person meets it by name actually carry the new spelling.
  const help = MENUS.find((m) => m.label === "Help");
  assert.equal(help?.items?.find((i) => i.action === "help.eula")?.label, "License…");
  const section = SETTINGS_TREE.flatMap((g) => g.sections).find((s) => s.id === "license");
  assert.equal(section?.label, "License");
  assert.equal(conductor.list().find((a) => a.name === "help.eula")?.title, "License");
});
