/**
 * §13.4's "permissions changed" — the highest-consequence entries in the log.
 *
 * ⚠ Everything else in the history records what somebody typed; these record who was
 * let in. §14.1 requires an administrator to be able to audit a permission model, and
 * "when did this person get access, and who gave it to them" is not answerable from a
 * model that only shows its current state.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { permissionEntries, type PermissionsState } from "./permissionsHistory";
import type { Assignment, DynamicView } from "./permissions";

const AT = 1_800_000_000_000;
let n = 0;
const meta = () => ({ at: AT, author: "admin@x", nextId: () => `p_${++n}` });

const asg = (over: Partial<Assignment> = {}): Assignment => ({
  id: "a1" as Assignment["id"],
  principal: { kind: "user", id: "sub@contractor.test" },
  role: "viewer",
  scope: "sheet",
  objectId: "",
  ...over,
});

const view = (over: Partial<DynamicView> = {}): DynamicView => ({
  id: "v1" as DynamicView["id"],
  name: "Subcontractor",
  rows: { combinator: "and", conditions: [] },
  columnIds: ["c1", "c2"],
  editableColumnIds: [],
  principals: [],
  ...over,
});

const state = (over: Partial<PermissionsState> = {}): PermissionsState => ({
  assignments: [],
  dynamicViews: [],
  ...over,
});

const diff = (a: PermissionsState, b: PermissionsState) => permissionEntries(a, b, meta());
const lines = (a: PermissionsState, b: PermissionsState) => diff(a, b).map((e) => e.summary ?? "");

test("a grant is recorded with WHO, WHAT and WHERE", () => {
  const out = lines(state(), state({ assignments: [asg()] }));
  assert.equal(out.length, 1);
  assert.match(out[0]!, /sub@contractor\.test granted viewer on every sheet/);
});

test("⚠⚠ a REVOCATION is named as a revocation", () => {
  // It is the event an audit is most often looking for, and "assignment removed"
  // buries who lost what.
  const out = lines(state({ assignments: [asg()] }), state());
  assert.match(out[0]!, /sub@contractor\.test's viewer on every sheet was revoked/);
});

test("⚠ a role change reports BOTH roles — 'changed' alone is useless to an audit", () => {
  // The question is always whether somebody was raised or lowered.
  const out = lines(state({ assignments: [asg()] }), state({ assignments: [asg({ role: "editor" })] }));
  assert.match(out[0]!, /changed from viewer to editor/);
});

test("⚠ re-pointing a grant at a different PERSON reads as a grant to that person", () => {
  // Not as an edit to the old one's access — somebody new can now see the sheet.
  const out = lines(
    state({ assignments: [asg()] }),
    state({ assignments: [asg({ principal: { kind: "user", id: "someone@else.test" } })] }),
  );
  assert.match(out[0]!, /moved from sub@contractor\.test to someone@else\.test/);
});

test("a group is named as a group, so it cannot be read as one person", () => {
  const out = lines(state(), state({ assignments: [asg({ principal: { kind: "group", id: "Site team" } })] }));
  assert.match(out[0]!, /Group Site team granted/);
});

test("⚠ a scope with an object id says which object; without one it says 'every'", () => {
  assert.match(lines(state(), state({ assignments: [asg({ objectId: "sht_9" })] }))[0]!, /on sheet sht_9/);
  assert.match(lines(state(), state({ assignments: [asg()] }))[0]!, /on every sheet/);
});

// ── Dynamic views — §14.4's "sharing a view is not sharing a sheet" ─────────

test("⚠⚠ changing who a view is shared with is reported as ACCESS", () => {
  // §14.4: granting access to a view grants exactly the rows and columns it
  // exposes. This is somebody gaining sight of a programme, not an edit to a view.
  const out = lines(
    state({ dynamicViews: [view()] }),
    state({ dynamicViews: [view({ principals: [{ kind: "user", id: "sub@x" }] })] }),
  );
  assert.match(out[0]!, /now shared with sub@x \(was nobody\)/);
});

test("⚠ a view shared with NOBODY says so, rather than reading as an empty list", () => {
  const out = lines(state(), state({ dynamicViews: [view()] }));
  assert.match(out[0]!, /created, shared with nobody/);
});

test("⚠ deleting a shared view records WHO it had been shared with", () => {
  // The access is gone, and an audit needs to know whose it was.
  const out = lines(
    state({ dynamicViews: [view({ principals: [{ kind: "user", id: "sub@x" }] })] }),
    state(),
  );
  assert.match(out[0]!, /deleted — it was shared with sub@x/);
});

test("⚠ exposure changes are reported as COUNTS, not as column ids", () => {
  // An auditor wants to know the exposure changed and by how much; a list of ids
  // means nothing to a person reading a log.
  const out = lines(
    state({ dynamicViews: [view()] }),
    state({ dynamicViews: [view({ columnIds: ["c1", "c2", "c3", "c4"] })] }),
  );
  assert.match(out[0]!, /now exposes 4 column\(s\), was 2/);
});

test("a row filter change is recorded, without trying to describe the filter", () => {
  const out = lines(
    state({ dynamicViews: [view()] }),
    state({
      dynamicViews: [
        view({ rows: { combinator: "and", conditions: [{ columnId: "c1", op: "equals", value: "Acme" }] } as never }),
      ],
    }),
  );
  assert.match(out[0]!, /row filter changed/);
});

test("⚠ an unchanged model records NOTHING — the control", () => {
  // Otherwise every unrelated store notification would file a permission entry.
  const s = state({ assignments: [asg()], dynamicViews: [view()] });
  assert.deepEqual(diff(s, { assignments: [...s.assignments], dynamicViews: [...s.dynamicViews] }), []);
});

test("⚠ every entry is a `structure` kind with no row", () => {
  // A permission change is about the workspace, not a row — filing it under one
  // would put it in that row's history.
  const out = diff(state(), state({ assignments: [asg()] }));
  assert.equal(out[0]!.kind, "structure");
  assert.equal(out[0]!.rowId, undefined);
  assert.equal(out[0]!.author, "admin@x");
});
