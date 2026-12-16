import { conductor } from "../conductor/actions";
import { visible as stageVisible } from "../licensing/core/stage.ts";
import { menuIdFor, resolveVisibleMenus } from "../model/menus";
import { drawnRail } from "../model/railOrder";
import { type Workspace } from "../model/workspace";
import { PANELS } from "../panels/panels";
import { VERSION, type Channel } from "../version";
import type { NavItem } from "./menuNav";
import type { DateFormat } from "../model/displayFormat";

export interface Item {
  /** A registered action name, or `null` for a separator. */
  action: string | null;
  /**
   * A submenu. Nesting is for lists that are genuinely *sets* — every import
   * format, every export target, every panel — where flattening them would put
   * eight near-identical entries in a row and bury the items that differ.
   * It is not for making a short menu look tidier.
   */
  items?: Item[];
  /** Overrides the registry's title where the menu wants shorter wording. */
  label?: string;
  /** Supplied when the action needs arguments the menu can gather itself. */
  prompt?: { message: string; param: string; initial?: string };
  /**
   * A file picker feeding one param.
   *
   * ⚠⚠ **`binary` is not a convenience.** `File.text()` decodes as UTF-8, which
   * silently mangles a `.xlsx` — it is a ZIP, and its bytes are not text. A
   * workbook read that way arrives corrupt with no error anywhere, so the
   * picker reads an ArrayBuffer and base64-encodes it instead, which is the
   * mirror of what `file.exportXlsx` RETURNS.
   */
  file?: { accept: string; param: string; binary?: boolean };
  /**
   * Fixed arguments for the action. Needed by menus whose ITEMS are data — the
   * recent-files list dispatches one action with a different path per entry, and
   * without this every entry would dispatch with no arguments and fail schema
   * validation.
   */
  params?: Record<string, unknown>;
  /**
   * Arguments read from the app's own state AT THE MOMENT OF THE CLICK — for an action that needs to
   * be told which thing the person means when the screen already says so. Duplicate template… copies
   * the output template in use; asking for its id in a prompt would be a spelling test of an
   * internal key.
   */
  fromState?: Record<string, () => unknown>;
  /**
   * Overrides the registry description as the hover text. Only for items that
   * share an action and must still be told apart: every recent file otherwise
   * shows the same sentence, and two jobs called "Programme.ammg" is the normal
   * case rather than the odd one.
   */
  tooltip?: string;
}

export interface Menu {
  label: string;
  items: Item[];
}

/**
 * Narrow View ▸ Panels to the panels this workspace profile actually shows.
 *
 * ⚠⚠ **The rail and this menu were NOT resolved through one list, though
 * ROADMAP 3.5.8 said they were.** `ActivityBar` applies `resolveVisible(PANELS,
 * rail)`; the static tree above uses raw `PANELS`. So a profile that hid a panel
 * hid its rail icon and left its menu item — the two disagreeing about which
 * panels exist, which is the exact thing that clause claims cannot happen.
 *
 * ⚠ **It was invisible until 2026-08-11 and then became a real defect the same
 * day.** No `panel.*` action was registered, so every item rendered greyed and a
 * hidden panel looked no different from a shown one. Registering the actions made
 * the disagreement visible: a hidden panel would have drawn a live, clickable
 * item. The fix and the thing that exposed it land one commit apart.
 *
 * ⚠ Hiding is not restricting (§18.3) — everything stays reachable by name from
 * the command palette, which reads the registry and not this tree. That is why
 * narrowing the MENU is right and unregistering the ACTION would be wrong.
 */
export function withVisiblePanels(menus: Menu[], rail: Workspace["rail"]): Menu[] {
  // ⚠ `drawnRail`, so the menu lists the panels in the order the rail draws them —
  // Backups and Settings last, wherever an older stored order put them.
  const visible = drawnRail(PANELS, rail);
  return menus.map((menu) =>
    menu.label !== "View"
      ? menu
      : {
          ...menu,
          items: menu.items.map((item) =>
            item.label !== "Panels"
              ? item
              : {
                  ...item,
                  items: visible.length
                    ? visible.map((p) => ({ action: `panel.${p.id}`, label: p.label }))
                    : // ⚠ A profile may legitimately hide every panel. An empty
                      // submenu that says why beats one that looks broken — the
                      // rule Open Recent already follows below.
                      [{ action: "workspace.railPanel", label: "Every panel is hidden by this profile" }],
                },
          ),
        },
  );
}

/**
 * Drop items whose action is not registered — outside a dev build.
 *
 * ⚠⚠ **An unregistered action IS `planned`**, so this asks `stage.ts` the same
 * question the activity rail asks rather than testing the channel by hand. A
 * second literal reading of `VERSION.channel` is how one surface starts showing
 * a stranger what the other correctly hides — which is exactly the drift that
 * put this file a fortnight behind `panels.ts`.
 *
 * ⚠ A submenu whose children are ALL dropped is dropped too, and so is a
 * top-level menu left empty. Otherwise pruning turns "Export ▸" into a parent
 * that opens nothing, which is a worse answer than the greyed list it replaced.
 *
 * ⚠ Separators are kept during the walk and collapsed afterwards: pruning
 * around them leaves a menu opening or closing on a divider, or two dividers
 * with nothing between them.
 *
 * ⚠ Items with NO action (`action: null`) that carry children are containers,
 * not separators — they are judged on their children, never dropped outright.
 *
 * ⚠ The channel is a PARAMETER defaulting to the build's own. `VERSION` is a
 * generated constant, so a test that could not pass one could only ever assert
 * the channel it happened to be built at — and the half that matters most (a
 * dev build keeps every greyed item) is the half that would go unasserted.
 */
export function withBuiltOnly(menus: Menu[], channel: Channel = VERSION.channel): Menu[] {
  if (stageVisible("planned", channel)) return menus;

  const tidy = (items: Item[]): Item[] => {
    const out: Item[] = [];
    for (const item of items) {
      if (item.action === null && !item.items) {
        out.push(item); // separator — collapsed below
        continue;
      }
      if (item.items) {
        const kids = tidy(item.items);
        if (kids.some((k) => k.action !== null || k.items)) out.push({ ...item, items: kids });
        continue;
      }
      if (item.action && conductor.has(item.action)) out.push(item);
    }
    // Collapse runs of separators, and strip a leading or trailing one.
    const collapsed = out.filter(
      (it, i) =>
        !(it.action === null && !it.items) ||
        (i > 0 && i < out.length - 1 && !(out[i - 1]!.action === null && !out[i - 1]!.items)),
    );
    while (collapsed.length && collapsed[0]!.action === null && !collapsed[0]!.items) collapsed.shift();
    while (
      collapsed.length &&
      collapsed[collapsed.length - 1]!.action === null &&
      !collapsed[collapsed.length - 1]!.items
    )
      collapsed.pop();
    return collapsed;
  };

  return menus
    .map((menu) => ({ ...menu, items: tidy(menu.items) }))
    .filter((menu) => menu.items.length > 0);
}

/**
 * Splice the live recent-files list into File ▸ Open Recent.
 *
 * The menu is otherwise static data, which is the point (A13: it renders the
 * registry). This is the one place a menu's CONTENTS depend on runtime state, so
 * it is a transform over the static tree rather than making every menu dynamic.
 */
export function withRecentFiles(menus: Menu[], recent: { path: string; name: string }[]): Menu[] {
  return menus.map((menu) =>
    menu.label !== "File"
      ? menu
      : {
          ...menu,
          items: menu.items.map((item) =>
            item.label !== "Open Recent"
              ? item
              : {
                  ...item,
                  items: recent.length
                    ? recent.map((r) => ({
                        action: "file.openRecent",
                        label: r.name,
                        // The path travels WITH the item — one action, one
                        // argument per entry.
                        params: { path: r.path },
                        // And the path is the hover text, because two jobs
                        // called "Programme.ammg" is the normal case.
                        tooltip: r.path,
                      }))
                    : // An empty submenu that says why beats one that looks broken.
                      [{ action: "file.listRecent", label: "Nothing opened yet" }],
                },
          ),
        },
  );
}

export function withDateFormatChecks(
  menus: Menu[],
  globalFormat?: DateFormat,
  columnFormat?: DateFormat | null,
): Menu[] {
  if (globalFormat === undefined && columnFormat === undefined) return menus;
  return menus.map((menu) => {
    if (menu.label === "View" && globalFormat !== undefined) {
      return {
        ...menu,
        items: menu.items.map((item) =>
          item.label !== "Date format" || !item.items
            ? item
            : {
                ...item,
                items: item.items.map((c) =>
                  c.action === "settings.set" && c.params?.path === "grid.dateFormat"
                    ? { ...c, label: `${c.params.value === globalFormat ? "✓ " : "   "}${c.label ?? ""}` }
                    : c,
                ),
              },
        ),
      };
    }
    if (menu.label === "Data" && columnFormat !== undefined) {
      return {
        ...menu,
        items: menu.items.map((item) =>
          item.label !== "Column date format" || !item.items
            ? item
            : {
                ...item,
                items: item.items.map((c) => {
                  if (c.action !== "column.setDateFormat") return c;
                  const checked = c.params?.clear
                    ? columnFormat === null
                    : c.params?.format === columnFormat;
                  return { ...c, label: `${checked ? "✓ " : "   "}${c.label ?? ""}` };
                }),
              },
        ),
      };
    }
    return menu;
  });
}

/**
 * Filter and transform a menu tree according to recent files, visible panels, build channel, and workspace profile.
 */
export function filterVisibleMenuTree(
  menus: Menu[],
  recent: { path: string; name: string }[],
  rail: Workspace["rail"],
  menuVis: Workspace["menus"],
  globalFormat?: DateFormat,
  columnFormat?: DateFormat | null,
): Menu[] {
  const visibleIds = new Set(resolveVisibleMenus(menuVis, rail.hidden).map((m) => m.id));
  const checked = withDateFormatChecks(
    withBuiltOnly(withVisiblePanels(withRecentFiles(menus, recent), rail)),
    globalFormat,
    columnFormat,
  );
  return checked.filter((m) => {
    const id = menuIdFor(m.label);
    return id === undefined || visibleIds.has(id);
  });
}

/**
 * Can this row be chosen? ONE rule for the mouse, the keyboard and the drawing: a leaf is live when
 * its action is available; a submenu parent is live when anything inside it is built — otherwise
 * "Export ▸" would open onto a list of greyed entries.
 */
export function itemLive(item: Item, enabled: (item: Item) => boolean): boolean {
  if (item.items?.length) return item.items.some((c) => c.action !== null && conductor.has(c.action));
  return enabled(item);
}

/** The menu tree as the keyboard model sees it — labels, liveness and nesting, nothing else. */
export function toNavItem(item: Item, enabled: (item: Item) => boolean): NavItem {
  if (item.action === null && !item.items) return { label: "", separator: true, enabled: false };
  return {
    label: item.label ?? item.action ?? "",
    enabled: itemLive(item, enabled),
    items: item.items?.length ? item.items.map((c) => toNavItem(c, enabled)) : undefined,
  };
}

/** The real `Item` at a keyboard path — what Enter runs. */
export function itemAtPath(menus: Menu[], title: number, path: number[]): Item | undefined {
  let items = menus[title]?.items ?? [];
  let item: Item | undefined;
  for (const i of path) {
    item = items[i];
    items = item?.items ?? [];
  }
  return item;
}
