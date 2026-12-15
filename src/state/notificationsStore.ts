/**
 * §13.5's notification centre, held per person.
 *
 * The production caller for `model/notification.ts`, landing in the commit after
 * it rather than being left declared-and-dead — this product keeps finding
 * modules finished at both ends with nothing in the middle.
 *
 * ## ⚠⚠ The asymmetry with §13.4's history, which runs the OTHER WAY
 *
 * `historyStore` deliberately does **not** record a colleague's change:
 * attributing a remote op to whoever is at this keyboard is the one lie an audit
 * trail cannot afford, and `isApplyingRemote` exists to prevent it.
 *
 * **Notifications are the exact opposite, and reusing history's rule here would
 * produce a centre that is always empty.** A notification is *by definition*
 * about something somebody else did. So `applyRemote` — the one path history
 * refuses — is the main path that must produce notifications, and a local
 * mutation produces none *for this user* because they are the actor.
 *
 * ⚠ **That filtering is NOT a second gate.** It falls out of the model's rule 1
 * ("nobody is notified about their own action") with no extra check, which is
 * why both paths call the same recorder and neither asks where the event came
 * from. Two gates would be two things to keep in step.
 *
 * ## ⚠⚠ This client keeps only ITS OWN notifications
 *
 * `notificationsFor` returns one per recipient, because the rules are the same
 * wherever they run. **Everything not addressed to this person is dropped on the
 * floor here.** Keeping them would build a local index of who is being told what
 * about which row — a roster leak by another name, of exactly the kind §14.2's
 * `seesRoster` was added to close, and reachable by anybody who opens the panel.
 *
 * ⚠ The consequence, stated rather than hidden: **a colleague's notifications are
 * produced on their machine, not sent from here.** That is right for the local
 * half and it is also why §13.5's email is a server obligation and not a missing
 * function in this file.
 *
 * ## ⚠ What "who I am" is worth
 *
 * The recipient is matched against `settings.collab.identity`, a DECLARED name —
 * the same caveat §13.1's comments and §13.4's history carry, for the same
 * reason. A mention resolves by that string and by nothing else, matching
 * `addMentionGrant`'s principal id, because there is no directory to resolve
 * against. Two people who type the same name are the same person to this product.
 */

import { activeBaseline } from "../model/baseline";
import { rowLabel } from "../model/rowLabel";
import { create } from "zustand";
import { evaluateAlerts, firedSince, type Alert, type AlertThresholds } from "../model/alert";
import { ownerReaderFor } from "../model/owner";
import type { Sheet } from "../model/index";
import type { ScheduleResult } from "../engine/schedule/types";
import {
  cadenceFor,
  holdReasonFor,
  notificationsFor,
  parseStoredCentres,
  QuietHoursSchema,
  type CommentEvent,
  type DigestCadence,
  type Notification,
  type StoredCentre,
  type Subscription,
  type SubscriptionTarget,
} from "../model/notification";
import type { Comment } from "../model/comment";
import { newId } from "../model/ids";
import { useSettingsStore } from "./settingsStore";
import { roomIdentities } from "./knownIdentities";
import { configLoad, configSave } from "../ipc/commands";

/** The workspace-level blob name. Lowercase slug — the Rust side validates it. */
const CONFIG_NAME = "notifications";

/**
 * ⚠ A bound, like `HISTORY_LIMIT`. The centre is a working surface, not a record
 * — §13.4's log is the thing with retention obligations, and a notification is a
 * pointer to an event that is durably recorded elsewhere. Dropping the oldest is
 * therefore not data loss here, which is the one place in this feature where
 * that sentence is true.
 */
export const NOTIFICATION_LIMIT = 500;

interface NotificationsState {
  notifications: Notification[];
  subscriptions: Subscription[];

  /**
   * How a `filter` or `view` subscription decides whether a row is in it.
   *
   * ⚠ **Injected, because evaluating §3.4's conditions needs `render/grid/arrange`
   * and `plan.md` §5 points model → engine → render, never back.** A store that
   * imported a renderer could not be tested without one.
   *
   * ⚠ **The default refuses every row, and that is deliberate.** An unevaluable
   * subscription must not fire: a notification sent on a guess is worse than one
   * not sent, because it is indistinguishable from a correct one. The shell sets
   * this at startup; a test that wants matching passes its own.
   */
  matchRow: (rowId: string, target: SubscriptionTarget) => boolean;
  setMatchRow: (fn: (rowId: string, target: SubscriptionTarget) => boolean) => void;

  /** Produce and file the notifications one comment event owes this user. */
  recordComment: (
    event: CommentEvent,
    ctx: { allComments: Comment[]; at: number; me?: string },
  ) => Notification[];

  /**
   * File §5.3's alerts as notifications for whoever is at this machine.
   *
   * ⚠⚠ **Alerts bypass SUBSCRIPTIONS entirely.** They are not about something a
   * person did, so "do you follow this row" is the wrong question — a programme
   * going critical is not something you opt into hearing. They still pass through
   * the cap and quiet hours, which are about VOLUME rather than relevance, and
   * §5.3's own justification for the cap is the flood these could cause.
   *
   * ⚠ `actor` is empty: nobody caused a recalculation. Attributing it to whoever
   * last pressed a key is the misattribution §13.4 refuses for the same reason.
   */
  recordAlerts: (alerts: Alert[], at: number) => Notification[];

  /**
   * §11.4's "alert someone" — an automation rule's in-app alert, to the recipients the RULE names.
   *
   * ⚠ Unlike `recordAlerts`, the recipients are chosen by the rule's author, not derived. ⚠ With nobody
   * resolvable (no owner on the row, no identity set) it is filed to whoever is at this machine rather
   * than dropped: an alert a rule was written to send, silently sent to nobody, is the silent
   * failure §13.5 forbids. Cap and quiet hours apply as they do to every alert.
   * ⚠⚠ An EMPTY recipient is "you, with no name set" and is KEPT. It used to be filtered out with
   * `filter(Boolean)`, so "the row's owner and you" reached only the owner whenever the row had one.
   * A caller with nobody to name passes nobody, not an empty string.
   */
  recordAutomationAlert: (alert: { rowId: string | null; ruleId: string; cause: string; recipients: string[]; actor: string }, at: number) => Notification[];

  markRead: (id: string, read?: boolean) => void;
  markAllRead: () => void;

  subscribe: (target: SubscriptionTarget, cadence?: DigestCadence | null) => Subscription;
  unsubscribe: (id: string) => void;
  setCadence: (id: string, cadence: DigestCadence | null) => void;

  /** Replace the set — a different programme was opened. */
  load: (notifications: Notification[], subscriptions: Subscription[]) => void;
  clear: () => void;

  /**
   * Which programme's centre is in memory, so `persist` knows where to write it.
   *
   * ⚠ `null` means nothing has been hydrated and **persisting is refused**. A
   * save keyed on a guessed id would write one programme's follow list under
   * another's, which is unrecoverable and silent.
   *
   * ⚠⚠ **It stays `null` for an UNSAVED programme, deliberately.** `demoSheet()`
   * mints a fresh `sheet.id` on every launch, so a new sheet has no durable
   * identity to key a centre against: hydrating one would match nothing and would
   * add an orphan key to the stored blob on every app start. A saved file keeps
   * its id inside the `.ammg`, so reopening it matches — which is why `hydrate`
   * is called from the OPEN paths and from nowhere else. **The panel says so**
   * rather than letting subscriptions look durable and vanish on reload. Found by
   * reloading the running app; the suite has no storage and cannot see it.
   */
  sheetId: string | null;

  /**
   * Swap to a programme's stored centre. Called on every file open.
   *
   * ⚠ Not called at startup — see `sheetId` for why an unsaved programme is
   * deliberately left unhydrated.
   */
  hydrate: (sheetId: string) => Promise<void>;
}

/**
 * ⚠ Fire-and-forget, and deliberately not awaited by the mutations — the rule
 * `outputStore.persist` and `ruleSetsStore.persist` both record. Persisting is a
 * side effect of the change, not part of it, and a failed write must not roll
 * back what the person can already see on screen.
 *
 * ⚠ **Read-modify-write of the whole blob**, because it holds every programme's
 * centre and this only owns one key. Overwriting the file with a single sheet's
 * entry would delete the follow lists for every other programme.
 */
async function persist(sheetId: string, centre: StoredCentre): Promise<void> {
  try {
    const all = parseStoredCentres(JSON.parse((await configLoad(CONFIG_NAME)) || "{}"));
    all[sheetId] = centre;
    await configSave(CONFIG_NAME, JSON.stringify(all));
  } catch {
    // Nothing actionable: the centre is still live in this session, and throwing
    // from a background save surfaces as an unhandled rejection rather than as
    // anything a person could act on.
  }
}

/**
 * Everybody who has spoken in the thread `comment` belongs to.
 *
 * ⚠ **This is §13.5's implicit subscription** — being in a conversation is
 * subscribing to it, and requiring an explicit follow would mean asking a
 * question and never hearing the answer.
 *
 * ⚠ A tombstoned comment's author still counts: they were in the thread, and
 * deleting your own words is not leaving the room.
 */
export function threadParticipants(all: Comment[], comment: Comment): string[] {
  const rootId = comment.parentId ?? comment.id;
  const inThread = all.filter((c) => c.id === rootId || c.parentId === rootId);
  return [...new Set(inThread.map((c) => c.author))];
}

/** The current user's declared identity, or `""` when nobody is identified. */
function currentIdentity(): string {
  return useSettingsStore.getState().settings.collab.identity || "";
}

export const useNotificationsStore = create<NotificationsState>((set, get) => {
  /**
   * ⚠ Called after every mutation that changes what should survive a reload.
   * A no-op until something has been hydrated — see `sheetId`.
   */
  const save = () => {
    const { sheetId, notifications, subscriptions } = get();
    if (sheetId === null) return;
    void persist(sheetId, { notifications, subscriptions });
  };

  return {
  notifications: [],
  subscriptions: [],
  sheetId: null,

  matchRow: () => false,
  setMatchRow: (fn) => set({ matchRow: fn }),

  /**
   * ⚠ **REPLACES, never merges** — the rule `commentsStore.load` and
   * `historyStore.load` both follow. Opening a programme is switching document,
   * and carrying the last one's subscriptions across would attach them to row
   * ids that mean nothing here.
   *
   * ⚠ A sheet with nothing stored hydrates to EMPTY rather than keeping what was
   * on screen, which is the same thing said the other way round and is the half
   * that gets forgotten.
   */
  hydrate: async (sheetId) => {
    let stored: StoredCentre = { notifications: [], subscriptions: [] };
    try {
      const all = parseStoredCentres(JSON.parse((await configLoad(CONFIG_NAME)) || "{}"));
      stored = all[sheetId] ?? stored;
    } catch {
      // A malformed blob costs this session's centre, not the file — and the
      // person still gets a working app rather than a failed open.
    }
    set({
      sheetId,
      notifications: stored.notifications,
      subscriptions: stored.subscriptions,
    });
  },

  recordComment: (event, { allComments, at, me }) => {
    const identity = me ?? currentIdentity();
    // ⚠ With nobody identified there is no recipient to compare against, so
    // every notification would be somebody else's. The solo case (A16's empty
    // room) produces none, which is correct rather than a gap: a person working
    // alone has nobody to be notified BY.
    if (!identity) return [];

    const matchRow = get().matchRow;
    const produced = notificationsFor(event, {
      at,
      subscriptions: get().subscriptions,
      threadParticipants: threadParticipants(allComments, event.comment),
      rowMatchesFilter: matchRow,
      mintId: () => newId("notification"),
      // ⚠ The same people `commentsStore.add` read the mention against, plus `me` — so a colleague's
      // "@ann#site2" reaches the `ann#site2` at this keyboard, not a different "ann".
      knownIdentities: new Set([...roomIdentities(allComments), identity]),
    });

    // ⚠⚠ Everything addressed to somebody else is dropped here — see the header.
    const mine = produced.filter((n) => n.recipient === identity);
    if (mine.length === 0) return [];

    const prefs = useSettingsStore.getState().settings.notifications;
    const quietHours = QuietHoursSchema.parse({
      enabled: prefs.quietHours,
      startMinute: prefs.quietStart,
      endMinute: prefs.quietEnd,
    });

    const filed: Notification[] = [];
    for (const n of mine) {
      // ⚠ `delivered` is read fresh inside the loop, not captured before it: two
      // notifications from one event both count against the cap, and hoisting
      // this would let an event of any size through in a single burst.
      const delivered = [...get().notifications, ...filed];
      const cadence = cadenceFor(
        prefs.digest as DigestCadence,
        n.rowId,
        get().subscriptions,
        matchRow,
      );
      const heldFor = holdReasonFor(n, {
        delivered,
        capPerHour: prefs.hourlyCap,
        quietHours,
        cadence,
      });
      filed.push({ ...n, heldFor });
    }

    set((s) => ({ notifications: [...s.notifications, ...filed].slice(-NOTIFICATION_LIMIT) }));
    save();
    return filed;
  },

  recordAlerts: (alerts, at) => {
    const identity = currentIdentity();
    // ⚠ With nobody identified there is no recipient — the same rule
    // `recordComment` follows, and the reason a solo user's centre is empty.
    if (!identity || alerts.length === 0) return [];

    const prefs = useSettingsStore.getState().settings.notifications;
    const quietHours = QuietHoursSchema.parse({
      enabled: prefs.quietHours,
      startMinute: prefs.quietStart,
      endMinute: prefs.quietEnd,
    });

    const filed: Notification[] = [];
    for (const a of alerts) {
      /**
       * §5.3: "notify **the owner and the PM**".
       *
       * ⚠⚠ **This used to be `identity` alone, and that was the wrong half.**
       * Every alert went to whoever happened to be at the keyboard, so a row Bob
       * owns produced a notification addressed to Ann — §7.7's whole point is
       * that alerts "address the owner", and until the Owner column existed there
       * was nobody else to address.
       *
       * ⚠ The local identity stays on the list rather than being replaced: it is
       * §5.3's "and the PM", and it is what keeps a solo scheduler's centre
       * working. Dropping it would have made every alert on an owned row vanish
       * from the only centre this build can display.
       *
       * ⚠ Deduped, so a row you own yourself notifies you once. `Set` preserves
       * insertion order, so the owner is first — which is the order a digest
       * reads in.
       */
      for (const recipient of new Set([a.owner, identity].filter(Boolean) as string[])) {
        const n: Notification = {
          id: newId("notification"),
          at,
          kind: "alert",
          recipient,
          actor: "",
          rowId: a.rowId,
          // ⚠ An alert has no comment behind it. `commentId` is required by the
          // schema, so this is the one place it is synthesised — and it is keyed on
          // the RULE so two alerts on one row stay distinct.
          commentId: `cmt_alert_${a.rule}` as Notification["commentId"],
          cause: a.cause,
          read: false,
          heldFor: null,
        };
        const delivered = [...get().notifications, ...filed];
        filed.push({
          ...n,
          heldFor: holdReasonFor(n, {
            delivered,
            capPerHour: prefs.hourlyCap,
            quietHours,
            // ⚠ The USER's cadence, not a per-target one: an alert has no
            // subscription to carry an override.
            cadence: prefs.digest as DigestCadence,
          }),
        });
      }
    }
    set((s) => ({ notifications: [...s.notifications, ...filed].slice(-NOTIFICATION_LIMIT) }));
    save();
    return filed;
  },

  recordAutomationAlert: (alert, at) => {
    const prefs = useSettingsStore.getState().settings.notifications;
    const quietHours = QuietHoursSchema.parse({ enabled: prefs.quietHours, startMinute: prefs.quietStart, endMinute: prefs.quietEnd });
    const recipients = [...new Set(alert.recipients)];
    const filed: Notification[] = [];
    for (const recipient of recipients.length ? recipients : [currentIdentity()]) {
      const n: Notification = {
        id: newId("notification"),
        at,
        kind: "alert",
        recipient,
        // ⚠ The RULE is the actor ("Automation: <name>"), never the person at the keyboard.
        actor: alert.actor,
        rowId: alert.rowId,
        // ⚠ Synthesised, as `recordAlerts` does, and keyed on the RULE so two rules' alerts stay distinct.
        commentId: `cmt_auto_${alert.ruleId}` as Notification["commentId"],
        cause: alert.cause,
        read: false,
        heldFor: null,
      };
      filed.push({
        ...n,
        heldFor: holdReasonFor(n, { delivered: [...get().notifications, ...filed], capPerHour: prefs.hourlyCap, quietHours, cadence: prefs.digest as DigestCadence }),
      });
    }
    set((s) => ({ notifications: [...s.notifications, ...filed].slice(-NOTIFICATION_LIMIT) }));
    save();
    return filed;
  },

  markRead: (id, read = true) => {
    set((s) => ({
      notifications: s.notifications.map((n) => (n.id === id ? { ...n, read } : n)),
    }));
    // ⚠ Read state persists. Without it every reopen presents the same
    // notifications as new, which trains people to ignore the badge — the exact
    // outcome §13.5's cap exists to prevent, arrived at from the other side.
    save();
  },

  markAllRead: () => {
    set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
    save();
  },

  subscribe: (target, cadence = null) => {
    // ⚠ A duplicate subscription to the same target is the SAME subscription, not
    // a second one — otherwise "follow this row" twice doubles nothing visible and
    // unsubscribing once appears to fail.
    const existing = get().subscriptions.find(
      (s) => JSON.stringify(s.target) === JSON.stringify(target),
    );
    if (existing) {
      if (cadence !== null) get().setCadence(existing.id, cadence);
      return existing;
    }
    const sub: Subscription = {
      id: newId("subscription"),
      subscriber: currentIdentity(),
      target,
      cadence,
    };
    set((s) => ({ subscriptions: [...s.subscriptions, sub] }));
    save();
    return sub;
  },

  unsubscribe: (id) => {
    set((s) => ({ subscriptions: s.subscriptions.filter((x) => x.id !== id) }));
    save();
  },

  setCadence: (id, cadence) => {
    set((s) => ({
      subscriptions: s.subscriptions.map((x) => (x.id === id ? { ...x, cadence } : x)),
    }));
    save();
  },

  /**
   * ⚠ REPLACES rather than merges, on `commentsStore.load`'s precedent and for the
   * same reason: opening a programme is switching document, and carrying the last
   * one's subscriptions across would attach them to row ids that mean nothing here.
   *
   * ⚠ **Does NOT persist.** Loading is not a change worth writing back, and doing
   * so would rewrite the stored blob from whatever a test or a caller handed in.
   */
  load: (notifications, subscriptions) => set({ notifications, subscriptions }),

  /**
   * ⚠ **Clears memory and NOT the stored blob**, and drops `sheetId` with it.
   * A `clear()` that also wiped storage would make closing a programme delete
   * every subscription in it — and `clear` is what a test calls between cases.
   */
  clear: () => set({ notifications: [], subscriptions: [], sheetId: null }),
  };
});

// Dev-only handle, matching `__sqStore`, `__sqComments`, `__sqHistory` and the
// rest. ⚠ `import.meta.env` is Vite's and does not exist in Node.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqNotifications?: unknown }).__sqNotifications =
    useNotificationsStore;
}

/**
 * The store shape the alert recorder needs. Structural, so a test can pass a
 * fake — `historyStore`'s `SheetStoreLike` precedent.
 */
export interface ScheduleStoreLike {
  subscribe: (
    listener: (state: ScheduleSnapshot, prev: ScheduleSnapshot) => void,
  ) => () => void;
  getState: () => ScheduleSnapshot;
}

export interface ScheduleSnapshot {
  sheet: Sheet;
  derived: ScheduleResult | null;
  /** Set while a scenario is open for editing (0.6.5) — the dates on screen are then a what-if's. */
  scenarioEdit?: unknown;
}

export interface AlertRecorderOptions {
  now: () => number;
  /** §13.4's history, for the stale-in-progress rule. */
  lastChangedAt?: (rowId: string) => number | null;
  thresholds?: Partial<AlertThresholds>;
}

/**
 * Watch the schedule and file §5.3's alerts as they FIRE.
 *
 * ⚠⚠ **It watches the derived RESULT, not `commit`** — the same choice
 * `historyStore` made and for a related reason: a recalculation can change
 * criticality and float without anybody editing a cell, and a `commit` hook would
 * miss exactly the alerts that matter. Moving the data date is the obvious case.
 *
 * ⚠⚠ **`firedSince` against the PREVIOUS evaluation is what makes this usable.**
 * Filing every currently-true rule on every recalculation would mean an alert per
 * critical row per keystroke. The previous set is held here rather than in the
 * store, because it is recorder state and nothing else reads it.
 *
 * ⚠ **The first evaluation files NOTHING.** Opening a programme whose rows are
 * already late is not news — everything would fire at once, which is the flood in
 * its purest form. The baseline is seeded silently and transitions are reported
 * from then on.
 */
export function startAlertRecorder(
  store: ScheduleStoreLike,
  opts: AlertRecorderOptions,
): () => void {
  const evaluate = (s: ScheduleSnapshot): Alert[] => {
    // ⚠ **No data date, no alerts.** Four of the seven rules are relative to it
    // — overdue, due-to-start, stale — and §4.7 makes it the schedule's "now".
    // Substituting the wall clock would report a programme as late against a date
    // its author never set, which is worse than silence.
    if (!s.derived || !s.sheet.schedule?.dataDate) return [];
    const primary = activeBaseline(s.sheet);
    /**
     * ⚠ The rows by id, built once per evaluation and only if a rule fires — `rowLabel` scans the
     * sheet for its row, and naming every alerting row that way was quadratic: most of a second of
     * every edit on a 10,000-row programme (2026-10-02). It is still `rowLabel` that decides the
     * name, handed the one row it would have found (`find` keeps the FIRST match; so does this).
     */
    let byId: Map<string, (typeof s.sheet.rows)[number]> | null = null;
    const rowNamed = (id: string) => {
      if (!byId) {
        byId = new Map();
        for (const r of s.sheet.rows) if (!byId.has(String(r.id))) byId.set(String(r.id), r);
      }
      const row = byId.get(id);
      return row ? [row] : [];
    };
    return evaluateAlerts({
      result: s.derived,
      dataDate: s.sheet.schedule.dataDate,
      baseline: primary,
      thresholds: opts.thresholds,
      lastChangedAt: opts.lastChangedAt,
      now: opts.now(),
      /**
       * ⚠⚠ **The name column is `columns[0]`**, which is what
       * `render/gantt/barLabels.ts` resolves `NAME_COLUMN` to. The first version
       * read `cells["__name"]` and every alert said
       * "row_5045801a90a5425e943866 is 11 days past its finish" — `__name` is a
       * SENTINEL meaning "the name column", never a cell key. Caught by driving:
       * the rules were right and unreadable, which §5.3 counts as broken.
       */
      nameOf: (id) => rowLabel(rowNamed(id), s.sheet.columns, id),
      /**
       * §7.7's owner, so `recordAlerts` has somebody to address.
       *
       * ⚠ `undefined` on a sheet with no Owner column — a programme saved before
       * the column existed and not yet repaired by `reconcileSystemColumns`. Every
       * alert is then unowned and delivery is exactly what it was before §7.7.
       */
      ownerOf: ownerReaderFor(s.sheet),
    });
  };

  // ⚠ Seeded from the CURRENT state, so the first change reports a transition
  // rather than the whole programme.
  let previous = evaluate(store.getState());

  return store.subscribe((state, prev) => {
    // ⚠ Cheap identity check first: this store notifies on every selection move.
    if (state.derived === prev.derived && state.sheet === prev.sheet) return;
    /**
     * ⚠ Not while a scenario is open: §4.10's scenario "does not notify anyone", and these dates
     * are its. `previous` is left as the live schedule's, so returning reports only what really
     * changed on the live schedule meanwhile — a colleague's edit — and nothing the what-if did.
     */
    if (state.scenarioEdit) return;
    const current = evaluate(state);
    const fired = firedSince(previous, current);
    previous = current;
    if (fired.length > 0) useNotificationsStore.getState().recordAlerts(fired, opts.now());
  });
}
