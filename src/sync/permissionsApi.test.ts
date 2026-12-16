/**
 * Delivering the permission model — `docs/hosting.md` §4a's client half.
 *
 * ⚠ The assertions that matter here are about DIRECTION and about what is never
 * sent, not about the happy path. Sequence authors and the server resolves; a client
 * that pushed an answer instead of a rule would be deciding what other people may
 * see.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { listWorkspaceSheets, pullPermissionModel, pushPermissionModel } from "./permissionsApi";
import type { ServerAdminDeps } from "./serverAdmin";
import type { Assignment, DynamicView } from "../model/permissions";

const DEPS: ServerAdminDeps = { serverUrl: "ws://127.0.0.1:8787", adminToken: "adm" };

const assignment = (): Assignment => ({
  id: "asg_1" as Assignment["id"],
  principal: { kind: "user", id: "ann@x" },
  role: "editor",
  scope: "workspace",
  objectId: "",
});

function fake(response: { ok?: boolean; status?: number; json?: () => Promise<unknown> }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return {
      ok: response.ok ?? true,
      status: response.status ?? 200,
      json: response.json ?? (async () => ({})),
    } as Response;
  };
  return { calls, fetcher };
}

test("a push sends the MODEL to the right route with the admin token", async () => {
  const { calls, fetcher } = fake({
    json: async () => ({ workspaceId: "wsp_server", assignments: 1, groups: 0, dynamicViews: 0 }),
  });
  const out = await pushPermissionModel({ ...DEPS, fetcher }, { assignments: [assignment()], dynamicViews: [] });
  assert.deepEqual(out, { workspaceId: "wsp_server", assignments: 1, groups: 0, dynamicViews: 0 });
  assert.equal(calls[0]!.url, "http://127.0.0.1:8787/admin/permissions");
  assert.equal(calls[0]!.init.method, "PUT");
  assert.equal((calls[0]!.init.headers as Record<string, string>)["authorization"], "Bearer adm");
});

test("⚠⚠ a push never carries a resolved GRANT — only the rules", async () => {
  // The direction `../CLAUDE.md`'s fifth coupling fixes. A client pushing "what Ann
  // may see" is a client deciding what other people may see; what crosses the
  // boundary is the rules, and the answer never does.
  const { calls, fetcher } = fake({ json: async () => ({ workspaceId: "w", assignments: 0, groups: 0, dynamicViews: 0 }) });
  await pushPermissionModel({ ...DEPS, fetcher }, { assignments: [assignment()], dynamicViews: [] });
  const body = JSON.parse(String(calls[0]!.init.body));
  assert.deepEqual(Object.keys(body).sort(), ["assignments", "dynamicViews", "groups", "workspaceId"]);
  for (const forbidden of ["grant", "grants", "allow", "rows", "resolved", "editableColumns"]) {
    assert.equal(forbidden in body, false, `a resolved ${forbidden} went over the wire`);
  }
  // The rules themselves are intact.
  assert.equal(body.assignments[0].principal.id, "ann@x");
});

test("⚠ `groups` is always PRESENT, even though this product has none yet", async () => {
  // The model is replaced whole, so an omitted key and an empty list mean the same
  // thing today. They stop meaning the same thing the moment groups exist, and a
  // key that is always sent is the version of this code that fails loudly rather
  // than silently deleting every group on the server.
  const { calls, fetcher } = fake({ json: async () => ({ workspaceId: "w", assignments: 0, groups: 0, dynamicViews: 0 }) });
  await pushPermissionModel({ ...DEPS, fetcher }, { assignments: [], dynamicViews: [] });
  const body = JSON.parse(String(calls[0]!.init.body));
  assert.deepEqual(body.groups, []);
});

test("⚠ the workspace id is sent EMPTY — this side does not get to choose one", async () => {
  const { calls, fetcher } = fake({ json: async () => ({ workspaceId: "w", assignments: 0, groups: 0, dynamicViews: 0 }) });
  await pushPermissionModel({ ...DEPS, fetcher }, { assignments: [], dynamicViews: [] });
  assert.equal(JSON.parse(String(calls[0]!.init.body)).workspaceId, "");
});

test("⚠ a dynamic view travels whole — its filter is what the server evaluates", async () => {
  /**
   * ⚠⚠ **This fixture named three fields `DynamicView` does not have**, and the
   * `as DynamicView` cast is what let it through: `columns` and `filter` for what are
   * really `columnIds` and `rows`, with `match` for `combinator`. The assertion below
   * then checked `sent.filter…` — a key no real view carries — so the test passed
   * while verifying a shape the product has never produced.
   *
   * Found on 2026-07-31 the moment test files were typechecked at all. It is the
   * exact failure `HANDOFF.md` predicted for this hole, and the reason the cast is
   * gone rather than widened.
   */
  const view: DynamicView = {
    id: "dv_1" as DynamicView["id"],
    name: "Subcontractor",
    columnIds: [],
    editableColumnIds: [],
    rows: {
      combinator: "and",
      conditions: [{ columnId: "col_1" as DynamicView["rows"]["conditions"][number]["columnId"], op: "equals", value: "Acme" }],
    },
    principals: [{ kind: "user", id: "sub@x" }],
  };
  const { calls, fetcher } = fake({ json: async () => ({ workspaceId: "w", assignments: 0, groups: 0, dynamicViews: 1 }) });
  await pushPermissionModel({ ...DEPS, fetcher }, { assignments: [], dynamicViews: [view] });
  const sent = JSON.parse(String(calls[0]!.init.body)).dynamicViews[0];
  // ⚠ `rows`, not `filter` — see the fixture above.
  assert.equal(sent.rows.conditions[0].columnId, "col_1");
  assert.equal(sent.principals[0].id, "sub@x");
});

test("⚠ a NULL model from the server is preserved as null, never softened", async () => {
  // `null` means nothing is authored, which grants NOBODY anything. Turning it into
  // an empty model here would lose the distinction at the second of the two places
  // it can be lost.
  const { fetcher } = fake({ json: async () => ({ workspaceId: "wsp_server", model: null }) });
  const out = await pullPermissionModel({ ...DEPS, fetcher });
  assert.deepEqual(out, { workspaceId: "wsp_server", model: null });
});

test("⚠ a refused admin token is named, and an unreachable server is an ERROR", async () => {
  const refused = await pushPermissionModel({ ...DEPS, fetcher: fake({ ok: false, status: 401 }).fetcher }, {
    assignments: [],
    dynamicViews: [],
  });
  assert.match("error" in refused ? refused.error : "", /admin token/i);

  const down = async () => {
    throw new Error("ECONNREFUSED");
  };
  const pushed = await pushPermissionModel({ ...DEPS, fetcher: down }, { assignments: [], dynamicViews: [] });
  const pulled = await pullPermissionModel({ ...DEPS, fetcher: down });
  for (const r of [pushed, pulled]) {
    assert.ok("error" in r, "a failure came back as a success");
    assert.match((r as { error: string }).error, /ECONNREFUSED/);
  }
});

test("⚠ nothing is sent at all when there is no admin token", async () => {
  const { calls, fetcher } = fake({});
  const out = await pushPermissionModel({ serverUrl: "ws://x", adminToken: "", fetcher }, {
    assignments: [assignment()],
    dynamicViews: [],
  });
  assert.ok("error" in out);
  assert.equal(calls.length, 0, "a permission model went out with no admin token");
});

test("listWorkspaceSheets discovers rooms via GET /workspace/sheets using scoped amw_ owner tokens", async () => {
  const { calls, fetcher } = fake({
    json: async () => ({
      workspaceId: "wsp_main",
      sheets: [
        { roomId: "project:p1", projectId: "p1", docId: null, sheetIds: ["sht_1"], updatedAt: 1700000100 },
      ],
    }),
  });
  const okRes = await listWorkspaceSheets({ serverUrl: "wss://collab.example.com", adminToken: "amw_lead_tok", fetcher });
  assert.equal("error" in okRes, false);
  if (!("error" in okRes)) {
    assert.equal(okRes.workspaceId, "wsp_main");
    assert.equal(okRes.sheets[0]!.roomId, "project:p1");
  }
  assert.equal(calls[0]!.url, "https://collab.example.com/workspace/sheets");
  assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, "Bearer amw_lead_tok");

  const denied = await listWorkspaceSheets({
    serverUrl: "wss://collab.example.com",
    adminToken: "amw_bad",
    fetcher: fake({ ok: false, status: 401 }).fetcher,
  });
  assert.match("error" in denied ? denied.error : "", /workspace-owner token/i);
});
