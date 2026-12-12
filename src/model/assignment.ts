/**
 * §7.3's assignments — resource + row + units.
 *
 * ⚠⚠ **On the SHEET, keyed by row id — not in `row.cells`.** Three reasons, and
 * the first two are the ones `quantityBinding.ts` and `barOverrides` already
 * record: the Rust writer splits `Row` into real sqlite columns (id, ord,
 * parent_id, cells) and an assignment is none of those, so it travels as sheet
 * metadata verbatim. The third is this feature's own: §7.3 allows **multiple
 * resources per row**, "each assignment carrying its own units, rate selection,
 * and optional date sub-range". A cell holds one value; that is a list of
 * objects, and flattening it into a cell would make the fill handle, paste and
 * the wire able to overwrite structure they cannot represent.
 *
 * ⚠ The `resourceAssignment` COLUMN type (§2.1) is therefore a window onto this,
 * exactly as the `quantity` column is a window onto a binding — the column shows
 * the assignment, the assignment does not live in it.
 *
 * ## ⚠⚠ This changes no dates — EXCEPT on a Fixed Work row (§7.4 landed)
 *
 * §7.4 makes **Fixed Duration, non-effort-driven** the default: "a 10-day wall is
 * 10 days whether two or three people are on it, and the alternative default
 * produces schedules that leap around when someone edits a resource." That is
 * still the default, so an ordinary assignment reaches no CPM pass and
 * `sheetToScheduleInput` is still untouched.
 *
 * ⚠⚠ **What changed on 2026-08-12: `engine/triangle.ts` built §7.4, and a row
 * set to Fixed Work now re-plans when its units change** — `sheetStore.assign`
 * rewrites the duration CELL and both passes read it as they would a typed edit.
 * This paragraph said the triangle was "deliberately not built"; it is built,
 * and the default is what keeps the sentence above true for everything else.
 *
 * What assignments DO unlock is **DCMA 10** (§5.4), which counts unresourced
 * rows and has reported `notApplicable` since Phase 1 for want of this.
 */

import { z } from "zod";
import { idSchema } from "./ids";
import { resolveResource, type Resource } from "./resource";

/**
 * §7.3's "units are a percentage of capacity, a headcount, or a fixed hours
 * figure" — three genuinely different quantities, so the unit is carried rather
 * than inferred.
 *
 * ⚠ Inferring it from the resource kind was the obvious shortcut and is wrong:
 * a crew can be assigned as a headcount OR as a percentage of itself, and §7.3
 * makes the choice the assignment's, not the resource's.
 */
export const UNIT_KINDS = ["percent", "headcount", "hours"] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];

export const AssignmentSchema = z
  .object({
    id: idSchema("assignment"),
    /**
     * ⚠ A plain string, not `idSchema("resource")` — the pool is workspace-level
     * and this travels in a sheet, so a file from another workspace legitimately
     * names a resource that does not resolve here. Validating the prefix would
     * refuse the whole sheet over a resource somebody else owns.
     */
    resourceId: z.string().min(1),
    units: z.number().nonnegative().default(100),
    unitKind: z.enum(UNIT_KINDS).default("percent"),
    /**
     * §7.3's "rate selection" — which of the resource's named rates applies.
     *
     * ⚠ By NAME rather than by rate id, deliberately, because rates are
     * effective-dated: "standard" is a series of rates over time, and an
     * assignment picking one id would freeze June's price into a task running in
     * September. `rateAt(resource, rateName, date)` resolves it per date, which
     * is what §7.1's non-retroactive rule requires.
     */
    rateName: z.string().default("standard"),
    /**
     * §7.3's driving vs non-driving.
     *
     * ⚠ **Non-driving still costs and still loads.** §7.3: it "contributes cost
     * and workload but never influences duration" — inspectors, supervision and
     * overheads. So this must not be read as "ignore me": §7.5's heatmap counts
     * it and §8 charges it. ⚠ **`engine/triangle.ts` is what reads it** (built
     * 2026-08-12): `drivingUnits` excludes a non-driving assignment, so adding an
     * inspector to a Fixed Work row does not shorten it. This said the triangle
     * was unbuilt and the flag was carried in advance of it.
     */
    driving: z.boolean().default(true),
    /**
     * §7.3's "optional date sub-range within the row". `null` means the whole
     * row, which is the common case.
     */
    from: z.string().nullable().default(null),
    to: z.string().nullable().default(null),
  })
  .strict();
export type Assignment = z.infer<typeof AssignmentSchema>;

/** Assignments by row id, as they sit on the sheet. */
export type AssignmentsByRow = Record<string, Assignment[]>;

/** Every assignment on a row, or an empty list. */
export function assignmentsFor(all: AssignmentsByRow, rowId: string): Assignment[] {
  return all[rowId] ?? [];
}

/**
 * Is this row resourced? — the question DCMA 10 asks.
 *
 * ⚠⚠ **An assignment naming an unknown resource still counts as resourced.** The
 * row HAS been resourced; this workspace merely cannot name who. Counting it as
 * unresourced would fail a subcontractor's fully-loaded programme the moment it
 * was opened somewhere without their pool, which is a confident wrong answer
 * about somebody else's work.
 *
 * ⚠ Non-driving assignments count too. §7.3 says they contribute workload; a row
 * with only an inspector on it is not unresourced, it is oddly resourced, and
 * DCMA 10 asks the first question rather than the second.
 */
export function isResourced(all: AssignmentsByRow, rowId: string): boolean {
  return assignmentsFor(all, rowId).length > 0;
}

/**
 * The resources on a row, with unresolved ones surfaced rather than dropped.
 *
 * ⚠ `resource: null` is the "unknown resource" case the panel must render. See
 * `resolveResource` — dropping the entry would delete the sender's resourcing
 * the first time the file was saved.
 */
export function resolveAssignments(
  all: AssignmentsByRow,
  rowId: string,
  pool: Resource[],
): { assignment: Assignment; resource: Resource | null }[] {
  return assignmentsFor(all, rowId).map((assignment) => ({
    assignment,
    resource: resolveResource(pool, assignment.resourceId),
  }));
}

/**
 * What typing a name into §7.3's Resources cell should DO — the grid-cell
 * surface, decided here rather than in the component.
 *
 * ⚠⚠ **In `model/` because it is a decision, not a rendering.** `Grid.tsx`
 * cannot be unit-tested in this repo and the harness cannot drive cell editing
 * at all — a synthetic `dblclick` opens no editor, and `Ctrl+Z` through the grid
 * does nothing either. Logic left in the component would be logic nothing could
 * check. What stays there is one `switch` on the answer.
 *
 * ⚠ **ADD-ONLY, and the cell text is never parsed back.** The cell reads
 * "A. Mason 100%, Crane 50%" — a LABEL from `assignmentLabel`. Working out what
 * changed by parsing that is the desktop schedulers' Resource Names column, where a typo
 * silently re-resources a row. Units, rates, sub-ranges and removal live in the
 * Resources panel, each with a real control.
 */
export type CellAssignment =
  /** Nothing typed. ⚠ NOT "clear the row" — see `assignmentFromCellText`. */
  | { kind: "none" }
  /** Refused, out loud. The message is shown inline by §2.2's commit path. */
  | { kind: "error"; message: string }
  /** Add an assignment for this resource at §7.3's defaults. */
  | { kind: "assign"; resourceId: string };

/**
 * ⚠ An EMPTY commit does nothing rather than clearing the row. On a cell whose
 * text summarises several objects, "delete the text" has no single meaning, and
 * guessing would be the silent rewrite this design exists to refuse.
 *
 * ⚠ Matching is case-insensitive on the whole trimmed name: a person reading
 * "A. Mason" off the screen and typing it back must not be defeated by a capital.
 */
export function assignmentFromCellText(
  typed: string,
  ctx: { resourcingEnabled: boolean; pool: Resource[] },
): CellAssignment {
  const name = typed.trim();
  if (!name) return { kind: "none" };
  if (!ctx.resourcingEnabled) {
    return {
      kind: "error",
      message: "Turn resourcing on for this project first — the Resources panel has the switch.",
    };
  }
  const resource = ctx.pool.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (!resource) {
    // ⚠ The pool is NAMED in the message when it has anything in it. "No such
    // resource" without the list is a puzzle; §7.1's pool is short by nature.
    return {
      kind: "error",
      message:
        ctx.pool.length === 0
          ? "No resources in the pool yet — add one in the Resources panel."
          : `No resource named "${name}". The pool has: ${ctx.pool.map((r) => r.name).join(", ")}.`,
    };
  }
  return { kind: "assign", resourceId: resource.id };
}

/**
 * The drag payload for §7.3's "drag from a resource list onto Gantt bars".
 *
 * ⚠⚠ **A PRIVATE type, never `text/plain`.** A plain-text payload would let any
 * dragged text — a filename, a selection from another window, a link — land on a
 * bar and silently resource a row. The drop reads this key or refuses the drag
 * outright, which is also what makes the no-drop cursor honest.
 *
 * ⚠ Lives here rather than in either component because it is the CONTRACT
 * between them: the panel that writes it and the Gantt that reads it are in
 * different trees, and a string duplicated across two files is a rename away
 * from a gesture that silently stops working.
 */
export const RESOURCE_DRAG_TYPE = "application/x-amalgative-resource-id";

/**
 * A short label for the `resourceAssignment` cell — "A. Mason 100%, Crane 50%".
 *
 * ⚠ An unresolved resource reads as "Unknown resource", never as blank: a cell
 * that empties itself when you open the file elsewhere looks like data loss, and
 * §16.2's out-of-date quantity makes the same choice for the same reason.
 */
export function assignmentLabel(
  all: AssignmentsByRow,
  rowId: string,
  pool: Resource[],
): string {
  return resolveAssignments(all, rowId, pool)
    .map(({ assignment, resource }) => {
      const name = resource?.name ?? "Unknown resource";
      const suffix =
        assignment.unitKind === "percent"
          ? `${assignment.units}%`
          : assignment.unitKind === "headcount"
            ? `×${assignment.units}`
            : `${assignment.units}h`;
      return `${name} ${suffix}`;
    })
    .join(", ");
}
