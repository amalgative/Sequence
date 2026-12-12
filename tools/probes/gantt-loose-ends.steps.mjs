/**
 * PROBE — the loose ends of the 2026-10-06/07 batch (2026-10-07):
 *
 *   1. Right-click EMPTY timeline space (below the last row; beside a bar on its row) → a menu with
 *      *Copy Gantt as image* and *Export Gantt as PNG…*, and none of the bar menu's verbs. Control:
 *      right-click ON a bar → the bar menu, as before. *Export Gantt as PNG…* opens the same dialog
 *      File ▸ Export ▸ Gantt as PNG… does; *Copy Gantt as image* says what it did (or, when the
 *      clipboard refuses, offers the picture for saving) — as Edit ▸ Copy Gantt as image does.
 *   2. A rubber band dragged past the timeline's RIGHT edge scrolls it, faster further past; past
 *      the BOTTOM edge scrolls down; the band grows and selects bars that were off screen; release
 *      stops the scroll; Esc while scrolling stops it too and puts the selection back.
 *   3. Double-click the Substructure summary → its right-hand label ends INSIDE the pane (before:
 *      cut off by the edge). Zoom to selection with Substructure selected → the same.
 *   4. Focus a toolbar button (its tooltip shows), hover the NEXT button → ONE tooltip, the hovered
 *      button's.
 *   5. Insert a row, select it, Undo → the selection is a row that exists (the one above), and the
 *      detail pane does not say "Not scheduled".
 *
 *   PORT=1531 npx vite --port 1531 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/gantt-loose-ends.steps.mjs --port 1531 --shots /tmp/loose-ends
 *   lsof -ti:1531 -sTCP:LISTEN | xargs -r kill
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt`. LOOK AT THE SHOTS.
 */
import { openWorkedExample, tidy, collectErrors, menu } from "./sweep-lib.mjs";

/** The Gantt's label font (`Gantt.tsx`'s `LABEL_FONT`) and the gap a right label keeps (`barLabels.ts`). */
const LABEL_FONT = "11px system-ui, -apple-system, sans-serif";
const LABEL_GAP = 6;

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await openWorkedExample(page);
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const ids = await page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    const id = (n) => s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
    return { sub: id("Substructure"), excavate: id("Excavate"), blinding: id("Blinding"), cure: id("Cure") };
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
        pane: { left: wr.left, top: wr.top, width: w.clientWidth, height: w.clientHeight, scrollLeft: w.scrollLeft, scrollTop: w.scrollTop, scrollWidth: w.scrollWidth, scrollHeight: w.scrollHeight },
      };
    });
  const menuItems = async () => page.locator('[role="menu"].context-menu [role="menuitem"]').allInnerTexts();
  const selected = () =>
    page.evaluate(() => {
      const s = globalThis.__sqStore.getState();
      const sel = s.selection;
      return [...new Set([...(sel.rows ?? []), sel.rowId].filter(Boolean))];
    });

  // ── 1. Right-click empty space ───────────────────────────────────────────────────────────────
  {
    const s = await g();
    const bottom = Math.max(...Object.values(s.boxes).map((b) => b.y + b.height));
    // Below the last row — no canvas there: the timeline surface shows through (a 1000px window).
    await page.mouse.click(s.left + 200, s.top + bottom + 40, { button: "right" });
    await frames(2);
    let items = await menuItems();
    console.log("below the last row:", JSON.stringify(items));
    expect(items.length === 2 && items[0] === "Copy Gantt as image" && items[1] === "Export Gantt as PNG…", `below the last row: the timeline menu (${items.join(" | ")})`);
    await shot("1-empty-space-menu");
    await page.keyboard.press("Escape");
    await frames(2);
    // Beside a bar, on its row (right of Excavate's bar, clear of its link handle).
    const ex = s.boxes[ids.excavate];
    await page.mouse.click(s.left + ex.x + ex.width + 60, s.top + ex.y + ex.height / 2, { button: "right" });
    await frames(2);
    items = await menuItems();
    expect(items.length === 2 && items.includes("Copy Gantt as image"), `beside a bar on its row: the timeline menu too (${items.join(" | ")})`);
    await page.keyboard.press("Escape");
    await frames(2);
    // Control: ON the bar — the bar menu.
    await page.mouse.click(s.left + ex.x + ex.width / 2, s.top + ex.y + ex.height / 2, { button: "right" });
    await frames(2);
    items = await menuItems();
    expect(items.some((t) => /Mark complete|Open details/.test(t)) && !items.includes("Copy Gantt as image"), `on a bar: the bar menu (${items.slice(0, 4).join(" | ")}…)`);
    await page.keyboard.press("Escape");
    await frames(2);

    // Export Gantt as PNG… → the dialog.
    await page.mouse.click(s.left + 200, s.top + bottom + 40, { button: "right" });
    await frames(2);
    await page.locator('[role="menu"].context-menu [role="menuitem"]', { hasText: "Export Gantt as PNG…" }).click();
    await frames(3);
    const dialog = page.getByRole("dialog").filter({ hasText: "Export Gantt as PNG" });
    expect((await dialog.count()) === 1, "Export Gantt as PNG… opens the export dialog");
    await shot("1-export-dialog");
    await dialog.getByRole("button", { name: "Cancel" }).click().catch(async () => page.keyboard.press("Escape"));
    await frames(3);

    // Copy Gantt as image → a sentence (copied), or the picture offered for saving (refused).
    await page.mouse.click(s.left + 200, s.top + bottom + 40, { button: "right" });
    await frames(2);
    await page.locator('[role="menu"].context-menu [role="menuitem"]', { hasText: "Copy Gantt as image" }).click();
    await page.waitForTimeout(1500);
    const notice = page.locator("[data-transient-notice]");
    const said = (await notice.count()) ? await notice.innerText() : "";
    const body = await page.locator("body").innerText();
    console.log("copy said:", JSON.stringify(said || body.match(/[^\n]*Save it instead[^\n]*/)?.[0] || ""));
    expect(/^(Copied|Drew) \d+ rows/.test(said) || /Save it instead/.test(body), "Copy Gantt as image says what it did (copied, or the picture offered to save)");
    expect(!/§|spec\.md|ROADMAP/.test(said), "no doc reference in what it says");
    await shot("1-copy-result");
    await tidy(page);
  }

  // ── 2. Rubber band auto-scroll ───────────────────────────────────────────────────────────────
  {
    await page.setViewportSize({ width: 1600, height: 400 });
    for (let i = 0; i < 12 && (await g()).px < 80; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
    await page.evaluate(() => { const w = document.querySelector('[data-surface="timeline"]'); w.scrollLeft = 0; w.scrollTop = 0; document.activeElement?.blur?.(); });
    await frames(4);
    let s = await g();
    console.log("pane:", JSON.stringify(s.pane), "px/day", s.px.toFixed(1));
    expect(s.pane.scrollWidth > s.pane.width + 200, `zoomed in, the timeline is wider than its pane (${s.pane.scrollWidth} > ${s.pane.width})`);
    const offRight = Object.entries(s.boxes).filter(([, b]) => b.x > s.pane.scrollLeft + s.pane.width).map(([k]) => k);
    expect(offRight.length > 0, `some bars start off screen to the right (${offRight.length}) — the control`);
    expect(s.pane.scrollHeight > s.pane.height + 40, `the rows are taller than the pane, so there is somewhere to scroll DOWN to (${s.pane.scrollHeight} > ${s.pane.height})`);
    // Press on empty space left of the first row's bar; drag to near the pane's foot (inside it),
    // then past the RIGHT edge and hold there.
    const top = Math.min(...Object.values(s.boxes).map((b) => b.y));
    const from = { x: s.pane.left + 20, y: s.pane.top + top + 2 };
    const lowY = s.pane.top + s.pane.height - 20;
    const shownRows = Object.entries(s.boxes).filter(([, b]) => b.y < s.pane.height - 20).map(([k]) => k);
    const offRightShown = offRight.filter((k) => shownRows.includes(k));
    expect(offRightShown.length > 0, `bars in the rows the band covers start off screen to the right (${offRightShown.length}) — the control`);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, lowY, { steps: 4 });
    const edge = s.pane.left + s.pane.width;
    await page.mouse.move(edge + 10, lowY, { steps: 6 });
    await frames(20);
    const slow = (await g()).pane.scrollLeft;
    await frames(20);
    const slow2 = (await g()).pane.scrollLeft;
    await page.mouse.move(edge + 70, lowY, { steps: 2 });
    await frames(20);
    const fast = (await g()).pane.scrollLeft;
    console.log("scrollLeft:", 0, "→", slow, "→", slow2, "(20 frames, 10px past) →", fast, "(20 frames, 70px past)");
    expect(slow > 0, `held past the right edge, the timeline scrolls right (${slow})`);
    expect(fast - slow2 > (slow2 - slow) * 1.5, `further past, faster (${slow2 - slow}px in 20 frames at 10px past; ${fast - slow2}px at 70px past)`);
    expect((await g()).pane.scrollTop === 0, "and NOT down — the pointer is inside the pane vertically");
    expect((await page.locator("[data-gantt-band]").count()) === 1, "the band is drawn while held");
    const band = await page.locator("[data-gantt-band]").boundingBox();
    expect(band && band.width > s.pane.width * 0.8, `the band grew with the scroll (${band?.width.toFixed(0)}px wide)`);
    await shot("2-band-scrolling-right");
    let sel = await selected();
    const nowSel = offRightShown.filter((k) => sel.includes(k));
    expect(nowSel.length === offRightShown.length, `bars that were off screen to the right are selected now (${nowSel.length} of ${offRightShown.length})`);
    const offBelow = Object.entries(s.boxes).filter(([, b]) => b.y > s.pane.height).map(([k]) => k);
    expect(offBelow.length > 0 && !offBelow.some((k) => sel.includes(k)), `rows below the pane are not selected yet (${offBelow.length}) — the control`);
    // Down past the BOTTOM edge (and on past the right, so the band reaches the lower rows' bars).
    const bottomEdge = s.pane.top + s.pane.height;
    const t0 = (await g()).pane.scrollTop;
    await page.mouse.move(edge + 30, bottomEdge + 40, { steps: 3 });
    await frames(30);
    const t1 = (await g()).pane.scrollTop;
    console.log("scrollTop:", t0, "→", t1, `(scrollHeight ${(await g()).pane.scrollHeight}, clientHeight ${s.pane.height})`);
    expect(t1 > t0, `past the bottom edge, it scrolls down (${t0} → ${t1})`);
    // The rows that were below the pane AND whose bars the band now overlaps must have joined it.
    const bandBox = await page.locator("[data-gantt-band]").evaluate((el) => ({ x0: el.offsetLeft, y0: el.offsetTop, x1: el.offsetLeft + el.offsetWidth, y1: el.offsetTop + el.offsetHeight }));
    const reached = offBelow.filter((k) => { const b = s.boxes[k]; return b.x <= bandBox.x1 && b.x + Math.max(1, b.width) >= bandBox.x0 && b.y <= bandBox.y1 && b.y + b.height >= bandBox.y0; });
    sel = await selected();
    const belowSel = reached.filter((k) => sel.includes(k));
    console.log("band (content):", JSON.stringify(bandBox), "below-pane rows it reaches:", reached.length);
    expect(reached.length > 0 && belowSel.length === reached.length, `rows that were below the pane join the band (${belowSel.length} of ${reached.length} it reaches)`);
    await shot("2-band-scrolling-down");
    await page.mouse.up();
    const r0 = (await g()).pane.scrollLeft;
    await frames(15);
    const r1 = (await g()).pane.scrollLeft;
    expect(r0 === r1, `released: the scroll stops (${r0} → ${r1})`);
    expect((await page.locator("[data-gantt-band]").count()) === 0, "and the band is gone");
    sel = await selected();
    expect(sel.length > 1, `the band's selection stays after release (${sel.length} rows)`);

    // Esc while scrolling: stops, and puts back the selection it started from.
    await page.evaluate(() => { const w = document.querySelector('[data-surface="timeline"]'); w.scrollLeft = 0; w.scrollTop = 0; });
    await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); st.select(id, st.sheet.columns[0].id); }, ids.cure);
    await frames(4);
    s = await g();
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 });
    await page.mouse.move(s.pane.left + s.pane.width + 40, from.y + 30, { steps: 4 });
    await frames(15);
    const e0 = (await g()).pane.scrollLeft;
    await page.keyboard.press("Escape");
    await frames(2);
    const e1 = (await g()).pane.scrollLeft;
    await frames(15);
    const e2 = (await g()).pane.scrollLeft;
    expect(e0 > 0 && e1 === e2, `Esc while scrolling stops it (${e0} → ${e1} → ${e2})`);
    sel = await selected();
    expect(sel.length === 1 && sel[0] === ids.cure, `and the selection it started from is back (${sel.length})`);
    await page.mouse.up();
    await frames(3);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await frames(4);
  }

  // ── 3. A fit keeps a summary's right-hand label on screen ───────────────────────────────────
  {
    const labelEnd = async () => {
      const s = await g();
      const name = await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); return st.sheet.rows.find((r) => r.id === id).cells[st.sheet.columns[0].id]; }, ids.sub);
      const w = await page.evaluate(({ font, text }) => { const c = document.createElement("canvas").getContext("2d"); c.font = font; return c.measureText(text).width; }, { font: LABEL_FONT, text: name });
      const b = s.boxes[ids.sub];
      return { end: b.x + b.width + LABEL_GAP + w - s.pane.scrollLeft, width: s.pane.width, px: s.px, barEnd: b.x + b.width - s.pane.scrollLeft };
    };
    await page.evaluate(() => { const w = document.querySelector('[data-surface="timeline"]'); w.scrollLeft = 0; w.scrollTop = 0; });
    await frames(4);
    const g0 = await g();
    const sub = g0.boxes[ids.sub];
    // Clicked inside the pane: the summary's first 40px (it may run on past the pane's right edge).
    await page.mouse.dblclick(g0.left + sub.x + Math.min(40, sub.width / 2), g0.top + sub.y + sub.height / 2);
    await page.waitForTimeout(600);
    console.log("double-click said:", JSON.stringify(await page.locator("[data-transient-notice]").innerText().catch(() => "")));
    let L = await labelEnd();
    console.log("double-click Substructure:", JSON.stringify(L));
    expect(L.end <= L.width, `double-click: "Substructure" ends inside the pane (${L.end.toFixed(1)} ≤ ${L.width})`);
    expect(L.barEnd > L.width * 0.6, `and the summary still fills most of it (bar ends at ${L.barEnd.toFixed(0)} of ${L.width})`);
    await shot("3-summary-double-click");
    await tidy(page);
    // Zoom to selection, from a far zoom, the summary selected.
    for (let i = 0; i < 4; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
    await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); st.select(id, st.sheet.columns[0].id); document.activeElement?.blur?.(); }, ids.sub);
    await page.locator('button[data-action="view.zoomToSelection"]').click();
    await page.waitForTimeout(600);
    L = await labelEnd();
    console.log("Zoom to selection, Substructure:", JSON.stringify(L));
    expect(L.end <= L.width, `Zoom to selection: "Substructure" ends inside the pane (${L.end.toFixed(1)} ≤ ${L.width})`);
    await shot("3-zoom-to-selection");
    await tidy(page);
  }

  // ── 4. One tooltip at a time ────────────────────────────────────────────────────────────────
  {
    const fit = page.locator('button[data-action="view.zoomToFit"]');
    const sel = page.locator('button[data-action="view.zoomToSelection"]');
    await page.mouse.move(800, 980);
    await fit.focus();
    await page.waitForTimeout(150);
    const before = await page.locator('[role="tooltip"]').allInnerTexts();
    expect(before.length === 1, `focused, Zoom to fit shows its tooltip (${JSON.stringify(before)})`);
    await sel.hover();
    await page.waitForTimeout(700);
    const after = await page.locator('[role="tooltip"]').allInnerTexts();
    console.log("tooltips after hovering the next button:", JSON.stringify(after));
    expect(after.length === 1, `hovering the next button: ONE tooltip (${after.length})`);
    expect(after.length === 1 && after[0] !== before[0], `and it is the hovered button's, not the focused one's (${JSON.stringify(after[0])})`);
    expect(await fit.evaluate((el) => el === document.activeElement), "the focused button keeps its focus");
    await shot("4-one-tooltip");
    await page.mouse.move(800, 980);
    await page.evaluate(() => document.activeElement?.blur?.());
  }

  // ── 5. Undo of an inserted row ──────────────────────────────────────────────────────────────
  {
    await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); st.select(id, st.sheet.columns[0].id); }, ids.blinding);
    const added = await page.evaluate(async (id) => {
      const st = globalThis.__sqStore.getState();
      const n = st.addRow(id, "below");
      globalThis.__sqStore.getState().select(n, st.sheet.columns[0].id);
      return n;
    }, ids.blinding);
    await frames(3);
    await menu(page, "Edit", "Undo");
    await frames(4);
    const after = await page.evaluate((n) => {
      const st = globalThis.__sqStore.getState();
      return { gone: !st.sheet.rows.some((r) => r.id === n), rowId: st.selection.rowId, exists: st.sheet.rows.some((r) => r.id === st.selection.rowId) };
    }, added);
    expect(after.gone, "Undo removed the inserted row");
    expect(after.exists && after.rowId === ids.blinding, `the selection is Blinding, the row it was inserted under (${after.rowId === ids.blinding ? "Blinding" : after.rowId})`);
    const body = await page.locator("body").innerText();
    expect(!body.includes("Not scheduled — this row has no computed dates"), "the detail pane does not describe a deleted row");
    await shot("5-undo-insert");
  }

  expect(errors.length === 0, `no console errors (${errors.slice(0, 3).join(" / ")})`);
};
