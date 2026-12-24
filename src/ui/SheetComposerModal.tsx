import { useEffect, useMemo, useState } from "react";
import { Dialog } from "../common/Dialog";
import { conductor } from "../conductor/actions";
import {
  composeArchitecturalSheets,
  defaultComposedSheets,
  type ComposedSheetSpec,
  type SheetComposerItemKind,
  type SheetComposerLayout,
  type SheetComposerPageSize,
} from "../output/sheetComposer";
import { pagesToSvg } from "../output/svg";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { useNoticeStore } from "../state/noticeStore";
import { useSheetComposerModalStore } from "../state/sheetComposerModalStore";
import { useStudioBrandStore } from "../state/studioBrandStore";
import { useCollabStore } from "../state/collabStore";
import { buildResourceOpenUrl } from "../state/authCallback";
import { useSheetStore } from "../store/sheetStore";
import { useT } from "../i18n";

const SECTION_LABELS: Record<SheetComposerItemKind, string> = {
  board: "Design Board",
  finishTable: "Finish Table",
  milestones: "Milestones",
  notes: "Studio Notes",
};

export function SheetComposerModal() {
  const { tr } = useT();
  const open = useSheetComposerModalStore((s) => s.open);
  const closeModal = useSheetComposerModalStore((s) => s.closeModal);
  const sheets = useSheetStore((s) => s.sheets);
  const activeSheet = useSheetStore((s) => s.sheet);
  const brand = useStudioBrandStore((s) => s.brand);
  const serverUrl = useCollabStore((s) => s.serverUrl);
  const serverInfo = useCollabStore((s) => s.serverInfo);

  const [specs, setSpecs] = useState<ComposedSheetSpec[]>(() =>
    activeSheet.moodboard?.composedSheets && activeSheet.moodboard.composedSheets.length > 0
      ? activeSheet.moodboard.composedSheets
      : defaultComposedSheets(),
  );
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [includeRevisions, setIncludeRevisions] = useState(true);
  const [includeQrLink, setIncludeQrLink] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropIdx, setDropIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const saved = activeSheet.moodboard?.composedSheets;
    if (saved && saved.length > 0) {
      setSpecs(saved);
    }
  }, [open, activeSheet.id, activeSheet.moodboard?.composedSheets]);

  const safeIdx = Math.min(selectedIdx, Math.max(0, specs.length - 1));
  const selected = specs[safeIdx];
  const roomQrUrl = useMemo(() => {
    if (!activeSheet.roomId || !serverUrl) return null;
    const links = buildResourceOpenUrl(
      serverUrl,
      { kind: "sequence_room", id: activeSheet.roomId, label: activeSheet.name },
      serverInfo?.deepLinks,
    );
    return links.webOpenUrl ?? links.openUrl;
  }, [activeSheet.roomId, activeSheet.name, serverUrl, serverInfo?.deepLinks]);

  const previewSvg = useMemo(() => {
    if (!open || !selected) return "";
    const pages = composeArchitecturalSheets(sheets.length > 0 ? sheets : [activeSheet], activeSheet, [selected], {
      firmName: brand.firmName || undefined,
      logoDataUrl: brand.logoDataUrl || activeSheet.moodboard?.exportHeader?.logoDataUrl || undefined,
      accent: brand.primaryAccent || "#2e7d32",
      date: new Date().toISOString().slice(0, 10),
      includeRevisions,
      qrUrl: includeQrLink ? roomQrUrl : null,
    });
    return pagesToSvg(pages)[0] ?? "";
  }, [open, selected, sheets, activeSheet, brand, includeRevisions, includeQrLink, roomQrUrl]);

  if (!open) return null;

  const updateSpec = (idx: number, patch: Partial<ComposedSheetSpec>) => {
    setSpecs((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const toggleSection = (idx: number, kind: SheetComposerItemKind) => {
    setSpecs((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s;
        const has = s.sections.includes(kind);
        if (has && s.sections.length <= 1) return s;
        const next = has ? s.sections.filter((x) => x !== kind) : [...s.sections, kind];
        return { ...s, sections: next };
      }),
    );
  };

  const moveSpec = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= specs.length) return;
    setSpecs((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item!);
      return copy;
    });
    setSelectedIdx(nextIdx);
  };

  const reorderSpec = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= specs.length || toIdx >= specs.length) return;
    setSpecs((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, item!);
      return copy;
    });
    setSelectedIdx(toIdx);
  };

  const addSpec = () => {
    const num = `ID-${String(specs.length + 1).padStart(2, "0")}`;
    setSpecs((prev) => [
      ...prev,
      {
        id: `sheet_${Date.now()}_${prev.length}`,
        number: num,
        title: "Presentation Sheet",
        pageSize: prev[0]?.pageSize ?? "11x17 landscape",
        sections: ["board", "notes"],
        notes: "",
      },
    ]);
    setSelectedIdx(specs.length);
  };

  const removeSpec = (idx: number) => {
    if (specs.length <= 1) return;
    setSpecs((prev) => prev.filter((_, i) => i !== idx));
    setSelectedIdx((cur) => Math.max(0, Math.min(cur, specs.length - 2)));
  };

  const saveSpecs = async () => {
    const res = await conductor.dispatch("moodboard.setComposedSheets", { specs });
    if (res.ok) {
      useNoticeStore.getState().show(`Saved ${specs.length} composed sheet(s) to project.`);
    }
  };

  const exportPdf = async () => {
    setExporting(true);
    try {
      await conductor.dispatch("moodboard.setComposedSheets", { specs });
      const res = await conductor.dispatch("sheetComposer.exportPdf", {
        specsJson: JSON.stringify(specs),
        includeRevisions,
        qrUrl: includeQrLink ? roomQrUrl : null,
      });
      const payload = res.ok
        ? (res.result as { filename?: string; base64?: string; pageCount?: number; error?: string })
        : { error: res.error };
      if (payload.error || !payload.base64) {
        useNoticeStore.getState().show(payload.error ?? "Sheet set PDF export failed.", { tone: "refusal", undoAfter: null });
        return;
      }
      const bin = atob(payload.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const filename = payload.filename ?? "architectural-sheets.pdf";
      await saveArtifact({
        defaultName: filename,
        data: bytes,
        mime: "application/pdf",
        format: ARTIFACT_FORMATS.pdf,
        title: tr("Sheet Composer"),
      });
      useNoticeStore.getState().show(`Exported ${payload.pageCount ?? specs.length} sheet(s) (${filename}).`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog
      title={tr("Sheet Composer")}
      className="modal-wide"
      onCancel={closeModal}
      onConfirm={() => void exportPdf()}
      confirmLabel={exporting ? tr("Exporting…") : tr("Export PDF")}
    >
      <div
        data-sheet-composer-modal
        style={{
          display: "grid",
          gridTemplateColumns: "220px minmax(0, 1fr)",
          gap: 14,
          width: "100%",
          minWidth: 0,
          maxHeight: "68vh",
          overflow: "auto",
          fontSize: 12,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
            <strong style={{ fontSize: 11 }}>{tr("Sheets")} ({specs.length})</strong>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                className="tool"
                data-sheet-composer-save
                onClick={() => void saveSpecs()}
                style={{ fontSize: 10 }}
              >
                {tr("Save Set")}
              </button>
              <button type="button" className="tool" data-sheet-composer-add onClick={addSpec} style={{ fontSize: 10 }}>
                {tr("+ Add Sheet")}
              </button>
            </div>
          </div>
          {specs.map((s, idx) => (
            <div
              key={s.id}
              data-sheet-composer-row={s.number}
              draggable
              onDragStart={(e) => {
                setDragIdx(idx);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(idx));
              }}
              onDragOver={(e) => {
                if (dragIdx === null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (dropIdx !== idx) setDropIdx(idx);
              }}
              onDragLeave={() => {
                if (dropIdx === idx) setDropIdx(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const raw = e.dataTransfer.getData("text/plain");
                const from = dragIdx ?? (raw !== "" ? Number(raw) : NaN);
                if (Number.isInteger(from)) reorderSpec(from, idx);
                setDragIdx(null);
                setDropIdx(null);
              }}
              onDragEnd={() => {
                setDragIdx(null);
                setDropIdx(null);
              }}
              onClick={() => setSelectedIdx(idx)}
              style={{
                padding: 6,
                borderRadius: 6,
                border:
                  dropIdx === idx && dragIdx !== idx
                    ? "2px dashed var(--accent)"
                    : idx === safeIdx
                      ? "1px solid var(--accent)"
                      : "1px solid var(--border)",
                background: idx === safeIdx ? "var(--bg-elev)" : "var(--bg-app)",
                opacity: dragIdx === idx ? 0.55 : 1,
                cursor: "grab",
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                <strong style={{ fontSize: 11 }}>{s.number}</strong>
                <div style={{ display: "flex", gap: 2 }}>
                  <button type="button" className="tool" disabled={idx === 0} onClick={(e) => { e.stopPropagation(); moveSpec(idx, -1); }} aria-label={tr("Move sheet up")} style={{ fontSize: 10, padding: "0 4px" }}>↑</button>
                  <button type="button" className="tool" disabled={idx === specs.length - 1} onClick={(e) => { e.stopPropagation(); moveSpec(idx, 1); }} aria-label={tr("Move sheet down")} style={{ fontSize: 10, padding: "0 4px" }}>↓</button>
                  <button type="button" className="tool" disabled={specs.length <= 1} onClick={(e) => { e.stopPropagation(); removeSpec(idx); }} aria-label={tr("Remove sheet")} style={{ fontSize: 10, padding: "0 4px" }}>×</button>
                </div>
              </div>
              <div style={{ fontSize: 10, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {s.title}
              </div>
            </div>
          ))}
        </div>

        {selected && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type="text"
                aria-label={tr("Sheet number")}
                value={selected.number}
                onChange={(e) => updateSpec(safeIdx, { number: e.target.value.slice(0, 12) })}
                style={{ width: 82, padding: "4px 6px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
              />
              <input
                type="text"
                aria-label={tr("Sheet title")}
                value={selected.title}
                onChange={(e) => updateSpec(safeIdx, { title: e.target.value })}
                style={{ flex: 1, minWidth: 160, padding: "4px 6px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
              />
              <select
                aria-label={tr("Page size")}
                value={selected.pageSize}
                onChange={(e) => updateSpec(safeIdx, { pageSize: e.target.value as SheetComposerPageSize })}
                style={{ padding: "4px 6px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
              >
                <option value="11x17 landscape">11×17</option>
                <option value="ARCH D landscape">ARCH D</option>
              </select>
              <select
                data-sheet-composer-layout
                aria-label={tr("Sheet layout")}
                value={selected.layout ?? "stacked"}
                onChange={(e) => updateSpec(safeIdx, { layout: e.target.value as SheetComposerLayout })}
                style={{ padding: "4px 6px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)" }}
              >
                <option value="stacked">{tr("Stacked")}</option>
                <option value="twoColumn">{tr("2-Column")}</option>
                <option value="pinupGrid">{tr("Pin-Up Grid")}</option>
              </select>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 11 }}>
              {(Object.keys(SECTION_LABELS) as SheetComposerItemKind[]).map((kind) => (
                <label key={kind} style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={selected.sections.includes(kind)}
                    onChange={() => toggleSection(safeIdx, kind)}
                  />
                  <span>{tr(SECTION_LABELS[kind])}</span>
                </label>
              ))}
              <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  data-sheet-composer-revisions
                  checked={includeRevisions}
                  onChange={(e) => setIncludeRevisions(e.target.checked)}
                />
                <span>{tr("Title-Block Revisions")}</span>
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  data-composer-north-arrow
                  checked={Boolean(selected.showNorthArrow)}
                  onChange={(e) => updateSpec(safeIdx, { showNorthArrow: e.target.checked })}
                />
                <span>{tr("North Arrow")}</span>
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  data-composer-scale-bar
                  checked={Boolean(selected.showScaleBar)}
                  onChange={(e) => updateSpec(safeIdx, { showScaleBar: e.target.checked })}
                />
                <span>{tr("Graphic Scale")}</span>
              </label>
              {roomQrUrl && (
                <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    data-sheet-composer-qr-toggle
                    checked={includeQrLink}
                    onChange={(e) => setIncludeQrLink(e.target.checked)}
                  />
                  <span>{tr("Include QR review link")}</span>
                </label>
              )}
              <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span>{tr("Stamp")}</span>
                <select
                  data-composer-stamp
                  aria-label={tr("Submittal stamp")}
                  value={selected.stampText ?? ""}
                  onChange={(e) => updateSpec(safeIdx, { stampText: e.target.value || undefined })}
                  style={{
                    padding: "2px 6px",
                    fontSize: 11,
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    background: "var(--bg-app)",
                    color: "var(--text)",
                  }}
                >
                  <option value="">{tr("None")}</option>
                  <option value="FOR CLIENT REVIEW">{tr("FOR CLIENT REVIEW")}</option>
                  <option value="PRELIMINARY">{tr("PRELIMINARY")}</option>
                  <option value="ISSUED FOR PERMIT">{tr("ISSUED FOR PERMIT")}</option>
                  <option value="ISSUED FOR CONSTRUCTION">{tr("ISSUED FOR CONSTRUCTION")}</option>
                </select>
              </label>
            </div>
            <textarea
              rows={2}
              placeholder={tr("Sheet notes…")}
              value={selected.notes ?? ""}
              onChange={(e) => updateSpec(safeIdx, { notes: e.target.value })}
              style={{ padding: "4px 6px", fontSize: 11, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-app)", color: "var(--text)", resize: "vertical" }}
            />
            <div
              data-sheet-composer-preview
              style={{
                border: "1px solid var(--border)",
                borderRadius: 6,
                background: "#ffffff",
                padding: 6,
                overflow: "hidden",
              }}
              dangerouslySetInnerHTML={{
                __html: previewSvg.replace(/<svg\b/, '<svg style="width:100%;height:auto;display:block"'),
              }}
            />
          </div>
        )}
      </div>
    </Dialog>
  );
}
