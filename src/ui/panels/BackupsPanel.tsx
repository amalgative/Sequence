import { useCallback, useEffect, useState } from "react";
import { conductor } from "../../conductor/actions";
import { useSheetStore, hasUnsavedWork } from "../../store/sheetStore";
import { useBackupStore } from "../../store/backups";
import { useSettingsStore } from "../../state/settingsStore";
import { openPanel } from "../../model/viewSurfaces";
import { useSearchStore } from "../../state/searchStore";
import { specRef } from "../../specRef";
import { formatBytes } from "../../engine/backupRetention";

/**
 * §19 — the restore list, and "Back up now".
 *
 * ⛔ Owner's rulings, 2026-09-24: a backup is taken on every save; the list shows when, size and
 * how many rows; restoring opens a NEW unsaved document and never overwrites the current one
 * silently; "Back up now" saves a copy wherever the person likes.
 *
 * ⚠ Every button is a conductor action — `backup.list`, `backup.restore`, `backup.now` — the doors
 * an agent and the command palette use (invariant 9). The panel shows their answers.
 */

interface Row {
  key: string;
  id: string;
  when: string;
  size: number;
  rows: number | null;
  name: string | null;
}

export function BackupsPanel({ onResult }: { onResult?: (title: string, result: unknown, action: string) => void }) {
  const sheetId = useSheetStore((s) => s.sheet.id);
  const documentOpen = useSheetStore((s) => s.documentOpen);
  const version = useBackupStore((s) => s.version);
  const last = useBackupStore((s) => s.last);
  const policy = useSettingsStore((s) => s.settings.backups);
  const [all, setAll] = useState(false);
  const [list, setList] = useState<Row[] | null>(null);
  const [where, setWhere] = useState<string>("");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await conductor.dispatch("backup.list", { all: all || !documentOpen });
    const res = (r.ok ? r.result : { error: r.error }) as { error?: string; backups?: Row[]; where?: string };
    if (res.error) {
      setList([]);
      return setMessage({ text: res.error, error: true });
    }
    setList(res.backups ?? []);
    setWhere(res.where ?? "");
  }, [all, documentOpen]);

  // ⚠ Re-read after every take and prune (`version`), and when the schedule changes.
  useEffect(() => {
    void load();
  }, [load, version, sheetId]);

  const restore = async (b: Row) => {
    let replaceUnsaved = false;
    if (documentOpen && hasUnsavedWork(useSheetStore.getState())) {
      // ⚠ Asked, never assumed: the restored copy replaces what is on screen.
      if (!window.confirm("This schedule has unsaved changes. Restoring opens the backup in its place. Set the changes aside and restore?")) return;
      replaceUnsaved = true;
    }
    const r = await conductor.dispatch("backup.restore", { id: b.id, key: b.key, replaceUnsaved });
    const res = (r.ok ? r.result : { error: r.error }) as { error?: string; name?: string; when?: string };
    setMessage(res.error ? { text: res.error, error: true } : { text: `Opened the ${res.when} backup as “${res.name}” — not saved yet. Save it to keep it; the original file is untouched.` });
  };

  const now = async () => {
    setBusy(true);
    setMessage({ text: "Backing up…" });
    const r = await conductor.dispatch("backup.now", {});
    setBusy(false);
    const res = r.ok ? r.result : { error: r.error };
    const err = (res as { error?: string }).error;
    if (err) return setMessage({ text: err, error: true });
    setMessage({ text: "Backed up. Use Save in the result to keep a copy anywhere you like." });
    // The Save button is the result panel's — the same one every export uses.
    onResult?.("Back up now", res, "backup.now");
  };

  // Grouped by schedule when listing every schedule's.
  const groups = new Map<string, Row[]>();
  for (const b of list ?? []) groups.set(b.key, [...(groups.get(b.key) ?? []), b]);

  return (
    // ⚠ Scrolls itself, like every rail panel.
    <div className="rail-panel-body" data-backups-panel>
      <div className="rail-card">
        <div className="rail-card-head">
          <span>Automatic backups{specRef("§19")}</span>
          <button
            className="rail-btn"
            onClick={() => {
              // Settings, opened on the backup rows rather than wherever it last was.
              useSearchStore.setState({ settingsQuery: "backup" });
              openPanel("settings");
            }}
            title="Settings ▸ General ▸ General"
          >
            Change…
          </button>
        </div>
        <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.45 }}>
          {policy.enabled
            ? `A copy is kept each time you save: the last ${policy.keepLast}, plus one a day for ${policy.keepDaily} days and one a week for ${policy.keepWeekly} weeks.`
            : "Automatic backups are off, so saving keeps no copy. Back up now still works."}
        </div>
        {where && (
          <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.45 }}>
            Kept in {where}.{where.includes("browser") ? " A browser can clear its storage, so keep a copy of anything you cannot lose." : ""}
          </div>
        )}
        <div className="rail-row">
          <button className="rail-btn rail-btn-primary" disabled={!documentOpen || busy} onClick={() => void now()} title="Back up the schedule as it is on screen, and save a copy">
            {busy ? "Backing up…" : "Back up now"}
          </button>
          <label style={{ display: "flex", gap: 4, alignItems: "center", color: "var(--text-dim)", fontSize: 11 }}>
            <input type="checkbox" aria-label="Every schedule's backups" checked={all || !documentOpen} disabled={!documentOpen} onChange={(e) => setAll(e.target.checked)} /> Every schedule
          </label>
        </div>
      </div>
      {last?.error && (
        <div className="rail-card" role="alert" style={{ color: "var(--danger)", fontSize: 11 }}>
          The last automatic backup failed: {last.error}
        </div>
      )}
      {message && (
        <div className="rail-card" role={message.error ? "alert" : "status"} style={{ color: message.error ? "var(--danger)" : "var(--text)", fontSize: 11 }}>
          {message.text}
        </div>
      )}

      {list && list.length === 0 && (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11 }}>
          {all || !documentOpen ? "No backups yet." : "No backups of this schedule yet. One is taken each time it is saved."}
        </div>
      )}
      {[...groups.entries()].map(([key, rows]) => (
        <div key={key} className="rail-card" style={{ gap: 6 }}>
          {(all || !documentOpen) && (
            <div className="rail-card-head" style={{ fontSize: 11, color: "var(--text-dim)" }}>
              {(rows[0]?.name ?? "Unnamed schedule")}
            </div>
          )}
          {rows.map((b) => (
            <div key={b.id} data-backup-item className="rail-row" style={{ paddingTop: 4, borderTop: "1px solid var(--border)" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div>{b.when}</div>
                <div style={{ color: "var(--text-dim)", fontSize: 11 }}>
                  {b.rows === null ? "could not be read" : `${b.rows} row${b.rows === 1 ? "" : "s"}`} · {formatBytes(b.size)}
                </div>
              </div>
              <button className="rail-btn" disabled={b.rows === null} onClick={() => void restore(b)} title="Open this backup as a new, unsaved schedule">
                Restore
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
