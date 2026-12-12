/**
 * §12.12's template resolution — the two guards and the ONE helper every plot
 * goes through. Three rows sweep twenty-three left alive.
 *
 * ⚠⚠ **ALL THREE ARE `find`/`some` OVER `t.id === wanted`, AND ALL THREE ARE
 * INVISIBLE ON THE HAPPY PATH.** Inverted, `some((t) => t.id !== wanted)` is TRUE
 * for any id at all once the workspace holds two templates — including an id that
 * does not exist. **So asking for a template that EXISTS still works under the
 * mutant**, and every ordinary test of these actions passes.
 * ▶▶ **The discriminating call names an id that does NOT exist.** The guard is
 * the whole subject: `output.selectTemplate` would make a nonexistent id active,
 * and `output.duplicateTemplate` would go on to copy from nothing.
 *
 * ⛔⛔ **`plotTemplate` IS A SHARED HELPER, NOT PART OF ANY ONE ACTION**, and the
 * record filed it under `schedule.lookAhead` — the action that happens to sit
 * above it — because rows were attributed by scanning backwards for the nearest
 * `name:`. It is reached by `output.preview`, `output.exportSvg`,
 * `output.exportPdf` and `output.exportPng` alike. It is tested here through
 * `output.exportSvg`, which reports the resolved template's NAME, and **the test
 * says which caller it went through** — a helper row has no single owner, so the
 * route has to be stated rather than assumed.
 *
 * ⚠⚠ **AND THE HELPER IS THE ONE OF THE THREE THAT IS WRONG IN THE QUIET
 * DIRECTION.** Inverted, naming a real template plots through **the other one** —
 * a different page size, palette and timescale — and returns a complete,
 * plausible artifact. Nothing errors. `plotTemplate`'s own docblock says it exists
 * so `readyPlotContext` and `plotContext` "cannot resolve a different one"; this
 * pins that they cannot resolve a different one from the CALLER either.
 *
 * ⚠ The fixture asserts TWO templates with distinct ids AND distinct names before
 * anything depends on it — with one template, `find((t) => t.id !== wanted)`
 * returns undefined for the real id and the mutant merely refuses, which reads as
 * a bug rather than as the wrong template.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { useOutputStore } from "../state/outputStore";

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


const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const templates = () => useOutputStore.getState().templates;
const activeId = () => useOutputStore.getState().activeId;

const MISSING = "template_that_does_not_exist";

test("⚠ the fixture: TWO shipped templates, distinct ids and distinct names", () => {
  assert.ok(templates().length >= 2, "§12.12 ships two families; with one, none of these rows is visible");
  const [a, b] = templates();
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.name, b.name, "identical names would hide the helper resolving the wrong template");
});

// ── output.selectTemplate — the `some` guard ────────────────────────────────

test("⚠⚠ selecting an id that does NOT exist is refused, and does not become active", async () => {
  const before = activeId();
  const r = await conductor.dispatch("output.selectTemplate", { templateId: MISSING });
  assert.match(errOf(r), /No output template/, "a nonexistent template was accepted");
  assert.equal(activeId(), before, "a refused selection changed the active template");
  assert.notEqual(activeId(), MISSING, "the active template is now an id nothing can resolve");
});

test("⚠ selecting a real template still works — the guard rejects one shape only", async () => {
  const wanted = templates()[1];
  const r = ok<{ active: string }>(await conductor.dispatch("output.selectTemplate", { templateId: wanted.id }));
  assert.equal(r.active, wanted.id);
  assert.equal(activeId(), wanted.id);
  await conductor.dispatch("output.selectTemplate", { templateId: templates()[0].id });
});

// ── output.duplicateTemplate — the `find` guard ─────────────────────────────

test("⚠⚠ duplicating an id that does NOT exist is refused, and copies nothing", async () => {
  const before = templates().length;
  const r = await conductor.dispatch("output.duplicateTemplate", { templateId: MISSING, name: "Ghost" });
  assert.match(errOf(r), /No output template/, "a nonexistent template was duplicated from");
  assert.equal(templates().length, before, "a refused duplicate still added a template");
  assert.equal(templates().some((t) => t.name === "Ghost"), false);
});

test("⚠ duplicating a real template adds one, under the new name", async () => {
  const before = templates().length;
  const source = templates()[0];
  const r = ok<{ id: string }>(
    await conductor.dispatch("output.duplicateTemplate", { templateId: source.id, name: "A copy" }),
  );
  assert.equal(templates().length, before + 1);
  const made = templates().find((t) => t.id === r.id)!;
  assert.equal(made.name, "A copy");
  useOutputStore.setState({ templates: templates().filter((t) => t.id !== r.id) });
});

// ── plotTemplate — the shared helper, reached through output.exportSvg ──────

test("⚠⚠ naming a template plots through THAT template — the helper, via exportSvg", async () => {
  const wanted = templates()[1];
  const r = ok<{ template: string }>(
    await conductor.dispatch("output.exportSvg", { templateId: wanted.id }),
  );
  assert.equal(
    r.template,
    wanted.name,
    "the plot resolved a different template than the one named — silently, with a complete artifact",
  );
  assert.notEqual(r.template, templates()[0].name, "it fell through to the first template");
});

test("⚠ and the OTHER template resolves to itself too — neither is right by position", async () => {
  const first = templates()[0];
  const r = ok<{ template: string }>(
    await conductor.dispatch("output.exportSvg", { templateId: first.id }),
  );
  assert.equal(r.template, first.name);
});

test("⛔ KNOWN NEGATIVE: a template id that does not exist is refused by the helper", async () => {
  const r = await conductor.dispatch("output.exportSvg", { templateId: MISSING });
  assert.match(errOf(r), /No output template/, "an unresolvable template still produced a plot");
});
