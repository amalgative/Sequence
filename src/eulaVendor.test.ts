import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { EULA } from "./licensing/eula.ts";

/**
 * ⚠⚠ **THE VENDORED DOCUMENT, READ — not trusted.** `src/licensing/eula.ts` is generated in
 * amalgative-support (`licence/eula/build.mjs`) from ONE product table with THREE outputs and
 * vendored here by a sync keyed on `package.json`'s name. Every step of that can put the wrong
 * product's document in this build.
 *
 * ⛔⛔ **FROM 0.6.4 IT IS AN OPEN-SOURCE LICENCE, NOT AN AGREEMENT** (decided 2026-10-10: nothing
 * at all at start-up). Sequence's record in `licence/eula/products.json` says
 * `"licence": { "kind": "open", … }`, so nothing is accepted against it and nothing expires. The
 * three failures this file has always told apart still apply, to a licence:
 *
 * 1. **The wrong PRODUCT's document** — or the beta AGREEMENT back, which for Sequence would
 *    reinstate an agreement screen and an expiry on the first launch after a sync.
 * 2. **The hash does not describe the text** — a hand-edit or a corrupt copy.
 * 3. **STALE, and internally perfect** — ⚠ a recomputed digest CANNOT see this; only a
 *    written-down expectation can.
 *
 * Owed to the Draft and Redline sessions, which found (2)+(3) and (1) respectively.
 */

/** ⚠ Update ONLY when re-vendoring deliberately, and quote the hub commit. Bumping this to silence a
 *  red test defeats the entire point. */
const EXPECTED = {
  id: "amalgative-sequence-licence",
  product: "Amalgative Sequence",
  // amalgative-support@6a26dba (branch licence/open-source-mode) — Apache-2.0, decided 2026-10-10. The
  // hub pins the text to the ASF's own file (apache.org/licenses/LICENSE-2.0.txt, 11358 bytes), and
  // this is that file's well-known digest — recomputed over the vendored text with node:crypto and
  // checked against the file fetched from apache.org, not typed from a failure message.
  spdx: "Apache-2.0",
  sha256: "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
  //
  // Superseded pins:
  //   daff4b6d… amalgative-support@f368277 — the undecided placeholder, live for an afternoon
  // and the beta AGREEMENT this file held until 2026-10-10, kept as the record:
  //   655050c7… amalgative-support@63c0890 — §8 "automatic" (Sequence's silent update check)
  //   1576c890… amalgative-support@8d1951a — §8's manual "never checks on its own"
  //   359cd9a3… amalgative-support@cd6b07a — the agreement's only version is its revision date
  //   66299f26… amalgative-licence@93c7534 — the batched Sequence + Redline rename
};

test("⛔⛔ this is OUR document, and it is an OPEN LICENCE — not an agreement, not another product's", () => {
  assert.equal(EULA.product, EXPECTED.product, "a DIFFERENT product's document is vendored here");
  assert.equal(EULA.id, EXPECTED.id, "the document id is not this product's licence");
  assert.equal(EULA.kind, "open", "the beta agreement is back — it would reinstate the start-up screen and the expiry");
  assert.equal(EULA.spdx, EXPECTED.spdx);
});

test("⚠ the declared sha256 actually describes the text", () => {
  const actual = createHash("sha256").update(EULA.markdown, "utf8").digest("hex");
  assert.equal(actual, EULA.sha256, "the vendored file's hash does not match its own text — hand-edited or corrupt");
});

test("⚠⚠ and it is the licence we EXPECT — the only check that catches a stale-but-perfect file", () => {
  assert.equal(
    EULA.sha256,
    EXPECTED.sha256,
    "the vendored licence is internally consistent but is NOT the one this build was written against. " +
      "Re-run the hub's licence/tools/sync.mjs, then update EXPECTED here with the commit that generated it.",
  );
});

test("⛔ LICENSE at the repository root IS the licence the app shows — byte for byte", () => {
  // `tools/sync.mjs` writes both from one generated file; this catches a hand-edit to either here,
  // where the hub's `--check` does not run.
  const root = readFileSync(new URL("../LICENSE", import.meta.url), "utf8");
  assert.equal(root, EULA.markdown, "LICENSE and src/licensing/eula.ts disagree");
});
