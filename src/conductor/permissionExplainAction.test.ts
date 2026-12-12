/**
 * `permission.explain` — §14.1's grant reporting on the agent surface.
 *
 * ⚠ **The panel is not the only place this has to be answerable** (invariant 9:
 * nothing is reachable only by clicking). §14.1's claim is that the product
 * explains its own state, and an administrator auditing a workspace is exactly the
 * person likely to be doing it over MCP rather than by typing names into a panel.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { usePermissionsStore } from "../state/permissionsStore";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

const run = (name: string, params?: unknown) => conductor.dispatch(name, params);

interface Explained {
  role: string | null;
  via: string | null;
  enforced: boolean;
  grants: {
    id: string;
    who: string;
    role: string;
    scope: string;
    inForce: boolean;
    lostBecause: string | null;
    explanation: string;
  }[];
}

const out = (r: unknown) => (r as { result: Explained }).result;

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
  usePermissionsStore.setState({ assignments: [], dynamicViews: [] });
}

test("permission.explain names the winner and marks it in force", async () => {
  reset();
  const perms = usePermissionsStore.getState();
  perms.addAssignment({
    principal: { kind: "user", id: "sam@example.com" },
    role: "editor",
    scope: "sheet",
    objectId: "",
  });
  const r = out(await run("permission.explain", { principal: "sam@example.com" }));
  assert.equal(r.role, "editor");
  assert.equal(r.grants.length, 1);
  assert.equal(r.grants[0]!.inForce, true);
  assert.equal(r.grants[0]!.lostBecause, null);
  assert.equal(r.via, r.grants[0]!.id);
  assert.equal(r.enforced, false, "resolution is not enforcement — invariant 6");
});

test("⚠ a person with no grant resolves to null, never to viewer", async () => {
  // The control, and the safe answer: absence is nothing, not read access. A
  // default here would report a role for every person nobody had thought about.
  reset();
  const r = out(await run("permission.explain", { principal: "nobody@example.com" }));
  assert.equal(r.role, null);
  assert.equal(r.via, null);
  assert.deepEqual(r.grants, []);
});

test("⚠ §14.1 — the losing grant is returned WITH a reason and a sentence", async () => {
  reset();
  const perms = usePermissionsStore.getState();
  perms.addAssignment({
    principal: { kind: "group", id: "site-team" },
    role: "editor",
    scope: "sheet",
    objectId: "",
  });
  perms.addAssignment({
    principal: { kind: "group", id: "subbies" },
    role: "commenter",
    scope: "sheet",
    objectId: "",
  });
  const r = out(
    await run("permission.explain", {
      principal: "x@example.com",
      groups: ["site-team", "subbies"],
    }),
  );
  assert.equal(r.role, "commenter", "least privilege won");
  const loser = r.grants.find((g) => !g.inForce);
  assert.equal(loser?.lostBecause, "more-privileged");
  assert.match(
    loser!.explanation,
    /reduce their access/,
    "the surprising direction must be spelled out, not merely flagged",
  );
});

test("groups default to none, so a group grant does not silently apply", async () => {
  reset();
  usePermissionsStore.getState().addAssignment({
    principal: { kind: "group", id: "subbies" },
    role: "owner",
    scope: "sheet",
    objectId: "",
  });
  const r = out(await run("permission.explain", { principal: "x@example.com" }));
  assert.equal(r.role, null, "not a member of the group — no role");
});

test("⚠ a grant naming a DIFFERENT sheet does not apply, and one naming any sheet does", async () => {
  // The scope path this action builds is a statement about what the client knows.
  // `sheet` has a real id; the rest are 'some object, unspecified'.
  reset();
  const perms = usePermissionsStore.getState();
  perms.addAssignment({
    principal: { kind: "user", id: "sam@example.com" },
    role: "owner",
    scope: "sheet",
    objectId: "sht_somewhere_else",
  });
  assert.equal(out(await run("permission.explain", { principal: "sam@example.com" })).role, null);

  perms.addAssignment({
    principal: { kind: "user", id: "sam@example.com" },
    role: "viewer",
    scope: "workspace",
    objectId: "",
  });
  assert.equal(
    out(await run("permission.explain", { principal: "sam@example.com" })).role,
    "viewer",
    "a grant applying to every workspace applies here",
  );
});

test("the action is a READ — it must not author anything", async () => {
  reset();
  const before = usePermissionsStore.getState().assignments.length;
  await run("permission.explain", { principal: "sam@example.com" });
  assert.equal(usePermissionsStore.getState().assignments.length, before);
  const info = conductor.list().find((a) => a.name === "permission.explain");
  assert.equal(info?.kind, "read", "a `mutate` here would let an audit change what it audits");
});
