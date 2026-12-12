/**
 * PROBE — Settings ▸ Grid ▸ Dates and units ▸ "First day of the week" moves the Gantt header.
 *
 *   PORT=1479 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/first-day-of-week.steps.mjs --port 1479
 *
 * Until 2026-10-02 the setting was saved, shown and searchable and the header ignored it:
 * `buildTimescale` took a week start and `Gantt.tsx` never passed one. What this says that a
 * unit test cannot, in the real page:
 *   1. choosing Sunday IN THE SETTINGS PANEL redraws the header canvas (its pixels change);
 *   2. choosing Monday again draws exactly what was there before — so the change was the week
 *      start and not something incidental to opening the panel;
 *   3. the Calendar view's week rows start on Sunday, with headings Sun…Sat, and go back to
 *      Monday-first when Monday is chosen again.
 *
 * ⚠ The header is a canvas, so no text assertion can see it; the pixels are compared instead.
 * ⚠ The month/week pair is chosen through `window.__sqStore` (the app's OWN store, dev builds
 * only) so the week band is the lower tier whatever the zoom picks.
 */
export default async ({ page, shot, expect }) => {
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await page.getByRole("button", { name: /Worked example/ }).first().click();
  await page.waitForFunction(() => globalThis.__sqStore?.getState().derived?.tasks.size > 0, null, { timeout: 15000 });
  await page.evaluate(() => globalThis.__sqStore.getState().setTimescale({ upper: "month", lower: "week" }));
  await page.waitForTimeout(400);

  const header = () =>
    page.evaluate(() => {
      const c = document.querySelector('[data-surface="timeline"]')?.previousElementSibling?.querySelector("canvas");
      return c ? c.toDataURL() : null;
    });
  const monday = await header();
  expect(typeof monday === "string" && monday.length > 1000, "the Gantt header canvas is drawn");
  await shot("header-monday");

  const choose = async (label) => {
    await page.getByRole("combobox", { name: "First day of the week" }).click();
    await page.getByRole("option", { name: label }).click();
    await page.waitForTimeout(400);
  };

  const box = page.getByRole("combobox", { name: "First day of the week" });
  const openSettings = async () => {
    await page.click("text=Tools");
    await page.locator("text=Settings…").first().click();
    // §18.2's search — the row is found by its label, which is how a person would look for it.
    await page.getByRole("searchbox", { name: "Search settings" }).fill("first day");
    await box.waitFor({ state: "visible", timeout: 5000 });
  };

  await openSettings();
  await shot("settings-first-day");
  await choose("Sunday");
  expect((await box.innerText()).includes("Sunday"), "the control reads Sunday");
  const sunday = await header();
  expect(sunday !== monday, "choosing Sunday redraws the Gantt header");
  // Closed, so the screenshot shows the header the person would see: weeks from Sunday 4 Jan.
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.waitForTimeout(300);
  await shot("header-sunday");

  await openSettings();
  await choose("Monday");
  const back = await header();
  expect(back === monday, "choosing Monday again draws exactly the original header");
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.waitForTimeout(300);

  // -- The Calendar view (owner's ruling, 2026-10-02): the same setting moves its weeks. ---------
  // ⚠ After the header checks, because opening a dock panel resizes the Gantt and would change
  // its pixels for a reason that has nothing to do with the week start.
  /** Day of week of each week row's first cell (0 = Sunday), and the seven column headings. */
  const calendarWeeks = () =>
    page.evaluate(() => {
      const cells = [...document.querySelectorAll("[data-day]")];
      if (!cells.length) return null;
      const rows = [...new Set(cells.map((c) => c.parentElement))];
      const firstDays = rows.map((r) => Number(r.querySelector("[data-day]").getAttribute("data-day")));
      const headingsRow = rows[0].parentElement.previousElementSibling;
      return {
        // The engine's day index counts from 1970-01-01, a Thursday.
        starts: [...new Set(firstDays.map((d) => (((d + 4) % 7) + 7) % 7))],
        rows: rows.length,
        headings: [...headingsRow.children].map((h) => h.textContent.trim()),
      };
    });
  const viewCalendar = async () => {
    await page.click("text=View");
    await page.getByRole("menuitem", { name: /^Calendar/ }).first().click().catch(async () => {
      await page.locator("text=Calendar").first().click();
    });
    await page.waitForTimeout(500);
  };

  await openSettings();
  await choose("Sunday");
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.waitForTimeout(300);
  await viewCalendar();
  const sun = await calendarWeeks();
  expect(sun !== null && sun.rows >= 4, `the Calendar view shows its month: ${JSON.stringify(sun)}`);
  expect(sun?.starts.length === 1 && sun.starts[0] === 0, `every Calendar week row starts on a Sunday: ${JSON.stringify(sun?.starts)}`);
  expect(sun?.headings.join(" ") === "Sun Mon Tue Wed Thu Fri Sat", `headings read ${JSON.stringify(sun?.headings)}`);
  await shot("calendar-sunday");

  await openSettings();
  await choose("Monday");
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.waitForTimeout(300);
  const mon = await calendarWeeks();
  expect(mon?.starts.length === 1 && mon.starts[0] === 1, `every Calendar week row starts on a Monday: ${JSON.stringify(mon?.starts)}`);
  expect(mon?.headings.join(" ") === "Mon Tue Wed Thu Fri Sat Sun", `headings read ${JSON.stringify(mon?.headings)}`);
  await shot("calendar-monday");
};
