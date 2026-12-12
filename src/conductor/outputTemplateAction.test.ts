/**
 * `output.setTemplate` — §12's template, which was fifteen hand-written setters
 * in a panel and no action at all (invariant 9).
 *
 * ⚠ The interesting property under test is that this needs NO declaration tree.
 * `OutputTemplateSchema` is `.strict()` and carries no `.catch()`, so it rejects
 * both bad values and bogus paths on its own — which is precisely what
 * `UserSettings` could not do, and why §18 needed `validateSetting` while §12
 * does not.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useOutputStore } from "../state/outputStore";
import {
  shippedTemplates,
  isTemplateLocked,
  createTemplate,
  writeTemplatePath,
} from "../output/template";

const run = (name: string, params?: unknown) => conductor.dispatch(name, params);
const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");

/** A custom (editable) template, active. */
function withCustom() {
  const mine = createTemplate("Mine", shippedTemplates()[0]);
  useOutputStore.setState({ templates: [...shippedTemplates(), mine], activeId: mine.id });
  return mine;
}

const current = () => useOutputStore.getState().templates.find((t) => t.id === useOutputStore.getState().activeId)!;

test("a template property is set by dotted path, and reports what it replaced", async () => {
  const mine = withCustom();
  const was = mine.page.orientation;
  const other = was === "landscape" ? "portrait" : "landscape";

  const r = await run("output.setTemplate", { path: "page.orientation", value: other });
  assert.equal(err(r), "");
  assert.equal(current().page.orientation, other);
  assert.equal((r as { result: { was: unknown } }).result.was, was);
});

test("⚠ a SHIPPED family is refused — it is the reference your own is compared against", async () => {
  // §12.12. The panel greys its controls on exactly this test; if the action
  // did not refuse on the same one, an agent could rewrite a template no person
  // is allowed to touch.
  const shipped = shippedTemplates()[0];
  assert.equal(isTemplateLocked(shipped), true, "the fixture is not actually locked");
  useOutputStore.setState({ templates: shippedTemplates(), activeId: shipped.id });

  const r = await run("output.setTemplate", { path: "page.orientation", value: "portrait" });
  assert.match(err(r), /stays as it shipped|Duplicate it first/);
  const after = useOutputStore.getState().templates.find((t) => t.id === shipped.id)!;
  assert.deepEqual(after.page, shipped.page, "a shipped template was edited anyway");
});

test("⚠ a bogus path is refused, and the schema is what catches the last key", async () => {
  withCustom();
  const before = JSON.stringify(current());

  // An intermediate key that is not an object — caught by `writeTemplatePath`.
  assert.match(err(await run("output.setTemplate", { path: "page.size.nope", value: 1 })), /No such path/);
  // A final key that does not exist — caught by the STRICT schema.
  assert.match(err(await run("output.setTemplate", { path: "page.nonsense", value: 1 })), /rejected that value|No such path/);

  assert.equal(JSON.stringify(current()), before, "a refused path changed the template");
});

test("⚠ a value the schema refuses is rejected WITH the reason, and changes nothing", async () => {
  withCustom();
  const before = JSON.stringify(current());
  const r = await run("output.setTemplate", { path: "page.orientation", value: "sideways" });
  assert.match(err(r), /rejected that value/);
  assert.equal(JSON.stringify(current()), before);
});

test("a nested path reaches the timescale tiers", async () => {
  // The deepest thing the panel edits, and the one most likely to be wrong if
  // path-walking were naive.
  const mine = withCustom();
  const r = await run("output.setTemplate", {
    template: mine.name,
    path: "timescale.tiers.0.unit",
    value: "quarter",
  });
  assert.equal(err(r), "");
  assert.equal(current().timescale.tiers[0].unit, "quarter");
});

test("an unknown template is refused by name", async () => {
  withCustom();
  assert.match(err(await run("output.setTemplate", { template: "ghost", path: "page.size", value: "A3" })), /No template/);
});

test("⚠ an out-of-range tier index is REFUSED rather than punching a hole", () => {
  // A bare assignment to `tiers.5` on a two-element array yields
  // `[a, b, empty ×3, x]`, which the schema then rejects somewhere unrelated
  // with a message about the wrong tier. Refusing the index is the honest
  // answer, and it is why arrays are handled explicitly rather than waved
  // through.
  const t = shippedTemplates()[0];
  assert.ok(t.timescale.tiers.length < 5, "the fixture grew; pick a higher index");
  assert.equal(writeTemplatePath(t, "timescale.tiers.5.unit", "week"), null);
  assert.equal(writeTemplatePath(t, "timescale.tiers.-1.unit", "week"), null);
  assert.equal(writeTemplatePath(t, "timescale.tiers.x.unit", "week"), null);
  // The control: a real index still works, or the guard is just a wall.
  assert.ok(writeTemplatePath(t, "timescale.tiers.0.unit", "week"));
});

/**
 * ⛔⛔ **THE TEST ABOVE NEVER EXECUTES THE GUARD IT DESCRIBES.** Every path it
 * passes ends in `.unit`, so the walk consumes the index as an INTERMEDIATE key
 * and stops at `if (next === null || typeof next !== "object") return null` one
 * hop earlier — `tiers[5]` is `undefined`, `tiers[-1]` is `undefined`, `tiers.x`
 * is `undefined`. Three of its four assertions return `null` for a reason that
 * has nothing to do with the index guard, and on the fourth `node` is a TIER
 * OBJECT, never the array. `Array.isArray(node)` is false every time, so both
 * comparisons inside it are dead and either can be inverted with the test still
 * green. Measured 2026-09-08: both mutants survive this file.
 *
 * ▶▶ **The path has to END at the index.** Then `node` IS `tiers` and the guard
 * runs — which is also the shape the panel's own "add a tier" write takes.
 *
 * ⚠⚠ **TWO MUTATION ROWS ON ONE LINE, AND NO ONE FIXTURE COVERS BOTH.** They
 * fail at opposite ends, so each gets its own index and its own assertion:
 *   - `i >= node.length` → `i > node.length` is wrong ONLY AT the length, so the
 *     index is exactly `tiers.length` — the first one past the end, the one that
 *     punches the hole the comment above forbids;
 *   - `i < 0` → `i <= 0` is wrong ONLY AT zero, so the index is `0`. That is the
 *     ORDINARY case, not a boundary, which is why no out-of-range fixture can
 *     ever reach it and why this row outlived the test written to catch it.
 */
test("⚠⚠ the tier index guard RUNS when the path ends at the index — both ends of it", () => {
  const t = shippedTemplates()[0];
  const n = t.timescale.tiers.length;
  assert.ok(n > 0, "the fixture has no tiers, so there is no index to address");
  const tier = { unit: "week", align: "start" };

  // The upper end. `i > node.length` would let exactly this index through and
  // append, which is the hole — the array is `.max(3)` and the schema would then
  // reject it somewhere unrelated.
  assert.equal(
    writeTemplatePath(t, `timescale.tiers.${n}`, tier),
    null,
    `tiers.${n} was accepted on an array of ${n} — the first index PAST the end`,
  );

  // The lower end. Index 0 must SUCCEED; `i <= 0` refuses it, and refusing it
  // takes the panel's most-used tier with it.
  const w = writeTemplatePath(t, "timescale.tiers.0", tier);
  assert.ok(w, "tiers.0 was REFUSED — a valid index, and the one the panel writes most");
  assert.equal(w.timescale.tiers.length, n, "writing tiers.0 changed the tier count");
  assert.deepEqual(w.timescale.tiers[0], tier, "tiers.0 did not receive the value");
});

test("the new actions are in the MANIFEST every surface renders from", () => {
  // Invariant 9's actual claim. The menu bar curates, but the command palette
  // and the MCP tool list are both `conductor.manifest()` verbatim — so being
  // in it is what "reachable by name" means.
  const names = conductor.manifest().map((a) => a.name);
  for (const n of [
    "output.setTemplate",
    "settings.set",
    "settings.list",
    "schedule.setPrimaryBaseline",
    "view.columnVisible",
    "view.freezeColumns",
    "rules.rename",
    "rules.setCondition",
    "rules.setFormat",
  ]) {
    assert.ok(names.includes(n), `${n} is registered but not in the manifest`);
  }
});
