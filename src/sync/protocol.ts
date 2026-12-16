/**
 * The collaboration wire ENVELOPE, mirrored — `docs/hosting.md`, ROADMAP 4.3.
 *
 * ## ⚠ This coupling runs the OPPOSITE way to `wire.ts`, and that is not a mistake
 *
 * `wire.ts` is Sequence's: this repo owns the sheet ops and
 * the Server repo vendors them. **This file is the reverse.** The
 * envelope — `hello`, `welcome`, `presence`, the frame discriminators, the version
 * gate — belongs to `packages/protocol/src/messages.ts`, because it is the
 * *editor's* shipping protocol and Sequence is its second consumer. The editor's own
 * collab client mirrors it the same way; that repo's header says so ("and, by
 * mirror, the editor's collab client").
 *
 * So the rule for this file is the mirror of the rule for `wire.ts`: **do not
 * change a shape here to suit Sequence.** A change belongs in the servers repo first,
 * and arrives here afterwards. Adding a field here that the server does not send
 * produces a client that validates frames nobody emits.
 *
 * ⚠ **The markup parts are deliberately opaque.** Sequence does not model markups and
 * must not learn to: a `welcome` for a doc room carries `markups`, `layers` and
 * `pages`, and this schema passes them through as unknown. That is the same
 * passthrough discipline `sheet.ts` applies to cell VALUES, pointed the other way —
 * each side declines to parse what the other owns.
 *
 * ## ⚠ The version gate is the EDITOR's markup schema, and that is a real trap
 *
 * `schemaCompatible()` on the server compares the client's `schemaVersion` against
 * `markup.ts`'s `SCHEMA_VERSION` — the MARKUP schema — and a mismatch is a fatal
 * `schema_mismatch` at the handshake. So a Sequence client must send the markup
 * schema's version, and **bumping the editor's markup major would lock every Sequence
 * client out of the server**, having changed nothing Sequence uses.
 *
 * That is worth fixing in the protocol rather than remembering here — the handshake
 * wants a per-product schema version, and `SHEET_SCHEMA_VERSION` already exists to
 * be the Sequence one. It is **[OPEN]**: it is a protocol change with a version bump,
 * and it belongs in the servers repo. Until then this constant must track
 * `packages/protocol/src/markup.ts`.
 */

import { z } from "zod";
import { SheetOpSchema, SheetPresenceSchema, WIRE_SCHEMA_VERSION } from "../model/wire";
import { CommentOpSchema } from "../model/commentWire";

/** Mirrors `PROTOCOL_VERSION` in `packages/protocol/src/messages.ts`. */
export const PROTOCOL_VERSION = 1;

/** Product identifier sent in `hello.product` so the server validates Sequence's own schema version. */
export const CLIENT_PRODUCT = "sequence" as const;

/** Sequence's product-specific wire schema version sent in `hello.productSchemaVersion`. */
export const PRODUCT_SCHEMA_VERSION = WIRE_SCHEMA_VERSION;

/**
 * ⚠ Mirrors the EDITOR's `markup.ts` `SCHEMA_VERSION`, not Sequence's — see the
 * header. Kept for `hello.schemaVersion` backward compatibility alongside `product` / `productSchemaVersion`.
 */
export const HANDSHAKE_SCHEMA_VERSION = "1.0.0";

/** One member of the room, as the server reports them (already narrowed). */
export const WirePresenceSchema = z
  .object({
    name: z.string(),
    color: z.string(),
    /** The editor's canvas cursor. Present for an editor client, absent for ours. */
    cursor: z.object({ x: z.number(), y: z.number() }).optional(),
    page: z.number().optional(),
    selection: z.array(z.string()).optional(),
    sheet: SheetPresenceSchema.optional(),
  })
  // ⚠ Not `.strict()`: the server may add a presence field before Sequence learns
  // about it, and refusing the whole roster over an unknown key would take
  // collaboration down for a change that did not concern us.
  .passthrough();

export const WireMemberSchema = z.object({
  clientId: z.string(),
  presence: WirePresenceSchema,
});
export type WireMember = z.infer<typeof WireMemberSchema>;

/** One sheet's state as the server serves it — already narrowed to this reader. */
export const WireSheetStateSchema = z.object({
  rows: z.array(z.unknown()),
  cells: z.array(z.unknown()),
  /**
   * The column ids the engine owns, per A5 — and ⚠ **already narrowed to this
   * reader's columns**, so this list is not the sheet's full derived set and must
   * never be shown as one.
   */
  derivedColumnIds: z.array(z.string()).default([]),
  /**
   * Each person's own calendar (§4.1, wire 1.1.0) — the winning `resourceCalendar` op per person,
   * mirrored from the Server's `SheetState.calendars`. A `null` value is a calendar that was
   * REMOVED, kept by the room so a joiner learns the removal too.
   *
   * ⚠ **Optional**: a server that predates the kind never sends it, a sheet with no calendars
   * carries no key, and the room sends it only to a reader who sees the whole sheet.
   *
   * ⚠ **Entries are `unknown` here, as `rows` and `cells` are, and parsed one by one where they
   * are applied** (`transport.ts`). Typed here, one malformed calendar would fail the WHOLE welcome
   * — and a welcome that does not parse is ignored, so the joiner would get no rows and no cells
   * either, over one person's leave.
   */
  calendars: z.array(z.unknown()).optional(),
  /**
   * Each recurring task's pattern (wire 1.2.0) — the winning `recurrence` op per task, `null` for one
   * that stopped repeating. ⚠ `calendars`' rules exactly: optional (a server that predates the kind
   * never sends it), entries `unknown` and parsed one by one where they are applied, so one bad
   * pattern cannot cost the joiner the rows and cells — which carry every occurrence regardless.
   */
  recurrences: z.array(z.unknown()).optional(),
  /**
   * Each column's shared definition (wire 1.3.0) — the winning `column` op per column, a `null` value
   * for one that was DELETED, kept by the room so a joiner learns the delete and an older add cannot
   * bring it back. ⚠ `calendars`' rules: optional (a server that predates the kind never sends it),
   * entries `unknown` and parsed one by one where they are applied (`transport.ts`, which replays
   * them BEFORE the rows and cells). ⚠ Narrowed by the room like the cells: a reader is sent only the
   * columns they may see.
   */
  columns: z.array(z.unknown()).optional(),
  /**
   * The shared scenarios (wire 1.4.0) — the room's winning `scenario` op per scenario PART, a `null`
   * header for one that was unshared. ⚠ `calendars`' rules: optional (a server that predates the kind
   * never sends it), entries `unknown` and parsed one by one where they are applied (`transport.ts`,
   * which replays them AFTER the rows, cells, calendars and patterns). ⚠ Sent only to a reader who
   * sees the WHOLE sheet — a scenario is a copy of every row and column.
   */
  scenarios: z.array(z.unknown()).optional(),
});

export const WelcomeSchema = z.object({
  t: z.literal("welcome"),
  clientId: z.string(),
  snapshot: z
    .object({
      room: z.string(),
      clock: z.number(),
      /** Absent unless the host issued this reader a grant. */
      sheet: z.record(WireSheetStateSchema).optional(),
    })
    .passthrough(),
  members: z.array(WireMemberSchema),
  clock: z.number(),
});

export const SheetOpBroadcastSchema = z.object({
  t: z.literal("sheetOp"),
  ops: z.array(SheetOpSchema),
  from: z.string(),
  clock: z.number(),
});

/**
 * Ops the server would not apply, returned to their author.
 *
 * ⚠ `reason` is a discriminator, not prose — the server does not know the column's
 * NAME (A15), so the wording is Sequence's to produce.
 */
export const SheetRefusedSchema = z.object({
  t: z.literal("sheetRefused"),
  refused: z.array(z.object({ op: SheetOpSchema, reason: z.string() })),
});

export const PresenceBroadcastSchema = z.object({
  t: z.literal("presence"),
  members: z.array(WireMemberSchema),
});

export const OpBroadcastSchema = z.object({
  t: z.literal("op"),
  ops: z.array(z.unknown()),
  from: z.string(),
  clock: z.number(),
});

export const PongSchema = z.object({ t: z.literal("pong") });

export const ErrorSchema = z.object({
  t: z.literal("error"),
  code: z.string(),
  message: z.string(),
  /** ⚠ `true` means do not retry — an auth or schema problem, not a blip. */
  fatal: z.boolean().default(false),
});

/**
 * §13.4's history, as this reader may see it — `plan.md` D16.
 *
 * ⚠ **MIRRORED from the servers repo, which owns this envelope** (coupling 4 in
 * `../CLAUDE.md`). These frames landed there first
 * (Server `0813219`); adding one here before it exists there
 * produces a client validating frames nobody emits.
 *
 * ⚠⚠ **`total` is what THIS READER may see, not what the room holds.** The server
 * narrows it deliberately — a true count would tell a subcontractor how many changes
 * they are not being shown. So a surface must never present it as "the programme's
 * history", only as this reader's view of it.
 *
 * ⚠ `before`/`after` are `unknown` on the wire and stay that way until a renderer
 * decides how to show them — the same discipline the sheet ops follow.
 */
export const HistoryEntryFrameSchema = z.object({
  id: z.string(),
  sheetId: z.string(),
  at: z.number(),
  author: z.string().nullable(),
  kind: z.enum(["cell", "row", "rowDelete"]),
  rowId: z.string(),
  columnId: z.string().optional(),
  before: z.unknown().optional(),
  after: z.unknown().optional(),
});

export const SheetHistorySchema = z.object({
  t: z.literal("sheetHistory"),
  sheetId: z.string(),
  entries: z.array(HistoryEntryFrameSchema),
  total: z.number(),
  hasMore: z.boolean().optional(),
});

/**
 * §13.1's comment ops, fanned out and already narrowed for THIS reader — D18.
 *
 * ⚠ **MIRRORED from the servers repo, which owns this envelope** (coupling 4), even
 * though the *schema* inside it runs the other way — `model/commentWire.ts` is
 * Sequence's and the servers repo vendors it. The two directions in one frame is not a
 * contradiction: Sequence says what a comment op IS, the servers repo says what a
 * message looks like. These frames landed there first
 * (Server `02a2123`).
 *
 * ⚠ **Its own frame rather than a branch of `sheetOp`**, matching the server: a
 * comment is a different LWW keyspace, a different permission question (the ROW axis
 * only — a comment has no column) and a different narrowing path.
 *
 * ⚠⚠ **An op on a row this reader may not see is withheld WHOLE, not stripped.** A
 * stripped op would still say a conversation is happening somewhere they cannot look,
 * and row existence is precisely what §14.2 withholds. So a gap in this stream is not
 * evidence of anything, and no surface may count it.
 */
export const CommentOpBroadcastSchema = z.object({
  t: z.literal("commentOp"),
  ops: z.array(CommentOpSchema),
  from: z.string(),
  clock: z.number(),
});

/**
 * Comment ops the server would not apply, returned to their author.
 *
 * ⚠ **Sent only to the author, never broadcast** — `sheetRefused`'s reason. "So and
 * so was refused a comment" is information about a row the other members may not be
 * allowed to know exists.
 *
 * ⚠ `reason` is a discriminator (`role`, `row`, `not-author`, `unknown-comment`), not
 * prose — the server does not know the row's NAME, so the wording is Sequence's.
 */
export const CommentRefusedSchema = z.object({
  t: z.literal("commentRefused"),
  refused: z.array(z.object({ op: CommentOpSchema, reason: z.string() })),
});

export const ServerFrameSchema = z.discriminatedUnion("t", [
  WelcomeSchema,
  OpBroadcastSchema,
  SheetOpBroadcastSchema,
  CommentOpBroadcastSchema,
  SheetRefusedSchema,
  CommentRefusedSchema,
  SheetHistorySchema,
  PresenceBroadcastSchema,
  PongSchema,
  ErrorSchema,
]);
export type ServerFrame = z.infer<typeof ServerFrameSchema>;
