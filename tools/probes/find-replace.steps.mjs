/**
 * PROBE — Find and replace, in the real page, on the worked example.
 *
 *   PORT=1483 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/find-replace.steps.mjs --port 1483
 *
 * The worked example has "formwork" in two task names — Rebar and formwork, Strip formwork. This
 * drives the whole round trip a person makes:
 *   1. Ctrl+H from the grid opens the dialog and puts the caret in Find (typing lands THERE, not in
 *      the selected cell);
 *   2. "formwork" counts "2 matches in 2 rows" live, and the grid tints both cells;
 *   3. Find next selects the first match and marks it current;
 *   4. Look in ▸ Chosen columns ▸ Task name keeps the count; Replace all with "shuttering" says
 *      "Replaced 2 in 2 rows." and the grid shows both new names;
 *   5. ONE Ctrl+Z restores both names;
 *   6. Edit ▸ Find and replace… opens the same dialog, labelled with its chord; a bad regular
 *      expression is said in words, not thrown.
 */
import { openWorkedExample, collectErrors, menu } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const errors = collectErrors(page);
  await openWorkedExample(page);

  const dialog = page.locator("[data-find-replace]");
  const count = page.locator("[data-find-count]");
  const names = () =>
    page.evaluate(() => [...document.querySelectorAll('[role="gridcell"][aria-colindex="2"]')].map((c) => c.textContent.trim()));
  const tinted = (kind) => page.locator(`[role="gridcell"][data-find-match${kind ? `="${kind}"` : ""}]`);

  // 1. Ctrl+H from a grid cell.
  const excavate = page.locator('[role="gridcell"]', { hasText: /^Excavate$/ }).first();
  await excavate.click();
  await page.keyboard.press("Control+h");
  await dialog.waitFor({ state: "visible", timeout: 3000 });
  expect((await dialog.count()) === 1, "Ctrl+H opens the Find and replace dialog");
  await page.keyboard.type("formwork");
  const findValue = await dialog.getByLabel("Find", { exact: true }).inputValue();
  expect(findValue === "formwork", `typing after Ctrl+H lands in Find (${JSON.stringify(findValue)})`);
  expect((await names()).includes("Excavate"), "…and not in the selected cell");

  // 2. The live count and the tint.
  await page.waitForTimeout(200);
  const live = (await count.innerText()).trim();
  console.log("count:", JSON.stringify(live));
  expect(live === "2 matches in 2 rows", `the live count reads "2 matches in 2 rows" (${JSON.stringify(live)})`);
  expect((await tinted().count()) === 2, `the grid tints both matching cells (${await tinted().count()})`);

  // 3. Find next.
  await dialog.getByRole("button", { name: "Find next" }).click();
  await page.waitForTimeout(250);
  const selected = await page.evaluate(() => document.querySelector('[role="gridcell"][aria-selected="true"]')?.textContent.trim() ?? null);
  console.log("selected after Find next:", JSON.stringify(selected));
  expect(selected === "Rebar and formwork", `Find next selects the first match (${JSON.stringify(selected)})`);
  expect((await tinted("current").count()) === 1, "…and marks it as the current match");
  const note1 = (await page.locator("[data-find-note]").innerText().catch(() => "")).trim();
  expect(/^Match 1 of 2\./.test(note1), `the dialog says which match this is (${JSON.stringify(note1)})`);
  await dialog.getByRole("button", { name: "Find next" }).click();
  await page.waitForTimeout(250);
  const selected2 = await page.evaluate(() => document.querySelector('[role="gridcell"][aria-selected="true"]')?.textContent.trim() ?? null);
  expect(selected2 === "Strip formwork", `a second Find next moves on (${JSON.stringify(selected2)})`);
  await shot("find-replace-stepping");

  // 4. Chosen columns ▸ Task name, then Replace all.
  await dialog.getByLabel("Chosen columns").check();
  await dialog.locator("[data-find-columns] label", { hasText: /^Task name/ }).locator("input").check();
  await page.waitForTimeout(150);
  const scoped = (await count.innerText()).trim();
  expect(scoped === "2 matches in 2 rows", `in Task name only, still 2 matches in 2 rows (${JSON.stringify(scoped)})`);
  await dialog.getByLabel("Replace with").fill("shuttering");
  await shot("find-replace-dialog");
  await dialog.getByRole("button", { name: "Replace all" }).click();
  await page.waitForTimeout(400);
  const result = (await page.locator("[data-find-note]").innerText()).trim();
  console.log("result:", JSON.stringify(result));
  expect(/^Replaced 2 in 2 rows\./.test(result), `Replace all says what it did (${JSON.stringify(result)})`);
  expect(!/§|spec\.md|ROADMAP|\{|\}/.test(result), "the sentence is plain English");
  const after = await names();
  expect(after.includes("Rebar and shuttering") && after.includes("Strip shuttering"), `the grid shows both new names (${after.join(" | ")})`);
  expect((await count.innerText()).trim() === "No matches", "the live count follows the edit");
  await shot("find-replace-replaced");

  // 5. One Ctrl+Z.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  expect((await dialog.count()) === 0, "Esc closes the dialog");
  expect((await tinted().count()) === 0, "…and the tint goes with it");
  await page.locator('[role="gridcell"]', { hasText: /^Excavate$/ }).first().click();
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(400);
  const undone = await names();
  console.log("after one Ctrl+Z:", undone.join(" | "));
  expect(undone.includes("Rebar and formwork") && undone.includes("Strip formwork"), "ONE Ctrl+Z restores both names");

  // 6. The menu door, its chord label, and a bad pattern.
  await page.mouse.move(800, 980);
  const titles = await page.locator("[data-menu-title]").allInnerTexts();
  await page.locator(`[data-menu-title="${titles.indexOf("Edit")}"]`).click();
  const row = page.locator('[role="menu"][aria-label="Edit"] [role="menuitem"]', { hasText: /^Find and replace…/ });
  const rowText = (await row.innerText()).replace(/\s+/g, " ");
  console.log("menu row:", JSON.stringify(rowText));
  expect(/Ctrl\+H/.test(rowText), `the Edit menu prints the chord (${JSON.stringify(rowText)})`);
  await page.keyboard.press("Escape");
  await menu(page, "Edit", "Find and replace…");
  await dialog.waitFor({ state: "visible", timeout: 3000 });
  await dialog.getByLabel("Regular expression").check();
  await dialog.getByLabel("Find", { exact: true }).fill("(form");
  await page.waitForTimeout(150);
  const bad = (await count.innerText()).trim();
  console.log("bad pattern:", JSON.stringify(bad));
  expect(/^That regular expression is not valid: /.test(bad), `a bad pattern is said in words (${JSON.stringify(bad)})`);
  expect(await dialog.getByRole("button", { name: "Replace all" }).isDisabled(), "…and Replace all is greyed while it stands");
  await shot("find-replace-bad-regex");
  await page.keyboard.press("Escape");

  expect(errors.length === 0, `no console errors (${errors.join(" | ")})`);
};
