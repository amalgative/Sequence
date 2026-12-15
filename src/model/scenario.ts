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
import { RecurrenceSchema, type Recurrence } from "./recurrence";
import { insertColumnAfter } from "./columnPlacement";
import type { Sheet } from "./sheet";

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
  /**
   * Recurring tasks' patterns, by summary row id — `Sheet.recurrences`, forked with the rows they
   * generated. ⚠ Without it a scenario held the occurrences and not the pattern, so "Change how it
   * repeats…" found nothing to change while editing a scenario, and adopting one dropped the pattern.
   */
  recurrences: Record<string, Recurrence>;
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
    /**
     * ⚠ Under schema 9, still unreleased (`io/amsq.ts`): `.default({})`, so a scenario written
     * before it opens with nothing repeating — which is what it held.
     */
    recurrences: z.record(RecurrenceSchema).default({}),
  })
  .strict();

/**
 * The live sheet's forkable content — what a scenario is a copy of.
 *
 * ⚠ `recurrences` is optional HERE so a caller holding only rows, columns and settings (a test, the
 * compare engine's sides) still fits; every function below reads a missing one as `{}`.
 */
export interface Forkable {
  columns: z.infer<typeof ColumnSchema>[];
  rows: z.infer<typeof RowSchema>[];
  schedule: z.infer<typeof ScheduleSettingsSchema>;
  recurrences?: Record<string, Recurrence>;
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
    recurrences: structuredClone(live.recurrences ?? {}),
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
 * Adopt — the scenario taken WHOLE — is the one exception, and adds the columns the scenario made
 * (`adoptedColumns`); it never changes or removes a live one. A partial merge keeps this rule.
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
    recurrences: mergeRecurrences(live.recurrences ?? {}, scenario.recurrences ?? {}, accepted),
  };
}

/**
 * The recurring-task patterns after a merge — decided per SUMMARY row, the row a pattern is keyed by.
 *
 * ⚠ An accepted summary takes the scenario's pattern, or loses the live one when the scenario has
 * none (it stopped repeating there, or removed the task). A summary nobody accepted keeps the live
 * pattern untouched. So adopting a scenario whole brings back exactly its patterns, and merging three
 * rows cannot change how an unrelated task repeats.
 */
function mergeRecurrences(
  live: Record<string, Recurrence>,
  scenario: Record<string, Recurrence>,
  accepted: Set<string>,
): Record<string, Recurrence> {
  const out: Record<string, Recurrence> = {};
  for (const [id, r] of Object.entries(live)) if (!accepted.has(id)) out[id] = r;
  for (const [id, r] of Object.entries(scenario)) if (accepted.has(id)) out[id] = structuredClone(r);
  return out;
}

/**
 * The row ids that make a merge-back WHOLE — every row the scenario has, plus every live row it
 * does not (accepting one of those deletes it).
 *
 * ⚠ "Adopt this scenario" (the Compare view, `schedule.scenario.adopt`) is this list handed to
 * `mergeScenario`, not a second way of replacing the schedule: the rows become the scenario's,
 * the rows it dropped go, and — because every scenario row is accepted — its schedule settings
 * (data date included) come across too. The columns are the one thing Adopt does that a merge
 * does not — `adoptedColumns`, below.
 */
export function adoptionRowIds(live: Forkable, scenario: Scenario): string[] {
  const inScenario = new Set(scenario.rows.map((r) => String(r.id)));
  return [
    ...scenario.rows.map((r) => String(r.id)),
    ...live.rows.map((r) => String(r.id)).filter((id) => !inScenario.has(id)),
  ];
}

type ScenarioColumn = Scenario["columns"][number];

/**
 * The columns adopting `scenario` ADDS to the live sheet — the ones it has and the live sheet does
 * not, matched by column id (a fork keeps ids), in the scenario's order. Ruled 2026-10-19: a column
 * made while editing a scenario comes across on Adopt, values and all; before that it was lost.
 *
 * ⚠ ADOPT ONLY. A partial merge keeps the live columns (`mergeScenario`'s rule): taking three rows
 * of forty must not change the sheet's shape.
 * ⚠ A system column the live sheet already holds under another id is not added a second time — the
 * engine finds its columns by `system`, and two Durations would leave it reading one of them.
 */
export function adoptionColumns(live: Pick<Forkable, "columns">, scenario: Pick<Scenario, "columns">): ScenarioColumn[] {
  const liveIds = new Set(live.columns.map((c) => String(c.id)));
  const liveSystems = new Set(live.columns.map((c) => c.system).filter((s) => s !== undefined));
  return scenario.columns.filter((c) => !liveIds.has(String(c.id)) && !(c.system !== undefined && liveSystems.has(c.system)));
}

/**
 * The live sheet's columns once Adopt has brought `scenario`'s new ones across (`adoptionColumns`).
 *
 * ⚠⚠ **The live columns are left exactly as they are** — not renamed, retyped, reordered or removed,
 * even where the scenario changed or deleted one: a what-if adds to the programme's shape, it does
 * not get to restructure it. The scenario's rows already carry their values for the new columns, so
 * the values come across with the rows.
 *
 * Each new column goes after the column that precedes it in the scenario (the nearest one the result
 * already holds, so two new columns side by side stay side by side), else at the end — placed by
 * `insertColumnAfter`, the placement `addColumn` uses. Returns the live array itself when nothing is
 * added.
 */
export function adoptedColumns(live: Pick<Forkable, "columns">, scenario: Pick<Scenario, "columns">): Forkable["columns"] {
  const adding = new Set(adoptionColumns(live, scenario).map((c) => String(c.id)));
  if (adding.size === 0) return live.columns;
  let out: Forkable["columns"] = [...live.columns];
  const held = new Set(out.map((c) => String(c.id)));
  let after: string | null = null;
  for (const c of scenario.columns) {
    const id = String(c.id);
    if (adding.has(id)) {
      out = insertColumnAfter(out, structuredClone(c), after);
      held.add(id);
    }
    if (held.has(id)) after = id;
  }
  return out;
}


/**
 * What a scenario OWNS — the four fields that change when you edit inside one. Everything else on
 * the sheet (views, rules, baselines, people's calendars, the scenarios list itself) is the
 * programme's, the same whichever version is on screen.
 */
export const SCENARIO_CONTENT_KEYS = ["columns", "rows", "schedule", "recurrences"] as const;

/** A scenario's own content — see `SCENARIO_CONTENT_KEYS`. */
export type ScenarioContent = Pick<Sheet, (typeof SCENARIO_CONTENT_KEYS)[number]>;

/** The four owned fields of a sheet or a scenario, by reference. */
export function contentOf(x: ScenarioContent | Forkable): ScenarioContent {
  return { columns: x.columns, rows: x.rows, schedule: x.schedule, recurrences: x.recurrences ?? {} };
}

/** Do two holders carry the very same content — the same four objects? A reference test, so it is cheap. */
export function sameContent(a: ScenarioContent | Forkable, b: ScenarioContent | Forkable): boolean {
  return a.columns === b.columns && a.rows === b.rows && a.schedule === b.schedule && (a.recurrences ?? {}) === (b.recurrences ?? {});
}

/**
 * Editing a scenario (0.6.5): while one is open, the sheet ON SCREEN holds the scenario's content and
 * the live schedule's own is parked beside it. This is the live schedule rebuilt from the two — what a
 * save writes, what the room hears, what Compare calls "the current schedule".
 *
 * ⚠ `parked` null means no scenario is open and the sheet on screen IS the live one, returned as is.
 * ⚠ Memoised on the sheet object, so a React selector reading it gets the same object back until
 * something changes — a fresh object on every call would re-render forever.
 */
const liveCache = new WeakMap<Sheet, { parked: ScenarioContent; live: Sheet }>();
export function liveSheetOf(onScreen: Sheet, parked: ScenarioContent | null | undefined): Sheet {
  if (!parked) return onScreen;
  const hit = liveCache.get(onScreen);
  if (hit && hit.parked === parked) return hit.live;
  const live: Sheet = { ...onScreen, ...contentOf(parked) };
  liveCache.set(onScreen, { parked, live });
  return live;
}

/**
 * The sheet with scenario `scenarioId`'s stored copy brought up to the content on screen — the
 * write that keeps `sheet.scenarios` true while that scenario is being edited, so Compare, the
 * ghost bars, Adopt and a save all read the edits as they are made.
 *
 * ⚠ Returns the SAME sheet when the stored copy already matches (by reference), so a write that did
 * not touch the content costs nothing and allocates nothing. ⚠ An id that is not on the sheet is
 * left alone rather than re-created: a scenario discarded is gone.
 */
export function withScenarioContent(sheet: Sheet, scenarioId: string): Sheet {
  const i = sheet.scenarios.findIndex((s) => s.id === scenarioId);
  if (i < 0) return sheet;
  const stored = sheet.scenarios[i]!;
  if (sameContent(stored, sheet)) return sheet;
  const scenarios = [...sheet.scenarios];
  scenarios[i] = { ...stored, ...contentOf(sheet) };
  return { ...sheet, scenarios };
}
