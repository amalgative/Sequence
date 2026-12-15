/**
 * §12.11's CSV export — "Flat, with a WBS code column to carry hierarchy",
 * and §17.2's principle: "export is not a retention hostage; a customer who
 * wants to leave can take a working schedule with them".
 *
 * Pure, like `output/plot.ts` and for the same reason: what a schedule exports
 * as should be testable without a store, a file chooser or a running app.
 *
 * ⚠⚠ **Every cell comes from `rowDetailFields`, not from a switch written
 * here.** That is the module `model/derived.ts` was extracted to end — the grid
 * and the plotter each carried their own copy of "what does the Critical column
 * show", and a variance-keyed rule once matched in the grid and nowhere else. A
 * fourth copy living in the exporter would mean a client's spreadsheet could
 * disagree with the screen it was taken from, which is the one thing an export
 * must never do.
 */

import { activeBaseline } from "../../model/baseline";
import type { Sheet } from "../../model/sheet";
import type { ScheduleResult } from "../../engine/schedule/types";
import { csvCell } from "../../model/historyExport";
import { rowDetailFields } from "../../model/rowDetail";
import { sheetBackedReader } from "../../model/sheetBacked";
import type { Resource } from "../../model/resource";
import { wbsCodes } from "../../model/row";
import { recurringTaskIds } from "../../model/recurrence";
import type { ReportBuilder } from "../fidelity";
import { defaultExportColumns, reportPauses } from "./exportColumns";

export interface ScheduleCsvInput {
  /**
   * §5.1's on-demand comparison, from `view.compareBaselineId`.
   *
   * ⚠⚠ **Ruled 2026-08-22 that the comparison REACHES THE EXPORTS**, not only
   * the screen. That makes naming it non-optional: an export whose variance
   * columns are read against a non-primary baseline, and does not say so, is a
   * document that misrepresents itself. The fidelity report carries the name.
   */
  compareBaselineId?: string | null;
  sheet: Sheet;
  /** `null` when the sheet is unscheduled — every derived column then exports blank. */
  result: ScheduleResult | null;
  /**
   * §12.11's WBS code column, first. On by default: in a flat file it is the
   * ONLY carrier of hierarchy, and a CSV of a 400-row programme with the
   * indentation silently dropped is a different document from the one on screen.
   */
  wbs?: boolean;
  /** Column ids in order. Omit for every column not hidden — and Splits when a task is paused (`exportColumns.ts`). */
  columnIds?: string[];
  /**
   * §8.2's computed cost per row.
   *
   * ⚠ `model/derived.ts` warns that ALL its callers must pass this or the
   * surfaces disagree about what a row costs. This is the fourth caller.
   */
  costOf?: (rowId: string) => number | null | undefined;
  /**
   * §17.3's fidelity report. Optional, so every existing caller is unchanged and
   * a caller that does not want one pays nothing.
   *
   * ⚠⚠ **Filled HERE rather than assembled by the action**, at the points the
   * decisions are actually made. A report built outside the exporter is a second
   * copy of "what CSV cannot carry", free to drift from what the code does — and
   * a fidelity report that has drifted is worse than none, because it is
   * believed.
   */
  report?: ReportBuilder;
  /**
   * §7.1's pool, for §7.3's Resources column — `plan.md` D21.
   *
   * ⚠ Without it that column exports BLANK while the grid shows who is on the
   * row. The same shape, and the same reason, as `costOf` above: the pool is
   * workspace-level and this module is pure.
   */
  pool?: Resource[];
}

export function toScheduleCsv(input: ScheduleCsvInput): string {
  const { sheet, result, wbs = true, columnIds, costOf, report } = input;

  const columns = columnIds
    ? columnIds.map((id) => sheet.columns.find((c) => c.id === id)).filter((c) => c !== undefined)
    : defaultExportColumns(sheet);

  if (report) {
    report.carried("Columns", columns.length);
    reportPauses(report, sheet, columns);
    // ⚠ Hierarchy is APPROXIMATED, not carried: the indentation becomes a code in
    // a column, which is a different document from the one on screen even though
    // no information is lost. Saying "carried" would be the comfortable lie.
    if (wbs) report.approximated("Row hierarchy", "Flattened to a WBS code column — CSV has nowhere else to put it.");
    else report.dropped("Row hierarchy", "The WBS column was turned off, so nothing in this file carries the indentation.");
    /**
     * Recurring tasks (0.6.5) — the occurrences are real rows and go out as rows; the PATTERN has no
     * place in a delimited file. Said, in the Schedule XML and XER lines' words, because a reader
     * opening the file sees a run of dated rows and nothing that says they repeat.
     */
    const recurring = recurringTaskIds(sheet).length;
    if (recurring) {
      report.approximated(
        "recurring task",
        "Each recurring task is written as its own row followed by every occurrence as an ordinary row on its scheduled dates. CSV has no place for the pattern itself, so the file shows the occurrences but not how they repeat; opened again, here or anywhere else, they are ordinary tasks that do not repeat.",
        recurring,
      );
    }
    const hidden = sheet.columns.length - columns.length;
    if (hidden > 0) {
      report.dropped("Hidden columns", "Hidden columns are left out of the file. Show them in the sheet first if you need them.", hidden);
    }
    // Facts about the FORMAT rather than about a code path — recorded here
    // because this is the file that knows what CSV is, and the action does not.
    if (sheet.formatRules.length) {
      report.dropped("Conditional formatting rules", "Conditional formatting styles the grid and the bars; delimited text has no styling at all.", sheet.formatRules.length);
    }
    if (sheet.baselines.length) {
      /**
       * ⚠⚠ **This said "only the PRIMARY baseline's variance columns export" and
       * §5.1's on-demand comparison made that false.** An export read against a
       * non-primary baseline that does not SAY so is a document which
       * misrepresents itself — so the report names the one actually used.
       */
      const used = activeBaseline(sheet, input.compareBaselineId);
      report.dropped(
        "Baselines",
        used
          ? `Variance columns export as values, against "${used.name}". The baselines themselves have no equivalent.`
          : "The baselines themselves have no equivalent, and no baseline is selected, so no variance columns export.",
        sheet.baselines.length,
      );
    }
    const assigned = Object.values(sheet.assignments).filter((a) => a.length > 0).length;
    if (assigned > 0) {
      report.dropped("Resource assignments", "Resource assignments are not a column, and a flat file has nowhere to put them.", assigned);
    }
  }

  /**
   * ⚠ The guard used to be `sheet.schedule.primaryBaselineId ? … : undefined`,
   * which was equivalent until §5.1's comparison existed and then wrong: a
   * comparison selected on a sheet with NO primary would have resolved to
   * nothing. `activeBaseline` already answers "none" when nothing resolves.
   */
  const baseline = activeBaseline(sheet, input.compareBaselineId);

  // ⚠ Computed over EVERY row, not the exported subset: a WBS code is positional
  // (`model/row.ts` — "positional and regenerate, never stored"), so numbering a
  // filtered set would produce codes that match nothing on the sheet.
  const codes = wbsCodes(sheet.rows);
  // §1.4's row numbers — what a predecessor is written as.
  const rowIds = sheet.rows.map((r) => String(r.id));

  const head = [...(wbs ? ["WBS"] : []), ...columns.map((c) => c.name)];
  const lines = [head.map(csvCell).join(",")];

  // §16.2's quantities — `plan.md` D21. ⚠ Without this the workbook and the CSV
  // print a quantity BLANK while the grid shows its value.
  const backed = sheetBackedReader(sheet, input.pool);
  for (const row of sheet.rows) {
    const fields = rowDetailFields(
      columns,
      row,
      result?.tasks.get(String(row.id)),
      baseline,
      costOf?.(String(row.id)),
      rowIds,
      backed,
    );
    const cells = [...(wbs ? [codes.get(row.id) ?? ""] : []), ...fields.map((f) => f.text)];
    lines.push(cells.map(csvCell).join(","));
  }

  // ⚠ CRLF and a trailing newline: RFC 4180, and it is what a desktop spreadsheet expects from a
  // .csv it did not write itself.
  return lines.join("\r\n") + "\r\n";
}
