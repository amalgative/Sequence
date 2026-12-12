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
    <div style={{ overflow: "auto", height: "100%", fontSize: 12 }} data-backups-panel>
      <div style={head}>BACKUPS{specRef("§19")}</div>
      <p style={note}>
        {policy.enabled
          ? `A copy is kept each time you save: the last ${policy.keepLast}, plus one a day for ${policy.keepDaily} days and one a week for ${policy.keepWeekly} weeks.`
          : "Automatic backups are off, so saving keeps no copy. Back up now still works."}{" "}
        <button
          className="tool"
          onClick={() => {
            // Settings, opened on the backup rows rather than wherever it last was.
            useSearchStore.setState({ settingsQuery: "backup" });
            openPanel("settings");
          }}
          title="Settings ▸ General ▸ General"
        >
          Change…
        </button>
      </p>
      {where && <p style={note}>Kept in {where}.{where.includes("browser") ? " A browser can clear its storage, so keep a copy of anything you cannot lose." : ""}</p>}
      {last?.error && (
        <p role="alert" style={{ ...note, color: "var(--danger)" }}>
          The last automatic backup failed: {last.error}
        </p>
      )}
      {message && (
        <p role={message.error ? "alert" : "status"} style={{ ...note, color: message.error ? "var(--danger)" : "var(--text)" }}>
          {message.text}
        </p>
      )}
      <div style={{ padding: "4px 12px", display: "flex", gap: 8, alignItems: "center" }}>
        <button className="btn" disabled={!documentOpen || busy} onClick={() => void now()} title="Back up the schedule as it is on screen, and save a copy">
          {busy ? "Backing up…" : "Back up now"}
        </button>
        <label style={{ display: "flex", gap: 4, alignItems: "center", color: "var(--text-dim)" }}>
          <input type="checkbox" aria-label="Every schedule's backups" checked={all || !documentOpen} disabled={!documentOpen} onChange={(e) => setAll(e.target.checked)} /> Every schedule
        </label>
      </div>

      {list && list.length === 0 && <p style={note}>{all || !documentOpen ? "No backups yet." : "No backups of this schedule yet. One is taken each time it is saved."}</p>}
      {[...groups.entries()].map(([key, rows]) => (
        <div key={key}>
          {(all || !documentOpen) && <div style={{ ...head, paddingTop: 10 }}>{(rows[0]?.name ?? "Unnamed schedule").toUpperCase()}</div>}
          {rows.map((b) => (
            <div key={b.id} data-backup-item style={{ padding: "5px 12px", borderBottom: "1px solid var(--border)", display: "flex", gap: 8, alignItems: "center" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div>{b.when}</div>
                <div style={{ color: "var(--text-dim)", fontSize: 11 }}>
                  {b.rows === null ? "could not be read" : `${b.rows} row${b.rows === 1 ? "" : "s"}`} · {formatBytes(b.size)}
                </div>
              </div>
              <button className="tool" disabled={b.rows === null} onClick={() => void restore(b)} title="Open this backup as a new, unsaved schedule">
                Restore
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const head: React.CSSProperties = { padding: "8px 12px 4px", color: "var(--text-dim)", fontSize: 10, letterSpacing: 0.4 };
const note: React.CSSProperties = { padding: "0 12px", margin: "4px 0", color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 };
