/**
 * The live collaboration session — `spec.md` §13.3, ROADMAP 4.3.
 *
 * ⚠ **This is the production caller `src/sync/` never had.** Every piece under
 * `sync/` — the LWW client, the transport, the bridge, presence, the diff — has
 * been complete and tested since 2026-07-29 and reachable only from a test. A
 * module with no caller is not a feature, and this is the file that decides it is
 * one.
 *
 * ## What lives here and what deliberately does not
 *
 * ⚠ **The store owns the connection's LIFETIME; it owns none of its rules.** No LWW
 * decision, no permission check, no op shape. Those are in `sync/` and in the
 * server, and a second copy here would be a second answer. What this adds is the
 * part a React app needs and a pure module must not have: a thing that is open or
 * closed, and state a component can subscribe to.
 *
 * ⚠ **`sheet/` and `sync/` still do not know about each other**, and that half is
 * TRUE and checked: the sheet store imports nothing from `sync/`, and `sync/`
 * names `sheetStore` only in prose. `plan.md` §5's dependency rule survives
 * because this is `state/`, which is allowed to see both.
 *
 * ⚠⚠ **THIS ALSO SAID "THIS MODULE IS THE ONLY PLACE THAT HAS SEEN BOTH", AND IT
 * IS WRONG IN TWO DIRECTIONS AT ONCE.**
 *
 * It was never the only one: `conductor/actions/costScenarioActions.ts` (`sync/publish`),
 * `conductor/actions/searchShellActions.ts` (`sync/publish`),
 * `conductor/actions/workspaceCollabActions.ts` (`sync/permissionsApi`,
 * `sync/publish`), `render/grid/Grid.tsx` (`sync/presence`) and
 * `ui/ConflictBanner.tsx` (`sync/client`) all import the sheet store and `sync/`.
 *
 * ⚠⚠ **AND THIS MODULE IS NO LONGER ONE OF THEM.** It does not import the sheet
 * store at all — it takes `sync/bridge`'s structural `StoreLike`, so it has never
 * seen the sheet store, only an interface. That is the 2026-08-24 `state↔store`
 * closure, which found `createSheetBridge` *"already took a structural `StoreLike`,
 * so it was never coupled at all"*. **The decoupling made the sentence false a
 * second way and nobody re-read it** — a claim can be invalidated by work that
 * improves the very thing it describes.
 *
 * ⚠⚠ **AND IT HAD ALREADY BEEN CAUGHT ONCE.** An earlier sweep chased this exact
 * sentence, found the four files, and followed it to something bigger — `plan.md`
 * §5 claimed to be "enforced by lint" and no lint existed, which became 27
 * runtime violations and the layer guard. **The claim that produced all of that
 * was never corrected**, so the next sweep found it again. *A finding that
 * generates work still has to fix the thing that generated it.*
 *
 * ⚠ The set is pinned in `collabStore.test.ts` rather than counted here, for the
 * reason `keys/index.ts` learned the same day: a number in prose rots silently,
 * a list fails loudly and names what moved.
 *
 * ## ⚠ What a connection is WORTH depends on the server, and the UI must not imply
 * otherwise
 *
 * A self-hosted server takes this client's `identity` **as declared** — the room
 * code and the allowlist are what stand behind it. A cloud server takes it from a
 * ticket the control plane signed. Same field, different weight, and nothing in the
 * type says so (`../../CLAUDE.md`'s coupling (5) records it). Do not build a UI that
 * presents a self-hosted grant as proof of who somebody is.
 */

import { create } from "zustand";
import { isDerivedColumn } from "../model/column";
import { createSheetBridge, type SheetBridge, type StoreLike } from "../sync/bridge";
import type { PresentationPresenceState } from "../sync/presentationSync";
import { usePresentationDeckStore } from "./presentationDeckStore";
import { createCommentBridge } from "../sync/commentBridge";
import { useCommentsStore } from "./commentsStore";
import type { CommentOp } from "../model/commentWire";
import { useHistoryStore } from "./historyStore";
import type { HistoryEntry } from "../model/history";
import { SheetTransport, type ConnectionState, type OutboxState, type SocketLike } from "../sync/transport";
import { localPresence, type Peer, type SelectionLike } from "../sync/presence";
import { identityOf, type Conflict, type OfflineOverwrite } from "../sync/client";
import {
  outboxFileName,
  outboxKey,
  parseOutbox,
  serializeOutbox,
  type QueuedChange,
  type RefusedChange,
  type StoredOutbox,
} from "../sync/outbox";
import { syncedSheet, type SyncedState } from "../sync/bridge";
import { describeChange } from "./offlineChanges";
import { configLoad, configSave, hasTauri } from "../ipc/commands";
import type { SheetOp } from "../model/wire";
import type { CellValue, ColumnId, RowId } from "../model";
import type { ServerInfo } from "../sync/serverInfo";
import { serverSupportsAttachmentSync } from "../sync/attachmentBridge";
import { createExtendedSyncBridge, type ExtendedSyncBridge } from "../sync/extendedSyncBridge";
import { PRESENTATION_SYNC_RESOURCE_ID } from "../sync/presentationSync";
import {
  subscribeCloudNotifications,
  type CloudNotificationEvent,
  type CloudNotificationStreamHandle,
  type CloudProjectSummary,
  type CloudUserProfile,
} from "../sync/cloudClient";
import { useNotificationsStore } from "./notificationsStore";

/**
 * Where §15.4's outbox is written — the config directory on the desktop, local storage in a browser.
 *
 * ⚠ `load` may answer SYNCHRONOUSLY (local storage does), and when it does the connection opens in
 * the same turn as `connect`, exactly as it did before there was an outbox. The desktop's answer is a
 * round trip to the shell, and the connection waits for it: the queue must be restored BEFORE the
 * room's snapshot arrives, or the snapshot is written over the very changes it is about to receive.
 */
export interface OutboxPersistence {
  load: (name: string) => string | null | Promise<string | null>;
  save: (name: string, json: string) => void | Promise<void>;
}

const browserStorage = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The real one: `configLoad`/`configSave` on the desktop, local storage in a browser, nothing in Node. */
export const defaultOutboxPersistence: OutboxPersistence = {
  load: (name) => (hasTauri() ? configLoad(name) : (browserStorage()?.getItem(`amalgative-${name}`) ?? null)),
  save: (name, json) => (hasTauri() ? configSave(name, json) : browserStorage()?.setItem(`amalgative-${name}`, json)),
};

/**
 * Write the outbox as it changes — every change, so a crash loses at most the write in flight.
 *
 * ⚠ One write at a time and the LATEST state wins: an asynchronous save that has not finished is
 * followed by one more with whatever is current, never by a queue of stale snapshots. An unchanged
 * outbox is not written again (a live edit's pong would otherwise write the same empty list twice).
 */
function outboxWriter(persistence: OutboxPersistence, name: string, key: string): (outbox: StoredOutbox) => void {
  let latest: string | null = null;
  let written: string | null = null;
  let inFlight = false;
  const warn = (e: unknown) =>
    console.warn(`Changes waiting for the room could not be written to disk: ${e instanceof Error ? e.message : String(e)}`);
  const run = (): void => {
    if (latest === null || latest === written) return;
    const text = latest;
    let result: void | Promise<void>;
    try {
      result = persistence.save(name, text);
    } catch (e) {
      warn(e);
      return;
    }
    if (result && typeof (result as Promise<void>).then === "function") {
      inFlight = true;
      (result as Promise<void>)
        .then(() => {
          written = text;
        }, warn)
        .finally(() => {
          inFlight = false;
          run();
        });
    } else {
      written = text;
    }
  };
  return (outbox) => {
    latest = serializeOutbox(key, outbox);
    if (!inFlight) run();
  };
}

/** A refusal as the store keeps it — the transport's shape, with the words captured at queue time. */
export interface SheetRefusal {
  op: SheetOp;
  reason: string;
  label?: string;
  detail?: string;
}

/**
 * `sync/bridge.ts`'s `StoreLike` plus the one method §13.3's restore needs.
 *
 * ⚠ Declared HERE rather than widening `StoreLike`: the bridge has no business
 * writing a cell, and a shared interface that carried `setCell` would let it.
 */
export interface SheetStoreLike extends StoreLike {
  getState: () => ReturnType<StoreLike["getState"]> & {
    setCell: (rowId: RowId, columnId: ColumnId, value: CellValue) => void;
    /** The session ended: the room's scenarios go with it (0.6.6). Optional, so a stub fits. */
    clearRoomScenarios?: () => void;
  };
}

export interface ConnectOptions {
  /**
   * ⚠⚠ **The sheet store, HANDED OVER rather than imported.**
   *
   * This module reaching for `store/sheetStore` was the last arm of §5's last
   * layer cycle: `store` already depends on `state` (`sheetStore` notifies five
   * satellite stores on commit), so `state` importing `store` back made the
   * layer graph non-acyclic. ⚠ `sync/bridge.ts` was ALREADY inverted — it takes
   * a structural `StoreLike` — so nothing here ever needed the concrete store
   * except to pass it along. The conductor holds both legitimately and supplies
   * it.
   *
   * ⚠ Typed as `StoreLike`, the same interface the bridge takes, so a test can
   * connect against a stub without a real zustand store.
   */
  store: SheetStoreLike;
  /** `ws://host:port` — the room host. */
  url: string;
  /** The room id: `project:<id>`. */
  room: string;
  /** Which sheet in that room this client is editing. */
  sheetId: string;
  /** Licence, seat ticket or room code. Opaque to everything here. */
  token: string;
  /**
   * ⚠ **Stable per USER and unique per SESSION at the same time**, which sounds
   * contradictory and is not: `author` is the LWW tie-break and must be stable, so
   * two tabs of one account must NOT share it — a tie on `ts` then ties on
   * `author`, `beats` calls that "neither wins", and the second write vanishes
   * while its author watches. `clientId` is the connection. `identity` is the
   * person, and is what the server resolves a grant against.
   */
  author: string;
  clientId: string;
  identity?: string;
  name: string;
  color: string;
  /** Injected in tests. Defaults to a real WebSocket. */
  connect?: (url: string) => SocketLike;
  /** §15.4's outbox on disk. Injected in tests. Defaults to `defaultOutboxPersistence`. */
  persistence?: OutboxPersistence;
  /** The transport's timers (the paced replay, the acknowledgement deadline). Injected in tests. */
  timer?: import("../sync/transport").TimerLike;
}

export interface CollabState {
  status: ConnectionState;
  /**
   * ⚠ **Is a colleague's op being applied right now?** Absent while disconnected,
   * which is the honest answer: with no room, nothing here is remote (A16 calls a
   * roomless project the empty-room case, not a third mode). §13.4's recorder asks
   * so it never attributes a colleague's edit to whoever is at this keyboard.
   */
  isApplyingRemote?: () => boolean;
  /** Everyone else in the room. This client is never in its own list. */
  peers: Peer[];
  /** §13.3 — edits of this person's that lost, each with a one-click restore. */
  conflicts: readonly Conflict[];
  /**
   * §15.4's "N changes not yet sent" — every change the room has not yet taken: waiting, or sent and
   * not yet confirmed. ⚠ Persisted (`OutboxPersistence`), so it survives a restart; after `disconnect`
   * it still counts what is waiting for the room just left.
   */
  pendingCount: number;
  /** The changes behind `pendingCount`, oldest first — what `collab.pendingChanges` lists. */
  outbox: readonly QueuedChange[];
  /** Which of those have been SENT and are waiting for the room's confirmation, by `seq`. */
  unconfirmedSeqs: readonly number[];
  /** A backlog is being replayed — "Sending…". */
  sending: boolean;
  /** A replay just finished with nothing left — "All changes sent", for a few seconds. */
  allSent: boolean;
  /** Why the server refused the CONNECTION, when it did. Waiting changes stay waiting. */
  connectionError: { code: string; message: string } | null;
  /**
   * §15.4 — offline changes of this person's that replaced a value written meanwhile, each with
   * "keep theirs" (`keepTheirs`) and "keep mine" (`keepMine`).
   */
  overwrites: readonly OfflineOverwrite[];
  /**
   * Ops the server refused, with its reason. Kept so nothing is lost silently.
   * ⚠ Persisted with the outbox and kept until dismissed — a refused change made offline may be the
   * only copy of what somebody typed (its column deleted meanwhile), and it must be copyable later.
   */
  refusals: SheetRefusal[];
  /**
   * §13.1's comment ops the server refused — kept SEPARATE from `refusals`.
   *
   * ⚠ Not merged, because the two need different words: a refused cell op names a
   * column, a refused comment op names a comment and its reasons are its own
   * (`not-author`, `unknown-comment`). One list would force a surface to branch on
   * the op's shape to say anything true about it.
   */
  commentRefusals: { op: CommentOp; reason: string }[];
  /**
   * This person's shared scenarios that could not be sent as they now stand — a task grown too large
   * for one change to the room — by scenario id, in words (0.6.6). The Scenarios panel shows it beside
   * the scenario; it clears the moment the scenario can be sent again.
   */
  shareProblems: Readonly<Record<string, string>>;
  serverUrl: string | null;
  room: string | null;
  sheetId: string | null;
  workspaceRooms: { roomId: string; projectId: string; sheetIds: string[]; updatedAt: number }[];
  setWorkspaceRooms: (rooms: { roomId: string; projectId: string; sheetIds: string[]; updatedAt: number }[]) => void;
  serverInfo: ServerInfo | null;
  setServerInfo: (info: ServerInfo | null) => void;
  /** Cloud profile from Amalgative Server v0.2.12+ `GET /cloud/me`. */
  cloudProfile: CloudUserProfile | null;
  setCloudProfile: (profile: CloudUserProfile | null) => void;
  /** Member-filtered cloud projects from `GET /cloud/projects`. */
  cloudProjects: readonly CloudProjectSummary[];
  setCloudProjects: (projects: readonly CloudProjectSummary[]) => void;
  /** Status of live SSE `GET /cloud/notifications/stream`. */
  cloudStreamStatus: "idle" | "live" | "error";
  lastCloudNotification: CloudNotificationEvent | null;
  /** Ring buffer of recent live Cloud SSE events (newest first, capped at 50). */
  cloudNotifications: readonly CloudNotificationEvent[];
  recordCloudNotification: (event: CloudNotificationEvent) => void;
  clearCloudNotifications: () => void;
  connectCloudNotifications: (serverUrl: string, sessionToken: string) => void;
  disconnectCloudNotifications: () => void;
  /** True when the room refused a `__presentation__` `resourceCalendar` op with `reason: "role"`. */
  presentationRoleRefused: boolean;
  clearPresentationRoleRefused: () => void;
  /** Live sync readiness & outbox depth for 1.5.0+ attachments, checklists, and network canvas ops. */
  extendedSyncStatus: { supported: boolean; pendingCount: number };

  connect: (opts: ConnectOptions) => void;
  disconnect: () => void;
  /** §13.3's one-click restore — put this person's value back and re-race. */
  restore: (conflict: Conflict) => void;
  dismiss: (conflict: Conflict) => void;
  /** Tell the room where this client is working. Safe to call when offline. */
  publishSelection: (selection: SelectionLike) => void;
  /**
   * Ask the room for §13.4's history.
   *
   * ⚠ Safe to call when offline — it does nothing, because a history request is a
   * panel refresh rather than an edit, and queueing one would replay a stale
   * question on reconnect.
   */
  requestHistory: (opts?: { limit?: number; before?: number }) => void;
  /** §15.4's "Send now": reconnect without waiting for the backoff, or send a waiting backlog now. */
  retrySend: () => boolean;
  /** Undo an offline change that replaced a value written meanwhile: put their value back, as a fresh edit. */
  keepTheirs: (overwrite: OfflineOverwrite) => void;
  /** Keep the offline change and stop showing the notice. Writes nothing. */
  keepMine: (overwrite: OfflineOverwrite) => void;
  /** Clear the list of refused changes. ⚠ They were never sent anywhere; this is the person saying so. */
  dismissRefusals: () => void;
  /** Broadcast live presentation slide & Pin-Up votes to connected collaborators. */
  broadcastPresentationState: (state: PresentationPresenceState | null) => void;
}

/** A real browser socket, the default `connect`. */
function browserSocket(url: string): SocketLike {
  const ws = new WebSocket(url);
  // ⚠ `SocketLike` is the editor's shape, and `WebSocket`'s handlers take events
  // this interface does not model. The cast is at the boundary rather than in the
  // interface, so a test's fake stays as small and honest as it is.
  return ws as unknown as SocketLike;
}

/**
 * Is one history entry off the WIRE usable?
 *
 * ⚠⚠ **EXPORTED SO IT CAN BE TESTED, and it was inline until 2026-09-01.**
 * Three mutations of it survived sweep fourteen — one per `&&` — and under `||`
 * **any truthy entry the server sends is accepted**, which is precisely the
 * guard doing nothing. Its own comment says why it exists: *"Parsed rather than
 * trusted: it crossed a wire."*
 *
 * ⚠ `collabStore.ts` IS imported by a test, and that did not help: the test
 * exercises other paths. **A module being loaded is not a symbol being
 * exercised** — the same distinction sweep thirteen's control drew when its only
 * kill landed in `andList` inside a `.tsx` file.
 */
export function isWireHistoryEntry(e: unknown): e is HistoryEntry {
  const v = e as HistoryEntry | null | undefined;
  return (
    !!v &&
    typeof v.id === "string" &&
    typeof v.at === "number" &&
    typeof v.rowId === "string"
  );
}

export const useCollabStore = create<CollabState>((set, get) => {
  let transport: SheetTransport | null = null;
  let detach: (() => void) | null = null;
  let detachComments: (() => void) | null = null;
  let detachLifecycle: (() => void) | null = null;
  let detachExtended: (() => void) | null = null;
  let extendedBridge: ExtendedSyncBridge | null = null;
  let activeBridge: SheetBridge | null = null;
  let cloudStream: CloudNotificationStreamHandle | null = null;
  /**
   * ⚠ The sheet store, kept for `restore` — see `connect`.
   *
   * ⚠⚠ **NOT cleared by `teardown`, and a test insists on it.** The instinct to
   * clear it is wrong here: this is a handle to the STORE, not to the session,
   * and §13.3's conflict list deliberately SURVIVES a programme change —
   * *"reopen the programme it belongs to and the restore is live again"*.
   * Clearing it made a reopened programme's conflicts permanently dead, and
   * *"a conflict becomes restorable again when its own programme is REOPENED"*
   * failed. ⚠ The guard that matters is the SHEET ID check inside `restore`,
   * which was already there and answers the same question honestly.
   */
  let sheetStore: SheetStoreLike | null = null;
  /** §15.4 — writes this session's outbox to disk. Kept past `teardown`: closing writes once more. */
  let persistOutbox: ((outbox: StoredOutbox) => void) | null = null;
  /** The outbox as last reported, so a change to the REFUSALS can be written with it. */
  let lastOutbox: QueuedChange[] = [];
  /** The browser's own online/offline events, for this session. */
  let detachNetwork: (() => void) | null = null;
  let allSentTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingHistoryAppend = false;

  /** The refusals as they go to disk — both keyspaces, in one list. */
  const storedRefusals = (): RefusedChange[] => [
    ...get().refusals.map((r) => ({ ...r, keyspace: "sheet" as const })),
    ...get().commentRefusals.map((r) => ({ ...r, keyspace: "comment" as const })),
  ];
  const writeOutbox = () => persistOutbox?.({ entries: lastOutbox, refused: storedRefusals() });

  /** Everything a session leaves behind. Called by `disconnect` and by `connect`. */
  const teardown = () => {
    pendingHistoryAppend = false;
    detachNetwork?.();
    detachNetwork = null;
    // ⚠ Order matters: stop emitting BEFORE closing, or the last diff races the
    // socket shutting and lands in a queue nothing will ever drain. The comment
    // emitter is torn down here for the same reason and at the same moment.
    detach?.();
    detach = null;
    detachComments?.();
    detachComments = null;
    // ⚠ Dropped here rather than in `disconnect`, so it goes when a RECONNECT tears
    // the old session down too — a stale watcher would hold the previous
    // programme's id and leave the room the moment the new one differed from it.
    detachLifecycle?.();
    detachLifecycle = null;
    detachExtended?.();
    detachExtended = null;
    extendedBridge = null;
    activeBridge = null;
    transport?.close();
    transport = null;
  };

  return {
    status: "idle",
    peers: [],
    conflicts: [],
    pendingCount: 0,
    outbox: [],
    unconfirmedSeqs: [],
    sending: false,
    allSent: false,
    connectionError: null,
    overwrites: [],
    refusals: [],
    commentRefusals: [],
    shareProblems: {},
    serverUrl: null,
    room: null,
    sheetId: null,
    workspaceRooms: [],
    setWorkspaceRooms: (rooms) => set({ workspaceRooms: rooms }),
    serverInfo: null,
    cloudProfile: null,
    setCloudProfile: (profile) => set({ cloudProfile: profile }),
    cloudProjects: [],
    setCloudProjects: (projects) => set({ cloudProjects: projects }),
    cloudStreamStatus: "idle",
    lastCloudNotification: null,
    cloudNotifications: [],
    recordCloudNotification: (event) => {
      set((s) => ({
        lastCloudNotification: event,
        cloudNotifications: [event, ...s.cloudNotifications].slice(0, 50),
      }));
    },
    clearCloudNotifications: () => set({ cloudNotifications: [], lastCloudNotification: null }),
    connectCloudNotifications: (serverUrl, sessionToken) => {
      cloudStream?.close();
      cloudStream = subscribeCloudNotifications(serverUrl, sessionToken, {
        onStatus: (status) => set({ cloudStreamStatus: status }),
        onEvent: (event) => {
          get().recordCloudNotification(event);
          const summary = [event.title, event.body].filter(Boolean).join(" — ") || `Cloud event: ${event.event}`;
          const identity = get().cloudProfile?.identity;
          useNotificationsStore.getState().recordAutomationAlert(
            {
              rowId: null,
              ruleId: `cloud:${event.event}`,
              cause: summary,
              recipients: identity ? [identity] : [],
              actor: "cloud",
            },
            Date.now(),
          );
        },
      });
    },
    disconnectCloudNotifications: () => {
      cloudStream?.close();
      cloudStream = null;
      set({ cloudStreamStatus: "idle" });
    },
    presentationRoleRefused: false,
    clearPresentationRoleRefused: () => set({ presentationRoleRefused: false }),
    extendedSyncStatus: { supported: false, pendingCount: 0 },
    setServerInfo: (info) => {
      extendedBridge?.setServerInfo(info);
      set({
        serverInfo: info,
        extendedSyncStatus: {
          supported: serverSupportsAttachmentSync(info),
          pendingCount: extendedBridge?.pendingCount() ?? 0,
        },
      });
      if (info && serverSupportsAttachmentSync(info) && get().status === "live") {
        void extendedBridge?.flush().then(() => {
          if (!extendedBridge) return;
          set({
            extendedSyncStatus: {
              supported: extendedBridge.isSupported(),
              pendingCount: extendedBridge.pendingCount(),
            },
          });
        });
      }
    },

    connect: (opts) => {
      // ⚠ Re-connecting tears the old session down first. Two live transports on
      // one store both diff every commit, so every local edit is sent twice — and
      // under LWW the second is a write that beats the first, which is this client
      // fighting itself.
      const prevServerUrl = get().serverUrl;
      teardown();
      if (prevServerUrl !== opts.url) {
        set({ serverInfo: null });
      }

      /**
       * ⚠ Held for `restore` below, which is a SEPARATE entry point called from
       * `ui/ConflictBanner.tsx` and so cannot take the store as an argument
       * without every caller learning about it. A conflict cannot exist before a
       * connection, so the null guard there is honest rather than defensive.
       *
       * ⚠⚠ **AFTER `teardown()`, not before.** `teardown` clears this handle, so
       * assigning first meant every connection ended with it NULL and §13.3's
       * restore silently no-opped. Two tests caught it; nothing about reading the
       * code did.
       */
      sheetStore = opts.store;

      const bridge = createSheetBridge(opts.store, opts.sheetId, {
        // ⚠ The PERSON, not the session — `sharedBy` on a shared scenario, and how their own comes
        // back from the room as theirs (0.6.6).
        identity: opts.identity ?? identityOf(opts.author),
        name: opts.name,
        onShareProblem: (scenarioId, reason) => {
          const { [scenarioId]: _was, ...rest } = get().shareProblems;
          set({ shareProblems: reason === null ? rest : { ...rest, [scenarioId]: reason } });
        },
        onPresentationPresence: (presence) => {
          usePresentationDeckStore.getState().applyRemotePresenter(presence);
        },
      });
      activeBridge = bridge;
      // ⚠ Shares the sheet bridge's answer rather than deriving a second one.
      const commentBridge = createCommentBridge(useCommentsStore, bridge.holdsOurSheet);
      // ⚠ **Held so §13.4's recorder can ask whether a change is a colleague's.**
      // A history that attributed a remote edit to whoever is at this keyboard
      // would be a misattribution in the one artefact whose value is who did what.
      set({ isApplyingRemote: () => bridge.isApplyingRemote() });

      /**
       * §15.4 — this person's outbox for this room and schedule, on disk.
       *
       * ⚠ Keyed by the IDENTITY, not the session's author: `author` carries a per-session suffix
       * (`collab.connect`), and a queue keyed by it could never be found again after a restart.
       * Keyed by the person, it is theirs alone — a colleague on the same computer does not send it.
       */
      const persistence = opts.persistence ?? defaultOutboxPersistence;
      const key = outboxKey(opts.identity ?? identityOf(opts.author), opts.room, opts.sheetId);
      const fileName = outboxFileName(key);
      const write = outboxWriter(persistence, fileName, key);
      persistOutbox = write;
      lastOutbox = [];
      let session: SheetTransport | null = null;
      /** This session's callbacks speak only while it is the session — a torn-down one is silent. */
      const current = () => session !== null && transport === session;
      const onOutbox = (o: OutboxState) => {
        lastOutbox = [...o.unconfirmed, ...o.queued].sort((a, b) => a.seq - b.seq);
        // ⚠ Written even after teardown: `close` hands back what was sent and not confirmed, and that
        // must reach the disk although nobody is listening any more.
        write({ entries: lastOutbox, refused: storedRefusals() });
        if (session !== null && !current()) return;
        const count = lastOutbox.length;
        const finished = get().sending && !o.sending && count === 0;
        if (allSentTimer && count > 0) {
          clearTimeout(allSentTimer);
          allSentTimer = null;
        }
        set({
          pendingCount: count,
          outbox: lastOutbox,
          unconfirmedSeqs: o.unconfirmed.map((e) => e.seq),
          sending: o.sending,
          ...(count > 0 ? { allSent: false } : {}),
        });
        if (finished) {
          set({ allSent: true });
          if (allSentTimer) clearTimeout(allSentTimer);
          const t = setTimeout(() => {
            allSentTimer = null;
            set({ allSent: false });
          }, 6000) as ReturnType<typeof setTimeout> & { unref?: () => void };
          t.unref?.();
          allSentTimer = t;
        }
      };
      transport = new SheetTransport({
        url: opts.url,
        room: opts.room,
        clientId: opts.clientId,
        token: opts.token,
        ...(opts.identity === undefined ? {} : { identity: opts.identity }),
        author: opts.author,
        name: opts.name,
        color: opts.color,
        apply: bridge.apply,
        // A frame from the room, or a restored queue, lands as ONE change to the schedule (0.6.6).
        applyBatch: bridge.batch,
        // ⚠ **The joiner's slice of the sheet, and without this a joiner sees a
        // live room's OPS but not its STATE** — every edit made after they arrived
        // and nothing that was there before. It merges rather than replaces; see
        // `bridge.hydrate`.
        onHydrate: (id, state) => {
          if (id !== opts.sheetId) return;
          bridge.hydrate(state);
        },
        onPeers: (peers) => set({ peers }),
        onConflicts: (conflicts) => set({ conflicts: [...conflicts] }),
        onRefused: (refused) => {
          const hitPresentationRole = refused.some(
            (r) =>
              r.reason === "role" &&
              r.op.kind === "resourceCalendar" &&
              r.op.resourceId === PRESENTATION_SYNC_RESOURCE_ID,
          );
          set({
            refusals: [...get().refusals, ...dedupeRefusals(get().refusals, refused)],
            ...(hitPresentationRole ? { presentationRoleRefused: true } : {}),
          });
          writeOutbox();
          // ⚠ A refused SHARE means the scenario is not shared (0.6.6) — said in the refusals, and no
          // longer claimed by the panel.
          bridge.shareRefused(refused);
        },
        applyComment: commentBridge.apply,
        onCommentRefused: (refused) => {
          set({ commentRefusals: [...get().commentRefusals, ...refused] });
          writeOutbox();
        },
        onOutbox,
        onOverwrites: (overwrites) => {
          if (current()) set({ overwrites: [...overwrites] });
        },
        onConnectionRefused: (error) => {
          if (current()) set({ connectionError: error });
        },
        // ⚠ The LIVE schedule, as the bridge diffs it — a scenario on screen is not what the room hears.
        describe: (op) => describeChange(syncedSheet(opts.store.getState() as SyncedState), op),
        ...(opts.timer ? { timer: opts.timer } : {}),
        /**
         * §13.4's history — `plan.md` D16.
         *
         * ⚠ **Adopted BESIDE the local log, never merged into it.** The same edit
         * exists twice with unrelated ids — one minted locally, one derived by the
         * server — so a merge would be a fuzzy match on row, column and approximate
         * time. A16 says which to believe: the room is authoritative while
         * connected, so a surface prefers this and says so.
         *
         * ⚠ Parsed rather than trusted: it crossed a wire.
         */
        onHistory: (sheetId, entries, total, hasMore) => {
          const parsed = entries.filter(isWireHistoryEntry);
          const append = pendingHistoryAppend;
          pendingHistoryAppend = false;
          useHistoryStore.getState().setRemote(sheetId, parsed, total, hasMore, append);
        },
        onState: (status) => {
          if (!current()) return;
          // ⚠ Not connected, this client does not know who is in the room: a roster kept from before
          // the drop would say colleagues are here when nobody can tell (§13.3's own rule for a cursor).
          set({ status, ...(status === "live" ? { connectionError: null } : { peers: [] }) });
        },
        connect: opts.connect ?? browserSocket,
      });
      session = transport;
      const t = transport;
      set({
        serverUrl: opts.url,
        room: opts.room,
        sheetId: opts.sheetId,
        conflicts: [],
        refusals: [],
        commentRefusals: [],
        shareProblems: {},
        peers: [],
        pendingCount: 0,
        outbox: [],
        unconfirmedSeqs: [],
        sending: false,
        allSent: false,
        connectionError: null,
        overwrites: [],
      });
      // ⚠ **A5's declaration is registered BEFORE the socket opens**, so the
      // `welcome` handler has it to send. Without it the room refuses every cell op
      // with `columns-undeclared` and lets row ops through — structure syncing while
      // cells silently do not, which is exactly what a real two-client session did
      // before this existed.
      transport.declareDerivedColumns(
        opts.sheetId,
        opts.store
          .getState()
          .sheet.columns.filter((c) => isDerivedColumn(c))
          .map((c) => c.id),
      );

      /**
       * §15.4 — take back what an earlier session left waiting, THEN open.
       *
       * ⚠⚠ **The order is the point.** Restored first, the queued changes are back on screen and
       * their stamps are in the client before the room's snapshot arrives, so the snapshot is raced
       * against them (`client.admitSnapshot`) instead of written over them. A disk that answers
       * synchronously opens in this same turn; one that answers later opens when it does.
       * ⚠ A blob that cannot be read does not stop the connection — it is said, and the session
       * opens without it (the blob stays on disk until this session writes over it).
       */
      const start = (text: string | null) => {
        if (transport !== t) return;
        const stored = parseOutbox(text, key);
        if (stored) {
          if (stored.unreadable > 0) {
            console.warn(`${stored.unreadable} of the changes waiting for this room could not be read back from disk.`);
          }
          const sheetRefusals = stored.refused.filter((r) => r.keyspace === "sheet");
          const commentRefusals = stored.refused.filter((r) => r.keyspace === "comment");
          set({
            refusals: sheetRefusals.map(({ keyspace: _k, ...r }) => r as SheetRefusal),
            commentRefusals: commentRefusals.map((r) => ({ op: r.op as CommentOp, reason: r.reason })),
          });
          t.restore(stored.entries);
        }
        t.open();
      };
      let loaded: string | null | Promise<string | null>;
      try {
        loaded = persistence.load(fileName);
      } catch {
        loaded = null;
      }
      if (loaded && typeof (loaded as Promise<string | null>).then === "function") {
        (loaded as Promise<string | null>).then(start, () => start(null));
      } else {
        start(loaded as string | null);
      }

      /**
       * The browser's word on the network, which arrives long before a dead socket closes: offline
       * shows at once and reconnecting starts when the network is back, instead of at the next backoff.
       */
      if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        const down = () => t.goOffline();
        const up = () => t.retryNow();
        window.addEventListener("offline", down);
        window.addEventListener("online", up);
        detachNetwork = () => {
          window.removeEventListener("offline", down);
          window.removeEventListener("online", up);
        };
      }

      // ⚠ `attach` AFTER `open`: the transport takes `apply` at construction so a
      // `welcome` has somewhere to land, but emitting local edits before the socket
      // exists just fills the pending queue with the state it already has.
      // ⚠ (§15.4) When the disk answers later, `open` follows this — and an edit made in that moment
      // is queued behind the restored ones rather than lost.
      detach = bridge.attach(transport);
      // ⚠ After `open` too, and for the sheet bridge's reason: the transport takes
      // `applyComment` at construction so an arriving frame has somewhere to land,
      // while emitting is only worth starting once there is a socket to fill.
      detachComments = commentBridge.attach(transport);

      extendedBridge = createExtendedSyncBridge({
        clientId: opts.author,
        actor: opts.identity ?? identityOf(opts.author),
        isOnline: () => get().status === "live",
        serverInfo: get().serverInfo,
        sendOps: () => {
          // 1.4.0 servers keep extended ops coalesced safely in the bridge until 1.5.0+ room relay ships.
        },
      });
      set({
        extendedSyncStatus: {
          supported: extendedBridge.isSupported(),
          pendingCount: extendedBridge.pendingCount(),
        },
      });
      detachExtended = opts.store.subscribe((state, prev) => {
        if (state.sheet === prev.sheet || !bridge.holdsOurSheet() || bridge.isApplyingRemote() || !extendedBridge) return;
        void extendedBridge.syncSliceDelta(prev.sheet, state.sheet).then(() => {
          if (!extendedBridge) return;
          set({
            extendedSyncStatus: {
              supported: extendedBridge.isSupported(),
              pendingCount: extendedBridge.pendingCount(),
            },
          });
        });
      });

      /**
       * ⚠⚠ **Opening a programme LEAVES the room** — the session-lifecycle half of
       * the data-loss fix, and deliberately not part of it.
       *
       * `holdsOurSheet` made a file open HARMLESS: nothing of the opened file
       * reaches the room and nothing from the room reaches the opened file. What it
       * could not do is make the session COHERENT. The transport stayed open,
       * presence still told everybody this person was in the room, and every edit
       * they made went nowhere — safe, and a lie on two screens at once.
       *
       * ⚠ `commentsStore.load` already reasons this way in as many words: opening a
       * programme is switching to a different document, not adding to the current
       * one. This is the same sentence applied to the connection.
       *
       * ⚠ It is a SUBSCRIPTION rather than a call in the open path because there are
       * four ways to open a programme — the File menu, a recent file, a conductor
       * action and drag-drop — and a check at one of them covers one of them. The
       * store cannot ask the other way round: `sheetStore` must not import this
       * module, since this module already reaches into `sheetStore`, and that is a
       * cycle.
       *
       * ⚠ It shares the bridge's `holdsOurSheet` rather than comparing ids again —
       * two opinions about which programme is open is what that predicate exists to
       * prevent, and the comment bridge already borrows it for the same reason.
       *
       * ⚠ Guarded on the sheet OBJECT first: an ordinary edit, an undo and a
       * recompute each mint a new `sheet` for the same programme, and `holdsOurSheet`
       * is a string compare that would run on every keystroke otherwise.
       */
      detachLifecycle = opts.store.subscribe((state, prev) => {
        if (state.sheet === prev.sheet) return;
        if (bridge.holdsOurSheet()) return;
        // ⚠ Conflicts are NOT cleared here, for `disconnect`'s reason — they are
        // edits this person lost, and changing document is not an answer to any of
        // them. The hazard that would otherwise argue for clearing (a restore
        // writing `mine` into the newly opened document) is answered in `restore`
        // itself, which refuses when the store is not holding the conflict's
        // programme. Reopen that programme and the restore is live again.
        get().disconnect();
      });
    },

    disconnect: () => {
      // ⚠ The room's history goes with the room. Keeping it would present a
      // snapshot as live, at exactly the moment somebody is checking whether an
      // edit landed.
      useHistoryStore.getState().clearRemote();
      teardown();
      // ⚠ The room's scenarios go with the room (0.6.6) — a colleague's shared scenario is theirs, not
      // this file's, and a list of what this person shared is a list of what the ROOM holds. AFTER the
      // teardown, so the bridge has already sent anything still waiting and sees none of this.
      sheetStore?.getState().clearRoomScenarios?.();
      set({ shareProblems: {} });
      // ⚠ Conflicts are NOT cleared. They are things this person lost, and a
      // disconnection is not an answer to any of them — clearing on close would
      // make "close the session" the fastest way to lose an edit for good.
      // ⚠ Nor is the outbox (§15.4): what was waiting is on disk and still counted, and goes the next
      // time this person joins this room — leaving is not a reason to say it is gone.
      set({
        status: "idle",
        peers: [],
        sending: false,
        allSent: false,
        serverUrl: null,
        room: null,
        sheetId: null,
        presentationRoleRefused: false,
        extendedSyncStatus: { supported: false, pendingCount: 0 },
      });
    },

    restore: (conflict) => {
      /**
       * §13.3's one-click restore — and it goes through the ORDINARY edit path.
       *
       * ⚠ **`client.restore` alone is not enough, and finding that out is why this
       * store exists.** It mints the op and sends it, but it never writes the value
       * into the sheet — so the person who clicked "restore my value" would watch
       * the cell keep showing the value that beat them while the room quietly took
       * theirs. The pure module cannot fix that: it has no sheet.
       *
       * ⚠ **A restore IS this person's edit**, so it belongs on their undo stack
       * and takes a fresh stamp like any other. `setCell` gives both, the bridge
       * emits exactly one op from the resulting commit, and `localCell`'s own
       * `resolveAt` clears the conflict on the way past — typing into a cell that
       * had a conflict resolves it, and restoring is typing.
       *
       * ⚠ Going through `client.restore` AND writing locally would send the value
       * twice, under two stamps, from one click.
       *
       * ⚠⚠ **REFUSED when the store is not holding the programme the conflict names.**
       * A conflict outlives the session it came from — that is deliberate, they are
       * edits this person lost — so it can still be on screen after a programme
       * change, and `setCell` would write `mine` into whatever document is open now.
       * ⚠ It would not merely miss: **a file opened from a COPY of the shared
       * programme shares its row ids**, so the stale write would LAND. `Conflict`
       * has carried `sheetId` since it was minted; nothing needed adding to ask.
       *
       * ⚠ Refusing rather than dropping is what lets the list SURVIVE a programme
       * change: reopen the programme it belongs to and the restore is live again.
       * Clearing them would make switching document the fastest way to lose an edit
       * for good, which is the same objection `disconnect` already answers.
       */
      if (!sheetStore) return;
      if (String(sheetStore.getState().sheet.id) !== conflict.sheetId) return;
      sheetStore
        .getState()
        .setCell(conflict.rowId as RowId, conflict.columnId as ColumnId, conflict.mine as CellValue);
      set({ conflicts: [...(transport?.client.conflicts ?? [])] });
    },

    dismiss: (conflict) => {
      transport?.client.dismiss(conflict);
      set({ conflicts: [...(transport?.client.conflicts ?? [])] });
    },

    publishSelection: (selection) => {
      const { sheetId } = get();
      if (!transport || !sheetId) return;
      transport.setPresence(localPresence(sheetId, selection));
    },

    requestHistory: (opts) => {
      const { sheetId } = get();
      if (!transport || !sheetId) return;
      pendingHistoryAppend = opts?.before !== undefined;
      transport.requestHistory(sheetId, opts?.limit, opts?.before);
    },

    retrySend: () => {
      if (!transport) return false;
      transport.retryNow();
      return true;
    },

    keepTheirs: (o) => {
      /**
       * §15.4's undo of an offline win — their value back, as an ORDINARY edit.
       *
       * ⚠ `restore`'s design, pointed the other way: a fresh write through `setCell` shows on this
       * screen, goes to the room with a new stamp (so it wins as any later edit does), lands on this
       * person's undo stack, and `localCell` clears the notice on the way past.
       * ⚠ Refused for another programme than the one open, for `restore`'s reason.
       */
      if (!sheetStore) return;
      if (String(sheetStore.getState().sheet.id) !== o.sheetId) return;
      sheetStore.getState().setCell(o.rowId as RowId, o.columnId as ColumnId, o.theirs as CellValue);
      transport?.client.resolveOverwrite(o);
      transport?.overwritesChanged();
      set({ overwrites: [...(transport?.client.offlineOverwrites ?? get().overwrites.filter((x) => x !== o))] });
    },

    keepMine: (o) => {
      transport?.client.resolveOverwrite(o);
      transport?.overwritesChanged();
      set({ overwrites: [...(transport?.client.offlineOverwrites ?? get().overwrites.filter((x) => x !== o))] });
    },

    dismissRefusals: () => {
      set({ refusals: [], commentRefusals: [] });
      writeOutbox();
    },

    broadcastPresentationState: (state) => {
      activeBridge?.sendPresentationPresence(state);
    },
  };
});

/**
 * A refusal already in the list is not added twice.
 *
 * ⚠ It can arrive twice honestly: a change sent, refused, and re-sent because the connection dropped
 * before the room's confirmation (`transport.ts` re-sends whatever was unconfirmed) is refused again.
 */
function dedupeRefusals(have: readonly SheetRefusal[], incoming: readonly SheetRefusal[]): SheetRefusal[] {
  const out: SheetRefusal[] = [];
  for (const r of incoming) {
    const dup = [...have, ...out].some(
      (h) => h.reason === r.reason && h.op.kind === r.op.kind && h.op.ts === r.op.ts && h.op.author === r.op.author,
    );
    if (!dup) out.push(r);
  }
  return out;
}

// Dev-only handle, matching `sheetStore`'s `__sqStore`. Collaboration is the one
// surface that cannot be exercised by clicking — it needs a second person or a fake
// socket — so being able to drive it from the console is how the banner and the
// presence strip get looked at at all.
//
// ⚠ `import.meta.env` is Vite's and does not exist in Node, so it is PROBED rather
// than read: the conductor imports this store, and `docs/hosting.md` §2.11 has the
// server dispatching actions headlessly.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqCollab?: unknown }).__sqCollab = useCollabStore;
}
