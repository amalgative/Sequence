/**
 * Task templates' two dialogs — Insert ▸ **Save as task template…** and Insert ▸ **From task
 * template…**, where the saved ones are also renamed, deleted, exported as a file and imported from
 * one.
 *
 * ⚠ Both DISPATCH through the conductor (`taskTemplate.*`) rather than writing to a store, so a
 * person's choice and an agent's call are the same action — `TemplateDialogs.tsx`'s rule, and the
 * list is `conductor/taskTemplates.ts`'s, the one `taskTemplate.list` returns. Rename and delete are
 * inline for that file's reason: `prompt()` and `confirm()` are unreliable in the desktop webview.
 */

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Dialog, DialogField } from "../common/Dialog";
import { conductor } from "../conductor/actions";
import { taskTemplateChoices, type TaskTemplateChoice } from "../conductor/taskTemplates";
import { planDuplicate } from "../model/duplicateRows";
import { TASK_KEPT, TASK_LEFT_OUT } from "../model/taskTemplate";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { hasTauri } from "../ipc/commands";
import { selectedRowIds } from "../store/rowSelection";
import { useSheetStore } from "../store/sheetStore";
import { useTaskTemplatesStore } from "../state/taskTemplatesStore";
import { rescueFocusSoon } from "./focusRescue";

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

/** The error an action answered with, whether the dispatch failed or the handler refused. */
const errorOf = (r: Awaited<ReturnType<typeof conductor.dispatch>>): string | null =>
  (!r.ok ? r.error : (r.result as { error?: string } | null)?.error) ?? null;

const nameOf = (rowId: string | null) => {
  const { sheet } = useSheetStore.getState();
  const row = rowId ? sheet.rows.find((r) => r.id === rowId) : undefined;
  const v = row?.cells[sheet.columns[0]?.id as string];
  return typeof v === "string" && v.trim() ? v.trim() : row ? `row ${sheet.rows.indexOf(row) + 1}` : "";
};

export function SaveTaskTemplateDialog({ onClose }: { onClose: () => void }) {
  // ⚠ The rows are read ONCE, when the dialog opens: what was selected when the person chose the
  // command is what they meant, whatever a click behind the dialog does afterwards.
  const [rows] = useState(() => {
    const s = useSheetStore.getState();
    return selectedRowIds(s.selection, s.sheet.rows.map((r) => r.id as string));
  });
  const count = useMemo(() => {
    const plan = planDuplicate(useSheetStore.getState().sheet, rows, { row: () => "x", assignment: () => "x" });
    return plan ? { rows: plan.rows.length, links: plan.linksKept, outside: plan.linksDropped } : null;
  }, [rows]);
  const saved = useTaskTemplatesStore((s) => s.templates);
  const [name, setName] = useState(() => nameOf(rows[0] ?? null));
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const clash = saved.find((t) => t.name.toLowerCase() === name.trim().toLowerCase());

  const save = () => {
    void conductor
      .dispatch("taskTemplate.save", { name, rows, ...(description.trim() ? { description } : {}), ...(clash ? { replace: true } : {}) })
      .then((r) => {
        const err = errorOf(r);
        if (err) setError(err);
        else onClose();
      });
  };

  const blocked = !count ? "Select the rows to save as a task template first." : name.trim() ? null : "A task template needs a name.";
  return (
    <Dialog title="Save as task template" onConfirm={save} onCancel={onClose} confirmLabel={clash ? "Replace task template" : "Save task template"} error={error ?? blocked}>
      <div data-surface="save-task-template">
        <DialogField label="Template name">
          <input type="text" aria-label="Template name" value={name} onChange={(e) => (setName(e.target.value), setError(null))} style={{ flex: "1 1 auto" }} />
        </DialogField>
        <DialogField label="Description">
          <input type="text" aria-label="Description" value={description} placeholder="What it is for" onChange={(e) => setDescription(e.target.value)} style={{ flex: "1 1 auto" }} />
        </DialogField>
        {count && (
          <p style={{ fontSize: 11, margin: "6px 0 2px" }} data-task-template-count>
            {count.rows === 1 ? "1 row" : `${count.rows} rows`}
            {count.links > 0 ? `, ${count.links === 1 ? "1 link" : `${count.links} links`} between them` : ""}
            {count.outside > 0 ? `. ${count.outside === 1 ? "1 link" : `${count.outside} links`} to rows outside will not be saved.` : "."}
          </p>
        )}
        {clash && <p style={{ fontSize: 11, color: "var(--danger)", margin: "4px 0" }}>A task template called “{clash.name}” exists. Saving replaces it.</p>}
        <p style={{ ...dim, margin: "6px 0 2px" }}>
          Kept with your templates, ready for Insert ▸ From task template… in any schedule. Later edits to these rows do not change it.
        </p>
        <div style={heading}>Kept</div>
        <ul style={{ ...dim, margin: 0, paddingLeft: 16 }}>{TASK_KEPT.map((k) => <li key={k}>{k}</li>)}</ul>
        <div style={heading}>Left out</div>
        <ul style={{ ...dim, margin: 0, paddingLeft: 16 }}>{TASK_LEFT_OUT.map((k) => <li key={k}>{k}</li>)}</ul>
      </div>
    </Dialog>
  );
}

function TemplateActions({
  choice,
  onError,
  onNote,
  onGone,
}: {
  choice: TaskTemplateChoice;
  onError: (m: string | null) => void;
  onNote: (m: string | null) => void;
  /** The template was deleted — its row, and the button that had focus, are gone. */
  onGone: () => void;
}) {
  const [mode, setMode] = useState<"idle" | "rename" | "delete">("idle");
  const [name, setName] = useState(choice.name);
  /**
   * ⚠ Focus follows the inline editors (0.6.5 accessibility re-walk). Each mode swaps the buttons
   * for others, so the one that had focus left the page and the keyboard dropped to `<body>` — a
   * rename cancelled with Esc left a keyboard user nowhere inside the dialog. Into the field on
   * Rename (`autoFocus`), onto Keep — the safe answer — on Delete, and back on the button that
   * started it when either ends.
   */
  const renameBtn = useRef<HTMLButtonElement>(null);
  const deleteBtn = useRef<HTMLButtonElement>(null);
  const keepBtn = useRef<HTMLButtonElement>(null);
  const toIdle = (from: "rename" | "delete") => {
    setMode("idle");
    rescueFocusSoon(() => [from === "rename" ? renameBtn.current : deleteBtn.current]);
  };
  const run = (action: string, params: Record<string, unknown>, from: "rename" | "delete") =>
    void conductor.dispatch(action, params).then((r) => {
      const err = errorOf(r);
      onError(err);
      if (err) return;
      if (action === "taskTemplate.delete") onGone();
      else toIdle(from);
    });
  const exportIt = () =>
    void conductor.dispatch("taskTemplate.export", { template: choice.id }).then(async (r) => {
      const err = errorOf(r);
      if (err) return onError(err);
      const file = r.ok ? (r.result as { filename: string; mime: string; text: string }) : null;
      if (!file) return;
      try {
        const written = await saveArtifact({ defaultName: file.filename, data: file.text, mime: file.mime, format: ARTIFACT_FORMATS.amtask, title: "Export task template" });
        onNote(written ? (hasTauri() ? `Written to ${written}` : `Downloaded ${written}.`) : null);
      } catch (e) {
        onError(`Could not write the file: ${e instanceof Error ? e.message : String(e)}`);
      }
    });

  if (mode === "rename") {
    const commit = () => run("taskTemplate.rename", { template: choice.id, name }, "rename");
    const cancel = () => (toIdle("rename"), setName(choice.name));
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
        <button type="button" className="tool" data-task-template-confirm-delete={choice.id} aria-label={`Delete ${choice.name}`} onClick={() => run("taskTemplate.delete", { template: choice.id }, "delete")}>Delete</button>
        <button type="button" className="tool" ref={keepBtn} aria-label={`Keep ${choice.name}`} onClick={() => toIdle("delete")}>Keep</button>
      </span>
    );
  }
  return (
    <span style={{ display: "flex", gap: 4 }} onClick={(e) => e.preventDefault()}>
      <button type="button" className="tool" ref={renameBtn} title={`Rename ${choice.name}`} onClick={() => setMode("rename")}>Rename</button>
      <button type="button" className="tool" title={`Save ${choice.name} as a file`} data-task-template-export={choice.id} onClick={exportIt}>Export…</button>
      <button
        type="button"
        className="tool"
        ref={deleteBtn}
        title={`Delete ${choice.name}`}
        data-task-template-delete={choice.id}
        onClick={() => {
          setMode("delete");
          rescueFocusSoon(() => [keepBtn.current]);
        }}
      >
        Delete
      </button>
    </span>
  );
}

export function InsertTaskTemplateDialog({ onClose }: { onClose: () => void }) {
  const saved = useTaskTemplatesStore((s) => s.templates);
  // ⚠ Keyed on the saved list: `taskTemplateChoices` reads the store, so this re-runs on every change.
  const choices = useMemo(() => taskTemplateChoices(), [saved]);
  const [below] = useState(() => {
    const s = useSheetStore.getState();
    const picked = selectedRowIds(s.selection, s.sheet.rows.map((r) => r.id as string));
    return picked[picked.length - 1] ?? null;
  });
  const [chosen, setChosen] = useState<string | null>(null);
  const [start, setStart] = useState("");
  const [atEnd, setAtEnd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // A deleted choice falls back to the first, rather than leaving nothing chosen.
  const pick = choices.find((c) => c.id === chosen) ?? choices[0] ?? null;

  const insert = () => {
    if (!pick) return;
    void conductor
      .dispatch("taskTemplate.insert", {
        template: pick.id,
        ...(start ? { start } : {}),
        ...(below && !atEnd ? { below } : { atEnd: true }),
      })
      .then((r) => {
        const err = errorOf(r);
        if (err) setError(err);
        else onClose();
      });
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const r = await conductor.dispatch("taskTemplate.import", { text: await file.text() });
    const err = errorOf(r);
    setError(err);
    if (!err && r.ok) {
      const res = r.result as { imported: string; renamedFrom?: string };
      const added = useTaskTemplatesStore.getState().templates.find((t) => t.name === res.imported);
      if (added) setChosen(added.id);
      setNote(res.renamedFrom ? `Imported as “${res.imported}”, because “${res.renamedFrom}” was taken.` : `Imported “${res.imported}”.`);
    }
  };

  /**
   * After a template is deleted its row goes, and the button that had focus with it: land on the
   * template now chosen, or on Import a file… when none is left.
   */
  const listRef = useRef<HTMLDivElement>(null);
  const importBtn = useRef<HTMLButtonElement>(null);
  const afterDelete = () =>
    rescueFocusSoon(() => [listRef.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked'), importBtn.current]);

  /**
   * ⚠ The radio is NAMED by the template's name and DESCRIBED by its counts (0.6.5 accessibility
   * re-walk). The row is a `<label>` holding the Rename, Export… and Delete buttons too, so the
   * radio's name was read off the whole label — "Pour a slab 1 row Rename Export… Delete" — and a
   * screen reader announced three buttons as part of every choice.
   */
  const row = (c: TaskTemplateChoice) => (
    <label
      key={c.id}
      data-task-template-choice={c.id}
      style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "4px", cursor: "pointer", background: pick?.id === c.id ? "var(--bg-hover, rgba(127,127,127,0.12))" : undefined }}
    >
      <input
        type="radio"
        name="task-template"
        aria-labelledby={`tt-name-${c.id}`}
        aria-describedby={`tt-about-${c.id}`}
        checked={pick?.id === c.id}
        onChange={() => (setChosen(c.id), setError(null))}
        style={{ marginTop: 2 }}
      />
      <span style={{ flex: "1 1 auto", minWidth: 0 }}>
        <span id={`tt-name-${c.id}`} style={{ fontSize: 12, color: "var(--text)" }}>{c.name}</span>
        <span id={`tt-about-${c.id}`} style={{ ...dim, display: "block" }}>
          {c.rows === 1 ? "1 row" : `${c.rows} rows`}
          {c.links > 0 ? `, ${c.links === 1 ? "1 link" : `${c.links} links`}` : ""}
        </span>
        {c.description && <span style={{ ...dim, display: "block" }}>{c.description}</span>}
        {c.resources.length > 0 && <span style={{ ...dim, display: "block" }}>Resources: {c.resources.join(", ")}</span>}
      </span>
      <TemplateActions choice={c} onError={setError} onNote={setNote} onGone={afterDelete} />
    </label>
  );

  const where = below && !atEnd ? `Below “${nameOf(below)}”, after anything under it.` : "At the end of the schedule.";
  return (
    <Dialog title="Insert from task template" onConfirm={insert} onCancel={onClose} confirmLabel="Insert" error={error ?? (pick ? null : "There are no task templates yet. Select some rows and use Insert ▸ Save as task template…, or import a file.")}>
      <div ref={listRef} role="radiogroup" aria-label="Task template" data-surface="insert-task-template" style={{ display: "flex", flexDirection: "column", gap: 1, maxHeight: "44vh", overflowY: "auto" }}>
        <div style={heading}>Your task templates</div>
        {choices.length === 0 ? <div style={{ ...dim, padding: "2px 4px" }}>None yet.</div> : choices.map(row)}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6 }}>
        <button type="button" className="tool" ref={importBtn} data-task-template-import style={{ flex: "0 0 auto", whiteSpace: "nowrap" }} onClick={() => fileInput.current?.click()}>Import a file…</button>
        <input
          ref={fileInput}
          type="file"
          accept=".amtask,.json"
          aria-label="Task template file"
          style={{ display: "none" }}
          onChange={(e) => {
            void importFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {/* A polite live region, there before it speaks: "Imported …", "Downloaded …". */}
        <span role="status" style={dim}>{note ?? ""}</span>
      </div>
      <div style={{ marginTop: 8 }}>
        <DialogField label="Start no earlier than" hint="Optional — for each first task">
          <input type="date" aria-label="Start no earlier than" value={start} onChange={(e) => (setStart(e.target.value), setError(null))} />
        </DialogField>
        <p style={{ fontSize: 11, margin: "4px 0 0" }} data-task-template-where>{where}</p>
        {below && (
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 11, marginTop: 4 }}>
            <input type="checkbox" checked={atEnd} onChange={(e) => setAtEnd(e.target.checked)} />
            At the end of the schedule instead
          </label>
        )}
        <p style={{ ...dim, margin: "6px 0 0" }}>
          Links between the rows are recreated, so their dates follow from their own logic. Progress starts empty. Resources are assigned by name from your resource pool.
        </p>
      </div>
    </Dialog>
  );
}
