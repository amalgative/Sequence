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

import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useRuleSetsStore } from "../../state/ruleSetsStore";
import {
  makeValueReader,
  matchCounts,
  ruleAppliesToView,
  shadowSources,
  isBarProperty,
  OVERRIDE,
  UNSCOPED,
  type FormatRule,
  type RowFormat,
} from "../../model/formatting";
import { Select } from "../../common/Select";
import { Toggle } from "../../common/Toggle";
import { flattenFill, isSolidFill, type BarFill, type GradientFill } from "../../model/barFill";
import { BAR_SHAPES, MILESTONE_SHAPES, type BarShape, type MilestoneShape } from "../../model/barShape";
import { specRef } from "../../specRef";

/**
 * The fill-kind vocabulary the PANEL offers.
 *
 * ⚠ Flatter than the model's: §12.7's "pattern" carries a `style`, and offering
 * "pattern" and then a second dropdown for crosshatch-or-dots is two decisions
 * where a person is making one. The two styles are listed directly.
 */
type FillKind = "solid" | "gradient" | "hatch" | "crosshatch" | "dots";

function fillKind(fill: BarFill | undefined): FillKind {
  if (!fill || isSolidFill(fill)) return "solid";
  if (fill.kind === "gradient") return "gradient";
  if (fill.kind === "hatch") return "hatch";
  return fill.style;
}

function isGradient(fill: BarFill | undefined): fill is GradientFill {
  return !!fill && !isSolidFill(fill) && fill.kind === "gradient";
}

/** The colour the single well edits, whatever kind is selected. */
function primaryFillColor(fill: BarFill | undefined): string {
  if (!fill) return "#c0392b";
  if (isSolidFill(fill)) return fill;
  return fill.kind === "gradient" ? fill.from : fill.color;
}

function withPrimaryColor(fill: BarFill | undefined, color: string): BarFill {
  if (!fill || isSolidFill(fill)) return color;
  return fill.kind === "gradient" ? { ...fill, from: color } : { ...fill, color };
}

/**
 * Switch kind, carrying the colour across.
 *
 * ⚠ Changing kind must not silently reset what the author already picked —
 * losing a chosen red because you tried "hatch" is the kind of thing that makes
 * people stop exploring a control.
 */
function fillOfKind(kind: FillKind, current: BarFill | undefined): BarFill {
  const color = primaryFillColor(current);
  switch (kind) {
    case "solid":
      return color;
    case "gradient":
      return { kind: "gradient", from: color, to: isGradient(current) ? current.to : flattenFill(color), angleDeg: 0 };
    case "hatch":
      return { kind: "hatch", color, angleDeg: 45, spacing: 4, weight: 1 };
    default:
      return { kind: "pattern", style: kind, color, spacing: 5, weight: 1 };
  }
}


const OPS = [
  { value: "equals", label: "is" },
  { value: "notEquals", label: "is not" },
  { value: "contains", label: "contains" },
  { value: "notContains", label: "does not contain" },
  { value: "greaterThan", label: ">" },
  { value: "lessThan", label: "<" },
  { value: "isEmpty", label: "is empty" },
  { value: "isNotEmpty", label: "is not empty" },
] as const;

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
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const activeViewId = useSheetStore((s) => s.view.activeViewId);
  const addRule = useSheetStore((s) => s.addRule);
  const updateRule = useSheetStore((s) => s.updateRule);
  const moveRule = useSheetStore((s) => s.moveRule);
  const deleteRule = useSheetStore((s) => s.deleteRule);
  const duplicateRule = useSheetStore((s) => s.duplicateRule);

  const read = makeValueReader(sheet.columns, sheet.rows, derived);
  const rowIds = sheet.rows.map((r) => r.id);
  const counts = matchCounts(sheet.formatRules, rowIds, read);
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

  return (
    <div style={{ padding: "10px 12px", overflow: "auto", height: "100%", fontSize: 12 }}>
      <div style={{ color: "var(--text)", fontSize: 13, marginBottom: 2 }}>
        Conditional formatting
      </div>
      <p style={{ color: "var(--text-dim)", lineHeight: 1.45, margin: "0 0 10px" }}>
        Evaluated top to bottom. The first rule to match wins <em>per property</em>,
        so a rule that only sets a bar colour does not block a later one that only
        sets a background.
      </p>

      {sheet.formatRules.length === 0 && (
        <p style={{ color: "var(--text-dim)", lineHeight: 1.45 }}>
          No rules yet. A rule with no conditions matches every row, which is how
          you paint the whole sheet.
        </p>
      )}

      {sheet.formatRules.map((rule, i) => {
        const count = counts.get(rule.id) ?? 0;
        return (
          <div
            key={rule.id}
            style={{
              border: "1px solid var(--border)",
              borderRadius: 4,
              padding: "6px 7px",
              marginBottom: 6,
              opacity: rule.enabled ? 1 : 0.55,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 5 }}>
              <input
                aria-label={`Rule ${i + 1} name`}
                value={rule.name}
                onChange={(e) => updateRule(rule.id, { name: e.target.value })}
                style={{ ...field, flex: 1 }}
              />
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
              {/*
                §3.8's duplicate, which had a store method and a conductor action
                and no button — reachable by name but not by hand.

                ⚠ The title states BOTH surprises up front. The copy lands
                directly below its original and arrives DISABLED, and neither is
                a detail: a copy appended to the bottom would be shadowed by the
                rule it came from, and two identical ENABLED rules change nothing
                about the sheet. Without the title, clicking this produces a
                greyed-out rule that appears to have done nothing — which is
                exactly the reading the behaviour is designed to avoid.
              */}
              <button
                aria-label={`Duplicate rule ${i + 1}`}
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

            {/*
              condition

              ⚠ `flexWrap` so a long column name pushes the value box onto its
              own line instead of overflowing the drawer. The two selects size to
              their content, and "Substructure complete" is wider than the whole
              row at the 220px minimum width.
            */}
            {/*
              ⚠ **No conditions means EVERY row**, and that is said rather than
              drawn as an empty-looking filter. The panel used to render a
              condition row whether or not one existed, so a brand-new rule —
              which matches everything — looked like it was filtered to "Task
              name is (blank)". Two different states cannot share one appearance
              when one of them paints the whole sheet.
            */}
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
                {/* The combinator sits BETWEEN conditions, where the word is
                    read, rather than once at the top where it describes a list
                    the eye has not reached yet. */}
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
                {cond.op !== "isEmpty" && cond.op !== "isNotEmpty" && (
                  <input
                    aria-label={`Rule ${i + 1} condition ${ci + 1} value`}
                    value={String(cond.value ?? "")}
                    placeholder="value"
                    onChange={(e) => setCondition(rule, ci, { value: e.target.value })}
                    /**
                     * ⚠ Grows with the row rather than sitting at a fixed 74px.
                     * It was the one field holding free text a person types — a
                     * task name, a status, a date — in a box narrower than most
                     * of them, and now that the drawer is draggable a fixed
                     * width meant widening the panel bought this field nothing.
                     *
                     * `1 1 70px` with a 56px floor: it takes whatever the
                     * selects leave and wraps to a full-width line of its own
                     * when the column name is long.
                     *
                     * ⚠ The basis came DOWN from 90 when the remove button
                     * arrived. Measured at the 320px default: the second
                     * condition row carries a combinator too, and the input grew
                     * to 105 of a 280px row, pushing a 21px button onto a line
                     * by itself — where it reads as a stray control rather than
                     * as that row's. Free space belongs to the input only up to
                     * the point it orphans its own row.
                     */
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

            <button
              aria-label={`Rule ${i + 1} add condition`}
              title={`Combine conditions with and / or${specRef("§3.5")}`}
              onClick={() => addCondition(rule)}
              style={{ ...btn, marginBottom: 5 }}
            >
              + condition
            </button>

            {/* format */}
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <label style={{ display: "flex", gap: 3, alignItems: "center", color: "var(--text-dim)" }}>
                Row
                <input
                  aria-label={`Rule ${i + 1} background`}
                  type="color"
                  value={rule.format.background ?? "#f5b301"}
                  onChange={(e) => updateRule(rule.id, { format: { ...rule.format, background: e.target.value } })}
                  style={{ ...field, width: 32, padding: 1 }}
                />
              </label>
              {/*
                §12.7's "solid, gradient, hatch, pattern, or none". The colour
                well always edits the PRIMARY colour of whichever kind is
                selected, so switching kind never loses the colour already
                chosen.
              */}
              <label style={{ display: "flex", gap: 3, alignItems: "center", color: "var(--text-dim)" }}>
                Bar
                <input
                  aria-label={`Rule ${i + 1} bar fill`}
                  type="color"
                  value={primaryFillColor(rule.format.barFill)}
                  onChange={(e) =>
                    updateRule(rule.id, {
                      format: { ...rule.format, barFill: withPrimaryColor(rule.format.barFill, e.target.value) },
                    })
                  }
                  style={{ ...field, width: 32, padding: 1 }}
                />
                <Select
                  ariaLabel={`Rule ${i + 1} fill style`}
                  value={fillKind(rule.format.barFill)}
                  onChange={(v) =>
                    updateRule(rule.id, {
                      format: { ...rule.format, barFill: fillOfKind(v as FillKind, rule.format.barFill) },
                    })
                  }
                  options={[
                    { value: "solid", label: "Solid" },
                    { value: "gradient", label: "Gradient" },
                    { value: "hatch", label: "Hatch" },
                    { value: "crosshatch", label: "Cross-hatch" },
                    { value: "dots", label: "Dots" },
                  ]}
                />
              </label>
              {isGradient(rule.format.barFill) && (
                <label style={{ display: "flex", gap: 3, alignItems: "center", color: "var(--text-dim)" }}>
                  to
                  <input
                    aria-label={`Rule ${i + 1} gradient end colour`}
                    type="color"
                    value={rule.format.barFill.to}
                    onChange={(e) =>
                      updateRule(rule.id, {
                        format: {
                          ...rule.format,
                          barFill: { ...(rule.format.barFill as GradientFill), to: e.target.value },
                        },
                      })
                    }
                    style={{ ...field, width: 32, padding: 1 }}
                  />
                </label>
              )}
              <button
                aria-label={`Rule ${i + 1} bold`}
                title="Bold the matching cells"
                onClick={() => updateRule(rule.id, { format: { ...rule.format, bold: !rule.format.bold } })}
                style={{ ...btn, fontWeight: rule.format.bold ? 700 : 400 }}
              >
                B
              </button>
              {/*
                ⚠ The label goes THROUGH `Toggle`, not in a wrapper around it.
                `Toggle` renders a `<button>`, and a button inside a `<label>`
                takes no accessible name from it — this switch announced as
                "switch" and nothing else. It also had no visible text at all, so
                the one control that decides whether the rule does anything was
                the only one you had to guess at.

                ⚠ `inline` because `.ui-toggle` is `width: 100%` (see the
                component). Without it the switch ate the rest of the row and
                wrapped itself onto a line of its own, which is exactly what made
                it look like an unrelated stray control.
              */}
              <Toggle
                inline
                label={rule.enabled ? "Enabled" : "Disabled"}
                title={`Disabling keeps the rule, its conditions and its match count, and applies nothing. Deleting is for a rule that is wrong.${specRef("§3.8")}`}
                checked={rule.enabled}
                onChange={(v) => updateRule(rule.id, { enabled: v })}
              />
            </div>

            {/*
              §3.5's remaining bar properties — §6.2's "data-driven bar height"
              among them.

              ⚠ `barHeight`, `barLabel` and `barDash` were all declared in
              `RowFormatSchema` and authored by nothing. `barDash` was at least
              drawn by the Gantt; the other two were read by nobody at either
              end. A format a rule can hold and no one can set or see is a
              promise the panel makes and the product does not keep.
            */}
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <label style={{ display: "flex", gap: 3, alignItems: "center", color: "var(--text-dim)" }}>
                Height
                <input
                  aria-label={`Rule ${i + 1} bar height`}
                  type="number"
                  min={0.1}
                  step={0.1}
                  placeholder="auto"
                  value={rule.format.barHeight ?? ""}
                  onChange={(e) =>
                    updateRule(rule.id, {
                      format: {
                        ...rule.format,
                        // ⚠ A FRACTION of the row, not pixels — so it means the
                        // same on a 16px screen row and on an A3 at 150dpi.
                        // Above 1 is allowed and grows the row to fit.
                        //
                        // Empty clears the property rather than storing 0:
                        // per-PROPERTY resolution (§3.5) means an absent height
                        // lets a later rule set one, while a stored 0 would win
                        // and collapse the bar.
                        barHeight: e.target.value === "" ? undefined : Number(e.target.value),
                      },
                    })
                  }
                  style={{ ...field, width: 56 }}
                />
              </label>
              {/* Same reasoning as the enabled switch: the text was in a
                  wrapping `<label>`, which gives a `<button>` no accessible name
                  — it read as "Dashed" on screen and as an anonymous switch to
                  anything not looking at the screen. */}
              <Toggle
                inline
                label="Dashed bar"
                title="Draw the bar's outline as a dashed line"
                checked={Boolean(rule.format.barDash?.length)}
                onChange={(v) =>
                  updateRule(rule.id, {
                    format: { ...rule.format, barDash: v ? [5, 3] : undefined },
                  })
                }
              />
              {/*
                §12.7's bar SHAPE and endpoint, per rule — the two properties a
                phase ribbon needs and the ones §3.5 could not reach until now.
                "Default" leaves the template's choice alone rather than forcing
                every rule to restate it.
              */}
              <label style={{ display: "flex", gap: 3, alignItems: "center", color: "var(--text-dim)" }}>
                Shape
                <Select
                  ariaLabel={`Rule ${i + 1} bar shape`}
                  value={rule.format.barShape ?? ""}
                  onChange={(v) =>
                    updateRule(rule.id, {
                      format: { ...rule.format, barShape: v === "" ? undefined : (v as BarShape) },
                    })
                  }
                  options={[
                    { value: "", label: "Default" },
                    ...BAR_SHAPES.map((sh) => ({ value: sh, label: sh[0].toUpperCase() + sh.slice(1) })),
                  ]}
                />
              </label>
              <label style={{ display: "flex", gap: 3, alignItems: "center", color: "var(--text-dim)" }}>
                Ends
                <Select
                  ariaLabel={`Rule ${i + 1} milestone shape`}
                  value={rule.format.barMilestoneShape ?? ""}
                  onChange={(v) =>
                    updateRule(rule.id, {
                      format: {
                        ...rule.format,
                        barMilestoneShape: v === "" ? undefined : (v as MilestoneShape),
                      },
                    })
                  }
                  options={[
                    { value: "", label: "Default" },
                    ...MILESTONE_SHAPES.map((sh) => ({ value: sh, label: sh[0].toUpperCase() + sh.slice(1) })),
                  ]}
                />
              </label>
              <label style={{ display: "flex", gap: 3, alignItems: "center", color: "var(--text-dim)", flex: 1, minWidth: 120 }}>
                Label
                <input
                  aria-label={`Rule ${i + 1} bar label`}
                  placeholder="task name"
                  value={rule.format.barLabel ?? ""}
                  onChange={(e) =>
                    updateRule(rule.id, {
                      format: {
                        ...rule.format,
                        // ⚠ Empty means ABSENT, which falls back to the task
                        // name. A rule that wants no label at all sets a single
                        // space — an empty string here would be indistinguishable
                        // from "I did not set this".
                        barLabel: e.target.value === "" ? undefined : e.target.value,
                      },
                    })
                  }
                  style={{ ...field, flex: 1, minWidth: 0 }}
                />
              </label>
            </div>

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
            {[...(shadow.get(rule.id) ?? [])].map(([prop, winner]) => (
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
          </div>
        );
      })}

      <button onClick={() => addRule()} style={{ ...btn, width: "100%", padding: "3px 8px" }}>
        Add a rule
      </button>

      <StandardsSection />
    </div>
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
