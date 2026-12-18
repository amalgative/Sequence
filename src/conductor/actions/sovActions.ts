import { z } from "zod";
import { NO_ARGS, register, store } from "./context";
import {
  RETENTION_MILESTONES,
  SOV_APPLICATION_STATUSES,
  SOV_CERTIFICATION_STATUSES,
  SOV_DIRECTIONS,
  SOV_EXPORT_LAYOUTS,
  SOV_SUBMISSION_STATUSES,
  SovSheetConfigSchema,
  type ColumnId,
  type RowId,
  type Sheet,
  type SheetId,
} from "../../model";
import { useCostCodeStore } from "../../state/costCodeStore";
import {
  applyRetentionRelease,
  buildAdvancePeriodUpdates,
  certifySovApplication,
  createSovApplicationSnapshot,
  evaluateProjectSov,
  evaluateSovSheet,
  isSovSheet,
  proposeSovFromProgress,
  sovProgressCellUpdates,
} from "../../engine/scheduleOfValues";

function localBytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function sovContext() {
  const s = store();
  const baseCurrency = s.sheet.cost?.baseCurrency ?? "USD";
  const exchangeRates = s.sheet.cost?.exchangeRates ?? [];
  const asOf = s.sheet.schedule.dataDate ?? s.sheet.schedule.projectStart ?? "1970-01-01";
  const costCodes = useCostCodeStore.getState().codes;
  return { s, baseCurrency, exchangeRates, asOf, costCodes };
}

function resolveSovSheet(sheetId?: string): Sheet | null {
  const s = store();
  if (sheetId) {
    const found = s.sheets.find((sh) => String(sh.id) === sheetId);
    return found && isSovSheet(found) ? found : null;
  }
  if (isSovSheet(s.sheet)) return s.sheet;
  return s.sheets.find(isSovSheet) ?? null;
}

register({
  name: "project.addSovSheet",
  title: "Add Schedule of Values sheet",
  summary: "Create a Schedule of Values sheet for owner claims out or subcontract claims in",
  description:
    "Add an unscheduled Schedule of Values (SOV) sibling sheet configured with item, description, cost code, optional schedule row links, scheduled value, approved changes, previous applications, this period, materials stored, retention rate override, certified amount, and disallowance reason.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).optional().describe("Sheet name; defaults by direction and counterparty"),
    direction: z.enum(SOV_DIRECTIONS).default("outgoing").describe("'outgoing' for Owner Claim Out or 'incoming' for Subcontract Claim In"),
    counterparty: z.string().optional().describe("Owner or subcontractor organisation name"),
    contractRef: z.string().optional().describe("Contract or subcontract reference number"),
    currency: z.string().optional().describe("Three-letter ISO currency code; blank uses project base currency"),
    defaultRetentionPercent: z.number().min(0).max(100).default(10).describe("Contract default retention percentage (0-100)"),
    materialsRetentionPercent: z.number().min(0).max(100).nullable().optional().describe("Optional retention override for stored materials"),
    switchTo: z.boolean().default(true).describe("Switch the active view to the new sheet"),
  }),
  handler: ({
    name,
    direction,
    counterparty,
    contractRef,
    currency,
    defaultRetentionPercent,
    materialsRetentionPercent,
    switchTo,
  }) => {
    const s = store();
    const id = s.addSovSheet({
      name,
      direction,
      counterparty,
      contractRef,
      currency,
      defaultRetentionPercent,
      materialsRetentionPercent: materialsRetentionPercent ?? null,
      switchTo,
    });
    const created = store().sheets.find((sh) => sh.id === id);
    return {
      id,
      name: created?.name ?? name ?? "Schedule of Values",
      direction,
      counterparty: counterparty?.trim() ?? "",
      active: store().sheet.id === id,
      count: store().sheets.length,
    };
  },
});

register({
  name: "sov.summary",
  title: "Summarize Schedules of Values",
  summary: "Evaluate owner and subcontract Schedules of Values, retention, and progress gaps",
  description:
    "Evaluate Schedules of Values across the project (both outgoing Owner Claims Out and incoming Subcontract Claims In), surfacing retention held/released, pending change exposure from Change Control, cost-code disagreements, and physical % complete variance.",
  kind: "read",
  params: z.object({
    sheetId: z.string().optional().describe("Optional SOV sheet id to focus on; omits for portfolio + active/first SOV"),
  }),
  handler: ({ sheetId }) => {
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const portfolio = evaluateProjectSov(s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    const focused = sheetId
      ? portfolio.sheets.find((sh) => sh.sheetId === sheetId) ?? null
      : portfolio.sheets.find((sh) => sh.sheetId === String(s.sheet.id)) ?? portfolio.sheets[0] ?? null;
    if (sheetId && !focused) {
      return { error: `No Schedule of Values sheet "${sheetId}" in this project.` };
    }
    return {
      ...portfolio,
      focused,
    };
  },
});

register({
  name: "sov.configure",
  title: "Configure Schedule of Values settings",
  summary: "Update direction, counterparty, contract reference, currency, or retention rates on an SOV sheet",
  description:
    "Update contract metadata and retention percentages on a Schedule of Values sheet.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    direction: z.enum(SOV_DIRECTIONS).optional(),
    counterparty: z.string().optional(),
    contractRef: z.string().optional(),
    currency: z.string().optional(),
    defaultRetentionPercent: z.number().min(0).max(100).optional(),
    materialsRetentionPercent: z.number().min(0).max(100).nullable().optional(),
  }),
  handler: ({
    sheetId,
    direction,
    counterparty,
    contractRef,
    currency,
    defaultRetentionPercent,
    materialsRetentionPercent,
  }) => {
    const target = resolveSovSheet(sheetId);
    if (!target) return { error: "No Schedule of Values sheet found in this project." };
    const { s } = sovContext();
    s.updateSovConfig(target.id, (prev) =>
      SovSheetConfigSchema.parse({
        ...prev,
        ...(direction !== undefined ? { direction } : {}),
        ...(counterparty !== undefined ? { counterparty: counterparty.trim() } : {}),
        ...(contractRef !== undefined ? { contractRef: contractRef.trim() } : {}),
        ...(currency !== undefined ? { currency: currency.trim().toUpperCase() } : {}),
        ...(defaultRetentionPercent !== undefined ? { defaultRetentionPercent } : {}),
        ...(materialsRetentionPercent !== undefined ? { materialsRetentionPercent } : {}),
      }),
    );
    const updated = resolveSovSheet(String(target.id))!;
    return {
      sheetId: updated.id,
      name: updated.name,
      sov: updated.sov,
    };
  },
});

register({
  name: "sov.proposeFromProgress",
  title: "Propose claim from physical progress",
  summary: "Propose period claims derived from linked schedule physical percent complete for review",
  description:
    "Computes `This period` claimed values from `% Complete (Physical)` on linked schedule rows or cost codes without mutating the sheet until `apply: true` is accepted by a human. Stored materials are excluded from physical progress derivation.",
  kind: "mutate",
  guard: "proposal",
  params: z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    apply: z.boolean().default(false).describe("False computes and returns the diff only; true writes accepted values to `This period`."),
  }),
  handler: ({ sheetId, apply }) => {
    const target = resolveSovSheet(sheetId);
    if (!target) {
      return {
        kind: "sovProgressProposal",
        sheetId: sheetId ?? "",
        sheetName: "",
        applied: false,
        currency: "USD",
        changes: [],
        unchangedCount: 0,
        unlinkedCount: 0,
        totalBefore: 0,
        totalAfter: 0,
        totalDelta: 0,
        blocked: "No Schedule of Values sheet found in this project.",
      };
    }
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const proposal = proposeSovFromProgress(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    if (!apply || proposal.blocked) {
      return proposal;
    }
    const updates = sovProgressCellUpdates(target, proposal);
    if (updates.length > 0) {
      s.applySovCells(
        target.id,
        updates.map((u) => ({
          rowId: u.rowId as RowId,
          colId: u.colId as ColumnId,
          value: u.value,
        })),
      );
    }
    return {
      ...proposal,
      applied: true,
    };
  },
});

register({
  name: "sov.submitApplication",
  title: "Create or submit payment application",
  summary: "Snapshot current SOV claims into a numbered periodic payment application",
  description:
    "Create a numbered periodic payment application snapshot from the current SOV sheet figures (status `draft` or `submitted`). Pending Change Control items remain separate exposure and are never included.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    periodLabel: z.string().min(1).describe("Billing period label, e.g. 'Month 04 — Apr 2026'"),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Period end date (YYYY-MM-DD)"),
    status: z.enum(SOV_SUBMISSION_STATUSES).default("submitted"),
    at: z.string().describe("ISO timestamp or YYYY-MM-DD supplied by caller (clock-free model)"),
  }),
  handler: ({ sheetId, periodLabel, periodEnd, status, at }) => {
    const target = resolveSovSheet(sheetId);
    if (!target) return { error: "No Schedule of Values sheet found in this project." };
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const ev = evaluateSovSheet(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    const app = createSovApplicationSnapshot(ev, { periodLabel, periodEnd, status, at });
    s.updateSovConfig(target.id, (prev) => ({
      ...prev,
      applications: [...prev.applications, app],
    }));
    return {
      sheetId: target.id,
      sheetName: target.name,
      currency: ev.currency,
      application: app,
    };
  },
});

register({
  name: "sov.certifyApplication",
  title: "Certify payment application",
  summary: "Certify or dispute a payment application with notice dates and disallowances",
  description:
    "Record certification or dispute for a payment application (including assessor, payment notice date, pay-less notice date & reason, and optional per-line certified overrides). Optionally advance `Previous applications` and reset `This period` for the next billing cycle.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    applicationId: z.string().optional().describe("Application id to certify; defaults to latest application"),
    status: z.enum(SOV_CERTIFICATION_STATUSES).default("certified"),
    certifiedBy: z.string().min(1).describe("Name or role of certifier / contract administrator"),
    at: z.string().describe("Certification timestamp or YYYY-MM-DD (clock-free)"),
    paymentNoticeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    payLessNoticeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    payLessReason: z.string().optional(),
    lineOverrides: z
      .array(
        z.object({
          rowId: z.string().min(1),
          certifiedAmount: z.number().min(0),
          disallowanceReason: z.string().optional(),
        }),
      )
      .optional(),
    advancePeriod: z
      .boolean()
      .default(false)
      .describe("When true and certified, move certified cumulative work into Previous applications and reset This period to 0"),
  }),
  handler: ({
    sheetId,
    applicationId,
    status,
    certifiedBy,
    at,
    paymentNoticeDate,
    payLessNoticeDate,
    payLessReason,
    lineOverrides,
    advancePeriod,
  }) => {
    const target = resolveSovSheet(sheetId);
    if (!target || !target.sov) return { error: "No Schedule of Values sheet found in this project." };
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const ev = evaluateSovSheet(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    const apps = target.sov.applications;
    const app = applicationId
      ? apps.find((a) => String(a.id) === applicationId)
      : apps[apps.length - 1];
    if (!app) {
      return { error: "No payment application found to certify on this SOV sheet." };
    }

    const updatedApp = certifySovApplication({
      application: app,
      priorApplications: apps,
      releasedFraction: ev.releasedFraction,
      status,
      certifiedBy,
      at,
      paymentNoticeDate: paymentNoticeDate ?? null,
      payLessNoticeDate: payLessNoticeDate ?? null,
      payLessReason,
      lineOverrides,
    });

    s.updateSovConfig(target.id, (prev) => ({
      ...prev,
      applications: prev.applications.map((a) => (a.id === updatedApp.id ? updatedApp : a)),
    }));

    if (advancePeriod && updatedApp.status === "certified") {
      const updates = buildAdvancePeriodUpdates(target, updatedApp);
      if (updates.length > 0) {
        s.applySovCells(
          target.id,
          updates.map((u) => ({
            rowId: u.rowId as RowId,
            colId: u.colId as ColumnId,
            value: u.value as Sheet["rows"][number]["cells"][string],
          })),
        );
      }
    }

    return {
      sheetId: target.id,
      sheetName: target.name,
      direction: ev.direction,
      currency: ev.currency,
      advanced: Boolean(advancePeriod && updatedApp.status === "certified"),
      application: updatedApp,
    };
  },
});

register({
  name: "sov.releaseRetention",
  title: "Release retention milestone",
  summary: "Release held retention at a contract milestone or custom percentage",
  description:
    "Mark an existing stepped retention milestone (e.g. Practical completion 50%, Final completion 100%) as released, or record a custom retention release.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    stepId: z.string().optional().describe("Existing retention milestone id to mark released"),
    releasePercent: z.number().min(0).max(100).optional().describe("Percentage to release when adding a custom release step"),
    label: z.string().optional().describe("Label for a custom retention release step"),
    at: z.string().describe("Release date or ISO timestamp (clock-free)"),
    note: z.string().optional(),
  }),
  handler: ({ sheetId, stepId, releasePercent, label, at, note }) => {
    const target = resolveSovSheet(sheetId);
    if (!target || !target.sov) return { error: "No Schedule of Values sheet found in this project." };
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const ev = evaluateSovSheet(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    try {
      const res = applyRetentionRelease(target.sov, ev, { stepId, releasePercent, label, at, note });
      s.updateSovConfig(target.id, () => res.config);
      return {
        sheetId: target.id,
        sheetName: target.name,
        currency: ev.currency,
        step: res.step,
        releasedFraction: res.releasedFraction,
        releasedAmount: res.releasedAmount,
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  },
});

register({
  name: "sov.export",
  title: "Export Schedule of Values / Pay App",
  summary: "Export an SOV or payment application as US continuation, UK interim valuation, or neutral format",
  description:
    "Export a Schedule of Values or a selected payment application in US continuation (G702/G703-style), UK interim valuation & payment notice, or neutral layout as CSV, XLSX workbook, paginated vector PDF, or finance-boundary JSON.",
  kind: "read",
  params: z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    applicationId: z.string().optional().describe("Optional saved application id; omits for live evaluation"),
    layout: z.enum(SOV_EXPORT_LAYOUTS).default("neutral"),
    format: z.enum(["csv", "xlsx", "json", "pdf"]).default("csv"),
    now: z.number().optional().describe("Epoch milliseconds used as XLSX workbook timestamp (default 0)"),
  }),
  handler: async ({ sheetId, applicationId, layout, format, now }) => {
    const target = resolveSovSheet(sheetId);
    if (!target) return { error: "No Schedule of Values sheet found in this project." };
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const ev = evaluateSovSheet(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    const app = applicationId
      ? ev.applications.find((a) => String(a.id) === applicationId)
      : undefined;
    if (applicationId && !app) {
      return { error: `No payment application "${applicationId}" found on "${target.name}".` };
    }

    const stem = `${target.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sov"}-${layout}`;
    if (format === "pdf") {
      const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { sovToPdfPages }, { pagesToPdf }] =
        await Promise.all([
          import("../../output/faceStore"),
          import("../../output/sovReport"),
          import("../../output/pdf"),
        ]);
      await ensureFamilyLoaded(SHIPPED_FAMILY);
      const { pages } = sovToPdfPages(ev, {
        layout,
        app,
        family: SHIPPED_FAMILY,
        measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
      });
      const bytes = pagesToPdf(pages, { library: faceLibrary() });
      return {
        filename: `${stem}.pdf`,
        mime: "application/pdf",
        artifact: "pdf" as const,
        base64: localBytesToBase64(bytes),
        pages: pages.length,
        layout,
        currency: ev.currency,
      };
    }
    const { exportSovCsv, exportSovJson, exportSovXlsx } = await import("../../io/export/sovExport");
    if (format === "xlsx") {
      const bytes = exportSovXlsx(ev, now ?? 0, layout, app);
      return {
        filename: `${stem}.xlsx`,
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        artifact: "xlsx" as const,
        base64: localBytesToBase64(bytes),
        layout,
        currency: ev.currency,
      };
    }
    if (format === "json") {
      return {
        filename: `${stem}.json`,
        mime: "application/json;charset=utf-8",
        artifact: "json" as const,
        text: exportSovJson(ev, app),
        layout,
        currency: ev.currency,
      };
    }
    return {
      filename: `${stem}.csv`,
      mime: "text/csv;charset=utf-8",
      artifact: "csv" as const,
      text: exportSovCsv(ev, layout, app),
      layout,
      currency: ev.currency,
    };
  },
});

export { NO_ARGS, RETENTION_MILESTONES, SOV_APPLICATION_STATUSES, type SheetId };
