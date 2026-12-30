import { useState } from "react";
import { Dialog, DialogField } from "../../common/Dialog";
import { DropdownListEditor } from "../../common/DropdownListEditor";
import { Select } from "../../common/Select";
import { conductor } from "../../conductor/actions";
import type { Column } from "../../model";
import { AEC_VALIDATION_PRESETS, formFromValidation, parseValues, rulesParams, type ColumnRulesForm } from "../../model/columnRules";
import { cleanDropdownColors, cleanDropdownValues, dropdownColorsOf, DROPDOWN_PILL_PALETTE, isMultiSelectDropdown, valuesFor } from "../../model/dropdownValues";
import { formatCrossSheetFormulaRef } from "../../engine/formula/parse";
import { useSheetStore } from "../../store/sheetStore";

/**
 * §2.2's column validation dialog — edits `required`, `unique`, `min`, `max`, `pattern`, and
 * `'restrict to list values'`. The three that need a typed value.
 *
 * ⚠ The parsing and every refusal live in `model/columnRules.ts`, which the
 * ACTION calls too. There is no React test harness here, so logic left in this
 * component is logic no test can reach — and a rule the dialog refused while the
 * conductor accepted it would be a limit on the person, not on the data.
 */
export function ColumnRulesDialog({ column, onClose }: { column: Column; onClose: () => void }) {
  const [form, setForm] = useState(() => formFromValidation(column.validation, column.options.values));
  const [locked, setLocked] = useState(column.locked === true);
  const [presetId, setPresetId] = useState("none");
  const setColumnMeta = useSheetStore((s) => s.setColumnMeta);
  /**
   * ⚠ A SYSTEM dropdown already offers a vocabulary, so the box shows what it
   * would be overriding rather than an empty field that reads as "no list". An
   * author narrowing `scheduling` to `auto` needs to see the two it has.
   */
  const inherited = column.type === "dropdown" ? valuesFor({ ...column, options: {} }) : [];
  const [error, setError] = useState<string | null>(null);
  const parsed = rulesParams(form);
  const set = <K extends keyof ColumnRulesForm>(k: K, v: ColumnRulesForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const confirm = async () => {
    if (!parsed.ok) return;
    /**
     * ⚠ The VALUES first, then the rules. `restrictToListValues` refuses
     * against the list, and `column.setValidation` re-checks the merged rules —
     * so writing the flag before the list it depends on would refuse a value
     * that is about to become legal.
     */
    if (column.type === "dropdown") {
      const values = parseValues(form.values);
      const current = Array.isArray(column.options.values) ? column.options.values.map(String) : [];
      // ⚠ Only when it actually changed: `setColumnValues` commits, so writing
      // an identical list would put an empty step on the undo stack.
      if (values.join("\n") !== current.join("\n")) {
        const v = await conductor.dispatch("column.setValues", { columnId: column.id, values });
        if (!v.ok) {
          setError(v.error);
          return;
        }
      }
    }
    if (locked !== (column.locked === true)) {
      setColumnMeta(column.id, { locked });
    }
    const res = await conductor.dispatch("column.setValidation", {
      columnId: column.id,
      ...parsed.params,
    });
    // ⚠ The action is the authority and may still refuse — it re-runs the same
    // check against the MERGED rules. Shown rather than swallowed, or the OK
    // button would appear to work and change nothing.
    if (res.ok) onClose();
    else setError(res.error);
  };

  const tick = (k: "required" | "unique" | "restrictToListValues", label: string) => (
    <DialogField label={label}>
      <input type="checkbox" checked={form[k]} onChange={(e) => set(k, e.target.checked)} />
    </DialogField>
  );

  return (
    <Dialog
      title={`Validation — ${column.name}`}
      onConfirm={confirm}
      onCancel={onClose}
      error={error ?? (parsed.ok ? null : parsed.error)}
    >
      <DialogField label="Lock column" hint="read-only for grid edits, paste, and fill">
        <input
          type="checkbox"
          aria-label="Lock column"
          checked={locked}
          onChange={(e) => setLocked(e.target.checked)}
        />
      </DialogField>
      <DialogField label="AEC preset" hint="auto-fill common BIM / 5D validation rules">
        <Select
          ariaLabel="AEC validation preset"
          value={presetId}
          onChange={(val) => {
            setPresetId(val);
            const hit = AEC_VALIDATION_PRESETS.find((p) => p.id === val);
            if (hit && hit.id !== "none") {
              setForm((prev) => ({ ...prev, ...hit.patch }));
            }
          }}
          options={AEC_VALIDATION_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
          style={{ width: 240 }}
        />
      </DialogField>
      {tick("required", "Required")}
      {tick("unique", "Must be unique")}
      {/* ⚠ Only meaningful on a dropdown — `validate()` reads it against the
          column's own choices. Hidden elsewhere rather than shown dead, because
          a dialog has the room to be specific where a menu did not. */}
      {column.type === "dropdown" && (
        <DialogField
          label="List values"
          hint={inherited.length > 0 ? `built in: ${inherited.join(", ")}` : "one per line"}
        >
          <textarea
            aria-label={`${column.name} list values`}
            value={form.values}
            rows={4}
            placeholder={inherited.length > 0 ? inherited.join("\n") : "Steel\nConcrete\nGroundworks"}
            onChange={(e) => set("values", e.target.value)}
            style={{
              background: "var(--bg-input, transparent)",
              border: "1px solid var(--border)",
              borderRadius: 3,
              color: "var(--text)",
              flex: 1,
              font: "inherit",
              fontSize: 11,
              minWidth: 0,
              padding: "2px 5px",
              resize: "vertical",
            }}
          />
        </DialogField>
      )}
      {column.type === "dropdown" && tick("restrictToListValues", "Restrict to list values")}
      <DialogField label="Minimum" hint="blank for none">
        <input
          type="text"
          inputMode="decimal"
          value={form.min}
          onChange={(e) => set("min", e.target.value)}
          style={{ width: 90 }}
        />
      </DialogField>
      <DialogField label="Maximum" hint="blank for none">
        <input
          type="text"
          inputMode="decimal"
          value={form.max}
          onChange={(e) => set("max", e.target.value)}
          style={{ width: 90 }}
        />
      </DialogField>
      <DialogField label="Pattern" hint="regular expression">
        <input
          type="text"
          value={form.pattern}
          onChange={(e) => set("pattern", e.target.value)}
          style={{ flex: "1 1 auto", minWidth: 0 }}
        />
      </DialogField>
    </Dialog>
  );
}

/**
 * §3.6's column formula — *"a formula set on the column applies to every row and to new rows
 * automatically"*.
 *
 * ⚠⚠ THE DIALOG REFUSES NOTHING ITSELF. `column.setFormula` parses the formula and returns the
 * parser's own message, and that message is shown here. A second validator in the dialog would be a
 * second answer to "is this a formula" — and the one a person sees would be the one that never ran
 * against the engine.
 *
 * ⚠ The hint says what a column formula does NOT do, because that is the surprising half: it never
 * overwrites a cell somebody has already filled in.
 */
export function ColumnFormulaDialog({ column, onClose }: { column: Column; onClose: () => void }) {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const otherSheets = sheets.filter((s) => s.id !== sheet.id);
  const [formula, setFormula] = useState(column.formula ?? "");
  const [error, setError] = useState<string | null>(null);
  const [refSheetId, setRefSheetId] = useState<string>(() => String(otherSheets[0]?.id ?? ""));
  const targetSheet = otherSheets.find((s) => s.id === refSheetId) ?? otherSheets[0];
  const [refColName, setRefColName] = useState(() => targetSheet?.columns[0]?.name ?? "");
  const activeColName =
    targetSheet?.columns.some((c) => c.name === refColName)
      ? refColName
      : (targetSheet?.columns[0]?.name ?? "");

  const insertCrossSheetRef = () => {
    if (!targetSheet || !activeColName) return;
    const ref = formatCrossSheetFormulaRef(targetSheet.name, activeColName);
    setFormula((prev) => (prev.trim() === "" ? `=SUM(${ref})` : `${prev}${ref}`));
  };

  const confirm = async () => {
    const text = formula.trim();
    // ⚠ Emptying the box CLEARS it, rather than being refused as "not a formula". Deleting the
    // contents is what somebody does when they mean "stop computing this column".
    const res = await conductor.dispatch(
      "column.setFormula",
      text === "" ? { columnId: column.id, clear: true } : { columnId: column.id, formula: text },
    );
    const result = (res as { result?: { error?: string } }).result;
    if (res.ok && !result?.error) onClose();
    else setError(result?.error ?? (res as { error?: string }).error ?? "Refused.");
  };

  return (
    <Dialog title={`Column formula — ${column.name}`} onConfirm={confirm} onCancel={onClose} error={error}>
      <DialogField
        label="Formula"
        hint={
          otherSheets.length > 0
            ? "applies to every row, and to rows added later. Cross-sheet example: =SUM('Change Control'![Budget delta])"
            : "applies to every row, and to rows added later. A cell you have already filled in keeps its own value."
        }
      >
        <input
          type="text"
          value={formula}
          onChange={(e) => setFormula(e.target.value)}
          placeholder="=[Cost]@row * 2"
          style={{ width: 320 }}
        />
      </DialogField>
      {otherSheets.length > 0 && targetSheet && (
        <DialogField label="Sibling sheet ref" hint="insert a column range from another sheet">
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <Select
              ariaLabel="Reference sheet"
              value={targetSheet.id}
              onChange={(v) => {
                const nextSheet = otherSheets.find((s) => s.id === v);
                setRefSheetId(v);
                setRefColName(nextSheet?.columns[0]?.name ?? "");
              }}
              style={{ fontSize: 12 }}
              options={otherSheets.map((s) => ({ value: s.id, label: s.name }))}
            />
            <Select
              ariaLabel="Reference column"
              value={activeColName}
              onChange={setRefColName}
              style={{ fontSize: 12 }}
              options={targetSheet.columns.map((c) => ({ value: c.name, label: c.name }))}
            />
            <button type="button" className="tool" onClick={insertCrossSheetRef} disabled={!activeColName}>
              Insert ref
            </button>
          </div>
        </DialogField>
      )}
    </Dialog>
  );
}

/**
 * §12.7's header angle at any value in the range, with its alignment.
 *
 * *"Any angle from 0° to 90° is allowed, not a fixed set… a header tuned to
 * exactly fill its band is a legitimate thing to want, and refusing it would be
 * an arbitrary limit dressed as a design."*
 */
export function HeaderAngleDialog({ column, onClose }: { column: Column; onClose: () => void }) {
  const [angle, setAngle] = useState(String(column.headerAngle ?? 0));
  const [align, setAlign] = useState<string>(column.headerAlign ?? "");
  const [error, setError] = useState<string | null>(null);

  const n = Number(angle.trim());
  const bad =
    angle.trim() === "" || !Number.isFinite(n) || n < 0 || n > 90
      ? "The angle must be a number from 0 to 90 degrees."
      : null;

  const confirm = async () => {
    if (bad) return;
    const res = await conductor.dispatch("column.setHeaderStyle", {
      columnId: column.id,
      angle: n,
      // ⚠ "" is the ABSENT alignment, not a value — §12.7's default depends on
      // the angle (a level header starts, a rotated one centres), so unset is a
      // state of its own. `null` is how the action is told to drop it.
      align: align === "" ? null : (align as "start" | "middle" | "end"),
    });
    if (res.ok) onClose();
    else setError(res.error);
  };

  return (
    <Dialog
      title={`Header angle — ${column.name}`}
      onConfirm={confirm}
      onCancel={onClose}
      error={error ?? bad}
    >
      <DialogField label="Angle" hint="degrees from horizontal, 0–90">
        <input
          type="text"
          inputMode="decimal"
          value={angle}
          onChange={(e) => setAngle(e.target.value)}
          style={{ width: 70 }}
        />
      </DialogField>
      <DialogField label="Alignment">
        <Select
          ariaLabel="Alignment"
          value={align}
          onChange={setAlign}
          options={[
            { value: "", label: "Whichever suits the angle" },
            { value: "start", label: "Start of the column" },
            { value: "middle", label: "Middle" },
            { value: "end", label: "End" },
          ]}
        />
      </DialogField>
    </Dialog>
  );
}

/**
 * Dedicated editor for a dropdown column's ordered list of choices and list-restriction rule.
 */
export function DropdownValuesDialog({ column, onClose }: { column: Column; onClose: () => void }) {
  const current = Array.isArray(column.options.values) ? column.options.values.map(String) : [];
  const currentColors = dropdownColorsOf(column);
  const currentMulti = isMultiSelectDropdown(column);
  const [values, setValues] = useState<string[]>(current);
  const [colors, setColors] = useState<Record<string, string>>(currentColors);
  const [draft, setDraft] = useState("");
  const [restrictToList, setRestrictToList] = useState(column.validation?.restrictToListValues ?? false);
  const [multiSelect, setMultiSelect] = useState(currentMulti);
  const [error, setError] = useState<string | null>(null);
  const inherited = column.type === "dropdown" ? valuesFor({ ...column, options: {} }) : [];

  const confirm = async () => {
    const finalValues = cleanDropdownValues(draft.trim() ? [...values, ...parseValues(draft)] : values);
    const finalColors = cleanDropdownColors(finalValues, colors);
    const colorsChanged = JSON.stringify(finalColors) !== JSON.stringify(currentColors);
    if (
      finalValues.join("\n") !== current.join("\n") ||
      colorsChanged ||
      multiSelect !== currentMulti
    ) {
      const v = await conductor.dispatch("column.setValues", {
        columnId: column.id,
        values: finalValues,
        colors: finalColors,
        multiSelect,
      });
      if (!v.ok) {
        setError(v.error);
        return;
      }
      const refused = (v.result as { error?: string } | null)?.error;
      if (refused) {
        setError(refused);
        return;
      }
    }
    const hadRestrict = column.validation?.restrictToListValues ?? false;
    if (restrictToList !== hadRestrict) {
      const res = await conductor.dispatch("column.setValidation", {
        columnId: column.id,
        restrictToListValues: restrictToList,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
    }
    onClose();
  };

  return (
    <Dialog
      title={`Dropdown list — ${column.name}`}
      confirmLabel="Save"
      onConfirm={() => void confirm()}
      onCancel={onClose}
      error={error}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "4px 0", fontSize: 11 }}>
        <span style={{ flex: "0 0 120px", color: "var(--text-dim)", paddingTop: 4 }}>List values</span>
        <DropdownListEditor
          values={values}
          onChange={setValues}
          draft={draft}
          onDraftChange={setDraft}
          inherited={inherited}
          ariaPrefix={column.name}
          normalize={cleanDropdownValues}
          colors={colors}
          onColorsChange={setColors}
          palette={DROPDOWN_PILL_PALETTE}
        />
      </div>
      <DialogField label="Allow multiple">
        <input
          type="checkbox"
          aria-label={`Allow multiple values for ${column.name}`}
          checked={multiSelect}
          onChange={(e) => setMultiSelect(e.target.checked)}
        />
      </DialogField>
      <DialogField label="Restrict to list">
        <input
          type="checkbox"
          aria-label={`Restrict ${column.name} to list values`}
          checked={restrictToList}
          onChange={(e) => setRestrictToList(e.target.checked)}
        />
      </DialogField>
    </Dialog>
  );
}
