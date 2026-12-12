import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  itemForId,
  nativeEcho,
  nativeMenuInstalled,
  resetNativeMenuInstalled,
  setNativeMenu,
  subscribeNativeMenu,
  toNative,
  wantsNativeMenu,
} from "./nativeMenu";
import { MENUS, MENU_SURFACE, openMenuSurface, visibleMenuTree, withBuiltOnly, withVisiblePanels, type Item, type Menu } from "./MenuBar";
import { useColumnDialogStore } from "../state/columnDialogStore";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");

/** ⚠ The rail's full shape — `width` and `open` are required, so a partial literal will not do. */
const RAIL = { hidden: [] as string[], order: [] as string[], width: 240, open: null as string | null };
const railHiding = (...hidden: string[]) => ({ ...RAIL, hidden });
const VIS = { hidden: [] as string[], order: [] as string[] };

/**
 * THE macOS SYSTEM MENU BAR — and the only claim worth making headlessly is that it cannot DRIFT.
 *
 * ## ⚠⚠ WHAT THIS FILE CANNOT DO
 *
 * It cannot open a menu. Whether the bar looks right, whether Tauri's stock File/Edit/View/Window
 * /Help are gone, and whether clicking an item fires its action are answered by a human on a Mac —
 * Redline builds it unsigned from a pushed ref and a person looks once. **That run answers "does it
 * work"; this file answers "is it the same menu".** Neither substitutes for the other, and a test
 * that implied otherwise would be the more dangerous of the two.
 */

test("⛔⛔ THE NATIVE TREE IS THE RENDERED TREE — not `MENUS`, and not a second filter", () => {
  /*
   * The in-window bar renders `visibleMenuTree(...)`. If the native bar serialised `MENUS` instead,
   * it would show unbuilt items on a release channel, panels that are not docked, and menus a
   * workspace profile hides — a second renderer with its own idea of what exists, which is the
   * two-copies defect this family keeps paying for.
   */
  const rendered = visibleMenuTree([], RAIL, VIS);
  const native = toNative(rendered);

  assert.equal(native.length, rendered.length, "every visible menu reaches the system bar");
  assert.deepEqual(
    native.map((m) => m.label),
    rendered.map((m) => m.label),
    "and in the same order, with the same labels",
  );

  /*
   * ⚠⚠ THE KNOWN NEGATIVE, and it is what makes the equality above mean anything. `MENUS` is the
   * UNFILTERED list — if the two were the same length, this test would pass against a native bar
   * built from the wrong source. On a beta channel `withBuiltOnly` keeps dev items, so the
   * difference that proves the filters ran is the PANEL one.
   */
  const unfiltered = MENUS;
  const filteredHard = visibleMenuTree([], railHiding("rules"), { hidden: ["view"], order: [] });
  assert.ok(
    filteredHard.length < unfiltered.length,
    "hiding a menu and a panel must remove menus, or the filters are not running at all",
  );
  assert.ok(
    !filteredHard.some((m) => m.label.toLowerCase() === "view"),
    "a workspace profile hiding the View menu must hide it in the system bar too",
  );
});

test("⛔⛔ A ROW WITH NO ACTION IS DISABLED, NEVER DROPPED", () => {
  /*
   * `MENUS` uses `{action: null}` for separators and for headings like "Open Recent" before its
   * list arrives. Dropping them would silently restructure the menu, and a macOS user would get a
   * bar subtly unlike the one every screenshot and every other platform shows.
   */
  const tree: Menu[] = [
    {
      label: "File",
      items: [
        { action: "file.new", label: "New" },
        { action: null, label: undefined },
        { action: null, label: "Open Recent", items: [{ action: "file.listRecent", label: "(none yet)" }] },
      ],
    },
  ];
  const [file] = toNative(tree);
  assert.equal(file.items?.length, 3, "nothing is dropped");
  assert.equal(file.items?.[0].enabled, true, "a real command is live");
  assert.equal(file.items?.[1].enabled, false, "a separator is not selectable");
  assert.equal(file.items?.[1].label, "", "and carries no label, which is how Rust knows it is one");
  assert.equal(file.items?.[2].enabled, true, "a heading WITH children is live — it opens a submenu");
  assert.equal(file.items?.[2].items?.length, 1);
});

test("⛔⛔ AN ECHOED ID RESOLVES BACK TO THE ITEM THAT SENT IT", () => {
  /*
   * Rust returns an id and nothing else — the action never leaves the frontend. So the id must
   * round-trip: `toNative` assigns it, `itemForId` finds it again in the same tree.
   *
   * ⚠ Ids are POSITIONAL rather than the action name, because an item may legitimately repeat an
   * action (the same command in two menus) and a separator has no name at all. Position is the only
   * thing both sides can agree on without either declaring anything.
   */
  const rendered = visibleMenuTree([], RAIL, VIS);
  const native = toNative(rendered);

  let checked = 0;
  const walk = (items: typeof native): void => {
    for (const n of items) {
      if (n.items) {
        walk(n.items);
        continue;
      }
      const back = itemForId(rendered, n.id);
      assert.ok(back, `id ${n.id} (${n.label}) resolved to nothing`);
      assert.equal(back?.label ?? "", n.label, `id ${n.id} resolved to a different row`);
      checked += 1;
    }
  };
  walk(native);
  assert.ok(checked > 40, `expected the real menu tree, only walked ${checked} leaves`);

  // ⚠ And a nonsense id resolves to nothing rather than to whatever is first.
  assert.equal(itemForId(rendered, "m999"), null);
  assert.equal(itemForId(rendered, "m0.i999"), null);
  assert.equal(itemForId(rendered, "nonsense"), null);
});

test("⛔⛔ NOTHING ELSE DECLARES A MENU — Rust builds only what it is handed", () => {
  /*
   * The whole design rests on one definition. `appmenu.rs` must not name a command, a label or a
   * shortcut: Redline's `toolList.ts` advertised a Stamp shortcut its keymap never bound, because
   * the two lists were written twice and drifted.
   */
  const rs = read("src-tauri/src/appmenu.rs").replace(/^\s*\/\/.*$/gm, "");
  for (const word of ["File", "Edit", "View", "Window", "Help", "Schedule"]) {
    assert.ok(!new RegExp(`"${word}"`).test(rs), `appmenu.rs names the ${word} menu — it must build only what it is handed`);
  }
  assert.doesNotMatch(rs, /"[a-z]+\.[a-zA-Z]+"/, "appmenu.rs must not name a conductor action");
  assert.match(rs, /menus: Vec<NativeItem>/, "the tree arrives as an argument");

  // ⚠ And the echo carries the id ALONE. A payload with an action name would put dispatch in Rust.
  assert.match(rs, /emit\("native-menu", event\.id\(\)/);
});

test("⛔⛔ THE PLATFORM GATE IS AT THE CALL SITE, NOT AROUND THE RUST MODULE", () => {
  /*
   * `generate_handler!` rejects `#[cfg]` on its entries, so gating the module is a build error on
   * Windows and Linux rather than a smaller binary. Redline hit this; taking their note saved it.
   */
  const rs = read("src-tauri/src/appmenu.rs");
  assert.doesNotMatch(rs, /#\[cfg\(target_os/, "the module must compile on every platform");

  const lib = read("src-tauri/src/lib.rs");
  assert.match(lib, /appmenu::set_app_menu/, "and be registered unconditionally");

  // ⚠ macOS only, decided in the frontend.
  assert.equal(wantsNativeMenu("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), true);
  assert.equal(wantsNativeMenu("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), false);
  assert.equal(wantsNativeMenu("Mozilla/5.0 (X11; Linux x86_64)"), false);
  assert.equal(wantsNativeMenu(""), false, "an unknown platform keeps the in-window bar");

  // ⚠ And the browser is stopped a second time, because a Mac browser answers true above.
  const ts = read("src/ui/nativeMenu.ts");
  assert.match(ts, /export async function setNativeMenu[\s\S]{0,160}if \(!hasTauri\(\)\) return false;/);
});

test("⚠ the transforms the rendered tree depends on are still the ones being applied", () => {
  /*
   * ⚠⚠ A CONTROL FOR THE EQUALITY AT THE TOP. `visibleMenuTree` composes three transforms and a
   * filter; if one were dropped, the native and in-window trees would still MATCH each other — they
   * call the same function — and both would be wrong. So the transforms are exercised directly.
   */
  const withPanels = withVisiblePanels(MENUS, railHiding("rules"));
  assert.notDeepEqual(withPanels, MENUS, "hiding a panel must change the tree");

  /*
   * ⚠ `dev` against `beta`, NOT `release` against `beta` — measured rather than assumed. The first
   * version of this control compared release to beta and failed: `withBuiltOnly` shows planned
   * items on DEV ONLY, so beta, rc and release are byte-identical (13,613) and dev is larger
   * (14,392). The assertion I reached for first would have "passed" only by being deleted.
   */
  const dev = withBuiltOnly(MENUS, "dev");
  const beta = withBuiltOnly(MENUS, "beta");
  assert.ok(
    JSON.stringify(beta).length < JSON.stringify(dev).length,
    "a shipped channel must drop the planned items a dev build shows",
  );
});

test("⛔⛔ THE IN-WINDOW TITLES ARE GATED ON *INSTALLED*, NOT ON THE PLATFORM", () => {
  /*
   * ## THE BUG THE FIRST VERSION HAD, AND WHY IT IS WORSE THAN THE ONE IT FIXED
   *
   * The duplicate-bar fix originally keyed on `wantsNativeMenu()` — is this a Mac. Redline caught
   * it. If `set_app_menu` ever fails (a Tauri version change, a menu API refusal), a platform-only
   * condition leaves a macOS build with **no menus at all, anywhere**.
   *
   * ⚠⚠ Two menu bars is a blemish. None is an unusable application. The gate must therefore be the
   * OUTCOME of the call, not a fact about the operating system — and it must flip BACK on a later
   * failure, because the menu is re-sent whenever the tree changes.
   */
  const bar = read("src/ui/MenuBar.tsx");
  const code = bar.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
  // ⚠ Since keyboard navigation (2026-10-02) the titles sit inside a `role="menubar"` element, and
  // the gate moved OUT one level to cover that element too — an empty menubar on a Mac would announce
  // a menu bar with nothing in it. Same flag, same place in the tree; both shapes are the gate.
  assert.match(
    code,
    /\{!nativeMenuBar && (?:menus\.map\(|\(\s*<div\s[^>]*?role="menubar"[\s\S]*?\{menus\.map\()/,
    "the titles are gated on the installed flag",
  );
  assert.doesNotMatch(code, /wantsNativeMenu\(\) && menus|!wantsNativeMenu\(\) && menus/, "never on the platform");
  assert.match(code, /const nativeMenuBar = useNativeMenuBar\(\)/);

  /*
   * ⚠ And the ROW survives. Hiding it would take the theme and profile pickers with it, and macOS
   * has nowhere else to put them: the next row down is `render/Toolbar`, and `architecture.test.ts`
   * gives `render` no `ui`.
   */
  const app = read("src/ui/App.tsx");
  assert.match(app, /<ShellControls home="shell" \/>/, "the shell controls are still rendered");

  /*
   * ⚠ Windows and Linux keep their layout. The space saved is the near-empty row macOS is left
   * with; on the others that row still carries the menus, so moving these would relocate two
   * controls and save nothing — a visible change to a layout nobody complained about.
   */


  /* ⚠ Where they LIVE is asserted in its own test below — this one is about the menu titles. */
});

test("⛔⛔ A FAILED set_app_menu LEAVES THE IN-WINDOW MENUS SHOWING", async () => {
  /*
   * The behaviour the gate exists for, exercised rather than asserted from the source: a call that
   * throws must leave `installed` false, so `MenuBar` keeps drawing its titles.
   */
  const { nativeMenuInstalled, resetNativeMenuInstalled } = await import("./nativeMenu");
  resetNativeMenuInstalled();
  assert.equal(nativeMenuInstalled(), false, "nothing is installed until a call succeeds");

  // ⚠ In this environment there is no Tauri, so `setNativeMenu` returns false without invoking —
  // which is the same answer a failure gives, and the same answer the fallback needs.
  const { setNativeMenu } = await import("./nativeMenu");
  assert.equal(await setNativeMenu(visibleMenuTree([], RAIL, VIS)), false);
  assert.equal(nativeMenuInstalled(), false, "a browser build must never report an installed bar");
});

test("⚠ the tree is only re-sent when its CONTENT changes", () => {
  /*
   * ⚠ Redline's note: the sync runs on every render of the menu bar, and rebuilding an NSMenu per
   * keystroke flickers and burns the main thread. The effect is therefore keyed on a stable
   * SERIALISATION of the tree rather than on the array, which is a new object every render.
   */
  const bar = read("src/ui/MenuBar.tsx");
  assert.match(bar, /const nativeTree = .*JSON\.stringify\(toNative\(menus\)\)/, "keyed on content");
  assert.match(bar, /\}, \[nativeTree\]\);/, "and only on content");

  // ⚠ Same tree in, same key out — otherwise the memo does nothing and every render re-sends.
  const a = JSON.stringify(toNative(visibleMenuTree([], RAIL, VIS)));
  const b = JSON.stringify(toNative(visibleMenuTree([], RAIL, VIS)));
  assert.equal(a, b, "the serialisation must be stable across calls");

  // ⚠ And a real change must change it, or nothing would ever be re-sent.
  const changed = JSON.stringify(toNative(visibleMenuTree([{ path: "/x/p.amsq", name: "p.amsq" }], RAIL, VIS)));
  assert.notEqual(a, changed, "a new recent file must re-send the tree");
});

test("⛔⛔ THE CONTROLS HAVE ONE HOME PER PLATFORM, AND IT NEVER UNMOUNTS", () => {
  /*
   * ## WHY THE STATUS BAR AND NOT THE LINE ASKED FOR
   *
   * He asked twice for them on the row below. That row is the SCHEDULE's toolbar — and dockview's
   * default renderer is `onlyWhenVisible` (`dockviewComponent.js:472`, and this app sets no
   * `defaultRenderer`), so that panel unmounts when you change to the Board or Calendar tab. The
   * controls would have jumped between rows on a tab change. **Whether they would pop between the two
   * was asked before anyone had looked, and they would have.**
   *
   * ▶ The status bar is shell-level and always mounted, so they never move — and the top row is
   * then gone entirely on macOS, which saves more than the row below would have.
   */
  const bar = read("src/ui/StatusBar.tsx");
  assert.match(bar, /<ShellControls home="status" \/>/, "the status bar is the macOS home");

  const app = read("src/ui/App.tsx");
  assert.match(app, /<ShellControls home="shell" \/>/, "and the top row is the home elsewhere");

  /*
   * ⚠⚠ ONE DECLARATION. Both call sites render the same component and it renders in exactly one of
   * them; a copy in each would drift the first time one gained a prop.
   */
  const shell = read("src/ui/ShellControls.tsx");
  assert.equal((shell.match(/<ThemeSelect \/>/g) ?? []).length, 1);
  assert.equal((shell.match(/<ProfileSelect \/>/g) ?? []).length, 1);
  for (const f of ["src/ui/App.tsx", "src/ui/StatusBar.tsx", "src/render/Toolbar.tsx"]) {
    assert.doesNotMatch(read(f), /<ThemeSelect \/>|<ProfileSelect \/>/, `${f} must not declare its own copy`);
  }
  assert.match(shell, /home !== \(nativeMenuBar \? "status" : "shell"\)/, "one flag picks the home");
});

test("⛔⛔ THE TOP ROW IS GONE ON macOS, AND THE SLOT MACHINERY WITH IT", () => {
  /*
   * ⚠ The row is UNMOUNTED now, which an earlier version could not do: it portalled the controls
   * into the schedule's toolbar from inside itself, so removing it would have unmounted the thing
   * doing the portalling. With the controls in the status bar there is nothing left to strand.
   *
   * ⚠⚠ And the abandoned slot is DELETED, not left behind a flag. Disabled machinery wired to
   * nothing is the defect §18.2 names, and this repo has spent the week finding guards that could
   * never fire — a mechanism that is never reached is the same thing with a nicer name.
   */
  const app = read("src/ui/App.tsx");
  // ⚠ A ternary since 2026-10-03: the ROW goes, the MenuBar component stays (see the test below).
  assert.match(app, /\{nativeMenuBar \? \([\s\S]*?\) : \(\s*<div\s+className="menubar"/, "the row is not rendered when the system bar has the menus");
  assert.doesNotMatch(app, /stripEmpty|useSlot|--strip-h/, "no leftovers from the slot version");

  for (const gone of ["src/model/shellSlots.ts"]) {
    assert.throws(() => read(gone), `${gone} should have been deleted`);
  }
  assert.doesNotMatch(read("src/render/Toolbar.tsx"), /shell-controls-slot|setShellControlsSlot/, "the toolbar published slot is gone");
  assert.doesNotMatch(read("src/ui/ShellControls.tsx"), /createPortal/, "and the portal with it");
});

/* -- 2026-09-17: the one survivor of four ---------------------------------- */

/**
 * ⛔⛔ THE FLAG THAT DECIDES WHETHER macOS DRAWS TWO MENU BARS.
 *
 * `setInstalled`'s guard — `if (installed === v) return;` — survived the sweep as
 * `!==`. Inverted, the early return fires whenever the value CHANGES, so
 * `installed` never moves off `false` while the listeners are notified anyway.
 *
 * ▶ What a person sees: `set_app_menu` succeeds, the system bar fills with this
 * app's menus, and `useNativeMenuBar()` keeps answering false — so `MenuBar`
 * draws its titles, `App` keeps the row's height, and the Mac has **both bars at
 * once**. The comment above the flag weighs exactly this trade and rules that two
 * bars is a blemish and none is unusable; the mutant delivers the blemish
 * permanently, on every successful install.
 *
 * ## ⚠⚠ Why this needed a faked shell rather than being filed `unmounted`
 *
 * Nothing above this line can reach the flag: it only moves when `setNativeMenu`
 * runs, and that returns early without a Tauri global. **So the whole
 * installed/subscribe/`useSyncExternalStore` mechanism — three components read it
 * — had no behavioural test at all**, and the one mutant that reached it was the
 * sweep telling us so. `__TAURI_INTERNALS__.invoke` is the documented seam the
 * real client calls through, so stubbing it exercises the actual code path
 * including `toNative` and the `await import`, not a re-implementation of them.
 */
test("⛔⛔ A SUCCESSFUL INSTALL FLIPS THE FLAG, AND THE SUBSCRIBERS HEAR IT", async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const hadWindow = "window" in g;
  const sent: unknown[] = [];
  g.window = globalThis;
  g.__TAURI_INTERNALS__ = {
    invoke: async (_cmd: string, args: unknown) => { sent.push(args); return null; },
    transformCallback: (cb: unknown) => cb,
  };
  let notified = 0;
  const unsubscribe = subscribeNativeMenu(() => { notified += 1; });
  try {
    resetNativeMenuInstalled();
    assert.equal(nativeMenuInstalled(), false, "the control: it starts uninstalled");
    const before = notified;

    const menus = visibleMenuTree([], RAIL, VIS);
    assert.equal(await setNativeMenu(menus), true, "the stubbed shell accepted the tree");
    assert.equal(sent.length, 1, "and it went through the real invoke path, once");

    assert.equal(nativeMenuInstalled(), true, "⛔ the flag did not move — macOS would draw BOTH bars");
    assert.equal(notified, before + 1, "⛔ and the subscribers were not told, so the row would not re-render");

    /*
     * ⚠ THE OTHER HALF OF THE SAME GUARD, and the reason it is written as `===`
     * rather than left out: the menu is re-sent on EVERY change of the tree, so an
     * unconditional notify would re-render three components on every recent-file
     * and every panel toggle.
     */
    const steady = notified;
    assert.equal(await setNativeMenu(menus), true);
    assert.equal(nativeMenuInstalled(), true, "still installed");
    assert.equal(notified, steady, "⚠ a second identical install notified nobody");

    /*
     * ⛔ AND IT MUST FALL BACK. A call that starts failing has to restore the
     * in-window bar — the failure the comment above the flag calls unusable.
     */
    g.__TAURI_INTERNALS__ = {
      invoke: async () => { throw new Error("set_app_menu refused"); },
      transformCallback: (cb: unknown) => cb,
    };
    assert.equal(await setNativeMenu(menus), false, "a refusing shell reports failure rather than throwing");
    assert.equal(nativeMenuInstalled(), false, "⛔ the in-window bar comes BACK — no menus anywhere is the worse failure");
    assert.equal(notified, steady + 1, "and that transition was announced too");
  } finally {
    unsubscribe();
    resetNativeMenuInstalled();
    delete g.__TAURI_INTERNALS__;
    if (!hadWindow) delete g.window;
  }
});

/* -- 2026-10-03: a system-bar click reached nothing ------------------------ */

/** Every leaf id in the native tree, with the item it echoes back to. */
function nativeLeaves(rendered: Menu[]): { id: string; item: Item }[] {
  const out: { id: string; item: Item }[] = [];
  const walk = (items: ReturnType<typeof toNative>): void => {
    for (const n of items) {
      if (n.items) walk(n.items);
      else {
        const item = itemForId(rendered, n.id);
        if (item) out.push({ id: n.id, item });
      }
    }
  };
  walk(toNative(rendered));
  return out;
}

/** Openers that RECORD what they were asked to open, in place of the menu bar's own dialogs. */
function recordingOpeners() {
  const opened: string[] = [];
  return {
    opened,
    openers: {
      calendar: () => void opened.push("calendar"),
      baseline: (action: string, label: string) => void opened.push(`baseline:${action}:${label}`),
      panel: (panel: string) => void opened.push(`panel:${panel}`),
    },
  };
}

test("⛔⛔ THE MENU BAR STAYS MOUNTED WHEN THE SYSTEM BAR CARRIES THE MENUS — only its row goes", () => {
  /*
   * ## THE DEFECT
   *
   * `MenuBar` holds the "native-menu" listener, the effect that re-sends the tree, and the calendar,
   * baseline and help dialogs. It was rendered INSIDE the row that `App` unmounts once
   * `set_app_menu` succeeds — so on macOS the listener died the moment the system bar filled, and
   * every click there echoed an id nobody heard. Insert ▸ Column… was where it was noticed; it was
   * every item.
   */
  const app = read("src/ui/App.tsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  assert.match(
    app,
    /\{nativeMenuBar \? \(\s*<MenuBar onResult=\{showResult\} \/>\s*\) : \(/,
    "with the native bar installed, App must still mount MenuBar (outside the row)",
  );
  assert.equal((app.match(/<MenuBar\b/g) ?? []).length, 2, "one mount per branch — the native branch and the row");
  // On the native branch it draws no titles — the gate inside MenuBar that the test above pins.

  // ⚠ And the mounted bar hands the echo to `nativeEcho` with its OWN `run` — the path driven below.
  const bar = read("src/ui/MenuBar.tsx");
  assert.match(bar, /listen<string>\("native-menu", \(e\) => nativeEcho\(menusRef\.current, e\.payload, run\)\)/);
  assert.match(bar, /const opened = await openMenuSurface\(item, \{/, "runItem opens surfaces through openMenuSurface");
});

test("⛔⛔ A SYSTEM-BAR CLICK ON Insert ▸ Column… OPENS THE ADD-A-COLUMN DIALOG", async () => {
  const rendered = visibleMenuTree([], RAIL, VIS);
  const leaf = nativeLeaves(rendered).find((l) => l.item.action === "column.insert");
  assert.ok(leaf, "the control: Insert ▸ Column… is in the native tree");
  useColumnDialogStore.getState().close();
  const { opened, openers } = recordingOpeners();
  let done: Promise<boolean> | undefined;
  const ran = nativeEcho(rendered, leaf.id, (item) => (done = openMenuSurface(item, openers)));
  assert.equal(ran?.action, "column.insert", "the echoed id resolved to Insert ▸ Column…");
  assert.equal(await done, true, "it opened a surface rather than dispatching");
  assert.deepEqual(useColumnDialogStore.getState().request, { at: "selected" }, "the add-a-column dialog was not opened");
  assert.deepEqual(opened, [], "and nothing else was");
  useColumnDialogStore.getState().close();
});

test("⛔⛔ EVERY menu item that opens a surface opens the SAME one from the system bar", async () => {
  /*
   * The Scenarios panel, the baseline picker, the calendar editor and the column dialog — each is
   * reached from the native tree through the echo, and each opens what the table says.
   */
  const rendered = visibleMenuTree([], RAIL, VIS);
  const leaves = nativeLeaves(rendered).filter((l) => l.item.action && MENU_SURFACE[l.item.action]);
  const reached = new Set(leaves.map((l) => l.item.action));
  const missing = Object.keys(MENU_SURFACE).filter((a) => !reached.has(a));
  assert.deepEqual(missing, [], "every MENU_SURFACE action is a native menu item");

  for (const { id, item } of leaves) {
    useColumnDialogStore.getState().close();
    const { opened, openers } = recordingOpeners();
    let done: Promise<boolean> | undefined;
    nativeEcho(rendered, id, (it) => (done = openMenuSurface(it, openers)));
    assert.equal(await done, true, `${item.label}: dispatched instead of opening its surface`);
    const surface = MENU_SURFACE[item.action!];
    const want =
      "panel" in surface
        ? [`panel:${surface.panel}`]
        : surface.dialog === "calendar"
          ? ["calendar"]
          : surface.dialog === "baseline"
            ? [`baseline:${item.action}:${item.label}`]
            : [];
    assert.deepEqual(opened, want, `${item.label} (${item.action}) opened the wrong thing`);
    assert.equal(
      useColumnDialogStore.getState().request !== null,
      "dialog" in surface && surface.dialog === "column",
      `${item.label}: the column dialog opened when it should not, or did not when it should`,
    );
  }
  useColumnDialogStore.getState().close();
});

test("⚠ an item with no surface goes on to dispatch — Duplicate template… reaches its prompt from the system bar", async () => {
  const rendered = visibleMenuTree([], RAIL, VIS);
  const leaf = nativeLeaves(rendered).find((l) => l.item.action === "output.duplicateTemplate");
  assert.ok(leaf, "the control: Duplicate template… is in the native tree");
  const { opened, openers } = recordingOpeners();
  let done: Promise<boolean> | undefined;
  const ran = nativeEcho(rendered, leaf.id, (item) => (done = openMenuSurface(item, openers)));
  assert.equal(await done, false, "no surface — the menu bar's run goes on to its prompt and dispatch");
  assert.deepEqual(opened, []);
  // The SAME item the in-window bar runs, prompt and state-read argument included.
  assert.equal(ran?.prompt?.param, "name");
  assert.deepEqual(Object.keys(ran?.fromState ?? {}), ["templateId"]);
  assert.equal(nativeEcho(rendered, "nonsense", () => assert.fail("ran an item for a nonsense id")), null);
});
