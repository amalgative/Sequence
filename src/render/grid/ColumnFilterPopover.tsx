import { useEffect, useMemo, useRef, useState } from "react";
import { Select } from "../../common/Select";
import type { Column, FilterOperator, Row } from "../../model";
import { formulaValue, type EvaluationResult } from "../../engine/formula/evaluate";
import { isFormula } from "../../engine/formula/parse";
import { useT } from "../../i18n";

const QUICK_FILTER_OPS: { value: FilterOperator; label: string }[] = [
  { value: "contains", label: "Contains" },
  { value: "equals", label: "Equals" },
  { value: "notEquals", label: "Does not equal" },
  { value: "greaterThan", label: "Greater than (>)" },
  { value: "greaterOrEqual", label: "Greater or equal (>=)" },
  { value: "lessThan", label: "Less than (<)" },
  { value: "lessOrEqual", label: "Less or equal (<=)" },
  { value: "isEmpty", label: "Is empty" },
  { value: "isNotEmpty", label: "Is not empty" },
];

export function ColumnFilterPopover({
  column,
  rows,
  formulas,
  x,
  y,
  initialOp,
  initialValue,
  onApply,
  onClear,
  onClose,
}: {
  column: Column;
  rows: readonly Row[];
  formulas: EvaluationResult | null;
  x: number;
  y: number;
  initialOp?: FilterOperator;
  initialValue?: unknown;
  onApply: (op: FilterOperator, value?: unknown) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const { tr } = useT();
  const isNumeric = column.type === "number" || column.type === "currency" || column.type === "percent";
  const [op, setOp] = useState<FilterOperator>(initialOp ?? (isNumeric ? "greaterOrEqual" : "contains"));
  const [value, setValue] = useState<string>(
    initialValue === undefined || initialValue === null ? "" : String(initialValue),
  );
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  const distinctValues = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const raw = row.cells[column.id];
      const hasF = isFormula(raw) || ((raw === undefined || raw === null || (typeof raw === "string" && raw === "")) && isFormula(column.formula));
      const eff = hasF && formulas ? formulaValue(formulas, row.id, column.id) : raw;
      if (eff === undefined || eff === null || eff === "") continue;
      const s = String(eff).trim();
      if (!s) continue;
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    const q = value.trim().toLowerCase();
    return [...counts.entries()]
      .filter(([v]) => !q || v.toLowerCase().includes(q))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 32);
  }, [rows, column, formulas, value]);

  const needsValue = op !== "isEmpty" && op !== "isNotEmpty";

  const commit = () => {
    if (!needsValue) {
      onApply(op);
      onClose();
      return;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      onClear();
      onClose();
      return;
    }
    const parsed = isNumeric && Number.isFinite(Number(trimmed)) ? Number(trimmed) : trimmed;
    onApply(op, parsed);
    onClose();
  };

  const left = Math.max(8, Math.min(x, (typeof window !== "undefined" ? window.innerWidth : 1280) - 276));
  const top = Math.max(8, Math.min(y, (typeof window !== "undefined" ? window.innerHeight : 800) - 320));

  return (
    <div
      ref={popRef}
      role="dialog"
      aria-label={tr(`Filter ${column.name}`)}
      data-column-filter-popover={column.id}
      style={{
        position: "fixed",
        left,
        top,
        width: 264,
        zIndex: 120,
        background: "var(--bg-panel)",
        border: "1px solid var(--border)",
        borderRadius: 6,
        boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
        padding: 10,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        fontSize: 12,
        color: "var(--text)",
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <strong style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {tr("Filter")}: {column.name}
        </strong>
        <button
          type="button"
          className="tool"
          onClick={onClose}
          aria-label={tr("Close filter")}
          style={{ padding: "1px 5px", fontSize: 11 }}
        >
          ×
        </button>
      </div>

      <Select
        ariaLabel={tr("Filter operator")}
        value={op}
        onChange={(v) => setOp(v as FilterOperator)}
        options={QUICK_FILTER_OPS.map((o) => ({ value: o.value, label: tr(o.label) }))}
      />

      {needsValue && (
        <input
          ref={inputRef}
          type="text"
          data-column-filter-input
          aria-label={tr("Filter value")}
          value={value}
          placeholder={isNumeric ? tr("Value (e.g. 1000)…") : tr("Search or type value…")}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
          style={{
            width: "100%",
            boxSizing: "border-box",
            padding: "4px 7px",
            fontSize: 12,
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg-app)",
            color: "var(--text)",
          }}
        />
      )}

      {needsValue && distinctValues.length > 0 && (
        <div
          style={{
            maxHeight: 136,
            overflowY: "auto",
            border: "1px solid var(--border)",
            borderRadius: 4,
            padding: 4,
            display: "flex",
            flexDirection: "column",
            gap: 2,
            background: "var(--bg-app)",
          }}
        >
          {distinctValues.map(([val, count]) => (
            <button
              key={val}
              type="button"
              data-column-filter-pick={val}
              onClick={() => {
                const parsed = isNumeric && Number.isFinite(Number(val)) ? Number(val) : val;
                onApply("equals", parsed);
                onClose();
              }}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
                width: "100%",
                textAlign: "left",
                padding: "3px 6px",
                fontSize: 11.5,
                border: "none",
                borderRadius: 3,
                background: "transparent",
                color: "var(--text)",
                cursor: "pointer",
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{val}</span>
              <span style={{ color: "var(--text-dim)", fontSize: 10.5, flex: "0 0 auto" }}>{count}</span>
            </button>
          ))}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", gap: 6, marginTop: 2 }}>
        <button
          type="button"
          className="tool"
          data-column-filter-clear
          onClick={() => {
            onClear();
            onClose();
          }}
          style={{ fontSize: 11, padding: "3px 8px" }}
        >
          {tr("Clear")}
        </button>
        <button
          type="button"
          className="tool active"
          data-column-filter-apply
          onClick={commit}
          style={{ fontSize: 11, padding: "3px 10px" }}
        >
          {tr("Apply")}
        </button>
      </div>
    </div>
  );
}
