/**
 * §5.5's look-ahead as an `.xlsx` workbook — "Exportable to PDF and XLSX in one
 * action".
 *
 * ⚠⚠ **Through `writeWorkbook`, the schedule export's own writer.** The module
 * header of `engine/lookahead.ts` said for two months that XLSX "needs a library
 * the project does not carry"; `xlsx.ts` had been writing workbooks without one
 * the whole time. No dependency was added, and no second package writer exists.
 *
 * ⚠⚠ **The data date is on the artifact, in row 1.** The window rolls from it,
 * and "the three-week look-ahead" is not a document — "the three-week
 * look-ahead as of the 14th" is. A workbook read a week later must still say
 * which week it was.
 *
 * ⚠ **The CONSTRAINTS column is the reason this export exists**, and it carries
 * exactly the sentences the panel prints, joined — a flag the panel shows and the
 * workbook drops would be the two-copies defect again. What the flags do NOT
 * cover (Record's records) is said in the fidelity report, so the person sending
 * the file reads it before the foreman does.
 */

import type { Lookahead, LookaheadReason } from "../../engine/lookahead";
import type { ReportBuilder } from "../fidelity";
import { cellRef, numberCell, textCell, writeWorkbook } from "./xlsx";

export interface LookaheadXlsxInput {
  la: Lookahead;
  /** The schedule's name — the tab, and the title. */
  sheetName: string;
  /** Where the window rolled from. */
  dataDate: string;
  /** True when no data date is set and the project start stood in for one. */
  dataDateIsFallback: boolean;
  /** The column the rows are grouped by, by NAME — `null` when ungrouped. */
  groupName: string | null;
  /** Injected, so the same look-ahead exports the same bytes. */
  now: number;
  report?: ReportBuilder;
}

/** The same words the printed pack uses for why a row is on the sheet. */
export const LOOKAHEAD_WHY: Record<LookaheadReason, string> = {
  active: "In progress",
  starting: "Starts",
  predecessor: "Must finish first",
};

/** The header row, left to right. ⚠ Exported so a test reads the file against it rather than a copy. */
export function lookaheadXlsxHeader(grouped: string | null): string[] {
  return [
    ...(grouped ? [grouped] : []),
    "Task",
    "Why",
    "Start",
    "Finish",
    "Float (days)",
    "Critical",
    "% complete",
    "Crew",
    "Owner",
    "Holding up",
    "Constraints",
  ];
}

export function toLookaheadXlsx(input: LookaheadXlsxInput): Uint8Array {
  const { la, report } = input;
  const nameOf = (id: string) => la.rows.find((r) => r.rowId === id)?.name ?? id;
  const head = lookaheadXlsxHeader(input.groupName);
  const flagged = la.rows.filter((r) => r.flags.length > 0).length;

  if (report) {
    report.carried("Look-ahead rows", la.rows.length);
    if (flagged > 0) report.carried("Rows with constraint flags", flagged);
    report.approximated(
      "Constraint flags",
      "The flags come from this schedule alone: an unfinished predecessor, a start constraint after the data date, the date by which a resource with a lead time has to be ordered, and work with nobody assigned. Open RFIs, submittals, permits and document approvals are kept in Record and are not read here.",
    );
    report.approximated(
      "Dates",
      "Start and finish dates are written as text, as they read on screen, so they sort as text rather than by date. Float and percent complete are real numbers.",
    );
  }

  const title =
    `${input.sheetName || "Schedule"}: look-ahead ${la.from} to ${la.to}, from the data date ${input.dataDate}` +
    (input.dataDateIsFallback ? " (the project start, as no data date is set)" : "") +
    ` · ${la.counts.starting} starting, ${la.counts.active} in progress, ${la.counts.predecessor} holding work up, ${flagged} with constraints`;

  const rowsXml: string[] = [
    `<row r="1">${textCell(0, 1, title, 1)}</row>`,
    `<row r="2">${head.map((h, i) => textCell(i, 2, h, 1)).join("")}</row>`,
  ];

  let n = 3;
  for (const g of la.groups) {
    for (const r of g.rows) {
      const cells: string[] = [];
      let c = 0;
      const text = (v: string) => cells.push(textCell(c++, n, v));
      const num = (v: number) => cells.push(numberCell(c++, n, v));
      if (input.groupName) text(g.key);
      text(r.name);
      text(LOOKAHEAD_WHY[r.reason]);
      text(r.start);
      text(r.finish);
      // ⚠ A finished task has NO float (blank, as in the established schedulers — c614129), so the cell is left empty, not 0.
      if (r.totalFloat === null) c++;
      else num(r.totalFloat);
      text(r.critical ? "Yes" : "");
      num(Math.round(r.percentComplete));
      text(r.crew ?? "");
      text(r.owner ?? "");
      // ⚠ NAMES, not ids. `blocking` holds row ids and a workbook of ids is a
      // workbook nobody on site can read.
      text(r.blocking.map(nameOf).join(", "));
      text(r.flags.map((f) => f.text).join("; "));
      rowsXml.push(`<row r="${n}">${cells.join("")}</row>`);
      n++;
    }
  }

  return writeWorkbook(
    {
      tabName: "Look-ahead",
      fallbackName: "Look-ahead",
      rowsXml,
      lastRef: cellRef(head.length - 1, Math.max(2, n - 1)),
      frozenRows: 2,
      widths: [...(input.groupName ? [16] : []), 32, 16, 11, 11, 11, 9, 11, 22, 22, 28, 60],
    },
    input.now,
  );
}
