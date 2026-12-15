/**
 * §13.4's activity log, prepared for the screen — the pure half.
 *
 * > §13.4: *"**Sheet history** — structural changes: columns added or retyped,
 * > rules changed, baselines taken, calendars edited, permissions changed"* and
 * > *"The activity log is filterable and exportable, which is what an audit or a
 * > claim actually needs."*
 *
 * ## ⚠⚠ `structure` entries were RECORDED and unreadable
 *
 * Three places emit them — `model/history.ts` for sheet diffs,
 * `model/permissionsHistory.ts` for §14's changes, and `commentsStore` — and
 * **nothing rendered a single one.** A `structure` entry deliberately carries no
 * `rowId` (it is about the sheet, not a row), and the only surface was
 * `RowDetailPanel`'s `RowActivity`, which filters by `rowId`. So every
 * structural change in the product went into the log and could be read by an
 * agent through `history.export` and by nobody through the screen.
 *
 * ⚠ That is the same no-surface shape the engine sweep keeps finding, arriving
 * through a FILTER rather than a missing importer — `entriesForRow` is correct,
 * and correctness at the row level is exactly what hid the sheet level.
 *
 * ⚠ Filtering and CSV live in `model/historyExport.ts` (`filterHistory`,
 * `toCsv`) and are reused rather than reimplemented — the panel and
 * `history.export` must not come to disagree about what a filter means.
 */

import type { HistoryEntry, HistoryKind } from "../../model/history";

/** §13.4's four kinds, in the order the panel offers them. */
export const KIND_FILTERS = ["all", "cell", "row", "rowDelete", "structure"] as const;
export type KindFilter = (typeof KIND_FILTERS)[number];

export const KIND_LABELS: Record<KindFilter, string> = {
  all: "Everything",
  cell: "Cell changes",
  row: "Rows added",
  rowDelete: "Rows deleted",
  structure: "Sheet and permissions",
};

/** Newest first — an audit is read from the top. */
export function newestFirst(entries: HistoryEntry[]): HistoryEntry[] {
  return [...entries].sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
}

export function byKind(entries: HistoryEntry[], kind: KindFilter): HistoryEntry[] {
  return kind === "all" ? entries : entries.filter((e) => e.kind === kind);
}

/**
 * Every person named in the log, for the author picker.
 *
 * ⚠ `null` — nobody identified — is deliberately NOT offered as a person.
 * `history.ts` is explicit that it "is not 'unknown user'; it is a change made
 * on this machine by whoever was at it", and putting it in a list of people
 * would invent one.
 *
 * ⚠⚠ **The author as held, which is what `filterHistory` matches on.** The room
 * records `identity#session`, and a picker offering that would list one person once
 * per session — so the session is dropped where the room's record is ADOPTED
 * (`historyStore.setRemote`, `personOfRoomAuthor`) and both logs hold a person. It
 * is not cut again here: the local log's authors are identities, and an identity
 * "ann#site2" cut at its `#` is somebody else. One reading of "a person", shared
 * with the export.
 */
export function authorsIn(entries: HistoryEntry[]): string[] {
  return [...new Set(entries.map((e) => e.author).filter((a): a is string => !!a))].sort();
}

/** Matches `filterHistory`'s rule, so the list and the export agree. */
export function matchesAuthor(entry: HistoryEntry, author: string): boolean {
  return entry.author === author;
}

/** How many of each kind are present, so a filter can say what it would show. */
export function countsByKind(entries: HistoryEntry[]): Record<HistoryKind, number> {
  const out: Record<HistoryKind, number> = { cell: 0, row: 0, rowDelete: 0, structure: 0 };
  for (const e of entries) out[e.kind] += 1;
  return out;
}

export interface EntryNames {
  /** §1.4's row NUMBER, or `null` when the row is gone. */
  rowNumber: (rowId: string) => number | null;
  columnName: (columnId: string) => string;
}

const show = (v: unknown): string =>
  v === null || v === undefined || v === "" ? "—" : String(v);

/**
 * One line describing an entry.
 *
 * ⚠ A deleted row keeps its ID rather than borrowing a NUMBER. `history.export`
 * makes the same choice and says why: "a deleted row has no number, and
 * inventing one points an auditor at whatever sits there now."
 */
export function describeEntry(entry: HistoryEntry, names: EntryNames): string {
  const where = (rowId: string | undefined) => {
    if (!rowId) return "";
    const n = names.rowNumber(rowId);
    return n === null ? `row ${rowId} (deleted)` : `row ${n}`;
  };

  switch (entry.kind) {
    case "cell":
      return `${names.columnName(entry.columnId ?? "")} on ${where(entry.rowId)}: ${show(
        entry.before,
      )} → ${show(entry.after)}`;
    case "row":
      return `Added ${where(entry.rowId)}`;
    case "rowDelete":
      return `Deleted ${where(entry.rowId)}`;
    case "structure":
      /**
       * ⚠ The recorded prose, verbatim. `history.ts` chose prose for structural
       * changes deliberately — "a list of things that happened to the sheet,
       * read by a person" — so re-deriving a label here would be a second, worse
       * account of an event this file cannot see the detail of.
       */
      return entry.summary ?? "A structural change";
  }
}

/** "nobody identified" rather than a name, per `history.ts`. */
export function describeAuthor(entry: HistoryEntry): string {
  return entry.author ?? "on this machine";
}

/**
 * §19's *"Audit export — the full activity log over a date range (§13.4)"*, as
 * the two boxes a person types into.
 *
 * ⚠⚠ **The `to` bound is END of day, and this is the whole reason it is here
 * rather than inline.** `filterHistory` compares epoch ms inclusively, so a `to`
 * of "2026-03-05" parsed as midnight excludes everything that happened ON the
 * 5th — the entire day the auditor asked for, silently, leaving a plausible
 * shorter list. A date range in an audit export is exactly where an off-by-one
 * is least likely to be noticed and most likely to matter.
 *
 * ⚠ Parsed as UTC (`Date.parse` on a bare `YYYY-MM-DD`), matching the ISO
 * timestamps the CSV writes. Local-midnight parsing would shift the window by
 * the reader's offset, so two people exporting "the same range" would get
 * different files.
 */
export type RangeParse =
  | { ok: true; from?: number; to?: number }
  | { ok: false; reason: string };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/**
 * Midnight UTC on `day`, or `null` if that day does not exist.
 *
 * ⚠⚠ **`Date.parse` SILENTLY ROLLS OVER.** `Date.parse("2026-02-31T00:00:00Z")`
 * is not `NaN` — it is **3 March**. So an auditor typing an impossible date gets
 * a window starting three days after the one they asked for, with nothing said.
 * Only `2026-13-01` (an impossible MONTH) comes back `NaN`, which is why a plain
 * `Number.isNaN` guard is not enough. The parsed value is round-tripped back to
 * `YYYY-MM-DD` and compared to what was typed.
 */
function midnightUtc(day: string): number | null {
  const t = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === day ? t : null;
}

export function parseDateRange(fromText: string, toText: string): RangeParse {
  const f = fromText.trim();
  const t = toText.trim();

  if (f !== "" && !ISO_DAY.test(f)) return { ok: false, reason: "From must be YYYY-MM-DD." };
  if (t !== "" && !ISO_DAY.test(t)) return { ok: false, reason: "To must be YYYY-MM-DD." };

  const fromMs = f === "" ? undefined : midnightUtc(f);
  const toMidnight = t === "" ? undefined : midnightUtc(t);

  if (fromMs === null) return { ok: false, reason: "From is not a real date." };
  if (toMidnight === null) return { ok: false, reason: "To is not a real date." };

  const from = fromMs;
  // ⚠ The last millisecond of the named day, not its midnight.
  const to = toMidnight === undefined ? undefined : toMidnight + DAY_MS - 1;
  if (from !== undefined && to !== undefined && to < from) {
    return { ok: false, reason: "The range ends before it starts." };
  }

  return { ok: true, ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) };
}

/**
 * §13.4's retention window, said to the person reading the log.
 *
 * ⚠⚠ **Two reasons for dropping, two sentences, never one number.** An entry older
 * than the window went because the window said so; one the ceiling dropped was
 * still INSIDE the window. Folding them into "N dropped" — which is what the panel
 * said before the window existed — would make a broken promise read like a kept
 * one.
 *
 * ⚠ It says the saved file still has them, because it does: the window governs
 * what this app holds, and a person who set 30 days to REMOVE records must not be
 * left believing they had.
 *
 * ⚠ `formatDate` is an argument so the words are testable without a locale.
 */
export function retentionLines(
  r: { days: number; cutoff: number | null; droppedByAge: number; droppedByCap: number; ceiling: number },
  formatDate: (ms: number) => string,
): string[] {
  const entries = (n: number) => `${n} entr${n === 1 ? "y" : "ies"}`;
  const out: string[] = [];
  if (r.days > 0 && r.cutoff !== null) {
    out.push(
      `Kept for ${r.days} day${r.days === 1 ? "" : "s"}: changes before ${formatDate(r.cutoff)} are not held here, though the saved file keeps them.`,
    );
    if (r.droppedByAge > 0) out.push(`${entries(r.droppedByAge)} older than that dropped.`);
    if (r.droppedByCap > 0) {
      out.push(
        `⚠ ${entries(r.droppedByCap)} still inside that window dropped, because the log reached its ${r.ceiling}-entry limit.`,
      );
    }
  } else {
    out.push(`No time limit: the newest ${r.ceiling} changes are kept, however old.`);
    if (r.droppedByCap > 0) out.push(`⚠ ${entries(r.droppedByCap)} older dropped to stay within it.`);
    // ⚠ A window that was set and then removed dropped these BY AGE, and that is
    // still true after the window is gone — the count must not vanish with it.
    if (r.droppedByAge > 0) out.push(`${entries(r.droppedByAge)} dropped earlier by a retention window.`);
  }
  return out;
}

/** Applies a parsed range to entries, on `filterHistory`'s inclusive rule. */
export function inRange(entry: HistoryEntry, range: { from?: number; to?: number }): boolean {
  if (range.from !== undefined && entry.at < range.from) return false;
  if (range.to !== undefined && entry.at > range.to) return false;
  return true;
}
