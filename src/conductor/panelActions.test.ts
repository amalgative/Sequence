/**
 * View ▸ Panels, and the capability report.
 *
 * ⚠⚠ **This file exists because the whole submenu was DEAD and nothing noticed.**
 * `MenuBar.tsx` generates an item per panel named `panel.<id>`, `enabled()` is
 * `conductor.has(item.action)`, and no `panel.*` action was registered anywhere —
 * so all fourteen rendered disabled, including the nine that are built and sitting
 * one rail icon away. 1375 tests were green over it.
 *
 * ⚠ The assertions are a DRIFT check between `panels.ts` and the registry, in both
 * directions, because either direction is a real failure: a built panel with no
 * action is a menu that lies about what exists, and an unbuilt panel WITH one is a
 * clickable stub — which is the thing `panels.ts` deliberately renders greyed.
 */

import { test } from "node:test";
import { isPanelEnabled } from "../panels/panels";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { PANELS } from "../panels/panels";

/**
 * ⛔⛔ **THIS FILE USED TO GET ITS SHEET FOR FREE, AND THAT WAS THE DEFAULT DOING UNDECLARED WORK.**
 * Until 2026-09-14 the store opened with `demoSheet()`, so every test here dispatched against a
 * worked example nobody had asked for in this file. Removing the default schedule (decided 2026-09-14 —
 * the window now opens on a start screen) turned that into 13 failures across five files, all
 * saying variations of "this sheet has no schedule enabled".
 *
 * ▶▶ **The failures were the point.** A test that depends on a fixture it never names is a test
 * whose subject can be changed from somewhere else entirely. Declaring it here costs one line and
 * makes the dependency visible.
 */
useSheetStore.getState().setSheet(demoSheet());


const registered = () => new Set(conductor.list().map((a) => a.name));

test("⚠⚠ every BUILT panel has a `panel.*` action — or its menu item renders greyed", () => {
  const names = registered();
  const missing = PANELS.filter((p) => isPanelEnabled(p) && !names.has(`panel.${p.id}`)).map((p) => p.id);
  assert.deepEqual(
    missing,
    [],
    `built panels with no action: ${missing.join(", ")} — View ▸ Panels draws these disabled`,
  );
});

test("⚠ an UNBUILT panel has NO action, so its stub stays disabled rather than clickable", () => {
  const names = registered();
  const clickable = PANELS.filter((p) => !isPanelEnabled(p) && names.has(`panel.${p.id}`)).map((p) => p.id);
  assert.deepEqual(
    clickable,
    [],
    `unbuilt panels made clickable: ${clickable.join(", ")} — panels.ts says these render disabled`,
  );
});

test("⚠ there is no `panel.*` action for an id `panels.ts` does not name", () => {
  // A hand-written registration that outlived its panel would sit in the palette
  // opening nothing. The loop that registers these makes it impossible; this
  // asserts the property rather than the implementation.
  const known = new Set(PANELS.map((p) => `panel.${p.id}`));
  const orphans = [...registered()].filter((n) => n.startsWith("panel.") && !known.has(n));
  assert.deepEqual(orphans, [], `actions for panels that do not exist: ${orphans.join(", ")}`);
});

test("the panel actions are reads, not mutations — opening a drawer changes no data", () => {
  for (const a of conductor.list().filter((x) => x.name.startsWith("panel."))) {
    assert.equal(a.kind, "read", `${a.name} is a mutate`);
    assert.equal(a.guard, "none", `${a.name} is guarded`);
  }
});

/**
 * ⚠⚠ **`app.info` advertised three features that do not exist.** It reported
 * `levelling`, `scenarioMerge` and `importExportP6` as `hasTauri()` — true on
 * desktop — while `schedule.level`, `schedule.scenario.*` and `file.import/exportP6`
 * are registered nowhere. Its own description tells an agent to call it FIRST, so
 * the one action whose job is to say what works was the one overstating it.
 *
 * ⚠ This test ties the claim to the registry rather than to a hardcoded `false`,
 * so building any of the three makes it fail and the report has to be updated
 * deliberately — which is the only way a capability list stays true.
 */
test("⚠⚠ app.info never reports a capability whose actions are not registered", async () => {
  const names = registered();
  const backing: Record<string, string[]> = {
    levelling: ["schedule.level"],
    scenarioMerge: ["schedule.scenario.merge", "schedule.scenario.new"],
    /*
     * ⚠ The REGISTERED names. This read `file.importP6` / `file.exportP6`, neither
     * of which has ever existed — the flag was `false`, so the loop below never
     * reached them and two invented action names sat here unchallenged. ⛔ A
     * backing list nothing exercises is a claim, not a check.
     */
    importExportInterchange: ["file.importXer", "file.exportXer", "file.importScheduleXml", "file.exportScheduleXml"],
    // ⚠ The same flag under its old name, kept for agents that read it.
    importExportP6: ["file.importXer", "file.exportXer", "file.importScheduleXml", "file.exportScheduleXml"],
  };

  const r = (await conductor.dispatch("app.info", {})) as {
    result: { capabilities: Record<string, boolean> };
  };
  const caps = r.result.capabilities;

  for (const [cap, actions] of Object.entries(backing)) {
    const anyRegistered = actions.some((a) => names.has(a));
    if (caps[cap] === true) {
      assert.ok(
        anyRegistered,
        `app.info claims ${cap} but none of ${actions.join(", ")} is registered — an agent told to call this first would plan around it`,
      );
    }
    if (!anyRegistered) {
      assert.equal(
        caps[cap],
        false,
        `${cap} is unbuilt, so app.info must say false rather than "desktop-only"`,
      );
    }
  }
});

// ── §7.6's levelling, registered 2026-08-12 ──────────────────────────────────

test("⚠⚠ schedule.level is registered and guarded — the guard is an agent's confirmation", async () => {
  // Two things that must stay true together:
  //   1. the action exists, so the menu item is not greyed for nothing;
  //   2. it carries the `proposal` guard, so it cannot move dates unannounced.
  // ⛔ A third — "it refuses on web" — was lifted by the owner on 2026-09-23: allowed there
  //    BEHIND CONFIRMATION, and for an agent that confirmation IS this guard.
  const names = registered();
  assert.ok(names.has("schedule.level"), "schedule.level is not registered");

  const def = conductor.list().find((a) => a.name === "schedule.level")!;
  assert.equal(def.guard, "proposal", "levelling moves dates in bulk — invariant 4");

  // ⚠⚠ Without consent the GUARD refuses before the handler runs — asserted
  // here rather than worked around, because it is the guard doing its job.
  const refused = await conductor.dispatch("schedule.level", {});
  assert.equal(refused.ok, false);
  assert.match(String(refused.ok === false && refused.error), /proposal/i);

  // ⚠⚠ **Changed 2026-08-12 with §15.2's preview/apply split.** With consent it
  // reaches the handler, and Node has no Tauri — so this IS the web surface. It
  // must now COMPUTE rather than refuse, because a proposal writes nothing.
  const r = await conductor.dispatch("schedule.level", {}, { consent: "proposal" });
  assert.equal(r.ok, true);
  const result = r.ok === true && (r.result as { error?: string; applied?: boolean });
  assert.ok(
    !(result && result.error),
    "a levelling PREVIEW must not be refused on web — §15.2 excludes applying, not computing",
  );
  assert.equal(result && result.applied, false, "a preview must never report itself applied");
});

test("⛔ the web surface APPLIES levelling now — behind the guard, never without it", async () => {
  // ⛔ Owner's ruling 2026-09-23 (WEB_PARITY.md #29): this asserted the opposite for six weeks.
  // Allowed "behind confirmation" — so the apply must work WITH consent and be refused WITHOUT.
  const unguarded = await conductor.dispatch("schedule.level", { accept: ["row_whatever"] });
  assert.equal(unguarded.ok, false, "an apply with no consent reached the handler");
  const preview = await conductor.dispatch("schedule.level", {}, { consent: "proposal" });
  assert.equal(preview.ok, true);
  assert.ok(
    !(preview.ok === true && (preview.result as { error?: string }).error),
    "the read half must be open on web",
  );

  // ⚠ A row id that need not exist: the refusal must land BEFORE anything is
  // computed against it, so a bad id cannot distinguish the two paths.
  const applied = await conductor.dispatch(
    "schedule.level",
    { accept: ["row_whatever"] },
    { consent: "proposal" },
  );
  assert.equal(applied.ok, true);
  const r = applied.ok === true && (applied.result as { error?: string; applied?: boolean });
  assert.doesNotMatch(String(r && r.error), /desktop operation/, "the web still refuses to apply");
});

test("⚠ app.info's levelling flag says what the web surface can do — apply, since 2026-09-23", async () => {
  // It read `false` on the web while the handler refused there. The refusal is gone, so a
  // `false` here would be the under-reporting lie: an agent would never try an apply it may make.
  const r = (await conductor.dispatch("app.info", {})) as {
    result: { surface: string; capabilities: Record<string, boolean> };
  };
  assert.equal(r.result.surface, "web");
  assert.equal(r.result.capabilities.levelling, true);
});

// ── §8.5's earned value action, registered 2026-08-12 ────────────────────────

test("⚠⚠ cost.earnedValue names its formula in the payload, not just in the UI", () => {
  // §8.5: "the formula in use is named on every report that carries an EAC."
  // A UI that remembers to print it and an agent payload that does not is half a
  // requirement — the three formulas sit £855 apart on one worked row.
  const names = registered();
  assert.ok(names.has("cost.earnedValue"), "cost.earnedValue is not registered");

  const def = conductor.list().find((a) => a.name === "cost.earnedValue")!;
  assert.equal(def.kind, "read", "earned value reports; it must not mutate");
  assert.equal(def.guard ?? "none", "none", "a read needs no guard");
});

test("cost.earnedValue returns per-row AND project totals", async () => {
  const r = await conductor.dispatch("cost.earnedValue", {});
  assert.equal(r.ok, true);
  const result = r.ok === true && (r.result as {
    formula: string;
    formulaLabel: string;
    project: { formula: string };
    rows: unknown[];
  });
  assert.ok(result);
  // §8.5's "per row … and per project", both in one answer.
  assert.ok(Array.isArray(result.rows));
  assert.equal(result.formula, "cpi", "the default formula is not reported");
  assert.ok(result.formulaLabel.length > 20, "the formula has no readable label");
  assert.equal(result.project.formula, "cpi", "the rollup dropped its formula");
});

test("⚠ a different EAC formula is honoured and reported back", async () => {
  const r = await conductor.dispatch("cost.earnedValue", { formula: "remainingAtBudget" });
  const result = r.ok === true && (r.result as { formula: string; formulaLabel: string });
  assert.equal(result && result.formula, "remainingAtBudget");
  assert.match(String(result && result.formulaLabel), /remaining work runs to budget/);
});

// ── §8.3's cost breakdown, registered 2026-08-12 ─────────────────────────────

test("⚠ cost.byCode refuses when costing is off, rather than reporting zeros", async () => {
  // §8.1 makes costing opt-in. A chart of accounts full of zeros for a project
  // that never opted in reads as "nothing has been spent".
  const names = registered();
  assert.ok(names.has("cost.byCode"), "cost.byCode is not registered");

  const def = conductor.list().find((a) => a.name === "cost.byCode")!;
  assert.equal(def.kind, "read");

  const r = await conductor.dispatch("cost.byCode", {});
  assert.equal(r.ok, true);
  const result = r.ok === true && (r.result as { error?: string });
  // The demo sheet has costing off, so this is the refusal path.
  assert.match(String(result && result.error), /Costing is not enabled|no schedule/);
});

// ── §4.10's scenarios, registered 2026-08-12 ─────────────────────────────────

test("⚠⚠ §15.2 excludes scenario MERGE but not the diff — and the code follows the wording", () => {
  // §15.2's list reads "levelling, scenario merge, plot setup, …". It names a
  // STEP for scenarios and a whole operation for levelling, and the asymmetry
  // below is that wording rather than an oversight.
  const names = registered();
  for (const n of ["schedule.scenario.new", "schedule.scenario.diff", "schedule.scenario.merge"]) {
    assert.ok(names.has(n), `${n} is not registered`);
  }
  const merge = conductor.list().find((a) => a.name === "schedule.scenario.merge")!;
  assert.equal(merge.guard, "proposal", "a merge moves dates in bulk — invariant 4");
  const diff = conductor.list().find((a) => a.name === "schedule.scenario.diff")!;
  assert.equal(diff.kind, "read", "comparing must not mutate");
  assert.equal(diff.guard ?? "none", "none", "a read needs no guard");
});

test("⚠ forking, comparing AND merging work on the web surface (merge since 2026-09-23)", async () => {
  // Node has no Tauri, so this is the web surface as far as the actions can tell.
  const forked = await conductor.dispatch(
    "schedule.scenario.new",
    { name: "Recovery", at: "2026-08-12T00:00:00Z" },
    { consent: "proposal" },
  );
  assert.equal(forked.ok, true);
  const created = forked.ok === true && (forked.result as { id?: string; error?: string });
  assert.ok(created);
  // ⚠ The demo sheet has the schedule on, so the fork should succeed rather than
  // hit the no-schedule refusal — if it did not, this test proves nothing below.
  assert.ok(created.id, `fork refused: ${created.error}`);

  const compared = await conductor.dispatch("schedule.scenario.diff", { scenarioId: created.id });
  assert.equal(compared.ok, true);
  const diff = compared.ok === true && (compared.result as { error?: string; unchangedCount?: number });
  assert.equal(diff && diff.error, undefined, "comparing was refused on the web surface");

  // ⛔ And the merge — allowed on the web behind confirmation since 2026-09-23. Without consent
  // the guard refuses; with it, the handler merges rather than naming the desktop.
  const unguarded = await conductor.dispatch("schedule.scenario.merge", { scenarioId: created.id, accept: ["row_anything"] });
  assert.equal(unguarded.ok, false, "a merge with no consent reached the handler");
  const merged = await conductor.dispatch(
    "schedule.scenario.merge",
    { scenarioId: created.id, accept: ["row_anything"] },
    { consent: "proposal" },
  );
  const m = merged.ok === true && (merged.result as { applied: boolean; error?: string });
  assert.doesNotMatch(String(m && m.error), /desktop operation/);
  assert.equal(m && m.applied, true, "the web still refuses to merge");
});

test("⚠ app.info's scenarioMerge tracks the surface now the actions exist", async () => {
  const r = (await conductor.dispatch("app.info", {})) as {
    result: { capabilities: Record<string, boolean> };
  };
  // ⛔ True on the web since 2026-09-23 — the merge works there behind confirmation.
  assert.equal(r.result.capabilities.scenarioMerge, true);
});

// ── §5.6's compression assistant, registered 2026-08-12 ──────────────────────

test("⚠ schedule.compression is a READ — it ranks and proposes, it does not act", async () => {
  // §5.6 says so outright, and it is why this carries no `proposal` guard while
  // levelling and scenario merge do: compressing a row means editing its
  // duration, which is an ordinary edit a person makes.
  const names = registered();
  assert.ok(names.has("schedule.compression"), "schedule.compression is not registered");

  const def = conductor.list().find((a) => a.name === "schedule.compression")!;
  assert.equal(def.kind, "read");
  assert.equal(def.guard ?? "none", "none");

  const r = await conductor.dispatch("schedule.compression", {});
  assert.equal(r.ok, true);
  const result = r.ok === true && (r.result as { candidates?: unknown[]; costToCrashNote?: string });
  assert.ok(Array.isArray(result && result.candidates), "no candidate list returned");
  // ⚠ The gap travels with the payload, not just in the UI — an agent choosing
  // what to compress needs to know the crash cost is absent and why.
  // ⚠⚠ Was `/§7\.4/` — the test REQUIRED the caveat to cite a section, so
  // O-k's rule could not be applied without failing it. The defect was not
  // unguarded; it was mandated. Assert the INTENT instead: the caveat says what
  // is not computed and why, in words a planner can act on.
  assert.match(String(result && result.costToCrashNote), /crash model/i);
});

test("⛔ app.info on the web withholds nothing §15.2 no longer withholds (rulings 2026-09-23)", async () => {
  // §15.2's exclusion list is empty since the owner's rulings on WEB_PARITY.md #29–#32. A `false`
  // here would tell an agent the web cannot do something it can — the under-reporting direction.
  const r = (await conductor.dispatch("app.info", {})) as {
    result: { surface: string; capabilities: Record<string, boolean> };
  };
  assert.equal(r.result.surface, "web");
  for (const cap of ["levelling", "scenarioMerge", "plotSetup", "importExportInterchange", "importExportP6"]) {
    assert.equal(r.result.capabilities[cap], true, `app.info says the web cannot ${cap}`);
  }
});
