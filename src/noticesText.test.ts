import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error — untyped tool module, imported so the REAL rules are tested
import { isLicenseFileName, licenseFileNames, licenseParts, buildTextTable, joinParts, fileHeading } from "../tools/noticesText.mjs";
// @ts-expect-error — untyped tool module
import { applySupplies, missingTexts, provenancePart, standardHeading, licenceIds } from "../tools/noticesSupply.mjs";

/**
 * ⛔ THE ACKNOWLEDGEMENTS SCREEN MUST REPRODUCE EVERY LICENCE FILE (2026-10-07).
 * 58 of 514 entries showed no text: the name pattern missed `LICENSE_MIT` / `LICENSE_APACHE-2.0`
 * (Tauri) and `COPYRIGHT*` (cesu8), `licenseText()` kept only the FIRST file (so a dual-licensed
 * crate lost one licence and a NOTICE could be dropped), and packages shipping no file at all had
 * nothing. These drive the rules in `tools/noticesText.mjs` and `tools/noticesSupply.mjs`.
 */

test("⛔ licence file names: the underscore and COPYRIGHT spellings count; SPDX records and code do not", () => {
  for (const yes of ["LICENSE", "LICENCE", "COPYING", "NOTICE", "LICENSE-MIT", "LICENSE.md", "license-apache-2.0", "LICENSE_MIT", "LICENSE_APACHE-2.0", "COPYRIGHT", "COPYRIGHT-RUST.txt", "NOTICE.txt"]) {
    assert.equal(isLicenseFileName(yes), true, yes);
  }
  for (const no of ["LICENSE.spdx", "license.rs", "licence.js", "README.md", "LICENSES", "LICENSEfoo", "COPYRIGHTS", "CHANGELOG.md", "my-LICENSE"]) {
    assert.equal(isLicenseFileName(no), false, no);
  }
});

test("⛔ every licence file, in a FIXED order that does not depend on readdir or the locale", () => {
  const shuffled = ["README.md", "LICENSE-MIT", "NOTICE", "license-apache", "LICENSE-APACHE", "src"];
  const want = ["LICENSE-APACHE", "LICENSE-MIT", "NOTICE", "license-apache"]; // code-unit order: upper before lower
  assert.deepEqual(licenseFileNames(shuffled), want);
  assert.deepEqual(licenseFileNames([...shuffled].reverse()), want, "the same answer whatever order the directory lists in");
});

test("⛔ one file is its body alone; several are each under its own heading; empty files drop out", () => {
  assert.deepEqual(licenseParts([{ name: "LICENSE", body: "\n  MIT text \n" }]), ["MIT text"], "single file: byte-for-byte the old text, trimmed");
  assert.deepEqual(
    licenseParts([
      { name: "LICENSE-APACHE", body: "Apache" },
      { name: "LICENSE-MIT", body: "MIT (c) X" },
      { name: "NOTICE", body: "Notice from Y" },
    ]),
    [fileHeading("LICENSE-APACHE"), "Apache", fileHeading("LICENSE-MIT"), "MIT (c) X", fileHeading("NOTICE"), "Notice from Y"],
    "dual licence + NOTICE: ALL three reproduced (Apache-2.0 §4(d))",
  );
  assert.deepEqual(licenseParts([{ name: "LICENSE", body: "  " }, { name: "COPYING", body: "GPL" }]), ["GPL"], "an empty file is not a licence");
  assert.deepEqual(licenseParts([]), []);
});

test("⚠ a file's OWN heading is used, and is kept even when it is the only file", () => {
  assert.deepEqual(licenseParts([{ name: "MIT.txt", heading: "── MIT: standard ──", body: "MIT" }]), ["── MIT: standard ──", "MIT"], "one file with a heading keeps it");
  assert.deepEqual(
    licenseParts([{ name: "LICENSE.md", body: "own" }, { name: "MIT.txt", heading: "── MIT: standard ──", body: "MIT" }]),
    [fileHeading("LICENSE.md"), "own", "── MIT: standard ──", "MIT"],
  );
});

test("⛔ the text table stores each part once and rebuilds every text exactly", () => {
  const apache = "A".repeat(50);
  const entries: { parts: string[]; textIndex?: number | null }[] = [
    { parts: [fileHeading("LICENSE-APACHE"), apache, fileHeading("LICENSE-MIT"), "MIT (c) one"] },
    { parts: [fileHeading("LICENSE-APACHE"), apache, fileHeading("LICENSE-MIT"), "MIT (c) two"] },
    { parts: [fileHeading("LICENSE-APACHE"), apache, fileHeading("LICENSE-MIT"), "MIT (c) one"] },
    { parts: [] },
  ];
  const { parts, texts } = buildTextTable(entries);
  assert.equal(parts.filter((p: string) => p === apache).length, 1, "the Apache body is stored ONCE");
  assert.equal(texts.length, 2, "identical texts share one index");
  assert.equal(entries[0].textIndex, entries[2].textIndex);
  assert.notEqual(entries[0].textIndex, entries[1].textIndex, "a different MIT line is a different text");
  assert.equal(entries[3].textIndex, null);
  for (const e of entries.slice(0, 3)) assert.equal(joinParts(parts, texts[e.textIndex as number]), e.parts.join("\n\n"));
});

/* -- supplied texts -------------------------------------------------------------------------- */

const FILE = "tools/notices-texts/objc2@0.6.4/LICENSE.md";
const row = (over: Record<string, unknown> = {}) => ({
  textFiles: [FILE],
  fetched: [{ file: FILE, url: "https://raw.githubusercontent.com/madsmtm/objc2/abc/LICENSE.md", ref: "abc", sha256: "good" }],
  source: "LICENSE.md from github.com/madsmtm/objc2 at commit abc",
  read: "2026-10-07",
  ...over,
});
const io = (files: Record<string, { body: string; sha: string }>) => ({
  exists: (f: string) => f in files,
  read: (f: string) => files[f].body,
  sha256: (f: string) => files[f].sha,
});
const entry = (parts: string[] = []) => ({ name: "objc2", version: "0.6.4", source: "cargo", parts } as { name: string; version: string; source: string; parts: string[]; supplied?: string });

test("⛔ a supplied text fills the entry — its provenance FIRST, so the screen shows where it came from", () => {
  const e = entry();
  const out = applySupplies(new Map([["objc2@0.6.4", e]]), { supply: { "objc2@0.6.4": row() } }, io({ [FILE]: { body: "# License\nMIT", sha: "good" } }));
  assert.deepEqual(out.problems, []);
  assert.equal(out.supplied, 1);
  assert.equal(e.parts.length, 2);
  assert.match(e.parts[0], /^\[Supplied license text\. LICENSE\.md from github\.com\/madsmtm\/objc2 at commit abc\. Read 2026-10-07\.\]/);
  assert.match(e.parts[0], /raw\.githubusercontent\.com\/madsmtm\/objc2\/abc\/LICENSE\.md/, "the URL is on the screen");
  assert.equal(e.parts[1], "# License\nMIT");
  assert.equal(e.supplied, "LICENSE.md from github.com/madsmtm/objc2 at commit abc, read 2026-10-07");
});

test("⛔ Draft's inline `text` form works too", () => {
  const e = entry();
  const out = applySupplies(new Map([["objc2@0.6.4", e]]), { supply: { "objc2@0.6.4": { text: " MIT ", source: "s", read: "r" } } }, io({}));
  assert.deepEqual(out.problems, []);
  assert.deepEqual(e.parts, [provenancePart({ source: "s", read: "r" }), "MIT"]);
});

test("⛔ a supply NEVER overrides a text the package ships", () => {
  const e = entry(["the package's own LICENSE"]);
  const out = applySupplies(new Map([["objc2@0.6.4", e]]), { supply: { "objc2@0.6.4": row() } }, io({ [FILE]: { body: "x", sha: "good" } }));
  assert.equal(out.problems.length, 1);
  assert.match(out.problems[0], /no longer needed/);
  assert.deepEqual(e.parts, ["the package's own LICENSE"], "untouched");
});

test("⛔ a committed text that no longer matches its recorded sha256 is refused", () => {
  const e = entry();
  const out = applySupplies(new Map([["objc2@0.6.4", e]]), { supply: { "objc2@0.6.4": row() } }, io({ [FILE]: { body: "edited by hand", sha: "bad" } }));
  assert.equal(out.problems.length, 1);
  assert.match(out.problems[0], /does not match the sha256/);
  assert.deepEqual(e.parts, [], "nothing supplied from a file that fails its check");
});

test("⛔ provenance is required: no source, no read, no fetched record, a missing file, or both forms — each refused", () => {
  const cases: [string, Record<string, unknown>, Record<string, { body: string; sha: string }>, RegExp][] = [
    ["no source", row({ source: "" }), { [FILE]: { body: "x", sha: "good" } }, /needs source/],
    ["no read", row({ read: undefined }), { [FILE]: { body: "x", sha: "good" } }, /needs read/],
    ["no text at all", row({ textFiles: [] }), {}, /needs text or textFiles/],
    ["both forms", row({ text: "MIT" }), { [FILE]: { body: "x", sha: "good" } }, /not both/],
    ["no fetched record", row({ fetched: [] }), { [FILE]: { body: "x", sha: "good" } }, /no complete "fetched" record/],
    ["fetched record without url", row({ fetched: [{ file: FILE, ref: "abc", sha256: "good" }] }), { [FILE]: { body: "x", sha: "good" } }, /no complete "fetched" record/],
    ["file gone", row(), {}, /not in the repository/],
    ["a fetched record nothing uses", row({ fetched: [...row().fetched, { file: "x", url: "u", ref: "r", sha256: "s" }] }), { [FILE]: { body: "x", sha: "good" } }, /which textFiles does not list/],
    ["an empty file", row(), { [FILE]: { body: "  ", sha: "good" } }, /empty/],
  ];
  for (const [what, r, files, want] of cases) {
    const e = entry();
    const out = applySupplies(new Map([["objc2@0.6.4", e]]), { supply: { "objc2@0.6.4": r } }, io(files));
    assert.equal(out.problems.length, 1, what);
    assert.match(out.problems[0], want, what);
    assert.equal(out.supplied, 0, what);
    assert.deepEqual(e.parts, [], `${what}: nothing supplied`);
  }
});

/* -- standard texts beside a project's own file (decided 2026-10-07: add the standard texts) ---------- */

const SPDX_SHA = "31ba1a50e5397e00a304dbadc76531740e89ee48";
const std = (id: string, over: Record<string, unknown> = {}) => ({
  file: `tools/notices-texts/spdx-license-list-data@v3.29.0/${id}.txt`,
  url: `https://raw.githubusercontent.com/spdx/license-list-data/${SPDX_SHA}/text/${id}.txt`,
  ref: SPDX_SHA,
  tag: "v3.29.0",
  standard: id,
  sha256: `sha-${id}`,
  ...over,
});
const stdRow = (recs: ReturnType<typeof std>[], over: Record<string, unknown> = {}) =>
  row({ textFiles: [FILE, ...recs.map((r) => r.file)], fetched: [...row().fetched, ...recs], ...over });
const stdFiles = (...ids: string[]) => ({
  [FILE]: { body: "# License\ntrio-licensed under the Zlib, Apache-2.0 or MIT license", sha: "good" },
  ...Object.fromEntries(ids.map((id) => [std(id).file, { body: `standard ${id} text`, sha: `sha-${id}` }])),
});
const declared = (license: string) => ({ ...entry(), license });

test("⛔ the standard texts FOLLOW the project's own file, each headed as SPDX's standard text — not the project's", () => {
  const e = declared("Zlib OR Apache-2.0 OR MIT");
  const recs = [std("Zlib"), std("Apache-2.0"), std("MIT")];
  const out = applySupplies(new Map([["objc2@0.6.4", e]]), { supply: { "objc2@0.6.4": stdRow(recs) } }, io(stdFiles("Zlib", "Apache-2.0", "MIT")));
  assert.deepEqual(out.problems, []);
  assert.deepEqual(e.parts.slice(1), [
    fileHeading("LICENSE.md"), "# License\ntrio-licensed under the Zlib, Apache-2.0 or MIT license",
    standardHeading(recs[0]), "standard Zlib text",
    standardHeading(recs[1]), "standard Apache-2.0 text",
    standardHeading(recs[2]), "standard MIT text",
  ]);
  const h = standardHeading(recs[2]);
  assert.match(h, /^── MIT: the standard text of this license as published by SPDX, not a file from this project /);
  assert.ok(h.includes("spdx/license-list-data v3.29.0") && h.includes(`commit ${SPDX_SHA}`) && h.includes(recs[2].url), h);
});

test("⛔ a standard text is refused: wrong repository, wrong id, wrong commit, no tag, a licence the package does not declare, or no project file", () => {
  const cases: [string, string, ReturnType<typeof std>[], RegExp, Record<string, unknown>?][] = [
    ["not SPDX's repository", "MIT", [std("MIT", { url: `https://raw.githubusercontent.com/someone/license-list-data/${SPDX_SHA}/text/MIT.txt` })], /is not text\/MIT\.txt in spdx\/license-list-data/],
    ["another licence's file", "MIT", [std("MIT", { url: `https://raw.githubusercontent.com/spdx/license-list-data/${SPDX_SHA}/text/Zlib.txt` })], /is not text\/MIT\.txt/],
    ["a URL at another commit", "MIT", [std("MIT", { url: `https://raw.githubusercontent.com/spdx/license-list-data/${"0".repeat(40)}/text/MIT.txt` })], /at commit 31ba1a50/],
    ["no tag", "MIT", [std("MIT", { tag: undefined })], /records no license-list-data tag/],
    ["Apache-2.0 under an MIT-only crate", "MIT", [std("MIT"), std("Apache-2.0")], /standard Apache-2\.0 text, but the package declares "MIT"/],
    ["only standard texts", "MIT", [std("MIT")], /BESIDE the project's own licence file, never instead of it/, { textFiles: [std("MIT").file], fetched: [std("MIT")] }],
  ];
  for (const [what, license, recs, want, over] of cases) {
    const e = declared(license);
    const out = applySupplies(new Map([["objc2@0.6.4", e]]), { supply: { "objc2@0.6.4": stdRow(recs, over) } }, io(stdFiles("MIT", "Apache-2.0", "Zlib")));
    assert.equal(out.problems.length, 1, what);
    assert.match(out.problems[0], want, what);
    assert.deepEqual(e.parts, [], `${what}: nothing supplied`);
  }
});

test("⚠ the licence ids an expression names — OR, AND, WITH, slashes and parentheses are not ids", () => {
  assert.deepEqual([...licenceIds("Zlib OR Apache-2.0 OR MIT")], ["Zlib", "Apache-2.0", "MIT"]);
  assert.deepEqual([...licenceIds("(MIT/Apache-2.0) AND Unicode-3.0")], ["MIT", "Apache-2.0", "Unicode-3.0"]);
  assert.deepEqual([...licenceIds("Apache-2.0 WITH LLVM-exception")], ["Apache-2.0", "LLVM-exception"]);
  assert.deepEqual([...licenceIds(undefined)], []);
});

test("⚠ a supply for a version no longer in the tree WARNS (2026-10-07) — it does not fail", () => {
  const out = applySupplies(new Map(), { supply: { "objc2@0.6.3": row() } }, io({}));
  assert.deepEqual(out.problems, []);
  assert.equal(out.warnings.length, 1);
  assert.match(out.warnings[0], /objc2@0\.6\.3.*not in the dependency tree/);
});

test("⛔ an entry left with no text at all FAILS the run, and names the tool that fetches one", () => {
  const entries = new Map([
    ["a@1", { name: "a", version: "1", source: "npm", parts: ["MIT"] }],
    ["b@2", { name: "b", version: "2", source: "cargo", parts: [] }],
    ["c@3", { name: "c", version: "3", source: "cargo" }],
  ]);
  const out = missingTexts(entries);
  assert.equal(out.length, 2);
  assert.match(out[0], /^b@2 \(cargo\): no licence text/);
  assert.match(out[0], /node tools\/notices-fetch\.mjs "b@2"/);
  assert.match(out[1], /^c@3/);
});
