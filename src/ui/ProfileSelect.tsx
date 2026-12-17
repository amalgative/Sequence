import { useProfilesStore } from "../state/profilesStore";
import { BUILTIN_PROFILES, builtinProfileById } from "../state/builtinProfiles";
import { Select } from "../common/Select";
import { ViewIcon } from "./icons";
import { useT } from "../i18n";

const SAVE_PROFILE = "__save_profile__";

/**
 * Workspace-profile quick-switch (lives at the far right of the menu bar).
 * Picking a profile applies it; the sentinel option saves the current settings
 * as a new profile (auto-named — the native prompt is unreliable in the Tauri
 * webview; rename in Settings ▸ Profiles).
 *
 * ⚠ **That last clause was a promise to nowhere until §18.2.1's General ▸
 * Profiles was built.** The section did not exist, `profilesStore.rename` had no
 * caller, and so a profile auto-named here was named that permanently. It is now
 * a real place: `ProfilesSettings.tsx`, which also names the whole lifecycle as
 * conductor actions (`workspace.saveProfile` and the rest) so none of it is
 * reachable only by clicking — invariant 9.
 *
 * §18.3's two shipped profiles are listed FIRST and always, above whatever the
 * person has saved — "a person may always get back to the shipped set", and a
 * shipped set you have to scroll past your own twelve profiles to find is not
 * one you can get back to. They route to `applyBuiltin`, which swaps layout only
 * (see `builtinProfiles.ts` for why settings are left alone).
 */
export function ProfileSelect() {
  const { tr } = useT();
  const profiles = useProfilesStore((s) => s.profiles);
  const activeProfileId = useProfilesStore((s) => s.activeProfileId);
  const activeProfile = profiles.find((p) => p.id === activeProfileId);
  const activeBuiltin = activeProfileId ? builtinProfileById(activeProfileId) : undefined;
  const onPick = (id: string) => {
    if (id === SAVE_PROFILE) {
      useProfilesStore.getState().saveCurrent(`Profile ${profiles.length + 1}`);
      return;
    }
    if (builtinProfileById(id)) {
      useProfilesStore.getState().applyBuiltin(id);
      return;
    }
    useProfilesStore.getState().apply(id);
  };
  return (
    <Select
      value={activeProfileId ?? ""}
      buttonLabel={
        <span className="sb-profile-label">
          <ViewIcon id="profiles" />
          {tr(activeProfile?.name ?? activeBuiltin?.name ?? "Profile")}
        </span>
      }
      tooltip={tr("Workspace profiles")}
      tooltipPlacement="bottom"
      ariaLabel={tr("Workspace profiles")}
      options={[
        ...BUILTIN_PROFILES.map((p) => ({ value: p.id, label: tr(p.name) })),
        ...profiles.map((p) => ({ value: p.id, label: p.name })),
        { value: SAVE_PROFILE, label: tr("＋ Save current settings…") },
      ]}
      onChange={onPick}
    />
  );
}
