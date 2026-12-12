import { test } from "node:test";
import assert from "node:assert/strict";
import { fontsList } from "./commands";

/**
 * The web preview's font scan (Local Font Access) must drop the OS's own `.`-families,
 * as the desktop scan does in `src-tauri/src/commands/fonts.rs`. Owner report, 2026-09-30.
 */
test("the web font scan does not offer the OS's own dot-families", async () => {
  const face = (family: string) => ({ family, style: "Regular", postscriptName: family.replace(/\W/g, ""), blob: async () => new Blob() });
  const g = globalThis as { queryLocalFonts?: unknown };
  const had = g.queryLocalFonts;
  g.queryLocalFonts = async () => [face(".SF NS"), face("Helvetica"), face(".New York"), face("Arial")];
  try {
    const families = (await fontsList()).families.map((f) => f.family);
    assert.ok(families.length > 0, "the scan listed something");
    assert.deepEqual(families.sort(), ["Arial", "Helvetica"]);
  } finally {
    g.queryLocalFonts = had;
  }
});
