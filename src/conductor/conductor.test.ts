import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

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


test("every registered action carries a JSON Schema — the MCP manifest is free", () => {
  const manifest = conductor.manifest();
  assert.ok(manifest.length > 0);
  for (const tool of manifest) {
    assert.ok(tool.name.includes("."), `${tool.name} should be a dotted id`);
    assert.ok(tool.description.length > 20, `${tool.name} needs a real description`);
    assert.equal(typeof tool.inputSchema, "object");
    assert.ok(["read", "mutate"].includes(tool.kind));
  }
});

test("dispatch validates params and never throws", async () => {
  const ok = await conductor.dispatch("app.info");
  assert.equal(ok.ok, true);
  const missing = await conductor.dispatch("nope.nothere");
  assert.equal(missing.ok, false);
});

test("a proposal-guarded action refuses to apply without consent", async () => {
  conductor.register({
    name: "test.bulkMove",
    title: "Bulk move",
    summary: "Move many rows at once",
    description: "Test-only action standing in for levelling — moves many dates.",
    kind: "mutate",
    guard: "proposal",
    params: z.object({}),
    handler: () => "APPLIED",
  });

  const refused = await conductor.dispatch("test.bulkMove", {});
  assert.equal(refused.ok, false);
  assert.match(String(refused.ok === false && refused.error), /proposal/);

  const allowed = await conductor.dispatch("test.bulkMove", {}, { consent: "proposal" });
  assert.deepEqual(allowed, { ok: true, result: "APPLIED" });
});

test("an outward-facing action requires explicit human approval", async () => {
  conductor.register({
    name: "test.sendTransmittal",
    title: "Send transmittal",
    summary: "Send a transmittal to the distribution list",
    description: "Test-only action standing in for spec.md §10.7 — leaves the building.",
    kind: "mutate",
    guard: "confirm",
    params: z.object({}),
    handler: () => "SENT",
  });

  const refused = await conductor.dispatch("test.sendTransmittal", {});
  assert.equal(refused.ok, false, "an agent must not be able to send unattended");
  assert.match(String(refused.ok === false && refused.error), /human approval/);

  const allowed = await conductor.dispatch("test.sendTransmittal", {}, { consent: "confirm" });
  assert.deepEqual(allowed, { ok: true, result: "SENT" });
});

test("unguarded actions still run freely", async () => {
  const r = await conductor.dispatch("schema.describe", {});
  assert.equal(r.ok, true);
  assert.ok(r.ok && Array.isArray((r.result as { columnTypes: string[] }).columnTypes));
});

test("§12's output actions are registered and actually produce artifacts", async () => {
  // Invariant 9: nothing is reachable only by clicking. The menu bar RENDERS
  // this registry, so a menu item is only ever as real as its action — and a
  // greyed item and a broken one look identical on screen. Assert the registry
  // rather than clicking, which is also the only check that survives a session.
  await import("./actions");

  const names = conductor.manifest().map((t: { name: string }) => t.name);
  for (const required of [
    "output.preview",
    "output.exportPdf",
    "output.exportSvg",
    "output.listTemplates",
    "output.selectTemplate",
    "output.duplicateTemplate",
  ]) {
    assert.ok(names.includes(required), `${required} is not registered; its menu item is a lie`);
  }

  // And they run. `output.exportPdf` returning a base64 PDF is the deliverable.
  const pdf = await conductor.dispatch("output.exportPdf", {});
  assert.equal(pdf.ok, true, `exportPdf failed: ${pdf.ok === false ? pdf.error : ""}`);
  const out = pdf.ok ? (pdf.result as { pages: number; bytes: number; base64: string }) : null;
  assert.ok(out && out.pages >= 1, "no pages");
  assert.ok(out!.bytes > 1000, "a PDF under 1kB is not a plotted programme");
  assert.equal(
    Buffer.from(out!.base64, "base64").toString("latin1").slice(0, 8),
    "%PDF-1.4",
    "the base64 does not decode to a PDF",
  );

  const svg = await conductor.dispatch("output.exportSvg", {});
  assert.equal(svg.ok, true);
  const docs = svg.ok ? (svg.result as { documents: string[] }).documents : [];
  assert.ok(docs.length >= 1 && docs[0].startsWith("<svg "), "exportSvg did not return SVG");
});
