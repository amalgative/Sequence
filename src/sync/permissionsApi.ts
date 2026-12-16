/**
 * Sending the authored permission model to the server that enforces it —
 * `docs/hosting.md` §4a, `plan.md` D12 and D15(i).
 *
 * ⚠⚠ **This closes the gap D12 opened: the panel authors rules, the SERVER is the
 * only thing that believes them, and until now there was no way for the rules to
 * get there.** Invariant 6 is unchanged by this file — it is what makes it
 * necessary. A client that filtered its own rows would be a UI convenience wearing
 * a permission's clothes; a client that cannot deliver its rules at all is an
 * authoring surface for a system nobody is running.
 *
 * ⚠⚠ **What goes over is the MODEL. A resolved grant never does.** That is the
 * direction `../CLAUDE.md`'s fifth coupling fixes — Sequence authors, the servers
 * repo resolves — and the refused design is a category error rather than a
 * preference: a client pushing "what Ann may see" is a client deciding what other
 * people may see. There is deliberately no `pullGrantFor(person)` here, and the
 * server has no route that would answer one.
 *
 * ⚠ **The push REPLACES the server's model wholly**, matching the store's
 * contract. Two admins pushing at once means last write wins and the loser is not
 * told — stated here because the panel's button looks like a save, and a save that
 * can silently discard somebody else's work should say so somewhere a reader will
 * find it.
 *
 * ⚠ **The workspace id is the SERVER's, not ours.** It overwrites whatever is sent,
 * so this module does not pretend to choose one: a client naming the workspace is a
 * client choosing whose rules it is writing.
 */

import type { Assignment, DynamicView } from "../model/permissions";
import { adminRequest, type ServerAdminDeps } from "./serverAdmin";

/** What the server stores. Mirrors `WorkspacePermissionsSchema` in the servers repo. */
export interface WireModel {
  workspaceId: string;
  assignments: Assignment[];
  groups: { id: string; name: string; members: string[] }[];
  dynamicViews: DynamicView[];
}

export interface PushResult {
  workspaceId: string;
  assignments: number;
  groups: number;
  dynamicViews: number;
}

/**
 * Send the workspace's rules to the server.
 *
 * ⚠ **`groups` is sent EMPTY and that is honest, not a stub.** Groups as workspace
 * objects are unbuilt (ROADMAP 4.6), so an empty list is what this product actually
 * has. ⚠ It matters that it is sent rather than omitted: the model is replaced
 * whole, so an omitted key and an empty list mean the same thing here — but a
 * future build that starts authoring groups and forgets to send them would silently
 * delete every group on the server, and a key that is always present is the version
 * of this code that fails loudly instead.
 */
export async function pushPermissionModel(
  deps: ServerAdminDeps,
  model: { assignments: Assignment[]; dynamicViews: DynamicView[] },
): Promise<PushResult | { error: string }> {
  const out = await adminRequest(
    deps,
    "/admin/permissions",
    {
      method: "PUT",
      body: JSON.stringify({
        // ⚠ Sent, and then overwritten by the server. It is here because the
        // schema requires it, not because this side gets to choose it.
        workspaceId: "",
        assignments: model.assignments,
        groups: [],
        dynamicViews: model.dynamicViews,
      } satisfies WireModel),
    },
    "save the permission model",
  );
  if ("error" in out) return out;
  return out.body as PushResult;
}

/**
 * Read back what the server is actually enforcing.
 *
 * ⚠ **`model: null` means NOTHING IS AUTHORED there, which grants nobody
 * anything** — it must never be read as "no restrictions". The server's own store
 * carries the same warning, and this is the second place the distinction can be
 * lost.
 */
export async function pullPermissionModel(
  deps: ServerAdminDeps,
): Promise<{ workspaceId: string; model: WireModel | null } | { error: string }> {
  const out = await adminRequest(deps, "/admin/permissions", { method: "GET" }, "read the permission model");
  if ("error" in out) return out;
  return out.body as { workspaceId: string; model: WireModel | null };
}

export interface WorkspaceSheetSummary {
  roomId: string;
  projectId: string;
  docId: string | null;
  sheetIds: string[];
  updatedAt: number;
}

/**
 * List Sequence sheet rooms stored on the server (`GET /workspace/sheets`).
 * Accepts either `AMED_ADMIN_TOKEN` or a scoped `amw_...` workspace-owner token.
 */
export async function listWorkspaceSheets(
  deps: ServerAdminDeps,
): Promise<{ workspaceId: string; sheets: WorkspaceSheetSummary[] } | { error: string }> {
  const out = await adminRequest(deps, "/workspace/sheets", { method: "GET" }, "list workspace rooms");
  if ("error" in out) return out;
  return out.body as { workspaceId: string; sheets: WorkspaceSheetSummary[] };
}
