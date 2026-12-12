/**
 * §6.6's timeline UNDERLAY — "a site plan, elevation or phase diagram placed behind the bars, so
 * temporal phases read against physical zones. Scale, position and opacity adjustable; the underlay
 * is a VIEW property, not sheet data."
 *
 * ⚠ One schema for both views that carry one: a Milestone Map (`MilestoneMap.underlays`) and the
 * Gantt (`View.underlays`, the live view state and every saved view). What the fractions are
 * fractions OF is each view's own business — see `output/underlay.ts` for the Gantt's, which
 * anchors across the page in TIME so the plan stays put against the bars at any zoom and in print.
 *
 * ⚠ In its own module so `model/view.ts` can import it: `milestoneMap.ts` imports `view.ts`, and
 * the reverse import would be a cycle that evaluates one of the two schemas as `undefined`.
 */

import { z } from "zod";
import { idSchema } from "./ids";

/**
 * §6.6's timeline underlay — a site plan, elevation or phase diagram behind the markers.
 *
 * ⚠ Position and width are FRACTIONS of the lane band, for the vertical position's reason: the
 * same map prints to A3 and to a slide. The height follows the image's own aspect ratio, so an
 * underlay cannot be squashed by a number nobody meant to type — `annotation.ts`'s image rule.
 */
export const UnderlaySchema = z
  .object({
    id: idSchema("underlay"),
    name: z.string().default(""),
    /** An embeddable `data:image/png;base64,…` — `output/image.ts`'s one printable form. */
    src: z.string().min(1),
    /** The stored image's pixel size — what the aspect ratio is read from. */
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    /** Left and top edge, 0–1 across and down the lane band. May run off it. */
    x: z.number().min(-1).max(2).default(0),
    y: z.number().min(-1).max(2).default(0),
    /** Width as a fraction of the lane band's width — the "scale" §6.6 asks for. */
    scale: z.number().min(0.05).max(4).default(1),
    opacity: z.number().min(0).max(1).default(0.35),
  })
  .strict();
export type Underlay = z.infer<typeof UnderlaySchema>;

/**
 * The underlay a map's controls act on: the one chosen, or — none chosen, or the chosen one gone —
 * the most RECENTLY added (the last in the list, which is the order `map.setUnderlay` appends in).
 *
 * ⚠⚠ **The map's *Underlay…* ADDS one every time, and its sliders used to act on the FIRST**, so a
 * second site plan went in behind the markers and moving "Opacity" changed the other one (found
 * capturing the docs). Adding stays adding — a map can carry several, and the file and agents
 * already could — so the fix is which one the controls hold: the newest by default, any by choice.
 */
export function activeUnderlay<U extends { id: string }>(underlays: readonly U[], chosenId: string | null): U | null {
  return underlays.find((u) => u.id === chosenId) ?? underlays[underlays.length - 1] ?? null;
}

/** "Site plan", or "Site plan (2)" when two share a name — so a picker can tell them apart. */
export function underlayLabels(underlays: readonly { id: string; name: string }[]): { value: string; label: string }[] {
  const seen = new Map<string, number>();
  return underlays.map((u) => {
    const base = u.name || "Picture";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { value: u.id, label: n === 1 ? base : `${base} (${n})` };
  });
}
