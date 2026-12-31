import { z } from "zod";
import { NO_ARGS, register } from "./context";
import { SHEET_SUMMARY_FIELD_TYPES } from "../../model/sheetSummary";
import { SOV_DIRECTIONS } from "../../model/sov";
import { PIVOT_AGGS } from "../../engine/pivotMatrix";
import { RECONCILE_STRATEGIES } from "../../engine/bimReconciliation";
import { WORKBOOK_MATRIX_TABS, WORKBOOK_PDF_KINDS } from "../../state/workbookMatrixModalStore";

let _implPromise: Promise<typeof import("../impl/spreadsheetHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/spreadsheetHandlers"));

const _p_sheet_setSummaryField = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  type: z.enum(SHEET_SUMMARY_FIELD_TYPES).optional(),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  description: z.string().optional(),
  locked: z.boolean().optional(),
});
export type P_sheet_setSummaryField = z.infer<typeof _p_sheet_setSummaryField>;
register({
  name: "sheet.setSummaryField",
  title: "Set sheet summary variable",
  summary: "Create or update a sheet-level named variable ([Name]#) usable in any formula",
  description: "Upserts a Sheet Summary field (scalar or =formula) on the active sheet in one undo step.",
  kind: "mutate",
  params: _p_sheet_setSummaryField,
  handler: async (args) => (await _impl()).h_sheet_setSummaryField(args),
});

const _p_sheet_deleteSummaryField = z.object({
  nameOrId: z.string().min(1),
});
export type P_sheet_deleteSummaryField = z.infer<typeof _p_sheet_deleteSummaryField>;
register({
  name: "sheet.deleteSummaryField",
  title: "Delete sheet summary variable",
  summary: "Remove a sheet-level named summary variable by id or name",
  description: "Deletes a Sheet Summary field from the active sheet in one undo step.",
  kind: "mutate",
  params: _p_sheet_deleteSummaryField,
  handler: async (args) => (await _impl()).h_sheet_deleteSummaryField(args),
});

register({
  name: "sheet.listSummaryFields",
  title: "List sheet summary variables",
  summary: "Return all sheet-level named variables and their evaluated formula values",
  description: "Lists all Sheet Summary fields on the active sheet with raw values, computed formula values, and any errors.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_sheet_listSummaryFields(),
});

const _p_spreadsheet_openMatrix = z.object({
  tab: z.enum(WORKBOOK_MATRIX_TABS).optional(),
});
export type P_spreadsheet_openMatrix = z.infer<typeof _p_spreadsheet_openMatrix>;
register({
  name: "spreadsheet.openMatrix",
  title: "Open 5D Pivot, Bid Leveling & Goal Seek…",
  summary: "Open the interactive Pivot Matrix, Subcontractor Bid Leveling, and Goal-Seek studio",
  description: "Opens the Workbook Matrix modal on the requested tab (pivot, bidLeveling, or goalSeek).",
  kind: "read",
  params: _p_spreadsheet_openMatrix,
  handler: async (args) => (await _impl()).h_spreadsheet_openMatrix(args),
});

const _p_spreadsheet_computePivot = z.object({
  rowField: z.string().min(1),
  colField: z.string().optional(),
  valueField: z.string().optional(),
  agg: z.enum(PIVOT_AGGS).default("sum"),
  includeSummaryRows: z.boolean().default(false),
});
export type P_spreadsheet_computePivot = z.infer<typeof _p_spreadsheet_computePivot>;
register({
  name: "spreadsheet.computePivot",
  title: "Compute 2D pivot matrix",
  summary: "Compute a 2D cross-tab pivot rollup and CSV export over the active sheet",
  description: "Aggregates rows by rowField and optional colField using sum, count, average, min, or max over valueField.",
  kind: "read",
  params: _p_spreadsheet_computePivot,
  handler: async (args) => (await _impl()).h_spreadsheet_computePivot(args),
});

const _p_spreadsheet_goalSeek = z.object({
  targetRowId: z.string().optional(),
  targetColumnId: z.string().optional(),
  targetSummaryField: z.string().optional(),
  goal: z.number(),
  variableRowId: z.string().optional(),
  variableColumnId: z.string().optional(),
  variableSummaryField: z.string().optional(),
  apply: z.boolean().default(false),
});
export type P_spreadsheet_goalSeek = z.infer<typeof _p_spreadsheet_goalSeek>;
register({
  name: "spreadsheet.goalSeek",
  title: "Goal Seek target solver",
  summary: "Solve a numeric variable or summary field so a formula hits a target total",
  description: "Finds the variable value that makes the target formula equal goal; writes it in one undo step when apply is true.",
  kind: "mutate",
  params: _p_spreadsheet_goalSeek,
  handler: async (args) => (await _impl()).h_spreadsheet_goalSeek(args),
});

const _p_bid_analyzeLeveling = z.object({
  baselineColumn: z.string().optional(),
  bidderColumns: z.array(z.string()).optional(),
  autoPlugScopeGaps: z.boolean().default(true),
  outlierThresholdPct: z.number().positive().default(15),
  divisionAwards: z.record(z.string(), z.string()).optional(),
});
export type P_bid_analyzeLeveling = z.infer<typeof _p_bid_analyzeLeveling>;
register({
  name: "bid.analyzeLeveling",
  title: "Analyze subcontractor bid leveling",
  summary: "Compare bidders against baseline, plug scope gaps, and flag >15% outliers",
  description: "Evaluates subcontractor bids against Estimator Baseline, auto-plugs scope gaps, flags outliers, and ranks bidders.",
  kind: "read",
  params: _p_bid_analyzeLeveling,
  handler: async (args) => (await _impl()).h_bid_analyzeLeveling(args),
});

const _p_bid_promoteToSov = z.object({
  sheetName: z.string().optional(),
  direction: z.enum(SOV_DIRECTIONS).default("incoming"),
  baselineColumn: z.string().optional(),
  bidderColumns: z.array(z.string()).optional(),
  autoPlugScopeGaps: z.boolean().default(true),
  outlierThresholdPct: z.number().positive().default(15),
  divisionAwards: z.record(z.string(), z.string()).optional(),
});
export type P_bid_promoteToSov = z.infer<typeof _p_bid_promoteToSov>;
register({
  name: "bid.promoteToSov",
  title: "Promote leveled bids to SOV",
  summary: "Create a Schedule of Values sheet from selected winning subcontractor bids",
  description: "Creates an SOV sheet populated with each awarded CSI line item, Scheduled Value, and Winning Bidder in one undo step.",
  kind: "mutate",
  params: _p_bid_promoteToSov,
  handler: async (args) => (await _impl()).h_bid_promoteToSov(args),
});

const _p_bid_promoteToSchedule = z.object({
  sheetName: z.string().optional(),
  baselineColumn: z.string().optional(),
  bidderColumns: z.array(z.string()).optional(),
  autoPlugScopeGaps: z.boolean().default(true),
  outlierThresholdPct: z.number().positive().default(15),
  divisionAwards: z.record(z.string(), z.string()).optional(),
});
export type P_bid_promoteToSchedule = z.infer<typeof _p_bid_promoteToSchedule>;
register({
  name: "bid.promoteToSchedule",
  title: "Promote leveled bids to schedule",
  summary: "Create a cost-loaded construction schedule from winning subcontractor bids",
  description: "Creates a scheduled sheet grouped by CSI division with Fixed Cost and Subcontractor populated from winning leveled bids.",
  kind: "mutate",
  params: _p_bid_promoteToSchedule,
  handler: async (args) => (await _impl()).h_bid_promoteToSchedule(args),
});

const _p_bid_stampAwardsToSheet = z.object({
  baselineColumn: z.string().optional(),
  bidderColumns: z.array(z.string()).optional(),
  autoPlugScopeGaps: z.boolean().default(true),
  outlierThresholdPct: z.number().positive().default(15),
  divisionAwards: z.record(z.string(), z.string()).optional(),
});
export type P_bid_stampAwardsToSheet = z.infer<typeof _p_bid_stampAwardsToSheet>;
register({
  name: "bid.stampAwardsToSheet",
  title: "Stamp winning awards to sheet",
  summary: "Write Awarded Bidder and Awarded Amount columns onto the active Bid-Leveling sheet",
  description:
    "Evaluates leveled subcontractor quotes and stamps Awarded Bidder and Awarded Amount columns (plus Apparent Low Bidder and Selected Split Award summary fields) onto the active sheet in one undo step so companion takeoff apps can pull awards back.",
  kind: "mutate",
  params: _p_bid_stampAwardsToSheet,
  handler: async (args) => (await _impl()).h_bid_stampAwardsToSheet(args),
});

const _p_payApp_advancePeriod = z.object({
  sheetId: z.string().optional(),
  nextPeriodDate: z.string().optional(),
});
export type P_payApp_advancePeriod = z.infer<typeof _p_payApp_advancePeriod>;
register({
  name: "payApp.advancePeriod",
  title: "Close & Advance Pay Period",
  summary: "Snapshot the current AIA Pay Application as a locked tab and roll Previous + This Period forward",
  description:
    "Freezes the current G703 Continuation period into a locked Pay App archive tab, rolls Previous Application + This Period into Previous Application, resets This Period to zero while preserving row keys, and increments Application No.",
  kind: "mutate",
  params: _p_payApp_advancePeriod,
  handler: async (args) => (await _impl()).h_payApp_advancePeriod(args),
});

const _p_bim_analyzeReconciliation = z.object({
  qty2dColumn: z.string().optional(),
  qty3dColumn: z.string().optional(),
  tolerancePct: z.number().min(0).default(5),
  defaultStrategy: z.enum(RECONCILE_STRATEGIES).default("max"),
  lineChoices: z.record(z.string(), z.enum(RECONCILE_STRATEGIES)).optional(),
});
export type P_bim_analyzeReconciliation = z.infer<typeof _p_bim_analyzeReconciliation>;
register({
  name: "bim.analyzeReconciliation",
  title: "Analyze 2D vs 3D quantity reconciliation",
  summary: "Compare 2D Redline takeoff quantities against 3D Draft BIM quantities and flag variances",
  description:
    "Evaluates 2D takeoff vs 3D BIM quantity deltas grouped by spaceId and CSI code, flags lines exceeding tolerancePct, and computes reconciled quantities.",
  kind: "read",
  params: _p_bim_analyzeReconciliation,
  handler: async (args) => (await _impl()).h_bim_analyzeReconciliation(args),
});

const _p_bim_applyReconciliation = _p_bim_analyzeReconciliation.extend({
  targetColumn: z.string().default("Reconciled Qty"),
});
export type P_bim_applyReconciliation = z.infer<typeof _p_bim_applyReconciliation>;
register({
  name: "bim.applyReconciliation",
  title: "Apply 2D vs 3D reconciled quantities",
  summary: "Write chosen 2D/3D/MAX/Average reconciled quantities to the active sheet in one undo step",
  description:
    "Provisions or updates the target reconciled quantity column on the active sheet in one undo step without modifying locked 2D or 3D source columns.",
  kind: "mutate",
  params: _p_bim_applyReconciliation,
  handler: async (args) => (await _impl()).h_bim_applyReconciliation(args),
});

const _p_spreadsheet_exportPdf = z.object({
  kind: z.enum(WORKBOOK_PDF_KINDS).default("payApp"),
  rowField: z.string().optional(),
  colField: z.string().optional(),
  valueField: z.string().optional(),
  agg: z.enum(PIVOT_AGGS).default("sum"),
  baselineColumn: z.string().optional(),
  autoPlugScopeGaps: z.boolean().default(true),
  outlierThresholdPct: z.number().positive().default(15),
  divisionAwards: z.record(z.string(), z.string()).optional(),
  qty2dColumn: z.string().optional(),
  qty3dColumn: z.string().optional(),
  tolerancePct: z.number().min(0).optional(),
  defaultStrategy: z.enum(RECONCILE_STRATEGIES).optional(),
  lineChoices: z.record(z.string(), z.enum(RECONCILE_STRATEGIES)).optional(),
});
export type P_spreadsheet_exportPdf = z.infer<typeof _p_spreadsheet_exportPdf>;
register({
  name: "spreadsheet.exportPdf",
  title: "Export 5D workbook report (PDF)…",
  summary: "Generate a vector PDF for AIA Pay Application, Bid Leveling, or Pivot Matrix",
  description:
    "Renders a paginated vector PDF for the active 5D workbook (payApp, bidLeveling, or pivot) returning base64 PDF bytes and page count.",
  kind: "read",
  params: _p_spreadsheet_exportPdf,
  handler: async (args) => (await _impl()).h_spreadsheet_exportPdf(args),
});

register({
  name: "spreadsheet.toggleShowFormulas",
  title: "Toggle Show Formulas",
  summary: "Switch grid cells between evaluated values and raw formula expressions",
  description: "Toggles formula display mode across the spreadsheet grid without modifying cell contents.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_spreadsheet_toggleShowFormulas(),
});

const _p_spreadsheet_saveScenario = z.object({
  name: z.string().min(1).describe("Scenario name (e.g. Base Bid, VE Package A)"),
  note: z.string().optional().describe("Optional scenario description"),
});
export type P_spreadsheet_saveScenario = z.infer<typeof _p_spreadsheet_saveScenario>;
register({
  name: "spreadsheet.saveScenario",
  title: "Save 5D VE scenario snapshot",
  summary: "Snapshot current editable Sheet Summary variables as a named What-If / VE scenario",
  description:
    "Captures the active sheet's editable scalar Sheet Summary variables (such as OH&P %, Contingency %, and Add/Deduct Alternate toggles) into a reusable VE scenario without altering live formula KPIs.",
  kind: "mutate",
  params: _p_spreadsheet_saveScenario,
  handler: async (args) => (await _impl()).h_spreadsheet_saveScenario(args),
});

const _p_spreadsheet_applyScenario = z.object({
  id: z.string().min(1).describe("Scenario id or name to apply"),
});
export type P_spreadsheet_applyScenario = z.infer<typeof _p_spreadsheet_applyScenario>;
register({
  name: "spreadsheet.applyScenario",
  title: "Apply 5D VE scenario snapshot",
  summary: "Apply a saved VE scenario's summary variables to the active sheet in one undo step",
  description:
    "Writes a saved VE scenario's scalar summary values onto the active sheet's Sheet Summary block so every downstream formula recalculates immediately.",
  kind: "mutate",
  params: _p_spreadsheet_applyScenario,
  handler: async (args) => (await _impl()).h_spreadsheet_applyScenario(args),
});

const _p_spreadsheet_deleteScenario = z.object({
  id: z.string().min(1).describe("Scenario id or name to delete"),
});
export type P_spreadsheet_deleteScenario = z.infer<typeof _p_spreadsheet_deleteScenario>;
register({
  name: "spreadsheet.deleteScenario",
  title: "Delete 5D VE scenario snapshot",
  summary: "Remove a saved VE scenario from the active sheet",
  description: "Deletes a saved VE scenario by id or name from the active sheet's scenario list.",
  kind: "mutate",
  params: _p_spreadsheet_deleteScenario,
  handler: async (args) => (await _impl()).h_spreadsheet_deleteScenario(args),
});

register({
  name: "spreadsheet.compareScenarios",
  title: "Compare 5D VE scenarios",
  summary: "Evaluate all saved VE scenarios side by side against the live sheet",
  description:
    "Evaluates the live sheet and every saved Sheet Summary VE scenario across the workbook's formula graph, returning inputs, computed KPI totals, and dollar/percent deltas.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_spreadsheet_compareScenarios(),
});

register({
  name: "spreadsheet.audit5d",
  title: "Audit 5D workbook formulas and variances",
  summary: "Audit formula errors, circular references, 2D vs 3D quantity variances, and bid-leveling outliers",
  description:
    "Runs a grounded 5D estimating health check on the active workbook and returns a readiness score and markdown summary.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_spreadsheet_audit5d(),
});

const _p_spreadsheet_proposeVePlan = z.object({
  targetBudget: z.number().positive().optional().describe("Optional target budget for Goal-Seek markup sensitivity"),
});
export type P_spreadsheet_proposeVePlan = z.infer<typeof _p_spreadsheet_proposeVePlan>;
register({
  name: "spreadsheet.proposeVePlan",
  title: "Propose 5D VE savings plan",
  summary: "Analyze VE scenario deltas and Goal-Seek markup adjustments to hit a target budget",
  description:
    "Evaluates live summary totals, saved VE scenarios, and Goal-Seek sensitivity on editable markup/contingency variables without mutating the sheet.",
  kind: "read",
  params: _p_spreadsheet_proposeVePlan,
  handler: async (args) => (await _impl()).h_spreadsheet_proposeVePlan(args),
});

register({
  name: "spreadsheet.draftPayAppSummary",
  title: "Draft AIA G702/G703 certification summary",
  summary: "Summarize Period #N payment claims, retainage, and Record SOV handoff readiness",
  description:
    "Builds an executive certification summary from the active 5D AIA G702/G703 Pay Application workbook.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_spreadsheet_draftPayAppSummary(),
});
