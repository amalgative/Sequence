import { useState } from "react";
import { Select } from "../../common/Select";
import {
  SHEET_SUMMARY_FIELD_TYPES,
  type Sheet,
  type SheetSummaryField,
  type SheetSummaryFieldType,
} from "../../model";
import { isFormula, parse } from "../../engine/formula/parse";
import { summaryFormulaError, summaryFormulaValue, type EvaluationResult } from "../../engine/formula/evaluate";
import { useSheetStore } from "../../store/sheetStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useWorkbookMatrixModalStore } from "../../state/workbookMatrixModalStore";
import { useT } from "../../i18n";

const TYPE_LABELS: Record<SheetSummaryFieldType, string> = {
  number: "Number",
  currency: "Currency",
  percent: "Percent",
  text: "Text",
  checkbox: "Alternate / Toggle",
  date: "Date",
};

function parseSummaryInput(
  raw: string,
  type: SheetSummaryFieldType,
): { ok: true; value: string | number | boolean | null } | { ok: false; error: string } {
  const s = raw.trim();
  if (!s) return { ok: true, value: null };
  if (s.startsWith("=")) {
    try {
      parse(s);
      return { ok: true, value: s };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Invalid formula." };
    }
  }
  if (type === "checkbox") {
    return { ok: true, value: /^(true|yes|1|on|y)$/i.test(s) };
  }
  if (type === "percent") {
    const cleaned = s.replace(/%$/, "").trim();
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return { ok: false, error: `"${raw}" is not a valid percent.` };
    return { ok: true, value: s.includes("%") || Math.abs(n) > 1 ? n / 100 : n };
  }
  if (type === "number" || type === "currency") {
    const n = Number(s.replace(/[$,\s]/g, ""));
    if (!Number.isFinite(n)) return { ok: false, error: `"${raw}" is not a number.` };
    return { ok: true, value: n };
  }
  return { ok: true, value: raw };
}

function formatSummaryDisplay(
  field: SheetSummaryField,
  formulas: EvaluationResult | null,
): { display: string; error?: string; computed: boolean } {
  const isExpr = typeof field.value === "string" && field.value.trimStart().startsWith("=");
  if (isExpr) {
    const err = formulas ? summaryFormulaError(formulas, field.id) : undefined;
    if (err) return { display: "⚠ Error", error: err, computed: true };
    const v = formulas ? summaryFormulaValue(formulas, field.id) : null;
    if (v === null || v === undefined) return { display: "—", computed: true };
    if (typeof v === "number") {
      if (field.type === "percent") return { display: `${Math.round(v * 1000) / 10}%`, computed: true };
      if (field.type === "currency") {
        return {
          display: v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
          computed: true,
        };
      }
      return { display: String(Math.round(v * 10000) / 10000), computed: true };
    }
    return { display: String(v), computed: true };
  }
  const v = field.value;
  if (v === null || v === undefined || v === "") return { display: "—", computed: false };
  if (typeof v === "number") {
    if (field.type === "percent") return { display: `${Math.round(v * 1000) / 10}%`, computed: false };
    if (field.type === "currency") {
      return {
        display: v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        computed: false,
      };
    }
  }
  return { display: String(v), computed: false };
}

export function SheetSummaryStrip({
  sheet,
  formulas,
}: {
  sheet: Sheet;
  formulas: EvaluationResult | null;
}) {
  const { tr } = useT();
  const upsertSummaryField = useSheetStore((s) => s.upsertSummaryField);
  const deleteSummaryField = useSheetStore((s) => s.deleteSummaryField);
  const saveSummaryScenario = useSheetStore((s) => s.saveSummaryScenario);
  const applySummaryScenario = useSheetStore((s) => s.applySummaryScenario);
  const runAsOneStep = useSheetStore((s) => s.runAsOneStep);
  const openMatrix = useWorkbookMatrixModalStore((s) => s.open);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<SheetSummaryFieldType>("percent");
  const [newVal, setNewVal] = useState("");
  const [savingScenario, setSavingScenario] = useState(false);
  const [scenarioDraft, setScenarioDraft] = useState("");

  const fields = sheet.summaryFields ?? [];
  const scenarios = sheet.summaryScenarios ?? [];

  const seedDefaults = () => {
    runAsOneStep(() => {
      upsertSummaryField({ name: "Retainage %", type: "percent", value: 0.1, description: "Contract retainage rate" });
      upsertSummaryField({ name: "OH&P %", type: "percent", value: 0.15, description: "Overhead & profit markup" });
      upsertSummaryField({ name: "Contingency %", type: "percent", value: 0.05, description: "Estimating contingency" });
      upsertSummaryField({ name: "Include Alt 1", type: "checkbox", value: true, description: "Add/Deduct alternate toggle" });
    });
  };

  const commitAdd = () => {
    const nm = newName.trim();
    if (!nm) return;
    const parsed = parseSummaryInput(newVal, newType);
    if (!parsed.ok) {
      useNoticeStore.getState().show(parsed.error);
      return;
    }
    upsertSummaryField({ name: nm, type: newType, value: parsed.value });
    setNewName("");
    setNewVal("");
    setAdding(false);
  };

  const commitEdit = (field: SheetSummaryField) => {
    const parsed = parseSummaryInput(editDraft, field.type);
    if (!parsed.ok) {
      useNoticeStore.getState().show(parsed.error);
      return;
    }
    upsertSummaryField({ id: field.id, name: field.name, type: field.type, value: parsed.value });
    setEditingId(null);
  };

  return (
    <div
      data-sheet-summary-strip
      style={{
        flex: "0 0 auto",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
        padding: "5px 8px",
        background: "var(--bg-app)",
        borderBottom: "1px solid var(--border)",
        fontSize: 11,
      }}
    >
      <span style={{ fontSize: 10, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: 0.4 }}>
        {tr("Sheet Summary")}
      </span>

      {fields.map((field) => {
        const info = formatSummaryDisplay(field, formulas);
        const isEditing = editingId === field.id;
        return (
          <div
            key={field.id}
            data-summary-field={field.name}
            title={
              info.error
                ? info.error
                : isFormula(field.value)
                  ? `[${field.name}]# = ${field.value}`
                  : `Reference in any formula as [${field.name}]#`
            }
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "2px 7px",
              borderRadius: 4,
              border: `1px solid ${info.error ? "var(--danger)" : "var(--border)"}`,
              background: "var(--bg-panel)",
            }}
          >
            <span style={{ color: "var(--text-dim)", fontSize: 10.5 }}>[{field.name}]#</span>
            {field.type === "checkbox" && !isFormula(field.value) ? (
              <input
                type="checkbox"
                aria-label={field.name}
                checked={Boolean(field.value)}
                disabled={field.locked === true}
                onChange={(e) =>
                  upsertSummaryField({ id: field.id, name: field.name, type: field.type, value: e.target.checked })
                }
              />
            ) : isEditing ? (
              <input
                autoFocus
                aria-label={`Edit ${field.name}`}
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                onBlur={() => commitEdit(field)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitEdit(field);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setEditingId(null);
                  }
                }}
                style={{ width: 92, height: 20, fontSize: 11, padding: "0 4px" }}
              />
            ) : (
              <button
                type="button"
                className="tool"
                disabled={field.locked === true}
                onClick={() => {
                  setEditingId(field.id);
                  setEditDraft(
                    isFormula(field.value)
                      ? field.value
                      : field.type === "percent" && typeof field.value === "number"
                        ? `${Math.round(field.value * 1000) / 10}%`
                        : field.value === null || field.value === undefined
                          ? ""
                          : String(field.value),
                  );
                }}
                style={{
                  fontWeight: 600,
                  fontSize: 11,
                  padding: "0 4px",
                  color: info.error ? "var(--danger)" : "var(--text)",
                }}
              >
                {info.computed ? "fx " : ""}
                {info.display}
              </button>
            )}
            {!field.locked && (
              <button
                type="button"
                aria-label={`Delete ${field.name}`}
                onClick={() => deleteSummaryField(field.id)}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "var(--text-dim)",
                  cursor: "pointer",
                  padding: "0 2px",
                  fontSize: 11,
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            )}
          </div>
        );
      })}

      {adding ? (
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <input
            autoFocus
            aria-label={tr("Variable name")}
            placeholder={tr("Name (e.g. OH&P %)")}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitAdd();
              else if (e.key === "Escape") setAdding(false);
            }}
            style={{ width: 120, height: 22, fontSize: 11, padding: "0 5px" }}
          />
          <Select
            ariaLabel={tr("Variable type")}
            value={newType}
            onChange={(v) => setNewType(v as SheetSummaryFieldType)}
            options={SHEET_SUMMARY_FIELD_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
            style={{ width: 110 }}
          />
          <input
            aria-label={tr("Variable value")}
            placeholder={newType === "checkbox" ? "true" : tr("Value or =formula")}
            value={newVal}
            onChange={(e) => setNewVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitAdd();
              else if (e.key === "Escape") setAdding(false);
            }}
            style={{ width: 100, height: 22, fontSize: 11, padding: "0 5px" }}
          />
          <button type="button" className="btn" onClick={commitAdd} style={{ fontSize: 10.5, padding: "2px 7px" }}>
            {tr("Add")}
          </button>
          <button type="button" className="tool" onClick={() => setAdding(false)} style={{ fontSize: 10.5, padding: "2px 6px" }}>
            {tr("Cancel")}
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="tool"
            data-add-summary-field
            onClick={() => setAdding(true)}
            style={{ fontSize: 10.5, padding: "2px 7px" }}
          >
            + {tr("Variable")}
          </button>
          {fields.length === 0 && (
            <button
              type="button"
              className="tool"
              data-seed-5d-defaults
              onClick={seedDefaults}
              style={{ fontSize: 10.5, padding: "2px 7px" }}
            >
              + {tr("5D Defaults")}
            </button>
          )}
          {fields.length > 0 && (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: "auto" }}>
              {scenarios.length > 0 && (
                <Select<string>
                  ariaLabel={tr("Apply VE scenario")}
                  value={"" as string}
                  onChange={(id) => {
                    if (!id) return;
                    const sc = scenarios.find((s) => s.id === id);
                    if (applySummaryScenario(id)) {
                      useNoticeStore.getState().show(`Applied VE scenario "${sc?.name ?? id}".`);
                    }
                  }}
                  options={[
                    { value: "", label: tr(`Scenarios (${scenarios.length})…`) },
                    ...scenarios.map((sc) => ({ value: String(sc.id), label: sc.name })),
                  ]}
                  style={{ width: 155 }}
                />
              )}
              {savingScenario ? (
                <>
                  <input
                    autoFocus
                    aria-label={tr("VE scenario name")}
                    data-summary-scenario-name-input
                    placeholder={tr("Scenario name…")}
                    value={scenarioDraft}
                    onChange={(e) => setScenarioDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && scenarioDraft.trim()) {
                        saveSummaryScenario({ name: scenarioDraft.trim() });
                        useNoticeStore.getState().show(`Saved VE scenario "${scenarioDraft.trim()}".`);
                        setScenarioDraft("");
                        setSavingScenario(false);
                      } else if (e.key === "Escape") {
                        setSavingScenario(false);
                      }
                    }}
                    style={{ width: 130, height: 22, fontSize: 11, padding: "0 5px" }}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      if (!scenarioDraft.trim()) return;
                      saveSummaryScenario({ name: scenarioDraft.trim() });
                      useNoticeStore.getState().show(`Saved VE scenario "${scenarioDraft.trim()}".`);
                      setScenarioDraft("");
                      setSavingScenario(false);
                    }}
                    style={{ fontSize: 10.5, padding: "2px 7px" }}
                  >
                    {tr("Save")}
                  </button>
                  <button
                    type="button"
                    className="tool"
                    onClick={() => setSavingScenario(false)}
                    style={{ fontSize: 10.5, padding: "2px 6px" }}
                  >
                    {tr("Cancel")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="tool"
                  data-summary-save-scenario
                  onClick={() => setSavingScenario(true)}
                  style={{ fontSize: 10.5, padding: "2px 7px" }}
                >
                  + {tr("Scenario")}
                </button>
              )}
              <button
                type="button"
                className="tool"
                data-open-summary-scenarios
                onClick={() => openMatrix("scenarios")}
                style={{ fontSize: 10.5, padding: "2px 7px" }}
              >
                {tr("Compare")}
                {scenarios.length > 0 ? ` (${scenarios.length})` : ""}…
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
