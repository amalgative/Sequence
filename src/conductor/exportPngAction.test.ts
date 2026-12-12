import test from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";

/**
 * §12.11's PNG, on the agent surface.
 *
 * ⚠ **Added because the spec pairs PNG WITH SVG** — *"any single output at a
 * chosen resolution — the drop-into-a-deck path"* — while an agent could reach
 * `output.exportSvg` and `output.exportPdf` and not this one, though the UI
 * offered all three. The asymmetry was the defect; the capability already
 * existed in `output/png.ts`.
 *
 * ## ⚠⚠ What can and cannot be tested here
 *
 * `pageToPng` rasterises through `Image` and `canvas`, and `output/png.ts` calls
 * itself "the boundary where `output/`'s purity stops". **There is no DOM in
 * this suite**, so the happy path cannot run here at all — it was verified by
 * driving the app instead.
 *
 * ⚠ That makes the REFUSAL the branch worth pinning, and it is testable
 * precisely because Node has no `document`: an agent calling this without a
 * canvas must get a sentence naming the alternative, not a `ReferenceError`
 * from three files away.
 */

const action = () => conductor.list().find((a) => a.name === "output.exportPng");

test("⚠ output.exportPng is registered, and is a read", () => {
  const a = action();
  assert.ok(a, "output.exportPng is not registered — the PNG asymmetry is back");
  assert.equal(a.kind, "read", "plotting to PNG changes nothing and must not be a mutate");
  assert.equal(a.guard, "none");
});

test("⚠ its description names the base64 contract, as exportSvg's names its own", () => {
  // `exportSvg` promises "an agent gets the artifact rather than a path it
  // cannot read", and this returns a data URL for the same reason. A caller
  // choosing between them reads these two sentences and nothing else.
  assert.match(action()!.description, /base64|data URL/i);
});

test("⚠⚠ without a canvas it REFUSES in a sentence, rather than throwing", async () => {
  assert.equal(typeof document, "undefined", "this test is meaningless if a DOM appears");
  const r = (await conductor.dispatch("output.exportPng", {})) as {
    ok: boolean;
    result?: { error?: string };
  };
  assert.equal(r.ok, true, "a refusal is a RESULT, not a thrown dispatch");
  assert.match(
    r.result?.error ?? "",
    /canvas/i,
    "the refusal must say why, so a headless caller knows it is not a bad template",
  );
  assert.match(
    r.result?.error ?? "",
    /exportSvg/,
    "and it must name the alternative that does work headless",
  );
});
