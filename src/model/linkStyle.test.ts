import { test } from "node:test";
import assert from "node:assert/strict";
import { HIDDEN_END_DASH, lagLabel, linkIsDashed, linkState, linkStyle } from "./linkStyle";

/**
 * §6.2's relationship-line styling. Pure, so it is tested here rather than through
 * a canvas — and it is a shared module precisely so the Gantt and the plotter
 * cannot answer these questions differently.
 */

test("a driving link between two critical rows is critical", () => {
  assert.equal(
    linkState({ driving: true, predecessorCritical: true, successorCritical: true }),
    "critical",
  );
});

/**
 * ⚠ The one that matters most. A non-driving link arriving at a critical task is
 * NOT on the critical path — drawing it as though it were would invent a chain the
 * engine never computed and no float figure supports. It is the most misleading
 * thing either renderer could do.
 */
test("⚠ a NON-driving link into a critical row is not critical", () => {
  assert.equal(
    linkState({ driving: false, predecessorCritical: true, successorCritical: true }),
    "other",
  );
});

test("a driving link is only critical when BOTH ends are", () => {
  assert.equal(
    linkState({ driving: true, predecessorCritical: false, successorCritical: true }),
    "driving",
  );
  assert.equal(
    linkState({ driving: true, predecessorCritical: true, successorCritical: false }),
    "driving",
  );
});

/**
 * ⚠ §6.2: "the RELATIVE order — critical heavier than driving heavier than
 * non-driving — is fixed". Only a renderer's base weight varies, so this ordering
 * is the contract, and a later tweak to any one number must not break it.
 */
test("⚠ the emphasis order is critical > driving > non-driving, on both axes", () => {
  const c = linkStyle("critical");
  const d = linkStyle("driving");
  const o = linkStyle("other");
  assert.ok(c.weight > d.weight, "critical is not heavier than driving");
  assert.ok(d.weight > o.weight, "driving is not heavier than non-driving");
  assert.ok(c.opacity > d.opacity, "critical is not more prominent than driving");
  assert.ok(d.opacity > o.opacity, "driving is not more prominent than non-driving");
});

test("only the critical state asks for the critical ink", () => {
  assert.equal(linkStyle("critical").role, "critical");
  assert.notEqual(linkStyle("driving").role, "critical");
  assert.notEqual(linkStyle("other").role, "critical");
});

/**
 * ⚠ The module returns a ROLE and a MULTIPLIER, never a colour or a pixel width —
 * the screen reads CSS variables, the page reads §12.7's palette, and a pixel
 * width is meaningless on paper. A regression here would be someone "helpfully"
 * returning a hex colour, which is how the two renderers would re-converge on one
 * palette and §12.5 would quietly evaporate.
 */
test("⚠ no style carries a colour or an absolute width", () => {
  for (const state of ["critical", "driving", "other"] as const) {
    const s = linkStyle(state);
    assert.deepEqual(Object.keys(s).sort(), ["opacity", "role", "weight"]);
    assert.equal(typeof s.weight, "number");
    assert.ok(!JSON.stringify(s).includes("#"), "a colour leaked into the shared decision");
  }
});

test("dash means a hidden end, and nothing else has a say", () => {
  assert.equal(linkIsDashed(true), true);
  assert.equal(linkIsDashed(false), false);
  assert.deepEqual([...HIDDEN_END_DASH], [3, 3]);
});

test("lag is labelled when non-zero, signed, and silent at zero", () => {
  assert.equal(lagLabel(0), null, "a +0d on every line is noise");
  assert.equal(lagLabel(2), "+2d");
  assert.equal(lagLabel(-3), "-3d", "a lead must read as a lead — §5.4 counts those");
});
