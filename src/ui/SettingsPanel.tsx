/**
 * Settings — `spec.md` §18.2, §18.2.1.
 *
 * Two levels: a group in the left rail, sections within it. That shape is
 * shared with Editor on purpose (`../../../SHARED_UI.md`); the contents are
 * Sequence's, and they come from `model/settingsTree.ts` so this file cannot
 * drift from what the schema actually holds — there is a test in both
 * directions.
 *
 * ⚠ **Every setting says where its value came from and offers a way back.**
 * §18.2: "set here, inherited from the workspace, or shipped default", and
 * reset means "inherit again". Today every setting is user-scope so there is
 * nothing to inherit from and the answer is only ever *set* or *default* — the
 * question is asked in the right shape so that adding workspace standards is a
 * new answer rather than a new concept.
 *
 * ⚠ **The sections §18.2.1 specifies but that have nothing to configure are
 * LISTED, not rendered as empty tabs.** An empty tab reading "coming soon" is
 * the wired-to-nothing switch in a different hat, and this product has shipped
 * that before.
 *
 * ⚠⚠ **A MODAL SINCE 2026-08-30, and it was a rail panel before that.** Draft
 * and Redline had both used `tokens.css`'s `.modal-*` shell from the start —
 * whose rules are literally commented "Settings modal" — while Sequence mounted
 * this inside the resizable rail. **That container was the reason the type was
 * flat**: a two-level tree, a search box, a group rail and a section strip
 * squeezed into a side column left 48 of 54 text elements at 11px with no
 * heading step, and no typography fixes a surface that is 260px wide. Container
 * first, then the scale.
 *
 * ⚠⚠ **`settings` STAYS in `panels/panels.ts` and therefore in `surface.json`,
 * and that is deliberate rather than an oversight.** `tools/surface.mjs` takes
 * the panel census from `PANELS.filter(stage === "shipped")`, and
 * `release.mjs` refuses a PATCH release whose public surface changed —
 * a REMOVAL being the thing that justifies a major bump. Nothing about this
 * change needs the id to go: `openPanel("settings")`, the ⚙ in the rail, the
 * `settings.open` action and a saved profile's rail order all still name the
 * same surface. **Only where it renders moved.** The panel id is the contract;
 * the container is not, and confusing the two would have cost a version bump
 * for a layout change.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { useSearchStore } from "../state/searchStore";
import { LicensePanel } from "../licensing/ui/LicensePanel";
import { sequenceHost } from "../licensing/sequenceHost";
import { useSettingsStore } from "../state/settingsStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import {
  PLANNED_SECTIONS,
  provenanceOf,
  readSetting,
  searchSettings,
  searchSurfaces,
  SETTINGS_TREE,
  writeSetting,
  type SettingDef,
  type SettingSurface,
} from "../model/settingsTree";
import { Select } from "../common/Select";
import { Toggle } from "../common/Toggle";
import { ProfilesSettings } from "./ProfilesSettings";
import { explainScope, resolveScope } from "../model/settingScope";
import { useWorkspaceSettingsStore } from "../state/workspaceSettingsStore";
import { useSheetStore } from "../store/sheetStore";
import { ShortcutsSettings } from "./ShortcutsSettings";
import { UpdatesSettings } from "./UpdatesSettings";
import { OutputTemplatesSettings } from "./OutputTemplatesSettings";
import { CalendarLibrarySettings } from "./CalendarLibrarySettings";
import { ColumnSetsSettings } from "./ColumnSetsSettings";
import { useSecretsStore } from "../state/secretsStore";
import { useCollabStore } from "../state/collabStore";
import { deriveRemoteMcpUrl, probeRemoteMcp } from "../engine/remoteMcpClient";
import { heading, hint, label, meta, metaBtn } from "./settingsType";
import { specRef } from "./specRef";
import { takeSettingsSection } from "../state/settingsTarget";
import { useT } from "../i18n";
import { conductor } from "../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";

/**
 * The bespoke sections — §18.2.1's rows that are not lists of settings.
 *
 * ⚠ The `switch` is exhaustive over `SettingSurface`, so adding a surface to the
 * model without rendering it here is a TYPE error rather than a blank tab. That
 * is the whole reason the model names a surface instead of carrying a component:
 * the compiler gets to check that the two agree.
 *
 * ⚠⚠ **The `never` assignment is what makes that true, and it was not free.**
 * This repo does not set `noImplicitReturns`, so a `switch` that simply ran out
 * of cases would return `undefined` and compile clean — the sentence above was
 * written before it was checked, and was false until this line existed. Verified
 * by adding a second surface and watching `tsc` fail.
 */
function AiSecretsSettings() {
  const provider = useSettingsStore((s) => s.settings.ai.provider);
  const keyId = `ai.${provider}`;
  const stored = useSecretsStore((s) => s.apiKeys[keyId] ?? "");
  const sessionToken = useSecretsStore((s) => s.apiKeys["collab.sessionToken"] ?? "");
  const setKey = useSecretsStore((s) => s.setKey);
  const collabServerUrl = useCollabStore((s) => s.serverUrl);
  const [draft, setDraft] = useState(stored);
  const [savedNotice, setSavedNotice] = useState(false);
  const [mcpUrl, setMcpUrl] = useState(() => deriveRemoteMcpUrl(collabServerUrl));
  const [mcpToken, setMcpToken] = useState("");
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpStatus, setMcpStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setDraft(stored);
    setSavedNotice(false);
  }, [keyId, stored]);

  useEffect(() => {
    if (collabServerUrl && !mcpUrl) {
      setMcpUrl(deriveRemoteMcpUrl(collabServerUrl));
    }
  }, [collabServerUrl, mcpUrl]);

  const testRemoteMcp = async () => {
    setMcpBusy(true);
    setMcpStatus(null);
    try {
      const res = await probeRemoteMcp({ url: mcpUrl, token: mcpToken.trim() || sessionToken });
      if (res.ok) {
        const names = res.tools.map((t) => t.name).join(", ") || "none";
        setMcpStatus({
          ok: true,
          text: `Connected (${res.serverName ?? "MCP"} ${res.serverVersion ?? ""}) — tools: ${names}`.trim(),
        });
      } else {
        setMcpStatus({ ok: false, text: res.error ?? `Probe failed (${res.status})` });
      }
    } finally {
      setMcpBusy(false);
    }
  };

  return (
    <div style={{ marginBottom: 14, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-panel)" }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
        API key for {provider}
      </div>
      <div style={{ fontSize: 11, color: "var(--text-dim)", marginBottom: 8 }}>
        Stored locally on this device only — never written to schedule files, settings templates, or profiles.
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input
          type="password"
          aria-label="AI provider API key"
          placeholder={provider === "ollama" ? "Optional for local Ollama" : "Paste provider API key…"}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setSavedNotice(false);
          }}
          style={{
            flex: "1 1 auto",
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 3,
            color: "var(--text)",
            fontSize: 12,
            padding: "4px 8px",
          }}
        />
        <button
          type="button"
          onClick={() => {
            setKey(keyId, draft.trim());
            setSavedNotice(true);
          }}
          style={{
            padding: "4px 10px",
            fontSize: 12,
            borderRadius: 3,
            border: "1px solid var(--accent)",
            background: "color-mix(in srgb, var(--accent) 18%, transparent)",
            color: "var(--text)",
            cursor: "pointer",
          }}
        >
          Save key
        </button>
        {stored && (
          <button
            type="button"
            onClick={() => {
              setKey(keyId, "");
              setDraft("");
              setSavedNotice(false);
            }}
            style={{
              padding: "4px 10px",
              fontSize: 12,
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--text-dim)",
              cursor: "pointer",
            }}
          >
            Clear
          </button>
        )}
      </div>
      {savedNotice && (
        <div role="status" style={{ fontSize: 11, color: "var(--accent)", marginTop: 6 }}>
          Key saved locally.
        </div>
      )}
      <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
          Remote Collaboration MCP
        </div>
        <div style={{ fontSize: 11, color: "var(--text-dim)", marginBottom: 6 }}>
          Verify permission-checked HTTP MCP (`POST /mcp`) against an Amalgative Server room endpoint. Tokens here are session-only and never saved.
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <input
            type="url"
            aria-label="Remote MCP URL"
            placeholder="https://server.example.com/mcp"
            value={mcpUrl}
            onChange={(e) => setMcpUrl(e.target.value)}
            style={{
              flex: "1 1 200px",
              background: "var(--bg-input, transparent)",
              border: "1px solid var(--border)",
              borderRadius: 3,
              color: "var(--text)",
              fontSize: 12,
              padding: "4px 8px",
            }}
          />
          <input
            type="password"
            aria-label="Remote MCP bearer token"
            placeholder={sessionToken ? "Blank uses signed-in ams_… session" : "Session Bearer token…"}
            value={mcpToken}
            onChange={(e) => setMcpToken(e.target.value)}
            style={{
              flex: "1 1 150px",
              background: "var(--bg-input, transparent)",
              border: "1px solid var(--border)",
              borderRadius: 3,
              color: "var(--text)",
              fontSize: 12,
              padding: "4px 8px",
            }}
          />
          <button
            type="button"
            disabled={mcpBusy || !mcpUrl.trim()}
            onClick={() => void testRemoteMcp()}
            style={{
              padding: "4px 10px",
              fontSize: 12,
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--text)",
              cursor: mcpBusy ? "wait" : "pointer",
            }}
          >
            {mcpBusy ? "Testing…" : "Test Remote MCP"}
          </button>
        </div>
        {mcpStatus && (
          <div
            role="status"
            style={{
              fontSize: 11,
              marginTop: 6,
              color: mcpStatus.ok ? "var(--accent)" : "var(--danger)",
            }}
          >
            {mcpStatus.text}
          </div>
        )}
      </div>
    </div>
  );
}

function surfaceFor(surface: SettingSurface) {
  switch (surface) {
    case "profiles":
      return <ProfilesSettings />;
    case "shortcuts":
      return <ShortcutsSettings />;
    case "license":
      return <LicensePanel host={sequenceHost} />;
    // §18.2.1's "Updates, About". ⚠ The renderer is OURS (`ui/UpdatesSettings`);
    // the surface it draws is vendored from `amalgative-support/updater` and is
    // not editable here.
    case "updates":
      return <UpdatesSettings />;
    // §18.2.1's Output ▸ Templates. ⚠ The exhaustiveness below caught this the
    // moment the surface was named in the model and not here — which is the
    // docblock above being right rather than merely confident.
    case "outputTemplates":
      return <OutputTemplatesSettings />;
    case "calendarLibrary":
      return <CalendarLibrarySettings />;
    case "columnSets":
      return <ColumnSetsSettings />;
    case "aiSecrets":
      return <AiSecretsSettings />;
    default: {
      const unrendered: never = surface;
      throw new Error(`No surface rendered for ${String(unrendered)}`);
    }
  }
}

/**
 * ⚠ `onClose` is REQUIRED now and was optional before. As a rail panel this
 * could be dismissed by the ⚙ that opened it, so a missing handler only cost a
 * corner glyph. A modal with no way out is a trap, and an optional prop is a
 * trap the compiler will happily let you ship.
 */
/**
 * `A`, `A and B`, `A, B and C` — a list a sentence can contain.
 *
 * ⚠⚠ **FOUND BY DRIVING, 2026-08-31, and caused by a good change.** The absent
 * groups were joined with `", "` throughout, which reads acceptably at four
 * items — *"Grid, Scheduling, Output, Advanced are not groups in Settings
 * yet"* — and becomes a grammatical error the moment the list shrinks to two:
 * **"Output, Advanced are not groups"**. Building Grid and Scheduling shrank it.
 *
 * ⚠ The sentence already switched between *"is not a group"* and *"are not
 * groups"*, so it was always meant to read as prose; only the JOIN was missing.
 * ⚠⚠ **AND THE SENTENCE IS UNREACHABLE AS OF 2026-09-01 — DO NOT DELETE IT AS
 * DEAD.** Every group §18.2.1 names now exists in `SETTINGS_TREE`, so
 * `notYetGrouped` is empty and this line never renders; driving Settings will
 * not find it. **The branch is the additive half of the rule** — it comes back
 * the day the spec names a group the product does not have, which is the state
 * this panel spent months in. `andList` stays tested for the same reason.
 *
 * ⚠ **No test could have caught this** — the string is grammatical to a
 * matcher, correct in every state a count can describe, and wrong only to a
 * reader. It is the same class as the sentence that pointed "below" at a control
 * 253px above it.
 */
export function andList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  /**
   * ⚠⚠ **`settings` is now the EFFECTIVE object** — the user's values with §18.1's
   * workspace policy applied — and the panel must NOT write through it. Doing so
   * would bake a workspace value into the person's own settings the first time
   * they changed anything else on the row, so a firm dropping its policy would
   * leave everybody silently still on it.
   *
   * ⚠ So: READ `settings` (what applies, which is what a control should show),
   * WRITE `user` (their own). The two differ exactly when a workspace value wins,
   * which is the case §18.1 requires be visible anyway.
   */
  const settings = useSettingsStore((s) => s.settings);
  const userSettings = useSettingsStore((s) => s.user);
  const update = useSettingsStore((s) => s.update);
  /**
   * ⚠⚠ **Settings must not open on a group that has no settings in it.**
   * `SETTINGS_TREE[0]` is General, whose four sections — Profiles, Shortcuts,
   * Licence, Updates — are ALL bespoke surfaces, so the first thing a person
   * saw on opening Settings was a screen with nothing settable on it. Measured
   * on the running app: General holds **zero** `SettingDef`s.
   *
   * ⚠ **A rule, not a hardcoded "Interface".** It opens on the first group that
   * actually declares a setting, so if General ever gains one it goes back to
   * opening there without anybody remembering to change this. Falls back to the
   * first group if nothing anywhere declares a setting, which would be a much
   * larger problem than this.
   *
   * ⚠ §18.2.1 mandates the two-level shape — a group in the left rail, a strip
   * of sections within it — and says nothing about which group opens first.
   * **The shape is constrained; the entry point never was.**
   */
  const opening =
    SETTINGS_TREE.find((g) => g.sections.some((s) => (s.settings ?? []).length > 0)) ??
    SETTINGS_TREE[0];
  const openingSection =
    opening?.sections.find((s) => (s.settings ?? []).length > 0) ?? opening?.sections[0];

  // ROADMAP 2.9 — `keys.customize` asks for General ▸ Shortcuts; consumed once, on mount.
  const [target] = useState(takeSettingsSection);
  const [groupId, setGroupId] = useState(target?.group ?? opening?.id ?? "");
  const [sectionId, setSectionId] = useState(target?.section ?? openingSection?.id ?? "");
  const [modifiedOnly, setModifiedOnly] = useState(false);
  const [portabilityNote, setPortabilityNote] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  // §19 — a search result that jumps to a setting leaves its query here, taken once after mount.
  const [query, setQuery] = useState(() => useSearchStore.getState().settingsQuery ?? "");
  useEffect(() => {
    if (useSearchStore.getState().settingsQuery !== null) {
      useSearchStore.getState().takeSettingsQuery();
    }
  }, []);

  /**
   * Escape closes it — the affordance every other modal in the shell has.
   *
   * ⚠ **Capture phase, and it stops propagation.** The shell binds global
   * shortcuts on `window`; without this the same keystroke would close the
   * modal AND reach whatever Escape means to the grid underneath.
   *
   * ⚠ A `keydown` on the dialog element would be the tidier place and does not
   * work: the modal opens with focus still on the ⚙ in the rail, so the first
   * Escape after opening would go nowhere.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // ⚠ Only while Settings is the modal on top — `isTopModalNow`. Under the About box (opened from
      // the macOS system bar) this closed Settings and stopped the key, and the About box stayed up.
      // Returned BEFORE `stopPropagation`, so the key reaches the modal that is on top.
      if (!isTopModalNow(dialogRef.current)) return;
      // ⚠ ROADMAP 2.9 — while the Shortcuts screen is RECORDING a chord, Escape cancels
      // the recording and must not also close Settings. Asked of the DOM, as `App.tsx`'s
      // Escape ladder asks about a modal: this listener was registered first, so it runs
      // before the recorder's and cannot rely on the recorder stopping it.
      if (document.querySelector("[data-key-capture]")) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const exportSettingsJson = async () => {
    const res = await conductor.dispatch("settings.exportJson", {});
    const out = (res.ok ? res.result : { error: res.error }) as { filename?: string; json?: string; profileCount?: number; error?: string };
    if (out.error || !out.json) {
      setPortabilityNote(out.error ?? tr("Failed to export settings."));
      return;
    }
    const saved = await saveArtifact({
      defaultName: out.filename ?? "amalgative-sequence-settings.json",
      data: out.json,
      mime: "application/json",
      format: ARTIFACT_FORMATS.json,
      title: tr("Export settings JSON"),
    });
    if (saved) setPortabilityNote(tr("Exported settings & profiles JSON."));
  };

  const importSettingsFile = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    const res = await conductor.dispatch("settings.importJson", { json: text });
    const out = (res.ok ? res.result : { error: res.error }) as {
      settingsApplied?: boolean;
      profilesImported?: number;
      error?: string;
    };
    if (out.error) {
      setPortabilityNote(out.error);
      return;
    }
    setPortabilityNote(
      tr(`Imported ${out.settingsApplied ? "settings" : ""}${out.profilesImported ? ` + ${out.profilesImported} profile(s)` : ""}.`),
    );
  };

  const resetCurrentSection = async () => {
    if (!section) return;
    const res = await conductor.dispatch("settings.resetSection", { sectionId: section.id });
    const out = (res.ok ? res.result : { error: res.error }) as { resetCount?: number; error?: string };
    if (out.error) {
      setPortabilityNote(out.error);
      return;
    }
    setPortabilityNote(tr(`Reset ${out.resetCount ?? 0} setting(s) to default.`));
  };

  /**
   * ⚠ Focus moves IN on open (to the search box) and Tab stays in — `modalFocus.ts`. Until
   * 2026-10-06 focus stayed on the ⚙ in the rail and Tab walked out behind the backdrop.
   */
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef);
  const { nativeName, t, tr } = useT();

  const group = SETTINGS_TREE.find((g) => g.id === groupId) ?? SETTINGS_TREE[0];
  const section = group?.sections.find((s) => s.id === sectionId) ?? group?.sections[0];

  /** §18.2 — searching replaces the tree with the hits, across every group, matching both English and localized labels. */
  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const baseHits = searchSettings(query);
    const seen = new Set(baseHits.map((h) => h.setting.path));
    const extra: typeof baseHits = [];
    for (const g of SETTINGS_TREE) {
      for (const sec of g.sections) {
        for (const st of sec.settings) {
          if (seen.has(st.path)) continue;
          if (
            tr(st.label).toLowerCase().includes(q) ||
            tr(g.label).toLowerCase().includes(q) ||
            tr(sec.label).toLowerCase().includes(q)
          ) {
            extra.push({ group: g, section: sec, setting: st });
          }
        }
      }
    }
    return [...baseHits, ...extra];
  }, [query, tr]);
  const surfaceHits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const baseHits = searchSurfaces(query);
    const seen = new Set(baseHits.map((h) => `${h.group.id}:${h.section.id}`));
    const extra: typeof baseHits = [];
    for (const g of SETTINGS_TREE) {
      for (const sec of g.sections) {
        if (!sec.surface || seen.has(`${g.id}:${sec.id}`)) continue;
        if (tr(sec.label).toLowerCase().includes(q) || tr(g.label).toLowerCase().includes(q)) {
          extra.push({ group: g, section: sec });
        }
      }
    }
    return [...baseHits, ...extra];
  }, [query, tr]);

  /**
   * A search that matched nothing at all.
   *
   * ⚠ The foot's scope line says "Every setting HERE is yours", and in this one
   * state there is nothing here for it to be about — a standing legend over an
   * empty list, which is the shape found in the planned-sections heading on
   * 2026-08-30. Driven, not read: the sentence is correct English in every state
   * and only the emptiness under it makes it wrong.
   */
  const noResults = hits !== null && hits.length === 0 && surfaceHits.length === 0;

  /**
   * ⚠⚠ **Through `update`, which is handed the USER's settings** — so writing
   * through the effective object is not a mistake this can make rather than one
   * it is careful to avoid. `setSettings(writeSetting(settings, …))` was the
   * original, and with §18.1's resolution in place it would have baked a
   * workspace policy into the person's own values the first time they changed
   * anything: a firm dropping the policy would leave everybody silently on it.
   *
   * ⚠ A store test can describe that trap and cannot catch it here — it would be
   * testing a component. Removing the footgun beats guarding it.
   */
  const set = (path: string, value: unknown) =>
    update((u) => writeSetting(u, path, value));
  // §18.1 — what the WORKSPACE and the active PROJECT have an opinion about.
  const workspaceValues = useWorkspaceSettingsStore((w) => w.values);
  const setWorkspaceValue = useWorkspaceSettingsStore((w) => w.set);
  const clearWorkspaceValue = useWorkspaceSettingsStore((w) => w.clear);
  const projectValues = useSheetStore((sh) => sh.projectSettings);
  const setProjectSetting = useSheetStore((sh) => sh.setProjectSetting);
  const clearProjectSetting = useSheetStore((sh) => sh.clearProjectSetting);

  const control = (s: SettingDef) => {
    const value = readSetting(settings, s.path);
    /**
     * ⚠⚠ §18.1, in as many words: "a person changing a value that will be ignored
     * is being **lied to**." A policy overrides the user, so leaving the control
     * live under one gives them a knob that appears to do nothing — the row's
     * "locked" text explains it, and a control they can still drag contradicts
     * the explanation sitting beside it.
     *
     * ⚠ Disabled rather than hidden, on `panels.ts`'s rule: a missing control
     * says nothing about why, and this one has a reason worth reading.
     */
    if (workspaceValues[s.path]?.locked === true) {
      return (
        <span style={{ ...hint, fontStyle: "italic", whiteSpace: "nowrap" }}>
          {String(value)} · locked
        </span>
      );
    }
    switch (s.type.kind) {
      case "boolean":
        return (
          <Toggle
            // ⚠ `label=""` — the row already carries the name and the hint, and
            // `Toggle` repeating it would read it twice to a screen reader.
            // `ariaLabel` is what names the control itself.
            label=""
            /**
             * ⚠⚠ **`inline`, and its absence was the "weird stacking".**
             * `.ui-toggle` is `width: 100%`, so in this row's flex container the
             * toggle measured **589 of 599px** and the name-and-hint block —
             * `flex: 1 1 0%`, `min-width: 0` — was squeezed to **ZERO**. A block
             * of zero width still renders its text, one word per line, so
             * "Enable AI features" became three lines and its hint fourteen.
             *
             * ⚠ Only the groups with a BOOLEAN showed it — Agent and
             * Collaboration. Interface has a Select and a number input, so it
             * looked fine and the defect read as section-specific when it was
             * control-specific.
             *
             * ⚠ `Toggle` has supported this since it was forked — the prop sets
             * `width: auto; flex: 0 0 auto`. Nothing needed inventing and the
             * fork did not need to diverge; the call site was simply not asking.
             */
            inline
            checked={Boolean(value)}
            ariaLabel={s.label}
            onChange={(v) => set(s.path, v)}
          />
        );
      case "enum":
        return (
          <Select
            ariaLabel={tr(s.label)}
            value={String(value ?? "")}
            onChange={(v) => set(s.path, v)}
            options={s.type.options.map((o) => ({
              value: o.value,
              label:
                s.path === "general.language"
                  ? o.value === "auto"
                    ? t("common.default")
                    : o.label
                  : tr(o.label),
            }))}
          />
        );
      case "number":
        return (
          <input
            type="number"
            aria-label={s.label}
            value={Number(value ?? 0)}
            min={s.type.min}
            max={s.type.max}
            step={s.type.step ?? 1}
            onChange={(e) => set(s.path, Number(e.target.value))}
            style={{ width: 78, font: "inherit", padding: "2px 6px" }}
          />
        );
      case "text":
        return (
          <input
            type="text"
            aria-label={s.label}
            value={String(value ?? "")}
            placeholder={s.type.placeholder}
            onChange={(e) => set(s.path, e.target.value)}
            style={{ flex: 1, minWidth: 0, font: "inherit", padding: "2px 6px" }}
          />
        );
      /**
       * ⚠⚠ **A SET, written back in the OPTIONS' order rather than in the order
       * they were clicked.** Two people who tick the same three checks then hold
       * identical files, and a workspace standard compares equal to the value it
       * standardises. Ticking order is not information anybody asked to keep.
       *
       * ⚠ `opts` is lifted out of the closure deliberately: `s` is a parameter,
       * so TypeScript drops the narrowing from this `switch` inside a callback,
       * and reaching for `s.type.options` in `onChange` would not compile.
       */
      case "multi": {
        const opts = s.type.options;
        const chosen = new Set(Array.isArray(value) ? (value as unknown[]).map(String) : []);
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 320 }}>
            {opts.map((o) => (
              <label key={o.value} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={chosen.has(o.value)}
                  onChange={() =>
                    set(
                      s.path,
                      opts
                        .map((x) => x.value)
                        .filter((v) => (v === o.value ? !chosen.has(v) : chosen.has(v))),
                    )
                  }
                />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
        );
      }
      /**
       * ⚠⚠ **The STORAGE stays minutes after midnight; only the control speaks
       * clock.** These rows were `number` 0–1439 with the hint *"Minutes after
       * midnight, local"* — the storage format used as the interface, so quiet
       * hours from 10pm meant knowing to type `1320`, and the plausible `22`
       * silently meant twenty past midnight.
       *
       * ⚠ `<input type="time">` gives an empty string when cleared, which
       * `Number("")` turns into 0 — a real time, midnight, indistinguishable
       * from a deliberate setting. So a blank is IGNORED rather than stored.
       */
      case "time": {
        const mins = Number(value ?? 0);
        const hhmm = `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
        return (
          <input
            type="time"
            aria-label={s.label}
            value={hhmm}
            onChange={(e) => {
              const [h, m] = e.target.value.split(":");
              if (h === undefined || m === undefined || e.target.value === "") return;
              set(s.path, Number(h) * 60 + Number(m));
            }}
            style={{ width: 96, font: "inherit", padding: "2px 6px" }}
          />
        );
      }
      /**
       * ⚠⚠ **The `never` assignment, and it was MISSING until 2026-08-30.**
       * `surfaceFor` above has carried one from the start and its docblock says
       * why — "adding a surface to the model without rendering it is a TYPE
       * error rather than a blank tab". **This switch, twenty lines below it,
       * had no such protection**: adding `kind: "time"` to the model compiled
       * clean and rendered NOTHING, because a switch that runs out of cases
       * returns `undefined` and React draws nothing at all.
       *
       * ⚠ Two exhaustive switches in one file, one guarded and one not, and the
       * guarded one's comment describes the danger to the unguarded one.
       */
      default: {
        const unrendered: never = s.type;
        throw new Error(`No control for setting kind ${JSON.stringify(unrendered)}`);
      }
    }
  };

  const settingRow = (s: SettingDef, where?: string) => {
    // ⚠ Provenance is about the PERSON's value, not the effective one. Reading it
    // off `settings` would report a workspace default as "you changed this" and
    // offer a Reset that resets nothing they set.
    const from = provenanceOf(userSettings, DEFAULT_SETTINGS, s.path);
    if (modifiedOnly && from === "default") return null;
    return (
      <div key={s.path} style={{ padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={label}>
              {tr(s.label)}
              {where && <span style={{ ...hint, marginLeft: 6 }}>{where}</span>}
            </div>
            <div style={hint}>{s.hint}</div>
            {s.path === "general.language" && String(readSetting(settings, s.path)) === "auto" && (
              <div style={{ ...meta, marginTop: 2 }}>{t("settings.languageActive", { name: nativeName })}</div>
            )}
          </div>
          {control(s)}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
          {/*
            §18.2 — the scope and the provenance, on every row. "Set" earns a
            reset; "default" does not, and a reset button that does nothing is
            its own small lie.
          */}
          <span style={meta}>
            {s.scope} setting · {from === "set" ? "changed from the default" : "shipped default"}
          </span>
          {/*
            §18.1's ladder, on the rows a workspace has an opinion about.
            ⚠⚠ **The clause requires this to be VISIBLE**: "a workspace standard
            that cannot be overridden is a policy; one that can is a default …
            the difference must be visible — a person changing a value that will
            be ignored is being lied to." A control that silently does nothing is
            the lie; this line is what stops it being one.
          */}
          {/*
            ⚠⚠ A control nothing reads, said out loud. `schema.ts` forbids adding
            one and `theme.scale` slipped past — the row promises "scales the
            chrome" and the value reaches nothing. Naming it beats a knob that
            silently does nothing, which is the failure this product has shipped
            before and keeps writing warnings about.
          */}
          {s.unapplied && (
            <span style={{ ...meta, color: "var(--danger)" }}>
              · not applied yet: {s.unapplied}
            </span>
          )}
          {(workspaceValues[s.path] !== undefined || projectValues[s.path] !== undefined) && (
            <span
              style={{
                ...meta,
                color: workspaceValues[s.path]?.locked ? "var(--danger)" : "var(--text-dim)",
              }}
            >
              ·{" "}
              {explainScope(
                resolveScope({
                  ...(workspaceValues[s.path] !== undefined ? { workspace: workspaceValues[s.path] } : {}),
                  ...(projectValues[s.path] !== undefined ? { project: projectValues[s.path] } : {}),
                }),
              )}
            </span>
          )}
          {s.scope === "project" && (
            projectValues[s.path] === undefined ? (
              <button
                onClick={() => setProjectSetting(s.path, readSetting(settings, s.path))}
                style={{ font: "inherit", fontSize: 11, cursor: "pointer" }}
                title="Override this setting for the open project only"
              >
                Set for project
              </button>
            ) : (
              <button
                onClick={() => clearProjectSetting(s.path)}
                style={{ font: "inherit", fontSize: 11, cursor: "pointer" }}
                title="Clear the project-level override"
              >
                Clear project
              </button>
            )
          )}
          {from === "set" && (
            <button
              onClick={() => set(s.path, readSetting(DEFAULT_SETTINGS, s.path))}
              style={{ font: "inherit", fontSize: 11, cursor: "pointer" }}
            >
              {t("settings.reset")}
            </button>
          )}

          <span style={{ flex: 1 }} />

          {/*
            §18.1's workspace rung, authorable. Until now `settings.setWorkspace`
            was the whole surface — an agent could set a firm's standard and a
            person could not, which is invariant 9's converse and a shape this
            repo has shipped more than once.

            ⚠ **Deliberately understated.** A standard is a rare, deliberate act
            and this control sits on EVERY row; making it prominent would put a
            firm-wide decision one stray click from a personal preference. Small,
            last, and it names what it will do.

            ⚠ It sets the value the person is currently looking at, which is what
            "make this the standard" means to them — not the shipped default and
            not some third thing they would have to go and find.
          */}
          {workspaceValues[s.path] === undefined ? (
            <button
              onClick={() => void setWorkspaceValue(s.path, readSetting(settings, s.path))}
              style={{ font: "inherit", fontSize: 11, cursor: "pointer" }}
              title={`Make the current value this workspace's standard${specRef("§18.1")}`}
            >
              {t("settings.setAsStandard")}
            </button>
          ) : (
            <>
              {/*
                ⚠ Policy versus default, as a toggle, because §18.1 makes the
                distinction the whole point of the rung: "one that cannot be
                overridden is a policy; one that can is a default."
              */}
              <label style={{ ...meta, display: "flex", gap: 4, alignItems: "center", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={workspaceValues[s.path]?.locked === true}
                  aria-label={`Lock ${s.label} as a workspace policy`}
                  onChange={(e) =>
                    void setWorkspaceValue(
                      s.path,
                      workspaceValues[s.path]?.value,
                      e.target.checked || undefined,
                    )
                  }
                />
                lock
              </label>
              <button
                onClick={() => void clearWorkspaceValue(s.path)}
                style={{ font: "inherit", fontSize: 11, cursor: "pointer" }}
                title={`Remove this workspace standard${specRef("§18.1")}`}
              >
                Clear standard
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    /*
      ⚠ `onMouseDown`, not `onClick`, for the backdrop. A click that STARTS on
      the search field and ends outside it — selecting text by dragging past
      the edge — fires `click` on the backdrop and would close the modal with
      the person's half-typed query in it. Mousedown cannot be dragged into.
    */
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="modal-head">
          <strong id="settings-title" style={{ fontSize: 15 }}>
            {t("settings.title")}
          </strong>
          {/*
            §18.2 — "searchable by name", and it belongs in the head rather than
            above the content: searching crosses every group, so a box that sat
            inside one group's pane implied it searched only that group.
          */}
          <input
            type="search"
            aria-label={t("settings.searchPlaceholder")}
            placeholder={t("settings.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: "0 1 240px", font: "inherit", fontSize: 13, padding: "4px 9px" }}
          />
          <button
            type="button"
            data-settings-modified-only=""
            aria-pressed={modifiedOnly}
            onClick={() => setModifiedOnly((v) => !v)}
            style={{
              ...metaBtn,
              borderColor: modifiedOnly ? "var(--accent)" : undefined,
              color: modifiedOnly ? "var(--accent)" : undefined,
            }}
          >
            {tr("Modified only")}
          </button>
          <button onClick={onClose} aria-label={t("common.close")} style={{ font: "inherit" }}>
            ✕
          </button>
        </div>

        <div className="modal-main">
          <div className="tabbar-v">
            {SETTINGS_TREE.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`tab${g.id === groupId && !hits ? " active" : ""}`}
                onClick={() => {
                  setGroupId(g.id);
                  setSectionId(g.sections[0]?.id ?? "");
                  setQuery("");
                }}
                aria-pressed={g.id === groupId && !hits}
              >
                {tr(g.label)}
              </button>
            ))}
          </div>

          <div className="modal-body">

        {hits ? (
          (() => {
            const visibleHits = modifiedOnly
              ? hits.filter(({ setting }) => provenanceOf(userSettings, DEFAULT_SETTINGS, setting.path) !== "default")
              : hits;
            return (
              <>
                <div style={{ ...hint, marginBottom: 6 }}>
                  {visibleHits.length} {visibleHits.length === 1 ? "setting" : "settings"}
                  {!modifiedOnly && surfaceHits.length > 0 &&
                    ` and ${surfaceHits.length} ${surfaceHits.length === 1 ? "section" : "sections"}`}
                  {" matching “"}
                  {query}
                  {"”"}
                </div>
                {!modifiedOnly && surfaceHits.map(({ group: g, section: sec }) => (
                  <button
                    key={`${g.id}-${sec.id}`}
                    onClick={() => {
                      setGroupId(g.id);
                      setSectionId(sec.id);
                      setQuery("");
                    }}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      font: "inherit",
                      fontSize: 12,
                      padding: "10px 0",
                      borderBottom: "1px solid var(--border)",
                      background: "transparent",
                      border: 0,
                      color: "var(--text)",
                      cursor: "pointer",
                    }}
                  >
                    {tr(sec.label)}
                    <span style={{ ...hint, marginLeft: 6 }}>{`· ${tr(g.label)} ▸ ${tr(sec.label)}`}</span>
                  </button>
                ))}
                {visibleHits.map(({ group: g, section: sec, setting }) =>
                  settingRow(setting, `· ${tr(g.label)} ▸ ${tr(sec.label)}`),
                )}
              </>
            );
          })()
        ) : (
          <>
            {(group?.sections.length ?? 0) === 1 && section && (
              <div style={{ ...heading, padding: "10px 0 8px" }}>{tr(section.label)}</div>
            )}
            {(group?.sections.length ?? 0) > 1 && (
              <div className="subtabbar">
                {group?.sections.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    className="subtab"
                    onClick={() => setSectionId(sec.id)}
                    aria-pressed={sec.id === section?.id}
                  >
                    {tr(sec.label)}
                  </button>
                ))}
              </div>
            )}
            {/* ⚠ A surface AND its settings: Updates reports (the surface) and has one switch below it. */}
            {section && section.settings.length > 0 && (() => {
              const modifiedInSection = section.settings.filter(
                (s) => provenanceOf(userSettings, DEFAULT_SETTINGS, s.path) !== "default",
              ).length;
              return (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 0" }}>
                  <span style={hint}>
                    {modifiedOnly && modifiedInSection === 0 ? tr("No modified settings in this section.") : ""}
                  </span>
                  <button
                    type="button"
                    data-settings-reset-section=""
                    disabled={modifiedInSection === 0}
                    onClick={() => void resetCurrentSection()}
                    style={metaBtn}
                  >
                    {tr("Reset section")}
                  </button>
                </div>
              );
            })()}
            {section?.surface && surfaceFor(section.surface)}
            {section?.settings.map((s) => settingRow(s))}
          </>
        )}

        {/*
          §18.1's ladder, applied.

          ⚠ This banner said "authored and not yet applied" for exactly one
          commit, which was true then and would be a lie now: `settingsStore`
          resolves the workspace values into what every consumer reads, so a
          POLICY genuinely overrides. Driven — a locked `theme.preset` changed
          the live theme and dropping it gave the person their own back.

          ⚠ What it says instead is the part that IS still limited: only the
          workspace rung has storage. Saying "workspace standards apply" without
          that would imply project and sheet do too.
        */}
        {Object.keys(workspaceValues).length > 0 && (
          <div
            style={{
              ...hint,
              marginTop: 14,
              padding: "6px 8px",
              border: "1px solid var(--border)",
              borderRadius: 3,
              lineHeight: 1.5,
            }}
          >
            <strong>Workspace standards apply.</strong> A locked value is a policy
            and overrides your own; an unlocked one is a default and yours wins.
            Standards can only be set for the whole workspace so far — not per
            project, sheet or view.
          </div>
        )}

        {/*
          §18.2.1's specified-but-empty sections, named rather than rendered as
          tabs. A person who reads the spec and finds missing tabs deserves to
          know that is deliberate.

          ⚠⚠ **RATIONED, because it was five times the size of the settings it
          sat under.** All 15 rendered under EVERY section: measured on the
          running app, Interface showed **378 characters of settings followed by
          1,998 characters of things that do not exist** — 5.3x — and even
          Collaboration, the richest group, was 847 against 1,998. **The panel
          said more about what is absent than about what is present, on every
          screen.**

          ⚠ **Not deleted, and that distinction is the whole design.** §18.2's
          *no hidden settings* is why this list exists and it was never the
          problem; the repetition was. So this group's planned sections stay
          in place and in full, and the rest — including the ones whose GROUP
          does not exist in the tree yet, which have nowhere else to be
          discovered — go one disclosure away rather than out of the product.
        */}
        {!hits && (() => {
          const mine = PLANNED_SECTIONS.filter((p) => p.group === group?.label);
          const elsewhere = PLANNED_SECTIONS.filter((p) => p.group !== group?.label);
          /**
           * ⚠⚠ **"In other groups" WAS FALSE FOR MOST OF THEM, and I wrote it.**
           * When this was written, §18.2.1 specified seven groups and Settings
           * had four; a summary promising the rest were "in other groups"
           * invited a person to go looking through a rail with no such tab. The
           * count was right and the noun was wrong.
           *
           * ⚠ So the disclosure separates them. A planned section in a group
           * that EXISTS is findable — visit that group and it is listed in
           * place. One in a group that does not exist has no other home in the
           * product, and this list is the only place it is discoverable, which
           * is precisely what §18.2's *no hidden settings* is asking for.
           *
           * ⚠⚠ **BOTH HALVES ARE DATA-DRIVEN AND THAT IS WHY THIS STILL WORKS.**
           * `groupsInTree` is read from `SETTINGS_TREE`, so the Output and
           * Advanced groups appearing on 2026-09-01 emptied `notYetGrouped`
           * without a line changing here. **A hand-maintained list of "absent
           * groups" would have gone stale the same day.**
           *
           * ⛔⛔ **THIS PARAGRAPH ENDED BY REFUSING TO RENDER AN EMPTY TAB, AND
           * ADVANCED IS NOW EXACTLY THAT** — a group in the rail with no
           * sections, holding only its two planned rows. **Ruled 2026-09-01,
           * with §18.2.1's own "it does not license an empty tab"
           * stated in the question.** The refusal was right on the clause and is overruled
           * on the product; the reasoning is kept here rather than deleted,
           * because the next person to meet an empty group should find the
           * argument and the ruling together rather than only the outcome.
           * `model/settingsTree.ts`'s Advanced block carries the full note.
           */
          const groupsInTree = new Set(SETTINGS_TREE.map((g) => g.label));
          const elsewhereFindable = elsewhere.filter((p) => groupsInTree.has(p.group));
          const notYetGrouped = elsewhere.filter((p) => !groupsInTree.has(p.group));
          const absentGroups = [...new Set(notYetGrouped.map((p) => p.group))];
          const row = (p: (typeof PLANNED_SECTIONS)[number]) => (
            <li key={`${p.group}-${p.section}`} style={{ padding: "1px 0" }}>
              <strong style={{ color: "var(--text)" }}>{`${p.group} ▸ ${p.section}`}</strong>
              {` — ${p.waitingOn}`}
            </li>
          );
          if (mine.length === 0 && elsewhere.length === 0) return null;
          return (
            <div style={{ marginTop: 22 }}>
              {/*
                ⚠⚠ **THE HEADING ONLY APPEARS WHEN SOMETHING IS UNDER IT.** It
                used to render unconditionally with *"Nothing is outstanding in
                this group"* beneath it — a heading announcing a category,
                followed by a line saying the category is empty. **Two of the
                four groups showed it, one of them General**, which is the
                screen Settings now opens on. Spending a heading and a sentence
                to say nothing is the same defect this block was rationed to
                fix, in miniature.
              */}
              {mine.length > 0 && (
                <>
                  <div style={heading}>Specified, not built</div>
                  <div style={{ ...hint, marginTop: 4 }}>
                    Planned for this group. Each appears here once the thing it
                    configures exists, rather than sitting empty in the meantime.
                  </div>
                  <ul style={{ ...hint, marginTop: 6, paddingLeft: 18 }}>{mine.map(row)}</ul>
                </>
              )}
              {elsewhere.length > 0 && (
                <details style={{ marginTop: mine.length > 0 ? 8 : 0 }}>
                  {/*
                    ⚠ Two summaries, because without the heading above it this
                    line is the only thing naming what is inside. "N more" reads
                    as a continuation and there is nothing for it to continue
                    from when this group has none of its own.
                    ⚠ The count is computed, never written down — a figure in a
                    sentence is the one thing here that could rot.
                  */}
                  <summary style={{ ...hint, cursor: "pointer" }}>
                    {/*
                      ⚠ NEITHER SUMMARY MAKES A CLAIM ABOUT WHERE. The first
                      draft said "in other groups" and the second "elsewhere in
                      Settings", and both are false for the 11 rows whose group
                      does not exist — a summary that tells someone to go
                      looking somewhere there is nothing to find. The contents
                      say where; the summary only says how many.
                    */}
                    {mine.length > 0
                      ? `${elsewhere.length} more specified and not built`
                      : `${elsewhere.length} sections are specified and not built`}
                  </summary>
                  {elsewhereFindable.length > 0 && (
                    <ul style={{ ...hint, marginTop: 6, paddingLeft: 18 }}>
                      {elsewhereFindable.map(row)}
                    </ul>
                  )}
                  {notYetGrouped.length > 0 && (
                    <>
                      {/*
                        ⚠ Named, and named ONCE. Repeating "this group does not
                        exist yet" on eleven rows is the repetition this whole
                        block was rationed to remove.
                      */}
                      <div style={{ ...hint, marginTop: 8 }}>
                        {`${andList(absentGroups)} ${absentGroups.length === 1 ? "is not a group" : "are not groups"} in Settings yet. Their sections are listed here because there is nowhere else to find them.`}
                      </div>
                      <ul style={{ ...hint, marginTop: 6, paddingLeft: 18 }}>
                        {notYetGrouped.map(row)}
                      </ul>
                    </>
                  )}
                </details>
              )}
            </div>
          );
        })()}
          </div>
        </div>

        {/*
          ⚠ The foot exists for the dismissal, not for symmetry. Escape and a
          backdrop click both close this and NEITHER is visible; the ✕ in the
          head is a glyph in a corner. A named button is the affordance that
          does not have to be guessed at, and it is the shape the shell's own
          `.modal-foot` was written for.
        */}
        <div className="modal-foot">
          <span style={{ ...meta, flex: 1 }}>
            {portabilityNote ? (
              <span role="status" data-settings-portability-status="" style={{ color: "var(--accent)" }}>
                {portabilityNote}
              </span>
            ) : noResults ? null : (
              "Every setting here is yours. Where a workspace standard applies, the row says so."
            )}
          </span>
          <button
            type="button"
            className="tool"
            data-settings-export-json=""
            onClick={() => void exportSettingsJson()}
          >
            {tr("Export JSON…")}
          </button>
          <button
            type="button"
            className="tool"
            data-settings-import-json=""
            onClick={() => importInputRef.current?.click()}
          >
            {tr("Import JSON…")}
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.currentTarget.value = "";
              void importSettingsFile(file);
            }}
          />
          {/*
            ⚠ `tool`, the NEUTRAL class — the same vocabulary `Dialog`'s Cancel
            and the updater footer use. It was a bare `<button>` with no class
            at all when this foot was written earlier today, so it rendered as a
            22px browser default beside a 28px design-language shell. Found by
            measuring a real footer rather than an injected one.
          */}
          <button type="button" className="tool" onClick={onClose}>
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
