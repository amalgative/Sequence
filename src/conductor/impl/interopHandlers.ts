import { store } from "./handlerHelpers";
import { findSystemColumn, newId, type ColumnId, type ColumnType, type RowId, type Sheet, type SheetSummaryFieldType } from "../../model";
import { createColumn, createPlainSheet } from "../../model/factory";
import { formatCell } from "../../model/coerce";
import { isMultiSelectDropdown, valuesFor } from "../../model/dropdownValues";
import {
  ChangeFragnetPayloadSchema,
  DocumentLinkSchema,
  RecordApprovedHoursPayloadSchema,
  SequenceExportBundleSchema,
} from "../../model/interop";
import {
  buildDraftDeepLink,
  buildDraftPublishList,
  buildRedlineDeepLink,
  buildSubmittalPackageIndex,
  normalizeMarkupStatusToLane,
  parseBcf3JsonInput,
  parseDraftPublishList,
  parseDrawingRevisionBadge,
  parseRedlineMarkupsInput,
  parseRedlineTakeoffInput,
  submittalPackageIndexToCsv,
} from "../../model/suiteInterop";
import { evaluateSheet, formulaError, formulaValue, summaryFormulaError, summaryFormulaValue } from "../../engine/formula/evaluate";
import { formulaSource, isFormula, parse as parseFormula } from "../../engine/formula/parse";
import { showBoard } from "../../model/viewSurfaces";
import { useBoardViewStore } from "../../state/boardViewStore";
import {
  auditInteropLinks,
  buildPayAppWorkbookRecordHandoff,
  buildRecordMilestonesPayload,
  buildRecordSovHandoff,
  computeDaysOfCover,
  findPayAppSheetInWorkbook,
  exportRecordedTimesheetCsv,
  planRecordTimeFeed,
  resolveRecordApprovedHours,
} from "../../engine/interopBridge";
import { formatAttachmentBytes, isImageAttachment } from "../../model/attachment";
import { rowLabel } from "../../model/rowLabel";
import { findSovColumns, isSovSheet } from "../../engine/scheduleOfValues";
import { useCostCodeStore } from "../../state/costCodeStore";

function formatSheetBadgeTag(fileName: string): string | null {
  const badge = parseDrawingRevisionBadge(fileName);
  if (badge.sheetNo && badge.rev) return `${badge.sheetNo} · ${badge.rev}`;
  return badge.sheetNo ?? badge.rev ?? null;
}
function docCsvCell(v: string): string {
  const s = String(v ?? "");
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[,"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function classifyFileKind(name: string, mime = ""): "image" | "pdf" | "drawing" | "doc" {
  if (isImageAttachment({ name, mime })) return "image";
  if (/\.pdf$/i.test(name) || mime.toLowerCase().includes("pdf")) return "pdf";
  if (/\.(amdr|dxf|dwg|amdpub|step|stp|igs|iges|rvt)$/i.test(name)) return "drawing";
  return "doc";
}
const todayDate = () => new Date().toISOString().slice(0, 10);
function ensureSheetColumn(
  name: string,
  type: "text" | "number" | "dropdown" | "currency",
  extra?: Parameters<ReturnType<typeof store>["addColumn"]>[3],
): ColumnId | null {
  const st = store();
  const lower = name.trim().toLowerCase();
  const found = st.sheet.columns.find((c) => c.name.trim().toLowerCase() === lower);
  if (found) return found.id;
  return st.addColumn(name, type, null, extra);
}

import type * as _AT from "../actions/interopActions";

export const h_interop_setTimeFeedMode: (args: _AT.P_interop_setTimeFeedMode) => unknown = ({ mode }) => {
    store().setRecordTimeFeedMode(mode);
    return { mode };
  };
export const h_interop_exportRecordTimeCsv = () => {
    const { sheet } = store();
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    const { csv, rowCount } = exportRecordedTimesheetCsv(sheet);
    return { filename: `${stem}-timesheet.csv`, csv, rows: rowCount };
  };
export const h_interop_importRecordTime: (args: _AT.P_interop_importRecordTime) => unknown = ({ payload, apply }) => {
    let raw: unknown;
    try {
      raw = JSON.parse(payload);
    } catch {
      return { error: "That approved-hours payload is not valid JSON." };
    }
    const parsed = RecordApprovedHoursPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        error: `Invalid approved-hours payload: ${parsed.error.issues[0]?.path.join(".") || "root"} — ${parsed.error.issues[0]?.message}`,
      };
    }

    const s = store();
    const sheet = s.sheet;
    const mode = sheet.recordTimeFeedMode ?? "suggest";
    const plan = planRecordTimeFeed(sheet, parsed.data, mode);

    if (mode === "off") {
      return {
        mode,
        applied: false,
        diffs: [],
        skipped: plan.skipped,
        totalApprovedHours: plan.totalApprovedHours,
      };
    }

    const shouldApply = mode === "automatic" || apply === true;
    if (!shouldApply || plan.diffs.length === 0) {
      return {
        mode,
        applied: false,
        diffs: plan.diffs,
        skipped: plan.skipped,
        totalApprovedHours: plan.totalApprovedHours,
      };
    }

    const pctUnitsCol = findSystemColumn(sheet.columns, "percentCompleteUnits");
    const remDurCol = findSystemColumn(sheet.columns, "remainingDuration");
    const writes: { rowId: RowId; columnId: ColumnId; value: number | string }[] = [];
    for (const d of plan.diffs) {
      if (pctUnitsCol) {
        writes.push({ rowId: d.rowId as RowId, columnId: pctUnitsCol.id, value: d.proposedUnitsFraction });
      }
      if (remDurCol && d.proposedRemainingDuration !== null) {
        writes.push({ rowId: d.rowId as RowId, columnId: remDurCol.id, value: d.proposedRemainingDuration });
      }
    }
    if (writes.length > 0) s.setCells(writes);

    return {
      mode,
      applied: true,
      updatedRows: plan.diffs.length,
      diffs: plan.diffs,
      skipped: plan.skipped,
      totalApprovedHours: plan.totalApprovedHours,
    };
  };
export const h_interop_importChangeFragnet: (args: _AT.P_interop_importChangeFragnet) => unknown = ({ payload, at }) => {
    let raw: unknown;
    try {
      raw = JSON.parse(payload);
    } catch {
      return { error: "That change fragnet payload is not valid JSON." };
    }
    const parsed = ChangeFragnetPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        error: `Invalid change fragnet payload: ${parsed.error.issues[0]?.path.join(".") || "root"} — ${parsed.error.issues[0]?.message}`,
      };
    }
    const data = parsed.data;
    const s = store();
    if (!s.sheet.rows.some((r) => r.id === data.attachToRowId)) {
      return { error: `No row ${data.attachToRowId} on the active sheet to attach the fragnet.` };
    }

    const stamp = at ?? new Date().toISOString();
    const fragnetId = newId("fragnet");
    const scenarioName = data.scenarioName?.trim() || `${data.changeId} — ${data.changeTitle}`;
    let impactRecord: ReturnType<typeof s.insertFragnet> = null;
    s.runAsOneStep(() => {
      s.saveFragnet({
        id: fragnetId,
        name: data.fragnet.name,
        note: data.fragnet.note || `${data.changeId}: ${data.changeTitle}`,
        rows: data.fragnet.rows,
      });
      const scenario = s.forkScenario(scenarioName, stamp);
      impactRecord = s.insertFragnet(
        fragnetId,
        scenario.id,
        data.attachToRowId,
        `${data.changeId} impact`,
        stamp,
      );
    });

    if (!impactRecord) {
      return { error: "Could not compute scenario impact for the imported fragnet." };
    }
    return {
      changeId: data.changeId,
      changeTitle: data.changeTitle,
      status: data.status,
      scenarioName,
      impact: impactRecord,
    };
  };
export const h_interop_exportSovHandoff: (args: _AT.P_interop_exportSovHandoff) => unknown = ({ sheetId, applicationId, status }) => {
    const { sheet, sheets } = store();
    const target = sheetId
      ? sheets.find((s) => s.id === sheetId)
      : isSovSheet(sheet)
        ? sheet
        : sheets.find(isSovSheet);
    if (target && isSovSheet(target)) {
      const baseCurrency = target.cost?.baseCurrency ?? sheet.cost?.baseCurrency ?? "USD";
      const asOf = target.schedule.dataDate ?? sheet.schedule.dataDate ?? todayDate();
      const handoff = buildRecordSovHandoff(
        target,
        sheets,
        useCostCodeStore.getState().codes,
        baseCurrency,
        target.cost.exchangeRates ?? [],
        asOf,
        applicationId,
      );
      if ("error" in handoff) return handoff;
      return {
        sheetId: target.id,
        sheetName: target.name,
        applicationNumber: handoff.applicationNumber,
        period: handoff.period,
        status: handoff.status,
        sourceKind: "sov" as const,
        lineCount: handoff.lines.length,
        filename: `${target.name || "sov"}-app-${handoff.applicationNumber}-record-sov.json`,
        text: JSON.stringify(handoff, null, 2),
      };
    }

    const payAppSheet = findPayAppSheetInWorkbook(sheets, sheet, sheetId);
    if (!payAppSheet) {
      return { error: "No Schedule of Values or AIA G703 Continuation sheet found in this project." };
    }
    const handoff = buildPayAppWorkbookRecordHandoff(sheets, sheet, {
      sheetId: payAppSheet.id,
      status,
      asOf: todayDate(),
    });
    if ("error" in handoff) return handoff;
    return {
      sheetId: payAppSheet.id,
      sheetName: payAppSheet.name,
      applicationNumber: handoff.applicationNumber,
      period: handoff.period,
      status: handoff.status,
      sourceKind: "payApp5d" as const,
      lineCount: handoff.lines.length,
      filename: `${(handoff.projectName || "pay-app").replace(/[^a-z0-9._-]+/gi, "-")}-app-${handoff.applicationNumber}-record-sov.json`,
      text: JSON.stringify(handoff, null, 2),
    };
  };
export const h_interop_linkDocument: (args: _AT.P_interop_linkDocument) => unknown = ({ rowId, title, url, recordDocumentId, issuedDate, requiredByDate, revision }) => {
    const s = store();
    if (!s.sheet.rows.some((r) => r.id === rowId)) {
      return { error: `No row ${rowId} on this sheet.` };
    }
    const link = DocumentLinkSchema.parse({
      id: `doc_${newId("media")}`,
      title,
      url: url ?? "",
      ...(recordDocumentId ? { recordDocumentId } : {}),
      ...(requiredByDate ? { requiredByDate } : {}),
      issuedDate: issuedDate ?? null,
      revision: revision ?? "",
    });
    s.addDocumentLink(rowId as RowId, link);
    const asOf = store().sheet.schedule.dataDate ?? todayDate();
    const cover = computeDaysOfCover(store().sheet, store().derived, asOf).find((c) => c.linkId === link.id);
    return { rowId, link, daysOfCover: cover ?? null };
  };
export const h_interop_checkLinks: (args: _AT.P_interop_checkLinks) => unknown = ({ today }) => {
    const { sheet, derived } = store();
    return auditInteropLinks(sheet, derived, today ?? todayDate());
  };
export const h_interop_updateDocumentLink: (args: _AT.P_interop_updateDocumentLink) => unknown = ({ rowId, linkId, ...patch }) => {
    const s = store();
    if (!s.sheet.rows.some((r) => r.id === rowId)) {
      return { error: `No row ${rowId} on this sheet.` };
    }
    const existing = (s.sheet.documentLinks?.[rowId] ?? []).find((l) => l.id === linkId);
    if (!existing) {
      return { error: `No document link ${linkId} on row ${rowId}.` };
    }
    const cleaned = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    s.updateDocumentLink(rowId as RowId, linkId, cleaned);
    const next = store();
    const updated = (next.sheet.documentLinks?.[rowId] ?? []).find((l) => l.id === linkId) ?? existing;
    const asOf = next.sheet.schedule.dataDate ?? todayDate();
    const cover = computeDaysOfCover(next.sheet, next.derived, asOf).find((c) => c.linkId === linkId);
    return { rowId, linkId, link: updated, daysOfCover: cover ?? null };
  };
export const h_interop_unlinkDocument: (args: _AT.P_interop_unlinkDocument) => unknown = ({ rowId, linkId }) => {
    const s = store();
    if (!s.sheet.rows.some((r) => r.id === rowId)) {
      return { error: `No row ${rowId} on this sheet.` };
    }
    const existing = (s.sheet.documentLinks?.[rowId] ?? []).find((l) => l.id === linkId);
    if (!existing) {
      return { error: `No document link ${linkId} on row ${rowId}.` };
    }
    s.removeDocumentLink(rowId as RowId, linkId);
    return { rowId, removed: linkId, title: existing.title };
  };
export const h_interop_importRedlineMarkups: (args: _AT.P_interop_importRedlineMarkups) => unknown = ({ payload, sourceDoc, target, sheetName }) => {
    const parsed = parseRedlineMarkupsInput(payload, sourceDoc);
    if (!parsed.ok) return { error: parsed.error };

    const s = store();
    if (target === "newKanbanSheet") {
      s.addKanbanSheet(sheetName?.trim() || "Redline Punch List", true);
      const afterCreate = store();
      if (afterCreate.sheet.rows.length > 0) {
        afterCreate.deleteRows(afterCreate.sheet.rows.map((r) => r.id));
      }
    }

    let imported = 0;
    const pinnedMarkups: { rowId: string; lane: ReturnType<typeof normalizeMarkupStatusToLane> }[] = [];
    store().runAsOneStep(() => {
      let st = store();
      const titleCol = st.sheet.columns[0]?.id ?? null;
      const statusCol =
        st.sheet.columns.find((c) => c.type === "dropdown" && !isMultiSelectDropdown(c) && !c.system)?.id ??
        ensureSheetColumn("Status", "dropdown", {
          values: ["To Do", "In Progress", "Review", "Done"],
          colors: { "To Do": "#475569", "In Progress": "#2563eb", Review: "#d97706", Done: "#16a34a" },
        });
      const tagsCol =
        st.sheet.columns.find((c) => c.type === "dropdown" && isMultiSelectDropdown(c))?.id ??
        ensureSheetColumn("Tags", "dropdown", { multiSelect: true });
      const authorCol = ensureSheetColumn("Author", "text");
      const pageCol = ensureSheetColumn("Page", "text");
      const notesCol =
        st.sheet.columns.find((c) => /^(notes|comments)$/i.test(c.name.trim()))?.id ??
        ensureSheetColumn("Notes", "text");

      // Add any custom markup statuses/tags to dropdown options
      st = store();
      if (statusCol) {
        const colObj = st.sheet.columns.find((c) => c.id === statusCol);
        if (colObj) {
          const existingVals = valuesFor(colObj);
          const extraStatuses = parsed.items
            .map((m) => m.status)
            .filter((v) => v && !existingVals.includes(v));
          if (extraStatuses.length > 0) {
            st.setColumnValues(statusCol, [...existingVals, ...new Set(extraStatuses)]);
          }
        }
      }
      if (tagsCol) {
        const colObj = st.sheet.columns.find((c) => c.id === tagsCol);
        if (colObj) {
          const existingTags = valuesFor(colObj);
          const extraTags = parsed.items
            .map((m) => m.type)
            .filter((v) => v && !existingTags.includes(v));
          if (extraTags.length > 0) {
            st.setColumnValues(tagsCol, [...existingTags, ...new Set(extraTags)]);
          }
        }
      }

      let lastRowId: RowId | undefined = store().sheet.rows[store().sheet.rows.length - 1]?.id;
      const docBadge = parsed.sourceDoc ? parseDrawingRevisionBadge(parsed.sourceDoc) : null;
      const docTag = parsed.sourceDoc ? formatSheetBadgeTag(parsed.sourceDoc) : null;
      let sheetTags = 0;
      for (const item of parsed.items) {
        const rowId = store().addRow(lastRowId, "below");
        lastRowId = rowId;
        const writes: { rowId: RowId; columnId: ColumnId; value: string }[] = [];
        if (titleCol) writes.push({ rowId, columnId: titleCol, value: item.subject || item.type || "Markup" });
        if (statusCol && item.status) writes.push({ rowId, columnId: statusCol, value: item.status });
        if (tagsCol && item.type) writes.push({ rowId, columnId: tagsCol, value: item.type });
        if (authorCol && item.author) writes.push({ rowId, columnId: authorCol, value: item.author });
        if (pageCol && item.page !== null) writes.push({ rowId, columnId: pageCol, value: String(item.page) });
        const itemTag = docTag ?? formatSheetBadgeTag(item.subject || "");
        if (itemTag) sheetTags++;
        const noteParts = [itemTag, item.comments].filter(Boolean);
        const noteText =
          itemTag && item.comments && item.comments.toUpperCase().includes(itemTag.toUpperCase())
            ? item.comments
            : noteParts.join(" — ");
        if (notesCol && noteText) writes.push({ rowId, columnId: notesCol, value: noteText });
        if (writes.length > 0) store().setCells(writes);

        const doc = parsed.sourceDoc;
        if (doc) {
          const revLabel = item.page !== null ? `p.${item.page}` : (docBadge?.rev ?? "");
          const link = DocumentLinkSchema.parse({
            id: `doc_${newId("media")}`,
            title: doc,
            url: /^https?:/i.test(doc) ? doc : "",
            revision: revLabel,
            issuedDate: null,
          });
          store().addDocumentLink(rowId, link);
        }
        pinnedMarkups.push({ rowId: String(rowId), lane: normalizeMarkupStatusToLane(item.status) });
        imported++;
      }

      if (target === "moodboard" && pinnedMarkups.length > 0) {
        const LANES: ReadonlyArray<{ lane: ReturnType<typeof normalizeMarkupStatusToLane>; color: string }> = [
          { lane: "To Do", color: "#64748b" },
          { lane: "In Progress", color: "#2563eb" },
          { lane: "Review", color: "#d97706" },
          { lane: "Done", color: "#16a34a" },
        ];
        const byLane = new Map<string, string[]>();
        for (const m of pinnedMarkups) {
          const arr = byLane.get(m.lane) ?? [];
          arr.push(m.rowId);
          byLane.set(m.lane, arr);
        }
        store().setMoodboardLayout((prev) => {
          const nextCards = { ...prev.cards };
          const nextFrames = [...prev.frames];
          const baseZ = Object.keys(nextCards).length + 1;
          let zCursor = baseZ;
          let colIdx = 0;
          for (const { lane, color } of LANES) {
            const ids = byLane.get(lane);
            if (!ids || ids.length === 0) continue;
            const fx = 40 + colIdx * 288;
            const fy = 40;
            const fh = Math.max(280, 64 + ids.length * 196);
            nextFrames.push({
              id: newId("mbFrame"),
              title: `${lane} (${ids.length})`,
              x: fx,
              y: fy,
              w: 264,
              h: fh,
              color,
            });
            ids.forEach((id, idx) => {
              nextCards[id] = {
                x: fx + 18,
                y: fy + 44 + idx * 190,
                w: 228,
                h: 172,
                z: zCursor++,
                frame: lane === "Done" ? "card" : "sticky",
              };
            });
            colIdx++;
          }
          return { ...prev, frames: nextFrames, cards: nextCards };
        });
      }
      if (sheetTags > 0) pinnedMarkups.push({ rowId: `__tags:${sheetTags}`, lane: "To Do" });
    });

    const sheetTagsCount = (() => {
      const marker = pinnedMarkups.find((m) => m.rowId.startsWith("__tags:"));
      return marker ? Number(marker.rowId.slice(7)) : 0;
    })();

    if (target === "moodboard") {
      useBoardViewStore.getState().setMode("moodboard");
      showBoard();
    }

    const finalSheet = store().sheet;
    return {
      sheetId: finalSheet.id,
      sheetName: finalSheet.name,
      imported,
      target,
      sheetTags: sheetTagsCount,
      format: parsed.format,
    };
  };
export const h_interop_importRedlineTakeoff: (args: _AT.P_interop_importRedlineTakeoff) => unknown = ({ payload, sheetName, target }) => {
    const parsed = parseRedlineTakeoffInput(payload);
    if (!parsed.ok) return { error: parsed.error };

    const distinctSpaces = [...new Set(parsed.items.map((i) => i.space).filter(Boolean))];
    let imported = 0;
    let sheetTags = 0;
    const pinnedRowIds: string[] = [];

    store().runAsOneStep(() => {
      const st = store();
      const titleCol = st.sheet.columns[0]?.id ?? null;
      const qtyCol = ensureSheetColumn("Quantity", "number");
      const unitCol = ensureSheetColumn("Unit", "text");
      const metricCol = ensureSheetColumn("Metric", "text");
      const spaceCol = ensureSheetColumn("Space", "text");
      const notesCol =
        st.sheet.columns.find((c) => /^(notes|comments|document)$/i.test(c.name.trim()))?.id ??
        ensureSheetColumn("Notes", "text");

      const topRef = () => {
        const rows = store().sheet.rows;
        for (let i = rows.length - 1; i >= 0; i--) {
          if (rows[i]!.parentId === null) return rows[i]!.id;
        }
        return undefined;
      };

      const writeTakeoffRow = (rowId: RowId, item: (typeof parsed.items)[number]) => {
        const writes: { rowId: RowId; columnId: ColumnId; value: string | number }[] = [];
        const docBadge = item.document ? formatSheetBadgeTag(item.document) : null;
        if (docBadge) sheetTags++;
        if (titleCol) writes.push({ rowId, columnId: titleCol, value: item.subject });
        if (qtyCol) writes.push({ rowId, columnId: qtyCol, value: item.value });
        if (unitCol && item.unit) writes.push({ rowId, columnId: unitCol, value: item.unit });
        if (metricCol && item.metric) writes.push({ rowId, columnId: metricCol, value: item.metric });
        if (spaceCol && item.space) writes.push({ rowId, columnId: spaceCol, value: item.space });
        const docText =
          docBadge && item.document && !item.document.toUpperCase().includes(docBadge.toUpperCase())
            ? `${docBadge} · ${item.document}`
            : item.document || docBadge || "";
        if (notesCol && docText) writes.push({ rowId, columnId: notesCol, value: docText });
        if (writes.length > 0) store().setCells(writes);
        pinnedRowIds.push(String(rowId));
        imported++;
      };

      if (distinctSpaces.length > 1) {
        const grouped = new Map<string, typeof parsed.items>();
        for (const item of parsed.items) {
          const key = item.space || sheetName?.trim() || "General";
          const bucket = grouped.get(key) ?? [];
          bucket.push(item);
          grouped.set(key, bucket);
        }
        for (const [spaceLabel, items] of grouped) {
          const parentId = store().addRow(topRef(), "below");
          if (titleCol) store().setCells([{ rowId: parentId, columnId: titleCol, value: spaceLabel }]);
          let prevChild: RowId | null = null;
          for (const item of items) {
            const childId = store().addRow(prevChild ?? parentId, "below");
            if (!prevChild) store().indent(childId);
            prevChild = childId;
            writeTakeoffRow(childId, item);
          }
        }
      } else {
        let lastRowId: RowId | undefined = store().sheet.rows[store().sheet.rows.length - 1]?.id;
        for (const item of parsed.items) {
          const rowId = store().addRow(lastRowId, "below");
          lastRowId = rowId;
          writeTakeoffRow(rowId, item);
        }
      }

      if (target === "moodboard" && pinnedRowIds.length > 0) {
        store().setMoodboardLayout((prev) => {
          const cols = Math.min(3, Math.max(1, pinnedRowIds.length));
          const rowsCount = Math.ceil(pinnedRowIds.length / cols);
          const fx = 40;
          const fy = 40 + prev.frames.length * 44;
          const fw = Math.max(320, cols * 260 + 36);
          const fh = Math.max(260, rowsCount * 204 + 60);
          const nextFrames = [
            ...prev.frames,
            {
              id: newId("mbFrame"),
              title: sheetName?.trim() || "Redline Takeoff",
              x: fx,
              y: fy,
              w: fw,
              h: fh,
              color: "#0ea5e9",
            },
          ];
          const nextCards = { ...prev.cards };
          const baseZ = Object.keys(nextCards).length + 1;
          pinnedRowIds.forEach((id, idx) => {
            const col = idx % cols;
            const r = Math.floor(idx / cols);
            nextCards[id] = {
              x: fx + 18 + col * 260,
              y: fy + 44 + r * 200,
              w: 240,
              h: 180,
              z: baseZ + idx,
              frame: "blueprint",
            };
          });
          return { ...prev, frames: nextFrames, cards: nextCards };
        });
      }
    });

    if (target === "moodboard") {
      useBoardViewStore.getState().setMode("moodboard");
      showBoard();
    }

    return {
      imported,
      spaces: distinctSpaces.length,
      format: parsed.format,
      target,
      sheetTags,
    };
  };
export const h_interop_importDraftPublishList: (args: _AT.P_interop_importDraftPublishList) => unknown = ({ payload, target, sheetName, refreshExisting }) => {
    const parsed = parseDraftPublishList(payload);
    if (!parsed.ok) return { error: parsed.error };
    const enabled = parsed.data.entries.filter((e) => e.enabled !== false);
    if (enabled.length === 0) return { error: "No enabled drawing sheets found in this .amdpub publish list." };

    const s = store();
    if (target === "newSheet") {
      s.addKanbanSheet(sheetName?.trim() || parsed.data.name || "Drawing Deliverables", true);
      const afterCreate = store();
      if (afterCreate.sheet.rows.length > 0) {
        afterCreate.deleteRows(afterCreate.sheet.rows.map((r) => r.id));
      }
    }

    let imported = 0;
    let updated = 0;
    let created = 0;
    let sheetTags = 0;
    const pinnedSheetIds: string[] = [];
    store().runAsOneStep(() => {
      const st = store();
      const titleCol = st.sheet.columns[0]?.id ?? null;
      const numCol = ensureSheetColumn("Sheet Number", "text");
      const fileCol = ensureSheetColumn("Drawing File", "text");
      let lastRowId: RowId | undefined = store().sheet.rows[store().sheet.rows.length - 1]?.id;

      for (const entry of enabled) {
        const drawingVal = entry.drawing.trim();
        const badgeFromFile = parseDrawingRevisionBadge(drawingVal);
        const badgeFromTitle = parseDrawingRevisionBadge(entry.sheet);
        const detectedSheet = badgeFromFile.sheetNo ?? badgeFromTitle.sheetNo;
        const detectedRev = badgeFromFile.rev ?? badgeFromTitle.rev;
        const sheetNumVal = (entry.sheetId || detectedSheet || entry.sheet || "").trim();
        if (detectedSheet || detectedRev) sheetTags++;

        const existingRow =
          target === "active" && refreshExisting
            ? store().sheet.rows.find((r) => {
                const curNum = numCol ? String(r.cells[numCol] ?? "").trim().toLowerCase() : "";
                const curFile = fileCol ? String(r.cells[fileCol] ?? "").trim().toLowerCase() : "";
                return (
                  (sheetNumVal && curNum === sheetNumVal.toLowerCase()) ||
                  (drawingVal && curFile === drawingVal.toLowerCase())
                );
              })
            : undefined;

        const rowId: RowId = existingRow ? existingRow.id : store().addRow(lastRowId, "below");
        if (!existingRow) {
          lastRowId = rowId;
          created++;
        } else {
          updated++;
        }

        const writes: { rowId: RowId; columnId: ColumnId; value: string }[] = [];
        if (titleCol) writes.push({ rowId, columnId: titleCol, value: entry.sheet });
        if (numCol && sheetNumVal) {
          writes.push({ rowId, columnId: numCol, value: sheetNumVal });
        }
        if (fileCol) writes.push({ rowId, columnId: fileCol, value: entry.drawing });
        if (writes.length > 0) store().setCells(writes);

        const existingLinks = store().sheet.documentLinks?.[rowId] ?? [];
        const hasSameLink = existingLinks.some((d) => d.url.trim() === entry.drawing.trim());
        if (!hasSameLink) {
          const revString = [entry.sheetId || detectedSheet || "", detectedRev || ""].filter(Boolean).join(" · ");
          const link = DocumentLinkSchema.parse({
            id: `doc_${newId("media")}`,
            title: entry.sheet,
            url: entry.drawing,
            revision: revString,
            issuedDate: null,
          });
          store().addDocumentLink(rowId, link);
        }
        pinnedSheetIds.push(String(rowId));
        imported++;
      }

      if (target === "moodboard" && pinnedSheetIds.length > 0) {
        store().setMoodboardLayout((prev) => {
          const cols = Math.min(3, Math.max(1, pinnedSheetIds.length));
          const rowsCount = Math.ceil(pinnedSheetIds.length / cols);
          const fx = 40;
          const fy = 40 + prev.frames.length * 44;
          const fw = Math.max(320, cols * 260 + 36);
          const fh = Math.max(260, rowsCount * 204 + 60);
          const nextFrames = [
            ...prev.frames,
            {
              id: newId("mbFrame"),
              title: parsed.data.name || "Drawing Set",
              x: fx,
              y: fy,
              w: fw,
              h: fh,
              color: "#2563eb",
            },
          ];
          const nextCards = { ...prev.cards };
          const baseZ = Object.keys(nextCards).length + 1;
          pinnedSheetIds.forEach((id, idx) => {
            const col = idx % cols;
            const r = Math.floor(idx / cols);
            nextCards[id] = {
              x: fx + 18 + col * 260,
              y: fy + 44 + r * 200,
              w: 240,
              h: 180,
              z: baseZ + idx,
              frame: "blueprint",
            };
          });
          return { ...prev, frames: nextFrames, cards: nextCards };
        });
      }
    });

    if (target === "moodboard") {
      useBoardViewStore.getState().setMode("moodboard");
      showBoard();
    }

    const finalSheet = store().sheet;
    return {
      imported,
      updated,
      created,
      sheetTags,
      listName: parsed.data.name,
      sheetId: finalSheet.id,
      target,
    };
  };
export const h_interop_importDraftSubmittalZip: (args: _AT.P_interop_importDraftSubmittalZip) => unknown = async ({ base64, target }) => {
    let bytes: Uint8Array;
    try {
      const bin = atob(base64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch {
      return { error: "Could not decode Draft submittal ZIP archive." };
    }
    let pkg;
    try {
      const { parseDraftSubmittalZip } = await import("../../io/import/draftSubmittalZip");
      pkg = await parseDraftSubmittalZip(bytes);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
    const items =
      pkg.sheets.length > 0
        ? pkg.sheets.map((sh) => {
            const logMatch = pkg.submittalLog.find(
              (l) => l.id && l.id.toLowerCase() === sh.number.toLowerCase(),
            );
            return {
              sheetNo: sh.number || sh.name,
              title: sh.name || sh.number,
              revision: logMatch?.revision || "",
              issuedDate: /^\d{4}-\d{2}-\d{2}$/.test(logMatch?.date ?? "") ? logMatch!.date : null,
            };
          })
        : pkg.submittalLog.map((l) => ({
            sheetNo: l.id || l.title,
            title: l.title || l.id,
            revision: l.revision || "",
            issuedDate: /^\d{4}-\d{2}-\d{2}$/.test(l.date) ? l.date : null,
          }));
    if (items.length === 0) {
      return { error: "This Draft submittal package contains no sheets or submittal log entries." };
    }

    const pinnedIds: string[] = [];
    let imported = 0;
    store().runAsOneStep(() => {
      const st = store();
      const titleCol = st.sheet.columns[0]?.id ?? null;
      const numCol = ensureSheetColumn("Sheet Number", "text");
      const revCol = ensureSheetColumn("Revision", "text");
      let lastRowId: RowId | undefined = store().sheet.rows[store().sheet.rows.length - 1]?.id;

      for (const item of items) {
        const existingRow = store().sheet.rows.find((r) => {
          const curNum = numCol ? String(r.cells[numCol] ?? "").trim().toLowerCase() : "";
          return Boolean(item.sheetNo) && curNum === item.sheetNo.toLowerCase();
        });
        const rowId: RowId = existingRow ? existingRow.id : store().addRow(lastRowId, "below");
        if (!existingRow) lastRowId = rowId;

        const writes: { rowId: RowId; columnId: ColumnId; value: string }[] = [];
        if (titleCol) writes.push({ rowId, columnId: titleCol, value: `${item.sheetNo} ${item.title}`.trim() });
        if (numCol && item.sheetNo) writes.push({ rowId, columnId: numCol, value: item.sheetNo });
        if (revCol && item.revision) writes.push({ rowId, columnId: revCol, value: item.revision });
        if (writes.length > 0) store().setCells(writes);

        const existingLinks = store().sheet.documentLinks?.[rowId] ?? [];
        const hasLink = existingLinks.some((d) => d.title.trim().toLowerCase() === item.title.trim().toLowerCase());
        if (!hasLink) {
          const link = DocumentLinkSchema.parse({
            id: `doc_${newId("media")}`,
            title: item.title,
            url: "",
            revision: item.revision,
            issuedDate: item.issuedDate,
          });
          store().addDocumentLink(rowId, link);
        }
        pinnedIds.push(String(rowId));
        imported++;
      }

      if (target === "moodboard" && pinnedIds.length > 0) {
        store().setMoodboardLayout((prev) => {
          const cols = Math.min(3, Math.max(1, pinnedIds.length));
          const rowsCount = Math.ceil(pinnedIds.length / cols);
          const fx = 40;
          const fy = 40 + prev.frames.length * 44;
          const fw = Math.max(320, cols * 260 + 36);
          const fh = Math.max(260, rowsCount * 204 + 60);
          const nextFrames = [
            ...prev.frames,
            {
              id: newId("mbFrame"),
              title: pkg.manifest.projectName || "Draft Submittal",
              x: fx,
              y: fy,
              w: fw,
              h: fh,
              color: "#2563eb",
            },
          ];
          const nextCards = { ...prev.cards };
          const baseZ = Object.keys(nextCards).length + 1;
          pinnedIds.forEach((id, idx) => {
            const col = idx % cols;
            const r = Math.floor(idx / cols);
            nextCards[id] = {
              x: fx + 18 + col * 260,
              y: fy + 44 + r * 200,
              w: 240,
              h: 180,
              z: baseZ + idx,
              frame: "blueprint",
            };
          });
          return { ...prev, frames: nextFrames, cards: nextCards };
        });
      }
    });

    if (target === "moodboard") {
      useBoardViewStore.getState().setMode("moodboard");
      showBoard();
    }

    return {
      imported,
      projectName: pkg.manifest.projectName,
      projectNumber: pkg.manifest.projectNumber,
      sheetCount: pkg.sheets.length,
      specItems: pkg.manifest.counts.specItems,
      targetSheetId: store().sheet.id,
      target,
    };
  };
export const h_interop_exportDraftPublishList: (args: _AT.P_interop_exportDraftPublishList) => unknown = ({ name, pdfPath }) => {
    const { sheet } = store();
    const titleCol = sheet.columns[0];
    const numCol = sheet.columns.find((c) => /^sheet\s*(number|id|#)$/i.test(c.name.trim()));
    const fileCol = sheet.columns.find((c) => /^drawing(\s*file)?$/i.test(c.name.trim()));

    const entries: { drawing: string; sheetId: string; sheet: string; enabled: boolean }[] = [];
    for (const row of sheet.rows) {
      const sheetTitle = titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "";
      const sheetNum = numCol ? String(row.cells[numCol.id] ?? "").trim() : "";
      const drawingCell = fileCol ? String(row.cells[fileCol.id] ?? "").trim() : "";
      const links = sheet.documentLinks?.[row.id] ?? [];
      const drawingLink = links.find(
        (l) => /\.(amdr|dxf|dwg|amdpub)(?:$|\?)/i.test(l.url || l.title) || Boolean(drawingCell),
      );
      const drawing = drawingCell || drawingLink?.url?.trim() || "";
      if (!drawing) continue;
      const label = sheetTitle || drawingLink?.title || drawing;
      entries.push({
        drawing,
        sheetId: sheetNum || drawingLink?.revision || label,
        sheet: label,
        enabled: true,
      });
    }

    if (entries.length === 0) {
      return { error: "No rows on this sheet have a Drawing File cell or linked drawing (.amdr/.dxf/.dwg) yet." };
    }

    const listName = name?.trim() || sheet.name || "Sequence Drawing Set";
    const slug = listName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "drawing-set";
    const content = buildDraftPublishList({ name: listName, entries, pdfPath });
    return {
      filename: `${slug}.amdpub`,
      content,
      count: entries.length,
    };
  };
export const h_documents_exportIndexCsv: (args: _AT.P_documents_exportIndexCsv) => unknown = ({ search, category }) => {
    const { sheet, derived } = store();
    const asOf = sheet.schedule.dataDate ?? new Date().toISOString().slice(0, 10);
    const links = computeDaysOfCover(sheet, derived, asOf);
    const linkMetaById = new Map<string, { revision?: string; requiredByDate?: string | null; issuedDate?: string | null }>();
    for (const rowLinks of Object.values(sheet.documentLinks ?? {})) {
      for (const l of rowLinks) linkMetaById.set(l.id, l);
    }
    const q = (search ?? "").trim().toLowerCase();
    const lines: string[] = [
      ["Kind", "Category", "Title / Filename", "Row", "Revision / Type", "Required By / Size", "Issued / Added", "Status", "Reference / URL"]
        .map(docCsvCell)
        .join(","),
    ];
    let count = 0;

    for (const e of links) {
      if (category !== "all" && category !== "link") continue;
      if (q && !`${e.title} ${e.rowLabel} ${e.url ?? ""} ${e.recordDocumentId ?? ""}`.toLowerCase().includes(q)) {
        continue;
      }
      const meta = linkMetaById.get(e.linkId);
      const statusText =
        e.daysOfCover === null
          ? e.status
          : `${e.status} (${e.daysOfCover >= 0 ? `+${e.daysOfCover}` : e.daysOfCover}d)`;
      lines.push(
        [
          "Document link",
          "link",
          e.title,
          e.rowLabel,
          meta?.revision ?? "",
          meta?.requiredByDate ?? "",
          meta?.issuedDate ?? "",
          statusText,
          e.recordDocumentId || e.url || "",
        ]
          .map(docCsvCell)
          .join(","),
      );
      count++;
    }

    for (const att of sheet.attachments ?? []) {
      const cat = classifyFileKind(att.name, att.mime);
      if (category !== "all" && category !== cat) continue;
      const rLabel = rowLabel(sheet.rows, sheet.columns, att.rowId);
      if (q && !`${att.name} ${rLabel} ${att.caption}`.toLowerCase().includes(q)) continue;
      lines.push(
        [
          "Attachment",
          cat,
          att.name,
          rLabel,
          att.mime,
          formatAttachmentBytes(att.bytes),
          att.addedAt ? att.addedAt.slice(0, 10) : "",
          "Attached",
          att.caption || att.blobRef?.url || "",
        ]
          .map(docCsvCell)
          .join(","),
      );
      count++;
    }

    return {
      name: sheet.name || "documents",
      count,
      csv: lines.join("\r\n"),
    };
  };
export const h_interop_exportSubmittalIndex: (args: _AT.P_interop_exportSubmittalIndex) => unknown = async ({ format }) => {
    const s = store();
    const projectName = s.sheets[0]?.name || s.sheet.name || "Submittal Package";
    const entries = buildSubmittalPackageIndex(s.sheets.length > 0 ? s.sheets : [s.sheet], s.derived);
    const stem = `${projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project"}-submittal-index`;
    if (format === "csv") {
      return {
        filename: `${stem}.csv`,
        mime: "text/csv;charset=utf-8",
        artifact: "csv" as const,
        count: entries.length,
        csv: submittalPackageIndexToCsv(entries, projectName),
      };
    }
    const [{ useStudioBrandStore }, { ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { submittalPackageIndexToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../state/studioBrandStore"),
        import("../../output/faceStore"),
        import("../../output/submittalIndex"),
        import("../../output/pdf"),
      ]);
    const brand = useStudioBrandStore.getState().brand;
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const pages = submittalPackageIndexToPdfPages(entries, {
      projectName,
      clientName: s.sheets.find((sh) => sh.moodboard?.exportHeader?.clientName)?.moodboard?.exportHeader?.clientName || brand.firmName || undefined,
      generatedDate: new Date().toISOString().slice(0, 10),
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
      accent: brand.primaryAccent || "#2e7d32",
      logoDataUrl: brand.logoDataUrl || undefined,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    return {
      filename: `${stem}.pdf`,
      mime: "application/pdf",
      artifact: "pdf" as const,
      count: entries.length,
      pageCount: pages.length,
      base64: btoa(bin),
    };
  };
export const h_interop_refreshDocumentRevision: (args: _AT.P_interop_refreshDocumentRevision) => unknown = async ({ rowId, linkId, attachmentId, newName, newRevision, newUrl, issuedDate, mediaDataUrl, mediaMime }) => {
    const s = store();
    if (!s.sheet.rows.some((r) => String(r.id) === rowId)) {
      return { error: `Row ${rowId} not found on the active sheet.` };
    }
    const { useCommentsStore } = await import("../../state/commentsStore");
    const today = issuedDate?.trim() || todayDate();
    let oldLabel = "";
    let updated = false;
    let thumbnailUpdated = false;

    s.runAsOneStep(() => {
      const cur = store();
      if (linkId) {
        const links = cur.sheet.documentLinks?.[rowId as RowId] ?? [];
        const existing = links.find((l) => l.id === linkId);
        if (existing) {
          oldLabel = existing.revision?.trim() || existing.title || "prior revision";
          cur.updateDocumentLink(rowId as RowId, linkId, {
            title: newName.trim(),
            revision: newRevision.trim(),
            issuedDate: today,
            ...(newUrl?.trim() ? { url: newUrl.trim() } : {}),
          });
          updated = true;
        }
      } else if (attachmentId) {
        const existing = (cur.sheet.attachments ?? []).find((a) => a.id === attachmentId);
        if (existing) {
          oldLabel = existing.name;
          cur.renameRowAttachment(attachmentId as never, newName.trim());
          updated = true;
        }
      }
      if (updated && mediaDataUrl?.trim().startsWith("data:image/")) {
        const priorMedia = (cur.sheet.media ?? []).filter((m) => String(m.rowId) === rowId);
        for (const pm of priorMedia) cur.removeMedia(pm.id);
        cur.addMedia({
          id: newId("media"),
          rowId: rowId as RowId,
          name: newName.trim(),
          caption: newRevision.trim(),
          mime: mediaMime?.trim() || "image/png",
          src: mediaDataUrl.trim(),
          thumb: mediaDataUrl.trim(),
          width: 640,
          height: 480,
          bytes: Math.round((mediaDataUrl.trim().length * 3) / 4),
          addedAt: new Date().toISOString(),
          addedBy: "Revision Watch",
        } as never);
        thumbnailUpdated = true;
      }
      if (updated) {
        useCommentsStore.getState().add({
          rowId,
          parentId: null,
          author: "Revision Watch",
          body: `Revision updated: ${oldLabel} → ${newName.trim()} (${newRevision.trim()}) on ${today}${thumbnailUpdated ? " · thumbnail refreshed" : ""}`,
          at: Date.now(),
          sheetId: cur.sheet.id,
        });
      }
    });

    if (!updated) {
      return { error: "Target document link or attachment was not found." };
    }
    return {
      rowId,
      newName: newName.trim(),
      newRevision: newRevision.trim(),
      oldLabel,
      issuedDate: today,
      thumbnailUpdated,
    };
  };
export const h_interop_exportTransmittalPdf: (args: _AT.P_interop_exportTransmittalPdf) => unknown = async ({ transmittalNo, to, attention, purpose, remarks, referenceUrl, size, logToSheet }) => {
    const s = store();
    const originalSheetId = s.sheet.id;
    const projectName = s.sheets[0]?.name || s.sheet.name || "Project Submittal";
    const entries = buildSubmittalPackageIndex(s.sheets.length > 0 ? s.sheets : [s.sheet], s.derived);
    const [{ useStudioBrandStore }, { ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { transmittalCoverToPdfPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../state/studioBrandStore"),
        import("../../output/faceStore"),
        import("../../output/transmittalPage"),
        import("../../output/pdf"),
      ]);
    const brand = useStudioBrandStore.getState().brand;
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const txNo = transmittalNo?.trim() || "T-001";
    const recipient =
      to?.trim() ||
      s.sheets.find((sh) => sh.moodboard?.exportHeader?.clientName)?.moodboard?.exportHeader?.clientName ||
      "Client / Recipient";
    const issueDate = todayDate();
    const logoDataUrl = brand.logoDataUrl || s.sheet.moodboard?.exportHeader?.logoDataUrl || undefined;
    const pages = transmittalCoverToPdfPages(entries, {
      projectName,
      transmittalNo: txNo,
      issueDate,
      to: recipient,
      attention: attention?.trim() || "Project Team",
      from: brand.firmName || "Amalgative Studio",
      purpose,
      remarks,
      referenceUrl,
      clientName: brand.firmName || undefined,
      subtitle: brand.subtitle || undefined,
      accent: brand.primaryAccent || "#2e7d32",
      footerText: brand.titleBlockFooter || undefined,
      logoDataUrl,
      size,
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    const stem = `${projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project"}-transmittal-${txNo.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

    let loggedSheetId: string | undefined;
    let loggedRowId: string | undefined;
    if (logToSheet) {
      const purposeLabels: Record<typeof purpose, string> = {
        approval: "For Approval",
        review: "For Review & Comment",
        construction: "For Construction",
        information: "For Information",
        requested: "As Requested",
      };
      const sheetListText = entries
        .map((e) => [e.sheetNo || e.documentName, e.revision].filter(Boolean).join(" "))
        .slice(0, 20)
        .join(", ");

      s.runAsOneStep(() => {
        const cur = store();
        let logSheet = cur.sheets.find((sh) => sh.name.trim().toLowerCase() === "transmittal log");
        if (!logSheet) {
          cur.addSheet("Transmittal Log", false, true);
          logSheet = store().sheet;
        } else if (logSheet.id !== cur.sheet.id) {
          cur.switchSheet(logSheet.id);
        }
        const ls = store();
        const ensureCol = (name: string) => {
          const hit = ls.sheet.columns.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
          if (hit) return hit.id;
          ls.addColumn(name, "text");
          const updated = store().sheet.columns.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
          return updated?.id;
        };
        const cTx = ls.sheet.columns[0]?.id ?? ensureCol("Transmittal #");
        const cDate = ensureCol("Issue Date");
        const cTo = ensureCol("To / Recipient");
        const cPurpose = ensureCol("Purpose");
        const cCount = ensureCol("Count");
        const cSheets = ensureCol("Included Sheets");
        const cRemarks = ensureCol("Remarks");
        const cStatus = ensureCol("Status");

        const newRow = store().addRow(undefined, "below");
        loggedSheetId = store().sheet.id;
        loggedRowId = String(newRow);
        if (cTx) store().setCell(newRow, cTx, txNo);
        if (cDate) store().setCell(newRow, cDate, issueDate);
        if (cTo) store().setCell(newRow, cTo, recipient);
        if (cPurpose) store().setCell(newRow, cPurpose, purposeLabels[purpose]);
        if (cCount) store().setCell(newRow, cCount, String(entries.length));
        if (cSheets) store().setCell(newRow, cSheets, sheetListText);
        if (cRemarks) store().setCell(newRow, cRemarks, remarks?.trim() ?? "");
        if (cStatus) store().setCell(newRow, cStatus, "Issued");

        if (store().sheet.id !== originalSheetId) {
          store().switchSheet(originalSheetId);
        }
      });
    }

    return {
      filename: `${stem}.pdf`,
      mime: "application/pdf",
      artifact: "pdf" as const,
      transmittalNo: txNo,
      count: entries.length,
      pageCount: pages.length,
      base64: btoa(bin),
      ...(loggedSheetId ? { loggedSheetId } : {}),
      ...(loggedRowId ? { loggedRowId } : {}),
    };
  };
export const h_interop_exportSubmittalPackageZip: (args: _AT.P_interop_exportSubmittalPackageZip) => unknown = async ({ transmittalNo, to, purpose, remarks, includeSheetsPdf, includeTransmittalPdf }) => {
    const s = store();
    const sheets = s.sheets.length > 0 ? s.sheets : [s.sheet];
    const projectName = sheets[0]?.name || s.sheet.name || "Project Submittal";
    const entries = buildSubmittalPackageIndex(sheets, s.derived);
    const boardSheet = sheets.find((sh) => sh.moodboard && (Object.keys(sh.moodboard.cards ?? {}).length > 0 || (sh.moodboard.swatches?.length ?? 0) > 0 || (sh.moodboard.composedSheets?.length ?? 0) > 0)) ?? s.sheet;
    const savedComposed = boardSheet.moodboard?.composedSheets ?? [];

    const [{ collectFinishSchedule }, { useStudioBrandStore }, { ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { pagesToPdf }] =
      await Promise.all([
        import("../../io/export/finishSchedule"),
        import("../../state/studioBrandStore"),
        import("../../output/faceStore"),
        import("../../output/pdf"),
      ]);
    const finishEntries = collectFinishSchedule(boardSheet, boardSheet.id === s.sheet.id ? s.derived : null);
    const brand = useStudioBrandStore.getState().brand;
    const txNo = transmittalNo?.trim() || "T-001";
    const recipient =
      to?.trim() ||
      sheets.find((sh) => sh.moodboard?.exportHeader?.clientName)?.moodboard?.exportHeader?.clientName ||
      "Client / Recipient";
    const issueDate = todayDate();
    const logoDataUrl = brand.logoDataUrl || boardSheet.moodboard?.exportHeader?.logoDataUrl || undefined;

    let transmittalPdf: Uint8Array | null = null;
    if (includeTransmittalPdf) {
      await ensureFamilyLoaded(SHIPPED_FAMILY);
      const { transmittalCoverToPdfPages } = await import("../../output/transmittalPage");
      const pages = transmittalCoverToPdfPages(entries, {
        projectName,
        transmittalNo: txNo,
        issueDate,
        to: recipient,
        attention: "Project Team",
        from: brand.firmName || "Amalgative Studio",
        purpose,
        remarks,
        clientName: brand.firmName || undefined,
        subtitle: brand.subtitle || undefined,
        accent: brand.primaryAccent || "#2e7d32",
        footerText: brand.titleBlockFooter || undefined,
        logoDataUrl,
        size: "11x17 landscape",
        family: SHIPPED_FAMILY,
        measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
      });
      transmittalPdf = pagesToPdf(pages, { library: faceLibrary() });
    }

    let designBoardSheetsPdf: Uint8Array | null = null;
    const composedRows = savedComposed.map((cs, idx) => ({
      number: cs.number || `ID-${String(idx + 1).padStart(2, "0")}`,
      name: cs.title || "Design Board Sheet",
      viewports: Math.max(1, cs.sections?.length ?? 1),
    }));
    const hasBoardContent =
      Object.keys(boardSheet.moodboard?.cards ?? {}).length > 0 ||
      (boardSheet.moodboard?.swatches?.length ?? 0) > 0 ||
      savedComposed.length > 0;
    if (includeSheetsPdf && hasBoardContent) {
      await ensureFamilyLoaded(SHIPPED_FAMILY);
      const { composeArchitecturalSheets, defaultComposedSheets } = await import("../../output/sheetComposer");
      const specs = savedComposed.length > 0 ? savedComposed : defaultComposedSheets();
      const pages = composeArchitecturalSheets(sheets, boardSheet, specs, {
        firmName: brand.firmName || undefined,
        accent: brand.primaryAccent || "#2e7d32",
        logoDataUrl: logoDataUrl ?? null,
        date: issueDate,
        family: SHIPPED_FAMILY,
        measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
      });
      designBoardSheetsPdf = pagesToPdf(pages, { library: faceLibrary() });
    }

    const { buildSequenceSubmittalZip } = await import("../../io/export/submittalPackageZip");
    const built = buildSequenceSubmittalZip({
      projectName,
      entries,
      composedSheets: composedRows,
      finishEntries,
      finishBoardName: boardSheet.name || "Design Board",
      transmittalPdf,
      designBoardSheetsPdf,
    });

    let bin = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < built.bytes.length; i += CHUNK) {
      bin += String.fromCharCode(...built.bytes.subarray(i, i + CHUNK));
    }
    const stem = projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project";
    return {
      zipBase64: btoa(bin),
      fileName: `${stem}-submittal-package.zip`,
      entryCount: built.entryNames.length,
      sheetCount: built.sheetCount,
      submittalCount: built.submittalCount,
      finishCount: built.finishCount,
    };
  };
export const h_interop_importAmspec: (args: _AT.P_interop_importAmspec) => unknown = async ({ json, seedMaterials, seedDocuments }) => {
    const {
      extractSubmittalRequirements,
      parseAmspecOrManifestJson,
      specItemsToMaterialEntries,
      specManifestToMaterialEntries,
    } = await import("../../io/import/amspec");
    const parsed = parseAmspecOrManifestJson(json);
    if (parsed.kind === "error") {
      return { error: parsed.error };
    }

    const projectName = parsed.kind === "spec" ? parsed.doc.project.name : parsed.manifest.project.name;
    const specItems = parsed.kind === "spec" ? parsed.doc.items.length : parsed.manifest.assigned.length;
    let submittalsImported = 0;

    if (seedDocuments) {
      const rowsToSeed =
        parsed.kind === "spec"
          ? (() => {
              const reqs = extractSubmittalRequirements(parsed.doc);
              if (reqs.length > 0) {
                return reqs.map((r) => ({ code: r.code, title: r.title, detail: r.requirement }));
              }
              return parsed.doc.items
                .filter((it) => it.status === "active")
                .map((it) => ({ code: it.code, title: it.title, detail: it.metadata.finish || it.title }));
            })()
          : parsed.manifest.assigned.map((a) => ({
              code: a.code,
              title: a.title,
              detail: a.materials.length > 0 ? a.materials.join(", ") : a.title,
            }));

      if (rowsToSeed.length > 0) {
        store().runAsOneStep(() => {
          const st = store();
          const titleCol = st.sheet.columns[0]?.id ?? null;
          const specCol = ensureSheetColumn("Spec Section", "text");
          const submittalCol = ensureSheetColumn("Submittal", "text");
          let lastRowId: RowId | undefined = store().sheet.rows[store().sheet.rows.length - 1]?.id;

          for (const item of rowsToSeed) {
            const existingRow = store().sheet.rows.find((r) => {
              const curCode = specCol ? String(r.cells[specCol] ?? "").trim().toLowerCase() : "";
              const curSub = submittalCol ? String(r.cells[submittalCol] ?? "").trim().toLowerCase() : "";
              return (
                Boolean(item.code) &&
                curCode === item.code.trim().toLowerCase() &&
                curSub === item.detail.trim().toLowerCase()
              );
            });
            const rowId: RowId = existingRow ? existingRow.id : store().addRow(lastRowId, "below");
            if (!existingRow) lastRowId = rowId;

            const writes: { rowId: RowId; columnId: ColumnId; value: string }[] = [];
            if (titleCol) writes.push({ rowId, columnId: titleCol, value: `${item.code} ${item.title}`.trim() });
            if (specCol && item.code) writes.push({ rowId, columnId: specCol, value: item.code });
            if (submittalCol && item.detail) writes.push({ rowId, columnId: submittalCol, value: item.detail });
            if (writes.length > 0) store().setCells(writes);

            const existingLinks = store().sheet.documentLinks?.[rowId] ?? [];
            const linkTitle = `${item.code} — ${item.detail}`.trim();
            if (!existingLinks.some((d) => d.title.trim().toLowerCase() === linkTitle.toLowerCase())) {
              const link = DocumentLinkSchema.parse({
                id: `doc_${newId("media")}`,
                title: linkTitle,
                url: "",
                revision: "",
                issuedDate: null,
              });
              store().addDocumentLink(rowId, link);
            }
            submittalsImported++;
          }
        });
      }
    }

    let materialsAdded = 0;
    if (seedMaterials) {
      const { useMaterialLibraryStore } = await import("../../state/materialLibraryStore");
      const lib = useMaterialLibraryStore.getState();
      const mapped =
        parsed.kind === "spec"
          ? specItemsToMaterialEntries(parsed.doc)
          : specManifestToMaterialEntries(parsed.manifest);
      const existingKeys = new Set(
        lib.entries.map((e) => `${e.specKey.trim().toLowerCase()}::${e.name.trim().toLowerCase()}`),
      );
      const fresh = mapped.filter((m) => {
        const key = `${m.specKey.trim().toLowerCase()}::${m.name.trim().toLowerCase()}`;
        if (existingKeys.has(key)) return false;
        existingKeys.add(key);
        return true;
      });
      if (fresh.length > 0) {
        materialsAdded = lib.importEntries(fresh);
      }
    }

    return {
      kind: parsed.kind,
      specItems,
      submittalsImported,
      materialsAdded,
      projectName,
    };
  };
export const h_interop_importRecordBundle: (args: _AT.P_interop_importRecordBundle) => unknown = ({ payload, applyHours, targetRowId, importDocuments, importDelays, importCostSummary }) => {
    let raw: unknown;
    try {
      raw = JSON.parse(payload);
    } catch {
      return { error: "Record export bundle is not valid JSON." };
    }
    const parsed = SequenceExportBundleSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        error: `Invalid Record export bundle: ${parsed.error.issues[0]?.path.join(".") || "root"} — ${parsed.error.issues[0]?.message}`,
      };
    }
    const bundle = parsed.data;
    const s = store();
    const sheet0 = s.sheet;
    const hoursMode = sheet0.recordTimeFeedMode ?? "suggest";
    const resolvedHours = resolveRecordApprovedHours(sheet0, bundle.approvedHours);
    const plan = planRecordTimeFeed(sheet0, resolvedHours.payload, hoursMode);

    let hoursApplied = false;
    let hoursUpdatedRows = 0;
    let documentsLinked = 0;
    let documentsUpdated = 0;
    let delaysQueued = 0;
    let costCodesMatched = 0;
    const costCodesUnmatched: string[] = [];

    const importedAt = new Date().toISOString();

    s.runAsOneStep(() => {
      // 1. Approved hours -> Units % Complete & Remaining Duration ONLY (never Physical % Complete)
      const shouldApplyHours =
        hoursMode !== "off" &&
        (hoursMode === "automatic" || applyHours === true) &&
        plan.diffs.length > 0;
      if (shouldApplyHours) {
        const cur = store();
        const pctUnitsCol = findSystemColumn(cur.sheet.columns, "percentCompleteUnits");
        const remDurCol = findSystemColumn(cur.sheet.columns, "remainingDuration");
        const writes: { rowId: RowId; columnId: ColumnId; value: number | string }[] = [];
        for (const d of plan.diffs) {
          if (pctUnitsCol) {
            writes.push({ rowId: d.rowId as RowId, columnId: pctUnitsCol.id, value: d.proposedUnitsFraction });
          }
          if (remDurCol && d.proposedRemainingDuration !== null) {
            writes.push({ rowId: d.rowId as RowId, columnId: remDurCol.id, value: d.proposedRemainingDuration });
          }
        }
        if (writes.length > 0) {
          cur.setCells(writes);
          hoursApplied = true;
          hoursUpdatedRows = plan.diffs.length;
        }
      }

      // 2. Document links -> companion references on matching or target rows
      if (importDocuments && bundle.documentLinks.length > 0) {
        const cur = store();
        const numCol = cur.sheet.columns.find((c) => /^sheet\s*(no\.?|number)$/i.test(c.name.trim()));
        const fallbackRow =
          (targetRowId && cur.sheet.rows.find((r) => String(r.id) === targetRowId)) ||
          cur.sheet.rows[0] ||
          null;
        for (const link of bundle.documentLinks) {
          const stNow = store();
          let existingHit: { rowId: RowId; linkId: string } | null = null;
          for (const [rId, links] of Object.entries(stNow.sheet.documentLinks ?? {})) {
            const match = links.find(
              (d) =>
                (link.recordDocumentId && d.recordDocumentId === link.recordDocumentId) ||
                d.id === link.id,
            );
            if (match) {
              existingHit = { rowId: rId as RowId, linkId: match.id };
              break;
            }
          }
          if (existingHit) {
            stNow.updateDocumentLink(existingHit.rowId, existingHit.linkId, {
              title: link.title,
              url: link.url,
              revision: link.revision,
              issuedDate: link.issuedDate,
              ...(link.requiredByDate ? { requiredByDate: link.requiredByDate } : {}),
              ...(link.recordDocumentId ? { recordDocumentId: link.recordDocumentId } : {}),
            });
            documentsUpdated++;
            continue;
          }
          const sheetNoPrefix = link.title.split(/[—–-]/)[0]?.trim().toLowerCase() ?? "";
          const rowBySheetNo =
            numCol && sheetNoPrefix
              ? stNow.sheet.rows.find((r) => String(r.cells[numCol.id] ?? "").trim().toLowerCase() === sheetNoPrefix)
              : undefined;
          const dest = rowBySheetNo ?? fallbackRow;
          if (!dest) continue;
          stNow.addDocumentLink(dest.id, DocumentLinkSchema.parse(link));
          documentsLinked++;
        }
      }

      // 3. Daily-log delays -> review queue only (NEVER edits durations/logic)
      if (importDelays && bundle.delays.length > 0) {
        const res = store().queueRecordDelays(
          bundle.delays.map((d) => ({
            ...d,
            status: "pending" as const,
            importedAt,
            note: "",
          })),
        );
        delaysQueued = res.added + res.updated;
      }

      // 4. Cost summary -> locked read-only Budget / Committed / Actual reference columns
      if (importCostSummary && bundle.costSummary.length > 0) {
        const ensureReadOnlyCurrencyCol = (name: string): ColumnId | null => {
          const cur = store();
          const hit = cur.sheet.columns.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
          let colId: ColumnId | null = hit ? hit.id : cur.addColumn(name, "currency");
          if (colId) {
            store().setColumnMeta(colId, {
              locked: true,
              description: "Read-only reference synced from Amalgative Record",
              options: { readOnlyReference: true, source: "record" },
            });
          }
          return colId;
        };

        const budgetCol = ensureReadOnlyCurrencyCol("Record Budget");
        const committedCol = ensureReadOnlyCurrencyCol("Record Committed");
        const actualCol = ensureReadOnlyCurrencyCol("Record Actual");

        const stNow = store();
        const costCodeCol = stNow.sheet.columns.find((c) => /^cost\s*code$/i.test(c.name.trim()));
        const primaryCol =
          stNow.sheet.columns.find((c) => c.type === "text") ?? stNow.sheet.columns[0] ?? null;
        const parentIds = new Set(stNow.sheet.rows.map((r) => r.parentId).filter(Boolean));
        const byCode = new Map<string, typeof stNow.sheet.rows>();
        const byLabel = new Map<string, typeof stNow.sheet.rows>();
        for (const r of stNow.sheet.rows) {
          if (parentIds.has(r.id)) continue;
          if (costCodeCol) {
            const cellCode = String(r.cells[costCodeCol.id] ?? "").trim().toLowerCase();
            if (cellCode) {
              const arr = byCode.get(cellCode) ?? [];
              arr.push(r);
              byCode.set(cellCode, arr);
            }
          }
          if (primaryCol) {
            const label = String(r.cells[primaryCol.id] ?? "").trim().toLowerCase();
            if (label) {
              const arr = byLabel.get(label) ?? [];
              arr.push(r);
              byLabel.set(label, arr);
            }
          }
        }
        const writes: { rowId: RowId; columnId: ColumnId; value: number }[] = [];

        for (const costRow of bundle.costSummary) {
          const codeKey = costRow.code.trim().toLowerCase();
          const nameKey = costRow.name.trim().toLowerCase();
          const seen = new Set<string>();
          const matchedRows: typeof stNow.sheet.rows = [];
          const collectMatches = (list: typeof stNow.sheet.rows | undefined) => {
            if (!list) return;
            for (const r of list) {
              const id = String(r.id);
              if (seen.has(id)) continue;
              seen.add(id);
              matchedRows.push(r);
            }
          };
          collectMatches(byCode.get(codeKey));
          collectMatches(byLabel.get(codeKey));
          if (nameKey) collectMatches(byLabel.get(nameKey));

          if (matchedRows.length === 0) {
            costCodesUnmatched.push(costRow.code);
            continue;
          }
          costCodesMatched++;
          const share = 1 / matchedRows.length;
          for (const r of matchedRows) {
            if (budgetCol && costRow.budget !== null) {
              writes.push({
                rowId: r.id,
                columnId: budgetCol,
                value: Number((costRow.budget * share).toFixed(2)),
              });
            }
            if (committedCol) {
              writes.push({
                rowId: r.id,
                columnId: committedCol,
                value: Number((costRow.committed * share).toFixed(2)),
              });
            }
            if (actualCol) {
              writes.push({
                rowId: r.id,
                columnId: actualCol,
                value: Number((costRow.actual * share).toFixed(2)),
              });
            }
          }
        }

        if (writes.length > 0) {
          store().setCells(writes);
        }
      }
    });

    return {
      projectName: bundle.projectName,
      job: bundle.job,
      hoursMode,
      hoursApplied,
      hoursUpdatedRows,
      hoursDiffs: plan.diffs,
      hoursUnmatched: resolvedHours.unmatched,
      documentsLinked,
      documentsUpdated,
      delaysQueued,
      costCodesMatched,
      costCodesUnmatched,
    };
  };
export const h_interop_updateRecordDelayStatus: (args: _AT.P_interop_updateRecordDelayStatus) => unknown = ({ recordId, status, note }) => {
    const ok = store().updateRecordDelayStatus(recordId, status, note);
    if (!ok) {
      return { error: `No queued Record delay entry ${recordId} on this sheet.` };
    }
    return { recordId, status };
  };
export const h_interop_modelRecordDelay: (args: _AT.P_interop_modelRecordDelay) => unknown = ({ recordId, attachToRowId, addedDays, scenarioName, at }) => {
    const s = store();
    const item = (s.sheet.recordDelays ?? []).find((d) => d.recordId === recordId);
    if (!item) {
      return { error: `No queued Record delay entry ${recordId} on this sheet.` };
    }
    const parentIds = new Set(s.sheet.rows.map((r) => r.parentId).filter(Boolean));
    const attachRow =
      (attachToRowId ? s.sheet.rows.find((r) => String(r.id) === attachToRowId) : undefined) ??
      (s.selection.rowId ? s.sheet.rows.find((r) => String(r.id) === String(s.selection.rowId)) : undefined) ??
      s.sheet.rows.find((r) => !parentIds.has(r.id)) ??
      s.sheet.rows[0];
    if (!attachRow) {
      return { error: "No rows on the active sheet to attach the delay fragnet." };
    }
    if (attachToRowId && String(attachRow.id) !== attachToRowId) {
      return { error: `No row ${attachToRowId} on the active sheet to attach the delay fragnet.` };
    }

    const inferredMatch = /(\d+)\s*(?:working\s*)?(?:day|days|d\b)/i.exec(item.delays);
    const inferredDays = inferredMatch ? Math.max(1, Math.min(365, Number.parseInt(inferredMatch[1]!, 10))) : 1;
    const days = addedDays ?? inferredDays;
    const stamp = at ?? new Date().toISOString();
    const fragnetId = newId("fragnet");
    const fragnetName = `Record delay ${item.date || item.recordId}`;
    const resolvedScenarioName = scenarioName?.trim() || fragnetName;
    const attachId = String(attachRow.id);

    let scenarioId = "";
    let impact: ReturnType<typeof s.insertFragnet> = null;
    s.runAsOneStep(() => {
      s.saveFragnet({
        id: fragnetId,
        name: fragnetName,
        note: [item.delays, item.weather].filter(Boolean).join(" — "),
        rows: [
          {
            localId: "d1",
            name: `Delay: ${item.delays.slice(0, 80)}`,
            duration: `${days}d`,
            after: [],
          },
        ],
      });
      const scenario = s.forkScenario(resolvedScenarioName, stamp);
      scenarioId = scenario.id;
      impact = s.insertFragnet(fragnetId, scenario.id, attachId, fragnetName, stamp);
      s.updateRecordDelayStatus(
        item.recordId,
        "reviewed",
        `Modeled in scenario "${resolvedScenarioName}" (${days}d)`,
      );
    });

    if (!impact) {
      return { error: "Could not compute scenario impact for the modeled Record delay." };
    }
    return {
      recordId: item.recordId,
      scenarioId,
      scenarioName: resolvedScenarioName,
      fragnetId,
      attachToRowId: attachId,
      addedDays: days,
      impact,
    };
  };
export const h_interop_exportRecordMilestones: (args: _AT.P_interop_exportRecordMilestones) => unknown = ({ sheetId }) => {
    const s = store();
    const target = sheetId ? s.sheets.find((sh) => sh.id === sheetId) : s.sheet;
    if (!target) {
      return { error: `No sheet ${sheetId} found in this project.` };
    }
    const targetDerived = target.id === s.sheet.id ? s.derived : null;
    const payload = buildRecordMilestonesPayload(target, targetDerived);
    const stem = (target.name || "schedule").trim().replace(/[^\w-]+/g, "_") || "schedule";
    return {
      sheetId: target.id,
      projectName: payload.projectName,
      milestoneCount: payload.milestones.length,
      filename: `${stem}-record-milestones.json`,
      text: JSON.stringify(payload, null, 2),
      payload,
    };
  };

export const h_interop_importBcf3Json: (args: _AT.P_interop_importBcf3Json) => unknown = ({
  json,
  target = "rows",
}) => {
  const parsed = parseBcf3JsonInput(json);
  if (!parsed.ok) return { error: parsed.error };
  if (parsed.topics.length === 0) {
    return {
      project: parsed.project,
      imported: 0,
      updated: 0,
      target,
      rowIds: [],
    };
  }

  let imported = 0;
  let updated = 0;
  const rowIds: string[] = [];
  const topicByRowId = new Map<string, (typeof parsed.topics)[number]>();

  store().runAsOneStep(() => {
    const st = store();
    const primaryCol =
      st.sheet.columns.find((c) => c.type === "text") ??
      st.sheet.columns[0];
    if (!primaryCol) return;

    const guidCol = ensureSheetColumn("BCF GUID", "text");
    const statusCol = ensureSheetColumn("Status", "dropdown", {
      values: ["Open", "Resolved"],
    });
    const priorityCol = ensureSheetColumn("Priority", "text");
    const elementCol = ensureSheetColumn("BCF Element", "text");
    const notesCol = ensureSheetColumn("Notes", "text");
    if (!guidCol) return;

    const existingByGuid = new Map<string, RowId>();
    for (const row of store().sheet.rows) {
      const g = String(row.cells[guidCol] ?? "").trim();
      if (g) existingByGuid.set(g, row.id);
    }

    for (const topic of parsed.topics) {
      let rowId = existingByGuid.get(topic.guid);
      const docLinkId = `bcf:${topic.guid}`;
      const existingLinks = rowId ? (store().sheet.documentLinks?.[rowId] ?? []) : [];
      const existingDoc = existingLinks.find((l) => l.recordDocumentId === docLinkId);

      if (rowId) {
        updated++;
      } else {
        rowId = store().addRow();
        existingByGuid.set(topic.guid, rowId);
        imported++;
      }

      const cells: Record<ColumnId, string | number | null> = {
        [primaryCol.id]: topic.title,
        [guidCol]: topic.guid,
      };
      if (statusCol) cells[statusCol] = topic.status;
      if (priorityCol) cells[priorityCol] = topic.priority;
      if (elementCol) cells[elementCol] = topic.ifcGuids.join(", ");
      if (notesCol && topic.description) cells[notesCol] = topic.description;
      for (const [colId, val] of Object.entries(cells)) {
        store().setCell(rowId, colId as ColumnId, val);
      }

      const issuedDate = /^\d{4}-\d{2}-\d{2}/.test(topic.creationDate)
        ? topic.creationDate.slice(0, 10)
        : null;
      const linkTitle = `[BCF] ${topic.title}`;
      const linkPatch = {
        title: linkTitle,
        recordDocumentId: docLinkId,
        revision: topic.topicType,
        ...(issuedDate ? { issuedDate } : {}),
      };
      if (existingDoc) {
        store().updateDocumentLink(rowId, existingDoc.id, linkPatch);
      } else {
        const parsedLink = DocumentLinkSchema.safeParse({
          id: `doc_${newId("media")}`,
          title: linkTitle,
          url: `amalgative-draft://open?bcf=${encodeURIComponent(topic.guid)}`,
          recordDocumentId: docLinkId,
          revision: topic.topicType,
          issuedDate,
        });
        if (parsedLink.success) {
          store().addDocumentLink(rowId, parsedLink.data);
        }
      }

      rowIds.push(rowId);
      topicByRowId.set(rowId, topic);
    }

    if (target === "moodboard" && rowIds.length > 0) {
      store().setMoodboardLayout((prev) => {
        const nextCards = { ...prev.cards };
        let zCursor = Object.values(nextCards).reduce((m, c) => Math.max(m, c.z ?? 0), 0) + 1;
        const cols = 3;
        rowIds.forEach((rid, idx) => {
          const topic = topicByRowId.get(rid)!;
          const approval =
            topic.status === "Resolved"
              ? "approved"
              : topic.highPriority
                ? "revise"
                : "hold";
          const existingCard = nextCards[rid];
          if (existingCard) {
            nextCards[rid] = {
              ...existingCard,
              approval,
              ...(topic.description ? { caption: topic.description } : {}),
            };
          } else {
            const col = idx % cols;
            const row = Math.floor(idx / cols);
            nextCards[rid] = {
              x: 40 + col * 268,
              y: 40 + row * 212,
              w: 244,
              h: 188,
              z: zCursor++,
              frame: topic.topicType.toLowerCase() === "clash" ? "blueprint" : "sticky",
              approval,
              ...(topic.description ? { caption: topic.description } : {}),
            };
          }
        });
        return { ...prev, cards: nextCards };
      });
    }
  });

  if (target === "moodboard") {
    useBoardViewStore.getState().setMode("moodboard");
    showBoard();
  }

  return {
    project: parsed.project,
    imported,
    updated,
    target,
    rowIds,
  };
};

export const h_interop_importRedline5dSov: (args: _AT.P_interop_importRedline5dSov) => unknown = async ({
  payload,
  base64,
  fileName,
  sheetId,
  direction = "outgoing",
  counterparty,
}) => {
  const { parseRedline5dSovPayload } = await import("../../io/import/redline5dSov");
  const parsed = await parseRedline5dSovPayload({ payload, base64, fileName });
  if (!parsed.ok) return { error: parsed.error };
  const { schedule, format } = parsed;

  const s0 = store();
  let targetId: string | null = null;
  if (sheetId) {
    const found = s0.sheets.find((sh) => String(sh.id) === sheetId);
    if (!found || !isSovSheet(found)) {
      return { error: `Sheet "${sheetId}" is not a Schedule of Values sheet.` };
    }
    targetId = String(found.id);
    if (String(s0.sheet.id) !== targetId) s0.switchSheet(found.id);
  } else if (isSovSheet(s0.sheet)) {
    targetId = String(s0.sheet.id);
  } else {
    targetId = String(
      s0.addSovSheet({
        name: schedule.projectTitle || "Schedule of Values",
        direction,
        counterparty: counterparty?.trim() || undefined,
        defaultRetentionPercent: schedule.retainagePct,
        switchTo: true,
      }),
    );
  }

  // Register any missing CSI cost codes into the workspace chart of accounts so SOV evaluation reconciles cleanly.
  const ccStore = useCostCodeStore.getState();
  const existingCodes = new Set(ccStore.codes.map((c) => c.code.trim().toLowerCase()));
  for (const row of schedule.rows) {
    const code = row.csiCode.trim();
    if (!code || code === "00 00 00") continue;
    const key = code.toLowerCase();
    if (!existingCodes.has(key)) {
      const label = row.description.replace(/\s*\([^)]*\)\s*$/, "").trim();
      ccStore.add(code, label);
      existingCodes.add(key);
    }
  }

  let imported = 0;
  let updated = 0;
  store().runAsOneStep(() => {
    const st = store();
    if (st.sheet.sov && st.sheet.sov.defaultRetentionPercent !== schedule.retainagePct) {
      st.updateSovConfig(st.sheet.id, (prev) => ({
        ...prev,
        defaultRetentionPercent: schedule.retainagePct,
      }));
    }

    const laborCol = ensureSheetColumn("Labor", "currency");
    const materialCol = ensureSheetColumn("Material", "currency");
    const equipmentCol = ensureSheetColumn("Equipment", "currency");
    const subCol = ensureSheetColumn("Subcontractor", "currency");

    const cur = store();
    const cols = findSovColumns(cur.sheet);
    const existingByItem = new Map<string, RowId>();
    const existingByDesc = new Map<string, RowId>();
    for (const r of cur.sheet.rows) {
      const itemVal = cols.item ? String(r.cells[cols.item.id] ?? "").trim().toLowerCase() : "";
      const codeVal = cols.costCode ? String(r.cells[cols.costCode.id] ?? "").trim().toLowerCase() : "";
      const descVal = cols.description ? String(r.cells[cols.description.id] ?? "").trim().toLowerCase() : "";
      if (itemVal) existingByItem.set(`${itemVal}::${codeVal}`, r.id);
      if (descVal) existingByDesc.set(descVal, r.id);
    }

    let lastRowId: RowId | undefined = cur.sheet.rows[cur.sheet.rows.length - 1]?.id;
    const writes: { rowId: RowId; columnId: ColumnId; value: string | number }[] = [];

    for (const item of schedule.rows) {
      const itemKey = `${item.itemNo.trim().toLowerCase()}::${item.csiCode.trim().toLowerCase()}`;
      const descKey = item.description.trim().toLowerCase();
      let rowId = existingByItem.get(itemKey) ?? existingByDesc.get(descKey);
      if (rowId) {
        updated++;
      } else {
        rowId = store().addRow(lastRowId, "below");
        lastRowId = rowId;
        existingByItem.set(itemKey, rowId);
        existingByDesc.set(descKey, rowId);
        imported++;
      }

      if (cols.item) writes.push({ rowId, columnId: cols.item.id, value: item.itemNo });
      if (cols.description) writes.push({ rowId, columnId: cols.description.id, value: item.description });
      if (cols.costCode) writes.push({ rowId, columnId: cols.costCode.id, value: item.csiCode });
      if (cols.scheduledValue) writes.push({ rowId, columnId: cols.scheduledValue.id, value: item.scheduledValue });
      if (cols.thisPeriod && item.workCompleted > 0) {
        writes.push({ rowId, columnId: cols.thisPeriod.id, value: item.workCompleted });
      }
      if (laborCol) writes.push({ rowId, columnId: laborCol, value: item.laborCost });
      if (materialCol) writes.push({ rowId, columnId: materialCol, value: item.materialCost });
      if (equipmentCol) writes.push({ rowId, columnId: equipmentCol, value: item.equipmentCost });
      if (subCol) writes.push({ rowId, columnId: subCol, value: item.subCost });
    }

    if (writes.length > 0) store().setCells(writes);
  });

  const finalSheet = store().sheets.find((sh) => String(sh.id) === targetId) ?? store().sheet;
  return {
    projectTitle: schedule.projectTitle,
    sheetId: String(finalSheet.id),
    sheetName: finalSheet.name,
    imported,
    updated,
    totalScheduledValue: schedule.totalScheduledValue,
    retainagePct: schedule.retainagePct,
    format,
  };
};

function resolveSheetForMcp(sheetId?: string) {
  const s = store();
  if (!sheetId || !sheetId.trim()) return s.sheet;
  const needle = sheetId.trim();
  const byId = s.sheets.find((sh) => String(sh.id) === needle);
  if (byId) return byId;
  const lower = needle.toLowerCase();
  const byName = s.sheets.find((sh) => sh.name.trim().toLowerCase() === lower);
  return byName ?? s.sheet;
}

export const h_sheet_readSnapshot: (args: _AT.P_sheet_readSnapshot) => unknown = ({ roomId, sheetId }) => {
  const s = store();
  const target = resolveSheetForMcp(sheetId);
  const evalRes = evaluateSheet(target, s.sheets);

  const flatCells: {
    rowId: string;
    columnId: string;
    rawValue: string | number | boolean | null;
    value: string | number | boolean | null;
    display: string;
    formula?: string;
    error?: string;
  }[] = [];
  const cellMeta: Record<
    string,
    {
      rawValue: string | number | boolean | null;
      value: string;
      display: string;
      formula?: string;
      error?: string;
    }
  > = {};

  const rows = target.rows.map((r, rIdx) => {
    for (const col of target.columns) {
      const rawCell = r.cells[col.id];
      const src = formulaSource(col.formula, rawCell);
      const expr =
        src === "cell" && typeof rawCell === "string"
          ? rawCell
          : src === "column" && col.formula
            ? col.formula
            : undefined;
      const err = expr ? formulaError(evalRes, r.id, col.id) : undefined;
      const rawValue: string | number | boolean | null = expr
        ? err
          ? null
          : (formulaValue(evalRes, r.id, col.id) ?? null)
        : Array.isArray(rawCell)
          ? rawCell.join(", ")
          : (rawCell ?? null);
      const display = err
        ? "⚠ Error"
        : col.type === "number" && typeof rawValue === "number" && Number.isFinite(rawValue)
          ? String(rawValue)
          : formatCell(rawValue, col);
      flatCells.push({
        rowId: String(r.id),
        columnId: String(col.id),
        rawValue,
        value: rawValue,
        display,
        ...(expr ? { formula: expr } : {}),
        ...(err ? { error: err } : {}),
      });
      cellMeta[`${String(r.id)}::${String(col.id)}`] = {
        rawValue,
        value: display,
        display,
        ...(expr ? { formula: expr } : {}),
        ...(err ? { error: err } : {}),
      };
    }
    return {
      id: String(r.id),
      index: rIdx,
      parentId: r.parentId ?? null,
    };
  });

  const summary: Record<string, string | number | boolean | null> = {};
  const summaryFields = (target.summaryFields ?? []).map((f) => {
    const expr = isFormula(f.value) ? f.value : undefined;
    const err = expr ? summaryFormulaError(evalRes, f.id) : undefined;
    const rawValue: string | number | boolean | null = expr
      ? err
        ? null
        : (summaryFormulaValue(evalRes, f.id) ?? null)
      : (f.value ?? null);
    summary[f.name] = rawValue;
    const display =
      err
        ? "⚠ Error"
        : rawValue === null || rawValue === undefined
          ? ""
          : typeof rawValue === "number" && f.type === "percent"
            ? `${Math.round(rawValue * 1000) / 10}%`
            : typeof rawValue === "number" && f.type === "currency"
              ? rawValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
              : String(rawValue);
    return {
      id: String(f.id),
      name: f.name,
      type: f.type,
      rawValue,
      display,
      ...(expr ? { formula: expr } : {}),
      ...(err ? { error: err } : {}),
      ...(f.locked ? { locked: true } : {}),
    };
  });

  return {
    roomId: roomId ?? "",
    sheetId: String(target.id),
    title: target.name,
    scheduleEnabled: target.scheduleEnabled !== false,
    columns: target.columns.map((c, index) => ({
      id: String(c.id),
      name: c.name,
      type: c.type,
      index,
      ...(c.system ? { system: c.system } : {}),
      ...(c.locked ? { locked: true } : {}),
      ...(c.formula ? { formula: c.formula } : {}),
    })),
    rows,
    cells: flatCells,
    cellMeta,
    ...(summaryFields.length > 0 ? { summary, summaryFields } : {}),
  };
};

export const h_sheet_writeCell: (args: _AT.P_sheet_writeCell) => unknown = ({
  sheetId,
  rowId,
  columnId,
  value,
}) => {
  const s = store();
  const prevSheetId = s.sheet.id;
  const target = resolveSheetForMcp(sheetId);
  const switched = target.id !== prevSheetId;
  if (switched) s.switchSheet(target.id);
  try {
    const cur = store();
    if (!cur.sheet.rows.some((r) => String(r.id) === rowId)) {
      return { error: `No row "${rowId}" on sheet "${cur.sheet.name}".` };
    }
    if (!cur.sheet.columns.some((c) => String(c.id) === columnId)) {
      return { error: `No column "${columnId}" on sheet "${cur.sheet.name}".` };
    }
    cur.setCell(rowId as RowId, columnId as ColumnId, value as never);
    return { sheetId: String(cur.sheet.id), rowId, columnId, written: true };
  } finally {
    if (switched) store().switchSheet(prevSheetId);
  }
};

export const h_sheet_addRow: (args: _AT.P_sheet_addRow) => unknown = ({ sheetId, cells }) => {
  const s = store();
  const prevSheetId = s.sheet.id;
  const target = resolveSheetForMcp(sheetId);
  const switched = target.id !== prevSheetId;
  if (switched) s.switchSheet(target.id);

  try {
    let createdRowId = "";
    let mapped = 0;
    const entries = Object.entries(cells ?? {});
    const isAddendum =
      typeof cells?.source === "string" && /addendum/i.test(cells.source);

    store().runAsOneStep(() => {
      const cur = store();
      const lastRowId = cur.sheet.rows[cur.sheet.rows.length - 1]?.id;
      const newRowId = cur.addRow(lastRowId, "below");
      createdRowId = String(newRowId);

      const writes: { rowId: RowId; columnId: ColumnId; value: string | number | boolean | null }[] = [];
      const resolveColumnForKey = (rawKey: string): ColumnId | null => {
        const st = store();
        const exactId = st.sheet.columns.find((c) => String(c.id) === rawKey);
        if (exactId) return exactId.id;
        const lower = rawKey.trim().toLowerCase();
        const byName = st.sheet.columns.find((c) => c.name.trim().toLowerCase() === lower);
        if (byName) return byName.id;

        if (lower === "name" || lower === "title" || lower === "description") {
          if (isSovSheet(st.sheet)) {
            const sovCols = findSovColumns(st.sheet);
            if (sovCols.description) return sovCols.description.id;
          }
          const primary = st.sheet.columns.find((c) => c.type === "text") ?? st.sheet.columns[0];
          return primary?.id ?? null;
        }
        if (lower === "cost") {
          if (isSovSheet(st.sheet)) {
            const sovCols = findSovColumns(st.sheet);
            if (isAddendum && sovCols.approvedChanges) return sovCols.approvedChanges.id;
            if (sovCols.scheduledValue) return sovCols.scheduledValue.id;
          }
          const fixedCost = findSystemColumn(st.sheet.columns, "fixedCost");
          if (fixedCost) return fixedCost.id;
          return ensureSheetColumn("Cost", "currency");
        }
        if (lower === "quantity" || lower === "qty") {
          return ensureSheetColumn("Quantity", "number");
        }
        if (lower === "unit" || lower === "uom") {
          return ensureSheetColumn("Unit", "text");
        }
        if (lower === "source") {
          const notes = st.sheet.columns.find((c) => c.name.trim().toLowerCase() === "notes");
          return notes?.id ?? ensureSheetColumn("Source", "text");
        }
        return null;
      };

      for (const [k, v] of entries) {
        const colId = resolveColumnForKey(k);
        if (!colId) continue;
        writes.push({ rowId: newRowId, columnId: colId, value: v });
        mapped++;
      }
      if (writes.length > 0) {
        store().setCells(writes as never);
      }
    });

    return {
      sheetId: String(store().sheet.id),
      rowId: createdRowId,
      mapped,
    };
  } finally {
    if (switched) store().switchSheet(prevSheetId);
  }
};

const DEFAULT_COMPANION_LOCK_HEADERS = new Set([
  "elementid",
  "markupid",
  "spaceid",
  "assemblyid",
  "csicode",
  "itemkey",
  "redlineurl",
  "redlinelink",
  "drafturl",
  "draftlink",
  "pinid",
  "3dpinid",
  "category",
  "typename",
  "level",
  "measuredqty",
  "bimqty",
  "takeoffqty",
  "ruleid",
  "severity",
]);

const REDLINE_OWNED_HEADERS = new Set(["markupid", "redlineurl", "redlinelink", "takeoffqty", "measuredqty", "pinid", "3dpinid"]);
const DRAFT_OWNED_HEADERS = new Set(["elementid", "drafturl", "draftlink", "bimqty", "category", "typename", "level", "ruleid", "severity"]);

const KNOWN_CURRENCY_HEADERS = new Set([
  "unitcostusd",
  "totalcostusd",
  "scheduledvalue",
  "unitrate",
  "unitprice",
  "unitcost",
  "laborcost",
  "materialcost",
  "equipmentcost",
  "subcost",
  "workcompleted",
  "previousapplication",
  "thisperiod",
  "storedmaterials",
  "balancetofinish",
  "retainage",
  "cost",
  "amount",
  "baseline",
  "baselineamount",
  "estimatorbaseline",
]);

const KNOWN_PERCENT_HEADERS = new Set(["percentcomplete", "wastepct", "retainagepct", "markup", "ohp"]);

const KNOWN_NUMBER_HEADERS = new Set([
  "quantity",
  "qty",
  "measuredqty",
  "bimqty",
  "takeoffqty",
  "embodiedcarbonkg",
  "area",
  "length",
  "volume",
  "count",
  "width",
  "height",
  "page",
]);

const normHeaderKey = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, "");

type UpsertScalar = string | number | boolean | null;
type UpsertCellInput = UpsertScalar | { value?: UpsertScalar; formula?: string };

function unwrapUpsertCell(raw: UpsertCellInput | undefined): {
  value: UpsertScalar;
  formulaInvalid?: boolean;
} {
  if (raw === undefined || raw === null) return { value: null };
  if (typeof raw === "object") {
    const fRaw = typeof raw.formula === "string" ? raw.formula.trim() : "";
    if (fRaw) {
      const expr = fRaw.startsWith("=") ? fRaw : `=${fRaw}`;
      try {
        parseFormula(expr);
        return { value: expr };
      } catch {
        return { value: raw.value ?? null, formulaInvalid: true };
      }
    }
    return { value: raw.value ?? null };
  }
  return { value: raw };
}

function mapUpsertColumnType(rawType?: string): { type: ColumnType; semanticUrl?: boolean } | null {
  if (!rawType) return null;
  const t = rawType.trim().toLowerCase();
  if (t === "url") return { type: "text", semanticUrl: true };
  if (
    t === "text" ||
    t === "number" ||
    t === "currency" ||
    t === "percent" ||
    t === "date" ||
    t === "checkbox" ||
    t === "dropdown" ||
    t === "duration"
  ) {
    return { type: t };
  }
  return null;
}

function inferUpsertColumnType(
  header: string,
  samples: readonly UpsertScalar[],
): ColumnType {
  const norm = normHeaderKey(header);
  if (KNOWN_CURRENCY_HEADERS.has(norm)) return "currency";
  if (KNOWN_PERCENT_HEADERS.has(norm)) return "percent";
  if (KNOWN_NUMBER_HEADERS.has(norm)) return "number";
  const nonEmpty = samples.filter((v) => v !== null && v !== undefined && v !== "");
  if (nonEmpty.length > 0 && nonEmpty.every((v) => typeof v === "boolean")) return "checkbox";
  if (nonEmpty.length > 0 && nonEmpty.every((v) => typeof v === "number" && Number.isFinite(v))) {
    return "number";
  }
  return "text";
}

function inferSummaryFieldType(name: string, val: UpsertScalar): SheetSummaryFieldType {
  if (typeof val === "boolean") return "checkbox";
  if (typeof val === "number") {
    if (/%|pct|rate|margin|oh&?p|retainage/i.test(name)) return "percent";
    if (/total|value|amount|baseline|cost|price|bid|balance|completed|stored/i.test(name)) return "currency";
    return "number";
  }
  return "text";
}

function findOrCreateUpsertSheet(args: {
  sheetId?: string;
  sheetName?: string;
  createSheetIfMissing?: boolean;
  scheduleEnabled?: boolean;
  initialColumnName?: string;
  initialColumnType?: ColumnType;
}): { sheet: ReturnType<typeof store>["sheet"] | null; createdSheet: boolean } {
  const s0 = store();
  const ref = (args.sheetId ?? args.sheetName ?? "").trim();
  const findByRef = (needle: string) => {
    if (!needle) return s0.sheet;
    const byId = s0.sheets.find((sh) => String(sh.id) === needle);
    if (byId) return byId;
    const lower = needle.toLowerCase();
    return s0.sheets.find((sh) => sh.name.trim().toLowerCase() === lower) ?? null;
  };
  let target = findByRef(ref);
  if (!target && args.sheetName && args.sheetId && args.sheetName.trim() !== args.sheetId.trim()) {
    target = findByRef(args.sheetName.trim());
  }
  if (target) return { sheet: target, createdSheet: false };
  if (args.createSheetIfMissing === false) return { sheet: null, createdSheet: false };

  const label = (args.sheetName ?? args.sheetId ?? "Companion Grid").trim() || "Companion Grid";
  if (args.scheduleEnabled === true) {
    const newIdSheet = s0.addSheet(label, true, false);
    return {
      sheet: store().sheets.find((sh) => sh.id === newIdSheet) ?? store().sheet,
      createdSheet: true,
    };
  }
  const seedCols = args.initialColumnName
    ? [createColumn(args.initialColumnName, args.initialColumnType ?? "text")]
    : [];
  const plain = createPlainSheet(label, seedCols);
  const newIdSheet = s0.insertProjectSheet(plain, false);
  return {
    sheet: store().sheets.find((sh) => sh.id === newIdSheet) ?? store().sheet,
    createdSheet: true,
  };
}

export const h_sheet_upsertGrid: (args: _AT.P_sheet_upsertGrid) => unknown = ({
  sheetId,
  sheetName,
  createSheetIfMissing = true,
  scheduleEnabled,
  headers,
  columns,
  rows,
  keyColumn,
  lockColumns,
  readOnlyColumns,
  summary,
  sourceApp,
  sourceDoc,
  planroom,
}) => {
  const s0 = store();
  const prevSheetId = s0.sheet.id;

  const firstSeedName =
    columns?.[0]?.name?.trim() ||
    headers?.[0]?.trim() ||
    (rows[0] && !Array.isArray(rows[0]) ? Object.keys(rows[0])[0]?.trim() : undefined);
  const firstSeedType = mapUpsertColumnType(columns?.[0]?.type)?.type;
  const { sheet: target, createdSheet } = findOrCreateUpsertSheet({
    sheetId,
    sheetName,
    createSheetIfMissing,
    scheduleEnabled,
    initialColumnName: firstSeedName,
    initialColumnType: firstSeedType,
  });
  if (!target) {
    return { error: `Sheet "${sheetId ?? sheetName ?? ""}" was not found.` };
  }

  interface NormalizedColSpec {
    id?: string;
    name: string;
    type?: string;
    locked?: boolean;
    formula?: string;
  }

  const colSpecs: NormalizedColSpec[] = [];
  if (columns && columns.length > 0) {
    for (const c of columns) {
      if (c.name.trim()) colSpecs.push({ ...c, name: c.name.trim() });
    }
  } else if (headers && headers.length > 0) {
    for (const h of headers) {
      if (h.trim()) colSpecs.push({ name: h.trim() });
    }
  } else {
    // Derive headers from record-shaped rows when neither `columns` nor `headers` was passed.
    const seen = new Set<string>();
    for (const r of rows) {
      if (!Array.isArray(r)) {
        for (const k of Object.keys(r)) {
          if (k.trim() && !seen.has(k.trim())) {
            seen.add(k.trim());
            colSpecs.push({ name: k.trim() });
          }
        }
      }
    }
  }
  if (colSpecs.length === 0) {
    return { error: "Provide at least one column in columns or headers." };
  }

  const switched = target.id !== prevSheetId;
  if (switched) store().switchSheet(target.id);

  try {
    const preferredKeys = [
      "itemkey",
      "elementid",
      "markupid",
      "spaceid",
      "assemblyid",
      "csicode",
      "bcfguid",
      "itemno",
      "code",
    ];
    const matchSpec = (needle: string): number => {
      const targetNorm = normHeaderKey(needle);
      return colSpecs.findIndex(
        (c) => (c.id && normHeaderKey(c.id) === targetNorm) || normHeaderKey(c.name) === targetNorm,
      );
    };

    let keyIdx = keyColumn ? matchSpec(keyColumn) : -1;
    if (keyIdx < 0) {
      for (const pk of preferredKeys) {
        const hit = matchSpec(pk);
        if (hit >= 0) {
          keyIdx = hit;
          break;
        }
      }
    }
    if (keyIdx < 0) keyIdx = 0;
    const resolvedKeySpec = colSpecs[keyIdx]!;
    const resolvedKeyHeader = resolvedKeySpec.id ?? resolvedKeySpec.name;

    const mergedLocks = [...(lockColumns ?? []), ...(readOnlyColumns ?? [])];
    const explicitLockNorms = mergedLocks.length > 0 ? new Set(mergedLocks.map(normHeaderKey)) : null;

    // Normalize each incoming row to positional values aligned with `colSpecs`.
    const normalizedRows: UpsertScalar[][] = rows.map((rowInput) => {
      if (Array.isArray(rowInput)) {
        return colSpecs.map((_, ci) => unwrapUpsertCell(rowInput[ci]).value);
      }
      const byNorm = new Map<string, UpsertCellInput>();
      for (const [k, v] of Object.entries(rowInput)) {
        byNorm.set(normHeaderKey(k), v);
      }
      return colSpecs.map((spec) => {
        const raw =
          (spec.id !== undefined ? rowInput[spec.id] : undefined) ??
          rowInput[spec.name] ??
          (spec.id ? byNorm.get(normHeaderKey(spec.id)) : undefined) ??
          byNorm.get(normHeaderKey(spec.name));
        return unwrapUpsertCell(raw).value;
      });
    });

    let insertedRows = 0;
    let updatedRows = 0;
    let cellsWritten = 0;
    let summaryUpdated = 0;
    const provisionedColumns: string[] = [];
    const lockedColumns: string[] = [];

    store().runAsOneStep(() => {
      const colIds: ColumnId[] = [];
      for (let ci = 0; ci < colSpecs.length; ci++) {
        const spec = colSpecs[ci]!;
        const normName = normHeaderKey(spec.name);
        const normId = spec.id ? normHeaderKey(spec.id) : "";
        const cur = store();
        let col = cur.sheet.columns.find(
          (c) =>
            (spec.id && String(c.id) === spec.id) ||
            normHeaderKey(c.name) === normName ||
            (normId && normHeaderKey(c.name) === normId),
        );
        if (!col) {
          const explicitType = mapUpsertColumnType(spec.type);
          const samples = normalizedRows.slice(0, 25).map((r) => r[ci] ?? null);
          const colType: ColumnType = explicitType?.type ?? inferUpsertColumnType(spec.name, samples);
          const createdId = cur.addColumn(spec.name, colType, null);
          if (createdId) {
            provisionedColumns.push(spec.name);
            col = store().sheet.columns.find((c) => c.id === createdId);
          }
        }
        if (!col) continue;
        colIds[ci] = col.id;

        if (spec.formula && spec.formula.trim()) {
          const expr = spec.formula.trim().startsWith("=") ? spec.formula.trim() : `=${spec.formula.trim()}`;
          try {
            parseFormula(expr);
            store().setColumnFormula(col.id, expr);
          } catch {
            /* ignore invalid column formula */
          }
        }

        const shouldLock =
          spec.locked === true ||
          (explicitLockNorms
            ? explicitLockNorms.has(normName) || (Boolean(normId) && explicitLockNorms.has(normId))
            : DEFAULT_COMPANION_LOCK_HEADERS.has(normName) ||
              (Boolean(normId) && DEFAULT_COMPANION_LOCK_HEADERS.has(normId)));

        if (shouldLock) {
          lockedColumns.push(col.name);
          const ownerApp =
            REDLINE_OWNED_HEADERS.has(normName) || (normId && REDLINE_OWNED_HEADERS.has(normId))
              ? "redline"
              : DRAFT_OWNED_HEADERS.has(normName) || (normId && DRAFT_OWNED_HEADERS.has(normId))
                ? "draft"
                : sourceApp;
          if (!col.locked || (ownerApp && col.options?.ownerApp !== ownerApp)) {
            store().setColumnMeta(col.id, {
              locked: true,
              ...(ownerApp ? { options: { ownerApp } } : {}),
            });
          }
        }
      }

      const stAfterCols = store();
      const keyColId = colIds[keyIdx];
      const existingByKey = new Map<string, RowId>();
      if (keyColId) {
        for (const r of stAfterCols.sheet.rows) {
          const kVal = String(r.cells[keyColId] ?? "").trim();
          if (kVal) existingByKey.set(kVal, r.id);
        }
      }

      const colIndexByNorm = (candidates: readonly string[]): number => {
        const set = new Set(candidates);
        return colSpecs.findIndex(
          (c) => set.has(normHeaderKey(c.name)) || (c.id !== undefined && set.has(normHeaderKey(c.id))),
        );
      };

      const elementIdx = colIndexByNorm(["elementid"]);
      const spaceIdx = colIndexByNorm(["spaceid"]);
      const markupIdx = colIndexByNorm(["markupid"]);
      const redlineUrlIdx = colIndexByNorm(["redlineurl", "redlinelink"]);
      const draftUrlIdx = colIndexByNorm(["drafturl", "draftlink"]);
      const pageIdx = colIndexByNorm(["page", "pageno", "sheetpage"]);
      const docIdx = colIndexByNorm(["doc", "document", "drawing", "sourcedoc"]);
      const serverIdx = colIndexByNorm(["planroomserver", "server"]);
      const codeIdx = colIndexByNorm(["planroomcode", "roomcode"]);
      const fileIdIdx = colIndexByNorm(["fileid"]);
      const pinIdIdx = colIndexByNorm(["pinid", "3dpinid"]);

      let lastRowId: RowId | undefined = stAfterCols.sheet.rows[stAfterCols.sheet.rows.length - 1]?.id;
      const writes: { rowId: RowId; columnId: ColumnId; value: UpsertScalar }[] = [];
      const linkPlans: { rowId: RowId; recDocId: string; title: string; url: string; revision: string }[] = [];

      for (const incomingRow of normalizedRows) {
        const keyRaw = incomingRow[keyIdx];
        const keyStr = keyRaw === null || keyRaw === undefined ? "" : String(keyRaw).trim();
        let rowId = keyStr ? existingByKey.get(keyStr) : undefined;
        if (rowId) {
          updatedRows++;
        } else {
          rowId = store().addRow(lastRowId, "below");
          lastRowId = rowId;
          if (keyStr) existingByKey.set(keyStr, rowId);
          insertedRows++;
        }

        for (let ci = 0; ci < colSpecs.length; ci++) {
          const colId = colIds[ci];
          if (!colId || ci >= incomingRow.length) continue;
          const val = incomingRow[ci] ?? null;
          writes.push({ rowId, columnId: colId, value: val });
        }

        const strAt = (idx: number) => (idx >= 0 ? String(incomingRow[idx] ?? "").trim() : "");
        const elVal = strAt(elementIdx);
        const spaceVal = strAt(spaceIdx);
        const mkVal = strAt(markupIdx);
        const rowDoc = strAt(docIdx) || sourceDoc || "";

        // Simultaneous 3D Draft provenance (`elementId` / `spaceId`) AND 2D Redline provenance (`markupId` / Plan Room / 3D Pin).
        const draftUrl = buildDraftDeepLink({
          elementId: elVal || undefined,
          spaceId: spaceVal || undefined,
          doc: rowDoc || undefined,
          explicitUrl: strAt(draftUrlIdx) || undefined,
        });
        if (draftUrl) {
          linkPlans.push({
            rowId,
            recDocId: elVal ? `draft-el:${elVal}` : `draft-sp:${spaceVal}`,
            title: elVal ? `BIM Element ${elVal}` : `BIM Space ${spaceVal}`,
            url: draftUrl,
            revision: rowDoc || "Draft",
          });
        }

        const redlineUrl = buildRedlineDeepLink({
          markupId: mkVal || undefined,
          page: strAt(pageIdx) || undefined,
          doc: rowDoc || undefined,
          server: strAt(serverIdx) || planroom?.server || undefined,
          code: strAt(codeIdx) || planroom?.code || undefined,
          fileId: strAt(fileIdIdx) || planroom?.fileId || undefined,
          pinId: strAt(pinIdIdx) || undefined,
          explicitUrl: strAt(redlineUrlIdx) || undefined,
        });
        if (redlineUrl) {
          const mkTag = mkVal || strAt(pinIdIdx) || strAt(codeIdx) || "Markup";
          linkPlans.push({
            rowId,
            recDocId: `redline-mk:${mkTag}`,
            title: `Redline ${mkTag}`,
            url: redlineUrl,
            revision: rowDoc || "Redline",
          });
        }
      }

      if (writes.length > 0) {
        cellsWritten = writes.length;
        store().setCells(writes as never);
      }

      for (const lp of linkPlans) {
        const stNow = store();
        const existingLinks = stNow.sheet.documentLinks?.[lp.rowId] ?? [];
        const hit = existingLinks.find((l) => l.recordDocumentId === lp.recDocId);
        if (hit) {
          if (hit.url !== lp.url || hit.title !== lp.title) {
            stNow.updateDocumentLink(lp.rowId, hit.id, { title: lp.title, url: lp.url });
          }
        } else {
          const link = DocumentLinkSchema.parse({
            id: `doc_${newId("media")}`,
            title: lp.title,
            url: lp.url,
            recordDocumentId: lp.recDocId,
            issuedDate: null,
            revision: lp.revision,
          });
          stNow.addDocumentLink(lp.rowId, link);
        }
      }

      if (summary && typeof summary === "object") {
        for (const [k, rawVal] of Object.entries(summary)) {
          const fieldName = k.trim();
          if (!fieldName) continue;
          const isObj = rawVal !== null && typeof rawVal === "object" && !Array.isArray(rawVal);
          const { value } = unwrapUpsertCell(rawVal as UpsertCellInput);
          const fieldType =
            (isObj && rawVal.type) || inferSummaryFieldType(fieldName, value);
          store().upsertSummaryField({
            name: fieldName,
            type: fieldType,
            value,
            ...(isObj && rawVal.locked !== undefined ? { locked: rawVal.locked } : {}),
          });
          summaryUpdated++;
        }
      }
    });

    const finalSheet = store().sheet;
    return {
      sheetId: String(finalSheet.id),
      sheetName: finalSheet.name,
      createdSheet,
      keyColumn: resolvedKeyHeader,
      upserted: insertedRows + updatedRows,
      rowsUpserted: insertedRows + updatedRows,
      cellsWritten,
      written: cellsWritten,
      created: insertedRows,
      updated: updatedRows,
      insertedRows,
      updatedRows,
      provisionedColumns,
      lockedColumns,
      summaryUpdated,
      totalRows: finalSheet.rows.length,
    };
  } finally {
    if (switched && !createdSheet) store().switchSheet(prevSheetId);
  }
};

export const h_workbook_upsertTabs: (args: _AT.P_workbook_upsertTabs) => unknown = ({
  roomId,
  tabs,
  sourceApp,
  sourceDoc,
  planroom,
}) => {
  // Pass 1: pre-provision any missing tabs so cross-sheet formulas resolve on first pass.
  for (const tab of tabs) {
    const firstSeedName =
      tab.columns?.[0]?.name?.trim() ||
      tab.headers?.[0]?.trim() ||
      (tab.rows[0] && !Array.isArray(tab.rows[0]) ? Object.keys(tab.rows[0])[0]?.trim() : undefined);
    const firstSeedType = mapUpsertColumnType(tab.columns?.[0]?.type)?.type;
    findOrCreateUpsertSheet({
      sheetId: tab.sheetId,
      sheetName: tab.sheetName,
      createSheetIfMissing: tab.createSheetIfMissing ?? true,
      scheduleEnabled: tab.scheduleEnabled,
      initialColumnName: firstSeedName,
      initialColumnType: firstSeedType,
    });
  }

  // Pass 2: upsert each tab's columns, keyed rows, formulas, summary fields, and provenance links.
  let totalUpserted = 0;
  let totalCreated = 0;
  let totalUpdated = 0;
  const results: Record<string, unknown>[] = [];
  for (const tab of tabs) {
    const res = h_sheet_upsertGrid({
      ...tab,
      roomId: tab.roomId ?? roomId,
      sourceApp: tab.sourceApp ?? sourceApp,
      sourceDoc: tab.sourceDoc ?? sourceDoc,
      planroom: tab.planroom ?? planroom,
    }) as Record<string, unknown>;
    results.push(res);
    if (typeof res.upserted === "number") totalUpserted += res.upserted;
    if (typeof res.created === "number") totalCreated += res.created;
    if (typeof res.updated === "number") totalUpdated += res.updated;
  }

  return {
    tabCount: results.length,
    upserted: totalUpserted,
    created: totalCreated,
    updated: totalUpdated,
    tabs: results,
  };
};

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:${mime};base64,${btoa(bin)}`;
}

export const h_interop_importRecordJobPacketZip: (
  args: _AT.P_interop_importRecordJobPacketZip,
) => unknown = async ({ base64, targetRowId, storeAttachments = true }) => {
  const { parseRecordJobPacketZip } = await import("../../io/import/recordJobPacket");
  const parsed = await parseRecordJobPacketZip(base64);
  if (!parsed.ok) return { error: parsed.error };
  const { packet } = parsed;

  const MAX_ATTACH_BYTES = 2 * 1024 * 1024;
  let imported = 0;
  let updated = 0;
  let attachmentsAdded = 0;

  store().runAsOneStep(() => {
    const st0 = store();
    const explicitRow = targetRowId
      ? st0.sheet.rows.find((r) => String(r.id) === targetRowId)
      : undefined;
    const selectedRow = st0.selection.rowId
      ? st0.sheet.rows.find((r) => String(r.id) === String(st0.selection.rowId))
      : undefined;
    const fallbackRow = explicitRow ?? selectedRow ?? st0.sheet.rows[0] ?? null;
    const ensuredFallbackId: RowId = fallbackRow ? fallbackRow.id : st0.addRow();

    const pickRowForForm = (code: string): RowId => {
      if (explicitRow) return explicitRow.id;
      const cur = store();
      const lowerCode = code.toLowerCase();
      const wantPayment = /707|702|703|pay|sov/i.test(lowerCode);
      const wantContract = /101|303|404|contract|notice/i.test(lowerCode);
      if (wantPayment || wantContract) {
        const rx = wantPayment ? /\b(pay|payment|billing|sov|application|certif)/i : /\b(contract|notice|ntp|mobiliz|award|permit)/i;
        for (const r of cur.sheet.rows) {
          const label = rowLabel([r], cur.sheet.columns, String(r.id));
          if (rx.test(label)) return r.id;
        }
      }
      return ensuredFallbackId;
    };

    for (const doc of packet.documents) {
      const stNow = store();
      const recDocId = `record-packet:${packet.jobId}:${doc.code}`;
      const deepLinkUrl = `amalgative-record://open?job=${encodeURIComponent(packet.jobId)}&form=${encodeURIComponent(doc.code)}`;
      const revision = doc.slotsSummary || (packet.issuedDate ? `Issued ${packet.issuedDate}` : "Packet");

      let existingHit: { rowId: RowId; linkId: string } | null = null;
      for (const [rId, links] of Object.entries(stNow.sheet.documentLinks ?? {})) {
        const hit = links.find((l) => l.recordDocumentId === recDocId);
        if (hit) {
          existingHit = { rowId: rId as RowId, linkId: hit.id };
          break;
        }
      }

      const destRowId = existingHit ? existingHit.rowId : pickRowForForm(doc.code);
      if (existingHit) {
        stNow.updateDocumentLink(existingHit.rowId, existingHit.linkId, {
          title: doc.title,
          url: deepLinkUrl,
          recordDocumentId: recDocId,
          revision,
          issuedDate: packet.issuedDate,
        });
        updated++;
      } else {
        const link = DocumentLinkSchema.parse({
          id: `doc_${newId("media")}`,
          title: doc.title,
          url: deepLinkUrl,
          recordDocumentId: recDocId,
          revision,
          issuedDate: packet.issuedDate,
        });
        stNow.addDocumentLink(destRowId, link);
        imported++;
      }

      if (storeAttachments && doc.bytes.byteLength > 0 && doc.bytes.byteLength <= MAX_ATTACH_BYTES) {
        const existingAtts = store().sheet.attachments ?? [];
        const dup = existingAtts.some(
          (a) => String(a.rowId) === String(destRowId) && a.name === doc.fileName,
        );
        if (!dup) {
          store().attachRowFile({
            id: newId("attachment"),
            rowId: destRowId,
            name: doc.fileName,
            mime: doc.mime,
            size: doc.bytes.byteLength,
            dataUrl: bytesToDataUrl(doc.bytes, doc.mime),
            caption: `Record Job Packet: ${packet.jobLabel} (${doc.code})`,
            addedAt: packet.generatedAt || new Date().toISOString(),
          } as never);
          attachmentsAdded++;
        }
      }
    }
  });

  return {
    jobId: packet.jobId,
    jobLabel: packet.jobLabel,
    generatedAt: packet.generatedAt,
    imported,
    updated,
    attachmentsAdded,
    skipped: packet.skipped,
  };
};

function detectPreferredKeyColumn(sheet: Sheet, override?: string): string {
  if (override && override.trim()) return override.trim();
  const preferred = ["elementid", "markupid", "spaceid", "assemblyid", "itemkey", "csi code", "csicode", "code", "item no."];
  for (const p of preferred) {
    const hit = sheet.columns.find((c) => c.name.trim().toLowerCase() === p);
    if (hit) return hit.name;
  }
  return sheet.columns[0]?.name ?? "Name";
}

function buildRemoteTabPayload(sheet: Sheet, allSheets: readonly Sheet[], keyOverride?: string): Record<string, unknown> {
  const evalRes = evaluateSheet(sheet, allSheets);
  const keyColumn = detectPreferredKeyColumn(sheet, keyOverride);
  const lockColumns = sheet.columns.filter((c) => c.locked === true).map((c) => c.name);
  const columns = sheet.columns
    .filter((c) => !c.system)
    .map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      ...(c.locked ? { locked: true } : {}),
      ...(c.hidden ? { hidden: true } : {}),
    }));
  const rows = sheet.rows.map((r) => {
    const obj: Record<string, unknown> = {};
    for (const c of sheet.columns) {
      if (c.system) continue;
      const raw = r.cells[c.id];
      const hasF =
        isFormula(raw) ||
        ((raw === undefined || raw === null || (typeof raw === "string" && raw === "")) && isFormula(c.formula));
      if (hasF) {
        const expr = isFormula(raw) ? String(raw) : String(c.formula ?? "");
        const val = formulaValue(evalRes, r.id, c.id);
        obj[c.name] = { value: val ?? null, formula: expr };
      } else {
        obj[c.name] = raw ?? null;
      }
    }
    return obj;
  });
  const summary: Record<string, string | number | boolean | null> = {};
  for (const f of sheet.summaryFields ?? []) {
    if (isFormula(f.value)) {
      const v = summaryFormulaValue(evalRes, f.id);
      summary[f.name] = v === undefined ? null : v;
    } else {
      summary[f.name] = f.value;
    }
  }
  return {
    sheetId: sheet.name,
    sheetName: sheet.name,
    keyColumn,
    columns,
    rows,
    ...(lockColumns.length > 0 ? { lockColumns } : {}),
    ...(Object.keys(summary).length > 0 ? { summary } : {}),
  };
}

export const h_interop_pushRemoteWorkbook: (args: _AT.P_interop_pushRemoteWorkbook) => Promise<unknown> = async ({
  serverUrl,
  roomId,
  token,
  allTabs,
  keyColumn,
}) => {
  const { upsertRemoteSheetGrid, upsertRemoteWorkbookTabs } = await import("../../engine/remoteMcpClient");
  const { sheet, sheets } = store();
  const projectSheets = sheets.length > 0 ? sheets : [sheet];

  if (allTabs && projectSheets.length > 1) {
    const tabs = projectSheets.map((s) => buildRemoteTabPayload(s, projectSheets, keyColumn));
    const res = await upsertRemoteWorkbookTabs({ url: serverUrl, token, roomId, tabs });
    if (!res.ok) return { error: res.error ?? `Remote MCP push failed (HTTP ${res.status}).` };
    return {
      ok: true,
      mode: "allTabs" as const,
      roomId,
      tabCount: tabs.length,
      ...(res.result ?? {}),
    };
  }

  const tab = buildRemoteTabPayload(sheet, projectSheets, keyColumn);
  const res = await upsertRemoteSheetGrid({
    url: serverUrl,
    token,
    args: { roomId, ...tab },
  });
  if (!res.ok) return { error: res.error ?? `Remote MCP push failed (HTTP ${res.status}).` };
  return {
    ok: true,
    mode: "activeSheet" as const,
    roomId,
    sheetName: sheet.name,
    ...(res.result ?? {}),
  };
};

export const h_interop_pullRemoteSheet: (args: _AT.P_interop_pullRemoteSheet) => Promise<unknown> = async ({
  serverUrl,
  roomId,
  sheetId,
  token,
  keyColumn,
}) => {
  const { readRemoteSheetSnapshot } = await import("../../engine/remoteMcpClient");
  const active = store().sheet;
  const targetSheetId = sheetId?.trim() || active.name;
  const snap = await readRemoteSheetSnapshot({
    url: serverUrl,
    token,
    roomId,
    sheetId: targetSheetId,
  });
  if (!snap.ok || !snap.result) {
    return { error: snap.error ?? `Remote MCP pull failed (HTTP ${snap.status}).` };
  }
  const s = snap.result;
  const colNameById = new Map(s.columns.map((c) => [c.id, c.name]));
  const rowMap = new Map<string, Record<string, unknown>>();
  for (const r of s.rows) rowMap.set(r.id, {});
  for (const c of s.cells) {
    const colName = colNameById.get(c.columnId);
    if (!colName) continue;
    let bucket = rowMap.get(c.rowId);
    if (!bucket) {
      bucket = {};
      rowMap.set(c.rowId, bucket);
    }
    bucket[colName] = c.formula ? { value: c.rawValue, formula: c.formula } : c.rawValue;
  }
  const rows = [...rowMap.values()].filter((r) => Object.keys(r).length > 0);
  const resolvedKey =
    keyColumn?.trim() ||
    s.columns.find((c) => /^(elementid|markupid|spaceid|assemblyid|itemkey|csi code|csicode|code)$/i.test(c.name.trim()))?.name ||
    s.columns[0]?.name ||
    "Name";

  const up = h_sheet_upsertGrid({
    sheetName: s.title || s.sheetId || active.name,
    keyColumn: resolvedKey,
    columns: s.columns.map((c) => ({
      name: c.name,
      ...(c.type ? { type: c.type as "text" | "number" | "currency" | "percent" | "date" | "checkbox" } : {}),
      ...(c.locked ? { locked: true } : {}),
    })),
    rows: rows as Record<string, string | number | boolean | null | { value?: string | number | boolean | null; formula?: string }>[],
    ...(Object.keys(s.summary).length > 0 ? { summary: s.summary } : {}),
  } as _AT.P_sheet_upsertGrid);

  return {
    ok: true,
    roomId,
    sheetId: s.sheetId || targetSheetId,
    pulledRows: rows.length,
    pulledColumns: s.columns.length,
    ...(typeof up === "object" && up !== null ? up : {}),
  };
};

export const h_interop_importRedlineBidDayBoard: (
  args: _AT.P_interop_importRedlineBidDayBoard,
) => Promise<unknown> = async ({ payload, sheetName }) => {
  const { parseRedlineBidDayBoard } = await import("../../model/redlineV6Interop");
  const parsed = parseRedlineBidDayBoard(payload);
  if (!parsed.ok) return { error: parsed.error };

  const { board } = parsed;
  const targetName = sheetName?.trim() || "CSI Bid-Day Board";

  const collisionsByDiv = new Map<string, string[]>();
  for (const col of board.collisions) {
    const key = col.csiDivision || "00";
    const list = collisionsByDiv.get(key) ?? [];
    list.push(col.reason || `${col.subject} (p.${col.page + 1})`);
    collisionsByDiv.set(key, list);
  }

  // Non-destructively seed missing CSI division codes into workspace chart of accounts.
  const ccStore = useCostCodeStore.getState();
  const existingCodes = new Set(ccStore.codes.map((c) => c.code.trim().toLowerCase()));
  for (const d of board.divisions) {
    const code = d.csiDivision.trim();
    if (code && !existingCodes.has(code.toLowerCase())) {
      ccStore.add(code, d.csiLabel);
      existingCodes.add(code.toLowerCase());
    }
  }

  const rows = board.divisions.map((d) => {
    const alerts = collisionsByDiv.get(d.csiDivision) ?? [];
    return {
      csiDivision: d.csiDivision,
      "Division Scope": d.csiLabel,
      Status: d.status,
      "Division Lead": d.ownerName ?? "Unclaimed",
      "Active Estimators": d.authorsActive.join(", "),
      "Takeoff Count": d.markupCount,
      "Direct Cost": d.directCost,
      "% Complete": d.percentComplete,
      Collisions: alerts.length,
      "Collision Alerts": alerts.join(" | "),
    };
  });

  const up = h_sheet_upsertGrid({
    sheetName: targetName,
    createSheetIfMissing: true,
    scheduleEnabled: false,
    keyColumn: "csiDivision",
    sourceApp: "redline",
    columns: [
      { id: "csiDivision", name: "CSI Division", type: "text", locked: true },
      { name: "Division Scope", type: "text" },
      { name: "Status", type: "text" },
      { name: "Division Lead", type: "text" },
      { name: "Active Estimators", type: "text" },
      { name: "Takeoff Count", type: "number" },
      { name: "Direct Cost", type: "currency" },
      { name: "% Complete", type: "percent" },
      { name: "Collisions", type: "number" },
      { name: "Collision Alerts", type: "text" },
    ],
    rows,
    summary: {
      "Total Direct Cost": { formula: "=SUM(ALL([Direct Cost]))", type: "currency" },
      "Total Markups": { formula: "=SUM(ALL([Takeoff Count]))", type: "number" },
      "Collision Count": { formula: "=SUM(ALL([Collisions]))", type: "number" },
      "Ready Divisions": { formula: '=COUNTIFS(ALL([Status]), "ready")', type: "number" },
    },
  } as _AT.P_sheet_upsertGrid) as Record<string, unknown>;

  if (typeof up.error === "string") return up;
  return {
    ...up,
    imported: typeof up.created === "number" ? up.created : rows.length,
    updated: typeof up.updated === "number" ? up.updated : 0,
    sheetName: targetName,
    divisionCount: board.divisions.length,
    collisionCount: board.collisions.length,
    totalDirectCost: board.totalDirectCost,
  };
};

export const h_interop_importQuantityDriftReport: (
  args: _AT.P_interop_importQuantityDriftReport,
) => Promise<unknown> = async ({ payload, sheetName, docName }) => {
  const { parseQuantityDriftReport } = await import("../../model/redlineV6Interop");
  const parsed = parseQuantityDriftReport(payload);
  if (!parsed.ok) return { error: parsed.error };

  const { report } = parsed;
  const targetName = sheetName?.trim() || `${report.projectName} — 2D vs 3D Drift`;

  const rows = report.rows.map((r) => {
    const mkId = r.matchedMarkupIds[0] ?? "";
    const pageParam = Math.max(1, r.firstPage);
    const redlineUrl = mkId
      ? `amalgative-redline://punch?markupId=${encodeURIComponent(mkId)}&page=${pageParam}${
          docName?.trim() ? `&doc=${encodeURIComponent(docName.trim())}` : ""
        }`
      : "";
    return {
      linkId: r.linkId,
      Description: r.name,
      Measure: r.measure,
      Unit: r.bimUnit,
      "2D Takeoff Qty": r.redlineValue,
      "3D BIM Qty": r.bimValue,
      "Drift %": r.driftPct,
      "Drift Status": r.status,
      markupId: mkId,
      redlineUrl,
    };
  });

  const up = h_sheet_upsertGrid({
    sheetName: targetName,
    createSheetIfMissing: true,
    scheduleEnabled: false,
    keyColumn: "linkId",
    sourceApp: "redline",
    ...(docName?.trim() ? { sourceDoc: docName.trim() } : {}),
    columns: [
      { id: "linkId", name: "linkId", type: "text", locked: true },
      { name: "Description", type: "text" },
      { name: "Measure", type: "text", locked: true },
      { name: "Unit", type: "text", locked: true },
      { name: "2D Takeoff Qty", type: "number", locked: true },
      { name: "3D BIM Qty", type: "number", locked: true },
      { name: "Drift %", type: "percent" },
      { name: "Drift Status", type: "text" },
      { name: "Reconciled Qty", type: "number", formula: "=MAX([2D Takeoff Qty]@row, [3D BIM Qty]@row)" },
      { id: "markupId", name: "markupId", type: "text", locked: true },
      { id: "redlineUrl", name: "Redline Link", type: "url", locked: true },
    ],
    rows,
    summary: {
      "Tolerance %": { value: report.tolerancePct, type: "number" },
      "Synced Count": { value: report.syncedCount, type: "number" },
      "Drifted Count": { value: report.driftedCount, type: "number" },
      "Orphaned Count": { value: report.orphanedCount, type: "number" },
      "Unlinked Count": { value: report.unlinkedCount, type: "number" },
    },
  } as _AT.P_sheet_upsertGrid) as Record<string, unknown>;

  if (typeof up.error === "string") return up;
  return {
    ...up,
    imported: typeof up.created === "number" ? up.created : rows.length,
    updated: typeof up.updated === "number" ? up.updated : 0,
    sheetName: targetName,
    rowCount: report.rows.length,
    syncedCount: report.syncedCount,
    driftedCount: report.driftedCount,
    orphanedCount: report.orphanedCount,
    unlinkedCount: report.unlinkedCount,
  };
};
