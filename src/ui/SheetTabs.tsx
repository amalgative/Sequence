/**
 * Multi-sheet project tab strip (`spec.md` §1.1, §4.4, `plan.md` D20).
 *
 * Shown below the main workspace and above the status bar. Allows switching
 * sheets in a project, adding a new sheet, double-clicking to rename, and
 * removing extra sheets (while always keeping at least one).
 */

import { useState } from "react";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";

export function SheetTabs() {
  const sheets = useSheetStore((s) => s.sheets);
  const activeId = useSheetStore((s) => s.sheet.id);
  const documentOpen = useSheetStore((s) => s.documentOpen);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");

  if (!documentOpen) return null;

  const commitRename = () => {
    if (editingId && draftName.trim()) {
      void conductor.dispatch("project.renameSheet", { sheetId: editingId, name: draftName.trim() });
    }
    setEditingId(null);
  };

  return (
    <div
      role="tablist"
      aria-label="Project sheets"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 2,
        padding: "0 8px",
        height: 26,
        background: "var(--bg-panel)",
        borderTop: "1px solid var(--border)",
        fontSize: 11,
        overflowX: "auto",
        flexShrink: 0,
      }}
    >
      {sheets.map((s) => {
        const active = s.id === activeId;
        if (editingId === s.id) {
          return (
            <input
              key={s.id}
              autoFocus
              value={draftName}
              aria-label={`Rename sheet ${s.name}`}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                else if (e.key === "Escape") setEditingId(null);
              }}
              style={{
                width: 110,
                font: "inherit",
                fontSize: 11,
                padding: "1px 6px",
                borderRadius: 3,
                border: "1px solid var(--accent)",
                background: "var(--bg-app)",
                color: "var(--text)",
              }}
            />
          );
        }
        return (
          <div
            key={s.id}
            role="tab"
            aria-selected={active}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "2px 8px",
              borderRadius: 4,
              background: active ? "var(--bg-app)" : "transparent",
              color: active ? "var(--text)" : "var(--text-dim)",
              border: active ? "1px solid var(--border)" : "1px solid transparent",
              fontWeight: active ? 600 : 400,
              whiteSpace: "nowrap",
            }}
          >
            <button
              type="button"
              onClick={() => void conductor.dispatch("project.switchSheet", { sheetId: s.id })}
              onDoubleClick={() => {
                setEditingId(s.id);
                setDraftName(s.name);
              }}
              title="Click to switch sheet; double-click to rename"
              style={{
                background: "none",
                border: 0,
                padding: 0,
                color: "inherit",
                font: "inherit",
                cursor: "pointer",
              }}
            >
              {s.name}
            </button>
            {sheets.length > 1 && (
              <button
                type="button"
                aria-label={`Delete sheet ${s.name}`}
                title={`Remove ${s.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void conductor.dispatch("project.deleteSheet", { sheetId: s.id });
                }}
                style={{
                  background: "none",
                  border: 0,
                  padding: "0 2px",
                  color: "var(--text-dim)",
                  font: "inherit",
                  cursor: "pointer",
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        aria-label="Add project sheet"
        title="Add a new sheet to this project"
        onClick={() => void conductor.dispatch("project.addSheet", {})}
        style={{
          background: "none",
          border: "1px solid transparent",
          borderRadius: 4,
          padding: "1px 7px",
          color: "var(--text-dim)",
          font: "inherit",
          cursor: "pointer",
        }}
      >
        +
      </button>
    </div>
  );
}
