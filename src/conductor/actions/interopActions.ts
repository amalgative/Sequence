import { z } from "zod";
import { NO_ARGS, register } from "./context";
import {
  RECORD_DELAY_REVIEW_STATUSES,
  RECORD_SOV_HANDOFF_STATUSES,
  RECORD_TIME_FEED_MODES,
} from "../../model/interop";
import { SOV_DIRECTIONS } from "../../model/sov";
import { COMPANION_SOURCE_APPS } from "../../model/suiteInterop";
import { SHEET_SUMMARY_FIELD_TYPES } from "../../model/sheetSummary";

let _implPromise: Promise<typeof import("../impl/interopHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/interopHandlers"));

const _p_interop_setTimeFeedMode = z.object({
    mode: z.enum(RECORD_TIME_FEED_MODES).describe("Feed mode: off, suggest, or automatic"),
  });
export type P_interop_setTimeFeedMode = z.infer<typeof _p_interop_setTimeFeedMode>;
register({
  name: "interop.setTimeFeedMode",
  title: "Set approved hours feed mode",
  summary: "Choose whether approved time entries update schedule progress as suggestions or automatically",
  description:
    "Controls how approved hours imported from a paired time-capture app feed the schedule: off (cost only), suggest (returns a diff without editing cells), or automatic (writes Units % complete and remaining duration without touching physical progress).",
  kind: "mutate",
  params: _p_interop_setTimeFeedMode,
  handler: async (args) => (await _impl()).h_interop_setTimeFeedMode(args),
});

register({
  name: "interop.exportRecordTimeCsv",
  title: "Export recorded timesheets CSV",
  summary: "Export tasks with Units %, Physical %, Remaining Duration, and Actual Cost as CSV",
  description:
    "Serialize the active sheet's time-capture metrics (Units % Complete, Physical % Complete, Remaining Duration, and Actual Cost) into RFC 4180 CSV.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_interop_exportRecordTimeCsv(),
});

const _p_interop_importRecordTime = z.object({
    payload: z.string().min(1).describe("JSON approved hours payload"),
    apply: z.boolean().optional().describe("When true in suggest mode, applies the proposed cell updates"),
  });
export type P_interop_importRecordTime = z.infer<typeof _p_interop_importRecordTime>;
register({
  name: "interop.importRecordTime",
  title: "Import approved hours",
  summary: "Preview or apply approved hours against schedule Units % complete and remaining duration",
  description:
    "Reads an approved hours payload from a paired time-capture app. In suggest mode, returns the proposed Units % complete and remaining duration changes without writing cells unless apply is true. In automatic mode, writes Units % complete and remaining duration directly and never alters physical % complete.",
  kind: "mutate",
  guard: "proposal",
  params: _p_interop_importRecordTime,
  handler: async (args) => (await _impl()).h_interop_importRecordTime(args),
});

const _p_interop_importChangeFragnet = z.object({
    payload: z.string().min(1).describe("JSON change-order fragnet payload"),
    at: z.string().optional().describe("ISO timestamp for scenario creation and impact record"),
  });
export type P_interop_importChangeFragnet = z.infer<typeof _p_interop_importChangeFragnet>;
register({
  name: "interop.importChangeFragnet",
  title: "Import a change fragnet into a scenario",
  summary: "Model an external change-order delay fragnet inside a sandboxed scenario first",
  description:
    "Validates a change-order fragnet payload, creates a scenario fork without changing the live schedule, inserts and splices the fragnet at the attachment row, and reports the before and after project finish impact.",
  kind: "mutate",
  guard: "proposal",
  params: _p_interop_importChangeFragnet,
  handler: async (args) => (await _impl()).h_interop_importChangeFragnet(args),
});

const _p_interop_exportSovHandoff = z.object({
    sheetId: z.string().optional().describe("Target SOV or AIA G703 Continuation sheet id; defaults to the active sheet or matching project tab"),
    applicationId: z.string().optional().describe("Specific payment application id; defaults to the latest application"),
    status: z.enum(RECORD_SOV_HANDOFF_STATUSES).optional().describe("Optional handoff status override for 5D Pay App workbooks (defaults to draft)"),
  });
export type P_interop_exportSovHandoff = z.infer<typeof _p_interop_exportSovHandoff>;
register({
  name: "interop.exportSovHandoff",
  title: "Export payment certification handoff",
  summary: "Serialize a Schedule of Values payment application for companion document handover",
  description:
    "Builds a validated JSON payment application handoff containing line progress, stored materials, retainage, and status capped at draft, submitted, or certified.",
  kind: "read",
  params: _p_interop_exportSovHandoff,
  handler: async (args) => (await _impl()).h_interop_exportSovHandoff(args),
});

const _p_interop_linkDocument = z.object({
    rowId: z.string().min(1).describe("Target row id"),
    title: z.string().min(1).describe("Document title or drawing number"),
    url: z.string().optional().describe("Document link URL"),
    recordDocumentId: z.string().optional().describe("Companion document register identifier, when connected"),
    issuedDate: z.string().nullable().optional().describe("YYYY-MM-DD issue date, or null when not yet issued"),
    requiredByDate: z.string().optional().describe("YYYY-MM-DD required-on-site date"),
    revision: z.string().optional().describe("Revision label"),
  });
export type P_interop_linkDocument = z.infer<typeof _p_interop_linkDocument>;
register({
  name: "interop.linkDocument",
  title: "Link a document to a row",
  summary: "Attach a document register reference or plain URL to a task for days-of-cover checks",
  description:
    "Links an external drawing or submittal reference to a row so days-of-cover can be checked against its scheduled start date. Links without a register document id work as plain URLs.",
  kind: "mutate",
  params: _p_interop_linkDocument,
  handler: async (args) => (await _impl()).h_interop_linkDocument(args),
});

const _p_interop_checkLinks = z.object({
    today: z.string().optional().describe("YYYY-MM-DD evaluation date; defaults to today"),
  });
export type P_interop_checkLinks = z.infer<typeof _p_interop_checkLinks>;
register({
  name: "interop.checkLinks",
  title: "Check cross-app links and days of cover",
  summary: "Audit bound model quantities, document days of cover, and schedule status readiness",
  description:
    "Checks all cross-app links on the active sheet: counts out-of-date model quantities without altering accepted values, summarizes document links (including plain URL fallbacks and at-risk or late days of cover), and reports schedule status export readiness.",
  kind: "read",
  params: _p_interop_checkLinks,
  handler: async (args) => (await _impl()).h_interop_checkLinks(args),
});

const _p_interop_updateDocumentLink = z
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
    .strict();
export type P_interop_updateDocumentLink = z.infer<typeof _p_interop_updateDocumentLink>;
register({
  name: "interop.updateDocumentLink",
  title: "Update a linked document",
  summary: "Edit title, URL, revision, required-by date, issue date or register link id on a linked document",
  description:
    "Updates fields on an existing document link attached to a row and recomputes its days-of-cover status.",
  kind: "mutate",
  params: _p_interop_updateDocumentLink,
  handler: async (args) => (await _impl()).h_interop_updateDocumentLink(args),
});

const _p_interop_unlinkDocument = z
    .object({
      rowId: z.string().min(1),
      linkId: z.string().min(1),
    })
    .strict();
export type P_interop_unlinkDocument = z.infer<typeof _p_interop_unlinkDocument>;
register({
  name: "interop.unlinkDocument",
  title: "Remove a linked document",
  summary: "Detach a linked document from its task row",
  description: "Removes a linked document reference from a row. One undo step restores it.",
  kind: "mutate",
  params: _p_interop_unlinkDocument,
  handler: async (args) => (await _impl()).h_interop_unlinkDocument(args),
});

const _p_interop_importRedlineMarkups = z.object({
    payload: z.string().min(1).describe("Redline markups JSON or CSV string"),
    sourceDoc: z.string().optional().describe("Source PDF filename or URL"),
    target: z
      .enum(["newKanbanSheet", "active", "moodboard"])
      .default("newKanbanSheet")
      .describe("Create a new Kanban Punch List sheet, append to the active sheet, or pin onto the active Design Board"),
    sheetName: z.string().optional().describe("Optional sheet name when creating a new Kanban sheet"),
  });
export type P_interop_importRedlineMarkups = z.infer<typeof _p_interop_importRedlineMarkups>;
register({
  name: "interop.importRedlineMarkups",
  title: "Import Redline markups",
  summary: "Import Amalgative Redline JSON or CSV markups into a punch-list sheet or active sheet",
  description:
    "Parses Amalgative Redline markups (JSON MarkupsPayload or CSV export) and creates tracked punch-list rows with status, tags, author, page, and comments.",
  kind: "mutate",
  params: _p_interop_importRedlineMarkups,
  handler: async (args) => (await _impl()).h_interop_importRedlineMarkups(args),
});

const _p_interop_importRedlineTakeoff = z.object({
    payload: z.string().min(1).describe("Redline takeoff JSON or CSV string"),
    sheetName: z.string().optional().describe("Optional group label when all items share no space"),
    target: z
      .enum(["active", "moodboard"])
      .default("active")
      .describe("Insert rows into the active view or pin each takeoff card onto the active Design Board"),
  });
export type P_interop_importRedlineTakeoff = z.infer<typeof _p_interop_importRedlineTakeoff>;
register({
  name: "interop.importRedlineTakeoff",
  title: "Import Redline takeoff quantities",
  summary: "Import Amalgative Redline quantity takeoff items into structured rows",
  description:
    "Parses Amalgative Redline quantity takeoff JSON or CSV and inserts rows with Quantity, Unit, Metric, Space, and Notes columns (grouping under space summary rows when multiple spaces exist).",
  kind: "mutate",
  params: _p_interop_importRedlineTakeoff,
  handler: async (args) => (await _impl()).h_interop_importRedlineTakeoff(args),
});

const _p_interop_importDraftPublishList = z.object({
    payload: z.string().min(1).describe(".amdpub JSON text"),
    target: z
      .enum(["newSheet", "active", "moodboard"])
      .default("active")
      .describe("Import into a new sheet, the active sheet, or pin onto the active Design Board"),
    sheetName: z.string().optional().describe("Optional sheet name when target is newSheet"),
    refreshExisting: z
      .boolean()
      .default(true)
      .describe("When target is active, update matching rows in place by Sheet Number or Drawing File instead of adding duplicates"),
  });
export type P_interop_importDraftPublishList = z.infer<typeof _p_interop_importDraftPublishList>;
register({
  name: "interop.importDraftPublishList",
  title: "Import Draft publish list (.amdpub)",
  summary: "Import an Amalgative Draft .amdpub sheet set into deliverables rows with document links",
  description:
    "Parses an Amalgative Draft publish list (.amdpub JSON), inserts deliverables rows for enabled sheets, and attaches DocumentLink entries for days-of-cover tracking.",
  kind: "mutate",
  params: _p_interop_importDraftPublishList,
  handler: async (args) => (await _impl()).h_interop_importDraftPublishList(args),
});

const _p_interop_importDraftSubmittalZip = z.object({
    base64: z.string().min(1).describe("Base64-encoded Draft submittal .zip archive"),
    target: z.enum(["default", "moodboard"]).default("default").describe("Import into the active sheet or also pin cards onto the Design Board"),
  });
export type P_interop_importDraftSubmittalZip = z.infer<typeof _p_interop_importDraftSubmittalZip>;
register({
  name: "interop.importDraftSubmittalZip",
  title: "Import Draft submittal ZIP",
  summary: "Import an Amalgative Draft submittal package (.zip) into tracked submittal rows and optionally pin onto the Design Board",
  description:
    "Parses a Draft `amalgative-submittal-package` v1 ZIP archive, creates or updates submittal rows for each sheet in `sheets-index.csv` (enriching revision/issued dates from `submittal-log.csv`), attaches DocumentLink records, and optionally frames the imported cards on the active Design Board.",
  kind: "mutate",
  params: _p_interop_importDraftSubmittalZip,
  handler: async (args) => (await _impl()).h_interop_importDraftSubmittalZip(args),
});

const _p_interop_exportDraftPublishList = z.object({
    name: z.string().optional().describe("Publish list name; defaults to the active sheet name"),
    pdfPath: z.string().optional().describe("Output PDF filename for the Draft batch job"),
  });
export type P_interop_exportDraftPublishList = z.infer<typeof _p_interop_exportDraftPublishList>;
register({
  name: "interop.exportDraftPublishList",
  title: "Export Draft publish list (.amdpub)",
  summary: "Build an Amalgative Draft .amdpub publish list from rows with drawing links or Drawing File cells",
  description:
    "Collects rows on the active sheet that carry a Drawing File column or linked CAD/drawing documents and emits a valid Amalgative Draft v1 .amdpub JSON publish list.",
  kind: "read",
  params: _p_interop_exportDraftPublishList,
  handler: async (args) => (await _impl()).h_interop_exportDraftPublishList(args),
});

const _p_documents_exportIndexCsv = z.object({
    search: z.string().optional(),
    category: z.enum(["all", "image", "pdf", "drawing", "doc", "link"]).default("all"),
  });
export type P_documents_exportIndexCsv = z.infer<typeof _p_documents_exportIndexCsv>;
register({
  name: "documents.exportIndexCsv",
  title: "Export documents & attachments register (CSV)…",
  summary: "Export all linked documents, drawings, submittals, and row file attachments as RFC-4180 CSV",
  description:
    "Builds a project document and attachment register combining linked documents (with days-of-cover status) and row file attachments. Supports optional `search` and `category` filters.",
  kind: "read",
  params: _p_documents_exportIndexCsv,
  handler: async (args) => (await _impl()).h_documents_exportIndexCsv(args),
});

const _p_interop_exportSubmittalIndex = z.object({
    format: z.enum(["pdf", "csv"]).default("pdf"),
  });
export type P_interop_exportSubmittalIndex = z.infer<typeof _p_interop_exportSubmittalIndex>;
register({
  name: "interop.exportSubmittalIndex",
  title: "Export cross-sheet Submittal Package Index…",
  summary: "Export multi-sheet Submittal Package Index (11×17 PDF cover sheet or CSV)",
  description:
    "Aggregates linked Draft drawings (.amdr/.amdpub), Redline PDFs, revision tags, Design Board approval stamps, and deliverable dates across all sheets into an architectural 11×17 PDF cover index or CSV.",
  kind: "read",
  params: _p_interop_exportSubmittalIndex,
  handler: async (args) => (await _impl()).h_interop_exportSubmittalIndex(args),
});

const _p_interop_refreshDocumentRevision = z.object({
    rowId: z.string().min(1),
    linkId: z.string().optional(),
    attachmentId: z.string().optional(),
    newName: z.string().min(1),
    newRevision: z.string().min(1),
    newUrl: z.string().optional(),
    issuedDate: z.string().optional(),
    mediaDataUrl: z.string().optional(),
    mediaMime: z.string().optional(),
  });
export type P_interop_refreshDocumentRevision = z.infer<typeof _p_interop_refreshDocumentRevision>;
register({
  name: "interop.refreshDocumentRevision",
  title: "Refresh document or drawing revision",
  summary: "Update a linked document or attachment to a newer revision detected in the watched folder and log history",
  description:
    "Updates the target document link revision/title/issuedDate (or renames the attachment) to match a newer file revision found in the project folder, then posts a timestamped revision-history comment on the row in one undo step.",
  kind: "mutate",
  params: _p_interop_refreshDocumentRevision,
  handler: async (args) => (await _impl()).h_interop_refreshDocumentRevision(args),
});

const _p_interop_exportTransmittalPdf = z.object({
    transmittalNo: z.string().optional(),
    to: z.string().optional(),
    attention: z.string().optional(),
    purpose: z.enum(["approval", "review", "construction", "information", "requested"]).default("review"),
    remarks: z.string().optional(),
    referenceUrl: z.string().optional(),
    size: z.enum(["letter", "11x17 landscape"]).default("11x17 landscape"),
    logToSheet: z.boolean().default(true),
  });
export type P_interop_exportTransmittalPdf = z.infer<typeof _p_interop_exportTransmittalPdf>;
register({
  name: "interop.exportTransmittalPdf",
  title: "Export formal transmittal cover sheet (PDF)",
  summary: "Generate a formal Letter of Transmittal PDF with purpose checkboxes, vector QR code, and drawing revision table",
  description:
    "Compiles all linked Draft/Redline drawings and attached PDFs across the project into a formal architectural Letter of Transmittal cover sheet PDF, inheriting Studio Brand Kit defaults, embedding a vector QR code and logo, and optionally logging the issue to a Transmittal Log sheet.",
  kind: "mutate",
  params: _p_interop_exportTransmittalPdf,
  handler: async (args) => (await _impl()).h_interop_exportTransmittalPdf(args),
});

const _p_interop_exportSubmittalPackageZip = z.object({
    transmittalNo: z.string().optional(),
    to: z.string().optional(),
    purpose: z.enum(["approval", "review", "construction", "information", "requested"]).default("review"),
    remarks: z.string().optional(),
    includeSheetsPdf: z.boolean().default(true),
    includeTransmittalPdf: z.boolean().default(true),
  });
export type P_interop_exportSubmittalPackageZip = z.infer<typeof _p_interop_exportSubmittalPackageZip>;
register({
  name: "interop.exportSubmittalPackageZip",
  title: "Export review / submittal package ZIP",
  summary: "Export a Draft/Redline-compatible submittal package ZIP with logs, finishes, and PDFs",
  description:
    "Compiles project submittal entries, composed Design Board sheets, Finish / FF&E Schedule CSV, and optional Transmittal Cover / Design Board PDFs into a deterministic `amalgative-submittal-package` v1 ZIP archive that round-trips cleanly with Draft and Redline.",
  kind: "read",
  params: _p_interop_exportSubmittalPackageZip,
  handler: async (args) => (await _impl()).h_interop_exportSubmittalPackageZip(args),
});

const _p_interop_importAmspec = z.object({
    json: z.string().min(1).describe("Raw .amspec or SpecManifest JSON text"),
    seedMaterials: z.boolean().default(true).describe("Add mapped finish/product items to the Material & Finish Library"),
    seedDocuments: z.boolean().default(true).describe("Add active submittal requirements or assigned sections to the active sheet"),
  });
export type P_interop_importAmspec = z.infer<typeof _p_interop_importAmspec>;
register({
  name: "interop.importAmspec",
  title: "Import .amspec / SpecManifest",
  summary: "Import a Draft or Record .amspec / SpecManifest JSON file into Documents Register and Material Library",
  description:
    "Parses an `amalgative-spec` v1 or `amalgative-spec-manifest` v1 JSON payload, optionally seeds active submittal requirements into tracked rows with DocumentLink records (one undo step), and optionally adds mapped materials into the workspace Material & Finish Library.",
  kind: "mutate",
  params: _p_interop_importAmspec,
  handler: async (args) => (await _impl()).h_interop_importAmspec(args),
});

const _p_interop_importRecordBundle = z.object({
    payload: z.string().min(1).describe("JSON SequenceExportBundle exported by Amalgative Record"),
    applyHours: z.boolean().default(false).describe("When true in suggest mode, applies Units % Complete and remaining duration"),
    targetRowId: z.string().optional().describe("Fallback row id for unlinked Record documents"),
    importDocuments: z.boolean().default(true).describe("Attach or refresh Record DocumentLink entries"),
    importDelays: z.boolean().default(true).describe("Queue Record daily-log delay items for review"),
    importCostSummary: z.boolean().default(true).describe("Write read-only Record Budget / Committed / Actual reference columns"),
  });
export type P_interop_importRecordBundle = z.infer<typeof _p_interop_importRecordBundle>;
register({
  name: "interop.importRecordBundle",
  title: "Import Amalgative Record bundle",
  summary: "Consume Record JSON bundle: hours, links, delay queue, and read-only costs",
  description:
    "Parses a Record `SequenceExportBundle` JSON file (`buildSequenceExport`). Feeds approved hours into Units % Complete only (never Physical % Complete), links companion documents, queues daily-log delays for review without auto-editing logic, and populates locked read-only Record Budget / Committed / Actual reference columns.",
  kind: "mutate",
  guard: "proposal",
  params: _p_interop_importRecordBundle,
  handler: async (args) => (await _impl()).h_interop_importRecordBundle(args),
});

const _p_interop_updateRecordDelayStatus = z.object({
    recordId: z.string().min(1).describe("Record daily log identifier"),
    status: z.enum(RECORD_DELAY_REVIEW_STATUSES).describe("New review status"),
    note: z.string().optional().describe("Optional reviewer note"),
  });
export type P_interop_updateRecordDelayStatus = z.infer<typeof _p_interop_updateRecordDelayStatus>;
register({
  name: "interop.updateRecordDelayStatus",
  title: "Review queued Record delay",
  summary: "Mark a queued Record daily-log delay entry pending, reviewed, or dismissed",
  description:
    "Updates the review status and optional note on a Record daily-log delay item queued in this sheet without modifying schedule tasks or durations.",
  kind: "mutate",
  params: _p_interop_updateRecordDelayStatus,
  handler: async (args) => (await _impl()).h_interop_updateRecordDelayStatus(args),
});

const _p_interop_modelRecordDelay = z.object({
    recordId: z.string().min(1).describe("Record daily log identifier in this sheet's delay queue"),
    attachToRowId: z.string().min(1).optional().describe("Row to attach the fragnet to; defaults to selected row or first leaf row"),
    addedDays: z.number().int().min(1).max(365).optional().describe("Delay duration in working days; inferred from delay text when omitted"),
    scenarioName: z.string().optional().describe("Custom name for the forked scenario"),
    at: z.string().optional().describe("ISO timestamp for scenario creation and impact record"),
  });
export type P_interop_modelRecordDelay = z.infer<typeof _p_interop_modelRecordDelay>;
register({
  name: "interop.modelRecordDelay",
  title: "Model queued Record delay in a scenario",
  summary: "Fork a sandboxed scenario fragnet from a queued Record daily-log delay",
  description:
    "Creates a single-row delay fragnet from a queued Record daily-log delay item, forks a sandboxed scenario without modifying the live schedule, splices the fragnet at the attachment row, marks the delay reviewed, and returns the impact summary.",
  kind: "mutate",
  guard: "proposal",
  params: _p_interop_modelRecordDelay,
  handler: async (args) => (await _impl()).h_interop_modelRecordDelay(args),
});

const _p_interop_exportRecordMilestones = z.object({
    sheetId: z.string().optional().describe("Target sheet id; defaults to the active sheet"),
  });
export type P_interop_exportRecordMilestones = z.infer<typeof _p_interop_exportRecordMilestones>;
register({
  name: "interop.exportRecordMilestones",
  title: "Export milestones for Record",
  summary: "Export milestone dates as JSON for Amalgative Record preview",
  description:
    "Serializes schedule milestones into `{ schemaVersion, source: \"sequence\", projectName, milestones: [{ id, name, date, jobDateKey? }] }` for side-by-side preview inside Amalgative Record.",
  kind: "read",
  params: _p_interop_exportRecordMilestones,
  handler: async (args) => (await _impl()).h_interop_exportRecordMilestones(args),
});

const _p_interop_importBcf3Json = z.object({
    json: z.string().min(1).describe("BCF 3.0 JSON package exported by Amalgative Draft or Redline"),
    target: z
      .enum(["rows", "moodboard"])
      .default("rows")
      .describe("Import topics as schedule rows with companion links, or also pin them onto the Design Board"),
  });
export type P_interop_importBcf3Json = z.infer<typeof _p_interop_importBcf3Json>;
register({
  name: "interop.importBcf3Json",
  title: "Import BCF 3.0 JSON topics",
  summary: "Import Draft/Redline BCF 3.0 clash and issue topics as tracked rows or Design Board cards",
  description:
    "Parses a BCF 3.0 JSON coordination package (`format: \"bcf\", version: \"3.0\"`). Idempotently creates or updates rows matched by `BCF GUID`, attaches companion document links (`recordDocumentId: \"bcf:<guid>\"`), and optionally pins review cards onto the Design Board.",
  kind: "mutate",
  params: _p_interop_importBcf3Json,
  handler: async (args) => (await _impl()).h_interop_importBcf3Json(args),
});

const _p_interop_importRedline5dSov = z.object({
    payload: z.string().optional().describe("Redline 5D AIA G702/G703 Schedule of Values JSON or CSV string"),
    base64: z.string().optional().describe("Base64-encoded Redline 5D AIA G702/G703 .xlsx workbook"),
    fileName: z.string().optional().describe("Original filename for display"),
    sheetId: z.string().optional().describe("Target SOV sheet id; defaults to active SOV sheet or creates one"),
    direction: z.enum(SOV_DIRECTIONS).default("outgoing").describe("SOV direction when creating a new SOV sheet"),
    counterparty: z.string().optional().describe("Subcontractor or counterparty name for incoming SOV sheets"),
  });
export type P_interop_importRedline5dSov = z.infer<typeof _p_interop_importRedline5dSov>;
register({
  name: "interop.importRedline5dSov",
  title: "Import Redline 5D SOV",
  summary: "Import Amalgative Redline 5D AIA G702/G703 Bid Workbook (JSON, CSV, or XLSX) into a Schedule of Values sheet",
  description:
    "Parses an Amalgative Redline 5D AIA G702/G703 Bid Workbook (JSON, CSV, or 3-tab XLSX) and idempotently populates an SOV sheet with Scheduled value, CSI cost codes, retainage %, and Labor / Material / Equipment / Subcontractor split columns.",
  kind: "mutate",
  params: _p_interop_importRedline5dSov,
  handler: async (args) => (await _impl()).h_interop_importRedline5dSov(args),
});

const _p_sheet_readSnapshot = z.object({
    roomId: z.string().optional().describe("Optional collaboration room identifier"),
    sheetId: z.string().optional().describe("Target sheet id or name; defaults to the active sheet"),
  });
export type P_sheet_readSnapshot = z.infer<typeof _p_sheet_readSnapshot>;
register({
  name: "sheet.readSnapshot",
  title: "Read sheet snapshot",
  summary: "Return columns, rows, and cell values for a sheet (MCP interop)",
  description:
    "Reads a sheet's columns, rows, and cell values in the canonical snapshot schema consumed by companion apps (such as Amalgative Redline) over desktop/HTTP MCP.",
  kind: "read",
  params: _p_sheet_readSnapshot,
  handler: async (args) => (await _impl()).h_sheet_readSnapshot(args),
});

const _p_sheet_writeCell = z.object({
    roomId: z.string().optional().describe("Optional collaboration room identifier"),
    sheetId: z.string().optional().describe("Target sheet id or name; defaults to the active sheet"),
    rowId: z.string().min(1).describe("Target row id"),
    columnId: z.string().min(1).describe("Target column id"),
    value: z.union([z.string(), z.number(), z.boolean(), z.null()]).describe("Cell value to write"),
  });
export type P_sheet_writeCell = z.infer<typeof _p_sheet_writeCell>;
register({
  name: "sheet.writeCell",
  title: "Write sheet cell",
  summary: "Write a single cell on the active or specified sheet (MCP interop)",
  description:
    "Writes a value into a cell on the specified (or active) sheet over desktop/HTTP MCP.",
  kind: "mutate",
  params: _p_sheet_writeCell,
  handler: async (args) => (await _impl()).h_sheet_writeCell(args),
});

const _p_sheet_addRow = z.object({
    roomId: z.string().optional().describe("Optional collaboration room identifier"),
    sheetId: z.string().optional().describe("Target sheet id or name; defaults to the active sheet"),
    cells: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
      .optional()
      .describe("Map of column id, column name, or semantic field (name, unit, quantity, cost, source) to cell value"),
  });
export type P_sheet_addRow = z.infer<typeof _p_sheet_addRow>;
register({
  name: "sheet.addRow",
  title: "Append sheet row",
  summary: "Append a row and map cell values by column id, header name, or Addendum delta fields (MCP interop)",
  description:
    "Appends a row to the specified (or active) sheet and writes cells matched by column id, case-insensitive header name, or Redline Addendum Autopilot semantic aliases (name, unit, quantity, cost, source).",
  kind: "mutate",
  params: _p_sheet_addRow,
  handler: async (args) => (await _impl()).h_sheet_addRow(args),
});

const _scalarVal = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const _upsertCell = z.union([
  _scalarVal,
  z.object({ value: _scalarVal.optional(), formula: z.string().optional() }),
]);
const _upsertColSpec = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  type: z.string().optional(),
  locked: z.boolean().optional(),
  formula: z.string().optional(),
});
const _upsertSummaryVal = z.union([
  _scalarVal,
  z.object({
    value: _scalarVal.optional(),
    formula: z.string().optional(),
    type: z.enum(SHEET_SUMMARY_FIELD_TYPES).optional(),
    locked: z.boolean().optional(),
  }),
]);
const _upsertPlanroom = z
  .object({ server: z.string().optional(), code: z.string().optional(), fileId: z.string().optional() })
  .optional();

const _p_sheet_upsertGrid = z.object({
    roomId: z.string().optional(),
    sheetId: z.string().optional(),
    sheetName: z.string().optional(),
    createSheetIfMissing: z.boolean().default(true),
    scheduleEnabled: z.boolean().optional(),
    headers: z.array(z.string().min(1)).optional(),
    columns: z.array(_upsertColSpec).optional(),
    rows: z.array(z.union([z.array(_upsertCell), z.record(z.string(), _upsertCell)])),
    keyColumn: z.string().optional(),
    lockColumns: z.array(z.string()).optional(),
    readOnlyColumns: z.array(z.string()).optional(),
    summary: z.record(z.string(), _upsertSummaryVal).optional(),
    sourceApp: z.enum(COMPANION_SOURCE_APPS).optional(),
    sourceDoc: z.string().optional(),
    planroom: _upsertPlanroom,
  });
export type P_sheet_upsertGrid = z.infer<typeof _p_sheet_upsertGrid>;
register({
  name: "sheet.upsertGrid",
  title: "Upsert grid rows by key column",
  summary: "Batch upsert columns, rows, formulas, and summary fields in one undo step",
  description:
    "Auto-provisions columns, matches rows by keyColumn (elementId, markupId, spaceId, assemblyId, csiCode, itemKey), accepts scalar or { value, formula } cells, locks companion columns, preserves Sequence columns, and attaches 2D/3D deep links.",
  kind: "mutate",
  params: _p_sheet_upsertGrid,
  handler: async (args) => (await _impl()).h_sheet_upsertGrid(args),
});

const _p_workbook_upsertTabs = z.object({
    roomId: z.string().optional(),
    tabs: z.array(_p_sheet_upsertGrid).min(1),
    sourceApp: z.enum(COMPANION_SOURCE_APPS).optional(),
    sourceDoc: z.string().optional(),
    planroom: _upsertPlanroom,
  });
export type P_workbook_upsertTabs = z.infer<typeof _p_workbook_upsertTabs>;
register({
  name: "workbook.upsertTabs",
  title: "Upsert multi-tab workbook",
  summary: "Provision and batch upsert multiple linked workbook tabs in one operation",
  description:
    "Pre-provisions missing non-schedule workbook tabs so cross-sheet formulas resolve on first pass, then upserts each tab's columns, keyed rows, formulas, summary fields, and 2D/3D provenance links.",
  kind: "mutate",
  params: _p_workbook_upsertTabs,
  handler: async (args) => (await _impl()).h_workbook_upsertTabs(args),
});

const _p_interop_importRecordJobPacketZip = z.object({
    base64: z.string().min(1).describe("Base64-encoded Amalgative Record 1-click Job Packet .zip archive"),
    fileName: z.string().optional().describe("Original ZIP filename"),
    targetRowId: z.string().optional().describe("Optional target row id; defaults to matched milestone/selected/first row"),
    storeAttachments: z.boolean().default(true).describe("When true, also attach packet .docx/.pdf files (<= 2 MB each) to the linked row"),
  });
export type P_interop_importRecordJobPacketZip = z.infer<typeof _p_interop_importRecordJobPacketZip>;
register({
  name: "interop.importRecordJobPacketZip",
  title: "Import Record Job Packet (.zip)",
  summary: "Import an Amalgative Record 1-click Job Packet .zip into companion DocumentLinks and attachments",
  description:
    "Parses an Amalgative Record Job Packet .zip (`MANIFEST.txt` + rendered .docx/.pdf forms), idempotently attaches DocumentLinks with `recordDocumentId` provenance and `amalgative-record://open` deep links for days-of-cover tracking, and optionally stores the rendered files as row attachments.",
  kind: "mutate",
  params: _p_interop_importRecordJobPacketZip,
  handler: async (args) => (await _impl()).h_interop_importRecordJobPacketZip(args),
});

const _p_interop_pushRemoteWorkbook = z.object({
    serverUrl: z.string().min(1).describe("Amalgative Server base URL or /mcp URL"),
    roomId: z.string().min(1).describe("Target collaboration room id"),
    token: z.string().optional().describe("Optional Bearer token (kept in memory only)"),
    allTabs: z.boolean().default(false).describe("When true, pushes every project sheet tab via workbook.upsertTabs; otherwise pushes the active sheet via sheet.upsertGrid"),
    keyColumn: z.string().optional().describe("Optional key column override; defaults to elementId/markupId/spaceId/csiCode/itemKey or first column"),
  });
export type P_interop_pushRemoteWorkbook = z.infer<typeof _p_interop_pushRemoteWorkbook>;
register({
  name: "interop.pushRemoteWorkbook",
  title: "Push workbook to Amalgative Server (/mcp)",
  summary: "Push the active 5D sheet or all project tabs to a live Amalgative Server room via Remote MCP",
  description:
    "Serializes columns, locked provenance keys, cell values/formulas, and Sheet Summary scalars and pushes them via canonical sheet.upsertGrid or workbook.upsertTabs.",
  kind: "read",
  params: _p_interop_pushRemoteWorkbook,
  handler: async (args) => (await _impl()).h_interop_pushRemoteWorkbook(args),
});

const _p_interop_pullRemoteSheet = z.object({
    serverUrl: z.string().min(1).describe("Amalgative Server base URL or /mcp URL"),
    roomId: z.string().min(1).describe("Source collaboration room id"),
    sheetId: z.string().optional().describe("Optional sheet id in the room; defaults to active sheet name/id"),
    token: z.string().optional().describe("Optional Bearer token (kept in memory only)"),
    keyColumn: z.string().optional().describe("Optional key column for merging pulled rows into the active sheet"),
  });
export type P_interop_pullRemoteSheet = z.infer<typeof _p_interop_pullRemoteSheet>;
register({
  name: "interop.pullRemoteSheet",
  title: "Pull sheet snapshot from Amalgative Server (/mcp)",
  summary: "Read a typed sheet snapshot from Amalgative Server and upsert it into Sequence in one undo step",
  description:
    "Calls canonical sheet.readSnapshot over POST /mcp and applies returned columns, rows, typed values/formulas, and summary fields into the matching Sequence sheet.",
  kind: "mutate",
  params: _p_interop_pullRemoteSheet,
  handler: async (args) => (await _impl()).h_interop_pullRemoteSheet(args),
});

const _p_interop_importRedlineBidDayBoard = z.object({
    payload: z.string().min(1).describe("Redline CSI Bid-Day Division Board JSON string"),
    sheetName: z.string().optional().describe("Optional target sheet name; defaults to 'CSI Bid-Day Board'"),
  });
export type P_interop_importRedlineBidDayBoard = z.infer<typeof _p_interop_importRedlineBidDayBoard>;
register({
  name: "interop.importRedlineBidDayBoard",
  title: "Import Redline CSI Bid-Day Board",
  summary: "Import multi-estimator CSI division ownership, direct cost, and collision alerts into a workbook tab",
  description:
    "Parses an Amalgative Redline BidDayBoardSummary JSON payload, idempotently upserts CSI division rows with ownership, status, direct cost, and double-count collision alerts, and seeds missing CSI cost codes.",
  kind: "mutate",
  params: _p_interop_importRedlineBidDayBoard,
  handler: async (args) => (await _impl()).h_interop_importRedlineBidDayBoard(args),
});

const _p_interop_importQuantityDriftReport = z.object({
    payload: z.string().min(1).describe("Redline/Draft .amqty 2D-vs-3D quantity drift report JSON string"),
    sheetName: z.string().optional().describe("Optional target sheet name; defaults to '<projectName> — 2D vs 3D Drift'"),
    docName: z.string().optional().describe("Optional drawing set filename for 1-based amalgative-redline:// jump links"),
  });
export type P_interop_importQuantityDriftReport = z.infer<typeof _p_interop_importQuantityDriftReport>;
register({
  name: "interop.importQuantityDriftReport",
  title: "Import 2D/3D quantity drift report (.amqty)",
  summary: "Import Draft BIM vs Redline 2D quantity drift rows into a reconciliation sheet with 2D jump links",
  description:
    "Parses a Redline/Draft quantity drift report JSON (synced, drifted, orphaned, unlinked), upserts locked 2D/3D quantity columns and reconciled MAX formulas, and attaches 1-based Redline jump pills.",
  kind: "mutate",
  params: _p_interop_importQuantityDriftReport,
  handler: async (args) => (await _impl()).h_interop_importQuantityDriftReport(args),
});
