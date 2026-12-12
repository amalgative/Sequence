import { test } from "node:test";
import assert from "node:assert/strict";
import "./actions";
import { conductor } from "./conductor";
import { useSheetStore } from "../store/sheetStore";
import { describe } from "../ui/resultSentence";

/**
 * ⛔⛔ A FAILED SAVE MUST NOT SAY "SAVED".
 *
 * Found 2026-09-23: `file.save` returned the store's `path` after the attempt, the store recorded
 * the failure in `ioError`, and nothing in the interface read `ioError` — so a save that failed
 * answered "Saved <file>." and a failed open answered nothing. These drive the real failure: in
 * Node there is no Tauri and no browser, so the web save path cannot write, which is exactly a
 * save that fails after the document already has a path.
 */

test("⛔ a save that FAILS reports the failure — never 'Saved'", async () => {
  useSheetStore.setState({ path: "Plan.amsq", dirty: true, ioError: null });
  const r = await conductor.dispatch("file.save", {});
  assert.equal(r.ok, true);
  const result = (r.ok === true ? r.result : {}) as { error?: string };
  assert.ok(result.error, `a failed save returned no error: ${JSON.stringify(result)}`);
  assert.equal(describe("file.save", result)?.kind, "error", "the person is not shown the failure");
  assert.equal(useSheetStore.getState().dirty, true, "a failed save cleared the dirty flag");
  // ⚠ Cleared once reported, or the file-error banner would say it a second time.
  assert.equal(useSheetStore.getState().ioError, null);
});

test("⚠ a stale error from an EARLIER failure is not reported by the next command", async () => {
  useSheetStore.setState({ ioError: "an old failure" });
  const r = await conductor.dispatch("file.save", {});
  const result = (r.ok === true ? r.result : {}) as { error?: string };
  assert.notEqual(result.error, "an old failure");
});

test("⚠ a save that leaves the schedule changed is not announced as saved", () => {
  // A cancelled chooser: the path is still there, and so are the changes.
  assert.equal(describe("file.save", { path: "/p/Plan.amsq", dirty: true })?.kind, "quiet");
  assert.equal(describe("file.saveAs", { path: "/p/Plan.amsq", dirty: true })?.kind, "quiet");
  // The control — a real save still says so.
  const saved = describe("file.save", { path: "/p/Plan.amsq", dirty: false });
  assert.equal(saved?.kind, "message");
  assert.match(saved && saved.kind === "message" ? saved.text : "", /^Saved Plan\.amsq\.$/);
});
