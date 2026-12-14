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

import { useMemo, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { COMMON_CURRENCIES, currencySymbol } from "../../model/costSettings";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import {
  rateNames,
  RateSchema,
  RESOURCE_KINDS,
  type Rate,
  type Resource,
  type ResourceKind,
} from "../../model/resource";
import {
  availabilityOf,
  describeCapacity,
  isConversionOnly,
  parseCapacityDraft,
} from "./capacityStep";
import {
  AssignmentSchema,
  resolveAssignments,
  UNIT_KINDS,
  type Assignment,
  RESOURCE_DRAG_TYPE,
} from "../../model/assignment";
import { describeSubRange, parseSubRange, subRangeWarning } from "./subRange";
import { newId } from "../../model/ids";
import type { RowId } from "../../model/ids";
import { overAllocations, scheduleLoad, type DayLoad } from "../../engine/allocation";
import { loadBlocker } from "../../engine/resourceLoad";
import { useResourceLoadStore } from "../../state/resourceLoadStore";
import type { LevellingMove } from "../../engine/levelling";
import { conductor } from "../../conductor/conductor";
import { hasTauri } from "../../ipc/commands";
import { confirmApply } from "../webApply";
import { ProposalReview, type ProposalItem } from "./ProposalReview";
import { specRef } from "../../specRef";

/** §7.3's three unit kinds, in the spec's own words. */
const UNIT_KIND_LABEL: Record<Assignment["unitKind"], string> = {
  percent: "% of capacity",
  headcount: "headcount",
  hours: "hours (total)",
};

const KIND_LABEL: Record<ResourceKind, string> = {
  person: "Person",
  crew: "Crew",
  equipment: "Equipment",
  material: "Material",
};

export function ResourcesPanel() {
  const pool = useResourcePoolStore((s) => s.pool);
  const sheet = useSheetStore((s) => s.sheet);
  const selection = useSheetStore((s) => s.selection);
  const derived = useSheetStore((s) => s.derived);

  const [kind, setKind] = useState<ResourceKind>("person");
  const [name, setName] = useState("");

  const selectedRowId = selection.rowId;
  const selectedRow = sheet.rows.find((r) => r.id === selectedRowId);
  const rowNumber = selectedRow ? sheet.rows.indexOf(selectedRow) + 1 : null;
  const rowName = selectedRow
    ? String(selectedRow.cells[sheet.columns[0]?.id ?? ""] ?? "") || `Row ${rowNumber}`
    : null;

  const assigned = selectedRowId
    ? resolveAssignments(sheet.assignments, String(selectedRowId), pool)
    : [];

  /**
   * ⚠⚠ **Found by driving, and it reads as a broken feature.** Assigning the
   * first row of the demo programme — a summary — left DCMA 10 at 100% failed
   * with nothing said, because `eligible()` drops summaries from every check
   * (their dates and float are their children's, §4.8). The assignment was
   * stored correctly and the check was right; the two together looked like a bug.
   *
   * ⚠ Not REFUSED, because §7 nowhere forbids resourcing a summary and inventing
   * that rule here would answer a question the spec left open. Stated instead —
   * the habit the notifications panel follows about its email channel.
   */
  const isSummary = selectedRowId
    ? derived?.tasks.get(String(selectedRowId))?.role === "summary"
    : false;

  const add = () => {
    useResourcePoolStore.getState().add(kind, name);
    setName("");
  };

  return (
    <div style={{ overflow: "auto", height: "100%", fontSize: 12 }}>
      {/* §7.2 — the per-project toggle. Stated at the top because every number
          below it means something different depending on this one switch. */}
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={sheet.resourcingEnabled}
            onChange={(e) => useSheetStore.getState().setResourcingEnabled(e.target.checked)}
          />
          <span style={{ color: "var(--text)" }}>Resourcing on this project</span>
        </label>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4 }}>
          {sheet.resourcingEnabled
            ? "The quality check grades unresourced rows (DCMA 10)."
            : /* ⚠ Says what turning it ON would do, not merely that it is off —
                 a checkbox whose consequence is invisible gets left alone. */
              "Off, so DCMA 10 reports “could not run” rather than failing every row. Assignments are kept either way."}
        </div>
      </div>

      {/* §8.1 — the per-project COSTING toggle, beside §7.2's rather than in the
          Cost panel, because `CostPanel` has always told the reader costing is
          "switched on in the Resources panel". ⚠ That sentence was pointing at a
          control that did not exist: `costingEnabled` was read in ten places and
          written nowhere, so every §8 figure was gated off behind a switch no
          programme could flip. */}
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={sheet.costingEnabled}
            onChange={(e) => useSheetStore.getState().setCostingEnabled(e.target.checked)}
          />
          <span style={{ color: "var(--text)" }}>Costing on this project</span>
        </label>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4 }}>
          {sheet.costingEnabled
            ? /* ⚠ §4.8's weighting is named here because it changes what an
                 EXISTING column means, silently, on every summary row. */
              `Costs total, earned value computes, and summary % Complete weights by budget cost where every child is priced${specRef("§4.8")}.`
            : /* ⚠ Says what turning it ON would do — the same rule §7.2's note
                 follows, and the reason neither says merely "off". */
              "Off, so costs do not total and earned value reports that costing is not enabled. Amounts, rates and cost codes are kept either way."}
        </div>
        {/* ⚠ Independent of resourcing on purpose: §8.2's first clause is that "a
            project may cost-load rows with fixed amounts and no resources". */}
      </div>

      {/* The pool. */}
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          POOL · SHARED ACROSS THE WORKSPACE
        </div>
        <select aria-label="Kind of resource"
          value={kind}
          onChange={(e) => setKind(e.target.value as ResourceKind)}
          style={{ ...field, marginBottom: 4 }}
        >
          {RESOURCE_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <input
          value={name}
          placeholder="Name…"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
          style={{ ...field, marginBottom: 4 }}
        />
        <button onClick={add} style={{ ...field, cursor: "pointer" }}>
          Add resource
        </button>
      </div>

      {pool.length === 0 ? (
        <Note>
          No resources yet. Nothing is shipped seeded — there is no house crew we could
          guess at{specRef("§7.1")}.
        </Note>
      ) : (
        pool.map((r) => (
          <ResourceRow
            key={r.id}
            resource={r}
            canAssign={sheet.resourcingEnabled && selectedRowId !== null}
            rowNumber={rowNumber}
            onAssign={() =>
              useSheetStore.getState().assign(
                selectedRowId as RowId,
                AssignmentSchema.parse({ id: newId("assignment"), resourceId: r.id }),
              )
            }
          />
        ))
      )}

      {/* What is on the selected row. */}
      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          {rowName ? `ON “${rowName}”` : "NO ROW SELECTED"}
        </div>
        {isSummary && sheet.resourcingEnabled && (
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6, lineHeight: 1.5 }}>
            ⚠ This is a summary row. You can assign it, but the quality check excludes
            summaries from every check — DCMA 10 will not count it.
          </div>
        )}
        {!sheet.resourcingEnabled ? (
          <Note>Turn resourcing on to assign.</Note>
        ) : assigned.length === 0 ? (
          <Note>Nothing assigned to this row.</Note>
        ) : (
          assigned.map(({ assignment, resource }) => (
            <AssignmentRow
              key={assignment.id}
              assignment={assignment}
              resource={resource}
              rowId={selectedRowId as RowId}
              rowDates={{
                start: derived?.tasks.get(String(selectedRowId))?.start ?? null,
                finish: derived?.tasks.get(String(selectedRowId))?.finish ?? null,
              }}
            />
          ))
        )}
      </div>

      <LoadChartEntry />

      <Conflicts />

      {/* ⚠ Stated rather than left to be discovered. A panel that shows a pool
          and no rates looks finished; naming what is missing is the rule the
          notifications panel follows about its email channel. */}
      <Note>
        Rates and capacity profiles{specRef("§7.1")}, date sub-ranges{specRef("§7.3")} and
        the duration triangle{specRef("§7.4")} all have editors now — set a row’s Duration
        type to Fixed Work and assigning re-plans it. Load over time{specRef("§7.5")} is charted
        for this schedule under the Gantt and as a dashboard widget; load across every project
        sharing a person, and My Work{specRef("§7.7")}, need projects to be connected, which is
        not built yet.
      </Note>
    </div>
  );
}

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
function AssignmentRow({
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

/**
 * One resource in the pool, with §7.1's rates behind a disclosure.
 *
 * ⚠ Collapsed by default. Rates are the part of §7.1 with the most fields and the
 * fewest users — most first programmes carry none — and expanding every resource
 * in a 220px rail would bury the assign button that is the panel's main verb.
 */
function ResourceRow({
  resource,
  canAssign,
  rowNumber,
  onAssign,
}: {
  resource: Resource;
  canAssign: boolean;
  rowNumber: number | null;
  onAssign: () => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  /**
   * ⚠ Writes the WHOLE resource back, spreading the current one — which is what
   * every other editor in this panel does, and why these four fields survived
   * untouched for so long while never being set.
   */
  const setDetail = (patch: Partial<Resource>) =>
    useResourcePoolStore.getState().update({ ...resource, ...patch });

  const baseCurrency = useSheetStore((s) => s.sheet.cost?.baseCurrency ?? "USD");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("standard");
  const [amount, setAmount] = useState("");
  const [from, setFrom] = useState("");
  const [rateUnit, setRateUnit] = useState<Rate["unit"]>("day");
  const [rateCurrency, setRateCurrency] = useState("");

  const [capOpen, setCapOpen] = useState(false);
  const [percent, setPercent] = useState("");
  const [count, setCount] = useState("");
  const [hours, setHours] = useState("");
  const [capFrom, setCapFrom] = useState("");
  const [capError, setCapError] = useState<string | null>(null);

  const addRate = () => {
    const value = Number(amount);
    // ⚠ Refused rather than coerced. `Number("")` is 0, and a rate of zero is a
    // real thing somebody might mean — so an empty box must not silently become
    // free labour.
    if (!Number.isFinite(value) || amount.trim() === "") return;
    useResourcePoolStore.getState().update({
      ...resource,
      rates: [
        ...resource.rates,
        RateSchema.parse({
          id: newId("rate"),
          name: name.trim() || "standard",
          amount: value,
          /**
           * ⚠⚠ This was hardcoded, so an HOURLY rate was unauthorable — while
           * `assignmentCost` carries two live code paths for one (`rate.unit
           * === "hour"`, both direct and converted through `hoursPerDay`).
           * §7.1's "standard, overtime, weekend" says nothing about all rates
           * being daily.
           *
           * ⚠ A MATERIAL stays fixed at `unit`: §7.1 makes it consumable, so its
           * price is per unit of measure and an hourly bag of cement is not a
           * thing. The picker is not offered for one.
           */
          unit: resource.kind === "material" ? "unit" : rateUnit,
          ...(rateCurrency ? { currency: rateCurrency } : {}),
          // ⚠ Empty means "from the beginning", which is `null` and NOT today's
          // date. Stamping now would make every rate look like a change made
          // today and would break §7.1's non-retroactive rule from the far side.
          effectiveFrom: from.trim() === "" ? null : from.trim(),
        }),
      ],
    });
    setAmount("");
    setFrom("");
  };

  const removeRate = (rateId: string) =>
    useResourcePoolStore.getState().update({
      ...resource,
      rates: resource.rates.filter((x) => x.id !== rateId),
    });

  const addCapacity = () => {
    const parsed = parseCapacityDraft({ from: capFrom, percent, count, hoursPerDay: hours });
    if (!parsed.ok) {
      setCapError(parsed.reason);
      return;
    }
    setCapError(null);
    useResourcePoolStore.getState().update({
      ...resource,
      capacity: [...resource.capacity, parsed.step],
    });
    setPercent("");
    setCount("");
    setHours("");
    setCapFrom("");
  };

  /**
   * ⚠ By INDEX, not by id — a `CapacityStep` has none. It is a step in a
   * profile rather than an entity, and `capacityAt` reads the array, so
   * position is the only identity there is.
   */
  const removeCapacity = (index: number) =>
    useResourcePoolStore.getState().update({
      ...resource,
      capacity: resource.capacity.filter((_, i) => i !== index),
    });

  return (
    <div
      /**
       * §7.3's third assignment surface — "drag from a resource list onto Gantt
       * bars". The other two (the grid cell and the detail panel) are still
       * unbuilt; see `HANDOFF.md`. This one is reachable because the Gantt
       * already resolves a point to a row, and a drop only needs to call the
       * same `assign` the button beside it calls.
       *
       * ⚠⚠ **A drag does NOT need a row selected, and that is the point.** The
       * button needs `canAssign` because it acts on "the selected row"; a drop
       * names its own row by where it lands. Gating the drag on a selection
       * would have reproduced the button's constraint in a gesture invented to
       * escape it.
       *
       * ⚠ A private MIME type, not `text/plain`: a plain-text payload would let
       * any dragged text — a filename, a selection from another window — land on
       * a bar and resource a row.
       */
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(RESOURCE_DRAG_TYPE, resource.id);
        e.dataTransfer.effectAllowed = "copy";
      }}
      title={`Drag ${resource.name} onto a Gantt bar to assign it to that row${specRef("§7.3")}`}
      style={{ padding: "7px 12px", borderBottom: "1px solid var(--border)", cursor: "grab" }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
        <span style={{ color: "var(--text)", wordBreak: "break-word" }}>{resource.name}</span>
        <span style={{ flex: 1 }} />
        <button
          onClick={() => useResourcePoolStore.getState().remove(resource.id)}
          title="Remove from the pool. Assignments naming it are kept and read “unknown resource”."
          style={ghost}
        >
          ✕
        </button>
      </div>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 2 }}>
        {KIND_LABEL[resource.kind]}
        {resource.external && " · external"}
      </div>

      <button onClick={() => setOpen(!open)} style={{ ...ghost, marginTop: 4 }}>
        {open ? "▾" : "▸"} Rates ({resource.rates.length})
      </button>

      {open && (
        <div style={{ marginTop: 4, paddingLeft: 6 }}>
          {resource.rates.length === 0 && (
            <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 4 }}>
              No rate yet. One with no date applies from the beginning.
            </div>
          )}
          {resource.rates.map((rate) => (
            <div
              key={rate.id}
              style={{ display: "flex", alignItems: "baseline", gap: 4, marginBottom: 2 }}
            >
              <span style={{ color: "var(--text)", fontSize: 11 }}>{rate.name}</span>
              <span style={{ color: "var(--text-dim)", fontSize: 10 }}>
                {rate.currency
                  ? `${currencySymbol(rate.currency)}${rate.amount} ${rate.currency}`
                  : rate.amount}
                /{rate.unit}
                {/* ⚠ "from the beginning" rather than a blank: a rate with no
                    date is in force always, and an empty cell would read as
                    missing information instead of a deliberate state. */}
                {rate.effectiveFrom ? ` from ${rate.effectiveFrom}` : " from the beginning"}
              </span>
              <span style={{ flex: 1 }} />
              <button onClick={() => removeRate(rate.id)} style={ghost}>
                ✕
              </button>
            </div>
          ))}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="standard"
            style={{ ...field, marginTop: 4 }}
          />
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={resource.kind === "material" ? "Amount per unit…" : `Amount per ${rateUnit}…`}
            aria-label="Rate amount"
            inputMode="decimal"
            style={{ ...field, marginTop: 2 }}
          />
          {/* §7.1's rate unit. ⚠ Not offered for a material — see `addRate`. */}
          {resource.kind !== "material" && (
            <select
              value={rateUnit}
              onChange={(e) => setRateUnit(e.target.value as Rate["unit"])}
              aria-label="Rate unit"
              style={{ ...field, marginTop: 2 }}
            >
              <option value="day">per day</option>
              <option value="hour">per hour</option>
            </select>
          )}
          <select
            value={rateCurrency}
            onChange={(e) => setRateCurrency(e.target.value)}
            aria-label="Rate currency"
            style={{ ...field, marginTop: 2 }}
          >
            <option value="">Project base ({baseCurrency})</option>
            {COMMON_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c} ({currencySymbol(c).trim()})
              </option>
            ))}
          </select>
          <input
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            placeholder="In force from (YYYY-MM-DD, blank = always)"
            style={{ ...field, marginTop: 2 }}
          />
          <button onClick={addRate} style={{ ...field, marginTop: 2, cursor: "pointer" }}>
            Add rate
          </button>
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
            ⚠ Rates are not replaced. A new one dated 1 July leaves June costed at the old
            rate: a change does not restate last quarter{specRef("§7.1")}.
          </div>
        </div>
      )}

      {/* §7.1's availability. ⚠ Not offered for a material: "Consumable — no
          capacity curve", and `ResourceSchema` refuses one, so a disclosure here
          would be a control whose every use is rejected. */}
      {/*
        §7.1's per-kind attributes — the WRITERS these fields never had.

        ⚠⚠ `leadTimeDays`, `unitOfMeasure`, `supplier` and `tags` were declared,
        persisted in every workspace and settable by NOTHING: this panel edited
        rates and capacity and spread the rest of the resource through
        untouched. Found 2026-08-20 by sweeping all 367 schema fields for code
        references. ⚠ The product pointed at them twice while they were
        unwritable — the note just below sends a material's user to "lead time",
        and `ResourceSchema`'s own refusal for a material's capacity curve says
        "Use lead time and unit cost instead".

        ⚠ Shown per §7.1's TABLE, not per the schema's grouping comment, which
        says "equipment and material" for all three while the spec gives unit of
        measure and supplier to Material alone. A CREW has none of these, so it
        gets no section rather than an empty one.
      */}
      {DETAIL_FIELDS[resource.kind].length > 0 && (
        <>
          <button onClick={() => setDetailsOpen(!detailsOpen)} style={{ ...ghost, marginTop: 4 }}>
            {detailsOpen ? "▾" : "▸"} Details
          </button>
          {detailsOpen && (
            <div style={{ marginTop: 4, paddingLeft: 6 }}>
              {DETAIL_FIELDS[resource.kind].includes("leadTimeDays") && (
                <label style={detailRow}>
                  <span style={detailLabel}>Lead time</span>
                  <input
                    aria-label={`${resource.name} lead time in days`}
                    type="number"
                    min={0}
                    step={1}
                    value={resource.leadTimeDays}
                    onChange={(e) =>
                      // ⚠ Refused rather than coerced, like the rate box above:
                      // `Number("")` is 0, and a lead time of 0 is a real answer.
                      Number.isFinite(Number(e.target.value)) && e.target.value.trim() !== ""
                        ? setDetail({ leadTimeDays: Math.max(0, Number(e.target.value)) })
                        : undefined
                    }
                    style={detailInput}
                  />
                  <span style={detailUnit}>days</span>
                </label>
              )}
              {DETAIL_FIELDS[resource.kind].includes("unitOfMeasure") && (
                <label style={detailRow}>
                  <span style={detailLabel}>Unit</span>
                  <input
                    aria-label={`${resource.name} unit of measure`}
                    value={resource.unitOfMeasure}
                    placeholder="m³, tonne, each…"
                    onChange={(e) => setDetail({ unitOfMeasure: e.target.value })}
                    style={{ ...detailInput, width: 92 }}
                  />
                </label>
              )}
              {DETAIL_FIELDS[resource.kind].includes("supplier") && (
                <label style={detailRow}>
                  <span style={detailLabel}>Supplier</span>
                  <input
                    aria-label={`${resource.name} supplier`}
                    value={resource.supplier}
                    placeholder="Who it comes from…"
                    onChange={(e) => setDetail({ supplier: e.target.value })}
                    style={{ ...detailInput, width: 92 }}
                  />
                </label>
              )}
              {DETAIL_FIELDS[resource.kind].includes("tags") && (
                <label style={detailRow}>
                  <span style={detailLabel}>Skills</span>
                  <input
                    aria-label={`${resource.name} skills and tags`}
                    value={resource.tags.join(", ")}
                    placeholder="steel fixer, CSCS…"
                    /* ⚠ Comma-separated, split and trimmed, empties dropped —
                       so "a, b," is two tags and not three. A tag list that can
                       hold "" would filter to nothing in §7.5 and look broken. */
                    onChange={(e) =>
                      setDetail({
                        tags: e.target.value
                          .split(",")
                          .map((t) => t.trim())
                          .filter(Boolean),
                      })
                    }
                    style={{ ...detailInput, width: 128 }}
                  />
                </label>
              )}
            </div>
          )}
        </>
      )}

      {resource.kind === "material" ? (
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4 }}>
          A material is consumable and has no capacity curve{specRef("§7.1")} — lead time
          and unit cost carry its availability.
        </div>
      ) : (
        <>
          <button onClick={() => setCapOpen(!capOpen)} style={{ ...ghost, marginTop: 4 }}>
            {capOpen ? "▾" : "▸"} Capacity ({resource.capacity.length})
          </button>

          {capOpen && (
            <div style={{ marginTop: 4, paddingLeft: 6 }}>
              {resource.capacity.length === 0 && (
                <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 4 }}>
                  No profile yet, so this resource counts as one full-time unit and nothing
                  can be found over-allocated against it.
                </div>
              )}

              {resource.capacity.map((s, i) => (
                <div
                  key={i}
                  style={{ display: "flex", alignItems: "baseline", gap: 4, marginBottom: 2 }}
                >
                  <span style={{ color: "var(--text)", fontSize: 11 }}>{describeCapacity(s)}</span>
                  <span
                    style={{
                      color: isConversionOnly(s) ? "var(--danger)" : "var(--text-dim)",
                      fontSize: 10,
                    }}
                  >
                    {/* ⚠⚠ The REAL consequence, read from the engine. An hours-only
                        step looks like part-time and is not — see `capacityStep.ts`. */}
                    {isConversionOnly(s) ? "available 100%" : `available ${availabilityOf(s)}%`}
                  </span>
                  <span style={{ flex: 1 }} />
                  <button onClick={() => removeCapacity(i)} style={ghost}>
                    ✕
                  </button>
                </div>
              ))}

              <input
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
                placeholder="Percent available (e.g. 50)"
                inputMode="decimal"
                style={{ ...field, marginTop: 4 }}
              />
              <input
                value={count}
                onChange={(e) => setCount(e.target.value)}
                placeholder="Count — crew size or units (e.g. 12)"
                inputMode="decimal"
                style={{ ...field, marginTop: 2 }}
              />
              <input
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="Hours per day (converts hours assignments)"
                inputMode="decimal"
                style={{ ...field, marginTop: 2 }}
              />
              <input
                value={capFrom}
                onChange={(e) => setCapFrom(e.target.value)}
                placeholder="In force from (YYYY-MM-DD, blank = always)"
                style={{ ...field, marginTop: 2 }}
              />
              <button onClick={addCapacity} style={{ ...field, marginTop: 2, cursor: "pointer" }}>
                Add capacity step
              </button>

              {capError && (
                <div style={{ color: "var(--danger)", fontSize: 10, marginTop: 4 }}>{capError}</div>
              )}

              <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
                {/* ⚠⚠ Said before it is typed, not after it fails. Hours alone is
                    the one entry that looks like it did something and did not. */}
                ⚠ <strong>Hours per day alone does not make anyone part-time</strong> — it only
                converts an hours-based assignment. Use percent or count to state
                availability. ⚠ Steps are not replaced: one dated 1 July leaves June at the
                earlier figure, on the same non-retroactive rule as rates.
              </div>
            </div>
          )}
        </>
      )}

      {canAssign && (
        <button onClick={onAssign} style={{ ...ghost, marginTop: 4 }}>
          Assign to row {rowNumber}
        </button>
      )}
    </div>
  );
}

/**
 * §7.5 for this schedule — the way to the load chart under the Gantt.
 *
 * ⚠ A button and a sentence, not the chart: a time axis in a ~220px rail would be a
 * thumbnail of the one beside it. The chart lines up under the Gantt instead
 * (`render/ResourceLoadPane.tsx`). ⚠ When there is nothing to chart it SAYS why and how
 * to get there, in the words the chart itself uses (`loadBlocker`).
 */
function LoadChartEntry() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const pool = useResourcePoolStore((s) => s.pool);
  const shown = useResourceLoadStore((s) => s.shown);
  const blocker = loadBlocker(sheet, pool, derived);
  return (
    <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>LOAD OVER TIME</div>
      <button
        data-load-toggle
        onClick={() => useResourceLoadStore.getState().setShown(!shown)}
        style={{ ...field, cursor: "pointer" }}
      >
        {shown ? "Hide the load chart" : "Show the load chart under the Gantt"}
      </button>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
        {blocker ??
          "Each resource’s load by day, week or month against its capacity, lined up with the Gantt. Over capacity is red — the same days levelling resolves. This schedule only."}
      </div>
    </div>
  );
}

/**
 * §7.6 — the over-allocations, and the levelling proposal that resolves them.
 *
 * ⚠⚠ **`engine/allocation.ts` had no surface at all until this.** It has been
 * computing per-resource daily load since the levelling engine landed, and the
 * only thing that read it was `proposeLevelling`. A conflict nobody can see is a
 * conflict nobody fixes, and it also made levelling unreadable — the moves name
 * "the over-allocation being resolved" and there was nowhere to check the claim.
 *
 * ⚠ The conflict list is a READ and runs everywhere. Levelling is dispatched
 * through the conductor rather than calling `proposeLevelling` here, so §15.2's
 * desktop-only rule stays in one place and an accepted set lands as ONE undo
 * step — both of which a panel calling the engine directly would lose.
 */
function Conflicts() {
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const pool = useResourcePoolStore((s) => s.pool);

  const [moves, setMoves] = useState<LevellingMove[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [finish, setFinish] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const [withinFloatOnly, setWithinFloatOnly] = useState(true);

  const load = useMemo(() => {
    if (!derived || !sheet.resourcingEnabled) return null;
    // ⛔ `scheduleLoad` — the ONE reading, shared with levelling and the load chart.
    // It takes the working days from the engine's own reasoning, so this panel
    // cannot grow a second opinion about the calendar (it used to pass
    // `workingDayReaderFor` itself while levelling passed nothing, and the two
    // disagreed about weekends).
    const loads = scheduleLoad(derived, sheet.assignments, pool);
    return {
      over: overAllocations(loads),
      // ⚠ Counted and shown, never dropped — invariant 8. `overAllocations`
      // excludes an indeterminate day on purpose (the load is a floor, and
      // moving somebody's dates on a maybe is worse than saying nothing), so
      // this panel is the only thing that can tell you those days exist.
      indeterminate: loads.filter((l) => l.indeterminate).length,
    };
  }, [derived, sheet.assignments, sheet.resourcingEnabled, pool]);

  if (!sheet.resourcingEnabled) return null;

  const nameOfResource = (id: string) => pool.find((r) => r.id === id)?.name ?? "Unknown resource";
  const nameOfRow = (id: string) => {
    const row = sheet.rows.find((r) => String(r.id) === id);
    return row ? String(row.cells[sheet.columns[0]?.id ?? ""] ?? "") || "Untitled" : id;
  };

  const propose = async (accept?: string[]) => {
    const r = await conductor.dispatch(
      "schedule.level",
      { withinFloatOnly, ...(accept?.length ? { accept } : {}) },
      { consent: "proposal" },
    );
    if (!r.ok) {
      setMoves(null);
      setNotice(r.error ?? "Levelling could not run.");
      return;
    }
    const p = r.result as {
      moves?: LevellingMove[];
      projectFinish?: { before: string; after: string; deltaDays: number };
      unresolved?: DayLoad[];
      blocked?: string;
      error?: string;
    } | null;
    // ⚠ The handler's §15.2 refusal comes back as an OK dispatch carrying an
    // `error` — the action ran and declined. Showing it as a failed dispatch
    // would read as a bug rather than as the capability rule it is.
    if (!p || p.error || p.blocked) {
      setMoves(null);
      setNotice(p?.error ?? p?.blocked ?? "Levelling returned nothing.");
      return;
    }
    setNotice(
      p.unresolved?.length
        ? `${p.unresolved.length} over-allocated day${p.unresolved.length === 1 ? "" : "s"} this proposal cannot resolve.`
        : null,
    );
    setFinish(
      p.projectFinish && p.projectFinish.deltaDays !== 0
        ? `Project finish ${p.projectFinish.before} → ${p.projectFinish.after} (+${p.projectFinish.deltaDays}d)`
        : p.projectFinish
          ? `Project finish unchanged at ${p.projectFinish.before}.`
          : null,
    );
    if (accept?.length) {
      // Applied. Drop the stale proposal rather than leave moves on screen that
      // have already happened — re-propose to see what is left.
      setMoves(null);
      setAccepted(new Set());
      return;
    }
    setMoves(p.moves ?? []);
    setAccepted(new Set(p.moves?.map((m) => m.rowId) ?? []));
  };

  const items: ProposalItem[] = (moves ?? []).map((m) => ({
    id: m.rowId,
    label: m.name,
    // ⚠ A move that leaves the row's float is the one with a cost, so it is the
    // one marked — §7.6 offers levelling beyond float as a choice, and a reader
    // ticking boxes needs to see which ticks move the finish.
    emphasis: !m.withinFloat,
    trailing: `+${m.delayDays}d${m.withinFloat ? "" : " · past float"}`,
    detail: [
      <>
        {m.before.start} → {m.after.start}
      </>,
      // §7.6's "the over-allocation being resolved", named rather than implied.
      <>
        {m.resolves.resourceName ?? nameOfResource(m.resolves.resourceId)} on {m.resolves.date}:{" "}
        {Math.round(m.resolves.allocated)}% of {Math.round(m.resolves.available)}%
      </>,
    ],
  }));

  return (
    <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
      <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
        LOAD · WHO IS OVER-COMMITTED, AND WHEN
      </div>

      {!derived ? (
        <Note>This sheet does not schedule, so there are no dates to load against.</Note>
      ) : !load || load.over.length === 0 ? (
        <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
          No day exceeds capacity.
          {/* ⚠ Says what was NOT checked. With no capacity profile a resource is
              one full-time unit, and "nothing over" on an unprofiled pool is a
              much weaker statement than it looks. */}
          {pool.every((r) => r.capacity.length === 0) &&
            " No resource has a capacity profile, so each is assumed to be one full-time unit — set one under a resource’s Capacity above."}
        </div>
      ) : (
        <>
          {load.over.slice(0, 20).map((d) => (
            <div key={`${d.resourceId}:${d.date}`} style={{ marginBottom: 3 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
                <span style={{ color: "var(--danger)" }}>{nameOfResource(d.resourceId)}</span>
                <span style={{ flex: 1 }} />
                <span style={{ color: "var(--text-dim)", fontSize: 10 }}>{d.date}</span>
              </div>
              <div style={{ color: "var(--text-dim)", fontSize: 10, paddingLeft: 6 }}>
                {Math.round(d.allocated)}% of {Math.round(d.available)}% ·{" "}
                {d.rowIds.map(nameOfRow).join(", ")}
              </div>
            </div>
          ))}
          {/* ⚠ Invariant 8 — a truncated list says it was truncated. */}
          {load.over.length > 20 && (
            <div style={{ color: "var(--text-dim)", fontSize: 10 }}>
              …and {load.over.length - 20} more over-allocated days.
            </div>
          )}
        </>
      )}

      {load && load.indeterminate > 0 && (
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
          ⚠ {load.indeterminate} day{load.indeterminate === 1 ? " is" : "s are"} indeterminate — an
          assignment states hours with no hours-per-day on the resource, so the load is a floor and
          is not reported as over-allocated either way.
        </div>
      )}

      <div style={{ marginTop: 8, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
        <label
          style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", marginBottom: 4 }}
        >
          <input
            type="checkbox"
            checked={withinFloatOnly}
            onChange={(e) => setWithinFloatOnly(e.target.checked)}
          />
          <span style={{ color: "var(--text)", fontSize: 11 }}>Level within float only</span>
        </label>
        <button onClick={() => void propose()} style={{ ...field, cursor: "pointer" }}>
          Propose levelling
        </button>

        {notice && (
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 6, lineHeight: 1.5 }}>
            {notice}
          </div>
        )}

        {moves !== null && (
          <div style={{ marginTop: 6 }}>
            {/*
              ⛔ Applying is allowed on the web BEHIND CONFIRMATION since 2026-09-23 (owner's
              ruling; it was preview-only by §15.2). The web asks before it dispatches —
              `ui/webApply.ts` — and the desktop's confirmation is this checkbox list, as before.
            */}
            <ProposalReview
              items={items}
              accepted={accepted}
              onToggle={(id: string) =>
                setAccepted((prev) => {
                  const next = new Set(prev);
                  if (!next.delete(id)) next.add(id);
                  return next;
                })
              }
              action={
                <button
                  onClick={() => {
                    if (!confirmApply("levelling", accepted.size, { web: !hasTauri(), confirm: (m) => window.confirm(m) })) return;
                    void propose([...accepted]);
                  }}
                  disabled={accepted.size === 0}
                  style={{ ...field, cursor: accepted.size ? "pointer" : "default" }}
                >
                  Apply {accepted.size} move{accepted.size === 1 ? "" : "s"}
                </button>
              }
              summary={finish}
              emptyLabel="Nothing to level — no move would resolve a conflict."
              caveat="Levelling only ever delays. It never splits a row, stretches a duration or re-rates a resource, and an accepted set lands as one undo step."
            />
          </div>
        )}
      </div>
    </div>
  );
}

const field: React.CSSProperties = {
  width: "100%",
  /**
   * ⚠⚠ **`backgroundColor`, NOT the `background` shorthand.** This style is
   * applied to a native `<select>`, and `theme/tokens.css` draws that control's
   * caret with a `background-image` — which the SHORTHAND silently resets to
   * `none`. ✅ Driven: with `background:` here the select themed correctly and
   * had no arrow at all, so it was indistinguishable from a text input.
   *
   * ⚠ Every panel with a native select carries the same constant and the same
   * correction. The colour is identical either way; only the reset differs.
   */
  backgroundColor: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "3px 5px",
};

/**
 * Which of §7.1's per-kind attributes each kind actually has.
 *
 * ⚠⚠ **From the spec's TABLE, not from `resource.ts`'s grouping comment.** That
 * comment reads "── equipment and material ──" over `leadTimeDays`,
 * `unitOfMeasure` and `supplier`, while §7.1 gives Equipment only "mobilization
 * lead time" and Material "Unit of measure, unit cost, supplier, lead time".
 * Following the comment would offer a unit of measure for a telehandler.
 *
 * ⚠ A CREW has none of them — §7.1 gives it a blended rate and its own calendar
 * — so it gets no section at all rather than an empty one.
 */
const DETAIL_FIELDS: Record<ResourceKind, readonly string[]> = {
  person: ["tags"],
  crew: [],
  equipment: ["leadTimeDays"],
  material: ["leadTimeDays", "unitOfMeasure", "supplier"],
};

const detailRow: React.CSSProperties = {
  display: "flex",
  alignItems: "baseline",
  gap: 5,
  marginBottom: 3,
};
const detailLabel: React.CSSProperties = { color: "var(--text-dim)", fontSize: 10, width: 58 };
const detailUnit: React.CSSProperties = { color: "var(--text-dim)", fontSize: 10 };
const detailInput: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "1px 4px",
  width: 56,
};

const ghost: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text-dim)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 10,
  padding: "1px 5px",
};

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "8px 12px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}
