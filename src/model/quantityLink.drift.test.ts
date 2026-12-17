/**
 * The EIGHTH vendored coupling, checked — §14.4 / §18.3's quantity link.
 *
 * ⚠ **There are NINE couplings as of 2026-08-04**, not the eight `../../../CLAUDE.md` lists: the
 * ninth is §16.2's schedule status, which runs the other way (this repo authors, Build vendors)
 * and is checked by `scheduleStatus.drift.test.ts` beside this file. That list has not been
 * updated because no session since has been able to see the workspace root.
 *
 * `../../../CLAUDE.md` lists eight schema-vendoring couplings. Seven of them are now
 * guarded by a real drift test: `comment.test.ts` and `vendorDrift.test.ts` in
 * the Server repo cover the ones with a server on one end. **This one has
 * no server on either end** — it joins two PRODUCTS, the quantities app authoring and
 * this repo vendoring — so its test could only ever live here.
 *
 * ## ⚠⚠ Why the stakes are higher here than on any of the other seven
 *
 * **There is no passthrough.** Every other vendored schema validates the invariants
 * and `.passthrough()`es the payload, so the vendoring side can lag a field without
 * anything breaking. `QuantityLinkDocumentSchema` is `.strict()` all the way down,
 * deliberately — a number, a unit, a sentence and an identity are all things both
 * sides must agree about. The consequence is that **a field added on Build's side and
 * not mirrored here does not degrade, it REFUSES**: `.strict()` rejects the unknown
 * key, `readQuantityLinkDocument` returns a refusal, and every import of every
 * document stops working at once.
 *
 * That failure is invisible from inside either repo — Build's tests stay green,
 * Sequence's stay green, and the seam breaks the first time somebody exports. This file
 * is the thing that says so, at the moment the field is added rather than at the
 * moment a drafter tries to use it.
 *
 * ⚠ **Read as TEXT, and only literals are compared.** Importing Build's modules would
 * mean resolving its dependency tree from this repo's `node_modules`; the same
 * decision, for the same reason, as the drift tests in the servers repo.
 *
 * ⚠ **SKIPS when the sibling checkout is absent**, so CI and a bare clone stay green.
 * The drift happens on a developer's machine, where both repos are present.
 *
 * ⚠ **Direction: BUILD authors, this repo vendors.** A failure here is a change that
 * started in Build and has not arrived yet — the work is in THIS repo. That is the
 * opposite of the servers repo's coupling (4), and getting it backwards means
 * "fixing" Build to match a consumer, which is the one thing the ownership rule
 * exists to prevent. §18.3 settles it: *"Build owns the quantity, because it is
 * derived from geometry; Sequence owns the duration and the cost."*
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { siblingPath } from "./siblingRepo";
import {
  ExportedLinkSchema,
  LINK_MEASURES,
  QUANTITY_LINK_SCHEMA_VERSION,
  QuantityLinkDocumentSchema,
} from "./quantityLink";

/**
 * ⚠⚠ **The sibling lookup lives in `siblingRepo.ts` and is SHARED** with
 * `scheduleStatus.drift.test.ts`. Read its header before changing how a sibling is
 * found — a second copy of this is what let a coupling skip silently next door.
 */
const sibling = siblingPath;

/**
 * ⚠ BIM's `.amqty` contract now lives inside Draft's lazy BIM workspace (`Draft/src/bim/...`).
 * `Draft` is resolved automatically via `normaliseRepoDir("Amalgative Draft")`, or via
 * `sibling-repos.local.json` when checked out under another folder name.
 */
const BUILD_DOC = "Draft/src/bim/io/quantityLink.ts";
const BUILD_MEASURES = "Draft/src/bim/element/quantityLink.ts";

/** The skip reason: where it looked, and how a machine that HAS the checkout makes these run. */
const absent = (relative: string) =>
  `the Draft checkout is not present at ${sibling(relative)} — on a machine that has it, ` +
  "map the key `Draft` in sibling-repos.local.json";

function readSibling(relative: string): string | null {
  try {
    return readFileSync(sibling(relative), "utf8");
  } catch {
    return null;
  }
}

const squash = (s: string) => s.replace(/\s+/g, "");

/** The property names declared on a `readonly`-style interface body. */
function interfaceFields(source: string, name: string): string[] {
  const start = source.indexOf(`export interface ${name} {`);
  if (start < 0) return [];
  const body = source.slice(start, source.indexOf("\n}", start));
  return [...body.matchAll(/^\s*readonly\s+([A-Za-z0-9_]+)\??\s*:/gm)].map((m) => m[1]!);
}

test("⚠⚠ (8) every field Build EXPORTS is one this schema accepts — `.strict()` refuses the rest", (t) => {
  const src = readSibling(BUILD_DOC);
  if (src === null) return t.skip(absent(BUILD_DOC));

  const theirs = interfaceFields(src, "ExportedLink");
  assert.ok(theirs.length > 0, "could not find Build's `ExportedLink` interface — this test has gone blind");

  const ours = Object.keys(ExportedLinkSchema.shape);
  for (const field of theirs) {
    assert.ok(
      ours.includes(field),
      `Build's ExportedLink declares \`${field}\` and this schema does not. ` +
        "There is NO passthrough here: `.strict()` refuses the whole document, so every " +
        "import breaks — not just this field. Mirror it, or make it an EXPLICIT passthrough.",
    );
  }
});

test("⚠ (8) and nothing here accepts a field Build does not send", (t) => {
  // The other direction, which fails more quietly: a field this repo validates and
  // Build never writes is a required key no document has, so `.strict()` refuses
  // every document for the opposite reason. Optional fields are exempt.
  const src = readSibling(BUILD_DOC);
  if (src === null) return t.skip(absent(BUILD_DOC));

  const theirs = new Set(interfaceFields(src, "ExportedLink"));
  for (const [field, schema] of Object.entries(ExportedLinkSchema.shape)) {
    if (schema.isOptional()) continue;
    assert.ok(theirs.has(field), `this schema requires \`${field}\` and Build's ExportedLink does not declare it`);
  }
});

test("⚠⚠ (8) the SCHEMA VERSION has not drifted", (t) => {
  const src = readSibling(BUILD_DOC);
  if (src === null) return t.skip(absent(BUILD_DOC));
  assert.ok(
    src.includes(`QUANTITY_LINK_SCHEMA_VERSION = ${QUANTITY_LINK_SCHEMA_VERSION}`),
    `Build's QUANTITY_LINK_SCHEMA_VERSION no longer matches this repo's ${QUANTITY_LINK_SCHEMA_VERSION}`,
  );
});

test("⚠⚠ (8) the MEASURE vocabulary is duplicated and must stay identical", (t) => {
  // `measure` is a `z.enum(LINK_MEASURES)` on both sides. A measure Build learns to
  // export and this repo has never heard of is refused at the enum rather than at
  // `.strict()` — a different error, the same dead import.
  const src = readSibling(BUILD_MEASURES);
  if (src === null) return t.skip(absent(BUILD_MEASURES));
  assert.ok(
    squash(src).includes(squash(`LINK_MEASURES = [${LINK_MEASURES.map((m) => `"${m}"`).join(", ")}] as const`)),
    `Build's LINK_MEASURES no longer matches this repo's: ${LINK_MEASURES.join(", ")}`,
  );
});

/**
 * ⚠⚠ **The property the tests above exist to protect, asserted directly.**
 *
 * Without this, all four could pass against a schema that had quietly gained a
 * `.passthrough()` — at which point drift stops being detectable at all, because an
 * unmirrored field would sail through instead of refusing. `../../../CLAUDE.md` is
 * explicit that a future Build-only field "should arrive as an *explicit* passthrough
 * rather than by quietly widening the schema", and this is what makes "quietly"
 * impossible.
 */
test("⚠⚠ (8) the schema is STRICT — an unknown field is refused, not ignored", () => {
  const good = {
    schemaVersion: QUANTITY_LINK_SCHEMA_VERSION,
    project: { name: "Riverside", number: "24-118" },
    links: [
      {
        id: "qlk_1",
        name: "Ground slab",
        measure: "volume" as const,
        value: 42.5,
        unit: "m³",
        basisText: "gross volume including openings",
        elementCount: 3,
        phase: "Substructure",
      },
    ],
  };
  // The control: the shape as Build writes it is accepted.
  assert.equal(QuantityLinkDocumentSchema.safeParse(good).success, true, "the control failed — a valid document was refused");

  const widened = { ...good, links: [{ ...good.links[0]!, futureBuildOnlyField: 1 }] };
  assert.equal(
    QuantityLinkDocumentSchema.safeParse(widened).success,
    false,
    "an unknown field was ignored — the schema has gained a passthrough and drift is now undetectable",
  );
  // ...and at the document level too, not only inside a link.
  assert.equal(QuantityLinkDocumentSchema.safeParse({ ...good, exportedAt: 1 }).success, false);
});
