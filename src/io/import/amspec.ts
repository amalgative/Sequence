/**
 * Pure-TS parser and mapper for Amalgative Draft / Record `.amspec` & `SpecManifest`
 * wire contracts (`Amalgative Record/src/ipc/amspec.ts`).
 *
 * Imports ONLY `zod` and `../../model/materialLibrary` / `../../model/ids`.
 */

import { z } from "zod";
import { newId } from "../../model/ids";
import type { MaterialLibraryEntry } from "../../model/materialLibrary";

export const AMSPEC_FORMAT = "amalgative-spec" as const;
export const AMSPEC_MANIFEST_FORMAT = "amalgative-spec-manifest" as const;
export const AMSPEC_SCHEMA_VERSION = 1 as const;

export const SPEC_CLASSIFICATIONS = [
  "csi-masterformat",
  "uniformat",
  "caws",
  "outline",
] as const;
export type SpecClassification = (typeof SPEC_CLASSIFICATIONS)[number];

export const SPEC_ITEM_STATUSES = ["active", "excluded", "superseded"] as const;
export type SpecItemStatus = (typeof SPEC_ITEM_STATUSES)[number];

export const SPEC_AUTHORING_MODES = ["outline", "threePart"] as const;
export type SpecAuthoringMode = (typeof SPEC_AUTHORING_MODES)[number];

export interface SpecMetadata {
  readonly manufacturer?: string;
  readonly product?: string;
  readonly fireRating?: string;
  readonly finish?: string;
  readonly unitBasis?: string;
  readonly submittals?: readonly string[];
}

export interface SpecThreePart {
  readonly general: string;
  readonly products: string;
  readonly execution: string;
}

export interface SpecItem {
  readonly id: string;
  readonly code: string;
  readonly division: string;
  readonly title: string;
  readonly keynote: string;
  readonly status: SpecItemStatus;
  readonly mode: SpecAuthoringMode;
  readonly metadata: SpecMetadata;
  readonly outlineNotes?: string;
  readonly parts?: SpecThreePart;
}

export interface SpecProjectHeader {
  readonly name: string;
  readonly number: string;
  readonly issueLabel?: string;
}

export interface SpecDocument {
  readonly format: typeof AMSPEC_FORMAT;
  readonly schemaVersion: typeof AMSPEC_SCHEMA_VERSION;
  readonly classification: SpecClassification;
  readonly project: SpecProjectHeader;
  readonly items: readonly SpecItem[];
}

export interface SpecManifestAssigned {
  readonly specItemId: string;
  readonly code: string;
  readonly title: string;
  readonly typeIds: readonly string[];
  readonly materials: readonly string[];
  readonly elementCount: number;
}

export interface SpecManifestUnassignedType {
  readonly typeId: string;
  readonly name: string;
  readonly category: string;
  readonly elementCount: number;
}

export interface SpecManifestUnassignedMaterial {
  readonly material: string;
  readonly typeIds: readonly string[];
}

export interface SpecManifestOrphan {
  readonly specItemId: string;
  readonly targetKind: "type" | "layer";
  readonly typeId: string;
  readonly label: string;
}

export interface SpecManifest {
  readonly format: typeof AMSPEC_MANIFEST_FORMAT;
  readonly schemaVersion: typeof AMSPEC_SCHEMA_VERSION;
  readonly project: {
    readonly name: string;
    readonly number: string;
  };
  readonly assigned: readonly SpecManifestAssigned[];
  readonly unassignedTypes: readonly SpecManifestUnassignedType[];
  readonly unassignedMaterials: readonly SpecManifestUnassignedMaterial[];
  readonly orphanedRefs: readonly SpecManifestOrphan[];
  readonly unusedSpecIds: readonly string[];
}

export const SpecMetadataSchema = z.strictObject({
  manufacturer: z.string().optional(),
  product: z.string().optional(),
  fireRating: z.string().optional(),
  finish: z.string().optional(),
  unitBasis: z.string().optional(),
  submittals: z.array(z.string()).optional(),
});

export const SpecThreePartSchema = z.strictObject({
  general: z.string(),
  products: z.string(),
  execution: z.string(),
});

export const SpecItemSchema = z.strictObject({
  id: z.string().min(1),
  code: z.string().min(1),
  division: z.string().min(1),
  title: z.string().min(1),
  keynote: z.string(),
  status: z.enum(SPEC_ITEM_STATUSES),
  mode: z.enum(SPEC_AUTHORING_MODES),
  metadata: SpecMetadataSchema,
  outlineNotes: z.string().optional(),
  parts: SpecThreePartSchema.optional(),
});

export const SpecProjectHeaderSchema = z.strictObject({
  name: z.string(),
  number: z.string(),
  issueLabel: z.string().optional(),
});

export const SpecDocumentSchema = z.strictObject({
  format: z.literal(AMSPEC_FORMAT),
  schemaVersion: z.literal(AMSPEC_SCHEMA_VERSION),
  classification: z.enum(SPEC_CLASSIFICATIONS),
  project: SpecProjectHeaderSchema,
  items: z.array(SpecItemSchema),
});

export const SpecManifestAssignedSchema = z.strictObject({
  specItemId: z.string().min(1),
  code: z.string(),
  title: z.string(),
  typeIds: z.array(z.string()),
  materials: z.array(z.string()),
  elementCount: z.number().int().nonnegative(),
});

export const SpecManifestUnassignedTypeSchema = z.strictObject({
  typeId: z.string().min(1),
  name: z.string(),
  category: z.string(),
  elementCount: z.number().int().nonnegative(),
});

export const SpecManifestUnassignedMaterialSchema = z.strictObject({
  material: z.string().min(1),
  typeIds: z.array(z.string()),
});

export const SpecManifestOrphanSchema = z.strictObject({
  specItemId: z.string().min(1),
  targetKind: z.enum(["type", "layer"]),
  typeId: z.string().min(1),
  label: z.string(),
});

export const SpecManifestSchema = z.strictObject({
  format: z.literal(AMSPEC_MANIFEST_FORMAT),
  schemaVersion: z.literal(AMSPEC_SCHEMA_VERSION),
  project: z.strictObject({
    name: z.string(),
    number: z.string(),
  }),
  assigned: z.array(SpecManifestAssignedSchema),
  unassignedTypes: z.array(SpecManifestUnassignedTypeSchema),
  unassignedMaterials: z.array(SpecManifestUnassignedMaterialSchema),
  orphanedRefs: z.array(SpecManifestOrphanSchema),
  unusedSpecIds: z.array(z.string()),
});

/** Parse and validate an `.amspec` JSON string received from Draft or Record. */
export function parseSpecDocument(
  raw: string,
): { doc: SpecDocument | null; error: string | null } {
  try {
    const parsed = JSON.parse(raw);
    const res = SpecDocumentSchema.safeParse(parsed);
    if (!res.success) {
      return {
        doc: null,
        error: `Invalid .amspec document: ${res.error.issues[0]?.message ?? "schema mismatch"}`,
      };
    }
    return { doc: res.data as SpecDocument, error: null };
  } catch (err) {
    return {
      doc: null,
      error: `Invalid .amspec JSON: ${(err as Error).message}`,
    };
  }
}

/** Parse and validate a `SpecManifest` JSON payload exported from Draft or Record. */
export function parseSpecManifest(
  raw: string,
): { manifest: SpecManifest | null; error: string | null } {
  try {
    const parsed = JSON.parse(raw);
    const res = SpecManifestSchema.safeParse(parsed);
    if (!res.success) {
      return {
        manifest: null,
        error: `Invalid SpecManifest payload: ${res.error.issues[0]?.message ?? "schema mismatch"}`,
      };
    }
    return { manifest: res.data as SpecManifest, error: null };
  } catch (err) {
    return {
      manifest: null,
      error: `Invalid SpecManifest JSON: ${(err as Error).message}`,
    };
  }
}

export type ParsedAmspecOrManifest =
  | { readonly kind: "spec"; readonly doc: SpecDocument }
  | { readonly kind: "manifest"; readonly manifest: SpecManifest }
  | { readonly kind: "error"; readonly error: string };

/** Auto-detect and parse either an `.amspec` document or a `SpecManifest` payload. */
export function parseAmspecOrManifestJson(raw: string): ParsedAmspecOrManifest {
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch (err) {
    return { kind: "error", error: `Invalid JSON: ${(err as Error).message}` };
  }
  if (!obj || typeof obj !== "object") {
    return { kind: "error", error: "Expected an .amspec or SpecManifest JSON object." };
  }
  const format = (obj as Record<string, unknown>).format;
  if (format === AMSPEC_FORMAT) {
    const res = parseSpecDocument(raw);
    return res.doc ? { kind: "spec", doc: res.doc } : { kind: "error", error: res.error ?? "Invalid .amspec document." };
  }
  if (format === AMSPEC_MANIFEST_FORMAT) {
    const res = parseSpecManifest(raw);
    return res.manifest
      ? { kind: "manifest", manifest: res.manifest }
      : { kind: "error", error: res.error ?? "Invalid SpecManifest payload." };
  }
  return {
    kind: "error",
    error: `Unsupported specification format: ${String(format ?? "missing")}.`,
  };
}

export interface ExtractedSubmittalRequirement {
  readonly specItemId: string;
  readonly code: string;
  readonly title: string;
  readonly requirement: string;
}

/** Extract structured submittal requirements from active spec items. */
export function extractSubmittalRequirements(doc: SpecDocument): ExtractedSubmittalRequirement[] {
  const out: ExtractedSubmittalRequirement[] = [];
  for (const item of doc.items) {
    if (item.status !== "active") continue;
    const submittals = item.metadata.submittals ?? [];
    for (const rawReq of submittals) {
      const requirement = rawReq.trim();
      if (!requirement) continue;
      out.push({
        specItemId: item.id,
        code: item.code,
        title: item.title,
        requirement,
      });
    }
  }
  return out;
}

const DIVISION_HEX_PALETTE: Readonly<Record<string, string>> = {
  "03": "#9a9a95", // Concrete
  "04": "#a47158", // Masonry
  "05": "#6b7280", // Metals
  "06": "#b08b63", // Wood, Plastics & Composites
  "07": "#5c6470", // Thermal & Moisture Protection
  "08": "#78909c", // Openings
  "09": "#c5b49b", // Finishes
  "10": "#8d8a84", // Specialties
  "12": "#9d8368", // Furnishings
};

const FINISH_RELEVANT_DIVISIONS = new Set(["06", "07", "08", "09", "10", "12"]);

function swatchHexForDivision(division: string): string {
  const key = division.trim().slice(0, 2).padStart(2, "0");
  return DIVISION_HEX_PALETTE[key] ?? "#8b7355";
}

/**
 * Convert active `.amspec` items into reusable `MaterialLibraryEntry` records.
 * Prioritizes items carrying finish/manufacturer/product metadata or CSI finish divisions.
 */
export function specItemsToMaterialEntries(doc: SpecDocument): MaterialLibraryEntry[] {
  const out: MaterialLibraryEntry[] = [];
  for (const item of doc.items) {
    if (item.status !== "active") continue;
    const divKey = item.division.trim().slice(0, 2).padStart(2, "0");
    const hasFinishMeta = Boolean(
      item.metadata.finish?.trim() ||
        item.metadata.manufacturer?.trim() ||
        item.metadata.product?.trim(),
    );
    if (!hasFinishMeta && !FINISH_RELEVANT_DIVISIONS.has(divKey)) continue;

    const specParts = [
      item.code,
      item.title,
      item.metadata.finish?.trim(),
      item.metadata.product?.trim(),
    ].filter((s): s is string => Boolean(s));

    out.push({
      id: newId("materialEntry"),
      name: item.metadata.product?.trim() || item.title.trim(),
      hex: swatchHexForDivision(item.division),
      specKey: item.code.trim().slice(0, 16),
      spec: specParts.join(" — "),
      manufacturer: item.metadata.manufacturer?.trim() ?? "",
      category: `Div ${item.division.trim()}`,
      ...(item.metadata.unitBasis?.trim()
        ? { unit: item.metadata.unitBasis.trim().slice(0, 24) }
        : {}),
    });
  }
  return out;
}

/** Convert assigned `SpecManifest` sections into `MaterialLibraryEntry` records. */
export function specManifestToMaterialEntries(manifest: SpecManifest): MaterialLibraryEntry[] {
  const out: MaterialLibraryEntry[] = [];
  for (const entry of manifest.assigned) {
    const divPrefix = entry.code.trim().slice(0, 2) || "09";
    if (entry.materials.length > 0) {
      for (const mat of entry.materials) {
        const name = mat.trim();
        if (!name) continue;
        out.push({
          id: newId("materialEntry"),
          name,
          hex: swatchHexForDivision(divPrefix),
          specKey: entry.code.trim().slice(0, 16),
          spec: [entry.code, entry.title, name].filter(Boolean).join(" — "),
          manufacturer: "",
          category: `Div ${divPrefix}`,
        });
      }
    } else if (entry.title.trim()) {
      out.push({
        id: newId("materialEntry"),
        name: entry.title.trim(),
        hex: swatchHexForDivision(divPrefix),
        specKey: entry.code.trim().slice(0, 16),
        spec: [entry.code, entry.title].filter(Boolean).join(" — "),
        manufacturer: "",
        category: `Div ${divPrefix}`,
      });
    }
  }
  return out;
}
