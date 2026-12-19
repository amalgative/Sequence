import { NO_ARGS, register, store, ws } from "./context";
import { readyPlotContext } from "./plotContext";
import { z } from "zod";
import { viewExposure, viewIsShareable } from "../../model/permissions";
import { newId } from "../../model/ids";
import { matchesFilter } from "../../model/arrange";
import { WIRE_SCHEMA_VERSION } from "../../model/wire";
import { liveSheet, useSheetStore } from "../../store/sheetStore";
import { useCollabStore } from "../../state/collabStore";
import { changeLine, describeChange, refusalWords, showValue, syncStatusWords, whoWrote } from "../../state/offlineChanges";
import type { OfflineOverwrite } from "../../sync/client";
import { useSecretsStore } from "../../state/secretsStore";
import { PANELS, VISIBLE_PANELS } from "../../panels/panels";
import { MENU_IDS, resolveVisibleMenus } from "../../model/menus";
import { useProfilesStore } from "../../state/profilesStore";
import { BUILTIN_PROFILES, builtinProfileById, isBuiltinProfileId } from "../../state/builtinProfiles";
import { resolveVisible, unknownIds } from "../../model/workspace";
import { useSettingsStore } from "../../state/settingsStore";
import { hasTauri } from "../../ipc/commands";
import { defaultAppRedirect, parseConnectUri } from "../../state/authCallback";
import {
  createCloudBillingCheckout,
  createCloudBillingPortal,
  createCloudProject,
  deleteCloudProject,
  fetchCloudMe,
  fetchCloudOrg,
  fetchCloudProjectLinks,
  fetchCloudProjects,
  updateCloudOrg,
} from "../../sync/cloudClient";
import { withShareDefaults } from "../../model/shareDefaults";
import { usePermissionsStore } from "../../state/permissionsStore";
import { type PublishedLinkRow, bytesToBase64, listPublishedLinks, mintPublishedLink, publishPreflight, revokePublishedLink } from "../../sync/publish";
import { listWorkspaceSheets, pullPermissionModel, pushPermissionModel } from "../../sync/permissionsApi";
import {
  fetchAuthSession,
  fetchServerInfo,
  getBrowserLoginUrl,
  getOidcStartUrl,
  listAuthSessions,
  logoutAuthSession,
  logoutOtherSessions,
  startEmailAuth,
  verifyEmailAuth,
} from "../../sync/serverInfo";
import { drawnRail } from "../../model/railOrder";

const perms = () => usePermissionsStore.getState();

register({
  name: "workspace.describe",
  title: "Describe the workspace",
  summary: "The current layout: which panels and menus are visible, in what order, and what is open",
  description:
    "The current workspace layout — which rail panels and menus are visible, in what order, and which drawer is open. ⚠ Reports ids that this build does not recognise rather than dropping them: a profile written by a newer version names panels this one has never heard of, and pruning them quietly would degrade the profile the moment it was re-saved.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const w = ws().workspace;
    return {
      rail: {
        visible: drawnRail(VISIBLE_PANELS, w.rail).map((p) => p.id),
        hidden: w.rail.hidden,
        open: w.rail.open,
        unknown: unknownIds([...w.rail.hidden, ...w.rail.order], PANELS),
      },
      menus: {
        // ⚠ Through `resolveVisibleMenus`, which applies §18.3's "a hidden panel
        // hides its menu too". The menu bar calls the same function — reporting
        // a menu here that the screen does not draw is the divergence this
        // codebase keeps finding.
        visible: resolveVisibleMenus(w.menus, w.rail.hidden).map((m) => m.id),
        hidden: w.menus.hidden,
        unknown: unknownIds([...w.menus.hidden, ...w.menus.order], MENU_IDS),
      },
      dock: w.dock,
    };
  },
});

register({
  name: "workspace.railPanel",
  title: "Show or hide a rail panel",
  summary: "Show or hide one of the panels in the rail",
  description:
    "Show or hide one of the activity bar's panels. ⚠ HIDING is what gets recorded, never the visible set — a profile that listed what to show would freeze the product at the day it was saved, and every panel added later would be silently absent from it.",
  kind: "mutate",
  params: z.object({
    /**
     * ⚠⚠ **`z.string()` until 2026-08-23, while the handler accepted a CLOSED
     * SET and printed it in the refusal** — `No such panel: X. Known: a, b, c`.
     * The vocabulary existed and was delivered only to a caller who had already
     * guessed wrong. `manifest()` is what an agent reads to decide what to ask
     * for, so a `describe()` naming ONE of sixteen ids was the whole hint.
     *
     * ⚠ Found by the two-door sweep that closed `column.convertType`'s identical
     * shape the same day: for a rule with two entry points, is there an
     * assertion naming BOTH? The schema and the handler are two doors.
     *
     * ⚠ DERIVED from `PANELS`, never listed out, so a panel added later joins the
     * enum without anybody remembering to — which is the same promise the
     * description makes about profiles.
     */
    panel: z
      .enum(PANELS.map((p) => p.id) as unknown as [string, ...string[]])
      .describe("A panel id, e.g. `baselines`"),
    hidden: z.boolean(),
  }),
  handler: ({ panel, hidden }) => {
    // ⚠ No `PANELS.some(...)` re-check: `dispatch` validates before any handler
    // runs and the enum above is built from this same list, so the branch could
    // not fire — and a guard that cannot fire is worse than no guard here.
    ws().setRailPanelHidden(panel, hidden);
    return { panel, hidden, visible: drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id) };
  },
});

register({
  name: "workspace.menu",
  title: "Show or hide a menu",
  summary: "Show or hide a top-level menu. The commands stay available by name",
  description:
    "Show or hide a top-level menu. ⚠ This hides the MENU, not the capability: every action stays dispatchable from the command palette, a keybinding and this registry, because what the product can do is not the same as what is on screen. A workspace that could delete capabilities would be a permission, and permission is server-side.",
  kind: "mutate",
  params: z.object({
    /** ⚠ `workspace.railPanel`'s shape exactly — see the note there. */
    menu: z
      .enum(MENU_IDS.map((m) => m.id) as unknown as [string, ...string[]])
      .describe("A menu id, e.g. `schedule`"),
    hidden: z.boolean(),
  }),
  handler: ({ menu, hidden }) => {
    // ⚠ The enum above is built from `MENU_IDS`, so a re-check here cannot fire.
    ws().setMenuHidden(menu, hidden);
    const w2 = ws().workspace;
    return { menu, hidden, visible: resolveVisibleMenus(w2.menus, w2.rail.hidden).map((m) => m.id) };
  },
});

register({
  name: "workspace.profile",
  title: "Switch to a shipped workspace profile",
  summary: "Switch to one of the two shipped layouts, scheduling or project management",
  description:
    "Apply one of the two shipped profiles — `scheduling` or `pm`. ⚠ LAYOUT ONLY: the rail, the menus and the dock change, and no preference does. A shipped profile that reset someone's theme or date format would be a role having an opinion about a person's screen. ⚠ A profile HIDES, it does not restrict: everything either profile hides stays dispatchable from here, the palette and a keybinding, and `workspace.reset` is always the way back. The other half: a profile is a view and must never become a price.",
  kind: "mutate",
  params: z.object({
    profile: z
      .string()
      .describe("A shipped profile id — `builtin:scheduling` or `builtin:pm`. The `builtin:` prefix is optional."),
  }),
  handler: ({ profile }) => {
    // Accept the bare name too: an agent reading §18.3 will say "pm", and
    // refusing that over a prefix it cannot see would be a needless dead end.
    const id = isBuiltinProfileId(profile) ? profile : `builtin:${profile}`;
    const builtin = builtinProfileById(id);
    if (!builtin) {
      return {
        error: `No such shipped profile: ${profile}. Known: ${BUILTIN_PROFILES.map((p) => p.id).join(", ")}`,
      };
    }
    useProfilesStore.getState().applyBuiltin(id);
    return {
      profile: builtin.id,
      name: builtin.name,
      description: builtin.description,
      rail: drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id),
      hiddenPanels: ws().workspace.rail.hidden,
      menus: resolveVisible(MENU_IDS, ws().workspace.menus).map((m) => m.id),
      hiddenMenus: ws().workspace.menus.hidden,
      dock: ws().workspace.dock,
      // ⚠ Stated in the RESULT, not just in the description: an agent that just
      // hid five panels on a user's behalf should be able to tell them how to
      // undo it without having to know the registry.
      note: "Nothing was restricted — hidden panels stay reachable by name. `workspace.reset` restores the shipped layout.",
    };
  },
});

/* ────────────────────────────────────────────────────────────────────────────
 * A person's SAVED profiles — `spec.md` §18.3, §18.2.1's General ▸ Profiles.
 *
 * ⚠⚠ **These exist because the store already could and nothing could ask.**
 * `profilesStore` has carried `saveCurrent`, `overwrite`, `apply`, `rename` and
 * `remove` since D11's extension landed; `rename` and `remove` had **no caller
 * anywhere in the product**, and the other three had exactly one — a dropdown.
 * That is the shape this repo has now recorded five times: a correct module with
 * nothing reaching for it, invisible to every test that only asks whether the
 * module works.
 *
 * ⚠ **Consequence a user could feel:** a saved profile was auto-named `Profile 1`
 * and could never be renamed, because `prompt()` is unreliable in the Tauri
 * webview and no other surface called `rename`. `ProfileSelect` told people to
 * "rename in Settings ▸ Profiles" — a section that did not exist.
 *
 * ⚠ **Distinct from `workspace.profile` above, deliberately.** That applies one
 * of §18.3's two SHIPPED profiles and swaps **layout only**; these carry a
 * person's own settings *and* layout. `builtinProfiles.ts` records why the two
 * entry points must not be folded together — a shipped profile carrying a
 * `UserSettings` would make somebody's theme into policy.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Find a saved profile by id or by name.
 *
 * ⚠ **Name as well as id, because the id is a UUID.** Every other surface shows
 * the name; an action reachable only by a string nobody can see is reachable in
 * name only (invariant 9 is about what can actually be dispatched).
 *
 * ⚠ **Ambiguity is REFUSED, never resolved by picking the first.** Names are not
 * unique — `saveCurrent` does not enforce it and should not — so two profiles
 * called "Site" are ordinary. Silently renaming or deleting one of them is the
 * kind of quiet wrong answer invariant 8 forbids for truncation, for the same
 * reason: the caller cannot tell it happened.
 */
const findProfile = (
  key: string,
): { profile: { id: string; name: string } } | { error: string } => {
  const profiles = useProfilesStore.getState().profiles;
  const byId = profiles.find((p) => p.id === key);
  if (byId) return { profile: byId };

  // ⚠ Answered BEFORE the name search, not after it. A builtin id would
  // otherwise fall through to "no such profile", which is true and useless —
  // the caller asked for a real thing at the wrong door.
  const builtin = builtinProfileById(isBuiltinProfileId(key) ? key : `builtin:${key}`);
  if (builtin) {
    return {
      error:
        `\`${builtin.name}\` is one of the shipped profiles, not a saved one. ` +
        "Apply it with `workspace.profile` — that swaps layout only and leaves every preference alone.",
    };
  }

  const named = profiles.filter((p) => p.name.toLowerCase() === key.trim().toLowerCase());
  if (named.length === 1) return { profile: named[0] };
  if (named.length > 1) {
    return {
      error:
        `${named.length} saved profiles are called \`${key}\`. Name one by id: ` +
        named.map((p) => p.id).join(", "),
    };
  }
  return {
    error:
      `No saved profile: ${key}. Saved: ${profiles.map((p) => p.name).join(", ") || "(none)"}. ` +
      `Shipped: ${BUILTIN_PROFILES.map((p) => p.id).join(", ")}.`,
  };
};

/** What every mutating profile action reports back. */
const profilesResult = () => {
  const s = useProfilesStore.getState();
  return {
    profiles: s.profiles.map((p) => ({ id: p.id, name: p.name })),
    active: s.activeProfileId,
  };
};

register({
  name: "workspace.profiles",
  title: "List workspace profiles",
  summary: "Every layout you can apply — the shipped ones and your own — and which is active",
  description:
    "Every profile this person can apply — the two shipped ones and whatever they have saved — and which is active. ⚠ The two kinds are reported SEPARATELY because they do different things: a shipped profile swaps layout only, a saved one carries settings and layout together.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const s = useProfilesStore.getState();
    return {
      shipped: BUILTIN_PROFILES.map((p) => ({ id: p.id, name: p.name, description: p.description })),
      saved: s.profiles.map((p) => ({ id: p.id, name: p.name })),
      active: s.activeProfileId,
      note: "`workspace.profile` applies a shipped one (layout only); `workspace.applyProfile` applies a saved one (settings and layout).",
    };
  },
});

register({
  name: "workspace.saveProfile",
  title: "Save the current setup as a profile",
  summary: "Save the current settings and layout as a named profile",
  description:
    "Snapshot the current settings AND workspace layout as a new named profile. ⚠ A profile is personal and carries no data and no permissions — a profile is a view and must never become a price.",
  kind: "mutate",
  params: z.object({
    name: z.string().describe("What to call it, e.g. `Site review`"),
  }),
  handler: ({ name }) => {
    // ⚠ Refused rather than defaulted. The store falls back to "Untitled" for an
    // empty name, which is right when a dropdown auto-names but wrong here: a
    // caller that passed "" meant something, and inventing a name hides it.
    if (!name.trim()) return { error: "A profile needs a name." };
    const profile = useProfilesStore.getState().saveCurrent(name);
    return { saved: { id: profile.id, name: profile.name }, ...profilesResult() };
  },
});

register({
  name: "workspace.applyProfile",
  title: "Apply a saved profile",
  summary: "Switch to one of your saved profiles, its settings and its layout",
  description:
    "Switch to one of this person's saved profiles — its settings AND its layout. ⚠ For the two SHIPPED profiles use `workspace.profile`, which swaps layout only. ⚠ A profile written by a newer build may name panels this one has never heard of; they are ignored on the way in rather than throwing, and `workspace.reset` is always the way back.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
  }),
  handler: ({ profile }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    useProfilesStore.getState().apply(found.profile.id);
    return { applied: { id: found.profile.id, name: found.profile.name }, ...profilesResult() };
  },
});

register({
  name: "workspace.updateProfile",
  title: "Update a profile from the current setup",
  summary: "Overwrite a saved profile with the setup in force right now",
  description:
    "Overwrite a saved profile with the settings and layout in force right now — the way to amend one without losing its name or making a second copy.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
  }),
  handler: ({ profile }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    useProfilesStore.getState().overwrite(found.profile.id);
    return { updated: { id: found.profile.id, name: found.profile.name }, ...profilesResult() };
  },
});

register({
  name: "workspace.renameProfile",
  title: "Rename a saved profile",
  summary: "Give a saved profile a different name",
  description:
    "Give a saved profile a different name. ⚠ This was unreachable by any route until General ▸ Profiles was built — the store could do it and nothing asked, so a profile auto-named `Profile 1` stayed that way permanently.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
    name: z.string().describe("The new name"),
  }),
  handler: ({ profile, name }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    // ⚠ Same refusal as `saveProfile`, and here the store's fallback is worse:
    // `rename` keeps the OLD name on an empty string, so a caller would be told
    // it succeeded and see nothing change.
    if (!name.trim()) return { error: "A profile needs a name." };
    useProfilesStore.getState().rename(found.profile.id, name);
    return { renamed: { id: found.profile.id, from: found.profile.name, to: name.trim() }, ...profilesResult() };
  },
});

register({
  name: "workspace.removeProfile",
  title: "Delete a saved profile",
  summary: "Delete a saved profile. The settings it holds stay as they are",
  description:
    "Delete one of this person's saved profiles. ⚠ Deletes the PROFILE, never the settings it holds: the live setup is untouched, so deleting the profile you are using changes nothing on screen — it only stops you switching back to it. ⚠ The two shipped profiles cannot be deleted, so a person may always get back to the shipped set.",
  kind: "mutate",
  params: z.object({
    profile: z.string().describe("A saved profile's name or id"),
  }),
  handler: ({ profile }) => {
    const found = findProfile(profile);
    if ("error" in found) return found;
    useProfilesStore.getState().remove(found.profile.id);
    return {
      removed: { id: found.profile.id, name: found.profile.name },
      ...profilesResult(),
      note: "The live settings and layout are unchanged — only the saved snapshot is gone.",
    };
  },
});

register({
  name: "workspace.reset",
  title: "Reset the workspace layout",
  summary: "Back to the shipped rail, menus and layout — the way out of a profile that hid something",
  description:
    "Back to the shipped rail, menus and dock. ⚠ The way out of a profile that hid the thing you need — including, on purpose, a workspace that hid the menu you would otherwise use to undo it.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    ws().reset();
    return { rail: drawnRail(VISIBLE_PANELS, ws().workspace.rail).map((p) => p.id) };
  },
});

/* ────────────────────────────────────────────────────────────────────────────
 * Collaboration — `spec.md` §13.3, `plan.md` A16.
 *
 * ⚠ **These exist because A13 says a capability is an ACTION before it is a
 * button.** Joining a room from a menu item and nowhere else would leave the
 * command palette, the keymap, automation and the agent surface unable to do
 * something the product does — and retrofitting that means auditing every click
 * handler, which is the cost A13 was written to avoid paying twice.
 * ──────────────────────────────────────────────────────────────────────────── */

register({
  name: "permission.shareView",
  title: "Share a dynamic view",
  summary: "Give people access to exactly the rows and columns a dynamic view exposes, or take it away",
  description:
    "Give people access to exactly the rows and columns a dynamic view exposes, or take it away. ⚠ REFUSED when the view's filter is one the server could not read the same way — see `shareable` on `permission.views`.",
  kind: "mutate",
  params: z
    .object({
      view: z.string().describe("Name or id"),
      with: z.array(z.string()).optional().describe("User ids/emails to share with; ADDS"),
      withGroups: z.array(z.string()).optional().describe("Group ids to share with; ADDS"),
      remove: z.array(z.string()).optional().describe("User or group ids to stop sharing with"),
    })
    .strict(),
  handler: ({ view, with: users, withGroups, remove }) => {
    const found =
      perms().dynamicViews.find((v) => v.id === view) ?? perms().dynamicViews.find((v) => v.name === view);
    if (!found) return { error: `No dynamic view: ${view}` };

    /**
     * ⚠ **The gate, and it is the reason this action exists rather than a
     * `principals` field on `permission.updateView`.** A filter the server reads
     * differently from this grid hands a recipient rows the author never saw in the
     * exposure count — §14.4's promise, broken at the one moment it matters.
     *
     * ⚠ Refused with the REASONS, because "cannot be shared" is not actionable and
     * "Finish is a date column" is.
     */
    const { sheet } = store();
    const check = viewIsShareable(sheet, found);
    if (!check.ok && (users?.length || withGroups?.length)) {
      return { error: `This view cannot be shared: ${check.reasons.join("; ")}` };
    }

    const dropped = new Set(remove ?? []);
    const principals = [
      ...found.principals.filter((p) => !dropped.has(p.id)),
      ...(users ?? []).map((id: string) => ({ kind: "user" as const, id })),
      ...(withGroups ?? []).map((id: string) => ({ kind: "group" as const, id })),
    ];
    // ⚠ De-duplicated on (kind, id): sharing twice is not sharing more, and a
    // duplicate would show up as a second recipient in every count.
    const seen = new Set<string>();
    const unique = principals.filter((p) => {
      const key = `${p.kind}:${p.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    perms().updateDynamicView(found.id, { principals: unique });
    return {
      view: found.name,
      sharedWith: unique.map((p) => `${p.kind}:${p.id}`),
      // ⚠ **What they will actually get**, not what was asked for. §14.4 is the
      // clause people misread, so the answer says it in rows and columns.
      exposure: viewExposure(sheet, { ...found, principals: unique }, (rowId) => {
        const r = sheet.rows.find((x) => x.id === rowId);
        return r ? matchesFilter(sheet, r, { filter: found.rows }) : false;
      }),
      note:
        "Nothing is granted until the workspace's permission model reaches a server — " +
        "every check happens there, and this is the authoring half.",
    };
  },
});

register({
  name: "collab.createRoom",
  title: "Start a room for this schedule",
  summary: "Start a sync room for this schedule and bind it to the file",
  description:
    "Mint a sync room for this schedule and bind it to the file. ⚠ Refuses if it is already in one — moving a schedule between rooms is not a thing to do by accident.",
  kind: "mutate",
  params: z.object({ force: z.boolean().optional().describe("Re-mint even if already in a room") }).strict(),
  handler: ({ force }) => {
    const sheet = store().sheet;
    if (sheet.roomId && !force) {
      return { error: `This schedule is already in room ${sheet.roomId}.`, room: sheet.roomId };
    }
    // ⚠ `project:` + an opaque id. The room id is what a colleague types to join,
    // so it is minted here and travels IN the file — see A16 and `sheet.roomId`.
    const room = `project:${newId("project")}`;
    store().setSheet({ ...store().sheet, roomId: room });
    return {
      room,
      note: "Give this id and the server address to whoever should join. Save the schedule to keep it.",
    };
  },
});

register({
  name: "collab.connect",
  title: "Connect to the room",
  summary: "Join this schedule's sync room",
  description:
    "Join this schedule's sync room. The address, your identity and your colour come from Settings ▸ Collaboration; the ROOM comes from the schedule itself, and the join code from the local secret store — a credential must never travel in a settings template.",
  kind: "mutate",
  params: z
    .object({
      /** ⚠ Overrides for one call. Absent means "use what is configured". */
      room: z.string().optional(),
      url: z.string().optional(),
      token: z.string().optional(),
    })
    .strict(),
  handler: ({ room, url, token }) => {
    const settings = useSettingsStore.getState().settings.collab;
    const sheet = useSheetStore.getState().sheet;
    const roomId = room ?? sheet.roomId;
    const serverUrl = url ?? settings.serverUrl;
    const secrets = useSecretsStore.getState().apiKeys;
    const resolvedToken = token ?? (secrets["collab.sessionToken"] || secrets["collab.joinCode"] || "");
    const vouched = resolvedToken.startsWith("ams_");
    const effectiveIdentity = settings.identity || (vouched ? (secrets["collab.sessionEmail"] ?? "") : "");
    // ⚠ Refuse with the REASON rather than dialling nothing. A connect that
    // silently does nothing is indistinguishable from a server that is down.
    // ⚠ **`error`, not `reason`** — every other action in this registry refuses with
    // `error`, and the one that did not had its refusals silently swallowed by the
    // first surface that tried to show them. A convention only helps while it is
    // one; a second word for the same thing is how a control ends up doing nothing
    // and saying nothing.
    if (!serverUrl) return { connected: false, error: "No server address is set (Settings ▸ Collaboration)." };
    if (!roomId) return { connected: false, error: "This schedule is not in a room yet." };
    if (!settings.identity && !vouched) return { connected: false, error: "No identity is set (Settings ▸ Collaboration)." };

    useCollabStore.getState().connect({
      // ⚠ Handed over rather than imported by `collabStore` itself: `state`
      // reaching back into `store` was the last cycle in `plan.md` §5's layer
      // graph, and the conductor is the surface that legitimately holds both.
      store: useSheetStore,
      url: serverUrl,
      room: roomId,
      sheetId: sheet.id,
      token: resolvedToken,
      // ⚠ `author` must be stable per user and UNIQUE per session: two tabs
      // sharing one author id tie on `ts`, then tie on `author`, and `beats`
      // calls that "neither wins" — the second write vanishes while its author
      // watches. Identity is the person; this is the person in this session.
      author: `${effectiveIdentity || "vouched"}#${crypto.randomUUID().slice(0, 8)}`,
      clientId: crypto.randomUUID(),
      ...(settings.identity ? { identity: settings.identity } : {}),
      name: settings.displayName || effectiveIdentity || "Signed-in user",
      color: settings.color,
    });
    const st = useCollabStore.getState();
    if (!st.serverInfo || st.serverUrl !== serverUrl) {
      void fetchServerInfo(serverUrl)
        .then((res) => {
          if ("info" in res) useCollabStore.getState().setServerInfo(res.info);
        })
        .catch(() => {});
    }
    return { connected: true, room: roomId, url: serverUrl, vouched };
  },
});

register({
  name: "collab.serverInfo",
  title: "Inspect collaboration server",
  summary: "Check server version, schema compatibility, and enabled sign-in methods (GET /info)",
  description:
    "Query the configured Amalgative Server's /info endpoint to check its version, Apache-2.0 license, expected Sequence wire schema version, and opt-in Email OTP / OIDC authentication settings.",
  kind: "read",
  params: z.object({ url: z.string().optional(), appRedirect: z.string().optional() }).strict(),
  handler: async ({ url, appRedirect }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const res = await fetchServerInfo(serverUrl);
    if ("error" in res) return res;
    useCollabStore.getState().setServerInfo(res.info);
    const serverSchema = res.info.schemas?.sequence ?? null;
    const redirect =
      appRedirect ??
      defaultAppRedirect(hasTauri(), typeof window !== "undefined" ? window.location : undefined);
    return {
      ...res.info,
      clientSchema: WIRE_SCHEMA_VERSION,
      serverSchema,
      schemaCompatible: !serverSchema || serverSchema.split(".")[0] === WIRE_SCHEMA_VERSION.split(".")[0],
      connectUri: res.info.connectUri ?? null,
      deepLinks: res.info.deepLinks ?? null,
      oidcStartUrl: getOidcStartUrl(serverUrl),
      loginUrl: getBrowserLoginUrl(serverUrl, redirect || undefined),
    };
  },
});

register({
  name: "collab.checkSession",
  title: "Check signed-in session",
  summary: "Inspect the current vouched ams_… session via GET /auth/session",
  description: "Verify the locally stored `ams_…` session token against `/auth/session` and refresh the signed-in email label.",
  kind: "read",
  params: z.object({ url: z.string().optional() }).strict(),
  handler: async ({ url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const secrets = useSecretsStore.getState();
    const token = secrets.apiKeys["collab.sessionToken"] ?? "";
    const res = await fetchAuthSession(serverUrl, token);
    if ("error" in res) return res;
    if (res.session.identity) secrets.setKey("collab.sessionEmail", res.session.identity);
    return { ok: true, session: res.session };
  },
});

register({
  name: "collab.listSessions",
  title: "List active sessions",
  summary: "List all active devices/sessions for your vouched identity via GET /auth/sessions",
  description: "List active collaboration sign-in sessions for your current `ams_…` identity across devices.",
  kind: "read",
  params: z.object({ url: z.string().optional() }).strict(),
  handler: async ({ url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    return listAuthSessions(serverUrl, token);
  },
});

register({
  name: "collab.logoutOthers",
  title: "Sign out other sessions",
  summary: "Revoke all other signed-in devices via POST /auth/logout-others",
  description: "Revoke every other active `ams_…` session for your identity on the collaboration server while keeping this device signed in.",
  kind: "mutate",
  guard: "none",
  params: z.object({ url: z.string().optional() }).strict(),
  handler: async ({ url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    return logoutOtherSessions(serverUrl, token);
  },
});

register({
  name: "collab.listRooms",
  title: "Discover workspace rooms",
  summary: "List persisted Sequence rooms and sheet IDs from GET /workspace/sheets",
  description:
    "List persisted Sequence rooms on the configured Amalgative Server using either the server admin token or a scoped workspace-owner token (`amw_…`). Read-only.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const res = await listWorkspaceSheets(publishDeps());
    if ("error" in res) return res;
    useCollabStore.getState().setWorkspaceRooms(res.sheets);
    return res;
  },
});

register({
  name: "collab.emailStart",
  title: "Start email OTP sign-in",
  summary: "Request a 6-digit one-time code from POST /auth/email/start",
  description:
    "Start Email OTP / Magic-Link sign-in against the configured Amalgative Server so Sequence can obtain a vouched `ams_…` session token.",
  kind: "mutate",
  guard: "none",
  params: z.object({ email: z.string().min(1), url: z.string().optional() }).strict(),
  handler: async ({ email, url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    return startEmailAuth(serverUrl, email);
  },
});

register({
  name: "collab.emailVerify",
  title: "Complete email OTP sign-in",
  summary: "Verify the 6-digit code and store the vouched ams_… session token locally",
  description:
    "Verify a challenge code via POST /auth/email/verify and save the returned vouched `ams_…` token locally in the device secret store.",
  kind: "mutate",
  guard: "none",
  params: z
    .object({
      challengeId: z.string().min(1),
      email: z.string().min(1),
      code: z.string().min(1),
      url: z.string().optional(),
    })
    .strict(),
  handler: async ({ challengeId, email, code, url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const res = await verifyEmailAuth(serverUrl, { challengeId, email, code });
    if ("error" in res) return res;
    useSecretsStore.getState().setKey("collab.sessionToken", res.token);
    useSecretsStore.getState().setKey("collab.sessionEmail", res.session.identity);
    return { ok: true, identity: res.session.identity };
  },
});

register({
  name: "collab.logout",
  title: "Sign out of collaboration server",
  summary: "Revoke the local vouched ams_… session token via POST /auth/logout",
  description: "Revoke the active `ams_…` session token on the server and clear it from the device secret store.",
  kind: "mutate",
  guard: "none",
  params: z.object({ url: z.string().optional() }).strict(),
  handler: async ({ url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    const secrets = useSecretsStore.getState();
    const token = secrets.apiKeys["collab.sessionToken"] ?? "";
    if (serverUrl && token) {
      await logoutAuthSession(serverUrl, token);
    }
    secrets.setKey("collab.sessionToken", "");
    secrets.setKey("collab.sessionEmail", "");
    return { signedOut: true };
  },
});

register({
  name: "collab.disconnect",
  title: "Leave the room",
  summary: "Stop syncing. Edits after this are local until you rejoin",
  description:
    "Stop syncing. ⚠ Edits made after this are local until you rejoin, and any conflicts already raised stay on screen — leaving is not an answer to them.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    useCollabStore.getState().disconnect();
    return { connected: false };
  },
});

register({
  name: "collab.setRoom",
  title: "Set this schedule's room",
  summary: "Bind this schedule to a sync room, or pass an empty id to unbind it",
  description:
    "Bind this schedule to a sync room, or pass an empty id to unbind it. ⚠ The room travels IN the file, because a room is a property of the schedule rather than of the person looking at it.",
  kind: "mutate",
  params: z.object({ room: z.string() }).strict(),
  handler: ({ room }) => {
    const store = useSheetStore.getState();
    store.setSheet({ ...store.sheet, roomId: room });
    return { room };
  },
});

register({
  name: "collab.status",
  title: "Collaboration status",
  summary: "Who is here, whether this client is connected, and how many local edits are waiting to be sent",
  description: "Who is here, whether this client is connected, and how many local edits are waiting to be sent.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const c = useCollabStore.getState();
    return {
      status: c.status,
      room: c.room,
      peers: c.peers.map((p) => ({ name: p.name, at: p.sheet?.rowId ?? null })),
      pending: c.pendingCount,
      conflicts: c.conflicts.length,
      ...(syncStatusWords(c) ? { sync: syncStatusWords(c)!.text } : {}),
      refused: c.refusals.length + c.commentRefusals.length,
      overwritten: c.overwrites.length,
    };
  },
});

function pickOverwrites(index: number | undefined): { picked: OfflineOverwrite[] } | { error: string } {
  const all = useCollabStore.getState().overwrites;
  if (all.length === 0) return { error: "None of your offline changes replaced a value written meanwhile." };
  if (index === undefined) return { picked: [...all] };
  const one = all[index - 1];
  return one ? { picked: [one] } : { error: `There is no overwritten cell number ${index} — there ${all.length === 1 ? "is 1" : `are ${all.length}`}.` };
}

register({
  name: "collab.pendingChanges",
  title: "Changes not yet sent",
  summary: "List your changes the room has not received yet, any it refused and why, and any offline change that replaced a colleague's value",
  description:
    "Lists, in plain words: every change of yours the room has not yet received (waiting, or sent and not yet confirmed), kept on this computer so a restart or a crash does not lose them; every change the room REFUSED, with why and the value in full so it can be copied back; and every change you made offline that replaced a value a colleague wrote meanwhile, with who wrote it. Numbers in `overwritten` are what `collab.keepTheirs` and `collab.keepMine` take.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const c = useCollabStore.getState();
    const sheet = liveSheet(useSheetStore.getState());
    const words = syncStatusWords(c);
    return {
      status: words?.text ?? (c.status === "live" ? "All changes sent" : "Not in a room"),
      waiting: c.pendingCount,
      changes: c.outbox.map((e) => ({
        change: changeLine(e.label ?? describeChange(sheet, e.op), e.op),
        state: c.unconfirmedSeqs.includes(e.seq) ? "sent, not yet confirmed" : "waiting",
      })),
      refused: [
        ...c.refusals.map((r) => ({
          change: changeLine(r.label ?? describeChange(sheet, r.op), r.op),
          why: refusalWords(r.reason, r.detail),
        })),
        ...c.commentRefusals.map((r) => ({ change: changeLine(describeChange(sheet, r.op), r.op), why: refusalWords(r.reason) })),
      ],
      overwritten: c.overwrites.map((o, i) => ({
        number: i + 1,
        where: describeChange(sheet, { kind: "cell", sheetId: o.sheetId, rowId: o.rowId, columnId: o.columnId, value: o.mine, ts: 0, author: "" }),
        yours: showValue(o.mine),
        theirs: showValue(o.theirs),
        by: whoWrote(o.by),
      })),
    };
  },
});

register({
  name: "collab.retrySend",
  title: "Send now",
  summary: "Reconnect to the room now instead of waiting, and send whatever is waiting",
  description:
    "Reconnects to the room straight away rather than at the next backoff step, or — when already connected — sends a waiting backlog without waiting for its next batch. Changes are never lost by waiting: they are kept on this computer until the room confirms it has them.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const c = useCollabStore.getState();
    if (!c.retrySend()) {
      return {
        error:
          c.pendingCount > 0
            ? `You are not connected to a room. ${c.pendingCount} ${c.pendingCount === 1 ? "change is" : "changes are"} waiting — connect to the room (Tools ▸ Connect to the room) to send ${c.pendingCount === 1 ? "it" : "them"}.`
            : "You are not connected to a room.",
      };
    }
    return { retrying: true, waiting: useCollabStore.getState().pendingCount };
  },
});

register({
  name: "collab.keepTheirs",
  title: "Keep their value",
  summary: "Undo an offline change of yours that replaced a value a colleague wrote meanwhile, putting their value back",
  description:
    "For a change you made offline that replaced a value a colleague wrote while you were away: put their value back. It is an ordinary new edit — it shows here, reaches the room and goes on your undo history. `number` is the one from `collab.pendingChanges`; without it, every listed cell gets their value back.",
  kind: "mutate",
  params: z.object({ number: z.number().int().positive().optional().describe("Which overwritten cell, from collab.pendingChanges; all when absent") }).strict(),
  handler: ({ number }) => {
    const pick = pickOverwrites(number);
    if ("error" in pick) return pick;
    const sheet = liveSheet(useSheetStore.getState());
    if (pick.picked.some((o) => String(useSheetStore.getState().sheet.id) !== o.sheetId)) {
      return { error: "That change belongs to another schedule. Open it to put their value back." };
    }
    for (const o of pick.picked) useCollabStore.getState().keepTheirs(o);
    return {
      restored: pick.picked.map((o) => `${describeChange(sheet, { kind: "cell", sheetId: o.sheetId, rowId: o.rowId, columnId: o.columnId, value: o.theirs, ts: 0, author: "" })}: ${showValue(o.theirs)}`),
    };
  },
});

register({
  name: "collab.keepMine",
  title: "Keep my value",
  summary: "Keep an offline change of yours that replaced a colleague's value, and stop showing the notice",
  description:
    "Keep the change you made offline, which replaced a value a colleague wrote meanwhile, and stop showing it. Writes nothing — your value is already what everyone has. `number` is the one from `collab.pendingChanges`; without it, every notice is cleared.",
  kind: "mutate",
  params: z.object({ number: z.number().int().positive().optional().describe("Which overwritten cell, from collab.pendingChanges; all when absent") }).strict(),
  handler: ({ number }) => {
    const pick = pickOverwrites(number);
    if ("error" in pick) return pick;
    for (const o of pick.picked) useCollabStore.getState().keepMine(o);
    return { kept: pick.picked.length };
  },
});

register({
  name: "collab.dismissRefused",
  title: "Clear refused changes",
  summary: "Clear the list of changes the room refused — they were never sent anywhere",
  description:
    "Clear the list of changes the room refused. ⚠ Those changes never reached anyone; the list is the only record of what was in them, so copy anything you still need first (`collab.pendingChanges` lists them with their values).",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const c = useCollabStore.getState();
    const n = c.refusals.length + c.commentRefusals.length;
    if (n === 0) return { error: "No refused changes to clear." };
    c.dismissRefusals();
    return { cleared: n };
  },
});

// ---------------------------------------------------------------------------
// §14.3 — published read-only links
// ---------------------------------------------------------------------------

/**
 * ⚠⚠ **`publish.link` is the FIRST action in this product to carry §3.1's
 * `confirm` guard**, and the guard has existed unused since Phase 0. §3.1 names
 * published links in its own list of outward-facing things, beside transmittals
 * and scheduled delivery: *"an agent must never be able to email forty
 * subcontractors"*. Publishing a programme to a URL anyone holding it can open is
 * the same act with a different envelope.
 *
 * ⚠ The consequence, which is the point rather than a side effect: **the MCP
 * bridge cannot publish.** It dispatches without consent and receives the refusal
 * — an agent may compose the export and must not be the thing that releases it.
 */
function publishDeps() {
  const settings = useSettingsStore.getState().settings.collab;
  return {
    serverUrl: settings.serverUrl,
    // ⚠ In `secretsStore` beside the join code, never in settings: a credential
    // must not travel in an exported settings template.
    adminToken: useSecretsStore.getState().apiKeys["collab.adminToken"] ?? "",
  };
}

register({
  name: "publish.link",
  title: "Publish a read-only link…",
  summary: "Publish this schedule as a read-only link anyone can open without an account",
  description:
    "Publish this schedule as a read-only link anyone can open without an account. ⚠ It serves a STATIC EXPORT frozen at this moment — a PDF of the current output template — so it does not update when the schedule does; re-publish for a fresh one. Optional expiry, password and a no-download flag. ⚠ The link carries YOUR access, frozen: it shows what you can see, not what the recipient could see, so publish the template that says what you mean to say. The URL is returned ONCE and cannot be recovered — the server keeps only a hash of it.",
  kind: "mutate",
  // ⚠ §3.1: outward-facing. See the note above.
  guard: "confirm",
  params: z
    .object({
      templateId: z.string().optional().describe("Which output template to plot. Default: the active one"),
      expiresInDays: z.number().int().positive().max(3650).optional(),
      password: z.string().min(1).optional(),
      noDownload: z.boolean().optional(),
    })
    .strict(),
  handler: async ({ templateId, expiresInDays, password, noDownload }) => {
    const deps = publishDeps();
    // ⚠ Refused BEFORE the plot: rendering a 40-page programme and then finding
    // there is nowhere to send it wastes the only slow part of this.
    const pre = publishPreflight(deps);
    if ("error" in pre) return pre;

    const ctx = await readyPlotContext(templateId);
    if ("error" in ctx) return ctx;
    const [{ plot }, { pagesToPdf }, { faceLibrary }] = await Promise.all([
      import("../../output/plot"),
      import("../../output/pdf"),
      import("../../output/faceStore"),
    ]);
    const out = plot(ctx.input);
    const bytes = pagesToPdf(out.pages, { library: faceLibrary() });
    const sheet = useSheetStore.getState().sheet;
    const settings = useSettingsStore.getState().settings;
    const identity = settings.collab.identity;
    const now = Date.now();

    /**
     * §18.2.1's Collaboration ▸ Sharing, at WORKSPACE scope. ⚠ Applied HERE
     * rather than in the panel so an agent calling this action gets the firm's
     * standard too — the panel pre-fills the same values so the person sees what
     * they are about to publish, and this is the authority if the two disagree.
     */
    const opts = withShareDefaults({ expiresInDays, password, noDownload }, settings.sharing);

    const minted = await mintPublishedLink(deps, {
      capability: "viewSheet",
      targetId: sheet.id,
      ...(opts.expiresInDays ? { expiresAt: now + opts.expiresInDays * 86_400_000 } : {}),
      ...(opts.password ? { password: opts.password } : {}),
      ...(opts.noDownload ? { noDownload: opts.noDownload } : {}),
      // ⚠ A DECLARED name, and worth what `hello.identity` is worth on self-hosted
      // — useful in the listing, no kind of proof.
      createdBy: identity || "unknown",
      contentType: "application/pdf",
      filename: `${sheet.name || "Schedule"}.pdf`,
      renderedAt: now,
      bytesBase64: bytesToBase64(bytes),
    });
    if ("error" in minted) return minted;
    return {
      url: minted.url,
      id: minted.id,
      pages: out.pageCount,
      template: ctx.template.name,
      note: "Copy this URL now — the server keeps only a hash of it and cannot show it again.",
    };
  },
});

/**
 * ⚠ **One shape for one thing.** This action RESHAPES a link — `revokedAt` becomes
 * `revoked`, epoch ms become ISO strings — and the panel that reads it used to be
 * typed as the raw wire row, so it looked for `revokedAt` on an object that no
 * longer had one. A revoked link therefore rendered as live, with a Revoke button,
 * against a server that had already killed it. **TypeScript did not catch it
 * because the dispatch result was CAST**, and a cast is a claim rather than a
 * check. Exporting the type is what makes the compiler the thing that notices.
 */
export interface PublishedLinkSummary {
  id: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  accessCount: number;
  revoked: boolean;
  hasPassword: boolean;
}

export function summarizeLink(l: PublishedLinkRow): PublishedLinkSummary {
  return {
    id: l.id,
    createdBy: l.createdBy,
    createdAt: new Date(l.createdAt).toISOString(),
    expiresAt: l.expiresAt ? new Date(l.expiresAt).toISOString() : null,
    accessCount: l.accessCount,
    revoked: l.revokedAt !== null,
    hasPassword: l.hasPassword,
  };
}

register({
  name: "publish.list",
  title: "Published links…",
  summary: "Every link this workspace has published, with how often each has been opened",
  description:
    "Every link this workspace has published, with their access counts. ⚠ A revoked link is still LISTED — revocation is a stamp, so 'when did this stop working' has an answer — and its stored export is gone.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const listed = await listPublishedLinks(publishDeps());
    if ("error" in listed) return listed;
    return { links: listed.links.map(summarizeLink) };
  },
});

register({
  name: "publish.revoke",
  title: "Revoke a published link",
  summary: "Stop a published link working, immediately",
  description:
    "Stop a published link working, immediately. ⚠ Its stored export is DELETED with it: the row survives so the link stays listed with its access count, but the schedule somebody has withdrawn does not stay sitting on a server that serves it without an account. ⚠ There is no un-revoke — re-publish instead.",
  kind: "mutate",
  // ⚠ Not guarded. `confirm` is about outward-facing RELEASE (§3.1); withdrawing
  // access is the safe direction, and a guard on it would put a dialog between a
  // person and the fastest thing they can do about a link they regret.
  params: z.object({ id: z.string().min(1) }).strict(),
  handler: async ({ id }) => {
    const done = await revokePublishedLink(publishDeps(), id);
    if ("error" in done) return done;
    return { revoked: id };
  },
});

// ---------------------------------------------------------------------------
// docs/hosting.md §4a — the permission model, delivered to the server
// ---------------------------------------------------------------------------

/**
 * ⚠⚠ **D12 said the whole permissions surface lives in Sequence; invariant 6 says
 * only the SERVER may believe it. Until these two actions there was no way for the
 * rules to travel between the two.** The panel has authored a model since
 * 2026-07-28 that the server had no way to receive.
 *
 * ⚠ **`permission.push` carries §3.1's `confirm` guard**, and it is a judgement
 * call worth stating: §3.1's list names outward-facing SENDING — transmittals,
 * scheduled delivery, notifications, published links — and this is neither a send
 * nor a bulk date move. It is guarded because of what it does rather than what it
 * resembles: **it replaces, wholly and immediately, what every other person on that
 * server may see.** One push can revoke a team or hand a stranger a workspace, with
 * no undo on the far side. ⚠ The consequence is deliberate — an agent may draft a
 * model and may not install it. ⚠ If §3.1 is ever revised, this is an extension of
 * its list and wants a clause of its own rather than remaining an inference.
 */
register({
  name: "permission.push",
  title: "Send the permission model to the server…",
  summary: "Send the roles and dynamic views authored here to the server, which is what actually enforces them",
  description:
    "Send this workspace's authored roles and dynamic views to the collaboration server, which is the only thing that enforces them. ⚠ It REPLACES the server's model wholly — anything authored elsewhere and not present here is gone, and if two admins push at once the last one wins and the other is not told. ⚠ The server stamps its OWN workspace id. ⚠ Needs the server admin token (Permissions panel): self-hosted has no other authentication.",
  kind: "mutate",
  guard: "confirm",
  params: NO_ARGS,
  handler: async () => {
    const { assignments, dynamicViews } = usePermissionsStore.getState();
    const out = await pushPermissionModel(publishDeps(), { assignments, dynamicViews });
    if ("error" in out) return out;
    return {
      workspaceId: out.workspaceId,
      assignments: out.assignments,
      dynamicViews: out.dynamicViews,
      note: "The server now enforces this model for everyone who connects.",
    };
  },
});

register({
  name: "permission.pull",
  title: "What is the server enforcing?",
  summary: "Read back the permission model the server is really enforcing, to compare it with the authored one",
  description:
    "Read back the permission model the server is actually enforcing, so an authored model can be compared with a live one. ⚠ A NULL model means nothing is authored there, which grants nobody anything — it never means 'no restrictions'. ⚠ Read-only: this never changes what is on the server or in this app.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const out = await pullPermissionModel(publishDeps());
    if ("error" in out) return out;
    const local = usePermissionsStore.getState();
    return {
      workspaceId: out.workspaceId,
      enforcing: out.model
        ? { assignments: out.model.assignments.length, dynamicViews: out.model.dynamicViews.length }
        : null,
      authoredHere: { assignments: local.assignments.length, dynamicViews: local.dynamicViews.length },
      // ⚠ A count comparison, not a diff. Saying "in sync" from two numbers would
      // be a claim this cannot support — two models can agree on counts and differ
      // on every rule in them.
      note: out.model
        ? "Counts only. Equal counts are not proof the two models agree."
        : "The server is enforcing NOTHING, which grants nobody anything.",
    };
  },
});

register({
  name: "collab.cloudMe",
  title: "Load cloud user profile",
  summary: "Fetch signed-in Cloud profile from GET /cloud/me (Server v0.2.12+)",
  description: "Query `GET /cloud/me` using the stored `ams_…` session token and store the profile in `collabStore`.",
  kind: "read",
  params: z.object({ url: z.string().optional() }).strict(),
  handler: async ({ url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    const res = await fetchCloudMe(serverUrl, token);
    if ("error" in res) return res;
    useCollabStore.getState().setCloudProfile(res.profile);
    return { ok: true, profile: res.profile };
  },
});

register({
  name: "collab.cloudProjects",
  title: "List cloud projects",
  summary: "Fetch member-filtered Cloud projects from GET /cloud/projects (Server v0.2.12+)",
  description: "Query `GET /cloud/projects` using the stored `ams_…` session token and store the projects in `collabStore`.",
  kind: "read",
  params: z.object({ url: z.string().optional() }).strict(),
  handler: async ({ url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    const res = await fetchCloudProjects(serverUrl, token);
    if ("error" in res) return res;
    useCollabStore.getState().setCloudProjects(res.projects);
    return { ok: true, projects: res.projects };
  },
});

register({
  name: "collab.applyConnectUri",
  title: "Apply server pairing URI",
  summary: "Configure collaboration server URL from amalgative://connect?url=… pairing URI",
  description: "Validate an `amalgative://connect?url=…` pairing URI (or direct HTTP/WS server URL) and save it to `Settings ▸ Collaboration`.",
  kind: "mutate",
  params: z.object({ uri: z.string().min(1) }).strict(),
  handler: ({ uri }) => {
    const parsed = parseConnectUri(uri);
    if (!parsed) return { error: "Invalid pairing URI — expected amalgative://connect?url=… with an http/https/ws/wss target." };
    useSettingsStore.getState().update((s) => ({
      ...s,
      collab: { ...s.collab, serverUrl: parsed.serverUrl },
    }));
    return { ok: true, serverUrl: parsed.serverUrl, ...(parsed.room ? { room: parsed.room } : {}) };
  },
});

register({
  name: "collab.cloudProjectLinks",
  title: "List cloud project hub links",
  summary: "Fetch deep-linkable resources for a Cloud project (GET /cloud/projects/:id/links)",
  description: "Query `GET /cloud/projects/:id/links` using the stored `ams_…` session token and return links including `openUrl` and `webOpenUrl`.",
  kind: "read",
  params: z.object({ projectId: z.string().min(1), url: z.string().optional() }).strict(),
  handler: async ({ projectId, url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    return await fetchCloudProjectLinks(serverUrl, token, projectId);
  },
});

register({
  name: "collab.cloudOrg",
  title: "Load cloud organization",
  summary: "Fetch the active Cloud organization summary (GET /cloud/org)",
  description: "Query `GET /cloud/org` using the stored `ams_…` session token to inspect org name, plan, and defaultRole.",
  kind: "read",
  params: z.object({ url: z.string().optional() }).strict(),
  handler: async ({ url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    return await fetchCloudOrg(serverUrl, token);
  },
});

register({
  name: "collab.cloudCreateProject",
  title: "Create cloud project",
  summary: "Create a new project in the active Cloud organization (POST /cloud/projects)",
  description: "Org-owner self-serve creation via `POST /cloud/projects`. Appends the created project to `collabStore.cloudProjects`.",
  kind: "mutate",
  params: z.object({ name: z.string().min(1), description: z.string().optional(), url: z.string().optional() }).strict(),
  handler: async ({ name, description, url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    const res = await createCloudProject(serverUrl, token, { name, description });
    if ("error" in res) return res;
    const prev = useCollabStore.getState().cloudProjects;
    useCollabStore.getState().setCloudProjects([...prev, res.project]);
    return res;
  },
});

register({
  name: "collab.cloudBillingCheckout",
  title: "Start cloud billing checkout",
  summary: "Request a Cloud billing checkout URL (POST /cloud/billing/checkout)",
  description: "Org-owner self-serve checkout session creation via `POST /cloud/billing/checkout` (returns a validated HTTP(S) URL).",
  kind: "read",
  params: z.object({ plan: z.string().optional(), returnUrl: z.string().optional(), url: z.string().optional() }).strict(),
  handler: async ({ plan, returnUrl, url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    return await createCloudBillingCheckout(serverUrl, token, { plan, returnUrl });
  },
});

register({
  name: "collab.cloudBillingPortal",
  title: "Open cloud billing portal",
  summary: "Request a Cloud billing portal URL (POST /cloud/billing/portal)",
  description: "Org-owner self-serve billing portal session creation via `POST /cloud/billing/portal` (returns a validated HTTP(S) URL).",
  kind: "read",
  params: z.object({ returnUrl: z.string().optional(), url: z.string().optional() }).strict(),
  handler: async ({ returnUrl, url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    return await createCloudBillingPortal(serverUrl, token, { returnUrl });
  },
});

register({
  name: "collab.cloudUpdateOrg",
  title: "Update cloud organization",
  summary: "Rename or update settings on the active Cloud organization (PATCH /cloud/org)",
  description: "Org-owner self-serve update via `PATCH /cloud/org` for organization name, default role, or billing email.",
  kind: "mutate",
  params: z
    .object({
      name: z.string().min(1).optional(),
      defaultRole: z.string().optional(),
      billingEmail: z.string().optional(),
      url: z.string().optional(),
    })
    .strict(),
  handler: async ({ name, defaultRole, billingEmail, url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    return await updateCloudOrg(serverUrl, token, {
      ...(name !== undefined ? { name } : {}),
      ...(defaultRole !== undefined ? { defaultRole } : {}),
      ...(billingEmail !== undefined ? { billingEmail } : {}),
    });
  },
});

register({
  name: "collab.cloudDeleteProject",
  title: "Delete cloud project",
  summary: "Delete a project from the active Cloud organization (DELETE /cloud/projects/:id)",
  description: "Org-owner self-serve deletion via `DELETE /cloud/projects/:id`. Removes the deleted project from `collabStore.cloudProjects`.",
  kind: "mutate",
  params: z.object({ projectId: z.string().min(1), url: z.string().optional() }).strict(),
  handler: async ({ projectId, url }) => {
    const serverUrl = url ?? useSettingsStore.getState().settings.collab.serverUrl;
    if (!serverUrl) return { error: "No server address is set (Settings ▸ Collaboration)." };
    const token = useSecretsStore.getState().apiKeys["collab.sessionToken"] ?? "";
    const res = await deleteCloudProject(serverUrl, token, projectId);
    if ("error" in res) return res;
    const prev = useCollabStore.getState().cloudProjects;
    useCollabStore.getState().setCloudProjects(prev.filter((p) => p.id !== projectId));
    return { ok: true, deleted: true, projectId };
  },
});
