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
import { ContextMenu, type ContextMenuItem } from "../common/ContextMenu";
import { useT } from "../i18n";

export function SheetTabs() {
  const sheets = useSheetStore((s) => s.sheets);
  const activeId = useSheetStore((s) => s.sheet.id);
  const documentOpen = useSheetStore((s) => s.documentOpen);
  const { t } = useT();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; sheetId: string } | null>(null);

  if (!documentOpen) return null;

  const commitRename = () => {
    if (editingId && draftName.trim()) {
      void conductor.dispatch("project.renameSheet", { sheetId: editingId, name: draftName.trim() });
    }
    setEditingId(null);
  };

  const activeSheet = sheets.find((s) => s.id === activeId);

  return (
    <div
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
      <div role="tablist" aria-label="Project sheets" style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
        {sheets.map((s) => {
          const active = s.id === activeId;
          if (editingId === s.id) {
            return (
              <span key={s.id} role="presentation" style={{ display: "inline-flex", alignItems: "center" }}>
                <input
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
              </span>
            );
          }
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => void conductor.dispatch("project.switchSheet", { sheetId: s.id })}
              onDoubleClick={() => {
                setEditingId(s.id);
                setDraftName(s.name);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, sheetId: s.id });
              }}
              title={
                s.scheduleEnabled
                  ? "Click to switch sheet; double-click to rename; right-click for actions"
                  : `${s.name} (scheduling disabled) — click to switch, right-click for actions`
              }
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
                font: "inherit",
                whiteSpace: "nowrap",
                cursor: "pointer",
              }}
            >
              <span>{s.name}</span>
              {!s.scheduleEnabled && (
                <span style={{ marginLeft: 4, fontSize: 9, color: "var(--text-dim)" }}>
                  {s.sov ? (s.sov.direction === "incoming" ? "(SOV · in)" : "(SOV · out)") : `(${t("network.unscheduled").toLowerCase()})`}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {sheets.length > 1 && activeSheet && (
        <button
          type="button"
          aria-label={`Delete sheet ${activeSheet.name}`}
          title={`Remove ${activeSheet.name}`}
          onClick={() => void conductor.dispatch("project.deleteSheet", { sheetId: activeSheet.id })}
          style={{
            background: "none",
            border: "1px solid transparent",
            borderRadius: 4,
            padding: "1px 5px",
            color: "var(--text-dim)",
            font: "inherit",
            cursor: "pointer",
            lineHeight: 1,
          }}
        >
          ×
        </button>
      )}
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
      {menu && (() => {
        const target = sheets.find((sh) => sh.id === menu.sheetId);
        const index = target ? sheets.indexOf(target) : -1;
        if (!target) return null;
        const items: ContextMenuItem[] = [
          {
            label: "Rename",
            onClick: () => {
              setEditingId(target.id);
              setDraftName(target.name);
            },
          },
          {
            label: "Duplicate",
            onClick: () => void conductor.dispatch("project.duplicateSheet", { sheetId: target.id }),
          },
          {
            label: "New Kanban board (no dates)",
            onClick: () => void conductor.dispatch("project.addKanbanSheet", {}),
          },
          {
            label: "Move left",
            disabled: index <= 0,
            title: index <= 0 ? "Already the first sheet" : undefined,
            onClick: () => void conductor.dispatch("project.reorderSheet", { sheetId: target.id, toIndex: index - 1 }),
          },
          {
            label: "Move right",
            disabled: index >= sheets.length - 1,
            title: index >= sheets.length - 1 ? "Already the last sheet" : undefined,
            onClick: () => void conductor.dispatch("project.reorderSheet", { sheetId: target.id, toIndex: index + 1 }),
          },
          {
            label: target.scheduleEnabled ? "Disable scheduling" : "Enable scheduling",
            separatorBefore: true,
            onClick: () =>
              void conductor.dispatch("project.setScheduleEnabled", {
                sheetId: target.id,
                enabled: !target.scheduleEnabled,
              }),
          },
          ...(sheets.length > 1
            ? [
                {
                  label: "Align calendar & data date across sheets",
                  onClick: () => {
                    if (target.id !== activeId) {
                      void conductor.dispatch("project.switchSheet", { sheetId: target.id }).then(() =>
                        conductor.dispatch("project.syncConventions", {}),
                      );
                    } else {
                      void conductor.dispatch("project.syncConventions", {});
                    }
                  },
                },
              ]
            : []),
          {
            label: "Delete",
            separatorBefore: true,
            disabled: sheets.length <= 1,
            title: sheets.length <= 1 ? "A project must keep at least one sheet" : undefined,
            onClick: () => void conductor.dispatch("project.deleteSheet", { sheetId: target.id }),
          },
        ];
        return <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />;
      })()}
    </div>
  );
}
