/**
 * Interactive month calendar popover for grid date cells.
 *
 * Portaled to `document.body` with `.uisel-popup` (matching `CellPicker.tsx` and inheriting its
 * z-index from `tokens.css` with no inline `zIndex`), while keeping DOM focus in the cell's text
 * `<input>` so typing, Enter, Escape, Tab, and picking from the calendar compose seamlessly.
 */

import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { parseDate } from "../../model/coerce";
import type { DateStr } from "../../model/dates";
import type { WeekStart, DateFormat } from "../../model/displayFormat";
import { todayLocal } from "../gantt/viewport";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

const WEEKDAYS_MON = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const WEEKDAYS_SUN = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export interface CalendarGridCell {
  date: DateStr;
  day: number;
  inMonth: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatUtcDate(d: Date): DateStr {
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function parseIsoYearMonth(iso: DateStr): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  if (!Number.isFinite(year) || month < 0 || month > 11) return null;
  return { year, month };
}

/**
 * Builds a 6-week (42-cell) calendar grid for a 0-based `month` (`0..11`).
 */
export function calendarMonthGrid(
  year: number,
  month: number,
  weekStart: WeekStart = "monday",
): { weekdays: string[]; cells: CalendarGridCell[] } {
  const first = new Date(Date.UTC(year, month, 1));
  const normYear = first.getUTCFullYear();
  const normMonth = first.getUTCMonth();
  const firstDow = first.getUTCDay();
  const lead = weekStart === "sunday" ? firstDow : (firstDow + 6) % 7;
  const startMs = Date.UTC(normYear, normMonth, 1 - lead);

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startMs + i * 86_400_000);
    cells.push({
      date: formatUtcDate(d),
      day: d.getUTCDate(),
      inMonth: d.getUTCFullYear() === normYear && d.getUTCMonth() === normMonth,
    });
  }
  return {
    weekdays: weekStart === "sunday" ? [...WEEKDAYS_SUN] : [...WEEKDAYS_MON],
    cells,
  };
}

export function DateCellPicker({
  anchor,
  value,
  weekStart,
  dateFormat,
  onPick,
}: {
  anchor: HTMLElement | null;
  value: string;
  weekStart: WeekStart;
  dateFormat?: DateFormat;
  onPick: (value: string) => void;
}) {
  const today = useMemo(() => todayLocal(), []);
  const selectedDate = useMemo<DateStr | null>(() => {
    const parsed = parseDate(value, dateFormat);
    return parsed.ok && typeof parsed.value === "string" ? parsed.value : null;
  }, [value, dateFormat]);

  const [viewYm, setViewYm] = useState<{ year: number; month: number }>(
    () => parseIsoYearMonth(selectedDate ?? today) ?? { year: 2026, month: 0 },
  );

  useEffect(() => {
    if (!selectedDate) return;
    const ym = parseIsoYearMonth(selectedDate);
    if (ym) setViewYm(ym);
  }, [selectedDate]);

  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const openUp = below < 250 && r.top > below;
    setPos({
      left: Math.max(4, Math.min(r.left, window.innerWidth - 248)),
      ...(openUp ? { bottom: window.innerHeight - r.top + 2 } : { top: r.bottom + 2 }),
    });
  }, [anchor]);

  const grid = useMemo(
    () => calendarMonthGrid(viewYm.year, viewYm.month, weekStart),
    [viewYm.year, viewYm.month, weekStart],
  );

  const stepMonth = (delta: number) => {
    setViewYm((prev) => {
      const next = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() };
    });
  };

  return createPortal(
    <div
      data-date-picker
      role="dialog"
      aria-label="Date calendar picker"
      className="uisel-popup"
      onMouseDown={(e) => {
        // Keep focus inside the grid cell input while interacting with the calendar.
        e.preventDefault();
        e.stopPropagation();
      }}
      style={{
        position: "fixed",
        left: pos?.left ?? -9999,
        top: pos?.top,
        bottom: pos?.bottom,
        width: 240,
        padding: 8,
        visibility: pos ? "visible" : "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 6,
          gap: 4,
        }}
      >
        <button
          type="button"
          tabIndex={-1}
          data-date-prev-month
          aria-label="Previous month"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            stepMonth(-1);
          }}
          style={{
            width: 24,
            height: 24,
            border: "1px solid var(--border)",
            borderRadius: 3,
            background: "transparent",
            color: "var(--text)",
            cursor: "pointer",
            padding: 0,
          }}
        >
          ‹
        </button>
        <span
          data-date-month-label
          style={{ fontSize: 12, fontWeight: 600, color: "var(--text)" }}
        >
          {MONTH_NAMES[viewYm.month]} {viewYm.year}
        </span>
        <button
          type="button"
          tabIndex={-1}
          data-date-next-month
          aria-label="Next month"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            stepMonth(1);
          }}
          style={{
            width: 24,
            height: 24,
            border: "1px solid var(--border)",
            borderRadius: 3,
            background: "transparent",
            color: "var(--text)",
            cursor: "pointer",
            padding: 0,
          }}
        >
          ›
        </button>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(7, 1fr)",
          gap: 2,
          marginBottom: 4,
        }}
      >
        {grid.weekdays.map((wd) => (
          <div
            key={wd}
            style={{
              textAlign: "center",
              fontSize: 10,
              fontWeight: 600,
              color: "var(--text-dim)",
              padding: "2px 0",
            }}
          >
            {wd}
          </div>
        ))}
        {grid.cells.map((cell) => {
          const isSelected = cell.date === selectedDate;
          const isToday = cell.date === today;
          return (
            <button
              key={cell.date}
              type="button"
              tabIndex={-1}
              data-date-day={cell.date}
              aria-label={cell.date}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onPick(cell.date);
              }}
              style={{
                height: 26,
                borderRadius: 3,
                border: isToday && !isSelected ? "1px solid var(--accent)" : "1px solid transparent",
                background: isSelected ? "var(--accent)" : "transparent",
                color: isSelected
                  ? "var(--accent-fg)"
                  : cell.inMonth
                    ? "var(--text)"
                    : "var(--text-dim)",
                opacity: cell.inMonth || isSelected ? 1 : 0.45,
                fontSize: 11,
                fontWeight: isSelected ? 600 : 400,
                cursor: "pointer",
                padding: 0,
              }}
            >
              {cell.day}
            </button>
          );
        })}
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          borderTop: "1px solid var(--border)",
          paddingTop: 6,
          marginTop: 4,
        }}
      >
        <button
          type="button"
          tabIndex={-1}
          data-date-today
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onPick(today);
          }}
          style={{
            border: "1px solid var(--border)",
            borderRadius: 3,
            background: "transparent",
            color: "var(--text)",
            fontSize: 11,
            padding: "2px 8px",
            cursor: "pointer",
          }}
        >
          Today
        </button>
        <button
          type="button"
          tabIndex={-1}
          data-date-clear
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onPick("");
          }}
          style={{
            border: "1px solid var(--border)",
            borderRadius: 3,
            background: "transparent",
            color: "var(--text-dim)",
            fontSize: 11,
            padding: "2px 8px",
            cursor: "pointer",
          }}
        >
          Clear
        </button>
      </div>
    </div>,
    document.body,
  );
}
