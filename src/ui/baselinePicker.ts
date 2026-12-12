/**
 * What the baseline picker offers and what choosing sends — the logic behind `BaselinePickerDialog`,
 * kept out of the component so it can be tested without rendering one.
 *
 * ## Why a picker — ruled 2026-10-03, from the drive-the-app sweep
 *
 * Schedule ▸ Baselines ▸ Compare against… and Set the primary baseline… asked a person to TYPE a
 * baseline's name into a prompt. A name typed from memory is a spelling test, and the answer to a
 * miss was "No baseline: …". The sheet already knows its baselines, so the menu offers them.
 *
 * ⚠ The actions are unchanged: they still take a name or an id (or null), so an agent passes what
 * it always passed. The dialog sends the chosen baseline's ID — never ambiguous, even if two
 * baselines share a name.
 */

export type BaselinePickAction = "view.compareBaseline" | "schedule.setPrimaryBaseline";

export const BASELINE_PICK_ACTIONS: readonly BaselinePickAction[] = ["view.compareBaseline", "schedule.setPrimaryBaseline"];

export interface BaselineChoice {
  /** The baseline's id, or null for the "none" choice — back to the primary, or no primary. */
  id: string | null;
  name: string;
  /** When it was taken and by whom, for a person telling two similar names apart. */
  detail: string;
  /** "primary" / "comparing" — what this baseline is doing now, if anything. */
  tags: string[];
}

interface SheetBaselines {
  baselines: readonly { id: string; name: string; takenAt: string; takenBy?: string }[];
  schedule: { primaryBaselineId?: string | null };
}

export const PICKER_TITLE: Record<BaselinePickAction, string> = {
  "view.compareBaseline": "Compare against a baseline",
  "schedule.setPrimaryBaseline": "Set the primary baseline",
};

/**
 * The choices, newest baseline first, then the "none" choice; and which one starts selected.
 *
 * ⚠ The starting selection is what a person most likely came for: comparing starts on the baseline
 * already being compared against, else the newest one that is NOT the primary (comparing against
 * the primary is what the sheet already does); setting the primary starts on the current primary,
 * else the newest baseline.
 */
export function baselineChoices(
  action: BaselinePickAction,
  sheet: SheetBaselines,
  comparingId: string | null | undefined,
): { choices: BaselineChoice[]; initial: string | null } {
  const primary = sheet.schedule.primaryBaselineId ?? null;
  /**
   * ⚠⚠ **A TOTAL order: two baselines taken in the same instant go LATER-APPENDED first.** Baselines
   * are append-only (`takeBaseline`), so of two with one `takenAt` the later in the list was taken
   * later — newest first, all the way down.
   * ⛔ The tie used to answer 0 and lean on the sort being stable. That held the ORIGINAL to one
   * order, but a comparator that answers 0 on a tie cannot be told from one that answers 1 by
   * V8's insertion sort, which only ever asks compare(later, earlier) — so a widened `<` survived
   * every test (MUTATION_SURVIVORS.json), and the desktop app sorts on JavaScriptCore, not V8.
   * ⚠ Equality is asked FIRST, so the `<` below is only ever reached with two different instants
   * and has no tie to be wrong about.
   */
  const newestFirst = sheet.baselines
    .map((b, i) => ({ b, i }))
    .sort((x, y) => (x.b.takenAt === y.b.takenAt ? y.i - x.i : x.b.takenAt < y.b.takenAt ? 1 : -1))
    .map(({ b }) => b);
  const choices: BaselineChoice[] = newestFirst.map((b) => ({
    id: b.id,
    name: b.name,
    detail: `${b.takenAt.slice(0, 10)}${b.takenBy ? ` · ${b.takenBy}` : ""}`,
    tags: [...(b.id === primary ? ["primary"] : []), ...(b.id === comparingId ? ["comparing"] : [])],
  }));
  const has = (id: string | null | undefined) => !!id && sheet.baselines.some((b) => b.id === id);
  if (action === "view.compareBaseline") {
    choices.push({ id: null, name: "The primary baseline", detail: "Stop comparing against another one", tags: [] });
    const initial = has(comparingId) ? comparingId! : (newestFirst.find((b) => b.id !== primary)?.id ?? null);
    return { choices, initial };
  }
  choices.push({ id: null, name: "No primary baseline", detail: "Variance columns show nothing until one is chosen", tags: [] });
  return { choices, initial: has(primary) ? primary : (newestFirst[0]?.id ?? null) };
}

/** What choosing sends: the action's own param, carrying the chosen baseline's ID (or null). */
export const pickParams = (id: string | null): { baseline: string | null } => ({ baseline: id });

/** Dispatch the choice. ⚠ Through the conductor, so a person's pick and an agent's call are one path. */
export function confirmPick<R>(
  dispatch: (action: string, params: Record<string, unknown>) => Promise<R>,
  action: BaselinePickAction,
  id: string | null,
): Promise<R> {
  return dispatch(action, pickParams(id));
}
