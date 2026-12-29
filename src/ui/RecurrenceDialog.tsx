/**
 * Insert ▸ Recurring task… and Insert ▸ Change how it repeats… — one dialog, two modes.
 *
 * ⚠ The choices and what they send are `recurrenceForm.ts`, tested there; this file draws them and
 * dispatches `recurrence.create` / `recurrence.edit` / `recurrence.stop`, so a person's choice and an
 * agent's call are the same action. The preview under the choices is worked out with the schedule's
 * own working calendar, the way the action will do it.
 */

import { useMemo, useState, type ReactNode } from "react";
import { Dialog } from "../common/Dialog";
import { Select } from "../common/Select";
import { conductor } from "../conductor/actions";
import { recurrenceWorkingDay } from "../model/recurrence";
import { useNoticeStore } from "../state/noticeStore";
import { useSheetStore } from "../store/sheetStore";
import { describe } from "./resultSentence";
import {
  formOf,
  formParams,
  formPreview,
  newForm,
  NTH_CHOICES,
  useRecurrenceDialogStore,
  WEEKDAY_FULL,
  WEEKDAY_LABELS,
  type RecurrenceDialogMode,
  type RecurrenceForm,
} from "./recurrenceForm";

function Field({ label, group, children }: { label: string; group?: string; children: ReactNode }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "72px 1fr", alignItems: "baseline", gap: 8, margin: "7px 0", fontSize: 12 }}>
      <span style={{ color: "var(--text-dim)" }}>{label}</span>
      <div role={group ? "radiogroup" : undefined} aria-label={group} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 10px" }}>
        {children}
      </div>
    </div>
  );
}

function Radio<T extends string>({ name, value, current, onPick, children }: { name: string; value: T; current: T; onPick: (v: T) => void; children: ReactNode }) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer", whiteSpace: "nowrap" }}>
      <input type="radio" name={name} checked={current === value} onChange={() => onPick(value)} />
      {children}
    </label>
  );
}

const UNIT: Record<RecurrenceForm["every"], [string, string]> = { day: ["day", "days"], week: ["week", "weeks"], month: ["month", "months"] };

/** Today, local, as YYYY-MM-DD. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function RecurrenceDialog({ mode, onClose }: { mode: RecurrenceDialogMode; onClose: () => void }) {
  const sheet = useSheetStore((s) => s.sheet);
  const editing = mode.kind === "edit" ? mode.summaryId : null;
  const rec = editing ? sheet.recurrences[editing] : undefined;
  const nameCol = sheet.columns[0]?.id;
  const taskName = editing && nameCol ? String(sheet.rows.find((r) => String(r.id) === editing)?.cells[nameCol] ?? "") : "";
  const [form, setForm] = useState<RecurrenceForm>(() =>
    rec ? formOf(taskName, rec) : newForm(sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? today()),
  );
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof RecurrenceForm>(k: K, v: RecurrenceForm[K]) => {
    setError(null);
    setForm((f) => ({ ...f, [k]: v }));
  };
  const isWorking = useMemo(() => recurrenceWorkingDay(sheet, editing), [sheet, editing]);
  const preview = formPreview(form, isWorking);
  const unit = UNIT[form.every][Number(form.interval) === 1 ? 0 : 1];

  const report = (action: string, result: unknown) => {
    const d = describe(action, result);
    if (d && (d.kind === "message" || d.kind === "error")) useNoticeStore.getState().show(d.text, d.kind === "error" ? { tone: "refusal" } : undefined);
  };

  const confirm = () => {
    const checked = formParams(form);
    if ("error" in checked) return setError(checked.error);
    if (!editing && !form.name.trim()) return setError("Give the recurring task a name.");
    const action = editing ? "recurrence.edit" : "recurrence.create";
    const params = editing ? { row: editing, ...checked.params } : { name: form.name.trim(), ...checked.params };
    void conductor.dispatch(action, params).then((r) => {
      const res = (r.ok ? r.result : { error: r.error }) as { error?: string } | null;
      if (res?.error) return setError(res.error);
      report(action, res);
      onClose();
    });
  };

  const stop = () => {
    if (!editing) return;
    void conductor.dispatch("recurrence.stop", { row: editing }).then((r) => {
      const res = (r.ok ? r.result : { error: r.error }) as { error?: string } | null;
      if (res?.error) return setError(res.error);
      report("recurrence.stop", res);
      onClose();
    });
  };

  return (
    <Dialog
      title={editing ? `Change how "${taskName}" repeats` : "Recurring task"}
      onConfirm={confirm}
      onCancel={onClose}
      confirmLabel={editing ? "Change" : "Insert"}
      error={error ?? preview.error}
    >
      <div data-recurrence-dialog>
        {!editing && (
          <Field label="Name">
            <input type="text" aria-label="Recurring task name" placeholder="e.g. Site meeting" value={form.name} onChange={(e) => set("name", e.target.value)} style={{ width: 220 }} />
          </Field>
        )}
        <Field label="Repeats" group="Repeats">
          <Radio name="rc-every" value="day" current={form.every} onPick={(v) => set("every", v)}>Daily</Radio>
          <Radio name="rc-every" value="week" current={form.every} onPick={(v) => set("every", v)}>Weekly</Radio>
          <Radio name="rc-every" value="month" current={form.every} onPick={(v) => set("every", v)}>Monthly</Radio>
        </Field>
        <Field label="Every">
          <span>
            <input aria-label="Repeat every" type="number" min={1} max={52} value={form.interval} onChange={(e) => set("interval", e.target.value)} style={{ width: 52 }} /> {unit}
          </span>
        </Field>
        {form.every === "week" && (
          <Field label="On" group="Days of the week">
            {WEEKDAY_LABELS.map((label, d) => (
              <label key={label} style={{ display: "inline-flex", alignItems: "center", gap: 3, whiteSpace: "nowrap" }}>
                <input
                  type="checkbox"
                  aria-label={WEEKDAY_FULL[d]}
                  checked={form.weekdays.includes(d)}
                  onChange={(e) => set("weekdays", e.target.checked ? [...form.weekdays, d] : form.weekdays.filter((x) => x !== d))}
                />
                {label}
              </label>
            ))}
          </Field>
        )}
        {form.every === "month" && (
          <Field label="On" group="Day of the month">
            <Radio name="rc-month" value="day" current={form.monthBy} onPick={(v) => set("monthBy", v)}>
              day <input aria-label="Day of the month" type="number" min={1} max={31} value={form.dayOfMonth} onChange={(e) => set("dayOfMonth", e.target.value)} style={{ width: 48 }} />
            </Radio>
            <Radio name="rc-month" value="weekday" current={form.monthBy} onPick={(v) => set("monthBy", v)}>
              the{" "}
              <Select
                ariaLabel="Which week of the month"
                value={form.nth}
                onChange={(v) => set("nth", v as RecurrenceForm["nth"])}
                options={NTH_CHOICES.map((c) => ({ value: c.value, label: c.label }))}
              />{" "}
              <Select
                ariaLabel="Weekday"
                value={String(form.weekday)}
                onChange={(v) => set("weekday", Number(v))}
                options={WEEKDAY_FULL.map((w, d) => ({ value: String(d), label: w }))}
              />
            </Radio>
          </Field>
        )}
        <Field label="Starts">
          <input aria-label="Starts" type="date" value={form.start} onChange={(e) => set("start", e.target.value)} />
        </Field>
        <Field label="Ends" group="Ends">
          <Radio name="rc-end" value="count" current={form.endBy} onPick={(v) => set("endBy", v)}>
            after <input aria-label="Number of times" type="number" min={1} value={form.count} onChange={(e) => set("count", e.target.value)} style={{ width: 56 }} /> times
          </Radio>
          <Radio name="rc-end" value="date" current={form.endBy} onPick={(v) => set("endBy", v)}>
            by <input aria-label="Ends by" type="date" value={form.until} onChange={(e) => set("until", e.target.value)} />
          </Radio>
        </Field>
        <Field label="Each lasts">
          <input aria-label="Each occurrence lasts" type="text" value={form.duration} onChange={(e) => set("duration", e.target.value)} style={{ width: 70 }} />
          <span style={{ color: "var(--text-dim)", fontSize: 11 }}>e.g. 1d, 2h, 0d for a milestone</span>
        </Field>
        <p data-recurrence-preview role="status" style={{ margin: "10px 0 4px", fontSize: 11, lineHeight: 1.45 }}>
          {preview.text}
        </p>
        <p style={{ margin: "4px 0", color: "var(--text-dim)", fontSize: 10, lineHeight: 1.4 }}>
          A daily pattern skips non-working days. A weekly or monthly date that falls on a non-working day moves to the next working day.
          {editing ? " Occurrences already started or finished stay as they are; the others move to the new dates." : " Each occurrence is its own task — link it, record progress on it and add notes to it."}
        </p>
        {editing && (
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
            <button type="button" className="tool" onClick={stop} title="Keep the occurrences as ordinary tasks and forget the pattern">
              Stop repeating
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Mounted once in `App`; the Insert menu opens it through its store. */
export function RecurrenceDialogHost() {
  const mode = useRecurrenceDialogStore((s) => s.mode);
  const close = useRecurrenceDialogStore((s) => s.close);
  return mode ? <RecurrenceDialog key={mode.kind === "edit" ? mode.summaryId : "create"} mode={mode} onClose={close} /> : null;
}
