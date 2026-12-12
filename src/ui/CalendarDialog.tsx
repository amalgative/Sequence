/**
 * §4.1's working calendar — the editor the engine never had.
 *
 * ⚠⚠ **The engine has implemented calendars all along and nothing could supply
 * one.** `scheduleSheet(sheet, calendars?)` took the argument, seven callers
 * passed nothing, so every programme in the product ran Monday-to-Friday with
 * no exceptions — while `WorkingCalendar` compiled both-direction exceptions,
 * hours-per-day and row → resource → project precedence. Found 2026-08-20 by a
 * menu audit; `Schedule ▸ Calendars…` had been greyed since the menu was
 * written and was greyed honestly.
 *
 * ⚠ ONE calendar, the project's. §4.1 also specifies per-ROW calendars, and a
 * row names one through a `calendar` COLUMN — which nothing in this product can
 * add. Building the list here would be a field only the first entry of which
 * could ever be reached.
 */

import { useState } from "react";
import { Dialog, DialogField } from "../common/Dialog";
import { useSheetStore } from "../store/sheetStore";
import { WEEKDAY_NAMES, type WeekdayName } from "../model/dates";
import { DEFAULT_CALENDAR } from "../engine/calendar/calendar";
import { shiftMinutes, type ShiftDef } from "../model/shifts";
import type { ProjectCalendar } from "../model/scheduleSettings";
import { specRef } from "./specRef";

const SHORT: Record<WeekdayName, string> = {
  monday: "Mon",
  tuesday: "Tue",
  wednesday: "Wed",
  thursday: "Thu",
  friday: "Fri",
  saturday: "Sat",
  sunday: "Sun",
};

/**
 * `08:00-12:00, 13:00-17:00` → §4.1's shift windows.
 *
 * ⚠⚠ **A BREAK IS THE GAP BETWEEN TWO WINDOWS**, which is why this is a list
 * and not a start, an end and a lunch. An eight-hour day with an hour off is two
 * windows; a window whose end is at or before its start runs past midnight,
 * which is how §4.1's `Night shift` is written.
 *
 * ⚠ An en dash is accepted because a duration typed anywhere else in this
 * product may be pasted from a document that autocorrected the hyphen.
 */
function parseShifts(raw: string): { shifts: ShiftDef[]; bad: string[] } {
  const shifts: ShiftDef[] = [];
  const bad: string[] = [];
  for (const part of raw.split(",").map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\d{2}:\d{2})\s*[-\u2013]\s*(\d{2}:\d{2})$/.exec(part);
    if (m) shifts.push({ start: m[1]!, end: m[2]! });
    else bad.push(part);
  }
  return { shifts, bad };
}

/** `2026-01-05, 2026-04-03` → the dates, ignoring blanks and spacing. */
function parseDates(raw: string): { dates: string[]; bad: string[] } {
  const dates: string[] = [];
  const bad: string[] = [];
  for (const part of raw.split(",").map((p) => p.trim()).filter(Boolean)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(part)) dates.push(part);
    else bad.push(part);
  }
  return { dates, bad };
}

export function CalendarDialog({ onClose }: { onClose: () => void }) {
  const current = useSheetStore((s) => s.sheet.schedule.projectCalendar);
  const setProjectCalendar = useSheetStore((s) => s.setProjectCalendar);
  const hourPrecision = useSheetStore((s) => s.sheet.schedule.hourPrecision);
  const setHourPrecision = useSheetStore((s) => s.setHourPrecision);

  /**
   * ⚠ Seeded from the BUILT-IN when nothing is stored, not from an empty set.
   * A dialog that opens with no day ticked misreports the calendar in force as
   * "none", and the first thing an author does is re-tick Monday to Friday to
   * get back where they already were.
   */
  const base = current ?? DEFAULT_CALENDAR;
  const [workdays, setWorkdays] = useState<WeekdayName[]>([...base.workdays]);
  const [name, setName] = useState(current?.name ?? "Project calendar");
  const [holidays, setHolidays] = useState(
    (base.exceptions ?? []).filter((e) => !e.working).map((e) => e.date).join(", "),
  );
  const [extras, setExtras] = useState(
    (base.exceptions ?? []).filter((e) => e.working).map((e) => e.date).join(", "),
  );
  const [hours, setHours] = useState(
    (base.shifts ?? []).map((w) => `${w.start}-${w.end}`).join(", "),
  );
  const [precise, setPrecise] = useState(hourPrecision);
  const [dayHours, setDayHours] = useState(base.hoursPerDay ? String(base.hoursPerDay) : "");

  const toggle = (day: WeekdayName) =>
    setWorkdays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));

  const parsedShifts = parseShifts(hours);
  /**
   * ⚠⚠ **Validated by the ENGINE's own function, not by a second rule here.**
   * `shiftMinutes` refuses overlaps — including across midnight — a zero-length
   * window and an ambiguous `end === start`. Re-implementing those checks in the
   * dialog would be the same question answered in two places, and this codebase
   * keeps finding the copy that is wrong.
   */
  let shiftError: string | null = null;
  let shiftHours: number | null = null;
  if (parsedShifts.bad.length === 0 && parsedShifts.shifts.length > 0) {
    try {
      shiftHours = shiftMinutes(parsedShifts.shifts) / 60;
    } catch (e) {
      shiftError = (e as Error).message;
    }
  }

  /**
   * ⚠⚠ **Only meaningful when there are NO shifts.** With them the working day's
   * length is DERIVED, and a second stored number would be the same fact with
   * two answers — which is exactly the defect this field arrived alongside:
   * `hoursPerDayOf` read a stored `hoursPerDay` while the engine derived its own,
   * so a ten-hour pattern was 8 on one side and 10 on the other.
   */
  const dayHoursNumber = dayHours.trim() === "" ? null : Number(dayHours);
  const dayHoursBad =
    parsedShifts.shifts.length === 0 &&
    dayHoursNumber !== null &&
    (!Number.isFinite(dayHoursNumber) || dayHoursNumber <= 0);

  const parsedOff = parseDates(holidays);
  const parsedOn = parseDates(extras);
  const bad = [...parsedOff.bad, ...parsedOn.bad];
  const clash = parsedOff.dates.filter((d) => parsedOn.dates.includes(d));

  /**
   * ⚠⚠ **No working day is refused, not clamped.** Every duration is a calendar
   * WALK — "the nth working day from here" — so a calendar with nothing working
   * searches forward for a day that never comes. Refusing at the edge is the
   * difference between a message and a hang.
   */
  const error =
    workdays.length === 0
      ? "A calendar needs at least one working day — every duration is a walk over working days."
      : dayHoursBad
        ? "Hours a day must be a number greater than zero."
        : parsedShifts.bad.length > 0
        ? `Not a working period (use HH:MM-HH:MM): ${parsedShifts.bad.join(", ")}`
        : shiftError
          ? shiftError
          : /**
             * ⚠⚠ Refused rather than saved, because saving it does NOTHING: the
             * engine keeps a programme day-grained when its calendar has no
             * shifts. A setting that reads "on" while the dates say otherwise is
             * the silent state this codebase treats as the worst outcome.
             */
            precise && parsedShifts.shifts.length === 0
            ? "Hour precision needs working hours — give the day a shape, e.g. 08:00-12:00, 13:00-17:00."
            : bad.length > 0
        ? `Not a date (use YYYY-MM-DD): ${bad.join(", ")}`
        : clash.length > 0
          ? `Listed as both a non-working day and an extra working day: ${clash.join(", ")}`
          : null;

  const confirm = () => {
    if (error) return;
    const exceptions = [
      ...parsedOff.dates.map((date) => ({ date, working: false })),
      ...parsedOn.dates.map((date) => ({ date, working: true })),
    ];
    const next: ProjectCalendar = {
      id: current?.id ?? "cal_project",
      name: name.trim() || "Project calendar",
      // ⚠ Stored in WEEK ORDER, not in the order they were ticked. The stored
      // object is compared and diffed elsewhere, and two identical calendars
      // that differ only in array order would read as a change.
      workdays: WEEKDAY_NAMES.filter((d) => workdays.includes(d)),
      ...(exceptions.length > 0 ? { exceptions } : {}),
      ...(parsedShifts.shifts.length > 0
        ? { shifts: parsedShifts.shifts }
        : dayHoursNumber !== null
          ? { hoursPerDay: dayHoursNumber }
          : {}),
    };
    setProjectCalendar(next);
    /**
     * ⚠ The calendar FIRST, then the setting. Both go through `commit`, which
     * re-plans against the sheet it produces — writing the flag first would
     * schedule one step with hour precision on and no shifts to place work in.
     */
    if (precise !== hourPrecision) setHourPrecision(precise);
    onClose();
  };

  return (
    <Dialog title="Working calendar" onConfirm={confirm} onCancel={onClose} error={error}>
      <p style={{ fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5, margin: "0 0 8px" }}>
        Which days this programme works, and the dates that differ. Durations are counted in
        working days, so changing this re-plans every date.
      </p>

      <DialogField label="Name">
        <input
          aria-label="Calendar name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={input}
        />
      </DialogField>

      <DialogField label="Working days">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {WEEKDAY_NAMES.map((day) => {
            const on = workdays.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-label={`${SHORT[day]} working`}
                aria-pressed={on}
                onClick={() => toggle(day)}
                style={{
                  background: on ? "var(--accent)" : "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: 3,
                  color: on ? "var(--bg-app)" : "var(--text-dim)",
                  cursor: "pointer",
                  font: "inherit",
                  fontSize: 10,
                  padding: "2px 6px",
                }}
              >
                {SHORT[day]}
              </button>
            );
          })}
        </div>
      </DialogField>

      {/* ⚠⚠ **The field that had no writer.** `hoursPerDayOf` has fed every
          `parseDuration` caller since 2026-08-24 — it is what `40h` converts
          against — and NOTHING could ever set it, so every programme read a
          working day as eight hours whatever its calendar actually worked. */}
      <DialogField
        label="Hours a day"
        hint={parsedShifts.shifts.length > 0 ? "from the working hours below" : "what 40h counts against"}
      >
        <input
          aria-label="Hours a day"
          value={shiftHours !== null ? String(shiftHours) : dayHours}
          disabled={parsedShifts.shifts.length > 0}
          placeholder="8"
          onChange={(e) => setDayHours(e.target.value)}
          style={{ ...input, opacity: parsedShifts.shifts.length > 0 ? 0.6 : 1 }}
        />
      </DialogField>

      {/* ⚠⚠ §4.2's hour precision needs the day to have a SHAPE, not just a
          length. A break is the GAP between two windows, so an eight-hour day
          with an hour for lunch is written as two of them. */}
      <DialogField
        label="Working hours"
        hint={shiftHours !== null ? `${shiftHours}h a day` : "optional"}
      >
        <input
          aria-label="Working hours"
          value={hours}
          placeholder="08:00-12:00, 13:00-17:00"
          onChange={(e) => setHours(e.target.value)}
          style={input}
        />
      </DialogField>

      <DialogField label="Hour precision" hint={`Off by default${specRef("§4.2")}`}>
        <label style={{ alignItems: "center", display: "flex", fontSize: 10, gap: 5 }}>
          <input
            type="checkbox"
            aria-label="Hour precision"
            checked={precise}
            onChange={(e) => setPrecise(e.target.checked)}
          />
          <span style={{ color: "var(--text-dim)" }}>
            Plan below a day — a 4h task takes half a day, and two of them in series share one
          </span>
        </label>
      </DialogField>

      <DialogField label="Non-working" hint="shutdowns, holidays">
        <input
          aria-label="Non-working dates"
          value={holidays}
          placeholder="2026-12-25, 2026-12-28…"
          onChange={(e) => setHolidays(e.target.value)}
          style={input}
        />
      </DialogField>

      {/* ⚠ §4.1's exceptions run BOTH ways, and this is the half every other
          tool forgets: a Saturday pour is a working day inside a non-working
          weekend, and without it a calendar can only ever take days away. */}
      <DialogField label="Extra working" hint="a Saturday pour">
        <input
          aria-label="Extra working dates"
          value={extras}
          placeholder="2026-07-04…"
          onChange={(e) => setExtras(e.target.value)}
          style={input}
        />
      </DialogField>

      {current && (
        <button
          type="button"
          onClick={() => {
            setProjectCalendar(null);
            onClose();
          }}
          style={{
            background: "transparent",
            border: "1px solid var(--border)",
            borderRadius: 3,
            color: "var(--text-dim)",
            cursor: "pointer",
            font: "inherit",
            fontSize: 10,
            marginTop: 8,
            padding: "2px 6px",
          }}
        >
          Use the built-in Monday–Friday instead
        </button>
      )}
    </Dialog>
  );
}

const input: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  flex: 1,
  font: "inherit",
  fontSize: 11,
  minWidth: 0,
  padding: "2px 5px",
};
