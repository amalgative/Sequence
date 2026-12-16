/**
 * The top-level menus, as ids — `plan.md` D11.
 *
 * ⚠ **Separate from `MenuBar.tsx` on purpose, and it is the same reason
 * `panels.ts` is separate from `ActivityBar.tsx`:** the conductor has to be able
 * to name a menu (invariant 9 — a workspace layout that could only be changed by
 * clicking would not be a capability), and `MenuBar.tsx` cannot be imported from
 * `conductor/` without dragging every menu item's React wiring with it.
 *
 * ⚠ **Ids, not labels.** The menus were keyed by their display string, so a
 * profile hiding "Report" would silently stop hiding it the day that menu is
 * renamed — and §12's own note says Report is nested under Tools "only because
 * it is empty" and comes back out to the top level when it exists. A label is a
 * thing that changes; an id is not.
 */

import { resolveVisible } from "./workspace";

export interface MenuRef {
  id: string;
  label: string;
  /**
   * The PANEL whose object this menu authors — `spec.md` §18.3.
   *
   * ⚠⚠ **"A hidden panel hides its menu too."** §18.3 states it as a general
   * rule and gives the reason: *"a menu that authors an object whose panel is
   * absent is the wired-to-nothing switch §18.2 warns about, arrived at from the
   * other end."* Until this field existed the rule had exactly ONE consumer — a
   * hand-written literal in `builtinProfiles.ts` listing `rules` in both hidden
   * lists — and the state it forbids was reachable in a second: hide the
   * Conditional formatting panel from the rail and the Rules menu stayed.
   *
   * ⚠⚠ **It cannot be inferred from the id, and `schedule` is the proof.** The
   * Project management profile hides the `schedule` MENU while deliberately
   * DOCKING the `schedule` PANEL — the CPM menu is the scheduler's, which is a
   * different decision from a panel being absent. Matching ids would have
   * yoked two settings that are independent on purpose.
   *
   * ⚠ Absent for every other menu, and that is the honest state rather than an
   * oversight: File, Edit, View and the rest author no single panel's object.
   * *View ▸ Saved views…* opens the `views` panel, but the View menu is not
   * ABOUT saved views, so hiding that panel must not take the menu with it.
   */
  authors?: string;
}

/**
 * The order here is the shipped order. `MenuBar.tsx` matches its menus to these
 * by LABEL once, at module load, so the two lists cannot silently drift into
 * disagreeing about which menus exist — the same guard `PANELS` gives the rail
 * and `View ▸ Panels`.
 */
export const MENU_IDS: MenuRef[] = [
  { id: "file", label: "File" },
  { id: "edit", label: "Edit" },
  { id: "insert", label: "Insert" },
  { id: "data", label: "Data" },
  { id: "schedule", label: "Schedule" },
  { id: "format", label: "Format" },
  // §3.5 / §3.8 — see `MenuBar.tsx` for why rules earn a top-level menu.
  // ⚠ The one menu that authors a panel's object: §3.5's conditional formatting
  // rules are what the Conditional formatting panel shows. See `authors`.
  { id: "rules", label: "Rules", authors: "rules" },
  { id: "view", label: "View" },
  { id: "report", label: "Report" },
  { id: "tools", label: "Tools" },
  { id: "help", label: "Help" },
];

export function menuIdFor(label: string): string | undefined {
  return MENU_IDS.find((m) => m.label === label)?.id;
}

/**
 * The menus a surface should draw — §18.3's rule applied in ONE place.
 *
 * ⚠⚠ **Both the menu bar and `workspace.menu` must call this.** The screen
 * filtered `menus.hidden` itself while the action reported
 * `resolveVisible(MENU_IDS, …)`, so adding §18.3's rule to only one would have
 * made an agent and a person disagree about which menus exist — the two-doors
 * divergence this codebase keeps finding, manufactured on purpose.
 *
 * ⚠ **DERIVED, never stored.** Hiding the panel does not write to
 * `menus.hidden`. Storing it would need an un-hide to be symmetrical, and it
 * cannot be: "panel shown, menu hidden" is a LEGAL state that the Project
 * management profile is in deliberately, so an automatic un-hide would fight a
 * setting somebody meant. Deriving costs nothing and cannot get stuck.
 */
export function resolveVisibleMenus(
  menuVis: { hidden: string[]; order: string[] },
  railHidden: readonly string[],
): MenuRef[] {
  const hiddenPanels = new Set(railHidden);
  return resolveVisible(MENU_IDS, menuVis).filter(
    (m) => m.authors === undefined || !hiddenPanels.has(m.authors),
  );
}
