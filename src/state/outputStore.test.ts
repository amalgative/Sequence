import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeShipped, parseTemplates } from "./outputStore";
import { createTemplate, shippedTemplates } from "../output/template";

test("nothing saved yet means the shipped families, not an empty list", () => {
  // ⚠ An empty template list leaves the preview with nothing to draw and no way
  // back — there is no "new template" path that does not start from one.
  assert.deepEqual(mergeShipped(parseTemplates(null)), shippedTemplates());
  assert.deepEqual(mergeShipped(parseTemplates("")), shippedTemplates());
});

test("a saved template survives the round trip", () => {
  const mine = createTemplate("House style");
  const back = parseTemplates(JSON.stringify([mine]));
  assert.equal(back.length, 1);
  assert.equal(back[0].name, "House style");
  assert.equal(back[0].id, mine.id);
});

test("⚠ a shipped family missing from the saved set is ADDED BACK", () => {
  // So a family added in a later build reaches someone who already has saved
  // templates. Without this they would be frozen on whatever shipped the day
  // they first edited anything.
  const mine = createTemplate("House style");
  const merged = mergeShipped([mine]);

  assert.equal(merged[0].id, mine.id, "the user's own come first");
  for (const shipped of shippedTemplates()) {
    assert.ok(merged.some((t) => t.id === shipped.id), `${shipped.name} was not restored`);
  }
});

test("⚠ an EDITED shipped template is never overwritten by its default", () => {
  // The other half of the merge rule, and the one that would quietly undo
  // someone's branding. Same id, different content — the saved one must win.
  const shipped = shippedTemplates()[0];
  const edited = { ...shipped, name: "Acme report" };
  const merged = mergeShipped([edited]);

  const found = merged.filter((t) => t.id === shipped.id);
  assert.equal(found.length, 1, "the shipped default was added alongside, duplicating the id");
  assert.equal(found[0].name, "Acme report", "the shipped default overwrote the user's edit");
});

test("one unreadable entry does not cost the user the others", () => {
  // A template is DATA (invariant 5) — hand-edited, or written by an older
  // build. Losing every template because one entry is bad would be a far worse
  // failure than skipping the one.
  const good = createTemplate("Keep me");
  const json = JSON.stringify([{ id: "nope", garbage: true }, good]);
  const back = parseTemplates(json);
  assert.equal(back.length, 1);
  assert.equal(back[0].name, "Keep me");
});

test("junk parses to nothing rather than throwing on startup", () => {
  // ⚠ This runs during app start. A throw here is a blank window.
  assert.deepEqual(parseTemplates("not json"), []);
  assert.deepEqual(parseTemplates("{}"), [], "an object is not a template list");
  assert.deepEqual(parseTemplates("[]"), []);
  assert.deepEqual(mergeShipped(parseTemplates("not json")), shippedTemplates());
});

test("⚠ a template saved BEFORE today's fields existed still loads", () => {
  // Templates persist at workspace level, so every field added to the schema is
  // a migration against data already on disk. §12.7 gained `heightBy`,
  // `heightMin` and `cap` on 2026-07-28; a saved template written the day
  // before names none of them, and `safeParse` DROPS an entry it cannot parse —
  // so a missing default here does not degrade one field, it loses the whole
  // template and the user's branding with it.
  const old = {
    id: "tpl_old0000000000000000",
    name: "Saved last week",
    family: "custom",
    page: { sizeId: "a3", orientation: "landscape" },
    bar: { shape: "rectangle", height: 0.5, dash: [4, 2] },
    type: {},
    palette: {},
    timescale: {},
  };
  const loaded = parseTemplates(JSON.stringify([old]));
  assert.equal(loaded.length, 1, "the template survived");
  assert.equal(loaded[0].name, "Saved last week");
  assert.equal(loaded[0].bar.height, 0.5, "and kept what it did say");
  // The new fields arrive at their defaults rather than undefined.
  assert.equal(loaded[0].bar.heightBy, null, "no column binding");
  assert.equal(loaded[0].bar.heightMin, 0.2);
  assert.equal(loaded[0].bar.cap, "butt");
});

/* --- the WRITERS, which nothing exercised until sweep fourteen -------------- */

/**
 * ⚠⚠ **SIX MUTANTS SURVIVED IN THIS STORE AND EVERY TEST ABOVE PASSES.** The
 * tests above cover `parseTemplates` and `mergeShipped` — the PURE helpers — and
 * nothing touched `duplicate`, `update`, `remove`, `setPage` or
 * `activeTemplate`. That is the shape of the whole `state/` sweep: **the parsing
 * is tested and the writers are not**, so "did this write touch the row it was
 * given" was unasserted across the directory.
 */
import { useOutputStore, activeTemplate } from "./outputStore";

/** Two shipped templates plus one of the user's, so a wrong row is reachable. */
function threeTemplates() {
  const shipped = shippedTemplates();
  const mine = createTemplate("House style");
  useOutputStore.setState({
    templates: [...shipped, mine],
    activeId: shipped[0].id,
    defaultId: null,
    page: 0,
    previewOpen: false,
  });
  return { shipped, mine };
}

test("⛔⛔ UPDATE patches the named template and leaves the others alone", () => {
  const { shipped, mine } = threeTemplates();
  useOutputStore.getState().update(mine.id, { name: "Acme report" });
  const now = useOutputStore.getState().templates;
  assert.equal(now.find((t) => t.id === mine.id)?.name, "Acme report", "the patch did not land");
  assert.equal(now.find((t) => t.id === shipped[0].id)?.name, shipped[0].name, "a shipped family was rewritten");
});

test("⛔⛔ DUPLICATE copies the template it was given, not a different one", () => {
  /**
   * ⚠⚠ **THE FIRST DRAFT OF THIS TEST DID NOT KILL THE MUTANT**, and the reason
   * is worth keeping: it asserted `family` and `page.sizeId`, and the two
   * shipped templates the fixture holds happen to share neither with each other
   * NOR differ from `createTemplate`'s defaults in every field — so `find(t =>
   * t.id !== id)` picking the wrong source still produced a plausible copy.
   * **A property both candidates share cannot tell them apart.**
   *
   * ⚠ So the source is made UNMISTAKEABLE first: a page size no other template
   * in the fixture uses.
   */
  const { shipped, mine } = threeTemplates();
  useOutputStore.getState().update(mine.id, { page: { ...mine.page, sizeId: "a0" } });
  assert.ok(
    !shipped.some((t) => t.page.sizeId === "a0"),
    "a shipped template already uses the marker page size, so this test cannot fail",
  );

  const copyId = useOutputStore.getState().duplicate(mine.id, "Copy of house style");
  const copy = useOutputStore.getState().templates.find((t) => t.id === copyId);
  assert.ok(copy, "the copy is not in the list");
  assert.equal(copy.page.sizeId, "a0", "the copy took its page setup from a different template");
  assert.notEqual(copy.id, mine.id, "duplicate returned the original");
});

test("⛔⛔ removing a template only moves `activeId` when it was the ACTIVE one", () => {
  // `activeId === id ? templates[0].id : activeId` inverted resets the selection
  // every time somebody deletes a template they were NOT looking at — the
  // preview jumps away from what is on screen for no reason a person can see.
  const { shipped, mine } = threeTemplates();
  useOutputStore.setState({ activeId: mine.id });
  useOutputStore.getState().remove(shipped[1].id);
  assert.equal(useOutputStore.getState().activeId, mine.id, "deleting another template moved the selection");
});

test("⛔ the page number never goes negative", () => {
  // `Math.max(0, page)` → `Math.min(0, page)` pins every page to 0 or below, so
  // paging forward in the preview does nothing and paging back goes negative.
  threeTemplates();
  useOutputStore.getState().setPage(3);
  assert.equal(useOutputStore.getState().page, 3);
  useOutputStore.getState().setPage(-2);
  assert.equal(useOutputStore.getState().page, 0, "the page went negative");
});

test("⛔⛔ `activeTemplate()` returns the ACTIVE one, not merely some template", () => {
  const { mine } = threeTemplates();
  useOutputStore.setState({ activeId: mine.id });
  assert.equal(activeTemplate().id, mine.id, "the preview would be drawing a different template");
});

test("⛔ removing a template only clears the default when it WAS the default", () => {
  /**
   * ⚠⚠ **A line added earlier the same day, and the sweep caught it.** `remove`
   * clears `defaultId` when the removed template WAS the default, and then
   * writes that through. Inverting the guard writes `null` to disk whenever the
   * default is still set — **so deleting any other template would wipe a
   * perfectly good workspace default at the next launch.**
   */
  const { shipped, mine } = threeTemplates();
  useOutputStore.setState({ defaultId: mine.id });
  useOutputStore.getState().remove(shipped[1].id);
  assert.equal(useOutputStore.getState().defaultId, mine.id, "an unrelated delete cleared the default");
  // And the control: removing the default itself does clear it.
  useOutputStore.getState().remove(mine.id);
  assert.equal(useOutputStore.getState().defaultId, null);
});
