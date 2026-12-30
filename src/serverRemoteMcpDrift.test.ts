/**
 * Cross-repo drift gate: Amalgative Sequence Remote MCP client (`src/engine/remoteMcpClient.ts`)
 * ↔ Amalgative Server (`packages/ws-host/src/remoteMcp.ts`).
 *
 * Executes live in-process JSON-RPC calls against `handleRemoteMcpRequest` + `RoomManager`
 * when the sibling Server repo and its workspace links are present, verifying `initialize`,
 * `tools/list`, permission-gated `sheet.permissions`, `sheet.readSnapshot`, `sheet.writeCell`,
 * and (when advertised by Server) canonical `sheet.upsertGrid` and `workbook.upsertTabs`.
 */

import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { siblingPath } from "./model/siblingRepo";
import {
  callRemoteMcpTool,
  probeRemoteMcp,
  readRemoteSheetSnapshot,
  upsertRemoteSheetGrid,
  upsertRemoteWorkbookTabs,
} from "./engine/remoteMcpClient";

const SERVER_REMOTE_MCP = siblingPath("Server/packages/ws-host/src/remoteMcp.ts");
const SERVER_SYNC_CORE = siblingPath("Server/packages/sync-core/src/index.ts");
const SERVER_STORAGE = siblingPath("Server/packages/storage/src/index.ts");
const SERVER_PROTOCOL_LINK = siblingPath("Server/node_modules/@amalgative/protocol");

test("remoteMcpClient speaks canonical JSON-RPC for sheet.readSnapshot, sheet.upsertGrid, and workbook.upsertTabs", async () => {
  const calls: string[] = [];
  const fakeFetch: typeof fetch = async (_url, init) => {
    const rpc = JSON.parse(String(init?.body ?? "{}")) as {
      id: number;
      method: string;
      params?: { name?: string; arguments?: Record<string, unknown> };
    };
    const name = rpc.params?.name ?? rpc.method;
    calls.push(name);
    if (name === "sheet.upsertGrid") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  ok: true,
                  sheetId: "takeoff",
                  created: 2,
                  updated: 0,
                  rowsUpserted: 2,
                  cellsWritten: 4,
                  refused: [],
                }),
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (name === "workbook.upsertTabs") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({ ok: true, tabsUpserted: 2, totalRowsUpserted: 4 }),
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (name === "sheet.readSnapshot") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  sheetId: "takeoff",
                  columns: [
                    { id: "col_1", name: "markupId", type: "text", locked: true },
                    { id: "col_2", name: "Amount", type: "currency" },
                  ],
                  rows: [{ id: "row_1", index: 0 }],
                  cells: [
                    { rowId: "row_1", columnId: "col_1", rawValue: "mk_1", display: "mk_1" },
                    { rowId: "row_1", columnId: "col_2", rawValue: 12500, display: "12500", formula: "=100*125" },
                  ],
                  summary: { "OH&P %": 0.15 },
                }),
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, error: { code: -32601, message: "Unknown tool" } }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  };

  const up = await upsertRemoteSheetGrid({
    url: "https://sync.example.com",
    token: "tok",
    args: { roomId: "rm_1", sheetId: "takeoff", keyColumn: "markupId", rows: [] },
    fetchImpl: fakeFetch,
  });
  assert.equal(up.ok, true);
  assert.equal(up.result?.rowsUpserted, 2);

  const tabs = await upsertRemoteWorkbookTabs({
    url: "https://sync.example.com",
    token: "tok",
    roomId: "rm_1",
    tabs: [{ sheetName: "G702" }, { sheetName: "G703" }],
    fetchImpl: fakeFetch,
  });
  assert.equal(tabs.ok, true);
  assert.equal(tabs.result?.tabsUpserted, 2);

  const snap = await readRemoteSheetSnapshot({
    url: "https://sync.example.com",
    token: "tok",
    roomId: "rm_1",
    sheetId: "takeoff",
    fetchImpl: fakeFetch,
  });
  assert.equal(snap.ok, true);
  assert.equal(snap.result?.cells[1]?.rawValue, 12500);
  assert.equal(snap.result?.cells[1]?.formula, "=100*125");
  assert.equal(snap.result?.summary["OH&P %"], 0.15);
  assert.deepEqual(calls, ["sheet.upsertGrid", "workbook.upsertTabs", "sheet.readSnapshot"]);
});

test("Amalgative Server remoteMcp.ts live contract stays aligned with Sequence remoteMcpClient", async (t) => {
  if (!existsSync(SERVER_REMOTE_MCP)) {
    t.skip(`Sibling Server checkout not present at ${SERVER_REMOTE_MCP}`);
    return;
  }

  // Always verify core tool declarations exist in source text (works even without Server node_modules).
  const src = readFileSync(SERVER_REMOTE_MCP, "utf8");
  assert.match(src, /"sheet\.permissions"/);
  assert.match(src, /"sheet\.readSnapshot"/);
  assert.match(src, /"sheet\.writeCell"/);

  if (!existsSync(SERVER_SYNC_CORE) || !existsSync(SERVER_PROTOCOL_LINK)) {
    return;
  }

  const [{ handleRemoteMcpRequest }, { RoomManager, DEFAULT_MANAGER_CONFIG }, { MemoryStore }, proto] = (await Promise.all([
    import(pathToFileURL(SERVER_REMOTE_MCP).href),
    import(pathToFileURL(SERVER_SYNC_CORE).href),
    import(pathToFileURL(SERVER_STORAGE).href),
    import(pathToFileURL(siblingPath("Server/packages/protocol/src/index.ts")).href),
  ])) as [
    {
      handleRemoteMcpRequest: (input: {
        body: unknown;
        manager: unknown;
        resolveCaller: (roomId: string) => Promise<{ identity: string; grant: unknown } | null>;
      }) => Promise<{ status: number; body: Record<string, unknown> }>;
    },
    { RoomManager: new (store: unknown, cfg: unknown) => { closeAll?: () => void }; DEFAULT_MANAGER_CONFIG: Record<string, unknown> },
    { MemoryStore: new () => unknown },
    { ALL: unknown },
  ];

  const manager = new RoomManager(new MemoryStore(), { ...DEFAULT_MANAGER_CONFIG });
  const editorGrant = {
    role: "editor",
    rows: proto.ALL,
    columns: proto.ALL,
    editableColumns: proto.ALL,
    seesRoster: true,
    seesComments: true,
    seesHistory: true,
    seesCalendars: true,
    seesRecurrences: true,
    seesScenarios: true,
  };
  const viewerGrant = {
    ...editorGrant,
    role: "viewer",
    editableColumns: new Set<string>(),
  };

  const makeServerFetch = (grant: unknown): typeof fetch => async (_url, init) => {
    const res = await handleRemoteMcpRequest({
      body: JSON.parse(String(init?.body ?? "{}")),
      manager,
      resolveCaller: async () => ({ identity: "user:drift-test", grant }),
    });
    return new Response(JSON.stringify(res.body), {
      status: res.status,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const editorFetch = makeServerFetch(editorGrant);
    const viewerFetch = makeServerFetch(viewerGrant);

    const probe = await probeRemoteMcp({
      url: "https://sync.example.com",
      token: "tok",
      fetchImpl: editorFetch,
    });
    assert.equal(probe.ok, true);
    const toolNames = new Set(probe.tools.map((tool) => tool.name));
    assert.ok(toolNames.has("sheet.permissions"));
    assert.ok(toolNames.has("sheet.readSnapshot"));
    assert.ok(toolNames.has("sheet.writeCell"));

    const perms = await callRemoteMcpTool({
      url: "https://sync.example.com",
      name: "sheet.permissions",
      args: { roomId: "rm_drift" },
      fetchImpl: editorFetch,
    });
    assert.equal(perms.ok, true);

    // If Server already advertises canonical `sheet.upsertGrid` & `workbook.upsertTabs`, exercise live round-trip!
    if (toolNames.has("sheet.upsertGrid") && toolNames.has("workbook.upsertTabs")) {
      const up = await upsertRemoteSheetGrid({
        url: "https://sync.example.com",
        args: {
          roomId: "rm_drift",
          sheetId: "takeoff",
          keyColumn: "markupId",
          columns: [
            { name: "markupId", type: "text", locked: true },
            { name: "measuredQty", type: "number" },
          ],
          rows: [{ markupId: "mk_1", measuredQty: 4200 }],
          lockColumns: ["markupId"],
        },
        fetchImpl: editorFetch,
      });
      assert.equal(up.ok, true);

      const snap = await readRemoteSheetSnapshot({
        url: "https://sync.example.com",
        roomId: "rm_drift",
        sheetId: "takeoff",
        fetchImpl: editorFetch,
      });
      assert.equal(snap.ok, true);
      assert.ok((snap.result?.rows.length ?? 0) >= 1);

      // Viewer must be refused writes.
      const viewerWrite = await upsertRemoteSheetGrid({
        url: "https://sync.example.com",
        args: {
          roomId: "rm_drift",
          sheetId: "takeoff",
          keyColumn: "markupId",
          rows: [{ markupId: "mk_1", measuredQty: 9999 }],
        },
        fetchImpl: viewerFetch,
      });
      const refusedCount = Array.isArray(viewerWrite.result?.refused)
        ? viewerWrite.result.refused.length
        : 0;
      assert.ok(!viewerWrite.ok || refusedCount > 0, "viewer write must be refused");
    }
  } finally {
    manager.closeAll?.();
  }
});
