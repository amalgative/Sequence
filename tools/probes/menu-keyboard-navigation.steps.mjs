/**
 * PROBE — keyboard navigation of the menu bar (ROADMAP row 3.5.1's missing half; owner, 2026-10-02).
 *
 *   PORT=1493 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/menu-keyboard-navigation.steps.mjs --port 1493
 *
 * What `menuNav.test.ts` cannot say, and this does, in the real page, on the Worked example:
 *   1. F10 from the grid focuses the FIRST TITLE (File) with no menu open, and the underlined
 *      letters appear;
 *   2. ←/→ move between titles and WRAP;
 *   3. ↓ on Edit opens it on its first ENABLED row — Undo and Redo are greyed on a fresh sheet
 *      (checked, so the skip is proved rather than assumed) — and walking the whole menu with ↓
 *      never lands on a greyed row and wraps back to the first;
 *   4. ← in an open menu opens the previous one (File); ↓ to Export, → opens the submenu on its
 *      first row, ← closes it back to Export;
 *   5. Enter on File ▸ Export ▸ CSV… DISPATCHES — a CSV download arrives — and focus goes back to
 *      the grid;
 *   6. the Esc chain: submenu → Export row → File title → back to the grid, one level each;
 *   7. Esc in a menu is the MENU's, not the dock's: with the row-detail panel in front, backing out of
 *      a menu leaves the panel open — and the CONTROL: the same Esc pressed in that panel, with no
 *      menu, closes it (so "left open" is not an Esc that never arrived);
 *   8. Alt+F opens File; a bare Alt focuses the bar and a second one leaves it; Alt+← (collapse a
 *      row) followed by releasing Alt does NOT focus the bar;
 *   9. Tab leaves the bar; a menu opened by a CLICK can be walked with ↓;
 *  10. ARIA: one menubar, ten titles with aria-haspopup, exactly ONE title in the tab order, open
 *      menus have role=menu and rows role=menuitem, greyed rows aria-disabled;
 *  11. the pointer still works as before: hover opens Export ▸, another row closes it, a click
 *      outside closes the menu.
 *
 * ⚠ Proved by breaking the source, 2026-10-02: with the shell's `Esc` rung 0 removed, (7) went RED
 *   ("backing out of a menu with Esc closed the dock panel in front"); with the keyboard's `run(item)`
 *   removed, (5) went RED; with a non-Alt keydown no longer disarming the bare-Alt tracker, (8) went
 *   RED on Alt+← and on Alt+F.
 *
 * ⚠ The pointer is parked over the status bar first: a stationary pointer under a menu that opens on
 *   top of it fires mouseenter, and a hover is a legitimate input that would move the active row.
 */
export default async ({ page, shot, expect }) => {
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await page.getByRole("button", { name: "Worked example" }).click();
  await page.waitForSelector('[data-surface="start-screen"]', { state: "detached", timeout: 15000 });

  const park = () => page.mouse.move(800, 995);
  const settle = () => page.waitForTimeout(120);
  /** What has focus, described by the attributes this feature sets. */
  const focused = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      const label = a?.querySelector?.("span")?.textContent ?? a?.textContent ?? "";
      return {
        title: a?.getAttribute("data-menu-title") ?? null,
        item: a?.getAttribute("data-menu-item") ?? null,
        text: label.trim(),
        disabled: a?.getAttribute("aria-disabled") ?? null,
        expanded: a?.getAttribute("aria-expanded") ?? null,
        inBar: !!a?.closest('[role="menubar"]'),
        grid: !!a?.closest(".grid-root"),
      };
    });
  const openMenus = () => page.locator('[role="menubar"] [role="menu"]').count();
  const press = async (key, n = 1) => {
    for (let i = 0; i < n; i++) await page.keyboard.press(key);
    await settle();
  };
  const toGrid = async () => {
    await page.locator(".grid-root").first().click({ position: { x: 200, y: 80 } });
    await park();
    await settle();
  };

  await toGrid();
  expect((await focused()).grid, "the grid has focus to start with");

  // 10 — ARIA, at rest.
  const aria = await page.evaluate(() => {
    const bar = document.querySelectorAll('[role="menubar"]');
    const titles = [...document.querySelectorAll('[role="menubar"] > [role="none"] > [role="menuitem"]')];
    return {
      bars: bar.length,
      titles: titles.length,
      popup: titles.every((t) => t.getAttribute("aria-haspopup") === "menu"),
      tabbable: titles.filter((t) => t.tabIndex === 0).length,
    };
  });
  expect(aria.bars === 1, `one role=menubar (found ${aria.bars})`);
  expect(aria.titles === 10, `ten titles (found ${aria.titles})`);
  expect(aria.popup, "every title says aria-haspopup=menu");
  expect(aria.tabbable === 1, `exactly one title in the tab order (found ${aria.tabbable})`);

  // 1 — F10.
  await press("F10");
  let f = await focused();
  expect(f.title === "0" && f.text === "File", `F10 focuses File (focus: ${JSON.stringify(f)})`);
  expect((await openMenus()) === 0, "F10 opens no menu");
  expect((await page.locator('[role="menubar"] u').count()) === 10, "the underlined letters show while the bar is in use");
  await shot("f10");

  // 2 — ←/→, wrapping.
  await press("ArrowRight", 2);
  f = await focused();
  expect(f.text === "Insert", `→→ reaches Insert (got ${f.text})`);
  await press("ArrowLeft", 3);
  f = await focused();
  expect(f.text === "Help", `←←← from Insert wraps to Help (got ${f.text})`);
  await press("ArrowRight");
  f = await focused();
  expect(f.text === "File", `→ from Help wraps to File (got ${f.text})`);

  // 3 — Edit: the greyed rows are skipped. ⚠ Loading the example leaves undo history behind, so it
  // is cleared through the app's OWN store (`__sqStore`, dev builds) — Undo and Redo grey out, and
  // the menu has two greyed rows at its TOP, which is exactly where a skip that fails would land.
  await page.evaluate(() => globalThis.__sqStore.setState({ past: [], future: [] }));
  await settle();
  await press("ArrowRight");
  await press("ArrowDown");
  const editRows = await page.evaluate(() =>
    [...document.querySelectorAll('[role="menubar"] [role="menu"] [role="menuitem"]')].map((b) => ({
      id: b.getAttribute("data-menu-item"),
      text: (b.querySelector("span")?.textContent ?? "").trim(),
      disabled: b.getAttribute("aria-disabled") === "true",
    })),
  );
  const undo = editRows.find((r) => r.text === "Undo");
  expect(undo?.disabled === true, `the control: Undo is greyed on a fresh sheet (${JSON.stringify(undo)})`);
  f = await focused();
  const firstLive = editRows.find((r) => !r.disabled);
  expect(f.item === firstLive?.id && f.disabled === "false", `↓ on Edit lands on its first ENABLED row, ${firstLive?.text} (focus: ${f.text})`);
  const live = editRows.filter((r) => !r.disabled);
  const seen = [];
  for (let i = 0; i < live.length; i++) {
    seen.push(await focused());
    await press("ArrowDown");
  }
  expect(seen.every((s) => s.disabled === "false"), `↓ never lands on a greyed row (${seen.filter((s) => s.disabled !== "false").map((s) => s.text)})`);
  expect(new Set(seen.map((s) => s.item)).size === live.length, `↓ visits all ${live.length} live rows once`);
  f = await focused();
  expect(f.item === firstLive?.id, `↓ off the last row wraps to the first (focus: ${f.text})`);
  await shot("edit-open");

  // 4 — ← opens File; into Export and back.
  await press("ArrowLeft");
  f = await focused();
  expect(f.item === "0:0" && f.text === "New…", `← from Edit opens File on New… (focus: ${JSON.stringify(f)})`);
  for (let i = 0; i < 20 && (await focused()).text !== "Export"; i++) await press("ArrowDown");
  f = await focused();
  expect(f.text === "Export" && f.expanded === "false", `↓ reaches Export, closed (focus: ${JSON.stringify(f)})`);
  await press("ArrowRight");
  f = await focused();
  const exportId = f.item?.split(".")[0];
  expect(f.item?.endsWith(".0") && f.text === "PDF…", `→ opens Export on PDF… (focus: ${JSON.stringify(f)})`);
  expect((await openMenus()) === 2, "the dropdown and the submenu are both open");
  await press("ArrowLeft");
  f = await focused();
  expect(f.text === "Export" && f.expanded === "false" && (await openMenus()) === 1, `← closes the submenu back onto Export (${JSON.stringify(f)})`);

  // 5 — Enter DISPATCHES, exactly as a click would.
  await press("ArrowRight");
  for (let i = 0; i < 10 && (await focused()).text !== "CSV…"; i++) await press("ArrowDown");
  f = await focused();
  expect(f.text === "CSV…", `↓ reaches CSV… in the submenu (focus: ${f.text})`);
  await shot("export-csv");
  // The export's result is shown in the shell's result panel: the CSV itself, and a Save button.
  const csvHeader = '"WBS","Task name"';
  const csvShown = async () => (await page.locator("body").innerText()).includes(csvHeader);
  expect(!(await csvShown()), "the control: no CSV on screen before Enter");
  await page.keyboard.press("Enter");
  await page.waitForFunction((h) => document.body.innerText.includes(h), csvHeader, { timeout: 5000 }).catch(() => {});
  expect(await csvShown(), "Enter on Export ▸ CSV… DISPATCHED it — the CSV is on screen");
  expect((await page.getByRole("button", { name: /^Save .*\.csv/ }).count()) === 1, "…with its Save … .csv button, as a click on the row gives");
  await page.waitForTimeout(300);
  expect((await openMenus()) === 0, "the menus closed after the row ran");
  f = await focused();
  expect(f.grid, `focus went back to the grid after the row ran (${JSON.stringify(f)})`);
  await shot("after-csv");

  // 6 — the Esc chain, one level at a time.
  await toGrid();
  await press("F10");
  await press("ArrowDown");
  for (let i = 0; i < 20 && (await focused()).text !== "Export"; i++) await press("ArrowDown");
  await press("ArrowRight");
  expect((await openMenus()) === 2, "Esc chain: starting in the Export submenu");
  await press("Escape");
  f = await focused();
  expect(f.text === "Export" && (await openMenus()) === 1, `Esc 1 closes the submenu onto Export (${JSON.stringify(f)})`);
  expect(f.item === exportId, "…the same Export row");
  await press("Escape");
  f = await focused();
  expect(f.title === "0" && (await openMenus()) === 0, `Esc 2 closes File onto its title (${JSON.stringify(f)})`);
  await press("Escape");
  f = await focused();
  expect(f.grid && !f.inBar, `Esc 3 gives focus back to the grid (${JSON.stringify(f)})`);

  // 7 — Esc belongs to the menu, not to the dock. Make the row-detail panel the one in front.
  const detail = page.locator("text=FIELDS").first();
  const detailOpen = async () => (await page.locator("text=FIELDS").count()) > 0;
  expect(await detailOpen(), "the row-detail panel is open (setup)");
  await detail.click();
  await park();
  await press("F10");
  await press("ArrowDown");
  await press("Escape");
  await press("Escape");
  expect(await detailOpen(), "backing out of a menu with Esc closed the dock panel in front");
  // The CONTROL: the same keystroke with no menu in the way closes that panel.
  await detail.click();
  await park();
  await press("Escape");
  expect(!(await detailOpen()), "the control: Esc in the detail panel closes it — the ladder is live");

  // 8 — Alt+F, bare Alt, and Alt+← must not count as a bare Alt.
  await toGrid();
  await press("Alt+f");
  f = await focused();
  expect(f.item === "0:0" && (await openMenus()) === 1, `Alt+F opens File on New (${JSON.stringify(f)})`);
  await press("Escape", 2);
  expect((await focused()).grid, "…and two Esc go back to the grid");
  await press("Alt");
  f = await focused();
  expect(f.title === "0", `a bare Alt focuses File (${JSON.stringify(f)})`);
  await press("Alt");
  expect((await focused()).grid, "a second bare Alt goes back to the grid");
  await page.keyboard.down("Alt");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.up("Alt");
  await settle();
  f = await focused();
  expect(!f.inBar && f.grid, `Alt+← then releasing Alt leaves focus in the grid (${JSON.stringify(f)})`);

  // 9 — Tab leaves; a clicked menu walks with ↓.
  await press("F10");
  await press("ArrowDown");
  await press("Tab");
  f = await focused();
  expect(!f.inBar && (await openMenus()) === 0, `Tab leaves the bar and closes the menu (${JSON.stringify(f)})`);
  await toGrid();
  await page.locator('[role="menubar"] [data-menu-title]', { hasText: "View" }).click();
  await park();
  await press("ArrowDown");
  f = await focused();
  expect(f.item?.startsWith(`${(await page.locator('[role="menubar"] [data-menu-title]', { hasText: "View" }).getAttribute("data-menu-title"))}:`) && f.disabled === "false", `↓ in a CLICKED View menu focuses its first enabled row (${JSON.stringify(f)})`);
  const rowsAria = await page.evaluate(() => {
    const menu = document.querySelector('[role="menubar"] [role="menu"]');
    const rows = [...(menu?.querySelectorAll('[role="menuitem"]') ?? [])];
    return { rows: rows.length, allMinusOne: rows.every((r) => r.tabIndex === -1) };
  });
  expect(rowsAria.rows > 0 && rowsAria.allMinusOne, `the open menu's rows are role=menuitem and out of the tab order (${JSON.stringify(rowsAria)})`);
  await shot("view-clicked");
  await press("Escape", 2);
  expect((await focused()).grid, "Esc twice from a clicked menu goes back to the grid");

  // 11 — the POINTER still does what it did: hover opens Export ▸, hovering another row closes it,
  // a click outside closes the menu. (Keyboard and pointer now share one state; this is the check
  // that sharing it broke nothing.)
  await page.locator('[role="menubar"] [data-menu-title="0"]').click();
  const exportRow = page.locator('[role="menubar"] [role="menu"] [role="menuitem"]', { hasText: "Export" }).first();
  await exportRow.hover();
  await settle();
  expect((await openMenus()) === 2, "hovering Export opens its submenu");
  await page.locator('[role="menubar"] [role="menu"] [role="menuitem"]', { hasText: "Save as" }).first().hover();
  await settle();
  expect((await openMenus()) === 1, "hovering another row closes it");
  await page.mouse.click(1000, 600);
  await settle();
  expect((await openMenus()) === 0, "a click outside closes the menu");
};
