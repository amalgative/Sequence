import { useEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { Select } from "../common/Select";
import { conductor } from "../conductor/actions";
import {
  evaluateMyWork,
  MY_WORK_ROLES,
  type MyWorkBucket,
  type MyWorkItem,
  type MyWorkRoleFilter,
} from "../engine/myWork";
import type { ColumnId, RowId, SheetId } from "../model";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useMyWorkViewStore } from "../state/myWorkViewStore";
import { useSheetStore } from "../store/sheetStore";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { fileStem } from "./resultSentence";
import { useT } from "../i18n";

type MyWorkSortKey = "bucket" | "dueAsc" | "sheet" | "pctAsc" | "criticalFirst";

const BUCKET_LABELS: Record<MyWorkBucket, string> = {
  overdue: "Overdue",
  dueThisWeek: "Due this week",
  dueNextWeek: "Due next week",
  upcoming: "Upcoming",
  unscheduled: "Unscheduled",
  completed: "Completed",
};

const ROLE_LABELS: Record<MyWorkRoleFilter, string> = {
  all: "Owner & Assigned",
  owner: "Owner only",
  assigned: "Assigned only",
};

function localTodayDate(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function MyWorkView() {
  const { tr } = useT();
  const open = useMyWorkViewStore((s) => s.open);
  const person = useMyWorkViewStore((s) => s.person);
  const setPerson = useMyWorkViewStore((s) => s.setPerson);
  const close = useMyWorkViewStore((s) => s.close);

  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const pool = useResourcePoolStore((s) => s.pool);

  const [role, setRole] = useState<MyWorkRoleFilter>("all");
  const [sheetFilter, setSheetFilter] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [sortBy, setSortBy] = useState<MyWorkSortKey>("bucket");
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pctDrafts, setPctDrafts] = useState<Record<string, string>>({});

  const asOf = sheet.schedule.dataDate ?? localTodayDate();

  const data = useMemo(
    () =>
      open
        ? evaluateMyWork({
            activeSheet: sheet,
            sheets,
            pool,
            activeDerived: derived,
            person: person || null,
            role,
            asOf,
            includeCompleted,
          })
        : null,
    [open, sheet, sheets, pool, derived, person, role, asOf, includeCompleted],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTopModalNow(dialogRef.current)) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    return () => {
      const back =
        before && before !== document.body && document.contains(before)
          ? before
          : document.querySelector<HTMLElement>(".grid-root");
      back?.focus();
    };
  }, [open]);

  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open });

  if (!open || !data) return null;

  const commitPercent = async (item: MyWorkItem, raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0 || num > 100) return;
    const res = await conductor.dispatch("work.updateItem", {
      sheetId: item.sheetId,
      rowId: item.rowId,
      percentPhysical: num,
      asOf,
    });
    if (res.ok) {
      setStatusMessage(`Updated "${item.name}" (${item.sheetName}) to ${num}% physical.`);
    } else {
      setStatusMessage(res.error);
    }
  };

  const markComplete = async (item: MyWorkItem) => {
    const res = await conductor.dispatch("work.updateItem", {
      sheetId: item.sheetId,
      rowId: item.rowId,
      markComplete: true,
      asOf,
    });
    if (res.ok) {
      setStatusMessage(`Marked "${item.name}" complete on "${item.sheetName}".`);
    } else {
      setStatusMessage(res.error);
    }
  };

  const openItemInSheet = (item: MyWorkItem) => {
    const st = useSheetStore.getState();
    if (String(st.sheet.id) !== item.sheetId) {
      st.switchSheet(item.sheetId as SheetId);
    }
    const target = useSheetStore.getState().sheet;
    const firstColId = target.columns[0]?.id as ColumnId | undefined;
    if (firstColId) {
      useSheetStore.getState().select(item.rowId as RowId, firstColId);
    }
    close();
  };

  const personOptions = [
    { value: "", label: "All people" },
    ...data.people.map((p) => ({ value: p, label: p })),
  ];
  const sheetOptions = [
    { value: "", label: "All sheets" },
    ...sheets.map((s) => ({ value: String(s.id), label: s.name })),
  ];
  const q = search.trim().toLowerCase();
  const baseGroups = data.groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => {
        if (sheetFilter && i.sheetId !== sheetFilter) return false;
        if (q && !i.name.toLowerCase().includes(q) && !i.sheetName.toLowerCase().includes(q)) return false;
        return true;
      }),
    }))
    .filter((g) => g.items.length > 0);
  const visibleGroups: { bucket: MyWorkBucket; label?: string; items: MyWorkItem[] }[] =
    sortBy === "bucket"
      ? baseGroups
      : (() => {
          const flat = baseGroups.flatMap((g) => g.items);
          flat.sort((a, b) => {
            if (sortBy === "dueAsc") {
              return (a.finish ?? "9999-12-31").localeCompare(b.finish ?? "9999-12-31") || a.name.localeCompare(b.name);
            }
            if (sortBy === "sheet") {
              return a.sheetName.localeCompare(b.sheetName) || a.name.localeCompare(b.name);
            }
            if (sortBy === "pctAsc") {
              return (a.percentPhysical ?? -1) - (b.percentPhysical ?? -1) || a.name.localeCompare(b.name);
            }
            return Number(b.critical) - Number(a.critical) || (a.finish ?? "9999-12-31").localeCompare(b.finish ?? "9999-12-31");
          });
          return flat.length > 0 ? [{ bucket: flat[0]!.bucket, label: "All matching tasks", items: flat }] : [];
        })();
  const visibleCount = visibleGroups.reduce((n, g) => n + g.items.length, 0);

  const exportWork = async (kind: "csv" | "xlsx") => {
    const action = kind === "csv" ? "work.exportCsv" : "work.exportXlsx";
    const r = await conductor.dispatch(action, {
      ...(person ? { person } : {}),
      role,
      includeCompleted,
      ...(sheetFilter ? { sheetId: sheetFilter } : {}),
      ...(q ? { search: q } : {}),
    });
    const res = (r.ok ? r.result : { error: r.error }) as { name?: string; csv?: string; base64?: string; error?: string };
    if (res.error) {
      setStatusMessage(res.error);
      return;
    }
    const stem = fileStem(res.name || sheet.name || "my-work");
    if (kind === "csv" && typeof res.csv === "string") {
      const written = await saveArtifact({
        defaultName: `${stem}-my-work.csv`,
        data: res.csv,
        mime: "text/csv",
        format: ARTIFACT_FORMATS.csv,
        title: "Export My Work CSV",
      });
      if (written) setStatusMessage(`Saved ${written}`);
    } else if (kind === "xlsx" && res.base64) {
      const bin = atob(res.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const written = await saveArtifact({
        defaultName: `${stem}-my-work.xlsx`,
        data: bytes,
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        format: ARTIFACT_FORMATS.xlsx,
        title: "Export My Work XLSX",
      });
      if (written) setStatusMessage(`Saved ${written}`);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={tr("My Work")}
      data-my-work-view
      style={backdrop}
      onClick={close}
    >
      <div style={box} onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 10,
            padding: "10px 14px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <strong style={{ fontSize: 14 }}>{tr("My Work")}</strong>
          <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
            As of {data.asOf} · {data.sheetCount} project sheet{data.sheetCount === 1 ? "" : "s"}
          </span>
          <span style={{ flex: 1 }} />
          <input
            type="search"
            aria-label="Search My Work tasks"
            data-my-work-search
            placeholder={tr("Filter tasks…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: 145,
              padding: "3px 7px",
              fontSize: 11,
              background: "var(--bg-app)",
              border: "1px solid var(--border)",
              borderRadius: 4,
              color: "var(--text)",
              fontFamily: "inherit",
            }}
          />
          <div style={{ width: 140 }} data-my-work-sort>
            <Select
              ariaLabel="Sort my work"
              value={sortBy}
              options={[
                { value: "bucket", label: tr("Bucket (default)") },
                { value: "dueAsc", label: tr("Due date ↑") },
                { value: "sheet", label: tr("Sheet") },
                { value: "pctAsc", label: tr("% Complete ↑") },
                { value: "criticalFirst", label: tr("Critical first") },
              ]}
              onChange={(v) => setSortBy(v as MyWorkSortKey)}
            />
          </div>
          <div style={{ width: 170 }}>
            <Select
              ariaLabel="Filter by person"
              value={person}
              options={personOptions}
              onChange={(v) => setPerson(v)}
            />
          </div>
          <div style={{ width: 150 }}>
            <Select
              ariaLabel="Filter by role"
              value={role}
              options={MY_WORK_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
              onChange={(v) => setRole(v as MyWorkRoleFilter)}
            />
          </div>
          {sheets.length > 1 && (
            <div style={{ width: 160 }}>
              <Select
                ariaLabel="Filter by sheet"
                value={sheetFilter}
                options={sheetOptions}
                onChange={(v) => setSheetFilter(v)}
              />
            </div>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "var(--text-dim)" }}>
            <input
              type="checkbox"
              checked={includeCompleted}
              onChange={(e) => setIncludeCompleted(e.target.checked)}
            />
            Show completed
          </label>
          <button type="button" className="btn" data-my-work-export-csv onClick={() => void exportWork("csv")}>
            CSV…
          </button>
          <button type="button" className="btn" data-my-work-export-xlsx onClick={() => void exportWork("xlsx")}>
            XLSX…
          </button>
          <button className="tool" onClick={close}>
            Close
          </button>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 14,
            padding: "8px 14px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-panel)",
            fontSize: 11,
          }}
        >
          <span>Showing: <strong>{visibleCount}</strong></span>
          <span>Open: <strong>{data.summary.total}</strong></span>
          <span style={{ color: data.summary.overdue > 0 ? "var(--danger)" : "var(--text)" }}>
            Overdue: <strong>{data.summary.overdue}</strong>
          </span>
          <span>Due this week: <strong>{data.summary.dueThisWeek}</strong></span>
          <span>Due next week: <strong>{data.summary.dueNextWeek}</strong></span>
          <span>Upcoming: <strong>{data.summary.upcoming}</strong></span>
          <span>Critical: <strong>{data.summary.critical}</strong></span>
        </div>

        {statusMessage && (
          <div
            role="status"
            style={{
              padding: "6px 14px",
              borderBottom: "1px solid var(--border)",
              fontSize: 11,
              color: "var(--text-dim)",
            }}
          >
            {statusMessage}
          </div>
        )}

        <div style={{ overflow: "auto", flex: 1, padding: "10px 14px" }}>
          {data.workloadByPerson.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 6 }}>
                CROSS-SHEET WORKLOAD BY PERSON
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {data.workloadByPerson.map((w) => {
                  const active = person.trim().toLowerCase() === w.person.toLowerCase();
                  return (
                    <button
                      key={w.person}
                      type="button"
                      onClick={() => setPerson(active ? "" : w.person)}
                      style={{
                        background: active ? "var(--bg-panel)" : "transparent",
                        border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                        borderRadius: 4,
                        padding: "4px 8px",
                        font: "inherit",
                        fontSize: 11,
                        color: "var(--text)",
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      <strong>{w.person}</strong> · {w.openCount} open
                      {w.overdueCount > 0 ? ` (${w.overdueCount} overdue)` : ""} · {w.sheetNames.length} sheet
                      {w.sheetNames.length === 1 ? "" : "s"}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {visibleGroups.length === 0 ? (
            <p style={{ fontSize: 12, color: "var(--text-dim)" }}>
              No owned or assigned tasks match the current filter across this project. Assign rows or populate the Owner column on schedule rows to track accountability and workload here.
            </p>
          ) : (
            visibleGroups.map((grp) => (
              <div key={grp.label ?? grp.bucket} style={{ marginBottom: 14 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: !grp.label && grp.bucket === "overdue" ? "var(--danger)" : "var(--text-dim)",
                    marginBottom: 4,
                  }}
                >
                  {grp.label ?? BUCKET_LABELS[grp.bucket]} ({grp.items.length})
                </div>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                  <thead>
                    <tr>
                      <th style={th}>Task</th>
                      <th style={th}>Sheet</th>
                      <th style={th}>Role</th>
                      <th style={th}>Finish</th>
                      <th style={th}>Physical %</th>
                      <th style={th}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grp.items.map((item) => {
                      const key = `${item.sheetId}:${item.rowId}`;
                      const draftVal =
                        pctDrafts[key] ??
                        (item.percentPhysical !== null ? String(Math.round(item.percentPhysical)) : "");
                      const roleText = [
                        item.isOwner && item.owner ? `Owner: ${item.owner}` : item.isOwner ? "Owner" : "",
                        item.assignees.length > 0 ? `Assigned: ${item.assignees.join(", ")}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <tr key={key} data-my-work-item={key}>
                          <td style={td}>
                            {item.name}
                            {item.critical && (
                              <span style={{ marginLeft: 6, fontSize: 10, color: "var(--danger)" }}>
                                Critical
                              </span>
                            )}
                          </td>
                          <td style={{ ...td, color: "var(--text-dim)" }}>{item.sheetName}</td>
                          <td style={{ ...td, color: "var(--text-dim)" }}>{roleText}</td>
                          <td style={td}>{item.finish ?? "—"}</td>
                          <td style={td}>
                            <input
                              aria-label={`Physical % for ${item.name}`}
                              value={draftVal}
                              inputMode="decimal"
                              placeholder="0–100"
                              onChange={(e) => setPctDrafts((d) => ({ ...d, [key]: e.target.value }))}
                              onBlur={(e) => void commitPercent(item, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  void commitPercent(item, (e.target as HTMLInputElement).value);
                                }
                              }}
                              style={{
                                width: 54,
                                background: "var(--bg-app)",
                                border: "1px solid var(--border)",
                                borderRadius: 3,
                                color: "var(--text)",
                                font: "inherit",
                                fontSize: 11,
                                padding: "2px 4px",
                              }}
                            />
                          </td>
                          <td style={td}>
                            <div style={{ display: "flex", gap: 4 }}>
                              {item.bucket !== "completed" && (
                                <button className="tool" onClick={() => void markComplete(item)}>
                                  Complete
                                </button>
                              )}
                              <button className="tool" onClick={() => openItemInSheet(item)}>
                                Open
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

const backdrop: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  // 60: same layer as ReportView & DashboardView — above .menubar (50), below .modal-backdrop (100).
  zIndex: 60,
};

const box: React.CSSProperties = {
  width: "min(1080px, 94vw)",
  height: "min(760px, 88vh)",
  display: "flex",
  flexDirection: "column",
  background: "var(--bg-app)",
  color: "var(--text)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  overflow: "hidden",
};

const th: React.CSSProperties = {
  textAlign: "left",
  padding: "5px 8px",
  borderBottom: "1px solid var(--border)",
  background: "var(--bg-panel)",
  fontSize: 11,
  fontWeight: 600,
};

const td: React.CSSProperties = {
  padding: "5px 8px",
  borderBottom: "1px solid var(--border)",
};
