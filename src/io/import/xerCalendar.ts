/**
 * How many hours a `.xer` means by a DAY — `spec.md` §4.2's question, asked of the XER scheduler.
 *
 * ## ⛔⛔ THIS IS THE ARITHMETIC THE WHOLE IMPORT RESTS ON
 *
 * XER stores durations in `target_drtn_hr_cnt` and lags in `lag_hr_cnt` — HOURS.
 * Sequence stores days. So every duration and every lag in the file passes
 * through one number, and a wrong one **does not fail**: it rescales the entire
 * programme at once and the result is still a valid schedule. `export/scheduleXml.ts`
 * records the same hazard from the other side.
 *
 * ## ✅ THE NUMBER HAS A SOURCE — `day_hr_cnt`
 *
 * `reconciliation/xer-scoping.md` §5 said it did not: *"In XER the equivalent
 * lives inside `clndr_data` … There is no element to read."* Measured against a
 * real version-5.0 XER export, **`day_hr_cnt` is an ordinary column on `CALENDAR`**, and
 * `TASK` carries `clndr_id` — so the number is per-task and plainly readable,
 * exactly as `import/scheduleXml.ts` reads `HoursPerDay`.
 *
 * ## ⚠⚠ AND IT IS CROSS-CHECKED, BECAUSE ONE FILE IS NOT A PROOF
 *
 * Every calendar in the file that settled this says `8`, so nothing has yet shown
 * `day_hr_cnt` TRACKING a calendar that means something else — a nominal 8 beside
 * a six-hour shift pattern would look identical. `clndr_data` states the shifts
 * themselves, so it is read as a second opinion and a disagreement is REPORTED
 * rather than resolved silently. The note's reasoning outlived its conclusion.
 *
 * ## The `clndr_data` grammar, as observed
 *
 * ```
 * (0||CalendarData()(
 *   (0||DaysOfWeek()(
 *     (0||1()())                                 day 1, no shifts — non-working
 *     (0||2()( (0||0(s|08:00|f|12:00)())
 *              (0||1(s|13:00|f|17:00)()))) )     day 2, two shifts — 8h
 *     …
 *   (0||Exceptions()( (0||30(d|39267)()) … ))))
 * ```
 *
 * ⚠ Day numbers are **1–7 with 1 = Sunday**, which is XER's convention and not
 * ours; nothing here converts, because nothing here needs to know which weekday
 * a number means — only how many hours a working one holds.
 */

/** One calendar, as much of it as an importer actually needs. */
export interface XerCalendar {
  /** Hours per day keyed by XER's day number (1–7). A day with no shifts is 0. */
  hoursByDay: Map<number, number>;
  /** Exception day serials, as written. ⚠ Not decoded — see `exceptions` below. */
  exceptions: number[];
}

/**
 * The substring inside the parentheses that follow `label`, balanced.
 *
 * ⚠ A regex cannot do this. The sections nest, and `[\s\S]*?\)` stops at the
 * first inner close while `[\s\S]*\)` runs to the last one in the file — the two
 * obvious attempts fail in opposite directions, which is why this counts.
 */
export function balancedAfter(text: string, label: string): string | null {
  const at = text.indexOf(label);
  if (at < 0) return null;
  // The label is followed by `()(` — the empty attribute list, then the body.
  const open = text.indexOf("(", at + label.length + 2);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return null; // unbalanced — the caller reports it as unreadable
}

/** Every `(0||N…)` block at the top level of `body`, as [n, inner] pairs. */
export function topLevelBlocks(body: string): [number, string][] {
  const out: [number, string][] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "(") {
      if (depth === 0) start = i;
      depth++;
    } else if (body[i] === ")") {
      depth--;
      if (depth === 0 && start >= 0) {
        const block = body.slice(start + 1, i);
        const n = /^0\|\|(\d+)/.exec(block);
        if (n) out.push([Number(n[1]), block]);
        start = -1;
      }
    }
  }
  return out;
}

/** `s|08:00|f|12:00` → 4. ⚠ Minutes count: a 07:30 start is not 8 o'clock. */
function shiftHours(block: string): number {
  let total = 0;
  const re = /s\|(\d{2}):(\d{2})\|f\|(\d{2}):(\d{2})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    const from = Number(m[1]) * 60 + Number(m[2]);
    /*
     * ⚠ A finish of `00:00` means MIDNIGHT AT THE END of the shift, not the
     * start of the day. Read literally it makes a night shift negative, and a
     * negative day would silently shorten every duration on that calendar.
     */
    const toRaw = Number(m[3]) * 60 + Number(m[4]);
    const to = toRaw <= from ? toRaw + 24 * 60 : toRaw;
    total += (to - from) / 60;
  }
  return total;
}

/**
 * Read a `clndr_data` blob.
 *
 * ⚠ Returns `null` rather than a guess when the shape is not recognised. A scheduler
 * version writing something else must read as "no second opinion available",
 * never as "zero hours" — which would divide every duration by nothing.
 */
export function parseClndrData(data: string | undefined): XerCalendar | null {
  if (!data) return null;
  const week = balancedAfter(data, "DaysOfWeek");
  if (week === null) return null;

  const hoursByDay = new Map<number, number>();
  for (const [day, block] of topLevelBlocks(week)) {
    if (day >= 1 && day <= 7) hoursByDay.set(day, shiftHours(block));
  }
  if (hoursByDay.size === 0) return null;

  /*
   * ⚠ Exceptions are collected but NOT decoded. They are day serials in the XER scheduler's own
   * epoch, and turning them into dates is a second guess this file has no way to
   * check. They are carried so the fidelity report can say how many working-time
   * exceptions were dropped — a number nobody can act on is still better than a
   * silence that implies there were none.
   */
  const exBody = balancedAfter(data, "Exceptions");
  const exceptions = exBody === null ? [] : [...exBody.matchAll(/d\|(\d+)/g)].map((m) => Number(m[1]));

  return { hoursByDay, exceptions };
}

/**
 * The hours in a TYPICAL working day of this calendar.
 *
 * ⚠⚠ The MODE, not the mean. A five-day week with a half-day Friday averages
 * 7.2 hours and has no such day in it; every duration would then convert against
 * a day that does not exist. The mode is a day the calendar actually contains.
 * ⚠ Non-working days are excluded before the count — including them makes a
 * 5-day week average 5.7 and a 7-day week 8, which inverts the answer.
 */
export function typicalDayHours(cal: XerCalendar | null): number | null {
  if (!cal) return null;
  const working = [...cal.hoursByDay.values()].filter((h) => h > 0);
  if (working.length === 0) return null;
  const counts = new Map<number, number>();
  for (const h of working) counts.set(h, (counts.get(h) ?? 0) + 1);
  /*
   * ⚠ Ties go to the LONGER day, deliberately and arbitrarily — but written down.
   * A calendar split evenly between 8h and 4h days has no typical day at all, and
   * picking the longer one means a duration converts to FEWER days than the
   * shortest reading would give. Under-stating a duration is the error a
   * scheduler notices; over-stating it is the one that quietly eats float.
   */
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

export interface HoursPerDay {
  hours: number;
  source: "day_hr_cnt" | "clndr_data" | "default";
  /** Set when the two sources disagree — the caller reports it, never resolves it. */
  disagreement?: string;
}

/**
 * How many hours this calendar's day holds, and where the number came from.
 *
 * ⚠⚠ **`day_hr_cnt` WINS when both exist**, because it is what the XER scheduler itself states
 * and what our own exporter writes. The shifts are the check, not the authority:
 * a calendar can hold shift patterns this reader does not model — rotating
 * rosters, per-day exceptions — and preferring the derived number there would
 * substitute our arithmetic for the XER scheduler's own answer.
 *
 * ⚠ The 8 is a LAST resort and is reported as such. It is the same fallback
 * `import/scheduleXml.ts` uses, and the fidelity report has to say so out loud,
 * because a silent 8 is precisely the failure the scoping note warned about.
 */
export function hoursPerDayOf(row: Record<string, string>): HoursPerDay {
  const stated = Number(row.day_hr_cnt);
  const derived = typicalDayHours(parseClndrData(row.clndr_data));
  const statedOk = Number.isFinite(stated) && stated > 0;

  if (statedOk && derived !== null && Math.abs(stated - derived) > 0.01) {
    return {
      hours: stated,
      source: "day_hr_cnt",
      disagreement:
        `calendar "${row.clndr_name ?? row.clndr_id}" states ${stated}h per day, ` +
        `but its own shift pattern totals ${derived}h — durations are converted at ${stated}h`,
    };
  }
  if (statedOk) return { hours: stated, source: "day_hr_cnt" };
  if (derived !== null) return { hours: derived, source: "clndr_data" };
  return { hours: 8, source: "default" };
}
