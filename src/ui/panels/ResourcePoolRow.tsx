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
import { Select } from "../../common/Select";
import { useSheetStore } from "../../store/sheetStore";
import { COMMON_CURRENCIES, currencySymbol } from "../../model/costSettings";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import {
  RateSchema,
  type Rate,
  type Resource,
} from "../../model/resource";
import { RESOURCE_DRAG_TYPE } from "../../model/assignment";
import {
  availabilityOf,
  describeCapacity,
  isConversionOnly,
  parseCapacityDraft,
} from "./capacityStep";
import { newId } from "../../model/ids";
import { specRef } from "../../specRef";
import { ResourceCalendarSection } from "./ResourceCalendarSection";

import { KIND_LABEL, DETAIL_FIELDS, field, detailRow, detailLabel, detailUnit, detailInput, ghost } from "./resourcePanelStyles";

/**
 * One resource in the pool, with §7.1's rates behind a disclosure.
 *
 * ⚠ Collapsed by default. Rates are the part of §7.1 with the most fields and the
 * fewest users — most first programmes carry none — and expanding every resource
 * in a 220px rail would bury the assign button that is the panel's main verb.
 */
export function ResourceRow({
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
          type="button"
          data-resource-duplicate={resource.id}
          onClick={() => void useResourcePoolStore.getState().duplicate(resource.id)}
          title="Duplicate this resource including rates and capacity steps"
          style={ghost}
        >
          Dup
        </button>
        <button
          type="button"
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
            <Select
              value={rateUnit}
              onChange={(v) => setRateUnit(v as Rate["unit"])}
              ariaLabel="Rate unit"
              style={{ ...field, marginTop: 2 }}
              options={[
                { value: "day", label: "per day" },
                { value: "hour", label: "per hour" },
              ]}
            />
          )}
          <Select
            value={rateCurrency}
            onChange={setRateCurrency}
            ariaLabel="Rate currency"
            style={{ ...field, marginTop: 2 }}
            options={[
              { value: "", label: `Project base (${baseCurrency})` },
              ...COMMON_CURRENCIES.map((c) => ({
                value: c,
                label: `${c} (${currencySymbol(c).trim()})`,
              })),
            ]}
          />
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

      {/* §4.1 / §7.1 — their own working week and leave. ⚠ Not for a material: consumable, so
          it has no availability for a calendar to describe. */}
      {resource.kind !== "material" && <ResourceCalendarSection resource={resource} />}

      {canAssign && (
        <button
          draggable={false}
          onDragStart={(e) => e.stopPropagation()}
          onClick={onAssign}
          style={{ ...ghost, marginTop: 4 }}
        >
          Assign to row {rowNumber}
        </button>
      )}
    </div>
  );
}
