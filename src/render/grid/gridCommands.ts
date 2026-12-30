import { conductor } from "../../conductor/actions";
import { hasChildren, useSheetStore } from "../../store/sheetStore";
import { childrenIndex, type Column, type ColumnId, type Row, type RowId, type Sheet } from "../../model";

/**
 * What each command DOES — the code half of the split `keymap.md` asks for.
 *
 * Names match `src/conductor/actions.ts` where an action exists, so the same id
 * serves the keymap, the palette and MCP (A13). `grid.*` names are UI-local:
 * copy and paste need the clipboard and the current rectangle, neither of which
 * a headless conductor action has.
 *
 * ⚠ **A command missing from this table is not an error.** `keymap.md` binds
 * more than this app can do yet; an unhandled chord falls through to the cell
 * rather than being swallowed, and `defaults.ts` UNWIRED lists what is absent
 * and why.
 */
export interface CommandArgs {
  store: ReturnType<typeof useSheetStore.getState>;
  row: Row | undefined;
  col: Column | undefined;
  rows: Row[];
  rowIndex: number;
  columns: Column[];
  colIndex: number;
  /**
   * What the BINDING passed — `keymap.md`'s `Ctrl/Cmd+Alt+1`…`9` are one command
   * at nine levels, and `Ctrl/Cmd+Shift+=` is `row.insert` at a position.
   *
   * ⚠ Absent for every chord that names no arguments, which is most of them, and
   * absent for a menu item routed here. A handler reads its own default then —
   * the behaviour every command in this table had before the field existed.
   */
  args?: { position?: string; level?: number; [k: string]: unknown };
  rangeIds: () => { rowIds: RowId[]; columnIds: ColumnId[] };
  collapsed: Set<RowId>;
  setCollapsed: (s: Set<RowId>) => void;
  sheet: Sheet;
}

/**
 * ⚠ Exported for `ui/menuActions.test.ts`, which checks that every KEY BINDING
 * dispatches something. A binding names "a conductor action name or a UI-local
 * command id" (`keys/registry.ts`), and these are the UI-local half — so a guard
 * that only knew about the conductor would report `grid.copy` and `grid.paste`
 * as dead keys while they work. ⚠ It did, on its first run.
 */
export const COMMANDS: Record<string, (a: CommandArgs) => void> = {
  "schedule.recalculate": ({ store }) => store.recalculate(),
  "edit.undo": ({ store }) => store.undo(),
  "edit.redo": ({ store }) => store.redo(),
  "file.save": ({ store }) => void store.save(),
  "file.saveAs": ({ store }) => void store.saveAs(),
  "file.open": ({ store }) => void store.openFile(),
  "file.new": ({ store }) => store.newSheet(),

  "grid.fillDown": ({ store, row, col, rows, rowIndex, rangeIds }) => {
    if (!row || !col) return;
    const { rowIds, columnIds } = rangeIds();
    const count = rowIds.length > 1 ? rowIds.length - 1 : rows.length - rowIndex - 1;
    const targetCols = columnIds.length > 0 ? columnIds : [col.id];
    for (const cId of targetCols) {
      store.fillDown(rowIds[0] ?? row.id, cId, count);
    }
  },
  "grid.fillRight": ({ store, columns, colIndex, rangeIds }) => {
    const { rowIds, columnIds } = rangeIds();
    if (rowIds.length === 0 || columnIds.length === 0) return;
    if (columnIds.length > 1) {
      store.fillRight(rowIds, columnIds[0], columnIds.slice(1));
      return;
    }
    const source = columns[colIndex - 1];
    if (!source) return;
    store.fillRight(rowIds, source.id, [columnIds[0]]);
  },
  "grid.copy": ({ store, row, col, rangeIds }) => {
    if (!row || !col) return;
    const { rowIds, columnIds } = rangeIds();
    void navigator.clipboard?.writeText(store.copyBlock(rowIds, columnIds));
  },
  "grid.cut": ({ store, row, col, rangeIds }) => {
    if (!row || !col) return;
    const { rowIds, columnIds } = rangeIds();
    void navigator.clipboard?.writeText(store.copyBlock(rowIds, columnIds));
    store.clearBlock(rowIds, columnIds);
  },
  "grid.paste": ({ store, row, col, rangeIds }) => {
    if (!row || !col) return;
    const { rowIds, columnIds } = rangeIds();
    const targetRow = rowIds[0] ?? row.id;
    const targetCol = columnIds[0] ?? col.id;
    void navigator.clipboard?.readText().then((text) => {
      if (text) store.pasteAt(text, targetRow, targetCol, { rowIds, columnIds });
    });
  },
  "row.insert": ({ store, row, columns, args }) => {
    const position = args?.position === "above" ? "above" : "below";
    const id = store.addRow(row?.id, position);
    store.select(id, columns[0].id);
  },
  "row.delete": ({ store, row }) => {
    if (row) store.deleteRows([row.id]);
  },
  "row.indent": ({ store, row }) => {
    if (row) store.indent(row.id);
  },
  "row.outdent": ({ store, row }) => {
    if (row) store.outdent(row.id);
  },
  "row.moveUp": ({ store, row }) => {
    if (row) store.moveRow(row.id, -1);
  },
  "row.moveDown": ({ store, row }) => {
    if (row) store.moveRow(row.id, 1);
  },
  "row.collapseAll": ({ sheet, setCollapsed }) => {
    const kids = childrenIndex(sheet.rows);
    setCollapsed(new Set(sheet.rows.filter((r) => (kids.get(r.id)?.length ?? 0) > 0).map((r) => r.id)));
  },
  "row.expandAll": ({ setCollapsed }) => setCollapsed(new Set()),
  "view.clearFilter": () => void conductor.dispatch("view.clearFilter", {}),
  "view.toggleFilter": () => void conductor.dispatch("view.toggleFilter", {}),
  "view.collapseToLevel": ({ args }) => {
    const level = typeof args?.level === "number" ? args.level : 0;
    void conductor.dispatch("view.collapseToLevel", { level });
  },
  "row.collapse": ({ row, sheet, collapsed, setCollapsed }) => {
    if (row && hasChildren(sheet, row.id)) setCollapsed(new Set(collapsed).add(row.id));
  },
  "row.expand": ({ row, sheet, collapsed, setCollapsed }) => {
    if (row && hasChildren(sheet, row.id)) {
      const next = new Set(collapsed);
      next.delete(row.id);
      setCollapsed(next);
    }
  },
};
