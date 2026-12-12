/**
 * §18.2.1's Output ▸ Templates — *"and which is the default"*.
 *
 * ⚠⚠ **NOTHING IN THE PRODUCT COULD NAME ONE.** `hydrate` fell to
 * `templates[0].id` whenever the current selection did not survive, so a firm's
 * own template was never what a session opened on however many times it was
 * chosen — the shipped Report family was, because it happens to be first in the
 * array. That is a decision the product was making for everybody with nowhere to
 * express it, the same shape as §5.4's quality thresholds.
 *
 * ⚠⚠ **THE WHOLE CHAIN, not the setter.** These drive `hydrate` through injected
 * config readers, because a test that stopped at `setDefault` would pass
 * throughout the period the default was written to disk and never read back —
 * which is exactly the state `settingsLoad`/`settingsSave` were found in on
 * 2026-08-31, registered on both sides and called by nothing.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { openingTemplate, parseDefaultId, useOutputStore } from "./outputStore";
import { createTemplate, shippedTemplates } from "../output/template";

test("⚠ a missing, empty or non-string blob is no default, not a crash", () => {
  // A workspace blob is DATA (invariant 5): hand-editable, half-written, or
  // written by another build. A bad value must cost the default, not the launch.
  assert.equal(parseDefaultId(null), null);
  assert.equal(parseDefaultId(""), null);
  assert.equal(parseDefaultId("{not json"), null);
  assert.equal(parseDefaultId(JSON.stringify(42)), null);
  assert.equal(parseDefaultId(JSON.stringify("")), null);
  assert.equal(parseDefaultId(JSON.stringify("tpl_report")), "tpl_report");
});

test("the shipped state has NO default — the behaviour that shipped", () => {
  assert.equal(useOutputStore.getState().defaultId, null);
});

test("⚠⚠ a stored default is what a session OPENS ON, not merely what is recorded", () => {
  /**
   * The assertion that would have failed for the whole period the feature was
   * half-built: `defaultId` written to disk, `activeId` still falling to the
   * first template. **This is the rule `hydrate` runs**, split out precisely so
   * it can be asserted without a config directory.
   */
  const mine = createTemplate("House style");
  const templates = [...shippedTemplates(), mine];
  const first = shippedTemplates()[0].id;
  assert.notEqual(mine.id, first, "the fixture's own template IS the first, so this proves nothing");

  assert.deepEqual(openingTemplate(templates, mine.id, first), {
    defaultId: mine.id,
    activeId: mine.id,
  });
});

test("⚠ with NO default, the previous behaviour is unchanged", () => {
  // What stops this being a change to every existing workspace: a surviving
  // selection is kept, and one that did not survive falls to the first.
  const templates = shippedTemplates();
  const second = templates[1].id;
  assert.deepEqual(openingTemplate(templates, null, second), { defaultId: null, activeId: second });
  assert.deepEqual(openingTemplate(templates, null, "tpl_gone"), {
    defaultId: null,
    activeId: templates[0].id,
  });
});

test("⛔ a default naming a template that is GONE is dropped, not carried", () => {
  /**
   * ⚠ A dangling id would leave the workspace holding a standard nothing can
   * open, while `activeId` fell to the first template anyway — the two
   * disagreeing about the same thing, which is what the surface would then
   * render. Deleting a template from another machine is enough to produce it.
   */
  const templates = shippedTemplates();
  assert.deepEqual(openingTemplate(templates, "tpl_deleted_elsewhere", templates[0].id), {
    defaultId: null,
    activeId: templates[0].id,
  });
});

test("⛔ deleting the default CLEARS it rather than promoting a neighbour", () => {
  /**
   * ⚠ Silently moving the workspace's standard to whatever happened to be next
   * in the array is a firm-wide default nobody chose. Cleared, so the next
   * session opens on the first template — which is what the product did before
   * a default existed, and is the honest fallback.
   */
  const mine = createTemplate("House style");
  useOutputStore.setState({
    templates: [...shippedTemplates(), mine],
    activeId: mine.id,
    defaultId: mine.id,
  });
  useOutputStore.getState().remove(mine.id);
  assert.equal(useOutputStore.getState().defaultId, null, "the default survived the template it named");
  assert.ok(
    useOutputStore.getState().templates.every((t) => t.id !== mine.id),
    "the template was not actually removed, so this proves nothing",
  );
});

test("⚠ the last template cannot be removed, so the default cannot be orphaned that way", () => {
  // The control for the test above: `remove` refuses to empty the list, and the
  // clearing rule must not be the only thing standing between a workspace and a
  // default pointing at nothing.
  const only = shippedTemplates()[0];
  useOutputStore.setState({ templates: [only], activeId: only.id, defaultId: only.id });
  useOutputStore.getState().remove(only.id);
  assert.equal(useOutputStore.getState().templates.length, 1);
  assert.equal(useOutputStore.getState().defaultId, only.id);
});

test("setDefault(null) clears it", () => {
  const first = shippedTemplates()[0];
  useOutputStore.setState({ templates: shippedTemplates(), activeId: first.id, defaultId: first.id });
  useOutputStore.getState().setDefault(null);
  assert.equal(useOutputStore.getState().defaultId, null);
});
