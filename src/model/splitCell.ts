/**
 * The Splits CELL — a task's pauses, `spec.md` §4.2 (split tasks, ruled 2026-10-07).
 *
 * A split is an INTERRUPTION: the work stops, waits, and resumes. One pause is
 * `{ after, days }` — it begins once `after` days of the row's WORK are done and
 * lasts `days` days. Both are whole days in the row's own unit: working days of
 * its calendar, or calendar days on an elapsed (`ed`) row.
 *
 * ⚠⚠ **Relative to the row's own work, never dated.** A pause stored as dates
 * would be left behind the moment the row moved — a predecessor slips a week
 * and the "pause" now sits before the work starts. Counted from the work, it
 * travels with the bar, and Duration stays what it always meant: the work.
 *
 * ⚠ The cell holds TEXT, `2d after 3d` (a 2-day pause once 3 days are done),
 * several joined by `, `. Text rather than a structure because a cell's value
 * crosses the wire and the file as opaque JSON (`plan.md` A15): the server and
 * the desktop's file layer carry it without knowing it exists, so a split
 * needed no new field in either and no schema change in Rust.
 *
 * Pure string and array work — nothing schedules here (`predecessorCell.ts`'s
 * reason for living in `model/`).
 */

/** One pause: after `after` days of work, stop for `days` days. Both whole and ≥ 1. */
export interface TaskSplit {
  after: number;
  days: number;
}

/** What a cell reads as: the pauses it states, or — when it states nonsense — the reason. */
export type SplitsRead = { splits: TaskSplit[] } | { error: string };

const ONE = /^(\d+)\s*(?:e?d)?\s+after\s+(\d+)\s*(?:e?d)?$/i;

/**
 * Sorted by `after`, two pauses at the same point merged into one, anything not a
 * whole day of at least one dropped.
 *
 * ⚠ Merged rather than refused: "split here" twice at the same place means a
 * longer pause, and two entries for one moment would be one fact in two places.
 */
export function normalizeSplits(splits: readonly TaskSplit[]): TaskSplit[] {
  const by = new Map<number, number>();
  for (const s of splits) {
    if (!Number.isInteger(s.after) || !Number.isInteger(s.days) || s.after < 1 || s.days < 1) continue;
    by.set(s.after, (by.get(s.after) ?? 0) + s.days);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([after, days]) => ({ after, days }));
}

/**
 * Read a Splits cell. Empty is no pauses. Text that does not read is an ERROR,
 * not "no pauses": a typo must not silently close a gap somebody planned.
 */
export function readSplits(v: unknown): SplitsRead {
  if (v === null || v === undefined || v === "") return { splits: [] };
  if (typeof v !== "string") return { error: `"${String(v)}" is not a list of pauses` };
  const parts = v.split(/[,;]/).map((p) => p.trim()).filter((p) => p.length > 0);
  const out: TaskSplit[] = [];
  for (const p of parts) {
    const m = ONE.exec(p);
    if (!m) return { error: `"${p}" is not a pause — write it as "2d after 3d"` };
    const days = Number(m[1]);
    const after = Number(m[2]);
    if (days < 1 || after < 1) return { error: `"${p}" needs at least one day on each side` };
    out.push({ after, days });
  }
  return { splits: normalizeSplits(out) };
}

/**
 * The canonical cell text — `2d after 3d, 1d after 7d`, or `""` for none.
 *
 * ⚠ `ed` on an elapsed row, because there a day is a CALENDAR day and the cell
 * should say so in the same words its Duration does.
 */
export function formatSplits(splits: readonly TaskSplit[], elapsed = false): string {
  const u = elapsed ? "ed" : "d";
  return normalizeSplits(splits)
    .map((s) => `${s.days}${u} after ${s.after}${u}`)
    .join(", ");
}

/** "a 2-day pause after 3 days of work" — for a notice or the details panel. */
export function describeSplit(s: TaskSplit, elapsed = false): string {
  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  return `a ${s.days}-${elapsed ? "calendar-" : ""}day pause after ${days(s.after)} of work`;
}
