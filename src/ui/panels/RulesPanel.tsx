/**
 * Conditional formatting rules — `spec.md` §3.5.
 *
 * ⚠ **Order is the semantics, not a display preference.** §3.5: rules are
 * "evaluated top to bottom" and "first matching rule wins per format property".
 * So moving a rule up or down is a real edit that changes what the sheet looks
 * like, and it goes through the undo stack like any other. The arrows are the
 * feature; §3.5 asks for drag, and up/down is the honest subset of that.
 *
 * ⚠ **The match count is not decoration.** §3.5: "each shows a live count of
 * matching rows". A rule that matches nothing is almost always a rule whose
 * column was renamed or whose value was retyped, and the count is the only
 * place the author ever finds out.
 */

import { useRef, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { selectedRowIds } from "../../store/rowSelection";
import { useRuleSetsStore } from "../../state/ruleSetsStore";
import { allNamedStyles, useNamedStylesStore } from "../../state/namedStylesStore";
import { useRulesPanelStore, type RulesPanelTab } from "../../state/rulesPanelStore";
import { useTodayIso } from "../../state/useTodayIso";
import { useSettingsStore } from "../../state/settingsStore";
import { GanttSchema } from "../../engine/settings/schema";
import { activeBaseline } from "../../model/baseline";
import { RULE_RECIPES, buildRulePatchFromRecipe, formatRuleSentence } from "../../model/formattingRecipes";
import { cloneFormat, type NamedStyle } from "../../model/namedStyle";
import { STUDIO_VISUAL_THEMES, applyStudioThemeToSheet, type StudioThemeId } from "../../model/studioThemes";
import {
  FormatRuleSchema,
  makeValueReader,
  matchCounts,
  resolveFormat,
  ruleAppliesToView,
  shadowSources,
  isBarProperty,
  OVERRIDE,
  UNSCOPED,
  type FormatRule,
  type RowFormat,
} from "../../model/formatting";
import { saveArtifact } from "../../platform/exportFile";
import { useNoticeStore } from "../../state/noticeStore";
import { BAR_LABEL_SLOTS, NAME_COLUMN } from "../../model/view";
import { Select } from "../../common/Select";
import { Toggle } from "../../common/Toggle";
import { conductor } from "../../conductor/actions";
import { specRef } from "../../specRef";
import { FormatStyleEditor } from "./FormatStyleEditor";
import { useT } from "../../i18n";


const OPS = [
  { value: "equals", label: "is" },
  { value: "notEquals", label: "is not" },
  { value: "contains", label: "contains" },
  { value: "notContains", label: "does not contain" },
  { value: "greaterThan", label: ">" },
  { value: "lessThan", label: "<" },
  { value: "greaterOrEqual", label: ">=" },
  { value: "lessOrEqual", label: "<=" },
  { value: "between", label: "between" },
  { value: "isBefore", label: "is before" },
  { value: "isAfter", label: "is after" },
  { value: "isToday", label: "is today" },
  { value: "isInPast", label: "is in the past" },
  { value: "isInFuture", label: "is in the future" },
  { value: "isInNextDays", label: "in next N days" },
  { value: "isInLastDays", label: "in last N days" },
  { value: "isThisWeek", label: "is this week" },
  { value: "isEmpty", label: "is empty" },
  { value: "isNotEmpty", label: "is not empty" },
] as const;

const NO_VALUE_OPS = new Set(["isEmpty", "isNotEmpty", "isToday", "isInPast", "isInFuture", "isThisWeek"]);

const STUDIO_TABS: { id: RulesPanelTab; label: string }[] = [
  { id: "item", label: "Item style" },
  { id: "styles", label: "Styles" },
  { id: "rules", label: "Rules" },
  { id: "look", label: "Look" },
];

const btn: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 11,
  padding: "1px 6px",
};

/**
 * How a format property is named to a person.
 *
 * ⚠ The schema's keys are the wrong thing to show. "barStrokeWidth" is a field
 * name; §3.8 asks the panel to state "which properties it sets, so a list of
 * twelve rules can be read without opening each one", and that only works if the
 * words are the ones on the controls above.
 */
const PROPERTY_LABELS: Record<keyof RowFormat, string> = {
  background: "row colour",
  textColor: "text colour",
  bold: "bold",
  italic: "italic",
  barFill: "bar fill",
  barStroke: "bar stroke",
  barStrokeWidth: "stroke width",
  barDash: "dashed",
  barHeight: "bar height",
  barOpacity: "bar opacity",
  barLabel: "bar label",
  barShape: "bar shape",
  barMilestoneShape: "bar ends",
  barCornerRadius: "corner radius",
  barProgressColor: "progress colour",
  barLabelColor: "label colour",
  barShadow: "bar shadow",
  barStartCap: "start cap",
  barEndCap: "end cap",
};

const field: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "2px 5px",
  minWidth: 0,
};

export function RulesPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const activeViewId = useSheetStore((s) => s.view.activeViewId);
  const activeTab = useRulesPanelStore((s) => s.activeTab);
  const setActiveTab = useRulesPanelStore((s) => s.setActiveTab);
  const customStyles = useNamedStylesStore((s) => s.custom);
  const styles = allNamedStyles(customStyles);
  const todayIso = useTodayIso();
  const addRule = useSheetStore((s) => s.addRule);
  const updateRule = useSheetStore((s) => s.updateRule);
  const moveRule = useSheetStore((s) => s.moveRule);
  const reorderRule = useSheetStore((s) => s.reorderRule);
  const deleteRule = useSheetStore((s) => s.deleteRule);
  const duplicateRule = useSheetStore((s) => s.duplicateRule);
  const [dragRuleId, setDragRuleId] = useState<string | null>(null);
  const [dropRuleIndex, setDropRuleIndex] = useState<number | null>(null);
  const [rulesSearch, setRulesSearch] = useState("");
  const [rulesFilter, setRulesFilter] = useState<"all" | "enabled" | "disabled">("all");
  const rulesImportRef = useRef<HTMLInputElement | null>(null);

  const read = makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet), todayIso);
  const rowIds = sheet.rows.map((r) => r.id);
  const counts = matchCounts(sheet.formatRules, rowIds, read);
  const colNameOf = (id: string) => sheet.columns.find((c) => c.id === id)?.name;
  /**
   * §3.8's "which rule won, per property".
   *
   * ⚠ Passed the sheet's COLUMNS, because a cell property is only ever resolved
   * with one. Without them two rules painting different columns would each be
   * reported as killing the other.
   */
  const shadow = shadowSources(
    sheet.formatRules,
    rowIds,
    read,
    sheet.columns.map((c) => c.id),
    sheet.barOverrides,
    activeViewId,
  );
  const ruleName = (id: string) =>
    sheet.formatRules.find((r) => r.id === id)?.name || "an unnamed rule";

  type Condition = FormatRule["condition"]["conditions"][number];

  // Defaults, then what the rule already had, then the edit. Spread order is
  // the precedence, so the defaults object is separate rather than inline —
  // literal keys before a spread read as if they win, and they do not.
  const blankCondition = (): Condition => ({
    columnId: sheet.columns[0]?.id ?? ("" as Condition["columnId"]),
    op: "equals",
    value: "",
  });

  /**
   * ⚠ **Edits condition `i`, and this panel used to have no `i`.** It read
   * `conditions[0]` and wrote `conditions: [next]` — so §3.5's OWN worked
   * example, "Total Float < 5d AND Critical = false", could not be authored
   * here, and any rule carrying more than one condition lost the rest the
   * moment someone touched this panel. That mattered little while nothing could
   * create a multi-condition rule; `rules.setCondition` now can, which would
   * have made the panel a data-loss path rather than a limited one.
   */
  const setCondition = (rule: FormatRule, i: number, patch: Partial<Condition>) => {
    const conditions = [...rule.condition.conditions];
    conditions[i] = { ...blankCondition(), ...conditions[i], ...patch };
    updateRule(rule.id, { condition: { ...rule.condition, conditions } });
  };

  const addCondition = (rule: FormatRule) =>
    updateRule(rule.id, {
      condition: { ...rule.condition, conditions: [...rule.condition.conditions, blankCondition()] },
    });

  const removeCondition = (rule: FormatRule, i: number) =>
    updateRule(rule.id, {
      condition: {
        ...rule.condition,
        conditions: rule.condition.conditions.filter((_, j) => j !== i),
      },
    });

  const setCombinator = (rule: FormatRule, combinator: "and" | "or") =>
    updateRule(rule.id, { condition: { ...rule.condition, combinator } });

  const rulesQuery = rulesSearch.trim().toLowerCase();
  const visibleFormatRules = sheet.formatRules
    .map((rule, i) => ({ rule, i }))
    .filter(({ rule }) => {
      if (rulesFilter === "enabled" && !rule.enabled) return false;
      if (rulesFilter === "disabled" && rule.enabled) return false;
      if (rulesQuery) {
        const hay = `${rule.name} ${formatRuleSentence(rule, colNameOf)}`.toLowerCase();
        if (!hay.includes(rulesQuery)) return false;
      }
      return true;
    });

  const exportFormatRulesJson = async () => {
    const stem = (sheet.name || "rules").replace(/[^\w-]+/g, "_") || "rules";
    await saveArtifact({
      defaultName: `${stem}-format-rules.json`,
      data: JSON.stringify(sheet.formatRules, null, 2),
      mime: "application/json",
      format: { label: "Sequence Format Rules (.json)", extensions: ["json"] },
      title: "Export conditional formatting rules JSON",
    });
    useNoticeStore.getState().show(`Exported ${sheet.formatRules.length} formatting rule${sheet.formatRules.length === 1 ? "" : "s"}.`);
  };

  const importFormatRulesJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsedJson = JSON.parse(await file.text());
      const items = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
      let added = 0;
      useSheetStore.getState().runAsOneStep(() => {
        for (const item of items) {
          const parsed = FormatRuleSchema.safeParse({
            ...(typeof item === "object" && item ? item : {}),
            id: "rule_import_tmp",
          });
          if (!parsed.success) continue;
          const id = addRule();
          const { id: _ignored, ...rest } = parsed.data;
          updateRule(id, rest);
          added++;
        }
      });
      useNoticeStore.getState().show(
        added > 0
          ? `Imported ${added} formatting rule${added === 1 ? "" : "s"}.`
          : "No valid formatting rules found in JSON.",
      );
    } catch (e) {
      useNoticeStore.getState().show(
        e instanceof Error ? e.message : "Could not parse formatting rules JSON.",
        { tone: "refusal", undoAfter: null },
      );
    }
  };

  return (
    <div style={{ padding: "10px 12px", overflow: "auto", height: "100%", fontSize: 12 }}>
      <div
        role="tablist"
        aria-label="Formatting studio sections"
        style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 10, paddingBottom: 8, borderBottom: "1px solid var(--border)" }}
      >
        {STUDIO_TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              style={{
                ...btn,
                fontSize: 11,
                padding: "3px 8px",
                background: active ? "var(--accent)" : "var(--bg-elev)",
                color: active ? "var(--accent-fg)" : "var(--text)",
                borderColor: active ? "var(--accent)" : "var(--border)",
                fontWeight: active ? 600 : 400,
              }}
            >
              {tr(t.label)}
            </button>
          );
        })}
      </div>

      {activeTab === "item" && <SelectedItemStyleSection styles={styles} todayIso={todayIso} />}
      {activeTab === "styles" && <NamedStylesSection />}

      {activeTab === "rules" && (
        <>
          <div style={{ color: "var(--text)", fontSize: 13, marginBottom: 2 }}>
            Conditional formatting programming
          </div>
          <p style={{ color: "var(--text-dim)", lineHeight: 1.45, margin: "0 0 8px" }}>
            Evaluated top to bottom — dynamic date and progress rules update automatically as time passes or schedule values change. First matching rule wins <em>per property</em>.
          </p>

          <div style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>Quick recipes (click to add rule)</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {RULE_RECIPES.map((recipe) => (
                <button
                  key={recipe.id}
                  type="button"
                  title={recipe.description}
                  onClick={() => {
                    const id = addRule();
                    const patch = buildRulePatchFromRecipe(recipe, sheet.columns);
                    updateRule(id, patch);
                  }}
                  style={{ ...btn, fontSize: 10 }}
                >
                  + {recipe.label}
                </button>
              ))}
            </div>
          </div>

          {sheet.formatRules.length === 0 && (
            <p style={{ color: "var(--text-dim)", lineHeight: 1.45 }}>
              No rules yet. Click a recipe above or <strong>{tr("Add rule")}</strong> below. A rule with no conditions matches every row.
            </p>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 8 }}>
            <input
              type="search"
              data-rules-search
              aria-label={tr("Search rules")}
              placeholder={tr("Search rules…")}
              value={rulesSearch}
              onChange={(e) => setRulesSearch(e.target.value)}
              style={{ ...field, width: "100%", boxSizing: "border-box" }}
            />
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
              {(
                [
                  ["all", tr("All")],
                  ["enabled", tr("Enabled")],
                  ["disabled", tr("Disabled")],
                ] as const
              ).map(([key, label]) => {
                const active = rulesFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    data-rules-filter={key}
                    aria-pressed={active}
                    onClick={() => setRulesFilter(key)}
                    style={{
                      ...btn,
                      fontSize: 10,
                      borderColor: active ? "var(--accent)" : "var(--border)",
                      color: active ? "var(--accent)" : "var(--text)",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
              <span style={{ flex: 1 }} />
              <button
                type="button"
                data-rules-export-json
                onClick={() => void exportFormatRulesJson()}
                style={{ ...btn, fontSize: 10 }}
              >
                {tr("Export JSON…")}
              </button>
              <button
                type="button"
                data-rules-import-json
                onClick={() => rulesImportRef.current?.click()}
                style={{ ...btn, fontSize: 10 }}
              >
                {tr("Import JSON…")}
              </button>
              <input
                ref={rulesImportRef}
                type="file"
                accept=".json,application/json"
                hidden
                aria-label={tr("Import conditional rules JSON")}
                onChange={(e) => {
                  void importFormatRulesJson(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          {sheet.formatRules.length > 0 && visibleFormatRules.length === 0 && (
            <p style={{ color: "var(--text-dim)", fontSize: 11 }}>
              {tr("No rules match the active filter.")}
            </p>
          )}

          {visibleFormatRules.map(({ rule, i }) => {
              const count = counts.get(rule.id) ?? 0;
              const shadowedEntries = [...(shadow.get(rule.id) ?? [])];
              const winningIndices = shadowedEntries
                .map(([, winner]) => (winner !== OVERRIDE && winner !== UNSCOPED ? sheet.formatRules.findIndex((r) => r.id === winner) : -1))
                .filter((idx) => idx >= 0 && idx < i);
              const moveAboveTarget = winningIndices.length > 0 ? Math.min(...winningIndices) : null;
              const barFill = rule.format.barFill;
            const barSwatch =
              typeof barFill === "string"
                ? barFill
                : barFill && typeof barFill === "object" && "from" in barFill
                  ? `linear-gradient(90deg, ${barFill.from}, ${barFill.to})`
                  : barFill && typeof barFill === "object" && "color" in barFill
                    ? barFill.color
                    : "var(--accent)";
            const isDropTarget = dropRuleIndex === i && dragRuleId !== null && dragRuleId !== rule.id;
            return (
              <div
                key={rule.id}
                data-rule-card={rule.id}
                data-rule-shadowed={shadowedEntries.length > 0 ? "true" : undefined}
                draggable
                onDragStart={() => setDragRuleId(rule.id)}
                onDragOver={(e) => {
                  if (!dragRuleId) return;
                  e.preventDefault();
                  if (dropRuleIndex !== i) setDropRuleIndex(i);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragRuleId && dragRuleId !== rule.id) {
                    reorderRule(dragRuleId, i);
                  }
                  setDragRuleId(null);
                  setDropRuleIndex(null);
                }}
                onDragEnd={() => {
                  setDragRuleId(null);
                  setDropRuleIndex(null);
                }}
                style={{
                  border: isDropTarget ? "2px solid var(--accent)" : "1px solid var(--border)",
                  borderRadius: 6,
                  background: "var(--bg-elev)",
                  padding: "7px 8px",
                  marginBottom: 7,
                  opacity: rule.enabled ? 1 : 0.55,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 4 }}>
                  <span
                    title="Drag to reorder priority"
                    aria-hidden
                    style={{
                      cursor: "grab",
                      color: "var(--text-dim)",
                      userSelect: "none",
                      fontSize: 12,
                      padding: "0 2px",
                    }}
                  >
                    ⋮⋮
                  </span>
                  <span
                    aria-label={`Rule ${i + 1} preview`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "1px 5px",
                      borderRadius: 4,
                      background: rule.format.background ?? "var(--bg-panel)",
                      border: "1px solid var(--border)",
                      flex: "0 0 auto",
                    }}
                  >
                    <span
                      style={{
                        width: 18,
                        height: 8,
                        borderRadius: rule.format.barCornerRadius ?? 2,
                        background: barSwatch,
                        border: `1px ${rule.format.barDash ? "dashed" : "solid"} ${rule.format.barStroke ?? "transparent"}`,
                      }}
                    />
                    <span
                      style={{
                        fontSize: 10,
                        lineHeight: 1,
                        color: rule.format.textColor ?? "var(--text)",
                        fontWeight: rule.format.bold ? 700 : 400,
                        fontStyle: rule.format.italic ? "italic" : "normal",
                      }}
                    >
                      Aa
                    </span>
                  </span>
                  <input
                    aria-label={`Rule ${i + 1} name`}
                    value={rule.name}
                    onChange={(e) => updateRule(rule.id, { name: e.target.value })}
                    style={{ ...field, flex: 1 }}
                  />
                  {shadowedEntries.length > 0 && (
                    <span
                      data-rule-shadow-badge={rule.id}
                      style={{
                        fontSize: 9,
                        padding: "1px 5px",
                        borderRadius: 4,
                        border: "1px solid var(--warning, #f5b301)",
                        color: "var(--warning, #f5b301)",
                        flex: "0 0 auto",
                      }}
                    >
                      {shadowedEntries.length} shadowed
                    </span>
                  )}
                  <button
                    aria-label={`Move rule ${i + 1} up`}
                    disabled={i === 0}
                    onClick={() => moveRule(rule.id, -1)}
                    style={{ ...btn, opacity: i === 0 ? 0.4 : 1 }}
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`Move rule ${i + 1} down`}
                    disabled={i === sheet.formatRules.length - 1}
                    onClick={() => moveRule(rule.id, 1)}
                    style={{ ...btn, opacity: i === sheet.formatRules.length - 1 ? 0.4 : 1 }}
                  >
                    ↓
                  </button>
                  <button
                    aria-label={`Duplicate rule ${i + 1}`}
                    data-rule-duplicate={rule.id}
                    title="Copy this rule directly below, disabled and ready to edit"
                    onClick={() => duplicateRule(rule.id)}
                    style={btn}
                  >
                    ⧉
                  </button>
                  <button aria-label={`Delete rule ${i + 1}`} onClick={() => deleteRule(rule.id)} style={btn}>
                    ✕
                  </button>
                </div>

                <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 5 }}>
                  {formatRuleSentence(rule, colNameOf)}
                </div>

                {rule.condition.conditions.length === 0 && (
                  <div style={{ color: "var(--text-dim)", fontSize: 11, marginBottom: 5 }}>
                    Matches every row. Add a condition to narrow it.
                  </div>
                )}

                {rule.condition.conditions.map((cond, ci) => (
                  <div
                    key={ci}
                    style={{
                      display: "flex",
                      gap: 4,
                      alignItems: "center",
                      marginBottom: 5,
                      flexWrap: "wrap",
                    }}
                  >
                    {ci > 0 && (
                      <Select
                        ariaLabel={`Rule ${i + 1} combinator`}
                        value={rule.condition.combinator}
                        onChange={(v) => setCombinator(rule, v as "and" | "or")}
                        options={[
                          { value: "and", label: "and" },
                          { value: "or", label: "or" },
                        ]}
                      />
                    )}
                    <Select
                      ariaLabel={`Rule ${i + 1} condition ${ci + 1} column`}
                      value={cond.columnId}
                      onChange={(v) => setCondition(rule, ci, { columnId: v as Condition["columnId"] })}
                      options={sheet.columns.map((c) => ({ value: c.id, label: c.name }))}
                    />
                    <Select
                      ariaLabel={`Rule ${i + 1} condition ${ci + 1} operator`}
                      value={cond.op}
                      onChange={(v) => setCondition(rule, ci, { op: v as Condition["op"] })}
                      options={OPS.map((o) => ({ value: o.value as string, label: o.label }))}
                    />
                    {cond.op === "between" && (
                      <>
                        <input
                          aria-label={`Rule ${i + 1} condition ${ci + 1} from`}
                          value={String(Array.isArray(cond.value) ? cond.value[0] ?? "" : "")}
                          placeholder="from"
                          onChange={(e) => {
                            const cur = Array.isArray(cond.value) ? [...cond.value] : ["", ""];
                            cur[0] = e.target.value;
                            setCondition(rule, ci, { value: cur });
                          }}
                          style={{ ...field, flex: "1 1 56px", minWidth: 48 }}
                        />
                        <input
                          aria-label={`Rule ${i + 1} condition ${ci + 1} to`}
                          value={String(Array.isArray(cond.value) ? cond.value[1] ?? "" : "")}
                          placeholder="to"
                          onChange={(e) => {
                            const cur = Array.isArray(cond.value) ? [...cond.value] : ["", ""];
                            cur[1] = e.target.value;
                            setCondition(rule, ci, { value: cur });
                          }}
                          style={{ ...field, flex: "1 1 56px", minWidth: 48 }}
                        />
                      </>
                    )}
                    {!NO_VALUE_OPS.has(cond.op) && cond.op !== "between" && (
                      <input
                        aria-label={`Rule ${i + 1} condition ${ci + 1} value`}
                        value={String(cond.value ?? "")}
                        placeholder={cond.op === "isInNextDays" || cond.op === "isInLastDays" ? "days (e.g. 7)" : "value"}
                        onChange={(e) => setCondition(rule, ci, { value: e.target.value })}
                        style={{ ...field, flex: "1 1 70px", minWidth: 56 }}
                      />
                    )}
                    <button
                      aria-label={`Rule ${i + 1} remove condition ${ci + 1}`}
                      title="Remove this condition"
                      onClick={() => removeCondition(rule, ci)}
                      style={btn}
                    >
                      −
                    </button>
                  </div>
                ))}

                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
                  <button
                    aria-label={`Rule ${i + 1} add condition`}
                    title={`Combine conditions with and / or${specRef("§3.5")}`}
                    onClick={() => addCondition(rule)}
                    style={{ ...btn, fontSize: 10 }}
                  >
                    + condition
                  </button>
                  <Select
                    ariaLabel={`Apply saved style to rule ${i + 1}`}
                    value=""
                    placeholder="Apply saved style…"
                    onChange={(styleId) => {
                      const found = styles.find((s) => s.id === styleId);
                      if (found) updateRule(rule.id, { format: cloneFormat(found.format) });
                    }}
                    options={styles.map((s) => ({ value: s.id, label: s.name }))}
                  />
                </div>

            {/* format */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <span style={{ color: "var(--text-dim)", fontSize: 10 }}>Appearance</span>
              <Toggle
                inline
                label={rule.enabled ? "Enabled" : "Disabled"}
                title={`Disabling keeps the rule, its conditions and its match count, and applies nothing. Deleting is for a rule that is wrong.${specRef("§3.8")}`}
                checked={rule.enabled}
                onChange={(v) => updateRule(rule.id, { enabled: v })}
              />
            </div>
            <FormatStyleEditor
              compact
              idPrefix={`Rule ${i + 1}`}
              value={rule.format}
              onChange={(format) => updateRule(rule.id, { format })}
            />

            {/*
              §3.5's "scoped to the whole row or named columns".

              ⚠ This had no authoring surface at all until now: the schema, the
              resolver, the grid, the plotter and the file format all honoured
              `columnIds` and nothing could SET it, so every rule anyone could
              make was row-scoped. A `<details>` rather than a permanent list
              because a sheet has twenty-odd columns and scope is the exception.
            */}
            <details style={{ marginTop: 5 }}>
              <summary style={{ color: "var(--text-dim)", cursor: "pointer", fontSize: 10 }}>
                Cells: {rule.columnIds.length === 0
                  ? "whole row"
                  : `${rule.columnIds.length} column${rule.columnIds.length === 1 ? "" : "s"}`}
              </summary>
              <div style={{ padding: "4px 0 2px" }}>
                <p style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.4, margin: "0 0 4px" }}>
                  {/* The one thing that surprises people: scoping the CELLS does
                      not scope the bar, because a bar belongs to the row. */}
                  Limits the row and text colours to these columns. None selected
                  means the whole row. The bar is always the row&rsquo;s.
                </p>
                {/*
                  ⚠ A GRID, not `flex-wrap`. Wrapping sizes every label by its
                  own text, so "Start" and "Baseline finish" begin at different
                  x on each line and the boxes stagger — a list you have to read
                  rather than scan. Fixed tracks put every checkbox on the same
                  few columns, and `auto-fill` means the count follows the
                  drawer as it is dragged instead of being chosen here.
                */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(118px, 1fr))",
                    gap: "3px 10px",
                  }}
                >
                  {sheet.columns.map((c) => (
                    <label
                      key={c.id}
                      title={c.name}
                      style={{
                        display: "grid",
                        // Box column then text column, so the LABELS align too —
                        // aligning the boxes and letting the text start wherever
                        // the box happens to end is only half the fix.
                        gridTemplateColumns: "auto minmax(0, 1fr)",
                        gap: 4,
                        alignItems: "center",
                        color: "var(--text-dim)",
                        fontSize: 10,
                        minWidth: 0,
                      }}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Rule ${i + 1} scope ${c.name}`}
                        checked={rule.columnIds.includes(c.id)}
                        onChange={(e) =>
                          updateRule(rule.id, {
                            columnIds: e.target.checked
                              ? [...rule.columnIds, c.id]
                              : rule.columnIds.filter((id) => id !== c.id),
                          })
                        }
                        style={{ margin: 0 }}
                      />
                      {/* A long column name truncates rather than wrapping onto
                          a second line and breaking the row rhythm; the full
                          name is on the label's `title`. */}
                      <span
                        style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      >
                        {c.name}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </details>

            <details style={{ marginTop: 4 }}>
              <summary style={{ color: "var(--text-dim)", cursor: "pointer", fontSize: 10 }}>
                Views: {rule.viewIds.length === 0
                  ? "all views"
                  : `${rule.viewIds.length} view${rule.viewIds.length === 1 ? "" : "s"}`}
              </summary>
              <div style={{ padding: "4px 0 2px" }}>
                {sheet.views.length === 0 ? (
                  <p style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.4, margin: 0 }}>
                    No saved views yet. Save a view in the Views panel to restrict this rule to specific views.
                  </p>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(118px, 1fr))",
                      gap: "3px 10px",
                    }}
                  >
                    {sheet.views.map((v) => (
                      <label
                        key={v.id}
                        title={v.name}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "auto minmax(0, 1fr)",
                          gap: 4,
                          alignItems: "center",
                          color: "var(--text-dim)",
                          fontSize: 10,
                          minWidth: 0,
                        }}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Rule ${i + 1} view ${v.name}`}
                          checked={rule.viewIds.includes(v.id)}
                          onChange={(e) =>
                            updateRule(rule.id, {
                              viewIds: e.target.checked
                                ? [...rule.viewIds, v.id]
                                : rule.viewIds.filter((id) => id !== v.id),
                            })
                          }
                          style={{ margin: 0 }}
                        />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {v.name}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </details>

            {/* §3.5's live count — the only place a stale rule announces itself. */}
            <div
              style={{
                marginTop: 5,
                fontSize: 10,
                color: count === 0 ? "var(--danger, #c0392b)" : "var(--text-dim)",
              }}
            >
              {count === 0
                ? "matches no rows — check the column and value"
                : `matches ${count} row${count === 1 ? "" : "s"}`}
              {!ruleAppliesToView(rule, activeViewId) && " (inactive in this view)"}
            </div>

            {/*
              §3.8 — "which rule WON, per property". "Why is this row amber must
              have an answer that names a rule."

              ⚠ Shown only when there is something to say. §3.8 is explicit that
              a shadowed property "is not an error — §3.5's per-property
              resolution makes it ordinary" — so this is the colour of a note,
              not a warning, and a rule with nothing shadowed says nothing at all
              rather than printing a reassuring green line nobody needs.
            */}
            {shadowedEntries.map(([prop, winner]) => (
              <div key={prop} style={{ marginTop: 2, fontSize: 10, color: "var(--text-dim)" }}>
                <span style={{ textDecoration: "line-through" }}>{PROPERTY_LABELS[prop]}</span>{" "}
                {winner === OVERRIDE
                  ? "— beaten by a hand-painted bar override"
                  : winner === UNSCOPED
                    ? "— set for columns that are not on this sheet"
                    : `— ${ruleName(winner)} sets it first`}
                {winner !== OVERRIDE && winner !== UNSCOPED && !isBarProperty(prop) && rule.columnIds.length > 0
                  ? " in these columns"
                  : ""}
              </div>
            ))}
            {moveAboveTarget !== null && (
              <div style={{ marginTop: 4 }}>
                <button
                  type="button"
                  data-rule-move-above={rule.id}
                  onClick={() => reorderRule(rule.id, moveAboveTarget)}
                  style={{ ...btn, fontSize: 10 }}
                >
                  Move above {ruleName(sheet.formatRules[moveAboveTarget]!.id)}
                </button>
              </div>
            )}
          </div>
        );
      })}

      <button onClick={() => addRule()} style={{ ...btn, width: "100%", padding: "3px 8px" }}>
        {tr("Add rule")}
      </button>
          <StandardsSection />
        </>
      )}

      {activeTab === "look" && (
        <>
          <ScheduleLookSection />
          <BarLabelSlotsSection />
        </>
      )}
    </div>
  );
}

function SelectedItemStyleSection({ styles, todayIso }: { styles: readonly NamedStyle[]; todayIso: string }) {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const select = useSheetStore((s) => s.select);
  const activeViewId = useSheetStore((s) => s.view.activeViewId);
  const setBarOverrides = useSheetStore((s) => s.setBarOverrides);

  const rowOrder = sheet.rows.map((r) => String(r.id));
  const picked = selectedRowIds(selection, rowOrder);
  const targets = picked.length > 0 ? picked : selection.rowId ? [String(selection.rowId)] : [];
  const primaryId = targets[0] ?? null;
  const nameCol = sheet.columns[0];
  const rowName = (id: string) => {
    const raw = sheet.rows.find((r) => String(r.id) === id)?.cells[nameCol?.id ?? ""];
    return raw !== undefined && raw !== null && String(raw).trim() ? String(raw) : "Untitled item";
  };

  const overrideEntries = Object.entries(sheet.barOverrides).filter(([id, fmt]) => fmt && Object.keys(fmt).length > 0 && rowOrder.includes(id));

  if (!primaryId) {
    return (
      <div style={{ marginBottom: 8 }}>
        <div style={{ color: "var(--text)", fontSize: 13, marginBottom: 2 }}>Item &amp; bar style</div>
        <p style={{ color: "var(--text-dim)", margin: "0 0 8px", lineHeight: 1.4 }}>
          Select a task, milestone, or summary row to customize its bar shape, fill, gradient, hatch, border, caps, label, or row colour.
        </p>
      </div>
    );
  }

  const primaryOverride = sheet.barOverrides[primaryId] ?? {};
  const hasAnyOverride = targets.some((id) => Boolean(sheet.barOverrides[id] && Object.keys(sheet.barOverrides[id]).length > 0));
  const primaryBaseline = activeBaseline(sheet);
  const read = makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline, todayIso);
  const resolved = resolveFormat(sheet.formatRules, primaryId, read, undefined, sheet.barOverrides[primaryId], activeViewId);
  const ruleSource = Object.values(resolved.sourceByProperty).find((s) => s && s !== OVERRIDE);
  const ruleName = ruleSource ? sheet.formatRules.find((r) => r.id === ruleSource)?.name || "an unnamed rule" : null;
  const taskResult = derived?.tasks.get(primaryId);
  const isMilestone = taskResult?.role === "milestone";

  const applyToTargets = (next: RowFormat) => {
    const nextOverrides = { ...sheet.barOverrides };
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) {
      if (v !== undefined) clean[k] = v;
    }
    for (const id of targets) {
      if (Object.keys(clean).length === 0) delete nextOverrides[id];
      else nextOverrides[id] = clean as RowFormat;
    }
    setBarOverrides(nextOverrides);
  };

  const resetTargets = () => {
    const nextOverrides = { ...sheet.barOverrides };
    for (const id of targets) delete nextOverrides[id];
    setBarOverrides(nextOverrides);
  };

  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
        <div style={{ color: "var(--text)", fontSize: 13 }}>Item &amp; bar style</div>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            type="button"
            title="Copy this item's style so you can click other items to paste it"
            onClick={() => void conductor.dispatch("format.copy", { row: primaryId, wholeRow: true })}
            style={btn}
          >
            Copy style
          </button>
          <button
            type="button"
            disabled={!hasAnyOverride}
            title={hasAnyOverride ? "Clear custom override and revert to conditional formatting rules" : "No custom override on the selected item"}
            onClick={resetTargets}
            style={{ ...btn, opacity: hasAnyOverride ? 1 : 0.4 }}
          >
            Reset to rules
          </button>
        </div>
      </div>

      <div style={{ color: "var(--text-dim)", fontSize: 11, marginBottom: 6 }}>
        <strong style={{ color: "var(--text)" }}>
          {targets.length > 1 ? `${targets.length} selected items` : rowName(primaryId)}
        </strong>
        {hasAnyOverride
          ? " · custom style override active"
          : ruleName
            ? ` · styled by “${ruleName}”`
            : " · default appearance"}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
        <span style={{ fontSize: 11, color: "var(--text-dim)" }}>Preset</span>
        <Select
          ariaLabel="Apply saved style to selected row"
          value=""
          placeholder="Apply saved style…"
          onChange={(styleId) => {
            const match = styles.find((s) => s.id === styleId);
            if (match) applyToTargets(cloneFormat(match.format));
          }}
          options={styles.map((s) => ({ value: s.id, label: s.name }))}
        />
      </div>

      <FormatStyleEditor
        idPrefix="Selected item"
        showPresets
        isMilestone={isMilestone}
        value={primaryOverride}
        previewFallback={resolved.format}
        onChange={applyToTargets}
      />

      {overrideEntries.length > 0 && (
        <details style={{ marginTop: 6 }}>
          <summary style={{ color: "var(--text-dim)", cursor: "pointer", fontSize: 10 }}>
            Custom-styled items ({overrideEntries.length})
          </summary>
          <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 4 }}>
            {overrideEntries.map(([id]) => (
              <div key={id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
                <button
                  type="button"
                  onClick={() => select(id as never, selection.columnId ?? nameCol?.id ?? null)}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    color: id === primaryId ? "var(--accent)" : "var(--text)",
                    cursor: "pointer",
                    font: "inherit",
                    textAlign: "left",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {rowName(id)}
                </button>
                <button
                  type="button"
                  aria-label={`Reset custom style for ${rowName(id)}`}
                  title="Reset to rules"
                  onClick={() => {
                    const next = { ...sheet.barOverrides };
                    delete next[id];
                    setBarOverrides(next);
                  }}
                  style={{ ...btn, padding: "0 4px", fontSize: 10 }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function BarLabelSlotsSection() {
  const sheet = useSheetStore((s) => s.sheet);
  const barLabels = useSheetStore((s) => s.view.barLabels);
  const setBarLabelSlot = useSheetStore((s) => s.setBarLabelSlot);

  const options = [
    { value: "", label: "— none —" },
    { value: NAME_COLUMN, label: "Task name" },
    ...sheet.columns.filter((c) => !c.hidden).map((c) => ({ value: c.id, label: c.name })),
  ];

  return (
    <details style={{ marginTop: 12, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
      <summary style={{ color: "var(--text)", cursor: "pointer", fontSize: 12 }}>
        Gantt bar labels (all bars)
      </summary>
      <div style={{ marginTop: 6 }}>
        {BAR_LABEL_SLOTS.map((slot) => (
          <div key={slot} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}>
            <span style={{ width: 46, color: "var(--text-dim)", textTransform: "capitalize", fontSize: 11 }}>
              {slot}
            </span>
            <Select
              ariaLabel={`Style panel bar label ${slot}`}
              value={barLabels[slot] ?? ""}
              onChange={(v) => setBarLabelSlot(slot, v === "" ? null : v)}
              options={options}
            />
          </div>
        ))}
      </div>
    </details>
  );
}

function ScheduleLookSection() {
  const ganttLook = useSettingsStore((s) => s.settings.gantt);
  const gridLook = useSettingsStore((s) => s.settings.grid);
  const updateSettings = useSettingsStore((s) => s.update);
  const rowHeight = useSheetStore((s) => s.view.rowHeight) ?? 26;
  const setRowHeight = useSheetStore((s) => s.setRowHeight);

  const setGantt = <K extends keyof typeof ganttLook>(key: K, val: (typeof ganttLook)[K]) =>
    updateSettings((s) => ({ ...s, gantt: { ...s.gantt, [key]: val } }));

  const resetGantt = () =>
    updateSettings((s) => ({ ...s, gantt: GanttSchema.parse({}) }));

  return (
    <details open style={{ marginTop: 12, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
      <summary style={{ color: "var(--text)", cursor: "pointer", fontSize: 12 }}>
        Schedule look (Gantt &amp; Grid)
      </summary>
      <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6, fontSize: 11 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 105, color: "var(--text-dim)" }}>Weekend shading</span>
          <Select
            ariaLabel="Weekend shading"
            value={ganttLook.weekendShading}
            onChange={(v) => setGantt("weekendShading", v as typeof ganttLook.weekendShading)}
            options={[
              { value: "subtle", label: "Subtle" },
              { value: "bold", label: "Bold" },
              { value: "hatched", label: "Hatched" },
              { value: "off", label: "Off" },
            ]}
          />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 105, color: "var(--text-dim)" }}>Grid lines</span>
          <Select
            ariaLabel="Timeline grid lines"
            value={ganttLook.gridLines}
            onChange={(v) => setGantt("gridLines", v as typeof ganttLook.gridLines)}
            options={[
              { value: "both", label: "Both" },
              { value: "vertical", label: "Vertical" },
              { value: "horizontal", label: "Horizontal" },
              { value: "none", label: "None" },
            ]}
          />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 105, color: "var(--text-dim)" }}>Link weight</span>
          <Select
            ariaLabel="Link line weight"
            value={String(ganttLook.linkWeight)}
            onChange={(v) => setGantt("linkWeight", Number(v))}
            options={[
              { value: "0.5", label: "Thin (0.5 px)" },
              { value: "1", label: "Normal (1 px)" },
              { value: "1.5", label: "Medium (1.5 px)" },
              { value: "2", label: "Bold (2 px)" },
              { value: "3", label: "Heavy (3 px)" },
            ]}
          />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 105, color: "var(--text-dim)" }}>Bar radius</span>
          <input
            type="number"
            aria-label="Default bar corner radius"
            min={0}
            max={12}
            value={ganttLook.barRadius}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) setGantt("barRadius", Math.max(0, Math.min(12, Math.round(n))));
            }}
            style={{ ...field, width: 54 }}
          />
          <span style={{ color: "var(--text-dim)", fontSize: 10 }}>px</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 105, color: "var(--text-dim)" }}>Bar font size</span>
          <input
            type="number"
            aria-label="Bar label font size"
            min={9}
            max={15}
            value={ganttLook.barFontSize}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) setGantt("barFontSize", Math.max(9, Math.min(15, Math.round(n))));
            }}
            style={{ ...field, width: 54 }}
          />
          <span style={{ color: "var(--text-dim)", fontSize: 10 }}>px</span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, paddingTop: 2 }}>
          <Toggle
            inline
            label="Progress fill"
            checked={ganttLook.showProgressOverlay}
            onChange={(v) => setGantt("showProgressOverlay", v)}
          />
          <Toggle
            inline
            label="Today line"
            checked={ganttLook.showTodayLine}
            onChange={(v) => setGantt("showTodayLine", v)}
          />
          <Toggle
            inline
            label="Critical red"
            checked={ganttLook.criticalHighlight}
            onChange={(v) => setGantt("criticalHighlight", v)}
          />
          <Toggle
            inline
            label="Neck collapsed summaries"
            checked={ganttLook.neckCollapsedSummaries}
            onChange={(v) => setGantt("neckCollapsedSummaries", v)}
          />
          <Toggle
            inline
            label="Studio bar finish"
            checked={ganttLook.studioBarFinish}
            onChange={(v) => setGantt("studioBarFinish", v)}
          />
          <Toggle
            inline
            label="Progress line"
            checked={ganttLook.showProgressLine}
            onChange={(v) => setGantt("showProgressLine", v)}
          />
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "var(--text-dim)" }}>
            Progress line colour
            <input
              type="color"
              aria-label="Progress line colour"
              value={ganttLook.progressLineColor || "#2e7d32"}
              onChange={(e) => setGantt("progressLineColor", e.target.value)}
              style={{ width: 22, height: 20, padding: 0, border: "1px solid var(--border)", borderRadius: 3, background: "transparent" }}
            />
            {ganttLook.progressLineColor && (
              <button type="button" onClick={() => setGantt("progressLineColor", "")} style={{ ...btn, fontSize: 10 }}>
                Auto
              </button>
            )}
          </label>
        </div>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 6, marginTop: 2, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            <span style={{ color: "var(--text-dim)", marginRight: 4 }}>Row density</span>
            {[
              { label: "Compact", h: 22 },
              { label: "Normal", h: 26 },
              { label: "Comfortable", h: 34 },
            ].map((d) => (
              <button
                key={d.label}
                type="button"
                aria-label={`Row density ${d.label}`}
                onClick={() => setRowHeight(d.h)}
                style={{
                  ...btn,
                  borderColor: rowHeight === d.h ? "var(--accent)" : "var(--border)",
                  color: rowHeight === d.h ? "var(--accent)" : "var(--text)",
                }}
              >
                {d.label}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Toggle
              inline
              label="Band alternate rows"
              checked={gridLook.rowBanding}
              onChange={(v) => updateSettings((s) => ({ ...s, grid: { ...s.grid, rowBanding: v } }))}
            />
            <Toggle
              inline
              label="Indentation guides"
              checked={gridLook.indentGuides}
              onChange={(v) => updateSettings((s) => ({ ...s, grid: { ...s.grid, indentGuides: v } }))}
            />
          </div>
          <div>
            <button type="button" onClick={resetGantt} style={btn}>
              Reset look
            </button>
          </div>
        </div>
      </div>
    </details>
  );
}

/**
 * §3.8's named standards, and §18.4's workspace-level reusable objects.
 *
 * ⚠ **A different OBJECT from the rules above it, and the section says so.**
 * The rules above belong to the sheet and travel with the file — "send someone
 * the programme and they see the same amber rows you do". A standard is a
 * workspace asset, like an output template: it survives switching sheets and is
 * not in the `.ammg`. Two things that look alike in a panel and behave
 * differently is how someone sends a colleague a programme and is surprised by
 * what arrives, so the copy leads with the distinction rather than burying it.
 *
 * ⚠ Sits in this panel rather than a rail entry of its own. A standard is only
 * ever authored FROM a rule list and applied TO one; a separate panel would put
 * the two halves of one action on two surfaces.
 */
function StandardsSection() {
  const sets = useRuleSetsStore((s) => s.sets);
  const save = useRuleSetsStore((s) => s.save);
  const rename = useRuleSetsStore((s) => s.rename);
  const remove = useRuleSetsStore((s) => s.remove);
  const rules = useSheetStore((s) => s.sheet.formatRules);
  const applyRuleSet = useSheetStore((s) => s.applyRuleSet);
  const [name, setName] = useState("");

  const canSave = name.trim().length > 0 && rules.length > 0;

  return (
    <div style={{ marginTop: 16, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
      <div style={{ color: "var(--text)", fontSize: 12, marginBottom: 2 }}>
        Workspace standards{specRef("§18.4", "dot")}
      </div>
      <p style={{ color: "var(--text-dim)", lineHeight: 1.45, margin: "0 0 8px", fontSize: 11 }}>
        Saved to this workspace, not to the sheet — they survive switching
        schedules. Applying one <strong>adds</strong> its rules to the list
        above rather than replacing it.
      </p>

      {sets.length === 0 && (
        <p style={{ color: "var(--text-dim)", lineHeight: 1.45, margin: "0 0 8px", fontSize: 11 }}>
          None saved yet.
        </p>
      )}

      {sets.map((s) => (
        <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}>
          <input
            aria-label={`Standard ${s.name} name`}
            value={s.name}
            onChange={(e) => rename(s.id, e.target.value)}
            style={{ ...field, flex: 1, minWidth: 0 }}
          />
          <span style={{ color: "var(--text-dim)", fontSize: 10, flex: "0 0 auto" }}>
            {s.rules.length}
          </span>
          <button
            aria-label={`Apply standard ${s.name}`}
            title="Add these rules to the sheet's list, at the end"
            onClick={() => applyRuleSet(s)}
            style={btn}
          >
            Apply
          </button>
          <button
            aria-label={`Delete standard ${s.name}`}
            title="Remove from the workspace. ⚠ Does NOT touch any sheet it was already applied to — applying copies the rules in."
            onClick={() => remove(s.id)}
            style={btn}
          >
            ✕
          </button>
        </div>
      ))}

      <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
        <input
          aria-label="New standard name"
          placeholder="Name for a new standard"
          value={name}
          onChange={(e) => setName(e.target.value)}
          // Enter saves, because a name field beside a save button that ignores
          // Enter is a small daily annoyance in a panel used repeatedly.
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !canSave) return;
            save(name, rules);
            setName("");
          }}
          style={{ ...field, flex: 1, minWidth: 0 }}
        />
        <button
          aria-label="Save these rules as a standard"
          disabled={!canSave}
          // ⚠ Says WHY it is disabled. A dead button with no explanation is the
          // "greyed promise" this product has been caught on before.
          title={
            rules.length === 0
              ? "This sheet has no rules to save"
              : name.trim() === ""
                ? "Give the standard a name first"
                : "Capture this sheet's rules as a reusable standard"
          }
          onClick={() => {
            save(name, rules);
            setName("");
          }}
          style={{ ...btn, opacity: canSave ? 1 : 0.4 }}
        >
          Save
        </button>
      </div>
    </div>
  );
}

function NamedStylesSection() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const setBarOverrides = useSheetStore((s) => s.setBarOverrides);
  const addRule = useSheetStore((s) => s.addRule);
  const updateRule = useSheetStore((s) => s.updateRule);
  const setActiveTab = useRulesPanelStore((s) => s.setActiveTab);
  const custom = useNamedStylesStore((s) => s.custom);
  const saveStyle = useNamedStylesStore((s) => s.saveStyle);
  const deleteStyle = useNamedStylesStore((s) => s.deleteStyle);
  const styles = allNamedStyles(custom);
  const customIds = new Set(custom.map((c) => c.id));

  const [editing, setEditing] = useState<NamedStyle | null>(null);
  const rowOrder = sheet.rows.map((r) => String(r.id));
  const picked = selectedRowIds(selection, rowOrder);
  const targets = picked.length > 0 ? picked : selection.rowId ? [String(selection.rowId)] : [];

  const applyStyle = (style: NamedStyle) => {
    if (targets.length === 0) return;
    const next = { ...sheet.barOverrides };
    for (const id of targets) next[id] = cloneFormat(style.format);
    setBarOverrides(next);
  };

  const makeRuleFromStyle = (style: NamedStyle) => {
    const id = addRule();
    updateRule(id, { name: style.name, format: cloneFormat(style.format) });
    setActiveTab("rules");
  };

  return (
    <div>
      <div
        data-studio-themes
        style={{
          border: "1px solid var(--border)",
          borderRadius: 5,
          padding: 8,
          marginBottom: 12,
          background: "var(--bg-app)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
          <strong style={{ fontSize: 12, color: "var(--text)" }}>{tr("Studio visual themes")}</strong>
          <button
            type="button"
            data-studio-theme-clear
            onClick={() => {
              setBarOverrides({});
              useNoticeStore.getState().show("Cleared sheet visual theme overrides.");
            }}
            style={{ ...btn, fontSize: 10 }}
          >
            {tr("Clear")}
          </button>
        </div>
        <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 6, lineHeight: 1.4 }}>
          {tr("Apply a cohesive palette across summary bars, milestones, critical path, and tasks in one undoable step.")}
        </div>
        <div style={{ display: "grid", gap: 5 }}>
          {STUDIO_VISUAL_THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              data-studio-theme={theme.id}
              onClick={() => {
                const overrides = applyStudioThemeToSheet(sheet, theme.id as StudioThemeId, derived);
                setBarOverrides(overrides);
                useNoticeStore.getState().show(`Applied “${theme.name}” visual theme.`);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "5px 7px",
                textAlign: "left",
                background: "var(--bg-panel)",
                border: "1px solid var(--border)",
                borderRadius: 4,
                color: "var(--text)",
                cursor: "pointer",
              }}
              title={theme.description}
            >
              <span style={{ display: "inline-flex", gap: 2, flexShrink: 0 }} aria-hidden>
                {theme.swatches.map((hex, i) => (
                  <span
                    key={i}
                    style={{ width: 9, height: 14, borderRadius: 2, background: hex }}
                  />
                ))}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 600 }}>{theme.name}</div>
                <div style={{ fontSize: 10, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {theme.description}
                </div>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
        <div style={{ color: "var(--text)", fontSize: 13 }}>Styles studio</div>
        <button
          type="button"
          onClick={() =>
            setEditing({
              id: "",
              name: "Custom style",
              description: "",
              category: "Custom",
              format: { barFill: "#22c55e", barCornerRadius: 3 },
            })
          }
          style={btn}
        >
          + New style
        </button>
      </div>
      <p style={{ color: "var(--text-dim)", lineHeight: 1.4, margin: "0 0 8px", fontSize: 11 }}>
        Create and manage reusable bar and row styles. Apply directly to selected items or turn any style into a conditional formatting rule.
      </p>

      {editing && (
        <div style={{ border: "1px solid var(--accent)", borderRadius: 4, padding: 8, marginBottom: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 6 }}>
            {editing.id ? "Edit custom style" : "New custom style"}
          </div>
          <div style={{ display: "flex", gap: 4, marginBottom: 5 }}>
            <input
              aria-label="Style name"
              placeholder="Style name"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              style={{ ...field, flex: 1 }}
            />
            <input
              aria-label="Style category"
              placeholder="Category"
              value={editing.category}
              onChange={(e) => setEditing({ ...editing, category: e.target.value })}
              style={{ ...field, width: 92 }}
            />
          </div>
          <input
            aria-label="Style description"
            placeholder="Optional description"
            value={editing.description}
            onChange={(e) => setEditing({ ...editing, description: e.target.value })}
            style={{ ...field, width: "100%", marginBottom: 6 }}
          />
          <FormatStyleEditor
            idPrefix="Style editor"
            value={editing.format}
            onChange={(format) => setEditing({ ...editing, format })}
          />
          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", marginTop: 8 }}>
            <button type="button" onClick={() => setEditing(null)} style={btn}>Cancel</button>
            <button
              type="button"
              onClick={() => {
                saveStyle({
                  id: editing.id || undefined,
                  name: editing.name,
                  description: editing.description,
                  category: editing.category,
                  format: editing.format,
                });
                setEditing(null);
              }}
              style={{ ...btn, borderColor: "var(--accent)", color: "var(--accent)" }}
            >
              Save style
            </button>
          </div>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {styles.map((style) => {
          const isCustom = customIds.has(style.id);
          const barBg =
            typeof style.format.barFill === "string"
              ? style.format.barFill
              : style.format.barFill && typeof style.format.barFill === "object" && "color" in style.format.barFill
                ? style.format.barFill.color
                : style.format.barFill && typeof style.format.barFill === "object" && "from" in style.format.barFill
                  ? style.format.barFill.from
                  : "var(--accent)";
          return (
            <div key={style.id} style={{ border: "1px solid var(--border)", borderRadius: 4, padding: "6px 7px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
                <span
                  aria-hidden
                  style={{
                    width: 24,
                    height: 10,
                    borderRadius: style.format.barCornerRadius ?? 2,
                    background: barBg,
                    border: `1px solid ${style.format.barStroke ?? "transparent"}`,
                    flex: "0 0 auto",
                  }}
                />
                <span style={{ fontWeight: style.format.bold ? 700 : 600, color: style.format.textColor ?? "var(--text)", flex: 1 }}>
                  {style.name}
                </span>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                  {isCustom ? style.category : "Built-in"}
                </span>
              </div>
              {style.description && (
                <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 5 }}>{style.description}</div>
              )}
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                <button
                  type="button"
                  disabled={targets.length === 0}
                  title={targets.length === 0 ? "Select one or more rows first" : `Apply “${style.name}” to selected row(s)`}
                  onClick={() => applyStyle(style)}
                  style={{ ...btn, fontSize: 10, opacity: targets.length === 0 ? 0.45 : 1 }}
                >
                  Apply
                </button>
                <button
                  type="button"
                  onClick={() => makeRuleFromStyle(style)}
                  style={{ ...btn, fontSize: 10 }}
                >
                  + Rule
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditing({
                      id: isCustom ? style.id : "",
                      name: isCustom ? style.name : `${style.name} (custom)`,
                      description: style.description,
                      category: isCustom ? style.category : "Custom",
                      format: cloneFormat(style.format),
                    })
                  }
                  style={{ ...btn, fontSize: 10 }}
                >
                  {isCustom ? "Edit" : "Duplicate"}
                </button>
                {isCustom && (
                  <button type="button" onClick={() => deleteStyle(style.id)} style={{ ...btn, fontSize: 10 }}>
                    Delete
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
