import { type PasteReport, type SheetState } from "../sheetTypes";
import { UNDO_LIMIT, workingDayPredicate, gated, syncProjectSheets, recomputeFormulas, planFillSeries, notifyCommitted, unlockedOnly } from "../sheetHelpers";
import { newId, orderAtEnd, orderBetween, reconcileOrders, type RowId } from "../../model";
import { fillValues } from "../../model/fill";
import { isDerivedColumn } from "../../model/column";
import { coerce, editText } from "../../model/coerce";
import { detectIndent, parseTsv, stripIndent, toTsv, type Block } from "../tsv";
import type { SheetCommit, SheetGet, SheetSet } from "./artifactsSlice";

type ClipboardFillSlice = Pick<
  SheetState,
  "copyBlock" | "fillDown" | "fillSeries" | "clearBlock" | "fillRight" | "fillSeriesAcross" | "pasteAt"
>;

export function createClipboardFillSlice(
  set: SheetSet,
  get: SheetGet,
  commit: SheetCommit,
  noteLockSkipped: (rows: number) => void,
): ClipboardFillSlice {
  return {
    copyBlock: (rowIds, columnIds) => {
      const sheet = get().sheet;
      const block: Block = rowIds.map((rid) => {
        const row = sheet.rows.find((r) => r.id === rid);
        return columnIds.map((cid) => {
          const col = sheet.columns.find((c) => c.id === cid);
          return row && col ? editText(row.cells[cid] ?? null, col) : "";
        });
      });
      return toTsv(block);
    },

    fillDown: (rowId, columnId, count) =>
      commit((sheet) => {
        const at = sheet.rows.findIndex((r) => r.id === rowId);
        if (at < 0) return sheet;
        const value = sheet.rows[at].cells[columnId] ?? null;
        const rows = [...sheet.rows];
        const targets = rows.slice(at + 1, at + 1 + count).map((r) => r.id as string);
        const { allowed, skipped } = unlockedOnly(sheet, targets);
        noteLockSkipped(skipped);
        for (let i = 1; i <= count && at + i < rows.length; i++) {
          if (!allowed.has(rows[at + i].id as string)) continue; // §2.2 — locked
          rows[at + i] = {
            ...rows[at + i],
            cells: { ...rows[at + i].cells, [columnId]: value },
          };
        }
        return { ...sheet, rows };
      }),

    fillSeries: (columnIds, sourceRowIds, targetRowIds, calendarDays) => {
      if (targetRowIds.length === 0 || sourceRowIds.length === 0) return;
      commit((sheet) => {
        const plan = planFillSeries(sheet, columnIds, sourceRowIds, targetRowIds, calendarDays);
        const rows = sheet.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
        const indexOf = new Map(rows.map((r, i) => [r.id, i]));
        const { allowed, skipped } = unlockedOnly(sheet, targetRowIds as string[]);
        noteLockSkipped(skipped);
        for (const [columnId, values] of plan) {
          targetRowIds.forEach((id, i) => {
            const at = indexOf.get(id);
            if (at === undefined || !allowed.has(id as string)) return; // §2.2 — locked
            rows[at].cells[columnId] = values[i] ?? null;
          });
        }
        return { ...sheet, rows };
      });
    },

    clearBlock: (rowIds, columnIds) => {
      if (rowIds.length === 0 || columnIds.length === 0) return;
      commit((sheet) => {
        // §2.2 — Cut and Delete over a range clear through here; a locked row keeps its cells.
        const { allowed: wanted, skipped } = unlockedOnly(sheet, rowIds as string[]);
        noteLockSkipped(skipped);
        const colById = new Map(sheet.columns.map((c) => [c.id, c]));
        return {
          ...sheet,
          rows: sheet.rows.map((r) => {
            if (!wanted.has(r.id as string)) return r;
            const cells = { ...r.cells };
            for (const columnId of columnIds) {
              const column = colById.get(columnId);
              if (!column || isDerivedColumn(column)) continue;
              // ⚠ `""`, matching what the `Delete` key writes. `null` would be a
              // second way to say "empty" in a store that already has one, and
              // the two would eventually be compared.
              cells[columnId] = "";
            }
            return { ...r, cells };
          }),
        };
      });
    },

    fillRight: (rowIds, sourceColumnId, targetColumnIds) => {
      if (rowIds.length === 0 || targetColumnIds.length === 0) return;
      commit((sheet) => {
        const byId = new Map(sheet.rows.map((r) => [r.id, r]));
        const colById = new Map(sheet.columns.map((c) => [c.id, c]));
        const rows = sheet.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
        const indexOf = new Map(rows.map((r, i) => [r.id, i]));
        const { allowed, skipped } = unlockedOnly(sheet, rowIds as string[]);
        noteLockSkipped(skipped);

        for (const rowId of rowIds) {
          const at = indexOf.get(rowId);
          if (at === undefined || !allowed.has(rowId as string)) continue; // §2.2 — locked
          const value = byId.get(rowId)?.cells[sourceColumnId] ?? null;
          for (const columnId of targetColumnIds) {
            const column = colById.get(columnId);
            if (!column || isDerivedColumn(column)) continue;
            // An empty source clears the target — the same answer `fillDown`
            // gives, and the one that lets a fill undo a fill.
            if (value === null || value === undefined) {
              rows[at].cells[columnId] = null;
              continue;
            }
            const result = coerce(String(value), column);
            if (result.ok) rows[at].cells[columnId] = result.value;
          }
        }
        return { ...sheet, rows };
      });
    },

    fillSeriesAcross: (rowIds, sourceColumnIds, targetColumnIds, calendarDays) => {
      if (rowIds.length === 0 || sourceColumnIds.length === 0 || targetColumnIds.length === 0) return;
      commit((sheet) => {
        const byId = new Map(sheet.rows.map((r) => [r.id, r]));
        const colById = new Map(sheet.columns.map((c) => [c.id, c]));
        const isWorkingDay = workingDayPredicate(sheet, sourceColumnIds, rowIds, byId);

        const rows = sheet.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
        const indexOf = new Map(rows.map((r, i) => [r.id, i]));
        const { allowed, skipped } = unlockedOnly(sheet, rowIds as string[]);
        noteLockSkipped(skipped);

        for (const rowId of rowIds) {
          const at = indexOf.get(rowId);
          if (at === undefined || !allowed.has(rowId as string)) continue; // §2.2 — locked
          const source = sourceColumnIds.map((c) => byId.get(rowId)?.cells[c] ?? null);
          // The SOURCE column decides what kind of series this is; the target
          // column decides whether the value is allowed to land there.
          const values = fillValues(
            source,
            targetColumnIds.length,
            { calendarDays, isWorkingDay },
            colById.get(sourceColumnIds[sourceColumnIds.length - 1]),
          );
          targetColumnIds.forEach((columnId, i) => {
            const column = colById.get(columnId);
            if (!column || isDerivedColumn(column)) return;
            const raw = values[i];
            if (raw === null || raw === undefined) {
              rows[at].cells[columnId] = null;
              return;
            }
            // ⚠ Coerced per target, and DROPPED rather than forced when it will
            // not fit. Writing "Zone 3" into a number column as NaN, or a date
            // column as a string, corrupts the column's type quietly — §3.2's
            // paste rule is "nothing is silently dropped", and the honest
            // equivalent here is to leave the cell alone.
            const result = coerce(String(raw), column);
            if (result.ok) rows[at].cells[columnId] = result.value;
          });
        }
        return { ...sheet, rows };
      });
    },

    pasteAt: (text, rowId, columnId) => {
      const sheet = get().sheet;
      const block = parseTsv(text);
      const indents = detectIndent(block);
      const startRow = sheet.rows.findIndex((r) => r.id === rowId);
      const startCol = sheet.columns.findIndex((c) => c.id === columnId);
      const report: PasteReport = {
        cellsPasted: 0,
        rowsAdded: 0,
        failures: [],
        notes: [],
        columnsOverflowed: 0,
      };
      if (startRow < 0 || startCol < 0) return report;

      const rows = [...sheet.rows];
      // Expand to fit rather than truncating (§3.2). A paste that quietly stops
      // at the last existing row is the worst possible outcome.
      const needed = startRow + block.length - rows.length;
      // D14. ⚠ Chained from the previous key rather than recomputed per row: the
      // rows being added are consecutive siblings, so each one's key is the last
      // one's successor, and asking the array again each time would be quadratic in
      // the size of a paste for an answer that is already known.
      //
      // ⚠ These are PROVISIONAL. The indent pass below can re-parent any of them,
      // which puts them in a sibling set these keys were not computed against —
      // `reconcileOrders` at the end is what settles it.
      let prevOrder: string | null = null;
      for (let i = 0; i < needed; i++) {
        const parentId = rows[rows.length - 1]?.parentId ?? null;
        prevOrder = prevOrder === null ? orderAtEnd(rows, parentId) : orderBetween(prevOrder, null);
        rows.push({ id: newId("row"), parentId, order: prevOrder, cells: {} });
        report.rowsAdded++;
      }

      const locked = new Set(sheet.lockedRows ?? []);
      block.forEach((line, r) => {
        const target = rows[startRow + r];
        if (!target) return;
        // §2.2 — a locked row refuses the paste, and the paste REPORTS it rather than dropping it.
        if (locked.has(target.id)) {
          line.forEach((raw, c) => {
            const col = sheet.columns[startCol + c];
            if (col) report.failures.push({ rowId: target.id, columnId: col.id, raw, reason: "This row is locked — unlock it to edit." });
          });
          return;
        }
        const cells = { ...target.cells };
        line.forEach((raw, c) => {
          const col = sheet.columns[startCol + c];
          if (!col) {
            report.columnsOverflowed = Math.max(
              report.columnsOverflowed,
              startCol + line.length - sheet.columns.length,
            );
            return;
          }
          const text = c === 0 ? stripIndent(raw) : raw;
          const result = coerce(text, col);
          if (result.ok) {
            cells[col.id] = result.value;
            report.cellsPasted++;
            if (result.note) report.notes.push({ rowId: target.id, columnId: col.id, note: result.note });
          } else {
            report.failures.push({
              rowId: target.id,
              columnId: col.id,
              raw: text,
              reason: result.reason,
            });
          }
        });
        rows[startRow + r] = { ...target, cells };
      });

      // Indentation, applied after the values so parents exist to point at.
      if (indents.some((n) => n > 0)) {
        const stack: RowId[] = [];
        block.forEach((_, r) => {
          const depth = indents[r];
          const row = rows[startRow + r];
          if (!row) return;
          stack.length = Math.min(stack.length, depth);
          rows[startRow + r] = { ...row, parentId: depth > 0 ? (stack[depth - 1] ?? null) : null };
          stack[depth] = row.id;
        });
      }

      // ⚠ `pasteAt` builds its own `set` rather than going through `commit` (it has
      // a report to return), so D14's repair has to be repeated here. That is the
      // second call site of two, and it is exactly the shape of bug this codebase
      // keeps finding: a method that is correct, and a caller that never reaches it.
      const next = { ...sheet, rows: reconcileOrders(rows) };
      const derivedBefore = get().derived;
      const nextSheets = syncProjectSheets(get().sheets, next);
      set({
        sheet: next,
        sheets: nextSheets,
        ...gated(next, get().derived, nextSheets),
        formulas: recomputeFormulas(next, nextSheets),
        past: [...get().past, sheet].slice(-UNDO_LIMIT),
        future: [],
        lastPaste: report,
      });
      // §11 — a paste is an edit like any other, so the triggers hear it (`onCommitted`) — and, like
      // any other, not while a scenario is open (`commit`'s note).
      if (!get().scenarioEdit) notifyCommitted(sheet, next, derivedBefore, get().derived);
      return report;
    },
  };
}
