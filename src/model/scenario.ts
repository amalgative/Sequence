/**
 * §4.10's what-if — a named, sandboxed fork of a programme.
 *
 * > §4.10: *"A scheduled sheet can be forked into a **scenario** — a named,
 * > sandboxed copy that reschedules independently and does not notify anyone …
 * > Scenarios show a **diff against the live sheet**: rows added, removed, and
 * > every date and cost movement. A scenario may be **merged** back whole or row
 * > by row, or discarded … kept indefinitely and re-diffed as the live sheet
 * > moves — which is what a recovery programme actually is."*
 *
 * ⚠⚠ **This was blocked until 2026-08-12 and the blocker was COST.** §4.10's diff
 * promises "every date **and cost** movement", and `spec.md` §20 puts §4.10 a
 * release phase behind §8 for exactly that reason. §8.2 landed the same day, so a
 * scenario diff can now report both halves of what it claims. Built earlier it
 * would have shipped missing one.
 *
 * ## ⚠ What a scenario forks, and what it deliberately does not
 *
 * It carries **rows, columns and schedule settings** — everything the engine
 * needs to reschedule independently. It does NOT carry views, baselines,
 * comments, history or notifications:
 *
 * - A baseline is a contractual position (§5.1) and forking one would create a
 *   second thing claiming to be what was promised.
 * - §4.10 says a scenario "does not notify anyone", so it holds no notification
 *   state at all rather than holding some and suppressing it.
 * - Comments and history belong to the live programme; §4.10's "scenarios can be
 *   shared and commented on" is about commenting on the SCENARIO, which needs
 *   §13.1 pointed at it and is not built.
 *
 * ⚠ Not a whole `Sheet`, therefore — and that also keeps the type out of a
 * recursive definition, where a sheet holds sheets holding sheets.
 */

import { z } from "zod";
import { ColumnSchema } from "./column";
import { RowSchema } from "./row";
import { ScheduleSettingsSchema } from "./scheduleSettings";
import { idSchema } from "./ids";

/**
 * ⚠⚠ **Declared explicitly rather than inferred, and that is load-bearing.**
 * `SheetSchema` holds an array of these, and a scenario holds full column and row
 * schemas — nesting the inferred type inside `Sheet` pushed TypeScript past its
 * inference depth and **silently degraded `Sheet["schedule"]` to `unknown`**,
 * producing 24 errors nowhere near the change. Naming the type caps the depth at
 * this boundary. ⚠ Keep this in step with the schema below by hand; `.strict()`
 * means a field added there and not here fails to parse rather than drifting.
 */
export interface Scenario {
  id: string;
  name: string;
  createdAt: string;
  createdBy: string;
  note: string;
  columns: z.infer<typeof ColumnSchema>[];
  rows: z.infer<typeof RowSchema>[];
  schedule: z.infer<typeof ScheduleSettingsSchema>;
}

export const ScenarioSchema: z.ZodType<Scenario, z.ZodTypeDef, unknown> = z
  .object({
    id: idSchema("scenario"),
    /** `Recovery — 6 week pull`, not "Scenario 2". §5.1's naming rule. */
    name: z.string().min(1),
    /** ISO instant, supplied by the caller — the model never reads a clock. */
    createdAt: z.string(),
    createdBy: z.string().default(""),
    note: z.string().default(""),
    columns: z.array(ColumnSchema).default([]),
    rows: z.array(RowSchema).default([]),
    schedule: ScheduleSettingsSchema.default({}),
  })
  .strict();

/** The live sheet's forkable content — what a scenario is a copy of. */
export interface Forkable {
  columns: z.infer<typeof ColumnSchema>[];
  rows: z.infer<typeof RowSchema>[];
  schedule: z.infer<typeof ScheduleSettingsSchema>;
}

/**
 * Fork the live programme.
 *
 * §4.10's word is "sandboxed": a shared row object would make that false in the
 * quietest possible way — the live programme changing because somebody typed in
 * a what-if.
 *
 * ⚠⚠ **The sandbox comes from `ScenarioSchema.parse`, not from the
 * `structuredClone` calls below.** A mutation removing the clones did not fail
 * the sandbox test, which is how this was discovered: zod rebuilds every object
 * it parses, so the copy is already deep by the time it is returned. The clones
 * are kept as belt-and-braces for a future where a field is added that zod
 * passes through by reference — but do NOT read them as the guarantee. The test
 * pins the PROPERTY, which is the thing that must stay true whichever mechanism
 * provides it.
 */
export function forkScenario(
  live: Forkable,
  input: { id: string; name: string; createdAt: string; createdBy?: string; note?: string },
): Scenario {
  return ScenarioSchema.parse({
    ...input,
    createdBy: input.createdBy ?? "",
    note: input.note ?? "",
    columns: structuredClone(live.columns),
    rows: structuredClone(live.rows),
    schedule: structuredClone(live.schedule),
  });
}

/** One row that differs between the live programme and a scenario. */
export interface RowDelta {
  rowId: string;
  name: string;
  /** ⚠ Dates are `null` where the engine did not schedule that side. */
  before: { start: string; finish: string } | null;
  after: { start: string; finish: string } | null;
  /** Calendar days the finish moves. Negative pulls earlier. */
  finishDeltaDays: number | null;
  /** §4.10's "cost movement". `null` on either side means uncosted, not zero. */
  costBefore: number | null;
  costAfter: number | null;
  costDelta: number | null;
}

export interface ScenarioDiff {
  scenarioId: string;
  name: string;
  /** Rows the scenario has and the live sheet does not. */
  added: RowDelta[];
  /** Rows the live sheet has and the scenario does not. */
  removed: RowDelta[];
  /** Rows both have, whose dates or cost differ. */
  changed: RowDelta[];
  /** Rows both have that are identical — a count, because nobody reads a list of them. */
  unchangedCount: number;
  projectFinish: { before: string; after: string; deltaDays: number };
  /** Total cost either side, where both are known. */
  cost: { before: number | null; after: number | null; delta: number | null };
  /**
   * ⚠ Surfaced rather than swallowed (invariant 8) — a diff computed against a
   * sheet the engine could not schedule is not a diff, and saying so beats an
   * empty change list that reads as "nothing differs". `proposeDataDate`'s rule.
   */
  blocked?: string;
}

/**
 * Merge an accepted subset back — §4.10's "whole or row by row".
 *
 * ⚠⚠ **Returns a new `Forkable`; applies nothing.** The caller commits it, so the
 * whole accepted set lands as ONE undo step — the rule §7.6 states outright for
 * levelling and which applies identically here. A helper that committed per row
 * would put N entries on the undo stack for one decision.
 *
 * ⚠ An accepted row that the scenario ADDED is inserted; one the scenario
 * REMOVED is deleted from the live sheet. Merging is not "copy the changed
 * cells" — §4.10's diff explicitly includes rows added and removed, so accepting
 * one of those has to mean what it says.
 *
 * ⚠ Columns are NOT merged. A scenario that added a column is a change to the
 * programme's shape rather than to its plan, and folding that in silently would
 * let a what-if restructure the live sheet. Stated rather than half-done.
 */
export function mergeScenario(
  live: Forkable,
  scenario: Scenario,
  acceptedRowIds: string[],
): Forkable {
  const accepted = new Set(acceptedRowIds);
  if (accepted.size === 0) return live;

  const scenarioById = new Map(scenario.rows.map((r) => [String(r.id), r]));
  const liveIds = new Set(live.rows.map((r) => String(r.id)));

  // Existing rows: take the scenario's version where accepted; drop where the
  // scenario removed it and that removal was accepted.
  const merged = live.rows
    .filter((r) => {
      const id = String(r.id);
      return !(accepted.has(id) && !scenarioById.has(id));
    })
    .map((r) => {
      const id = String(r.id);
      const from = scenarioById.get(id);
      return accepted.has(id) && from ? structuredClone(from) : r;
    });

  // Rows the scenario added, in the scenario's own order.
  for (const r of scenario.rows) {
    const id = String(r.id);
    if (!liveIds.has(id) && accepted.has(id)) merged.push(structuredClone(r));
  }

  /**
   * ⚠ The data date comes across only when the WHOLE scenario is accepted.
   * §4.7 makes it a property of the programme rather than of a row, so merging
   * three rows out of forty must not silently re-date the live schedule.
   */
  const whole =
    scenario.rows.length > 0 && scenario.rows.every((r) => accepted.has(String(r.id)));
  return {
    columns: live.columns,
    rows: merged,
    schedule: whole ? structuredClone(scenario.schedule) : live.schedule,
  };
}
