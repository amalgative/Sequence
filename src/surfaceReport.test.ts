import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error — untyped tool module, imported so the REAL rule is tested
import { newestReleaseTag, surfaceDiff, surfaceRemovalRefusal, surfaceReport, unreleasedRemovedNotes } from "../tools/surfaceReport.mjs";

/**
 * `tools/surfaceReport.mjs` — what `release.mjs` step 6 prints, and its one refusal.
 * ⚠ Owner, 2026-09-21: every release is a `patch`. An ADDITION is reported and never refuses; a
 * REMOVAL refuses until `## Unreleased` ▸ `### Removed` says something.
 */
const BASE = {
  actions: ["app.info", "collab.connect"],
  panels: ["grid", "gantt"],
  settings: ["grid.rowHeight"],
  formats: { wire: 3 },
};
const LOG = "# Changelog\n\n## Unreleased\n\n### Added\n\n- A thing.\n\n### Removed\n\n---\n\n## 0.6.0 B — 2026-09-16\n\n### Removed\n\n- An old thing.\n";

test("⛔⛔⛔ an ADDITION is reported in full and does NOT refuse", () => {
  const now = { ...BASE, actions: [...BASE.actions, "sheet.export", "sheet.import"], settings: [...BASE.settings, "grid.zebra"] };
  const d = surfaceDiff(BASE, now);
  assert.ok(d.sections.length > 0, "an addition produced no diff at all");
  assert.equal(d.removals, 0);
  assert.equal(surfaceRemovalRefusal(d, LOG), "", "an ADDITION refused — the gate the owner retired");
  const r = surfaceReport(d, "v0.6.0-beta");
  assert.match(r, /Public surface changed since v0\.6\.0-beta/);
  assert.match(r, /\+ actions \(2\): sheet\.export, sheet\.import/);
  assert.match(r, /\+ settings \(1\): grid\.zebra/);
  assert.doesNotMatch(r, /REMOVED/);
});

test("⛔⛔ every id is listed — the old summary cut at six", () => {
  const many = Array.from({ length: 12 }, (_, i) => `x.a${String(i).padStart(2, "0")}`);
  const r = surfaceReport(surfaceDiff(BASE, { ...BASE, actions: [...BASE.actions, ...many] }), "v0.6.0-beta");
  for (const id of many) assert.ok(r.includes(id), `${id} missing from the report`);
});

test("⛔⛔⛔ a REMOVAL refuses until ### Removed says something, and is printed FIRST", () => {
  const d = surfaceDiff(BASE, { ...BASE, actions: ["app.info"] });
  assert.equal(d.removals, 1);
  assert.match(surfaceRemovalRefusal(d, LOG), /LOST 1 entry/);
  assert.match(surfaceReport(d, "v0.6.0-beta").split("\n")[1], /− REMOVED actions \(1\): collab\.connect/);
  // ⚠ a note under an OLDER release's ### Removed must not satisfy this one
  const written = LOG.replace("### Removed\n\n---", "### Removed\n\n- Connect moved to the File menu.\n\n---");
  assert.equal(unreleasedRemovedNotes(written), "- Connect moved to the File menu.");
  assert.equal(surfaceRemovalRefusal(d, written), "");
  assert.equal(unreleasedRemovedNotes("## Unreleased\n\n### Removed\n\n### Fixed\n\n- A fix.\n"), "", "a note under ### Fixed is not a removal note");
});

test("⛔ a changed VALUE is reported — the wire version", () => {
  const r = surfaceReport(surfaceDiff(BASE, { ...BASE, formats: { wire: 4 } }), "v0.6.0-beta");
  assert.match(r, /~ formats\.wire: 3 → 4/);
  assert.equal(surfaceReport(surfaceDiff(BASE, structuredClone(BASE)), "v0.6.0-beta"), "  Public surface unchanged since v0.6.0-beta.");
});

test("⛔⛔ the baseline tag is the newest by NUMBER — 0.6.10 after 0.6.9", () => {
  assert.equal(newestReleaseTag(["v0.6.9-beta", "v0.6.10-beta", "v0.5.4-beta"]), "v0.6.10-beta");
  assert.equal(newestReleaseTag(["v0.5.0-beta.2", "v0.5.4-beta", "v0.6.0-beta"]), "v0.6.0-beta");
  assert.equal(newestReleaseTag([]), undefined);
});
