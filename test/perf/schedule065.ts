/**
 * The large programme with 0.6.5's features on it — the input the 0.6.5 performance pass measured.
 *
 * `largeSchedule` (deterministic, WBS 3–4 deep, ~1.5 links a task) plus:
 *   - **resource calendars** for every person in the pool, two of them with a fortnight's leave and
 *     one on a four-day week, so the resource term of §4.1 decides ~30% of rows;
 *   - **recurring series** — weekly, daily (every working day, 500 occurrences), monthly — inserted
 *     through `planCreateRecurring`, the store's own planner, with counter ids;
 *   - **scenarios** — forked from the finished sheet through `forkScenario`, each with a few
 *     durations changed, so Compare has four versions that really differ.
 *
 * ⚠ Deterministic like its base: ids are counters and nothing reads the clock.
 */

import { largeSchedule, type LargeSchedule } from "./largeSchedule";
import { planCreateRecurring } from "../../src/model/recurrence";
import { forkScenario, type Scenario } from "../../src/model/scenario";
import type { RecurrencePattern } from "../../src/model/recurrence";
import type { Row, Sheet } from "../../src/model";

export interface Schedule065 extends LargeSchedule {
  /** The recurring tasks' summary row ids, in insertion order. */
  seriesIds: string[];
  scenarios: Scenario[];
}

const pattern = (p: Partial<RecurrencePattern> & Pick<RecurrencePattern, "every" | "start">): RecurrencePattern => ({
  interval: 1,
  weekdays: [1],
  monthBy: "day",
  dayOfMonth: 1,
  nth: 1,
  weekday: 1,
  endBy: "count",
  count: 10,
  until: null,
  duration: "1d",
  ...p,
});

export function schedule065(opts: { rows: number; series?: number; scenarios?: number }): Schedule065 {
  const base = largeSchedule({ rows: opts.rows });
  let sheet: Sheet = base.sheet;

  // ── resource calendars ───────────────────────────────────────────────────────────────────────
  const leave = (from: string, days: number) =>
    Array.from({ length: days }, (_, k) => ({
      date: new Date(Date.parse(`${from}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10),
      working: false,
      note: "Leave",
    }));
  const resourceCalendars: Sheet["resourceCalendars"] = {};
  base.pool.forEach((r, i) => {
    resourceCalendars[r.id] = {
      baseCalendarId: null,
      ...(i === 2 ? { workdays: ["monday", "tuesday", "wednesday", "thursday"] as const } : {}),
      exceptions: i === 0 ? leave("2026-07-06", 14) : i === 3 ? leave("2027-02-01", 14) : [],
    } as Sheet["resourceCalendars"][string];
  });
  sheet = { ...sheet, resourceCalendars };

  // ── recurring series ─────────────────────────────────────────────────────────────────────────
  let n = 0;
  const ids = { row: () => `row_r${String(++n).padStart(6, "0")}` as Row["id"] };
  const kinds: { name: string; p: RecurrencePattern }[] = [
    { name: "Site meeting", p: pattern({ every: "week", weekdays: [2], start: "2026-01-06", count: 100 }) },
    { name: "Daily briefing", p: pattern({ every: "day", start: "2026-01-05", count: 500, duration: "2h" }) },
    { name: "Monthly report", p: pattern({ every: "month", start: "2026-01-01", count: 48, duration: "0d" }) },
    { name: "Safety walk", p: pattern({ every: "week", weekdays: [1, 4], start: "2026-01-05", count: 200 }) },
  ];
  const seriesIds: string[] = [];
  const series = opts.series ?? 8;
  for (let i = 0; i < series; i++) {
    const k = kinds[i % kinds.length]!;
    // after a phase row spread through the sheet, so series sit amid the programme
    const anchor = sheet.rows.filter((r) => r.parentId === null)[i % 4]?.id ?? null;
    const made = planCreateRecurring(sheet, { name: `${k.name} ${i + 1}`, pattern: k.p, after: anchor }, ids);
    if ("error" in made) throw new Error(made.error);
    sheet = made.sheet;
    seriesIds.push(made.summaryId);
  }

  // ── scenarios ────────────────────────────────────────────────────────────────────────────────
  const scenarios: Scenario[] = [];
  for (let s = 0; s < (opts.scenarios ?? 3); s++) {
    const fork = forkScenario(sheet, { id: `scn_p${String(s + 1).padStart(4, "0")}`, name: `Recovery ${s + 1}`, createdAt: "2026-04-01T00:00:00.000Z" });
    const step = 37 + s * 11;
    fork.rows = fork.rows.map((r, i) =>
      i % step === 0 && typeof r.cells[base.col.duration!] === "string" ? { ...r, cells: { ...r.cells, [base.col.duration!]: `${3 + s}d` } } : r,
    );
    scenarios.push(fork);
  }
  sheet = { ...sheet, scenarios };
  return { ...base, sheet, seriesIds, scenarios };
}
