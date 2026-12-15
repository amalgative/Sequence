/**
 * §13.4's audit export — "the activity log is filterable and exportable, which is
 * what an audit or a claim actually needs".
 *
 * ⚠⚠ **That last clause is the whole brief, and it changes what this file does.** An
 * export destined for a claim is read by somebody who was not there, months later,
 * often adversarially. Two things follow, and neither is decoration:
 *
 * 1. **It carries its own PROVENANCE.** Which record it came from, the window it
 *    covers, how many entries exist beyond that window, and — stated plainly —
 *    that an author is a name somebody declared rather than one anybody verified.
 *    A spreadsheet of timestamps with no provenance invites being read as more than
 *    it is, and in a claim that is the expensive direction to be wrong in.
 * 2. **It is inert.** See `csvCell`: a value beginning `=`, `+`, `-` or `@` is a
 *    FORMULA to a spreadsheet, so an export is a script somebody else runs on open unless
 *    it is neutralised.
 */

import type { HistoryEntry } from "./history";
import { entriesForRow, newestFirst } from "./history";
import type { AutomationRun } from "./automation";
import type { WorkflowRequest } from "./workflowRequest";

export const HISTORY_EXPORT_FORMATS = ["csv", "json"] as const;
export type HistoryExportFormat = (typeof HISTORY_EXPORT_FORMATS)[number];

/** §13.4's "filterable" — every axis a claim is argued along. */
export interface HistoryFilter {
  rowId?: string;
  columnId?: string;
  author?: string;
  /**
   * §13.4's four kinds.
   *
   * ⚠ Added 2026-08-12 with the History panel. The panel filtered by kind and
   * the export could not, so narrowing to "sheet and permissions" and exporting
   * returned everything — a control that appears to scope the file and does not.
   */
  kind?: HistoryEntry["kind"];
  /** Inclusive epoch-ms bounds. */
  from?: number;
  to?: number;
}

export function filterHistory(entries: HistoryEntry[], f: HistoryFilter): HistoryEntry[] {
  return entries.filter((e) => {
    if (f.rowId !== undefined && e.rowId !== f.rowId) return false;
    if (f.columnId !== undefined && e.columnId !== f.columnId) return false;
    if (f.kind !== undefined && e.kind !== f.kind) return false;
    // ⚠ Matched WHOLE: both logs hold a person — the room's sessions are dropped where its record
    // is adopted (`personOfRoomAuthor`), so filtering by a person still catches every session they
    // worked in, and an identity holding a `#` ("ann#site2") is not filed under "ann".
    if (f.author !== undefined && e.author !== f.author) return false;
    if (f.from !== undefined && e.at < f.from) return false;
    if (f.to !== undefined && e.at > f.to) return false;
    return true;
  });
}

/**
 * One CSV field, quoted and made inert.
 *
 * ⚠⚠ **The leading apostrophe is a SECURITY measure, not formatting.** A field
 * beginning `=`, `+`, `-` or `@` is a formula in every desktop and online spreadsheet — so an
 * exported cell reading `=HYPERLINK(...)` or `=cmd|...` executes when an auditor
 * opens the file. This is CSV injection, and an audit export is the worst possible
 * carrier for it: it is a document specifically produced to be opened by somebody
 * else, on another machine, in a spreadsheet.
 *
 * ⚠ **A programme legitimately contains such values** — a negative float reads
 * `-5d`, and a duration formula starts `=`. So they are prefixed rather than
 * stripped: the reader still sees the value, and the spreadsheet does not run it.
 *
 * ⚠ Quotes are doubled and every field is quoted, so a comma, a quote or a newline
 * inside a task name cannot shift the columns.
 */
export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const inert = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${inert.replace(/"/g, '""')}"`;
}

export interface ExportContext {
  /** Which record this came from — the room's, or this machine's. */
  source: "room" | "local";
  /** Total the source holds, which may exceed what is exported. */
  total: number;
  sheetName: string;
  /** Row id → row number, so an auditor sees §1.4's numbers rather than ids. */
  rowNumber?: (rowId: string) => number | null;
  columnName?: (columnId: string) => string;
  /** ⚠ An argument, never `Date.now()` — an export must be reproducible in a test. */
  exportedAt: number;
  /**
   * The filter that produced this file, so the header can say what it covers.
   *
   * ⚠⚠ **`history.export`'s own description promises "the window it covers" and
   * the header did not state it.** "Entries: 2 of 2" is true of a filtered
   * export and tells an auditor nothing about the filter — they cannot tell a
   * whole log from a slice, which for a document produced specifically to be
   * argued from is the difference that matters. Omitted means unfiltered, and
   * the header says that too rather than staying silent.
   */
  filter?: HistoryFilter;
  /**
   * §13.4's retention window as it stood when this file was cut.
   *
   * ⚠⚠ **An export that does not state its window reads as the whole record.**
   * "Entries: 40 of 40" from a log that keeps 30 days is true and misleading: the
   * auditor cannot tell "nothing happened before March" from "nothing before March
   * was kept". So the header names the window, the moment it reaches back to, how
   * many entries it dropped by AGE, and — separately, as a warning — how many the
   * memory ceiling dropped while they were still inside it.
   */
  retention?: {
    /** `0` is no time window. */
    days: number;
    /** The oldest moment the window holds, or `null` with no window. */
    cutoff: number | null;
    droppedByAge: number;
    droppedByCap: number;
    /** The in-memory ceiling, `HISTORY_LIMIT`. */
    ceiling: number;
  };
}

/** The retention lines, or none when the caller supplied no window. */
function describeRetention(ctx: ExportContext): string[] {
  const r = ctx.retention;
  if (!r) return [];
  // ⚠ The room's record is the SERVER's, under the server's retention — stating
  // this machine's window over it would describe a policy that never touched it.
  if (ctx.source === "room") {
    return [`# Retention: kept by the server — this machine's retention window does not apply to it`];
  }
  const lines =
    r.days > 0 && r.cutoff !== null
      ? [
          `# Retention: ${r.days} day${r.days === 1 ? "" : "s"} — entries before ${new Date(r.cutoff).toISOString()} are not held here` +
            ` (${r.droppedByAge} dropped by age; they remain in the saved file)`,
        ]
      : [`# Retention: no time window — the newest ${r.ceiling} entries are held, however old`];
  if (r.droppedByCap > 0) {
    lines.push(
      `# WARNING: ${r.droppedByCap} entr${r.droppedByCap === 1 ? "y was" : "ies were"} dropped because the log reached its ${r.ceiling}-entry limit` +
        (r.days > 0 ? `, while still inside the retention window` : ``),
    );
  }
  return lines;
}

/** The applied filter, in a line an auditor can read. */
function describeFilter(f: HistoryFilter | undefined): string {
  const parts: string[] = [];
  if (f?.from !== undefined || f?.to !== undefined) {
    const from = f.from === undefined ? "the beginning" : new Date(f.from).toISOString();
    const to = f.to === undefined ? "now" : new Date(f.to).toISOString();
    parts.push(`dates ${from} to ${to}`);
  }
  if (f?.kind !== undefined) parts.push(`kind "${f.kind}"`);
  if (f?.author !== undefined) parts.push(`person "${f.author}"`);
  if (f?.rowId !== undefined) parts.push(`row ${f.rowId}`);
  if (f?.columnId !== undefined) parts.push(`column ${f.columnId}`);
  return parts.length === 0 ? "none — this is the whole record held by that source" : parts.join("; ");
}

/**
 * §13.4's export, as CSV with a provenance header.
 *
 * ⚠ **The header is COMMENT-prefixed (`#`) so a spreadsheet shows it as text**, and
 * it comes first so it cannot be separated from the data by a copy-paste. An export
 * whose provenance lives in a covering email arrives without one.
 */
export function toCsv(entries: HistoryEntry[], ctx: ExportContext): string {
  const rows = newestFirst(entries);
  const lines: string[] = [
    `# Amalgative Sequence — activity log`,
    `# Sheet: ${ctx.sheetName}`,
    `# Exported: ${new Date(ctx.exportedAt).toISOString()}`,
    ctx.source === "room"
      ? `# Source: the collaboration room — everyone's changes, as the server recorded them`
      : `# Source: THIS MACHINE only — a colleague's changes are not included`,
    `# Entries: ${rows.length} of ${ctx.total} held by that source`,
    // ⚠ Without this, a filtered export is indistinguishable from a whole one.
    `# Filter: ${describeFilter(ctx.filter)}`,
    // ⚠ Without this, a window's edge is indistinguishable from nothing happening.
    ...describeRetention(ctx),
    // ⚠ The sentence an auditor most needs and is least likely to be told.
    `# WARNING: the "who" is a name declared by the client, not an identity this`,
    `# system verified. Treat it as a claim, not as proof.`,
    ["When", "Change", "Row", "Column", "Before", "After", "Who"].map(csvCell).join(","),
  ];

  for (const e of rows) {
    const n = e.rowId ? (ctx.rowNumber?.(e.rowId) ?? null) : null;
    lines.push(
      [
        new Date(e.at).toISOString(),
        e.kind === "cell"
          ? "edit"
          : e.kind === "row"
            ? "row added"
            : e.kind === "rowDelete"
              ? "row deleted"
              : "sheet change",
        // ⚠ The row NUMBER when the row still exists, and the id when it does not —
        // a deleted row has no number, and inventing one would misdirect an auditor.
        // ⚠ A structure entry has no row at all, and an empty cell says so
        // honestly — a placeholder would file it under some unlucky row.
        n === null ? (e.rowId ?? "") : String(n),
        e.columnId ? (ctx.columnName?.(e.columnId) ?? e.columnId) : "",
        e.kind === "cell" ? e.before : "",
        // ⚠ A structure entry says what happened in prose — see `summary`.
        e.kind === "cell" ? e.after : (e.summary ?? ""),
        e.author ?? "(unidentified, on this machine)",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  // ⚠ Trailing newline: a file without one appends to the next line when
  // concatenated, which is what happens when several exports are assembled.
  return lines.join("\n") + "\n";
}

/** §13.4's row history, filtered and ready to export. */
export function rowAudit(entries: HistoryEntry[], rowId: string): HistoryEntry[] {
  return newestFirst(entriesForRow(entries, rowId));
}

export interface AuditJsonExtras {
  automationRuns?: readonly AutomationRun[];
  workflowRequests?: readonly WorkflowRequest[];
}

/**
 * Full structured audit JSON carrying provenance, history entries, automation
 * runs, and update/approval workflow decisions.
 */
export function toAuditJson(
  entries: HistoryEntry[],
  ctx: ExportContext,
  extras: AuditJsonExtras = {},
): string {
  const ordered = newestFirst(entries);
  const runs = [...(extras.automationRuns ?? [])].reverse();
  const requests = [...(extras.workflowRequests ?? [])].reverse();
  return (
    JSON.stringify(
      {
        schemaVersion: 1,
        provenance: {
          product: "Amalgative Sequence",
          sheetName: ctx.sheetName,
          exportedAt: new Date(ctx.exportedAt).toISOString(),
          source: ctx.source,
          entriesExported: ordered.length,
          totalHeld: ctx.total,
          filterDescription: describeFilter(ctx.filter),
          retention: ctx.retention ?? null,
          warning: "Author names are client-declared, not verified identities.",
        },
        entries: ordered.map((e) => {
          const rowNum = e.rowId ? (ctx.rowNumber?.(e.rowId) ?? null) : null;
          return {
            at: new Date(e.at).toISOString(),
            kind: e.kind,
            rowNumber: rowNum,
            rowId: e.rowId ?? null,
            column: e.columnId ? (ctx.columnName?.(e.columnId) ?? e.columnId) : null,
            before: e.kind === "cell" ? e.before : null,
            after: e.kind === "cell" ? e.after : (e.summary ?? null),
            author: e.author ?? null,
          };
        }),
        automationRuns: runs,
        workflowRequests: requests,
      },
      null,
      2,
    ) + "\n"
  );
}
