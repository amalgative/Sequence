/**
 * PROBE — a person's own calendar: Resources panel ▸ a person ▸ Calendar (0.6.5).
 *
 *   PORT=1499 npx vite --port 1499 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/resource-calendars.steps.mjs --port 1499 --shots /tmp/resource-calendars
 *   lsof -ti:1499 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example (Excavate runs Mon 5 – Fri 9 Jan):
 *   1. Resourcing on, A. Mason added and assigned to Excavate — all through the panel's own controls.
 *      Control: Excavate still finishes Fri 9 Jan.
 *   2. A. Mason ▸ Calendar: leave on Wed 7 – Thu 8 Jan typed into the section and added → Excavate
 *      finishes Tue 13 Jan, the leave is listed as one line, and the Calendar button counts 2 days.
 *   3. Untick Friday in the week → it moves again (she no longer works Fridays).
 *   4. The Why section names HER calendar, in words, not an id.
 *   5. The load chart under the Gantt says she is on leave and draws it (the summary line counts it).
 *   6. Remove the leave with its ✕ and put Friday back → Excavate finishes Fri 9 Jan again.
 *
 * LOOK AT THE SHOTS: the Calendar section must sit inside A. Mason's card, laid out for the rail.
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    await d.dismiss();
  });
  await openWorkedExample(page);
  const frames = (n = 3) =>
    page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const excavate = () =>
    page.evaluate(() => {
      const st = globalThis.__sqStore.getState();
      const row = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === "Excavate");
      const t = st.derived.tasks.get(String(row.id));
      return { id: row.id, start: t.start, finish: t.finish, calendar: t.explanation.calendar };
    });

  // ── 1. Resourcing, a person, an assignment — through the panel ──────────────────────────────
  await page.locator('[data-panel="resources"]').first().click();
  await page.getByLabel("Resourcing on this project").check({ timeout: 3000 });
  await page.getByPlaceholder("Name…").fill("A. Mason");
  await page.getByRole("button", { name: "Add resource" }).click();
  const ex = await excavate();
  await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); st.select(id, st.sheet.columns[0].id); }, ex.id);
  await page.getByRole("button", { name: /^Assign to row \d+$/ }).first().click();
  await frames(4);
  let now = await excavate();
  expect(now.finish === "2026-01-09", `control: Excavate finishes Fri 9 Jan (${now.finish})`);

  // ── 2. Leave, typed into the Calendar section ───────────────────────────────────────────────
  await page.getByRole("button", { name: /^[▸▾] Calendar/ }).first().click();
  const section = page.locator("[data-resource-calendar]").first();
  await section.waitFor({ state: "visible", timeout: 3000 });
  await page.getByLabel("First day of A. Mason's leave").fill("2026-01-07");
  await page.getByLabel("Last day of A. Mason's leave").fill("2026-01-08");
  await page.getByLabel("What the leave is").fill("Annual leave");
  await page.getByRole("button", { name: "Add leave" }).click();
  await frames(6);
  now = await excavate();
  expect(now.finish === "2026-01-13", `two days' leave moves Excavate to Tue 13 Jan (${now.finish})`);
  const listed = (await section.innerText()).replace(/\s+/g, " ");
  expect(/2026-01-07 – 2026-01-08 away · Annual leave/.test(listed), `the leave is one line (${listed.slice(0, 200)})`);
  expect((await page.getByRole("button", { name: /Calendar \(2 days leave\)/ }).count()) > 0, "the button counts the leave");
  expect(!/§|spec\.md|ROADMAP/.test(listed), "plain words, no document reference");
  await section.scrollIntoViewIfNeeded();
  await shot("calendar-leave");

  // ── 3. Her week — untick Friday ─────────────────────────────────────────────────────────────
  await section.getByRole("button", { name: "Fri", exact: true }).click();
  await frames(6);
  now = await excavate();
  expect(now.finish === "2026-01-14", `without Fridays it runs to Wed 14 Jan (${now.finish})`);
  await shot("calendar-no-fridays");

  // ── 4. The Why section names her calendar ───────────────────────────────────────────────────
  await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); st.select(id, st.sheet.columns[0].id); }, ex.id);
  /*
   * ⚠⚠ Opened from the rail, NOT by `import("/src/conductor/actions.ts")` + dispatch. Once Vite has
   * hot-updated anything on actions.ts's import chain, the app holds it as `actions.ts?t=…` and a bare
   * import is a SECOND instance; its HMR guard (`HOT_REEXECUTION`, top of actions.ts) sees `app.info`
   * already registered and calls `location.reload()`. The sheet is dirty by now, so the app's
   * unsaved-work guard rightly raises `beforeunload` — which is the "browser dialog" this probe
   * used to report against any long-running dev server. Row detail is docked by default and follows
   * the selection, so the rail is pressed only if it is not already showing; ⚠ the icon TOGGLES and
   * may first bring a background tab forward, hence up to two presses.
   */
  const herCalendar = page.getByText("A. Mason's own calendar", { exact: false });
  for (let i = 0; i < 2 && (await herCalendar.count()) === 0; i++) {
    await page.locator('[role="toolbar"][aria-label="Panels"] [data-panel="detail"]').click();
    await frames(6);
  }
  expect(now.calendar.source === "resource", `the engine says the calendar came from the person (${JSON.stringify(now.calendar)})`);
  const why = (await herCalendar.count()) > 0;
  expect(why, "the Why section reads \"A. Mason's own calendar\"");
  await shot("why-her-calendar");

  // ── 5. The load chart shows the leave ───────────────────────────────────────────────────────
  await page.locator('[data-panel="resources"]').first().click();
  await page.getByRole("switch", { name: "Resource load" }).or(page.getByLabel("Resource load")).first().click();
  await page.locator("[data-load-chart]").waitFor({ state: "visible", timeout: 5000 });
  await frames(6);
  const summary = (await page.locator("[data-load-summary]").innerText().catch(() => "")).trim();
  const off = Number(/off (\d+) working days? by their own calendar/.exec(summary)?.[1] ?? 0);
  // Her two days of leave, and every Friday in the chart's window now that she works none.
  expect(off >= 2, `the chart's summary counts the days she is off (${JSON.stringify(summary)})`);
  await shot("load-chart-leave");

  // ── 6. Undo it through the section ──────────────────────────────────────────────────────────
  await page.locator('[data-panel="resources"]').first().click();
  const sectionAgain = page.locator("[data-resource-calendar]").first();
  if ((await sectionAgain.count()) === 0) await page.getByRole("button", { name: /^[▸▾] Calendar/ }).first().click();
  await page.getByRole("button", { name: "Remove 2026-01-07 to 2026-01-08" }).click();
  await page.locator("[data-resource-calendar]").first().getByRole("button", { name: "Fri", exact: true }).click();
  await frames(6);
  now = await excavate();
  expect(now.finish === "2026-01-09", `back to Fri 9 Jan with the leave gone and Fridays back (${now.finish})`);
  await shot("calendar-cleared");
  expect(dialogs.length === 0, `no browser dialog (${dialogs.join(" | ")})`);
};
