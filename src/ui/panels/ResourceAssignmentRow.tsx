/**
 * §7.1's resource pool and §7.3's assignments — the authoring surface.
 *
 * ⚠ The pool is WORKSPACE-level and the assignments are on the SHEET, and this
 * panel shows both because that is the one place the distinction is confusing:
 * deleting a resource does not delete the assignments that name it, and the
 * panel has to make that legible rather than merely true.
 *
 * ⚠⚠ **Laid out for a ~150px rail.** The handoff records three defects found by
 * driving §18.2.1's Profiles section, one of which was "the rows crushed in the
 * ~150px rail dock". Every control here stacks vertically for that reason; there
 * is no two-column form anywhere in this file.
 *
 * ⚠ §7.3 offers three ways to assign — "the grid cell, the detail panel, or drag
 * from a resource list onto Gantt bars". This builds the simplest honest one:
 * assign the selected row from the pool list. The drag and the cell editor are
 * not built, and the panel says which row it would act on rather than leaving
 * the button's target implicit.
 */

import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { rateNames, type Resource } from "../../model/resource";
import { UNIT_KINDS, type Assignment } from "../../model/assignment";
import { describeSubRange, parseSubRange, subRangeWarning } from "./subRange";
import type { RowId } from "../../model/ids";
import { specRef } from "../../specRef";

import { UNIT_KIND_LABEL, field, ghost } from "./resourcePanelStyles";

/**
 * One assignment on the selected row, with §7.3's date sub-range behind a
 * disclosure.
 *
 * ⚠ Collapsed by default, on `ResourceRow`'s precedent: most assignments run the
 * whole row, which is §7.3's own default, and expanding every one in a 220px
 * rail would bury the ✕ that is this list's main verb.
 *
 * ⚠⚠ The sub-range WARNS rather than refuses when it falls outside the row.
 * `spanOf` clamps and `rowCosts` charges nothing, so the data is handled
 * correctly — what was missing is the reader knowing. Refusing would make an
 * assignment un-authorable whenever the row happens to be scheduled elsewhere.
 */
export function AssignmentRow({
  assignment,
  resource,
  rowId,
  rowDates,
}: {
  assignment: Assignment;
  resource: Resource | null;
  rowId: RowId;
  rowDates: { start: string | null; finish: string | null };
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(assignment.from ?? "");
  const [to, setTo] = useState(assignment.to ?? "");
  const [error, setError] = useState<string | null>(null);
  const [units, setUnits] = useState(String(assignment.units));

  /**
   * ⚠ Refused rather than coerced, on `addRate`'s precedent: `Number("")` is 0,
   * and a 0% assignment is a real thing somebody might mean — a placeholder for
   * work not yet staffed — so an empty box must not silently become one.
   */
  const commitUnits = () => {
    const n = Number(units);
    if (!Number.isFinite(n) || n < 0 || units.trim() === "") {
      setUnits(String(assignment.units));
      return;
    }
    useSheetStore.getState().updateAssignment(rowId, assignment.id, { units: n });
  };

  // §7.1's named rates. `rateNames` is the resource's own vocabulary.
  const rateChoices = resource ? rateNames(resource) : [assignment.rateName];

  const warning = subRangeWarning(assignment, rowDates);

  const apply = () => {
    const parsed = parseSubRange({ from, to });
    if (!parsed.ok) {
      setError(parsed.reason);
      return;
    }
    setError(null);
    useSheetStore
      .getState()
      .setAssignmentRange(rowId, assignment.id, parsed.from, parsed.to);
  };

  return (
    <div style={{ marginBottom: 3 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
        {/* ⚠ An unresolved resource is NAMED as unknown, never blank and
            never dropped — the pool is workspace-level and this sheet may
            have come from somebody else's. */}
        <span style={{ color: resource ? "var(--text)" : "var(--danger)" }}>
          {resource?.name ?? "Unknown resource"}
        </span>
        <span style={{ color: "var(--text-dim)", fontSize: 10 }}>
          {assignment.units}
          {assignment.unitKind === "percent" ? "%" : assignment.unitKind === "hours" ? "h" : ""}
          {!assignment.driving && " · non-driving"}
        </span>
        <span style={{ flex: 1 }} />
        <button onClick={() => useSheetStore.getState().unassign(rowId, assignment.id)} style={ghost}>
          ✕
        </button>
      </div>

      <button onClick={() => setOpen(!open)} style={{ ...ghost, marginTop: 2 }}>
        {open ? "▾" : "▸"} {describeSubRange(assignment)}
      </button>

      {warning && (
        <div style={{ color: "var(--danger)", fontSize: 10, marginTop: 2, lineHeight: 1.5 }}>
          ⚠ {warning}
        </div>
      )}

      {open && (
        <div style={{ marginTop: 3, paddingLeft: 6 }}>
          {/* §7.3's units — "a percentage of capacity, a headcount, or a fixed
              hours figure", three genuinely different quantities. ⚠ Until this
              existed the panel could only ever create the DEFAULT: 100%,
              driving, at the "standard" rate. Two of §7.3's three unit kinds,
              every rate but one, and the non-driving flag were unauthorable —
              while this same list rendered a "· non-driving" badge for a state
              nothing could produce. */}
          <div style={{ display: "flex", gap: 4, marginBottom: 2 }}>
            <input
              value={units}
              onChange={(e) => setUnits(e.target.value)}
              onBlur={commitUnits}
              onKeyDown={(e) => e.key === "Enter" && commitUnits()}
              aria-label="Units"
              inputMode="decimal"
              style={{ ...field, flex: 1 }}
            />
            <select
              value={assignment.unitKind}
              onChange={(e) =>
                useSheetStore
                  .getState()
                  .updateAssignment(rowId, assignment.id, {
                    unitKind: e.target.value as Assignment["unitKind"],
                  })
              }
              aria-label="Unit kind"
              style={{ ...field, flex: 1 }}
            >
              {UNIT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {UNIT_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </div>

          {/* §7.1's named rates, resolved per date by `rateAt`. ⚠ Offered only
              when the resource HAS more than the default — a picker with one
              option is a control that cannot do anything. */}
          {rateChoices.length > 1 && (
            <select
              value={assignment.rateName}
              onChange={(e) =>
                useSheetStore
                  .getState()
                  .updateAssignment(rowId, assignment.id, { rateName: e.target.value })
              }
              aria-label="Rate"
              style={{ ...field, marginBottom: 2 }}
            >
              {rateChoices.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          )}

          <label
            style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer", marginBottom: 4 }}
          >
            <input
              type="checkbox"
              checked={assignment.driving}
              onChange={(e) =>
                useSheetStore
                  .getState()
                  .updateAssignment(rowId, assignment.id, { driving: e.target.checked })
              }
              aria-label="Drives duration"
            />
            <span style={{ color: "var(--text-dim)", fontSize: 10 }}>
              Drives duration — off for an inspector or supervision{specRef("§7.3")}
            </span>
          </label>

          <input
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            placeholder="From (YYYY-MM-DD, blank = row start)"
            aria-label="Sub-range from"
            style={field}
          />
          <input
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="To (YYYY-MM-DD, blank = row finish)"
            aria-label="Sub-range to"
            style={{ ...field, marginTop: 2 }}
          />
          <button onClick={apply} style={{ ...field, marginTop: 2, cursor: "pointer" }}>
            Set sub-range
          </button>
          {error && (
            <div style={{ color: "var(--danger)", fontSize: 10, marginTop: 3 }}>{error}</div>
          )}
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
            ⚠ Blank means the whole row, so the assignment follows the row when its dates
            move. Cost and workload count only the days the sub-range covers.
          </div>
        </div>
      )}
    </div>
  );
}
