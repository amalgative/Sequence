/**
 * Reusable Column Sets (§2.4 / §18.4): workspace-level named collections of
 * custom columns that can be saved from any sheet and applied across sibling
 * schedules so cross-sheet reporting and automation align cleanly by column name
 * and type.
 */

import { z } from "zod";
import { COLUMN_TYPES, ColumnValidationSchema, isCreatable } from "./column";
import { idSchema, newId } from "./ids";
import type { Sheet } from "./sheet";

export const ColumnSetEntrySchema = z
  .object({
    name: z.string().min(1),
    type: z.enum(COLUMN_TYPES),
    width: z.number().positive().optional(),
    description: z.string().optional(),
    options: z.record(z.unknown()).default({}),
    validation: ColumnValidationSchema.optional(),
  })
  .strict();

export type ColumnSetEntry = z.infer<typeof ColumnSetEntrySchema>;

export const ColumnSetSchema = z
  .object({
    id: idSchema("columnSet"),
    name: z.string().min(1),
    description: z.string().default(""),
    columns: z.array(ColumnSetEntrySchema).min(1),
    updatedAt: z.number().int().default(0),
  })
  .strict();

export type ColumnSet = z.infer<typeof ColumnSetSchema>;

/** Extract creatable, non-system custom columns from `sheet` into a ColumnSet. */
export function columnSetFromSheet(
  sheet: Pick<Sheet, "columns">,
  name: string,
  description = "",
  updatedAt = 0,
): ColumnSet | { error: string } {
  const entries: ColumnSetEntry[] = [];
  for (let i = 1; i < sheet.columns.length; i++) {
    const col = sheet.columns[i]!;
    if (col.system || !isCreatable(col.type)) continue;
    entries.push({
      name: col.name,
      type: col.type,
      ...(col.width !== undefined ? { width: col.width } : {}),
      ...(col.description !== undefined ? { description: col.description } : {}),
      options: { ...(col.options ?? {}) },
      ...(col.validation ? { validation: { ...col.validation } } : {}),
    });
  }
  if (entries.length === 0) {
    return { error: "This sheet has no custom columns to save in a column set." };
  }
  return {
    id: newId("columnSet"),
    name: name.trim(),
    description: description.trim(),
    columns: entries,
    updatedAt,
  };
}

/** Parse stored JSON config into valid ColumnSet records, skipping malformed items. */
export function parseColumnSets(raw: string | null): ColumnSet[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: ColumnSet[] = [];
  for (const item of data) {
    const parsed = ColumnSetSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

export interface ColumnSetConflict {
  readonly name: string;
  readonly existingType: string;
  readonly setType: string;
}

/**
 * Determine which columns from `entries` are new to `sheet`, which already match
 * by name and type (skipped), and which collide in name with a different type.
 */
export function planApplyColumnSet(
  sheet: Pick<Sheet, "columns">,
  entries: readonly ColumnSetEntry[],
): {
  toAdd: ColumnSetEntry[];
  skipped: string[];
  conflicts: ColumnSetConflict[];
} {
  const existingByName = new Map(sheet.columns.map((c) => [c.name.trim().toLowerCase(), c]));
  const toAdd: ColumnSetEntry[] = [];
  const skipped: string[] = [];
  const conflicts: ColumnSetConflict[] = [];

  for (const entry of entries) {
    const key = entry.name.trim().toLowerCase();
    const existing = existingByName.get(key);
    if (!existing) {
      toAdd.push(entry);
      existingByName.set(key, { ...entry, id: "col_pending" } as unknown as (typeof sheet.columns)[number]);
      continue;
    }
    if (existing.type === entry.type) {
      skipped.push(entry.name);
    } else {
      conflicts.push({
        name: entry.name,
        existingType: existing.type,
        setType: entry.type,
      });
    }
  }

  return { toAdd, skipped, conflicts };
}
