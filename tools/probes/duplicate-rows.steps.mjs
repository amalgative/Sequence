/**
 * PROBE — Duplicate rows (2026-10-07): Edit ▸ Duplicate, the Gantt bar menu, the grid's row menu.
 *
 *   PORT=1523 npm run dev &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/duplicate-rows.steps.mjs --port 1523
 *   lsof -ti:1523 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example (Substructure, a summary over seven chained tasks):
 *   1. Select Substructure, Edit ▸ Duplicate → eight new rows directly below the subtree: a second
 *      Substructure over copies of its seven tasks, chained to EACH OTHER (the copy of Blinding
 *      follows the copy of Excavate, not the original), every copy has a bar on the Gantt, the
 *      copies are selected, and the notice says "Duplicated 8 rows (a summary and its 7 tasks)."
 *      with Undo. Control: the original Blinding still follows the original Excavate.
 *   2. The notice's Undo → back to eight rows, in one step.
 *   3. Right-click Blinding's bar ▸ Duplicate → one copy directly below Blinding, with no links;
 *      the notice says 2 links to rows outside were left off (Excavate → Blinding, Blinding →
 *      Rebar). Ctrl+Z restores.
 *   4. Right-click Cure's grid row ▸ Duplicate → one copy directly below Cure; Ctrl+Z restores.
 *
 * ⚠ The Gantt is a CANVAS: geometry from `__sqGantt`. LOOK AT THE SHOTS.
 */
import { openWorkedExample, menu, tidy, collectErrors } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await openWorkedExample(page);
  const frames = (n = 3) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

  const state = () =>
    page.evaluate(() => {
      const s = globalThis.__sqStore.getState();
      const name = s.sheet.columns[0].id;
      const pred = s.sheet.columns.find((c) => c.system === "predecessors").id;
      const byId = new Map(s.sheet.rows.map((r) => [r.id, r]));
      const sel = s.selection;
      const selected = new Set([...(sel.rows ?? []), sel.rowId]);
      return {
        past: s.past.length,
        rows: s.sheet.rows.map((r) => ({
          id: r.id,
          name: r.cells[name],
          parent: r.parentId ? byId.get(r.parentId)?.cells[name] : null,
          preds: (r.cells[pred] ?? []).map((x) => x.split(":")[0]),
          bar: !!globalThis.__sqGantt?.boxes.current.get(r.id),
          selected: selected.has(r.id),
        })),
      };
    });
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { text: (await n.innerText()).split("\n")[0], undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  const idOf = async (name) => (await state()).rows.find((r) => r.name === name).id;
  const nameCell = (name) =>
    page
      .locator('[role="row"]')
      .filter({ has: page.locator('[role="gridcell"]', { hasText: new RegExp(`${name}$`) }) })
      .locator('[role="gridcell"]', { hasText: new RegExp(`${name}$`) })
      .first();

  // A working zoom, so every bar is on screen.
  for (let i = 0; i < 12; i++) {
    const px = await page.evaluate(() => globalThis.__sqGantt?.pxPerDay ?? 99);
    if (px >= 20) break;
    await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  }
  await frames(3);

  const start = await state();
  console.log("start:", start.rows.map((r) => r.name).join(" | "));
  expect(start.rows.length === 8, `the worked example has 8 rows (${start.rows.length})`);

  // ── 1. Edit ▸ Duplicate on the summary ───────────────────────────────────────────────────────
  await nameCell("Substructure").click();
  await menu(page, "Edit", "Duplicate");
  await frames(6);
  const dup = await state();
  console.log("after duplicate:", dup.rows.map((r) => `${r.parent ? "  " : ""}${r.name}${r.selected ? "*" : ""}`).join(" | "));
  expect(dup.rows.length === 16, `16 rows (${dup.rows.length})`);
  expect(dup.past === start.past + 1, "one undo step");
  const copies = dup.rows.slice(8);
  expect(copies[0].name === "Substructure" && copies[0].parent === null, "a second Substructure, top-level, below the first subtree");
  expect(copies.slice(1).every((r) => r.parent === "Substructure" && r.id !== start.rows[0].id), "its seven tasks under it");
  const copyId = (name) => copies.find((r) => r.name === name).id;
  const blindingCopy = copies.find((r) => r.name === "Blinding");
  expect(blindingCopy.preds.length === 1 && blindingCopy.preds[0] === copyId("Excavate"), "the copy of Blinding follows the COPY of Excavate");
  const blinding = dup.rows.find((r) => r.name === "Blinding" && r.id === start.rows.find((s) => s.name === "Blinding").id);
  expect(blinding.preds[0] === start.rows.find((s) => s.name === "Excavate").id, "control: the original Blinding still follows the original Excavate");
  expect(copies.every((r) => r.bar), "every copy has a bar on the Gantt");
  expect(copies.every((r) => r.selected) && dup.rows.slice(0, 8).every((r) => !r.selected), "the copies, and only the copies, are selected");
  let n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(n?.text === "Duplicated 8 rows (a summary and its 7 tasks)." && n.undo === 1, `the notice says it, with Undo (${n?.text})`);
  await shot("duplicate-summary");

  // ── 2. Undo from the notice ─────────────────────────────────────────────────────────────────
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(4);
  const undone = await state();
  expect(undone.rows.length === 8 && undone.past === start.past, `Undo restores 8 rows in one step (${undone.rows.length})`);
  await shot("duplicate-summary-undone");
  await tidy(page);

  // ── 3. The bar menu ─────────────────────────────────────────────────────────────────────────
  const bl = await idOf("Blinding");
  const p = await page.evaluate((id) => {
    const G = globalThis.__sqGantt;
    const r = G.canvas.current.getBoundingClientRect();
    const b = G.boxes.current.get(id);
    return { x: r.left + b.x + b.width / 2, y: r.top + b.y + b.height / 2 };
  }, bl);
  await page.mouse.click(p.x, p.y, { button: "right" });
  await page.waitForSelector('[role="menu"]', { timeout: 3000 });
  await shot("bar-menu-duplicate");
  await page.locator('[role="menu"] [role="menuitem"]', { hasText: /^Duplicate$/ }).first().click();
  await frames(6);
  const viaBar = await state();
  const at = viaBar.rows.findIndex((r) => r.id === bl);
  expect(viaBar.rows.length === 9 && viaBar.rows[at + 1].name === "Blinding" && viaBar.rows[at + 1].preds.length === 0, "one copy of Blinding directly below it, with no links");
  n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(n?.text === "Duplicated 1 row; 2 links to rows outside were left off." && n.undo === 1, `the notice counts the outside links (${n?.text})`);
  await shot("bar-menu-duplicated");
  await nameCell("Excavate").click();
  await page.keyboard.press("Control+z");
  await frames(4);
  expect((await state()).rows.length === 8, "Ctrl+Z restores");
  await tidy(page);

  // ── 4. The grid's row menu ──────────────────────────────────────────────────────────────────
  const cure = await idOf("Cure");
  await nameCell("Cure").click({ button: "right" });
  const item = page.locator('[role="menu"].context-menu [role="menuitem"]', { hasText: /^Duplicate$/ });
  expect((await item.count()) === 1, "the row menu offers Duplicate");
  await shot("row-menu-duplicate");
  await item.click();
  await frames(6);
  const viaRow = await state();
  const ci = viaRow.rows.findIndex((r) => r.id === cure);
  expect(viaRow.rows.length === 9 && viaRow.rows[ci + 1].name === "Cure", "one copy of Cure directly below it");
  n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(/^Duplicated 1 row; 2 links to rows outside were left off\.$/.test(n?.text ?? ""), `the notice (${n?.text})`);
  await shot("row-menu-duplicated");
  await nameCell("Excavate").click();
  await page.keyboard.press("Control+z");
  await frames(4);
  expect((await state()).rows.length === 8, "Ctrl+Z restores");

  expect(errors.length === 0, `no console errors (${errors.join(" / ")})`);
};
