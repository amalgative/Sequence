import { z } from "zod";
import { NO_ARGS, register } from "./context";
import { RETENTION_MILESTONES, SOV_APPLICATION_STATUSES, SOV_CERTIFICATION_STATUSES, SOV_DIRECTIONS, SOV_EXPORT_LAYOUTS, SOV_SUBMISSION_STATUSES, type SheetId } from "../../model";
export { NO_ARGS, RETENTION_MILESTONES, SOV_APPLICATION_STATUSES, type SheetId };

let _implPromise: Promise<typeof import("../impl/sovHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/sovHandlers"));

const _p_project_addSovSheet = z.object({
    name: z.string().min(1).optional().describe("Sheet name; defaults by direction and counterparty"),
    direction: z.enum(SOV_DIRECTIONS).default("outgoing").describe("'outgoing' for Owner Claim Out or 'incoming' for Subcontract Claim In"),
    counterparty: z.string().optional().describe("Owner or subcontractor organisation name"),
    contractRef: z.string().optional().describe("Contract or subcontract reference number"),
    currency: z.string().optional().describe("Three-letter ISO currency code; blank uses project base currency"),
    defaultRetentionPercent: z.number().min(0).max(100).default(10).describe("Contract default retention percentage (0-100)"),
    materialsRetentionPercent: z.number().min(0).max(100).nullable().optional().describe("Optional retention override for stored materials"),
    switchTo: z.boolean().default(true).describe("Switch the active view to the new sheet"),
  });
export type P_project_addSovSheet = z.infer<typeof _p_project_addSovSheet>;
register({
  name: "project.addSovSheet",
  title: "Add Schedule of Values sheet",
  summary: "Create a Schedule of Values sheet for owner claims out or subcontract claims in",
  description:
    "Add an unscheduled Schedule of Values (SOV) sibling sheet configured with item, description, cost code, optional schedule row links, scheduled value, approved changes, previous applications, this period, materials stored, retention rate override, certified amount, and disallowance reason.",
  kind: "mutate",
  params: _p_project_addSovSheet,
  handler: async (args) => (await _impl()).h_project_addSovSheet(args),
});

const _p_sov_summary = z.object({
    sheetId: z.string().optional().describe("Optional SOV sheet id to focus on; omits for portfolio + active/first SOV"),
  });
export type P_sov_summary = z.infer<typeof _p_sov_summary>;
register({
  name: "sov.summary",
  title: "Summarize Schedules of Values",
  summary: "Evaluate owner and subcontract Schedules of Values, retention, and progress gaps",
  description:
    "Evaluate Schedules of Values across the project (both outgoing Owner Claims Out and incoming Subcontract Claims In), surfacing retention held/released, pending change exposure from Change Control, cost-code disagreements, and physical % complete variance.",
  kind: "read",
  params: _p_sov_summary,
  handler: async (args) => (await _impl()).h_sov_summary(args),
});

const _p_sov_configure = z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    direction: z.enum(SOV_DIRECTIONS).optional(),
    counterparty: z.string().optional(),
    contractRef: z.string().optional(),
    currency: z.string().optional(),
    defaultRetentionPercent: z.number().min(0).max(100).optional(),
    materialsRetentionPercent: z.number().min(0).max(100).nullable().optional(),
  });
export type P_sov_configure = z.infer<typeof _p_sov_configure>;
register({
  name: "sov.configure",
  title: "Configure Schedule of Values settings",
  summary: "Update direction, counterparty, contract reference, currency, or retention rates on an SOV sheet",
  description:
    "Update contract metadata and retention percentages on a Schedule of Values sheet.",
  kind: "mutate",
  params: _p_sov_configure,
  handler: async (args) => (await _impl()).h_sov_configure(args),
});

const _p_sov_proposeFromProgress = z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    apply: z.boolean().default(false).describe("False computes and returns the diff only; true writes accepted values to `This period`."),
  });
export type P_sov_proposeFromProgress = z.infer<typeof _p_sov_proposeFromProgress>;
register({
  name: "sov.proposeFromProgress",
  title: "Propose claim from physical progress",
  summary: "Propose period claims derived from linked schedule physical percent complete for review",
  description:
    "Computes `This period` claimed values from `% Complete (Physical)` on linked schedule rows or cost codes without mutating the sheet until `apply: true` is accepted by a human. Stored materials are excluded from physical progress derivation.",
  kind: "mutate",
  guard: "proposal",
  params: _p_sov_proposeFromProgress,
  handler: async (args) => (await _impl()).h_sov_proposeFromProgress(args),
});

const _p_sov_submitApplication = z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    periodLabel: z.string().min(1).describe("Billing period label, e.g. 'Month 04 — Apr 2026'"),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Period end date (YYYY-MM-DD)"),
    status: z.enum(SOV_SUBMISSION_STATUSES).default("submitted"),
    at: z.string().describe("ISO timestamp or YYYY-MM-DD supplied by caller (clock-free model)"),
  });
export type P_sov_submitApplication = z.infer<typeof _p_sov_submitApplication>;
register({
  name: "sov.submitApplication",
  title: "Create or submit payment application",
  summary: "Snapshot current SOV claims into a numbered periodic payment application",
  description:
    "Create a numbered periodic payment application snapshot from the current SOV sheet figures (status `draft` or `submitted`). Pending Change Control items remain separate exposure and are never included.",
  kind: "mutate",
  params: _p_sov_submitApplication,
  handler: async (args) => (await _impl()).h_sov_submitApplication(args),
});

const _p_sov_certifyApplication = z.object({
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
  });
export type P_sov_certifyApplication = z.infer<typeof _p_sov_certifyApplication>;
register({
  name: "sov.certifyApplication",
  title: "Certify payment application",
  summary: "Certify or dispute a payment application with notice dates and disallowances",
  description:
    "Record certification or dispute for a payment application (including assessor, payment notice date, pay-less notice date & reason, and optional per-line certified overrides). Optionally advance `Previous applications` and reset `This period` for the next billing cycle.",
  kind: "mutate",
  params: _p_sov_certifyApplication,
  handler: async (args) => (await _impl()).h_sov_certifyApplication(args),
});

const _p_sov_releaseRetention = z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    stepId: z.string().optional().describe("Existing retention milestone id to mark released"),
    releasePercent: z.number().min(0).max(100).optional().describe("Percentage to release when adding a custom release step"),
    label: z.string().optional().describe("Label for a custom retention release step"),
    at: z.string().describe("Release date or ISO timestamp (clock-free)"),
    note: z.string().optional(),
  });
export type P_sov_releaseRetention = z.infer<typeof _p_sov_releaseRetention>;
register({
  name: "sov.releaseRetention",
  title: "Release retention milestone",
  summary: "Release held retention at a contract milestone or custom percentage",
  description:
    "Mark an existing stepped retention milestone (e.g. Practical completion 50%, Final completion 100%) as released, or record a custom retention release.",
  kind: "mutate",
  params: _p_sov_releaseRetention,
  handler: async (args) => (await _impl()).h_sov_releaseRetention(args),
});

const _p_sov_export = z.object({
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active or first SOV sheet"),
    applicationId: z.string().optional().describe("Optional saved application id; omits for live evaluation"),
    layout: z.enum(SOV_EXPORT_LAYOUTS).default("neutral"),
    format: z.enum(["csv", "xlsx", "json", "pdf"]).default("csv"),
    now: z.number().optional().describe("Epoch milliseconds used as XLSX workbook timestamp (default 0)"),
  });
export type P_sov_export = z.infer<typeof _p_sov_export>;
register({
  name: "sov.export",
  title: "Export Schedule of Values / Pay App",
  summary: "Export an SOV or payment application as US continuation, UK interim valuation, or neutral format",
  description:
    "Export a Schedule of Values or a selected payment application in US continuation (G702/G703-style), UK interim valuation & payment notice, or neutral layout as CSV, XLSX workbook, paginated vector PDF, or finance-boundary JSON.",
  kind: "read",
  params: _p_sov_export,
  handler: async (args) => (await _impl()).h_sov_export(args),
});
