/**
 * §18.4's two template surfaces — File ▸ New…'s **New schedule** chooser and File ▸ **Save as
 * template…**.
 *
 * ⚠ Both DISPATCH through the conductor (`file.newFromTemplate`, `template.save`, `.rename`,
 * `.delete`) rather than writing to a store, so a person's choice and an agent's call are the same
 * action — `BaselinePickerDialog`'s rule. The list is `conductor/templates.ts`'s, the one
 * `template.list` returns.
 *
 * ⚠ Rename and delete happen IN the chooser, inline. `prompt()` and `confirm()` are unreliable in the
 * desktop webview (`ProfilesSettings` records it), and a template you cannot get rid of from the
 * place it is listed is one you will be choosing past forever.
 */

import { useMemo, useState, type KeyboardEvent } from "react";
import { Dialog, DialogField } from "../common/Dialog";
import { conductor } from "../conductor/actions";
import { templateChoices, type TemplateChoice } from "../conductor/templates";
import { KEPT, LEFT_OUT, localToday, nextMonday } from "../model/scheduleTemplate";
import { useTemplatesStore } from "../state/templatesStore";
import { useTemplateDialogStore } from "../state/templateDialogStore";
import { hasUnsavedWork, useSheetStore } from "../store/sheetStore";
import { InsertTaskTemplateDialog, SaveTaskTemplateDialog } from "./TaskTemplateDialogs";

const dim = { color: "var(--text-dim)", fontSize: 10, lineHeight: 1.4 } as const;
const heading = { fontSize: 10, color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: 0.4, margin: "8px 0 2px" } as const;

/** Enter inside an inline editor commits THAT editor, never the dialog around it. */
const own = (commit: () => void, cancel: () => void) => (e: KeyboardEvent) => {
  if (e.key === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    commit();
  } else if (e.key === "Escape") {
    e.stopPropagation();
    cancel();
  }
};

function SavedActions({ choice, onError }: { choice: TemplateChoice; onError: (m: string | null) => void }) {
  const [mode, setMode] = useState<"idle" | "rename" | "delete">("idle");
  const [name, setName] = useState(choice.name);
  const run = (action: string, params: Record<string, unknown>) =>
    void conductor.dispatch(action, params).then((r) => {
      const err = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
      onError(err ?? null);
      if (!err) setMode("idle");
    });

  if (mode === "rename") {
    const commit = () => run("template.rename", { template: choice.id, name });
    const cancel = () => (setMode("idle"), setName(choice.name));
    return (
      <span style={{ display: "flex", gap: 4 }} onClick={(e) => e.preventDefault()}>
        <input aria-label={`New name for ${choice.name}`} value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={own(commit, cancel)} style={{ width: 150 }} />
        <button type="button" className="btn" onClick={commit}>Save</button>
        <button type="button" className="tool" onClick={cancel}>Cancel</button>
      </span>
    );
  }
  if (mode === "delete") {
    return (
      <span style={{ display: "flex", gap: 4, alignItems: "center" }} onClick={(e) => e.preventDefault()}>
        <span style={{ fontSize: 10, color: "var(--danger)" }}>Delete it?</span>
        <button type="button" className="tool" data-template-confirm-delete={choice.id} onClick={() => run("template.delete", { template: choice.id })}>Delete</button>
        <button type="button" className="tool" onClick={() => setMode("idle")}>Keep</button>
      </span>
    );
  }
  return (
    <span style={{ display: "flex", gap: 4 }} onClick={(e) => e.preventDefault()}>
      <button type="button" className="tool" title={`Rename ${choice.name}`} onClick={() => setMode("rename")}>Rename</button>
      <button type="button" className="tool" title={`Delete ${choice.name}`} data-template-delete={choice.id} onClick={() => setMode("delete")}>Delete</button>
    </span>
  );
}

export function NewScheduleDialog({ onClose }: { onClose: () => void }) {
  const saved = useTemplatesStore((s) => s.templates);
  // ⚠ Keyed on the saved list: `templateChoices` reads the store, so this re-runs when one is added or deleted.
  const choices = useMemo(() => templateChoices(), [saved]);
  const unsaved = useSheetStore((s) => s.documentOpen && hasUnsavedWork(s));
  const [chosen, setChosen] = useState("blank");
  const [start, setStart] = useState(() => nextMonday(localToday()));
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  // A deleted choice falls back to Blank rather than leaving nothing selected.
  const pick = choices.some((c) => c.id === chosen) ? chosen : "blank";
  const picked = choices.find((c) => c.id === pick)!;

  const create = () => {
    void conductor
      .dispatch("file.newFromTemplate", {
        template: pick,
        start,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(unsaved ? { replaceUnsaved: true } : {}),
      })
      .then((r) => {
        const err = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
        if (err) setError(err);
        else onClose();
      });
  };

  const row = (c: TemplateChoice) => (
    <label
      key={c.id}
      data-template-choice={c.id}
      data-template-kind={c.kind}
      style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "4px", cursor: "pointer", background: pick === c.id ? "var(--bg-hover, rgba(127,127,127,0.12))" : undefined }}
    >
      <input type="radio" name="new-schedule-template" checked={pick === c.id} onChange={() => (setChosen(c.id), setError(null))} style={{ marginTop: 2 }} />
      <span style={{ flex: "1 1 auto", minWidth: 0 }}>
        <span style={{ fontSize: 12, color: "var(--text)" }}>{c.name}</span>
        {c.rows > 0 && <span style={{ ...dim, marginLeft: 6 }}>{c.rows} rows</span>}
        {c.description && <span style={{ ...dim, display: "block" }}>{c.description}</span>}
      </span>
      {c.kind === "saved" && <SavedActions choice={c} onError={setError} />}
    </label>
  );

  const shipped = choices.filter((c) => c.kind !== "saved");
  const mine = choices.filter((c) => c.kind === "saved");
  return (
    <Dialog title="New schedule" onConfirm={create} onCancel={onClose} confirmLabel={unsaved ? "Discard changes and create" : "Create"} error={error}>
      <div role="radiogroup" aria-label="Start from" data-surface="new-schedule" style={{ display: "flex", flexDirection: "column", gap: 1, maxHeight: "48vh", overflowY: "auto" }}>
        <div style={heading}>Start from</div>
        {shipped.map(row)}
        <div style={heading}>Your templates</div>
        {mine.length === 0 ? (
          <div style={{ ...dim, padding: "2px 4px" }}>None yet. Use File ▸ Save as template… on a schedule to add one here.</div>
        ) : (
          mine.map(row)
        )}
      </div>
      <div style={{ marginTop: 8 }}>
        <DialogField label="Start date" hint="Every date in the template moves with it">
          <input type="date" aria-label="Start date" value={start} onChange={(e) => (setStart(e.target.value), setError(null))} />
        </DialogField>
        <DialogField label="Schedule name">
          <input type="text" aria-label="Schedule name" value={name} placeholder={picked.kind === "blank" ? "Schedule" : picked.name} onChange={(e) => (setName(e.target.value), setError(null))} style={{ flex: "1 1 auto" }} />
        </DialogField>
      </div>
      {unsaved && (
        <p style={{ fontSize: 11, color: "var(--danger)", margin: "6px 0 0" }}>
          The open schedule has unsaved changes. Creating a new one discards them.
        </p>
      )}
    </Dialog>
  );
}

export function SaveTemplateDialog({ onClose }: { onClose: () => void }) {
  const sheetName = useSheetStore((s) => s.sheet.name);
  const saved = useTemplatesStore((s) => s.templates);
  const [name, setName] = useState(sheetName);
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const clash = saved.find((t) => t.name.toLowerCase() === name.trim().toLowerCase());

  const save = () => {
    void conductor
      .dispatch("template.save", { name, ...(description.trim() ? { description } : {}), ...(clash ? { replace: true } : {}) })
      .then((r) => {
        const err = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
        if (err) setError(err);
        else onClose();
      });
  };

  return (
    <Dialog title="Save as template" onConfirm={save} onCancel={onClose} confirmLabel={clash ? "Replace template" : "Save template"} error={error ?? (name.trim() ? null : "A template needs a name.")}>
      <div data-surface="save-template">
        <DialogField label="Template name">
          <input type="text" aria-label="Template name" value={name} onChange={(e) => (setName(e.target.value), setError(null))} style={{ flex: "1 1 auto" }} />
        </DialogField>
        <DialogField label="Description">
          <input type="text" aria-label="Description" value={description} placeholder="What it is for" onChange={(e) => setDescription(e.target.value)} style={{ flex: "1 1 auto" }} />
        </DialogField>
        {clash && <p style={{ fontSize: 11, color: "var(--danger)", margin: "4px 0" }}>A template called “{clash.name}” exists. Saving replaces it.</p>}
        <p style={{ ...dim, margin: "6px 0 2px" }}>
          Saved in this workspace, ready for File ▸ New…. Later edits to this schedule do not change it.
        </p>
        <div style={heading}>Kept</div>
        <ul style={{ ...dim, margin: 0, paddingLeft: 16 }}>{KEPT.map((k) => <li key={k}>{k}</li>)}</ul>
        <div style={heading}>Left out</div>
        <ul style={{ ...dim, margin: 0, paddingLeft: 16 }}>{LEFT_OUT.map((k) => <li key={k}>{k}</li>)}</ul>
      </div>
    </Dialog>
  );
}

/** Mounted once in `App` — both doors (the File menu and the start screen) open it through `templateDialogStore`. */
export function TemplateDialogHost() {
  const open = useTemplateDialogStore((s) => s.open);
  const close = useTemplateDialogStore((s) => s.close);
  if (open === "new") return <NewScheduleDialog onClose={close} />;
  if (open === "save") return <SaveTemplateDialog onClose={close} />;
  if (open === "saveTask") return <SaveTaskTemplateDialog onClose={close} />;
  if (open === "insertTask") return <InsertTaskTemplateDialog onClose={close} />;
  return null;
}
