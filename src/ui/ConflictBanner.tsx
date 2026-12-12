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

import { useCollabStore } from "../state/collabStore";
import { useSheetStore } from "../store/sheetStore";
import type { Conflict } from "../sync/client";
import type { ColumnId } from "../model";

/** What to call a value in a sentence. Empty and null are not the same to a reader. */
function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "(empty)";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

/**
 * What a refusal MEANS, in words a person can act on.
 *
 * ⚠ The server sends a discriminator, never prose — it does not know the column's
 * name (A15), so the wording is Sequence's to produce. `wire.ts` says the same.
 */
function refusalText(reason: string): string {
  switch (reason) {
    case "columns-undeclared":
      return "the server has not been told which columns this sheet computes, so it is refusing every cell edit";
    case "readonly-column":
      return "you may see that column but not write it";
    case "row":
    case "column":
      return "it names a row or column you may not see";
    case "role":
      return "your role on this schedule is read-only";
    case "derived":
      return "that column is computed by the engine and never travels";
    default:
      return `the server refused it (${reason})`;
  }
}

export function ConflictBanner() {
  const conflicts = useCollabStore((s) => s.conflicts);
  const refusals = useCollabStore((s) => s.refusals);
  const restore = useCollabStore((s) => s.restore);
  const dismiss = useCollabStore((s) => s.dismiss);
  const columns = useSheetStore((s) => s.sheet.columns);
  const rows = useSheetStore((s) => s.sheet.rows);

  if (conflicts.length === 0 && refusals.length === 0) return null;

  // ⚠ The COLUMN's name and the row's NUMBER — §1.4's rule, because a row id means
  // nothing to a person and the number is what the grid is showing them. A row this
  // client cannot see (invariant 6) has no number, and the banner says so rather
  // than inventing one.
  const label = (c: Conflict): string => {
    const column = columns.find((col) => col.id === (c.columnId as ColumnId));
    const at = rows.findIndex((r) => r.id === c.rowId);
    const where = at >= 0 ? `Row ${at + 1}` : "A row you cannot see";
    return `${where} · ${column?.name ?? "a hidden column"}`;
  };

  return (
    <div
      role="status"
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
      {refusals.length > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "6px 10px",
            borderLeft: "3px solid var(--danger, #d24b4b)",
          }}
        >
          <span style={{ color: "var(--text)" }}>
            The server refused {refusals.length} of your {refusals.length === 1 ? "edit" : "edits"} —{" "}
            {refusalText(refusals[refusals.length - 1]!.reason)}.
          </span>
          <span style={{ color: "var(--text-dim)" }}>
            They are still on your screen and have NOT reached anyone else.
          </span>
        </div>
      )}
      {conflicts.map((c) => (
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
            <strong>{c.by}</strong> overwrote your edit in {label(c)}.
          </span>
          <span style={{ color: "var(--text-dim)" }}>
            Yours: <strong>{show(c.mine)}</strong> · Theirs: <strong>{show(c.theirs)}</strong>
          </span>
          <span style={{ flex: "1 1 auto" }} />
          <button type="button" onClick={() => restore(c)}>
            Restore mine
          </button>
          <button type="button" onClick={() => dismiss(c)}>
            Keep theirs
          </button>
        </div>
      ))}
    </div>
  );
}
