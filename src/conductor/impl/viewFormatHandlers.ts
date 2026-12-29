import { selectedRowRange, store } from "./handlerHelpers";
import { activeBaseline } from "../../model/baseline";
import { rowLabel } from "../../model/rowLabel";
import type { Column } from "../../model";
import { formatCell } from "../../model/coerce";
import { valuesFor } from "../../model/dropdownValues";
import { hideRefusal } from "../../model/columnPlacement";
import { makeValueReader, matchCounts, ruleAppliesToView, shadowSources, FORMAT_PROPERTIES, OVERRIDE, UNSCOPED, type RowFormat } from "../../model/formatting";
import { paintFormat, pickUpFormat, wholeRowsSelected } from "../../model/formatPainter";
import { useFormatPainterStore } from "../../state/formatPainterStore";
import { NAME_COLUMN, TIER_UNITS } from "../../model/view";
import { openPanel } from "../../model/viewSurfaces";
import { cloneFormat } from "../../model/namedStyle";
import { allNamedStyles, useNamedStylesStore } from "../../state/namedStylesStore";
import { useRulesPanelStore } from "../../state/rulesPanelStore";
import { useRuleSetsStore } from "../../state/ruleSetsStore";
import type * as _AT from "../actions/viewFormatActions";

function findRule(ref: string) {
  const rules = store().sheet.formatRules;
  return rules.find((r) => r.id === ref) ?? rules.find((r) => r.name === ref) ?? null;
}
function findRuleSet(ref: string) {
  const { sets } = useRuleSetsStore.getState();
  return sets.find((s) => s.id === ref) ?? sets.find((s) => s.name === ref) ?? null;
}
const PAINT_PROPERTY_WORDS: Partial<Record<string, string>> = {
  background: "fill",
  textColor: "text colour",
  bold: "bold",
  italic: "italic",
  barFill: "bar fill",
  barStroke: "bar outline",
  barStrokeWidth: "bar outline weight",
  barDash: "bar dash",
  barHeight: "bar height",
  barOpacity: "bar opacity",
  barLabel: "bar label",
  barShape: "bar shape",
  barMilestoneShape: "milestone shape",
  barCornerRadius: "corner radius",
  barProgressColor: "progress colour",
  barLabelColor: "label colour",
  barShadow: "bar shadow",
  barStartCap: "start cap",
  barEndCap: "end cap",
};
const BOARD_GROUPABLE_TYPES: readonly string[] = ["dropdown", "contact", "symbol", "checkbox"];
const BOARD_UNCATEGORIZED = "__uncategorized__";
function resolveBoardLaneTarget(
  col: Column,
  lane: string,
  rows: readonly { cells: Record<string, unknown> }[],
): { key: string; label: string } | null {
  const trimmed = lane.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed) return null;
  if (trimmed === BOARD_UNCATEGORIZED || lower === "uncategorized") {
    return { key: BOARD_UNCATEGORIZED, label: "Uncategorized" };
  }
  if (col.type === "checkbox") {
    if (lower === "yes" || lower === "true") return { key: "true", label: "Yes" };
    if (lower === "no" || lower === "false") return { key: "false", label: "No" };
    return null;
  }
  const declared = valuesFor(col);
  const declaredMatch = declared.find((v) => v.toLowerCase() === lower);
  if (declaredMatch !== undefined) return { key: declaredMatch, label: declaredMatch };
  for (const row of rows) {
    const raw = row.cells[col.id];
    if (raw === null || raw === undefined || raw === "") continue;
    const formatted = formatCell(raw as never, col);
    if (formatted && formatted.toLowerCase() === lower) {
      return { key: formatted, label: formatted };
    }
  }
  return null;
}

export const h_rules_list = () => {
    const { sheet, derived, view } = store();
    const primaryBaseline = activeBaseline(sheet);
    const read = makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline);
    const rowIds = sheet.rows.map((r) => r.id);
    const counts = matchCounts(sheet.formatRules, rowIds, read);
    const shadow = shadowSources(
      sheet.formatRules,
      rowIds,
      read,
      sheet.columns.map((c) => c.id),
      sheet.barOverrides,
      view.activeViewId,
    );
    const nameOf = (id: string) =>
      id === OVERRIDE
        ? "a per-bar override"
        : id === UNSCOPED
          ? "nothing — its columns are not on this sheet"
          : (sheet.formatRules.find((r) => r.id === id)?.name ?? id);
    return {
      rules: sheet.formatRules.map((r, i) => ({
        position: i + 1,
        id: r.id,
        name: r.name,
        enabled: r.enabled,
        sets: Object.keys(r.format),
        // §3.5 — "scoped to the whole row or named columns".
        scope:
          r.columnIds.length === 0
            ? "whole row"
            : r.columnIds.map((id) => sheet.columns.find((c) => c.id === id)?.name ?? id),
        views:
          r.viewIds.length === 0
            ? "all views"
            : r.viewIds.map((id) => sheet.views.find((v) => v.id === id)?.name ?? id),
        activeInView: ruleAppliesToView(r, view.activeViewId),
        matches: counts.get(r.id) ?? 0,
        // §3.8 — not just THAT a property is dead, but which rule won it.
        shadowed: Object.fromEntries(
          [...(shadow.get(r.id) ?? [])].map(([prop, winner]) => [prop, nameOf(winner)]),
        ),
      })),
    };
  };
export const h_rules_add: (args: _AT.P_rules_add) => unknown = ({ name }) => {
    const id = store().addRule();
    if (name) store().updateRule(id, { name });
    return { added: id, position: store().sheet.formatRules.length };
  };
export const h_rules_duplicate: (args: _AT.P_rules_duplicate) => unknown = ({ rule }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const id = store().duplicateRule(found.id);
    return { duplicated: found.name, id, enabled: false };
  };
export const h_rules_rename: (args: _AT.P_rules_rename) => unknown = ({ rule, name }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    if (!name.trim()) return { error: "A rule needs a name." };
    store().updateRule(found.id, { name: name.trim() });
    return { renamed: found.name, to: name.trim() };
  };
export const h_rules_setCondition: (args: _AT.P_rules_setCondition) => unknown = ({ rule, combinator, conditions }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const all = store().sheet.columns;
    const resolved = [];
    const unknown: string[] = [];
    for (const c of conditions) {
      const col = all.find((x) => x.id === c.column) ?? all.find((x) => x.name === c.column);
      if (!col) unknown.push(c.column);
      else resolved.push({ columnId: col.id, op: c.op, value: c.value ?? null });
    }
    // Refused whole, like `rules.scope`: a rule built from three of four named
    // columns matches rows nobody asked for, silently (invariant 8).
    if (unknown.length) return { error: `No such column: ${unknown.join(", ")}` };
    store().updateRule(found.id, {
      condition: { combinator: combinator ?? "and", conditions: resolved } as never,
    });
    return { rule: found.name, conditions: resolved.length, matchesEveryRow: resolved.length === 0 };
  };
export const h_rules_setFormat: (args: _AT.P_rules_setFormat) => unknown = ({ rule, ...props }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const next: Record<string, unknown> = { ...found.format };
    const cleared: string[] = [];
    const set: string[] = [];
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined) continue;
      // ⚠ null CLEARS. `undefined` in a JSON payload is indistinguishable from
      // "absent", so null is the only way an agent can say "stop setting this".
      if (v === null) {
        delete next[k];
        cleared.push(k);
      } else {
        next[k] = v;
        set.push(k);
      }
    }
    if (!set.length && !cleared.length) return { error: "Name at least one property to set or clear." };
    store().updateRule(found.id, { format: next as never });
    return { rule: found.name, set, cleared };
  };
export const h_rules_scope: (args: _AT.P_rules_scope) => unknown = ({ rule, columns }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const all = store().sheet.columns;
    const ids: string[] = [];
    const unknown: string[] = [];
    for (const ref of columns) {
      const col = all.find((c) => c.id === ref) ?? all.find((c) => c.name === ref);
      if (col) ids.push(col.id);
      else unknown.push(ref);
    }
    // ⚠ Refused whole rather than applied in part. Scoping to three of four
    // named columns, silently, is how a rule ends up styling less than the
    // author asked for with nothing on screen to say so (invariant 8).
    if (unknown.length) return { error: `No such column: ${unknown.join(", ")}` };
    store().updateRule(found.id, { columnIds: ids });
    return { rule: found.name, scopedTo: ids.length === 0 ? "whole row" : ids.length };
  };
export const h_rules_setViews: (args: _AT.P_rules_setViews) => unknown = ({ rule, views }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const saved = store().sheet.views;
    const ids: string[] = [];
    const names: string[] = [];
    const unknown: string[] = [];
    for (const ref of views) {
      const needle = ref.trim().toLowerCase();
      const hit = saved.find((v) => v.id === ref) ?? saved.find((v) => v.name.toLowerCase() === needle);
      if (hit) {
        if (!ids.includes(hit.id)) {
          ids.push(hit.id);
          names.push(hit.name);
        }
      } else {
        unknown.push(ref);
      }
    }
    if (unknown.length) return { error: `No such view: ${unknown.join(", ")}` };
    store().updateRule(found.id, { viewIds: ids });
    return { rule: found.name, views: ids.length === 0 ? "all views" : names };
  };
export const h_rules_enable: (args: _AT.P_rules_enable) => unknown = ({ rule, enabled }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    store().updateRule(found.id, { enabled });
    return { rule: found.name, enabled };
  };
export const h_rules_move: (args: _AT.P_rules_move) => unknown = ({ rule, direction }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    store().moveRule(found.id, direction === "up" ? -1 : 1);
    return { rule: found.name, position: store().sheet.formatRules.findIndex((r) => r.id === found.id) + 1 };
  };
export const h_rules_delete: (args: _AT.P_rules_delete) => unknown = ({ rule }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    store().deleteRule(found.id);
    return { deleted: found.name };
  };
export const h_rules_saveSet: (args: _AT.P_rules_saveSet) => unknown = ({ name }) => {
    const rules = store().sheet.formatRules;
    if (rules.length === 0) return { error: "This sheet has no rules to save." };
    const saved = useRuleSetsStore.getState().save(name, rules);
    return { saved: saved.name, id: saved.id, rules: saved.rules.length };
  };
export const h_rules_listSets = () => ({
    sets: useRuleSetsStore.getState().sets.map((s) => ({
      id: s.id,
      name: s.name,
      rules: s.rules.length,
    })),
  });
export const h_rules_applySet: (args: _AT.P_rules_applySet) => unknown = ({ set }) => {
    const found = findRuleSet(set);
    if (!found) return { error: `No standard: ${set}` };
    const before = new Set(store().sheet.formatRules.map((r) => r.id));
    const added = store().applyRuleSet(found);

    // What actually landed live, judged the same way `rules.list` judges it.
    const { sheet, derived } = store();
    const primaryBaseline = activeBaseline(sheet);
    const read = makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline);
    const shadow = shadowSources(
      sheet.formatRules,
      sheet.rows.map((r) => r.id),
      read,
      sheet.columns.map((c) => c.id),
      sheet.barOverrides,
    );
    const arrived = sheet.formatRules.filter((r) => !before.has(r.id));
    const fullyShadowed = arrived.filter(
      (r) => Object.keys(r.format).length > 0 && (shadow.get(r.id)?.size ?? 0) === Object.keys(r.format).length,
    );
    return {
      applied: found.name,
      added,
      position: `${sheet.formatRules.length - added + 1}–${sheet.formatRules.length}`,
      // ⚠ Surfaced, not silent — `plan.md` invariant 8's reasoning: anywhere an
      // outcome is smaller than what was asked for, the shortfall is stated.
      fullyShadowed: fullyShadowed.length,
      note:
        fullyShadowed.length > 0
          ? `${fullyShadowed.length} of ${added} arrived with every property already set by an earlier rule — reorder them to take effect.`
          : undefined,
    };
  };
export const h_rules_renameSet: (args: _AT.P_rules_renameSet) => unknown = ({ set, name }) => {
    const found = findRuleSet(set);
    if (!found) return { error: `No standard: ${set}` };
    if (!name.trim()) return { error: "A standard needs a name." };
    useRuleSetsStore.getState().rename(found.id, name);
    return { renamed: found.name, to: name.trim() };
  };
export const h_rules_deleteSet: (args: _AT.P_rules_deleteSet) => unknown = ({ set }) => {
    const found = findRuleSet(set);
    if (!found) return { error: `No standard: ${set}` };
    useRuleSetsStore.getState().remove(found.id);
    return { deleted: found.name };
  };
export const h_format_setRowStyle: (args: _AT.P_format_setRowStyle) => unknown = ({ rows, clear, ...props }) => {
    const { sheet } = store();
    const targets: string[] = rows ?? selectedRowRange();
    if (targets.length === 0) return { error: "Select one or more rows to style." };
    const known = new Set(sheet.rows.map((r) => r.id as string));
    const unknown = targets.filter((id: string) => !known.has(id));
    if (unknown.length) return { error: `No row ${unknown[0]} on this sheet.` };
    const locked = new Set((sheet.lockedRows ?? []) as string[]);
    const nextOverrides: Record<string, RowFormat> = { ...sheet.barOverrides };
    let updated = 0;
    let lockedCount = 0;
    const set: string[] = [];
    const cleared: string[] = [];
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined) continue;
      if (v === null) cleared.push(k);
      else set.push(k);
    }
    if (!clear && set.length === 0 && cleared.length === 0) {
      return { error: "Specify at least one style property to set or clear, or pass clear: true." };
    }
    for (const id of new Set(targets)) {
      if (locked.has(id)) {
        lockedCount++;
        continue;
      }
      if (clear && set.length === 0) {
        if (id in nextOverrides) {
          delete nextOverrides[id];
          updated++;
        }
        continue;
      }
      const base: Record<string, unknown> = clear ? {} : { ...(nextOverrides[id] ?? {}) };
      for (const p of FORMAT_PROPERTIES) {
        const val = (props as Record<string, unknown>)[p];
        if (val === undefined) continue;
        if (val === null) delete base[p];
        else base[p] = val;
      }
      if (Object.keys(base).length === 0) delete nextOverrides[id];
      else nextOverrides[id] = base as RowFormat;
      updated++;
    }
    if (updated === 0 && lockedCount > 0) {
      return {
        error:
          lockedCount === 1
            ? "That row is locked — unlock it to change its style."
            : "Those rows are locked — unlock them to change their style.",
      };
    }
    store().setBarOverrides(nextOverrides);
    return {
      updated,
      locked: lockedCount,
      clearedAll: Boolean(clear && set.length === 0),
      set,
      cleared,
    };
  };
export const h_format_copy: (args: _AT.P_format_copy) => unknown = ({ row, column, wholeRow, sticky }) => {
    const { sheet, selection } = store();
    let rowId = row ?? (selection.rowId as string | null);
    if (!rowId) return { error: "Select a cell or a row to copy its formatting from." };
    if (!sheet.rows.some((r) => r.id === rowId)) return { error: `No row ${rowId} on this sheet.` };
    let columnId: string | null;
    if (wholeRow) columnId = null;
    else if (row !== undefined) columnId = column ?? null;
    else {
      const shown = sheet.columns.filter((c) => !c.hidden).map((c) => c.id as string);
      columnId = wholeRowsSelected(selection as never, shown) ? null : ((column ?? selection.columnId) as string | null);
    }
    if (columnId && !sheet.columns.some((c) => c.id === columnId)) return { error: `No column ${columnId} on this sheet.` };
    rowId = rowId as string;
    const held = pickUpFormat(sheet.barOverrides, rowId, columnId);
    useFormatPainterStore.getState().arm(held, Boolean(sticky));
    const props = Object.keys(held.format).map((p) => PAINT_PROPERTY_WORDS[p] ?? p);
    return {
      armed: true,
      scope: held.scope,
      sticky: Boolean(sticky),
      from: rowLabel(sheet.rows, sheet.columns, rowId),
      properties: props,
      ...(props.length === 0
        ? { note: "It has no formatting of its own, so pasting it will clear the target's own formatting. Rules still apply." }
        : {}),
    };
  };
export const h_format_paste: (args: _AT.P_format_paste) => unknown = ({ rows }) => {
    const painter = useFormatPainterStore.getState();
    const held = painter.held;
    if (!held) return { error: "Nothing to paste — copy formatting first." };
    const { sheet } = store();
    const targets = rows ?? selectedRowRange();
    if (targets.length === 0) return { error: "Select the rows to apply the formatting to." };
    const known = new Set(sheet.rows.map((r) => r.id as string));
    const unknown = targets.filter((id: string) => !known.has(id));
    if (unknown.length) return { error: `No row ${unknown[0]} on this sheet.` };
    const result = paintFormat(sheet.barOverrides, held, targets, { locked: sheet.lockedRows ?? [], known });
    if (result.painted.length === 0 && result.unchanged.length === 0) {
      return {
        error:
          result.locked.length === 1
            ? "That row is locked — unlock it to change its formatting."
            : "Those rows are locked — unlock them to change their formatting.",
      };
    }
    store().setBarOverrides(result.overrides);
    // ⚠ Spent only by a paste that reached an unlocked row: a click on a locked row keeps it ready.
    if (!painter.sticky) painter.stop();
    return {
      painted: result.painted.length,
      unchanged: result.unchanged.length,
      locked: result.locked.length,
      scope: held.scope,
      stillCopying: painter.sticky,
    };
  };
export const h_format_stop = () => {
    const painter = useFormatPainterStore.getState();
    if (!painter.held) return { changed: false, note: "Copy formatting is not on." };
    painter.stop();
    return { stopped: true };
  };
export const h_view_timescale: (args: _AT.P_view_timescale) => unknown = ({ upper, lower }) => {
    if (upper === undefined && lower === undefined) {
      store().setTimescale(null);
      return { timescale: "auto" };
    }
    if (upper === undefined || lower === undefined) {
      return { error: "Give BOTH upper and lower, or neither for auto." };
    }
    // ⚠ Refused rather than silently swapped: an agent that asked for
    // `day / month` has a bug, and quietly reversing it hides that.
    if (TIER_UNITS.indexOf(upper) <= TIER_UNITS.indexOf(lower)) {
      return { error: `The upper tier must be coarser than the lower one; got ${upper} / ${lower}.` };
    }
    store().setTimescale({ upper, lower });
    return { timescale: store().view.timescale };
  };
export const h_view_splitRatio: (args: _AT.P_view_splitRatio) => unknown = ({ ratio }) => {
    store().setSplitRatio(ratio ?? null);
    return ratio === undefined ? { splitRatio: "default" } : { splitRatio: ratio };
  };
export const h_view_columnVisible: (args: _AT.P_view_columnVisible) => unknown = ({ column, visible }) => {
    const s = store();
    const col =
      s.sheet.columns.find((c) => c.id === column) ?? s.sheet.columns.find((c) => c.name === column);
    if (!col) return { error: `No column: ${column}` };
    // ⚠ Refused rather than allowed to hide the last one. A grid with no visible
    // column is indistinguishable from one that failed to render, and the way
    // back is through a panel the user can no longer see the point of.
    // ⚠ Nor the FIRST: it is each row's name. `hideRefusal` is the one rule; the
    // header menu and the Views panel grey with its sentence.
    const refused = visible ? null : hideRefusal(s.sheet.columns, col.id);
    if (refused) return { error: refused };
    s.setColumnHidden(col.id as never, !visible);
    return { column: col.name, visible };
  };
export const h_view_freezeColumns: (args: _AT.P_view_freezeColumns) => unknown = ({ count }) => {
    const s = store();
    s.setFrozenColumnCount(count);
    const applied = store().view.frozenColumnCount;
    return {
      frozenColumnCount: applied,
      // Invariant 8 — say so rather than quietly doing something smaller.
      clampedFrom: applied === count ? undefined : count,
    };
  };
export const h_view_rowHeight: (args: _AT.P_view_rowHeight) => unknown = ({ px }) => {
    store().setRowHeight(px);
    return { rowHeight: store().view.rowHeight };
  };
export const h_view_barLabel: (args: _AT.P_view_barLabel) => unknown = ({ slot, column }) => {
    if (column === undefined || column === "") {
      store().setBarLabelSlot(slot, null);
      return { slot, column: null };
    }
    if (column === NAME_COLUMN) {
      store().setBarLabelSlot(slot, NAME_COLUMN);
      return { slot, column: NAME_COLUMN };
    }
    const columns = store().sheet.columns;
    const needle = column.trim().toLowerCase();
    const found =
      columns.find((c) => c.id === column) ??
      columns.find((c) => c.name.toLowerCase() === needle);
    if (!found) {
      return { error: `No column "${column}". Try one of: ${columns.map((c) => c.name).join(", ")}.` };
    }
    store().setBarLabelSlot(slot, found.id);
    return { slot, column: found.name };
  };
export const h_view_setBoardWipLimit: (args: _AT.P_view_setBoardWipLimit) => unknown = ({ column, lane, limit }) => {
    const s = store();
    const needle = column.trim().toLowerCase();
    const col =
      s.sheet.columns.find((c) => c.id === column) ??
      s.sheet.columns.find((c) => c.name.toLowerCase() === needle);
    if (!col) {
      return { error: `No column "${column}". Try one of: ${s.sheet.columns.map((c) => c.name).join(", ")}.` };
    }
    if (col.system || !BOARD_GROUPABLE_TYPES.includes(col.type)) {
      return { error: `Column "${col.name}" cannot be used as a board lane column.` };
    }
    const target = resolveBoardLaneTarget(col, lane, s.sheet.rows);
    if (!target) {
      return { error: `No lane "${lane}" on column "${col.name}".` };
    }
    const nextLimit = limit === undefined || limit === null || limit <= 0 ? null : limit;
    s.setBoardWipLimit(col.id, target.key, nextLimit);
    return { column: col.name, lane: target.label, laneKey: target.key, limit: nextLimit };
  };
export const h_view_setBoardFields: (args: _AT.P_view_setBoardFields) => unknown = ({ columns }) => {
    const all = store().sheet.columns;
    const ids: string[] = [];
    const names: string[] = [];
    const unknown: string[] = [];
    for (const ref of columns) {
      const needle = ref.trim().toLowerCase();
      const col = all.find((c) => c.id === ref) ?? all.find((c) => c.name.toLowerCase() === needle);
      if (col) {
        if (!ids.includes(col.id)) {
          ids.push(col.id);
          names.push(col.name);
        }
      } else {
        unknown.push(ref);
      }
    }
    if (unknown.length > 0) {
      return { error: `No such column: ${unknown.join(", ")}` };
    }
    store().setBoardFieldColumnIds(ids);
    return { columns: names };
  };
export const h_format_openStudio: (args: _AT.P_format_openStudio) => unknown = ({ tab }) => {
    const target = tab ?? "item";
    useRulesPanelStore.getState().setActiveTab(target);
    openPanel("rules");
    return { tab: target };
  };
export const h_format_listStyles = () => {
    const styles = allNamedStyles();
    return { count: styles.length, styles: styles.map((s) => ({ id: s.id, name: s.name, category: s.category, description: s.description })) };
  };
export const h_format_saveStyle: (args: _AT.P_format_saveStyle) => unknown = ({ name, description, category, row, format }) => {
    const { sheet, selection } = store();
    const rowId = row ?? (selection.rowId as string | null);
    const sourceFormat =
      (format as RowFormat | undefined) ??
      (rowId ? sheet.barOverrides[rowId] ?? {} : {});
    const saved = useNamedStylesStore.getState().saveStyle({
      name,
      description,
      category,
      format: sourceFormat,
    });
    return { id: saved.id, name: saved.name, category: saved.category };
  };
export const h_format_deleteStyle: (args: _AT.P_format_deleteStyle) => unknown = ({ style }) => {
    const st = useNamedStylesStore.getState();
    const found = st.custom.find((s) => s.id === style || s.name.toLowerCase() === style.trim().toLowerCase());
    if (!found) return { error: `No removable custom style "${style}".` };
    st.deleteStyle(found.id);
    return { deleted: found.name, id: found.id };
  };
export const h_format_applyStyle: (args: _AT.P_format_applyStyle) => unknown = ({ style, rows }) => {
    const needle = style.trim().toLowerCase();
    const match = allNamedStyles().find((s) => s.id === style || s.name.toLowerCase() === needle);
    if (!match) return { error: `Unknown style "${style}".` };
    const { sheet, selection } = store();
    const targets: string[] = rows?.length
      ? rows
      : selectedRowRange().length
        ? selectedRowRange()
        : selection.rowId
          ? [selection.rowId as string]
          : [];
    if (targets.length === 0) return { error: "Select one or more rows to apply a style." };
    const nextOverrides: Record<string, RowFormat> = { ...sheet.barOverrides };
    let applied = 0;
    for (const id of new Set(targets)) {
      if (!sheet.rows.some((r) => r.id === id)) continue;
      nextOverrides[id] = cloneFormat(match.format);
      applied++;
    }
    store().setBarOverrides(nextOverrides);
    return { style: match.name, applied };
  };
