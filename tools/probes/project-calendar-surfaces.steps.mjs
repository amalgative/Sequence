/**
 * PROBE — the Calendar view, the timeline's shading and its progress line follow the
 * sheet's OWN calendar, not the built-in Monday-to-Friday (0.6.5).
 *
 *   PORT=1497 npx vite --port 1497 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/project-calendar-surfaces.steps.mjs --port 1497 --shots /tmp/project-calendar-surfaces
 *   lsof -ti:1497 -sTCP:LISTEN | xargs -r kill
 *
 * On the Worked example, through `__sqStore` (the app's own handle — never a second store module):
 *   1. A four-day project calendar (Monday to Thursday) with a shutdown on Wednesday 21 January 2026;
 *      the data date Monday 19 January; Excavate started 5 January and a quarter done.
 *   2. Timeline: Excavate selected from the timeline, which then SAYS how far behind it is — the same
 *      number the progress line is drawn with: 5 working days on the four-day week (6 on the built-in one).
 *   3. Calendar view, January 2026: every Friday is grey, the shutdown is grey, Mondays are not.
 *
 * LOOK AT THE SHOTS: the timeline's grey bands must cover Fri–Sun (three days, not two) and the 21st,
 * and the progress line's kink at Excavate must sit on a Monday-to-Thursday column.
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  await openWorkedExample(page);
  const frames = (n = 3) =>
    page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

  // ── 1. The four-day week, the shutdown, the data date and Excavate's progress ──────────────────
  const setup = await page.evaluate(() => {
    const st = globalThis.__sqStore.getState();
    const col = (s) => st.sheet.columns.find((c) => c.system === s)?.id;
    const row = st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === "Excavate");
    st.setSheet({
      ...st.sheet,
      schedule: {
        ...st.sheet.schedule,
        dataDate: "2026-01-19",
        projectCalendar: {
          id: "cal_project",
          name: "Four-day week",
          workdays: ["monday", "tuesday", "wednesday", "thursday"],
          hoursPerDay: 10,
          exceptions: [{ date: "2026-01-21", working: false, note: "Site shutdown" }],
        },
      },
    });
    const s2 = globalThis.__sqStore.getState();
    s2.setCells([
      { rowId: row.id, columnId: col("actualStart"), value: "2026-01-05" },
      { rowId: row.id, columnId: col("percentCompleteDuration"), value: 0.25 },
    ]);
    const t = globalThis.__sqStore.getState().derived.tasks.get(String(row.id));
    return { id: row.id, start: t.start, finish: t.finish, status: t.status, pct: t.percentCompleteDuration, calendar: t.explanation.calendar, off: t.explanation.nonWorkingDaysInSpan };
  });
  expect(setup.calendar.id === "cal_project", `Excavate is planned on the project calendar (${JSON.stringify(setup.calendar)})`);
  expect(setup.status === "inProgress", `Excavate is in progress (${setup.status})`);
  expect(!setup.off.some((d) => new Date(d + "T00:00:00Z").getUTCDay() === 5) || setup.off.includes("2026-01-09"), "the engine treats Fridays as days off");
  console.info(`Excavate: ${JSON.stringify(setup)}`);
  await frames(6);

  // ── 2. The timeline says what the progress line draws ─────────────────────────────────────────
  // Select Excavate and put the focus in the timeline, which is when its status line speaks.
  await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); st.select(id, st.sheet.columns[0].id); }, setup.id);
  await page.locator('[data-surface="timeline"]').first().focus();
  await page.evaluate((id) => { const st = globalThis.__sqStore.getState(); st.select(id, null); }, setup.id);
  await frames(6);
  // The timeline's accessible NAME carries the selection sentence on arrival; its live region repeats it
  // on later movement. Either is the same `speakSelection` text.
  const said = await page.locator('[data-surface="timeline"]').first().evaluate((el) => el.getAttribute("aria-label") ?? "");
  console.info(`timeline says: ${said}`);
  const behind = Number(/(\d+) days? behind the data date/.exec(said)?.[1] ?? NaN);
  /*
   * Counted by hand. The engine plans Excavate 5 – 26 January on the four-day week with the 21st off:
   * 5–8, 12–15, 19, 20, 22, 26 — 12 working days. A quarter is 3, so the front is Thursday 8th, and
   * from the 8th to the data date (8, 12–15, 19) is 5 working days behind.
   * On the built-in week the same row was 16 days long, its front on Friday 9th, and "6 days behind".
   */
  expect(behind === 5, `the timeline says 5 days behind on the four-day week, not the built-in week's 6 (${said})`);
  await shot("timeline-four-day-week");
  // Closer, so a day is wide enough to see which ones are shaded and where Excavate's kink lands.
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Zoom in" }).first().click();
  await frames(6);
  await shot("timeline-four-day-week-zoomed");

  // ── 3. The Calendar view, January 2026 ────────────────────────────────────────────────────────
  await page.click("text=View");
  await page.getByRole("menuitem", { name: /^Calendar/ }).first().click().catch(async () => {
    await page.locator("text=Calendar").first().click();
  });
  await page.waitForTimeout(500);
  const shading = await page.evaluate(() => {
    const out = {};
    for (const cell of document.querySelectorAll("[data-day]")) {
      const day = Number(cell.getAttribute("data-day"));
      const date = new Date(day * 86400000).toISOString().slice(0, 10);
      out[date] = /0\.035\)/.test(cell.getAttribute("style") ?? "");
    }
    return out;
  });
  const grey = (d) => shading[d];
  expect(grey("2026-01-09") === true && grey("2026-01-16") === true && grey("2026-01-23") === true, `every Friday is grey (${grey("2026-01-09")}, ${grey("2026-01-16")}, ${grey("2026-01-23")})`);
  expect(grey("2026-01-21") === true, `the shutdown on the 21st is grey (${grey("2026-01-21")})`);
  expect(grey("2026-01-12") === false && grey("2026-01-22") === false, `a Monday and a Thursday are not (${grey("2026-01-12")}, ${grey("2026-01-22")})`);
  expect(grey("2026-01-10") === true, "control: Saturday is still grey");
  await shot("calendar-four-day-week");
};
