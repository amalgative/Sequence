/**
 * §6.2's `view.addPeriodBand` — the forwards guard and the three optional-field
 * spreads. Sweep twenty-three left all four alive.
 *
 * ⚠⚠ **THE OMITTED-FIELD DIRECTION PROVES NOTHING HERE, AND IT LOOKS LIKE IT
 * WOULD.** The mutants invert `...(label !== undefined ? { label } : {})` into
 * `...(label === undefined ? { label } : {})`, so on a call that names NO
 * optional field the mutant spreads `{ label: undefined }` where the original
 * spreads `{}`. Those are the same value to everything downstream:
 * `PeriodBandSchema` gives `label`, `color` and `opacity` a `.default()`, and zod
 * treats an explicit `undefined` as absent, so **both readings produce the
 * identical band.** A test asserting "add a band with no options, get the
 * defaults" passes under all three mutants and reads as coverage.
 * ▶▶ **Only a call that NAMES each field, with a value the defaults could never
 * produce, can see the inversion** — this file's own version of *"the old tests
 * passed `units: 50` and otherwise named no field at all."*
 *
 * ⚠ And the fields must be asserted SEPARATELY. The three spreads are three
 * distinct sites; one assertion covering all three would go red for any of them
 * and could not say which, so each control below is aimed at one line.
 *
 * ⛔⛔ **`label` HAS A SECOND DEFAULT, IN THE STORE, AND IT IS THE LOUD ONE.**
 * `sheetStore.addPeriodBand` fills a missing label with `Phase ${n + 1}` before
 * the schema is reached. So under the `label` mutant a band added with
 * `label: "Sea trials"` comes back named **`Phase 1`** — not empty, not the value
 * asked for, but a plausible-looking auto-name. **A wrong answer that reads like
 * a designed one is the kind a fixture has to be built to catch.**
 *
 * ⚠ The `to < from` guard is a BOUNDARY with exactly one input. `<` and `<=`
 * differ on `to === from` and on nothing else, so the single-day band is the only
 * fixture that can see it — and a single-day band is a real thing to draw (a
 * shutdown, a milestone week's start), which is why the guard is `<` and not
 * `<=` in the first place.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import type { PeriodBand } from "../model/periodBand";

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const reset = () => useSheetStore.getState().setSheet(demoSheet());
const bands = (): PeriodBand[] => useSheetStore.getState().sheet.periodBands;

// ── the forwards guard: `to < from` ──────────────────────────────────────────

test("⚠ the fixture starts with no bands — or an index below means nothing", () => {
  reset();
  assert.equal(bands().length, 0, "demoSheet must carry no period bands");
});

test("⚠⚠ a SINGLE-DAY band is accepted — the one input `<` and `<=` disagree on", async () => {
  reset();
  const r = ok<{ count: number }>(
    await conductor.dispatch("view.addPeriodBand", { from: "2026-03-01", to: "2026-03-01" }),
  );
  assert.equal(r.count, 1, "a band whose from and to are the same day was refused");
  assert.equal(bands().length, 1);
  assert.equal(bands()[0].from, "2026-03-01");
  assert.equal(bands()[0].to, "2026-03-01");
});

test("⛔ KNOWN NEGATIVE: a genuinely backwards band is still refused", async () => {
  reset();
  const r = await conductor.dispatch("view.addPeriodBand", { from: "2026-03-02", to: "2026-03-01" });
  assert.match(errOf(r), /a band runs forwards/, "the guard is gone, not merely weakened");
  assert.equal(bands().length, 0, "a refused band must not reach the sheet");
});

test("⚠ and an ordinary forwards band is accepted — the guard rejects one shape only", async () => {
  reset();
  ok(await conductor.dispatch("view.addPeriodBand", { from: "2026-03-01", to: "2026-03-31" }));
  assert.equal(bands().length, 1);
});

// ── the three optional-field spreads, one assertion each ─────────────────────

test("⚠⚠ a NAMED label reaches the band — under the mutant it comes back `Phase 1`", async () => {
  reset();
  ok(await conductor.dispatch("view.addPeriodBand", {
    from: "2026-03-01",
    to: "2026-03-31",
    label: "Sea trials",
  }));
  assert.equal(
    bands()[0].label,
    "Sea trials",
    "the label was dropped and the store's `Phase n` auto-name stood in for it",
  );
});

test("⚠⚠ a NAMED colour reaches the band — under the mutant it is the schema default", async () => {
  reset();
  ok(await conductor.dispatch("view.addPeriodBand", {
    from: "2026-03-01",
    to: "2026-03-31",
    color: "#123456",
  }));
  assert.notEqual(bands()[0].color, "#e8eef6", "the colour fell back to PeriodBandSchema's default");
  assert.equal(bands()[0].color, "#123456");
});

test("⚠⚠ a NAMED opacity reaches the band — under the mutant it is the schema default", async () => {
  reset();
  ok(await conductor.dispatch("view.addPeriodBand", {
    from: "2026-03-01",
    to: "2026-03-31",
    opacity: 0.25,
  }));
  assert.notEqual(bands()[0].opacity, 1, "the opacity fell back to PeriodBandSchema's default");
  assert.equal(bands()[0].opacity, 0.25);
});

test("⚠ all three at once, since that is how a band is actually authored", async () => {
  reset();
  ok(await conductor.dispatch("view.addPeriodBand", {
    from: "2026-04-01",
    to: "2026-04-30",
    label: "Shutdown",
    color: "#ff0000",
    opacity: 0.5,
  }));
  assert.deepEqual(bands()[0], {
    from: "2026-04-01",
    to: "2026-04-30",
    label: "Shutdown",
    color: "#ff0000",
    opacity: 0.5,
  });
});

/**
 * ⚠⚠ **KEPT AS A KNOWN NEGATIVE, AND LABELLED SO NOBODY MISTAKES IT FOR
 * COVERAGE.** This is the omitted-field case, and it passes under every one of
 * the three spread mutants — `{ f: undefined }` and `{}` both reach the schema's
 * default. It is here because the defaults are a real promise §6.2 makes, not
 * because it discriminates. **Do not count it toward those rows.**
 */
test("⛔ KNOWN NEGATIVE (does not discriminate): omitting the options gives the defaults", async () => {
  reset();
  ok(await conductor.dispatch("view.addPeriodBand", { from: "2026-05-01", to: "2026-05-31" }));
  assert.deepEqual(bands()[0], {
    from: "2026-05-01",
    to: "2026-05-31",
    label: "Phase 1",
    color: "#e8eef6",
    opacity: 1,
  });
});
