/**
 * The look-ahead's injected readers — crew, owner and resources — built ONCE.
 *
 * ⚠⚠ **Three callers build a look-ahead: the panel, `schedule.lookAhead` and
 * the pack part (and now the workbook export).** Each wrote its own `crewOf`
 * and `ownerOf` inline, and the pack wrote none — so a pack's look-ahead had no
 * crew to print while the panel beside it did. A flag that one surface raises
 * and another silently does not is the two-copies defect this product keeps
 * paying for, so the readers are made here and every caller takes the same set.
 *
 * ⚠ Gated on §7.2's switch, not on the pool being empty: resourcing off means
 * assignments are kept but mean nothing, and a crew or a "Nobody assigned" flag
 * read from them would contradict the Resources panel.
 *
 * ⚠ A type-only import of the engine's shapes: `model` may not reach `engine`
 * at runtime (`architecture.test.ts`), and these are plain functions.
 */

import type { LookaheadOptions } from "../engine/lookahead";
import { assignmentLabel, resolveAssignments, type AssignmentsByRow } from "./assignment";
import { ownerReaderFor } from "./owner";
import type { Resource } from "./resource";
import type { Sheet } from "./sheet";

/**
 * The engine's own option types, PICKED rather than restated: this module builds
 * the readers, it does not consume them, and a second declaration of `ownerOf`
 * would be one more place for the shape to drift (`owner.test.ts` counts the
 * modules that declare it).
 */
export type LookaheadReaders = Pick<LookaheadOptions, "crewOf" | "ownerOf" | "resourcesOf">;

export function lookaheadReaders(sheet: Sheet, pool: Resource[]): LookaheadReaders {
  const assignments: AssignmentsByRow = sheet.assignments;
  return {
    crewOf: sheet.resourcingEnabled ? (rowId) => assignmentLabel(assignments, rowId, pool) : undefined,
    ownerOf: ownerReaderFor(sheet),
    resourcesOf: sheet.resourcingEnabled
      ? (rowId) =>
          // ⚠ An assignment naming a resource this workspace does not hold still
          // COUNTS — the row is resourced, we just cannot name who (`isResourced`).
          // It carries no lead time we can read, so it raises no lead-time flag.
          resolveAssignments(assignments, rowId, pool).map(({ resource }) => ({
            name: resource?.name ?? "Unknown resource",
            leadTimeDays: resource?.leadTimeDays ?? 0,
          }))
      : undefined,
  };
}
