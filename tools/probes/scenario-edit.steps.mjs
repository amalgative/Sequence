/**
 * PROBE — Editing a scenario's tasks directly (0.6.5): fork, open the scenario for editing, change
 * its tasks through the real grid, confirm the live schedule did not move, compare, return, adopt,
 * and one Undo.
 *
 *   PORT=1498 npx vite --port 1498 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/scenario-edit.steps.mjs --port 1498 --shots /tmp/scenario-edit
 *   lsof -ti:1498 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example:
 *   1. Scenarios panel ▸ fork "Recovery". Schedule ▸ Scenarios ▸ "Return to the live schedule" is
 *      GREYED (nothing is open); "Edit a scenario…" opens the panel, whose Edit button opens it.
 *   2. The banner above the grid and the status bar both say Editing scenario "Recovery".
 *   3. Through the grid editor: Strip formwork's Duration 2d → 6d, and Cure's Predecessors cleared
 *      (a link removed). Insert ▸ Column… adds "Pour crew" right of Duration, and Strip formwork's
 *      is typed "Crew A". A row is added and one deleted. The finish on screen moves.
 *   4. The LIVE schedule did not change: its rows are byte-for-byte what they were, its finish too,
 *      and it has no "Pour crew" column.
 *   5. Ctrl+Z inside undoes the last scenario edit only; Ctrl+Y puts it back.
 *   6. The banner's "Compare with live…" opens the Compare view: the current (live) finish and the
 *      scenario's, the scenario's changes listed.
 *   7. Return to the live schedule (the banner's button): the banner goes, the live rows are back,
 *      the notice says the scenario keeps its edits. The menu item greys again.
 *   8. Compare ▸ Show on the Gantt: Strip formwork's ghost bar is the scenario's 6 days, longer than
 *      the live 2-day bar. Adopt — the confirmation says 'Adds 1 column: "Pour crew".' → the live
 *      finish is the scenario's, and "Pour crew" is in the live grid right of Duration holding
 *      "Crew A". ONE Undo → the live finish and columns are back to what they were.
 *
 * LOOK AT THE SHOTS: the banner must be unmistakable, the status bar must name the scenario, and
 * nothing on screen may cite a document.
 */
import { openWorkedExample, collectErrors, menu } from "./sweep-lib.mjs";

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    await d.dismiss();
  });
  await openWorkedExample(page);
  const frames = (n = 3) =>
    page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const st = () => page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    const live = s.scenarioEdit ? { ...s.sheet, ...s.scenarioEdit.live } : s.sheet;
    return {
      editing: s.scenarioEdit?.scenarioId ?? null,
      finish: s.derived?.projectFinish ?? null,
      onScreenRows: s.sheet.rows.length,
      liveRows: JSON.stringify(live.rows),
      // ⚠ Ids by row, not a search of the JSON: a deleted row's id lives on in its successors' links.
      liveIds: live.rows.map((r) => String(r.id)),
      liveCount: live.rows.length,
      liveCols: live.columns.map((c) => c.name),
      crewOfStrip: (() => {
        const crew = live.columns.find((c) => c.name === "Pour crew");
        const strip = live.rows.find((r) => r.cells[live.columns[0].id] === "Strip formwork");
        return crew && strip ? strip.cells[crew.id] ?? null : null;
      })(),
      scenarios: s.sheet.scenarios.map((x) => ({ id: x.id, name: x.name, rows: x.rows.length })),
      past: s.past.length,
    };
  });
  const idOf = (name) => page.evaluate((n) => {
    const s = globalThis.__sqStore.getState();
    return String(s.sheet.rows.find((r) => r.cells[s.sheet.columns[0].id] === n)?.id ?? "");
  }, name);

  /** The grid cell in column `header` on the row whose name cell reads `name` (elapsed-lag-cell's). */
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
  const typeInto = async (name, header, value) => {
    const cell = await cellLocator(name, header);
    await cell.dblclick();
    await page.keyboard.press("Control+A");
    if (value === "") await page.keyboard.press("Delete");
    else await page.keyboard.type(value, { delay: 25 });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(350);
  };
  /** A menu leaf's greyed state, without clicking it (menu-noop-greying's reading). */
  const menuRow = async (...labels) => {
    await page.mouse.move(800, 980);
    const titles = await page.locator("[data-menu-title]").allInnerTexts();
    await page.locator(`[data-menu-title="${titles.indexOf(labels[0])}"]`).click();
    let scope = page.locator(`[role="menu"][aria-label="${labels[0]}"]`);
    let leaf;
    for (let i = 1; i < labels.length; i++) {
      const r = scope.getByRole("menuitem").filter({ hasText: new RegExp(`^${esc(labels[i])}`) }).first();
      if (i < labels.length - 1) {
        await r.hover();
        scope = page.locator(`[role="menu"][aria-label="${labels[i]}"]`);
        await scope.waitFor({ state: "visible", timeout: 2000 });
      } else leaf = r;
    }
    const greyed = (await leaf.getAttribute("aria-disabled")) === "true";
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    return greyed;
  };

  // ── 1. Fork, then open it for editing from the menu ──────────────────────────────────────────
  await page.locator('[data-panel="scenarios"]').first().click();
  await page.getByPlaceholder("Recovery — 6 week pull…").fill("Recovery");
  await page.getByRole("button", { name: "Fork this schedule" }).click();
  const before = await st();
  const scn = before.scenarios.find((s) => s.name === "Recovery");
  expect(!!scn, `the scenario was forked (${JSON.stringify(before.scenarios)})`);
  expect(await menuRow("Schedule", "Scenarios", "Return to the live schedule"), "Return to the live schedule is greyed while live is on screen");
  await menu(page, "Schedule", "Scenarios", "Edit a scenario…");
  await page.waitForTimeout(300);
  const editBtn = page.locator(`[data-scenario-edit="${scn.id}"]`);
  expect((await editBtn.count()) === 1, "Edit a scenario… opened the panel with an Edit button for Recovery");
  await editBtn.click();
  await frames(4);

  // ── 2. Unmistakable ──────────────────────────────────────────────────────────────────────────
  const banner = page.locator("[data-scenario-edit-banner]");
  expect((await banner.count()) === 1 && /Editing scenario “Recovery”/.test(await banner.innerText()), "the banner names the scenario");
  const status = page.locator("[data-scenario-editing]");
  expect((await status.count()) === 1 && /Editing scenario “Recovery”/.test(await status.innerText()), "the status bar names the scenario");
  expect(!(await menuRow("Schedule", "Scenarios", "Return to the live schedule")), "Return to the live schedule is live while editing");
  expect((await st()).editing === scn.id, "the store says Recovery is open");
  await shot("editing-opened");

  // ── 3. Edit through the grid ─────────────────────────────────────────────────────────────────
  await typeInto("Strip formwork", "Duration", "6d");
  const stripDur = (await (await cellLocator("Strip formwork", "Duration")).textContent()).trim();
  expect(/^6/.test(stripDur), `Strip formwork's Duration reads 6d on screen (read "${stripDur}")`);
  await typeInto("Cure", "Predecessors", "");
  const curePred = (await (await cellLocator("Cure", "Predecessors")).textContent()).trim();
  expect(curePred === "", `Cure's link was removed (Predecessors reads "${curePred}")`);
  // A column made inside the scenario — Insert ▸ Column…, right of the selected Duration — and filled.
  await (await cellLocator("Strip formwork", "Duration")).click();
  await menu(page, "Insert", "Column…");
  await page.waitForSelector('[role=dialog] [aria-label="New column name"]', { timeout: 3000 });
  await page.getByLabel("New column name").fill("Pour crew");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForTimeout(300);
  await typeInto("Strip formwork", "Pour crew", "Crew A");
  const crewCell = (await (await cellLocator("Strip formwork", "Pour crew")).textContent()).trim();
  expect(crewCell === "Crew A", `the scenario's new column holds the value typed (read "${crewCell}")`);
  const added = await page.evaluate(() => {
    const s = globalThis.__sqStore.getState();
    const id = s.addRow(s.sheet.rows[s.sheet.rows.length - 1].id, "below");
    s.setCell(id, s.sheet.columns[0].id, "Snag list");
    return String(id);
  });
  const blindingId = await idOf("Blinding");
  await page.evaluate((id) => globalThis.__sqStore.getState().deleteRows([id]), blindingId);
  await frames(4);
  const during = await st();
  expect(during.finish !== before.finish, `the finish on screen moved (${before.finish} → ${during.finish})`);
  await shot("editing-changed");

  // ── 4. The live schedule did not change ──────────────────────────────────────────────────────
  expect(during.liveRows === before.liveRows, "the live schedule's rows are exactly what they were");
  expect(!during.liveIds.includes(added), "the added row is not in the live schedule");
  expect(during.liveIds.includes(blindingId), "Blinding is still in the live schedule");
  expect(!during.liveCols.includes("Pour crew"), "the scenario's new column is not in the live schedule");
  expect(during.scenarios.find((s) => s.id === scn.id).rows === before.liveCount, `the scenario holds its own rows (${during.scenarios.find((s) => s.id === scn.id).rows})`);

  // ── 5. Undo inside the scenario ──────────────────────────────────────────────────────────────
  // Through the keyboard, with a grid cell selected (not editing) — the chords a person uses.
  await (await cellLocator("Cure", "Duration")).click();
  await page.keyboard.press("Control+z");
  await frames(3);
  const undone = await page.evaluate((id) => globalThis.__sqStore.getState().sheet.rows.some((r) => String(r.id) === id), blindingId);
  expect(undone, "Ctrl+Z inside brought Blinding back into the scenario");
  expect((await st()).liveRows === before.liveRows, "…and touched nothing live");
  await page.keyboard.press("Control+y");
  await frames(3);
  const redone = await page.evaluate((id) => !globalThis.__sqStore.getState().sheet.rows.some((r) => String(r.id) === id), blindingId);
  expect(redone, "Redo inside deleted Blinding from the scenario again");
  const finishInScenario = (await st()).finish;

  // ── 6. Compare with live, from the banner ────────────────────────────────────────────────────
  await banner.getByRole("button", { name: "Compare with live…" }).click();
  const view = page.locator("[data-scenario-compare]");
  await view.waitFor({ state: "visible", timeout: 3000 });
  const summary = (await view.locator("[data-compare-summary]").innerText()).replace(/\s+/g, " ");
  expect(summary.includes(before.finish) && summary.includes(finishInScenario), `the comparison shows the live finish and the scenario's (${summary.slice(0, 240)})`);
  const stripId = await idOf("Strip formwork");
  expect((await view.locator(`[data-task-row="${stripId}"]`).count()) === 1, "Strip formwork is listed as changed");
  expect(!/§|spec\.md|ROADMAP/.test(await view.innerText()), "plain words, no document reference");
  await shot("compare-while-editing");
  await view.getByRole("button", { name: "Close" }).click();

  // ── 7. Return ────────────────────────────────────────────────────────────────────────────────
  await banner.getByRole("button", { name: "Return to the live schedule" }).click();
  await frames(4);
  const back = await st();
  expect(back.editing === null, "no scenario is open");
  expect((await banner.count()) === 0 && (await status.count()) === 0, "the banner and the status line are gone");
  expect(back.liveRows === before.liveRows && back.finish === before.finish, `the live schedule is back, unchanged (finish ${back.finish})`);
  const notice = await page.locator("body").innerText();
  expect(/keeps your edits/.test(notice), "the notice says the scenario keeps its edits");
  expect(await menuRow("Schedule", "Scenarios", "Return to the live schedule"), "Return greys again");
  await shot("returned");

  // ── 8. Ghost bars, Adopt, one Undo ───────────────────────────────────────────────────────────
  await page.getByRole("button", { name: "Compare scenarios…" }).click();
  await view.waitFor({ state: "visible", timeout: 3000 });
  await view.getByRole("button", { name: "Show on the Gantt" }).click();
  await view.waitFor({ state: "detached", timeout: 3000 });
  await frames(6);
  const bars = await page.evaluate((id) => {
    const g = globalThis.__sqGantt;
    return { live: g.boxes.current.get(id)?.width ?? null, ghost: g.baselineBars.current.get(id)?.width ?? null };
  }, stripId);
  expect(bars.ghost !== null && bars.live !== null && bars.ghost > bars.live, `the ghost is the scenario's longer Strip formwork (${JSON.stringify(bars)})`);
  await shot("ghost-bars");
  await page.locator("[data-scenario-overlay]").getByRole("button", { name: "Compare…" }).click();
  await view.waitFor({ state: "visible", timeout: 3000 });
  await view.getByRole("button", { name: "Adopt this scenario…" }).first().click();
  const confirm = view.locator("[data-adopt-confirm]");
  await confirm.waitFor({ state: "visible", timeout: 3000 });
  const confirmText = (await confirm.innerText()).replace(/\s+/g, " ");
  expect(/Adds 1 column: "Pour crew"\./.test(confirmText), `the confirmation names the column Adopt adds (${confirmText.slice(0, 300)})`);
  await shot("adopt-confirm");
  await confirm.getByRole("button", { name: 'Adopt "Recovery"' }).click();
  await frames(6);
  const adopted = await st();
  expect(adopted.finish === finishInScenario, `adopting gives the live schedule the scenario's finish (${adopted.finish} vs ${finishInScenario})`);
  expect(
    adopted.liveIds.includes(added) && !adopted.liveIds.includes(blindingId),
    `the added row came across (${adopted.liveIds.includes(added)}) and the deleted one went (${!adopted.liveIds.includes(blindingId)})`,
  );
  expect(
    adopted.liveCols.indexOf("Pour crew") === adopted.liveCols.indexOf("Duration") + 1,
    `the scenario's column came across, right of Duration (${adopted.liveCols.slice(0, 6).join(", ")})`,
  );
  expect(adopted.crewOfStrip === "Crew A", `with its value (${adopted.crewOfStrip})`);
  expect(before.liveCols.every((n) => adopted.liveCols.includes(n)), "every live column is still there");
  await shot("adopted");
  await view.getByRole("button", { name: "Close" }).click();
  await frames(4);
  const liveCrew = (await (await cellLocator("Strip formwork", "Pour crew")).textContent()).trim();
  expect(liveCrew === "Crew A", `the live grid shows the adopted column and its value (read "${liveCrew}")`);
  await shot("adopted-grid");
  await page.evaluate(() => globalThis.__sqStore.getState().undo());
  await frames(6);
  const undoneAdopt = await st();
  expect(undoneAdopt.finish === before.finish && undoneAdopt.liveRows === before.liveRows, `ONE Undo puts the live schedule back (${undoneAdopt.finish})`);
  expect(JSON.stringify(undoneAdopt.liveCols) === JSON.stringify(before.liveCols), "…and its columns, the adopted one gone");
  await page.locator("[data-scenario-overlay]").getByRole("button", { name: "Stop showing the scenario on the Gantt" }).click().catch(() => {});
  await shot("after-undo");

  expect(dialogs.length === 0, `no browser dialog (${dialogs.join(" | ")})`);
  expect(errors.length === 0, `no console errors (${errors.join(" | ")})`);
};
