import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SERVER_WEBHOOK_EVENTS,
  createCloudBillingCheckout,
  createCloudBillingPortal,
  createCloudProject,
  deleteCloudProject,
  describeWebhookEvent,
  fetchCloudMe,
  fetchCloudOrg,
  fetchCloudProjectLinks,
  fetchCloudProjects,
  isCloudOrgOwner,
  isKnownWebhookEvent,
  parseSseBuffer,
  subscribeCloudNotifications,
  updateCloudOrg,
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

test("Cloud v0.1.0 hub links, org/project CRUD, billing URLs, and webhook event registry", async () => {
  // /cloud/me merges top-level org and links
  const me = await fetchCloudMe("https://cloud.example.com", "ams_owner", async () =>
    new Response(
      JSON.stringify({
        user: { id: "u1", email: "owner@example.com" },
        org: { id: "org_1", name: "Canal Studio", defaultRole: "owner" },
        links: [{ kind: "sequence_room", label: "Main", openUrl: "amalgative://open?kind=sequence_room&id=r1", webOpenUrl: "https://cloud.example.com/open/resource?kind=sequence_room&id=r1" }],
      }),
      { status: 200 },
    ),
  );
  assert.ok("ok" in me && me.ok);
  assert.equal(isCloudOrgOwner(me.profile), true);
  assert.equal(me.profile.links?.[0]?.openUrl, "amalgative://open?kind=sequence_room&id=r1");
  assert.equal(isCloudOrgOwner({ org: { defaultRole: "member" } }), false);

  // /cloud/projects/:id/links
  const links = await fetchCloudProjectLinks("https://cloud.example.com", "ams_owner", "proj/1", async (url) => {
    assert.equal(String(url), "https://cloud.example.com/cloud/projects/proj%2F1/links");
    return new Response(
      JSON.stringify({
        links: [
          { id: "l1", kind: "draft_space", label: "Plans", openUrl: "amalgative://open?kind=draft_space&id=d1", webOpenUrl: "https://cloud.example.com/open/resource?kind=draft_space&id=d1" },
        ],
      }),
      { status: 200 },
    );
  });
  assert.ok("ok" in links && links.ok);
  assert.equal(links.links[0]?.webOpenUrl, "https://cloud.example.com/open/resource?kind=draft_space&id=d1");

  // /cloud/org GET & PATCH
  const org = await fetchCloudOrg("https://cloud.example.com", "ams_owner", async (url, init) => {
    assert.equal(String(url), "https://cloud.example.com/cloud/org");
    assert.equal(init?.method, "GET");
    return new Response(JSON.stringify({ org: { id: "org_1", name: "Canal Studio", plan: "studio", defaultRole: "owner" } }), { status: 200 });
  });
  assert.ok("ok" in org && org.ok && org.org.plan === "studio");

  const orgUpd = await updateCloudOrg("https://cloud.example.com", "ams_owner", { name: "Canal Architects" }, async (url, init) => {
    assert.equal(String(url), "https://cloud.example.com/cloud/org");
    assert.equal(init?.method, "PATCH");
    return new Response(JSON.stringify({ org: { id: "org_1", name: "Canal Architects", defaultRole: "owner" } }), { status: 200 });
  });
  assert.ok("ok" in orgUpd && orgUpd.ok && orgUpd.org.name === "Canal Architects");

  // /cloud/projects POST & DELETE
  const created = await createCloudProject("https://cloud.example.com", "ams_owner", { name: "Mesa Civic" }, async (url, init) => {
    assert.equal(String(url), "https://cloud.example.com/cloud/projects");
    assert.equal(init?.method, "POST");
    return new Response(JSON.stringify({ project: { id: "p_new", name: "Mesa Civic" } }), { status: 201 });
  });
  assert.ok("ok" in created && created.ok && created.project.id === "p_new");

  const del = await deleteCloudProject("https://cloud.example.com", "ams_owner", "p_new", async (url, init) => {
    assert.equal(String(url), "https://cloud.example.com/cloud/projects/p_new");
    assert.equal(init?.method, "DELETE");
    return new Response(null, { status: 204 });
  });
  assert.ok("ok" in del && del.deleted);

  // /cloud/billing/checkout & portal (including rejecting unsafe non-HTTP URLs)
  const checkout = await createCloudBillingCheckout("https://cloud.example.com", "ams_owner", { plan: "studio" }, async (url) => {
    assert.equal(String(url), "https://cloud.example.com/cloud/billing/checkout");
    return new Response(JSON.stringify({ url: "https://billing.example.com/checkout/cs_123" }), { status: 200 });
  });
  assert.ok("ok" in checkout && checkout.url === "https://billing.example.com/checkout/cs_123");

  const badPortal = await createCloudBillingPortal("https://cloud.example.com", "ams_owner", {}, async () =>
    new Response(JSON.stringify({ url: "javascript:alert(1)" }), { status: 200 }),
  );
  assert.ok("error" in badPortal);

  // Server v0.2.13–v0.2.19 outbound webhook events
  assert.equal(SERVER_WEBHOOK_EVENTS.length, 12);
  assert.equal(isKnownWebhookEvent("record.synced"), true);
  assert.equal(isKnownWebhookEvent("record.portal.opened"), true);
  assert.equal(isKnownWebhookEvent("record.portal.revoked"), true);
  assert.equal(isKnownWebhookEvent("mailshare.revoked"), true);
  assert.equal(isKnownWebhookEvent("service.toggled"), true);
  for (const ev of SERVER_WEBHOOK_EVENTS) {
    assert.equal(isKnownWebhookEvent(ev), true);
    assert.notEqual(describeWebhookEvent(ev), ev);
  }
  assert.equal(isKnownWebhookEvent("custom.unknown"), false);
  assert.equal(describeWebhookEvent("custom.unknown"), "custom.unknown");

  // SSE fallback title for webhook event
  const encoder = new TextEncoder();
  const hookEvents: CloudNotificationEvent[] = [];
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      ctrl.enqueue(encoder.encode('event: signrequest.completed\ndata: {"body":"Permit signed"}\n\n'));
      ctrl.enqueue(encoder.encode('event: record.synced\ndata: {"body":"Job 42 synced"}\n\n'));
      ctrl.enqueue(encoder.encode('event: record.portal.opened\ndata: {"body":"Portal viewed"}\n\n'));
      ctrl.enqueue(encoder.encode('event: record.portal.revoked\ndata: {"body":"Portal revoked"}\n\n'));
      ctrl.close();
    },
  });
  const handle = subscribeCloudNotifications(
    "https://cloud.example.com",
    "ams_owner",
    { onEvent: (e) => hookEvents.push(e) },
    { fetcher: async () => new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }) },
  );
  await new Promise((r) => setTimeout(r, 30));
  handle.close();
  assert.equal(hookEvents[0]?.title, "Signature request completed");
  assert.equal(hookEvents[1]?.title, "Record workspace synced");
  assert.equal(hookEvents[2]?.title, "Record portal link opened");
  assert.equal(hookEvents[3]?.title, "Record portal link revoked");
});
