/**
 * §13.1's comments, held per programme.
 *
 * ⚠ **The production caller `model/comment.ts` needs to be worth anything** — this
 * product keeps finding modules finished at both ends with nothing in the middle, so
 * the store lands in the same commit as the model.
 *
 * ⚠ **Every mutation goes through the model's own rules**, never around them:
 * `canEdit` / `canDelete` are asked here as well as by the panel, because a store
 * that trusted its callers would be one `dispatch` away from letting an agent edit
 * somebody else's words.
 *
 * ⚠ **Deleting TOMBSTONES and records the fact in §13.4's log.** §13.1 says so in as
 * many words — "deleted comments leave a tombstone in the activity log" — and this
 * is the one place both halves of that sentence are true at once.
 *
 * ⚠ **PERSISTED from `.ammg` schema 5, and SYNCED from 4.4.** The file carries
 * comments — beside the sheet, like §13.4's history — so a thread survives a reload,
 * and `sync/commentBridge.ts` now puts every mutation on the wire as a D18 op.
 *
 * ## ⚠ How this store reaches the room, and why it is an emitter rather than a diff
 *
 * `bridge.ts` syncs the sheet by DIFFING two sheets, because undo restores a whole
 * previous sheet and a store that emitted only from its edit methods would revert
 * locally while the room kept the value. Comments have no undo stack and, more to the
 * point, **D18's whole design is that each op names the smallest thing it changes** —
 * so reconstructing an op by comparing two comment arrays would be rebuilding, badly,
 * information the mutation already had. Each mutation below emits its own op.
 *
 * ⚠⚠ **`load` and `clear` deliberately emit NOTHING.** They replace the whole thread
 * set — opening a programme, or closing one — and a diff-shaped design would have
 * posted every comment in a newly opened file to whatever room was connected. That is
 * the concrete failure the emitter avoids, not a stylistic preference.
 *
 * ⚠ **An op is emitted only when the mutation actually HAPPENED.** The model refuses
 * an edit or a delete by returning the same object (§13.1's edit-own), and an op on
 * the wire for a refusal the room would also refuse is a round trip that teaches
 * nobody anything.
 *
 * ⚠ The store still imports nothing from `sync/` — `plan.md` §5 has the dependency
 * pointing the other way, and a store that knew about sockets could not be tested
 * without one. The bridge reaches in and sets `emit`; the default is `null`, which is
 * the solo case A16 calls the empty room.
 *
 * ⚠ **Saving upserts; it does not append.** A comment is mutable — edit, resolve,
 * react, tombstone — which is why the desktop writer uses `INSERT OR REPLACE` where
 * history uses `INSERT OR IGNORE`. Making those two match in either direction breaks
 * one of them.
 */

import { create } from "zustand";
import {
  CommentSchema,
  deleteComment,
  editComment,
  setResolved,
  toggleReaction,
  type Comment,
} from "../model/comment";
import type { CommentIntent, CommentOp } from "../model/commentWire";
import type { CommentEvent } from "../model/notification";
import { mentionsIn } from "../model/comment";
import { isScenarioThread } from "../model/scenarioShare";
import { newId } from "../model/ids";
import { useHistoryStore } from "./historyStore";
import { useNotificationsStore } from "./notificationsStore";
import { usePermissionsStore } from "./permissionsStore";
import { roomIdentities } from "./knownIdentities";

interface CommentsState {
  comments: Comment[];
  /**
   * ⚠⚠ **`sheetId` is PASSED, not read from `store/sheetStore`.** It exists only
   * for §13.1's mention grant, and reaching sideways for it made `state` depend
   * on `store` while `store` already depends on `state` — the last cycle in
   * `plan.md` §5's layer graph. The conductor holds BOTH stores legitimately
   * (`conductor` may import `state` and `store`), so it hands this over.
   * ⚠ `null` for a sheet-level thread, which grants nothing.
   */
  add: (input: { rowId: string | null; parentId?: string | null; author: string; body: string; at: number; sheetId: string | null }) => Comment;
  edit: (id: string, actor: string, body: string, at: number) => void;
  remove: (id: string, actor: string, at: number) => void;
  resolve: (id: string, actor: string, resolved: boolean, at: number) => void;
  react: (id: string, actor: string, emoji: string) => void;
  /**
   * Replace the thread set with what a file carried — schema 5.
   *
   * ⚠ **REPLACES rather than merges**, because opening a programme is switching to a
   * different document, not adding to the current one. Merging would carry the
   * previous project's conversation into the newly opened one, attached to row ids
   * that mean nothing there — and invariant 7 makes row ids stable but not unique
   * across sheets, so a few of them would silently land on real rows.
   *
   * ⚠ **It does NOT write to §13.4's log.** Loading a file is not somebody commenting;
   * an entry per comment on every open would fill the activity log with events that
   * never happened.
   */
  load: (comments: Comment[]) => void;
  clear: () => void;

  /**
   * Where a mutation's op goes. `null` when there is no room — the solo case.
   *
   * ⚠ Set by `sync/commentBridge.ts` and cleared on disconnect. It is state rather
   * than a module-level variable so two tests cannot leak into each other.
   */
  emit: ((op: CommentIntent) => void) | null;
  setEmitter: (emit: ((op: CommentIntent) => void) | null) => void;

  /**
   * Apply a comment op that arrived from the room — `applyRemoteCells`' sibling.
   *
   * ⚠ **The own-only rules are NOT re-asked here, deliberately.** §13.1's edit-own is
   * enforced server-side (`Room.applyCommentOps` checks the stored author, and
   * invariant 6 says that check is the real one); re-running the client's copy against
   * a *local* view of who wrote what would drop a legitimate colleague's op whenever
   * this client had not seen the post. The server already refused what it should.
   *
   * ⚠ **It emits nothing and writes no history.** Emitting would be the echo
   * `bridge.ts` describes; recording it locally would attribute a colleague's change
   * to whoever is at this keyboard, which is the one lie an audit trail cannot afford
   * (D16, and `bridge.ts`'s `isApplyingRemote` exists for the same reason).
   *
   * ⚠ **An op naming a comment this client has never seen is DROPPED**, matching the
   * server's `unknown-comment` refusal. There is nothing to apply it to, and
   * materialising a shell comment from an `edit` would put a body on screen with no
   * author, no row and no timestamp.
   */
  applyRemote: (op: CommentOp) => void;
}

/**
 * ⚠ Record a comment event in §13.4's log.
 *
 * **The BODY is never put in the history**, and that is deliberate: the log is
 * exported for audits (`historyExport`), narrowed per reader server-side, and read
 * by people who may see a row without being party to its conversation. What belongs
 * there is that a comment happened, on which row, by whom — not what it said.
 */
function note(summary: string, author: string | null, at: number) {
  useHistoryStore.getState().record([
    { id: newId("history"), at, author, kind: "structure", summary },
  ]);
}

/**
 * ⚠ Offer a comment event to §13.5's centre.
 *
 * **Called from the mutations, exactly as `emit` is, and for the identical
 * reason**: `load` and `clear` replace the whole thread set, and a diff-shaped
 * design would announce every comment in a newly opened programme as news.
 *
 * ⚠⚠ **`applyRemote` calls this even though it deliberately writes no history.**
 * The two rules point opposite ways and both are right: history must not
 * attribute a colleague's change to whoever is at this keyboard, while a
 * notification is *by definition* about what somebody else did. A centre wired
 * on history's rule would be permanently empty.
 *
 * ⚠ Nothing here asks whether the event was local or remote. `notificationsFor`
 * already refuses to notify the actor, so a local comment produces nothing for
 * this user by the same rule that makes a remote one produce something — one
 * gate, not two kept in step.
 */
function notify(event: CommentEvent, comments: Comment[], at: number) {
  useNotificationsStore.getState().recordComment(event, { allComments: comments, at });
}

export const useCommentsStore = create<CommentsState>((set, get) => ({
  comments: [],

  add: ({ rowId, parentId = null, author, body, at, sheetId }) => {
    const comment = CommentSchema.parse({ id: newId("comment"), rowId, parentId, author, body, at });
    set((s) => ({ comments: [...s.comments, comment] }));
    note(parentId ? "Replied to a comment" : "Comment added", author, at);

    /**
     * §13.1's @mentions — `plan.md` D17. **Mentioning grants the mentioned person
     * visibility of THAT ROW**, decided 2026-07-31 against the clause's own lean.
     *
     * ⚠⚠ **Recorded as a grant, never as a side effect nobody can see.** §13.1 is
     * explicit: it "appears wherever permissions are listed, saying who granted it
     * to whom and when, and it can be withdrawn without withdrawing the comment".
     * **An access grant that exists only inside a comment thread is one nobody can
     * audit** — and this one widens access without an administrator, so invisibility
     * is the one thing it cannot afford.
     *
     * ⚠ **Only on a ROW comment.** A sheet-level thread has no row to grant, and
     * granting the sheet would be exactly the escalation §13.1 forbids in the same
     * breath ("that row only, never the sheet").
     *
     * ⚠ **`grantedBy` travels with it because the SERVER must check it**: §13.1's
     * "mentioning does not let somebody grant what they do not have" is not
     * answerable on a client (invariant 6). Until the server enforces it, this is
     * authored and unenforced — like every rule here before D15(i).
     */
    /**
     * ⚠⚠ **Never on a shared scenario's thread** (0.6.6, `model/scenarioShare.ts`). Its `rowId` is a
     * thread key, not a row; a grant of "sight of row `scenario:…`" would put that key in a narrowed
     * reader's allow-list, and the room would then send them the very conversation — about a copy of
     * every row — that narrowing exists to keep from them. A mention there still NOTIFIES (§13.5);
     * it grants nothing.
     */
    if (rowId && sheetId !== null && !isScenarioThread(rowId)) {
      // ⚠ Read against who the room is known to hold, so "@ann#site2" grants `ann#site2` rather
      // than `ann` (`mentionsIn`). The comment just added is in the list, which costs nothing.
      for (const mentioned of mentionsIn(body, roomIdentities(get().comments))) {
        // ⚠ Mentioning yourself grants nothing — you can already see the row.
        if (mentioned === author) continue;
        usePermissionsStore.getState().addMentionGrant({
          principal: { kind: "user", id: mentioned },
          sheetId,
          rowId,
          grantedBy: author,
          at,
          commentId: comment.id,
        });
        note(`${mentioned} mentioned — granted sight of this row`, author, at);
      }
    }

    // ⚠ Offered to §13.5's centre. On this machine the actor is the person at the
    // keyboard, so this produces nothing for them — their colleagues' copies are
    // produced by the same call on their own clients, via `applyRemote`.
    notify({ kind: "post", comment }, get().comments, at);

    // ⚠ Emitted AFTER the mention grants are recorded, so a room that echoes the
    // post back cannot race this client's own grant bookkeeping.
    get().emit?.({ kind: "post", commentId: comment.id, rowId, parentId, author, at, body });
    return comment;
  },

  edit: (id, actor, body, at) => {
    const before = get().comments.find((c) => c.id === id);
    set((s) => ({ comments: s.comments.map((c) => (c.id === id ? editComment(c, actor, body, at) : c)) }));
    // ⚠ `editComment` returns the SAME object when it refuses (not the author, or a
    // tombstone), so identity is the honest test of whether anything happened. A
    // refused edit must not reach the wire.
    if (before && get().comments.find((c) => c.id === id) !== before) {
      get().emit?.({ kind: "edit", commentId: id, body, editedAt: at });
    }
  },

  remove: (id, actor, at) => {
    const found = get().comments.find((c) => c.id === id);
    // ⚠ Only note it if the delete will actually happen — the model refuses when the
    // actor is not the author, and a log line for a refused delete would be a
    // record of something that did not occur.
    const willDelete = !!found && found.author === actor && found.deletedAt === null;
    if (willDelete) {
      note("Comment deleted", actor, at);
    }
    set((s) => ({ comments: s.comments.map((c) => (c.id === id ? deleteComment(c, actor, at) : c)) }));
    if (willDelete) get().emit?.({ kind: "delete", commentId: id, at });
  },

  resolve: (id, actor, resolved, at) => {
    const exists = get().comments.some((c) => c.id === id);
    set((s) => ({
      comments: s.comments.map((c) => (c.id === id ? setResolved(c, actor, resolved, at) : c)),
    }));
    const after = get().comments.find((c) => c.id === id);
    if (exists && after) notify({ kind: "resolve", comment: after, by: actor, resolved }, get().comments, at);
    // ⚠ `resolved` travels as an absolute state, not a toggle — D18's rule for
    // reactions and true here for the same reason: a replayed toggle flips.
    if (exists) get().emit?.({ kind: "resolve", commentId: id, resolved, at, by: actor });
  },

  react: (id, actor, emoji) => {
    const before = get().comments.find((c) => c.id === id);
    set((s) => ({ comments: s.comments.map((c) => (c.id === id ? toggleReaction(c, actor, emoji) : c)) }));
    if (!before) return;
    const after = get().comments.find((c) => c.id === id);
    // ⚠ Refused on a tombstone, so identity answers this one too.
    if (after === before) return;
    // ⚠ **`on` is read off the RESULT, never inferred from the click.** The local
    // call is a toggle and the op is absolute (D18: "on or off, not a toggle. A
    // toggle is not idempotent, and a replayed toggle flips"), so the only safe
    // source for the boolean is what the toggle actually settled on.
    get().emit?.({ kind: "react", commentId: id, emoji, actor, on: (after?.reactions[emoji] ?? []).includes(actor) });
  },

  load: (comments) => set({ comments }),
  clear: () => set({ comments: [] }),

  emit: null,
  setEmitter: (emit) => set({ emit }),

  applyRemote: (op) => {
    if (op.kind === "post") {
      // ⚠ A second post of the same id is the SAME FACT (D18), not an update —
      // ignored rather than merged, or a replayed snapshot would resurrect a body
      // that has since been edited or tombstoned.
      if (get().comments.some((c) => c.id === op.commentId)) return;
      const arrived = CommentSchema.parse({
        id: op.commentId,
        rowId: op.rowId,
        parentId: op.parentId,
        author: op.author,
        at: op.at,
        body: op.body,
      });
      set((s) => ({ comments: [...s.comments, arrived] }));
      // ⚠⚠ **THIS is the path that fills §13.5's centre**, and it is the one path
      // history refuses. See `notify`'s header: the two rules point opposite ways
      // and both are right. A colleague's comment is the only kind that can
      // notify this person, because nobody is notified about their own action.
      //
      // ⚠ Notified AFTER the comment is in the store, so `threadParticipants`
      // can see it — a reply whose own author is missing from the thread would
      // notify by a different rule than the same reply arriving locally.
      notify({ kind: "post", comment: arrived }, get().comments, op.at);
      return;
    }

    set((s) => ({
      comments: s.comments.map((c) => {
        if (c.id !== op.commentId) return c;
        switch (op.kind) {
          case "edit":
            // ⚠⚠ **A tombstone is never edited back into existence.** D18 makes the
            // delete monotonic and says so in as many words — "a late edit arriving
            // after a delete must not resurrect the body" — and because `delete` and
            // `edit` are DIFFERENT LWW entities, the stamp comparison cannot decide
            // this. It has to be decided here, on every replica, or two clients that
            // received the pair in different orders disagree about whether the
            // comment exists.
            if (c.deletedAt !== null) return c;
            return { ...c, body: op.body, editedAt: op.editedAt };
          case "resolve":
            return op.resolved
              ? { ...c, resolvedAt: op.at, resolvedBy: op.by }
              : { ...c, resolvedAt: null, resolvedBy: null };
          case "react": {
            if (c.deletedAt !== null) return c;
            const who = c.reactions[op.emoji] ?? [];
            const next = op.on
              ? who.includes(op.actor)
                ? who
                : [...who, op.actor]
              : who.filter((w) => w !== op.actor);
            const reactions = { ...c.reactions };
            // ⚠ An empty list is removed, matching `toggleReaction` — a divergence
            // here would make the same reaction render as a zero-count chip on one
            // screen and nothing on another.
            if (next.length === 0) delete reactions[op.emoji];
            else reactions[op.emoji] = next;
            return { ...c, reactions };
          }
          case "delete":
            return { ...c, body: "", reactions: {}, deletedAt: op.at };
        }
      }),
    }));

    // ⚠ Only `resolve` notifies of the four. An `edit` deliberately notifies
    // nobody (retyping a word must not ring a bell again), a `delete` has no body
    // left to describe, and a `react` is not a thing anybody needs telling about —
    // all three are the model's rules, asked here only to avoid the call.
    if (op.kind === "resolve") {
      const after = get().comments.find((c) => c.id === op.commentId);
      if (after) {
        notify({ kind: "resolve", comment: after, by: op.by, resolved: op.resolved }, get().comments, op.at);
      }
    }
  },
}));

// Dev-only handle, matching `__sqStore`, `__sqCollab`, `__sqPerms` and
// `__sqHistory`. ⚠ `import.meta.env` is Vite's and does not exist in Node.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqComments?: unknown }).__sqComments = useCommentsStore;
}
