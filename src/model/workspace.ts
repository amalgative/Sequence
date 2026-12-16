/**
 * The workspace layout — `plan.md` D11.
 *
 * D11 resolved that the PM view and the Scheduling view are **workspace
 * profiles**, and named the gap in the same breath: "a profile captures
 * `UserSettings` only today, **not** the dock layout — that has to be extended
 * before two views can differ in panels, rail and menus." This module is that
 * extension.
 *
 * ⚠ **Mechanism only** — but the content it was waiting for now exists.
 * `spec.md` **§18.3** states what each of the two shipped profiles contains
 * (decided 2026-07-29), and `state/builtinProfiles.ts` is that clause as data.
 *
 * ⚠ **A correction, kept because the mistake cost two sessions.** This header
 * used to say `spec.md` "says nothing about workspace profiles at all". That was
 * wrong. §18.3 has specified profiles from the start — personal, carrying
 * settings *and* layout, never carrying data or permissions, "two are shipped,
 * matching §0's two audiences" — with the panel and menu set marked `[OPEN]` and
 * listed in §21 against §18.3. What was stale was only `profilesStore.ts`'s
 * "spec §23 role workspaces build on this", a comment forked from the editor,
 * whose spec does have a §23. The clause this product needed already existed;
 * two sessions looked for it under the wrong number and recorded it as absent.
 * **Before writing that a spec is silent on something, grep the spec for the
 * concept, not for the citation.**
 *
 * ⚠ **Ids are opaque strings, deliberately.** `model/` may not know what a rail
 * panel or a menu is — §5's dependency rule runs model → engine → render, and
 * the panel list lives in `ui/`. The caller passes its own list in and gets an
 * ordered, filtered list back, which is also what lets one resolver serve the
 * rail and the menu bar rather than two that can disagree.
 */

import { z } from "zod";

/**
 * The dock panels a workspace can open. Vocabulary rather than UI: `App` builds
 * them, `model/` only needs to name them, and a profile that named a panel by a
 * free string would silently keep working after the panel was renamed.
 */
export const DOCK_PANELS = ["schedule", "detail", "calendar", "board", "network", "map"] as const;
export type DockPanelId = (typeof DOCK_PANELS)[number];

export const DockLayoutSchema = z
  .object({
    /** Open panels, in the order they were added. */
    panels: z.array(z.enum(DOCK_PANELS)).default(["schedule", "detail"]),
    /** Which one is in front. `null` means "whatever ends up first". */
    active: z.enum(DOCK_PANELS).nullable().default("schedule"),
    /**
     * The Detail pane's height as a FRACTION of the dock.
     *
     * ⚠ A fraction, not pixels — the same reasoning as §3.5's `barHeight` and
     * §12.9's page anchors. A profile saved on a 27" display and applied on a
     * laptop would otherwise restore a pane taller than the window.
     */
    detailHeight: z.number().min(0).max(1).default(0.26),
    /** Grid/Gantt split ratio (`0` = Gantt only, `1` = Grid only, `null` = default split). */
    splitRatio: z.number().min(0).max(1).nullable().optional(),
  })
  .strict();

/**
 * The rail drawer's width, in PIXELS — and deliberately not a fraction.
 *
 * ⚠ This diverges from `detailHeight` above, which is a fraction precisely so a
 * pane saved on a 27" display does not come back taller than a laptop window.
 * The drawer is the other kind of thing: it holds controls at a fixed legible
 * size — checkboxes, labels, colour wells — so the width it wants is set by its
 * CONTENT, not by the window. Scaling it with the display would make the same
 * drawer cramped on one machine and full of dead space on another.
 *
 * The window is still respected, but at RENDER time (`App.tsx` clamps against
 * the viewport) rather than by storing a ratio — so a narrow window borrows the
 * drawer's width for the session without overwriting what the profile asked for.
 */
export const RAIL_MIN_WIDTH = 220;
export const RAIL_MAX_WIDTH = 640;
export const RAIL_DEFAULT_WIDTH = 320;

/**
 * Visibility and order for a list of ids — the rail and the menu bar both.
 *
 * ⚠ **`hidden` records what is HIDDEN, never what is shown.** A profile that
 * listed its visible panels would freeze the product at the day it was saved:
 * every panel added in a later release would be absent from every existing
 * profile, with nothing on screen to say why. This is the same additive rule
 * `reconcileSystemColumns` follows for §2.3's columns, and for the same reason —
 * a repair that rebuilt the list would discard the user's own layout.
 */
export const VisibilitySchema = z
  .object({
    hidden: z.array(z.string()).default([]),
    /**
     * Custom order. Unlisted ids keep their natural order AFTER the listed ones,
     * so a new panel appends rather than jumping to the front.
     */
    order: z.array(z.string()).default([]),
  })
  .strict();

export const WorkspaceSchema = z
  .object({
    dock: DockLayoutSchema.default({}),
    rail: VisibilitySchema.extend({
      /** Which drawer is open when the profile is applied; `null` closes it. */
      open: z.string().nullable().default(null),
      /**
       * The drawer's width in px, dragged by its edge.
       *
       * ⚠ **Clamped here, not only in the UI.** A workspace is DATA (invariant
       * 5) and can be hand-edited or written by another build, and a drawer
       * restored at 4000px or at 2px is a shell with no obvious way back — the
       * same failure `isApplicableDock` guards against for an empty dock.
       * `.catch` rather than a bare default so a non-numeric value is corrected
       * instead of taking the whole workspace down with it.
       */
      width: z.number().min(RAIL_MIN_WIDTH).max(RAIL_MAX_WIDTH).catch(RAIL_DEFAULT_WIDTH).default(RAIL_DEFAULT_WIDTH),
    })
      .strict()
      .default({}),
    menus: VisibilitySchema.default({}),
    /**
     * The app toolbar under the menu bar — ROADMAP 3.5.3, View ▸ Toolbar.
     *
     * ⚠ `hidden`, never `shown`, on `VisibilitySchema`'s rule: a profile saved
     * before the toolbar existed has no opinion about it, and "no opinion" must
     * mean the shipped default (shown) rather than "the person hid it".
     */
    toolbar: z.object({ hidden: z.boolean().default(false) }).strict().default({}),
  })
  .strict();

export type Workspace = z.infer<typeof WorkspaceSchema>;
export type DockLayout = z.infer<typeof DockLayoutSchema>;

/** The layout a profile gets when it was saved before workspaces existed. */
export function defaultWorkspace(): Workspace {
  return WorkspaceSchema.parse({});
}

/**
 * Parse a stored workspace, falling back to the default rather than throwing.
 *
 * ⚠ A profile is DATA (invariant 5) and can be hand-edited, half-written or
 * produced by a newer build. The plotter learned this the hard way — "the
 * plotter never throws on a template" — and a workspace that threw would take
 * the whole shell down at the moment a profile is applied.
 */
export function parseWorkspace(value: unknown): Workspace {
  const parsed = WorkspaceSchema.safeParse(value);
  return parsed.success ? parsed.data : defaultWorkspace();
}

export interface Identified {
  id: string;
}

/**
 * Resolve a list against a profile's visibility and order.
 *
 * One function for the rail and the menu bar, because two copies of "hidden
 * means absent, unlisted means natural order after the listed ones" is two
 * chances for the rail and the View ▸ Panels menu to disagree about what
 * exists — and `panels.ts` exists precisely so they cannot.
 */
export function resolveVisible<T extends Identified>(
  // ⚠ `readonly` since 2026-08-18: the channel-filtered panel list is a frozen
  // constant, and this function only ever reads it. Requiring a mutable array
  // would force every caller to copy a list it has no intention of changing.
  all: readonly T[],
  v: { hidden: string[]; order: string[] },
): T[] {
  const hidden = new Set(v.hidden);
  const shown = all.filter((item) => !hidden.has(item.id));
  if (v.order.length === 0) return shown;
  const rank = new Map(v.order.map((id, i) => [id, i]));
  // ⚠ A stable sort with unlisted ids ranked past the end: `Array.prototype.sort`
  // is stable in every engine we target, so unlisted ids keep their natural
  // order relative to each other rather than being shuffled by tie-breaking.
  return shown
    .map((item, i) => ({ item, i, r: rank.get(item.id) ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.item);
}

/**
 * Ids in `stored` that nothing on screen answers to any more.
 *
 * ⚠ Reported rather than dropped (invariant 8). A profile written by a newer
 * build, applied on an older one, names panels this build has never heard of;
 * silently pruning them means the profile is quietly degraded and re-saving it
 * makes that permanent. The ids stay in the file and the count is surfaced.
 */
export function unknownIds(stored: string[], known: Identified[]): string[] {
  const ids = new Set(known.map((k) => k.id));
  return stored.filter((id) => !ids.has(id));
}

/**
 * Whether a dock layout is worth applying at all.
 *
 * ⚠ An empty panel list is not a layout, it is a blank shell with no obvious
 * way back — the same failure `toggleDockPanel` already guards ("never leave the
 * window empty"). A profile carrying one is treated as unset.
 */
export function isApplicableDock(dock: DockLayout): boolean {
  return dock.panels.length > 0;
}
