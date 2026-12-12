import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NOTICES, LICENSE_TEXTS } from "./generated/notices";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(REPO, "tools/notices.config.json"), "utf8")) as {
  supply: Record<string, { textFiles?: string[]; fetched?: { file: string; url: string; ref: string; sha256: string }[]; source: string; read: string }>;
};
const vendored = JSON.parse(readFileSync(join(REPO, "tools/vendored.json"), "utf8")) as { assets: { name: string; licenseFile?: string; licenseFiles?: string[] }[] };
const textOf = (key: string) => {
  const n = NOTICES.find((x) => `${x.name}@${x.version}` === key);
  assert.ok(n, `${key} is not in the committed notices`);
  assert.notEqual(n.textIndex, null, `${key} has no text`);
  return LICENSE_TEXTS[n.textIndex as number];
};

/**
 * ⛔ THE COMMITTED NOTICES, READ AS THE SCREEN READS THEM (2026-10-07). `tools/notices.mjs` refuses
 * to write a file with a text-less entry, but it only runs where cargo does; these check the file
 * that SHIPS, on any machine, through the same `LICENSE_TEXTS[textIndex]` the dialog uses.
 */
test("⛔ every dependency on the Acknowledgements screen has its licence text — none is null", () => {
  assert.ok(NOTICES.length >= 500, `only ${NOTICES.length} notices — the census shrank`);
  const empty = NOTICES.filter((n) => n.textIndex === null || !(LICENSE_TEXTS[n.textIndex] ?? "").trim()).map((n) => `${n.name}@${n.version}`);
  assert.deepEqual(empty, []);
});

test("⛔ a dual-licensed crate shows BOTH licences, under the underscore names that used to be missed", () => {
  const tauri = NOTICES.filter((n) => n.name === "tauri" && n.source === "cargo");
  assert.equal(tauri.length, 1);
  const t = textOf(`tauri@${tauri[0].version}`);
  assert.match(t, /── LICENSE_APACHE-2\.0 ──\n\n[\s\S]*Apache License/);
  assert.match(t, /── LICENSE_MIT ──\n\n[\s\S]*Permission is hereby granted/);
  // cesu8 ships only COPYRIGHT-RUST.txt.
  const cesu8 = NOTICES.find((n) => n.name === "cesu8")!;
  assert.match(textOf(`cesu8@${cesu8.version}`), /Rust Project/);
});

test("⛔ an SPDX record is not a licence text — the Tauri plugins show the MIT and Apache texts", () => {
  for (const n of NOTICES.filter((x) => x.name.startsWith("@tauri-apps/plugin-") || /^tauri-plugin-(dialog|process|updater)$/.test(x.name))) {
    const t = textOf(`${n.name}@${n.version}`);
    assert.doesNotMatch(t, /SPDXVersion:/, `${n.name} shows its LICENSE.spdx as its licence`);
    assert.match(t, /Permission is hereby granted/, `${n.name} lacks its MIT text`);
  }
});

test("⛔ every supplied text opens with where it came from — the screen shows the source, not just the words", () => {
  const keys = Object.keys(config.supply);
  assert.ok(keys.length >= 50, `only ${keys.length} supplied texts`);
  for (const key of keys) {
    const row = config.supply[key];
    const n = NOTICES.find((x) => `${x.name}@${x.version}` === key);
    assert.ok(n, `supply ${key} is for nothing in the notices`);
    assert.equal((n as { supplied?: string }).supplied, `${row.source}, read ${row.read}`, key);
    const t = textOf(key);
    assert.ok(t.startsWith(`[Supplied license text. ${row.source}. Read ${row.read}.]`), `${key}: no provenance at the top of its text`);
    for (const f of row.fetched ?? []) {
      assert.ok(t.includes(`[${f.url}]`), `${key}: ${f.url} not shown`);
      assert.ok(t.includes(readFileSync(join(REPO, f.file), "utf8").trim()), `${key}: ${f.file}'s text is not on the screen`);
    }
  }
});

test("⛔ every fetched text is the bytes recorded when it was fetched, from the project's own repository", () => {
  for (const [key, row] of Object.entries(config.supply)) {
    for (const f of row.fetched ?? []) {
      assert.equal(createHash("sha256").update(readFileSync(join(REPO, f.file))).digest("hex"), f.sha256, `${key}: ${f.file}`);
      assert.match(f.url, /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\//, `${key}: ${f.url}`);
      assert.ok(f.url.includes(`/${f.ref}/`), `${key}: the URL is not at the recorded ref ${f.ref}`);
    }
  }
});

test("⛔ nothing under tools/notices-texts/ is unclaimed — a text no entry uses is a stale claim", () => {
  const claimed = new Set<string>([
    ...Object.values(config.supply).flatMap((r) => r.textFiles ?? []),
    ...vendored.assets.flatMap((a) => a.licenseFiles ?? (a.licenseFile ? [a.licenseFile] : [])),
  ]);
  const root = join(REPO, "tools/notices-texts");
  const onDisk: string[] = [];
  for (const d of readdirSync(root)) for (const f of readdirSync(join(root, d))) if (statSync(join(root, d, f)).isFile()) onDisk.push(`tools/notices-texts/${d}/${f}`);
  assert.ok(onDisk.length >= 50, `only ${onDisk.length} files`);
  assert.deepEqual(onDisk.filter((f) => !claimed.has(f)), []);
  assert.deepEqual([...claimed].filter((f) => f.startsWith("tools/notices-texts/") && !onDisk.includes(f)), [], "a claimed text that is not there");
});

test("⛔ the objc2 family: its own LICENSE.md, THEN SPDX's standard text of each licence the crate declares — and no other", () => {
  const ALL = ["Zlib", "Apache-2.0", "MIT"];
  const family = NOTICES.filter((n) => config.supply[`${n.name}@${n.version}`]?.fetched?.[0]?.url.includes("/madsmtm/objc2/"));
  assert.equal(family.length, 20, family.map((n) => n.name).join(" "));
  const own = readFileSync(join(REPO, "tools/notices-texts/objc2@0.6.4/LICENSE.md"), "utf8").trim();
  for (const n of family) {
    const t = textOf(`${n.name}@${n.version}`);
    const declared = n.license.split(/\s+OR\s+/);
    assert.ok(t.includes(own), `${n.name}: its LICENSE.md is not on the screen`);
    for (const id of ALL) {
      const at = t.indexOf(`── ${id}: the standard text of this license as published by SPDX, not a file from this project (spdx/license-list-data v3.29.0, commit `);
      if (!declared.includes(id)) {
        assert.equal(at, -1, `${n.name} (${n.license}) shows the ${id} text`);
        continue;
      }
      assert.ok(at > t.indexOf(own), `${n.name}: the ${id} text is missing or comes before the project's own file`);
      const body = readFileSync(join(REPO, `tools/notices-texts/spdx-license-list-data@v3.29.0/${id}.txt`), "utf8").trim();
      assert.ok(t.slice(at).includes(body), `${n.name}: the ${id} heading is not followed by SPDX's ${id} text`);
    }
  }
  assert.deepEqual(family.filter((n) => n.license === "MIT").map((n) => n.name).sort(), ["block2", "objc2", "objc2-encode", "objc2-foundation"], "LICENSE.md: these four are MIT only");
  const sel = NOTICES.find((n) => n.name === "selectors")!;
  assert.ok(!textOf(`selectors@${sel.version}`).includes("published by SPDX"), "selectors keeps Servo's own MPL-2.0 text alone");
});

test("⛔ the Rust standard library — linked into the binary, in no dependency tree — is attributed", () => {
  const std = NOTICES.find((n) => n.name === "Rust standard library");
  assert.ok(std, "no entry for the Rust standard library");
  assert.equal(std.source, "vendored");
  const t = textOf(`Rust standard library@${std.version}`);
  assert.match(t, /── LICENSE-APACHE ──/);
  assert.match(t, /── LICENSE-MIT ──/);
  assert.match(t, /── Unicode-3\.0\.txt ──/, "core's Unicode tables carry their own licence");
  assert.match(t, /^\[The Rust standard library/, "where the texts came from is on the screen");
});

test("⛔ the dialog shows the WHOLE text, provenance line included — it renders LICENSE_TEXTS[textIndex] verbatim", () => {
  // ⚠ HelpDialogs.tsx is vendored from the support hub and there is no DOM here to render it in, so
  // this pins the two lines that decide what a row shows. If the hub ever trims, summarises or
  // drops the first line, this fails and the provenance needs another home.
  const src = readFileSync(join(REPO, "src/licensing/ui/HelpDialogs.tsx"), "utf8");
  assert.ok(src.includes("const text = n.textIndex === null ? null : mod.LICENSE_TEXTS[n.textIndex];"));
  assert.ok(src.includes('{isOpen && text && <pre className="ack-text">{text}</pre>}'));
});

test("⛔ the words SEQUENCE puts on the Acknowledgements screen say 'license' — one spelling family-wide (decided 2026-10-13)", () => {
  // Only what this repository writes: each `supplied` line, each provenance part, each heading and the
  // Rust standard library's source line. A third party's own text is reproduced verbatim, whatever its
  // spelling, and is not checked (one Apache text says "other licences" — that stays).
  const lines = LICENSE_TEXTS.flatMap((t) => t.split("\n"));
  const ours = [
    ...NOTICES.map((n) => (n as { supplied?: string }).supplied ?? ""),
    ...lines.filter((l) => l.startsWith("[Supplied ") || l.startsWith("── ") || l.startsWith("[The Rust standard library")),
  ];
  assert.ok(ours.filter((l) => l.startsWith("[Supplied license text. ")).length >= 30, "the provenance parts were not found — the reader is broken");
  assert.ok(ours.filter((l) => /^── \S+: the standard text of this license /.test(l)).length >= 3, "the SPDX headings were not found");
  assert.ok(ours.some((l) => l.startsWith("[The Rust standard library")), "the Rust standard library's source line was not found");
  assert.deepEqual(ours.filter((l) => /licence/i.test(l)), []);
});
