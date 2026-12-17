/**
 * Pure Workspace Standards Bundle (`.amstd`, ROADMAP 6.18).
 *
 * Exchanges workspace-level standards across installations or project leads:
 * saved Column Sets, custom Named Styles, Workspace Profiles, and Output
 * Templates. Stays strictly inside `model/` (`model: []` layer rule) by
 * keeping Output Template and Profile snapshots structurally typed here.
 */

import { z } from "zod";
import { ColumnSetSchema } from "./columnSet";
import { NamedStyleSchema } from "./namedStyle";

export const AMSTD_FORMAT = "amalgative-workspace-standards" as const;
export const AMSTD_VERSION = 1 as const;

export const WorkspaceStandardsBundleSchema = z
  .object({
    format: z.literal(AMSTD_FORMAT),
    version: z.literal(AMSTD_VERSION),
    exportedAt: z.number().finite().default(0),
    name: z.string().min(1).default("Workspace Standards"),
    columnSets: z.array(ColumnSetSchema).default([]),
    namedStyles: z.array(NamedStyleSchema).default([]),
    profiles: z.array(z.record(z.string(), z.unknown())).default([]),
    outputTemplates: z.array(z.record(z.string(), z.unknown())).default([]),
  })
  .strict();

export type WorkspaceStandardsBundle = z.infer<typeof WorkspaceStandardsBundleSchema>;

export function serializeWorkspaceStandards(input: {
  name?: string;
  exportedAt?: number;
  columnSets?: WorkspaceStandardsBundle["columnSets"];
  namedStyles?: WorkspaceStandardsBundle["namedStyles"];
  profiles?: WorkspaceStandardsBundle["profiles"];
  outputTemplates?: WorkspaceStandardsBundle["outputTemplates"];
}): string {
  const parsed = WorkspaceStandardsBundleSchema.parse({
    format: AMSTD_FORMAT,
    version: AMSTD_VERSION,
    exportedAt: input.exportedAt ?? Date.now(),
    name: input.name?.trim() || "Workspace Standards",
    columnSets: input.columnSets ?? [],
    namedStyles: input.namedStyles ?? [],
    profiles: input.profiles ?? [],
    outputTemplates: input.outputTemplates ?? [],
  });
  return JSON.stringify(parsed, null, 2);
}

export function parseWorkspaceStandards(
  jsonText: string,
): { ok: true; bundle: WorkspaceStandardsBundle } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "Could not parse workspace standards JSON." };
  }
  const parsed = WorkspaceStandardsBundleSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Invalid workspace standards bundle: ${parsed.error.issues[0]?.message ?? "schema mismatch"}.`,
    };
  }
  return { ok: true, bundle: parsed.data };
}
