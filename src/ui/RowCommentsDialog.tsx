import { useEffect, useRef, useState } from "react";
import { Dialog } from "../common/Dialog";
import { appendMention, canDelete, canEdit, repliesTo, threadRoots, type Comment } from "../model/comment";
import {
  activeMentionQuery,
  applyMentionSuggestion,
  collectSheetContactTokens,
  filterMentionCandidates,
} from "../model/mentionAutocomplete";
import { scenarioThreadId } from "../model/scenarioShare";
import { useCommentsStore } from "../state/commentsStore";
import { roomMentionTokens } from "../state/knownIdentities";
import { useRowCommentsDialogStore } from "../state/rowCommentsDialogStore";
import { useSettingsStore } from "../state/settingsStore";
import { liveSheet, roomScenarioOf, sharedScenarioOnScreen, useSheetStore } from "../store/sheetStore";
import { COMMENT_INPUT_LABEL } from "./composerFocus";
import { openPanel } from "../model/viewSurfaces";
import { useT } from "../i18n";

/**
 * Dedicated modal dialog to read, post, reply, react, and resolve comments on any
 * selected row or card across Grid, Board, Calendar, and Network views.
 */
export function RowCommentsDialog() {
  const targetRowId = useRowCommentsDialogStore((s) => s.rowId);
  const close = useRowCommentsDialogStore((s) => s.close);
  const sheet = useSheetStore((s) => s.sheet);
  const comments = useCommentsStore((s) => s.comments);
  const store = useCommentsStore();
  const identity = useSettingsStore((s) => s.settings.collab.identity);
  const scenarioId = useSheetStore(sharedScenarioOnScreen);
  const sharedScenario = useSheetStore((s) => {
    const id = sharedScenarioOnScreen(s);
    if (!id) return null;
    return liveSheet(s).scenarios.find((x) => x.id === id)?.name ?? roomScenarioOf(s, id)?.scenario.name ?? "";
  });

  const [draft, setDraft] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [caret, setCaret] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionDismissedAt, setMentionDismissedAt] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { bcp47, t } = useT();

  useEffect(() => {
    setDraft("");
    setCaret(0);
    setMentionIndex(0);
    setMentionDismissedAt(null);
    setReplyTo(null);
    setEditingId(null);
    setEditBody("");
  }, [targetRowId]);

  if (!targetRowId) return null;

  const row = sheet.rows.find((r) => String(r.id) === String(targetRowId));
  const rowTitle = row
    ? String(row.cells[sheet.columns[0]?.id ?? ""] ?? "").trim() || "(Untitled item)"
    : "(Item)";
  const rowThreadId = sharedScenario !== null && scenarioId ? scenarioThreadId(scenarioId, String(targetRowId)) : String(targetRowId);
  const actor = identity.trim() || null;
  const effectiveActor = actor ?? (nameInput.trim() || null);
  const roots = threadRoots(comments, rowThreadId);
  const roomTokens = roomMentionTokens(comments, effectiveActor, 20);
  const contactTokens = collectSheetContactTokens(sheet, effectiveActor, 20);
  const mentionSuggestions = filterMentionCandidates([...roomTokens, ...contactTokens], "", 12);
  const activeMention = activeMentionQuery(draft, caret);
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
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(applied.caret, applied.caret);
      }
    });
  };

  const commitNameIfNeeded = (): string | null => {
    if (actor) return actor;
    const typed = nameInput.trim();
    if (!typed) return null;
    useSettingsStore.getState().update((s) => ({
      ...s,
      collab: { ...s.collab, identity: typed },
    }));
    return typed;
  };

  const post = () => {
    const body = draft.trim();
    if (!body) return;
    const who = commitNameIfNeeded();
    if (!who) return;
    store.add({
      rowId: rowThreadId,
      sheetId: sharedScenario !== null ? null : String(sheet.id),
      parentId: replyTo,
      author: who,
      body,
      at: Date.now(),
    });
    setDraft("");
    setReplyTo(null);
  };

  const saveEdit = (id: string) => {
    const trimmed = editBody.trim();
    if (!trimmed || !actor) return;
    store.edit(id, actor, trimmed, Date.now());
    setEditingId(null);
    setEditBody("");
  };

  const renderComment = (c: Comment, depth: number) => (
    <div
      key={c.id}
      style={{
        padding: "5px 8px",
        marginLeft: depth * 16,
        borderLeft: depth > 0 ? "2px solid var(--border)" : undefined,
        fontSize: 12,
        lineHeight: 1.45,
      }}
    >
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
        <strong>{c.author}</strong> · {new Date(c.at).toLocaleTimeString(bcp47)}
        {c.editedAt ? " · edited" : ""}
        {c.resolvedAt ? ` · ${t("comments.resolved")} (${c.resolvedBy ?? "—"})` : ""}
      </div>
      {editingId === c.id && !c.deletedAt ? (
        <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
          <input
            aria-label="Edit comment"
            value={editBody}
            onChange={(e) => setEditBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                saveEdit(c.id);
              } else if (e.key === "Escape") {
                e.stopPropagation();
                setEditingId(null);
              }
            }}
            style={{ flex: 1, minWidth: 0 }}
            autoFocus
          />
          <button type="button" className="btn" onClick={() => saveEdit(c.id)}>
            {t("common.save")}
          </button>
          <button type="button" className="tool" onClick={() => setEditingId(null)}>
            {t("common.cancel")}
          </button>
        </div>
      ) : (
        <div style={{ marginTop: 2, color: c.deletedAt ? "var(--text-dim)" : "var(--text)", fontStyle: c.deletedAt ? "italic" : "normal" }}>
          {c.deletedAt ? "(deleted)" : c.body}
        </div>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
        {Object.entries(c.reactions).map(([emoji, who]) => (
          <button
            key={emoji}
            type="button"
            className="tool"
            style={{ fontSize: 10, padding: "1px 6px" }}
            onClick={() => effectiveActor && store.react(c.id, effectiveActor, emoji)}
            title={who.join(", ")}
          >
            {emoji} {who.length}
          </button>
        ))}
        {!c.deletedAt && effectiveActor && (
          <>
            <button type="button" className="tool" style={{ fontSize: 10, padding: "1px 6px" }} onClick={() => store.react(c.id, effectiveActor, "👍")}>
              👍
            </button>
            <button
              type="button"
              className="tool"
              style={{ fontSize: 10, padding: "1px 6px" }}
              onClick={() => {
                setReplyTo(c.id);
                inputRef.current?.focus();
              }}
            >
              {t("comments.reply")}
            </button>
            {actor && canEdit(c, actor) && editingId !== c.id && (
              <button
                type="button"
                className="tool"
                style={{ fontSize: 10, padding: "1px 6px" }}
                onClick={() => {
                  setEditingId(c.id);
                  setEditBody(c.body);
                }}
              >
                {t("common.edit")}
              </button>
            )}
            {depth === 0 && (
              <button
                type="button"
                className="tool"
                style={{ fontSize: 10, padding: "1px 6px" }}
                onClick={() => store.resolve(c.id, effectiveActor, !c.resolvedAt, Date.now())}
              >
                {c.resolvedAt ? t("comments.reopen") : t("comments.resolve")}
              </button>
            )}
            {actor && canDelete(c, actor) && (
              <button
                type="button"
                className="tool"
                style={{ fontSize: 10, padding: "1px 6px" }}
                onClick={() => store.remove(c.id, actor, Date.now())}
              >
                {t("common.delete")}
              </button>
            )}
          </>
        )}
      </div>
      {repliesTo(comments, c.id).map((r) => renderComment(r, depth + 1))}
    </div>
  );

  return (
    <Dialog
      title={`${t("comments.title")} — ${rowTitle}`}
      confirmLabel={t("common.close")}
      onConfirm={close}
      onCancel={close}
    >
      <div style={{ display: "grid", gap: 10, minWidth: "min(480px, 84vw)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 11, color: "var(--text-dim)" }}>
          <span>
            {sharedScenario !== null
              ? `Shared scenario “${sharedScenario}” thread · names are as declared.`
              : "Saved with this schedule and shared in room sessions · names are as declared."}
          </span>
          <button
            type="button"
            className="tool"
            onClick={() => {
              close();
              openPanel("detail");
            }}
          >
            {t("detail.title")}
          </button>
        </div>

        <div
          style={{
            maxHeight: "36vh",
            overflowY: "auto",
            border: "1px solid var(--border)",
            borderRadius: 4,
            background: "var(--bg-app)",
            padding: 6,
            display: "grid",
            gap: 6,
          }}
        >
          {roots.length === 0 ? (
            <div style={{ padding: 8, fontSize: 12, color: "var(--text-dim)" }}>
              {t("comments.empty")}
            </div>
          ) : (
            roots.map((c) => renderComment(c, 0))
          )}
        </div>

        {!actor && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
            <span style={{ color: "var(--text-dim)", flex: "0 0 auto" }}>{t("comments.authorLabel")}:</span>
            <input
              type="text"
              aria-label={t("comments.authorLabel")}
              placeholder={t("comments.authorPlaceholder")}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              style={{ flex: 1, minWidth: 0 }}
            />
          </div>
        )}

        <div style={{ display: "grid", gap: 4 }}>
          {replyTo && (
            <div style={{ fontSize: 11, color: "var(--text-dim)", display: "flex", alignItems: "center", gap: 6 }}>
              <span>Replying to comment</span>
              <button type="button" className="tool" onClick={() => setReplyTo(null)}>
                Cancel reply
              </button>
            </div>
          )}
          <div style={{ display: "flex", gap: 6 }}>
            <input
              ref={inputRef}
              aria-label={COMMENT_INPUT_LABEL}
              placeholder={replyTo ? t("comments.replyPlaceholder") : t("comments.placeholder")}
              value={draft}
              onChange={(e) => {
                const next = e.target.value;
                const pos = e.currentTarget.selectionStart ?? next.length;
                setDraft(next);
                setCaret(pos);
                setMentionIndex(0);
                setMentionDismissedAt(null);
              }}
              onSelect={(e) => {
                setCaret(e.currentTarget.selectionStart ?? draft.length);
              }}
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
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  post();
                }
              }}
              style={{ flex: 1, minWidth: 0 }}
              autoFocus={Boolean(actor)}
            />
            <button
              type="button"
              className="btn"
              disabled={!draft.trim() || (!actor && !nameInput.trim())}
              onClick={post}
            >
              {replyTo ? t("comments.reply") : t("comments.post")}
            </button>
          </div>
          {activeMention && filteredMentions.length > 0 && (
            <div
              data-mention-popover
              role="listbox"
              aria-label="Mention autocomplete"
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 4,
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
                  className="tool"
                  style={{
                    fontSize: 11,
                    padding: "2px 7px",
                    background: idx === activeMentionIdx ? "var(--bg-panel)" : undefined,
                    color: idx === activeMentionIdx ? "var(--accent)" : undefined,
                    borderColor: idx === activeMentionIdx ? "var(--accent)" : undefined,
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
          {mentionSuggestions.length > 0 && !activeMention && (
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }} aria-label="Mention suggestions">
              {mentionSuggestions.map((token) => (
                <button
                  key={token}
                  type="button"
                  className="tool"
                  style={{ fontSize: 10, padding: "1px 6px" }}
                  onClick={() => setDraft((prev) => appendMention(prev, token))}
                >
                  {token}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
