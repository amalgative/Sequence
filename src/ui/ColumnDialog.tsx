/**
 * §2.1's add-a-column dialog.
 *
 * ⚠⚠ **Nothing in this product added a column until 2026-08-20.**
 * `createColumn`'s only callers were sheet creation and the two importers, so a
 * sheet's shape was fixed at birth unless you imported one — `Insert ▸ Column…`
 * had been greyed since the menu was written, and `menuActions.test.ts` recorded
 * it as "a genuine product gap rather than a dead door".
 *
 * ⚠ A DIALOG rather than a prompt, and not only for taste: a column is a name
 * AND a type, the menu's prompt mechanism gathers one parameter, and a type
 * chosen after the fact means creating a text column and converting it — which
 * `column.convertType` will do, lossily, for values already typed into it.
 */

import { useState } from "react";
import { Dialog, DialogField } from "../common/Dialog";
import { DropdownListEditor } from "../common/DropdownListEditor";
import { Select } from "../common/Select";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";
import { parseValues } from "../model/columnRules";
import { cleanDropdownColors, cleanDropdownValues, DROPDOWN_PILL_PALETTE } from "../model/dropdownValues";
import { placementParams, useColumnDialogStore, type ColumnPlacementRequest } from "../state/columnDialogStore";
import { CREATABLE_COLUMN_TYPES } from "../model/column";
import type { ColumnType } from "../model";
import { DEFAULT_SYMBOL_SET, SYMBOL_SETS, SYMBOL_SET_IDS, type SymbolSetId } from "../model/symbols";
import { SymbolMark } from "../render/grid/CellPicker";
import { useT } from "../i18n";

/** What each type is FOR, in the words somebody choosing one would use. */
const TYPE_HINT: Partial<Record<ColumnType, string>> = {
  text: "any words",
  number: "a plain number",
  currency: "money",
  percent: "a proportion",
  date: "a calendar date",
  duration: "working days, e.g. 10d",
  checkbox: "yes or no",
  dropdown: "one of a set",
  contact: "a person",
  symbol: "a status marker",
};

/** Where the column will land, in words — said in the dialog so a right-click on the wrong header is caught before Add. */
export function placementSentence(
  columns: readonly { id: string; name: string }[],
  place: { after?: string; before?: string },
): string {
  const nameOf = (id: string) => columns.find((c) => c.id === id)?.name ?? id;
  if (place.before !== undefined) return `Goes to the left of “${nameOf(place.before)}”.`;
  if (place.after !== undefined) return `Goes to the right of “${nameOf(place.after)}”.`;
  return "Goes after the last column.";
}

export function ColumnDialog({
  request = { at: "selected" },
  onClose,
}: {
  request?: ColumnPlacementRequest;
  onClose: () => void;
}) {
  const columns = useSheetStore((s) => s.sheet.columns);
  const { tr } = useT();
  const selected = useSheetStore((s) => s.selection.columnId);
  /** ⚠ Read when the dialog OPENED: clicking about the grid behind it must not move where it goes. */
  const [place] = useState(() => placementParams(request, selected));
  const [refused, setRefused] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [type, setType] = useState<ColumnType>("text");
  /** §2.1's icon set — asked only when the type is symbol. */
  const [symbolSet, setSymbolSet] = useState<SymbolSetId>(DEFAULT_SYMBOL_SET);
  const [dropdownValues, setDropdownValues] = useState<string[]>([]);
  const [dropdownColors, setDropdownColors] = useState<Record<string, string>>({});
  const [dropdownDraft, setDropdownDraft] = useState("");
  const [restrictToList, setRestrictToList] = useState(false);
  const [multiSelect, setMultiSelect] = useState(false);

  const trimmed = name.trim();
  /**
   * ⚠ A DUPLICATE NAME is refused. §2.3's own reasoning is that the engine finds
   * its columns by `system` and not by label precisely because labels are the
   * user's — but two columns reading "Notes" is a sheet nobody can talk about,
   * and every picker in this product (group by, sort, bar label, the anchor row
   * list) shows names.
   */
  const clash = columns.some((c) => c.name.trim().toLowerCase() === trimmed.toLowerCase());
  const error =
    trimmed === ""
      ? "Give the column a heading."
      : clash
        ? `This sheet already has a column called “${trimmed}”.`
        : refused;

  const confirm = async () => {
    if (error) return;
    /**
     * ⚠ Through `column.insert`, the action an agent and the palette call, so the
     * placement rule (`resolveInsertAfter`) and the frozen-block rule are the same
     * for every door. From the menu and the toolbar it goes after the SELECTED
     * column, which is where "Insert" means on a grid; with nothing selected, last
     * — never at index 0, because §2.1's first column is the row's own name.
     */
    const finalValues =
      type === "dropdown"
        ? cleanDropdownValues(dropdownDraft.trim() ? [...dropdownValues, ...parseValues(dropdownDraft)] : dropdownValues)
        : [];
    const finalColors = type === "dropdown" ? cleanDropdownColors(finalValues, dropdownColors) : {};
    const r = await conductor.dispatch("column.insert", {
      name: trimmed,
      type,
      ...place,
      ...(type === "symbol" ? { symbolSet } : {}),
      ...(type === "dropdown" && finalValues.length > 0 ? { values: finalValues } : {}),
      ...(type === "dropdown" && Object.keys(finalColors).length > 0 ? { colors: finalColors } : {}),
      ...(type === "dropdown" && restrictToList ? { restrictToListValues: true } : {}),
      ...(type === "dropdown" && multiSelect ? { multiSelect: true } : {}),
    });
    const refusal = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
    if (refusal) {
      setRefused(refusal);
      return;
    }
    onClose();
  };

  return (
    <Dialog title={tr("Add column")} onConfirm={() => void confirm()} onCancel={onClose} error={error} confirmLabel={tr("Add")}>
      <p data-placement style={{ fontSize: 11, color: "var(--text-dim)", margin: "0 0 6px" }}>
        {placementSentence(columns, place)}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4, marginBottom: 8 }}>
        <span style={{ fontSize: 10, color: "var(--text-dim)", marginRight: 2 }}>Quick presets:</span>
        {[
          {
            label: "Status",
            apply: () => {
              setName("Status");
              setType("dropdown");
              setMultiSelect(false);
              setDropdownValues(["To Do", "In Progress", "Review", "Done"]);
              setDropdownColors({ "To Do": "#475569", "In Progress": "#2563eb", Review: "#d97706", Done: "#16a34a" });
              setRefused(null);
            },
          },
          {
            label: "Priority",
            apply: () => {
              setName("Priority");
              setType("dropdown");
              setMultiSelect(false);
              setDropdownValues(["High", "Medium", "Low"]);
              setDropdownColors({ High: "#dc2626", Medium: "#d97706", Low: "#2563eb" });
              setRefused(null);
            },
          },
          {
            label: "Tags",
            apply: () => {
              setName("Tags");
              setType("dropdown");
              setMultiSelect(true);
              setDropdownValues(["Design", "Field", "Procurement", "Blocked", "RFI"]);
              setDropdownColors({
                Design: "#2563eb",
                Field: "#16a34a",
                Procurement: "#d97706",
                Blocked: "#dc2626",
                RFI: "#7c3aed",
              });
              setRefused(null);
            },
          },
          {
            label: "Flag",
            apply: () => {
              setName("Flag");
              setType("symbol");
              setSymbolSet("flags");
              setRefused(null);
            },
          },
          {
            label: "Owner",
            apply: () => {
              setName("Owner");
              setType("contact");
              setRefused(null);
            },
          },
        ].map((preset) => (
          <button
            key={preset.label}
            type="button"
            data-column-preset={preset.label.toLowerCase()}
            onClick={preset.apply}
            style={{
              background: "var(--bg-panel)",
              border: "1px solid var(--border)",
              borderRadius: 10,
              color: "var(--text)",
              fontSize: 10,
              padding: "1px 8px",
              cursor: "pointer",
            }}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <DialogField label={tr("Column name")}>
        <input
          aria-label="New column name"
          value={name}
          placeholder="Inspection date, Trade, Notes…"
          onChange={(e) => {
            setName(e.target.value);
            setRefused(null);
          }}
          style={input}
        />
      </DialogField>

      <DialogField label={tr("Column type")} hint={TYPE_HINT[type]}>
        <Select
          ariaLabel="New column type"
          value={type}
          onChange={(v) => {
            setType(v as ColumnType);
            setRefused(null);
          }}
          options={CREATABLE_COLUMN_TYPES.map((t) => ({ value: t, label: t }))}
        />
      </DialogField>

      {/*
        §2.1's six icon sets. ⚠ Each option is DRAWN — the marks the column will
        show — because "stars" and "effort bars" mean little until you see them.
      */}
      {type === "symbol" && (
        <DialogField label="Symbols">
          <Select
            ariaLabel="Symbol set"
            value={symbolSet}
            onChange={(v) => setSymbolSet(v as SymbolSetId)}
            options={SYMBOL_SET_IDS.map((id) => ({
              value: id,
              label: (
                <span>
                  {/* ⚠ A row of five star ratings is a line of noise — a set drawn
                      in several characters shows its fullest mark only. */}
                  {SYMBOL_SETS[id].symbols.filter((s, i, all) => [...s.glyph].length === 1 || i === all.length - 1).map((s) => (
                    <SymbolMark key={s.name} glyph={s.glyph} color={s.color} />
                  ))}
                  {SYMBOL_SETS[id].label}
                </span>
              ),
            }))}
          />
        </DialogField>
      )}

      {type === "dropdown" && (
        <>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "4px 0", fontSize: 11 }}>
            <span style={{ flex: "0 0 120px", color: "var(--text-dim)", paddingTop: 4 }}>List values</span>
            <DropdownListEditor
              values={dropdownValues}
              onChange={setDropdownValues}
              draft={dropdownDraft}
              onDraftChange={setDropdownDraft}
              ariaPrefix="New dropdown"
              normalize={cleanDropdownValues}
              colors={dropdownColors}
              onColorsChange={setDropdownColors}
              palette={DROPDOWN_PILL_PALETTE}
            />
          </div>
          <DialogField label="Allow multiple">
            <input
              type="checkbox"
              aria-label="Allow multiple values"
              checked={multiSelect}
              onChange={(e) => setMultiSelect(e.target.checked)}
            />
          </DialogField>
          <DialogField label="Restrict to list">
            <input
              type="checkbox"
              aria-label="Restrict to list values"
              checked={restrictToList}
              onChange={(e) => setRestrictToList(e.target.checked)}
            />
          </DialogField>
        </>
      )}

      {/*
        ⚠ Says what is NOT on the list and why, rather than leaving somebody
        hunting for "formula" or "created at". Invariant 8's habit applied to a
        picker: a list that quietly omits things reads as a list of everything.
      */}
      <p style={{ fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5, margin: "8px 0 0" }}>
        Calculated types — formulas, counts, created/modified, and Build quantities — are not
        here: the engine or Build owns those values, so a column of one would never be filled in.
        Predecessors and resource assignment are one-per-sheet and already exist when scheduling
        is on.
      </p>
    </Dialog>
  );
}

const input: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  flex: 1,
  font: "inherit",
  fontSize: 11,
  minWidth: 0,
  padding: "2px 5px",
};

/**
 * The one mount of the add-a-column dialog — see `columnDialogStore.ts`.
 * ⚠ Keyed by the request, so a second door pressed while it is open starts a fresh
 * form at the new place rather than carrying the old placement over.
 */
export function ColumnDialogHost() {
  const request = useColumnDialogStore((s) => s.request);
  const close = useColumnDialogStore((s) => s.close);
  return request ? <ColumnDialog key={JSON.stringify(request)} request={request} onClose={close} /> : null;
}
