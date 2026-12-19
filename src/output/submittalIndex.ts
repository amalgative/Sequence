import type { SubmittalIndexEntry } from "../model/suiteInterop";
import type { MeasureText, PlottedPage } from "./draw";
import { tablePages, type PackTable } from "./packPages";
import { applyArchitecturalTitleBlock } from "./titleBlock";

export interface SubmittalIndexPdfOptions {
  readonly projectName: string;
  readonly clientName?: string;
  readonly generatedDate: string;
  readonly family?: string;
  readonly measure?: MeasureText;
  readonly accent?: string;
  readonly logoDataUrl?: string | null;
}

/**
 * Build a `PackTable` representation of the cross-sheet Submittal Package Index.
 */
export function submittalPackageIndexTable(
  entries: readonly SubmittalIndexEntry[],
  opts: { projectName: string; generatedDate: string },
): PackTable {
  const approved = entries.filter((e) => e.approval === "Approved").length;
  const revise = entries.filter((e) => e.approval === "Revise").length;
  const hold = entries.filter((e) => e.approval === "Hold").length;
  const draftCount = entries.filter((e) => e.companionApp === "draft").length;
  const redlineCount = entries.filter((e) => e.companionApp === "redline").length;

  return {
    title: `${opts.projectName || "Project"} — Submittal Package Index`,
    notes: [
      `${entries.length} drawing/document deliverable${entries.length === 1 ? "" : "s"} · Draft: ${draftCount} · Redline: ${redlineCount} · Approved: ${approved} · Revise: ${revise} · Hold: ${hold} · Generated ${opts.generatedDate}`,
    ],
    columns: [
      { name: "Sheet", width: 0.9, align: "left" },
      { name: "Rev", width: 0.7, align: "left" },
      { name: "Document / Drawing", width: 2.4, align: "left" },
      { name: "App", width: 0.8, align: "left" },
      { name: "Deliverable", width: 2.0, align: "left" },
      { name: "Approval", width: 0.9, align: "left" },
      { name: "Status", width: 1.0, align: "left" },
      { name: "Date", width: 1.0, align: "left" },
    ],
    rows: entries.map((e) => ({
      cells: [
        e.sheetNo || "—",
        e.revision || "—",
        e.documentName,
        e.companionApp === "draft" ? "Draft" : e.companionApp === "redline" ? "Redline" : "Doc",
        `${e.rowTitle}${e.sheetName ? ` (${e.sheetName})` : ""}`,
        e.approval || "—",
        e.status || "—",
        e.scheduledDate || "—",
      ],
      bold: e.approval === "Hold" || e.approval === "Revise",
    })),
    empty: "No Draft/Redline drawings or document links found in this project.",
  };
}

/**
 * Render an architectural 11×17 landscape Submittal Package Index cover sheet set
 * with perimeter border and bottom-right title block.
 */
export function submittalPackageIndexToPdfPages(
  entries: readonly SubmittalIndexEntry[],
  opts: SubmittalIndexPdfOptions,
): PlottedPage[] {
  const table = submittalPackageIndexTable(entries, opts);
  const raw = tablePages({
    table,
    style: {
      size: "11x17 landscape",
      family: opts.family ?? "sans-serif",
      measure: opts.measure,
      accent: opts.accent ?? "#2e7d32",
    },
  });
  return applyArchitecturalTitleBlock(raw, {
    clientName: opts.clientName,
    title: `${opts.projectName || "Project"} — Submittal Index`,
    sheetLabel: "G-001 · 11X17 LANDSCAPE",
    date: opts.generatedDate,
    logoDataUrl: opts.logoDataUrl,
  });
}
