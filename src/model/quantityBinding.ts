/**
 * A Build quantity, bound to a row — `spec.md` §16.2. **Sequence's own half.**
 *
 * > §16.2: *"The link is live and non-destructive. When the model changes, the row is **flagged
 * > out of date** and shows old versus new quantity. It is never silently rewritten — a programme
 * > that changes because someone moved a wall, without telling anyone, is worse than a stale one."*
 *
 * ## ⚠⚠ Why a quantity cannot live in `row.cells`
 *
 * `Row.cells` is *"authored values only. Derived values are never stored here"* (A5). A Build
 * quantity is **neither**: Sequence did not author it, and Sequence cannot derive it — it has no
 * model, no walls and no geometry, so there is nothing here to recompute it from. It is a third
 * kind of value, and it needs a third home.
 *
 * ⚠ **This is the same shape the engine columns already have.** `isDerivedColumn`'s columns are
 * *"read from the schedule result, never from `row.cells`"*; a quantity column is read from
 * **here**, never from `row.cells`. Putting it in `cells` would make it authored — and then a
 * fill handle, a paste or a sync op could overwrite a number the model owns, which is precisely
 * what A5 exists to stop. ⚠ It sits on the SHEET keyed by row id, exactly as `barOverrides` does
 * and for the same reason: the Rust writer splits `Row` into real sqlite columns and everything
 * else travels as sheet metadata verbatim.
 *
 * ## ⚠⚠ The non-destructive rule is the whole feature, and it is mechanical here
 *
 * An import **never overwrites** an accepted quantity. It writes the incoming one to `incoming`
 * and leaves `accepted` alone, so the row reads *out of date, was X, now Y* until somebody
 * accepts it. §16.2's reasoning is that a silently-updated programme is worse than a stale one,
 * and the mechanism has to make that impossible rather than merely discouraged: there is no code
 * path here that writes `accepted` from an import.
 */

import { z } from "zod";
import {
  ExportedLinkSchema,
  formatQuantity,
  type ExportedLink,
  type QuantityLinkDocument,
} from "./quantityLink";

/**
 * One row's binding to a Build link.
 *
 * ⚠ **`accepted` is what the row is worth today; `incoming` is what Build now says.** Two fields
 * rather than one plus a boolean, because §16.2 requires the row to *show old versus new* — a flag
 * would say a row was stale without being able to say what it would become.
 */
export const QuantityBindingSchema = z
  .object({
    rowId: z.string().min(1),
    columnId: z.string().min(1),
    /** Build's link id (`plan.md` B14 — client-prefixed, and opaque here). */
    linkId: z.string().min(1),
    accepted: ExportedLinkSchema,
    /** Set only when a later import DIFFERS. Cleared on accept. */
    incoming: ExportedLinkSchema.optional(),
  })
  .strict();

export type QuantityBinding = z.infer<typeof QuantityBindingSchema>;

/**
 * Has the quantity moved?
 *
 * ⚠⚠ **The BASIS counts as a change even when the number does not.** A wall's area measured
 * centre-line and finish-face can coincide, and §14.3's whole point is that they are different
 * numbers *meaning* different things — a row silently re-based is exactly the "changed because
 * someone moved a wall, without telling anyone" §16.2 refuses. ⚠ `elementCount` counts too: the
 * same total over a different number of walls is a different quantity, and it is the signal that
 * something was deleted.
 */
export function hasMoved(a: ExportedLink, b: ExportedLink): boolean {
  return (
    a.value !== b.value ||
    a.unit !== b.unit ||
    a.basisText !== b.basisText ||
    a.measure !== b.measure ||
    a.elementCount !== b.elementCount ||
    a.phase !== b.phase
  );
}

/** What an import did, per §16.2 — reported, because none of it happens silently. */
export interface ImportReport {
  /** Bindings that gained an `incoming` — the rows now flagged out of date. */
  readonly flagged: { readonly rowId: string; readonly was: string; readonly now: string }[];
  /** Bindings whose link was unchanged. */
  readonly unchanged: number;
  /**
   * Links in the document that no row is bound to.
   *
   * ⚠ **Reported rather than silently creating rows.** A quantity link is not a task: what work
   * it represents, when it happens and what it costs are Sequence's to author (§16.2), and inventing
   * a row would be Build deciding the shape of somebody's programme.
   */
  readonly unbound: { readonly linkId: string; readonly name: string }[];
  /**
   * Bound rows whose link is no longer in the document.
   *
   * ⚠ **Also reported, and NOT cleared.** The row keeps its accepted quantity: a link deleted in
   * Build does not mean the work stopped existing, and zeroing a priced row because a file no
   * longer mentions it would be the silent rewrite this section forbids.
   */
  readonly missing: { readonly rowId: string; readonly linkId: string }[];
}

/**
 * Apply a document to a sheet's bindings (§16.2) — **pure, and non-destructive.**
 *
 * ⚠⚠ **It returns new bindings and never writes `accepted`.** That is the clause made mechanical:
 * there is no path through this function that changes what a row is worth.
 *
 * ⚠⚠ **Corrected 2026-08-23 — this said "the only thing that does is `acceptQuantity`", and it
 * was TRUE WHEN WRITTEN.** `bindQuantity` landed in `store/sheetStore.ts` eighty minutes later
 * (`e2e5be6` 18:34, `0f50fa3` 19:54 on 2026-07-31) and writes `accepted: link` directly — and
 * because re-binding REPLACES an existing binding rather than adding a second, binding a cell
 * that is already bound changes what that row is worth without `acceptQuantity` being called.
 *
 * ⚠ **The clause still holds and the exclusivity did not.** Both writers are a PERSON's explicit
 * act — accepting a flagged change, or choosing a different Build quantity — which is what §16.2
 * asks for. What was wrong was the word "only", and an exclusivity claim is a REASON the next
 * session acts on: a reader who believed it would add an import path that re-binds and think it
 * safe. ⚠ `quantityBinding.test.ts` pins the writer set now, because nothing had ever re-read
 * this comment in the three weeks it was false.
 */
export function applyQuantityDocument(
  bindings: readonly QuantityBinding[],
  document: QuantityLinkDocument,
): { bindings: QuantityBinding[]; report: ImportReport } {
  const byLink = new Map(document.links.map((l) => [l.id, l]));
  const flagged: ImportReport["flagged"] = [];
  const missing: ImportReport["missing"] = [];
  let unchanged = 0;

  const next = bindings.map((binding) => {
    const incoming = byLink.get(binding.linkId);
    if (!incoming) {
      missing.push({ rowId: binding.rowId, linkId: binding.linkId });
      return binding;
    }
    if (!hasMoved(binding.accepted, incoming)) {
      unchanged += 1;
      // ⚠ A previously-flagged row whose quantity came BACK to its accepted value stops being
      // flagged — the row is no longer out of date, and leaving the flag would train people to
      // ignore it.
      if (!binding.incoming) return binding;
      const { incoming: _drop, ...rest } = binding;
      return rest;
    }
    flagged.push({
      rowId: binding.rowId,
      was: formatQuantity(binding.accepted),
      now: formatQuantity(incoming),
    });
    return { ...binding, incoming };
  });

  const bound = new Set(bindings.map((b) => b.linkId));
  const unbound = document.links
    .filter((l) => !bound.has(l.id))
    .map((l) => ({ linkId: l.id, name: l.name }));

  return { bindings: next, report: { flagged, unchanged, unbound, missing } };
}

/**
 * Accept what Build now says, for one row (§16.2).
 *
 * ⚠ **The only thing IN THIS MODULE that changes a row's quantity**, and it is a deliberate act.
 * Everything else here can flag, report and explain; nothing else can rewrite.
 *
 * ⚠⚠ **THE SCOPE IS LOAD-BEARING AND IT WAS MISSING.** This read "the ONLY thing that changes a
 * row's quantity", unqualified — the SAME sentence corrected 56 lines above, which found
 * `store/sheetStore.ts`'s `bindQuantity` writing `accepted` directly. **The correction was made
 * once and the claim survived twice**, here and on `sheetStore.acceptQuantity`. Found by the
 * 2026-08-27 sweep. ⚠ `quantityBinding.test.ts` pins BOTH writers and is the authority; a comment
 * that contradicts a guard fifty lines from its own retraction is worth more as a warning than
 * as a claim.
 */
export function acceptQuantity(binding: QuantityBinding): QuantityBinding {
  if (!binding.incoming) return binding;
  const { incoming, ...rest } = binding;
  return { ...rest, accepted: incoming };
}

/** Is this row out of date (§16.2)? */
export function isOutOfDate(binding: QuantityBinding): boolean {
  return binding.incoming !== undefined;
}

/**
 * What a quantity cell shows.
 *
 * ⚠ **The ACCEPTED value, always** — never the incoming one. A cell that showed the new number
 * while the row was flagged would have silently rewritten the quantity in the only place most
 * people look.
 */
export function quantityCellText(binding: QuantityBinding): string {
  return formatQuantity(binding.accepted);
}

/** §16.2's *"shows old versus new"*, as one sentence. */
export function outOfDateText(binding: QuantityBinding): string | null {
  if (!binding.incoming) return null;
  return (
    `Out of date — was ${formatQuantity(binding.accepted)}, Build now says ` +
    `${formatQuantity(binding.incoming)} (${binding.incoming.basisText || "counted"}).`
  );
}
