import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Column } from "../../model/column";
import type { SheetSummaryField } from "../../model/sheetSummary";
import { FORMULA_FUNCTIONS, type FormulaFnSpec } from "../../engine/formula/catalog";
import { formatCrossSheetFormulaRef } from "../../engine/formula/parse";

export interface AutocompleteSheet {
  readonly id: string;
  readonly name: string;
  readonly columns: readonly Column[];
}

export type FormulaAssist =
  | { mode: "col"; prefix: string; items: Column[]; summaryItems?: SheetSummaryField[]; sheetName?: string }
  | { mode: "sheet"; prefix: string; items: AutocompleteSheet[] }
  | { mode: "fn"; prefix: string; items: FormulaFnSpec[]; activeFn?: FormulaFnSpec }
  | { mode: "hint"; activeFn: FormulaFnSpec };

/**
 * Inspect the tail of a formula draft to suggest `[Column]` references (on this sheet or after
 * `Sheet![` / `'Sheet Name'![`), `[SummaryVar]#` fields, sibling sheet names, `FUNCTION(` names,
 * or active signature hints.
 */
export function analyzeFormulaDraft(
  draft: string,
  columns: readonly Column[],
  otherSheets: readonly AutocompleteSheet[] = [],
  summaryFields: readonly SheetSummaryField[] = [],
): FormulaAssist | null {
  if (!draft.startsWith("=")) return null;

  // Innermost unclosed `[col` token (either local `[Col` or cross-sheet `Sheet![Col` / `'Sheet'![Col`)
  const openBracket = draft.lastIndexOf("[");
  const closeBracket = draft.lastIndexOf("]");
  if (openBracket > closeBracket && openBracket >= 1) {
    const prefix = draft.slice(openBracket + 1);
    const needle = prefix.toLowerCase();
    const crossMatch = /(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_.]*))!\s*$/.exec(draft.slice(0, openBracket));
    if (crossMatch) {
      const sheetName = (crossMatch[1] ?? crossMatch[2] ?? "").trim();
      const target = otherSheets.find((s) => s.name.trim().toLowerCase() === sheetName.toLowerCase());
      if (!target) return null;
      const items = target.columns.filter((c) => c.name.toLowerCase().includes(needle)).slice(0, 10);
      return items.length > 0 ? { mode: "col", prefix, items, sheetName: target.name } : null;
    }
    const items = columns
      .filter((c) => c.name.toLowerCase().includes(needle))
      .slice(0, 10);
    const summaryItems = summaryFields
      .filter((f) => f.name.toLowerCase().includes(needle))
      .slice(0, 8);
    return items.length > 0 || summaryItems.length > 0
      ? { mode: "col", prefix, items, ...(summaryItems.length > 0 ? { summaryItems } : {}) }
      : null;
  }

  // Quoted cross-sheet start: e.g. `=SUM('Cha`
  const quotedSheetMatch = /(?:^|[^A-Za-z0-9_\].'])'([^'\[\]!]*)$/.exec(draft.slice(1));
  if (quotedSheetMatch && otherSheets.length > 0) {
    const query = quotedSheetMatch[1]!.toLowerCase();
    const items = otherSheets.filter((s) => s.name.toLowerCase().includes(query)).slice(0, 8);
    if (items.length > 0) {
      return { mode: "sheet", prefix: `'${quotedSheetMatch[1]!}`, items };
    }
  }

  // Active call hint (find nearest unclosed `FUNC(` before cursor/end)
  let activeFn: FormulaFnSpec | undefined;
  let depth = 0;
  for (let i = draft.length - 1; i >= 1; i--) {
    const ch = draft[i];
    if (ch === ")") depth++;
    else if (ch === "(") {
      if (depth === 0) {
        const m = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(draft.slice(0, i));
        if (m) {
          const upper = m[1]!.toUpperCase();
          activeFn = FORMULA_FUNCTIONS.find((f) => f.name === upper);
        }
        break;
      }
      depth--;
    }
  }

  // Trailing identifier for function or sibling sheet completion
  const fnMatch = /(?:^|[^A-Za-z0-9_\].'])([A-Za-z][A-Za-z0-9_]*)$/.exec(draft.slice(1));
  if (fnMatch) {
    const prefix = fnMatch[1]!;
    const upper = prefix.toUpperCase();
    const fnItems = FORMULA_FUNCTIONS.filter((f) => f.name.startsWith(upper) || f.name.includes(upper)).slice(0, 8);
    if (fnItems.length > 0) {
      return { mode: "fn", prefix, items: fnItems, activeFn };
    }
    if (otherSheets.length > 0) {
      const sheetItems = otherSheets.filter((s) => s.name.toLowerCase().includes(prefix.toLowerCase())).slice(0, 8);
      if (sheetItems.length > 0) {
        return { mode: "sheet", prefix, items: sheetItems };
      }
    }
  }

  if (activeFn) return { mode: "hint", activeFn };
  return null;
}

export function applyFormulaCompletion(
  draft: string,
  kind: "fn" | "col" | "sheet" | "summary",
  prefix: string,
  completion: string,
): string {
  const cut = draft.length - prefix.length;
  const base = cut >= 0 ? draft.slice(0, cut) : draft;
  if (kind === "col") return `${base}${completion}]`;
  if (kind === "summary") return `${base}${completion}]#`;
  if (kind === "sheet") return `${base}${formatCrossSheetFormulaRef(completion, "").replace(/\]$/, "")}`;
  return `${base}${completion}(`;
}

export function FormulaAutocomplete({
  anchor,
  draft,
  columns,
  otherSheets = [],
  summaryFields = [],
  onInsert,
}: {
  anchor: HTMLElement | null;
  draft: string;
  columns: readonly Column[];
  otherSheets?: readonly AutocompleteSheet[];
  summaryFields?: readonly SheetSummaryField[];
  onInsert: (nextDraft: string) => void;
}) {
  const assist = analyzeFormulaDraft(draft, columns, otherSheets, summaryFields);
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchor || !assist) {
      setBox(null);
      return;
    }
    const r = anchor.getBoundingClientRect();
    const width = Math.min(340, Math.max(240, r.width + 60));
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const maxTop = Math.max(8, window.innerHeight - 230);
    setBox({
      top: Math.min(r.bottom + 3, maxTop),
      left: Math.min(Math.max(8, r.left), maxLeft),
      width,
    });
  }, [anchor, draft, Boolean(assist)]);

  if (!assist || !box) return null;

  return createPortal(
    <div
      className="uisel-popup"
      data-formula-autocomplete="true"
      onMouseDown={(e) => e.preventDefault()}
      style={{
        position: "fixed",
        top: box.top,
        left: box.left,
        width: box.width,
        maxHeight: 220,
        overflowY: "auto",
        background: "var(--bg-elev)",
        border: "1px solid var(--border)",
        borderRadius: 6,
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.38)",
        padding: 4,
        fontSize: 11,
        color: "var(--text)",
      }}
    >
      {assist.mode === "hint" && (
        <div style={{ padding: "4px 6px" }}>
          <div style={{ fontWeight: 600, color: "var(--accent)" }}>{assist.activeFn.signature}</div>
          <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>{assist.activeFn.summary}</div>
        </div>
      )}
      {assist.mode === "fn" && (
        <>
          {assist.activeFn && (
            <div style={{ padding: "3px 6px 5px", borderBottom: "1px solid var(--border)", marginBottom: 3, fontSize: 10, color: "var(--text-dim)" }}>
              In <strong style={{ color: "var(--text)" }}>{assist.activeFn.signature}</strong>
            </div>
          )}
          {assist.items.map((fn) => (
            <button
              key={fn.name}
              type="button"
              onClick={() => onInsert(applyFormulaCompletion(draft, "fn", assist.prefix, fn.name))}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                width: "100%",
                textAlign: "left",
                background: "transparent",
                border: "none",
                borderRadius: 4,
                padding: "4px 6px",
                cursor: "pointer",
                color: "var(--text)",
              }}
            >
              <span style={{ fontWeight: 600 }}>{fn.signature}</span>
              <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{fn.summary}</span>
            </button>
          ))}
        </>
      )}
      {assist.mode === "col" && (
        <>
          {assist.summaryItems && assist.summaryItems.length > 0 && (
            <>
              <div style={{ padding: "2px 6px", fontSize: 10, color: "var(--text-dim)" }}>
                Sheet Summary Variables (#)
              </div>
              {assist.summaryItems.map((field) => (
                <button
                  key={field.id}
                  type="button"
                  onClick={() => onInsert(applyFormulaCompletion(draft, "summary", assist.prefix, field.name))}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    width: "100%",
                    textAlign: "left",
                    background: "transparent",
                    border: "none",
                    borderRadius: 4,
                    padding: "4px 6px",
                    cursor: "pointer",
                    color: "var(--text)",
                  }}
                >
                  <span>[{field.name}]#</span>
                  <span style={{ fontSize: 10, color: "var(--accent)" }}>summary · {field.type}</span>
                </button>
              ))}
            </>
          )}
          {assist.items.length > 0 && (
            <>
              <div style={{ padding: "2px 6px", fontSize: 10, color: "var(--text-dim)" }}>
                {assist.sheetName ? `${assist.sheetName} · Columns` : "Columns"}
              </div>
              {assist.items.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => onInsert(applyFormulaCompletion(draft, "col", assist.prefix, col.name))}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    width: "100%",
                    textAlign: "left",
                    background: "transparent",
                    border: "none",
                    borderRadius: 4,
                    padding: "4px 6px",
                    cursor: "pointer",
                    color: "var(--text)",
                  }}
                >
                  <span>[{col.name}]</span>
                  <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{col.type}</span>
                </button>
              ))}
            </>
          )}
        </>
      )}
      {assist.mode === "sheet" && (
        <>
          <div style={{ padding: "2px 6px", fontSize: 10, color: "var(--text-dim)" }}>Sibling sheets</div>
          {assist.items.map((sh) => (
            <button
              key={sh.id}
              type="button"
              onClick={() => onInsert(applyFormulaCompletion(draft, "sheet", assist.prefix, sh.name))}
              style={{
                display: "flex",
                justifyContent: "space-between",
                width: "100%",
                textAlign: "left",
                background: "transparent",
                border: "none",
                borderRadius: 4,
                padding: "4px 6px",
                cursor: "pointer",
                color: "var(--text)",
              }}
            >
              <span>{sh.name}</span>
              <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{sh.columns.length} cols</span>
            </button>
          ))}
        </>
      )}
    </div>,
    document.body,
  );
}
