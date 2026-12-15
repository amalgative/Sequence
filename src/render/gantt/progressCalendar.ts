/**
 * The progress line's per-row calendars, for the screen's two readers (`Gantt.tsx` draws the line,
 * `ScheduleView.tsx` says it).
 *
 * ⚠ The ONE implementation is `engine/progressCalendar.ts`, moved there in 0.6.5 so the printed plot
 * and the Gantt image — which may not import `render/` — measure the line on the same calendars as
 * the screen. Re-exported rather than copied: two copies would be two answers.
 */
export { progressCalendarFor, type ProgressCalendarFor } from "../../engine/progressCalendar";
