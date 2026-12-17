import { useMemo, useRef, useState } from "react";
import { Select } from "../../common/Select";
import { conductor } from "../../conductor/actions";
import { computeDaysOfCover, type DaysOfCoverStatus } from "../../engine/interopBridge";
import type { ColumnId, RowId } from "../../model";
import type { DocumentLink } from "../../model/interop";
import { companionAppFor } from "../../model/suiteInterop";
import { saveArtifact } from "../../platform/exportFile";
import { rowLabel } from "../../model/rowLabel";
import { specRef } from "../../specRef";
import { useTodayIso } from "../../state/useTodayIso";
import { useSheetStore } from "../../store/sheetStore";
import { useT } from "../../i18n";

/**
 * §10.3 — Linked documents & days-of-cover tracking.
 *
 * Document control itself lives in companion Record; Sequence stores per-row
 * links (with optional register document IDs, or plain URLs when standalone) and
 * checks days-of-cover against scheduled activity starts.
 */

type FilterChip = "all" | "late" | "atRisk" | "unissued" | "selected";

const STATUS_BADGE: Record<DaysOfCoverStatus, { label: string; bg: string; fg: string }> = {
  late: { label: "Late", bg: "rgba(210, 75, 75, 0.16)", fg: "var(--danger, #d24b4b)" },
  atRisk: { label: "At risk", bg: "rgba(224, 145, 50, 0.16)", fg: "var(--warn, #e09132)" },
  covered: { label: "Covered", bg: "rgba(62, 168, 108, 0.16)", fg: "var(--accent, #3ea86c)" },
  plainUrl: { label: "URL link", bg: "rgba(130, 145, 165, 0.16)", fg: "var(--text-dim)" },
  unscheduled: { label: "Unscheduled", bg: "rgba(130, 145, 165, 0.16)", fg: "var(--text-dim)" },
};

export function DocumentsPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const select = useSheetStore((s) => s.select);
  const todayIso = useTodayIso();
  const asOf = sheet.schedule.dataDate ?? todayIso;

  const [filter, setFilter] = useState<FilterChip>("all");
  const [adding, setAdding] = useState(false);
  const [targetRowId, setTargetRowId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [revision, setRevision] = useState("");
  const [requiredByDate, setRequiredByDate] = useState("");
  const [issuedDate, setIssuedDate] = useState("");
  const [recordDocumentId, setRecordDocumentId] = useState("");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const redlineMarkupsInputRef = useRef<HTMLInputElement>(null);
  const redlineTakeoffInputRef = useRef<HTMLInputElement>(null);
  const draftPublishInputRef = useRef<HTMLInputElement>(null);
  const suiteTargetRef = useRef<"default" | "moodboard">("default");

  const linkMetaById = useMemo(() => {
    const map = new Map<string, DocumentLink>();
    for (const links of Object.values(sheet.documentLinks ?? {})) {
      for (const link of links) map.set(link.id, link);
    }
    return map;
  }, [sheet.documentLinks]);

  const entries = useMemo(() => computeDaysOfCover(sheet, derived, asOf), [sheet, derived, asOf]);

  const counts = useMemo(() => {
    let late = 0;
    let atRisk = 0;
    let unissued = 0;
    for (const e of entries) {
      if (e.status === "late") late++;
      if (e.status === "atRisk") atRisk++;
      const meta = linkMetaById.get(e.linkId);
      if (!meta?.issuedDate) unissued++;
    }
    return { all: entries.length, late, atRisk, unissued };
  }, [entries, linkMetaById]);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (filter === "late") return e.status === "late";
      if (filter === "atRisk") return e.status === "atRisk";
      if (filter === "unissued") return !linkMetaById.get(e.linkId)?.issuedDate;
      if (filter === "selected") return selection.rowId !== null && e.rowId === String(selection.rowId);
      return true;
    });
  }, [entries, filter, linkMetaById, selection.rowId]);

  const rowOptions = useMemo(
    () =>
      sheet.rows.map((r, idx) => ({
        value: String(r.id),
        label: `${idx + 1}. ${rowLabel(sheet.rows, sheet.columns, String(r.id))}`,
      })),
    [sheet.rows, sheet.columns],
  );

  const firstVisibleColId = (sheet.columns.find((c) => !c.hidden)?.id ?? sheet.columns[0]?.id ?? null) as ColumnId | null;

  const openAddForm = () => {
    setTargetRowId(String(selection.rowId ?? sheet.rows[0]?.id ?? ""));
    setTitle("");
    setUrl("");
    setRevision("");
    setRequiredByDate("");
    setIssuedDate("");
    setRecordDocumentId("");
    setMessage(null);
    setAdding(true);
  };

  const submitLink = async () => {
    const chosenRowId = targetRowId || String(selection.rowId ?? sheet.rows[0]?.id ?? "");
    if (!chosenRowId || !title.trim()) return;
    const r = await conductor.dispatch("interop.linkDocument", {
      rowId: chosenRowId,
      title: title.trim(),
      ...(url.trim() ? { url: url.trim() } : {}),
      ...(revision.trim() ? { revision: revision.trim() } : {}),
      ...(requiredByDate.trim() ? { requiredByDate: requiredByDate.trim() } : {}),
      issuedDate: issuedDate.trim() ? issuedDate.trim() : null,
      ...(recordDocumentId.trim() ? { recordDocumentId: recordDocumentId.trim() } : {}),
    });
    const res = (r.ok ? r.result : { error: r.error }) as { error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({ text: `Linked “${title.trim()}”.` });
    setAdding(false);
  };

  const markIssued = async (rowId: string, linkId: string) => {
    const r = await conductor.dispatch("interop.updateDocumentLink", {
      rowId,
      linkId,
      issuedDate: todayIso,
    });
    const res = (r.ok ? r.result : { error: r.error }) as { error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage({ text: `Marked issued on ${todayIso}.` });
  };

  const removeLink = async (rowId: string, linkId: string) => {
    const r = await conductor.dispatch("interop.unlinkDocument", { rowId, linkId });
    const res = (r.ok ? r.result : { error: r.error }) as { error?: string };
    if (res.error) return setMessage({ text: res.error, error: true });
    setMessage(null);
  };

  const handleSuiteFile = async (
    files: FileList | null,
    action: "interop.importRedlineMarkups" | "interop.importRedlineTakeoff" | "interop.importDraftPublishList",
  ) => {
    const file = files?.[0];
    if (!file) return;
    const text = await file.text();
    const importMode = suiteTargetRef.current;
    suiteTargetRef.current = "default";
    const params =
      action === "interop.importRedlineMarkups"
        ? {
            payload: text,
            sourceDoc: file.name,
            target: importMode === "moodboard" ? "moodboard" : "newKanbanSheet",
          }
        : action === "interop.importDraftPublishList"
          ? {
              payload: text,
              target: importMode === "moodboard" ? "moodboard" : "active",
            }
          : { payload: text };
    const r = await conductor.dispatch(action, params);
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      imported?: number;
      sheetName?: string;
      listName?: string;
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    if (action === "interop.importRedlineMarkups") {
      setMessage({ text: `Imported ${res.imported ?? 0} markups into “${res.sheetName ?? "Redline Punch List"}”.` });
    } else if (action === "interop.importRedlineTakeoff") {
      setMessage({ text: `Imported ${res.imported ?? 0} takeoff quantities.` });
    } else {
      setMessage({ text: `Imported ${res.imported ?? 0} sheets from “${res.listName ?? file.name}”.` });
    }
  };

  const exportDraftList = async () => {
    const r = await conductor.dispatch("interop.exportDraftPublishList", {});
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      filename?: string;
      content?: string;
      count?: number;
    };
    if (res.error || !res.content) {
      setMessage({ text: res.error ?? "Could not build Draft publish list.", error: true });
      return;
    }
    const bytes = new TextEncoder().encode(res.content);
    await saveArtifact({
      defaultName: res.filename ?? `${sheet.name || "drawing-set"}.amdpub`,
      data: bytes,
      mime: "application/json",
      format: { label: "Draft Publish List (.amdpub)", extensions: ["amdpub", "json"] },
      title: "Export Draft publish list (.amdpub)",
    });
    setMessage({ text: `Exported ${res.count ?? 0} sheets to Draft publish list.` });
  };

  const chipStyle = (active: boolean): React.CSSProperties => ({
    padding: "2px 7px",
    borderRadius: 999,
    border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
    background: active ? "var(--accent-soft, rgba(62, 168, 108, 0.14))" : "transparent",
    color: active ? "var(--text)" : "var(--text-dim)",
    fontSize: 10,
    cursor: "pointer",
  });

  return (
    <div style={{ overflow: "auto", height: "100%", fontSize: 12, boxSizing: "border-box" }}>
      <p style={{ ...note, paddingTop: 8 }}>
        Drawings, submittals and URLs bound to tasks ({specRef("§10.3")}). Days of cover are evaluated against task start as of {asOf}.
      </p>

      <div style={{ padding: "4px 12px 6px", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        {!adding && (
          <button className="tool" onClick={openAddForm} disabled={sheet.rows.length === 0}>
            + {tr("Add document")}
          </button>
        )}
      </div>

      <div
        data-suite-interop-card
        style={{
          margin: "2px 12px 8px",
          padding: "8px 10px",
          border: "1px solid var(--border)",
          borderRadius: 6,
          background: "var(--bg-elev)",
          display: "grid",
          gap: 6,
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text)" }}>
          Redline &amp; Draft
        </div>
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
          <button
            type="button"
            className="tool"
            onClick={() => {
              suiteTargetRef.current = "default";
              redlineMarkupsInputRef.current?.click();
            }}
          >
            {tr("Import Redline markups")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="pin-redline-moodboard"
            onClick={() => {
              suiteTargetRef.current = "moodboard";
              redlineMarkupsInputRef.current?.click();
            }}
          >
            {tr("Pin markups to Board")}
          </button>
          <button
            type="button"
            className="tool"
            onClick={() => redlineTakeoffInputRef.current?.click()}
          >
            {tr("Import Redline takeoff")}
          </button>
          <button
            type="button"
            className="tool"
            onClick={() => {
              suiteTargetRef.current = "default";
              draftPublishInputRef.current?.click();
            }}
          >
            {tr("Import Draft .amdpub")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="pin-draft-moodboard"
            onClick={() => {
              suiteTargetRef.current = "moodboard";
              draftPublishInputRef.current?.click();
            }}
          >
            {tr("Pin .amdpub to Board")}
          </button>
          <button
            type="button"
            className="tool"
            onClick={() => void exportDraftList()}
          >
            {tr("Export Draft .amdpub")}
          </button>
        </div>
        <input
          ref={redlineMarkupsInputRef}
          type="file"
          accept=".json,.csv"
          hidden
          aria-label="Choose Redline markups JSON or CSV file"
          onChange={(e) => {
            void handleSuiteFile(e.target.files, "interop.importRedlineMarkups");
            e.target.value = "";
          }}
        />
        <input
          ref={redlineTakeoffInputRef}
          type="file"
          accept=".json,.csv"
          hidden
          aria-label="Choose Redline takeoff JSON or CSV file"
          onChange={(e) => {
            void handleSuiteFile(e.target.files, "interop.importRedlineTakeoff");
            e.target.value = "";
          }}
        />
        <input
          ref={draftPublishInputRef}
          type="file"
          accept=".amdpub,.json"
          hidden
          aria-label="Choose Amalgative Draft .amdpub publish list"
          onChange={(e) => {
            void handleSuiteFile(e.target.files, "interop.importDraftPublishList");
            e.target.value = "";
          }}
        />
      </div>

      {message && (
        <p role={message.error ? "alert" : "status"} style={{ ...note, color: message.error ? "var(--danger)" : "var(--text)" }}>
          {message.text}
        </p>
      )}

      {adding && (
        <div data-doc-link-form="true" style={{ margin: "4px 12px 8px", padding: 10, border: "1px solid var(--border)", borderRadius: 6, background: "var(--bg-elev)", display: "grid", gap: 6, boxSizing: "border-box" }}>
          <label style={lab}>
            Task row
            <Select
              ariaLabel="Target row"
              value={targetRowId}
              options={rowOptions.length ? rowOptions : [{ value: "", label: "No rows" }]}
              onChange={setTargetRowId}
            />
          </label>
          <label style={lab}>
            Title or drawing number
            <input aria-label="Document title" value={title} placeholder="e.g. A-101 Foundation Plan" onChange={(e) => setTitle(e.target.value)} style={field} />
          </label>
          <label style={lab}>
            URL
            <input aria-label="Document URL" value={url} placeholder="https://…" onChange={(e) => setUrl(e.target.value)} style={field} />
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <label style={lab}>
              Revision
              <input aria-label="Document revision" value={revision} placeholder="Rev B" onChange={(e) => setRevision(e.target.value)} style={field} />
            </label>
            <label style={lab}>
              Record doc ID (optional)
              <input aria-label="Record document ID" value={recordDocumentId} placeholder="rec_…" onChange={(e) => setRecordDocumentId(e.target.value)} style={field} />
            </label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <label style={lab}>
              Required by
              <input type="date" aria-label="Required by date" value={requiredByDate} onChange={(e) => setRequiredByDate(e.target.value)} style={field} />
            </label>
            <label style={lab}>
              Issued date
              <input type="date" aria-label="Issued date" value={issuedDate} onChange={(e) => setIssuedDate(e.target.value)} style={field} />
            </label>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" disabled={!title.trim() || !targetRowId} onClick={() => void submitLink()}>
              Save link
            </button>
            <button className="tool" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div style={{ padding: "2px 12px 6px", display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button type="button" style={chipStyle(filter === "all")} onClick={() => setFilter("all")}>
          All ({counts.all})
        </button>
        <button type="button" style={chipStyle(filter === "late")} onClick={() => setFilter("late")}>
          Late ({counts.late})
        </button>
        <button type="button" style={chipStyle(filter === "atRisk")} onClick={() => setFilter("atRisk")}>
          At risk ({counts.atRisk})
        </button>
        <button type="button" style={chipStyle(filter === "unissued")} onClick={() => setFilter("unissued")}>
          Unissued ({counts.unissued})
        </button>
        <button type="button" style={chipStyle(filter === "selected")} onClick={() => setFilter("selected")}>
          Selected row
        </button>
      </div>

      {filtered.length === 0 && (
        <p style={note}>
          {entries.length === 0
            ? "No linked documents on this schedule yet."
            : "No linked documents match the active filter."}
        </p>
      )}

      {filtered.map((e) => {
        const meta = linkMetaById.get(e.linkId);
        const badge = STATUS_BADGE[e.status];
        const companion = companionAppFor({ name: e.title, url: e.url });
        const coverText =
          e.daysOfCover === null
            ? badge.label
            : e.daysOfCover >= 0
              ? `${badge.label} (+${e.daysOfCover}d)`
              : `${badge.label} (${e.daysOfCover}d)`;
        return (
          <div
            key={e.linkId}
            data-document-link-item={e.linkId}
            style={{ margin: "0 12px 6px", padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--bg-elev)", display: "grid", gap: 5 }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <strong style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {e.title}
              </strong>
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 999,
                  background: badge.bg,
                  color: badge.fg,
                  whiteSpace: "nowrap",
                }}
              >
                {coverText}
              </span>
            </div>
            <div style={{ fontSize: 11, color: "var(--text-dim)", display: "flex", gap: 8, flexWrap: "wrap" }}>
              <span>Row: {e.rowLabel}</span>
              {meta?.revision && <span>Rev: {meta.revision}</span>}
              {meta?.requiredByDate && <span>Req: {meta.requiredByDate}</span>}
              {meta?.issuedDate ? <span>Issued: {meta.issuedDate}</span> : <span>Unissued</span>}
              {e.recordDocumentId && <span>ID: {e.recordDocumentId}</span>}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              {!meta?.issuedDate && (
                <button className="tool" onClick={() => void markIssued(e.rowId, e.linkId)}>
                  Mark issued
                </button>
              )}
              {e.url && (
                <a
                  href={e.url}
                  target="_blank"
                  rel="noreferrer"
                  className="tool"
                  style={{ textDecoration: "none" }}
                >
                  Open URL
                </a>
              )}
              {companion && (
                <a
                  href={companion.url}
                  target="_blank"
                  rel="noreferrer"
                  className="tool"
                  data-companion-app={companion.app}
                  style={{ textDecoration: "none" }}
                >
                  {companion.label}
                </a>
              )}
              <button className="tool" onClick={() => select(e.rowId as RowId, firstVisibleColId)}>
                Select row
              </button>
              <button
                className="tool"
                aria-label={`Remove ${e.title}`}
                onClick={() => void removeLink(e.rowId, e.linkId)}
              >
                Remove
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const note: React.CSSProperties = { padding: "0 12px", margin: "4px 0", color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 };
const lab: React.CSSProperties = { display: "grid", gap: 3, fontSize: 11 };
const field: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "3px 6px",
  minWidth: 0,
  width: "100%",
  boxSizing: "border-box",
};
