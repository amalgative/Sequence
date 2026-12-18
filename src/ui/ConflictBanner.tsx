/**
 * "Somebody overwrote you" — `spec.md` §13.3, and §15.4's reconnect losses.
 *
 * §13.3's rule is one sentence and the whole design follows from it: concurrent
 * edits to the same cell resolve last-write-wins, **and the loser is shown a banner
 * naming who overwrote them, with a one-click restore of their value.** "Silent loss
 * is the failure mode to design out; blocking locks are worse than the problem."
 *
 * ⚠ **It names the person and shows BOTH values.** A banner reading "your change was
 * overwritten" tells someone they have lost something without telling them what, and
 * they cannot act on it — which is a politer way of losing it silently.
 *
 * ⚠ **Restore RE-RACES; it does not win.** The value goes back as a fresh edit and
 * the room decides on it like any other, so two people restoring in turn is two
 * people editing in turn rather than a fight the UI pretends to settle.
 *
 * ⚠ **Dismiss is not "resolve".** It means "I have read this and I am leaving their
 * value" — the cell already holds the other value, so dismissing writes nothing.
 * §15.4 says a reconnection that reported nothing hid something; the same applies to
 * a banner that cleared itself.
 */

import { useState } from "react";
import { useCollabStore } from "../state/collabStore";
import { liveSheet, useSheetStore } from "../store/sheetStore";
import { changeLine, describeChange, refusalWords, sameIdShareRefusals, showValue, whoWrote } from "../state/offlineChanges";
import { conductor } from "../conductor/actions";
import { useNoticeStore } from "../state/noticeStore";
import { rescueFocusSoon } from "./focusRescue";
import type { Conflict, OfflineOverwrite } from "../sync/client";
import type { ColumnId } from "../model";
import { useT } from "../i18n";

/** What to call a value in a sentence. Empty and null are not the same to a reader. */
const show = showValue;

/**
 * Every answer on this banner takes its own line away — Keep theirs, Keep mine, Restore mine, Clear,
 * Share as a copy — and with it the focus a keyboard user pressed it with (0.6.6 accessibility walk).
 * Handed to the banner's next button, the nearest thing still there, else the grid (`focusRescue.ts`).
 */
function handOnFocus(): void {
  rescueFocusSoon(() => [document.querySelector<HTMLElement>("[data-conflict-banner] button")]);
}

/**
 * §15.4 — the changes the room REFUSED, each with why, in full, and copyable.
 *
 * ## ⚠ The smallest honest recovery is the TEXT, so that is what this offers
 *
 * A refused change never reached anyone. Most are still on this person's screen (a permission they
 * lost); some are not anywhere any more — a cell typed offline into a column a colleague deleted
 * meanwhile has no column left to show in. "Re-apply as a new row" or "re-create the column" would
 * each be a second edit that guesses what the person meant, against a room that just said no. So the
 * list says exactly what each change was and why it was refused, keeps it (on disk, across a
 * restart) until they clear it, and lets them COPY it — one change or all of them — to put back
 * wherever it belongs now.
 *
 * ⚠ Every line is also in `collab.pendingChanges`, and "Clear" is `collab.dismissRefused`.
 */
function RefusedChanges() {
  const refusals = useCollabStore((s) => s.refusals);
  const commentRefusals = useCollabStore((s) => s.commentRefusals);
  const dismissRefusals = useCollabStore((s) => s.dismissRefusals);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [copiedIds, setCopiedIds] = useState<string[]>([]);
  const sheet = liveSheet(useSheetStore.getState());
  const lines = [
    ...refusals.map((r) => ({ line: changeLine(r.label ?? describeChange(sheet, r.op), r.op), why: refusalWords(r.reason, r.detail) })),
    ...commentRefusals.map((r) => ({ line: changeLine(describeChange(sheet, r.op), r.op), why: refusalWords(r.reason) })),
  ];
  /** Bumped per copy, so "Copied." twice is a NEW line the banner's live region reads again. */
  const [copies, setCopies] = useState(0);
  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(what),
      () => setCopied("Could not copy — select the text instead"),
    ).finally(() => setCopies((n) => n + 1));
  };
  const last = lines[lines.length - 1]!;
  /**
   * ⚠ A share refused `not-sharer` (0.6.6) is two copies of one schedule sharing the same scenario id:
   * the words say so (`refusalWords`), and here is the way through — Share as a copy, once per
   * scenario. The refusal itself stays listed: it is still what happened.
   */
  const sameId = sameIdShareRefusals(refusals, sheet.scenarios).filter((s) => !copiedIds.includes(s.id));
  const shareCopy = async (id: string) => {
    const [r, { describe }] = await Promise.all([
      conductor.dispatch("schedule.scenario.share", { scenarioId: id, asCopy: true }),
      import("./resultSentence"),
    ]);
    const said = describe("schedule.scenario.share", r.ok ? r.result : { error: String(r.error) });
    if (said && (said.kind === "notice" || said.kind === "error")) useNoticeStore.getState().show(said.text, { tone: said.kind === "error" ? "refusal" : "info" });
    if (r.ok && (r.result as { shared?: boolean }).shared) {
      setCopiedIds((was) => [...was, id]);
      handOnFocus(); // the button goes once the copy is shared
    }
  };
  return (
    <div data-refused-changes style={{ padding: "6px 10px", borderLeft: "3px solid var(--danger, #d24b4b)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ color: "var(--text)" }}>
          The server refused {lines.length === 1 ? "1 of your changes" : `${lines.length} of your changes`} —{" "}
          {lines.length === 1 ? last.why : `the latest because ${last.why}`}.
        </span>
        <span style={{ color: "var(--text-dim)" }}>They have NOT reached anyone else.</span>
        <span style={{ flex: "1 1 auto" }} />
        {sameId.map((s) => (
          <button key={s.id} type="button" data-share-copy-of={s.id} onClick={() => void shareCopy(s.id)}>
            Share “{s.name}” as a copy
          </button>
        ))}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Hide" : "Show them"}
        </button>
        <button type="button" onClick={() => copy(lines.map((l) => `${l.line} (refused: ${l.why})`).join("\n"), "Copied all")}>
          Copy all
        </button>
        <button
          type="button"
          onClick={() => {
            dismissRefusals();
            handOnFocus();
          }}
        >
          Clear
        </button>
      </div>
      {copied && <div key={copies} style={{ color: "var(--text-dim)" }}>{copied}.</div>}
      {open && (
        <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
          {lines.map((l, i) => (
            <li key={i} style={{ userSelect: "text" }}>
              <span style={{ color: "var(--text)" }}>{l.line}</span>
              <span style={{ color: "var(--text-dim)" }}> — {l.why}. </span>
              <button type="button" className="tool" style={{ fontSize: 10, padding: "0 5px" }} onClick={() => copy(l.line, "Copied")}>
                Copy
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ConflictBanner() {
  const { tr } = useT();
  const [filterQuery, setFilterQuery] = useState("");
  const conflicts = useCollabStore((s) => s.conflicts);
  const refusals = useCollabStore((s) => s.refusals);
  const commentRefusals = useCollabStore((s) => s.commentRefusals);
  const overwrites = useCollabStore((s) => s.overwrites);
  const restore = useCollabStore((s) => s.restore);
  const dismiss = useCollabStore((s) => s.dismiss);
  const keepTheirs = useCollabStore((s) => s.keepTheirs);
  const keepMine = useCollabStore((s) => s.keepMine);
  const columns = useSheetStore((s) => s.sheet.columns);
  const rows = useSheetStore((s) => s.sheet.rows);

  /**
   * ⚠⚠ ALWAYS mounted, empty when there is nothing (0.6.6 accessibility walk). This returned `null`
   * and then a `role="status"` box holding its words — a live region that arrives with them, so a
   * refused change or a colleague's replaced value was shown and never HEARD, which for a notice whose
   * whole job is "you lost something" is the failure §13.3 designs out. ⚠ `aria-live`, not
   * `role="status"`: status is atomic, so "Copied." would have re-read the entire banner.
   */
  const empty = conflicts.length === 0 && refusals.length === 0 && commentRefusals.length === 0 && overwrites.length === 0;
  if (empty) return <div aria-live="polite" data-conflict-banner />;

  // ⚠ The COLUMN's name and the row's NUMBER — §1.4's rule, because a row id means
  // nothing to a person and the number is what the grid is showing them. A row this
  // client cannot see (invariant 6) has no number, and the banner says so rather
  // than inventing one.
  const label = (c: Conflict | OfflineOverwrite): string => {
    const column = columns.find((col) => col.id === (c.columnId as ColumnId));
    const at = rows.findIndex((r) => r.id === c.rowId);
    const where = at >= 0 ? `Row ${at + 1}` : "A row you cannot see";
    return `${where} · ${column?.name ?? "a hidden column"}`;
  };

  const q = filterQuery.trim().toLowerCase();
  const matchesFilter = (item: Conflict | OfflineOverwrite): boolean => {
    if (!q) return true;
    const haystack = `${whoWrote(item.by)} ${label(item)} ${show(item.mine)} ${show(item.theirs)}`.toLowerCase();
    return haystack.includes(q);
  };
  const filteredOverwrites = overwrites.filter(matchesFilter);
  const filteredConflicts = conflicts.filter(matchesFilter);
  const totalConflictCount = overwrites.length + conflicts.length;

  return (
    <div
      aria-live="polite"
      data-conflict-banner
      style={{
        flex: "0 0 auto",
        borderBottom: "1px solid var(--border)",
        background: "var(--bg-panel)",
        fontSize: 12,
      }}
    >
      {/*
        ⚠ **A REFUSED op is a lost edit, and it was reaching this client and dying
        here.** The transport surfaced refusals from the day it landed and nothing
        rendered them, so an edit the server threw away looked exactly like an edit
        that had synced. §13.3's rule — "silent loss is the failure mode to design
        out" — does not distinguish between losing a race and being refused.

        ⚠ Found by driving a REAL self-hosted server: every cell op came back
        `columns-undeclared`, because A5's gate needs a declaration no host makes
        yet. Row ops were unaffected, so structure synced while cells silently did
        not — the most confusing possible half-failure.
      */}
      {refusals.length + commentRefusals.length > 0 && <RefusedChanges />}
      {totalConflictCount > 1 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "5px 10px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <input
            type="search"
            data-conflict-filter
            aria-label={tr("Filter conflicts")}
            placeholder={tr("Filter conflicts…")}
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            style={{ minWidth: 160, fontSize: 11, padding: "2px 6px" }}
          />
          <span style={{ flex: "1 1 auto" }} />
          <button
            type="button"
            data-conflict-keep-all-mine
            disabled={filteredOverwrites.length + filteredConflicts.length === 0}
            onClick={() => {
              filteredOverwrites.forEach(keepMine);
              filteredConflicts.forEach(restore);
              handOnFocus();
            }}
          >
            {tr("Keep all mine")}
          </button>
          <button
            type="button"
            data-conflict-keep-all-theirs
            disabled={filteredOverwrites.length + filteredConflicts.length === 0}
            onClick={() => {
              filteredOverwrites.forEach(keepTheirs);
              filteredConflicts.forEach(dismiss);
              handOnFocus();
            }}
          >
            {tr("Keep all theirs")}
          </button>
        </div>
      )}
      {/*
        §15.4 — an offline change of this person's replaced a value a colleague wrote meanwhile. LWW
        decided it and the room holds theirs-replaced-by-mine; the notice is so the person KNOWS, with
        the one-click answer that undoes it ("Keep theirs" — a fresh edit, as Restore is) and the one
        that accepts it.
      */}
      {filteredOverwrites.map((o) => (
        <div
          key={`ow:${o.rowId}:${o.columnId}`}
          data-offline-overwrite
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "6px 10px",
            borderLeft: "3px solid var(--warning, #d08b00)",
          }}
        >
          <span style={{ color: "var(--text)" }}>
            <strong>{whoWrote(o.by)}</strong> changed {label(o)} while you were offline, and your change replaced it.
          </span>
          <span style={{ color: "var(--text-dim)" }}>
            Yours: <strong>{show(o.mine)}</strong> · Theirs: <strong>{show(o.theirs)}</strong>
          </span>
          <span style={{ flex: "1 1 auto" }} />
          <button
            type="button"
            onClick={() => {
              keepTheirs(o);
              handOnFocus();
            }}
          >
            {tr("Keep theirs")}
          </button>
          <button
            type="button"
            onClick={() => {
              keepMine(o);
              handOnFocus();
            }}
          >
            {tr("Keep mine")}
          </button>
        </div>
      ))}
      {filteredConflicts.map((c) => (
        <div
          key={`${c.rowId}:${c.columnId}`}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "6px 10px",
            borderLeft: "3px solid var(--warning, #d08b00)",
          }}
        >
          <span style={{ color: "var(--text)" }}>
            <strong>{whoWrote(c.by)}</strong> overwrote your edit in {label(c)}.
          </span>
          <span style={{ color: "var(--text-dim)" }}>
            Yours: <strong>{show(c.mine)}</strong> · Theirs: <strong>{show(c.theirs)}</strong>
          </span>
          <span style={{ flex: "1 1 auto" }} />
          <button
            type="button"
            onClick={() => {
              restore(c);
              handOnFocus();
            }}
          >
            Restore mine
          </button>
          <button
            type="button"
            onClick={() => {
              dismiss(c);
              handOnFocus();
            }}
          >
            {tr("Keep theirs")}
          </button>
        </div>
      ))}
    </div>
  );
}
