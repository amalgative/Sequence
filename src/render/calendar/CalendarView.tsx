/**
 * Calendar view — `spec.md` §6.4, ROADMAP 3.7.
 *
 * "Month, week and agenda. Tasks render as spans, milestones as points."
 * Overlays: holidays from the project calendar.
 *
 * DOM, not canvas — see the note in `layout.ts`. A7's canvas argument is about
 * thousands of bars; a month is thirty cells.
 *
 * §6.4's "drag to reschedule with the same auto/manual flow as §6.2" is wired,
 * and it really is the same one: both surfaces dispatch through
 * `../scheduleMove`, which owns the auto/manual decision, the move limit and the
 * notice wording. This file only works out how many days the pointer travelled.
 * ⚠ The flow stopped ASKING on 2026-10-03 (by ruling): it commits at once and the
 * notice says what was written, with Undo — see `../scheduleMove`'s header.
 *
 * ⚠ That module exists because of the note this comment used to carry: bolting a
 * parallel copy onto the calendar is how two surfaces end up disagreeing about
 * what a drag means — and the session suppression in particular was a `useRef`
 * inside the Gantt, so agreeing once on the timeline would not have counted here.
 */

import { useMemo, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { compileCalendars, DEFAULT_CALENDAR } from "../../engine/calendar/calendar";
import { fromDayIndex, toDayIndex, type DayIndex } from "../../model/dates";
import { agenda, calendarExceptionMap, calendarGrid, shiftAnchor, weekdayHeadings, type CalendarMode } from "./layout";
import { useSettingsStore } from "../../state/settingsStore";
import { logicEarliest, rowNameOf } from "../scheduleMove";
import { commitDragPlan, planBarDrag } from "../gantt/dragPreview";
import { todayLocal } from "../gantt/viewport";
import { useNoticeStore } from "../../state/noticeStore";
import { formatDate } from "../../model/displayFormat";
import { useLookAheadLens } from "../lookAheadLens";
import { LookAheadBanner } from "../LookAheadBanner";
import { conductor } from "../../conductor/actions";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const btn: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 11,
  padding: "2px 8px",
};

export function CalendarView() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const select = useSheetStore((s) => s.select);
  const criticalOnly = useSheetStore((s) => s.view.criticalOnly);
  const setCriticalOnly = useSheetStore((s) => s.setCriticalOnly);
  /**
   * Settings ▸ Grid ▸ Dates and units ▸ "First day of the week" — the same value
   * the Gantt header reads, through the same `startOfWeek`. ⚠ Until 2026-10-02
   * this view drew Monday-first from its own copy whatever the setting said.
   */
  const weekStart = useSettingsStore((s) => s.settings.grid.firstDayOfWeek);

  /**
   * §5.5's look-ahead mode (2026-10-03). While it is on, this view shows only the
   * look-ahead's rows, over exactly the weeks its window covers, with the days outside the window
   * dimmed and the pulled-in predecessors ringed. Month, week and agenda are put aside, not changed:
   * Exit returns to whichever was showing.
   */
  const lens = useLookAheadLens();
  const lensRange = useMemo(
    () => (lens ? { from: toDayIndex(lens.window.from), to: toDayIndex(lens.window.to) } : null),
    [lens],
  );
  const [mode, setMode] = useState<CalendarMode>("month");
  const [anchor, setAnchor] = useState<string>(
    () => sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "2026-01-05",
  );

  /**
   * §6.4 — "Drag to reschedule with the same auto/manual flow as §6.2."
   *
   * ⚠ **The same flow, via the same module** (`../scheduleMove`). This view
   * decides nothing about what a drag means; it works out how many days the
   * pointer travelled and hands that over. The header note above is the reason.
   *
   * ⚠ Plain mouse events, not HTML5 drag-and-drop: the Gantt already works this
   * way, and dragging a `draggable` element cannot be driven by the test
   * harness, so a DnD version would be unverifiable.
   */
  const [drag, setDrag] = useState<{ rowId: string; fromDay: DayIndex; overDay: DayIndex } | null>(
    null,
  );

  const dayUnderPointer = (e: MouseEvent | React.MouseEvent): DayIndex | null => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cell = el?.closest<HTMLElement>("[data-day]");
    const raw = cell?.dataset.day;
    return raw === undefined ? null : Number(raw);
  };

  const beginDrag = (rowId: string, e: React.MouseEvent) => {
    /**
     * ⚠ **The span has to stop hit-testing BEFORE the origin is read.**
     * `elementFromPoint` returns the topmost element, which at mousedown is the
     * span being grabbed — so `closest("[data-day]")` found nothing, `from` was
     * null, and the drag returned early EVERY time. Not a harness artefact: no
     * drag could ever have started, for anyone.
     *
     * The `pointerEvents: "none"` in the style below only applies once drag
     * state exists, which is a render too late. Suppressing it for the duration
     * of this one hit test is what makes the first reading possible at all.
     */
    const el = e.currentTarget as HTMLElement;
    const restore = el.style.pointerEvents;
    el.style.pointerEvents = "none";
    const from = dayUnderPointer(e);
    el.style.pointerEvents = restore;

    if (from === null || !derived) return;
    e.preventDefault();
    // Listeners attach HERE rather than in an effect keyed on state — the effect
    // version subscribes a render too late and drops fast drags. The Gantt's
    // fill handle carries the same note and the same reason.
    const dragState = { rowId, fromDay: from, overDay: from };
    setDrag(dragState);

    const move = (m: MouseEvent) => {
      const over = dayUnderPointer(m);
      if (over !== null) {
        dragState.overDay = over;
        setDrag({ ...dragState });
      }
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      setDrag(null);
      const days = dragState.overDay - dragState.fromDay;
      const result = useSheetStore.getState().derived;
      if (days === 0 || !result) return;
      // §6.2's flow, shared with the Gantt (`scheduleMove.ts`): no question first — it commits as one
      // undo step and says what it wrote, with Undo. ⚠ A drag earlier stops where logic allows; a
      // started or finished row moves its ACTUAL dates, never past the data date (or today).
      // ⚠ The Gantt's own planner, so the two surfaces word, tone and limit a move identically.
      const before = useSheetStore.getState().sheet;
      const unstarted = result.tasks.get(rowId)?.status === "notStarted";
      const dateFormat = useSettingsStore.getState().settings.grid.dateFormat;
      const plan = planBarDrag({
        sheet: before,
        result,
        drag: { rowId, zone: "move", dxDays: days },
        earliest: days < 0 && unstarted ? logicEarliest(before, rowId) : null,
        nameOf: rowNameOf(before),
        fmt: (d) => formatDate(d, dateFormat),
        today: todayLocal(),
      });
      if (!plan) return;
      commitDragPlan(
        plan,
        {
          getSheet: () => useSheetStore.getState().sheet,
          // One commit — §2.2. A drag is one gesture and undoes in one press.
          setCells: (w) => useSheetStore.getState().setCells(w as never),
          show: (text, opts) => useNoticeStore.getState().show(text, opts),
        },
      );
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const nameOf = (id: string) =>
    String(sheet.rows.find((r) => r.id === id)?.cells[sheet.columns[0]?.id ?? ""] ?? "");

  const grid = useMemo(() => {
    if (!derived) return null;
    // Summaries are spans of their children, and a calendar showing both draws
    // the same fortnight twice at two heights.
    const rowIds = lens
      ? [...lens.rows.rowIds]
      : sheet.rows
          .map((r) => r.id)
          .filter((id) => {
            const task = derived.tasks.get(id);
            if (task?.role === "summary") return false;
            return !criticalOnly || task?.critical === true;
          });
    return calendarGrid({ anchor, mode: lens ? "week" : mode, result: derived, rowIds, weekStart, range: lensRange });
  }, [derived, sheet.rows, anchor, mode, weekStart, lens, lensRange, criticalOnly]);

  /**
   * §6.4's holiday overlay, using the active sheet's project calendar when present
   * and falling back to DEFAULT_CALENDAR otherwise.
   */
  const working = useMemo(() => {
    if (!grid) return () => true;
    const projectCalendar = sheet.schedule.projectCalendar ?? DEFAULT_CALENDAR;
    try {
      const cal = compileCalendars([projectCalendar], grid.from, grid.to).get(projectCalendar.id);
      return (d: DayIndex) => (cal ? cal.isWorking(d) : true);
    } catch {
      // A calendar window that does not cover the grid is not worth a blank view.
      return () => true;
    }
  }, [grid, sheet.schedule.projectCalendar]);
  const exceptions = useMemo(() => calendarExceptionMap(sheet.schedule.projectCalendar), [sheet.schedule.projectCalendar]);

  if (!derived || !grid) {
    return (
      <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13 }}>
        This sheet has no schedule enabled, so there is nothing to show on a calendar.
      </div>
    );
  }

  const anchorDay = toDayIndex(anchor);
  const anchorMonth = new Date(fromDayIndex(anchorDay) + "T00:00:00Z").getUTCMonth();
  const title = lens
    ? `${lens.window.from} → ${lens.window.to}`
    : mode === "month"
      ? `${MONTHS[anchorMonth]} ${new Date(fromDayIndex(anchorDay) + "T00:00:00Z").getUTCFullYear()}`
      : mode === "agenda"
        // Agenda is a rolling window, not a calendar unit, so it names its own
        // span rather than borrowing a week's label.
        ? `${fromDayIndex(grid.from)} → ${fromDayIndex(grid.to)}`
        : `Week of ${fromDayIndex(grid.from)}`;

  const laneH = 17;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {lens && <LookAheadBanner lens={lens} />}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "6px 10px",
          borderBottom: "1px solid var(--border)",
          flex: "0 0 auto",
        }}
      >
        {/* ⚠ In look-ahead mode ‹ › step the WINDOW a week — the same action as the banner's
            buttons — rather than paging a calendar the look-ahead has fixed to its own span. */}
        <button
          aria-label="Previous"
          onClick={() => (lens ? void conductor.dispatch("schedule.setLookAhead", { step: -1 }) : setAnchor(shiftAnchor(anchor, mode, -1)))}
          style={btn}
        >
          ‹
        </button>
        <button
          aria-label="Next"
          onClick={() => (lens ? void conductor.dispatch("schedule.setLookAhead", { step: 1 }) : setAnchor(shiftAnchor(anchor, mode, 1)))}
          style={btn}
        >
          ›
        </button>
        <strong style={{ fontSize: 13, color: "var(--text)" }}>{title}</strong>
        {!lens && (
          <button
            type="button"
            onClick={() => setAnchor(todayLocal())}
            style={btn}
          >
            Today
          </button>
        )}
        {sheet.schedule.projectCalendar && (
          <span
            data-project-calendar
            title={`Project calendar: ${sheet.schedule.projectCalendar.name}`}
            style={{
              fontSize: 11,
              color: "var(--text-dim)",
              padding: "1px 6px",
              border: "1px solid var(--border)",
              borderRadius: 4,
            }}
          >
            {sheet.schedule.projectCalendar.name}
          </span>
        )}
        <span style={{ flex: 1 }} />
        {!lens && (<>
        <button
          type="button"
          aria-pressed={criticalOnly}
          onClick={() => setCriticalOnly(!criticalOnly)}
          style={{ ...btn, opacity: criticalOnly ? 1 : 0.6 }}
        >
          Critical only
        </button>
        <button
          aria-pressed={mode === "month"}
          onClick={() => setMode("month")}
          style={{ ...btn, opacity: mode === "month" ? 1 : 0.6 }}
        >
          Month
        </button>
        <button
          aria-pressed={mode === "week"}
          onClick={() => setMode("week")}
          style={{ ...btn, opacity: mode === "week" ? 1 : 0.6 }}
        >
          Week
        </button>
        <button
          aria-pressed={mode === "agenda"}
          onClick={() => setMode("agenda")}
          style={{ ...btn, opacity: mode === "agenda" ? 1 : 0.6 }}
        >
          Agenda
        </button>
        </>)}
      </div>

      {mode === "agenda" && !lens ? (
        <AgendaList
          entries={agenda({
            anchor,
            mode: "agenda",
            result: derived,
            rowIds: sheet.rows
              .map((r) => r.id)
              .filter((id) => {
                const task = derived.tasks.get(id);
                if (task?.role === "summary") return false;
                return !criticalOnly || task?.critical === true;
              }),
          })}
          nameOf={nameOf}
          onSelect={(id) => select(id as never, selection.columnId)}
        />
      ) : (
        <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", flex: "0 0 auto" }}>
        {weekdayHeadings(weekStart).map((d) => (
          <div
            key={d}
            style={{
              padding: "3px 6px",
              fontSize: 11,
              color: "var(--text-dim)",
              borderBottom: "1px solid var(--border)",
            }}
          >
            {d}
          </div>
        ))}
      </div>

      <div style={{ flex: "1 1 auto", minHeight: 0, overflow: "auto" }}>
        {grid.weeks.map((week) => (
          <div
            key={week.days[0]}
            style={{
              position: "relative",
              display: "grid",
              gridTemplateColumns: "repeat(7, 1fr)",
              minHeight: 34 + week.laneCount * laneH,
              borderBottom: "1px solid var(--border)",
            }}
          >
            {week.days.map((d) => {
              // ⚠ In look-ahead mode "in" means inside the WINDOW: the weeks either side of it
              // are drawn so a span crossing its edge is not cut off, and dimmed like a month
              // view's neighbouring days.
              const inMonth = lensRange
                ? d >= lensRange.from && d <= lensRange.to
                : mode === "week" ||
                  new Date(fromDayIndex(d) + "T00:00:00Z").getUTCMonth() === anchorMonth;
              const exc = exceptions.get(fromDayIndex(d));
              return (
                <div
                  key={d}
                  // ⚠ The drag hit-target. A `data-day` per cell plus
                  // `elementFromPoint` gives a 2-D drag — across the week AND
                  // down to the next one — with no geometry arithmetic, and so
                  // nothing to drift out of step with the layout module.
                  data-day={d}
                  title={exc?.note}
                  style={{
                    borderRight: "1px solid var(--border)",
                    // §6.4's overlay. The SAME wash the Gantt uses for a
                    // non-working day (`Gantt.tsx`'s `nonWorking`), so the two
                    // surfaces showing the same fact do not disagree about how
                    // it looks — and a wash rather than a hue, so it reads as
                    // "nothing happens here" without competing with the spans.
                    background: working(d) ? "transparent" : "rgba(var(--wash-rgb), 0.035)",
                    // Days from the neighbouring month are real and carry real
                    // spans; they are dimmed, never hidden.
                    opacity: inMonth ? 1 : 0.45,
                    padding: "2px 5px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
                    <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                      {new Date(fromDayIndex(d) + "T00:00:00Z").getUTCDate()}
                    </span>
                    {exc?.note && (
                      <span
                        data-calendar-exception
                        style={{
                          fontSize: 10,
                          color: "var(--text-dim)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {exc.note}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {week.segments.map((s) => {
              const selected = s.rowId === selection.rowId;
              const label = nameOf(s.rowId);
              // §5.5 — a pulled-in predecessor, ringed in the danger colour as the Gantt rings it.
              const holdingUp = lens?.rows.predecessors.has(s.rowId) ?? false;
              return (
                <button
                  key={`${s.rowId}-${s.fromCol}`}
                  title={`${label} — ${derived.tasks.get(s.rowId)?.start} → ${derived.tasks.get(s.rowId)?.finish}${holdingUp ? " · not started, holding up work in the look-ahead" : ""}`}
                  data-lookahead-predecessor={holdingUp ? "true" : undefined}
                  onClick={() => select(s.rowId as never, selection.columnId)}
                  onMouseDown={(e) => beginDrag(s.rowId, e)}
                  style={{
                    position: "absolute",
                    left: `calc(${(s.fromCol / 7) * 100}% + 3px)`,
                    width: `calc(${((s.toCol - s.fromCol + 1) / 7) * 100}% - 6px)`,
                    top: 20 + s.lane * laneH,
                    height: laneH - 3,
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "0 5px",
                    fontSize: 11,
                    textAlign: "left",
                    // ⚠ The foreground has to follow whichever fill this span
                    // actually uses: white on light's danger reads at 4.83:1 and
                    // on dark's at 3.03:1. Both are derived by the theme engine.
                    color: s.critical ? "var(--danger-fg)" : "var(--accent-fg)",
                    background: s.milestone
                      ? "transparent"
                      : s.critical
                        ? "var(--danger, #c0392b)"
                        : "var(--accent, #2c6fb5)",
                    border: selected ? "1px solid var(--text)" : "1px solid transparent",
                    // ⚠ A solid ring, never a dash — dash is reserved on the Gantt (§6.2) and the
                    // two surfaces should mark the same row the same way.
                    boxShadow: holdingUp ? "0 0 0 2px var(--danger, #c0392b)" : undefined,
                    // A continuation is square where it runs on and round where
                    // it really begins or ends — the shape says which.
                    borderTopLeftRadius: s.continuesLeft ? 0 : 3,
                    borderBottomLeftRadius: s.continuesLeft ? 0 : 3,
                    borderTopRightRadius: s.continuesRight ? 0 : 3,
                    borderBottomRightRadius: s.continuesRight ? 0 : 3,
                    cursor: drag?.rowId === s.rowId ? "grabbing" : "grab",
                    // ⚠ The dragged span stops taking pointer events so
                    // `elementFromPoint` sees the day cell UNDER it rather than
                    // the span itself — otherwise every drag reports zero days.
                    pointerEvents: drag?.rowId === s.rowId ? "none" : "auto",
                    opacity: drag?.rowId === s.rowId ? 0.55 : 1,
                    overflow: "hidden",
                    whiteSpace: "nowrap",
                  }}
                >
                  {s.milestone && (
                    <span style={{ color: s.critical ? "var(--danger, #c0392b)" : "var(--text)" }}>◆</span>
                  )}
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      color: s.milestone
                        ? "var(--text)"
                        : s.critical
                          ? "var(--danger-fg)"
                          : "var(--accent-fg)",
                    }}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
        </>
      )}
    </div>
  );
}

/**
 * §6.4's agenda — a chronological list of what starts and what finishes.
 *
 * The mode a site team reads on a phone, so it is a list and not a grid: days
 * with nothing happening are omitted entirely rather than drawn empty. A wall of
 * blank cells is what makes a month view useless on a small screen.
 */
function AgendaList({
  entries,
  nameOf,
  onSelect,
}: {
  entries: ReturnType<typeof agenda>;
  nameOf: (id: string) => string;
  onSelect: (rowId: string) => void;
}) {
  if (entries.length === 0) {
    return (
      <div style={{ padding: 20, color: "var(--text-dim)", fontSize: 12 }}>
        Nothing starts or finishes in the next four weeks.
      </div>
    );
  }
  return (
    <div style={{ flex: "1 1 auto", minHeight: 0, overflow: "auto", padding: "6px 10px" }}>
      {entries.map((e) => (
        <div key={e.day} style={{ display: "flex", gap: 10, padding: "5px 0", borderBottom: "1px solid var(--border)" }}>
          <div style={{ width: 92, flex: "0 0 auto", fontSize: 11, color: "var(--text-dim)" }}>
            {fromDayIndex(e.day)}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            {e.starting.map((s) => (
              <button
                key={`s-${s.rowId}`}
                onClick={() => onSelect(s.rowId)}
                style={{
                  display: "block",
                  background: "transparent",
                  border: 0,
                  padding: 0,
                  font: "inherit",
                  fontSize: 12,
                  textAlign: "left",
                  cursor: "pointer",
                  color: s.critical ? "var(--danger, #c0392b)" : "var(--text)",
                }}
              >
                {s.milestone ? "◆ " : "▶ "}
                {nameOf(s.rowId)}
                <span style={{ color: "var(--text-dim)" }}>{s.milestone ? "" : " starts"}</span>
              </button>
            ))}
            {e.finishing.map((f) => (
              <button
                key={`f-${f.rowId}`}
                onClick={() => onSelect(f.rowId)}
                style={{
                  display: "block",
                  background: "transparent",
                  border: 0,
                  padding: 0,
                  font: "inherit",
                  fontSize: 12,
                  textAlign: "left",
                  cursor: "pointer",
                  color: f.critical ? "var(--danger, #c0392b)" : "var(--text-dim)",
                }}
              >
                {"◀ "}
                {nameOf(f.rowId)}
                <span style={{ color: "var(--text-dim)" }}> finishes</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
