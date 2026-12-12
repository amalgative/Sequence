/**
 * Keyboard navigation of the in-window menu bar — ROADMAP row 3.5.1's missing half, built 2026-10-02.
 *
 * The desktop menu-bar convention (Windows, GNOME, KDE, and WAI-ARIA's menubar pattern), as a pure
 * model so every rule below is tested without a DOM. `MenuBar.tsx` turns a keystroke into a call
 * here and does what the answer says: focus, run, or leave. `keymap.md` §Menu bar is the written
 * rule; this is its transcription.
 *
 * ## The state
 *
 * `title` is the menu whose title is active, or -1 when the bar is not in use. `path` is the open
 * levels below it: `[]` means no menu is open (the TITLE has focus); `path[0]` is the active row in
 * the dropdown; `path[1]`, when present, is the active row in the submenu that row opened, and so on.
 * An entry of -1 is a level that is open with nothing active in it — a menu opened by a click, or a
 * submenu opened by hovering its parent. Focus then sits on whatever opened it.
 *
 * ## ⚠ Rules that are rulings, not details
 *
 * - **Disabled rows and separators are SKIPPED.** WAI-ARIA allows focusing a disabled item; the
 *   desktop menus this one imitates do not, and a person stepping through a dev build's greyed
 *   inventory would press `↓` a dozen times to reach anything. The greyed row still says why on hover.
 * - **A submenu parent none of whose children is built is a disabled row** (the same `live` rule
 *   `MenuItem` draws), so it is skipped too rather than opening onto nothing.
 * - **`→` on a row with no submenu moves to the NEXT menu, open**, and `←` in a top-level dropdown
 *   moves to the PREVIOUS one — so a person can sweep the whole bar with the arrows. In a submenu
 *   `←` closes it and returns to its parent row.
 * - **`Esc` closes ONE level.** From a submenu, back to its row; from a dropdown, back to its title;
 *   from a bare title, out of the bar, and focus goes back where it was. It never skips a level.
 * - **`Tab` leaves the bar** and closes everything; it does not restore focus, because the person
 *   asked to go to the next control, not back.
 * - **Every movement wraps** — off the last title onto the first, off the last row onto the first.
 */

export interface NavItem {
  /** What the row says — read for type-ahead. */
  label: string;
  /** A divider. Never active, never focused. */
  separator?: boolean;
  /** False for a greyed row, and for a submenu parent with nothing built inside it. */
  enabled: boolean;
  /** A submenu. */
  items?: NavItem[];
}

export interface NavMenu {
  label: string;
  /** The underlined letter, lower case — `assignMnemonics`. */
  mnemonic?: string;
  items: NavItem[];
}

export interface MenuNav {
  /** The active title, or -1 when the bar is not in use. */
  title: number;
  /** The open levels below that title — see the header. */
  path: number[];
}

/** The bar not in use: nothing open, nothing active. */
export const IDLE: MenuNav = { title: -1, path: [] };

export type MenuEffect =
  /** Run the row at `path` in menu `title` — exactly what a click on it does. */
  | { kind: "run"; title: number; path: number[] }
  /** Leave the bar. `restore` gives focus back to where it was before the bar was entered. */
  | { kind: "exit"; restore: boolean };

export interface NavResult {
  nav: MenuNav;
  effect?: MenuEffect;
  /** The key meant something here: the caller should `preventDefault` and stop it travelling on. */
  handled: boolean;
}

/** Can this row take focus? */
export function selectable(item: NavItem | undefined): boolean {
  return !!item && !item.separator && item.enabled;
}

/**
 * The next selectable row from `from` in direction `dir`, wrapping. `from` -1 means "from outside the
 * list": `+1` gives the first selectable row and `-1` the last. -1 when nothing is selectable.
 */
export function step(items: NavItem[], from: number, dir: 1 | -1): number {
  const n = items.length;
  if (n === 0) return -1;
  let i = from < 0 ? (dir > 0 ? -1 : n) : from;
  for (let k = 0; k < n; k++) {
    i = (((i + dir) % n) + n) % n;
    if (selectable(items[i])) return i;
  }
  return -1;
}

/** The rows of open level `depth` (0 = the dropdown). */
export function levelItems(menus: NavMenu[], nav: MenuNav, depth: number): NavItem[] {
  let items = menus[nav.title]?.items ?? [];
  for (let d = 0; d < depth; d++) items = items[nav.path[d]]?.items ?? [];
  return items;
}

/** The row at `path` in menu `title`, or undefined. */
export function itemAt(menus: NavMenu[], title: number, path: number[]): NavItem | undefined {
  let items = menus[title]?.items ?? [];
  let item: NavItem | undefined;
  for (const i of path) {
    item = items[i];
    items = item?.items ?? [];
  }
  return item;
}

const opensSubmenu = (item: NavItem | undefined): boolean => selectable(item) && !!item?.items?.length;

/** Open menu `title` with its first (or last) selectable row active. */
export function openMenu(menus: NavMenu[], title: number, dir: 1 | -1 = 1): MenuNav {
  return { title, path: [step(menus[title]?.items ?? [], -1, dir)] };
}

/** The menu whose mnemonic is `ch`, or -1. */
export function mnemonicIndex(menus: NavMenu[], ch: string): number {
  const c = ch.toLowerCase();
  return c.length === 1 ? menus.findIndex((m) => m.mnemonic === c) : -1;
}

/**
 * The underlined letter of each label: the first letter of the label that no earlier label has
 * taken. Returns the INDEX into each label, or -1 when every letter is taken.
 *
 * ⚠ Assigned over the FULL list of menus, not the visible one, so hiding a menu with a workspace
 * profile never moves another menu's letter — a mnemonic that changes with the layout is one a
 * person cannot learn.
 */
export function assignMnemonics(labels: string[]): number[] {
  const taken = new Set<string>();
  return labels.map((label) => {
    for (let i = 0; i < label.length; i++) {
      const c = label[i].toLowerCase();
      if (!/[a-z0-9]/.test(c) || taken.has(c)) continue;
      taken.add(c);
      return i;
    }
    return -1;
  });
}

const unhandled = (nav: MenuNav): NavResult => ({ nav, handled: false });

/**
 * One keystroke, by its `KeyboardEvent.key`. The caller has already dropped chords carrying `Ctrl`,
 * `Alt` or `Meta` — those are the registry's, and the bar does not read them.
 */
export function menuKey(menus: NavMenu[], nav: MenuNav, key: string): NavResult {
  const n = menus.length;
  const t = nav.title;
  if (t < 0 || t >= n) return unhandled(nav);
  const prev = (t - 1 + n) % n;
  const next = (t + 1) % n;

  if (key === "Tab") return { nav: IDLE, effect: { kind: "exit", restore: false }, handled: false };

  // ── A title has focus; no menu is open. ──
  if (nav.path.length === 0) {
    switch (key) {
      case "ArrowLeft":
        return { nav: { title: prev, path: [] }, handled: true };
      case "ArrowRight":
        return { nav: { title: next, path: [] }, handled: true };
      case "Home":
        return { nav: { title: 0, path: [] }, handled: true };
      case "End":
        return { nav: { title: n - 1, path: [] }, handled: true };
      case "ArrowDown":
      case "Enter":
      case " ":
        return { nav: openMenu(menus, t, 1), handled: true };
      case "ArrowUp":
        return { nav: openMenu(menus, t, -1), handled: true };
      case "Escape":
        return { nav: IDLE, effect: { kind: "exit", restore: true }, handled: true };
      default: {
        // The underlined letter of a title, pressed with the bar active.
        const m = mnemonicIndex(menus, key);
        return m < 0 ? unhandled(nav) : { nav: openMenu(menus, m, 1), handled: true };
      }
    }
  }

  // ── A menu is open. ──
  const depth = nav.path.length - 1;
  const items = levelItems(menus, nav, depth);
  const cur = nav.path[depth];
  const at = (i: number): MenuNav => (i < 0 ? nav : { title: t, path: [...nav.path.slice(0, depth), i] });

  switch (key) {
    case "ArrowDown":
      return { nav: at(step(items, cur, 1)), handled: true };
    case "ArrowUp":
      return { nav: at(step(items, cur, -1)), handled: true };
    case "Home":
      return { nav: at(step(items, -1, 1)), handled: true };
    case "End":
      return { nav: at(step(items, -1, -1)), handled: true };
    case "ArrowRight": {
      const item = items[cur];
      if (opensSubmenu(item)) return { nav: { title: t, path: [...nav.path, step(item!.items!, -1, 1)] }, handled: true };
      return { nav: openMenu(menus, next, 1), handled: true };
    }
    case "ArrowLeft":
      if (depth > 0) return { nav: { title: t, path: nav.path.slice(0, -1) }, handled: true };
      return { nav: openMenu(menus, prev, 1), handled: true };
    case "Enter":
    case " ": {
      const item = items[cur];
      if (!selectable(item)) return { nav, handled: true };
      if (opensSubmenu(item)) return { nav: { title: t, path: [...nav.path, step(item!.items!, -1, 1)] }, handled: true };
      return { nav: IDLE, effect: { kind: "run", title: t, path: nav.path.slice() }, handled: true };
    }
    case "Escape":
      if (depth > 0) return { nav: { title: t, path: nav.path.slice(0, -1) }, handled: true };
      return { nav: { title: t, path: [] }, handled: true };
    default: {
      // Type-ahead: the next selectable row in this level that starts with the letter.
      if (key.length !== 1 || key === " ") return unhandled(nav);
      const c = key.toLowerCase();
      const len = items.length;
      for (let k = 1; k <= len; k++) {
        const i = (((cur < 0 ? -1 : cur) + k) % len + len) % len;
        if (selectable(items[i]) && items[i].label.trim().toLowerCase().startsWith(c)) return { nav: at(i), handled: true };
      }
      return { nav, handled: true };
    }
  }
}

/**
 * The pointer entered row `index` at open level `depth`. It becomes the active row there, anything
 * deeper closes, and a parent row opens its submenu with nothing in it active yet — the hover
 * behaviour the bar always had, now held in the same state the keyboard moves.
 */
export function hoverItem(nav: MenuNav, depth: number, index: number, item: NavItem): MenuNav {
  if (nav.title < 0) return nav;
  const path = [...nav.path.slice(0, depth), index];
  return { title: nav.title, path: opensSubmenu(item) ? [...path, -1] : path };
}

/** The pointer left row `index` at `depth`: a submenu it had open closes, as it always did. */
export function leaveItem(nav: MenuNav, depth: number, index: number): MenuNav {
  if (nav.path[depth] !== index || nav.path.length <= depth + 1) return nav;
  return { title: nav.title, path: nav.path.slice(0, depth + 1) };
}

/**
 * Where keyboard focus belongs: the title (`item` null), or the row at `item`. A level open with
 * nothing active in it leaves focus on whatever opened it.
 */
export function focusTarget(nav: MenuNav): { title: number; item: number[] | null } | null {
  if (nav.title < 0) return null;
  for (let d = nav.path.length - 1; d >= 0; d--) {
    if (nav.path[d] >= 0) return { title: nav.title, item: nav.path.slice(0, d + 1) };
  }
  return { title: nav.title, item: null };
}

/** The parts of a `KeyboardEvent` the window-level chords read. */
export interface KeyLike {
  key: string;
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/**
 * The two ways INTO the bar from anywhere in the window, other than a bare `Alt`:
 * `F10` alone toggles it; `Alt`+letter opens the menu with that underlined letter.
 *
 * ⚠ `Alt`+letter only with NO other modifier: `Alt`+`Shift`+`D` is *Describe the selection*,
 * `Ctrl`+`Alt`+`M` adds a comment, and `Ctrl`+`Alt` is also how Windows reports AltGr — the key a
 * German or Polish keyboard types `@` and `ł` with. ⚠ And never on macOS, where Option+letter TYPES
 * (`é`, `ƒ`, `ß`) and a Mac's menus live in the system bar.
 * ⚠ Shift+`F10` is the context-menu key on Windows and Linux, so it is not `F10`.
 */
export function barChord(e: KeyLike, mac: boolean): { kind: "toggle" } | { kind: "mnemonic"; letter: string } | null {
  if (e.key === "F10" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) return { kind: "toggle" };
  if (mac || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  // ⚠ The character first, the physical key as the fallback: with Alt held some layouts report a
  // dead key or a symbol in `key`, and `code` still says which letter was pressed.
  if (/^[a-z0-9]$/i.test(e.key)) return { kind: "mnemonic", letter: e.key.toLowerCase() };
  if (e.code && /^Key[A-Z]$/.test(e.code)) return { kind: "mnemonic", letter: e.code.slice(3).toLowerCase() };
  return null;
}

/**
 * A BARE `Alt` — pressed and released with nothing else in between — toggles the bar, as on every
 * Windows and Linux desktop. Recognised by what did NOT happen: any other key pressed while `Alt`
 * is down (`Alt`+`←` collapses a row), a pointer press (`Alt`-drag of the fill handle), a wheel
 * turn, or the window losing focus (`Alt`+`Tab`) makes the release mean nothing.
 *
 * ⚠ Not on macOS: Option alone is a modifier there and nothing else, and the desktop build's
 * menus are in the system bar.
 */
export function bareAltTracker(mac: boolean) {
  let armed = false;
  return {
    /** Every keydown. Returns whether a bare `Alt` is now pending. */
    down(e: KeyLike): boolean {
      armed = e.key === "Alt" && !mac && !e.ctrlKey && !e.metaKey && !e.shiftKey;
      return armed;
    },
    /** Every keyup. Returns true exactly when this release completes a bare `Alt`. */
    up(e: KeyLike): boolean {
      if (e.key !== "Alt") return false;
      const fire = armed;
      armed = false;
      return fire;
    },
    /** A pointer press, a wheel turn, the window losing focus. */
    disarm(): void {
      armed = false;
    },
  };
}
