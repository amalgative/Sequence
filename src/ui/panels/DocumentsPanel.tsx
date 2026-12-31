import { useMemo, useRef, useState } from "react";
import { Select } from "../../common/Select";
import { conductor } from "../../conductor/actions";
import { buildRecordMilestonesPayload, computeDaysOfCover, type DaysOfCoverStatus } from "../../engine/interopBridge";
import type { ColumnId, RowId } from "../../model";
import type { DocumentLink } from "../../model/interop";
import { openPanel } from "../../model/viewSurfaces";
import {
  buildCompanionDeepLinkFromTransmittal,
  companionAppFor,
  detectFolderRevisionUpdates,
  parseDrawingRevisionBadge,
  type RevisionUpdateCandidate,
} from "../../model/suiteInterop";
import { readWatchedFileDataUrl, useFileExplorerStore } from "../../state/fileExplorerStore";
import { formatAttachmentBytes, isImageAttachment } from "../../model/attachment";
import { formatDocumentsSummaryMarkdown } from "../../model/panelSummaries";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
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
type AttCategory = "all" | "image" | "pdf" | "drawing" | "doc";

function attachmentCategory(name: string, mime = ""): Exclude<AttCategory, "all"> {
  if (isImageAttachment({ name, mime })) return "image";
  if (/\.pdf$/i.test(name) || mime.toLowerCase().includes("pdf")) return "pdf";
  if (/\.(amdr|dxf|dwg|amdpub|step|stp|igs|iges|rvt)$/i.test(name)) return "drawing";
  return "doc";
}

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
  const [docSearch, setDocSearch] = useState("");
  const [attCategory, setAttCategory] = useState<AttCategory>("all");
  const [adding, setAdding] = useState(false);
  const [targetRowId, setTargetRowId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [revision, setRevision] = useState("");
  const [requiredByDate, setRequiredByDate] = useState("");
  const [issuedDate, setIssuedDate] = useState("");
  const [recordDocumentId, setRecordDocumentId] = useState("");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [txOpen, setTxOpen] = useState(false);
  const [txNo, setTxNo] = useState("T-001");
  const [txTo, setTxTo] = useState("");
  const [txPurpose, setTxPurpose] = useState<"approval" | "review" | "construction" | "information" | "requested">("review");
  const [txRemarks, setTxRemarks] = useState("");
  const [txLogToSheet, setTxLogToSheet] = useState(true);
  const [recordSummary, setRecordSummary] = useState<{
    projectName: string;
    hoursUpdatedRows: number;
    hoursDiffsCount: number;
    hoursUnmatched: string[];
    documentsTotal: number;
    delaysQueued: number;
    costCodesMatched: number;
    costCodesUnmatched: string[];
  } | null>(null);
  const [showMilestonesPreview, setShowMilestonesPreview] = useState(false);
  const watchedFolderPath = useFileExplorerStore((s) => s.watchedFolderPath);
  const watchedFiles = useFileExplorerStore((s) => s.watchedFiles);
  const redlineMarkupsInputRef = useRef<HTMLInputElement>(null);
  const redlineTakeoffInputRef = useRef<HTMLInputElement>(null);
  const draftPublishInputRef = useRef<HTMLInputElement>(null);
  const draftSubmittalZipInputRef = useRef<HTMLInputElement>(null);
  const amspecInputRef = useRef<HTMLInputElement>(null);
  const recordBundleInputRef = useRef<HTMLInputElement>(null);
  const recordPacketZipInputRef = useRef<HTMLInputElement>(null);
  const bcf3InputRef = useRef<HTMLInputElement>(null);
  const redline5dSovInputRef = useRef<HTMLInputElement>(null);
  const bidDayBoardInputRef = useRef<HTMLInputElement>(null);
  const quantityDriftInputRef = useRef<HTMLInputElement>(null);
  const suiteTargetRef = useRef<"default" | "moodboard">("default");

  const linkMetaById = useMemo(() => {
    const map = new Map<string, DocumentLink>();
    for (const links of Object.values(sheet.documentLinks ?? {})) {
      for (const link of links) map.set(link.id, link);
    }
    return map;
  }, [sheet.documentLinks]);

  const entries = useMemo(() => computeDaysOfCover(sheet, derived, asOf), [sheet, derived, asOf]);
  const revisionUpdates = useMemo(
    () => detectFolderRevisionUpdates(sheet, watchedFiles),
    [sheet, watchedFiles],
  );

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

  const searchQuery = docSearch.trim().toLowerCase();

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (filter === "late" && e.status !== "late") return false;
      if (filter === "atRisk" && e.status !== "atRisk") return false;
      if (filter === "unissued" && linkMetaById.get(e.linkId)?.issuedDate) return false;
      if (filter === "selected" && !(selection.rowId !== null && e.rowId === String(selection.rowId))) return false;
      if (searchQuery) {
        const meta = linkMetaById.get(e.linkId);
        const hay = `${e.title} ${e.rowLabel} ${e.url ?? ""} ${meta?.revision ?? ""} ${e.recordDocumentId ?? ""}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });
  }, [entries, filter, linkMetaById, selection.rowId, searchQuery]);

  const attachmentsList = useMemo(() => {
    return (sheet.attachments ?? [])
      .map((att) => ({
        att,
        cat: attachmentCategory(att.name, att.mime),
        rLabel: rowLabel(sheet.rows, sheet.columns, att.rowId),
      }))
      .filter(({ att, cat, rLabel }) => {
        if (attCategory !== "all" && cat !== attCategory) return false;
        if (searchQuery) {
          const hay = `${att.name} ${rLabel} ${att.caption}`.toLowerCase();
          if (!hay.includes(searchQuery)) return false;
        }
        return true;
      });
  }, [sheet.attachments, sheet.rows, sheet.columns, attCategory, searchQuery]);

  const exportDocumentIndex = async () => {
    const r = await conductor.dispatch("documents.exportIndexCsv", {
      search: docSearch.trim() || undefined,
      category: attCategory === "all" ? "all" : attCategory,
    });
    const res = (r.ok ? r.result : { error: r.error }) as { csv?: string; name?: string; error?: string };
    if (!res.csv) {
      setMessage({ text: res.error ?? "Document index export failed.", error: true });
      return;
    }
    const stem = (sheet.name || "documents").replace(/[^\w-]+/g, "_") || "documents";
    await saveArtifact({
      defaultName: `${stem}-documents-register.csv`,
      data: res.csv,
      mime: "text/csv;charset=utf-8",
      format: ARTIFACT_FORMATS.csv,
      title: "Export documents register CSV",
    });
    setMessage({ text: `Exported ${stem}-documents-register.csv.` });
  };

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

  const handleDraftSubmittalZip = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const importMode = suiteTargetRef.current;
    suiteTargetRef.current = "default";
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < buf.length; i += CHUNK) {
      bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
    }
    const r = await conductor.dispatch("interop.importDraftSubmittalZip", {
      base64: btoa(bin),
      target: importMode === "moodboard" ? "moodboard" : "default",
    });
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      imported?: number;
      projectName?: string;
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    setMessage({
      text: `Imported ${res.imported ?? 0} submittal sheets from “${res.projectName || file.name}”.`,
    });
  };

  const handleRedline5dSovFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const isXlsx = /\.xlsx$/i.test(file.name);
    let params: Record<string, unknown> = { fileName: file.name };
    if (isXlsx) {
      const buf = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      const CHUNK = 0x8000;
      for (let i = 0; i < buf.length; i += CHUNK) {
        bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
      }
      params = { ...params, base64: btoa(bin) };
    } else {
      params = { ...params, payload: await file.text() };
    }
    const r = await conductor.dispatch("interop.importRedline5dSov", params);
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      imported?: number;
      updated?: number;
      sheetName?: string;
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    setMessage({
      text: `Imported ${res.imported ?? 0} new / ${res.updated ?? 0} updated Redline 5D SOV lines into “${res.sheetName ?? "Schedule of Values"}”.`,
    });
  };

  const handleBidDayBoardFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const payload = await file.text();
    const r = await conductor.dispatch("interop.importRedlineBidDayBoard", { payload });
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      divisionCount?: number;
      collisionCount?: number;
      sheetName?: string;
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    setMessage({
      text: `Imported ${res.divisionCount ?? 0} CSI divisions (${res.collisionCount ?? 0} collision alerts) into “${res.sheetName ?? "CSI Bid-Day Board"}”.`,
    });
  };

  const handleQuantityDriftFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const payload = await file.text();
    const r = await conductor.dispatch("interop.importQuantityDriftReport", {
      payload,
      docName: file.name,
    });
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      rowCount?: number;
      driftedCount?: number;
      sheetName?: string;
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    setMessage({
      text: `Imported ${res.rowCount ?? 0} 2D/3D drift rows (${res.driftedCount ?? 0} drifted) into “${res.sheetName ?? "2D vs 3D Drift"}”.`,
    });
  };

  const handleBcf3File = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const importMode = suiteTargetRef.current;
    suiteTargetRef.current = "default";
    const text = await file.text();
    const r = await conductor.dispatch("interop.importBcf3Json", {
      json: text,
      target: importMode === "moodboard" ? "moodboard" : "rows",
    });
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      imported?: number;
      updated?: number;
      project?: string;
      target?: string;
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    const pinnedNote = res.target === "moodboard" ? " (pinned to Design Board)" : "";
    setMessage({
      text: `Imported ${res.imported ?? 0} new / ${res.updated ?? 0} updated BCF 3.0 topics from “${res.project || file.name}”${pinnedNote}.`,
    });
  };

  const handleAmspecFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const json = await file.text();
    const r = await conductor.dispatch("interop.importAmspec", {
      json,
      seedMaterials: true,
      seedDocuments: true,
    });
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      submittalsImported?: number;
      materialsAdded?: number;
      projectName?: string;
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    setMessage({
      text: `Imported ${res.submittalsImported ?? 0} spec submittal(s) and ${res.materialsAdded ?? 0} material(s) from “${res.projectName || file.name}”.`,
    });
  };

  const handleRecordPacketZipFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < buf.length; i += CHUNK) {
      bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
    }
    const r = await conductor.dispatch("interop.importRecordJobPacketZip", {
      base64: btoa(bin),
      fileName: file.name,
      storeAttachments: true,
    });
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      jobLabel?: string;
      imported?: number;
      updated?: number;
      skipped?: { code: string; reason: string }[];
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    const skippedNote = res.skipped && res.skipped.length > 0 ? ` (${res.skipped.length} skipped)` : "";
    setMessage({
      text: `Imported ${res.imported ?? 0} new / ${res.updated ?? 0} updated form(s) from Record job packet “${res.jobLabel || file.name}”${skippedNote}.`,
    });
  };

  const handleRecordBundleFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const payload = await file.text();
    const r = await conductor.dispatch(
      "interop.importRecordBundle",
      {
        payload,
        applyHours: false,
        importDocuments: true,
        importDelays: true,
        importCostSummary: true,
      },
      { consent: "confirm" },
    );
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      projectName?: string;
      hoursUpdatedRows?: number;
      hoursUnmatched?: string[];
      documentsLinked?: number;
      documentsUpdated?: number;
      delaysQueued?: number;
      costCodesMatched?: number;
      costCodesUnmatched?: string[];
      hoursDiffs?: unknown[];
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    const documentsTotal = (res.documentsLinked ?? 0) + (res.documentsUpdated ?? 0);
    setRecordSummary({
      projectName: res.projectName || file.name,
      hoursUpdatedRows: res.hoursUpdatedRows ?? 0,
      hoursDiffsCount: res.hoursDiffs?.length ?? 0,
      hoursUnmatched: res.hoursUnmatched ?? [],
      documentsTotal,
      delaysQueued: res.delaysQueued ?? 0,
      costCodesMatched: res.costCodesMatched ?? 0,
      costCodesUnmatched: res.costCodesUnmatched ?? [],
    });
    setMessage({
      text: `Imported Record bundle “${res.projectName || file.name}”: ${documentsTotal} doc link(s), ${res.delaysQueued ?? 0} delay(s), ${res.costCodesMatched ?? 0} cost code(s), ${res.hoursDiffs?.length ?? 0} hour proposal(s).`,
    });
  };

  const exportRecordMilestones = async () => {
    const r = await conductor.dispatch("interop.exportRecordMilestones", {});
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      filename?: string;
      text?: string;
      milestoneCount?: number;
    };
    if (res.error || !res.text) {
      setMessage({ text: res.error ?? "Record milestone export failed.", error: true });
      return;
    }
    await saveArtifact({
      defaultName: res.filename ?? "record-milestones.json",
      data: new TextEncoder().encode(res.text),
      mime: "application/json",
      format: { label: "Record Milestones JSON (.json)", extensions: ["json"] },
      title: tr("Export Record Milestones"),
    });
    setMessage({ text: `Exported ${res.milestoneCount ?? 0} milestone(s) for Record preview.` });
  };

  const exportSubmittalZip = async () => {
    const r = await conductor.dispatch("interop.exportSubmittalPackageZip", {
      transmittalNo: txNo.trim() || "T-001",
      to: txTo.trim() || undefined,
      purpose: txPurpose,
      remarks: txRemarks.trim() || undefined,
      includeSheetsPdf: true,
      includeTransmittalPdf: true,
    });
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      zipBase64?: string;
      fileName?: string;
      entryCount?: number;
      sheetCount?: number;
    };
    if (res.error || !res.zipBase64) {
      setMessage({ text: res.error ?? "Review ZIP export failed.", error: true });
      return;
    }
    const raw = atob(res.zipBase64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    await saveArtifact({
      defaultName: res.fileName ?? "submittal-package.zip",
      data: bytes,
      mime: "application/zip",
      format: { label: "Submittal Review Package (.zip)", extensions: ["zip"] },
      title: "Export Review / Submittal Package (ZIP)",
    });
    setMessage({
      text: `Exported review ZIP (${res.entryCount ?? 0} files, ${res.sheetCount ?? 0} sheets).`,
    });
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

  const exportSubmittalIndex = async (format: "pdf" | "csv") => {
    const r = await conductor.dispatch("interop.exportSubmittalIndex", { format });
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      filename?: string;
      mime?: string;
      count?: number;
      base64?: string;
      csv?: string;
    };
    if (res.error) {
      setMessage({ text: res.error, error: true });
      return;
    }
    if (format === "csv") {
      const bytes = new TextEncoder().encode(res.csv ?? "");
      await saveArtifact({
        defaultName: res.filename ?? "submittal-index.csv",
        data: bytes,
        mime: res.mime ?? "text/csv",
        format: ARTIFACT_FORMATS.csv,
        title: "Export Submittal Package Index (CSV)",
      });
    } else if (res.base64) {
      const raw = atob(res.base64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      await saveArtifact({
        defaultName: res.filename ?? "submittal-index.pdf",
        data: bytes,
        mime: res.mime ?? "application/pdf",
        format: ARTIFACT_FORMATS.pdf,
        title: "Export Submittal Package Index (PDF)",
      });
    }
    setMessage({ text: `Exported Submittal Package Index (${res.count ?? 0} deliverable${(res.count ?? 0) === 1 ? "" : "s"}).` });
  };

  const refreshRevision = async (cand: RevisionUpdateCandidate) => {
    let mediaDataUrl: string | undefined;
    let mediaMime: string | undefined;
    try {
      const dataUrl = await readWatchedFileDataUrl(cand.latestPath);
      if (dataUrl) {
        if (dataUrl.startsWith("data:image/")) {
          mediaDataUrl = dataUrl;
          mediaMime = /^data:([^;,]+)/.exec(dataUrl)?.[1] || "image/png";
        } else if (/\.pdf$/i.test(cand.latestName)) {
          const { renderPdfFirstPageDataUrl } = await import("../../conductor/milestoneMap");
          const renderedUrl = await renderPdfFirstPageDataUrl(dataUrl);
          if (renderedUrl) {
            mediaDataUrl = renderedUrl;
            mediaMime = "image/png";
          }
        }
      }
    } catch {
      // thumbnail refresh is best-effort; revision metadata still updates
    }
    const r = await conductor.dispatch("interop.refreshDocumentRevision", {
      rowId: cand.rowId,
      ...(cand.linkId ? { linkId: cand.linkId } : {}),
      ...(cand.attachmentId ? { attachmentId: cand.attachmentId } : {}),
      newName: cand.latestName,
      newRevision: cand.latestRev,
      ...(mediaDataUrl ? { mediaDataUrl, mediaMime } : {}),
    });
    const res = (r.ok ? r.result : { error: r.error }) as { error?: string; thumbnailUpdated?: boolean };
    if (res.error) setMessage({ text: res.error, error: true });
    else
      setMessage({
        text: `Refreshed ${cand.currentName} → ${cand.latestRev}${res.thumbnailUpdated ? " (thumbnail updated)" : ""} and logged history.`,
      });
  };

  const exportTransmittal = async () => {
    const r = await conductor.dispatch("interop.exportTransmittalPdf", {
      transmittalNo: txNo.trim() || "T-001",
      to: txTo.trim() || undefined,
      purpose: txPurpose,
      remarks: txRemarks.trim() || undefined,
      size: "11x17 landscape",
      logToSheet: txLogToSheet,
    });
    const res = (r.ok ? r.result : { error: r.error }) as {
      error?: string;
      filename?: string;
      mime?: string;
      base64?: string;
      transmittalNo?: string;
    };
    if (res.error || !res.base64) {
      setMessage({ text: res.error ?? "Transmittal PDF export failed.", error: true });
      return;
    }
    const raw = atob(res.base64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    await saveArtifact({
      defaultName: res.filename ?? "transmittal.pdf",
      data: bytes,
      mime: res.mime ?? "application/pdf",
      format: ARTIFACT_FORMATS.pdf,
      title: "Export Transmittal Cover Sheet (PDF)",
    });
    setTxOpen(false);
    setMessage({ text: `Exported Transmittal ${res.transmittalNo ?? txNo}.` });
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
        Drawings, submittals and URLs bound to tasks{specRef("§10.3")}. Days of cover are evaluated against task start as of {asOf}.
      </p>

      <div style={{ padding: "4px 12px 6px", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        {!adding && (
          <button className="tool" onClick={openAddForm} disabled={sheet.rows.length === 0}>
            + {tr("Add document")}
          </button>
        )}
        <button
          type="button"
          className="tool"
          data-documents-export-csv
          onClick={() => void exportDocumentIndex()}
        >
          {tr("Export CSV…")}
        </button>
        <button
          type="button"
          className="tool"
          data-docs-copy-md
          onClick={async () => {
            const md = formatDocumentsSummaryMarkdown({
              sheetName: sheet.name,
              asOf,
              entries: filtered,
              attachmentsCount: attachmentsList.length,
              linkMetaById,
            });
            try {
              if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
              await navigator.clipboard.writeText(md);
              setMessage({ text: `Copied Markdown summary (${filtered.length} document${filtered.length === 1 ? "" : "s"}).` });
            } catch {
              setMessage({ text: "Could not access system clipboard — try Export CSV instead.", error: true });
            }
          }}
        >
          {tr("Copy summary (MD)")}
        </button>
      </div>

      <div style={{ padding: "0 12px 6px" }}>
        <input
          type="search"
          data-documents-search
          aria-label={tr("Search documents & files")}
          placeholder={tr("Search documents & files…")}
          value={docSearch}
          onChange={(e) => setDocSearch(e.target.value)}
          style={field}
        />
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
            data-testid="import-draft-submittal-zip"
            onClick={() => {
              suiteTargetRef.current = "default";
              draftSubmittalZipInputRef.current?.click();
            }}
          >
            {tr("Import Draft ZIP")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="pin-draft-zip-moodboard"
            onClick={() => {
              suiteTargetRef.current = "moodboard";
              draftSubmittalZipInputRef.current?.click();
            }}
          >
            {tr("Pin Draft ZIP to Board")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="export-submittal-package-zip"
            onClick={() => void exportSubmittalZip()}
          >
            {tr("Export Review ZIP")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="import-amspec"
            onClick={() => amspecInputRef.current?.click()}
          >
            {tr("Import .amspec")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="import-record-bundle"
            onClick={() => recordBundleInputRef.current?.click()}
          >
            {tr("Import Record bundle")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="import-record-job-packet-zip"
            onClick={() => recordPacketZipInputRef.current?.click()}
          >
            {tr("Import Record Job Packet (.zip)…")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="docs-import-redline-5d-sov"
            onClick={() => redline5dSovInputRef.current?.click()}
          >
            {tr("Import Redline 5D SOV…")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="docs-import-bid-day-board"
            onClick={() => bidDayBoardInputRef.current?.click()}
          >
            {tr("Import Bid-Day Board…")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="docs-import-quantity-drift"
            onClick={() => quantityDriftInputRef.current?.click()}
          >
            {tr("Import 2D/3D Drift…")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="import-bcf3-json"
            onClick={() => {
              suiteTargetRef.current = "default";
              bcf3InputRef.current?.click();
            }}
          >
            {tr("Import BCF 3.0…")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="pin-bcf3-moodboard"
            onClick={() => {
              suiteTargetRef.current = "moodboard";
              bcf3InputRef.current?.click();
            }}
          >
            {tr("Pin BCF to Board…")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="preview-record-milestones"
            aria-pressed={showMilestonesPreview}
            onClick={() => setShowMilestonesPreview((v) => !v)}
          >
            {tr("Preview Milestones")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="export-record-milestones"
            onClick={() => void exportRecordMilestones()}
          >
            {tr("Export Record Milestones")}
          </button>
          <button
            type="button"
            className="tool"
            onClick={() => void exportDraftList()}
          >
            {tr("Export Draft .amdpub")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="export-submittal-index-pdf"
            onClick={() => void exportSubmittalIndex("pdf")}
          >
            {tr("Submittal Index (PDF)")}
          </button>
          <button
            type="button"
            className="tool"
            data-testid="export-submittal-index-csv"
            onClick={() => void exportSubmittalIndex("csv")}
          >
            {tr("Submittal Index (CSV)")}
          </button>
          <button
            type="button"
            className="tool"
            data-export-transmittal-pdf
            onClick={() => setTxOpen((v) => !v)}
          >
            {tr("Transmittal PDF…")}
          </button>
        </div>
        {txOpen && (
          <div
            data-transmittal-form
            style={{
              marginTop: 6,
              padding: 8,
              border: "1px solid var(--border)",
              borderRadius: 6,
              background: "var(--bg-app)",
              display: "grid",
              gap: 6,
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 6 }}>
              <label style={lab}>
                {tr("Transmittal #")}
                <input value={txNo} onChange={(e) => setTxNo(e.target.value)} style={field} />
              </label>
              <label style={lab}>
                {tr("To / Recipient")}
                <input value={txTo} placeholder={tr("Client / Architect / Contractor")} onChange={(e) => setTxTo(e.target.value)} style={field} />
              </label>
            </div>
            <label style={lab}>
              {tr("Purpose")}
              <Select
                ariaLabel={tr("Transmittal purpose")}
                value={txPurpose}
                onChange={(v) => setTxPurpose(v as typeof txPurpose)}
                options={[
                  { value: "review", label: tr("For Review & Comment") },
                  { value: "approval", label: tr("For Approval") },
                  { value: "construction", label: tr("For Construction") },
                  { value: "information", label: tr("For Information") },
                  { value: "requested", label: tr("As Requested") },
                ]}
              />
            </label>
            <label style={lab}>
              {tr("Remarks")}
              <input value={txRemarks} placeholder={tr("Optional cover remarks…")} onChange={(e) => setTxRemarks(e.target.value)} style={field} />
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={txLogToSheet}
                onChange={(e) => setTxLogToSheet(e.target.checked)}
              />
              {tr("Log to Transmittal Log sheet")}
            </label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="btn" onClick={() => void exportTransmittal()}>
                {tr("Export Transmittal PDF")}
              </button>
              <a
                className="tool"
                data-documents-transmittal-draft
                href={buildCompanionDeepLinkFromTransmittal({
                  transmittalNo: txNo,
                  projectName: sheet.name,
                  recipient: txTo,
                  app: "draft",
                }).url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: "none", fontSize: 11 }}
              >
                {tr("Open in Draft")}
              </a>
              <a
                className="tool"
                data-documents-transmittal-redline
                href={buildCompanionDeepLinkFromTransmittal({
                  transmittalNo: txNo,
                  projectName: sheet.name,
                  recipient: txTo,
                  app: "redline",
                }).url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: "none", fontSize: 11 }}
              >
                {tr("Open in Redline")}
              </a>
              <button type="button" className="tool" onClick={() => setTxOpen(false)}>
                {tr("Cancel")}
              </button>
            </div>
          </div>
        )}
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
        <input
          ref={draftSubmittalZipInputRef}
          type="file"
          accept=".zip,application/zip"
          hidden
          aria-label="Choose Amalgative Draft submittal ZIP package"
          onChange={(e) => {
            void handleDraftSubmittalZip(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={amspecInputRef}
          type="file"
          accept=".amspec,.json,application/json"
          hidden
          aria-label="Choose .amspec or SpecManifest JSON file"
          onChange={(e) => {
            void handleAmspecFile(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={recordBundleInputRef}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Choose Amalgative Record export bundle JSON file"
          onChange={(e) => {
            void handleRecordBundleFile(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={recordPacketZipInputRef}
          type="file"
          accept=".zip,application/zip"
          hidden
          aria-label="Choose Amalgative Record Job Packet ZIP archive"
          onChange={(e) => {
            void handleRecordPacketZipFile(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={redline5dSovInputRef}
          type="file"
          accept=".json,.csv,.xlsx,application/json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          aria-label="Choose Redline 5D SOV JSON, CSV, or XLSX file"
          onChange={(e) => {
            void handleRedline5dSovFile(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={bidDayBoardInputRef}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Choose Redline CSI Bid-Day Board JSON file"
          onChange={(e) => {
            void handleBidDayBoardFile(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={quantityDriftInputRef}
          type="file"
          accept=".json,.amqty,application/json"
          hidden
          aria-label="Choose 2D/3D quantity drift report JSON file"
          onChange={(e) => {
            void handleQuantityDriftFile(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={bcf3InputRef}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Choose BCF 3.0 JSON file"
          onChange={(e) => {
            void handleBcf3File(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {revisionUpdates.length > 0 && (
        <div
          data-revision-watch
          style={{
            margin: "2px 12px 8px",
            padding: "8px 10px",
            border: "1px solid var(--warn, #e09132)",
            borderRadius: 6,
            background: "rgba(224, 145, 50, 0.08)",
            display: "grid",
            gap: 6,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text)" }}>
              {tr("Folder Revision Watch")} ({revisionUpdates.length})
            </span>
            {revisionUpdates.length > 1 && (
              <button
                type="button"
                className="tool"
                onClick={() => void (async () => {
                  for (const cand of revisionUpdates) await refreshRevision(cand);
                })()}
              >
                {tr("Refresh All")}
              </button>
            )}
          </div>
          {watchedFolderPath && (
            <div style={{ fontSize: 10, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {watchedFolderPath}
            </div>
          )}
          {revisionUpdates.map((cand) => (
            <div
              key={`${cand.kind}:${cand.rowId}:${cand.linkId ?? cand.attachmentId ?? cand.currentName}`}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}
            >
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <strong>{cand.currentName}</strong>: {cand.currentRev} → <strong>{cand.latestRev}</strong>
              </span>
              <button type="button" className="tool" onClick={() => void refreshRevision(cand)}>
                {tr("Refresh Rev")}
              </button>
            </div>
          ))}
        </div>
      )}

      {recordSummary && (
        <div
          data-record-import-summary=""
          style={{
            margin: "2px 12px 8px",
            padding: "8px 10px",
            border: "1px solid var(--border)",
            borderRadius: 6,
            background: "var(--bg-elev)",
            display: "grid",
            gap: 5,
            fontSize: 11,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <strong style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {tr("Record bundle")}: {recordSummary.projectName}
            </strong>
            <button
              type="button"
              className="tool"
              aria-label={tr("Dismiss")}
              style={{ fontSize: 10, padding: "1px 5px" }}
              onClick={() => setRecordSummary(null)}
            >
              ×
            </button>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 10, color: "var(--text-dim)" }}>
            <span>{tr("Hours")}: {recordSummary.hoursUpdatedRows} / {recordSummary.hoursDiffsCount}</span>
            <span>{tr("Documents")}: {recordSummary.documentsTotal}</span>
            <span>{tr("Delays")}: {recordSummary.delaysQueued}</span>
            <span>{tr("Cost codes")}: {recordSummary.costCodesMatched}</span>
          </div>
          {recordSummary.costCodesUnmatched.length > 0 && (
            <div style={{ fontSize: 10, color: "var(--warn, #d97706)" }}>
              {tr("Unmatched cost codes")}: {recordSummary.costCodesUnmatched.join(", ")}
            </div>
          )}
          {recordSummary.hoursUnmatched.length > 0 && (
            <div style={{ fontSize: 10, color: "var(--warn, #d97706)" }}>
              {tr("Unmatched hour rows")}: {recordSummary.hoursUnmatched.join(", ")}
            </div>
          )}
          {recordSummary.delaysQueued > 0 && (
            <button
              type="button"
              className="tool"
              data-record-jump-recovery=""
              onClick={() => openPanel("recovery")}
              style={{ justifySelf: "start", fontSize: 10, padding: "2px 7px" }}
            >
              {tr("Review delays in Recovery")}
            </button>
          )}
        </div>
      )}

      {showMilestonesPreview && (() => {
        const msPayload = buildRecordMilestonesPayload(sheet, derived);
        return (
          <div
            data-record-milestones-preview=""
            style={{
              margin: "2px 12px 8px",
              padding: "8px 10px",
              border: "1px solid var(--border)",
              borderRadius: 6,
              background: "var(--bg-elev)",
              display: "grid",
              gap: 5,
              fontSize: 11,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <strong style={{ fontSize: 11 }}>
                {tr("Preview Milestones")} ({msPayload.milestones.length})
              </strong>
              <button
                type="button"
                className="tool"
                style={{ fontSize: 10, padding: "2px 6px" }}
                onClick={() => void exportRecordMilestones()}
              >
                {tr("Export JSON")}
              </button>
            </div>
            {msPayload.milestones.length === 0 ? (
              <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                {tr("No milestones on this schedule yet.")}
              </div>
            ) : (
              <div style={{ display: "grid", gap: 4, maxHeight: 160, overflowY: "auto" }}>
                {msPayload.milestones.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                      fontSize: 10,
                      borderBottom: "1px solid var(--border)",
                      paddingBottom: 3,
                    }}
                  >
                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {m.name}
                      {m.jobDateKey && (
                        <span
                          style={{
                            marginLeft: 5,
                            fontSize: 9,
                            padding: "0 4px",
                            borderRadius: 999,
                            border: "1px solid var(--border)",
                            color: "var(--accent)",
                          }}
                        >
                          {m.jobDateKey}
                        </span>
                      )}
                    </span>
                    <span style={{ color: "var(--text-dim)", flexShrink: 0 }}>{m.date}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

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
            <button type="button" className="btn" disabled={!title.trim() || !targetRowId} onClick={() => void submitLink()}>
              Save link
            </button>
            <button type="button" className="tool" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div style={{ padding: "2px 12px 6px", display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button type="button" aria-pressed={filter === "all"} style={chipStyle(filter === "all")} onClick={() => setFilter("all")}>
          All ({counts.all})
        </button>
        <button type="button" aria-pressed={filter === "late"} style={chipStyle(filter === "late")} onClick={() => setFilter("late")}>
          Late ({counts.late})
        </button>
        <button type="button" aria-pressed={filter === "atRisk"} style={chipStyle(filter === "atRisk")} onClick={() => setFilter("atRisk")}>
          At risk ({counts.atRisk})
        </button>
        <button type="button" aria-pressed={filter === "unissued"} style={chipStyle(filter === "unissued")} onClick={() => setFilter("unissued")}>
          Unissued ({counts.unissued})
        </button>
        <button type="button" aria-pressed={filter === "selected"} style={chipStyle(filter === "selected")} onClick={() => setFilter("selected")}>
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
        const companion = companionAppFor({
          name: e.title,
          url: e.url,
          recordDocumentId: e.recordDocumentId,
        });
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
                <button type="button" className="tool" onClick={() => void markIssued(e.rowId, e.linkId)}>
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
              <button type="button" className="tool" onClick={() => select(e.rowId as RowId, firstVisibleColId)}>
                Select row
              </button>
              <button
                type="button"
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

      <div
        data-documents-attachments-section
        style={{
          margin: "10px 12px 12px",
          paddingTop: 8,
          borderTop: "1px solid var(--border)",
          display: "grid",
          gap: 6,
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text)" }}>
          {tr("Attachments register")} ({(sheet.attachments ?? []).length})
        </div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {(
            [
              ["all", tr("All")],
              ["image", tr("Images")],
              ["pdf", tr("PDFs")],
              ["drawing", tr("Drawings")],
              ["doc", tr("Docs")],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-documents-att-type={id}
              aria-pressed={attCategory === id}
              style={chipStyle(attCategory === id)}
              onClick={() => setAttCategory(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {attachmentsList.length === 0 ? (
          <p style={{ ...note, padding: 0 }}>
            {(sheet.attachments ?? []).length === 0
              ? tr("No row attachments on this sheet yet.")
              : tr("No attachments match the active filter.")}
          </p>
        ) : (
          attachmentsList.map(({ att, cat, rLabel }) => {
            const revBadge = parseDrawingRevisionBadge(att.name);
            return (
            <div
              key={att.id}
              style={{
                padding: "6px 8px",
                border: "1px solid var(--border)",
                borderRadius: 6,
                background: "var(--bg-elev)",
                display: "grid",
                gap: 4,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <strong style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 11 }}>
                  {att.name}
                </strong>
                {(revBadge.sheetNo || revBadge.rev) && (
                  <span
                    data-doc-rev-badge={att.id}
                    style={{
                      fontSize: 9,
                      padding: "1px 5px",
                      borderRadius: 999,
                      border: "1px solid var(--border)",
                      color: "var(--accent)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {[revBadge.sheetNo, revBadge.rev].filter(Boolean).join(" · ")}
                  </span>
                )}
                <span style={{ fontSize: 10, color: "var(--text-dim)", textTransform: "uppercase" }}>
                  {cat} · {formatAttachmentBytes(att.bytes)}
                </span>
              </div>
              <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                Row: {rLabel}
              </div>
              <div>
                <button
                  type="button"
                  className="tool"
                  onClick={() => select(att.rowId as RowId, firstVisibleColId)}
                >
                  {tr("Select row")}
                </button>
              </div>
            </div>
            );
          })
        )}
      </div>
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
