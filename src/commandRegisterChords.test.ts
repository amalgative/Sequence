import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";
import { DEFAULT_BINDINGS, HANDLED_ELSEWHERE, UNWIRED } from "./keys/defaults";

/**
 * ⚠⚠ **EVERY CHORD ON THE COMMAND REGISTER PRINTED AS `undefined`, AND THE GATE WAS GREEN.**
 *
 * `tools/command-register.mjs` read `b.chord` off `DEFAULT_BINDINGS`. A declared `Binding`
 * carries its chord in `key` — only a RESOLVED binding calls it `chord` — so the shipped
 * defaults table and the Chord column of the actions table rendered `<kbd>undefined</kbd>`
 * more than ninety times. `register --check` byte-compares the page with what the tool would
 * write, so it was perfectly happy: the wrong page was faithfully the wrong page.
 *
 * ⚠ **So this regenerates the page from the ACTUAL tool** rather than reading the committed
 * `COMMAND_REGISTER.html`. A test over the committed file stays green with the bug put back,
 * because nothing regenerates the file under it. Same probe method as
 * `commandRegisterBlockers.test.ts`: a copy of the tool with `../src/` re-aimed at this tree,
 * run with `cwd` in a scratch directory under `node_modules/`, so it cannot touch the
 * repository's page or its ledger.
 *
 * ⚠ **The control is the positive half.** "No `undefined`" passes on a page with no `<kbd>`
 * at all, so the page must also print EVERY shipped binding's own chord in its defaults table
 * — the exact text, one row per binding.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const TOOL = join(REPO, "tools", "command-register.mjs");

function generate(): string {
  const dir = mkdtempSync(join(REPO, "node_modules", ".command-register-chords-"));
  try {
    const probe = join(dir, "probe.mjs");
    const rewritten = readFileSync(TOOL, "utf8").split('"../src/').join(`"${pathToFileURL(REPO + "/").href}src/`);
    assert.ok(!rewritten.includes('"../src/'), "every ../src specifier must be rewritten");
    writeFileSync(probe, rewritten);
    const r = spawnSync("node", ["--import", "tsx", probe], {
      cwd: dir,
      encoding: "utf8",
      maxBuffer: 1e8,
      stdio: ["ignore", "pipe", "pipe"],
    });
    assert.equal(r.status, 0, `the tool must succeed. output:\n${r.stdout}\n${r.stderr}`);
    const outPath = join(dir, "COMMAND_REGISTER.html");
    assert.ok(existsSync(outPath), "the tool must have written a page");
    return readFileSync(outPath, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The tool's own `esc` then `asciiSafe`, so a chord with `→` or `<` is compared as the page holds it. */
const onPage = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/[\u0080-\uFFFF]/g, (c) => `&#${c.codePointAt(0)};`);

let page: string | null = null;
const html = () => (page ??= generate());

test("no chord on the generated command register renders as undefined", () => {
  const kbds = html().match(/<kbd>[^<]*<\/kbd>/g) ?? [];
  // ⚠ Not vacuous: the page must actually carry chords for "none is undefined" to mean anything.
  assert.ok(kbds.length >= DEFAULT_BINDINGS.length, `expected at least ${DEFAULT_BINDINGS.length} <kbd>, found ${kbds.length}`);
  const bad = kbds.filter((k) => /^<kbd>(undefined|null|)<\/kbd>$/.test(k));
  assert.deepEqual(bad, [], `${bad.length} chord(s) rendered with no chord text`);
});

test("the shipped-defaults table prints each binding's own chord beside its command", () => {
  const h = html();
  const missing = DEFAULT_BINDINGS.filter(
    (b) => !h.includes(`<tr><td class="chord"><kbd>${onPage(b.key)}</kbd></td><td><code>${onPage(b.command)}</code></td>`),
  ).map((b) => `${b.key} -> ${b.command}`);
  assert.deepEqual(missing, [], "bindings whose chord is not printed in the defaults table");
});

test("the actions table's Chord column carries the chord a bound action is reached by", () => {
  // `file.save` is bound to `Mod+S` and is a conductor action — the canonical row.
  const save = DEFAULT_BINDINGS.find((b) => b.command === "file.save");
  assert.ok(save, "file.save must have a shipped chord");
  const row = html()
    .split("<tr>")
    .find((r) => r.startsWith("\n<td><code>file.save</code></td>"));
  assert.ok(row, "the actions table must have a file.save row");
  assert.match(row, new RegExp(`<td class="chord">[^\\n]*<kbd>${onPage(save.key).replace(/[+]/g, "\\+")}</kbd>`));
});

test("the two hand-kept registers still print their own chords (they read key, and always did)", () => {
  const h = html();
  for (const u of [...UNWIRED, ...HANDLED_ELSEWHERE]) {
    assert.ok(h.includes(`<kbd>${onPage(u.key)}</kbd>`), `${u.key} (${u.title}) is missing from the page`);
  }
});
