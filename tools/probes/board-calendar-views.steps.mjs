/**
 * PROBE — Board and Calendar depth (0.6.6): real mouse drags on the Calendar (move, finish edge,
 * a drop on a person's leave), the same by keyboard with focus kept, the hatched own-day-off, the
 * person filter; the Board's swimlanes by person and a card moved by keyboard. Dark and light.
 *
 *   PORT=1498 npx vite --port 1498 --strictPort &
 *   DISPLAY=:96 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/board-calendar-views.steps.mjs --port 1498 --shots <dir>
 *   lsof -ti:1498 -sTCP:LISTEN | xargs -r kill
 *
 * Driven through `__sqStore` / `__sqResourcePool` / `__sqBoardView` (the app's own handles — never a
 * second store module), with REAL pointer drags (`page.mouse`), not dispatched events.
 *
 * LOOK AT THE SHOTS: the held drag's outline at the new place; the hatch on Rebar's span on the
 * leave day (and the plain grey on weekends); the board's rows per person with "Also with".
 */
import { openWorkedExample } from "./sweep-lib.mjs";

export default async ({ page, shot, expect }) => {
  await openWorkedExample(page);
  const frames = (n = 3) =>
    page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

  // ── Setup: a person with leave driving Rebar, a Status dropdown, a quiet data date ─────────────
  const ids = await page.evaluate(() => {
    const pool = globalThis.__sqResourcePool.getState();
    const mason = pool.add("person", "A. Mason");
    const chen = pool.add("person", "B. Chen");
    const st = globalThis.__sqStore.getState();
    const name = st.sheet.columns[0].id;
    const row = (n) => st.sheet.rows.find((r) => r.cells[name] === n);
    const blinding = row("Blinding");
    const rebar = row("Rebar and formwork");
    const excavate = row("Excavate");
    st.setResourcingEnabled(true);
    const a = (resourceId) => ({ id: `asg_${Math.random().toString(36).slice(2, 12)}`, resourceId, units: 100, unitKind: "percent", rateName: "standard", driving: true, from: null, to: null });
    globalThis.__sqStore.getState().assign(rebar.id, a(mason.id));
    globalThis.__sqStore.getState().assign(blinding.id, a(mason.id));
    globalThis.__sqStore.getState().assign(blinding.id, a(chen.id));
    const s1 = globalThis.__sqStore.getState();
    const t = s1.derived.tasks.get(String(rebar.id));
    // Leave on the third working day of Rebar — a day the project works.
    const leave = s1.derived.tasks.get(String(rebar.id)).startDay + 2;
    const leaveDate = new Date(leave * 86400000).toISOString().slice(0, 10);
    s1.setSheet({ ...s1.sheet, resourceCalendars: { [mason.id]: { baseCalendarId: null, exceptions: [{ date: leaveDate, working: false }] } } });
    const s2 = globalThis.__sqStore.getState();
    const status = s2.addColumn("Status", "dropdown");
    globalThis.__sqStore.getState().setColumnValues(status, ["Not started", "In progress", "Done"]);
    globalThis.__sqStore.getState().setCell(excavate.id, status, "In progress");
    globalThis.__sqStore.getState().setCell(blinding.id, status, "Not started");
    return { blinding: String(blinding.id), rebar: String(rebar.id), excavate: String(excavate.id), status, mason: mason.id, leave, leaveDate, rebarStart: t.start };
  });
  console.info(`setup: ${JSON.stringify(ids)}`);

  const task = (id) => page.evaluate((r) => { const t = globalThis.__sqStore.getState().derived.tasks.get(r); return { start: t.start, finish: t.finish, startDay: t.startDay, finishDay: t.finishDay }; }, id);
  const cell = (id, sys) => page.evaluate(([r, s]) => { const st = globalThis.__sqStore.getState(); const c = st.sheet.columns.find((x) => x.system === s); return st.sheet.rows.find((x) => x.id === r)?.cells[c.id] ?? null; }, [id, sys]);
  const notice = () => page.evaluate(() => globalThis.__sqNotice?.getState().notice?.text ?? "");

  // ── Open the Calendar on the month holding Blinding ──────────────────────────────────────────
  await page.click("text=View");
  await page.getByRole("menuitem", { name: /^Calendar/ }).first().click();
  await page.waitForSelector("[data-surface='calendar'] [data-day]");
  const blind0 = await task(ids.blinding);
  // Page to Blinding's month if it is not on screen.
  for (let i = 0; i < 12 && !(await page.locator(`[data-cal-row="${ids.blinding}"]`).count()); i++) {
    await page.locator("[data-surface='calendar']").getByRole("button", { name: "Next" }).click();
  }
  expect(await page.locator(`[data-cal-row="${ids.blinding}"]`).count() > 0, "Blinding is on the calendar");
  await shot("calendar-dark");

  // ── 1. A real MOVE drag: Blinding two days later ─────────────────────────────────────────────
  const span = page.locator(`[data-cal-row="${ids.blinding}"]`).first();
  const sb = await span.boundingBox();
  const target = page.locator(`[data-day="${blind0.startDay + 2}"]`).first();
  const tb = await target.boundingBox();
  await page.mouse.move(sb.x + 10, sb.y + sb.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(sb.x + 10 + ((tb.x + 10 - (sb.x + 10)) * i) / 6, tb.y + tb.height / 2);
  await frames(4);
  const ghosts = await page.locator("[data-cal-ghost]").count();
  const status = await page.locator("[data-calendar-status]").innerText().catch(() => "");
  expect(ghosts > 0, `while held, the tasks that would move are outlined (${ghosts})`);
  expect(/Start No Earlier Than/.test(status), `the header says what release will write: "${status}"`);
  await shot("calendar-drag-held-dark");
  await page.mouse.up();
  await frames(4);
  const after1 = await cell(ids.blinding, "constraintDate");
  const blind1 = await task(ids.blinding);
  expect(after1 !== null && blind1.startDay > blind0.startDay, `Blinding gained a Start No Earlier Than (${after1}) and moved (${blind0.start} → ${blind1.start})`);
  console.info(`notice after drag: ${await notice()}`);
  // One Undo takes it back.
  await page.evaluate(() => globalThis.__sqStore.getState().undo());
  await frames(3);
  expect((await cell(ids.blinding, "constraintDate")) == null || (await cell(ids.blinding, "constraintDate")) === "", "one Undo takes the drag back");

  // ── 2. A real FINISH-EDGE drag: Blinding one working day longer ─────────────────────────────
  const dur0 = await cell(ids.blinding, "duration");
  const handle = page.locator(`[data-cal-finish="${ids.blinding}"]`).first();
  const hb = await handle.boundingBox();
  // The next working day after its finish (skip a weekend).
  const nextWork = await page.evaluate((f) => { let d = f + 1; while ([0, 6].includes(new Date(d * 86400000).getUTCDay())) d++; return d; }, blind0.finishDay);
  const nb = await page.locator(`[data-day="${nextWork}"]`).first().boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(hb.x + ((nb.x + nb.width / 2 - hb.x) * i) / 6, nb.y + nb.height / 2);
  await frames(3);
  await page.mouse.up();
  await frames(4);
  const dur1 = await cell(ids.blinding, "duration");
  const blind2 = await task(ids.blinding);
  expect(dur1 !== dur0 && blind2.finishDay === nextWork, `the finish edge lands on the day dropped on (${dur0} → ${dur1}, finish ${blind2.finish})`);
  expect((await page.locator("[data-cal-ghost]").count()) === 0, "the ghosts leave with the drag");
  expect(!(await page.locator("[data-calendar-status]").innerText().catch(() => "")).includes("duration"), "the status line leaves with the drag");
  await page.evaluate(() => globalThis.__sqStore.getState().undo());
  await frames(3);

  // ── 3. The own day off: hatched on Rebar's span, and a drop on it says whose calendar ───────
  for (let i = 0; i < 6 && !(await page.locator(`[data-own-day-off="${ids.leave}"]`).count()); i++) {
    await page.locator("[data-surface='calendar']").getByRole("button", { name: "Next" }).click();
  }
  expect(await page.locator(`[data-own-day-off="${ids.leave}"]`).count() > 0, `Rebar's span is hatched on A. Mason's leave (${ids.leaveDate})`);
  const aria = await page.locator(`[data-cal-row="${ids.rebar}"]`).first().getAttribute("aria-label");
  expect(/not worked on .*A\. Mason's own calendar/.test(aria ?? ""), `the span's name says so: "${aria}"`);
  await shot("calendar-own-day-off-dark");
  // A real drag of Rebar's start ONTO the leave day: it starts the next day A. Mason works, and says so.
  const rebar0 = await task(ids.rebar);
  const rs = await page.locator(`[data-cal-row="${ids.rebar}"]`).first().boundingBox();
  const ls = await page.locator(`[data-day="${ids.leave}"]`).first().boundingBox();
  await page.mouse.move(rs.x + 8, rs.y + rs.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(rs.x + 8 + ((ls.x + 8 - (rs.x + 8)) * i) / 6, ls.y + ls.height - 6);
  await frames(3);
  await page.mouse.up();
  await frames(4);
  const rebar1 = await task(ids.rebar);
  const said = await notice();
  expect(rebar1.startDay > ids.leave, `dropped on the leave day, Rebar starts after it (${rebar0.start} → ${rebar1.start})`);
  expect(/is not a working day on A\. Mason's own calendar/.test(said), `and the notice says whose day off it was: "${said}"`);
  await page.evaluate(() => globalThis.__sqStore.getState().undo());
  await frames(3);

  // ── 4. Keyboard: focus Blinding, Alt+Shift+→ moves it a day; focus stays on it; Alt+Shift+= lengthens
  for (let i = 0; i < 12 && !(await page.locator(`[data-cal-row="${ids.blinding}"]`).count()); i++) {
    await page.locator("[data-surface='calendar']").getByRole("button", { name: "Previous" }).click();
  }
  await page.locator(`[data-cal-row="${ids.blinding}"]`).first().focus();
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await frames(5);
  const k1 = await cell(ids.blinding, "constraintDate");
  const focused = await page.evaluate(() => document.activeElement?.getAttribute("data-cal-row"));
  expect(k1 !== null && k1 !== "", `Alt+Shift+→ wrote a Start No Earlier Than (${k1})`);
  expect(focused === ids.blinding, `focus followed Blinding to its new place (${focused})`);
  const durK0 = await cell(ids.blinding, "duration");
  await page.keyboard.press("Alt+Shift+Equal");
  await frames(5);
  const durK1 = await cell(ids.blinding, "duration");
  expect(durK1 !== durK0, `Alt+Shift+= made it longer (${durK0} → ${durK1})`);
  const live = await page.locator("[aria-live='polite']").allInnerTexts();
  expect(live.some((t) => /duration/.test(t)), `the live region says what changed (${JSON.stringify(live.filter(Boolean))})`);
  await page.keyboard.press("Alt+Shift+ArrowDown");
  await frames(5);
  expect((await task(ids.blinding)).startDay >= blind0.startDay + 7, "Alt+Shift+↓ moved it a week");
  await shot("calendar-keyboard-dark");

  // ── 5. Person filter ─────────────────────────────────────────────────────────────────────────
  await page.evaluate((m) => globalThis.__sqCalendarView.getState().setPerson(m), ids.mason);
  await frames(3);
  const header = await page.locator("[data-surface='calendar']").innerText();
  expect(/Showing A\. Mason's tasks/.test(header), "the header says whose tasks are showing");
  expect(!(await page.locator(`[data-cal-row="${ids.excavate}"]`).count()), "Excavate (nobody's) is filtered out");
  await page.evaluate(() => globalThis.__sqCalendarView.getState().setPerson(null));

  // ── 6. Board: swimlanes by person, a card moved by keyboard ─────────────────────────────────
  await page.click("text=View");
  await page.getByRole("menuitem", { name: /^Board swimlanes by person/ }).first().click();
  await page.click("text=View");
  await page.getByRole("menuitem", { name: /^Board(?!\s+(swimlanes|without))/ }).first().click();
  await page.waitForSelector("[data-surface='board']");
  await page.evaluate((s) => globalThis.__sqBoardView.getState().setLanesBy(s), ids.status);
  await frames(3);
  const lanes = await page.locator("[data-surface='board'] [role='group'][aria-label]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  expect(lanes.includes("A. Mason") && lanes.includes("B. Chen") && lanes.includes("Nobody assigned"), `swimlanes per person (${lanes.filter((l) => !/card/.test(l)).join(", ")})`);
  const bodyText = await page.locator("[data-surface='board']").innerText();
  expect(/Also with: B\. Chen/.test(bodyText), "a shared card names the other person");
  await shot("board-people-dark");
  const card = page.locator(`[data-card$="|${ids.excavate}"]`).first();
  await card.focus();
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await frames(4);
  const moved = await page.evaluate(([r, c]) => globalThis.__sqStore.getState().sheet.rows.find((x) => x.id === r).cells[c], [ids.excavate, ids.status]);
  expect(moved === "Done", `Alt+Shift+→ moved Excavate's card to Done (${moved})`);
  const cardFocus = await page.evaluate(() => document.activeElement?.getAttribute("data-card"));
  expect((cardFocus ?? "").endsWith(ids.excavate), `focus followed the card (${cardFocus})`);
  console.info(`board notice: ${await notice()}`);

  // ── 7. Light theme ───────────────────────────────────────────────────────────────────────────
  await page.getByRole("combobox", { name: "Theme preset" }).click();
  await page.getByRole("option", { name: "Light" }).click();
  await page.waitForTimeout(600);
  await shot("board-people-light");
  // The Calendar is still open behind the Board — bring its dock tab forward (View ▸ Calendar would
  // TOGGLE it shut).
  await page.getByText("Calendar", { exact: true }).first().click();
  await frames(4);
  // Back to the schedule as it was set up (the card's move and the three keys), so Rebar spans the leave again.
  for (let i = 0; i < 4; i++) await page.evaluate(() => globalThis.__sqStore.getState().undo());
  await frames(4);
  const want = `[data-own-day-off="${ids.leave}"]`;
  for (let i = 0; i < 3 && !(await page.locator(want).count()); i++) await page.locator("[data-surface='calendar']").getByRole("button", { name: "Previous" }).click();
  for (let i = 0; i < 6 && !(await page.locator(want).count()); i++) await page.locator("[data-surface='calendar']").getByRole("button", { name: "Next" }).click();
  await frames(4);
  expect(await page.locator(want).count() > 0, "the Calendar shows the hatch in the light theme too");
  expect((await page.locator("[data-cal-ghost]").count()) === 0, "no ghost outlives a drag");
  await shot("calendar-light");
};
