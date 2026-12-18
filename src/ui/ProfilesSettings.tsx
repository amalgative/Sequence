/**
 * Settings ▸ General ▸ Profiles — `spec.md` §18.2.1's row, §18.3's clause.
 *
 * ⚠⚠ **This is the surface `ProfileSelect` has been pointing at.** Its caption
 * has said "rename in Settings ▸ Profiles" since profiles shipped, and the
 * section did not exist: `profilesStore.rename` and `.remove` were built, typed
 * and called by nothing, so a profile auto-named `Profile 1` could never be
 * given a real name by any route in the product.
 *
 * ⚠ **Naming and deleting both happen IN THE PAGE, never through `prompt()` or
 * `confirm()`.** That is the whole reason the defect existed — `ProfileSelect`
 * auto-names precisely because "the native prompt is unreliable in the Tauri
 * webview" — and a section that reintroduced the native dialog to fix it would
 * fail in the shell it was built for. Delete is a two-step button for the same
 * reason: it needs a confirmation that cannot be a `confirm()`.
 *
 * ⚠ **The two kinds are listed separately and the shipped ones come first.**
 * §18.3: "a person may always get back to the shipped set", and a shipped set
 * below twelve of your own is not one you can get back to. They apply through
 * `applyBuiltin` (layout only); saved profiles apply through `apply` (settings
 * and layout) — `builtinProfiles.ts` records why those must stay separate.
 */

import { useRef, useState } from "react";
import { useProfilesStore } from "../state/profilesStore";
import { BUILTIN_PROFILES } from "../state/builtinProfiles";
import { heading, hint, label, metaBtn } from "./settingsType";
import { specRef } from "../specRef";
import { useT } from "../i18n";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";

/**
 * ⚠ `flexWrap` was load-bearing when Settings lived in the rail: the drawer was
 * ~260px and driving showed the shipped profiles' descriptions breaking to one
 * word per line with `Apply` crushed beside them. **Settings is a modal since
 * 2026-08-30 and the pressure is gone, but the wrap stays** — it costs nothing
 * at 820px and this surface is reachable from a search hit as well as from the
 * tab, so a narrower future container would re-create the same squeeze.
 */
const row: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  flexWrap: "wrap",
  padding: "8px 0",
  borderBottom: "1px solid var(--border)",
};
const btn = metaBtn;

export function ProfilesSettings() {
  const profiles = useProfilesStore((s) => s.profiles);
  const activeProfileId = useProfilesStore((s) => s.activeProfileId);

  /**
   * In-progress renames, keyed by id.
   *
   * ⚠ Kept out of the store deliberately. Every keystroke committed straight to
   * `rename` would write an empty name the moment somebody selected all and
   * typed — and the store treats an empty name as "keep the old one", so the
   * field would fight the person editing it.
   */
  const { tr } = useT();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [profileStatus, setProfileStatus] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const exportProfiles = async () => {
    const json = useProfilesStore.getState().exportProfilesJson();
    const ok = await saveArtifact({
      defaultName: "amalgative-sequence-profiles.json",
      data: json,
      mime: "application/json",
      format: ARTIFACT_FORMATS.json,
      title: tr("Export workspace profiles JSON"),
    });
    if (ok) setProfileStatus(tr("Exported profiles JSON."));
  };

  const importProfiles = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    const res = useProfilesStore.getState().importProfilesJson(text);
    if (res.error) {
      setProfileStatus(res.error);
      return;
    }
    setProfileStatus(
      tr(`Imported ${res.imported} profile(s)${res.skipped > 0 ? ` (${res.skipped} skipped)` : ""}.`),
    );
  };

  const nameOf = (id: string, saved: string) => drafts[id] ?? saved;

  const commitRename = (id: string, saved: string) => {
    const next = (drafts[id] ?? "").trim();
    setDrafts((d) => {
      const { [id]: _dropped, ...rest } = d;
      return rest;
    });
    // ⚠ An empty or unchanged name is a no-op, not a rename to "". The field
    // reverts to what is stored, which is what the store would have kept anyway.
    if (!next || next === saved) return;
    useProfilesStore.getState().rename(id, next);
  };

  const save = () => {
    const name = newName.trim();
    if (!name) return;
    useProfilesStore.getState().saveCurrent(name);
    setNewName("");
  };

  return (
    <div>
      <div style={{ ...hint, marginBottom: 10 }}>
        A profile is a named bundle of your settings and your workspace layout
        {specRef("§18.3")}. It is personal, and it carries no project data and no
        permissions — switching profile changes what you are looking at, never
        what you may see.
      </div>

      <div style={{ ...heading, marginTop: 4 }}>
        Shipped
      </div>
      {BUILTIN_PROFILES.map((p) => (
        <div key={p.id} style={row}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={label}>
              {p.name}
              {p.id === activeProfileId && <span style={{ ...hint, marginLeft: 6 }}>· active</span>}
            </div>
            <div style={hint}>{p.description}</div>
          </div>
          <button
            style={btn}
            aria-label={`Apply ${p.name}`}
            onClick={() => useProfilesStore.getState().applyBuiltin(p.id)}
          >
            Apply
          </button>
        </div>
      ))}
      <div style={{ ...hint, marginTop: 4 }}>
        Shipped profiles change the layout only — your theme, units and other
        preferences are left alone, and they cannot be renamed or deleted.
      </div>

      <div style={{ ...heading, marginTop: 18 }}>
        Saved
      </div>
      {profiles.length === 0 && (
        <div style={{ ...hint, padding: "8px 0" }}>
          None yet. Set the app up the way you want it, then save it below.
        </div>
      )}
      {profiles.map((p) => (
        <div key={p.id} style={row}>
          <input
            type="text"
            aria-label={`Name of ${p.name}`}
            value={nameOf(p.id, p.name)}
            onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
            onBlur={() => commitRename(p.id, p.name)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                setDrafts((d) => {
                  const { [p.id]: _dropped, ...rest } = d;
                  return rest;
                });
              }
            }}
            // ⚠ A wrapping row needs a floor, not `minWidth: 0` — otherwise the
            // name field is the thing that collapses when the buttons wrap.
            style={{ flex: "1 1 120px", minWidth: 96, font: "inherit", fontSize: 12, padding: "2px 6px" }}
          />
          {p.id === activeProfileId && <span style={hint}>active</span>}
          <button style={btn} aria-label={`Apply ${p.name}`} onClick={() => useProfilesStore.getState().apply(p.id)}>
            Apply
          </button>
          <button
            style={btn}
            aria-label={`Update ${p.name} from the current setup`}
            title="Overwrite this profile with the settings and layout in force now"
            onClick={() => useProfilesStore.getState().overwrite(p.id)}
          >
            Update
          </button>
          {confirmingDelete === p.id ? (
            <>
              <button
                style={{ ...btn, color: "var(--danger, #e5534b)" }}
                aria-label={`Confirm delete ${p.name}`}
                onClick={() => {
                  useProfilesStore.getState().remove(p.id);
                  setConfirmingDelete(null);
                }}
              >
                Delete?
              </button>
              <button style={btn} aria-label={`Cancel deleting ${p.name}`} onClick={() => setConfirmingDelete(null)}>
                Cancel
              </button>
            </>
          ) : (
            <button style={btn} aria-label={`Delete ${p.name}`} onClick={() => setConfirmingDelete(p.id)}>
              Delete
            </button>
          )}
        </div>
      ))}

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 14 }}>
        <input
          type="text"
          aria-label="Name for a new profile"
          placeholder="Name a new profile…"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
          }}
          style={{ flex: "1 1 120px", minWidth: 96, font: "inherit", fontSize: 12, padding: "3px 8px" }}
        />
        <button
          style={btn}
          aria-label="Save current setup as a profile"
          disabled={!newName.trim()}
          onClick={save}
        >
          Save current setup
        </button>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
        <button
          type="button"
          style={btn}
          data-profiles-export-json=""
          disabled={profiles.length === 0}
          onClick={() => void exportProfiles()}
        >
          {tr("Export profiles…")}
        </button>
        <button
          type="button"
          style={btn}
          data-profiles-import-json=""
          onClick={() => importRef.current?.click()}
        >
          {tr("Import profiles…")}
        </button>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.currentTarget.value = "";
            void importProfiles(file);
          }}
        />
        {profileStatus && (
          <span role="status" data-profiles-status="" style={{ ...hint, color: "var(--accent)" }}>
            {profileStatus}
          </span>
        )}
      </div>
      <div style={{ ...hint, marginTop: 4 }}>
        Saves your settings and your layout as they are right now. Everything
        here is also a command — search the palette for “profile”.
      </div>
    </div>
  );
}
