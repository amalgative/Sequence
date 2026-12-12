/**
 * The New schedule chooser's list, and how a template is named — shared by the four `template.*` /
 * `file.newFromTemplate` actions and by `NewScheduleDialog`, so the dialog and an agent see one list.
 *
 * ⚠ A template is resolved by id OR name, and an AMBIGUOUS name is refused with the candidates
 * rather than resolved to the first — `workspace.applyProfile`'s rule. Two saved templates called
 * "Fit-out" is ordinary, and deleting the wrong one is not.
 */

import { STARTER_ANCHOR, STARTER_TEMPLATES } from "../model/starterTemplates";
import type { Sheet } from "../model/sheet";
import { useTemplatesStore } from "../state/templatesStore";

/** The id the Blank choice answers to. */
export const BLANK_TEMPLATE = "blank";

export interface TemplateChoice {
  id: string;
  name: string;
  /** `blank` — an empty schedule; `starter` — shipped, cannot be renamed or deleted; `saved` — the workspace's own. */
  kind: "blank" | "starter" | "saved";
  description: string;
  /** Rows in the template, or 0 for Blank. */
  rows: number;
  savedAt?: string;
}

/** Everything the chooser offers, in the order it offers it: Blank, the shipped three, then the saved ones. */
export function templateChoices(): TemplateChoice[] {
  const saved = useTemplatesStore.getState().templates;
  return [
    { id: BLANK_TEMPLATE, name: "Blank", kind: "blank", description: "An empty schedule with ten rows to type into.", rows: 0 },
    ...STARTER_TEMPLATES.map((t) => ({
      id: t.id,
      name: t.name,
      kind: "starter" as const,
      description: t.description,
      rows: t.build().rows.length,
    })),
    ...saved.map((t) => ({
      id: t.id,
      name: t.name,
      kind: "saved" as const,
      description: t.description,
      rows: t.sheet.rows.length,
      savedAt: t.savedAt,
    })),
  ];
}

export type Resolved =
  | { kind: "blank" }
  | { kind: "starter" | "saved"; id: string; name: string; sheet: Sheet; anchor: string }
  | { error: string };

/** Find a template by id or name. */
export function resolveTemplate(ref: string): Resolved {
  const want = ref.trim();
  const lower = want.toLowerCase();
  if (lower === BLANK_TEMPLATE) return { kind: "blank" };
  const choices = templateChoices().filter((c) => c.kind !== "blank");
  const byId = choices.find((c) => c.id === want);
  const byName = choices.filter((c) => c.name.toLowerCase() === lower);
  if (!byId && byName.length > 1) {
    return { error: `More than one template is called "${want}": ${byName.map((c) => c.id).join(", ")}. Use the id.` };
  }
  const hit = byId ?? byName[0];
  if (!hit) {
    return { error: `No template called "${want}". Known: Blank, ${choices.map((c) => c.name).join(", ")}.` };
  }
  if (hit.kind === "starter") {
    const starter = STARTER_TEMPLATES.find((t) => t.id === hit.id)!;
    return { kind: "starter", id: hit.id, name: hit.name, sheet: starter.build(), anchor: STARTER_ANCHOR };
  }
  const saved = useTemplatesStore.getState().templates.find((t) => t.id === hit.id)!;
  return { kind: "saved", id: saved.id, name: saved.name, sheet: saved.sheet, anchor: saved.anchor };
}
