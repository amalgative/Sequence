/**
 * Editing a hammock / level-of-effort row — `spec.md` §4.11.
 *
 * Every surface that binds or clears a hammock (Grid cell edit, Row detail panel,
 * and `row.setHammock` / `row.clearHammock` actions) routes through here so they
 * enforce the same rules and speak with one voice:
 *
 * - Not on a summary (its dates come from its children, §1.3).
 * - Start and finish endpoints must exist and may not be the hammock itself.
 * - A hammock cannot drive another row (`linksOf.successors`) or form a cycle
 *   through the engine (`scheduleSheet` / `describeCycle`).
 */

import { findSystemColumn, type Sheet } from "../model";
import { encodeHammock, readHammock, type HammockEnd, type HammockSpec } from "../model/hammockCell";
import { linksOf } from "../model/linkEdit";
import { rowLabel } from "../model/linkChain";
import { scheduleSheet } from "./bridge";
import { describeCycle } from "./schedule/graph";

export interface HammockWrite {
  rowId: string;
  columnId: string;
  value: string;
  hammock: HammockSpec | null;
  text: string;
}

export type HammockPlan = HammockWrite | { error: string };

export const NO_HAMMOCK_SCHEDULE = "This sheet has no schedule, so a row cannot be bound as a hammock.";

export function planSetHammock(
  sheet: Sheet,
  rowId: string,
  startRow: string,
  startEnd: HammockEnd,
  finishRow: string,
  finishEnd: HammockEnd,
  name: string,
): HammockPlan {
  const col = findSystemColumn(sheet.columns, "hammock");
  if (!col || !sheet.scheduleEnabled) return { error: NO_HAMMOCK_SCHEDULE };
  const row = sheet.rows.find((r) => String(r.id) === rowId);
  const label = rowLabel(sheet);
  const who = name || label(rowId);
  if (!row) return { error: `There is no row ${rowId} on this sheet.` };

  if (sheet.rows.some((r) => r.parentId === rowId)) {
    return { error: `${who} is a summary — its dates come from its children, so it cannot be a hammock.` };
  }
  if (!sheet.rows.some((r) => String(r.id) === startRow)) {
    return { error: `There is no row ${startRow} on this sheet for the start endpoint.` };
  }
  if (!sheet.rows.some((r) => String(r.id) === finishRow)) {
    return { error: `There is no row ${finishRow} on this sheet for the finish endpoint.` };
  }
  if (startRow === rowId || finishRow === rowId) {
    return { error: `${who} cannot anchor a hammock to itself.` };
  }

  const outgoing = linksOf(sheet, rowId).successors;
  if (outgoing.length > 0) {
    return {
      error: `${who} drives ${outgoing.map((s) => label(s.rowId)).join(", ")} — unlink outgoing logic first, because a hammock is driven, never driving.`,
    };
  }

  const spec: HammockSpec = {
    start: { rowId: startRow, end: startEnd },
    finish: { rowId: finishRow, end: finishEnd },
  };
  const encoded = encodeHammock(spec);
  const candidate: Sheet = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      String(r.id) === rowId ? { ...r, cells: { ...r.cells, [col.id]: encoded } } : r,
    ),
  };
  const checked = scheduleSheet(candidate);
  if (checked && checked.cycles.length > 0) {
    return {
      error: `${who} cannot use those hammock endpoints because they create a cycle: ${checked.cycles.map(describeCycle).join("; ")}.`,
    };
  }

  return {
    rowId,
    columnId: col.id,
    value: encoded,
    hammock: spec,
    text: `${who}: hammock anchored from ${label(startRow)} (${startEnd}) to ${label(finishRow)} (${finishEnd}).`,
  };
}

export function planClearHammock(sheet: Sheet, rowId: string, name: string): HammockPlan {
  const col = findSystemColumn(sheet.columns, "hammock");
  if (!col || !sheet.scheduleEnabled) return { error: NO_HAMMOCK_SCHEDULE };
  const row = sheet.rows.find((r) => String(r.id) === rowId);
  const label = rowLabel(sheet);
  const who = name || label(rowId);
  if (!row) return { error: `There is no row ${rowId} on this sheet.` };

  const current = readHammock(row.cells[col.id]);
  if (!("error" in current) && !current.hammock) {
    return { error: `${who} is not a hammock row.` };
  }

  return {
    rowId,
    columnId: col.id,
    value: "",
    hammock: null,
    text: `${who}: converted back to an ordinary task.`,
  };
}
