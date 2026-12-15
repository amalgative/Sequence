/**
 * Task templates as the `taskTemplate.*` actions and the Insert ▸ From task template… dialog see
 * them — one list, and one way of naming an entry in it.
 *
 * ⚠ Found by id OR name, and an AMBIGUOUS name is refused with the candidates rather than resolved
 * to the first — `conductor/templates.ts`'s rule. Two templates called "Pour a slab" is ordinary,
 * and deleting the wrong one is not.
 */

import { useTaskTemplatesStore } from "../state/taskTemplatesStore";
import type { TaskTemplate } from "../model/taskTemplate";

export interface TaskTemplateChoice {
  id: string;
  name: string;
  description: string;
  /** Rows in the template. */
  rows: number;
  /** Links between them. */
  links: number;
  /** Distinct resource names it assigns. */
  resources: string[];
  savedAt: string;
}

export function taskTemplateChoices(): TaskTemplateChoice[] {
  return useTaskTemplatesStore.getState().templates.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    rows: t.rows.length,
    links: t.rows.reduce((n, r) => n + r.links.length, 0),
    resources: [...new Set(t.rows.flatMap((r) => r.resources.map((x) => x.resource).filter(Boolean)))],
    savedAt: t.savedAt,
  }));
}

/** A saved task template by id or name, or the reason it cannot be found. */
export function resolveTaskTemplate(ref: string): TaskTemplate | { error: string } {
  const want = ref.trim();
  const lower = want.toLowerCase();
  const all = useTaskTemplatesStore.getState().templates;
  const byId = all.find((t) => t.id === want);
  if (byId) return byId;
  const byName = all.filter((t) => t.name.toLowerCase() === lower);
  if (byName.length > 1) {
    return { error: `More than one task template is called "${want}": ${byName.map((t) => t.id).join(", ")}. Use the id.` };
  }
  if (byName[0]) return byName[0];
  if (all.length === 0) return { error: "There are no task templates yet. Select some rows and use Insert ▸ Save as task template… first." };
  return { error: `No task template called "${want}". Saved: ${all.map((t) => t.name).join(", ")}.` };
}
