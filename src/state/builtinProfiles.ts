/**
 * The two shipped workspace profiles — `spec.md` §18.3, `plan.md` D11.
 *
 * D11 resolved that the PM view and the Scheduling view are workspace profiles,
 * and `model/workspace.ts` built the mechanism. This file is the CONTENT, and it
 * is deliberately nothing but data (invariant 5): a profile is a document, and
 * the shipped pair are two documents that happen to arrive with the product.
 *
 * ⚠ **Asymmetric on purpose — neither is a subset of the other.** Scheduling
 * hides what a scheduler does not maintain (documents, comments, history) and
 * Project management hides the CPM machinery (the quality check, baselines,
 * conditional formatting). A "full view and a cut-down view" would have been the
 * same product with fewer icons, and §0's two audiences are two jobs.
 *
 * ⚠ **A built-in specifies LAYOUT ONLY, never settings.** `Profile` carries
 * `UserSettings` too, and a shipped profile that reset someone's theme, density
 * or date format on being applied would be taking a role's opinion about a
 * person's screen. Nothing in §18.3's two audiences is a theme. So applying a
 * built-in swaps the rail, the menus and the dock, and leaves every preference
 * alone — which is also why these are not seeded into `profiles.json` as user
 * profiles: they are not snapshots of anybody's settings.
 *
 * ⚠ **A profile hides; it does not restrict.** Everything hidden here stays
 * dispatchable from the command palette, a keybinding and the conductor registry
 * (invariant 9), and `workspace.reset` is always the way back. This is what lets
 * the two sets be aggressive without becoming a licensing surface — §16.4 states
 * the other half of that: a profile is a view and must never become a price.
 */

import { parseWorkspace, type Workspace } from "../model/workspace";

export interface BuiltinProfile {
  /** Namespaced so a built-in can never collide with a user profile's UUID. */
  id: string;
  name: string;
  /** One line, shown where the profile is offered. §18.3's "what each is for". */
  description: string;
  workspace: Workspace;
}

/**
 * ⚠ **Parsed through the schema rather than written as a literal.** A built-in is
 * data like any other profile, so it goes through the same validation, gets the
 * same defaults, and cannot drift into a shape `parseWorkspace` would reject and
 * silently replace with the default layout at the moment it is applied.
 *
 * ⚠ **`open: null` for both.** Neither profile force-opens a rail drawer: the
 * dock is the work surface, and a drawer that appears uninvited costs 320px of
 * the thing the person came to look at. Which drawer was open is still captured
 * when a USER saves their own profile — this is a choice about the shipped pair,
 * not a limitation.
 *
 * ⚠ **`order` is left empty for both.** `panels.ts` and `menus.ts` already ship
 * a considered order, and a built-in that re-ordered them would be a second
 * opinion to keep in sync with the first. Hiding is the only lever used here.
 */
const workspace = (w: {
  hiddenPanels: string[];
  hiddenMenus: string[];
  panels: string[];
  active: string;
}): Workspace =>
  parseWorkspace({
    rail: { hidden: w.hiddenPanels, order: [], open: null },
    menus: { hidden: w.hiddenMenus, order: [] },
    dock: { panels: w.panels, active: w.active },
  });

export const BUILTIN_PROFILES: BuiltinProfile[] = [
  {
    id: "builtin:scheduling",
    name: "Scheduling",
    description:
      "For the person who owns the logic — the DCMA check, baselines and variance, and the formatting that makes a critical path readable.",
    workspace: workspace({
      // §18.3. Resources is NOT hidden: §7.6's levelling is a scheduling act.
      // `files` joins `documents` / collaboration panels hidden in pure CPM focus.
      hiddenPanels: ["documents", "files", "comments", "notifications", "history", "automation", "permissions"],
      hiddenMenus: [],
      panels: ["schedule", "detail"],
      active: "schedule",
    }),
  },
  {
    id: "builtin:pm",
    name: "Project management",
    description:
      "For the person who owns the job — what is issued, what is asked, who answered, and the constraint join: an activity starting in nine days whose drawing is not issued for construction.",
    workspace: workspace({
      hiddenPanels: ["quality", "baselines", "rules", "automation"],
      // `rules` appears in BOTH lists: §18.3 requires a hidden panel to hide its menu too.
      hiddenMenus: ["schedule", "rules"],
      panels: ["schedule", "board", "detail"],
      active: "board",
    }),
  },
  {
    id: "builtin:design",
    name: "Design Studio",
    description:
      "For architects and designers — Board/Design Board and Network up front with File Explorer, Comments, and Resources visible while hiding heavy CPM controls.",
    workspace: workspace({
      hiddenPanels: ["quality", "baselines", "recovery", "scenarios", "rules", "automation"],
      hiddenMenus: ["schedule", "rules"],
      panels: ["schedule", "board", "network", "detail"],
      active: "board",
    }),
  },
  {
    id: "builtin:executive",
    name: "Executive & Reporting",
    description:
      "For principals, sponsors, and owners — Milestone Map front and center alongside Reports, Dashboards, Report Packs, Baselines, Cost, and Scenarios.",
    workspace: workspace({
      hiddenPanels: ["rules", "automation", "permissions", "files", "lookahead"],
      hiddenMenus: ["rules"],
      panels: ["schedule", "map", "detail"],
      active: "map",
    }),
  },
  {
    id: "builtin:field",
    name: "Field & Look-ahead",
    description:
      "For superintendents and field coordinators — Calendar and Board in front with Look-ahead, Documents, File Explorer, Comments, and Resources.",
    workspace: workspace({
      hiddenPanels: ["quality", "baselines", "scenarios", "cost", "rules", "automation", "permissions"],
      hiddenMenus: ["rules"],
      panels: ["schedule", "calendar", "board", "detail"],
      active: "calendar",
    }),
  },
  {
    id: "builtin:flow",
    name: "Network & Systems",
    description:
      "For systems engineers and workflow planners — Network canvas leading beside Board, Schedule, Rules, Automation, and Resources.",
    workspace: workspace({
      hiddenPanels: ["quality", "baselines", "recovery", "lookahead", "permissions"],
      hiddenMenus: [],
      panels: ["schedule", "network", "board", "detail"],
      active: "network",
    }),
  },
  {
    id: "builtin:full",
    name: "Full Studio",
    description:
      "Everything unlocked across all workspace views (Schedule, Board, Calendar, Network) and every rail panel and menu.",
    workspace: workspace({
      hiddenPanels: [],
      hiddenMenus: [],
      panels: ["schedule", "board", "calendar", "network", "detail"],
      active: "schedule",
    }),
  },
];

export function builtinProfileById(id: string): BuiltinProfile | undefined {
  return BUILTIN_PROFILES.find((p) => p.id === id);
}

/** Whether an id names a shipped profile rather than one a person saved. */
export function isBuiltinProfileId(id: string): boolean {
  return id.startsWith("builtin:");
}
