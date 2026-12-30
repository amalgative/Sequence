import { type PasteReport, type SheetState } from "../sheetTypes";
import { UNDO_LIMIT, workingDayPredicate, gated, syncProjectSheets, recomputeFormulas, planFillSeries, notifyCommitted, unlockedOnly } from "../sheetHelpers";
import { newId, orderAtEnd, orderBetween, reconcileOrders, type RowId } from "../../model";
import { fillValues } from "../../model/fill";
import { isDerivedColumn, isUserReadOnlyColumn } from "../../model/column";
import { coerce, editText, validate } from "../../model/coerce";
import { isFormula, parse } from "../../engine/formula/parse";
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
        const col = sheet.columns.find((c) => c.id === columnId);
        if (!col || isUserReadOnlyColumn(col)) return sheet;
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
              if (!column || isUserReadOnlyColumn(column)) continue;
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
            if (!column || isUserReadOnlyColumn(column)) continue;
            // An empty source clears the target — the same answer `fillDown`
            // gives, and the one that lets a fill undo a fill.
            if (value === null || value === undefined) {
              rows[at].cells[columnId] = null;
              continue;
            }
            if (isFormula(value)) {
              rows[at].cells[columnId] = value;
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
            if (!column || isUserReadOnlyColumn(column)) return;
            const raw = values[i];
            if (raw === null || raw === undefined) {
              rows[at].cells[columnId] = null;
              return;
            }
            if (isFormula(raw)) {
              rows[at].cells[columnId] = raw;
              return;
            }
            const result = coerce(String(raw), column);
            if (result.ok) rows[at].cells[columnId] = result.value;
          });
        }
        return { ...sheet, rows };
      });
    },

    pasteAt: (text, rowId, columnId, targetRange) => {
      const sheet = get().sheet;
      const rawBlock = parseTsv(text);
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

      // Rectangular range tile-paste: when a single cell, single row, or single column
      // is pasted onto a larger multi-cell selection, tile it cleanly across the selection.
      let block: Block = rawBlock;
      if (
        targetRange &&
        (targetRange.rowIds.length > 1 || targetRange.columnIds.length > 1) &&
        rawBlock.length > 0
      ) {
        const srcRows = rawBlock.length;
        const srcCols = Math.max(...rawBlock.map((r) => r.length));
        const dstRows = targetRange.rowIds.length;
        const dstCols = targetRange.columnIds.length;
        const canTileRows = srcRows === 1 || dstRows % srcRows === 0;
        const canTileCols = srcCols === 1 || dstCols % srcCols === 0;
        if (canTileRows && canTileCols && (dstRows > srcRows || dstCols > srcCols)) {
          block = Array.from({ length: dstRows }, (_, r) =>
            Array.from({ length: dstCols }, (_, c) => rawBlock[r % srcRows]?.[c % srcCols] ?? ""),
          );
        }
      }
      const indents = detectIndent(block);

      const rows = [...sheet.rows];
      const needed = startRow + block.length - rows.length;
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
          const cellText = c === 0 ? stripIndent(raw) : raw;
          if (col.locked === true) {
            report.failures.push({
              rowId: target.id,
              columnId: col.id,
              raw: cellText,
              reason: `Column "${col.name}" is locked — unlock it to edit.`,
            });
            return;
          }
          if (isFormula(cellText)) {
            if (isDerivedColumn(col)) {
              report.failures.push({
                rowId: target.id,
                columnId: col.id,
                raw: cellText,
                reason: `Column "${col.name}" is computed by the engine and cannot hold a formula.`,
              });
              return;
            }
            try {
              parse(cellText.trim());
              cells[col.id] = cellText.trim();
              report.cellsPasted++;
            } catch (err) {
              report.failures.push({
                rowId: target.id,
                columnId: col.id,
                raw: cellText,
                reason: err instanceof Error ? err.message : "Invalid formula.",
              });
            }
            return;
          }
          const result = coerce(cellText, col);
          if (result.ok) {
            if (col.validation) {
              const others = rows
                .filter((other) => other.id !== target.id)
                .map((other) => other.cells[col.id] ?? null);
              const problem = validate(result.value, col, { others });
              if (problem) {
                report.failures.push({
                  rowId: target.id,
                  columnId: col.id,
                  raw: cellText,
                  reason: problem,
                });
                return;
              }
            }
            cells[col.id] = result.value;
            report.cellsPasted++;
            if (result.note) report.notes.push({ rowId: target.id, columnId: col.id, note: result.note });
          } else {
            report.failures.push({
              rowId: target.id,
              columnId: col.id,
              raw: cellText,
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
