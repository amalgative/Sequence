/**
 * ⚠ VENDORED from the quantities app (`src/io/quantityLink.ts`) — `spec.md` §16.2.
 *
 * ## ⚠⚠ This coupling runs BUILD → MANAGE, and it is the family's first PRODUCT-to-PRODUCT one
 *
 * Every other vendored schema in this family has the Server repo on one end. This one
 * does not: **Build authors the shape and Sequence vendors it**, on the same discipline `wire.ts` →
 * `protocol/sheet.ts` already runs — *the product that AUTHORS a shape owns it*.
 *
 * Which product that is, is settled by a clause both specs already carry. §16.2, and Build's
 * §18.3: **"Build owns the quantity, because it is derived from geometry; Sequence owns the duration
 * and the cost."** So a change to this shape starts in Build and arrives here afterwards. ⚠ **Do
 * not add a field here to suit Sequence** — that produces a client validating documents nobody
 * writes, which is exactly what `protocol.ts`'s header warns about in the other direction.
 *
 * ## ⚠ There is NO passthrough here, unlike every other vendored schema
 *
 * `markup.ts` passes geometry through, `sheet.ts` passes cell VALUES through, `permissionModel.ts`
 * passes a filter's `op`/`value` through. **This one validates the whole shape**, because a
 * quantity has no product-specific payload: a number, a unit, a sentence and an identity are all
 * things both sides must agree about. If a future field ever *is* Build's business alone, it
 * should arrive as an explicit passthrough rather than quietly widening this schema.
 *
 * ## ⚠⚠ `basisText` is not decoration, and Sequence must never drop it
 *
 * Build's §14.3: *"a wall's area is its centre-line area, its finish-face area, or its net area
 * after openings — three different numbers, and a takeoff that does not say which one it is is not
 * usable for pricing."* The sentence travels **in the same object as the value** so that a
 * consumer cannot take one without the other. A cost row (§8.2) built on a number whose basis was
 * discarded is the exact failure that clause exists to prevent — and this repo is where the number
 * becomes a price.
 *
 * ## ⚠ A phase crosses as a NAME
 *
 * `FAMILY_LOG.md`: *"what crosses is the NAME, and nothing else."* A Build phase id is
 * client-prefixed and means nothing here. §16.2's *"a phase in Build and a phase in Sequence are the
 * same phase"* is a statement about the string. ⚠ `null` means the linked elements disagreed about
 * their phase — Build refuses to pick one, and so must anything reading this.
 */

import { z } from "zod";

/** Build's §18.3 measures. ⚠ `count` carries no basis; the other three must. */
export const LINK_MEASURES = ["volume", "area", "length", "count"] as const;
export type LinkMeasure = (typeof LINK_MEASURES)[number];

/**
 * ⚠ **Bumped only when a change would make Build and Sequence disagree about what a link MEANS**,
 * never for a field a consumer can ignore — the rule `SHEET_SCHEMA_VERSION` already carries.
 * ⚠ **Build owns the number.** A mismatch is reported by `readQuantityLinkDocument`, not fixed.
 */
export const QUANTITY_LINK_SCHEMA_VERSION = 1;

export const ExportedLinkSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    measure: z.enum(LINK_MEASURES),
    value: z.number().finite(),
    unit: z.string(),
    /** §14.3's sentence. ⚠ Empty only for `count`, which measures nothing. */
    basisText: z.string(),
    elementCount: z.number().int().nonnegative(),
    /** §15.1's phase NAME, or null when the linked elements disagreed. */
    phase: z.string().nullable(),
  })
  .strict();

export type ExportedLink = z.infer<typeof ExportedLinkSchema>;

export const QuantityLinkDocumentSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    project: z.object({ name: z.string(), number: z.string() }).strict(),
    links: z.array(ExportedLinkSchema),
  })
  .strict();

export type QuantityLinkDocument = z.infer<typeof QuantityLinkDocumentSchema>;

/** What reading a document produced. */
export type ReadResult =
  | { readonly document: QuantityLinkDocument; readonly warning: string | null }
  | { readonly refused: string };

/**
 * Read a document Build wrote.
 *
 * ⚠ **A version MISMATCH is reported and the document is still read**, rather than refused. The
 * shape is validated either way, so a document that parses is one this build understands; the
 * warning says a newer Build may mean something by a field this one ignored. ⚠ A document that
 * does NOT parse is refused outright — *"a stored model that does not parse reads as nothing is
 * authored"* is this repo's own rule for the permission model, and half a quantity document would
 * be worse: it would price whatever survived the misreading.
 */
export function readQuantityLinkDocument(text: string): ReadResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { refused: "That file is not a quantity-link document (it is not JSON)." };
  }
  const parsed = QuantityLinkDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      refused:
        "That file is not a quantity-link document Sequence understands — " +
        `${parsed.error.issues[0]?.path.join(".") || "(root)"}: ${parsed.error.issues[0]?.message}`,
    };
  }
  const doc = parsed.data;
  const warning =
    doc.schemaVersion === QUANTITY_LINK_SCHEMA_VERSION
      ? null
      : `This file was written for quantity-link schema ${doc.schemaVersion}; Sequence reads ` +
        `${QUANTITY_LINK_SCHEMA_VERSION}. It was read anyway — the shape matched — but a newer ` +
        "Build may mean something by a field this version ignores.";
  return { document: doc, warning };
}

/**
 * How a quantity reads in a cell.
 *
 * ⚠ **The unit is part of the number, and the basis is NOT put in here.** A cell shows
 * `12.4 m³`; the sentence belongs where there is room to read it (§2.2's column description, the
 * row detail), because truncating *"measured on the wall's CENTRE LINE, gross — no deduction for
 * openings"* into a cell would be the same as dropping it.
 */
export function formatQuantity(link: Pick<ExportedLink, "value" | "unit" | "measure">): string {
  // ⚠⚠ **A MEASURE reads at a fixed two decimals; a COUNT reads as an integer.** Found by driving
  // the seam: formatting on `Number.isInteger` instead produced *"was 3 m³, Build now says 4.80
  // m³"* in one §16.2 sentence — two precisions for the same column, where the whole purpose is
  // to compare the two numbers. A volume that happens to land on a whole number is not a
  // different kind of quantity from one that does not; a count of walls is.
  const n = link.measure === "count" ? String(Math.round(link.value)) : link.value.toFixed(2);
  return link.unit ? `${n} ${link.unit}` : n;
}
