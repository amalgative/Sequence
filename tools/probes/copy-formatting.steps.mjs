/**
 * PROBE — Copy formatting, the format painter (2026-10-07).
 *
 *   PORT=1587 npx vite --port 1587 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/copy-formatting.steps.mjs --port 1587
 *   lsof -ti:1587 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example:
 *   1. Excavate's bar is overridden from its own menu, "Override just this bar…" (the UI door), then
 *      given bold, red text, a pale yellow fill and a GREEN bar through the store. ⚠ There is no way
 *      to bold a cell or pick an override colour directly in this product (cell styling is rule-driven,
 *      and Mod+B is recorded as unwired for that reason), so the source has to be seeded. Green, because
 *      the override's default red is the same red as every critical bar and would prove nothing.
 *   2. CELL: Excavate's name cell selected, the toolbar brush → the armed notice and the pressed brush.
 *      Click Blinding's name → Blinding takes bold, red and the fill, NOT the bar; the notice goes
 *      (single-use) and the transient notice offers Undo.
 *   3. ROW: right-click Excavate's bar ▸ Copy formatting → click Cure's bar → Cure's bar turns green.
 *   4. Undo (the notice's button) → Cure is back to plain, in ONE step.
 *   5. Sticky: double-click the brush, click two rows, both take it; Esc → the notice goes.
 *   6. Locked: lock Strip formwork, arm, click it → refused, said, and the painter stays armed.
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt`. LOOK AT THE SHOTS.
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  await page.waitForLoadState("domcontentloaded");
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await openWorkedExample(page);
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

  const idOf = (name) => page.evaluate((n) => {
    const s = globalThis.__sqStore.getState();
    return s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
  }, name);
  const own = (id) => page.evaluate((i) => globalThis.__sqStore.getState().sheet.barOverrides[i] ?? null, id);
  const armed = () => page.evaluate(() => { const p = globalThis.__sqFormatPainter.getState(); return p.held ? { scope: p.held.scope, sticky: p.sticky } : null; });
  const banner = async () => {
    const b = page.locator("[data-format-painter-notice]");
    return (await b.count()) ? (await b.innerText()).split("\n")[0] : null;
  };
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { tone: await n.getAttribute("data-transient-notice"), text: (await n.innerText()).split("\n")[0], undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  const nameCell = (name) => page.locator('[role="gridcell"]').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
  const g = () =>
    page.evaluate(() => {
      const G = globalThis.__sqGantt;
      const r = G.canvas.current.getBoundingClientRect();
      const boxes = Object.fromEntries([...G.boxes.current].map(([k, b]) => [k, { x: b.x, width: b.width, y: b.y, height: b.height }]));
      return { left: r.left, top: r.top, px: G.pxPerDay, boxes };
    });
  const barAt = async (id) => {
    const s = await g();
    const b = s.boxes[id];
    return { x: s.left + b.x + b.width / 2, y: s.top + b.y + b.height / 2 };
  };
  const brush = page.locator('button[data-action="format.copy"]');

  for (let i = 0; i < 12 && (await g()).px < 20; i++) await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  await frames(3);

  const ex = await idOf("Excavate");
  const blinding = await idOf("Blinding");
  const cure = await idOf("Cure");
  const pour = await idOf("Pour slab");

  // ── 1. The source ───────────────────────────────────────────────────────────────────────────────
  let p = await barAt(ex);
  await page.mouse.click(p.x, p.y, { button: "right" });
  await page.waitForSelector('[role="menu"]', { timeout: 3000 });
  await page.locator('[role="menu"] [role="menuitem"]', { hasText: "Override just this bar" }).first().click();
  await frames(4);
  // The text half, which has no door of its own — added to the override the menu just made.
  await page.evaluate((i) => {
    const st = globalThis.__sqStore.getState();
    st.setBarOverride(i, { ...st.sheet.barOverrides[i], bold: true, textColor: "#d32f2f", background: "#fff3c4", barFill: "#2e7d32" });
  }, ex);
  await frames(3);
  const exOwn = await own(ex);
  console.log("Excavate's own formatting:", JSON.stringify(exOwn));
  expect(exOwn?.bold === true && exOwn?.barFill, "Excavate has bold text and its own bar fill");
  await shot("1-source");

  // ── 2. CELL ─────────────────────────────────────────────────────────────────────────────────────
  await nameCell("Excavate").click();
  await brush.click();
  await frames(3);
  expect(JSON.stringify(await armed()) === JSON.stringify({ scope: "cell", sticky: false }), `armed single-use, cell scope (${JSON.stringify(await armed())})`);
  const b1 = await banner();
  console.log("banner:", b1);
  expect(b1?.startsWith("Click cells or rows to apply the formatting · Esc to stop"), "the armed notice says what to do");
  expect((await brush.getAttribute("aria-pressed")) === "true", "the brush shows pressed while armed");
  expect((await page.evaluate(() => document.documentElement.dataset.formatPainter)) === "cell", "the root carries the armed attribute (the cursor)");
  await shot("2-armed-cell");
  const pastBefore = await page.evaluate(() => globalThis.__sqStore.getState().past.length);
  await nameCell("Blinding").click();
  await frames(4);
  const bl = await own(blinding);
  console.log("Blinding now:", JSON.stringify(bl));
  expect(bl?.bold === true && bl?.textColor === "#d32f2f" && bl?.background === "#fff3c4", "Blinding took bold, red text and the fill");
  expect(bl?.barFill === undefined, "…and NOT the bar (a cell's formatting)");
  expect((await armed()) === null && (await banner()) === null, "single-use: spent by the click");
  expect((await page.evaluate(() => globalThis.__sqStore.getState().past.length)) === pastBefore + 1, "one undo step");
  console.log("notice:", JSON.stringify(await notice()));
  await shot("2-cell-applied");

  // ── 3. ROW, from the bar ────────────────────────────────────────────────────────────────────────
  const cureBarBefore = await own(cure);
  p = await barAt(ex);
  await page.mouse.click(p.x, p.y, { button: "right" });
  await page.waitForSelector('[role="menu"]', { timeout: 3000 });
  await page.locator('[role="menu"] [role="menuitem"]', { hasText: /^Copy formatting$/ }).first().click();
  await frames(3);
  expect((await armed())?.scope === "row", "from the bar: row scope");
  await shot("3-armed-row");
  p = await barAt(cure);
  await page.mouse.click(p.x, p.y);
  await frames(5);
  const cu = await own(cure);
  console.log("Cure before:", JSON.stringify(cureBarBefore), "after:", JSON.stringify(cu));
  expect(cu?.barFill === exOwn.barFill && cu?.bold === true, "Cure took the bar's fill and the text formatting");
  const n3 = await notice();
  console.log("notice:", JSON.stringify(n3));
  expect(n3?.undo === 1, "the notice offers Undo");
  await shot("3-row-applied-gantt");

  // ── 4. Undo ─────────────────────────────────────────────────────────────────────────────────────
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(5);
  expect(JSON.stringify(await own(cure)) === JSON.stringify(cureBarBefore), "Undo puts Cure back in one step");
  expect((await own(blinding))?.bold === true, "…and leaves the earlier paste alone");
  await shot("4-undone");

  // ── 5. Sticky ───────────────────────────────────────────────────────────────────────────────────
  await nameCell("Excavate").click();
  await brush.dblclick();
  await frames(3);
  expect(JSON.stringify(await armed()) === JSON.stringify({ scope: "cell", sticky: true }), `double-click: sticky (${JSON.stringify(await armed())})`);
  console.log("banner:", await banner());
  await nameCell("Cure").click();
  await nameCell("Pour slab").click();
  await frames(3);
  expect((await own(cure))?.bold === true && (await own(pour))?.bold === true, "sticky painted both rows");
  expect((await armed())?.sticky === true, "and is still armed");
  await shot("5-sticky");
  await page.keyboard.press("Escape");
  await frames(3);
  expect((await armed()) === null && (await banner()) === null, "Esc stops it");
  expect((await page.evaluate(() => document.documentElement.dataset.formatPainter)) === undefined, "the cursor goes with it");

  // ── 6. Locked ───────────────────────────────────────────────────────────────────────────────────
  const plain = await idOf("Strip formwork");
  if (plain) {
    await page.evaluate((i) => globalThis.__sqStore.getState().setRowsLocked([i], true), plain);
    const before = await own(plain);
    await nameCell("Excavate").click();
    await page.keyboard.press("Control+Alt+C");
    await frames(3);
    expect((await armed())?.scope === "cell", "Ctrl+Alt+C arms it");
    const name = await page.evaluate((i) => { const s = globalThis.__sqStore.getState(); return s.sheet.rows.find((r) => r.id === i).cells[s.sheet.columns[0].id]; }, plain);
    await nameCell(name).click();
    await frames(4);
    const n6 = await notice();
    console.log("locked notice:", JSON.stringify(n6));
    expect(n6?.tone === "refusal" && /locked/.test(n6.text), "a locked row refuses, out loud");
    expect(JSON.stringify(await own(plain)) === JSON.stringify(before), "the locked row is unchanged");
    expect((await armed()) !== null, "the painter is still armed after a refused click");
    await shot("6-locked");
    await page.keyboard.press("Escape");
  } else console.log("no row named Strip formwork — step 6 skipped");
};
