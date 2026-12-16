/**
 * The list under a cell editor — §2.1's dropdown values, symbol palette and known
 * contacts, and §7.3's resource names.
 *
 * ⚠⚠ **It replaced a native `<datalist>`, and not for looks.** A datalist draws
 * text only, so a symbol palette could not show a single symbol in it; it is
 * drawn by the platform and absent from the page, so nothing could screenshot or
 * drive it; and its keyboard belongs to the browser, so Enter in it raced the
 * grid's own Enter-to-commit.
 *
 * ⚠ **The EDITOR is unchanged** — the same `<input>`, so every keyboard path the
 * datalist note in `Grid.tsx` protects (the printable key that begins an edit,
 * Escape, Enter, Tab, the blur commit) still runs against one element. This is a
 * list beside it, driven by the arrow keys the input had no use for. Which
 * choices show, what a pick writes and where the highlight goes are all
 * `model/cellChoices.ts`, where a test can reach them.
 *
 * ⚠ Portaled to `document.body` with the `.uisel-popup` class, `Select`'s own: a
 * grid cell clips its overflow, and the popup's stacking (above `.tooltip`) is
 * already decided and guarded there. `common/Select.tsx` itself is not reused
 * because it is a BUTTON that owns its value; this list belongs to a text box
 * that keeps focus throughout.
 */

import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { CellChoice } from "../../model/cellChoices";
import { contrastColor } from "../../theme/themes";

/**
 * A symbol's mark, drawn the same way in the cell and in the palette — so what
 * you pick is what the column then shows.
 */
export function SymbolMark({ glyph, color }: { glyph: string; color: string }) {
  return (
    <span aria-hidden data-symbol-mark style={{ color, marginRight: 5, flex: "0 0 auto" }}>
      {glyph}
    </span>
  );
}

/** The DOM id of one option — what the editor's `aria-activedescendant` names. */
export const choiceDomId = (listId: string, i: number) => `${listId}-${i}`;

export function CellPicker({
  anchor,
  listId,
  label,
  shown,
  highlight,
  onHighlight,
  onPick,
  selectedValues,
  emptyMessage,
  canAddValue,
  onAddValue,
  onEditList,
}: {
  /** The editor the list hangs from. */
  anchor: HTMLElement | null;
  listId: string;
  label: string;
  shown: readonly CellChoice[];
  highlight: number;
  onHighlight: (i: number) => void;
  onPick: (value: string) => void;
  selectedValues?: readonly string[];
  emptyMessage?: string;
  canAddValue?: string | null;
  onAddValue?: (value: string) => void;
  onEditList?: () => void;
}) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null);
  const selectedLower = new Set((selectedValues ?? []).map((s) => s.toLowerCase()));

  // Placed against the editor, flipping above it when there is no room below —
  // `Select`'s rule, so the two lists open the same way.
  useLayoutEffect(() => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const openUp = below < 200 && r.top > below;
    const avail = openUp ? r.top : below;
    setPos({
      left: Math.max(0, Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 4)),
      width: r.width,
      maxHeight: Math.min(264, Math.max(100, Math.floor(avail - 8))),
      ...(openUp ? { bottom: window.innerHeight - r.top + 2 } : { top: r.bottom + 2 }),
    });
  }, [anchor, shown.length, canAddValue, onEditList]);

  // Keep the highlighted choice in view as the arrows walk past the list's edge.
  useLayoutEffect(() => {
    if (highlight < 0) return;
    document.getElementById(choiceDomId(listId, highlight))?.scrollIntoView({ block: "nearest" });
  }, [highlight, listId]);

  if (shown.length === 0 && !emptyMessage && !canAddValue && !onEditList) return null;
  return createPortal(
    <div
      id={listId}
      role="listbox"
      aria-label={label}
      data-cell-picker
      className="uisel-popup"
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        position: "fixed",
        left: pos?.left ?? -9999,
        top: pos?.top,
        bottom: pos?.bottom,
        minWidth: Math.max(pos?.width ?? 0, 180),
        maxHeight: pos?.maxHeight,
        visibility: pos ? "visible" : "hidden",
      }}
    >
      <div role="presentation" className="uisel-scale">
        {shown.length === 0 && emptyMessage && !canAddValue && (
          <div
            data-picker-empty
            style={{ padding: "5px 8px", fontSize: 11, color: "var(--text-dim)" }}
          >
            {emptyMessage}
          </div>
        )}
        {shown.map((c, i) => (
          <div
            key={c.value}
            id={choiceDomId(listId, i)}
            role="option"
            aria-selected={i === highlight}
            data-choice={c.value}
            className={"uisel-option" + (i === highlight ? " highlight" : "")}
            style={{ display: "flex", alignItems: "center", fontSize: 12 }}
            onMouseEnter={() => onHighlight(i)}
            onMouseDown={(e) => {
              // ⚠ Focus stays in the editor — a blur would commit what was TYPED
              // before this pick could write what was CHOSEN. Stop propagation too so
              // React's portal bubbling never reaches GridRow's cellMouseDown handler.
              e.preventDefault();
              e.stopPropagation();
              onPick(c.value);
            }}
          >
            {c.glyph && c.color && <SymbolMark glyph={c.glyph} color={c.color} />}
            {selectedValues && (
              <span
                aria-hidden
                style={{ width: 14, fontSize: 10, color: "var(--accent)", flex: "0 0 auto" }}
              >
                {selectedLower.has(c.value.toLowerCase()) ? "✓" : ""}
              </span>
            )}
            {c.pillColor ? (
              <span
                style={{
                  background: c.pillColor,
                  color: contrastColor(c.pillColor),
                  borderRadius: 10,
                  padding: "1px 8px",
                  fontSize: 11,
                  fontWeight: 500,
                }}
              >
                {c.value}
              </span>
            ) : (
              <span>{c.value}</span>
            )}
            {c.hint && (
              <span style={{ marginLeft: "auto", paddingLeft: 12, fontSize: 10, opacity: 0.7 }}>{c.hint}</span>
            )}
          </div>
        ))}
        {canAddValue && onAddValue && (
          <div
            role="option"
            aria-selected={false}
            data-picker-add-value={canAddValue}
            className="uisel-option"
            style={{
              display: "flex",
              alignItems: "center",
              fontSize: 11,
              color: "var(--accent)",
              borderTop: shown.length > 0 ? "1px solid var(--border)" : "none",
              fontWeight: 600,
            }}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onAddValue(canAddValue);
            }}
          >
            + Add &ldquo;{canAddValue}&rdquo; to list
          </div>
        )}
        {onEditList && (
          <button
            type="button"
            data-picker-edit-list
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              padding: "5px 8px",
              fontSize: 11,
              color: "var(--text-dim)",
              background: "transparent",
              border: 0,
              borderTop: "1px solid var(--border)",
              cursor: "pointer",
              fontFamily: "inherit",
            }}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onEditList();
            }}
          >
            Edit dropdown list…
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
