/**
 * §13.4's local history log — `plan.md` D16's "built LOCAL FIRST".
 *
 * ⚠ **This is the production caller `model/history.ts` needs to be worth
 * anything.** A pure module with no call site is the shape this product keeps
 * finding finished at both ends with nothing in the middle: `effectiveRole` had no
 * caller for a week, `client.restore` could not write the screen, and `startMcpBridge`
 * was a switch wired to nothing. The recorder below is deliberately written in the
 * same commit as the model.
 *
 * ## What it records, and what it deliberately does not
 *
 * ⚠ **It watches the STORE, not `commit`** — the same choice `sync/bridge.ts` made
 * and for the same reason: **undo does not go through `commit`.** It restores a
 * previous whole sheet directly, so a recorder hooked to `commit` would log an edit
 * and never log the undo that took it back, leaving a history that confidently
 * shows a value the sheet no longer holds. A history that lies is worse than one
 * that is thin.
 *
 * ⚠⚠ **A REMOTE change is not recorded, and that is a decision rather than an
 * omission.** A colleague's op lands in this same store, and attributing it to
 * whoever is at this keyboard would be a misattribution in the one artefact whose
 * entire value is saying who did what. D16 puts the shared record on the server;
 * until that half exists, this log says *what happened on this machine* and the
 * surface says so too. `SheetBridge.isApplyingRemote()` is how it tells.
 *
 * ⚠ **Persisted to the `.ammg` at schema 4** (`sheet_history`). The log travels with
 * the PROGRAMME, not the window: opening a file REPLACES this session's log rather
 * than merging, because merging would attribute edits made to a different programme
 * to this one.
 *
 * ⚠⚠ **The file is APPENDED to, never rewritten from this store.** This log is
 * bounded, so a save that replaced the file's table with what is held here would
 * silently destroy the older half of a long-lived programme's record — and it would
 * look exactly like nothing happening. Rust uses `INSERT OR IGNORE` on the entry id,
 * which is safe because a history entry is an immutable fact.
 *
 * ⚠ **A file may hold more than it hands back** (`fileTotal`), so the panel says
 * what it is not showing rather than implying the log is whole. A history that
 * silently begins at an arbitrary moment is the failure §13.4 exists to prevent.
 */

import { create } from "zustand";
import { diffSheet } from "../sync/diff";
import { syncedSheet, type SyncedState } from "../sync/bridge";
import { applyRetention, entriesFor, personOfRoomAuthor, structuralEntries, type HistoryEntry } from "../model/history";
import { permissionEntries, type PermissionsState } from "../model/permissionsHistory";

/**
 * How many entries the in-session log keeps.
 *
 * ⚠ **Bounded, and the bound is SURFACED rather than silent** (invariant 8: no
 * silent truncation). A log that quietly drops its oldest entries is a log that
 * answers "there is no record of that" when the truthful answer is "there is no
 * record of that *here*".
 *
 * ⚠⚠ **Since the retention window landed this is the SAFETY CEILING beneath it,
 * not the policy — the window is.** It stays because memory is finite and a burst
 * of edits inside the window could otherwise grow the log without limit. When it
 * bites, the entries it drops were still INSIDE the window, and `droppedByCap`
 * counts them apart from `droppedByAge` so the panel and the export can say the
 * window's promise was not kept rather than folding both into one number.
 *
 * ⚠ The Rust read limit is pinned to this line by a test in `commands/mod.rs`.
 */
export const HISTORY_LIMIT = 5000;

interface HistoryState {
  entries: HistoryEntry[];
  /**
   * ⚠ How many have been dropped, for EITHER reason. Surfaced, never hidden.
   * Always `droppedByAge + droppedByCap` — the two are what a surface should say.
   */
  dropped: number;
  /** Dropped because they were older than the retention window. */
  droppedByAge: number;
  /**
   * ⚠⚠ Dropped by the `HISTORY_LIMIT` ceiling while still INSIDE the window — the
   * window's promise not kept, which is why it is counted on its own.
   */
  droppedByCap: number;
  /**
   * §13.4's retention window in days; `0` is no time window (the ceiling alone).
   *
   * ⚠ **Held here and pushed in from the setting** (`startRetentionWatch`), so the
   * store never reaches into `settingsStore` and a test can set a window directly.
   * ⚠ `clear()` does NOT reset it: closing a programme does not change the firm's
   * retention policy.
   */
  retentionDays: number;
  /**
   * Apply a new window and prune to it, measured from `now`.
   *
   * ⚠ **Widening the window brings nothing back** — what was dropped from memory
   * is gone from memory. It is still in the saved file (the file is appended to,
   * never pruned), so re-opening the programme recovers it.
   */
  setRetention: (days: number, now: number) => void;
  /**
   * Prune to the current window as of `now`. Called before an export, so an idle
   * session — no edit for days, so no `record` to prune on — never exports an entry
   * the window has already passed.
   */
  retain: (now: number) => void;
  /** When this log began — which is when the app opened, not when the sheet did. */
  startedAt: number | null;
  record: (entries: HistoryEntry[]) => void;
  /**
   * Adopt the log a FILE carries, replacing this session's.
   *
   * ⚠ **Replaces rather than merges, and that is the whole point.** A log belongs
   * to the programme, not to the window — merging what this session accumulated
   * into a newly-opened file would attribute edits made to a DIFFERENT programme to
   * this one, which is a lie in the one artefact whose value is what happened here.
   *
   * ⚠ `total` is the FILE's count, which may exceed what it handed back — the panel
   * needs it to say what it is not showing rather than implying the log is whole.
   */
  load: (entries: HistoryEntry[], total: number, now?: number) => void;
  clear: () => void;
  /** How many the file holds beyond what is loaded. */
  fileTotal: number;
  /**
   * §13.4's history as the SERVER sees it — everyone's edits, attributed.
   *
   * ⚠⚠ **Held BESIDE the local log rather than merged into it, and that is the
   * decision.** The same edit exists twice — once as a local entry and once as the
   * server's echo — with unrelated ids: the local one is minted here, the server's
   * is derived from `(author, ts, entity)`. Nothing links them, so any merge would
   * be a fuzzy match on row, column and approximate time, and a history that guesses
   * which two records are the same edit is worse than one that does not try.
   *
   * ⚠ **A16 already answers which to believe: the room is authoritative while
   * connected.** So a surface prefers this when it is present and says which it is
   * showing. The local log keeps its job — what happened on this machine, including
   * offline, where the server has nothing.
   */
  remote: { sheetId: string; entries: HistoryEntry[]; total: number; hasMore?: boolean } | null;
  /** Adopt a server reply. ⚠ Never merged into `entries` — see `remote`. */
  setRemote: (
    sheetId: string,
    entries: HistoryEntry[],
    total: number,
    hasMore?: boolean,
    appendOlder?: boolean,
  ) => void;
  /** ⚠ Called on disconnect: a stale remote log would be presented as live. */
  clearRemote: () => void;
}

/**
 * ## ⚠⚠ WHEN the retention window prunes, and why there
 *
 * **On every append, on open, when the window changes, and immediately before an
 * export** — never on a timer, and never on save.
 *
 * - **Append** measures from the NEWEST incoming entry's own `at`, not from a clock
 *   read here. The recorder already stamped the moment, so the prune is a function
 *   of the log alone: the same entries always leave the same log behind.
 * - **Open** applies the window to what the file hands back, so a programme last
 *   touched a year ago opens showing what the window holds rather than everything.
 * - **Export** re-applies it at the export's own moment; without that, a session
 *   left idle past the window would export entries the window had already passed.
 * - ⛔ **Never on SAVE, because the FILE is never pruned.** The file is appended to
 *   (`INSERT OR IGNORE`) and never rewritten from this store, and that stays true:
 *   §19 makes hard deletion "an explicit, logged, Owner-only action"; the window is
 *   a WORKSPACE setting while the file TRAVELS, and a recipient whose firm keeps 30
 *   days must not destroy the year the sender's firm keeps; and opening somebody
 *   else's file never writes to it. So the window governs what this app HOLDS — the
 *   panel, restore, deleted-row recovery and the export — and the file keeps
 *   everything it was given.
 *
 * ⚠ The room's record (`remote`) is the SERVER's, under the server's retention.
 * This machine's window does not apply to it, and the export says so.
 */
export const useHistoryStore = create<HistoryState>((set) => ({
  entries: [],
  dropped: 0,
  droppedByAge: 0,
  droppedByCap: 0,
  retentionDays: 0,
  startedAt: null,
  fileTotal: 0,
  remote: null,
  record: (incoming) =>
    set((s) => {
      if (incoming.length === 0) return s;
      const all = [...s.entries, ...incoming];
      // ⚠ A reduce, not `Math.max(...spread)`: one paste can be tens of thousands
      // of entries, and a spread that size is an argument-count limit waiting.
      const now = incoming.reduce((m, e) => (e.at > m ? e.at : m), incoming[0]!.at);
      const r = applyRetention(all, { now, days: s.retentionDays, cap: HISTORY_LIMIT });
      return {
        entries: r.kept,
        dropped: s.dropped + r.byAge + r.byCap,
        droppedByAge: s.droppedByAge + r.byAge,
        droppedByCap: s.droppedByCap + r.byCap,
        startedAt: s.startedAt ?? incoming[0]!.at,
      };
    }),
  load: (entries, total, now = Date.now()) =>
    set((s) => {
      // ⚠ Kept newest-LAST internally, matching what `record` appends, so every
      // consumer sorts with the one `newestFirst` rather than guessing an order.
      const sorted = [...entries].sort((a, b) => a.at - b.at);
      const r = applyRetention(sorted, { now, days: s.retentionDays, cap: HISTORY_LIMIT });
      return {
        entries: r.kept,
        // ⚠ RESET, not added to: an opened programme's log starts its own count.
        // What the window dropped here is still in the file, and the panel says so.
        dropped: r.byAge + r.byCap,
        droppedByAge: r.byAge,
        droppedByCap: r.byCap,
        // ⚠ The oldest entry HELD — sorted, so the first. A log the window trimmed
        // begins where the window does, not where the file did.
        startedAt: r.kept.length > 0 ? r.kept[0]!.at : null,
        fileTotal: total,
      };
    }),
  setRetention: (days, now) =>
    set((s) => {
      const r = applyRetention(s.entries, { now, days, cap: HISTORY_LIMIT });
      return {
        retentionDays: days,
        entries: r.kept,
        dropped: s.dropped + r.byAge + r.byCap,
        droppedByAge: s.droppedByAge + r.byAge,
        droppedByCap: s.droppedByCap + r.byCap,
      };
    }),
  retain: (now) =>
    set((s) => {
      const r = applyRetention(s.entries, { now, days: s.retentionDays, cap: HISTORY_LIMIT });
      // ⚠ Nothing dropped → the SAME state, so no subscriber re-renders for an
      // export that changed nothing.
      if (r.byAge + r.byCap === 0) return s;
      return {
        entries: r.kept,
        dropped: s.dropped + r.byAge + r.byCap,
        droppedByAge: s.droppedByAge + r.byAge,
        droppedByCap: s.droppedByCap + r.byCap,
      };
    }),
  setRemote: (sheetId, entries, total, hasMore, appendOlder) =>
    set((s) => {
      // ⚠ Sorted oldest-last like `entries`, so one `newestFirst` serves both and no
      // consumer has to know which list it was handed.
      // ⚠⚠ And each author made a PERSON here, once (`personOfRoomAuthor`): the room records
      // `identity#session`, the local log the identity, and every surface shows an author as
      // held — so the two logs must hold the same thing. Cutting at every surface instead cut
      // the local log's "ann#site2" to "ann" (0.6.6).
      const normalised = entries.map((e) => ({
        ...e,
        author: typeof e.author === "string" ? personOfRoomAuthor(e.author) : null,
      }));
      let combined: HistoryEntry[];
      if (appendOlder && s.remote?.sheetId === sheetId) {
        const byId = new Map<string, HistoryEntry>();
        for (const existing of s.remote.entries) byId.set(existing.id, existing);
        for (const incoming of normalised) byId.set(incoming.id, incoming);
        combined = [...byId.values()].sort((a, b) => a.at - b.at);
      } else {
        combined = normalised.sort((a, b) => a.at - b.at);
      }
      const resolvedHasMore = typeof hasMore === "boolean" ? hasMore : combined.length < total;
      return {
        remote: {
          sheetId,
          entries: combined,
          total,
          hasMore: resolvedHasMore,
        },
      };
    }),
  /**
   * ⚠ **Dropped on disconnect rather than kept as a last-known copy.** A history
   * that keeps showing the room's record after the room is gone presents a snapshot
   * as live, and it is exactly the moment somebody is checking whether an edit
   * landed.
   */
  clearRemote: () => set({ remote: null }),
  // ⚠ `retentionDays` survives a clear — see its field.
  clear: () =>
    set({ entries: [], dropped: 0, droppedByAge: 0, droppedByCap: 0, startedAt: null, fileTotal: 0, remote: null }),
}));

/** The store shape the recorder needs. Structural, so a test can pass a fake. */
export interface SheetStoreLike {
  subscribe: (listener: (state: SyncedState, prev: SyncedState) => void) => () => void;
}

export interface RecorderOptions {
  /** ⚠ An argument, so a test can drive history across any moment it likes. */
  now: () => number;
  /** Who to attribute to. `null` is the solo case and is NOT "unknown user". */
  author: () => string | null;
  /** Mint an entry id. */
  newId: () => string;
  /**
   * ⚠ **True while a colleague's op is being applied.** Absent means "nothing here
   * is remote", which is the honest default for a project with no room — A16 calls
   * that the empty-room case rather than a third mode.
   */
  isRemote?: () => boolean;
}

/** The permissions store shape the recorder needs. Structural, so a test can fake it. */
export interface PermissionsStoreLike {
  subscribe: (
    listener: (state: PermissionsState, prev: PermissionsState) => void,
  ) => () => void;
}

/**
 * Record §13.4's permission changes — the one part of sheet history that needs its
 * OWN subscription.
 *
 * ⚠⚠ **`startHistoryRecorder` cannot see these, however carefully it diffs.**
 * Permissions live in `permissionsStore`, not on the sheet, so a recorder watching
 * the sheet never hears that a grant was handed out. This is the highest-consequence
 * thing in the log and the least visible: everything else records what somebody
 * typed, this records who was let in.
 *
 * ⚠ **No `isRemote` guard, because there is no remote.** The permission model
 * reaches the server as a whole document through §4a's admin API, never as a stream
 * of changes, so nothing arrives here from anybody else. ⚠ The limit that follows is
 * real and is stated in `permissionsHistory.ts`: **this records what THIS client
 * did**, so another admin's change is not in it.
 */
export function startPermissionsRecorder(store: PermissionsStoreLike, opts: RecorderOptions): () => void {
  const record = useHistoryStore.getState().record;
  return store.subscribe((state, prev) => {
    // ⚠ Cheap identity checks first: this store notifies on any change, and most
    // are neither of these lists.
    if (state.assignments === prev.assignments && state.dynamicViews === prev.dynamicViews) return;
    record(
      permissionEntries(prev, state, { at: opts.now(), author: opts.author(), nextId: opts.newId }),
    );
  });
}

/**
 * Start recording. Returns a teardown.
 *
 * ⚠ **The identical-sheet check comes FIRST**, before any diffing: zustand notifies
 * on every state change, and most of them — a selection moving, a panel opening,
 * `derived` being recomputed — leave `sheet` untouched. Diffing a 10,000-row
 * programme because somebody clicked a cell would be a cost paid on every
 * interaction for nothing.
 */
export function startHistoryRecorder(store: SheetStoreLike, opts: RecorderOptions): () => void {
  const record = useHistoryStore.getState().record;
  return store.subscribe((state, prev) => {
    // ⚠ The sheet object alone — the bridge's reason: only the room writes the parked live copy
    // without the sheet, and a remote change is not recorded here anyway.
    if (state.sheet === prev.sheet) return;
    // Switching between sheets in a workbook (or loading a different sheet) is not an edit
    // to the previous sheet — diffing two distinct sheet IDs logs every row as deleted/created.
    if (state.sheet.id !== prev.sheet.id) return;
    if (opts.isRemote?.()) return;
    /**
     * ⚠ The LIVE schedule on both sides (`syncedSheet`, the room's reading): §13.4's log is the
     * programme's, and an edit made inside a scenario (0.6.5) is a what-if, not a change to it.
     * Opening and leaving one changes nothing here either — the live rows were only parked.
     */
    const was = syncedSheet(prev);
    const now = syncedSheet(state);
    if (was === now) return;
    const meta = { at: opts.now(), author: opts.author(), nextId: opts.newId };
    const diff = diffSheet(was, now);
    /**
     * ⚠ **Structural changes come from a SECOND DIFFER on the same subscription.**
     * Columns, baselines and schedule settings live on the sheet, so they already
     * arrive here; `diffSheet` simply does not report them, because it exists to
     * say what the WIRE carries and none of it crosses the wire.
     */
    record([
      ...entriesFor(was, diff, meta),
      ...structuralEntries(was, now, meta),
    ]);
  });
}

type RetentionSettingsState = { settings: { history: { retentionDays: number } } };

/** The settings store shape the window watch needs. Structural, so a test can fake it. */
export interface RetentionSettingsLike {
  getState: () => RetentionSettingsState;
  subscribe: (listener: (state: RetentionSettingsState, prev: RetentionSettingsState) => void) => () => void;
}

/**
 * Keep the log's window in step with the EFFECTIVE setting — the user's value with
 * a workspace default or policy applied (§18.1), which is what `settings` holds.
 *
 * ⚠⚠ **This is the production caller, landed with the setting.** A retention
 * setting nothing pushes into the log is the wired-to-nothing switch this product
 * keeps finding: the control would save, the panel would say "30 days", and the
 * log would keep everything.
 *
 * ⚠ Applied once at start (so a hydrated value takes effect) and then on every
 * CHANGE of the number — not on every settings write, most of which are a theme or
 * a panel and would otherwise re-prune for nothing.
 */
export function startRetentionWatch(store: RetentionSettingsLike, now: () => number): () => void {
  const apply = (days: number) => useHistoryStore.getState().setRetention(days, now());
  apply(store.getState().settings.history.retentionDays);
  return store.subscribe((state, prev) => {
    const days = state.settings.history.retentionDays;
    if (days !== prev.settings.history.retentionDays) apply(days);
  });
}

// Dev-only handle, matching `__sqStore`, `__sqCollab` and `__sqPerms`.
//
// ⚠ **It exists because `import()`ing this module from a console gives a SECOND
// store instance**, which reads as an empty history while the app's own log is
// full — a probe that looks like a bug in the feature. This handle is the one the
// app actually uses.
//
// ⚠ `import.meta.env` is Vite's and does not exist in Node, so it is PROBED.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqHistory?: unknown }).__sqHistory = useHistoryStore;
}
