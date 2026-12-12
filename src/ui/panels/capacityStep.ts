/**
 * §7.1's capacity profile, authored — the pure half.
 *
 * ⚠ `ResourcesPanel` said on screen that "capacity profiles and assignment date
 * sub-ranges are in the model with no editor yet". The model half has been
 * complete since §7.1 landed: `CapacityStepSchema`, `capacityAt`'s in-force-on-
 * that-date rule, and `allocation.ts` reading it. This is the missing authoring.
 *
 * ⚠ It matters beyond authoring. With no profile every resource is one full-time
 * unit, so `overAllocations` could only ever say "nothing over" — the panel
 * admitted as much in its own empty state. A capacity editor is what gives that
 * list something to find.
 *
 * ## ⚠⚠ `hoursPerDay` DOES NOT SET AVAILABILITY, and an editor can imply it does
 *
 * `availableOn` reads `percent`, else `count × 100`, else **100** — and its own
 * comment says why: "`hoursPerDay` alone does not set capacity: it is the
 * conversion rate for an hours-based assignment, not a statement that the person
 * is part-time." So a field labelled "hours per day" sitting alone in a capacity
 * editor is a control that looks like part-time availability and is not one. A
 * person setting 4h/day would read "half available", get 100%, and the
 * over-allocation list would stay empty while looking like it had checked.
 *
 * `availabilityOf` therefore reports the REAL consequence by calling
 * `availableOn` rather than restating its precedence. Two readings of one rule is
 * how `model/derived.ts`'s header describes the grid and the plotter coming to
 * disagree about a baseline — and this rule has three branches and a default,
 * which is exactly the kind that drifts.
 */

import { availableOn } from "../../engine/allocation";
import { newId } from "../../model/ids";
import {
  CapacityStepSchema,
  ResourceSchema,
  type CapacityStep,
  type Resource,
} from "../../model/resource";

/** The three numeric boxes plus the date, as typed. */
export interface CapacityDraft {
  from: string;
  percent: string;
  count: string;
  hoursPerDay: string;
}

export type CapacityParse =
  | { ok: true; step: CapacityStep }
  | { ok: false; reason: string };

/**
 * `""` → `null`; anything else must be a finite, non-negative number.
 *
 * ⚠ Empty is refused as a VALUE rather than coerced, on `addRate`'s precedent:
 * `Number("")` is 0, and 0% capacity is a real thing somebody might mean — a
 * crew demobilised for a month. A blank box must not silently become that.
 */
function num(raw: string): number | null | "bad" {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return "bad";
  return n;
}

export function parseCapacityDraft(draft: CapacityDraft): CapacityParse {
  const percent = num(draft.percent);
  const count = num(draft.count);
  const hoursPerDay = num(draft.hoursPerDay);

  if (percent === "bad") return { ok: false, reason: "Percent must be a number of 0 or more." };
  if (count === "bad") return { ok: false, reason: "Count must be a number of 0 or more." };
  if (hoursPerDay === "bad") return { ok: false, reason: "Hours per day must be a number of 0 or more." };

  // ⚠ A step stating nothing is not a step. Storing it would shift `capacityAt`'s
  // answer to an object that says as little as the `null` it replaced, while
  // looking on screen like capacity had been authored.
  if (percent === null && count === null && hoursPerDay === null) {
    return { ok: false, reason: "Give a percent, a count, or hours per day." };
  }

  return {
    ok: true,
    step: CapacityStepSchema.parse({
      // ⚠ Blank means "from the beginning" — `null`, not today. Stamping now
      // would make every profile look like a change made today and would break
      // §7.1's non-retroactive rule from the far side. `addRate`'s reasoning.
      from: draft.from.trim() === "" ? null : draft.from.trim(),
      percent,
      count,
      hoursPerDay,
    }),
  };
}

/**
 * What this step actually makes the resource available, in percent of one
 * full-time unit — **the engine's own answer**, not a second reading of it.
 *
 * ⚠ Built through `ResourceSchema` rather than cast, so a field this file gets
 * wrong fails here instead of reaching `availableOn` as a plausible shape. It
 * earned that immediately: the first draft used `kind: "labour"`, which is not
 * one of §7.1's four, and a cast would have carried it straight through.
 *
 * ⚠ The probe is `person` because `availableOn` never reads `kind`, and a
 * `material` probe would be refused for carrying capacity at all (§7.1).
 */
export function availabilityOf(step: CapacityStep): number {
  const probe: Resource = ResourceSchema.parse({
    id: newId("resource"),
    kind: "person",
    name: "probe",
    // Undated, so it is in force throughout and any date reads it.
    capacity: [{ ...step, from: null }],
  });
  return availableOn(probe, "2000-01-01");
}

/**
 * ⚠⚠ True when the step will NOT change availability — the case the editor has
 * to warn about, because it looks like the opposite on screen.
 */
export function isConversionOnly(step: CapacityStep): boolean {
  return step.percent === null && step.count === null && step.hoursPerDay !== null;
}

/** One line describing a stored step, for the list. */
export function describeCapacity(step: CapacityStep): string {
  const parts: string[] = [];
  if (step.percent !== null) parts.push(`${step.percent}%`);
  if (step.count !== null) parts.push(`×${step.count}`);
  if (step.hoursPerDay !== null) parts.push(`${step.hoursPerDay}h/day`);
  const when = step.from ? `from ${step.from}` : "from the beginning";
  return `${parts.join(" · ")} ${when}`;
}
