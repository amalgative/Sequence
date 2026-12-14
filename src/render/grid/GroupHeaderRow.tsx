import type React from "react";
import type { Column } from "../../model";
import type { GroupHeader } from "../../model/group";

/**
 * A group header — §3.4's "counts and per-group summary rows".
 *
 * ⚠ **Not a row.** It has no `Row` behind it, it is never selectable, and it is
 * never a fill target. The whole point of keeping line indices and row indices
 * apart (`../rowModel.ts`) is that nothing here can be mistaken for data by the
 * arithmetic that drives selection, copy and the fill handle.
 */
export function GroupHeaderRow({
  header,
  levelName,
  top,
  columns,
  gutterWidth,
  rowHeight,
  collapsed,
  onToggle,
  rowIndex,
}: {
  header: GroupHeader;
  levelName: string | null;
  top: number;
  columns: Column[];
  gutterWidth: number;
  rowIndex: number;
  rowHeight: number;
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      role="row"
      aria-rowindex={rowIndex}
      onClick={onToggle}
      style={{
        cursor: "pointer",
        position: "absolute",
        top,
        height: rowHeight,
        display: "flex",
        width: "100%",
        borderTop: "1px solid var(--border)",
        borderBottom: "1px solid var(--border)",
        background: "var(--bg-elev)",
        fontWeight: 600,
        fontSize: 12,
        color: "var(--text)",
      }}
    >
      <div
        role="rowheader"
        aria-colindex={1}
        style={{
          position: "sticky",
          left: 0,
          zIndex: 2,
          background: "var(--bg-elev)",
          width: gutterWidth,
          flex: "0 0 auto",
          borderRight: "1px solid var(--border)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--text-dim)",
          fontSize: 10,
        }}
      >
        <span
          role="button"
          tabIndex={0}
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${levelName ? `${levelName} ` : ""}${header.label}`}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              onToggle();
            }
          }}
        >
          {collapsed ? "▶" : "▼"}
        </span>
      </div>
      {columns.map((col, ci) => (
        <div
          key={col.id}
          role="gridcell"
          aria-colindex={ci + 2}
          style={{
            width: col.width ?? 120,
            flex: "0 0 auto",
            padding: "0 8px",
            display: "flex",
            alignItems: "center",
            gap: 6,
            overflow: "hidden",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
            borderRight: "1px solid var(--border)",
            justifyContent: ci === 0 ? "flex-start" : "flex-end",
          }}
          title={ci === 0 ? `${levelName ? `${levelName}: ` : ""}${header.label} — ${header.count} row(s)` : undefined}
        >
          {ci === 0 ? (
            <>
              <span style={{ width: header.depth * 14, flex: "0 0 auto" }} />
              {levelName && (
                <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>{levelName}:</span>
              )}
              <span>{header.label}</span>
              <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>{header.count}</span>
            </>
          ) : (
            <span style={{ color: "var(--text-dim)" }}>{header.summary[col.id] ?? ""}</span>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Read a `.amqty` through an ordinary file input.
 *
 * ⚠ **The same route the Import menu uses**, rather than a Tauri picker.
 */
export function readQuantityFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".amqty";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => resolve(null);
      reader.readAsText(file);
    };
    input.click();
  });
}

/**
 * §2.2's frozen block for column `ci` — shared between header and rows.
 */
export function stickyStyleFor(
  ci: number,
  background: string,
  frozenCount: number,
  columnLefts: readonly number[],
): React.CSSProperties {
  return ci < frozenCount
    ? {
        position: "sticky",
        left: columnLefts[ci],
        zIndex: 2,
        background,
        boxShadow:
          ci === frozenCount - 1 ? "2px 0 0 -1px var(--border), 4px 0 6px -4px rgba(0,0,0,0.45)" : undefined,
      }
    : { position: "relative" };
}
