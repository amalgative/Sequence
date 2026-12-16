/**
 * §14.2's dynamic views — the last panel in the invariant 9 audit.
 *
 * ⚠ These are AUTHORING actions and nothing enforces what they author
 * (invariant 6: permission is evaluated server-side, and the filter core in the
 * servers repo is unwired). They carry no guard for the same reason
 * `permission.assign` beside them does not — §3.1's `confirm` is for things that
 * go OUT, and authoring a rule is not sending one. ⚠ That changes the moment the
 * sheet room enforces them; there is a test here asserting the current state so
 * the decision is revisited rather than inherited.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { usePermissionsStore } from "../state/permissionsStore";
import { useSheetStore } from "../store/sheetStore";
import { useSecretsStore } from "../state/secretsStore";
import { useSettingsStore } from "../state/settingsStore";
import { useCollabStore } from "../state/collabStore";
import { demoSheet } from "../model/factory";

const run = (name: string, params?: unknown) => conductor.dispatch(name, params);
const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");
const views = () => usePermissionsStore.getState().dynamicViews;

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
  usePermissionsStore.setState({ assignments: [], dynamicViews: [] });
}

test("⚠ a new dynamic view exposes NOTHING, not everything", async () => {
  // The classic permission bug is the opposite default: a half-finished view
  // that quietly grants the whole sheet. §14.2 and `viewExposure` both say so.
  reset();
  const r = await run("permission.createView", { name: "Subcontractor" });
  assert.equal(err(r), "");
  assert.equal(views().length, 1);
  assert.deepEqual(views()[0].columnIds, []);

  const listed = await run("permission.listViews", {});
  const exposure = (listed as { result: { views: { exposure: { columns: number } }[] } }).result.views[0].exposure;
  assert.equal(exposure.columns, 0, "a fresh view exposed columns");
});

test("exposing columns reports what the recipient would then see", async () => {
  reset();
  await run("permission.createView", { name: "Subcontractor" });
  const r = await run("permission.updateView", {
    view: "Subcontractor",
    columns: ["Task name", "Start", "Finish"],
  });
  assert.equal(err(r), "");
  const e = (r as { result: { exposure: { columns: number; totalColumns: number } } }).result.exposure;
  assert.equal(e.columns, 3);
  assert.ok(e.totalColumns > 3, "the sheet has more columns than the view exposes");
});

test("⚠ an editable column that is NOT exposed is reported, not silently accepted", async () => {
  // It reads as "they can edit it" while the field is not on their screen.
  reset();
  await run("permission.createView", { name: "Subcontractor" });
  const r = await run("permission.updateView", {
    view: "Subcontractor",
    columns: ["Task name"],
    editableColumns: ["Task name", "Duration"],
  });
  const e = (r as { result: { exposure: { editableButHidden: string[] } } }).result.exposure;
  assert.equal(e.editableButHidden.length, 1, "an editable-but-hidden column went unreported");
});

test("⚠ an unknown column is refused WHOLE", async () => {
  // A view exposing three of four named columns is a different permission from
  // the one the author asked for (invariant 8).
  reset();
  await run("permission.createView", { name: "Subcontractor" });
  const r = await run("permission.updateView", {
    view: "Subcontractor",
    columns: ["Task name", "Nonexistent"],
  });
  assert.match(err(r), /No such column/);
  assert.deepEqual(views()[0].columnIds, [], "a refused update exposed something");
});

test("a view renames, deletes, and refuses a blank name or an unknown view", async () => {
  reset();
  await run("permission.createView", { name: "Subcontractor" });
  assert.equal(err(await run("permission.updateView", { view: "Subcontractor", name: "Trade pack" })), "");
  assert.equal(views()[0].name, "Trade pack");

  assert.match(err(await run("permission.updateView", { view: "Trade pack", name: "  " })), /needs a name/);
  assert.match(err(await run("permission.updateView", { view: "ghost", name: "x" })), /No dynamic view/);
  assert.match(err(await run("permission.createView", { name: "  " })), /needs a name/);

  assert.equal(err(await run("permission.deleteView", { view: "Trade pack" })), "");
  assert.equal(views().length, 0);
});

test("an update naming nothing to change is refused rather than a silent no-op", async () => {
  reset();
  await run("permission.createView", { name: "Subcontractor" });
  assert.match(err(await run("permission.updateView", { view: "Subcontractor" })), /at least one thing/);
});

test("⚠ these carry NO guard today — revisit when the sheet room enforces them", () => {
  // §3.1's `confirm` is for things that go OUT. Authoring a rule nothing
  // evaluates is not sending one, and `permission.assign` beside these is
  // unguarded for the same reason. The moment a dynamic view is ENFORCED,
  // creating one becomes an outward-facing act and this test should fail.
  for (const n of ["permission.createView", "permission.updateView", "permission.deleteView"]) {
    assert.equal(conductor.list().find((a) => a.name === n)?.guard, "none", n);
  }
});

// ---------------------------------------------------------------------------
// Sharing — §14.4, and the gate that stops a view the server would misread
// ---------------------------------------------------------------------------

test("sharing a view records who it is shared with, and says what they will get", async () => {
  reset();
  await run("permission.createView", { name: "Groundworks" });
  const id = views()[0]!.id;
  const nameCol = useSheetStore.getState().sheet.columns[0]!.id;
  // ⚠ `updateView`, not `setView` — and the first draft of this test used the wrong
  // name, which `err()` could not see: an unknown action does not come back with a
  // `.result.error`, so the helper read it as success. The assertion on the EFFECT
  // is what caught it. Never let a probe be the only thing checking a probe.
  await run("permission.updateView", { view: id, columns: [nameCol] });
  assert.deepEqual(views()[0]!.columnIds, [nameCol], "the column was not exposed");

  const r = await run("permission.shareView", { view: id, with: ["sam@x"] });
  assert.equal(err(r), "");
  assert.deepEqual(views()[0]!.principals, [{ kind: "user", id: "sam@x" }]);
  // ⚠ §14.4 is the clause people misread, so the answer is in rows and columns.
  const exposure = (r as { result: { exposure: { columns: number } } }).result.exposure;
  assert.equal(exposure.columns, 1);
});

test("sharing twice is not sharing more, and removing takes it back", async () => {
  reset();
  await run("permission.createView", { name: "Groundworks" });
  const id = views()[0]!.id;
  await run("permission.shareView", { view: id, with: ["sam@x"] });
  await run("permission.shareView", { view: id, with: ["sam@x", "ann@x"] });
  assert.equal(views()[0]!.principals.length, 2, "a duplicate recipient was recorded");

  await run("permission.shareView", { view: id, remove: ["sam@x"] });
  assert.deepEqual(views()[0]!.principals, [{ kind: "user", id: "ann@x" }]);
});

test("⚠ a view whose filter the SERVER could not read the same way is REFUSED", async () => {
  // The gate, and the reason this is its own action rather than a field on
  // `permission.setView`: a filter the server reads differently hands a recipient
  // rows the author never saw in the exposure count.
  reset();
  await run("permission.createView", { name: "Late work" });
  const id = views()[0]!.id;
  const finish = useSheetStore.getState().sheet.columns.find((c) => c.system === "finish")!.id;
  usePermissionsStore.getState().updateDynamicView(id, {
    rows: { combinator: "and", conditions: [{ columnId: finish, op: "lessThan", value: "2026-03-01" }] },
  } as never);

  const r = await run("permission.shareView", { view: id, with: ["sam@x"] });
  assert.match(err(r), /cannot be shared/);
  assert.match(err(r), /date column/);
  assert.deepEqual(views()[0]!.principals, [], "it was shared anyway");
});

test("⚠ REMOVING somebody from an unshareable view still works", async () => {
  // Otherwise a view that became unshareable — somebody edited the filter — would
  // trap its existing recipients, and the only way to revoke would be deleting it.
  reset();
  await run("permission.createView", { name: "Late work" });
  const id = views()[0]!.id;
  await run("permission.shareView", { view: id, with: ["sam@x"] });
  const finish = useSheetStore.getState().sheet.columns.find((c) => c.system === "finish")!.id;
  usePermissionsStore.getState().updateDynamicView(id, {
    rows: { combinator: "and", conditions: [{ columnId: finish, op: "lessThan", value: "2026-03-01" }] },
  } as never);

  const r = await run("permission.shareView", { view: id, remove: ["sam@x"] });
  assert.equal(err(r), "", "revoking was refused");
  assert.deepEqual(views()[0]!.principals, []);
});

test("collab.createRoom mints a room, binds it to the file, and refuses to move one", async () => {
  reset();
  const r = await run("collab.createRoom", {});
  const room = (r as { result: { room: string } }).result.room;
  assert.match(room, /^project:prj_/);
  // ⚠ A16: the room travels IN the file, not in settings.
  assert.equal(useSheetStore.getState().sheet.roomId, room);

  const again = await run("collab.createRoom", {});
  assert.match(err(again), /already in room/);
  assert.equal(useSheetStore.getState().sheet.roomId, room, "the programme was moved to a new room");

  const forced = await run("collab.createRoom", { force: true });
  assert.notEqual((forced as { result: { room: string } }).result.room, room);
});

test("⚠ collab.connect REFUSES with `error`, the same word every other action uses", () => {
  // ⚠ It used `reason`, and the first surface that tried to show a refusal swallowed
  // it — a Connect button that did nothing and said nothing. A convention only helps
  // while it is one.
  reset();
  useSheetStore.getState().setSheet({ ...useSheetStore.getState().sheet, roomId: "" });
  return run("collab.connect", {}).then((r) => {
    assert.match(err(r), /not in a room|server address|identity/);
  });
});

test("collab.serverInfo, collab.listRooms, and vouched ams_ collab.connect enforce server settings and allow blank identity", async () => {
  reset();
  const prevSettings = useSettingsStore.getState().settings;
  const prevSecrets = { ...useSecretsStore.getState().apiKeys };
  try {
    useSettingsStore.getState().update((s) => ({
      ...s,
      collab: { ...s.collab, serverUrl: "", identity: "" },
    }));
    const infoNoUrl = await run("collab.serverInfo", {});
    assert.match(err(infoNoUrl), /No server address/);

    const roomsNoUrl = await run("collab.listRooms", {});
    assert.match(err(roomsNoUrl), /No server address/);

    // With a vouched ams_ session token and a configured serverUrl/room, connect succeeds without a manual declared identity.
    useSettingsStore.getState().update((s) => ({
      ...s,
      collab: { ...s.collab, serverUrl: "ws://127.0.0.1:8787", identity: "" },
    }));
    useSheetStore.getState().setSheet({ ...useSheetStore.getState().sheet, roomId: "project:vouch" });
    useSecretsStore.getState().setAll({ "collab.sessionToken": "ams_vouched_tok", "collab.sessionEmail": "alice@firm.example" });
    const prevSocket = (globalThis as { WebSocket?: unknown }).WebSocket;
    (globalThis as { WebSocket?: unknown }).WebSocket = class MockWs {
      readyState = 0;
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onmessage: ((e: unknown) => void) | null = null;
      send() {}
      close() {}
    };
    try {
      const res = (await run("collab.connect", {})) as { result?: { connected?: boolean; vouched?: boolean } };
      assert.equal(res.result?.connected, true);
      assert.equal(res.result?.vouched, true);
    } finally {
      useCollabStore.getState().disconnect();
      (globalThis as { WebSocket?: unknown }).WebSocket = prevSocket;
    }
  } finally {
    useSecretsStore.getState().setAll(prevSecrets);
    useSettingsStore.getState().setSettings(prevSettings);
  }
});
