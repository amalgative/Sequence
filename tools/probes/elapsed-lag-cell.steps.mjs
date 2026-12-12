/**
 * PROBE — a lag in calendar days typed into the Predecessors cell (`5FS+3ed`).
 *
 *   PORT=1481 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/elapsed-lag-cell.steps.mjs --port 1481
 *
 * On the Worked example, Pour slab (row 5) finishes Thu 22 Jan 2026 and Cure (row 6, 7ed) follows it.
 * Typed into Cure's Predecessors cell, through the real grid editor:
 *   1. `5FS+3ed` → the cell shows `5+3ed`; Cure starts Mon 26 Jan (Fri 23, Sat 24, Sun 25 are the
 *      three calendar days). Compare step 3.
 *   2. `5FS+1ed` → +1ed is Sat 24, which the calendar does not work → Cure starts Mon 26, NOT Sat 24
 *      (the snap fixed alongside this; before it the grid read Saturday).
 *   3. control: `5FS+3d` → the next working day is Fri 23, three WORKING days on (Mon 26, Tue 27,
 *      Wed 28) → Cure starts Wed 28.
 * Each is checked on the grid's own Start cell, not only the store.
 */
import { openWorkedExample, collectErrors } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await openWorkedExample(page);

  /** The grid cell in column `header` on the row whose name cell reads `name`. */
  const cellLocator = async (name, header) => {
    const where = await page.evaluate(({ name, header }) => {
      const heads = [...document.querySelectorAll('[role="columnheader"]')];
      const h = heads.find((x) => x.textContent.trim().startsWith(header));
      if (!h) return { error: `no ${header} column` };
      const rowEl = [...document.querySelectorAll('[role="row"]')].find((r) =>
        [...r.querySelectorAll('[role="gridcell"]')].some((c) => c.textContent.trim() === name),
      );
      if (!rowEl) return { error: `no row ${name}` };
      return { col: h.getAttribute("aria-colindex"), row: rowEl.getAttribute("aria-rowindex") };
    }, { name, header });
    if (where.error) throw new Error(where.error);
    return page.locator(`[role="row"][aria-rowindex="${where.row}"] [role="gridcell"][aria-colindex="${where.col}"]`);
  };
  const text = async (name, header) => ((await (await cellLocator(name, header)).textContent()) ?? "").trim();
  const storeStart = () =>
    page.evaluate(() => {
      const st = globalThis.__sqStore.getState();
      const cure = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === "Cure");
      return st.derived.tasks.get(String(cure.id))?.start;
    });

  /** Type into Cure's Predecessors cell through the grid editor and commit with Enter. */
  const typePred = async (value) => {
    const cell = await cellLocator("Cure", "Predecessors");
    await cell.dblclick();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(value, { delay: 30 });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
  };

  expect((await text("Cure", "Predecessors")) === "5", `control: Cure's Predecessors cell starts as "5" (read ${await text("Cure", "Predecessors")})`);

  await typePred("5FS+3ed");
  expect((await text("Cure", "Predecessors")) === "5+3ed", `typed 5FS+3ed, the cell shows "5+3ed" (read "${await text("Cure", "Predecessors")}")`);
  expect((await storeStart()) === "2026-01-26", `Cure starts Mon 26 Jan after +3 calendar days (store: ${await storeStart()})`);
  const shown3 = await text("Cure", "Start");
  expect(/26/.test(shown3), `the grid's Start cell reads the 26th (read "${shown3}")`);
  await shot("elapsed-lag-5FS+3ed");

  await typePred("5FS+1ed");
  expect((await text("Cure", "Predecessors")) === "5+1ed", `typed 5FS+1ed, the cell shows "5+1ed"`);
  expect((await storeStart()) === "2026-01-26", `+1ed lands on Sat 24, so Cure starts Mon 26 — not Saturday (store: ${await storeStart()})`);
  const shown1 = await text("Cure", "Start");
  expect(/26/.test(shown1) && !/24/.test(shown1), `the grid's Start cell reads the 26th, not the 24th (read "${shown1}")`);
  await shot("elapsed-lag-5FS+1ed-snaps-to-monday");

  await typePred("5FS+3d");
  expect((await text("Cure", "Predecessors")) === "5+3d", `control: typed 5FS+3d, the cell shows "5+3d"`);
  expect((await storeStart()) === "2026-01-28", `control: Fri 23 + three WORKING days → Cure starts Wed 28 (store: ${await storeStart()})`);
  await shot("control-working-lag-5FS+3d");

  expect(errors.length === 0, `no console errors (${errors.join(" | ")})`);
};
