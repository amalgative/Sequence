/**
 * The transient notice — `./noticeStore.ts`. A late timer for one notice must not close the notice
 * that replaced it (mutation sweep 2026-10-06: the guard had no test of its own).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { useNoticeStore } from "./noticeStore";

test("dismissing by id closes only THAT notice — a stale id leaves the newer one up; no id closes whatever is up", () => {
  const st = () => useNoticeStore.getState();
  const first = st().show("Moved Excavate.");
  const second = st().show("Moved Blinding.");
  assert.notEqual(first, second);
  st().dismiss(first);
  assert.equal(st().notice?.id, second, "the first notice's late timer closed its replacement");
  st().dismiss(second);
  assert.equal(st().notice, null, "its own id closes it");
  st().show("Again.");
  st().dismiss();
  assert.equal(st().notice, null, "no id: whatever is showing");
  st().dismiss(second);
  assert.equal(st().notice, null, "nothing showing: nothing to do, and no throw");
});
