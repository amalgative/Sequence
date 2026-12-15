/**
 * Resources panel ▸ a person ▸ **Calendar** — §4.1's resource calendar, edited where the person is.
 *
 * Pick the calendar theirs starts from, optionally their own weekdays and hours, and add their
 * leave (or extra working days) as date ranges. Every change goes through a REGISTERED action
 * (`resource.setCalendar`, `resource.addLeave`, `resource.removeLeave`), so the palette and an agent
 * can do exactly what this section does, and every click supplies all the arguments the action needs.
 *
 * ⚠ The calendar is the SCHEDULE's, not the workspace's (`model/resourceCalendar.ts`): it travels
 * with the file, so the section says so rather than letting it look like a pool setting.
 */

import { useRef, useState } from "react";
import { rescueFocusSoon } from "../focusRescue";
import { useSheetStore } from "../../store/sheetStore";
import type { Resource } from "../../model/resource";
import { calendarsFor } from "../../engine/bridge";
import { exceptionRuns, WEEK_ORDER } from "../../model/resourceCalendar";
import type { WeekdayName } from "../../model/dates";
import { conductor } from "../../conductor/conductor";

const DAY_SHORT: Record<WeekdayName, string> = {
  monday: "Mon",
  tuesday: "Tue",
  wednesday: "Wed",
  thursday: "Thu",
  friday: "Fri",
  saturday: "Sat",
  sunday: "Sun",
};

/** What came back from a dispatch, as one sentence to show — or null when it went through. */
async function run(name: string, params: Record<string, unknown>): Promise<string | null> {
  const r = await conductor.dispatch(name, params);
  if (!r.ok) return r.error ?? "That could not be done.";
  const result = r.result as { error?: string } | null;
  return result?.error ?? null;
}

export function ResourceCalendarSection({ resource }: { resource: Resource }) {
  const sheet = useSheetStore((s) => s.sheet);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [extra, setExtra] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  const fromRef = useRef<HTMLInputElement>(null);

  const entry = sheet.resourceCalendars[resource.id] ?? null;
  const calendars = calendarsFor(sheet);
  const project = calendars[0]!;
  const base = entry?.baseCalendarId
    ? (calendars.find((c) => c.id === entry.baseCalendarId) ?? project)
    : project;
  const workdays = entry?.workdays ?? base.workdays;
  const runs = exceptionRuns(entry?.exceptions ?? []);
  const leaveDays = (entry?.exceptions ?? []).filter((e) => !e.working).length;

  const act = async (name: string, params: Record<string, unknown>) => {
    setError(await run(name, { resource: resource.id, ...params }));
  };

  const toggleDay = (day: WeekdayName) => {
    const next = workdays.includes(day) ? workdays.filter((d) => d !== day) : [...workdays, day];
    if (next.length === 0) {
      setError("A working week needs at least one day.");
      return;
    }
    void act("resource.setCalendar", { workdays: WEEK_ORDER.filter((d) => next.includes(d)) });
  };

  const addLeave = async () => {
    if (from.trim() === "") {
      setError("Give the first day, as YYYY-MM-DD.");
      return;
    }
    const message = await run("resource.addLeave", {
      resource: resource.id,
      from: from.trim(),
      ...(to.trim() ? { to: to.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(extra ? { working: true } : {}),
    });
    setError(message);
    if (!message) {
      setFrom("");
      setTo("");
      setNote("");
    }
  };

  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        style={{ ...ghost, marginTop: 4 }}
        aria-expanded={open}
        title={`${resource.name}'s own working week and leave on this schedule`}
      >
        {open ? "▾" : "▸"} Calendar{entry ? ` (${leaveDays} day${leaveDays === 1 ? "" : "s"} leave)` : ""}
      </button>
      {open && (
        <div ref={sectionRef} style={{ marginTop: 4, paddingLeft: 6 }} data-resource-calendar={resource.id}>
          {!sheet.resourcingEnabled && (
            <div style={{ ...hint, color: "var(--danger)" }}>
              Resourcing is off for this schedule, so this calendar moves no dates until it is turned on.
            </div>
          )}
          <label style={row}>
            <span style={label}>Based on</span>
            <select
              aria-label={`${resource.name}'s calendar is based on`}
              value={entry?.baseCalendarId ?? ""}
              onChange={(e) => void act("resource.setCalendar", { base: e.target.value === "" ? null : e.target.value })}
              style={{ ...field, flex: 1 }}
            >
              <option value="">{project.name} (project)</option>
              {calendars.slice(1).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <div style={row} role="group" aria-label={`${resource.name}'s working days`}>
            <span style={label}>Works</span>
            {WEEK_ORDER.map((day) => (
              <button
                key={day}
                aria-pressed={workdays.includes(day)}
                onClick={() => toggleDay(day)}
                title={workdays.includes(day) ? `Works ${day}s — click to make it a day off` : `Does not work ${day}s — click to make it a working day`}
                style={{ ...ghost, padding: "1px 3px", ...dayLook(workdays.includes(day)) }}
              >
                {DAY_SHORT[day]}
              </button>
            ))}
          </div>
          {entry?.workdays && (
            <button onClick={() => void act("resource.setCalendar", { workdays: null })} style={{ ...ghost, marginBottom: 3 }}>
              Use {base.name}'s week
            </button>
          )}

          <label style={row}>
            <span style={label}>Hours</span>
            <input
              aria-label={`${resource.name}'s working hours a day`}
              type="number"
              min={0.5}
              max={24}
              step={0.5}
              placeholder={String(base.hoursPerDay ?? 8)}
              defaultValue={entry?.hoursPerDay ?? ""}
              key={`${resource.id}:${entry?.hoursPerDay ?? ""}`}
              onBlur={(e) => {
                const text = e.target.value.trim();
                if (text === "" && entry?.hoursPerDay === undefined) return;
                // ⚠ Empty means "the base calendar's hours", never 0 — `Number("")` is 0.
                void act("resource.setCalendar", { hoursPerDay: text === "" ? null : Number(text) });
              }}
              style={{ ...field, width: 56 }}
            />
            <span style={hint}>a day</span>
          </label>

          <div style={{ ...label, width: "auto", marginTop: 4 }}>Leave and extra days</div>
          {runs.length === 0 && <div style={hint}>None recorded.</div>}
          {runs.map((r) => (
            <div key={r.from} style={{ display: "flex", alignItems: "baseline", gap: 4, marginBottom: 2 }}>
              <span style={{ color: "var(--text)", fontSize: 11 }}>
                {r.from === r.to ? r.from : `${r.from} – ${r.to}`}
              </span>
              <span style={hint}>
                {r.working ? "works" : "away"}
                {r.note ? ` · ${r.note}` : ""}
              </span>
              <span style={{ flex: 1 }} />
              <button
                data-remove-leave
                onClick={() =>
                  void act("resource.removeLeave", { from: r.from, to: r.to }).then(() =>
                    // ⚠ This button goes with its line: on to the next ✕ still listed, or the
                    // first-day field when none is (0.6.5 accessibility re-walk).
                    rescueFocusSoon(() => [sectionRef.current?.querySelector<HTMLElement>("[data-remove-leave]"), fromRef.current]),
                  )
                }
                aria-label={`Remove ${r.from === r.to ? r.from : `${r.from} to ${r.to}`}`}
                style={ghost}
              >
                ✕
              </button>
            </div>
          ))}
          <input
            ref={fromRef}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            placeholder="From (YYYY-MM-DD)"
            aria-label={`First day of ${resource.name}'s leave`}
            style={{ ...field, marginTop: 4 }}
          />
          <input
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="To (YYYY-MM-DD, blank = one day)"
            aria-label={`Last day of ${resource.name}'s leave`}
            style={{ ...field, marginTop: 2 }}
          />
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What it is (optional)"
            aria-label="What the leave is"
            style={{ ...field, marginTop: 2 }}
          />
          <label style={{ ...hint, display: "flex", gap: 4, alignItems: "center", marginTop: 2 }}>
            <input type="checkbox" checked={extra} onChange={(e) => setExtra(e.target.checked)} />
            Extra working days, not leave
          </label>
          <button onClick={() => void addLeave()} style={{ ...field, marginTop: 2, cursor: "pointer" }}>
            {extra ? "Add working days" : "Add leave"}
          </button>
          {/* An alert, as the Backups panel's: a refused entry is said, not only shown. */}
          {error && (
            <div role="alert" style={{ color: "var(--danger)", fontSize: 10, marginTop: 4 }}>
              {error}
            </div>
          )}
          {entry && (
            <button onClick={() => void act("resource.setCalendar", { clear: true })} style={{ ...ghost, marginTop: 4 }}>
              Remove {resource.name}'s calendar
            </button>
          )}
          <div style={{ ...hint, marginTop: 4, lineHeight: 1.5 }}>
            Tasks {resource.name} drives follow this calendar, so leave moves them. A task several people drive
            works only the days they all work; a row with its own calendar keeps it. Kept with this schedule.
          </div>
        </div>
      )}
    </>
  );
}

/**
 * How a weekday button looks, working or off.
 *
 * ⚠ **Not by colour alone** (0.6.5 accessibility re-walk, WCAG 1.4.1). A day off was only dimmer
 * text and no wash — a difference of shade a person with low vision, or on a washed-out screen,
 * may not see, while `aria-pressed` told a screen reader alone. A day off is now also STRUCK
 * THROUGH and its border DASHED, so the week reads at a glance in any colours.
 */
export function dayLook(works: boolean): React.CSSProperties {
  return works
    ? { color: "var(--text)", background: "rgba(var(--wash-rgb), 0.08)", textDecoration: "none", border: "1px solid var(--border)" }
    : { color: "var(--text-dim)", background: "transparent", textDecoration: "line-through", border: "1px dashed var(--border)" };
}

const ghost: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text-dim)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 10,
  padding: "1px 5px",
};

/** ⚠ `backgroundColor`, not `background` — see `ResourcesPanel`'s `field` (the select's caret). */
const field: React.CSSProperties = {
  width: "100%",
  backgroundColor: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "3px 5px",
};

const row: React.CSSProperties = { display: "flex", alignItems: "baseline", gap: 3, marginBottom: 3, flexWrap: "wrap" };
const label: React.CSSProperties = { color: "var(--text-dim)", fontSize: 10, width: 52 };
const hint: React.CSSProperties = { color: "var(--text-dim)", fontSize: 10 };
