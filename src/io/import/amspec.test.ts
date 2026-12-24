import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractSubmittalRequirements,
  parseAmspecOrManifestJson,
  parseSpecDocument,
  parseSpecManifest,
  specItemsToMaterialEntries,
  specManifestToMaterialEntries,
  type SpecDocument,
} from "./amspec";

const SAMPLE_DOC: SpecDocument = {
  format: "amalgative-spec",
  schemaVersion: 1,
  classification: "csi-masterformat",
  project: { name: "Canal Branch Library", number: "26-041", issueLabel: "CD 100%" },
  items: [
    {
      id: "si_1",
      code: "09 64 00",
      division: "09",
      title: "Wood Flooring",
      keynote: "WF-1",
      status: "active",
      mode: "threePart",
      metadata: {
        manufacturer: "Desert Millwork",
        product: "Quarter-Sawn White Oak",
        finish: "Matte Clear Oil",
        unitBasis: "sf",
        submittals: ["Product data sheet", "12x12 physical sample", "  "],
      },
      parts: { general: "G", products: "P", execution: "E" },
    },
    {
      id: "si_2",
      code: "05 70 00",
      division: "05",
      title: "Perforated Metal Screen",
      keynote: "PM-1",
      status: "active",
      mode: "outline",
      metadata: {
        manufacturer: "Sonoran Metal",
        finish: "Anodized Bronze",
        submittals: ["Shop drawings"],
      },
    },
    {
      id: "si_3",
      code: "01 10 00",
      division: "01",
      title: "Summary of Work",
      keynote: "",
      status: "active",
      mode: "outline",
      metadata: {},
    },
    {
      id: "si_4",
      code: "09 91 00",
      division: "09",
      title: "Old Paint Spec",
      keynote: "PT-0",
      status: "superseded",
      mode: "outline",
      metadata: { submittals: ["Drawdown sample"] },
    },
  ],
};

const SAMPLE_MANIFEST = {
  format: "amalgative-spec-manifest",
  schemaVersion: 1,
  project: { name: "Canal Branch Library", number: "26-041" },
  assigned: [
    {
      specItemId: "si_1",
      code: "09 64 00",
      title: "Wood Flooring",
      typeIds: ["t_wf1"],
      materials: ["White Oak Plank"],
      elementCount: 14,
    },
  ],
  unassignedTypes: [],
  unassignedMaterials: [],
  orphanedRefs: [],
  unusedSpecIds: ["si_3"],
};

describe(".amspec and SpecManifest import", () => {
  it("parses valid .amspec v1 and rejects wrong format/version", () => {
    const ok = parseSpecDocument(JSON.stringify(SAMPLE_DOC));
    assert.equal(ok.error, null);
    assert.equal(ok.doc?.project.name, "Canal Branch Library");

    const badFormat = parseSpecDocument(JSON.stringify({ ...SAMPLE_DOC, format: "other" }));
    assert.equal(badFormat.doc, null);
    assert.match(badFormat.error ?? "", /Invalid \.amspec/);

    const badVersion = parseSpecDocument(JSON.stringify({ ...SAMPLE_DOC, schemaVersion: 2 }));
    assert.equal(badVersion.doc, null);
    assert.match(badVersion.error ?? "", /Invalid \.amspec/);
  });

  it("parses valid SpecManifest v1 and auto-detects both payloads", () => {
    const m = parseSpecManifest(JSON.stringify(SAMPLE_MANIFEST));
    assert.equal(m.error, null);
    assert.equal(m.manifest?.assigned.length, 1);

    const a = parseAmspecOrManifestJson(JSON.stringify(SAMPLE_DOC));
    assert.equal(a.kind, "spec");
    const b = parseAmspecOrManifestJson(JSON.stringify(SAMPLE_MANIFEST));
    assert.equal(b.kind, "manifest");
    const c = parseAmspecOrManifestJson(JSON.stringify({ format: "nope" }));
    assert.equal(c.kind, "error");
  });

  it("extracts submittal requirements only from active items and trims blanks", () => {
    const reqs = extractSubmittalRequirements(SAMPLE_DOC);
    assert.deepEqual(reqs, [
      { specItemId: "si_1", code: "09 64 00", title: "Wood Flooring", requirement: "Product data sheet" },
      { specItemId: "si_1", code: "09 64 00", title: "Wood Flooring", requirement: "12x12 physical sample" },
      { specItemId: "si_2", code: "05 70 00", title: "Perforated Metal Screen", requirement: "Shop drawings" },
    ]);
  });

  it("maps active finish/metadata spec items into MaterialLibraryEntry records", () => {
    const mats = specItemsToMaterialEntries(SAMPLE_DOC);
    assert.equal(mats.length, 2);
    assert.equal(mats[0]!.specKey, "09 64 00");
    assert.equal(mats[0]!.name, "Quarter-Sawn White Oak");
    assert.equal(mats[0]!.manufacturer, "Desert Millwork");
    assert.equal(mats[0]!.category, "Div 09");
    assert.equal(mats[0]!.unit, "sf");
    assert.match(mats[0]!.spec, /Matte Clear Oil/);
    assert.equal(mats[1]!.specKey, "05 70 00");
    assert.equal(mats[1]!.manufacturer, "Sonoran Metal");
    assert.ok(mats[0]!.id.startsWith("mat_"));

    const mMats = specManifestToMaterialEntries(SAMPLE_MANIFEST as Parameters<typeof specManifestToMaterialEntries>[0]);
    assert.equal(mMats.length, 1);
    assert.equal(mMats[0]!.name, "White Oak Plank");
    assert.equal(mMats[0]!.specKey, "09 64 00");
  });
});
