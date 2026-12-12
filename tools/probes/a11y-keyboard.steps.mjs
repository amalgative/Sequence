/**
 * PROBE — accessibility, by keyboard ALONE: every dialog and panel reached, walked and left with
 * keys, focus always visible, no trap anywhere but inside a modal.
 *
 *   PORT=1497 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/a11y-keyboard.steps.mjs --port 1497
 *
 * On the Worked example, with the mouse parked and never clicked:
 *   0. start-up on a fresh profile: the start screen, with NO licence screen (open source, 0.6.4);
 *   1. the start screen: Tab reaches every control, each with a visible focus ring; Enter on Worked
 *      example opens it;
 *   2. the main window: Tab from the top runs menu bar → toolbar → rail → … → grid → timeline and
 *      comes back round — NO TRAP (the grid was one until 2026-10-06: ninety Tabs, still in it);
 *      Shift+Tab from the timeline lands in the grid; the timeline is named and described;
 *   3. the grid by keys: arrows move the active cell (and `aria-activedescendant` with it), Enter
 *      edits, typing and Enter commit, Esc cancels, Ctrl+Z undoes, Shift+Tab moves left;
 *   4. every dialog a key or the menu bar (F10, arrows, Enter) opens — the Help menu's About,
 *      Licence and Acknowledgements included: focus lands INSIDE; Tab and Shift+Tab visit every
 *      control and never leave; each control shows a ring; Esc closes; focus comes BACK (to the grid
 *      it was opened from);
 *   5. every rail panel opened from the rail by keys: its controls reachable by Tab, and Tab leaves it;
 *   6. focus rings photographed in the dark and the light theme (`a11y-ring-*` shots).
 *
 * ⚠ The ring check reads `:focus-visible`'s computed outline (or box-shadow) on the focused element
 * after a KEYBOARD move; a pointer focus is never what it measures.
 */
import { collectErrors } from "./sweep-lib.mjs";
import { setTheme } from "./a11y-lib.mjs";

const settle = (page, ms = 150) => page.waitForTimeout(ms);

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.mouse.move(800, 995);

  /** The focused element, described, with whether it shows a ring and which modal holds it. */
  const here = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return { key: "body", name: "body", ring: false, modal: null, tag: "body" };
      const cs = getComputedStyle(a);
      const outline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 1;
      const shadow = cs.boxShadow && cs.boxShadow !== "none";
      const name = (a.getAttribute("aria-label") || a.getAttribute("title") || a.textContent || a.getAttribute("placeholder") || a.getAttribute("name") || "").trim().replace(/\s+/g, " ").slice(0, 50);
      const path = [];
      for (let n = a; n && n !== document.body; n = n.parentElement) path.unshift([...(n.parentElement?.children ?? [])].indexOf(n));
      const modal = a.closest('[aria-modal="true"]');
      return {
        key: path.join("."),
        name,
        tag: a.tagName.toLowerCase() + (a.getAttribute("role") ? `[${a.getAttribute("role")}]` : ""),
        ring: outline || !!shadow,
        modal: modal ? modal.getAttribute("aria-label") || document.getElementById(modal.getAttribute("aria-labelledby") || "")?.textContent || "(modal)" : null,
        grid: !!a.closest(".grid-root"),
        timeline: !!a.closest('[data-surface="timeline"]'),
        rail: !!a.closest('[role="toolbar"][aria-label="Panels"]'),
      };
    });

  /** Tab stops inside `scope`, as a browser would visit them (one per radio group). */
  const stopsIn = (scope) =>
    page.evaluate((scope) => {
      const root = document.querySelector(scope);
      if (!root) return -1;
      const els = [...root.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]')].filter((el) => {
        if (el.disabled || el.tabIndex < 0 || el.closest("[inert]") || el.getClientRects().length === 0) return false;
        return getComputedStyle(el).visibility !== "hidden";
      });
      const seen = new Set();
      return els.filter((el) => {
        if (!(el instanceof HTMLInputElement) || el.type !== "radio" || !el.name) return true;
        if (seen.has(el.name)) return false;
        seen.add(el.name);
        return true;
      }).length;
    }, scope);

  const noRing = [];
  /**
   * Walk a modal with Tab then Shift+Tab: every press must stay inside; every stop must be reached
   * and show a ring. Returns the number of distinct stops visited.
   */
  const walk = async (label, scope) => {
    const n = await stopsIn(scope);
    expect(n > 0, `[${label}] has controls to Tab to (${n})`);
    const at0 = await here();
    expect(await page.evaluate((s) => !!document.activeElement?.closest(s), scope), `[${label}] focus lands INSIDE it on open (on ${at0.tag} "${at0.name}")`);
    const seen = new Map();
    let escaped = null;
    for (const shift of [false, true]) {
      for (let i = 0; i < n + 2; i++) {
        await page.keyboard.press(shift ? "Shift+Tab" : "Tab");
        const h = await here();
        const inside = await page.evaluate((s) => !!document.activeElement?.closest(s), scope);
        if (!inside && !escaped) escaped = `${shift ? "Shift+Tab" : "Tab"} ${i + 1} → ${h.tag} "${h.name}"`;
        if (inside) seen.set(h.key, h);
      }
    }
    expect(!escaped, `[${label}] Tab and Shift+Tab never leave it${escaped ? ` (left: ${escaped})` : ""}`);
    expect(seen.size >= n, `[${label}] every control is reached by Tab (${seen.size} of ${n})`);
    for (const h of seen.values()) if (!h.ring) noRing.push(`${label}: ${h.tag} "${h.name}"`);
    return seen.size;
  };

  /** Esc closes `scope`; focus comes back into the grid (or to `back`). */
  const escapeBack = async (label, scope, back = "grid") => {
    await page.keyboard.press("Escape");
    await settle(page, 250);
    const gone = (await page.locator(scope).count()) === 0;
    expect(gone, `[${label}] Esc closes it`);
    const h = await here();
    expect(back === "grid" ? h.grid : h.key !== "body", `[${label}] focus comes back (${back}) — on ${h.tag} "${h.name}"`);
  };

  /** Open a menu item by KEYS: F10, → to the title, ↓ into it, ↓ to the row, → for a submenu, Enter. */
  const menuKeys = async (...labels) => {
    await page.keyboard.press("F10");
    await settle(page);
    for (let i = 0; i < 12; i++) {
      const t = await page.evaluate(() => document.activeElement?.getAttribute("data-menu-title") !== null ? document.activeElement.textContent.trim() : null);
      if (t === labels[0]) break;
      await page.keyboard.press("ArrowRight");
      await settle(page, 60);
    }
    await page.keyboard.press("ArrowDown");
    await settle(page);
    for (let d = 1; d < labels.length; d++) {
      let found = false;
      for (let i = 0; i < 40; i++) {
        const row = await page.evaluate(() => (document.activeElement?.querySelector("span")?.textContent ?? document.activeElement?.textContent ?? "").trim());
        if (row.startsWith(labels[d])) { found = true; break; }
        await page.keyboard.press("ArrowDown");
        await settle(page, 40);
      }
      if (!found) throw new Error(`no "${labels[d]}" in ${labels.slice(0, d).join(" ▸ ")}`);
      await page.keyboard.press(d < labels.length - 1 ? "ArrowRight" : "Enter");
      await settle(page, 300);
    }
  };

  /** Put focus back on the grid's first data cell by keys only (Ctrl+Home inside the grid). */
  const toGrid = async () => {
    await page.evaluate(() => document.querySelector(".grid-root")?.focus());
    await page.keyboard.press("Control+Home");
    await settle(page);
  };

  /** Tab forward until `test(here())` holds; false if `max` presses never got there. */
  const tabTo = async (test, max = 30) => {
    for (let i = 0; i < max; i++) {
      if (test(await here())) return true;
      await page.keyboard.press("Tab");
    }
    return test(await here());
  };

  // ── 0. Start-up: the app, straight away ─────────────────────────────────────────────────────
  // ⛔ Sequence is open source from 0.6.4 (decided 2026-10-10: nothing at all at start-up). This
  // section walked the beta licence screen by keys until then; now a fresh profile (this probe's
  // context is always fresh) must land on the start screen with NO overlay — not even for a frame.
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  const overlayAtStart = await page.evaluate(() => document.querySelectorAll(".lic-overlay").length);
  expect(overlayAtStart === 0, `[start-up] ⛔ no licence screen on a fresh profile (${overlayAtStart} overlay(s))`);
  await shot("a11y-startup-no-licence");
  await page.mouse.move(800, 995);
  await page.evaluate(() => document.activeElement?.blur());
  const startStops = [];
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const h = await here();
    if (startStops.some((s) => s.key === h.key)) break;
    startStops.push(h);
    if (!h.ring && h.key !== "body") noRing.push(`start screen: ${h.tag} "${h.name}"`);
  }
  console.log(`start screen stops: ${startStops.map((s) => s.name).join(" | ")}`);
  const worked = startStops.find((s) => /^Worked example/.test(s.name));
  expect(!!worked, "Tab reaches the Worked example button");
  await shot("a11y-start-focus");
  for (let i = 0; i < 40 && !/^Worked example/.test((await here()).name); i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => globalThis.__sqStore?.getState().derived?.tasks.size > 0, null, { timeout: 15000 });
  await settle(page, 700);
  const opened = await here();
  expect(opened.grid, `opening a schedule from the start screen puts focus on its grid (${opened.tag} "${opened.name}")`);

  // The toolbar and the rail are ONE Tab stop each; the arrows move along them.
  for (const [bar, next, prev] of [
    ['[role="toolbar"][aria-label="Toolbar"]', "ArrowRight", "ArrowLeft"],
    ['[role="toolbar"][aria-label="Panels"]', "ArrowDown", "ArrowUp"],
  ]) {
    const stops = await page.locator(`${bar} button`).evaluateAll((bs) => bs.filter((b) => b.tabIndex >= 0 && b.getClientRects().length).length);
    expect(stops === 1, `${bar}: exactly one of its buttons is in the Tab order (${stops})`);
    await page.evaluate((bar) => document.querySelector(`${bar} button[tabindex="0"]`)?.focus(), bar);
    const b0 = (await here()).name;
    await page.keyboard.press(next);
    const b1 = (await here()).name;
    await page.keyboard.press(prev);
    const b2 = (await here()).name;
    expect(b1 !== b0 && b2 === b0, `${bar}: ${next} moves to the next button and ${prev} back (${b0} → ${b1} → ${b2})`);
    await page.keyboard.press("End");
    await page.keyboard.press(next);
    const wrapped = (await here()).name;
    expect(wrapped === (await page.evaluate((bar) => { const all = [...document.querySelectorAll(`${bar} button`)].filter((b) => b.getClientRects().length && !b.disabled); return (all[0].getAttribute("aria-label") || all[0].getAttribute("title") || all[0].textContent || "").trim().replace(/\s+/g, " ").slice(0, 50); }, bar)), `${bar}: End then ${next} wraps to the first (${wrapped})`);
    await page.keyboard.press(next);
    const kept = (await here()).name;
    await page.keyboard.press("Tab");
    const out = await page.evaluate((bar) => !document.activeElement?.closest(bar), bar);
    expect(out, `${bar}: Tab leaves the bar in ONE press`);
    await page.keyboard.press("Shift+Tab");
    expect((await here()).name === kept, `${bar}: Shift+Tab comes back to the button last used (${kept})`);
  }

  // ── 2. The main window's Tab order: no trap, and grid → timeline → … → back round ────────────
  await page.evaluate(() => document.activeElement?.blur());
  const order = [];
  let gridAt = -1;
  let timelineAt = -1;
  for (let i = 0; i < 200; i++) {
    await page.keyboard.press("Tab");
    const h = await here();
    order.push(h);
    if (h.grid && gridAt < 0) {
      gridAt = i;
      // In the grid, Tab moves a cell at a time; End puts it on the last column, where Tab leaves.
      await page.keyboard.press("End");
    }
    if (h.timeline && timelineAt < 0) timelineAt = i;
    if (i > 3 && h.key === order[0].key) break;
  }
  const trail = order.map((h) => (h.grid ? "GRID" : h.timeline ? "TIMELINE" : h.rail ? "rail" : h.name || h.tag));
  console.log(`main window Tab order (${order.length}): ${trail.join(" › ")}`);
  expect(gridAt >= 0, "Tab reaches the grid");
  expect(timelineAt > gridAt, `Tab leaves the grid and reaches the timeline (grid at ${gridAt}, timeline at ${timelineAt})`);
  expect(order.length < 200 && order[order.length - 1].key === order[0].key, `Tab comes back round to where it started — no trap (${order.length} presses)`);
  expect(order.some((h) => h.rail), "Tab reaches the rail");
  for (const h of order) if (!h.ring && !h.grid && h.key !== "body") noRing.push(`main window: ${h.tag} "${h.name}"`);
  const longest = order.reduce((m, h, i) => (i && h.key === order[i - 1].key ? m + 1 : m), 0);
  expect(longest === 0, `no Tab press leaves focus where it was (${longest} did)`);

  // Shift+Tab from the timeline lands in the grid; the timeline says the grid is the way through.
  await page.evaluate(() => document.querySelector('[data-surface="timeline"]')?.focus());
  const tl = await page.evaluate(() => {
    const t = document.querySelector('[data-surface="timeline"]');
    const d = t?.getAttribute("aria-describedby");
    return { role: t?.getAttribute("role"), name: t?.getAttribute("aria-label"), desc: d ? document.getElementById(d)?.textContent.trim().replace(/\s+/g, " ") : null };
  });
  console.log(`timeline: role=${tl.role} name=${JSON.stringify(tl.name)} description=${JSON.stringify(tl.desc)}`);
  expect(tl.role === "group" && /^Timeline/.test(tl.name ?? ""), "the timeline is a named group");
  expect(/grid/.test(tl.desc ?? "") && /keyboard/.test(tl.desc ?? ""), "its description points to the grid as the keyboard way through");
  await page.keyboard.press("Shift+Tab");
  expect((await here()).grid, "Shift+Tab from the timeline lands in the grid");

  // ── 3. The grid by keys ──────────────────────────────────────────────────────────────────────
  await toGrid();
  const active = () => page.evaluate(() => {
    const g = document.querySelector(".grid-root");
    const id = g?.getAttribute("aria-activedescendant");
    const c = id ? document.getElementById(id) : null;
    return { id, text: c?.textContent.trim() ?? null, col: c?.getAttribute("aria-colindex") ?? null };
  });
  const a0 = await active();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await settle(page);
  const a1 = await active();
  expect(a1.id && a1.id !== a0.id && !!a1.text, `↓ moves the active cell, and aria-activedescendant names it (${a0.text} → ${a1.text})`);
  await page.keyboard.press("Tab");
  await settle(page);
  const a2 = await active();
  expect(a2.col !== a1.col && (await here()).grid, `Tab moves one cell right inside the grid (col ${a1.col} → ${a2.col})`);
  await page.keyboard.press("Shift+Tab");
  await settle(page);
  const a3 = await active();
  const sel = await page.evaluate(() => document.querySelectorAll('[role="gridcell"][aria-selected="true"]').length);
  expect(a3.col === a1.col && sel === 1, `Shift+Tab moves back left, and does not extend the selection (${sel} selected)`);
  await page.keyboard.press("Enter");
  await settle(page);
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Keyboard edit");
  await page.keyboard.press("Enter");
  await settle(page, 300);
  const edited = await page.evaluate((id) => document.getElementById(id)?.textContent.trim(), a1.id);
  expect(edited === "Keyboard edit", `Enter, typing and Enter edit the cell (${JSON.stringify(edited)})`);
  expect((await here()).grid, "focus is back on the grid after the edit");
  await page.keyboard.press("Control+z");
  await settle(page, 300);
  const undone = await page.evaluate((id) => document.getElementById(id)?.textContent.trim(), a1.id);
  expect(undone === a1.text, `Ctrl+Z undoes it (${JSON.stringify(undone)})`);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await page.keyboard.type("zzz");
  await page.keyboard.press("Escape");
  await settle(page, 200);
  const kept = await active();
  expect(kept.text !== "zzz" && !kept.text?.endsWith("zzz"), `Esc cancels an edit (${JSON.stringify(kept.text)})`);

  // The grid's body scrolls by the grid's own keys — why axe's "scrollable region must be focusable"
  // is answered by the grid (a11y-axe.steps.mjs, KNOWN). A short window, so the rows overflow.
  await page.setViewportSize({ width: 1600, height: 420 });
  await settle(page, 400);
  await toGrid();
  const body = () => page.evaluate(() => {
    const s = document.querySelector(".grid-root > div:nth-child(2)");
    return s ? { top: s.scrollTop, room: s.scrollHeight - s.clientHeight } : null;
  });
  const before = await body();
  await page.keyboard.press("Control+End");
  await settle(page, 300);
  const after = await body();
  const seen = await page.evaluate(() => {
    const g = document.querySelector(".grid-root");
    const c = document.getElementById(g?.getAttribute("aria-activedescendant") ?? "");
    const s = document.querySelector(".grid-root > div:nth-child(2)");
    if (!c || !s) return false;
    const a = c.getBoundingClientRect();
    const b = s.getBoundingClientRect();
    return a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
  });
  console.log(`grid body scroll: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  expect(before && before.room > 0, `the short window makes the grid scroll (${before?.room}px of room)`);
  expect(after && after.top > before.top && seen, `Ctrl+End in the grid scrolls its body to the last row, and the active cell is on screen (${before?.top} → ${after?.top})`);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await settle(page, 400);

  // ── 4. Dialogs ───────────────────────────────────────────────────────────────────────────────
  const DIALOGS = [
    { label: "Settings", open: () => page.keyboard.press("Control+,"), scope: '[aria-modal="true"][aria-labelledby="settings-title"]' },
    { label: "Command palette", open: () => page.keyboard.press("Control+Shift+P"), scope: "[data-command-palette]" },
    { label: "Search everything", open: () => page.keyboard.press("Control+Shift+F"), scope: "[data-search-box]" },
    { label: "Add a column", open: () => menuKeys("Insert", "Column…"), scope: '[role="dialog"][aria-modal="true"]' },
    { label: "New schedule", open: () => menuKeys("File", "New…"), scope: '[role="dialog"][aria-modal="true"]' },
    { label: "Save as template", open: () => menuKeys("File", "Save as template…"), scope: '[role="dialog"][aria-modal="true"]' },
    { label: "Gantt as PNG", open: () => menuKeys("File", "Export", "Gantt as PNG…"), scope: '[role="dialog"][aria-modal="true"]' },
    { label: "Calendars", open: () => menuKeys("Schedule", "Calendars…"), scope: '[role="dialog"][aria-modal="true"]' },
    { label: "Print / plot", open: () => menuKeys("File", "Print / plot…"), scope: '[role="dialog"][aria-label="Output preview"]' },
    // The Help dialogs are the vendored licensing module's; named by their heading (`named`) and
    // trapped by its own `focusTrap.ts` since 2026-10-07.
    { label: "License", open: () => menuKeys("Help", "License…"), scope: '.lic-overlay[aria-modal="true"]', named: /^Licen[cs]e$/ },
    { label: "Acknowledgements", open: () => menuKeys("Help", "Acknowledgements…"), scope: '.lic-overlay[aria-modal="true"]', named: /^Acknowledgements$/ },
    { label: "About", open: () => menuKeys("Help", "About Amalgative Sequence"), scope: '.lic-overlay[aria-modal="true"]', named: /^Amalgative Sequence/ }, // self-repo-name-ok — the product name in the menu and heading, not a path
  ];
  for (const d of DIALOGS) {
    await toGrid();
    try {
      await d.open();
    } catch (e) {
      expect(false, `[${d.label}] opens by keyboard: ${e.message}`);
      continue;
    }
    const up = await page.locator(d.scope).first().waitFor({ state: "visible", timeout: 3000 }).then(() => true, () => false);
    expect(up, `[${d.label}] opens by keyboard`);
    if (!up) continue;
    await settle(page, 300);
    if (d.named) {
      const name = await page.evaluate((s) => {
        const el = document.querySelector(s);
        const by = el?.getAttribute("aria-labelledby");
        return (by ? document.getElementById(by)?.textContent : el?.getAttribute("aria-label"))?.trim() ?? null;
      }, d.scope);
      expect(d.named.test(name ?? ""), `[${d.label}] ⛔ the dialog is NAMED by its heading (${JSON.stringify(name)})`);
    }
    const n = await walk(d.label, d.scope);
    console.log(`[${d.label}] ${n} controls walked`);
    if (d.label === "Settings") await shot("a11y-ring-dialog-dark");
    await escapeBack(d.label, d.scope);
  }

  // ── 4b. About's links, by keys: the licence and the notices, and Back (open source, 0.6.4) ──
  // The About box names the licence and leads to its text and to the Acknowledgements. Pressing a
  // link swaps the dialog's view, which unmounts the button that had focus — focus must land in the
  // new view, not on <body>, and Back must return to About.
  {
    const scope = '.lic-overlay.lic-help[aria-modal="true"]';
    const heading = () => page.evaluate((s) => {
      const el = document.querySelector(s);
      const by = el?.getAttribute("aria-labelledby");
      return (by && document.getElementById(by)?.textContent?.trim()) || null;
    }, scope);
    const inside = () => page.evaluate((s) => !!document.activeElement?.closest(s), scope);
    await toGrid();
    await menuKeys("Help", "About Amalgative Sequence"); // self-repo-name-ok — the menu row's label, not a path
    await page.locator(scope).first().waitFor({ state: "visible", timeout: 3000 });
    await settle(page, 300);
    for (const [button, named] of [["Read the license", /^Licen[cs]e$/], ["Acknowledgements", /^Acknowledgements$/]]) {
      expect(await tabTo((h) => h.name === button), `[About] Tab reaches "${button}"`);
      await page.keyboard.press("Enter");
      await settle(page, 300);
      const h = await heading();
      expect(named.test(h ?? ""), `[About ▸ ${button}] the dialog now shows it, named by its heading (${JSON.stringify(h)})`);
      expect(await inside(), `[About ▸ ${button}] ⛔ focus lands INSIDE the new view, not on <body>`);
      if (button === "Read the license") await shot("a11y-about-licence");
      // ⚠ BACKWARDS: Back sits in the footer, after every notice row in Acknowledgements — Shift+Tab
      // wraps from the first stop to Close, then Back. ⚠ And it may ALREADY be on Back: the notices
      // load after the view swaps, so at that moment Back and Close are the only stops there are.
      let back = (await here()).name === "Back";
      for (let i = 0; i < 6 && !back; i++) {
        await page.keyboard.press("Shift+Tab");
        back = (await here()).name === "Back";
      }
      expect(back, `[About ▸ ${button}] Shift+Tab reaches Back`);
      await page.keyboard.press("Enter");
      await settle(page, 300);
      expect(/^Amalgative Sequence/.test((await heading()) ?? ""), `[About ▸ ${button}] Back returns to About`); // self-repo-name-ok — the About heading
    }
    await escapeBack("About (after its links)", scope);
  }

  // Find and replace is NOT modal: focus goes in, Esc closes, focus comes back; Tab may leave.
  await toGrid();
  await page.keyboard.press("Control+h");
  await page.locator("[data-find-replace]").waitFor({ state: "visible", timeout: 3000 });
  expect(await page.evaluate(() => !!document.activeElement?.closest("[data-find-replace]")), "[Find and replace] focus lands in it");
  const live = await page.evaluate(() => {
    const c = document.querySelector("[data-find-count]");
    return c ? c.getAttribute("role") || c.getAttribute("aria-live") || c.closest('[role="status"], [aria-live]')?.getAttribute("role") : null;
  });
  expect(!!live, `[Find and replace] the match count is a live region (${live})`);
  const dialogName = await page.evaluate(() => {
    const d = document.querySelector("[data-find-replace]");
    const by = d?.getAttribute("aria-labelledby");
    return d?.getAttribute("aria-label") || (by && document.getElementById(by)?.textContent) || null;
  });
  expect(!!dialogName, `[Find and replace] the dialog is named (${dialogName})`);
  await escapeBack("Find and replace", "[data-find-replace]");

  // ── 5. Rail panels by keys ───────────────────────────────────────────────────────────────────
  const rail = '[role="toolbar"][aria-label="Panels"]';
  const ids = await page.locator(`${rail} [data-panel]`).evaluateAll((els) => els.filter((e) => e.getAttribute("aria-disabled") !== "true").map((e) => e.getAttribute("data-panel")));
  const railTabStops = await page.locator(`${rail} [data-panel]`).evaluateAll((els) => els.filter((e) => e.tabIndex >= 0).length);
  console.log(`rail: ${ids.length} panels, ${railTabStops} of them in the Tab order`);
  for (const id of ids) {
    if (["schedule", "detail", "settings"].includes(id)) continue;
    await page.evaluate(({ rail, id }) => document.querySelector(`${rail} [data-panel="${id}"]`)?.focus(), { rail, id });
    await page.keyboard.press("Enter");
    await settle(page, 400);
    const open = await page.evaluate(() => globalThis.__sqWorkspace?.getState().workspace.rail.open);
    expect(open === id, `[panel ${id}] Enter on its rail icon opens it (${open})`);
    const drawer = `${rail} + .ui-scaled`;
    const n = await stopsIn(drawer);
    let inside = 0;
    let left = false;
    for (let i = 0; i < n + 3; i++) {
      await page.keyboard.press("Tab");
      const h = await here();
      const inDrawer = await page.evaluate((s) => !!document.activeElement?.closest(s), drawer);
      if (inDrawer) {
        inside++;
        if (!h.ring) noRing.push(`panel ${id}: ${h.tag} "${h.name}"`);
      } else if (inside > 0) { left = true; break; }
    }
    expect(n <= 0 || inside > 0, `[panel ${id}] Tab from its icon goes into the panel (${inside} of ${n} stops)`);
    expect(n <= 0 || left, `[panel ${id}] Tab leaves the panel again — no trap`);
    await page.evaluate(({ rail, id }) => document.querySelector(`${rail} [data-panel="${id}"]`)?.focus(), { rail, id });
    await page.keyboard.press("Enter");
    await settle(page, 200);
  }

  // ── 6. Focus rings, both themes ──────────────────────────────────────────────────────────────
  for (const theme of ["Dark", "Light"]) {
    await setTheme(page, theme);
    await page.mouse.move(800, 995);
    await toGrid();
    await page.keyboard.press("Control+,");
    await page.locator('[aria-modal="true"][aria-labelledby="settings-title"]').waitFor({ state: "visible", timeout: 3000 });
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await settle(page, 150);
    await shot(`a11y-ring-settings-${theme.toLowerCase()}`);
    await page.keyboard.press("Escape");
    await settle(page, 200);
    await page.evaluate(() => document.querySelector('[role="toolbar"][aria-label="Toolbar"] button:not([aria-disabled="true"])')?.focus());
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await settle(page, 150);
    await shot(`a11y-ring-toolbar-${theme.toLowerCase()}`);
    await page.evaluate(() => document.querySelector('[data-surface="timeline"]')?.focus());
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("End");
    await page.keyboard.press("Tab");
    await settle(page, 150);
    await shot(`a11y-ring-timeline-${theme.toLowerCase()}`);
  }
  await setTheme(page, "Dark");

  console.log(`\ncontrols with no visible focus ring: ${noRing.length}`);
  for (const r of [...new Set(noRing)]) console.log(`  ${r}`);
  expect(noRing.length === 0, `every control reached by Tab shows a focus ring (${new Set(noRing).size} do not)`);
  expect(errors.length === 0, `no console errors (${errors.slice(0, 3).join(" | ")})`);
};
