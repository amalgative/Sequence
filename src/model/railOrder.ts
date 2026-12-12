/**
 * The rail's ORDER as a person edits it — ROADMAP 3.5.4, captured by a workspace
 * profile (3.5.8, `plan.md` D11).
 *
 * `model/workspace.ts` already stores an `order` and resolves it (`resolveVisible`):
 * listed ids first, unlisted ones after in their natural order. What was missing was
 * any way to WRITE it except by hand — "**No** drag-to-reorder". This module is the
 * arithmetic of a drag and of `rail.reorder`, pure and tested, so the rail and the
 * action cannot disagree about where a panel lands.
 *
 * ## ⚠ Four rules, each a way the naive version is wrong
 *
 * 1. **The stored order covers EVERY panel this build knows, hidden ones included.**
 *    Reordering only the visible icons would drop a hidden panel's place, and
 *    showing it again would put it at the bottom rather than where it was.
 * 2. **A panel added in a LATER release still appends** — it is unlisted, and
 *    `resolveVisible` puts unlisted ids after the listed ones. Recording the whole
 *    list today cannot freeze tomorrow's panels out.
 * 3. **Ids this build does not know are KEPT** (invariant 8), after the known ones.
 *    A profile written by a newer build names panels this one has never heard of;
 *    re-saving it here must not quietly delete their place — `unknownIds`' rule.
 * 4. **The PINNED group is drawn at the bottom whatever the stored order says** —
 *    the migration rule for the 2026-10-03 regrouping (as ruled). Backups and
 *    Settings sit in their own area below a flexible space. A stored order written
 *    before that (Settings dragged to the middle, say) is NOT rewritten on load: it
 *    is DRAWN with every unpinned panel in its stored relative order and the pinned
 *    ones moved to the bottom, in THEIR stored relative order. The stored array is
 *    left exactly as it was until the person next reorders, when `fullOrder` writes
 *    it back partitioned. So nothing is lost — a profile saved by an older build
 *    loads, its ids are all kept, and someone who dragged their rail keeps their
 *    order except for the two panels the ruling moved. An EMPTY order (nobody
 *    dragged) simply draws the new shipped grouped order.
 *    ⚠ Done at READ time rather than by a one-off rewrite, because a workspace is
 *    data that arrives from profiles, from another build and by hand — a migration
 *    that ran once at startup would miss every profile applied afterwards.
 *
 * Ids are opaque strings, as everywhere in `model/workspace.ts`: `model/` may not
 * know what a rail panel is. It knows only that an item may carry a `group`, and
 * that one group's name means "pinned".
 */

import { resolveVisible, unknownIds, type Identified } from "./workspace";

/** The group drawn at the bottom of the rail — `PanelGroup`'s `"pinned"`. */
export const PINNED_GROUP = "pinned";

/** An item on the rail. No `group` is the same as an unpinned group of its own. */
export interface RailItem extends Identified {
  group?: string;
}

const pinned = (p: RailItem) => p.group === PINNED_GROUP;

/**
 * Rule 4: an already-resolved list split into the rail's two areas. A STABLE split —
 * each area keeps the relative order it had — so a custom order survives it.
 */
export function splitRail<T extends RailItem>(drawn: readonly T[]): { top: T[]; bottom: T[] } {
  return { top: drawn.filter((p) => !pinned(p)), bottom: drawn.filter(pinned) };
}

/** The rail's two areas as drawn: hidden panels gone, the stored order applied, rule 4. */
export function railAreas<T extends RailItem>(all: readonly T[], rail: { hidden: string[]; order: string[] }): { top: T[]; bottom: T[] } {
  return splitRail(resolveVisible(all, rail));
}

/**
 * Every visible panel in the order the rail DRAWS them, top area then bottom. ⚠ What
 * the conductor reports and what View ▸ Panels lists, so neither can describe an
 * order the screen does not show.
 */
export function drawnRail<T extends RailItem>(all: readonly T[], rail: { hidden: string[]; order: string[] }): T[] {
  const { top, bottom } = railAreas(all, rail);
  return [...top, ...bottom];
}

/**
 * The icons that get a thin separator ABOVE them: each one whose group differs from
 * the icon drawn directly above it.
 *
 * ⚠⚠ **Decided by the CURRENT order, never by the shipped one** — the choice that can
 * never draw a misleading line. Positions taken from the shipped order would put a
 * line between two Plan panels the moment someone dragged one, which is a separator
 * claiming a boundary that is not there. Read off the order on screen, every line
 * sits between two panels that really are in different groups, and no line ever
 * sits between two that are not. A rail dragged far from the shipped grouping draws
 * more lines; each of them is still true.
 * ⚠ Over what is DRAWN, so hiding the last Plan panel cannot leave two lines
 * touching, and never above the first icon. Pass ONE area — the pinned area is set
 * apart by the flexible space, not by a line.
 */
export function railSeparators(drawn: readonly RailItem[]): string[] {
  return drawn.filter((p, i) => i > 0 && p.group !== drawn[i - 1].group).map((p) => p.id);
}

/**
 * Every known id, in the order the rail would draw them with nothing hidden — the
 * top area, then the pinned area (rule 4). ⚠ So any order written from this is
 * already partitioned.
 */
export function fullOrder(all: readonly RailItem[], rail: { order: string[] }): string[] {
  return drawnRail(all, { hidden: [], order: rail.order }).map((p) => p.id);
}

/**
 * The stored `order` after `first` is put at the front, in that order, and every
 * other known panel keeps its current relative place behind it. Unknown ids from the
 * old list are carried at the end (rule 3).
 *
 * ⚠ "The front" is the front of each panel's OWN area (rule 4): a pinned panel named
 * here goes to the front of the pinned area, so `rail.reorder` can swap Backups and
 * Settings but can never write an order that claims Settings is at the top.
 */
export function reorderedRail(all: readonly RailItem[], rail: { order: string[] }, first: readonly string[]): string[] {
  const byId = new Map(all.map((p) => [p.id, p]));
  const lead = [...new Set(first)].filter((id) => byId.has(id));
  const full = fullOrder(all, rail);
  const area = (inPinned: boolean) => {
    const mine = (id: string) => pinned(byId.get(id)!) === inPinned;
    const l = lead.filter(mine);
    return [...l, ...full.filter((id) => mine(id) && !l.includes(id))];
  };
  return [...area(false), ...area(true), ...unknownIds(rail.order, [...all])];
}

/**
 * Where a pointer at `y` would drop, as an insertion index into the visible icons —
 * the number of icons whose middle is above the pointer.
 */
export function insertionIndex(mids: readonly number[], y: number): number {
  return mids.filter((m) => m < y).length;
}

/**
 * The full known order after dragging `id` to insertion point `index` among the
 * VISIBLE icons (0 = above the first, `visible.length` = below the last), with the
 * hidden panels kept in their places (rule 1).
 *
 * ⚠ `visible` is the icons of the dragged panel's OWN AREA, which is how a drag stays
 * inside it (rule 4): every neighbour it can land beside is in the same area, and
 * `full` comes from `fullOrder`, already partitioned — so the result is too. A top
 * panel dragged over the pinned area lands at the end of the top area.
 *
 * ⚠ `index` is measured BEFORE the dragged icon is lifted out, because that is what
 * the pointer sees: dropping an icon just below itself is index `from + 1`, and it
 * must land where it started, not one further down.
 */
export function dragReorder(full: readonly string[], visible: readonly string[], id: string, index: number): string[] {
  const from = visible.indexOf(id);
  if (from < 0) return [...full];
  const at = from < index ? index - 1 : index;
  const others = visible.filter((v) => v !== id);
  // Alone in its area: there is nowhere to move it, and splicing it at the very end
  // would carry a top panel past the pinned ones in the stored order.
  if (others.length === 0) return [...full];
  const rest = full.filter((x) => x !== id);
  const before = others[at];
  if (before !== undefined) {
    rest.splice(rest.indexOf(before), 0, id);
    return rest;
  }
  // Below the last visible icon: straight after it, so a hidden panel that sat
  // between two visible ones keeps its neighbours.
  const last = others[others.length - 1];
  rest.splice(rest.indexOf(last) + 1, 0, id);
  return rest;
}
