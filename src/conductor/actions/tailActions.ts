import { NO_ARGS, register, store } from "./context";
import { isFormula, parse } from "../../engine/formula/parse";
import { z } from "zod";
import { isPanelEnabled, PANELS } from "../../panels/panels";
import { dropdownColorsOf, isMultiSelectDropdown, valuesFor } from "../../model/dropdownValues";
import { choiceContext, choicesFor, visibleChoices } from "../../model/cellChoices";
import { DEFAULT_SYMBOL_SET } from "../../model/symbols";
import { checkColumnRules } from "../../model/columnRules";
import { DATE_FORMATS, columnDateFormat } from "../../model/displayFormat";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { serializeScheduleStatus } from "../../model/scheduleStatus";
import { buildScheduleStatusDocument } from "../../model/scheduleStatusExport";
import { FilterSchema } from "../../model/view";
import { openPanel } from "../../model/viewSurfaces";
import { readSetting, searchSettings, validateSetting } from "../../model/settingsTree";
import { useSettingsStore } from "../../state/settingsStore";
import { useNotificationsStore } from "../../state/notificationsStore";
import { useKeybindingsStore } from "../../state/keybindingsStore";
import { useWorkspaceSettingsStore } from "../../state/workspaceSettingsStore";
import { LADDER, explainScope, resolveScope } from "../../model/settingScope";
import { unreadCount, DIGEST_CADENCES, notificationsToCsv } from "../../model/notification";
import { scenarioThreadOf } from "../../model/scenarioShare";
import { rowLabel } from "../../model/rowLabel";
import { scenariosSheet } from "../../store/sheetStore";
import { usePermissionsStore } from "../../state/permissionsStore";
import { parseChord, keys } from "../../keys";
import { bindRefusal, chordConflicts, moveKey, resetKeys } from "../../state/keybindingsEdit";

/* ─── §16.2's Build quantity link ─────────────────────────────────────────── */

register({
  name: "quantity.import",
  title: "Import quantities from Build",
  summary: "Read the quantities Build has published. It never overwrites one you have accepted",
  description:
    "Read the quantity-link document Build's QEXPORT writes. ⚠⚠ It NEVER rewrites an " +
    "accepted quantity: a row whose quantity has moved is FLAGGED out of date and shows old " +
    "versus new, because a schedule that changed because somebody moved a wall, without telling " +
    "anyone, is worse than a stale one. ⚠ A link no row is bound to is reported, never turned " +
    "into a row — what work a quantity represents is Sequence's to author. ⚠ A bound row whose " +
    "link vanished KEEPS its quantity. ⚠ Build owns the quantity; Sequence owns duration and cost.",
  kind: "mutate",
  params: z.object({ text: z.string().min(1) }),
  handler: ({ text }) => {
    const outcome = store().importQuantities(text);
    if ("refused" in outcome) throw new Error(outcome.refused);
    return outcome;
  },
});

register({
  name: "schedule.exportStatus",
  title: "Export schedule status for Build",
  summary: "Write the schedule-status document that Build reads to colour a view",
  description:
    "Write the schedule-status document — what Build colours a view by. " +
    "⚠⚠ It carries DATES, not just a status: a status is computed AT a date and the 4D scrub is " +
    "a date SLIDER, so a document of statuses could colour only the data date and nothing else. " +
    "⚠ Keyed by phase NAME and by link id, because a phase covers elements no row is bound to " +
    "while a link covers a row in no phase. ⚠ A phase here is a name that ARRIVED from Build — " +
    "Sequence authors no phase list, which is how \"the same phase\" holds by construction. " +
    "⚠ Only ACCEPTED quantities colour; `incoming` is what Build now says and nobody has taken on.",
  kind: "read",
  params: z.object({
    /**
     * ⚠ Sequence authors no project number — nothing in `spec.md` gives it one — so it is passed
     * or left empty rather than invented. It is metadata for a reader, never a key.
     */
    projectNumber: z.string().optional(),
    /** Optional 4D companion export preset (`full` | `draft-bim` | `redline-4d`). */
    preset: z.enum(["full", "draft-bim", "redline-4d"]).default("full"),
  }),
  handler: ({ projectNumber, preset }) => {
    const { sheet, derived } = store();
    // ⚠ A sheet the engine will not schedule has no dates to export, and a document of invented
    // ones would colour a model from nothing. Refused with the reason rather than emitted empty.
    if (!derived) {
      throw new Error(
        "This sheet has no schedule to export — turn scheduling on, and fix any dependency cycle first.",
      );
    }
    const document = buildScheduleStatusDocument(sheet, derived, {
      name: sheet.name,
      number: projectNumber ?? "",
    });
    const stem = (sheet.name || "schedule").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "schedule";
    const filenameSuffix = preset === "draft-bim" ? "-draft-4d" : preset === "redline-4d" ? "-redline-4d" : "";
    const targetApp = preset === "draft-bim" ? "Draft BIM" : preset === "redline-4d" ? "Redline 3D" : "Build / 4D";
    const phaseNames = [...new Set(document.entries.filter((e) => e.kind === "phase").map((e) => e.key))].sort();
    return {
      text: serializeScheduleStatus(document),
      dataDate: document.dataDate,
      phases: document.entries.filter((e) => e.kind === "phase").length,
      links: document.entries.filter((e) => e.kind === "link").length,
      preset,
      targetApp,
      filename: `${stem}${filenameSuffix}.amsts`,
      phaseNames,
      // ⚠ Reported, because zero is the answer a person needs explaining: nothing is bound to a
      // Build link yet, so there is nothing for Build to colour and the document is honest but
      // empty. Silence here would read as a broken export.
      note:
        document.entries.length === 0
          ? "No row is bound to a Build quantity, so this document colours nothing. Import a " +
            "quantity-link document and bind a row first."
          : null,
    };
  },
});

register({
  name: "quantity.bind",
  title: "Bind a row to a Build quantity",
  summary: "Point a row's quantity column at one of Build's links",
  description:
    "Point a row's quantity column at one of Build's links. ⚠ **This is the act that " +
    "makes a quantity a row's** — an import alone changes nothing, because it only touches " +
    "bindings that already exist. ⚠ One binding per (row, column): re-binding replaces, since a " +
    "cell with two quantities has no rule for which it shows.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().min(1),
    columnId: z.string().min(1),
    linkId: z.string().min(1),
    text: z.string().min(1),
  }),
  handler: ({ rowId, columnId, linkId, text }) => {
    const outcome = store().importQuantities(text);
    if ("refused" in outcome) throw new Error(outcome.refused);
    const link = outcome.links.find((l) => l.id === linkId);
    if (!link) {
      throw new Error(
        `That document has no link "${linkId}". It carries: ${outcome.links.map((l) => l.id).join(", ") || "(none)"}`,
      );
    }
    store().bindQuantity(rowId as never, columnId as never, link);
    return { rowId, columnId, linkId, value: link.value, unit: link.unit, basis: link.basisText };
  },
});

register({
  name: "quantity.accept",
  title: "Accept Build's new quantity",
  summary: "Take what Build now says a row's quantity is",
  description:
    "Take what Build now says for one row. ⚠⚠ **The only thing in the mechanism that " +
    "changes what a row is worth**, and it is a deliberate act — everything else can flag, " +
    "report and explain, and nothing else can rewrite.",
  kind: "mutate",
  params: z.object({ rowId: z.string().optional(), columnId: z.string().optional() }),
  handler: ({ rowId, columnId }) => {
    const r = rowId ?? store().selection.rowId;
    const c = columnId ?? store().selection.columnId;
    if (!r || !c) throw new Error("Select the quantity cell to accept, or name a row and column.");
    store().acceptQuantity(r as never, c as never);
    return { rowId: r, columnId: c };
  },
});

// ---- §13.5's notifications ------------------------------------------------
//
// ⚠ Invariant 9: none of the centre may be reachable only by clicking. The panel
// authors the same things these do.
//
// ⚠⚠ **None of these carries a `confirm` guard, and that is the correct reading
// of §3.1 rather than an omission.** `conductor.ts` names notifications among the
// outward-facing acts needing human approval — but what it means is SENDING one,
// which is §13.5's email channel and belongs to a server. Reading your own
// centre, marking something read, and choosing what to follow are none of them
// outward-facing: nothing leaves this machine. `publish.link` remains the guard's
// only user until something here actually sends.

register({
  name: "notifications.list",
  title: "List notifications",
  summary: "What you have been told and why, newest first",
  description:
    "The notification centre — what you have been told and why, newest first. ⚠ Each carries its CAUSE: the notification says why, not just that something changed. ⚠ A notification marked `heldFor` was DEFERRED into the digest by quiet hours or your hourly cap — it was never discarded, and it is shown here regardless. ⚠ You are never notified about your own actions, so working alone this is empty, which is correct rather than broken.",
  kind: "read",
  params: z.object({ unreadOnly: z.boolean().optional() }).strict(),
  handler: ({ unreadOnly }) => {
    const s = useNotificationsStore.getState();
    const me = useSettingsStore.getState().settings.collab.identity || "";
    const rows = [...s.notifications]
      .reverse()
      .filter((n) => (unreadOnly ? !n.read : true))
      .map((n) => ({
        id: n.id,
        at: n.at,
        kind: n.kind,
        cause: n.cause,
        actor: n.actor,
        rowId: n.rowId,
        read: n.read,
        heldFor: n.heldFor,
      }));
    return {
      // ⚠ Reported even when zero: an empty centre with no identity set means
      // "nothing can be addressed to you", which is a different fact from
      // "nothing happened", and an agent cannot tell them apart otherwise.
      identity: me || null,
      unread: unreadCount(s.notifications, me),
      total: s.notifications.length,
      notifications: rows,
    };
  },
});

register({
  name: "notifications.exportCsv",
  title: "Export notifications CSV",
  summary: "Serialize notifications (newest first, optionally filtered) to CSV text",
  description:
    "Export notifications from the in-app notification centre to CSV (timestamp, kind, read status, actor, target row/scenario, cause, and digest hold reason).",
  kind: "read",
  params: z
    .object({
      unreadOnly: z.boolean().optional(),
      kind: z.enum(["all", "mention", "alert"]).optional(),
      query: z.string().optional(),
    })
    .strict(),
  handler: ({ unreadOnly, kind, query }) => {
    const notifStore = useNotificationsStore.getState();
    const state = store();
    const sheet = state.sheet;
    const scenarioNames = new Map(scenariosSheet(state).scenarios.map((x) => [x.id, x.name]));
    const resolveRowName = (rowId: string) => {
      const thread = scenarioThreadOf(rowId);
      if (thread) {
        const named = scenarioNames.get(thread.scenarioId);
        return named ? `scenario ${named}` : "scenario conversation";
      }
      return rowLabel(sheet.rows, sheet.columns, rowId);
    };
    const q = (query ?? "").trim().toLowerCase();
    const filtered = [...notifStore.notifications].reverse().filter((n) => {
      if (unreadOnly && n.read) return false;
      if (kind === "mention" && n.kind !== "mention") return false;
      if (kind === "alert" && n.kind !== "alert") return false;
      if (q) {
        const hay = `${n.cause} ${n.actor ?? ""} ${n.kind} ${n.rowId ? resolveRowName(n.rowId) : ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-notifications.csv`,
      csv: notificationsToCsv(filtered, resolveRowName),
      count: filtered.length,
    };
  },
});

register({
  name: "notifications.read",
  title: "Mark a notification read",
  summary: "Mark a notification read, or all of them, or put one back to unread",
  description:
    "Mark one notification read, or all of them with `all`. Pass `read: false` to put one back to unread.",
  kind: "mutate",
  params: z.object({ id: z.string().optional(), all: z.boolean().optional(), read: z.boolean().optional() }).strict(),
  handler: ({ id, all, read }) => {
    const s = useNotificationsStore.getState();
    if (all) {
      s.markAllRead();
      return { marked: "all" };
    }
    if (!id) return { error: "Name a notification id, or pass all: true. Call notifications.list for the ids." };
    if (!s.notifications.some((n) => n.id === id)) {
      return { error: `No such notification: ${id}. Call notifications.list for the ids.` };
    }
    s.markRead(id, read ?? true);
    return { id, read: read ?? true };
  },
});

register({
  name: "notifications.follow",
  title: "Follow something",
  summary: "Follow this schedule, a row, a saved view or a filter",
  description:
    "Notification subscriptions — follow this schedule, one row, a saved view, or a filter. ⚠ You are ALREADY notified about every @mention and about any thread you have spoken in, whether or not you follow anything: this adds to that, it does not replace it. ⚠ A per-target `cadence` overrides your digest setting for this one thing; omit it to inherit.",
  kind: "mutate",
  params: z
    .object({
      /**
       * ⚠⚠ **`filter` WAS MISSING HERE UNTIL 2026-08-29, AND EVERYTHING BEHIND IT
       * WAS ALREADY BUILT.** `SubscriptionTargetSchema` has carried four kinds
       * since it was written; `subscriptionCovers` handles `filter`; three tests
       * exercise that branch; and `App.tsx`'s injected `matchRow` implements it
       * against §3.4's `matchesFilter`. **The only thing missing was this list**,
       * so §13.5's own worked example — *"notify me about anything critical in
       * this project" is a filter subscription* — could not be expressed.
       *
       * ⚠⚠ **AND THE DESCRIPTION ABOVE ALREADY PROMISED IT** — *"a saved view, or
       * a filter"* — so the sentence and the schema contradicted each other
       * inside ONE registration. **A door that advertises what it refuses is
       * worse than one that stays quiet**, and it is the same defect
       * `column.convertType` had against `column.insert`.
       *
       * ⚠ It is the shape the comment below this one warns about, committed one
       * field above the warning: **the same rule at N doors**. `enumDoors` now
       * compares this list against the model's union so it cannot drift again.
       */
      target: z
        .enum(["sheet", "row", "view", "filter"])
        .describe("What to follow. `row` uses the selected row unless rowId is given; `filter` takes a filter."),
      rowId: z.string().optional(),
      viewId: z.string().optional(),
      /**
       * ⚠ §3.4's `FilterSchema`, never a second condition model — the same reuse
       * `model/notification.ts` insists on. An INLINE filter rather than a named
       * one because that is what the model stores: `view` already covers
       * following something saved, and §13.5's example is an expression.
       */
      filter: FilterSchema.optional(),
      // ⚠⚠ **`DIGEST_CADENCES`, not the literals.** This list is defined once in
      // `model/notification.ts` and was spelled out at three doors — the model,
      // this action and the settings schema. They AGREED, which is the only
      // reason nobody noticed: *the same rule at N doors* only bites when one
      // is extended, and then the new value is accepted by the model and
      // refused by every route that could set it.
      cadence: z.enum(DIGEST_CADENCES).optional(),
    })
    .strict(),
  handler: ({ target, rowId, viewId, filter, cadence }) => {
    const s = useNotificationsStore.getState();
    if (target === "sheet") {
      const sub = s.subscribe({ kind: "sheet" }, cadence ?? null);
      return { id: sub.id, following: "this schedule", cadence: sub.cadence };
    }
    if (target === "row") {
      const r = rowId ?? store().selection.rowId;
      if (!r) return { error: "Select a row to follow, or name one with rowId." };
      if (!store().sheet.rows.some((x) => String(x.id) === String(r))) {
        return { error: `No such row: ${r}` };
      }
      const sub = s.subscribe({ kind: "row", rowId: r as never }, cadence ?? null);
      return { id: sub.id, following: `row ${r}`, cadence: sub.cadence };
    }
    if (target === "filter") {
      // ⚠ Refused rather than defaulted. An empty filter matches every row, so a
      // caller who forgot the argument would silently get a SHEET subscription
      // wearing a filter's name — the quiet wrong answer this repo keeps finding.
      if (!filter || filter.conditions.length === 0) {
        return { error: "Give a filter with at least one condition. An empty filter follows the whole schedule — use target: \"sheet\" if that is what you mean." };
      }
      const sub = s.subscribe({ kind: "filter", filter }, cadence ?? null);
      return { id: sub.id, following: `a filter of ${filter.conditions.length} condition(s)`, cadence: sub.cadence };
    }
    if (!viewId) return { error: "Name a view with viewId. Call view.list for the ids." };
    if (!store().sheet.views.some((v) => String(v.id) === viewId)) {
      return { error: `No such view: ${viewId}. Call view.list for the ids.` };
    }
    const sub = s.subscribe({ kind: "view", viewId: viewId as never }, cadence ?? null);
    return { id: sub.id, following: `view ${viewId}`, cadence: sub.cadence };
  },
});

register({
  name: "notifications.unfollow",
  title: "Stop following something",
  summary: "Remove one subscription",
  description:
    "Remove one subscription. ⚠ It does NOT stop @mentions reaching you, and it does not leave a thread you have spoken in — both are unconditional.",
  kind: "mutate",
  params: z.object({ id: z.string() }).strict(),
  handler: ({ id }) => {
    const s = useNotificationsStore.getState();
    if (!s.subscriptions.some((x) => x.id === id)) {
      return { error: `No such subscription: ${id}. Call notifications.following for the ids.` };
    }
    s.unsubscribe(id);
    return { unfollowed: id };
  },
});

register({
  name: "notifications.following",
  title: "List what you follow",
  summary: "What you follow, and how often each one tells you",
  description:
    "Your notification subscriptions, with the cadence each resolves to. ⚠ `cadence: null` means it inherits your digest setting rather than being off — the two are different, and collapsing them would make changing your default silently skip every subscription made before it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    digestDefault: useSettingsStore.getState().settings.notifications.digest,
    subscriptions: useNotificationsStore.getState().subscriptions.map((s) => ({
      id: s.id,
      target: s.target,
      cadence: s.cadence,
      inherits: s.cadence === null,
    })),
  }),
});

register({
  name: "notifications.open",
  title: "Notifications",
  summary: "Open the notification centre in the rail",
  description: "Open the notification centre in the rail.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    openPanel("notifications");
    const s = useNotificationsStore.getState();
    const me = useSettingsStore.getState().settings.collab.identity || "";
    return { unread: unreadCount(s.notifications, me), total: s.notifications.length };
  },
});

// ---- View ▸ Panels --------------------------------------------------------
//
// ⚠⚠ **This whole submenu was DEAD.** `MenuBar.tsx` generates an item per panel
// named `panel.<id>`, `enabled()` is `conductor.has(item.action)`, and **no
// `panel.*` action was registered anywhere** — so all fourteen rendered disabled,
// including the nine that are built and reachable from the rail one icon away.
// A submenu of greyed items for features that exist is worse than no submenu: it
// reads as "not built yet" about things that are.
//
// ⚠ **Generated from `PANELS`, and only for `built: true`.** An unbuilt panel
// stays unregistered and therefore stays greyed, which is exactly the behaviour
// `panels.ts` documents ("`built: false` items render disabled rather than
// hidden"). Registering all fourteen would have made five stubs clickable.
//
// ⚠ One registration loop rather than fourteen hand-written blocks, because the
// list is data and a hand-kept copy is the thing that goes stale — the same
// argument `settings.list` makes for covering the whole settings tree.
for (const panel of PANELS) {
  if (!isPanelEnabled(panel)) continue;
  register({
    name: `panel.${panel.id}`,
    title: panel.label,
    // ⚠ Derived, and it is the one place a derived summary is right: every one
    // of these is the same sentence with a different noun, so writing sixteen
    // by hand would be sixteen chances to drift from the label beside them.
    summary: `Open the ${panel.label} panel`,
    description: `Open the ${panel.label} panel — the same as clicking its icon on the activity rail.`,
    kind: "read",
    params: NO_ARGS,
    handler: () => {
      openPanel(panel.id);
      return { opened: panel.id, spec: panel.spec };
    },
  });
}

// ---- `keymap.md` open item 1 — the user's own key bindings ----------------
//
// ⚠ Invariant 9: rebinding must not be reachable only by editing a file by hand.
//
// ⚠⚠ **THIS SAID "there is no rebinding UI, and §18.2.1's General ▸ Shortcuts
// stays planned until there is". BOTH ARE FALSE and were when written below.**
// `ui/ShortcutsSettings.tsx` captures a chord and calls `setBindings`, and
// `SettingsPanel.tsx` renders it as General ▸ Shortcuts —
// `profileActions.test.ts` asserts that surface is reported. ⚠ Twenty-two lines
// down, the same file already said so: "it is no longer the only one:
// `ShortcutsSettings.tsx` renders them". **One file, two comments, one of them
// describing a product that no longer exists.**

register({
  name: "keys.list",
  title: "List key bindings",
  summary: "Every key binding the app will act on, plus anything in your keybindings file that could not be read",
  description:
    "Every binding the app will act on, shipped and user, plus anything in your `keybindings.json` that could not be read. ⚠ `source` says which layer a binding came from — later layers win, so a `user` entry beats the `default` for the same chord. ⚠ `problems` is reported rather than dropped: a chord or `when` clause that does not parse is SKIPPED, never defaulted to always-on, because a binding whose guard is unreadable must not fire everywhere.",
  kind: "read",
  params: z.object({ command: z.string().optional() }).strict(),
  handler: ({ command }) => {
    const all = keys.all().filter((b) => (command ? b.command === command : true));
    return {
      platform: keys.platformInfo,
      bindings: all.map((b) => ({
        key: b.chord,
        command: b.command,
        when: b.when ?? null,
        title: b.title ?? null,
        source: b.source,
      })),
      // ⚠ `problems` accumulated in the registry from the day it was written
      // with NO consumer at all, and this action was the first to surface them.
      // ⚠ It is no longer the only one: `ShortcutsSettings.tsx` renders them
      // under "Could not be read", and says in its own comment that they were
      // "reported to nobody until `keys.list` landed". **Corrected 2026-08-22 —
      // this said "nothing else reads them", which was true when written.**
      // ⚠ Both still matter: a person reads the panel, an agent reads this.
      problems: keys.problems.map((p) => ({
        key: p.binding.key,
        command: p.binding.command,
        source: p.source,
        reason: p.reason,
      })),
      userLayer: useKeybindingsStore.getState().bindings,
    };
  },
});

register({
  name: "keys.bind",
  title: "Rebind a key",
  summary: "Add or replace a binding in your own layer",
  description:
    "Add or replace a binding in your own layer. Pass `replaces` to MOVE an existing binding — the shipped chord is turned off and its `when` and arguments travel with it, which is what the Keyboard shortcuts screen's Record does. ⚠⚠ **Takes effect IMMEDIATELY** — this said RESTART, because the registry could only append; it now rebuilds its contents in place, so every holder of the singleton keeps a live reference. ⚠ REFUSES a reserved chord — a bare printable key (it types into the cell), Delete and Backspace, the keys the grid and timeline handle themselves, and on the web Ctrl/Cmd+W/Q/T/N. ⚠ `shadows` names what else the chord already does: taking it is allowed, doing so unknowingly is how a person loses Undo. ⚠ Prefix the command with `-` to UNBIND a shipped default (`-row.indent`); `keys.unbind` does the same by name.",
  kind: "mutate",
  params: z
    .object({
      key: z.string().min(1).describe("A written chord: `Ctrl/Cmd+Shift+]`, `Alt+Shift+→`, `F9`"),
      command: z.string().min(1).describe("An action name, or `-name` to unbind a default"),
      when: z.string().optional().describe("A `when.ts` clause. Omit for always"),
      replaces: z.string().optional().describe("The chord this binding moves FROM — turns that one off"),
    })
    .strict(),
  handler: async ({ key, command, when, replaces }) => {
    // ⚠ The screen and this action are one door: both refuse here, both move through `moveKey`.
    const refused = bindRefusal(key, command);
    if (refused) return { error: refused };
    if (replaces !== undefined) return moveKey({ key, command, when, replaces });
    const shadows = command.startsWith("-") ? [] : chordConflicts(parseChord(key)!, command);
    const store = useKeybindingsStore.getState();
    // ⚠ Replace by chord+command so binding the same pair twice does not grow the
    // file — the registry would resolve it identically, and a file that silently
    // accumulates duplicates is one nobody can read afterwards.
    const rest = store.bindings.filter((b) => !(b.key === key && b.command === command));
    const next = [...rest, { key, command, ...(when === undefined ? {} : { when }) }];
    await store.setBindings(next);
    return { bound: { key, command, when: when ?? null }, appliesOn: "now", total: next.length, shadows };
  },
});

register({
  name: "keys.reset",
  title: "Reset key bindings",
  summary: "Put one key binding back as shipped, or all of them",
  description:
    "Name a `key` and a `command` to put that ONE binding back as shipped (or remove it, if it is one of your own); name neither to drop your whole layer. ⚠ Takes effect immediately — see `keys.bind`. ⚠ A binding may be named by the chord it has NOW or the chord it shipped with.",
  kind: "mutate",
  params: z.object({ key: z.string().optional(), command: z.string().optional() }).strict(),
  handler: async ({ key, command }) => {
    if (key !== undefined || command !== undefined) return resetKeys({ key, command });
    const had = useKeybindingsStore.getState().bindings.length;
    await useKeybindingsStore.getState().reset();
    return { cleared: had, appliesOn: "now" };
  },
});

// ---- §18.1's scope ladder --------------------------------------------------
//
// ⚠ Invariant 9: a workspace standard must not be settable only by clicking —
// and today it is not settable by clicking at all, so these ARE the surface.
// The panel shows which scope won; it does not yet author the workspace value.

register({
  name: "settings.scope",
  title: "Show a setting's scopes",
  summary: "Every scope with an opinion about one setting, which one wins, and why",
  description:
    "Every scope that has an opinion about one setting, which one applies, and why. ⚠⚠ `ignored: true` means a BROADER scope has locked it and a narrower value is being suppressed, which must be visible: 'a person changing a value that will be ignored is being lied to'. ⚠ `user` is deliberately not on this ladder — it is split by context (screen versus deliverable) rather than by specificity.",
  kind: "read",
  params: z.object({ path: z.string() }).strict(),
  handler: ({ path }) => {
    const ws = useWorkspaceSettingsStore.getState().values[path];
    const proj = useSettingsStore.getState().project[path];
    const r = resolveScope({
      ...(ws === undefined ? {} : { workspace: ws }),
      ...(proj === undefined ? {} : { project: proj }),
    });
    return {
      path,
      // ⚠ Reported beside the ladder, never folded into it — see the action's note.
      userValue: readSetting(useSettingsStore.getState().settings, path),
      applies: r.value,
      scope: r.scope,
      lockedBy: r.lockedBy,
      ignored: r.ignored,
      explanation: explainScope(r),
      ladder: LADDER,
      stored: { workspace: ws ?? null, project: proj ?? null, sheet: null, view: null },
    };
  },
});

register({
  name: "settings.setWorkspace",
  title: "Set a workspace standard",
  summary: "Author a value as a workspace standard rather than your own preference",
  description:
    "Author a value at WORKSPACE scope, the standard a firm sets once (filed beside output templates and rate tables). ⚠⚠ `locked: true` makes it a POLICY rather than a DEFAULT: narrower scopes may not override it, and that difference is visible wherever the setting is shown. ⚠ Only the workspace rung has storage today — project, sheet and view are on the ladder and have nowhere to live yet.",
  kind: "mutate",
  params: z
    .object({
      path: z.string(),
      value: z.unknown(),
      locked: z.boolean().optional().describe("Make it a policy — narrower scopes may not override"),
      clear: z.boolean().optional().describe("Remove the workspace's opinion entirely"),
    })
    .strict(),
  handler: async ({ path, value, locked, clear }) => {
    const def = searchSettings("").find((x) => x.setting.path === path);
    if (!def) {
      return { error: `No such setting: ${path}. Call settings.list for the paths.` };
    }
    const store = useWorkspaceSettingsStore.getState();
    if (clear) {
      await store.clear(path);
      return { path, cleared: true };
    }
    // ⚠ Validated through the TREE's declared type, not `UserSettingsSchema` —
    // its fields are `.catch(default)` so a bad value is SUBSTITUTED rather than
    // rejected, and `safeParse` cannot validate input at all. `settings.set`
    // records the same reasoning.
    const bad = validateSetting(def.setting.type, value);
    if (bad) return { error: `${path}: ${bad}` };
    await store.set(path, value, locked);
    return { path, value, locked: locked ?? false, scope: "workspace" };
  },
});

register({
  name: "column.setHeaderStyle",
  title: "Angle a column's header",
  summary: "The angle a column's header is drawn at, and where it sits across the column",
  description:
    "The angle a column's header is drawn at (0-90 degrees from horizontal) and where it sits across its column (start, middle, end). Both override the output template's defaults. ⚠ Pass `null` to clear either and fall back to the template; pass `clear: true` for both. ⚠ The default alignment DEPENDS on the angle — a level header starts at the leading edge, a rotated one is centred — so there is no number that means \"automatic\", which is why clearing is a separate request from setting. ⚠ The grid's header menu offers 0, 45 and 90 as one-click presets — they are the ones that matter — and \"Header angle…\" opens a dialog for any other value in the range.",
  kind: "mutate",
  params: z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      angle: z.number().min(0).max(90).nullable().optional(),
      align: z.enum(["start", "middle", "end"]).nullable().optional(),
      clear: z.boolean().optional().describe("Drop both, so the template's defaults apply"),
    })
    .strict(),
  handler: ({ columnId, angle, align, clear }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };
    if (clear) {
      store().setColumnHeaderStyle(id as never, { angle: null, align: null });
      return { columnId: id, angle: null, align: null };
    }
    if (angle === undefined && align === undefined) {
      return { error: "Nothing to set — give an angle, an alignment, or clear: true." };
    }
    store().setColumnHeaderStyle(id as never, { angle, align });
    const now = store().sheet.columns.find((c) => c.id === id)!;
    return { columnId: id, angle: now.headerAngle ?? null, align: now.headerAlign ?? null };
  },
});

register({
  name: "column.setDateFormat",
  title: "Set a column's date format",
  summary: "Override how dates display in one date column, or use the global date format",
  description:
    "Sets or clears a per-column display date format (`iso`, `mdy`, `dmy`, `medium`) on a `date` column. Pass `format: null` or `clear: true` to fall back to the global setting.",
  kind: "mutate",
  params: z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      format: z.enum(DATE_FORMATS).nullable().optional(),
      clear: z.boolean().optional().describe("Clear the column override so the global date format applies"),
    })
    .strict(),
  handler: ({ columnId, format, clear }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };
    if (col.type !== "date") return { error: `“${col.name}” is not a date column.` };
    if (!clear && format === undefined) {
      return { error: "Nothing to set — give a date format, or clear: true." };
    }
    store().setColumnDateFormat(id as never, clear ? null : (format ?? null));
    const updated = store().sheet.columns.find((c) => c.id === id);
    return { columnId: id, format: columnDateFormat(updated) };
  },
});

register({
  name: "column.setValues",
  title: "Set a dropdown's list of values",
  summary: "What a dropdown column offers, in the order it offers them",
  description:
    "What a dropdown column OFFERS, in the order it offers them. Drives the cell picker, the board's lanes and the grid's group order, and is what `restrictToListValues` refuses against. ⚠ An empty list CLEARS the authored one, after which a SYSTEM dropdown falls back to its own vocabulary (constraints, scheduling, duration types, accruals) and a user column offers nothing. ⚠ Offering values and REFUSING everything else are separate: this offers, `column.setValidation`'s `restrictToListValues` refuses.",
  kind: "mutate",
  params: z.object({
    columnId: z.string().min(1),
    values: z.array(z.string()).describe("In display order. Blank entries and case-insensitive duplicates are dropped."),
    colors: z
      .record(z.string())
      .optional()
      .describe("Optional pill colour hex map keyed by option value."),
    multiSelect: z
      .boolean()
      .optional()
      .describe("When set, toggle multi-value comma-separated selection for this dropdown column."),
  }),
  handler: ({ columnId, values, colors, multiSelect }) => {
    const s = store();
    const column = s.sheet.columns.find((c) => c.id === columnId);
    if (!column) return { error: `No column: ${columnId}` };
    /**
     * ⚠ Refused on a non-dropdown rather than stored and ignored. Three of the
     * four readers key on the column being a dropdown, so a list on a text
     * column would be data nothing ever reads — the exact shape this whole
     * change exists to remove.
     */
    if (column.type !== "dropdown") {
      return { error: `“${column.name}” is a ${column.type} column; only a dropdown offers a list of values.` };
    }
    s.setColumnValues(columnId, values, { colors, multiSelect });
    const after = store().sheet.columns.find((c) => c.id === columnId)!;
    const afterColors = dropdownColorsOf(after);
    return {
      columnId,
      values: valuesFor(after),
      stored: (after.options.values as string[] | undefined) ?? null,
      ...(Object.keys(afterColors).length > 0 ? { colors: afterColors } : {}),
      ...(isMultiSelectDropdown(after) ? { multiSelect: true } : {}),
    };
  },
});

/**
 * §2.1's cell pickers, for an agent — what the grid's cell editor OFFERS.
 *
 * ⚠⚠ **Invariant 9's other direction.** The picker shows a person the symbol
 * palette and the people a contact column knows; without this an agent writing a
 * status or an owner would have to guess the set's spelling ("Green"? "green"?
 * "G"?) or the owner's ("Sam Reid" or "S. Reid"). Read-only, and answered by
 * `choicesFor` — the function the picker itself calls — so the two cannot drift.
 */
register({
  name: "column.choices",
  title: "List what a column offers",
  summary: "The values a column's cell picker offers — a dropdown's list, a symbol set, the known people",
  description:
    "What a column's cell picker offers, in the order it offers them: a dropdown's values (authored, else a system column's own vocabulary), a symbol column's icon set (each with its mark), a contact column's known people (you, the people roles are granted to, the people in the resource pool, and every name already in this sheet's contact columns — each with where it came from), or the resource pool's names for the assignment column. `free` says whether a value OFF the list is accepted: always for a contact (a new person is typed in by name), never for a symbol, and for a dropdown unless restrict-to-list is set. `many` says the cell holds several, comma-separated — every contact column but the Owner. ⚠ A column type with no picker is an error, not an empty list; an empty list means the picker exists and has nothing to offer yet. Pass `query` to filter as typing in the editor does.",
  kind: "read",
  params: z
    .object({
      column: z.string().optional().describe("A column name or id. Defaults to the selected column"),
      query: z.string().optional().describe("Keep only choices containing this text, any case"),
    })
    .strict(),
  handler: ({ column: wanted, query }) => {
    const s = store();
    const columns = s.sheet.columns;
    const needle = wanted?.trim().toLowerCase();
    const column = wanted
      ? (columns.find((c) => c.id === wanted) ?? columns.find((c) => c.name.toLowerCase() === needle))
      : columns.find((c) => c.id === s.selection.columnId);
    if (!column) {
      return {
        error: wanted
          ? `No column "${wanted}". This sheet has: ${columns.map((c) => c.name).join(", ")}.`
          : "Select a column first, or name one.",
      };
    }
    const offered = choicesFor(
      column,
      choiceContext({
        pool: useResourcePoolStore.getState().pool,
        grants: usePermissionsStore.getState().assignments,
        collab: useSettingsStore.getState().settings.collab,
        columns,
        rows: s.sheet.rows,
        sheets: s.sheets,
        activeSheetId: s.sheet.id,
        activeRowId: s.selection.rowId ?? undefined,
      }),
    );
    if (!offered) {
      return { error: `“${column.name}” is a ${column.type} column, which has no list to choose from.` };
    }
    const shown = query ? visibleChoices(offered.choices, query, "", offered.many) : offered.choices;
    return {
      columnId: column.id,
      name: column.name,
      type: column.type,
      ...(column.type === "symbol" ? { symbolSet: column.options.symbolSet ?? DEFAULT_SYMBOL_SET } : {}),
      free: offered.free,
      many: offered.many,
      choices: shown.map((c) => ({
        value: c.value,
        ...(c.glyph ? { mark: c.glyph } : {}),
        ...(c.hint ? { from: c.hint } : {}),
      })),
    };
  },
});

register({
  name: "column.setFormula",
  title: "Set a column's formula",
  summary: "One formula for every row in the column, including rows added later",
  description:
    "A formula set on the column applies to every row and to new rows automatically; per-cell overrides are permitted and flagged. Pass `formula` with a leading `=`, or `clear: true` to remove it. \u26a0\u26a0 It writes NOTHING into any cell: the formula is applied when the sheet is EVALUATED, so a row added tomorrow is computed by the same pass. Stamping it into every cell on assignment is the obvious implementation and the wrong one \u2014 it makes every later row a bug, and clearing the column formula becomes a migration. \u26a0\u26a0 It also never overwrites anything. A cell holding its own formula keeps it, which is what makes an override an override; and a cell holding a TYPED VALUE keeps that too, because somebody typed it \u2014 a column gaining a formula must not silently erase numbers on every row at once. Only an empty cell takes the column's formula. \u26a0 The formula is validated here rather than at evaluation, so an unparseable one is refused with the parser's own message instead of appearing as an error on every row of the column.",
  kind: "mutate",
  params: z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      formula: z.string().optional().describe("A formula with its leading `=`, e.g. `=[Cost]@row * 2`"),
      clear: z.boolean().optional().describe("Remove the column's formula"),
    })
    .strict(),
  handler: ({ columnId, formula, clear }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };

    if (clear) {
      store().setColumnFormula(id as never, null);
      return { columnId: id, formula: null };
    }
    if (formula === undefined) {
      return { error: "Pass a formula, or `clear: true` to remove the one that is there." };
    }
    /*
     * \u26a0\u26a0 REFUSED HERE RATHER THAN AT EVALUATION. An unparseable column formula would
     * otherwise produce the same error on EVERY ROW of the column at once \u2014 a wall of identical
     * red that says nothing about where it came from. The parser's own message is better than
     * anything this could write, so it is passed through.
     */
    if (!isFormula(formula)) {
      return { error: `A formula starts with "=". Got: ${formula}` };
    }
    try {
      parse(formula);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
    store().setColumnFormula(id as never, formula);
    return { columnId: id, formula };
  },
});

register({
  name: "column.setValidation",
  title: "Set a column's validation rules",
  summary: "What a column will accept — required, unique, a range, a pattern, or a fixed list",
  description:
    "What a column will accept: required, unique, a numeric min/max, a regular-expression pattern, and restrict-to-list for a dropdown. Omit a field to leave it as it is; pass NULL for `min`, `max` or `pattern` to remove just that one; pass `clear: true` to remove every rule. \u26a0 A minimum above the maximum is refused \u2014 such a column rejects every value that will ever be typed into it and `validate()` gives no reason beyond \"out of range\". ⚠⚠ Nothing could author these until 2026-08-14: `coerce.ts`'s `validate()` implemented all six and the grid called it on every cell commit, but no writer existed, so `col.validation` was always undefined and the check returned null on its first line for every cell. ⚠ The three BOOLEAN rules are ticks on the grid's header menu; min, max and pattern need a typed value and are in its \"Validation rules…\" dialog. Until 2026-08-19 there was no dialog primitive at all and those three were reachable HERE and nowhere else — authorable by an agent and not by the person whose column it is.",
  kind: "mutate",
  params: z
    .object({
      columnId: z.string().optional().describe("Defaults to the selected column"),
      required: z.boolean().optional(),
      unique: z.boolean().optional(),
      /**
       * ⚠ NULLABLE, on `column.setHeaderStyle`'s reasoning. Omitting a field
       * leaves that rule alone — which is what makes a one-rule change safe —
       * so before this there was no way to remove a SINGLE rule at all:
       * `clear: true` drops all six. Pass null to drop just this one.
       */
      min: z.number().nullable().optional(),
      max: z.number().nullable().optional(),
      pattern: z
        .string()
        .nullable()
        .optional()
        .describe("A JavaScript regular expression, as source text. Null removes it"),
      restrictToListValues: z.boolean().optional(),
      clear: z.boolean().optional().describe("Remove every rule from the column"),
    })
    .strict(),
  handler: ({ columnId, clear, ...rules }) => {
    const id = columnId ?? store().selection.columnId;
    if (!id) return { error: "No column given and none selected." };
    const col = store().sheet.columns.find((c) => c.id === id);
    if (!col) return { error: `No such column: ${id}` };

    if (clear) {
      store().setColumnValidation(id as never, null);
      return { columnId: id, validation: null };
    }
    // ⚠ MERGED onto what is there, not replaced. An agent setting `required`
    // must not silently drop a `pattern` somebody authored — the params are all
    // optional precisely so a caller can change one rule, and a replace would
    // make every partial call a destructive one.
    const next = { ...(col.validation ?? {}) };
    for (const [k, v] of Object.entries(rules)) {
      if (v === undefined) continue;
      // ⚠ null REMOVES the rule; undefined left it alone two lines up. Storing
      // the null instead would put it through `ColumnValidationSchema`, whose
      // fields are optional and not nullable, and the sheet would stop parsing.
      if (v === null) delete (next as Record<string, unknown>)[k];
      else (next as Record<string, unknown>)[k] = v;
    }
    /**
     * ⚠⚠ The SAME check the dialog runs — `model/columnRules.ts`. A rule refused
     * in one surface and accepted in the other is a limit on the person rather
     * than on the data, and this is the surface an agent uses.
     *
     * ⚠ A bad pattern is refused HERE rather than stored and swallowed later:
     * `validate()` catches a broken regex and returns null, "a config bug, not
     * the user's problem", which is right at checking time and wrong at
     * authoring time — it would accept the rule and then never enforce it.
     */
    const problem = checkColumnRules(next);
    if (problem) return { error: problem };
    store().setColumnValidation(id as never, next);
    return { columnId: id, validation: next };
  },
});
