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

import { useRef, useState } from "react";
import { rescueFocusSoon } from "../focusRescue";
import { useCommentsStore } from "../../state/commentsStore";
import { useSettingsStore } from "../../state/settingsStore";
import { appendMention, isResolved, repliesTo, threadRoots } from "../../model/comment";
import {
  activeMentionQuery,
  applyMentionSuggestion,
  collectSheetContactTokens,
  filterMentionCandidates,
} from "../../model/mentionAutocomplete";
import { roomMentionTokens } from "../../state/knownIdentities";
import { useSheetStore } from "../../store/sheetStore";
import type { Comment } from "../../model/comment";
import { specRef } from "../../specRef";
import { useT } from "../../i18n";
import { conductor } from "../../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { useNoticeStore } from "../../state/noticeStore";

export function CommentsPanel() {
  const { t } = useT();
  return (
    <div className="rail-panel-body">
      <div className="rail-card" style={{ gap: 4 }}>
        <div className="rail-card-head">
          {t("comments.title")}{specRef("§13.1", "dot")}
        </div>
        <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.45 }}>
          The conversation about the schedule as a whole. A row&rsquo;s own comments are
          in its Detail panel.
        </div>
      </div>
      {/* ⚠⚠ `null` — the whole point of this panel. */}
      <Conversation threadKey={null} />
    </div>
  );
}

/**
 * One conversation — its threads, resolved ones collapsed, and the box to post in. §13.1's
 * sheet-level thread (`threadKey: null`) and, since 0.6.6, a shared scenario's (`scenarioThreadId`):
 * the SAME component and the same store, so a scenario is discussed with the comments there already
 * are, not with a second system beside them.
 *
 * ⚠ `sheetId: null` on every post, deliberately: §13.1's mention grant is "that row only, never the
 * sheet", and neither thread is a row to grant sight of — a mention here notifies, and grants nothing.
 */
export function Conversation({
  threadKey,
  placeholder = "Comment on the schedule…",
  empty = "Nothing yet. This is the place for a question about the schedule rather than about one row.",
  label = "New comment",
  mentionNote = true,
}: {
  threadKey: string | null;
  placeholder?: string;
  empty?: string;
  label?: string;
  mentionNote?: boolean;
}) {
  const { tr } = useT();
  const comments = useCommentsStore((s) => s.comments);
  const store = useCommentsStore();
  const sheet = useSheetStore((s) => s.sheet);
  const identity = useSettingsStore((s) => s.settings.collab.identity);
  const [draft, setDraft] = useState("");
  const [caret, setCaret] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionDismissedAt, setMentionDismissedAt] = useState<number | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [search, setSearch] = useState("");
  const [authorFilter, setAuthorFilter] = useState("");
  const [mentionsOnly, setMentionsOnly] = useState(false);

  /**
   * ⚠ `null` is the honest actor for somebody with no identity set — the same
   * "(unidentified, on this machine)" the history uses. Acting as an empty
   * string would make every anonymous person the same author and able to edit
   * each other's comments.
   */
  const actor = identity || null;
  const roomTokens = roomMentionTokens(comments, actor, 20);
  const contactTokens = collectSheetContactTokens(sheet, actor, 20);
  const mentionSuggestions = filterMentionCandidates([...roomTokens, ...contactTokens], "", 12);
  const activeMention = actor ? activeMentionQuery(draft, caret) : null;
  const filteredMentions =
    activeMention && mentionDismissedAt !== activeMention.start
      ? filterMentionCandidates([...roomTokens, ...contactTokens], activeMention.query, 8)
      : [];
  const activeMentionIdx = filteredMentions.length > 0 ? Math.min(mentionIndex, filteredMentions.length - 1) : 0;

  const selectMention = (token: string) => {
    if (!activeMention) return;
    const applied = applyMentionSuggestion(draft, activeMention, token);
    setDraft(applied.text);
    setCaret(applied.caret);
    setMentionIndex(0);
    setMentionDismissedAt(null);
    requestAnimationFrame(() => {
      const el = boxRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(applied.caret, applied.caret);
      }
    });
  };

  const roots = threadRoots(comments, threadKey);
  const authors = Array.from(
    new Set(
      roots
        .flatMap((r) => [r, ...repliesTo(comments, r.id)])
        .filter((c) => c.deletedAt === null && c.author)
        .map((c) => c.author),
    ),
  ).sort((a, b) => a.localeCompare(b));
  const query = search.trim().toLowerCase();
  const matchesFilter = (root: Comment) => {
    const thread = [root, ...repliesTo(comments, root.id)];
    if (authorFilter && !thread.some((c) => c.deletedAt === null && c.author === authorFilter)) return false;
    if (mentionsOnly && !thread.some((c) => c.deletedAt === null && /@[A-Za-z0-9_.-]+/.test(c.body))) return false;
    if (query && !thread.some((c) => c.deletedAt === null && `${c.author} ${c.body}`.toLowerCase().includes(query))) return false;
    return true;
  };
  const resolvedCount = roots.length - roots.filter((c) => c.resolvedAt === null).length;
  const shown = (showResolved ? roots : roots.filter((c) => c.resolvedAt === null)).filter(matchesFilter);

  const exportCsv = async () => {
    const r = await conductor.dispatch("comment.exportCsv", {
      rowId: threadKey,
      search: search.trim() || undefined,
      author: authorFilter || undefined,
      includeResolved: showResolved,
    });
    const res = (r.ok ? r.result : { error: r.error }) as { csv?: string; error?: string };
    if (!res.csv) {
      useNoticeStore.getState().show(res.error ?? "Comment export failed.", { tone: "refusal", undoAfter: null });
      return;
    }
    const stem = (sheet.name || "comments").replace(/[^\w-]+/g, "_") || "comments";
    const fileName = `${stem}-comments.csv`;
    await saveArtifact({
      defaultName: fileName,
      data: res.csv,
      mime: "text/csv;charset=utf-8",
      format: ARTIFACT_FORMATS.csv,
      title: "Export comments CSV",
    });
    useNoticeStore.getState().show(`Saved ${fileName}`);
  };

  /**
   * ⚠ Focus and this conversation's controls (0.6.6 accessibility walk, a shared scenario's
   * conversation): Post disables ITSELF once the box is empty, "cancel" and Resolve take themselves
   * away — each left a keyboard user on `<body>`. All three hand focus to the box, the one place the
   * next thing is typed; Reply moves there too, since replying IS typing in it.
   */
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  const toBox = () => rescueFocusSoon(() => [boxRef.current]);

  const post = () => {
    if (!draft.trim() || !actor) return;
    // ⚠ `sheetId: null` is the honest value, not a shortcut — see the header.
    store.add({ rowId: threadKey, sheetId: null, parentId: replyTo, author: actor, body: draft.trim(), at: Date.now() });
    setDraft("");
    setReplyTo(null);
    toBox();
  };

  return (
    <>
      {!actor && (
        <div style={{ padding: "8px 12px", color: "var(--danger)", fontSize: 10, lineHeight: 1.5 }}>
          ⚠ No identity is set, so you can read but not post — a comment must be
          attributable, and a mention grants access in your name{specRef("§13.1")}.
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
            <input
              aria-label="Your author name"
              placeholder="Your name…"
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && quickName.trim()) {
                  e.preventDefault();
                  useSettingsStore.getState().update((s) => ({
                    ...s,
                    collab: { ...s.collab, identity: quickName.trim() },
                  }));
                }
              }}
              style={{ flex: 1, minWidth: 0, fontSize: 11 }}
            />
            <button
              type="button"
              disabled={!quickName.trim()}
              onClick={() => {
                if (!quickName.trim()) return;
                useSettingsStore.getState().update((s) => ({
                  ...s,
                  collab: { ...s.collab, identity: quickName.trim() },
                }));
              }}
              style={{ fontSize: 11 }}
            >
              Set name
            </button>
          </div>
        </div>
      )}

      <div
        style={{
          padding: "8px 12px",
          borderBottom: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <input
          type="search"
          data-comments-search
          aria-label={tr("Search comments")}
          placeholder={tr("Search comments…")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rail-input"
          style={{ width: "100%", fontSize: 11 }}
        />
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <select
            data-comments-author
            aria-label={tr("Filter by author")}
            value={authorFilter}
            onChange={(e) => setAuthorFilter(e.target.value)}
            className="rail-input"
            style={{ flex: 1, minWidth: 0, fontSize: 11 }}
          >
            <option value="">{tr("All authors")}</option>
            {authors.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-comments-mentions-only
            aria-pressed={mentionsOnly}
            onClick={() => setMentionsOnly((v) => !v)}
            className="rail-btn"
            style={{
              flex: "0 0 auto",
              fontSize: 11,
              ...(mentionsOnly ? { borderColor: "var(--accent)", color: "var(--accent)", fontWeight: 600 } : {}),
            }}
          >
            {tr("Mentions only (@)")}
          </button>
          <button
            type="button"
            data-comments-export-csv
            onClick={() => void exportCsv()}
            className="rail-btn"
            style={{ flex: "0 0 auto", fontSize: 11 }}
          >
            {tr("Export CSV…")}
          </button>
        </div>
      </div>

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
            ? empty
            : query || authorFilter
              ? tr("No comments match the active filter.")
              : "Every thread here is resolved."}
        </div>
      ) : (
        shown.map((root) => (
          <Thread
            key={root.id}
            root={root}
            replies={repliesTo(comments, root.id)}
            actor={actor}
            onReply={() => {
              setReplyTo(root.id);
              boxRef.current?.focus();
            }}
            onResolve={() => {
              if (!actor) return;
              store.resolve(root.id, actor, root.resolvedAt === null, Date.now());
              toBox();
            }}
          />
        ))
      )}

      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        {replyTo && (
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 3 }}>
            Replying ·{" "}
            <button
              onClick={() => {
                setReplyTo(null);
                toBox();
              }}
              style={ghost}
            >
              cancel
            </button>
          </div>
        )}
        <textarea
          ref={boxRef}
          value={draft}
          onChange={(e) => {
            const next = e.target.value;
            const pos = e.currentTarget.selectionStart ?? next.length;
            setDraft(next);
            setCaret(pos);
            setMentionIndex(0);
            setMentionDismissedAt(null);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? draft.length)}
          onKeyDown={(e) => {
            if (activeMention && filteredMentions.length > 0) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setMentionIndex((activeMentionIdx + 1) % filteredMentions.length);
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setMentionIndex((activeMentionIdx - 1 + filteredMentions.length) % filteredMentions.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                e.stopPropagation();
                selectMention(filteredMentions[activeMentionIdx]!);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setMentionDismissedAt(activeMention.start);
                return;
              }
            }
          }}
          placeholder={actor ? placeholder : "Set an identity to post"}
          aria-label={label}
          disabled={!actor}
          rows={3}
          style={{ ...field, resize: "vertical" }}
        />
        {actor && activeMention && filteredMentions.length > 0 && (
          <div
            data-mention-popover
            role="listbox"
            aria-label="Mention autocomplete"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 4,
              marginTop: 4,
              padding: 4,
              border: "1px solid var(--border)",
              borderRadius: 4,
              background: "var(--bg-elev)",
            }}
          >
            {filteredMentions.map((token, idx) => (
              <button
                key={token}
                type="button"
                role="option"
                aria-selected={idx === activeMentionIdx}
                style={{
                  ...ghost,
                  padding: "1px 6px",
                  background: idx === activeMentionIdx ? "var(--bg-panel)" : undefined,
                  color: idx === activeMentionIdx ? "var(--accent)" : undefined,
                  border: idx === activeMentionIdx ? "1px solid var(--accent)" : "1px solid var(--border)",
                  borderRadius: 3,
                }}
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  selectMention(token);
                }}
              >
                {token}
              </button>
            ))}
          </div>
        )}
        {actor && mentionSuggestions.length > 0 && !activeMention && (
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }} aria-label="Mention suggestions">
            {mentionSuggestions.map((token) => (
              <button
                key={token}
                type="button"
                style={ghost}
                onClick={() => {
                  setDraft((prev) => appendMention(prev, token));
                  boxRef.current?.focus();
                }}
              >
                {token}
              </button>
            ))}
          </div>
        )}
        <button
          onClick={post}
          disabled={!actor || !draft.trim()}
          style={{ ...field, marginTop: 2, cursor: actor && draft.trim() ? "pointer" : "default" }}
        >
          {replyTo ? "Post reply" : "Post"}
        </button>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
          {/* ⚠⚠ Stated BEFORE somebody types an @, not after the grant lands. */}
          {mentionNote ? (
            <>
              ⚠ An @mention grants that person sight of the row it is on, recorded and
              revocable{specRef("§13.1")}. The name shown against a comment is declared by its
              author, not verified.
            </>
          ) : (
            <>
              An @mention tells that person, and grants them nothing: only people who see the whole
              schedule see a shared scenario or its conversation. The name shown against a comment
              is declared by its author, not verified.
            </>
          )}
        </div>
      </div>
    </>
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
      {/* ⚠ Named by whose comment they act on: a list of threads is otherwise a column of identical
          "Reply" and "Resolve" buttons to a screen reader (0.6.6 accessibility walk). */}
      <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
        <button onClick={onReply} disabled={!actor} style={ghost} aria-label={`Reply to ${root.author}`}>
          Reply
        </button>
        <button onClick={onResolve} disabled={!actor} style={ghost} aria-label={`${resolved ? "Reopen" : "Resolve"} ${root.author}'s thread`}>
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
  const { bcp47 } = useT();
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
        {comment.author} · {new Date(comment.at).toLocaleString(bcp47)}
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
