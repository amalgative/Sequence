/**
 * PROBE — accessibility, automated: axe-core over EVERY screen, menu, panel and dialog, in the dark
 * AND the light theme.
 *
 *   PORT=1497 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/a11y-axe.steps.mjs --port 1497
 *   # A11Y_ONLY=menus|rail|settings|keys   one part only (the screens always run)
 *   # A11Y_OUT=/some/where.json            writes every violation found, with where
 *
 * What it opens, on the Worked example (the surfaces come from the app as rendered — the menu bar's
 * own rows, the rail's own icons, the Settings tree's own sections — so nothing here is a hand list
 * that can fall behind the product):
 *   1. the start screen (there is no licence screen — open source from 0.6.4), the app with a schedule open;
 *   2. every menu on the menu bar, and every submenu;
 *   3. every ENABLED menu leaf, clicked; whatever it opens — a dialog, a rail panel, a dock tab, the
 *      result panel, a report, a dashboard — is scanned the first time it appears;
 *   4. every rail panel; every group and section of Settings;
 *   5. the surfaces only a key or a right-click opens: Find and replace (Ctrl+H), the command
 *      palette, Search everything, the column header menu, the Gantt bar menu.
 * Each new surface is scanned twice: the whole rule set in the dark theme, then `color-contrast`
 * again with the light theme's colours on the root (the theme is CSS custom properties on `:root`
 * and nothing else — `themes.ts`'s `applyTheme` — so swapping them is the theme switch exactly).
 *
 * FAILS on any `serious` or `critical` violation not listed in `KNOWN` with a reason.
 */
import { openWorkedExample, restore, tidy, collectErrors } from "./sweep-lib.mjs";
import { axe, describe, setTheme, toStartScreen } from "./a11y-lib.mjs";

/**
 * Violations that are known and NOT this repository's to fix here, keyed `rule @ selector-fragment`.
 * ⚠ Each has to say why. A key that matches nothing is reported so the list cannot quietly rot.
 */
const KNOWN = {
  // (The licence screen's unnamed overlay, `aria-dialog-name @ .lic-overlay`, was listed here until
  // 2026-10-07. Fixed at the licensing module's source — the overlay is named by its heading — and
  // synced in; a reappearance now fails this probe.)
  // The grid's BODY scroller is not itself focusable, and must not be: the grid (role="grid",
  // tabindex 0, one Tab stop) holds focus and moves cell by cell with aria-activedescendant,
  // scrolling the active cell into view — `a11y-keyboard.steps.mjs` proves Ctrl+End scrolls it. A
  // second Tab stop on the scroller would take focus off the grid and its keys with it. axe cannot
  // see that a focusable ANCESTOR drives the scrolling.
  "scrollable-region-focusable @ .grid-root > div": "scrolled by the grid's own keys from its focusable container",
};

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const only = process.env.A11Y_ONLY;

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  // Prompts and confirms are dismissed (nothing destructive runs); the leave-page guard is ACCEPTED,
  // or the reload before part 5 is refused by the unsaved-changes check.
  page.on("dialog", (d) => (d.type() === "beforeunload" ? d.accept() : d.dismiss()).catch(() => {}));
  page.context().on("page", (p) => p.close().catch(() => {}));

  /** rule + node → first place it was seen. */
  const found = new Map();
  const scanned = new Set();
  let themes = null;

  const keyOf = (v, n) => `${v.id} @ ${n.target}`;
  const known = (k) => Object.keys(KNOWN).find((p) => k.startsWith(p.split(" @ ")[0] + " @") && k.includes(p.split(" @ ")[1]));
  const note = (where, list) => {
    for (const v of list)
      for (const n of v.nodes) {
        const k = keyOf(v, n);
        if (!found.has(k)) found.set(k, { where, rule: v.id, impact: v.impact, help: v.help, target: n.target, html: n.html, why: n.why });
      }
  };

  /** Scan the page as it stands, once per `surface` name: all rules dark, contrast light. */
  const scan = async (surface) => {
    if (scanned.has(surface)) return;
    scanned.add(surface);
    const dark = await axe(page);
    note(`${surface} (dark)`, dark);
    let light = [];
    if (themes) {
      await page.evaluate((css) => (document.documentElement.style.cssText = css), themes.light);
      light = (await axe(page)).filter((v) => v.id === "color-contrast");
      await page.evaluate((css) => (document.documentElement.style.cssText = css), themes.dark);
      note(`${surface} (light)`, light);
    }
    const n = dark.length + light.length;
    console.log(`${n ? "!!" : "  "} ${surface}${n ? `\n${describe([...dark, ...light])}` : ""}`);
  };

  /** What is on screen that a scan should know about: dialogs, rail panel, dock tabs, menus. */
  const surfaces = () =>
    page.evaluate(() => {
      const name = (d) => {
        const by = d.getAttribute("aria-labelledby");
        const t = d.getAttribute("aria-label") || (by && document.getElementById(by)?.textContent) || d.querySelector("strong, h1, h2, h3")?.textContent || "";
        return t.split(":")[0].trim().slice(0, 40) || "(unnamed)";
      };
      const out = [];
      for (const d of document.querySelectorAll('[role="dialog"], [role="alertdialog"]')) out.push(`dialog: ${name(d)}`);
      const rail = globalThis.__sqWorkspace?.getState().workspace.rail.open;
      if (rail) out.push(`panel: ${rail}`);
      for (const t of document.querySelectorAll(".dv-default-tab")) out.push(`tab: ${t.textContent.trim()}`);
      const x = [...document.querySelectorAll("strong + span + button")].find((b) => b.textContent === "✕");
      if (x) out.push("result panel");
      if (document.querySelector("[data-transient-notice]")) out.push("notice");
      if (document.querySelector(".context-menu")) out.push("context menu");
      return out;
    });

  // ── 1. Screens ───────────────────────────────────────────────────────────────────────────────
  // ⛔ No licence screen to scan: Sequence starts straight into the app from 0.6.4 (open source). Help ▸
  // Licence, About and Acknowledgements are scanned by the menu walk below, like every other dialog.
  await toStartScreen(page);
  await scan("start screen");
  await setTheme(page, "Light");
  await page.mouse.move(800, 980);
  const lightCss = await page.evaluate(() => document.documentElement.style.cssText);
  await scan("start screen, light theme");
  await setTheme(page, "Dark");
  await page.mouse.move(800, 980);
  const darkCss = await page.evaluate(() => document.documentElement.style.cssText);
  themes = { light: lightCss, dark: darkCss };
  expect(lightCss !== darkCss && /--bg-app/.test(lightCss), "the two themes differ on the root, where the swap writes them");

  await openWorkedExample(page);
  await settle(page, 800);
  // The view as it opened: a menu item can leave a filter, Gantt only, a timescale behind it, and
  // `restore` puts back only the sheet — so every step starts from this.
  await page.evaluate(() => { globalThis.__a11yView = globalThis.__sqStore.getState().view; });
  const clean = async () => {
    await restore(page);
    await page.evaluate(() => {
      globalThis.__sqStore.setState({ view: globalThis.__a11yView });
      globalThis.__sqWorkspace?.getState().reset();
    });
    await tidy(page);
  };
  await scan("schedule (grid and Gantt)");
  await shot("a11y-app");
  const base = new Set(await surfaces());

  // ── 2–3. The menu bar: every menu, every submenu, every enabled leaf ──────────────────────────
  const titles = await page.locator("[data-menu-title]").allInnerTexts();
  const openTitle = async (ti) => {
    await page.mouse.move(800, 980);
    if ((await page.locator(`[data-menu-title="${ti}"]`).getAttribute("aria-expanded")) === "true") await page.keyboard.press("Escape");
    await page.locator(`[data-menu-title="${ti}"]`).click();
    await page.locator(`[data-menu-item="${ti}:0"]`).first().waitFor({ state: "visible", timeout: 2000 });
  };
  const reveal = async (ti, path) => {
    await openTitle(ti);
    for (let d = 0; d < path.length - 1; d++) {
      await page.locator(`[data-menu-item="${ti}:${path.slice(0, d + 1).join(".")}"]`).hover();
      await page.locator(`[data-menu-item="${ti}:${path.slice(0, d + 1).join(".")}.0"]`).first().waitFor({ state: "visible", timeout: 2000 });
    }
  };
  const rowsAt = (ti, path) =>
    page.evaluate(({ ti, path }) => {
      const prefix = path.length ? `${ti}:${path.join(".")}.` : `${ti}:`;
      return [...document.querySelectorAll("[data-menu-item]")]
        .filter((b) => {
          const id = b.getAttribute("data-menu-item");
          return id.startsWith(prefix) && !id.slice(prefix.length).includes(".");
        })
        .map((b) => ({
          idx: Number(b.getAttribute("data-menu-item").slice(prefix.length)),
          label: (b.querySelector("span")?.textContent ?? b.textContent).trim(),
          live: b.getAttribute("aria-disabled") !== "true",
          sub: b.getAttribute("aria-haspopup") === "menu",
        }));
    }, { ti, path });
  const leaves = [];
  const walk = async (ti, path, trail) => {
    if (path.length) await reveal(ti, [...path, 0]);
    else await openTitle(ti);
    await scan(`menu: ${trail.join(" ▸ ")}`);
    for (const r of await rowsAt(ti, path)) {
      if (!r.live) continue;
      if (r.sub) await walk(ti, [...path, r.idx], [...trail, r.label]);
      else leaves.push({ ti, path: [...path, r.idx], label: r.label, name: [...trail, r.label].join(" ▸ ") });
    }
    await page.keyboard.press("Escape");
  };

  if (!only || only === "menus") {
    for (let ti = 0; ti < titles.length; ti++) await walk(ti, [], [titles[ti]]);
    expect(leaves.length > 50, `${leaves.length} enabled menu items to try`);
    let opened = 0;
    for (const it of leaves) {
      await clean();
      try {
        await reveal(it.ti, it.path);
        const row = page.locator(`[data-menu-item="${it.ti}:${it.path.join(".")}"]`);
        if (((await row.locator("span").first().textContent()) ?? "").trim() !== it.label) continue;
        await row.click({ timeout: 2000 });
      } catch {
        continue;
      }
      await settle(page, 700);
      await page.mouse.move(800, 980);
      const now = (await surfaces()).filter((s) => !base.has(s) && s !== "notice");
      for (const s of now) {
        if (scanned.has(s)) continue;
        opened++;
        await scan(s);
        await shot(`a11y-${s}`.replace(/[^\w.-]+/g, "_").slice(0, 60));
      }
      if (await page.evaluate(() => !globalThis.__sqStore.getState().documentOpen)) await openWorkedExample(page);
      // Anything that changed the layout (a workspace profile, Gantt only) is put back.
      await page.evaluate(() => globalThis.__sqWorkspace?.getState().reset());
    }
    console.log(`menu items tried: ${leaves.length}; new surfaces scanned from them: ${opened}`);
  }

  // ── 4. Rail panels; Settings, every section ──────────────────────────────────────────────────
  if (!only || only === "rail" || only === "settings") {
    await clean();
    await tidy(page);
    const ids = await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel]').evaluateAll((els) =>
      els.filter((e) => e.getAttribute("aria-disabled") !== "true").map((e) => e.getAttribute("data-panel")),
    );
    for (const id of ids) {
      if (only === "settings" && id !== "settings") continue;
      if (id === "schedule" || id === "detail") continue; // dock tabs, scanned with the app
      await tidy(page);
      await page.locator(`[role="toolbar"][aria-label="Panels"] [data-panel="${id}"]`).click();
      await settle(page, 450);
      if (id !== "settings") {
        await scan(`panel: ${id}`);
        continue;
      }
      // Settings: every group in its rail, every section in its strip.
      const groups = await page.locator('[aria-modal="true"] .tabbar-v button').allInnerTexts();
      expect(groups.length > 3, `Settings has its groups (${groups.join(", ")})`);
      for (let g = 0; g < groups.length; g++) {
        await page.locator('[aria-modal="true"] .tabbar-v button').nth(g).click();
        await settle(page, 200);
        const sections = await page.locator('[aria-modal="true"] .subtabbar button').allInnerTexts();
        for (let s = 0; s < Math.max(1, sections.length); s++) {
          if (sections.length) await page.locator('[aria-modal="true"] .subtabbar button').nth(s).click();
          await settle(page, 200);
          await scan(`Settings ▸ ${groups[g]}${sections.length ? ` ▸ ${sections[s]}` : ""}`);
        }
      }
      await page.keyboard.press("Escape");
    }
  }

  // ── 5. Surfaces a key or a right-click opens ─────────────────────────────────────────────────
  if (!only || only === "keys") {
    /*
     * ⚠ A fresh page, not `clean()`: the menu walk leaves state no store reset reaches — the
     * schedule panel's own zoom among it — and at a year-wide zoom Cure's bar is a pixel wide and
     * the right-click below misses it (seen in a full run, 2026-10-06; the part alone passed).
     */
    if (!only) {
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("text=File", { timeout: 30000 });
      await page.waitForFunction(() => !!document.querySelector('[data-surface="start-screen"]') || !!globalThis.__sqStore?.getState().documentOpen, null, { timeout: 30000 });
      if (!(await page.evaluate(() => !!globalThis.__sqStore?.getState().documentOpen))) await openWorkedExample(page);
      await settle(page, 800);
    }
    await tidy(page);
    await page.locator('[role="gridcell"]', { hasText: /^Excavate$/ }).first().click();
    await page.keyboard.press("Control+h");
    await page.locator("[data-find-replace]").waitFor({ state: "visible", timeout: 3000 });
    await page.keyboard.type("formwork");
    await settle(page, 250);
    await scan("Find and replace");
    await page.keyboard.press("Escape");

    await page.locator('[role="gridcell"]', { hasText: /^Excavate$/ }).first().click();
    await page.keyboard.press("Control+Shift+P");
    await settle(page, 300);
    if (await page.locator("[data-command-palette]").count()) await scan("Command palette");
    else expect(false, "Ctrl+Shift+P opens the command palette");
    await page.keyboard.press("Escape");

    await page.locator('[role="gridcell"]', { hasText: /^Excavate$/ }).first().click();
    await page.keyboard.press("Control+Shift+F");
    await settle(page, 300);
    await page.keyboard.type("form");
    await settle(page, 300);
    if (await page.locator("[data-search-box]").count()) await scan("Search everything");
    else expect(false, "Ctrl+Shift+F opens Search");
    await page.keyboard.press("Escape");

    await page.locator('[role="columnheader"]').filter({ hasText: /^Duration/ }).first().click({ button: "right" });
    await page.locator(".context-menu").waitFor({ state: "visible", timeout: 3000 });
    await scan("Column header menu");
    await page.keyboard.press("Escape");
    await tidy(page);

    const p = await page.evaluate(() => {
      const s = globalThis.__sqStore.getState();
      const id = s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === "Cure")?.id;
      const G = globalThis.__sqGantt;
      const b = G.boxes.current.get(id);
      const r = G.canvas.current.getBoundingClientRect();
      return b ? { x: r.left + b.x + b.width / 2, y: r.top + b.y + b.height / 2 } : null;
    });
    expect(!!p, "Cure has a bar on screen to right-click");
    if (p) {
      await page.mouse.move(p.x, p.y);
      await settle(page, 150);
      await page.mouse.click(p.x, p.y, { button: "right" });
      const up = await page.locator(".context-menu").waitFor({ state: "visible", timeout: 3000 }).then(() => true, () => false);
      expect(up, "right-clicking Cure's bar opens its menu");
      if (up) await scan("Gantt bar menu");
      await page.keyboard.press("Escape");
    }
    await tidy(page);
    await page.locator('[role="gridcell"]', { hasText: /^Excavate$/ }).first().click({ button: "right" });
    await settle(page, 300);
    if (await page.locator(".context-menu").count()) await scan("Grid cell menu");
    await page.keyboard.press("Escape");
  }

  // ── The verdict ──────────────────────────────────────────────────────────────────────────────
  const all = [...found.entries()];
  const bad = all.filter(([k]) => !known(k));
  const kept = all.filter(([k]) => known(k));
  console.log(`\nsurfaces scanned: ${scanned.size}`);
  console.log([...scanned].map((s) => `  - ${s}`).join("\n"));
  console.log(`\nviolations (serious or critical): ${all.length}, of them known: ${kept.length}`);
  for (const [k, v] of kept) console.log(`  KNOWN  ${k} — ${KNOWN[known(k)]} (first in ${v.where})`);
  for (const [k, v] of bad) console.log(`  NEW    [${v.impact}] ${k}\n         ${v.help}\n         first in ${v.where}: ${v.html}\n         ${v.why}`);
  for (const pattern of Object.keys(KNOWN))
    if (!kept.some(([k]) => known(k) === pattern)) console.log(`  (known entry matched nothing this run: ${pattern})`);
  if (process.env.A11Y_OUT) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(process.env.A11Y_OUT, JSON.stringify(Object.fromEntries(found), null, 2));
  }
  expect(scanned.size >= 20 || !!only, `${scanned.size} surfaces scanned`);
  expect(bad.length === 0, `no serious or critical accessibility violations outside the known list (${bad.length})`);
  expect(errors.length === 0, `no console errors (${errors.slice(0, 3).join(" | ")})`);
};
