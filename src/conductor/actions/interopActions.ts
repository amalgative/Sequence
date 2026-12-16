import { z } from "zod";
import { register, store } from "./context";
import { findSystemColumn, newId, type ColumnId, type RowId } from "../../model";
import {
  ChangeFragnetPayloadSchema,
  DocumentLinkSchema,
  RECORD_TIME_FEED_MODES,
  RecordApprovedHoursPayloadSchema,
} from "../../model/interop";
import {
  auditInteropLinks,
  buildRecordSovHandoff,
  computeDaysOfCover,
  planRecordTimeFeed,
} from "../../engine/interopBridge";
import { isSovSheet } from "../../engine/scheduleOfValues";
import { useCostCodeStore } from "../../state/costCodeStore";

const todayDate = () => new Date().toISOString().slice(0, 10);

register({
  name: "interop.setTimeFeedMode",
  title: "Set approved hours feed mode",
  summary: "Choose whether approved time entries update schedule progress as suggestions or automatically",
  description:
    "Controls how approved hours imported from a paired time-capture app feed the schedule: off (cost only), suggest (returns a diff without editing cells), or automatic (writes Units % complete and remaining duration without touching physical progress).",
  kind: "mutate",
  params: z.object({
    mode: z.enum(RECORD_TIME_FEED_MODES).describe("Feed mode: off, suggest, or automatic"),
  }),
  handler: ({ mode }) => {
    store().setRecordTimeFeedMode(mode);
    return { mode };
  },
});

register({
  name: "interop.importRecordTime",
  title: "Import approved hours",
  summary: "Preview or apply approved hours against schedule Units % complete and remaining duration",
  description:
    "Reads an approved hours payload from a paired time-capture app. In suggest mode, returns the proposed Units % complete and remaining duration changes without writing cells unless apply is true. In automatic mode, writes Units % complete and remaining duration directly and never alters physical % complete.",
  kind: "mutate",
  guard: "proposal",
  params: z.object({
    payload: z.string().min(1).describe("JSON approved hours payload"),
    apply: z.boolean().optional().describe("When true in suggest mode, applies the proposed cell updates"),
  }),
  handler: ({ payload, apply }) => {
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
  },
});

register({
  name: "interop.importChangeFragnet",
  title: "Import a change fragnet into a scenario",
  summary: "Model an external change-order delay fragnet inside a sandboxed scenario first",
  description:
    "Validates a change-order fragnet payload, creates a scenario fork without changing the live schedule, inserts and splices the fragnet at the attachment row, and reports the before and after project finish impact.",
  kind: "mutate",
  guard: "proposal",
  params: z.object({
    payload: z.string().min(1).describe("JSON change-order fragnet payload"),
    at: z.string().optional().describe("ISO timestamp for scenario creation and impact record"),
  }),
  handler: ({ payload, at }) => {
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
  },
});

register({
  name: "interop.exportSovHandoff",
  title: "Export payment certification handoff",
  summary: "Serialize a Schedule of Values payment application for companion document handover",
  description:
    "Builds a validated JSON payment application handoff containing line progress, stored materials, retainage, and status capped at draft, submitted, or certified.",
  kind: "read",
  params: z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to the active sheet if it is an SOV sheet or the first SOV sheet in the project"),
    applicationId: z.string().optional().describe("Specific payment application id; defaults to the latest application"),
  }),
  handler: ({ sheetId, applicationId }) => {
    const { sheet, sheets } = store();
    const target = sheetId
      ? sheets.find((s) => s.id === sheetId)
      : isSovSheet(sheet)
        ? sheet
        : sheets.find(isSovSheet);
    if (!target || !isSovSheet(target)) {
      return { error: "No Schedule of Values sheet found in this project." };
    }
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
      status: handoff.status,
      lineCount: handoff.lines.length,
      text: JSON.stringify(handoff, null, 2),
    };
  },
});

register({
  name: "interop.linkDocument",
  title: "Link a document to a row",
  summary: "Attach a document register reference or plain URL to a task for days-of-cover checks",
  description:
    "Links an external drawing or submittal reference to a row so days-of-cover can be checked against its scheduled start date. Links without a register document id work as plain URLs.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().min(1).describe("Target row id"),
    title: z.string().min(1).describe("Document title or drawing number"),
    url: z.string().optional().describe("Document link URL"),
    recordDocumentId: z.string().optional().describe("Companion document register identifier, when connected"),
    issuedDate: z.string().nullable().optional().describe("YYYY-MM-DD issue date, or null when not yet issued"),
    requiredByDate: z.string().optional().describe("YYYY-MM-DD required-on-site date"),
    revision: z.string().optional().describe("Revision label"),
  }),
  handler: ({ rowId, title, url, recordDocumentId, issuedDate, requiredByDate, revision }) => {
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
  },
});

register({
  name: "interop.checkLinks",
  title: "Check cross-app links and days of cover",
  summary: "Audit bound model quantities, document days of cover, and schedule status readiness",
  description:
    "Checks all cross-app links on the active sheet: counts out-of-date model quantities without altering accepted values, summarizes document links (including plain URL fallbacks and at-risk or late days of cover), and reports schedule status export readiness.",
  kind: "read",
  params: z.object({
    today: z.string().optional().describe("YYYY-MM-DD evaluation date; defaults to today"),
  }),
  handler: ({ today }) => {
    const { sheet, derived } = store();
    return auditInteropLinks(sheet, derived, today ?? todayDate());
  },
});

register({
  name: "interop.updateDocumentLink",
  title: "Update a linked document",
  summary: "Edit title, URL, revision, required-by date, issue date or register link id on a linked document",
  description:
    "Updates fields on an existing document link attached to a row and recomputes its days-of-cover status.",
  kind: "mutate",
  params: z
    .object({
      rowId: z.string().min(1),
      linkId: z.string().min(1),
      title: z.string().min(1).optional(),
      url: z.string().optional(),
      recordDocumentId: z.string().optional(),
      issuedDate: z.string().nullable().optional(),
      requiredByDate: z.string().optional(),
      revision: z.string().optional(),
    })
    .strict(),
  handler: ({ rowId, linkId, ...patch }) => {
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
  },
});

register({
  name: "interop.unlinkDocument",
  title: "Remove a linked document",
  summary: "Detach a linked document from its task row",
  description: "Removes a linked document reference from a row. One undo step restores it.",
  kind: "mutate",
  params: z
    .object({
      rowId: z.string().min(1),
      linkId: z.string().min(1),
    })
    .strict(),
  handler: ({ rowId, linkId }) => {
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
  },
});
