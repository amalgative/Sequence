/**
 * Modal authoring dialog for §11.4 manual update & approval requests
 * (`Tools ▸ Automate ▸ Request an update…` and `Request an approval…`).
 */

import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogField } from "../common/Dialog";
import { Select } from "../common/Select";
import { conductor } from "../conductor/actions";
import { isDerived, isDerivedColumn } from "../model/column";
import { rowLabel } from "../model/rowLabel";
import { openPanel } from "../model/viewSurfaces";
import { useWorkflowRequestDialogStore } from "../state/workflowRequestDialogStore";
import { useNoticeStore } from "../state/noticeStore";
import { useSheetStore } from "../store/sheetStore";
import { useT } from "../i18n";

export function WorkflowRequestDialog() {
  const { tr } = useT();
  const kind = useWorkflowRequestDialogStore((s) => s.kind);
  const initialRowId = useWorkflowRequestDialogStore((s) => s.rowId);
  const close = useWorkflowRequestDialogStore((s) => s.close);
  const sheet = useSheetStore((s) => s.sheet);

  const editableCols = useMemo(
    () => sheet.columns.filter((c) => !isDerived(c.type) && !isDerivedColumn(c)),
    [sheet.columns],
  );
  const rowOptions = useMemo(
    () =>
      sheet.rows.slice(0, 200).map((r) => ({
        value: String(r.id),
        label: rowLabel(sheet.rows, sheet.columns, String(r.id)),
      })),
    [sheet.rows, sheet.columns],
  );

  const [rowId, setRowId] = useState("");
  const [recipientsText, setRecipientsText] = useState("Owner");
  const [selectedCols, setSelectedCols] = useState<string[]>([]);
  const [mode, setMode] = useState<"parallel" | "sequential">("parallel");
  const [outcomeColumnId, setOutcomeColumnId] = useState("");
  const [approvedValue, setApprovedValue] = useState("Approved");
  const [rejectedValue, setRejectedValue] = useState("Rejected");
  const [lockOnApprove, setLockOnApprove] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!kind) return;
    const defaultRow = initialRowId || (sheet.rows[0] ? String(sheet.rows[0].id) : "");
    setRowId(defaultRow);
    setRecipientsText(kind === "approval" ? "Project Manager" : "Owner");
    setSelectedCols(editableCols.slice(0, 2).map((c) => String(c.id)));
    setMode("parallel");
    setOutcomeColumnId("");
    setApprovedValue("Approved");
    setRejectedValue("Rejected");
    setLockOnApprove(true);
    setMessage(
      kind === "approval"
        ? "Approval requested for {row}"
        : "Please update status and dates for {row}",
    );
    setError(null);
  }, [kind, initialRowId, sheet.rows, editableCols]);

  if (!kind) return null;

  const toggleColumn = (colId: string) => {
    setSelectedCols((prev) =>
      prev.includes(colId) ? prev.filter((id) => id !== colId) : [...prev, colId],
    );
  };

  const submit = async () => {
    if (!rowId) {
      setError(tr("Choose a target row first."));
      return;
    }
    const list = recipientsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (kind === "approval" && list.length === 0) {
      setError(tr("Enter at least one approver name."));
      return;
    }
    if (!message.trim()) {
      setError(tr("Enter a prompt message for recipients."));
      return;
    }

    const res = await conductor.dispatch("automation.createRequest", {
      kind,
      rowId,
      recipients: list,
      columnIds: kind === "update" ? selectedCols : [],
      message: message.trim(),
      ...(kind === "approval"
        ? {
            mode,
            ...(outcomeColumnId ? { outcomeColumnId } : {}),
            approvedValue: approvedValue.trim() || "Approved",
            rejectedValue: rejectedValue.trim() || "Rejected",
            lockOnApprove,
          }
        : {}),
    });

    const payload = res.ok ? (res.result as { error?: string } | null) : { error: res.error };
    if (payload?.error) {
      setError(payload.error);
      return;
    }

    close();
    openPanel("automation");
    useNoticeStore
      .getState()
      .show(
        kind === "approval"
          ? tr("Created approval request. Review responses in the Automation panel.")
          : tr("Created update request. Respond in the Automation panel."),
      );
  };

  return (
    <Dialog
      title={kind === "approval" ? tr("Request an approval") : tr("Request an update")}
      confirmLabel={tr("Send request")}
      onConfirm={() => void submit()}
      onCancel={close}
      error={error}
    >
      <div style={{ display: "grid", gap: 10, minWidth: 320 }}>
        <DialogField label={tr("Target row")}>
          <Select
            ariaLabel={tr("Target row")}
            value={rowId}
            options={rowOptions.length > 0 ? rowOptions : [{ value: "", label: tr("No rows in this schedule") }]}
            onChange={(v) => setRowId(v)}
          />
        </DialogField>

        <DialogField label={kind === "approval" ? tr("Approvers") : tr("Recipients")} hint={tr("Comma-separated")}>
          <input
            type="text"
            value={recipientsText}
            onChange={(e) => setRecipientsText(e.target.value)}
            placeholder={kind === "approval" ? "Project Manager, Client Lead" : "Owner, Lead"}
          />
        </DialogField>

        {kind === "update" ? (
          <div style={{ display: "grid", gap: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
              {tr("Editable columns included")}
            </span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 110, overflowY: "auto" }}>
              {editableCols.map((c) => {
                const cid = String(c.id);
                const checked = selectedCols.includes(cid);
                return (
                  <label
                    key={cid}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      fontSize: 11,
                      padding: "2px 6px",
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      background: checked ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "var(--bg-app)",
                      cursor: "pointer",
                    }}
                  >
                    <input type="checkbox" checked={checked} onChange={() => toggleColumn(cid)} />
                    <span>{c.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            <DialogField label={tr("Approval routing")}>
              <Select
                ariaLabel={tr("Approval routing")}
                value={mode}
                options={[
                  { value: "parallel", label: tr("Parallel (any order)") },
                  { value: "sequential", label: tr("Sequential (in listed order)") },
                ]}
                onChange={(v) => setMode(v as "parallel" | "sequential")}
              />
            </DialogField>
            <DialogField label={tr("Outcome column (optional)")}>
              <Select
                ariaLabel={tr("Outcome column (optional)")}
                value={outcomeColumnId}
                options={[
                  { value: "", label: tr("None (record decision in log only)") },
                  ...editableCols.map((c) => ({ value: String(c.id), label: c.name })),
                ]}
                onChange={(v) => setOutcomeColumnId(v)}
              />
            </DialogField>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <DialogField label={tr("Approved value")}>
                <input type="text" value={approvedValue} onChange={(e) => setApprovedValue(e.target.value)} />
              </DialogField>
              <DialogField label={tr("Rejected value")}>
                <input type="text" value={rejectedValue} onChange={(e) => setRejectedValue(e.target.value)} />
              </DialogField>
            </div>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }}>
              <input type="checkbox" checked={lockOnApprove} onChange={(e) => setLockOnApprove(e.target.checked)} />
              <span>{tr("Lock row automatically when approved")}</span>
            </label>
          </>
        )}

        <DialogField label={tr("Message")}>
          <textarea
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            style={{ width: "100%", resize: "vertical" }}
          />
        </DialogField>
      </div>
    </Dialog>
  );
}
