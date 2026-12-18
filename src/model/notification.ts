/**
 * §13.5's notifications — what is worth telling somebody about, and when.
 *
 * Pure and clock-free, like `history.ts` and the engine: every function that
 * needs the time takes it as an argument. Nothing here knows where a
 * notification is kept, who displays it, or how it might one day be emailed.
 *
 * ## ⚠ What this module deliberately does NOT do
 *
 * §13.5's third bullet points at §5.3's ready-made alerts — a row went critical,
 * total float dropped below N days, a predecessor slipped and pushed your row.
 * **None of those are produced here**, because §5.3 opens by stating they are
 * "built on §11's automation engine", and §11 does not exist. What §5.3 actually
 * contributes to *this* module is a requirement on SHAPE: "the notification says
 * why, not just that something changed". That is `cause`, and it is not optional.
 *
 * So the events this turns into notifications are the ones the product really
 * has — §13.1's comments and @mentions. When §11 lands it produces `Event`s and
 * everything below applies unchanged.
 *
 * ## ⚠⚠ The three rules that are easy to get backwards
 *
 * 1. **Nobody is notified about their own action.** Obvious, and the single most
 *    common defect in this feature anywhere it exists — because the author is
 *    always a subscriber to the thing they just touched.
 * 2. **A mention bypasses SUBSCRIPTIONS, not the CAP.** §13.1 says an @mention
 *    "notifies regardless of subscription settings", and that is honoured
 *    exactly. It is not extended to §13.5's per-hour cap: the clause's own
 *    reasoning is that "a tool that floods people gets filtered to a folder and
 *    then the alerts stop working", and mentions are the highest-volume event
 *    there is. An uncapped exemption would be the flood the cap exists to stop.
 * 3. **Quiet hours and the cap DEFER; they never DROP.** §13.5 says the excess
 *    "arrive as one digest" — arrive, not vanish. A notification silently
 *    discarded is data loss wearing a preference's clothes, and it is
 *    unfalsifiable from the outside: nobody can notice the thing they were never
 *    told. Every suppressed notification is still recorded, still in the centre,
 *    and carries WHY it was held.
 */

import { z } from "zod";
import { idSchema, newId } from "./ids";
import { mentionsIn } from "./comment";
import { isScenarioThread } from "./scenarioShare";
import type { Comment } from "./comment";
import { FilterSchema } from "./view";

/**
 * §13.5's four cadences, "set per user with per-sheet overrides".
 *
 * ⚠ **`off` silences the DIGEST, never the centre.** §13.5 lists three channels —
 * "an in-app centre, email, and a digest" — and `off` is a property of the third.
 * Reading it as "record nothing" would make a preference delete data, and would
 * make @mentions unreachable for anyone who set it, contradicting §13.1.
 */
export const DIGEST_CADENCES = ["immediate", "daily", "weekly", "off"] as const;
export type DigestCadence = (typeof DIGEST_CADENCES)[number];

/** What a notification is about. §13.5's "names the cause, not just the effect". */
/**
 * ⚠ `alert` is §5.3's schedule rules and is unlike the other four: it is not
 * about something a PERSON did, so it has no actor and bypasses subscriptions
 * entirely — a programme going critical is not something you opt into hearing.
 * It still passes through the cap and quiet hours, which are about volume rather
 * than relevance.
 */
export const NOTIFICATION_KINDS = ["mention", "comment", "reply", "resolved", "alert"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/**
 * The kinds a COMMENT event can produce.
 *
 * ⚠ `alert` is excluded by construction rather than by a case that cannot happen:
 * `causeFor` is exhaustive, so adding `alert` to `NotificationKind` made it fail
 * to compile until this type existed. That is the check working — a bogus
 * `case "alert"` returning a comment sentence would have compiled fine and been
 * wrong only at runtime.
 */
export type CommentNotificationKind = Exclude<NotificationKind, "alert">;

/**
 * Why a notification was not delivered the moment it happened.
 *
 * ⚠ Recorded rather than inferred, because the three are indistinguishable
 * afterwards and a person asking "why am I only hearing about this now?"
 * deserves the actual answer.
 */
export const HELD_REASONS = ["cap", "quietHours", "cadence"] as const;
export type HeldReason = (typeof HELD_REASONS)[number];

/**
 * §13.5's subscription targets: "a sheet, a view, a row, or a saved filter".
 *
 * ⚠ **The filter is §3.4's `FilterSchema`, not a second condition model.** A
 * saved filter subscription and a grid filter are the same question asked at
 * different times, and two models would answer it differently the first time
 * either gained an operator.
 */
export const SubscriptionTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sheet") }).strict(),
  z.object({ kind: z.literal("view"), viewId: idSchema("view") }).strict(),
  z.object({ kind: z.literal("row"), rowId: idSchema("row") }).strict(),
  z.object({ kind: z.literal("filter"), filter: FilterSchema }).strict(),
]);
export type SubscriptionTarget = z.infer<typeof SubscriptionTargetSchema>;

export const SubscriptionSchema = z
  .object({
    id: idSchema("subscription"),
    /** ⚠ A DECLARED name, worth what `hello.identity` is worth — §13.4's caveat. */
    subscriber: z.string(),
    target: SubscriptionTargetSchema,
    /**
     * §13.5's "per-sheet overrides".
     *
     * ⚠ **`null` means INHERIT the user's default, and is not the same as `off`.**
     * Collapsing the two would make a subscription unable to say "whatever I have
     * set generally", so changing the general setting would silently skip every
     * subscription made before it.
     */
    cadence: z.enum(DIGEST_CADENCES).nullable().default(null),
  })
  .strict();
export type Subscription = z.infer<typeof SubscriptionSchema>;

export const NotificationSchema = z
  .object({
    id: idSchema("notification"),
    /** Epoch ms. ⚠ An argument, never `Date.now()` — this module is clock-free. */
    at: z.number().int().nonnegative(),
    kind: z.enum(NOTIFICATION_KINDS),
    /** Who it is for. A declared name; see `Subscription.subscriber`. */
    recipient: z.string(),
    /**
     * Who caused it. ⚠ Never equal to `recipient` — see `notificationsFor`.
     *
     * ⚠ **Empty for a §5.3 `alert`**, which nobody caused: the schedule moved.
     * Rendering it as a person would attribute a recalculation to whoever last
     * pressed a key, which is the misattribution §13.4 refuses for the same
     * reason.
     */
    actor: z.string(),
    /** ⚠ `null` for §13.1's sheet-level thread, exactly as `Comment.rowId` is. */
    rowId: z.string().nullable(),
    commentId: idSchema("comment"),
    /**
     * §5.3's requirement, in one sentence: **why**, not just that something
     * changed. Prose rather than a typed before/after, on `history.ts`'s
     * `structure` precedent — a typed cause would become a second copy of the
     * comment model, and this sentence has one reader.
     */
    cause: z.string(),
    read: z.boolean().default(false),
    /** Set when the notification was held back. `null` means delivered at once. */
    heldFor: z.enum(HELD_REASONS).nullable().default(null),
  })
  .strict();
export type Notification = z.infer<typeof NotificationSchema>;

/**
 * The events this module knows how to turn into notifications.
 *
 * ⚠ **Modelled on the comment MUTATIONS, not on a diff of the comment list** —
 * the same decision `commentBridge.ts` made and for the same reason: a diff-shaped
 * design fires on `load`, so opening a programme would notify everyone about
 * every comment in it.
 */
export type CommentEvent =
  | { kind: "post"; comment: Comment }
  | { kind: "edit"; comment: Comment }
  | { kind: "resolve"; comment: Comment; by: string; resolved: boolean };

/** Quiet hours as local minutes-from-midnight. §13.5's per-user window. */
export const QuietHoursSchema = z
  .object({
    enabled: z.boolean().default(false),
    /** Inclusive. 0–1439. */
    startMinute: z.number().int().min(0).max(1439).default(20 * 60),
    /** Exclusive. 0–1439. ⚠ May be LESS than `startMinute` — see `inQuietHours`. */
    endMinute: z.number().int().min(0).max(1439).default(7 * 60),
  })
  .strict();
export type QuietHours = z.infer<typeof QuietHoursSchema>;

/**
 * Is `at` inside the quiet window?
 *
 * ⚠⚠ **The window WRAPS past midnight, and that is the normal case.** "20:00 to
 * 07:00" is what a person actually sets, and a naive `start <= t && t < end`
 * returns false for every minute of it — the window would appear to do nothing,
 * which reads exactly like a setting wired to nothing.
 *
 * ⚠ `at` is interpreted in the LOCAL zone of whoever is running, because quiet
 * hours are about somebody's evening and not about UTC. That is also the honest
 * limit of the local half: a workspace-wide window (§13.5 asks for one) needs a
 * server that knows each member's zone.
 */
export function inQuietHours(at: number, q: QuietHours): boolean {
  if (!q.enabled) return false;
  if (q.startMinute === q.endMinute) return false;
  const d = new Date(at);
  const minute = d.getHours() * 60 + d.getMinutes();
  return q.startMinute < q.endMinute
    ? minute >= q.startMinute && minute < q.endMinute
    : minute >= q.startMinute || minute < q.endMinute;
}

/**
 * The §5.3 sentence. Named separately so every producer says why the same way.
 *
 * ⚠ The body is deliberately NOT quoted here beyond a short excerpt. §13.4's
 * history carries the rule that a comment body must not leak into a record that
 * is narrowed or exported differently from the comment itself; a notification is
 * such a record, and it travels to a person's centre rather than to the thread.
 */
export function causeFor(event: CommentEvent, kind: CommentNotificationKind): string {
  // ⚠ A shared scenario's conversation (0.6.6) is named as one — "a row you follow" would send the
  // reader looking for a row that is not on the schedule.
  const where =
    event.comment.rowId === null
      ? "the sheet conversation"
      : isScenarioThread(event.comment.rowId)
        ? "a shared scenario's conversation"
        : "a row you follow";
  switch (kind) {
    case "mention":
      return `${event.comment.author} mentioned you in ${where}`;
    case "reply":
      return `${event.comment.author} replied in a thread you are in, on ${where}`;
    case "resolved": {
      // ⚠ Narrowed on the EVENT, not on the notification kind. The two are
      // different unions and only one of them carries `by`; reading the resolver
      // off a `post` is a compile error rather than `undefined` in a sentence.
      if (event.kind !== "resolve") return `A thread you are in was resolved on ${where}`;
      return event.resolved
        ? `${event.by} resolved a thread on ${where}`
        : `${event.by} reopened a thread on ${where}`;
    }
    case "comment":
      return `${event.comment.author} commented on ${where}`;
  }
}

/**
 * Does a subscription cover this event?
 *
 * `rowMatchesFilter` is injected because evaluating §3.4's conditions needs the
 * sheet, and this module must not import one — the same shape `subscribersFor`'s
 * caller uses to keep the model pure.
 *
 * ⚠ A `view` subscription resolves through the caller too: a view's row set is a
 * filter plus a collapse state, and re-deriving it here would be a second
 * implementation of `arrange`.
 */
export function subscriptionCovers(
  sub: Subscription,
  rowId: string | null,
  rowMatchesFilter: (rowId: string, target: SubscriptionTarget) => boolean,
): boolean {
  switch (sub.target.kind) {
    case "sheet":
      return true;
    case "row":
      return rowId !== null && sub.target.rowId === rowId;
    case "view":
    case "filter":
      // ⚠ A sheet-level comment has no row, so it cannot match a row predicate.
      // It is NOT treated as matching everything: a filter subscription is a
      // statement about rows, and answering "yes" for the sheet thread would
      // make every filter subscription also a sheet subscription.
      return rowId !== null && rowMatchesFilter(rowId, sub.target);
  }
}

/**
 * Turn one event into the notifications it owes, one per recipient.
 *
 * ⚠⚠ **A person mentioned AND subscribed gets ONE notification, kind `mention`.**
 * Two would punish caring about a row: the more specific cause wins, and the
 * mention is always the more specific of the pair.
 *
 * ⚠ `threadParticipants` produces §13.5's implicit subscription — being in a
 * thread. It is passed in rather than derived because deriving it needs the whole
 * comment list, which is the store's to hold.
 */
export function notificationsFor(
  event: CommentEvent,
  opts: {
    at: number;
    subscriptions: Subscription[];
    threadParticipants: string[];
    rowMatchesFilter: (rowId: string, target: SubscriptionTarget) => boolean;
    mintId?: () => string;
    /**
     * The identities this room is known to hold, so "@ann#site2" reaches `ann#site2` rather than
     * `ann` — `mentionsIn`'s rule. Absent: the name stops at the first `#`, as it always did.
     */
    knownIdentities?: ReadonlySet<string>;
  },
): Notification[] {
  const mint = opts.mintId ?? (() => newId("notification"));
  const c = event.comment;
  const actor = event.kind === "resolve" ? event.by : c.author;

  // ⚠ An edit notifies nobody. §13.1 gives a comment an edit, and notifying on
  // it would let one person ring somebody's bell as often as they like by
  // retyping a word — and would report an edit as if it were something new said.
  if (event.kind === "edit") return [];

  // ⚠ A tombstoned comment notifies nobody: the body is gone, so the cause could
  // only describe something the recipient can no longer read.
  if (c.deletedAt !== null) return [];

  const byRecipient = new Map<string, CommentNotificationKind>();

  const consider = (who: string, kind: CommentNotificationKind) => {
    // ⚠ Rule 1: never notify the actor about their own action.
    if (who === actor) return;
    if (!who) return;
    const existing = byRecipient.get(who);
    // ⚠ `mention` outranks everything; otherwise first cause wins.
    if (existing === undefined || kind === "mention") byRecipient.set(who, kind);
  };

  if (event.kind === "resolve") {
    for (const p of opts.threadParticipants) consider(p, "resolved");
  } else {
    // ⚠ Rule 2: mentions bypass subscriptions entirely (§13.1).
    for (const m of mentionsIn(c.body, opts.knownIdentities)) consider(m, "mention");
    for (const p of opts.threadParticipants) consider(p, "reply");
    for (const sub of opts.subscriptions) {
      if (subscriptionCovers(sub, c.rowId, opts.rowMatchesFilter)) {
        consider(sub.subscriber, c.parentId === null ? "comment" : "reply");
      }
    }
  }

  return [...byRecipient].map(([recipient, kind]) =>
    NotificationSchema.parse({
      id: mint(),
      at: opts.at,
      kind,
      recipient,
      actor,
      rowId: c.rowId,
      commentId: c.id,
      cause: causeFor(event, kind),
      read: false,
      heldFor: null,
    }),
  );
}

/**
 * §13.5's "hard cap on notifications per user per hour, above which the rest
 * arrive as one digest", plus quiet hours, applied to one candidate.
 *
 * Returns the reason it was held, or `null` for deliver-now.
 *
 * ⚠⚠ **The cap counts what was DELIVERED, not what was generated.** Counting
 * generated notifications would let the held ones push the count higher, so a
 * busy hour would suppress the following hour too — the cap would ratchet
 * instead of sliding.
 *
 * ⚠ The window is a TRAILING hour, not a clock hour. A clock hour lets somebody
 * receive `cap` notifications at 10:59 and `cap` more at 11:01.
 */
export function holdReasonFor(
  candidate: Notification,
  opts: {
    delivered: Notification[];
    capPerHour: number;
    quietHours: QuietHours;
    cadence: DigestCadence;
  },
): HeldReason | null {
  if (opts.cadence !== "immediate") return "cadence";
  if (inQuietHours(candidate.at, opts.quietHours)) return "quietHours";
  const since = candidate.at - 60 * 60 * 1000;
  const recent = opts.delivered.filter(
    (n) => n.recipient === candidate.recipient && n.heldFor === null && n.at > since,
  ).length;
  return recent >= opts.capPerHour ? "cap" : null;
}

/**
 * The cadence that applies to an event, given the user's default and any
 * per-target override. §13.5's "per user with per-sheet overrides".
 *
 * ⚠ **The most specific covering subscription wins, and `null` is not a vote.**
 * A subscription with `cadence: null` is saying "use my default", so it must not
 * beat a more general subscription that stated one.
 */
export function cadenceFor(
  userDefault: DigestCadence,
  rowId: string | null,
  subscriptions: Subscription[],
  rowMatchesFilter: (rowId: string, target: SubscriptionTarget) => boolean,
): DigestCadence {
  const rank: Record<SubscriptionTarget["kind"], number> = {
    row: 3,
    filter: 2,
    view: 2,
    sheet: 1,
  };
  let best: { rank: number; cadence: DigestCadence } | null = null;
  for (const sub of subscriptions) {
    if (sub.cadence === null) continue;
    if (!subscriptionCovers(sub, rowId, rowMatchesFilter)) continue;
    const r = rank[sub.target.kind];
    if (best === null || r > best.rank) best = { rank: r, cadence: sub.cadence };
  }
  return best?.cadence ?? userDefault;
}

/**
 * The unread count a badge shows.
 *
 * ⚠ **Held notifications count.** They are in the centre — being held is about
 * the digest and the bell, not about whether the thing happened.
 */
export function unreadCount(notifications: Notification[], recipient: string): number {
  return notifications.filter((n) => n.recipient === recipient && !n.read).length;
}

/**
 * What one programme's centre holds, as it is stored.
 *
 * ⚠⚠ **Keyed by SHEET, and stored at WORKSPACE level — deliberately NOT in the
 * `.ammg`.** Comments are in the file because §13.1 makes them shared with the
 * whole room; §13.4's history is in the file because it is the programme's own
 * record. **A subscription is neither.** It is one person saying "tell me about
 * this row", and putting it in the file would hand your follow list — and your
 * read state — to everybody you send the programme to. That is a small leak of
 * exactly the shape §14.2 exists to close, and it would also make §18.3's
 * "personal, never carries data" false for the one object most obviously personal.
 *
 * ⚠ Keyed by sheet all the same, because "follow this row" means nothing in
 * another programme: invariant 7 makes a row id stable but **not unique across
 * sheets**, so an unkeyed list would silently reattach a subscription to whatever
 * row happened to share the id — the failure `commentsStore.load` records for
 * merging threads.
 */
export const StoredCentreSchema = z
  .object({
    notifications: z.array(NotificationSchema).default([]),
    subscriptions: z.array(SubscriptionSchema).default([]),
  })
  .strict();
export type StoredCentre = z.infer<typeof StoredCentreSchema>;

/**
 * Parse the whole stored blob — sheet id → that programme's centre.
 *
 * ⚠ **One bad entry costs that sheet, never the file.** The same rule
 * `outputStore` applies to a malformed template: a subscription written by a
 * later build must not take somebody's whole notification history with it.
 */
export function parseStoredCentres(raw: unknown): Record<string, StoredCentre> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, StoredCentre> = {};
  for (const [sheetId, value] of Object.entries(raw as Record<string, unknown>)) {
    const parsed = StoredCentreSchema.safeParse(value);
    if (parsed.success) out[sheetId] = parsed.data;
  }
  return out;
}

/**
 * Everything waiting to go out in a digest for one person.
 *
 * ⚠ §13.5's "the rest arrive as one digest" — one, so this returns the whole set
 * and the caller sends a single thing. Returning them individually is how a cap
 * turns into a delay and not a reduction.
 */
export function pendingDigest(
  notifications: Notification[],
  recipient: string,
): Notification[] {
  return notifications.filter((n) => n.recipient === recipient && n.heldFor !== null);
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Serialize notification centre entries as RFC 4180 CSV (pure, clock-free). */
export function notificationsToCsv(
  notifications: readonly Notification[],
  resolveRowName: (rowId: string) => string,
): string {
  const header = ["At", "Kind", "Read", "Actor", "Row", "Cause", "HeldFor"].join(",");
  const rows = notifications.map((n) =>
    [
      new Date(n.at).toISOString(),
      n.kind,
      n.read ? "yes" : "no",
      n.actor ?? "",
      n.rowId ? resolveRowName(n.rowId) : "",
      n.cause,
      n.heldFor ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [header, ...rows].join("\r\n");
}
