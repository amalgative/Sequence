import type { DocumentLink } from "./interop";
import type { Assignment } from "./permissions";

export interface DocumentSummaryRow {
  readonly linkId: string;
  readonly rowLabel: string;
  readonly title: string;
  readonly recordDocumentId: string | null;
  readonly url: string;
  readonly daysOfCover: number | null;
  readonly status: string;
}

/**
 * Format linked documents, submittals, and days-of-cover status as clean
 * shareable Markdown for design-team handoff or email summaries.
 */
export function formatDocumentsSummaryMarkdown(args: {
  sheetName: string;
  asOf: string;
  entries: readonly DocumentSummaryRow[];
  attachmentsCount: number;
  linkMetaById: ReadonlyMap<string, DocumentLink>;
}): string {
  const { sheetName, asOf, entries, attachmentsCount, linkMetaById } = args;
  const late = entries.filter((e) => e.status === "late").length;
  const atRisk = entries.filter((e) => e.status === "atRisk").length;
  const lines: string[] = [
    `# Documents & Submittals — ${sheetName || "Untitled sheet"}`,
    `As of: ${asOf} · ${entries.length} linked documents (${late} late, ${atRisk} at risk) · ${attachmentsCount} row attachments`,
    "",
  ];
  if (entries.length === 0) {
    lines.push("_No linked documents on this sheet._");
    return lines.join("\n");
  }
  lines.push("| Title | Task | Revision | Issued | Required | Cover (d) | Status |");
  lines.push("| --- | --- | --- | --- | --- | ---: | --- |");
  for (const e of entries) {
    const meta = linkMetaById.get(e.linkId);
    const esc = (v: string) => v.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    const title = esc(e.title || e.url || e.recordDocumentId || e.linkId);
    const row = esc(e.rowLabel);
    const rev = esc(meta?.revision ?? "—");
    const issued = esc(meta?.issuedDate ?? "—");
    const required = esc(meta?.requiredByDate ?? "—");
    const cover = e.daysOfCover === null ? "—" : String(e.daysOfCover);
    lines.push(`| ${title} | ${row} | ${rev} | ${issued} | ${required} | ${cover} | ${e.status} |`);
  }
  return lines.join("\n");
}

export interface DynamicViewAuditRow {
  readonly name: string;
  readonly rows: number;
  readonly totalRows: number;
  readonly columns: number;
  readonly totalColumns: number;
  readonly editableColumns: number;
}

/**
 * Format role assignments and dynamic-view exposure counts as a concise
 * Markdown audit report for admin review.
 */
export function formatPermissionsAuditMarkdown(args: {
  sheetName: string;
  assignments: readonly Assignment[];
  dynamicViews: readonly DynamicViewAuditRow[];
}): string {
  const { sheetName, assignments, dynamicViews } = args;
  const lines: string[] = [
    `# Permissions Audit — ${sheetName || "Untitled sheet"}`,
    `${assignments.length} role assignment(s) · ${dynamicViews.length} dynamic view(s)`,
    "",
    "## Role Assignments",
  ];
  if (assignments.length === 0) {
    lines.push("_None defined._");
  } else {
    lines.push("| Kind | Principal | Role | Scope | Object |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const a of assignments) {
      const esc = (v: string) => v.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
      lines.push(
        `| ${a.principal.kind} | ${esc(a.principal.id)} | ${a.role} | ${a.scope} | ${esc(a.objectId || "*")} |`,
      );
    }
  }
  lines.push("", "## Dynamic Views");
  if (dynamicViews.length === 0) {
    lines.push("_None defined._");
  } else {
    lines.push("| View | Rows Exposed | Columns Exposed | Editable Columns |");
    lines.push("| --- | ---: | ---: | ---: |");
    for (const v of dynamicViews) {
      const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
      lines.push(
        `| ${esc(v.name)} | ${v.rows}/${v.totalRows} | ${v.columns}/${v.totalColumns} | ${v.editableColumns} |`,
      );
    }
  }
  return lines.join("\n");
}

export type CostVarianceCategory = "over" | "under" | "unbudgeted" | "onBudget";

export function classifyCostVariance(planned: number, actual: number): CostVarianceCategory {
  if (planned <= 0 && actual <= 0) return "unbudgeted";
  if (planned <= 0 && actual > 0) return "over";
  if (actual > planned) return "over";
  if (actual < planned) return "under";
  return "onBudget";
}

/**
 * Format sheet cost totals, budget revisions, earned-value headline figures,
 * and top cost-variance tasks into concise Markdown for stakeholder updates.
 */
export function formatCostSummaryMarkdown(args: {
  sheetName: string;
  baseCurrency: string;
  asOf: string;
  plannedTotal: number;
  revisedBac: number;
  ev: number | null;
  ac: number | null;
  cpi: number | null;
  rows: readonly { rowLabel: string; planned: number; actual: number; variance: number }[];
}): string {
  const esc = (v: string) => v.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const fmtMoney = (n: number | null) => (n === null || !Number.isFinite(n) ? "—" : `${args.baseCurrency} ${Math.round(n).toLocaleString("en-US")}`);
  const lines: string[] = [
    `# Cost & Budget Summary — ${args.sheetName || "Untitled sheet"}`,
    `As of: ${args.asOf || "—"} · Currency: ${args.baseCurrency} · Planned total: ${fmtMoney(args.plannedTotal)} · Revised BAC: ${fmtMoney(args.revisedBac)}`,
  ];
  if (args.ev !== null || args.ac !== null || args.cpi !== null) {
    lines.push(
      `EV: ${fmtMoney(args.ev)} · AC: ${fmtMoney(args.ac)} · CPI: ${args.cpi === null ? "—" : args.cpi.toFixed(2)}`,
    );
  }
  lines.push("");
  if (args.rows.length === 0) {
    lines.push("_No costed tasks to summarize._");
    return lines.join("\n");
  }
  lines.push("| Task | Planned | Actual | Variance |");
  lines.push("| --- | ---: | ---: | ---: |");
  for (const r of args.rows) {
    const sign = r.variance > 0 ? "+" : "";
    lines.push(`| ${esc(r.rowLabel)} | ${fmtMoney(r.planned)} | ${fmtMoney(r.actual)} | ${sign}${fmtMoney(r.variance)} |`);
  }
  return lines.join("\n");
}

export interface ReportMarkdownColumn {
  readonly id: string;
  readonly name: string;
}

export type ReportMarkdownLine =
  | { readonly kind: "group"; readonly label: string }
  | { readonly kind: "row" | "summary"; readonly text: Record<string, string> };

/**
 * Format an open ReportView result into a shareable Markdown table (preserving group headings).
 */
export function formatReportMarkdown(
  reportName: string,
  columns: readonly ReportMarkdownColumn[],
  lines: readonly ReportMarkdownLine[],
): string {
  const esc = (v: string) => v.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const out: string[] = [`# ${reportName || "Report"}`, ""];
  if (columns.length === 0 || lines.length === 0) {
    out.push("_No matching rows._");
    return out.join("\n");
  }
  out.push(`| ${columns.map((c) => esc(c.name)).join(" | ")} |`);
  out.push(`| ${columns.map(() => "---").join(" | ")} |`);
  for (const l of lines) {
    if (l.kind === "group") {
      out.push(`| ${[`**${esc(l.label)}**`, ...columns.slice(1).map(() => "")].join(" | ")} |`);
    } else {
      out.push(`| ${columns.map((c) => esc(l.text[c.id] ?? "")).join(" | ")} |`);
    }
  }
  return out.join("\n");
}

export function formatBackupsSummaryMarkdown(args: {
  sheetName: string;
  where: string;
  backups: readonly { when: string; name: string | null; rows: number | null; size: number }[];
}): string {
  const esc = (v: string) => v.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const out: string[] = [
    `# Backup Inventory — ${args.sheetName || "Workspace"}`,
    `Location: ${args.where || "Local storage"} · Count: ${args.backups.length}`,
    "",
  ];
  if (args.backups.length === 0) {
    out.push("_No backups recorded._");
    return out.join("\n");
  }
  out.push("| Timestamp | Schedule | Rows | Size (bytes) |");
  out.push("| --- | --- | ---: | ---: |");
  for (const b of args.backups) {
    out.push(`| ${esc(b.when)} | ${esc(b.name ?? "Unnamed")} | ${b.rows === null ? "—" : b.rows} | ${b.size} |`);
  }
  return out.join("\n");
}
