import { activeBaseline } from "../../model/baseline";
import { useState } from "react";

import { AssignmentSchema, assignmentFromCellText } from "../../model/assignment";
import { newId } from "../../model/ids";
import type { Sheet } from "../../model/sheet";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import {
  EAC_FORMULA_LABELS,
  EAC_FORMULA_NAMES,
  earnedValueFor,
} from "../../engine/earnedValue";
import { EAC_FORMULAS } from "../../model/costSettings";
import { Select } from "../../common/Select";
import { makeValueReader, rowProvenance, OVERRIDE } from "../../model/formatting";
import { SpecRef, specRef } from "../specRef";

import { label, sectionTitle } from "./rowDetailStyles";

/**
 * How a format property is named to a person — §3.8's "which properties it
 * sets", in the words that are on the controls rather than the schema's keys.
 *
 * ⚠ Duplicated from `RulesPanel`, deliberately and for now. Moving it to
 * `model/` would be the fourth time a constant has had to go down a layer in
 * this product, and that is the right end state — but the two lists are read in
 * different sentences ("row colour" beside a swatch here, "row colour" as a
 * struck-through chip there) and one of them will want to diverge before they
 * want to merge. Merge them the moment a THIRD reader appears.
 */
const PROPERTY_LABELS: Record<string, string> = {
  background: "Row colour",
  textColor: "Text colour",
  bold: "Bold",
  italic: "Italic",
  barFill: "Bar fill",
  barStroke: "Bar stroke",
  barStrokeWidth: "Stroke width",
  barDash: "Dashed",
  barHeight: "Bar height",
  barOpacity: "Bar opacity",
  barLabel: "Bar label",
  barShape: "Bar shape",
  barMilestoneShape: "Bar ends",
  barCornerRadius: "Corner radius",
  barProgressColor: "Progress colour",
  barLabelColor: "Label colour",
  barShadow: "Bar shadow",
  barStartCap: "Start cap",
  barEndCap: "End cap",
};

/** A colour value gets a swatch; everything else says what it is. */
function describeValue(value: unknown): { text: string; swatch?: string } {
  if (typeof value === "string" && /^#[0-9a-f]{3,8}$/i.test(value)) return { text: value, swatch: value };
  if (typeof value === "boolean") return { text: value ? "yes" : "no" };
  if (Array.isArray(value)) return { text: value.join(", ") };
  if (value && typeof value === "object") {
    // §12.7's gradient / hatch / pattern fills are objects; name the kind rather
    // than printing JSON at someone.
    const kind = (value as { kind?: string }).kind;
    return { text: kind ?? "custom", swatch: (value as { from?: string; color?: string }).from ?? (value as { color?: string }).color };
  }
  return { text: String(value) };
}

/**
 * §3.8's per-row answer — "why is this row amber".
 *
 * "**Which rule won**, per property, for any row — the same question §4.9
 * answers for dates. 'Why is this row amber' must have an answer that names a
 * rule."
 *
 * ⚠ Sits beside §4.9's section rather than in the Rules panel, because it is a
 * question about a ROW. The Rules panel answers the other direction — "what of
 * this rule never lands" — and the two are genuinely different questions that
 * the spec asks in the same sentence.
 *
 * ⚠ The explanation is computed in `model/formatting.ts`, never here, on §4.9's
 * precedent (invariant 3): an explanation assembled by a panel is one the other
 * renderer, the export and every agent surface cannot ask for.
 */
export function RowFormatProvenance() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const activeViewId = useSheetStore((s) => s.view.activeViewId);
  if (!selection.rowId) return null;

  const primaryBaseline = activeBaseline(sheet);
  const read = makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline);
  const entries = rowProvenance(
    sheet.formatRules,
    selection.rowId,
    read,
    sheet.columns.map((c) => c.id),
    sheet.barOverrides[selection.rowId],
    activeViewId,
  );

  const ruleName = (id: string) =>
    sheet.formatRules.find((r) => r.id === id)?.name || "an unnamed rule";
  const columnName = (id: string) => sheet.columns.find((c) => c.id === id)?.name ?? id;
  const allColumns = sheet.columns.length;

  return (
    <div>
      <div style={sectionTitle}>Why does this row look like this?<SpecRef style="dot">§3.8</SpecRef></div>
      {entries.length === 0 ? (
        // ⚠ Said, not omitted. A missing section reads as a panel that failed to
        // load; "no rule formats this row" is a real and useful answer, and it is
        // the answer for most rows on most sheets.
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
          No formatting rule matches this row — it draws with the sheet defaults.
        </div>
      ) : (
        entries.map((e) => {
          const v = describeValue(e.value);
          return (
            <div
              key={`${e.property}-${e.source}-${e.columns?.join() ?? "row"}`}
              style={{ display: "flex", gap: 10, padding: "3px 0", fontSize: 12 }}
            >
              <div style={label}>
                {PROPERTY_LABELS[e.property] ?? e.property}
                {/* Only worth saying when the answer does NOT cover the whole
                    row — otherwise every line carries a redundant clause. */}
                {e.columns && e.columns.length < allColumns && (
                  <span style={{ opacity: 0.7 }}>
                    {` · ${e.columns.length === 1 ? columnName(e.columns[0]) : `${e.columns.length} columns`}`}
                  </span>
                )}
              </div>
              <div style={{ color: "var(--text)", display: "flex", alignItems: "center", gap: 6 }}>
                {v.swatch && (
                  <span
                    aria-hidden="true"
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 2,
                      background: v.swatch,
                      border: "1px solid var(--border)",
                      flex: "0 0 auto",
                    }}
                  />
                )}
                <span>{v.text}</span>
                <span style={{ color: "var(--text-dim)" }}>
                  {e.source === OVERRIDE
                    ? `— hand-painted on this bar${specRef("§6.2")}`
                    : `— ${ruleName(e.source)}`}
                </span>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

/**
 * §8.5's earned value for the selected row.
 *
 * ⚠⚠ **The EAC line always carries its formula's name.** §8.5: "An unlabelled
 * EAC is a number three people will compute three ways" — and on one worked row
 * the three formulas sit £855 apart, so this is a correctness requirement rather
 * than a presentational nicety.
 *
 * ⚠ Every metric that could not be computed shows why, from `missing`. Eleven
 * numbers over four optional inputs gives a great many ways to render a plausible
 * zero, and a blank EV panel that does not say "no data date" reads as a broken
 * feature.
 */
export function RowEarnedValue() {
  const sheet = useSheetStore((s) => s.sheet);
  const selection = useSheetStore((s) => s.selection);
  /**
   * ⚠⚠ **On the SHEET — the owner answered this on 2026-08-13.**
   *
   * This was `useState` deliberately while the question was open, because
   * adding a field to make a control persist would have answered it by
   * accident. It is answered now: the formula is a forecasting ASSUMPTION about
   * the programme, so it travels with the file and every reader of that file
   * sees the same EAC. `model/costSettings.ts` carries the full reasoning, and
   * §6.2's `pxPerDay` is still parked for exactly the reason this one no longer
   * is — nobody has decided it.
   *
   * ⚠ The control is unchanged. What moved is what REMEMBERS the choice.
   */
  const formula = sheet.cost.eacFormula;
  const setFormula = useSheetStore((s) => s.setEacFormula);
  if (!selection.rowId) return null;

  const ev = earnedValueFor(sheet, String(selection.rowId), formula);
  const money = (v: number | null) =>
    v === null ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: 0 });
  // ⚠ Two decimals on the indices: 0.98 and 1.02 are different answers and a
  // rounded "1" hides both.
  const index = (v: number | null) => (v === null ? "—" : v.toFixed(2));

  // `value` is a node, not a string, so §8.5's picker sits on the same grid as
  // the figures it governs rather than in a block of its own above them.
  const Row = ({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) => (
    <div style={{ display: "flex", gap: 8, padding: "2px 0", fontSize: 12 }}>
      <div style={{ width: 130, flex: "0 0 auto", color: "var(--text-dim)" }}>{label}</div>
      <div style={{ color: "var(--text)" }}>
        {value}
        {hint && <span style={{ color: "var(--text-dim)", fontSize: 10 }}> · {hint}</span>}
      </div>
    </div>
  );

  return (
    <>
      <div style={sectionTitle}>Earned value<SpecRef style="dot">§8.5</SpecRef></div>
      <div style={{ padding: "0 10px 8px" }}>
        <Row label="Budget (BAC)" value={money(ev.bac)} />
        <Row label="Planned (PV)" value={money(ev.pv)} />
        <Row label="Earned (EV)" value={money(ev.ev)} />
        <Row label="Actual (AC)" value={money(ev.ac)} />
        <Row label="Cost var. (CV)" value={money(ev.cv)} hint="negative is over" />
        <Row label="Sched. var. (SV)" value={money(ev.sv)} hint="negative is behind" />
        <Row label="CPI" value={index(ev.cpi)} />
        <Row label="SPI" value={index(ev.spi)} />
        {/*
          ⚠ The picker sits directly ABOVE the figure, not beside it: EAC, ETC
          and VAC all move together when it changes (`etc = eac − ac`,
          `vac = bac − eac`), so it governs the three rows that follow rather
          than the one it touches.
        */}
        <Row
          label="EAC formula"
          value={
            <Select
              value={formula}
              options={EAC_FORMULAS.map((f) => ({ value: f, label: EAC_FORMULA_NAMES[f] }))}
              onChange={setFormula}
              ariaLabel="EAC formula"
            />
          }
        />
        {/* ⚠⚠ The formula, on the same line as the number it produced. */}
        <Row label="Forecast (EAC)" value={money(ev.eac)} hint={EAC_FORMULA_LABELS[ev.formula]} />
        <Row label="To complete (ETC)" value={money(ev.etc)} />
        <Row label="Var. at compl. (VAC)" value={money(ev.vac)} />
        <Row label="TCPI" value={index(ev.tcpi)} />

        {ev.missing.length > 0 && (
          <div style={{ marginTop: 6, fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
            {ev.missing.map((m) => (
              <div key={m}>⚠ {m}</div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/** True for §7.3's Resources column — the one field §3.7's read-only rule exempts. */
export function isAssignmentColumn(sheet: Sheet, columnId: string): boolean {
  return sheet.columns.some((c) => String(c.id) === columnId && c.type === "resourceAssignment");
}

/**
 * §7.3's add-a-resource control, in the detail panel.
 *
 * ⚠ The SAME decision the grid cell uses — `assignmentFromCellText` in
 * `model/assignment.ts`. Two surfaces, one rule: a name that is refused in the
 * grid must be refused here with the same words, or §7.3's three surfaces become
 * three behaviours.
 *
 * ⚠ Add-only, like the grid cell and the Gantt drop. Units, rates, sub-ranges
 * and removal live in the Resources panel, which has a real control for each.
 */
export function AssignFromPanel({ rowId }: { rowId: string }) {
  const sheet = useSheetStore((s) => s.sheet);
  const assign = useSheetStore((s) => s.assign);
  const pool = useResourcePoolStore((s) => s.pool);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const commit = () => {
    const outcome = assignmentFromCellText(draft, {
      resourcingEnabled: sheet.resourcingEnabled,
      pool,
    });
    if (outcome.kind === "error") return setError(outcome.message);
    setError(null);
    if (outcome.kind === "assign") {
      assign(rowId as never, AssignmentSchema.parse({ id: newId("assignment"), resourceId: outcome.resourceId }));
      setDraft("");
    }
  };

  return (
    <div style={{ flex: "0 0 auto" }}>
      <input
        list="rdp-pool"
        value={draft}
        placeholder="add…"
        aria-label="Assign a resource to this row"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        onBlur={() => draft.trim() && commit()}
        style={{ width: 120, font: "inherit", fontSize: 11 }}
      />
      <datalist id="rdp-pool">
        {pool.map((r) => (
          <option key={r.id} value={r.name} />
        ))}
      </datalist>
      {/* ⚠ Refused OUT LOUD, in the panel, rather than dropped: §7.2's toggle
          ships off and §7.1's pool ships empty, so both refusals are the normal
          first encounter rather than an edge case. */}
      {error && <div style={{ color: "var(--danger)", fontSize: 10, maxWidth: 220 }}>{error}</div>}
    </div>
  );
}
