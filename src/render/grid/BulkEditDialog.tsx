import { useEffect, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../../common/modalFocus";
import { isDerivedColumn } from "../../model/column";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { conductor } from "../../conductor/actions";
import { useT } from "../../i18n";

export function BulkEditDialog({
  open,
  rowIds,
  onClose,
}: {
  open: boolean;
  rowIds: readonly string[];
  onClose: () => void;
}) {
  const { t, tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const pool = useResourcePoolStore((s) => s.pool);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open });

  const editableCols = sheet.columns.filter((c) => !isDerivedColumn(c));

  const [pctText, setPctText] = useState("");
  const [shiftText, setShiftText] = useState("");
  const [columnId, setColumnId] = useState<string>("");
  const [cellValue, setCellValue] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (!isTopModalNow(dialogRef.current)) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const targetCol = editableCols.find((c) => c.id === columnId);

  const apply = async () => {
    setError(null);
    const payload: Record<string, unknown> = { rowIds: [...rowIds] };
    if (pctText.trim() !== "") {
      const pct = Number(pctText);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        setError(tr("% Complete must be between 0 and 100."));
        return;
      }
      payload.percentComplete = pct;
    }
    if (shiftText.trim() !== "") {
      const days = Number(shiftText);
      if (!Number.isInteger(days)) {
        setError(tr("Shift days must be a whole integer."));
        return;
      }
      if (days !== 0) payload.shiftDays = days;
    }
    if (columnId && targetCol) {
      payload.columnId = columnId;
      if (targetCol.type === "number" || targetCol.type === "currency" || targetCol.type === "percent") {
        const n = Number(cellValue);
        payload.value = Number.isFinite(n) && cellValue.trim() !== "" ? (targetCol.type === "percent" && n > 1 ? n / 100 : n) : null;
      } else if (targetCol.type === "checkbox") {
        payload.value = cellValue.trim().toLowerCase() === "true" || cellValue.trim() === "1";
      } else {
        payload.value = cellValue;
      }
    }
    if (resourceId) {
      payload.resourceId = resourceId;
    }

    setBusy(true);
    try {
      const res = await conductor.dispatch("row.bulkEdit", payload);
      const out = (res.ok ? res.result : { error: res.error }) as { error?: string };
      if (out?.error) {
        setError(out.error);
        return;
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={tr("Bulk edit rows")}
        data-bulk-edit-dialog=""
        style={{ width: "min(440px, 92vw)" }}
      >
        <div className="modal-head">
          <strong style={{ fontSize: 14 }}>
            {tr("Bulk edit")} ({rowIds.length} {rowIds.length === 1 ? tr("row") : tr("rows")})
          </strong>
          <button type="button" onClick={onClose} aria-label={t("common.close")} style={{ font: "inherit" }}>
            ✕
          </button>
        </div>

        <div className="modal-body" style={{ display: "grid", gap: 10 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
            <span style={{ color: "var(--text-dim)" }}>{tr("Set % Complete (0–100)")}</span>
            <input
              type="number"
              min={0}
              max={100}
              placeholder={tr("Leave blank to keep existing")}
              value={pctText}
              onChange={(e) => setPctText(e.target.value)}
              data-bulk-edit-percent=""
              style={{ font: "inherit", padding: "4px 8px" }}
            />
          </label>

          <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
            <span style={{ color: "var(--text-dim)" }}>{tr("Shift dates (± working days)")}</span>
            <input
              type="number"
              step={1}
              placeholder={tr("e.g. 5 or -3 (optional)")}
              value={shiftText}
              onChange={(e) => setShiftText(e.target.value)}
              data-bulk-edit-shift=""
              style={{ font: "inherit", padding: "4px 8px" }}
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              <span style={{ color: "var(--text-dim)" }}>{tr("Column to fill")}</span>
              <select
                value={columnId}
                onChange={(e) => {
                  setColumnId(e.target.value);
                  setCellValue("");
                }}
                data-bulk-edit-column=""
                style={{ font: "inherit", padding: "4px 6px" }}
              >
                <option value="">{tr("None")}</option>
                {editableCols.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              <span style={{ color: "var(--text-dim)" }}>{tr("Value")}</span>
              <input
                type="text"
                disabled={!columnId}
                placeholder={columnId ? tr("New cell value") : tr("Choose a column")}
                value={cellValue}
                onChange={(e) => setCellValue(e.target.value)}
                data-bulk-edit-value=""
                style={{ font: "inherit", padding: "4px 8px" }}
              />
            </label>
          </div>

          {pool.length > 0 && (
            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              <span style={{ color: "var(--text-dim)" }}>{tr("Assign resource")}</span>
              <select
                value={resourceId}
                onChange={(e) => setResourceId(e.target.value)}
                data-bulk-edit-resource=""
                style={{ font: "inherit", padding: "4px 6px" }}
              >
                <option value="">{tr("None")}</option>
                {pool.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {error && (
            <div role="status" style={{ fontSize: 11, color: "var(--danger)" }}>
              {error}
            </div>
          )}
        </div>

        <div className="modal-foot" style={{ justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="tool" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="tool"
            data-bulk-edit-apply=""
            disabled={busy}
            onClick={() => void apply()}
            style={{ borderColor: "var(--accent)", color: "var(--accent)", fontWeight: 600 }}
          >
            {busy ? tr("Applying…") : tr("Apply to rows")}
          </button>
        </div>
      </div>
    </div>
  );
}
