/**
 * Pick a baseline from the sheet's own list — Schedule ▸ Baselines ▸ Compare against… and
 * Set the primary baseline….
 *
 * ⚠ The choices, the starting selection and what choosing sends are `baselinePicker.ts`, tested
 * there; this file only draws them. The choice is DISPATCHED through the conductor rather than
 * written to the store, so a person's pick and an agent's call are the same action.
 */

import { useState } from "react";
import { Dialog } from "../common/Dialog";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";
import { PICKER_TITLE, baselineChoices, confirmPick, type BaselinePickAction } from "./baselinePicker";

export function BaselinePickerDialog({
  action,
  label,
  onClose,
  onResult,
}: {
  action: BaselinePickAction;
  /** The menu item's label — the title its result is reported under. */
  label: string;
  onClose: () => void;
  onResult?: (title: string, result: unknown, action: string) => void;
}) {
  const sheet = useSheetStore((s) => s.sheet);
  const comparing = useSheetStore((s) => s.view.compareBaselineId);
  const { choices, initial } = baselineChoices(action, sheet, comparing);
  const [chosen, setChosen] = useState<string | null>(initial);

  const confirm = () => {
    void confirmPick((a, p) => conductor.dispatch(a, p), action, chosen).then((r) => {
      onResult?.(label, r.ok ? r.result : { error: r.error }, action);
    });
    onClose();
  };

  return (
    <Dialog title={PICKER_TITLE[action]} onConfirm={confirm} onCancel={onClose} confirmLabel={action === "view.compareBaseline" ? "Compare" : "Set as primary"}>
      {action === "schedule.setPrimaryBaseline" && (
        <p style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5, margin: "0 0 8px" }}>
          The primary is the contractual baseline: changing it changes what every variance column means.
        </p>
      )}
      <div role="radiogroup" aria-label="Baselines" data-baseline-picker={action} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {choices.map((c) => (
          <label
            key={c.id ?? "none"}
            data-baseline-choice={c.id ?? ""}
            style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "3px 4px", cursor: "pointer", fontSize: 12 }}
          >
            <input type="radio" name="baseline-pick" checked={chosen === c.id} onChange={() => setChosen(c.id)} />
            <span style={{ color: "var(--text)" }}>{c.name}</span>
            <span style={{ color: "var(--text-dim)", fontSize: 10 }}>{c.detail}</span>
            {c.tags.map((t) => (
              <span key={t} style={{ color: "var(--accent)", fontSize: 10 }}>
                {t}
              </span>
            ))}
          </label>
        ))}
      </div>
    </Dialog>
  );
}
