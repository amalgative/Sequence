/**
 * The MCP bridge — the socket an AI client drives this product through.
 *
 * ⚠⚠ **Every export here was invisible to the whole suite until 2026-09-02.** The
 * corrected symbol-reach scan (one that follows re-exports) reported
 * `startMcpBridge`, `stopMcpBridge` and `isMcpBridgeConnected` as named by NO test
 * anywhere — 3 of 3, the only module in `conductor/` in that state. Its sole callers
 * are in `ui/App.tsx`, which nothing mounts.
 *
 * ⚠⚠ **AND THIS IS THE MODULE THAT ALREADY SHIPPED THAT EXACT BUG.**
 * `ui/App.tsx`'s own comment records it: *"`startMcpBridge` had never been called…
 * a switch wired to nothing"*, and `state/historyStore.ts` cites it by name as the
 * class this repository keeps producing. The fix wired it up; nothing then guarded
 * the behaviour behind it.
 *
 * ⚠ **What arrives on this socket is a request to run a CONDUCTOR ACTION** — the same
 * schema-validated actions the GUI dispatches, all 196 of them, driven by a separate
 * process. So the frame guard and the consent path are the assertions that matter
 * here; the happy path is the least interesting thing in the file.
 *
 * ⚠ The module holds `socket`, `currentUrl` and a reconnect timer as MODULE state, so
 * every test stops the bridge afterwards. `WebSocket` and the timer functions are
 * globals here rather than injected — unlike `sync/transport.ts`, which takes both —
 * so they are stubbed.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { isMcpBridgeConnected, startMcpBridge, stopMcpBridge } from "./mcpBridge";
/**
 * ⚠⚠ **Imported for the REGISTRATION, and the first draft of this file left it out.**
 * `mcpBridge` takes the conductor from `./conductor`, which is an EMPTY registry
 * until `./actions` is imported and fills it. Without this line the manifest is `[]`
 * and — far worse — the guarded-action test below passed for the wrong reason:
 * `publish.link` came back `ok: false` because it was *unknown*, not because its
 * guard refused it. **A security test that passes because the subject does not exist
 * is the emptiest kind of green**, so the assertions there now name the refusal.
 */
import { conductor } from "./actions";

const URL_A = "ws://127.0.0.1:7391";

/** A socket whose lifecycle the test drives, recording what was sent. */
class FakeSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static made: FakeSocket[] = [];
  readonly url: string;
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeSocket.made.push(this);
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.closed = true;
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }
  /** Pretend the server accepted the connection. */
  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  /** Pretend the MCP server sent a frame; resolves once the handler settles. */
  async deliver(frame: unknown): Promise<void> {
    this.onmessage?.({ data: JSON.stringify(frame) });
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
  }
}

/**
 * Scheduled reconnects, captured rather than run.
 *
 * ⚠ The callback is kept as well as the delay so a test can DRIVE a reconnect —
 * needed for the stale-socket cases below, which only exist once a second socket has
 * replaced the first.
 */
let scheduled: { ms: number; fn: () => void }[] = [];

function harness(): { sockets: FakeSocket[]; restore: () => void } {
  const realWs = globalThis.WebSocket;
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  FakeSocket.made = [];
  scheduled = [];
  (globalThis as { WebSocket: unknown }).WebSocket = FakeSocket;
  (globalThis as { setTimeout: unknown }).setTimeout = ((fn: () => void, ms: number) => {
    scheduled.push({ ms, fn });
    return { fn } as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout;
  (globalThis as { clearTimeout: unknown }).clearTimeout = (() => {}) as unknown as typeof clearTimeout;
  return {
    sockets: FakeSocket.made,
    restore: () => {
      (globalThis as { WebSocket: unknown }).WebSocket = realWs;
      (globalThis as { setTimeout: unknown }).setTimeout = realSet;
      (globalThis as { clearTimeout: unknown }).clearTimeout = realClear;
    },
  };
}

test("⚠ the bridge dials the configured url and publishes the tool manifest on open", () => {
  const h = harness();
  try {
    startMcpBridge(URL_A);
    assert.equal(h.sockets.length, 1, "no socket was opened");
    assert.equal(h.sockets[0]!.url, URL_A);
    h.sockets[0]!.open();
    const manifest = h.sockets[0]!.sent.find((f) => f.t === "manifest");
    assert.ok(manifest, "no manifest was published on open");
    assert.ok(Array.isArray(manifest.tools) && manifest.tools.length > 0, "the manifest carried no tools");
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠⚠ STOPPING the bridge does not reconnect — the switch means off", () => {
  /**
   * The property: turning the bridge off in Settings must not dial straight back —
   * an opt-in AI bridge that says OFF and stays connected is the `collab.connect`
   * mistake this repository already had to correct once, and no surface would show it.
   *
   * ⚠⚠ **`stopMcpBridge` guards this TWICE, and the first draft of this comment
   * said only one line did it.** It claimed `socket.onclose = null` was "the whole
   * of it". It is not: `currentUrl = null` runs first, and `onclose` reads
   * `if (currentUrl === url) scheduleReconnect(url)`, so a null url stops the retry
   * on its own. **Measured by break-test, not read:** removing `onclose = null`
   * alone still does not reconnect; removing `currentUrl = null` alone still does
   * not reconnect; **removing BOTH does**, and that is what this test catches.
   *
   * ⚠ So each line is individually an EQUIVALENT mutation and neither is "the
   * mechanism" — the two are belt and braces. ⛔ **Do not delete one as dead code
   * because a test still passes without it.** That reasoning is what makes a
   * redundant safety pair decay into a single point of failure, one commit at a
   * time. The test pins the PROPERTY; the redundancy is deliberate.
   */
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    scheduled.length = 0;

    stopMcpBridge();

    assert.equal(h.sockets[0]!.closed, true, "the socket was left open");
    assert.deepEqual(scheduled, [], "stopping the bridge scheduled a reconnect");
    assert.equal(isMcpBridgeConnected(), false);
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠ a connection DROPPED by the server does schedule a reconnect — the control", () => {
  // Without this, a `stopMcpBridge` that had broken reconnection entirely would pass
  // the test above. An enabled bridge whose server restarts must come back.
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    scheduled.length = 0;
    h.sockets[0]!.onclose?.(); // the server went away; we did not ask it to
    assert.equal(scheduled.length, 1, "an enabled bridge did not retry after a drop");
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠ a dispatch frame is answered with a result carrying the SAME id", async () => {
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    // An action that does not exist: the plumbing is what is under test, and this
    // reaches no product state.
    await h.sockets[0]!.deliver({ t: "dispatch", id: "req-1", name: "no.such.action" });
    const result = h.sockets[0]!.sent.find((f) => f.t === "result");
    assert.ok(result, "a dispatch went unanswered");
    assert.equal(result.id, "req-1", "the reply did not carry the request's id");
    assert.equal(result.ok, false);
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠⚠ a GUARDED action is REFUSED — the bridge dispatches with no consent", async () => {
  /**
   * ⚠⚠ **§3.1, and the reason this test is the important one in the file.**
   * `mcpBridge` calls `conductor.dispatch(name, params)` with **no `ctx`**, so
   * `ctx?.consent` is undefined and every guarded action is refused. That is what
   * stops an AI client publishing a link or levelling a programme with nobody
   * asked. Passing a context with `consent: true` here — the obvious "fix" for a
   * refusal somebody finds inconvenient — would hand an external process the
   * irreversible actions a person is meant to confirm.
   *
   * ⚠ `publish.link` carries `guard: "confirm"` and publishes OUTWARD.
   */
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    // ⚠⚠ The control FIRST: the action must actually exist, or the refusal below
    // proves nothing. This is what the first draft of this test got wrong.
    assert.ok(
      conductor.manifest().some((t) => t.name === "publish.link"),
      "`publish.link` is not registered — the refusal below would be an 'Unknown action', not a guard",
    );

    await h.sockets[0]!.deliver({ t: "dispatch", id: "req-2", name: "publish.link", params: {} });
    const result = h.sockets[0]!.sent.find((f) => f.t === "result");
    assert.ok(result, "the guarded dispatch went unanswered");
    assert.equal(result.ok, false, "a guarded action ran for an MCP client with no consent");
    // …and refused BY THE GUARD, naming what it would take to proceed.
    assert.match(String(result.error), /human approval|consent/i, `refused for the wrong reason: ${result.error}`);
    assert.doesNotMatch(String(result.error), /Unknown action/i, "the action was not registered at all");
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠⚠ a frame that is not a well-formed dispatch runs NOTHING", async () => {
  // The guard is `msg.t !== "dispatch" || typeof msg.id !== "string" || typeof
  // msg.name !== "string"`. Anything reaching `conductor.dispatch` past it is a
  // separate process executing a product action, so each clause is asserted.
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    for (const frame of [
      { t: "manifest", id: "x", name: "no.such.action" }, // wrong discriminator
      { id: "x", name: "no.such.action" }, // no discriminator
      { t: "dispatch", name: "no.such.action" }, // no id
      { t: "dispatch", id: 7, name: "no.such.action" }, // id not a string
      { t: "dispatch", id: "x" }, // no name
      { t: "dispatch", id: "x", name: 7 }, // name not a string
    ]) {
      await h.sockets[0]!.deliver(frame);
    }
    assert.deepEqual(
      h.sockets[0]!.sent.filter((f) => f.t === "result"),
      [],
      "a malformed frame reached the conductor",
    );
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠ unparseable data is ignored rather than throwing into the socket handler", async () => {
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    h.sockets[0]!.onmessage?.({ data: "{not json" });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(h.sockets[0]!.sent.filter((f) => f.t === "result"), []);
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠ starting on the SAME url twice does not open a second socket", () => {
  // Idempotent by its docblock. A second socket would publish a second manifest and
  // leave one of them answering dispatches nobody is reading.
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    startMcpBridge(URL_A);
    assert.equal(h.sockets.length, 1, "a duplicate socket was opened for the same url");
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠ retargeting to a NEW url closes the old socket and opens one there", () => {
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    startMcpBridge("ws://127.0.0.1:7392");
    assert.equal(h.sockets.length, 2, "no socket was opened for the new url");
    assert.equal(h.sockets[0]!.closed, true, "the old socket was left open");
    assert.equal(h.sockets[1]!.url, "ws://127.0.0.1:7392");
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

// ---------------------------------------------------------------------------
// ⚠⚠ FOUR SURVIVORS OF THE 2026-09-02 SWEEP, ALL IN THE TESTS ABOVE
//
// The sweep of `conductor/` returned 4 of 18 here, and every one was a gap in the
// tests written the same morning rather than in old code. They share a shape worth
// naming: **the tests asserted the states they had set up, and never the state's
// opposite.** `isMcpBridgeConnected` was asserted FALSE after a stop and never TRUE
// while open; the backoff's delays were recorded and never read.
// ---------------------------------------------------------------------------

test("⚠⚠ the bridge reports CONNECTED while the socket is open", () => {
  // `isMcpBridgeConnected` was only ever asserted false. `socket != null` short-
  // circuits once the socket is gone, so inverting `readyState === OPEN` changed
  // nothing any test looked at — a status readout stuck on "disconnected" while the
  // bridge is live, or the reverse.
  const h = harness();
  try {
    startMcpBridge(URL_A);
    assert.equal(isMcpBridgeConnected(), false, "connected before the socket opened");
    h.sockets[0]!.open();
    assert.equal(isMcpBridgeConnected(), true, "an open socket reported as disconnected");
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠⚠ the reconnect backoff DOUBLES and is capped at 15s", () => {
  /**
   * `backoffMs = Math.min(backoffMs * 2, 15000)` survived as `Math.max`, which makes
   * the second delay 15s instead of 2s and every one after it 15s — a bridge that
   * takes a quarter of a minute to notice a server that came back a second later.
   * ⚠ The delays were being RECORDED by the harness and never read, which is why
   * both the doubling and the cap were invisible.
   *
   * ⚠ Asserted AT the cap: the sequence is 1s, 2s, 4s, 8s, 15s — the fifth is where
   * `Math.min` first bites (16000 → 15000), so a test that stopped at the fourth
   * would measure the doubling and never the cap.
   */
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    scheduled.length = 0;

    // ⚠ The scheduler is stubbed to RECORD rather than run, so no new socket appears.
    // Firing `onclose` again is therefore the honest way to drive successive retries:
    // `currentUrl` is still set, so each one schedules at the current backoff.
    for (let i = 0; i < 5; i++) h.sockets[0]!.onclose?.();

    assert.deepEqual(
      scheduled.map((s) => s.ms),
      [1000, 2000, 4000, 8000, 15000],
      "the retry backoff does not double, or is not capped at 15s",
    );
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠ the backoff RESETS once a connection succeeds", () => {
  // Otherwise a bridge that had been retrying for a while keeps a 15s delay after a
  // good connection, and the next blip costs a quarter of a minute for no reason.
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    for (let i = 0; i < 3; i++) h.sockets[0]!.onclose?.();
    h.sockets[0]!.open(); // the server came back
    scheduled.length = 0;
    h.sockets[0]!.onclose?.();
    assert.deepEqual(scheduled.map((s) => s.ms), [1000], "the backoff did not reset after a successful connect");
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

// ---------------------------------------------------------------------------
// ⚠⚠ THE STALE SOCKET — a reply must not go out on a connection that has moved on
//
// Both remaining survivors of the 2026-09-02 sweep live here, and both need a state
// no earlier test could reach: a SECOND socket exists and the first has not finished
// going away. `conductor.dispatch` is awaited, so the socket really can be replaced
// between a request arriving and its answer being ready.
// ---------------------------------------------------------------------------

/** Drop the live socket and run the scheduled retry, returning the replacement. */
function reconnect(h: { sockets: FakeSocket[] }): FakeSocket {
  const old = h.sockets.at(-1)!;
  old.onclose?.();
  scheduled.at(-1)!.fn();
  const next = h.sockets.at(-1)!;
  assert.notEqual(next, old, "the retry did not produce a new socket");
  return next;
}

test("⚠⚠ a reply is NOT sent on a socket that has been replaced", async () => {
  /**
   * `if (socket === ws && ws.readyState === WebSocket.OPEN)` survived as `||`, which
   * answers on ANY socket that still reads open — including the one the bridge has
   * already moved off. The MCP server would receive a result for a request on a
   * connection it has abandoned, and the live connection would never get its answer.
   *
   * ⚠ The old socket is forced back to OPEN because that is the real state a closing
   * WebSocket passes through: `close()` is not instantaneous, and `readyState` is
   * CLOSING before CLOSED. Only `socket === ws` distinguishes the two sockets.
   */
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    const stale = h.sockets[0]!;
    const live = reconnect(h);
    live.open();
    stale.readyState = FakeSocket.OPEN; // still winding down, not yet CLOSED

    await stale.deliver({ t: "dispatch", id: "req-stale", name: "no.such.action" });

    assert.deepEqual(
      stale.sent.filter((f) => f.t === "result"),
      [],
      "a result was sent on the socket the bridge had already replaced",
    );
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠ the LIVE socket still gets its answer — the control", async () => {
  // Without this, a bridge that had stopped replying at all would pass the test above.
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    const live = reconnect(h);
    live.open();
    await live.deliver({ t: "dispatch", id: "req-live", name: "no.such.action" });
    assert.equal(live.sent.filter((f) => f.t === "result").length, 1, "the live socket got no answer");
  } finally {
    stopMcpBridge();
    h.restore();
  }
});

test("⚠⚠ a late close from the OLD socket does not disconnect the live one", () => {
  /**
   * `if (socket === ws) socket = null` survived as `!==`, which makes a stale socket's
   * close event null out the CURRENT one — the bridge reports disconnected and stops
   * answering while its connection is open and fine.
   *
   * ⚠ A conforming WebSocket fires `onclose` once, so this is defensive rather than a
   * bug anyone has seen. **It is the UNREACHABLE kind of guard, not a redundant one**:
   * the module cannot verify that the socket it was handed conforms, and the cost of
   * being wrong is a live bridge that silently stops replying. It stays, and this
   * pins it.
   */
  const h = harness();
  try {
    startMcpBridge(URL_A);
    h.sockets[0]!.open();
    const stale = h.sockets[0]!;
    const live = reconnect(h);
    live.open();
    assert.equal(isMcpBridgeConnected(), true, "the control — the replacement is connected");

    stale.onclose?.(); // the old socket finally reports what we already handled

    assert.equal(isMcpBridgeConnected(), true, "a stale socket's close disconnected the live bridge");
  } finally {
    stopMcpBridge();
    h.restore();
  }
});
