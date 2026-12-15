/**
 * PROBE — Gantt & grid polish (2026-10-18):
 *
 *   1. A rubber band STARTED in the empty space BELOW the last row (no canvas there) and dragged up
 *      over the last bars → those bars selected; the band is drawn from the press point itself. A
 *      click there without moving selects nothing new. A right-click there still opens the
 *      timeline's menu. A press on the timeline's horizontal SCROLL BAR draws no band and changes
 *      no selection.
 *   2. `Ctrl`+`Shift`+`D` with the GRID focused on a task → one copy directly below it, one undo
 *      step, the notice with Undo, and the browser's own chord stopped (`defaultPrevented`). With the
 *      TIMELINE focused and two bars selected by Ctrl-click → both copied. Control: `Ctrl`+`D`
 *      without Shift is still Fill down — no rows added.
 *   3. Insert a column after the third visible column, select a cell in it, `Ctrl`+`Z` → the
 *      selection's column is the one it was inserted after (it exists, and the grid shows the cell
 *      selected), not the first column.
 *
 *   PORT=1547 npx vite --port 1547 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/gantt-grid-polish.steps.mjs --port 1547 --shots /tmp/grid-polish
 *   lsof -ti:1547 -sTCP:LISTEN | xargs -r kill
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt`. LOOK AT THE SHOTS.
 * ⚠ A Playwright key press goes to the PAGE — it says the app takes `Ctrl`+`Shift`+`D`, not that a
 *   real browser hands its bookmark-all-tabs chord over first (`WEB_PARITY.md` #47, INFERRED).
 */
import { createRequire } from "node:module";
import { openWorkedExample, collectErrors } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await openWorkedExample(page);
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const ids = await page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    const id = (n) => s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
    return { blinding: id("Blinding"), cure: id("Cure"), excavate: id("Excavate") };
  });
  const g = () =>
    page.evaluate(() => {
      const G = globalThis.__sqGantt;
      const r = G.canvas.current.getBoundingClientRect();
      const w = document.querySelector('[data-surface="timeline"]');
      const wr = w.getBoundingClientRect();
      const boxes = Object.fromEntries([...G.boxes.current].map(([k, b]) => [k, { x: b.x, width: b.width, y: b.y, height: b.height }]));
      return {
        left: r.left, top: r.top, px: G.pxPerDay, boxes,
        pane: { left: wr.left, top: wr.top, width: w.clientWidth, height: w.clientHeight, offsetHeight: w.offsetHeight, scrollLeft: w.scrollLeft, scrollWidth: w.scrollWidth },
      };
    });
  const selected = () =>
    page.evaluate(() => {
      const s = globalThis.__sqStore.getState();
      const order = s.sheet.rows.map((r) => r.id);
      const sel = s.selection;
      const set = new Set(sel.rows ?? []);
      if (sel.rowId) {
        const a = order.indexOf(sel.anchorRowId ?? sel.rowId);
        const b = order.indexOf(sel.rowId);
        if (a >= 0 && b >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) set.add(order[i]);
      }
      return order.filter((id) => set.has(id));
    });
  const rowCount = () => page.evaluate(() => globalThis.__sqStore.getState().sheet.rows.length);
  const past = () => page.evaluate(() => globalThis.__sqStore.getState().past.length);
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { text: await n.innerText(), undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  /**
   * Whether the next `D` keydown reached the window with its default already prevented by the app.
   * ⚠ The `D`, not the next keydown: `Control+Shift+D` fires a keydown for each modifier first.
   * Added AFTER the app's listener, so it runs after it in the same phase.
   */
  const armPrevented = () =>
    page.evaluate(() => {
      globalThis.__sqPrevented = null;
      const on = (e) => {
        if (e.key !== "D" && e.key !== "d") return;
        globalThis.__sqPrevented = e.defaultPrevented;
        window.removeEventListener("keydown", on);
      };
      window.addEventListener("keydown", on);
    });

  // A working zoom, wide enough to see a bar's ends.
  for (let i = 0; i < 12 && (await g()).px < 20; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  await frames(3);

  // ── 1. A band from below the last row ───────────────────────────────────────────────────────────
  {
    const s = await g();
    const bottom = Math.max(...Object.values(s.boxes).map((b) => b.y + b.height));
    const paneBottom = s.pane.top + s.pane.height;
    expect(s.top + bottom + 60 < paneBottom, `there is empty space below the last row (rows end ${Math.round(s.top + bottom)}, pane ends ${Math.round(paneBottom)})`);
    // The last two bars by their foot: the band must reach both.
    const byFoot = Object.entries(s.boxes).sort((a, b) => b[1].y - a[1].y);
    const [lastId, last] = byFoot[0];
    const [prevId, prev] = byFoot[1];
    const xFrom = Math.min(last.x, prev.x) - 10;
    const xTo = Math.max(last.x + Math.max(last.width, 6), prev.x + Math.max(prev.width, 6)) + 10;
    const press = { x: s.left + xFrom, y: s.top + bottom + 50 };

    // Control first: a CLICK there (no travel) changes nothing.
    await page.getByText("Excavate", { exact: true }).first().click();
    await frames(2);
    const before = await selected();
    await page.mouse.click(press.x, press.y);
    await frames(2);
    expect(JSON.stringify(await selected()) === JSON.stringify(before), "control: a click below the last row selects nothing new");

    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    const to = { x: s.left + xTo, y: s.top + prev.y + 2 };
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(press.x + ((to.x - press.x) * i) / 8, press.y + ((to.y - press.y) * i) / 8);
      await frames(1);
    }
    await frames(2);
    // ⚠ Counted first: `boundingBox` WAITS for the element, and a band that never started is the failure.
    const bandEl = page.locator("[data-gantt-band]");
    const bandBox = (await bandEl.count()) ? await bandEl.boundingBox() : null;
    expect(!!bandBox, "the band is drawn while held");
    console.log("band:", JSON.stringify(bandBox), "press:", JSON.stringify(press));
    expect(bandBox && Math.abs(bandBox.y + bandBox.height - press.y) <= 2, `the band reaches down to the press point itself (${bandBox && Math.round(bandBox.y + bandBox.height)} vs ${Math.round(press.y)}), not the last row's foot`);
    await shot("1-band-from-below-mid");
    await page.mouse.up();
    await frames(3);
    expect((await page.locator("[data-gantt-band]").count()) === 0, "and gone on release");
    const sel = await selected();
    console.log("band selected:", sel.length, JSON.stringify([lastId, prevId]));
    expect(sel.includes(lastId) && sel.includes(prevId), `the band from below selected the last two bars (${sel.length} selected)`);
    await shot("1-band-from-below-selected");

    // The right-click menu below the last row still opens.
    await page.mouse.click(press.x, press.y, { button: "right" });
    await frames(2);
    const items = await page.locator('[role="menu"].context-menu [role="menuitem"]').allInnerTexts();
    expect(items.includes("Copy Gantt as image"), `right-click below the last row: the timeline menu (${items.join(" | ")})`);
    await page.keyboard.press("Escape");
    await frames(2);

  }

  // ── 1b. A press on the HORIZONTAL SCROLL BAR: no band, no change of selection ──────────────────
  //
  // ⚠ The driver's headless Chromium is launched with Playwright's default `--hide-scrollbars`, so
  // its scroll bars take NO space and a press "on the bar" has nowhere to land. This case runs in a
  // second Chromium launched without that flag — classic bars, as on a desktop set to always show
  // them — against the same server.
  {
    const require = createRequire(import.meta.url);
    let chromium = null;
    for (const id of ["playwright", "/opt/node22/lib/node_modules/playwright"]) {
      try {
        const mod = require(id);
        chromium = mod.chromium ?? mod.default?.chromium;
        break;
      } catch {
        /* the next */
      }
    }
    expect(!!chromium, "fixture: Playwright for the second browser");
    const browser = await chromium.launch({ args: ["--no-sandbox"], ignoreDefaultArgs: ["--hide-scrollbars"] });
    try {
      const p2 = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
      await p2.goto(new URL("/", page.url()).href);
      await openWorkedExample(p2);
      const pane2 = () =>
        p2.evaluate(() => {
          const w = document.querySelector('[data-surface="timeline"]');
          const r = w.getBoundingClientRect();
          return { left: r.left, top: r.top, width: w.clientWidth, height: w.clientHeight, offsetHeight: w.offsetHeight, scrollLeft: w.scrollLeft, scrollWidth: w.scrollWidth };
        });
      // Zoomed in until the programme is wider than the pane, so the bar exists.
      for (let i = 0; i < 20; i++) {
        const p = await pane2();
        if (p.scrollWidth > p.width + 400) break;
        await p2.locator('button[aria-label="Zoom in"]:not([data-action])').click();
      }
      const p = await pane2();
      const barH = p.offsetHeight - p.height;
      expect(barH > 0 && p.scrollWidth > p.width, `fixture: a classic horizontal scroll bar (${barH}px; content ${p.scrollWidth} in ${p.width})`);
      const sel2 = () => p2.evaluate(() => JSON.stringify(globalThis.__sqStore.getState().selection));
      const keep = await sel2();
      const y = p.top + p.height + barH / 2;
      // From the bar's left end (where the thumb sits at scroll 0) rightward.
      await p2.mouse.move(p.left + 30, y);
      await p2.mouse.down();
      let banded = 0;
      for (let i = 1; i <= 6; i++) {
        await p2.mouse.move(p.left + 30 + i * 30, y);
        banded += await p2.locator("[data-gantt-band]").count();
      }
      // The second browser's picture, beside the driver's numbered shots.
      const beside = await shot("1b-main-page");
      await p2.screenshot({ path: beside.replace(/[^/]+$/, "1b-scroll-bar-drag-second-browser.png") });
      await p2.mouse.up();
      const scrolled = (await pane2()).scrollLeft;
      console.log("scroll bar drag: scrollLeft", p.scrollLeft, "→", scrolled, "bar", barH, "px");
      expect(banded === 0, "a press on the scroll bar draws no band");
      expect((await sel2()) === keep, "and changes no selection");
      expect(scrolled > p.scrollLeft, `and the thumb's drag still scrolls the timeline (${p.scrollLeft} → ${scrolled})`);
    } finally {
      await browser.close();
    }
  }

  // ── 2. Ctrl+Shift+D ────────────────────────────────────────────────────────────────────────────
  {
    await page.getByText("Cure", { exact: true }).first().click();
    await frames(2);
    const n0 = await rowCount();
    const p0 = await past();
    await armPrevented();
    await page.keyboard.press("Control+Shift+D");
    await frames(4);
    const prevented = await page.evaluate(() => globalThis.__sqPrevented);
    expect((await rowCount()) === n0 + 1, `grid focused: Ctrl+Shift+D made one copy (${n0} → ${await rowCount()})`);
    expect((await past()) === p0 + 1, "one undo step");
    expect(prevented === true, `the browser's own Ctrl+Shift+D was stopped (defaultPrevented ${prevented})`);
    const n = await notice();
    console.log("duplicate notice:", JSON.stringify(n));
    expect(n && n.undo === 1 && /^Duplicated/.test(n.text), `the notice, with Undo (${n?.text})`);
    expect(n && !/§|spec\.md|ROADMAP|keymap\.md/.test(n.text), "no doc reference in the notice");
    await shot("2-grid-duplicate");
    await page.keyboard.press("Control+z");
    await frames(3);
    expect((await rowCount()) === n0, "Ctrl+Z took the copy away");

    // Control: Ctrl+D without Shift is still Fill down — no rows added.
    await page.getByText("Cure", { exact: true }).first().click();
    await frames(2);
    const pFill = await past();
    await page.keyboard.press("Control+d");
    await frames(3);
    expect((await rowCount()) === n0, "control: Ctrl+D is not Duplicate");
    // Fill down may have written the cell above into this one — put it back.
    if ((await past()) > pFill) await page.keyboard.press("Control+z");
    await frames(2);

    // Timeline focused, two bars by Ctrl-click.
    const s = await g();
    const centre = (id) => ({ x: s.left + s.boxes[id].x + s.boxes[id].width / 2, y: s.top + s.boxes[id].y + s.boxes[id].height / 2 });
    const a = centre(ids.blinding);
    const b = centre(ids.cure);
    await page.mouse.click(a.x, a.y);
    await page.keyboard.down("Control");
    await page.mouse.click(b.x, b.y);
    await page.keyboard.up("Control");
    await frames(2);
    const focused = await page.evaluate(() => !!document.activeElement?.closest('[data-surface="timeline"]'));
    expect(focused, "the timeline holds focus");
    expect((await selected()).length === 2, `two bars selected (${(await selected()).length})`);
    const n1 = await rowCount();
    await page.keyboard.press("Control+Shift+D");
    await frames(4);
    expect((await rowCount()) === n1 + 2, `timeline focused: Ctrl+Shift+D copied both (${n1} → ${await rowCount()})`);
    await shot("2-timeline-duplicate");
    // ⚠ The notice's Undo, not Ctrl+Z: Ctrl+Z is the GRID's handler, and the timeline holds focus.
    const undoBtn = page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" });
    if (await undoBtn.count()) await undoBtn.click();
    await frames(3);
    expect((await rowCount()) === n1, "the notice's Undo took both copies away, in one step");
  }

  // ── 3. Undo of a column insert: the selection's column survives ────────────────────────────────
  {
    const info = await page.evaluate(() => {
      const st = globalThis.__sqStore.getState();
      const shown = st.sheet.columns.filter((c) => !c.hidden).map((c) => c.id);
      return { first: shown[0], x: shown[2], xName: st.sheet.columns.find((c) => c.id === shown[2]).name };
    });
    await page.getByText("Blinding", { exact: true }).first().click();
    await frames(2);
    const made = await page.evaluate((x) => {
      const st = globalThis.__sqStore.getState();
      const id = st.addColumn("Inspector", "text", x);
      st.select(st.selection.rowId, id);
      return id;
    }, info.x);
    await frames(3);
    expect((await page.evaluate(() => globalThis.__sqStore.getState().selection.columnId)) === made, "fixture: the new column's cell is selected");
    await page.keyboard.press("Control+z");
    await frames(3);
    const after = await page.evaluate(() => {
      const st = globalThis.__sqStore.getState();
      return { col: st.selection.columnId, anchor: st.selection.anchorColumnId, exists: st.sheet.columns.some((c) => c.id === st.selection.columnId), gone: !st.sheet.columns.some((c) => c.name === "Inspector") };
    });
    console.log("after undo:", JSON.stringify(after), "inserted after:", info.xName);
    expect(after.gone, "Ctrl+Z removed the column");
    expect(after.exists && after.col === info.x && after.anchor === info.x, `the selection is on "${info.xName}", the column it was inserted after (got ${after.col})`);
    expect(after.col !== info.first, "control: not reset to the first column");
    await shot("3-column-undo");
  }

  expect(errors.length === 0, `no console errors (${errors.slice(0, 3).join(" | ")})`);
};
