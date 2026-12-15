/**
 * PROBE — Task templates (2026-10-18): Insert ▸ Save as task template…, Insert ▸ From task template…,
 * and managing them (export, import, rename, delete) in the From… dialog.
 *
 *   PORT=1537 npm run dev &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/task-templates.steps.mjs --port 1537
 *   lsof -ti:1537 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example (Substructure over Excavate → Blinding → Rebar and formwork → Pour slab →
 * Cure → Strip formwork → Substructure complete):
 *   1. Select Rebar and formwork … Cure (click, Shift+click), Insert ▸ Save as task template… → the
 *      dialog says 3 rows, 2 links between them, 2 links to rows outside not saved; name it
 *      "Pour a slab", Save → the notice says so, the schedule is unchanged, and the template is in the
 *      browser's storage (per user, not in the schedule).
 *   2. Select Substructure complete, Insert ▸ From task template… → pick it, Start no earlier than
 *      2026-03-02, Insert → three new rows directly below Substructure complete, chained to EACH OTHER
 *      (the copy of Pour slab follows the copy of Rebar and formwork), the first starting 2026-03-02,
 *      each with a Gantt bar, selected, and the notice says it with Undo. Control: the original Pour
 *      slab still follows the original Rebar and formwork.
 *   3. Undo from the notice → back to eight rows in one step.
 *   4. In the From… dialog: Export… downloads a .amtask file; Import a file… with that file adds
 *      "Pour a slab (2)"; Delete removes it again.
 *   5. The grid's right-click menu offers Save as task template… and opens the same dialog.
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
      // A Shift+click range is anchor → active, not a `rows` list.
      const ids = s.sheet.rows.map((r) => r.id);
      const [a, b] = [ids.indexOf(sel.anchorRowId ?? sel.rowId), ids.indexOf(sel.rowId)].sort((x, y) => x - y);
      const selected = new Set(sel.rows ?? (a >= 0 ? ids.slice(a, b + 1) : [sel.rowId]));
      return {
        past: s.past.length,
        rows: s.sheet.rows.map((r) => ({
          id: r.id,
          name: r.cells[name],
          parent: r.parentId ? byId.get(r.parentId)?.cells[name] : null,
          preds: (r.cells[pred] ?? []).map((x) => x.split(":")[0]),
          start: s.derived?.tasks.get(r.id)?.start ?? null,
          bar: !!globalThis.__sqGantt?.boxes.current.get(r.id),
          selected: selected.has(r.id),
        })),
      };
    });
  const notice = async () => {
    const n = page.locator("[data-transient-notice]");
    return (await n.count()) ? { text: (await n.innerText()).split("\n")[0], undo: await n.getByRole("button", { name: "Undo" }).count() } : null;
  };
  const nameCell = (name) =>
    page
      .locator('[role="row"]')
      .filter({ has: page.locator('[role="gridcell"]', { hasText: new RegExp(`${name}$`) }) })
      .locator('[role="gridcell"]', { hasText: new RegExp(`${name}$`) })
      .first();
  const dialog = (title) => page.locator('[role="dialog"]', { has: page.getByText(title, { exact: true }) });

  // A working zoom, so every bar is on screen.
  for (let i = 0; i < 12; i++) {
    const px = await page.evaluate(() => globalThis.__sqGantt?.pxPerDay ?? 99);
    if (px >= 20) break;
    await page.locator('button[aria-label="Zoom in"]:not([data-action])').click();
  }
  await frames(3);
  const start = await state();
  expect(start.rows.length === 8, `the worked example has 8 rows (${start.rows.length})`);

  // ── 1. Save three chained tasks ──────────────────────────────────────────────────────────────
  await nameCell("Rebar and formwork").click();
  await nameCell("Cure").click({ modifiers: ["Shift"] });
  const picked = (await state()).rows.filter((r) => r.selected).map((r) => r.name);
  expect(picked.join("|") === "Rebar and formwork|Pour slab|Cure", `three rows selected (${picked.join(", ")})`);
  await menu(page, "Insert", "Save as task template…");
  const save = page.locator('[data-surface="save-task-template"]');
  await save.waitFor({ timeout: 3000 });
  const count = await page.locator("[data-task-template-count]").innerText();
  console.log("save dialog:", count);
  expect(count === "3 rows, 2 links between them. 2 links to rows outside will not be saved.", `the dialog counts what it will keep (${count})`);
  await page.getByLabel("Template name").fill("Pour a slab");
  await page.getByLabel("Description").fill("Formwork, pour and cure");
  await shot("save-task-template");
  await page.getByRole("button", { name: "Save task template" }).click();
  await frames(4);
  let n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(n?.text === "Saved “Pour a slab” as a task template: 3 tasks and 2 links; 2 links to rows outside were left out.", `the notice says it (${n?.text})`);
  const after1 = await state();
  expect(after1.rows.length === 8 && after1.past === start.past, "the schedule itself is unchanged, with nothing to undo");
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("amalgative-task-templates") ?? "[]"));
  expect(kept.length === 1 && kept[0].name === "Pour a slab" && kept[0].rows.length === 3, "kept in the browser's storage, per user");
  await tidy(page);

  // ── 2. Insert below Substructure complete ───────────────────────────────────────────────────
  await nameCell("Substructure complete").click();
  await menu(page, "Insert", "From task template…");
  const from = page.locator('[data-surface="insert-task-template"]');
  await from.waitFor({ timeout: 3000 });
  const where = await page.locator("[data-task-template-where]").innerText();
  expect(where === "Below “Substructure complete”, after anything under it.", `the dialog says where (${where})`);
  await page.getByLabel("Start no earlier than").fill("2026-03-02");
  await shot("insert-task-template");
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await frames(6);
  const ins = await state();
  console.log("after insert:", ins.rows.map((r) => `${r.parent ? "  " : ""}${r.name}${r.selected ? "*" : ""} ${r.start}`).join(" | "));
  expect(ins.rows.length === 11, `11 rows (${ins.rows.length})`);
  expect(ins.past === start.past + 1, "one undo step");
  const copies = ins.rows.slice(8);
  expect(copies.map((r) => r.name).join("|") === "Rebar and formwork|Pour slab|Cure", "the three tasks, directly below Substructure complete");
  expect(copies.every((r) => r.parent === "Substructure"), "at its level, under Substructure");
  expect(copies[0].preds.length === 0, "the outside link Blinding → Rebar is not recreated");
  expect(copies[1].preds.join() === copies[0].id && copies[2].preds.join() === copies[1].id, "chained to EACH OTHER");
  const pourOrig = ins.rows.find((r) => r.name === "Pour slab" && !copies.includes(r));
  expect(pourOrig.preds.join() === start.rows.find((r) => r.name === "Rebar and formwork").id, "control: the original Pour slab still follows the original Rebar and formwork");
  expect(copies[0].start === "2026-03-02", `the first copy starts on the date given (${copies[0].start})`);
  expect(copies[1].start > copies[0].start, "and the next follows from its link");
  expect(copies.every((r) => r.bar), "every new row has a bar on the Gantt");
  expect(copies.every((r) => r.selected) && ins.rows.slice(0, 8).every((r) => !r.selected), "the new rows, and only those, are selected");
  n = await notice();
  console.log("notice:", JSON.stringify(n));
  expect(n?.text === "Inserted “Pour a slab”: 3 tasks and 2 links. The first task starts no earlier than 2026-03-02." && n.undo === 1, `the notice says it, with Undo (${n?.text})`);
  await shot("inserted");

  // ── 3. Undo ─────────────────────────────────────────────────────────────────────────────────
  await page.locator("[data-transient-notice]").getByRole("button", { name: "Undo" }).click();
  await frames(4);
  const undone = await state();
  expect(undone.rows.length === 8 && undone.past === start.past, `Undo restores 8 rows in one step (${undone.rows.length})`);
  await tidy(page);

  // ── 4. Export, import, delete ───────────────────────────────────────────────────────────────
  await menu(page, "Insert", "From task template…");
  await from.waitFor({ timeout: 3000 });
  const dl = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
  await page.locator("[data-task-template-export]").first().click();
  const file = await dl;
  const path = file ? await file.path().catch(() => null) : null;
  const { readFileSync } = await import("node:fs");
  const text = path ? readFileSync(path, "utf8") : "";
  expect(file?.suggestedFilename() === "Pour a slab.amtask", `Export… downloads Pour a slab.amtask (${file?.suggestedFilename()})`);
  expect(/"kind": "amalgative-sequence-task-template"/.test(text), "the file says what it is");
  await page.locator('input[aria-label="Task template file"]').setInputFiles({ name: "Pour a slab.amtask", mimeType: "application/json", buffer: Buffer.from(text) });
  await page.getByText("Imported as “Pour a slab (2)”, because “Pour a slab” was taken.").waitFor({ timeout: 3000 }).catch(() => {});
  const listed = await page.locator("[data-task-template-choice]").allInnerTexts();
  console.log("listed:", JSON.stringify(listed.map((t) => t.split("\n")[0])));
  expect(listed.length === 2 && listed[1].startsWith("Pour a slab (2)"), "Import a file… adds it as Pour a slab (2)");
  await shot("imported");
  const second = await page.locator("[data-task-template-choice]").nth(1).getAttribute("data-task-template-choice");
  await page.locator(`[data-task-template-delete="${second}"]`).click();
  await page.locator(`[data-task-template-confirm-delete="${second}"]`).click();
  await frames(3);
  expect((await page.locator("[data-task-template-choice]").count()) === 1, "Delete removes it");
  await page.getByRole("button", { name: "Cancel" }).click();
  await tidy(page);

  // ── 5. The grid's row menu ──────────────────────────────────────────────────────────────────
  await nameCell("Cure").click({ button: "right" });
  const item = page.locator('[role="menu"].context-menu [role="menuitem"]', { hasText: /^Save as task template…$/ });
  expect((await item.count()) === 1, "the row menu offers Save as task template…");
  await shot("row-menu");
  await item.click();
  expect((await save.count()) === 1, "and it opens the same dialog");
  await page.getByRole("button", { name: "Cancel" }).click();

  expect(errors.length === 0, `no console errors (${errors.join(" / ")})`);
};
