import { test } from "node:test";
import assert from "node:assert/strict";
import { discoverLanServers } from "./lanDiscovery";

test("discoverLanServers merges mDNS results with verified loopback probes and deduplicates", async () => {
  const results = await discoverLanServers({
    desktopScan: async () => [
      { url: "http://203.0.113.42:8788/", name: "Studio Server", version: "0.2.14", pki: true },
      { url: "http://127.0.0.1:8788", name: "Local Studio", version: "0.2.14", pki: false },
    ],
    fetcher: async (url) => {
      if (String(url).startsWith("http://127.0.0.1:8788/info")) {
        return new Response(JSON.stringify({ name: "Amalgative Server", version: "0.2.14", rooms: 3 }), { status: 200 });
      }
      if (String(url).startsWith("http://localhost:8788/info")) {
        return new Response(JSON.stringify({ title: "Not Amalgative" }), { status: 200 });
      }
      throw new Error("unreachable");
    },
  });

  assert.equal(results.length, 2);
  assert.equal(results[0]!.url, "http://127.0.0.1:8788");
  assert.equal(results[0]!.source, "mdns");
  assert.equal(results[1]!.url, "http://203.0.113.42:8788");
  assert.equal(results[1]!.pki, true);
});

test("discoverLanServers ignores non-Amalgative responses and unreachable probes gracefully", async () => {
  const results = await discoverLanServers({
    probeUrls: ["http://127.0.0.1:8788", "http://127.0.0.1:9999"],
    fetcher: async (url) => {
      if (String(url).includes("8788")) {
        return new Response(JSON.stringify({ hello: "world" }), { status: 200 });
      }
      throw new Error("ECONNREFUSED");
    },
  });
  assert.deepEqual(results, []);
});
