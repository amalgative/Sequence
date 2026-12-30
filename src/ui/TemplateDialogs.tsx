/**
 * §18.4's project & schedule templates — New project / schedule chooser (`file.newFromTemplate` &
 * `project.newFromPreset`) and File ▸ **Save as template…** (`template.save`).
 *
 * ⚠ Both DISPATCH through the conductor rather than writing directly to a store so a person's
 * choice and an agent's call run the same path.
 *
 * ⚠ Rename and delete for saved templates stay inline inside the chooser.
 */

import { useMemo, useState, type KeyboardEvent } from "react";
import { Dialog, DialogField } from "../common/Dialog";
import { Select } from "../common/Select";
import { conductor } from "../conductor/actions";
import { templateChoices, type TemplateChoice } from "../conductor/templates";
import { PROJECT_PRESETS, type PresetInitialView } from "../model/projectPresets";
import { KEPT, LEFT_OUT, localToday, nextMonday } from "../model/scheduleTemplate";
import { useTemplatesStore } from "../state/templatesStore";
import { useTemplateDialogStore } from "../state/templateDialogStore";
import { hasUnsavedWork, useSheetStore } from "../store/sheetStore";
import { InsertTaskTemplateDialog, SaveTaskTemplateDialog } from "./TaskTemplateDialogs";
import { useT } from "../i18n";

const dim = { color: "var(--text-dim)", fontSize: 10, lineHeight: 1.4 } as const;
const heading = {
  fontSize: 10,
  color: "var(--text-dim)",
  textTransform: "uppercase",
  letterSpacing: 0.4,
  margin: "8px 0 3px",
} as const;

type FilterTab = "all" | "system" | "design" | "workbook" | "schedule" | "board" | "network" | "saved";

const FILTER_TABS: readonly { id: FilterTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "system", label: "Project Systems" },
  { id: "design", label: "Design Phase" },
  { id: "workbook", label: "5D Workbooks" },
  { id: "schedule", label: "Schedules" },
  { id: "board", label: "Boards" },
  { id: "network", label: "Network & Flow" },
  { id: "saved", label: "Your Templates" },
];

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
        <input
          aria-label={`New name for ${choice.name}`}
          value={name}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={own(commit, cancel)}
          style={{ width: 150 }}
        />
        <button type="button" className="btn" onClick={commit}>
          Save
        </button>
        <button type="button" className="tool" onClick={cancel}>
          Cancel
        </button>
      </span>
    );
  }
  if (mode === "delete") {
    return (
      <span style={{ display: "flex", gap: 4, alignItems: "center" }} onClick={(e) => e.preventDefault()}>
        <span style={{ fontSize: 10, color: "var(--danger)" }}>Delete it?</span>
        <button
          type="button"
          className="tool"
          data-template-confirm-delete={choice.id}
          onClick={() => run("template.delete", { template: choice.id })}
        >
          Delete
        </button>
        <button type="button" className="tool" onClick={() => setMode("idle")}>
          Keep
        </button>
      </span>
    );
  }
  return (
    <span style={{ display: "flex", gap: 4 }} onClick={(e) => e.preventDefault()}>
      <button type="button" className="tool" title={`Rename ${choice.name}`} onClick={() => setMode("rename")}>
        Rename
      </button>
      <button
        type="button"
        className="tool"
        title={`Delete ${choice.name}`}
        data-template-delete={choice.id}
        onClick={() => setMode("delete")}
      >
        Delete
      </button>
    </span>
  );
}

interface UnifiedChoice {
  id: string;
  name: string;
  source: "template" | "preset";
  kind: "blank" | "starter" | "saved" | "preset";
  group: FilterTab;
  description: string;
  rows: number;
  scheduleEnabled: boolean;
  defaultView: PresetInitialView;
  badges: readonly string[];
  rawChoice?: TemplateChoice;
}

export function NewScheduleDialog({ onClose }: { onClose: () => void }) {
  const saved = useTemplatesStore((s) => s.templates);
  const templateList = useMemo(() => templateChoices(), [saved]);
  const unsaved = useSheetStore((s) => s.documentOpen && hasUnsavedWork(s));
  const { t, tr } = useT();
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [chosen, setChosen] = useState("blank");
  const [start, setStart] = useState(() => nextMonday(localToday()));
  const [name, setName] = useState("");
  const [initialView, setInitialView] = useState<"auto" | PresetInitialView>("auto");
  const [error, setError] = useState<string | null>(null);

  const allItems = useMemo<UnifiedChoice[]>(() => {
    const items: UnifiedChoice[] = [];
    for (const c of templateList) {
      if (c.kind === "blank") {
        items.push({
          id: c.id,
          name: c.name,
          source: "template",
          kind: "blank",
          group: "schedule",
          description: c.description,
          rows: 0,
          scheduleEnabled: true,
          defaultView: "grid",
          badges: ["Grid + Gantt"],
          rawChoice: c,
        });
      }
    }
    for (const p of PROJECT_PRESETS) {
      const group: FilterTab =
        p.category === "system" || p.category === "dashboard"
          ? "system"
          : p.category === "design"
            ? "design"
            : p.category === "workbook"
              ? "workbook"
              : p.category === "board"
                ? "board"
                : "network";
      items.push({
        id: p.id,
        name: p.name,
        source: "preset",
        kind: "preset",
        group,
        description: p.description,
        rows: 0,
        scheduleEnabled: p.scheduleEnabled,
        defaultView: p.defaultView,
        badges: p.badges,
      });
    }
    for (const c of templateList) {
      if (c.kind === "starter") {
        items.push({
          id: c.id,
          name: c.name,
          source: "template",
          kind: "starter",
          group: "schedule",
          description: c.description,
          rows: c.rows,
          scheduleEnabled: true,
          defaultView: "grid",
          badges: [`${c.rows} rows`, "Construction"],
          rawChoice: c,
        });
      }
    }
    for (const c of templateList) {
      if (c.kind === "saved") {
        items.push({
          id: c.id,
          name: c.name,
          source: "template",
          kind: "saved",
          group: "saved",
          description: c.description,
          rows: c.rows,
          scheduleEnabled: true,
          defaultView: "grid",
          badges: c.rows > 0 ? [`${c.rows} rows`, "Saved"] : ["Saved"],
          rawChoice: c,
        });
      }
    }
    return items;
  }, [templateList]);

  const filteredItems = useMemo(() => {
    if (filterTab === "all") return allItems;
    if (filterTab === "design") {
      return allItems.filter(
        (i) => i.group === "design" || i.badges.some((b) => b.includes("30/60/90") || b === "Design Board"),
      );
    }
    return allItems.filter((i) => i.group === filterTab);
  }, [allItems, filterTab]);

  const pick = allItems.some((c) => c.id === chosen) ? chosen : "blank";
  const picked = allItems.find((c) => c.id === pick)!;

  const create = () => {
    const done = (r: { ok: boolean; error?: string; result?: unknown }) => {
      const err = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
      if (err) setError(err);
      else onClose();
    };

    if (picked.source === "preset") {
      void conductor
        .dispatch("project.newFromPreset", {
          preset: pick,
          ...(picked.scheduleEnabled ? { start } : {}),
          ...(name.trim() ? { name: name.trim() } : {}),
          initialView,
          ...(unsaved ? { replaceUnsaved: true } : {}),
        })
        .then(done);
      return;
    }

    void conductor
      .dispatch("file.newFromTemplate", {
        template: pick,
        start,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(initialView !== "auto" ? { initialView } : {}),
        ...(unsaved ? { replaceUnsaved: true } : {}),
      })
      .then(done);
  };

  const renderChoice = (c: UnifiedChoice) => (
    <label
      key={c.id}
      data-template-choice={c.id}
      data-template-kind={c.kind}
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        padding: "6px 7px",
        borderRadius: 5,
        cursor: "pointer",
        border: pick === c.id ? "1px solid var(--accent)" : "1px solid transparent",
        background: pick === c.id ? "color-mix(in srgb, var(--accent) 12%, transparent)" : undefined,
      }}
    >
      <input
        type="radio"
        name="new-schedule-template"
        checked={pick === c.id}
        onChange={() => (setChosen(c.id), setError(null))}
        style={{ marginTop: 2 }}
      />
      <span style={{ flex: "1 1 auto", minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text)" }}>{tr(c.name)}</span>
          {c.badges.map((badge) => (
            <span
              key={badge}
              style={{
                fontSize: 9,
                padding: "0 5px",
                borderRadius: 999,
                border: "1px solid var(--border)",
                color: "var(--text-dim)",
                background: "var(--bg-panel)",
              }}
            >
              {badge}
            </span>
          ))}
        </span>
        {c.description && <span style={{ ...dim, display: "block", marginTop: 2 }}>{c.description}</span>}
      </span>
      {c.rawChoice?.kind === "saved" && <SavedActions choice={c.rawChoice} onError={setError} />}
    </label>
  );

  const visibleShipped = filteredItems.filter((i) => i.kind !== "saved");
  const visibleSaved = filteredItems.filter((i) => i.kind === "saved");

  return (
    <Dialog
      title={t("newDialog.title")}
      className="modal-new-project"
      onConfirm={create}
      onCancel={onClose}
      confirmLabel={unsaved ? t("newDialog.create") : t("newDialog.create")}
      error={error}
    >
      <div style={{ width: "100%", minWidth: 0, overflowX: "hidden" }}>
        <div
          role="tablist"
          aria-label="Filter template categories"
          style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 8 }}
        >
          {FILTER_TABS.map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilterTab(tab.id)}
                style={{
                  fontSize: 11,
                  padding: "3px 8px",
                  borderRadius: 999,
                  border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
                  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent",
                  color: active ? "var(--text)" : "var(--text-dim)",
                  cursor: "pointer",
                }}
              >
                {tr(tab.label)}
              </button>
            );
          })}
        </div>

        <div
          role="radiogroup"
          aria-label="Start from"
          data-surface="new-schedule"
          style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: "48vh", overflowY: "auto", overflowX: "hidden", paddingRight: 4 }}
        >
          {visibleShipped.length > 0 && (
            <>
              <div style={heading}>Start from</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(360px, 100%), 1fr))", gap: 6 }}>
                {visibleShipped.map(renderChoice)}
              </div>
            </>
          )}
          {(filterTab === "all" || filterTab === "saved") && (
            <>
              <div style={heading}>Your templates</div>
              {visibleSaved.length === 0 ? (
                <div style={{ ...dim, padding: "2px 4px" }}>
                  None yet. Use File ▸ Save as template… on a schedule to add one here.
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(360px, 100%), 1fr))", gap: 6 }}>
                  {visibleSaved.map(renderChoice)}
                </div>
              )}
            </>
          )}
        </div>

        <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
          <DialogField label={t("newDialog.projectName")}>
            <input
              type="text"
              aria-label={t("newDialog.projectName")}
              value={name}
              placeholder={picked.kind === "blank" ? tr("Schedule") : tr(picked.name)}
              onChange={(e) => (setName(e.target.value), setError(null))}
              style={{ flex: "1 1 auto", minWidth: 0 }}
            />
          </DialogField>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8 }}>
            <DialogField
              label={t("newDialog.startDate")}
              hint={
                picked.scheduleEnabled
                  ? "Every date shifts with start"
                  : t("newDialog.noDateHint")
              }
            >
              <input
                type="date"
                aria-label={t("newDialog.startDate")}
                value={start}
                disabled={!picked.scheduleEnabled}
                onChange={(e) => (setStart(e.target.value), setError(null))}
              />
            </DialogField>
            <DialogField label={t("newDialog.openInView")}>
              <Select
                ariaLabel={t("newDialog.openInView")}
                value={initialView}
                onChange={(v) => setInitialView(v as "auto" | PresetInitialView)}
                options={[
                  { value: "auto", label: `${t("common.default")} (${picked.defaultView})` },
                  { value: "grid", label: `${tr("Grid")} + ${tr("Gantt")}` },
                  { value: "board", label: tr("Board") },
                  { value: "network", label: tr("Network diagram") },
                  { value: "calendar", label: tr("Calendar") },
                  { value: "dashboard", label: tr("Dashboard") },
                ]}
              />
            </DialogField>
          </div>
        </div>
        {unsaved && (
          <p style={{ fontSize: 11, color: "var(--danger)", margin: "6px 0 0" }}>
            The open schedule has unsaved changes. Creating a new one discards them.
          </p>
        )}
      </div>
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
      .dispatch("template.save", {
        name,
        ...(description.trim() ? { description } : {}),
        ...(clash ? { replace: true } : {}),
      })
      .then((r) => {
        const err = !r.ok ? r.error : (r.result as { error?: string } | null)?.error;
        if (err) setError(err);
        else onClose();
      });
  };

  return (
    <Dialog
      title="Save as template"
      onConfirm={save}
      onCancel={onClose}
      confirmLabel={clash ? "Replace template" : "Save template"}
      error={error ?? (name.trim() ? null : "A template needs a name.")}
    >
      <div data-surface="save-template">
        <DialogField label="Template name">
          <input
            type="text"
            aria-label="Template name"
            value={name}
            onChange={(e) => (setName(e.target.value), setError(null))}
            style={{ flex: "1 1 auto" }}
          />
        </DialogField>
        <DialogField label="Description">
          <input
            type="text"
            aria-label="Description"
            value={description}
            placeholder="What it is for"
            onChange={(e) => setDescription(e.target.value)}
            style={{ flex: "1 1 auto" }}
          />
        </DialogField>
        {clash && (
          <p style={{ fontSize: 11, color: "var(--danger)", margin: "4px 0" }}>
            A template called “{clash.name}” exists. Saving replaces it.
          </p>
        )}
        <p style={{ ...dim, margin: "6px 0 2px" }}>
          Saved in this workspace, ready for File ▸ New…. Later edits to this schedule do not change it.
        </p>
        <div style={heading}>Kept</div>
        <ul style={{ ...dim, margin: 0, paddingLeft: 16 }}>
          {KEPT.map((k) => (
            <li key={k}>{k}</li>
          ))}
        </ul>
        <div style={heading}>Left out</div>
        <ul style={{ ...dim, margin: 0, paddingLeft: 16 }}>
          {LEFT_OUT.map((k) => (
            <li key={k}>{k}</li>
          ))}
        </ul>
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
