/**
 * PROBE — Undo / Redo with the TIMELINE focused (2026-10-19).
 *
 *   PORT=1531 npx vite --port 1531 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/undo-timeline.steps.mjs --port 1531
 *   lsof -ti:1531 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example:
 *   1. Click Blinding's bar (the timeline takes focus), Ctrl+Shift+D → 9 rows. Ctrl+Z with the
 *      timeline still focused → 8 rows, one step. Ctrl+Shift+Z → 9 again; Ctrl+Z; Ctrl+Y → 9.
 *   2. NO DOUBLE FIRE in the grid: two edits, then Ctrl+Z with a grid cell focused undoes exactly
 *      ONE of them (past drops by one, not two).
 *   3. Control — a text field keeps its own undo: type in the filter box, Ctrl+Z → the sheet is unchanged.
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt`. LOOK AT THE SHOTS.
 */
import { openWorkedExample, tidy, collectErrors } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await openWorkedExample(page);
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const rows = () => page.evaluate(() => globalThis.__sqStore.getState().sheet.rows.length);
  const past = () => page.evaluate(() => globalThis.__sqStore.getState().past.length);
  const future = () => page.evaluate(() => globalThis.__sqStore.getState().future.length);
  const timelineFocused = () => page.evaluate(() => !!document.activeElement?.closest('[data-surface="timeline"]'));
  const idOf = (name) =>
    page.evaluate((n) => {
      const s = globalThis.__sqStore.getState();
      return s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id;
    }, name);

  for (let i = 0; i < 12; i++) {
    const px = await page.evaluate(() => globalThis.__sqGantt?.pxPerDay ?? 99);
    if (px >= 20) break;
    await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  }
  await frames(3);
  await page.evaluate(() => globalThis.__sqStore.setState({ past: [], future: [] }));

  // ── 1. Duplicate from the timeline, then Undo / Redo with the timeline focused ──────────────────
  const bl = await idOf("Blinding");
  const p = await page.evaluate((id) => {
    const G = globalThis.__sqGantt;
    const r = G.canvas.current.getBoundingClientRect();
    const b = G.boxes.current.get(id);
    return { x: r.left + b.x + b.width / 2, y: r.top + b.y + b.height / 2 };
  }, bl);
  await page.mouse.click(p.x, p.y);
  await page.locator('[data-surface="timeline"]').first().focus();
  await frames(2);
  expect(await timelineFocused(), "the timeline holds focus");
  const base = await rows();
  await page.keyboard.press("Control+Shift+D");
  await frames(6);
  expect((await rows()) === base + 1, `Ctrl+Shift+D duplicated one row (${base} -> ${await rows()})`);
  expect((await past()) === 1, "one undo step");
  await shot("duplicated-from-timeline");

  await tidy(page);
  await page.locator('[data-surface="timeline"]').first().focus();
  expect(await timelineFocused(), "the timeline still holds focus before Ctrl+Z");
  await page.keyboard.press("Control+z");
  await frames(4);
  expect((await rows()) === base, `Ctrl+Z with the timeline focused undoes it (${await rows()})`);
  expect((await past()) === 0 && (await future()) === 1, "exactly one step undone");
  await shot("undone-from-timeline");

  await page.keyboard.press("Control+Shift+Z");
  await frames(4);
  expect((await rows()) === base + 1, `Ctrl+Shift+Z redoes it (${await rows()})`);
  await page.keyboard.press("Control+z");
  await frames(4);
  await page.keyboard.press("Control+y");
  await frames(4);
  expect((await rows()) === base + 1 && (await future()) === 0, `Ctrl+Y redoes it too (${await rows()})`);
  await page.keyboard.press("Control+z");
  await frames(4);
  expect((await rows()) === base, "back to the start");

  // ── 2. No double fire with the GRID focused ────────────────────────────────────────────────────
  await page.evaluate(() => globalThis.__sqStore.setState({ past: [], future: [] }));
  const nameCol = await page.evaluate(() => globalThis.__sqStore.getState().sheet.columns[0].id);
  await page.evaluate(
    ({ id, col }) => {
      const st = globalThis.__sqStore.getState();
      st.setCells([{ rowId: id, columnId: col, value: "Blinding A" }]);
      globalThis.__sqStore.getState().setCells([{ rowId: id, columnId: col, value: "Blinding B" }]);
    },
    { id: bl, col: nameCol },
  );
  await frames(3);
  expect((await past()) === 2, `two edits on the stack (${await past()})`);
  const cell = page.locator(`#gc-${bl}-${nameCol}`);
  await cell.click();
  await frames(2);
  expect(!(await timelineFocused()), "the grid holds focus now");
  await page.keyboard.press("Control+z");
  await frames(4);
  const afterGrid = await page.evaluate(
    ({ id, col }) => globalThis.__sqStore.getState().sheet.rows.find((r) => r.id === id).cells[col],
    { id: bl, col: nameCol },
  );
  expect((await past()) === 1 && afterGrid === "Blinding A", `Ctrl+Z in the grid undid ONE step, not two (past ${await past()}, name "${afterGrid}")`);
  await page.keyboard.press("Control+z");
  await frames(4);
  expect((await past()) === 0, "and the second press the other");
  await shot("grid-undo-one-step");

  // ── 3. Control: a text field keeps its own undo ───────────────────────────────────────────────
  await page.evaluate(() => globalThis.__sqStore.setState({ past: [], future: [] }));
  await page.keyboard.press("Control+Shift+D").catch(() => {});
  await frames(4);
  const before = await rows();
  const pastBefore = await past();
  const field = page.locator('input[placeholder^="Filter rows"]').first();
  expect((await field.count()) === 1, "the filter box is there");
  await field.click();
  await page.keyboard.type("abc");
  await page.keyboard.press("Control+z");
  await frames(4);
  expect((await rows()) === before && (await past()) === pastBefore, `Ctrl+Z in a text field left the sheet alone (${await rows()} rows, past ${await past()})`);
  await shot("text-field-undo");
  await field.fill("");

  expect(errors.length === 0, `no console errors (${errors.join(" / ")})`);
};
