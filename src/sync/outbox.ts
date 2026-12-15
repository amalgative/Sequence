/**
 * The OUTBOX — `spec.md` §15.4, `plan.md` A16. ROADMAP 6.16.
 *
 * Every change this person makes in a shared schedule is an op, and an op is not safe until the room
 * has taken it. This module is the shape of the ones that have not been taken yet, and how that list
 * is written down so a restart or a crash cannot lose it.
 *
 * ⚠⚠ **Kept OUTSIDE the `.ammg`, deliberately.** A16 once said "the file carries a queue of pending
 * local ops"; doing that is a file-schema change, and it would tie the queue to whether the person
 * saved. A queue that only survives a Save is a queue that loses the changes of everybody who closed
 * without saving — the one person this exists for. So it lives in the app's own config directory (the
 * browser's local storage on the web), one blob per person + room + schedule, written as it changes.
 *
 * ⚠ **What a "change" is here: an op, stamped once, never re-stamped.** `transport.ts` says why — a
 * re-stamped offline edit would beat everything that happened while its author was away. So the blob
 * holds the ops AS STAMPED, and a restart replays them as stamped.
 *
 * ⚠ **Read as untrusted.** It is a file on disk: a crash mid-write, a hand edit or an older build can
 * leave anything there. Each entry is parsed on its own and one that does not parse is dropped and
 * COUNTED (invariant 8) rather than allowed to cost the rest.
 */

import { z } from "zod";
import { entityKey, SheetOpSchema, StampSchema, WireValueSchema, type SheetOp, type Stamp, type WireValue } from "../model/wire";
import { CommentOpSchema, type CommentOp } from "../model/commentWire";

/** One change waiting for the room. */
export interface QueuedChange {
  /** Order of writing, within this blob. A restore keeps it. */
  seq: number;
  keyspace: "sheet" | "comment";
  op: SheetOp | CommentOp;
  /**
   * Written while NOT connected. ⚠ Only these can raise §15.4's "your change replaced one written
   * meanwhile" notice — a live edit races in milliseconds and §13.3's banner already covers that.
   */
  offline?: boolean;
  /** For an offline cell edit: the stamp the cell held when it was written (`client.markOffline`). */
  base?: Stamp | null;
  /** For an offline cell edit: the value the cell showed when it was written. */
  previous?: WireValue;
  /** Times sent without the room confirming it took them. */
  attempts?: number;
  /** The change in words, captured when it was written — the row and column may be gone by the time it is refused. */
  label?: string;
}

/** A change the room refused — kept until the person dismisses it, so it can be copied back. */
export interface RefusedChange {
  op: SheetOp | CommentOp;
  keyspace: "sheet" | "comment";
  /** The server's discriminator (`role`, `column-deleted`, …) or `server:<code>` — never prose. */
  reason: string;
  /** The server's own words, when it gave any (a frame-level error). */
  detail?: string;
  label?: string;
}

export interface StoredOutbox {
  entries: QueuedChange[];
  refused: RefusedChange[];
}

const QueuedChangeSchema = z.object({
  seq: z.number().int().nonnegative(),
  keyspace: z.enum(["sheet", "comment"]),
  op: z.unknown(),
  offline: z.boolean().optional(),
  base: StampSchema.nullable().optional(),
  previous: WireValueSchema.optional(),
  attempts: z.number().int().nonnegative().optional(),
  label: z.string().optional(),
});

const RefusedChangeSchema = z.object({
  op: z.unknown(),
  keyspace: z.enum(["sheet", "comment"]),
  reason: z.string(),
  detail: z.string().optional(),
  label: z.string().optional(),
});

/** The blob's own version. ⚠ Not the file schema — this never enters a `.ammg`. */
export const OUTBOX_VERSION = 1;

/** Whose queue, for which room and schedule. */
export function outboxKey(identity: string, room: string, sheetId: string): string {
  return `${identity}\u0000${room}\u0000${sheetId}`;
}

/**
 * The config name for a key — lowercase, digits and `-` only, as the desktop shell requires.
 *
 * ⚠ A HASH of the key rather than the key: an identity is an e-mail address and a room id has a colon,
 * neither of which is a file name. Two 32-bit FNV-1a halves make a collision vanishingly unlikely, and
 * the blob carries its full key, so `parseOutbox` refuses one that belongs to somebody else anyway.
 */
export function outboxFileName(key: string): string {
  const fnv = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return `collab-outbox-${fnv(0x811c9dc5)}${fnv(0x2f3a9b17)}`;
}

export function serializeOutbox(key: string, outbox: StoredOutbox): string {
  return JSON.stringify({ v: OUTBOX_VERSION, key, entries: outbox.entries, refused: outbox.refused });
}

/**
 * Read a stored outbox back. `null` when there is nothing usable for THIS key.
 *
 * ⚠ `unreadable` counts the entries that could not be read, so the caller can say so rather than
 * quietly holding fewer changes than were written.
 */
export function parseOutbox(text: string | null | undefined, key: string): (StoredOutbox & { unreadable: number }) | null {
  if (!text) return null;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { entries: [], refused: [], unreadable: 1 };
  }
  const v = json as { v?: unknown; key?: unknown; entries?: unknown; refused?: unknown } | null;
  if (!v || typeof v !== "object" || v.key !== key) return null;
  let unreadable = 0;
  const entries: QueuedChange[] = [];
  for (const raw of Array.isArray(v.entries) ? v.entries : []) {
    const e = QueuedChangeSchema.safeParse(raw);
    const op = e.success ? opOf(e.data.keyspace, e.data.op) : null;
    if (!e.success || !op) {
      unreadable += 1;
      continue;
    }
    entries.push({ ...e.data, op } as QueuedChange);
  }
  const refused: RefusedChange[] = [];
  for (const raw of Array.isArray(v.refused) ? v.refused : []) {
    const r = RefusedChangeSchema.safeParse(raw);
    const op = r.success ? opOf(r.data.keyspace, r.data.op) : null;
    if (!r.success || !op) {
      unreadable += 1;
      continue;
    }
    refused.push({ ...r.data, op } as RefusedChange);
  }
  entries.sort((a, b) => a.seq - b.seq);
  return { entries, refused, unreadable };
}

function opOf(keyspace: "sheet" | "comment", raw: unknown): SheetOp | CommentOp | null {
  const parsed = keyspace === "sheet" ? SheetOpSchema.safeParse(raw) : CommentOpSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Is this the same op? Used to match a refusal to the entry it refuses.
 *
 * ⚠ Compared by kind, entity and STAMP rather than identity or serialised text: the refusal is parsed
 * from the server's frame, so it is never the object that was queued, and key order is not something
 * to bet on. A stamp is unique per author, so kind + entity + stamp names exactly one op.
 */
export function sameOp(a: SheetOp | CommentOp, b: SheetOp | CommentOp): boolean {
  if (a.kind !== b.kind) return false;
  if ("stamp" in a || "stamp" in b) {
    if (!("stamp" in a) || !("stamp" in b)) return false;
    return a.commentId === b.commentId && a.stamp.ts === b.stamp.ts && a.stamp.author === b.stamp.author;
  }
  const x = entityKey(a as SheetOp);
  const y = entityKey(b as SheetOp);
  return x.scope === y.scope && x.id === y.id && (a as SheetOp).ts === (b as SheetOp).ts && (a as SheetOp).author === (b as SheetOp).author;
}
