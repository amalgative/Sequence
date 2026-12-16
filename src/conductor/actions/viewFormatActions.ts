import { NO_ARGS, register, selectedRowRange, store } from "./context";
import { activeBaseline } from "../../model/baseline";
import { rowLabel } from "../../model/rowLabel";
import { z } from "zod";
import type { Column } from "../../model";
import { formatCell } from "../../model/coerce";
import { valuesFor } from "../../model/dropdownValues";
import { hideRefusal } from "../../model/columnPlacement";
import { BarFillSchema } from "../../model/barFill";
import { BAR_SHAPES, MILESTONE_SHAPES } from "../../model/barShape";
import { makeValueReader, matchCounts, ruleAppliesToView, shadowSources, FORMAT_PROPERTIES, OVERRIDE, UNSCOPED, type RowFormat } from "../../model/formatting";
import { paintFormat, pickUpFormat, wholeRowsSelected } from "../../model/formatPainter";
import { useFormatPainterStore } from "../../state/formatPainterStore";
import { BAR_LABEL_SLOTS, FILTER_OPERATORS, NAME_COLUMN, TIER_UNITS } from "../../model/view";
import { openPanel } from "../../model/viewSurfaces";
import { cloneFormat } from "../../model/namedStyle";
import { allNamedStyles, useNamedStylesStore } from "../../state/namedStylesStore";
import { useRulesPanelStore, type RulesPanelTab } from "../../state/rulesPanelStore";
import { useRuleSetsStore } from "../../state/ruleSetsStore";

// ---------------------------------------------------------------------------
// §3.5 / §3.8 — conditional formatting rules
// ---------------------------------------------------------------------------

/** The rule a name or id refers to, or null. Names are what a person says. */
function findRule(ref: string) {
  const rules = store().sheet.formatRules;
  return rules.find((r) => r.id === ref) ?? rules.find((r) => r.name === ref) ?? null;
}

register({
  name: "rules.list",
  title: "List formatting rules",
  summary: "The formatting rules in order, with what each matches, what it paints and whether it is on",
  description:
    "The ordered rule list, with everything a rule must state about itself: its position (order IS the semantics — first match wins per property), whether it is enabled, which properties it sets, its live match count, and ⚠ any property it sets that NEVER wins on any row it matches — shadowed by an earlier rule or by a per-bar override. A rule matching nothing is reported by its count of 0 rather than as shadowed.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "rules.add",
  title: "Add a formatting rule",
  summary: "Add a formatting rule. It starts with no conditions, which matches every row",
  description:
    "Append a rule. It starts with no conditions, which MATCHES EVERY ROW — that is how a whole sheet is painted, and a rule that matched nothing would be indistinguishable from a broken one.",
  kind: "mutate",
  params: z.object({ name: z.string().optional() }),
  handler: ({ name }) => {
    const id = store().addRule();
    if (name) store().updateRule(id, { name });
    return { added: id, position: store().sheet.formatRules.length };
  },
});

register({
  name: "rules.duplicate",
  title: "Duplicate a rule",
  summary: "Copy a rule by name or id",
  description:
    "Copy a rule by name or id. ⚠ The copy lands directly BELOW its original and arrives DISABLED: order is the semantics, so a copy appended to the bottom would be shadowed by the rule it came from, and two identical enabled rules change nothing while looking like they should.",
  kind: "mutate",
  params: z.object({ rule: z.string() }),
  handler: ({ rule }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    const id = store().duplicateRule(found.id);
    return { duplicated: found.name, id, enabled: false };
  },
});

/**
 * ⚠ **Invariant 9's gap, found 2026-07-29.** The Rules panel writes four things
 * to a rule — `name`, `condition`, `format` and `enabled` — and only the last
 * had an action. So `rules.add` produced a rule that matches every row and does
 * NOTHING, and no agent, keybinding, palette entry or automation could give it a
 * condition, a colour or a name. "A feature that ships as a click handler is a
 * feature the agent surface, the command palette, the keymap and automation all
 * silently lack" — three quarters of §3.5 was exactly that.
 */
register({
  name: "rules.rename",
  title: "Rename a rule",
  summary: "Give a rule a name",
  description:
    "Give a rule a name. ⚠ Names are how every other rules action refers to one, so an unnamed rule is reachable by id alone.",
  kind: "mutate",
  params: z.object({ rule: z.string(), name: z.string() }),
  handler: ({ rule, name }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    if (!name.trim()) return { error: "A rule needs a name." };
    store().updateRule(found.id, { name: name.trim() });
    return { renamed: found.name, to: name.trim() };
  },
});

register({
  name: "rules.setCondition",
  title: "Set a rule's conditions",
  summary: "Replace a rule's conditions. It replaces them rather than adding to them",
  description:
    "Replace a rule's conditions. ⚠ REPLACES rather than appends — a rule's conditions are one expression, not a list you add to, and appending would silently narrow a rule every time it was called. Pass an empty list to match EVERY row, which is how a whole sheet is painted. The usual example is two conditions combined with `and`: Total Float < 5d AND Critical = false.",
  kind: "mutate",
  params: z.object({
    rule: z.string(),
    combinator: z.enum(["and", "or"]).optional(),
    conditions: z
      .array(
        z.object({
          column: z.string().describe("Column name or id"),
          op: z.enum(FILTER_OPERATORS),
          value: z.unknown().optional(),
        }),
      )
      .describe("Empty matches every row"),
  }),
  handler: ({ rule, combinator, conditions }) => {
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
  },
});

register({
  name: "rules.setFormat",
  title: "Set what a rule paints",
  summary: "What a rule paints. It merges with what the rule already sets",
  description:
    "Set any of the thirteen format properties on a rule. ⚠ MERGES with what the rule already sets — pass null for a property to CLEAR it, which is not the same as setting it to a falsy value: an absent property lets a later rule win it (rules resolve first-match-per-property), while a stored one blocks it forever.",
  kind: "mutate",
  params: z.object({
    rule: z.string(),
    background: z.string().nullable().optional().describe("Row background, e.g. #f5b301"),
    textColor: z.string().nullable().optional(),
    bold: z.boolean().nullable().optional(),
    italic: z.boolean().nullable().optional(),
    barFill: BarFillSchema.nullable().optional().describe("A solid colour string or a gradient/hatch/pattern fill object"),
    barStroke: z.string().nullable().optional(),
    barStrokeWidth: z.number().nullable().optional(),
    barDash: z.array(z.number()).nullable().optional(),
    barHeight: z.number().nullable().optional().describe("A FRACTION of the row; above 1 grows the row"),
    barOpacity: z.number().nullable().optional(),
    barLabel: z.string().nullable().optional(),
    barShape: z.enum(BAR_SHAPES).nullable().optional(),
    barMilestoneShape: z.enum(MILESTONE_SHAPES).nullable().optional(),
    barCornerRadius: z.number().min(0).max(20).nullable().optional(),
    barProgressColor: z.string().nullable().optional(),
    barLabelColor: z.string().nullable().optional(),
    barShadow: z.boolean().nullable().optional(),
    barStartCap: z.enum(MILESTONE_SHAPES).nullable().optional(),
    barEndCap: z.enum(MILESTONE_SHAPES).nullable().optional(),
  }),
  handler: ({ rule, ...props }) => {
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
  },
});

register({
  name: "rules.scope",
  title: "Scope a rule to columns",
  summary: "Limit a rule's cell colours to named columns instead of the whole row",
  description:
    "A rule is scoped to the whole row or to named columns. Pass column names to limit this rule's CELL properties (row colour, text colour, bold, italic) to those columns; pass none to go back to the whole row. ⚠ The BAR is always the row's and is never scoped — a bar has no column to belong to, so a rule scoped to Status still colours that row's bar.",
  kind: "mutate",
  params: z.object({
    rule: z.string(),
    columns: z.array(z.string()).describe("Column names or ids; empty means the whole row"),
  }),
  handler: ({ rule, columns }) => {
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
  },
});

register({
  name: "rules.setViews",
  title: "Scope a rule to views",
  summary: "Limit a formatting rule to named saved views instead of all views",
  description:
    "Restrict a conditional formatting rule to specific saved views by view name or id, or pass an empty array to apply the rule across all views.",
  kind: "mutate",
  params: z.object({
    rule: z.string(),
    views: z.array(z.string()).describe("Saved view names or ids; empty means all views"),
  }),
  handler: ({ rule, views }) => {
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
  },
});

register({
  name: "rules.enable",
  title: "Enable or disable a rule",
  summary: "Turn a rule off without deleting it, or back on",
  description:
    "Disabling is for a rule you do not want TODAY; deleting is for one that is wrong. A disabled rule keeps its position, its conditions and its match count, and contributes nothing.",
  kind: "mutate",
  params: z.object({ rule: z.string(), enabled: z.boolean() }),
  handler: ({ rule, enabled }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    store().updateRule(found.id, { enabled });
    return { rule: found.name, enabled };
  },
});

register({
  name: "rules.move",
  title: "Reorder a rule",
  summary: "Move a rule up or down",
  description:
    "Move a rule up or down. ⚠ This is an EDIT to how the sheet looks, not a display preference: rules resolve first-match-per-property, so order decides which rule wins. Undoable like any other edit.",
  kind: "mutate",
  params: z.object({ rule: z.string(), direction: z.enum(["up", "down"]) }),
  handler: ({ rule, direction }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    store().moveRule(found.id, direction === "up" ? -1 : 1);
    return { rule: found.name, position: store().sheet.formatRules.findIndex((r) => r.id === found.id) + 1 };
  },
});

register({
  name: "rules.delete",
  title: "Delete a rule",
  summary: "Remove a rule by name or id",
  description:
    "Remove a rule by name or id. Undoable. ⚠ If you are unsure, `rules.enable` with false keeps it and its match count — disable rather than delete.",
  kind: "mutate",
  params: z.object({ rule: z.string() }),
  handler: ({ rule }) => {
    const found = findRule(rule);
    if (!found) return { error: `No rule: ${rule}` };
    store().deleteRule(found.id);
    return { deleted: found.name };
  },
});

// ---------------------------------------------------------------------------
// §3.8 / §18.4 — named rule sets, saved to the workspace as a standard
// ---------------------------------------------------------------------------

/** The standard a name or id refers to, or null. Names are what a person says. */
function findRuleSet(ref: string) {
  const { sets } = useRuleSetsStore.getState();
  return sets.find((s) => s.id === ref) ?? sets.find((s) => s.name === ref) ?? null;
}

register({
  name: "rules.saveSet",
  title: "Save the rules as a named standard",
  summary: "Save this sheet's rules as a named standard other sheets can use",
  description:
    "Capture this sheet's rule list as a workspace standard that can be applied to another sheet. ⚠ It is a COPY taken now: editing the sheet's rules afterwards does not change the standard, and editing the standard does not change any sheet it was already applied to.",
  kind: "mutate",
  params: z.object({ name: z.string() }),
  handler: ({ name }) => {
    const rules = store().sheet.formatRules;
    if (rules.length === 0) return { error: "This sheet has no rules to save." };
    const saved = useRuleSetsStore.getState().save(name, rules);
    return { saved: saved.name, id: saved.id, rules: saved.rules.length };
  },
});

register({
  name: "rules.listSets",
  title: "List named rule standards",
  summary: "The workspace's saved rule standards",
  description:
    "The workspace's saved rule standards. These are workspace-level and reusable — the sheet's own rules travel in the file instead, and `rules.list` is the action for those.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    sets: useRuleSetsStore.getState().sets.map((s) => ({
      id: s.id,
      name: s.name,
      rules: s.rules.length,
    })),
  }),
});

register({
  name: "rules.applySet",
  title: "Apply a named standard",
  summary: "Apply a saved standard. It adds its rules to this sheet rather than replacing them",
  description:
    "Apply a saved standard by name or id. ⚠ It ADDS its rules to this sheet's existing list rather than replacing it: 'a sheet that silently lost its own formatting on import would be the worst possible outcome of a helpful act'. ⚠ They are appended at the END, which is the LOWEST precedence, so where the two disagree the sheet's own rules win — the result reports how many of the arriving properties are already shadowed, because a standard that lands doing nothing should say so rather than look applied.",
  kind: "mutate",
  params: z.object({ set: z.string() }),
  handler: ({ set }) => {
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
  },
});

register({
  name: "rules.renameSet",
  title: "Rename a standard",
  summary: "Rename a saved rule standard",
  description: "Rename a saved rule standard. An empty name is refused rather than applied — a nameless standard cannot be picked out of a list.",
  kind: "mutate",
  params: z.object({ set: z.string(), name: z.string() }),
  handler: ({ set, name }) => {
    const found = findRuleSet(set);
    if (!found) return { error: `No standard: ${set}` };
    if (!name.trim()) return { error: "A standard needs a name." };
    useRuleSetsStore.getState().rename(found.id, name);
    return { renamed: found.name, to: name.trim() };
  },
});

register({
  name: "rules.deleteSet",
  title: "Delete a standard",
  summary: "Remove a saved rule standard from the workspace",
  description:
    "Remove a saved rule standard from the workspace. ⚠ This does NOT touch any sheet the standard was applied to — applying copies the rules in, so a sheet keeps what it was given.",
  kind: "mutate",
  params: z.object({ set: z.string() }),
  handler: ({ set }) => {
    const found = findRuleSet(set);
    if (!found) return { error: `No standard: ${set}` };
    useRuleSetsStore.getState().remove(found.id);
    return { deleted: found.name };
  },
});

// ---------------------------------------------------------------------------
// Copy formatting — the format painter (2026-10-07). Pick up one place's OWN formatting (its
// manual override, never a rule), then lay it on other rows. The scopes, the replace-not-merge ruling
// and why there is no per-cell layer are `model/formatPainter.ts`'s. The armed state is
// `state/formatPainterStore.ts`; only `format.paste` writes, as ONE commit.
// ---------------------------------------------------------------------------

/** Plain names for the properties a held format carries, for the result sentence. */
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

register({
  name: "format.setRowStyle",
  title: "Set item and bar style",
  summary: "Customize bar, row, and card styling for one or more rows (override over rules)",
  description:
    "Set or clear per-row styling properties (bar fill/gradient/hatch/pattern, shape, corner radius, border stroke/width/dash, height, opacity, shadow, progress colour, start/end caps, milestone shape, label, label colour, row background, text colour, bold, italic). Pass null for a property to clear it; pass clear: true to reset all overrides back to conditional rules. Defaults to the selected rows when `rows` is omitted.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string()).optional().describe("Rows to style; defaults to the current selection"),
    clear: z.boolean().optional().describe("Reset all manual overrides on the target rows back to conditional rules"),
    background: z.string().nullable().optional(),
    textColor: z.string().nullable().optional(),
    bold: z.boolean().nullable().optional(),
    italic: z.boolean().nullable().optional(),
    barFill: BarFillSchema.nullable().optional(),
    barStroke: z.string().nullable().optional(),
    barStrokeWidth: z.number().nullable().optional(),
    barDash: z.array(z.number()).nullable().optional(),
    barHeight: z.number().nullable().optional(),
    barOpacity: z.number().nullable().optional(),
    barLabel: z.string().nullable().optional(),
    barShape: z.enum(BAR_SHAPES).nullable().optional(),
    barMilestoneShape: z.enum(MILESTONE_SHAPES).nullable().optional(),
    barCornerRadius: z.number().min(0).max(20).nullable().optional(),
    barProgressColor: z.string().nullable().optional(),
    barLabelColor: z.string().nullable().optional(),
    barShadow: z.boolean().nullable().optional(),
    barStartCap: z.enum(MILESTONE_SHAPES).nullable().optional(),
    barEndCap: z.enum(MILESTONE_SHAPES).nullable().optional(),
  }),
  handler: ({ rows, clear, ...props }) => {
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
  },
});

register({
  name: "format.copy",
  title: "Copy formatting",
  summary: "Pick up a cell's or a row's own formatting, to apply to the next rows you click",
  description:
    "Pick up the OWN formatting of a cell or a row — its manual override, never a conditional formatting rule — so the next rows clicked (or format.paste) take it. A cell gives what a cell shows: fill, text colour, bold and italic. A row gives all of that and the bar's style too. Give `row` and `column` for a cell, `row` alone for a whole row; with neither, the selection decides — whole rows if rows are selected whole or the range spans every column shown, otherwise the active cell. `wholeRow: true` takes the active cell's whole row. Single-use: the first paste spends it. `sticky: true` keeps it until format.stop (Esc on screen). Nothing on the sheet changes until a paste.",
  kind: "mutate",
  params: z.object({
    row: z.string().optional().describe("The row to copy from; the selected row if omitted"),
    column: z.string().optional().describe("A column of that row, to copy a cell's formatting; omit for the whole row"),
    wholeRow: z.boolean().optional().describe("Copy the whole row's formatting, bar included, even with a cell selected"),
    sticky: z.boolean().optional().describe("Keep applying until stopped, instead of once"),
  }),
  handler: ({ row, column, wholeRow, sticky }) => {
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
  },
});

register({
  name: "format.paste",
  title: "Paste formatting",
  summary: "Apply the copied formatting to rows",
  description:
    "Apply the formatting format.copy picked up to `rows` (the selected rows if omitted), as ONE undo step. The target's own formatting in scope is REPLACED, not merged: a property the source did not set is removed from the target, so copying from a plain row clears. A cell's formatting replaces the target row's fill, text colour, bold and italic and leaves its bar alone; a row's replaces everything, bar included. Conditional formatting rules are never changed — a rule still colours whatever the pasted formatting leaves unset. Locked rows are skipped and counted. Unless the copy was sticky, the first paste that reaches an unlocked row ends it.",
  kind: "mutate",
  params: z.object({
    rows: z.array(z.string()).optional().describe("The rows to format; the selected rows if omitted"),
  }),
  handler: ({ rows }) => {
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
  },
});

register({
  name: "format.stop",
  title: "Stop copying formatting",
  summary: "Put the copied formatting down without applying it",
  description: "End Copy formatting — single-use or sticky — without applying it anywhere. Esc does the same on screen.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const painter = useFormatPainterStore.getState();
    if (!painter.held) return { changed: false, note: "Copy formatting is not on." };
    painter.stop();
    return { stopped: true };
  },
});

register({
  name: "view.timescale",
  title: "Timescale columns",
  summary: "Fix the timescale columns down the Gantt, or go back to choosing them automatically",
  description:
    "Fix the timescale tier pair — the columns down the Gantt — or pass no pair to go back to AUTO. ⚠ Auto is the default and picks a pair from the zoom so the header degrades gracefully; this is the escape hatch for a reader who wants weeks on a year-long schedule whatever the density heuristic says. Pairs only: a header reading `day / month` is nonsense. Captured by a saved view.",
  kind: "mutate",
  params: z.object({
    upper: z.enum(TIER_UNITS).optional().describe("The coarse band; omit both for auto"),
    lower: z.enum(TIER_UNITS).optional(),
  }),
  handler: ({ upper, lower }) => {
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
  },
});

/**
 * §6.2's divider — invariant 9's third gap in this area, found 2026-08-14.
 *
 * ⚠⚠ **It was reachable by DRAGGING and by nothing else.** `setSplitRatio` is a
 * store action with a mouse gesture in `ScheduleView` and no registered
 * capability, so an agent could not produce the one layout `ScheduleView`'s own
 * header points at — and `View ▸ Grid` / `View ▸ Gantt` sat greyed naming
 * actions that had never existed.
 *
 * ⚠ The ratio is the fraction the GRID takes: **1 is grid-only, 0 is the
 * standalone Gantt.** `null` means "back to the default", which is a different
 * state from being deliberately parked at `DEFAULT_SPLIT_RATIO` — only `null`
 * survives a later change to what that default means, which is why the
 * divider's own double-click sends `null` rather than the number.
 */
register({
  name: "view.splitRatio",
  title: "Split the schedule pane",
  summary: "Where the divider sits between the grid and the Gantt",
  description:
    "The divider, as the fraction of the width the GRID takes — 1 is grid only, 0 is the standalone Gantt, and omitting the ratio restores the default. ⚠ Deliberately NOT clamped away from the extremes: the divider can be taken to either end, and that is how the one-pane layouts are made. Captured by a saved view.",
  kind: "mutate",
  params: z.object({
    ratio: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe("0 = timeline only, 1 = grid only; omit to restore the default"),
  }),
  handler: ({ ratio }) => {
    store().setSplitRatio(ratio ?? null);
    return ratio === undefined ? { splitRatio: "default" } : { splitRatio: ratio };
  },
});

/**
 * ⚠ The Views panel's two remaining invariant 9 gaps. Column visibility and the
 * freeze count were reachable by clicking and by nothing else.
 */
register({
  name: "view.columnVisible",
  title: "Show or hide a column",
  summary: "Hide a column without deleting it, or show it again",
  description:
    "Hide a column without deleting it, or show a hidden one again. ⚠ A COMMIT, not view state: column visibility lives on the sheet and travels with the file, so it undoes like any other edit and a saved view restores it. ⚠ Refused for the last visible column, and for the first column, which holds each row's name. ⚠ Showing is the only way to see a column that ships hidden — the constraint block, the progress columns and the variances all do.",
  kind: "mutate",
  params: z.object({
    column: z.string().describe("A column id or its exact name"),
    visible: z.boolean().describe("false to hide it, true to show it again"),
  }),
  handler: ({ column, visible }) => {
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
  },
});

register({
  name: "view.freezeColumns",
  title: "Freeze leading columns",
  summary: "Keep the leading columns in view while the rest scroll",
  description:
    "Keep a count of leading columns visible while the rest scroll, in the Grid and beside the Gantt. ⚠ CLAMPED to leave at least one column scrollable: freezing every column looks exactly like a grid that has stopped responding to horizontal scroll, and the way out is not discoverable. The clamped value is returned, so a caller asking for more is told what it got.",
  kind: "mutate",
  params: z.object({ count: z.number().int().min(0) }),
  handler: ({ count }) => {
    const s = store();
    s.setFrozenColumnCount(count);
    const applied = store().view.frozenColumnCount;
    return {
      frozenColumnCount: applied,
      // Invariant 8 — say so rather than quietly doing something smaller.
      clampedFrom: applied === count ? undefined : count,
    };
  },
});

register({
  name: "view.rowHeight",
  title: "Row height",
  summary: "Row height for the grid and the Gantt together — they are one view and share it",
  description:
    "Row height in pixels for the grid AND the Gantt — they are one view and share it. Clamped to a sensible range; out-of-range values are clamped rather than refused.",
  kind: "mutate",
  params: z.object({ px: z.number() }),
  handler: ({ px }) => {
    store().setRowHeight(px);
    return { rowHeight: store().view.rowHeight };
  },
});

register({
  name: "view.barLabel",
  title: "Bar label slot",
  summary: "Put a column's value in one of the four label slots around a Gantt bar, or switch the slot off",
  description:
    "Bind one of the four bar-label slots (left, right, inside, above) to a column, or pass no column to switch it off. Accepts a column NAME or id, or '__name' for the sheet's first column whatever it is called. A slot bound to a formula column shows the formula's result.",
  kind: "mutate",
  params: z.object({
    slot: z.enum(BAR_LABEL_SLOTS),
    column: z.string().optional(),
  }),
  handler: ({ slot, column }) => {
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
  },
});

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

register({
  name: "view.setBoardWipLimit",
  title: "Board WIP limit",
  summary: "Set or clear a soft WIP card limit on a board lane",
  description:
    "Set a soft work-in-progress card threshold on one lane of a grouping column, or pass no limit (or 0) to clear it. Accepts a column NAME or id and a lane key or label. Exceeding the limit highlights the lane as a soft warning without blocking card moves. Captured by a saved view.",
  kind: "mutate",
  params: z.object({
    column: z.string(),
    lane: z.string(),
    limit: z.number().int().min(0).nullable().optional(),
  }),
  handler: ({ column, lane, limit }) => {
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
  },
});

register({
  name: "view.setBoardFields",
  title: "Board card fields",
  summary: "Choose which columns appear on cards in the Board view",
  description:
    "Configure the ordered list of columns displayed on Board view cards by column names or ids. Pass an empty array to restore the default first two visible non-grouping columns. Refuses unknown column names. Captured by a saved view.",
  kind: "mutate",
  params: z.object({
    columns: z.array(z.string()).describe("Column names or ids to show on Board cards; empty resets to default"),
  }),
  handler: ({ columns }) => {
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
  },
});

const STUDIO_TABS = ["item", "styles", "rules", "look"] as const satisfies readonly RulesPanelTab[];

register({
  name: "format.openStudio",
  title: "Open formatting & styles studio",
  summary: "Open the Formatting & Styles studio panel on a chosen section tab",
  description:
    "Opens the Formatting & Styles panel and switches to the requested section (`item`, `styles`, `rules`, or `look`).",
  kind: "read",
  params: z.object({
    tab: z.enum(STUDIO_TABS).optional().describe("Target section tab: item, styles, rules, or look"),
  }),
  handler: ({ tab }) => {
    const target = tab ?? "item";
    useRulesPanelStore.getState().setActiveTab(target);
    openPanel("rules");
    return { tab: target };
  },
});

register({
  name: "format.listStyles",
  title: "List saved formatting styles",
  summary: "List built-in and custom row/bar formatting styles",
  description: "Returns all built-in and workspace-saved formatting styles available to apply to rows or rules.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const styles = allNamedStyles();
    return { count: styles.length, styles: styles.map((s) => ({ id: s.id, name: s.name, category: s.category, description: s.description })) };
  },
});

register({
  name: "format.saveStyle",
  title: "Save formatting style",
  summary: "Save the selected row's formatting or an explicit RowFormat as a reusable named style",
  description:
    "Creates or updates a reusable workspace style from either explicit format properties or the currently selected row's effective formatting.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    category: z.string().optional(),
    row: z.string().optional().describe("Row id to copy style from when format is omitted"),
    format: z.record(z.unknown()).optional(),
  }),
  handler: ({ name, description, category, row, format }) => {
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
  },
});

register({
  name: "format.deleteStyle",
  title: "Delete custom formatting style",
  summary: "Delete a custom workspace formatting style by name or id",
  description: "Removes a user-created style from the workspace library (built-in presets are kept).",
  kind: "mutate",
  params: z.object({
    style: z.string().min(1).describe("Custom style id or name"),
  }),
  handler: ({ style }) => {
    const st = useNamedStylesStore.getState();
    const found = st.custom.find((s) => s.id === style || s.name.toLowerCase() === style.trim().toLowerCase());
    if (!found) return { error: `No removable custom style "${style}".` };
    st.deleteStyle(found.id);
    return { deleted: found.name, id: found.id };
  },
});

register({
  name: "format.applyStyle",
  title: "Apply formatting style to rows",
  summary: "Apply a built-in or saved formatting style to selected rows",
  description:
    "Applies a named style preset (by id or name) to the specified `rows` or currently selected rows as a bar/row override.",
  kind: "mutate",
  params: z.object({
    style: z.string().min(1).describe("Style name or id"),
    rows: z.array(z.string()).optional(),
  }),
  handler: ({ style, rows }) => {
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
  },
});
