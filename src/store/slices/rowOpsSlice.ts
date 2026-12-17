import { ancestorsOf, childrenOf, descendantsOf, newId, orderAfter, orderAtEnd, orderBefore, type Row, type RowId } from "../../model";
import { defaultNetworkCanvas } from "../../model/networkCanvas";
import { defaultMoodboardLayout } from "../../model/moodboard";
import { applyDuplicate, planDuplicate } from "../../model/duplicateRows";
import { snapshotBrokenHammocks } from "../../model/hammockCell";
import { foldNewRecurring, isDescendant } from "../sheetHelpers";
import { type SheetState } from "../sheetTypes";
import { type SheetCommit, type SheetGet, type SheetSet } from "./artifactsSlice";

type RowOpsSlice = Pick<
  SheetState,
  | "deleteRows"
  | "duplicateRows"
  | "insertTaskTemplate"
  | "indent"
  | "outdent"
  | "moveRow"
  | "moveRowTo"
  | "setRowChecklist"
  | "setNetworkLayout"
  | "setMoodboardLayout"
>;

/** Structural row operations (delete, duplicate, indent, outdent, up/down nudge, drag-to-reorder). */
export function createRowOpsSlice(set: SheetSet, get: SheetGet, commit: SheetCommit): RowOpsSlice {
  return {
    deleteRows: (rowIds) =>
      commit((sheet) => {
        // Deleting a parent deletes its subtree. There is no mode where a child
        // survives its parent and silently becomes top-level.
        const doomed = new Set<RowId>();
        for (const id of rowIds) {
          doomed.add(id);
          for (const d of descendantsOf(sheet.rows, id)) doomed.add(d.id);
        }
        if (doomed.size === 0) return sheet;
        // §4.11: preserve the last computed span on any surviving hammock whose endpoint was deleted.
        const snapshotted = snapshotBrokenHammocks(sheet, get().derived, doomed);
        const rows = snapshotted.filter((r) => !doomed.has(r.id));
        // A deleted recurring task takes its pattern with it — nothing is left repeating a row that is gone.
        const gone = Object.keys(sheet.recurrences ?? {}).filter((id) => doomed.has(id as RowId));
        let nextChecklists = sheet.checklists;
        if (sheet.checklists) {
          const remaining: typeof sheet.checklists = {};
          let changedChk = false;
          for (const [rid, items] of Object.entries(sheet.checklists)) {
            if (doomed.has(rid as RowId)) changedChk = true;
            else remaining[rid] = items;
          }
          if (changedChk) nextChecklists = Object.keys(remaining).length ? remaining : undefined;
        }
        let nextNetwork = sheet.networkLayout;
        if (sheet.networkLayout) {
          const hasPos = Object.keys(sheet.networkLayout.positions).some((rid) => doomed.has(rid as RowId));
          const hasEdge = sheet.networkLayout.flowEdges.some(
            (e) => doomed.has(e.fromRowId as RowId) || doomed.has(e.toRowId as RowId),
          );
          if (hasPos || hasEdge) {
            const positions = { ...sheet.networkLayout.positions };
            for (const rid of Object.keys(positions)) {
              if (doomed.has(rid as RowId)) delete positions[rid];
            }
            const flowEdges = sheet.networkLayout.flowEdges.filter(
              (e) => !doomed.has(e.fromRowId as RowId) && !doomed.has(e.toRowId as RowId),
            );
            nextNetwork = { ...sheet.networkLayout, positions, flowEdges };
          }
        }
        let nextMoodboard = sheet.moodboard;
        if (sheet.moodboard) {
          const hasCard = Object.keys(sheet.moodboard.cards).some((rid) => doomed.has(rid as RowId));
          const hasConn = (sheet.moodboard.connectors ?? []).some(
            (c) => doomed.has(c.fromRowId as RowId) || doomed.has(c.toRowId as RowId),
          );
          if (hasCard || hasConn) {
            const cards = { ...sheet.moodboard.cards };
            for (const rid of Object.keys(cards)) {
              if (doomed.has(rid as RowId)) delete cards[rid];
            }
            const connectors = (sheet.moodboard.connectors ?? []).filter(
              (c) => !doomed.has(c.fromRowId as RowId) && !doomed.has(c.toRowId as RowId),
            );
            nextMoodboard = { ...sheet.moodboard, cards, connectors };
          }
        }
        const extras = {
          ...(nextChecklists !== sheet.checklists ? { checklists: nextChecklists } : {}),
          ...(nextNetwork !== sheet.networkLayout ? { networkLayout: nextNetwork } : {}),
          ...(nextMoodboard !== sheet.moodboard ? { moodboard: nextMoodboard } : {}),
        };
        if (gone.length === 0) return { ...sheet, rows, ...extras };
        const recurrences = { ...sheet.recurrences };
        for (const id of gone) delete recurrences[id];
        return { ...sheet, rows, recurrences, ...extras };
      }),

    duplicateRows: (rowIds) => {
      const plan = planDuplicate(get().sheet, rowIds, { row: () => newId("row"), assignment: () => newId("assignment") });
      if (!plan) return null;
      // ⚠ ONE commit: one undo step, and one diff for the room — every new row before any cell.
      commit((sheet) => applyDuplicate(sheet, plan));
      const copies = plan.rows.map((r) => r.id);
      const columnId = get().selection.columnId ?? get().sheet.columns[0]?.id ?? null;
      // ⚠ The copies as a SET of rows, anchored on the first — not an anchor-to-active range, which a
      // sorted or filtered view would stretch over whatever rows it shows between them.
      set({
        view: foldNewRecurring(get().view, plan.recurrences),
        selection: {
          rowId: copies[0]!,
          columnId,
          anchorRowId: copies[0]!,
          anchorColumnId: columnId,
          ...(copies.length > 1 ? { rows: copies } : {}),
        },
        editing: false,
      });
      return plan;
    },

    insertTaskTemplate: (plan) => {
      if (plan.rows.length === 0) return;
      commit((sheet) => applyDuplicate(sheet, plan));
      const added = plan.rows.map((r) => r.id);
      const columnId = get().selection.columnId ?? get().sheet.columns[0]?.id ?? null;
      set({
        view: foldNewRecurring(get().view, plan.recurrences),
        selection: {
          rowId: added[0]!,
          columnId,
          anchorRowId: added[0]!,
          anchorColumnId: columnId,
          ...(added.length > 1 ? { rows: added } : {}),
        },
        editing: false,
      });
    },

    indent: (rowId) =>
      commit((sheet) => {
        const i = sheet.rows.findIndex((r) => r.id === rowId);
        if (i <= 0) return sheet;
        const row = sheet.rows[i];
        // The new parent is the nearest row above at the same level. Indenting
        // under a plain task turns that task into a summary immediately (§1.3) —
        // nothing is written to say so, the role is emergent.
        let newParent: Row | undefined;
        for (let j = i - 1; j >= 0; j--) {
          const c = sheet.rows[j];
          if (c.parentId === row.parentId) {
            newParent = c;
            break;
          }
          if (!ancestorsOf(sheet.rows, c.id).some((a) => a.id === row.parentId)) break;
        }
        if (!newParent) return sheet;
        const rows = [...sheet.rows];
        // ⚠ LAST among its new siblings, and the array says so: everything between
        // `newParent` and this row is `newParent`'s own subtree, or the loop above
        // would have stopped. Indenting therefore appends, never inserts.
        rows[i] = { ...row, parentId: newParent.id, order: orderAtEnd(sheet.rows, newParent.id) };
        return { ...sheet, rows };
      }),

    outdent: (rowId) =>
      commit((sheet) => {
        const i = sheet.rows.findIndex((r) => r.id === rowId);
        if (i < 0) return sheet;
        const row = sheet.rows[i];
        if (!row.parentId) return sheet;
        const parent = sheet.rows.find((r) => r.id === row.parentId);
        const rows = [...sheet.rows];
        // ⚠ Directly after the parent it just left, among that parent's siblings —
        // which is where it appears on screen, because outdenting does not move the
        // row in the array. A row keyed to the END of its new sibling set instead
        // would jump below every later phase the moment anything sorted by key.
        const order = parent ? orderAfter(sheet.rows, parent.id) : orderAtEnd(sheet.rows, null);
        rows[i] = { ...row, parentId: parent?.parentId ?? null, order };
        return { ...sheet, rows };
      }),

    /**
     * ⚠ **The only structural mutation that does NOT compute its own key**, and the
     * consequence is worth knowing rather than fixing blind. A move is expressed in
     * the flat array — the target can be a row from another sibling set entirely —
     * so `reconcileOrders` in `commit` is what re-keys afterwards, and being greedy
     * it re-keys the sibling that was *displaced* rather than the row that moved.
     *
     * Every replica ends up with the same order, which is what D14 is for. What it
     * costs is fidelity in §13.4's history: "B was re-keyed" where a person would
     * say "A was moved above B". Closing that means expressing the move against the
     * sibling set instead of the array, which is a change to what `moveRow` MEANS.
     */
    moveRow: (rowId, direction) =>
      commit((sheet) => {
        const rows = [...sheet.rows];
        const i = rows.findIndex((r) => r.id === rowId);
        if (i < 0) return sheet;
        // A summary always takes its children with it (§3.3). There is no mode
        // where a parent moves without its subtree.
        const block = 1 + descendantsOf(sheet.rows, rowId).length;
        const target = direction < 0 ? i - 1 : i + block;
        if (target < 0 || target >= rows.length) return sheet;
        const moved = rows.splice(i, block);
        const insertAt =
          direction < 0
            ? rows.findIndex((r) => r.id === sheet.rows[target].id)
            : rows.findIndex((r) => r.id === sheet.rows[target].id) +
              1 +
              descendantsOf(sheet.rows, sheet.rows[target].id).length;
        if (insertAt < 0) return sheet;
        if (isDescendant(sheet.rows, rowId, sheet.rows[target].id)) return sheet;
        rows.splice(insertAt, 0, ...moved);
        return { ...sheet, rows };
      }),

    /**
     * §3.3's drag-to-reorder. See the interface for why a destination-taking move
     * has to exist at all; this is how it stays correct.
     *
     * **The key is computed against the sheet WITHOUT the moved subtree** — `rest`,
     * not `sheet.rows` — because the key should describe the sibling set the row is
     * JOINING, and after the move the row no longer occupies its old slot. A row that
     * is already a sibling of the anchor would otherwise be its own bound.
     *
     * ⚠ **This is robustness, NOT a correctness invariant, and the difference was
     * established by breaking it on purpose.** Swapping `rest` for `sheet.rows` here
     * leaves the whole suite green, and that is not a gap in the suite: `commit` runs
     * `reconcileOrders` immediately afterwards and repairs any key that does not fit,
     * and `orderBefore`/`orderAfter` already skip a sibling holding an equal key. What
     * `rest` actually buys is a WIDER gap to mint into — against the full sheet the
     * new key is squeezed between the anchor and the row's own outgoing key, so
     * repeated moves consume key precision faster than they need to. Worth keeping,
     * not worth believing a stronger claim about. An earlier version of this comment
     * asserted a bug here that no test could show.
     *
     * ⚠ **The subtree is gathered by ID, not spliced as a contiguous block.** It
     * usually IS contiguous and `outdent` already makes it not: a row outdented out of
     * a phase keeps its array slot while its former siblings stay below it. A
     * contiguous splice would then carry a cousin along and leave a child behind —
     * `insertionIndexFor` carries the same warning for the same reason.
     *
     * ⚠ **Only the moved row's `parentId` changes; its descendants keep theirs.**
     * Their keys are statements about their own sibling set, which the move does not
     * touch, so re-keying them would be a reordering nobody asked for.
     */
    moveRowTo: (rowId, target) =>
      commit((sheet) => {
        if (!sheet.rows.some((r) => r.id === rowId)) return sheet;

        const anchorId =
          "before" in target ? target.before : "after" in target ? target.after : target.endOf;
        // ⚠ A row cannot be moved inside itself, and "inside itself" includes BEING
        // itself. Both would splice the subtree out and then look for an anchor that
        // left with it — `insertAt` would be -1 and the rows would vanish.
        if (anchorId !== null && (anchorId === rowId || isDescendant(sheet.rows, rowId, anchorId))) {
          return sheet;
        }

        const row = sheet.rows.find((r) => r.id === rowId)!;
        const anchor = anchorId === null ? null : sheet.rows.find((r) => r.id === anchorId);
        if (anchorId !== null && !anchor) return sheet;
        const parentId = "endOf" in target ? target.endOf : anchor!.parentId;

        /**
         * ⚠ **The no-op is settled BEFORE a key is minted, and that ordering is the
         * point.** `orderBefore` and `orderAfter` return a FRESH key on every call —
         * correctly, they are asked for a gap, not for an identity — so a row dropped
         * exactly where it already sat would be given a new key, and every downstream
         * test of "did anything change?" compares keys. The result is a commit, an
         * undo step, a §13.4 history entry and a diff to the room, for an edit that
         * moved nothing. Releasing a drag on the row's own position is an ordinary
         * way to change your mind, not an edit.
         */
        const siblings = childrenOf(sheet.rows, parentId);
        const here = siblings.findIndex((s) => s.id === rowId);
        if (row.parentId === parentId && here >= 0) {
          if ("endOf" in target && here === siblings.length - 1) return sheet;
          if ("before" in target && siblings[here + 1]?.id === anchorId) return sheet;
          if ("after" in target && siblings[here - 1]?.id === anchorId) return sheet;
        }

        const subtree = new Set<RowId>([
          rowId,
          ...descendantsOf(sheet.rows, rowId).map((r) => r.id),
        ]);
        // `filter` preserves relative order, so the subtree keeps its internal shape.
        const moved = sheet.rows.filter((r) => subtree.has(r.id));
        const rest = sheet.rows.filter((r) => !subtree.has(r.id));

        let order: string;
        let insertAt: number;

        if ("endOf" in target) {
          order = orderAtEnd(rest, parentId);
          if (parentId === null) {
            insertAt = rest.length;
          } else {
            const at = rest.findIndex((r) => r.id === parentId);
            if (at < 0) return sheet;
            insertAt = at + 1 + descendantsOf(rest, parentId).length;
          }
        } else {
          const at = rest.findIndex((r) => r.id === anchorId);
          if (at < 0) return sheet;
          if ("before" in target) {
            order = orderBefore(rest, anchorId!);
            insertAt = at;
          } else {
            order = orderAfter(rest, anchorId!);
            // ⚠ Past the anchor's whole SUBTREE, not merely past the anchor. "After
            // this phase" means after the phase, and landing between a summary and
            // its first child is a different edit that `{ before }` already spells.
            insertAt = at + 1 + descendantsOf(rest, anchorId!).length;
          }
        }

        const block = [{ ...moved[0]!, parentId, order }, ...moved.slice(1)];
        return { ...sheet, rows: [...rest.slice(0, insertAt), ...block, ...rest.slice(insertAt)] };
      }),

    setRowChecklist: (rowId, items) =>
      commit((sheet) => {
        if (!sheet.rows.some((r) => r.id === rowId)) return sheet;
        const prev = sheet.checklists ?? {};
        const next = { ...prev };
        if (items.length === 0) delete next[rowId];
        else next[rowId] = items;
        return {
          ...sheet,
          ...(Object.keys(next).length ? { checklists: next } : { checklists: undefined }),
        };
      }),

    setNetworkLayout: (updater) =>
      commit((sheet) => {
        const cur = sheet.networkLayout ?? defaultNetworkCanvas();
        const next = updater(cur);
        if (next === cur) return sheet;
        return { ...sheet, networkLayout: next };
      }),

    setMoodboardLayout: (updater) =>
      commit((sheet) => {
        const cur = sheet.moodboard ?? defaultMoodboardLayout();
        const next = updater(cur);
        if (next === cur) return sheet;
        return { ...sheet, moodboard: next };
      }),
  };
}
