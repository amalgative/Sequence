/**
 * Store ↔ room — `spec.md` §13.3, ROADMAP 4.3. The last wire in the client half.
 *
 * ⚠ **The dependency points this way on purpose.** `plan.md` §5 has `sync` depending
 * on `model` and `engine`; the store must not import the transport. A store that
 * knew about sockets could not be tested without one, and Sequence's whole offline case
 * (A16) is the store working with no room at all. So this module reaches *into* the
 * store, and the store knows nothing about it.
 *
 * ⚠ **The echo guard is the load-bearing part, and it only works if the applier and
 * the subscription share it.** Applying a remote op changes the store, the
 * subscription fires, the diff sees the change, and the client sends the op straight
 * back — an endless round trip between two clients each politely returning the
 * other's edit. That is why this is one factory holding one flag rather than two
 * exported functions: the first draft of this file had them separate, and the guard
 * was dead code.
 *
 * ⚠ It is a flag rather than a value comparison because the correct behaviour is
 * "do not look", not "look and find nothing" — an incoming op that happens to match
 * what this client already had is still not this client's edit to re-send.
 */

import type { CellValue, ColumnId, RowId, Sheet } from "../model";
import type { CellOp, RowOp, ScenarioOp, SheetOp, WireValue } from "../model/wire";
import { MOODBOARD_SYNC_RESOURCE_ID, type MoodboardLayout } from "../model/moodboard";
import { SUMMARY_SYNC_RESOURCE_ID, type SheetSummarySyncPayload } from "../model/sheetSummary";
import {
  decodePresentationSync,
  encodePresentationSync,
  PRESENTATION_SYNC_RESOURCE_ID,
  type PresentationPresenceState,
} from "./presentationSync";
import { diffColumns, diffMoodboard, diffRecurrences, diffResourceCalendars, diffSheet, diffSummarySync } from "./diff";
import { liveSheetOf, type Scenario, type ScenarioContent } from "../model/scenario";
import { assembleSharedScenario, encodeSharedScenario, headerRevOf, type SharedScenario } from "../model/scenarioShare";
import type { SheetTransport } from "./transport";

export { MOODBOARD_SYNC_RESOURCE_ID, PRESENTATION_SYNC_RESOURCE_ID, SUMMARY_SYNC_RESOURCE_ID };

/** The slice of the sheet store this bridge needs. Kept small so a fake is honest. */
export interface StoreLike {
  getState: () => {
    sheet: Sheet;
    /**
     * `inOrder`: the writes are a RUN of separate ops, applied together only for speed (`batch`) — the
     * store makes them one change, unless that could end differently from applying them one by one.
     */
    applyRemoteCells: (writes: { rowId: RowId; columnId: ColumnId; value: CellValue }[], options?: { inOrder?: boolean }) => void;
    applyRemoteRow: (row: { rowId: RowId; parentId: RowId | null; order: string }) => void;
    applyRemoteRows: (rows: { rowId: RowId; parentId: RowId | null; order: string }[]) => void;
    applyRemoteRowDelete: (rowId: RowId) => void;
    /**
     * §4.1's resource calendar from the room — the person's whole calendar, or `null` to remove it.
     * ⚠ Returns false when the value does not parse; the bridge reports it rather than storing it.
     */
    applyRemoteResourceCalendar: (resourceId: string, value: unknown) => boolean;
    /**
     * Room Mood Board layout carried in `resourceCalendar` with `MOODBOARD_SYNC_RESOURCE_ID`.
     * ⚠ Returns false when the value does not parse; optional for stores without Mood Board support.
     */
    applyRemoteMoodboard?: (value: unknown) => boolean;
    /** Sheet Summary variables & VE scenarios carried in `resourceCalendar` with `SUMMARY_SYNC_RESOURCE_ID`. */
    applyRemoteSummarySync?: (value: unknown) => boolean;
    /** A recurring task's pattern from the room, or `null`. ⚠ False when it does not parse. */
    applyRemoteRecurrence: (summaryId: string, value: unknown) => boolean;
    /**
     * A column from the room (wire 1.3.0), or `null` for a delete. ⚠ Null when applied, else why it
     * was refused — the bridge reports it rather than storing it.
     */
    applyRemoteColumn: (columnId: string, value: unknown, after?: string | null) => "unreadable" | "system-column" | null;
    /**
     * A shared scenario from the room (wire 1.4.0), put back together from its parts — or `null`,
     * unshared. `mine` when this person shared it. ⚠ Optional, so a store with no scenarios fits.
     */
    applyRemoteScenario?: (scenarioId: string, shared: SharedScenario | null, mine: boolean) => void;
  };
  subscribe: (listener: (state: SyncedState, prev: SyncedState) => void) => () => void;
}

/**
 * What the subscription reads. ⚠ `scenarioEdit` is set while a scenario is open for editing (0.6.5):
 * the sheet on screen then holds the SCENARIO's rows and the live schedule's are parked in
 * `scenarioEdit.live`. Optional, so a store that has no scenarios (a test's fake) still fits.
 *
 * ⚠ `scenarioShares` (0.6.6) is which of this schedule's scenarios this person has shared with the
 * room: the bridge sends each one, and every change to it, and stops when it leaves the list.
 */
export interface SyncedState {
  sheet: Sheet;
  scenarioEdit?: { live: ScenarioContent } | null;
  scenarioShares?: Readonly<Record<string, number>>;
}

/** What a bridge needs to know about the person, and the hooks only shared scenarios use (0.6.6). */
export interface BridgeOptions {
  /** This person's identity — `sharedBy` on what they share, and how their own comes back from the room. */
  identity?: string;
  /** Their name as declared, for a colleague's badge. */
  name?: string;
  /**
   * When to send a shared scenario's changes. Default: a quarter of a second after the last one, so a
   * burst of edits is one encoding and one send. Tests pass one that runs at once.
   */
  defer?: (fn: () => void) => void;
  /** A shared scenario that could not be sent as it now is (a task too large to carry), or `null` again. */
  onShareProblem?: (scenarioId: string, reason: string | null) => void;
  /** Live presentation presence / Pin-Up votes received on `PRESENTATION_SYNC_RESOURCE_ID`. */
  onPresentationPresence?: (presence: PresentationPresenceState | null) => void;
}

const DEFAULT_DEFER = (fn: () => void) => {
  const t = setTimeout(fn, 250) as unknown as { unref?: () => void };
  t.unref?.();
};

/**
 * The LIVE schedule in a store state — the only thing the room may hear about.
 *
 * ⚠⚠ Scenarios are local: they travel in the file and never on the wire. Diffing the sheet on
 * screen while a scenario is open would send the room every what-if as an edit to the programme.
 */
export const syncedSheet = (s: SyncedState): Sheet => liveSheetOf(s.sheet, s.scenarioEdit?.live);

export interface SheetBridge {
  /**
   * The `apply` a `SheetTransport` is constructed with.
   *
   * ⚠ Needed at CONSTRUCTION time, before `attach` can run — a transport takes
   * `apply` in its options, and the first `welcome` must have somewhere to land.
   */
  apply: (op: SheetOp) => void;
  /** Start emitting local edits to this transport. Returns a teardown. */
  attach: (transport: SheetTransport) => () => void;
  /** Broadcast live presentation slide & Pin-Up votes over `PRESENTATION_SYNC_RESOURCE_ID`. */
  sendPresentationPresence: (state: PresentationPresenceState | null) => void;
  /**
   * Is a REMOTE op being applied to the store right now?
   *
   * ⚠ **§13.4's history needs this and the wire does not.** The bridge suppresses
   * its own echo with an internal flag; a history recorder watching the same store
   * has a harder problem — a colleague's edit is a real change that must be
   * recorded, but attributing it to whoever is at this keyboard would be a lie, and
   * a history that misattributes is worse than one that is missing entries.
   * ⚠ Until the server owns the shared record (D16), the local log records LOCAL
   * changes only, and this is how it knows the difference.
   */
  isApplyingRemote: () => boolean;
  /**
   * Is the store still holding the programme this bridge speaks for?
   *
   * ⚠ Exposed so the COMMENT bridge can ask the same question rather than deriving a
   * second answer. Comments are room-scoped and carry no sheet id, so that bridge has
   * no way to work it out for itself — and two opinions about which programme is open
   * is exactly the kind of drift this one exists to stop.
   */
  holdsOurSheet: () => boolean;
  /**
   * Apply the reader's slice of a sheet as it stands, from `welcome`.
   *
   * ⚠ **A snapshot is just ops**, which is why this is a replay rather than a second
   * import path: the server sends the live `row` and `cell` ops it holds, already
   * narrowed to this reader, so hydration goes through the same placement, the same
   * echo guard and the same drop rules as anything else arriving from the room. A
   * separate "load a sheet" path would be a second set of rules to keep in step.
   *
   * ⚠ **It MERGES; it does not replace.** A permission-filtered reader is sent
   * twelve rows of four hundred (invariant 6), and a hydration that replaced the
   * local sheet would delete the other 388 — the exact data loss `plan.md` A16 was
   * written to make structurally impossible.
   */
  hydrate: (state: { rows: unknown[]; cells: unknown[] }) => void;
  /**
   * The room refused ops — and any that SHARED one of this person's scenarios means it is not shared
   * (0.6.6): a reader who may not change the schedule, or a narrowed one, is refused `role`; somebody
   * else's scenario id, `not-sharer`. The scenario is taken out of `scenarioShares` so the panel stops
   * saying "shared with the room", and NOTHING is sent for it — an unshare of a share the room never
   * took would only be refused in turn. ⚠ Needs the store's `unshareScenario`; absent, nothing happens.
   */
  shareRefused: (refused: readonly { op: SheetOp }[]) => void;
  /**
   * Apply the remote ops `fn` hands to `apply` as ONE change to the schedule (0.6.6 performance
   * pass) — the transport wraps a frame from the room, and a restored queue, in this.
   *
   * ⚠⚠ **Why.** Every remote cell was its own store update, and every store update schedules the
   * whole programme: a colleague's 1,000-cell paste arriving as two frames was 1,000 engine runs
   * (~65 ms each on a 6,700-row programme — over a minute), and a restored queue the same.
   * Consecutive CELL ops are now held and written together (`applyRemoteCells`, `inOrder`); any other
   * op writes what is held first, so the order the room sent is the order applied.
   */
  batch: <T>(fn: () => T) => T;
}

/**
 * Bind a store to the room.
 *
 * ⚠ **Every commit is diffed, not just `setCell`.** Undo restores a whole previous
 * sheet, so a client that emitted only from the edit methods would revert locally and
 * leave the room holding the value — silent divergence, the one thing §13.3 exists to
 * rule out. Diffing where every mutation lands makes undo an ordinary edit as far as
 * the room is concerned, which is what it is.
 */
export function createSheetBridge(store: StoreLike, sheetId: string, options: BridgeOptions = {}): SheetBridge {
  let applying = false;
  /**
   * ⚠⚠ The identity AS SET, never put through `identityOf`. That rule reads an AUTHOR
   * (`<identity>#<session>`) and drops the text after its last `#` — the session. Applied to an
   * identity that itself holds a `#` ("ann#site2") it cut the identity short, so `sharedBy` said
   * "ann" while the room, reading the same rule off this session's author ("ann#site2#a1b2c3d4"),
   * took the writer to be "ann#site2" — and refused this person's own share `not-sharer`. An author
   * is always the identity plus ONE `#` and a session with none, so the room's reading of it is
   * exactly this, whatever the identity holds.
   */
  const me = options.identity ? options.identity : undefined;
  const defer = options.defer ?? DEFAULT_DEFER;

  /**
   * Shared scenarios (wire 1.4.0) — what the room holds of each, part by part, as it arrives.
   * `model/scenarioShare.ts` puts a version together only when the header and every part it names
   * are here, so a colleague's edit still on its way leaves the last whole version on screen.
   */
  const roomParts = new Map<string, Map<number, Record<string, unknown> | null>>();
  /**
   * This person's shared scenarios as the ROOM holds them — the header's hash and each row part's
   * `rev` — so a change re-sends only the parts it changed. Filled by what this bridge sends, and by
   * the room's own copy arriving (a reconnect, a new session), which is what lets a session that
   * starts with an edited file send exactly the difference.
   */
  const sent = new Map<string, { headerRev: string; parts: string[] }>();
  /** The scenario object last encoded per id — an unchanged scenario is not encoded again. */
  const encodedFrom = new Map<string, Scenario>();
  /**
   * The ids this person had shared as of the last send — so an unshare is sent for an id that LEFT
   * the list, and never for one that was simply never in it.
   *
   * ⚠⚠ **Not "every id in `sent` that is not shared".** The room's copy of this person's scenario is
   * recorded in `sent` as it arrives, a moment before the store is told it is theirs; a send that ran
   * in between read that as an unshare and withdrew the scenario from the whole room on reconnect.
   */
  const lastShares = new Set<string>();
  let target: SheetTransport | null = null;
  let sharePending = false;
  let moodboardPending = false;
  let latestMoodboard: MoodboardLayout | null | undefined = undefined;
  const sendMoodboard = (): void => {
    moodboardPending = false;
    const nextVal = latestMoodboard;
    latestMoodboard = undefined;
    const t = target;
    if (!t || !holdsOurSheet() || nextVal === undefined) return;
    asOne(t, () => {
      t.client.localResourceCalendar(
        sheetId,
        MOODBOARD_SYNC_RESOURCE_ID,
        nextVal as unknown as Record<string, unknown> | null,
      );
    });
  };
  const scheduleMoodboard = (): void => {
    if (moodboardPending) return;
    moodboardPending = true;
    defer(() => {
      if (moodboardPending) sendMoodboard();
    });
  };
  let summaryPending = false;
  let latestSummary: SheetSummarySyncPayload | null | undefined = undefined;
  const sendSummary = (): void => {
    summaryPending = false;
    const nextVal = latestSummary;
    latestSummary = undefined;
    const t = target;
    if (!t || !holdsOurSheet() || nextVal === undefined) return;
    asOne(t, () => {
      t.client.localResourceCalendar(
        sheetId,
        SUMMARY_SYNC_RESOURCE_ID,
        nextVal as unknown as Record<string, unknown> | null,
      );
    });
  };
  const scheduleSummary = (): void => {
    if (summaryPending) return;
    summaryPending = true;
    defer(() => {
      if (summaryPending) sendSummary();
    });
  };
  /** Remote cell writes waiting to be written together, while inside `batch` — `null` outside one. */
  let held: { rowId: RowId; columnId: ColumnId; value: CellValue }[] | null = null;
  /**
   * Write the held cells, in the order they came. ⚠ Under the echo guard, as `apply` is; and only for
   * the programme this bridge speaks for, which `apply` checked as each was held.
   */
  const writeHeld = (): void => {
    if (!held || held.length === 0) return;
    const writes = held;
    held = [];
    if (!holdsOurSheet()) return;
    const was = applying;
    applying = true;
    try {
      store.getState().applyRemoteCells(writes, { inOrder: true });
    } finally {
      applying = was;
    }
  };
  /** The transport's `batch` where it has one (a test's stand-in may not): the outbox reported once. */
  const asOne = (transport: SheetTransport, fn: () => void): void => {
    if (typeof transport.batch === "function") transport.batch(fn);
    else fn();
  };

  /**
   * Send what changed in this person's shared scenarios — and the unshare of any that left the list.
   *
   * ⚠⚠ **Rows first, then the header.** A colleague shows a version only when the header names parts
   * it holds, so parts sent ahead of their header make the new version appear whole in one step; the
   * other way round, it would wait — showing the old one — for every part to follow.
   * ⚠ An unshare sends the header's `null` FIRST — colleagues drop it at once — and then clears the
   * rows, so the room does not keep a megabyte nobody can see.
   * ⚠ Only for the programme this bridge speaks for (`holdsOurSheet`), and only once attached.
   */
  const sendShares = (): void => {
    sharePending = false;
    const t = target;
    if (!t || !holdsOurSheet()) return;
    // ⚠ Every part of every scenario sent here is ONE write of the outbox (`SheetTransport.batch`).
    asOne(t, () => sendSharesTo(t));
  };
  const sendSharesTo = (t: SheetTransport): void => {
    const state = store.getState() as unknown as SyncedState;
    const shares = state.scenarioShares ?? {};
    const own = syncedSheet(state).scenarios;
    for (const [id, sharedAt] of Object.entries(shares)) {
      const scenario = own.find((x) => x.id === id);
      // Shared from another copy of this schedule: the room's copy stands, and is not this file's to rewrite.
      if (!scenario) continue;
      if (encodedFrom.get(id) === scenario && sent.has(id)) continue;
      encodedFrom.set(id, scenario);
      const encoded = encodeSharedScenario(scenario, { sharedBy: me ?? "", sharedByName: options.name ?? me ?? "", sharedAt });
      if (!encoded.ok) {
        options.onShareProblem?.(id, encoded.reason);
        continue;
      }
      options.onShareProblem?.(id, null);
      const was = sent.get(id);
      encoded.parts.forEach((p, i) => {
        if (was?.parts[i] !== p.rev) t.client.localScenario(sheetId, id, i + 1, { rev: p.rev, rows: p.rows });
      });
      for (let i = encoded.parts.length; i < (was?.parts.length ?? 0); i++) t.client.localScenario(sheetId, id, i + 1, null);
      if (was?.headerRev !== encoded.headerRev) t.client.localScenario(sheetId, id, 0, { ...encoded.header });
      sent.set(id, { headerRev: encoded.headerRev, parts: encoded.parts.map((p) => p.rev) });
    }
    for (const id of [...lastShares]) {
      if (id in shares) continue;
      lastShares.delete(id);
      const was = sent.get(id);
      // Never sent and never held by the room: there is nothing to withdraw.
      if (!was) continue;
      t.client.localScenario(sheetId, id, 0, null);
      for (let i = 1; i <= was.parts.length; i++) t.client.localScenario(sheetId, id, i, null);
      sent.delete(id);
      encodedFrom.delete(id);
      roomParts.delete(id);
    }
    for (const id of Object.keys(shares)) lastShares.add(id);
  };

  const scheduleShares = (): void => {
    if (sharePending) return;
    sharePending = true;
    defer(() => {
      if (sharePending) sendShares();
    });
  };

  /** One part of a shared scenario arrived from the room — or was restored from this person's own queue. */
  const applyScenarioPart = (state: ReturnType<StoreLike["getState"]>, op: ScenarioOp): void => {
    if (op.part === 0 && op.value === null) {
      roomParts.delete(op.scenarioId);
      sent.delete(op.scenarioId);
      encodedFrom.delete(op.scenarioId);
      lastShares.delete(op.scenarioId);
      state.applyRemoteScenario?.(op.scenarioId, null, false);
      return;
    }
    let parts = roomParts.get(op.scenarioId);
    if (!parts) roomParts.set(op.scenarioId, (parts = new Map()));
    parts.set(op.part, op.value);
    const header = parts.get(0);
    const assembled = assembleSharedScenario(op.scenarioId, header, parts);
    if (assembled.state === "incomplete") return;
    if (assembled.state === "unreadable") {
      // ⚠ Said, never guessed at or stored (invariant 8) — a colleague on a newer build, most likely.
      console.warn(`A scenario shared with the room could not be read (${assembled.reason}), so it is not shown.`);
      return;
    }
    // ⚠ Compared whole, as the room compares it: `sharedBy` is an identity, not an author.
    const mine = me !== undefined && assembled.shared.sharedBy === me;
    // ⚠ The store first: it is what marks this person's own as shared (`scenarioShares`), and the send
    // scheduled below must find it marked.
    state.applyRemoteScenario?.(op.scenarioId, assembled.shared, mine);
    if (mine && header) {
      // ⚠ The room's copy of this person's own: what it holds is now what a change is measured against,
      // and the file's copy — which may have been edited with no session open — is sent if it differs.
      sent.set(op.scenarioId, { headerRev: headerRevOf(header), parts: [...assembled.header.parts] });
      encodedFrom.delete(op.scenarioId);
      // Only once the store holds it as shared — a store that keeps no shares never sees an unshare.
      if ((store.getState() as unknown as SyncedState).scenarioShares?.[op.scenarioId] !== undefined) lastShares.add(op.scenarioId);
      scheduleShares();
    }
  };
  /**
   * Columns whose winning op, as far as this session knows, is a DELETE (wire 1.3.0).
   *
   * ⚠⚠ **A cell for a deleted column is dropped, the way a cell for a deleted row is.** A cell is
   * stored by column id whether or not the column is known — that is what lets a value that beat its
   * column across the wire show the moment the column lands — so without this a colleague's edit made
   * a moment before the delete, or a reconnect replaying it, or the column ops of a queue overtaking its
   * cells (`transport.ts` sends columns first), would leave a value saved under a column nobody holds.
   * ⚠ Cleared by a newer add, which brings its own cells.
   *
   * ⚠ **Each keeps the column that stood before it when it went**, so a column placed `after` a
   * deleted one still lands where that one was (`resolveAfter`). The case is ordinary: one person
   * deletes a column while another moves a column next to it; the room relays the move first, so
   * everybody else places it beside the column and then loses the column — while the deleter, who
   * applied the delete first, would otherwise have found no anchor and left it where it was.
   */
  const deletedColumns = new Map<string, string | null>();

  /** The id before `columnId` in `columns`, `null` when it is first or absent. */
  const predecessorOf = (columns: readonly { id: string }[], columnId: string): string | null => {
    const i = columns.findIndex((c) => c.id === columnId);
    return i > 0 ? columns[i - 1]!.id : null;
  };

  /** An `after` naming a deleted column, followed back to a column this sheet still has. */
  const resolveAfter = (after: string | null | undefined): string | null | undefined => {
    if (!after) return after;
    const held = new Set<string>(syncedSheet(store.getState()).columns.map((c) => c.id));
    let at: string | null = after;
    const seen = new Set<string>();
    while (at !== null && !held.has(at) && deletedColumns.has(at) && !seen.has(at)) {
      seen.add(at);
      at = deletedColumns.get(at) ?? null;
    }
    return at;
  };

  /**
   * Is the store still holding the programme this bridge speaks for?
   *
   * ⚠⚠ **Without this, opening a file while connected DESTROYS the shared programme.**
   * `sheetStore.open()` replaces `sheet` wholesale and knows nothing about
   * collaboration, so the subscription below saw one enormous commit: `diffRows`
   * emits a tombstone for every row in `prev` that is absent from `next`, so the room
   * received "delete all four hundred rows" followed by the opened file's contents.
   * That is `plan.md` A16's worst case — "the worst data loss this product could
   * produce, and reachable by an ordinary user doing an ordinary thing" — arriving by
   * a route A16 did not guard, because A16 is about what a FILE may claim and this is
   * about what a WINDOW may still be speaking for.
   *
   * ⚠⚠ **And it runs the other way too.** `apply` already refused an op for another
   * sheet, but nothing refused an op for THIS sheet arriving at a store that had
   * moved on — so a colleague's rows were written into whatever file the user had
   * just opened, and saved there. The inbound check existed and the outbound one did
   * not; that asymmetry was the bug.
   *
   * ⚠ It compares the SHEET ID, not object identity: an ordinary edit, an undo and a
   * recompute all produce a new `sheet` object for the same programme and must keep
   * syncing.
   */
  const holdsOurSheet = () => String(store.getState().sheet.id) === sheetId;

  return {
    isApplyingRemote: () => applying,
    holdsOurSheet,

    batch: <T>(fn: () => T): T => {
      if (held) return fn();
      held = [];
      try {
        return fn();
      } finally {
        try {
          writeHeld();
        } finally {
          held = null;
        }
      }
    },

    shareRefused: (refused) => {
      const ids = new Set(
        refused.map((r) => r.op).filter((op): op is ScenarioOp => op.kind === "scenario" && op.part === 0 && op.value !== null).map((op) => op.scenarioId),
      );
      for (const id of ids) {
        // ⚠ Forgotten FIRST, so the store's change below finds nothing to withdraw (`sendShares` sends
        // an unshare only for what is in `sent`) — and so a later share sends it whole.
        sent.delete(id);
        encodedFrom.delete(id);
        const st = store.getState() as unknown as SyncedState & { unshareScenario?: (id: string) => unknown };
        if (st.scenarioShares && id in st.scenarioShares) st.unshareScenario?.(id);
      }
    },

    apply: (op) => {
      // A frame for another sheet is not this bridge's business. ⚠ Checked before
      // the guard is raised: setting `applying` for an op we then ignore would
      // swallow whatever local edit the store was in the middle of.
      if (op.sheetId !== sheetId) return;
      // ⚠⚠ …and neither is a frame for THIS sheet once the store has moved on. See
      // `holdsOurSheet`: without it a colleague's rows land in the file the user has
      // just opened, and get saved into it.
      if (!holdsOurSheet()) return;
      applying = true;
      try {
        const state = store.getState();
        // ⚠ Inside `batch`, a cell waits to be written with the cells beside it; anything else writes
        // the waiting cells first, so nothing is applied out of the order it came in.
        if (held && op.kind !== "cell") writeHeld();
        switch (op.kind) {
          case "cell":
            if (deletedColumns.has(op.columnId)) break; // see `deletedColumns`
            if (held) {
              held.push({ rowId: op.rowId as RowId, columnId: op.columnId as ColumnId, value: op.value as CellValue });
              break;
            }
            state.applyRemoteCells([
              { rowId: op.rowId as RowId, columnId: op.columnId as ColumnId, value: op.value as CellValue },
            ]);
            break;
          case "row":
            // ⚠ Row ops used to be dropped here, because Sequence's `Row` had no order
            // key and a row could not be placed. D14 gave it one; the placement
            // itself is the store's (`applyRemoteRow`), which is where the array is.
            state.applyRemoteRow({
              rowId: op.rowId as RowId,
              parentId: (op.parentId ?? null) as RowId | null,
              order: op.order,
            });
            break;
          case "rowDelete":
            state.applyRemoteRowDelete(op.rowId as RowId);
            break;
          case "resourceCalendar":
            if (op.resourceId === MOODBOARD_SYNC_RESOURCE_ID) {
              if (state.applyRemoteMoodboard && !state.applyRemoteMoodboard(op.value)) {
                console.warn("A colleague's Mood Board layout update could not be read, so it was not applied.");
              }
              break;
            }
            if (op.resourceId === SUMMARY_SYNC_RESOURCE_ID) {
              if (state.applyRemoteSummarySync && !state.applyRemoteSummarySync(op.value)) {
                console.warn("A colleague's Sheet Summary update could not be read, so it was not applied.");
              }
              break;
            }
            if (op.resourceId === PRESENTATION_SYNC_RESOURCE_ID) {
              const decoded =
                op.value === null
                  ? null
                  : decodePresentationSync(
                      op.value as { exceptions?: readonly { name?: string; working?: boolean }[] },
                    );
              options?.onPresentationPresence?.(decoded);
              break;
            }
            /**
             * ⚠ A value that does not parse is refused by the store and SAID here (invariant 8) —
             * a peer on a different build sending a shape this one cannot read must not erase the
             * person's calendar, and must not vanish without a word either.
             */
            if (!state.applyRemoteResourceCalendar(op.resourceId, op.value)) {
              console.warn(`A colleague's calendar change for ${op.resourceId} could not be read, so it was not applied.`);
            }
            break;
          case "recurrence":
            // ⚠ The resource calendar's rule: unreadable is refused and said, never stored or erased.
            if (!state.applyRemoteRecurrence(op.rowId, op.value)) {
              console.warn(`A colleague's change to how row ${op.rowId} repeats could not be read, so it was not applied.`);
            }
            break;
          case "column": {
            // ⚠ The resource calendar's rule, and A5's: unreadable or an engine column is refused
            // and SAID, never stored or erased.
            const before = predecessorOf(syncedSheet(state as SyncedState).columns, op.columnId);
            const refused = state.applyRemoteColumn(op.columnId, op.value, resolveAfter(op.after));
            if (refused === "unreadable") {
              console.warn(`A colleague's change to column ${op.columnId} could not be read, so it was not applied.`);
            } else if (refused === "system-column") {
              console.warn(`A colleague's change to column ${op.columnId} would add, remove or retype one of the schedule's own columns, so it was not applied.`);
            } else if (op.value === null) {
              deletedColumns.set(op.columnId, before);
            } else {
              deletedColumns.delete(op.columnId);
            }
            break;
          }
          case "scenario":
            applyScenarioPart(state, op);
            break;
        }
      } finally {
        // ⚠ `finally`: a throw inside the store would otherwise leave the guard
        // stuck on, and this client would stop emitting edits for the rest of the
        // session — silently, and only for the person it happened to.
        applying = false;
      }
    },

    hydrate: ({ rows, cells }) => {
      // ⚠ A joiner's slice is for the programme this bridge was bound to. If the
      // store has moved on, merging it would inject a colleague's rows into whatever
      // the user is now looking at — `apply`'s case, arriving in bulk.
      if (!holdsOurSheet()) return;
      applying = true;
      try {
        const state = store.getState();
        // ⚠ **Rows first**, for the reason the diff emits them first: a cell naming
        // a row this client does not hold is DROPPED, so cells-first would hydrate
        // a colleague's programme as a set of empty rows.
        state.applyRemoteRows(
          (rows as RowOp[])
            .filter((op) => op?.kind === "row")
            .map((op) => ({
              rowId: op.rowId as RowId,
              parentId: (op.parentId ?? null) as RowId | null,
              order: op.order,
            })),
        );
        state.applyRemoteCells(
          (cells as CellOp[])
            // ⚠ The welcome's columns are replayed BEFORE this (`transport.ts`), so a column the room
            // holds as deleted is already in `deletedColumns` and its cells stay out.
            .filter((op) => op?.kind === "cell" && !deletedColumns.has(op.columnId))
            .map((op) => ({
              rowId: op.rowId as RowId,
              columnId: op.columnId as ColumnId,
              value: op.value as CellValue,
            })),
        );
      } finally {
        // ⚠ `finally` for the same reason `apply` has one: a throw here would leave
        // this client silently unable to emit for the rest of the session.
        applying = false;
      }
    },

    sendPresentationPresence: (state: PresentationPresenceState | null) => {
      const t = target;
      if (!t || !holdsOurSheet()) return;
      asOne(t, () => {
        t.client.localResourceCalendar(
          sheetId,
          PRESENTATION_SYNC_RESOURCE_ID,
          state ? (encodePresentationSync(state) as unknown as Record<string, unknown>) : null,
        );
      });
    },

    attach: (transport: SheetTransport) => {
      target = transport;
      // A scenario already marked shared when the session starts is sent once there is somewhere to send it.
      if (Object.keys((store.getState() as unknown as SyncedState).scenarioShares ?? {}).length > 0) scheduleShares();
      const unsubscribe = store.subscribe((state, prev) => {
        if (applying) return;
        /**
         * Shared scenarios (0.6.6) — ahead of the sheet-object test below, because sharing or
         * unsharing changes no sheet. ⚠ The LIVE schedule's list (`syncedSheet`): while this person
         * edits their own shared scenario, `keepEditedScenario` keeps that list true on every write.
         */
        if (state.scenarioShares !== prev.scenarioShares || syncedSheet(state).scenarios !== syncedSheet(prev).scenarios) {
          if (Object.keys(state.scenarioShares ?? {}).length > 0 || sent.size > 0) scheduleShares();
        }
        // ⚠ The sheet object alone: the parked live copy (`scenarioEdit.live`) changes without it
        // only when the ROOM writes it, and that is under `applying`, already returned above.
        if (state.sheet === prev.sheet) return;
        // ⚠⚠ **The one that stops a file open from deleting the shared programme.**
        // See `holdsOurSheet`. Checked before the diff, not after: the diff itself is
        // the destructive object, and computing it over two unrelated programmes is
        // the whole of the bug.
        if (!holdsOurSheet()) return;
        // ⚠ `diffCells` is A5's gate on this path — it skips derived columns using
        // the same `isDerivedColumn` the grid uses. `validateCellOp` is the second
        // gate and the room is the third; this one exists so a recalculation does
        // not produce a diff the size of the schedule on every keystroke.
        // ⚠ The LIVE schedule on both sides (`syncedSheet`): opening, editing and leaving a
        // scenario changes the sheet on screen and not the programme, so it sends nothing.
        const before = syncedSheet(prev);
        const after = syncedSheet(state);
        if (before === after) return;
        // ⚠ The commit's ops are ONE write of the outbox (`SheetTransport.batch`): a 1,000-cell paste
        // was a thousand writes of a growing queue. Still written before this commit returns.
        asOne(transport, () => {
          const diff = diffSheet(before, after);

          // ⚠⚠ **COLUMNS before everything** (wire 1.3.0): a new column's values are ordinary cell ops
          // in this same commit, and a colleague who got the values without the column held them
          // hidden until they reopened the file — the gap this op closes. `transport.ts` keeps the
          // order on the wire by putting the column ops in a frame AHEAD of the rest.
          for (const c of diffColumns(before, after)) {
            if (c.value === null) deletedColumns.set(c.columnId, predecessorOf(before.columns, c.columnId));
            else deletedColumns.delete(c.columnId);
            transport.client.localColumn(sheetId, c.columnId, c.value, c.after);
          }

          // ⚠ **ROWS FIRST, and this ordering is the whole of it.** A cell op naming a
          // row the receiver has never heard of is dropped rather than materialised
          // (`applyRemoteCells` says why), so a new task whose cells went first would
          // arrive on every other screen blank. The diff states the order; this is the
          // only place that can honour it.
          for (const r of diff.rows) {
            // ⚠ Stamped by the CLIENT, not here: `localRow` owns the Lamport clock,
            // and a second place minting stamps would be a second clock.
            transport.client.localRow({ kind: "row", sheetId, rowId: r.rowId, parentId: r.parentId, order: r.order });
          }
          for (const c of diff.cells) {
            // ⚠ The value it replaced travels nowhere — §15.4's overwrite notice reads it (`client.ts`).
            transport.client.localCell(sheetId, c.rowId, c.columnId, c.value as WireValue, (c.previous ?? null) as WireValue);
          }
          // ⚠ Deletes last. Nothing depends on them having happened, and sending them
          // first would tombstone a row this same commit may have re-created — a paste
          // over a deleted block is exactly that shape.
          for (const rowId of diff.deletes) transport.client.localRowDelete(sheetId, rowId);
          // §4.1's resource calendars — each person's whole calendar, one op apiece. ⚠ After the
          // rows and cells: nothing in them depends on a calendar, and `transport.ts` sends these in
          // frames of their own so an older server refusing the kind costs nothing else.
          for (const c of diffResourceCalendars(before, after)) {
            transport.client.localResourceCalendar(sheetId, c.resourceId, c.value as Record<string, unknown> | null);
          }
          // Recurring tasks' patterns — after the rows and cells, which already carry every occurrence.
          for (const r of diffRecurrences(before, after)) {
            transport.client.localRecurrence(sheetId, r.rowId, r.value as Record<string, unknown> | null);
          }
          // Mood Board canvas layout (debounced so 60fps card drags coalesce onto wire 1.4.0).
          const mb = diffMoodboard(before, after);
          if (mb.changed) {
            latestMoodboard = mb.value;
            scheduleMoodboard();
          }
          // Sheet Summary variables & VE Scenarios (coalesced over wire 1.4.0).
          const sumDiff = diffSummarySync(before, after);
          if (sumDiff.changed) {
            latestSummary = sumDiff.value;
            scheduleSummary();
          }
        });
      });
      return () => {
        unsubscribe();
        // ⚠ A scenario or Mood Board change still waiting for its quarter-second goes NOW, into the
        // outbox, rather than with the session: the last edit before leaving is the one most likely
        // to matter.
        if (moodboardPending) sendMoodboard();
        if (summaryPending) sendSummary();
        if (sharePending) sendShares();
        target = null;
      };
    },
  };
}
