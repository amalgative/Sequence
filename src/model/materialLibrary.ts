/**
 * Workspace-level Material & Finish Library (reusable studio swatches across projects).
 *
 * Pure module (`model/`): imports ONLY `zod` and `./ids`.
 */

import { z } from "zod";
import { idSchema, newId } from "./ids";

export const MaterialLibraryEntrySchema = z
  .object({
    id: idSchema("materialEntry"),
    name: z.string().min(1),
    hex: z.string().min(1).default("#8b7355"),
    specKey: z.string().max(16).default(""),
    spec: z.string().default(""),
    manufacturer: z.string().default(""),
    category: z.string().default("Finish"),
    textureUrl: z.string().optional(),
    supplier: z.string().optional(),
    unitCost: z.number().min(0).optional(),
    unit: z.string().max(24).optional(),
    leadTimeWeeks: z.number().min(0).max(260).optional(),
  })
  .strict();

export type MaterialLibraryEntry = z.infer<typeof MaterialLibraryEntrySchema>;

export function parseMaterialLibrary(raw: string | null): MaterialLibraryEntry[] {
  if (!raw) return [];
  try {
    const parsed = z.array(MaterialLibraryEntrySchema).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function serializeMaterialLibrary(entries: readonly MaterialLibraryEntry[]): string {
  return JSON.stringify(
    {
      format: "amalgative-material-library",
      version: 1,
      entries,
    },
    null,
    2,
  );
}

/**
 * Parse an exported Material Library JSON file (accepts wrapped envelope or bare array) and
 * mint fresh `mat_*` ids when entries lack valid prefixes.
 */
export function parseMaterialLibraryImport(
  jsonText: string,
): { ok: true; entries: MaterialLibraryEntry[] } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "Material library file is not valid JSON." };
  }
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { entries?: unknown }).entries)
      ? (raw as { entries: unknown[] }).entries
      : null;
  if (!list) return { ok: false, error: "Expected a JSON array or { entries: [...] } object." };

  const out: MaterialLibraryEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const rawId = typeof obj.id === "string" && obj.id.startsWith("mat_") ? obj.id : newId("materialEntry");
    const parsed = MaterialLibraryEntrySchema.safeParse({
      id: rawId,
      name: typeof obj.name === "string" ? obj.name.trim() : "",
      hex: typeof obj.hex === "string" && obj.hex.trim() ? obj.hex.trim() : "#8b7355",
      specKey: typeof obj.specKey === "string" ? obj.specKey.slice(0, 16) : "",
      spec: typeof obj.spec === "string" ? obj.spec : "",
      manufacturer: typeof obj.manufacturer === "string" ? obj.manufacturer : "",
      category: typeof obj.category === "string" && obj.category.trim() ? obj.category.trim() : "Finish",
      ...(typeof obj.textureUrl === "string" && obj.textureUrl ? { textureUrl: obj.textureUrl } : {}),
      ...(typeof obj.supplier === "string" && obj.supplier.trim() ? { supplier: obj.supplier.trim() } : {}),
      ...(typeof obj.unitCost === "number" && Number.isFinite(obj.unitCost) && obj.unitCost >= 0
        ? { unitCost: obj.unitCost }
        : {}),
      ...(typeof obj.unit === "string" && obj.unit.trim() ? { unit: obj.unit.trim().slice(0, 24) } : {}),
      ...(typeof obj.leadTimeWeeks === "number" && Number.isFinite(obj.leadTimeWeeks) && obj.leadTimeWeeks >= 0
        ? { leadTimeWeeks: Math.min(260, obj.leadTimeWeeks) }
        : {}),
    });
    if (parsed.success) out.push(parsed.data);
  }
  if (out.length === 0) return { ok: false, error: "No valid material entries found." };
  return { ok: true, entries: out };
}
