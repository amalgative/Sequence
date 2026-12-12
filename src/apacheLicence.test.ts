import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EULA } from "./licensing/eula.ts";
import { sequenceHost } from "./licensing/sequenceHost";
import { HelpDialog } from "./licensing/ui/HelpDialogs";

/**
 * ## SEQUENCE IS APACHE-2.0 — decided 2026-10-10, for all three applications
 *
 * What an Apache-2.0 release has to carry, held in one place: the licence text EXACTLY, the
 * `NOTICE` §4(d) points a redistributor at, the licence declared where package tooling reads it,
 * and no beta agreement ("All rights reserved") left reachable in the application.
 *
 * ⚠ The wording of `NOTICE` and `README.md` is not lawyer-reviewed (2026-10-10).
 */
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

/** The ASF's own file, https://www.apache.org/licenses/LICENSE-2.0.txt — its well-known digest. */
const ASF_APACHE_SHA256 = "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30";

test("⛔⛔ LICENSE is the Apache License 2.0 BYTE FOR BYTE — the ASF's file, and word for word the SPDX text", () => {
  const licence = read("LICENSE");
  assert.equal(createHash("sha256").update(licence, "utf8").digest("hex"), ASF_APACHE_SHA256, "LICENSE is not the ASF's Apache-2.0 file, unedited");
  assert.equal(Buffer.byteLength(licence, "utf8"), 11358);
  // An INDEPENDENT reading of the same words: the SPDX list's copy, already vendored for the notices.
  // It reflows the whitespace, so the comparison is word by word — and it must cover every word.
  const spdx = read("tools/notices-texts/spdx-license-list-data@v3.29.0/Apache-2.0.txt");
  const words = (s: string) => s.split(/\s+/).filter(Boolean);
  assert.ok(words(spdx).length > 1500, "the SPDX reference is not the licence — the comparison would prove nothing");
  assert.deepEqual(words(licence), words(spdx), "LICENSE's words differ from the SPDX Apache-2.0 text");
});

test("⛔ Help ▸ Licence shows THOSE bytes — one source, the compiled-in licence the sync wrote LICENSE from", () => {
  assert.equal(EULA.spdx, "Apache-2.0");
  assert.equal(EULA.markdown, read("LICENSE"));
  const out = renderToStaticMarkup(createElement(HelpDialog, { kind: "eula", host: sequenceHost, onClose: () => {} }));
  const pre = /<pre class="eula-plain">([\s\S]*?)<\/pre>/.exec(out)?.[1];
  assert.ok(pre, "the Licence dialog rendered no licence text");
  // React writes one extra newline after <pre> when the content starts with one; the browser drops it.
  const shown = pre.replace(/^\n/, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
  assert.equal(shown, read("LICENSE"), "the dialog's text is not LICENSE's");
});

test("⛔ NOTICE exists, names the product and its copyright, and points at the third-party notices (§4(d))", () => {
  assert.ok(existsSync(new URL("../NOTICE", import.meta.url)), "no NOTICE at the repository root");
  const notice = read("NOTICE");
  assert.match(notice, /^Amalgative Sequence\nCopyright 2026 Amalgative LLC\n/);
  assert.match(notice, /src\/generated\/notices\.ts/);
  assert.match(notice, /Help > Acknowledgements/);
  assert.ok(existsSync(new URL("./generated/notices.ts", import.meta.url)), "NOTICE points at a file that does not exist");
});

test("⛔ the licence is declared where package tooling reads it — package.json and Cargo.toml — and package.json stays private", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.license, "Apache-2.0");
  assert.equal(pkg.private, true, "declaring a licence must not make the package publishable to npm");
  const cargo = read("src-tauri/Cargo.toml");
  const pkgSection = /^\[package\]\n([\s\S]*?)(?=^\[)/m.exec(cargo)?.[1] ?? "";
  assert.match(pkgSection, /^license = "Apache-2\.0"$/m, "Cargo.toml's [package] declares no Apache-2.0 licence");
});

test("⛔⛔ no beta agreement is reachable: the compiled-in document is the licence, and About reserves no rights", () => {
  assert.equal(EULA.kind, "open");
  assert.doesNotMatch(EULA.markdown, /BETA TEST LICENSE AGREEMENT|All rights reserved/i);
  const about = renderToStaticMarkup(createElement(HelpDialog, { kind: "about", host: sequenceHost, onClose: () => {} }));
  assert.doesNotMatch(about, /All rights reserved/i);
  assert.match(about, /Apache License 2\.0 \(Apache-2\.0\)/, "control: the About box rendered, and names the licence");
});
