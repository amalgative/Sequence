import { useEffect, useMemo, useRef, useState } from "react";

import { COMMENT_INPUT_LABEL } from "../composerFocus";
import { liveSheet, roomScenarioOf, sharedScenarioOnScreen, useSheetStore } from "../../store/sheetStore";
import { scenarioThreadId } from "../../model/scenarioShare";
import { conductor } from "../../conductor/actions";
import { useHistoryStore } from "../../state/historyStore";
import { useCommentsStore } from "../../state/commentsStore";
import { useSettingsStore } from "../../state/settingsStore";
import { appendMention, canDelete, canEdit, repliesTo, threadRoots, type Comment } from "../../model/comment";
import {
  activeMentionQuery,
  applyMentionSuggestion,
  collectSheetContactTokens,
  filterMentionCandidates,
} from "../../model/mentionAutocomplete";
import { roomMentionTokens } from "../../state/knownIdentities";
import { useCollabStore } from "../../state/collabStore";
import { authorIsProven, entriesForRow, newestFirst } from "../../model/history";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { SpecRef } from "../specRef";
import { affirming } from "../buttonWeight";
import { openPanel } from "../../model/viewSurfaces";
import { useT } from "../../i18n";

import { sectionTitle } from "./rowDetailStyles";

/**
 * §13.4's activity log for the selected row — `plan.md` D16's local half.
 *
 * ⚠⚠ **It says where the log BEGINS, every time.** A history that quietly begins at
 * an arbitrary moment is the exact failure §13.4 exists to prevent: somebody reads
 * "no changes" and concludes nothing happened, when the truthful answer is that
 * nothing happened *within what is loaded*. The log is persisted at `.ammg` schema
 * 4, so it survives closing the app — but a file can hold more entries than it hands
 * back, and this says so.
 *
 * ⚠ **An author is never presented as proven** (`authorIsProven`). `null` renders
 * as "on this machine" rather than as a person, and a declared name is marked as
 * declared — on self-hosted `hello.identity` is whatever a client says it is, and a
 * claim shown as an audited fact invites being relied on in a dispute.
 *
 * ⚠ **A colleague's edits are NOT here yet**, and it says so, because a reader who
 * assumes otherwise would take a partial log for a complete one. The shared record
 * is the server's half of D16.
 */
export function RowActivity() {
  const selection = useSheetStore((s) => s.selection);
  const sheet = useSheetStore((s) => s.sheet);
  const entries = useHistoryStore((s) => s.entries);
  const dropped = useHistoryStore((s) => s.dropped);
  const startedAt = useHistoryStore((s) => s.startedAt);
  const { bcp47 } = useT();
  const fileTotal = useHistoryStore((s) => s.fileTotal);
  const remote = useHistoryStore((s) => s.remote);
  const connected = useCollabStore((s) => s.status === "live");
  const requestHistory = useCollabStore((s) => s.requestHistory);

  /**
   * ⚠ **Ask the room whenever this panel is looking at a row while connected.**
   * A history request is cheap, is a request rather than a subscription, and the
   * alternative — asking once on connect — shows a record that silently ages while
   * somebody watches it.
   */
  useEffect(() => {
    if (connected) requestHistory();
  }, [connected, selection.rowId, requestHistory]);

  /**
   * ⚠⚠ **The ROOM's record wins while connected — A16, applied to history.** It is
   * everyone's edits, attributed, and it is what D16 makes authoritative. The local
   * log is what happened on this machine, which is strictly less.
   *
   * ⚠ **They are never MERGED.** The same edit exists in both with unrelated ids —
   * one minted locally, one derived by the server from `(author, ts, entity)` — so
   * a merge would be a fuzzy match on row, column and approximate time. A history
   * that guesses which two records are the same edit is worse than one that says
   * plainly which record it is showing.
   */
  const showingRoom = connected && remote !== null;
  const source = showingRoom ? remote!.entries : entries;
  const [restoreNote, setRestoreNote] = useState<string | null>(null);

  const exportRow = async () => {
    const r = (await conductor.dispatch("history.export", { rowId: selection.rowId })) as {
      result?: { csv?: string; error?: string; source?: string };
    };
    if (r.result?.error || !r.result?.csv) return setRestoreNote(r.result?.error ?? "Nothing to export.");
    // ⚠ A file rather than a clipboard copy: an audit export is a FILE somebody
    // keeps, and the provenance header is only useful if it travels with it.
    // ⚠⚠ It was written the browser way — blob URL, detached `<a download>` —
    // which produces NO file inside the desktop webview, and then reported
    // "Exported the … record" anyway. Same defect as `HistoryPanel`'s, same fix.
    let written: string | null;
    try {
      written = await saveArtifact({
        defaultName: `activity-${selection.rowId}.csv`,
        data: r.result.csv,
        mime: "text/csv;charset=utf-8",
        format: ARTIFACT_FORMATS.csv,
        title: "Export this row's activity",
      });
    } catch (e) {
      return setRestoreNote(
        `Could not write the file: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    if (!written) return setRestoreNote("Export cancelled.");
    setRestoreNote(`Exported the ${r.result.source} record.`);
  };

  const restoreTo = async (at: number) => {
    const r = (await conductor.dispatch("history.restoreRow", { rowId: selection.rowId, at })) as {
      result?: { error?: string; restored?: boolean; note?: string };
    };
    // ⚠ The action's own wording, verbatim. It explains WHY a restore was refused,
    // and rewording it here would be a second place to keep the reasons in step.
    setRestoreNote(r.result?.error ?? r.result?.note ?? null);
  };
  if (!selection.rowId) return null;

  const mine = newestFirst(entriesForRow(source, selection.rowId));
  const columnName = (id?: string) => sheet.columns.find((c) => c.id === id)?.name ?? id ?? "";
  const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

  return (
    <>
      <div style={sectionTitle}>Activity log<SpecRef style="dot">§13.4</SpecRef></div>
      <div style={{ padding: "0 10px 8px", fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
        {/* ⚠ Stated before the list, not after it: the caveat has to reach somebody
            who reads one line and stops. */}
        {showingRoom ? (
          <>
            {/* ⚠ Says WHOSE record this is. The room's is everyone's edits and is
                what D16 makes authoritative; conflating the two sources in one
                sentence is how somebody concludes a colleague made no changes. */}
            From the <strong>room</strong> — everyone&rsquo;s changes, as the server
            recorded them.
            {remote!.total > remote!.entries.length
              ? ` ⚠ Showing the newest ${remote!.entries.length} of ${remote!.total} you can see.`
              : ""}
          </>
        ) : (
          <>
            Changes made <strong>on this machine</strong>
            {startedAt ? `, from ${new Date(startedAt).toLocaleString(bcp47)}` : ""}. A
            colleague&rsquo;s edits are not here. Saved with the schedule.
            {fileTotal > entries.length
              ? ` ⚠ Showing the newest ${entries.length} of ${fileTotal} in the file.`
              : ""}
            {dropped > 0 ? ` ⚠ ${dropped} older entr${dropped === 1 ? "y" : "ies"} dropped.` : ""}
          </>
        )}
      </div>
      {mine.length === 0 && (
        <div style={{ padding: "0 10px 10px", fontSize: 12, color: "var(--text-dim)" }}>
          No changes to this row yet.
        </div>
      )}
      {mine.map((e) => (
        <div key={e.id} style={{ padding: "3px 10px", fontSize: 12, lineHeight: 1.5 }}>
          <span style={{ color: "var(--text-dim)" }}>{new Date(e.at).toLocaleTimeString(bcp47)} · </span>
          {e.kind === "row" && <span>Row created</span>}
          {e.kind === "rowDelete" && <span>Row deleted</span>}
          {e.kind === "cell" && (
            <span>
              <strong>{columnName(e.columnId)}</strong>{" "}
              <span style={{ color: "var(--text-dim)" }}>{show(e.before)}</span> →{" "}
              <span>{show(e.after)}</span>
            </span>
          )}{" "}
          <span style={{ color: "var(--text-dim)" }}>
            {/* ⚠ `authorIsProven` is asked rather than assumed — it returns false
                everywhere today, and the wording has to be honest about that. */}
            {e.author === null
              ? "· on this machine"
              : `· ${e.author}${authorIsProven(e) ? "" : " (as declared)"}`}
          </span>{" "}
          {/*
            §13.4's "any row is restorable to a prior state", reachable by a person
            and not only by an agent (invariant 9 works both ways — the action came
            first, this is its button).

            ⚠ **It restores to BEFORE this change**, which is what the label says.
            ⚠ **It can refuse**, and the refusal is shown verbatim: the log is
            bounded, and a restore to a moment it cannot reach would write a state
            that was never real into the programme.
          */}
          {e.kind === "cell" && !showingRoom && (
            <button
              type="button"
              onClick={() => void restoreTo(e.at)}
              style={{ fontSize: 11, padding: "0 6px" }}
              title="Put this row back as it stood before this change"
            >
              Restore to before
            </button>
          )}
        </div>
      ))}
      {mine.length > 0 && (
        <div style={{ padding: "6px 10px" }}>
          {/*
            §13.4's "filterable and exportable, which is what an audit or a claim
            actually needs" — scoped to this row, which is the question somebody is
            usually arguing about.

            ⚠ The action produces the CSV; this only saves it. The provenance
            header, the injection guard and the "who is a claim" warning all live in
            `model/historyExport.ts`, so an agent exporting through the registry
            gets exactly the same file.
          */}
          <button type="button" onClick={() => void exportRow()} style={{ fontSize: 11 }}>
            Export this row&rsquo;s history…
          </button>
        </div>
      )}
      {restoreNote && (
        <div style={{ padding: "4px 10px", fontSize: 11, color: "var(--danger, #d24b4b)" }}>{restoreNote}</div>
      )}
    </>
  );
}

/**
 * §13.1's comment thread for the selected row.
 *
 * ⚠ **Own-only edit and delete are asked of the MODEL** (`canEdit` / `canDelete`),
 * not decided here — the store asks the same question, so a surface and an agent
 * cannot disagree about whose words these are.
 *
 * ⚠ **A deleted comment still renders**, as "(deleted)". §13.1 tombstones rather
 * than removes, so hiding it would make the thread read as though the exchange never
 * happened — and the reply beneath it would appear to answer nothing.
 *
 * ⚠ **The caveat has now been rewritten TWICE by the change that falsified it, and
 * that is the rule rather than the exception.** It said "not saved yet" until the
 * `.ammg` carried comments at schema 5; it said "saved but not shared" until 4.4 put
 * them on the wire. A stale warning is worse than none — it tells people to distrust
 * something that works, and it trains them to ignore the next warning that is true.
 *
 * ⚠⚠ **Both of the caveats written here on 2026-07-31 are now GONE, and one of them
 * outlived its truth by several hours.** It said a joiner is not sent the backlog and
 * that a server restart loses the thread. The restart half stopped being true the
 * moment Server `66ed691` merged — and nothing here changed,
 * because the person who fixed it was looking at the other repo. **A caveat about
 * another repo goes stale when that repo is fixed, and nothing will remind you.** The
 * joiner half went with `@e7db62e`.
 *
 * ⚠ **What replaced them is a caveat this file was ALREADY required to carry and did
 * not**: `model/comment.ts` says an author is "a DECLARED name, worth what
 * `hello.identity` is worth… and the surface must say so". §13.4's activity log says
 * it; this panel never did. A name that looks audited and is not is the more
 * dangerous of the two omissions, because it invites being relied on.
 *
 * ⚠ Still absent and deliberately unmentioned here: §13.2's attachments (blocked on
 * `DocStore`, A8/D13) and §13.5's notifications. They are stubbed elsewhere in this
 * panel rather than named in a caption about comments.
 */
export function RowComments() {
  const selection = useSheetStore((s) => s.selection);
  // ⚠ For §13.1's mention grant, which `commentsStore` no longer reaches for
  // itself — see `commentsStore.add`. Subscribing to the ID alone, not the
  // sheet, so an ordinary edit does not re-render this panel.
  const sheetId = useSheetStore((s) => String(s.sheet.id));
  const comments = useCommentsStore((s) => s.comments);
  const store = useCommentsStore();
  const identity = useSettingsStore((s) => s.settings.collab.identity);
  const [draft, setDraft] = useState("");
  const [caret, setCaret] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionDismissedAt, setMentionDismissedAt] = useState<number | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [quickName, setQuickName] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { bcp47 } = useT();
  /**
   * A SHARED scenario on screen (0.6.6) — one of this person's they shared, or a colleague's open to
   * look at: the selected task's comments are that scenario's task's, on its own thread
   * (`scenarioThreadId`), apart from the live task's. A private scenario keeps the live task's thread,
   * as it always has — there is nobody to discuss its copy with.
   * ⚠ `sharedScenarioOnScreen` decides, the same function the grid's comment counts ask, so the count
   * beside a row is the count of the thread this opens.
   */
  const scenarioId = useSheetStore(sharedScenarioOnScreen);
  const sharedScenario = useSheetStore((s) => {
    const id = sharedScenarioOnScreen(s);
    if (!id) return null;
    return liveSheet(s).scenarios.find((x) => x.id === id)?.name ?? roomScenarioOf(s, id)?.scenario.name ?? "";
  });

  if (!selection.rowId) return null;
  const taskId = String(selection.rowId);
  const rowId = sharedScenario !== null && scenarioId ? scenarioThreadId(scenarioId, taskId) : taskId;
  // ⚠ `null` is the honest actor for somebody with no identity set — the same
  // "(unidentified, on this machine)" the history uses. Acting as an empty string
  // would make every anonymous person the same author and able to edit each other.
  const actor = identity || null;
  const roomTokens = roomMentionTokens(comments, actor, 20);
  const contactTokens = collectSheetContactTokens(useSheetStore.getState().sheet, actor, 20);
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
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(applied.caret, applied.caret);
      }
    });
  };
  const roots = threadRoots(comments, rowId);
  const workflowRequests = useSheetStore((s) => s.sheet.workflowRequests);
  const pendingReqs = useMemo(
    () => (workflowRequests ?? []).filter((r) => r.status === "pending" && r.rowId === taskId),
    [workflowRequests, taskId],
  );

  const post = () => {
    if (!draft.trim() || !actor) return;
    store.add({
      rowId,
      // ⚠ Passed rather than reached for — see `commentsStore.add`. This panel
      // already holds the sheet, so it costs nothing here. ⚠ Null on a scenario's thread: a mention
      // there grants nothing (`commentsStore.add` refuses it too).
      sheetId: sharedScenario !== null ? null : sheetId,
      parentId: replyTo,
      author: actor,
      body: draft.trim(),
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

  const line = (c: Comment, depth: number) => (
    <div key={c.id} style={{ padding: "3px 10px", paddingLeft: 10 + depth * 16, fontSize: 12, lineHeight: 1.5 }}>
      <span style={{ color: "var(--text-dim)" }}>
        {/* ⚠ WHOLE, as the Comments panel shows it: a comment's author is an identity, never an
            `identity#session` author, so there is no session to drop — and the room author's cut
            would shorten an identity that holds a `#` ("ann#site2") to somebody else's ("ann"). */}
        {c.author} · {new Date(c.at).toLocaleTimeString(bcp47)}
        {c.editedAt ? " · edited" : ""}
        {c.resolvedAt ? ` · resolved by ${c.resolvedBy ?? "someone"}` : ""}
      </span>
      {editingId === c.id && !c.deletedAt ? (
        <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
          <input
            aria-label="Edit comment"
            value={editBody}
            onChange={(e) => setEditBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveEdit(c.id);
              else if (e.key === "Escape") {
                e.stopPropagation();
                setEditingId(null);
                setEditBody("");
              }
            }}
            style={{ flex: 1, minWidth: 0 }}
            autoFocus
          />
          <button type="button" style={affirming} onClick={() => saveEdit(c.id)}>Save</button>
          <button type="button" onClick={() => { setEditingId(null); setEditBody(""); }}>Cancel</button>
        </div>
      ) : (
        <div style={{ color: c.deletedAt ? "var(--text-dim)" : "var(--text)", fontStyle: c.deletedAt ? "italic" : "normal" }}>
          {c.deletedAt ? "(deleted)" : c.body}
        </div>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 2, flexWrap: "wrap" }}>
        {Object.entries(c.reactions).map(([emoji, who]) => (
          <button key={emoji} type="button" style={{ fontSize: 11, padding: "0 5px" }}
            onClick={() => actor && store.react(c.id, actor, emoji)} title={who.join(", ")}>
            {emoji} {who.length}
          </button>
        ))}
        {!c.deletedAt && actor && (
          <>
            <button type="button" style={{ fontSize: 11, padding: "0 5px" }} onClick={() => store.react(c.id, actor, "👍")}>👍</button>
            <button type="button" style={{ fontSize: 11, padding: "0 5px" }} onClick={() => setReplyTo(c.id)}>Reply</button>
            {canEdit(c, actor) && editingId !== c.id && (
              <button
                type="button"
                style={{ fontSize: 11, padding: "0 5px" }}
                onClick={() => {
                  setEditingId(c.id);
                  setEditBody(c.body);
                }}
              >
                Edit
              </button>
            )}
            {depth === 0 && (
              <button type="button" style={{ fontSize: 11, padding: "0 5px" }}
                onClick={() => store.resolve(c.id, actor, !c.resolvedAt, Date.now())}>
                {c.resolvedAt ? "Unresolve" : "Resolve"}
              </button>
            )}
            {/* ⚠ Offered only where the MODEL allows it, so the button and the rule
                cannot disagree. */}
            {canDelete(c, actor) && (
              <button type="button" style={{ fontSize: 11, padding: "0 5px" }}
                onClick={() => store.remove(c.id, actor, Date.now())}>Delete</button>
            )}
          </>
        )}
      </div>
      {/* ⚠ Replies to a RESOLVED root are still shown — §13.1 says resolved threads
          are "collapsed but retained", and a collapse that hid the exchange would
          lose the answer along with the question. */}
      {repliesTo(comments, c.id).map((r) => line(r, depth + 1))}
    </div>
  );

  return (
    <>
      {pendingReqs.length > 0 && (
        <div
          data-row-pending-requests
          style={{
            margin: "6px 10px",
            padding: "6px 8px",
            borderRadius: 4,
            border: "1px solid var(--accent)",
            background: "color-mix(in srgb, var(--accent) 10%, transparent)",
            fontSize: 11,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <span>
            {pendingReqs.length} pending {pendingReqs.length === 1 ? "workflow request" : "workflow requests"}
          </span>
          <button type="button" className="tool" onClick={() => openPanel("automation")}>
            Open Automation…
          </button>
        </div>
      )}
      <div style={sectionTitle}>Comments<SpecRef style="dot">§13.1</SpecRef></div>
      <div style={{ padding: "0 10px 6px", fontSize: 11, color: "var(--text-dim)" }} data-scenario-task-comments={sharedScenario !== null ? scenarioId ?? "" : undefined}>
        {sharedScenario !== null ? (
          <>
            This task in shared scenario “{sharedScenario}” — its own conversation, apart from the live
            task&rsquo;s. Everyone the scenario is shared with sees it. ⚠ Names are <strong>as declared</strong>, not verified.
          </>
        ) : (
          <>
            Saved with the schedule and shared with the whole room, including people who
            join later. ⚠ Names are <strong>as declared</strong>, not verified.
          </>
        )}
        {!actor && " Set an identity in Settings ▸ Collaboration to post."}
      </div>
      {!actor && (
        <div style={{ display: "flex", gap: 6, padding: "0 10px 8px", alignItems: "center" }}>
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
      )}
      {roots.length === 0 && (
        <div style={{ padding: "0 10px 8px", fontSize: 12, color: "var(--text-dim)" }}>
          {sharedScenario !== null ? "No comments on this task in the scenario." : "No comments on this row."}
        </div>
      )}
      {roots.map((c) => line(c, 0))}
      {actor && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "6px 10px" }}>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              ref={inputRef}
              aria-label={COMMENT_INPUT_LABEL}
              value={draft}
              placeholder={replyTo ? "Reply…" : "Comment, @mention somebody…"}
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
                if (e.key === "Enter") post();
              }}
              // ⚠ No inline theming needed: `tokens.css`'s base rule for native
              // controls covers a bare input, which is exactly why that rule was
              // added as a class fix rather than a per-panel constant.
              style={{ flex: 1, minWidth: 0 }}
            />
            {/*
              ⚠ Both of these were BARE buttons, so `tokens.css`'s base rule for
              native controls drew them identically — Post and the Cancel that
              discards what was typed, the same neutral box. The base rule is
              right for Cancel and is the neutral weight; Post is the affirming
              action and now says so. Geometry is still the base rule's.
            */}
            <button type="button" style={affirming} onClick={post}>
              {replyTo ? "Reply" : "Post"}
            </button>
            {replyTo && <button type="button" onClick={() => setReplyTo(null)}>Cancel</button>}
          </div>
          {activeMention && filteredMentions.length > 0 && (
            <div
              data-mention-popover
              role="listbox"
              aria-label="Row mention autocomplete"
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
                  style={{
                    fontSize: 10,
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
          {mentionSuggestions.length > 0 && !activeMention && (
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }} aria-label="Row mention suggestions">
              {mentionSuggestions.map((token) => (
                <button
                  key={token}
                  type="button"
                  style={{ fontSize: 10, padding: "1px 5px" }}
                  onClick={() => setDraft((prev) => appendMention(prev, token))}
                >
                  {token}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
