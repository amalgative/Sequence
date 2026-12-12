/**
 * The Milestone Map's underlay controls act on a CHOSEN underlay — the newest by default — not the
 * first (`model/underlay.ts`'s `activeUnderlay` carries the finding). The rule is tested pure; the
 * second test pins that the map view asks it, and offers the choice.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { activeUnderlay, underlayLabels } from "../../model/underlay";

const plan = { id: "und_plan", name: "Site plan" };
const elev = { id: "und_elev", name: "Elevation" };
const again = { id: "und_plan2", name: "Site plan" };

test("⛔ with none chosen, the controls hold the most RECENTLY added underlay — not the first", () => {
  assert.equal(activeUnderlay([plan, elev], null)?.id, "und_elev");
  assert.equal(activeUnderlay([plan], null)?.id, "und_plan");
  assert.equal(activeUnderlay([], null), null);
});

test("⛔ a chosen underlay is held — and when it is removed, the newest takes over", () => {
  assert.equal(activeUnderlay([plan, elev], "und_plan")?.id, "und_plan");
  assert.equal(activeUnderlay([elev, again], "und_plan")?.id, "und_plan2", "the chosen one is gone");
});

test("⚠ the picker tells two underlays of the same name apart", () => {
  assert.deepEqual(underlayLabels([plan, elev, again, { id: "und_x", name: "" }]).map((o) => o.label), ["Site plan", "Elevation", "Site plan (2)", "Picture"]);
});

test("⛔ the map view's sliders and Remove act on activeUnderlay, a new one becomes the chosen one, and more than one offers a picker", () => {
  const src = readFileSync(new URL("./MilestoneMapView.tsx", import.meta.url), "utf8");
  const sf = ts.createSourceFile("MilestoneMapView.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const code: string[] = [];
  const jsx: { tag: string; attrs: Record<string, string> }[] = [];
  const walk = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && n.initializer) code.push(`${n.name.getText(sf)} = ${n.initializer.getText(sf)}`);
    if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
      const attrs: Record<string, string> = {};
      for (const a of n.attributes.properties) if (ts.isJsxAttribute(a) && a.initializer) attrs[a.name.getText(sf)] = a.initializer.getText(sf);
      jsx.push({ tag: n.tagName.getText(sf), attrs });
    }
    n.forEachChild(walk);
  };
  walk(sf);
  assert.ok(code.includes("u = activeUnderlay(map.underlays, underlayId)"), "the controls do not use activeUnderlay");
  assert.ok(!code.some((c) => /underlays\[0\]/.test(c)), "something still reaches for the FIRST underlay");
  const addUnderlay = code.find((c) => c.startsWith("addUnderlay = "));
  assert.match(addUnderlay ?? "", /setUnderlayId\(r\.underlay\)/, "a new underlay does not become the chosen one");
  const picker = jsx.find((j) => j.tag === "Select" && j.attrs.ariaLabel === '"Underlay to adjust"');
  assert.ok(picker, "no picker for which underlay to adjust");
  assert.match(picker!.attrs.onChange ?? "", /setUnderlayId\(id\)/);
  const remove = jsx.filter((j) => j.tag === "button" && /map\.removeUnderlay/.test(j.attrs.onClick ?? ""));
  assert.equal(remove.length, 1);
  assert.match(remove[0]!.attrs.onClick!, /underlayId: u\.id/, "Remove does not act on the chosen underlay");
});
