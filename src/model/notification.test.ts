/**
 * §13.5's notifications.
 *
 * ⚠ The interesting assertions are the ones about what is NOT sent: to the actor
 * themselves, twice to somebody both mentioned and subscribed, on an edit, or
 * about a comment whose body has been tombstoned away. The delivery rules are
 * asserted for what they DEFER rather than what they drop — nothing here may
 * discard a notification, and a test that only counted deliveries would pass
 * over an implementation that did.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NotificationSchema,
  QuietHoursSchema,
  SubscriptionSchema,
  cadenceFor,
  causeFor,
  holdReasonFor,
  inQuietHours,
  notificationsFor,
  parseStoredCentres,
  pendingDigest,
  subscriptionCovers,
  unreadCount,
  type CommentEvent,
  type Notification,
  type Subscription,
  type SubscriptionTarget,
} from "./notification";
import { CommentSchema, type Comment } from "./comment";

const AT = 1_800_000_000_000;
const ROW = "row_aaaaaaaaaaaaaaaaaaaaaa";
const OTHER_ROW = "row_bbbbbbbbbbbbbbbbbbbbbb";

/** ⚠ Raw fixture data in, branded ids out — the schema is what brands. */
function comment(over: Partial<Record<string, unknown>> = {}): Comment {
  return CommentSchema.parse({
    id: "cmt_aaaaaaaaaaaaaaaaaaaaaa",
    rowId: ROW,
    parentId: null,
    author: "ann",
    at: AT,
    body: "the slab pour needs a date",
    ...over,
  });
}

function sub(over: Partial<Record<string, unknown>> = {}): Subscription {
  return SubscriptionSchema.parse({
    id: "sub_aaaaaaaaaaaaaaaaaaaaaa",
    subscriber: "bob",
    target: { kind: "sheet" },
    ...over,
  });
}

/**
 * ⚠ Built through the SCHEMA, like `comment()` above — the schema is what brands
 * an id, so a cast here would be a claim rather than a check.
 */
function notification(over: Partial<Record<string, unknown>> = {}): Notification {
  return NotificationSchema.parse({
    id: "ntf_aaaaaaaaaaaaaaaaaaaaaa",
    at: AT,
    kind: "comment",
    recipient: "bob",
    actor: "ann",
    rowId: ROW,
    commentId: "cmt_aaaaaaaaaaaaaaaaaaaaaa",
    cause: "ann commented on a row you follow",
    ...over,
  });
}

/** Every row matches, unless a test says otherwise. */
const matchAll = () => true;
const matchNone = () => false;

function post(c: Comment): CommentEvent {
  return { kind: "post", comment: c };
}

function run(
  event: CommentEvent,
  over: Partial<Parameters<typeof notificationsFor>[1]> = {},
): Notification[] {
  let n = 0;
  return notificationsFor(event, {
    at: AT,
    subscriptions: [],
    threadParticipants: [],
    rowMatchesFilter: matchAll,
    mintId: () => `ntf_${String(n++).padStart(22, "0")}`,
    ...over,
  });
}

// ── rule 1: never yourself ────────────────────────────────────────────────────

test("⚠ the author of a comment is NOT notified about it, even though they are subscribed", () => {
  const out = run(post(comment({ author: "ann" })), {
    subscriptions: [sub({ subscriber: "ann" })],
  });
  assert.deepEqual(out, []);
});

test("⚠ mentioning YOURSELF notifies nobody — the actor rule outranks the mention rule", () => {
  const out = run(post(comment({ author: "ann", body: "note to self @ann" })));
  assert.deepEqual(out, []);
});

test("the actor is skipped but everyone else on the same event still gets theirs", () => {
  const out = run(post(comment({ author: "ann", body: "@ann and @bob" })), {
    subscriptions: [sub({ subscriber: "ann" })],
  });
  assert.deepEqual(
    out.map((n) => n.recipient),
    ["bob"],
  );
});

// ── rule 2: mentions bypass subscriptions, not the cap ────────────────────────

test("⚠ an @mention notifies somebody with NO subscription at all (§13.1)", () => {
  const out = run(post(comment({ body: "can you confirm @bob" })), { subscriptions: [] });
  assert.equal(out.length, 1);
  assert.equal(out[0].recipient, "bob");
  assert.equal(out[0].kind, "mention");
});

test("⚠⚠ '@bob#site2' notifies bob#site2 when the room is known to hold them — and bob when it is not", () => {
  const known = run(post(comment({ body: "@bob#site2 please look" })), { knownIdentities: new Set(["bob#site2"]) });
  assert.deepEqual(known.map((n) => [n.recipient, n.kind]), [["bob#site2", "mention"]]);
  // Nobody known: the old rule, so the bell rings for "bob" exactly as before.
  const unknown = run(post(comment({ body: "@bob#site2 please look" })));
  assert.deepEqual(unknown.map((n) => n.recipient), ["bob"]);
});

test("⚠⚠ mentioned AND subscribed is ONE notification, and it is the mention", () => {
  const out = run(post(comment({ body: "@bob please look" })), {
    subscriptions: [sub({ subscriber: "bob" })],
  });
  assert.equal(out.length, 1, "caring about a row must not double the bell");
  assert.equal(out[0].kind, "mention");
});

test("⚠ the mention wins whichever order the causes are considered in", () => {
  // A thread participant AND a mention: `reply` is considered after `mention`,
  // so this asserts the override runs in both directions, not just one.
  const out = run(post(comment({ body: "@bob", parentId: "cmt_zzzzzzzzzzzzzzzzzzzzzz" })), {
    threadParticipants: ["bob"],
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, "mention");
});

test("⚠ the cap is NOT bypassed by a mention — §13.5's flood rule outranks §13.1's", () => {
  const mention = run(post(comment({ body: "@bob" })))[0];
  const already = Array.from({ length: 5 }, () => notification({ at: AT - 1000 }));
  assert.equal(
    holdReasonFor(mention, {
      delivered: already,
      capPerHour: 5,
      quietHours: QuietHoursSchema.parse({}),
      cadence: "immediate",
    }),
    "cap",
  );
});

// ── rule 3: defer, never drop ─────────────────────────────────────────────────

test("⚠⚠ a held notification is still in the centre and still counts as unread", () => {
  const n = { ...run(post(comment({ body: "@bob" })))[0], heldFor: "cap" as const };
  assert.equal(unreadCount([n], "bob"), 1, "being held must not hide it");
});

test("⚠ a held notification is what the digest carries — it is deferred, not discarded", () => {
  const n = { ...run(post(comment({ body: "@bob" })))[0], heldFor: "quietHours" as const };
  assert.deepEqual(pendingDigest([n], "bob"), [n]);
});

test("⚠ a DELIVERED notification is not in the digest — it would arrive twice", () => {
  const n = run(post(comment({ body: "@bob" })))[0];
  assert.deepEqual(pendingDigest([n], "bob"), []);
});

test("⚠ `off` holds for cadence rather than producing nothing — the centre still records it", () => {
  const n = run(post(comment({ body: "@bob" })))[0];
  assert.equal(
    holdReasonFor(n, {
      delivered: [],
      capPerHour: 50,
      quietHours: QuietHoursSchema.parse({}),
      cadence: "off",
    }),
    "cadence",
  );
});

// ── what produces nothing ─────────────────────────────────────────────────────

test("⚠ an EDIT notifies nobody — retyping a word must not ring a bell again", () => {
  const c = comment({ body: "@bob", editedAt: AT + 1 });
  assert.deepEqual(run({ kind: "edit", comment: c }, { subscriptions: [sub()] }), []);
});

test("⚠ a TOMBSTONED comment notifies nobody — the cause would describe unreadable text", () => {
  const c = comment({ body: "", deletedAt: AT + 1 });
  assert.deepEqual(run(post(c), { subscriptions: [sub()] }), []);
});

// ── subscription targets ──────────────────────────────────────────────────────

test("a row subscription covers its own row and not another", () => {
  const s = sub({ target: { kind: "row", rowId: ROW } });
  assert.equal(subscriptionCovers(s, ROW, matchAll), true);
  assert.equal(subscriptionCovers(s, OTHER_ROW, matchAll), false);
});

test("a sheet subscription covers the sheet-level thread, which has no row", () => {
  assert.equal(subscriptionCovers(sub(), null, matchNone), true);
});

test("⚠ a FILTER subscription does NOT cover the sheet-level thread", () => {
  // Answering yes for a row-less comment would silently make every filter
  // subscription a sheet subscription as well.
  const s = sub({ target: { kind: "filter", filter: { combinator: "and", conditions: [] } } });
  assert.equal(subscriptionCovers(s, null, matchAll), false);
});

test("a filter subscription defers to the injected matcher", () => {
  const s = sub({ target: { kind: "filter", filter: { combinator: "and", conditions: [] } } });
  assert.equal(subscriptionCovers(s, ROW, matchAll), true);
  assert.equal(subscriptionCovers(s, ROW, matchNone), false);
});

test("the matcher is handed the TARGET, so a view and a filter resolve differently", () => {
  const seen: SubscriptionTarget["kind"][] = [];
  const spy = (_r: string, t: SubscriptionTarget) => {
    seen.push(t.kind);
    return true;
  };
  subscriptionCovers(sub({ target: { kind: "view", viewId: "viw_aaaaaaaaaaaaaaaaaaaaaa" } }), ROW, spy);
  subscriptionCovers(
    sub({ target: { kind: "filter", filter: { combinator: "and", conditions: [] } } }),
    ROW,
    spy,
  );
  assert.deepEqual(seen, ["view", "filter"]);
});

// ── quiet hours ───────────────────────────────────────────────────────────────

/** Local minutes-from-midnight for a given hour today, as `inQuietHours` reads it. */
function atLocalHour(hour: number): number {
  const d = new Date(AT);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

test("⚠⚠ a window that WRAPS past midnight is the normal case and must work", () => {
  const q = QuietHoursSchema.parse({ enabled: true, startMinute: 20 * 60, endMinute: 7 * 60 });
  assert.equal(inQuietHours(atLocalHour(22), q), true, "22:00 is inside 20:00–07:00");
  assert.equal(inQuietHours(atLocalHour(3), q), true, "03:00 is inside 20:00–07:00");
  assert.equal(inQuietHours(atLocalHour(12), q), false, "midday is not");
});

test("a same-day window works too", () => {
  const q = QuietHoursSchema.parse({ enabled: true, startMinute: 9 * 60, endMinute: 17 * 60 });
  assert.equal(inQuietHours(atLocalHour(12), q), true);
  assert.equal(inQuietHours(atLocalHour(20), q), false);
});

test("⚠ the boundaries: start is inclusive, end is exclusive", () => {
  const q = QuietHoursSchema.parse({ enabled: true, startMinute: 9 * 60, endMinute: 17 * 60 });
  assert.equal(inQuietHours(atLocalHour(9), q), true);
  assert.equal(inQuietHours(atLocalHour(17), q), false);
});

test("⚠ disabled quiet hours never match, whatever the window says", () => {
  const q = QuietHoursSchema.parse({ enabled: false, startMinute: 0, endMinute: 1439 });
  assert.equal(inQuietHours(atLocalHour(3), q), false);
});

test("⚠ a zero-width window silences nothing rather than everything", () => {
  // start === end is ambiguous between "never" and "always"; it must not be the
  // reading that silences the product completely.
  const q = QuietHoursSchema.parse({ enabled: true, startMinute: 600, endMinute: 600 });
  assert.equal(inQuietHours(atLocalHour(10), q), false);
});

// ── the cap ───────────────────────────────────────────────────────────────────

function delivered(n: number, at: number, recipient = "bob"): Notification[] {
  return Array.from({ length: n }, () => notification({ at, recipient }));
}

const CAP_OPTS = { capPerHour: 3, quietHours: QuietHoursSchema.parse({}), cadence: "immediate" as const };

test("under the cap delivers now", () => {
  const n = run(post(comment({ body: "@bob" })))[0];
  assert.equal(holdReasonFor(n, { ...CAP_OPTS, delivered: delivered(2, AT - 1000) }), null);
});

test("at the cap holds", () => {
  const n = run(post(comment({ body: "@bob" })))[0];
  assert.equal(holdReasonFor(n, { ...CAP_OPTS, delivered: delivered(3, AT - 1000) }), "cap");
});

test("⚠⚠ the cap counts DELIVERED only — held ones must not ratchet it up", () => {
  const n = run(post(comment({ body: "@bob" })))[0];
  const held = delivered(9, AT - 1000).map((d) => ({ ...d, heldFor: "cap" as const }));
  assert.equal(
    holdReasonFor(n, { ...CAP_OPTS, delivered: [...delivered(1, AT - 1000), ...held] }),
    null,
    "nine held notifications must not suppress the tenth",
  );
});

test("⚠ the window is a TRAILING hour — anything older does not count", () => {
  const n = run(post(comment({ body: "@bob" })))[0];
  const old = delivered(9, AT - 61 * 60 * 1000);
  assert.equal(holdReasonFor(n, { ...CAP_OPTS, delivered: old }), null);
});

test("⚠ the cap is PER PERSON — somebody else's busy hour does not silence yours", () => {
  const n = run(post(comment({ body: "@bob" })))[0];
  assert.equal(
    holdReasonFor(n, { ...CAP_OPTS, delivered: delivered(9, AT - 1000, "carol") }),
    null,
  );
});

test("⚠ quiet hours are answered BEFORE the cap, so the reason names the real one", () => {
  const q = QuietHoursSchema.parse({ enabled: true, startMinute: 0, endMinute: 1439 });
  const n = { ...run(post(comment({ body: "@bob" })))[0], at: atLocalHour(3) };
  assert.equal(
    holdReasonFor(n, { ...CAP_OPTS, quietHours: q, delivered: delivered(9, n.at - 1000) }),
    "quietHours",
  );
});

// ── cadence resolution ────────────────────────────────────────────────────────

test("⚠ a subscription with `cadence: null` does NOT beat one that stated a cadence", () => {
  const stated = sub({ id: "sub_bbbbbbbbbbbbbbbbbbbbbb", target: { kind: "sheet" }, cadence: "daily" });
  const inherits = sub({ target: { kind: "row", rowId: ROW }, cadence: null });
  assert.equal(cadenceFor("immediate", ROW, [inherits, stated], matchAll), "daily");
});

test("the most specific covering subscription wins — a row beats the sheet", () => {
  const sheet = sub({ target: { kind: "sheet" }, cadence: "weekly" });
  const row = sub({ id: "sub_bbbbbbbbbbbbbbbbbbbbbb", target: { kind: "row", rowId: ROW }, cadence: "immediate" });
  assert.equal(cadenceFor("off", ROW, [sheet, row], matchAll), "immediate");
});

test("with nothing stated, the user default applies", () => {
  assert.equal(cadenceFor("weekly", ROW, [sub({ cadence: null })], matchAll), "weekly");
});

test("⚠ a subscription that does not COVER the row cannot set its cadence", () => {
  const elsewhere = sub({ target: { kind: "row", rowId: OTHER_ROW }, cadence: "off" });
  assert.equal(cadenceFor("immediate", ROW, [elsewhere], matchAll), "immediate");
});

// ── the cause (§5.3) ──────────────────────────────────────────────────────────

test("⚠ every notification carries a cause naming WHY, not just that something changed", () => {
  const out = run(post(comment({ body: "@bob" })));
  assert.match(out[0].cause, /ann mentioned you/);
});

test("a resolve names who resolved it, and reopening says so", () => {
  const c = comment();
  assert.match(causeFor({ kind: "resolve", comment: c, by: "carol", resolved: true }, "resolved"), /carol resolved/);
  assert.match(causeFor({ kind: "resolve", comment: c, by: "carol", resolved: false }, "resolved"), /carol reopened/);
});

test("⚠ the cause distinguishes the sheet conversation from a row", () => {
  const onSheet = causeFor(post(comment({ rowId: null })), "comment");
  const onRow = causeFor(post(comment()), "comment");
  assert.match(onSheet, /sheet conversation/);
  assert.notEqual(onSheet, onRow);
});

test("⚠ the cause does not carry the comment BODY", () => {
  const body = "the slab pour slipped to Tuesday and nobody told the concrete supplier";
  const out = run(post(comment({ body: `${body} @bob` })));
  assert.equal(out.length, 1);
  assert.ok(!out[0].cause.includes(body), "a notification travels further than the thread does");
});

// ── resolve ───────────────────────────────────────────────────────────────────

test("resolving notifies the thread's participants and not the resolver", () => {
  const out = run({ kind: "resolve", comment: comment(), by: "bob", resolved: true }, {
    threadParticipants: ["ann", "bob", "carol"],
  });
  assert.deepEqual(
    out.map((n) => n.recipient).sort(),
    ["ann", "carol"],
  );
});

test("⚠ resolving does NOT notify subscribers who were never in the thread", () => {
  const out = run({ kind: "resolve", comment: comment(), by: "bob", resolved: true }, {
    threadParticipants: ["ann"],
    subscriptions: [sub({ subscriber: "dave" })],
  });
  assert.deepEqual(
    out.map((n) => n.recipient),
    ["ann"],
  );
});

// ── shape ─────────────────────────────────────────────────────────────────────

test("a reply to a thread is kind `reply`, a new thread is kind `comment`", () => {
  const root = run(post(comment()), { subscriptions: [sub()] });
  assert.equal(root[0].kind, "comment");
  const reply = run(post(comment({ parentId: "cmt_zzzzzzzzzzzzzzzzzzzzzz" })), {
    subscriptions: [sub()],
  });
  assert.equal(reply[0].kind, "reply");
});

test("a sheet-level comment carries rowId null all the way through", () => {
  const out = run(post(comment({ rowId: null, body: "@bob" })));
  assert.equal(out[0].rowId, null);
});

// ── stored shape ──────────────────────────────────────────────────────────────

test("a centre survives the round trip, keyed by sheet", () => {
  const centre = { notifications: [notification()], subscriptions: [sub()] };
  const back = parseStoredCentres(JSON.parse(JSON.stringify({ sht_a: centre })));
  assert.equal(back.sht_a.notifications.length, 1);
  assert.equal(back.sht_a.subscriptions.length, 1);
});

test("⚠ the READ and HELD state survive — they are the state that cannot be re-derived", () => {
  const centre = {
    notifications: [notification({ read: true, heldFor: "cap" })],
    subscriptions: [],
  };
  const back = parseStoredCentres(JSON.parse(JSON.stringify({ sht_a: centre })));
  assert.equal(back.sht_a.notifications[0].read, true);
  assert.equal(back.sht_a.notifications[0].heldFor, "cap");
});

test("⚠⚠ ONE bad sheet costs that sheet, never the whole file", () => {
  // A subscription written by a later build must not take somebody's entire
  // notification history with it — `outputStore`'s rule for a malformed template.
  const raw = {
    sht_good: { notifications: [], subscriptions: [sub()] },
    sht_bad: { notifications: "not an array" },
  };
  const back = parseStoredCentres(JSON.parse(JSON.stringify(raw)));
  assert.ok(back.sht_good, "the good sheet survived");
  assert.equal(back.sht_bad, undefined, "the bad one is dropped, not repaired");
});

test("nothing stored parses to nothing, not to a crash", () => {
  assert.deepEqual(parseStoredCentres(null), {});
  assert.deepEqual(parseStoredCentres(undefined), {});
  assert.deepEqual(parseStoredCentres("garbage"), {});
  assert.deepEqual(parseStoredCentres({}), {});
});

test("unread counts only this person's, and only the unread", () => {
  const mine = notification({ recipient: "bob" });
  const theirs = notification({ recipient: "carol" });
  const alreadyRead = notification({ recipient: "bob", read: true });
  assert.equal(unreadCount([mine, theirs, alreadyRead], "bob"), 1);
});

/**
 * ⛔⛔ **THE WRAPPING WINDOW'S OWN ENDPOINTS.** The test above asserts 22:00 and
 * 03:00 are inside 20:00–07:00 and midday is not — all comfortably away from
 * either edge. §13.5 declares the end EXCLUSIVE (`/** Exclusive. 0–1439. *\/`),
 * so 20:00 is inside the window and 07:00 is already out of it, and each edge is
 * a separate comparison in the wrapping branch.
 */
test("⚠⚠ quiet hours: the START minute is inside the window and the END minute is not", () => {
  const q = QuietHoursSchema.parse({ enabled: true, startMinute: 20 * 60, endMinute: 7 * 60 });
  assert.equal(inQuietHours(atLocalHour(20), q), true, "20:00 — the start minute — read as OUTSIDE quiet hours");
  assert.equal(inQuietHours(atLocalHour(7), q), false, "07:00 — the exclusive end — read as INSIDE quiet hours");
  // The controls, one minute either side of each edge.
  assert.equal(inQuietHours(atLocalHour(19), q), false);
  assert.equal(inQuietHours(atLocalHour(6), q), true);
});

/**
 * ⛔⛔ **THE FLOOD CAP'S HOUR IS A HALF-OPEN WINDOW.** `holdReasonFor` counts
 * deliveries with `n.at > since`, where `since` is exactly one hour before the
 * candidate — so a notification delivered EXACTLY an hour ago has aged out and
 * must not count against the cap. ⚠ The existing cap tests deliver everything at
 * `AT - 1000`, a second ago, which is nowhere near the edge.
 */
test("⚠⚠ a delivery exactly one hour old has aged out of the cap window", () => {
  const HOUR = 60 * 60 * 1000;
  const candidate = notification({ at: AT });
  const opts = (delivered: ReturnType<typeof notification>[]) => ({
    delivered,
    capPerHour: 1,
    quietHours: QuietHoursSchema.parse({}),
    cadence: "immediate" as const,
  });
  assert.equal(
    holdReasonFor(candidate, opts([notification({ at: AT - HOUR })])),
    null,
    "a delivery exactly an hour old was still counted against the cap",
  );
  // The control: one millisecond inside the window DOES count.
  assert.equal(holdReasonFor(candidate, opts([notification({ at: AT - HOUR + 1 })])), "cap");
});

/**
 * ⛔⛔ **`view` AND `filter` BOTH RANK 2, SO THEY TIE — AND ON A TIE THE FIRST
 * SUBSCRIPTION WINS.** The existing cadence tests pit a row against a sheet
 * (3 against 1) and a stated cadence against an inherited one, so no two covering
 * subscriptions are ever of EQUAL specificity and the tie-break is never
 * exercised. `r > best.rank` keeps the first; `>=` would silently hand the
 * decision to whichever subscription happens to be later in the array — an order
 * nothing about §13.5 makes meaningful.
 */
test("⚠⚠ §13.5 — on a tie of equal specificity the FIRST covering subscription wins", () => {
  const viewSub = sub({
    target: { kind: "view", viewId: "viw_aaaaaaaaaaaaaaaaaaaaaa" },
    cadence: "daily",
  });
  const filterSub = sub({
    id: "sub_bbbbbbbbbbbbbbbbbbbbbb",
    target: { kind: "filter", filter: { combinator: "and", conditions: [] } },
    cadence: "weekly",
  });
  assert.equal(cadenceFor("off", ROW, [viewSub, filterSub], matchAll), "daily", "a later equal-rank subscription overrode an earlier one");
  // Reversed, the other one wins — which is what makes the assertion above about
  // ORDER rather than about `daily` being preferred to `weekly`.
  assert.equal(cadenceFor("off", ROW, [filterSub, viewSub], matchAll), "weekly");
});
