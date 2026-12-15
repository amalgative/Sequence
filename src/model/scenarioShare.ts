/**
 * Sharing a scenario with the room — §4.10's "scenarios can be shared and commented on" (0.6.6,
 * wire 1.4.0). What a shared scenario looks like on the wire, how it is cut to fit, and how a
 * colleague puts it back together.
 *
 * ## ⚠⚠ Why a scenario travels in PARTS
 *
 * A scenario is a copy of the programme's rows, so a real one is megabytes: two thousand tasks with
 * their cells, notes and links. The room refuses a socket frame over 512 KiB (`maxPayload`, the
 * Server's `DEFAULT_LIMITS.maxMessageBytes`) — and refuses it by CLOSING the connection, not with an
 * error frame. A whole scenario in one op would therefore never arrive, and because a closed socket
 * puts its unconfirmed changes back on the queue (`transport.ts`), the reconnect would send it again
 * and be closed again, for ever, with every other change waiting behind it.
 *
 * So a shared scenario is a HEADER (part 0) and ROW PARTS (1…n), each its own `scenario` op and its
 * own last-writer-wins entity `(sheetId, "scenario", scenarioId:part)`, each well under the limit
 * (`SCENARIO_OP_MAX_BYTES`). The header lists every row part's `rev` — a hash of that part's rows —
 * and a colleague shows a version only when it holds the header and every part the header names, at
 * the rev it names (`assembleSharedScenario`). Until then they keep showing the last complete one.
 *
 * ⚠ **Cut where the ROW IDS say, not where the bytes run out**, so an edit re-sends one part rather
 * than all of them: a row starts a new part when its id's hash falls on the stride
 * (`partStride`), which depends on the row and not on what came before it. Inserting a task, or typing
 * in one, changes the part that holds it and nothing after it. A part that would still grow past the
 * limit is split there too.
 *
 * ⚠ **Refused, and said, only when ONE row or the header alone is over the limit** — a single task
 * carrying hundreds of kilobytes of notes. Nothing can cut a row in half and keep it a row.
 *
 * ## ⚠ Nothing here is in the file
 *
 * Whether a scenario is shared, and every colleague's shared scenario, is the ROOM's — held for the
 * session (`store/sheetStore.ts`'s `scenarioShares` and `sharedScenarios`) and never written into an
 * `.ammg`. No file-schema change: the scenario itself is the same `Scenario` it always was.
 */

import { z } from "zod";
import { ScenarioSchema, type Scenario } from "./scenario";

/**
 * The most a single `scenario` op may weigh, serialised, in UTF-8 bytes.
 *
 * ⚠ HALF the room's 512 KiB frame limit, deliberately: the frame wraps the op, a self-hosted server
 * may be configured lower, and a part that only just fits today would close the connection the day a
 * field is added. A part aims at a quarter of this (`TARGET_PART_BYTES`) and is split at this.
 */
export const SCENARIO_OP_MAX_BYTES = 256 * 1024;
/** What a row part aims at — so a typical part is a few hundred tasks and an edit re-sends one. */
const TARGET_PART_BYTES = 64 * 1024;
/** Room in an op for its own fields beside the value (kind, ids, part, stamp). */
const OP_OVERHEAD_BYTES = 512;
/** The header's own version. A header this build cannot read is shown as unreadable, not guessed at. */
export const SHARED_SCENARIO_VERSION = 1;

/** UTF-8 length of a string, without allocating the bytes. */
export function utf8Bytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** Two 32-bit FNV-1a halves — `outbox.ts`'s hash — as 16 hex digits. Not cryptographic; a change detector. */
export function contentHash(text: string): string {
  const fnv = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return `${fnv(0x811c9dc5)}${fnv(0x2f3a9b17)}`;
}

/** A 32-bit FNV-1a of a row id — where `partStride` cuts. */
function idHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Rows per part on average — a power of two, so it moves only when the average row size doubles or
 * halves, and an ordinary edit never changes where every part is cut.
 */
export function partStride(rowCount: number, rowBytes: number): number {
  if (rowCount === 0) return 1;
  const average = Math.max(1, rowBytes / rowCount);
  const want = Math.max(1, Math.floor(TARGET_PART_BYTES / average));
  let stride = 1;
  while (stride * 2 <= want && stride < 1 << 16) stride *= 2;
  return stride;
}

type ScenarioRow = Scenario["rows"][number];

/** The header — part 0 — as it travels. Everything but the rows, plus who shared it and the parts list. */
export interface SharedScenarioHeader {
  v: number;
  name: string;
  note: string;
  createdAt: string;
  createdBy: string;
  /** The IDENTITY of the person who shared it — what the room checks a later write against. */
  sharedBy: string;
  /** Their name as they declared it, for the badge. ⚠ Declared, not verified — `model/comment.ts`'s caveat. */
  sharedByName: string;
  /** When it was first shared, epoch ms. */
  sharedAt: number;
  columns: Scenario["columns"];
  schedule: Scenario["schedule"];
  recurrences: Scenario["recurrences"];
  /** One `rev` per row part, in order: part `i + 1` must carry `parts[i]`. */
  parts: string[];
}

/** A row part — parts 1…n. */
export interface SharedScenarioPart {
  rev: string;
  rows: ScenarioRow[];
}

const HeaderSchema = z
  .object({
    v: z.number().int(),
    name: z.string().min(1),
    note: z.string().default(""),
    createdAt: z.string(),
    createdBy: z.string().default(""),
    sharedBy: z.string().min(1),
    sharedByName: z.string().default(""),
    sharedAt: z.number().nonnegative(),
    columns: z.array(z.unknown()),
    schedule: z.record(z.unknown()),
    recurrences: z.record(z.unknown()).default({}),
    parts: z.array(z.string().min(1)),
  })
  // ⚠ Not `.strict()`: a later build may add a header field, and refusing the whole scenario over a
  // key this one does not read would hide a colleague's work for a change that did not concern it.
  .passthrough();

const PartSchema = z.object({ rev: z.string().min(1), rows: z.array(z.unknown()) }).passthrough();

/** Who is sharing, and since when — supplied by the caller; the model reads no clock and no identity. */
export interface ShareMeta {
  sharedBy: string;
  sharedByName: string;
  sharedAt: number;
}

export type EncodedScenario =
  | { ok: true; header: SharedScenarioHeader; headerRev: string; parts: SharedScenarioPart[] }
  | { ok: false; reason: string };

/**
 * ⚠⚠ **An edit re-encodes the whole scenario, so what a row costs is remembered against the row**
 * (0.6.6 performance pass). While a scenario is shared every change to it is encoded again, and that
 * serialised, measured and hashed every row of a programme-sized copy each time — for an edit to one
 * task. Rows are never changed in place (an edit makes a new row object), so a row object's text,
 * size and id hash are fixed for its life, and a part whose row objects are exactly the ones a part
 * had last time has that part's `rev` — the hash of the same text. The output is the same object for
 * object; only work already done is skipped.
 */
interface MeasuredRow {
  text: string;
  bytes: number;
  idHash: number;
}
const measuredRows = new WeakMap<object, MeasuredRow>();
/** What the encoder actually did — rows serialised, parts hashed. Read by the performance guard
 * (`scenarioShareReuse.test.ts`) to count work; nothing in the app reads it. */
export const encodeWork = { rowsSerialised: 0, partsHashed: 0 };
function measure(row: ScenarioRow): MeasuredRow {
  let m = measuredRows.get(row);
  if (!m) {
    const text = JSON.stringify(row);
    encodeWork.rowsSerialised++;
    m = { text, bytes: utf8Bytes(text), idHash: idHash(String(row.id)) };
    measuredRows.set(row, m);
  }
  return m;
}

/** The last `rev` worked out for a part beginning with this row, and the row objects it held. */
const partRevs = new WeakMap<object, { rows: readonly ScenarioRow[]; rev: string }>();
function partRev(rows: readonly ScenarioRow[], text: () => string): string {
  const first = rows[0];
  const hit = first ? partRevs.get(first) : undefined;
  if (hit && hit.rows.length === rows.length && hit.rows.every((r, i) => r === rows[i])) return hit.rev;
  const rev = contentHash(text());
  encodeWork.partsHashed++;
  if (first) partRevs.set(first, { rows, rev });
  return rev;
}

/**
 * Cut a scenario into the ops it travels as — `parts` are parts 1…n, `header` is part 0.
 *
 * ⚠ `headerRev` is the header's own hash, so the sender can tell whether the header changed without
 * keeping a copy of it.
 */
export function encodeSharedScenario(scenario: Scenario, meta: ShareMeta): EncodedScenario {
  const measured = scenario.rows.map(measure);
  const rowTexts = measured.map((m) => m.text);
  const rowBytes = measured.map((m) => m.bytes);
  const limit = SCENARIO_OP_MAX_BYTES - OP_OVERHEAD_BYTES;
  const tooBig = rowBytes.findIndex((b) => b > limit);
  if (tooBig >= 0) {
    return {
      ok: false,
      reason: `Task ${tooBig + 1} of “${scenario.name}” holds ${Math.ceil(rowBytes[tooBig]! / 1024)} KB on its own — more than one change to the room may carry (${SCENARIO_OP_MAX_BYTES / 1024} KB). Shorten its notes or long text, then share again.`,
    };
  }
  const stride = partStride(rowTexts.length, rowBytes.reduce((a, b) => a + b, 0));
  const groups: number[][] = [];
  let current: number[] = [];
  let bytes = 0;
  for (let i = 0; i < rowTexts.length; i++) {
    const cutHere = current.length > 0 && (measured[i]!.idHash % stride === 0 || bytes + rowBytes[i]! + 1 > limit);
    if (cutHere) {
      groups.push(current);
      current = [];
      bytes = 0;
    }
    current.push(i);
    bytes += rowBytes[i]! + 1;
  }
  if (current.length > 0) groups.push(current);

  const parts: SharedScenarioPart[] = groups.map((g) => {
    const rows = g.map((i) => scenario.rows[i]!);
    return { rev: partRev(rows, () => `[${g.map((i) => rowTexts[i]).join(",")}]`), rows };
  });
  const header: SharedScenarioHeader = {
    v: SHARED_SCENARIO_VERSION,
    name: scenario.name,
    note: scenario.note,
    createdAt: scenario.createdAt,
    createdBy: scenario.createdBy,
    sharedBy: meta.sharedBy,
    sharedByName: meta.sharedByName,
    sharedAt: meta.sharedAt,
    columns: scenario.columns,
    schedule: scenario.schedule,
    recurrences: scenario.recurrences ?? {},
    parts: parts.map((p) => p.rev),
  };
  const headerText = JSON.stringify(header);
  if (utf8Bytes(headerText) > limit) {
    return {
      ok: false,
      reason: `“${scenario.name}”'s columns and settings come to ${Math.ceil(utf8Bytes(headerText) / 1024)} KB — more than one change to the room may carry (${SCENARIO_OP_MAX_BYTES / 1024} KB), so it cannot be shared.`,
    };
  }
  return { ok: true, header, headerRev: contentHash(headerText), parts };
}

/** The header's own hash, for a header that arrived from the room — `encodeSharedScenario`'s `headerRev`. */
export function headerRevOf(header: Record<string, unknown>): string {
  return contentHash(JSON.stringify(header));
}

/** A colleague's shared scenario, put back together. */
export interface SharedScenario {
  scenario: Scenario;
  sharedBy: string;
  sharedByName: string;
  sharedAt: number;
}

export type Assembled =
  | { state: "complete"; shared: SharedScenario; header: SharedScenarioHeader }
  | { state: "incomplete" }
  | { state: "unreadable"; reason: string };

/**
 * Put a shared scenario back together from the parts the room holds — or say why not yet.
 *
 * ⚠⚠ **Incomplete is not unreadable.** Parts arrive one op at a time, and while a colleague's edit is
 * on its way the header may name a part this client has not received. That is a version still
 * arriving, and the caller keeps showing the last complete one; only a header or a part that will
 * never parse is reported.
 */
export function assembleSharedScenario(
  scenarioId: string,
  header: Record<string, unknown> | null | undefined,
  parts: ReadonlyMap<number, Record<string, unknown> | null>,
): Assembled {
  if (!header) return { state: "incomplete" };
  const h = HeaderSchema.safeParse(header);
  if (!h.success) return { state: "unreadable", reason: "its header is not one this build can read" };
  if (h.data.v > SHARED_SCENARIO_VERSION) {
    return { state: "unreadable", reason: "it was shared by a newer build of Sequence" };
  }
  const rows: unknown[] = [];
  for (let i = 0; i < h.data.parts.length; i++) {
    const raw = parts.get(i + 1);
    if (!raw) return { state: "incomplete" };
    const p = PartSchema.safeParse(raw);
    if (!p.success) return { state: "unreadable", reason: `part ${i + 1} is not one this build can read` };
    // ⚠ A part from another version of the scenario: the colleague's newer one is still arriving.
    if (p.data.rev !== h.data.parts[i]) return { state: "incomplete" };
    rows.push(...p.data.rows);
  }
  const parsed = ScenarioSchema.safeParse({
    id: scenarioId,
    name: h.data.name,
    createdAt: h.data.createdAt,
    createdBy: h.data.createdBy,
    note: h.data.note,
    columns: h.data.columns,
    rows,
    schedule: h.data.schedule,
    recurrences: h.data.recurrences,
  });
  if (!parsed.success) return { state: "unreadable", reason: "its tasks or columns are not ones this build can read" };
  return {
    state: "complete",
    shared: { scenario: parsed.data, sharedBy: h.data.sharedBy, sharedByName: h.data.sharedByName, sharedAt: h.data.sharedAt },
    header: h.data as unknown as SharedScenarioHeader,
  };
}

// ── The scenario's conversation ─────────────────────────────────────────────────────────────────

/**
 * Comments on a shared scenario ride §13.1's ordinary comments, on a thread key in the comment's
 * `rowId` — `scenario:<scenarioId>` for the scenario as a whole, `scenario:<scenarioId>:<rowId>` for
 * one of its tasks.
 *
 * ⚠⚠ **Why the row field, and not a new comment field.** A comment op is `.strict()` on the Server
 * (`commentWire.ts` is vendored there), so a new field would have every scenario comment REFUSED by
 * every server until it is redeployed — and the file's comments would need a schema change. The row
 * field already carries an opaque string, and it is the axis the room narrows comments on: a reader
 * whose rows are narrowed holds an allow-list of ROW ids, which never contains a `scenario:` key, so
 * the room already withholds these from everybody who is not a full member (§14.2) — the same people
 * a shared scenario is withheld from. No real row id can collide: row ids are `row_…`.
 *
 * ⚠ The comment still names a task in the scenario by that task's id, and a scenario keeps the live
 * schedule's row ids — so the thread key carries BOTH, and a scenario task's comments are never mixed
 * up with the live task's.
 */
const THREAD_PREFIX = "scenario:";

export function scenarioThreadId(scenarioId: string, rowId?: string | null): string {
  return rowId ? `${THREAD_PREFIX}${scenarioId}:${rowId}` : `${THREAD_PREFIX}${scenarioId}`;
}

/** The scenario (and task) a comment's `rowId` names, or null for an ordinary row or the sheet thread. */
export function scenarioThreadOf(rowId: string | null | undefined): { scenarioId: string; rowId: string | null } | null {
  if (!rowId || !rowId.startsWith(THREAD_PREFIX)) return null;
  const rest = rowId.slice(THREAD_PREFIX.length);
  const at = rest.indexOf(":");
  if (at < 0) return rest ? { scenarioId: rest, rowId: null } : null;
  const scenarioId = rest.slice(0, at);
  const task = rest.slice(at + 1);
  return scenarioId ? { scenarioId, rowId: task || null } : null;
}

/** Is this comment `rowId` a scenario thread rather than a row of the schedule? */
export function isScenarioThread(rowId: string | null | undefined): boolean {
  return scenarioThreadOf(rowId) !== null;
}
