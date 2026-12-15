/**
 * §14.3's publishing actions, and the first real use of §3.1's `confirm` guard.
 *
 * ⚠ **The guard is the load-bearing assertion in this file.** §3.1 lists published
 * links beside transmittals and scheduled delivery — *"an agent must never be able
 * to email forty subcontractors"* — and the mechanism has existed since Phase 0
 * with `confirm` used by nothing at all. An unused guard is a guard nobody has
 * ever seen refuse, so the refusal is asserted here before anything else.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import type { DispatchResult } from "./conductor";
import { useSheetStore } from "../store/sheetStore";
import { useSecretsStore } from "../state/secretsStore";
import { useSettingsStore } from "../state/settingsStore";
import { demoSheet } from "../model/factory";
import { useHistoryStore } from "../state/historyStore";
import type { PublishedLinkRow } from "../sync/publish";
import { summarizeLink } from "./actions";



/**
 * The `result` payload of a dispatch.
 *
 * ⚠ **`result` exists only on the SUCCESS branch of `DispatchResult`**, so reading
 * it off the union does not typecheck. This returns `undefined` for a failure —
 * exactly what `out.result` evaluated to at runtime before these files were
 * typechecked at all — so no assertion here changes meaning.
 */
const resultOf = (out: DispatchResult): unknown => (out.ok ? out.result : undefined);

const run = (name: string, params?: unknown, ctx?: { consent?: "confirm" | "proposal" }) =>
  conductor.dispatch(name, params, ctx);

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
  useSecretsStore.getState().setAll({});
}

test("⚠⚠ publish.link REFUSES without consent — §3.1's confirm, finally used", async () => {
  reset();
  const refused = await run("publish.link", {});
  assert.equal(refused.ok, false);
  // The refusal has to say what to do about it, or a caller reads it as a bug.
  assert.match(refused.error ?? "", /consent/i);
  assert.match(refused.error ?? "", /outward-facing/i);
});

test("⚠ the guard is declared on the ACTION, so every surface sees it", async () => {
  // A surface that dispatches without asking gets the refusal above rather than a
  // silent publish — which is why the manifest has to carry the guard too: the
  // command palette and the menu bar both read it to know they must ask.
  const entry = conductor.manifest().find((a) => a.name === "publish.link");
  assert.ok(entry, "publish.link is not registered at all");
  assert.equal(entry!.guard, "confirm");
  // ⚠ The control: revoking is NOT guarded. Withdrawing access is the safe
  // direction, and a dialog there sits between somebody and the fastest thing
  // they can do about a link they regret.
  assert.equal(conductor.manifest().find((a) => a.name === "publish.revoke")?.guard, "none");
});

test("⚠ with consent it still refuses when there is nowhere to publish TO", async () => {
  reset();
  useSettingsStore.setState((s) => ({
    settings: { ...s.settings, collab: { ...s.settings.collab, serverUrl: "" } },
  }));
  const out = await run("publish.link", {}, { consent: "confirm" });
  // ⚠ The dispatch SUCCEEDS and the result carries the refusal — that is this
  // registry's convention (`error` in the result, not a thrown dispatch), and the
  // reason `collab.connect` had to be corrected for using a different word.
  assert.equal(out.ok, true);
  assert.match((resultOf(out) as { error?: string }).error ?? "", /server address/i);
});

test("⚠ a missing ADMIN TOKEN is named as such — it is the setting that is wrong", async () => {
  reset();
  useSettingsStore.setState((s) => ({
    settings: { ...s.settings, collab: { ...s.settings.collab, serverUrl: "ws://127.0.0.1:8787" } },
  }));
  const out = await run("publish.link", {}, { consent: "confirm" });
  assert.equal(out.ok, true);
  assert.match((resultOf(out) as { error?: string }).error ?? "", /admin token/i);
});

test("publish.list and publish.revoke exist and refuse the same way when unconfigured", async () => {
  reset();
  useSettingsStore.setState((s) => ({
    settings: { ...s.settings, collab: { ...s.settings.collab, serverUrl: "" } },
  }));
  for (const [name, params] of [
    ["publish.list", {}],
    ["publish.revoke", { id: "lnk_1" }],
  ] as const) {
    const out = await run(name, params);
    assert.equal(out.ok, true, `${name} did not dispatch`);
    assert.match((resultOf(out) as { error?: string }).error ?? "", /server address/i, name);
  }
});

test("⚠ the preflight runs BEFORE the plot — asserted, not merely claimed in a comment", async () => {
  // ⚠ **This test exists because a mutation proved the claim was unasserted.**
  // Removing the early preflight left every other test in this file green: the
  // mint call re-checks the same things and produces the same message, so nothing
  // could tell the two orders apart. Rendering a 40-page programme before
  // discovering there is nowhere to send it is the cost, and it lands on an action
  // the person has already been asked to confirm.
  reset();
  // A sheet the plot REFUSES, and no server address. Whichever check runs first
  // decides which of the two messages comes back — that is the discriminator.
  useSheetStore.setState({ derived: null });
  useSettingsStore.setState((s) => ({
    settings: { ...s.settings, collab: { ...s.settings.collab, serverUrl: "" } },
  }));
  const out = await run("publish.link", {}, { consent: "confirm" });
  const error = (resultOf(out) as { error?: string }).error ?? "";
  assert.match(error, /server address/i, "the plot ran before the preflight did");
  assert.doesNotMatch(error, /schedule/i);
});

test("⚠⚠ publish.list's shape is what the PANEL reads — the cast that lied", async () => {
  // ⚠ **Found by driving the app, not by any test.** The action reshapes a link —
  // `revokedAt` becomes `revoked`, epoch ms become ISO strings — while the panel
  // was typed as the raw wire row and looked for `revokedAt`. It is `undefined` on
  // the reshaped object, so a REVOKED link rendered as live, with a working-looking
  // Revoke button, against a server that had already killed it.
  //
  // ⚠ The compiler could not catch it because the dispatch result was CAST, and a
  // cast is a claim rather than a check. The PRIMARY guard now is the exported
  // `PublishedLinkSummary` the panel is typed against; this test pins the field
  // names and values under it, so a rename fails here rather than going quiet on
  // screen.
  const row = summarizeLink({
      id: "lnk_1",
      capability: "viewSheet",
      targetId: "sht_1",
      viewId: null,
      createdAt: 1_800_000_000_000,
      createdBy: "ann@x",
      expiresAt: null,
      accessCount: 4,
      revokedAt: 1_800_000_100_000,
      hasPassword: true,
      noDownload: false,
    } satisfies PublishedLinkRow);
  assert.equal(row.revoked, true, "a revoked link does not report itself revoked");
  assert.equal(row.accessCount, 4);
  assert.equal(row.hasPassword, true);
  assert.equal(row.expiresAt, null);
  // ⚠ And the raw field is GONE, so nothing can read it and quietly get undefined.
  assert.equal("revokedAt" in row, false, "both spellings survive — the drift is still available");
});

// ── §13.4's restore, through the registry ───────────────────────────────────

test("⚠⚠ restore REFUSES when the log cannot reach that far — the feature is the refusal", async () => {
  // A plausible-but-unverifiable row is the one outcome §13.4 must not produce: it
  // would write a fiction into the programme and record it as an edit somebody made.
  reset();
  useHistoryStore.getState().clear();
  const row = useSheetStore.getState().sheet.rows[0]!;
  const col = useSheetStore.getState().sheet.columns[0]!;
  useHistoryStore.getState().record([
    { id: "h1", at: 5_000, author: null, kind: "cell", rowId: row.id, columnId: col.id, before: "b", after: "c" },
  ]);

  const out = await run("history.restoreRow", { rowId: row.id, at: 1_000 });
  const result = resultOf(out) as { error?: string; restored?: boolean };
  assert.match(result.error ?? "", /does not reach back/i);
  assert.equal(result.restored, false);
  // ⚠ And the sheet is untouched — a refusal that half-applied would be worse than
  // either outcome.
  assert.equal(useSheetStore.getState().sheet.rows[0]!.cells[col.id], row.cells[col.id]);
});

test("§13.4 — a reachable restore puts the cells back, as ONE undo step", async () => {
  reset();
  useHistoryStore.getState().clear();
  const sheet = useSheetStore.getState().sheet;
  const row = sheet.rows[0]!;
  const col = sheet.columns.find((c) => c.name === "Task name") ?? sheet.columns[0]!;
  const original = row.cells[col.id];

  // Edit through the store so the recorder is not needed for this assertion.
  useSheetStore.getState().setCell(row.id, col.id, "changed");
  useHistoryStore.getState().record([
    { id: "h1", at: 1_000, author: null, kind: "cell", rowId: row.id, columnId: col.id, before: original ?? null, after: "changed" },
  ]);

  const out = await run("history.restoreRow", { rowId: row.id, at: 1_000 });
  assert.equal((resultOf(out) as { restored?: boolean }).restored, true);
  assert.deepEqual(useSheetStore.getState().sheet.rows[0]!.cells[col.id], original);

  // ⚠ ONE undo takes the whole restore back (§2.2) — a restore is an ordinary edit.
  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.rows[0]!.cells[col.id], "changed");
});

test("history.points offers distinct moments, newest first", async () => {
  reset();
  useHistoryStore.getState().clear();
  const row = useSheetStore.getState().sheet.rows[0]!;
  const col = useSheetStore.getState().sheet.columns[0]!;
  const e = (at: number, columnId: string) => ({
    id: `h_${at}_${columnId}`, at, author: null, kind: "cell" as const, rowId: row.id, columnId, before: "a", after: "b",
  });
  useHistoryStore.getState().record([e(100, col.id), e(100, "other"), e(200, col.id)]);
  const out = await run("history.points", { rowId: row.id });
  assert.deepEqual((resultOf(out) as { points: { at: number }[] }).points.map((p) => p.at), [200, 100]);
});

// ── §13.4's retention — recovering a deleted row ────────────────────────────

test("§13.4 — a deleted row is recovered with the values it held", async () => {
  reset();
  useHistoryStore.getState().clear();
  const before = useSheetStore.getState().sheet;
  const doomed = before.rows[1]!;
  const col = before.columns[0]!;
  const originalValue = doomed.cells[col.id];

  // Record the deletion the way the recorder does, then delete it.
  useHistoryStore.getState().record([
    { id: "d1", at: 1_000, author: "ann@x", kind: "rowDelete", rowId: String(doomed.id), before: doomed.cells as never },
  ]);
  useSheetStore.getState().setSheet({ ...before, rows: before.rows.filter((r) => r.id !== doomed.id) });

  const out = await run("history.recoverRow", { rowId: String(doomed.id) });
  const result = resultOf(out) as { recovered?: boolean; rowId?: string };
  assert.equal(result.recovered, true);

  const recovered = useSheetStore.getState().sheet.rows.find((r) => String(r.id) === result.rowId);
  assert.ok(recovered, "no row was added");
  assert.deepEqual(recovered!.cells[col.id], originalValue);
  // ⚠ A NEW id — reusing the old one would collide with the room's tombstone under
  // LWW, and the delete would win the race and remove it again.
  assert.notEqual(String(recovered!.id), String(doomed.id));
});

test("⚠⚠ recovery REFUSES when the log no longer carries the values", async () => {
  // A row recovered without its values is not the row that was deleted, and an
  // empty one under its old id looks like a successful recovery.
  reset();
  useHistoryStore.getState().clear();
  useHistoryStore.getState().record([
    { id: "d1", at: 1_000, author: null, kind: "rowDelete", rowId: "row_lost" },
  ]);
  const rowsBefore = useSheetStore.getState().sheet.rows.length;

  const out = await run("history.recoverRow", { rowId: "row_lost" });
  const result = resultOf(out) as { error?: string; recovered?: boolean };
  assert.match(result.error ?? "", /no longer carries the values/i);
  assert.equal(result.recovered, false);
  assert.equal(useSheetStore.getState().sheet.rows.length, rowsBefore, "a refusal still added a row");
});

test("⚠ a row still on the sheet is refused rather than duplicated", async () => {
  reset();
  useHistoryStore.getState().clear();
  const existing = useSheetStore.getState().sheet.rows[0]!;
  useHistoryStore.getState().record([
    { id: "d1", at: 1_000, author: null, kind: "rowDelete", rowId: String(existing.id), before: {} as never },
  ]);
  const out = await run("history.recoverRow", { rowId: String(existing.id) });
  assert.match((resultOf(out) as { error?: string }).error ?? "", /already on this sheet/i);
});

test("history.recoverable lists what can be put back, and excludes what is back", async () => {
  reset();
  useHistoryStore.getState().clear();
  const onSheet = useSheetStore.getState().sheet.rows[0]!;
  useHistoryStore.getState().record([
    { id: "d1", at: 1_000, author: "ann@x#site2", kind: "rowDelete", rowId: "gone_row", before: { c: 1 } as never },
    { id: "d2", at: 2_000, author: null, kind: "rowDelete", rowId: String(onSheet.id), before: {} as never },
  ]);
  const out = await run("history.recoverable");
  const rows = (resultOf(out) as { rows: { rowId: string; deletedBy: string | null }[] }).rows;
  assert.deepEqual(rows.map((r) => r.rowId), ["gone_row"]);
  // ⚠ This machine's log holds the identity as set — there is no session in it to drop, and an
  // identity holding a `#` is shown whole (0.6.6).
  assert.equal(rows[0]!.deletedBy, "ann@x#site2");
});
