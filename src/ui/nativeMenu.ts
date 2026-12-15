import { useSyncExternalStore } from "react";
import { hasTauri } from "../ipc/commands";
import type { Item, Menu } from "./MenuBar";

/**
 * The macOS SYSTEM menu bar — the same tree the in-window bar draws, rendered by the OS.
 *
 * ## ⛔⛔ ONE DEFINITION. THIS MODULE DECLARES NO MENUS.
 *
 * It takes what `visibleMenuTree()` already produced for the in-window bar, flattens it to
 * something Rust can render, and sends it. **Nothing here names a menu, an item or a shortcut**,
 * and `appmenu.rs` does not either — it builds from what it is handed. A second declaration is the
 * defect this family keeps paying for: Redline's `toolList.ts` advertised a Stamp shortcut its
 * keymap did not bind, because the two lists were written twice and drifted.
 *
 * ▶ So the system bar hides exactly what the in-window bar hides — a workspace profile's hidden
 * menus, §18.3's "a hidden panel hides its menu too", unbuilt items on a release channel — because
 * all of that happened before this module saw the tree.
 *
 * ## ⚠ THE ACTION NEVER LEAVES THE FRONTEND
 *
 * Rust echoes back the ID of whatever was chosen and nothing more. Dispatching belongs to the
 * conductor, which is where every other surface dispatches, and a menu that invoked actions from
 * Rust would be a second door into the registry with its own idea of what is permitted.
 *
 * ⚠ **macOS only, gated at the CALL SITE.** The Rust module compiles everywhere — `generate_handler!`
 * does not accept `#[cfg]` on its entries, so a platform-gated module is a build error rather than
 * a smaller binary. Windows and Linux keep the in-window bar, which is their convention.
 */

/** What Rust is handed. ⚠ Ids are POSITIONAL, so nothing has to agree about naming. */
export interface NativeItem {
  /** `m0.i3.i1` — the path through the tree. Echoed back verbatim when chosen. */
  id: string;
  label: string;
  /** Absent for a separator; present and possibly empty for a submenu. */
  items?: NativeItem[];
  /** ⚠ A submenu or a disabled row still appears; only a live row is selectable. */
  enabled: boolean;
}

/**
 * Flatten one menu tree into the native shape.
 *
 * ⚠⚠ **A ROW WITH NO ACTION AND NO CHILDREN IS DISABLED, NOT DROPPED.** `MENUS` uses
 * `{action: null}` for separators and for headings like "Open Recent" before its list arrives;
 * dropping them would silently restructure the menu, and a macOS user would get a bar subtly
 * unlike the one every screenshot and every other platform shows.
 *
 * ⚠ Ids are derived from POSITION rather than from the action name, because an item can legitimately
 * repeat an action (the same command in two menus) and because a separator has no name at all. The
 * echo is matched back against this same tree, so position is the only thing both sides can agree on.
 */
export function toNative(menus: Menu[]): NativeItem[] {
  const item = (it: Item, id: string): NativeItem => {
    const children = it.items?.map((c, i) => item(c, `${id}.i${i}`));
    return {
      id,
      label: it.label ?? "",
      ...(children ? { items: children } : {}),
      enabled: it.action !== null || (children?.length ?? 0) > 0,
    };
  };
  return menus.map((m, mi) => ({
    id: `m${mi}`,
    label: m.label,
    items: m.items.map((it, i) => item(it, `m${mi}.i${i}`)),
    enabled: true,
  }));
}

/** Find the `Item` a native id refers to, or null. ⚠ The inverse of `toNative`'s positional ids. */
export function itemForId(menus: Menu[], id: string): Item | null {
  const parts = id.split(".");
  const mi = Number(parts[0]?.replace(/^m/, ""));
  const menu = menus[mi];
  if (!menu || !Number.isInteger(mi)) return null;
  let items: Item[] | undefined = menu.items;
  let found: Item | null = null;
  for (const part of parts.slice(1)) {
    const i = Number(part.replace(/^i/, ""));
    if (!items || !Number.isInteger(i)) return null;
    found = items[i] ?? null;
    if (!found) return null;
    items = found.items;
  }
  return found;
}

/**
 * The echo: Rust sends back the id of whatever was chosen, and this hands the item to `run` — the
 * SAME `run()` the in-window bar calls, so a native click and a mouse click are one code path, and
 * the items that open a surface (`openMenuSurface`) open it from the system bar too.
 * ⚠ Out of `MenuBar`'s effect so it can be driven headlessly; returns the item it ran, or null.
 */
export function nativeEcho(menus: Menu[], id: string, run: (item: Item) => unknown): Item | null {
  const item = itemForId(menus, id);
  if (item) void run(item);
  return item;
}

/**
 * Hand the tree to the shell. Resolves false when there is no shell to hand it to.
 *
 * ⚠ Called on EVERY change of the tree, not once at startup: a workspace profile can hide a menu
 * and the recent-files list changes as files are opened. A bar built once would be right until the
 * first time somebody did anything.
 */
export async function setNativeMenu(menus: Menu[]): Promise<boolean> {
  if (!hasTauri()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("set_app_menu", { menus: toNative(menus) });
    setInstalled(true);
    return true;
  } catch {
    /*
     * ⚠⚠ A FAILED CALL MUST LEAVE THE IN-WINDOW BAR SHOWING. Swallowed on purpose: the caller's
     * only use for the answer is whether to draw its own menu titles, and the alternative to
     * drawing them is an application with NO menus anywhere.
     */
    setInstalled(false);
    return false;
  }
}

/*
 * ## ⛔⛔ WHETHER THE NATIVE BAR IS *INSTALLED* — NOT WHETHER THIS IS A MAC
 *
 * The first version of this gated the in-window menu titles on the PLATFORM. Redline caught it, and
 * the failure it avoids is worse than the bug it fixes: if `set_app_menu` ever fails — a Tauri
 * version change, a menu API refusal, a permission — a platform-only condition leaves a macOS build
 * with **no menus at all, anywhere**. Two menu bars is a blemish; none is an unusable application.
 *
 * ▶ So the flag flips true only after the call has actually SUCCEEDED, and the in-window titles
 * stay until it does. ⚠ It also flips BACK on a later failure, because the menu is re-sent whenever
 * the tree changes and a call that starts failing must restore the fallback rather than leave the
 * window with nothing.
 */
let installed = false;
const listeners = new Set<() => void>();

function setInstalled(v: boolean): void {
  if (installed === v) return;
  installed = v;
  for (const l of listeners) l();
}

/** ⚠ For tests and probes only — the real value is set by {@link setNativeMenu}. */
export function resetNativeMenuInstalled(): void {
  setInstalled(false);
}

export function nativeMenuInstalled(): boolean {
  return installed;
}

export function subscribeNativeMenu(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/**
 * Is this the platform whose menus belong in the system bar?
 *
 * ⚠⚠ **macOS ONLY, AND THE GATE IS HERE — at the CALL SITE, not around the Rust module.**
 * `generate_handler!` rejects `#[cfg]` on its entries, so a platform-gated module is a build error
 * on Windows and Linux rather than a smaller binary. `appmenu.rs` therefore compiles everywhere and
 * this decides whether it is ever asked to do anything.
 *
 * ⚠ Windows and Linux keep the in-window bar deliberately: it is their convention, and a system bar
 * there would move commands somewhere those users do not look.
 *
 * ⚠ `navigator.userAgent` rather than Tauri's `platform()`: the latter is async and this is asked
 * during render, and the answer cannot change while the process runs. ⚠ A browser on a Mac answers
 * true and is then stopped by `hasTauri()` in `setNativeMenu` — two cheap checks rather than one
 * clever one.
 */
export function wantsNativeMenu(ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return /Mac OS X|Macintosh/i.test(ua);
}

/**
 * Is the system menu bar carrying this app's menus right now?
 *
 * ⚠ A HOOK over the module flag rather than component state, because two places need the same
 * answer — `MenuBar` (whether to draw its titles) and `App` (how tall that row should be) — and a
 * second copy of "is it installed" is how they come to disagree by a render.
 */
export function useNativeMenuBar(): boolean {
  return useSyncExternalStore(subscribeNativeMenu, nativeMenuInstalled, () => false);
}

// ⚠ A probe handle, dev builds only, like `__sqNotice`: `installed` is module state, so importing this
//   module from a page after a hot update gives a SECOND copy the bar is not listening to.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqNativeMenu?: { setNativeMenu: typeof setNativeMenu } }).__sqNativeMenu = { setNativeMenu };
}
