/**
 * PROBE — the 0.6.5 accessibility re-walk: every surface new in 0.6.5, by KEYBOARD, with axe-core
 * over each in the dark AND the light theme.
 *
 *   PORT=1531 npm run dev &      # any free port
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/a11y-065.steps.mjs --port 1531 --shots /tmp/a11y-065
 *   lsof -ti:1531 -sTCP:LISTEN | xargs -r kill
 *
 * The standard is the 2026-10-06 pass's (`spec.md` §3.1, `a11y-keyboard.steps.mjs`): focus lands in a
 * modal, Tab stays in it, every stop shows a ring, Esc closes it, focus comes BACK to where it came
 * from; every control is named; a notice is a live region; nothing is said by colour alone.
 *
 * On the Worked example, keys only from the moment each surface is opened (state that is not under
 * test — a scenario, a person — is set up through the stores):
 *   1. Insert ▸ Recurring task… by F10 and the arrows: walked; Esc → back on the grid. Opened again,
 *      a name typed, Enter inserts. The ↻ beside it is named "Repeats: …"; the timeline, focused on
 *      that row, SAYS it repeats (the Gantt draws marks there, not a bar). Change how it repeats…
 *      by keys: walked; Esc → back on the grid.
 *   2. Insert ▸ Save as task template… by keys: walked; Enter saves. From task template… by keys:
 *      walked; the template's radio is named by the template, not by its Rename/Export/Delete
 *      buttons; Rename, then Esc → focus back on Rename; Delete → focus on Keep, Keep → back on
 *      Delete; the dialog's error line is a live region.
 *   3. Scenarios panel: Compare scenarios… by Enter → the view takes focus, is walked, Adopt this
 *      scenario… moves focus INTO the confirmation, Cancel puts it back on the Adopt button, Esc
 *      closes and focus is back on the panel's Compare scenarios… button. Its note is a live region.
 *   4. Show on the Gantt by keys: the status bar's ghost-bar strip; the timeline names the scenario
 *      its comparison is against; Stop by keys leaves focus somewhere, not on <body>.
 *   5. Edit (the panel's button) by keys: the Editing-scenario banner; its Return to the live
 *      schedule by Enter → the banner goes and focus does not drop to <body>.
 *   6. Resources panel ▸ a person ▸ Calendar: a day off is not shown by colour alone; removing a
 *      leave line by its ✕ leaves focus in the section; the section's error is a live region.
 *   7. Spot-checks: Help ▸ License… and About by keys; the command palette.
 *
 * LOOK AT THE SHOTS: rings on the focused control, the banner and the strip readable in both themes.
 */
import { openWorkedExample, collectErrors } from "./sweep-lib.mjs";
import { axe, describe as describeAxe } from "./a11y-lib.mjs";

const settle = (page, ms = 200) => page.waitForTimeout(ms);

/**
 * axe findings that are known and not this walk's to fix, keyed `rule @ selector fragment`, with why.
 * ⚠ The same entry as `a11y-axe.steps.mjs`'s KNOWN — one reason, kept in step by hand.
 */
const KNOWN = {
  "scrollable-region-focusable @ .grid-root > div": "scrolled by the grid's own keys from its focusable container",
};

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await openWorkedExample(page);
  await page.mouse.move(800, 995);

  /** The focused element, described. */
  const here = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return { key: "body", name: "body", ring: false, tag: "body", grid: false };
      const cs = getComputedStyle(a);
      const outline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 1;
      const shadow = cs.boxShadow && cs.boxShadow !== "none";
      const name = (a.getAttribute("aria-label") || a.getAttribute("title") || a.textContent || a.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ").slice(0, 60);
      const path = [];
      for (let n = a; n && n !== document.body; n = n.parentElement) path.unshift([...(n.parentElement?.children ?? [])].indexOf(n));
      return {
        key: path.join("."),
        name,
        text: (a.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60),
        tag: a.tagName.toLowerCase() + (a.getAttribute("role") ? `[${a.getAttribute("role")}]` : ""),
        ring: outline || !!shadow,
        grid: !!a.closest(".grid-root"),
        timeline: !!a.closest('[data-surface="timeline"]'),
      };
    });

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
  /** Tab then Shift+Tab around `scope`: never leaves, reaches every stop, every stop ringed. */
  const walk = async (label, scope) => {
    const n = await stopsIn(scope);
    expect(n > 0, `[${label}] has controls to Tab to (${n})`);
    const at0 = await here();
    expect(await page.evaluate((s) => !!document.activeElement?.closest(s), scope), `[${label}] focus lands INSIDE it on open (on ${at0.tag} "${at0.name}")`);
    const seen = new Map();
    let escaped = null;
    for (const shift of [false, true]) {
      // ⚠ ×3: a date field is THREE Tab stops in Chromium (day, month, year), all one control.
      for (let i = 0; i < n * 3 + 2; i++) {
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
  };

  /** Every role=dialog / aria-modal element on the page, with its accessible name. */
  const dialogsNamed = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[role="dialog"]')].map((d) => {
        const by = d.getAttribute("aria-labelledby");
        return { modal: d.getAttribute("aria-modal") === "true", name: (d.getAttribute("aria-label") || (by && document.getElementById(by)?.textContent) || "").trim() };
      }),
    );
  const dialogOk = async (label) => {
    const ds = await dialogsNamed();
    expect(ds.length > 0 && ds.every((d) => d.modal && d.name), `[${label}] role=dialog, aria-modal and a name (${JSON.stringify(ds)})`);
  };

  /** Open a menu item by KEYS: F10, → to the title, ↓ into it, ↓ to the row, → for a submenu, Enter. */
  const menuKeys = async (...labels) => {
    await page.keyboard.press("F10");
    await settle(page, 150);
    for (let i = 0; i < 12; i++) {
      const t = await page.evaluate(() => (document.activeElement?.getAttribute("data-menu-title") !== null ? document.activeElement.textContent.trim() : null));
      if (t === labels[0]) break;
      await page.keyboard.press("ArrowRight");
      await settle(page, 60);
    }
    await page.keyboard.press("ArrowDown");
    await settle(page, 150);
    for (let d = 1; d < labels.length; d++) {
      let found = false;
      for (let i = 0; i < 50; i++) {
        const row = await page.evaluate(() => (document.activeElement?.querySelector("span")?.textContent ?? document.activeElement?.textContent ?? "").trim());
        if (row.startsWith(labels[d])) {
          found = true;
          break;
        }
        await page.keyboard.press("ArrowDown");
        await settle(page, 40);
      }
      if (!found) throw new Error(`no "${labels[d]}" in ${labels.slice(0, d).join(" ▸ ")}`);
      await page.keyboard.press(d < labels.length - 1 ? "ArrowRight" : "Enter");
      await settle(page, 350);
    }
  };

  const toGridRow = async (name) => {
    await page.evaluate((name) => {
      const st = globalThis.__sqStore.getState();
      const row = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === name);
      st.select(row.id, st.sheet.columns[0].id);
      document.querySelector(".grid-root")?.focus();
    }, name);
    await settle(page);
  };

  /** Esc closes `scope`; focus comes back as `back(here())` says. */
  const escapeBack = async (label, scope, back, what) => {
    await page.keyboard.press("Escape");
    await settle(page, 300);
    expect((await page.locator(scope).count()) === 0, `[${label}] Esc closes it`);
    const h = await here();
    expect(back(h), `[${label}] focus comes back to ${what} — on ${h.tag} "${h.name}"`);
  };

  // ── axe, both themes ─────────────────────────────────────────────────────────────────────────
  /**
   * The theme switch exactly as the app makes it — `applyTheme` writes the tokens AND the colours
   * derived from them (`--accent-fg`, `--danger-fg`, `--warning`) on the root. Swapping the tokens
   * alone leaves a dark theme's derived foreground on a light accent, and axe then reports a
   * contrast failure no person ever sees.
   */
  const setTokens = (p) =>
    page.evaluate(async (p) => {
      const m = await import("/src/theme/themes.ts");
      m.applyTheme(m.THEME_PRESETS[p]);
    }, p);
  const found = [];
  const known = (v, n) => Object.keys(KNOWN).some((k) => k.split(" @ ")[0] === v.id && n.target.includes(k.split(" @ ")[1]));
  const scan = async (surface, scope = null) => {
    const dark = (await axe(page, { scope, minImpact: "moderate" })).map((v) => ({ ...v, nodes: v.nodes.filter((n) => !known(v, n)) })).filter((v) => v.nodes.length);
    await setTokens("light");
    await settle(page, 80);
    const light = (await axe(page, { scope, minImpact: "moderate" })).filter((v) => v.id === "color-contrast");
    await shot(`${surface.replace(/\W+/g, "-")}-light`);
    await setTokens("dark");
    await settle(page, 80);
    const all = [...dark.map((v) => ({ ...v, theme: "dark" })), ...light.map((v) => ({ ...v, theme: "light" }))];
    for (const v of all) found.push({ surface, ...v });
    console.log(`${all.length ? "!!" : "  "} axe ${surface}${all.length ? `\n${describeAxe(all)}` : ""}`);
    expect(all.length === 0, `[${surface}] axe: no moderate-or-worse violation in either theme (${all.map((v) => `${v.theme}:${v.id}`).join(", ")})`);
  };

  // ── 1. Recurring task ────────────────────────────────────────────────────────────────────────
  const recDialog = '[role="dialog"]:has([data-recurrence-dialog])';
  await toGridRow("Blinding");
  await menuKeys("Insert", "Recurring task…");
  expect((await page.locator(recDialog).count()) === 1, "[Recurring task] F10 ▸ Insert ▸ Recurring task… opens it");
  await dialogOk("Recurring task");
  const recErr = await page.evaluate((s) => {
    const foot = document.querySelector(`${s} .modal-foot`);
    const live = foot?.querySelector('[aria-live], [role="status"], [role="alert"]');
    return live ? live.getAttribute("aria-live") || live.getAttribute("role") : null;
  }, recDialog);
  expect(!!recErr, `[Recurring task] the dialog's error line is a live region (${recErr})`);
  await walk("Recurring task", recDialog);
  await shot("recurring-dialog");
  await scan("Recurring task dialog");
  await escapeBack("Recurring task", recDialog, (h) => h.grid, "the grid");

  await menuKeys("Insert", "Recurring task…");
  await page.keyboard.type("Site meeting");
  await page.keyboard.press("Enter");
  await settle(page, 500);
  expect((await page.locator(recDialog).count()) === 0, "[Recurring task] Enter in the name inserts it");
  const recId = await page.evaluate(() => Object.keys(globalThis.__sqStore.getState().sheet.recurrences)[0] ?? null);
  expect(!!recId, "[Recurring task] a recurring task exists");
  const marker = await page.evaluate(() => {
    const m = document.querySelector("[data-row-repeats]");
    return m ? { role: m.getAttribute("role"), name: m.getAttribute("aria-label") } : null;
  });
  expect(marker?.role === "img" && /^Repeats: /.test(marker?.name ?? ""), `[↻] the grid's marker is named in words (${JSON.stringify(marker)})`);
  await page.evaluate((id) => {
    const st = globalThis.__sqStore.getState();
    st.select(id, st.sheet.columns[0].id);
    document.querySelector('[data-surface="timeline"]')?.focus();
  }, recId);
  await settle(page, 300);
  const tlRec = await page.evaluate(() => document.querySelector('[data-surface="timeline"]')?.getAttribute("aria-label") ?? "");
  expect(/repeats/i.test(tlRec), `[Gantt] the timeline says the selected row repeats — it draws marks, not a bar (${tlRec})`);
  await page.evaluate(() => document.querySelector(".grid-root")?.focus());
  await menuKeys("Insert", "Change how it repeats…");
  expect((await page.locator(recDialog).count()) === 1, "[Change how it repeats] opens by keys");
  await dialogOk("Change how it repeats");
  await walk("Change how it repeats", recDialog);
  await scan("Change how it repeats dialog");
  await escapeBack("Change how it repeats", recDialog, (h) => h.grid, "the grid");

  // ── 2. Task templates ────────────────────────────────────────────────────────────────────────
  const saveDlg = '[role="dialog"]:has([data-surface="save-task-template"])';
  const insDlg = '[role="dialog"]:has([data-surface="insert-task-template"])';
  await toGridRow("Pour slab");
  await menuKeys("Insert", "Save as task template…");
  expect((await page.locator(saveDlg).count()) === 1, "[Save as task template] opens by keys");
  await dialogOk("Save as task template");
  await walk("Save as task template", saveDlg);
  await scan("Save as task template dialog");
  await escapeBack("Save as task template", saveDlg, (h) => h.grid, "the grid");
  await menuKeys("Insert", "Save as task template…");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Pour a slab");
  await page.keyboard.press("Enter");
  await settle(page, 400);
  expect((await page.locator(saveDlg).count()) === 0, "[Save as task template] Enter saves it");

  await menuKeys("Insert", "From task template…");
  expect((await page.locator(insDlg).count()) === 1, "[From task template] opens by keys");
  await dialogOk("From task template");
  const radioName = await page.evaluate(() => {
    const r = document.querySelector('[data-surface="insert-task-template"] input[type="radio"]');
    if (!r) return null;
    const by = r.getAttribute("aria-labelledby");
    return by ? by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim() : (r.getAttribute("aria-label") ?? r.closest("label")?.textContent ?? "").trim();
  });
  expect(radioName === "Pour a slab", `[From task template] the radio is named by the template alone, not by its buttons (${JSON.stringify(radioName)})`);
  await walk("From task template", insDlg);
  await scan("From task template dialog");
  // Rename, then Esc: the inline editor goes, focus returns to Rename — and the dialog stays open.
  await page.locator(`${insDlg} button`, { hasText: /^Rename$/ }).first().focus();
  await page.keyboard.press("Enter");
  await settle(page);
  let h = await here();
  expect(h.tag === "input" && /New name for/.test(h.name), `[From task template] Rename puts focus in the name field (${h.tag} "${h.name}")`);
  await page.keyboard.press("Escape");
  await settle(page);
  h = await here();
  expect((await page.locator(insDlg).count()) === 1, "[From task template] Esc in the rename field cancels the rename, not the dialog");
  expect(h.text === "Rename", `[From task template] after cancelling a rename focus is back on Rename (${h.tag} "${h.name}")`);
  await page.locator(`${insDlg} button`, { hasText: /^Delete$/ }).first().focus();
  await page.keyboard.press("Enter");
  await settle(page);
  h = await here();
  expect(h.text === "Keep", `[From task template] Delete asks, with focus on the safe answer, Keep (${h.tag} "${h.name}")`);
  await page.keyboard.press("Enter");
  await settle(page);
  h = await here();
  expect(h.text === "Delete", `[From task template] Keep puts focus back on Delete (${h.tag} "${h.name}")`);
  await shot("insert-task-template");
  await escapeBack("From task template", insDlg, (h) => h.grid, "the grid");

  // ── 3. Compare scenarios ─────────────────────────────────────────────────────────────────────
  await page.evaluate(() => document.querySelector('[data-panel="scenarios"]')?.click());
  await settle(page, 300);
  await page.getByPlaceholder("Recovery — 6 week pull…").fill("As planned");
  await page.getByRole("button", { name: "Fork this schedule" }).click();
  await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const strip = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === "Strip formwork");
    st.setCell(strip.id, st.sheet.columns.find((c) => c.system === "duration").id, "5d");
  });
  await settle(page, 300);
  expect((await page.evaluate(() => globalThis.__sqStore.getState().sheet.scenarios.length)) === 1, "[Scenarios] a scenario to compare");
  await scan("Scenarios panel with a scenario");
  const compareBtn = page.getByRole("button", { name: "Compare scenarios…" }).last();
  await compareBtn.focus();
  await page.keyboard.press("Enter");
  await settle(page, 400);
  const cmp = "[data-scenario-compare]";
  expect((await page.locator(cmp).count()) === 1, "[Compare scenarios] Enter on the panel's button opens it");
  await dialogOk("Compare scenarios");
  const noteLive = await page.evaluate(() => {
    const n = document.querySelector("[data-compare-note]");
    return n ? n.getAttribute("aria-live") || n.getAttribute("role") : null;
  });
  expect(!!noteLive, `[Compare scenarios] its note (export written, adopted) is a live region, there before it speaks (${noteLive})`);
  await walk("Compare scenarios", cmp);
  await shot("compare");
  await scan("Compare scenarios view");
  // Adopt…: focus moves into the confirmation; Cancel puts it back on the button.
  await page.getByRole("button", { name: "Adopt this scenario…" }).first().focus();
  await page.keyboard.press("Enter");
  await settle(page, 300);
  h = await here();
  const inConfirm = await page.evaluate(() => !!document.activeElement?.closest("[data-adopt-confirm]"));
  expect(inConfirm, `[Compare scenarios] Adopt this scenario… moves focus into the confirmation (${h.tag} "${h.name}")`);
  await shot("compare-adopt-confirm");
  await scan("Compare scenarios, Adopt confirmation");
  await page.locator("[data-adopt-confirm] button", { hasText: /^Cancel$/ }).focus();
  await page.keyboard.press("Enter");
  await settle(page, 300);
  h = await here();
  expect(h.text === "Adopt this scenario…", `[Compare scenarios] Cancel puts focus back on Adopt this scenario… (${h.tag} "${h.name}")`);
  // Only changed tasks, by Space.
  await page.getByLabel("Only changed tasks").focus();
  await page.keyboard.press("Space");
  await settle(page, 200);
  expect(!(await page.getByLabel("Only changed tasks").isChecked()), "[Compare scenarios] Space toggles Only changed tasks");
  await escapeBack("Compare scenarios", cmp, (h) => h.text === "Compare scenarios…", "the panel's Compare scenarios… button that opened it");

  // ── 4. Ghost bars: Show on the Gantt, the status-bar strip, the timeline's words, Stop ────────
  await compareBtn.focus();
  await page.keyboard.press("Enter");
  await settle(page, 400);
  await page.getByRole("button", { name: "Show on the Gantt" }).first().focus();
  await page.keyboard.press("Enter");
  await settle(page, 500);
  const strip = page.locator("[data-scenario-overlay]");
  expect((await strip.count()) === 1, "[ghost bars] the status bar names the scenario shown");
  await scan("Ghost-bar status-bar strip", "[data-scenario-overlay]");
  await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const strip = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === "Strip formwork");
    st.select(strip.id, st.sheet.columns[0].id);
    document.querySelector('[data-surface="timeline"]')?.focus();
  });
  await settle(page, 300);
  const tlGhost = await page.evaluate(() => document.querySelector('[data-surface="timeline"]')?.getAttribute("aria-label") ?? "");
  expect(/As planned/.test(tlGhost), `[ghost bars] the timeline compares against the scenario it draws, by name (${tlGhost})`);
  await shot("ghost-bars");
  await strip.getByRole("button", { name: "Stop showing the scenario on the Gantt" }).focus();
  await page.keyboard.press("Enter");
  await settle(page, 300);
  h = await here();
  expect((await strip.count()) === 0, "[ghost bars] Stop takes them off");
  expect(h.key !== "body", `[ghost bars] after Stop, focus is not dropped on <body> (${h.tag} "${h.name}")`);

  // ── 5. Editing a scenario: the panel's Edit, the banner, Return to the live schedule ──────────
  await page.evaluate(() => document.querySelector('[data-panel="scenarios"]')?.getAttribute("aria-pressed") !== "true" && document.querySelector('[data-panel="scenarios"]')?.click());
  await settle(page, 300);
  const editBtn = page.locator("[data-scenario-edit]").first();
  await editBtn.focus();
  await page.keyboard.press("Enter");
  await settle(page, 500);
  const banner = page.locator("[data-scenario-edit-banner]");
  expect((await banner.count()) === 1, "[scenario edit] Edit by Enter opens the banner");
  h = await here();
  expect(h.text === "Return to live", `[scenario edit] the panel's button becomes Return to live with focus kept on it (${h.tag} "${h.name}")`);
  const bannerRole = await banner.getAttribute("role");
  expect(bannerRole === "status", `[scenario edit] the banner is announced (role=${bannerRole})`);
  await shot("scenario-edit-banner");
  await scan("Editing-scenario banner", "[data-scenario-edit-banner]");
  await scan("Status bar while editing a scenario", "[data-scenario-editing]");
  await banner.getByRole("button", { name: "Return to the live schedule" }).focus();
  await page.keyboard.press("Enter");
  await settle(page, 500);
  h = await here();
  expect((await banner.count()) === 0, "[scenario edit] Return to the live schedule takes the banner away");
  expect(h.key !== "body", `[scenario edit] after Return, focus is not dropped on <body> (${h.tag} "${h.name}")`);

  // ── 6. A person's calendar ──────────────────────────────────────────────────────────────────
  await page.evaluate(() => document.querySelector('[data-panel="resources"]')?.click());
  await settle(page, 300);
  await page.getByLabel("Resourcing on this project").check({ timeout: 3000 });
  await page.getByPlaceholder("Name…").fill("A. Mason");
  await page.getByRole("button", { name: "Add resource" }).click();
  await settle(page, 200);
  const calBtn = page.getByRole("button", { name: /^[▸▾] Calendar/ }).first();
  await calBtn.focus();
  await page.keyboard.press("Enter");
  await settle(page, 300);
  const section = page.locator("[data-resource-calendar]").first();
  expect((await section.count()) === 1, "[resource calendar] opens by Enter");
  // A day off: not by colour alone.
  const fri = section.getByRole("button", { name: "Fri", exact: true });
  await fri.focus();
  await page.keyboard.press("Enter");
  await settle(page, 300);
  const look = await section.evaluate((s) => {
    const btn = (t) => [...s.querySelectorAll('[role="group"] button')].find((b) => b.textContent.trim() === t);
    const css = (b) => {
      const c = getComputedStyle(b);
      return { color: c.color, decoration: c.textDecorationLine, border: c.borderStyle, weight: c.fontWeight, bg: c.backgroundColor };
    };
    return { on: css(btn("Thu")), off: css(btn("Fri")), pressed: btn("Fri").getAttribute("aria-pressed") };
  });
  const shapeDiffers = look.on.decoration !== look.off.decoration || look.on.border !== look.off.border || look.on.weight !== look.off.weight;
  expect(look.pressed === "false", `[resource calendar] Fri is a day off to a screen reader (aria-pressed=${look.pressed})`);
  expect(shapeDiffers, `[resource calendar] a day off differs from a working day by more than colour (${JSON.stringify(look)})`);
  await page.keyboard.press("Enter");
  await settle(page, 300);
  await page.getByLabel("First day of A. Mason's leave").fill("2026-01-07");
  await page.getByRole("button", { name: "Add leave" }).click();
  await settle(page, 300);
  const errLive = await section.evaluate(() => true);
  void errLive;
  await page.getByRole("button", { name: "Remove 2026-01-07" }).focus();
  await page.keyboard.press("Enter");
  await settle(page, 300);
  h = await here();
  expect(h.key !== "body", `[resource calendar] removing a leave line by its ✕ leaves focus in the section, not on <body> (${h.tag} "${h.name}")`);
  // The section's error line: a live region, so a refused entry is heard.
  await page.getByLabel("First day of A. Mason's leave").fill("");
  await page.getByRole("button", { name: "Add leave" }).focus();
  await page.keyboard.press("Enter");
  await settle(page, 300);
  const calErr = await section.evaluate((s) => {
    const live = s.querySelector('[role="alert"], [role="status"], [aria-live]');
    return live ? { role: live.getAttribute("role") || live.getAttribute("aria-live"), text: live.textContent.trim() } : null;
  });
  expect(!!calErr && /first day/i.test(calErr.text), `[resource calendar] a refused entry is said in a live region (${JSON.stringify(calErr)})`);
  await shot("resource-calendar");
  await scan("Resource calendar section", "[data-resource-calendar]");

  // ── 7. Spot-checks ──────────────────────────────────────────────────────────────────────────
  await page.evaluate(() => document.querySelector(".grid-root")?.focus());
  for (const item of ["License…", "About Amalgative Sequence"]) {
    await menuKeys("Help", item);
    const ds = await page.evaluate(() => [...document.querySelectorAll('[aria-modal="true"]')].map((d) => d.getAttribute("aria-label") || document.getElementById(d.getAttribute("aria-labelledby") || "")?.textContent || ""));
    expect(ds.length === 1 && ds[0].trim().length > 0, `[Help ▸ ${item}] a named modal (${JSON.stringify(ds)})`);
    await page.keyboard.press("Escape");
    await settle(page, 300);
    h = await here();
    expect(h.grid, `[Help ▸ ${item}] Esc closes it and focus is back on the grid (${h.tag} "${h.name}")`);
  }
  await page.keyboard.press("Control+Shift+P");
  await settle(page, 300);
  const pal = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"][aria-modal="true"]');
    return d ? (d.getAttribute("aria-label") || "").trim() : null;
  });
  expect(!!pal, `[command palette] a named modal (${pal})`);
  if (pal) {
    await page.keyboard.press("Escape");
    await settle(page, 300);
    expect((await here()).grid, "[command palette] Esc and focus is back on the grid");
  }

  // An export report: File ▸ Export ▸ XER… by keys — the recurring task's "pattern not carried" is said
  // there. The panel is a named region, its ✕ is named in words, and its arrival is announced.
  await page.evaluate(() => document.querySelector(".grid-root")?.focus());
  await menuKeys("File", "Export", "XER…");
  await settle(page, 800);
  const result = await page.evaluate(() => {
    const r = document.querySelector("[data-action-result]");
    const said = document.querySelector("[data-action-result-said]");
    const close = r ? [...r.querySelectorAll("button")].find((b) => b.textContent.trim() === "✕") : null;
    return r ? { role: r.getAttribute("role"), name: r.getAttribute("aria-label"), close: close?.getAttribute("aria-label") ?? null, said: said?.textContent ?? null, saidLive: said?.getAttribute("aria-live") ?? null } : null;
  });
  expect(result?.role === "region" && !!result?.name, `[export report] a named region (${JSON.stringify(result)})`);
  expect(/^Close /.test(result?.close ?? ""), `[export report] its ✕ is named in words (${result?.close})`);
  expect(result?.saidLive === "polite" && (result?.said ?? "").includes(result?.name ?? "\u0000"), `[export report] its arrival is said in a live region (${result?.said})`);
  await shot("export-report");
  await scan("Export report", "[data-action-result]");

  // Reduced motion: with the system asking for it, a toggle's 120ms ease is gone.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const dur = await page.evaluate(() => {
    const el = document.createElement("span");
    el.className = "ui-toggle-track";
    document.body.appendChild(el);
    const d = getComputedStyle(el).transitionDuration;
    el.remove();
    return d;
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(/^0s(, 0s)*$/.test(dur), `[reduced motion] transitions finish at once when the system asks for less motion (${dur})`);

  expect(noRing.length === 0, `every focused control shows a ring (${noRing.length} did not: ${noRing.slice(0, 8).join("; ")})`);
  expect(errors.length === 0, `no console errors (${errors.slice(0, 3).join(" | ")})`);
};
