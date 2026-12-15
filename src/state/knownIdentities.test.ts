/**
 * Who the room is known to hold — every source `roomIdentities` reads, one at a time.
 *
 * ⚠ Each case starts from NOBODY, so a source that stopped being read shows as a missing name rather
 * than hiding behind another source naming the same person.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { roomIdentities } from "./knownIdentities";
import { usePermissionsStore } from "./permissionsStore";
import { useSettingsStore } from "./settingsStore";
import { CommentSchema } from "../model/comment";

function nobody(identity = "") {
  usePermissionsStore.setState({ assignments: [], dynamicViews: [], mentionGrants: [] });
  useSettingsStore.getState().update((s) => ({ ...s, collab: { ...s.collab, identity } }));
}
const known = (comments = [] as Parameters<typeof roomIdentities>[0]) => [...roomIdentities(comments)].sort();

test("nobody set, nothing granted, nothing said: nobody is known", () => {
  nobody();
  assert.deepEqual(known(), []);
});

test("you are known — the identity at this keyboard", () => {
  nobody("ann#site2");
  assert.deepEqual(known(), ["ann#site2"]);
});

test("a role's USER principal is known; a group is not a person", () => {
  nobody();
  usePermissionsStore.setState({
    assignments: [
      { id: "perm_u" as never, principal: { kind: "user", id: "kim#2" }, role: "viewer", scope: "sheet", objectId: "" },
      { id: "perm_g" as never, principal: { kind: "group", id: "crew#a" }, role: "viewer", scope: "sheet", objectId: "" },
    ],
  });
  assert.deepEqual(known(), ["kim#2"]);
});

test("a dynamic view's user principal is known", () => {
  nobody();
  usePermissionsStore.setState({
    dynamicViews: [
      {
        id: "dyn_a" as never,
        name: "Site 2",
        rows: { combinator: "and", conditions: [] },
        columnIds: [],
        editableColumnIds: [],
        principals: [{ kind: "user", id: "lee#site2" }, { kind: "group", id: "crew#b" }],
      },
    ],
  });
  assert.deepEqual(known(), ["lee#site2"]);
});

test("a mention grant's person AND its grantor are known", () => {
  nobody();
  usePermissionsStore.setState({
    mentionGrants: [
      { id: "perm_m" as never, principal: { kind: "user", id: "sam#x" }, sheetId: "sht_1", rowId: "row_1", grantedBy: "pat#y", at: 1 },
    ],
  });
  assert.deepEqual(known(), ["pat#y", "sam#x"]);
});

test("the conversation's people are known", () => {
  nobody();
  const c = CommentSchema.parse({ id: "cmt_kkkkkkkkkkkkkkkkkkkkkk", rowId: null, author: "jo#3", at: 1, body: "hi" });
  assert.deepEqual(known([c]), ["jo#3"]);
});
