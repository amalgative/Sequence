/**
 * Native Amalgative Redline & Amalgative Draft interop helpers (§10.3+).
 *
 * Pure module (`model/`): imports ONLY `zod`. No store, engine, UI, or Node APIs.
 */

import { z } from "zod";

export type SuiteCompanionApp = "redline" | "draft";

export const COMPANION_SOURCE_APPS = ["draft", "redline", "record"] as const;
export type CompanionSourceApp = (typeof COMPANION_SOURCE_APPS)[number];

export const COMPANION_KEY_COLUMNS = [
  "elementId",
  "markupId",
  "spaceId",
  "assemblyId",
  "csiCode",
  "itemKey",
] as const;

export interface RedlineDeepLinkOptions {
  readonly markupId?: string;
  /** 1-based page number (0 is normalized to 1; defaults to 1). */
  readonly page?: number | string;
  readonly doc?: string;
  readonly server?: string;
  readonly code?: string;
  readonly fileId?: string;
  readonly pinId?: string;
  readonly explicitUrl?: string;
}

/**
 * Emit Redline's 1-based page URI contract:
 *   - Plan Room / 3D Pin: `amalgative-redline://planroom?server=<url>&code=<code>&fileId=<id>&page=<1-based>&markupId=<id>&pinId=<3dPinId>`
 *   - Punch / Markup jump: `amalgative-redline://punch?markupId=<id>&page=<1-based>[&doc=<name>]`
 */
export function buildRedlineDeepLink(opts: RedlineDeepLinkOptions): string | null {
  const explicit = opts.explicitUrl?.trim();
  if (explicit && /^amalgative-redline:\/\//i.test(explicit)) return explicit;

  const markupId = opts.markupId?.trim() ?? "";
  const code = opts.code?.trim() ?? "";
  const server = opts.server?.trim() ?? "";
  const fileId = opts.fileId?.trim() ?? "";
  const pinId = opts.pinId?.trim() ?? "";
  const doc = opts.doc?.trim() ?? "";

  let page1 = 1;
  if (opts.page !== undefined && opts.page !== "") {
    const n = Number(opts.page);
    if (Number.isFinite(n)) page1 = Math.max(1, Math.floor(n));
  }

  if (code) {
    const qs = new URLSearchParams();
    if (server) qs.set("server", server);
    qs.set("code", code);
    if (fileId) qs.set("fileId", fileId);
    qs.set("page", String(page1));
    if (markupId) qs.set("markupId", markupId);
    if (pinId) qs.set("pinId", pinId);
    if (doc) qs.set("doc", doc);
    return `amalgative-redline://planroom?${qs.toString()}`;
  }

  if (!markupId) return null;
  const qs = new URLSearchParams();
  qs.set("markupId", markupId);
  qs.set("page", String(page1));
  if (doc) qs.set("doc", doc);
  return `amalgative-redline://punch?${qs.toString()}`;
}

export interface DraftDeepLinkOptions {
  readonly elementId?: string;
  readonly spaceId?: string;
  readonly doc?: string;
  readonly explicitUrl?: string;
}

/** Emit Draft's 3D element / space provenance deep link (`amalgative-draft://open?...`). */
export function buildDraftDeepLink(opts: DraftDeepLinkOptions): string | null {
  const explicit = opts.explicitUrl?.trim();
  if (explicit && /^amalgative-draft:\/\//i.test(explicit)) return explicit;
  const elementId = opts.elementId?.trim() ?? "";
  const spaceId = opts.spaceId?.trim() ?? "";
  const doc = opts.doc?.trim() ?? "";
  if (!elementId && !spaceId) return null;
  const qs = new URLSearchParams();
  if (elementId) qs.set("elementId", elementId);
  if (spaceId) qs.set("spaceId", spaceId);
  if (doc) qs.set("doc", doc);
  return `amalgative-draft://open?${qs.toString()}`;
}

export interface CompanionAppLink {
  app: SuiteCompanionApp | "record";
  label: string;
  url: string;
  desktopUrl?: string;
}

export interface RedlineMarkupItem {
  id: string;
  type: string;
  subject: string;
  author: string;
  date: string;
  page: number | null;
  color: string;
  status: string;
  comments: string;
}

export interface RedlineTakeoffItem {
  subject: string;
  space: string;
  metric: string;
  value: number;
  unit: string;
  document: string;
}

export const DraftPublishEntrySchema = z.object({
  drawing: z.string().min(1),
  sheetId: z.string().default(""),
  sheet: z.string().min(1),
  enabled: z.boolean().default(true),
});

export type DraftPublishEntry = z.infer<typeof DraftPublishEntrySchema>;

export const DraftPublishListSchema = z.object({
  format: z.literal("amalgative-draft-publish-list"),
  version: z.literal(1),
  name: z.string().min(1),
  entries: z.array(DraftPublishEntrySchema),
  settings: z
    .object({
      kind: z.enum(["each", "override"]),
    })
    .passthrough()
    .default({ kind: "each" }),
  output: z
    .object({
      kind: z.enum(["pdf", "dxf", "svg"]),
      pdf: z.enum(["combined", "per-sheet"]).optional(),
      path: z.string().optional(),
    })
    .passthrough()
    .default({ kind: "pdf", pdf: "combined" }),
});

export type DraftPublishList = z.infer<typeof DraftPublishListSchema>;

/** Minimal RFC-4180 CSV parser supporting quoted commas, doubled quotes, and CRLF/LF. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export function normalizeMarkupStatusToLane(rawStatus: string | undefined | null): string {
  const s = (rawStatus ?? "").trim().toLowerCase();
  if (!s || s === "open" || s === "new" || s === "to do" || s === "todo") return "To Do";
  if (s === "in progress" || s === "progress" || s === "working") return "In Progress";
  if (s === "review" || s === "in review" || s === "pending") return "Review";
  if (s === "resolved" || s === "accepted" || s === "done" || s === "closed" || s === "complete" || s === "completed") {
    return "Done";
  }
  return (rawStatus ?? "").trim() || "To Do";
}

function pageNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function parseRedlineMarkupsInput(
  text: string,
  fallbackDocName?: string,
):
  | { ok: true; format: "json" | "csv"; sourceDoc?: string; items: RedlineMarkupItem[] }
  | { ok: false; error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "Redline markups input is empty." };

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: "Redline markups JSON could not be parsed." };
    }
    const obj = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
    const arr = Array.isArray(raw) ? raw : obj && Array.isArray(obj.markups) ? obj.markups : null;
    if (!arr) return { ok: false, error: "Redline markups JSON must contain a `markups` array." };

    const items: RedlineMarkupItem[] = [];
    for (let i = 0; i < arr.length; i++) {
      const m = arr[i];
      if (!m || typeof m !== "object") continue;
      const rec = m as Record<string, unknown>;
      const type = String(rec.type ?? rec.kind ?? "Markup").trim() || "Markup";
      const subject = String(rec.subject ?? rec.title ?? rec.comments ?? rec.text ?? `${type} #${i + 1}`).trim();
      const comments = Array.isArray(rec.comments)
        ? rec.comments.map((c) => String(c)).filter(Boolean).join("; ")
        : String(rec.comments ?? rec.text ?? "").trim();
      items.push({
        id: String(rec.id ?? `mk_${i + 1}`),
        type,
        subject,
        author: String(rec.author ?? "").trim(),
        date: String(rec.createdAt ?? rec.date ?? "").trim(),
        page: pageNumber(rec.page),
        color: String(rec.strokeColor ?? rec.color ?? "").trim(),
        status: normalizeMarkupStatusToLane(String(rec.status ?? "")),
        comments,
      });
    }
    if (items.length === 0) return { ok: false, error: "No markups found in the Redline JSON payload." };
    const doc = typeof obj?.document === "string" && obj.document.trim() ? obj.document.trim() : fallbackDocName?.trim();
    return { ok: true, format: "json", ...(doc ? { sourceDoc: doc } : {}), items };
  }

  const csvRows = parseCsvRows(trimmed);
  if (csvRows.length < 2) {
    return { ok: false, error: "Redline markups CSV needs a header row and at least one markup row." };
  }
  const headers = csvRows[0]!.map((h) => h.trim().toLowerCase());
  const colIndex = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const idIdx = colIndex("#", "id");
  const typeIdx = colIndex("type");
  const subjectIdx = colIndex("subject", "title");
  const authorIdx = colIndex("author");
  const dateIdx = colIndex("date", "createdat");
  const pageIdx = colIndex("page");
  const colorIdx = colIndex("color", "strokecolor");
  const statusIdx = colIndex("status");
  const commentsIdx = colIndex("comments", "comment", "notes");

  if (subjectIdx === -1 && typeIdx === -1 && commentsIdx === -1) {
    return { ok: false, error: "Redline markups CSV is missing expected columns (Type, Subject, Status, Comments)." };
  }

  const items: RedlineMarkupItem[] = [];
  for (let r = 1; r < csvRows.length; r++) {
    const cells = csvRows[r]!;
    const cell = (idx: number) => (idx >= 0 && idx < cells.length ? (cells[idx] ?? "").trim() : "");
    const type = cell(typeIdx) || "Markup";
    const comments = cell(commentsIdx);
    const subject = cell(subjectIdx) || comments || `${type} #${r}`;
    items.push({
      id: cell(idIdx) || `mk_${r}`,
      type,
      subject,
      author: cell(authorIdx),
      date: cell(dateIdx),
      page: pageNumber(cell(pageIdx)),
      color: cell(colorIdx),
      status: normalizeMarkupStatusToLane(cell(statusIdx)),
      comments,
    });
  }
  if (items.length === 0) return { ok: false, error: "No markup rows found in the CSV file." };
  const doc = fallbackDocName?.trim();
  return { ok: true, format: "csv", ...(doc ? { sourceDoc: doc } : {}), items };
}

export function parseRedlineTakeoffInput(
  text: string,
):
  | { ok: true; format: "json" | "csv"; items: RedlineTakeoffItem[] }
  | { ok: false; error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "Redline takeoff input is empty." };

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: "Redline takeoff JSON could not be parsed." };
    }
    const obj = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
    const arr = Array.isArray(raw)
      ? raw
      : obj && Array.isArray(obj.items)
        ? obj.items
        : obj && Array.isArray(obj.takeoff)
          ? obj.takeoff
          : null;
    if (!arr) return { ok: false, error: "Redline takeoff JSON must be an array or have an `items` array." };

    const items: RedlineTakeoffItem[] = [];
    for (const entry of arr) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      const val = Number(rec.value ?? rec.quantity ?? rec.qty);
      if (!Number.isFinite(val)) continue;
      const subject = String(rec.subject ?? rec.name ?? rec.item ?? "").trim();
      if (!subject) continue;
      items.push({
        subject,
        space: String(rec.space ?? rec.zone ?? rec.room ?? "").trim(),
        metric: String(rec.metric ?? "count").trim() || "count",
        value: val,
        unit: String(rec.unit ?? "").trim(),
        document: String(rec.document ?? rec.docName ?? "").trim(),
      });
    }
    if (items.length === 0) return { ok: false, error: "No valid numeric takeoff items found in JSON." };
    return { ok: true, format: "json", items };
  }

  const csvRows = parseCsvRows(trimmed);
  if (csvRows.length < 2) {
    return { ok: false, error: "Redline takeoff CSV needs a header row and at least one item row." };
  }
  const headers = csvRows[0]!.map((h) => h.trim().toLowerCase());
  const colIndex = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const subjectIdx = colIndex("subject", "item", "name", "description");
  const spaceIdx = colIndex("space", "room", "zone", "area/space");
  const metricIdx = colIndex("metric", "measure");
  const valueIdx = colIndex("value", "quantity", "qty", "amount");
  const unitIdx = colIndex("unit", "uom");
  const docIdx = colIndex("document", "doc", "source", "drawing");

  if (subjectIdx === -1 || valueIdx === -1) {
    return { ok: false, error: "Redline takeoff CSV must include Subject and Value (or Quantity) columns." };
  }

  const items: RedlineTakeoffItem[] = [];
  for (let r = 1; r < csvRows.length; r++) {
    const cells = csvRows[r]!;
    const cell = (idx: number) => (idx >= 0 && idx < cells.length ? (cells[idx] ?? "").trim() : "");
    const subject = cell(subjectIdx);
    const val = Number(cell(valueIdx).replace(/,/g, ""));
    if (!subject || !Number.isFinite(val)) continue;
    items.push({
      subject,
      space: cell(spaceIdx),
      metric: cell(metricIdx) || "count",
      value: val,
      unit: cell(unitIdx),
      document: cell(docIdx),
    });
  }
  if (items.length === 0) return { ok: false, error: "No valid takeoff items found in CSV." };
  return { ok: true, format: "csv", items };
}

export function parseDraftPublishList(
  jsonText: string,
): { ok: true; data: DraftPublishList } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "Draft publish list (.amdpub) is not valid JSON." };
  }
  const parsed = DraftPublishListSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: `Invalid .amdpub publish list (${first?.path.join(".") || "root"}: ${first?.message ?? "schema mismatch"}).`,
    };
  }
  return { ok: true, data: parsed.data };
}

export function buildDraftPublishList(input: {
  name: string;
  entries: ReadonlyArray<{ drawing: string; sheetId?: string; sheet: string; enabled?: boolean }>;
  pdfPath?: string;
}): string {
  const cleanName = input.name.trim() || "Sequence Drawing Set";
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "drawing-set";
  const payload: DraftPublishList = {
    format: "amalgative-draft-publish-list",
    version: 1,
    name: cleanName,
    entries: input.entries.map((e) => ({
      drawing: e.drawing.trim(),
      sheetId: (e.sheetId ?? e.sheet).trim(),
      sheet: e.sheet.trim(),
      enabled: e.enabled ?? true,
    })),
    settings: { kind: "each" },
    output: {
      kind: "pdf",
      pdf: "combined",
      path: input.pdfPath?.trim() || `${slug}.pdf`,
    },
  };
  return JSON.stringify(payload, null, 2);
}

function appendRedlineParams(
  baseUrl: string,
  page?: number | null,
  anchor?: string | null,
): string {
  const hashIdx = baseUrl.indexOf("#");
  const rawBase = hashIdx >= 0 ? baseUrl.slice(0, hashIdx) : baseUrl;
  const fragment = hashIdx >= 0 ? baseUrl.slice(hashIdx) : "";
  const cleanPage =
    typeof page === "number" && Number.isFinite(page) && page >= 1 ? Math.trunc(page) : null;
  const cleanAnchor = typeof anchor === "string" && anchor.trim() ? anchor.trim() : null;

  const extra: string[] = [];
  if (cleanPage !== null && !/[?&]page=/i.test(rawBase)) {
    extra.push(`page=${cleanPage}`);
  }
  if (cleanAnchor !== null && !/[?&]anchor=/i.test(rawBase)) {
    extra.push(`anchor=${encodeURIComponent(cleanAnchor)}`);
  }
  if (extra.length === 0) return baseUrl;
  const sep = rawBase.includes("?") ? "&" : "?";
  return `${rawBase}${sep}${extra.join("&")}${fragment}`;
}

export function companionAppFor(ref: {
  name?: string | null;
  url?: string | null;
  mime?: string | null;
  page?: number | null;
  anchor?: string | null;
  recordDocumentId?: string | null;
}): CompanionAppLink | null {
  const name = (ref.name ?? "").trim();
  const url = (ref.url ?? "").trim();
  const mime = (ref.mime ?? "").trim().toLowerCase();
  const recordDocumentId = (ref.recordDocumentId ?? "").trim();
  const lowerUrl = url.toLowerCase();
  const lowerName = name.toLowerCase();
  const hashPageMatch = url.match(/#page=(\d+)/i);
  const effectivePage =
    typeof ref.page === "number" && Number.isFinite(ref.page) && ref.page >= 1
      ? Math.trunc(ref.page)
      : hashPageMatch
        ? Math.max(1, Number.parseInt(hashPageMatch[1]!, 10))
        : null;
  const effectiveAnchor = ref.anchor?.trim() || null;

  if (lowerUrl.startsWith("amalgative-record://")) {
    return { app: "record", label: "Open in Record", url, desktopUrl: url };
  }
  if (lowerUrl.includes("record.amalgative.com")) {
    return {
      app: "record",
      label: "Open in Record",
      url,
      desktopUrl: `amalgative-record://open?doc=${encodeURIComponent(url)}`,
    };
  }

  if (lowerUrl.startsWith("amalgative-draft://")) {
    return { app: "draft", label: "Open in Draft", url, desktopUrl: url };
  }
  if (lowerUrl.includes("draft.amalgative.com")) {
    return {
      app: "draft",
      label: "Open in Draft",
      url,
      desktopUrl: `amalgative-draft://open?doc=${encodeURIComponent(url)}`,
    };
  }
  if (lowerUrl.startsWith("amalgative-redline://")) {
    const deep = appendRedlineParams(url, effectivePage, effectiveAnchor);
    return { app: "redline", label: "Open in Redline", url: deep, desktopUrl: deep };
  }
  if (lowerUrl.includes("redline.amalgative.com")) {
    const web = appendRedlineParams(url, effectivePage, effectiveAnchor);
    const desktop = appendRedlineParams(
      `amalgative-redline://open?doc=${encodeURIComponent(url)}`,
      effectivePage,
      effectiveAnchor,
    );
    return {
      app: "redline",
      label: "Open in Redline",
      url: web,
      desktopUrl: desktop,
    };
  }

  const isDraftFile = /\.(amdr|amdpub|dxf|dwg)(?:$|\?)/i.test(lowerName) || /\.(amdr|amdpub|dxf|dwg)(?:$|\?)/i.test(lowerUrl);
  if (isDraftFile) {
    const safeDoc = url && !lowerUrl.startsWith("data:") && !lowerUrl.startsWith("blob:") ? url : name;
    return {
      app: "draft",
      label: "Open in Draft",
      url: safeDoc ? `https://draft.amalgative.com/?doc=${encodeURIComponent(safeDoc)}` : "https://draft.amalgative.com",
      desktopUrl: safeDoc ? `amalgative-draft://open?doc=${encodeURIComponent(safeDoc)}` : "amalgative-draft://open",
    };
  }

  const isPdf = mime === "application/pdf" || /\.pdf(?:$|\?|#)/i.test(lowerName) || /\.pdf(?:$|\?|#)/i.test(lowerUrl);
  if (isPdf) {
    const safeDoc = url && !lowerUrl.startsWith("data:") && !lowerUrl.startsWith("blob:") ? url : name;
    const baseWeb = safeDoc ? `https://redline.amalgative.com/?doc=${encodeURIComponent(safeDoc)}` : "https://redline.amalgative.com";
    const baseDesktop = safeDoc ? `amalgative-redline://open?doc=${encodeURIComponent(safeDoc)}` : "amalgative-redline://open";
    return {
      app: "redline",
      label: "Open in Redline",
      url: appendRedlineParams(baseWeb, effectivePage, effectiveAnchor),
      desktopUrl: appendRedlineParams(baseDesktop, effectivePage, effectiveAnchor),
    };
  }

  if (recordDocumentId) {
    const deep = `amalgative-record://open?kind=record_job&id=${encodeURIComponent(recordDocumentId)}`;
    return {
      app: "record",
      label: "Open in Record",
      url: deep,
      desktopUrl: deep,
    };
  }

  return null;
}

export interface DrawingRevisionBadge {
  sheetNo: string | null;
  rev: string | null;
}

/**
 * Extract AEC sheet numbers (e.g. `A101`, `ID-204`, `S-01`) and revision suffixes
 * (`Rev C`, `Rev 2`, `R3`, `v4`) from attached drawing/PDF filenames for companion badges.
 */
export function parseDrawingRevisionBadge(fileName: string): DrawingRevisionBadge {
  const leaf = fileName.replace(/^.*[/\\]/, "");
  const base = leaf.replace(/\.[^.]+$/, "");
  const sheetMatch = /(?:^|[\s_-])([A-Z]{1,3}[-_.]?\d{2,4}(?:\.\d+)?)(?=$|[\s_-])/i.exec(base);
  const fullRevMatch = /(?:^|[\s_-])rev[\s._-]?([A-Z0-9]{1,3})(?=$|[\s_-])/i.exec(base);
  const shortRevMatch = fullRevMatch
    ? null
    : /(?:^|[\s_-])[rv][\s._-]?(\d{1,3}[A-Z]?)(?=$|[\s_-])/i.exec(base);
  const revCode = fullRevMatch?.[1] ?? shortRevMatch?.[1] ?? null;
  return {
    sheetNo: sheetMatch ? sheetMatch[1]!.toUpperCase() : null,
    rev: revCode ? `Rev ${revCode.toUpperCase()}` : null,
  };
}

export interface SubmittalIndexEntry {
  readonly sheetNo: string;
  readonly revision: string;
  readonly documentName: string;
  readonly companionApp: "draft" | "redline" | "record" | "other";
  readonly sheetName: string;
  readonly rowId: string;
  readonly rowTitle: string;
  readonly approval: string;
  readonly status: string;
  readonly owner: string;
  readonly scheduledDate: string;
}

export interface SubmittalSheetLike {
  readonly name: string;
  readonly columns: readonly { id: unknown; name: string; type: string }[];
  readonly rows: readonly { id: unknown; cells: Record<string, unknown> }[];
  readonly documentLinks?: Readonly<
    Record<
      string,
      readonly {
        url: string;
        title?: string | null;
        revision?: string | null;
        requiredByDate?: string | null;
        issuedDate?: string | null;
      }[]
    >
  >;
  readonly attachments?: readonly {
    rowId: unknown;
    name: string;
    mime?: string;
    blobRef?: { url?: string };
  }[];
  readonly moodboard?: {
    cards?: Readonly<Record<string, { approval?: string }>>;
  };
}

export interface SubmittalDerivedLike {
  readonly tasks?: {
    get(id: never): { start?: string; finish?: string } | undefined;
  };
}

function csvCell(v: string): string {
  return /[,"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * Compile a cross-sheet Submittal Package Index from linked Draft/Redline
 * documents and attached drawing/PDF deliverables, enriched with Design Board
 * approval stamps, row statuses, owners, and submittal/scheduled dates.
 */
export function buildSubmittalPackageIndex(
  sheets: readonly SubmittalSheetLike[],
  activeDerived?: SubmittalDerivedLike | null,
): SubmittalIndexEntry[] {
  const entries: SubmittalIndexEntry[] = [];
  const seen = new Set<string>();

  for (const sheet of sheets) {
    const titleCol = sheet.columns[0];
    const numCol = sheet.columns.find((c) => /^sheet\s*no\.?$|^sheet\s*number$/i.test(c.name.trim()));
    const statusCol = sheet.columns.find((c) => c.type === "dropdown" && /^status$/i.test(c.name.trim()));
    const ownerCol = sheet.columns.find(
      (c) =>
        (c.type === "contact" || /^owner$|^assigned|^architect|^consultant/i.test(c.name.trim())) &&
        c !== titleCol,
    );
    const rowById = new Map(sheet.rows.map((r) => [String(r.id), r]));
    const cards = sheet.moodboard?.cards ?? {};

    const resolveRowMeta = (rowId: string) => {
      const row = rowById.get(rowId);
      const rowTitle = row && titleCol ? String(row.cells[String(titleCol.id)] ?? "").trim() || "Untitled" : "Untitled";
      const sheetCell = row && numCol ? String(row.cells[String(numCol.id)] ?? "").trim() : "";
      const status = row && statusCol ? String(row.cells[String(statusCol.id)] ?? "").trim() : "";
      const rawOwner = row && ownerCol ? String(row.cells[String(ownerCol.id)] ?? "").trim() : "";
      const owner = rawOwner.replace(/<[^>]+>/g, "").trim();
      const rawApproval = cards[rowId]?.approval;
      const approval =
        rawApproval === "approved"
          ? "Approved"
          : rawApproval === "revise"
            ? "Revise"
            : rawApproval === "hold"
              ? "Hold"
              : "";
      const derivedTask = activeDerived?.tasks?.get(rowId as never);
      return { rowTitle, sheetCell, status, owner, approval, finishDate: derivedTask?.finish ?? "" };
    };

    for (const [rowId, links] of Object.entries(sheet.documentLinks ?? {})) {
      const meta = resolveRowMeta(rowId);
      for (const link of links) {
        const docName = (link.title?.trim() || link.url.trim()).slice(0, 140);
        if (!docName) continue;
        const badgeFromTitle = parseDrawingRevisionBadge(docName);
        const badgeFromUrl = parseDrawingRevisionBadge(link.url);
        const sheetNo = badgeFromTitle.sheetNo || badgeFromUrl.sheetNo || meta.sheetCell || "";
        const revision = link.revision?.trim() || badgeFromTitle.rev || badgeFromUrl.rev || "";
        const comp = companionAppFor({ name: docName, url: link.url });
        const app: SubmittalIndexEntry["companionApp"] = comp?.app ?? "other";
        const key = `${sheet.name}::${rowId}::${docName.toLowerCase()}::${link.url.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push({
          sheetNo,
          revision,
          documentName: docName,
          companionApp: app,
          sheetName: sheet.name,
          rowId,
          rowTitle: meta.rowTitle,
          approval: meta.approval,
          status: meta.status,
          owner: meta.owner,
          scheduledDate: link.issuedDate || link.requiredByDate || meta.finishDate || "",
        });
      }
    }

    for (const att of sheet.attachments ?? []) {
      const rowId = String(att.rowId);
      const badge = parseDrawingRevisionBadge(att.name);
      const comp = companionAppFor({ name: att.name, url: att.blobRef?.url, mime: att.mime });
      const isDrawingOrPdf =
        /\.(amdr|amdpub|pdf|dwg|dxf)(?:$|\?)/i.test(att.name) ||
        comp !== null ||
        Boolean(badge.sheetNo);
      if (!isDrawingOrPdf) continue;
      const meta = resolveRowMeta(rowId);
      const sheetNo = badge.sheetNo || meta.sheetCell || "";
      const revision = badge.rev || "";
      const key = `${sheet.name}::${rowId}::${att.name.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({
        sheetNo,
        revision,
        documentName: att.name,
        companionApp: comp?.app ?? "other",
        sheetName: sheet.name,
        rowId,
        rowTitle: meta.rowTitle,
        approval: meta.approval,
        status: meta.status,
        owner: meta.owner,
        scheduledDate: meta.finishDate || "",
      });
    }
  }

  entries.sort((a, b) => {
    if (a.sheetNo && b.sheetNo && a.sheetNo !== b.sheetNo) {
      return a.sheetNo.localeCompare(b.sheetNo, undefined, { numeric: true });
    }
    if (a.sheetNo && !b.sheetNo) return -1;
    if (!a.sheetNo && b.sheetNo) return 1;
    return a.documentName.localeCompare(b.documentName, undefined, { numeric: true });
  });

  return entries;
}

/**
 * Format a Submittal Package Index as RFC-4180 CSV.
 */
export function submittalPackageIndexToCsv(
  entries: readonly SubmittalIndexEntry[],
  projectName: string,
): string {
  const lines: string[] = [];
  lines.push(["Submittal Package Index", projectName || "Untitled Project", `${entries.length} document(s)`].map(csvCell).join(","));
  lines.push(
    ["Sheet No.", "Revision", "Document / Drawing", "Suite App", "Project Sheet", "Deliverable", "Approval", "Status", "Owner", "Date"]
      .map(csvCell)
      .join(","),
  );
  for (const e of entries) {
    const appLabel = e.companionApp === "draft" ? "Draft" : e.companionApp === "redline" ? "Redline" : "Document";
    lines.push(
      [e.sheetNo, e.revision, e.documentName, appLabel, e.sheetName, e.rowTitle, e.approval, e.status, e.owner, e.scheduledDate]
        .map((x) => csvCell(x))
        .join(","),
    );
  }
  return lines.join("\r\n");
}

function normalizeRevisionToken(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) return "";
  return s.replace(/^rev[\s._-]*/i, "").replace(/^[rv](?=\d)/i, "").trim().toUpperCase();
}

function tokenizeRevision(norm: string): (number | string)[] {
  const parts: (number | string)[] = [];
  const re = /(\d+|[A-Z]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(norm)) !== null) {
    const tok = m[1]!;
    parts.push(/^\d+$/.test(tok) ? Number(tok) : tok);
  }
  return parts;
}

/**
 * Compare two revision strings (e.g. `Rev A` vs `Rev C`, `Rev 2` vs `Rev 10`, `Rev 2A` vs `Rev 2B`).
 * Returns `< 0` if `a < b`, `0` if equal, `> 0` if `a > b`.
 */
export function compareRevisionCodes(a: string | null | undefined, b: string | null | undefined): number {
  const na = normalizeRevisionToken(a);
  const nb = normalizeRevisionToken(b);
  if (na === nb) return 0;
  if (!na) return -1;
  if (!nb) return 1;
  const pa = tokenizeRevision(na);
  const pb = tokenizeRevision(nb);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const ta = pa[i];
    const tb = pb[i];
    if (ta === undefined) return -1;
    if (tb === undefined) return 1;
    if (ta === tb) continue;
    if (typeof ta === "number" && typeof tb === "number") return ta - tb;
    if (typeof ta === "string" && typeof tb === "string") {
      if (ta.length !== tb.length) return ta.length - tb.length;
      return ta < tb ? -1 : 1;
    }
    return String(ta).localeCompare(String(tb));
  }
  return 0;
}

export interface FolderFileCandidate {
  readonly name: string;
  readonly path: string;
  readonly modifiedAt?: number;
  readonly size?: number;
}

export interface RevisionUpdateCandidate {
  readonly kind: "attachment" | "link";
  readonly rowId: string;
  readonly rowTitle: string;
  readonly currentName: string;
  readonly currentRev: string;
  readonly latestName: string;
  readonly latestRev: string;
  readonly latestPath: string;
  readonly linkId?: string;
  readonly attachmentId?: string;
}

function normalizedDocStem(fileName: string): string {
  const leaf = fileName.replace(/^.*[/\\]/, "");
  const base = leaf.replace(/\.[^.]+$/, "");
  return base
    .replace(/(?:^|[\s_-])rev[\s._-]?[A-Z0-9]{1,3}(?=$|[\s_-])/gi, "")
    .replace(/(?:^|[\s_-])[rv][\s._-]?\d{1,3}[A-Z]?(?=$|[\s_-])/gi, "")
    .replace(/[\s_.-]+/g, "")
    .toLowerCase();
}

function normalizeSheetCode(raw: string | null | undefined): string {
  return (raw ?? "").replace(/[\s_.-]+/g, "").toUpperCase();
}

/**
 * Compare linked documents and drawing/PDF attachments on a sheet against files in the
 * currently watched local folder, returning any items where a strictly newer revision exists.
 */
export function detectFolderRevisionUpdates(
  sheet: SubmittalSheetLike & {
    readonly documentLinks?: Readonly<
      Record<
        string,
        readonly {
          id?: string;
          url: string;
          title?: string | null;
          revision?: string | null;
        }[]
      >
    >;
    readonly attachments?: readonly {
      id?: string;
      rowId: unknown;
      name: string;
      mime?: string;
      blobRef?: { url?: string };
    }[];
  },
  folderFiles: readonly FolderFileCandidate[],
): RevisionUpdateCandidate[] {
  if (folderFiles.length === 0) return [];

  const titleCol = sheet.columns[0];
  const rowTitleById = new Map<string, string>();
  for (const r of sheet.rows) {
    const label = titleCol ? String(r.cells[String(titleCol.id)] ?? "").trim() : "";
    rowTitleById.set(String(r.id), label || "Untitled");
  }

  const bySheet = new Map<string, { file: FolderFileCandidate; rev: string }>();
  const byStem = new Map<string, { file: FolderFileCandidate; rev: string }>();

  for (const file of folderFiles) {
    if (!/\.(pdf|amdr|amdpub|dwg|dxf|png|jpe?g|webp)$/i.test(file.name)) continue;
    const badge = parseDrawingRevisionBadge(file.name);
    if (!badge.rev) continue;
    if (badge.sheetNo) {
      const sk = normalizeSheetCode(badge.sheetNo);
      const prev = bySheet.get(sk);
      if (!prev || compareRevisionCodes(badge.rev, prev.rev) > 0) {
        bySheet.set(sk, { file, rev: badge.rev });
      }
    }
    const stem = normalizedDocStem(file.name);
    if (stem.length >= 3) {
      const prev = byStem.get(stem);
      if (!prev || compareRevisionCodes(badge.rev, prev.rev) > 0) {
        byStem.set(stem, { file, rev: badge.rev });
      }
    }
  }

  const findLatest = (name: string, explicitRev?: string | null) => {
    const badge = parseDrawingRevisionBadge(name);
    const curRev = explicitRev?.trim() || badge.rev || "";
    const matchBySheet = badge.sheetNo ? bySheet.get(normalizeSheetCode(badge.sheetNo)) : undefined;
    const matchByStem = byStem.get(normalizedDocStem(name));
    const best =
      matchBySheet && matchByStem
        ? compareRevisionCodes(matchBySheet.rev, matchByStem.rev) >= 0
          ? matchBySheet
          : matchByStem
        : matchBySheet ?? matchByStem;
    if (!best) return null;
    if (compareRevisionCodes(best.rev, curRev) <= 0) return null;
    return { curRev: curRev || "—", best };
  };

  const updates: RevisionUpdateCandidate[] = [];
  const seen = new Set<string>();

  for (const [rowId, links] of Object.entries(sheet.documentLinks ?? {})) {
    for (const link of links) {
      const curName = (link.title?.trim() || link.url.trim()).replace(/^.*[/\\]/, "");
      if (!curName) continue;
      const found = findLatest(curName, link.revision);
      if (!found) continue;
      const key = `link:${rowId}:${link.id ?? curName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      updates.push({
        kind: "link",
        rowId,
        rowTitle: rowTitleById.get(rowId) ?? "Untitled",
        currentName: curName,
        currentRev: found.curRev,
        latestName: found.best.file.name,
        latestRev: found.best.rev,
        latestPath: found.best.file.path,
        ...(link.id ? { linkId: link.id } : {}),
      });
    }
  }

  for (const att of sheet.attachments ?? []) {
    const rowId = String(att.rowId);
    const found = findLatest(att.name, null);
    if (!found) continue;
    const key = `att:${rowId}:${att.id ?? att.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    updates.push({
      kind: "attachment",
      rowId,
      rowTitle: rowTitleById.get(rowId) ?? "Untitled",
      currentName: att.name,
      currentRev: found.curRev,
      latestName: found.best.file.name,
      latestRev: found.best.rev,
      latestPath: found.best.file.path,
      ...(att.id ? { attachmentId: att.id } : {}),
    });
  }

  return updates;
}

/**
 * Construct web + desktop companion deep-links from a Design Board section frame.
 */
export function buildCompanionDeepLinkFromFrame(input: {
  frameTitle: string;
  projectName?: string;
  app: SuiteCompanionApp;
}): CompanionAppLink {
  const qs = new URLSearchParams();
  if (input.projectName?.trim()) qs.set("project", input.projectName.trim());
  qs.set("section", input.frameTitle.trim() || "Section");
  const query = qs.toString();
  if (input.app === "draft") {
    return {
      app: "draft",
      label: "Open in Draft",
      url: `https://draft.amalgative.com/?${query}`,
      desktopUrl: `amalgative-draft://open?${query}`,
    };
  }
  return {
    app: "redline",
    label: "Open in Redline",
    url: `https://redline.amalgative.com/?${query}`,
    desktopUrl: `amalgative-redline://open?${query}`,
  };
}

/**
 * Construct web + desktop companion deep-links from a Transmittal package form.
 */
export function buildCompanionDeepLinkFromTransmittal(input: {
  transmittalNo?: string;
  projectName?: string;
  recipient?: string;
  app: SuiteCompanionApp;
}): CompanionAppLink {
  const qs = new URLSearchParams();
  if (input.projectName?.trim()) qs.set("project", input.projectName.trim());
  if (input.transmittalNo?.trim()) qs.set("transmittal", input.transmittalNo.trim());
  if (input.recipient?.trim()) qs.set("recipient", input.recipient.trim());
  const query = qs.toString();
  const suffix = query ? `?${query}` : "";
  if (input.app === "draft") {
    return {
      app: "draft",
      label: "Open in Draft",
      url: `https://draft.amalgative.com/${suffix}`,
      desktopUrl: `amalgative-draft://open${suffix}`,
    };
  }
  return {
    app: "redline",
    label: "Open in Redline",
    url: `https://redline.amalgative.com/${suffix}`,
    desktopUrl: `amalgative-redline://open${suffix}`,
  };
}

/* ── BCF 3.0 JSON interop (matches Amalgative Draft & Redline BCF 3.0 JSON format) ── */

export interface Bcf3JsonVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Bcf3JsonViewpoint {
  readonly guid: string;
  readonly perspective_camera?: {
    readonly camera_view_point: Bcf3JsonVec3;
    readonly camera_direction: Bcf3JsonVec3;
    readonly camera_up_vector?: Bcf3JsonVec3;
    readonly field_of_view?: number;
  };
  readonly components?: {
    readonly selection?: readonly { readonly ifc_guid: string }[];
  };
}

export interface Bcf3JsonTopic {
  readonly guid: string;
  readonly topic_type?: "Clash" | "Issue" | string;
  readonly topic_status?: "Open" | "Resolved" | "Closed" | string;
  readonly title: string;
  readonly description?: string;
  readonly priority?: string;
  readonly creation_date?: string;
  readonly viewpoints?: readonly Bcf3JsonViewpoint[];
}

export interface Bcf3JsonPackage {
  readonly format: "bcf";
  readonly version: "3.0";
  readonly project: string;
  readonly topics: Bcf3JsonTopic[];
}

export interface ParsedBcf3Topic {
  guid: string;
  title: string;
  topicType: string;
  status: "Open" | "Resolved";
  priority: string;
  highPriority: boolean;
  description: string;
  creationDate: string;
  ifcGuids: string[];
}

const Bcf3JsonVec3Schema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});

const Bcf3JsonViewpointSchema = z.object({
  guid: z.string().min(1),
  perspective_camera: z
    .object({
      camera_view_point: Bcf3JsonVec3Schema,
      camera_direction: Bcf3JsonVec3Schema,
      camera_up_vector: Bcf3JsonVec3Schema.optional(),
      field_of_view: z.number().finite().optional(),
    })
    .passthrough()
    .optional(),
  components: z
    .object({
      selection: z.array(z.object({ ifc_guid: z.string() }).passthrough()).optional(),
    })
    .passthrough()
    .optional(),
}).passthrough();

const Bcf3JsonTopicSchema = z.object({
  guid: z.string().min(1),
  topic_type: z.string().optional(),
  topic_status: z.string().optional(),
  title: z.string().min(1),
  description: z.string().optional(),
  priority: z.string().optional(),
  creation_date: z.string().optional(),
  viewpoints: z.array(Bcf3JsonViewpointSchema).optional(),
}).passthrough();

const Bcf3JsonPackageSchema = z.object({
  format: z.literal("bcf"),
  version: z.string().refine((v) => v === "3.0" || v.startsWith("3."), {
    message: "Expected BCF version 3.0",
  }),
  project: z.string().optional().default(""),
  topics: z.array(Bcf3JsonTopicSchema),
}).passthrough();

export function parseBcf3JsonInput(
  raw: string,
):
  | { ok: true; project: string; topics: ParsedBcf3Topic[] }
  | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "BCF 3.0 JSON input is empty." };
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "BCF 3.0 input is not valid JSON." };
  }
  const parsed = Bcf3JsonPackageSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      error: `Invalid BCF 3.0 JSON: ${issue?.path.join(".") || "root"} — ${issue?.message ?? "schema mismatch"}`,
    };
  }
  const topics: ParsedBcf3Topic[] = parsed.data.topics.map((t) => {
    const statusRaw = (t.topic_status ?? "Open").trim();
    const resolved = /closed|resolved/i.test(statusRaw);
    const priority = (t.priority ?? "Normal").trim() || "Normal";
    const highPriority = /critical|high|blocker|urgent/i.test(priority);
    const ifcSet = new Set<string>();
    for (const vp of t.viewpoints ?? []) {
      for (const sel of vp.components?.selection ?? []) {
        const g = sel.ifc_guid.trim();
        if (g) ifcSet.add(g);
      }
    }
    return {
      guid: t.guid.trim(),
      title: t.title.trim(),
      topicType: (t.topic_type ?? "Issue").trim() || "Issue",
      status: resolved ? "Resolved" : "Open",
      priority,
      highPriority,
      description: (t.description ?? "").trim(),
      creationDate: (t.creation_date ?? "").trim(),
      ifcGuids: [...ifcSet],
    };
  });
  return {
    ok: true,
    project: parsed.data.project.trim() || "BCF 3.0 Coordination",
    topics,
  };
}

export interface RedlineAiaG703Row {
  itemNo: string;
  csiCode: string;
  description: string;
  scheduledValue: number;
  laborCost: number;
  materialCost: number;
  equipmentCost: number;
  subCost: number;
  workCompleted: number;
  balanceToFinish: number;
  retainage: number;
}

export interface RedlineAiaG703Schedule {
  projectTitle: string;
  generatedAt: string;
  regionalFactor: number;
  retainagePct: number;
  rows: RedlineAiaG703Row[];
  totalScheduledValue: number;
  totalLabor: number;
  totalMaterial: number;
  totalEquipment: number;
  totalSub: number;
  totalRetainage: number;
}

const RedlineAiaG703RowSchema = z.object({
  itemNo: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
  csiCode: z.string().optional().default("00 00 00"),
  description: z.string().min(1),
  scheduledValue: z.number().finite(),
  laborCost: z.number().finite().optional().default(0),
  materialCost: z.number().finite().optional().default(0),
  equipmentCost: z.number().finite().optional().default(0),
  subCost: z.number().finite().optional().default(0),
  workCompleted: z.number().finite().optional().default(0),
  balanceToFinish: z.number().finite().optional(),
  retainage: z.number().finite().optional(),
}).passthrough();

const RedlineAiaG703ScheduleSchema = z.object({
  projectTitle: z.string().optional().default("Project Schedule of Values"),
  generatedAt: z.string().optional().default(""),
  regionalFactor: z.number().finite().positive().optional().default(1),
  retainagePct: z.number().finite().min(0).max(100).optional().default(10),
  rows: z.array(RedlineAiaG703RowSchema),
}).passthrough();

function parseMoneyCell(raw: string): number {
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function roundMoney2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildRedlineAiaG703ScheduleFromRows(opts: {
  projectTitle?: string;
  generatedAt?: string;
  regionalFactor?: number;
  retainagePct?: number;
  rows: readonly RedlineAiaG703Row[];
}): RedlineAiaG703Schedule {
  const retainagePct =
    typeof opts.retainagePct === "number" && Number.isFinite(opts.retainagePct)
      ? Math.max(0, Math.min(100, opts.retainagePct))
      : 10;
  const regionalFactor =
    typeof opts.regionalFactor === "number" && Number.isFinite(opts.regionalFactor) && opts.regionalFactor > 0
      ? opts.regionalFactor
      : 1;
  let totalScheduledValue = 0;
  let totalLabor = 0;
  let totalMaterial = 0;
  let totalEquipment = 0;
  let totalSub = 0;
  let totalRetainage = 0;
  const normalizedRows: RedlineAiaG703Row[] = opts.rows.map((r, idx) => {
    const scheduledValue = roundMoney2(r.scheduledValue);
    const laborCost = roundMoney2(r.laborCost);
    const materialCost = roundMoney2(r.materialCost);
    const equipmentCost = roundMoney2(r.equipmentCost);
    const subCost = roundMoney2(r.subCost);
    const workCompleted = roundMoney2(r.workCompleted);
    const balanceToFinish = roundMoney2(
      Number.isFinite(r.balanceToFinish) ? r.balanceToFinish : scheduledValue - workCompleted,
    );
    const retainage = roundMoney2(
      Number.isFinite(r.retainage) ? r.retainage : (scheduledValue * retainagePct) / 100,
    );
    totalScheduledValue = roundMoney2(totalScheduledValue + scheduledValue);
    totalLabor = roundMoney2(totalLabor + laborCost);
    totalMaterial = roundMoney2(totalMaterial + materialCost);
    totalEquipment = roundMoney2(totalEquipment + equipmentCost);
    totalSub = roundMoney2(totalSub + subCost);
    totalRetainage = roundMoney2(totalRetainage + retainage);
    return {
      itemNo: r.itemNo.trim() || String(idx + 1).padStart(2, "0"),
      csiCode: r.csiCode.trim() || "00 00 00",
      description: r.description.trim(),
      scheduledValue,
      laborCost,
      materialCost,
      equipmentCost,
      subCost,
      workCompleted,
      balanceToFinish,
      retainage,
    };
  });
  return {
    projectTitle: opts.projectTitle?.trim() || "Project Schedule of Values",
    generatedAt: opts.generatedAt?.trim() || "",
    regionalFactor,
    retainagePct,
    rows: normalizedRows,
    totalScheduledValue,
    totalLabor,
    totalMaterial,
    totalEquipment,
    totalSub,
    totalRetainage,
  };
}

/**
 * Parse an Amalgative Redline 5D AIA G702/G703 Schedule of Values payload (JSON or RFC-4180 CSV).
 */
export function parseRedline5dSovInput(
  text: string,
):
  | { ok: true; format: "json" | "csv"; schedule: RedlineAiaG703Schedule }
  | { ok: false; error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "Redline 5D SOV input is empty." };

  if (trimmed.startsWith("{")) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: "Redline 5D SOV JSON could not be parsed." };
    }
    const unwrapped =
      raw && typeof raw === "object" && !Array.isArray(raw) && "schedule" in (raw as Record<string, unknown>)
        ? (raw as Record<string, unknown>).schedule
        : raw;
    const parsed = RedlineAiaG703ScheduleSchema.safeParse(unwrapped);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return {
        ok: false,
        error: `Invalid Redline 5D SOV JSON: ${issue?.path.join(".") || "root"} — ${issue?.message ?? "schema mismatch"}`,
      };
    }
    if (parsed.data.rows.length === 0) {
      return { ok: false, error: "Redline 5D SOV JSON contains no line items." };
    }
    const retainagePct = parsed.data.retainagePct;
    const rows: RedlineAiaG703Row[] = parsed.data.rows.map((r) => ({
      itemNo: r.itemNo,
      csiCode: r.csiCode,
      description: r.description,
      scheduledValue: r.scheduledValue,
      laborCost: r.laborCost,
      materialCost: r.materialCost,
      equipmentCost: r.equipmentCost,
      subCost: r.subCost,
      workCompleted: r.workCompleted,
      balanceToFinish: r.balanceToFinish ?? r.scheduledValue - r.workCompleted,
      retainage: r.retainage ?? roundMoney2((r.scheduledValue * retainagePct) / 100),
    }));
    return {
      ok: true,
      format: "json",
      schedule: buildRedlineAiaG703ScheduleFromRows({
        projectTitle: parsed.data.projectTitle,
        generatedAt: parsed.data.generatedAt,
        regionalFactor: parsed.data.regionalFactor,
        retainagePct,
        rows,
      }),
    };
  }

  const csvRows = parseCsvRows(trimmed);
  if (csvRows.length < 2) {
    return { ok: false, error: "Redline 5D SOV CSV needs a header row and at least one line item." };
  }

  let projectTitle = "Project Schedule of Values";
  let generatedAt = "";
  let regionalFactor = 1;
  let retainagePct = 10;
  let headerRowIdx = 0;

  const firstLower = csvRows[0]!.map((c) => c.trim().toLowerCase());
  if (firstLower[0] === "project" && csvRows.length >= 3) {
    projectTitle = (csvRows[0]![1] ?? "").trim() || projectTitle;
    for (let i = 2; i < csvRows[0]!.length - 1; i += 2) {
      const k = (csvRows[0]![i] ?? "").trim().toLowerCase();
      const v = (csvRows[0]![i + 1] ?? "").trim();
      if (k === "date") generatedAt = v;
      else if (k.includes("regional")) {
        const rf = Number(v);
        if (Number.isFinite(rf) && rf > 0) regionalFactor = rf;
      } else if (k.includes("retainage")) {
        const rp = Number(v.replace(/%/g, ""));
        if (Number.isFinite(rp) && rp >= 0 && rp <= 100) retainagePct = rp;
      }
    }
    headerRowIdx = 1;
  }

  const headers = csvRows[headerRowIdx]!.map((h) => h.trim().toLowerCase());
  const findCol = (...patterns: (string | RegExp)[]) =>
    headers.findIndex((h) => patterns.some((p) => (typeof p === "string" ? h === p : p.test(h))));

  const itemIdx = findCol("item no.", "item no", "item", "#");
  const csiIdx = findCol("csi code", "csi", "cost code");
  const descIdx = findCol("description of work", "description", "work item", "name");
  const valIdx = findCol("scheduled value", "value", "amount");
  const laborIdx = findCol("labor", "labor cost");
  const matIdx = findCol("material", "material cost");
  const equipIdx = findCol("equipment", "equipment cost");
  const subIdx = findCol("subcontractor", "sub", "sub cost");
  const compIdx = findCol("work completed", "completed", "this period");
  const balIdx = findCol("balance to finish", "balance");
  const retIdx = findCol(/^retainage/);

  if (descIdx === -1 || valIdx === -1) {
    return {
      ok: false,
      error: "Redline 5D SOV CSV must include Description of Work and Scheduled Value columns.",
    };
  }

  if (retIdx >= 0) {
    const rm = /\((\d+(?:\.\d+)?)%\)/.exec(headers[retIdx]!);
    if (rm) {
      const rp = Number(rm[1]);
      if (Number.isFinite(rp) && rp >= 0 && rp <= 100) retainagePct = rp;
    }
  }

  const rows: RedlineAiaG703Row[] = [];
  for (let r = headerRowIdx + 1; r < csvRows.length; r++) {
    const cells = csvRows[r]!;
    const cell = (idx: number) => (idx >= 0 && idx < cells.length ? (cells[idx] ?? "").trim() : "");
    const itemNo = cell(itemIdx);
    if (itemNo.toUpperCase() === "TOTAL") continue;
    const description = cell(descIdx);
    if (!description) continue;
    const scheduledValue = parseMoneyCell(cell(valIdx));
    const workCompleted = parseMoneyCell(cell(compIdx));
    const balanceToFinish = balIdx >= 0 && cell(balIdx) ? parseMoneyCell(cell(balIdx)) : scheduledValue - workCompleted;
    const retainage =
      retIdx >= 0 && cell(retIdx) ? parseMoneyCell(cell(retIdx)) : roundMoney2((scheduledValue * retainagePct) / 100);
    rows.push({
      itemNo: itemNo || String(rows.length + 1).padStart(2, "0"),
      csiCode: cell(csiIdx) || "00 00 00",
      description,
      scheduledValue,
      laborCost: parseMoneyCell(cell(laborIdx)),
      materialCost: parseMoneyCell(cell(matIdx)),
      equipmentCost: parseMoneyCell(cell(equipIdx)),
      subCost: parseMoneyCell(cell(subIdx)),
      workCompleted,
      balanceToFinish,
      retainage,
    });
  }

  if (rows.length === 0) {
    return { ok: false, error: "No SOV line items found in the Redline 5D CSV." };
  }

  return {
    ok: true,
    format: "csv",
    schedule: buildRedlineAiaG703ScheduleFromRows({
      projectTitle,
      generatedAt,
      regionalFactor,
      retainagePct,
      rows,
    }),
  };
}
