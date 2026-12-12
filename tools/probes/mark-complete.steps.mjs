/**
 * PROBE — Mark complete, from the Schedule menu and from the grid's right-click menu.
 *
 *   PORT=1481 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/mark-complete.steps.mjs --port 1481
 *
 * Found by the 0.6.4 drive sweep: % Complete is engine-owned (the grid will not take a typed value)
 * and the Gantt's progress handle cannot be grabbed at 0%, so the only way to finish a task was the
 * HIDDEN Actual finish column. This drives the new way in the real page, on the worked example
 * (which has no data date, so the actuals are stated as of today — and Excavate's planned finish,
 * Fri 9 Jan 2026, has passed, so that is the finish recorded):
 *   1. select Excavate, Schedule ▸ Mark complete → the grid's Actual start / Actual finish cells read
 *      the dates, its Total float cell is BLANK while Blinding's (the control) is still a number, and
 *      the result sentence says what happened;
 *   2. Ctrl+Z → the actuals are gone and the float is back, in ONE press;
 *   3. right-click Excavate ▸ Mark complete → the same, and Ctrl+Z again restores.
 *
 * ⚠ The two Actual columns are hidden by default, so they are shown first (through the app's own
 * store, as the Views panel would). That is its own undo step, BEFORE the one under test.
 */
import { openWorkedExample, resultText, tidy, collectErrors, menu } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  const dialogs = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await openWorkedExample(page);

  // Show Actual start / Actual finish so the grid can be read for them.
  await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    for (const system of ["actualStart", "actualFinish"]) {
      const c = st.sheet.columns.find((x) => x.system === system);
      globalThis.__sqStore.getState().setColumnHidden(c.id, false);
    }
  });
  await page.waitForTimeout(300);

  /** The grid's text in column `header` on the row whose first data cell reads `name`. */
  const gridCell = (name, header) =>
    page.evaluate(({ name, header }) => {
      const heads = [...document.querySelectorAll('[role="columnheader"]')];
      const h = heads.find((x) => x.textContent.trim().startsWith(header));
      if (!h) return { error: `no ${header} column` };
      const col = h.getAttribute("aria-colindex");
      const row = [...document.querySelectorAll('[role="row"]')].find((r) =>
        [...r.querySelectorAll('[role="gridcell"]')].some((c) => c.textContent.trim() === name),
      );
      if (!row) return { error: `no row ${name}` };
      const cell = row.querySelector(`[role="gridcell"][aria-colindex="${col}"]`);
      return { text: cell ? cell.textContent.trim() : null };
    }, { name, header });
  const read = async () => ({
    as: (await gridCell("Excavate", "Actual start")).text,
    af: (await gridCell("Excavate", "Actual finish")).text,
    tf: (await gridCell("Excavate", "Total float")).text,
    control: (await gridCell("Blinding", "Total float")).text,
  });
  const excavateCell = page
    .locator('[role="row"]')
    .filter({ has: page.locator('[role="gridcell"]', { hasText: /^Excavate$/ }) })
    .locator('[role="gridcell"]', { hasText: /^Excavate$/ })
    .first();

  const before = await read();
  console.log("before:", JSON.stringify(before));
  expect(before.as === "" && before.af === "", `before: Excavate has no actuals (${JSON.stringify(before)})`);
  expect(before.tf === "0", `before: Excavate's Total float reads 0 (${JSON.stringify(before.tf)})`);

  const undoOnce = async () => {
    await excavateCell.click();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
  };

  // 1. Schedule ▸ Mark complete, on the selected row.
  await excavateCell.click();
  await menu(page, "Schedule", "Mark complete");
  await page.waitForTimeout(500);
  const viaMenu = await read();
  const sentence = await resultText(page);
  console.log("after Schedule ▸ Mark complete:", JSON.stringify(viaMenu));
  console.log("result:", JSON.stringify(sentence));
  expect(viaMenu.as !== "" && viaMenu.af !== "", `menu: the grid shows Excavate's actuals (${JSON.stringify(viaMenu)})`);
  expect(viaMenu.tf === "", `menu: Excavate's Total float is blank (${JSON.stringify(viaMenu.tf)})`);
  expect(/^-?\d/.test(viaMenu.control ?? ""), `menu control: Blinding's Total float is a number (${JSON.stringify(viaMenu.control)})`);
  expect(/Marked 1 task complete/.test(sentence ?? ""), `menu: the result says what happened (${JSON.stringify(sentence)})`);
  expect(!/§|spec\.md|ROADMAP|\{|\}/.test(sentence ?? ""), "the sentence is plain English, not JSON or a doc reference");
  await shot("mark-complete-menu");
  await tidy(page);

  // 2. One Ctrl+Z restores.
  await undoOnce();
  const undone = await read();
  console.log("after Ctrl+Z:", JSON.stringify(undone));
  expect(undone.as === "" && undone.af === "" && undone.tf === "0", `Ctrl+Z: one press restores Excavate (${JSON.stringify(undone)})`);
  await shot("mark-complete-undone");

  // 3. Right-click ▸ Mark complete.
  await excavateCell.click({ button: "right" });
  const item = page.locator('[role="menu"].context-menu [role="menuitem"]', { hasText: /^Mark complete$/ });
  expect((await item.count()) === 1, "the row menu offers Mark complete");
  await shot("row-menu");
  await item.click();
  await page.waitForTimeout(500);
  const viaRowMenu = await read();
  console.log("after right-click ▸ Mark complete:", JSON.stringify(viaRowMenu));
  expect(viaRowMenu.as === viaMenu.as && viaRowMenu.af === viaMenu.af, `row menu: the same actuals (${JSON.stringify(viaRowMenu)})`);
  expect(viaRowMenu.tf === "", `row menu: Excavate's Total float is blank (${JSON.stringify(viaRowMenu.tf)})`);
  expect(/^-?\d/.test(viaRowMenu.control ?? ""), "row menu control: Blinding's Total float is a number");
  await shot("mark-complete-row-menu");

  await undoOnce();
  const undone2 = await read();
  console.log("after Ctrl+Z:", JSON.stringify(undone2));
  expect(undone2.as === "" && undone2.af === "" && undone2.tf === "0", `Ctrl+Z again restores (${JSON.stringify(undone2)})`);

  expect(dialogs.length === 0, `no alert interrupted a successful mark${dialogs.length ? `: ${dialogs.join(" / ")}` : ""}`);
  expect(errors.length === 0, `no console errors${errors.length ? `: ${errors.join(" / ")}` : ""}`);
};
