/**
 * PROBE — the pre-release DRIVE-THE-APP sweep, part 1: EVERY menu item in every menu.
 *
 *   PORT=1481 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/sweep-menus.steps.mjs --port 1481
 *   # SWEEP_OUT=/some/where.json  writes the full per-item table as JSON
 *   # SWEEP_MENU=Schedule         sweeps one menu only
 *
 * What it does, on the Worked example:
 *   1. walks the menu bar AS RENDERED (titles from `[data-menu-title]`, rows from `[data-menu-item]`,
 *      submenus opened by hover — the tree comes from the registry, so nothing here is a hand list);
 *   2. for every GREYED row, asserts the hover text says why (`aria-disabled="true"` with no reason
 *      is a dead end);
 *   3. clicks every ENABLED leaf and records what happened: a native prompt / confirm (answered from
 *      `ANSWERS` below, else dismissed), a file picker, a download, a new window, a modal dialog, a
 *      rail panel, the result panel's text, a store change, or a different screenshot. An enabled
 *      item where NOTHING of that happened is flagged, and so is any console error it caused;
 *   4. between items: Escape, close the result panel, and reopen the Worked example if an item
 *      closed the document — so every item is tried on the same schedule.
 *
 *   5. then the menus that are NOT on the menu bar (added 2026-10-06): every button on the app
 *      TOOLBAR, its "More tools" overflow in a narrow window, the column HEADER's right-click menu and
 *      the Gantt BAR's right-click menu (with the second-level lists Set constraint… and Unlink…
 *      open). Same rules: a greyed entry must say why, an enabled one must visibly do something.
 *      `SWEEP_MENU=Toolbar` or `SWEEP_MENU=Context` runs one of them alone.
 *
 * ⚠ Destructive items (Delete row, New, Reset layout) run too: this is a throwaway profile, and an
 * item a tester will click is an item worth clicking. Their effect is undone by reopening.
 * ⚠ The result panel has no data attribute; it is found by its ✕ beside a <strong> title.
 */

import { openWorkedExample, restore, tidy, pickersCalled } from "./sweep-lib.mjs";

/** Prompt answers by item label — what a person would type. Anything else is dismissed. */
const ANSWERS = {
  "Filter…": "Excavate",
  "Sort…": "Finish",
  "Group by…": "Owner",
  "Start no later than…": "2026-01-20",
  "Finish no earlier than…": "2026-01-20",
  "Finish no later than…": "2026-02-20",
  "Must start on…": "2026-01-14",
  "Must finish on…": "2026-01-16",
  "Set the data date…": "2026-01-07",
  "Critical threshold…": "2",
  "Take a baseline…": "Sweep baseline",
  "Start no earlier than…": "2026-01-12",
  "Set a deadline…": "2026-03-01",
  "Duplicate template…": "Sweep copy",
};

const settle = (page, ms = 500) => page.waitForTimeout(ms);

/**
 * Items that are RIGHT to change nothing on a freshly opened worked example, with why. Listed in the
 * table as expected; anything else that changes nothing is flagged.
 *
 * ⚠ The Clear items, the deeper collapse levels and Expand all were listed here until 2026-10-03,
 * when they were made to GREY with a reason when there is nothing to act on (the ruling on the
 * question this sweep raised — `menu-noop-greying.steps.mjs` drives it). A greyed row is walked as
 * greyed and must show its reason, so they no longer reach this list.
 */
const EXPECTED_STILL = {
  "Timescale ▸ Auto": "the timescale is already Auto",
  // Part 5 starts every entry from the view the worked example opened with — the divider already
  // in the middle, which is all the toolbar's Split asks for.
  Split: "the divider is already at its default",
};

/**
 * Items that change the LAYOUT (a workspace profile hides Schedule and Rules; Toolbar, Gantt-only)
 * are undone before the next item, so every item meets the shipped menu bar. Menus are found by
 * LABEL each time, never by a remembered index.
 */
async function resetLayout(page, titles) {
  const now = await page.locator("[data-menu-title]").allInnerTexts();
  if (now.join("|") === titles.join("|")) return;
  await page.evaluate(() => globalThis.__sqWorkspace.getState().reset());
  await page.waitForTimeout(300);
}
const titleIndex = async (page, label) => (await page.locator("[data-menu-title]").allInnerTexts()).indexOf(label);

async function openTitle(page, ti) {
  await page.mouse.move(800, 980);
  if ((await page.locator(`[data-menu-title="${ti}"]`).getAttribute("aria-expanded")) === "true") {
    await page.keyboard.press("Escape");
  }
  await page.locator(`[data-menu-title="${ti}"]`).click();
  await page.locator(`[data-menu-item="${ti}:0"]`).first().waitFor({ state: "visible", timeout: 2000 });
}

/** Open the menu and hover down `path` (all but the last index), leaving the leaf visible. */
async function reveal(page, ti, path) {
  await openTitle(page, ti);
  for (let d = 0; d < path.length - 1; d++) {
    const id = `${ti}:${path.slice(0, d + 1).join(".")}`;
    await page.locator(`[data-menu-item="${id}"]`).hover();
    await page.locator(`[data-menu-item="${ti}:${path.slice(0, d + 1).join(".")}.0"]`).first().waitFor({ state: "visible", timeout: 2000 });
  }
}

/** Rows directly under `prefix` (e.g. "3:" or "3:2.") — label, live, submenu. */
async function rowsAt(page, ti, path) {
  return page.evaluate(({ ti, path }) => {
    const prefix = path.length ? `${ti}:${path.join(".")}.` : `${ti}:`;
    return [...document.querySelectorAll("[data-menu-item]")]
      .filter((b) => {
        const id = b.getAttribute("data-menu-item");
        return id.startsWith(prefix) && !id.slice(prefix.length).includes(".");
      })
      .map((b) => ({
        idx: Number(b.getAttribute("data-menu-item").slice(prefix.length)),
        label: b.querySelector("span")?.textContent ?? b.textContent,
        live: b.getAttribute("aria-disabled") !== "true",
        sub: b.getAttribute("aria-haspopup") === "menu",
      }));
  }, { ti, path });
}

async function hoverText(page, ti, path) {
  const sel = `[data-menu-item="${ti}:${path.join(".")}"]`;
  await page.locator(sel).hover();
  const tip = page.locator('[role="tooltip"]');
  await tip.first().waitFor({ state: "visible", timeout: 1500 }).catch(() => {});
  const t = (await tip.allInnerTexts().catch(() => [])).join(" ").trim();
  return t;
}

async function walk(page, ti, path, out, menuLabel, trail) {
  if (path.length) await reveal(page, ti, [...path, 0]);
  else await openTitle(page, ti);
  const rows = await rowsAt(page, ti, path);
  for (const r of rows) {
    const p = [...path, r.idx];
    const name = [...trail, r.label].join(" ▸ ");
    if (r.sub) {
      if (r.live) await walk(page, ti, p, out, menuLabel, [...trail, r.label]);
      else {
        await reveal(page, ti, p);
        out.push({ menu: menuLabel, name, path: p, live: false, reason: await hoverText(page, ti, p), sub: true });
      }
      continue;
    }
    if (!r.live) {
      await reveal(page, ti, p);
      out.push({ menu: menuLabel, name, path: p, live: false, reason: await hoverText(page, ti, p) });
    } else out.push({ menu: menuLabel, name, label: r.label, path: p, live: true });
  }
  await page.keyboard.press("Escape");
}

async function snapshot(page) {
  return page.evaluate(() => {
    const st = globalThis.__sqStore?.getState();
    const ws = globalThis.__sqWorkspace?.getState();
    const result = [...document.querySelectorAll("strong + span + button")].find((b) => b.textContent === "✕");
    const resultBox = result?.parentElement?.parentElement;
    return {
      doc: !!st?.documentOpen,
      sheetRev: st ? JSON.stringify(st.sheet).length + ":" + st.past.length : "",
      view: st ? JSON.stringify(st.view ?? null).length : 0,
      rail: ws?.workspace?.rail?.open ?? null,
      wsLen: ws ? JSON.stringify(ws.workspace).length : 0,
      modals: document.querySelectorAll('[aria-modal="true"], [role="dialog"]').length,
      result: resultBox ? resultBox.innerText.slice(0, 600) : null,
      dash: !!document.querySelector("[data-dashboard-view]"),
      bodyLen: document.body.innerText.length,
    };
  });
}

export default async ({ page, shot, expect }) => {
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  let events = [];
  let currentLabel = "";
  let acceptDefault = false;
  page.on("dialog", async (d) => {
    const ans = ANSWERS[currentLabel];
    events.push(`${d.type()}: ${d.message().slice(0, 140)}`);
    if (d.type() === "confirm") return d.accept();
    if (d.type() === "prompt" && typeof ans === "string") return d.accept(ans);
    // The bar menu's dated constraints offer the bar's own date — accepting it is what a person does.
    if (d.type() === "prompt" && acceptDefault) return d.accept(d.defaultValue());
    if (d.type() === "alert") return d.accept();
    return d.dismiss();
  });
  page.on("filechooser", (fc) => events.push(`file picker (${fc.isMultiple() ? "multi" : "single"})`));
  page.on("download", (dl) => events.push(`download: ${dl.suggestedFilename()}`));
  page.context().on("page", (p) => { events.push(`new window: ${p.url()}`); p.close().catch(() => {}); });
  page.on("popup", (p) => { events.push(`popup: ${p.url()}`); });

  await openWorkedExample(page);
  // The view as the worked example opens — part 5 puts it back before every entry (see `cleanView`).
  await page.evaluate(() => { globalThis.__sweepView = globalThis.__sqStore.getState().view; });
  await shot("worked-example");

  const titles = await page.locator("[data-menu-title]").allInnerTexts();
  expect(titles.length === 10, `ten menus: ${titles.join(", ")}`);

  const only = process.env.SWEEP_MENU;
  const table = [];
  const line = (it) =>
    console.log(`${it.flag ? "FLAG" : "    "}  [${it.menu}] ${it.name} — ${it.result}${it.flag ? `  <<${it.flag}>>` : ""}${it.note ? `  (${it.note})` : ""}`);
  for (const label of titles) {
    if (only && label !== only) continue;
    await resetLayout(page, titles);
    const items = [];
    await walk(page, await titleIndex(page, label), [], items, label, []);
    for (const it of items) {
      if (!it.live) {
        it.result = `GREYED — ${it.reason || "(no reason shown)"}`;
        if (!it.reason) it.flag = "greyed with no reason";
        table.push(it);
        line(it);
        continue;
      }
      await restore(page);
      await resetLayout(page, titles);
      const ti = await titleIndex(page, label);
      await page.mouse.move(800, 980);
      const before = await snapshot(page);
      const shotBefore = await page.screenshot();
      const errAt = errors.length;
      events = [];
      currentLabel = it.label;
      try {
        await reveal(page, ti, it.path);
        const row = page.locator(`[data-menu-item="${ti}:${it.path.join(".")}"]`);
        const got = ((await row.locator("span").first().textContent()) ?? "").trim();
        if (got !== it.label) throw new Error(`the row at ${it.path.join(".")} now reads "${got}"`);
        await row.click({ timeout: 2000 });
      } catch (e) {
        it.flag = `could not click: ${e.message.split("\n")[0]}`;
      }
      // A plot or a raster can take a moment; a result that is still coming is not "nothing".
      await settle(page, 900);
      await page.mouse.move(800, 980);
      let after = await snapshot(page);
      if (after.result === before.result && after.modals === before.modals) {
        await settle(page, 1500);
        after = await snapshot(page);
      }
      const shotAfter = await page.screenshot();
      const seen = [...events];
      if (after.modals > before.modals) seen.push(`dialog opened (${after.modals})`);
      if (after.rail !== before.rail) seen.push(`rail panel: ${after.rail}`);
      if (after.result && after.result !== before.result) seen.push(`result: ${after.result.replace(/\s+/g, " ").slice(0, 220)}`);
      if (after.sheetRev !== before.sheetRev) seen.push("schedule changed");
      if (after.view !== before.view) seen.push("view changed");
      if (after.wsLen !== before.wsLen) seen.push("workspace changed");
      if (after.doc !== before.doc) seen.push(after.doc ? "document opened" : "document closed");
      if (after.dash && !before.dash) seen.push("dashboard view");
      for (const p of await pickersCalled(page)) seen.push(`file picker (${p})`);
      if (!seen.length && !shotBefore.equals(shotAfter)) seen.push("screen changed");
      const still = EXPECTED_STILL[it.name];
      it.result = seen.join(" | ") || (still ? `nothing — expected: ${still}` : "NOTHING VISIBLE");
      if (!seen.length && !still) it.flag = it.flag ?? "enabled but nothing visible";
      const newErr = errors.slice(errAt);
      if (newErr.length) it.flag = `${it.flag ? it.flag + "; " : ""}console: ${newErr.join(" / ").slice(0, 300)}`;
      if (seen.some((x) => /result: .*(error|failed|refused|could not)/i.test(x))) it.note = "result reads as an error";
      if (seen.length && (after.modals > before.modals || after.result)) await shot(`${label}-${it.path.join(".")}`.replace(/[^\w.-]/g, "_"));
      table.push(it);
      line(it);
      await tidy(page);
    }
  }

  // ── 5. The menus that are not on the menu bar ─────────────────────────────────────────────────
  /**
   * One entry tried the way a menu row is: restore, open (`open` returns the locator of the thing
   * to click, or throws), click, and read what happened off the same snapshot. ⚠ A context-menu
   * entry fires on POINTERDOWN (`ContextMenu.tsx`), so those are pressed that way.
   */
  /**
   * ⚠ `restore` puts the SHEET back, not the view — and part 1 leaves a filter, a sort, a grouping,
   * Show only critical, a year/quarter timescale and the Gantt-only divider behind it. In a full run
   * the grid was hidden by the time the column header menu was wanted, and the header could not be
   * right-clicked. Every entry below starts from the view the worked example opened with.
   */
  const cleanView = () => page.evaluate(() => globalThis.__sqStore.setState({ view: globalThis.__sweepView }));
  const tryEntry = async (menuLabel, name, open, how = "click") => {
    await restore(page);
    await cleanView();
    await resetLayout(page, titles);
    await tidy(page);
    const it = { menu: menuLabel, name, live: true };
    const before = await snapshot(page);
    const shotBefore = await page.screenshot();
    const errAt = errors.length;
    events = [];
    currentLabel = name.split(" ▸ ").at(-1);
    try {
      const target = await open();
      if (how === "pointerdown") await target.dispatchEvent("pointerdown");
      else await target.click({ timeout: 2000 });
    } catch (e) {
      it.flag = `could not click: ${e.message.split("\n")[0]}`;
    }
    await settle(page, 900);
    let after = await snapshot(page);
    if (after.result === before.result && after.modals === before.modals) {
      await settle(page, 1200);
      after = await snapshot(page);
    }
    const shotAfter = await page.screenshot();
    const seen = [...events];
    const notice = await page.locator("[data-transient-notice]").innerText({ timeout: 200 }).catch(() => null);
    if (notice) seen.push(`notice: ${notice.split("\n")[0].slice(0, 120)}`);
    const sub = await page.locator(".context-menu [role=menuitem]").count();
    if (sub) seen.push(`second menu (${sub} entries)`);
    if (after.modals > before.modals) seen.push(`dialog opened (${after.modals})`);
    if (after.rail !== before.rail) seen.push(`rail panel: ${after.rail}`);
    if (after.result && after.result !== before.result) seen.push(`result: ${after.result.replace(/\s+/g, " ").slice(0, 220)}`);
    if (after.sheetRev !== before.sheetRev) seen.push("schedule changed");
    if (after.view !== before.view) seen.push("view changed");
    if (after.wsLen !== before.wsLen) seen.push("workspace changed");
    if (after.doc !== before.doc) seen.push(after.doc ? "document opened" : "document closed");
    for (const p of await pickersCalled(page)) seen.push(`file picker (${p})`);
    if (!seen.length && !shotBefore.equals(shotAfter)) seen.push("screen changed");
    const still = EXPECTED_STILL[name];
    it.result = seen.join(" | ") || (still ? `nothing — expected: ${still}` : "NOTHING VISIBLE");
    if (!seen.length && !still) it.flag = it.flag ?? "enabled but nothing visible";
    const newErr = errors.slice(errAt);
    if (newErr.length) it.flag = `${it.flag ? it.flag + "; " : ""}console: ${newErr.join(" / ").slice(0, 300)}`;
    if (seen.some((x) => /result: .*(error|failed|refused|could not|Invalid params)/i.test(x))) it.note = "result reads as an error";
    table.push(it);
    line(it);
    await page.keyboard.press("Escape");
    await tidy(page);
  };
  /**
   * ⚠ `open`: a reason that is known to be missing and put up for a ruling rather than failed on. Both such
   * questions this sweep raised were ruled on 2026-10-06 — a greyed toolbar button now gives the
   * menu's reason, and the bar menu's styling statements are captions — so nothing passes one now.
   */
  const greyed = (menuLabel, name, reason, open = null) => {
    const it = { menu: menuLabel, name, live: false, reason, result: `GREYED — ${reason || (open ? `(no reason shown — ${open})` : "(no reason shown)")}` };
    if (!reason && !open) it.flag = "greyed with no reason";
    table.push(it);
    line(it);
  };
  /** The entries of the open context menu: label, greyed, reason (its hover title). */
  const ctxEntries = () =>
    page.locator(".context-menu [role=menuitem]").evaluateAll((els) =>
      els.map((e) => ({ label: e.textContent.trim(), live: e.getAttribute("aria-disabled") !== "true", reason: e.getAttribute("title") ?? "" })),
    );
  /**
   * The open context menu's entry whose TRIMMED text is `label` — the same text `ctxEntries` listed.
   * ⚠ Matched in the page, not by a `hasText` pattern: a toggle entry ("Required") carries a glyph
   * slot before its words, so an anchored pattern never matched it and the click timed out.
   */
  const ctxItem = async (label) => {
    const items = page.locator(".context-menu [role=menuitem]");
    const i = await items.evaluateAll((els, l) => els.findIndex((e) => e.textContent.trim() === l), label);
    if (i < 0) throw new Error(`no "${label}" in the menu`);
    return items.nth(i);
  };

  if (!only || only === "Toolbar") {
    // The toolbar, as rendered at the driver's 1600 px — every group on the row.
    await restore(page);
    await cleanView();
    await resetLayout(page, titles);
    const tools = await page.locator('[role="toolbar"][aria-label="Toolbar"] button[data-action]').evaluateAll((bs) =>
      bs.map((b) => ({ label: b.getAttribute("aria-label"), live: b.getAttribute("aria-disabled") !== "true" })),
    );
    expect(tools.length >= 20, `the toolbar shows its buttons (${tools.length}: ${tools.map((t) => t.label).join(", ")})`);
    const btnOf = (label) => page.locator(`[role="toolbar"][aria-label="Toolbar"] button[aria-label="${label}"]`).first();
    /** A greyed button's reason — the `[data-greyed-why]` line of its tooltip (2026-10-06). */
    const toolReason = async (label) => {
      await page.mouse.move(800, 980);
      await btnOf(label).hover();
      await page.locator('[role="tooltip"]').first().waitFor({ state: "visible", timeout: 1500 }).catch(() => {});
      return ((await page.locator('[role="tooltip"] [data-greyed-why]').allInnerTexts().catch(() => [])).join(" ")).trim();
    };
    /*
     * ⚠ The greyed buttons are read FIRST, before any live one is clicked: the live Undo undoes the
     * worked example's own opening, which leaves something to REDO — the first run of this hovered
     * Redo after that, found it live, and read its missing reason as a defect.
     */
    const greyedTools = {};
    for (const t of tools.filter((x) => !x.live)) {
      greyedTools[t.label] = await toolReason(t.label);
      if (t.label === "Today") await shot("toolbar-today-greyed-reason");
      if (t.label === "Redo") await shot("toolbar-redo-greyed-reason");
      greyed("Toolbar", t.label, greyedTools[t.label]);
    }
    for (const t of tools.filter((x) => x.live)) await tryEntry("Toolbar", t.label, async () => btnOf(t.label));
    await restore(page);
    await page.evaluate(() => globalThis.__sqStore.setState({ future: [] }));
    // The worked example ended in 2026, so its timeline cannot reach today: Today greys, saying so.
    const today = await page.evaluate(() => { const d = new Date(); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
    const end = await page.evaluate(() => [...globalThis.__sqStore.getState().derived.tasks.values()].reduce((m, t) => (t.finish > m ? t.finish : m), ""));
    if (today > end) {
      expect(/^Today \(\d{4}-\d\d-\d\d\) is after the end of this schedule's timeline \(\d{4}-\d\d-\d\d\), so there is nothing to scroll to\.$/.test(greyedTools.Today ?? ""),
        `Today is greyed off the timeline, saying why (${greyedTools.Today})`);
    }
    // ⚠ The SAME reason as the menu: Redo on the toolbar and Edit ▸ Redo, on a fresh stack.
    expect(greyedTools.Redo === "Nothing to redo.", `the toolbar's greyed Redo says why (${greyedTools.Redo})`);
    {
      const ti = await titleIndex(page, "Edit");
      await openTitle(page, ti);
      const rows = await rowsAt(page, ti, []);
      const redo = rows.find((r) => r.label === "Redo");
      const menuWhy = redo ? await hoverText(page, ti, [redo.idx]) : null;
      await shot("edit-menu-redo-greyed-reason");
      await page.keyboard.press("Escape");
      expect(redo && !redo.live && menuWhy === greyedTools.Redo, `Edit ▸ Redo gives the toolbar's reason (menu "${menuWhy}", toolbar "${greyedTools.Redo}")`);
    }
    // Control: with something to redo, the toolbar's Redo is live and its tooltip gives no reason.
    await page.evaluate(() => {
      const st = globalThis.__sqStore.getState();
      st.setCell(st.sheet.rows[0].id, st.sheet.columns[0].id, "Sweep redo control");
      globalThis.__sqStore.getState().undo();
    });
    await settle(page, 300);
    expect((await btnOf("Redo").getAttribute("aria-disabled")) === "false" && (await toolReason("Redo")) === "", "control: Redo is live, with no reason, once there is something to redo");
    await restore(page);
    await page.evaluate(() => globalThis.__sqStore.setState({ future: [] }));
    // "More tools" — a 600 px window sends the low-priority groups to the overflow (every group fits
    // in about 700 px, so 1024 and even 720 show no More button at all).
    await page.setViewportSize({ width: 600, height: 700 });
    await settle(page, 400);
    const moreBtn = page.locator('[role="toolbar"][aria-label="Toolbar"] button[aria-label="More tools"]');
    expect((await moreBtn.count()) === 1, "at 600 px the toolbar has a More tools button");
    if (await moreBtn.count()) {
      await moreBtn.click();
      const more = await ctxEntries();
      await page.keyboard.press("Escape");
      expect(more.length > 0, `More tools lists the overflow (${more.map((m) => m.label).join(", ")})`);
      for (const m of more) {
        if (!m.live) { greyed("Toolbar ▸ More tools", m.label, m.reason); continue; }
        await tryEntry("Toolbar ▸ More tools", m.label, async () => {
          await moreBtn.click();
          return ctxItem(m.label);
        }, "pointerdown");
      }
    }
    await page.setViewportSize({ width: 1600, height: 1000 });
    await settle(page, 400);
  }

  if (!only || only === "Context") {
    acceptDefault = true;
    // The column header's menu, on a schedule field (Duration) and on the first column (the name).
    for (const heading of ["Duration", "Task name"]) {
      await restore(page);
      await cleanView();
      await resetLayout(page, titles);
      const header = () => page.locator('[role="columnheader"]').filter({ hasText: new RegExp(`^${heading}`) }).first();
      await header().click({ button: "right" });
      await page.locator(".context-menu").waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
      const entries = await ctxEntries();
      await page.keyboard.press("Escape");
      expect(entries.length > 0, `the ${heading} header has a right-click menu (${entries.map((e) => e.label).join(", ")})`);
      for (const e of entries) {
        const label = `${heading} header ▸ ${e.label}`;
        if (!e.live) { greyed("Column header", label, e.reason); continue; }
        await tryEntry("Column header", label, async () => {
          await header().click({ button: "right" });
          return ctxItem(e.label);
        }, "pointerdown");
      }
    }

    // The Gantt bar's menu, on Cure (a task with links) and on the Substructure summary — and the
    // two second-level lists, Set constraint… and Unlink….
    const barAt = (name) =>
      page.evaluate((n) => {
        const s = globalThis.__sqStore.getState();
        const id = s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
        const G = globalThis.__sqGantt;
        const b = G.boxes.current.get(id);
        const r = G.canvas.current.getBoundingClientRect();
        return b ? { x: r.left + b.x + b.width / 2, y: r.top + b.y + b.height / 2 } : null;
      }, name);
    const openBar = async (name) => {
      const p = await barAt(name);
      if (!p) throw new Error(`${name} has no bar on screen`);
      await page.mouse.click(p.x, p.y, { button: "right" });
      await page.locator(".context-menu").waitFor({ state: "visible", timeout: 3000 });
    };
    for (const bar of ["Cure", "Substructure"]) {
      await restore(page);
      await cleanView();
      await resetLayout(page, titles);
      await openBar(bar);
      const entries = await ctxEntries();
      await page.keyboard.press("Escape");
      expect(entries.length > 5, `${bar}'s bar has a right-click menu (${entries.map((e) => e.label).join(", ")})`);
      for (const e of entries) {
        const label = `${bar} bar ▸ ${e.label}`;
        // ⚠ The styling statements ("No rule styles this bar") are captions now, not items, and
        // "Revert to rule" is left out with no override (2026-10-06) — neither is listed here.
        if (!e.live) { greyed("Bar menu", label, e.reason); continue; }
        await tryEntry("Bar menu", label, async () => {
          await openBar(bar);
          return ctxItem(e.label);
        }, "pointerdown");
        if (!/^(Set constraint|Unlink)/.test(e.label)) continue;
        // A second-level list: every entry in it, too.
        const openSub = async () => {
          await openBar(bar);
          await (await ctxItem(e.label)).dispatchEvent("pointerdown");
          await settle(page, 300);
        };
        await restore(page);
        await cleanView();
        await openSub();
        const subs = await ctxEntries();
        await page.keyboard.press("Escape");
        for (const s2 of subs) {
          const l2 = `${label} ▸ ${s2.label}`;
          if (!s2.live) { greyed("Bar menu", l2, s2.reason); continue; }
          await tryEntry("Bar menu", l2, async () => {
            await openSub();
            return ctxItem(s2.label);
          }, "pointerdown");
        }
      }
    }
    acceptDefault = false;
  }

  const flagged = table.filter((t) => t.flag);
  expect(true, `${table.length} items: ${table.filter((t) => t.live).length} enabled, ${table.filter((t) => !t.live).length} greyed, ${flagged.length} flagged`);
  if (process.env.SWEEP_OUT) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(process.env.SWEEP_OUT, JSON.stringify(table, null, 2));
  }
  // The driver fails a run with console errors; the per-item table above says which item caused each.
  for (const f of flagged) expect(false, `[${f.menu}] ${f.name}: ${f.flag}`);
};
