/**
 * PROBE — adding, hiding and showing columns from the grid (decided 2026-10-03: buttons and a right
 * click to add more columns).
 *
 *   PORT=1491 npm run dev &      # any free port (from a worktree: see sweep-lib.mjs's header)
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/column-header-menu.steps.mjs --port 1491
 *
 * What a unit test cannot say, and this does, in the real page, on the Worked example:
 *   1. right-click a column header → the menu offers Insert column left… / right…, Hide column and
 *      Show hidden columns… (with a count), and on the NAME column Insert left and Hide are greyed
 *      with their reasons on hover;
 *   2. Insert column right… opens the add-a-column dialog, which SAYS where the column goes, and
 *      Add puts it immediately right of the header that was right-clicked — on screen;
 *   3. Hide column → the header is gone; Show hidden columns… lists it under "Your columns",
 *      apart from the schedule fields, and Show brings it back in the same place;
 *   4. the "+" after the last header opens the same dialog and inserts at the END;
 *   5. the toolbar's Insert column button opens the same dialog (and does not dispatch a bare
 *      `column.insert`, which would show a validation dump).
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  await openWorkedExample(page);
  await page.waitForSelector(".grid-root [role=columnheader]", { timeout: 15000 });

  /** The visible header names, left to right (the gutter's "Row number" excluded). */
  const headers = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".grid-root [role=columnheader]")]
        .filter((h) => h.getAttribute("aria-label") !== "Row number")
        .map((h) => h.innerText.replace(/[▲▼]/g, "").trim()),
    );
  const header = (name) =>
    page.locator(".grid-root [role=columnheader]").filter({ hasText: new RegExp(`^${name}$`) }).first();
  const menuItem = (text) => page.locator(".context-menu [role=menuitem]").filter({ hasText: text }).first();
  const menuTexts = () => page.evaluate(() => [...document.querySelectorAll(".context-menu [role=menuitem]")].map((m) => m.textContent.trim()));
  const undoDepth = () => page.evaluate(() => globalThis.__sqStore.getState().past.length);
  /**
   * How far a column's HEADER sits from its first CELL, in px — 0 when the heading is over its data.
   * ⚠ Added after the first run showed every heading ~80px off its column: Playwright brought a
   * header at the pane's edge into view by scrolling the header strip alone.
   */
  const headerDrift = (name) =>
    page.evaluate((n) => {
      const st = globalThis.__sqStore.getState();
      const col = st.sheet.columns.find((c) => c.name === n);
      const h = [...document.querySelectorAll(".grid-root [role=columnheader]")].find((e) => e.innerText.replace(/[▲▼]/g, "").trim() === n);
      const cell = col && document.querySelector(`[role=gridcell][id$="-${col.id}"]`);
      return h && cell ? Math.round(h.getBoundingClientRect().left - cell.getBoundingClientRect().left) : null;
    }, name);
  /**
   * Right-click a header the way a person does: scroll the GRID until the column is in view, then
   * click. ⚠ Without the scroll Playwright brings a header at the pane's edge into view by scrolling
   * the header strip itself, which (now that the body follows the header) scrolls the body, and the
   * menu closes on scroll as it should.
   */
  const rightClick = async (name) => {
    await page.evaluate((n) => {
      const col = globalThis.__sqStore.getState().sheet.columns.find((c) => c.name === n);
      document.querySelector(`[role=gridcell][id$="-${col.id}"]`)?.scrollIntoView({ inline: "center", block: "nearest" });
    }, name);
    await page.waitForTimeout(150);
    await header(name).click({ button: "right" });
  };
  const bodyScroller = () =>
    page.evaluateHandle(() => {
      const root = document.querySelector(".grid-root");
      return [...root.querySelectorAll("div")].find((d) => getComputedStyle(d).overflow === "auto");
    });

  // ── 1. The menu on an ordinary header, and on the name column ─────────────────────────────
  await rightClick("Duration");
  await page.waitForSelector(".context-menu", { timeout: 3000 });
  const items = await menuTexts();
  console.log(`[menu] ${items.slice(0, 6).join(" | ")}`);
  expect(items[0] === "Insert column left…" && items[1] === "Insert column right…", `insert pair at the top — ${items.slice(0, 2)}`);
  expect(items[2] === "Hide column", `Hide column third — ${items[2]}`);
  expect(/^Show hidden columns… \(\d+\)$/.test(items[3] ?? ""), `Show hidden columns… with a count — ${items[3]}`);
  await shot("header-menu-duration");
  await page.keyboard.press("Escape");

  await rightClick("Task name");
  await page.waitForSelector(".context-menu", { timeout: 3000 });
  const nameLeft = await menuItem("Insert column left…").evaluate((e) => ({ dis: e.getAttribute("aria-disabled"), title: e.title }));
  const nameHide = await menuItem("Hide column").evaluate((e) => ({ dis: e.getAttribute("aria-disabled"), title: e.title }));
  const nameRight = await menuItem("Insert column right…").evaluate((e) => e.getAttribute("aria-disabled"));
  expect(nameLeft.dis === "true" && /each row's name/.test(nameLeft.title), `name column: Insert left greyed with a reason — ${JSON.stringify(nameLeft)}`);
  expect(nameHide.dis === "true" && /cannot be hidden/.test(nameHide.title), `name column: Hide greyed with a reason — ${JSON.stringify(nameHide)}`);
  expect(nameRight === null, "name column: Insert right stays live");
  await menuItem("Hide column").hover();
  await shot("header-menu-name-column-greyed");
  await page.keyboard.press("Escape");

  // ── 2. Insert column right… of Start ─────────────────────────────────────────────────────
  const depth0 = await undoDepth();
  await rightClick("Start");
  await menuItem("Insert column right…").dispatchEvent("pointerdown");
  await page.waitForSelector('[role=dialog] [aria-label="New column name"]', { timeout: 3000 });
  const placement = await page.locator("[data-placement]").innerText();
  expect(placement === "Goes to the right of “Start”.", `the dialog says where — "${placement}"`);
  const typeChooser = await page.getByLabel("New column type").count();
  expect(typeChooser === 1, "it is the add-a-column dialog, type chooser and all");
  await page.getByLabel("New column name").fill("Inspector");
  await shot("insert-right-dialog");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForTimeout(300);
  let h = await headers();
  expect(h.indexOf("Inspector") === h.indexOf("Start") + 1, `Inspector is right of Start on screen — ${h.join(", ")}`);
  expect((await undoDepth()) === depth0 + 1, "the insert is one undo step");

  // Insert column left… of Finish, for the other half.
  await rightClick("Finish");
  await menuItem("Insert column left…").dispatchEvent("pointerdown");
  await page.waitForSelector('[role=dialog] [aria-label="New column name"]', { timeout: 3000 });
  await page.getByLabel("New column name").fill("Trade");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForTimeout(300);
  h = await headers();
  expect(h.indexOf("Trade") === h.indexOf("Finish") - 1, `Trade is left of Finish on screen — ${h.join(", ")}`);
  // Finish now sits at the pane's right edge, so right-clicking it scrolled the header into view.
  const drift = await headerDrift("Finish");
  expect(drift === 0, `the headings are still over their own columns (Finish drift ${drift}px)`);

  // ── 3. Hide, then show it back ───────────────────────────────────────────────────────────
  await rightClick("Inspector");
  await menuItem("Hide column").dispatchEvent("pointerdown");
  await page.waitForTimeout(200);
  h = await headers();
  expect(!h.includes("Inspector"), `Inspector is hidden — ${h.join(", ")}`);

  await rightClick("Duration");
  await menuItem("Show hidden columns…").dispatchEvent("pointerdown");
  await page.waitForSelector('[role=dialog] section[aria-label="Your columns"]', { timeout: 3000 });
  const yours = await page.locator('section[aria-label="Your columns"]').innerText();
  const schedule = await page.locator('section[aria-label="Schedule fields"]').innerText();
  expect(/Inspector — after Start/.test(yours), `Inspector listed under Your columns, after Start — ${yours.replace(/\n/g, " / ")}`);
  expect(!/Inspector/.test(schedule) && /Constraint/.test(schedule), "the schedule fields are a separate group");
  await shot("show-hidden-columns-dialog");
  await page.getByRole("button", { name: "Show Inspector" }).click();
  await page.waitForTimeout(200);
  await page.getByRole("button", { name: "Done" }).click();
  h = await headers();
  expect(h.indexOf("Inspector") === h.indexOf("Start") + 1, `Inspector is back, right of Start — ${h.join(", ")}`);
  const drift2 = await headerDrift("Inspector");
  expect(drift2 === 0, `Inspector's heading is over its column (drift ${drift2}px)`);

  // ── 4. The "+" after the last header ─────────────────────────────────────────────────────
  const plus = page.locator("[data-add-column-end]");
  expect((await plus.count()) === 1, "there is a + after the last header");
  // ⚠ FOCUSED from the far left: focusing it makes the browser scroll the header strip to reveal
  // it, and the body has to follow or every heading sits over the wrong column. (It was a Tab stop
  // until 2026-10-06; it is a pointer shortcut now — Insert ▸ Column… is the keyboard's door — but
  // anything that focuses it, a click included, still scrolls the strip.)
  const scroller = await bodyScroller();
  await scroller.evaluate((s) => (s.scrollLeft = 0));
  await page.waitForTimeout(150);
  await plus.focus();
  await page.waitForTimeout(250);
  const focusDrift = await headerDrift("Budget");
  expect(focusDrift === 0, `focusing the + keeps the headings over their columns (Budget drift ${focusDrift}px)`);
  await scroller.evaluate((s) => (s.scrollLeft = s.scrollWidth));
  await page.waitForTimeout(200);
  const drift3 = await headerDrift("Budget");
  expect(drift3 === 0, `scrolled to the far right, the headings still match (Budget drift ${drift3}px)`);
  const plusInPane = await plus.evaluate((b) => {
    const r = b.getBoundingClientRect();
    const pane = b.closest(".grid-root").getBoundingClientRect();
    return r.left >= pane.left && r.right <= pane.right;
  });
  expect(plusInPane, "scrolled to the far right, the + is inside the pane");
  await shot("plus-after-last-header");
  await plus.click();
  await page.waitForSelector('[role=dialog] [aria-label="New column name"]', { timeout: 3000 });
  const endPlacement = await page.locator("[data-placement]").innerText();
  expect(endPlacement === "Goes after the last column.", `the + goes at the end — "${endPlacement}"`);
  await page.getByLabel("New column name").fill("Remarks");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForTimeout(300);
  h = await headers();
  expect(h.at(-1) === "Remarks", `Remarks is the last header — ${h.slice(-3).join(", ")}`);
  const lastStored = await page.evaluate(() => globalThis.__sqStore.getState().sheet.columns.at(-1)?.name);
  expect(lastStored === "Remarks", `and the last column in the sheet — ${lastStored}`);

  // ── 5. The toolbar button ────────────────────────────────────────────────────────────────
  const tb = page.locator('[role=toolbar] button[data-action="column.insert"]');
  expect((await tb.count()) === 1, "the toolbar has an Insert column button");
  await tb.hover();
  await page.waitForTimeout(600);
  await shot("toolbar-insert-column");
  await tb.click();
  const opened = await page.waitForSelector('[role=dialog] [aria-label="New column name"]', { timeout: 3000 }).catch(() => null);
  expect(opened !== null, "the toolbar button opens the add-a-column dialog");
  const dump = await page.evaluate(() => document.body.innerText.includes("Invalid params for column.insert"));
  expect(!dump, "no validation dump — the toolbar did not dispatch column.insert bare");
  await shot("toolbar-dialog");
  await page.getByRole("button", { name: "Cancel" }).click();

  // ── 6. Insert ▸ Column… from the menu bar — through `openMenuSurface`, the path the macOS system
  //       bar's echo now shares (driven headlessly in `nativeMenu.test.ts`) ───────────────────────
  await page.locator(".menubar").getByText("Insert", { exact: true }).click();
  await page.getByText("Column…", { exact: true }).click();
  const fromMenu = await page.waitForSelector('[role=dialog] [aria-label="New column name"]', { timeout: 3000 }).catch(() => null);
  expect(fromMenu !== null, "Insert ▸ Column… opens the add-a-column dialog");
  await page.getByRole("button", { name: "Cancel" }).click();
};
