import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
// @ts-expect-error — a plain .mjs tool with no declaration file; imported for its pure function.
import { licenceRefusal, licenceRefusalIn, DECIDED_SPDX } from "../tools/licenceGuard.mjs";

/**
 * ⛔⛔ A RELEASE SHIPS THE DECIDED LICENCE — Apache-2.0 (2026-10-10) — stated identically by
 * the application and the repository, with a NOTICE. `tools/release.mjs` refuses otherwise, before it
 * writes anything; this file holds each refusal, and runs the guard on the REAL tree.
 */
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** An `eula.ts` in the shape the licensing module generates, for `licenceRefusal` to read. */
const eulaTs = (over: { kind?: string; spdx?: string; text?: string } = {}) => {
  const o = { kind: "open", spdx: "Apache-2.0", text: TEXT, ...over };
  return `export const EULA = {\n  kind: ${JSON.stringify(o.kind)},\n  id: "amalgative-sequence-licence",\n  spdx: ${JSON.stringify(o.spdx)},\n  sha256: "x",\n  markdown: ${JSON.stringify(o.text)},\n} as const;\n`;
};
const TEXT = "\n                                 Apache License\n                           Version 2.0, January 2004\n";
const NOTICE = "Amalgative Sequence\nCopyright 2026 Amalgative LLC\n";
const ok = { eulaTs: eulaTs(), licenseFile: TEXT, noticeFile: NOTICE };

test("⚠ CONTROL — the decided licence, a matching LICENSE and a NOTICE are NOT refused, so the refusals below mean something", () => {
  assert.equal(DECIDED_SPDX, "Apache-2.0");
  assert.equal(licenceRefusal(ok), "");
});

test("⛔⛔ a licence other than the decided one is refused by name — including none", () => {
  assert.match(licenceRefusal({ ...ok, eulaTs: eulaTs({ spdx: "MIT" }) }), /names "MIT", not Apache-2\.0/);
  assert.match(licenceRefusal({ ...ok, eulaTs: eulaTs({ spdx: "LicenseRef-Amalgative-Undecided" }) }), /not Apache-2\.0/);
  assert.match(licenceRefusal({ ...ok, eulaTs: eulaTs({ spdx: "" }) }), /names no licence/);
});

test("⛔ the beta AGREEMENT back, a missing document, a missing or different LICENSE, a missing NOTICE — each refused by name", () => {
  assert.match(licenceRefusal({ ...ok, eulaTs: eulaTs({ kind: "beta-agreement" }) }), /not an open-source licence/);
  assert.match(licenceRefusal({ ...ok, eulaTs: null }), /eula\.ts is missing/);
  assert.match(licenceRefusal({ ...ok, licenseFile: null }), /no LICENSE at the repository root/);
  assert.match(licenceRefusal({ ...ok, licenseFile: TEXT + "\nedited by hand\n" }), /not the licence compiled into the app/);
  assert.match(licenceRefusal({ ...ok, noticeFile: null }), /no NOTICE/);
  assert.match(licenceRefusal({ ...ok, noticeFile: "  \n" }), /no NOTICE/);
});

test("⛔⛔ AGAINST THE REAL TREE: the release would NOT refuse — Apache-2.0, LICENSE and NOTICE in step", () => {
  assert.equal(licenceRefusalIn(REPO), "");
  // And the CLI says so, the way a person running it would meet it.
  const cli = spawnSync(process.execPath, [join(REPO, "tools/licenceGuard.mjs")], { cwd: REPO, encoding: "utf8" });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /licence: Apache-2\.0, and LICENSE and NOTICE match the app/);
});

test("⛔ the CLI exits non-zero when it refuses — in a tree with no NOTICE", () => {
  // A scratch cwd with the real eula.ts and LICENSE but no NOTICE, under node_modules/ like every fixture here.
  const dir = mkdtempSync(join(REPO, "node_modules", ".licence-guard-"));
  try {
    mkdirSync(join(dir, "src/licensing"), { recursive: true });
    copyFileSync(join(REPO, "src/licensing/eula.ts"), join(dir, "src/licensing/eula.ts"));
    copyFileSync(join(REPO, "LICENSE"), join(dir, "LICENSE"));
    const cli = spawnSync(process.execPath, [join(REPO, "tools/licenceGuard.mjs")], { cwd: dir, encoding: "utf8" });
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /licence: CANNOT RELEASE — there is no NOTICE/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("⛔ release.mjs runs the licence check, BEFORE anything is written, and refuses on it", () => {
  const code = readFileSync(join(REPO, "tools/release.mjs"), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  assert.match(code, /import \{ licenceRefusalIn \} from "\.\/licenceGuard\.mjs"/);
  const call = code.indexOf('licenceRefusalIn(".")');
  assert.ok(call > 0, "release.mjs never calls the licence check");
  const firstWrite = code.search(/writeFileSync\(/);
  assert.ok(firstWrite > 0, "the reader is broken: release.mjs writes nothing?");
  assert.ok(call < firstWrite, "the licence check must run before the first write");
  assert.match(code.slice(call, call + 200), /if \(why\) \{\s*fail\(/, "and REFUSE on what it says");
});
