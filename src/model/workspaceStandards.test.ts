import { test } from "node:test";
import assert from "node:assert/strict";
import { ColumnSetSchema } from "./columnSet";
import { NamedStyleSchema } from "./namedStyle";
import {
  AMSTD_FORMAT,
  AMSTD_VERSION,
  parseWorkspaceStandards,
  serializeWorkspaceStandards,
} from "./workspaceStandards";

test("WorkspaceStandardsBundle serializes, parses, and validates cleanly", () => {
  const json = serializeWorkspaceStandards({
    name: "Commercial GC Standards",
    exportedAt: 1_730_000_000_000,
    columnSets: [
      ColumnSetSchema.parse({
        id: "cst_1",
        name: "Field Packages",
        description: "Subcontractor tracking columns",
        columns: [{ name: "Trade", type: "text", width: 140 }],
      }),
    ],
    namedStyles: [
      NamedStyleSchema.parse({
        id: "rule_style_1",
        name: "Hot Path",
        description: "Critical work emphasis",
        category: "Status",
        format: { barFill: "#dc2626", bold: true },
      }),
    ],
    profiles: [{ id: "prof_1", name: "Estimator", settings: { "theme.preset": "light" } }],
    outputTemplates: [{ id: "tpl_custom", name: "Client 11x17", pageSizeId: "tabloid-landscape" }],
  });

  const parsed = parseWorkspaceStandards(json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.bundle.format, AMSTD_FORMAT);
  assert.equal(parsed.bundle.version, AMSTD_VERSION);
  assert.equal(parsed.bundle.name, "Commercial GC Standards");
  assert.equal(parsed.bundle.columnSets.length, 1);
  assert.equal(parsed.bundle.namedStyles.length, 1);
  assert.equal(parsed.bundle.profiles.length, 1);
  assert.equal(parsed.bundle.outputTemplates.length, 1);

  const malformed = parseWorkspaceStandards("{bad");
  assert.equal(malformed.ok, false);

  const wrongFormat = parseWorkspaceStandards(JSON.stringify({ format: "other", version: 1 }));
  assert.equal(wrongFormat.ok, false);
});
