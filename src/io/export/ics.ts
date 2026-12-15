/**
 * §12.11's ICS export — "Milestones and dated rows, as a subscribable calendar
 * feed".
 *
 * ⚠ **This writes a FILE, not a feed.** A subscribable feed is a URL the
 * calendar re-fetches; that needs the published-link surface (§14.3) and is not
 * this. What ships here is the same document, saved once — every caller must
 * say so, because a calendar that silently never updates is worse than no
 * calendar. The action's description and the menu label both say "file".
 *
 * Pure, and `now` is injected rather than read, so the output is deterministic
 * and a test can assert the whole document.
 */

import type { Sheet } from "../../model/sheet";
import type { ReportBuilder } from "../fidelity";
import type { ScheduleResult, TaskResult } from "../../engine/schedule/types";
import { addMinutes, fromDayIndex, type Instant } from "../../model/dates";
import { recurringTaskReader } from "../../model/recurrence";

export interface ScheduleIcsInput {
  sheet: Sheet;
  result: ScheduleResult | null;
  /** Epoch ms for DTSTAMP. Injected — see the module note. */
  now: number;
  /**
   * `milestones` is the default because it is what a calendar is FOR: a
   * subscriber wants the dates that matter, and 400 multi-day bars imported into
   * a personal calendar is not a schedule, it is a wall of colour.
   */
  scope?: "milestones" | "all";
  /** §17.3's fidelity report — see `csv.ts` for why it is filled here. */
  report?: ReportBuilder;
}

/** RFC 5545 TEXT escaping. ⚠ Backslash FIRST, or the others get double-escaped. */
function icsText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    // ⚠ `"\\;"`, not `"\;"`. The second is an unknown escape and JS quietly
    // yields a bare `;` — so semicolons went out UNESCAPED, and `;` is ICS's
    // parameter separator: a row named "Phase 1; Phase 2" would have broken the
    // property structure of every calendar that read it. Caught by a test.
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * RFC 5545 content lines are folded at 75 OCTETS, not characters.
 *
 * ⚠ Measured in UTF-8 bytes and never split inside a character: a task name with
 * an accent or an em-dash is multi-byte, and folding mid-sequence produces a
 * file that some readers reject outright and others render as mojibake.
 */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  // 74 on continuation lines: the leading space counts toward the 75.
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (curBytes + n > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
    }
    cur += ch;
    curBytes += n;
  }
  if (cur) out.push(cur);
  return out.map((l, i) => (i === 0 ? l : " " + l)).join("\r\n");
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const dateOnly = (d: string) => d.replace(/-/g, "");

/**
 * §4.2's sub-day form — `20260105T080000`, **FLOATING local time**.
 *
 * ⚠⚠ **No `Z` and no `TZID`, and that is the whole point.** `model/dates.ts`
 * refuses timezones on purpose: *"a programme's '3 March' is the same day in
 * Perth and London"*. A floating time in RFC 5545 means exactly that — whatever
 * the reader's clock says — so it carries the engine's own guarantee across.
 * Stamping `Z` would claim these were UTC and shift every event by the reader's
 * offset; a `TZID` would invent a zone nobody entered.
 *
 * ⚠ Seconds are always `00`. §4.2 asks for HOUR precision, and `Instant` holds
 * whole minutes — emitting anything else would be inventing a field.
 */
const dateTime = (at: Instant) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dateOnly(fromDayIndex(at.day))}T${pad(Math.floor(at.minute / 60))}${pad(at.minute % 60)}00`;
};

export function toIcs(input: ScheduleIcsInput): string {
  const { sheet, result, now, scope = "milestones", report } = input;

  if (report) {
    /**
     * ⚠⚠ **The most important line any export of this product can print.** The
     * module header already says it — "this writes a FILE, not a feed" — and
     * §12.11 asks for a subscribable feed as well. A calendar file goes stale
     * silently while continuing to look current, and a stale programme in
     * somebody's calendar is worse than no programme, because they are relying
     * on it. `sequence.exportSchedule` is registered `partial` for exactly this.
     */
    report.approximated(
      "The calendar itself",
      "A file, saved once — not a subscribable feed that a calendar re-fetches. It will never update itself: re-export after the schedule changes, or the dates in your calendar will quietly be wrong.",
    );
  }
  const nameOf = (row: { cells: Record<string, unknown> }) =>
    String(row.cells[sheet.columns[0]?.id ?? ""] ?? "").trim();

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Amalgative//Sequence//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${icsText(sheet.name || "Schedule")}`,
  ];

  /**
   * Recurring tasks (0.6.5) whose occurrences went into the file as events — counted as they are
   * written, so a series the milestones-only default left out is not reported.
   */
  const recurringWritten = new Set<string>();
  // ⚠ Indexed once — `recurringTaskOf` per row scanned every row for each (0.6.5 performance pass).
  const recurringTaskOf = recurringTaskReader(sheet);
  for (const row of sheet.rows) {
    const task = result?.tasks.get(String(row.id));
    if (!task || !task.start) continue;
    const milestone = task.role === "milestone";
    if (scope === "milestones" && !milestone) {
      report?.dropped("Non-milestone rows", "Only milestones were exported, which is the default: a calendar is for the dates that matter, and hundreds of multi-day bars in a personal calendar is a wall of colour. Export again including every row if you need them.");
      continue;
    }
    // A summary is a rollup of its children, so exporting both duplicates every
    // date under a second name.
    if (task.role === "summary") {
      report?.dropped("Summary rows", "Excluded deliberately — a summary rolls up its children, so exporting both would duplicate every date under a second name.");
      continue;
    }

    report?.carried(milestone ? "Milestones" : "Dated rows");
    const title = nameOf(row) || "(untitled)";
    /**
     * §4.2's split task — ONE EVENT PER PIECE OF WORK, decided 2026-10-18. A calendar answers
     * "when is this happening", and a single event across a pause says the work is happening
     * while it is stopped: the crew is booked on days nobody is on site. So each piece is its own
     * event, titled "(part 1 of 2)", and the pause is the gap between them, as on the bar.
     * ⚠ The FIRST piece keeps the row's own UID, so an event already in somebody's calendar from
     * before the split is updated into the first piece rather than left beside it; the later
     * pieces add `-2`, `-3`, … — stable while the pause stays where it is.
     */
    const series = recurringTaskOf(String(row.id));
    if (series !== null && series !== String(row.id)) recurringWritten.add(series);
    const pieces: Piece[] = !milestone && (task.segments?.length ?? 0) > 1 ? task.segments! : [task];
    if (pieces.length > 1) report?.carried("Split tasks, an event for each piece of work");
    pieces.forEach((piece, k) => {
      const part = pieces.length > 1 ? `part ${k + 1} of ${pieces.length}` : "";
      lines.push(...eventLines(String(row.id), k, part ? `${title} (${part})` : title, piece, milestone, part, task, now));
    });
  }

  /**
   * ⚠ Each occurrence is its OWN event, not one repeating event (no RRULE): an occurrence can be
   * moved, slipped or progressed on its own, and a rule would put it back on the pattern's date. So
   * the calendar has every date right and nothing that says they belong together — in the Schedule
   * XML and XER lines' words.
   */
  if (recurringWritten.size > 0) {
    report?.approximated(
      "recurring task",
      "Each occurrence of a recurring task is written as its own event on its scheduled date, not as one repeating event, so an occurrence moved off the pattern keeps its own date. The calendar shows every occurrence but not the pattern, and does not know they belong together.",
      recurringWritten.size,
    );
  }

  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** What an event is drawn from — the whole task, or one piece of a split one. */
type Piece = Pick<TaskResult, "start" | "startDay" | "finishDay" | "startAt" | "finishAt">;

function eventLines(rowId: string, k: number, title: string, task: Piece, milestone: boolean, part: string, facts: TaskResult, now: number): string[] {
  return [
    "BEGIN:VEVENT",
    // ⚠ Stable across re-exports, so a calendar UPDATES its event rather than
    // adding a second one. Row ids are stable; positions are not.
    `UID:${rowId}${k > 0 ? `-${k + 1}` : ""}@manage.amalgative.com`,
    `DTSTAMP:${stamp(now)}`,
    `SUMMARY:${icsText(title)}`,
    /**
     * ⚠⚠ **DTEND IS EXCLUSIVE EITHER WAY (RFC 5545 3.8.2.2) — but the "+1"
     * MEANS SOMETHING DIFFERENT ON EACH.** All-day: a task finishing the 9th
     * ends `20260110`, and using the finish date directly is the classic ICS
     * bug — every event renders a day short and a one-day milestone renders as
     * nothing at all. Timed: the end is the moment work STOPS, so it is
     * `finishAt` plus ONE MINUTE, because `finishAt` is the last minute worked.
     *
     * ⚠ A minute, not a day. Adding a day here would give every four-hour task
     * a twenty-eight hour event — the same off-by-one, one unit up.
     *
     * ⚠⚠ A MILESTONE needs no special case at hour precision. Its `startAt`
     * and `finishAt` are the same moment, so the rule above yields a
     * one-minute event — which is why the all-day branch has to name the
     * milestone and this one does not. A zero-length event renders as nothing
     * in most clients, which is the same reason the all-day branch adds a day.
     */
    ...(task.startAt && task.finishAt
      ? [
          `DTSTART:${dateTime(task.startAt)}`,
          `DTEND:${dateTime(addMinutes(task.finishAt, 1))}`,
        ]
      : [
          `DTSTART;VALUE=DATE:${dateOnly(task.start)}`,
          `DTEND;VALUE=DATE:${dateOnly(fromDayIndex((milestone ? task.startDay : task.finishDay) + 1))}`,
        ]),
    // Float and criticality are why a date moves; a bare date in a calendar
    // invites "why is this the date?" with nowhere to look.
    `DESCRIPTION:${icsText(
      // ⚠ No float clause on a FINISHED row — it has none (`null`; decided 2026-10-02:
      // blank, as the established schedulers show it), and "total float nulld" or "0d" would both be wrong.
      `${milestone ? "Milestone" : "Task"}${part ? ` · ${part}` : ""}${facts.totalFloat === null ? "" : ` · total float ${facts.totalFloat}d`}${facts.critical ? " · critical" : ""}`,
    )}`,
    "END:VEVENT",
  ];
}
