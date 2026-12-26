import { growFreezeFor } from "../sheetHelpers";
import { isCreatable } from "../../model/column";
import { planApplyColumnSet } from "../../model/columnSet";
import { insertColumnAfter } from "../../model/columnPlacement";
import { convertCells } from "../../model/convert";
import { createColumn } from "../../model/factory";
import { cleanDropdownColors, cleanDropdownValues } from "../../model/dropdownValues";
import { DEFAULT_SYMBOL_SET, isSymbolSetId } from "../../model/symbols";
import { type SheetState } from "../sheetTypes";
import { type SheetCommit, type SheetGet, type SheetSet } from "./artifactsSlice";

type ColumnSlice = Pick<
  SheetState,
  | "convertColumnType"
  | "setFrozenColumnCount"
  | "addColumn"
  | "setColumnValues"
  | "moveColumn"
  | "setColumnValidation"
  | "setColumnFormula"
  | "setColumnHeaderStyle"
  | "setColumnDateFormat"
  | "setColumnWidth"
  | "setColumnMeta"
  | "applyColumnSet"
>;

/** Column schema, type conversion, ordering, formula, validation, and header style mutations. */
export function createColumnSlice(set: SheetSet, get: SheetGet, commit: SheetCommit): ColumnSlice {
  return {
    convertColumnType: (columnId, type) =>
      commit((sheet) => {
        const column = sheet.columns.find((c) => c.id === columnId);
        if (!column || column.type === type) return sheet;
        // ⚠ A SYSTEM column may not be retyped while the schedule is on (§2.3).
        // The engine reads these by type; letting Start become text would leave
        // the sheet holding dates nothing can schedule.
        if (column.system && sheet.scheduleEnabled) return sheet;

        const to = { ...column, type };
        const converted = convertCells(sheet.rows, column, to);
        // Converting an existing column to dropdown preserves its distinct values as initial choices.
        if (type === "dropdown" && (!Array.isArray(column.options?.values) || column.options.values.length === 0)) {
          const harvested = cleanDropdownValues(
            sheet.rows.map((r) => {
              const v = converted.has(r.id) ? converted.get(r.id) : r.cells[columnId];
              return typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : "";
            }),
          );
          if (harvested.length > 0) {
            to.options = { ...to.options, values: harvested };
          }
        }
        return {
          ...sheet,
          columns: sheet.columns.map((c) => (c.id === columnId ? to : c)),
          rows: sheet.rows.map((r) =>
            converted.has(r.id) ? { ...r, cells: { ...r.cells, [columnId]: converted.get(r.id)! } } : r,
          ),
        };
      }),

    setFrozenColumnCount: (count) =>
      set((s) => {
        // ⚠ Clamped to leave at least one column scrollable. Freezing every
        // column looks identical to a grid that has stopped responding to
        // horizontal scroll, and the way out is not discoverable.
        const visible = s.sheet.columns.filter((c) => !c.hidden).length;
        const max = Math.max(0, visible - 1);
        return { view: { ...s.view, frozenColumnCount: Math.max(0, Math.min(max, count)) } };
      }),

    addColumn: (name, type, after, extra) => {
      /**
       * ⚠ Refused rather than coerced to text. A caller asking for a derived
       * type has misunderstood what it is asking for, and silently giving them
       * a text column would produce a column named "Created at" that nothing
       * ever fills — the shape of defect this whole day has been about.
       */
      if (!isCreatable(type)) return null;
      const label = name.trim();
      if (label === "") return null;
      const cleanValues = type === "dropdown" && extra?.values ? cleanDropdownValues(extra.values) : [];
      const cleanColors = type === "dropdown" ? cleanDropdownColors(cleanValues, extra?.colors) : {};
      const columnOpts =
        type === "symbol"
          ? { options: { symbolSet: isSymbolSetId(extra?.symbolSet) ? extra.symbolSet : DEFAULT_SYMBOL_SET } }
          : type === "dropdown"
            ? {
                ...(cleanValues.length > 0 || extra?.multiSelect === true
                  ? {
                      options: {
                        ...(cleanValues.length > 0 ? { values: cleanValues } : {}),
                        ...(Object.keys(cleanColors).length > 0 ? { colors: cleanColors } : {}),
                        ...(extra?.multiSelect === true ? { multiSelect: true } : {}),
                      },
                    }
                  : {}),
                ...(extra?.restrictToListValues === true ? { validation: { restrictToListValues: true } } : {}),
              }
            : {};
      const column = createColumn(label, type, columnOpts);
      const before = get().sheet;
      // ⚠ Never at index 0 — §2.1's first column is the row's own name (`insertColumnAfter`).
      commit((sheet) => ({ ...sheet, columns: insertColumnAfter(sheet.columns, column, after) }));
      growFreezeFor(set, get, before, [column.id]);
      return column.id;
    },

    setColumnValues: (columnId, values, extra) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) => {
          if (c.id !== columnId) return c;
          const clean = cleanDropdownValues(values);
          // ⚠ An empty list REMOVES the key rather than storing `[]`, so
          // `valuesFor` falls back to a system vocabulary as it would have
          // before anybody authored one.
          const options = { ...c.options };
          if (clean.length === 0) delete options.values;
          else options.values = clean;
          if (extra?.colors !== undefined) {
            const cleanedColors = cleanDropdownColors(clean, extra.colors);
            if (Object.keys(cleanedColors).length === 0) delete options.colors;
            else options.colors = cleanedColors;
          } else if (options.colors && typeof options.colors === "object" && !Array.isArray(options.colors)) {
            const pruned = cleanDropdownColors(clean, options.colors as Record<string, string>);
            if (Object.keys(pruned).length === 0) delete options.colors;
            else options.colors = pruned;
          }
          if (extra?.multiSelect !== undefined) {
            if (extra.multiSelect) options.multiSelect = true;
            else delete options.multiSelect;
          }
          return { ...c, options };
        }),
      })),

    moveColumn: (columnId, toIndex) =>
      commit((sheet) => {
        const from = sheet.columns.findIndex((c) => c.id === columnId);
        if (from < 0) return sheet;
        const to = Math.max(0, Math.min(sheet.columns.length - 1, toIndex));
        if (from === to) return sheet;
        const columns = [...sheet.columns];
        const [moved] = columns.splice(from, 1);
        columns.splice(to, 0, moved);
        return { ...sheet, columns };
      }),

    /**
     * §2.2 — set or clear a column's validation rules.
     *
     * ⚠ Routed through `commit()`, unlike `setColumnWidth` right below: a width
     * is a display preference dragged in frames, a validation rule is an
     * authored decision about what the sheet will accept. Making "Required"
     * un-undoable would be the wrong half of that distinction.
     *
     * ⚠ An EMPTY rule object is stored as `undefined` rather than `{}`. The two
     * behave identically today — `validate()` returns null for both — but `{}`
     * would make a column that was never configured indistinguishable from one
     * whose rules were deliberately all cleared, and §2.2's tooltip is meant to
     * be able to say which.
     */
    setColumnValidation: (columnId, validation) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) => {
          if (c.id !== columnId) return c;
          const next = validation && Object.keys(validation).length > 0 ? validation : undefined;
          return { ...c, validation: next };
        }),
      })),

    setColumnFormula: (columnId, formula) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) => {
          if (c.id !== columnId) return c;
          const next = { ...c };
          // ⚠ Deleted rather than set to undefined: `ColumnSchema` is `.strict()` and the column is
          // round-tripped through it on save, so a present-but-undefined key is not the same thing
          // as an absent one to every reader downstream.
          if (formula === null || formula === "") delete next.formula;
          else next.formula = formula;
          return next;
        }),
      })),

    setColumnHeaderStyle: (columnId, style) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) => {
          if (c.id !== columnId) return c;
          const next = { ...c };
          // ⚠ `null` CLEARS and `undefined` LEAVES ALONE — they are different
          // requests. A caller setting only the alignment must not wipe an angle,
          // and one asking for "back to the default" must not be told to guess a
          // value that means unset. §12.7's default depends on the angle, so
          // there is no number that means "automatic".
          if (style.angle !== undefined) {
            if (style.angle === null) delete next.headerAngle;
            else next.headerAngle = Math.max(0, Math.min(90, style.angle));
          }
          if (style.align !== undefined) {
            if (style.align === null) delete next.headerAlign;
            else next.headerAlign = style.align;
          }
          return next;
        }),
      })),

    setColumnDateFormat: (columnId, format) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) => {
          if (c.id !== columnId || c.type !== "date") return c;
          const options = { ...c.options };
          if (format === null) delete options.dateFormat;
          else options.dateFormat = format;
          return { ...c, options };
        }),
      })),

    setColumnWidth: (columnId, width) =>
      // Deliberately NOT routed through commit(): a column width is a display
      // preference, and filling the undo stack with drag frames would bury the
      // edits someone actually wants to undo.
      set((s) => ({
        sheet: {
          ...s.sheet,
          columns: s.sheet.columns.map((c) =>
            c.id === columnId ? { ...c, width: Math.max(48, Math.round(width)) } : c,
          ),
        },
      })),

    setColumnMeta: (columnId, meta) =>
      commit((sheet) => ({
        ...sheet,
        columns: sheet.columns.map((c) =>
          c.id === columnId
            ? {
                ...c,
                ...(meta.locked !== undefined ? { locked: meta.locked } : {}),
                ...(meta.description !== undefined ? { description: meta.description } : {}),
                ...(meta.options !== undefined ? { options: { ...c.options, ...meta.options } } : {}),
              }
            : c,
        ),
      })),

    applyColumnSet: (entries) => {
      const sheet = get().sheet;
      const plan = planApplyColumnSet(sheet, entries);
      if (plan.toAdd.length === 0) {
        return { added: [], skipped: plan.skipped, conflicts: plan.conflicts };
      }
      const created = plan.toAdd.map((entry) =>
        createColumn(entry.name, entry.type, {
          ...(entry.width !== undefined ? { width: entry.width } : {}),
          ...(entry.description !== undefined ? { description: entry.description } : {}),
          ...(Object.keys(entry.options ?? {}).length > 0 ? { options: { ...entry.options } } : {}),
          ...(entry.validation ? { validation: { ...entry.validation } } : {}),
        }),
      );
      commit((s2) => ({
        ...s2,
        columns: [...s2.columns, ...created],
      }));
      return {
        added: created.map((c) => c.name),
        skipped: plan.skipped,
        conflicts: plan.conflicts,
      };
    },
  };
}
