/**
 * §13.1's **sheet-level conversation** — "threaded, per row, *and* a sheet-level
 * conversation".
 *
 * ⚠⚠ **`rowId: null` was reachable by nothing.** `CommentSchema` says it
 * outright — "`null` is a real value here, not 'unset'… it must not be reachable
 * only by omitting a field" — and `threadRoots(comments, null)` was never
 * called. `RowComments` returns early without a selected row and always passes a
 * real id. The model supported the sheet thread, the store supported it, the
 * collab wire carried it, and no surface reached it. This is that surface.
 *
 * ⚠ **`RowComments` is not replaced**, exactly as `RowActivity` was not when
 * §13.4's panel landed: a row's conversation belongs beside the row, and the
 * programme's belongs in a panel. They share the store and `threadRoots`.
 *
 * ⚠ The author is a DECLARED name, worth what `collab.identity` is worth — the
 * same caveat §13.4's export carries, and this panel says so rather than
 * presenting a name as an identity anything verified.
 *
 * ⚠ Laid out for the rail's 220px floor.
 */

import { useState } from "react";
import { useCommentsStore } from "../../state/commentsStore";
import { useSettingsStore } from "../../state/settingsStore";
import { isResolved, repliesTo, threadRoots } from "../../model/comment";
import type { Comment } from "../../model/comment";
import { specRef } from "../../specRef";

export function CommentsPanel() {
  const comments = useCommentsStore((s) => s.comments);
  const store = useCommentsStore();
  const identity = useSettingsStore((s) => s.settings.collab.identity);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  /**
   * ⚠ `null` is the honest actor for somebody with no identity set — the same
   * "(unidentified, on this machine)" the history uses. Acting as an empty
   * string would make every anonymous person the same author and able to edit
   * each other's comments.
   */
  const actor = identity || null;

  // ⚠⚠ `null` — the whole point of this panel.
  const roots = threadRoots(comments, null);
  const shown = showResolved ? roots : roots.filter((c) => c.resolvedAt === null);
  const resolvedCount = roots.length - roots.filter((c) => c.resolvedAt === null).length;

  const post = () => {
    if (!draft.trim() || !actor) return;
    // ⚠ `sheetId: null` is the honest value, not a shortcut: this panel posts
    // the SHEET-level thread, and §13.1's mention grant is "that row only,
    // never the sheet" — there is no row here to grant sight of.
    store.add({ rowId: null, sheetId: null, parentId: replyTo, author: actor, body: draft.trim(), at: Date.now() });
    setDraft("");
    setReplyTo(null);
  };

  return (
    <div style={{ overflow: "auto", height: "100%", fontSize: 12 }}>
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 4 }}>
          THE PROGRAMME{specRef("§13.1", "dot")}
        </div>
        <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
          {/* ⚠ Says what this thread is NOT, because "comments" beside a grid
              reads as "the selected row's". */}
          The conversation about the schedule as a whole. A row&rsquo;s own comments are
          in its Detail panel.
        </div>
      </div>

      {!actor && (
        <div style={{ padding: "8px 12px", color: "var(--danger)", fontSize: 10, lineHeight: 1.5 }}>
          ⚠ No identity is set, so you can read but not post — a comment must be
          attributable, and a mention grants access in your name{specRef("§13.1")}.
        </div>
      )}

      {resolvedCount > 0 && (
        <div style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)" }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={showResolved}
              onChange={(e) => setShowResolved(e.target.checked)}
            />
            {/* ⚠ "Retained", not "hidden" — §13.1 keeps resolved threads. */}
            <span style={{ color: "var(--text-dim)", fontSize: 10 }}>
              Show {resolvedCount} resolved thread{resolvedCount === 1 ? "" : "s"}
            </span>
          </label>
        </div>
      )}

      {shown.length === 0 ? (
        <div style={{ padding: "10px 12px", fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
          {roots.length === 0
            ? "Nothing yet. This is the place for a question about the schedule rather than about one row."
            : "Every thread here is resolved."}
        </div>
      ) : (
        shown.map((root) => (
          <Thread
            key={root.id}
            root={root}
            replies={repliesTo(comments, root.id)}
            actor={actor}
            onReply={() => setReplyTo(root.id)}
            onResolve={() =>
              actor && store.resolve(root.id, actor, root.resolvedAt === null, Date.now())
            }
          />
        ))
      )}

      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        {replyTo && (
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 3 }}>
            Replying ·{" "}
            <button onClick={() => setReplyTo(null)} style={ghost}>
              cancel
            </button>
          </div>
        )}
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={actor ? "Comment on the schedule…" : "Set an identity to post"}
          aria-label="New comment"
          disabled={!actor}
          rows={3}
          style={{ ...field, resize: "vertical" }}
        />
        <button
          onClick={post}
          disabled={!actor || !draft.trim()}
          style={{ ...field, marginTop: 2, cursor: actor && draft.trim() ? "pointer" : "default" }}
        >
          {replyTo ? "Post reply" : "Post"}
        </button>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
          {/* ⚠⚠ Stated BEFORE somebody types an @, not after the grant lands. */}
          ⚠ An @mention grants that person sight of the row it is on, recorded and
          revocable{specRef("§13.1")}. The name shown against a comment is declared by its
          author, not verified.
        </div>
      </div>
    </div>
  );
}

function Thread({
  root,
  replies,
  actor,
  onReply,
  onResolve,
}: {
  root: Comment;
  replies: Comment[];
  actor: string | null;
  onReply: () => void;
  onResolve: () => void;
}) {
  // ⚠ §13.1's rule lives in `model/comment.ts` — see `isResolved` for why a
  // thread follows its ROOT rather than its replies.
  const resolved = isResolved(root);
  return (
    <div
      style={{
        padding: "7px 12px",
        borderBottom: "1px solid var(--border)",
        opacity: resolved ? 0.6 : 1,
      }}
    >
      <Body comment={root} />
      {replies.map((r) => (
        <div key={r.id} style={{ paddingLeft: 10, marginTop: 4 }}>
          <Body comment={r} />
        </div>
      ))}
      <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
        <button onClick={onReply} disabled={!actor} style={ghost}>
          Reply
        </button>
        <button onClick={onResolve} disabled={!actor} style={ghost}>
          {resolved ? "Reopen" : "Resolve"}
        </button>
        {resolved && (
          <span style={{ color: "var(--text-dim)", fontSize: 10 }}>
            resolved by {root.resolvedBy ?? "somebody"}
          </span>
        )}
      </div>
    </div>
  );
}

function Body({ comment }: { comment: Comment }) {
  // ⚠ A deleted comment is a TOMBSTONE, not a gap — the thread keeps its shape
  // and a reply does not become an answer to nothing.
  if (comment.deletedAt !== null) {
    return <div style={{ color: "var(--text-dim)", fontSize: 11 }}>(deleted)</div>;
  }
  return (
    <div>
      <div style={{ color: "var(--text)", fontSize: 11, wordBreak: "break-word", whiteSpace: "pre-wrap" }}>
        {comment.body}
      </div>
      <div style={{ color: "var(--text-dim)", fontSize: 10 }}>
        {comment.author} · {new Date(comment.at).toLocaleString()}
        {comment.editedAt !== null && " · edited"}
      </div>
    </div>
  );
}

const field: React.CSSProperties = {
  width: "100%",
  background: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "3px 5px",
};

const ghost: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text-dim)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 10,
  padding: "1px 5px",
};
