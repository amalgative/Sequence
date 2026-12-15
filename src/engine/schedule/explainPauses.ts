/**
 * "Why is this date?" for a split task (§4.2, §4.9) — each pause that moved the finish, in words.
 *
 * Read straight off what the passes already emitted (invariant 3): `explanation.pauses` names the
 * pauses that were actually laid, and `segments` the pieces either side of each, so the dates in a
 * sentence are the ones on the bar. Nothing here re-schedules.
 *
 * ⚠ A pause moves the finish by exactly its own length — the axis adds it to the span — in the
 * row's own days: WORKING days, or CALENDAR days on an elapsed row that has not started (a started
 * row lays its remainder in working days, so its pauses are working days too).
 * ⚠ A MANUAL row's TYPED finish is the one somebody typed, so a pause inside it moves nothing: its
 * sentence says where the work stops and resumes, and that the finish stayed where it was typed.
 * ⚠ A pause in work already done is history and is not drawn, so it is not named here either —
 * the panel's Pauses section lists every pause the row carries, this one only the ones that count.
 */
import { findSystemColumn } from "../../model/column";
import { parseDuration } from "../../model/duration";
import type { Sheet } from "../../model/sheet";
import type { TaskResult } from "./types";

const days = (n: number, unit = "") => `${n} ${unit}${n === 1 ? "day" : "days"}`;

/**
 * One sentence per pause that was laid, then — when there is more than one — what they add up to.
 * Empty on a row whose work runs straight through.
 */
export function explainPauses(task: Pick<TaskResult, "segments" | "explanation" | "status">, opts: { elapsed: boolean; finishTyped: boolean }): string[] {
  const pauses = task.explanation.pauses ?? [];
  const segs = task.segments ?? [];
  if (pauses.length === 0 || segs.length < 2) return [];
  const unit = opts.elapsed && task.status === "notStarted" ? "calendar " : "working ";
  const out = pauses.map((p, i) => {
    const before = segs[i];
    const after = segs[i + 1];
    const where = before && after ? ` (to ${before.finish}) it stops for ${days(p.days, unit)} and resumes on ${after.start}` : ` it stops for ${days(p.days, unit)}`;
    const effect = opts.finishTyped ? " — the finish is typed, so it stays where it is" : ` — that moves the finish ${days(p.days, unit)} later`;
    return `After ${days(p.after)} of work${where}${effect}.`;
  });
  if (pauses.length > 1 && !opts.finishTyped) {
    const total = pauses.reduce((n, p) => n + p.days, 0);
    out.push(`Together the pauses put the finish ${days(total, unit)} later than the work alone would.`);
  }
  return out;
}

/** The same, for a row of a sheet — the elapsed and manual facts read from its own cells. */
export function explainPausesFor(sheet: Sheet, rowId: string, task: Pick<TaskResult, "segments" | "explanation" | "status">): string[] {
  const row = sheet.rows.find((r) => r.id === rowId);
  if (!row) return [];
  const dur = findSystemColumn(sheet.columns, "duration");
  const sched = findSystemColumn(sheet.columns, "scheduling");
  let elapsed = false;
  const raw = dur ? row.cells[dur.id] : undefined;
  if (typeof raw === "string" || typeof raw === "number") {
    try {
      elapsed = parseDuration(raw).elapsed;
    } catch {
      elapsed = false;
    }
  }
  // ⚠ A manual row with no typed finish has its finish laid from the work like any other row, so
  // its pauses DO move it — only a typed finish is the person's (`schedule.ts`, `manualFinish`).
  const fin = findSystemColumn(sheet.columns, "finish");
  const typed = fin ? row.cells[fin.id] : undefined;
  const finishTyped = !!sched && row.cells[sched.id] === "manual" && typed !== undefined && typed !== null && typed !== "";
  return explainPauses(task, { elapsed, finishTyped });
}
