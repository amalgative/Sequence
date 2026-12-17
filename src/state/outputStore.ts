/**
 * Output templates and the preview — `spec.md` §12.5, `plan.md` invariant 5.
 *
 * "Bindings, styles, palettes, templates and column sets are **data, not
 * code**." The shipped families are seeded here rather than hardcoded into a
 * renderer, so a user template and a shipped one are the same kind of thing and
 * duplicating one is a copy rather than a fork of the code.
 *
 * ⚠ **Templates are workspace assets, and they persist at WORKSPACE level** —
 * the config dir on desktop, localStorage in the browser, via `configLoad` /
 * `configSave`. §12.5 wants them branded once and applied to every project, so a
 * template is deliberately NOT sheet data: putting it in the `.ammg` (A15) would
 * tie a company's house style to one programme. This note used to say the
 * workspace-level store did not exist; `ipc/commands.ts`'s generic config pair
 * is it.
 *
 * ⚠ Loading MERGES rather than replaces: a shipped template whose id is missing
 * from the saved set is added back. So a family added in a later build reaches
 * someone who already has saved templates, and their own edits are never
 * overwritten by a shipped default.
 */

import { create } from "zustand";
import {
  OutputTemplateSchema,
  migrateTemplate,
  createTemplate,
  shippedTemplates,
  type OutputTemplate,
} from "../output/template";
import { configLoad, configSave } from "../ipc/commands";
import { useSettingsStore } from "./settingsStore";
import type { PageSizeId } from "../model/pageSize";

/** The workspace-level blob name. Lowercase slug — the Rust side validates it. */
const CONFIG_NAME = "output-templates";

/**
 * §18.2.1's Output ▸ Templates — *"and which is the default"*.
 *
 * ⚠⚠ **A SECOND BLOB RATHER THAN A FIELD ON THE FIRST.** `CONFIG_NAME` holds a
 * bare ARRAY and `parseTemplates` reads it as one; wrapping it in an object to
 * make room for an id would make every template a build wrote before today
 * unreadable, and `parseTemplates`' own docblock says losing every template over
 * one bad entry is the failure it exists to prevent. A separate name costs one
 * more read at startup and cannot break the old file.
 *
 * ⚠ **NOT a `UserSettings` row, and that is §18.2.1's own rule.** A template is
 * a record a person creates, so the section renders a bespoke surface — the
 * reasoning that covers Profiles, Shortcuts, Licence and Updates: *"the test is
 * whether the section has a value to point a control at"*. An `enum` control
 * could only offer the SHIPPED ids, so the one template a firm actually made
 * could never be its default.
 */
const CONFIG_DEFAULT = "output-default-template";

/**
 * Parse a saved blob, dropping anything that no longer validates.
 *
 * ⚠ A template is DATA (invariant 5), so it can be hand-edited, written by an
 * older build, or half-migrated. One bad entry must not cost the user the rest
 * of their templates, and it must not throw on startup — losing every template
 * because one has an unknown field would be a far worse failure than skipping
 * the one.
 */
/**
 * Read the stored default template id.
 *
 * ⚠ Anything that is not a string is `null`. This blob is DATA like the
 * templates beside it, so it can be hand-edited or written by another build, and
 * a bad value must cost the default rather than the launch.
 */
/**
 * Which template a session opens on — §18.2.1's Output ▸ Templates.
 *
 * ⚠⚠ **PURE, AND SPLIT OUT SO IT CAN BE TESTED WITHOUT A CONFIG DIRECTORY.**
 * `hydrate` reads two blobs through the IPC seam, which returns nothing in the
 * suite, so the whole rule would otherwise be exercised only by driving. This is
 * the same move `ui/detailPane.ts` makes for the Detail pane, and for the same
 * reason: **the decision is what can be wrong; the plumbing around it is not.**
 *
 * ⚠ A stored default naming a template that is no longer here is DROPPED, not
 * kept — the additive rule `mergeShipped` follows. A dangling id would leave the
 * workspace with a standard nothing can open, while `activeId` fell to the first
 * template anyway, so keeping it would only make the two disagree.
 *
 * ⚠ The workspace's default WINS over the surviving selection. A firm that
 * published a standard gets it on launch, which is the whole point of the row;
 * where none is set, the previous behaviour is unchanged.
 */
export function openingTemplate(
  templates: OutputTemplate[],
  storedDefault: string | null,
  currentActive: string,
): { defaultId: string | null; activeId: string } {
  const defaultId = storedDefault && templates.some((t) => t.id === storedDefault) ? storedDefault : null;
  return {
    defaultId,
    activeId: defaultId ?? (templates.some((t) => t.id === currentActive) ? currentActive : templates[0].id),
  };
}

export function parseDefaultId(json: string | null): string | null {
  if (!json) return null;
  try {
    const v: unknown = JSON.parse(json);
    return typeof v === "string" && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

export function parseTemplates(json: string | null): OutputTemplate[] {
  if (!json) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: OutputTemplate[] = [];
  for (const entry of raw) {
    // ⚠ MIGRATED before validation, not after. `migrateTemplate` reads the raw
    // value precisely because the schema's defaults erase the evidence it needs
    // (see `LEGACY_UNUSED_BAR_FILL`), so parsing first would defeat it entirely.
    const parsed = OutputTemplateSchema.safeParse(migrateTemplate(entry));
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** Saved templates first, then any shipped one they do not already have. */
export function mergeShipped(saved: OutputTemplate[]): OutputTemplate[] {
  if (saved.length === 0) return shippedTemplates();
  const have = new Set(saved.map((t) => t.id));
  return [...saved, ...shippedTemplates().filter((t) => !have.has(t.id))];
}

const OUTPUT_UNDO_LIMIT = 40;

export const AMOUT_FORMAT = "amalgative-sequence-output-template" as const;

export function exportTemplateJson(template: OutputTemplate): string {
  return JSON.stringify(
    {
      format: AMOUT_FORMAT,
      version: 1,
      template,
    },
    null,
    2,
  );
}

export function parseImportedTemplate(
  json: string,
): { ok: true; template: OutputTemplate } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: "Could not read template JSON." };
  }
  const candidate =
    typeof raw === "object" &&
    raw !== null &&
    !Array.isArray(raw) &&
    "format" in raw &&
    "template" in raw
      ? (raw as { template: unknown }).template
      : raw;
  const parsed = OutputTemplateSchema.safeParse(migrateTemplate(candidate));
  if (!parsed.success) {
    return {
      ok: false,
      error: `Invalid output template: ${parsed.error.issues[0]?.message ?? "schema mismatch"}.`,
    };
  }
  return { ok: true, template: parsed.data };
}

interface OutputState {
  templates: OutputTemplate[];
  past: OutputTemplate[][];
  future: OutputTemplate[][];
  canUndo: boolean;
  canRedo: boolean;
  activeId: string;
  /**
   * §12.5's default template — the one a session opens on. `null` means "the
   * first", which is what the product did before this existed.
   *
   * ⚠ Distinct from `activeId`, which is where you ARE. Conflating them would
   * make every preview you opened the workspace's new standard.
   */
  defaultId: string | null;
  previewOpen: boolean;
  /** 0-based page being viewed in the preview. */
  page: number;

  /** Publish one template as the workspace's default, or `null` to clear it. */
  setDefault: (id: string | null) => void;
  setActive: (id: string) => void;
  openPreview: (id?: string) => void;
  closePreview: () => void;
  setPage: (page: number) => void;
  create: (name: string, pageSizeId?: PageSizeId) => string;
  duplicate: (id: string, name: string) => string;
  update: (id: string, patch: Partial<OutputTemplate>) => void;
  undo: () => void;
  redo: () => void;
  importTemplateJson: (json: string) => { ok: true; id: string; name: string } | { ok: false; error: string };
  /** Delete a user template. Refuses the last one — a list with nothing in it
   *  leaves the preview with nothing to draw and no way back. */
  remove: (id: string) => void;
  /** Read the workspace blob and merge it in. Called once at startup. */
  hydrate: () => Promise<void>;
}

/**
 * ⚠ Fire-and-forget, and deliberately not awaited by the setters. Persisting is
 * a side effect of editing, not part of it: making `update` async would make
 * every style tweak in the settings panel wait on a disk write, and a failed
 * write must not roll back what the user can already see on screen.
 */
async function persistDefault(id: string | null): Promise<void> {
  try {
    await configSave(CONFIG_DEFAULT, JSON.stringify(id));
  } catch {
    // Same reasoning as `persist` below: the choice is live in the session and a
    // failed background write is not something a person can act on.
  }
}

async function persist(templates: OutputTemplate[]): Promise<void> {
  try {
    await configSave(CONFIG_NAME, JSON.stringify(templates));
  } catch {
    // Nothing actionable here — the templates are still live in the session, and
    // throwing from a background save would surface as an unhandled rejection
    // rather than anything a person could do something about.
  }
}

function pushPast(past: OutputTemplate[][], snapshot: OutputTemplate[]): OutputTemplate[][] {
  const next = [...past, snapshot];
  return next.length > OUTPUT_UNDO_LIMIT ? next.slice(next.length - OUTPUT_UNDO_LIMIT) : next;
}

export const useOutputStore = create<OutputState>((set, get) => ({
  templates: shippedTemplates(),
  past: [],
  future: [],
  canUndo: false,
  canRedo: false,
  activeId: shippedTemplates()[0].id,
  defaultId: null,
  previewOpen: false,
  page: 0,

  hydrate: async () => {
    const templates = mergeShipped(parseTemplates(await configLoad(CONFIG_NAME)));
    const storedDefault = parseDefaultId(await configLoad(CONFIG_DEFAULT));
    set((s) => ({
      templates,
      past: [],
      future: [],
      canUndo: false,
      canRedo: false,
      ...openingTemplate(templates, storedDefault, s.activeId),
    }));
  },

  setDefault: (id) => {
    set({ defaultId: id });
    void persistDefault(id);
  },

  setActive: (id) => set({ activeId: id, page: 0 }),
  openPreview: (id) => set(id ? { previewOpen: true, activeId: id, page: 0 } : { previewOpen: true }),
  closePreview: () => set({ previewOpen: false }),
  setPage: (page) => set({ page: Math.max(0, page) }),

  create: (name, pageSizeId) => {
    const size = pageSizeId ?? useSettingsStore.getState().settings.output.defaultPageSize;
    const created = createTemplate(name, undefined, size);
    set((s) => {
      const past = pushPast(s.past, s.templates);
      return {
        templates: [...s.templates, created],
        past,
        future: [],
        canUndo: past.length > 0,
        canRedo: false,
        activeId: created.id,
        page: 0,
      };
    });
    void persist(get().templates);
    return created.id;
  },

  duplicate: (id, name) => {
    const from = get().templates.find((t) => t.id === id);
    const copy = createTemplate(name, from);
    set((s) => {
      const past = pushPast(s.past, s.templates);
      return {
        templates: [...s.templates, copy],
        past,
        future: [],
        canUndo: past.length > 0,
        canRedo: false,
        activeId: copy.id,
        page: 0,
      };
    });
    void persist(get().templates);
    return copy.id;
  },

  update: (id, patch) => {
    set((s) => {
      const past = pushPast(s.past, s.templates);
      return {
        templates: s.templates.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        past,
        future: [],
        canUndo: past.length > 0,
        canRedo: false,
      };
    });
    void persist(get().templates);
  },

  undo: () => {
    const s = get();
    if (s.past.length === 0) return;
    const prev = s.past[s.past.length - 1]!;
    const past = s.past.slice(0, -1);
    const future = [s.templates, ...s.future].slice(0, OUTPUT_UNDO_LIMIT);
    const nextActive = prev.some((t) => t.id === s.activeId) ? s.activeId : prev[0]?.id ?? s.activeId;
    set({
      templates: prev,
      past,
      future,
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      activeId: nextActive,
    });
    void persist(prev);
  },

  redo: () => {
    const s = get();
    if (s.future.length === 0) return;
    const next = s.future[0]!;
    const future = s.future.slice(1);
    const past = pushPast(s.past, s.templates);
    const nextActive = next.some((t) => t.id === s.activeId) ? s.activeId : next[0]?.id ?? s.activeId;
    set({
      templates: next,
      past,
      future,
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      activeId: nextActive,
    });
    void persist(next);
  },

  importTemplateJson: (json) => {
    const parsed = parseImportedTemplate(json);
    if (!parsed.ok) return parsed;
    const imported = createTemplate(parsed.template.name, parsed.template);
    set((s) => {
      const past = pushPast(s.past, s.templates);
      return {
        templates: [...s.templates, imported],
        past,
        future: [],
        canUndo: past.length > 0,
        canRedo: false,
        activeId: imported.id,
        page: 0,
      };
    });
    void persist(get().templates);
    return { ok: true, id: imported.id, name: imported.name };
  },

  remove: (id) => {
    if (get().templates.length <= 1) return;
    set((s) => {
      const past = pushPast(s.past, s.templates);
      const templates = s.templates.filter((t) => t.id !== id);
      return {
        templates,
        past,
        future: [],
        canUndo: past.length > 0,
        canRedo: false,
        activeId: s.activeId === id ? templates[0].id : s.activeId,
        // ⚠ Deleting the default clears it rather than moving it to a neighbour.
        // Silently promoting whatever happened to be next is a workspace
        // standard nobody chose.
        defaultId: s.defaultId === id ? null : s.defaultId,
        page: 0,
      };
    });
    void persist(get().templates);
    if (get().defaultId === null) void persistDefault(null);
  },
}));

export function activeTemplate(): OutputTemplate {
  const { templates, activeId } = useOutputStore.getState();
  return templates.find((t) => t.id === activeId) ?? templates[0];
}

// Dev-only handle, matching `__sqStore`, `__sqCollab`, `__sqPerms`,
// `__sqComments` and `__sqHistory`.
//
// ⚠⚠ **It exists because §12's preview could not be DRIVEN.** Opening it needs
// `Report ▸ Print / plot…` or Mod+P, and neither can be reached by a synthetic
// event from a console — three approaches were tried on 2026-08-19 and the menu
// bar's `onMouseDown` never opened. So §12.11's layout designer, which is the
// largest thing left in Sequence, was being built with no way to look at it. Every
// other store already had this; output was the one that did not.
//
// ⚠ `import()`ing this module from a console gives a SECOND store instance, with
// its own templates and its own `previewOpen` — a probe that looks like a bug in
// the feature. This handle is the one the app actually uses.
//
// ⚠ `import.meta.env` is Vite's and does not exist in Node, so it is PROBED
// rather than read: this module is imported by the conductor, which
// `docs/hosting.md` §2.11 has the SERVER dispatching headlessly.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqOutput?: unknown }).__sqOutput = useOutputStore;
}
