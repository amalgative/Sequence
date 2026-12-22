import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";

test("file.close refuses when no schedule is open", async () => {
  useSheetStore.getState().closeDocument();
  const res = await conductor.dispatch("file.close", {});
  assert.ok(res.ok);
  const out = res.result as { error?: string };
  assert.match(out.error ?? "", /No schedule/i);
});

test("file.close refuses when dirty without discardUnsaved", async () => {
  useSheetStore.getState().newSheet(2);
  useSheetStore.setState({ dirty: true, documentOpen: true });
  const res = await conductor.dispatch("file.close", {});
  assert.ok(res.ok);
  const out = res.result as { error?: string };
  assert.match(out.error ?? "", /unsaved/i);
  assert.equal(useSheetStore.getState().documentOpen, true);
});

test("file.close closes a clean schedule and resets documentOpen to false", async () => {
  useSheetStore.getState().newSheet(2);
  useSheetStore.setState({ dirty: false, documentOpen: true });
  const res = await conductor.dispatch("file.close", {});
  assert.ok(res.ok);
  assert.deepEqual(res.result, { closed: true });
  const st = useSheetStore.getState();
  assert.equal(st.documentOpen, false);
  assert.equal(st.dirty, false);
  assert.equal(st.path, null);
  assert.equal(st.past.length, 0);
});

test("file.close closes a dirty schedule when discardUnsaved is true", async () => {
  useSheetStore.getState().newSheet(2);
  useSheetStore.setState({ dirty: true, documentOpen: true });
  const res = await conductor.dispatch("file.close", { discardUnsaved: true });
  assert.ok(res.ok);
  assert.deepEqual(res.result, { closed: true });
  assert.equal(useSheetStore.getState().documentOpen, false);
});
