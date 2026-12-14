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
 * It was never the only one: `conductor/actions/searchShellActions.ts` (`sync/publish`),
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
import { createSheetBridge, type StoreLike } from "../sync/bridge";
import { createCommentBridge } from "../sync/commentBridge";
import { useCommentsStore } from "./commentsStore";
import type { CommentOp } from "../model/commentWire";
import { useHistoryStore } from "./historyStore";
import type { HistoryEntry } from "../model/history";
import { SheetTransport, type ConnectionState, type SocketLike } from "../sync/transport";
import { localPresence, type Peer, type SelectionLike } from "../sync/presence";
import type { Conflict } from "../sync/client";
import type { SheetOp } from "../model/wire";
import type { CellValue, ColumnId, RowId } from "../model";

/**
 * `sync/bridge.ts`'s `StoreLike` plus the one method §13.3's restore needs.
 *
 * ⚠ Declared HERE rather than widening `StoreLike`: the bridge has no business
 * writing a cell, and a shared interface that carried `setCell` would let it.
 */
export interface SheetStoreLike extends StoreLike {
  getState: () => ReturnType<StoreLike["getState"]> & {
    setCell: (rowId: RowId, columnId: ColumnId, value: CellValue) => void;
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
  /** A16's queue depth: local edits written while not live. */
  pendingCount: number;
  /** Ops the server refused, with its reason. Kept so nothing is lost silently. */
  refusals: { op: SheetOp; reason: string }[];
  /**
   * §13.1's comment ops the server refused — kept SEPARATE from `refusals`.
   *
   * ⚠ Not merged, because the two need different words: a refused cell op names a
   * column, a refused comment op names a comment and its reasons are its own
   * (`not-author`, `unknown-comment`). One list would force a surface to branch on
   * the op's shape to say anything true about it.
   */
  commentRefusals: { op: CommentOp; reason: string }[];
  room: string | null;
  sheetId: string | null;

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
  requestHistory: () => void;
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

  /** Everything a session leaves behind. Called by `disconnect` and by `connect`. */
  const teardown = () => {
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
    transport?.close();
    transport = null;
  };

  return {
    status: "idle",
    peers: [],
    conflicts: [],
    pendingCount: 0,
    refusals: [],
    commentRefusals: [],
    room: null,
    sheetId: null,

    connect: (opts) => {
      // ⚠ Re-connecting tears the old session down first. Two live transports on
      // one store both diff every commit, so every local edit is sent twice — and
      // under LWW the second is a write that beats the first, which is this client
      // fighting itself.
      teardown();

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

      const bridge = createSheetBridge(opts.store, opts.sheetId);
      // ⚠ Shares the sheet bridge's answer rather than deriving a second one.
      const commentBridge = createCommentBridge(useCommentsStore, bridge.holdsOurSheet);
      // ⚠ **Held so §13.4's recorder can ask whether a change is a colleague's.**
      // A history that attributed a remote edit to whoever is at this keyboard
      // would be a misattribution in the one artefact whose value is who did what.
      set({ isApplyingRemote: () => bridge.isApplyingRemote() });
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
        onRefused: (refused) => set({ refusals: [...get().refusals, ...refused] }),
        applyComment: commentBridge.apply,
        onCommentRefused: (refused) =>
          set({ commentRefusals: [...get().commentRefusals, ...refused] }),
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
        onHistory: (sheetId, entries, total) => {
          const parsed = entries.filter(isWireHistoryEntry);
          useHistoryStore.getState().setRemote(sheetId, parsed, total);
        },
        onState: (status) => set({ status, pendingCount: transport?.pendingCount ?? 0 }),
        connect: opts.connect ?? browserSocket,
      });
      set({
        room: opts.room,
        sheetId: opts.sheetId,
        conflicts: [],
        refusals: [],
        commentRefusals: [],
        peers: [],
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
      transport.open();
      // ⚠ `attach` AFTER `open`: the transport takes `apply` at construction so a
      // `welcome` has somewhere to land, but emitting local edits before the socket
      // exists just fills the pending queue with the state it already has.
      detach = bridge.attach(transport);
      // ⚠ After `open` too, and for the sheet bridge's reason: the transport takes
      // `applyComment` at construction so an arriving frame has somewhere to land,
      // while emitting is only worth starting once there is a socket to fill.
      detachComments = commentBridge.attach(transport);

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
      // ⚠ Conflicts are NOT cleared. They are things this person lost, and a
      // disconnection is not an answer to any of them — clearing on close would
      // make "close the session" the fastest way to lose an edit for good.
      set({ status: "idle", peers: [], pendingCount: 0, room: null, sheetId: null });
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

    requestHistory: () => {
      const { sheetId } = get();
      if (!transport || !sheetId) return;
      transport.requestHistory(sheetId);
    },
  };
});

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
