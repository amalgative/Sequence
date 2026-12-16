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

export interface ChecklistTemplate {
  id: string;
  name: string;
  items: readonly string[];
}

export const CHECKLIST_TEMPLATES: readonly ChecklistTemplate[] = [
  {
    id: "site-inspection",
    name: "Site Inspection",
    items: [
      "Verify drawing revision on site",
      "Check safety & access clearances",
      "Inspect work against tolerances",
      "Capture progress photos",
      "Sign off inspection log",
    ],
  },
  {
    id: "submittal-review",
    name: "Submittal Review",
    items: [
      "Confirm spec section & product data",
      "Verify dimensions & clearances",
      "Check schedule lead time",
      "Route for design sign-off",
      "Log final approval status",
    ],
  },
  {
    id: "design-handoff",
    name: "Design Handoff",
    items: [
      "Audit sheet index & title blocks",
      "Resolve open redline comments",
      "Verify cross-discipline coordination",
      "Export PDF & native package",
      "Issue transmittal to field team",
    ],
  },
  {
    id: "closeout-punch",
    name: "Closeout & Punch",
    items: [
      "Walk space & tag open defects",
      "Assign trade owner & due date",
      "Verify corrective work complete",
      "Collect O&M manuals & warranties",
      "Final owner walkthrough sign-off",
    ],
  },
  {
    id: "gate-sd-30",
    name: "30% SD Gate",
    items: [
      "Approve program & building massing",
      "Verify zoning, code & site constraints",
      "Establish structural & MEP basis of design",
      "Confirm schematic cost range",
      "Obtain Owner 30% SD sign-off",
    ],
  },
  {
    id: "gate-dd-60",
    name: "60% DD Gate",
    items: [
      "Coordinate architectural plans, sections & envelope",
      "Size primary structural & MEP systems",
      "Complete outline specifications",
      "Reconcile 60% DD cost estimate",
      "Obtain Owner 60% DD approval",
    ],
  },
  {
    id: "gate-cd-90",
    name: "90% CD QC",
    items: [
      "Complete cross-discipline clash & redline sweep",
      "Audit details, door/finish schedules & keynotes",
      "Verify permit code & life-safety checklist",
      "Align specification manual with drawings",
      "Assemble AHJ permit submittal set",
    ],
  },
  {
    id: "gate-ifc-100",
    name: "100% IFC Release",
    items: [
      "Close all AHJ & owner review comments",
      "Audit title blocks, seals & sheet index",
      "Bind final specifications & addenda",
      "Verify Draft .amdpub PDF package",
      "Issue 100% IFC transmittal to construction team",
    ],
  },
];

export function applyChecklistTemplate(
  items: readonly ChecklistItem[] | undefined,
  templateId: string,
): ChecklistItem[] {
  const base = items ? [...items] : [];
  const tpl = CHECKLIST_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return base;
  const existing = new Set(base.map((item) => item.text.trim().toLowerCase()));
  const next = [...base];
  for (const label of tpl.items) {
    const key = label.trim().toLowerCase();
    if (!key || existing.has(key)) continue;
    existing.add(key);
    next.push({ id: makeChecklistId(), text: label, done: false });
  }
  return next;
}
