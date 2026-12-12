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
import type { ScheduleResult } from "../../engine/schedule/types";
import { addMinutes, fromDayIndex, type Instant } from "../../model/dates";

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
    lines.push(
      "BEGIN:VEVENT",
      // ⚠ Stable across re-exports, so a calendar UPDATES its event rather than
      // adding a second one. Row ids are stable; positions are not.
      `UID:${row.id}@manage.amalgative.com`,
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
        `${milestone ? "Milestone" : "Task"}${task.totalFloat === null ? "" : ` · total float ${task.totalFloat}d`}${task.critical ? " · critical" : ""}`,
      )}`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
