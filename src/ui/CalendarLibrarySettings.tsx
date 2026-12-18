/**
 * Settings ▸ Scheduling ▸ Calendars (`spec.md` §18.2.1, §4.1).
 *
 * Workspace calendar library: save a programme's calendar as a reusable workspace
 * standard, apply a saved calendar as the active sheet's project calendar, or add
 * it as a named per-row calendar.
 */

import { useRef, useState } from "react";
import { DEFAULT_CALENDAR } from "../engine/calendar/calendar";
import type { ProjectCalendar } from "../model/scheduleSettings";
import { newId } from "../model/ids";
import { useCalendarLibraryStore } from "../state/calendarLibraryStore";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { heading, hint, label, metaBtn } from "./settingsType";
import { specRef } from "./specRef";

const row: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  flexWrap: "wrap",
  padding: "8px 0",
  borderBottom: "1px solid var(--border)",
};

function describeCalendar(cal: ProjectCalendar): string {
  const days = `${cal.workdays.length}d/wk`;
  const hours = cal.shifts?.length
    ? `${cal.shifts.map((s) => `${s.start}-${s.end}`).join(", ")}`
    : `${cal.hoursPerDay ?? 8}h/day`;
  const exCount = cal.exceptions?.length ?? 0;
  return `${days} · ${hours}${exCount > 0 ? ` · ${exCount} exception${exCount === 1 ? "" : "s"}` : ""}`;
}

export function CalendarLibrarySettings() {
  const library = useCalendarLibraryStore((s) => s.calendars);
  const projectCalendar = useSheetStore((s) => s.sheet.schedule.projectCalendar);
  const sheetCalendars = useSheetStore((s) => s.sheet.schedule.calendars ?? []);
  const [saveName, setSaveName] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleExportJson = async () => {
    const res = await conductor.dispatch("calendar.exportLibraryJson", {});
    if (!res.ok) return;
    const payload = res.result as { json?: string; count?: number };
    if (!payload.json) return;
    await saveArtifact({
      defaultName: "amalgative-calendars.json",
      data: payload.json,
      mime: "application/json",
      format: ARTIFACT_FORMATS.json,
      title: "Export workspace calendars",
    });
    setStatus(`Exported ${payload.count ?? library.length} workspace calendar(s) to JSON.`);
  };

  const handleImportJson = async (file: File) => {
    const text = await file.text();
    const res = await conductor.dispatch("calendar.importLibraryJson", { json: text, replace: false });
    if (!res.ok) {
      setStatus(res.error ?? "Could not import calendar JSON.");
      return;
    }
    const payload = res.result as { error?: string; imported?: number; skipped?: number };
    if (payload.error) {
      setStatus(payload.error);
      return;
    }
    setStatus(
      `Imported ${payload.imported ?? 0} calendar(s)${
        (payload.skipped ?? 0) > 0 ? ` (${payload.skipped} skipped)` : ""
      }.`,
    );
  };

  const activeCal: ProjectCalendar = projectCalendar ?? {
    id: DEFAULT_CALENDAR.id,
    name: DEFAULT_CALENDAR.name,
    workdays: [...DEFAULT_CALENDAR.workdays],
    hoursPerDay: DEFAULT_CALENDAR.hoursPerDay,
  };

  const handleSaveCurrent = () => {
    const trimmed = saveName.trim();
    const existingById = projectCalendar ? library.find((c) => c.id === projectCalendar.id) : undefined;
    const saved: ProjectCalendar = {
      ...activeCal,
      id: existingById ? projectCalendar!.id : trimmed || !projectCalendar ? `cal_${newId("row").slice(4)}` : activeCal.id,
      name: trimmed || activeCal.name,
    };
    useCalendarLibraryStore.getState().upsert(saved);
    setSaveName("");
    setStatus(`Saved "${saved.name}" to workspace calendar library.`);
  };

  return (
    <div>
      <div style={{ ...hint, marginBottom: 10 }}>
        Save working calendars in your workspace library{specRef("§4.1")} so any programme can reuse
        them as its project calendar or as named per-row calendars.
      </div>

      <div style={heading}>Current sheet</div>
      <div style={{ ...hint, marginBottom: 8 }}>
        Project calendar: <strong style={{ color: "var(--text)" }}>{activeCal.name}</strong> ({describeCalendar(activeCal)})
        {sheetCalendars.length > 0 && ` · ${sheetCalendars.length} per-row calendar${sheetCalendars.length === 1 ? "" : "s"}`}
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 14, alignItems: "center" }}>
        <input
          type="text"
          value={saveName}
          placeholder={`Name (default: ${activeCal.name})`}
          aria-label="Workspace calendar name"
          onChange={(e) => setSaveName(e.target.value)}
          style={{
            flex: 1,
            minWidth: 0,
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            color: "var(--text)",
            font: "inherit",
            fontSize: 12,
            padding: "4px 8px",
          }}
        />
        <button type="button" style={metaBtn} onClick={handleSaveCurrent}>
          Save sheet calendar
        </button>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
        <div style={{ ...heading, marginBottom: 0 }}>Workspace library</div>
        <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            style={metaBtn}
            data-cal-export-json
            disabled={library.length === 0}
            onClick={() => void handleExportJson()}
          >
            Export JSON…
          </button>
          <button
            type="button"
            style={metaBtn}
            data-cal-import-json
            onClick={() => fileRef.current?.click()}
          >
            Import JSON…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void handleImportJson(f);
            }}
          />
        </div>
      </div>
      {library.length === 0 ? (
        <div style={hint}>No saved calendars yet. Save the current sheet calendar above to build a shared library.</div>
      ) : (
        library.map((cal) => (
          <div key={cal.id} style={row}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={label}>{cal.name}</div>
              <div style={hint}>{describeCalendar(cal)}</div>
            </div>
            <button
              type="button"
              style={metaBtn}
              onClick={() => {
                void conductor.dispatch("calendar.applyFromLibrary", { id: cal.id, target: "project" });
                setStatus(`Applied "${cal.name}" as project calendar.`);
              }}
            >
              Use as project
            </button>
            <button
              type="button"
              style={metaBtn}
              onClick={() => {
                void conductor.dispatch("calendar.applyFromLibrary", { id: cal.id, target: "row" });
                setStatus(`Added "${cal.name}" to sheet calendars (${cal.id}).`);
              }}
            >
              Add to sheet
            </button>
            <button
              type="button"
              style={metaBtn}
              data-cal-duplicate={cal.id}
              onClick={() => {
                const copy = useCalendarLibraryStore.getState().duplicate(cal.id);
                if (copy) setStatus(`Duplicated "${cal.name}" as "${copy.name}".`);
              }}
            >
              Duplicate
            </button>
            <button
              type="button"
              style={metaBtn}
              aria-label={`Remove ${cal.name}`}
              onClick={() => {
                useCalendarLibraryStore.getState().remove(cal.id);
                setStatus(`Removed "${cal.name}" from workspace library.`);
              }}
            >
              Remove
            </button>
          </div>
        ))
      )}

      {status && (
        <div role="status" style={{ ...hint, marginTop: 10, color: "var(--text)" }}>
          {status}
        </div>
      )}
    </div>
  );
}
