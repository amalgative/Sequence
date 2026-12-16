/**
 * Per-row inline checklists (`checklists[rowId]` on `SheetSchema`).
 *
 * Pure module (`model/`): no React, no store imports.
 */

import { z } from "zod";

function makeChecklistId(): string {
  return `chk_${globalThis.crypto?.randomUUID?.().replace(/-/g, "").slice(0, 12) ?? Math.random().toString(36).slice(2, 12)}`;
}

export const ChecklistItemSchema = z
  .object({
    id: z.string().min(1),
    text: z.string().min(1),
    done: z.boolean().default(false),
  })
  .strict();

export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;

export interface ChecklistProgress {
  done: number;
  total: number;
  percent: number;
}

export function checklistProgress(items: readonly ChecklistItem[] | undefined): ChecklistProgress | null {
  if (!items || items.length === 0) return null;
  let done = 0;
  for (const item of items) {
    if (item.done) done += 1;
  }
  const total = items.length;
  return {
    done,
    total,
    percent: Math.round((done / total) * 100),
  };
}

export function addChecklistItem(
  items: readonly ChecklistItem[] | undefined,
  text: string,
  id: string = makeChecklistId(),
): ChecklistItem[] {
  const trimmed = text.trim();
  const base = items ? [...items] : [];
  if (!trimmed) return base;
  return [...base, { id, text: trimmed, done: false }];
}

export function toggleChecklistItem(
  items: readonly ChecklistItem[] | undefined,
  itemId: string,
  done?: boolean,
): ChecklistItem[] {
  if (!items) return [];
  return items.map((item) =>
    item.id === itemId ? { ...item, done: done === undefined ? !item.done : done } : item,
  );
}

export function removeChecklistItem(
  items: readonly ChecklistItem[] | undefined,
  itemId: string,
): ChecklistItem[] {
  if (!items) return [];
  return items.filter((item) => item.id !== itemId);
}

export function renameChecklistItem(
  items: readonly ChecklistItem[] | undefined,
  itemId: string,
  text: string,
): ChecklistItem[] {
  const trimmed = text.trim();
  if (!items || !trimmed) return items ? [...items] : [];
  return items.map((item) => (item.id === itemId ? { ...item, text: trimmed } : item));
}
