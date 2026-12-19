import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fetchCloudMe,
  fetchCloudProjects,
  parseSseBuffer,
  subscribeCloudNotifications,
  type CloudNotificationEvent,
} from "./cloudClient";

test("fetchCloudMe validates session token and parses user profile", async () => {
  const missing = await fetchCloudMe("https://cloud.example.com", "");
  assert.ok("error" in missing);

  let seenAuth = "";
  const ok = await fetchCloudMe("https://cloud.example.com", "ams_tok_1", async (url, init) => {
    assert.equal(String(url), "https://cloud.example.com/cloud/me");
    seenAuth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
    return new Response(
      JSON.stringify({ user: { id: "u1", email: "alex@example.com", displayName: "Alex", roles: ["editor"] } }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  assert.equal(seenAuth, "Bearer ams_tok_1");
  assert.ok("ok" in ok && ok.ok);
  assert.equal(ok.profile.identity, "alex@example.com");
  assert.equal(ok.profile.displayName, "Alex");
});

test("fetchCloudProjects normalizes { projects } and reports HTTP errors", async () => {
  const ok = await fetchCloudProjects("wss://cloud.example.com/ws", "ams_tok_2", async (url) => {
    assert.equal(String(url), "https://cloud.example.com/cloud/projects");
    return new Response(
      JSON.stringify({ projects: [{ id: "p1", name: "Canal Branch Library", role: "owner" }, { projectId: "p2", title: "Civic Plaza" }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  assert.ok("ok" in ok && ok.ok);
  assert.equal(ok.projects.length, 2);
  assert.equal(ok.projects[0]?.name, "Canal Branch Library");
  assert.equal(ok.projects[1]?.id, "p2");

  const denied = await fetchCloudProjects("https://cloud.example.com", "ams_bad", async () =>
    new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
  );
  assert.ok("error" in denied && denied.error.includes("HTTP 401"));
});

test("parseSseBuffer handles comments, ids, multiline data, and partial trailing frames", () => {
  const chunk1 = ": keepalive\n\nid: 7\nevent: mention\ndata: {\"title\":\"Pin review\",\ndata: \"body\":\"Check stair\"}\n\nevent: ping\ndata: partial";
  const p1 = parseSseBuffer(chunk1);
  assert.equal(p1.events.length, 1);
  assert.equal(p1.events[0]?.id, "7");
  assert.equal(p1.events[0]?.event, "mention");
  assert.equal(p1.events[0]?.data, '{"title":"Pin review",\n"body":"Check stair"}');
  assert.equal(p1.rest, "event: ping\ndata: partial");

  const p2 = parseSseBuffer(p1.rest + "\n\n");
  assert.equal(p2.events.length, 1);
  assert.equal(p2.events[0]?.event, "ping");
  assert.equal(p2.rest, "");
});

test("subscribeCloudNotifications streams SSE frames and aborts cleanly on close", async () => {
  const encoder = new TextEncoder();
  const received: CloudNotificationEvent[] = [];
  const statuses: string[] = [];

  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      ctrl.enqueue(encoder.encode('id: n1\nevent: notification\ndata: {"title":"New comment","message":"Updated lobby"}\n\n'));
      ctrl.close();
    },
  });

  const handle = subscribeCloudNotifications(
    "https://cloud.example.com",
    "ams_live_1",
    {
      onEvent: (e) => received.push(e),
      onStatus: (s) => statuses.push(s),
    },
    {
      fetcher: async (url, init) => {
        assert.equal(String(url), "https://cloud.example.com/cloud/notifications/stream");
        assert.equal((init?.headers as Record<string, string>)?.Accept, "text/event-stream");
        return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
      },
    },
  );

  await new Promise((r) => setTimeout(r, 30));
  handle.close();

  assert.equal(statuses[0], "live");
  assert.equal(received.length, 1);
  assert.equal(received[0]?.id, "n1");
  assert.equal(received[0]?.title, "New comment");
  assert.equal(received[0]?.body, "Updated lobby");
});
