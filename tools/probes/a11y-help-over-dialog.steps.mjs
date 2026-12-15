/**
 * PROBE — the licensing module's Help dialogs (About, the licence, Acknowledgements) against what
 * else is on the screen (2026-10-07).
 *
 *   PORT=1531 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/a11y-help-over-dialog.steps.mjs --port 1531
 *
 * 1. IN-WINDOW BAR (Windows, Linux, the web build). The Help dialog is opened from the menu bar's own
 *    tree. Until 2026-10-07 it was MOUNTED there too — inside `.menubar`, a stacking context at 50 —
 *    so its 9999 never reached the root, and the window-wide notices at 70–80 (a drag's notice with
 *    Undo, Copy formatting's armed notice, the automation question) painted over the About box.
 *    Read here by `elementFromPoint` at each notice's centre: what is on top there must be the Help
 *    dialog's overlay.
 *
 * 2. macOS SYSTEM BAR. With the native bar installed, Help ▸ About can be chosen while Settings is
 *    open (the system bar is not covered by the page's backdrop). The About box traps focus with the
 *    licensing module's own copy of the rules and is never registered with `common/modalFocus.ts`, so
 *    Settings — last in ITS registry — kept Tab and pulled it back behind the About box's opaque
 *    overlay. Driven by making THIS page look like the macOS desktop build after load: a Mac user
 *    agent and a fake `__TAURI_INTERNALS__` that accepts `set_app_menu` and `plugin:event|listen`,
 *    then the "native-menu" echo the shell would send for About's id. Then Esc: it closed SETTINGS
 *    under the About box (Settings' capture-phase listener took the key); now the first Esc closes
 *    the About box only and a second closes Settings — every modal's window-level key listener asks
 *    `common/modalFocus.ts`'s `isTopModalNow` first.
 */
import { openWorkedExample, collectErrors, menu } from "./sweep-lib.mjs";

const settle = (page, ms = 200) => page.waitForTimeout(ms);

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await openWorkedExample(page);
  await page.mouse.move(800, 995);

  // ── 1. In-window bar: the window-wide notices must not paint over an open Help dialog ─────────
  await page.evaluate(async () => {
    globalThis.__sqNotice.getState().show("Moved Excavate to start 3 days later");
    const p = globalThis.__sqFormatPainter.getState();
    p.arm({ scope: "cell", format: {}, fromRowId: "probe", fromColumnId: null }, true);
    globalThis.__sqAutomation.getState().setCatchUp([
      { ruleId: "r1", ruleName: "Weekly", sentence: "Every Monday, mark overdue rows", count: 2, summary: "came due 2 times", lastDue: Date.now() },
    ]);
  });
  await settle(page, 300);
  const surfaces = {
    "the transient notice (80)": "[data-transient-notice]",
    "Copy formatting's armed notice (80)": "[data-format-painter-notice]",
    "the automation question (70)": "[data-automation-questions]",
  };
  for (const [name, sel] of Object.entries(surfaces)) {
    expect((await page.locator(sel).count()) === 1, `[in-window] ${name} is up before Help opens`);
  }
  await menu(page, "Help", "About Amalgative Sequence"); // self-repo-name-ok — the product name in the menu
  const about = await page.locator('.lic-overlay.lic-help[aria-modal="true"]').waitFor({ state: "visible", timeout: 5000 }).then(() => true, () => false);
  expect(about, "[in-window] Help ▸ About opens");
  await settle(page, 300);
  await shot("help-over-notices");
  const where = await page.evaluate(() => {
    const help = document.querySelector(".lic-overlay.lic-help");
    return {
      inMenubar: !!help?.closest(".menubar"),
      parent: help?.parentElement === document.body ? "body" : help?.parentElement?.className || help?.parentElement?.tagName,
    };
  });
  console.log("Help dialog mounted under:", JSON.stringify(where));
  expect(!where.inMenubar, "[in-window] the Help dialog is NOT inside .menubar's stacking context (50)");
  for (const [name, sel] of Object.entries(surfaces)) {
    const top = await page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return "gone";
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit?.closest(".lic-overlay.lic-help") ? "help" : hit?.closest(s) ? "the notice" : hit?.tagName ?? "nothing";
    }, sel);
    expect(top === "help", `[in-window] the About box covers ${name} — on top at its centre: ${top}`);
  }
  await page.keyboard.press("Escape");
  await settle(page, 200);
  expect((await page.locator(".lic-overlay.lic-help").count()) === 0, "[in-window] Esc closes the About box");
  await page.evaluate(async () => {
    globalThis.__sqNotice.getState().dismiss();
    globalThis.__sqFormatPainter.getState().stop();
    globalThis.__sqAutomation.getState().setCatchUp(null);
  });
  await settle(page, 200);

  // ── 2. macOS system bar: Settings open, Help ▸ About from the system bar ──────────────────────
  await page.evaluate(() => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko)", configurable: true });
    const callbacks = new Map();
    let nextId = 1;
    globalThis.__nativeMenus = null;
    globalThis.__nativeListeners = [];
    globalThis.__TAURI_INTERNALS__ = {
      transformCallback: (cb) => {
        const id = nextId++;
        callbacks.set(id, cb);
        return id;
      },
      unregisterCallback: (id) => callbacks.delete(id),
      invoke: async (cmd, args = {}) => {
        (globalThis.__invoked ??= []).push(cmd);
        if (cmd === "set_app_menu") {
          globalThis.__nativeMenus = args.menus;
          return null;
        }
        if (cmd === "plugin:event|listen") {
          globalThis.__nativeListeners.push({ event: args.event, cb: callbacks.get(args.handler) });
          return nextId++;
        }
        return null;
      },
    };
    // What `@tauri-apps/api/event`'s unlisten reaches for when a listener is disposed.
    globalThis.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    globalThis.__emitNative = (event, payload) => {
      for (const l of globalThis.__nativeListeners) if (l.event === event) l.cb({ event, id: 0, payload });
    };
  });
  // The bar read `wantsNativeMenu()` when it mounted, so tell the app the system bar is installed
  // (the module's own `setNativeMenu`, against the fake shell): `App` then mounts the bar OUTSIDE
  // `.menubar` as on macOS, and that new instance hands the shell its real tree and listens.
  // ⚠ Through `__sqNativeMenu` (and `__sqAutomation` above), the app's OWN copies: an `import()` of
  // the module from the page is a second instance after any hot update, which the bar never hears.
  await page.evaluate(async () => {
    await globalThis.__sqNativeMenu.setNativeMenu([]);
  });
  await page.waitForFunction(() => globalThis.__nativeMenus?.length > 0 && document.querySelectorAll("[data-menu-title]").length === 0, null, { timeout: 5000 })
    .then(() => expect(true, "[macOS] the system bar took the menus; the in-window titles are gone"))
    .catch(() => expect(false, "[macOS] the fake shell never received set_app_menu"));
  await page.waitForFunction(() => globalThis.__nativeListeners.some((l) => l.event === "native-menu"), null, { timeout: 5000 })
    .then(() => expect(true, "[macOS] the bar listens for the system bar's echo"))
    .catch(() => expect(false, "[macOS] nothing listens for native-menu"));
  const aboutId = await page.evaluate(() => {
    const walk = (items) => {
      for (const it of items ?? []) {
        if (/^About Amalgative Sequence/.test(it.label ?? "")) return it.id; // self-repo-name-ok
        const deeper = walk(it.items);
        if (deeper) return deeper;
      }
      return null;
    };
    return walk(globalThis.__nativeMenus);
  });
  expect(!!aboutId, `[macOS] About's id in the system bar's tree: ${aboutId}`);

  const SETTINGS = '[aria-modal="true"][aria-labelledby="settings-title"]';
  await page.locator(".grid-root").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press("Control+,");
  let settingsUp = await page.locator(SETTINGS).waitFor({ state: "visible", timeout: 2000 }).then(() => true, () => false);
  if (!settingsUp) {
    await page.keyboard.press("Meta+,");
    settingsUp = await page.locator(SETTINGS).waitFor({ state: "visible", timeout: 2000 }).then(() => true, () => false);
  }
  expect(settingsUp, "[macOS] Settings opens");
  await settle(page, 300);
  await page.evaluate((id) => globalThis.__emitNative("native-menu", id), aboutId);
  const aboutUp = await page.locator('.lic-overlay.lic-help[aria-modal="true"]').waitFor({ state: "visible", timeout: 5000 }).then(() => true, () => false);
  expect(aboutUp, "[macOS] Help ▸ About from the system bar opens OVER Settings");
  await settle(page, 300);
  const inHelp = () => page.evaluate(() => (document.activeElement?.closest(".lic-overlay.lic-help") ? "help" : document.activeElement?.closest('[aria-labelledby="settings-title"]') ? "settings" : document.activeElement?.tagName));
  expect((await inHelp()) === "help", `[macOS] focus moves into the About box (${await inHelp()})`);
  const visits = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    visits.push(await inHelp());
  }
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Shift+Tab");
    visits.push(await inHelp());
  }
  console.log("Tab / Shift+Tab with About over Settings:", visits.join(" "));
  expect(visits.every((v) => v === "help"), `[macOS] ⛔ Tab and Shift+Tab stay in the About box — Settings under it does not pull focus back (${visits.join(" ")})`);
  await shot("about-over-settings-mac");
  const topAt = await page.evaluate(() => {
    const hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    return hit?.closest(".lic-overlay.lic-help") ? "help" : hit?.closest('[aria-labelledby="settings-title"]') ? "settings" : hit?.tagName;
  });
  expect(topAt === "help", `[macOS] the About box is drawn over Settings (${topAt})`);
  /*
   * ⛔ Esc closes the About box ONLY. Until 2026-10-07 it closed SETTINGS, under the About box, and
   * left the About box up: Settings' Escape listener is on `window` in the CAPTURE phase and stopped
   * the key, so the About box's own (bubble) listener never heard it. Every modal's window-level
   * listener now asks `isTopModalNow` first and leaves a key that is not its own untouched.
   */
  const state = () => page.evaluate((s) => ({ about: document.querySelectorAll(".lic-overlay.lic-help").length, settings: document.querySelectorAll(s).length }), SETTINGS);
  await page.keyboard.press("Escape");
  await settle(page, 300);
  const afterEsc = await state();
  expect(afterEsc.about === 0 && afterEsc.settings === 1, `[macOS] ⛔ Esc with the About box over Settings closes the About box only (${JSON.stringify(afterEsc)})`);
  if (afterEsc.about) await page.locator(".lic-overlay.lic-help").getByRole("button", { name: "Close" }).click();
  await settle(page, 300);
  const stillSettings = (await page.locator(SETTINGS).count()) === 1;
  if (stillSettings) {
    const back = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      back.push(await inHelp());
    }
    console.log("Tab in Settings after About closed:", back.join(" "));
    expect(back.every((v) => v === "settings"), `[macOS] Tab is Settings' again once the About box has gone (${back.join(" ")})`);
    await page.keyboard.press("Escape");
    await settle(page, 300);
    const second = await state();
    expect(second.about === 0 && second.settings === 0, `[macOS] a second Esc closes Settings (${JSON.stringify(second)})`);
  }
  await page.evaluate(() => { delete globalThis.__TAURI_INTERNALS__; });

  const errs = errors;
  expect(errs.length === 0, `no page errors (${errs.join(" | ")})`);
};
