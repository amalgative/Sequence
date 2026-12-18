/**
 * Settings ▸ Grid ▸ New sheets (`spec.md` §18.2.1, §2.4 column sets & ROADMAP 6.18).
 *
 * Manages reusable workspace Column Sets (save from active sheet, apply onto any
 * sheet without overwriting conflicts, delete) and Workspace Standards bundles
 * (`.amstd`: Column Sets, Custom Named Styles, Workspace Profiles, and Output
 * Templates).
 */

import { useRef, useState } from "react";
import { useColumnSetsStore } from "../state/columnSetsStore";
import { useNamedStylesStore } from "../state/namedStylesStore";
import { useOutputStore } from "../state/outputStore";
import { useProfilesStore } from "../state/profilesStore";
import { useSheetStore } from "../store/sheetStore";
import { conductor } from "../conductor/actions";
import { saveArtifact, ARTIFACT_FORMATS } from "../platform/exportFile";
import { heading, hint, label, metaBtn } from "./settingsType";
import { specRef } from "./specRef";
import { useT } from "../i18n";

const rowStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  flexWrap: "wrap",
  padding: "8px 0",
  borderBottom: "1px solid var(--border)",
};

export function ColumnSetsSettings() {
  const { tr } = useT();
  const sets = useColumnSetsStore((s) => s.sets);
  const customStylesCount = useNamedStylesStore((s) => s.custom.length);
  const profilesCount = useProfilesStore((s) => s.profiles.length);
  const templatesCount = useOutputStore((s) => s.templates.length);
  const sheetName = useSheetStore((s) => s.sheet.name);
  const [nameDraft, setNameDraft] = useState("");
  const [descDraft, setDescDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const setFileRef = useRef<HTMLInputElement>(null);

  const report = (text: string, err = false) => {
    setStatus(text);
    setIsError(err);
  };

  const handleSave = async () => {
    const clean = nameDraft.trim() || `${sheetName} columns`;
    const res = await conductor.dispatch("columnSet.save", {
      name: clean,
      description: descDraft.trim() || undefined,
    });
    if (!res.ok) {
      report(res.error ?? tr("Could not save column set."), true);
      return;
    }
    const payload = res.result as { error?: string; name?: string; columns?: number };
    if (payload.error) {
      report(payload.error, true);
      return;
    }
    setNameDraft("");
    setDescDraft("");
    report(`${tr("Saved column set")} "${payload.name ?? clean}" (${payload.columns ?? 0}).`);
  };

  const handleApply = async (setId: string, setName: string) => {
    const res = await conductor.dispatch("columnSet.apply", { setId });
    if (!res.ok) {
      report(res.error ?? tr("Could not apply column set."), true);
      return;
    }
    const r = res.result as {
      error?: string;
      added?: string[];
      skipped?: string[];
      conflicts?: { name: string }[];
    };
    if (r.error) {
      report(r.error, true);
      return;
    }
    const added = r.added?.length ?? 0;
    const skipped = r.skipped?.length ?? 0;
    const conflicts = r.conflicts?.length ?? 0;
    report(
      `${tr("Applied")} "${setName}": ${added} ${tr("added")}, ${skipped} ${tr("skipped")}${
        conflicts > 0 ? `, ${conflicts} ${tr("conflicts")}` : ""
      }.`,
    );
  };

  const handleExportStandards = async () => {
    const res = await conductor.dispatch("standards.export", {});
    if (!res.ok) {
      report(res.error ?? tr("Could not export workspace standards."), true);
      return;
    }
    const payload = res.result as { filename: string; json: string; counts: Record<string, number> };
    try {
      await saveArtifact({
        defaultName: payload.filename,
        data: new Blob([payload.json], { type: "application/json" }),
        mime: "application/json",
        format: { label: "Sequence Workspace Standards", extensions: ["amstd", "json"] },
        title: "Export workspace standards",
      });
      report(
        `${tr("Exported workspace standards")} (${payload.counts.columnSets ?? 0} ${tr("column sets")}, ${payload.counts.namedStyles ?? 0} ${tr("named styles")}, ${payload.counts.profiles ?? 0} ${tr("profiles")}).`,
      );
    } catch (e) {
      report(e instanceof Error ? e.message : tr("Could not export workspace standards."), true);
    }
  };

  const handleImportStandards = async (file: File) => {
    const text = await file.text();
    const res = await conductor.dispatch("standards.import", { json: text });
    if (!res.ok) {
      report(res.error ?? tr("Could not import workspace standards."), true);
      return;
    }
    const r = res.result as { error?: string; imported?: Record<string, number>; skipped?: number };
    if (r.error) {
      report(r.error, true);
      return;
    }
    const imp = r.imported ?? {};
    report(
      `${tr("Imported standards")}: ${imp.columnSets ?? 0} ${tr("column sets")}, ${imp.namedStyles ?? 0} ${tr("named styles")}, ${imp.profiles ?? 0} ${tr("profiles")}, ${imp.outputTemplates ?? 0} ${tr("templates")}.`,
    );
  };

  return (
    <div data-settings-surface="columnSets">
      <div style={{ ...hint, marginBottom: 10 }}>
        {tr("Save custom columns from any schedule as a reusable Column Set")}{specRef("§2.4")}
        {tr(" to start new sheets quickly or bring team standards across workspaces.")}
      </div>

      <div style={heading}>{tr("Save active sheet columns")}</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12, alignItems: "center" }}>
        <input
          type="text"
          value={nameDraft}
          placeholder={`${tr("Set name")} (${sheetName})`}
          aria-label={tr("Column set name")}
          onChange={(e) => setNameDraft(e.target.value)}
          style={{
            flex: "1 1 160px",
            minWidth: 120,
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            color: "var(--text)",
            font: "inherit",
            fontSize: 12,
            padding: "4px 8px",
          }}
        />
        <input
          type="text"
          value={descDraft}
          placeholder={tr("Description (optional)")}
          aria-label={tr("Column set description")}
          onChange={(e) => setDescDraft(e.target.value)}
          style={{
            flex: "1 1 160px",
            minWidth: 120,
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            color: "var(--text)",
            font: "inherit",
            fontSize: 12,
            padding: "4px 8px",
          }}
        />
        <button type="button" style={metaBtn} data-colset-save onClick={() => void handleSave()}>
          {tr("Save from active sheet")}
        </button>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
        <div style={{ ...heading, marginBottom: 0 }}>{tr("Saved column sets")}</div>
        <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            style={metaBtn}
            data-colset-export-json
            disabled={sets.length === 0}
            onClick={() => {
              void saveArtifact({
                defaultName: "amalgative-column-sets.json",
                data: JSON.stringify({ sets }, null, 2),
                mime: "application/json",
                format: ARTIFACT_FORMATS.json,
                title: "Export column sets",
              });
              report(`${tr("Exported column sets JSON")} (${sets.length}).`);
            }}
          >
            {tr("Export JSON…")}
          </button>
          <button
            type="button"
            style={metaBtn}
            data-colset-import-json
            onClick={() => setFileRef.current?.click()}
          >
            {tr("Import JSON…")}
          </button>
          <input
            ref={setFileRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              void (async () => {
                const text = await f.text();
                const res = await useColumnSetsStore.getState().importSetsJson(text, { replace: false });
                if (res.error) report(res.error, true);
                else report(`${tr("Imported column sets")}: ${res.imported}${res.skipped > 0 ? ` (${res.skipped} ${tr("skipped")})` : ""}.`);
              })();
            }}
          />
        </div>
      </div>
      {sets.length === 0 ? (
        <div style={{ ...hint, marginBottom: 14 }}>
          {tr("No saved column sets yet. Save custom columns from the current schedule above.")}
        </div>
      ) : (
        <div style={{ marginBottom: 14 }}>
          {sets.map((cs) => (
            <div key={cs.id} style={rowStyle} data-colset-row={cs.id}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={label}>{cs.name}</div>
                <div style={hint}>
                  {cs.columns.length} {tr("columns")}
                  {cs.description ? ` · ${cs.description}` : ""}
                </div>
              </div>
              <button
                type="button"
                style={metaBtn}
                data-colset-apply={cs.id}
                onClick={() => void handleApply(cs.id, cs.name)}
              >
                {tr("Apply to sheet")}
              </button>
              <button
                type="button"
                style={metaBtn}
                data-colset-duplicate={cs.id}
                onClick={() => {
                  void (async () => {
                    const copy = await useColumnSetsStore.getState().duplicate(cs.id);
                    if (copy) report(`${tr("Duplicated column set")} "${copy.name}".`);
                    else report(tr("Could not duplicate column set."), true);
                  })();
                }}
              >
                {tr("Duplicate")}
              </button>
              <button
                type="button"
                style={metaBtn}
                data-colset-delete={cs.id}
                aria-label={`${tr("Delete")} ${cs.name}`}
                onClick={() => {
                  void conductor.dispatch("columnSet.delete", { setId: cs.id });
                  report(`${tr("Deleted column set")} "${cs.name}".`);
                }}
              >
                {tr("Delete")}
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={heading}>{tr("Workspace Standards (.amstd)")}</div>
      <div style={{ ...hint, marginBottom: 8 }}>
        {sets.length} {tr("column sets")} · {customStylesCount} {tr("custom styles")} · {profilesCount}{" "}
        {tr("profiles")} · {templatesCount} {tr("output templates")}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" style={metaBtn} data-standards-export onClick={() => void handleExportStandards()}>
          {tr("Export standards (.amstd)")}
        </button>
        <button
          type="button"
          style={metaBtn}
          data-standards-import
          onClick={() => fileRef.current?.click()}
        >
          {tr("Import standards (.amstd)")}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".amstd,.json,application/json"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void handleImportStandards(f);
          }}
        />
      </div>

      {status && (
        <div
          role="status"
          data-colsets-status
          style={{
            ...hint,
            marginTop: 10,
            color: isError ? "var(--danger)" : "var(--text)",
          }}
        >
          {status}
        </div>
      )}
    </div>
  );
}
