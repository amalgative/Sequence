/**
 * §15.4's words — what a change waiting for the room IS, why one was refused, and what state the
 * connection is in, said the same way in the status bar, the banner and the conductor's answers.
 *
 * ⚠ **One place for the words, because three surfaces say them.** The status bar, `ConflictBanner`
 * and `collab.pendingChanges` each describe the same queue; three phrasings of "not yet sent" is how a
 * person ends up unsure whether two counts are the same count.
 *
 * ⚠ **The server never sends prose** (`protocol.ts`): a refusal is a discriminator, because the room
 * does not know a column's NAME (A15). The sentence is Sequence's to produce, here.
 */

import type { Sheet } from "../model";
import { rowLabel } from "../model/rowLabel";
import type { SheetOp } from "../model/wire";
import type { CommentOp } from "../model/commentWire";
import { scenarioThreadOf } from "../model/scenarioShare";
import type { ConnectionState } from "../sync/transport";
import { identityOf } from "../sync/client";

/** What to call a value in a sentence. Empty and null are not the same to a reader. */
export function showValue(value: unknown): string {
  if (value == null || value === "") return "(empty)";
  if (Array.isArray(value)) return value.map((v) => String(v)).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** An author id as a person reads it — `identity#session` loses the session part. */
export function whoWrote(author: string): string {
  return identityOf(author);
}

/**
 * "Row 4 “Pour slab”" — the number the grid shows and the name `model/rowLabel` decides — or a plain
 * statement that the row is not in this schedule now.
 */
export function rowPlace(sheet: Sheet, rowId: string | null | undefined): string {
  if (!rowId) return "the schedule";
  const at = rowAt(sheet.rows, rowId);
  if (at < 0) return "a row no longer in this schedule";
  // ⚠ `rowLabel` decides the name, given the very row `rowAt` found (the first with this id, as
  // searching the whole list would).
  const name = rowLabel([sheet.rows[at]!], sheet.columns, rowId);
  return name !== rowId ? `Row ${at + 1} “${name}”` : `Row ${at + 1}`;
}

/**
 * Where a row is — the FIRST with this id, as `findIndex` answers — from an index kept per rows list
 * (0.6.6 performance pass). Each change written offline is described as it is queued, and a
 * 1,000-cell paste searched a 6,700-row list twice for each of its thousand cells. One commit's
 * changes all describe the same list, so it is indexed once; a new list (any edit) is indexed afresh.
 */
const rowIndexes = new WeakMap<readonly Sheet["rows"][number][], Map<string, number>>();
function rowAt(rows: Sheet["rows"], rowId: string): number {
  let index = rowIndexes.get(rows);
  if (!index) {
    index = new Map();
    for (let i = 0; i < rows.length; i++) if (!index.has(rows[i]!.id)) index.set(rows[i]!.id, i);
    rowIndexes.set(rows, index);
  }
  return index.get(rowId) ?? -1;
}

function columnName(sheet: Sheet, columnId: string): string {
  const c = sheet.columns.find((x) => x.id === columnId);
  return c ? `“${c.name}”` : "a column no longer in this schedule";
}

/**
 * The change in words — WHERE it is, not its value (the value is said beside it, and a refused
 * change needs it shown in full so it can be copied back).
 */
export function describeChange(sheet: Sheet, op: SheetOp | CommentOp): string {
  switch (op.kind) {
    case "cell":
      return `${rowPlace(sheet, op.rowId)} · ${columnName(sheet, op.columnId)}`;
    case "row":
      return rowAt(sheet.rows, op.rowId) >= 0 ? `${rowPlace(sheet, op.rowId)} — placed` : "A new row";
    case "rowDelete":
      return "A deleted row";
    case "column": {
      const named = op.value && typeof op.value.name === "string" ? `“${op.value.name}”` : columnName(sheet, op.columnId);
      return op.value === null ? `Column ${named} — deleted` : `Column ${named}`;
    }
    case "resourceCalendar":
      return "A person's working calendar";
    case "recurrence":
      return `How ${rowPlace(sheet, op.rowId)} repeats`;
    case "scenario": {
      // A shared scenario's part (wire 1.4.0) — named by the scenario, never by its part number.
      const named = sheet.scenarios.find((s) => s.id === op.scenarioId)?.name;
      const what = named ? `Scenario “${named}”` : "A shared scenario";
      if (op.part !== 0) return `${what} — its tasks`;
      return op.value === null ? `${what} — stop sharing` : `${what} — shared with the room`;
    }
    case "post": {
      const thread = scenarioThreadOf(op.rowId);
      if (thread) {
        const named = sheet.scenarios.find((s) => s.id === thread.scenarioId)?.name;
        return `A comment on ${named ? `scenario “${named}”` : "a shared scenario"}`;
      }
      return `A comment on ${rowPlace(sheet, op.rowId)}`;
    }
    default:
      return "A change to a comment";
  }
}

/** The value a change carries, when it has one worth showing — a cell's value, a comment's text. */
export function changeValue(op: SheetOp | CommentOp): string | null {
  if (op.kind === "cell") return showValue(op.value);
  if (op.kind === "post" || op.kind === "edit") {
    const body = (op as { body?: unknown }).body;
    return typeof body === "string" ? body : null;
  }
  return null;
}

/** One change as a line a person can read — and copy back in. */
export function changeLine(label: string, op: SheetOp | CommentOp): string {
  const value = changeValue(op);
  return value === null ? label : `${label}: ${value}`;
}

/**
 * Why the room refused a change, in words a person can act on.
 *
 * ⚠ `server:<code>` is not the room's refusal of the CHANGE — it is a frame the server refused whole
 * on every attempt (`transport.ts`), and the server's own message is the most honest thing to show.
 */
export function refusalWords(reason: string, detail?: string): string {
  if (reason.startsWith("server:")) {
    return `the server returned an error each time it was sent${detail ? ` (${detail})` : ""}, so it may not have reached anyone`;
  }
  switch (reason) {
    case "column-deleted":
      return "that column was deleted by a colleague, so the value has nowhere to go";
    case "row-deleted":
      return "a colleague deleted that row while you were offline, so the change went with it";
    case "columns-undeclared":
      return "the server has not been told which columns this schedule calculates, so it is refusing every cell edit";
    case "readonly-column":
      return "you may see that column but not change it";
    case "row":
      return "it names a row you may not change — it may have been deleted, or your access changed";
    case "column":
      return "it names a column you may not change — your access may have changed";
    case "role":
      return "your role on this schedule does not allow that change";
    case "derived":
    case "derived-column":
      return "that column is calculated by the schedule and never travels";
    case "not-author":
      return "only the person who wrote that comment may change it";
    case "unknown-comment":
      return "that comment no longer exists";
    case "not-sharer":
      // ⚠ Almost always two copies of one schedule (0.6.6): scenario ids travel in the file, so a
      // colleague working from a copy holds the same scenario under the same id, and shared it first.
      return "a colleague already shares a scenario with the same id — two copies of one schedule carry the same scenario ids, and the room keeps the first one shared — so yours is not shared; Share as a copy shares it under a new id";
    case "too-large":
      return "it is larger than the server accepts in one change";
    default:
      return `the server refused it (${reason})`;
  }
}

/**
 * This file's own scenarios whose share the room refused `not-sharer` (0.6.6) — a colleague already
 * shares one with the same id — once each, in the order refused: what the refused-changes notice
 * offers Share as a copy for. A scenario this file no longer has is left out: there is nothing to copy.
 */
export function sameIdShareRefusals(refusals: readonly { op: SheetOp | CommentOp; reason: string }[], own: readonly { id: string; name: string }[]): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const r of refusals) {
    const op = r.op;
    if (r.reason !== "not-sharer" || op.kind !== "scenario") continue;
    const s = own.find((x) => x.id === op.scenarioId);
    if (s && !out.some((x) => x.id === s.id)) out.push({ id: s.id, name: s.name });
  }
  return out;
}

/**
 * What the Scenarios panel's status line says NOW about a share it reported as done (0.6.6), or
 * `null` while the scenario is still shared and "is shared with the room" still holds.
 *
 * ⚠ Share answers at once and the room answers later: a `not-sharer` (or `role`) refusal arrives
 * after the line already says “Recovery” is shared, takes the scenario out of `scenarioShares`
 * (`bridge.shareRefused`) — and left the line claiming the opposite of the badge beside it until the
 * next action. Said with the refused-changes notice's own words (`refusalWords`), from the LAST
 * refusal of that scenario's share: an older one, kept until dismissed, is not why it stopped now —
 * and while it is still shared none of them applies.
 */
export function shareSaidNow(
  shared: { scenarioId: string; name: string },
  shares: Readonly<Record<string, number>>,
  refusals: readonly { op: SheetOp | CommentOp; reason: string; detail?: string }[],
): { text: string; error: boolean } | null {
  if (shared.scenarioId in shares) return null;
  let last: { reason: string; detail?: string } | null = null;
  for (const r of refusals) {
    const op = r.op;
    if (op.kind === "scenario" && op.scenarioId === shared.scenarioId && op.part === 0 && op.value !== null) last = r;
  }
  if (last) {
    return { text: `“${shared.name}” is not shared with the room — the server refused it: ${refusalWords(last.reason, last.detail)}.`, error: true };
  }
  return { text: `“${shared.name}” is no longer shared with the room.`, error: false };
}

/** Why the server refused the CONNECTION, in plain words. */
export function connectionRefusalWords(code: string, message: string): string {
  switch (code) {
    case "unauthorized":
      return "the server no longer accepts your join code or identity for this room";
    case "schema_mismatch":
      return "this version of Sequence and the server do not speak the same version";
    case "room_full":
      return "the room is full";
    default:
      return message || code;
  }
}

/**
 * Should closing the window mention changes not yet sent? (§15.4)
 *
 * ⚠ Not on a live connection with a change merely in flight — that is milliseconds, and asking
 * would teach people to dismiss the question. Waiting changes are already on disk either way, so
 * this is a WORD, not a guard against loss: "N changes will be sent next time".
 */
export function closeShouldMentionUnsent(s: { status: ConnectionState; pendingCount: number; sending: boolean }): boolean {
  return s.pendingCount > 0 && (s.status !== "live" || s.sending);
}

/** The sync state, as the status bar says it. `null` when there is nothing to say. */
export function syncStatusWords(s: {
  status: ConnectionState;
  pendingCount: number;
  sending: boolean;
  allSent: boolean;
  connectionError: { code: string; message: string } | null;
}): { text: string; tone: "warn" | "busy" | "ok" | "quiet" } | null {
  const n = s.pendingCount;
  const changes = `${n} ${n === 1 ? "change" : "changes"} not yet sent`;
  if (s.status === "refused") {
    const why = s.connectionError ? connectionRefusalWords(s.connectionError.code, s.connectionError.message) : "the server refused the connection";
    return { text: n > 0 ? `Not connected — ${why}. ${changes}` : `Not connected — ${why}`, tone: "warn" };
  }
  if (s.status === "offline") {
    return { text: n > 0 ? `Offline — ${changes}` : "Offline — reconnecting", tone: "warn" };
  }
  if (s.status === "connecting") {
    return n > 0 ? { text: `Offline — ${changes}`, tone: "warn" } : { text: "Connecting…", tone: "busy" };
  }
  if (s.status === "idle") {
    return n > 0 ? { text: `${changes} — they will be sent when you connect to this room again`, tone: "warn" } : null;
  }
  if (s.sending && n > 0) return { text: `Sending… ${n} to go`, tone: "busy" };
  if (s.allSent) return { text: "All changes sent", tone: "ok" };
  return null;
}
